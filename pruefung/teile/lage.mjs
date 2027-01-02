// Lage der Übersicht (js/app/lage.js, lageBerechnen): seltene Fälle direkt gerechnet – ihre S4 fällt aus, endet vorher, fährt als
// Ersatzverkehr oder fehlt, beide müssen gleichzeitig los, Zeitleiste bei Störung, Absenkung, Saugroboter, „Als Nächstes“.
// Die Kästen selbst prüfen start.mjs und s4.mjs; hier geht es um die Sätze. Namen, Zeiten und Fahrten sind erfunden.
import { fahrt } from "./s4.mjs";
import { REGELN, dienste, termine, GRUEN, FRUEH, SPAET } from "./dienst.mjs";

const MIN = 60e3, NAMEN = { du: "Alex", sie: "Kim" };
// rechnet im Browser; Rückgabe: der Kopf (lab, titel, sub, Farbe), die Kacheln und die Zeilen der Zeitleiste als Text
const rechne = (s, uhr, q) => s.js((uhr, q, regeln) => {
  Object.assign(RG, regeln); __uhr.springe(uhr - Date.now());
  const L = lageBerechnen(uhr, { deps: { frisch: true, ok: uhr }, hoGeladen: true, stoerung: s4Stoerung(q.zuege, [], q.alarm), ...q }), f = L.fokus;
  return { art: L.art, kopf: f ? [f.lab, f.titel, f.sub, f.kl] : null, kacheln: L.kacheln.map(x => [x.o, x.w, x.u].join(" | ")), leiste: L.kacheln.map(x => x.f && x.f.kurz).filter(Boolean),
    s4: L.s4z ? L.s4z.leer : null, zl: L.zeitleiste.map(x => [x.u, x.b, x.s].filter(Boolean).join(" | ")) };
}, uhr, q, REGELN);

