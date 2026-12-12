// Prüfung des Arbeitsweg-Dienstes ohne Netz: TomTom ist nachgestellt, alle Daten erfunden.  Aufruf:  node weg/pruefen.mjs
// Geprüft wird durch den Eingang des Dienstes (dienst.fetch) samt Speicher-Dienst WegState: Speicher als Map, Uhr gestellt
// (auch new Date()), Meldungen des Dienstes abgefangen. Jede Anfrage, die nicht an das nachgestellte TomTom geht, zählt als Fehler.
import dienst, { WegState } from "./index.js";
import { createHash } from "node:crypto";

let ok = 0, fehl = 0;
const melde = console.log.bind(console);
const eq = (name, ist, soll) => {
  const a = typeof ist === "object" ? JSON.stringify(ist) : ist, b = typeof soll === "object" ? JSON.stringify(soll) : soll;
  if (a === b) ok++; else { fehl++; melde("FEHLER", name, "\n  ist :", a, "\n  soll:", b); }
};
// „wirft“: Der Dienst lehnt mit diesem Status (und diesem Fehlertext) ab
const wirft = async (name, fn, code, text) => {
  const r = await fn();
  if (r.status === code && (text === undefined || r.d?.error === text)) ok++;
  else { fehl++; melde("FEHLER", name, "\n  ist :", r.status, r.text, "\n  soll:", code, text ?? ""); }
};

const ADRESSE = "https://weg.example", TOMTOM = "https://api.tomtom.com", PASS = "passwort-1", HEIM = "203.0.113.7", KEY = "tt-schluessel-erfunden";
const START = "Beispielweg 1, 00000 Musterstadt", ZIEL = "Probeplatz 2, 00000 Beispielhausen", ZIEL2 = "Werkstraße 3, 00000 Probedorf";   // erfundene Adressen
const ORTE = { [START]: { lat: 48.00123, lon: 11.00234 }, [ZIEL]: { lat: 48.50345, lon: 11.50456 }, [ZIEL2]: { lat: 48.70567, lon: 11.70678 } };   // erfundene Koordinaten
const STRECKE = "Route 48.00123,11.00234:48.50345,11.50456";
const MIN = 60e3, STD = 3600e3, TAG = 24 * STD;

// ---------- Uhr, Speicher, Protokoll
const EchtDate = Date, echtFetch = globalThis.fetch, echtKonsole = {};
let uhr = EchtDate.parse("2026-12-08T09:00:00Z");
class Uhr extends EchtDate { constructor(...a) { if (a.length) super(...a); else super(uhr); } static now() { return uhr; } }
const iso = t => (Number.isFinite(t) ? new EchtDate(t).toISOString() : String(t));
const protokoll = [], unerwartet = [], antworten = [], alleAnfragen = [];
// Speicher des Speicher-Dienstes: genau die benutzten Aufrufe (get, put)
function speicher() {
  const m = new Map(), k = v => (v === undefined ? v : structuredClone(v));
  return { m, get: async x => k(m.get(x)), put: async (x, v) => { m.set(x, k(v)); } };
}

