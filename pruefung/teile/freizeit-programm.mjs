// Reiter „Freizeit“, Teil Programm: die Chips „Kino-Events“ und „Bergson“ im Kino-Kasten, Merkliste-Treffer daraus (Freizeit und
// Übersicht), Ausfälle, stündliches Nachladen, Mitternacht, Größen – alle Daten erfunden.
// data/programm.json hat die Form, die scripts/fetch_programm.py schreibt: {stand, quellen, kinoevents [{id, titel, ort, url,
// termine [{tag, zeiten}]}], bergson [{id, titel, unter, tag, von, bis, ort, rubriken, url, karten, hinweis}]}. Veranstaltungen gibt es nicht.
import { datei, berlinTag, tagPlus } from "../welt.mjs";

const MIN = 60e3, STD = 3600e3, TAG = 864e5;
const iso = t => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");
const XSS = "<img src=x onerror=alert(1)>";
const LANG = "Die außergewöhnlich lange Nacht der offenen Stellwerke mit Führungen, Musik, Lesungen und einem Sonderzug von Geltendorf nach Ebersberg";

// Programm rund um den Zeitpunkt uhr (heute = Tag 0; Mittwoch, 13.1.2027 in der Vorgabe)
function programm(uhr, { stand = uhr - 2 * STD, quellen = { kinoevents: { ok: true, anzahl: 4 }, bergson: { ok: true, anzahl: 14 } }, kino = [], berg = [] } = {}) {
  const d = n => tagPlus(berlinTag(uhr), n);
  const ke = (id, titel, termine, o = {}) => ({ id: "mat:/mm/events/detail/" + id, titel, ort: "Mathäser Filmpalast", url: "https://www.example.com/k/" + id, termine, ...o });
  const bg = (id, titel, tag, von, bis, o = {}) => ({ id: "bg:/event/" + id, titel, unter: "", tag, von, bis, ort: "", rubriken: [], url: "https://www.example.com/b/" + id, karten: "", hinweis: "", ...o });
  return { stand: iso(stand), quellen, kinoevents: [
    ke("filmnacht", "Lange Filmnacht der Stellwerke", [{ tag: d(-1), zeiten: ["20:00"] }, { tag: d(0), zeiten: ["20:15"] }, { tag: d(1), zeiten: ["18:00", "21:30"] },
      { tag: d(2), zeiten: ["10:00", "12:00", "14:00", "16:00"] }, { tag: d(3), zeiten: ["19:00"] }, { tag: d(4), zeiten: [] }, { tag: d(5), zeiten: ["20:00"] }]),
    ke("sneak", "Sneak Preview", []),
    ke("vorbei", "Vergangene Schau", [{ tag: d(-2), zeiten: ["19:00"] }]),
    ke("fremd", XSS + " & Co.", [{ tag: d(1), zeiten: ["9:30", "17:00", 5] }], { url: "javascript:alert(1)", ort: "<b>Saal</b>" }),
    null, { titel: 5 }, { titel: "Kaputte Termine", termine: [null, { tag: "morgen", zeiten: [] }, { tag: 7 }] }, { titel: "Termine als Text", termine: "bald" },
    ...kino.map(([id, titel, termine, o]) => ke(id, titel, termine, o)),
  ], bergson: [
    bg("gestern", "Gestern im Atrium", d(-1), "19:00", "21:00"),
    bg("yoga", "Morgenyoga", d(0), "09:00", "10:00", { ort: "Loft", rubriken: ["Yoga"] }),
    bg("kartografen-1", "Abend der Kartografen", d(0), "19:30", "22:00", { unter: "Konzert mit Gästen", ort: "Elektra Tonquartier", rubriken: ["Jazz", "Pop"], hinweis: "Nur noch wenige Tickets verfügbar" }),
    bg("lesung", "Lesung im Salon", d(0), "20:00", "", { ort: "Salon", url: "", karten: "https://tickets.example.com/l/1", hinweis: "Ausverkauft" }),
    bg("falsch", "Falsche Zeit", d(1), "7 Uhr", 5, { rubriken: "Jazz", ort: 9 }),
    bg("fremd", XSS, d(2), "", "", { unter: "<u>Untertitel</u>", ort: "<b>Halle</b>", rubriken: ["<i>x</i>", 5], url: "javascript:alert(1)", hinweis: "Zusatzvorstellung am Nachmittag mit Überlänge und mehr" }),
    bg("kartografen-2", "Abend der Kartografen", d(2), "19:30", "22:00", { unter: "Konzert mit Gästen", ort: "Elektra Tonquartier", rubriken: ["Jazz", "Pop"] }),
    bg("nacht", "Lange Nacht", d(3), "23:00", "02:00", { ort: "Bergson Kunstkraftwerk, Atrium" }),
    bg("februar", "Februarkonzert", "2027-02-05", "20:00", "22:00"), bg("maerz", "Märzmatinee", "2027-03-01", "11:00", "13:00"),
    bg("april", "Aprilscherz", "2027-04-01", "19:00", "20:00"), bg("mai", "Maitanz", "2027-05-01", "18:00", "23:00"),
    bg("sommerfest", "Sommerfest der Kartografen", "2027-06-10", "16:00", "23:00"), bg("juli", "Julikonzert", "2027-07-01", "20:00", "22:00"),
    null, { titel: "Ohne Tag" }, { titel: "Falscher Tag", tag: "13.01.2027" }, { titel: 7, tag: d(1) },
    ...berg.map(([id, titel, tag, von, bis, o]) => bg(id, titel, tag, von, bis, o)),
  ] };
}
const KINO_LEER = [/^https:\/\/kntkapi\.apps\.stroeermb\.de\/api\/cinema\/\d+\/$/, { name: "Kino", movies: [], showtimes: [] }];
// was die Liste zeigt: „Datum | Titel [Treffer] [vorbei] | Etiketten | Untertitel / Angaben“
const zeilen = (s, wo = "#films") => s.js(w => [...document.querySelectorAll(w + " .pz")].map(e => [e.querySelector(".date").textContent.replace(/\s+/g, " ").trim(),
  e.querySelector("a").textContent + (e.classList.contains("hit") ? " [Treffer]" : "") + (e.classList.contains("past") ? " [vorbei]" : ""),
  [...e.querySelectorAll(".tag")].map(t => t.textContent).join(","), [...e.querySelectorAll(".pz-u, .muted")].map(m => m.textContent.replace(/\s+/g, " ").trim()).join(" / ")].join(" | ")), wo);
