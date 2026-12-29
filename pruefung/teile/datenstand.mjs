// Datenstand (data/quellen.json, scripts/datenstand.py): Kasten auf „Haushalt“, Hinweis auf der Übersicht nur bei roten Quellen,
// „Stand …“ der Reiter gelb (auf „Auslastung“ je Teil, der verborgene als Punkt am Umschalter), Live-Quellen des Geräts, Lesen (Projekt zuerst, dann Seite), Takt, kaputte Dateien, Nachtgrenzen,
// Besuchsmodus, Handy – und dieselbe Rechnung wie der Selbsttest (Gleichlauf mit scripts/datenstand.py). Alles erfunden; die
// Vorlage pruefung/vorlagen/quellen-beispiel.json nutzt auch der Python-Prüflauf (Teil „datenstand“).
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { WURZEL } from "../browser.mjs";
import { datei, wetter } from "../welt.mjs";

const SEK = 1e3, MIN = 60e3, STD = 3600e3, TAG = 864e5;
const VORLAGE = JSON.parse(readFileSync(join(WURZEL, "pruefung/vorlagen/quellen-beispiel.json"), "utf8"));
// die Fassung im Projekt: Adresse wie js/app/datenstand.js (DS_ROH) sie aus der Seitenadresse ableitet
const ROH = /^https:\/\/raw\.githubusercontent\.com\/sisko2891\/Muenchen-radar\/main\/data\/quellen\.json$/;
const SEITE = "/Muenchen-radar/data/quellen.json";
const XSS = '<img src=x onerror="window.__xss=1">';
const iso = t => new Date(t).toISOString().slice(0, 19) + "Z";
const kopie = (v = VORLAGE) => JSON.parse(JSON.stringify(v));
// alle Quellen frisch und in Ordnung (Erfolg vor 20 min), danach einzelne ändern
function frisch(uhr, aenderung = {}) {
  const v = kopie();
  for (const [k, e] of Object.entries(v.quellen)) {
    Object.assign(e, { versuch: iso(uhr - 20 * MIN), erfolg: iso(uhr - 20 * MIN), ok: true, serie: 0 }); delete e.fehler; delete e.code; delete e.hinweis;
    if (aenderung[k]) Object.assign(e, aenderung[k]);
  }
  return v;
}
const projekt = inhalt => [ROH, inhalt];
const seite = inhalt => datei("quellen", inhalt);

// ---------- Lesen aus der Seite
const pille = async s => (await s.sichtbar("#pill-daten")) ? [await s.text("#pill-daten"), await s.js(() => document.querySelector("#pill-daten").className)] : null;
// Zeilen des Kastens: Stufe | Name | Grund oder Hinweis | Stand
const zeilen = (s, wo = "#ds-l") => s.js(w => [...document.querySelectorAll(w + " .ds-z")].map(z => [z.classList[1], z.querySelector(".ds-n").firstChild.textContent,
  z.querySelector(".ds-n small")?.textContent ?? "", z.querySelector(".ds-t").textContent].join(" | ")), wo);
const leer = s => s.js(() => document.querySelector("#ds-l .ds-leer")?.textContent ?? null);
const gelbe = s => s.js(() => [...document.querySelectorAll(".ds-alt")].map(e => (e.id || e.closest("section[data-seite]").dataset.seite) + ": " + e.dataset.ds));
const farbe = (s, wahl) => s.js(w => getComputedStyle(document.querySelector(w)).color, wahl);
const GELB = "rgb(255, 206, 115)";
const toast = s => s.js(() => { const e = document.querySelector("#toast"); return e && !e.hidden ? document.querySelector("#toast-t").textContent : ""; });
const bereit = s => s.js(() => window.castleBereit === true);
const oeffne = async (p, quellen, o = {}) => { const s = await p.seite({ quellen, ...o }); await s.zeit(5 * SEK); return s; };
// Kasten jetzt zeichnen (wie der Minutentakt, aber zur Uhrzeit der Prüfung) und lesen – für Angaben, die an der Minute hängen
const jetztZeilen = async (s, wo) => { await s.js(() => dsZeigen()); return zeilen(s, wo); };

// Vorlage um 10:30 Uhr (Abschnitt 7 des Vertrags) – Reihenfolge rot, gelb, offen, grün; je Stufe nach Name
const VORLAGE_ZEILEN = [
  "rot | Olympiapark-Veranstaltungen | Format der Quelle geändert? | Stand vor 9 h",
  "rot | P+R-Auslastung | Quelle nicht erreichbar | Stand vor 2 h",
  "gelb | Eishockeyspiele | Quelle nicht erreichbar | Stand vor 27 h",
  "gelb | Pollenflug | Quelle liefert keine Daten | Stand vor 27 h",
  "offen | S4-Sollfahrplan |  | noch kein Stand",
  "gruen | Bäder-Auslastung |  | Stand vor 12 min",
  "gruen | Bäder-Öffnungszeiten | 2 von 19 Seiten nicht lesbar | Stand vor 2 h",
  "gruen | Bergson-Programm |  | Stand vor 2 h",
  "gruen | Fußballspiele |  | Stand vor 2 h",
  "gruen | Kino Germering | Reserve nicht nötig | Stand vor 2 h",
  "gruen | Kino-Events |  | Stand vor 2 h",
  "gruen | Kinopreise | Quelle meldet Fehler (HTTP 503) | Stand vor 6 h",
  "gruen | Schulferien |  | Stand vor 2 h",
  "gruen | Veranstaltungsliste von Hand |  | Stand vor 2 h",
  "gruen | Wiesn-Termine |  | Stand vor 2 h",
];
const VORLAGE_ROT = ["Olympiapark-Veranstaltungen: Format der Quelle geändert?", "P+R-Auslastung: seit 2 h nicht aktuell (Quelle nicht erreichbar)"];
// eine rote Quelle: die Pille nennt sie kurz (ohne Grund in Klammern – der steht im Toast und im Kasten)
const PR_KURZ = "P+R-Auslastung seit 2 h nicht aktuell";
const LIVE = ["Wetter (Open-Meteo)", "Luftqualität (Open-Meteo)", "Wetterwarnungen (DWD)", "Regenradar (DWD)", "S4-Abfahrten (MVG)", "S4-Störungsmeldungen (MVG)", "Kinoprogramm (kino.de)"];
const FEHLT = "Datenstand der Quellen fehlt oder ist nicht lesbar.";
// zweimal hintereinander unbrauchbar (Grenze, Fehlerart, Serie, Erfolg, jetzt → Stufe): rot – im Nachtfenster nicht, dort zählt nur das Alter
const NACHT_SERIE = (() => {
  const B = VORLAGE.quellen.baeder.grenze, P = VORLAGE.quellen.pr.grenze;
  return [[B, "leer", 2, "2027-01-12T22:10:00Z", "2027-01-12T22:25:00Z", "gruen"], [B, "leer", 2, "2027-01-12T21:40:00Z", "2027-01-12T21:55:00Z", "rot"],
    [B, "leer", 9, "2027-01-12T21:40:00Z", "2027-01-13T06:30:00Z", "gruen"], [B, "format", 3, "2027-01-12T21:40:00Z", "2027-01-13T06:30:00Z", "gruen"],
    [P, "format", 2, "2027-01-12T23:10:00Z", "2027-01-12T23:40:00Z", "gruen"], [P, "format", 2, "2027-01-13T06:10:00Z", "2027-01-13T06:20:00Z", "rot"],
    [B, "leer", 2, "2027-07-12T21:05:00Z", "2027-07-12T21:20:00Z", "gruen"], [B, "leer", 2, "2027-07-12T20:40:00Z", "2027-07-12T20:50:00Z", "rot"],
    [{ tag: 60 }, "leer", 2, "2027-01-12T22:10:00Z", "2027-01-12T22:25:00Z", "rot"]];
})();

