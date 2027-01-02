// Prüft die Seite „Dienst“ und alles Private dahinter: PIN, geschützter Speicher (nachgestellt, mit echter Verschlüsselung), Dienstliste, Abrufpause, Homeoffice, Namen, Kalender – alle Daten erfunden.
import { pbkdf2Sync, createHash, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { datei, dienstAdresse, berlinTag, tagPlus } from "../welt.mjs";

/* ---------- Verschlüsselung wie im Datenabgleich (scripts/daten.py, scripts/fetch_privat.py) – echt gerechnet ---------- */
export const PIN = "pin-0000-erfunden", KAL_PASS = "passwort-1-kalender", WEG_PASS = "passwort-1-weg";
const RUNDEN = 600_000;
const merkS = new Map();
// Zugangsschlüssel (hex): PBKDF2-SHA256 über das Geheimnis, Salz = fester Text je Ablage (zugangKey in js/app/speicher.js)
export function zugangSchluessel(geheim, name) {
  const k = name + "\n" + geheim;
  if (!merkS.has(k)) merkS.set(k, pbkdf2Sync(geheim, "katzingers-castle/zugang/v1/" + name, RUNDEN, 32, "sha256").toString("hex"));
  return merkS.get(k);
}
// was der Dienst speichert: nur der Hash des Zugangsschlüssels
const zugangHash = (geheim, name) => createHash("sha256").update(Buffer.from(zugangSchluessel(geheim, name), "hex")).digest("hex");
// Fingerabdruck, unter dem die Seite einen bestätigten Zugangsschlüssel merkt (localStorage „zugang“)
export const zugangMerker = (geheim, name, id = name) => ({ f: createHash("sha256").update(id + "\n" + geheim).digest("hex").slice(0, 16), k: zugangSchluessel(geheim, name) });
const merkA = new Map();
function aesSchluessel(geheim, salz, runden) {
  const k = geheim + "\n" + salz.toString("hex") + "\n" + runden;
  if (!merkA.has(k)) merkA.set(k, pbkdf2Sync(geheim, salz, runden, 32, "sha256"));
  return merkA.get(k);
}
const SALZ = randomBytes(16);   // je Lauf ein Salz für alle Ablagen (spart Rechenzeit; der IV ist jedes Mal neu)
// Hülle wie fetch_privat.encrypt: JSON ohne Leerzeichen, mit Leerzeichen aufgefüllt, AES-256-GCM (Chiffrat + Prüfsumme)
export function verschluesseln(klar, geheim, { pad = 32768, runden = RUNDEN } = {}) {
  let roh = Buffer.from(JSON.stringify(klar));
  roh = Buffer.concat([roh, Buffer.alloc(Math.max(pad, Math.ceil(roh.length / 16384) * 16384) - roh.length, 32)]);
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", aesSchluessel(geheim, SALZ, runden), iv);
  const ct = Buffer.concat([c.update(roh), c.final(), c.getAuthTag()]);
  return { v: 1, kdf: "PBKDF2-SHA256", iter: runden, salt: SALZ.toString("base64"), iv: iv.toString("base64"), ct: ct.toString("base64") };
}
export function entschluesseln(h, geheim) {
  const ct = Buffer.from(h.ct, "base64"), d = createDecipheriv("aes-256-gcm", aesSchluessel(geheim, Buffer.from(h.salt, "base64"), h.iter), Buffer.from(h.iv, "base64"));
  d.setAuthTag(ct.subarray(ct.length - 16));
  return JSON.parse(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]).toString());
}

/* ---------- Nachgestellter Speicher-Dienst (Vertrag: daten/index.js) ----------
   Prüft Zugangsschlüssel und Hülle wie der echte, zählt Fehlversuche (5 je Anschluss in 15 min, dasselbe Falsche nur einmal),
   kennt /blob/<name>, /pause/privat, /eigen/privat und die öffentlichen /s4-Wege. o: { uhr, pin, kalPass, privat, kalender,
   kater, eigen, pause } – Klartexte, die hier verschlüsselt abgelegt werden. Stellschrauben am Ergebnis: aus (Netzfehler),
   stoer (Funktion(anfrage) → Antwort, geht allem vor), jetzt (Uhr des Dienstes). */
const b64Laenge = s => (typeof s === "string" && s.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(s) ? s.length / 4 * 3 - s.match(/=*$/)[0].length : -1);
function umschlag(u) {
  const felder = ["v", "kdf", "iter", "salt", "iv", "ct"];
  if (!u || typeof u !== "object" || Array.isArray(u) || Object.keys(u).length !== felder.length || !felder.every(k => Object.hasOwn(u, k))) return null;
  if (u.v !== 1 || u.kdf !== "PBKDF2-SHA256" || !Number.isInteger(u.iter) || u.iter < 600_000 || u.iter > 2_000_000) return null;
  if (b64Laenge(u.salt) !== 16 || b64Laenge(u.iv) !== 12 || b64Laenge(u.ct) < 17) return null;
  return { v: 1, kdf: u.kdf, iter: u.iter, salt: u.salt, iv: u.iv, ct: u.ct };
}
export function speicher(o = {}) {
  const pin = o.pin ?? PIN, kalPass = o.kalPass ?? KAL_PASS, herkunft = "https://sisko2891.github.io";
  const d = { jetzt: o.uhr ?? Date.UTC(2027, 0, 13, 9, 30), aus: false, stoer: null, ablagen: {}, pause: o.pause ?? null, eigen: null, fehl: null,
    schreibt: [], eigenKlar: [], pauseGesetzt: [], gesehen: [] };
  d.ablegen = (name, klar, geheim, zugang, extra) => { d.ablagen[name] = { inhalt: klar && geheim ? verschluesseln(klar, geheim, extra) : klar, zugang, t: d.jetzt - 5 * 60e3 + Object.keys(d.ablagen).length }; };
  if (o.privat !== null) d.ablegen("privat", o.privat ?? { stand: new Date(d.jetzt - 40 * 60e3).toISOString(), eintraege: [] }, pin, { p: zugangHash(pin, "privat") });
  if (o.kalender) d.ablegen("kalender", o.kalender, kalPass, { k: zugangHash(kalPass, "kalender") });
  if (o.kater) d.ablegen("kater", { img: o.kater }, null, { k: zugangHash(kalPass, "kater"), p: zugangHash(pin, "kater") });
  d.eigenSetzen = (klar, geheim = pin) => { d.eigen = { daten: verschluesseln(klar, geheim, { pad: 1024 }), stand: (d.eigen?.stand ?? d.jetzt - 3600e3) + 1, w: [] }; };
  if (o.eigen) d.eigenSetzen(o.eigen);
  d.neu = klar => d.ablegen("privat", klar, pin, { p: zugangHash(pin, "privat") });   // neuer Stand vom Abgleich
  const passt = (b, key) => { const h = createHash("sha256").update(Buffer.from(key, "hex")).digest("hex"); return Object.values(b.zugang || {}).includes(h); };
  const gesperrt = () => { if (d.fehl && d.jetzt - d.fehl.t > 15 * 60e3) d.fehl = null; return d.fehl && d.fehl.n >= 5 ? d.fehl.t + 15 * 60e3 : 0; };
  const fehlversuch = spur => {
    if (d.fehl?.h.includes(spur)) return Math.max(0, 5 - d.fehl.n);
    d.fehl = { n: (d.fehl?.n || 0) + 1, t: d.fehl?.t || d.jetzt, h: [...(d.fehl?.h || []), spur].slice(-5) };
    return Math.max(0, 5 - d.fehl.n);
  };
  const antwort = (a, status, json) => {
    const schreibt = /^\/(pause|eigen)\//.test(a.url.pathname);
    return { status, json, kopf: { "cache-control": "no-store", "x-content-type-options": "nosniff", "access-control-allow-origin": a.kopf.origin === herkunft ? a.kopf.origin : herkunft,
      "access-control-allow-methods": schreibt ? "GET, PUT, OPTIONS" : "GET, OPTIONS", "access-control-allow-headers": schreibt ? "X-Castle-Key, X-Castle-Geraet, Content-Type" : "X-Castle-Key, X-Castle-Geraet",
      "access-control-max-age": "600", vary: "Origin" } };
  };
  // gemeinsame Prüfung für /pause und /eigen: Sperre, Ablage da, Schlüssel passt (sonst Fehlversuch)
  const mitSchluessel = (a, key) => {
    const bis = gesperrt(), b = d.ablagen.privat;
    if (bis) return antwort(a, 429, { error: "gesperrt", bis });
    if (!b) return antwort(a, 404, { error: "leer" });
    if (!passt(b, key)) return antwort(a, 401, { error: "Zugang falsch", rest: fehlversuch("privat\n" + key) });
    return null;
  };
  d.quelle = [new RegExp("^" + dienstAdresse("daten").replace(/[.]/g, "\\.") + "/"), a => {
    if (d.aus) return "aus";
    if (d.stoer) { const x = d.stoer(a); if (x !== undefined) return x; }
    const pfad = a.url.pathname, m = a.methode;
    if (m === "OPTIONS") return { ...antwort(a, 204), text: "" };
    if (pfad === "/s4/db" && m === "GET") return antwort(a, 200, { z: null, k: {} });
    if (pfad.startsWith("/s4")) return antwort(a, pfad === "/s4" && m === "GET" ? 502 : 404, { error: pfad === "/s4" ? "Zähler gerade nicht erreichbar" : "unbekannt" });
    const grenze = m !== "PUT" ? 0 : pfad.startsWith("/pause/") ? 500 : pfad.startsWith("/eigen/") ? 8192 : 0;
    if (grenze && Buffer.byteLength(a.text) > grenze) return antwort(a, 413, { error: "zu groß" });
    const key = (a.kopf["x-castle-key"] || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(key)) return antwort(a, 401, { error: "Zugang fehlt" });
    const t = /^\/(blob|pause|eigen)\/([a-z]{1,12})$/.exec(pfad);
    if (!t) return antwort(a, 404, { error: "unbekannt" });
    d.gesehen.push({ pfad, methode: m, key, geraet: a.kopf["x-castle-geraet"] || "" });
    const [, art, name] = t;
    if (art === "blob") {
      if (!["privat", "kalender", "kater", "verlauf"].includes(name)) return antwort(a, 404, { error: "unbekannt" });
      if (m !== "GET") return antwort(a, 405, { error: "nicht erlaubt" });
      const bis = gesperrt(), b = d.ablagen[name];
      if (bis) return antwort(a, 429, { error: "gesperrt", bis });
      if (!b) return antwort(a, 404, { error: "leer" });
      return passt(b, key) ? antwort(a, 200, { inhalt: b.inhalt, t: b.t }) : antwort(a, 401, { error: "Zugang falsch", rest: fehlversuch(name + "\n" + key) });
    }
    if (name !== "privat") return antwort(a, 404, { error: "unbekannt" });
    if (m !== "GET" && m !== "PUT") return antwort(a, 405, { error: "nicht erlaubt" });
    const nein = mitSchluessel(a, key);
    if (nein) return nein;
    if (art === "pause") {
      if (d.pause && d.pause.bis && d.pause.bis <= d.jetzt) d.pause = null;   // abgelaufen: Abruf läuft wieder
      if (m === "GET") return antwort(a, 200, { pause: d.pause });
      let body; try { body = JSON.parse(a.text); } catch { return antwort(a, 400, { error: "kein JSON" }); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return antwort(a, 400, { error: "unbekannt" });
      d.pauseGesetzt.push(body);
      if (body.aus === true && Object.keys(body).length === 1) { d.pause = null; return antwort(a, 200, { pause: null }); }
      if (!Object.hasOwn(body, "bis") || Object.keys(body).length !== 1) return antwort(a, 400, { error: "unbekannt" });
      const ende = body.bis;
      if (ende !== null && !(Number.isFinite(ende) && ende > d.jetzt && ende <= d.jetzt + 401 * 864e5)) return antwort(a, 400, { error: "Ende ungültig" });
      d.pause = { seit: d.jetzt, bis: ende };
      return antwort(a, 200, { pause: d.pause });
    }
    const stand = d.eigen && Number.isFinite(d.eigen.stand) ? d.eigen.stand : null;
    if (m === "GET") return antwort(a, 200, { stand, daten: stand === null ? null : d.eigen.daten });
    let body; try { body = JSON.parse(a.text); } catch { return antwort(a, 400, { error: "kein JSON" }); }
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 2 || !Object.hasOwn(body, "daten") || !Object.hasOwn(body, "vorher")) return antwort(a, 400, { error: "unbekannt" });
    const daten = umschlag(body.daten), vorher = body.vorher;
    if (!daten) return antwort(a, 400, { error: "Inhalt ungültig" });
    if (vorher !== null && !(Number.isSafeInteger(vorher) && vorher >= 0)) return antwort(a, 400, { error: "Stand ungültig" });
    if (vorher !== stand) return antwort(a, 409, { stand });
    const neu = Math.max(d.jetzt, (stand ?? 0) + 1);
    d.eigen = { daten, stand: neu };
    d.schreibt.push({ vorher, daten, stand: neu });
    try { d.eigenKlar.push(entschluesseln(daten, pin)); } catch { d.eigenKlar.push(null); }   // nur der Prüflauf liest mit (der echte Dienst kann es nicht)
    return antwort(a, 200, { stand: neu });
  }];
  d.adresse = datei("daten", { url: dienstAdresse("daten") });
  d.quellen = [d.quelle, d.adresse];
  return d;
}