const titel = s => s.js(() => [...document.querySelectorAll("#films .pz a")].map(a => a.textContent));
const chips = (s, wo) => s.js(w => [...document.querySelectorAll(w + " .chip")].map(c => c.textContent + (c.getAttribute("aria-pressed") === "true" ? " ✓" : "")), wo);
const kopf = s => s.js(() => document.querySelector("#films .prog-stand")?.textContent.replace(/\s+/g, " ").trim() ?? null);
const leer = s => s.js(() => document.querySelector("#films .empty")?.textContent ?? null);
const wahl = (s, c) => s.tippe(`#cinema-pick .chip[data-c="${c}"]`);
const monat = (s, m) => s.tippe(`#day-pick .chip[data-m="${m}"]`);
const da = s => s.warte(() => document.querySelector("#films .pz") || (document.querySelector("#films .empty") && !/Lade/.test(document.querySelector("#films").textContent)), { was: "Programm gezeichnet" });
const links = (s, wo = "#films") => s.js(w => [...document.querySelectorAll(w + " .pz a")].map(a => `${a.getAttribute("href")} ${a.target} ${a.rel}`), wo);
const ragt = s => s.js(() => {
  const w = innerWidth, l = [];
  if (document.documentElement.scrollWidth > w) l.push("Seite " + document.documentElement.scrollWidth);
  for (const e of document.querySelectorAll('section[data-seite="freizeit"] .box, section[data-seite="freizeit"] .spalte')) if (e.offsetParent && e.scrollWidth > e.clientWidth + 1) l.push((e.id || e.className) + " rollt quer");
  for (const e of document.querySelectorAll("#cinema-pick .chip, #day-pick .chip, #films .pz, #films .pz a, #films .muted, #films .pz-u, #films .tag, #kw-hits .pz, #kw-hits .muted")) {
    const b = e.getBoundingClientRect(); if (b.width && (b.left < -0.5 || b.right > w + 0.5)) l.push((e.id || e.className) + " „" + e.textContent.slice(0, 20) + "“ " + Math.round(b.left) + "–" + Math.round(b.right)); }
  return l;
});

