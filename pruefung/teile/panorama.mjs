// Prüft das Münchner Panorama hinter der Seite (index.html #pano, app/uebersicht.js panoPassen, app/grund.js turmUhren, js/skin.js panoLaden):
// Türme und Kirchen auf freiem Platz unter den Kästen und immer im Bild, Bilder je Himmel, echte Zeit an den Turmuhren, sanfter Wechsel des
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
// Höhe der Bauten im Bild (px bei Größe 1): rechts 232 von 300 (höchster Turm), links 274 (Olympiaturm). Der Olympiapark wächst vom Horizont aus
// (hor: 95 px über dem unteren Rand der Stadt, sonst passte er nicht zur Ferne dahinter). tief: So weit liegt die Stadt unter dem Fensterrand, himmel: der Himmel
const lage = s => s.js(() => {
  const p = document.querySelector("#pano"), q = (x, breite, hoch) => { const r = p.querySelector(x).getBoundingClientRect(), k = r.width / breite; return { k: +k.toFixed(3), o: r.bottom - hoch * k, u: r.bottom, hor: Math.round(r.bottom - 95 * k), l: r.left, r: r.right }; };
  const u = l => Math.max(...[...document.querySelectorAll(l)].map(e => e.getBoundingClientRect()).filter(r => r.height).map(r => r.bottom));
  const re = document.querySelector(".rechts").getBoundingClientRect();
  return { zeigt: getComputedStyle(p).display !== "none", ki: q(".ki", 450, 232), ol: q(".ol", 600, 274), hoehe: innerHeight, breite: innerWidth,
    tief: p.getBoundingClientRect().bottom - innerHeight, himmel: parseFloat(getComputedStyle(document.body, "::before").height) - innerHeight,
    kasten: u(".rechts>:not(.zuhause),.zuhause>*"), knopf: u("#nav a"), re: re.left, quer: document.documentElement.scrollWidth > innerWidth };
});
const himmel = s => s.js(() => document.documentElement.dataset.himmel);

