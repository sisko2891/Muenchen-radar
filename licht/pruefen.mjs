// Prüfung des Licht-Dienstes ohne Netz: Hue ist nachgestellt, alle Daten erfunden.  Aufruf:  node licht/pruefen.mjs
// Geprüft wird durch den Eingang des Dienstes (dienst.fetch) samt Speicher-Dienst LichtState: Speicher als Map, Uhr gestellt
// (auch new Date()), Meldungen des Dienstes abgefangen. Jede Anfrage, die nicht an das nachgestellte Hue geht, zählt als Fehler.
import dienst, { LichtState } from "./index.js";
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

const ADRESSE = "https://licht.example", HUE = "https://api.meethue.com", PASS = "passwort-1", HEIM = "203.0.113.7";
const KENNUNG = "hue-kennung-erfunden", GEHEIM = "hue-geheimnis-erfunden", WLAN_PASS = "wlan-erfunden-1";
const FORM = { "Content-Type": "application/x-www-form-urlencoded" };
const MIN = 60e3, STD = 3600e3, TAG = 24 * STD;
const kn = (art, n) => `${art.repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`;   // erfundene Hue-Kennungen
const RAUM = n => kn("a", n), ZONE = n => kn("b", n), GRUPPE = n => kn("c", n), SZENE = n => kn("d", n);

// ---------- Uhr, Speicher, Protokoll
const EchtDate = Date, echtFetch = globalThis.fetch, echtKonsole = {};
let uhr = EchtDate.parse("2026-12-08T09:00:00Z");
class Uhr extends EchtDate { constructor(...a) { if (a.length) super(...a); else super(uhr); } static now() { return uhr; } }
const iso = t => (Number.isFinite(t) ? new EchtDate(t).toISOString() : String(t));
const protokoll = [], unerwartet = [], antworten = [], alleAnfragen = [];
// Speicher des Speicher-Dienstes: genau die benutzten Aufrufe (get, put einzeln und als Objekt, delete, Wecker)
function speicher() {
  const m = new Map(), k = v => (v === undefined ? v : structuredClone(v));
  const s = { m, wecker: null,
    get: async x => k(m.get(x)),
    put: async (x, v) => { if (typeof x === "string") m.set(x, k(v)); else for (const [a, b] of Object.entries(x)) m.set(a, k(b)); },
    delete: async x => m.delete(x),
    getAlarm: async () => s.wecker, setAlarm: async t => { s.wecker = +t; }, deleteAlarm: async () => { s.wecker = null; } };
  return s;
}

// ---------- nachgestelltes Hue (Anmeldung, Bridge, Räume, Zonen, Szenen, Lichtgruppen) und der Dienst im Prozess
let W = null;   // die Welt, deren Dienst gerade läuft
const antwort = (status, body) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function welt({ pass = PASS, ohne = [], ablage = speicher() } = {}) {
  const gl = rid => [{ rid, rtype: "grouped_light" }];
  const w = {
    pass, s: ablage, anfragen: [], stoer: null, geweckt: 0, namen: [],
    tokenNr: 0, gueltig: new Set(), auffrischen: null, knopf: true, knopfText: "link button not pressed", gedrueckt: false, appkey: "appkey-erfunden-1",
    raeume: [
      { id: RAUM(1), metadata: { name: "Wohnzimmer" }, services: [{ rid: kn("e", 1), rtype: "light" }, ...gl(GRUPPE(1))] },
      { id: RAUM(2), metadata: { name: "Küche" }, services: gl(GRUPPE(2)) },
      { id: RAUM(3), metadata: { name: "Übungsraum" }, services: gl(GRUPPE(3)) },
      { id: RAUM(4), metadata: { name: "Abstellkammer" }, services: [] },   // ohne Lichtgruppe: erscheint nicht
    ],
    zonen: [{ id: ZONE(1), metadata: { name: "Erdgeschoss" }, services: gl(GRUPPE(4)) }, { id: ZONE(2), services: gl(GRUPPE(5)) }],   // die zweite ohne Namen und ohne Gruppe bei Hue
    szenen: [
      { id: SZENE(1), metadata: { name: "Zum Lesen" }, group: { rid: RAUM(1), rtype: "room" } },
      { id: SZENE(2), metadata: { name: "Abend" }, group: { rid: RAUM(1), rtype: "room" } },
      { id: SZENE(3), metadata: { name: "Übergang" }, group: { rid: RAUM(1), rtype: "room" } },
      { id: SZENE(4), metadata: { name: "Kochen" }, group: { rid: RAUM(2), rtype: "room" } },
      { id: SZENE(5), group: { rid: ZONE(1), rtype: "zone" } },
    ],
    gruppen: [
      { id: GRUPPE(0), on: { on: true }, dimming: { brightness: 50 }, owner: { rid: kn("f", 1), rtype: "bridge_home" } },
      { id: GRUPPE(1), on: { on: true }, dimming: { brightness: 62.4 }, owner: { rid: RAUM(1), rtype: "room" } },
      { id: GRUPPE(2), on: { on: false }, dimming: { brightness: 0 }, owner: { rid: RAUM(2), rtype: "room" } },
      { id: GRUPPE(3), on: { on: true }, owner: { rid: RAUM(3), rtype: "room" } },   // nur schaltbar, ohne Helligkeit
      { id: GRUPPE(4), on: { on: true }, dimming: { brightness: 99.5 }, owner: { rid: ZONE(1), rtype: "zone" } },
    ],
  };
  w.hue = async a => {
    const st = w.stoer && await w.stoer(a);
    if (st) return st;
    if (a.pfad === "/v2/oauth2/token" && a.m === "POST") {
      if (a.kopf.Authorization !== "Basic " + btoa(KENNUNG + ":" + GEHEIM)) return antwort(401, { error: "invalid_client" });
      const p = new URLSearchParams(a.koerper), art = p.get("grant_type");
      if (!(art === "authorization_code" ? p.get("code") === "code-1" : art === "refresh_token" && p.get("refresh_token") === w.auffrischen)) return antwort(400, { error: "invalid_grant" });
      w.tokenNr++; w.gueltig = new Set(["zt-erfunden-" + w.tokenNr]); w.auffrischen = "rt-erfunden-" + w.tokenNr;
      return antwort(200, { access_token: "zt-erfunden-" + w.tokenNr, refresh_token: w.auffrischen, expires_in: 604800, token_type: "bearer" });
    }
    if (!w.gueltig.has(String(a.kopf.Authorization).replace(/^Bearer /, ""))) return antwort(401, { fault: { faultstring: "Invalid Access Token" } });
    if (a.pfad === "/route/api/0/config" && a.m === "PUT") { w.gedrueckt = JSON.parse(a.koerper).linkbutton === true; return antwort(200, [{ success: { "/config/linkbutton": true } }]); }
    if (a.pfad === "/route/api" && a.m === "POST") return antwort(200, w.gedrueckt && w.knopf ? [{ success: { username: w.appkey } }] : [{ error: { type: 101, description: w.knopfText } }]);
    const x = a.pfad.match(/^\/route\/clip\/v2\/resource\/(room|zone|scene|grouped_light)(?:\/([^/]+))?$/);
    if (!x) return antwort(404, { errors: [{ description: "Not Found" }] });
    if (a.kopf["hue-application-key"] !== w.appkey) return antwort(403, { errors: [{ description: "forbidden" }] });
    const liste = { room: w.raeume, zone: w.zonen, scene: w.szenen, grouped_light: w.gruppen }[x[1]];
    if (a.m === "GET" && !x[2]) return antwort(200, { errors: [], data: liste });
    const ding = liste.find(y => y.id === x[2]);
    if (a.m !== "PUT" || !ding) return antwort(404, { errors: [{ description: "Not Found" }] });
    const b = JSON.parse(a.koerper);
    if (x[1] === "grouped_light") {
      for (const g of ding.owner.rtype === "bridge_home" ? w.gruppen : [ding]) { if (b.on) g.on = { on: b.on.on }; if (b.dimming && g.dimming) g.dimming = { brightness: b.dimming.brightness }; }
    } else if (b.recall?.action === "active") {
      const g = w.gruppen.find(y => y.owner.rid === ding.group.rid); g.on = { on: true }; if (g.dimming) g.dimming = { brightness: 80 };
    }
    return antwort(200, { errors: [], data: [{ rid: ding.id, rtype: x[1] }] });
  };
  w.env = { LICHT_PASS: pass, HUE_CLIENT_ID: KENNUNG, HUE_CLIENT_SECRET: GEHEIM, WLAN_NAME: "Gastnetz Beispiel", WLAN_PASS };
  for (const k of ohne) delete w.env[k];
  // Speicher-Dienst im Prozess: ein Exemplar; neustart() verwirft es (der Speicher bleibt) – wie nach einer Ruhepause bei Cloudflare
  let objekt = null;
  w.objekt = () => (objekt ??= new LichtState({ storage: w.s }, w.env));
  w.neustart = () => { objekt = null; };
  w.env.LICHT = { idFromName: name => ({ name }), get: id => ({ fetch: async (ein, init) => { W = w; w.geweckt++; w.namen.push(id.name); return w.objekt().fetch(ein instanceof Request ? ein : new Request(ein, init)); } }) };
  w.seit = () => { const n = w.anfragen.length; return () => w.anfragen.slice(n).map(a => a.m + " " + a.pfad.replace("/route/clip/v2/resource", "") + (a.koerper ? " " + a.koerper : "")); };
  return w;
}
const CTX = { waitUntil() {}, passThroughOnException() {} };
// Anfrage der Seite an den Dienst; die Antwort wird für die Schlussprüfung (nichts Geheimes) aufgehoben
async function ruf(w, pfad, { m, koerper, roh, pass = w.pass, ip = HEIM, ger, herkunft, kopf = {} } = {}) {
  const k = { ...(pass ? { "X-Castle-Pass": pass } : {}), ...(ip ? { "CF-Connecting-IP": ip } : {}), ...(ger ? { "X-Castle-Geraet": ger } : {}),
    ...(herkunft ? { Origin: herkunft } : {}), ...(koerper !== undefined ? { "Content-Type": "application/json" } : {}), ...kopf };
  const body = roh !== undefined ? roh : koerper !== undefined ? JSON.stringify(koerper) : undefined;
  W = w;
  const r = await dienst.fetch(new Request(ADRESSE + pfad, { method: m || (body !== undefined ? "POST" : "GET"), headers: k, body }), w.env, CTX);
  const text = await r.text(); let d = null; try { d = JSON.parse(text); } catch {}
  antworten.push({ pfad: pfad.split("?")[0], text: text + "\n" + [...r.headers].join("\n") });
  return { status: r.status, d, text, kopf: r.headers };
}
// Rücksprung von Hue im Browser: ohne Passwort und Herkunft
async function rueck(w, frage, m = "GET") {
  W = w;
  const r = await dienst.fetch(new Request(ADRESSE + "/callback" + frage, { method: m }), w.env, CTX), text = await r.text();
  antworten.push({ pfad: "/callback", text: text + "\n" + [...r.headers].join("\n") });
  return { status: r.status, text, kopf: r.headers, titel: text.match(/<title>(.*?)<\/title>/)?.[1], satz: text.match(/<p>(.*?)<\/p>/)?.[1] };
}
const stateAus = link => new URL(link).searchParams.get("state");
const anmelden = async w => rueck(w, "?state=" + stateAus((await ruf(w, "/login/start", { koerper: {} })).d.link) + "&code=code-1");
const verbunden = async o => { const w = welt(o); await anmelden(w); return w; };
const sd = async p => { const r = await p; return [r.status, r.d]; };
let ratNr = 0;   // n verschiedene falsche Passwörter von einem Anschluss; zurück kommt die letzte Antwort
const raten = async (w, ip, n, o = {}) => { let r; for (let i = 0; i < n; i++) r = await ruf(w, "/check", { pass: "raten-" + ++ratNr, ip, ...o }); return r; };
// Wecker des Speicher-Dienstes auslösen, wenn er fällig ist (wie die Laufzeit: beim Aufruf ist er schon gelöscht)
const wecken = async w => { if (w.s.wecker == null || w.s.wecker > uhr) return false; w.s.wecker = null; W = w; await w.objekt().alarm(); return true; };
const istToken = x => x.includes("/oauth2/token");
// erwarteter Stand der erfundenen Wohnung (Räume vor Zonen, je nach Namen; Szenen nach Namen)
const soll = (anders = {}) => ({ stand: iso(uhr), bereiche: [
  { id: GRUPPE(2), gruppe: RAUM(2), typ: "raum", name: "Küche", an: false, hell: 0, szenen: [{ id: SZENE(4), name: "Kochen" }] },
  { id: GRUPPE(3), gruppe: RAUM(3), typ: "raum", name: "Übungsraum", an: true, hell: null, szenen: [] },
  { id: GRUPPE(1), gruppe: RAUM(1), typ: "raum", name: "Wohnzimmer", an: true, hell: 62, szenen: [{ id: SZENE(2), name: "Abend" }, { id: SZENE(3), name: "Übergang" }, { id: SZENE(1), name: "Zum Lesen" }] },
  { id: GRUPPE(5), gruppe: ZONE(2), typ: "zone", name: "Bereich", an: false, hell: null, szenen: [] },
  { id: GRUPPE(4), gruppe: ZONE(1), typ: "zone", name: "Erdgeschoss", an: true, hell: 100, szenen: [{ id: SZENE(5), name: "Szene" }] },
].map(b => ({ ...b, ...anders[b.id] })) });

