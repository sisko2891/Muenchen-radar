// Nachgestellter Musikdienst (Sonos über den eigenen Dienst musik/) und Handgriffe für die Prüfungen teile/freizeit-musik.mjs und
// teile/musik-ansicht.mjs – alle Daten erfunden. Der Dienst antwortet wie musik/index.js und musik/kern.js: gleiche Wege, gleiche Antworten,
// Passwort und Gerätekennung in der Kopfzeile, dieselben CORS-Regeln (andere Kopfzeilen kämen im Browser nicht durch). Die Verbindung
// (WebSocket) fängt das Prüfgerüst nicht ab: In der Seite steht dafür ein Nachbau (leitung, immer mit  vorher: leitung  einsetzen).
import { crc32, deflateSync } from "node:zlib";
import { datei, dienstAdresse } from "./welt.mjs";

export const MU = dienstAdresse("musik"), PASS = "passwort-1", SP = { lichtPass: JSON.stringify(PASS) };   // das Licht-Passwort, wie es die Seite auf dem Gerät merkt
export const XSS = "<img src=x onerror=alert(1)>";
export const LIEDER = [
  { titel: "Nordlicht über Aubing", von: "Die Kartografen", album: "Atlas der Nächte", dauer: 221000, bild: "0123456789abcdef" },
  { titel: "Gleis ohne Ende", von: "Die Kartografen", album: "Gleis ohne Ende", dauer: 180000, bild: "fedcba9876543210" },
  { titel: "Seeluft", von: "Hafen Süd", album: "Seeluft", dauer: 198000, bild: "0000111122223333" },
];
const RAEUME = () => [{ id: "P1", name: "Wohnzimmer", dabei: true, lage: "spielt", laut: 24, stumm: false }, { id: "P2", name: "Küche", dabei: true, lage: "spielt", laut: 18, stumm: false },
  { id: "P3", name: "Bad", dabei: false, lage: "aus", laut: 15, stumm: false }, { id: "P4", name: "Werkstatt", dabei: false, lage: "pause", laut: 20, stumm: false }];