/* ---------- Nachgestellter Arbeitsweg-Dienst (Vertrag: weg/index.js): nur Fahrzeit, Stau und Abfahrt – nie eine Adresse ---------- */
export function wegDienst(o = {}) {
  const w = { pass: o.pass ?? WEG_PASS, jetzt: o.uhr ?? Date.UTC(2027, 0, 13, 9, 30), minuten: o.minuten ?? 28, stau: o.stau ?? 0, aus: false, stoer: null, fehl: 0, gesehen: [] };
  const kopf = { "cache-control": "no-store", "access-control-allow-origin": "https://sisko2891.github.io", "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "X-Castle-Pass, X-Castle-Geraet", "access-control-max-age": "600", vary: "Origin" };
  w.quelle = [new RegExp("^" + dienstAdresse("weg").replace(/[.]/g, "\\.") + "/"), a => {
    if (w.aus) return "aus";
    if (a.methode === "OPTIONS") return { status: 204, text: "", kopf };
    const j = (status, json) => ({ status, json, kopf });
    const pass = a.kopf["x-castle-pass"] || "";
    if (!pass) return j(401, { error: "Passwort fehlt" });
    if (w.fehl >= 5) return j(429, { error: "gesperrt", bis: w.jetzt + 15 * 60e3 });
    if (pass !== w.pass) return j(401, { error: "Passwort falsch", rest: Math.max(0, 5 - ++w.fehl) });
    w.gesehen.push({ pfad: a.url.pathname, suche: a.url.search, geraet: a.kopf["x-castle-geraet"] || "" });
    if (w.stoer) { const x = w.stoer(a); if (x !== undefined) return j(x.status, x.json); }
    if (a.url.pathname === "/check") return j(200, { ok: true });
    if (a.url.pathname !== "/verkehr") return j(404, { error: "unbekannt" });
    const t = new Date(a.url.searchParams.get("ankunft") || NaN);
    if (isNaN(t)) return j(400, { error: "Ankunftszeit fehlt" });
    if (t - w.jetzt < -5 * 60e3 || t - w.jetzt > 45 * 864e5) return j(400, { error: "Ankunftszeit außerhalb 0–45 Tage" });
    return j(200, { minuten: w.minuten, stau: w.stau, los: new Date(t.getTime() - w.minuten * 60e3).toISOString(), stand: new Date(w.jetzt).toISOString() });
  }];
  w.quellen = [w.quelle, datei("weg", { url: dienstAdresse("weg") })];
  return w;
}

/* ---------- Erfundene Welt: Dienstplan, Regeln, Stundenkonto, Termine ---------- */
export const REGELN = { wegVorlauf: 25, wegSchaetz: 35, nachtAb: "22:15", nachtBis: "06:45", nachtVorLos: 50, sieAb: "07:05", sieBis: "08:20", sieZurueck: "17:40" };
export const BOESE = '<img src=x onerror="window.__boese=1"><script>window.__boese=1</script>';   // muss überall wörtlich dastehen
const ein = (d, name, von = null, bis = null, mehr = {}) => ({ d, name, von, bis, ueber: !!(von && bis && bis <= von), gesperrt: false, bem: "", ...mehr });
export const FRUEH = ["Früh A", "06:13", "14:27"], SPAET = ["Spät B", "13:42", "21:56"], NACHT = ["Nacht C", "21:18", "06:36"];
const zeit = t => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");
// Ablage „privat“ wie vom Abgleich (fetch_privat.py): stand, eintraege [{d,name,von,bis,ueber,gesperrt,bem,bemAlt?,bemSeit?}], regeln, konto …
export function dienste(uhr, eintraege, mehr = {}) {
  const h = berlinTag(uhr);
  return { stand: zeit(uhr - 40 * 60e3), eintraege: eintraege.map(([n, ...e]) => ein(tagPlus(h, n), ...e)), regeln: REGELN, ...mehr };
}
// Ablage „kalender“ wie fetch_kalender.py: termine [{d,bis_d,von,bis,ganztag,titel,farbe}] – Blau = eigene, Grün = zweite Person
export const BLAU = "#3366cc", GRUEN = "#33aa55";
export function termine(uhr, liste, mehr = {}) {
  const h = berlinTag(uhr);
  return { stand: zeit(uhr - 50 * 60e3), termine: liste.map(([n, titel, von = null, bis = null, farbe = BLAU, tage = 0]) =>
    ({ d: tagPlus(h, n), bis_d: tagPlus(h, n + tage), von, bis, ganztag: !von, titel, farbe })), ...mehr };
}
// Gerät, auf dem die PIN (und ggf. Kalender-/Arbeitsweg-Passwort) schon gespeichert ist – spart je Seite das Eintippen.
// Die Seite speichert alles als JSON (store.set): Texte deshalb mit Anführungszeichen.
const js = x => JSON.stringify(x);
export const angemeldet = ({ pin = PIN, kal = false, weg = false, ...mehr } = {}) => ({ privatPin: js(pin),
  zugang: { privat: zugangMerker(pin, "privat"), ...(kal ? { kalender: zugangMerker(KAL_PASS, "kalender") } : {}) },
  ...(kal ? { kalenderPass: js(KAL_PASS) } : {}), ...(weg ? { wegPass: js(WEG_PASS) } : {}), ...mehr });


/* ---------- kleine Helfer für die Prüfungen ---------- */
const kurz = t => (t ?? "").replace(/\s+/g, " ").trim();
const DATEN = "katzingers-daten.";
export const offen = (s, was = "Dienste sichtbar") => s.warte(() => document.querySelector("#dn-inhalt")?.children.length > 0, { frist: 15000, was });
const zeilen = s => s.js(() => [...document.querySelectorAll("#dn-inhalt .dn-tag")].map(x => x.innerText.replace(/\s+/g, " ").trim()));
const zeile = (s, d) => s.js(d => document.querySelector(`#dn-inhalt .dn-tag[data-d="${d}"]`)?.innerText.replace(/\s+/g, " ").trim() ?? null, d);
export const lager = s => s.js(() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])));
const pinTippen = async (s, pin) => {
  await s.schreibe("#pin-input", pin); await s.tippe("#pin-form button");
  await s.warte(() => document.querySelector("#pin-err").textContent !== "Prüfe…", { frist: 15000, was: "PIN geprüft" });
  return kurz(await s.text("#pin-err"));
};
export const passtBreite = s => s.js(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth);
// nichts Eingeschleustes: kein Skript lief, kein fremdes Bild/Skript entstand aus einem Text
export const sauber = s => s.js(() => window.__boese === undefined && !document.querySelector('img[src="x"], body script:not([src])'));
const meldung = s => s.js(() => { const t = document.querySelector("#toast"); return t && !t.hidden ? document.querySelector("#toast-t").textContent : ""; });
const abruf = s => s.js(() => document.querySelector("#dn-abruf").innerText.replace(/\s+/g, " ").trim());
const hoStand = s => s.js(() => document.querySelector("#ho-wahl .ho-st")?.textContent ?? "");
const gedrueckt = s => s.js(() => [...document.querySelectorAll('#ho-wahl button[aria-pressed="true"]')].map(b => b.dataset.ho).filter(x => !x.endsWith("|U")));   // ohne „Urlaub“ (laut Kalender vorbelegt)
const sek = t => Math.floor(t / 1000);
// neu laden – erst wenn kein Abruf mehr unterwegs ist (ein mitten im Laden abgebrochener Abruf verwirrt sonst das Prüfgerüst)
const frisch = async s => { await s.ruhe(80); await s.neuLaden(); };
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

// Dienstplan der Prüfung (uhr = Mittwoch): jede Art von Eintrag einmal
const plan = (U, mehr = {}) => dienste(U, [
  [-1, ...SPAET],                                             // gestern: steht nicht mehr in der Liste
  [0, ...FRUEH],
  [1, ...SPAET, { bem: "Vertretung " + BOESE }],
  [2, "O"],
  [3, "", null, null, { gesperrt: true, bem: "Schulung", bemAlt: "Frühdienst", bemSeit: sek(U - 3 * 3600e3) }],
  [5, ...NACHT],
  [6, "Änd", null, null, { bem: "Tausch mit Spät", bemAlt: "alt", bemSeit: sek(U - 26 * 3600e3) }],
  [7, "K"],
  [8, "Sonderfrei", null, null, { bem: "Ausgleich" }],
  [9, "", null, null, { gesperrt: true, bem: "", bemAlt: "Lehrgang", bemSeit: sek(U - 2 * 3600e3) }],
  [20, ...FRUEH],
], { konto: { stand: new Date(U - 40 * 60e3).toISOString(), zeitraum: "Januar 2027", z: [{ k: "Z1", m: 754 }, { k: "Z2", m: -75, t: "Übertrag" }, { k: "Z3", m: 0 }], n: [{ t: "aktueller Monat", m: 600 }, { t: "Jahr", m: 1205 }] }, ...mehr });

