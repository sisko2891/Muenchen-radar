// Reiter „Freizeit“, Teil Events: Liste, Filter, Zeitraum, „neu“/„abgesagt“/Vorverkauf, Merkliste, „Neu angekündigt“, Ausfälle – alle Daten erfunden.
// data/events.json hat die Form, die scripts/fetch_events.py schreibt (updated, sources, events mit id, source, tag, title, start, end, when,
// location, url, firstSeen, dazu teils cancelled und presale). Veranstaltungen und Orte gibt es nicht.
import { datei, berlinTag, tagPlus } from "../welt.mjs";

const MIN = 60e3, STD = 3600e3, TAG = 864e5;
const iso = t => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");
const XSS = "<img src=x onerror=alert(1)>";   // (genau 28 Zeichen – so lang kürzt titel() unten)
const LANG = "Die außergewöhnlich lange Nacht der offenen Stellwerke mit Führungen, Musik, Lesungen und einem Sonderzug von Geltendorf nach Ebersberg – Zusatztermin wegen großer Nachfrage, Einlass nur mit Voranmeldung";

// Events rund um den Zeitpunkt uhr (heute = Tag 0)
function events(uhr, { mehr = [], stand = uhr - 2 * STD } = {}) {
  const d = n => tagPlus(berlinTag(uhr), n), alt = iso(uhr - 40 * TAG);
  const ev = (id, title, o = {}) => ({ id: "x:" + id, source: "muenchen.de", tag: "woche", title, start: d(0), end: o.start === undefined ? d(0) : o.start, when: "", location: "Beispielhalle", url: "https://www.example.com/e/" + id, firstSeen: alt, ...o });
  return { updated: iso(stand), sources: { "muenchen.de": { ok: true, count: 5 }, Ticketmaster: { ok: false, count: 0 } }, events: [
    ev(1, "Lesung im Stellwerk", { when: "13.01.2027, 19:00 Uhr" }),
    ev(2, "Wochenmarkt am Beispielplatz", { start: d(-10), end: d(5), location: "" }),                                       // läuft schon
    ev(3, "Konzert der Kartografen", { tag: "konzert", source: "Ticketmaster", start: d(1), when: "20:00 Uhr", firstSeen: iso(uhr - 2 * TAG), presale: iso(uhr + 7 * TAG).slice(0, 16), cancelled: false }),
    ev(4, "Musical Gleis 9", { tag: "show", start: d(3), cancelled: true }),
    ev(5, XSS + " & Co.", { tag: "konzert,woche", start: d(4), when: "<i>bald</i>", location: "<b>Halle</b>", source: "<u>Quelle</u>", url: "javascript:alert(1)" }),
    ev(6, "Silvestergala", { tag: "konzert", start: "2027-12-31", end: "2028-01-01" }),
    ev(7, "Neujahrskonzert", { tag: "konzert", start: "2028-01-01" }),
    ev(8, "Termin offen", { tag: "vvk", start: null, end: null, firstSeen: iso(uhr - 3 * TAG), url: 'https://www.example.com/a?b="c' }),
    ev(9, "Filmnacht im Mathäser", { tag: "kino", source: "Mathäser", start: d(2) }),
    ev(10, "Altbekanntes Konzert", { tag: "konzert", start: d(20), presale: iso(uhr - TAG).slice(0, 16) }),
    ev(11, "Früher Vorverkauf", { tag: "konzert", start: d(40), presale: iso(uhr + 2 * TAG).slice(0, 16), firstSeen: iso(uhr - 15 * TAG) }),   // vor über 14 Tagen aufgetaucht: nicht mehr „neu“
    null, { title: 5, tag: "woche" }, { title: "ohne Etikett" }, ev(12, "Zahl als Datum", { start: 20270113, end: 5 }),   // Bruchstücke
    ...mehr.map((m, i) => ev(20 + i, m.title, m)),
  ] };
}
// was die Liste zeigt: „Tag | Titel | Etiketten | Zeile darunter“
const zeilen = (s, wo = "#ev-list") => s.js(w => [...document.querySelectorAll(w + " .ev")].map(e => [e.querySelector(".date").textContent.replace(/\s+/g, " ").trim(),
  e.querySelector("a").textContent + (e.classList.contains("hit") ? " [Treffer]" : ""), [...e.querySelectorAll(".tag")].map(t => t.textContent).join(","), e.querySelector(".muted").textContent.replace(/\s+/g, " ").trim()].join(" | ")), wo);