// Der nachgestellte Dienst: w ist sein Zustand (die Prüfung stellt ihn um); w.befehle merkt, was die Seite verlangt hat, w.abgelehnt, was davon
// ungültig war. w.tor hält Befehle auf, w.verzug: So viele ms braucht jeder, w.traege: So oft nennt der Dienst nach „weiter“ noch den alten
// Titel (wie Sonos manchmal). Spielt nichts, kennt er die Lautstärken der Räume erst, wenn einmal nach ihnen gefragt wurde (w.kennt)
export function dienst(o = {}) {
  const w = { verbunden: true, eingerichtet: true, verloren: false, zustand: "spielt", art: "musik", seit: 1_800_000_000_000, lied: 0, pos: 60000, lief: 0, stumm: false, zufall: false, wieder: "aus", fest: false, live: false, alt: false,
    ruhe: 0, traege: 0, verzug: 0, kennt: false, kann: {}, raeume: RAEUME(), befehle: [], abgelehnt: [], karten: [], fehler: null, statusFehler: null, liveFehler: null, tor: null, link: null, extra: {}, lieder: LIEDER, bilder: 0, ...o };
  let n = 0, alt = null;
  const jetzt = () => 1_800_003_700_000 + ++n;      // die Uhr des Dienstes läuft mit jeder Antwort ein wenig weiter
  const cors = { "access-control-allow-origin": "https://sisko2891.github.io", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet", vary: "Origin" };
  const json = (status, body) => ({ status, kopf: { ...cors, "content-type": "application/json", "cache-control": "no-store" }, text: JSON.stringify(body) });
  const dabei = () => w.raeume.filter(r => r.dabei), gruppe = () => dabei().length ? Math.round(dabei().reduce((a, r) => a + r.laut, 0) / dabei().length) : 0;
  w.laut = gruppe;
  w.sicht = () => {
    if (!w.verbunden) return { verbunden: false, eingerichtet: w.eingerichtet, ...(w.verloren ? { verloren: true } : {}) };
    const j = jetzt(), aus = w.zustand === "aus"; if (!aus) w.kennt = true;
    const um = { ...(w.live ? { live: true } : {}), ...(w.alt ? { alt: true } : {}), ziel: dabei()[0]?.name || "", laeuft: !aus, raeume: w.raeume.map(r => ({ ...r, ...(r.dabei ? { lage: w.zustand } : {}), ...(aus && !w.kennt ? { laut: null, stumm: false } : {}) })) };
    if (aus) return { verbunden: true, zustand: "aus", jetzt: j, ...um };
    if (w.traege > 0 && alt) { w.traege--; return { ...alt, jetzt: j, posZeit: j, pos: alt.pos }; }
    const L = w.lieder, l = L[w.lied], f = L[(w.lied + 1) % L.length], lied = w.art === "musik";
    return alt = { verbunden: true, zustand: w.zustand, jetzt: j, seit: w.seit, zuletzt: j - w.ruhe, raum: "Wohnzimmer", art: w.art, titel: l.titel, von: l.von, album: l.album, dienst: "Musikdienst", dauer: lied ? l.dauer : 0, pos: w.pos, posZeit: j - w.lief,
      laut: w.fest ? null : gruppe(), stumm: w.stumm, kann: { pause: true, weiter: lied, zurueck: lied, laut: !w.fest, spulen: lied, zufall: lied, wieder: lied, ...w.kann }, zufall: w.zufall, wieder: w.wieder,
      bild: l.bild, naechstes: lied ? { titel: f.titel, von: f.von, bild: f.bild } : null, ...um, ...w.extra };
  };
  const ziel = (b, ist) => b.auf !== undefined ? Math.min(ist + 20, b.auf) : Math.max(0, Math.min(100, ist + b.um));      // ein Befehl hebt höchstens um 20 an
  const lautGut = b => b.auf !== undefined ? b.um === undefined && Number.isInteger(b.auf) && b.auf >= 0 && b.auf <= 100 : Number.isInteger(b.um) && b.um !== 0 && b.um >= -100 && b.um <= 20;
  w.quelle = [u => u.origin === MU, async a => {
    if (a.methode === "OPTIONS") return { status: 204, kopf: cors, text: "" };
    const pf = a.url.pathname, pass = a.kopf["x-castle-pass"];
    if (!pass) return json(401, { error: "Passwort fehlt" });
    if (pass !== PASS) return json(401, { error: "Passwort falsch", rest: 4 });
    if (!/^[0-9a-f]{32}$/.test(a.kopf["x-castle-geraet"] || "")) return json(400, { error: "Gerät fehlt" });
    if (a.url.search && pf !== "/bild") return json(400, { error: "Anhang nicht erwartet" });
    if (pf === "/status") { if (a.methode !== "GET") return json(405, { error: "nur GET" }); return w.statusFehler === "aus" ? "aus" : w.statusFehler ? json(w.statusFehler.status, w.statusFehler.body) : json(200, w.sicht()); }
    if (pf === "/raeume") return !w.verbunden ? json(409, { error: "Sonos nicht verbunden" }) : (w.kennt = true, json(200, w.sicht()));
    if (pf === "/bild") { const h = a.url.searchParams.get("h"), l = w.lieder.findIndex(x => x.bild === h); w.bilder++; const b = l < 0 ? null : w.bild ? w.bild(l) : bildchen(l); return b ? { status: 200, kopf: { ...cors, "content-type": b.art }, bytes: b.daten } : json(404, { error: "kein Bild" }); }
    if (a.methode !== "POST" || a.kopf["content-type"] !== "application/json") return json(405, { error: "nur POST" });
    let b; try { b = JSON.parse(a.text); } catch { return json(400, { error: "kein JSON" }); }
    if (pf === "/live") { w.karten.push(a.text); return w.liveFehler ? json(w.liveFehler.status, w.liveFehler.body) : json(200, { karte: `00000000-0000-4000-8000-${String(w.karten.length).padStart(12, "0")}` }); }
    if (pf === "/verbinden") { w.befehle.push("verbinden " + a.text); return w.eingerichtet ? json(200, { link: w.link ?? "https://api.sonos.com/login/v3/oauth?client_id=schluessel&response_type=code&state=0000&scope=playback-control-all&redirect_uri=" + encodeURIComponent(MU + "/callback") }) : json(501, { error: "Sonos-Zugangsdaten fehlen (Secrets)" }); }
    if (pf === "/trennen") { w.befehle.push("trennen " + a.text); if (w.fehler) return json(w.fehler.status, { error: w.fehler.error }); w.verbunden = false; return json(200, { ok: true }); }
    if (pf !== "/befehl") return json(404, { error: "unbekannt" });
    w.befehle.push(a.text);
    if (w.tor) await w.tor;
    if (w.verzug) await new Promise(r => setTimeout(r, w.verzug));
    if (w.fehler) return json(w.fehler.status, { error: w.fehler.error });
    const r = w.raeume.find(x => x.id === b.raum), L = w.lieder.length, nein = t => { w.abgelehnt.push(a.text); return json(400, { error: t }); };
    if (b.raum !== undefined && !r) return nein("Raum unbekannt");
    switch (b.was) {
      case "pause": w.zustand = "pause"; break;
      case "spielen": w.zustand = "spielt"; break;
      case "weiter": case "zurueck": if (!Number.isInteger(b.n) || b.n < 1 || b.n > 10) return nein("unbekannter Befehl"); w.lied = (w.lied + (b.was === "weiter" ? b.n : L * 10 - b.n)) % L; w.pos = 0; w.lief = 0; w.zustand = "spielt"; break;
      case "laut": { if (!lautGut(b)) return nein("Lautstärke ungültig"); const ist = gruppe(), v = ziel(b, ist); for (const x of dabei()) x.laut = Math.min(100, Math.round(ist ? x.laut * v / ist : v)); if (v > ist) w.stumm = false; break; }
      case "zufall": w.zufall = !w.zufall; break;
      case "wieder": w.wieder = { aus: "alle", alle: "eins", eins: "aus" }[w.wieder]; break;
      case "spulen": if (!Number.isInteger(b.auf) || b.auf < 0 || b.auf > w.lieder[w.lied].dauer) return nein("Spulen: Stelle ungültig"); w.pos = b.auf; w.lief = 0; break;
      case "raumLaut": { if (!lautGut(b)) return nein("Lautstärke ungültig"); const v = ziel(b, r.laut); if (v > r.laut) r.stumm = false; r.laut = v; break; }
      case "raumDazu": r.dabei = true; break;
      case "raumWeg": if (dabei().length < 2) return json(409, { error: "Ein Raum muss bleiben" }); r.dabei = false; r.lage = "aus"; break;
      case "ziel": for (const x of w.raeume) { if (x.dabei && x !== r) x.lage = w.zustand; x.dabei = x === r; } w.zustand = r.lage === "pause" ? "pause" : "spielt"; w.lied = L - 1; break;
      default: return nein("unbekannter Befehl");
    }
    return json(200, w.sicht());
  }];
  return w;
}
// Titelbilder: 8 × 8 Punkte, je Lied eine Farbe (rot, grün, blau), dazu ein heller Streifen
export function bildchen(i) {
  const roh = Buffer.alloc(8 * 25);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const f = y > 5 ? [250, 214, 150] : [[150, 30, 40], [20, 110, 60], [30, 50, 150]][i % 3]; for (let k = 0; k < 3; k++) roh[y * 25 + 1 + x * 3 + k] = f[k]; }
  const teil = (art, d) => { const b = Buffer.concat([Buffer.from(art), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([l, b, c]); };
  const kopf = Buffer.alloc(13); kopf.writeUInt32BE(8, 0); kopf.writeUInt32BE(8, 4); kopf[8] = 8; kopf[9] = 2;
  return { art: "image/png", daten: Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), teil("IHDR", kopf), teil("IDAT", deflateSync(roh)), teil("IEND", Buffer.alloc(0))]) };
}
// Die Verbindung in der Seite: __ws sammelt jede; .auf() öffnet, .sagt(text) ist eine Meldung des Dienstes, .weg() bricht ab. „ping“ beantwortet sie
// wie Cloudflare („pong“), außer __ws.stumm ist gesetzt. Öffnet sich von selbst, außer __ws.zu ist gesetzt
export const leitung = () => {
  const alle = window.__ws = [];
  window.WebSocket = class {
    constructor(url) { this.url = url; this.readyState = 0; this.raus = []; alle.push(this); if (!alle.zu) queueMicrotask(() => this.auf()); }
    auf() { if (this.readyState) return; this.readyState = 1; this.onopen?.({}); }
    send(t) { this.raus.push(t); if (t === "ping" && !alle.stumm) queueMicrotask(() => this.sagt("pong")); }
    sagt(t) { if (this.readyState === 1) this.onmessage?.({ data: t }); }
    weg() { if (this.readyState < 3) { this.readyState = 3; this.onclose?.({}); } }
    close() { if (this.readyState < 2) { this.readyState = 3; this.zugemacht = true; } }
  };
};
export const welt = (w, ...mehr) => [datei("musik", { url: MU }), w.quelle, ...mehr];

