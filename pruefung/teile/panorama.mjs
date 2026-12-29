// Prüft das Münchner Panorama hinter der Seite (index.html #pano, app/uebersicht.js panoPassen, app/grund.js turmUhren, js/skin.js panoLaden):
// Türme und Kirchen nur auf freiem Platz und nie hinter einem Kasten, Bilder je Himmel, echte Zeit an den Turmuhren, sanfter Wechsel des
// Himmels, Handy. Alle Daten erfunden.
import { readdirSync, readFileSync } from "node:fs";
import { datei } from "../welt.mjs";
import { heizung, raum, H, HP, sp } from "./steuern.mjs";

const SEK = 1e3, um = (h, m = 0) => Date.UTC(2027, 0, 13, h - 1, m);   // 13.1.2027, Berliner Winterzeit
const BILD = n => new URL("../../" + n, import.meta.url);
// die Größe folgt den Kästen erst mit dem nächsten Bild (ResizeObserver): ein paar Bilder abwarten
const ruhig = async s => { await s.ruhe(); await s.js(() => new Promise(r => { let n = 4; const f = () => n-- ? requestAnimationFrame(f) : r(); f(); })); };
const OHNE_WETTER = [[/open-meteo\.com/, "aus"]];
const HIMMEL = ["morgen", "tag", "abend", "nacht", "grau", "nachtgrau"];
// Höhe der Bauten im Bild (px bei Größe 1): rechts 232 von 300 (höchster Turm), links ragt der Olympiaturm 190 über den Horizont. Der liegt 82 px über
// dem unteren Rand; der Turm wächst von dort aus (h: Horizont im Bild des Olympiaparks)
const lage = s => s.js(() => {
  const p = document.querySelector("#pano"), q = (x, breite, hoch) => { const r = p.querySelector(x).getBoundingClientRect(), k = r.width / breite; return { k: +k.toFixed(3), o: r.bottom - hoch * k, u: r.bottom, h: Math.round(r.bottom - 82 * k), l: r.left, r: r.right }; };
  const u = l => Math.max(...[...document.querySelectorAll(l)].map(e => e.getBoundingClientRect()).filter(r => r.height).map(r => r.bottom));
  const re = document.querySelector(".rechts").getBoundingClientRect();
  return { zeigt: getComputedStyle(p).display !== "none", ki: q(".ki", 400, 232), ol: q(".ol", 490, 272), hoehe: innerHeight, breite: innerWidth,
    kasten: u(".rechts>:not(.zuhause),.zuhause>*"), knopf: u("#nav a"), re: re.left, quer: document.documentElement.scrollWidth > innerWidth };
});
const himmel = s => s.js(() => document.documentElement.dataset.himmel);