const titel = s => s.js(() => [...document.querySelectorAll("#ev-list .ev a")].map(a => a.textContent.slice(0, 28)));
const leer = s => s.js(() => document.querySelector("#ev-list .empty")?.textContent ?? null);
const filter = (s, f) => s.tippe(`#ev-filter .chip[data-f="${f}"]`);
// Auswahlfeld „Zeitraum“ bzw. Datumsfeld setzen wie der Browser nach der Wahl (das Auswahlfenster selbst gehört dem Gerät, nicht der Seite)
const zeitraum = (s, w) => s.js(w => { const e = document.querySelector("#ev-when"); e.value = w; e.dispatchEvent(new Event("change", { bubbles: true })); }, w);
const tagWahl = (s, t) => s.js(t => { const e = document.querySelector("#ev-day"); e.value = t; e.dispatchEvent(new Event("input", { bubbles: true })); }, t);
const neuKonzerte = s => s.js(() => { const l = []; for (let e = document.querySelector("#kev h3").nextElementSibling; e && e.tagName !== "H3"; e = e.nextElementSibling) l.push(e.textContent.replace(/\s+/g, " ").trim() + (e.matches(".hit") ? " [Treffer]" : "")); return l; });
const merk = s => s.js(() => [[...document.querySelectorAll("#kw-list .chip")].map(c => c.firstChild.textContent), JSON.parse(localStorage.getItem("keywords")), document.querySelector("#nav-freizeit").dataset.n ?? ""]);
const stichwort = async (s, t) => { await s.schreibe("#kw-input", t); await s.tippe("#kw-form button"); };
const ragt = s => s.js(() => {
  const w = innerWidth, l = [];
  if (document.documentElement.scrollWidth > w) l.push("Seite " + document.documentElement.scrollWidth);
  for (const e of document.querySelectorAll('section[data-seite="freizeit"] .box, section[data-seite="freizeit"] .spalte')) if (e.offsetParent && e.scrollWidth > e.clientWidth + 1) l.push((e.id || e.className) + " rollt quer");
  for (const e of document.querySelectorAll("#ev-filter .chip, #ev-when, #ev-list .ev, #ev-list .ev a, #ev-list .muted, #ev-stamp, #kw-form input, #kw-form button, #kw-list .chip, #kw-hits .ev, #kev .kev-item")) {
    const b = e.getBoundingClientRect(); if (b.width && (b.left < -0.5 || b.right > w + 0.5)) l.push((e.id || e.className) + " „" + e.textContent.slice(0, 20) + "“ " + Math.round(b.left) + "–" + Math.round(b.right)); }
  return l;
});
const da = s => s.warte(() => document.querySelector("#ev-list .ev") || (document.querySelector("#ev-list .empty") && !/Lade/.test(document.querySelector("#ev-list").textContent)), { was: "Events gezeichnet" });
const KINO_LEER = [/^https:\/\/kntkapi\.apps\.stroeermb\.de\/api\/cinema\/\d+\/$/, { name: "Kino", movies: [], showtimes: [] }];

