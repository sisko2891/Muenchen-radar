// Prüft die Münchner Silhouette hinter der Übersicht (index.html #stadt, app/uebersicht.js stadtPassen): Größe nach dem freien Platz, nie hinter
// einem Kasten, Lichter nach dem Himmel, nur auf der Übersicht und nicht am Handy. Alle Daten erfunden.
import { datei } from "../welt.mjs";
import { heizung, raum, H, HP, sp } from "./steuern.mjs";

const um = (h, m = 0) => Date.UTC(2027, 0, 13, h - 1, m);   // 13.1.2027, Berliner Winterzeit
// die Größe folgt den Kästen erst mit dem nächsten Bild (ResizeObserver): ein paar Bilder abwarten
const ruhig = async s => { await s.ruhe(); await s.js(() => new Promise(r => { let n = 4; const f = () => n-- ? requestAnimationFrame(f) : r(); f(); })); };
const OHNE_WETTER = [[/open-meteo\.com/, "aus"]];
const lage = s => s.js(() => {
  const st = document.querySelector("#stadt"), cs = getComputedStyle(st), q = x => { const r = st.querySelector(x).getBoundingClientRect(); return { o: r.top, u: r.bottom, l: r.left, r: r.right, h: Math.round(r.height), b: r.width }; };
  const u = l => Math.max(...[...document.querySelectorAll(l)].map(e => e.getBoundingClientRect()).filter(r => r.height).map(r => r.bottom));
  const re = document.querySelector(".rechts").getBoundingClientRect();
  return { zeigt: cs.display !== "none" && st.getClientRects().length > 0, r: q(".st-r"), o: q(".st-o"), licht: getComputedStyle(st.querySelector(".st-r .li")).opacity, hoehe: innerHeight,
    kasten: u(".rechts>:not(.zuhause),.zuhause>*"), knopf: u("#nav a"), re: [re.left, re.right], quer: document.documentElement.scrollWidth > innerWidth };
});

export default async function (p) {
  const auf = async o => { const s = await p.seite({ breite: 1180, hoehe: 820, uhr: um(12), quellen: OHNE_WETTER, ...o }); await s.zeit(3000); await ruhig(s); return s; };
  const frei = m => [m.r.h > 90, m.r.o >= m.kasten + 10, m.r.u === m.hoehe, m.r.l >= m.re[0] - 2 && m.r.r <= m.re[1] + 1, m.o.h > 130, m.o.o >= m.knopf, m.quer];
  const GUT = [true, true, true, true, true, true, false];

  for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [1366, 1024]]) {
    const s = await auf({ breite: b, hoehe: h }), m = await lage(s);
    p.eq(`${b}×${h}: Kirchen rechts und Olympiaturm links auf freiem Platz, am unteren Rand`, [m.zeigt, frei(m)], [true, GUT]);
    p.eq(`${b}×${h}: liegt hinter allem und fängt keine Tipps ab`, await s.js(() => [getComputedStyle(document.querySelector("#stadt")).zIndex, !!document.elementFromPoint(innerWidth - 100, innerHeight - 60).closest("#stadt")]), ["-1", false]);
    await s.zu();
  }

  // rechts wird es voller: kleiner, dann weg – und wieder da, sobald Platz ist
  let s = await auf({});
  const voll = async px => { await s.js(px => { let e = document.querySelector("#probe-voll"); if (!e) { e = document.createElement("div"); e.id = "probe-voll"; document.querySelector("#status").append(e); } e.style.cssText = `flex:none;width:100%;height:${px}px`; }, px); await ruhig(s); };
  const platz = (await lage(s)).hoehe - (await lage(s)).kasten;
  await voll(platz - 150); let m = await lage(s);
  p.eq("wenig Platz: Kirchen kleiner, weiter unter dem Kasten", [m.r.h > 90 && m.r.h < 150, m.r.o >= m.kasten + 10], [true, true]);
  await voll(platz - 60); p.eq("kein Platz: Kirchen weg, Olympiaturm bleibt", await lage(s).then(m => [m.r.h, m.o.h > 130]), [0, true]);
  await voll(0); p.eq("wieder Platz: Kirchen zurück", frei(await lage(s)), GUT);

  // andere Seiten ohne Silhouette; zurück auf der Übersicht wieder da
  await s.js(() => { location.hash = "wetter"; }); await ruhig(s);
  p.eq("andere Seite: keine Silhouette", (await lage(s)).zeigt, false);
  await s.groesse(1024, 768); await s.js(() => { location.hash = "start"; }); await ruhig(s);
  p.eq("zurück auf der Übersicht, inzwischen anderes Fenster: passt wieder", frei(await lage(s)), GUT);
  await s.groesse(1180, 560); await ruhig(s);
  p.eq("niedriges Fenster: keine Silhouette", (await lage(s)).zeigt, false);
  await s.zu();

  // Lichter: am Tag aus, ab der Dämmerung an, bei grauem Himmel am Tag aus
  for (const [name, uhr, grau, soll] of [["Tag", um(12), false, "0"], ["Morgen", um(8, 10), false, "0.5"], ["Abend", um(16, 30), false, "0.9"], ["Nacht", um(19), false, "0.9"], ["trüber Tag", um(12), true, "0"], ["trübe Nacht", um(19), true, "0.9"]]) {
    s = await auf({ uhr, speicher: { himmel: { t: uhr - 6e4, grau } } });
    p.eq(`${name}: Lichter der Stadt`, (await lage(s)).licht, soll); await s.zu();
  }

  // mit Räumen rechts, auch wenn sie erst nach dem Laden kommen
  const hz = heizung(["Wohnzimmer", "Küche", "Bad", "Arbeitszimmer", "Gästezimmer"].map((n, i) => raum(i + 1, n)));
  s = await auf({ quellen: [...OHNE_WETTER, datei("heizung", { url: H }), hz.quelle], speicher: { heizungPass: sp(HP) } });
  await s.warte(() => document.querySelectorAll("#zuhause-r .zr").length === 5, { was: "Räume" }); await ruhig(s);
  p.eq("mit fünf Räumen: Kirchen unter den Räumen", frei(await lage(s)), GUT); await s.zu();

  s = await auf({ breite: 390, hoehe: 844 });
  p.eq("Handy: keine Silhouette", (await lage(s)).zeigt, false); await s.zu();
}
