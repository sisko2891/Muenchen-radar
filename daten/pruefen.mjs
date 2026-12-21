// Prüfung des Daten-Dienstes ohne Netz: Speicher, GitHub, MVG und DB sind nachgestellt, alle Daten sind erfunden.  Aufruf:  node daten/pruefen.mjs
// Geprüft wird über die Schnittstelle nach außen (fetch und scheduled). Der Speicher ist eine Map, die Uhr steht auf festen
// Zeitpunkten in Weltzeit – der Lauf hängt weder vom Tag noch von der Zeitzone des Rechners ab. Meldungen des Dienstes werden
// gesammelt statt ausgegeben; jede Anfrage nach außen, die nicht in der Tabelle steht, zählt als Fehler.
import dienst, { DatenState } from "./index.js";
import { createHash } from "node:crypto";

let ok = 0, fehl = 0;
const KANAELE = ["log", "info", "warn", "error", "debug"];
const echt = { fetch: globalThis.fetch, jetzt: Date.now, konsole: Object.fromEntries(KANAELE.map(k => [k, console[k]])) };
const sag = (...a) => echt.konsole.log.call(console, ...a);
const eq = (name, ist, soll) => {
  const a = typeof ist === "object" ? JSON.stringify(ist) : ist, b = typeof soll === "object" ? JSON.stringify(soll) : soll;
  if (a === b) ok++; else { fehl++; sag("FEHLER", name, "\n  ist :", a, "\n  soll:", b); }
};
const wirft = async (name, fn, test = () => true) => {
  try { await fn(); fehl++; sag("FEHLER", name, "(kein Fehler geworfen)"); }
  catch (e) { if (test(e)) ok++; else { fehl++; sag("FEHLER", name, e.message, e.code); } }
};
// ein Abschnitt: bricht er ab, zählt das als Fehler – die übrigen laufen weiter
const teil = async (name, fn) => { try { await fn(); } catch (e) { fehl++; sag("FEHLER", name, "– abgebrochen:", e?.stack || e); } };

// ---------- erfundene Schlüssel, Adressen, Zeiten
const MIN = 60e3, STD = 3600e3, TAG = 864e5, T = s => Date.parse(s);
const sha = x => createHash("sha256").update(x).digest("hex");
const geheim = new Set();                                   // alles, was nie in Antworten oder Meldungen stehen darf
const merke = x => { geheim.add(x); return x; };
const UPLOAD = merke("upload-schluessel-erfunden-0123456789"), TOKEN = merke("anstoss-token-erfunden");
merke(sha(UPLOAD));
const zugaenge = new Set();                                 // alle Zugangsschlüssel des Laufs: dürfen auch nie im Speicher stehen
const schluessel = n => { const k = merke(sha("schluessel-" + n)); zugaenge.add(k); return k; };   // wie ihn der Browser aus PIN bzw. Passwort rechnet
const falsch = n => { const k = merke(sha("falsch-" + n)); zugaenge.add(k); return k; };           // ein geratener
const marke = k => merke(sha(Buffer.from(k, "hex")));       // was der Datenabgleich dazu ablegt: SHA-256 der 32 Byte
const K1 = schluessel(1), K2 = schluessel(2), K3 = schluessel(3);
const HEIM = "203.0.113.7", fremd = n => "198.51.100." + n; // Adressen aus den Bereichen für Beispiele
const GERAET = merke("0123456789abcdef0123456789abcdef");
const nur = (o, felder) => Object.fromEntries(felder.split(" ").map(k => [k, o?.[k]]));

