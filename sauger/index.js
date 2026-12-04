// Katzingers Castle – Saugroboter (Roborock Saros 10 über die Roborock-Cloud, Protokoll V1 über MQTT/TLS)
// Eigener Cloudflare-Dienst; die Seite fragt ihn mit dem Licht-Passwort ab (Secret LICHT_PASS, Kopfzeile X-Castle-Pass).
// Der Roborock-Zugang (Token, rriot) entsteht über die Seite (E-Mail → Code aus der Mail) und liegt nur im Speicher dieses
// Dienstes (Durable Object) – nie im Projekt, nie in Protokollen. Die E-Mail wird nicht gespeichert (nur maskiert angezeigt).
// Je Abfrage eine kurze MQTT-Sitzung (verbinden → Befehle → trennen), Ergebnisse zwischengespeichert; die Automatik läuft
// über den Zeitgeber (Cron) auch ohne offene Seite.
import { DurableObject } from "cloudflare:workers";
import { connect } from "cloudflare:sockets";
import * as R from "./roborock.js";
import * as L from "./logik.js";

const ORIGINS = ["https://sisko2891.github.io"];
const MAX_KOERPER = 4096;   // Obergrenze für den Körper einer Anfrage (Byte)
// Roborock-Regionen (EU zuerst); die Antwort nennt die zuständige Adresse
const KANDIDATEN = ["https://euiot.roborock.com", "https://usiot.roborock.com", "https://cniot.roborock.com", "https://ruiot.roborock.com"];
const WEB_ZEIT = 15e3, MQTT_ZEIT = 10e3;
// Zwischenspeicher: Status 50 s (in Ruhe – voll geladen in der Station – 5 min, nach einem Befehl 10 s), Verbrauchsteile und
// letzte Reinigung 30 min, Raumliste 12 h, Raumnamen (Web-API, streng begrenzt) höchstens alle 24 h bzw. 1 h bei neuen Räumen
const CACHE_MS = 50e3, CACHE_RUHE = 5 * 60e3, CACHE_BEFEHL = 10e3, BEFEHL_PHASE = 2 * 60e3;
const WARTUNG_MS = 30 * 60e3, LETZTE_MS = 30 * 60e3, RAEUME_MS = 12 * 3600e3, NAMEN_MS = 24 * 3600e3, NAMEN_NEU_MS = 3600e3;
// Broker lehnt ab (CONNACK 135: nicht angemeldet oder gebremst): 30 min, dann doppelt so lange, höchstens 6 h Pause
const SPERRE_MIN = 30 * 60e3, SPERRE_MAX = 6 * 3600e3;
const ANM_MS = 15 * 60e3, CODE_STUNDE = 3, CODE_TAG = 10, LOGIN_STUNDE = 10, LOGIN_TAG = 20, CODE_VERSUCHE = 5;
const AUTO_WIEDER = 15 * 60e3, AUTO_HEIM_BIS = 3 * 3600e3;
const URLSICHER = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const VERSION = "4.54.02";

// Körper einer Anfrage lesen, aber nie mehr als max Byte (sonst null) – wie im Heizungsdienst
async function kurzLesen(req, max) {
  if (!req.body) return "";
  const leser = req.body.getReader(), teile = [];
  let n = 0;
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await leser.cancel(); } catch {} return null; }
    teile.push(value);
  }
  const alles = new Uint8Array(n);
  let o = 0;
  for (const t of teile) { alles.set(t, o); o += t.byteLength; }
  return new TextDecoder().decode(alles);
}

function cors(req) {
  const o = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  };
}
const json = (req, status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...cors(req) } });
const err = (msg, code, extra = {}) => Object.assign(new Error(msg), { code, ...extra });
const stub = env => env.SAUGER.get(env.SAUGER.idFromName("sauger"));

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    // Anfragen ganz ohne Passwort sofort abweisen – sie wecken den Speicher-Dienst gar nicht erst
    if (!req.headers.get("X-Castle-Pass")) return json(req, 401, { error: "Passwort fehlt" });
    const roh = req.method === "POST" ? req.headers.get("Content-Length") : null;
    if (roh !== null && roh !== "" && !(Number(roh) >= 0 && Number(roh) <= MAX_KOERPER)) return json(req, 413, { error: "zu groß" });
    return stub(env).fetch(req);
  },
  // Zeitgeber alle 5 min: Automatik prüfen (meist ohne Kontakt zum Roboter) und ggf. nach Hause schicken
  async scheduled(ctrl, env, ctx) {
    ctx.waitUntil(stub(env).takt());
  },
};

// ---------- Fehlversuche begrenzen (in allen Diensten gleich) ----------
const MAX_FAILS_IP = 5, FAIL_WINDOW = 15 * 60e3;               // 5 Fehlversuche je Anschluss in 15 min
const MAX_FAILS_ALL = 30, ALL_WINDOW = 3600e3, LOCK = 3600e3;  // 30 Fehlversuche insgesamt je Stunde -> 1 h Sperre für Unbekannte
const MAX_FAILS_TAG = 100, TAG_WINDOW = 24 * 3600e3;            // und höchstens 100 am Tag -> Sperre für Unbekannte bis zum Ende dieser 24 h
const OK_TTL = 30 * 864e5, MAX_EINTRAEGE = 400;

// IPv6: ein ganzer Anschluss (/64) zählt als eine Adresse – sonst hätte jeder beliebig viele Versuche
function anschluss(ip) {
  if (!ip.includes(":")) return ip;
  const [a, b = ""] = ip.split("::");
  const h = a ? a.split(":") : [], t = b ? b.split(":") : [];
  const voll = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return voll.slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(":") + "::/64";
}

// Vergleich ohne Zeitunterschiede: beide Seiten werden zuerst gehasht
async function gleich(a, b) {
  const e = new TextEncoder();
  const [x, y] = (await Promise.all([crypto.subtle.digest("SHA-256", e.encode(a)), crypto.subtle.digest("SHA-256", e.encode(b))])).map(v => new Uint8Array(v));
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

// Kurzmarke eines gültigen Zugangs: Freistellungen hängen daran und verfallen deshalb mit einem Passwortwechsel
async function zugangMarke(soll) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(soll))));
  return [...h.slice(0, 4)].map(x => x.toString(16).padStart(2, "0")).join("");
}

