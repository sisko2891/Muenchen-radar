// Katzingers Castle – Arbeitsweg (eigener Cloudflare-Dienst, unabhängig von der Heizung)
// Start- und Zieladresse kommen ausschließlich aus Secrets (WEG_START, WEG_ZIEL).
// Nach außen gehen nur Fahrzeit, Stau-Minuten und Abfahrtszeit – keine Adressen, Koordinaten oder Strecke.

const ORIGINS = ["https://sisko2891.github.io"];
const TOMTOM_ZEIT = 15e3;   // Zeitlimit je Anfrage an TomTom – eine hängende Verbindung blockiert sonst den ganzen Dienst

function cors(req) {
  const o = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "X-Castle-Pass, X-Castle-Geraet",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  };
}
const json = (req, status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...cors(req) } });

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    // Anfragen ganz ohne Passwort sofort abweisen – sie wecken den Speicher-Dienst gar nicht erst
    if (!req.headers.get("X-Castle-Pass")) return json(req, 401, { error: "Passwort fehlt" });
    return env.WEG.get(env.WEG.idFromName("weg")).fetch(req);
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


export class WegState {
  constructor(ctx, env) { this.s = ctx.storage; this.env = env; this.bremse = new Bremse(ctx.storage); }

  async fetch(req) {
    const url = new URL(req.url);
    const p = await this.bremse.pruefen(req, this.env.WEG_PASS);
    if (p) return json(req, p.status, p.body);
    try {
      if (url.pathname === "/verkehr") return json(req, 200, await this.verkehr(url.searchParams.get("ankunft")));
      if (url.pathname === "/check") return json(req, 200, { ok: true });
      return json(req, 404, { error: "unbekannt" });
    } catch (e) {
      // Unerwartetes (TomTom nicht erreichbar oder Antwort unlesbar): keine rohe Laufzeit-Meldung nach außen
      if (!(Number.isInteger(e.code) && e.code >= 400 && e.code <= 599)) return json(req, 502, { error: "Verkehrsdienst gerade nicht erreichbar" });
      return json(req, e.code, { error: e.message || "Fehler" });
    }
  }

  async geo(slot, addr, key) {
    // Nur ein Fingerabdruck der Adresse wird zum Vergleich gespeichert, nicht die Adresse selbst
    const fp = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(addr)))).slice(0, 8).join(".");
    const c = await this.s.get("geo:" + slot);
    if (c && c.fp === fp) return c;
    const r = await fetch(`https://api.tomtom.com/search/2/geocode/${encodeURIComponent(addr)}.json?key=${key}&limit=1&countrySet=DE&language=de-DE`, { signal: AbortSignal.timeout(TOMTOM_ZEIT) });
    if (!r.ok) throw Object.assign(new Error("Adresse nicht auflösbar"), { code: 502 });
    const p = (await r.json()).results?.[0]?.position;
    if (!p) throw Object.assign(new Error(`${slot === "start" ? "Start" : "Ziel"}adresse nicht gefunden`), { code: 502 });
    const v = { fp, lat: p.lat, lon: p.lon };
    await this.s.put("geo:" + slot, v);
    return v;
  }

  async verkehr(ankunft) {
    const key = this.env.TOMTOM_KEY, a = this.env.WEG_START, b = this.env.WEG_ZIEL;
    if (!key || !a || !b) throw Object.assign(new Error("Arbeitsweg nicht eingerichtet"), { code: 501 });
    const t = new Date(ankunft || NaN);
    if (isNaN(t)) throw Object.assign(new Error("Ankunftszeit fehlt"), { code: 400 });
    // nur bevorstehende Ankünfte bis zur Reichweite des Dienstplans (die Seite fragt den nächsten Dienst ab, auch Wochen vorher
    // einmal zur Probe) – sonst kostete jede beliebige Minute einen TomTom-Abruf
    const d = t.getTime() - Date.now();
    if (d < -5 * 60e3 || d > 45 * 864e5) throw Object.assign(new Error("Ankunftszeit außerhalb 0–45 Tage"), { code: 400 });
    const ck = t.toISOString().slice(0, 16);
    const cache = (await this.s.get("vk")) || {};
    for (const k of Object.keys(cache)) if (cache[k].until < Date.now()) delete cache[k];
    if (cache[ck]) return cache[ck].v;
    // gleichzeitige Anfragen derselben Ankunft (mehrere Geräte im selben Minutentakt): ein gemeinsamer TomTom-Abruf;
    // ein Fehler trifft dann alle Wartenden – sie hätten denselben bekommen
    this.laufend ??= new Map();
    if (this.laufend.has(ck)) return this.laufend.get(ck);
    const p = this.routeHolen(t, ck, key, a, b).finally(() => this.laufend.delete(ck));
    this.laufend.set(ck, p);
    return p;
  }
  async routeHolen(t, ck, key, a, b) {
    const [p1, p2] = await Promise.all([this.geo("start", a, key), this.geo("ziel", b, key)]);
    const q = new URLSearchParams({ key, traffic: "true", travelMode: "car", routeType: "fastest", computeTravelTimeFor: "all" });
    // Ankunft liegt weiter in der Zukunft: TomTom rechnet die Abfahrt mit Verkehrsprognose aus; sonst Lage ab jetzt
    const jetzt = !(t.getTime() - Date.now() > 20 * 60e3);
    if (jetzt) q.set("departAt", "now"); else q.set("arriveAt", t.toISOString().replace(/\.\d+Z$/, "Z"));
    const r = await fetch(`https://api.tomtom.com/routing/1/calculateRoute/${p1.lat},${p1.lon}:${p2.lat},${p2.lon}/json?${q}`, { signal: AbortSignal.timeout(TOMTOM_ZEIT) });
    if (r.status === 429) throw Object.assign(new Error("Verkehrsabfragen für heute aufgebraucht"), { code: 429 });
    if (!r.ok) throw Object.assign(new Error(`Verkehrsabfrage fehlgeschlagen (${r.status})`), { code: 502 });
    const sm = (await r.json()).routes?.[0]?.summary || {};
    const sek = sm.travelTimeInSeconds || 0;
    // Antwort ohne Route: nicht als „0 Minuten“ merken und anzeigen
    if (!(sek > 0)) throw Object.assign(new Error("Verkehrsdienst lieferte keine Route"), { code: 502 });
    const v = {
      minuten: Math.round(sek / 60),
      stau: Math.round((sm.trafficDelayInSeconds || 0) / 60),
      // kurz vor der Ankunft rechnet TomTom „ab jetzt“ – die nötige Abfahrtszeit ergibt sich dann aus Ankunft minus Fahrzeit
      los: jetzt ? (sek ? new Date(t.getTime() - sek * 1000).toISOString() : null) : (sm.departureTime || null),
      stand: new Date().toISOString(),
    };
    // Zwischenspeicher nacheinander schreiben und dabei frisch lesen: gleichzeitig gemerkte andere Ankünfte bleiben erhalten
    const w = (this.vkKette || Promise.resolve()).then(async () => {
      const cache = (await this.s.get("vk")) || {};
      for (const k of Object.keys(cache)) if (cache[k].until < Date.now()) delete cache[k];
      cache[ck] = { until: Date.now() + 5 * 60e3, v };
      await this.s.put("vk", cache);
    });
    this.vkKette = w.catch(() => {});
    await w;
    return v;
  }
}
