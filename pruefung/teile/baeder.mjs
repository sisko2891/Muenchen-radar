// Seite „Auslastung“, Teil „Bäder“ (früher eigener Reiter; die alte Adresse #baeder wählt ihn – die Prüfungen öffnen ihn so): Auswahl, Auslastung, Vergleich mit „üblich“, Prognose, Verlauf, Sperrzeilen, Öffnungszeiten – alle Daten erfunden.
// Die Bäder hier gibt es nicht (Musterbad, Probebad …); die Seite kennt keine festen Bäder, sie zeigt, was in data/baeder.json steht.
import { datei, berlinTag, tagPlus } from "../welt.mjs";

const MIN = 60e3, H0 = 6, H1 = 23, N = H1 - H0 + 1;
const iso = t => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");
const voll = [0, 1, 2, 3, 4, 5, 6];
const reihe = f => Array.from({ length: N }, (_, i) => f(H0 + i));
const woche = f => [...voll, 7].map(t => reihe(h => f(h, t)));                  // je Tagesart: 0 … 5 Mo–Sa, 6 Sonn- und Feiertage, 7 Ferien- und Brückentage

// Auswertung des Abgleichs (data/baeder.json) zum Zeitpunkt uhr. wochen: so viele Tage je Wochentag sind gesammelt, frei: so viele
// Ferien- und Brückentage; besonders: {Tag: [Tagesart, Name]} der nächsten Tage.
function daten(uhr, { wochen = 0, frei = 0, besonders = {}, alt = 4, z = { 901: 150, 902: 30, 903: 79, 904: 20, 905: 10, 906: 5 }, hinweise = [], zu = [], heute = null, stand = uhr - 5 * MIN, seit = null, baeder = null, url = "https://www.swm.de/baeder/musterbad" } = {}) {
  const anz = [...voll.map(() => wochen), frei];
  const ber = (name, max, schnitt) => ({ name, max, anz, ...(wochen ? { schnitt } : {}), heute: heute ?? reihe(h => h <= 10 ? 60 + (h - H0) * 10 : null) });
  return {
    stand: iso(stand), h0: H0, h1: H1, seit: seit ?? berlinTag(uhr - wochen * 7 * 864e5), tage: wochen * 7 + 1, besonders,
    letzter: { zeit: iso(uhr - alt * MIN), z },
    baeder: baeder ?? [
      { k: "musterbad", name: "Musterbad am Beispielpark", kurz: "Musterbad", url, stand: iso(stand), kasse: 30, schluss: 15, sauna: { damen: [0] },
        bereiche: [{ id: "901", art: "swim", name: "Hallenbad" }, { id: "902", art: "sauna", name: "Sauna" }], hinweise, zu,
        zeiten: [{ name: "Bad", z: [{ t: "Mo bis So: 7.30 bis 23 Uhr", tage: voll, von: 450, bis: 1380 }] }, { name: "Sauna", z: [{ t: "Mo bis So: 9 bis 23 Uhr", tage: voll, von: 540, bis: 1380 }] }] },
      { k: "probebad", name: "Probebad", kurz: "Probebad", url: "https://www.swm.de/baeder/probebad", stand: iso(stand), bereiche: [{ id: "903", art: "swim", name: "Hallenbad" }], hinweise: [], zu: [],
        zeiten: [{ name: "Bad", z: [{ t: "Mo bis Fr: 7 bis 21 Uhr", tage: [0, 1, 2, 3, 4], von: 420, bis: 1260 }, { t: "Sa und So: 8 bis 20 Uhr", tage: [5, 6], von: 480, bis: 1200 }] }] },
      { k: "testbad", name: "Testbad", kurz: "Testbad", url: "", stand: iso(stand), bereiche: [{ id: "904", art: "swim", name: "Hallenbad" }], hinweise: [], zu: [],
        zeiten: [{ name: "Bad", z: [{ t: "Sa bis Mo: 10 bis 18 Uhr", tage: [5, 6, 0], von: 600, bis: 1080 }] }] },
      { k: "beispielbad", name: "Beispielbad", kurz: "Beispielbad", url: "", stand: iso(stand), bereiche: [{ id: "905", art: "swim", name: "Hallenbad" }], hinweise: [], zu: [],
        zeiten: [{ name: "Bad", z: [{ t: "Mo, Mi: 9 bis 20 Uhr", tage: [0, 2], von: 540, bis: 1200 }, { t: "an Feiertagen geschlossen", zu: true }] }] },
      { k: "zusatzbad", name: "Zusatzbad", kurz: "Zusatzbad", url: "", stand: iso(stand), bereiche: [{ id: "906", art: "swim", name: "Hallenbad" }], hinweise: [], zu: [], zeiten: [] },
      { k: "leerbad", name: "Leerbad", kurz: "Leerbad", url: "", stand: iso(stand), bereiche: [], hinweise: [], zu: [], zeiten: [] },   // ohne Bereiche und Zeiten: nicht wählbar
    ],
    bereiche: {
      901: ber("Musterbad Hallenbad", 500, woche(() => 100)),                    // üblich: immer 100 von 500 = 20 %
      902: ber("Musterbad Sauna", 100, woche(() => 40)),
      903: ber("Probebad", 400, woche(h => (h - H0) * 20)),                      // üblich steigt je Stunde um 20 Besucher
      904: ber("Testbad", 200, woche(() => 20)), 905: ber("Beispielbad", 100, woche(() => 10)), 906: ber("Zusatzbad", 50, woche(() => 5)),
    },
  };
}
const ROH = /^https:\/\/raw\.githubusercontent\.com\/sisko2891\/Muenchen-radar\/main\/data\/baeder\.json/;
const wahl = (...k) => ({ baeder: { wahl: k, ber: {} } });
// was ein Bad-Kasten zeigt
const kasten = (s, k) => s.js(k => {
  const b = document.querySelector(`.bad[data-k="${k}"]`); if (!b) return null;
  const t = q => b.querySelector(q)?.textContent.replace(/\s+/g, " ").trim() ?? null, alle = q => [...b.querySelectorAll(q)].map(x => x.textContent.replace(/\s+/g, " ").trim());
  const svg = b.querySelector(".bd-chw svg"), w = b.querySelector(".bd-chw");
  return { kopf: t(".bd-kopf b"), pille: t(".bd-offen"), kacheln: [...b.querySelectorAll(".bd-b")].map(x => [".n", ".p", ".z", ".v"].map(q => x.querySelector(q).textContent.replace(/\s+/g, " ").trim()).join(" | ")), titel: t(".bd-ck .h3"), text: t(".bd-pr") ?? t(".bd-samm"), ruhig: t(".bd-ruh"), zeilen: alle(".bd-hin p"), mehr: t(".bd-hin .zs"),
    auf: b.querySelector(".bd-hin")?.classList.contains("auf") ?? null, zeiten: alle(".bd-oz dt,.bd-oz dd"), tage: alle(".bd-tg button:not([disabled])"),
    balken: svg ? [...svg.querySelectorAll(":scope > rect")].map(r => r.getAttribute("fill").startsWith("url") ? "p" : r.getAttribute("opacity") === "0.55" ? "a" : "j").join("") : null,
    jetzt: svg ? [...svg.querySelectorAll("text.jetzt")].map(x => x.textContent) : null, striche: svg ? svg.querySelectorAll(":scope > path[stroke='var(--ink)']").length : null,
    bild: svg && w ? [svg.getAttribute("width") == w.clientWidth, svg.getAttribute("height") == w.clientHeight, w.clientHeight] : null, woche: t(".bd-wo") !== null };
}, k);
const kopfzeile = s => s.text("#bd-stand");
const bereit = s => s.warte(() => document.querySelector("#bd-stand") && !/geladen/.test(document.querySelector("#bd-stand").textContent), { was: "Bäder-Daten gelesen" });

