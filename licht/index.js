// Katzingers Castle – Licht (Philips Hue über die offizielle Remote API)
// Eigener Cloudflare-Dienst mit eigenem Passwort (LICHT_PASS), getrennt von Heizung und Arbeitsweg.
// Secrets: HUE_CLIENT_ID, HUE_CLIENT_SECRET, LICHT_PASS; optional WLAN_NAME, WLAN_PASS (Gäste-WLAN für den QR-Code). Zugang zu Hue wird hier verwahrt, nie auf der Seite.

const ORIGINS = ["https://sisko2891.github.io"];
const HUE = "https://api.meethue.com";
const ID = /^[0-9a-f-]{20,64}$/i;   // Hue-Kennungen (UUID) – nichts anderes darf in eine Hue-Adresse gelangen
const HUE_ZEIT = 15e3;      // Zeitlimit je Anfrage an Hue – eine hängende Verbindung blockiert sonst den ganzen Dienst
const MAX_KOERPER = 4096;   // Obergrenze für den Körper einer Anfrage (Byte) – wie bei Heizung und Saugroboter
const NUR_POST = new Set(["/set", "/szene", "/allesaus", "/login/start"]);   // schaltende Wege (Kater, Notiz, Haushalt: GET liest nur)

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
const escH = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const page = (title, text) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escH(title)}</title>` +
  `<body style="font:17px system-ui;background:#0f1b2d;color:#f4f6fa;display:grid;place-items:center;min-height:90vh;text-align:center;padding:20px">` +
  `<div><h1 style="font-size:1.3rem">${escH(title)}</h1><p>${escH(text)}</p></div></body>`,
  { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    // Anfragen ganz ohne Passwort sofort abweisen – sie wecken den Speicher-Dienst gar nicht erst. Ausnahme: der Rücksprung
    // von Hue; er gilt nur mit der einmaligen Kennung aus dem Anmelde-Link, deren Form schon hier geprüft wird.
    const url = new URL(req.url);
    if (url.pathname === "/callback") {
      const st = url.searchParams.get("state") || "", code = url.searchParams.get("code") || "";
      if (req.method !== "GET" || !/^[0-9a-f-]{36}$/.test(st) || code.length > 400)
        return page("Anmeldung abgelaufen", "Bitte auf der Seite erneut „Hue verbinden“ tippen.");
    } else if (!req.headers.get("X-Castle-Pass")) return json(req, 401, { error: "Passwort fehlt" });
    // angekündigt zu großer Körper: sofort abweisen (der Speicher-Dienst liest ohnehin höchstens MAX_KOERPER Byte)
    const laenge = req.method === "POST" ? req.headers.get("Content-Length") : null;
    if (laenge !== null && laenge !== "" && !(Number(laenge) >= 0 && Number(laenge) <= MAX_KOERPER)) return json(req, 413, { error: "zu groß" });
    return env.LICHT.get(env.LICHT.idFromName("licht")).fetch(req);
  },
};

const err = (msg, code) => Object.assign(new Error(msg), { code });
const KUERZEL = /^\p{Lu}$/u;   // Notiz-Absender: ein Großbuchstabe
// Notiz als Formular: aktion, text, von, optional id und gilt (heute | morgen | leer = bis erledigt)
function formNotiz(roh) {
  // erst zerlegen, dann je Feld begrenzen (Kürzen des rohen Texts schnitte spätere Felder wie „gilt“ still ab)
  const t = String(roh);
  if (t.length > 20000) throw err("Formular zu groß", 413);
  const f = new URLSearchParams(t), o = {};
  for (const k of ["aktion", "text", "von", "id"]) if (f.has(k)) o[k] = f.get(k).slice(0, 1000);
  if (!o.aktion && o.text != null) o.aktion = "neu";
  if (o.von) o.von = o.von.trim().toUpperCase();
  const g = (f.get("gilt") || "").trim().toLowerCase();
  if (g && g !== "heute" && g !== "morgen") throw err("gilt: heute, morgen oder leer", 400);   // sonst hinge sie still „bis erledigt“
  if (g === "heute" || g === "morgen") {   // bis Mitternacht (Berlin) des Tages bzw. des Folgetags
    const tag = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    const mitternacht = d => { const t = Date.parse(d + "T00:00:00Z"); const off = (new Date(t).toLocaleString("sv-SE", { timeZone: "Europe/Berlin", hour12: false }).slice(11, 13) | 0); return t - off * 3600e3; };
    const plus = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
    o.bis = mitternacht(plus(tag, g === "heute" ? 1 : 2));
  }
  return o;
}

// ---------- Fehlversuche begrenzen (in allen Diensten gleich) ----------
const MAX_FAILS_IP = 5, FAIL_WINDOW = 15 * 60e3;               // 5 Fehlversuche je Anschluss in 15 min
const MAX_FAILS_ALL = 30, ALL_WINDOW = 3600e3, LOCK = 3600e3;  // 30 Fehlversuche insgesamt je Stunde -> 1 h Sperre für Unbekannte
const MAX_FAILS_TAG = 100, TAG_WINDOW = 24 * 3600e3;            // und höchstens 100 am Tag -> Sperre für Unbekannte bis zum Ende dieser 24 h
const OK_TTL = 30 * 864e5, MAX_EINTRAEGE = 400;
const MAX_FAILS_QUELLE = 20;   // Freigestellte (Zuhause, bekannte Geräte): je Quelle und Ablage höchstens 20 verschiedene Fehlversuche in 24 h
const VORHER_TTL = 7 * 864e5;  // nach einem Passwortwechsel: Adressen, an denen der vorige Zugang in den letzten 7 Tagen richtig war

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
// (Gerätekennungen; eine Adresse, an der der vorige Zugang richtig war, darf das neue Passwort weiter versuchen – siehe vorher())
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
    r.qt = r.qt || {};
    for (const k of Object.keys(r.qt)) if (!(now - r.qt[k].t < TAG_WINDOW)) delete r.qt[k];
    // Freistellungen gelten je Ablage („name|adresse“ bzw. „name|gerät“); Einträge der früheren Fassung ohne Ablage fallen weg
    for (const o of [r.ok, r.ger]) for (const k of Object.keys(o)) if (!k.includes("|")) delete o[k];
    for (const k of Object.keys(r.ger)) if (now - r.ger[k] > OK_TTL) delete r.ger[k];
    for (const k of Object.keys(r.ip)) if (now - r.ip[k].t > FAIL_WINDOW) delete r.ip[k];
    for (const k of Object.keys(r.ok)) if (now - r.ok[k] > OK_TTL) delete r.ok[k];
    if (now - r.alle.t > ALL_WINDOW) r.alle = { n: 0, t: now };
    // Einträge der früheren Fassung mit Klartext-Adresse einmalig auf die Marke umschlüsseln (das Zuhause bleibt frei)
    const istMarke = a => /^h[0-9a-f]{32}$/.test(a);
    let um = false;
    for (const k of Object.keys(r.ip)) if (!istMarke(k)) {
      const m = await this.marke(k);
      if (!r.ip[m] || r.ip[m].n < r.ip[k].n) r.ip[m] = r.ip[k];
      delete r.ip[k]; um = true;
    }
    for (const k of Object.keys(r.ok)) {
      const i = k.indexOf("|"), a = k.slice(i + 1);
      if (i < 0 || istMarke(a)) continue;
      const m = k.slice(0, i) + "|" + await this.marke(a);
      r.ok[m] = Math.max(r.ok[m] || 0, r.ok[k]); delete r.ok[k]; um = true;
    }
    if (um) await this.s.put("rl", r);
    return r;
  }
  // Pseudonym eines Anschlusses: HMAC mit zufälligem Schlüssel, der nur in diesem Speicher liegt. Gespeichert wird so nie die
  // Adresse selbst – gleiche Adresse ergibt dieselbe Marke, Sperren und Freistellungen wirken wie bisher. (Kein Schutz gegen
  // jemanden, der den ganzen Speicher samt Schlüssel lesen kann; nur Datensparsamkeit.)
  marke(ip) {
    if (!this.salz) {
      const p = this.salz = (async () => {
        let s = await this.s.get("rlSalz");
        if (!(typeof s === "string" && /^[0-9a-f]{64}$/.test(s))) {
          s = [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, "0")).join("");
          await this.s.put("rlSalz", s);
        }
        return crypto.subtle.importKey("raw", new TextEncoder().encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      })();
      p.catch(() => { if (this.salz === p) this.salz = null; });   // Speicherfehler: beim nächsten Mal neu versuchen
    }
    return this.salz.then(async k => "h" + [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(String(ip))))]
      .slice(0, 16).map(x => x.toString(16).padStart(2, "0")).join(""));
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
    // Freigestellte haben dafür eine eigene Tagesgrenze (sonst 5 je 15 min = 480 am Tag): ein bekanntes Gerät nur seinen eigenen
    // Zähler (ein Gast im WLAN sperrt die Geräte der Bewohner nicht aus), sonst den der Adresse
    const k = this.quelle(r, ip, ger, name), q = k && r.qt[k];
    if (q && q.h.length >= MAX_FAILS_QUELLE) return q.t + TAG_WINDOW;
    if (r.sperre > Date.now() && !k) return r.sperre;
    return 0;
  }
  // freigestellte Quelle dieser Anfrage als Schlüssel ihres Tageszählers, sonst "" (Datenabgleich "" und „-“: nie)
  quelle(r, ip, ger, name) {
    if (!name || name === "-") return "";
    if (ger && r.ger?.[name + "|" + ger]) return "g:" + name + "|" + ger;
    if (r.ok[name + "|" + ip] || this.vorher(r, ip, name)) return "a:" + name + "|" + ip;
    return "";
  }
  // Nach einem PIN-/Passwortwechsel: Eine Adresse, an der ein früherer Zugang DIESER Ablage in den letzten 7 Tagen richtig war
  // (das Zuhause), darf das neue Passwort trotz allgemeiner Sperre versuchen – sonst sperrt ein Angreifer, der die Sperre hält,
  // den Besitzer nach dem Wechsel aus. Nur Adressen, keine Gerätekennungen; die Grenzen je Anschluss und je Tag gelten.
  vorher(r, ip, name) {
    const i = name.lastIndexOf(":");
    if (i < 1) return false;
    const ablage = name.slice(0, i + 1), now = Date.now();   // "pw:" bzw. "privat:", "kalender:" …
    return Object.keys(r.ok).some(k => { const j = k.indexOf("|"); return k.slice(j + 1) === ip && k.startsWith(ablage) && now - r.ok[k] < VORHER_TTL; });
  }
  // spur: Kurzmarke des falschen Zugangs. Dasselbe falsche Passwort noch einmal (mehrere Geräte mit dem alten Passwort nach
  // einem Wechsel, gleichzeitige Anfragen eines Geräts) ist kein neuer Rateversuch: zählt je Anschluss nur einmal
  async fehlversuch(r, ip, spur = "", ger = "", name = "") {
    const now = Date.now(), alt = r.ip[ip];
    if (spur && alt?.h?.includes(spur)) return Math.max(0, MAX_FAILS_IP - alt.n);   // kein Schreibvorgang
    const h = [...(alt?.h || []), spur].filter(Boolean).slice(-MAX_FAILS_IP);
    r.ip[ip] = { n: (alt?.n || 0) + 1, t: alt?.t || now, ...(h.length ? { h } : {}) };
    r.alle.n++; r.tag.n++;
    // Tageszähler je freigestellter Quelle (Gerät und Adresse): dasselbe falsche Passwort zählt dort den ganzen Tag nur einmal
    if (name && name !== "-") for (const k of [ger && r.ger?.[name + "|" + ger] && "g:" + name + "|" + ger, (r.ok[name + "|" + ip] || this.vorher(r, ip, name)) && "a:" + name + "|" + ip].filter(Boolean)) {
      const q = r.qt[k] || (r.qt[k] = { t: now, h: [] }), s = spur || "-" + now;
      if (!q.h.includes(s) && q.h.length < MAX_FAILS_QUELLE) q.h.push(s);
    }
    this.kuerzen(r.qt, v => v.t);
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
    const ip = await this.marke(anschluss(req.headers.get("CF-Connecting-IP") || "?"));   // await zwingend
    const name = soll ? "pw:" + await zugangMarke(soll) : "-";   // Freistellung gilt nur für das aktuelle Passwort
    return this.nacheinander(async () => {
      const r = await this.laden(), ger = geraet(req), bis = this.gesperrt(r, ip, ger, name);
      if (bis) return { status: 429, body: { error: "gesperrt", bis } };
      if (soll && await gleich(given, soll)) { await this.treffer(r, ip, ger, name); return null; }
      return { status: 401, body: { error: "Passwort falsch", rest: await this.fehlversuch(r, ip, await zugangMarke(String(soll) + "\n" + given), ger, name) } };
    });
  }
}
// Gerätekennung der Seite: 128 Bit Zufall, nur eine Wiedererkennung (kein Zugang – das Passwort wird trotzdem geprüft)
function geraet(req) { const g = req.headers.get("X-Castle-Geraet") || ""; return /^[0-9a-f]{32}$/.test(g) ? g : ""; }
// ---------- Ende: Fehlversuche begrenzen ----------


export class LichtState {
  constructor(ctx, env) { this.s = ctx.storage; this.env = env; this.bremse = new Bremse(ctx.storage); this.nzKette = Promise.resolve(); }

  async fetch(req) {
    const url = new URL(req.url);
    // Rücksprung von Hue nach der Anmeldung: ohne Passwort, aber nur mit gültigem Einmal-Code (state)
    if (url.pathname === "/callback") return this.callback(url);

    const p = await this.bremse.pruefen(req, this.env.LICHT_PASS);
    if (p) return json(req, p.status, p.body);
    if (!this.geputzt) { this.geputzt = true; await this.nzPutzenPlanen().catch(() => {}); }   // Altbestand einmal aufräumen
    try {
      // Formular (z. B. aus einer Handy-App wie „HTTP Shortcuts“ oder einem iPhone-Kurzbefehl) nur für Notizen –
      // dort muss niemand Sonderzeichen im Text für JSON maskieren; sonst wie bisher JSON
      const art = req.headers.get("Content-Type") || "", notizPost = req.method === "POST" && url.pathname === "/notiz";
      let body = {};
      if (req.method === "POST") {
        const roh = await kurzLesen(req, MAX_KOERPER).catch(() => "");   // abgebrochene Übertragung wie bisher: leer
        if (roh === null) throw err(notizPost ? "zu groß (Feld „text“ als Text, nicht als Datei senden)" : "zu groß", 413);
        if (notizPost && /application\/x-www-form-urlencoded/i.test(art)) body = formNotiz(roh);
        else if (notizPost && /multipart\/form-data/i.test(art)) {   // „Formular“ in iPhone-Kurzbefehlen bzw. „Form data (multipart)“
          // erst begrenzt lesen, dann zerlegen (die Trennlinie steht in der Kopfzeile Content-Type, deshalb mitgeben)
          const fd = await new Response(roh, { headers: { "Content-Type": art } }).formData().catch(() => null);
          if (!fd) throw err("Formular nicht lesbar", 400);
          const q = new URLSearchParams();
          for (const [k, v] of fd) if (typeof v === "string") q.append(k, v.slice(0, 1000));
          if (!q.has("text") && !q.has("aktion")) throw err("Text fehlt (Feld „text“ als Text, nicht als Datei)", 400);
          body = formNotiz(q.toString());
        } else { try { body = JSON.parse(roh) || {}; } catch { body = {}; } }   // wie req.json(): leer/ungültig/null -> {}
      }
      // schaltende Wege nur per POST (ein GET – Link, Vorabruf – löst nichts aus); das Passwort ist oben schon geprüft
      if (NUR_POST.has(url.pathname) && req.method !== "POST") return json(req, 405, { error: "nur POST" });
      switch (url.pathname) {
        case "/check": return json(req, 200, { ok: true });   // auch für den Saugroboter-Dienst (Bindung an LichtState: Klasse und Weg nicht umbenennen)
        case "/status": return json(req, 200, await this.status());
        case "/set": return json(req, 200, await this.set(body));
        case "/szene": return json(req, 200, await this.szene(body.id));
        case "/allesaus": return json(req, 200, await this.allesAus());
        case "/login/start": return json(req, 200, await this.loginStart(url));
        case "/kater": return json(req, 200, req.method === "POST" ? await this.katerSet(body) : await this.kater());
        case "/wlan": return json(req, 200, this.wlan());
        case "/notiz": return json(req, 200, req.method === "POST" ? await this.notizSet(body) : { notizen: await this.notizen() });
        case "/haushalt": return json(req, 200, { haushalt: req.method === "POST" ? await this.hhSet(body) : await this.haushalt() });
        default: return json(req, 404, { error: "unbekannt" });
      }
    } catch (e) {
      // Unerwartetes (Hue nicht erreichbar oder Antwort unlesbar): keine rohe Laufzeit-Meldung nach außen
      if (!(Number.isInteger(e.code) && e.code >= 400 && e.code <= 599)) return json(req, 502, { error: "Hue gerade nicht erreichbar" });
      return json(req, e.code, { error: e.message || "Fehler" });
    }
  }

  // ---------- Anmeldung bei Hue (einmalig, OAuth) ----------
  async loginStart(url) {
    if (!this.env.HUE_CLIENT_ID || !this.env.HUE_CLIENT_SECRET) throw err("Hue-Zugangsdaten fehlen (Secrets)", 501);
    const state = crypto.randomUUID();
    await this.s.put("state", { v: state, until: Date.now() + 10 * 60e3 });
    const q = new URLSearchParams({ client_id: this.env.HUE_CLIENT_ID, response_type: "code", state });
    return { link: `${HUE}/v2/oauth2/authorize?${q}` };
  }
  async callback(url) {
    const st = await this.s.get("state");
    if (!st || st.until < Date.now() || url.searchParams.get("state") !== st.v)
      return page("Anmeldung abgelaufen", "Bitte auf der Seite erneut „Hue verbinden“ tippen.");
    await this.s.delete("state");
    const code = url.searchParams.get("code");
    if (!code) return page("Anmeldung abgebrochen", "Hue hat keine Freigabe erteilt.");
    try {
      await this.tokenRequest({ grant_type: "authorization_code", code });
      // Zugang auf der Bridge anlegen (virtueller Knopfdruck + App-Schlüssel)
      const tok = (await this.s.get("access")).t;
      await fetch(`${HUE}/route/api/0/config`, { method: "PUT", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify({ linkbutton: true }), signal: AbortSignal.timeout(HUE_ZEIT) });
      const r = await fetch(`${HUE}/route/api`, { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify({ devicetype: "katzingers#castle" }), signal: AbortSignal.timeout(HUE_ZEIT) });
      const d = await r.json().catch(() => []);
      const user = d?.[0]?.success?.username;
      if (!user) throw new Error(d?.[0]?.error?.description || "Bridge hat keinen Zugang erteilt");
      await this.s.put("appkey", user);
      await this.s.delete("meta");
      return page("Hue verbunden ✓", "Du kannst dieses Fenster schließen und zur Seite zurückkehren.");
    } catch (e) {
      return page("Verbindung fehlgeschlagen", String(e.message || e));
    }
  }
  async tokenRequest(params) {
    const basic = btoa(`${this.env.HUE_CLIENT_ID}:${this.env.HUE_CLIENT_SECRET}`);
    const r = await fetch(`${HUE}/v2/oauth2/token`, {
      method: "POST", headers: { Authorization: "Basic " + basic, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(), signal: AbortSignal.timeout(HUE_ZEIT),
    });
    const t = await r.json().catch(() => ({}));
    if (!r.ok || !t.access_token) {
      const e = err(`Hue-Anmeldung abgelehnt (${t.error || r.status})`, r.status === 400 || r.status === 401 ? 409 : 502);
      e.hueError = t.error; throw e;
    }
    await this.s.put("access", { t: t.access_token, until: Date.now() + ((t.expires_in || 3600) - 300) * 1000 });
    if (t.refresh_token) await this.s.put("refresh", t.refresh_token);
    return t.access_token;
  }
  async token() {
    const a = await this.s.get("access");
    if (a && a.until > Date.now()) return a.t;
    // nur eine Erneuerung gleichzeitig (Refresh-Token kann bei Nutzung ersetzt werden)
    if (!this.refreshing) this.refreshing = (async () => {
      const a2 = await this.s.get("access");
      if (a2 && a2.until > Date.now()) return a2.t;
      const rt = await this.s.get("refresh");
      if (!rt) throw err("Hue nicht verbunden", 409);
      try { return await this.tokenRequest({ grant_type: "refresh_token", refresh_token: rt }); }
      catch (e) {
        const now = await this.s.get("refresh");
        if (now && now !== rt) return this.tokenRequest({ grant_type: "refresh_token", refresh_token: now });
        if (e.hueError === "invalid_grant") await this.s.delete("refresh");
        throw e;
      }
    })().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }
  async clip(method, path, body, nochmal = true) {
    const key = await this.s.get("appkey");
    if (!key) throw err("Hue nicht verbunden", 409);
    const tok = await this.token();
    const r = await fetch(`${HUE}/route/clip/v2/resource${path}`, {
      method, headers: { Authorization: "Bearer " + tok, "hue-application-key": key, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(HUE_ZEIT),
    });
    if (r.status === 429) throw err("Hue: zu viele Anfragen, gleich wieder", 429);
    // Zugang nicht mehr gültig: einmal mit frischem Token versuchen, sonst „neu verbinden“ melden (statt dauerhaft Fehler 502)
    // nur das Token verwerfen, mit dem die Ablehnung kam – ein gerade von einer anderen Anfrage erneuertes bleibt
    if (r.status === 401 && nochmal) { if ((await this.s.get("access"))?.t === tok) await this.s.delete("access"); return this.clip(method, path, body, false); }
    if (r.status === 401 || (r.status === 403 && method === "GET")) throw err("Hue-Zugang ungültig – bitte neu verbinden", 409);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw err(`Hue-Fehler ${r.status}${d.errors?.[0]?.description ? " – " + d.errors[0].description : ""}`, 502);
    return d.data || [];
  }

  // ---------- Hausherr: Futter & Katzenklo (nur Zeitpunkte) ----------
  async kater() {
    // wlan: nur die Angabe, ob Gäste-WLAN-Daten hinterlegt sind (die Daten selbst gibt nur /wlan heraus)
    // notizen: die Notizen an der Wand kommen mit derselben Abfrage mit (kein zusätzlicher Abruf der Seite)
    return { futter: (await this.s.get("k:futter")) || null, klo: (await this.s.get("k:klo")) || null, wlan: !!(this.env.WLAN_NAME && this.env.WLAN_PASS),
      notizen: await this.notizen(), absender: await this.absender(), haushalt: await this.haushalt() };
  }

  // ---------- Haushalt: wiederkehrende Aufgaben ----------
  // Höchstens 30. Gespeichert wird nur, was die Seite anzeigt: { id, name, tage: Abstand in Tagen, wer: "du"|"sie"|"ab" (abwechselnd)|"",
  // dran: "du"|"sie" (nur bei „ab“), zuletzt: Zeitpunkt (ms) oder null = noch nie, hinweis, link (https) } – dazu intern
  // vor: {zuletzt, dran, t} für „Rückgängig“ (10 min), das nicht mit hinausgeht.
  async hhAlle() { const l = await this.s.get("hh"); return Array.isArray(l) ? l : []; }
  async haushalt() { return (await this.hhAlle()).map(({ vor, ...a }) => a); }
  hhSet(body) { const p = this.nzKette.then(() => this.hhAendern(body)); this.nzKette = p.catch(() => {}); return p; }   // nacheinander, wie die Notizen
  async hhAendern(b = {}) {
    const now = Date.now(), liste = await this.hhAlle(), aktion = b.aktion;
    const finde = () => { const a = typeof b.id === "string" && /^[0-9a-f]{12}$/.test(b.id) ? liste.find(x => x.id === b.id) : null; if (!a) throw err("Aufgabe fehlt", 404); return a; };
    if (aktion === "neu" || aktion === "aendern") {
      const name = String(b.name ?? "").replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
      if (!name.replace(/[\p{Cf}\p{Z}\p{M}\s\u115F\u1160\u3164\uFFA0\u2800]/gu, "")) throw err("Name fehlt", 400);
      if ([...name].length > 60) throw err("Name: höchstens 60 Zeichen", 400);
      if (!Number.isInteger(b.tage) || b.tage < 1 || b.tage > 400) throw err("Abstand: 1 bis 400 Tage", 400);
      const wer = b.wer ?? "";
      if (!["", "du", "sie", "ab"].includes(wer)) throw err("wer: du, sie, ab oder leer", 400);
      const dran = wer === "ab" ? (b.dran === "sie" ? "sie" : "du") : null;
      const zuletzt = b.zuletzt ?? null;
      if (zuletzt !== null && !(Number.isFinite(zuletzt) && zuletzt <= now + 60e3 && zuletzt >= now - 800 * 864e5)) throw err("Zeitpunkt ungültig", 400);
      // Hinweis: Zeilenumbrüche bleiben, andere Steuerzeichen nicht
      const hinweis = String(b.hinweis ?? "").replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n]/gu, " ").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      if ([...hinweis].length > 800) throw err("Hinweis: höchstens 800 Zeichen", 400);
      const link = String(b.link ?? "").trim();
      if (link && !(link.length <= 300 && /^https:\/\/[^\s<>"'`\\]+$/.test(link) && URL.canParse(link))) throw err("Link: nur eine https-Adresse", 400);
      const felder = { name, tage: b.tage, wer, dran, zuletzt, hinweis, link };
      if (aktion === "neu") {
        if (liste.length >= 30) throw err("Höchstens 30 Aufgaben", 409);
        liste.push({ id: crypto.randomUUID().replace(/-/g, "").slice(0, 12), ...felder });
      } else { const a = finde(); delete a.vor; Object.assign(a, felder); }
    } else if (aktion === "erledigt") {
      const a = finde();
      a.vor = { zuletzt: a.zuletzt ?? null, dran: a.dran ?? null, t: now };
      a.zuletzt = now;
      if (a.wer === "ab") a.dran = a.dran === "du" ? "sie" : "du";   // abwechselnd: der andere ist als Nächstes dran
    } else if (aktion === "zurueck") {
      const a = finde();
      if (!a.vor || now - a.vor.t > 10 * 60e3) throw err("nichts zum Zurücknehmen", 409);
      a.zuletzt = a.vor.zuletzt; a.dran = a.vor.dran; delete a.vor;
    } else if (aktion === "loeschen") {
      liste.splice(liste.indexOf(finde()), 1);
    } else throw err("unbekannt", 400);
    await this.s.put("hh", liste);
    return liste.map(({ vor, ...a }) => a);
  }

  // ---------- Notizen an der Wand ----------
  // Höchstens drei gleichzeitig, je bis 200 Zeichen. Gespeichert wird nur, was die Seite anzeigt:
  // { id, t: geschrieben, von: Kürzel, text, bis: Ablauf (ms) oder null = bis erledigt, gelesen: Zeitpunkt oder null }
  async notizen(now = Date.now()) {
    const alle = (await this.s.get("nz")) || [];
    return alle.filter(n => !n.bis || n.bis > now);
  }
  // Abgelaufene und erledigte Notizen (nach den 5 min für „Rückgängig“) wirklich löschen, nicht nur ausblenden –
  // per Wecker des Speicher-Dienstes zum nächsten Ablauf, über dieselbe Kette wie Änderungen
  nzPutzenPlanen() { const p = this.nzKette.then(() => this.nzPutzen()); this.nzKette = p.catch(() => {}); return p; }
  async nzPutzen(now = Date.now()) {
    const alle = (await this.s.get("nz")) || [], wegAlt = await this.s.get("nz:weg"), weg = Array.isArray(wegAlt) ? wegAlt : [];
    const nz = alle.filter(n => !n.bis || n.bis > now), w = weg.filter(x => x && x.n && now - x.t <= 5 * 60e3);
    if (nz.length !== alle.length || w.length !== weg.length) await this.s.put({ nz, "nz:weg": w });
    await this.nzWecker(nz, w, now);
  }
  async nzWecker(nz, weg, now) {
    if (!this.s.setAlarm) return;
    const t = [...nz.filter(n => n.bis).map(n => n.bis), ...weg.map(x => x.t + 5 * 60e3)].filter(x => x > now);
    const soll = t.length ? Math.min(...t) + 1000 : null, ist = this.s.getAlarm ? await this.s.getAlarm() : undefined;
    if (soll === ist) return;   // nichts zu ändern (spart Schreibvorgänge beim Aufwachen)
    if (soll) await this.s.setAlarm(soll); else await this.s.deleteAlarm();
  }
  // Wer schreibt: höchstens zwei Kürzel (je ein Großbuchstabe). Sie liegen nur im Speicher des Dienstes, nicht im Projekt –
  // die ersten beiden, die eine Notiz schreiben, sind es; die Reihenfolge bestimmt die Farbe auf der Seite.
  async absender() {
    const a = await this.s.get("nz:abs");
    return Array.isArray(a) ? a : [];
  }
  async alarm() { await this.nzPutzenPlanen(); }
  // Änderungen laufen nacheinander: zwei Geräte, die gleichzeitig schreiben, überschreiben sich nicht gegenseitig
  notizSet(body) { const p = this.nzKette.then(() => this.notizAendern(body)); this.nzKette = p.catch(() => {}); return p; }
  async notizAendern({ aktion, id, text, von, bis } = {}) {
    const now = Date.now(), liste = await this.notizen(now);
    // erledigte Notizen bleiben 5 min für „Rückgängig“ liegen (je Notiz, höchstens drei)
    const wegAlt = await this.s.get("nz:weg");
    let weg = (Array.isArray(wegAlt) ? wegAlt : []).filter(w => w && w.n && now - w.t <= 5 * 60e3);
    const finde = () => { if (typeof id !== "string" || !/^[0-9a-f]{12}$/.test(id)) throw err("Notiz fehlt", 400); return liste.find(n => n.id === id); };
    let neuId, absNeu;
    if (aktion === "neu") {
      const t = String(text ?? "").replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();   // alle Steuerzeichen (auch C1)
      if (!t.replace(/[\p{Cf}\p{Z}\p{M}\s\u115F\u1160\u3164\uFFA0\u2800]/gu, "")) throw err("Die Notiz ist leer", 400);   // auch nur unsichtbare Zeichen gelten als leer
      if ([...t].length > 200) throw err("Höchstens 200 Zeichen", 400);
      if (typeof von !== "string" || !KUERZEL.test(von)) throw err("Absender fehlt", 400);
      const abs = await this.absender();
      if (!abs.includes(von)) {   // ein drittes Kürzel gibt es nicht
        if (abs.length >= 2) throw err("Absender fehlt", 400);
        absNeu = [...abs, von];
      }
      if (bis != null && !(Number.isFinite(bis) && bis > now && bis <= now + 3 * 864e5)) throw err("Ablauf ungültig", 400);
      if (liste.length >= 3) throw err("Es hängen schon drei Notizen – bitte zuerst eine erledigen", 409);
      neuId = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
      liste.push({ id: neuId, t: now, von, text: t, bis: bis ?? null, gelesen: null });
    } else if (aktion === "gelesen") {
      const n = finde(); if (n && !n.gelesen) n.gelesen = now;
    } else if (aktion === "erledigt") {
      const n = finde();
      if (n) { liste.splice(liste.indexOf(n), 1); weg = [...weg.filter(w => w.n.id !== id), { n, t: now }].slice(-3); }
    } else if (aktion === "zurueck") {
      finde();
      const w = weg.find(x => x.n.id === id);
      if (!w) throw err("nichts zum Zurücknehmen", 409);
      if (!liste.some(n => n.id === id)) {   // schon wieder da (zweimal getippt): nichts doppelt anlegen
        if (liste.length >= 3) throw err("Es hängen schon drei Notizen", 409);
        if (!w.n.bis || w.n.bis > now) liste.push(w.n);
      }
      weg = weg.filter(x => x !== w);
    } else throw err("unbekannt", 400);
    liste.sort((a, b) => a.t - b.t);
    await this.s.put(absNeu ? { nz: liste, "nz:weg": weg, "nz:abs": absNeu } : { nz: liste, "nz:weg": weg });   // beides in einem Schritt: nie halb gespeichert
    await this.nzWecker(liste, weg, now);
    const absender = absNeu || await this.absender();
    return neuId ? { notizen: liste, absender, id: neuId } : { notizen: liste, absender };
  }
  // Gäste-WLAN für den QR-Code auf der Seite: liegt nur hier als Secret, nie im öffentlichen Projekt
  wlan() {
    if (!this.env.WLAN_NAME || !this.env.WLAN_PASS) throw err("WLAN ist nicht eingerichtet", 404);
    return { ssid: this.env.WLAN_NAME, pass: this.env.WLAN_PASS, typ: "WPA" };
  }
  async katerSet({ art, zurueck } = {}) {
    if (!["futter", "klo"].includes(art)) throw err("unbekannt", 400);
    if (zurueck) {
      const prev = await this.s.get("k:prev:" + art);
      if (prev === undefined) throw err("nichts zum Zurücknehmen", 409);
      if (prev) await this.s.put("k:" + art, prev); else await this.s.delete("k:" + art);
      await this.s.delete("k:prev:" + art);
    } else {
      await this.s.put("k:prev:" + art, (await this.s.get("k:" + art)) || 0);
      await this.s.put("k:" + art, Date.now());
    }
    return this.kater();
  }

  // ---------- Daten & Steuerung ----------
  // Räume, Zonen und Szenen ändern sich fast nie: 10 Minuten merken (1 statt 4 Hue-Abfragen je Abruf). Gemerkt wird im
  // dauerhaften Speicher – den Arbeitsspeicher räumt Cloudflare schon nach wenigen Sekunden Ruhe ab – und nur das Nötige.
  async meta() {
    const m = await this.s.get("meta");
    if (m && Date.now() - m.at < 10 * 60e3) return m.v;
    const [rooms, zones, scenes] = await Promise.all([this.clip("GET", "/room"), this.clip("GET", "/zone"), this.clip("GET", "/scene")]);
    const kurz = (x, typ) => ({ id: x.id, typ, name: x.metadata?.name || "Bereich", gl: (x.services || []).find(s => s.rtype === "grouped_light")?.rid || null });
    const v = {
      bereiche: [...rooms.map(r => kurz(r, "raum")), ...zones.map(r => kurz(r, "zone"))].filter(b => b.gl),
      szenen: scenes.map(s => ({ id: s.id, name: s.metadata?.name || "Szene", gruppe: s.group?.rid || null })),
    };
    await this.s.put("meta", { at: Date.now(), v });
    return v;
  }
  async status() {
    const [meta, groups] = await Promise.all([this.meta(), this.clip("GET", "/grouped_light")]);
    const gl = Object.fromEntries(groups.map(g => [g.id, g]));
    const bereiche = meta.bereiche.map(b => {
      const g = gl[b.gl];
      return {
        id: b.gl, gruppe: b.id, typ: b.typ, name: b.name,
        an: !!g?.on?.on, hell: g?.dimming ? Math.round(g.dimming.brightness) : null,
        szenen: meta.szenen.filter(s => s.gruppe === b.id).map(s => ({ id: s.id, name: s.name }))
          .sort((x, y) => x.name.localeCompare(y.name, "de")),
      };
    }).sort((a, b) => (a.typ === b.typ ? a.name.localeCompare(b.name, "de") : a.typ === "raum" ? -1 : 1));
    return { stand: new Date().toISOString(), bereiche };
  }
  async set({ id, an, hell }) {
    if (typeof id !== "string" || !ID.test(id)) throw err("Bereich fehlt", 400);
    const body = {};
    if (typeof an === "boolean") body.on = { on: an };
    if (hell != null) {
      const h = Number(hell);
      if (!Number.isFinite(h)) throw err("Helligkeit 1–100", 400);
      body.dimming = { brightness: Math.max(1, Math.min(100, h)) }; body.on = { on: true };
    }
    if (!Object.keys(body).length) throw err("nichts zu tun", 400);
    await this.clip("PUT", `/grouped_light/${id}`, body);
    return this.status();
  }
  async szene(id) {
    if (typeof id !== "string" || !ID.test(id)) throw err("Szene fehlt", 400);
    await this.clip("PUT", `/scene/${id}`, { recall: { action: "active" } });
    return this.status();
  }
  async allesAus() {
    const groups = await this.clip("GET", "/grouped_light");
    const home = groups.find(g => g.owner?.rtype === "bridge_home");
    if (home) await this.clip("PUT", `/grouped_light/${home.id}`, { on: { on: false } });
    else for (const g of groups) await this.clip("PUT", `/grouped_light/${g.id}`, { on: { on: false } });
    return this.status();
  }
}