// ---------- Uhr, Meldungen, Netz: alles gestellt
let uhr = T("2026-12-08T09:00:00Z");
Date.now = () => uhr;
const meldungen = [];
for (const k of KANAELE) console[k] = (...a) => { meldungen.push(a.map(x => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); };
const netz = { anfragen: [], unerwartet: [], github: null, mvg: null, hinweise: null, soll: null, iris: null };
const antwort = (status, body, art = "application/json") => new Response(body == null ? null : typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": art } });
const SEITE_URL = "https://seite.example.com/radar/";
const TABELLE = [   // Adresse → wer antwortet (null: gerade nicht erwartet)
  [/^https:\/\/api\.github\.com\//, a => netz.github?.(a)],
  [/^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/departures\?/, a => netz.mvg?.(a)],
  [/^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/messages\?/, a => netz.hinweise?.(a)],
  [/^https:\/\/iris\.noncd\.db\.de\/iris-tts\/timetable\//, a => netz.iris?.(a)],
  [/^https:\/\/seite\.example\.com\/radar\/data\/s4-soll\.json$/, a => netz.soll?.(a)],
];
globalThis.fetch = async (u, o = {}) => {
  const a = { url: String(u?.url ?? u), methode: o.method || "GET", kopf: Object.fromEntries(new Headers(o.headers || {})), body: typeof o.body === "string" ? o.body : null };
  netz.anfragen.push(a);
  for (const [muster, wer] of TABELLE) if (muster.test(a.url)) { const r = await wer(a); if (r) return r; }
  netz.unerwartet.push(a.methode + " " + a.url);
  throw new Error("unerwartete Anfrage nach außen");
};

// ---------- Dienst im Prozess: Speicher als Map, der Speicher-Dienst als Objekt hinter einem nachgestellten Namensraum
let geladen = 0;
const frisch = () => import("./index.js?frisch=" + ++geladen);   // neu geladen wie ein frisch gestarteter Rechner (leere Zwischenspeicher)
const welten = [], antworten = [];
function welt({ env = {}, modul = { default: dienst, DatenState } } = {}) {
  const w = { m: new Map(), rufe: 0, namen: new Set(), stoerung: null, schreiben: 0, obj: null, dienst: modul.default };
  const k = v => (v === undefined ? v : structuredClone(v));
  w.speicher = {
    get: async x => (Array.isArray(x) ? new Map(x.filter(y => w.m.has(y)).map(y => [y, k(w.m.get(y))])) : k(w.m.get(x))),
    put: async (x, v) => { w.schreiben++; if (typeof x === "string") w.m.set(x, k(v)); else for (const [a, b] of Object.entries(x)) w.m.set(a, k(b)); },
    delete: async x => { let n = 0; for (const y of [].concat(x)) n += w.m.delete(y) ? 1 : 0; return Array.isArray(x) ? n : n > 0; },
  };
  w.env = { UPLOAD_HASH: sha(UPLOAD), ANSTOSS_TOKEN: TOKEN, ANSTOSS_REPO: "jemand/projekt", SEITE_URL, ...env };
  w.env.DATEN = { idFromName: n => { w.namen.add(n); return { n }; }, get: () => ({ fetch: async (a, b) => {
    w.rufe++;
    if (w.stoerung === "netz") throw new Error("Speicher-Dienst nicht erreichbar");
    if (w.stoerung) return antwort(w.stoerung, { error: "gestört" });
    return (w.obj || (w.obj = new modul.DatenState({ storage: w.speicher }, w.env))).fetch(a instanceof Request ? a : new Request(a, b));
  } }) };
  w.neustart = () => { w.obj = null; };   // Speicher-Dienst entladen, der Speicher bleibt
  welten.push(w);
  return w;
}
async function ruf(w, methode, pfad, o = {}) {
  const kopf = new Headers(o.kopf || {});
  if (o.ip !== null) kopf.set("CF-Connecting-IP", o.ip || HEIM);
  for (const [k, v] of [["X-Castle-Key", o.key], ["X-Upload-Key", o.upload], ["X-Castle-Geraet", o.geraet], ["Origin", o.origin]]) if (v) kopf.set(k, v);
  const body = o.body === undefined ? undefined : typeof o.body === "string" ? o.body : JSON.stringify(o.body);
  const r = await (o.dienst || w.dienst).fetch(new Request("https://daten.example.com" + pfad, { method: methode, headers: kopf, body }), w.env, {});
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch {}
  antworten.push(r.status + " " + JSON.stringify([...r.headers]) + " " + text);
  return { status: r.status, j, text, kopf: r.headers };
}
const st = async (...a) => (await ruf(...a)).status;
const ablegen = (w, name, zugang, inhalt = { v: 1, ct: "erfunden-" + name }, o = {}) => ruf(w, "PUT", "/blob/" + name, { upload: UPLOAD, body: { inhalt, zugang }, ...o });
const lies = (w, name, key, o = {}) => ruf(w, "GET", "/blob/" + name, { key, ...o });

try {
// ---------- Herkunft (CORS), OPTIONS, unbekannte Wege und Methoden
await teil("Herkunft und Wege", async () => {
  const w = welt();
  let r = await ruf(w, "OPTIONS", "/blob/privat", { origin: "https://fremd.example.com", ip: null });
  const SEITE = r.kopf.get("Access-Control-Allow-Origin") || "";   // die eine erlaubte Herkunft nennt der Dienst selbst
  eq("OPTIONS: 204 ohne Inhalt", [r.status, r.text], [204, ""]);
  eq("erlaubt ist nur die eigene Seite (https, GitHub Pages)", /^https:\/\/[a-z0-9-]+\.github\.io$/.test(SEITE), true);
  eq("OPTIONS Lesen: Methoden, Kopfzeilen, Dauer, Vary", ["Allow-Methods", "Allow-Headers", "Max-Age"].map(k => r.kopf.get("Access-Control-" + k)).concat(r.kopf.get("Vary")), ["GET, OPTIONS", "X-Castle-Key, X-Castle-Geraet", "600", "Origin"]);
  for (const pfad of ["/pause/privat", "/eigen/privat"]) {
    r = await ruf(w, "OPTIONS", pfad, { origin: SEITE });
    eq("OPTIONS " + pfad + ": Schreiben erlaubt", [r.status, r.kopf.get("Access-Control-Allow-Methods"), r.kopf.get("Access-Control-Allow-Headers")], [204, "GET, PUT, OPTIONS", "X-Castle-Key, X-Castle-Geraet, Content-Type"]);
  }
  eq("OPTIONS /stand: nur Lesen", (await ruf(w, "OPTIONS", "/stand/privat", { origin: SEITE })).kopf.get("Access-Control-Allow-Methods"), "GET, OPTIONS");
  eq("eigene Herkunft wird genannt", (await ruf(w, "OPTIONS", "/blob/privat", { origin: SEITE })).kopf.get("Access-Control-Allow-Origin"), SEITE);
  const fremde = ["https://fremd.example.com", "null", SEITE.replace("https://", "http://"), SEITE + ".example.com", SEITE + "/", SEITE.toUpperCase(), "https://example.com/?" + SEITE];
  const genannt = [];
  for (const origin of fremde) for (const [m, pfad] of [["OPTIONS", "/blob/privat"], ["GET", "/blob/privat"], ["GET", "/s4"]]) genannt.push((await ruf(w, m, pfad, { origin })).kopf.get("Access-Control-Allow-Origin"));
  eq("fremde Herkunft wird nie zurückgegeben (auch kein *)", genannt.every(x => x === SEITE), true);
  eq("ohne Herkunft: die eigene Seite", (await ruf(w, "GET", "/blob/privat")).kopf.get("Access-Control-Allow-Origin"), SEITE);
  r = await ruf(w, "GET", "/blob/privat", { origin: SEITE });
  eq("Antworten: JSON, nicht gespeichert, nosniff, mit Herkunft", ["Content-Type", "Cache-Control", "X-Content-Type-Options", "Access-Control-Allow-Origin", "Vary", "Access-Control-Allow-Credentials"].map(k => r.kopf.get(k)),
    ["application/json", "no-store", "nosniff", SEITE, "Origin", null]);
  eq("ohne Schlüssel: 401", [r.status, r.j], [401, { error: "Zugang fehlt" }]);
  // unbekannte Wege: ohne Schlüssel 401, mit Schlüssel 404 – der Speicher-Dienst wird dafür nicht geweckt
  const wege = ["/", "/blob", "/blob/", "/blob/privat/x", "/geheim/privat", "/blob/PRIVAT", "/blob/abcdefghijklm", "/blob/privat.json", "/rl/privat"];
  const ohne = [], mit = [], geweckt = w.rufe;
  for (const pfad of wege) { ohne.push(await st(w, "GET", pfad)); r = await ruf(w, "GET", pfad, { key: K1 }); mit.push(r.status + " " + r.j?.error); }
  eq("unbekannte Wege ohne Schlüssel: 401", ohne, wege.map(() => 401));
  eq("unbekannte Wege mit Schlüssel: 404", mit, wege.map(() => "404 unbekannt"));
  for (const key of ["abc", "x".repeat(64), K1.slice(1), K1 + "0"]) ohne.push(await st(w, "GET", "/blob/privat", { key }));
  eq("unsinniger Schlüssel: 401", ohne.slice(wege.length), [401, 401, 401, 401]);
  eq("… alles ohne den Speicher-Dienst zu wecken", w.rufe - geweckt, 0);
  // bekannte Form, aber keine erlaubte Ablage bzw. Methode
  await ablegen(w, "privat", { p: marke(K1) });
  const n0 = w.rufe;
  r = [];
  for (const pfad of ["/blob/fremd", "/stand/fremd", "/zugang/fremd", "/pause/kalender", "/eigen/kater", "/blob/rl"]) r.push(await st(w, "GET", pfad, { key: K1, upload: UPLOAD }));
  eq("keine erlaubte Ablage: 404", r, [404, 404, 404, 404, 404, 404]);
  r = [];
  for (const [m, pfad] of [["POST", "/blob/privat"], ["DELETE", "/blob/privat"], ["PUT", "/stand/privat"], ["GET", "/zugang/privat"], ["DELETE", "/zugang/privat"], ["POST", "/pause/privat"], ["DELETE", "/eigen/privat"]])
    r.push(await st(w, m, pfad, { key: K1, upload: UPLOAD }));
  eq("Methode nicht erlaubt: 405", r, [405, 405, 405, 405, 405, 405, 405]);
  eq("der Speicher-Dienst heißt immer „daten“", [[...w.namen], w.rufe > n0], [["daten"], true]);
  eq("nichts davon ändert die Ablage", [...w.m.keys()].filter(k => k !== "rlSalz"), ["b:privat"]);
});

// ---------- Schreiben und Stand: nur der Datenabgleich (UPLOAD_HASH = SHA-256 des Schreibschlüssels)
await teil("Datenabgleich", async () => {
  const w = welt(); uhr = T("2026-12-08T09:30:00Z");
  eq("Stand einer leeren Ablage", (await ruf(w, "GET", "/stand/privat", { upload: UPLOAD })).j, { leer: true });
  eq("Lesen einer leeren Ablage: 404", [(await lies(w, "privat", K1)).j, (await lies(w, "privat", K1, { upload: UPLOAD })).j], [{ error: "leer" }, { error: "leer" }]);
  // falscher, zu kurzer, fehlender Schreibschlüssel; der Hash selbst ist kein Schlüssel
  let r = [];
  for (const upload of [UPLOAD + "x", UPLOAD.slice(0, 31), "x".repeat(40), sha(UPLOAD), UPLOAD.toUpperCase()]) r.push(await st(w, "PUT", "/blob/privat", { upload, ip: fremd(200 + r.length), body: { inhalt: { v: 1 }, zugang: { p: marke(K1) } } }));
  eq("falscher Schreibschlüssel: 401", r, [401, 401, 401, 401, 401]);
  r = await ruf(w, "PUT", "/blob/privat", { key: K1, body: { inhalt: { v: 1 }, zugang: { p: marke(K1) } } });
  eq("Schreiben ohne Schreibschlüssel (nur Zugangsschlüssel): 401", [r.status, r.j], [401, { error: "nicht erlaubt" }]);
  eq("Stand ohne Schreibschlüssel: 401", await st(w, "GET", "/stand/privat", { key: K1 }), 401);
  eq("abgelehnt heißt: nichts gespeichert", [...w.m.keys()].filter(k => k.startsWith("b:")), []);
  for (const [name, env] of [["ohne UPLOAD_HASH", { UPLOAD_HASH: undefined }], ["mit leerem UPLOAD_HASH", { UPLOAD_HASH: "" }], ["mit unbrauchbarem UPLOAD_HASH", { UPLOAD_HASH: "kein-hash" }]]) {
    const v = welt({ env });
    eq(name + " schreibt niemand", [(await ablegen(v, "privat", { p: marke(K1) })).status, v.m.has("b:privat")], [401, false]);
  }
  const kurz = welt({ env: { UPLOAD_HASH: sha("kurzer-schluessel") } });
  eq("ein Schreibschlüssel unter 32 Zeichen gilt nie, auch wenn sein Hash passt", [(await ablegen(kurz, "privat", { p: marke(K1) }, undefined, { upload: "kurzer-schluessel" })).status, kurz.m.has("b:privat")], [401, false]);
  // erlaubte Ablagen
  r = [];
  for (const name of ["privat", "kalender", "kater", "verlauf", "fremd", "rl"]) r.push((await ablegen(w, name, { p: marke(K1) })).status);
  eq("Ablagen: privat, kalender, kater, verlauf – sonst keine", r, [200, 200, 200, 200, 404, 404]);
  eq("gespeichert sind genau diese", [...w.m.keys()].filter(k => k.startsWith("b:")).sort(), ["b:kalender", "b:kater", "b:privat", "b:verlauf"]);
  uhr += MIN;
  r = await ablegen(w, "privat", { p: marke(K1) }, { v: 1, ct: "neu" });
  eq("Schreiben: Antwort mit Zeitpunkt", [r.status, r.j], [200, { ok: true, t: uhr }]);
  eq("gelesen wird der neue Inhalt", (await lies(w, "privat", K1)).j, { inhalt: { v: 1, ct: "neu" }, t: uhr });
  // Obergrenze: genau 400 000 Zeichen gehen noch
  const zugang = { p: marke(K1) }, leer = JSON.stringify({ inhalt: { v: 1, ct: "" }, zugang }).length;
  const gross = n => JSON.stringify({ inhalt: { v: 1, ct: "a".repeat(n - leer) }, zugang });
  eq("Größe: 400 000 geht, 400 001 nicht", [await st(w, "PUT", "/blob/verlauf", { upload: UPLOAD, body: gross(400_000) }), await st(w, "PUT", "/blob/verlauf", { upload: UPLOAD, body: gross(400_001) })], [200, 413]);
  eq("zu groß: der alte Inhalt bleibt", (await lies(w, "verlauf", K1)).j.inhalt.ct.length, 400_000 - leer);
  // Form des Körpers
  const h = marke(K2), form = [];
  for (const body of ["kein JSON", "null", { inhalt: { v: 1 } }, { inhalt: { v: 1 }, zugang: [] }, { inhalt: { v: 1 }, zugang: {} }, { inhalt: { v: 1 }, zugang: { P: h } }, { inhalt: { v: 1 }, zugang: { zulangername: h } },
    { inhalt: { v: 1 }, zugang: { k1: h } }, { inhalt: { v: 1 }, zugang: { p: h.slice(1) } }, { inhalt: { v: 1 }, zugang: { p: "z".repeat(64) } }, { inhalt: { v: 1 }, zugang: Object.fromEntries("abcdefg".split("").map(k => [k, h])) },
    { inhalt: { v: 1 }, zugang: { p: null } }, { zugang: { p: h } }, { inhalt: null, zugang: { p: h } }, { inhalt: "Text", zugang: { p: h } }]) {
    r = await ruf(w, "PUT", "/blob/kalender", { upload: UPLOAD, body }); form.push(r.status + " " + r.j.error);
  }
  eq("ungültiger Körper wird abgelehnt", form, ["400 kein JSON", ...Array(11).fill("400 Zugang fehlt"), ...Array(3).fill("400 Inhalt fehlt")]);
  eq("… und der alte Inhalt bleibt", (await lies(w, "kalender", K1)).j.inhalt, { v: 1, ct: "erfunden-kalender" });
  // Stand: nur die Namen der Zugänge, nie ihre Werte
  uhr += MIN; const t1 = uhr;
  await ablegen(w, "kater", { p: marke(K1), k: marke(K2).toUpperCase() });
  r = await ruf(w, "GET", "/stand/kater", { upload: UPLOAD });
  eq("Stand: Zeitpunkt und Namen der Zugänge", r.j, { leer: false, t: t1, zugang: ["p", "k"] });
  eq("Zugang in Großschreibung abgelegt: gilt trotzdem", [await st(w, "GET", "/blob/kater", { key: K1 }), await st(w, "GET", "/blob/kater", { key: K2 }), await st(w, "GET", "/blob/kater", { key: K2.toUpperCase() })], [200, 200, 200]);
  // Zugänge setzen und entfernen (PIN-Wechsel): Inhalt und Zeitpunkt bleiben
  uhr += MIN;
  eq("Zugang ändern an leerer Ablage: 404", (await ruf(welt(), "PUT", "/zugang/privat", { upload: UPLOAD, body: { zugang: { p: h } } })).status, 404);
  eq("Zugang ändern ohne Schreibschlüssel: 401", await st(w, "PUT", "/zugang/kater", { key: K1, body: { zugang: { p: null } } }), 401);
  r = await ruf(w, "PUT", "/zugang/kater", { upload: UPLOAD, body: { zugang: { p: null, n: marke(K3) } } });
  eq("Zugang entfernt und gesetzt", [r.status, r.j], [200, { ok: true, t: t1, zugang: ["k", "n"] }]);
  r = await lies(w, "kater", K3);
  eq("neuer Zugang liest, Inhalt und Zeitpunkt unverändert", [r.status, r.j], [200, { inhalt: { v: 1, ct: "erfunden-kater" }, t: t1 }]);
  eq("entfernter Zugang liest nicht mehr", [(await lies(w, "kater", K1, { ip: fremd(210) })).status, await st(w, "GET", "/blob/kater", { key: K2 })], [401, 200]);
  r = await ruf(w, "PUT", "/zugang/kater", { upload: UPLOAD, body: { zugang: { k: null, n: null } } });
  eq("letzter Zugang lässt sich nicht entfernen", [r.status, r.j, await st(w, "GET", "/blob/kater", { key: K2 }), await st(w, "GET", "/blob/kater", { key: K3 })], [400, { error: "Zugang fehlt" }, 200, 200]);
  eq("Zugang ändern mit ungültigem Körper: 400", [await st(w, "PUT", "/zugang/kater", { upload: UPLOAD, body: "{" }), await st(w, "PUT", "/zugang/kater", { upload: UPLOAD, body: { zugang: { p: "kurz" } } })], [400, 400]);
  await ablegen(w, "kater", { p: marke(K1) });
  eq("neu abgelegt: nur noch die genannten Zugänge", [await st(w, "GET", "/blob/kater", { key: K1 }), (await lies(w, "kater", K2, { ip: fremd(211) })).status], [200, 401]);
  // der Datenabgleich prüft seinen Zugang: nie ein Fehlversuch
  r = [];
  for (let i = 0; i < 12; i++) r.push((await lies(w, "privat", falsch(900 + i), { upload: UPLOAD, ip: fremd(212) })).status);
  eq("Abgleich prüft falschen Zugang: 403, nie gesperrt", r, Array(12).fill(403));
  r = await lies(w, "privat", K1, { upload: UPLOAD, ip: fremd(212) });
  eq("Abgleich prüft richtigen Zugang", [r.status, r.j.inhalt], [200, { v: 1, ct: "neu" }]);
  eq("Abgleich ohne Zugangsschlüssel liest nichts", [(await ruf(w, "GET", "/blob/privat", { upload: UPLOAD })).j, await st(w, "GET", "/blob/privat", { upload: UPLOAD, key: "abc" })], [{ error: "Zugang fehlt" }, 401]);
  // falscher Schreibschlüssel wird gebremst, der richtige nie
  r = [];
  for (let i = 0; i < 6; i++) r.push(await st(w, "GET", "/stand/privat", { upload: "x".repeat(40), ip: fremd(213) }));
  eq("fünfmal falscher Schreibschlüssel, dann gesperrt", r, [401, 401, 401, 401, 401, 429]);
  eq("der richtige Schreibschlüssel ist nie gesperrt", [await st(w, "GET", "/stand/privat", { upload: UPLOAD, ip: fremd(213) }), (await ablegen(w, "verlauf", { p: marke(K1) }, { v: 2 }, { ip: fremd(213) })).status], [200, 200]);
});

// ---------- Lesen mit Zugangsschlüssel
await teil("Lesen", async () => {
  const w = welt(); uhr = T("2026-12-08T10:00:00Z");
  await ablegen(w, "privat", { p: marke(K1) });
  await ablegen(w, "kalender", { k: marke(K2) });
  await ablegen(w, "kater", { p: marke(K1), k: marke(K2) });
  let r = await lies(w, "privat", K1);
  eq("richtiger Schlüssel", [r.status, r.j], [200, { inhalt: { v: 1, ct: "erfunden-privat" }, t: uhr }]);
  eq("Schlüssel in Großschreibung", await st(w, "GET", "/blob/privat", { key: K1.toUpperCase() }), 200);
  eq("Ablage mit zwei Zugängen: beide lesen", [await st(w, "GET", "/blob/kater", { key: K1 }), await st(w, "GET", "/blob/kater", { key: K2 })], [200, 200]);
  r = await lies(w, "privat", K2, { ip: fremd(220) });
  eq("Schlüssel einer anderen Ablage: 401 mit Rest", [r.status, r.j], [401, { error: "Zugang falsch", rest: 4 }]);
  eq("der abgelegte Hash ist kein Schlüssel", (await lies(w, "privat", marke(K1), { ip: fremd(221) })).status, 401);
  eq("und der Schlüssel der Dienste öffnet den Kalender nicht", (await lies(w, "kalender", K1, { ip: fremd(222) })).status, 401);
  // ohne bzw. mit unsinnigem Schlüssel: kein Rateversuch
  const n0 = w.rufe, vor = JSON.stringify(w.m.get("rl"));
  r = [await st(w, "GET", "/blob/privat", { ip: fremd(223) })];
  for (let i = 0; i < 10; i++) r.push(await st(w, "GET", "/blob/privat", { key: "kein-schluessel-" + i, ip: fremd(223) }));
  eq("ohne/unsinniger Schlüssel: 401, nicht gezählt, Speicher-Dienst schläft", [r.every(x => x === 401), w.rufe - n0, JSON.stringify(w.m.get("rl")) === vor], [true, 0, true]);
  eq("danach liest derselbe Anschluss normal", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(223) }), 200);
});

// ---------- Speicher gestört: Fehler ohne Einzelheiten
await teil("Speicher gestört", async () => {
  const w = welt(); uhr = T("2026-12-08T10:30:00Z");
  await ablegen(w, "privat", { p: marke(K1) });
  const heil = w.speicher.get, r = [];
  w.speicher.get = async () => { throw new Error("Speicher gestört bei " + HEIM + " mit " + UPLOAD); };
  for (const neu of [false, true]) {   // im laufenden und im frisch geladenen Speicher-Dienst
    if (neu) w.neustart();
    for (const [m, pfad, o] of [["GET", "/blob/privat", { key: K1 }], ["GET", "/stand/privat", { upload: UPLOAD }], ["PUT", "/blob/privat", { upload: UPLOAD, body: { inhalt: { v: 2 }, zugang: { p: marke(K2) } } }],
      ["GET", "/pause/privat", { key: K1 }], ["PUT", "/pause/privat", { key: K1, body: { bis: null } }], ["GET", "/eigen/privat", { key: K1 }]]) { const x = await ruf(w, m, pfad, o); r.push(x.status + " " + x.text); }
  }
  eq("Speicher gestört: 500 ohne Einzelheiten", r, Array(12).fill('500 {"error":"Fehler"}'));
  w.speicher.get = heil;
  eq("danach wieder normal, nichts verändert", [(await lies(w, "privat", K1)).j.inhalt, w.m.has("pause:privat")], [{ v: 1, ct: "erfunden-privat" }, false]);
});

// ---------- Fehlversuche je Anschluss
await teil("Fehlversuche je Anschluss", async () => {
  const w = welt(); uhr = T("2026-12-08T11:00:00Z");
  await ablegen(w, "privat", { p: marke(K1) });
  const t0 = uhr, reste = [];
  for (let i = 1; i <= 5; i++) { const r = await lies(w, "privat", falsch(i), { ip: fremd(1) }); reste.push([r.status, r.j.error, r.j.rest]); uhr += MIN; }
  eq("fünf falsche Schlüssel: der Rest zählt herunter", reste, [4, 3, 2, 1, 0].map(rest => [401, "Zugang falsch", rest]));
  let r = await lies(w, "privat", falsch(6), { ip: fremd(1) });
  eq("sechster Versuch: gesperrt bis 15 min nach dem ersten", [r.status, r.j], [429, { error: "gesperrt", bis: t0 + 15 * MIN }]);
  eq("gesperrt ist auch der richtige Schlüssel", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(1) }), 429);
  eq("… und Pause und eigene Daten", [await st(w, "GET", "/pause/privat", { key: K1, ip: fremd(1) }), await st(w, "GET", "/eigen/privat", { key: K1, ip: fremd(1) })], [429, 429]);
  eq("ein anderer Anschluss ist frei", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(2) }), 200);
  w.neustart();
  eq("Sperre übersteht das Entladen des Speicher-Dienstes", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(1) }), 429);
  uhr = t0 + 15 * MIN - 1;
  eq("kurz vor Ablauf noch gesperrt", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(1) }), 429);
  uhr = t0 + 15 * MIN + 1;
  eq("nach 15 min wieder frei", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(1) }), 200);
  eq("… mit wieder fünf Versuchen", (await lies(w, "privat", falsch(7), { ip: fremd(1) })).j.rest, 4);
  // derselbe falsche Schlüssel noch einmal ist kein neuer Rateversuch (und kein Schreibvorgang)
  r = await lies(w, "privat", falsch(8), { ip: fremd(3) });
  const n0 = w.schreiben; reste.length = 0;
  for (let i = 0; i < 8; i++) reste.push((await lies(w, "privat", falsch(8), { ip: fremd(3) })).j.rest);
  eq("derselbe falsche Schlüssel zählt nur einmal", [r.j.rest, reste, w.schreiben - n0], [4, Array(8).fill(4), 0]);
  // Treffer löscht die Fehlversuche nicht, spart aber Schreibvorgänge
  eq("ein Treffer setzt die Fehlversuche nicht zurück", [await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(3) }), (await lies(w, "privat", falsch(9), { ip: fremd(3) })).j.rest], [200, 3]);
  const n1 = w.schreiben; await lies(w, "privat", K1, { ip: fremd(3) }); await lies(w, "privat", K1, { ip: fremd(3) });
  eq("wiederholter Treffer schreibt nichts", w.schreiben - n1, 0);
  // Fehlversuche an Pause und eigenen Daten zählen auf denselben Anschluss
  reste.length = 0;
  for (const [m, pfad, body] of [["GET", "/pause/privat"], ["PUT", "/pause/privat", { bis: null }], ["GET", "/eigen/privat"], ["PUT", "/eigen/privat", { daten: null, vorher: null }], ["GET", "/blob/privat"], ["GET", "/blob/privat"]]) {
    r = await ruf(w, m, pfad, { key: falsch(20 + reste.length), ip: fremd(4), body }); reste.push(r.status + " " + (r.j.rest ?? r.j.error));
  }
  eq("Pause, eigene Daten und Lesen teilen sich die Versuche", reste, ["401 4", "401 3", "401 2", "401 1", "401 0", "429 gesperrt"]);
  eq("falscher Schlüssel setzt keine Pause und speichert nichts", [w.m.has("pause:privat"), w.m.has("eigen:privat")], [false, false]);
  // IPv6: ein ganzer Anschluss (/64) zählt als eine Adresse
  reste.length = 0;
  for (const ip of ["2001:db8:1:2::1", "2001:db8:1:2:aaaa:bbbb:cccc:1", "2001:db8:1:2::ffff", "2001:0db8:0001:0002:1:2:3:4", "2001:db8:1:2:9::"]) reste.push((await lies(w, "privat", falsch(30 + reste.length), { ip })).j.rest);
  eq("IPv6: Adressen eines Anschlusses zählen zusammen", [reste, await st(w, "GET", "/blob/privat", { key: K1, ip: "2001:db8:1:2::77" })], [[4, 3, 2, 1, 0], 429]);
  eq("IPv6: der Nachbaranschluss ist frei", [await st(w, "GET", "/blob/privat", { key: K1, ip: "2001:db8:1:3::1" }), (await lies(w, "privat", falsch(40), { ip: "2001:db8:1:3::2" })).j.rest], [200, 4]);
  // gleichzeitige Anfragen unterlaufen die Zählung nicht
  const gleichzeitig = (await Promise.all(Array.from({ length: 20 }, (_, i) => lies(w, "privat", falsch(50 + i), { ip: fremd(5) })))).map(x => x.status).sort();
  eq("20 gleichzeitige Rateversuche: fünf geprüft, der Rest gesperrt", gleichzeitig, [...Array(5).fill(401), ...Array(15).fill(429)]);
  // Einträge einer früheren Fassung mit Adresse im Klartext: beim nächsten Zugriff auf Marken umgestellt, Sperre und Freistellung bleiben
  const v = welt(); await ablegen(v, "privat", { p: marke(K1) });
  v.m.set("rl", { ip: { [fremd(6)]: { n: 5, t: uhr } }, ok: { ["privat:" + marke(K1).slice(0, 8) + "|" + HEIM]: uhr, [HEIM]: uhr }, alle: { n: 5, t: uhr }, sperre: uhr + STD });
  eq("frühere Fassung: gesperrte Adresse bleibt gesperrt, das Zuhause frei, Unbekannte gesperrt", [await st(v, "GET", "/blob/privat", { key: K1, ip: fremd(6) }), await st(v, "GET", "/blob/privat", { key: K1 }), await st(v, "GET", "/blob/privat", { key: K1, ip: fremd(7) })], [429, 200, 429]);
  eq("… und die Adressen stehen danach nicht mehr im Speicher", /198\.51\.100|203\.0\.113/.test(JSON.stringify(v.m.get("rl"))), false);
  // gespeichert wird nie die Adresse selbst, nur eine Marke
  const rl = JSON.stringify(w.m.get("rl"));
  eq("im Speicher: Marken statt Adressen", [/198\.51\.100|203\.0\.113|2001:db8/.test(rl), Object.keys(w.m.get("rl").ip).every(k => /^h[0-9a-f]{32}$/.test(k))], [false, true]);
});