export default async function (p) {
  const U = p.UHR;                                   // Mittwoch 10:30 Uhr; der jüngste Wert ist von 10:26

  // ---------- noch kein Bad gewählt: Auswahl, Speicher des Geräts, Quelle
  {
    const s = await p.seite({ hash: "baeder", quellen: [[ROH, () => daten(U)]] });
    await bereit(s);
    p.eq("ohne Auswahl: Kopfzeile nennt die Quelle", await kopfzeile(s), "Auslastung · Öffnungszeiten · Hinweise · Quelle: swm.de");
    p.eq("ohne Auswahl: wählbar sind alle Bäder mit Bereichen oder Zeiten", await s.js(() => [...document.querySelectorAll("#bd-wahl .chip")].map(c => c.firstChild.textContent)),
      ["Musterbad", "Probebad", "Testbad", "Beispielbad", "Zusatzbad"]);
    p.eq("ohne Auswahl: Bereiche stehen klein dabei", await s.js(() => document.querySelector('#bd-wahl .chip[data-k="musterbad"] small').textContent), "Hallenbad · Sauna");
    p.eq("ohne Auswahl: Knopf „Auswahl“ versteckt, kein „Fertig“", await s.js(() => [document.querySelector("#bd-wahl-k").hidden, !!document.querySelector('[data-bd="fertig"]')]), [true, false]);
    await s.tippe('.chip[data-k="musterbad"]');
    p.eq("erstes Bad gewählt: Kasten da, Auswahl bleibt offen", await s.js(() => [document.querySelectorAll(".bad").length, document.querySelector("#bd-wahl").hidden, !!document.querySelector('[data-bd="fertig"]')]), [1, false, true]);
    p.eq("Auswahl steht im Speicher des Geräts", await s.js(() => JSON.parse(localStorage.getItem("baeder"))), { wahl: ["musterbad"], ber: {} });
    for (const k of ["probebad", "testbad", "beispielbad"]) await s.tippe(`.chip[data-k="${k}"]`);
    p.eq("vier Bäder: das fünfte lässt sich nicht mehr wählen", await s.js(() => [document.querySelectorAll(".bad").length, document.querySelector('.chip[data-k="zusatzbad"]').disabled]), [4, true]);
    await s.tippe('.chip[data-k="zusatzbad"]');
    p.eq("gesperrter Knopf ändert nichts", await s.js(() => JSON.parse(localStorage.getItem("baeder")).wahl), ["musterbad", "probebad", "testbad", "beispielbad"]);
    await s.tippe('.chip[data-k="probebad"]');
    p.eq("abwählen: Bad weg, Reihenfolge bleibt", await s.js(() => [...document.querySelectorAll(".bad")].map(b => b.dataset.k)), ["musterbad", "testbad", "beispielbad"]);
    await s.tippe('[data-bd="fertig"]');
    p.eq("„Fertig“ schließt die Auswahl, Knopf „Auswahl“ erscheint", await s.js(() => [document.querySelector("#bd-wahl").hidden, document.querySelector("#bd-wahl-k").hidden]), [true, false]);
    await s.tippe("#bd-wahl-k");
    p.eq("Knopf „Auswahl“ öffnet sie wieder", await s.js(() => [document.querySelector("#bd-wahl").hidden, document.querySelector("#bd-wahl-k").getAttribute("aria-expanded")]), [false, "true"]);
    await s.gehe("start"); await s.gehe("baeder");
    p.eq("Reiter neu geöffnet: Auswahl wieder zu", await s.js(() => document.querySelector("#bd-wahl").hidden), true);
    await s.neuLaden(); await bereit(s);
    p.eq("neu geladen: Auswahl ist noch da", await s.js(() => [...document.querySelectorAll(".bad")].map(b => b.dataset.k)), ["musterbad", "testbad", "beispielbad"]);
    p.eq("gelesen wird die Auswertung aus dem Projekt", s.an(ROH).length > 0, true);
    p.eq("das Gerät fragt nie bei swm.de an", s.an(/swm\.de/).length, 0);
    p.eq("die Auswahl verlässt das Gerät nicht (in keiner Adresse, keinem Körper)", s.abrufe.filter(a => /musterbad|testbad|beispielbad/.test(a.url + a.text)).length, 0);
    await s.zu();
  }

  // ---------- erster Tag: Werte, aber noch kein „üblich“
  {
    const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => daten(U)]] });
    await s.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf gezeichnet" });
    const k = await kasten(s, "musterbad");
    p.eq("Kopfzeile: Stand des jüngsten Werts", await kopfzeile(s), "Stand 10:26 · Auslastung alle 15 min · Quelle: swm.de");
    p.eq("Bad: Name und „geöffnet“", [k.kopf, k.pille], ["Musterbad", "geöffnet · bis 23 Uhr"]);
    p.eq("Kacheln: Prozent, Plätze, noch kein Vergleich", k.kacheln, ["Hallenbad | 30% | 150 von 500 Plätzen belegt | Vergleich folgt mit den Daten", "Sauna | 30% | 30 von 100 Plätzen belegt | Vergleich folgt mit den Daten"]);
    p.eq("Verlauf heißt „Heute“ und nennt den Bereich", k.titel, "Heute Hallenbad");
    p.eq("Hinweis zum Sammeln", k.text, "Vergleich und Prognose ab 2 Mittwochen · gesammelt seit heute");
    p.eq("Verlauf ab 7 Uhr (Öffnung 7:30): drei vergangene Stunden, die laufende hell mit Zahl, keine Prognose, keine „üblich“-Striche", [k.balken, k.jetzt, k.striche], ["aaaj", ["30 %", "10"], 0]);
    p.eq("Verlauf füllt seine Fläche (mindestens 118 px hoch)", [k.bild[0], k.bild[1], k.bild[2] >= 118], [true, true, true]);
    p.eq("kein Wochentag wählbar, Wochenübersicht ist da", [k.tage, k.woche], [[], true]);
    p.eq("Woche: Überschrift", await s.js(() => [...document.querySelectorAll(".bad .h3")].map(x => x.textContent).find(t => /Woche/.test(t))), "Woche · Durchschnitt je Stunde füllt sich");
    p.eq("Öffnungszeiten mit Damensauna, Kassen- und Badeschluss, Link zur SWM", k.zeiten, ["Bad", "täglich 7:30–23 Uhr", "Sauna", "täglich 9–23 Uhr · Mo Damen", "", "Kassenschluss 22:30 · Badeschluss 22:45 · Seite der SWM"]);
    p.eq("Link: Adresse, neues Fenster, ohne Rückverweis", await s.js(() => { const a = document.querySelector(".bd-oz a"); return [a.href, a.target, a.rel]; }), ["https://www.swm.de/baeder/musterbad", "_blank", "noopener noreferrer"]);
    // anderer Bereich
    await s.tippe('.bd-b[data-id="902"]');
    const k2 = await kasten(s, "musterbad");
    p.eq("Sauna angetippt: Verlauf der Sauna", [k2.titel, k2.jetzt[0], await s.js(() => document.querySelector('.bd-b[data-id="902"]').getAttribute("aria-pressed"))], ["Heute Sauna", "30 %", "true"]);
    p.eq("gewählter Bereich steht im Speicher des Geräts", await s.js(() => JSON.parse(localStorage.getItem("baeder")).ber), { musterbad: "902" });
    await s.neuLaden(); await s.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf nach Neuladen" });
    p.eq("neu geladen: Sauna bleibt gewählt", (await kasten(s, "musterbad")).titel, "Heute Sauna");
    await s.zu();
  }

  // ---------- eine Woche: noch kein Vergleich, aber die Woche zeigt schon Werte
  {
    const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => daten(U, { wochen: 1 })]] });
    await s.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf gezeichnet" });
    const k = await kasten(s, "musterbad");
    p.eq("nach einer Woche: kein Vergleich, keine Prognose, kein Wochentag wählbar", [k.kacheln[0], k.text, k.balken, k.striche, k.tage],
      ["Hallenbad | 30% | 150 von 500 Plätzen belegt | Vergleich folgt mit den Daten", "Vergleich und Prognose ab 2 Mittwochen · gesammelt seit 6.1.", "aaaj", 0, []]);
    p.eq("nach einer Woche: die Woche ist schon gefärbt (7 Zeilen, 7 bis 22 Uhr)", await s.js(() => document.querySelectorAll(".bd-wo i[style]").length), 7 * 16);
    await s.zu();
  }

  // ---------- drei Wochen: Vergleich und Prognose; anderer Wochentag
  {
    const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad", "probebad"), quellen: [[ROH, () => daten(U, { wochen: 3 })]] });
    await s.warte(() => document.querySelectorAll(".bad .bd-chw svg").length === 2, { was: "zwei Verläufe" });
    const k = await kasten(s, "musterbad"), q = await kasten(s, "probebad");
    p.eq("Vergleich: 30 % statt üblich 20 % = deutlich voller", k.kacheln[0], "Hallenbad | 30% | 150 von 500 Plätzen belegt | deutlich voller als üblich (20 %)");
    p.eq("Vergleich: Sauna 30 % statt 40 % = deutlich ruhiger", k.kacheln[1], "Sauna | 30% | 30 von 100 Plätzen belegt | deutlich ruhiger als üblich (40 %)");
    // Stundenwert = Mittel der Stunde, gilt für ihre Mitte: 9:30 → 60, 10:30 → 80, um 10:26 also 78,7 von 400 = 20 %
    p.eq("„üblich“ zwischen den Stundenmitten: 79 von 400 ist wie üblich", q.kacheln[0], "Hallenbad | 20% | 79 von 400 Plätzen belegt | wie üblich (20 %)");
    p.eq("Titel und Text: Prognose schon aus drei Mittwochen", [k.titel, k.text],
      ["Heute und üblich Hallenbad", "gemessenPrognoseüblichPrognose: 11 Uhr ≈ 27 % · 12 Uhr ≈ 25 % · mittwochs am vollsten um 7 UhrAm ruhigsten heute: 14–17 Uhr (≈ 20 %)"]);
    p.eq("Verlauf: „üblich“-Striche für alle Stunden", [k.balken, k.striche], ["aaaj" + "p".repeat(12), 16]);
    p.eq("Woche: „aus 3 Wochen“", await s.js(() => [...document.querySelectorAll('.bad[data-k="musterbad"] .h3')].map(x => x.textContent).find(t => /Woche/.test(t))), "Woche · Durchschnitt je Stunde aus 3 Wochen");
    p.eq("alle Wochentage wählbar, Mittwoch ist an", [k.tage, await s.js(() => document.querySelector('.bad[data-k="musterbad"] .bd-tg .an').textContent)], [["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"], "Mi"]);
    await s.tippe('.bad[data-k="probebad"] .bd-tg [data-t="5"]');
    const sa = await kasten(s, "probebad");
    p.eq("Samstag gewählt: nur der Durchschnitt der Stunden, in denen samstags offen ist (8 bis 20 Uhr)", [sa.titel, sa.text, sa.balken, sa.striche],
      ["Üblich am Samstag", "samstags am vollsten um 19 Uhr (65 %) · Durchschnitt aus 3 Samstagen", "j".repeat(12), 0]);
    await s.tippe('.bad[data-k="probebad"] .bd-tg [data-t="6"]');
    const so = await kasten(s, "probebad");
    p.eq("Sonntag gewählt: Vergleich mit Sonn- und Feiertagen", [so.titel, so.text], ["Üblich am Sonntag", "Am vollsten um 19 Uhr (65 %) · Durchschnitt aus 3 Sonn- und Feiertagen"]);
    p.eq("das andere Bad bleibt bei heute", (await kasten(s, "musterbad")).titel, "Heute und üblich Hallenbad");
    await s.gehe("start"); await s.gehe("baeder");
    p.eq("Reiter neu geöffnet: wieder „heute“", (await kasten(s, "probebad")).titel, "Heute und üblich");
    await s.zu();
  }

  {
    // Wortwahl des Vergleichs: ab 2 Prozentpunkten „etwas“, ab 8 „deutlich“ (üblich sind hier jeweils 10 %)
    const s = await p.seite({ hash: "baeder", speicher: wahl("testbad", "beispielbad"), quellen: [[ROH, () => daten(U, { wochen: 3, z: { 904: 26, 905: 7 } })]] });
    await s.warte(() => document.querySelectorAll(".bad").length === 2, { was: "zwei Bäder" });
    p.eq("3 Punkte über üblich: etwas voller", (await kasten(s, "testbad")).kacheln[0], "Hallenbad | 13% | 26 von 200 Plätzen belegt | etwas voller als üblich (10 %)");
    p.eq("3 Punkte unter üblich: etwas ruhiger", (await kasten(s, "beispielbad")).kacheln[0], "Hallenbad | 7% | 7 von 100 Plätzen belegt | etwas ruhiger als üblich (10 %)");
    await s.zu();
  }

  // ---------- Feiertage, Ferien- und Brückentage: eigene Vergleichstage
  {
    // üblich (von 500 Plätzen): an Wochentagen 100, an Sonn- und Feiertagen 200, an Ferien- und Brückentagen 300 – mit der Spitze um 15 Uhr
    const je = (h, t) => (t === 7 ? 300 : t === 6 ? 200 : 100) + (h === 15 ? 25 : 0);
    const lauf = async (o, mehr = null, groesse = {}) => {
      const d = daten(U, { wochen: 3, frei: 4, ...o }); d.bereiche[901].schnitt = woche(o.je ?? je);
      if (o.aendern) o.aendern(d);
      const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => d]], ...groesse });
      await s.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf gezeichnet" });
      const r = await kasten(s, "musterbad");
      r.punkte = await s.js(() => [[...document.querySelectorAll(".bd-tg .bes")].map(x => x.textContent).join(" "), [...document.querySelectorAll(".bd-wo .bes")].map(x => x.textContent).join(" ")]);
      r.wochentitel = await s.js(() => [...document.querySelectorAll(".bad .h3")].map(x => x.textContent).find(t => /Woche/.test(t)).replace("Woche · Durchschnitt je Stunde ", ""));
      if (mehr) r.mehr2 = await mehr(s);
      await s.zu(); return r;
    };
    const tippe = async (s, t) => { await s.tippe(`.bd-tg [data-t="${t}"]`); const k = await kasten(s, "musterbad"); return [k.titel, k.text]; };
    // heute Ferientag, morgen Feiertag, übermorgen Brückentag, danach eine gewöhnliche Woche
    const B = { "2027-01-13": [7, "Ferien"], "2027-01-14": [6, "Musterfest"], "2027-01-15": [7, "Brückentag"] };
    let k = await lauf({ besonders: B }, async s => [await tippe(s, 3), await tippe(s, 4), await tippe(s, 5), await tippe(s, 6), await tippe(s, 2)]);
    p.eq("Ferientag: Vergleich mit Ferien- und Brückentagen (60 %), nicht mit Mittwochen (20 %)", k.kacheln[0], "Hallenbad | 30% | 150 von 500 Plätzen belegt | deutlich ruhiger als üblich (60 %)");
    // jetzt 150 statt üblich 300 (Faktor 0,5): 11:30 ist 64 min voraus → 300·(0,5+0,5·0,267) = 190 = 38 %
    p.eq("Ferientag: Überschrift, Legende und Prognose", [k.titel, k.text],
      ["Heute · Ferien Hallenbad", "gemessenPrognoseüblich an Ferien- und BrückentagenPrognose: 11 Uhr ≈ 38 % · 12 Uhr ≈ 46 % · meist am vollsten um 15 UhrAm ruhigsten heute: jetzt (30 %)"]);
    p.eq("Punkt an Ferien-, Feier- und Brückentag (Knöpfe und Woche), erklärt in der Überschrift der Woche", [k.punkte, k.wochentitel], [["Mi Do Fr", "Mi Do Fr"], "aus 3 Wochen ·  Feiertag, Ferien"]);
    p.eq("angetippt: Feiertag, Brückentag, Samstag, Sonntag und zurück zu heute – je mit ihren Vergleichstagen", k.mehr2, [
      ["Do 14.1. · Musterfest Hallenbad", "Am vollsten um 15 Uhr (45 %) · Durchschnitt aus 3 Sonn- und Feiertagen"],
      ["Fr 15.1. · Brückentag Hallenbad", "Am vollsten um 15 Uhr (65 %) · Durchschnitt aus 4 Ferien- und Brückentagen"],
      ["Üblich am Samstag Hallenbad", "samstags am vollsten um 15 Uhr (25 %) · Durchschnitt aus 3 Samstagen"],
      ["Üblich am Sonntag Hallenbad", "Am vollsten um 15 Uhr (45 %) · Durchschnitt aus 3 Sonn- und Feiertagen"],
      [k.titel, k.text]]);
    // die ganze Woche Ferien: kein Punkt an jedem Tag, dafür nennt die Überschrift die Ferientage
    const ferien = Object.fromEntries(voll.map(i => [tagPlus("2027-01-13", i), i === 2 ? [6, "Musterfest"] : [7, "Ferien"]]));
    k = await lauf({ besonders: ferien });
    p.eq("ganze Woche besonders: keine Punkte", [k.punkte, k.wochentitel], [["", ""], "aus 4 Ferientagen"]);
    // noch zu wenige Ferientage: nur heute kein Vergleich, die anderen Tage bleiben wählbar
    k = await lauf({ besonders: B, frei: 1 }, s => tippe(s, 5));
    p.eq("erst ein Ferientag gesammelt: kein falscher Vergleich mit Mittwochen", [k.kacheln[0], k.titel, k.text, k.tage, k.mehr2[0]],
      ["Hallenbad | 30% | 150 von 500 Plätzen belegt | Vergleich folgt mit den Daten", "Heute · Ferien Hallenbad", "Vergleich und Prognose ab 2 Ferien- und Brückentagen · gesammelt seit 23.12.", ["Mo", "Di", "Mi", "Do", "Sa", "So"], "Üblich am Samstag Hallenbad"]);
    // Stunden, in denen an allen Vergleichstagen niemand da war (sonntags kürzer offen), kommen vom Wochentag
    k = await lauf({ besonders: B, je: (h, t) => t === 6 && h >= 18 ? 0 : t === 6 ? 200 : 100 }, async s => { await s.tippe('.bd-tg [data-t="3"]');
      return s.js(() => [...document.querySelectorAll(".bd-chw svg > rect")].map(r => Math.round(r.getAttribute("height")))); });
    p.eq("Feiertag: Abendstunden, in denen sonntags zu ist, wie am Wochentag (halb so hohe Balken ab 18 Uhr)", [k.mehr2.length, new Set(k.mehr2.slice(0, 11)).size, k.mehr2.slice(11).every(x => Math.abs(x * 2 - k.mehr2[0]) <= 1)], [16, 1, true]);
    // ältere Auswertung ohne diese Angaben, unbrauchbare Angaben: wie ein gewöhnlicher Mittwoch
    const MITTWOCH = ["Heute und üblich Hallenbad", "Hallenbad | 30% | 150 von 500 Plätzen belegt | deutlich voller als üblich (20 %)"];
    k = await lauf({ aendern: d => { delete d.besonders; for (const b of Object.values(d.bereiche)) { b.anz.length = 7; b.schnitt.length = 7; } } });
    p.eq("ältere Auswertung (sieben Wochentage): gewöhnlicher Mittwoch", [k.titel, k.kacheln[0]], MITTWOCH);
    for (const schief of [[9, "x"], [7, ""], [7, 5], [2, "x"], "x", null, 7]) {
      k = await lauf({ besonders: { "2027-01-13": schief } });
      p.eq(`unbrauchbare Angabe ${JSON.stringify(schief)}: gewöhnlicher Mittwoch`, [k.titel, k.kacheln[0], k.punkte[0]], [...MITTWOCH, ""]);
    }
    const boese = '<img src=x onerror="window.__x=1">';
    k = await lauf({ besonders: { "2027-01-13": [7, boese], "2027-01-14": [6, boese] } }, async s => [(await tippe(s, 3))[0], await s.js(() => [window.__x === undefined, document.querySelectorAll(".bad img").length])]);
    p.eq("HTML im Namen eines Tages bleibt Text", [k.titel, k.mehr2], [`Heute · ${boese} Hallenbad`, [`Do 14.1. · ${boese} Hallenbad`, [true, 0]]]);
    // Überschrift und Wochentage stehen an der Wand in einer Zeile; der Name des Bereichs weicht, wenn er nicht mehr passt
    for (const [breite, hoehe, name, bereich] of [[1180, 820, "Ferien", true], [1180, 820, "Heilige Drei Könige", false], [1180, 820, "Tag der Deutschen Einheit", false], [1024, 768, "Heilige Drei Könige", false]]) {
      k = await lauf({ besonders: { "2027-01-13": [7, name] } }, s => s.js(() => {
        const r = q => document.querySelector(q).getBoundingClientRect(), t = r(".bd-ck .h3"), n = r(".bd-ck .h3>span"), b = r(".bd-tg"), kl = r(".bd-ck .h3 small"), g = r(".bd-ck");
        return [Math.abs(t.top + t.height / 2 - b.top - b.height / 2) < 3, n.right <= b.left, g.height < 34, kl.top < t.bottom - 4];
      }), { breite, hoehe });
      p.eq(`Überschrift „Heute · ${name}“ bei ${breite} px: eine Zeile, Bereich ${bereich ? "daneben" : "entfällt"}`, k.mehr2, [true, true, true, bereich]);
    }
  }

  // ---------- sechs Wochen: Prognose
  {
    const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => daten(U, { wochen: 6 })]] });
    await s.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf gezeichnet" });
    const k = await kasten(s, "musterbad");
    // jetzt 150 statt üblich 100 (Faktor 1,5); die Abweichung klingt über 4 Stunden ab: 11:30 ist 64 min voraus → 100·(1,5−0,5·0,267) = 137 = 27 %
    p.eq("Prognose der nächsten zwei Stunden", k.text, "gemessenPrognoseüblichPrognose: 11 Uhr ≈ 27 % · 12 Uhr ≈ 25 % · mittwochs am vollsten um 7 Uhr" + "Am ruhigsten heute: 14–17 Uhr (≈ 20 %)");
    // die Abweichung ist um 14:26 abgeklungen: ab 14 Uhr gilt üblich (20 %); gleich ruhige Stunden – die früheste mit zwei Nachbarn
    p.eq("ruhigste Zeit: frühestes Fenster mit dem kleinsten Wert, drei Stunden", k.ruhig, "Am ruhigsten heute: 14–17 Uhr (≈ 20 %)");
    p.eq("Verlauf: vergangene Stunden, jetzt, dann Prognose bis 22 Uhr", k.balken, "aaaj" + "p".repeat(12));
    p.eq("Woche: „aus 6 Wochen“", await s.js(() => [...document.querySelectorAll(".bad .h3")].map(x => x.textContent).find(t => /Woche/.test(t))), "Woche · Durchschnitt je Stunde aus 6 Wochen");
    await s.zu();
  }

  // ---------- ruhigste Zeit heute (Prognose, nur offene Stunden)
  {
    const zeit = (h, m) => Date.UTC(2027, 0, 13, h - 1, m);               // Mittwoch, Berliner Winterzeit
    // Ruhebad: Mittwoch 9 bis 21:30 Uhr, Donnerstag bis 23 Uhr (die Woche zeigt deshalb bis 22 Uhr)
    const ruhebad = { k: "ruhebad", name: "Ruhebad", kurz: "Ruhebad", url: "", stand: iso(U), bereiche: [{ id: "901", art: "swim", name: "Hallenbad" }], hinweise: [], zu: [],
      zeiten: [{ name: "Bad", z: [{ t: "Mi: 9 bis 21.30 Uhr", tage: [2], von: 540, bis: 1290 }, { t: "Do: 9 bis 23 Uhr", tage: [3], von: 540, bis: 1380 }] }] };
    const lauf = async (uhr, o = {}, speicher = wahl("musterbad"), k = "musterbad", vorher = null) => {
      const d = daten(uhr, { wochen: 6, ...o });
      if (o.schnitt) d.bereiche[901].schnitt = woche(o.schnitt);
      const s = await p.seite({ hash: "baeder", uhr, speicher, quellen: [[ROH, () => d]] });
      await s.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf gezeichnet" });
      if (vorher) await vorher(s);
      const r = await kasten(s, k); await s.zu(); return r;
    };
    // abends ruhig: 19 und 20 Uhr 2 %, 21 Uhr 3 % (im Rahmen), 22 Uhr wieder 20 %
    let k = await lauf(U, { schnitt: h => h === 19 || h === 20 ? 10 : h === 21 ? 15 : 100 });
    p.eq("Fenster aus der ruhigsten Stunde und ihren Nachbarn bis 2 Punkte darüber", k.ruhig, "Am ruhigsten heute: 19–22 Uhr (≈ 2 %)");
    k = await lauf(U, { schnitt: h => h === 19 ? 10 : h === 21 ? 0 : h === 22 ? 0 : 100, baeder: [ruhebad] }, wahl("ruhebad"), "ruhebad");
    p.eq("Stunde, die nur halb offen ist (21 Uhr, Schluss 21:30), und Stunden nach Schluss zählen nicht", k.ruhig, "Am ruhigsten heute: 19–20 Uhr (≈ 2 %)");
    k = await lauf(U, { z: { 901: 20, 902: 30 }, schnitt: h => h >= 18 ? 50 : 100 });
    p.eq("jetzt schon ruhiger als jede kommende Stunde: „jetzt“", k.ruhig, "Am ruhigsten heute: jetzt (4 %)");
    k = await lauf(U, { z: { 901: 20, 902: 30 }, schnitt: () => 25 });
    p.eq("jetzt gleich ruhig wie später: ebenfalls „jetzt“", k.ruhig, "Am ruhigsten heute: jetzt (4 %)");
    k = await lauf(zeit(6, 40), { z: { 901: 0, 902: 0 }, heute: reihe(() => null), schnitt: h => h === 8 ? 10 : 100 });
    // vor der Öffnung ist noch niemand da – das senkt die Prognose nicht: üblich sind um 8 Uhr 10 von 500 = 2 %
    p.eq("vor der Öffnung: erste Stunde ab 7:30 zählt erst ab 8 Uhr, kein „jetzt“, Prognose wie üblich", [k.ruhig, k.text.includes("Prognose: 7 Uhr ≈ 20 % · 8 Uhr ≈ 2 %")], ["Am ruhigsten heute: 8–9 Uhr (≈ 2 %)", true]);
    k = await lauf(zeit(21, 50), { z: { 901: 150, 902: 10 } });
    p.eq("21:50: die letzte volle Stunde (22 Uhr) zählt noch", k.ruhig, "Am ruhigsten heute: 22–23 Uhr (≈ 28 %)");
    k = await lauf(zeit(22, 10), { z: { 901: 150, 902: 10 } });
    p.eq("22:10: keine volle offene Stunde mehr – keine Zeile", [k.ruhig, /am vollsten/.test(k.text)], [null, true]);
    k = await lauf(U, { z: { 901: 150, 902: 0 }, hinweise: ["Die Sauna ist derzeit geschlossen."] }, { baeder: { wahl: ["musterbad"], ber: { musterbad: "902" } } });
    p.eq("Bereich laut Hinweis zu: keine Zeile", [k.titel, k.ruhig], ["Heute und üblich Sauna", null]);
    k = await lauf(U, {}, wahl("musterbad"), "musterbad", async s => { await s.tippe('.bd-tg button[data-t="5"]'); });
    p.eq("anderer Wochentag gewählt: keine Zeile", [k.titel, k.ruhig], ["Üblich am Samstag Hallenbad", null]);
    k = await lauf(U, {}, wahl("testbad"), "testbad");
    p.eq("Bad heute zu: keine Zeile", k.ruhig, null);
    k = await lauf(U, {}, wahl("zusatzbad"), "zusatzbad");
    p.eq("Öffnungszeit unbekannt: keine Zeile", k.ruhig, null);
  }

  // ---------- Alter des Werts, neue Daten, Reserve
  {
    let d = daten(U, { wochen: 3, alt: 59 }), reserve = null, rohDa = true;
    const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => rohDa ? d : { status: 500, text: "" }], datei("baeder", () => reserve ?? { status: 404, text: "" })] });
    await s.warte(() => document.querySelector(".bad"), { was: "Bad gezeichnet" });
    p.eq("59 min alter Wert gilt noch", await kopfzeile(s), "Stand 09:31 · Auslastung alle 15 min · Quelle: swm.de");
    // solange jemand die Seite bedient, bleibt sie offen (sonst springt sie nach 2 min zur Übersicht): je Minute eine Taste
    const warten = async min => { for (let i = 0; i < min; i++) { await s.taste("Shift"); await s.zeit(MIN); } };
    const vorher = s.an(ROH).length;
    await warten(2);
    p.eq("61 min alt: keine Angabe mehr", [await kopfzeile(s), (await kasten(s, "musterbad")).kacheln[0]], ["Auslastung gerade nicht bekannt · Quelle: swm.de", "Hallenbad | – | 500 Plätze | gerade keine Angabe"]);
    await warten(19);
    p.eq("offene Seite liest alle 5 min neu (4 Abrufe in 21 min)", s.an(ROH).length - vorher, 4);
    d = daten(U + 21 * MIN, { wochen: 3, z: { 901: 250, 902: 30 }, heute: reihe(h => h <= 10 ? 100 : null) });
    await warten(6);
    p.eq("neue Auswertung erscheint von selbst", [(await kopfzeile(s)), (await kasten(s, "musterbad")).kacheln[0]], ["Stand 10:47 · Auslastung alle 15 min · Quelle: swm.de", "Hallenbad | 50% | 250 von 500 Plätzen belegt | deutlich voller als üblich (20 %)"]);
    // Projekt nicht erreichbar: die mitveröffentlichte Fassung ist die Reserve – eine ältere ersetzt die neuere aber nicht
    rohDa = false; reserve = daten(U, { wochen: 3, z: { 901: 5 } });
    await warten(6);
    p.eq("ältere Reserve ersetzt die neuere Auswertung nicht", (await kasten(s, "musterbad")).kacheln[0], "Hallenbad | 50% | 250 von 500 Plätzen belegt | deutlich voller als üblich (20 %)");
    reserve = daten(U + 38 * MIN, { wochen: 3, z: { 901: 300, 902: 30 } });
    await warten(6);
    p.eq("neuere Reserve wird genommen", (await kasten(s, "musterbad")).kacheln[0], "Hallenbad | 60% | 300 von 500 Plätzen belegt | deutlich voller als üblich (20 %)");
    p.eq("Reserve kam von der Seite selbst", s.an("/Muenchen-radar/data/baeder.json").length > 0, true);
    // ohne Bedienung: nach 2 min zurück zur Übersicht, danach liest der Reiter nichts mehr
    await s.zeit(3 * MIN);
    const dann = s.an(/baeder\.json/).length;
    await s.zeit(30 * MIN);
    p.eq("ohne Bedienung zurück zur Übersicht; der verdeckte Reiter liest nicht weiter", [await s.js(() => location.hash), s.an(/baeder\.json/).length - dann], ["#start", 0]);
    await s.zu();
  }
  // ---------- Auslastung mit dem Teil „P+R“: die Bäder lesen nichts – erst beim Umschalten auf „Bäder“
  {
    const s = await p.seite({ hash: "pr", speicher: wahl("musterbad"), quellen: [[ROH, () => daten(U, { wochen: 3 })]] });
    const warten = async min => { for (let i = 0; i < min; i++) { await s.taste("Shift"); await s.zeit(MIN); } };
    await warten(11);
    p.eq("Auslastung mit „P+R“: kein Abruf für die Bäder (Öffnen und 11 min), ihr Teil ist verborgen", [s.an(/baeder\.json/).length, await s.js(() => document.querySelector("#ausl-baeder").hidden)], [0, true]);
    await s.tippe("#ausl-t-baeder");
    await s.warte(() => document.querySelector(".bad"), { was: "Bad gezeichnet" });
    p.eq("umgeschaltet auf „Bäder“: gleich gelesen, der Kasten steht da", [s.an(ROH).length, (await kasten(s, "musterbad")).kopf], [1, "Musterbad"]);
    // Tipp auf den schon gewählten Teil (und Pos1 dort): nichts wird zurückgesetzt – Auswahl bleibt offen, Samstag bleibt gewählt
    const zustand = () => s.js(() => [document.querySelector('.bad[data-k="musterbad"] .bd-tg .an')?.textContent, document.querySelector("#bd-wahl").hidden, document.querySelector("#bd-wahl-k").getAttribute("aria-expanded")]);
    await s.tippe('.bad[data-k="musterbad"] .bd-tg [data-t="5"]'); await s.tippe("#bd-wahl-k");
    p.eq("Samstag gewählt, Auswahl offen", await zustand(), ["Sa", false, "true"]);
    await s.tippe("#ausl-t-baeder"); await s.taste("Home");
    p.eq("Tipp auf „Bäder“ (schon gewählt) und Pos1: Auswahl bleibt offen, Samstag bleibt, kein neuer Abruf", [await zustand(), await s.js(() => document.activeElement?.id), s.an(ROH).length], [["Sa", false, "true"], "ausl-t-baeder", 1]);
    await s.tippe("#ausl-t-pr");
    await s.warte(() => document.querySelector("#ausl-baeder").hidden, { was: "wieder „P+R“" });
    const n = s.an(/baeder\.json/).length;
    await warten(11);
    p.eq("zurück auf „P+R“: die Bäder lesen nicht weiter (11 min)", s.an(/baeder\.json/).length - n, 0);
    await s.zu();
  }
  {
    // Wert aus der Zukunft (Uhr des Geräts geht nach): nicht verwenden
    const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => daten(U, { alt: -11 })]] });
    await s.warte(() => document.querySelector(".bad"), { was: "Bad gezeichnet" });
    p.eq("Wert mehr als 10 min in der Zukunft gilt nicht", await kopfzeile(s), "Auslastung gerade nicht bekannt · Quelle: swm.de");
    await s.zu();
  }
  {
    // nichts erreichbar bzw. unbrauchbar
    const u = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => ({ ...daten(U), stand: "kein Datum" })], datei("baeder", () => daten(U))] });
    await u.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf aus der Reserve" });
    p.wahr("Zeitstand unlesbar: die Reserve gilt", /30 %|150 von 500/.test(await u.js(() => document.querySelector(".bad .bd-ber").textContent)));
    await u.zu();
    const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, { stand: "x", baeder: "nein" }], datei("baeder", "kein JSON")] });
    await bereit(s);
    p.eq("unbrauchbare Daten: Hinweis statt Fehler", [await kopfzeile(s), await s.js(() => document.querySelectorAll(".bad").length)], ["Daten noch nicht da – sie kommen mit dem nächsten Abgleich", 0]);
    await s.zu();
  }
  {
    // kaputter Speicher des Geräts
    for (const kaputt of ["{", '"text"', '{"wahl":"musterbad"}', '{"wahl":[1,null,{}],"ber":5}', "[]"]) {
      const s = await p.seite({ hash: "baeder", speicher: { baeder: kaputt }, quellen: [[ROH, () => daten(U)]] });
      await bereit(s);
      p.eq(`Speicher „${kaputt}“: Seite zeigt die Auswahl`, await s.js(() => [document.querySelectorAll(".bad").length, document.querySelector("#bd-wahl").hidden]), [0, false]);
      await s.zu();
    }
    const s = await p.seite({ hash: "baeder", speicher: wahl("gibtsnicht", "musterbad", "a", "b", "probebad"), quellen: [[ROH, () => daten(U)]] });
    await s.warte(() => document.querySelector(".bad"), { was: "Bad gezeichnet" });
    p.eq("unbekannte Bäder in der Auswahl werden übergangen (höchstens vier Einträge zählen)", await s.js(() => [...document.querySelectorAll(".bad")].map(b => b.dataset.k)), ["musterbad"]);
    await s.zu();
  }

  // ---------- geöffnet / geschlossen
  {
    const zeit = (h, m, tag = 13) => Date.UTC(2027, 0, tag, h - 1, m);     // Berliner Winterzeit
    const lauf = async (uhr, o, k = "musterbad") => {
      const s = await p.seite({ hash: "baeder", uhr, speicher: wahl(k), quellen: [[ROH, () => daten(uhr, { wochen: 3, ...o })]] });
      await s.warte(() => document.querySelector(".bad"), { was: "Bad gezeichnet" });
      const r = await kasten(s, k); await s.zu(); return r;
    };
    let k = await lauf(zeit(6, 40), { z: { 901: 0, 902: 0 }, heute: reihe(() => null) });
    p.eq("vor der Öffnung", [k.pille, k.kacheln], ["öffnet um 7:30 Uhr", ["Hallenbad | geschlossen | 0 von 500 Plätzen | öffnet um 7:30 Uhr", "Sauna | geschlossen | 0 von 100 Plätzen | öffnet um 9 Uhr"]]);
    k = await lauf(zeit(7, 10), { z: { 901: 6, 902: 1 } });
    p.eq("vor der Öffnung sind schon Einzelne da: kein Vergleich", k.kacheln, ["Hallenbad | 1% | 6 von 500 Plätzen belegt | öffnet um 7:30 Uhr", "Sauna | 1% | 1 von 100 Plätzen belegt | öffnet um 9 Uhr"]);
    k = await lauf(zeit(23, 10), { z: { 901: 12, 902: 0 } });
    p.eq("nach Schluss sind noch Einzelne da: kein Vergleich", k.kacheln[0], "Hallenbad | 2% | 12 von 500 Plätzen belegt | für heute geschlossen");
    k = await lauf(zeit(23, 10), { z: { 901: 0, 902: 0 } });
    p.eq("nach Schluss", [k.pille, k.kacheln[0]], ["jetzt geschlossen", "Hallenbad | geschlossen | 0 von 500 Plätzen | für heute geschlossen"]);
    k = await lauf(zeit(10, 30), { z: { 904: 0 } }, "testbad");
    p.eq("Wochentag ohne Öffnung (Zeiten Sa–Mo, heute Mittwoch)", [k.pille, k.kacheln[0], k.zeiten.slice(0, 2)], ["heute geschlossen", "Hallenbad | geschlossen | 0 von 200 Plätzen | heute geschlossen", ["Bad", "Sa–Mo 10–18 Uhr"]]);
    k = await lauf(zeit(10, 30), { z: { 901: 0, 902: 0 }, hinweise: ["Die Sauna ist derzeit geschlossen."] });
    p.eq("0 Besucher zur Öffnungszeit: ohne Hinweis normale Anzeige, mit Hinweis „geschlossen“", k.kacheln,
      ["Hallenbad | 0% | 0 von 500 Plätzen belegt | deutlich ruhiger als üblich (20 %)", "Sauna | geschlossen | 0 von 100 Plätzen | laut Hinweis der SWM"]);
    k = await lauf(zeit(10, 30), {}, "beispielbad");
    p.eq("Zeiten: einzelne Tage und Zeile ohne Uhrzeit", k.zeiten.slice(0, 2), ["Bad", "Mo, Mi 9–20 Uhr · an Feiertagen geschlossen"]);
    k = await lauf(zeit(10, 30), {}, "zusatzbad");
    p.eq("Bad ohne Zeiten: kein Schild, kein Kasten „Öffnungszeiten“", [k.pille, k.zeiten], [null, []]);
    k = await lauf(Date.UTC(2027, 6, 14, 8, 30), {});                       // Sommerzeit: 10:30 Uhr in Berlin
    p.eq("Sommerzeit: gleiche Anzeige um 10:30 Uhr", [k.pille, k.balken], ["geöffnet · bis 23 Uhr", "aaaj" + "p".repeat(12)]);
  }

  // ---------- Feiertage: Sonderzeiten der SWM (Liste SONDER in js/baeder.js), Feiertage ohne Eintrag
  {
    const zeit = (j, mo, t, h, m) => Date.UTC(j, mo - 1, t, h - 1, m);     // Berliner Winterzeit
    const lauf = async (uhr, o = {}, k = "musterbad") => {
      const s = await p.seite({ hash: "baeder", uhr, speicher: wahl(k), quellen: [[ROH, () => daten(uhr, { wochen: 5, ...o })]] });
      await s.warte(() => document.querySelector(".bad"), { was: "Bad gezeichnet" });
      const r = await kasten(s, k); r.fett = await s.js(() => [...document.querySelectorAll(".bd-oz .jetzt")].map(x => x.textContent)); await s.zu(); return r;
    };
    const drei = "heute bis 14 Uhr · Fr 1.1. 12–20 Uhr";
    let k = await lauf(zeit(2026, 12, 21, 10, 30));
    p.eq("21.12.: gewöhnlicher Tag, die Sonderzeiten stehen schon da (10 Tage voraus)", [k.pille, k.zeiten.slice(0, 2)], ["geöffnet · bis 23 Uhr", ["Feiertage", "Do 24.12. bis 14 Uhr · Do 31.12. bis 14 Uhr"]]);
    k = await lauf(zeit(2026, 12, 24, 10, 30));
    p.eq("24.12. vormittags: bis 14 Uhr, Kassenschluss 13:30, nur „heute“ hervorgehoben", [k.pille, k.zeiten[1], k.zeiten.at(-1), k.fett],
      ["geöffnet · bis 14 Uhr", "heute bis 14 Uhr · Do 31.12. bis 14 Uhr · Fr 1.1. 12–20 Uhr", "Kassenschluss 13:30 · Badeschluss 13:45 · Seite der SWM", ["heute bis 14 Uhr"]]);
    p.eq("24.12.: Prognose nur bis zum Schluss um 14 Uhr (7–9 gemessen, 10 jetzt, 11–13 Prognose)", k.balken, "aaajppp");
    k = await lauf(zeit(2026, 12, 24, 15, 30), { z: { 901: 0, 902: 0 } });
    p.eq("24.12. nachmittags: geschlossen, auch die Sauna", [k.pille, k.kacheln], ["jetzt geschlossen", ["Hallenbad | geschlossen | 0 von 500 Plätzen | für heute geschlossen", "Sauna | geschlossen | 0 von 100 Plätzen | für heute geschlossen"]]);
    k = await lauf(zeit(2026, 12, 25, 15, 30));
    p.eq("25.12.: laut SWM die Zeiten des Wochentags", k.pille, "geöffnet · bis 23 Uhr");
    k = await lauf(zeit(2026, 12, 31, 13, 0));
    p.eq("31.12.: bis 14 Uhr, Neujahr angekündigt", [k.pille, k.zeiten[1]], ["geöffnet · bis 14 Uhr", drei]);
    k = await lauf(zeit(2027, 1, 1, 0, 2), { z: { 901: 0, 902: 0 } });
    p.eq("Neujahr kurz nach Mitternacht: öffnet um 12 Uhr", k.pille, "öffnet um 12 Uhr");
    k = await lauf(zeit(2027, 1, 1, 13, 0));
    p.eq("Neujahr: 12–20 Uhr", [k.pille, k.zeiten[1], k.zeiten.at(-1)], ["geöffnet · bis 20 Uhr", "heute 12–20 Uhr", "Kassenschluss 19:30 · Badeschluss 19:45 · Seite der SWM"]);
    k = await lauf(zeit(2027, 1, 1, 13, 0), {}, "testbad");
    p.eq("Neujahr: gilt auch für ein Bad, das freitags sonst zu ist", k.pille, "geöffnet · bis 20 Uhr");
    k = await lauf(zeit(2026, 12, 24, 10, 30), {}, "testbad");
    p.eq("24.12.: ein Bad, das donnerstags zu ist, bleibt zu", k.pille, "heute geschlossen");
    k = await lauf(zeit(2027, 1, 6, 10, 30));
    p.eq("Feiertag ohne Eintrag: keine Uhrzeit behaupten, auf die SWM verweisen", [k.pille, k.zeiten[1], k.zeiten.at(-1), k.fett],
      ["Feiertag · Zeiten bei der SWM", "heute Heilige Drei Könige: Zeiten können abweichen", "Seite der SWM", ["heute Heilige Drei Könige: Zeiten können abweichen"]]);
    k = await lauf(zeit(2027, 12, 24, 10, 30));
    p.eq("24.12. eines Jahres ohne Eintrag: ebenso", k.pille, "Feiertag · Zeiten bei der SWM");
    // die Seite des Bades sagt: An Feiertagen gelten die Zeiten des Wochentags (ausgenommen Heiligabend, Silvester, Neujahr)
    const regel = damen => uhr => { const d = daten(uhr, { wochen: 5 }); Object.assign(d.baeder[0], { feiertage: "wochentag", sauna: { damen: [damen] } }); return { baeder: d.baeder }; };
    k = await lauf(zeit(2027, 1, 6, 10, 30), regel(0)(zeit(2027, 1, 6, 10, 30)));
    p.eq("Feiertag mit Regel der SWM: Zeiten des Wochentags", [k.pille, k.zeiten[1], k.zeiten.at(-1)],
      ["geöffnet · bis 23 Uhr", "heute Heilige Drei Könige: Zeiten wie mittwochs", "Kassenschluss 22:30 · Badeschluss 22:45 · Seite der SWM"]);
    p.eq("Feiertag mit Regel der SWM: „heute“ und die geltenden Zeiten hervorgehoben", k.fett, ["heute Heilige Drei Könige: Zeiten wie mittwochs", "täglich 7:30–23 Uhr", "täglich 9–23 Uhr"]);
    k = await lauf(zeit(2027, 1, 6, 10, 30), regel(2)(zeit(2027, 1, 6, 10, 30)));
    p.eq("Feiertag am Damentag der Sauna: gemischt", k.zeiten[1], "heute Heilige Drei Könige: Zeiten wie mittwochs, Sauna gemischt");
    for (const [name, ...w] of [["Heiligabend", 2027, 12, 24, 10, 30], ["Silvester", 2027, 12, 31, 10, 30], ["Neujahr", 2028, 1, 1, 13, 0]]) {
      k = await lauf(zeit(...w), regel(0)(zeit(...w)));
      p.eq(`${name} ohne Eintrag: auch mit dieser Regel unbekannt`, [k.pille, k.zeiten[1]], ["Feiertag · Zeiten bei der SWM", `heute ${name}: Zeiten können abweichen`]);
    }
    k = await lauf(zeit(2026, 12, 31, 13, 0), { frei: 4, besonders: { "2026-12-31": [7, "Ferien"] } });
    p.eq("Silvester in den Ferien: die Überschrift nennt Silvester", k.titel, "Heute · Silvester Hallenbad");
    k = await lauf(zeit(2027, 1, 1, 13, 0), {}, "zusatzbad");
    p.eq("Bad ohne Zeiten: auch am Feiertag kein Schild", [k.pille, k.zeiten], [null, []]);
  }

  // ---------- Verlauf heute: Lücken, alter Stand
  {
    const lauf = async o => {
      const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => daten(U, o)]] });
      await s.warte(() => document.querySelector(".bad"), { was: "Bad gezeichnet" });
      const r = await kasten(s, "musterbad"); await s.zu(); return r;
    };
    let k = await lauf({ heute: reihe(h => h === 7 || h === 10 ? 100 : null) });
    p.eq("Lücke bis 3 Stunden wird verbunden (7, 8, 9 Uhr und jetzt)", k.balken, "aaaj");
    k = await lauf({ heute: reihe(h => h === 6 || h === 10 ? 100 : null), z: {} });
    p.eq("längere Lücke bleibt offen; ohne jüngsten Wert zeigt die laufende Stunde ihr Mittel", [k.balken, k.jetzt[0]], ["j", "20 %"]);
    k = await lauf({ stand: U - 26 * 3600e3 });
    p.eq("Auswertung von gestern: ihre Stundenwerte zählen heute nicht", k.balken, "j");
  }

  // ---------- Sperrungen als kurze Zeilen (heute ist der 13.1.2027)
  {
    const FAELLE = [
      ["Hauptsatz, Grund vorweg", ["Aufgrund einer technischen Störung ist der Saunabereich bis auf Weiteres geschlossen. Wir bitten um Verständnis."], [], ["Saunabereich geschlossen"], ""],
      ["nur ein Satz mit Sperrung", ["Das Bad ist geöffnet. Das Außenbecken wird derzeit saniert und ist außer Betrieb. Bis es wieder genutzt werden kann, erhalten Sie Nachlass."], [], ["Außenbecken außer Betrieb"], ""],
      ["Nebensatz mit „aufgrund der …“", ["Bitte beachten Sie, dass aufgrund der Schließung des Außenbeckens der Außenbereich aktuell gesperrt ist."], [], ["Außenbereich gesperrt"], ""],
      ["Zusatz im Genitiv", ["Aufgrund von Bauschäden steht das Dampfbad des Saunabereichs derzeit nicht zur Verfügung."], [], ["Dampfbad des Saunabereichs nicht zur Verfügung"], ""],
      ["Zusatz mit „in der“", ["Aufgrund einer Störung ist auch das Dampfbad in der Schwimmhalle bis auf weiteres außer Betrieb"], [], ["Dampfbad in der Schwimmhalle außer Betrieb"], ""],
      ["zwei Wörter als Name", ["Wegen Bauarbeiten steht der Sauna Freilufthof bis auf Weiteres nicht zur Verfügung."], [], ["Sauna Freilufthof nicht zur Verfügung"], ""],
      ["Zusatz „im …“, Folgesatz ohne Sperrung", ["Aufgrund eines Defekts ist der Aufzug im Innenbereich (Richtung Sauna) bis auf weiteres außer Betrieb. Somit ist der Saunabereich nicht barrierefrei erreichbar."], [], ["Aufzug im Innenbereich außer Betrieb"], ""],
      ["Datum in der Zukunft wird genannt", ["Am 15. Januar 2027 ist das Lehrschwimmbecken aufgrund technischer Arbeiten ganztägig außer Betrieb"], [], ["Lehrschwimmbecken außer Betrieb am 15.1."], ""],
      ["Datum heute", ["Am 13.1. ist die Rutsche gesperrt."], [], ["Rutsche gesperrt heute"], ""],
      ["Datum vorbei: keine Zeile, der Hinweis bleibt als Text", ["Am 11. Januar war die Sauna geschlossen."], [], ["Am 11. Januar war die Sauna geschlossen."], ""],
      ["Datum im Dezember liegt zurück", ["Am 24. Dezember ist das Bad geschlossen.", "Die Rutsche ist gesperrt."], [], ["Rutsche gesperrt"], "+1"],
      ["Datum im Juni gilt für dieses Jahr", ["Am 6. Juni ist das Bad geschlossen."], [], ["Bad geschlossen am 6.6."], ""],
      ["Zeitraum: zeitweise", ["Vom 12. bis 14. Januar ist das Hallenbad wegen Revision geschlossen."], [], ["Hallenbad geschlossen zeitweise"], ""],
      ["Uhrzeit: zeitweise", ["Die Sauna ist ab 18 Uhr geschlossen."], [], ["Sauna geschlossen zeitweise"], ""],
      ["Wochentag: zeitweise", ["Montags ist die Sauna geschlossen."], [], ["Sauna geschlossen zeitweise"], ""],
      ["und-Verbindung", ["Die Sauna und das Dampfbad sind bis auf Weiteres geschlossen."], [], ["Sauna und Dampfbad geschlossen"], ""],
      ["Genitiv mit „der“", ["Die Rutsche der Sauna ist gesperrt."], [], ["Rutsche der Sauna gesperrt"], ""],
      ["Eigenschaftswort bleibt", ["Wegen eines Defekts ist die kleine Schwimmhalle geschlossen."], [], ["Kleine Schwimmhalle geschlossen"], ""],
      ["zwei Sperrungen in einem Satz", ["Das Becken ist gesperrt und die Rutsche außer Betrieb."], [], ["Becken gesperrt", "Rutsche außer Betrieb"], ""],
      ["Sperrwort vor dem Hauptwort", ["Geschlossen bleibt bis auf Weiteres die Sauna."], [], ["Sauna geschlossen"], ""],
      ["kein Hauptwort: der Satz selbst", ["Sie ist bis auf Weiteres geschlossen."], [], ["Geschlossen · Sie ist bis auf Weiteres geschlossen."], ""],
      ["Hinweise ohne Sperrung: der erste als Text, „+1“", ["Bitte beachten Sie, dass der Parkplatz kostenpflichtig ist.", "Aufgrund einer Störung schwankt die Temperatur im Becken."], [], ["Bitte beachten Sie, dass der Parkplatz kostenpflichtig ist."], "+1"],
      ["„geschlossene Veranstaltung“ ist keine Sperrung", ["Am Abend findet eine geschlossene Veranstaltung statt."], [], ["Am Abend findet eine geschlossene Veranstaltung statt."], ""],
      ["Markierung der SWM (derzeit geschlossen)", [], ["Außenwarmbecken mit Sprudelliegen, Massagedüsen und Nackenduschen"], ["Außenwarmbecken geschlossen"], ""],
      ["gleiche Sperrung nur einmal", ["Die Sauna ist geschlossen.", "Bitte beachten Sie: Die Sauna ist geschlossen."], [], ["Sauna geschlossen"], ""],
      ["Punkt nach einer Zahl trennt keinen Satz; Datum mit Uhrzeit heißt „zeitweise“", ["Am Donnerstag den 14. Januar ab 15.00 Uhr ist die Sauna geschlossen. Wir bitten um Verständnis."], [], ["Sauna geschlossen zeitweise"], ""],
      ["„Bäder“ enthält kein „der“", ["Alle Bäder sind am 24.1. geschlossen."], [], ["Geschlossen · Alle Bäder sind am 24.1. geschlossen."], ""],
      ["Jahr im Datum zählt", ["Am 24. Dezember 2027 ist das Bad geschlossen."], [], ["Bad geschlossen am 24.12."], ""],
      ["ss statt ß", ["Die Rutsche ist ausser Betrieb."], [], ["Rutsche außer Betrieb"], ""],
      ["drei Sperrungen und ein Hinweis: zwei Zeilen, „+2“", ["Die Sauna ist geschlossen.", "Die Rutsche ist gesperrt.", "Das Dampfbad ist außer Betrieb.", "Der Parkplatz ist kostenpflichtig."], [], ["Sauna geschlossen", "Rutsche gesperrt"], "+2"],
      ["HTML im Hinweis bleibt Text", ["Der Bereich <img src=x onerror=window.__x=1> ist <b>geschlossen</b>."], [], ["Bereich geschlossen"], ""],
    ];
    const baeder = FAELLE.map(([, hinweise, zu], i) => ({ k: "fall" + i, name: "Fall " + i, kurz: "Fall " + i, url: "", stand: iso(U), bereiche: [], zeiten: [{ name: "Bad", z: [{ t: "täglich", tage: voll, von: 420, bis: 1380 }] }], hinweise, zu }));
    const s = await p.seite({ hash: "baeder", speicher: wahl("fall0"), quellen: [[ROH, () => daten(U, { baeder })]] });
    await s.warte(() => document.querySelector(".bad"), { was: "Bad gezeichnet" });
    for (let i = 0; i < FAELLE.length; i += 4) {
      const gruppe = FAELLE.slice(i, i + 4).map((_, j) => "fall" + (i + j));
      await s.js(w => localStorage.setItem("baeder", JSON.stringify({ wahl: w, ber: {} })), gruppe);
      await s.gehe("start"); await s.gehe("baeder");
      for (const [j, k] of gruppe.entries()) {
        const r = await kasten(s, k), [name, , , zeilen, mehr] = FAELLE[i + j];
        p.eq("Sperrzeile: " + name, [r.zeilen, r.mehr], [zeilen, mehr]);
      }
    }
    p.eq("HTML aus einem Hinweis wird nicht ausgeführt", await s.js(() => [window.__x === undefined, document.querySelectorAll(".bad img, .bad .bd-hin b b").length]), [true, 0]);
    await s.zu();
  }
  {
    // aufklappen: ganzer Text der SWM
    const hinweise = ["Der Parkplatz ist kostenpflichtig.", "Der Saunabereich bleibt am 15. Januar wegen Wartung geschlossen. Wir bitten um Verständnis."];
    const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => daten(U, { hinweise, zu: ["Sprungturm (bis auf Weiteres)"] })]] });
    await s.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf gezeichnet" });
    let k = await kasten(s, "musterbad");
    const hoch = k.bild[2];
    p.eq("zugeklappt: zwei Zeilen, „+1“ für den Hinweis ohne Sperrung", [k.zeilen, k.mehr, k.auf], [["Saunabereich geschlossen am 15.1.", "Sprungturm geschlossen"], "+1", false]);
    await s.tippe('.bd-hin[data-k="musterbad"]');
    k = await kasten(s, "musterbad");
    p.eq("aufgeklappt: ganzer Text, Sperrung zuerst, Markierungen der SWM, Quelle", [k.zeilen, k.auf, await s.text(".bd-hin small")],
      [["Der Saunabereich bleibt am 15. Januar wegen Wartung geschlossen. Wir bitten um Verständnis.", "Der Parkplatz ist kostenpflichtig.", "Derzeit geschlossen: Sprungturm (bis auf Weiteres)"], true, "Hinweis der SWM"]);
    p.eq("aufgeklappt: der Verlauf bleibt gleich hoch und füllt seine Fläche; der Kasten bleibt im Bild und blättert in sich", [k.bild[2] === hoch, k.bild[0], k.bild[1], await s.js(() => { const b = document.querySelector(".bad"), r = b.getBoundingClientRect(); return [r.bottom <= innerHeight, b.scrollHeight === b.clientHeight || getComputedStyle(b).overflowY]; })], [true, true, true, [true, "auto"]]);
    await s.tippe('.bd-hin[data-k="musterbad"]');
    p.eq("erneut getippt: wieder zu", (await kasten(s, "musterbad")).auf, false);
    await s.zu();
  }

  // ---------- gefährliche Inhalte, Link
  {
    const boese = '<img src=x onerror="window.__x=1">';
    const baeder = [{ k: "b1", name: boese, kurz: boese, url: "javascript:window.__x=2", stand: iso(U), bereiche: [{ id: "901", art: "swim", name: boese }], hinweise: [boese], zu: [boese],
      zeiten: [{ name: boese, z: [{ t: boese }] }] },
      { k: "b2", name: "B2", kurz: "B2", url: "", stand: iso(U), bereiche: [], hinweise: [boese], zu: [], zeiten: [{ name: "Bad", z: [{ t: "täglich", tage: voll, von: 420, bis: 1380 }] }] }];   // Hinweis ohne Sperrung: steht zugeklappt als Text da
    const s = await p.seite({ hash: "baeder", speicher: wahl("b1", "b2"), quellen: [[ROH, () => daten(U, { baeder })]] });
    await s.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf gezeichnet" });
    p.eq("Hinweis ohne Sperrung: HTML steht als Text in der Zeile", (await kasten(s, "b2")).zeilen, [boese]);
    await s.tippe(".bd-hin"); await s.tippe("#bd-wahl-k");
    p.eq("HTML in Namen, Bereich, Zeiten, Hinweisen: steht als Text da, nichts wird ausgeführt", await s.js(b => [window.__x === undefined, document.querySelectorAll('section[data-teil="baeder"] img').length,
      document.querySelector(".bd-kopf b").textContent === b, document.querySelector(".bd-b .n").textContent === b, document.querySelector("#bd-wahl .chip").firstChild.textContent === b], boese), [true, 0, true, true, true]);
    p.eq("unsichere Adresse: kein Link", await s.js(() => document.querySelectorAll(".bd-oz a").length), 0);
    await s.zu();
    // auch dort, wo Zahlen erwartet werden: Plätze eines Bereichs (ohne Live-Wert) und Zahl der gesammelten Tage
    const d = daten(U, { wochen: 2, z: { 901: 150 } });
    d.bereiche[901].anz = [...voll, 7].map(() => boese); d.bereiche[902].max = boese; d.baeder[0].zeiten[0].name = [boese];
    const z = await p.seite({ hash: "baeder", speicher: wahl("musterbad"), quellen: [[ROH, () => d]] });
    await z.warte(() => document.querySelector(".bad .bd-chw svg"), { was: "Verlauf gezeichnet" });
    const k = await kasten(z, "musterbad");
    p.eq("HTML statt einer Zahl: Plätze stehen als Text da, unbrauchbare Zahl der Tage gilt als keine", [k.kacheln[1], k.text.startsWith("Vergleich und Prognose ab 2 Mittwochen")], [`Sauna | – | ${boese} Plätze | gerade keine Angabe`, true]);
    p.eq("HTML statt einer Zahl: nichts wird eingesetzt oder ausgeführt", await z.js(() => [window.__x === undefined, document.querySelectorAll('section[data-teil="baeder"] img').length]), [true, 0]);
    await z.zu();
    // falsche Formen in einem Bad: Nur das Unlesbare fehlt, beide Bäder stehen da
    const f = daten(U, { wochen: 2, z: { 901: 150 } });
    Object.assign(f.baeder[0], { zeiten: [null, { name: 5, z: "x" }, { name: "Bad", z: [null, { t: "kaputt", tage: 3, von: 1 }, { t: "täglich", tage: voll, von: 420, bis: 1380 }] }], hinweise: 7, zu: {}, sauna: { herren: 5 } });
    f.bereiche[901].name = 9;
    const y = await p.seite({ hash: "baeder", speicher: wahl("musterbad", "probebad"), quellen: [[ROH, () => f]] });
    await y.warte(() => document.querySelectorAll(".bad .bd-chw svg").length === 2, { was: "zwei Verläufe" });
    p.eq("falsche Formen in einem Bad: das Lesbare steht da", await y.js(() => [document.querySelectorAll(".bad").length, document.querySelector(".bad .bd-oz").innerText.replace(/\s+/g, " ").trim()]), [2, "Bad täglich 7–23 Uhr Kassenschluss 22:30 · Badeschluss 22:45 · Seite der SWM"]);
    await y.zu();
  }

  // ---------- Größen: nichts rollt seitlich, an der Wand passt alles auf den Schirm
  {
    const s = await p.seite({ hash: "baeder", speicher: wahl("musterbad", "probebad"), quellen: [[ROH, () => daten(U, { wochen: 6, hinweise: ["Die Sauna ist geschlossen."] })]] });
    await s.warte(() => document.querySelectorAll(".bad .bd-chw svg").length === 2, { was: "zwei Verläufe" });
    const mass = () => s.js(() => { const e = document.scrollingElement, w = [...document.querySelectorAll(".bd-chw")];
      return { quer: e.scrollWidth <= innerWidth, hoch: e.scrollHeight <= innerHeight, bild: w.every(x => { const v = x.querySelector("svg"); return v && v.getAttribute("width") == x.clientWidth && v.getAttribute("height") == x.clientHeight; }), h: w.map(x => x.clientHeight) }; });
    let m = await mass();
    p.eq("Wand 1180×820: nichts rollt, Verläufe füllen ihre Fläche", [m.quer, m.hoch, m.bild, m.h.every(h => h >= 118 && h <= 250)], [true, true, true, true]);
    for (const [w, h] of [[1024, 768], [820, 1180], [390, 844]]) {
      await s.groesse(w, h);
      await s.warte(() => [...document.querySelectorAll(".bd-chw")].every(x => x.querySelector("svg")?.getAttribute("width") == x.clientWidth), { was: `Verläufe an ${w}×${h} angepasst` });
      m = await mass();
      p.eq(`${w}×${h}: kein seitliches Rollen, Verläufe passen`, [m.quer, m.bild], [true, true]);
      if (w === 390) p.eq("Handy: Verlauf fest 150 px hoch", m.h, [150, 150]);
    }
    await s.zu();
    const v = await p.seite({ hash: "baeder", speicher: wahl("musterbad", "probebad", "testbad", "beispielbad"), quellen: [[ROH, () => daten(U, { wochen: 6 })]] });
    await v.warte(() => document.querySelectorAll(".bad").length === 4, { was: "vier Bäder" });
    p.eq("vier Bäder an der Wand: kein seitliches Rollen", await v.js(() => document.scrollingElement.scrollWidth <= innerWidth), true);
    await v.zu();
  }
}