class Bremse {
  constructor(storage) { this.s = storage; this.kette = Promise.resolve(); }
  // Prüfungen laufen streng nacheinander: gleichzeitige Anfragen können die Zählung nicht unterlaufen
  nacheinander(fn) { const p = this.kette.then(fn, fn); this.kette = p.catch(() => {}); return p; }
  async laden() {
    const now = Date.now();
    let r = await this.s.get("rl");
    if (!r) r = { ip: {}, ok: {}, alle: { n: 0, t: now }, sperre: 0 };
    if (!r.tag || now - r.tag.t >= TAG_WINDOW) r.tag = { n: 0, t: now };
    r.ger = r.ger || {};
    // Freistellungen gelten je Ablage („name|adresse“ bzw. „name|gerät“); Einträge der früheren Fassung ohne Ablage fallen weg
    for (const o of [r.ok, r.ger]) for (const k of Object.keys(o)) if (!k.includes("|")) delete o[k];
    for (const k of Object.keys(r.ger)) if (now - r.ger[k] > OK_TTL) delete r.ger[k];
    for (const k of Object.keys(r.ip)) if (now - r.ip[k].t > FAIL_WINDOW) delete r.ip[k];
    for (const k of Object.keys(r.ok)) if (now - r.ok[k] > OK_TTL) delete r.ok[k];
    if (now - r.alle.t > ALL_WINDOW) r.alle = { n: 0, t: now };
    return r;
  }
  kuerzen(o, wert) {   // nie unbegrenzt wachsen: älteste Einträge zuerst entfernen
    const k = Object.keys(o);
    if (k.length > MAX_EINTRAEGE) k.sort((a, b) => wert(o[a]) - wert(o[b])).slice(0, k.length - MAX_EINTRAEGE).forEach(x => delete o[x]);
  }
  // Zeitpunkt, bis zu dem dieser Anschluss nichts versuchen darf (0 = frei)
  gesperrt(r, ip, ger = "", name = "") {
    if ((r.ip[ip]?.n || 0) >= MAX_FAILS_IP) return r.ip[ip].t + FAIL_WINDOW;
    // allgemeine Sperre nach vielen Fehlversuchen von überall – wer zuletzt richtig lag, bleibt frei: das eigene Zuhause
    // (Adresse) und jedes Gerät, das sich schon angemeldet hat (zufällige Gerätekennung, gilt auch nach einem Adresswechsel).
    // Nur für DIESE Ablage: Wer das Kalender-Passwort kennt, darf deshalb nicht unbegrenzt die Dienst-PIN raten.
    if (r.sperre > Date.now() && !r.ok[name + "|" + ip] && !(ger && r.ger?.[name + "|" + ger])) return r.sperre;
    return 0;
  }
  // spur: Kurzmarke des falschen Zugangs. Dasselbe falsche Passwort noch einmal (mehrere Geräte mit dem alten Passwort nach
  // einem Wechsel, gleichzeitige Anfragen eines Geräts) ist kein neuer Rateversuch: zählt je Anschluss nur einmal
  async fehlversuch(r, ip, spur = "") {
    const now = Date.now(), alt = r.ip[ip];
    if (spur && alt?.h?.includes(spur)) return Math.max(0, MAX_FAILS_IP - alt.n);   // kein Schreibvorgang
    const h = [...(alt?.h || []), spur].filter(Boolean).slice(-MAX_FAILS_IP);
    r.ip[ip] = { n: (alt?.n || 0) + 1, t: alt?.t || now, ...(h.length ? { h } : {}) };
    r.alle.n++; r.tag.n++;
    if (r.alle.n >= MAX_FAILS_ALL) r.sperre = Math.max(r.sperre, now + LOCK);
    if (r.tag.n >= MAX_FAILS_TAG) r.sperre = Math.max(r.sperre, r.tag.t + TAG_WINDOW);   // auch über viele Adressen verteilt nicht mehr als 100 Versuche am Tag
    this.kuerzen(r.ip, v => v.t);
    await this.s.put("rl", r);
    return Math.max(0, MAX_FAILS_IP - r.ip[ip].n);
  }
  async treffer(r, ip, ger = "", name = "") {
    // Fehlversuche dieses Anschlusses verfallen nur mit der Zeit: Ein Treffer (etwa das iPad, das alle 2 min abfragt)
    // darf die Fehlversuche anderer Geräte hinter derselben Adresse nicht löschen
    const kIp = name + "|" + ip, kGer = name + "|" + ger;
    const now = Date.now(), alt = t => !t || now - t > 6 * 3600e3, neuIp = alt(r.ok[kIp]), neuGer = !!ger && alt(r.ger?.[kGer]);
    if (!neuIp && !neuGer) return;                   // nichts zu speichern (spart Schreibvorgänge)
    if (neuIp) { r.ok[kIp] = now; this.kuerzen(r.ok, v => v); }
    if (neuGer) { r.ger = r.ger || {}; r.ger[kGer] = now; this.kuerzen(r.ger, v => v); }
    await this.s.put("rl", r);
  }
  // Passwort einer Anfrage prüfen: null = in Ordnung, sonst { status, body } für die Antwort
  async pruefen(req, soll) {
    const given = req.headers.get("X-Castle-Pass") || "";
    if (!given) return { status: 401, body: { error: "Passwort fehlt" } };      // kein Rateversuch, wird nicht gezählt
    const ip = anschluss(req.headers.get("CF-Connecting-IP") || "?");
    const name = soll ? "pw:" + await zugangMarke(soll) : "-";   // Freistellung gilt nur für das aktuelle Passwort
    return this.nacheinander(async () => {
      const r = await this.laden(), ger = geraet(req), bis = this.gesperrt(r, ip, ger, name);
      if (bis) return { status: 429, body: { error: "gesperrt", bis } };
      if (soll && await gleich(given, soll)) { await this.treffer(r, ip, ger, name); return null; }
      return { status: 401, body: { error: "Passwort falsch", rest: await this.fehlversuch(r, ip, await zugangMarke(String(soll) + "\n" + given)) } };
    });
  }
}
// Gerätekennung der Seite: 128 Bit Zufall, nur eine Wiedererkennung (kein Zugang – das Passwort wird trotzdem geprüft)
function geraet(req) { const g = req.headers.get("X-Castle-Geraet") || ""; return /^[0-9a-f]{32}$/.test(g) ? g : ""; }
// ---------- Ende: Fehlversuche begrenzen ----------