// ---------- nachgestelltes TomTom (Adressen auflösen, Strecke rechnen) und der Dienst im Prozess
let W = null;   // die Welt, deren Dienst gerade läuft
const antwort = (status, body) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function welt({ pass = PASS, ohne = [], ablage = speicher(), ziel = ZIEL } = {}) {
  const w = { pass, s: ablage, anfragen: [], stoer: null, geweckt: 0, namen: [],
    route: { lengthInMeters: 23456, travelTimeInSeconds: 1790, trafficDelayInSeconds: 245, departureTime: "2026-12-09T08:30:10+01:00", arrivalTime: "2026-12-09T09:00:00+01:00" } };
  w.tomtom = async a => {
    const st = w.stoer && await w.stoer(a);
    if (st) return st;
    if (a.frage.get("key") !== KEY) return antwort(403, { detailedError: { code: "Forbidden" } });
    let x;
    if ((x = a.pfad.match(/^\/search\/2\/geocode\/(.+)\.json$/))) {   // die Antwort nennt Adresse und Koordinaten – beides darf nicht weiter hinaus
      const adr = decodeURIComponent(x[1]), p = ORTE[adr];
      return antwort(200, { summary: { query: adr.toLowerCase(), numResults: p ? 1 : 0 }, results: p ? [{ type: "Point Address", address: { freeformAddress: adr }, position: p }] : [] });
    }
    if ((x = a.pfad.match(/^\/routing\/1\/calculateRoute\/([\d.]+),([\d.]+):([\d.]+),([\d.]+)\/json$/)))
      return antwort(200, { formatVersion: "0.0.12", routes: [{ summary: w.route, legs: [{ points: [{ latitude: +x[1], longitude: +x[2] }, { latitude: +x[3], longitude: +x[4] }] }] }] });
    return antwort(404, {});
  };
  w.env = { WEG_PASS: pass, TOMTOM_KEY: KEY, WEG_START: START, WEG_ZIEL: ziel };
  for (const k of ohne) delete w.env[k];
  // Speicher-Dienst im Prozess: ein Exemplar; neustart() verwirft es (der Speicher bleibt) – wie nach einer Ruhepause bei Cloudflare
  let objekt = null;
  w.neustart = () => { objekt = null; };
  w.env.WEG = { idFromName: name => ({ name }), get: id => ({ fetch: async (ein, init) => { W = w; w.geweckt++; w.namen.push(id.name);
    return (objekt ??= new WegState({ storage: w.s }, w.env)).fetch(ein instanceof Request ? ein : new Request(ein, init)); } }) };
  w.seit = () => { const n = w.anfragen.length; return () => w.anfragen.slice(n).map(a => (a.pfad.startsWith("/search/") ? "Ort " + decodeURIComponent(a.pfad.slice(18, -5)) : "Route " + a.pfad.split("/")[4])); };
  return w;
}
const CTX = { waitUntil() {}, passThroughOnException() {} };
// Anfrage der Seite an den Dienst; die Antwort wird für die Schlussprüfung (nichts Geheimes) aufgehoben
async function ruf(w, pfad, { m = "GET", pass = w.pass, ip = HEIM, ger, herkunft } = {}) {
  const k = { ...(pass ? { "X-Castle-Pass": pass } : {}), ...(ip ? { "CF-Connecting-IP": ip } : {}), ...(ger ? { "X-Castle-Geraet": ger } : {}), ...(herkunft ? { Origin: herkunft } : {}) };
  W = w;
  const r = await dienst.fetch(new Request(ADRESSE + pfad, { method: m, headers: k }), w.env, CTX);
  const text = await r.text(); let d = null; try { d = JSON.parse(text); } catch {}
  antworten.push({ pfad: pfad.split("?")[0], text: text + "\n" + [...r.headers].join("\n") });
  return { status: r.status, d, text, kopf: r.headers };
}
const sd = async p => { const r = await p; return [r.status, r.d]; };
let ratNr = 0;   // n verschiedene falsche Passwörter von einem Anschluss; zurück kommt die letzte Antwort
const raten = async (w, ip, n, o = {}) => { let r; for (let i = 0; i < n; i++) r = await ruf(w, "/check", { pass: "raten-" + ++ratNr, ip, ...o }); return r; };
const an = t => "/verkehr?ankunft=" + encodeURIComponent(typeof t === "number" ? iso(t) : t);

globalThis.Date = Uhr;
globalThis.fetch = async (u, o = {}) => {   // nur das nachgestellte TomTom antwortet, nie das Netz
  const url = new URL(String(u)), a = { m: o.method || "GET", pfad: url.pathname, frage: url.searchParams, url: String(u), kopf: { ...o.headers }, koerper: o.body == null ? "" : String(o.body), frist: o.signal instanceof AbortSignal };
  if (!W || url.origin !== TOMTOM) { unerwartet.push(a.m + " " + url.origin + url.pathname); throw new Error("unerwartete Adresse"); }
  W.anfragen.push(a); alleAnfragen.push(a);
  return W.tomtom(a);
};
for (const k of ["log", "info", "warn", "error", "debug"]) { echtKonsole[k] = console[k]; console[k] = (...a) => { protokoll.push(a.map(String).join(" ")); }; }