// ---------- allgemeine Sperre nach vielen Fehlversuchen von überall; Zuhause und bekannte Geräte bleiben frei
const sturm = async (w, name, ab, anzahl = 30) => {   // Fehlversuche von fremden Anschlüssen, je fünf
  const s = [];
  for (let i = 0; i < anzahl; i++) s.push(await st(w, "GET", "/blob/" + name, { key: falsch(1000 + ab * 10 + i), ip: fremd(ab + Math.floor(i / 5)) }));
  return s;
};
await teil("allgemeine Sperre", async () => {
  const w = welt(); uhr = T("2026-12-08T12:00:00Z");
  await ablegen(w, "privat", { p: marke(K1) });
  await ablegen(w, "kater", { p: marke(K1), k: marke(K2) });
  const KURZ = GERAET.slice(1), GROSS = GERAET.toUpperCase();   // unbrauchbare Gerätekennungen
  eq("Zuhause meldet sich an (Adresse und Gerät)", [await st(w, "GET", "/blob/privat", { key: K1, geraet: GERAET }), await st(w, "GET", "/blob/kater", { key: K1, geraet: GERAET }),
    await st(w, "GET", "/blob/privat", { key: K1, geraet: KURZ, ip: fremd(90) }), await st(w, "GET", "/blob/privat", { key: K1, geraet: GROSS, ip: fremd(90) })], [200, 200, 200, 200]);
  uhr += 10 * MIN;
  eq("30 Fehlversuche von sechs Anschlüssen", await sturm(w, "privat", 10), Array(30).fill(401));
  const bis = uhr + STD;
  let r = await lies(w, "privat", K1, { ip: fremd(50) });
  eq("danach: Unbekannte eine Stunde gesperrt, auch mit richtigem Schlüssel", [r.status, r.j], [429, { error: "gesperrt", bis }]);
  eq("… an allen Ablagen und für Pause und eigene Daten", [await st(w, "GET", "/blob/kater", { key: K2, ip: fremd(51) }), await st(w, "GET", "/pause/privat", { key: K1, ip: fremd(51) }), await st(w, "PUT", "/eigen/privat", { key: K1, ip: fremd(51), body: {} })], [429, 429, 429]);
  eq("das Zuhause bleibt frei", [await st(w, "GET", "/blob/privat", { key: K1 }), await st(w, "GET", "/pause/privat", { key: K1 }), await st(w, "GET", "/eigen/privat", { key: K1 })], [200, 200, 200]);
  eq("ein bekanntes Gerät bleibt frei, auch an fremder Adresse", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(52), geraet: GERAET }), 200);
  eq("fremdes Gerät, unbrauchbare Kennung: gesperrt", [await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(53), geraet: "f".repeat(32) }), await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(54), geraet: KURZ }),
    await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(55), geraet: GROSS })], [429, 429, 429]);
  eq("Ablage mit zwei Zugängen: keine Freistellung, auch nicht zuhause", await st(w, "GET", "/blob/kater", { key: K1, geraet: GERAET }), 429);
  eq("der Datenabgleich bleibt frei", [await st(w, "GET", "/stand/privat", { upload: UPLOAD, ip: fremd(56) }), await st(w, "GET", "/pause/privat", { upload: UPLOAD, ip: fremd(56) })], [200, 200]);
  w.neustart(); uhr = bis - 1;
  eq("kurz vor Ablauf noch gesperrt (auch nach Entladen)", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(57) }), 429);
  uhr = bis + 1;
  eq("nach einer Stunde wieder frei", [await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(57) }), await st(w, "GET", "/blob/kater", { key: K2, ip: fremd(58) })], [200, 200]);
  // Freistellungen verfallen nach 30 Tagen ohne Anmeldung
  for (const [tage, soll] of [[29, 200], [31, 429]]) {
    const x = welt(); uhr = T("2026-12-08T12:00:00Z");
    await ablegen(x, "privat", { p: marke(K1) });
    await lies(x, "privat", K1, { geraet: GERAET });
    uhr += tage * TAG;
    await sturm(x, "privat", 10);
    eq("Anmeldung vor " + tage + " Tagen, allgemeine Sperre: Zuhause / bekanntes Gerät anderswo", [await st(x, "GET", "/blob/privat", { key: K1 }), await st(x, "GET", "/blob/privat", { key: K1, ip: fremd(70), geraet: GERAET })], [soll, soll]);
  }
  // 29 Fehlversuche sperren noch nicht
  const v = welt(); await ablegen(v, "privat", { p: marke(K1) });
  await sturm(v, "privat", 10, 29);
  eq("29 Fehlversuche: Unbekannte noch frei", await st(v, "GET", "/blob/privat", { key: K1, ip: fremd(50) }), 200);
});
await teil("Tagesgrenzen", async () => {
  // höchstens 100 Fehlversuche am Tag, auch über viele Anschlüsse und Stunden verteilt
  const w = welt(); uhr = T("2026-12-08T00:30:00Z");
  await ablegen(w, "privat", { p: marke(K1) });
  const t0 = uhr, alle = [];
  for (let runde = 0; runde < 4; runde++) { alle.push(...await sturm(w, "privat", 10 + runde * 10, runde < 3 ? 30 : 10)); if (runde < 3) uhr += STD + 1; }
  eq("100 Fehlversuche über gut drei Stunden", [alle.length, alle.every(x => x === 401)], [100, true]);
  let r = await lies(w, "privat", K1, { ip: fremd(80) });
  eq("danach gesperrt bis zum Ende der 24 Stunden", [r.status, r.j], [429, { error: "gesperrt", bis: t0 + TAG }]);
  uhr = t0 + TAG - 1;
  eq("kurz davor noch gesperrt", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(81) }), 429);
  uhr = t0 + TAG + 1;
  eq("am nächsten Tag wieder frei", await st(w, "GET", "/blob/privat", { key: K1, ip: fremd(81) }), 200);
  // Freigestellte (Zuhause): je Ablage höchstens 20 verschiedene Fehlversuche in 24 h
  const v = welt(); uhr = T("2026-12-08T08:00:00Z");
  await ablegen(v, "privat", { p: marke(K1) });
  eq("Zuhause meldet sich an", await st(v, "GET", "/blob/privat", { key: K1 }), 200);
  uhr += MIN; const t1 = uhr; alle.length = 0;
  for (let runde = 0; runde < 4; runde++) { for (let i = 0; i < 5; i++) alle.push((await lies(v, "privat", falsch(2000 + runde * 5 + i))).j.rest); uhr += 15 * MIN + 1; }
  eq("zuhause 20 Fehlversuche in vier Viertelstunden", alle, [4, 3, 2, 1, 0, 4, 3, 2, 1, 0, 4, 3, 2, 1, 0, 4, 3, 2, 1, 0]);
  r = await lies(v, "privat", K1);
  eq("danach ist auch das Zuhause gesperrt, 24 h ab dem ersten", [r.status, r.j], [429, { error: "gesperrt", bis: t1 + TAG }]);
  eq("ein anderer Anschluss ist davon nicht betroffen", await st(v, "GET", "/blob/privat", { key: K1, ip: fremd(82) }), 200);
  uhr = t1 + TAG - 1;
  eq("kurz vor Ablauf noch gesperrt", await st(v, "GET", "/blob/privat", { key: K1 }), 429);
  uhr = t1 + TAG + 1;
  eq("nach 24 h wieder frei", await st(v, "GET", "/blob/privat", { key: K1 }), 200);
});
await teil("PIN-Wechsel", async () => {
  // Zuhause war der vorige Zugang richtig: Es darf den neuen trotz allgemeiner Sperre versuchen – 7 Tage lang, nur die Adresse
  for (const [tage, soll] of [[1, 200], [6, 200], [8, 429]]) {
    const w = welt(); uhr = T("2026-12-08T14:00:00Z");
    await ablegen(w, "privat", { p: marke(K1) });
    await ablegen(w, "kalender", { k: marke(K2) });
    await lies(w, "privat", K1, { geraet: GERAET });
    uhr += tage * TAG;
    await ablegen(w, "privat", { p: marke(K3) });   // neue PIN
    await sturm(w, "privat", 10);
    const name = "PIN vor " + tage + " Tagen gewechselt, allgemeine Sperre: ";
    eq(name + "Unbekannte gesperrt", await st(w, "GET", "/blob/privat", { key: K3, ip: fremd(60) }), 429);
    eq(name + "bekanntes Gerät an fremder Adresse (Freistellung hing am alten Zugang)", await st(w, "GET", "/blob/privat", { key: K3, ip: fremd(61), geraet: GERAET }), 429);
    eq(name + "Zuhause ohne den Kalender je gelesen zu haben", await st(w, "GET", "/blob/kalender", { key: K2 }), 429);
    eq(name + "Zuhause mit neuer PIN", await st(w, "GET", "/blob/privat", { key: K3 }), soll);
    if (soll === 200) eq(name + "die alte PIN gilt nicht mehr", (await lies(w, "privat", K1)).j, { error: "Zugang falsch", rest: 4 });
  }
});

