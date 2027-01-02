// Saugroboter in der Seite „Haushalt“ (Dienst sauger/; früher eigener Reiter „Robby“): Zustand, Befehle, Räume, Modus, Automatik,
// Wartung, Anmeldung, Störungen, Besuchsmodus, Hinweise ohne Passwort bzw. Dienst, Anordnung an Wand und Handy, Sprung dorthin
// (alte Adressen #robby/#sauger, Fehlerband, Karte auf der Übersicht) – alle Daten erfunden.
// Der Dienst ist nach seinem Programm nachgestellt (Wege, Kopfzeilen, Antworten); er prüft das Licht-Passwort wie der echte.
import { HERKUNFT } from "../browser.mjs";
import { datei, dienstAdresse } from "../welt.mjs";
import { speicher as datenDienst, angemeldet, zugangSchluessel, PIN } from "./dienst.mjs";
import { createHash } from "node:crypto";

const MIN = 60e3, STD = 3600e3;
const S = dienstAdresse("sauger"), L = dienstAdresse("licht");
const LP = "licht-passwort-2";                                    // erfunden
const XSS = '<img src=x onerror="window.__xss=1">';
const sp = v => JSON.stringify(v);                                // so legt die Seite Werte im Speicher des Geräts ab
const fehler = (code, text, extra) => Object.assign(new Error(text), { code, extra });
const bis = async (fn, was) => { for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 10)); } throw new Error("Frist abgelaufen: " + was); };
const kopf = { "access-control-allow-origin": HERKUNFT, "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet, X-Castle-Plan", "cache-control": "no-store" };

// Saugroboter-Dienst (sauger/index.js), nachgestellt: Passwort in X-Castle-Pass, Befehle nur per POST, Stand unter /status
function sauger(o = {}) {
  const d = { aus: false, stoerung: null, s: null, eingerichtet: true, codeOffen: false, erreichbar: true, verloren: false, gesperrtBis: null,
    zustand: { code: 8, text: "in der Station", art: "station", modus: "saugen", leistung: "normal" }, akku: 96, fehler: null, hinweise: [], lauf: null,
    letzte: null, raeume: [{ id: 16, name: "Wohnzimmer" }, { id: 17, name: "Küche" }, { id: 18, name: "Flur" }], wartung: [],
    automatik: { an: false, ab: "09:00", raeume: [], nurNachTag: true, geplant: null, ruht: null, laeuft: false }, planT: null, planNaechstes: null, konto: "a…@e….com",
    code: "123456", falsch: 0, codeFehler: null, ...o };
  const antwort = (status, json) => ({ status, kopf, json });
  const stand = now => ({ eingerichtet: true, stand: now, erreichbar: d.erreichbar, online: d.erreichbar, verloren: d.verloren, gesperrtBis: d.gesperrtBis, zustand: d.zustand, akku: d.akku, laedt: d.zustand.art === "station",
    fehler: d.fehler, hinweise: d.hinweise, lauf: d.lauf, letzte: d.letzte, raeume: d.raeume, wartung: d.wartung, automatik: d.automatik, planT: d.planT, planNaechstes: d.planNaechstes, konto: d.konto });
  const wege = (pfad, b, a, now) => {
    if (pfad === "/login/code") {
      if (typeof b.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) throw fehler(400, "E-Mail-Adresse ungültig");
      if (d.codeFehler) throw fehler(...d.codeFehler);
      d.codeOffen = true; d.falsch = 0; d.mail = b.email; return { ok: true, gueltig: 900 };
    }
    if (pfad === "/login/anmelden") {
      if (!d.codeOffen || b.email !== d.mail) throw fehler(410, "Code abgelaufen – bitte neu anfordern");
      if (b.code !== d.code) { d.falsch++; if (d.falsch >= 3) { d.codeOffen = false; throw fehler(429, "Zu viele falsche Codes – bitte neu anfordern"); } throw fehler(400, "Code falsch", { rest: 3 - d.falsch }); }
      Object.assign(d, { eingerichtet: true, codeOffen: false, verloren: false }); return { ok: true, konto: d.konto };
    }
    if (!d.eingerichtet) throw fehler(409, "Saugroboter nicht eingerichtet", { eingerichtet: false, codeOffen: d.codeOffen });
    if (pfad === "/status") return stand(now);
    if (a.methode !== "POST") throw fehler(405, "nur POST");
    switch (pfad) {
      case "/start": case "/raeume": d.zustand = { ...d.zustand, text: "saugt", art: "aktiv" }; d.lauf = { seit: now, raeume: (b.ids || []).map(i => d.raeume.find(r => r.id === i)?.name).filter(Boolean), auto: false, prozent: 0, dauer: 0, flaeche: 0 }; return { ok: true };
      case "/pause": d.zustand = { ...d.zustand, text: "pausiert", art: "pause" }; return { ok: true };
      case "/weiter": d.zustand = { ...d.zustand, text: "saugt", art: "aktiv" }; return { ok: true };
      case "/station": d.zustand = { ...d.zustand, text: "fährt zur Station", art: "rueck" }; return { ok: true };
      case "/quittieren": if (!d.fehler) throw fehler(422, "Kein Fehler zu quittieren"); d.fehler = null; return { ok: true };
      case "/wartung": { const w = d.wartung.find(x => x.teil === b.teil); if (!w) throw fehler(400, "Teil unbekannt"); Object.assign(w, { prozent: 100, faellig: false, bald: false, text: "100 %" }); return { ok: true }; }
      case "/automatik": Object.assign(d.automatik, { an: b.an === true, ab: b.ab, raeume: b.raeume, nurNachTag: b.nurNachTag !== false }); return { ok: true, automatik: d.automatik };
      case "/plan": d.planT = now; d.planNaechstes = (b.fenster || []).find(f => f.von > now) || null; return { ok: true, fenster: b.fenster };
      case "/plan/ende": return { ok: true, station: d.station === true };
      case "/besuch": return { ok: true };
      case "/abmelden": d.eingerichtet = false; return { ok: true };
      default: return undefined;
    }
  };
  d.quelle = [u => u.origin === S, async a => {
    if (d.aus) return "aus";
    if (a.methode === "OPTIONS") return { status: 204, kopf, text: "" };
    const pw = a.kopf["x-castle-pass"] || "";
    let now = 0; try { now = await d.s.jetzt(); } catch {}
    if (!pw) return antwort(401, { error: "Passwort fehlt" });
    if (pw !== LP) return antwort(401, { error: "Passwort falsch", rest: 4 });
    if (d.stoerung) return antwort(d.stoerung[0], d.stoerung[1]);
    let b = {};
    if (a.methode === "POST") { try { b = JSON.parse(a.text) || {}; } catch { b = {}; } }
    try { const r = wege(a.url.pathname, b, a, now);
      if (a.url.pathname === "/status" && d.halt) { const h = d.halt; d.halt = null; await h; }   // langsame Leitung: dieser eine Stand kommt erst später an
      return r === undefined ? antwort(404, { error: "unbekannt" }) : antwort(200, r); }
    catch (e) { if (!Number.isInteger(e.code)) throw e; return antwort(e.code, { error: e.message, ...(e.extra || {}) }); }
  }];
  return d;
}
// Lichtdienst nur so weit, wie die Seite ihn nebenbei fragt (/status, /kater)
const lichtQuelle = [u => u.origin === L, async a => {
  if (a.methode === "OPTIONS") return { status: 204, kopf, text: "" };
  if (a.kopf["x-castle-pass"] !== LP) return { status: 401, kopf, json: { error: "Passwort falsch", rest: 4 } };
  if (a.url.pathname === "/status") return { status: 200, kopf, json: { stand: new Date(0).toISOString(), bereiche: [] } };
  if (a.url.pathname === "/kater") return { status: 200, kopf, json: { futter: null, klo: null, wlan: false, notizen: [], absender: [], haushalt: [] } };
  return { status: 404, kopf, json: { error: "unbekannt" } };
}];