export default async function (p) {
  const U = p.UHR;                                   // Mittwoch, 13.1.2027, 10:30 Uhr

  // ---------- Kino-Events und Bergson als Chips neben den Kinos (Wandtablett)
  {
    const s = await p.seite({ hash: "freizeit", speicher: { keywords: [] }, quellen: [datei("programm", () => programm(U)), KINO_LEER] });
    await s.warte(() => document.querySelector("#films .empty"), { was: "Kino gezeichnet" });
    p.eq("Chips: Kinos, Kino-Events und Bergson; Germering vorgewählt", await chips(s, "#cinema-pick"), ["Cineplex Germering ✓", "Mathäser", "Kino-Events", "Bergson"]);
    p.eq("Events-Kasten gibt es nicht mehr", await s.js(() => [!!document.querySelector("#ev-box, #ev-list, #ev-filter"), document.querySelector('section[data-seite="freizeit"] h2').textContent]), [false, "Freizeit Kino · Bergson · Merkliste"]);

    await wahl(s, "kinoevents"); await da(s);
    p.eq("Kino-Events: gewählt und gemerkt, keine Spieltage-Leiste", [await chips(s, "#cinema-pick"), await s.js(() => [localStorage.getItem("cinema"), document.querySelector("#day-pick").children.length])],
      [["Cineplex Germering", "Mathäser", "Kino-Events ✓", "Bergson"], ['"kinoevents"', 0]]);
    p.eq("Kino-Events: Quelle verlinkt, Stand", [await kopf(s), await s.js(() => { const a = document.querySelector("#films .prog-stand a"); return `${a.getAttribute("href")} ${a.target} ${a.rel}`; })],
      ["Programm laut mathaeser.de · Stand 13.01., 08:30", "https://www.mathaeser.de/mm/events _blank noopener noreferrer"]);
    p.eq("Kino-Events: erster kommender Tag links, je Tag die Zeiten (viele kurz), höchstens 4 Tage; ohne Termine „offen“; Vergangenes und Bruchstücke fehlen; Fremdtext wörtlich", await zeilen(s), [
      "13Jan | Lange Filmnacht der Stellwerke |  | Mi 13.01. 20:15 · Do 14.01. 18:00, 21:30 · Fr 15.01. ab 10:00 (4×) · Sa 16.01. 19:00 · +2 weitere Tage",
      "offen | Sneak Preview |  | Termine beim Kino",
      `14Jan | ${XSS} & Co. |  | Do 14.01. 17:00`,
      "offen | Kaputte Termine |  | Termine beim Kino",
      "offen | Termine als Text |  | Termine beim Kino",
    ]);
    p.eq("Kino-Events: Links nur zu http(s), sonst „#“; neues Fenster ohne Rückbezug", await links(s),
      ["https://www.example.com/k/filmnacht _blank noopener noreferrer", "https://www.example.com/k/sneak _blank noopener noreferrer", "# _blank noopener noreferrer", "# _blank noopener noreferrer", "# _blank noopener noreferrer"]);
    p.eq("aus fremdem Text entsteht kein Element", await s.js(() => document.querySelectorAll("#films [onerror], #films img, #films a *, #films .pz .muted *, #films .pz-u *, #kw-hits img").length), 0);
    p.wahr("Tippfläche eines Titels mindestens 40 px hoch", await s.js(() => { const a = document.querySelector("#films .pz a"); return a.getBoundingClientRect().height + 24 >= 40 && getComputedStyle(a, "::after").position === "absolute"; }));

    await wahl(s, "bergson"); await da(s);
    p.eq("Bergson: Monate als Chips (die nächsten fünf, dann „Später“), der laufende vorgewählt", await chips(s, "#day-pick"), ["Januar ✓", "Februar", "März", "April", "Mai", "Später"]);
    p.eq("Bergson: Quelle verlinkt, Stand", [await kopf(s), await s.js(() => document.querySelector("#films .prog-stand a").getAttribute("href"))], ["Programm laut bergson.com · Stand 13.01., 08:30", "https://bergson.com/programm"]);
    p.eq("Bergson Januar: Tag und Wochentag nur in der ersten Zeile des Tages, Vorbei gedämpft, Hinweise als Etikett, Untertitel, Zeit, Ort, Rubriken; Gestern und Bruchstücke fehlen", await zeilen(s), [
      "13Mi | Morgenyoga [vorbei] |  | 09:00–10:00 · Loft · Yoga",
      " | Abend der Kartografen | wenige Tickets | Konzert mit Gästen / 19:30–22:00 · Elektra Tonquartier · Jazz, Pop",
      " | Lesung im Salon | ausverkauft | 20:00 Uhr · Salon",
      "14Do | Falsche Zeit |  | ",
      `15Fr | ${XSS} | Zusatzvorstellung am Nachmitta | <u>Untertitel</u> / <b>Halle</b> · <i>x</i>`,
      " | Abend der Kartografen |  | Konzert mit Gästen / 19:30–22:00 · Elektra Tonquartier · Jazz, Pop",
      "16Sa | Lange Nacht |  | 23:00–02:00 · Bergson Kunstkraftwerk, Atrium",
    ]);
    p.eq("Bergson: Link zur Seite des Termins, sonst zu den Karten, Unsicheres wird „#“", (await links(s)).map(l => l.split(" ")[0]),
      ["https://www.example.com/b/yoga", "https://www.example.com/b/kartografen-1", "https://tickets.example.com/l/1", "https://www.example.com/b/falsch", "#", "https://www.example.com/b/kartografen-2", "https://www.example.com/b/nacht"]);
    await monat(s, "2027-03");
    p.eq("Bergson: Monat wechseln", [await chips(s, "#day-pick"), await zeilen(s)], [["Januar", "Februar", "März ✓", "April", "Mai", "Später"], ["1Mo | Märzmatinee |  | 11:00–13:00"]]);
    await monat(s, "spaeter");
    p.eq("Bergson „Später“: alle weiteren Monate, links Tag und Monat", await zeilen(s), ["10Jun | Sommerfest der Kartografen |  | 16:00–23:00", "1Jul | Julikonzert |  | 20:00–22:00"]);
    await s.neuLaden(); await da(s);
    p.eq("Neuladen: Bergson bleibt gewählt (Monat beginnt wieder beim laufenden)", [await chips(s, "#cinema-pick"), (await chips(s, "#day-pick"))[0]], [["Cineplex Germering", "Mathäser", "Kino-Events", "Bergson ✓"], "Januar ✓"]);
    await wahl(s, "1081"); await da(s);
    p.eq("zurück zu einem Kino: dessen Programm (hier leer), Monats-Chips weg", [await leer(s), await chips(s, "#day-pick")], ["Programm gerade nicht verfügbar. Die Quelle kino.de liefert für das Kino zurzeit keine Vorstellungen – deshalb fehlen hier Programm und Preise. Das aktuelle Programm steht beim Kino selbst: mathaeser.de.", []]);
    p.eq("Abrufe: das Programm einmal je Laden der Seite, nichts an fremde Rechner", [s.an("data/programm.json").length, s.an("example.com").length, s.an("bergson.com").length, s.an("mathaeser.de").length], [2, 0, 0, 0]);
    await s.zu();
  }

  // ---------- Merkliste: Treffer aus Kino-Events und Bergson, je Titel einer, nach Datum; Tipp öffnet Chip und Monat
  {
    const s = await p.seite({ hash: "freizeit", speicher: { keywords: ["kartografen", "Filmnacht"] }, quellen: [datei("programm", () => programm(U)), KINO_LEER] });
    await s.warte(() => document.querySelectorAll("#kw-hits .pz").length >= 3, { was: "Treffer" });
    p.eq("Merkliste: je Titel ein Treffer (nächster Termin, weitere Tage), nach Datum und Uhrzeit", await zeilen(s, "#kw-hits"), [
      "13Jan | Abend der Kartografen [Treffer] |  | Bergson · Elektra Tonquartier · 19:30 · +1 weiterer Tag",
      "13Jan | Lange Filmnacht der Stellwerke [Treffer] |  | Mathäser Filmpalast · 20:15 · +5 weitere Tage",
      "10Jun | Sommerfest der Kartografen [Treffer] |  | Bergson · 16:00",
    ]);
    p.eq("Merkliste: Zahl am Symbol „Freizeit“", await s.js(() => [document.querySelector("#nav-freizeit").dataset.n, document.querySelector("#nav-freizeit").getAttribute("aria-label")]), ["3", "Freizeit – 3 Treffer der Merkliste"]);
    await s.tippe('#kw-hits a[data-m="2027-06"]'); await da(s);
    p.eq("Tipp auf einen Treffer im Juni: Bergson, „Später“, der Termin hervorgehoben", [await chips(s, "#cinema-pick"), (await chips(s, "#day-pick")).at(-1), (await zeilen(s))[0], await s.js(() => location.hash)],
      [["Cineplex Germering", "Mathäser", "Kino-Events", "Bergson ✓"], "Später ✓", "10Jun | Sommerfest der Kartografen [Treffer] |  | 16:00–23:00", "#freizeit"]);
    await s.tippe('#kw-hits a[data-c="kinoevents"]'); await da(s);
    p.eq("Tipp auf den Kino-Event-Treffer: Kino-Events, Treffer hervorgehoben", [(await chips(s, "#cinema-pick"))[2], (await titel(s)).length, (await zeilen(s))[0].split(" | ")[1]], ["Kino-Events ✓", 5, "Lange Filmnacht der Stellwerke [Treffer]"]);
    await s.tippe('#kw-hits a[data-c="bergson"][data-m="2027-01"]'); await da(s);
    p.eq("Tipp auf den Treffer im Januar: Bergson Januar, beide Termine hervorgehoben", [(await chips(s, "#day-pick"))[0], (await zeilen(s)).filter(z => z.includes("[Treffer]")).length], ["Januar ✓", 2]);
    await s.tippe("#kw-list .chip:nth-child(1) button");
    p.eq("Stichwort entfernt: Treffer und Hervorhebung weg, sofort", [(await zeilen(s, "#kw-hits")).length, (await zeilen(s)).filter(z => z.includes("[Treffer]")).length, await s.js(() => document.querySelector("#nav-freizeit").dataset.n)], [1, 0, "1"]);
    await s.schreibe("#kw-input", "Märzmatinee"); await s.tippe("#kw-form button");
    p.eq("Stichwort dazu: neuer Treffer erscheint", (await zeilen(s, "#kw-hits")).map(z => z.split(" | ")[1]), ["Lange Filmnacht der Stellwerke [Treffer]", "Märzmatinee [Treffer]"]);
    await s.zu();
  }

  // ---------- Übersicht: Merkliste-Treffer aus dem Programm (ohne PIN)
  {
    const s = await p.seite({ speicher: { keywords: ["Filmnacht", "Kartografen", "Lange Nacht"] }, quellen: [datei("programm", () => programm(U)), KINO_LEER] });
    await s.warte(() => typeof lageDaten === "function" && lageDaten().kino.length, { was: "Programm geladen" });
    p.eq("Übersicht-Daten: Kino heute (mit Kino-Events), Bergson heute, als Nächstes, nächste Tage", await s.js(() => { const q = lageDaten(), z = t => t ? fmtT(t) : "–";
      return [q.kino.map(x => z(x.t) + " " + x.titel + " · " + x.kino), q.programm.map(x => z(x.t) + " " + x.titel + " · " + x.ort), q.progNext && [q.progNext.titel, q.progNext.start, z(q.progNext.t), q.progNext.ort],
        Object.entries(q.merk).map(([d, l]) => d + ": " + l.map(x => z(x.t) + " " + x.art + " " + x.titel).join(", "))]; }), [
      ["20:15 Lange Filmnacht der Stellwerke · Mathäser Filmpalast"], ["19:30 Abend der Kartografen · Bergson · Elektra Tonquartier"],
      ["Abend der Kartografen", "2027-01-13", "19:30", "Bergson · Elektra Tonquartier"],
      ["2027-01-14: 18:00 kino Lange Filmnacht der Stellwerke, 21:30 kino Lange Filmnacht der Stellwerke",
        "2027-01-15: 10:00 kino Lange Filmnacht der Stellwerke, 12:00 kino Lange Filmnacht der Stellwerke, 14:00 kino Lange Filmnacht der Stellwerke, 16:00 kino Lange Filmnacht der Stellwerke, 19:30 event Abend der Kartografen",
        "2027-01-16: 19:00 kino Lange Filmnacht der Stellwerke, 23:00 event Lange Nacht", "2027-01-17: – kino Lange Filmnacht der Stellwerke", "2027-01-18: 20:00 kino Lange Filmnacht der Stellwerke"]]);
    await s.zeit(7.5 * STD + 5 * MIN); await s.gehe("start");          // 18:05 Uhr: „Abend“
    await s.warte(() => /Merkliste/.test(document.querySelector("#fokus .lab")?.textContent || ""), { was: "Fokus Abend" });
    p.eq("18 Uhr: Fokus nennt das Kino-Event heute, die Zeitleiste auch das Bergson", [await s.js(() => [document.querySelector("#fokus .lab").textContent, document.querySelector("#fokus h1").textContent.replace(/\s+/g, " ").trim(), document.querySelector("#fokus .sub").textContent]),
      await s.js(() => [...document.querySelectorAll("#zeitleiste .e")].map(e => e.textContent).filter(t => /Kartografen|Filmnacht/.test(t))
        .map(t => [t.match(/^(\d\d:\d\d)(Abend der Kartografen|Lange Filmnacht der Stellwerke)/)?.slice(1).join(" "), /Merkliste/.test(t), /Bergson · Elektra Tonquartier|Mathäser Filmpalast/.test(t)].join(" | ")))],
      [["Heute Abend · Merkliste", "Lange Filmnacht der Stellwerke um 20:15", "Mathäser Filmpalast"], ["19:30 Abend der Kartografen | true | true", "20:15 Lange Filmnacht der Stellwerke | true | true"]]);
    p.wahr("Nächste Tage: Treffer stehen bei ihrem Tag", await s.js(() => /Abend der Kartografen/.test(document.querySelector("#tageskarten").textContent)));
    await s.zu();
  }
  {
    const s = await p.seite({ uhr: U + 7.5 * STD, speicher: { keywords: ["Lange Nacht"] }, quellen: [datei("programm", () => programm(U)), KINO_LEER] });
    await s.warte(() => /Merkliste/.test(document.querySelector("#fokus .lab")?.textContent || ""), { was: "Fokus Abend" });
    p.eq("18 Uhr ohne Kino-Treffer: Fokus nennt den nächsten Treffer im Programm (Tag, Uhrzeit, Ort)", await s.js(() => [document.querySelector("#fokus .lab").textContent, document.querySelector("#fokus h1").textContent.trim(), document.querySelector("#fokus .sub").textContent]),
      ["Merkliste · demnächst", "Lange Nacht", "Sa 16.01. 23:00 · Bergson Kunstkraftwerk, Atrium"]);
    await s.zu();
  }

  // ---------- leer, fehlend, kaputt, Ausfall, veraltet, Quelle gestört
  for (const [name, antwort, soll] of [
    ["Programm: leere Listen", { stand: iso(U), quellen: {}, kinoevents: [], bergson: [] }, "Keine kommenden Termine."],
    ["Programm: Datei fehlt", { status: 404, text: "fehlt" }, "Programm nicht abrufbar (404)."],
    ["Programm: unerwartete Form", { stand: iso(U), kinoevents: "nein", bergson: [] }, "Programm nicht abrufbar (unerwartete Antwort)."],
    ["Programm: Liste statt Objekt", [1, 2], "Programm nicht abrufbar (unerwartete Antwort)."],
    ["Programm: keine Verbindung", "aus", "Programm nicht abrufbar (keine Verbindung)."],
  ]) {
    const s = await p.seite({ hash: "freizeit", speicher: { cinema: '"bergson"' }, quellen: [datei("programm", antwort), KINO_LEER] });
    await da(s);
    p.eq(name + " (Bergson)", [await leer(s), await chips(s, "#day-pick")], [soll, []]);
    await wahl(s, "kinoevents"); await da(s);
    p.eq(name + " (Kino-Events)", await leer(s), soll);
    p.eq(name + ": Merkliste ohne Treffer daraus", await s.text("#kw-hits"), "Aktuell keine Treffer. Die Liste wird mehrmals täglich aktualisiert.");
    await s.zu();
  }
  {
    const s = await p.seite({ hash: "freizeit", speicher: { cinema: '"bergson"' }, quellen: [KINO_LEER,
      datei("programm", () => programm(U, { stand: U - 2 * TAG, quellen: { kinoevents: { ok: true, anzahl: 4 }, bergson: { ok: false, fehler: "HTTP Error 500" } } }))] });
    await da(s);
    p.eq("alte Datei, Bergson gestört: Stand warnt", [await kopf(s), await s.js(() => document.querySelector("#films .prog-stand").classList.contains("alt"))], ["Programm laut bergson.com · Stand 11.01., 10:30 · veraltet · Quelle gerade gestört", true]);
    await wahl(s, "kinoevents"); await da(s);
    p.eq("… bei den Kino-Events nur „veraltet“", await kopf(s), "Programm laut mathaeser.de · Stand 11.01., 10:30 · veraltet");
    await s.zu();
  }

  // ---------- stündlich neu; Ausfall und kaputte Datei lassen das alte Programm stehen
  {
    let was = "alt";
    const s = await p.seite({ hash: "freizeit", speicher: { cinema: '"bergson"' }, quellen: [KINO_LEER, datei("programm", () => was === "aus" ? "aus" : was === "kaputt" ? { bergson: 5 } :
      programm(U, was === "neu" ? { stand: U + 50 * MIN, berg: [["frisch", "Frisch dazugekommen", tagPlus(berlinTag(U), 1), "18:00", "19:00"]] } : {}))] });
    await da(s);
    const vorher = (await titel(s)).length;
    was = "neu"; await s.zeit(STD); await s.gehe("freizeit");
    p.eq("nach einer Stunde: neue Datei geladen (neuer Termin, neuer Stand)", [(await titel(s)).length - vorher, (await titel(s)).includes("Frisch dazugekommen"), await kopf(s), s.an("data/programm.json").length],
      [1, true, "Programm laut bergson.com · Stand 13.01., 11:20", 2]);
    was = "aus"; await s.zeit(STD); await s.gehe("freizeit");
    p.eq("Ausfall beim Nachladen: Programm bleibt, Stand sagt es", [(await titel(s)).length - vorher, await kopf(s)], [1, "Programm laut bergson.com · Stand 13.01., 11:20 · nicht neu geladen"]);
    was = "kaputt"; await s.zeit(STD); await s.gehe("freizeit");
    p.eq("kaputte Datei beim Nachladen: Programm bleibt", [(await titel(s)).length - vorher, s.an("data/programm.json").length > 4], [1, true]);
    await s.zu();
  }

  // ---------- Mitternacht: der vergangene Tag verschwindet ohne neues Laden; Gerät in fremder Zeitzone zählt nicht
  {
    const M = U + 13 * STD;                          // Mittwoch 23:30 Uhr
    const s = await p.seite({ hash: "freizeit", uhr: M, zone: "America/Los_Angeles", speicher: { cinema: '"kinoevents"', keywords: ["Filmnacht"] }, quellen: [KINO_LEER, datei("programm", () => programm(U))] });
    await da(s);
    p.eq("23:30 Uhr: heute zählt in der Liste noch; die Merkliste nennt schon den nächsten Termin (heute 20:15 ist vorbei)", [(await zeilen(s))[0], (await zeilen(s, "#kw-hits"))[0]],
      ["13Jan | Lange Filmnacht der Stellwerke [Treffer] |  | Mi 13.01. 20:15 · Do 14.01. 18:00, 21:30 · Fr 15.01. ab 10:00 (4×) · Sa 16.01. 19:00 · +2 weitere Tage",
        "14Jan | Lange Filmnacht der Stellwerke [Treffer] |  | Mathäser Filmpalast · 18:00 · +4 weitere Tage"]);
    await s.zeit(31 * MIN); await s.gehe("freizeit");  // 00:01 Uhr, vor dem stündlichen Laden
    p.eq("00:01 Uhr: der neue Tag vorn, ohne neu zu laden", [(await zeilen(s))[0], (await zeilen(s, "#kw-hits"))[0], s.an("data/programm.json").length],
      ["14Jan | Lange Filmnacht der Stellwerke [Treffer] |  | Do 14.01. 18:00, 21:30 · Fr 15.01. ab 10:00 (4×) · Sa 16.01. 19:00 · So 17.01. · +1 weiterer Tag",
        "14Jan | Lange Filmnacht der Stellwerke [Treffer] |  | Mathäser Filmpalast · 18:00 · +4 weitere Tage", 1]);
    await wahl(s, "bergson"); await da(s);
    p.eq("00:01 Uhr: Bergson beginnt mit dem neuen Tag", (await zeilen(s))[0], "14Do | Falsche Zeit |  | ");
    await s.zu();
  }

  // ---------- Größen: nichts ragt heraus, auch mit sehr langem Titel, Untertitel und Ort
  {
    const lang = { unter: LANG, ort: "Großer Saal im Kraftwerk am Westpark, zweites Obergeschoss, Eingang über den Hof", rubriken: ["Klassik", "Jazz", "Partys & Festivals", "Kind & Familie"], hinweis: "Nur noch wenige Tickets verfügbar" };
    const s = await p.seite({ hash: "freizeit", speicher: { cinema: '"bergson"', keywords: ["Stellwerke", "Ein ziemlich langes Stichwort für die Merkliste der Familie"] }, quellen: [KINO_LEER,
      datei("programm", () => programm(U, { kino: [["lang", LANG, [{ tag: tagPlus(berlinTag(U), 1), zeiten: ["10:00", "11:00", "12:00", "13:00"] }]]], berg: [["lang", LANG, berlinTag(U), "21:00", "23:00", lang]] }))] });
    await da(s);
    for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [390, 844]]) {
      await s.groesse(b, h); await s.taste("Shift");
      for (const c of ["bergson", "kinoevents"]) {
        await wahl(s, c); await da(s);
        p.eq(`${b}×${h} ${c}: nichts ragt heraus`, await ragt(s), []);
        p.eq(`${b}×${h} ${c}: langer Titel steht ganz da (umbrochen), alle Chips groß genug`, await s.js(L => { const a = [...document.querySelectorAll("#films .pz a")].find(x => x.textContent === L);
          return [a.getClientRects().length > 1 || a.getBoundingClientRect().height > 30, [...document.querySelectorAll("#cinema-pick .chip, #day-pick .chip")].every(c => c.getBoundingClientRect().height >= 36)]; }, LANG), [true, true]);
      }
    }
    await s.zu();
  }
}