// ---------- Pause des Dienstabrufs
await teil("Pause", async () => {
  const w = welt(); uhr = T("2026-12-08T15:00:00Z");
  eq("ohne Dienste keine Pause: 404", (await ruf(w, "GET", "/pause/privat", { key: K1 })).j, { error: "leer" });
  await ablegen(w, "privat", { p: marke(K1), n: marke(K3) });
  eq("keine Pause", (await ruf(w, "GET", "/pause/privat", { key: K1 })).j, { pause: null });
  let r = await ruf(w, "PUT", "/pause/privat", { key: K1, body: { bis: null } });
  eq("Pause bis zum Fortsetzen", [r.status, r.j], [200, { pause: { seit: uhr, bis: null } }]);
  eq("gespeichert wird nur seit/bis", w.m.get("pause:privat"), { seit: uhr, bis: null });
  const seit = uhr; uhr += STD;
  eq("gelesen von der Seite (jeder Zugang der Dienste) und vom Datenabgleich", [(await ruf(w, "GET", "/pause/privat", { key: K3 })).j, (await ruf(w, "GET", "/pause/privat", { upload: UPLOAD })).j], [{ pause: { seit, bis: null } }, { pause: { seit, bis: null } }]);
  r = await ruf(w, "PUT", "/pause/privat", { key: K1, body: { aus: true } });
  eq("Pause beenden", [r.status, r.j, w.m.has("pause:privat")], [200, { pause: null }, false]);
  const ende = uhr + 3 * TAG;
  r = await ruf(w, "PUT", "/pause/privat", { key: K1, body: { bis: ende } });
  eq("Pause bis zu einem Zeitpunkt", r.j, { pause: { seit: uhr, bis: ende } });
  uhr = ende - 1;
  eq("kurz vor dem Ende noch Pause", (await ruf(w, "GET", "/pause/privat", { upload: UPLOAD })).j.pause?.bis, ende);
  uhr = ende;
  eq("abgelaufen: keine Pause mehr, Eintrag gelöscht", [(await ruf(w, "GET", "/pause/privat", { upload: UPLOAD })).j, w.m.has("pause:privat")], [{ pause: null }, false]);
  // nur genau zwei Formen; Ende in der Zukunft, höchstens 401 Tage
  const form = [];
  for (const body of ["kein JSON", "null", "[]", "7", {}, { aus: false }, { aus: true, bis: null }, { bis: null, grund: "krank" }, { ende: uhr + TAG }, { bis: uhr }, { bis: uhr - 1 }, { bis: uhr + 401 * TAG + 1 }, { bis: "morgen" }, { bis: true }]) {
    r = await ruf(w, "PUT", "/pause/privat", { key: K1, body }); form.push(r.status + " " + r.j.error);
  }
  eq("ungültige Pause wird abgelehnt", form, ["400 kein JSON", ...Array(8).fill("400 unbekannt"), ...Array(5).fill("400 Ende ungültig")]);
  eq("… und nichts gespeichert", w.m.has("pause:privat"), false);
  eq("längstes Ende: 401 Tage", (await ruf(w, "PUT", "/pause/privat", { key: K1, body: { bis: uhr + 401 * TAG } })).status, 200);
  await ruf(w, "PUT", "/pause/privat", { key: K1, body: { aus: true } });
  // Zugang
  eq("Pause ohne/mit unsinnigem Schlüssel: 401", [await st(w, "GET", "/pause/privat"), await st(w, "PUT", "/pause/privat", { key: "abc", body: { bis: null } })], [401, 401]);
  eq("der Datenabgleich setzt keine Pause", [(await ruf(w, "PUT", "/pause/privat", { upload: UPLOAD, body: { bis: null } })).status, w.m.has("pause:privat")], [401, false]);
  r = await ruf(w, "PUT", "/pause/privat", { key: K2, body: { bis: null }, ip: fremd(230) });
  eq("falscher Schlüssel: 401 mit Rest, keine Pause", [r.status, r.j, w.m.has("pause:privat")], [401, { error: "Zugang falsch", rest: 4 }, false]);
  // Größe: höchstens 500 Byte – nach Längenangabe (ohne den Speicher-Dienst zu wecken) und nach tatsächlicher Länge
  const n0 = w.rufe, voll = n => '{"bis":null}' + " ".repeat(n - 12);
  eq("angekündigt zu groß: 413 schon vorn", [await st(w, "PUT", "/pause/privat", { key: K1, body: { bis: null }, kopf: { "Content-Length": "501" } }), await st(w, "PUT", "/pause/privat", { body: "x", kopf: { "Content-Length": "abc" } }), w.rufe - n0], [413, 413, 0]);
  eq("tatsächlich zu groß (ohne Längenangabe): 413", [await st(w, "PUT", "/pause/privat", { key: K1, body: voll(501) }), await st(w, "PUT", "/pause/privat", { key: K1, body: "ä".repeat(251) }), w.m.has("pause:privat")], [413, 413, false]);
  eq("genau 500 Byte gehen", [await st(w, "PUT", "/pause/privat", { key: K1, body: voll(500), kopf: { "Content-Length": "500" } }), w.m.get("pause:privat")?.bis], [200, null]);
});

// ---------- eigene Daten der Seite (im Browser verschlüsselt – geprüft wird nur die Hülle)
const b64 = n => Buffer.alloc(n, 7).toString("base64");
const huelle = (o = {}) => ({ v: 1, kdf: "PBKDF2-SHA256", iter: 600_000, salt: b64(16), iv: b64(12), ct: b64(40), ...o });
await teil("eigene Daten", async () => {
  const w = welt(); uhr = T("2026-12-08T16:00:00Z");
  eq("ohne Dienste keine eigenen Daten: 404", (await ruf(w, "GET", "/eigen/privat", { key: K1 })).j, { error: "leer" });
  await ablegen(w, "privat", { p: marke(K1) });
  eq("noch nichts gespeichert", (await ruf(w, "GET", "/eigen/privat", { key: K1 })).j, { stand: null, daten: null });
  let r = await ruf(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle(), vorher: null } });
  const s1 = uhr;
  eq("erstes Speichern", [r.status, r.j], [200, { stand: s1 }]);
  eq("gelesen", (await ruf(w, "GET", "/eigen/privat", { key: K1 })).j, { stand: s1, daten: huelle() });
  // zwei Geräte: geschrieben wird nur auf den zuletzt gelesenen Stand
  r = await ruf(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle({ ct: b64(50) }), vorher: null } });
  eq("veralteter Stand: 409 mit dem aktuellen, nichts überschrieben", [r.status, r.j, w.m.get("eigen:privat").daten.ct], [409, { stand: s1 }, b64(40)]);
  r = await ruf(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle({ ct: b64(50) }), vorher: s1 } });
  eq("auf den aktuellen Stand: gespeichert, Stand steigt streng", [r.status, r.j], [200, { stand: s1 + 1 }]);
  uhr += MIN;
  r = await ruf(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle({ ct: b64(60), iter: 2_000_000 }), vorher: s1 + 1 } });
  eq("später: Stand ist der Zeitpunkt", r.j, { stand: uhr });
  const s3 = uhr;
  eq("gespeichert: saubere Hülle, Stand, Schreibzeiten", w.m.get("eigen:privat"), { daten: huelle({ ct: b64(60), iter: 2_000_000 }), stand: s3, w: [s1, s1, s3] });
  // Form
  const form = [];
  for (const body of ["kein JSON", "null", "[]", {}, { daten: huelle() }, { vorher: s3 }, { daten: huelle(), vorher: s3, mehr: 1 },
    ...[{ v: 2 }, { kdf: "PBKDF2" }, { iter: 599_999 }, { iter: 2_000_001 }, { iter: 600_000.5 }, { iter: "600000" }, { salt: b64(15) }, { salt: b64(17) }, { iv: b64(16) }, { ct: b64(16) }, { ct: "kein base64!" }, { ct: b64(40).slice(1) }, { mehr: 1 }]
      .map(o => ({ daten: huelle(o), vorher: s3 })), { daten: (({ ct, ...x }) => x)(huelle()), vorher: s3 }, { daten: "Text", vorher: s3 }, { daten: null, vorher: s3 }, { daten: [huelle()], vorher: s3 },
    { daten: huelle(), vorher: -1 }, { daten: huelle(), vorher: 1.5 }, { daten: huelle(), vorher: String(s3) }]) {
    r = await ruf(w, "PUT", "/eigen/privat", { key: K1, body }); form.push(r.status + " " + r.j.error);
  }
  eq("ungültige eigene Daten werden abgelehnt", form, ["400 kein JSON", ...Array(6).fill("400 unbekannt"), ...Array(17).fill("400 Inhalt ungültig"), ...Array(3).fill("400 Stand ungültig")]);
  eq("… und der Stand bleibt", (await ruf(w, "GET", "/eigen/privat", { key: K1 })).j.stand, s3);
  eq("kleinste Hülle (17 Byte Chiffrat) geht", (await ruf(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle({ ct: b64(17) }), vorher: s3 } })).j, { stand: s3 + 1 });
  // Zugang
  eq("ohne/unsinniger Schlüssel, nur Schreibschlüssel: 401", [await st(w, "GET", "/eigen/privat"), await st(w, "GET", "/eigen/privat", { key: "abc" }), await st(w, "GET", "/eigen/privat", { upload: UPLOAD }),
    await st(w, "PUT", "/eigen/privat", { upload: UPLOAD, body: { daten: huelle(), vorher: s3 + 1 } })], [401, 401, 401, 401]);
  r = await ruf(w, "GET", "/eigen/privat", { key: K2, ip: fremd(240) });
  eq("falscher Schlüssel: 401 mit Rest, ohne Inhalt", [r.status, r.j], [401, { error: "Zugang falsch", rest: 4 }]);
  await ablegen(w, "privat", { p: marke(K1) }, { v: 1, ct: "neue Dienste" });
  eq("der Datenabgleich berührt die eigenen Daten nicht", (await ruf(w, "GET", "/eigen/privat", { key: K1 })).j.stand, s3 + 1);
  // Größe: höchstens 8192 Byte
  const n0 = w.rufe, voll = (n, vorher) => { const s = JSON.stringify({ daten: huelle({ ct: b64(3000) }), vorher }); return s + " ".repeat(n - s.length); };
  eq("angekündigt zu groß: 413 schon vorn", [await st(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle(), vorher: s3 + 1 }, kopf: { "Content-Length": "8193" } }), w.rufe - n0], [413, 0]);
  eq("tatsächlich zu groß (ohne Längenangabe): 413", [await st(w, "PUT", "/eigen/privat", { key: K1, body: voll(8193, s3 + 1) }), (await ruf(w, "GET", "/eigen/privat", { key: K1 })).j.stand], [413, s3 + 1]);
  r = await ruf(w, "PUT", "/eigen/privat", { key: K1, body: voll(8192, s3 + 1), kopf: { "Content-Length": "8192" } });
  eq("genau 8192 Byte gehen", [r.status, r.j], [200, { stand: s3 + 2 }]);
});
await teil("eigene Daten: höchstens 120 Schreibvorgänge je Stunde", async () => {
  const w = welt(); uhr = T("2026-12-08T17:00:00Z");
  await ablegen(w, "privat", { p: marke(K1) });
  const t0 = uhr, status = [];
  let stand = null;
  for (let i = 0; i < 120; i++) { const r = await ruf(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle(), vorher: stand } }); status.push(r.status); stand = r.j.stand; if (i === 59) uhr += 30 * MIN; }
  eq("120 Schreibvorgänge in einer Stunde gehen", [status.every(x => x === 200), status.length], [true, 120]);
  let r = await ruf(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle({ ct: b64(41) }), vorher: stand } });
  eq("der 121. nicht: 429 bis eine Stunde nach dem ersten", [r.status, r.j], [429, { error: "zu oft", bis: t0 + STD }]);
  eq("Lesen geht weiter, nichts überschrieben", (await ruf(w, "GET", "/eigen/privat", { key: K1 })).j, { stand, daten: huelle() });
  uhr = t0 + STD - 1;
  eq("kurz vor Ablauf noch gebremst", await st(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle(), vorher: stand } }), 429);
  uhr = t0 + STD;
  eq("nach einer Stunde wieder: die ersten 60 sind verfallen", await st(w, "PUT", "/eigen/privat", { key: K1, body: { daten: huelle(), vorher: stand } }), 200);
  eq("gemerkt bleiben nur die Schreibzeiten der letzten Stunde", w.m.get("eigen:privat").w.length, 61);
});