export default async function (p) {
  const U = p.UHR, H = berlinTag(U), T = n => tagPlus(H, n);       // Mittwoch, 13.01.2027, 10:30 Uhr

  // ---------- PIN: gesperrt, falsche PIN, Sperre nach fünf Fehlversuchen, richtige PIN, was das Gerät behält
  {
    const d = speicher({ uhr: U, privat: plan(U) });
    const s = await p.seite({ hash: "dienst", quellen: d.quellen });
    p.eq("ohne PIN: Hinweis statt Dienste", kurz(await s.text("#dn-sperre-t")), "Dienste, Stundenkonto und Fahrzeit sind mit der PIN geschützt.");
    p.wahr("ohne PIN: PIN-Feld da", await s.sichtbar("#pin-input"));
    p.eq("ohne PIN: keine Dienste, keine Auswahl, keine Namen", [await zeilen(s), await s.sichtbar("#ho-wahl"), await s.sichtbar("#namen"), await s.sichtbar("#dn-konto"), await s.sichtbar("#dn-abruf")], [[], false, false, false, false]);
    p.eq("ohne PIN: nichts Geschütztes abgerufen", d.gesehen, []);
    p.eq("falsche PIN: Meldung mit Restversuchen", await pinTippen(s, "pin-9999-falsch"), "PIN falsch (noch 4 Versuche)");
    const g = d.gesehen.at(-1), geraet = JSON.parse((await lager(s)).geraet);
    p.eq("PIN geht nur als abgeleiteter Schlüssel hinaus", [g.pfad, g.methode, g.key], ["/blob/privat", "GET", zugangSchluessel("pin-9999-falsch", "privat")]);
    p.wahr("Gerätekennung im Kopf, wie gespeichert", /^[0-9a-f]{32}$/.test(g.geraet) && g.geraet === geraet);
    p.eq("falsche PIN: nichts gezeigt, nichts gemerkt", [await zeilen(s), Object.keys(await lager(s)).filter(k => /privatPin|ablage|zugang/.test(k)), await s.js(() => document.querySelector("#pin-input").value)], [[], [], "pin-9999-falsch"]);
    p.eq("dieselbe falsche PIN zählt nicht doppelt", await pinTippen(s, "pin-9999-falsch"), "PIN falsch (noch 4 Versuche)");
    for (const n of [1, 2]) await pinTippen(s, "pin-falsch-" + n);
    p.eq("vierter Fehlversuch: Einzahl", await pinTippen(s, "pin-falsch-3"), "PIN falsch (noch 1 Versuch)");
    p.eq("fünfter Fehlversuch", await pinTippen(s, "pin-falsch-4"), "PIN falsch (noch 0 Versuche)");
    p.eq("gesperrt: auch die richtige PIN öffnet nicht", await pinTippen(s, PIN), "Zu viele Fehlversuche – gesperrt bis 10:45");
    p.eq("gesperrt: nichts gezeigt, nichts gemerkt", [await zeilen(s), Object.keys(await lager(s)).filter(k => /privatPin|ablage:privat/.test(k))], [[], []]);
    d.jetzt += 16 * 60e3;                                   // Sperre abgelaufen
    await s.schreibe("#pin-input", PIN); await s.tippe("#pin-form button");
    await offen(s, "richtige PIN öffnet");
    p.eq("richtige PIN: Feld weg und leer, Hinweis weg", [await s.sichtbar("#pin-form"), await s.js(() => document.querySelector("#pin-input").value), kurz(await s.text("#dn-sperre-t"))], [false, "", ""]);
    p.eq("richtige PIN: heute steht da", (await zeile(s, T(0))), "Heute Mi 13.01. 06:13–14:27 Früh A Büro");
    await s.warte(() => localStorage.getItem("ablage:privat") && localStorage.getItem("zugang"), { was: "Ablage gemerkt" });
    const l = await lager(s);
    // README „Schutz der privaten Daten“: die PIN bleibt auf dem Gerät (im Klartext), die Dienste nur verschlüsselt
    p.eq("Gerät merkt die PIN", l.privatPin, JSON.stringify(PIN));
    p.eq("Gerät merkt den bestätigten Zugang", JSON.parse(l.zugang).privat, zugangMerker(PIN, "privat"));
    p.eq("Gerät merkt die Dienste nur als verschlüsselte Hülle", JSON.parse(l["ablage:privat"]), d.ablagen.privat.inhalt);
    const alles = JSON.stringify(l) + JSON.stringify(await s.js(() => Object.fromEntries(Object.keys(sessionStorage).map(k => [k, sessionStorage.getItem(k)]))));
    p.eq("kein Klartext der Dienste im Speicher des Geräts", ["Früh A", "Spät B", "Schulung", "06:13", "Vertretung", "Januar 2027"].filter(x => alles.includes(x)), []);
    const an = s.an(DATEN);
    p.eq("nichts Geheimes in einer Adresse", an.filter(a => /[?#]/.test(a.url.replace(/^https:\/\/[^/]+/, "")) || a.url.includes("pin") || a.url.includes(g.key)).map(a => a.url), []);
    p.eq("nur der Speicher bekommt den Schlüssel", s.abrufe.filter(a => a.kopf["x-castle-key"] && !a.url.includes(DATEN)).map(a => a.url), []);
    // neu geladen: ohne Eintippen wieder da
    const vor = d.gesehen.length;
    await frisch(s); await offen(s, "nach Neuladen ohne PIN-Eingabe");
    p.wahr("Neuladen: Dienste frisch geholt", d.gesehen.slice(vor).some(x => x.pfad === "/blob/privat" && x.key === zugangSchluessel(PIN, "privat")));
    p.eq("Neuladen: kein PIN-Feld", await s.sichtbar("#pin-form"), false);
    await s.zu();
  }

  // ---------- Ablage passt nicht zur (vom Speicher bestätigten) PIN: ehrliche Meldung statt „PIN falsch“
  {
    const d = speicher({ uhr: U, privat: null });
    d.ablegen("privat", plan(U), "andere-pin-erfunden", { p: zugangHash(PIN, "privat") });
    const s = await p.seite({ hash: "dienst", quellen: d.quellen });
    p.eq("Ablage nicht lesbar: Meldung nennt die Ablage, nicht die PIN", await pinTippen(s, PIN), "Abgelegte Dienste nicht lesbar – nach dem nächsten Abgleich erneut versuchen");
    p.eq("Ablage nicht lesbar: nichts gezeigt, weder PIN noch Ablage gemerkt", [await zeilen(s), Object.keys(await lager(s)).filter(k => /privatPin|ablage:privat/.test(k))], [[], []]);
    await s.zu();
  }

  // ---------- Dienstliste: alle Arten von Einträgen, Stand, Stundenkonto, böse Texte, Breiten
  {
    const d = speicher({ uhr: U, privat: plan(U) });
    const s = await p.seite({ hash: "dienst", quellen: [...d.quellen, datei("ferien", { stand: new Date(U).toISOString(), ferien: [{ name: "Probeferien <b>", von: T(5), bis: T(6) }] })], speicher: angemeldet() });
    await offen(s);
    await s.warte(() => document.querySelector("#ho-wahl .wahl"), { was: "Auswahl geladen" });
    p.eq("Wochen", await s.js(() => [...document.querySelectorAll("#dn-inhalt .dn-w h3")].map(x => x.innerText.replace(/\s+/g, " ").trim())),
      ["Diese Woche KW 2 · 13.–16.01.", "Nächste Woche KW 3 · 18.–22.01.", "KW 5 02.02."]);
    // gestern fehlt; „O“ heißt frei; „+1“ endet am Folgetag; am Ende jeder Werktagszeile der Tag der zweiten Person (ohne Auswahl: Büro)
    p.eq("Zeilen: jede Art von Eintrag", await zeilen(s), ["Heute Mi 13.01. 06:13–14:27 Früh A Büro", "Do 14.01. 13:42–21:56 Spät B Vertretung " + BOESE + " Büro", "Fr 15.01. frei Büro",
      "Sa 16.01. gesperrt Schulung geändert Mi., 13.01. 07:30 · vorher Frühdienst", "Mo 18.01. Ferien 21:18–06:36 +1 Nacht C Büro", "Di 19.01. Ferien Änd Tausch mit Spät geändert Di., 12.01. 08:30 · vorher alt Büro",
      "Mi 20.01. krank Büro", "Do 21.01. Sonderfrei Ausgleich Büro", "Fr 22.01. gesperrt Bemerkung entfernt geändert Mi., 13.01. 08:30 · vorher Lehrgang Büro", "Di 02.02. 06:13–14:27 Früh A Büro"]);
    p.eq("Zeilen: Art, heute, Wochenende, geändert", await s.js(() => [...document.querySelectorAll("#dn-inhalt .dn-tag")].map(x => x.className.replace("dn-tag ", ""))),
      ["work heute", "work", "free", "closed we aend", "work", "sonder aend", "krank", "free", "closed aend", "work"]);
    p.eq("Ferien: Name als Hinweis, wörtlich", await s.js(() => [...document.querySelectorAll("#dn-inhalt .dn-fe")].map(x => x.closest(".dn-tag").dataset.d + " " + x.title)), [T(5) + " Probeferien <b>", T(6) + " Probeferien <b>"]);
    p.eq("Stand", [await s.text("#dn-stand"), await s.js(() => document.querySelector("#dn-stand").classList.contains("alt"))], ["Stand Mi., 13.01. 09:50", false]);
    p.eq("Stundenkonto", kurz(await s.text("#dn-konto")), "StundenkontoJanuar 2027 Z1 +12:34h Z2 −1:15h Übertrag Z3 0:00h Nachtstunden aktueller Monat 10:00 Jahr 20:05");
    p.eq("Abruf", await abruf(s), "Dienste werden automatisch abgerufen Pausieren");
    p.wahr("böser Text steht wörtlich da", (await zeile(s, T(1))).includes(BOESE));
    p.wahr("nichts eingeschleust", await sauber(s));
    for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [390, 844]]) {
      await s.groesse(b, h);
      p.wahr(`kein Querrollen bei ${b}×${h}`, await passtBreite(s));
      p.wahr(`Liste und Auswahl sichtbar bei ${b}×${h}`, await s.sichtbar("#dn-inhalt .dn-tag") && await s.sichtbar("#ho-wahl .wahl"));
    }
    p.wahr("Handy: Auswahl steht vor der Liste", await s.js(() => { const y = q => document.querySelector(q).getBoundingClientRect().top; return y("#ho-wahl") < y("#dn-inhalt"); }));
    await s.groesse(1180, 820);

    // --- neuer Stand vom Abgleich, je einmal neu geladen
    const neu = async (klar, was) => { d.neu(klar); await frisch(s); await offen(s, was); return [await s.text("#dn-stand"), await s.js(() => document.querySelector("#dn-stand").classList.contains("alt"))]; };
    const lang = "Sehrlangerdienstname".repeat(12);
    p.eq("Stand über 18 Stunden alt: Warnung", await neu({ ...plan(U), stand: new Date(U - 19 * 3600e3).toISOString() }, "alter Stand"), ["Stand Di., 12.01. 15:30 – Abruf klappt gerade nicht", true]);
    p.eq("Stand knapp unter 18 Stunden: keine Warnung", await neu({ ...plan(U), stand: new Date(U - 17.9 * 3600e3).toISOString() }, "fast alter Stand"), ["Stand Di., 12.01. 16:36", false]);
    p.eq("Stand aus der Zukunft: keine Warnung, kein Absturz", await neu({ ...plan(U), stand: new Date(U + 5 * 3600e3).toISOString() }, "Stand voraus"), ["Stand Mi., 13.01. 15:30", false]);
    p.eq("Stand unlesbar: keine Zeile, Dienste bleiben", [await neu({ ...plan(U), stand: "gestern" }, "Stand unlesbar"), (await zeilen(s)).length], [["", false], 10]);
    p.eq("schwache PIN und fehlende Regeln: Warnung", await neu({ ...plan(U), pinSchwach: true, regeln: {} }, "Warnungen"),
      ["Stand Mi., 13.01. 09:50 · ⚠ Dienst-PIN zu schwach – bitte in GitHub ändern (mind. 10 Zeichen, Buchstaben und Ziffern) · ⚠ Regeln fehlen – Secret REGELN setzen (siehe README)", true]);
    p.eq("Bemerkungen gesperrter Tage über 18 Stunden älter als die Dienste", await neu({ ...plan(U), bemStand: new Date(U - 20 * 3600e3).toISOString() }, "Bemerkungen alt"), ["Stand Mi., 13.01. 09:50 · Bemerkungen gesperrter Tage: Stand Di., 12.01. 14:30", true]);
    p.eq("Bemerkungen gesperrter Tage vom Vorabend: kein Hinweis", await neu({ ...plan(U), bemStand: new Date(U - 14 * 3600e3).toISOString() }, "Bemerkungen vom Vorabend"), ["Stand Mi., 13.01. 09:50", false]);
    // kaputtes Stundenkonto, überlange und böse Texte, Unsinn in den Einträgen
    await neu(dienste(U, [[0, lang, "06:13", "14:27", { bem: lang }], [1, BOESE, null, null, { bem: BOESE }], [2, "", null, null, { gesperrt: true, bem: BOESE, bemAlt: BOESE, bemSeit: sek(U) }], [3, "Änd", null, null, { bem: BOESE }]],
      { konto: { stand: "nie", zeitraum: BOESE, z: [{ k: BOESE, m: 61, t: BOESE }, { k: "Z9", m: "viel" }, null, { k: "Z2", m: 1e9 }, { k: "Z3", m: 0 }], n: "nichts" } }), "böse Texte");
    p.eq("Stundenkonto: nur brauchbare Werte, Texte gekürzt und wörtlich", kurz(await s.text("#dn-konto")), "Stundenkonto" + BOESE.slice(0, 40) + " " + BOESE.slice(0, 8) + " +1:01h " + BOESE.slice(0, 40) + " Z3 0:00h");
    p.eq("böse Texte in Name, Bemerkung, Sperre, Änderung: wörtlich", (await zeilen(s)).slice(1).map(z => z.split(BOESE).length - 1), [2, 2, 1]);
    p.wahr("nichts eingeschleust (böse Texte)", await sauber(s));
    for (const [b, h] of [[1180, 820], [390, 844]]) { await s.groesse(b, h); p.wahr(`überlange Texte: kein Querrollen bei ${b}`, await passtBreite(s)); }
    await s.groesse(1180, 820);
    // gesperrte Tage mit Vermutung (Feld „vm“ vom Abgleich): Zeit und Platz blass mit „vermutlich“, „gesperrt“ bleibt daneben stehen
    const zu = (vm, mehr = {}) => ["", null, null, { gesperrt: true, vm, ...mehr }], V = { von: "13:42", bis: "21:56" }, VN = { von: "21:18", bis: "06:36", bem: "Halle-03" };
    await neu(dienste(U, [[0, ...zu({ ...V, bem: "Halle-01" })], [1, ...zu(VN, { bem: "Halle-02", bemAlt: "Halle-04", bemSeit: sek(U - 3 * 3600e3) })], [2, ...zu({ frei: true })], [3, ...zu(VN)], [3, ...FRUEH],
      [5, ...zu(VN, { bem: "", bemAlt: "Halle-04", bemSeit: sek(U - 2 * 3600e3) })], [6, ...zu({ ...V, bem: BOESE })], [7, ...zu(undefined, { bem: "Schulung" })]]), "Vermutungen");
    p.eq("gesperrt mit Vermutung: Zeit, Platz und freier Tag als „vermutlich“; die eigene Bemerkung geht vor; neben einem offenen Dienst nach Uhrzeit", await zeilen(s), [
      "Heute Mi 13.01. 13:42–21:56 vermutlich gesperrt Halle-01 Büro", "Do 14.01. 21:18–06:36 +1 vermutlich gesperrt Halle-02 geändert Mi., 13.01. 07:30 · vorher Halle-04 Büro", "Fr 15.01. vermutlich frei gesperrt Büro",
      "Sa 16.01. 06:13–14:27 Früh A 21:18–06:36 +1 vermutlich gesperrt Halle-03", "Mo 18.01. Ferien 21:18–06:36 +1 vermutlich gesperrt Bemerkung entfernt geändert Mi., 13.01. 08:30 · vorher Halle-04 Büro",
      "Di 19.01. Ferien 13:42–21:56 vermutlich gesperrt " + BOESE + " Büro", "Mi 20.01. gesperrt Schulung Büro"]);
    p.eq("gesperrt mit Vermutung: bleibt ein gesperrter Tag, nicht frei und nicht Dienst", await s.js(() => [...document.querySelectorAll("#dn-inhalt .dn-tag")].map(x => x.className.replace("dn-tag ", ""))),
      ["closed heute", "closed aend", "closed", "work we", "closed aend", "closed", "closed"]);
    p.wahr("nichts eingeschleust (Vermutung)", await sauber(s));
    for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [390, 844]]) {
      await s.groesse(b, h);
      p.eq(`Vermutung bei ${b}: Zeit und „vermutlich“ in einer Zeile, kein Querrollen`, [await s.js(() => [...document.querySelectorAll("#dn-inhalt .dn-z.dn-vm")].map(x => {
        const a = x.getBoundingClientRect(), n = x.querySelector(".dn-n").getBoundingClientRect(); return n.height > 0 && a.height < 2 * n.height && n.right <= a.right + 1; })), await passtBreite(s)], [[true, true, true, true, true], true]);
    }
    await s.groesse(1180, 820);
    await neu(dienste(U, [[0, ...zu("13:42")], [1, ...zu({ von: "25:00", bis: "21:56" })], [2, ...zu({ von: "13:42" })], [3, ...zu([1])], [5, ...FRUEH, { vm: V }], [6, "O", null, null, { vm: V }], [7, ...zu({ ...V, bem: { a: 1 } })], [8, ...zu({ frei: "ja" })]]), "Vermutung unbrauchbar");
    p.eq("Vermutung unbrauchbar oder an einem offenen Tag: wird nicht gezeigt", await zeilen(s), ["Heute Mi 13.01. gesperrt Büro", "Do 14.01. gesperrt Büro", "Fr 15.01. gesperrt Büro", "Sa 16.01. gesperrt", "Mo 18.01. Ferien 06:13–14:27 Früh A Büro",
      "Di 19.01. Ferien frei Büro", "Mi 20.01. 13:42–21:56 vermutlich gesperrt Büro", "Do 21.01. gesperrt Büro"]);
    await neu({ stand: new Date(U).toISOString(), eintraege: [] }, "keine Einträge");
    p.eq("keine Einträge: nur heute, ohne Eintrag", await zeilen(s), ["Heute Mi 13.01. kein Eintrag Büro"]);
    // formfremde Ablage (Einträge keine Liste): die Seite bleibt offen statt abzustürzen; kleines Minus im Konto ohne „−0:00“
    await neu({ stand: new Date(U).toISOString(), eintraege: { kaputt: true }, konto: { z: [{ k: "Z1", m: -0.4 }, { k: "Z2", m: -0.6 }] } }, "Einträge keine Liste");
    p.eq("Einträge keine Liste: nur heute, ohne Eintrag", await zeilen(s), ["Heute Mi 13.01. kein Eintrag Büro"]);
    p.wahr("Stundenkonto: −0,4 min zeigt 0:00h, −0,6 min zeigt −0:01h", /Z1 0:00h Z2 −0:01h/.test(kurz(await s.text("#dn-konto"))));
    await s.zu();
  }

  // ---------- laufender Nachtdienst nach Mitternacht; Zeitumstellung
  {
    const U2 = U - 7 * 3600e3;                                   // Mittwoch 03:30 Uhr
    const d = speicher({ uhr: U2, privat: dienste(U2, [[-1, ...NACHT], [0, ...NACHT], [1, "O"]]) });
    const s = await p.seite({ hash: "dienst", uhr: U2, quellen: d.quellen, speicher: angemeldet() });
    await offen(s);
    p.eq("Nachtdienst von gestern läuft noch", await zeilen(s), ["Heute Mi 13.01. Nachtdienst von gestern läuft bis 06:36 21:18–06:36 +1 Nacht C Büro", "Do 14.01. frei Büro"]);
    await s.zu();
  }
  {
    const U3 = Date.UTC(2027, 2, 27, 9, 30);                               // Samstag vor der Umstellung auf Sommerzeit, 10:30 Uhr
    const d = speicher({ uhr: U3, privat: dienste(U3, [[0, ...FRUEH], [1, ...NACHT], [2, ...FRUEH], [3, "O"]]) });
    const s = await p.seite({ hash: "dienst", uhr: U3, quellen: d.quellen, speicher: angemeldet() });
    await offen(s);
    p.eq("Zeitumstellung: Tage lückenlos, Feiertag benannt", await zeilen(s), ["Heute Sa 27.03. 06:13–14:27 Früh A", "So 28.03. 21:18–06:36 +1 Nacht C", "Mo 29.03. Feiertag · Ostermontag 06:13–14:27 Früh A", "Di 30.03. frei Büro"]);
    await s.warte(() => document.querySelector('#dn-abruf [data-ab="wahl"]'), { was: "Abruf-Zeile" });
    await s.tippe('#dn-abruf [data-ab="wahl"]'); await s.tippe('#dn-abruf [data-ab-art="w1"]');
    p.eq("Zeitumstellung: Vorschau", await s.text("#dn-abruf .ab-vorschau"), "Abruf wieder ab Sa., 03.04.");
    await s.tippe('#dn-abruf [data-ab="pausieren"]');
    await s.warte(() => document.querySelector("#dn-abruf .ab-an"), { was: "pausiert" });
    p.eq("Zeitumstellung: Pause endet um 0 Uhr Ortszeit (Sommerzeit)", d.pauseGesetzt, [{ bis: Date.UTC(2027, 3, 2, 22, 0) }]);
    p.eq("Zeitumstellung: Anzeige", await abruf(s), "Automatischer Abruf pausiert wieder ab Sa., 03.04. · seit Sa., 27.03. Fortsetzen");
    await s.zu();
  }

  // ---------- Abruf pausieren: jede Wahl, Abbrechen, Fortsetzen, Fehler, was hinausgeht
  {
    const d = speicher({ uhr: U, privat: plan(U) });
    const s = await p.seite({ hash: "dienst", quellen: d.quellen, speicher: angemeldet() });
    await offen(s);
    await s.warte(() => document.querySelector('#dn-abruf [data-ab="wahl"]'), { was: "Abruf-Zeile" });
    const wahl = () => s.js(() => [...document.querySelectorAll("#dn-abruf [data-ab-art]")].map(b => b.textContent + (b.getAttribute("aria-pressed") === "true" ? " ✓" : "")));
    const vorschau = () => s.text("#dn-abruf .ab-vorschau");
    await s.tippe('#dn-abruf [data-ab="wahl"]');
    p.eq("Auswahl: fünf Möglichkeiten, vorbelegt „bis ich fortsetze“", await wahl(), ["1 Woche", "2 Wochen", "4 Wochen", "bis Datum", "bis ich fortsetze ✓"]);
    p.eq("Vorschau offen", await vorschau(), "Abruf erst wieder, wenn du fortsetzt");
    await s.tippe('[data-ab-art="w1"]'); p.eq("Vorschau 1 Woche", await vorschau(), "Abruf wieder ab Mi., 20.01.");
    await s.tippe('[data-ab-art="w4"]'); p.eq("Vorschau 4 Wochen", await vorschau(), "Abruf wieder ab Mi., 10.02.");
    await s.tippe('[data-ab="abbrechen"]');
    p.eq("Abbrechen: nichts gesendet, alles wie vorher", [await abruf(s), d.pauseGesetzt], ["Dienste werden automatisch abgerufen Pausieren", []]);
    // 2 Wochen
    await s.tippe('[data-ab="wahl"]'); await s.tippe('[data-ab-art="w2"]'); p.eq("Wahl 2 Wochen markiert", (await wahl())[1], "2 Wochen ✓");
    await s.tippe('[data-ab="pausieren"]'); await s.warte(() => document.querySelector("#dn-abruf .ab-an"), { was: "pausiert" });
    p.eq("2 Wochen: Ende = 0 Uhr Ortszeit in 14 Tagen", d.pauseGesetzt.at(-1), { bis: Date.UTC(2027, 0, 26, 23, 0) });
    const put = s.an(DATEN + "").filter(a => a.methode === "PUT").at(-1);
    p.eq("Pause: Weg, Schlüssel, Gerät, Art", [new URL(put.url).pathname + new URL(put.url).search, put.kopf["x-castle-key"], put.kopf["x-castle-geraet"], put.kopf["content-type"]],
      ["/pause/privat", zugangSchluessel(PIN, "privat"), JSON.parse((await lager(s)).geraet), "application/json"]);
    p.eq("pausiert: Anzeige", await abruf(s), "Automatischer Abruf pausiert wieder ab Mi., 27.01. · seit Mi., 13.01. Fortsetzen");
    p.eq("pausiert: Meldung", await meldung(s), "Dienstabruf pausiert");
    p.eq("pausiert: Stand-Zeile sagt es", await s.text("#dn-stand"), "Stand Mi., 13.01. 09:50 · Abruf pausiert");
    await frisch(s); await offen(s); await s.warte(() => document.querySelector("#dn-abruf .ab-an"), { was: "Pause nach Neuladen" });
    p.eq("Pause bleibt nach Neuladen (kommt vom Speicher)", await abruf(s), "Automatischer Abruf pausiert wieder ab Mi., 27.01. · seit Mi., 13.01. Fortsetzen");
    await s.tippe('[data-ab="fortsetzen"]'); await s.warte(() => document.querySelector("#dn-abruf .ab-aus"), { was: "läuft wieder" });
    p.eq("Fortsetzen: Auftrag, Anzeige, Meldung", [d.pauseGesetzt.at(-1), await abruf(s), await meldung(s)], [{ aus: true }, "Dienste werden automatisch abgerufen Pausieren", "Dienstabruf läuft wieder – die Dienste kommen mit dem nächsten Abruf"]);
    // bis Datum
    await s.tippe('[data-ab="wahl"]'); await s.tippe('[data-ab-art="tag"]');
    p.eq("Datum: vorbelegt in 14 Tagen, frühestens morgen, höchstens 400 Tage", await s.js(() => { const i = document.querySelector("#ab-tag"); return [i.value, i.min, i.max]; }), [T(14), T(1), T(400)]);
    const datum = v => s.js(v => { const i = document.querySelector("#ab-tag"); i.value = v; i.dispatchEvent(new Event("change", { bubbles: true })); }, v);
    const n0 = d.pauseGesetzt.length;
    await datum(T(0)); await s.tippe('[data-ab="pausieren"]');
    p.eq("Datum heute: abgelehnt, nichts gesendet", [await s.text("#dn-abruf .ab-fehler"), d.pauseGesetzt.length - n0], ["Bitte einen Tag ab morgen wählen.", 0]);
    await datum(""); p.eq("Datum leer: Vorschau bittet um ein Datum", await vorschau(), "Bitte ein Datum wählen");
    await datum(T(3)); p.eq("Datum gewählt: Vorschau", [await vorschau(), await s.js(() => !document.querySelector("#dn-abruf .ab-fehler"))], ["Abruf wieder ab Sa., 16.01.", true]);
    await s.tippe('[data-ab="pausieren"]'); await s.warte(() => document.querySelector("#dn-abruf .ab-an"), { was: "bis Datum pausiert" });
    p.eq("bis Datum: Ende = 0 Uhr dieses Tages", [d.pauseGesetzt.at(-1), await abruf(s)], [{ bis: Date.UTC(2027, 0, 15, 23, 0) }, "Automatischer Abruf pausiert wieder ab Sa., 16.01. · seit Mi., 13.01. Fortsetzen"]);
    // Fehler beim Fortsetzen und beim Pausieren
    d.stoer = a => a.methode === "PUT" ? { status: 500, json: { error: "Speicher klemmt " + BOESE } } : undefined;
    await s.tippe('[data-ab="fortsetzen"]'); await s.warte(() => document.querySelector("#dn-abruf .ab-fehler"), { was: "Fehler gezeigt" });
    p.eq("Fortsetzen scheitert: Meldung, Pause bleibt", await abruf(s), "Automatischer Abruf pausiert wieder ab Sa., 16.01. · seit Mi., 13.01. Fortsetzen Nicht gespeichert: Speicher klemmt " + BOESE);
    d.stoer = null; await s.tippe('[data-ab="fortsetzen"]'); await s.warte(() => document.querySelector("#dn-abruf .ab-aus"), { was: "läuft wieder" });
    await s.tippe('[data-ab="wahl"]');
    d.stoer = a => a.methode === "PUT" ? { status: 429, json: { error: "gesperrt", bis: U + 9e5 } } : undefined;
    await s.tippe('[data-ab="pausieren"]'); await s.warte(() => document.querySelector("#dn-abruf .ab-fehler"), { was: "Fehler gezeigt" });
    p.eq("Pausieren bei Sperre: Meldung, Auswahl bleibt offen", [await s.text("#dn-abruf .ab-fehler"), (await wahl()).length], ["Nicht gespeichert: gesperrt", 5]);
    d.stoer = null; d.aus = true;
    await s.tippe('[data-ab="pausieren"]'); await s.warte(() => /Verbindung/.test(document.querySelector("#dn-abruf .ab-fehler")?.textContent), { was: "Ausfall gezeigt" });
    p.eq("Pausieren ohne Netz", await s.text("#dn-abruf .ab-fehler"), "Nicht gespeichert: keine Verbindung");
    d.aus = false;
    await s.tippe('[data-ab="pausieren"]'); await s.warte(() => document.querySelector("#dn-abruf .ab-an"), { was: "offen pausiert" });
    p.eq("bis ich fortsetze: Auftrag und Anzeige", [d.pauseGesetzt.at(-1), await abruf(s)], [{ bis: null }, "Automatischer Abruf pausiert bis du fortsetzt · seit Mi., 13.01. Fortsetzen"]);
    p.wahr("nichts eingeschleust (Fehlertext)", await sauber(s));
    // Übersicht nennt die Pause
    await s.gehe("start"); await s.warte(() => document.querySelector("#werwo")?.children.length, { was: "Übersicht" });
    p.wahr("Übersicht: Feld nennt die Pause", kurz(await s.text("#duty-days")).includes("Abruf pausiert"));
    await s.gehe("dienst");
    // offene Auswahl bleibt nicht stehen: zwei Minuten ohne Berührung → zurück zur Übersicht, Auswahl zu
    await s.tippe('[data-ab="fortsetzen"]'); await s.warte(() => document.querySelector("#dn-abruf .ab-aus"), { was: "läuft wieder" });
    await s.tippe('[data-ab="wahl"]'); p.eq("Auswahl offen", (await wahl()).length, 5);
    await s.zeit(140e3);
    p.eq("gut zwei Minuten Ruhe: Übersicht", await s.js(() => location.hash), "#start");
    const gefragt = () => s.an("/pause/privat").filter(a => a.methode === "GET").length, n1 = gefragt();
    await s.gehe("dienst");
    p.eq("zurück auf „Dienst“: Auswahl ist zu", [(await wahl()).length, await abruf(s)], [0, "Dienste werden automatisch abgerufen Pausieren"]);
    // „Dienst“ fragt beim Öffnen selbst nach der Pause: diese Antwort abwarten – mit der neuen PIN meldete sonst schon sie die Seite ab
    for (const bis = Date.now() + 5000; gefragt() === n1 && Date.now() < bis;) await new Promise(r => setTimeout(r, 15));
    await s.ruhe(); p.eq("zurück auf „Dienst“: fragt einmal nach der Pause", gefragt() - n1, 1);
    // PIN inzwischen geändert: Auftrag abgelehnt → Dienste weg, PIN-Feld
    d.ablagen.privat.zugang = { p: "0".repeat(64) };
    await s.tippe('[data-ab="wahl"]'); await s.tippe('[data-ab="pausieren"]');
    await s.warte(() => !document.querySelector("#pin-form").hidden, { was: "PIN-Feld" });
    p.eq("PIN passt nicht mehr: Meldung, Dienste weg", [await meldung(s), await zeilen(s), await s.sichtbar("#ho-wahl"), await s.sichtbar("#dn-abruf")], ["PIN passt nicht mehr – bitte neu eingeben", [], false, false]);
    const l = await lager(s);
    p.eq("PIN passt nicht mehr: Ablage vom Gerät entfernt", [l["ablage:privat"], l["ablage:eigen"]], ["null", "null"]);
    await s.zu();
  }

  // ---------- Homeoffice-Auswahl und Namen: im Browser verschlüsselt, gebündelt gespeichert
  {
    const kal = termine(U, [[8, "Urlaub Bergtour", null, null, GRUEN, 1], [5, "Urlaub von Alex", null, null, BLAU]]);
    const d = speicher({ uhr: U, privat: plan(U), kalender: kal });
    const s = await p.seite({ hash: "dienst", quellen: d.quellen, speicher: angemeldet({ kal: true }) });
    await offen(s); await s.warte(() => document.querySelector("#ho-wahl .wahl") && document.querySelector("#cal-stamp").textContent, { was: "Auswahl und Kalender geladen" });
    // (Befund, siehe Bericht: kommt der Kalender erst nach der Auswahl an, zeichnet die Seite die Auswahl nicht von selbst neu – daher einmal den Reiter wechseln)
    await s.gehe("start"); await s.gehe("dienst"); await s.warte(() => document.querySelector('#ho-wahl button[data-ho$="|U"]'), { was: "Urlaub aus dem Kalender" });
    const kn = (n, k) => `#ho-wahl button[data-ho="${T(n)}|${k}"]`;
    p.eq("Auswahl: zwei Wochen", await s.js(() => [...document.querySelectorAll("#ho-wahl .wahl .k")].map(x => x.innerText.replace(/\s+/g, " ").trim())),
      ["Diese Woche 3 Tage offen", "Nächste Woche 3 Tage offen · Do Urlaub laut Kalender · Fr Urlaub laut Kalender"]);
    // Urlaub zählt nur aus grünen Terminen (zweite Person): der blaue „Urlaub von Alex“ am Montag belegt nichts
    p.eq("Auswahl: Tage der zweiten Woche, Urlaub vorbelegt", await s.js(() => [...document.querySelectorAll("#ho-wahl .wahl")[1].querySelectorAll(".wt > div")].map(x => x.innerText.replace(/\s+/g, " ").trim())),
      ["Mo 18.01. Büro Homeoffice frei krank", "Di 19.01. Büro Homeoffice frei krank", "Mi 20.01. Büro Homeoffice frei krank", "Do 21.01. Büro Homeoffice frei krank Urlaub aus Kalender", "Fr 22.01. Büro Homeoffice frei krank Urlaub aus Kalender"]);
    p.eq("vergangene Tage sind fest", await s.js(() => [...document.querySelectorAll("#ho-wahl .vorbei")].map(x => [...x.querySelectorAll("button")].every(b => b.disabled))), [true, true]);
    p.eq("noch nichts gewählt, nichts gespeichert", [await gedrueckt(s), d.schreibt.length, await hoStand(s)], [[], 0, ""]);
    await s.tippe(kn(1, "H"));
    p.eq("Tipp: sofort markiert, noch nicht gesendet", [await gedrueckt(s), d.schreibt.length], [[T(1) + "|H"], 0]);
    p.eq("Tipp: Zeile der Dienstliste folgt", (await zeile(s, T(1))).endsWith("Homeoffice"), true);
    await s.zeit(1600); await s.warte(() => /^gespeichert/.test(document.querySelector("#ho-wahl .ho-st")?.textContent), { was: "gespeichert" });
    p.eq("gespeichert: Zeit steht da", await hoStand(s), "gespeichert 10:30");
    p.eq("gespeichert: Inhalt (entschlüsselt im nachgestellten Dienst)", [{ ...d.eigenKlar[0], geaendert: 0 }, d.eigenKlar[0].geaendert >= U && d.eigenKlar[0].geaendert < U + 5000], [{ v: 1, wochen: { [T(-2)]: { 4: "H" } }, geaendert: 0 }, true]);
    const w = d.schreibt[0];
    p.eq("gespeichert: erster Stand, Hülle auf 1024 Byte aufgefüllt", [w.vorher, b64Laenge(w.daten.ct), w.daten.iter], [null, 1024 + 16, 600000]);
    const put = s.an(DATEN).filter(a => a.methode === "PUT").at(-1);
    p.eq("gespeichert: Weg und Schlüssel", [new URL(put.url).pathname, put.kopf["x-castle-key"]], ["/eigen/privat", zugangSchluessel(PIN, "privat")]);
    p.wahr("gespeichert: kein Klartext im Auftrag", !/"wochen"|Homeoffice|"H"/.test(put.text));
    p.eq("Gerät merkt nur die Hülle", JSON.parse((await lager(s))["ablage:eigen"]), { stand: d.eigen.stand, daten: w.daten });
    // mehrere Tipps = ein Auftrag
    await s.tippe(kn(2, "K")); await s.tippe(kn(5, "F")); await s.tippe(kn(6, "B"));
    await s.zeit(1600); await s.warte(() => /^gespeichert/.test(document.querySelector("#ho-wahl .ho-st")?.textContent), { was: "gespeichert" });
    p.eq("drei Tipps: ein Auftrag mit allem, auf dem letzten Stand aufbauend", [d.schreibt.length, d.schreibt[1].vorher === d.schreibt[0].stand, d.eigenKlar[1].wochen], [2, true, { [T(-2)]: { 4: "H", 5: "K" }, [T(5)]: { 1: "F", 2: "B" } }]);
    p.eq("Zeilen folgen der Auswahl", await Promise.all([1, 2, 5, 6].map(async n => (await zeile(s, T(n))).split(" ").at(-1))), ["Homeoffice", "krank", "frei", "Büro"]);
    // nochmal auf die gewählte Angabe = wieder offen
    // nochmal auf die gewählte Angabe = wieder offen
    await s.tippe(kn(1, "H")); p.eq("nochmal getippt: wieder offen", (await gedrueckt(s)).includes(T(1) + "|H"), false);
    await s.zeit(1600); await s.warte(() => /^gespeichert/.test(document.querySelector("#ho-wahl .ho-st")?.textContent), { was: "gespeichert" });
    p.eq("abgewählt: aus dem Gespeicherten entfernt", d.eigenKlar.at(-1).wochen, { [T(-2)]: { 5: "K" }, [T(5)]: { 1: "F", 2: "B" } });
    // tippen und gleich zurück: nichts zu speichern
    const n3 = d.schreibt.length;
    await s.tippe(kn(1, "F")); await s.tippe(kn(1, "F")); await s.zeit(1600); await s.ruhe(150);
    p.eq("hin und zurück: kein Auftrag", d.schreibt.length - n3, 0);
    // inzwischen auf einem anderen Gerät geändert: neu lesen, eigene Änderung darauf anwenden
    d.eigenSetzen({ v: 1, wochen: { [T(5)]: { 3: "H" } }, geaendert: U - 1000 });
    await s.tippe(kn(1, "H")); await s.zeit(1600);
    await s.warte(() => /^gespeichert/.test(document.querySelector("#ho-wahl .ho-st")?.textContent) && document.querySelector('#ho-wahl [aria-pressed="true"][data-ho$="|H"]'), { was: "nach Konflikt gespeichert" });
    p.eq("Konflikt: fremder Stand bleibt, eigener Tipp kommt dazu", [d.eigenKlar.at(-1).wochen[T(-2)], d.eigenKlar.at(-1).wochen[T(5)], await gedrueckt(s)], [{ 4: "H" }, { 3: "H" }, [T(1) + "|H", T(7) + "|H"]]);
    // Speichern scheitert: Meldung, die Auswahl bleibt sichtbar, eine Minute später neuer Versuch
    d.stoer = a => a.methode === "PUT" ? { status: 500, json: { error: "voll " + BOESE } } : undefined;
    const n4 = d.schreibt.length;
    await s.tippe(kn(2, "F")); await s.zeit(1600); await s.warte(() => document.querySelector("#ho-wahl .ho-st.err"), { was: "Fehler beim Speichern" });
    p.eq("Speichern scheitert: Meldung und Auswahl bleiben", [await hoStand(s), (await gedrueckt(s)).includes(T(2) + "|F")], ["Nicht gespeichert: voll " + BOESE + " – neuer Versuch läuft", true]);
    d.stoer = null;
    await s.taste("Shift"); await s.zeit(61e3); await s.warte(() => /^gespeichert/.test(document.querySelector("#ho-wahl .ho-st")?.textContent), { was: "zweiter Versuch" });
    p.eq("neuer Versuch nach einer Minute: gespeichert", [d.schreibt.length - n4, d.eigenKlar.at(-1).wochen[T(-2)]], [1, { 4: "H", 5: "F" }]);
    d.stoer = a => a.methode === "PUT" ? { status: 429, json: { error: "zu oft" } } : undefined;
    await s.tippe(kn(5, "K")); await s.zeit(1600); await s.warte(() => document.querySelector("#ho-wahl .ho-st.err"), { was: "Fehler beim Speichern" });
    p.eq("zu oft gespeichert: Meldung", await hoStand(s), "Nicht gespeichert: zu oft oder gesperrt – neuer Versuch in 5 min");
    d.stoer = null;
    await s.taste("Shift"); await s.zeit(61e3); p.eq("zu oft: nach einer Minute noch kein Versuch", d.schreibt.length - n4, 1);
    for (let i = 0; i < 4; i++) { await s.taste("Shift"); await s.zeit(60e3); }
    await s.warte(() => /^gespeichert/.test(document.querySelector("#ho-wahl .ho-st")?.textContent), { was: "Versuch nach fünf Minuten" });
    p.eq("zu oft: nach fünf Minuten gespeichert", d.eigenKlar.at(-1).wochen[T(5)], { 1: "K", 3: "H" });

    // --- Namen
    p.eq("Namen: noch nicht eingerichtet, Überschrift ohne Namen", [await s.text("#namen-st"), kurz(await s.text("#ho-wahl h3"))], ["nicht eingerichtet", "Homeoffice Mo–Fr · ohne Auswahl gilt Büro"]);
    await s.tippe("#namen summary");
    const namen = async (du, sie) => { await s.schreibe("#namen-du", du); await s.schreibe("#namen-sie", sie); await s.tippe('#namen-form button[type="submit"]'); };
    const n5 = d.schreibt.length;
    await namen("Alex<b>", "Kim");
    p.eq("Namen: Zeichen außerhalb des Erlaubten abgelehnt", await s.text("#namen-err"), "Dein Name: nur Buchstaben, Leerzeichen, Bindestrich und Apostroph");
    await namen("Alex", "K".repeat(21));
    p.eq("Namen: zu lang abgelehnt", await s.text("#namen-err"), "Ihr Name: höchstens 20 Zeichen");
    await s.zeit(200); p.eq("Namen: abgelehnt = nichts gesendet", d.schreibt.length - n5, 0);
    await namen("Alex", "Kim");
    await s.zeit(100); await s.warte(() => /^gespeichert/.test(document.querySelector("#namen-st").textContent), { was: "Namen gespeichert" });
    p.eq("Namen: verschlüsselt mit der Auswahl gespeichert", [d.eigenKlar.at(-1).namen, d.eigenKlar.at(-1).wochen[T(5)], await s.text("#namen-err")], [{ du: "Alex", sie: "Kim" }, { 1: "K", 3: "H" }, ""]);
    p.wahr("Namen: kein Klartext im Auftrag", !/Alex|Kim/.test(s.an(DATEN).filter(a => a.methode === "PUT").at(-1).text));
    p.eq("Namen: Überschrift und Dienstliste nennen sie", [kurz(await s.text("#ho-wahl h3")), (await zeile(s, T(1))).endsWith(" Kim Homeoffice")], ["Homeoffice KimMo–Fr · ohne Auswahl gilt Büro", true]);
    await s.gehe("start"); await s.warte(() => document.querySelector("#werwo")?.children.length, { was: "Übersicht" });
    p.wahr("Namen: Übersicht nennt beide", /Alex/.test(await s.text("#werwo")) && /Kim/.test(await s.text("#werwo")));
    await s.gehe("dienst");
    await frisch(s); await offen(s); await s.warte(() => document.querySelector("#namen-st").textContent === "eingerichtet", { was: "Namen nach Neuladen" });
    p.eq("Namen: nach Neuladen aus dem Speicher", [await s.js(() => [document.querySelector("#namen-du").value, document.querySelector("#namen-sie").value]), await gedrueckt(s)], [["Alex", "Kim"], [T(1) + "|H", T(2) + "|F", T(5) + "|K", T(7) + "|H"]]);
    await s.tippe("#namen summary"); await s.tippe("#namen-leer");
    await s.zeit(100); await s.warte(() => /^entfernt/.test(document.querySelector("#namen-st").textContent), { was: "Namen entfernt" });
    p.eq("Namen leeren: entfernt, Auswahl bleibt", [Object.hasOwn(d.eigenKlar.at(-1), "namen"), d.eigenKlar.at(-1).wochen[T(5)], await s.js(() => document.querySelector("#namen-du").value)], [false, { 1: "K", 3: "H" }, ""]);
    p.wahr("nichts eingeschleust (Auswahl)", await sauber(s));
    for (const [b, h] of [[1024, 768], [820, 1180], [390, 844]]) { await s.groesse(b, h); p.wahr(`Auswahl und Namen: kein Querrollen bei ${b}`, await passtBreite(s)); }
    await s.zu();
  }

  // ---------- Auswahl vom Speicher: mit anderer PIN verschlüsselt, Unsinn, böse Namen, alte Wochen
  {
    const d = speicher({ uhr: U, privat: plan(U) });
    d.eigenSetzen({ v: 1, wochen: { [T(-2)]: { 4: "H" } }, geaendert: U - 5000 }, "pin-1111-andere");
    const s = await p.seite({ hash: "dienst", quellen: d.quellen, speicher: angemeldet() });
    await offen(s); await s.warte(() => document.querySelector("#ho-wahl .wahl"), { was: "Auswahl" });
    p.eq("Auswahl passt nicht zur PIN: Hinweis, nichts gewählt", [await s.text("#ho-wahl .ab-fehler"), await gedrueckt(s)], ["Die gespeicherte Auswahl passt nicht zur PIN (PIN geändert?) – bitte neu wählen.", []]);
    const alt = tagPlus(T(-2), -7), fern = tagPlus(T(-2), 7 * 11);
    d.eigenSetzen({ v: 1, wochen: { [alt]: { 1: "H" }, [T(-2)]: { 4: "H", 5: "X", 9: "H", 3: BOESE }, [fern]: { 1: "H" }, unsinn: 5, [T(5)]: "H" }, geaendert: "gestern", namen: { du: BOESE, sie: "Kim" }, fremd: BOESE });
    await frisch(s); await offen(s); await s.warte(() => document.querySelector('#ho-wahl [aria-pressed="true"]'), { was: "Auswahl" });
    p.eq("Unsinn in der Auswahl: nur gültige Angaben zählen", await gedrueckt(s), [T(1) + "|H"]);
    p.eq("böser Name wird nicht übernommen", [await s.js(() => document.querySelector("#namen-du").value), await s.js(() => document.querySelector("#namen-sie").value)], ["", "Kim"]);
    p.wahr("nichts eingeschleust (Auswahl vom Speicher)", await sauber(s));
    await s.tippe(`#ho-wahl button[data-ho="${T(2)}|H"]`); await s.zeit(1600); await s.warte(() => /^gespeichert/.test(document.querySelector("#ho-wahl .ho-st")?.textContent), { was: "gespeichert" });
    const k = d.eigenKlar.at(-1);
    p.eq("Speichern räumt auf: Unsinn und Böses fallen weg", [k.wochen[T(-2)], Object.keys(k.wochen).every(x => /^\d{4}-\d\d-\d\d$/.test(x)), Object.keys(k).sort(), k.namen, /onerror|unsinn|fremd/.test(JSON.stringify(k))],
      [{ 4: "H", 5: "H" }, true, ["geaendert", "namen", "v", "wochen"], { du: null, sie: "Kim" }, false]);
    await s.zu();
  }

  // ---------- Urlaub laut Kalender überschreiben; am Wochenende stehen die nächsten beiden Wochen da
  {
    const SO = U + 4 * 864e5, S = n => T(n + 4);   // Sonntag, 17.1.2027
    const kal = termine(SO, [[1, "Urlaub", null, null, GRUEN, 2]]);   // Mo–Mi
    const d = speicher({ uhr: SO, privat: plan(SO), kalender: kal });
    // Mittwoch: schon „Büro“ gewählt, bevor der Urlaub in den Kalender kam – der Urlaub gilt
    d.eigenSetzen({ v: 1, wochen: { [S(1)]: { 3: "B" } }, geaendert: SO - 1000 });
    const s = await p.seite({ uhr: SO, hash: "dienst", quellen: d.quellen, speicher: angemeldet({ kal: true }) });
    const da = () => s.warte(() => document.querySelector('#ho-wahl button[data-ho$="|U"]'), { was: "Urlaub aus dem Kalender" });
    const kn = (n, k) => `#ho-wahl button[data-ho="${S(n)}|${k}"]`;
    const urlaub = () => s.js(() => [...document.querySelectorAll('#ho-wahl button[data-ho$="|U"]')].map(b => b.getAttribute("aria-pressed")));
    const gespeichert = async () => { await s.zeit(1600); await s.warte(() => /^gespeichert/.test(document.querySelector("#ho-wahl .ho-st")?.textContent), { was: "gespeichert" }); };
    const sie = async n => (await zeile(s, S(n))).split(" ").at(-1);
    await offen(s); await da();
    p.eq("Wochenende: die abgelaufene Woche ist weg", await s.js(() => [...document.querySelectorAll("#ho-wahl .wahl")].map(x => x.dataset.mo + " " + x.querySelector(".k b").textContent)),
      [S(1) + " Nächste Woche", S(8) + " Übernächste Woche"]);
    p.eq("Urlaub: vorbelegt, ältere Auswahl zählt nicht, nichts gesperrt", [await gedrueckt(s), await urlaub(), await s.js(() => document.querySelectorAll("#ho-wahl button:disabled").length)], [[], ["true", "true", "true"], 0]);
    await s.tippe(kn(1, "B")); await s.tippe(kn(2, "H"));
    p.eq("Urlaub überschrieben: Auswahl gilt, der Rest bleibt Urlaub", [await gedrueckt(s), await urlaub(), await sie(1), await sie(2), await sie(3)], [[S(1) + "|B", S(2) + "|H"], ["false", "false", "true"], "Büro", "Homeoffice", "Urlaub"]);
    await gespeichert();
    p.eq("Urlaub überschrieben: so gespeichert", d.eigenKlar.at(-1).wochen, { [S(1)]: { 1: "B!", 2: "H!", 3: "B" } });
    await frisch(s); await offen(s); await da(); await s.warte(() => document.querySelector('#ho-wahl button.an[data-ho$="|B"]'), { was: "Auswahl nach Neuladen" });
    p.eq("Urlaub überschrieben: bleibt nach Neuladen", [await gedrueckt(s), await urlaub()], [[S(1) + "|B", S(2) + "|H"], ["false", "false", "true"]]);
    await s.tippe(kn(1, "U")); await s.tippe(kn(2, "H"));
    p.eq("zurück auf Urlaub: über „Urlaub“ oder nochmal auf die Auswahl", [await gedrueckt(s), await urlaub(), await sie(1), await sie(2)], [[], ["true", "true", "true"], "Urlaub", "Urlaub"]);
    await gespeichert();
    p.eq("zurück auf Urlaub: gespeichert", d.eigenKlar.at(-1).wochen, { [S(1)]: { 3: "B" } });
    await s.zu();
  }

  // ---------- Kalender-Passwort und Katzenbild auf der Seite „Dienst“
  {
    const kal = termine(U, [[0, "Zahnarzt " + BOESE, "16:30", "17:15"], [1, "Chorprobe", "19:00", "20:30", GRUEN]]);
    const d = speicher({ uhr: U, privat: plan(U), kalender: kal, kater: PNG });
    const s = await p.seite({ hash: "dienst", quellen: d.quellen, speicher: angemeldet() });
    await offen(s);
    p.eq("Kalender ohne Passwort: Kasten mit Feld", [await s.sichtbar("#cal-form"), kurz(await s.text("#cal-t")), await s.text("#cal-stamp")],
      [true, "Die Termine sind mit einem eigenen Passwort geschützt – danach stehen sie auf der Übersicht.", ""]);
    await s.warte(b => document.querySelector(".crest img").src === b, { was: "Bild mit der PIN geholt und gesetzt" }, PNG);
    p.eq("Bild: mit eigenem Schlüssel aus der PIN geholt", d.gesehen.filter(x => x.pfad === "/blob/kater").map(x => x.key), [zugangSchluessel(PIN, "kater")]);
    const kalTippen = async pw => { await s.schreibe("#cal-pass", pw); await s.tippe("#cal-form button"); await s.warte(() => document.querySelector("#cal-err").textContent !== "Prüfe…", { frist: 15000, was: "Passwort geprüft" }); return s.text("#cal-err"); };
    p.eq("Kalender: falsches Passwort", await kalTippen("passwort-9-falsch"), "Passwort falsch (noch 4 Versuche)");
    p.eq("Kalender: falsches Passwort nicht gemerkt", Object.keys(await lager(s)).filter(k => /kalender/i.test(k)), []);
    const echt = d.ablagen.kalender.inhalt;
    d.ablagen.kalender.inhalt = { ...echt, ct: (echt.ct[0] === "A" ? "B" : "A") + echt.ct.slice(1) };
    p.eq("Kalender: Zugang passt, Ablage beschädigt – eigene Meldung statt „Passwort falsch“", await kalTippen(KAL_PASS), "Abgelegte Termine nicht lesbar – nach dem nächsten Abgleich erneut versuchen");
    d.ablagen.kalender.inhalt = echt;
    p.eq("Kalender: richtiges Passwort", await kalTippen(KAL_PASS), "");
    await s.warte(() => localStorage.getItem("ablage:kalender"), { was: "Kalender gemerkt" });
    const l = await lager(s);
    p.eq("Kalender: Schlüssel aus dem Passwort, Gerät merkt Passwort, Zugang und Hülle", [d.gesehen.filter(x => x.pfad === "/blob/kalender").at(-1).key, l.kalenderPass, JSON.parse(l.zugang).kalender, JSON.parse(l["ablage:kalender"])],
      [zugangSchluessel(KAL_PASS, "kalender"), JSON.stringify(KAL_PASS), zugangMerker(KAL_PASS, "kalender"), d.ablagen.kalender.inhalt]);
    p.wahr("Kalender: kein Klartext auf dem Gerät", !/Zahnarzt|Chorprobe/.test(JSON.stringify(l)));
    p.eq("Kalender offen: Feld weg, Stand steht da", [await s.sichtbar("#cal-form"), kurz(await s.text("#cal-t")), await s.text("#cal-stamp")], [false, "", "Stand 13.01., 09:40"]);
    await s.gehe("start"); await s.warte(() => /Zahnarzt/.test(document.querySelector("#heute")?.innerText), { was: "Termin in der Übersicht" });
    p.wahr("Termin mit bösem Titel: wörtlich, nichts eingeschleust", (await s.text("#heute")).includes("Zahnarzt " + BOESE) && await sauber(s));
    await s.zu();
  }
  {
    // Kalender über 12 Stunden alt; Bild, das keines ist
    const kal = termine(U, [[0, "Zahnarzt", "16:30", "17:15"]], { stand: new Date(U - 13 * 3600e3).toISOString() });
    const d = speicher({ uhr: U, privat: plan(U), kalender: kal, kater: "javascript:window.__boese=1" });
    const s = await p.seite({ hash: "dienst", quellen: d.quellen, speicher: angemeldet({ kal: true }) });
    await offen(s); await s.warte(() => document.querySelector("#cal-stamp").textContent, { was: "Kalender" });
    p.eq("alter Kalender: Warnung", [await s.text("#cal-stamp"), kurz(await s.text("#cal-t"))], ["Stand 12.01., 21:30", "⚠ Der Abgleich mit dem Kalender klappt gerade nicht – die Übersicht zeigt den letzten Stand."]);
    await s.warte(() => localStorage.getItem("ablage:kater"), { was: "Bild-Ablage geholt" });
    p.wahr("unbrauchbares Bild wird nicht gesetzt", d.gesehen.some(x => x.pfad === "/blob/kater") && await s.js(() => !/^javascript/.test(document.querySelector(".crest img").getAttribute("src"))) && await sauber(s));
    await s.zu();
  }

  // ---------- Fahrzeit einrichten (Arbeitsweg-Passwort)
  {
    const d = speicher({ uhr: U, privat: plan(U) }), w = wegDienst({ uhr: U });
    const s = await p.seite({ hash: "dienst", quellen: [...d.quellen, ...w.quellen], speicher: angemeldet() });
    await offen(s); await s.warte(() => document.querySelector("#dn-weg"), { was: "Knopf Fahrzeit" });
    p.eq("Fahrzeit: Knopf zum Einrichten, Feld noch zu", [await s.text("#dn-weg"), await s.sichtbar("#weg-form")], ["🚗 Fahrzeit einrichten …", false]);
    p.eq("Fahrzeit: ohne Passwort keine Abfrage", w.gesehen.length + s.an("katzingers-weg.").length, 0);
    await s.tippe("#dn-weg");
    const wegTippen = async pw => { await s.schreibe("#weg-pass", pw); await s.tippe("#weg-form button"); await s.warte(() => document.querySelector("#weg-err").textContent !== "Prüfe…", { was: "Passwort geprüft" }); return s.text("#weg-err"); };
    p.eq("Fahrzeit: falsches Passwort, nicht gemerkt", [await wegTippen("passwort-9-falsch"), (await lager(s)).wegPass], ["Passwort falsch", '""']);
    w.aus = true; p.eq("Fahrzeit: Dienst nicht erreichbar", await wegTippen(WEG_PASS), "Dienst nicht erreichbar");
    w.aus = false; w.fehl = 5; p.eq("Fahrzeit: gesperrt", await wegTippen(WEG_PASS), "Gesperrt, später erneut");
    w.fehl = 0; p.eq("Fahrzeit: richtiges Passwort", await wegTippen(WEG_PASS), "");
    await s.warte(() => document.querySelector("#weg-form").hidden && !document.querySelector("#dn-weg"), { was: "eingerichtet" });
    const a = s.an("katzingers-weg.").filter(x => x.methode === "GET");
    p.eq("Fahrzeit: Passwort nur im Kopf, Prüfweg zuerst", [a.every(x => x.kopf["x-castle-pass"] && !x.url.includes("passwort")), new URL(a.at(-1).url).pathname === "/check" || w.gesehen.some(x => x.pfad === "/check"), (await lager(s)).wegPass], [true, true, JSON.stringify(WEG_PASS)]);
    await s.warte(() => document.querySelector("#dn-fuss").textContent, { was: "Stand der Fahrzeit" });
    // gefragt wird nur mit der Ankunftszeit (Dienstbeginn morgen 13:42 minus 25 min Vorlauf) – keine Adresse, kein Name
    p.eq("Fahrzeit: Zeile unter der Liste, Abfrage nur mit Ankunftszeit", [kurz(await s.text("#dn-fuss")), w.gesehen.map(x => x.pfad + x.suche)], ["🚗 Fahrzeit ab Do., 12:17 (Dienst Do., 13:42)", ["/check", "/verkehr?ankunft=2027-01-14T12%3A17%3A00.000Z"]]);
    await s.zu();
  }

  // ---------- Abmelden: zwei Tipps, danach ist nichts Privates mehr da
  {
    const d = speicher({ uhr: U, privat: plan(U), kalender: termine(U, [[0, "Zahnarzt", "16:30", "17:15"]]), kater: PNG, eigen: { v: 1, wochen: { [T(-2)]: { 4: "H" } }, geaendert: U - 5000, namen: { du: "Alex", sie: "Kim" } } }), w = wegDienst({ uhr: U });
    const s = await p.seite({ hash: "haushalt", quellen: [...d.quellen, ...w.quellen], speicher: angemeldet({ kal: true, weg: true }) });
    await s.warte(() => localStorage.getItem("ablage:eigen") && localStorage.getItem("ablage:kater") && localStorage.getItem("ablage:kalender"), { was: "alles geladen" });
    p.eq("Abmelden: Knopf", kurz(await s.text("#sp-ab")), "Gerät abmelden PIN und Passwörter entfernen");
    await s.tippe("#sp-ab");
    p.eq("erster Tipp: Rückfrage, noch angemeldet", [kurz(await s.text("#sp-ab")), !!(await lager(s)).privatPin], ["Wirklich? Nochmal tippen PIN und Passwörter entfernen", true]);
    await s.zeit(6500);
    p.eq("Rückfrage verfällt nach sechs Sekunden", kurz(await s.text("#sp-ab")), "Gerät abmelden PIN und Passwörter entfernen");
    await s.tippe("#sp-ab"); await s.tippe("#sp-ab");
    p.eq("zweiter Tipp sofort danach (Doppeltipp) zählt nicht", !!(await lager(s)).privatPin, true);
    await s.zeit(800); await s.ruhe(80); await s.tippe("#sp-ab");
    await s.warte(() => !localStorage.getItem("privatPin") && document.readyState === "complete" && !document.querySelector(".abgemeldet"), { was: "abgemeldet und neu geladen", frist: 10000 });
    await s.ruhe(300);
    const l = await lager(s);
    p.eq("abgemeldet: was auf dem Gerät bleibt", Object.keys(l).filter(k => !["geraet", "himmel", "sonne", "wetter"].includes(k)), []);
    p.wahr("abgemeldet: kein Geheimnis, kein Name im Speicher des Geräts", ![PIN, KAL_PASS, WEG_PASS, zugangSchluessel(PIN, "privat"), "Alex", "Kim", "iVBOR"].some(x => JSON.stringify(l).includes(x)));
    const vor = d.gesehen.length + w.gesehen.length;
    const privat = () => s.js(() => ["Früh A", "Spät B", "Schulung", "Zahnarzt", "Alex", "Kim", "Januar 2027", "12:34", "Übertrag"].filter(x => document.documentElement.innerHTML.includes(x)));
    p.eq("abgemeldet: nichts Privates in der Seite (Haushalt)", await privat(), []);
    await s.gehe("start"); p.eq("abgemeldet: nichts Privates in der Seite (Übersicht)", await privat(), []);
    await s.gehe("dienst");
    p.eq("abgemeldet: Dienst-Seite ist gesperrt", [await privat(), kurz(await s.text("#dn-sperre-t")), await s.sichtbar("#pin-input"), await s.js(b => document.querySelector(".crest img").src !== b, PNG)], [[], "Dienste, Stundenkonto und Fahrzeit sind mit der PIN geschützt.", true, true]);
    await s.zeit(70e3);
    p.eq("abgemeldet: keine geschützten Abrufe mehr", d.gesehen.length + w.gesehen.length - vor, 0);
    await s.zu();
  }

  // ---------- Ausfälle und Unsinn vom Speicher
  {
    // Speicher nicht erreichbar, nichts gemerkt: PIN-Feld; kommt er wieder, erscheinen die Dienste von selbst
    const d = speicher({ uhr: U, privat: plan(U) }); d.aus = true;
    const s = await p.seite({ hash: "dienst", quellen: d.quellen, speicher: angemeldet() });
    await s.warte(() => !document.querySelector("#pin-form").hidden || document.querySelector("#dn-sperre-t").textContent, { was: "Ausfall bemerkt" });
    p.eq("Ausfall ohne gemerkte Dienste", [kurz(await s.text("#dn-sperre-t")), await s.text("#pin-err"), await zeilen(s)], ["Dienste, Stundenkonto und Fahrzeit sind mit der PIN geschützt.", "", []]);
    p.eq("Ausfall: PIN bleibt gemerkt", (await lager(s)).privatPin, JSON.stringify(PIN));
    d.aus = false; await s.taste("Shift"); await s.zeit(61e3);
    await offen(s, "nach dem Ausfall von selbst wieder da");
    p.eq("nach dem Ausfall: PIN-Feld weg", await s.sichtbar("#pin-form"), false);
    // jetzt ist die Hülle gemerkt: beim nächsten Ausfall zeigt die Seite den letzten Stand
    await s.warte(() => localStorage.getItem("ablage:privat"), { was: "Hülle gemerkt" });
    d.aus = true; await frisch(s); await offen(s, "letzter Stand trotz Ausfall");
    p.eq("Ausfall mit gemerkten Diensten: letzter Stand", [(await zeilen(s)).length, await s.text("#dn-stand"), await s.sichtbar("#pin-form")], [10, "Stand Mi., 13.01. 09:50", false]);
    await s.zu();
  }
  {
    // Adresse des Speichers fehlt (data/daten.json nicht lesbar)
    const d = speicher({ uhr: U, privat: plan(U) });
    const s = await p.seite({ hash: "dienst", quellen: [d.quelle, datei("daten", { status: 404, text: "nicht da" })], speicher: angemeldet() });
    await s.warte(() => document.querySelector("#dn-sperre-t").textContent, { was: "Hinweis" });
    p.eq("Adresse fehlt: Hinweis, kein Abruf", [kurz(await s.text("#dn-sperre-t")), d.gesehen.length], ["Dienste gerade nicht erreichbar – neuer Versuch läuft.", 0]);
    await s.zu();
  }
  {
    // noch nichts abgelegt
    const d = speicher({ uhr: U, privat: null });
    const s = await p.seite({ hash: "dienst", quellen: d.quellen });
    p.eq("noch nichts abgelegt", [await pinTippen(s, PIN), (await lager(s)).privatPin ?? null], ["Noch keine Daten abgelegt", null]);
    // Unsinn als Antwort: kein Absturz, kein Hängen, nichts gemerkt, nichts gezeigt
    const unsinn = { "kein JSON": { status: 200, text: "<html>kaputt " + BOESE }, "leere Antwort": { status: 200, json: {} }, "Hülle ohne Inhalt": { status: 200, json: { inhalt: { v: 1 }, t: 1 } },
      "absurd viele Runden": { status: 200, json: { inhalt: { ...verschluesseln({ a: 1 }, PIN), iter: 4e12 }, t: 1 } }, "falsch verschlüsselt": { status: 200, json: { inhalt: verschluesseln(plan(U), "pin-1111-andere"), t: 1 } },
      "Inhalt ist Text": { status: 200, json: { inhalt: BOESE, t: 1 } }, "Fehler 500": { status: 500, json: { error: BOESE } } };
    for (const [name, antwort] of Object.entries(unsinn)) {
      d.stoer = a => a.methode === "GET" && a.url.pathname === "/blob/privat" ? antwort : undefined;
      const m = await pinTippen(s, PIN), l = await lager(s);
      p.eq(`Unsinn (${name}): Meldung statt Diensten, nichts gemerkt`, [m.length > 5 && m.length < 80, await zeilen(s), l.privatPin ?? null, l["ablage:privat"] ?? "null", await sauber(s)], [true, [], null, "null", true]);
    }
    d.stoer = null;
    // einzelne unbrauchbare Einträge (kaputter Tag, falsche Typen) fallen weg bzw. werden geputzt – der Rest der Woche steht trotzdem da
    d.neu({ ...plan(U), eintraege: [null, 7, "x", { d: "2027-13-45", name: "Z1", von: "06:13", bis: "14:27" }, { d: T(0) + BOESE, name: "Z2" }, { d: 20270113, name: "Z3" },
      { d: T(0), name: "Früh A", von: "06:13", bis: "14:27", bem: { a: 1 } }, { d: T(1), name: "Z4", von: 1342, bis: [] }, { d: T(2), name: 5, von: null, bis: null, bem: 9, bemAlt: {} }, { d: T(3), name: "O", von: null, bis: null }] });
    await pinTippen(s, PIN); await offen(s, "unbrauchbare Einträge");
    p.eq("unbrauchbare Einträge: der Rest steht da, nichts eingeschleust", [(await zeilen(s)).slice(0, 4), (await zeilen(s)).join(" ").match(/Z[1-4]|undefined|NaN|Invalid|null|object/), await sauber(s)],
      [["Heute Mi 13.01. 06:13–14:27 Früh A Büro", "Fr 15.01. frei Büro", "Sa 16.01. frei"], null, true]);
    await s.zu();
  }
  {
    // gemerkte PIN passt nicht mehr (geändert): PIN-Feld, und die Seite probiert sie nicht immer wieder (schont die Fehlversuche)
    const d = speicher({ uhr: U, privat: plan(U) });
    const s = await p.seite({ hash: "dienst", quellen: d.quellen, speicher: { privatPin: JSON.stringify("pin-alt-0000"), zugang: { privat: zugangMerker("pin-alt-0000", "privat") }, "ablage:privat": verschluesseln(plan(U), "pin-alt-0000") } });
    await s.warte(() => !document.querySelector("#pin-form").hidden, { frist: 15000, was: "PIN-Feld" });
    p.eq("alte PIN: gesperrt, alte Dienste nicht mehr gezeigt", [await zeilen(s), kurz(await s.text("#dn-sperre-t")), await s.text("#pin-err")], [[], "Dienste, Stundenkonto und Fahrzeit sind mit der PIN geschützt.", ""]);
    const n = d.gesehen.filter(x => x.pfad === "/blob/privat").length;
    for (let i = 0; i < 3; i++) { await s.taste("Shift"); await s.zeit(61e3); }
    p.eq("alte PIN: genau ein Fehlversuch, kein weiterer in drei Minuten", [n, d.gesehen.filter(x => x.pfad === "/blob/privat").length, d.fehl.n], [1, 1, 1]);
    await s.schreibe("#pin-input", PIN); await s.tippe("#pin-form button"); await offen(s, "neue PIN öffnet sofort");
    p.eq("neue PIN: gemerkt", (await lager(s)).privatPin, JSON.stringify(PIN));
    await s.zu();
  }
}
