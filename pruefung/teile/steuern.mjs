// Reiter „Steuern“: Heizung (Dienst worker/) und Licht (Dienst licht/) – Passwörter, Räume, Bedienen, Störungen, Absenkung, Anmeldung – alle Daten erfunden.
// Beide Dienste sind nach ihrem Programm nachgestellt (Wege, Kopfzeilen, Antworten); sie prüfen das Passwort wie die echten.
import { HERKUNFT } from "../browser.mjs";
import { datei, dienstAdresse } from "../welt.mjs";

const MIN = 60e3;
const H = dienstAdresse("heizung"), L = dienstAdresse("licht");
const HP = "heiz-passwort-1", LP = "licht-passwort-2";          // erfunden
const XSS = '<img src=x onerror="window.__xss=1">';
const sp = v => JSON.stringify(v);                                // so legt die Seite Werte im Speicher des Geräts ab
const iso = t => new Date(t).toISOString();
const uhrzeit = t => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const fehler = (code, text, extra) => Object.assign(new Error(text), { code, extra });
const bis = async (fn, was) => { for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 10)); } throw new Error("Frist abgelaufen: " + was); };

// Eigener Dienst, nachgestellt: CORS nur für die Kopfzeilen und Methoden der echten Dienste, Passwort in X-Castle-Pass
// (fehlt → 401 ohne Zählung, falsch → 401 mit „rest“, fünf verschiedene falsche → 429 mit „bis“), danach die Wege.
function dienst(adresse, pass, wege) {
  const d = { adresse, pass, falsch: new Set(), sperre: 0, aus: false, stoerung: null, haelt: {}, s: null, t: 0 };
  d.jetzt = async () => { if (d.s) try { d.t = await d.s.jetzt(); } catch {} return d.t; };      // Uhr der Seite
  // Antwort eines Wegs zurückhalten, bis die Prüfung sie freigibt (liefert die Freigabe)
  d.anhalten = pfad => { let los; d.haelt[pfad] = new Promise(r => { los = r; }); return () => { delete d.haelt[pfad]; los(); }; };
  const kopf = { "access-control-allow-origin": HERKUNFT, "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet", "cache-control": "no-store" };
  d.quelle = [u => u.origin === adresse, async a => {
    if (d.aus) return "aus";
    if (a.methode === "OPTIONS") return { status: 204, kopf, text: "" };
    const antwort = (status, json) => ({ status, kopf, json });
    const pw = a.kopf["x-castle-pass"] || "", now = await d.jetzt();
    if (!pw) return antwort(401, { error: "Passwort fehlt" });
    if (d.sperre > now) return antwort(429, { error: "gesperrt", bis: d.sperre });
    if (pw !== d.pass) { d.falsch.add(pw); if (d.falsch.size >= 5) d.sperre = now + 15 * MIN; return antwort(401, { error: "Passwort falsch", rest: Math.max(0, 5 - d.falsch.size) }); }
    let b = {};
    if (a.methode === "POST") { try { b = JSON.parse(a.text) || {}; } catch { b = {}; } }
    let r;
    try { r = d.stoerung ? d.stoerung : await wege(a.url.pathname, b, a, now); r = r === undefined ? antwort(404, { error: "unbekannt" }) : Array.isArray(r) ? antwort(r[0], r[1]) : r === "aus" ? r : antwort(200, r); }
    catch (e) { if (!Number.isInteger(e.code)) throw e; r = antwort(e.code, { error: e.message, ...(e.extra || {}) }); }
    if (d.haelt[a.url.pathname]) await d.haelt[a.url.pathname];
    return r;
  }];
  return d;
}

// Heizungsdienst (worker/index.js): /status, /set, /off, /auto, /login/start, /login/poll, /plan, /plan/ende – mit o.automatik
// (neuer Dienst) dazu /automatik, /nacht/pause, /nacht/frueh und automatik im Stand; ohne: ein alter Dienst, der sie nicht kennt.
// Die Automatik ist nur so weit nachgestellt, wie die Seite sie sieht: Prüfung der Eingaben (strikt, deutsche Fehler), der
// gespeicherte Stand, Abwesenheit/Pause/„Wir sind da“ verschieben absenkung bzw. laeuft; welche Nacht läuft, setzt die Prüfung.
// h.fehlerWeg[pfad] = [status, json]: dieser Weg scheitert
const raum = (id, name, o = {}) => ({ id, name, ist: 21.3, feuchte: 48, an: true, soll: 21, leistung: 0, fenster: false, manuell: false, fensterOffen: false, fensterSeit: null, feuchtSeit: null, pause: null, ab: false, ...o });
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/, TAG = 864e5;
const nurSchluessel = (b, erlaubt, was) => { if (!b || typeof b !== "object" || Array.isArray(b)) throw fehler(400, was + " fehlt"); for (const k of Object.keys(b)) if (!erlaubt.includes(k)) throw fehler(400, "unbekannter Schlüssel: " + k); };
function heizung(raeume, o = {}) {
  const h = dienst(H, HP, (pfad, b, a, now) => {
    if (h.fehlerWeg[pfad]) return h.fehlerWeg[pfad];
    const zone = () => { const z = typeof b.zone === "number" ? b.zone : NaN; if (!Number.isSafeInteger(z) || z < 0) throw fehler(400, "Raum fehlt"); const r = h.raeume.find(x => x.id === z); if (!r) throw fehler(502, "tado-Fehler 404"); return r; };
    const auto = () => { const x = h.automatik; return { nacht: x.nacht, sommer: x.sommer, weg: x.weg, pause: x.pause, laeuft: x.laeuft, naechste: x.naechste }; };
    const status = () => {
      if (!h.verbunden) throw fehler(409, "tado nicht verbunden", { grund: h.grund });
      return (h.gesendet = { stand: iso(h.stand ?? now), zuhause: h.zuhause, raeume: h.raeume.map(r => ({ ...r })), absenkung: h.absenkung, naechste: h.naechste, ...(h.gedrosselt ? { gedrosselt: true } : {}), ...(h.automatik ? { automatik: auto() } : {}) });
    };
    const nurPost = () => { if (a.methode !== "POST") throw fehler(405, "nur POST"); };
    const neu = pfad === "/automatik" || pfad.startsWith("/nacht/");
    if (neu && !h.automatik) return undefined;                          // alter Dienst: unbekannter Weg (404)
    if (neu) { nurPost(); h.rufe.push([pfad, b]); }
    switch (pfad) {
      case "/automatik": {
        nurSchluessel(b, ["nacht", "sommer", "weg"], "Änderung");
        if (!Object.keys(b).length) throw fehler(400, "nichts zu tun");
        const x = h.automatik, z = {};
        if ("nacht" in b) {
          const n = b.nacht;
          if (n !== null) {
            nurSchluessel(n, ["ab", "bis", "ohne", "vorlauf"], "Nacht");
            if (!HHMM.test(n.ab) || !HHMM.test(n.bis)) throw fehler(400, "Nacht: Uhrzeit HH:MM");
            const m = t => +t.slice(0, 2) * 60 + +t.slice(3), lang = (m(n.bis) - m(n.ab) + 1440) % 1440;
            if (!lang || lang < 60 || lang > 720) throw fehler(400, "Nacht: 1 bis 12 Stunden");
            if (!Array.isArray(n.ohne) || n.ohne.length > 30 || n.ohne.some(i => !Number.isSafeInteger(i) || i < 0) || new Set(n.ohne).size !== n.ohne.length) throw fehler(400, "Nacht: ohne ungültig");
            if (n.vorlauf !== null && !(Number.isInteger(n.vorlauf) && n.vorlauf >= 15 && n.vorlauf <= 240)) throw fehler(400, "Nacht: Vorlauf 15–240 min");
          }
          z.nacht = n && { ab: n.ab, bis: n.bis, ohne: [...n.ohne], vorlauf: n.vorlauf };
        }
        if ("sommer" in b) { if (typeof b.sommer !== "boolean") throw fehler(400, "Sommer: an oder aus"); z.sommer = b.sommer; }
        if ("weg" in b) {
          const w = b.weg;
          if (w !== null) {
            nurSchluessel(w, ["von", "bis"], "Abwesenheit");
            if (!Number.isFinite(w.von) || !Number.isFinite(w.bis)) throw fehler(400, "Abwesenheit: von und bis");
            if (w.bis <= now || w.bis <= w.von) throw fehler(400, "Abwesenheit: Ende muss in der Zukunft und nach dem Beginn liegen");
            if (w.bis - Math.max(w.von, now) > 60 * TAG) throw fehler(400, "Abwesenheit: höchstens 60 Tage");
          }
          z.weg = w && { von: w.von, bis: w.bis };
        }
        Object.assign(x, z);
        if ("nacht" in z && !z.nacht) x.pause = null;
        // Abwesenheit: läuft sie schon, sind jetzt alle Räume abgesenkt; gelöscht endet sie (Räume zurück)
        if ("weg" in z) {
          if (abArt(h.absenkung) === "abwesend") { h.absenkung = null; x.laeuft = null; }
          if (abArt(h.naechste) === "abwesend") { h.naechste = null; x.naechste = null; }
          if (z.weg && z.weg.von <= now) { h.absenkung = { ...z.weg, art: "abwesend" }; x.laeuft = { art: "abwesend", bis: z.weg.bis }; }
          else if (z.weg) { h.naechste = { ...z.weg, art: "abwesend" }; x.naechste = { ...z.weg, art: "abwesend" }; }
        }
        if (x.sommer) { h.absenkung = null; h.naechste = null; x.laeuft = null; x.naechste = null; }
        return { ok: true, automatik: auto() };
      }
      case "/nacht/pause": {
        nurSchluessel(b, ["an"], "Pause");
        if (typeof b.an !== "boolean") throw fehler(400, "Pause: an oder aus");
        const x = h.automatik;
        if (b.an && !x.nacht) throw fehler(400, "keine Nachtabsenkung eingestellt");
        if (!b.an) x.pause = null;
        else if (abArt(h.absenkung) === "nacht") { x.pause = { von: h.absenkung.von, bis: h.absenkung.bis }; h.absenkung = null; x.laeuft = null; }
        else x.pause = h.naechsteNacht;
        return { ok: true, automatik: auto() };
      }
      case "/nacht/frueh": {
        nurSchluessel(b, ["zeiten"], "Zeiten");
        if (!Array.isArray(b.zeiten) || b.zeiten.length > 16) throw fehler(400, "höchstens 16 Zeiten");
        if (b.zeiten.some(t => !Number.isFinite(t) || t <= now - 12 * 3600e3 || t > now + 8 * TAG)) throw fehler(400, "Zeit außerhalb");
        h.frueh = [...b.zeiten];
        return { ok: true };
      }
      case "/status": return h.rohStatus ?? status();
      case "/set": { const r = zone(), t = Math.round(Number(b.temp) * 2) / 2; if (!(t >= 5 && t <= 25)) throw fehler(400, "Temperatur 5–25 °C"); Object.assign(r, { an: true, soll: t, manuell: true, ab: false }); return status(); }
      case "/off": Object.assign(zone(), { an: false, soll: null, manuell: true, leistung: 0, ab: false }); return status();
      case "/auto": { const r = zone(); Object.assign(r, { an: true, soll: r.plan ?? 20, manuell: false, ab: false }); return status(); }
      case "/login/start": h.anmeldung = { abfragen: 0 }; return { link: h.link, gueltig: 300 };
      case "/login/poll": {
        if (!h.anmeldung) return { fertig: false, abgelaufen: true };
        h.anmeldung.abfragen++;
        if (h.bestaetigt) { h.verbunden = true; h.anmeldung = null; return { fertig: true }; }
        return { fertig: false };
      }
      case "/plan/ende": {
        nurPost(); h.absenkung = null;
        const x = h.automatik;                                          // neu: beendet auch eine laufende Abwesenheit (eine Nacht nicht)
        if (x?.weg && x.weg.von <= now && x.weg.bis > now) { x.weg = { von: x.weg.von, bis: now }; if (x.laeuft?.art === "abwesend") x.laeuft = null; }
        return { ok: true };
      }
      case "/plan": {                                                   // ersetzt nur die Fenster „außer Haus“
        if (!h.mitPlan) return undefined;
        nurPost(); h.plaene.push(b);
        const f = b.fenster || [], lf = f.find(x => x.von <= now && x.bis > now), n = f.find(x => x.von > now);
        if (abArt(h.absenkung) === "aussen") h.absenkung = lf ? { ...lf, art: "aussen" } : null;
        if (abArt(h.naechste) === "aussen") h.naechste = n ? { ...n, art: "aussen" } : null;
        return { ok: true, fenster: f, aktiv: lf || null };
      }
      default: return undefined;
    }
  });
  Object.assign(h, { raeume, zuhause: true, absenkung: null, naechste: null, gedrosselt: false, verbunden: true, grund: null, anmeldung: null, bestaetigt: false,
    link: "https://login.tado.com/oauth2/device?user_code=ABC123", rohStatus: null, gesendet: null, fehlerWeg: {}, rufe: [], frueh: null, naechsteNacht: null, mitPlan: false, plaene: [],
    automatik: o.automatik ? { nacht: null, sommer: false, weg: null, pause: null, laeuft: null, naechste: null, ...(o.automatik === true ? {} : o.automatik) } : null });
  return h;
}
const abArt = x => x && (x.art === "nacht" || x.art === "abwesend") ? x.art : "aussen";