// ---------- Zeitgeber: Wann wird was bei GitHub angestoßen?
const ZEITPLAN = "8,23,38,53 4-22 * * *", ZAEHLER = "*/5 * * * *";
await teil("Zeitgeber", async () => {
  const w = welt(); uhr = T("2026-12-13T03:17:00Z");   // die Uhr des Rechners (ein Sonntag) zählt nicht – nur die Zeit des Auftrags
  let status = () => 204;
  netz.github = a => antwort(status(a), null);
  const lauf = async (zeit, { env = w.env, cron = ZEITPLAN } = {}) => {
    const von = netz.anfragen.length, log = meldungen.length;
    let fehler = null;
    try { await dienst.scheduled({ cron, ...(zeit ? { scheduledTime: T(zeit) } : {}) }, env, {}); } catch (e) { fehler = e.message; }
    const rufe = netz.anfragen.slice(von);
    return { rufe, fehler, log: meldungen.slice(log), kurz: rufe.map(x => x.url.split("/workflows/")[1].replace("/dispatches", "") + ":" + JSON.parse(x.body).inputs.anlass).join(" ") };
  };
  const a = await lauf("2026-12-10T10:23:00Z");
  eq(":23 stößt den Datenabgleich an (anlass zeitplan), genau einmal", [a.kurz, a.fehler, a.log], ["update.yml:zeitplan", null, ["Datenabgleich angestoßen"]]);
  const x = a.rufe[0];
  eq("Anstoß: Ziel, Methode, Körper", [x.url, x.methode, JSON.parse(x.body)], ["https://api.github.com/repos/jemand/projekt/actions/workflows/update.yml/dispatches", "POST", { ref: "main", inputs: { anlass: "zeitplan" } }]);
  eq("Anstoß: Kopfzeilen", [x.kopf.authorization, x.kopf.accept, x.kopf["x-github-api-version"], !!x.kopf["user-agent"], x.kopf["content-type"]], ["Bearer " + TOKEN, "application/vnd.github+json", "2022-11-28", true, "application/json"]);
  const viertel = [];
  for (const m of ["08", "38", "53"]) { const l = await lauf(`2026-12-10T10:${m}:00Z`); viertel.push(l.kurz + "|" + l.log.join()); }
  eq(":08, :38, :53 nur zählen", viertel, Array(3).fill("update.yml:zaehlen|Zählung angestoßen"));
  eq("erste und letzte Stunde des Zeitplans", [(await lauf("2026-12-10T04:08:00Z")).kurz, (await lauf("2026-12-10T04:23:00Z")).kurz, (await lauf("2026-12-10T22:23:00Z")).kurz, (await lauf("2026-12-10T22:53:00Z")).kurz],
    ["update.yml:zaehlen", "update.yml:zeitplan", "update.yml:zeitplan", "update.yml:zaehlen"]);
  eq("Start etwas nach :23 gilt als :23", [(await lauf("2026-12-10T10:23:40Z")).kurz, (await lauf("2026-12-10T10:25:10Z")).kurz], ["update.yml:zeitplan", "update.yml:zeitplan"]);
  // montags 4:23 Weltzeit zusätzlich der Soll-Fahrplan der S4
  const fr = await lauf("2026-12-14T04:23:00Z");
  eq("Montag 4:23: Fahrplan und Datenabgleich", [fr.kurz, fr.log], ["fahrplan.yml:zeitplan update.yml:zeitplan", ["Fahrplan angestoßen", "Datenabgleich angestoßen"]]);
  eq("Fahrplan: gleiches Projekt, gleicher Zweig", [fr.rufe[0].url, JSON.parse(fr.rufe[0].body).ref], ["https://api.github.com/repos/jemand/projekt/actions/workflows/fahrplan.yml/dispatches", "main"]);
  const keinF = [];
  for (const zeit of ["2026-12-14T04:08:00Z", "2026-12-14T04:38:00Z", "2026-12-14T05:23:00Z", "2026-12-13T04:23:00Z", "2026-12-15T04:23:00Z", "2026-12-14T09:23:00Z"]) keinF.push((await lauf(zeit)).kurz);
  eq("sonst kein Fahrplan (Montag andere Zeiten, Sonntag, Dienstag)", keinF, ["update.yml:zaehlen", "update.yml:zaehlen", "update.yml:zeitplan", "update.yml:zeitplan", "update.yml:zeitplan", "selbsttest.yml:zeitplan update.yml:zeitplan"]);
  {
    const zone = process.env.TZ, inZone = [];
    try { for (const tz of ["Pacific/Auckland", "America/Los_Angeles"]) { process.env.TZ = tz; inZone.push((await lauf("2026-12-14T04:23:00Z")).kurz); } }
    finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
    eq("Fahrplan: Zeitzone des Rechners egal", inZone, Array(2).fill("fahrplan.yml:zeitplan update.yml:zeitplan"));
  }
  // montags 9:23 Weltzeit zusätzlich der Selbsttest
  const mo = await lauf("2026-12-14T09:23:00Z");
  eq("Montag 9:23: Selbsttest und Datenabgleich", [mo.kurz, mo.log], ["selbsttest.yml:zeitplan update.yml:zeitplan", ["Selbsttest angestoßen", "Datenabgleich angestoßen"]]);
  eq("Selbsttest: gleiches Projekt, gleicher Zweig", [mo.rufe[0].url, JSON.parse(mo.rufe[0].body).ref], ["https://api.github.com/repos/jemand/projekt/actions/workflows/selbsttest.yml/dispatches", "main"]);
  const kein = [];
  for (const zeit of ["2026-12-14T09:08:00Z", "2026-12-14T09:38:00Z", "2026-12-14T09:53:00Z", "2026-12-14T08:23:00Z", "2026-12-14T10:23:00Z", "2026-12-13T09:23:00Z", "2026-12-15T09:23:00Z", "2026-12-14T21:23:00Z"]) kein.push((await lauf(zeit)).kurz);
  eq("sonst kein Selbsttest (Montag andere Zeiten, Sonntag, Dienstag)", kein, ["update.yml:zaehlen", "update.yml:zaehlen", "update.yml:zaehlen", "update.yml:zeitplan", "update.yml:zeitplan", "update.yml:zeitplan", "update.yml:zeitplan", "update.yml:zeitplan"]);
  // die Zeitzone des Rechners spielt keine Rolle (zweite Zeit: Montag 9:23 nach der Ortszeit dort)
  const zone = process.env.TZ, inZone = [];
  try {
    for (const [tz, dort] of [["Pacific/Auckland", "2026-12-13T20:23:00Z"], ["America/Los_Angeles", "2026-12-14T17:23:00Z"], ["Europe/Berlin", "2026-12-14T08:23:00Z"]]) {
      process.env.TZ = tz; inZone.push((await lauf("2026-12-14T09:23:00Z")).kurz + " | " + (await lauf(dort)).kurz);
    }
  } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
  eq("Zeitzone des Rechners egal: Selbsttest nur Montag 9:23 Weltzeit", inZone, Array(3).fill("selbsttest.yml:zeitplan update.yml:zeitplan | update.yml:zeitplan"));
  // ohne Zeit im Auftrag gilt die Uhr
  uhr = T("2026-12-14T09:23:05Z"); const u1 = await lauf(null);
  uhr = T("2026-12-14T09:38:05Z"); const u2 = await lauf(null);
  eq("ohne Zeit im Auftrag: die Uhr entscheidet", [u1.kurz, u2.kurz], ["selbsttest.yml:zeitplan update.yml:zeitplan", "update.yml:zaehlen"]);
  uhr = T("2026-12-13T03:17:00Z");
  // GitHub lehnt ab
  status = () => 401;
  const f1 = await lauf("2026-12-10T11:23:00Z"), f2 = await lauf("2026-12-10T11:38:00Z");
  eq("GitHub lehnt ab: Lauf endet als Fehler (Abgleich)", [f1.fehler, f1.kurz, f1.log], ["Anstoß gescheitert (401)", "update.yml:zeitplan", []]);
  eq("GitHub lehnt ab: Lauf endet als Fehler (Zählung)", [f2.fehler, f2.kurz, f2.log], ["Anstoß der Zählung gescheitert (401)", "update.yml:zaehlen", []]);
  status = () => 503;
  eq("GitHub gestört: Fehler mit Status", (await lauf("2026-12-10T12:23:00Z")).fehler, "Anstoß gescheitert (503)");
  // Selbsttest scheitert: Der Datenabgleich wird trotzdem angestoßen
  status = y => (y.url.includes("selbsttest") ? 401 : 204);
  const s1 = await lauf("2026-12-14T09:23:00Z");
  eq("Selbsttest abgelehnt: Abgleich läuft trotzdem", [s1.kurz, s1.fehler, s1.log], ["selbsttest.yml:zeitplan update.yml:zeitplan", null, ["Selbsttest-Anstoß gescheitert (401)", "Datenabgleich angestoßen"]]);
  status = y => { if (y.url.includes("selbsttest")) throw new Error("kein Netz"); return 204; };
  const s2 = await lauf("2026-12-14T09:23:00Z");
  eq("Selbsttest ohne Netz: Abgleich läuft trotzdem", [s2.kurz, s2.fehler, s2.log], ["selbsttest.yml:zeitplan update.yml:zeitplan", null, ["Selbsttest-Anstoß gescheitert", "Datenabgleich angestoßen"]]);
  status = y => (y.url.includes("fahrplan") ? 422 : 204);
  const s3 = await lauf("2026-12-14T04:23:00Z");
  eq("Fahrplan abgelehnt: Abgleich läuft trotzdem", [s3.kurz, s3.fehler, s3.log], ["fahrplan.yml:zeitplan update.yml:zeitplan", null, ["Fahrplan-Anstoß gescheitert (422)", "Datenabgleich angestoßen"]]);
  status = y => { if (y.url.includes("fahrplan")) throw new Error("kein Netz"); return 204; };
  const s4 = await lauf("2026-12-14T04:23:00Z");
  eq("Fahrplan ohne Netz: Abgleich läuft trotzdem", [s4.kurz, s4.fehler, s4.log], ["fahrplan.yml:zeitplan update.yml:zeitplan", null, ["Fahrplan-Anstoß gescheitert", "Datenabgleich angestoßen"]]);
  status = () => { throw new Error("kein Netz"); };
  eq("Abgleich ohne Netz: Lauf endet als Fehler", (await lauf("2026-12-10T13:23:00Z")).fehler, "kein Netz");
  status = () => 204;
  // nicht eingerichtet: kein Anstoß, kein Fehler
  const ohne = [];
  for (const env of [{ ANSTOSS_TOKEN: undefined }, { ANSTOSS_TOKEN: "" }, { ANSTOSS_REPO: undefined }, { ANSTOSS_REPO: "" }, { ANSTOSS_REPO: "nur-ein-name" }, { ANSTOSS_REPO: "a/b/c" }, { ANSTOSS_REPO: "jemand/pro jekt" },
    { ANSTOSS_REPO: "jemand/projekt?x=1" }, { ANSTOSS_REPO: "jemand/projekt#x" }, { ANSTOSS_REPO: "https://boese.example.com/a" }, { ANSTOSS_REPO: "jemand@boese.example.com/a" }, { ANSTOSS_REPO: "jemand\\projekt" }])
    for (const zeit of ["2026-12-14T09:23:00Z", "2026-12-10T10:38:00Z"]) { const l = await lauf(zeit, { env: { ...w.env, ...env } }); ohne.push(l.rufe.length + "|" + l.fehler + "|" + l.log.join()); }
  eq("ohne Schlüssel oder ohne brauchbares Projekt: kein Anstoß, kein Fehler", ohne, Array(24).fill("0|null|Anstoß nicht eingerichtet"));
  // Ziel ist immer nur GitHub, das eingestellte Projekt; der Zeitgeber braucht den Speicher nicht
  const alle = netz.anfragen.filter(y => y.url.includes("/dispatches"));
  eq("alle Anstöße: nur api.github.com, nur das eingestellte Projekt, nur diese drei Abläufe", alle.every(y => /^https:\/\/api\.github\.com\/repos\/jemand\/projekt\/actions\/workflows\/(update|selbsttest|fahrplan)\.yml\/dispatches$/.test(y.url) && y.methode === "POST"), true);
  eq("der Schlüssel steht nur in der Kopfzeile für GitHub", alle.every(y => !y.url.includes(TOKEN) && !y.body.includes(TOKEN) && y.kopf.authorization === "Bearer " + TOKEN), true);
  eq("der Zeitgeber weckt den Speicher-Dienst nicht (GitHub nennt keinen Ablauf)", [w.rufe, w.m.size], [0, 0]);
  netz.github = null;
});

// ---------- S4-Zähler: nachgestellte MVG (Abfahrten, Meldungen), DB (Fahrplan und Änderungen als XML) und Soll-Fahrplan der Seite
// eine Fahrt: p Planzeit, v Verspätung (min), aus gestrichen, rt Echtzeit (false: ohne), ziel, g Hinweise, sev Ersatzverkehr;
// gezeigt von ab (sonst 60 min vorher) bis bis (sonst eine Minute nach der Abfahrt), in luecke [von, bis] nicht; dann: [[ab, Änderung]]
const fahrtJetzt = (f, t) => (f.dann || []).filter(([ab]) => t >= ab).reduce((a, [, x]) => ({ ...a, ...x }), f);
const mvgFahrt = (f, t) => { const x = fahrtJetzt(f, t), rt = x.rt !== false, v = x.v || 0;
  return { label: x.linie ?? "S4", destination: x.ziel ?? "Berg am Laim", plannedDepartureTime: x.p, realtime: rt, ...(rt ? { delayInMinutes: v, realtimeDepartureTime: x.p + v * MIN } : {}),
    cancelled: !!x.aus, sev: !!x.sev, infos: (x.g || []).map(message => ({ message })), transportType: "SBAHN" }; };
const gezeigt = (f, t) => t >= (f.ab ?? f.p - 60 * MIN) && t <= (f.bis ?? f.p + (f.rt === false || f.aus ? 0 : f.v || 0) * MIN + MIN) && !(f.luecke && t >= f.luecke[0] && t <= f.luecke[1]);
// was der Zähler übergehen muss: Gegenrichtung, andere Linie, Unsinn
const beifang = t => [mvgFahrt({ p: t + 7 * MIN, ziel: "Geltendorf", v: 9, g: ["Gegenrichtung"] }, t), mvgFahrt({ p: t + 4 * MIN, ziel: "Buchenau", aus: true }, t), mvgFahrt({ p: t + 6 * MIN, linie: "S3", v: 12 }, t),
  null, { label: "S4" }, { label: "S4", destination: "Berg am Laim", plannedDepartureTime: "bald" }];
async function laufen(w, fahrten, von, bis, steht = []) {   // der Zeitgeber alle 5 min; steht: [von, bis] ohne Lauf
  for (let t = von; t <= bis; t += 5 * MIN) {
    if (steht.length && t >= steht[0] && t <= steht[1]) continue;
    uhr = t; netz.mvg = () => antwort(200, [...fahrten.filter(f => gezeigt(f, t)).map(f => mvgFahrt(f, t)), ...beifang(t)]);
    await w.dienst.scheduled({ cron: ZAEHLER, scheduledTime: t }, w.env, {});
  }
}
const s4Stand = async (w, pfad = "/s4") => { uhr += 61e3; return (await ruf(w, "GET", pfad, { ip: null })).j; };   // nach Ablauf des Zwischenspeichers
const ort = (ms, std = 1) => new Date(ms + std * STD).toISOString().replace(/[-T:]/g, "").slice(2, 12);   // Ortszeit JJMMTTHHMM (std: Abstand zur Weltzeit)
const xml = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/ü/g, "&#252;").replace(/ß/g, "&#xDF;");
const OST = "München Leienfelsstraße|München-Pasing|München Marienplatz|München-Berg am Laim", WEST = "Puchheim|Eichenau|Fürstenfeldbruck|Geltendorf";
const dbPlan = l => `<?xml version="1.0" encoding="UTF-8"?><timetable station="Aubing">` + l.map(f => `<s id="${f.id}"><tl c="S" n="1"/><ar pt="${f.pt}" l="S4" ppth="${xml(WEST)}"/><dp pt="${f.pt}" l="${f.l ?? "S4"}" pp="1" ppth="${xml(f.weg ?? OST)}"/></s>`).join("") + `<s id="leer"/></timetable>`;
const dbAend = l => `<timetable station="Aubing">` + l.map(f => `<s id="${f.id}"><dp${f.ct ? ` ct="${f.ct}"` : ""}${f.cs ? ` cs="${f.cs}"` : ""}${f.cpth ? ` cpth="${xml(f.cpth)}"` : ""}>` + (f.m || []).map(c => `<m id="r${c}" t="d" c="${c}"/>`).join("") + `<m id="h1" t="h" c="36"/></dp>`
  + `<conn id="c1" cs="w"><s id="fremd-${f.id}"><dp ct="${f.ct || ""}" l="S4" ppth="${xml(OST)}"/></s></conn></s>`).join("") + `</timetable>`;
