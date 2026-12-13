// Seite „Auslastung“, Teil „P+R“ (früher eigener Reiter; die alte Adresse #pr wählt ihn – die Prüfungen öffnen ihn so): Auswahl, Auslastung jetzt, Verlauf, „sicher bis · voll ab“, 7 Tage, 4 Wochen, Veranstaltungen, auffällige Tage,
// nichts davon in der Übersicht, Takt der Abrufe – alle Daten erfunden. Grundlage ist die Vorlage pruefung/vorlagen/pr-beispiel.json (genau
// das Format, das scripts/fetch_pr.py schreibt); die Anlagen und Orte darin gibt es nicht (Musterplatz, Beispielhof, Musterarena …).
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { WURZEL } from "../browser.mjs";
import { datei, berlinTag, tagPlus } from "../welt.mjs";
import { speicher as privatWelt, dienste, termine, angemeldet, FRUEH, SPAET, GRUEN } from "./dienst.mjs";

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
      const r = await kasten(s, k); r.html = await s.js(() => document.querySelector('section[data-teil="pr"]').innerHTML); r.x = await s.js(() => window.__x); await s.zu(); return r;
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
    p.eq("halbe Formen: Name, keine Angabe, ohne „undefined“, „NaN“ oder „null“", [k.name, k.proz, /undefined|NaN|\bnull\b|\[object/.test(await s.text('section[data-teil="pr"]'))], ["Musterplatz", "–", false]);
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
        /undefined|NaN|native code|\[object/.test(await s.text('section[data-teil="pr"]'))],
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

  // ---------- Übersicht: P+R steht nur in seinem Teil der Seite „Auslastung“ – weder in „Heute“ noch in „Nächste Tage“, mit und ohne PIN, nie im Besuch
  {
    // alles, was dort früher einen Eintrag gab: Auswahl, belegte Veranstaltung heute und an den nächsten Tagen (auch mehrtägig) und
    // eine Anlage, die jetzt deutlich voller ist als üblich (97 % statt üblich 80 %)
    const anlass = () => {
      const d = vorlage();
      Object.assign(d.ereignisse[0].anlagen.musterplatz, { stand: "belegt", text: "bei 5 von 5 Abendterminen unter der Woche voll, frühestens 17:30" });
      Object.assign(d.anlagen.musterplatz.jetzt, { belegt: 388, frei: 12, proz: 97 });
      d.ereignisse.push(
        { tag: T(1), beginn: 1170, ende: null, ort: "Probehalle", titel: "Abendspiel", art: "eishockey", uhrzeit_offen: false,
          anlagen: { musterplatz: { stand: "belegt", text: "bei 6 von 6 Abendterminen unter der Woche voll, frühestens 18:00" } } },
        { tag: T(-1), beginn: null, ende: T(3), ort: "Testwiese", titel: "Probemarkt", art: "fest", uhrzeit_offen: false,
          anlagen: { musterplatz: { stand: "vermutet", text: "noch zu wenig gemessen (1 von 5)" }, beispielhof: { stand: "belegt", text: "bei 5 von 5 Veranstaltungstagen voll, frühestens 17:00" } } });
      return d;
    };
    // was von P+R in der Übersicht stünde: Namen und Wörter der früheren Einträge, Verweise auf den Reiter, die frühere Schnittstelle
    const spuren = s => s.js(() => {
      const txt = ["#heute", "#tageskarten", "#fokus", "#fokus-kacheln"].map(q => document.querySelector(q)?.innerText || "").join(" ");
      return { text: txt.match(/P\+R|Musterplatz|Beispielhof|Musterarena|Probehalle|Testwiese|Abendspiel|Probemarkt|deutlich voller|voll ab|voll erwartet|Andrang/g) || [],
        verweise: document.querySelectorAll(':is(#zeitleiste, #tageskarten, #fokus-kacheln, #fokus) :is(a[href="#pr"], a[href="#auslastung"]), #tageskarten .tn-t.pr').length,
        schnittstelle: typeof window.prUebersicht };
    });
    const leer = { text: [], verweise: 0, schnittstelle: "undefined" };
    const regen = s => s.warte(() => /Regen/.test(document.querySelector("#heute").textContent), { was: "Übersicht" });
    // ohne PIN: erst der Reiter (die Auswertung ist dann geladen, er zeigt alles), dann die Übersicht
    let s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz", "beispielhof"] }, quellen: [[ROH, () => anlass()]] });
    await bereit(s, 2);
    const k = await kasten(s, "musterplatz");
    p.eq("Reiter „P+R“ zeigt weiter alles: deutlich voller als üblich, Veranstaltungen heute, morgen und mehrtägig mit Stand", [k.vergleich, k.deutlich, k.ev, (await kasten(s, "beispielhof")).ev],
      ["deutlich voller als üblich · üblich 80 %", true, ["heute 20:30 Musterarena: FC Muster – SV Beispiel belegt bei 5 von 5 Abendterminen unter der Woche voll, frühestens 17:30",
        "Sa 16.1.–24.1. Testwiese: Probefest ohne Wirkung keine messbare Wirkung (8 Events)", "morgen 19:30 Probehalle: Abendspiel belegt bei 6 von 6 Abendterminen unter der Woche voll, frühestens 18:00",
        "bis Sa 16.1. Testwiese: Probemarkt vermutet noch zu wenig gemessen (1 von 5)"], ["bis Sa 16.1. Testwiese: Probemarkt belegt bei 5 von 5 Veranstaltungstagen voll, frühestens 17:00"]]);
    await s.gehe("start"); await regen(s); await s.zeit(11e3);
    p.eq("Übersicht ohne PIN, Auswertung geladen: „Heute“ ohne P+R-Zeile, keine „Nächsten Tage“, keine Spur von P+R, kein window.prUebersicht",
      [await heuteText(s), await karten(s), await spuren(s)], ["HEUTE Mittwoch, 13. Januar 15:00 ☂ Regen beginnt 60 %", [], leer]);
    await s.zu();
    // mit PIN: „Nächste Tage“ mit Diensten und Terminen – mit Auswahl und geladener Auswertung genau wie ohne Auswahl
    const uebersicht = async wahl => {
      const d = privatWelt({ uhr: U, privat: dienste(U, [[0, ...FRUEH], [1, ...SPAET]]), kalender: termine(U, [[0, "Zahnarzt", "16:30", "17:15"], [2, "Chorprobe", "19:00", "20:30", GRUEN]]) });
      const s = await p.seite({ ...(wahl ? { hash: "pr" } : {}), quellen: [...d.quellen, [ROH, () => anlass()]], speicher: { ...angemeldet({ kal: true }), ...(wahl ? { pr: wahl } : {}) } });
      if (wahl) { await bereit(s, wahl.length); await s.gehe("start"); }
      await s.warte(() => /Zahnarzt/.test(document.querySelector("#heute").textContent) && document.querySelectorAll("#tageskarten a.tn").length === 4,
        { frist: 15000, was: "Übersicht mit Diensten und Terminen" });
      await s.zeit(11e3);
      const r = { heute: await heuteText(s), tage: await karten(s), spuren: await spuren(s), abrufe: s.an(ROH).length }; await s.zu(); return r;
    };
    const ohne = await uebersicht(null), mit = await uebersicht(["musterplatz", "beispielhof"]);
    p.eq("Übersicht mit PIN ohne Auswahl (Bezug): „Heute“ mit Termin, vier Tage mit Diensten und Terminen, kein Abruf für P+R",
      [ohne.heute.includes("16:30 Zahnarzt"), ohne.tage.length, ohne.tage.some(x => x.includes("19:00 Chorprobe")), ohne.spuren, ohne.abrufe], [true, 4, true, leer, 0]);
    p.eq("Übersicht mit PIN, Auswahl und geladener Auswertung: „Heute“ und „Nächste Tage“ genau wie ohne Auswahl, keine Spur von P+R",
      [mit.heute, mit.tage, mit.spuren, mit.abrufe > 0], [ohne.heute, ohne.tage, leer, true]);
    // Besuchsmodus: ebenso nichts und auf der Übersicht kein Abruf; der Reiter selbst zeigt die Anlage
    s = await p.seite({ speicher: { pr: ["musterplatz"], besuch: true }, quellen: [[ROH, () => anlass()]] });
    await regen(s); await s.zeit(16 * MIN);
    p.eq("Besuchsmodus: nichts von P+R in der Übersicht, kein Abruf dafür", [await heuteText(s), await karten(s), await spuren(s), s.an(PR).length],
      ["HEUTE Mittwoch, 13. Januar 15:00 ☂ Regen beginnt 60 %", [], leer, 0]);
    await s.gehe("pr"); await bereit(s, 1);
    p.eq("Besuchsmodus: der Reiter selbst zeigt die Anlage", (await kasten(s, "musterplatz")).proz, "97%");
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
    // Übersicht: nie (sie zeigt nichts von P+R) – auch nicht beim Start
    let s = await p.seite({ speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => vorlage()]] });
    await s.zeit(46 * MIN);
    p.eq("Übersicht mit Auswahl: kein Abruf für P+R (Start und 46 min)", s.an(PR).length, 0);
    await s.zu();
    // Auslastung mit dem Teil „Bäder“ (ohne Wahl): für P+R nichts, auch nicht im Takt; umgeschaltet auf „P+R“ gleich ein Abruf,
    // zurück auf „Bäder“ keiner mehr
    s = await p.seite({ hash: "auslastung", speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => vorlage()]] });
    await warten(s, 11);
    p.eq("Auslastung mit „Bäder“: kein Abruf für P+R (Öffnen und 11 min)", [await s.js(() => document.querySelector("#ausl-baeder").hidden), s.an(PR).length], [false, 0]);
    await s.tippe("#ausl-t-pr"); await bereit(s, 1);
    p.eq("umgeschaltet auf „P+R“: gleich ein Abruf, der Kasten steht da", s.an(PR).length, 1);
    // Tipp auf den schon gewählten Teil (und Pos1 dort): die offene Auswahl bleibt offen
    await s.tippe("#pr-wahl-k");
    const offenAuswahl = () => s.js(() => [document.querySelector("#pr-wahl").hidden, document.querySelector("#pr-wahl-k").getAttribute("aria-expanded")]);
    p.eq("„Auswahl“ geöffnet", await offenAuswahl(), [false, "true"]);
    await s.tippe("#ausl-t-pr"); await s.taste("End");
    p.eq("Tipp auf „P+R“ (schon gewählt) und Ende: die Auswahl bleibt offen", [await offenAuswahl(), await s.js(() => document.activeElement?.id)], [[false, "true"], "ausl-t-pr"]);
    await s.tippe("#ausl-t-baeder");
    await s.warte(() => document.querySelector("#ausl-pr").hidden, { was: "wieder „Bäder“" });
    const zurueck = s.an(PR).length;
    await warten(s, 16);
    p.eq("zurück auf „Bäder“: kein Abruf mehr für P+R (16 min)", s.an(PR).length - zurueck, 0);
    await s.neuLaden(); await warten(s, 6);
    p.eq("neu geladen mit „Bäder“: kein Abruf für P+R", s.an(PR).length - zurueck, 0);
    await s.zu();
    // offener Teil: alle 5 min; ohne Bedienung zurück zur Übersicht – dann keiner mehr
    s = await p.seite({ hash: "pr", speicher: { pr: ["musterplatz"] }, quellen: [[ROH, () => vorlage()]] });
    await bereit(s, 1);
    const vorher = s.an(ROH).length;
    await warten(s, 21);
    p.eq("offener Teil „P+R“: alle 5 min (4 Abrufe in 21 min)", [vorher, s.an(ROH).length - vorher], [1, 4]);
    await s.zeit(3 * MIN);
    const dann = s.an(ROH).length;
    await s.zeit(31 * MIN);
    p.eq("ohne Bedienung zurück zur Übersicht, dort kein Abruf mehr (31 min)", [await s.js(() => location.hash), s.an(ROH).length - dann], ["#start", 0]);
    p.eq("nichts geht an den Betreiber, nie eine Reserve, wenn das Projekt antwortet", [s.an(FREMD).length, s.an("/Muenchen-radar/data/pr.json").length], [0, 0]);
    sauber(s)(p);
    await s.zu();
  }

  // ---------- Größen: nichts ragt seitlich hinaus, an der Wand blättert nur der Kasten; Leiste mit acht Reitern passt am Handy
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
        p.eq(`${w}×${h}: Leiste mit acht Reitern, jeder mindestens 36 px breit, keine Beschriftung ragt hinaus`, await s.js(() => { const a = [...document.querySelectorAll("#nav a[data-p]")];
          return [a.length, a.every(x => x.getBoundingClientRect().width >= 36), a.every(x => x.scrollWidth <= x.clientWidth + 1)]; }), [8, true, true]);
        p.eq(`${w}×${h}: Umschalter „Bäder | P+R“ im Bild, Knöpfe mindestens 44 px`, await s.js(() => [...document.querySelectorAll("#ausl-um button")].map(b => { const q = b.getBoundingClientRect(); return q.left >= 0 && q.right <= innerWidth && q.height >= 44 && q.width >= 44; })), [true, true]);
      }
    }
    // niedrige Fenster: Die Leiste links passt sich an – alle acht Reiter im Bild und antippbar (bei 1024×600 auch „S4“ unten)
    for (const [w, h] of [[1180, 640], [1024, 600], [1280, 600]]) {
      await s.groesse(w, h); await s.zeit(500);
      p.eq(`${w}×${h}: Leiste links vollständig im Bild, jeder Reiter frei antippbar`, await s.js(() => [...document.querySelectorAll("#nav a[data-p]")].filter(a => {
        const q = a.getBoundingClientRect(), e = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2);
        return !(q.top >= 0 && q.bottom <= innerHeight + 1 && q.height >= 40 && a.contains(e)); }).map(a => a.dataset.p)), []);
    }
    // Handy quer (sehr niedrig): Die Leiste blättert für sich, der letzte Reiter „S4“ ist erreichbar
    await s.groesse(844, 390); await s.zeit(500);
    p.eq("844×390: Leiste blättert für sich bis „S4“", await s.js(() => { const n = document.querySelector("#nav"), a = n.querySelector('a[data-p="s4"]'); a.scrollIntoView({ block: "nearest" });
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