globalThis.Date = Uhr;
globalThis.fetch = async (u, o = {}) => {   // nur das nachgestellte Hue antwortet, nie das Netz
  const url = new URL(String(u)), a = { m: o.method || "GET", pfad: url.pathname + url.search, kopf: { ...o.headers }, koerper: o.body == null ? "" : String(o.body), frist: o.signal instanceof AbortSignal };
  if (!W || url.origin !== HUE) { unerwartet.push(a.m + " " + url.origin + url.pathname); throw new Error("unerwartete Adresse"); }
  W.anfragen.push(a); alleAnfragen.push(a);
  return W.hue(a);
};
for (const k of ["log", "info", "warn", "error", "debug"]) { echtKonsole[k] = console[k]; console[k] = (...a) => { protokoll.push(a.map(String).join(" ")); }; }

try {
  // ---------- Eingang: Herkunft (CORS), OPTIONS, ohne Passwort
  let SEITE;
  {
    const w = welt(), kopf = r => ["Access-Control-Allow-Origin", "Access-Control-Allow-Methods", "Access-Control-Allow-Headers", "Access-Control-Max-Age", "Vary"].map(k => r.kopf.get(k));
    let r = await ruf(w, "/status", { m: "OPTIONS", pass: "" });
    SEITE = r.kopf.get("Access-Control-Allow-Origin");   // die eine erlaubte Herkunft steht im Dienst
    eq("erlaubte Herkunft: genau eine https-Adresse bei GitHub Pages", /^https:\/\/[a-z0-9-]+\.github\.io$/.test(SEITE), true);
    r = await ruf(w, "/status", { m: "OPTIONS", pass: "", herkunft: SEITE });
    eq("OPTIONS: 204 ohne Inhalt", [r.status, r.text], [204, ""]);
    eq("OPTIONS: Kopfzeilen", kopf(r), [SEITE, "GET, POST, OPTIONS", "Content-Type, X-Castle-Pass, X-Castle-Geraet", "600", "Origin"]);
    r = await ruf(w, "/status", { pass: "", herkunft: SEITE });
    eq("ohne Passwort → 401", [r.status, r.d], [401, { error: "Passwort fehlt" }]);
    eq("Antwort: Kopfzeilen", [r.kopf.get("Content-Type"), r.kopf.get("Cache-Control"), r.kopf.get("X-Content-Type-Options"), ...kopf(r)],
      ["application/json", "no-store", "nosniff", SEITE, "GET, POST, OPTIONS", "Content-Type, X-Castle-Pass, X-Castle-Geraet", "600", "Origin"]);
    eq("unbekannter Weg ohne Passwort → 401", (await ruf(w, "/gibtsnicht", { pass: "" })).status, 401);
    eq("OPTIONS und Anfragen ohne Passwort wecken den Speicher-Dienst nicht", [w.geweckt, w.s.m.size], [0, 0]);
    const gesehen = [];
    for (const herkunft of ["https://boese.example", SEITE + ".boese.example", SEITE.replace("https:", "http:"), SEITE + ":8443", "null"])
      for (const o of [{ m: "OPTIONS", pass: "" }, {}]) gesehen.push((await ruf(w, "/check", { ...o, herkunft })).kopf.get("Access-Control-Allow-Origin"));
    eq("fremde Herkunft wird nie zurückgegeben (OPTIONS und Antworten)", gesehen.every(x => x === SEITE), true);
    for (const pfad of ["/", "/gibtsnicht", "/status/", "/Status", "/callback/", "/check/x"]) await wirft("unbekannter Weg " + pfad + " → 404", () => ruf(w, pfad), 404, "unbekannt");
    eq("Speicher-Dienst immer unter dem Namen „licht“ (daran hängen Saugroboter und Musik)", [...new Set(w.namen)], ["licht"]);
  }

  // ---------- Rücksprung von Hue am Eingang: ohne Passwort, aber nur mit gut geformter Kennung
  {
    const w = welt(), K = "01234567-89ab-4cde-8f01-23456789abcd", titel = [];   // gut geformt, aber zu keiner Anmeldung gehörig
    for (const [frage, m] of [["?state=" + K + "&code=code-1", "POST"], ["", "GET"], ["?state=abc&code=code-1", "GET"], ["?state=" + K.toUpperCase() + "&code=code-1", "GET"],
      ["?state=" + K + "0&code=code-1", "GET"], ["?state=" + K + "&code=" + "c".repeat(401), "GET"]]) titel.push((await rueck(w, frage, m)).titel);
    eq("Rücksprung: falsche Methode, fehlende oder ungültige Kennung, überlanger Code → abgewiesen", titel, Array(6).fill("Anmeldung abgelaufen"));
    eq("… ohne den Speicher-Dienst zu wecken", w.geweckt, 0);
    const r = await rueck(w, "?state=" + K + "&code=code-1");
    eq("Rücksprung ohne laufende Anmeldung", [r.status, r.titel, w.geweckt, w.anfragen.length], [200, "Anmeldung abgelaufen", 1, 0]);
    eq("Seite: Kopfzeilen", ["Content-Type", "Cache-Control", "X-Content-Type-Options", "Referrer-Policy", "Content-Security-Policy"].map(k => r.kopf.get(k)),
      ["text/html; charset=utf-8", "no-store", "nosniff", "no-referrer", "default-src 'none'; style-src 'unsafe-inline'"]);
    eq("Rücksprünge zählen nicht als Fehlversuch", (await raten(w, HEIM, 1)).d.rest, 4);
  }

  // ---------- Passwort und Fehlversuche (über /check – so fragen auch Saugroboter- und Musik-Dienst)
  {
    const w = welt(), t0 = uhr, reste = [];
    eq("richtiges Passwort", await sd(ruf(w, "/check")), [200, { ok: true }]);
    for (let i = 0; i < 5; i++) { uhr += 1000; reste.push((await raten(w, "198.51.100.1", 1)).d); }
    eq("falsches Passwort: verbleibende Versuche", reste, [4, 3, 2, 1, 0].map(rest => ({ error: "Passwort falsch", rest })));
    uhr += 1000;
    eq("6. Versuch: gesperrt bis 15 min nach dem ersten", await sd(raten(w, "198.51.100.1", 1)), [429, { error: "gesperrt", bis: t0 + 1000 + 15 * MIN }]);
    eq("gesperrt: auch das richtige Passwort hilft nicht", (await ruf(w, "/check", { ip: "198.51.100.1" })).status, 429);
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
    const o = welt({ ohne: ["LICHT_PASS"] });
    eq("ohne hinterlegtes Passwort gilt keines", [(await ruf(o, "/check", { pass: "undefined" })).status, (await ruf(o, "/check", { pass: "null" })).status, (await ruf(o, "/check", { pass: PASS })).status], [401, 401, 401]);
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
  {
    // Bindung der anderen Dienste: Sie rufen den Speicher-Dienst „licht“ direkt mit /check (Passwort, Gerät, Anschluss in Kopfzeilen)
    const w = welt(), t0 = uhr;
    const frage = async kopf => { const r = await w.env.LICHT.get(w.env.LICHT.idFromName("licht")).fetch("https://licht.intern/check", { headers: kopf }), text = await r.text();
      antworten.push({ pfad: "/check", text }); return [r.status, JSON.parse(text)]; };
    eq("Bindung: richtiges Passwort", await frage({ "X-Castle-Pass": PASS, "CF-Connecting-IP": HEIM }), [200, { ok: true }]);
    for (let i = 0; i < 8; i++) await frage({ "CF-Connecting-IP": "198.51.100.3" });
    eq("Bindung: ohne Passwort → 401, zählt nicht als Versuch", [await frage({ "CF-Connecting-IP": "198.51.100.3" }), await frage({ "X-Castle-Pass": "raten-b0", "CF-Connecting-IP": "198.51.100.3" })],
      [[401, { error: "Passwort fehlt" }], [401, { error: "Passwort falsch", rest: 4 }]]);
    for (let i = 1; i < 5; i++) await frage({ "X-Castle-Pass": "raten-b" + i, "CF-Connecting-IP": "198.51.100.3" });
    eq("Bindung: gesperrt mit Zeitpunkt", await frage({ "X-Castle-Pass": PASS, "CF-Connecting-IP": "198.51.100.3" }), [429, { error: "gesperrt", bis: t0 + 15 * MIN }]);
  }

  // ---------- Anmeldung bei Hue (OAuth)
  {
    const w = welt(), FREMD = "01234567-89ab-4cde-8f01-23456789abcd", start = async () => (await ruf(w, "/login/start", { koerper: {} })).d.link;
    await wirft("ohne Anmeldung: Stand → 409", () => ruf(w, "/status"), 409, "Hue nicht verbunden");
    await wirft("ohne Anmeldung: Schalten → 409", () => ruf(w, "/set", { koerper: { id: GRUPPE(1), an: true } }), 409, "Hue nicht verbunden");
    const o = welt({ ohne: ["HUE_CLIENT_SECRET"] }), o2 = welt({ ohne: ["HUE_CLIENT_ID"] });
    await wirft("Verbinden ohne Secret → 501", () => ruf(o, "/login/start", { koerper: {} }), 501, "Hue-Zugangsdaten fehlen (Secrets)");
    await wirft("Verbinden ohne Kennung → 501", () => ruf(o2, "/login/start", { koerper: {} }), 501, "Hue-Zugangsdaten fehlen (Secrets)");
    eq("… nichts vorgemerkt", [o.s.m.has("state"), o2.s.m.has("state")], [false, false]);
    await wirft("Verbinden mit falschem Passwort → 401", () => ruf(w, "/login/start", { koerper: {}, pass: "raten-anmeldung", ip: "198.51.100.1" }), 401, "Passwort falsch");
    const link = await start(), q = new URL(link).searchParams, st = q.get("state");
    eq("Link: Adresse und Angaben", [link.split("?")[0], q.get("client_id"), q.get("response_type"), /^[0-9a-f-]{36}$/.test(st), [...q.keys()].sort()],
      [HUE + "/v2/oauth2/authorize", KENNUNG, "code", true, ["client_id", "response_type", "state"]]);
    eq("Link: kein Geheimnis", link.includes(GEHEIM), false);
    eq("Rücksprung mit falscher Kennung", (await rueck(w, "?state=" + FREMD + "&code=code-1")).titel, "Anmeldung abgelaufen");
    eq("Rücksprung ohne Code", (await rueck(w, "?state=" + st)).titel, "Anmeldung abgebrochen");
    eq("Kennung gilt nur einmal", (await rueck(w, "?state=" + st + "&code=code-1")).titel, "Anmeldung abgelaufen");
    const st2 = stateAus(await start());
    uhr += 10 * MIN + 1;
    eq("Kennung nach 10 min ungültig", (await rueck(w, "?state=" + st2 + "&code=code-1")).titel, "Anmeldung abgelaufen");
    eq("bis hierher keine Anfrage an Hue, kein Zugang gespeichert", [w.anfragen.length, w.s.m.has("access"), w.s.m.has("appkey")], [0, false, false]);
    let r = await rueck(w, "?state=" + stateAus(await start()) + "&code=falsch");
    eq("falscher Code: Hue lehnt ab", [r.titel, r.satz, w.s.m.has("access"), w.s.m.has("refresh"), w.s.m.has("appkey")], ["Verbindung fehlgeschlagen", "Hue-Anmeldung abgelehnt (invalid_grant)", false, false, false]);
    w.stoer = () => { throw new Error("kein Netz"); };
    eq("Anmeldung ohne Netz", (await rueck(w, "?state=" + stateAus(await start()) + "&code=code-1")).titel, "Verbindung fehlgeschlagen");
    w.stoer = null; w.knopf = false; w.knopfText = '<b>Knopf</b> & "Taste" nicht gedrückt';
    r = await rueck(w, "?state=" + stateAus(await start()) + "&code=code-1");
    eq("Bridge erteilt keinen Zugang: Begründung von Hue, maskiert", [r.titel, r.satz, r.text.includes("<b>"), w.s.m.has("appkey")],
      ["Verbindung fehlgeschlagen", "&#60;b&#62;Knopf&#60;/b&#62; &#38; &#34;Taste&#34; nicht gedrückt", false, false]);
    w.knopf = true;
    const stA = stateAus(await start()), stB = stateAus(await start());
    eq("nur der letzte Link gilt", (await rueck(w, "?state=" + stA + "&code=code-1")).titel, "Anmeldung abgelaufen");
    uhr += 10 * MIN;
    const n = w.seit(), nr = w.tokenNr + 1;
    r = await rueck(w, "?state=" + stB + "&code=code-1");
    eq("Rücksprung gut (genau 10 min nach dem Link)", [r.status, r.titel], [200, "Hue verbunden ✓"]);
    eq("Anmeldung: Tausch, Knopfdruck, App-Schlüssel", n().map(x => x.replace(/"devicetype":"[^"]+"/, '"devicetype":"…"')),
      ["POST /v2/oauth2/token grant_type=authorization_code&code=code-1", 'PUT /route/api/0/config {"linkbutton":true}', 'POST /route/api {"devicetype":"…"}']);
    const [tausch, knopf, app] = w.anfragen.slice(-3);
    eq("Tausch: Kennung und Geheimnis nur in der Kopfzeile", [tausch.kopf.Authorization, tausch.kopf["Content-Type"], tausch.koerper.includes(GEHEIM)], ["Basic " + btoa(KENNUNG + ":" + GEHEIM), "application/x-www-form-urlencoded", false]);
    eq("Knopfdruck und Schlüssel mit dem neuen Zugang", [knopf.kopf.Authorization, app.kopf.Authorization], Array(2).fill("Bearer zt-erfunden-" + nr));
    eq("Zugang gespeichert, Kennung verbraucht", [w.s.m.get("access").t, w.s.m.get("refresh"), w.s.m.get("appkey"), w.s.m.has("state")], ["zt-erfunden-" + nr, "rt-erfunden-" + nr, w.appkey, false]);
    eq("Seite nach der Anmeldung ohne Code und Zugang", /code-1|zt-erfunden|rt-erfunden|appkey-erfunden/.test(r.text), false);
    eq("Kennung nach der Anmeldung verbraucht", (await rueck(w, "?state=" + stB + "&code=code-1")).titel, "Anmeldung abgelaufen");
    eq("nach der Anmeldung: Stand", (await ruf(w, "/status")).status, 200);
    // neu verbinden (andere Bridge): gemerkte Räume und Szenen gelten nicht weiter
    w.raeume[1].metadata.name = "Kochecke";
    eq("ohne neue Anmeldung: gemerkter Name", (await ruf(w, "/status")).d.bereiche[0].name, "Küche");
    await anmelden(w);
    eq("neue Anmeldung verwirft das Gemerkte", (await ruf(w, "/status")).d.bereiche[0].name, "Kochecke");
  }

  // ---------- Stand: Räume, Zonen, Szenen, Lichtgruppen; 10 min gemerkt
  {
    const w = await verbunden();
    let n = w.seit(), r = await ruf(w, "/status");
    eq("Stand", [r.status, r.d], [200, soll()]);
    eq("Stand: Räume, Zonen, Szenen und Lichtgruppen gefragt", n().sort(), ["GET /grouped_light", "GET /room", "GET /scene", "GET /zone"]);
    eq("Anfragen an Hue: Zugang und App-Schlüssel in den Kopfzeilen", w.anfragen.slice(-4).every(a => a.kopf.Authorization === "Bearer zt-erfunden-1" && a.kopf["hue-application-key"] === w.appkey), true);
    uhr += 10 * MIN - 1; n = w.seit(); await ruf(w, "/status");
    eq("Räume und Szenen 10 min gemerkt: nur die Lichtgruppen neu", n(), ["GET /grouped_light"]);
    w.neustart(); n = w.seit(); await ruf(w, "/status");
    eq("… auch nach einer Ruhepause des Dienstes (im Speicher gemerkt)", n(), ["GET /grouped_light"]);
    w.raeume[1].metadata.name = "Kochecke"; w.gruppen[1].on.on = false; w.gruppen[1].dimming.brightness = 0.4;
    r = await ruf(w, "/status");
    eq("gemerkter Name bleibt, Licht folgt Hue sofort (aus, Helligkeit gerundet)", r.d, soll({ [GRUPPE(1)]: { an: false, hell: 0 } }));
    uhr += 1; n = w.seit(); r = await ruf(w, "/status");
    eq("nach 10 min alles neu", [n().length, r.d.bereiche[0].name], [4, "Kochecke"]);
  }

  // ---------- Schalten, Dimmen, Szenen, alles aus
  {
    const w = await verbunden(); await ruf(w, "/status");
    let n = w.seit(), r = await ruf(w, "/set", { koerper: { id: GRUPPE(1), an: false } });
    eq("Ausschalten: Befehl an Hue, Antwort ist der neue Stand", [r.status, n(), r.d], [200, [`PUT /grouped_light/${GRUPPE(1)} {"on":{"on":false}}`, "GET /grouped_light"], soll({ [GRUPPE(1)]: { an: false } })]);
    n = w.seit(); r = await ruf(w, "/set", { koerper: { id: GRUPPE(1), an: true } });
    eq("Einschalten", [n()[0], r.d.bereiche[2].an], [`PUT /grouped_light/${GRUPPE(1)} {"on":{"on":true}}`, true]);
    n = w.seit(); r = await ruf(w, "/set", { koerper: { id: GRUPPE(2), hell: 40 } });
    eq("Dimmen schaltet ein", [n()[0], r.d.bereiche[0].an, r.d.bereiche[0].hell], [`PUT /grouped_light/${GRUPPE(2)} {"dimming":{"brightness":40},"on":{"on":true}}`, true, 40]);
    const hell = [];
    for (const h of [0, -3, 250, 100, 1]) { n = w.seit(); await ruf(w, "/set", { koerper: { id: GRUPPE(2), hell: h } }); hell.push(JSON.parse(n()[0].split(" ")[2]).dimming.brightness); }
    eq("Helligkeit auf 1–100 begrenzt", hell, [1, 1, 100, 100, 1]);
    n = w.seit();
    for (const id of [undefined, null, 5, "", "kurz", [GRUPPE(1)], "../scene/" + SZENE(1), GRUPPE(1) + "/../x", GRUPPE(1) + "?a=1", " " + GRUPPE(1), "z" + GRUPPE(1).slice(1), "a".repeat(65)])
      await wirft("Schalten: ungültige Kennung " + JSON.stringify(id) + " → 400", () => ruf(w, "/set", { koerper: { id, an: true } }), 400, "Bereich fehlt");
    for (const h of ["hell", "1e999", {}, [1, 2]]) await wirft("Dimmen: keine Zahl " + JSON.stringify(h) + " → 400", () => ruf(w, "/set", { koerper: { id: GRUPPE(1), hell: h } }), 400, "Helligkeit 1–100");
    for (const b of [{}, { an: "true" }, { an: 1 }, { hell: null }]) await wirft("Schalten ohne Auftrag " + JSON.stringify(b) + " → 400", () => ruf(w, "/set", { koerper: { id: GRUPPE(1), ...b } }), 400, "nichts zu tun");
    for (const roh of ["", "kein JSON", "null", "[1]", '"text"', "5"]) await wirft("Schalten: Körper " + JSON.stringify(roh) + " → 400", () => ruf(w, "/set", { roh }), 400, "Bereich fehlt");
    for (const id of [undefined, 7, "kurz", "../grouped_light/" + GRUPPE(1)]) await wirft("Szene: ungültige Kennung " + JSON.stringify(id) + " → 400", () => ruf(w, "/szene", { koerper: { id } }), 400, "Szene fehlt");
    eq("abgelehnte Aufträge: keine Anfrage an Hue", n(), []);
    // nur POST schaltet: andere Methoden und Angaben in der Adresse lösen keinen Befehl aus
    await ruf(w, "/set", { m: "PUT", koerper: { id: GRUPPE(1), an: false } }); await ruf(w, "/set?id=" + GRUPPE(1) + "&an=false");
    await ruf(w, "/szene", { m: "DELETE", koerper: { id: SZENE(1) } }); await ruf(w, "/szene?id=" + SZENE(1));
    eq("nur POST schaltet (PUT, DELETE, Angaben in der Adresse: kein Befehl an Hue)", n().filter(x => x.startsWith("PUT")), []);
    for (const [pfad, m] of [["/allesaus", "GET"], ["/allesaus", "PUT"], ["/set", "GET"], ["/szene", "GET"], ["/login/start", "GET"]])
      await wirft(`nur POST: ${m} ${pfad} → 405`, () => ruf(w, pfad, { m }), 405, "nur POST");
    eq("… und dabei keine Anfrage an Hue", n().filter(x => !x.startsWith("GET")), []);
    await wirft("unbekannter Bereich: Fehler von Hue → 502", () => ruf(w, "/set", { koerper: { id: GRUPPE(99), an: true } }), 502, "Hue-Fehler 404 – Not Found");
    await wirft("unbekannte Szene: Fehler von Hue → 502", () => ruf(w, "/szene", { koerper: { id: SZENE(99) } }), 502, "Hue-Fehler 404 – Not Found");
    await ruf(w, "/set", { koerper: { id: GRUPPE(2), an: false } });
    n = w.seit(); r = await ruf(w, "/szene", { koerper: { id: SZENE(4) } });
    eq("Szene abrufen", [r.status, n(), r.d.bereiche[0].an, r.d.bereiche[0].hell], [200, [`PUT /scene/${SZENE(4)} {"recall":{"action":"active"}}`, "GET /grouped_light"], true, 80]);
    n = w.seit(); r = await ruf(w, "/allesaus", { koerper: {} });
    eq("Alles aus: ein Befehl an die Gruppe des ganzen Zuhauses", [r.status, n(), r.d.bereiche.map(b => b.an)],
      [200, ["GET /grouped_light", `PUT /grouped_light/${GRUPPE(0)} {"on":{"on":false}}`, "GET /grouped_light"], Array(5).fill(false)]);
    w.gruppen.shift(); for (const g of w.gruppen) g.on.on = true;   // Bridge ohne Gesamtgruppe
    n = w.seit(); r = await ruf(w, "/allesaus", { koerper: {} });
    eq("Alles aus ohne Gesamtgruppe: jede Gruppe einzeln", [n().filter(x => x.startsWith("PUT")), r.d.bereiche.map(b => b.an)], [w.gruppen.map(g => `PUT /grouped_light/${g.id} {"on":{"on":false}}`), Array(5).fill(false)]);
  }

  // ---------- Zugang erneuern, Ablehnung, Bremse, Aussetzer
  {
    const w = await verbunden(), t0 = uhr, an = { koerper: { id: GRUPPE(1), an: true } }, clip = was => a => (a.pfad.includes("/clip/") ? was() : null);
    await ruf(w, "/status");
    uhr = t0 + (604800 - 300) * 1000 - 1; let n = w.seit(); await ruf(w, "/status");   // Zugang gilt 7 Tage, erneuert wird 5 min vorher
    eq("Zugang noch gültig: keine Erneuerung", n().filter(istToken), []);
    uhr += 1; n = w.seit(); let r = await ruf(w, "/status");
    eq("5 min vor Ablauf: genau eine Erneuerung für vier gleichzeitige Anfragen", [r.status, n().filter(istToken)], [200, ["POST /v2/oauth2/token grant_type=refresh_token&refresh_token=rt-erfunden-1"]]);
    eq("… danach mit dem neuen Zugang; das Auffrisch-Token ist ersetzt", [w.anfragen.at(-1).kopf.Authorization, w.s.m.get("refresh")], ["Bearer zt-erfunden-2", "rt-erfunden-2"]);
    w.gueltig.clear(); uhr += MIN; n = w.seit(); r = await ruf(w, "/status");
    eq("Hue lehnt den Zugang vorzeitig ab (401): einmal erneuert und wiederholt", [r.status, n().filter(istToken).length, w.s.m.get("access").t], [200, 1, "zt-erfunden-3"]);
    // eine verspätete Ablehnung des alten Zugangs verwirft nicht den inzwischen erneuerten
    const alt = "Bearer zt-erfunden-3"; let tor; const offen = new Promise(f => { tor = f; });
    w.gueltig.clear(); uhr += 11 * MIN; n = w.seit();
    w.stoer = async a => { if (a.kopf.Authorization !== alt) { if (!istToken(a.pfad)) tor(); return null; } if (a.pfad.endsWith("/scene")) await offen; return null; };
    r = await ruf(w, "/status"); w.stoer = null;
    eq("verspätete Ablehnung des alten Zugangs: der erneuerte bleibt", [r.status, n().filter(istToken).length, w.s.m.get("access").t], [200, 1, "zt-erfunden-4"]);
    w.stoer = clip(() => antwort(401, {})); n = w.seit();
    await wirft("Hue lehnt auch den neuen Zugang ab → 409", () => ruf(w, "/status"), 409, "Hue-Zugang ungültig – bitte neu verbinden");
    eq("… nach genau einer Erneuerung", n().filter(istToken).length, 1);
    w.stoer = clip(() => antwort(403, { errors: [{ description: "forbidden" }] }));
    await wirft("403 beim Lesen → 409 (neu verbinden)", () => ruf(w, "/status"), 409, "Hue-Zugang ungültig – bitte neu verbinden");
    await wirft("403 beim Schalten → 502 mit Begründung von Hue", () => ruf(w, "/set", an), 502, "Hue-Fehler 403 – forbidden");
    w.stoer = clip(() => antwort(429, {}));
    eq("Hue bremst (429): 429 mit Hinweis, ohne Sperrzeit", await sd(ruf(w, "/status")), [429, { error: "Hue: zu viele Anfragen, gleich wieder" }]);
    await wirft("… auch beim Schalten", () => ruf(w, "/set", an), 429, "Hue: zu viele Anfragen, gleich wieder");
    w.stoer = clip(() => antwort(503, { errors: [{ description: "bridge offline" }] }));
    await wirft("Hue-Fehler 503 → 502 mit Begründung", () => ruf(w, "/status"), 502, "Hue-Fehler 503 – bridge offline");
    w.stoer = clip(() => antwort(500, "<html>kaputt</html>"));
    await wirft("Hue-Fehler 500 ohne lesbaren Inhalt → 502", () => ruf(w, "/allesaus", { koerper: {} }), 502, "Hue-Fehler 500");
    w.stoer = () => { throw new TypeError("fetch failed: verbindung-zu-hue-kaputt"); };
    eq("Hue nicht erreichbar: 502 ohne rohe Fehlermeldung", await sd(ruf(w, "/status")), [502, { error: "Hue gerade nicht erreichbar" }]);
    w.stoer = () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); };
    await wirft("Zeitlimit überschritten → 502", () => ruf(w, "/set", an), 502, "Hue gerade nicht erreichbar");
    w.stoer = null;
    eq("danach wieder der Stand", (await ruf(w, "/status")).status, 200);
    // Erneuerung scheitert vorübergehend: Zugang bleibt
    const v = await verbunden(), nurToken = was => a => (istToken(a.pfad) ? was() : null);
    uhr += 8 * TAG;
    v.stoer = nurToken(() => antwort(500, {}));
    await wirft("Erneuerung scheitert (500) → 502", () => ruf(v, "/status"), 502, "Hue-Anmeldung abgelehnt (500)");
    v.stoer = nurToken(() => antwort(429, {}));
    await wirft("Erneuerung gebremst (429) → 502", () => ruf(v, "/status"), 502, "Hue-Anmeldung abgelehnt (429)");
    v.stoer = nurToken(() => antwort(401, { error: "invalid_client" }));
    await wirft("Erneuerung abgelehnt (401) → 409", () => ruf(v, "/status"), 409, "Hue-Anmeldung abgelehnt (invalid_client)");
    v.stoer = nurToken(() => { throw new Error("kein Netz"); });
    await wirft("Erneuerung ohne Netz → 502", () => ruf(v, "/status"), 502, "Hue gerade nicht erreichbar");
    v.stoer = null;
    eq("… das Auffrisch-Token bleibt, beim nächsten Mal klappt es", [v.s.m.get("refresh"), (await ruf(v, "/status")).status], ["rt-erfunden-1", 200]);
    // Freigabe bei Hue entzogen: Auffrisch-Token weg, danach „nicht verbunden“ ohne weitere Anfrage
    const e = await verbunden();
    uhr += 8 * TAG; e.auffrischen = "entzogen";
    await wirft("Freigabe entzogen (invalid_grant) → 409", () => ruf(e, "/status"), 409, "Hue-Anmeldung abgelehnt (invalid_grant)");
    n = e.seit();
    await wirft("… danach „nicht verbunden“", () => ruf(e, "/status"), 409, "Hue nicht verbunden");
    eq("… Auffrisch-Token gelöscht, keine weitere Anfrage an Hue", [e.s.m.has("refresh"), n()], [false, []]);
    // Auffrisch-Token während der Erneuerung ersetzt (neue Anmeldung): zweiter Versuch mit dem neuen
    const p = await verbunden();
    uhr += 8 * TAG; n = p.seit();
    p.stoer = a => { if (!a.koerper.includes("rt-erfunden-1")) return null; p.s.m.set("refresh", "rt-erfunden-9"); p.auffrischen = "rt-erfunden-9"; return antwort(400, { error: "invalid_grant" }); };
    r = await ruf(p, "/status");
    eq("Auffrisch-Token inzwischen ersetzt: zweiter Versuch mit dem neuen", [r.status, n().filter(istToken).map(x => x.split("refresh_token=")[1]), p.s.m.get("refresh")], [200, ["rt-erfunden-1", "rt-erfunden-9"], "rt-erfunden-2"]);
  }

  // ---------- Hausherr (Futter, Klo) und Gäste-WLAN
  {
    const w = welt(), t0 = uhr;
    eq("Hausherr: anfangs leer", await sd(ruf(w, "/kater")), [200, { futter: null, klo: null, wlan: true, notizen: [], absender: [], haushalt: [] }]);
    let r = await ruf(w, "/kater", { koerper: { art: "futter" } });
    eq("gefüttert: Zeitpunkt", [r.d.futter, r.d.klo], [t0, null]);
    uhr += STD; r = await ruf(w, "/kater", { koerper: { art: "futter" } });
    eq("noch einmal gefüttert", r.d.futter, t0 + STD);
    r = await ruf(w, "/kater", { koerper: { art: "futter", zurueck: true } });
    eq("Rückgängig: voriger Zeitpunkt", r.d.futter, t0);
    await wirft("zweimal zurück → 409", () => ruf(w, "/kater", { koerper: { art: "futter", zurueck: true } }), 409, "nichts zum Zurücknehmen");
    r = await ruf(w, "/kater", { koerper: { art: "klo" } });
    eq("Klo gereinigt (Futter bleibt)", [r.d.futter, r.d.klo], [t0, t0 + STD]);
    eq("Rückgängig ohne vorigen Zeitpunkt: wieder leer", (await ruf(w, "/kater", { koerper: { art: "klo", zurueck: true } })).d.klo, null);
    for (const b of [{}, { art: "wasser" }, { art: ["futter"] }, { zurueck: true }]) await wirft("Hausherr: unbekannt " + JSON.stringify(b) + " → 400", () => ruf(w, "/kater", { koerper: b }), 400, "unbekannt");
    await ruf(w, "/kater", { m: "PUT", koerper: { art: "klo" } });
    eq("nur POST trägt ein", (await ruf(w, "/kater")).d.klo, null);
    eq("Gäste-WLAN", await sd(ruf(w, "/wlan")), [200, { ssid: "Gastnetz Beispiel", pass: WLAN_PASS, typ: "WPA" }]);
    const o = welt({ ohne: ["WLAN_PASS"] });
    eq("ohne WLAN-Secrets: Merkmal aus, /wlan → 404", [(await ruf(o, "/kater")).d.wlan, ...await sd(ruf(o, "/wlan"))], [false, 404, { error: "WLAN ist nicht eingerichtet" }]);
  }

  // ---------- Notizen an der Wand
  {
    const w = welt(), t1 = uhr, neu = (k = {}) => ruf(w, "/notiz", { koerper: { aktion: "neu", text: "Hallo", von: "A", ...k } }), tu = (aktion, id) => ruf(w, "/notiz", { koerper: { aktion, id } });
    eq("Notizen: anfangs leer", await sd(ruf(w, "/notiz")), [200, { notizen: [] }]);
    let r = await neu({ text: "  Milch\u0000 kaufen\n\tbitte " });
    const id1 = r.d.id;
    eq("neue Notiz: Text bereinigt", [r.status, /^[0-9a-f]{12}$/.test(id1), r.d.notizen, r.d.absender], [200, true, [{ id: id1, t: t1, von: "A", text: "Milch kaufen bitte", bis: null, gelesen: null }], ["A"]]);
    for (const [was, k, fehler] of [
      ["leer", { text: "   " }, "Die Notiz ist leer"], ["nur unsichtbare Zeichen", { text: "​⁠­" }, "Die Notiz ist leer"], ["kein Text", { text: undefined }, "Die Notiz ist leer"],
      ["201 Zeichen", { text: "x".repeat(201) }, "Höchstens 200 Zeichen"],
      ["Kürzel klein", { von: "a" }, "Absender fehlt"], ["zwei Buchstaben", { von: "AB" }, "Absender fehlt"], ["Ziffer", { von: "7" }, "Absender fehlt"], ["kein Absender", { von: undefined }, "Absender fehlt"], ["Absender als Zahl", { von: 5 }, "Absender fehlt"],
      ["Ablauf vorbei", { bis: uhr - 1 }, "Ablauf ungültig"], ["Ablauf jetzt", { bis: uhr }, "Ablauf ungültig"], ["Ablauf über 3 Tage", { bis: uhr + 3 * TAG + 1 }, "Ablauf ungültig"], ["Ablauf als Text", { bis: "morgen" }, "Ablauf ungültig"],
    ]) await wirft("Notiz abgelehnt: " + was, () => neu(k), 400, fehler);
    uhr += 1000; r = await neu({ text: "😀".repeat(200), von: "K", bis: uhr + 3 * TAG });
    eq("200 Zeichen (auch Emoji) und Ablauf in genau 3 Tagen erlaubt; zweiter Absender", [r.status, r.d.notizen.length, r.d.absender], [200, 2, ["A", "K"]]);
    await wirft("ein drittes Kürzel gibt es nicht", () => neu({ von: "X" }), 400, "Absender fehlt");
    uhr += 1000; const id3 = (await neu({ text: "Dritte" })).d.id;
    await wirft("vierte Notiz → 409", () => neu(), 409, "Es hängen schon drei Notizen – bitte zuerst eine erledigen");
    uhr += 1000; const tg = uhr; await tu("gelesen", id1);
    uhr += 1000; r = await tu("gelesen", id1);
    eq("gelesen: Zeitpunkt des ersten Lesens bleibt", r.d.notizen[0].gelesen, tg);
    for (const id of [undefined, 5, "kurz", "ABCDEF012345", id1 + "0"]) await wirft("Notiz: ungültige Kennung " + JSON.stringify(id) + " → 400", () => tu("erledigt", id), 400, "Notiz fehlt");
    eq("unbekannte Notiz: nichts geschieht", (await tu("erledigt", "0123456789ab")).d.notizen.length, 3);
    eq("erledigt: Notiz weg", (await tu("erledigt", id1)).d.notizen.map(x => x.id).includes(id1), false);
    uhr += 5 * MIN; r = await tu("zurueck", id1);
    eq("Rückgängig bis 5 min: wieder da, an alter Stelle und unverändert", r.d.notizen[0], { id: id1, t: t1, von: "A", text: "Milch kaufen bitte", bis: null, gelesen: tg });
    await wirft("zweimal zurück → 409", () => tu("zurueck", id1), 409, "nichts zum Zurücknehmen");
    await tu("erledigt", id1); uhr += 5 * MIN + 1;
    await wirft("Rückgängig nach 5 min → 409", () => tu("zurueck", id1), 409, "nichts zum Zurücknehmen");
    await tu("erledigt", id3); await neu({ text: "Vierte" }); await neu({ text: "Fünfte" });
    await wirft("zurück, wenn schon drei hängen → 409", () => tu("zurueck", id3), 409, "Es hängen schon drei Notizen");
    await wirft("unbekannte Aktion → 400", () => tu("loeschen", id3), 400, "unbekannt");
    await wirft("JSON ohne Aktion → 400", () => ruf(w, "/notiz", { koerper: { text: "Hallo", von: "A" } }), 400, "unbekannt");
    await ruf(w, "/notiz", { m: "DELETE", koerper: { aktion: "erledigt", id: id3 } });
    r = await ruf(w, "/notiz");
    eq("nur POST ändert; Hausherr-Abfrage bringt Notizen und Absender mit", [r.d.notizen.length, (await ruf(w, "/kater")).d.notizen, (await ruf(w, "/kater")).d.absender], [3, r.d.notizen, ["A", "K"]]);
  }
  {
    // Ablauf und Wecker: Abgelaufenes und Erledigtes wird wirklich gelöscht, nicht nur ausgeblendet
    const w = welt(), t0 = uhr, neu = k => ruf(w, "/notiz", { koerper: { aktion: "neu", von: "A", ...k } });
    await neu({ text: "Paket kommt um zehn", bis: t0 + STD });
    eq("Wecker zum Ablauf der Notiz (+1 s)", w.s.wecker, t0 + STD + 1000);
    await neu({ text: "Kurz", bis: t0 + 30 * MIN });
    eq("Wecker zum frühesten Ablauf", w.s.wecker, t0 + 30 * MIN + 1000);
    uhr = t0 + 30 * MIN;
    eq("abgelaufene Notiz wird nicht mehr gezeigt", [(await ruf(w, "/notiz")).d.notizen.map(x => x.text), await wecken(w)], [["Paket kommt um zehn"], false]);
    uhr = w.s.wecker;
    eq("Wecker: abgelaufene Notiz gelöscht, nächster Wecker gestellt", [await wecken(w), w.s.m.get("nz").map(x => x.text), w.s.wecker], [true, ["Paket kommt um zehn"], t0 + STD + 1000]);
    uhr += MIN; const te = uhr;
    await ruf(w, "/notiz", { koerper: { aktion: "erledigt", id: w.s.m.get("nz")[0].id } });
    eq("erledigt: Wecker nach der Frist für „Rückgängig“", w.s.wecker, te + 5 * MIN + 1000);
    uhr = w.s.wecker; await wecken(w);
    eq("danach ist die erledigte Notiz wirklich gelöscht, kein Wecker mehr", [JSON.stringify([...w.s.m]).includes("Paket kommt"), w.s.wecker], [false, null]);
    await neu({ text: "Altbestand", bis: uhr + MIN });
    w.s.wecker = null; uhr += 2 * MIN; w.neustart(); await ruf(w, "/check");
    eq("Abgelaufenes ohne Wecker: beim ersten Aufruf nach einer Pause aufgeräumt", w.s.m.get("nz"), []);
  }
  // Notiz als Formular (Kurzbefehl am Handy): „gilt“ bis Mitternacht in Berlin – Winter, Sommer, Zeitumstellung
  for (const [jetzt, gilt, bis] of [
    ["2026-12-10T10:00:00Z", "heute", "2026-12-10T23:00:00.000Z"], ["2026-12-10T10:00:00Z", "morgen", "2026-12-11T23:00:00.000Z"],
    ["2026-12-10T23:30:00Z", "heute", "2026-12-11T23:00:00.000Z"], ["2027-07-01T21:30:00Z", "heute", "2027-07-01T22:00:00.000Z"], ["2027-07-01T22:30:00Z", "HEUTE", "2027-07-02T22:00:00.000Z"],
    ["2027-03-27T12:00:00Z", "heute", "2027-03-27T23:00:00.000Z"], ["2027-03-27T12:00:00Z", "morgen", "2027-03-28T22:00:00.000Z"],
    ["2027-10-30T12:00:00Z", "heute", "2027-10-30T22:00:00.000Z"], ["2027-10-30T12:00:00Z", "morgen", "2027-10-31T23:00:00.000Z"],
  ]) {
    uhr = EchtDate.parse(jetzt);
    const n = (await ruf(welt(), "/notiz", { roh: "text=Brot+holen&von=k&gilt=" + gilt, kopf: FORM })).d?.notizen?.[0];
    eq(`Formular: gilt=${gilt} am ${jetzt}`, [n?.text, n?.von, iso(n?.bis)], ["Brot holen", "K", bis]);
  }
  {
    const w = welt();
    await wirft("Formular: gilt unbekannt → 400", () => ruf(w, "/notiz", { roh: "text=Hallo&von=A&gilt=sonntag", kopf: FORM }), 400, "gilt: heute, morgen oder leer");
    await wirft("Formular ohne Absender → 400", () => ruf(w, "/notiz", { roh: "text=Hallo", kopf: FORM }), 400, "Absender fehlt");
    let r = await ruf(w, "/notiz", { roh: "text=" + encodeURIComponent("Schlüssel & Brot=wichtig") + "&von=A", kopf: FORM });
    eq("Formular ohne gilt: bis erledigt, Sonderzeichen bleiben", [r.d.notizen[0].text, r.d.notizen[0].bis], ["Schlüssel & Brot=wichtig", null]);
    eq("Formular: erledigen", (await ruf(w, "/notiz", { roh: "aktion=erledigt&id=" + r.d.id, kopf: FORM })).d.notizen, []);
    const fd = new FormData(); fd.set("text", "Zettel vom Handy"); fd.set("von", "k");
    r = await ruf(w, "/notiz", { roh: fd });
    eq("Formular (multipart)", [r.status, r.d.notizen[0].text, r.d.notizen[0].von], [200, "Zettel vom Handy", "K"]);
    const datei = new FormData(); datei.set("text", new Blob(["Hallo"]), "notiz.txt"); datei.set("von", "A");
    await wirft("multipart: Text als Datei → 400", () => ruf(w, "/notiz", { roh: datei }), 400, "Text fehlt (Feld „text“ als Text, nicht als Datei)");
    await wirft("multipart: nicht lesbar → 400", () => ruf(w, "/notiz", { roh: "kaputt", kopf: { "Content-Type": "multipart/form-data; boundary=grenze" } }), 400, "Formular nicht lesbar");
  }

  // ---------- Haushalt: wiederkehrende Aufgaben
  {
    const w = welt(), neu = (k = {}) => ruf(w, "/haushalt", { koerper: { aktion: "neu", name: "Bad putzen", tage: 7, ...k } }), tu = (aktion, id, k = {}) => ruf(w, "/haushalt", { koerper: { aktion, id, ...k } });
    const T = "Abstand: 1 bis 400 Tage", Z = "Zeitpunkt ungültig", L = "Link: nur eine https-Adresse";
    eq("Haushalt: anfangs leer", await sd(ruf(w, "/haushalt")), [200, { haushalt: [] }]);
    let r = await neu({ name: "  Bad\u0007  putzen ", wer: "ab", dran: "sie", hinweis: "Zeile 1\r\n\r\n\r\n\r\nZeile  2\t x ", link: " https://example.com/anleitung " });
    const id = r.d.haushalt[0].id;
    eq("neue Aufgabe: bereinigt", [r.status, /^[0-9a-f]{12}$/.test(id), r.d.haushalt], [200, true, [{ id, name: "Bad putzen", tage: 7, wer: "ab", dran: "sie", zuletzt: null, hinweis: "Zeile 1\n\nZeile 2 x", link: "https://example.com/anleitung" }]]);
    for (const [was, k, fehler] of [
      ["ohne Namen", { name: " ​ " }, "Name fehlt"], ["Name über 60 Zeichen", { name: "x".repeat(61) }, "Name: höchstens 60 Zeichen"],
      ["0 Tage", { tage: 0 }, T], ["401 Tage", { tage: 401 }, T], ["halbe Tage", { tage: 1.5 }, T], ["Tage als Text", { tage: "7" }, T], ["ohne Tage", { tage: undefined }, T],
      ["wer unbekannt", { wer: "er" }, "wer: du, sie, ab oder leer"],
      ["zuletzt in der Zukunft", { zuletzt: uhr + 2 * MIN }, Z], ["zuletzt vor über 800 Tagen", { zuletzt: uhr - 801 * TAG }, Z], ["zuletzt als Text", { zuletzt: "gestern" }, Z],
      ["Hinweis über 800 Zeichen", { hinweis: "x".repeat(801) }, "Hinweis: höchstens 800 Zeichen"],
      ["Link http", { link: "http://example.com/a" }, L], ["Link javascript", { link: "javascript:alert(1)" }, L], ["Link mit Leerzeichen", { link: "https://example.com/a b" }, L],
      ["Link mit Anführungszeichen", { link: 'https://example.com/"onclick' }, L], ["Link über 300 Zeichen", { link: "https://example.com/" + "a".repeat(290) }, L],
    ]) await wirft("Aufgabe abgelehnt: " + was, () => neu(k), 400, fehler);
    r = await neu({ name: "Müll rausbringen", tage: 1, wer: "du", dran: "sie", zuletzt: uhr - TAG });
    eq("fester Name: niemand „dran“; zuletzt übernommen", [r.d.haushalt[1].dran, r.d.haushalt[1].zuletzt], [null, uhr - TAG]);
    eq("abwechselnd ohne Angabe: „du“ beginnt", (await neu({ name: "Blumen gießen", tage: 400, wer: "ab" })).d.haushalt[2].dran, "du");
    uhr += STD; const te = uhr; r = await tu("erledigt", id);
    eq("erledigt: Zeitpunkt, der andere ist dran", [r.d.haushalt[0].zuletzt, r.d.haushalt[0].dran], [te, "du"]);
    eq("Merker für „Rückgängig“ geht nicht hinaus", [JSON.stringify(r.d).includes('"vor"'), JSON.stringify((await ruf(w, "/haushalt")).d).includes('"vor"'), JSON.stringify((await ruf(w, "/kater")).d.haushalt) === JSON.stringify(r.d.haushalt)], [false, false, true]);
    uhr += 10 * MIN; r = await tu("zurueck", id);
    eq("Rückgängig bis 10 min", [r.d.haushalt[0].zuletzt, r.d.haushalt[0].dran], [null, "sie"]);
    await wirft("zweimal zurück → 409", () => tu("zurueck", id), 409, "nichts zum Zurücknehmen");
    await tu("erledigt", id); uhr += 10 * MIN + 1;
    await wirft("Rückgängig nach 10 min → 409", () => tu("zurueck", id), 409, "nichts zum Zurücknehmen");
    r = await tu("aendern", id, { name: "Bad gründlich putzen", tage: 14, wer: "sie", zuletzt: te });
    eq("ändern: gleiche Kennung, neue Felder", r.d.haushalt[0], { id, name: "Bad gründlich putzen", tage: 14, wer: "sie", dran: null, zuletzt: te, hinweis: "", link: "" });
    for (const x of ["0123456789ab", "kurz", undefined, 5]) await wirft("unbekannte Aufgabe " + JSON.stringify(x) + " → 404", () => tu("erledigt", x), 404, "Aufgabe fehlt");
    await wirft("unbekannte Aktion → 400", () => tu("verschieben", id), 400, "unbekannt");
    eq("löschen", (await tu("loeschen", id)).d.haushalt.map(a => a.name), ["Müll rausbringen", "Blumen gießen"]);
    await wirft("gelöschte Aufgabe → 404", () => tu("loeschen", id), 404, "Aufgabe fehlt");
    for (let i = 0; i < 28; i++) await neu({ name: "Aufgabe " + i });
    await wirft("31. Aufgabe → 409", () => neu(), 409, "Höchstens 30 Aufgaben");
    await ruf(w, "/haushalt", { m: "DELETE", koerper: { aktion: "loeschen", id: (await ruf(w, "/haushalt")).d.haushalt[0].id } });
    eq("nur POST ändert: weiter 30 Aufgaben", (await ruf(w, "/haushalt")).d.haushalt.length, 30);
  }

  // ---------- Größe des Körpers: höchstens 4096 Byte
  {
    const w = await verbunden(), auftrag = JSON.stringify({ id: GRUPPE(1), an: false }), n = w.seit(), g = w.geweckt;
    for (const laenge of ["4097", "99999999", "-1", "viel"]) await wirft("angekündigte Länge " + laenge + " → 413", () => ruf(w, "/set", { roh: auftrag, kopf: { "Content-Length": laenge } }), 413, "zu groß");
    eq("… ohne den Speicher-Dienst zu wecken", w.geweckt, g);
    await wirft("4097 Byte ohne Ankündigung → 413", () => ruf(w, "/set", { roh: auftrag + " ".repeat(4097 - auftrag.length) }), 413, "zu groß");
    await wirft("… auch bei falscher Ankündigung", () => ruf(w, "/set", { roh: auftrag + " ".repeat(5000), kopf: { "Content-Length": "10" } }), 413, "zu groß");
    await wirft("die Grenze zählt Byte, nicht Zeichen", () => ruf(w, "/set", { roh: JSON.stringify({ id: GRUPPE(1), an: false, x: "ä".repeat(2040) }) }), 413, "zu groß");
    await wirft("zu große Notiz: Hinweis für Formulare", () => ruf(w, "/notiz", { roh: "text=" + "x".repeat(5000) + "&von=A", kopf: FORM }), 413, "zu groß (Feld „text“ als Text, nicht als Datei senden)");
    eq("zu große Aufträge erreichen Hue nicht", n(), []);
    const r = await ruf(w, "/set", { roh: auftrag + " ".repeat(4096 - auftrag.length), kopf: { "Content-Length": "4096" } });
    eq("genau 4096 Byte werden angenommen", [r.status, n()[0]], [200, `PUT /grouped_light/${GRUPPE(1)} {"on":{"on":false}}`]);
  }

  // ---------- Schluss: nichts Geheimes in Antworten und Meldungen, nichts an fremde Adressen
  const GEHEIMES = [PASS, "passwort-2", GEHEIM, btoa(KENNUNG + ":" + GEHEIM), "zt-erfunden", "rt-erfunden", "appkey-erfunden", "code-1", "raten-"];
  eq("keine Antwort enthält Passwort, Geheimnis, Zugang oder Code", [...new Set(antworten.filter(a => GEHEIMES.some(g => a.text.includes(g))).map(a => a.pfad))], []);
  eq("das WLAN-Passwort gibt nur /wlan heraus", [...new Set(antworten.filter(a => a.text.includes(WLAN_PASS)).map(a => a.pfad))], ["/wlan"]);
  eq("Hue bekommt weder das Passwort der Seite noch das WLAN-Passwort", alleAnfragen.filter(a => [PASS, "passwort-2", WLAN_PASS].some(g => JSON.stringify(a).includes(g))).length, 0);
  eq("jede Anfrage an Hue hat ein Zeitlimit", [alleAnfragen.length > 100, alleAnfragen.every(a => a.frist)], [true, true]);
  eq("der Dienst meldet nichts Geheimes ins Protokoll", protokoll.filter(z => [...GEHEIMES, WLAN_PASS, HEIM, "198.51.100."].some(g => z.includes(g))), []);
  eq("keine Anfrage an fremde Adressen", unerwartet, []);
} catch (e) {
  fehl++; melde("FEHLER Prüflauf abgebrochen:", e?.stack || e);
} finally {
  globalThis.Date = EchtDate; globalThis.fetch = echtFetch; Object.assign(console, echtKonsole);
}

console.log(`${ok} Prüfungen in Ordnung, ${fehl} fehlgeschlagen`);
process.exit(fehl ? 1 : 0);