// Lichtdienst (licht/index.js): /status, /set, /szene, /allesaus, /login/start – und /kater (die Seite holt Futter/Klo mit dem Licht-Passwort)
const kennung = n => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`, szId = n => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
const bereich = (n, name, o = {}) => ({ id: kennung(n), gruppe: "gruppe-" + n, typ: "raum", name, an: false, hell: 50, szenen: [], ...o });
function licht(bereiche) {
  const ID = /^[0-9a-f-]{20,64}$/i;
  const l = dienst(L, LP, (pfad, b, a, now) => {
    const status = () => { if (!l.verbunden) throw fehler(409, "Hue nicht verbunden"); return (l.gesendet = { stand: iso(now), bereiche: l.bereiche.map(x => ({ ...x })) }); };
    switch (pfad) {
      case "/status": return status();
      case "/set": {
        if (typeof b.id !== "string" || !ID.test(b.id)) throw fehler(400, "Bereich fehlt");
        const x = l.bereiche.find(y => y.id === b.id); if (!x) throw fehler(502, "Hue-Fehler 404");
        if (typeof b.an !== "boolean" && b.hell == null) throw fehler(400, "nichts zu tun");
        if (typeof b.an === "boolean") x.an = b.an;
        if (b.hell != null) { const w = Number(b.hell); if (!Number.isFinite(w)) throw fehler(400, "Helligkeit 1–100"); x.hell = Math.max(1, Math.min(100, w)); x.an = true; }
        return status();
      }
      case "/szene": {
        if (typeof b.id !== "string" || !ID.test(b.id)) throw fehler(400, "Szene fehlt");
        const x = l.bereiche.find(y => y.szenen.some(z => z.id === b.id)); if (!x) throw fehler(502, "Hue-Fehler 404");
        x.an = true; x.hell = 30; return status();
      }
      case "/allesaus": for (const x of l.bereiche) x.an = false; return status();
      case "/login/start": l.anmeldung = true; return { link: l.link };
      case "/kater": return { futter: null, klo: null, wlan: false, notizen: [], absender: [], haushalt: [] };
      default: return undefined;
    }
  });
  Object.assign(l, { bereiche, verbunden: true, anmeldung: false, link: "https://api.meethue.com/v2/oauth2/authorize?client_id=erfunden&response_type=code&state=11111111-2222-4333-8444-555555555555", gesendet: null });
  return l;
}

// Seite „Steuern“ mit beiden Diensten öffnen (die Dienste lesen die Uhr der Seite)
async function auf(p, h, l, o = {}) {
  h.t ||= p.UHR; l.t ||= p.UHR;                       // bis die Seite steht, gilt die Uhr des Prüfgerüsts (sonst wäre der erste Stand uralt)
  const s = await p.seite({ hash: "steuern", ...o, quellen: [datei("heizung", { url: H }), datei("licht", { url: L }), h.quelle, l.quelle, ...(o.quellen || [])] });
  h.s = l.s = s;
  return s;
}
const beide = { heizungPass: sp(HP), lichtPass: sp(LP) };
const da = (s, n, m) => s.warte((n, m) => document.querySelectorAll("#heat-rooms .room").length === n && document.querySelectorAll("#licht-list .lamp").length === m, { was: `${n} Räume, ${m} Lichtbereiche` }, n, m);
// Berührung ohne Abwarten der Abrufe: mehrere schnelle Tipps bzw. Tipp, während eine Antwort noch aussteht
async function tipp(s, wahl, n = 1) {
  const m = await s.js(w => { const e = document.querySelector(w); if (!e) return null; e.scrollIntoView({ block: "center", inline: "center" }); const b = e.getBoundingClientRect(); return b.width && b.height ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; }, wahl);
  if (!m) throw new Error("nicht sichtbar: " + wahl);
  for (let i = 0; i < n; i++) { await s.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [m] }); await s.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
}
// Antippen und abwarten, bis der Browser die Berührung verarbeitet hat (zwei Bilder später): der Klick folgt der Berührung
// nicht immer sofort – ohne das läse die Prüfung gelegentlich, bevor der Abruf begonnen hat
const bilder = s => s.js(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))));
const tippe = async (s, w) => { await s.tippe(w); await bilder(s); await s.ruhe(); };
// Antippen, das sicher ankommt: der Browser verschluckt gelegentlich eine Berührung kurz nach einer anderen (kein Klick) –
// dann noch einmal, aber nur, solange die erwartete Wirkung (fn) ausbleibt
async function sicherTippen(s, wahl, fn) {
  for (let i = 0; i < 4; i++) { await tippe(s, wahl); for (let k = 0; k < 40 && !fn(); k++) await new Promise(r => setTimeout(r, 10)); if (fn()) return s.ruhe(); }
  throw new Error("Antippen ohne Wirkung: " + wahl);
}
// n Minuten vergehen lassen; jede Minute eine Taste, sonst spränge die Seite nach 2 min ohne Bedienung zur Übersicht
const warten = async (s, min) => { for (let i = 0; i < min; i++) { await s.taste("Shift"); await s.zeit(MIN); } };
const knopf = (z, a) => `#heat-rooms .room[data-z="${z}"] [data-a="${a}"]`;
// was die Kachel eines Raums zeigt
const kachel = (s, z) => s.js(z => {
  const e = document.querySelector(`#heat-rooms .room[data-z="${z}"]`); if (!e) return null;
  const t = q => e.querySelector(q)?.textContent.replace(/\s+/g, " ").trim() ?? null;
  return { name: t(".nm"), ist: t(".tp"), feuchte: t(".sub"), soll: t(".sv"), marke: t(".badge"), art: [...e.classList].filter(k => k !== "room").sort().join(" "),
    knoepfe: [...e.querySelectorAll("button")].map(b => b.textContent.trim()).join(" "), balken: e.querySelector(".bar")?.style.width ?? null };
}, z);
const soll = (s, z) => s.js(z => document.querySelector(`#heat-rooms .room[data-z="${z}"] .sv`)?.textContent ?? null, z);
const lampe = (s, n) => s.js(id => {
  const e = document.querySelector(`#licht-list .lamp[data-id="${id}"]`); if (!e) return null;
  const r = e.querySelector("input[type=range]"), sz = e.querySelector("select");
  return { name: e.querySelector(".nm").textContent.replace(/\s+/g, " ").trim(), an: e.classList.contains("on"), text: e.querySelector(".pct").textContent, regler: r ? r.value : null,
    szenen: sz ? [...sz.options].map(o => o.textContent).join("|") : null, knopf: e.querySelector(".lamp-btn").getAttribute("aria-label") };
}, kennung(n));
const gesendet = (s, adr, pfad) => s.an(adr + pfad).filter(a => a.methode !== "OPTIONS");
const koerper = l => l.map(a => a.text);
const meldung = (s, q) => s.js(q => { const e = document.querySelector(q); return e && !e.hidden ? e.textContent.replace(/\s+/g, " ").trim() : ""; }, q);
const gespeichert = (s, k) => s.js(k => localStorage.getItem(k), k);
// nichts ragt aus dem Bild, nichts aus seiner Kachel
const bild = s => s.js(() => {
  const w = innerWidth, raus = [], sicht = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? b : null; };
  for (const k of document.querySelectorAll('[data-seite="steuern"] :is(.room,.lamp,.abb,.heat-msg,.kopf,form)')) {
    const b = sicht(k); if (!b) continue;
    if (b.left < -0.5 || b.right > w + 0.5) raus.push("Bild: " + k.className);
    for (const x of k.querySelectorAll("button,input,select,.nm,.tp,.sv,.sub,.badge,.pct,b,small,a")) { const c = sicht(x); if (c && (c.left < b.left - 0.5 || c.right > b.right + 0.5)) raus.push(k.className + " > " + (x.className || x.tagName)); }
  }
  return { quer: document.documentElement.scrollWidth > w || document.body.scrollWidth > w, raus };
});

