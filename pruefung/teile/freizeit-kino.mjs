// Reiter „Freizeit“, Teil Kino: Programm beider Kinos (kino.de), Tage, Preise, Plakate, Reserve-Programm, Ausfälle, „Neu im Kino“ – alle Daten erfunden.
// Die Filme, Säle und Preise gibt es nicht. Die Antworten haben die Form, die js/app/kino.js erwartet (kinoOk, renderFilms, kinoPreis) bzw. die
// scripts/fetch_kino.py (data/kino.json) und scripts/fetch_germering.py (data/kino-germering.json) schreiben.
import { datei } from "../welt.mjs";
import { BASIS } from "../browser.mjs";

const MIN = 60e3, STD = 3600e3, TAG = 864e5;
const iso = t => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");
// Mitternacht (Berlin) des Tages, in dem t liegt
const mitternacht = t => { const [h, m, s] = new Date(t).toLocaleTimeString("en-GB", { timeZone: "Europe/Berlin", hour12: false }).split(":").map(Number); return t - t % 1000 - ((h % 24) * 3600 + m * 60 + s) * 1000; };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");   // ein Bildpunkt
const PLAKAT = [/^https:\/\/static\.kino\.de\//, { kopf: { "content-type": "image/png" }, bytes: PNG }];
const kino = (id, antwort) => [new RegExp(`^https://kntkapi\\.apps\\.stroeermb\\.de/api/cinema/${id}/$`), antwort];   // genau diese Adresse, ohne Anhang
const KEIN_PROGRAMM = t => datei("programm", { stand: iso(t), quellen: {}, kinoevents: [], bergson: [] });
const XSS = "<img src=x onerror=alert(1)>";

const film = (id, title, o = {}) => ({ type: "movie", id, title, duration: 118, fsk: 12, genres: { names: ["Drama"] }, media: { poster_url: "" }, ...o });
const vorst = (id, t, o = {}) => ({ type: "showtime", id: "v" + id + "-" + t, movie: { type: "movie", id }, showtime: iso(t), version: [], ticket_purchase_url: "https://www.kino.de/kinoprogramm/ticket/" + id, ...o });

// Programm Cineplex Germering (Kennung 3209) rund um den Zeitpunkt uhr
function germering(uhr) {
  const T0 = mitternacht(uhr), um = (tag, h, m = 0) => T0 + tag * TAG + (h * 60 + m) * MIN;
  return {
    name: "Cineplex Germering",
    movies: [
      film(11, "Der letzte Fahrplan", { genres: { names: ["Drama", "Krimi"] }, media: { poster_url: "https://static.kino.de/plakate/fahrplan.png" }, release_date: iso(uhr - 3 * TAG) }),
      film(12, "Nordlicht über Aubing", { duration: 152, fsk: 0, genres: { names: ["Dokumentarfilm"] }, media: { poster_url: "https://bilder.example.com/nordlicht.jpg" }, release_date: iso(uhr + 10 * TAG) }),   // Bild von fremder Adresse: die Schutzregel der Seite verbietet es
      film(13, "Ärger im Stellwerk", { duration: 0, fsk: null, genres: undefined, media: { poster_url: "http://static.kino.de/plakate/aerger.png" } }),               // ohne Laufzeit; Bild nur über http
      film(14, `${XSS} „Gleis" & 'Weiche'`, { genres: { names: ["<b>fett</b>"] }, media: { poster_url: 'https://static.kino.de/plakate/p.png" onerror="alert(1)' } }),
      film(15, "Tiefsee 3D"),
      film(16, "Altes Signal", { release_date: iso(uhr - 8 * TAG) }), film(17, "Fernes Signal", { release_date: iso(uhr + 22 * TAG) }),
    ],
    showtimes: [
      vorst(11, um(0, 20), { version: ["OV"], ticket_purchase_url: 'https://www.cineplex.de/germering/ticket?x=1&y="2' }),
      vorst(11, um(0, 9)), vorst(11, um(0, 14, 15), { ticket_purchase_url: "javascript:alert(1)" }), vorst(11, um(0, 22, 30), { version: ["3D"] }),
      vorst(12, um(0, 19, 30), { version: ["OmU", "Dolby Atmos"], ticket_purchase_url: "data:text/html,<script>alert(1)</script>" }),
      vorst(13, um(0, 16), { ticket_purchase_url: "//evil.example.com/x" }),
      vorst(99, um(0, 21), { ticket_purchase_url: undefined }),                         // Film, den die Liste nicht kennt
      vorst(15, um(0, 15)),
      vorst(14, um(1, 17), { version: ["<i>OV</i>"] }), vorst(11, um(1, 18)),
      vorst(11, um(6, 18)),                                                            // Dienstag: Kinotag
      ...[2, 3, 4, 5, 7, 8, 9].map(n => vorst(16, um(n, 12))), vorst(17, um(3, 12)),
    ],
  };
}
// Programm Mathäser (1081) und die dazu berechneten Preise (data/kino.json)
function mathaeser(uhr) {
  const T0 = mitternacht(uhr), um = (h, m = 0) => T0 + (h * 60 + m) * MIN;
  return {
    name: "Mathäser Filmpalast",
    movies: [film(11, "Der letzte Fahrplan", { release_date: iso(uhr - 3 * TAG) }), film(12, "Nordlicht über Aubing"), film(13, "Ärger im Stellwerk"), film(21, "Spätvorstellung ohne Preis"),
      film(22, "Gleisbett"), film(23, "Weiche Sieben", { release_date: iso(uhr + 2 * TAG) })],
    showtimes: [vorst(11, um(20, 15), { version: ["OV"] }), vorst(11, um(20, 15)), vorst(11, um(14, 30)), vorst(12, um(17)), vorst(13, um(18)), vorst(21, um(22)), vorst(22, um(16)), vorst(23, um(15))],
  };
}
function preise(uhr) {
  const d = new Date(mitternacht(uhr) + 12 * STD).toISOString().slice(0, 10), v = (z, t, o) => ({ d, z, t, o: "", s: "Kino 5", v: [], p: 14.49, a: "premium", g: "vor 18 Uhr", b: true, ...o });
  return { stand: iso(uhr - 90 * MIN), preisliste: "gelesen", zuschlag_premium: 4.5, mathaeser: [
    v("14:30", "Der letzte Fahrplan"), v("20:15", "Der letzte Fahrplan", { s: "(m)K6", p: 18.99, g: "ab 18 Uhr", b: false }), v("20:15", "Der letzte Fahrplan (OV)", { o: "The Last Timetable", v: ["ov"], p: 17.49, g: "ab 18 Uhr", b: false }),
    v("17:00", "Nordlicht über Aubing", { s: "Dolby Cinema", a: "dolby", p: 19.5, g: "vor 18 Uhr", b: false }), v("18:00", "Ärger im Stellwerk", { a: "sonder", p: 12, g: "Sonderpreis ab", b: false }),
    v("22:00", "Ganz anderer Film", { p: 9.99 }), v("16:00", "Gleisbett", { a: "3d", g: "" }), v("15:00", "Weiche Sieben", { a: "normal", p: 11.99 }),
    null, { t: 5 }, { d, z: "14:30" },                                                 // Unsinn in der Datei stört nicht
  ] };
}

// was die Filmliste zeigt: je Film „Titel | Angaben | Preis (Zusatz): Zeiten“
const filme = s => s.js(() => [...document.querySelectorAll("#films .film")].map(f => [
  f.querySelector("strong").textContent + (f.classList.contains("hit") ? " [Treffer]" : ""), f.querySelector("strong + .muted").textContent,
  ...[...f.querySelectorAll(".pg")].map(g => (g.classList.contains("g") ? "grün " : "") + g.querySelector(".pr").firstChild.textContent
    + (g.querySelector(".pr small") ? " (" + g.querySelector(".pr small").innerHTML.replace(/<br>/g, " / ") + ")" : "") + ": "
    + [...g.querySelectorAll(".times a")].map(a => a.firstChild.textContent + (a.querySelector("i") ? " " + a.querySelector("i").textContent : "") + (a.classList.contains("past") ? " vorbei" : "")).join(", ")),
].join(" | ")));
const tage = s => s.js(() => [...document.querySelectorAll("#day-pick .chip")].map(c => c.textContent + (c.getAttribute("aria-pressed") === "true" ? " ✓" : "")));
const kinos = s => s.js(() => [...document.querySelectorAll("#cinema-pick .chip")].map(c => c.textContent + (c.getAttribute("aria-pressed") === "true" ? " ✓" : "")));
const leer = s => s.js(() => document.querySelector("#films .empty")?.textContent.replace(/\s+/g, " ").trim() ?? null);
const hinweis = s => s.js(() => document.querySelector("#films .kino-hinweis")?.textContent.replace(/\s+/g, " ").trim() ?? null);
const tag = (s, text) => s.js(t => [...document.querySelectorAll("#day-pick .chip")].findIndex(c => c.textContent.startsWith(t)) + 1, text).then(n => s.tippe(`#day-pick .chip:nth-child(${n})`));
const da = (s, was = "Kinoprogramm steht da") => s.warte(() => document.querySelector("#films .film, #films .empty.kino-leer") || /nicht abrufbar|Keine Vorstellungen/.test(document.querySelector("#films .empty")?.textContent || ""), { was });
const neuImKino = s => s.js(() => { const k = document.querySelector("#kev"), h = [...k.querySelectorAll("h3")].find(x => x.textContent === "Neu im Kino"); const l = [];
  for (let e = h.nextElementSibling; e; e = e.nextElementSibling) l.push(e.textContent.replace(/\s+/g, " ").trim() + (e.matches(".hit") ? " [Treffer]" : "")); return l; });
// Reserve-Programm (data/kino-germering.json, Form wie scripts/fetch_germering.py): enthält auch Vorstellungen von gestern
function reserve(uhr, stand, { nurAlt = false } = {}) {
  const T0 = mitternacht(uhr), rf = (id, title) => ({ type: "movie", id, title, duration: 0, fsk: null, genres: { names: [] }, media: { poster_url: "" } });
  const rv = (id, t, o = {}) => ({ type: "showtime", id: "r" + t, movie: { type: "movie", id }, showtime: iso(t), version: [], saal: "", ticket_purchase_url: "https://www.cineplex.de/germering/programm", ...o });
  return { stand: iso(stand), quelle: "kino-zeit.de", name: "Cineplex Germering", movies: [rf("r1", "Der letzte Fahrplan"), rf("r2", XSS + " am Bahnsteig")],
    showtimes: [rv("r1", T0 - 4 * STD), rv("r1", T0 + 9 * STD), ...(nurAlt ? [] : [rv("r1", T0 + 20 * STD), rv("r2", T0 + TAG + 18 * STD, { ticket_purchase_url: "javascript:alert(1)" })])] };
}
const LEER_G = { name: "Cineplex Germering", movies: [], showtimes: [] }, LEER_M = { name: "Mathäser Filmpalast", movies: [], showtimes: [] };
const NICHTS_G = "Programm gerade nicht verfügbar. Die Quelle kino.de liefert für das Cineplex Germering zurzeit keine Vorstellungen – deshalb fehlen hier Programm und Preise. Das aktuelle Programm steht beim Kino selbst: cineplex.de/germering.";
// nichts ragt heraus: Seite nicht breiter als das Fenster, kein Kasten mit Querrollen, Filme und Knöpfe ganz im Fenster
const ragt = s => s.js(() => {
  const w = innerWidth, l = [];
  if (document.documentElement.scrollWidth > w) l.push("Seite " + document.documentElement.scrollWidth);
  for (const e of document.querySelectorAll('section[data-seite="freizeit"] .box, section[data-seite="freizeit"] .spalte')) if (e.offsetParent && e.scrollWidth > e.clientWidth + 1) l.push((e.id || e.className) + " rollt quer");
  for (const e of document.querySelectorAll("#films .film, #films .film strong, #films .film .muted, #films .times a, #films .pr, #films .kino-hinweis, #films .empty, #day-pick .chip, #cinema-pick .chip, #kev .kev-item")) {
    const b = e.getBoundingClientRect(); if (b.width && (b.left < -0.5 || b.right > w + 0.5)) l.push(e.className + " „" + e.textContent.slice(0, 20) + "“ " + Math.round(b.left) + "–" + Math.round(b.right)); }
  return l;
});
const HIN_GER = "Preise für den Premium-Recliner (Sofa klein daneben) laut Online-Preisliste: 10,00 € + Überlänge + Sitz. Nicht enthalten: Saalzuschlag Ultimate Studio (+2 €) bzw. ICE (+5 €). Dienstag −50 % mit Cineplex PLUS.";

export default async function (p) {
  const U = p.UHR;                                   // Mittwoch, 13.1.2027, 10:30 Uhr

  // ---------- Programm, Tage, Preise, Plakate, Links, Kinowahl (Wandtablett)
  {
    const s = await p.seite({ hash: "freizeit", speicher: { keywords: ["fahrplan"] },
      quellen: [kino(3209, () => germering(U)), kino(1081, () => mathaeser(U)), datei("kino", () => preise(U)), PLAKAT, KEIN_PROGRAMM(U)] });
    await da(s);
    p.eq("Kino: Germering ist vorgewählt", await kinos(s), ["Cineplex Germering ✓", "Mathäser", "Kino-Events", "Bergson"]);
    p.eq("Kino: heute und die nächsten Tage, höchstens acht, Dienstag mit −50 %", await tage(s),
      ["Heute ✓", "Do., 14.01.", "Fr., 15.01.", "Sa., 16.01.", "So., 17.01.", "Mo., 18.01.", "Di., 19.01. · −50 %", "Mi., 20.01."]);
    p.eq("Kino: Kinotag ist am Tag markiert und erklärt", await s.js(() => [...document.querySelectorAll("#day-pick .chip.kt")].map(c => c.textContent + " | " + c.title)), ["Di., 19.01. · −50 % | Best Price Day: −50 % mit Cineplex PLUS"]);
    p.eq("Kino Germering: Filme nach Titel, Angaben, Preis je Sitz, Zeiten mit Fassung; 3D fehlt, Vergangenes ist blass", await filme(s), [
      "Ärger im Stellwerk |  | ab 15,50 € (Recliner / Sofa 13,00 € / Laufzeit offen, ggf. + Überlänge): 16:00",
      "Der letzte Fahrplan [Treffer] | Drama, Krimi · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 09:00 vorbei, 14:15, 20:00 OV",
      "Nordlicht über Aubing | Dokumentarfilm · 152 min · FSK 0 | 17,50 € (Recliner / Sofa 15,00 €): 19:30 OmU/Dolby Atmos",
      "Unbekannter Film |  | ab 15,50 € (Recliner / Sofa 13,00 € / Laufzeit offen, ggf. + Überlänge): 21:00",
    ]);
    p.eq("Kino Germering: Hinweis zu den Preisen", await hinweis(s), HIN_GER);
    p.eq("Kino: blasse Zeiten sind wirklich blass, Tippflächen mindestens 36 px hoch", await s.js(() => [getComputedStyle(document.querySelector("#films .times a.past")).opacity,
      [...document.querySelectorAll("#films .times a")].every(a => a.getBoundingClientRect().height >= 36)]), ["0.4", true]);

    // Links zum Ticketkauf: nur http(s) wird zum Link
    p.eq("Kino: Ticket-Links – nur https-Adressen, alles andere wird „#“", await s.js(() => Object.fromEntries([...document.querySelectorAll("#films .times a")].map(a => [a.firstChild.textContent, a.getAttribute("href")]))),
      { "16:00": "#", "09:00": "https://www.kino.de/kinoprogramm/ticket/11", "14:15": "#", "20:00": 'https://www.cineplex.de/germering/ticket?x=1&y="2', "19:30": "#", "21:00": "#" });
    p.eq("Kino: Ticket-Links öffnen ein neues Fenster ohne Rückbezug", await s.js(() => [...new Set([...document.querySelectorAll("#films .times a")].map(a => a.target + " " + a.rel))]), ["_blank noopener noreferrer"]);
    p.eq("Kino: Fassung steht auch als Hinweis am Link", await s.js(() => [...document.querySelectorAll("#films .times a")].map(a => a.title).filter(Boolean)), ["OV", "OmU, Dolby Atmos"]);
    p.eq("Freizeit: kein Link mit anderem Ziel als https oder „#…“", await s.js(() => [...document.querySelectorAll('section[data-seite="freizeit"] a')].filter(a => !/^(https:\/\/|#)/.test(a.getAttribute("href"))).map(a => a.outerHTML.slice(0, 200))), []);

    // Plakate
    await s.warte(() => { const b = [...document.querySelectorAll("#films .film")].map(f => f.querySelector("img")); return b[1]?.complete && b[1].naturalWidth === 1 && b[2]?.style.visibility === "hidden"; }, { was: "Plakate geladen bzw. abgewiesen" });
    p.eq("Kino: Plakat von kino.de wird gezeigt, fremdes Bild bleibt unsichtbar, http-Bild gar nicht eingesetzt", await s.js(() => [...document.querySelectorAll("#films .film")].map(f => { const i = f.querySelector("img");
      return i ? `${i.getAttribute("src")} ${i.naturalWidth} ${getComputedStyle(i).visibility} ${i.referrerPolicy}` : f.firstElementChild.tagName; })),
      ["SPAN", "https://static.kino.de/plakate/fahrplan.png 1 visible no-referrer", "https://bilder.example.com/nordlicht.jpg 0 hidden no-referrer", "SPAN"]);
    p.eq("Kino: kein Abruf an die fremde Bildadresse", s.an("example.com").length, 0);
    p.wahr("Kino: Plakat-Abruf ohne Herkunftsangabe (Referer)", s.an("static.kino.de").length >= 1 && s.an("static.kino.de").every(a => !("referer" in a.kopf) && a.methode === "GET"));

    // Abrufe an kino.de
    const api = () => s.an("kntkapi.apps.stroeermb.de");
    p.eq("Kino: je Kino genau ein Abruf (Reiter und Hintergrund teilen ihn)", api().map(a => a.methode + " " + a.url), ["GET https://kntkapi.apps.stroeermb.de/api/cinema/3209/", "GET https://kntkapi.apps.stroeermb.de/api/cinema/1081/"]);
    p.eq("Kino: Abruf ohne Seitenadresse, Kennung, Passwort oder Cookie", api().map(a => Object.keys(a.kopf).filter(k => /referer|cookie|castle|authorization/.test(k))), [[], []]);

    // anderer Tag
    await tag(s, "Do.");
    p.eq("Kino morgen: Tag gewählt", (await tage(s)).filter(t => t.endsWith("✓")), ["Do., 14.01. ✓"]);
    p.eq("Kino morgen: Titel, Genre und Fassung mit HTML stehen wörtlich da", await filme(s), [
      `${XSS} „Gleis" & 'Weiche' | <b>fett</b> · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 17:00 <i>OV</i>`,
      "Der letzte Fahrplan [Treffer] | Drama, Krimi · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 18:00"]);
    p.eq("Kino: aus fremdem Text entsteht kein Element", await s.js(() => [document.querySelectorAll('#films [onerror], #films img[src="x"], #films strong *, #films .film .muted *, #films .times i *').length,
      document.querySelector("#films .film img").getAttribute("src")]), [0, 'https://static.kino.de/plakate/p.png" onerror="alert(1)']);
    await tag(s, "Di.");
    p.eq("Kino Dienstag: halber Preis, grün", await filme(s), ["Der letzte Fahrplan [Treffer] | Drama, Krimi · 118 min · FSK 12 | grün 7,75 € (Recliner / Sofa 6,50 €): 18:00"]);
    await tag(s, "Fr.");
    p.eq("Kino Freitag: nur der Film dieses Tages", await filme(s), ["Altes Signal | Drama · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 12:00"]);

    // anderes Kino
    await s.tippe('#cinema-pick .chip[data-c="1081"]');
    await s.warte(() => document.querySelector("#films .kino-hinweis")?.textContent.includes("Premium-Sessel"), { was: "Mathäser gezeigt" });
    p.eq("Mathäser gewählt: Reiter und Tag (wieder heute)", [await kinos(s), await tage(s)], [["Cineplex Germering", "Mathäser ✓", "Kino-Events", "Bergson"], ["Heute ✓"]]);
    p.eq("Mathäser: Preise aus data/kino.json – günstig grün, Saal K6, Dolby, Sonderpreis, ohne Premium, Preis offen; 3D fehlt", await filme(s), [
      "Ärger im Stellwerk | Drama · 118 min · FSK 12 | ab 12,00 € (Sonderpreis): 18:00",
      "Der letzte Fahrplan [Treffer] | Drama · 118 min · FSK 12 | grün 14,49 € (vor 18 Uhr): 14:30 | 17,49 € (ab 18 Uhr): 20:15 OV | 18,99 € (ab 18 Uhr · Kino 6): 20:15",
      "Nordlicht über Aubing | Drama · 118 min · FSK 12 | 19,50 € (vor 18 Uhr · Dolby, ohne Premium): 17:00",
      "Spätvorstellung ohne Preis | Drama · 118 min · FSK 12 | – (Preis offen): 22:00",
      "Weiche Sieben | Drama · 118 min · FSK 12 | grün 11,99 € (vor 18 Uhr · ohne Premium): 15:00",
    ]);
    p.eq("Mathäser: Hinweis nennt den Stand der Preise", await hinweis(s), "Preise für den Premium-Sessel, berechnet aus Programm und Preisliste des Kinos (Stand 13.01., 09:00). Grün = günstiger als der Abendpreis des Tages. 3D ist ausgeblendet. Der genaue Preis steht beim Ticketkauf.");
    p.eq("Mathäser: Saal steht als Hinweis am Link", await s.js(() => [...document.querySelectorAll("#films .times a")].map(a => a.title)), ["Kino 5", "Kino 5", "Kino 5, OV", "(m)K6", "Dolby Cinema", "", "Kino 5"]);
    p.eq("Kinowahl: kein neuer Abruf (Programm war schon da), Wahl steht im Speicher des Geräts", [api().length, await s.js(() => localStorage.getItem("cinema"))], [2, '"1081"']);

    // Merkliste: Treffer im Kino, Sprung zum Kino des Films
    p.eq("Merkliste: Film-Treffer je Kino", await s.js(() => [...document.querySelectorAll("#kw-hits .pz.hit")].map(e => e.textContent.replace(/\s+/g, " ").trim())), ["🎬Der letzte FahrplanMathäser Filmpalast", "🎬Der letzte FahrplanCineplex Germering"]);
    p.eq("Merkliste: Zahl der Treffer am Symbol „Freizeit“", await s.js(() => [document.querySelector("#nav-freizeit").dataset.n, document.querySelector("#nav-freizeit").getAttribute("aria-label")]), ["2", "Freizeit – 2 Treffer der Merkliste"]);
    await s.tippe('#kw-hits a[data-c="3209"]');
    await s.warte(() => document.querySelector("#films .kino-hinweis")?.textContent.includes("Recliner"), { was: "Germering gezeigt" });
    p.eq("Merkliste: Tipp auf den Treffer öffnet das Kino des Films", [await kinos(s), await s.js(() => location.hash)], [["Cineplex Germering ✓", "Mathäser", "Kino-Events", "Bergson"], "#freizeit"]);

    // „Neu im Kino“: Start in den letzten 7 bzw. nächsten 21 Tagen, aus beiden Kinos, das Nächste zuerst
    p.eq("Neu im Kino: Liste", await neuImKino(s), ["Weiche SiebenStart 15.01. · Mathäser", "Der letzte Fahrplanseit So., 10.01. · Mathäser, Cineplex [Treffer]", "Nordlicht über AubingStart 23.01. · Cineplex"]);
    await s.tippe('#kev a.film-n[data-c="1081"]');
    await s.warte(() => document.querySelector("#films .kino-hinweis")?.textContent.includes("Premium-Sessel"), { was: "Mathäser gezeigt" });
    p.eq("Neu im Kino: Tipp öffnet das Kino, in dem der Film läuft", await kinos(s), ["Cineplex Germering", "Mathäser ✓", "Kino-Events", "Bergson"]);

    // Neuladen: Kinowahl bleibt, Tag beginnt wieder bei heute
    await s.neuLaden(); await da(s);
    await s.warte(() => document.querySelector("#films .kino-hinweis")?.textContent.includes("Premium-Sessel"), { was: "Mathäser nach dem Neuladen" });
    p.eq("Neuladen: gewähltes Kino bleibt", [await kinos(s), (await filme(s)).length], [["Cineplex Germering", "Mathäser ✓", "Kino-Events", "Bergson"], 5]);
    const vor = api().length;
    await s.zeit(STD);                                 // (dabei springt die Seite nach 2 min Ruhe zur Übersicht)
    p.eq("Kino: stündlich neu geladen – je Kino ein Abruf", api().slice(vor).map(a => a.url.slice(-6)).sort(), ["/1081/", "/3209/"]);
    p.eq("Kino: Preise ebenfalls stündlich", s.an("data/kino.json").length, 3);
    await s.gehe("freizeit"); await s.tippe('#cinema-pick .chip[data-c="3209"]');
    await s.warte(() => document.querySelector('#films a[href="#"][target="_blank"]'), { was: "Germering mit unsicherem Link" });
    p.eq("unsicherer Ticket-Link: Antippen öffnet nichts (auch nicht die Seite selbst in einem neuen Tab)", await s.js(() => {
      const a = document.querySelector('#films a[href="#"][target="_blank"]'), e = new MouseEvent("click", { bubbles: true, cancelable: true });
      return a ? [a.dispatchEvent(e), e.defaultPrevented] : "kein Link"; }), [false, true]);
    await s.zu();
  }

  // ---------- Laden, Vorstellung beginnt, Preise fehlen
  {
    let frei; const tor = new Promise(r => { frei = r; });
    const prog = () => { const g = germering(U); g.showtimes.push(vorst(12, U + MIN)); return g; };
    const s = await p.seite({ laden: false, quellen: [kino(3209, async () => { await tor; return prog(); }), kino(1081, async () => { await tor; return mathaeser(U); }), PLAKAT, KEIN_PROGRAMM(U)] });
    await s.cdp("Page.navigate", { url: BASIS + "#freizeit" });   // (ohne s.lade: das wartete auf die zurückgehaltene Antwort)
    await s.warte(() => document.readyState === "complete" && /Lade Kinoprogramm/.test(document.querySelector("#kev")?.textContent || ""), { was: "Seite steht, Kino lädt noch" });
    p.eq("Kino lädt: Hinweis statt Liste, keine Tage", await s.js(() => [document.querySelector("#films").textContent, document.querySelector("#day-pick").children.length]), ["Lade Programm…", 0]);
    p.eq("Neu im Kino lädt: Hinweis", (await neuImKino(s)), ["Lade Kinoprogramm…"]);
    frei(); await da(s);
    p.eq("Kino geladen: Vorstellung in einer Minute ist noch nicht blass", (await filme(s))[2], "Nordlicht über Aubing | Dokumentarfilm · 152 min · FSK 0 | 17,50 € (Recliner / Sofa 15,00 €): 10:31, 19:30 OmU/Dolby Atmos");
    await s.zeit(90e3);
    await tag(s, "Heute");                             // neu zeichnen wie nach jedem Tipp
    p.eq("Kino: begonnene Vorstellung wird blass", (await filme(s))[2], "Nordlicht über Aubing | Dokumentarfilm · 152 min · FSK 0 | 17,50 € (Recliner / Sofa 15,00 €): 10:31 vorbei, 19:30 OmU/Dolby Atmos");
    // Mathäser ohne data/kino.json (Datei fehlt): Programm steht trotzdem da, Preise offen
    await s.tippe('#cinema-pick .chip[data-c="1081"]');
    await s.warte(() => document.querySelector("#cinema-pick .chip[data-c='1081']").getAttribute("aria-pressed") === "true" && document.querySelector("#films .film"), { was: "Mathäser ohne Preise" });
    p.eq("Mathäser ohne Preisdatei: Programm ohne Preise", (await filme(s)).slice(0, 2), ["Ärger im Stellwerk | Drama · 118 min · FSK 12 | –: 18:00", "Der letzte Fahrplan | Drama · 118 min · FSK 12 | –: 14:30, 20:15 OV, 20:15"]);
    p.eq("Mathäser ohne Preisdatei: sagt „nicht verfügbar“ statt ewig „wird geladen“", await s.text("#films .kino-hinweis"), "Preise gerade nicht verfügbar – der genaue Preis steht beim Ticketkauf.");
    await s.zu();
  }

  // ---------- Tageswechsel um Mitternacht
  {
    const N = Date.UTC(2027, 0, 13, 22, 59, 10), T0 = mitternacht(N);          // Mittwoch, 23:59:10 Uhr
    const prog = { name: "Cineplex Germering", movies: [film(31, "Nachtzug nach Gestern"), film(32, "Der letzte Fahrplan")],
      showtimes: [vorst(31, T0 + 21 * STD), vorst(32, T0 + 20 * STD), vorst(32, T0 + TAG + 14 * STD), vorst(32, T0 + TAG + 15 * MIN)] };
    const s = await p.seite({ hash: "freizeit", uhr: N, speicher: { keywords: ["nachtzug", "fahrplan"] }, quellen: [kino(3209, prog), kino(1081, { name: "Mathäser Filmpalast", movies: [], showtimes: [] }), KEIN_PROGRAMM(N)] });
    await da(s);
    p.eq("vor Mitternacht: heute (alles vorbei) und morgen", [await tage(s), await filme(s)], [["Heute ✓", "Do., 14.01."],
      ["Der letzte Fahrplan [Treffer] | Drama · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 20:00 vorbei", "Nachtzug nach Gestern [Treffer] | Drama · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 21:00 vorbei"]]);
    p.eq("vor Mitternacht: beide Filme sind Treffer der Merkliste", await s.js(() => [...document.querySelectorAll("#kw-hits .pz.hit a")].map(a => a.textContent)), ["Nachtzug nach Gestern", "Der letzte Fahrplan"]);
    await s.zeit(40e3); await s.taste("Shift"); await s.zeit(40e3);            // 00:00:30 Uhr; die Taste hält die Seite auf „Freizeit“
    p.eq("nach Mitternacht: die Seite bleibt auf „Freizeit“", await s.js(() => location.hash), "#freizeit");
    p.eq("nach Mitternacht: der neue Tag ist „Heute“, der alte ist weg", [await tage(s), await filme(s)], [["Heute ✓"],
      ["Der letzte Fahrplan [Treffer] | Drama · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 00:15, 14:00"]]);
    p.eq("nach Mitternacht: Film ohne kommende Vorstellung ist kein Treffer mehr", await s.js(() => [[...document.querySelectorAll("#kw-hits .pz.hit a")].map(a => a.textContent), document.querySelector("#nav-freizeit").dataset.n]), [["Der letzte Fahrplan"], "1"]);
    await s.zu();
  }

  // ---------- Sommerzeit, kurz nach Mitternacht, Gerät in fremder Zeitzone: es zählt der Tag in München
  {
    const S = Date.UTC(2027, 5, 26, 22, 30), T0 = mitternacht(S);              // Sonntag, 27.6.2027, 00:30 Uhr (MESZ)
    const prog = { name: "Cineplex Germering", movies: [film(41, "Der letzte Fahrplan")],
      showtimes: [vorst(41, T0 - 60 * MIN), vorst(41, T0 + 45 * MIN), vorst(41, T0 + 20 * STD), vorst(41, T0 + 2 * TAG + 15 * MIN), vorst(41, T0 + TAG + 23 * STD + 50 * MIN)] };
    const s = await p.seite({ hash: "freizeit", uhr: S, zone: "America/Los_Angeles", quellen: [kino(3209, prog), kino(1081, "aus"), KEIN_PROGRAMM(S)] });
    await da(s);
    p.eq("Sommerzeit: Tage nach Münchner Kalender (gestern 23:00 Uhr fehlt)", await tage(s), ["Heute ✓", "Mo., 28.06.", "Di., 29.06. · −50 %"]);
    p.eq("Sommerzeit: Uhrzeiten in Münchner Zeit", await filme(s), ["Der letzte Fahrplan | Drama · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 00:45, 20:00"]);
    await tag(s, "Mo.");
    p.eq("Sommerzeit: Montag 23:50 Uhr gehört zum Montag (voller Preis)", await filme(s), ["Der letzte Fahrplan | Drama · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 23:50"]);
    await tag(s, "Di.");
    p.eq("Sommerzeit: Dienstag 00:15 Uhr gehört zum Kinotag (halber Preis)", await filme(s), ["Der letzte Fahrplan | Drama · 118 min · FSK 12 | grün 7,75 € (Recliner / Sofa 6,50 €): 00:15"]);
    await s.zu();
  }

  // ---------- Reserve-Programm Germering: kino.de liefert nichts → eigene Datei; kino.de liefert wieder → kino.de; Ausfall → das Alte bleibt
  {
    let api = "leer";
    const s = await p.seite({ hash: "freizeit", quellen: [kino(3209, () => api === "aus" ? "aus" : api === "leer" ? LEER_G : germering(U)), kino(1081, LEER_M), datei("kino-germering", () => reserve(U, U - 4 * STD)), PLAKAT, KEIN_PROGRAMM(U)] });
    await da(s);
    p.eq("Reserve: nur heute und kommende Tage (gestern fehlt)", await tage(s), ["Heute ✓", "Do., 14.01."]);
    p.eq("Reserve: Programm aus der eigenen Datei, Laufzeit offen", await filme(s), ["Der letzte Fahrplan |  | ab 15,50 € (Recliner / Sofa 13,00 € / Laufzeit offen, ggf. + Überlänge): 09:00 vorbei, 20:00"]);
    p.eq("Reserve: Hinweis nennt Quelle und Stand", await hinweis(s), HIN_GER + " Programm laut kino-zeit.de (Stand 13.01., 06:30), weil kino.de zurzeit nichts liefert.");
    await tag(s, "Do.");
    p.eq("Reserve: Titel wörtlich, unsicherer Link wird „#“", [await filme(s), await s.js(() => [document.querySelector("#films .times a").getAttribute("href"), document.querySelectorAll("#films strong *").length])],
      [[`${XSS} am Bahnsteig |  | ab 15,50 € (Recliner / Sofa 13,00 € / Laufzeit offen, ggf. + Überlänge): 18:00`], ["#", 0]]);
    p.eq("Reserve: genau ein Abruf der Datei", s.an("data/kino-germering.json").length, 1);
    await s.tippe('#cinema-pick .chip[data-c="1081"]');
    p.eq("Mathäser ohne Programm: klarer Hinweis mit Link zum Kino", [await leer(s), await s.js(() => { const a = document.querySelector("#films .kino-leer a"); return [a.href, a.target, a.rel]; }), await tage(s)],
      ["Programm gerade nicht verfügbar. Die Quelle kino.de liefert für das Mathäser Filmpalast zurzeit keine Vorstellungen – deshalb fehlen hier Programm und Preise. Das aktuelle Programm steht beim Kino selbst: mathaeser.de.",
        ["https://www.mathaeser.de/", "_blank", "noopener noreferrer"], []]);
    await s.tippe('#cinema-pick .chip[data-c="3209"]');
    api = "voll"; await s.zeit(STD); await s.gehe("freizeit"); await da(s); await tag(s, "Heute");
    p.eq("kino.de liefert wieder: kino.de hat Vorrang, Hinweis auf die Reserve ist weg", [await hinweis(s), (await filme(s)).length, (await tage(s)).length], [HIN_GER, 4, 8]);
    api = "aus"; await s.zeit(STD); await s.gehe("freizeit");
    p.eq("kino.de fällt aus: das geladene Programm bleibt stehen", [await hinweis(s), (await filme(s)).length, await leer(s)], [HIN_GER, 4, null]);
    p.eq("kino.de fällt aus: es wurde wirklich neu gefragt", s.an("/cinema/3209/").length, 3);
    await s.zu();
  }
  // Reserve nur, solange sie taugt: jünger als 30 h, nicht aus der Zukunft, mit kommender Vorstellung
  for (const [name, api, datei_, soll] of [
    ["kino.de nicht erreichbar, Reserve frisch: Reserve gilt", "aus", reserve(U, U - 29 * STD), "1 Film"],
    ["kino.de leer, Reserve älter als 30 h: Hinweis statt altem Programm", LEER_G, reserve(U, U - 31 * STD), NICHTS_G],
    ["kino.de leer, Reserve mit Stand in der Zukunft: nicht verwendet", LEER_G, reserve(U, U + STD), NICHTS_G],
    ["kino.de leer, Reserve ohne kommende Vorstellung: nicht verwendet", LEER_G, reserve(U, U - STD, { nurAlt: true }), NICHTS_G],
    ["kino.de leer, Reserve unlesbar: Hinweis", LEER_G, { stand: iso(U), movies: "nein" }, NICHTS_G],
    ["kino.de nicht erreichbar, keine Reserve: Fehler mit Grund", "aus", { status: 404, text: "fehlt" }, "Programm nicht abrufbar (keine Verbindung)."],
    ["kino.de antwortet mit Fehler: Fehler mit Nummer", { status: 500, text: "kaputt" }, { status: 404, text: "fehlt" }, "Programm nicht abrufbar (500)."],
    ["kino.de antwortet mit Unsinn: Fehler", { name: "Cineplex Germering", movies: "nein", showtimes: [] }, { status: 404, text: "fehlt" }, "Programm nicht abrufbar (unerwartete Antwort)."],
    ["kino.de antwortet mit HTML statt JSON: Fehler", { text: "<html>Wartung</html>" }, { status: 404, text: "fehlt" }, null],
  ]) {
    const s = await p.seite({ hash: "freizeit", quellen: [kino(3209, api), kino(1081, LEER_M), datei("kino-germering", datei_), KEIN_PROGRAMM(U)] });
    await da(s);
    const ist = (await filme(s)).length ? (await filme(s)).length + " Film" : await leer(s);
    if (soll === null) p.wahr(name, /^Programm nicht abrufbar \(.+\)\.$/.test(ist)); else p.eq(name, ist, soll);
    if (soll === NICHTS_G) p.eq(name + " (Link zum Kino)", await s.js(() => document.querySelector("#films .kino-leer a").href), "https://www.cineplex.de/germering/");
    await s.zu();
  }
  // Reserve läuft ab, während die Seite offen ist
  {
    const s = await p.seite({ hash: "freizeit", quellen: [kino(3209, LEER_G), kino(1081, LEER_M), datei("kino-germering", reserve(U, U - 29.5 * STD)), KEIN_PROGRAMM(U)] });
    await da(s);
    p.eq("Reserve 29,5 h alt: gilt noch", (await filme(s)).length, 1);
    await s.zeit(STD); await s.gehe("freizeit"); await da(s);
    p.eq("Reserve eine Stunde später über 30 h alt: sie bleibt nicht stehen", [await leer(s), await tage(s)], [NICHTS_G, []]);
    await s.zu();
  }

  // ---------- Bruchstücke in der Antwort von kino.de stören nicht; hängende Verbindung endet nach 20 s
  {
    const T0 = mitternacht(U);
    const s = await p.seite({ hash: "freizeit", quellen: [KEIN_PROGRAMM(U), kino(1081, LEER_M), kino(3209, { movies: [null, 5, { id: 1, title: 7 }, film(2, "Echt")],
      showtimes: [null, 7, { showtime: 5 }, { movie: null, showtime: iso(T0 + 12 * STD) }, { movie: { id: 2 }, showtime: iso(T0 + 13 * STD), version: "OV" }, { movie: { id: 2 }, showtime: iso(T0 + 20 * STD), version: null }, { movie: { id: 2 }, showtime: "morgen abend" }] })] });
    await da(s);
    p.eq("Bruchstücke: der brauchbare Rest wird gezeigt", await filme(s), ["Echt | Drama · 118 min · FSK 12 | 15,50 € (Recliner / Sofa 13,00 €): 20:00"]);
    p.eq("Bruchstücke: unlesbare Zeit ergibt keinen Tag „Invalid Date“", (await tage(s)).filter(x => /Invalid|NaN/.test(x)), []);
    await s.zu();
  }
  {
    const s = await p.seite({ laden: false, quellen: [kino(3209, () => new Promise(() => {})), kino(1081, LEER_M), KEIN_PROGRAMM(U)] });   // Germering antwortet nie
    await s.cdp("Page.navigate", { url: BASIS + "#freizeit" });
    await s.warte(() => document.readyState === "complete" && document.querySelector("#films")?.textContent === "Lade Programm…", { was: "Seite steht, Kino hängt" });
    await s.js("__uhr.vor(21000)");                    // (nicht s.zeit: das wartete auf die Antwort, die nie kommt)
    await s.warte(() => /nicht abrufbar/.test(document.querySelector("#films").textContent), { was: "Zeitlimit erreicht" });
    p.eq("kino.de hängt: nach 20 s Fehler statt ewigem Laden", await leer(s), "Programm nicht abrufbar (Zeitüberschreitung).");
    await s.zu();
  }

  // ---------- Größen: Wand, kleines Tablett, hochkant, Handy – auch mit sehr langen Titeln ragt nichts heraus
  {
    const LANG = "Die außergewöhnlich lange Reise des Regionalexpress von Geltendorf nach Ebersberg und wieder zurück – Teil 2: Schienenersatzverkehr zwischen Pasing und Ostbahnhof";
    const prog = () => { const g = germering(U), T0 = mitternacht(U); g.movies.push(film(51, LANG, { genres: { names: ["Dokumentarfilm", "Eisenbahnfilm", "Komödie", "Abenteuer"] }, release_date: iso(U) }));
      for (let h = 11; h <= 22; h++) g.showtimes.push(vorst(51, T0 + h * STD, { version: ["OmU", "Dolby Atmos"] }));
      g.movies.push(film(52, "Schienen".repeat(10)));  // ein Wort ohne Lücke (80 Zeichen) muss umbrechen
      g.showtimes.push(vorst(52, T0 + 21 * STD)); return g; };
    const s = await p.seite({ hash: "freizeit", quellen: [kino(3209, prog), kino(1081, () => mathaeser(U)), datei("kino", () => preise(U)), PLAKAT, KEIN_PROGRAMM(U)] });
    await da(s);
    for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [390, 844]]) {
      await s.groesse(b, h); await s.taste("Shift");
      p.eq(`${b}×${h}: Kino Germering – nichts ragt heraus`, await ragt(s), []);
      p.eq(`${b}×${h}: langer Titel steht ganz da (umbrochen), alle 12 Zeiten sichtbar`, await s.js(L => { const f = [...document.querySelectorAll("#films .film")].find(x => x.querySelector("strong").textContent === L);
        return [f.querySelector("strong").scrollWidth <= f.querySelector("strong").clientWidth + 1 || f.querySelector("strong").getClientRects().length > 1, [...f.querySelectorAll(".times a")].filter(a => a.getBoundingClientRect().width > 0).length]; }, LANG), [true, 12]);
      await s.tippe('#cinema-pick .chip[data-c="1081"]');
      p.eq(`${b}×${h}: Mathäser – nichts ragt heraus`, [await ragt(s), (await filme(s)).length], [[], 5]);
      await s.tippe('#cinema-pick .chip[data-c="3209"]');
    }
    await s.zu();
  }
}