export class SaugerState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.s = ctx.storage; this.env = env; this.bremse = new Bremse(ctx.storage); this.kette = Promise.resolve();
    // nur für die lokale Prüfung (.dev.vars): andere Roborock-Adresse, Verbindungen ohne TLS
    this.test = env.TEST_KLARTEXT === "1";
  }

  async fetch(req) {
    const url = new URL(req.url);
    const p = await this.bremse.pruefen(req, this.env.LICHT_PASS);
    if (p) return json(req, p.status, p.body);
    try {
      let roh = null;
      if (req.method === "POST") {
        const txt = await kurzLesen(req, MAX_KOERPER);
        if (txt === null) return json(req, 413, { error: "zu groß" });
        try { roh = txt ? JSON.parse(txt) : null; } catch { roh = undefined; }
      }
      const body = roh && typeof roh === "object" && !Array.isArray(roh) ? roh : {};
      const nurPost = fn => (req.method === "POST" ? fn() : Promise.reject(err("nur POST", 405)));
      const ger = geraet(req) || "-";
      switch (url.pathname) {
        case "/check": return json(req, 200, await this.check());
        case "/status": {
          const b = url.searchParams.get("besuch");
          if (b === "0" || b === "1") await this.besuchSetzen(ger, b === "1", true);
          return json(req, 200, await this.status());
        }
        case "/start": return json(req, 200, await nurPost(() => this.befehl("start", body)));
        case "/raeume": return json(req, 200, await nurPost(() => this.befehl("raeume", body)));
        case "/pause": return json(req, 200, await nurPost(() => this.befehl("pause", body)));
        case "/weiter": return json(req, 200, await nurPost(() => this.befehl("weiter", body)));
        case "/station": return json(req, 200, await nurPost(() => this.befehl("station", body)));
        case "/wartung": return json(req, 200, await nurPost(() => this.befehl("wartung", body)));
        case "/quittieren": return json(req, 200, await nurPost(() => this.befehl("quittieren", body)));
        case "/automatik": return json(req, 200, await nurPost(() => this.automatikSetzen(body)));
        case "/plan": return json(req, 200, await nurPost(() => this.planSetzen(roh)));
        case "/plan/ende": return json(req, 200, await nurPost(() => this.planEnde()));
        case "/besuch": return json(req, 200, await nurPost(() => this.besuchSetzen(ger, body.an === true)));
        case "/login/code": return json(req, 200, await nurPost(() => this.loginCode(body)));
        case "/login/anmelden": return json(req, 200, await nurPost(() => this.loginAnmelden(body)));
        case "/abmelden": return json(req, 200, await nurPost(() => this.abmelden()));
        default: return json(req, 404, { error: "unbekannt" });
      }
    } catch (e) {
      // Unerwartetes (Roborock nicht erreichbar, Antwort unlesbar): keine rohe Laufzeit-Meldung nach außen
      if (!(Number.isInteger(e.code) && e.code >= 400 && e.code <= 599)) return json(req, 502, { error: "Saugroboter nicht erreichbar" });
      return json(req, e.code, { error: e.message || "Fehler", ...(e.extra || {}) });
    }
  }

  // immer nur EINE Sitzung zugleich (Status, Befehle, Zeitgeber)
  inKette(fn) { const p = this.kette.then(fn); this.kette = p.catch(() => {}); return p; }

  // ---------- Netz
  erlaubt(u) {   // nur Roborock-Adressen (im lokalen Test auch der Nachbau auf diesem Rechner)
    let x; try { x = new URL(u); } catch { return false; }
    if (x.protocol === "https:" && /(^|\.)roborock\.com$/.test(x.hostname) && !x.username && !x.password) return true;
    return this.test && x.protocol === "http:" && ["127.0.0.1", "localhost"].includes(x.hostname);
  }
  async web(u, opt = {}) {
    if (!this.erlaubt(u)) throw err("Roborock-Adresse ungültig", 502);
    let r;
    try { r = await fetch(u, { ...opt, redirect: "manual", signal: AbortSignal.timeout(WEB_ZEIT) }); }
    catch { throw err("Roborock nicht erreichbar", 502); }
    const d = await r.json().catch(() => null);
    if (!d || typeof d !== "object") throw err("Roborock antwortet unverständlich", 502);
    return d;
  }
  async sitzung(z, fn) {
    const mz = R.mqttZugang(z.rriot, { klartextErlaubt: this.test });
    if (!this.test && !/(^|\.)roborock\.com$/.test(mz.host)) throw err("Broker-Adresse ungültig", 502);
    let sock, s;
    try {
      sock = connect({ hostname: mz.host, port: mz.port }, { secureTransport: mz.tls ? "on" : "off" });
      const w = sock.writable.getWriter(), r = sock.readable.getReader();
      const leitung = { write: b => w.write(b), read: async () => { const x = await r.read(); return x.done ? null : x.value; }, close: () => sock.close() };
      s = new R.Sitzung(leitung, {
        benutzer: mz.benutzer, passwort: mz.passwort, localKey: z.localKey, endpunkt: R.endpunkt(z.rriot.k), fristMs: MQTT_ZEIT,
        themaAbo: R.themaZurueck(z.rriot, mz.benutzer, z.duid), themaPub: R.themaHin(z.rriot, mz.benutzer, z.duid),
      });
      await s.start();
      const erg = await fn(s);
      await this.kontaktOk();
      return erg;
    } catch (e) {
      await this.kontaktFehler(e);
      throw e;
    } finally {
      if (s) await s.ende(); else try { sock?.close(); } catch {}
    }
  }
  async kontaktOk() {
    const k = await this.s.get("kontakt");
    if (!k || k.n135 || Date.now() - k.t > 10 * 60e3) await this.s.put("kontakt", { t: Date.now(), n135: 0 });
    if (await this.s.get("sperre")) await this.s.delete("sperre");
    if (await this.s.get("verloren")) await this.s.delete("verloren");
  }
  async kontaktFehler(e) {
    if (e.code !== 135) return;
    const k = (await this.s.get("kontakt")) || { t: 0, n135: 0 }, sp = (await this.s.get("sperre")) || { stufe: 0 };
    k.n135 = (k.n135 || 0) + 1;
    await this.s.put("kontakt", k);
    await this.s.put("sperre", { bis: Date.now() + Math.min(SPERRE_MAX, SPERRE_MIN * 2 ** sp.stufe), stufe: sp.stufe + 1 });
    // dreimal in Folge abgelehnt (über Stunden): vermutlich ist der Zugang verfallen – neu anmelden anbieten
    if (k.n135 >= 3) await this.s.put("verloren", { t: Date.now(), grund: "abgelehnt" });
  }
  async gesperrt() { const sp = await this.s.get("sperre"); return sp && sp.bis > Date.now() ? sp.bis : 0; }

  // ---------- Anmeldung (E-Mail → Code → Zugang)
  async zaehlen(art, proStunde, proTag) {
    const now = Date.now(), z = (await this.s.get("anmZaehler")) || {}, l = (z[art] || []).filter(t => now - t < 864e5);
    if (l.filter(t => now - t < 3600e3).length >= proStunde || l.length >= proTag) throw err("Zu viele Versuche – bitte später erneut", 429);
    z[art] = [...l, now];
    await this.s.put("anmZaehler", z);
  }
  emailPruefen(e) {
    const m = String(e ?? "").trim();
    if (m.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) throw err("E-Mail-Adresse ungültig", 400);
    return m;
  }
  async basisFinden(email) {
    const liste = this.env.ROBOROCK_BASIS ? [this.env.ROBOROCK_BASIS] : KANDIDATEN;
    let erreicht = false;
    for (const k of liste) {
      let d;
      try { d = await this.web(`${k}/api/v1/getUrlByEmail?${new URLSearchParams({ email, needtwostepauth: "false" })}`, { method: "POST" }); }
      catch { continue; }
      erreicht = true;
      if (d.code === 2003) throw err("E-Mail-Adresse ungültig", 400);
      const x = d.data;
      if (d.code === 200 && x && (x.country || x.countrycode) && typeof x.url === "string" && this.erlaubt(x.url))
        return { url: x.url.replace(/\/+$/, ""), country: String(x.country || ""), countrycode: String(x.countrycode || "") };
    }
    if (!erreicht) throw err("Roborock nicht erreichbar", 502);
    throw err("Zu dieser E-Mail gibt es kein Roborock-Konto", 400);
  }
  async loginCode(b) {
    const email = this.emailPruefen(b.email);
    await this.zaehlen("code", CODE_STUNDE, CODE_TAG);
    const basis = await this.basisFinden(email);
    const clientid = R.clientKennung(email, R.zufallsText(22, URLSICHER));
    const d = await this.web(`${basis.url}/api/v4/email/code/send`, {
      method: "POST",
      headers: { header_clientid: clientid, header_clientlang: "en", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email, type: "login", platform: "" }).toString(),
    });
    if (d.code === 2008) throw err("Zu dieser E-Mail gibt es kein Roborock-Konto", 400);
    if (d.code === 9002) throw err("Roborock: zu viele Code-Anfragen – bitte später erneut", 429);
    if (d.code === 3030) throw err("Konto in dieser Region nicht gefunden", 400);
    if (d.code !== 200) throw err("Roborock lehnt die Anfrage ab", 502);
    await this.s.put("anm", { base: basis.url, country: basis.country, countrycode: basis.countrycode, clientid, bis: Date.now() + ANM_MS, versuche: 0 });
    return { ok: true, gueltig: ANM_MS / 1000 };
  }
  async loginAnmelden(b) {
    const email = this.emailPruefen(b.email), code = String(b.code ?? "").trim();
    if (!/^\d{4,8}$/.test(code)) throw err("Code: 4 bis 8 Ziffern", 400);
    const anm = await this.s.get("anm");
    if (!anm || anm.bis < Date.now()) throw err("Code abgelaufen – bitte neu anfordern", 410);
    if (anm.versuche >= CODE_VERSUCHE) { await this.s.delete("anm"); throw err("Zu viele falsche Codes – bitte neu anfordern", 429); }
    await this.zaehlen("login", LOGIN_STUNDE, LOGIN_TAG);
    const ks = R.zufallsText(16);
    const sig = await this.web(`${anm.base}/api/v3/key/sign?${new URLSearchParams({ s: ks })}`, { method: "POST", headers: { header_clientid: anm.clientid } });
    if (sig.code !== 200 || typeof sig.data?.k !== "string") throw err("Roborock-Anmeldung gestört", 502);
    let major = 14, minor = 0;   // Version der Nutzungsbedingungen (ohne Antwort: wie python-roborock)
    try {
      const a = await this.web(`${anm.base}/api/v3/app/agreement/latest?${new URLSearchParams({ country: anm.country })}`, { headers: { header_clientlang: "en" } });
      if (a.code === 200 && Number.isSafeInteger(a.data?.majorVersion)) { major = a.data.majorVersion; minor = Number.isSafeInteger(a.data.minorVersion) ? a.data.minorVersion : 0; }
    } catch {}
    const r = await this.web(`${anm.base}/api/v4/auth/email/login/code`, {
      method: "POST",
      headers: {
        header_clientid: anm.clientid, "x-mercy-ks": ks, "x-mercy-k": sig.data.k, "Content-Type": "application/x-www-form-urlencoded",
        header_clientlang: "en", header_appversion: VERSION, header_phonesystem: "iOS", header_phonemodel: "iPhone16,1",
      },
      body: new URLSearchParams({ country: anm.country, countryCode: anm.countrycode, email, code, majorVersion: String(major), minorVersion: String(minor) }).toString(),
    });
    if (r.code === 2018) { anm.versuche++; await this.s.put("anm", anm); throw err("Code falsch", 400, { extra: { rest: CODE_VERSUCHE - anm.versuche } }); }
    if (r.code === 3009 || r.code === 3006) throw err("Bitte zuerst in der Roborock-App die Nutzungsbedingungen bestätigen", 400);
    if (r.code === 3039) throw err("Konto in dieser Region unbekannt", 400);
    if (r.code !== 200) throw err("Roborock lehnt die Anmeldung ab", 502);
    const u = r.data || {}, ri = u.rriot || {};
    const txt = v => typeof v === "string" && v.length > 0 && v.length < 300;
    if (!txt(u.token) || ![ri.u, ri.s, ri.h, ri.k, ri.r?.a, ri.r?.m].every(txt) || !this.erlaubt(ri.r.a)) throw err("Roborock-Antwort unvollständig", 502);
    // nur, was der Dienst braucht (kein Name, kein Bild, keine Konto-ID)
    const z = { token: u.token, rriot: { u: ri.u, s: ri.s, h: ri.h, k: ri.k, r: { a: ri.r.a.replace(/\/+$/, ""), m: ri.r.m } }, base: anm.base, clientid: anm.clientid };
    R.mqttZugang(z.rriot, { klartextErlaubt: this.test });   // Broker-Adresse lesbar?
    const g = await this.geraetFinden(z);
    await this.s.delete(["anm", "stand", "wartung", "raeume", "letzte", "lauf", "sperre", "verloren", "kontakt"]);
    await this.s.put("zugang", { ...z, ...g.zugang, konto: L.maske(email), seit: Date.now() });
    await this.s.put("namen", { t: Date.now(), n: g.namen });
    this.stand = null;
    return { ok: true, konto: L.maske(email) };
  }
  async homeId(z) {
    const d = await this.web(`${z.base}/api/v1/getHomeDetail`, { headers: { header_clientid: z.clientid, Authorization: z.token } });
    if (d.code === 2010) throw err("Roborock-Anmeldung abgelaufen", 409, { verloren: true });
    if (d.code !== 200 || !Number.isSafeInteger(d.data?.rrHomeId)) throw err("Kein Zuhause im Roborock-Konto gefunden", 400);
    return d.data.rrHomeId;
  }
  async homeDaten(z, id) {
    const pfad = `/v3/user/homes/${id}`, { kopf } = await R.hawk(z.rriot, pfad, { nonce: R.zufallsText(8, URLSICHER) });
    const d = await this.web(z.rriot.r.a + pfad, { headers: { Authorization: kopf } });
    if (d.success !== true || !d.result || typeof d.result !== "object") throw err("Geräteliste nicht lesbar", 502);
    return d.result;
  }
  raumNamen(res) {
    const n = {};
    for (const r of (Array.isArray(res.rooms) ? res.rooms : []).slice(0, 60))
      if (r && (Number.isSafeInteger(r.id) || typeof r.id === "string") && typeof r.name === "string") n[String(r.id)] = r.name.slice(0, 40);
    return n;
  }
  async geraetFinden(z) {
    const id = await this.homeId(z), res = await this.homeDaten(z, id);
    const prod = new Map((Array.isArray(res.products) ? res.products : []).map(p => [p?.id, p]));
    const alle = [...(Array.isArray(res.devices) ? res.devices : []), ...(Array.isArray(res.receivedDevices) ? res.receivedDevices : [])]
      .map(d => ({ d, p: prod.get(d?.productId) })).filter(x => x.p && /^roborock\.vacuum\./.test(String(x.p.model)));
    if (!alle.length) throw err("Kein Saugroboter im Roborock-Konto gefunden", 400);
    const w = alle.find(x => x.p.model === "roborock.vacuum.a147" && x.d.pv === "1.0") || alle.find(x => x.d.pv === "1.0");
    if (!w) throw err("Dieser Saugroboter nutzt ein anderes Protokoll – noch nicht unterstützt", 400);
    if (!/^[A-Za-z0-9]{1,64}$/.test(String(w.d.duid)) || typeof w.d.localKey !== "string" || !/^[\x21-\x7e]{8,64}$/.test(w.d.localKey)) throw err("Gerätedaten unvollständig", 502);
    return { zugang: { homeId: id, duid: w.d.duid, localKey: w.d.localKey, model: String(w.p.model).slice(0, 60), pv: "1.0", online: w.d.online !== false }, namen: this.raumNamen(res) };
  }
  async abmelden() {
    await this.s.delete(["zugang", "anm", "stand", "wartung", "raeume", "letzte", "namen", "lauf", "auto", "autoLauf", "versuch", "sperre", "kontakt", "verloren"]);
    this.stand = null;
    return { ok: true };
  }
  async zugang() {
    const z = await this.s.get("zugang");
    if (!z) {
      const anm = await this.s.get("anm");
      throw err("Saugroboter nicht eingerichtet", 409, { extra: { eingerichtet: false, codeOffen: !!(anm && anm.bis > Date.now()) } });
    }
    return z;
  }
  async check() {
    const z = await this.s.get("zugang"), k = await this.s.get("kontakt"), v = await this.s.get("verloren");
    return { ok: true, eingerichtet: !!z, verloren: !!(z && v), kontakt: z ? k?.t ?? null : null };
  }

  // ---------- Status
  async status() {
    const z = await this.zugang(), now = Date.now();
    if (this.stand === undefined || this.stand === null) this.stand = (await this.s.get("stand")) || null;
    const st = this.stand;
    const frist = !st?.status ? 0 : now - (this.befehlT || 0) < BEFEHL_PHASE ? CACHE_BEFEHL
      : !st.ok ? CACHE_MS : this.ruhig(st.status) ? CACHE_RUHE : CACHE_MS;
    if (!st || now - st.t >= frist) {
      if (!this.laeuft) this.laeuft = this.inKette(() => this.abruf(z)).finally(() => { this.laeuft = null; });
      try { await this.laeuft; } catch {}
    }
    if (!this.stand?.status) throw err("Saugroboter nicht erreichbar", 502);
    return this.antwort(z, this.stand);
  }
  ruhig(roh) { const a = L.zustandAus(roh); return a.art === "station" && roh.battery >= 100 && !L.fehlerAus(roh); }
  async abruf(z) {
    const now = Date.now(), alt = this.stand || {};
    const neu = { ...alt, t: now, ok: false };
    if (await this.gesperrt()) { this.stand = neu; await this.s.put("stand", neu); return; }
    const [wartung, raeume, letzte] = [await this.s.get("wartung"), await this.s.get("raeume"), await this.s.get("letzte")];
    const schreiben = {};
    try {
      await this.sitzung(z, async s => {
        const roh = (await s.rpc("get_status"))?.[0];
        if (!roh || typeof roh !== "object") throw err("Status unlesbar", 502);
        neu.status = roh; neu.ok = true; neu.kt = now;
        let kaputt = false;
        const wahl = async (m, p) => { if (kaputt) return undefined; try { return await s.rpc(m, p); } catch (e) { if (e.code !== "geraet") kaputt = true; return undefined; } };
        const art = L.zustandAus(roh).art, warAktiv = alt.status && ["aktiv", "pause", "rueck"].includes(L.zustandAus(alt.status).art);
        if (!wartung || now - wartung.t > WARTUNG_MS) { const c = await wahl("get_consumable"); if (c) schreiben.wartung = { t: now, roh: c }; }
        const karte = Number.isSafeInteger(roh.map_status) ? roh.map_status >> 2 : null;
        if (!raeume || now - raeume.t > RAEUME_MS || raeume.karte !== karte) {
          const m = await wahl("get_room_mapping");
          if (Array.isArray(m)) schreiben.raeume = { t: now, karte, map: m.filter(x => Array.isArray(x) && Number.isSafeInteger(x[0])).slice(0, 60).map(x => [x[0], String(x[1] ?? "")]) };
        }
        if (!letzte || now - letzte.t > LETZTE_MS || (warAktiv && (art === "station" || art === "steht"))) {
          const l = await this.letzteLesen(wahl);
          if (l) schreiben.letzte = { t: now, ...l };
        }
      });
    } catch (e) {
      neu.ok = false;
    }
    for (const [k, v] of Object.entries(schreiben)) await this.s.put(k, v);
    this.stand = neu;
    await this.s.put("stand", neu);
    // Lauf erledigt (wieder in der Station): eigenen Auftrag vergessen
    if (neu.ok) {
      const lauf = await this.s.get("lauf"), art = L.zustandAus(neu.status).art;
      if (lauf && ["station", "steht", "aus"].includes(art) && now - lauf.seit > 3 * 60e3) await this.s.delete("lauf");
      await this.namenPruefen(z, schreiben.raeume || raeume);
    }
  }
  async letzteLesen(wahl) {
    const sum = await wahl("get_clean_summary");
    if (sum === undefined) return null;
    const id = L.letzteId(sum);
    if (!id) return { leer: true };
    const l = L.letzteAus(await wahl("get_clean_record", [id]));
    return l || null;
  }
  // Raumnamen über die Web-API: selten (Grenzen von Roborock), bei unbekannten Räumen höchstens stündlich
  async namenPruefen(z, raeume) {
    const n = await this.s.get("namen"), now = Date.now();
    const fehlt = (raeume?.map || []).some(x => x[1] && !(n?.n && x[1] in n.n));
    if (n && now - n.t < NAMEN_MS && !(fehlt && now - n.t > NAMEN_NEU_MS)) return;
    try {
      const res = await this.homeDaten(z, z.homeId);
      await this.s.put("namen", { t: now, n: this.raumNamen(res) });
      const d = [...(res.devices || []), ...(res.receivedDevices || [])].find(x => x?.duid === z.duid);
      if (d && (d.online !== false) !== z.online) await this.s.put("zugang", { ...z, online: d.online !== false });
      await this.homeId(z);   // Token noch gültig? (2010 → neu anmelden)
    } catch (e) {
      if (e.verloren) await this.s.put("verloren", { t: now, grund: "abgelaufen" });
      else if (n) await this.s.put("namen", { ...n, t: now - NAMEN_MS + NAMEN_NEU_MS });   // erst in 1 h wieder versuchen
    }
  }
  async raumListe() {
    const r = await this.s.get("raeume"), n = (await this.s.get("namen"))?.n || {};
    return (r?.map || []).map(([id, iot]) => ({ id, name: n[iot] || `Raum ${id}` }));
  }
  async antwort(z, st) {
    const now = Date.now(), roh = st.status, zz = L.zustandAus(roh);
    const [lauf, letzte, wartung, auto, al, versuch, plan, aus, besuch, verloren, sperre] = await Promise.all(
      ["lauf", "letzte", "wartung", "auto", "autoLauf", "versuch", "plan", "aus", "besuch", "verloren", "sperre"].map(k => this.s.get(k)));
    const cfg = { ...L.AUTO_STANDARD, ...(auto || {}) }, imBesuch = L.besuchAktiv(besuch, now);
    const unterwegs = ["aktiv", "pause", "rueck"].includes(zz.art);
    const n = imBesuch ? null : L.autoNaechster({ auto: cfg, plan, aus: aus || [], tagGelaufen: al?.tag }, now);
    const autoLaeuft = !!(al && !al.zurueck && unterwegs && lauf?.auto);
    const ruht = !cfg.an ? null : imBesuch ? "Besuch" : versuch && n && versuch.von === n.fenster.von ? versuch.grund : null;
    return {
      eingerichtet: true, stand: st.kt || null, erreichbar: !!st.ok && zz.art !== "aus", online: z.online !== false && zz.art !== "aus",
      verloren: !!verloren, gesperrtBis: sperre && sperre.bis > now ? sperre.bis : null,
      zustand: zz, akku: Number.isFinite(roh.battery) ? roh.battery : null, laedt: roh.charge_status === 1 && roh.battery < 100,
      fehler: L.fehlerAus(roh), hinweise: L.hinweiseAus(roh),
      lauf: unterwegs ? {
        seit: lauf?.seit ?? null, raeume: lauf?.raeume || [], auto: !!lauf?.auto,
        prozent: Number.isFinite(roh.clean_percent) ? roh.clean_percent : null, dauer: Number.isFinite(roh.clean_time) ? roh.clean_time : null,
        flaeche: Number.isFinite(roh.clean_area) ? Math.round(roh.clean_area / 1e5) / 10 : null,
      } : null,
      letzte: letzte && !letzte.leer && Number.isFinite(letzte.ende) ? { ende: letzte.ende, dauer: letzte.dauer, flaeche: letzte.flaeche } : null,
      raeume: await this.raumListe(),
      wartung: L.wartungAus(wartung?.roh),
      automatik: { an: cfg.an, ab: cfg.ab, raeume: cfg.raeume, nurNachTag: cfg.nurNachTag, geplant: n ? { von: n.von, bis: n.bis } : null, ruht, laeuft: autoLaeuft },
      planT: plan?.t ?? null, konto: z.konto || null,
    };
  }

  // ---------- Befehle
  async befehl(art, b) {
    const z = await this.zugang();
    if (await this.gesperrt()) throw err("Saugroboter gerade nicht erreichbar", 503);
    const raeume = art === "raeume" ? await this.raumListe() : null;
    let ids = null, modus = null;
    if (art === "start" || art === "raeume") {
      if (b.modus != null) modus = L.motorModus(b.modus, b.leistung ?? null, this.stand?.status || {});
      else if (b.leistung != null) throw err("Saugleistung nur mit Modus", 400);
    }
    if (art === "raeume") {
      if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > 30 || !b.ids.every(x => Number.isSafeInteger(x))) throw err("Räume ungültig", 400);
      ids = [...new Set(b.ids)];
      if (!ids.every(x => raeume.some(r => r.id === x))) throw err("Raum unbekannt", 400);
    }
    if (art === "wartung" && !L.TEIL_NAMEN.has(b.teil)) throw err("Teil unbekannt", 400);
    const ergebnis = await this.inKette(() => this.sitzung(z, async s => {
      const ja = async (m, p) => this.geraetBefehl(s, m, p);
      switch (art) {
        case "start": if (modus) await ja("set_clean_motor_mode", [modus]); await ja("app_start"); return { lauf: { seit: Date.now(), raeume: [], auto: false } };
        case "raeume":
          if (modus) await ja("set_clean_motor_mode", [modus]);
          await ja("app_segment_clean", [{ segments: ids, repeat: 1 }]);
          return { lauf: { seit: Date.now(), raeume: ids.map(i => raeume.find(r => r.id === i).name), ids, auto: false } };
        case "pause": await ja("app_pause"); return {};
        case "weiter": {   // richtig fortsetzen, sonst begänne eine neue Gesamtreinigung
          const st = (await s.rpc("get_status"))?.[0] || {};
          if (st.in_returning === 1) { await this.heim(s); return {}; }
          const m = { 1: "app_start", 2: "resume_zoned_clean", 3: "resume_segment_clean" }[st.in_cleaning];
          if (!m) throw err("Keine unterbrochene Reinigung", 400);
          await ja(m); return {};
        }
        case "station": await this.heim(s); return { heim: true };
        case "wartung": {
          await ja("reset_consumable", [b.teil]);
          const c = await s.rpc("get_consumable").catch(() => null);
          return c ? { wartung: { t: Date.now(), roh: c } } : { wartungAlt: true };
        }
        case "quittieren": {
          const st = (await s.rpc("get_status"))?.[0] || {}, code = st.error_code || st.dock_error_status;
          if (code) await ja("resolve_error", { error_code: code });
          return {};
        }
      }
      return {};
    }).catch(e => { throw e.code === "geraet" || Number.isInteger(e.code) ? e : err("Saugroboter nicht erreichbar", 502); }));
    this.befehlT = Date.now();
    if (ergebnis.lauf) await this.s.put("lauf", ergebnis.lauf);
    if (ergebnis.wartung) await this.s.put("wartung", ergebnis.wartung);
    if (ergebnis.wartungAlt) await this.s.delete("wartung");
    if (ergebnis.heim) { const al = await this.s.get("autoLauf"); if (al && !al.zurueck) await this.s.put("autoLauf", { ...al, zurueck: Date.now() }); }
    if (this.stand) this.stand = { ...this.stand, t: 0 };   // gleich neu lesen
    return { ok: true };
  }
  async geraetBefehl(s, m, p) {
    try { return await s.rpc(m, p); }
    catch (e) {
      if (e.code !== "geraet") throw e;
      const c = e.geraet?.code;
      throw err(c === -10003 ? "Roboter gerade beschäftigt – gleich noch einmal" : "Der Roboter lehnt den Befehl ab", 422);
    }
  }
  // zur Station: direkt nach einer Pause meldet der Roboter oft „gesperrt“ (−10003) – kurz warten und wiederholen
  async heim(s) {
    for (let i = 0; ; i++) {
      try { return await s.rpc("app_charge"); }
      catch (e) {
        if (e.code === "geraet" && e.geraet?.code === -10003 && i < 2) { await new Promise(r => setTimeout(r, 3000)); continue; }
        if (e.code === "geraet") throw err("Der Roboter lehnt die Rückfahrt ab", 422);
        throw e;
      }
    }
  }

  // ---------- Automatik, Plan, Besuch
  async automatikSetzen(b) {
    const neu = { ...L.AUTO_STANDARD, ...((await this.s.get("auto")) || {}), ...L.autoPruefen(b) };
    await this.s.put("auto", neu);
    await this.s.delete("versuch");   // geänderte Einstellung: beim nächsten Takt neu prüfen
    return { ok: true, automatik: neu };
  }
  async planSetzen(b) {   // ersetzt den ganzen Plan (wie beim Heizungsdienst); leere Liste = kein Fenster
    const fenster = L.planPruefen(b, Date.now());
    await this.s.put("plan", { fenster, t: Date.now() });
    await this.taktSicher();
    return { ok: true, fenster };
  }
  async planEnde() {   // „Wir sind da“: laufendes Fenster auslassen; hat die Automatik gestartet, geht der Roboter zur Station
    const now = Date.now(), plan = (await this.s.get("plan")) || { fenster: [] };
    const lf = plan.fenster.find(f => f.von <= now && f.bis > now), al = await this.s.get("autoLauf");
    const aus = (await this.s.get("aus")) || [];
    for (const von of [lf?.von, al && !al.zurueck ? al.von : null]) if (von != null && !aus.includes(von)) aus.push(von);
    await this.s.put("aus", aus.slice(-20));
    if (lf) await this.s.put("plan", { ...plan, fenster: plan.fenster.filter(f => f !== lf) });
    await this.taktSicher();
    const nach = await this.s.get("autoLauf");
    return { ok: true, station: !!(al && !al.zurueck && nach?.zurueck) };
  }
  async besuchSetzen(ger, an, still = false) {
    const b = (await this.s.get("besuch")) || {}, now = Date.now(), alt = b[ger];
    if (still && alt && alt.an === an && now - alt.t < 3600e3) return { ok: true };   // spart Schreibvorgänge
    b[ger] = { an, t: now };
    for (const k of Object.keys(b).sort((x, y) => b[x].t - b[y].t).slice(0, Math.max(0, Object.keys(b).length - 20))) delete b[k];
    await this.s.put("besuch", b);
    return { ok: true };
  }

  // Zeitgeber (und nach Planänderungen): Rückfahrt nach Fensterende, Start der Automatik
  async takt() { await this.taktSicher(); }
  async taktSicher() { try { await this.inKette(() => this.taktLauf()); } catch { console.log("Saugroboter: Automatik gestört"); } }
  async taktLauf() {
    const z = await this.s.get("zugang");
    if (!z) return;
    const now = Date.now();
    const [auto, plan, aus, besuch, al, versuch] = await Promise.all(["auto", "plan", "aus", "besuch", "autoLauf", "versuch"].map(k => this.s.get(k)));
    // 1) von der Automatik gestartet und das Fenster ist vorbei, entfallen oder per „Wir sind da“ beendet → zur Station
    if (al && !al.zurueck) {
      const w = (plan?.fenster || []).find(f => f.von === al.von && !(aus || []).includes(f.von));
      if (!w || now >= w.bis) {
        // gelingt es nicht, versucht es der nächste Takt erneut – höchstens 3 h über das Fensterende hinaus
        if (now > al.bis + AUTO_HEIM_BIS) { await this.s.put("autoLauf", { ...al, zurueck: now }); return; }
        if (await this.gesperrt()) return;
        await this.sitzung(z, async s => {
          const st = (await s.rpc("get_status"))?.[0] || {};
          if (["aktiv", "pause"].includes(L.zustandAus(st).art)) await this.heim(s);
        });
        await this.s.put("autoLauf", { ...al, zurueck: now });
        if (this.stand) this.stand = { ...this.stand, t: 0 };
        return;
      }
    }
    // 2) Start: an, kein Besuch, Plan sagt „beide weg“, Zeitfenster passt, heute noch nicht – erst dann der Roboter selbst
    const cfg = { ...L.AUTO_STANDARD, ...(auto || {}) };
    if (!cfg.an || L.besuchAktiv(besuch, now)) return;
    const n = L.autoNaechster({ auto: cfg, plan, aus: aus || [], tagGelaufen: al?.tag }, now);
    if (!n || !n.faellig) return;
    if (versuch && versuch.von === n.fenster.von && now - versuch.t < AUTO_WIEDER) return;
    if (await this.gesperrt()) { await this.s.put("versuch", { von: n.fenster.von, t: now, grund: "nicht erreichbar" }); return; }
    const raeume = await this.raumListe();
    try {
      await this.sitzung(z, async s => {
        const st = (await s.rpc("get_status"))?.[0];
        if (!st || typeof st !== "object") throw err("Status unlesbar", 502);
        let letzte = await this.s.get("letzte");
        if (cfg.nurNachTag) {   // immer frisch: auch eine Reinigung per Roborock-App seit dem letzten Abruf zählt
          const l = await this.letzteLesen(async (m, p) => s.rpc(m, p).catch(() => undefined));
          if (l) { letzte = { t: now, ...l }; await this.s.put("letzte", letzte); }
        }
        const grund = L.autoGeraet(st, letzte && !letzte.leer ? letzte.ende : null, cfg, now);
        if (grund) { await this.s.put("versuch", { von: n.fenster.von, t: now, grund }); return; }
        const segs = cfg.raeume.filter(id => raeume.some(r => r.id === id));
        if (cfg.raeume.length && !segs.length) { await this.s.put("versuch", { von: n.fenster.von, t: now, grund: "gewählte Räume unbekannt" }); return; }
        if (segs.length) await s.rpc("app_segment_clean", [{ segments: segs, repeat: 1 }]); else await s.rpc("app_start");
        await this.s.put("autoLauf", { tag: L.berlin(now).tag, von: n.fenster.von, bis: n.fenster.bis, t: now });
        await this.s.put("lauf", { seit: now, raeume: segs.map(i => raeume.find(r => r.id === i).name), ids: segs, auto: true });
        await this.s.delete("versuch");
        if (this.stand) this.stand = { ...this.stand, t: 0 };
      });
    } catch (e) {
      await this.s.put("versuch", { von: n.fenster.von, t: now, grund: e.code === "geraet" ? "Roboter lehnt ab" : "nicht erreichbar" });
    }
  }
}