try {
  // ---------- Eingang: Herkunft (CORS), OPTIONS, ohne Passwort, unbekannte Wege
  {
    const w = welt(), kopf = r => ["Access-Control-Allow-Origin", "Access-Control-Allow-Methods", "Access-Control-Allow-Headers", "Access-Control-Max-Age", "Vary"].map(k => r.kopf.get(k));
    let r = await ruf(w, "/verkehr", { m: "OPTIONS", pass: "" });
    const SEITE = r.kopf.get("Access-Control-Allow-Origin");   // die eine erlaubte Herkunft steht im Dienst
    eq("erlaubte Herkunft: genau eine https-Adresse bei GitHub Pages", /^https:\/\/[a-z0-9-]+\.github\.io$/.test(SEITE), true);
    r = await ruf(w, "/verkehr", { m: "OPTIONS", pass: "", herkunft: SEITE });
    eq("OPTIONS: 204 ohne Inhalt", [r.status, r.text], [204, ""]);
    eq("OPTIONS: Kopfzeilen (nur Lesen)", kopf(r), [SEITE, "GET, OPTIONS", "X-Castle-Pass, X-Castle-Geraet", "600", "Origin"]);
    r = await ruf(w, an(uhr + STD), { pass: "", herkunft: SEITE });
    eq("ohne Passwort → 401", [r.status, r.d], [401, { error: "Passwort fehlt" }]);
    eq("Antwort: Kopfzeilen", [r.kopf.get("Content-Type"), r.kopf.get("Cache-Control"), r.kopf.get("X-Content-Type-Options"), ...kopf(r)],
      ["application/json", "no-store", "nosniff", SEITE, "GET, OPTIONS", "X-Castle-Pass, X-Castle-Geraet", "600", "Origin"]);
    eq("unbekannter Weg ohne Passwort → 401", (await ruf(w, "/gibtsnicht", { pass: "" })).status, 401);
    eq("OPTIONS und Anfragen ohne Passwort wecken den Speicher-Dienst nicht", [w.geweckt, w.s.m.size, w.anfragen.length], [0, 0, 0]);
    const gesehen = [];
    for (const herkunft of ["https://boese.example", SEITE + ".boese.example", SEITE.replace("https:", "http:"), SEITE + ":8443", "null"])
      for (const o of [{ m: "OPTIONS", pass: "" }, {}]) gesehen.push((await ruf(w, "/check", { ...o, herkunft })).kopf.get("Access-Control-Allow-Origin"));
    eq("fremde Herkunft wird nie zurückgegeben (OPTIONS und Antworten)", gesehen.every(x => x === SEITE), true);
    for (const pfad of ["/", "/gibtsnicht", "/verkehr/", "/Verkehr", "/check/x", "/callback"]) await wirft("unbekannter Weg " + pfad + " → 404", () => ruf(w, pfad), 404, "unbekannt");
    eq("Speicher-Dienst immer unter dem Namen „weg“", [...new Set(w.namen)], ["weg"]);
  }

  // ---------- Passwort und Fehlversuche (über /check)
  {
    const w = welt(), t0 = uhr, reste = [];
    eq("richtiges Passwort", await sd(ruf(w, "/check")), [200, { ok: true }]);
    for (let i = 0; i < 5; i++) { uhr += 1000; reste.push((await raten(w, "198.51.100.1", 1)).d); }
    eq("falsches Passwort: verbleibende Versuche", reste, [4, 3, 2, 1, 0].map(rest => ({ error: "Passwort falsch", rest })));
    uhr += 1000;
    eq("6. Versuch: gesperrt bis 15 min nach dem ersten", await sd(raten(w, "198.51.100.1", 1)), [429, { error: "gesperrt", bis: t0 + 1000 + 15 * MIN }]);
    eq("gesperrt: auch das richtige Passwort hilft nicht", (await ruf(w, "/check", { ip: "198.51.100.1" })).status, 429);
    eq("gesperrt: auch keine Fahrzeit (und keine Anfrage an TomTom)", [(await ruf(w, an(uhr + STD), { ip: "198.51.100.1" })).status, w.anfragen.length], [429, 0]);
    eq("anderer Anschluss ist nicht betroffen", (await ruf(w, "/check", { ip: "198.51.100.2" })).status, 200);
    uhr = t0 + 1000 + 15 * MIN - 1;
    eq("kurz vor Ablauf noch gesperrt", (await ruf(w, "/check", { ip: "198.51.100.1" })).status, 429);
    uhr += 2;
    eq("nach 15 min wieder frei", (await ruf(w, "/check", { ip: "198.51.100.1" })).status, 200);
    eq("… mit neuem Zähler", (await raten(w, "198.51.100.1", 1)).d.rest, 4);
    // dasselbe falsche Passwort noch einmal ist kein neuer Rateversuch; ein Treffer löscht die Fehlversuche nicht
    const gleich = [];
    for (let i = 0; i < 3; i++) gleich.push((await ruf(w, "/check", { pass: "raten-gleich", ip: "198.51.100.3" })).d.rest);
    eq("dasselbe falsche Passwort zählt nur einmal", gleich, [4, 4, 4]);
    await raten(w, "198.51.100.3", 2);
    eq("Treffer dazwischen", (await ruf(w, "/check", { ip: "198.51.100.3" })).status, 200);
    eq("… löscht die Fehlversuche des Anschlusses nicht", (await raten(w, "198.51.100.3", 1)).d.rest, 1);
    // IPv6: ein /64 ist ein Anschluss; ohne Angabe des Anschlusses zählen alle zusammen
    await raten(w, "2001:db8:1:2::1", 3);
    eq("IPv6: ein /64 zählt als ein Anschluss", (await raten(w, "2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd", 1)).d.rest, 1);
    eq("IPv6: anderes /64 zählt für sich", (await raten(w, "2001:db8:1:3::1", 1)).d.rest, 4);
    eq("ohne Angabe des Anschlusses: ein gemeinsamer Zähler", [(await raten(w, "", 5)).d.rest, (await ruf(w, "/check", { ip: "" })).status], [0, 429]);
    // gleichzeitige Anfragen unterlaufen die Zählung nicht
    const viele = await Promise.all(Array.from({ length: 10 }, (_, i) => ruf(w, "/check", { pass: "raten-zugleich-" + i, ip: "198.51.100.4" })));
    eq("zehn gleichzeitige Rateversuche: fünf gezählt, fünf gesperrt", [viele.map(r => r.status).sort().join(), viele.filter(r => r.status === 401).map(r => r.d.rest).sort().join()], ["401,401,401,401,401,429,429,429,429,429", "0,1,2,3,4"]);
    const selbe = await Promise.all(Array.from({ length: 6 }, () => ruf(w, "/check", { pass: "raten-altes-passwort", ip: "198.51.100.5" })));
    eq("gleichzeitig dasselbe falsche Passwort: ein Versuch", selbe.map(r => r.d.rest), Array(6).fill(4));
    eq("im Speicher: weder Passwort noch Adresse im Klartext", /passwort-1|raten-|198\.51\.100\.|203\.0\.113\.|2001:/i.test(JSON.stringify([...w.s.m])), false);
    // kein Passwort hinterlegt: nichts wird angenommen
    const o = welt({ ohne: ["WEG_PASS"] });
    eq("ohne hinterlegtes Passwort gilt keines", [(await ruf(o, "/check", { pass: "undefined" })).status, (await ruf(o, "/check", { pass: "null" })).status, (await ruf(o, an(uhr + STD), { pass: PASS })).status, o.anfragen.length], [401, 401, 401, 0]);
  }
  {
    // allgemeine Sperre: 30 Fehlversuche in einer Stunde von überall → 1 h Sperre für Unbekannte; Zuhause und bekannte Geräte bleiben frei
    const w = welt(), GER = "0123456789abcdef0123456789abcdef", GER2 = "fedcba9876543210fedcba9876543210";
    await ruf(w, "/check");
    await ruf(w, "/check", { ip: "198.51.100.60", ger: GER });
    await ruf(w, "/check", { ip: "198.51.100.61", ger: "KEIN-GERAET" });   // ungültige Gerätekennung wird nicht gemerkt
    for (let i = 0; i < 29; i++) await raten(w, "198.51.100." + (10 + (i / 5 | 0)), 1);
    eq("29 Fehlversuche: Unbekannte dürfen noch", (await ruf(w, "/check", { ip: "198.51.100.70" })).status, 200);
    uhr += 1000; await raten(w, "198.51.100.15", 1);
    eq("30 Fehlversuche in einer Stunde: Sperre für Unbekannte (1 h)", await sd(ruf(w, "/check", { ip: "198.51.100.71" })), [429, { error: "gesperrt", bis: uhr + STD }]);
    eq("… das Zuhause bleibt frei", (await ruf(w, "/check")).status, 200);
    eq("… ein bekanntes Gerät auch an neuer Adresse", (await ruf(w, "/check", { ip: "198.51.100.72", ger: GER })).status, 200);
    eq("… ein unbekanntes Gerät nicht", (await ruf(w, "/check", { ip: "198.51.100.73", ger: GER2 })).status, 429);
    eq("… eine ungültige Gerätekennung zählt nicht", (await ruf(w, "/check", { ip: "198.51.100.74", ger: "KEIN-GERAET" })).status, 429);
    uhr += STD + 1;
    eq("nach 1 h wieder frei", (await ruf(w, "/check", { ip: "198.51.100.71" })).status, 200);
  }
  {
    // Tagesgrenze: 100 Fehlversuche in 24 h (nie 30 in einer Stunde) → Sperre für Unbekannte bis zum Ende dieser 24 h
    const w = welt(), t0 = uhr; let k = 0;
    const runde = async n => { for (let i = 0; i < n; i++, k++) await raten(w, "198.51.100." + (10 + (k / 5 | 0)), 1); };
    await runde(29); uhr += 61 * MIN; await runde(29); uhr += 61 * MIN; await runde(29); uhr += 61 * MIN; await runde(12);
    eq("99 Fehlversuche am Tag: Unbekannte dürfen noch", (await ruf(w, "/check", { ip: "198.51.100.90" })).status, 200);
    await runde(1);
    eq("100 Fehlversuche am Tag: Sperre bis zum Ende der 24 h", await sd(ruf(w, "/check", { ip: "198.51.100.91" })), [429, { error: "gesperrt", bis: t0 + TAG }]);
    uhr = t0 + TAG + 1;
    eq("danach wieder frei", (await ruf(w, "/check", { ip: "198.51.100.91" })).status, 200);
  }
  {
    // Freigestellte (Zuhause) haben eine eigene Tagesgrenze: 20 verschiedene Fehlversuche; ein Gast sperrt bekannte Geräte nicht aus
    const w = welt(), GER = "0123456789abcdef0123456789abcdef";
    await ruf(w, "/check"); await ruf(w, "/check", { ger: GER });
    uhr += 1000; const t1 = uhr;
    for (let i = 0; i < 4; i++) { await raten(w, HEIM, 5); uhr += 16 * MIN; }
    eq("Zuhause: nach 20 verschiedenen Fehlversuchen am Tag gesperrt", await sd(ruf(w, "/check")), [429, { error: "gesperrt", bis: t1 + TAG }]);
    eq("… das bekannte Gerät der Bewohner bleibt frei", (await ruf(w, "/check", { ger: GER })).status, 200);
    uhr = t1 + TAG + 1;
    eq("… nach 24 h auch die Adresse wieder", (await ruf(w, "/check")).status, 200);
  }
  {
    // Passwortwechsel (neues Secret, Speicher bleibt): das Zuhause darf das neue Passwort trotz allgemeiner Sperre versuchen – 7 Tage lang
    const alt = welt(), GER = "0123456789abcdef0123456789abcdef";
    await ruf(alt, "/check"); await ruf(alt, "/check", { ip: "198.51.100.60", ger: GER });
    uhr += 6 * TAG;
    const w = welt({ pass: "passwort-2", ablage: alt.s });
    eq("nach dem Wechsel gilt das alte Passwort nicht mehr", (await ruf(w, "/check", { pass: PASS, ip: "198.51.100.61" })).status, 401);
    for (let i = 0; i < 6; i++) await raten(w, "198.51.100." + (10 + i), 5);
    eq("Passwortwechsel: das Zuhause darf trotz Sperre", (await ruf(w, "/check")).status, 200);
    eq("… Unbekannte nicht", (await ruf(w, "/check", { ip: "198.51.100.62" })).status, 429);
    eq("… die Freistellung des Geräts ist mit dem alten Passwort verfallen", (await ruf(w, "/check", { ip: "198.51.100.63", ger: GER })).status, 429);
    const alt2 = welt(); await ruf(alt2, "/check");
    uhr += 7 * TAG + MIN;
    const w2 = welt({ pass: "passwort-2", ablage: alt2.s });
    for (let i = 0; i < 6; i++) await raten(w2, "198.51.100." + (10 + i), 5);
    eq("… und gilt nur 7 Tage nach dem letzten richtigen Zugang", (await ruf(w2, "/check")).status, 429);
  }
  {
    // Bestand einer früheren Fassung (Adressen im Klartext) wird beim ersten Laden umgeschlüsselt – Sperre und Freistellung bleiben
    const w = welt(), marke = "pw:" + createHash("sha256").update(PASS).digest("hex").slice(0, 8);
    w.s.m.set("rl", { ip: { "198.51.100.80": { n: 5, t: uhr - MIN } }, ok: { [marke + "|" + HEIM]: uhr - STD, "198.51.100.81": uhr - STD }, alle: { n: 30, t: uhr - MIN }, sperre: uhr + 30 * MIN });
    eq("Altbestand: gesperrter Anschluss bleibt gesperrt", await sd(ruf(w, "/check", { ip: "198.51.100.80" })), [429, { error: "gesperrt", bis: uhr + 14 * MIN }]);
    eq("Altbestand: das Zuhause bleibt trotz allgemeiner Sperre frei", (await ruf(w, "/check")).status, 200);
    eq("Altbestand: Eintrag ohne Ablage fällt weg", (await ruf(w, "/check", { ip: "198.51.100.81" })).status, 429);
    eq("Altbestand: danach keine Adresse mehr im Speicher", /198\.51\.100\.|203\.0\.113\./.test(JSON.stringify([...w.s.m])), false);
    // die Liste der bekannten Adressen wächst nicht unbegrenzt
    const v = welt();
    for (let i = 0; i < 405; i++) { uhr += 1; await ruf(v, "/check", { ip: `10.1.${i >> 8}.${i & 255}` }); }
    eq("höchstens 400 bekannte Adressen im Speicher", Object.keys(v.s.m.get("rl").ok).length, 400);
  }

  // ---------- Fahrzeit: Voraussetzungen, Ankunftszeit, Zeitfenster
  uhr = EchtDate.parse("2026-12-09T06:00:00Z");
  {
    const w = welt(), ohneAnfrage = [];
    for (const k of ["TOMTOM_KEY", "WEG_START", "WEG_ZIEL"]) {
      const o = welt({ ohne: [k] });
      await wirft("ohne " + k + " → 501", () => ruf(o, an(uhr + 2 * STD)), 501, "Arbeitsweg nicht eingerichtet"); ohneAnfrage.push(o.anfragen.length);
    }
    for (const frage of ["", "?ankunft=", "?ankunft=morgen%20fr%C3%BCh", "?ankunft=2026-13-45T99:00:00Z", "?ziel=" + encodeURIComponent(iso(uhr + STD))])
      await wirft("Ankunftszeit fehlt oder ist unlesbar: " + frage + " → 400", () => ruf(w, "/verkehr" + frage), 400, "Ankunftszeit fehlt");
    for (const t of [uhr - 5 * MIN - 1000, uhr - TAG, uhr + 45 * TAG + 1000, uhr + 400 * TAG])
      await wirft("Ankunft außerhalb des Fensters: " + iso(t) + " → 400", () => ruf(w, an(t)), 400, "Ankunftszeit außerhalb 0–45 Tage");
    await wirft("Fahrzeit mit falschem Passwort → 401", () => ruf(w, an(uhr + 2 * STD), { pass: "raten-weg", ip: "198.51.100.1" }), 401, "Passwort falsch");
    eq("bis hierher keine Anfrage an TomTom", [w.anfragen.length, ...ohneAnfrage], [0, 0, 0, 0]);
  }

  // ---------- Fahrzeit: Anfrage an TomTom, Antwort, Zwischenspeicher
  {
    const w = welt(), t0 = uhr, ank = t0 + 2 * STD + 30123;   // Ankunft 08:00:30,123 Uhr (UTC)
    let n = w.seit(), r = await ruf(w, an(ank));
    eq("Fahrzeit mit Prognose: nur Minuten, Stau, Abfahrt und Stand", [r.status, r.d], [200, { minuten: 30, stau: 4, los: "2026-12-09T08:30:10+01:00", stand: iso(t0) }]);
    // beide Adressen werden gleichzeitig aufgelöst – ihre Reihenfolge ist zufällig, die Strecke kommt danach
    const erste = n();
    eq("erste Abfrage: beide Adressen auflösen, dann die Strecke", [erste.slice(0, 2).sort(), erste.slice(2)], [["Ort " + START, "Ort " + ZIEL].sort(), [STRECKE]]);
    const [o1, o2, rt] = w.anfragen.slice(-3);
    eq("Adress-Anfragen: Angaben", [o1, o2].map(a => [a.m, Object.fromEntries(a.frage)]), Array(2).fill(["GET", { key: KEY, limit: "1", countrySet: "DE", language: "de-DE" }]));
    eq("Strecken-Anfrage: Angaben (Ankunft ohne Millisekunden)", [rt.m, Object.fromEntries(rt.frage)],
      ["GET", { key: KEY, traffic: "true", travelMode: "car", routeType: "fastest", computeTravelTimeFor: "all", arriveAt: "2026-12-09T08:00:30Z" }]);
    uhr += 5 * MIN; n = w.seit();
    eq("gleiche Ankunftsminute bis 5 min später: aus dem Zwischenspeicher, gleicher Stand",
      [(await ruf(w, an(ank))).d, (await ruf(w, an(ank - 30000))).d.stand, (await ruf(w, an("2026-12-09T09:00:59+01:00"))).d.stand, n()], [r.d, iso(t0), iso(t0), []]);
    uhr += 1; n = w.seit(); r = await ruf(w, an(ank));
    eq("nach 5 min neu: nur die Strecke (Adressen bleiben gemerkt)", [n(), r.d.stand], [[STRECKE], iso(uhr)]);
    n = w.seit(); await ruf(w, an(ank + MIN));
    eq("andere Ankunftsminute: eigene Abfrage", n(), [STRECKE]);
    uhr += 6 * MIN; await ruf(w, an(ank + 2 * MIN));
    eq("Abgelaufenes verschwindet aus dem Zwischenspeicher", Object.keys(w.s.m.get("vk")).length, 1);
    // kurz vor der Ankunft rechnet TomTom „ab jetzt“; die Abfahrt ergibt sich aus Ankunft − Fahrzeit
    const bald = uhr + 20 * MIN; r = await ruf(w, an(bald));
    eq("Ankunft in höchstens 20 min: Lage ab jetzt", [w.anfragen.at(-1).frage.get("departAt"), w.anfragen.at(-1).frage.has("arriveAt"), r.d], ["now", false, { minuten: 30, stau: 4, los: iso(bald - 1790e3), stand: iso(uhr) }]);
    await ruf(w, an(uhr + 21 * MIN));
    eq("Ankunft in 21 min: mit Prognose", [w.anfragen.at(-1).frage.has("departAt"), w.anfragen.at(-1).frage.get("arriveAt")], [false, iso(uhr + 21 * MIN).replace(/\.\d+Z$/, "Z")]);
    const eben = uhr - 5 * MIN; r = await ruf(w, an(eben));
    eq("Ankunft bis 5 min vorbei: noch beantwortet (ab jetzt)", [r.status, r.d.los, w.anfragen.at(-1).frage.get("departAt")], [200, iso(eben - 1790e3), "now"]);
    eq("Ankunft in genau 45 Tagen: noch beantwortet", (await ruf(w, an(uhr + 45 * TAG))).status, 200);
    delete w.route.departureTime; delete w.route.trafficDelayInSeconds; w.route.travelTimeInSeconds = 89;
    eq("ohne Abfahrtszeit und Stau von TomTom: los leer, Stau 0, Minuten gerundet", (await ruf(w, an(uhr + 3 * STD))).d, { minuten: 1, stau: 0, los: null, stand: iso(uhr) });
    // Adressen: nur ein Fingerabdruck im Speicher; aufgelöst wird einmal, erneut nur nach einer Änderung
    w.neustart(); n = w.seit(); await ruf(w, an(uhr + 4 * STD));
    eq("nach einer Ruhepause des Dienstes: Adressen bleiben gemerkt", n(), [STRECKE]);
    const u = welt({ ablage: w.s, ziel: ZIEL2 }); n = u.seit(); await ruf(u, an(uhr + 5 * STD));
    eq("neue Zieladresse hinterlegt: nur sie wird neu aufgelöst", n(), ["Ort " + ZIEL2, "Route 48.00123,11.00234:48.70567,11.70678"]);
    eq("im Speicher: keine Adresse im Klartext, kein Schlüssel", [START, ZIEL, ZIEL2, "Musterstadt", KEY, PASS].filter(x => JSON.stringify([...w.s.m]).includes(x)), []);
  }
  // gleichzeitige Anfragen (mehrere Geräte im selben Takt): je Ankunft ein gemeinsamer Abruf, der Zwischenspeicher behält alle
  {
    const w = welt(), ank = uhr + 3 * STD, tt = w.tomtom;
    w.tomtom = async a => { if (/calculateRoute/.test(a.pfad)) await new Promise(r => setTimeout(r, 30)); return tt(a); };
    await ruf(w, an(ank + 5 * STD));   // Adressen gemerkt (eine Ankunft im Zwischenspeicher)
    let n = w.seit();
    const [r1, r2] = await Promise.all([ruf(w, an(ank)), ruf(w, an(ank))]);
    eq("gleichzeitig dieselbe Ankunft: ein Abruf bei TomTom, beide Antworten gleich", [n().filter(x => x.startsWith("Route")).length, r1.status, JSON.stringify(r1.d) === JSON.stringify(r2.d)], [1, 200, true]);
    n = w.seit();
    await Promise.all([ruf(w, an(ank + MIN)), ruf(w, an(ank + 2 * MIN))]);
    eq("gleichzeitig zwei Ankünfte: zwei Abrufe, danach beide im Zwischenspeicher", [n().length, Object.keys(w.s.m.get("vk")).length], [2, 4]);
  }

  // ---------- Fahrzeit: Fehler von TomTom
  {
    let k = 0;
    const frisch = () => an(uhr + 2 * STD + k++ * MIN), ort = was => a => (a.pfad.startsWith("/search/") ? was(a) : null), route = was => a => (a.pfad.startsWith("/routing/") ? was(a) : null);
    for (const [was, stoer, fehler] of [
      ["Adresse: Fehler von TomTom", ort(a => antwort(500, { errorText: "Fehler bei " + a.url })), "Adresse nicht auflösbar"],
      ["Adresse: Schlüssel abgelehnt", ort(() => antwort(403, { detailedError: { code: "Forbidden" } })), "Adresse nicht auflösbar"],
      ["Startadresse unbekannt", ort(a => (a.pfad.includes(encodeURIComponent(START)) ? antwort(200, { results: [] }) : null)), "Startadresse nicht gefunden"],
      ["Zieladresse unbekannt", ort(a => (a.pfad.includes(encodeURIComponent(ZIEL)) ? antwort(200, { results: [{ type: "Geography" }] }) : null)), "Zieladresse nicht gefunden"],
    ]) { const o = welt(); o.stoer = stoer; await wirft(was + " → 502", () => ruf(o, frisch()), 502, fehler); }
    const w = welt();
    w.stoer = route(() => antwort(429, { detailedError: { code: "TooManyRequests" } }));
    eq("Kontingent bei TomTom aufgebraucht: 429 mit Hinweis, ohne Sperrzeit", await sd(ruf(w, frisch())), [429, { error: "Verkehrsabfragen für heute aufgebraucht" }]);
    for (const [was, stoer, fehler] of [
      ["Strecke: Fehler 500", route(() => antwort(500, {})), "Verkehrsabfrage fehlgeschlagen (500)"],
      ["Strecke: Fehler 400 (Begründung nennt die Koordinaten)", route(a => antwort(400, { detailedError: { message: "ungültig: " + a.pfad } })), "Verkehrsabfrage fehlgeschlagen (400)"],
      ["Strecke: Schlüssel abgelehnt", route(() => antwort(403, {})), "Verkehrsabfrage fehlgeschlagen (403)"],
      ["Antwort ohne Route", route(() => antwort(200, { routes: [] })), "Verkehrsdienst lieferte keine Route"],
      ["Route mit 0 Sekunden", route(() => antwort(200, { routes: [{ summary: { travelTimeInSeconds: 0 } }] })), "Verkehrsdienst lieferte keine Route"],
      ["unlesbare Antwort", route(() => antwort(200, "<html>Wartung</html>")), "Verkehrsdienst gerade nicht erreichbar"],
      ["TomTom nicht erreichbar (rohe Meldung nennt die Adresse der Anfrage)", a => { throw new TypeError("fetch failed: " + a.url); }, "Verkehrsdienst gerade nicht erreichbar"],
      ["Zeitlimit überschritten", () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); }, "Verkehrsdienst gerade nicht erreichbar"],
    ]) { w.stoer = stoer; await wirft(was + " → 502", () => ruf(w, frisch()), 502, fehler); }
    // Fehler werden nicht gemerkt: dieselbe Ankunft fragt beim nächsten Mal wieder
    const selbe = frisch(); w.stoer = route(() => antwort(200, { routes: [] })); await ruf(w, selbe); w.stoer = null;
    const n = w.seit(), r = await ruf(w, selbe);
    eq("Fehler werden nicht gemerkt", [r.status, r.d.minuten, n()], [200, 30, [STRECKE]]);
  }

  // ---------- Schluss: Schlüssel, Adressen und Koordinaten gehen nur an TomTom; nichts Geheimes in Antworten und Meldungen
  const GEHEIMES = [PASS, "passwort-2", "raten-", KEY, START, ZIEL, ZIEL2, encodeURIComponent(START), "Musterstadt", "Beispielhausen", "Probedorf", ...Object.values(ORTE).flatMap(p => [String(p.lat), String(p.lon)])];
  eq("keine Antwort enthält Passwort, Schlüssel, Adresse, Koordinaten oder Streckenlänge", [...new Set(antworten.filter(a => GEHEIMES.some(g => a.text.includes(g))).map(a => a.pfad))], []);
  eq("jede Antwort mit Fahrzeit hat genau vier Felder", [...new Set(antworten.filter(a => a.text.includes('"minuten"')).map(a => Object.keys(JSON.parse(a.text.split("\n")[0])).join()))], ["minuten,stau,los,stand"]);
  eq("TomTom bekommt das Passwort der Seite nicht; jede Anfrage ist ein GET mit Zeitlimit", [alleAnfragen.length > 30, alleAnfragen.every(a => a.m === "GET" && a.frist && !a.koerper && !Object.keys(a.kopf).length && !a.url.includes("passwort"))], [true, true]);
  eq("der Dienst meldet nichts Geheimes ins Protokoll", protokoll.filter(z => [...GEHEIMES, HEIM, "198.51.100."].some(g => z.includes(g))), []);
  eq("keine Anfrage an fremde Adressen (Schlüssel und Adressen gehen nur an api.tomtom.com)", unerwartet, []);
} catch (e) {
  fehl++; melde("FEHLER Prüflauf abgebrochen:", e?.stack || e);
} finally {
  globalThis.Date = EchtDate; globalThis.fetch = echtFetch; Object.assign(console, echtKonsole);
}

console.log(`${ok} Prüfungen in Ordnung, ${fehl} fehlgeschlagen`);
process.exit(fehl ? 1 : 0);