export default async function (p) {
  const auf = async o => { const s = await p.seite({ breite: 1180, hoehe: 820, uhr: um(12), quellen: OHNE_WETTER, ...o }); await s.zeit(3000); await ruhig(s); return s; };
  // rechts: groß genug, unter dem letzten Kasten, am unteren und rechten Rand · links: groß genug, unter dem letzten Knopf, am Horizont verankert ·
  // Stadt und Himmel liegen gleich tief, höchstens 40 px · nichts ragt quer hinaus
  const frei = m => [m.ki.k >= .55, m.ki.o >= m.kasten + 10, m.ki.u === m.hoehe + m.tief && m.ki.r === m.breite, m.ol.k >= .55, m.ol.o >= m.knopf + 8, m.ol.hor === m.hoehe + m.tief - 95 && m.ol.l === 0,
    m.tief >= 0 && m.tief <= 40 && m.himmel === m.tief, !m.quer];
  const GUT = Array(8).fill(true);

  for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [1366, 1024]]) {
    const s = await auf({ breite: b, hoehe: h }), m = await lage(s);
    p.eq(`${b}×${h}: Kirchen rechts und Olympiaturm links auf freiem Platz, unten passend`, [m.zeigt, frei(m)], [true, GUT]);
    p.eq(`${b}×${h}: liegt hinter allem und fängt keine Tipps ab`, await s.js(() => [getComputedStyle(document.querySelector("#pano")).zIndex, !!document.elementFromPoint(innerWidth - 100, innerHeight - 60).closest("#pano")]), ["-1", false]);
    await s.zu();
  }

  // sehr breites Fenster: keine Kante links und rechts
  const weit = await auf({ breite: 2560, hoehe: 1300 });
  p.eq("2560×1300: Berge, Stadt und Dächer reichen von Rand zu Rand", await weit.js(() => ["al", "fe", "na"].map(k => { const r = document.querySelector("#pano ." + k).getBoundingClientRect(); return r.left <= 0 && r.right >= innerWidth; })), [true, true, true]); await weit.zu();

  // rechts wird es voller (Regen-Pille, Fenster-Hinweise …): Erst rückt die Stadt samt Himmel tiefer, dann werden die Kirchen kleiner – weg fallen sie nie
  let s = await auf({}), m, zusatz = 0;
  const voll = async px => { await s.js(px => { let e = document.querySelector("#probe-voll"); if (!e) { e = document.createElement("div"); e.id = "probe-voll"; document.querySelector("#status").append(e); } e.style.cssText = `flex:none;width:100%;height:${px}px`; }, px); await ruhig(s); };
  // die rechte Spalte so weit füllen, dass darunter genau so viele px frei bleiben
  const nochFrei = async px => { let m = await lage(s); for (let i = 0; i < 4 && Math.abs(m.hoehe - m.kasten - px) > .1; i++) { zusatz += m.hoehe - m.kasten - px; await voll(zusatz); m = await lage(s); } return m; };
  const leer = await lage(s); p.eq("viel Platz: die Stadt steht am unteren Rand", [leer.tief, frei(leer)], [0, GUT]);
  const turm = [];
  for (const [px, was, tief, k] of [[180, "Stadt etwas tiefer, Kirchen gleich groß", 12, .75], [117, "Stadt tiefer, Kirchen kleiner", 40, .599]]) {
    m = await nochFrei(px); turm.push(m.ol.k); p.eq(`${px} px frei: ${was}, alles unter dem Kasten`, [m.tief, m.ki.k, frei(m)], [tief, k, GUT]);
  }
  p.eq("Katzinger: der Himmel hinter ihm geht mit", await s.js(() => { const h = getComputedStyle(document.body, "::before").height, l = [...document.querySelectorAll(".s-start .kzf>i")]; return [l.length > 0, l.filter(e => e.style.height !== h).length]; }), [true, 0]);
  m = await nochFrei(60); turm.push(m.ol.k); p.eq("60 px frei: Kirchen klein, weiter unter dem Kasten", [m.tief, m.ki.k, m.ki.o >= m.kasten + 10], [40, .353, true]);
  m = await nochFrei(15); turm.push(m.ol.k); p.eq("kaum Platz: Kirchen noch da", [m.tief, m.ki.k], [40, .3]);
  p.eq("der Olympiaturm bleibt dabei gleich groß", turm, turm.map(() => leer.ol.k));
  await voll(0); m = await lage(s); p.eq("wieder Platz: alles wie vorher", [m.tief, m.ki.k >= .75, frei(m)], [0, true, GUT]);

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
  p.eq("Turmuhren: alle fünf zeigen 16:34", await zeiger(s), [[5, String(4 * 30 + 17)], [5, String(34 * 6)]]);
  await s.zeit(60 * SEK);
  p.eq("Turmuhren: eine Minute später 16:35", await zeiger(s), [[5, "137.5"], [5, "210"]]);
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

  // iPad als Web-App: Die Seite endet um die Höhe der Statusleiste zu früh, den Streifen darunter füllt iOS mit der Farbe der Seite – die Stadt läuft in
  // ihn aus (Bildschirm 820×1180, immer hochkant gemeldet)
  const ALS_APP = `() => { Object.defineProperty(navigator, "standalone", { value: true }); Object.defineProperty(screen, "width", { value: 820 }); Object.defineProperty(screen, "height", { value: 1180 }); }`;
  const auslauf = s => s.js(() => { const a = getComputedStyle(document.querySelector("#pano"), "::after"), f = getComputedStyle(document.documentElement).backgroundColor;
    return a.content !== "none" && [parseFloat(a.height) >= 60, a.backgroundImage.startsWith("linear-gradient(rgba(9, 15, 30, 0), ") && a.backgroundImage.endsWith(`, ${f})`), document.querySelector("#pano").getBoundingClientRect().bottom - parseFloat(a.bottom) === innerHeight]; });
  for (const [b, h, soll, was] of [[1180, 796, true, "quer"], [820, 1156, true, "hochkant"], [1180, 820, false, "ohne Lücke"], [1180, 700, false, "kleineres Fenster"]]) {
    s = await auf({ breite: b, hoehe: h, vorher: ALS_APP }); m = await lage(s);
    p.eq(`Web-App ${was} (${b}×${h}): Stadt läuft unten ${soll ? "" : "nicht "}in die Farbe der Seite aus`, [await auslauf(s), m.tief, frei(m)], [soll && [true, true, true], 0, GUT]);
    if (was === "quer") {
      zusatz = 0; m = await nochFrei(117); p.eq("Web-App, rechts wenig Platz: Stadt tiefer, der Auslauf endet weiter am Rand der Seite", [m.tief, await auslauf(s)], [40, [true, true, true]]);
      await s.groesse(1180, 820); await ruhig(s); p.eq("Web-App, Streifen fällt weg: kein Auslauf mehr", await auslauf(s), false);
      p.eq("Nachtanzeige: der Streifen ist schwarz wie sie, auf der Silvester-Bühne nicht", await s.js(() => { const r = document.documentElement, f = () => getComputedStyle(r).backgroundColor, l = []; for (const k of ["nacht", "fest"]) { r.classList.add(k); l.push(f()); } r.classList.remove("nacht", "fest"); return [...l, f()]; }),
        ["rgb(0, 0, 0)", "rgb(9, 15, 30)", "rgb(9, 15, 30)"]);
    }
    await s.zu();
  }
  s = await auf({ hoehe: 796 }); p.eq("im Browser (keine Web-App): kein Auslauf", await auslauf(s), false); await s.zu();

  // mit Räumen rechts, auch wenn sie erst nach dem Laden kommen
  const hz = heizung(["Wohnzimmer", "Küche", "Bad", "Arbeitszimmer", "Gästezimmer"].map((n, i) => raum(i + 1, n)));
  s = await auf({ quellen: [...OHNE_WETTER, datei("heizung", { url: H }), hz.quelle], speicher: { heizungPass: sp(HP) } });
  await s.warte(() => document.querySelectorAll("#zuhause-r .zr").length === 5, { was: "Räume" }); await ruhig(s);
  p.eq("mit fünf Räumen: Kirchen unter den Räumen", frei(await lage(s)), GUT); await s.zu();
  // … an der Wand mit Statusleiste, Fenster-Pausen und einem Hinweis rechts (Regenwetter): Früher fielen die Kirchen hier weg
  const pause = { pause: { bis: um(12, 40), seit: um(12) } }, hp = heizung(["Wohnzimmer", "Küche", "Bad", "Arbeitszimmer", "Gästezimmer"].map((n, i) => raum(i + 1, n, i > 1 ? pause : {}))); hp.t = um(12);
  s = await auf({ hoehe: 796, quellen: [...OHNE_WETTER, datei("heizung", { url: H }), hp.quelle], speicher: { heizungPass: sp(HP) } });
  await s.warte(() => document.querySelectorAll("#zuhause-r .zr-st.fe").length === 3, { was: "Räume mit Fenster-Pause" }); await s.js(() => document.documentElement.style.setProperty("--oben", "40px"));
  zusatz = 0; m = await nochFrei(125); p.eq("Regenwetter mit Fenster-Hinweisen: Kirchen und Olympiaturm bleiben im Bild", [frei(m), m.tief], [GUT, 40]); await s.zu();

  // Handy: Abschluss der Übersicht unter dem letzten Kasten, über der Leiste; andere Seiten ohne
  s = await auf({ breite: 390, hoehe: 844 });
  await s.js(() => scrollTo(0, document.documentElement.scrollHeight)); await ruhig(s); m = await lage(s);
  p.eq("Handy: steht am Ende der Übersicht, nichts liegt darüber", [m.zeigt, m.ki.o >= m.kasten + 8, m.ol.o >= m.kasten + 8, await s.js(() => { const p = document.querySelector("#pano").getBoundingClientRect(), n = document.querySelector("#nav").getBoundingClientRect(); return p.bottom - n.top; }) >= 0, m.quer], [true, true, true, true, false]);
  p.eq("Handy: rollt mit der Seite (oben ist nichts davon zu sehen)", await s.js(() => { scrollTo(0, 0); return getComputedStyle(document.querySelector("#pano")).position; }), "absolute");
  await s.gehe("wetter"); await ruhig(s);
  p.eq("Handy: andere Seiten ohne Panorama", (await lage(s)).zeigt, false); await s.zu();
}