export default async function (p) {
  const auf = async o => { const s = await p.seite({ breite: 1180, hoehe: 820, uhr: um(12), quellen: OHNE_WETTER, ...o }); await s.zeit(3000); await ruhig(s); return s; };
  // rechts: groß genug, unter dem letzten Kasten, am unteren und rechten Rand · links: groß genug, unter dem letzten Knopf, am Horizont · nichts ragt quer hinaus
  const frei = m => [m.ki.k >= .55, m.ki.o >= m.kasten + 10, m.ki.u === m.hoehe && m.ki.r === m.breite, m.ol.k >= .55, m.ol.o >= m.knopf + 8, m.ol.h === m.hoehe - 82 && m.ol.l === 0, !m.quer];
  const GUT = [true, true, true, true, true, true, true];

  for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [1366, 1024]]) {
    const s = await auf({ breite: b, hoehe: h }), m = await lage(s);
    p.eq(`${b}×${h}: Kirchen rechts und Olympiaturm links auf freiem Platz, unten passend`, [m.zeigt, frei(m)], [true, GUT]);
    p.eq(`${b}×${h}: liegt hinter allem und fängt keine Tipps ab`, await s.js(() => [getComputedStyle(document.querySelector("#pano")).zIndex, !!document.elementFromPoint(innerWidth - 100, innerHeight - 60).closest("#pano")]), ["-1", false]);
    await s.zu();
  }

  // sehr breites Fenster: keine Kante links und rechts
  const weit = await auf({ breite: 2560, hoehe: 1300 });
  p.eq("2560×1300: Berge, Stadt und Dächer reichen von Rand zu Rand", await weit.js(() => ["al", "fe", "na"].map(k => { const r = document.querySelector("#pano ." + k).getBoundingClientRect(); return r.left <= 0 && r.right >= innerWidth; })), [true, true, true]); await weit.zu();

  // rechts wird es voller: kleiner, dann weg – und wieder da, sobald Platz ist
  let s = await auf({});
  const voll = async px => { await s.js(px => { let e = document.querySelector("#probe-voll"); if (!e) { e = document.createElement("div"); e.id = "probe-voll"; document.querySelector("#status").append(e); } e.style.cssText = `flex:none;width:100%;height:${px}px`; }, px); await ruhig(s); };
  const leer = await lage(s), platz = leer.hoehe - leer.kasten;
  await voll(platz - 180); let m = await lage(s);
  p.eq("wenig Platz: Kirchen kleiner, weiter unter dem Kasten", [m.ki.k >= .55 && m.ki.k < leer.ki.k, m.ki.o >= m.kasten + 10], [true, true]);
  await voll(platz - 100); p.eq("kein Platz: Kirchen weg, Olympiaturm bleibt", await lage(s).then(m => [m.ki.k, m.ol.k >= .55]), [0, true]);
  await voll(0); p.eq("wieder Platz: Kirchen zurück", frei(await lage(s)), GUT);

  // andere Seiten: Berge, Stadt und Olympiaturm bleiben, die Kirchen (dort lägen Kästen darüber) blenden aus
  const kirchen = o => s.warte(o => getComputedStyle(document.querySelector("#pano .ki")).opacity === o, { frist: 4000, was: "Kirchen " + o }, o).then(() => true, () => false);
  await s.gehe("wetter"); await ruhig(s);
  p.eq("andere Seite: Panorama ohne die Kirchen", [(await lage(s)).zeigt, await kirchen("0")], [true, true]);
  await s.groesse(1024, 768); await s.gehe("start"); await ruhig(s);
  p.eq("zurück auf der Übersicht, inzwischen anderes Fenster: passt wieder", [frei(await lage(s)), await kirchen("1")], [GUT, true]);
  await s.groesse(1180, 560); await ruhig(s);
  p.eq("niedriges Fenster: kein Panorama", (await lage(s)).zeigt, false);
  await s.zu();

  // Turmuhren: Zeiger nach der Uhr der Seite, jede Minute weiter
  const zeiger = s => s.js(() => ["#pano .zs", "#pano .zm"].map(q => [...document.querySelectorAll(q)].map(e => /^rotate\(([\d.]+)\)$/.exec(e.getAttribute("transform"))?.[1])).map(l => [l.length, [...new Set(l)].join()]));
  s = await auf({ uhr: um(16, 34) });
  p.eq("Turmuhren: alle sieben zeigen 16:34", await zeiger(s), [[7, String(4 * 30 + 17)], [7, String(34 * 6)]]);
  await s.zeit(60 * SEK);
  p.eq("Turmuhren: eine Minute später 16:35", await zeiger(s), [[7, "137.5"], [7, "210"]]);
  await s.zu();

  // Bilder je Himmel: js/skin.js lädt genau die, die index.html zeigt; alle liegen im Projekt. Lichter: Blinklicht nur ab der Dämmerung, Sterne nur bei klarer Nacht
  s = await auf({});
  const bilder = await s.js(H => H.map(h => { const r = document.documentElement; r.dataset.himmel = h;
    const css = ["wolken", "alpen", "fern", "oly", "kirchen", "nah", "sterne"].map(e => getComputedStyle(r).getPropertyValue("--p-" + e).trim()).filter(x => x && x !== "none").map(x => /img\/[\w.-]+/.exec(x)[0]);
    return [h, css.sort(), panoBilder(h).sort(), getComputedStyle(document.querySelector("#pano .rot")).display !== "none"]; }), HIMMEL);
  p.eq("Bilder: Seite und Vorladen nennen je Himmel dieselben", bilder.filter(([, a, b]) => a.join() !== b.join()).map(x => x[0]), []);
  p.eq("Bilder: alle im Projekt und keins übrig", [...new Set(bilder.flatMap(x => x[1]))].sort(), readdirSync(BILD("img")).filter(f => f.startsWith("pano-")).map(f => "img/" + f).sort());
  p.eq("Wolken: je Himmel ein eigenes Bild, weich über den Verlauf gelegt", [new Set(bilder.map(x => x[1].find(f => f.includes("wolken")))).size, await s.js(() => getComputedStyle(document.body, "::before").backgroundBlendMode)], [6, "soft-light, normal"]);
  p.eq("Alpen nur bei klarer Sicht, Sterne nur nachts, Blinklicht ab der Dämmerung", bilder.map(([h, a, , rot]) => [h, a.some(x => x.includes("alpen")), a.some(x => x.includes("sterne")), rot].join(" ")),
    ["morgen true false false", "tag true false false", "abend true false true", "nacht true true true", "grau false false false", "nachtgrau false false true"]);
  await s.zu();

  // Himmelswechsel: erst sind die neuen Bilder da, dann wechseln Himmel, Farbe der Statusleiste und Stadt zusammen
  const farbe = s => s.js(() => document.querySelector('meta[name="theme-color"]').content);
  for (const [name, kommen] of [["Bilder kommen", true], ["Bilder hängen", false]]) {
    const offen = [], NACHT = [/\/img\/pano-[a-z]+-nacht-\d+\.webp|\/img\/pano-sterne\.webp/, async a => { await new Promise(r => offen.push(r)); return { status: 200, kopf: { "content-type": "image/webp" }, bytes: readFileSync(BILD("img/" + a.url.pathname.split("/").pop())) }; }];
    const vor = ms => s.js(ms => __uhr.vor(ms), ms);   // wie s.zeit, ohne danach auf die (hängenden) Bilder zu warten
    s = await auf({ uhr: um(17, 20), quellen: [NACHT, ...OHNE_WETTER] });
    const vorher = [await himmel(s), await farbe(s)];
    for (let i = 0; i < 120 && await s.js(() => himmelZiel) !== "nacht"; i++) await vor(5 * SEK);   // bis die Seite die Nacht will (40 min nach Sonnenuntergang), höchstens 10 min
    for (let i = 0; i < 40 && offen.length < 7; i++) await new Promise(r => setTimeout(r, 50));
    p.eq(`Himmelswechsel, ${name}: solange sie laden, bleibt der Abend stehen`, [vorher, [await himmel(s), await farbe(s)], offen.length], [["abend", "#090f1e"], ["abend", "#090f1e"], 7]);
    if (kommen) offen.splice(0).forEach(r => r()); else await vor(10.1 * SEK);
    await s.warte(() => document.documentElement.dataset.himmel === "nacht", { was: "Nacht" });
    p.eq(`Himmelswechsel, ${name}: dann Nacht${kommen ? "" : " – nach 10 s auch ohne sie"}`, [await himmel(s), await farbe(s)], ["nacht", "#060a14"]);
    offen.splice(0).forEach(r => r()); await s.zu();
  }

  // mit Räumen rechts, auch wenn sie erst nach dem Laden kommen
  const hz = heizung(["Wohnzimmer", "Küche", "Bad", "Arbeitszimmer", "Gästezimmer"].map((n, i) => raum(i + 1, n)));
  s = await auf({ quellen: [...OHNE_WETTER, datei("heizung", { url: H }), hz.quelle], speicher: { heizungPass: sp(HP) } });
  await s.warte(() => document.querySelectorAll("#zuhause-r .zr").length === 5, { was: "Räume" }); await ruhig(s);
  p.eq("mit fünf Räumen: Kirchen unter den Räumen", frei(await lage(s)), GUT); await s.zu();

  // Handy: Abschluss der Übersicht unter dem letzten Kasten, über der Leiste; andere Seiten ohne
  s = await auf({ breite: 390, hoehe: 844 });
  await s.js(() => scrollTo(0, document.documentElement.scrollHeight)); await ruhig(s); m = await lage(s);
  p.eq("Handy: steht am Ende der Übersicht, nichts liegt darüber", [m.zeigt, m.ki.o >= m.kasten + 8, m.ol.o >= m.kasten + 8, await s.js(() => { const p = document.querySelector("#pano").getBoundingClientRect(), n = document.querySelector("#nav").getBoundingClientRect(); return p.bottom - n.top; }) >= 0, m.quer], [true, true, true, true, false]);
  p.eq("Handy: rollt mit der Seite (oben ist nichts davon zu sehen)", await s.js(() => { scrollTo(0, 0); return getComputedStyle(document.querySelector("#pano")).position; }), "absolute");
  await s.gehe("wetter"); await ruhig(s);
  p.eq("Handy: andere Seiten ohne Panorama", (await lage(s)).zeigt, false); await s.zu();
}