export default async function (p) {
  const U = p.UHR;                                   // Mittwoch, 13.1.2027, 10:30 Uhr

  // ---------- Liste, Filter, Zeitraum, Links (Wandtablett)
  {
    const s = await p.seite({ hash: "freizeit", speicher: { keywords: [] }, quellen: [datei("events", () => events(U)), KINO_LEER] });
    await da(s);
    p.eq("Events: „Diese Woche“ ist vorgewählt", await s.js(() => [...document.querySelectorAll("#ev-filter .chip")].map(c => c.textContent + (c.getAttribute("aria-pressed") === "true" ? " ✓" : ""))),
      ["Diese Woche ✓", "Konzerte & Shows", "Neu im VVK", "VVK startet bald", "Neu angekündigt", "Kino-Events"]);
    p.eq("Events diese Woche: Tag links (laufendes Event: heute), Ort, „bis“, Quelle; Fremdtext wörtlich; Bruchstücke fehlen", await zeilen(s), [
      "13Jan 27 | Lesung im Stellwerk |  | 13.01.2027, 19:00 Uhr · Beispielhalle · muenchen.de",
      "13Jan 27 | Wochenmarkt am Beispielplatz |  | · bis 18.01.2027 · muenchen.de",
      `17Jan 27 | ${XSS} & Co. |  | <i>bald</i> · <b>Halle</b> · <u>Quelle</u>`,
      "offen | Zahl als Datum |  | Beispielhalle · muenchen.de",
    ]);
    p.eq("Events: aus fremdem Text entsteht kein Element", await s.js(() => document.querySelectorAll('#ev-list [onerror], #ev-list img, #ev-list a *, #ev-list .muted *, #kev img[src="x"], #kw-hits img').length), 0);
    p.eq("Events: Stand und Quellen (✓ geliefert, ✗ ausgefallen), ohne Zeitraum keine Zahl", [await s.text("#ev-stamp"), await s.text("#ev-count")], ["Stand 13.01., 08:30 · muenchen.de ✓ · Ticketmaster ✗", ""]);
    p.eq("Events: Links nur zu http(s), sonst „#“; neues Fenster ohne Rückbezug", await s.js(() => [...document.querySelectorAll("#ev-list .ev a")].map(a => `${a.getAttribute("href")} ${a.target} ${a.rel}`)),
      ["https://www.example.com/e/1 _blank noopener noreferrer", "https://www.example.com/e/2 _blank noopener noreferrer", "# _blank noopener noreferrer", "https://www.example.com/e/12 _blank noopener noreferrer"]);
    p.wahr("Events: Tippfläche des Titels mindestens 40 px hoch", await s.js(() => { const a = document.querySelector("#ev-list .ev a"); return a.getBoundingClientRect().height + 24 >= 40 && getComputedStyle(a, "::after").position === "absolute"; }));

    await filter(s, "konzert");
    p.eq("Konzerte & Shows: auch Shows; „neu“, „abgesagt“, Vorverkauf als Etikett; Jahreswechsel", await zeilen(s), [
      "14Jan 27 | Konzert der Kartografen | neu,VVK ab 20.01., 10:30 | 20:00 Uhr · Beispielhalle · Ticketmaster",
      "16Jan 27 | Musical Gleis 9 | abgesagt | Beispielhalle · muenchen.de",
      `17Jan 27 | ${XSS} & Co. |  | <i>bald</i> · <b>Halle</b> · <u>Quelle</u>`,
      "31Dez 27 | Silvestergala |  | Beispielhalle · bis 01.01.2028 · muenchen.de",
      "01Jan 28 | Neujahrskonzert |  | Beispielhalle · muenchen.de",
      "02Feb 27 | Altbekanntes Konzert |  | Beispielhalle · muenchen.de",
      "22Feb 27 | Früher Vorverkauf | VVK ab 15.01., 10:30 | Beispielhalle · muenchen.de",
    ]);
    p.eq("Filter steht im Speicher des Geräts", await s.js(() => localStorage.getItem("evFilter")), '"konzert"');
    await filter(s, "vvk");
    p.eq("Neu im VVK: Event ohne Termin steht als „offen“ da, Link mit Anführungszeichen bleibt heil", [await zeilen(s), await s.js(() => document.querySelector("#ev-list .ev a").getAttribute("href"))],
      [["offen | Termin offen | neu | Beispielhalle · muenchen.de"], 'https://www.example.com/a?b="c']);
    await filter(s, "vvkbald");
    p.eq("VVK startet bald: nur künftige Starts, der früheste zuerst", await titel(s), ["Früher Vorverkauf", "Konzert der Kartografen"]);
    await filter(s, "neu");
    p.eq("Neu angekündigt: in den letzten 14 Tagen aufgetaucht", await titel(s), ["Konzert der Kartografen", "Termin offen"]);
    await filter(s, "kino");
    p.eq("Kino-Events", await zeilen(s), ["15Jan 27 | Filmnacht im Mathäser |  | Beispielhalle · Mathäser"]);

    // Zeitraum
    await filter(s, "konzert");
    await zeitraum(s, "morgen");
    p.eq("Zeitraum morgen: Treffer und Zahl", [await titel(s), await s.text("#ev-count")], [["Konzert der Kartografen"], "1 Event"]);
    await zeitraum(s, "heute");
    p.eq("Zeitraum heute, nichts dabei: Hinweis und „0 Events“", [await leer(s), await s.text("#ev-count")], ["Keine Einträge.", "0 Events"]);
    await zeitraum(s, "we");
    p.eq("Zeitraum Wochenende (Sa/So)", [await titel(s), await s.text("#ev-count")], [["Musical Gleis 9", XSS], "2 Events"]);
    await zeitraum(s, "7");
    p.eq("Zeitraum 7 Tage", (await titel(s)).length, 3);
    await zeitraum(s, "30");
    p.eq("Zeitraum 30 Tage", (await titel(s)).length, 4);
    await zeitraum(s, "tag");
    p.eq("Bestimmter Tag: Datumsfeld erscheint, vorbelegt mit heute", await s.js(() => [document.querySelector("#ev-day").hidden, document.querySelector("#ev-day").value]), [false, "2027-01-13"]);
    await tagWahl(s, "2028-01-01");
    p.eq("Bestimmter Tag 1.1.2028: beginnendes und laufendes Event (dieses mit dem gewählten Tag)", await zeilen(s), ["01Jan 28 | Silvestergala |  | Beispielhalle · bis 01.01.2028 · muenchen.de", "01Jan 28 | Neujahrskonzert |  | Beispielhalle · muenchen.de"]);
    await filter(s, "woche"); await tagWahl(s, "2027-01-15");
    p.eq("Bestimmter Tag: laufendes Event zeigt den gewählten Tag", await zeilen(s), ["15Jan 27 | Wochenmarkt am Beispielplatz |  | · bis 18.01.2027 · muenchen.de"]);
    await s.neuLaden(); await da(s);
    p.eq("Neuladen: Filter, Zeitraum und Tag bleiben", [await s.js(() => [document.querySelector('#ev-filter [aria-pressed="true"]').dataset.f, document.querySelector("#ev-when").value, document.querySelector("#ev-day").value, document.querySelector("#ev-day").hidden]), await titel(s)],
      [["woche", "tag", "2027-01-15", false], ["Wochenmarkt am Beispielplatz"]]);
    await zeitraum(s, "alle");
    p.eq("Alle Termine: Datumsfeld weg", await s.js(() => [document.querySelector("#ev-day").hidden, document.querySelectorAll("#ev-list .ev").length]), [true, 4]);

    // „Neu angekündigt · Konzerte“ (unten): jüngste zuerst
    p.eq("Neu angekündigt (Kasten): neue Konzerte und Vorverkäufe mit Termin, Ort, Vorverkauf", await neuKonzerte(s), ["neu Konzert der Kartografen14.01.2027 · Beispielhalle · VVK ab 20.01., 10:30", "neu Termin offenBeispielhalle"]);
    p.eq("Neu angekündigt (Kasten): Links sicher", await s.js(() => [...document.querySelectorAll("#kev a.kev-item:not(.film-n)")].map(a => `${a.getAttribute("href")} ${a.target} ${a.rel}`)),
      ["https://www.example.com/e/3 _blank noopener noreferrer", 'https://www.example.com/a?b="c _blank noopener noreferrer']);
    p.eq("Abrufe: nur die eigene Datei, nichts an fremde Rechner außer Wetter & Co.", [s.an("data/events.json").length, s.an("example.com").length], [2, 0]);
    await s.zu();
  }

  // ---------- Merkliste: Stichwörter anlegen, Treffer, entfernen
  {
    const s = await p.seite({ hash: "freizeit", quellen: [datei("events", () => events(U)), KINO_LEER] });
    await da(s);
    p.eq("Merkliste: Vorgabe ohne gespeicherte Liste", [(await merk(s))[0], await s.text("#kw-hits")], [["Harry Potter"], "Aktuell keine Treffer. Die Liste wird mehrmals täglich aktualisiert."]);
    await stichwort(s, "  kartografen ");
    p.eq("Merkliste: Stichwort (ohne Leerraum) angelegt und gespeichert, Feld wieder leer", [await merk(s), await s.js(() => document.querySelector("#kw-input").value)], [[["Harry Potter", "kartografen"], ["Harry Potter", "kartografen"], "1"], ""]);
    p.eq("Merkliste: Treffer (Groß/Klein egal) mit Tag, Ort, Quelle und sicherem Link", [await zeilen(s, "#kw-hits"), await s.js(() => { const a = document.querySelector("#kw-hits a"); return `${a.getAttribute("href")} ${a.target} ${a.rel}`; })],
      [["14Jan 27 | Konzert der Kartografen [Treffer] |  | Beispielhalle · Ticketmaster"], "https://www.example.com/e/3 _blank noopener noreferrer"]);
    p.eq("Merkliste: Symbol „Freizeit“ nennt die Zahl", await s.js(() => document.querySelector("#nav-freizeit").getAttribute("aria-label")), "Freizeit – 1 Treffer der Merkliste");
    await filter(s, "konzert");
    p.eq("Merkliste: Treffer in der Liste hervorgehoben", (await zeilen(s))[0], "14Jan 27 | Konzert der Kartografen [Treffer] | neu,VVK ab 20.01., 10:30 | 20:00 Uhr · Beispielhalle · Ticketmaster");
    p.eq("Merkliste: Treffer auch unter „Neu angekündigt“ markiert", (await neuKonzerte(s))[0].endsWith("[Treffer]"), true);
    await stichwort(s, "kartografen"); await stichwort(s, "");
    p.eq("Merkliste: Doppeltes und Leeres wird nicht angelegt", (await merk(s))[0], ["Harry Potter", "kartografen"]);
    await stichwort(s, "(.*"); await stichwort(s, XSS);
    p.eq("Merkliste: Sonderzeichen sind nur Text (kein Muster, kein HTML)", [await merk(s), await s.js(() => document.querySelectorAll("#kw-list img, #kw-hits img").length), (await zeilen(s, "#kw-hits")).map(z => z.split(" | ")[1])],
      [[["Harry Potter", "kartografen", "(.*", XSS], ["Harry Potter", "kartografen", "(.*", XSS], "2"], 0, ["Konzert der Kartografen [Treffer]", XSS + " & Co. [Treffer]"]]);
    p.eq("Merkliste: Link eines Treffers mit unsicherer Adresse wird „#“", await s.js(() => [...document.querySelectorAll("#kw-hits a")].map(a => a.getAttribute("href"))), ["https://www.example.com/e/3", "#"]);
    await s.tippe("#kw-list .chip:nth-child(2) button");
    p.eq("Merkliste: × entfernt das Stichwort samt Treffer", await merk(s), [["Harry Potter", "(.*", XSS], ["Harry Potter", "(.*", XSS], "1"]);
    await s.neuLaden(); await da(s);
    p.eq("Merkliste: übersteht das Neuladen", (await merk(s))[0], ["Harry Potter", "(.*", XSS]);
    for (let i = 0; i < 3; i++) await s.tippe("#kw-list .chip:nth-child(1) button");
    p.eq("Merkliste leer: Hinweis, keine Treffer, keine Zahl am Symbol", [await s.text("#kw-list"), await s.text("#kw-hits"), (await merk(s))[2], await s.js(() => document.querySelector("#nav-freizeit").getAttribute("aria-label"))], ["Noch keine Stichwörter.", "", "", "Freizeit"]);
    await s.zu();
  }
  // gespeicherte Merkliste mit Unsinn: nur Texte zählen, höchstens 50
  {
    const s = await p.seite({ hash: "freizeit", speicher: { keywords: ["gleis", 7, null, "", ...Array.from({ length: 60 }, (_, i) => "wort" + i)] }, quellen: [datei("events", () => events(U)), KINO_LEER] });
    await da(s);
    p.eq("Merkliste aus dem Speicher: nur Texte, höchstens 50", await s.js(() => [document.querySelectorAll("#kw-list .chip").length, document.querySelector("#kw-list .chip").firstChild.textContent]), [50, "gleis"]);
    p.eq("Merkliste: abgesagtes Event bleibt als Treffer sichtbar (mit Tag)", (await zeilen(s, "#kw-hits")), ["16Jan 27 | Musical Gleis 9 [Treffer] |  | Beispielhalle · muenchen.de"]);
    await s.zu();
  }

  // ---------- leer, fehlend, kaputt, Ausfall
  for (const [name, antwort, soll] of [
    ["Events: leere Datei", { updated: iso(U), sources: {}, events: [] }, "Keine Einträge."],
    ["Events: Datei fehlt", { status: 404, text: "fehlt" }, "Events nicht geladen (404)."],
    ["Events: unerwartete Form", { updated: iso(U), events: "nein" }, "Events nicht geladen (unerwartete Antwort)."],
    ["Events: keine Verbindung", "aus", "Events nicht geladen (keine Verbindung)."],
  ]) {
    const s = await p.seite({ hash: "freizeit", quellen: [datei("events", antwort), KINO_LEER] });
    await da(s);
    p.eq(name, await leer(s), soll);
    if (antwort.events?.length === 0) {
      await filter(s, "neu"); const a = await leer(s); await filter(s, "vvkbald");
      p.eq("Events leer: eigene Hinweise je Filter, „Neu angekündigt“ leer", [a, await leer(s), (await neuKonzerte(s))], ["Keine neu angekündigten Events in den letzten 14 Tagen.", "Kein bekannter VVK-Start in nächster Zeit (Quelle: Ticketmaster).", ["Seit dem letzten Abgleich nichts Neues. Neue Ankündigungen erscheinen hier 14 Tage lang."]]);
      p.eq("Events leer: Stand steht trotzdem da", await s.text("#ev-stamp"), "Stand 13.01., 10:30");
    }
    await s.zu();
  }

  // ---------- stündlich neu; Ausfall lässt die alte Liste stehen; alte Datei ist am Stand zu erkennen; Vorverkauf beginnt
  {
    let was = "alt";
    const s = await p.seite({ hash: "freizeit", quellen: [KINO_LEER, datei("events", () => was === "aus" ? "aus" : was === "kaputt" ? { events: 5 } :
      events(U, was === "neu" ? { stand: U + 50 * MIN, mehr: [{ title: "Frisch dazugekommen", tag: "konzert", firstSeen: iso(U + 50 * MIN), presale: iso(U + 90 * MIN).slice(0, 16) }] } : { stand: U - 5 * TAG }))] });
    await da(s);
    p.eq("alte Datei: der Stand nennt ihr Datum und warnt", [await s.text("#ev-stamp"), await s.js(() => document.querySelector("#ev-stamp").classList.contains("alt"))], ["Stand 08.01., 10:30 · veraltet · muenchen.de ✓ · Ticketmaster ✗", true]);
    await filter(s, "konzert");
    was = "neu"; await s.zeit(STD); await s.gehe("freizeit");
    p.eq("nach einer Stunde: neue Datei geladen (neuer Eintrag mit Vorverkauf, neuer Stand)", [(await zeilen(s)).filter(z => /Frisch/.test(z)), await s.text("#ev-stamp"), s.an("data/events.json").length],
      [["13Jan 27 | Frisch dazugekommen | neu,VVK ab 13.01., 12:00 | Beispielhalle · muenchen.de"], "Stand 13.01., 11:20 · muenchen.de ✓ · Ticketmaster ✗", 2]);
    was = "aus"; await s.zeit(STD); await s.gehe("freizeit");
    p.eq("Ausfall beim Nachladen: Liste und Stand bleiben", [(await titel(s)).length, await s.text("#ev-stamp"), await s.js(() => document.querySelector("#ev-stamp").classList.contains("alt"))], [8, "Stand 13.01., 11:20 · muenchen.de ✓ · Ticketmaster ✗", false]);
    p.eq("Ausfall beim Nachladen: trotzdem neu gezeichnet (begonnener Vorverkauf ohne „ab“, ohne Tipp)", (await zeilen(s)).filter(z => /Frisch/.test(z)), ["13Jan 27 | Frisch dazugekommen | neu | Beispielhalle · muenchen.de"]);
    await filter(s, "konzert");                        // neu zeichnen wie nach jedem Tipp
    p.eq("begonnener Vorverkauf steht nicht mehr als „ab“ da", [(await zeilen(s)).filter(z => /Frisch/.test(z)), await s.text("#ev-stamp"), s.an("data/events.json").length],
      [["13Jan 27 | Frisch dazugekommen | neu | Beispielhalle · muenchen.de"], "Stand 13.01., 11:20 · muenchen.de ✓ · Ticketmaster ✗", 3]);
    was = "kaputt"; await s.zeit(STD); await s.gehe("freizeit");
    p.eq("kaputte Datei beim Nachladen: Liste bleibt", (await titel(s)).length, 8);
    await s.zu();
  }

  // ---------- Jahreswechsel: Silvester 23:30 Uhr, dann Neujahr
  {
    const J = Date.UTC(2027, 11, 31, 22, 30);          // Freitag, 31.12.2027, 23:30 Uhr
    const s = await p.seite({ hash: "freizeit", uhr: J, speicher: { evFilter: '"konzert"', evWhen: '"heute"', evDay: '"2027-06-01"' }, quellen: [datei("events", () => events(J)), KINO_LEER] });
    await da(s);
    p.eq("Silvester: „heute“", [await zeilen(s), await s.text("#ev-count")], [["31Dez 27 | Silvestergala |  | Beispielhalle · bis 01.01.2028 · muenchen.de"], "1 Event"]);
    p.eq("gespeicherter Tag in der Vergangenheit wird heute", await s.js(() => document.querySelector("#ev-day").value), "2027-12-31");
    await zeitraum(s, "morgen");
    p.eq("Silvester: „morgen“ ist der 1.1.2028", (await zeilen(s)).slice(0, 3), ["01Jan 28 | Konzert der Kartografen | neu,VVK ab 07.01., 23:30 | 20:00 Uhr · Beispielhalle · Ticketmaster", "01Jan 28 | Silvestergala |  | Beispielhalle · bis 01.01.2028 · muenchen.de", "01Jan 28 | Neujahrskonzert |  | Beispielhalle · muenchen.de"]);
    await zeitraum(s, "we");
    p.eq("Freitag: Wochenende ist 1./2.1.2028", (await titel(s)).includes("Neujahrskonzert") && (await s.text("#ev-count")) === "3 Events", true);
    await zeitraum(s, "heute");
    await s.zeit(31 * MIN); await s.gehe("freizeit");  // 00:01 Uhr am 1.1., vor dem stündlichen Laden: neu gezeichnet, nicht neu geladen
    p.eq("kurz nach Mitternacht: „heute“ ist schon der 1.1.2028", [await titel(s), s.an("data/events.json").length], [["Konzert der Kartografen", "Silvestergala", "Neujahrskonzert"], 1]);
    await s.zeit(30 * MIN); await s.gehe("freizeit");  // 00:31 Uhr; die Liste kommt mit dem stündlichen Laden neu
    p.eq("nach Mitternacht: „heute“ ist der 1.1.2028", await titel(s), ["Konzert der Kartografen", "Silvestergala", "Neujahrskonzert"]);
    await s.zu();
  }
  // Sommerzeit, Sonntag kurz nach Mitternacht, Gerät in fremder Zeitzone: es zählt der Kalender in München
  {
    const S = Date.UTC(2027, 5, 26, 22, 30);           // Sonntag, 27.6.2027, 00:30 Uhr (MESZ)
    const s = await p.seite({ hash: "freizeit", uhr: S, zone: "America/Los_Angeles", speicher: { evFilter: '"konzert"', evWhen: '"heute"' }, quellen: [KINO_LEER,
      datei("events", () => events(S, { mehr: [{ title: "Sonntagskonzert", tag: "konzert" }, { title: "Samstagskonzert", tag: "konzert", start: "2027-06-26" }, { title: "Montagskonzert", tag: "konzert", start: "2027-06-28", presale: "2027-07-01T08:00" }] }))] });
    await da(s);
    p.eq("Sommer: „heute“ ist der 27.6. (nicht mehr der 26.)", await zeilen(s), ["27Jun 27 | Sonntagskonzert |  | Beispielhalle · muenchen.de"]);
    await zeitraum(s, "we");
    p.eq("Sonntag: „Wochenende“ ist nur noch heute", await titel(s), ["Sonntagskonzert"]);
    await zeitraum(s, "morgen");
    p.eq("Sommer: Vorverkauf in Münchner Sommerzeit", (await zeilen(s)).filter(z => /Montag/.test(z)), ["28Jun 27 | Montagskonzert | VVK ab 01.07., 10:00 | Beispielhalle · muenchen.de"]);
    await s.zu();
  }

  // ---------- Größen: nichts ragt heraus, auch mit sehr langem Titel und Ort
  {
    const s = await p.seite({ hash: "freizeit", speicher: { keywords: ["Stellwerke", "Ein ziemlich langes Stichwort für die Merkliste der Familie"], evFilter: '"konzert"' }, quellen: [KINO_LEER,
      datei("events", () => events(U, { mehr: [{ title: LANG, tag: "konzert", location: "Beispielhalle im Kulturzentrum am Bahnhof, Großer Saal im zweiten Obergeschoss", when: "13.01.2027, 19:30 Uhr", firstSeen: iso(U - TAG), presale: iso(U + TAG).slice(0, 16), cancelled: true, end: tagPlus(berlinTag(U), 3) }] }))] });
    await da(s);
    for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [390, 844]]) {
      await s.groesse(b, h); await s.taste("Shift");
      p.eq(`${b}×${h}: Events, Merkliste, Neu angekündigt – nichts ragt heraus`, await ragt(s), []);
      p.eq(`${b}×${h}: langer Titel steht ganz da, alle Filter erreichbar`, await s.js(L => { const a = [...document.querySelectorAll("#ev-list .ev a")].find(x => x.textContent === L);
        return [a.getClientRects().length > 1, [...document.querySelectorAll("#ev-filter .chip")].filter(c => c.getBoundingClientRect().height >= 36).length]; }, LANG), [true, 6]);
    }
    await s.zu();
  }
}