async function auf(p, d, o = {}) {
  const s = await p.seite({ hash: "haushalt", speicher: { lichtPass: sp(LP) }, ...o, quellen: [datei("sauger", { url: S }), datei("licht", { url: L }), d.quelle, lichtQuelle, ...(o.mehr || [])] });
  d.s = s;
  return s;
}
const gesendet = (s, pfad) => s.an(S + pfad).filter(a => a.methode !== "OPTIONS" && new URL(a.url).pathname === pfad);
const warten = async (s, min) => { for (let i = 0; i < min; i++) { await s.taste("Shift"); await s.zeit(MIN); } };
// Antippen und abwarten, bis der Browser die Berührung verarbeitet hat (zwei Bilder später): der Klick folgt der Berührung
// nicht immer sofort – ohne das läse die Prüfung gelegentlich, bevor der Abruf begonnen hat
const bilder = s => s.js(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))));
const tippe = async (s, w) => { await s.tippe(w); await bilder(s); await s.ruhe(); };
// Berührung ohne Abwarten: mehrere Änderungen dicht nacheinander (innerhalb der 0,7 s bis zum Speichern)
async function tipp(s, wahl) {
  const m = await s.js(w => { const e = document.querySelector(w); if (!e) return null; e.scrollIntoView({ block: "center", inline: "center" }); const b = e.getBoundingClientRect(); return b.width && b.height ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; }, wahl);
  if (!m) throw new Error("nicht sichtbar: " + wahl);
  await s.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [m] }); await s.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
// warten, bis die Seite den Stand neu geholt hat (jede Minute; je nach Lage des Takts kann es eine Minute länger dauern)
const frisch = async s => { const n = gesendet(s, "/status").length; for (let i = 0; i < 3 && gesendet(s, "/status").length === n; i++) await warten(s, 1); };
// was der Saugroboter in „Haushalt“ zeigt (sichtbarer Text, geschützte Leerzeichen als Leerzeichen); hh: Hinweis oben auf der Seite
const sicht = s => s.js(() => {
  const t = e => e ? e.textContent.replace(/\s+/g, " ").trim() : null, q = w => { const e = document.querySelector(w); return e && !e.hidden && e.getClientRects().length ? e : null; };
  const o = q("#sa-oben");
  return { hh: t(q("#hh-leer")), leer: t(q("#sa-leer")), einr: !!q("#sa-einr"), kasten: !!q("#sauger"), stempel: t(q("#sa-stamp")), art: o?.querySelector(".sa-oben") ? [...o.querySelector(".sa-oben").classList].filter(k => k !== "sa-oben").join(" ") : null,
    gross: t(o?.querySelector(".sa-z1 b")), klein: t(o?.querySelector(".sa-z1 small")), hinweise: o ? [...o.querySelectorAll(".sa-hw span")].map(x => x.className + ":" + t(x)) : [],
    knoepfe: o ? [...o.querySelectorAll(".sa-kn button")].map(t) : [], fehler: t(o?.querySelector(".sa-fe")), meldung: o ? [...o.querySelectorAll(".sa-ms")].map(t) : [],
    raeume: [...document.querySelectorAll('#sa-bed [data-sa="raum"]')].map(b => (b.getAttribute("aria-pressed") === "true" ? "✓" : "") + t(b)), los: (b => b ? t(b) + (b.disabled ? " (gesperrt)" : "") : null)(document.querySelector('#sa-bed button[data-sa="raeume"]')),
    konto: t(q("#sa-fuss")), band: t(q("#sa-band")) };
});
const frage = s => s.js(() => { const w = document.querySelector("#sa-frage"); return w.hidden ? null : ["#sa-frage-t", "#sa-frage-h", "#sa-frage-ja"].map(q => document.querySelector(q).textContent.replace(/\s+/g, " ")); });
const toast = s => s.js(() => { const e = document.querySelector("#toast"); return e && !e.hidden ? document.querySelector("#toast-t").textContent.replace(/\s+/g, " ") : ""; });
const wahl = (s, q, v) => s.js((q, v) => { const e = document.querySelector(q); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); }, q, v);   // Auswahlfeld: ohne Bedienoberfläche des Systems – Wert setzen und „change“ melden
// Befehl mit Rückfrage bestätigen: „Ja“ zählt erst 0,4 s nach dem Öffnen
const ja = async s => { await s.zeit(500); await tippe(s, "#sa-frage-ja"); };
const automatik = s => s.js(() => { const e = document.querySelector("#sa-au"); if (!e || e.hidden) return null; const t = x => x ? x.textContent.replace(/\s+/g, " ").trim() : null;
  return { an: e.querySelector('[data-sa="auto-an"]').getAttribute("aria-checked"), ab: e.querySelector('[data-sa="auto-ab"]')?.value ?? null, tag: e.querySelector('[data-sa="auto-tag"]')?.getAttribute("aria-checked") ?? null,
    raeume: [...e.querySelectorAll(".sa-chip")].map(b => (b.getAttribute("aria-pressed") === "true" ? "✓" : "") + t(b)).join(" "), plan: t(e.querySelector(".sa-plan")), ruht: !!e.querySelector(".sa-plan.ruht"), text: t(e.querySelector(".sa-sw span")) }; });
const bild = s => s.js(() => {
  const w = innerWidth, raus = [];
  for (const k of document.querySelectorAll('#sa-teil :is(.box,button,select,.sa-oben,.sa-fuss,.sa-plan)')) { const b = k.getBoundingClientRect(); if (b.width && (b.left < -0.5 || b.right > w + 0.5)) raus.push(k.className || k.tagName); }
  return { quer: document.documentElement.scrollWidth > w || document.body.scrollWidth > w, raus };
});
// Anordnung in „Haushalt“: in welcher Spalte die Gruppe steht, Reihenfolge der Kästen dort, ob die Spalte für sich blättert und die
// Seite als Ganzes nicht (Wand) – bzw. am Handy alles untereinander
const anordnung = s => s.js(() => {
  const g = document.querySelector("#sa-teil"), sp = g.closest(".spalte"), alle = [...document.querySelectorAll('section[data-seite="haushalt"]>.spalte')];
  const sicht = e => !e.hidden && e.getClientRects().length > 0, name = e => e.id || e.getAttribute("aria-label") || e.className;
  return { spalte: alle.indexOf(sp), kaesten: [...sp.children].filter(sicht).map(name), gruppe: [...g.children].filter(sicht).map(name),
    blaettert: getComputedStyle(sp).overflowY, seiteFest: document.scrollingElement.scrollHeight <= innerHeight + 1,
    untereinander: alle.length === 2 && alle[1].getBoundingClientRect().top >= alle[0].getBoundingClientRect().bottom - 1 };
});
// steht die Gruppe des Saugroboters oben im Bild (nach dem Sprung)? Adresse, Seite, Abstand ihrer Oberkante zum oberen Rand ihres Blätterbereichs
const sprungZiel = s => s.js(() => {
  const g = document.querySelector("#sa-teil"), sp = g.closest(".spalte"), q = g.getBoundingClientRect(), fest = getComputedStyle(sp).overflowY === "auto" && sp.scrollHeight > sp.clientHeight;
  const oben = fest ? sp.getBoundingClientRect().top : 0;
  return { hash: location.hash, seite: document.documentElement.dataset.seite, oben: q.top - oben >= -1 && q.top - oben <= 20, geblaettert: (fest ? sp.scrollTop : scrollY) > 0 };
});

// für weitere Teile (absenkung.mjs, besuch.mjs): der nachgestellte Saugroboter-Dienst
export { sauger, S, LP };