export default async function (p) {
  const s = await p.seite({}), um = (h, m = 0) => p.UHR + (h * 60 + m - 630) * MIN;   // p.UHR: Mittwoch, 10:30 Uhr
  const cal = termine(um(7, 20), []), ho = { tage: {} }, ROT = { l: "rot", t: "S4 fällt aus", s: "Die nächsten Züge Richtung Innenstadt entfallen." };
  const ENDET = { l: "rot", t: "S4 fährt nicht bis Marienplatz", s: "Endstation: Pasing" }, GELB = { l: "gelb", t: "Störung auf der Stammstrecke", s: "Signalstörung" };

  // ---------- ihre S4 im Fenster am Morgen
  {
    const f = um(7, 20), frei = dienste(f, [[3, ...FRUEH]]), lage = (zuege, mehr = {}) => rechne(s, f, { priv: frei, cal, ho, namen: NAMEN, zuege: zuege.map(([m, o]) => fahrt(f, m, o)), ...mehr });
    let l = await lage([[6], [26], [46]]);
    p.eq("S4 pünktlich", [l.art, l.kopf, l.kacheln, l.zl], ["SIE_S4", ["S4 für Kim · gleich los", "Nächste S4 in **6 min**", "keine Störung", ""],
      ["S4 Ebersberg · 07:26 | 6′ | Gl. 2 · pünktlich", "S4 Ebersberg · 07:46 | 26′ | Gl. 2 · pünktlich", "S4 Ebersberg · 08:06 | 46′ | Gl. 2 · pünktlich"], []]);
    p.eq("… ohne Namen und ohne PIN", [(await lage([[6]], { namen: null })).kopf[0], (await lage([[6]], { priv: null, pin: true })).kopf[0]], ["Ihre S4 · gleich los", "S4 → Innenstadt · ab Aubing"]);
    l = await lage([[6], [26], [46, { destination: "Pasing" }]], { alarm: { l: "gelb", t: "Ab 08:06 nicht mehr bis Marienplatz", s: "Endstation: Pasing" } });
    p.eq("gelbe Ampel: steht im Kopf, die nächste fährt durch", [l.kopf, l.kacheln[2], l.leiste], [["S4 für Kim · Ab 08:06 nicht mehr bis Marienplatz", "Nächste S4 in **6 min**", "Endstation: Pasing", "wa"], "S4 Pasing · 08:06 | 46′ | Gl. 2 · nur bis Pasing", ["bis Pasing"]]);
    l = await lage([[6, { cancelled: true }], [26, { cancelled: true }], [46, { cancelled: true }]], { alarm: ROT });
    p.eq("alle fallen aus", [l.kopf, l.kacheln[0]], [["S4 für Kim gestört · S4 fällt aus", "Die nächsten S4 fallen aus", "07:26 fällt aus · 07:46 fällt aus", "rot"], "S4 Ebersberg · 07:26 | 6′ | fällt aus"]);
    l = await lage([[6, { destination: "Pasing" }], [26, { destination: "Pasing" }]], { alarm: ENDET });
    p.eq("keine fährt bis zum Marienplatz", [l.kopf, l.kacheln[0]], [["S4 für Kim gestört · S4 fährt nicht bis Marienplatz", "Nächste S4 in **6 min** · nur bis Pasing", "", "rot"], "S4 Pasing · 07:26 | 6′ | Gl. 2 · nur bis Pasing"]);
    l = await lage([[0, { sev: true }], [20, { sev: true }]], { alarm: { ...ENDET, s: "Ersatzverkehr statt S-Bahn" } });
    p.eq("Ersatzverkehr: heißt so (das Ziel bleibt die Endstation, kein „nur bis“)", [l.kopf[1], l.kacheln[0], l.leiste], ["S4 fährt **jetzt** · Ersatzverkehr statt S-Bahn", "S4 Ebersberg · 07:20 | 0′ | Gl. 2 · Ersatzverkehr", ["Ersatzverkehr", "Ersatzverkehr"]]);
    p.eq("keine Fahrt: Grund", [(await lage([])).kopf, (await lage([], { deps: { frisch: false, ok: f - 20 * MIN } })).kopf[1], (await lage([], { deps: { fehler: true } })).kopf[1], (await lage([], { deps: {} })).kopf[1]],
      [["S4 für Kim · gleich los", "Keine S4 in Sicht", "", ""], "Abfahrten gerade nicht abrufbar", "Abfahrten gerade nicht abrufbar", "Lade Abfahrten …"]);
    l = await lage([[6, { delayInMinutes: 12 }], [16, { cancelled: true }], [26], [36, { cancelled: true }]]);
    p.eq("Verspätung und Ausfall: der Ausfall ohne Kachel steht im Satz", l.kopf, ["S4 für Kim gestört · S4 fällt aus", "Nächste S4 in **18 min**", "Verspätungen bis 12 min · 07:56 fällt aus", "rot"]);
  }

  // ---------- beide müssen gleichzeitig los
  {
    const b = um(7, 30), los = dienste(b, [[0, "Früh A", "08:50", "15:10"]]), lage = (zuege, mehr = {}, uhr = b) => rechne(s, uhr, { priv: los, cal, ho, namen: NAMEN, zuege: zuege.map(([m, o]) => fahrt(uhr, m, o)), ...mehr });
    let l = await lage([[6], [26], [46]]);
    p.eq("beide: Auto und S4", [l.art, l.kopf, l.kacheln], ["BEIDE", ["Ihr müsst beide los", "Alex in **20 min** · Kim in **6 min**", "Auto ca. 35 min · S4 ohne Störung", "wa"],
      ["Alex · Auto | 20′ | losfahren 07:50 · an 08:25", "S4 Ebersberg · 07:36 | 6′ | Gl. 2 · pünktlich", "S4 Ebersberg · 07:56 | 26′ | Gl. 2 · pünktlich · auch 08:16"]]);
    l = await lage([[6, { cancelled: true }], [16, { destination: "Pasing" }], [26], [36]]);
    p.eq("beide: passend erst die dritte – die übersprungene steht dabei", [l.kopf[0], l.kopf[1], l.kopf[2], l.kacheln.slice(1)], ["Ihr müsst beide los · S4 gestört", "Alex in **20 min** · Kim in **26 min**", "Auto ca. 35 min · S4 fällt aus",
      ["S4 Ebersberg · 07:36 | 6′ | fällt aus", "S4 Ebersberg · 07:56 | 26′ | Gl. 2 · pünktlich · auch 07:46 nur bis Pasing"]]);
    l = await lage([[6, { cancelled: true }], [16, { sev: true }], [26]]);
    p.eq("… auch bei Ersatzverkehr", l.kacheln[2], "S4 Ebersberg · 07:56 | 26′ | Gl. 2 · pünktlich · auch 07:46 Ersatzverkehr");
    const titel = async (z, m, u) => (await lage(z, m, u)).kopf[1];
    p.eq("beide: keine fährt durch", [await titel([[6, { destination: "Pasing" }]], { alarm: ENDET }), await titel([[6, { sev: true }]], { namen: null }), await titel([], { deps: {} })],
      ["Alex in **20 min** · Kim – S4 nur bis Pasing", "Du in **20 min** · sie – Ersatzverkehr statt S-Bahn", "Alex in **20 min** · Kim – S4 unklar"]);
    p.eq("beide: Hinweis der Ampel · jetzt", [(await lage([[6]], { alarm: GELB })).kopf[2], (await lage([[0]], {}, um(7, 50))).kopf.slice(1)], ["Auto ca. 35 min · Störung auf der Stammstrecke", ["Alex **jetzt** · Kim **jetzt**", "Auto ca. 35 min · S4 ohne Störung", "rot"]]);
  }

  // ---------- vor ihrem Fenster: Zeitleiste
  {
    const v = um(6, 40), frei = dienste(v, [[3, ...FRUEH]]), zl = async (zuege, mehr = {}, uhr = v) => (await rechne(s, uhr, { priv: frei, cal, ho, namen: NAMEN, zuege: zuege.map(([m, o]) => fahrt(uhr, m, o)), ...mehr })).zl;
    const bus = [{ linie: "X99", halt: "Musterweg", ab: [{ ziel: "Beispielplatz", t: v + 5 * MIN }, { ziel: "Beispielplatz", t: v + 15 * MIN }] }];
    p.eq("Störung: Grund, Bus und die einzelnen Fahrten nach der Uhrzeit", await zl([[6, { cancelled: true }], [26, { delayInMinutes: 14 }], [46, { destination: "Pasing" }]], { bus }),
      ["läuft | für Kim · **Störung** | S4 fällt aus · 06:46 fällt aus · Verspätungen bis 14 min", "06:45 | Alternative: Bus X99 → Beispielplatz | ab Musterweg · in 5 min · danach 06:55", "06:46 | S4 Ebersberg | fällt aus",
        "07:20 | S4 Ebersberg · ^^+14 (plan 07:06)^^ | in 40 min", "07:26 | S4 Pasing | in 46 min · nicht bis Marienplatz"]);
    p.eq("… ohne Namen, mit Ersatzverkehr", await zl([[6, { cancelled: true }], [26, { sev: true }]], { namen: null }), ["läuft | für sie · **Störung** | S4 fällt aus · 06:46 fällt aus", "06:46 | S4 Ebersberg | fällt aus", "07:06 | S4 Ebersberg | in 26 min · Ersatzverkehr"]);
    p.eq("ohne Störung: eine Zeile mit den Fahrten im Fenster", [await zl([[6], [36], [56]]), await zl([[46]], { alarm: GELB }, um(6, 20))], [["07:05 | für Kim ab 7:05 Uhr | 07:16 · 07:36 · keine Störung"], ["07:05 | für Kim ab 7:05 Uhr | 07:06 · Störung auf der Stammstrecke"]]);
  }

  // ---------- Tag: „Als Nächstes“, Absenkung, Saugroboter
  {
    const t = um(12, 50), spaet = dienste(t, [[0, ...SPAET]]), frei = dienste(t, [[3, ...FRUEH]]), abs = (von, bis, art = "aussen") => ({ von: t + von * MIN, bis: t + bis * MIN, art });
    const lage = (q, uhr = t) => rechne(s, uhr, { priv: spaet, cal, ho, namen: NAMEN, zuege: [], ...q });
    let l = await lage({ abs: { aktiv: abs(-60, 180), naechste: abs(300, 400) }, sauger: { laeuft: true } }, um(13, 35));
    p.eq("unterwegs: Dienstbeginn statt Losfahren; Absenkung und Saugroboter laufen", [l.art, l.kopf, l.s4, l.zl], ["TAG", ["Als Nächstes", "Alex: Dienstbeginn in **7 min**", "Spätdienst 13:42–21:56", ""], "keine Abfahrt in Sicht",
      ["läuft | Heizung 18° bis 15:50 | beide außer Haus · „Wir sind da“ unter Steuern", "läuft | Saugroboter-Automatik | ihr seid beide außer Haus", "17:50 | Heizung 18° bis 19:30 | beide außer Haus"]]);
    l = await lage({ abs: { aktiv: null, naechste: abs(90, 200) }, sauger: { geplant: { von: t + 95 * MIN, bis: t + 190 * MIN } } });
    p.eq("Losfahren überfällig; Absenkung und Saugroboter kommen noch", [l.kopf, l.zl], [["Gleich los · Spätdienst 13:42", "**Jetzt losfahren!**", "ca. um 12:42", "rot"], ["14:20 | Heizung 18° bis 16:10 | beide außer Haus", "14:25 | Saugroboter startet | Automatik · wenn ihr beide außer Haus seid"]]);
    p.eq("Saugroboter: Startzeit schon vorbei, aber noch im Fenster", (await lage({ sauger: { geplant: { von: t - 5 * MIN, bis: t + 60 * MIN } } })).zl, ["gleich | Saugroboter startet | Automatik · wenn ihr beide außer Haus seid"]);
    p.eq("Abwesenheit über mehrere Tage", (await lage({ priv: frei, abs: { aktiv: abs(-60, 3 * 1440, "abwesend"), naechste: null } })).zl, ["läuft | Abwesend – Heizung 18° bis Sa 16.01. 12:50 | alle Räume · „Wir sind da“ unter Steuern"]);
    p.eq("… erst später am Tag", (await lage({ priv: frei, abs: { aktiv: null, naechste: abs(60, 1440, "abwesend") } })).zl, ["13:50 | Abwesend – Heizung 18° bis morgen 12:50 | alle Räume"]);
    l = await lage({ besuch: true, priv: null, abs: { aktiv: abs(-60, 180), naechste: abs(300, 400) }, sauger: { laeuft: true }, cal: termine(t, [[0, "Urlaub", null, null, GRUEN], [0, "Probe", "16:00", "17:00"]]) });
    p.eq("Besuch: Absenkung ohne Grund, kein Saugroboter, kein Urlaub", l.zl, ["läuft | Heizung 18° bis 15:50 | „Wir sind da“ unter Steuern", "16:00 | Probe | bis 17:00", "17:50 | Heizung 18° bis 19:30"]);
  }
  await s.zu();
}