// ---------- Handgriffe
// Ein Tipp sofort nach einem Wischen geht im Browser verloren (auch auf einer leeren Fläche, auf einem langsamen Rechner jeder zweite), 0,4 s danach keiner mehr
const nachWischen = async s => { const ms = 400 - (Date.now() - (s.gewischt || 0)); if (ms > 0) await new Promise(r => setTimeout(r, ms)); };
// Antippen ohne das Abwarten von s.tippe (das wartete auf eine zurückgehaltene Antwort und wäre für schnelle Tipps zu langsam); fx: Stelle, Anteil der Breite
const stelle = (s, wahl, fx) => s.js((w, f) => { const b = document.querySelector(w).getBoundingClientRect(); return { x: b.x + b.width * f, y: b.y + b.height / 2 }; }, wahl, fx);
export const tipp = async (s, wahl, fx = 0.5) => {
  await nachWischen(s);
  const punkt = typeof wahl === "string" ? await stelle(s, wahl, fx) : wahl;
  await s.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [punkt] }); await s.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
// Wischen: Finger auf das Element (fx wie oben), in kleinen Schritten um dx/dy Bildpunkte, loslassen (los: "touchCancel" bricht ab, "" hält ihn unten)
export const wisch = async (s, wahl, dx, { fx = 0.5, dy = 0, los = "touchEnd", schritte = 12 } = {}) => {
  if (Math.abs(dx) < 7 && !dy) await nachWischen(s);      // soll ein Tipp sein
  const { x, y } = await stelle(s, wahl, fx), setz = i => [{ x: x + dx * i / schritte, y: y + dy * i / schritte }];
  await s.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: setz(0) });
  for (let i = 1; i <= schritte; i++) await s.cdp("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: setz(i) });
  if (los) { await s.cdp("Input.dispatchTouchEvent", { type: los, touchPoints: [] }); s.gewischt = Date.now(); }
  else await s.js(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));      // die letzte Bewegung kommt erst mit dem nächsten Bild an
};
export const loslassen = async s => { await s.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); s.gewischt = Date.now(); };
// Abfrage und Befehle der Seite sind durch (Merker aus js/app/musik.js, nur zum Abwarten gelesen – es gibt dafür nichts Sichtbares)
export const still = s => s.warte(() => !muLaedt && !muWeg && !muQ.length, { frist: 9000, was: "Musik: Abrufe fertig" });
export const start = async (s, ms = 3000) => { await s.zeit(ms); await still(s); };     // die erste Abfrage läuft spätestens 2,5 s nach dem Laden
// Abrufe an den Dienst ohne die Vorabfragen des Browsers (OPTIONS) · wie oft nach dem Stand gefragt wurde
export const an = (s, m) => s.an(m).filter(a => a.methode !== "OPTIONS");
export const status = s => an(s, MU).filter(a => /\/(status|raeume)$/.test(a.url)).length;
// was zu sehen ist: Kasten auf „Freizeit“, große Ansicht (null: zu), Räume als „✓ Küche 18“ (dabei) bzw. „○ Bad“, Lautstärke aller vorn ohne Zeichen
export const kasten = s => s.js(() => { const b = document.querySelector("#musik"); return b.hidden ? null : [...b.querySelectorAll("#mu-box > p, #mu-box > button, .mu-lz > *, .mu-fz, #mu-msg:not([hidden])")].map(e => e.textContent.replace(/\s+/g, " ").trim()); });
export const offen = s => s.js(() => { const g = document.querySelector("#mu-g"); return !g.hidden && !g.classList.contains("geht"); });
export const gross = s => s.js(() => {
  const g = document.querySelector("#mu-g"), t = q => document.querySelector(q).textContent; if (g.hidden || g.classList.contains("geht")) return null;
  return { titel: t("#mu-titel"), von: t("#mu-von"), live: document.querySelector("#mu-live").hidden ? "" : t("#mu-live span"), dauer: document.querySelector("#mu-lauf").hidden ? "" : t("#mu-dauer"),
    tasten: [...document.querySelectorAll("#mu-kn button:not([hidden])")].map(b => b.getAttribute("aria-label") + (b.getAttribute("aria-pressed") === "true" ? " ✓" : "") + (b.disabled ? " –" : "")), next: t("#mu-next") };
});
export const raeume = (s, wo = "#mu-raeume") => s.js(w => [...document.querySelectorAll(w + " .mu-rm")].map(e => [e.classList.contains("alle") ? "" : e.classList.contains("aus") ? "○" : "✓", e.querySelector(".n").textContent, e.querySelector(".z").textContent,
  e.classList.contains("fern") ? "fern" : "", e.querySelector('[data-mu="ziel"]') ? "♪" : ""].filter(Boolean).join(" ")), wo);
// jede Änderung eines Textes mitschreiben: So zeigt sich, ob die Anzeige zwischendurch zurückspringt
export const mitschreiben = (s, wahl) => s.js(w => { const e = document.querySelector(w), l = window.__verlauf = [e.textContent]; window.__beob?.disconnect();
  (window.__beob = new MutationObserver(() => { if (l.at(-1) !== e.textContent) l.push(e.textContent); })).observe(e, { childList: true, characterData: true, subtree: true }); }, wahl);
export const verlauf = s => s.js(() => window.__verlauf);
// Meldung des Dienstes über die Verbindung (ohne Abfrage)
export const sage = (s, was) => s.js(t => { __ws.at(-1).sagt(t); }, typeof was === "string" ? was : JSON.stringify(was));
export const toast = s => s.js(() => { const t = document.querySelector("#toast"); return t.hidden ? null : [document.querySelector("#toast-t").textContent, document.querySelector("#toast-undo").hidden ? "" : document.querySelector("#toast-undo").textContent]; });
