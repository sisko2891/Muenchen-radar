// Reiter „P+R“: Auswahl, Auslastung jetzt, Verlauf, „sicher bis · voll ab“, 7 Tage, 4 Wochen, Veranstaltungen, auffällige Tage,
// Einträge der Übersicht, Takt der Abrufe – alle Daten erfunden. Grundlage ist die Vorlage pruefung/vorlagen/pr-beispiel.json (genau
// das Format, das scripts/fetch_pr.py schreibt); die Anlagen und Orte darin gibt es nicht (Musterplatz, Beispielhof, Musterarena …).
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { WURZEL } from "../browser.mjs";
import { datei, berlinTag, tagPlus } from "../welt.mjs";

const MIN = 60e3;
const VORLAGE = JSON.parse(readFileSync(join(WURZEL, "pruefung/vorlagen/pr-beispiel.json"), "utf8"));
const vorlage = () => structuredClone(VORLAGE);
const ROH = /^https:\/\/raw\.githubusercontent\.com\/sisko2891\/Muenchen-radar\/main\/data\/pr\.json/;
const PR = /\/data\/pr\.json/;                                    // Projekt und Reserve
const FREMD = /parkundride|openligadb|olympiapark/i;
const kurz = t => (t ?? "").replace(/\s+/g, " ").trim();
// weitere erfundene Anlagen (für die Höchstzahl): Kopien des Beispielhofs
function fuenf() {
  const d = vorlage();
  for (const [k, name] of [["uebungsfeld", "Übungsfeld"], ["probehalle", "Probehalle"], ["testwiese", "Testwiese"]])
    d.anlagen[k] = { ...structuredClone(d.anlagen.beispielhof), name, seite: "https://www.parkundride.de/" + k };
  return d;
}
// was ein Kasten zeigt
const kasten = (s, k) => s.js(k => {
  const b = document.querySelector(`.pr-a[data-k="${k}"]`); if (!b) return null;
  const k2 = t => t.innerText.replace(/\s+/g, " ").trim(), t = q => { const e = b.querySelector(q); return e ? k2(e) : null; }, alle = q => [...b.querySelectorAll(q)].map(k2);
  const svg = b.querySelector(".pr-chw svg"), w = b.querySelector(".pr-chw"), zelle = c => (c.classList.contains("bt") ? "B" : "") + /st-(\w)/.exec(c.className)[1] + c.textContent;
  const zellen = [...b.querySelectorAll(".pr-wo i")].map(zelle), a = b.querySelector(".pr-fuss a");
  return { name: t(".pr-kopf b"), pille: t(".pr-frei"), pilleKl: b.querySelector(".pr-frei")?.className ?? null, proz: t(".pr-p"), zeile: t(".pr-z"), stufe: b.querySelector(".pr-jetzt").className,
    balken: b.querySelector(".pr-bk i")?.style.width ?? null, marke: b.querySelector(".pr-bk u")?.style.left ?? null, vergleich: t(".pr-v"), deutlich: !!b.querySelector(".pr-v b.wa"),
    titel: t(".pr-ck .h3"), legende: t(".pr-lg"), verlauf: svg ? ["g", "b", "m", "p", "vl"].filter(c => svg.querySelector("." + c)).join(" ") : null,
    bild: svg ? [svg.getAttribute("width") == w.clientWidth, svg.getAttribute("height") == w.clientHeight] : null, sv: t(".pr-sv"),
    tage: [...b.querySelectorAll(".pr-wo>span")].slice(1).map(k2), zellen: Array.from({ length: zellen.length / 8 }, (_, i) => zellen.slice(i * 8, i * 8 + 8).join(" ")),
    lg2: t(".pr-lg2"), aus: [...b.querySelectorAll(".pr-aus span")].map(x => x.textContent ? `${x.textContent}:${/st-(\w)/.exec(x.className)[1]}${x.classList.contains("bt") ? " B" : ""}${x.classList.contains("heute") ? " heute" : ""}` : "").join("|"),
    ev: alle(".pr-e"), evKl: [...b.querySelectorAll(".pr-e")].map(x => x.className), auf: alle(".pr-auf span"), fuss: t(".pr-fuss"), link: a ? [a.href, a.target, a.rel] : null };
}, k);
const kaesten = s => s.js(() => [...document.querySelectorAll(".pr-a")].map(x => x.dataset.k));
const chips = s => s.js(() => [...document.querySelectorAll('#pr-wahl .chip')].map(c => c.firstChild.textContent + (c.disabled ? " (gesperrt)" : "") + (c.getAttribute("aria-pressed") === "true" ? " ✓" : "")));
const gespeichert = s => s.js(() => JSON.parse(localStorage.getItem("pr")));
const bereit = (s, n) => s.warte(n => document.querySelectorAll(".pr-a").length === n && [...document.querySelectorAll(".pr-chw")].every(x => x.querySelector("svg")), { was: `${n} Kästen gezeichnet` }, n);
const heuteText = async s => kurz(await s.text("#heute"));
const karten = s => s.js(() => [...document.querySelectorAll("#tageskarten a.tn")].map(x => [...x.children].map(c => c.innerText.replace(/\s+/g, " ").trim()).join(" | ")));
// die P+R-Zeilen in „Nächste Tage“ je Tag: „JJJJ-MM-TT | Zeile“
const prZeilen = s => s.js(() => [...document.querySelectorAll("#tageskarten a.tn")].flatMap(a => [...a.querySelectorAll(".tn-t.pr")].map(x => a.dataset.d + " | " + x.innerText.replace(/\s+/g, " ").trim())));
// solange jemand die Seite bedient, bleibt sie offen (sonst springt sie nach 2 min zur Übersicht): je Minute eine Taste
const warten = async (s, min) => { for (let i = 0; i < min; i++) { await s.taste("Shift"); await s.zeit(MIN); } };
const sauber = s => p => p.eq("kein Abruf beim Betreiber oder bei Veranstaltungslisten, die Auswahl steht in keiner Anfrage",
  s.abrufe.filter(a => FREMD.test(a.url) || /musterplatz|beispielhof|uebungsfeld|probehalle|testwiese/i.test(a.url + a.text + JSON.stringify(a.kopf))).map(a => a.url), []);

