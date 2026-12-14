// Katzingers Castle – Heizungsdienst (Cloudflare Worker + Durable Object)
// Verwahrt den tado-Zugang, prüft das Heizungs-Passwort serverseitig und bremst Fehlversuche.
// Die Seite spricht nur mit diesem Dienst, nie direkt mit tado.

const ORIGINS = ["https://sisko2891.github.io"];
const CLIENT = "1bb50063-6b0c-4d11-bd99-387f4a91cc46";
const LOGIN = "https://login.tado.com/oauth2";
const API = "https://my.tado.com/api/v2";
// Fenster frisch geöffnet: Heizung des Raums so lange aus, danach die vorige Einstellung (nur auf eine frische Erkennung)
const FENSTER_PAUSE = 20 * 60e3, FENSTER_FRISCH = 15 * 60e3;
// Absenkung „beide außer Haus“: in den Zeitfenstern der Seite alle heizenden Räume auf 18 °C, danach die vorige Einstellung.
// Fenster 90 min bis 10 h, höchstens 14, Ende höchstens 8 Tage voraus; tado-Timer bis Fensterende + 15 min (Selbstschutz)
const ABSENK_C = 18, AB_MIN = 90 * 60e3, AB_MAX = 10 * 3600e3, AB_FENSTER = 14, AB_VORAUS = 8 * 864e5, AB_ZURUECK = 3600e3, AB_NACHLAUF = 15 * 60e3;
// Automatik (Nachtabsenkung, Abwesenheit, Sommermodus): eine Nacht unter 30 min entfällt; Abwesenheit höchstens 60 Tage voraus;
// höchstens 16 Frühdienst-Zeiten. tado-Timer einer Absenkung höchstens 12 h – der Wecker erneuert ihn 1 h vor Ablauf
const NACHT_MIN = 30 * 60e3, WEG_MAX = 60 * 864e5, FRUEH_MAX = 16, AB_TIMER = 12 * 3600e3, AB_ERNEUERN = 3600e3;
const MAX_KOERPER = 4096;   // Obergrenze für den Körper einer Anfrage (Byte)
const NUR_POST = new Set(["/set", "/off", "/auto", "/login/start", "/login/poll", "/automatik", "/nacht/pause", "/nacht/frueh"]);   // schaltende Wege (/plan prüft selbst)
// Zeitlimit je tado-Aufruf (samt Antwort): Ein Aufruf ohne Antwort hielte sonst die gemeinsame Kette (Wand, Fenster-Pause,
// Absenkung) und die Abrufe ohne Ende auf. Ein Abbruch zählt wie ein Netzfehler (kann angekommen sein, später erneut prüfen).
const TADO_ZEIT = 15e3;

// Körper einer Anfrage lesen, aber nie mehr als max Byte (sonst null) – wie im Datenspeicher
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
const falsch = t => { throw Object.assign(new Error(t), { code: 400 }); };

// Ortszeit Berlin (Sommer-/Winterzeit über Intl): Tag eines Zeitpunkts und Zeitpunkt einer Uhrzeit an einem Tag
const BERLIN = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
function berlinTeile(t) { const p = {}; for (const x of BERLIN.formatToParts(t)) if (x.type !== "literal") p[x.type] = Number(x.value); return p; }
const berlinVersatz = t => { const p = berlinTeile(t); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000; };
const berlinTag = t => { const p = berlinTeile(t); return p.year + "-" + String(p.month).padStart(2, "0") + "-" + String(p.day).padStart(2, "0"); };
const tagPlus = (tag, n) => new Date(Date.UTC(+tag.slice(0, 4), +tag.slice(5, 7) - 1, +tag.slice(8, 10) + n)).toISOString().slice(0, 10);
// „HH:MM“ am Tag (JJJJ-MM-TT) → Zeitpunkt. Gibt es die Uhrzeit nicht (Umstellung auf Sommerzeit): um die Lücke nach vorn
// geschoben; gibt es sie zweimal (Umstellung auf Winterzeit): die erste
function berlinMs(tag, hhmm) {
  const lokal = Date.UTC(+tag.slice(0, 4), +tag.slice(5, 7) - 1, +tag.slice(8, 10), +hhmm.slice(0, 2), +hhmm.slice(3, 5));
  const vor = berlinVersatz(lokal - 6 * 3600e3), echt = [vor, berlinVersatz(lokal + 6 * 3600e3)].map(v => lokal - v).filter(t => berlinVersatz(t) === lokal - t);
  return echt.length ? Math.min(...echt) : lokal - vor;
}
// Menge der Räume, die gerade auf 18 °C gehören, als Kürzel: "" keine · "a" alle Heizräume · "n:<Räume>" alle außer diesen (Nacht)
const abMit = (alle, nacht, ohne) => (alle ? "a" : nacht ? "n:" + (ohne || []).map(String).sort().join(",") : "");
const imSoll = (mit, z) => mit === "a" || (!!mit && !mit.slice(2).split(",").includes(String(z)));
const teilmenge = (neu, alt) => !neu || alt === "a" || (neu !== "a" && !!alt && alt.slice(2).split(",").filter(Boolean).every(z => neu.slice(2).split(",").includes(z)));

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    // Anfragen ganz ohne Passwort (Suchroboter, Neugierige) sofort abweisen – sie wecken den Speicher-Dienst gar nicht erst
    if (!req.headers.get("X-Castle-Pass")) return json(req, 401, { error: "Passwort fehlt" });
    // angekündigt zu großer Körper: sofort abweisen (der Speicher-Dienst liest ohnehin höchstens MAX_KOERPER Byte)
    const roh = req.method === "POST" ? req.headers.get("Content-Length") : null;
    if (roh !== null && roh !== "" && !(Number(roh) >= 0 && Number(roh) <= MAX_KOERPER)) return json(req, 413, { error: "zu groß" });
    const stub = env.TADO.get(env.TADO.idFromName("castle"));
    return stub.fetch(req);
  },
};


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