// für weitere Teile (heizung-automatik.mjs): der nachgestellte Heizungsdienst und die Helfer
export { heizung, raum, H, HP, MIN, sp, uhrzeit, tippe, warten, gesendet, koerper, meldung, kachel, bild };

export default async function (p) {
  const U = p.UHR;                                   // Mittwoch, 13.1.2027, 10:30 Uhr

  // ---------- ohne Dienste (data/heizung.json und data/licht.json fehlen): beide Kästen bleiben weg, niemand wird gefragt
  {
    const s = await p.seite({ hash: "steuern", speicher: beide });
    await s.ruhe();
    p.eq("ohne Dienste: Heizung und Licht ausgeblendet", [await s.sichtbar("#heat"), await s.sichtbar("#licht")], [false, false]);
    p.eq("ohne Dienste: kein Abruf an einen Dienst", s.an("workers.dev").length, 0);
    await s.zu();
  }

  // ---------- Dienst-Adresse nur in der Form der eigenen Dienste: eine fremde Adresse bekommt kein Passwort
  {
    const s = await p.seite({ hash: "steuern", speicher: beide, quellen: [datei("heizung", { url: "https://heizung.example.com" }), datei("licht", { url: "http://katzingers-licht.katzingers-castle.workers.dev" })] });
    await s.ruhe();
    p.eq("fremde Dienst-Adresse: Kästen bleiben weg", [await s.sichtbar("#heat"), await s.sichtbar("#licht")], [false, false]);
    p.eq("fremde Dienst-Adresse: kein Abruf dorthin", s.abrufe.filter(a => /example\.com|workers\.dev/.test(a.url)).length, 0);
    await s.zu();
  }

  // ---------- Passwörter: Hinweis, falsch, richtig, gemerkt, auf dem Dienst geändert
  {
    const h = heizung([raum(1, "Wohnzimmer")]), l = licht([bereich(1, "Wohnzimmer", { an: true })]);
    const s = await auf(p, h, l);
    await s.ruhe();
    p.eq("Heizung ohne Passwort: Feld und Hinweis", [await s.sichtbar("#heat-form"), await s.text("#heat-rooms")], [true, "Die Heizung ist mit einem eigenen Passwort geschützt."]);
    p.eq("Licht ohne Passwort: Feld und Hinweis", [await s.sichtbar("#licht-form"), await s.text("#licht-list"), await s.sichtbar("#licht-aus")], [true, "Das Licht ist mit einem eigenen Passwort geschützt.", false]);
    p.eq("ohne Passwort fragt die Seite die Dienste nicht", s.an("workers.dev").length, 0);

    await s.schreibe("#heat-pin", "falsch-1");
    await tippe(s, "#heat-form button[type=submit]");
    await s.warte(() => /falsch/.test(document.querySelector("#heat-err").textContent), { was: "Heizung: Passwort falsch" });
    p.eq("Heizung: falsches Passwort wird gemeldet", await s.text("#heat-err"), "Passwort falsch (noch 4 Versuche)");
    p.eq("Heizung: falsches Passwort bleibt nicht gespeichert, Feld ist leer und wieder da", [await gespeichert(s, "heizungPass"), await s.js(() => document.querySelector("#heat-pin").value), await s.sichtbar("#heat-form"), await s.js(() => document.querySelectorAll("#heat-rooms .room").length)], ['""', "", true, 0]);
    const erster = gesendet(s, H, "/status")[0];
    p.eq("Heizung: Abruf mit Passwort und Gerätekennung in den Kopfzeilen", [erster.methode, erster.url, erster.kopf["x-castle-pass"], /^[0-9a-f]{32}$/.test(erster.kopf["x-castle-geraet"]), erster.text], ["GET", H + "/status", "falsch-1", true, ""]);
    await s.schreibe("#heat-pin", HP);
    await s.taste("Enter");
    await da(s, 1, 0);
    p.eq("Heizung: richtiges Passwort öffnet die Räume", [await s.text("#heat-err"), await s.sichtbar("#heat-form"), await gespeichert(s, "heizungPass"), await s.js(() => document.querySelector("#heat-pin").value)], ["", false, sp(HP), ""]);

    await s.schreibe("#licht-pass", "falsch-2");
    await tippe(s, "#licht-form button[type=submit]");
    await s.warte(() => /falsch/.test(document.querySelector("#licht-err").textContent), { was: "Licht: Passwort falsch" });
    p.eq("Licht: falsches Passwort wird gemeldet", [await s.text("#licht-err"), await gespeichert(s, "lichtPass"), await s.sichtbar("#licht-form")], ["Passwort falsch (noch 4 Versuche)", '""', true]);
    const vorKater = gesendet(s, L, "/kater").length;
    await s.schreibe("#licht-pass", LP);
    await tippe(s, "#licht-form button[type=submit]");
    await da(s, 1, 1);
    await s.ruhe();
    p.eq("Licht: richtiges Passwort öffnet die Bereiche", [await s.text("#licht-err"), await s.sichtbar("#licht-form"), await gespeichert(s, "lichtPass"), await s.sichtbar("#licht-aus")], ["", false, sp(LP), true]);
    p.eq("Licht: nach dem Öffnen kommen Futter und Klo gleich mit (ein Abruf /kater)", [vorKater, gesendet(s, L, "/kater").length, gesendet(s, L, "/kater")[0]?.kopf["x-castle-pass"]], [0, 1, LP]);

    await s.neuLaden();
    await da(s, 1, 1);
    p.eq("gemerkte Passwörter: nach dem Neuladen ohne Eingabe offen", [await s.sichtbar("#heat-form"), await s.sichtbar("#licht-form")], [false, false]);

    // Passwort auf dem Dienst geändert: einmal abgelehnt, dann fragt die Seite nicht weiter (sonst sperrte der Dienst den Anschluss)
    h.pass = "heiz-neu-9"; l.pass = "licht-neu-9";
    await warten(s, 2);
    p.eq("Heizung: gemerktes Passwort gilt nicht mehr – Feld mit Meldung, Räume weg", [await s.sichtbar("#heat-form"), await s.text("#heat-err"), await gespeichert(s, "heizungPass"), await s.js(() => document.querySelectorAll("#heat-rooms .room").length)], [true, "Passwort falsch (noch 3 Versuche)", '""', 0]);
    p.eq("Licht: gemerktes Passwort gilt nicht mehr – Feld mit Meldung, Bereiche weg", [await s.sichtbar("#licht-form"), await s.text("#licht-err"), await gespeichert(s, "lichtPass"), await s.js(() => document.querySelectorAll("#licht-list .lamp").length)], [true, "Passwort falsch (noch 3 Versuche)", '""', 0]);
    const nH = s.an(H).length, nL = s.an(L).length;
    await warten(s, 6);
    p.eq("nach der Ablehnung kein weiterer Abruf mit dem alten Passwort", [s.an(H).length - nH, s.an(L).length - nL], [0, 0]);

    // Geheimnisse: nie in einer Adresse, jedes Passwort nur an seinen Dienst und nur in der Kopfzeile
    const mit = t => s.abrufe.filter(a => (a.url + "\n" + JSON.stringify(a.kopf) + "\n" + a.text).includes(t));
    p.eq("kein Passwort in einer Adresse oder einem Körper", s.abrufe.filter(a => [HP, LP, "falsch-1", "falsch-2"].some(t => (a.url + "\n" + a.text).includes(t))).length, 0);
    p.eq("Heizungs-Passwort geht nur an den Heizungsdienst", [...new Set([...mit(HP), ...mit("falsch-1")].map(a => new URL(a.url).origin))], [H]);
    p.eq("Licht-Passwort geht nur an den Lichtdienst", [...new Set([...mit(LP), ...mit("falsch-2")].map(a => new URL(a.url).origin))], [L]);
    p.eq("an die Dienste gehen nur GET und POST (mit Vorabfrage)", [...new Set(s.an("workers.dev").map(a => a.methode))].sort(), ["GET", "OPTIONS", "POST"].filter(m => m !== "POST"));
    await s.zu();
  }

  // ---------- gesperrt (zu viele Fehlversuche): Meldung mit Uhrzeit, das Passwort bleibt, nach der Sperre geht es von selbst weiter
  {
    const h = heizung([raum(1, "Wohnzimmer")]), l = licht([bereich(1, "Wohnzimmer")]);
    h.sperre = l.sperre = U + 10 * MIN;
    const s = await auf(p, h, l, { speicher: beide });
    await s.warte(() => !document.querySelector("#heat-msg").hidden && !document.querySelector("#licht-msg").hidden, { was: "Sperre gemeldet" });
    p.eq("Heizung gesperrt: Meldung mit Ende der Sperre", await meldung(s, "#heat-msg"), "Zu viele Fehlversuche, gesperrt bis 10:40.");
    p.eq("Licht gesperrt: Meldung mit Ende der Sperre", await meldung(s, "#licht-msg"), "Zu viele Fehlversuche, gesperrt bis 10:40.");
    p.eq("gesperrt: Passwörter bleiben gespeichert, kein Eingabefeld", [await gespeichert(s, "heizungPass"), await gespeichert(s, "lichtPass"), await s.sichtbar("#heat-form"), await s.sichtbar("#licht-form")], [sp(HP), sp(LP), false, false]);
    await warten(s, 12);
    await da(s, 1, 1);
    p.eq("nach der Sperre: Räume und Bereiche da, Meldungen weg", [await meldung(s, "#heat-msg"), await meldung(s, "#licht-msg")], ["", ""]);
    await s.zu();
  }

  // ---------- Räume anzeigen: Temperatur, Ziel, Feuchte, Heizleistung, aus, Hinweise – und nichts aus den Daten wird ausgeführt
  {
    const lang = "Sehr langer Raumname im Dachgeschoss hinten links neben der Treppe";
    const h = heizung([
      raum(1, "Wohnzimmer", { leistung: 35 }),
      raum(2, "Küche", { an: false, soll: null, ist: 19.2, feuchte: null }),
      raum(3, "Schlafzimmer", { manuell: true, soll: 17.5, feuchte: 66.6, feuchtSeit: U - 25 * MIN }),
      raum(4, "Bad", { feuchte: 72, fenster: true, fensterOffen: true, fensterSeit: U - 5 * MIN, leistung: 100 }),
      raum(5, "Arbeitszimmer", { an: false, soll: null, manuell: true, pause: { bis: U + 14 * MIN, danach: 20, plan: false, soll: 20 }, feuchte: 61 }),
      raum(6, "Gästezimmer", { ab: true, soll: 18, manuell: true, fensterOffen: true, ist: null, leistung: 3 }),
      raum(7, XSS, { fensterOffen: true, feuchte: 59.4 }),
      raum(8, lang, { soll: 25, manuell: true }),
    ]);
    const l = licht([]);
    const s = await auf(p, h, l, { speicher: beide });
    await da(s, 8, 0);
    p.eq("Kopf: live mit der Uhrzeit des Standes", await s.text("#heat-stamp"), "live · " + uhrzeit(Date.parse(h.gesendet.stand)));
    p.eq("Raum heizt: Ist, Ziel, Feuchte, Balken der Heizleistung", await kachel(s, 1), { name: "Wohnzimmer", ist: "21,3°", feuchte: "48 % Feuchte", soll: "21,0°", marke: null, art: "fe-ok heating", knoepfe: "− + Aus", balken: "35%" });
    p.eq("Raum aus: „aus“ statt Ziel, kein Knopf „Aus“, keine Feuchte ohne Wert", await kachel(s, 2), { name: "Küche", ist: "19,2°", feuchte: "", soll: "aus", marke: null, art: "off", knoepfe: "− +", balken: null });
    p.eq("von Hand gestellt und feucht: „Zeitplan“ und „lüften“ (ab 65 %, orange)", await kachel(s, 3), { name: "Schlafzimmer", ist: "21,3°", feuchte: "67 % Feuchte", soll: "17,5°", marke: "lüften", art: "fe-wa feucht", knoepfe: "− + Aus Zeitplan", balken: null });
    p.eq("Fenster offen: Hinweis statt „lüften“, ab 70 % rot, volle Heizleistung", await kachel(s, 4), { name: "Bad", ist: "21,3°", feuchte: "72 % Feuchte", soll: "21,0°", marke: "Fenster offen", art: "fe-ba heating", knoepfe: "− + Aus", balken: "100%" });
    p.eq("Fenster-Pause: aus bis zur Uhrzeit", await kachel(s, 5), { name: "Arbeitszimmer", ist: "21,3°", feuchte: "61 % Feuchte", soll: "aus", marke: "Fenster · bis " + uhrzeit(U + 14 * MIN), art: "fe-wa off", knoepfe: "− + Zeitplan", balken: null });
    p.eq("Absenkung geht vor „Fenster offen?“, ohne Temperatur ein Strich, kleine Leistung als Mindestbalken", await kachel(s, 6), { name: "Gästezimmer", ist: "–°", feuchte: "48 % Feuchte", soll: "18,0°", marke: "Absenkung 18°", art: "fe-ok heating", knoepfe: "− + Aus Zeitplan", balken: "8%" });
    p.eq("Raumname mit HTML steht wörtlich da, „Fenster offen?“ ohne Meldung von tado", await kachel(s, 7), { name: XSS, ist: "21,3°", feuchte: "59 % Feuchte", soll: "21,0°", marke: "Fenster offen?", art: "fe-ok", knoepfe: "− + Aus", balken: null });
    p.eq("aus den Raumdaten entsteht kein Bild und läuft nichts", [await s.js(() => document.querySelectorAll("#heat img, #heat script").length), await s.js(() => window.__xss ?? null)], [0, null]);
    p.eq("Tooltip der Fenster-Pause nennt, was danach gilt", await s.js(() => document.querySelector('#heat-rooms .room[data-z="5"] .badge').title), `Fenster offen: Heizung bis ${uhrzeit(U + 14 * MIN)} aus, danach wieder 20,0°`);
    p.eq("Tooltip des Raums nennt Heizleistung und Feuchte", [await s.js(() => document.querySelector('#heat-rooms .room[data-z="1"]').title), await s.js(() => document.querySelector('#heat-rooms .room[data-z="3"]').title)], ["Wohnzimmer · heizt mit 35 %", "Schlafzimmer · 67 % Luftfeuchte, seit 25 min über 65 % – lüften"]);
    for (const [b, ho] of [[1180, 820], [1024, 768], [820, 1180], [390, 844]]) {
      await s.groesse(b, ho);
      p.eq(`Räume bei ${b}×${ho}: nichts ragt hinaus, kein Querrollen`, await bild(s), { quer: false, raus: [] });
    }
    p.eq("langer Raumname wird gekürzt, die Knöpfe bleiben erreichbar", await s.js(() => { const e = document.querySelector('#heat-rooms .room[data-z="8"]'), n = e.querySelector(".nm"), k = e.querySelector('[data-a="plus"]').getBoundingClientRect(); return [n.scrollWidth > n.clientWidth, k.width >= 30 && k.right <= innerWidth]; }), [true, true]);
    await s.groesse(1180, 820);

    // tado steht auf „abwesend“ bzw. liefert wegen der Abfragegrenze den letzten Stand
    h.zuhause = false;
    await warten(s, 2);
    p.eq("tado abwesend: steht im Kopf", await s.text("#heat-stamp"), "abwesend · live · " + uhrzeit(Date.parse(h.gesendet.stand)));
    h.zuhause = true; h.gedrosselt = true;
    await warten(s, 2);
    p.eq("tado-Limit: Kopf nennt den Stand statt „live“", await s.text("#heat-stamp"), "tado-Limit · Stand " + uhrzeit(Date.parse(h.gesendet.stand)));
    // Feuchte mit Hysterese: 64 % nach 67 % bleibt „lüften“, unter 63 % ist es weg
    h.gedrosselt = false; h.raeume[2].feuchte = 64;
    await warten(s, 2);
    p.eq("„lüften“ bleibt zwischen 63 und 65 % stehen", (await kachel(s, 3)).marke, "lüften");
    h.raeume[2].feuchte = 62;
    await warten(s, 2);
    p.eq("„lüften“ endet unter 63 %", [(await kachel(s, 3)).marke, (await kachel(s, 3)).art], [null, "fe-wa"]);
    await s.zu();
  }

  // ---------- Heizung bedienen: Ziel in halben Grad, gebündelt, Grenzen, Aus, Zeitplan, Anzeige sofort
  {
    const h = heizung([raum(1, "Wohnzimmer"), raum(2, "Küche", { an: false, soll: null, ist: 19.2 }), raum(3, "Schlafzimmer", { manuell: true, soll: 24.5 }), raum(4, "Bad", { soll: 5.5 }), raum(5, "Arbeitszimmer", { an: false, soll: null, ist: null })]);
    const l = licht([]);
    const s = await auf(p, h, l, { speicher: beide });
    await da(s, 5, 0);
    const setzen = () => koerper(gesendet(s, H, "/set"));

    await tipp(s, knopf(1, "plus"), 4);
    p.eq("vier schnelle Tipps auf +: Anzeige sofort zwei Grad höher, noch nichts gesendet", [await soll(s, 1), setzen().length], ["23,0°", 0]);
    await s.zeit(1000);
    p.eq("1 s nach dem letzten Tipp: noch nichts gesendet", setzen().length, 0);
    await tipp(s, knopf(1, "minus"));
    await s.zeit(1000);
    p.eq("ein weiterer Tipp verlängert die Wartezeit", [await soll(s, 1), setzen().length], ["22,5°", 0]);
    await s.zeit(300);
    p.eq("1,2 s nach dem letzten Tipp geht genau ein /set mit dem Endwert hinaus", setzen(), ['{"zone":1,"temp":22.5}']);
    const ab = gesendet(s, H, "/set")[0];
    p.eq("/set: POST mit JSON, Passwort und Gerätekennung", [ab.methode, ab.url, ab.kopf["content-type"], ab.kopf["x-castle-pass"], /^[0-9a-f]{32}$/.test(ab.kopf["x-castle-geraet"])], ["POST", H + "/set", "application/json", HP, true]);
    p.eq("danach zeigt die Kachel den Stand des Dienstes (von Hand gestellt: „Zeitplan“ erscheint)", [await soll(s, 1), (await kachel(s, 1)).knoepfe, (await kachel(s, 1)).art], ["22,5°", "− + Aus Zeitplan", "fe-ok"]);

    // Grenzen 5 und 25 °C
    await tipp(s, knopf(3, "plus"), 3);
    await tipp(s, knopf(4, "minus"), 3);
    p.eq("Ziel endet bei 25 °C bzw. 5 °C", [await soll(s, 3), await soll(s, 4)], ["25,0°", "5,0°"]);
    await s.zeit(1300);
    p.eq("zwei Räume gestellt: je Raum ein /set, an den Grenzen", setzen().slice(1).sort(), ['{"zone":3,"temp":25}', '{"zone":4,"temp":5}']);

    // ausgeschalteter Raum: + beginnt bei der gerundeten Raumtemperatur (ohne Temperatur bei 20 °C)
    await tipp(s, knopf(2, "plus"));
    await tipp(s, knopf(5, "minus"));
    p.eq("Raum war aus: + beginnt bei der Raumtemperatur, ohne Messwert bei 20 °C", [await soll(s, 2), await soll(s, 5), (await kachel(s, 2)).art], ["19,5°", "19,5°", "fe-ok"]);
    await s.zeit(1300);
    p.eq("… und schaltet ihn mit /set ein", setzen().slice(3).sort(), ['{"zone":2,"temp":19.5}', '{"zone":5,"temp":19.5}']);

    // „Aus“ und „Zeitplan“ gehen sofort; solange die Antwort aussteht, zeigt die Kachel schon das Neue (blass)
    let los = h.anhalten("/off");
    await tipp(s, knopf(1, "off"));
    await bis(() => gesendet(s, H, "/off").length === 1, "/off gesendet");
    p.eq("„Aus“: sofort gesendet, Anzeige schon „aus“ und in Arbeit", [koerper(gesendet(s, H, "/off")), await soll(s, 1), (await kachel(s, 1)).art], [['{"zone":1}'], "aus", "busy fe-ok"]);
    los(); await s.ruhe();
    p.eq("„Aus“ bestätigt: Raum aus, kein Knopf „Aus“ mehr", [await soll(s, 1), (await kachel(s, 1)).art, (await kachel(s, 1)).knoepfe], ["aus", "fe-ok off", "− + Zeitplan"]);
    await tippe(s, knopf(1, "auto"));
    p.eq("„Zeitplan“: sofort /auto, Raum folgt wieder dem Plan", [koerper(gesendet(s, H, "/auto")), await soll(s, 1), (await kachel(s, 1)).knoepfe], [['{"zone":1}'], "20,0°", "− + Aus"]);

    // während einer Eingabe überschreibt ein Abruf die Anzeige nicht (auch keiner, der vorher begann)
    await tippe(s, '#nav a[data-p="wetter"]');
    los = h.anhalten("/status");
    const vorher = gesendet(s, H, "/status").length;
    await tipp(s, '#nav a[data-p="steuern"]');                       // Öffnen von „Steuern“ lädt sofort – die Antwort bleibt noch aus
    await bis(() => gesendet(s, H, "/status").length > vorher, "Abruf /status unterwegs");
    await s.warte(() => !!document.querySelector('#heat-rooms .room[data-z="3"] [data-a="off"]') && document.documentElement.dataset.seite === "steuern", { was: "Steuern offen" });
    await tipp(s, knopf(3, "off"));
    await bis(() => gesendet(s, H, "/off").length === 2, "zweites /off");
    await s.warte(() => document.querySelector('#heat-rooms .room[data-z="3"]').classList.contains("off") && !document.querySelector('#heat-rooms .room[data-z="3"]').classList.contains("busy"), { was: "Raum 3 aus" });
    los(); await s.ruhe();
    p.eq("ein älterer Abruf, der erst nach der Eingabe antwortet, gilt nicht mehr", [await soll(s, 3), (await kachel(s, 3)).art], ["aus", "fe-ok off"]);

    // Fehler beim Stellen: Anzeige springt zurück, Meldung
    h.stoerung = [502, { error: "tado gerade nicht erreichbar" }];
    await tipp(s, knopf(4, "plus"), 2);
    p.eq("vor dem Fehler: Anzeige schon geändert", await soll(s, 4), "6,0°");
    await s.zeit(1300);
    p.eq("Stellen gescheitert: Anzeige wieder wie vorher, Meldung", [await soll(s, 4), await meldung(s, "#heat-msg"), (await kachel(s, 4)).art], ["5,0°", "Bad nicht geändert: tado gerade nicht erreichbar. Bitte noch einmal tippen.", "fe-ok"]);
    p.eq("… der Toast sagt es im Bild, der Raum trägt eine Marke", [await s.sichtbar("#toast"), await s.text("#toast-t"), (await kachel(s, 4)).marke], [true, "Bad nicht geändert: tado gerade nicht erreichbar", "nicht geändert"]);
    h.stoerung = null;
    await s.zeit(61e3);
    p.eq("… die Marke geht nach einer Minute von selbst", (await kachel(s, 4)).marke, null);
    h.stoerung = [502, { error: "tado gerade nicht erreichbar" }];
    await tippe(s, knopf(4, "plus")); await s.zeit(1300);
    p.eq("erneut gescheitert: Marke wieder da", (await kachel(s, 4)).marke, "nicht geändert");
    h.stoerung = null;
    await tippe(s, knopf(4, "off"));
    p.eq("nächste geglückte Eingabe nimmt Meldung und Marke weg", [await meldung(s, "#heat-msg"), await soll(s, 4), (await kachel(s, 4)).marke], ["", "aus", null]);
    p.eq("beim Bedienen keine Fehler in der Seite", s.fehler, []);
    await s.zu();
  }

  // ---------- Störungen der Heizung: der letzte Stand bleibt stehen, die Meldung sagt, was los ist
  {
    const h = heizung([raum(1, "Wohnzimmer")]), l = licht([]);
    const s = await auf(p, h, l, { speicher: beide, fehlerErlaubt: true });   // fehlerErlaubt: Das Gerüst meldet die Antwort an den abgebrochenen Abruf (Zeitlimit) als eigenen Fehler
    await da(s, 1, 0);
    const stand = await s.text("#heat-stamp");
    const fall = async (name, stoerung, text) => {
      if (stoerung === "aus") h.aus = true; else if (stoerung === "roh") h.rohStatus = { ok: true }; else h.stoerung = stoerung;
      await warten(s, 2);
      p.eq(name, [await meldung(s, "#heat-msg"), (await kachel(s, 1))?.ist, await s.text("#heat-stamp")], [text, "21,3°", stand]);
      h.aus = false; h.rohStatus = null; h.stoerung = null;
    };
    await fall("tado nicht erreichbar (502): Meldung, Räume bleiben", [502, { error: "tado gerade nicht erreichbar" }], "tado gerade nicht erreichbar – neuer Versuch gleich.");
    await fall("Abfragegrenze von tado (429 ohne Sperre): Meldung, Räume bleiben", [429, { error: "tado-Abfragegrenze erreicht" }], "tado-Abfragegrenze erreicht – neuer Versuch gleich.");
    await fall("Sperre (429 mit Zeitpunkt): Meldung mit Uhrzeit, Räume bleiben", [429, { error: "gesperrt", bis: U + 40 * MIN }], "Zu viele Fehlversuche, gesperrt bis 11:10.");
    await fall("Dienst nicht erreichbar: „keine Verbindung“, Räume bleiben", "aus", "keine Verbindung – neuer Versuch gleich.");
    await fall("unverständliche Antwort: gilt als Störung, Räume bleiben", "roh", "unerwartete Antwort – neuer Versuch gleich.");
    await fall("Fehler ohne Text (500): Nummer des Fehlers", [500, {}], "Fehler 500 – neuer Versuch gleich.");
    await fall("Fehlertext mit HTML steht wörtlich da", [502, { error: XSS }], XSS + " – neuer Versuch gleich.");
    p.eq("aus Fehlertexten entsteht kein Bild", await s.js(() => document.querySelectorAll("#heat img").length), 0);
    await warten(s, 2);
    p.eq("Dienst wieder da: Meldung weg, neuer Stand", [await meldung(s, "#heat-msg"), await s.text("#heat-stamp")], ["", "live · " + uhrzeit(Date.parse(h.gesendet.stand))]);

    // Dienst antwortet gar nicht: nach 20 s gibt die Seite auf
    const los = h.anhalten("/status"), vorher = gesendet(s, H, "/status").length;
    await s.taste("Shift"); await s.js(`__uhr.vor(${MIN})`); await s.taste("Shift"); await s.js(`__uhr.vor(${MIN})`);
    await bis(() => gesendet(s, H, "/status").length === vorher + 1, "Abruf /status unterwegs");
    await s.js("__uhr.vor(21000)");
    await s.warte(() => !document.querySelector("#heat-msg").hidden, { was: "Zeitüberschreitung gemeldet" });
    p.eq("Dienst antwortet nicht: nach 20 s „Zeitüberschreitung“, Räume bleiben", [await meldung(s, "#heat-msg"), (await kachel(s, 1))?.ist], ["Zeitüberschreitung – neuer Versuch gleich.", "21,3°"]);
    los(); await s.ruhe();
    p.eq("keine Fehler in der Seite (nur das Gerüst meldet den abgebrochenen Abruf)", s.fehler.filter(f => !f.startsWith("Prüfgerüst:")), []);
    await s.zu();
  }

  // ---------- Alte Raumwerte: ab 20 min grau mit Stand statt „live“, auch auf der Übersicht; große Schrift rechts, solange Platz ist
  {
    const h = heizung([raum(1, "Wohnzimmer", { leistung: 35 }), raum(2, "Küche", { fensterOffen: true }), raum(3, "Bad", { feuchte: 72, feuchtSeit: U - 25 * MIN })]), l = licht([]);
    const s = await auf(p, h, l, { speicher: beide });
    await da(s, 3, 0);
    const kopf = () => s.js(() => [document.querySelector("#heat-stamp").textContent, document.querySelector("#heat-rooms").classList.contains("alt")]);
    const start = () => s.js(() => ({ zeilen: [...document.querySelectorAll("#zuhause-r .zr")].map(z => [z.className, z.querySelector(".zr-st")?.textContent || ""].join("|")), fuss: document.querySelector("#zuhause-f").hidden ? null : document.querySelector("#zuhause-f").textContent }));
    p.eq("frischer Stand: live, nicht grau", await kopf(), ["live · 10:30", false]);
    h.stand = U - 15 * MIN; await warten(s, 2);
    p.eq("Stand unter 20 min: noch live", await kopf(), ["live · 10:15", false]);
    h.stand = U - 40 * MIN; await warten(s, 2);
    p.eq("Stand über 20 min: „nicht aktuell“ und grau", await kopf(), ["nicht aktuell · Stand 09:50", true]);
    await s.js(() => { location.hash = "start"; }); await s.ruhe();
    p.eq("Übersicht: graue Zeilen ohne Hinweise, der Stand steht darunter", await start(), { zeilen: ["zr alt|", "zr alt|", "zr alt|"], fuss: "Heizung: Stand 09:50" });
    h.stand = U - 26 * 60 * MIN; await warten(s, 7);
    p.eq("Stand von gestern: mit Tag", (await start()).fuss, "Heizung: Stand Di., 12.1. 08:30");
    h.stand = null; h.stoerung = [502, { error: "tado gerade nicht erreichbar" }]; await warten(s, 7);
    p.eq("dazu eine Störung: Stand und Grund", (await start()).fuss, "Heizung: Stand Di., 12.1. 08:30 · tado gerade nicht erreichbar");
    h.stoerung = null; await warten(s, 7);
    p.eq("wieder frisch: Farben und Hinweise zurück („lüften“ steht nur im Band), Zeile weg", await start(), { zeilen: ["zr heizt fe-ok|", "zr fe-ok|Fenster offen?", "zr feucht fe-ba|"], fuss: null });

    const spalte = () => s.js(() => { const r = document.querySelector(".rechts"); return { weit: r.classList.contains("weit"), eng: r.classList.contains("eng"), ueber: r.scrollHeight > r.clientHeight + 1, quer: r.scrollWidth > r.clientWidth + 1, px: Math.round(parseFloat(getComputedStyle(r.querySelector(".zr-i")).fontSize)) }; });
    for (const [b, ho] of [[1180, 820], [1280, 800]]) {
      await s.groesse(b, ho); await s.ruhe();
      const x = await spalte();
      p.eq(`Wand ${b}×${ho}, drei Räume: große Schrift, nichts läuft über`, [x.weit, x.eng, x.ueber, x.quer, x.px > 20], [true, false, false, false, true]);
    }
    h.raeume = Array.from({ length: 6 }, (_, i) => raum(i + 1, "Raum mit langem Namen " + i, { feuchte: 72, feuchtSeit: U - 25 * MIN }));
    await s.groesse(1024, 620); await warten(s, 7);
    await s.js(() => { const e = document.createElement("div"); e.style.height = "160px"; e.style.flex = "none"; document.querySelector(".rechts").append(e); rechtsEng(); });   // Platz knapp machen
    const x = await spalte();
    p.eq("viele Räume, niedriger Schirm: normale Schrift, kein Querrollen", [x.weit, x.quer, x.px < 21], [false, false, true]);
    p.eq("alte Werte: keine Fehler in der Seite", s.fehler, []);
    await s.zu();
  }

  // ---------- Handy: das Licht steht über der Heizung, an der Wand daneben
  {
    const h = heizung([raum(1, "Wohnzimmer")]), l = licht([bereich(1, "Wohnzimmer", { an: true })]);
    const s = await auf(p, h, l, { speicher: beide });
    await da(s, 1, 1);
    const lage = () => s.js(() => { const o = q => Math.round(document.querySelector(q).getBoundingClientRect().top); return [o("#licht-list"), o("#heat-rooms"), o(".s-steuern>h2")]; });
    await s.groesse(390, 844);
    const [li, he, ue] = await lage();
    p.eq("Handy: Überschrift, Licht, Heizung", ue < li && li < he, true);
    await s.groesse(1180, 820);
    await s.zu();
  }

  // ---------- tado nicht verbunden: Hinweis mit Grund, Anmeldung über den Link des Dienstes, Verbindung wird erkannt
  {
    const h = heizung([raum(1, "Wohnzimmer")]), l = licht([]);
    h.verbunden = false; h.grund = { at: U - 26 * 3600e3, why: "Token <b>ungültig</b>" };
    const s = await auf(p, h, l, { speicher: beide });
    await s.warte(() => !!document.querySelector("#heat-connect"), { was: "Knopf „tado verbinden“" });
    p.eq("tado nicht verbunden: Hinweis mit Zeitpunkt und Grund (wörtlich), keine Räume", [await meldung(s, "#heat-msg"), await s.js(() => document.querySelectorAll("#heat-msg b, #heat-rooms .room").length)], ["tado ist nicht verbunden (Verbindung getrennt am 12.01., 08:30, tado meldet: Token <b>ungültig</b>). tado verbinden", 0]);
    await tippe(s, "#heat-connect");
    await s.warte(() => !!document.querySelector("#heat-msg a"), { was: "Link zur Anmeldung" });
    p.eq("„tado verbinden“: POST /login/start mit Passwort", gesendet(s, H, "/login/start").map(a => [a.methode, a.text, a.kopf["x-castle-pass"]]), [["POST", "{}", HP]]);
    p.eq("Anmeldung: Link des Dienstes, öffnet in neuem Fenster ohne Rückbezug", await s.js(() => { const a = document.querySelector("#heat-msg a"); return [a.getAttribute("href"), a.target, a.rel, document.querySelector("#heat-msg").textContent.replace(/\s+/g, " ")]; }),
      [h.link, "_blank", "noopener noreferrer", "1. Diesen Link öffnen und bei tado bestätigen (5 Minuten gültig).2. Danach hierher zurück, die Verbindung wird automatisch erkannt."]);
    await s.zeit(5100); await s.zeit(5000);
    p.eq("alle 5 s fragt die Seite nach (POST /login/poll)", [gesendet(s, H, "/login/poll").map(a => a.methode + a.text), h.anmeldung.abfragen], [["POST{}", "POST{}"], 2]);
    await warten(s, 2);
    p.eq("während der Anmeldung bleibt der Link stehen (auch wenn /status weiter „nicht verbunden“ meldet)", await s.js(() => !!document.querySelector("#heat-msg a")), true);
    h.bestaetigt = true;
    await s.zeit(5100);
    await da(s, 1, 0);
    p.eq("bestätigt: Hinweis weg, Räume da", [await meldung(s, "#heat-msg"), (await kachel(s, 1)).ist], ["", "21,3°"]);
    const n = gesendet(s, H, "/login/poll").length;
    await s.zeit(11000);
    p.eq("nach der Verbindung fragt die Seite nicht weiter nach", gesendet(s, H, "/login/poll").length, n);

    // Anmeldung läuft ab bzw. der Dienst liefert keinen brauchbaren Link
    h.verbunden = false; h.bestaetigt = false; h.grund = null; h.link = "javascript:alert(1)";
    await warten(s, 3);
    p.eq("ohne bekannten Grund: schlichter Hinweis", await meldung(s, "#heat-msg"), "tado ist nicht verbunden. tado verbinden");
    await tippe(s, "#heat-connect");
    await s.warte(() => !!document.querySelector("#heat-msg a"), { was: "Link zur Anmeldung" });
    p.eq("Link ohne http(s) wird nicht übernommen", await s.js(() => document.querySelector("#heat-msg a").getAttribute("href")), "#");
    h.anmeldung = null;                                                // beim Dienst abgelaufen
    await s.zeit(5100);
    p.eq("Anmeldung abgelaufen: Hinweis und „Erneut verbinden“", [await meldung(s, "#heat-msg"), await s.js(() => document.querySelector("#heat-connect")?.textContent)], ["Zeit abgelaufen. Erneut verbinden", "Erneut verbinden"]);
    const m = gesendet(s, H, "/login/poll").length;
    await s.zeit(11000);
    p.eq("nach dem Ablauf keine weiteren Nachfragen", gesendet(s, H, "/login/poll").length, m);
    await s.zu();
  }

  // ---------- Absenkung („beide außer Haus“): laufend mit „Wir sind da“, sonst die nächste; im Besuchsmodus neutral
  {
    const h = heizung([raum(1, "Wohnzimmer", { ab: true, soll: 18, manuell: true })]), l = licht([]);
    h.absenkung = { von: U - 30 * MIN, bis: U + 150 * MIN }; h.naechste = { von: U + 22.5 * 3600e3, bis: U + 28.5 * 3600e3 };
    const s = await auf(p, h, l, { speicher: beide });
    await s.warte(() => !!document.querySelector("#ab-da"), { was: "Band der Absenkung" });
    const band = () => s.js(() => { const e = document.querySelector("#ab-band"); return e.hidden ? null : [...e.querySelectorAll("b,small")].map(x => x.textContent.replace(/[ ⁠]/g, m => m === " " ? " " : "")).join(" | "); });
    p.eq("laufende Absenkung: Band mit Ende und nächster Absenkung", await band(), "Abgesenkt auf 18° bis 13:00 | ihr seid beide außer Haus · danach die vorige Einstellung · nächste Do 14.01. 09:00");
    p.eq("abgesenkter Raum: Marke mit Erklärung", await s.js(() => { const b = document.querySelector("#heat-rooms .badge.ab"); return [b.textContent, b.title]; }), ["Absenkung 18°", "Ihr seid beide außer Haus: 18 °C, danach die vorige Einstellung"]);
    h.raeume[0] = raum(1, "Wohnzimmer");
    await tippe(s, "#ab-da");
    await s.warte(() => document.querySelector("#ab-band b")?.textContent.startsWith("Nächste"), { was: "Absenkung beendet" });
    p.eq("„Wir sind da“: POST /plan/ende an den Heizungsdienst", gesendet(s, H, "/plan/ende").map(a => [a.methode, a.text, a.kopf["x-castle-pass"]]), [["POST", "{}", HP]]);
    p.eq("danach: Hinweis, nur noch die nächste Absenkung, Raum wieder wie vorher", [await s.text("#toast-t"), await band(), (await kachel(s, 1)).marke, (await kachel(s, 1)).soll],
      ["Absenkung beendet – die Heizung stellt die vorige Einstellung wieder her", "Nächste Absenkung Do 14.01. 09:00–15:00 | alle Räume 18°, solange ihr beide außer Haus seid", null, "21,0°"]);
    h.naechste = { von: U + 90 * MIN, bis: U + 300 * MIN };
    await warten(s, 2);
    p.eq("nächste Absenkung heute: „heute“ statt Datum", await band(), "Nächste Absenkung heute 12:00–15:30 | alle Räume 18°, solange ihr beide außer Haus seid");
    h.naechste = null;
    await warten(s, 2);
    p.eq("keine Absenkung geplant: kein Band", await band(), null);

    // „Wir sind da“ scheitert: Meldung, das Band bleibt
    h.absenkung = { von: U - 30 * MIN, bis: U + 150 * MIN };
    await warten(s, 2);
    h.aus = true;
    await tippe(s, "#ab-da");
    await s.warte(() => !document.querySelector("#toast").hidden && /Nicht beendet/.test(document.querySelector("#toast-t").textContent), { was: "Meldung „Nicht beendet“" });
    p.eq("„Wir sind da“ ohne Verbindung: Meldung, Band bleibt", [await s.text("#toast-t"), (await band()).split(" | ")[0]], ["Nicht beendet: keine Verbindung", "Abgesenkt auf 18° bis 13:00"]);
    await s.zu();
  }
  {
    // Besuchsmodus (auf dem Gerät gemerkt): Heizung und Licht bleiben bedienbar, die Texte verraten nicht, dass niemand zu Hause ist
    const h = heizung([raum(1, "Wohnzimmer", { ab: true, soll: 18, manuell: true })]), l = licht([bereich(1, "Wohnzimmer", { an: true })]);
    h.absenkung = { von: U - 30 * MIN, bis: U + 150 * MIN };
    const s = await auf(p, h, l, { speicher: { ...beide, besuch: true } });
    await da(s, 1, 1);
    p.eq("Besuchsmodus: Band der Absenkung ohne „außer Haus“", await s.js(() => [...document.querySelectorAll("#ab-band b, #ab-band small")].map(x => x.textContent).join(" | ")), "Abgesenkt auf 18° bis 13:00 | danach die vorige Einstellung");
    p.eq("Besuchsmodus: Marke des Raums neutral", await s.js(() => document.querySelector("#heat-rooms .badge.ab").title), "Absenkung: 18 °C, danach die vorige Einstellung");
    p.eq("Besuchsmodus: auf „Steuern“ steht nirgends „außer Haus“", await s.js(() => /außer Haus|ihr seid beide|ihr beide/.test(document.querySelector('[data-seite="steuern"]').innerText)), false);
    h.absenkung = null; h.naechste = { von: U + 90 * MIN, bis: U + 300 * MIN };
    await warten(s, 2);
    p.eq("Besuchsmodus: nächste Absenkung ohne „außer Haus“", await s.js(() => [...document.querySelectorAll("#ab-band b, #ab-band small")].map(x => x.textContent.replace(/[ ⁠]/g, m => m === " " ? " " : "")).join(" | ")), "Nächste Absenkung heute 12:00–15:30 | alle Räume 18°");
    await tippe(s, knopf(1, "off"));
    await sicherTippen(s, `#licht-list .lamp[data-id="${kennung(1)}"] .lamp-btn`, () => gesendet(s, L, "/set").length > 0);
    p.eq("Besuchsmodus: Heizung und Licht lassen sich bedienen", [koerper(gesendet(s, H, "/off")), koerper(gesendet(s, L, "/set"))], [['{"zone":1}'], [`{"id":"${kennung(1)}","an":false}`]]);
    await s.zu();
  }

  // ---------- Licht anzeigen und schalten: Reihenfolge, ausgeblendete Bereiche, an/aus, Helligkeit, Szenen, alles aus
  {
    const lang = "Lichterkette am Bücherregal im Durchgang zum Wintergarten";
    const h = heizung([raum(1, "Wohnzimmer")]);
    const l = licht([
      bereich(1, "Arbeitszimmer", { an: true, hell: 80 }), bereich(2, "Badezimmer", { an: true }), bereich(3, "Balkon"), bereich(4, "Flur", { an: true }),
      bereich(5, "Küche", { hell: 35, szenen: [{ id: szId(1), name: "Kochen" }, { id: szId(2), name: XSS }] }), bereich(6, "Schlafzimmer"), bereich(7, " Wohnzimmer ", { an: true, hell: 40.4 }),
      bereich(8, XSS, { hell: null, an: true }), bereich(9, "Wohnung", { typ: "zone", an: true }), bereich(10, "Leseecke", { typ: "zone", hell: null }), bereich(11, lang, { szenen: [{ id: szId(3), name: "Abend" }] }),
    ]);
    const s = await auf(p, h, l, { speicher: beide });
    await da(s, 1, 7);
    p.eq("Licht: Reihenfolge Küche, Wohnzimmer, Arbeitszimmer, Schlafzimmer, dann die übrigen; Bad, Balkon, Flur und „Wohnung“ fehlen",
      await s.js(() => [...document.querySelectorAll("#licht-list .lamp .nm")].map(e => e.textContent.replace(/\s+/g, " ").trim())), ["Küche", "Wohnzimmer", "Arbeitszimmer", "Schlafzimmer", XSS, "Leseecke · Zone", lang]);
    p.eq("Kopf des Lichts: live mit Uhrzeit, „Alles aus“ da", [await s.text("#licht-stamp"), await s.sichtbar("#licht-aus")], ["live · " + uhrzeit(Date.parse(l.gesendet.stand)), true]);
    p.eq("Bereich an: Helligkeit in Prozent, Regler, Knopf zum Ausschalten", await lampe(s, 1), { name: "Arbeitszimmer", an: true, text: "80 %", regler: "80", szenen: null, knopf: "Arbeitszimmer ausschalten" });
    p.eq("Bereich aus mit Szenen: „aus“, Auswahl der Szenen (Namen wörtlich)", await lampe(s, 5), { name: "Küche", an: false, text: "aus", regler: "35", szenen: "Szene …|Kochen|" + XSS, knopf: "Küche einschalten" });
    p.eq("Bereich ohne Helligkeit: „an“ bzw. „aus“ ohne Regler", [await lampe(s, 8), (await lampe(s, 10)).text], [{ name: XSS, an: true, text: "an", regler: null, szenen: null, knopf: XSS + " ausschalten" }, "aus"]);
    p.eq("aus den Lichtdaten entsteht kein Bild und läuft nichts", [await s.js(() => document.querySelectorAll("#licht img").length), await s.js(() => window.__xss ?? null)], [0, null]);
    p.eq("Leiste: Zahl der Bereiche mit Licht (ohne die ausgeblendeten)", await s.js(() => { const e = document.querySelector("#nav-licht"); return [e.hidden, e.textContent, e.title, e.parentElement.getAttribute("aria-label")]; }),
      [false, "3", `Licht an: Arbeitszimmer,  Wohnzimmer , ${XSS}`, "Steuern – Licht in 3 Bereichen an"]);
    for (const [b, ho] of [[1180, 820], [1024, 768], [820, 1180], [390, 844]]) {
      await s.groesse(b, ho);
      p.eq(`Licht bei ${b}×${ho}: nichts ragt hinaus, kein Querrollen`, await bild(s), { quer: false, raus: [] });
    }
    await s.groesse(1180, 820);

    // an/aus: Anzeige sofort, ein POST /set
    const setzen = () => koerper(gesendet(s, L, "/set"));
    let los = l.anhalten("/set");
    await tipp(s, `#licht-list .lamp[data-id="${kennung(5)}"] .lamp-btn`);
    await bis(() => setzen().length === 1, "/set gesendet");
    p.eq("Licht einschalten: sofort gesendet und schon als „an“ gezeigt", [setzen(), (await lampe(s, 5)).an, (await lampe(s, 5)).text], [[`{"id":"${kennung(5)}","an":true}`], true, "35 %"]);
    los(); await s.ruhe();
    const erster = gesendet(s, L, "/set")[0];
    p.eq("/set des Lichts: POST mit JSON, Licht-Passwort und Gerätekennung", [erster.methode, erster.kopf["content-type"], erster.kopf["x-castle-pass"], /^[0-9a-f]{32}$/.test(erster.kopf["x-castle-geraet"])], ["POST", "application/json", LP, true]);
    await tippe(s, `#licht-list .lamp[data-id="${kennung(1)}"] .lamp-btn`);
    p.eq("Licht ausschalten: /set mit an:false, Anzeige „aus“, Zähler der Leiste folgt", [setzen()[1], (await lampe(s, 1)).an, (await lampe(s, 1)).text, await s.text("#nav-licht")], [`{"id":"${kennung(1)}","an":false}`, false, "aus", "3"]);

    // Helligkeit ziehen: die Zahl läuft mit, gesendet wird erst beim Loslassen – einmal
    const regler = `#licht-list .lamp[data-id="${kennung(7)}"] input[type=range]`;
    const r = await s.js(w => { const e = document.querySelector(w); e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2, w: b.width }; }, regler);
    const punkt = f => ({ x: Math.round(r.x + r.w * f), y: Math.round(r.y) });
    await s.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [punkt(0.4)] });
    for (const f of [0.5, 0.6, 0.7, 0.8]) await s.cdp("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [punkt(f)] });
    await s.warte(w => +document.querySelector(w).value >= 75, { was: "Regler gezogen" }, regler);
    const wert = +(await s.js(w => document.querySelector(w).value, regler));
    p.eq("Regler ziehen: Prozentzahl läuft mit, noch nichts gesendet", [(await lampe(s, 7)).text, setzen().length, wert >= 75 && wert <= 90], [wert + " %", 2, true]);
    l.bereiche[5].an = true;                                           // inzwischen anderswo geschaltet
    await s.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await bis(() => setzen().length > 2, "/set nach dem Loslassen"); await s.ruhe();
    p.eq("Loslassen: genau ein /set mit der Helligkeit", setzen().slice(2), [`{"id":"${kennung(7)}","hell":${wert}}`]);
    p.eq("danach der Stand des Dienstes: Helligkeit übernommen, inzwischen Geändertes nachgezogen", [(await lampe(s, 7)).text, (await lampe(s, 7)).regler, (await lampe(s, 6)).an], [wert + " %", String(wert), true]);

    // Szene wählen (Auswahlfeld: in der Prüfung ohne Bedienoberfläche des Systems – Wert setzen und „change“ melden)
    await s.js((id, sz) => { const e = document.querySelector(`#licht-list .lamp[data-id="${id}"] select`); e.value = sz; e.dispatchEvent(new Event("change", { bubbles: true })); }, kennung(11), szId(3));
    await bis(() => gesendet(s, L, "/szene").length > 0, "/szene gesendet"); await s.ruhe();
    p.eq("Szene gewählt: POST /szene mit der Kennung der Szene, Bereich danach an", [gesendet(s, L, "/szene").map(a => [a.methode, a.text, a.kopf["x-castle-pass"]]), (await lampe(s, 11)).an, (await lampe(s, 11)).text], [[["POST", `{"id":"${szId(3)}"}`, LP]], true, "30 %"]);
    await s.js(id => { const e = document.querySelector(`#licht-list .lamp[data-id="${id}"] select`); e.value = ""; e.dispatchEvent(new Event("change", { bubbles: true })); }, kennung(11));
    await s.ruhe();
    p.eq("„Szene …“ (keine Auswahl) sendet nichts", gesendet(s, L, "/szene").length, 1);

    await sicherTippen(s, "#licht-aus", () => gesendet(s, L, "/allesaus").length > 0);
    await s.warte(() => document.querySelectorAll("#licht-list .lamp.on").length === 0, { was: "alles aus" });
    p.eq("„Alles aus“: POST /allesaus, alle Bereiche aus, Zähler der Leiste weg", [gesendet(s, L, "/allesaus").map(a => [a.methode, a.text]), await s.js(() => document.querySelector("#nav-licht").hidden)], [[["POST", "{}"]], true]);

    // Schalten scheitert: Anzeige zurück, Meldung
    l.stoerung = [502, { error: "Hue gerade nicht erreichbar" }];
    await tippe(s, `#licht-list .lamp[data-id="${kennung(6)}"] .lamp-btn`);
    p.eq("Schalten gescheitert: Bereich bleibt aus, Meldung", [(await lampe(s, 6)).an, await meldung(s, "#licht-msg")], [false, "Hue gerade nicht erreichbar"]);
    l.stoerung = null;
    await tippe(s, `#licht-list .lamp[data-id="${kennung(6)}"] .lamp-btn`);
    p.eq("nächstes geglücktes Schalten nimmt die Meldung weg", [(await lampe(s, 6)).an, await meldung(s, "#licht-msg")], [true, ""]);
    p.eq("Licht-Passwort ging nur an den Lichtdienst", [...new Set(s.abrufe.filter(a => JSON.stringify(a.kopf).includes(LP)).map(a => new URL(a.url).origin))], [L]);
    await s.zu();
  }

  // ---------- Licht: leer, Störungen, Hue nicht verbunden (Anmeldung über den Link des Dienstes)
  {
    const h = heizung([raum(1, "Wohnzimmer")]), l = licht([]);
    const s = await auf(p, h, l, { speicher: beide });
    await da(s, 1, 0);
    await s.warte(() => !!document.querySelector("#licht-list .empty"), { was: "leere Liste" });
    p.eq("Licht ohne Bereiche: Hinweis", await s.text("#licht-list"), "Keine Räume oder Zonen in Hue gefunden.");
    l.bereiche = [bereich(1, "Wohnzimmer", { an: true })];
    await warten(s, 1);
    const stand = await s.text("#licht-stamp");
    const fall = async (name, stoerung, text) => {
      if (stoerung === "aus") l.aus = true; else l.stoerung = stoerung;
      await warten(s, 1);
      p.eq(name, [await meldung(s, "#licht-msg"), (await lampe(s, 1))?.text, await s.text("#licht-stamp")], [text, "50 %", stand]);
      l.aus = false; l.stoerung = null;
    };
    await fall("Hue nicht erreichbar (502): Meldung, Bereiche bleiben", [502, { error: "Hue gerade nicht erreichbar" }], "Hue gerade nicht erreichbar");
    await fall("Hue bremst (429 ohne Sperre): Meldung", [429, { error: "Hue: zu viele Anfragen, gleich wieder" }], "Hue: zu viele Anfragen, gleich wieder");
    await fall("Lichtdienst gesperrt (429 mit Zeitpunkt): Meldung mit Uhrzeit", [429, { error: "gesperrt", bis: U + 40 * MIN }], "Zu viele Fehlversuche, gesperrt bis 11:10.");
    await fall("Lichtdienst nicht erreichbar: „keine Verbindung“", "aus", "keine Verbindung");
    await fall("Licht: unverständliche Antwort gilt als Störung", [200, { ok: true }], "unerwartete Antwort");
    await fall("Licht: Fehlertext mit HTML steht wörtlich da", [502, { error: XSS }], XSS);
    await warten(s, 1);
    p.eq("Lichtdienst wieder da: Meldung weg", [await meldung(s, "#licht-msg"), await s.js(() => document.querySelectorAll("#licht img").length)], ["", 0]);

    l.verbunden = false;
    await warten(s, 1);
    p.eq("Hue nicht verbunden: Hinweis mit Knopf, keine Bereiche, kein „Alles aus“", [await meldung(s, "#licht-msg"), await s.js(() => document.querySelectorAll("#licht-list .lamp").length), await s.sichtbar("#licht-aus")], ["Hue ist nicht verbunden. Hue verbinden", 0, false]);
    await tippe(s, "#licht-connect");
    await s.warte(() => !!document.querySelector("#licht-msg a"), { was: "Link zu Hue" });
    p.eq("„Hue verbinden“: POST /login/start mit Licht-Passwort", gesendet(s, L, "/login/start").map(a => [a.methode, a.text, a.kopf["x-castle-pass"]]), [["POST", "{}", LP]]);
    p.eq("Hue-Anmeldung: Link des Dienstes, öffnet in neuem Fenster ohne Rückbezug", await s.js(() => { const a = document.querySelector("#licht-msg a"); return [a.getAttribute("href"), a.target, a.rel, a.textContent]; }), [l.link, "_blank", "noopener noreferrer", "Bei Philips Hue anmelden und zustimmen"]);
    const n = gesendet(s, L, "/status").length;
    await s.zeit(5100); await s.zeit(5000);
    p.eq("während der Anmeldung fragt die Seite alle 5 s den Stand ab, der Link bleibt", [gesendet(s, L, "/status").length - n, await s.js(() => !!document.querySelector("#licht-msg a"))], [2, true]);
    l.verbunden = true;
    await s.zeit(5100);
    await da(s, 1, 1);
    p.eq("Hue verbunden: Hinweis weg, Bereiche da", await meldung(s, "#licht-msg"), "");
    const m = gesendet(s, L, "/status").length;
    await s.zeit(11000);
    p.eq("danach endet das schnelle Nachfragen", gesendet(s, L, "/status").length, m);
    l.verbunden = false; l.link = "javascript:alert(1)";
    await warten(s, 1);
    await tippe(s, "#licht-connect");
    await s.warte(() => !!document.querySelector("#licht-msg a"), { was: "Link zu Hue" });
    p.eq("Hue-Link ohne http(s) wird nicht übernommen", await s.js(() => document.querySelector("#licht-msg a").getAttribute("href")), "#");
    await s.zu();
  }

  // ---------- Takt der Abrufe: auf „Steuern“ Heizung alle 2 min und Licht jede Minute, sonst Heizung alle 6 min und Licht alle 5 min
  {
    const h = heizung([raum(1, "Wohnzimmer")]), l = licht([bereich(1, "Wohnzimmer")]);
    const s = await auf(p, h, l, { speicher: beide });
    await da(s, 1, 1);
    const zahl = () => [gesendet(s, H, "/status").length, gesendet(s, L, "/status").length];
    const a = zahl();
    await warten(s, 4);
    const b = zahl();
    p.eq("auf „Steuern“ in 4 min: Heizung 2-mal, Licht 4-mal abgefragt", [b[0] - a[0], b[1] - a[1]], [2, 4]);
    p.eq("der neue Stand steht im Kopf", [await s.text("#heat-stamp"), await s.text("#licht-stamp")], ["live · " + uhrzeit(Date.parse(h.gesendet.stand)), "live · " + uhrzeit(Date.parse(l.gesendet.stand))]);
    await tippe(s, '#nav a[data-p="wetter"]');
    const c = zahl();
    for (let i = 0; i < 12; i++) await s.zeit(MIN);
    const d = zahl();
    p.eq("auf einer anderen Seite in 12 min: Heizung 2-mal (alle 6 min), Licht 2-mal (alle 5 min seit dem letzten Abruf)", [d[0] - c[0], d[1] - c[1]], [2, 2]);
    await tippe(s, '#nav a[data-p="steuern"]');
    await s.warte(() => document.documentElement.dataset.seite === "steuern", { was: "Steuern offen" }); await s.ruhe();
    const e = zahl();
    p.eq("Öffnen von „Steuern“ lädt beide sofort", [e[0] - d[0], e[1] - d[1]], [1, 1]);
    p.eq("alle Abrufe des Stands sind GET ohne Körper", [...new Set([...gesendet(s, H, "/status"), ...gesendet(s, L, "/status")].map(x => x.methode + x.text))], ["GET"]);
    await s.zu();
  }
}