export default async function (p) {
  const U = p.UHR;                                   // Mittwoch, 13.1.2027, 10:30 Uhr
  const wartung = () => [{ teil: "main_brush_work_time", name: "Hauptbürste", prozent: 0, faellig: true, bald: false, text: "fällig", getan: "getauscht" },
    { teil: "filter_work_time", name: "Filter", prozent: 8, faellig: false, bald: true, text: "noch 12 h", getan: "getauscht" },
    { teil: "sensor_dirty_time", name: "Sensoren", prozent: 70, faellig: false, bald: false, text: "70 %", getan: "gereinigt" }];

  // ---------- ohne Licht-Passwort bzw. ohne Dienst: nur ein Hinweis (nie zwei), niemand wird gefragt
  {
    const hinweise = s => s.js(() => [...document.querySelectorAll('section[data-seite="haushalt"] .seite-leer')].filter(e => !e.hidden && e.getClientRects().length).length);
    const d = sauger();
    const s = await auf(p, d, { speicher: {} });
    await s.ruhe();
    let v = await sicht(s);
    p.eq("ohne Licht-Passwort: ein Hinweis oben für Aufgaben und Saugroboter, kein Kasten", [v.hh, v.leer, v.kasten, v.einr, await hinweise(s)],
      ["Aufgaben, Futter, Klo und der Saugroboter brauchen das Licht-Passwort – unter „Steuern“ → Licht eingeben.", null, false, false, 1]);
    p.eq("ohne Licht-Passwort: die Gruppe des Saugroboters fällt ganz weg", await s.js(() => document.querySelector("#sa-teil").getClientRects().length), 0);
    p.eq("ohne Licht-Passwort: kein Abruf an den Saugroboter-Dienst", s.an(S).length, 0);
    await s.zu();
    // ohne Lichtdienst (data/licht.json fehlt): kein Hinweis zu den Aufgaben, der Saugroboter sagt es selbst
    const s1 = await p.seite({ hash: "haushalt", quellen: [datei("sauger", { url: S }), d.quelle] });
    await s1.ruhe();
    v = await sicht(s1);
    p.eq("ohne Lichtdienst und Passwort: nur der Hinweis beim Saugroboter", [v.hh, v.leer, await hinweise(s1), s1.an(S).length], [null, "Der Saugroboter braucht das Licht-Passwort – unter „Steuern“ → Licht eingeben.", 1, 0]);
    await s1.zu();
    const s2 = await p.seite({ hash: "haushalt", speicher: { lichtPass: sp(LP) }, quellen: [datei("licht", { url: L }), lichtQuelle] });
    await s2.ruhe();
    v = await sicht(s2);
    p.eq("ohne data/sauger.json: „kein Dienst eingerichtet“ (leise, einmal), die Aufgaben ohne Hinweis", [v.hh, v.leer, await hinweise(s2), s2.an(S).length], [null, "Kein Saugroboter-Dienst eingerichtet.", 1, 0]);
    await s2.zu();
    // ohne Licht-Passwort und ohne (bzw. gerade nicht lesbare) data/sauger.json: nur der Hinweis oben – der Saugroboter sagt dann
    // nicht zusätzlich „kein Dienst“ bzw. „nicht erreichbar“; mit Passwort steht genau sein Hinweis da
    for (const [name, sa, pass, soll] of [["fehlt (404)", null, false, ["Aufgaben, Futter und Klo brauchen das Licht-Passwort – unter „Steuern“ → Licht eingeben.", null]],
      ["nicht lesbar (offline)", "aus", false, ["Aufgaben, Futter und Klo brauchen das Licht-Passwort – unter „Steuern“ → Licht eingeben.", null]],
      ["nicht lesbar (offline), mit Passwort", "aus", true, [null, "Saugroboter-Dienst gerade nicht erreichbar – neuer Versuch läuft."]]]) {
      const s3 = await p.seite({ hash: "haushalt", speicher: pass ? { lichtPass: sp(LP) } : {}, quellen: [...(sa ? [datei("sauger", sa)] : []), datei("licht", { url: L }), lichtQuelle] });
      await s3.ruhe();
      v = await sicht(s3);
      p.eq(`Lichtdienst da, data/sauger.json ${name}: genau ein Hinweis`, [v.hh, v.leer, await hinweise(s3), s3.an(S).length], [...soll, 1, 0]);
      await s3.zu();
    }
  }

  // ---------- Ruhe in der Station: Anzeige, Abruf, Räume, Wartung, Konto, Formate
  {
    const d = sauger({ letzte: { ende: U - 20 * STD - 10 * MIN, dauer: 38 * 60, flaeche: 46.2 }, hinweise: [{ text: "Mopps trocknen", art: "info" }, { text: "Wassertank leer " + XSS, art: "warn" }], wartung: wartung() });
    d.raeume.push({ id: 19, name: XSS });
    const s = await auf(p, d);
    await s.warte(() => !!document.querySelector("#sa-oben .sa-oben"), { was: "Zustand" });
    const a = gesendet(s, "/status");
    p.eq("Abruf des Stands: GET /status?besuch=0 mit Licht-Passwort und Gerätekennung in Kopfzeilen", [a.length, a[0].methode, new URL(a[0].url).search, a[0].kopf["x-castle-pass"], /^[0-9a-f]{32}$/.test(a[0].kopf["x-castle-geraet"]), a[0].text || ""], [1, "GET", "?besuch=0", LP, true, ""]);
    p.eq("das Passwort steht in keiner Adresse und geht nur an eigene Dienste", s.abrufe.filter(x => x.url.includes(LP) || (x.kopf["x-castle-pass"] && ![S, L].includes(new URL(x.url).origin))).length, 0);
    let v = await sicht(s);
    p.eq("in der Station: Zustand mit Akku, letzte Reinigung, Hinweis auf fälliges Teil", [v.art, v.gross, v.klein, v.stempel], ["wart", "in der Station · 96 %", "Hauptbürste fällig · zuletzt gestern 14:20 · 38 min · 46 m²", "Stand 10:30"]);
    p.eq("Hinweise der Station (Art als Farbe), ein Knopf „Alles saugen“", [v.hinweise, v.knoepfe], [["info:Mopps trocknen", "warn:Wassertank leer " + XSS], ["Alles saugen"]]);
    p.eq("Räume des Roboters, nichts gewählt: Start der Räume gesperrt", [v.raeume, v.los], [["Wohnzimmer", "Küche", "Flur", XSS], "Räume wählen (gesperrt)"]);
    p.eq("Namen und Hinweise werden als Text gezeigt, nicht ausgeführt", await s.js(() => [window.__xss === undefined, document.querySelectorAll("#sa-teil img").length]), [true, 0]);
    p.eq("Wartung: fällig und bald markiert, mit Rest", await s.js(() => [...document.querySelectorAll("#sa-wa .sa-wt")].map(b => [b.className, b.querySelector(".n").textContent, b.querySelector(".r").textContent, b.querySelector(".sa-bar i").style.width].join("|"))),
      ["sa-wt faellig|Hauptbürste|fällig|0%", "sa-wt bald|Filter|noch 12 h|8%", "sa-wt|Sensoren|70 %|70%"]);
    p.eq("Konto: nur die gekürzte Adresse des Dienstes, Knopf „Zugang löschen“", v.konto, "Roborock-Konto a…@e….comZugang löschen");
    p.eq("Automatik aus: nur der Schalter", await automatik(s), { an: "false", ab: null, tag: null, raeume: "", plan: null, ruht: false, text: "Saugen, wenn ihr beide außer Haus seiddieselben Zeiten wie die Heizungs-Absenkung · höchstens einmal am Tag · nie im Besuchsmodus, nicht bei Fehler oder Akku unter 30 %" });
    for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [390, 844]]) { await s.groesse(b, h); p.eq(`Format ${b}×${h}: nichts ragt aus dem Bild`, await bild(s), { quer: false, raus: [] }); }
    // Anordnung: rechte Spalte nach Katzen und Haus, Zustand – Automatik – Wartung – Konto untereinander; an der Wand blättert die
    // Spalte für sich (die Seite steht), am Handy steht alles untereinander
    const reihe = ["Katzen", "Haus", "sa-teil", "Dieses Gerät", "datenstand"], gruppe = ["sauger", "sa-au-box", "sa-wa-box", "sa-fuss-box"];
    for (const [b, h] of [[1180, 820], [1024, 768]]) {
      await s.groesse(b, h);
      p.eq(`Wand ${b}×${h}: Saugroboter rechts nach Katzen und Haus, die Spalte blättert für sich, die Seite steht`, await anordnung(s), { spalte: 1, kaesten: reihe, gruppe, blaettert: "auto", seiteFest: true, untereinander: false });
    }
    await s.groesse(390, 844);
    p.eq("Handy 390×844: alles untereinander, Saugroboter nach Katzen und Haus", await anordnung(s), { spalte: 1, kaesten: reihe, gruppe, blaettert: "visible", seiteFest: false, untereinander: true });
    await s.groesse(1180, 820);

    // Alles saugen: Rückfrage, „Nein“ sendet nichts
    await tippe(s, '#sa-oben [data-sa="start"]');
    p.eq("„Alles saugen“ fragt nach", await frage(s), ["Jetzt alles saugen?", "Der Saugroboter reinigt die ganze Wohnung.", "Starten"]);
    await tippe(s, "#sa-frage-nein");
    p.eq("„Nein“ schließt die Rückfrage, nichts gesendet", [await frage(s), s.abrufe.filter(x => x.methode === "POST" && x.url.startsWith(S)).length], [null, 0]);
    // Modus und Leistung wählen
    await wahl(s, '#sa-bed select[data-sa="modus"]', "beides"); await wahl(s, '#sa-bed select[data-sa="leistung"]', "turbo");
    p.eq("Modus gewählt: Knopf nennt ihn", (await sicht(s)).knoepfe, ["Alles saugen und wischen"]);
    await wahl(s, '#sa-bed select[data-sa="modus"]', "wischen");
    p.eq("Wischen: keine Saugleistung wählbar", await s.js(() => document.querySelector('#sa-bed select[data-sa="leistung"]').disabled), true);
    await wahl(s, '#sa-bed select[data-sa="modus"]', "beides");
    await tippe(s, '#sa-oben [data-sa="start"]');
    p.eq("Rückfrage nennt Modus und Leistung", await frage(s), ["Jetzt alles saugen und wischen?", "Der Saugroboter reinigt die ganze Wohnung (Saugen + Wischen, Turbo).", "Starten"]);
    await ja(s);
    await bis(() => gesendet(s, "/start").length > 0, "/start gesendet"); await s.ruhe();
    p.eq("Starten: POST /start mit Modus und Leistung, Passwort in der Kopfzeile", gesendet(s, "/start").map(x => [x.methode, x.text, x.kopf["x-castle-pass"], x.kopf["content-type"]]), [["POST", '{"modus":"beides","leistung":"turbo"}', LP, "application/json"]]);
    await s.warte(() => document.querySelectorAll("#sa-oben .sa-kn button").length === 2, { was: "läuft" });
    v = await sicht(s);
    p.eq("danach: Meldung, Zustand „saugt“ mit Pause und Station", [await toast(s), v.art, v.gross, v.klein, v.knoepfe, v.los], ["Saugroboter startet", "lauf", "saugt · 96 %", "Hauptbürste fällig · alle Räume · seit 10:30", ["Pause", "Station"], "Räume wählen (gesperrt)"]);
    await tippe(s, '#sa-oben [data-sa="pause"]');
    await s.warte(() => document.querySelector('#sa-oben [data-sa="weiter"]'), { was: "pausiert" });
    v = await sicht(s);
    p.eq("Pause: POST /pause, danach „Weiter“ und „Station“", [gesendet(s, "/pause").map(x => x.methode + x.text), v.gross, v.knoepfe, await toast(s)], [["POST{}"], "pausiert · 96 %", ["Weiter", "Station"], "Saugroboter pausiert"]);
    await tippe(s, '#sa-oben [data-sa="weiter"]');
    await s.warte(() => document.querySelector('#sa-oben [data-sa="pause"]'), { was: "läuft wieder" });
    p.eq("Weiter: POST /weiter", [gesendet(s, "/weiter").map(x => x.methode + x.text), await toast(s)], [["POST{}"], "Saugroboter macht weiter"]);
    // Eine Abfrage läuft noch, während der Befehl schon ankommt: Ihre Antwort (Stand von davor) zählt nicht, es wird gleich neu gefragt
    {
      let los; const n = gesendet(s, "/status").length;
      d.halt = new Promise(r => { los = r; }); await s.js(() => { saLaden(); }); await bis(() => !d.halt, "Abfrage läuft");
      await s.js(() => document.querySelector('#sa-oben [data-sa="pause"]').click()); await bis(() => gesendet(s, "/pause").length > 1, "/pause gesendet");
      await s.warte(() => saBusy === "", { was: "Befehl fertig" }); los(); await bis(() => gesendet(s, "/status").length > n + 1, "neue Abfrage"); await s.ruhe();
      p.eq("Befehl während einer Abfrage: der neue Stand gilt, nicht der alte", [(await sicht(s)).gross, (await sicht(s)).knoepfe, gesendet(s, "/status").length - n], ["pausiert · 96 %", ["Weiter", "Station"], 2]);
      await tippe(s, '#sa-oben [data-sa="weiter"]'); await s.warte(() => document.querySelector('#sa-oben [data-sa="pause"]'), { was: "läuft weiter" });
    }
    await tippe(s, '#sa-oben [data-sa="station"]');
    await s.warte(() => document.querySelectorAll("#sa-oben .sa-kn button").length === 1, { was: "Rückfahrt" });
    v = await sicht(s);
    p.eq("Station: POST /station, auf der Rückfahrt nur noch „Pause“", [gesendet(s, "/station").map(x => x.methode + x.text), v.gross, v.knoepfe, await toast(s)], [["POST{}"], "fährt zur Station · 96 %", ["Pause"], "Saugroboter fährt zur Station"]);

    // einzelne Räume
    Object.assign(d, { zustand: { code: 8, text: "in der Station", art: "station", modus: "saugen", leistung: "normal" }, lauf: null });
    await frisch(s);
    await s.warte(() => document.querySelector('#sa-oben [data-sa="start"]'), { was: "wieder in der Station" });
    await tippe(s, '#sa-bed [data-sa="raum"][data-id="17"]');
    p.eq("ein Raum gewählt", [(await sicht(s)).raeume.slice(0, 3), (await sicht(s)).los], [["Wohnzimmer", "✓Küche", "Flur"], "1 Raum saugen und wischen"]);
    await tippe(s, '#sa-bed [data-sa="raum"][data-id="16"]'); await tippe(s, '#sa-bed [data-sa="raum"][data-id="18"]'); await tippe(s, '#sa-bed [data-sa="raum"][data-id="18"]');
    p.eq("zwei Räume gewählt, einer wieder abgewählt", [(await sicht(s)).raeume.slice(0, 3), (await sicht(s)).los], [["✓Wohnzimmer", "✓Küche", "Flur"], "2 Räume saugen und wischen"]);
    await tippe(s, '#sa-bed button[data-sa="raeume"]');
    p.eq("Rückfrage nennt die Räume", await frage(s), ["2 Räume saugen und wischen?", "Küche, Wohnzimmer (Saugen + Wischen, Turbo)", "Starten"]);
    await ja(s);
    await bis(() => gesendet(s, "/raeume").length > 0, "/raeume gesendet"); await s.ruhe();
    p.eq("Starten: POST /raeume mit den Kennungen in der Reihenfolge der Wahl", gesendet(s, "/raeume").map(x => x.methode + x.text), ['POST{"ids":[17,16],"modus":"beides","leistung":"turbo"}']);
    await s.warte(() => document.querySelector('#sa-oben [data-sa="pause"]'), { was: "läuft" });
    v = await sicht(s);
    p.eq("läuft in den gewählten Räumen, Auswahl wieder leer", [v.klein.replace(/\d\d:\d\d/, "…"), v.raeume.slice(0, 3)], ["Hauptbürste fällig · Küche, Wohnzimmer · seit …", ["Wohnzimmer", "Küche", "Flur"]]);

    // Wartung zurücksetzen
    await tippe(s, '#sa-wa [data-teil="main_brush_work_time"]');
    p.eq("Wartung: Rückfrage", await frage(s), ["Hauptbürste getauscht?", "Der Zähler beginnt wieder bei 100 % – nur nach dem Tausch zurücksetzen.", "Zurücksetzen"]);
    await ja(s);
    await bis(() => gesendet(s, "/wartung").length > 0, "/wartung gesendet"); await s.ruhe();
    await s.warte(() => !document.querySelector("#sa-wa .faellig"), { was: "Zähler zurück" });
    p.eq("Zurücksetzen: POST /wartung mit dem Teil, Meldung, Zähler neu", [gesendet(s, "/wartung").map(x => x.methode + x.text), await toast(s), await s.js(() => document.querySelector("#sa-wa .sa-wt .r").textContent)], [['POST{"teil":"main_brush_work_time"}'], "Hauptbürste: zurückgesetzt", "100 %"]);

    // Befehl scheitert: Meldung, Stand bleibt
    d.stoerung = [503, { error: "Saugroboter gerade nicht erreichbar" }];
    await tippe(s, '#sa-oben [data-sa="pause"]');
    await s.warte(() => /nicht erreichbar/.test(document.querySelector("#toast-t").textContent), { was: "Fehlermeldung" });
    v = await sicht(s);
    p.eq("Befehl scheitert (503): Meldung, der letzte Stand bleibt stehen", [await toast(s), v.gross, v.meldung], ["Saugroboter: Saugroboter gerade nicht erreichbar", "saugt · 96 %", ["Saugroboter nicht erreichbar – der letzte Stand bleibt stehen"]]);
    d.stoerung = null;
    await s.zu();
  }

  // ---------- Zustände: unterwegs (Automatik), Fehler, offline, gebremst, veraltet
  {
    const d = sauger({ zustand: { code: 5, text: "saugt", art: "aktiv", modus: "saugen", leistung: "normal" }, akku: 14, lauf: { seit: U - 18 * MIN, raeume: ["Wohnzimmer", "Küche"], auto: true, prozent: 40, dauer: 18 * 60, flaeche: 21.4 } });
    const s = await auf(p, d);
    await s.warte(() => !!document.querySelector("#sa-oben .sa-oben"), { was: "Zustand" });
    let v = await sicht(s);
    p.eq("Lauf der Automatik: Räume, Beginn, Dauer und Fläche; Akku niedrig markiert", [v.art, v.gross, v.klein, v.knoepfe, v.band], ["lauf", "saugt (Automatik) · 14 %", "Wohnzimmer, Küche · seit 10:12 · 18 min · 21 m²", ["Pause", "Station"], null]);
    // Fehler am Roboter mit Code: Band, Erklärung, quittieren
    Object.assign(d, { zustand: { code: 12, text: "Fehler", art: "fehler", modus: "saugen", leistung: "normal" }, fehler: { code: 5, text: "Hauptbürste blockiert " + XSS, quelle: "roboter" }, lauf: null });
    await frisch(s);
    await s.warte(() => !!document.querySelector("#sa-oben .sa-fe"), { was: "Fehler" });
    v = await sicht(s);
    p.eq("Fehler am Roboter: groß der Fehlertext, Erklärung mit „quittieren“, Band über der Seite", [v.art, v.gross, v.klein, v.fehler, v.knoepfe, v.band],
      ["err", "Hauptbürste blockiert " + XSS, "am Roboter · 14 %", "Hauptbürste blockiert " + XSS + "Fehler am Roboter – beheben, dann quittierenFehler quittieren", [], "Saugroboter: Hauptbürste blockiert " + XSS + " Fehler am Roboter · antippen für Haushalt"]);
    p.eq("Fehlertext wird nicht ausgeführt", await s.js(() => [window.__xss === undefined, document.querySelectorAll("#sa-oben img, #sa-band img").length]), [true, 0]);
    await tippe(s, '#sa-oben [data-sa="quittieren"]');
    await s.warte(() => !document.querySelector("#sa-oben .sa-fe"), { was: "Fehler weg" });
    p.eq("Quittieren: POST /quittieren, Fehler und Band weg", [gesendet(s, "/quittieren").map(x => x.methode + x.text), await toast(s), (await sicht(s)).band], [["POST{}"], "Fehler quittiert", null]);
    // Fehler an der Station ohne Code: nichts zu quittieren
    d.fehler = { code: 0, text: "Schmutzwassertank voll", quelle: "station" };
    await frisch(s);
    await s.warte(() => !!document.querySelector("#sa-oben .sa-fe"), { was: "Fehler der Station" });
    v = await sicht(s);
    p.eq("Fehler an der Station ohne Code: kein Knopf zum Quittieren", [v.klein, v.fehler], ["an der Station · 14 %", "Schmutzwassertank vollFehler an der Station – am Gerät beheben"]);
    // nicht erreichbar / offline / gebremst
    Object.assign(d, { fehler: null, erreichbar: false, zustand: { code: 8, text: "in der Station", art: "station", modus: "saugen", leistung: "normal" } });
    await frisch(s);
    await s.warte(() => !!document.querySelector("#sa-oben .sa-oben.aus"), { was: "nicht erreichbar" });
    v = await sicht(s);
    p.eq("Roboter nicht erreichbar: grau, letzter Stand, keine Knöpfe", [v.gross, v.klein.replace(/\d\d:\d\d$/, "…"), v.knoepfe, v.stempel, v.los], ["nicht erreichbar", "Stand heute …", [], "nicht erreichbar", "Räume wählen (gesperrt)"]);
    Object.assign(d, { zustand: { ...d.zustand, art: "aus", text: "aus" }, gesperrtBis: U + 40 * MIN });
    await frisch(s);
    await s.warte(() => /offline/.test(document.querySelector("#sa-oben b").textContent), { was: "offline" });
    v = await sicht(s);
    p.eq("ausgeschaltet und von Roborock gebremst: „offline“ mit dem nächsten Versuch", [v.gross, v.klein], ["offline", "Roborock bremst – neuer Versuch ab 11:10"]);
    // Dienst antwortet falsch bzw. gar nicht
    Object.assign(d, { erreichbar: true, gesperrtBis: null, zustand: { code: 8, text: "in der Station", art: "station", modus: "saugen", leistung: "normal" } });
    await frisch(s);
    await s.warte(() => document.querySelector('#sa-oben [data-sa="start"]'), { was: "wieder da" });
    d.stoerung = [401, { error: "Passwort falsch", rest: 4 }];
    await frisch(s);
    p.eq("401 vom Dienst: Hinweis auf das Licht-Passwort", (await sicht(s)).meldung, ["Licht-Passwort falsch – bitte unter „Licht“ neu eingeben – der letzte Stand bleibt stehen"]);
    d.stoerung = [429, { error: "gesperrt", bis: U + 20 * MIN }];
    await frisch(s);
    p.eq("429 vom Dienst: gesperrt bis", (await sicht(s)).meldung, ["Zu viele Fehlversuche – gesperrt bis 10:50 – der letzte Stand bleibt stehen"]);
    d.stoerung = [200, { eingerichtet: true, zustand: null }];
    await frisch(s);
    p.eq("unbrauchbare Antwort: gilt als Störung", (await sicht(s)).meldung.length, 1);
    d.stoerung = [502, { error: "Saugroboter nicht erreichbar" }];
    await frisch(s);
    v = await sicht(s);
    p.eq("502 vom Dienst: Meldung, Start noch möglich solange der Stand frisch ist", [v.meldung, v.knoepfe], [["Saugroboter nicht erreichbar – der letzte Stand bleibt stehen"], ["Alles saugen"]]);
    await warten(s, 15);
    v = await sicht(s);
    p.eq("Stand älter als 15 min: grau „nicht erreichbar“, kein Start mehr", [v.art, v.gross, v.knoepfe, v.stempel], ["aus", "nicht erreichbar", [], "nicht erreichbar"]);
    d.stoerung = null;
    await frisch(s);
    p.eq("Dienst wieder da: Stand und Knopf zurück", [(await sicht(s)).gross, (await sicht(s)).knoepfe, (await sicht(s)).meldung], ["in der Station · 14 %", ["Alles saugen"], []]);
    const n = gesendet(s, "/status").length;
    await warten(s, 3);
    p.eq("in Ruhe fragt die Seite jede Minute nach dem Stand", gesendet(s, "/status").length - n, 3);
    await s.zu();
  }

  // ---------- Automatik: Einstellungen (0,7 s nach der letzten Änderung gespeichert), geplanter Start, Gründe fürs Warten
  {
    const d = sauger();
    const s = await auf(p, d);
    await s.warte(() => !!document.querySelector('#sa-au [data-sa="auto-an"]'), { was: "Automatik" });
    await tippe(s, '#sa-au [data-sa="auto-an"]');
    p.eq("Automatik an: Einstellungen erscheinen sofort, noch nichts gesendet", [await automatik(s), gesendet(s, "/automatik").length],
      [{ an: "true", ab: "09:00", tag: "true", raeume: "✓alle Räume Wohnzimmer Küche Flur", plan: "Kein Start geplant · die Zeitfenster kommen von der Wand, sobald Dienste, Termine, Homeoffice und Heizung geladen sind", ruht: true, text: "Saugen, wenn ihr beide außer Haus seiddieselben Zeiten wie die Heizungs-Absenkung · höchstens einmal am Tag · nie im Besuchsmodus, nicht bei Fehler oder Akku unter 30 %" }, 0]);
    await wahl(s, '#sa-au select[data-sa="auto-ab"]', "11:30");
    await tipp(s, '#sa-au [data-sa="auto-raum"][data-id="17"]');
    await tipp(s, '#sa-au [data-sa="auto-tag"]');
    await s.warte(() => document.querySelector('#sa-au [data-sa="auto-tag"]').getAttribute("aria-checked") === "false", { was: "Schalter umgelegt" });
    await s.zeit(800);
    await bis(() => gesendet(s, "/automatik").length > 0, "/automatik gesendet"); await s.ruhe();
    p.eq("mehrere Änderungen kurz nacheinander: ein POST /automatik mit allem", gesendet(s, "/automatik").map(x => x.methode + x.text), ['POST{"an":true,"ab":"11:30","raeume":[17],"nurNachTag":false}']);
    p.eq("Anzeige nach dem Speichern wie eingestellt", [(await automatik(s)).ab, (await automatik(s)).tag, (await automatik(s)).raeume], ["11:30", "false", "alle Räume Wohnzimmer ✓Küche Flur"]);
    await tippe(s, '#sa-au [data-sa="auto-alle"]');
    await s.zeit(800);
    await bis(() => gesendet(s, "/automatik").length > 1, "zweites /automatik"); await s.ruhe();
    p.eq("„alle Räume“ leert die Auswahl", gesendet(s, "/automatik")[1].text, '{"an":true,"ab":"11:30","raeume":[],"nurNachTag":false}');
    // was der Dienst zum nächsten Start meldet
    Object.assign(d.automatik, { geplant: { von: U + 90 * MIN, bis: U + 300 * MIN } }); d.planT = U;
    await frisch(s);
    p.eq("geplanter Start mit Zeitfenster", [(await automatik(s)).plan, (await automatik(s)).ruht], ["Nächster Start heute 12:00 · Zeitfenster bis 15:30", false]);
    d.automatik.ruht = "Akku unter 30 %";
    await frisch(s);
    p.eq("Start wartet: Grund des Dienstes", [(await automatik(s)).plan, (await automatik(s)).ruht], ["Start heute 12:00 wartet · Akku unter 30 % – neuer Versuch alle 15 min", true]);
    Object.assign(d.automatik, { ruht: null, laeuft: true });
    await frisch(s);
    p.eq("Automatik läuft gerade", (await automatik(s)).plan, "Läuft gerade · „Wir sind da“ oder das Ende des Zeitfensters schickt ihn zur Station");
    Object.assign(d.automatik, { laeuft: false, geplant: null });
    await frisch(s);
    p.eq("Plan bekannt, aber kein Fenster passt", (await automatik(s)).plan, "Kein Start geplant · in den nächsten Tagen kein passendes Zeitfenster (ab 11:30, spätestens 20 Uhr, danach mindestens 1 h)");
    // ohne Nachweis aus der Dienst-PIN nennt der Dienst keine Uhrzeit – die Seite sagt nur, dass ein Start geplant ist; sie schickt
    // ohne PIN auch keinen Nachweis mit
    Object.assign(d.automatik, { geplant: { verdeckt: true } });
    await frisch(s);
    p.eq("Start geplant, Uhrzeit verdeckt", [(await automatik(s)).plan, (await automatik(s)).ruht], ["Start geplant · die Uhrzeit steht nur auf Geräten mit Dienst-PIN", false]);
    d.automatik.ruht = "Akku unter 30 %";
    await frisch(s);
    p.eq("verdeckter Start wartet", [(await automatik(s)).plan, (await automatik(s)).ruht], ["Start wartet · Akku unter 30 % – neuer Versuch alle 15 min", true]);
    p.eq("ohne PIN kein Nachweis beim Abruf", gesendet(s, "/status").filter(a => "x-castle-plan" in a.kopf).length, 0);
    Object.assign(d.automatik, { ruht: null, geplant: null });
    await frisch(s);
    // ausschalten: speichern und den Plan beim Dienst leeren
    await tippe(s, '#sa-au [data-sa="auto-an"]');
    await s.zeit(800);
    await bis(() => gesendet(s, "/automatik").length > 2 && gesendet(s, "/plan").length > 0, "Automatik aus gesendet"); await s.ruhe();
    p.eq("Automatik aus: gespeichert, Zeitfenster beim Dienst geleert", [gesendet(s, "/automatik")[2].text, gesendet(s, "/plan").map(x => x.methode + x.text), (await automatik(s)).an], ['{"an":false,"ab":"11:30","raeume":[],"nurNachTag":false}', ['POST{"v":1,"fenster":[]}'], "false"]);
    // Speichern scheitert
    d.stoerung = [503, { error: "Saugroboter gerade nicht erreichbar" }];
    await tippe(s, '#sa-au [data-sa="auto-an"]');
    await s.zeit(800);
    await s.warte(() => /nicht gespeichert/.test(document.querySelector("#toast-t").textContent), { was: "Meldung" });
    p.eq("Speichern scheitert: Meldung", await toast(s), "Automatik nicht gespeichert: Saugroboter gerade nicht erreichbar");
    await s.zu();
  }

  // ---------- nicht eingerichtet: Anmeldung mit E-Mail und Code; abgelaufene Anmeldung; Zugang löschen
  {
    const d = sauger({ eingerichtet: false });
    const s = await auf(p, d);
    await s.warte(() => !document.querySelector("#sa-einr").hidden, { was: "Knopf zum Einrichten" });
    p.eq("nicht eingerichtet: nur der Knopf zum Einrichten", [(await sicht(s)).einr, (await sicht(s)).kasten], [true, false]);
    await tippe(s, "#sa-einr");
    await s.schreibe("#sa-mail", "keine adresse");
    await tippe(s, "#sa-ein-los");
    p.eq("ungültige E-Mail: Hinweis, nichts gesendet", [await s.text("#sa-ein-err"), s.abrufe.filter(x => x.methode === "POST" && x.url.startsWith(S)).length], ["Bitte die E-Mail-Adresse des Roborock-Kontos eingeben", 0]);
    d.codeFehler = [429, "Zu viele Versuche – bitte später erneut"];
    await s.schreibe("#sa-mail", " alex@example.com ");
    await tippe(s, "#sa-ein-los");
    await s.warte(() => /Zu viele/.test(document.querySelector("#sa-ein-err").textContent), { was: "Meldung" });
    p.eq("Code anfordern: POST /login/code mit der Adresse; 429 wird gemeldet, Schritt 1 bleibt", [gesendet(s, "/login/code").map(x => x.methode + x.text), await s.text("#sa-ein-err"), await s.sichtbar("#sa-code")], [['POST{"email":"alex@example.com"}'], "Zu viele Versuche – bitte später erneut", false]);
    d.codeFehler = null;
    await tippe(s, "#sa-ein-los");
    await s.warte(() => !document.querySelector("#sa-ein-2").hidden, { was: "Schritt 2" });
    p.eq("Code unterwegs: Schritt 2 mit Erklärung", [await s.text("#sa-ein-h"), await s.sichtbar("#sa-mail")], ["Roborock hat einen Code an die E-Mail-Adresse geschickt (15 Minuten gültig). Code hier eingeben.", false]);
    await s.schreibe("#sa-code", "12");
    await tippe(s, "#sa-ein-ok");
    p.eq("Code mit falscher Länge: Hinweis, nichts gesendet", [await s.text("#sa-ein-err"), gesendet(s, "/login/anmelden").length], ["Der Code aus der Mail hat 4 bis 8 Ziffern", 0]);
    const falsch = async was => { await s.schreibe("#sa-code", "000000"); await tippe(s, "#sa-ein-ok"); await s.warte(w => document.querySelector("#sa-ein-err").textContent.includes(w), { was }, was); return s.text("#sa-ein-err"); };
    p.eq("falscher Code: Rest der Versuche", [await falsch("noch 2"), await falsch("noch 1")], ["Code falsch – noch 2 Versuche", "Code falsch – noch 1 Versuch"]);
    p.eq("dritter falscher Code: neu anfordern, zurück zu Schritt 1", [await falsch("neu anfordern"), await s.sichtbar("#sa-mail"), await s.sichtbar("#sa-code")], ["Zu viele falsche Codes – bitte neu anfordern", true, false]);
    await s.schreibe("#sa-mail", "alex@example.com");
    await tippe(s, "#sa-ein-los");
    await s.warte(() => !document.querySelector("#sa-ein-2").hidden, { was: "Schritt 2" });
    await s.schreibe("#sa-code", "123 456");
    await tippe(s, "#sa-ein-ok");
    await s.warte(() => !!document.querySelector("#sa-oben .sa-oben"), { was: "verbunden" });
    p.eq("richtiger Code (Leerzeichen entfernt): POST /login/anmelden mit Adresse und Code", gesendet(s, "/login/anmelden").at(-1).text, '{"email":"alex@example.com","code":"123456"}');
    p.eq("verbunden: Meldung, Zustand da, Formular zu und leer", [await toast(s), (await sicht(s)).gross, await s.sichtbar("#sa-ein"), await s.js(() => document.querySelector("#sa-mail").value + document.querySelector("#sa-code").value)], ["Saugroboter verbunden", "in der Station · 96 %", false, ""]);
    p.eq("die E-Mail-Adresse bleibt nicht auf dem Gerät", await s.js(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes("example.com")), false);
    p.eq("Anmeldung: Passwort nur in der Kopfzeile, Adresse nur im Körper", s.abrufe.filter(x => /example\.com|passwort/.test(x.url)).length, 0);

    // Anmeldung bei Roborock abgelaufen
    d.verloren = true;
    await frisch(s);
    await s.warte(() => !!document.querySelector('#sa-oben [data-sa="neu"]'), { was: "neu anmelden" });
    let v = await sicht(s);
    p.eq("Anmeldung abgelaufen: Hinweis und „Neu anmelden“", [v.gross, v.klein, v.meldung, v.knoepfe], ["neu anmelden", "Roborock-Anmeldung abgelaufen", ["Die Roborock-Anmeldung ist abgelaufen – bitte mit E-Mail und Code neu anmelden. Neu anmelden"], []]);
    await tippe(s, '#sa-oben [data-sa="neu"]');
    p.eq("„Neu anmelden“ öffnet die Anmeldung", [await s.sichtbar("#sa-mail"), await s.text("#sa-ein-err")], [true, ""]);
    await s.schreibe("#sa-mail", "kim@example.com");
    await tippe(s, "#sa-ein-ab");
    p.eq("Abbrechen schließt und leert das Formular", [await s.sichtbar("#sa-ein"), await s.js(() => document.querySelector("#sa-mail").value)], [false, ""]);
    d.verloren = false;
    await frisch(s);

    // Zugang löschen
    await tippe(s, '#sa-fuss [data-sa="abmelden"]');
    p.eq("„Zugang löschen“ fragt nach", await frage(s), ["Roborock-Zugang löschen?", "Der Dienst vergisst den Zugang zum Roborock-Konto, die Automatik endet. Neu verbinden geht jederzeit mit E-Mail und Code.", "Löschen"]);
    await ja(s);
    await s.warte(() => !document.querySelector("#sa-einr").hidden, { was: "gelöscht" });
    p.eq("Löschen: POST /abmelden, danach wieder „einrichten“", [gesendet(s, "/abmelden").map(x => x.methode + x.text), await toast(s), (await sicht(s)).kasten], [["POST{}"], "Roborock-Zugang gelöscht", false]);
    await s.zu();
  }

  // ---------- Gerät mit Dienst-PIN: der Abruf trägt den Nachweis für die Uhrzeiten – aus dem Zugangsschlüssel abgeleitet,
  // nicht der Schlüssel selbst (der bleibt beim Datendienst)
  {
    const g = datenDienst({ uhr: U });
    const d = sauger({ automatik: { an: true, ab: "09:00", raeume: [], nurNachTag: true, geplant: { von: U + 90 * MIN, bis: U + 300 * MIN }, ruht: null, laeuft: false }, planT: U });
    const s = await auf(p, d, { speicher: { lichtPass: sp(LP), ...angemeldet() }, mehr: g.quellen });
    const mit = () => gesendet(s, "/status").filter(a => a.kopf["x-castle-plan"]);
    for (let i = 0; i < 4 && !mit().length; i++) await warten(s, 1);
    const k = zugangSchluessel(PIN, "privat"), soll = createHash("sha256").update("katzingers-castle/sauger-plan/v1\n" + k).digest("hex");
    p.eq("mit PIN: Nachweis beim Abruf, nicht der Zugangsschlüssel", [mit().length > 0, mit().every(a => a.kopf["x-castle-plan"] === soll), s.an(S).some(a => JSON.stringify(a).includes(k))], [true, true, false]);
    p.eq("mit PIN: Uhrzeit des geplanten Starts", (await automatik(s)).plan, "Nächster Start heute 12:00 · Zeitfenster bis 15:30");
    await s.zu();
  }

  // ---------- Sprung zum Saugroboter: alte Adressen #robby und #sauger, Fehlerband und Karte „Robby“ auf der Übersicht führen nach
  // „Haushalt“ und holen die Gruppe nach oben (an der Wand in der rechten Spalte, am Handy auf der Seite)
  for (const [b, h] of [[1180, 820], [390, 844]]) {
    const d = sauger({ wartung: wartung() });
    for (const alt of ["robby", "sauger"]) {
      const s = await auf(p, d, { hash: alt, breite: b, hoehe: h });
      await s.warte(() => !!document.querySelector("#sa-oben .sa-oben"), { was: "Zustand" }); await s.ruhe();
      p.eq(`${b}×${h}: alte Adresse „#${alt}“ öffnet „Haushalt“ beim Saugroboter`, await sprungZiel(s), { hash: "#haushalt", seite: "haushalt", oben: true, geblaettert: true });
      await s.zu();
    }
    // Karte „Robby“ auf der Übersicht (in „Zuhause“)
    const s = await auf(p, d, { hash: "start", breite: b, hoehe: h });
    await s.warte(() => !!document.querySelector('#zuhause-s a[data-sprung="sauger"]'), { was: "Karte „Robby“" });
    p.eq("Karte „Robby“: Link nach „Haushalt“, Beschriftung nennt das Ziel", await s.js(() => { const a = document.querySelector("#zuhause-s .sa-z>a"); return [a.getAttribute("href"), / – antippen für Haushalt$/.test(a.getAttribute("aria-label"))]; }), ["#haushalt", true]);
    await s.tippe('#zuhause-s a[data-sprung="sauger"]');
    await s.warte(() => location.hash === "#haushalt" && document.documentElement.dataset.seite === "haushalt", { was: "„Haushalt“ offen" }); await s.ruhe();
    p.eq(`${b}×${h}: Karte „Robby“ antippen → Saugroboter in „Haushalt“`, await sprungZiel(s), { hash: "#haushalt", seite: "haushalt", oben: true, geblaettert: true });
    // Fehler: Band oben – antippen führt ebenso hin; steht man schon in „Haushalt“ (oben), blättert es dorthin
    d.zustand = { code: 12, text: "Fehler", art: "fehler", modus: "saugen", leistung: "normal" }; d.fehler = { code: 5, text: "Hauptbürste blockiert", quelle: "roboter" };
    await s.gehe("start"); await frisch(s);
    await s.warte(() => !document.querySelector("#sa-band").hidden, { was: "Fehlerband" });
    p.eq("Fehlerband: Link nach „Haushalt“", await s.js(() => [document.querySelector("#sa-band a").getAttribute("href"), document.querySelector("#sa-band a").dataset.sprung]), ["#haushalt", "sauger"]);
    await s.tippe("#sa-band a");
    await s.warte(() => location.hash === "#haushalt" && document.documentElement.dataset.seite === "haushalt", { was: "„Haushalt“ offen" }); await s.ruhe();
    p.eq(`${b}×${h}: Fehlerband antippen → Saugroboter in „Haushalt“`, await sprungZiel(s), { hash: "#haushalt", seite: "haushalt", oben: true, geblaettert: true });
    await s.js(() => { document.querySelector("#sa-teil").closest(".spalte").scrollTop = 0; scrollTo(0, 0); });
    await s.tippe("#sa-band a"); await s.ruhe();
    p.eq(`${b}×${h}: Fehlerband in „Haushalt“ selbst: blättert zum Saugroboter`, await sprungZiel(s), { hash: "#haushalt", seite: "haushalt", oben: true, geblaettert: true });
    // über die Leiste beginnt „Haushalt“ oben (der Sprung gilt nur einmal)
    await s.gehe("wetter"); await s.gehe("haushalt"); await s.ruhe();
    p.eq(`${b}×${h}: „Haushalt“ über die Leiste beginnt oben`, (await sprungZiel(s)).geblaettert, false);
    d.zustand = { code: 8, text: "in der Station", art: "station", modus: "saugen", leistung: "normal" }; d.fehler = null;
    await s.zu();
  }

  // ---------- Sprung beim Kaltstart (Lesezeichen „#robby“): Der Saugroboter antwortet vor dem Lichtdienst – Aufgaben, Katzen und
  // Haus erscheinen erst danach über ihm. Die Gruppe bleibt trotzdem oben im Bild, auch ohne Scroll-Anchoring (Safari am iPad) und
  // wenn sie beim Sprung schon ganz oben stand (Scroll 0); nach eigener Bedienung blättert die Seite nicht mehr von selbst
  {
    // in der Seite: in welcher Reihenfolge Saugroboter und Aufgaben erscheinen; __ohneAnker: Scroll-Anchoring aus
    const folge = () => { window.__folge = []; new MutationObserver(() => { const f = window.__folge;
      if (!f.includes("sa") && document.querySelector("#sa-oben .sa-oben")) f.push("sa"); if (!f.includes("hh") && document.querySelector("#hh-l .hh-z")) f.push("hh"); }).observe(document, { subtree: true, childList: true });
      if (window.__ohneAnker) document.addEventListener("DOMContentLoaded", () => { for (const e of [document.documentElement, document.body, ...document.querySelectorAll(".spalte")]) e.style.overflowAnchor = "none"; }); };
    const liste = Array.from({ length: 7 }, (_, i) => ({ id: (i + 1).toString(16).padStart(12, "0"), name: "Aufgabe " + (i + 1), tage: 7, wer: "", dran: null, zuletzt: U - (i + 2) * 24 * STD, hinweis: "", link: "" }));
    // Lichtdienst, der /kater erst nach 0,6 s beantwortet (Aufgaben, Futter und Klo, Gäste-WLAN)
    const spaet = [u => u.origin === L, async a => {
      if (a.methode !== "OPTIONS" && a.kopf["x-castle-pass"] === LP && a.url.pathname === "/kater") {
        await new Promise(r => setTimeout(r, 600));
        return { status: 200, kopf, json: { futter: U - STD, klo: U - STD, wlan: true, notizen: [], absender: [], haushalt: liste } };
      }
      return lichtQuelle[1](a);
    }];
    for (const [b, h, anker] of [[390, 844, true], [390, 844, false], [1180, 820, false]]) {
      const name = `${b}×${h}${anker ? "" : " ohne Scroll-Anchoring"}`, d = sauger({ wartung: wartung() });
      const s = await p.seite({ hash: "robby", breite: b, hoehe: h, speicher: { lichtPass: sp(LP) }, vorher: anker ? folge : `() => { window.__ohneAnker = true; (${folge})(); }`,
        quellen: [datei("sauger", { url: S }), datei("licht", { url: L }), d.quelle, spaet] });
      d.s = s;
      await s.warte(() => window.__folge.length === 2 && document.querySelectorAll("#hh-l .hh-z").length === 7, { was: "Saugroboter und Aufgaben" }); await s.ruhe();
      p.eq(`${name}: Kaltstart „#robby“ – der Saugroboter steht vor den Aufgaben da, Katzen und Haus kommen danach`, [await s.js(() => window.__folge), await s.sichtbar('.petb[data-art="futter"]'), await s.sichtbar("#pill-wlan")], [["sa", "hh"], true, true]);
      p.eq(`${name}: Aufgaben, Katzen und Haus erscheinen darüber – die Gruppe des Saugroboters bleibt oben im Bild`, await sprungZiel(s), { hash: "#haushalt", seite: "haushalt", oben: true, geblaettert: true });
      // eigene Bedienung (Taste): danach blättert die Seite nicht mehr von selbst, auch wenn sich darüber etwas ändert
      await s.taste("Shift");
      await s.js(() => { document.querySelector("#sa-teil").closest(".spalte").scrollTop = 0; scrollTo(0, 0); const e = document.querySelector("#hh-leer"); e.textContent = "Probe"; e.hidden = false; });
      await bilder(s); await s.ruhe();
      p.eq(`${name}: nach eigener Bedienung bleibt die Seite stehen, wo man sie hinblättert`, (await sprungZiel(s)).geblaettert, false);
      await s.zu();
    }
  }

  // ---------- Besuchsmodus (auf dem Gerät gemerkt): bedienbar, aber ohne Einrichten/Löschen und ohne Hinweis, wann niemand da ist
  {
    const d = sauger({ automatik: { an: true, ab: "09:00", raeume: [], nurNachTag: true, geplant: { von: U + 90 * MIN, bis: U + 300 * MIN }, ruht: "Besuch", laeuft: false }, planT: U });
    const s = await auf(p, d, { speicher: { lichtPass: sp(LP), besuch: true } });
    await s.warte(() => !!document.querySelector("#sa-oben .sa-oben"), { was: "Zustand" });
    p.eq("Besuchsmodus: der Dienst erfährt es mit dem Abruf (besuch=1)", new URL(gesendet(s, "/status")[0].url).search, "?besuch=1");
    const a = await automatik(s), v = await sicht(s);
    p.eq("Besuchsmodus: Automatik ruht, kein Zeitpunkt, kein „außer Haus“", [a.plan, a.text, /außer Haus/.test(await s.text("#sa-teil")) || /12:00|15:30/.test(await s.text("#sa-oben") + await s.text("#sa-au .sa-plan"))], ["Ruht im Besuchsmodus", "Saugen in den Zeitfenstern der Heizungs-Absenkunghöchstens einmal am Tag · nie im Besuchsmodus, nicht bei Fehler oder Akku unter 30 %", false]);
    p.eq("Besuchsmodus: kein „Zugang löschen“, Start bleibt möglich", [v.konto, v.knoepfe], ["Roborock-Konto a…@e….com", ["Alles saugen"]]);
    d.verloren = true;
    await frisch(s);
    p.eq("Besuchsmodus: abgelaufene Anmeldung ohne Knopf „Neu anmelden“", [(await sicht(s)).meldung, await s.js(() => !!document.querySelector('[data-sa="neu"]'))], [["Die Roborock-Anmeldung ist abgelaufen – neu anmelden nach dem Beenden des Besuchsmodus."], false]);
    d.eingerichtet = false;
    await frisch(s);
    p.eq("Besuchsmodus: nicht eingerichtet – kein Knopf zum Einrichten", [(await sicht(s)).einr, (await sicht(s)).kasten], [false, false]);
    await s.zu();
  }
}