export default async function (p) {
  const U = p.UHR;                                   // Mittwoch, 13.1.2027, 10:30 Uhr (Winterzeit)

  // ---------- Vorlage aus dem Projekt: zwei rote Quellen
  {
    const s = await oeffne(p, [projekt(VORLAGE), seite({ v: 1, quellen: {} })]);
    p.eq("Vorlage: Hinweis auf der Übersicht mit der Anzahl der roten Quellen", await pille(s), ["2 Datenquellen nicht aktuell", "pill bad"]);
    p.eq("Vorlage: gelesen aus dem Projekt, die Fassung der Seite wird nicht gebraucht", [s.an(ROH).length, s.an(SEITE).length], [1, 0]);
    p.eq("Vorlage: „Stand …“ gelb bei P+R (rot) und Wetter (Pollen gelb) – nicht bei Bäder, Freizeit (Kinopreise: ein Fehlschlag, Daten frisch) und S4 (noch kein Stand)",
      await gelbe(s), ["pr-stand: P+R-Auslastung nicht aktuell", "wetter: Pollenflug nicht aktuell"]);
    p.eq("Vorlage: gelb gefärbt, der Text des Reiters bleibt", [await farbe(s, "#pr-stand"), await s.text("#pr-stand"), await farbe(s, 'section[data-seite="wetter"]>h2>small'), await farbe(s, "#bd-stand") === GELB],
      [GELB, "Auslastung der Park-and-Ride-Anlagen", GELB, false]);
    p.eq("Vorlage: Reiter nennt die Meldung als Titel", await s.js(() => document.querySelector("#pr-stand").title), VORLAGE_ROT[1]);
    await s.tippe("#pill-daten");
    await s.warte(() => document.documentElement.dataset.seite === "haushalt", { was: "Sprung zu Haushalt" });
    p.eq("Antippen: Toast mit den Gründen (nach Text geordnet), Sprung zu „Haushalt“", [await toast(s), await s.js(() => document.documentElement.dataset.seite)], [VORLAGE_ROT.join(" · "), "haushalt"]);
    p.eq("Antippen: der Kasten steht im Bild", await s.js(() => { const b = document.querySelector("#datenstand").getBoundingClientRect(); return b.top >= 0 && b.top < innerHeight - 100; }), true);
    p.eq("Kasten: alle 15 Quellen, rot, gelb, offen, grün – je nach Name; Grund bzw. Hinweis; „Stand vor …“", await zeilen(s), VORLAGE_ZEILEN);
    p.eq("Kasten: Zusammenfassung", await s.text("#ds-sum"), "10 von 15 aktuell");
    p.eq("Kasten: Punkte mit Bedeutung für Vorleser", await s.js(() => [...document.querySelectorAll("#ds-l .ds-z i")].slice(0, 6).map(i => i.getAttribute("aria-label"))),
      ["nicht aktuell", "nicht aktuell", "etwas veraltet", "etwas veraltet", "noch kein Stand", "aktuell"]);
    // die Stufe wird mit der Uhr neu gerechnet, ohne neue Datei: nach 50 min ist auch die Bäder-Auslastung (62 min) gelb
    await s.zeit(50 * MIN);
    p.eq("50 min später (gleiche Datei): Bäder-Auslastung gelb, „Stand“ der Bäder gelb", [(await zeilen(s)).find(z => z.includes("Bäder-Auslastung")), (await gelbe(s)).includes("bd-stand: Bäder-Auslastung nicht aktuell")],
      ["gelb | Bäder-Auslastung |  | Stand vor 1 h", true]);
    p.eq("in 50 min: alle 15 min neu gelesen (3 weitere Abrufe)", s.an(ROH).length, 4);
    p.eq("Seite gestartet (Wächter still)", await bereit(s), true);
    await s.zu();
  }

  // ---------- Auslastung: „Stand …“ je Teil (die Quellen nennen weiter die Reiter „baeder“ und „pr“); der verborgene Teil zeigt
  // eine gelbe/rote Quelle als Punkt an seinem Knopf im Umschalter (Titel: welche) – nicht als gelbe Zeile
  {
    const s = await oeffne(p, [projekt(VORLAGE), seite({ v: 1, quellen: {} })], { hash: "auslastung" });
    const punkte = () => s.js(() => [...document.querySelectorAll("#ausl-um button")].map(b => b.dataset.teil + (b.classList.contains("ds-hin") ? " ● " + b.title : "")));
    const nach = () => s.js(() => getComputedStyle(document.querySelector("#pr-stand"), "::after").content);
    p.eq("Auslastung mit „Bäder“: P+R (verborgen, rot) als Punkt am Umschalter, Bäder ohne; „Stand“ der Bäder ungefärbt",
      [await punkte(), await farbe(s, "#bd-stand") === GELB, await gelbe(s)], [["baeder", "pr ● P+R-Auslastung nicht aktuell"], false, ["pr-stand: P+R-Auslastung nicht aktuell", "wetter: Pollenflug nicht aktuell"]]);
    p.eq("der Punkt ist gelb", await s.js(() => getComputedStyle(document.querySelector("#ausl-t-pr"), "::after").backgroundColor), GELB);
    await s.tippe("#ausl-t-pr");
    await s.warte(() => !document.querySelector("#ausl-pr").hidden, { was: "Teil „P+R“" });
    p.eq("umgeschaltet auf „P+R“: kein Punkt, „Stand …“ von P+R gelb mit dem Zusatz", [await punkte(), await farbe(s, "#pr-stand"), await nach()], [["baeder", "pr"], GELB, '" · P+R-Auslastung nicht aktuell"']);
    // nach 50 min ist auch die Bäder-Auslastung (62 min) gelb – „Bäder“ ist verborgen: Punkt an seinem Knopf
    await s.zeit(50 * MIN);
    p.eq("50 min später: Bäder (verborgen) gelb → Punkt am Knopf „Bäder“", [await punkte(), (await gelbe(s)).includes("bd-stand: Bäder-Auslastung nicht aktuell")], [["baeder ● Bäder-Auslastung nicht aktuell", "pr"], true]);
    await s.zu();
  }

  // ---------- Reserve: Projekt nicht lesbar → Fassung der Seite
  for (const [name, roh] of [["Projekt fehlt (404)", null], ["Projekt kaputt", { text: "{kaputt" }], ["Projekt ohne brauchbaren Eintrag", { v: 1, quellen: { "pr": { name: "", grenze: { tag: 60 } } } }],
    ["Projekt mit Serverfehler", { status: 500, text: "Fehler" }]]) {
    const s = await oeffne(p, [...(roh ? [projekt(roh)] : []), seite(VORLAGE)]);
    p.eq(`Reserve (${name}): Fassung der Seite gilt`, [await pille(s), s.an(ROH).length, s.an(SEITE).length], [["2 Datenquellen nicht aktuell", "pill bad"], 1, 1]);
    await s.zu();
  }

  // ---------- alles grün: keine Pille, Kasten grün, kein Reiter gelb
  {
    const s = await oeffne(p, [seite(frisch(U))], { hash: "haushalt" });
    p.eq("alles frisch: keine Pille", await pille(s), null);
    p.eq("alles frisch: alle Zeilen grün, Zusammenfassung", [(await zeilen(s)).every(z => z.startsWith("gruen | ") && z.endsWith("Stand vor 20 min")), (await zeilen(s)).length, await s.text("#ds-sum")], [true, 15, "alle 15 aktuell"]);
    p.eq("alles frisch: kein „Stand …“ gelb", await gelbe(s), []);
    await s.zu();
  }

  // ---------- eine Quelle gelb: keine Pille, Zeile und Reiter gelb
  {
    const s = await oeffne(p, [seite(frisch(U, { pollen: { erfolg: "2027-01-12T06:30:00Z", ok: false, fehler: "leer", serie: 1 } }))]);
    p.eq("eine gelb: keine Pille", await pille(s), null);
    await s.gehe("haushalt");
    p.eq("eine gelb: oben im Kasten, gelb, mit Grund", [(await zeilen(s))[0], await s.text("#ds-sum")], ["gelb | Pollenflug | Quelle liefert keine Daten | Stand vor 27 h", "14 von 15 aktuell"]);
    p.eq("eine gelb: „Stand …“ des Reiters Wetter gelb", [await gelbe(s), await farbe(s, 'section[data-seite="wetter"]>h2>small')], [["wetter: Pollenflug nicht aktuell"], GELB]);
    await s.zu();
  }
  // gelb je Reiter: Bäder (#bd-stand), Freizeit (Überschrift), S4 (#s4-stand, noch leer)
  {
    const s = await oeffne(p, [seite(frisch(U, { baeder: { erfolg: iso(U - 70 * MIN) }, "kino-germering": { erfolg: iso(U - 25 * STD), ok: false, fehler: "netz", serie: 4 }, "s4-soll": { erfolg: iso(U - 16 * TAG) } }))]);
    p.eq("gelb je Reiter: Bäder, Freizeit, S4 – keine Pille", [await gelbe(s), await pille(s)],
      [["s4-stand: S4-Sollfahrplan nicht aktuell", "freizeit: Kino Germering nicht aktuell", "bd-stand: Bäder-Auslastung nicht aktuell"], null]);
    p.eq("gelb je Reiter: Farbe an Bäder und S4", [await farbe(s, "#bd-stand"), await farbe(s, "#s4-stand")], [GELB, GELB]);
    await s.zu();
  }

  // ---------- eine Quelle rot: Pille mit ihrer Meldung
  {
    const s = await oeffne(p, [seite(frisch(U, { pr: VORLAGE.quellen.pr }))]);
    p.eq("eine rot: Pille mit der kurzen Meldung (ohne Klammer), passt ganz hinein", [...await pille(s), await s.js(() => { const t = document.querySelector("#pill-daten .pt"); return t.scrollWidth <= t.clientWidth + 1; })],
      [PR_KURZ, "pill bad", true]);
    await s.tippe("#pill-daten");
    await s.warte(() => document.documentElement.dataset.seite === "haushalt", { was: "Sprung zu Haushalt" });
    p.eq("eine rot: Antippen – Toast mit dem Grund, „Haushalt“ offen, Pille nur auf der Übersicht", [await toast(s), await s.sichtbar("#pill-daten"), await s.sichtbar("#datenstand")], [VORLAGE_ROT[1], false, true]);
    await s.zu();
  }
  // alle rot: Anzahl, Toast höchstens 10 und der Rest als Zahl
  {
    const alle = frisch(U); for (const e of Object.values(alle.quellen)) Object.assign(e, { erfolg: iso(U - 30 * TAG), ok: false, fehler: "netz", serie: 9 });
    const s = await oeffne(p, [seite(alle)]);
    p.eq("alle rot: Anzahl", await pille(s), ["15 Datenquellen nicht aktuell", "pill bad"]);
    await s.tippe("#pill-daten");
    p.eq("alle rot: Toast nennt 10 und den Rest", [(await toast(s)).split(" · ").length, (await toast(s)).endsWith(" · und 5 weitere")], [11, true]);
    await s.zu();
  }

  // ---------- Datei fehlt, kaputt, unbrauchbar: Hinweis im Kasten, keine Pille, kein Fehler, Seite gestartet
  const unsinn = [["fehlt überall (404)", []], ["kein Netz", [projekt("aus"), seite("aus")]], ["kein JSON", [projekt({ text: "<html>Wartung</html>" }), seite({ text: "{" })]],
    ["Liste statt Objekt", [seite({ json: [1, 2] })]], ["quellen als Liste", [seite({ v: 1, quellen: [VORLAGE.quellen.pr] })]], ["quellen als Text", [seite({ v: 1, quellen: "x" })]],
    ["quellen leer", [seite({ v: 1, quellen: {} })]], ["null", [seite({ text: "null" })]], ["Serverfehler", [seite({ status: 503, text: "Fehler" })]],
    ["nur unbrauchbare Einträge", [seite({ v: 1, quellen: { "Bad Key": VORLAGE.quellen.pr, x: null, y: { name: "", grenze: { tag: 60 } }, z: { name: "Z", grenze: { tag: true } }, w: { name: "W", grenze: { tag: 60, nacht: 600 } },
      v: { name: "V", grenze: { tag: 0 } }, u: { name: "U", grenze: [60] }, t: [1], ["a".repeat(41)]: VORLAGE.quellen.pr, constructor: { name: 5, grenze: { tag: 60 } } } })]]];
  for (const [name, quellen] of unsinn) {
    const s = await oeffne(p, quellen, { hash: "haushalt" });
    p.eq(`Datei ${name}: Hinweis im Kasten, keine Zeilen, keine Pille, Seite gestartet`, [await leer(s), (await zeilen(s)).length, await s.text("#ds-sum"), await pille(s), await bereit(s)], [FEHLT, 0, "", null, true]);
    await s.zu();
  }
  // erst fehlt sie, mit dem nächsten Lesen (15 min) ist sie da
  {
    const q = { v: null };
    const s = await oeffne(p, [[ROH, () => q.v ? { json: q.v } : { status: 404, text: "fehlt" }]]);
    p.eq("Datei fehlt zunächst: keine Pille", await pille(s), null);
    q.v = VORLAGE;
    await s.zeit(15 * MIN);
    p.eq("Datei kommt nach 15 min: Pille da (Uhr läuft mit: P+R jetzt 2 h 45 alt)", await pille(s), ["2 Datenquellen nicht aktuell", "pill bad"]);
    q.v = null;
    await s.zeit(15 * MIN);
    p.eq("Datei wieder weg: Pille weg, Hinweis im Kasten", [await pille(s), await leer(s)], [null, FEHLT]);
    await s.zu();
  }

  // ---------- Nachtgrenzen (Vertrag Abschnitt 7): erst die Rechnung der Seite an den Grenzen, dann der Ablauf mit laufender Uhr
  {
    const B = VORLAGE.quellen.baeder.grenze, P = VORLAGE.quellen.pr.grenze;
    const e = (g, erfolg) => ({ name: "Q", grenze: g, versuch: erfolg, erfolg, ok: true });
    const t = s => Date.parse(s);
    const faelle = [[B, "2027-01-12T22:08:00Z", "2027-01-13T06:30:00Z", "gruen"], [B, "2027-01-12T22:08:00Z", "2027-01-13T06:59:00Z", "gruen"], [B, "2027-01-12T22:08:00Z", "2027-01-13T07:05:00Z", "rot"],
      [B, "2027-07-12T21:00:00Z", "2027-07-13T05:59:00Z", "gruen"], [B, "2027-07-12T21:00:00Z", "2027-07-13T06:01:00Z", "rot"], [P, "2027-01-12T21:30:00Z", "2027-01-12T22:59:00Z", "gelb"],
      [P, "2027-01-12T21:30:00Z", "2027-01-13T05:30:00Z", "gruen"], [P, "2027-01-12T21:30:00Z", "2027-01-13T05:30:01Z", "gelb"], [P, "2027-01-12T21:30:00Z", "2027-01-13T05:31:00Z", "gelb"],
      [P, "2027-01-12T21:30:00Z", "2027-01-13T06:05:00Z", "rot"], [P, "2027-01-12T22:45:00Z", "2027-01-13T05:30:00Z", "gruen"], [P, "2027-01-12T22:45:00Z", "2027-01-13T06:05:00Z", "rot"],
      [{ tag: 60 }, "2027-01-13T09:30:00Z", "2027-01-13T10:30:00Z", "gruen"], [{ tag: 60 }, "2027-01-13T09:30:00Z", "2027-01-13T10:30:01Z", "gelb"], [{ tag: 60 }, "2027-01-13T09:30:00Z", "2027-01-13T11:30:01Z", "rot"],
      [{ tag: 60 }, "2027-01-13T11:00:00Z", "2027-01-13T10:30:00Z", "gruen"]];
    const serie = NACHT_SERIE;
    const rechne = s => s.js((f, r) => [f.map(([g, erfolg, jetzt]) => dsStufe({ name: "Q", grenze: g, versuch: erfolg, erfolg, ok: true }, Date.parse(jetzt))),
      r.map(([g, fehler, serie, erfolg, jetzt]) => dsStufe({ name: "Q", grenze: g, versuch: jetzt, erfolg, ok: false, fehler, serie }, Date.parse(jetzt)))], faelle, serie);
    const soll = [faelle.map(f => f[3]), serie.map(f => f[5])];
    const s = await p.seite({});
    const [ist, istSerie] = await rechne(s);
    p.eq("Grenzen laut Vertrag: Nachtfenster (Winter, Sommer, über Mitternacht), genau an der Grenze grün, Erfolg in der Zukunft grün", ist, soll[0]);
    p.eq("Serie unbrauchbarer Antworten: rot am Tag, im Nachtfenster nur nach dem Alter (Winter, Sommer, über Mitternacht)", istSerie, soll[1]);
    const k = VORLAGE.quellen.kino, j = t("2027-01-13T09:30:00Z");
    const weitere = [[{ ok: false, fehler: "leer", serie: 1 }, "gruen", "Kinopreise: Quelle liefert keine Daten"], [{ ok: false, fehler: "leer", serie: 2 }, "rot", "Kinopreise: Quelle liefert keine Daten"],
      [{ ok: false, fehler: "format", serie: 2 }, "rot", "Kinopreise: Format der Quelle geändert?"], [{ ok: false, fehler: "netz", serie: 5 }, "gruen", "Kinopreise: Quelle nicht erreichbar"],
      [{ erfolg: undefined, versuch: "2027-01-13T09:00:00Z", ok: false, fehler: "abbruch" }, "rot", "Kinopreise: noch kein erfolgreicher Abruf (Abruf abgebrochen – Zeitlimit?)"],
      [{ erfolg: "2027-01-12T07:00:00Z", ok: false, fehler: "neu" }, "gelb", "Kinopreise: seit 26 h nicht aktuell (Abruf gescheitert)"],
      [{ erfolg: undefined, versuch: undefined }, "offen", "Kinopreise: noch kein Abruf erfasst"],
      ...[99, 600, 503.5, 1e21].map(code => [{ ok: false, fehler: "http", code, serie: 1 }, "gruen", "Kinopreise: Quelle meldet Fehler"]),
      [{ ok: false, fehler: "http", code: 100, serie: 1 }, "gruen", "Kinopreise: Quelle meldet Fehler (HTTP 100)"]];
    p.eq("Weitere Fälle laut Vertrag (Serie, Fehlerarten, Abbruch, unbekannte Fehlerart)", await s.js((k, w, j) => w.map(([a]) => { const e = { ...k, versuch: "2027-01-13T07:00:00Z", erfolg: "2027-01-13T07:00:00Z", ...a };
      for (const x of Object.keys(e)) if (e[x] === null) delete e[x]; return [dsStufe(e, j), dsMeldung(e, j)]; }), k, weitere.map(([a, ...r]) => [Object.fromEntries(Object.entries(a).map(([x, y]) => [x, y ?? null])), ...r]), j),
      weitere.map(([, st, m]) => [st, m]));
    // Pille bei einer roten Quelle: kurz, ohne Grund in Klammern (der Toast nennt die ganze Meldung)
    const kurz = [[{ versuch: "2027-01-13T09:23:00Z", erfolg: "2027-01-13T07:00:00Z", ok: false, fehler: "netz", serie: 8 }, VORLAGE.quellen.pr, "P+R-Auslastung seit 2 h nicht aktuell"],
      [{ versuch: "2027-01-13T09:23:00Z", erfolg: "2027-01-12T07:00:00Z", ok: true }, k, "Kinopreise seit 26 h nicht aktuell"],
      [{ versuch: "2027-01-13T09:00:00Z", ok: false, fehler: "abbruch" }, k, "Kinopreise: noch kein erfolgreicher Abruf"],
      [{ versuch: "2027-01-13T09:00:00Z", erfolg: "2027-01-13T07:00:00Z", ok: false, fehler: "format", serie: 2 }, k, "Kinopreise: Format der Quelle geändert?"]];
    p.eq("kurze Meldung für die Pille: ohne Klammer", await s.js((l, j) => l.map(([a, q]) => dsMeldung({ name: q.name, grenze: q.grenze, ...a }, j, true)), kurz, j), kurz.map(x => x[2]));
    const soll4 = VORLAGE.quellen["s4-soll"];
    p.eq("S4-Sollfahrplan: Grenze 15 Tage (der Fahrplan reicht 21 Tage) – nach 9 Tagen grün, nach 16 gelb", await s.js((q, l, j) => l.map(t => dsStufe({ name: q.name, grenze: q.grenze, versuch: t, erfolg: t, ok: true }, j)),
      soll4, [iso(j - 9 * TAG), iso(j - 16 * TAG)], j), ["gruen", "gelb"]);
    await s.zu();
    // die Seite rechnet in Münchner Zeit, auch wenn das Gerät in einer anderen Zone steht
    const ny = await p.seite({ zone: "America/New_York" });
    p.eq("Gerät in New York: Nachtgrenzen und Serie wie in München", [await ny.js(() => Intl.DateTimeFormat().resolvedOptions().timeZone), ...await rechne(ny)], ["America/New_York", ...soll]);
    await ny.zu();
  }
  {
    const t0 = Date.UTC(2027, 0, 12, 21, 50);       // 22:50 Uhr: Bäder zweimal ohne Daten (22:23, 22:38) – rot bis zur Nacht
    const s = await oeffne(p, [seite(frisch(t0, { baeder: { versuch: "2027-01-12T21:38:00Z", erfolg: "2027-01-12T21:08:00Z", ok: false, fehler: "leer", serie: 2 } }))], { uhr: t0 });
    p.eq("Bäder 22:50 Uhr, zweimal keine Daten: rot", [await pille(s), (await zeilen(s))[0]], [["Bäder-Auslastung: Quelle liefert keine Daten", "pill bad"], "rot | Bäder-Auslastung | Quelle liefert keine Daten | Stand vor 42 min"]);
    await s.zeit(11 * MIN);
    p.eq("Bäder 23:01 Uhr: Nachtfenster – grün, keine Pille (nicht die ganze Nacht rot)", [await pille(s), (await zeilen(s)).find(z => z.includes("Bäder-Auslastung"))],
      [null, "gruen | Bäder-Auslastung | Quelle liefert keine Daten | Stand vor 53 min"]);
    await s.zu();
  }
  {
    const t0 = Date.UTC(2027, 0, 13, 6, 30);        // 7:30 Uhr: Bäder noch in der Nacht (bis 8 Uhr)
    const s = await oeffne(p, [seite(frisch(t0, { baeder: { versuch: "2027-01-12T22:08:00Z", erfolg: "2027-01-12T22:08:00Z" } }))], { uhr: t0, hash: "haushalt" });
    p.eq("Bäder 7:30 Uhr, Erfolg 23:08 Uhr: nachts grün", [await pille(s), (await zeilen(s)).find(z => z.includes("Bäder-Auslastung"))], [null, "gruen | Bäder-Auslastung |  | Stand vor 8 h"]);
    await s.zeit(29 * MIN);
    p.eq("Bäder 7:59 Uhr: noch grün", await pille(s), null);
    await s.zeit(6 * MIN);
    p.eq("Bäder 8:05 Uhr: Tagesgrenze – rot, Pille, „Stand“ der Bäder gelb", [await pille(s), (await gelbe(s)).includes("bd-stand: Bäder-Auslastung nicht aktuell")],
      [["Bäder-Auslastung seit 8 h nicht aktuell", "pill bad"], true]);
    await s.zu();
  }
  {
    const t0 = Date.UTC(2027, 6, 13, 5, 58);        // Sommerzeit: 7:58 Uhr
    const s = await oeffne(p, [seite(frisch(t0, { baeder: { versuch: "2027-07-12T21:00:00Z", erfolg: "2027-07-12T21:00:00Z" } }))], { uhr: t0 });
    p.eq("Sommerzeit, Bäder 7:58 Uhr: grün", await pille(s), null);
    await s.zeit(3 * MIN);
    p.eq("Sommerzeit, Bäder 8:01 Uhr: rot", await pille(s), ["Bäder-Auslastung seit 9 h nicht aktuell", "pill bad"]);
    await s.zu();
  }
  {
    const t0 = Date.UTC(2027, 0, 13, 5, 29, 25);         // P+R 6:29 Uhr (Nacht bis 7 Uhr), Erfolg 22:30 Uhr: 479 min
    const s = await oeffne(p, [seite(frisch(t0, { pr: { versuch: "2027-01-12T21:30:00Z", erfolg: "2027-01-12T21:30:00Z" } }))], { uhr: t0, hash: "haushalt" });
    p.eq("P+R 6:29 Uhr, 479 min: grün", [(await zeilen(s)).find(z => z.includes("P+R")), await gelbe(s)], ["gruen | P+R-Auslastung |  | Stand vor 7 h", []]);
    await s.zeit(MIN + 35 * SEK);
    p.eq("P+R 6:31 Uhr (Minutentakt): gelb, keine Pille, „Stand“ von P+R gelb", [(await zeilen(s))[0], await pille(s), await gelbe(s)], ["gelb | P+R-Auslastung |  | Stand vor 8 h", null, ["pr-stand: P+R-Auslastung nicht aktuell"]]);
    await s.zeit(34 * MIN);
    p.eq("P+R 7:05 Uhr: Tagesgrenze – rot", await pille(s), ["P+R-Auslastung seit 8 h nicht aktuell", "pill bad"]);
    await s.zu();
  }
  {
    const t0 = Date.UTC(2027, 0, 12, 22, 59);       // 23:59 Uhr: noch Tag für P+R
    const s = await oeffne(p, [seite(frisch(t0, { pr: { versuch: "2027-01-12T21:30:00Z", erfolg: "2027-01-12T21:30:00Z" } }))], { uhr: t0, hash: "haushalt" });
    p.eq("P+R 23:59 Uhr, Erfolg 22:30 Uhr: gelb (Tagesgrenze 60 min)", (await zeilen(s))[0], "gelb | P+R-Auslastung |  | Stand vor 1 h");
    await s.zeit(2 * MIN);
    p.eq("P+R 0:01 Uhr: Nachtgrenze – wieder grün", (await zeilen(s)).find(z => z.includes("P+R")), "gruen | P+R-Auslastung |  | Stand vor 1 h");
    await s.zu();
  }

  // ---------- Live-Quellen des Geräts (Grundwelt: Wetter, Luft, Warnungen, Radar antworten; MVG und kino.de nicht)
  {
    const s = await oeffne(p, [], { hash: "haushalt" });
    await s.zeit(5 * SEK);
    p.eq("Live: alle gefragten Quellen mit eigenem Zustand", await zeilen(s, "#ds-live"), [
      "gruen | Wetter (Open-Meteo) |  | Stand vor 1 min", "gruen | Luftqualität (Open-Meteo) |  | Stand vor 1 min", "gruen | Wetterwarnungen (DWD) |  | Stand vor 1 min",
      "gruen | Regenradar (DWD) |  | Stand vor 1 min", "rot | S4-Abfahrten (MVG) | Quelle nicht erreichbar | noch kein Stand",
      "rot | S4-Störungsmeldungen (MVG) | Quelle nicht erreichbar | noch kein Stand", "rot | Kinoprogramm (kino.de) | Quelle nicht erreichbar | noch kein Stand"]);
    p.eq("Live: Überschrift sichtbar, Datei fehlt trotzdem als Hinweis, keine Pille (Live-Quellen nie auf der Übersicht)", [await s.sichtbar("#ds-live-k"), await leer(s), await pille(s)], [true, FEHLT, null]);
    p.eq("Live: nichts davon im Speicher des Geräts", await s.js(() => Object.keys(localStorage).filter(k => /quell|daten|live|^ds/i.test(k))), []);
    p.eq("Live: kein Abruf schickt etwas (nur GET ohne Körper)", s.abrufe.filter(a => a.methode !== "GET" || a.text).length, 0);
    await s.zu();
  }
  {
    // Wetter fällt aus, kommt zurück; ein Fehlschlag mit frischen Daten bleibt grün (mit Grund), dann gelb, dann rot
    const q = { wx: "aus" };
    const s = await oeffne(p, [[/^https:\/\/api\.open-meteo\.com\//, () => q.wx ?? wetter(U)]], { hash: "haushalt" });
    p.eq("Wetter fällt aus: Kasten zeigt es (rot, Grund)", (await zeilen(s, "#ds-live"))[0], "rot | Wetter (Open-Meteo) | Quelle nicht erreichbar | noch kein Stand");
    p.eq("Wetter fällt aus: Seite gestartet, keine Pille", [await bereit(s), await pille(s)], [true, null]);
    q.wx = null;                                      // ab jetzt antwortet das Wetter wieder
    await s.zeit(2 * MIN + 5 * SEK);
    p.eq("Wetter wieder da (Neuversuch nach 2 min): grün", (await jetztZeilen(s, "#ds-live"))[0], "gruen | Wetter (Open-Meteo) |  | Stand vor 1 min");
    q.wx = { status: 503, text: "Fehler" };
    await s.zeit(15 * MIN);
    p.eq("Wetter: HTTP-Fehler, Daten 15 min alt – grün mit Grund", (await jetztZeilen(s, "#ds-live"))[0], "gruen | Wetter (Open-Meteo) | Quelle meldet Fehler (HTTP 503) | Stand vor 15 min");
    q.wx = { json: { kaputt: true } };
    await s.zeit(17 * MIN);
    p.eq("Wetter: unbrauchbare Antwort, Daten 32 min alt – gelb", (await jetztZeilen(s, "#ds-live"))[0], "gelb | Wetter (Open-Meteo) | Format der Quelle geändert? | Stand vor 32 min");
    await s.zeit(30 * MIN);
    p.eq("Wetter: Daten 62 min alt – rot", (await jetztZeilen(s, "#ds-live"))[0], "rot | Wetter (Open-Meteo) | Format der Quelle geändert? | Stand vor 1 h");
    await s.zu();
  }

  // ---------- Besuchsmodus: dieselben neutralen Angaben, nichts Privates
  {
    const s = await oeffne(p, [projekt(VORLAGE)], { speicher: { besuch: true } });
    p.eq("Besuch: Hinweis neutral", await pille(s), ["2 Datenquellen nicht aktuell", "pill bad"]);
    await s.gehe("haushalt");
    const live = (await zeilen(s, "#ds-live")).map(z => z.split(" | ")[1]);
    p.eq("Besuch: Kasten wie sonst, Live nur öffentliche Quellen", [await zeilen(s), live.every(n => LIVE.includes(n)), live.length > 0], [VORLAGE_ZEILEN, true, true]);
    p.eq("Besuch: keine private Quelle (Dienste, Termine, Heizung, Licht, Robby, Musik …)", [(await zeilen(s)).concat(await zeilen(s, "#ds-live")).filter(z => /^(Dienste|Termine|Kalender|Arbeitsweg|Heizung|Licht|Robby|Saug|Musik|Sonos)/.test(z.split(" | ")[1])),
      /Dienst|Kalender|Heizung|Licht|Robby|Sauger|Musik|Sonos|Arbeitsweg/.test(await s.text("#datenstand"))], [[], false]);
    await s.zu();
  }

  // ---------- Handy und Wand: lesbar, nichts ragt hinaus
  for (const [b, h, name] of [[390, 844, "Handy"], [360, 740, "Handy schmal"], [1280, 800, "Wand"]]) {
    const s = await oeffne(p, [projekt(VORLAGE)], { breite: b, hoehe: h });
    const pr = await s.js(() => { const r = document.querySelector("#pill-daten").getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth; });
    await s.gehe("haushalt");
    const m = await s.js(() => {
      const box = document.querySelector("#datenstand").getBoundingClientRect(), raus = [];
      for (const z of document.querySelectorAll("#datenstand .ds-z, #datenstand .ds-t, #datenstand .ds-n")) { const q = z.getBoundingClientRect(); if (q.left < box.left - 0.5 || q.right > box.right + 0.5) raus.push(z.className); }
      return { quer: document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth, raus, drin: box.left >= 0 && box.right <= innerWidth,
        schrift: parseFloat(getComputedStyle(document.querySelector("#datenstand .ds-z")).fontSize) };
    });
    p.eq(`${name} ${b}×${h}: Pille im Bild, kein seitliches Blättern, Zeilen im Kasten, Schrift ≥ 12 px`, [pr, m.quer, m.raus, m.drin, m.schrift >= 12], [true, false, [], true, true]);
    for (const [r, stand] of [["pr", "#pr-stand"], ["wetter", 'section[data-seite="wetter"]>h2>small']]) {
      await s.gehe(r);   // „#pr“: Seite „Auslastung“ mit dem Teil „P+R“
      const q = await s.js(w => { const k = document.querySelector(w), h = k.parentElement.getBoundingClientRect();
        return { alt: k.classList.contains("ds-alt"), quer: document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth, drin: h.left >= 0 && h.right <= innerWidth + 0.5 }; }, stand);
      p.eq(`${name} ${b}×${h}: „${r}“ mit gelbem Stand und Zusatz, kein seitliches Blättern`, [q.alt, q.quer, q.drin], [true, false, true]);
    }
    await s.zu();
  }

  // ---------- Takt: beim Start, dann alle 15 min – nicht bei verborgener Seite; danach sofort
  {
    const s = await oeffne(p, [projekt(VORLAGE)], { vorher: () => { window.__weg = false;
      Object.defineProperty(Document.prototype, "hidden", { configurable: true, get() { return window.__weg; } });
      Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get() { return window.__weg ? "hidden" : "visible"; } }); } });
    p.eq("Takt: ein Abruf nach dem Start", s.an(ROH).length, 1);
    await s.zeit(STD);
    p.eq("Takt: in einer Stunde 4 weitere", s.an(ROH).length, 5);
    await s.js(() => { window.__weg = true; document.dispatchEvent(new Event("visibilitychange")); });
    await s.zeit(STD);
    p.eq("Takt: verborgen eine Stunde lang kein Abruf", s.an(ROH).length, 5);
    await s.js(() => { window.__weg = false; document.dispatchEvent(new Event("visibilitychange")); });
    await new Promise(r => setTimeout(r, 100)); await s.ruhe();   // die Abrufe beginnen erst nach dem Ereignis
    p.eq("Takt: wieder sichtbar – sofort gelesen", s.an(ROH).length, 6);
    await s.zu();
  }
  // die Uhr des Geräts wird zurückgestellt (ging vor): weiter alle 15 min lesen, nicht erst, wenn die alte Zeit wieder erreicht ist
  {
    const s = await oeffne(p, [projekt(VORLAGE)]);
    p.eq("Uhr zurück: ein Abruf nach dem Start", s.an(ROH).length, 1);
    await s.js(() => __uhr.springe(-2 * 3600e3));
    await s.zeit(50 * MIN);
    p.eq("Uhr um 2 h zurückgestellt: in 50 min 4 Abrufe (nicht erst nach 2 h)", s.an(ROH).length, 5);
    await s.js(() => __uhr.springe(-3600e3));
    await s.js(() => document.dispatchEvent(new Event("visibilitychange")));
    await s.ruhe();
    p.eq("Uhr zurück, Seite wieder sichtbar: sofort gelesen", s.an(ROH).length, 6);
    await s.zu();
  }

  // ---------- fremde Texte, unbekannte Reiter und Schlüssel, ungültige Zeitpunkte
  {
    const v = kopie();
    Object.assign(v.quellen["kino-germering"], { name: "Kino " + XSS, hinweis: XSS + " " + "lang ".repeat(40) });
    v.quellen.pr.reiter = "__proto__"; v.quellen.pollen.reiter = "Wetter"; v.quellen["ereignisse-eishockey"].reiter = "constructor";
    v.quellen["Bad Key"] = VORLAGE.quellen.pr; v.quellen["x".repeat(41)] = VORLAGE.quellen.pr; v.quellen.muster = { name: "Muster", grenze: { tag: 60.5 } };
    v.quellen.probe = { name: "Probe", reiter: null, grenze: { tag: 60 }, versuch: "2027-01-13 09:00:00Z", erfolg: "2027-02-30T10:00:00Z", ok: true };
    v.quellen.test = { name: "Testquelle", reiter: "pr", grenze: { tag: 60 }, versuch: "2027-01-13T09:00:00Z", erfolg: "2027-01-13T24:00:00Z", ok: false, fehler: "constructor" };
    const s = await oeffne(p, [projekt(v)], { hash: "haushalt" });
    const z = await zeilen(s);
    p.eq("fremde Texte: als Text gezeigt, nichts ausgeführt; Hinweis auf 120 Zeichen gekürzt", [z.some(x => x.includes("Kino " + XSS)), await s.js(() => !window.__xss && !document.querySelector('#datenstand img')),
      z.find(x => x.includes("Kino <img")).split(" | ")[2].length], [true, true, 120]);
    p.eq("ungültige Schlüssel und Grenzen übergangen, ungültige Zeitpunkte wie fehlend", [z.length, z.filter(x => / Probe | Testquelle /.test(x))],
      [17, ["rot | Testquelle | Abruf gescheitert | noch kein Stand", "offen | Probe |  | noch kein Stand"]]);
    p.eq("unbekannte Reiter: kein Fehler; „Stand“ nur für bekannte Reiter", await gelbe(s), ["pr-stand: Testquelle nicht aktuell"]);
    await s.gehe("start");
    p.eq("drei rote: Anzahl", await pille(s), ["3 Datenquellen nicht aktuell", "pill bad"]);
    await s.zu();
  }

  // ---------- Gleichlauf mit dem Selbsttest: dieselbe Stufe und Meldung wie scripts/datenstand.py (Zufallsfälle, fester Startwert)
  {
    let x = 20270113;
    const zufall = () => { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const eins = l => l[Math.floor(zufall() * l.length)];
    const ANKER = [Date.UTC(2027, 0, 13, 9, 30), Date.UTC(2027, 6, 13, 5, 59), Date.UTC(2027, 2, 28, 0, 30), Date.UTC(2027, 9, 31, 0, 30), Date.UTC(2027, 0, 12, 22, 30)];
    const GRENZEN = [{ tag: 60, nacht: 600, nacht_ab: 23, nacht_bis: 8 }, { tag: 60, nacht: 480, nacht_ab: 0, nacht_bis: 7 }, { tag: 1440 }, { tag: 11520 }, { tag: 30, nacht: 90, nacht_ab: 22, nacht_bis: 6 },
      { tag: 60, nacht: 120, nacht_ab: 5, nacht_bis: 5 }, { tag: 45, nacht: 200, nacht_ab: 1, nacht_bis: 24 }, { tag: 0 }, { tag: "60" }, { tag: true }, { tag: 60, nacht: 600 }, { tag: 60, nacht: 600, nacht_ab: 25, nacht_bis: 3 }, null, [60]];
    const zeit = j => eins([null, undefined, "x", 1736760000, "2027-01-13 09:00:00Z", "2027-02-30T10:00:00Z", "2027-01-13T24:00:00Z", "2027-1-13T9:00:00Z",
      ...Array.from({ length: 12 }, () => iso(j - Math.floor(zufall() * 3 * TAG) + Math.floor(zufall() * 60) * MIN * (zufall() < 0.1 ? -1 : 0)))]);
    const faelle = [];
    for (let i = 0; i < 700; i++) {
      const jetzt = eins(ANKER) + Math.floor((zufall() - 0.5) * 6 * STD / SEK) * SEK, e = { name: eins(["Bäder-Auslastung", "Pollenflug", "Musterquelle", "", 5]), grenze: eins(GRENZEN) };
      for (const [k, w] of [["versuch", zeit(jetzt)], ["erfolg", zeit(jetzt)], ["ok", eins([true, false, false, undefined, "false"])], ["fehler", eins(["netz", "http", "format", "leer", "zu_alt", "abbruch", "intern", "constructor", "neu", undefined, 5])],
        ["code", eins([503, 404, undefined, "503", true, 99, 100, 599, 600, 503.5, 1e21])], ["serie", eins([0, 1, 2, 3, undefined, "2", true, -1])]]) if (w !== undefined) e[k] = w;
      faelle.push({ jetzt, e: zufall() < 0.02 ? eins([null, [1], "x"]) : e });
    }
    // feste Fälle an den Rändern: HTTP-Codes, Serie im Nachtfenster
    for (const code of [99, 100, 599, 600, 503.5, 1e21]) faelle.push({ jetzt: ANKER[0], e: { name: "Musterquelle", grenze: { tag: 60 }, versuch: iso(ANKER[0] - 10 * MIN), erfolg: iso(ANKER[0] - 70 * MIN), ok: false, fehler: "http", code, serie: 1 } });
    for (const [g, fehler, serie, erfolg, jetzt] of NACHT_SERIE) faelle.push({ jetzt: Date.parse(jetzt), e: { name: "Musterquelle", grenze: g, versuch: jetzt, erfolg, ok: false, fehler, serie } });
    const DAUER = [0, 0.5, 59.9, 60, 61.5, 2879, 2880, 10080, 1e6];
    const tmp = mkdtempSync(join(tmpdir(), "datenstand-"));
    try {
      writeFileSync(join(tmp, "faelle.json"), JSON.stringify({ faelle, dauer: DAUER }));
      const py = `import json, sys
from datetime import datetime, timezone
sys.path.insert(0, "scripts")
import datenstand as d
v = json.load(open(sys.argv[1], encoding="utf-8"))
aus = []
for f in v["faelle"]:
    j = datetime.fromtimestamp(f["jetzt"] / 1000, timezone.utc)
    s = d.stufe(f["e"], j)
    aus.append([s, d.meldung(f["e"], j) if s else None])
print(json.dumps({"faelle": aus, "dauer": [d.dauer(m) for m in v["dauer"]]}, ensure_ascii=False))`;
      const r = spawnSync("python3", ["-c", py, join(tmp, "faelle.json")], { cwd: WURZEL, encoding: "utf8" });
      p.eq("Gleichlauf: scripts/datenstand.py lässt sich rechnen", [r.status, (r.stderr || "").trim().slice(0, 300)], [0, ""]);
      const soll = r.status === 0 ? JSON.parse(r.stdout) : { faelle: [], dauer: [] };
      const s = await p.seite({});
      const ist = await s.js((f, d) => ({ faelle: f.map(x => { const st = dsStufe(x.e, x.jetzt); return [st, st ? dsMeldung(x.e, x.jetzt) : null]; }), dauer: d.map(dsDauer) }), faelle, DAUER);
      const abw = faelle.map((f, i) => [f, ist.faelle[i], soll.faelle[i]]).filter(([, a, b]) => JSON.stringify(a) !== JSON.stringify(b));
      p.eq(`Gleichlauf: ${faelle.length} Fälle (700 zufällig, der Rest am Rand) – Stufe und Meldung wie im Selbsttest`, abw.slice(0, 3).map(([f, a, b]) => ({ jetzt: iso(f.jetzt), e: f.e, seite: a, selbsttest: b })), []);
      p.eq("Gleichlauf: alle Stufen kommen vor", [...new Set(ist.faelle.map(x => x[0]))].sort(), [null, "gelb", "gruen", "offen", "rot"].sort());
      p.eq("Gleichlauf: Dauer wie im Selbsttest", ist.dauer, soll.dauer);
      p.eq("Dauer laut Vertrag", ist.dauer, ["1 min", "1 min", "59 min", "1 h", "1 h", "47 h", "2 Tagen", "7 Tagen", "694 Tagen"]);
      await s.zu();
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
}