export class TadoState {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.s = ctx.storage; this.bremse = new Bremse(ctx.storage); this.abKette = Promise.resolve(); }

  async fetch(req) {
    const url = new URL(req.url);
    const p = await this.bremse.pruefen(req, this.env.HEIZUNG_PASS);
    if (p) return json(req, p.status, p.body);
    if (!this.altGeprueft) { this.altGeprueft = true; if (await this.s.get("overlayOk")) await this.s.delete("overlayOk"); }   // Schlüssel früherer Fassung
    try {
      let roh = null;   // Körper wie gesendet (unlesbar: undefined) – /plan prüft ihn streng, die übrigen Wege nehmen {} als Ersatz
      if (req.method === "POST") {
        const txt = await kurzLesen(req, MAX_KOERPER);
        if (txt === null) return json(req, 413, { error: "zu groß" });
        try { roh = txt ? JSON.parse(txt) : null; } catch { roh = undefined; }
      }
      const body = roh || {};
      // schaltende Wege nur per POST (ein GET – Link, Vorabruf – löst nichts aus); das Passwort ist oben schon geprüft
      if (NUR_POST.has(url.pathname) && req.method !== "POST") return json(req, 405, { error: "nur POST" });
      switch (url.pathname) {
        case "/status": return json(req, 200, await this.status());
        // eigener Eingriff in einen Raum: eine laufende Fenster-Pause dort stellt danach nichts mehr zurück (der Eingriff gilt)
        case "/set": return json(req, 200, await this.setTemp(body.zone, body.temp));
        case "/off": return json(req, 200, await this.overlay(body.zone, { type: "HEATING", power: "OFF" }, "MANUAL"));
        case "/auto": return json(req, 200, await this.auto(body.zone));
        case "/login/start": return json(req, 200, await this.loginStart());
        case "/login/poll": return json(req, 200, await this.loginPoll());
        // Absenkung: Plan der Seite übernehmen bzw. „Wir sind da“ (laufendes Fenster sofort beenden)
        case "/plan": return req.method === "POST" ? json(req, 200, await this.planSetzen(roh)) : json(req, 405, { error: "nur POST" });
        case "/plan/ende": return req.method === "POST" ? json(req, 200, await this.planEnde()) : json(req, 405, { error: "nur POST" });
        // Automatik: Nachtabsenkung, Sommermodus, Abwesenheit; Pause der Nacht; Frühdienst-Zeiten der Seite
        case "/automatik": return json(req, 200, await this.autoSetzen(roh));
        case "/nacht/pause": return json(req, 200, await this.nachtPause(roh));
        case "/nacht/frueh": return json(req, 200, await this.nachtFrueh(roh));
        default: return json(req, 404, { error: "unbekannt" });
      }
    } catch (e) {
      // Unerwartetes (tado nicht erreichbar oder Antwort unlesbar): keine rohe Laufzeit-Meldung nach außen
      if (!(Number.isInteger(e.code) && e.code >= 400 && e.code <= 599)) return json(req, 502, { error: "tado gerade nicht erreichbar" });
      const extra = e.code === 409 ? { grund: (await this.s.get("lostReason")) || null } : {};
      return json(req, e.code, { error: e.message || "Fehler", ...extra });
    }
  }

  // ---------- tado-Anmeldung (Geräte-Code, einmalig)
  async loginStart() {
    const r = await fetch(`${LOGIN}/device_authorize?client_id=${CLIENT}&scope=offline_access`, { method: "POST", signal: AbortSignal.timeout(TADO_ZEIT) });
    if (!r.ok) throw Object.assign(new Error("tado-Anmeldung nicht erreichbar"), { code: 502 });
    const d = await r.json();
    await this.s.put("device", { code: d.device_code, until: Date.now() + (d.expires_in || 300) * 1000 });
    return { link: d.verification_uri_complete, gueltig: d.expires_in || 300 };
  }
  async loginPoll() {
    const dev = await this.s.get("device");
    if (!dev || dev.until < Date.now()) return { fertig: false, abgelaufen: true };
    const q = new URLSearchParams({ client_id: CLIENT, device_code: dev.code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
    const r = await fetch(`${LOGIN}/token?${q}`, { method: "POST", signal: AbortSignal.timeout(TADO_ZEIT) });
    if (!r.ok) {
      // abgelehnt oder Code abgelaufen: sofort melden, statt bis zu 5 min weiter nachzufragen
      const b = await r.json().catch(() => ({}));
      if (b.error === "access_denied" || b.error === "expired_token") { await this.s.delete("device"); return { fertig: false, abgelaufen: true }; }
      return { fertig: false };
    }
    const t = await r.json();
    await this.s.put("refresh", t.refresh_token);
    await this.s.put("access", { t: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 });
    await this.s.delete("device");
    // Offene Fenster-Pausen (ein Raum steht dauerhaft auf „Aus“) bleiben – aber nur fürs selbe Zuhause: fensterZurueck vergleicht
    // nach dem Neuverbinden das Zuhause (fpHome) und verwirft sie bei einem anderen (Raum-Nummern wären nicht vergleichbar)
    const altH = await this.s.get("home"), fpAlt = await this.s.get("fp");
    if (altH && fpAlt && Object.keys(fpAlt).length) await this.s.put("fpHome", altH); else await this.s.delete(["fp", "fpHome"]);
    // ebenso die ausgenommenen Räume der Nacht und die Frühdienst-Zeiten: home() vergleicht das Zuhause (autoHome)
    const au = await this.s.get("auto");
    if (au?.nacht?.ohne?.length || au?.frueh?.length) { const ah = altH ?? (await this.s.get("autoHome")); if (ah != null) await this.s.put("autoHome", ah); else await this.autoVergessen(); }
    // ebenso der Absenk-Stand (abgesenkte Räume samt ihrer Einstellung von vorher, ausstehende Rückstellungen) – sonst heizten die
    // Räume einer langen Abwesenheit nach Ablauf von tados Timer wieder: home() vergleicht das Zuhause (abHome)
    const abAlt = await this.s.get("ab"), bh = altH ?? (await this.s.get("abHome"));
    if (abAlt && Object.keys(abAlt).length && bh != null) await this.s.put("abHome", bh); else await this.s.delete(["ab", "abHome"]);
    await this.s.delete("home");
    await this.s.delete("lostReason");
    // neues Konto/Zuhause: nichts Altes behalten (der Absenk-Plan bleibt – er enthält nur Zeiten, keine Räume)
    this.cache = null; await this.s.delete(["z", "letzter", "zones", "overlayOk", "overlayOk:MANUAL", "overlayOk:BLOCK"]);
    return { fertig: true };
  }

  // ---------- Zugriff auf tado
  async token() {
    const a = await this.s.get("access");
    if (a && a.until > Date.now()) return a.t;
    // Immer nur EINE Erneuerung gleichzeitig: tado ersetzt den Refresh-Token bei jeder Nutzung,
    // parallele Erneuerungen mit demselben alten Token würden sich gegenseitig ungültig machen.
    if (!this.refreshing) this.refreshing = this.refreshOnce().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }
  async refreshOnce() {
    const a = await this.s.get("access");
    if (a && a.until > Date.now()) return a.t;
    for (let attempt = 0; attempt < 2; attempt++) {
      const rt = await this.s.get("refresh");
      if (!rt) throw Object.assign(new Error("tado nicht verbunden"), { code: 409 });
      const q = new URLSearchParams({ client_id: CLIENT, grant_type: "refresh_token", refresh_token: rt });
      let r;
      try { r = await fetch(`${LOGIN}/token?${q}`, { method: "POST", signal: AbortSignal.timeout(TADO_ZEIT) }); }
      catch { throw Object.assign(new Error("tado nicht erreichbar"), { code: 502 }); }
      if (r.ok) {
        const t = await r.json();
        await this.s.put("refresh", t.refresh_token);
        await this.s.put("access", { t: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 });
        return t.access_token;
      }
      const body = await r.json().catch(() => ({}));
      // Wurde der Token inzwischen von einer anderen Anfrage erneuert? Dann mit dem neuen erneut versuchen.
      const now = await this.s.get("refresh");
      if (now && now !== rt) continue;
      if (body.error === "invalid_grant") {
        await this.s.put("lostReason", { at: Date.now(), why: body.error_description || body.error });
        await this.s.delete("refresh");
        throw Object.assign(new Error("tado-Zugang abgelaufen, bitte neu verbinden"), { code: 409 });
      }
      // sonstige Fehler (Störung bei tado): Token behalten, später erneut versuchen
      throw Object.assign(new Error(`tado-Anmeldung gestört (${r.status})`), { code: 502 });
    }
    throw Object.assign(new Error("tado-Anmeldung gestört"), { code: 502 });
  }
  async api(method, path, body, nochmal = true) {
    const tok = await this.token();
    // Schreiben in einen Raum mitzählen (auch ohne Antwort – es kann angekommen sein): Ein Abruf erkennt daran, dass sein
    // Stand dieses Raums inzwischen veraltet sein kann (siehe Fenster-Pause in statusHolen)
    const zw = method !== "GET" && /\/zones\/(\d+)\/overlay$/.exec(path);
    let r;
    try {
      r = await fetch(API + path, {
        method, headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(TADO_ZEIT),
      });
    } finally { if (zw) { (this.geschrieben ||= {})[zw[1]] = this.schreibNr = (this.schreibNr || 0) + 1; (this.geschriebenAm ||= {})[zw[1]] = Date.now(); } }
    // tado lehnt das gemerkte Token ab (z. B. vorzeitig ungültig): verwerfen und einmal mit frischem Token wiederholen –
    // die Erneuerung liefert bei abgelaufener Anmeldung selbst „neu verbinden“ (409)
    if (r.status === 401 && nochmal) {
      if ((await this.s.get("access"))?.t === tok) await this.s.delete("access");
      return this.api(method, path, body, false);
    }
    if (r.status === 429) throw Object.assign(new Error("tado-Abfragegrenze erreicht"), { code: 429 });
    if (!r.ok) {
      // Begründung von tado mitliefern (z. B. {"errors":[{"code":"...","title":"..."}]})
      const b = await r.json().catch(() => ({}));
      const why = (b.errors || []).map(e => [e.code, e.title].filter(Boolean).join(": ")).join("; ");
      throw Object.assign(new Error(`tado-Fehler ${r.status}${why ? " – " + why : ""}`), { code: 502, status: r.status });
    }
    const txt = await r.text();
    return txt ? JSON.parse(txt) : {};
  }
  async home() {
    let h = await this.s.get("home");
    if (!h) {
      const me = await this.api("GET", "/me"); h = me.homes[0].id; await this.s.put("home", h);
      // erstes Zuhause nach dem Neuverbinden: ein anderes → ausgenommene Räume und Frühdienst-Zeiten verwerfen (Raum-Nummern
      // wären nicht vergleichbar)
      const ah = await this.s.get("autoHome");
      if (ah != null) { await this.s.delete("autoHome"); if (String(ah) !== String(h)) await this.autoVergessen(); }
      const bh = await this.s.get("abHome");   // … und den Absenk-Stand (eine Absenkung beginnt dort neu)
      if (bh != null) { await this.s.delete("abHome"); if (String(bh) !== String(h)) { await this.s.delete("ab"); this.cache = null; } }
    }
    return h;
  }
  async zones(h) {
    const day = new Date().toISOString().slice(0, 10);
    let z = await this.s.get("zones");
    if (!z || z.day !== day) {
      const list = await this.api("GET", `/homes/${h}/zones`);
      z = { day, list: list.map(x => ({ id: x.id, name: x.name, typ: x.type })) };
      await this.s.put("zones", z);
    }
    return z.list;
  }

  // tado begrenzt die Zahl der Abfragen pro Tag. Cloudflare räumt den Arbeitsspeicher dieses Dienstes schon nach wenigen
  // Sekunden Ruhe ab – alles, was länger als einen Abruf halten soll (Anwesenheit, letzter Stand, Merker je Raum),
  // liegt deshalb im dauerhaften Speicher, gebündelt in einem Datensatz ("z"). Nach eigenen Eingriffen wird frisch gelesen.
  // Mehrere Abrufe zur selben Zeit (zwei Geräte, Sichtwechsel + Takt) teilen sich EINE Runde bei tado.
  async status(frisch = false) {
    // nach einem eigenen Eingriff: frisch lesen, und spätere Abrufe nicht auf eine ältere, noch laufende Runde warten lassen
    if (frisch) { this.laeuft = null; return this.statusHolen(true); }
    if (!this.laeuft) { const p = this.statusHolen(false).finally(() => { if (this.laeuft === p) this.laeuft = null; }); this.laeuft = p; }
    return this.laeuft;
  }
  async statusHolen(frisch, nachgeholt = false) {
    const now = Date.now();
    if (!frisch && this.cache && now - this.cache.at < 50e3) return this.cache.v;      // mehrere Abrufe kurz nacheinander
    const nr0 = this.schreibNr || 0;   // was bis hier in einen Raum geschrieben wurde, steht schon im Stand unten
    const z = (await this.s.get("z")) || {};
    // Abfragegrenze erreicht: bis zu 30 Minuten den letzten Stand zeigen statt tado weiter zu bedrängen
    // (Absenkung und Automatik stehen im eigenen Speicher: immer der aktuelle Stand)
    const letzter = async () => { const l = await this.s.get("letzter"); return l ? { ...l.v, ...this.abBericht(await this.s.get("plan"), (await this.s.get("auto")) || {}, (await this.s.get("ab")) || {}, now), gedrosselt: true } : null; };
    if (!frisch && z.limitBis > now) { const l = await letzter(); if (l) return l; throw Object.assign(new Error("tado-Abfragegrenze erreicht"), { code: 429 }); }
    const h = await this.home();
    const pres = !frisch && z.pres && now - z.pres.at < 10 * 60e3 ? z.pres.v : null;   // Anwesenheit wechselt selten: 10 min merken
    let zones, zs, st;
    try {
      [zones, zs, st] = await Promise.all([this.zones(h), this.api("GET", `/homes/${h}/zoneStates`), pres || this.api("GET", `/homes/${h}/state`)]);
    } catch (e) {
      if (e.code === 429) { await this.s.put("z", { ...z, limitBis: now + 30 * 60e3 }); const l = await letzter(); if (l) return l; }
      throw e;
    }
    let schreiben = false;
    if (!pres) { z.pres = { at: now, v: { presence: st.presence ?? null, presenceLocked: !!st.presenceLocked } }; schreiben = true; }
    if (z.limitBis) { delete z.limitBis; schreiben = true; }
    const states = zs.zoneStates || {};
    const raeume = zones.filter(z => z.typ === "HEATING").map(z => {
      const s = states[String(z.id)] || {};
      const set = s.setting || {};
      return {
        id: z.id, name: z.name,
        ist: s.sensorDataPoints?.insideTemperature?.celsius ?? null,
        feuchte: s.sensorDataPoints?.humidity?.percentage ?? null,
        an: set.power === "ON",
        soll: set.power === "ON" ? set.temperature?.celsius ?? null : null,
        leistung: s.activityDataPoints?.heatingPower?.percentage ?? null,
        fenster: !!(s.openWindow || s.openWindowDetected),
        manuell: !!s.overlay,
      };
    });
    const vorF = {};   // Beginn der Öffnungen vor diesem Abruf (neue Öffnung: Beginn neu gesetzt)
    for (const [k, m] of Object.entries(z.merk || {})) vorF[k] = m && m.f;
    if (this.merken(z, raeume, states, now)) schreiben = true;
    // Fenster frisch geöffnet, Raum heizt mit einer Temperatur, tado hat nicht schon selbst abgeschaltet: 20 min aus
    let fp = (await this.s.get("fp")) || {}, gemacht = false;
    for (const r of raeume) {
      const x = fp[r.id];
      // „Aus“ eines früheren Abrufs blieb ohne Antwort (Netzfehler, Störung bei tado): Ist es angekommen? Raum aus → die
      // Pause gilt. Raum heizt → nicht angekommen: Vormerkung weg, neuer Versuch (solange die Erkennung frisch ist).
      if (x && x.offen && x.start < now) {
        const f = (await this.s.get("fp")) || {};
        if (f[r.id]?.start === x.start) { if (r.an) delete f[r.id]; else delete f[r.id].offen; await this.s.put("fp", f); await this.weckerStellen(f); }
        if (r.an) { delete fp[r.id]; const mm = z.merk?.[r.id]; if (mm?.f) { mm.fn = 1; schreiben = true; } } else delete x.offen;
      }
      const m = z.merk?.[r.id];
      if (!m) continue;
      const neu = !!m.f && m.f !== vorF[String(r.id)];
      // m.fn: Das Ausschalten ist gescheitert – die nächsten Abrufe holen es nach, solange die Erkennung frisch ist
      // (FENSTER_FRISCH) und tado das Fenster weiter meldet
      const frisch = r.fensterOffen && !!m.f && now - m.f <= FENSTER_FRISCH && !fp[r.id];
      if (m.fn && (neu || !frisch)) { delete m.fn; schreiben = true; }
      if (!frisch || !(neu || m.fn)) continue;
      if (!r.an || r.soll == null || states[String(r.id)]?.openWindow) { if (m.fn) { delete m.fn; schreiben = true; } continue; }
      // Schreiben über die Kette (wie Wand und Absenkung: kein Überholen bei tado). Hat dort inzwischen etwas anderes diesen Raum
      // geschaltet, ist der Stand dieses Abrufs veraltet (er merkte sonst die falsche Einstellung als „vorher“): nicht
      // ausschalten – der nächste Abruf entscheidet mit frischem Stand neu (wie nach einem Fehler)
      try {
        await this.inKette(() => { if ((this.geschrieben?.[r.id] || 0) > nr0) throw new Error("Raum inzwischen geschaltet"); return this.fensterAus(h, r, states[String(r.id)], now, fp); });
        gemacht = true; if (m.fn) { delete m.fn; schreiben = true; }
      } catch (e) { if (!fp[r.id] && !m.fn) { m.fn = 1; schreiben = true; } console.log("Fenster-Pause nicht gesetzt (" + (e.message || e) + ")"); }
    }
    if (Object.values(fp).some(x => !(x.bis > now))) {   // Rückstellung überfällig (Wecker verpasst): jetzt nachholen
      try { await this.inKette(() => this.fensterZurueck(Date.now())); fp = (await this.s.get("fp")) || {}; gemacht = true; } catch { /* nächster Abruf */ }
    }
    // Absenkung: Beginn, Ende, Prüfung oder Rückstellung überfällig (Wecker verpasst, etwa nach einer neuen Fassung): jetzt nachholen.
    // Einmal je Abruf – der neue Stand danach holt nicht noch einmal nach.
    let ab = (await this.s.get("ab")) || {}, plan = await this.s.get("plan"), auto = (await this.s.get("auto")) || {};
    if (!nachgeholt && this.abTermine(ab, plan, auto, now).some(t => t <= now)) {
      try { await this.absenkungTakt(); gemacht = true; } catch (e) { console.log("Absenkung: Nachholen gestört (" + (e.message || e) + ")"); }
      ab = (await this.s.get("ab")) || {}; plan = await this.s.get("plan"); auto = (await this.s.get("auto")) || {};
    }
    // Pause nur melden, wenn der Raum wirklich aus ist (jemand hat ihn in der tado-App geändert, tados Timer ist schon abgelaufen:
    // keine Kachel „Fenster · aus bis …“ an einem heizenden Raum) – außer in der ersten Minute, solange tados Stand nachzieht
    for (const r of raeume) { const x = fp[r.id]; r.pause = x && x.bis > now && (!r.an || (!x.offen && now - x.start < 60e3)) ? { bis: x.bis, danach: x.vorher ? x.soll ?? null : null, plan: !x.vorher, soll: x.soll ?? null } : null; }
    // Absenkung je Raum nur melden, solange er wirklich auf 18 °C steht (nicht in einer Fenster-Pause, nicht anders eingestellt)
    for (const r of raeume) r.ab = !!ab.r?.[r.id] && r.an && r.manuell && Math.abs(r.soll - ABSENK_C) < 0.05;
    // Fehlt unser 18-°C-Timer vor seinem Ablauf (tado-App, Thermostat), gleich als fremde Änderung merken – sonst sähe der nächste
    // Durchgang nach einer gescheiterten Erneuerung nur „Timer abgelaufen“ und senkte wieder ab. Über die Kette, und nur, wenn seit
    // diesem Abruf und in den 2 min davor nichts in den Raum geschrieben wurde (der Stand wäre veraltet, tado zieht ggf. nach)
    const fremd = Object.entries(ab.r || {}).filter(([k, x]) => { const s = states[k]; return s && x.art === "TIMER" && !x.offen && !x.nie && x.ruht == null && !fp[k] && !s.openWindow && Number.isFinite(x.ende) && now < x.ende - 60e3 && !this.abUnsere(s, x); }).map(([k]) => k);
    if (fremd.length) {
      try { await this.inKette(() => this.abAendern(a => { let neu = false; for (const k of fremd) { const y = a.r?.[k]; if (y && !y.nie && y.ruht == null && (this.geschrieben?.[k] || 0) <= nr0 && !(Date.now() - (this.geschriebenAm?.[k] || 0) < 2 * 60e3)) { y.nie = 1; neu = true; } } return neu; })); }
      catch (e) { console.log("Absenkung: Änderung nicht gemerkt (" + (e.message || e) + ")"); }
    }
    // Plan nach außen nur sparsam: die laufende und die nächste Absenkung samt Art, dazu die Einstellungen der Automatik (keine
    // Gründe, nicht die ganze Woche)
    if (now - (z.mt || 0) > 10 * 60e3) schreiben = true;      // Zeitpunkt des letzten Abrufs höchstens alle 10 min sichern
    const v = { stand: new Date().toISOString(), zuhause: st.presence ? st.presence === "HOME" : null, raeume, ...this.abBericht(plan, auto, ab, now) };
    if (!this.cache || this.cache.at <= now) this.cache = { at: now, v };   // eine früher begonnene, langsamere Runde überschreibt keinen neueren Stand
    if (schreiben) {   // gebündelt: Merker, Anwesenheit und der letzte Stand (Rückfall für die Abfragegrenze)
      z.mt = now;
      const neu = await this.s.get("z");     // hat eine andere Anfrage inzwischen eine neuere Anwesenheit gesichert? Dann diese behalten
      if (neu?.pres && (!z.pres || neu.pres.at > z.pres.at)) z.pres = neu.pres;
      await this.s.put("z", z);
      await this.s.put("letzter", { v });
    }
    if (gemacht) return this.statusHolen(true, true);   // eben selbst geschaltet: den neuen Stand zeigen
    return v;
  }

  // ---------- Fenster-Pause: frisch geöffnetes Fenster → Heizung des Raums 20 min aus, danach die vorige Einstellung
  // Lief der Raum nach Zeitplan, endet die Pause bei tado selbst (Timer) – auch wenn dieser Dienst ausfällt. War eine
  // Temperatur von Hand gesetzt, ist die Pause dauerhaft „Aus“, und der Wecker stellt danach genau diese Einstellung
  // wieder her. Steht beim Zurückstellen nicht mehr unsere Pause (jemand hat den Raum inzwischen geändert), bleibt alles.
  async fensterAus(h, r, st, now, fp) {
    const ov = st && st.overlay;
    const vorher = ov && ov.setting ? { setting: ov.setting, term: ov.termination || {} } : null;   // null: Zeitplan
    const dauer = Math.round(FENSTER_PAUSE / 1000);
    const varianten = vorher ? [{ typeSkillBasedApp: "MANUAL" }, { type: "MANUAL" }]
      : [{ typeSkillBasedApp: "TIMER", durationInSeconds: dauer }, { type: "TIMER", durationInSeconds: dauer }, { typeSkillBasedApp: "MANUAL" }, { type: "MANUAL" }];
    // Vormerken, BEVOR tado schaltet: Kommt „Aus“ an, die Antwort aber nicht (Netzfehler, Zeitüberschreitung, Abbruch
    // dieses Dienstes), stellt der Wecker trotzdem zurück. offen: Antwort steht aus; art: erst mit der Antwort bekannt.
    // (frisch lesen: der Wecker kann inzwischen andere Räume zurückgestellt haben)
    const sichern = async x => { const f = (await this.s.get("fp")) || {}; if (x) f[r.id] = x; else if (f[r.id]?.start === now) delete f[r.id]; await this.s.put("fp", f); await this.weckerStellen(f); };
    fp[r.id] = { start: now, bis: now + FENSTER_PAUSE, art: vorher ? "MANUAL" : null, vorher, soll: r.soll, offen: 1 };
    await sichern(fp[r.id]);
    let term;
    try { term = await this.overlaySetzen(h, r.id, { type: "HEATING", power: "OFF" }, varianten); }
    catch (e) {
      // tado hat eindeutig abgelehnt (4xx, Abfragegrenze, nicht verbunden): nichts geschaltet → Vormerkung weg.
      // Sonst bleibt sie: Der nächste Abruf (oder der Wecker) sieht nach, ob „Aus“ gesetzt ist.
      if ((e.status >= 400 && e.status < 500) || e.code === 429 || e.code === 409) { delete fp[r.id]; await sichern(null); }
      throw e;
    }
    fp[r.id] = { start: now, bis: now + FENSTER_PAUSE, art: /TIMER/.test(JSON.stringify(term)) ? "TIMER" : "MANUAL", vorher, soll: r.soll };
    await sichern(fp[r.id]);
  }
  async overlaySetzen(h, z, setting, varianten) {   // erste Schreibweise, die tado annimmt
    let last;
    for (const term of varianten) {
      try { await this.api("PUT", `/homes/${h}/zones/${z}/overlay`, { setting, termination: term }); return term; }
      catch (e) { last = e; if (e.status !== 422 && e.status !== 400) throw e; }
    }
    throw last;
  }
  // Ein Wecker für alles: Fenster-Pause und Absenkung teilen sich den Alarm des Speicher-Dienstes. Er steht immer auf dem
  // frühesten Termin von beiden und wird nur gelöscht, wenn keine von beiden etwas vorhat (sonst legte das Ende einer
  // Fenster-Pause den Absenk-Plan still).
  async weckerStellen(fp) {
    fp = fp || (await this.s.get("fp")) || {};
    const now = Date.now(), ab = (await this.s.get("ab")) || {}, plan = await this.s.get("plan"), auto = (await this.s.get("auto")) || {};
    const t = Math.min(...Object.values(fp).map(x => x.bis).filter(Number.isFinite), ...this.abTermine(ab, plan, auto, now));
    if (Number.isFinite(t)) await this.s.setAlarm(Math.max(now + 1000, t));
    else if (this.s.deleteAlarm) await this.s.deleteAlarm();
  }
  // nach einem Fehler: neuer Versuch in 5 min (Abfragegrenze: 30 min) – früher, wenn vorher anderes ansteht
  async weckerNachFehler(e) {
    const now = Date.now(), fp = (await this.s.get("fp")) || {}, ab = (await this.s.get("ab")) || {}, plan = await this.s.get("plan"), auto = (await this.s.get("auto")) || {};
    const spaeter = [...Object.values(fp).map(x => x.bis), ...this.abTermine(ab, plan, auto, now)].filter(t => t > now + 1000);
    await this.s.setAlarm(Math.min(now + (e && e.code === 429 ? 30 : 5) * 60e3, ...spaeter));
  }
  async alarm() {   // Wecker des Speicher-Dienstes: erst Fenster-Pausen zurückstellen, dann die Absenkung (ein Fehler hält den anderen nicht auf)
    let fehler = null;
    try { await this.inKette(() => this.fensterZurueck(Date.now())); }
    catch (e) { fehler = e; console.log("Fenster-Pause: Zurückstellen gestört (" + (e.message || e) + ")"); }
    try { await this.absenkungTakt(); }
    catch (e) { fehler = fehler || e; console.log("Absenkung gestört (" + (e.message || e) + ")"); }
    if (fehler) await this.weckerNachFehler(fehler);
  }
  async fensterZurueck(now) {
    let fp = (await this.s.get("fp")) || {};
    const faellig = Object.entries(fp).filter(([, x]) => !(x.bis > now));
    if (faellig.length) {
      const h = await this.home(), weg = new Set(), neu = {};
      const fh = await this.s.get("fpHome");
      if (fh != null) {   // erstes Zurückstellen nach dem Neuverbinden: anderes Zuhause → alte Pausen verwerfen
        await this.s.delete("fpHome");
        if (String(fh) !== String(h)) { await this.s.delete("fp"); this.cache = null; return this.weckerStellen({}); }
      }
      const noch = async (z, x) => ((await this.s.get("fp")) || {})[z]?.start === x.start;   // Pause inzwischen abgebrochen oder erledigt?
      for (const [z, x] of faellig) {
        try {
          const st = await this.api("GET", `/homes/${h}/zones/${z}/state`);
          const ov = st && st.overlay;
          const unsere = !!ov && ov.setting?.power === "OFF" && (!x.art || ov.termination?.type === (x.art === "TIMER" ? "TIMER" : "MANUAL"));   // art offen (Antwort blieb aus): jedes „Aus“
          if (!(await noch(z, x))) continue;
          if (unsere) {
            if (!x.vorher) await this.api("DELETE", `/homes/${h}/zones/${z}/overlay`);
            else await this.wiederherstellen(h, z, x.vorher, now);
          }
          weg.add(z);
        } catch (e) {
          // tado nicht verbunden: die Pause nicht vergessen (sonst bliebe der Raum dauerhaft aus) – nach dem Neuverbinden
          // stellt ein späterer Versuch zurück; nach 2 Tagen wird aufgegeben
          if (e.code === 409) { if (now - (x.start || now) > 48 * 3600e3) weg.add(z); else { x.bis = now + 30 * 60e3; neu[z] = x; } continue; }
          x.versuche = (x.versuche || 0) + 1;
          if (now - (x.start || now) > 48 * 3600e3) { weg.add(z); console.log("Fenster-Pause: Zurückstellen nach 2 Tagen aufgegeben"); }
          else { x.bis = now + (e.code === 429 || x.versuche > 12 ? 30 : 5) * 60e3; neu[z] = x; }   // später erneut (Abfragegrenze: seltener)
        }
      }
      const f = (await this.s.get("fp")) || {};   // frisch lesen und nur die eigenen Räume ändern
      for (const [z, x] of faellig) { if (f[z]?.start !== x.start) continue; if (weg.has(z)) delete f[z]; else if (neu[z]) f[z] = neu[z]; }
      await this.s.put("fp", f); fp = f;
      this.cache = null;
    }
    await this.weckerStellen(fp);
  }
  async wiederherstellen(h, z, vorher, now) {
    const t = vorher.term || {}, ende = Date.parse(t.expiry || t.projectedExpiry || ""), art = t.typeSkillBasedApp || t.type;
    // die vorige Einstellung wäre inzwischen ohnehin abgelaufen: Zeitplan
    if (Number.isFinite(ende) && ende <= now + 60e3) { await this.api("DELETE", `/homes/${h}/zones/${z}/overlay`); return; }
    const s0 = vorher.setting || {}, c = Number(s0.temperature?.celsius);
    const setting = s0.power === "ON" && c >= 5 && c <= 25 ? { type: "HEATING", power: "ON", temperature: { celsius: c } } : { type: "HEATING", power: "OFF" };
    const d = Number.isFinite(ende) ? Math.max(60, Math.round((ende - now) / 1000)) : null;
    const varianten = art === "TIMER" && d ? [{ typeSkillBasedApp: "TIMER", durationInSeconds: d }, { type: "TIMER", durationInSeconds: d }]
      : art === "NEXT_TIME_BLOCK" || art === "TADO_MODE" ? [{ typeSkillBasedApp: "NEXT_TIME_BLOCK" }, { type: "TADO_MODE" }, { typeSkillBasedApp: "MANUAL" }, { type: "MANUAL" }]
        : [{ typeSkillBasedApp: "MANUAL" }, { type: "MANUAL" }];
    await this.overlaySetzen(h, z, setting, varianten);
  }
  async pauseAbbrechen(zone) {
    const z = String(this.zone(zone)), fp = (await this.s.get("fp")) || {};
    if (!fp[z]) return;
    delete fp[z];
    await this.s.put("fp", fp);
    await this.weckerStellen(fp);
  }

  // ---------- Absenkung auf 18 °C: „beide außer Haus“, Nachtabsenkung und Abwesenheit
  // Quellen: die Zeitfenster der Seite („außer Haus“: sie rechnet sie aus Diensten, Homeoffice-Auswahl und Urlaub und schickt NUR
  // Zeitpunkte, POST /plan, keinen Grund), die Nacht (Uhrzeiten von–bis, jeden Berliner Kalendertag; ausgenommene Räume behalten
  // ihre Einstellung; endet früher an einer Frühdienst-Zeit der Seite) und die Abwesenheit (alle Räume). Der Dienst gleicht ab,
  // welche Räume gerade auf 18 °C gehören (Vereinigung der laufenden Quellen; Sommermodus: keine), und führt das selbst per
  // Wecker aus – die Wand muss dazu nicht wach sein.
  // - Ein Raum kommt hinzu (Beginn, Abwesenheit mitten in der Nacht …): heizt er mit Soll über 18 °C, die Einstellung merken
  //   (Zeitplan bzw. Overlay samt Ende) und 18 °C als tado-Timer bis zum Ende seiner Absenkung + 15 min setzen, höchstens 12 h –
  //   reicht das nicht, erneuert der Wecker ihn 1 h vor Ablauf (vorher vormerken wie bei der Fenster-Pause). Fällt dieser Dienst
  //   aus, stellt tado damit selbst auf den Zeitplan zurück. Räume aus oder schon ≤ 18 °C bleiben unberührt, solange sie das
  //   sind (der Dienst sieht sie bei jedem Durchgang wieder an und zum nächsten Wechsel ihres Zeitplans, siehe abBlick) – ein
  //   Raum, für den tado den Timer ablehnt, ganz (kein dauerhaftes 18 °C als Ersatz).
  // - Bleibt ein Raum in der Menge (außer Haus → Nacht, Abwesenheit → Nacht), geht es nahtlos weiter. Verlässt er sie (Ende,
  //   „Wir sind da“, Pause, Sommermodus, geänderter Plan, Ende der Abwesenheit für einen ausgenommenen Raum …), wird nur er
  //   zurückgestellt: die gemerkte Einstellung wiederherstellen – nur wenn noch unsere 18 °C stehen. Ein mit „Wir sind da“
  //   beendetes Fenster gilt als ausgelassen (schickt ein anderes Gerät es erneut, beginnt es nicht wieder). Eingriffe an der Wand
  //   (/set, /off, /auto) geben den Raum frei, bis er die Menge verlässt – sie laufen über dieselbe Kette wie die Absenk-Durchgänge
  //   und die Schreibwege der Fenster-Pause (Aus, Zurückstellen) und können sich deshalb nicht mit deren tado-Aufrufen überholen.
  //   Änderungen in der tado-App oder am Thermostat erkennt der Dienst daran, dass unsere 18 °C fehlen: Der Raum bleibt dann in
  //   Ruhe (kein neuer Timer, kein Zurückstellen, in dieser Absenkung nicht erneut).
  // - Fenster-Pause hat Vorrang: Läuft sie, wenn ein Raum hinzukommt, wartet er und wird nach ihrem Ende abgesenkt – nur solange
  //   er noch dazugehört (ebenso bei tados eigenem Fenstermodus und einer noch ausstehenden Rückstellung). Öffnet jemand während
  //   der Absenkung ein Fenster, schaltet die Pause von 18 °C aus und stellt danach 18 °C wieder her. Endet die Absenkung während
  //   einer Pause, übernimmt die Pause die Einstellung von VOR der Absenkung und stellt nach ihrem Ende genau diese her.
  // Speicher „plan“: {fenster:[{von,bis}], t}. Speicher „auto“ (nur, was jemand eingestellt hat – ohne Eingabe keine Nacht):
  //   nacht {ab,bis,ohne,vorlauf} | null · sommer · weg {von,bis} | null · pause {von,bis} ausgelassene Nacht (bis: Fensterende) ·
  //   frueh [Zeitpunkte] Frühdienst-Zeiten der Seite. Speicher „autoHome“: Zuhause vor dem Neuverbinden (wie fpHome).
  // Speicher „ab“ (getrennt von „fp“): win {von,bis} laufendes Fenster „außer Haus“ · aus: ausgelassenes Fenster · mit: Menge der
  //   Räume (abMit) · seit: Beginn dieser Absenkung · weg: Beginn der laufenden Abwesenheit ·
  //   r {Raum:{start,soll,vorher,art,offen?,ende,fuer,nie?,ruht?}} abgesenkte Räume
  //   (ende: Ablauf von tados Timer · fuer: Ende der Absenkung, bis zu dem er reicht, null: auf 12 h gekürzt · nie: nicht mehr
  //   erneuern · ruht: Timer abgelaufen, Raum gerade ≤ 18 °C – zu diesem Zeitpunkt wieder ansehen, 0: bei den übrigen
  //   Durchgängen) · warten [Raum] später erneut prüfen · blick {Raum: Zeitpunkt} aus oder ≤ 18 °C – bei jedem Durchgang und zu
  //   diesem Zeitpunkt (0: keiner) wieder ansehen · frei [Raum] nicht mehr anfassen, bis er die Menge verlässt · alle: alle
  //   Räume der Menge prüfen · pruefen: nächster Durchgang · zu {Raum:{…, seit, bis, versuche}} ausstehende Rückstellungen
  //   (seit: fällig seit). Speicher „abHome“: Zuhause vor dem Neuverbinden (wie fpHome)
  // echo(von): Beginn, mit dem eine ältere Seite eine Nacht bzw. Abwesenheit für ein laufendes Fenster hält (siehe planSetzen)
  planPruefen(b, now, echo = () => false) {
    if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).sort().join() !== "fenster,v" || b.v !== 1 || !Array.isArray(b.fenster)) falsch("Plan ungültig");
    if (b.fenster.length > AB_FENSTER) falsch("zu viele Fenster");
    let vor = -Infinity;
    return b.fenster.map(f => {
      if (!f || typeof f !== "object" || Array.isArray(f) || Object.keys(f).sort().join() !== "bis,von" || !Number.isSafeInteger(f.von) || !Number.isSafeInteger(f.bis)) falsch("Fenster ungültig");
      if (f.von <= now && echo(f.von)) return null;   // nicht übernommen (auch keine 400, wenn es schon vorbei ist)
      if (!(f.bis - f.von >= AB_MIN && f.bis - f.von <= AB_MAX)) falsch("Fenster 90 min bis 10 h");
      // Beginn höchstens 1 h zurück – ein laufendes Fenster darf mit seinem ursprünglichen Beginn kommen; Ende höchstens 8 Tage voraus
      const laeuft = f.von <= now && f.bis > now;
      if (!(f.von >= now - AB_ZURUECK || laeuft) || f.bis > now + AB_VORAUS) falsch("Fenster außerhalb des Zeitraums");
      if (f.von < vor) falsch("Fenster überlappen oder sind nicht sortiert");
      vor = f.bis;
      return { von: f.von, bis: f.bis };
    }).filter(Boolean);
  }
  async planSetzen(b) {   // ersetzt den ganzen Plan; leere Liste = Plan löschen (ein laufendes Fenster endet sofort)
    // Eine ältere Seite hält jede gemeldete Absenkung für „außer Haus“ und schickt ein laufendes Fenster mit deren Beginn. Ist das
    // der Beginn einer Nacht oder Abwesenheit, und führt der Dienst kein Fenster mit diesem Beginn, gilt es nicht (sonst begänne
    // ein mit „Wir sind da“ beendetes Fenster neu – auch für die nachts ausgenommenen Räume)
    const now = Date.now(), a0 = (await this.s.get("ab")) || {}, auto = (await this.s.get("auto")) || {};
    const kennt = new Set([a0.win?.von, ...((await this.s.get("plan"))?.fenster || []).map(f => f.von)]), echo = new Set([auto.weg?.von]);
    for (const n of this.naechte(auto, now - AB_MAX)) { if (n.von > now) break; echo.add(n.von); }
    const fenster = this.planPruefen(b, now, v => echo.has(v) && !kennt.has(v));
    await this.s.put("plan", { fenster, t: Date.now() });
    await this.abSofort();
    const ab = (await this.s.get("ab")) || {};
    return { ok: true, fenster, aktiv: ab.win && ab.win.bis > Date.now() ? { von: ab.win.von, bis: ab.win.bis } : null };
  }
  // „Wir sind da“: laufendes Fenster aus dem Plan nehmen und sofort zurückstellen (spätere Fenster bleiben); ebenso eine laufende
  // Abwesenheit (eine Nacht läuft weiter, eine künftige Abwesenheit bleibt)
  async planEnde() {
    const now = Date.now(), plan = (await this.s.get("plan")) || { fenster: [] };
    const lf = plan.fenster.find(f => f.von <= now && f.bis > now);
    const rest = plan.fenster.filter(f => f !== lf);
    // als ausgelassen merken (mit dem Beginn, unter dem der Dienst es führt und meldet): Schickt ein anderes Gerät mit älterem
    // Stand das laufende Fenster erneut, beginnt es nicht wieder – ein späteres Fenster hat einen anderen Beginn
    await this.abAendern(a => { const von = a.win && a.win.bis > now ? a.win.von : lf?.von; if (von == null || a.aus === von) return false; a.aus = von; });
    if (rest.length !== plan.fenster.length) await this.s.put("plan", { ...plan, fenster: rest });
    await this.autoAendern(a => { if (!(a.weg && a.weg.von <= now && a.weg.bis > now)) return false; a.weg = { ...a.weg, bis: now }; });   // abgelaufen: beim Abgleich gelöscht
    await this.abSofort();
    return { ok: true };
  }
  async abSofort() {   // Plan geändert: gleich ausführen; scheitert das, bleibt der Plan gespeichert und der Wecker versucht es erneut
    this.cache = null;
    try { await this.absenkungTakt(); } catch (e) { console.log("Absenkung gestört (" + (e.message || e) + ")"); await this.weckerNachFehler(e); }
  }
  // Absenk-Zustand ändern: frisch lesen, ändern, schreiben (fn liefert false → nichts zu schreiben). Ohne tado-Aufruf
  // dazwischen – andere Anfragen können sich hier nicht dazwischenschieben.
  async abAendern(fn) { const a = (await this.s.get("ab")) || {}; if (fn(a) === false) return null; await this.s.put("ab", a); return a; }

  // ---------- Automatik: Einstellungen der Seite (nur Uhrzeiten, Zeitpunkte und Raum-Nummern – keine Gründe)
  async autoAendern(fn) { const a = (await this.s.get("auto")) || {}; if (fn(a) === false) return a; await this.s.put("auto", a); return a; }
  autoVergessen() { return this.autoAendern(a => { if (!a.nacht?.ohne?.length && !a.frueh) return false; if (a.nacht) a.nacht = { ...a.nacht, ohne: [] }; delete a.frueh; }); }
  // POST /automatik: jede Teilmenge von {nacht, sommer, weg}; streng geprüft (unbekannte Schlüssel → 400)
  autoPruefen(b, now) {
    if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).some(k => !["nacht", "sommer", "weg"].includes(k))) falsch("Automatik ungültig");
    const neu = {}, uhrzeit = s => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s), min = s => s.slice(0, 2) * 60 + +s.slice(3);
    if ("nacht" in b) {
      const n = b.nacht;
      if (n !== null && (!n || typeof n !== "object" || Array.isArray(n) || Object.keys(n).sort().join() !== "ab,bis,ohne,vorlauf" || !uhrzeit(n.ab) || !uhrzeit(n.bis))) falsch("Nachtabsenkung ungültig");
      if (n) {
        const lang = (min(n.bis) - min(n.ab) + 1440) % 1440;   // bis ≤ ab: über Mitternacht
        if (!(lang >= 60 && lang <= 720)) falsch("Nachtfenster 1–12 h");
        // Raum-Nummern wie bei /set: ganze Zahl oder Ziffernfolge, höchstens 9 Stellen
        const ohne = Array.isArray(n.ohne) ? n.ohne.map(z => (typeof z === "number" || (typeof z === "string" && /^\d{1,9}$/.test(z)) ? Number(z) : NaN)) : null;
        if (!ohne || ohne.length > 30 || ohne.some(z => !Number.isInteger(z) || z < 0 || z > 999999999) || new Set(ohne).size !== ohne.length) falsch("Räume ungültig");
        if (!(n.vorlauf === null || (Number.isInteger(n.vorlauf) && n.vorlauf >= 15 && n.vorlauf <= 240))) falsch("Vorlauf 15–240 min");
        neu.nacht = { ab: n.ab, bis: n.bis, ohne: ohne.sort((x, y) => x - y), vorlauf: n.vorlauf };
      } else neu.nacht = null;
    }
    if ("sommer" in b) { if (typeof b.sommer !== "boolean") falsch("Sommermodus ungültig"); neu.sommer = b.sommer; }
    if ("weg" in b) {
      const g = b.weg;
      if (g !== null && (!g || typeof g !== "object" || Array.isArray(g) || Object.keys(g).sort().join() !== "bis,von" || !Number.isSafeInteger(g.von) || !Number.isSafeInteger(g.bis))) falsch("Abwesenheit ungültig");
      // Beginn darf vorbei sein (gilt dann ab sofort); Ende in der Zukunft, höchstens 60 Tage ab Beginn bzw. jetzt
      if (g && !(g.bis > now && g.bis > g.von && g.bis - Math.max(g.von, now) <= WEG_MAX)) falsch("Abwesenheit außerhalb des Zeitraums");
      neu.weg = g && { von: g.von, bis: g.bis };
    }
    return neu;
  }
  async autoSetzen(b) {
    const neu = this.autoPruefen(b, Date.now());
    await this.autoAendern(a => {
      Object.assign(a, neu);
      // eine ausgelassene Nacht bleibt nur, wenn es sie mit den neuen Zeiten noch gibt (gleicher Beginn)
      if (a.pause) { const f = a.nacht && this.nachtFenster(a.nacht, berlinTag(a.pause.von)); if (f && f.von === a.pause.von) a.pause = { von: f.von, bis: f.ende }; else delete a.pause; }
    });
    await this.abSofort();
    return { ok: true, automatik: await this.autoStand() };
  }
  // POST /nacht/pause: an – die laufende Nacht auslassen (sie endet sofort), sonst die nächste; aus – Pause weg (mitten in der
  // Nacht setzt die Absenkung gleich wieder ein). Die Pause verfällt mit dem Ende ihrer Nacht.
  async nachtPause(b) {
    if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).join() !== "an" || typeof b.an !== "boolean") falsch("Pause ungültig");
    const now = Date.now();
    await this.autoAendern(a => {
      if (!b.an) { if (!a.pause) return false; delete a.pause; return; }
      if (!a.nacht) falsch("keine Nachtabsenkung eingestellt");
      const n = this.naechte(a, now).next().value;   // die laufende, sonst die nächste
      if (!n) falsch("keine Nacht geplant");
      if (a.pause?.von === n.von) return false;
      a.pause = { von: n.von, bis: n.ende };
    });
    await this.abSofort();
    return { ok: true, automatik: await this.autoStand() };
  }
  // POST /nacht/frueh: früheste Rückkehr-Zeitpunkte (Dienstbeginn − Vorlauf), von der Seite gerechnet; ersetzt die gemerkten.
  // Hat eine davon die laufende Nacht schon beendet, bleibt sie (die Nacht beginnt nicht wieder, weil eine neue Liste sie nicht
  // mehr nennt)
  async nachtFrueh(b) {
    const now = Date.now();
    if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).join() !== "zeiten" || !Array.isArray(b.zeiten)) falsch("Zeiten ungültig");
    if (b.zeiten.length > FRUEH_MAX) falsch("zu viele Zeiten");
    if (b.zeiten.some(t => !Number.isSafeInteger(t))) falsch("Zeiten ungültig");
    if (b.zeiten.some(t => !(t > now - 12 * 3600e3 && t <= now + 8 * 864e5))) falsch("Zeit außerhalb des Zeitraums");
    let neu = false;
    await this.autoAendern(a => {
      const f = a.nacht && [berlinTag(now - 864e5), berlinTag(now)].map(t => this.nachtFenster(a.nacht, t)).find(f => f.von <= now && f.ende > now);
      const z = [...new Set([...b.zeiten, ...(a.frueh || []).filter(t => f && t > f.von && t <= now)])].sort((x, y) => x - y);
      if (JSON.stringify(a.frueh || []) === JSON.stringify(z)) return false;
      if (z.length) a.frueh = z; else delete a.frueh;
      neu = true;
    });
    if (neu) await this.abSofort();
    return { ok: true };
  }
  async autoStand() { return this.abBericht(await this.s.get("plan"), (await this.s.get("auto")) || {}, (await this.s.get("ab")) || {}, Date.now()).automatik; }
  async autoAufraeumen(now) {   // abgelaufene Abwesenheit und Pause, alte Frühdienst-Zeiten vergessen
    return this.autoAendern(a => {
      let neu = false;
      if (a.weg && !(a.weg.bis > now)) { a.weg = null; neu = true; }
      if (a.pause && !(a.pause.bis > now)) { delete a.pause; neu = true; }
      if (a.frueh?.some(t => !(t > now - 864e5))) { a.frueh = a.frueh.filter(t => t > now - 864e5); if (!a.frueh.length) delete a.frueh; neu = true; }
      if (!neu) return false;
    });
  }
  nachtFenster(n, tag) { return { von: berlinMs(tag, n.ab), ende: berlinMs(n.bis <= n.ab ? tagPlus(tag, 1) : tag, n.bis) }; }   // Nacht, die am Tag beginnt
  // wirksame Nächte, die nach t enden, der Reihe nach: {von, bis (wirksames Ende), ende (Fensterende), frueh}. Ende früher an der
  // ersten Frühdienst-Zeit IM Fenster (nur mit Vorlauf); bleiben weniger als 30 min, entfällt die Nacht. Pausen zählen hier nicht.
  *naechte(auto, t) {
    const n = auto.nacht, f = n?.vorlauf != null ? auto.frueh || [] : [];
    if (!n) return;
    for (let i = 0, tag = berlinTag(t - 864e5); i < 400; i++, tag = tagPlus(tag, 1)) {
      const { von, ende } = this.nachtFenster(n, tag), bis = Math.min(ende, ...f.filter(x => x > von && x < ende));
      if (bis - von < NACHT_MIN || bis <= t) continue;
      yield { von, bis, ende, frueh: bis < ende };
    }
  }
  // Abwesenheit und Nacht jetzt (nacht: die laufende, nicht ausgelassene) samt ihren nächsten Wechseln (für den Wecker)
  autoLage(auto, now) {
    const r = { weg: false, nacht: null, wechsel: [] }, g = auto.weg;
    if (auto.sommer) return r;
    if (g && g.bis > now) { r.weg = g.von <= now; r.wechsel.push(...[g.von, g.bis].filter(t => t > now)); }
    for (const n of this.naechte(auto, now)) {
      if (auto.pause?.von === n.von) continue;
      if (n.von <= now) { r.nacht = n; r.wechsel.push(n.bis); continue; }
      r.wechsel.push(n.von); break;
    }
    return r;
  }
  // Ende der Absenkung je Raum: die laufenden Quellen samt allem, was nahtlos anschließt (höchstens 13 h voraus – weiter reicht
  // kein tado-Timer); ausgenommene Räume ohne die Nächte
  abBis(plan, auto, ab, now) {
    const H = now + AB_TIMER + AB_ERNEUERN, alle = [], nacht = [];
    if (!auto.sommer) {
      if (ab.win) alle.push(ab.win);
      for (const f of plan?.fenster || []) if (f.von > now) alle.push(f);
      if (auto.weg) alle.push(auto.weg);
      for (const n of this.naechte(auto, now)) { if (n.von > H) break; if (auto.pause?.von !== n.von) nacht.push(n); }
    }
    const kette = l => { let e = now; for (let x; e < H && (x = l.find(y => y.von <= e && y.bis > e));) e = x.bis; return Math.min(e, H); };
    const eA = kette(alle), eN = kette([...alle, ...nacht]), ohne = new Set((auto.nacht?.ohne || []).map(String));
    return z => (ohne.has(String(z)) ? eA : eN);
  }
  // tado-Timer für eine Absenkung bis e: bis e + 15 min, höchstens 12 h (fuer: null – gekürzt)
  abTimer(e, jetzt = Date.now()) {
    const d = Math.max(60, Math.round((Math.min(e + AB_NACHLAUF, jetzt + AB_TIMER) - jetzt) / 1000));
    return { varianten: [{ typeSkillBasedApp: "TIMER", durationInSeconds: d }, { type: "TIMER", durationInSeconds: d }], ende: jetzt + d * 1000, fuer: e + AB_NACHLAUF <= jetzt + AB_TIMER ? e : null };
  }
  // Reicht tados Timer eines abgesenkten Raums bis zum Ende e seiner Absenkung (+15 min)? 0: ja · 1: nein, später erneuern
  // (1 h vor Ablauf) · 2: jetzt erneuern (die Absenkung wurde verlängert, oder der Timer läuft bald ab)
  abTimerLage(x, e, now) {
    if (x.art !== "TIMER" || x.nie || x.ruht != null || !Number.isFinite(x.ende) || !(x.ende < e + AB_NACHLAUF - 60e3)) return 0;
    return Math.min(e + AB_NACHLAUF, now + AB_TIMER) > x.ende + 60e3 && (x.ende - now <= AB_ERNEUERN || (x.fuer != null && e > x.fuer)) ? 2 : 1;
  }
  // Stand nach außen: laufende und nächste Absenkung über alle Quellen (Vorrang bei Überlappung: abwesend > außer Haus > Nacht;
  // als nächste die früheste, die nicht ganz in der laufenden liegt) und die Einstellungen der Automatik
  abBericht(plan, auto, ab, now) {
    const q = [], RANG = { abwesend: 3, aussen: 2, nacht: 1 };
    if (!auto.sommer) {
      if (auto.weg && auto.weg.bis > now) q.push({ von: auto.weg.von, bis: auto.weg.bis, art: "abwesend" });
      if (ab.win && ab.win.bis > now) q.push({ von: ab.win.von, bis: ab.win.bis, art: "aussen" });
      for (const f of plan?.fenster || []) if (f.von > now) q.push({ von: f.von, bis: f.bis, art: "aussen" });
      for (const n of this.naechte(auto, now)) { if (n.von > now + AB_VORAUS) break; if (auto.pause?.von !== n.von) q.push({ von: n.von, bis: n.bis, art: "nacht", frueh: n.frueh }); }
    }
    const l = q.filter(x => x.von <= now && x.bis > now).sort((x, y) => RANG[y.art] - RANG[x.art])[0] || null;
    const n = q.filter(x => x.von > now && !(l && x.bis <= l.bis)).sort((x, y) => x.von - y.von || RANG[y.art] - RANG[x.art])[0] || null;
    const fr = x => (x.frueh ? { frueh: true } : {});
    return {
      absenkung: l && { von: l.von, bis: l.bis, art: l.art }, naechste: n && { von: n.von, bis: n.bis, art: n.art },
      automatik: { nacht: auto.nacht || null, sommer: !!auto.sommer, weg: auto.weg && auto.weg.bis > now ? { von: auto.weg.von, bis: auto.weg.bis } : null,
        pause: auto.nacht && auto.pause && auto.pause.bis > now ? { von: auto.pause.von, bis: auto.pause.bis } : null,
        laeuft: l && { art: l.art, bis: l.bis, ...fr(l) }, naechste: n && { art: n.art, von: n.von, bis: n.bis, ...fr(n) } },
    };
  }

  // Termine der Absenkung für den Wecker (≤ jetzt: fällig): Fensterbeginn, -ende, Wechsel von Nacht und Abwesenheit, nächste
  // Prüfung, Rückstellungen
  abTermine(ab, plan, auto, now) {
    const t = Object.values(ab.zu || {}).map(x => x.bis), fenster = auto.sommer ? [] : plan?.fenster || [];
    if (ab.win) t.push(ab.win.bis);
    if (ab.mit) t.push(ab.pruefen);
    for (const f of fenster) if (f.von > now) t.push(f.von);
    const w = fenster.find(f => f.von <= now && f.bis > now);
    if (ab.win ? !(w && w.von <= ab.win.bis) || w.bis !== ab.win.bis : w && ab.aus !== w.von) t.push(now);   // Fenster beginnt, endet oder hat sich geändert
    const l = this.autoLage(auto, now);
    t.push(...l.wechsel);
    if (abMit(!!ab.win || l.weg, !!l.nacht, auto.nacht?.ohne) !== (ab.mit ?? (ab.win ? "a" : ""))) t.push(now);   // andere Räume gehören auf 18 °C
    return t.filter(Number.isFinite);
  }
  // immer nur EIN Durchgang zugleich: Wecker, Statusabruf und neuer Plan können sich sonst an den tado-Aufrufen überholen
  // (dieselbe Kette nutzen die Eingriffe an der Wand und die Fenster-Pause – darin nie status() oder absenkungTakt() aufrufen:
  // beide warten selbst auf die Kette)
  inKette(fn) { const p = this.abKette.then(fn); this.abKette = p.catch(() => {}); return p; }
  absenkungTakt() { return this.inKette(() => this.abLauf()); }
  async abLauf() {
    const now = Date.now();
    let plan = (await this.s.get("plan")) || { fenster: [] };
    if (plan.fenster.some(f => !(f.bis > now))) { plan = { ...plan, fenster: plan.fenster.filter(f => f.bis > now) }; await this.s.put("plan", plan); }   // Vergangenes vergessen
    const auto = await this.autoAufraeumen(now), lage = this.autoLage(auto, now);
    const w = (auto.sommer ? [] : plan.fenster).find(f => f.von <= now);   // laufendes Fenster laut Plan (sortiert, ohne Überlappung)
    let ab = (await this.abAendern(a => {
      const vor = JSON.stringify(a), alt = a.mit ?? (a.win ? "a" : "");
      for (const x of Object.values(a.r || {})) if (!Number.isFinite(x.ende) && a.win) { x.ende = a.win.bis + AB_NACHLAUF; x.fuer = a.lang ? 0 : a.win.bis; }   // Stand der früheren Fassung
      delete a.lang;
      // „außer Haus“: Ein Fenster, das spätestens zum Ende des laufenden beginnt (dasselbe, verlängert, gekürzt, nahtlos folgend),
      // setzt es fort; sonst endet es (Ende erreicht, Plan geändert oder gelöscht, „Wir sind da“, Sommermodus). Beginn – Wecker
      // verpasst und das Fenster ist fast vorbei: dieses Fenster auslassen
      if (a.win && !(w && w.von <= a.win.bis)) delete a.win;
      else if (a.win && w.bis !== a.win.bis) a.win.bis = w.bis;
      if (!a.win && w && a.aus !== w.von) { if (now < w.bis - AB_NACHLAUF) a.win = { von: w.von, bis: w.bis }; else a.aus = w.von; }
      // Soll: Welche Räume gehören jetzt auf 18 °C? Wer die Menge verlässt, wird zurückgestellt (nur dieser Raum; tados Timer
      // läuft spätestens zu ende ab – danach ließe sich eine Einstellung von Hand nicht mehr erkennen); kommt jemand hinzu, prüft
      // gleich ein Durchgang alle Räume der Menge
      const mit = abMit(!!a.win || lage.weg, !!lage.nacht, auto.nacht?.ohne);
      for (const [z, x] of Object.entries(a.r || {})) if (!imSoll(mit, z)) {
        const { ende, ...y } = x;
        if (!a.zu?.[z]) (a.zu ||= {})[z] = { ...y, seit: now, bis: now, ...(x.art !== "MANUAL" && Number.isFinite(ende) ? { ende } : {}) };
        delete a.r[z];
      }
      // Beginn einer Abwesenheit: ALLE Räume auf 18 °C – Eingriffe von vorher (Wand, tado-App in der laufenden Nacht oder im
      // Fenster) gelten nicht weiter: freigegebene und in Ruhe gelassene Räume neu prüfen (Eingriffe währenddessen gelten)
      if (!lage.weg) delete a.weg;
      else if (a.weg !== auto.weg.von) {
        a.weg = auto.weg.von;
        delete a.frei;
        for (const [z, x] of Object.entries(a.r || {})) if (x.nie) delete a.r[z];
        a.alle = 1; a.pruefen = now;
      }
      if (!mit) for (const k of ["mit", "seit", "r", "warten", "blick", "frei", "alle", "pruefen"]) delete a[k];
      else {
        if (!alt || a.seit == null) a.seit = now;
        for (const k of ["frei", "warten"]) if (a[k]) { a[k] = a[k].filter(z => imSoll(mit, z)); if (!a[k].length) delete a[k]; }
        if (a.blick) { for (const z of Object.keys(a.blick)) if (!imSoll(mit, z)) delete a.blick[z]; if (!Object.keys(a.blick).length) delete a.blick; }
        if (!teilmenge(mit, alt)) { a.alle = 1; a.pruefen = now; }
        a.mit = mit;
        // reicht tados Timer eines Raums nicht mehr (Fenster verlängert, Abwesenheit schließt an …): gleich neu stellen
        const e = this.abBis(plan, auto, a, now);
        if (Object.entries(a.r || {}).some(([z, x]) => this.abTimerLage(x, e(z), now) === 2)) a.pruefen = Math.min(a.pruefen ?? now, now);
      }
      if (JSON.stringify(a) === vor) return false;
    })) || (await this.s.get("ab")) || {};
    if (Object.values(ab.zu || {}).some(x => !(x.bis > now))) { await this.abZurueck(now); ab = (await this.s.get("ab")) || {}; }
    if (ab.mit && ab.pruefen <= now) await this.abSenken(now);
    this.cache = null;
    await this.weckerStellen();
  }
  // Steht im Raum noch unsere Absenkung? 18 °C an, als Overlay mit dem Ende, das tado angenommen hat (Antwort offen: jedes)
  abUnsere(s, x) {
    const ov = s && s.overlay, c = Number(ov?.setting?.temperature?.celsius);
    return !!ov && ov.setting?.power === "ON" && Math.abs(c - ABSENK_C) < 0.05 && (!x.art || ov.termination?.type === (x.art === "TIMER" ? "TIMER" : "MANUAL"));
  }
  // Wann einen Raum wieder ansehen, der aus ist oder höchstens 18 °C hat (bis e gehört er auf 18 °C)? Steigen kann er beim
  // nächsten Wechsel im tado-Zeitplan bzw. am Ende einer Einstellung von Hand; reicht die Absenkung weiter als 13 h, spätestens in
  // 12 h; sonst nur bei den übrigen Durchgängen (0). Keine zusätzliche Abfrage bei tado: der Zeitpunkt steht im selben Abruf.
  abBlick(s, e, now) {
    const ov = s.overlay, t = Date.parse((ov ? ov.termination?.projectedExpiry || ov.termination?.expiry : s.nextScheduleChange?.start) || "");
    if (t > now - 10 * 60e3 && t < e - AB_NACHLAUF) return Math.max(t, now) + 2 * 60e3;   // 2 min danach – tado wechselt ggf. etwas später
    return e >= now + AB_TIMER + AB_ERNEUERN ? now + AB_TIMER : 0;
  }
  // Nach einem Fehler kommt der nächste Durchgang erst in 5 bzw. 30 min – für einen Timer, der binnen der nächsten Stunde abläuft
  // und erneuert werden muss (lage), noch ein letzter Versuch 2 min vor seinem Ablauf (Infinity: keiner)
  abKnapp(a, now, lage = () => true) {
    return Math.min(...Object.entries(a.r || {}).filter(([z, x]) => x.art === "TIMER" && !x.nie && x.ruht == null && Number.isFinite(x.ende) && x.ende - now <= AB_ERNEUERN + 5 * 60e3 && lage(z, x))
      .map(([, x]) => x.ende - 2 * 60e3).filter(t => t > now + 60e3));
  }
  // Räume absenken: wer hinzukam, alle Räume der Menge, sonst die wartenden und die im Blick; dazu offene Vormerkungen klären und tados Timer neu
  // stellen, wo er nicht mehr bis zum Ende reicht. Fehler: neuer Durchgang in 5 min (Abfragegrenze, nicht verbunden: 30 min).
  async abSenken(now) {
    const ab = (await this.s.get("ab")) || {}, seit = ab.seit;
    if (!ab.mit) return;
    const dieses = a => !!a.mit && a.seit === seit;   // noch dieselbe Absenkung?
    const pause = e => (e.code === 429 || e.code === 409 ? 30 : 5);
    let h, zones, states;
    try { h = await this.home(); const [zl, zs] = await Promise.all([this.zones(h), this.api("GET", `/homes/${h}/zoneStates`)]); zones = zl; states = zs.zoneStates || {}; }
    catch (e) {
      console.log("Absenkung: tado gerade nicht erreichbar (" + (e.message || e) + ")");
      await this.abAendern(a => { if (!dieses(a)) return false; a.pruefen = Math.min(now + pause(e) * 60e3, this.abKnapp(a, now)); });
      return;
    }
    if (!dieses((await this.s.get("ab")) || {})) return;   // inzwischen verworfen (neu verbunden, anderes Zuhause) oder beendet
    const fp = (await this.s.get("fp")) || {}, ende = this.abBis(await this.s.get("plan"), (await this.s.get("auto")) || {}, ab, now);
    const C = { type: "HEATING", power: "ON", temperature: { celsius: ABSENK_C } };
    let warte = 0;
    const nochmal = new Set();
    // 1) eigene Räume: Kam ein „18 °C“ ohne Antwort an? (nein → neu prüfen) – Timer reicht nicht mehr: bis zum neuen Ende –
    //    unsere 18 °C fehlen (tado-App, Thermostat): Raum in Ruhe lassen
    for (const [z, x] of Object.entries(ab.r || {})) {
      const s = states[z], mein = (fn) => this.abAendern(a => { const y = a.r?.[z]; if (!dieses(a) || y?.start !== x.start) return false; return fn(a, y); });
      if (x.offen) {
        const da = this.abUnsere(s, x);
        await mein((a, y) => { if (da) { delete y.offen; y.art = s.overlay.termination?.type === "TIMER" ? "TIMER" : "MANUAL"; } else delete a.r[z]; });
        if (!da) nochmal.add(z);
      } else if (fp[z] || s?.openWindow) continue;
      else if (!this.abUnsere(s, x)) {
        // tados Timer ist abgelaufen, weil die Erneuerung scheiterte (Abfragegrenze, Störung, Zugang weg) – kein Overlay, keine
        // fremde Änderung: wieder absenken (die gemerkte Einstellung bleibt). Heizt er gerade nicht über 18 °C: ruht bis zum
        // nächsten Wechsel seines Zeitplans (abBlick)
        const set = s?.setting || {}, c = Number(set.temperature?.celsius);
        if (!(x.art === "TIMER" && !x.nie && s && !s.overlay && Number.isFinite(x.ende) && now >= x.ende - 60e3)) { if (!x.nie) await mein((a, y) => { y.nie = 1; delete y.ruht; }); }
        else if (ende(z) - now < AB_NACHLAUF) continue;                         // Absenkung fast vorbei: nicht mehr anfassen
        else if (!(set.power === "ON" && c > ABSENK_C)) { const t = this.abBlick(s, ende(z), now); if (x.ruht !== t) await mein((a, y) => { y.ruht = t; }); }
        else {
          const t = this.abTimer(ende(z));
          try { await this.overlaySetzen(h, z, C, t.varianten); await mein((a, y) => { y.ende = t.ende; y.fuer = t.fuer; delete y.ruht; }); }
          catch (e) {
            // ruht bleibt (bei Ankunft gilt dann weiter die gemerkte Einstellung); kam „18 °C“ doch an, übernimmt der nächste
            // Durchgang tados Timer (unten). Abgelehnt: in Ruhe lassen
            if (e.status >= 400 && e.status < 500) await mein((a, y) => { y.nie = 1; delete y.ruht; });
            else warte = Math.max(warte, pause(e));
            console.log("Absenkung: Raum nicht wieder abgesenkt (" + (e.message || e) + ")");
          }
        }
      }
      else if (x.ruht != null) {   // Wiederabsenken kam an, die Antwort nicht: tados Timer übernehmen (unbekanntes Ende: gleich erneuern)
        const t = Date.parse(s.overlay.termination?.expiry || s.overlay.termination?.projectedExpiry || "");
        await mein((a, y) => { delete y.ruht; y.ende = t > now ? t : now; y.fuer = null; });
      }
      else if (this.abTimerLage(x, ende(z), now) === 2) {
        const t = this.abTimer(ende(z));
        try { await this.overlaySetzen(h, z, C, t.varianten); await mein((a, y) => { y.ende = t.ende; y.fuer = t.fuer; }); }
        catch (e) {
          if (e.status >= 400 && e.status < 500) await mein((a, y) => { y.nie = 1; });   // tado lehnt ab: nicht weiter versuchen
          else warte = Math.max(warte, pause(e));
          console.log("Absenkung: Timer nicht verlängert (" + (e.message || e) + ")");
        }
      }
    }
    // 2) Kandidaten: wer hinzukam, alle heizenden Räume der Menge, sonst die wartenden, die im Blick (und die eben ungeklärten)
    const a0 = (await this.s.get("ab")) || {};
    if (!dieses(a0)) return;
    const frei = new Set(a0.frei || []), alt = new Set(a0.warten || []), warten = [], senken = [], blick = {};
    for (const zz of zones) {
      const z = String(zz.id), s = states[z];
      if (zz.typ !== "HEATING" || !s || !imSoll(a0.mit, z) || a0.r?.[z] || frei.has(z) || !(a0.alle || alt.has(z) || nochmal.has(z) || a0.blick?.[z] != null)) continue;
      if (fp[z] || a0.zu?.[z] || s.openWindow) { warten.push(z); continue; }   // Fenster-Pause/Fenstermodus/Rückstellung zuerst
      // aus oder schon ≤ 18 °C: unberührt, im Blick. Nur im Blick und inzwischen von Hand (tado-App) über 18 °C gestellt: wie eine
      // fremde Änderung in Ruhe lassen, bis diese Einstellung endet (abgesenkt wird, was der Zeitplan hebt)
      const set = s.setting || {}, c = Number(set.temperature?.celsius), nurBlick = !(a0.alle || alt.has(z) || nochmal.has(z));
      if (set.power !== "ON" || !(c > ABSENK_C) || (nurBlick && s.overlay)) { blick[z] = this.abBlick(s, ende(z), now); continue; }
      if (ende(z) - now < AB_NACHLAUF) continue;                               // Absenkung fast vorbei: nicht mehr anfassen
      senken.push([z, s, c]);
    }
    for (const [z, s, c] of senken) {
      if (warte >= 30) { warten.push(z); continue; }   // Abfragegrenze: die übrigen Räume beim nächsten Durchgang
      const start = Date.now(), ov = s.overlay, t = this.abTimer(ende(z), start);
      const vorher = ov && ov.setting ? { setting: ov.setting, term: ov.termination || {} } : null;   // null: Zeitplan
      // Vormerken, BEVOR tado schaltet: Kommt „18 °C“ an, die Antwort aber nicht, wird trotzdem zurückgestellt
      const ok = await this.abAendern(a => { if (!dieses(a) || a.r?.[z] || a.frei?.includes(z) || !imSoll(a.mit, z)) return false; (a.r ||= {})[z] = { start, soll: c, vorher, art: null, offen: 1, ende: t.ende, fuer: t.fuer }; });
      if (!ok) continue;
      try {
        // nur als tado-Timer (Selbstschutz) – nimmt tado keinen an, bleibt der Raum unberührt (nie 18 °C ohne Ende)
        const term = await this.overlaySetzen(h, z, C, t.varianten);
        await this.abAendern(a => { const y = a.r?.[z]; if (y?.start !== start) return false; delete y.offen; y.art = /TIMER/.test(JSON.stringify(term)) ? "TIMER" : "MANUAL"; });
      } catch (e) {
        // eindeutig abgelehnt (4xx, Abfragegrenze, nicht verbunden): nichts geschaltet → Vormerkung weg. Netzfehler/Störung:
        // Vormerkung bleibt, der nächste Durchgang sieht nach
        const klar = (e.status >= 400 && e.status < 500) || e.code === 429 || e.code === 409;
        if (klar) await this.abAendern(a => { if (a.r?.[z]?.start !== start) return false; delete a.r[z]; });
        if (e.code === 429 || e.code === 409) warten.push(z);
        if (!(e.status >= 400 && e.status < 500)) warte = Math.max(warte, pause(e));
        console.log("Absenkung: Raum nicht abgesenkt (" + (e.message || e) + ")");
      }
    }
    // 3) nächster Durchgang: nach einem Fehler in 5 bzw. 30 min (offene Vormerkung, Timer, übrige Räume), sonst wartende Räume
    //    spätestens alle 15 min ansehen, nach einer Fenster-Pause oder Rückstellung gleich zu deren Ende; Räume im Blick zu ihrem
    //    Zeitpunkt; Timer 1 h vor Ablauf – ist die Erneuerung fällig, aber ausgelassen (tados Fenstermodus), wie wartende Räume in
    //    15 min erneut, zuletzt kurz bevor tados Timer abläuft
    await this.abAendern(a => {
      if (!dieses(a)) return false;
      a.warten = [...new Set(warten)].filter(z => !a.r?.[z] && !(a.frei || []).includes(z));
      if (!a.warten.length) delete a.warten;
      a.blick = Object.fromEntries(Object.entries(blick).filter(([z]) => imSoll(a.mit, z) && !a.r?.[z] && !(a.frei || []).includes(z)));
      if (!Object.keys(a.blick).length) delete a.blick;
      delete a.alle;
      const t = [];
      if (warte) t.push(now + warte * 60e3, this.abKnapp(a, now, (z, x) => this.abTimerLage(x, ende(z), now) === 2));
      else {
        for (const z of a.warten || []) t.push(now + 15 * 60e3, fp[z]?.bis, a.zu?.[z]?.bis);
        t.push(...Object.values(a.blick || {}).filter(Boolean));
        for (const [z, x] of Object.entries(a.r || {})) if (x.ruht && !x.nie) t.push(x.ruht > now ? x.ruht : fp[z]?.bis > now ? fp[z].bis : now + 15 * 60e3);   // verpasst (Fenster): wie wartende
        for (const [z, x] of Object.entries(a.r || {})) if (this.abTimerLage(x, ende(z), now)) {
          const f = x.ende - AB_ERNEUERN, l = x.ende - 2 * 60e3;
          t.push(fp[z] ? fp[z].bis : f > now ? f : Math.min(now + 15 * 60e3, l > now + 60e3 ? l : Infinity));
        }
      }
      const n = Math.min(...t.filter(Number.isFinite));
      if (Number.isFinite(n)) a.pruefen = Math.max(now + 60e3, n); else delete a.pruefen;
    });
  }
  // Rückstellung (wie fensterZurueck): nur wo noch unsere 18 °C stehen; Fehler → neuer Versuch in 5 min (Abfragegrenze oder
  // nach 12 Versuchen: 30 min), 2 Tage nach Fälligkeit aufgeben; tado nicht mehr verbunden → aufgeben
  async abZurueck(now) {
    const ab = (await this.s.get("ab")) || {};
    const faellig = Object.entries(ab.zu || {}).filter(([, x]) => !(x.bis > now));
    if (!faellig.length) return;
    let h, states, fehler = null;
    try { h = await this.home(); states = (await this.api("GET", `/homes/${h}/zoneStates`)).zoneStates || {}; } catch (e) { fehler = e; }
    const weg = new Set(), neu = {};
    const noch = async (z, x) => ((await this.s.get("ab")) || {}).zu?.[z]?.start === x.start;   // inzwischen von Hand geändert?
    for (const [z, x] of faellig) {
      try {
        if (fehler) throw fehler;
        if (!(await noch(z, x))) continue;
        // Fenster-Pause läuft gerade in diesem Raum: Übergabe – sie stellt nach ihrem Ende die Einstellung von VOR der
        // Absenkung her (sonst käme danach wieder 18 °C)
        const fp = (await this.s.get("fp")) || {};
        // Ist ihr „Aus“ noch ungeklärt (Antwort blieb aus): Raum aus → angekommen, Übergabe. Heizt er noch, verwirft der nächste
        // Abruf die Pause womöglich als nicht angekommen – mit ihr ginge die Rückstellung verloren. Deshalb wie bei einem Fehler
        // später erneut (spätestens kurz vor Ablauf von tados Timer); dann nicht mehr warten: Pause gilt als nicht angekommen,
        // hier wird zurückgestellt
        const pAus = states[z]?.setting?.power === "OFF";
        if (fp[z]?.offen && !pAus && x.ende - 60e3 > now + 60e3) throw Object.assign(new Error("Fenster-Pause noch ungeklärt"), { code: 503 });
        if (fp[z] && (!fp[z].offen || pAus)) { fp[z].vorher = x.vorher; fp[z].soll = x.soll; await this.s.put("fp", fp); weg.add(z); continue; }
        // unser Timer abgelaufen (ruhend oder noch nicht wieder angesehen), Raum läuft nach Zeitplan: die gemerkte Einstellung gilt
        const ruhte = !x.nie && !!states[z] && !states[z].overlay && (x.ruht != null || (x.art === "TIMER" && Number.isFinite(x.ende) && now >= x.ende - 60e3));
        if (this.abUnsere(states[z], x) || ruhte) {
          if (x.vorher) await this.wiederherstellen(h, z, x.vorher, Date.now());
          else if (!ruhte) await this.api("DELETE", `/homes/${h}/zones/${z}/overlay`);
        }
        weg.add(z);   // sonst: jemand hat eingegriffen oder tados Timer ist schon abgelaufen – nichts zurückstellen
      } catch (e) {
        if (e.code === 409) { weg.add(z); continue; }
        x.versuche = (x.versuche || 0) + 1;
        // 2 Tage ab Fälligkeit (nicht ab Beginn der Absenkung – eine Abwesenheit dauert länger)
        if (now - (x.seit ?? x.start ?? now) > 48 * 3600e3) { weg.add(z); console.log("Absenkung: Zurückstellen nach 2 Tagen aufgegeben"); }
        else {
          x.bis = now + (e.code === 429 || x.versuche > 12 ? 30 : 5) * 60e3;
          if (x.ende - 60e3 > now + 60e3) x.bis = Math.min(x.bis, x.ende - 60e3);   // noch einmal kurz bevor tados Timer abläuft
          neu[z] = x;
        }
      }
    }
    await this.abAendern(a => {
      for (const [z, x] of faellig) { if (a.zu?.[z]?.start !== x.start) continue; if (weg.has(z)) delete a.zu[z]; else if (neu[z]) a.zu[z] = neu[z]; }
      if (a.zu && !Object.keys(a.zu).length) delete a.zu;
    });
    this.cache = null;
  }
  // eigener Eingriff in einen Raum (Wand): die Absenkung lässt ihn los – kein Zurückstellen, nicht erneut, bis er die Menge verlässt
  async abAbbrechen(zone) {
    const z = String(this.zone(zone));
    const a = await this.abAendern(a => {
      let neu = false;
      if (a.r?.[z]) { delete a.r[z]; neu = true; }
      if (a.zu?.[z]) { delete a.zu[z]; if (!Object.keys(a.zu).length) delete a.zu; neu = true; }
      if (a.warten?.includes(z)) { a.warten = a.warten.filter(x => x !== z); neu = true; }
      if (a.blick?.[z] != null) { delete a.blick[z]; if (!Object.keys(a.blick).length) delete a.blick; neu = true; }
      if (imSoll(a.mit, z) && !a.frei?.includes(z)) { (a.frei ||= []).push(z); neu = true; }
      return neu;
    });
    if (a) await this.weckerStellen();
  }

  // Merker je Raum: Seit wann steht ein Fenster offen, seit wann ist die Luft zu feucht? Die Seite zeigt daraus Hinweise.
  // - Fenster: tado erkennt das Öffnen am Temperatursturz und beendet seine Meldung nach einer festen Zeit von selbst –
  //   auch wenn das Fenster offen bleibt. Die Öffnung gilt deshalb weiter, solange der Raum nicht wieder wärmer wird
  //   (höchstens 3 Stunden). Meldet tado während dieser Zeit oder binnen 30 Minuten nach seiner letzten Meldung erneut,
  //   zählt das zur selben Öffnung (der Beginn bleibt stehen).
  // - Feuchte: Beginn ab 65 %, Ende erst unter 63 % (sonst flackert die Anzeige an der Grenze) – nach dem gerundeten Wert, also
  //   genau die Schwellen, nach denen die Seite „lüften“ zeigt (eine Regel; js/app/heizung.js LUEFT_AB/LUEFT_BIS).
  // Ergänzt die Räume um fensterOffen, fensterSeit, feuchtSeit; liefert true, wenn sich die Merker geändert haben.
  merken(z, raeume, states, now) {
    const FEUCHT_AB = 65, FEUCHT_ENDE = 63, ERNEUT = 30 * 60e3, NACHLAUF = 3 * 3600e3, LUECKE = 30 * 60e3;
    const merk = z.merk || {}, vorher = JSON.stringify(merk);
    const luecke = now - (z.mt || 0) > LUECKE;      // lange kein Abruf: was dazwischen war, ist nicht belegt
    const ids = new Set(raeume.map(r => String(r.id)));
    for (const k of Object.keys(merk)) if (!ids.has(k)) delete merk[k];
    for (const r of raeume) {
      const m = merk[r.id] || {};
      if (m.fz && (luecke || now - m.fl > ERNEUT)) { delete m.f; delete m.fl; delete m.fm; delete m.fz; }   // beendete Öffnung: nach 30 min vergessen
      if (r.fenster) {
        if (!m.f || (luecke && now - (m.fl || 0) > ERNEUT)) {     // neue Öffnung: Beginn laut tado, sonst der Zeitpunkt dieses Abrufs
          const t0 = Date.parse(states[String(r.id)]?.openWindow?.detectedTime || "");
          m.f = t0 > 0 && t0 <= now ? t0 : now; m.fm = r.ist; m.fl = now;
        }
        delete m.fz;                                   // erneute Meldung binnen 30 min: dieselbe Öffnung
        if (now - m.fl > 5 * 60e3) m.fl = now;         // „zuletzt gemeldet“ in 5-Minuten-Schritten (spart Schreibvorgänge)
        if (r.ist != null && (m.fm == null || r.ist < m.fm)) m.fm = r.ist;
      } else if (m.f && !m.fz) {
        const kuehltAus = !luecke && r.ist != null && m.fm != null && r.ist <= m.fm + 0.2 && now - m.fl < NACHLAUF;
        if (kuehltAus) { if (r.ist < m.fm) m.fm = r.ist; }
        else if (luecke || now - m.fl > ERNEUT) { delete m.f; delete m.fl; delete m.fm; }
        else m.fz = 1;                                 // beendet – Beginn noch bis 30 min nach der letzten Meldung merken
      }
      const fe = r.feuchte == null ? null : Math.round(r.feuchte);   // wie auf der Seite angezeigt (ganze Prozent)
      if (fe == null || !(fe >= FEUCHT_ENDE)) delete m.h;
      else if (luecke) { if (fe >= FEUCHT_AB) m.h = now; else delete m.h; }
      else if (fe >= FEUCHT_AB && !m.h) m.h = now;
      r.fensterOffen = !!m.f && !m.fz; r.fensterSeit = r.fensterOffen ? m.f : null; r.feuchtSeit = m.h || null;
      if (Object.keys(m).length) merk[r.id] = m; else delete merk[r.id];
    }
    z.merk = merk;
    return JSON.stringify(merk) !== vorher;
  }
  zone(zone) {   // Raumnummer aus der Anfrage: nur ganze Zahlen ab 0
    const z = typeof zone === "number" || (typeof zone === "string" && /^\d{1,9}$/.test(zone)) ? Number(zone) : NaN;
    if (!Number.isSafeInteger(z) || z < 0) throw Object.assign(new Error("Raum fehlt"), { code: 400 });
    return z;
  }
  async overlay(zone, setting, termination) {
    const z = this.zone(zone);
    const h = await this.home();
    // tado akzeptiert je nach Gerät/Konto unterschiedliche Schreibweisen für das Ende einer manuellen Einstellung.
    const variants = termination === "MANUAL"
      ? [{ typeSkillBasedApp: "MANUAL" }, { type: "MANUAL" }]
      : [{ typeSkillBasedApp: "NEXT_TIME_BLOCK" }, { type: "TADO_MODE" }, { typeSkillBasedApp: "MANUAL" }, { type: "MANUAL" }];
    // zuletzt erfolgreiche Variante zuerst probieren – getrennt je gewünschtem Ende: sonst würde nach einmal „Aus“
    // (immer dauerhaft) jede spätere Temperatur dauerhaft statt „bis zum nächsten Zeitblock“ gesetzt
    const merkName = termination === "MANUAL" ? "overlayOk:MANUAL" : "overlayOk:BLOCK";
    const ok = await this.s.get(merkName);
    if (ok) variants.sort((x, y) => (JSON.stringify(y) === JSON.stringify(ok)) - (JSON.stringify(x) === JSON.stringify(ok)));
    // Schreiben über dieselbe Kette wie die Absenkung und die Fenster-Pause: Sonst käme deren 18 °C bzw. „Aus“ womöglich NACH
    // dem Eingriff bei tado an (Raum freigegeben, aber auf 18 °C bzw. aus ohne Rückstellung). Den neuen Stand erst danach holen – außerhalb der Kette (siehe inKette).
    await this.inKette(async () => {
      let last;
      for (const term of variants) {
        try {
          await this.api("PUT", `/homes/${h}/zones/${z}/overlay`, { setting, termination: term });
          await this.pauseAbbrechen(z);   // der Eingriff ist bei tado angekommen: erst jetzt stellt die Fenster-Pause nichts mehr zurück
          await this.abAbbrechen(z);      // … und die Absenkung lässt den Raum los
          // nur eine Variante merken, die zum gewünschten Ende passt (die dauerhafte Notlösung nie für „bis Zeitblock“)
          if (termination === "MANUAL" || !/MANUAL/.test(JSON.stringify(term))) await this.s.put(merkName, term);
          return;
        } catch (e) {
          last = e;
          if (e.status !== 422 && e.status !== 400) throw e;   // nur bei „ungültig“ die nächste Variante probieren
        }
      }
      throw last;
    });
    return this.status(true);
  }
  async setTemp(zone, temp) {
    const t = Math.round(Number(temp) * 2) / 2;
    if (!(t >= 5 && t <= 25)) throw Object.assign(new Error("Temperatur 5–25 °C"), { code: 400 });
    return this.overlay(zone, { type: "HEATING", power: "ON", temperature: { celsius: t } }, "NEXT_TIME_BLOCK");
  }
  async auto(zone) {
    const z = this.zone(zone);
    const h = await this.home();
    await this.inKette(async () => {   // wie overlay(): nicht mit einem Absenk-Durchgang überholen
      await this.api("DELETE", `/homes/${h}/zones/${z}/overlay`);
      await this.pauseAbbrechen(z);
      await this.abAbbrechen(z);
    });
    return this.status(true);
  }
}