export default async function (p) {
  const U = p.UHR, HE = berlinTag(U), T = n => tagPlus(HE, n);   // Mittwoch, 13.1.2027, 10:30 Uhr – wie der Stand der Vorlage (10:23, jüngster Wert 10:21)

  // ---------- ohne Auswahl: kein Abruf; Liste erst auf Wunsch; Auswahl, Speicher, Neuladen
  {
    const s = await p.seite({ quellen: [[ROH, () => vorlage()]] });
    await s.zeit(31 * MIN);
    p.eq("ohne Auswahl: auf der Übersicht in 31 min kein Abruf für P+R", s.an(PR).length, 0);
    await s.gehe("pr");
    p.eq("ohne Auswahl: Aufforderung mit Knopf, keine Kästen, Kopfzeile", [kurz(await s.text("#pr-wahl")), await kaesten(s), await s.text("#pr-stand"), await s.js(() => document.querySelector("#pr-wahl-k").hidden)],
      ["WELCHE P+R-ANLAGEN SOLLEN HIER STEHEN? Bis zu 4 Anlagen – die Auswahl bleibt auf diesem Gerät. Anlagen zeigen", [], "Auslastung der Park-and-Ride-Anlagen", true]);
    await s.taste("Shift"); await s.zeit(90e3);
    p.eq("ohne Auswahl: auch der offene Reiter ruft nichts ab", s.an(PR).length, 0);
    await s.tippe('[data-pr="laden"]');
    await s.warte(() => document.querySelector("#pr-wahl .chip"), { was: "Auswahl gezeigt" });
    p.eq("„Anlagen zeigen“: ein Abruf, alle Anlagen alphabetisch mit Plätzen", [s.an(PR).length, await chips(s), await s.js(() => document.querySelector('#pr-wahl .chip[data-k="musterplatz"] small').textContent)],
      [1, ["Beispielhof", "Musterplatz"], "400 Plätze"]);
    await s.tippe('.chip[data-k="musterplatz"]');
    p.eq("erste Anlage gewählt: Kasten da, Auswahl bleibt offen, gespeichert als Liste", [await kaesten(s), await s.js(() => document.querySelector("#pr-wahl").hidden), await gespeichert(s), await s.js(() => !!document.querySelector('[data-pr="fertig"]'))],
      [["musterplatz"], false, ["musterplatz"], true]);
    await s.tippe('.chip[data-k="beispielhof"]');
    p.eq("zweite Anlage: in der Reihenfolge der Wahl", [await kaesten(s), await gespeichert(s)], [["musterplatz", "beispielhof"], ["musterplatz", "beispielhof"]]);
    await s.tippe('[data-pr="fertig"]');
    p.eq("„Fertig“ schließt die Auswahl, Knopf „Auswahl“ erscheint", [await s.js(() => document.querySelector("#pr-wahl").hidden), await s.js(() => document.querySelector("#pr-wahl-k").hidden)], [true, false]);
    await s.tippe("#pr-wahl-k");
    p.eq("„Auswahl“ öffnet sie wieder", [await s.js(() => document.querySelector("#pr-wahl").hidden), await s.js(() => document.querySelector("#pr-wahl-k").getAttribute("aria-expanded")), await chips(s)], [false, "true", ["Beispielhof ✓", "Musterplatz ✓"]]);
    await s.neuLaden(); await bereit(s, 2);
    p.eq("neu geladen: Auswahl ist noch da, Auswahl zu", [await kaesten(s), await s.js(() => document.querySelector("#pr-wahl").hidden)], [["musterplatz", "beispielhof"], true]);
    p.eq("gelesen wird die Auswertung aus dem Projekt (keine Reserve nötig)", [s.an(ROH).length >= 2, s.an("/Muenchen-radar/data/pr.json").length], [true, 0]);
    sauber(s)(p);
    await s.zu();
  }

  // ---------- Höchstzahl, Sortierung mit Umlaut, kaputter Speicher, unbekannte Anlagen
  {
    const s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => fuenf()]] });
    await bereit(s, 1);
    await s.tippe("#pr-wahl-k");
    p.eq("Auswahl alphabetisch (Ü wie U)", await chips(s), ["Beispielhof", "Musterplatz ✓", "Probehalle", "Testwiese", "Übungsfeld"]);
    for (const k of ["uebungsfeld", "testwiese", "beispielhof"]) await s.tippe(`.chip[data-k="${k}"]`);
    p.eq("vier gewählt: die fünfte lässt sich nicht wählen", [await chips(s), await gespeichert(s)],
      [["Beispielhof ✓", "Musterplatz ✓", "Probehalle (gesperrt)", "Testwiese ✓", "Übungsfeld ✓"], ["musterplatz", "uebungsfeld", "testwiese", "beispielhof"]]);
    await s.tippe('.chip[data-k="probehalle"]');
    p.eq("gesperrter Knopf ändert nichts", (await gespeichert(s)).length, 4);
    await s.tippe('.chip[data-k="testwiese"]');
    p.eq("abwählen: Anlage weg, Reihenfolge bleibt, die fünfte ist wieder wählbar", [await kaesten(s), (await chips(s))[2]], [["musterplatz", "uebungsfeld", "beispielhof"], "Probehalle"]);
    await s.zu();
    for (const kaputt of ["{", '"musterplatz"', '{"wahl":["musterplatz"]}', "[1,null,{}]", "5"]) {
      const s = await p.seite({ hash: "pr", speicher: { pr: kaputt }, quellen: [[ROH, () => vorlage()]] });
      await s.zeit(6e3);
      p.eq(`Speicher „${kaputt}“: Aufforderung, kein Abruf`, [await s.js(() => document.querySelector("#pr-wahl").hidden), await kaesten(s), s.an(PR).length], [false, [], 0]);
      await s.zu();
    }
    const v = await p.seite({ hash: "pr", speicher: { pr: ["gibtsnicht", "musterplatz", "musterplatz", 5, "a", "b", "beispielhof"] }, quellen: [[ROH, () => vorlage()]] });
    await bereit(v, 1);
    p.eq("unbekannte Anlagen werden übergangen, doppelte zählen einmal, höchstens vier Einträge (die fünfte fällt weg)", await kaesten(v), ["musterplatz"]);
    await v.tippe("#pr-wahl-k"); await v.tippe('.chip[data-k="beispielhof"]');
    p.eq("neue Wahl räumt Unbekanntes aus dem Speicher", await gespeichert(v), ["musterplatz", "beispielhof"]);
    await v.zu();
  }

  // ---------- Anzeige der Vorlage: alle Teile
  {
    const s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz", "beispielhof"] }, quellen: [[ROH, () => vorlage()]] });
    await bereit(s, 2);
    p.eq("Kopfzeile: Stand und Quelle", await s.text("#pr-stand"), "Stand 10:23 · Quelle: P+R Park & Ride GmbH · Spiele: OpenLigaDB (ODbL)");
    const k = await kasten(s, "musterplatz");
    p.eq("Kopf: Name, Pille mit „frei“ und Trend (Stufe mittel)", [k.name, k.pille, k.pilleKl], ["Musterplatz", "48 frei · füllt sich ↗", "pr-frei st-m"]);
    p.eq("jetzt: große Prozentzahl, belegt und Stand", [k.proz, k.zeile, k.stufe], ["88%", "352 von 400 belegt · Stand 10:21", "pr-jetzt st-m"]);
    p.eq("Balken mit Marke „üblich“ (Median 10:00 und 10:30: 80 %)", [k.balken, k.marke, k.vergleich, k.deutlich], ["88%", "80%", "etwa wie üblich · üblich 80 %", false]);
    p.eq("Verlauf: gemessen, Band und Median, Prognose, Linie „voll“; füllt seine Fläche", [k.titel, k.legende, k.verlauf, k.bild], ["HEUTE üblich aus 6 Tagen Mo–Do", "gemessen üblich Prognose", "g b m p vl", [true, true]]);
    p.eq("sicher bis · voll ab (an k von n)", k.sv, "Plätze sicher bis ~9:00 · voll ab ca. 10:00 (an 2 von 6 Tagen Mo–Do)");
    p.eq("7 Tage: Tage", k.tage, ["heute", "Do 14.", "Fr 15.", "Sa 16.", "So 17.", "Mo 18.", "Di 19."]);
    p.eq("7 Tage: eigen gefüllt, Betreiber umrandet (B), unbekannt „?“, Veranstaltung ◆", k.zellen, [
      "g g m m u? g g u◆?", "g g m m g g g g", "Bg Bg Bm Bg Bg Bg Bg Bg", "Bg Bg Bg Bg Bg Bg Bg Bg", "Bg Bg Bg Bg Bg Bg Bg Bg", "g g m m g g g g", "u? u? u? u? u? u? u? u?"]);
    p.eq("7 Tage: Legende", k.lg2, "wenig mittel voll Betreiber-Muster ? unbekannt ◆ Veranstaltung");
    p.eq("4 Wochen: Kalender ab Montag, Tagesspitze, heute umrandet, Veranstaltung ◆", k.aus, "||13◆:m heute|14:m|15:u");
    p.eq("Veranstaltungen der nächsten 7 Tage mit Stand", [k.ev, k.evKl], [["heute 20:30 Musterarena: FC Muster – SV Beispiel vermutet noch zu wenig gemessen (2 von 5)",
      "Sa 16.1.–24.1. Testwiese: Probefest ohne Wirkung keine messbare Wirkung (8 Events)"], ["pr-e vermutet", "pr-e keine"]]);
    p.eq("auffällig voll", k.auf, ["Fr 8.1. 97 % statt üblich 60 %"]);
    p.eq("Link zum Betreiber: nur ein Link, neues Fenster, ohne Rückverweis", [k.fuss, k.link], ["400 Plätze · beim Betreiber", ["https://www.parkundride.de/musterplatz", "_blank", "noopener noreferrer"]]);
    const b = await kasten(s, "beispielhof");
    p.eq("ohne jüngsten Wert: keine Angabe, keine Pille; zu wenig Tage: kein Verlauf, Hinweis auf die eigene Prognose",
      [b.pille, b.proz, b.zeile, b.verlauf, b.sv, b.zellen, b.aus, b.ev, b.auf], [null, "–", "gerade keine Angabe", null, "Eigene Prognose nach 4 Tagen Mo–Do – bisher 1", ["Bg Bg Bg Bg Bg Bg Bg Bg"], "", [], []]);
    p.eq("keine Pille in der Übersicht", await s.js(() => /P\+R/.test(document.querySelector("#status")?.textContent || "")), false);
    sauber(s)(p);
    await s.zu();
  }

  // ---------- Spielarten: Trend, deutlich voller/leerer, ganztags sicher, nie voll, Tagesart, drei Stände, Uhrzeit offen, böse Texte
  {
    const lauf = async (aendern, k = "musterplatz") => {
      const d = vorlage(); aendern(d);
      const s = await p.seite({ hash: "pr", speicher: { pr: [k] }, quellen: [[ROH, () => d]] });
      await s.warte(() => document.querySelector(".pr-a"), { was: "Kasten" });
      const r = await kasten(s, k); r.html = await s.js(() => document.querySelector('section[data-seite="pr"]').innerHTML); r.x = await s.js(() => window.__x); await s.zu(); return r;
    };
    const jetzt = o => d => Object.assign(d.anlagen.musterplatz.jetzt, o);
    let k = await lauf(jetzt({ belegt: 388, frei: 12, proz: 97, trend: "ab" }));
    p.eq("97 % statt üblich 80 %: deutlich voller, Stufe voll, leert sich", [k.pille, k.pilleKl, k.proz, k.vergleich, k.deutlich], ["12 frei · leert sich ↘", "pr-frei st-v", "97%", "deutlich voller als üblich · üblich 80 %", true]);
    k = await lauf(jetzt({ belegt: 240, frei: 160, proz: 60, trend: "gleich" }));
    p.eq("60 %: deutlich leerer, Stufe wenig, gleichbleibend", [k.pille, k.pilleKl, k.vergleich], ["160 frei · gleichbleibend", "pr-frei st-g", "deutlich leerer als üblich · üblich 80 %"]);
    k = await lauf(jetzt({ trend: null, belegt: 470, proz: 100, frei: 0 }));
    p.eq("ohne Trend nur „frei“; Überzählung: belegt höchstens die Plätze", [k.pille, k.zeile], ["0 frei", "400 von 400 belegt · Stand 10:21"]);
    k = await lauf(d => { Object.assign(d.anlagen.musterplatz, { sicher_bis: 1440, voll: null, tagesart: "sa" }); });
    p.eq("ganztags sicher, nie voll, Tagesart Samstag", [k.sv, k.titel], ["Plätze sicher ganztags · bisher an keinem von 6 Samstagen voll", "HEUTE üblich aus 6 Samstagen"]);
    k = await lauf(d => { d.anlagen.musterplatz.tagesart = "so"; d.anlagen.musterplatz.voll = { ab: 1065, k: 4, n: 6 }; });
    p.eq("Sonn- und Feiertage, voll ab mit Minuten", k.sv, "Plätze sicher bis ~9:00 · voll ab ca. 17:45 (an 4 von 6 Sonn- und Feiertagen)");
    k = await lauf(d => { d.ereignisse.push(
      { tag: T(1), beginn: 1170, ende: null, ort: "Probehalle", titel: "Konzert", art: "konzert", uhrzeit_offen: false, anlagen: { musterplatz: { stand: "belegt", text: "bei 4 von 5 Abendspielen voll, frühestens 17:40" } } },
      { tag: T(2), beginn: 1230, ende: null, ort: "Musterarena", titel: "FC Muster – SV Probe", art: "fussball", uhrzeit_offen: true, anlagen: { musterplatz: { stand: "vermutet", text: "noch zu wenig gemessen (1 von 5)" } } },
      { tag: T(7), beginn: 1200, ende: null, ort: "Musterarena", titel: "zu spät", art: "fussball", uhrzeit_offen: false, anlagen: { musterplatz: { stand: "belegt", text: "x" } } },
      { tag: T(1), beginn: 1200, ende: null, ort: "Probehalle", titel: "andere Anlage", art: "konzert", uhrzeit_offen: false, anlagen: { beispielhof: { stand: "belegt", text: "x" } } }); });
    p.eq("Veranstaltungen: alle drei Stände, Uhrzeit offen, nur diese Anlage, nur 7 Tage", [k.ev, k.evKl], [[
      "heute 20:30 Musterarena: FC Muster – SV Beispiel vermutet noch zu wenig gemessen (2 von 5)",
      "Sa 16.1.–24.1. Testwiese: Probefest ohne Wirkung keine messbare Wirkung (8 Events)",
      "morgen 19:30 Probehalle: Konzert belegt bei 4 von 5 Abendspielen voll, frühestens 17:40",
      "Fr 15.1. · Uhrzeit offen Musterarena: FC Muster – SV Probe vermutet noch zu wenig gemessen (1 von 5)"], ["pr-e vermutet", "pr-e keine", "pr-e belegt", "pr-e vermutet"]]);
    const boese = '<img src=x onerror="window.__x=1">';
    k = await lauf(d => { const a = d.anlagen.musterplatz; a.name = boese; a.seite = "javascript:window.__x=2"; d.ereignisse[0].titel = boese; d.ereignisse[0].anlagen.musterplatz.text = boese; d.quelle = boese; });
    p.eq("HTML in Name, Veranstaltung und Stand bleibt Text; unsichere Adresse wird kein Link", [k.name, k.x ?? null, /<img/i.test(k.html), k.link, k.ev[0].includes(boese)], [boese, null, false, null, true]);
  }

  // ---------- veralteter Stand: keine Angabe, Verlauf und Prognose bleiben; Wert altert bei offener Seite
  {
    const d = vorlage(); d.anlagen.musterplatz.jetzt.zeit = "2027-01-13T09:50:00+01:00";
    let s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => d]] });
    await bereit(s, 1);
    let k = await kasten(s, "musterplatz");
    p.eq("40 min alter Wert: gerade keine Angabe (mit Stand), keine Pille, Verlauf bleibt", [k.proz, k.zeile, k.pille, k.verlauf], ["–", "gerade keine Angabe (Stand 09:50)", null, "g b m p vl"]);
    await s.zu();
    s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => vorlage()]] });
    await bereit(s, 1);
    await warten(s, 20);
    p.eq("10:50 (29 min alt): Wert gilt noch", (await kasten(s, "musterplatz")).proz, "88%");
    await warten(s, 2);
    p.eq("10:52 (31 min alt): gerade keine Angabe", (await kasten(s, "musterplatz")).zeile, "gerade keine Angabe (Stand 10:21)");
    await s.zu();
    // Auswertung von gestern: ihr Verlauf zählt heute nicht, „sicher bis · voll ab“ gehört zur Tagesart von gestern; Stand mit Tag
    s = await p.seite({ hash: "pr", uhr: U + 24 * 3600e3, speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => vorlage()]] });
    await s.warte(() => document.querySelector(".pr-a"), { was: "Kasten" });
    k = await kasten(s, "musterplatz");
    p.eq("Auswertung von gestern: kein Verlauf, Stand mit Tag, 7 Tage ab heute (Donnerstag)", [k.verlauf, k.zeile, k.tage[0], k.zellen.length, await s.text("#pr-stand")],
      [null, "gerade keine Angabe (Stand Mi 13.1., 10:21)", "heute", 6, "Stand Mi 13.1., 10:23 · Quelle: P+R Park & Ride GmbH · Spiele: OpenLigaDB (ODbL)"]);
    p.eq("Auswertung von gestern: statt „sicher bis · voll ab“ der Hinweis auf die neue", k.sv, "Auswertung von gestern – die neue kommt mit dem nächsten Abgleich");
    await s.zu();
    // Sonntagabend ausgewertet, Montag früh gelesen (nachts ruht der Abgleich): nichts vom Sonntag als heutige Erwartung
    const so = vorlage(); so.stand = "2027-01-17T23:40:00+01:00";
    Object.assign(so.anlagen.musterplatz, { tagesart: "so", sicher_bis: 1440, voll: null }); so.anlagen.musterplatz.jetzt.zeit = "2027-01-17T23:38:00+01:00";
    s = await p.seite({ hash: "pr", uhr: Date.UTC(2027, 0, 18, 4, 30), speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => so]] });
    await s.warte(() => document.querySelector(".pr-a"), { was: "Kasten" });
    k = await kasten(s, "musterplatz");
    p.eq("Montag 5:30, Auswertung vom Sonntag: kein „sicher ganztags“, kein Verlauf, Stand mit Tag", [k.sv, k.verlauf, k.zeile, await s.text("#pr-stand")],
      ["Auswertung von gestern – die neue kommt mit dem nächsten Abgleich", null, "gerade keine Angabe (Stand So 17.1., 23:38)", "Stand So 17.1., 23:40 · Quelle: P+R Park & Ride GmbH · Spiele: OpenLigaDB (ODbL)"]);
    await s.zu();
    // ältere Auswertung (Abgleich ausgefallen): mit Tag
    s = await p.seite({ hash: "pr", uhr: U + 3 * 24 * 3600e3, speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => vorlage()]] });
    await s.warte(() => document.querySelector(".pr-a"), { was: "Kasten" });
    p.eq("Auswertung von vorgestern und älter: mit Tag", (await kasten(s, "musterplatz")).sv, "Auswertung vom Mi 13.1. – die neue kommt mit dem nächsten Abgleich");
    await s.zu();
  }

  // ---------- fehlende, kaputte, unbrauchbare Datei; Reserve
  {
    for (const [name, antwort] of [["404", { status: 404, text: "fehlt" }], ["kein JSON", { text: "{kaputt" }], ["Liste", { json: [1, 2] }], ["falsche Formen", { json: { stand: "gestern", anlagen: [] } }],
      ["Anlagen ohne Namen", { json: { v: 1, stand: "2027-01-13T10:23:00+01:00", anlagen: { musterplatz: { name: 5 }, x: null }, ereignisse: "x" } }]]) {
      const s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz"] }, quellen: [[ROH, antwort], datei("pr", antwort)] });
      await s.warte(() => /Abgleich/.test(document.querySelector("#pr-stand").textContent), { was: "Hinweis bei " + name });
      p.eq(`Datei ${name}: Hinweis statt Fehler, Aufforderung mit neuem Versuch`, [await s.text("#pr-stand"), await kaesten(s), kurz(await s.text("#pr-wahl")).endsWith("Erneut versuchen")],
        ["Daten noch nicht da – sie kommen mit dem nächsten Abgleich", [], true]);
      await s.zu();
    }
    // halbe Formen: alles Übrige fehlt oder ist falsch – die Seite zeichnet, was geht
    const halb = { v: 1, stand: "2027-01-13T10:23:00+01:00", stufen: "x", anlagen: { musterplatz: { name: "Musterplatz", gesamt: "400", jetzt: { zeit: "x", proz: "88" }, heute: [[1, 2], null, "x", [300]], ueblich: { n: "6", kurve: [[300, "x"]] },
      prognose: 5, voll: { ab: "10" }, sicher_bis: -5, tage: [null, { tag: "2027-01-13", f: "x" }, { tag: 5 }], ausblick: [null, { tag: "x" }], auffaellig: [null, { tag: "2027-01-08" }], seite: 7 } },
      ereignisse: [null, { tag: "2027-01-13", anlagen: { musterplatz: null } }, { tag: "2027-01-13", beginn: "x", anlagen: { musterplatz: { stand: "?", text: 5 } } }] };
    const s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz"] }, quellen: [[ROH, halb]] });
    await s.warte(() => document.querySelector(".pr-a"), { was: "Kasten" });
    const k = await kasten(s, "musterplatz");
    p.eq("halbe Formen: Name, keine Angabe, ohne „undefined“, „NaN“ oder „null“", [k.name, k.proz, /undefined|NaN|\bnull\b|\[object/.test(await s.text('section[data-seite="pr"]'))], ["Musterplatz", "–", false]);
    await s.gehe("start"); await s.zeit(11e3);
    p.eq("halbe Formen: Übersicht steht", /undefined|NaN|\[object/.test(await s.text("#heute")), false);
    await s.zu();
    // Tage, die es nicht gibt (13. Monat, 32. Tag, 30. Februar): übergangen, alle Kästen stehen, nirgends „undefined“
    {
      const d = vorlage(), a = d.anlagen.musterplatz;
      a.tage[1].tag = "2027-13-01"; a.tage[2].tag = "2027-01-32"; a.ausblick[1].tag = "2027-13-01"; a.ausblick[2].tag = "2027-02-30"; a.tagesart = "constructor";
      a.auffaellig.push({ tag: "2027-01-32", proz: 90, ueblich: 50 });
      d.ereignisse.push({ tag: "2027-13-01", beginn: 1200, ende: null, ort: "Probehalle", titel: "Nie", art: "konzert", uhrzeit_offen: false, anlagen: { musterplatz: { stand: "belegt", text: "x" } } },
        { tag: T(1), beginn: 1200, ende: "2027-01-32", ort: "Probehalle", titel: "Kaputtes Ende", art: "konzert", uhrzeit_offen: false, anlagen: { musterplatz: { stand: "vermutet", text: "x" } } });
      const s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz", "beispielhof"] }, quellen: [[ROH, () => d]] });
      await bereit(s, 2);
      const k = await kasten(s, "musterplatz");
      p.eq("unmögliche Tage: übergangen, beide Kästen, ohne „undefined“ oder Programmtext", [await kaesten(s), k.tage, k.aus, k.auf, k.ev.filter(x => /Nie|Kaputtes/.test(x)),
        /undefined|NaN|native code|\[object/.test(await s.text('section[data-seite="pr"]'))],
        [["musterplatz", "beispielhof"], ["heute", "Sa 16.", "So 17.", "Mo 18.", "Di 19."], "||13◆:m heute", ["Fr 8.1. 97 % statt üblich 60 %"], ["morgen 20:00 Probehalle: Kaputtes Ende vermutet x"], false]);
      await s.zu();
    }
    // bricht das Zeichnen einer Anlage trotzdem ab, stehen die anderen Kästen (hier: Fehler beim Lesen ihrer auffälligen Tage)
    {
      const d = vorlage(); delete d.anlagen.beispielhof.auffaellig;
      const s = await p.seite({ hash: "pr", speicher: { pr: ["beispielhof", "musterplatz"] }, quellen: [[ROH, () => d]],
        vorher: () => { Object.defineProperty(Object.prototype, "auffaellig", { get() { throw new Error("Prüfung"); }, configurable: true }); } });
      await s.warte(() => document.querySelectorAll(".pr-a").length === 2, { was: "zwei Kästen" });
      p.eq("eine kaputte Anlage verdrängt die anderen nicht", [await kaesten(s), await s.js(() => document.querySelector('.pr-a[data-k="beispielhof"]').innerText.replace(/\s+/g, " ").trim()), (await kasten(s, "musterplatz")).proz],
        [["beispielhof", "musterplatz"], "Beispielhof Daten dieser Anlage gerade nicht lesbar", "88%"]);
      await s.zu();
    }
    // Projekt nicht erreichbar: die mitveröffentlichte Fassung ist die Reserve – eine ältere ersetzt die neuere aber nicht
    let rohDa = true, reserve = null;
    const neuer = vorlage(); neuer.stand = "2027-01-13T10:33:00+01:00"; Object.assign(neuer.anlagen.musterplatz.jetzt, { zeit: "2027-01-13T10:31:00+01:00", belegt: 360, frei: 40, proz: 90 });
    const r = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => rohDa ? vorlage() : { status: 500, text: "" }], datei("pr", () => reserve ?? { status: 404, text: "" })] });
    await bereit(r, 1);
    rohDa = false; reserve = vorlage(); reserve.stand = "2027-01-13T09:00:00+01:00"; reserve.anlagen.musterplatz.jetzt.proz = 5;
    await warten(r, 6);
    p.eq("ältere Reserve ersetzt die neuere Auswertung nicht", (await kasten(r, "musterplatz")).proz, "88%");
    reserve = neuer;
    await warten(r, 6);
    p.eq("neuere Reserve wird genommen", [(await kasten(r, "musterplatz")).proz, r.an("/Muenchen-radar/data/pr.json").length > 0], ["90%", true]);
    await r.zu();
  }

  // ---------- Übersicht: „Heute“ und „Nächste Tage“ nur für gewählte Anlagen und nie im Besuchsmodus
  {
    // „voll erwartet“ kommt aus der Auswertung je Veranstaltung und Anlage (voll_ab), nicht aus dem 7-Tage-Streifen (dort am 15.: kein „voll“)
    const mitTagen = d => {
      d.ereignisse.push({ tag: T(2), beginn: 1140, ende: null, ort: "Probehalle", titel: "Konzert", art: "konzert", uhrzeit_offen: false, anlagen: { musterplatz: { stand: "belegt", text: "bei 5 von 5 Konzerten voll", voll_ab: 1080 } } },
        { tag: T(3), beginn: null, ende: T(9), ort: "Testwiese", titel: "Probemarkt", art: "fest", uhrzeit_offen: false, anlagen: { beispielhof: { stand: "vermutet", text: "noch zu wenig gemessen", voll_ab: null } } });
      return d;
    };
    const auf = async (speicher, d, o = {}) => {
      const s = await p.seite({ speicher, quellen: [[ROH, () => d]], ...o });
      await s.warte(() => /Regen/.test(document.querySelector("#heute").textContent), { was: "Übersicht" }); await s.zeit(11e3);
      return s;
    };
    let s = await auf({ pr: ["musterplatz"] }, mitTagen(vorlage()));
    p.eq("Heute: Veranstaltung an der gewählten Anlage, nach Uhrzeit eingereiht", await heuteText(s),
      "HEUTE Mittwoch, 13. Januar 15:00 ☂ Regen beginnt 60 % 20:30 Musterarena: FC Muster – SV Beispiel P+R Musterplatz mehr Andrang erwartet");
    p.eq("Nächste Tage: nur Veranstaltungen mit Wirkung an gewählten Anlagen (nicht „keine“)", await karten(s), ["FR 15. | 19:00 Probehalle: Konzert P+R Musterplatz voll erwartet"]);
    await s.tippe('#zeitleiste a.e[href="#pr"]');
    p.eq("Antippen in „Heute“: Seite „P+R“", await s.js(() => location.hash), "#pr");
    await s.gehe("start"); await s.tippe("#tageskarten .tn-t.pr");
    p.eq("Antippen in „Nächste Tage“: Seite „P+R“", await s.js(() => location.hash), "#pr");
    await s.zu();
    s = await auf({ pr: ["beispielhof", "musterplatz"] }, mitTagen(vorlage()));
    p.eq("zwei Anlagen: mehrtägige Veranstaltung an jedem ihrer Tage", await karten(s), ["FR 15. | 19:00 Probehalle: Konzert P+R Musterplatz voll erwartet",
      "SA 16. | Testwiese: Probemarkt P+R Beispielhof mehr Andrang erwartet", "SO 17. | läuft Testwiese: Probemarkt P+R Beispielhof mehr Andrang erwartet"]);
    await s.zu();
    s = await auf({ pr: ["beispielhof"] }, vorlage());
    p.eq("andere Anlage gewählt: nichts von P+R in der Übersicht", [await heuteText(s), await karten(s)], ["HEUTE Mittwoch, 13. Januar 15:00 ☂ Regen beginnt 60 %", []]);
    await s.zu();
    // Pendleranlage: Im Streifen steht „voll“ im Fenster der Abendveranstaltung (die übliche Spitze bis 16 Uhr), die Auswertung
    // nennt aber kein „voll ab“ -> „mehr Andrang erwartet“; „vermutet“ nie „voll erwartet“, auch nicht mit einer Angabe
    const pendlerTage = vorlage();
    pendlerTage.ereignisse.push(
      { tag: T(1), beginn: 1170, ende: null, ort: "Probehalle", titel: "Abendspiel", art: "eishockey", uhrzeit_offen: false,
        anlagen: { musterplatz: { stand: "belegt", text: "bei 6 von 6 Abendterminen unter der Woche deutlich voller als üblich", voll_ab: null } } },
      { tag: T(2), beginn: 1170, ende: null, ort: "Probehalle", titel: "Abendspiel", art: "eishockey", uhrzeit_offen: false,
        anlagen: { musterplatz: { stand: "vermutet", text: "noch zu wenig gemessen (2 von 5)", voll_ab: 1080 } } });
    for (const i of [1, 2]) { const t = pendlerTage.anlagen.musterplatz.tage[i]; t.q = "eigen"; t.f[5] = "v"; t.e = [5, 6]; }
    s = await auf({ pr: ["musterplatz"] }, pendlerTage);
    p.eq("Nächste Tage (Pendleranlage): „voll“ im Fenster des Streifens ist kein „voll erwartet“, „vermutet“ nie", await karten(s),
      ["DO 14. | 19:30 Probehalle: Abendspiel P+R Musterplatz mehr Andrang erwartet", "FR 15. | 19:30 Probehalle: Abendspiel P+R Musterplatz mehr Andrang erwartet"]);
    await s.zu();
    // „voll ab“ in „Heute“ steht nur, wo die Auswertung für die Veranstaltung an der Anlage eins nennt (voll_ab) – die Prognose
    // (hier ohne „voll“) zählt dafür nicht; dazu „jetzt deutlich voller als üblich“
    const d = vorlage(); Object.assign(d.ereignisse[0].anlagen.musterplatz, { stand: "belegt", voll_ab: 1050 });
    Object.assign(d.anlagen.musterplatz.jetzt, { belegt: 388, frei: 12, proz: 97 });
    s = await auf({ pr: ["musterplatz"] }, d);
    p.eq("Heute: jetzt deutlich voller als üblich; voll ab laut Auswertung (voll_ab), nicht aus der Prognose", await heuteText(s),
      "HEUTE Mittwoch, 13. Januar jetzt P+R Musterplatz deutlich voller als üblich 97 % belegt · üblich 80 % 15:00 ☂ Regen beginnt 60 % 20:30 Musterarena: FC Muster – SV Beispiel P+R Musterplatz voll ab ca. 17:30");
    p.eq("„deutlich voller“ orange hervorgehoben", await s.js(() => document.querySelector('#zeitleiste a.e[href="#pr"] b .wa')?.textContent), "deutlich voller als üblich");
    await s.zu();
    // Pendleranlage, bis 16 Uhr ohnehin voll (üblich und Prognose 98 %), Veranstaltung um 19:30: „voll ab“ nur mit voll_ab der
    // Auswertung (dort zählt nur ein echter Übergang ins Volle) – nicht aus der Prognose, auch wenn sie abends „voll“ zeigt;
    // „vermutet“ nennt nie „voll ab“
    const pendler = (stand, vollAb, abends) => { const d = vorlage(), a = d.anlagen.musterplatz; d.ereignisse[0].beginn = 1170;
      Object.assign(d.ereignisse[0].anlagen.musterplatz, { stand, voll_ab: vollAb });
      a.ueblich.kurve = a.ueblich.kurve.map(([m]) => m <= 960 ? [m, 98, 96, 100] : [m, 30, 25, 35]);
      a.prognose = a.prognose.map(([m]) => [m, m <= 960 ? 98 : m >= 1080 && m <= 1200 ? abends : 30]); return d; };
    for (const [stand, vollAb, abends, soll] of [["belegt", null, 97, "mehr Andrang erwartet"], ["belegt", 1080, 30, "voll ab ca. 18:00"], ["vermutet", 1080, 97, "mehr Andrang erwartet"]]) {
      s = await auf({ pr: ["musterplatz"] }, pendler(stand, vollAb, abends));
      p.eq(`Heute (Pendleranlage, ${stand}, voll_ab ${vollAb}, Prognose abends ${abends} %): ${soll}`, await heuteText(s),
        "HEUTE Mittwoch, 13. Januar 15:00 ☂ Regen beginnt 60 % 19:30 Musterarena: FC Muster – SV Beispiel P+R Musterplatz " + soll);
      await s.zu();
    }
    // Spitze endet je Tag verschieden: Die Prognose zeigt an ihrer Flanke (16–16:30 Uhr) „voll“, abends nicht – „voll ab“ ist
    // trotzdem das der Auswertung (18:00)
    const flanke = vorlage(), fa = flanke.anlagen.musterplatz; flanke.ereignisse[0].beginn = 1170;
    Object.assign(flanke.ereignisse[0].anlagen.musterplatz, { stand: "belegt", voll_ab: 1080 });
    fa.ueblich.kurve = fa.ueblich.kurve.map(([m]) => m < 960 ? [m, 98, 96, 100] : m <= 990 ? [m, 94, 86, 100] : [m, 30, 25, 35]);
    fa.prognose = fa.prognose.map(([m]) => [m, m <= 990 ? 97 : 30]);
    s = await auf({ pr: ["musterplatz"] }, flanke);
    p.eq("Heute (Pendleranlage, Spitze endet je Tag verschieden): „voll ab“ der Auswertung, nicht die Flanke in der Prognose", await heuteText(s),
      "HEUTE Mittwoch, 13. Januar 15:00 ☂ Regen beginnt 60 % 19:30 Musterarena: FC Muster – SV Beispiel P+R Musterplatz voll ab ca. 18:00");
    await s.zu();
    // ohne eigenes „üblich“ (keine Tage dieser Tagesart): ebenso das „voll ab“ der Auswertung (voll_ab, schon die Uhrzeit) – nur
    // bei belegter Wirkung und gültiger Uhrzeit (Minuten 0 … 1439), sonst keins (auch nicht aus der Prognose)
    const ohneUe = (stand, vollAb) => { const d = vorlage(), a = d.anlagen.musterplatz; a.ueblich = { n: 0, kurve: [] };
      a.prognose = a.prognose.map(([m]) => [m, m >= 1050 && m <= 1200 ? 100 : 30]);
      d.ereignisse[0].beginn = 1170; Object.assign(d.ereignisse[0].anlagen.musterplatz, { stand, voll_ab: vollAb }); return d; };
    for (const [stand, vollAb, soll] of [["belegt", 1080, "voll ab ca. 18:00"], ["belegt", null, "mehr Andrang erwartet"], ["vermutet", 1080, "mehr Andrang erwartet"],
      ["belegt", 1440, "mehr Andrang erwartet"], ["belegt", "1080", "mehr Andrang erwartet"]]) {
      s = await auf({ pr: ["musterplatz"] }, ohneUe(stand, vollAb));
      p.eq(`Heute ohne „üblich“ (${stand}, voll_ab ${JSON.stringify(vollAb)}): ${soll}`, await heuteText(s),
        "HEUTE Mittwoch, 13. Januar 15:00 ☂ Regen beginnt 60 % 19:30 Musterarena: FC Muster – SV Beispiel P+R Musterplatz " + soll);
      await s.zu();
    }
    // … mehrtägig ohne Uhrzeit: voll_ab ist dort die Uhrzeit
    const marktOhne = vorlage(), mo = marktOhne.anlagen.musterplatz; mo.ueblich = { n: 0, kurve: [] }; mo.prognose = mo.prognose.map(([m]) => [m, 30]);
    marktOhne.ereignisse.push({ tag: T(-1), beginn: null, ende: T(2), ort: "Testwiese", titel: "Probemarkt", art: "fest", uhrzeit_offen: false, anlagen: { musterplatz: { stand: "belegt", text: "x", voll_ab: 1020 } } });
    s = await auf({ pr: ["musterplatz"] }, marktOhne);
    p.eq("Heute ohne „üblich“: mehrtägige Veranstaltung, voll ab laut Auswertung", (await heuteText(s)).includes("Testwiese: Probemarkt P+R Musterplatz voll ab ca. 17:00"), true);
    await s.zu();
    // mehrtägig ohne Uhrzeit, mit eigenem „üblich“: „voll ab“ ebenso aus voll_ab, nicht aus Prognose oder Streifen (hier ohne
    // „voll“) – „Heute“ und „Nächste Tage“ sagen dasselbe
    const markt = vorlage(), mp = markt.anlagen.musterplatz;
    markt.ereignisse.push({ tag: T(-1), beginn: null, ende: T(2), ort: "Testwiese", titel: "Probemarkt", art: "fest", uhrzeit_offen: false, anlagen: { musterplatz: { stand: "belegt", text: "x", voll_ab: 1020 } } });
    mp.prognose = mp.prognose.map(([m]) => [m, 30]); mp.tage[0].e = [5, 6];
    s = await auf({ pr: ["musterplatz"] }, markt);
    p.eq("Heute: mehrtägige Veranstaltung ohne Uhrzeit (mit „üblich“), voll ab laut Auswertung", [(await heuteText(s)).includes("Testwiese: Probemarkt P+R Musterplatz voll ab ca. 17:00"), await prZeilen(s)],
      [true, [`${T(1)} | läuft Testwiese: Probemarkt P+R Musterplatz voll erwartet`, `${T(2)} | läuft Testwiese: Probemarkt P+R Musterplatz voll erwartet`]]);
    await s.zu();
    // „Heute“ und „Nächste Tage“ aus derselben Quelle (voll_ab bei Stand „belegt“ und fester Uhrzeit): mit und ohne eigenes
    // „üblich“, mit der Auswertung von gestern und später am Tag – das „voll ab“ wandert nicht mit der Uhr. Uhrzeit offen
    // (auch mehrtägig) heißt nie „voll“, auch wenn die Datei ein voll_ab nennt
    const gleich = (art) => { const d = vorlage(), a = d.anlagen.musterplatz, x = { stand: "belegt", text: "bei 6 von 6 Abendterminen unter der Woche voll, frühestens 18:00", voll_ab: 1080 };
      d.ereignisse.push({ tag: T(0), beginn: 1170, ende: null, ort: "Probehalle", titel: "Abendspiel", art: "eishockey", uhrzeit_offen: false, anlagen: { musterplatz: { ...x } } },
        { tag: T(1), beginn: 1170, ende: null, ort: "Probehalle", titel: "Abendspiel", art: "eishockey", uhrzeit_offen: false, anlagen: { musterplatz: { ...x } } },
        { tag: T(-1), beginn: null, ende: T(3), ort: "Testwiese", titel: "Probemarkt", art: "fest", uhrzeit_offen: true, anlagen: { musterplatz: { ...x, voll_ab: 1020 } } },
        { tag: T(2), beginn: 1170, ende: null, ort: "Musterarena", titel: "Nachtspiel", art: "fussball", uhrzeit_offen: true, anlagen: { musterplatz: { ...x } } });
      if (art === "ohne üblich") { a.ueblich = { n: 0, kurve: [] }; a.prognose = []; }
      if (art === "von gestern") { d.stand = "2027-01-12T22:10:00+01:00"; a.jetzt.zeit = "2027-01-12T22:05:00+01:00"; }
      return d; };
    const tageSoll = [`${T(1)} | läuft Testwiese: Probemarkt P+R Musterplatz mehr Andrang erwartet`, `${T(1)} | 19:30 Probehalle: Abendspiel P+R Musterplatz voll erwartet`,
      `${T(2)} | läuft Testwiese: Probemarkt P+R Musterplatz mehr Andrang erwartet`, `${T(2)} | Musterarena: Nachtspiel P+R Musterplatz mehr Andrang erwartet`,
      `${T(3)} | läuft Testwiese: Probemarkt P+R Musterplatz mehr Andrang erwartet`];
    for (const [art, uhr] of [["mit üblich", null], ["ohne üblich", null], ["von gestern", null], ["mit üblich", Date.UTC(2027, 0, 13, 17, 45)]]) {
      s = await p.seite({ speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => gleich(art)]], ...(uhr ? { uhr } : {}) });
      await s.warte(() => /Abendspiel/.test(document.querySelector("#heute").textContent), { was: "Übersicht mit P+R" }); await s.zeit(11e3);
      const h = await heuteText(s);
      p.eq(`Heute = Nächste Tage (${art}${uhr ? ", 18:45 Uhr" : ""}): voll ab ca. 18:00 bzw. voll erwartet; Uhrzeit offen nie „voll“`,
        [h.includes("19:30 Probehalle: Abendspiel P+R Musterplatz voll ab ca. 18:00"), h.includes("Testwiese: Probemarkt P+R Musterplatz mehr Andrang erwartet"), await prZeilen(s)],
        [true, true, tageSoll]);
      await s.zu();
    }
    s = await auf({ pr: ["musterplatz"], besuch: true }, d);
    await s.zeit(16 * MIN);
    p.eq("Besuchsmodus: nichts von P+R in der Übersicht, kein Abruf dafür", [await heuteText(s), await karten(s), s.an(PR).length], ["HEUTE Mittwoch, 13. Januar 15:00 ☂ Regen beginnt 60 %", [], 0]);
    await s.gehe("pr"); await bereit(s, 1);
    p.eq("Besuchsmodus: der Reiter selbst zeigt die Anlage", (await kasten(s, "musterplatz")).proz, "97%");
    await s.zu();
    // eine Stunde nach Beginn ist die Veranstaltung aus „Heute“ verschwunden
    const spaet = Date.UTC(2027, 0, 13, 20, 31);   // 21:31 Uhr
    s = await p.seite({ uhr: spaet, speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => vorlage()]] });
    await s.zeit(11e3);
    p.eq("21:31: Veranstaltung (20:30) nicht mehr unter „Heute“", (await heuteText(s)).includes("Musterarena"), false);
    await s.zu();
  }

  // ---------- Gerät abmelden löscht die Auswahl
  {
    const s = await p.seite({ hash: "haushalt", speicher: { pr: ["musterplatz"], baeder: { wahl: [], ber: {} } }, quellen: [[ROH, () => vorlage()]] });
    await s.tippe("#sp-ab"); await s.zeit(800); await s.ruhe(80);
    await s.tippe("#sp-ab").catch(() => 0);
    await s.warte(() => document.readyState === "complete" && localStorage.getItem("pr") === null, { was: "abgemeldet", frist: 10000 }).catch(() => null);
    p.eq("„Gerät abmelden“ löscht die Auswahl der P+R-Anlagen", await s.js(() => localStorage.getItem("pr")).catch(() => "Fehler"), null);
    await s.zu();
  }

  // ---------- Takt der Abrufe
  {
    // Übersicht: alle 15 min
    let s = await p.seite({ speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => vorlage()]] });
    p.eq("Start mit Auswahl: einmal gelesen (für die Übersicht)", s.an(ROH).length, 1);
    await s.zeit(46 * MIN);
    p.eq("Übersicht: alle 15 min (4 Abrufe in 46 min)", s.an(ROH).length, 4);
    await s.zu();
    // offener Reiter: alle 5 min; ohne Bedienung zurück zur Übersicht – dann wieder alle 15 min
    s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => vorlage()]] });
    await bereit(s, 1);
    const vorher = s.an(ROH).length;
    await warten(s, 21);
    p.eq("offener Reiter: alle 5 min (4 Abrufe in 21 min)", [vorher, s.an(ROH).length - vorher], [1, 4]);
    await s.zeit(3 * MIN);
    const dann = s.an(ROH).length;
    await s.zeit(31 * MIN);
    p.eq("ohne Bedienung zurück zur Übersicht, dort alle 15 min", [await s.js(() => location.hash), s.an(ROH).length - dann], ["#start", 2]);
    p.eq("nichts geht an den Betreiber, nie eine Reserve, wenn das Projekt antwortet", [s.an(FREMD).length, s.an("/Muenchen-radar/data/pr.json").length], [0, 0]);
    sauber(s)(p);
    await s.zu();
  }

  // ---------- Größen: nichts ragt seitlich hinaus, an der Wand blättert nur der Kasten; Leiste mit zehn Reitern passt am Handy
  {
    const vier = fuenf();
    const s = await p.seite({ hash: "pr", breite: 1180, hoehe: 820, speicher: { pr: ["musterplatz", "beispielhof", "uebungsfeld", "probehalle"] }, quellen: [[ROH, () => vier]] });
    await bereit(s, 4);
    const mass = () => s.js(() => { const e = document.scrollingElement, k = [...document.querySelectorAll(".pr-a")];
      return { quer: e.scrollWidth <= innerWidth, hoch: e.scrollHeight <= innerHeight, innen: k.every(x => x.scrollWidth <= x.clientWidth + 1),
        bild: [...document.querySelectorAll(".pr-chw")].every(x => x.querySelector("svg")?.getAttribute("width") == x.clientWidth), oben: new Set(k.map(x => Math.round(x.getBoundingClientRect().top))).size }; });
    p.eq("Wand 1180×820, vier Anlagen: nebeneinander, nichts ragt hinaus, die Seite blättert nicht als Ganzes", await mass(), { quer: true, hoch: true, innen: true, bild: true, oben: 1 });
    for (const [w, h] of [[1920, 1080], [1024, 768], [820, 1180], [390, 844], [360, 740]]) {
      await s.groesse(w, h);
      await s.warte(() => [...document.querySelectorAll(".pr-chw")].every(x => x.querySelector("svg")?.getAttribute("width") == x.clientWidth), { was: `Verläufe an ${w}×${h} angepasst` });
      const m = await mass();
      p.eq(`${w}×${h}: kein seitliches Rollen, Kästen ohne Überlauf, Verläufe passen`, [m.quer, m.innen, m.bild], [true, true, true]);
      if (w >= 1000) p.eq(`${w}×${h}: Kästen nebeneinander, die Seite blättert nicht`, [m.oben, m.hoch], [1, true]);
      if (w < 700) {
        p.eq(`${w}×${h}: Kästen untereinander`, m.oben, 4);
        p.eq(`${w}×${h}: Leiste mit zehn Reitern, jeder mindestens 36 px breit, keine Beschriftung ragt hinaus`, await s.js(() => { const a = [...document.querySelectorAll("#nav a[data-p]")];
          return [a.length, a.every(x => x.getBoundingClientRect().width >= 36), a.every(x => x.scrollWidth <= x.clientWidth + 1)]; }), [10, true, true]);
      }
    }
    // niedrige Fenster: Die Leiste links passt sich an – alle zehn Reiter im Bild und antippbar (bei 1024×600 auch „P+R“)
    for (const [w, h] of [[1180, 640], [1024, 600], [1280, 600]]) {
      await s.groesse(w, h); await s.zeit(500);
      p.eq(`${w}×${h}: Leiste links vollständig im Bild, jeder Reiter frei antippbar`, await s.js(() => [...document.querySelectorAll("#nav a[data-p]")].filter(a => {
        const q = a.getBoundingClientRect(), e = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2);
        return !(q.top >= 0 && q.bottom <= innerHeight + 1 && q.height >= 40 && a.contains(e)); }).map(a => a.dataset.p)), []);
    }
    // Handy quer (sehr niedrig): Die Leiste blättert für sich, „P+R“ ist erreichbar
    await s.groesse(844, 390); await s.zeit(500);
    p.eq("844×390: Leiste blättert für sich bis „P+R“", await s.js(() => { const n = document.querySelector("#nav"), a = n.querySelector('a[data-p="pr"]'); a.scrollIntoView({ block: "nearest" });
      const q = a.getBoundingClientRect(); return [n.scrollHeight > n.clientHeight, q.bottom <= innerHeight + 1, document.documentElement.scrollWidth <= innerWidth]; }), [true, true, true]);
    await s.zu();
  }

  // ---------- Vorschaubilder (nur auf Wunsch: PR_BILDER=<Ordner>)
  if (process.env.PR_BILDER) {
    mkdirSync(process.env.PR_BILDER, { recursive: true });
    for (const [w, h, name] of [[1920, 1080, "bild-wand.png"], [390, 844, "bild-handy.png"]]) {
      const s = await p.seite({ hash: "pr", breite: w, hoehe: h, speicher: { pr: ["musterplatz", "beispielhof"] }, quellen: [[ROH, () => vorlage()]] });
      await s.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: w < 600 });
      await s.zeit(1000); await bereit(s, 2);
      await s.warte(() => [...document.querySelectorAll(".pr-chw")].every(x => x.querySelector("svg")?.getAttribute("width") == x.clientWidth), { was: "Verlauf angepasst" });
      await s.bild(join(process.env.PR_BILDER, name));
      p.wahr(`Vorschaubild ${name}`, true);
      await s.zu();
    }
  }
}