const irisMit = (plan, aend) => a => { const m = a.url.match(/\/plan\/\d+\/(\d{6})\/(\d{2})$/);
  return m ? antwort(200, dbPlan(plan.filter(f => f.pt.startsWith(m[1] + m[2]))), "application/xml") : /\/fchg\/\d+$/.test(a.url) ? antwort(200, dbAend(aend), "application/xml") : null; };
const irisLeer = irisMit([], []);
const irisWege = von => netz.anfragen.slice(von).filter(a => a.url.includes("iris")).map(a => a.url.replace(/^.*\/timetable\//, "/").replace(/\/\d{7}/, ""));
const NULL_V = { n: 0, aus: 0, ausSp: 0, ausVw: 0, ausFe: 0, bau: 0, zus: 0, og: 0, ogMin: 0, mg: 0, mgMin: 0, oe: 0, db: 0 }, NULL_H = { n: 0, aus: 0, ausSp: 0, og: 0, ogMin: 0, mg: 0, mgMin: 0 };
const s4Welt = async env => welt({ modul: await frisch(), env });

await teil("Zeitgeber: Ablauf des Schlüssels", async () => {
  // Ablauf des Schlüssels: gemerkt aus der Antwort von GitHub, nach außen nur „bald“ ja/nein
  const bald = [], mitAblauf = async (kopf, stat = 204) => {
    const v = await s4Welt({}); uhr = T("2026-12-10T10:23:00Z");
    netz.github = () => { const r = antwort(stat, null); if (kopf) r.headers.set("GitHub-Authentication-Token-Expiration", kopf); return r; };
    try { await v.dienst.scheduled({ cron: ZEITPLAN, scheduledTime: uhr }, v.env, {}); } catch {}
    return v;
  };
  for (const [kopf, stat] of [["2026-12-31 10:22:59 UTC"], ["2026-12-31 10:23:01 UTC"], ["2026-12-31 11:22:59 +0100"], ["2026-12-01 00:00:00 UTC", 401], ["demnächst"], [null]]) bald.push((await ruf(await mitAblauf(kopf, stat), "GET", "/s4", { ip: null })).j.schluesselBald ?? null);
  eq("Schlüssel läuft ab: 21 Tage vorher gemeldet, auch abgelaufen; unbekannt: kein Feld", bald, [true, false, true, true, null, null]);
  const v = await mitAblauf("2026-12-31 10:22:59 UTC"), a4 = await ruf(v, "GET", "/s4", { ip: null });
  eq("… der Tag selbst steht nicht in der Antwort", [a4.text.includes("2026-12-31"), a4.text.includes(String(T("2026-12-31T10:22:59Z")))], [false, false]);
  const n0 = v.schreiben; await v.dienst.scheduled({ cron: ZEITPLAN, scheduledTime: uhr }, v.env, {});
  eq("… unverändert: kein erneutes Schreiben", v.schreiben - n0, 0);
  v.stoerung = "netz"; let halt = null; try { await v.dienst.scheduled({ cron: ZEITPLAN, scheduledTime: uhr }, v.env, {}); } catch (e) { halt = e.message; }
  eq("… Speicher-Dienst gestört: der Anstoß gelingt trotzdem", halt, null);
  eq("… von außen nicht zu setzen", (await ruf(v, "POST", "/s4/schluessel", { body: { ab: 1 } })).status, 404);
  netz.github = null;
});

await teil("S4-Zähler: Zählregeln", async () => {
  const w = await s4Welt({ SEITE_URL: "" });   // ohne Seite: kein Soll-Fahrplan
  const t = hm => T("2026-12-09T" + hm + ":00Z"), ZIEL = "Berg am Laim";
  netz.iris = irisLeer; netz.hinweise = () => antwort(200, []); uhr = t("08:00");
  const leer = await s4Stand(w);
  eq("vor dem ersten Lauf: leere Statistik, ohne Schlüssel lesbar", [leer.seit, leer.stand, leer.z.alle, leer.wochen, leer.db, leer.luecken, leer.soll],
    [null, null, { n: 0, kurz: 0, v: NULL_V, vAb: null, h: NULL_H, top: [], ausfaelle: [] }, [], { ok: null, fehler: null, plan: null, abruf: null }, [], null]);
  const fahrten = [
    { p: t("09:10"), bis: t("09:25") },                                  // pünktlich; steht nach der Abfahrt noch in der Liste
    { p: t("09:30"), v: 6 },                                             // verspätet ohne Grund
    { p: t("09:50"), v: 7, g: ["  Reparatur an   einem Signal ", "Reparatur an einem Signal"] },   // verspätet mit Grund
    { p: t("10:10"), aus: true, g: ["Notarzteinsatz auf der Strecke"] }, // gestrichen
    { p: t("10:30"), ziel: "Pasing" },                                   // endet vor dem Marienplatz
    { p: t("10:50"), v: 3, g: ["Verspätung aus vorheriger Fahrt"] },     // unter 5 min: nicht „verspätet“, der Grund zählt
    { p: t("11:10"), v: 22 },                                            // fährt erst, wenn die nächste fahren sollte: zu spät
    { p: t("11:30"), sev: true },                                        // Ersatzverkehr
    { p: t("11:50"), v: 4 },                                             // pünktlich
    { p: t("12:10"), g: ["Fährt nur bis Pasing"], luecke: [t("11:40"), t("11:40")], bis: t("12:00") },   // Hinweis statt Ziel; fehlt je einen Lauf lang (Aussetzer)
    { p: t("12:30"), bis: t("11:55") },                                  // verschwindet aus der Anzeige, spätere Fahrten bleiben
    { p: t("12:50"), aus: true, g: ["Bauarbeiten"] },                    // angekündigte Baustelle: zählt nicht als Fahrt
    { p: t("13:10") },
    { p: t("09:00") + 5 * TAG, ab: 0, bis: Infinity },                   // unsinnig weit weg
  ];
  const von = netz.anfragen.length;
  await laufen(w, fahrten, t("09:00"), t("09:00"));
  const erste = netz.anfragen.slice(von), mvg = erste.filter(a => a.url.includes("mvg.de")), u = new URL(mvg[0].url);
  eq("erster Lauf fragt: Abfahrten der MVG, Fahrplan (4 Stunden) und Änderungen der DB, Meldungen der MVG", [erste.length, u.pathname, u.searchParams.get("transportTypes"), /^de:\d+:\d+$/.test(u.searchParams.get("globalId") || ""), new URL(mvg[1].url).search],
    [7, "/api/bgw-pt/v3/departures", "SBAHN", true, "?messageTypes=SCHEDULE_CHANGE"]);
  eq("DB: Stunden 8 bis 11 Uhr Ortszeit und die Änderungen", irisWege(von).sort(), ["/fchg", "/plan/261209/08", "/plan/261209/09", "/plan/261209/10", "/plan/261209/11"]);
  eq("Abrufe: nur lesend, mit Kennung, ohne Schlüssel", erste.every(a => a.methode === "GET" && /S4-Zaehler/.test(a.kopf["user-agent"]) && !a.kopf.authorization && a.body === null), true);
  eq("nach dem ersten Lauf: offen sind nur die S4 Richtung Innenstadt", Object.keys(w.m.get("s4").offen).map(Number), [t("09:10"), t("09:30"), t("09:50")]);
  await laufen(w, fahrten, t("09:05"), t("13:20"));
  const s = await s4Stand(w), z = s.z.alle;
  eq("gezählt seit, Stand", [s.seit, s.stand], ["2026-12-09", t("13:20")]);
  eq("Fahrten und „nicht bis Marienplatz“", [z.n, z.kurz], [12, 3]);
  eq("Aufteilung", z.v, { ...NULL_V, n: 12, aus: 3, ausSp: 1, ausVw: 1, bau: 1, og: 1, ogMin: 6, mg: 1, mgMin: 7 });
  eq("Ursachen", z.top, [["Notarzteinsatz auf der Strecke", 1], ["Reparatur an einem Signal", 1], ["Verspätung aus vorheriger Fahrt", 1]]);
  eq("Ausfälle einzeln (neueste zuerst): verschwunden, zu spät, gestrichen", z.ausfaelle, [
    { tag: "2026-12-09", p: t("12:30"), t: t("12:30"), v: 0, art: "v", z: ZIEL, n: t("13:10"), g: "" },
    { tag: "2026-12-09", p: t("11:10"), t: t("11:32"), v: 22, art: "s", z: ZIEL, n: t("11:30"), g: "" },
    { tag: "2026-12-09", p: t("10:10"), t: t("10:10"), v: 0, art: "g", z: ZIEL, n: t("10:30"), g: "Notarzteinsatz auf der Strecke" }]);
  eq("7 Tage, 30 Tage, alles: gleich", [JSON.stringify(s.z["7"]) === JSON.stringify(z), JSON.stringify(s.z["30"]) === JSON.stringify(z), z.vAb, z.h], [true, true, "2026-12-09", NULL_H]);
  eq("Verlauf je Woche (ab Montag)", s.wochen, [{ ab: "2026-12-07", n: 12, mit: 12, sp: 2, aus: 3 }]);
  eq("Lücke vor dem ersten Lauf, kein Soll, DB erreichbar", [s.luecken, s.soll, s.db.ok, s.db.fehler, s.db.plan], [[[t("09:00") - 6 * STD, t("09:00")]], null, t("13:20"), null, null]);
  // Speicher
  eq("Speicher: Zähler, Fahrten des Tages, Hilfsdaten, DB", [...w.m.keys()].sort(), ["s4", "s4db", "s4f:2026-12-09", "s4hilfe"]);
  const einzeln = w.m.get("s4f:2026-12-09"), z4 = w.m.get("s4");
  eq("jede Fahrt einzeln gemerkt, keine doppelt", [einzeln.length, new Set(einzeln.map(r => r.p)).size, einzeln.map(r => r.art || "-").join("")], [13, 13, "---g--s---vb-"]);
  eq("eine gemerkte Fahrt", einzeln[2], { p: t("09:50"), t: t("09:57"), v: 7, rt: 1, a: 0, k: 0, n: t("10:30"), s: t("09:55"), r1: t("09:00"), z: ZIEL, g: ["Reparatur an einem Signal"] });
  eq("Tag im Zähler", [Object.keys(z4.tage), z4.fTage, Object.keys(z4.offen)], [["2026-12-09"], ["2026-12-09"], []]);
  eq("stündlich Meldungen der MVG, kein Soll-Fahrplan ohne Seite", netz.anfragen.slice(von).filter(a => a.url.includes("/messages")).length, 5);
});

await teil("S4-Zähler: ohne Echtzeit und Reserve der DB", async () => {
  const w = await s4Welt();
  const t = hm => T("2026-12-10T" + hm + ":00Z"), ZIEL = "Berg am Laim";
  const fahrten = [
    { p: t("10:10") },
    { p: t("10:30"), rt: false },                                        // DB: 8 min verspätet, mit Grund
    { p: t("10:50"), rt: false },                                        // DB weiß nichts: Verspätung unbekannt
    { p: t("11:10"), rt: false },                                        // DB: gestrichen
    { p: t("11:30") },
    { p: t("11:50"), rt: false },                                        // DB: endet in Pasing
    { p: t("12:10") },
    { p: t("12:30"), v: 9, bis: t("12:31"), dann: [[t("12:15"), { rt: false, v: 0 }]] },   // Echtzeit der MVG fällt weg: ihr letzter Stand bleibt
    { p: t("12:50") },
    { p: t("13:10"), rt: false, bis: t("13:25"), dann: [[t("13:18"), { rt: true, v: 12 }]] },   // Echtzeit kommt erst nach der Planzeit: so lange wird gewartet
  ];
  const plan = [...fahrten.map((f, i) => ({ id: "f" + (i + 1), pt: ort(f.p) })), { id: "west", pt: ort(t("10:40")), weg: WEST }, { id: "s3", pt: ort(t("11:00")), l: "S3" }];
  const aend = [{ id: "f2", ct: ort(t("10:38")), m: [36, 36, 999] }, { id: "f4", cs: "c", m: [37] }, { id: "f6", ct: ort(t("11:50")), cpth: "München Leienfelsstraße|München-Pasing" },
    { id: "west", ct: ort(t("11:40")) }, { id: "unbekannt", ct: ort(t("10:59")) }];
  netz.iris = irisMit(plan, aend); netz.hinweise = () => antwort(200, []); netz.soll = () => antwort(404, "nicht da", "text/plain");
  const von = netz.anfragen.length;
  await laufen(w, fahrten, t("09:30"), t("10:00"));
  const P2 = ort(t("10:30")), P4 = ort(t("11:10")), P6 = ort(t("11:50"));
  eq("Stand der DB für die Abfahrtsanzeige (je Planzeit in Ortszeit)", await s4Stand(w, "/s4/db"), { z: t("10:00"), k: {
    [P2]: { d: 8 * MIN, ct: ort(t("10:38")), aus: false, kurz: false, g: ["Technische Störung am Zug"] },
    [P4]: { d: null, aus: true, kurz: false, g: ["Kurzfristiger Fahrzeugausfall"] },
    [P6]: { d: 0, ct: P6, aus: false, kurz: true, bis: "München-Pasing", g: [] } } });
  await laufen(w, fahrten, t("10:05"), t("13:30"));
  const s = await s4Stand(w), z = s.z.alle;
  eq("Fahrten und „nicht bis Marienplatz“", [z.n, z.kurz], [10, 1]);
  eq("Aufteilung: drei mit der DB gezählt, eine ohne Echtzeit", z.v, { ...NULL_V, n: 10, aus: 1, og: 2, ogMin: 21, mg: 1, mgMin: 8, oe: 1, db: 3 });
  eq("Ursachen im Wortlaut der DB", z.top, [["Kurzfristiger Fahrzeugausfall", 1], ["Technische Störung am Zug", 1]]);
  eq("Ausfall laut DB", z.ausfaelle, [{ tag: "2026-12-10", p: t("11:10"), t: t("11:10"), v: 0, art: "g", z: ZIEL, n: t("11:30"), g: "Kurzfristiger Fahrzeugausfall", q: "db" }]);
  // die Fahrt ohne Echtzeit bekommt die Verteilung der acht gefahrenen mit Echtzeit (zwei verspätet ohne Grund, 21 min; eine mit Grund, 8 min)
  eq("Hochrechnung der Fahrt ohne Echtzeit", z.h, { n: 1, aus: 0, ausSp: 0, og: 0.25, ogMin: 2.625, mg: 0.125, mgMin: 1 });
  eq("Verlauf je Woche, hochgerechnet", s.wochen, [{ ab: "2026-12-07", n: 10, mit: 10, sp: 3.375, aus: 1 }]);
  const einzeln = Object.fromEntries(w.m.get("s4f:2026-12-10").map(r => [r.p, r]));
  eq("gemerkt: mit DB gezählt", nur(einzeln[t("10:30")], "t v rt a k q g"), { t: t("10:38"), v: 8, rt: 1, a: 0, k: 0, q: "db", g: ["Technische Störung am Zug"] });
  eq("gemerkt: ohne Echtzeit", nur(einzeln[t("10:50")], "t v rt a k q g"), { t: t("10:50"), v: 0, rt: 0, a: 0, k: 0, q: undefined, g: [] });
  eq("gemerkt: laut DB endet in Pasing", nur(einzeln[t("11:50")], "v rt k q"), { v: 0, rt: 1, k: 1, q: "db" });
  eq("gemerkt: Echtzeit der MVG fiel weg – letzter Stand", nur(einzeln[t("12:30")], "t v rt q"), { t: t("12:39"), v: 9, rt: 1, q: undefined });
  eq("gemerkt: Echtzeit kam erst nach der Planzeit – gewartet und mit ihr gezählt", nur(einzeln[t("13:10")], "t v rt q"), { t: t("13:22"), v: 12, rt: 1, q: undefined });
  eq("DB: zuletzt Änderungen und Fahrplan geholt, kein Fehler", [s.db.ok, s.db.fehler, s.db.plan !== null, s.db.abruf !== null], [t("13:30"), null, true, true]);
  const wege = irisWege(von), jeStunde = h => wege.filter(x => x === "/plan/261210/" + h).length;
  eq("DB-Fahrplan: Stunden mit S4 je einmal geholt, Änderungen in jedem Lauf", [jeStunde("11"), jeStunde("12"), jeStunde("13"), jeStunde("14"), wege.filter(x => x === "/fchg").length], [1, 1, 1, 1, 49]);
  eq("Soll-Fahrplan nicht da (404): Lauf zählt trotzdem, Meldung statt Fehler", [s.soll, meldungen.includes("Soll-Fahrplan nicht geholt (404)")], [null, true]);
  // Sommerzeit: Ortszeit ist Weltzeit + 2 h, die Fahrt 22:10 Weltzeit gehört zum nächsten Tag
  const v = await s4Welt(), p = T("2027-07-06T22:10:00Z");
  netz.iris = irisMit([{ id: "s1", pt: ort(p, 2) }], [{ id: "s1", ct: ort(p + 6 * MIN, 2), m: [43] }]);
  await laufen(v, [{ p, rt: false }, { p: p + 20 * MIN }], p - 40 * MIN, p + 30 * MIN);
  eq("Sommerzeit: mit der DB gezählt, am Tag nach Ortszeit", [Object.keys(v.m.get("s4").tage), nur(v.m.get("s4f:2027-07-07")[0], "p t v q g")], [["2027-07-07"], { p, t: p + 6 * MIN, v: 6, q: "db", g: ["Verspätung eines vorausfahrenden Zuges"] }]);
});

await teil("S4-Zähler: vorzeitig verschwunden, die DB kennt die Fahrt", async () => {
  const t = hm => T("2026-12-11T" + hm + ":00Z");
  const fahrten = [{ p: t("12:10") }, { p: t("12:30"), v: 2, bis: t("12:15") }, { p: t("12:50") }, { p: t("13:10") }];   // 12:30 mit Echtzeit, fällt vor der Abfahrt aus der Liste
  netz.hinweise = () => antwort(200, []); netz.soll = () => antwort(404, "nicht da", "text/plain");
  let w = await s4Welt();
  netz.iris = irisMit(fahrten.map((f, i) => ({ id: "f" + (i + 1), pt: ort(f.p) })), [{ id: "f2", ct: ort(t("12:36")) }]);
  await laufen(w, fahrten, t("11:30"), t("13:30"));
  let z = (await s4Stand(w)).z.alle;
  const e = Object.fromEntries(w.m.get("s4f:2026-12-11").map(r => [r.p, r]));
  eq("verschwunden, die DB kennt sie: mit deren Stand gezählt, nicht als verschwunden", [z.v.ausVw, z.v.db, nur(e[t("12:30")], "t v q art")], [0, 1, { t: t("12:36"), v: 6, q: "db", art: undefined }]);
  w = await s4Welt(); netz.iris = irisLeer;
  await laufen(w, fahrten, t("11:30"), t("13:30"));
  z = (await s4Stand(w)).z.alle;
  eq("… ohne Eintrag der DB: weiter verschwunden", [z.v.ausVw, z.v.db], [1, 0]);
});

await teil("S4-Zähler: Abgleich mit dem Soll-Fahrplan", async () => {
  const w = await s4Welt();
  const t = hm => T("2026-12-11T" + hm + ":00Z");
  const zeiten = []; for (let p = t("08:10"); p <= t("16:50"); p += 20 * MIN) zeiten.push(p);
  const nie = ["11:30", "12:30", "12:50", "13:10", "13:30", "14:30", "16:10"].map(t);   // zeigt die MVG nie bzw. (14:30) nur, während der Zähler steht
  // die Anzeige reicht hier zwei Stunden voraus: Sie zeigt immer eine S4, sonst gälte die Zeit als Lücke des Zählers
  // 15:50 zeigt die MVG erst eine halbe Stunde nach der Planzeit (40 min verspätet): zu spät, aber nicht „fehlte“; 10:20 steht nicht im Soll
  const fahrten = [...zeiten.filter(p => !nie.includes(p)).map(p => (p === t("15:50") ? { p, ab: t("16:20"), v: 40 } : { p, ab: p - 120 * MIN })), { p: t("14:30"), ab: t("14:10") }, { p: t("10:20") }];
  const sollDatei = { version: "erfunden-1", quelle: "Prüflauf", ziele: ["Berg am Laim", "Pasing"], mehr: "wird nicht übernommen",
    tage: { "2026-12-09": [[1, 0]], "2026-12-10": [], "2026-12-11": [...zeiten.map(p => [p / MIN, 0]), ["unsinn", 0], [5, 1.5]], "2026-12-12": [], "2026-12-13": [], "2026-12-14": [[2, 1]] } };
  netz.soll = () => antwort(200, sollDatei); netz.iris = irisLeer;
  netz.hinweise = () => antwort(200, [
    { type: "SCHEDULE_CHANGE", title: "Bauarbeiten (erfunden)", lines: [{ label: "S4" }], incidentDurations: [{ from: t("16:05"), to: t("16:35") }] },
    { type: "SCHEDULE_CHANGE", title: "ohne Zeitfenster", lines: [{ label: "S3" }, { label: "S4" }], validFrom: t("20:00"), validTo: t("21:00") },
    { type: "SCHEDULE_CHANGE", title: "Dauerbaustelle", lines: [{ label: "S4" }], incidentDurations: [{ from: t("00:00") - 20 * TAG, to: t("00:00") + 11 * TAG }] },   // über 30 Tage: entschuldigt nichts
    { type: "SCHEDULE_CHANGE", title: "andere Linie", lines: [{ label: "S3" }], incidentDurations: [{ from: t("00:00"), to: t("23:00") }] },
    { type: "INCIDENT", title: "Störung", lines: [{ label: "S4" }], incidentDurations: [{ from: t("00:00"), to: t("23:00") }] }, null]);
  const von = netz.anfragen.length;
  await laufen(w, fahrten, t("09:00"), t("18:00"), [t("14:05"), t("14:55")]);   // der Zähler steht von 14:05 bis 14:55
  const s = await s4Stand(w), z = s.z.alle, hilfe = w.m.get("s4hilfe");
  eq("Soll-Fahrplan: nur gestern bis übermorgen abgelegt, nur brauchbare Einträge", [Object.keys(hilfe.soll.tage), hilfe.soll.tage["2026-12-11"].length, Object.keys(hilfe.soll).sort()],
    [["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"], zeiten.length, ["bis", "geholt", "quelle", "tage", "version", "ziele"]]);
  eq("Baustellen: nur befristete der S4", hilfe.bau, [[t("16:05"), t("16:35"), "Bauarbeiten (erfunden)"], [t("20:00"), t("21:00"), "ohne Zeitfenster"]]);
  eq("Stand des Solls für die Seite", s.soll, { version: "erfunden-1", quelle: "Prüflauf", bis: "2026-12-14", geholt: t("17:45"), heute: true });
  // 17 gezeigte Soll-Fahrten + 1 zusätzliche + 1 fehlende; die vier am Stück, die in der Zählerlücke und die in der Baustelle zählen nicht als Ausfall
  eq("Aufteilung: fehlte, zu spät, zusätzlich, Baustelle", z.v, { ...NULL_V, n: 19, aus: 2, ausSp: 1, ausFe: 1, bau: 1, zus: 1 });
  eq("Ausfälle einzeln: die fehlende mit Ziel aus dem Soll", z.ausfaelle, [{ tag: "2026-12-11", p: t("15:50"), t: t("16:30"), v: 40, art: "s", z: "Berg am Laim", n: t("16:30"), g: "" },
    { tag: "2026-12-11", p: t("11:30"), t: t("11:30"), v: 0, art: "f", z: "Berg am Laim", n: null, g: "" }]);
  eq("Lücken des Zählers", s.luecken, [[t("09:00") - 6 * STD, t("09:00")], [t("14:00"), t("15:00")]]);
  eq("gemerkt: Baustelle statt Ausfall", w.m.get("s4f:2026-12-11").filter(r => r.art === "b").map(r => r.p), [t("16:10")]);
  eq("Soll und Meldungen höchstens stündlich geholt", [netz.anfragen.slice(von).filter(a => a.url === SEITE_URL + "data/s4-soll.json").length, netz.anfragen.slice(von).filter(a => a.url.includes("/messages")).length], [10, 10]);
  // Abruf der Hilfsdaten scheitert: der letzte Stand bleibt, der Lauf zählt weiter
  netz.soll = () => antwort(500, "kaputt", "text/plain"); netz.hinweise = () => antwort(200, { keine: "Liste" });
  await laufen(w, [], t("18:45"), t("18:45"));
  const danach = w.m.get("s4hilfe");
  eq("Hilfsdaten nicht geholt: letzter Stand bleibt", [danach.t, danach.soll.geholt, danach.bau.length, meldungen.includes("Soll-Fahrplan nicht geholt (500)"), meldungen.includes("Baustellen nicht geholt (unerwartete Antwort)")], [t("18:45"), t("17:45"), 2, true, true]);
});

await teil("S4-Zähler: Tageswechsel, Zeiträume, Aufbewahrung", async () => {
  const w = await s4Welt({ SEITE_URL: undefined });
  netz.iris = irisLeer; netz.hinweise = () => antwort(200, []);
  const a = T("2026-12-13T22:50:00Z"), b = T("2026-12-13T23:10:00Z");   // Sonntag 23:50 und Montag 0:10 Ortszeit
  await laufen(w, [{ p: a, aus: true, g: ["Kurzfristiger Personalausfall"] }, { p: b, v: 5 }], T("2026-12-13T22:00:00Z"), T("2026-12-13T23:30:00Z"));
  let s = await s4Stand(w);
  eq("Tage nach Ortszeit", [Object.entries(w.m.get("s4").tage).map(([tag, x]) => [tag, x.n]), w.m.get("s4").fTage, [...w.m.keys()].filter(k => k.startsWith("s4f:")).sort()],
    [[["2026-12-13", 1], ["2026-12-14", 1]], ["2026-12-13", "2026-12-14"], ["s4f:2026-12-13", "s4f:2026-12-14"]]);
  eq("Wochen: Sonntag und Montag getrennt", s.wochen, [{ ab: "2026-12-07", n: 1, mit: 1, sp: 0, aus: 1 }, { ab: "2026-12-14", n: 1, mit: 1, sp: 1, aus: 0 }]);
  eq("gezählt seit dem ersten Tag", [s.seit, s.z.alle.n, s.z.alle.vAb], ["2026-12-13", 2, "2026-12-13"]);
  // ohne neuen Lauf über Mitternacht: Die Statistik ist höchstens eine Minute alt, „7 Tage“ rückt mit dem Kalender weiter
  uhr = T("2026-12-19T22:59:00Z"); const davor = (await ruf(w, "GET", "/s4")).j.z["7"].n;
  uhr += 90e3;
  eq("über Mitternacht (Ortszeit): „7 Tage“ rückt weiter", [davor, (await ruf(w, "GET", "/s4")).j.z["7"].n], [2, 1]);
  // am nächsten Tag: „7 Tage“ beginnt am Montag
  await laufen(w, [], T("2026-12-20T10:00:00Z"), T("2026-12-20T10:00:00Z"));
  s = await s4Stand(w);
  eq("7 Tage / 30 Tage / alles nach dem Kalender", [s.z["7"].n, s.z["7"].vAb, s.z["7"].ausfaelle.length, s.z["7"].top, s.z["30"].n, s.z["30"].ausfaelle.length, s.z.alle.n], [1, "2026-12-14", 0, [], 2, 1, 2]);
  eq("zeigt die MVG keine S4, wird die Lücke erst mit der nächsten S4 vermerkt", s.luecken.length, 1);
  // nach 30 Tagen fällt der Ausfall aus der Liste, nach 90 Tagen wird die einzelne Fahrt gelöscht – der Tag bleibt gezählt
  await laufen(w, [], T("2027-01-12T10:00:00Z"), T("2027-01-12T10:00:00Z"));
  s = await s4Stand(w);
  eq("nach 30 Tagen: Ausfall nicht mehr einzeln, 30 Tage enthält nur noch den Montag", [s.z.alle.ausfaelle.length, s.z["30"].n, s.z.alle.n], [0, 1, 2]);
  await laufen(w, [], T("2027-03-14T10:00:00Z"), T("2027-03-14T10:00:00Z"));
  s = await s4Stand(w);
  eq("nach 90 Tagen: einzelne Fahrten des ältesten Tags gelöscht", [[...w.m.keys()].filter(k => k.startsWith("s4f:")), w.m.get("s4").fTage], [["s4f:2026-12-14"], ["2026-12-14"]]);
  eq("… die Zählung bleibt", [s.z.alle.n, s.z["30"].n, s.z["7"].n, s.seit], [2, 0, 0, "2026-12-13"]);
});

await teil("S4-Zähler: Neustart der Zählung und frühere Fassungen", async () => {
  netz.iris = irisLeer; netz.hinweise = () => antwort(200, []);
  const t0 = T("2026-12-09T09:00:00Z");
  const v = await s4Welt({ SEITE_URL: "" });
  await laufen(v, [], t0, t0);
  const MARKE = v.m.get("s4").neu;   // die aktuelle Marke nennt der Dienst selbst
  // gespeicherter Zähler mit anderer Marke: Tage und einzelne Fahrten weg, offene Fahrten bleiben
  let w = await s4Welt({ SEITE_URL: "" });
  const p = t0 + 10 * MIN;
  w.m.set("s4", { seit: "2026-01-01", neu: "frueher", offen: { [p]: { t: p, v: 0, aus: false, rt: true, kurz: false, g: [], s: t0 - 5 * MIN, r1: t0 - 5 * MIN, ziel: "Berg am Laim" } }, fertig: {}, tage: { "2026-12-01": { n: 50, kurz: 1, g: {} } }, fTage: ["2026-12-01"], kurzHinweis: 1 });
  w.m.set("s4f:2026-12-01", [{ p: 1, t: 1, v: 0, rt: 1, a: 0, k: 0 }]);
  await laufen(w, [{ p }], t0, t0 + 15 * MIN);
  let s = w.m.get("s4");
  eq("Neustart: alte Tage und Fahrten gelöscht, Marke gesetzt, seit heute", [s.neu, s.seit, Object.keys(s.tage), w.m.has("s4f:2026-12-01")], [MARKE, "2026-12-09", ["2026-12-09"], false]);
  eq("Neustart: die offene Fahrt wird noch gezählt, einmal", [s.tage["2026-12-09"].n, w.m.get("s4f:2026-12-09").length], [1, 1]);
  // gleiche Marke: nichts wird gelöscht
  w = await s4Welt({ SEITE_URL: "" });
  const q = T("2026-12-08T10:00:00Z");
  w.m.set("s4", { seit: "2026-12-01", neu: MARKE, offen: {}, fertig: {}, tage: { "2026-12-08": { n: 3, kurz: 0, g: {} } }, fTage: ["2026-12-08"] });   // frühere Fassung: ohne die Regel „Fährt nur bis …“
  w.m.set("s4f:2026-12-08", [{ p: q, t: q, v: 0, rt: 1, a: 0, k: 0, n: q + 20 * MIN, g: ["Fährt nur bis Pasing"] }, { p: q + 20 * MIN, t: q + 20 * MIN, v: 0, rt: 1, a: 0, k: 0, n: q + 40 * MIN, g: ["Endet nicht in Berg am Laim"] },
    { p: q + 40 * MIN, t: q + 40 * MIN, v: 0, rt: 1, a: 1, k: 0, n: null, g: ["Fährt nur bis Pasing"] }]);
  await laufen(w, [], t0, t0 + 5 * MIN);
  s = w.m.get("s4");
  eq("gleiche Marke: Zählung bleibt; Hinweis „nur bis Pasing“ einmalig nachgetragen (nicht bei Ausfällen)", [s.seit, s.tage["2026-12-08"].n, s.tage["2026-12-08"].kurz, w.m.get("s4f:2026-12-08").map(r => r.k)], ["2026-12-01", 3, 1, [1, 0, 0]]);
});

await teil("S4: Wege nach außen, Zwischenspeicher, Störungen", async () => {
  const w = await s4Welt({ SEITE_URL: "" });
  const t0 = T("2026-12-09T09:00:00Z"), p = t0 + 10 * MIN;
  netz.iris = irisLeer; netz.hinweise = () => antwort(200, []);
  // die inneren Wege sind von außen nicht erreichbar – auch nicht mit Schreibschlüssel
  const innen = [];
  for (const [m, pfad] of [["POST", "/s4/zaehlen"], ["POST", "/s4/hilfe"], ["GET", "/s4/lesen"], ["GET", "/s4/dbjetzt"], ["POST", "/s4"], ["PUT", "/s4/db"], ["GET", "/s4x"], ["GET", "/s4/"]])
    innen.push(await st(w, m, pfad, { upload: UPLOAD, key: K1, body: m === "GET" ? undefined : [mvgFahrt({ p }, t0)] }));
  eq("innere Wege des Zählers: von außen 404, Speicher-Dienst schläft", [innen, w.rufe, w.m.size], [Array(8).fill(404), 0, 0]);
  // Speicher-Dienst gestört und noch keine Antwort gemerkt: 502
  uhr = t0; w.stoerung = "netz";
  let r = await ruf(w, "GET", "/s4");
  eq("Zähler nicht erreichbar, nichts gemerkt: 502", [r.status, r.j, (await ruf(w, "GET", "/s4/db")).status], [502, { error: "Zähler gerade nicht erreichbar" }, 502]);
  w.stoerung = 500;
  eq("… ebenso bei Fehlerstatus", [await st(w, "GET", "/s4"), await st(w, "GET", "/s4/db")], [502, 502]);
  await wirft("Zählerlauf: Speicher-Dienst antwortet mit Fehler → Lauf scheitert", () => laufen(w, [{ p }], t0, t0), e => /S4-Zähler gescheitert \(500\)/.test(e.message));
  w.stoerung = null;
  // MVG gestört: Lauf scheitert, gezählt wird nichts
  let n0 = w.rufe;
  netz.mvg = () => antwort(503, "gestört", "text/plain");
  await wirft("MVG antwortet 503 → Lauf scheitert", () => w.dienst.scheduled({ cron: ZAEHLER, scheduledTime: t0 }, w.env, {}), e => /S4-Abruf gescheitert \(503\)/.test(e.message));
  netz.mvg = () => antwort(200, { departures: [] });
  await wirft("MVG antwortet ohne Liste → Lauf scheitert", () => w.dienst.scheduled({ cron: ZAEHLER, scheduledTime: t0 }, w.env, {}), e => /unerwartete Antwort/.test(e.message));
  netz.mvg = () => { throw new Error("kein Netz"); };
  await wirft("MVG ohne Netz → Lauf scheitert", () => w.dienst.scheduled({ cron: ZAEHLER, scheduledTime: t0 }, w.env, {}));
  eq("… jeweils ohne den Speicher-Dienst zu wecken", [w.rufe - n0, w.m.size], [0, 0]);
  // DB gestört (Fehlerstatus, Fehlerseite, kein Netz): gezählt wird trotzdem, nur mit der MVG
  const stoerungen = [() => antwort(500, "kaputt", "text/plain"), () => antwort(200, "<html>Wartung</html>", "text/html"), () => { throw new Error("kein Netz"); }];
  netz.iris = a => stoerungen[Math.floor((uhr - t0) / (5 * MIN)) % 3](a);
  await laufen(w, [{ p, v: 6 }], t0, t0 + 20 * MIN);
  let s = await s4Stand(w);
  eq("DB gestört: Fahrt trotzdem gezählt, Fehler vermerkt", [nur(s.z.alle.v, "n og db"), s.db.ok, s.db.fehler, s.stand], [{ n: 1, og: 1, db: 0 }, null, t0 + 20 * MIN, t0 + 20 * MIN]);
  eq("DB gestört: Meldungen statt Abbruch", ["DB-Echtzeit nicht geholt (500)", "DB-Fahrplan nicht geholt (500)", "DB-Echtzeit nicht geholt (unerwartete Antwort)", "DB-Echtzeit nicht geholt (kein Netz)"].map(x => meldungen.includes(x)), [true, true, true, true]);
  eq("Stand der DB ohne gelungenen Abruf", await s4Stand(w, "/s4/db"), { z: null, k: {} });
  netz.iris = irisLeer;
  // Zwischenspeicher: /s4 eine Minute, /s4/db 30 s; bei Störung bleibt die letzte Antwort
  await s4Stand(w); n0 = w.rufe;
  await ruf(w, "GET", "/s4"); uhr += 59e3; await ruf(w, "GET", "/s4");
  eq("Statistik: innerhalb einer Minute kein neuer Abruf", w.rufe - n0, 0);
  uhr += 2e3; await ruf(w, "GET", "/s4");
  eq("… danach einer", w.rufe - n0, 1);
  await s4Stand(w, "/s4/db"); n0 = w.rufe;
  await ruf(w, "GET", "/s4/db"); uhr += 29e3; await ruf(w, "GET", "/s4/db");
  eq("Stand der DB: innerhalb von 30 s kein neuer Abruf", w.rufe - n0, 0);
  uhr += 2e3; await ruf(w, "GET", "/s4/db");
  eq("… danach einer", w.rufe - n0, 1);
  w.stoerung = "netz"; uhr += 5 * MIN; n0 = w.rufe;
  r = await ruf(w, "GET", "/s4");
  eq("Speicher-Dienst gestört: die letzte Statistik bleibt stehen", [r.status, r.j.z.alle.n, (await ruf(w, "GET", "/s4/db")).status, w.rufe - n0], [200, 1, 200, 2]);
  w.stoerung = null;
  // neu gezählt: die Statistik ist nach Ablauf der Minute aktuell
  await laufen(w, [{ p: uhr + 6 * MIN }], uhr + MIN, uhr + 11 * MIN);
  s = await s4Stand(w);
  eq("nach neuem Zählerlauf: neue Zahlen", s.z.alle.n, 2);
  // ein zweiter Rechner (eigener Zwischenspeicher, derselbe Speicher-Dienst) fragt gleich nach einem Zählerlauf: neue Zahlen
  const q = uhr + 10 * MIN;
  await laufen(w, [{ p: q }], q - 4 * MIN, q - 4 * MIN);
  uhr = q + 2 * MIN; const davor = (await s4Stand(w)).z.alle.n;
  await laufen(w, [{ p: q }], uhr + 10e3, uhr + 10e3);
  uhr += 10e3;
  eq("zweiter Rechner gleich nach dem Zählerlauf: neue Zahlen", [davor, (await ruf(w, "GET", "/s4", { dienst: (await frisch()).default })).j.z.alle.n], [2, 3]);
  // der Zähler braucht weder Zugang noch Anstoß-Schlüssel
  const x = await s4Welt({ SEITE_URL: "", ANSTOSS_TOKEN: undefined, UPLOAD_HASH: undefined });
  await laufen(x, [{ p }], t0, t0 + 15 * MIN);
  eq("Zähler läuft ohne die Secrets", (await s4Stand(x)).z.alle.n, 1);
  // andere Seite als https://…/: kein Abruf des Solls
  for (const SEITE of ["http://seite.example.com/radar/", "https://seite.example.com", "seite.example.com/radar/", "https://seite.example.com/radar/?x=1"]) await laufen(await s4Welt({ SEITE_URL: SEITE }), [{ p }], t0, t0);
  eq("unbrauchbare Adresse der Seite: kein Abruf", netz.unerwartet, []);
  netz.mvg = netz.iris = netz.hinweise = netz.soll = null;
});

// ---------- Datenschutz: Was nie in Antworten, Meldungen, Speicher und Anfragen nach außen stehen darf
await teil("Datenschutz", async () => {
  const enthaelt = (text, l) => [...l].filter(x => text.includes(x)).length;
  const alleAntworten = antworten.join("\n"), alleMeldungen = meldungen.join("\n");
  eq("Antworten: keine Schlüssel, Hashes, Gerätekennungen", [antworten.length > 300, geheim.size > 100, enthaelt(alleAntworten, geheim)], [true, true, 0]);
  eq("Antworten: keine Adressen", /198\.51\.100\.|203\.0\.113\.|2001:db8/.test(alleAntworten), false);
  eq("Meldungen: keine Schlüssel, Hashes, Adressen", [meldungen.length > 20, enthaelt(alleMeldungen, geheim), /198\.51\.100\.|203\.0\.113\.|2001:db8|Bearer/.test(alleMeldungen)], [true, 0, false]);
  // im Speicher liegen die abgelegten Hashes (so gewollt) und Gerätekennungen – aber kein Schlüssel und keine Adresse
  const speicher = welten.map(w => JSON.stringify([...w.m])).join("\n");
  eq("Speicher: kein Zugangs-, Schreib- oder Anstoß-Schlüssel", [zugaenge.size > 100, enthaelt(speicher, zugaenge), enthaelt(speicher, [UPLOAD, sha(UPLOAD), TOKEN]), speicher.includes(marke(K1))], [true, 0, 0, true]);
  eq("Speicher: keine Adressen", /198\.51\.100\.|203\.0\.113\.|2001:db8/.test(speicher), false);
  // nach außen: der Anstoß-Schlüssel nur an GitHub, sonst nirgends etwas Geheimes
  const sonst = netz.anfragen.filter(a => !a.url.startsWith("https://api.github.com/")).map(a => JSON.stringify(a)).join("\n");
  eq("Anfragen an MVG, DB und Seite: nichts Geheimes", [enthaelt(sonst, geheim), /authorization|x-castle|x-upload|cookie/i.test(sonst)], [0, false]);
  eq("Ziele nach außen: nur GitHub, MVG, DB und die eigene Seite", [...new Set(netz.anfragen.map(a => new URL(a.url).origin))].sort(), ["https://api.github.com", "https://iris.noncd.db.de", "https://seite.example.com", "https://www.mvg.de"]);
});
eq("keine unerwartete Anfrage nach außen", netz.unerwartet, []);
} finally {
  globalThis.fetch = echt.fetch; Date.now = echt.jetzt;
  for (const k of KANAELE) console[k] = echt.konsole[k];
}

console.log(`${ok} Prüfungen in Ordnung, ${fehl} fehlgeschlagen`); process.exit(fehl ? 1 : 0);
