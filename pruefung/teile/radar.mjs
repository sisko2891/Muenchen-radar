// Regenradar (js/radar.js): Karte auf „Wetter“ mit Satz für Aubing, Animation, Knopf und Zeitleiste; genauere Zeit für „Regen
// beginnt“ auf der Übersicht; Abrufe und Takt, Ausfall, veraltete und unbrauchbare Antworten, Geräte ohne DecompressionStream.
// Alle Daten erfunden (Regen als Funktion von Zeit und Ort, siehe welt.mjs radar).
import { radar } from "../welt.mjs";

const SEK = 1e3, MIN = 60e3;
const RADAR = /^https:\/\/api\.brightsky\.dev\/radar\?/;
const tab = r => `#nav a[data-p="${r}"]`;
// Reiter antippen und warten, bis die Seite gewechselt hat (der Router läuft beim nächsten „hashchange“)
const auf = async (s, r) => { await s.tippe(tab(r)); await s.warte(r => document.documentElement.dataset.seite === r, { was: "Seite „" + r + "“ offen" }, r); await s.ruhe(); };
const liste = (s, wahl) => s.js(w => [...document.querySelectorAll(w)].map(e => e.innerText.replace(/\s+/g, " ").trim()), wahl);
// Regen überall (mm/h) von … bis (Zeitpunkte), sonst trocken
const ueberall = (mm, von = -Infinity, bis = Infinity) => t => t >= von && t < bis ? mm : 0;
// was der Kasten zeigt
const kasten = s => s.js(() => {
  const t = w => { const e = document.querySelector(w); return e && e.getBoundingClientRect().height > 0 ? e.innerText.replace(/\s+/g, " ").trim() : null; };
  return { satz: t("#rd-satz"), zeit: t("#rd-zeit"), leer: t("#rd-leer"), knopf: document.querySelector("#rd-knopf")?.getAttribute("aria-label") };
});
const zeitBild = s => s.js(() => document.querySelector("#rd-zeit").innerText.replace(/\s+/g, " ").trim());
const regenHeute = async s => (await liste(s, "#zeitleiste .e")).filter(x => /Regen|Schnee/.test(x));
// Seite „Wetter“ öffnen; ruhig: Gerät wünscht weniger Bewegung (keine Animation von allein)
async function wetterSeite(p, regen, { ruhig = true, ...o } = {}) {
  const s = await p.seite({ laden: false, ...o, welt: { regen, ...(o.welt || {}) } });
  if (ruhig) await s.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await s.lade("wetter");
  await s.warte(() => { const l = document.querySelector("#rd-leer"); return document.querySelector("#radar").hidden || !l || l.hidden || !/^Lade/.test(l.textContent); }, { was: "Radar geladen" });
  return s;
}
// Bildpunkt der Karte an der Stelle (Anteil der Breite/Höhe): [r, g, b, a]
const punkt = (s, fx, fy) => s.js((x, y) => { const c = document.querySelector("#rd-karte"); return [...c.getContext("2d").getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data]; }, fx, fy);

export default async function (p) {
  await satzUndKarte(p);
  await animation(p);
  await abrufe(p);
  await ausfall(p);
  await uebersicht(p);
}

// ---------- Satz für Aubing und Karte
async function satzUndKarte(p) {
  const u = p.UHR;   // 10:30 Uhr; jüngste Messung 10:25, Vorhersage bis 12:25
  const faelle = [
    ["Regen kommt (ab 11:00, erst mäßig, dann stark)", t => t >= u + 30 * MIN ? (t < u + 60 * MIN ? 2 : 6) : 0, "Regen ab ca. 11:00, stark"],
    ["Regen kommt nur kurz und leicht", ueberall(0.5, u + 50 * MIN, u + 70 * MIN), "Regen ab ca. 11:20, leicht"],
    ["regnet gerade, hört auf", ueberall(0.5, -Infinity, u + 40 * MIN), "Regnet in Aubing, leicht – trocken ab ca. 11:10"],
    ["regnet die ganze Zeit", ueberall(12), "Regnet in Aubing, sehr stark – noch mindestens bis 12:25"],
    ["trocken", () => 0, "Kein Regen in den nächsten 2 Stunden"],
    ["Regen nur weit im Westen", (t, o) => o < -6 ? 3 : 0, "Kein Regen in den nächsten 2 Stunden"],
    ["ein einzelner Punkt (1 km²) über Aubing zählt nicht – es gilt das Mittel der 3 × 3 km", (t, o, n) => Math.abs(o + 0.367) < 0.5 && Math.abs(n + 0.422) < 0.5 ? 0.6 : 0, "Kein Regen in den nächsten 2 Stunden"],
    ["Schauer kurz vor jetzt (Messung) zählt nicht mehr", ueberall(3, -Infinity, u - 2 * MIN), "Kein Regen in den nächsten 2 Stunden"],
  ];
  for (const [name, regen, soll] of faelle) {
    const s = await wetterSeite(p, regen);
    p.eq(`Satz: ${name}`, (await kasten(s)).satz, soll);
    await s.zu();
  }

  const s = await wetterSeite(p, (t, o) => o < -6 ? 3 : 0);
  const k = await kasten(s);
  p.eq("Karte: Kopf, Zeit des Bildes (jüngste Messung), Knopf, Zeitleiste, Legende, Stand", [await s.text("#radar h3"), k.zeit, k.knopf, await liste(s, "#rd-ticks span"), (await s.text(".rd-lg")).replace(/\s+/g, " "), await s.text("#rd-stand"), k.leer],
    ["Regenradar nächste 2 Stunden", "10:25 gemessen", "Abspielen", ["jetzt", "10:55", "11:25", "11:55", "12:25"], "leicht mäßig stark sehr stark", "Radar DWD · Stand 10:25", null]);
  p.eq("Karte: Beschreibung für Vorleser", await s.js(() => document.querySelector("#rd-karte").getAttribute("aria-label")), "Regenradar: Kein Regen in den nächsten 2 Stunden");
  p.eq("Karte: so breit wie gezeichnet (scharf)", await s.js(() => { const c = document.querySelector("#rd-karte"); return c.width === Math.round(c.clientWidth * devicePixelRatio) && c.width === c.height && c.width > 200; }), true);
  const west = await punkt(s, 0.1, 0.5), mitte = await punkt(s, 30.867 / 61, 30.078 / 61), ost = await punkt(s, 0.92, 0.3);
  p.eq("Karte: Regen im Westen mäßig (blau), Aubing als weißer Punkt, im Osten nichts", [west[2] > 200 && west[0] < 120 && west[3] > 150, mitte.slice(0, 3).every(v => v > 230), ost[3] === 0], [true, true, true]);
  p.eq("Wand: Radar rechts neben „Stündlich“ und „7 Tage“, alles ohne Blättern", await s.js(() => {
    const r = document.querySelector("#radar").getBoundingClientRect(), st = document.querySelector("#wx-std").getBoundingClientRect(), w = document.querySelector("#wx-week").getBoundingClientRect(), sw = document.querySelector(".s-wetter");
    return [r.left > st.right, Math.abs(r.top - st.top) < 2, w.top > st.bottom, sw.scrollHeight <= sw.clientHeight];
  }), [true, true, true, true]);
  await s.groesse(390, 844);
  p.eq("Handy: untereinander – Stündlich, Radar, 7 Tage", await s.js(() => {
    const [a, b, c] = ["#wx-std", "#radar", "#wx-week"].map(w => document.querySelector(w).getBoundingClientRect());
    return [a.bottom < b.top, b.bottom < c.top, Math.round(b.width) === Math.round(a.width)];
  }), [true, true, true]);
  await s.zu();
}

// ---------- Animation, Knopf, Zeitleiste
async function animation(p) {
  const u = p.UHR;
  let s = await wetterSeite(p, ueberall(2, u + 30 * MIN), { ruhig: false });
  p.eq("Animation: läuft von allein ab der jüngsten Messung", [(await kasten(s)).knopf, await zeitBild(s)], ["Anhalten", "10:25 gemessen"]);
  await s.zeit(400);
  p.eq("Animation: nach 0,4 s das nächste Bild (Vorhersage)", [await zeitBild(s), await s.js(() => document.querySelector("#rd-bahn").getAttribute("aria-valuenow"))], ["10:30 Vorhersage", "1"]);
  await s.zeit(23 * 400);
  p.eq("Animation: letztes Bild nach 24 Schritten", [await zeitBild(s), await s.js(() => [document.querySelector("#rd-bahn").getAttribute("aria-valuetext"), document.querySelector("#rd-bahn").style.getPropertyValue("--p")])], ["12:25 Vorhersage", ["12:25 Uhr, Vorhersage", "100%"]]);
  await s.zeit(1000);
  p.eq("Animation: auf dem letzten Bild kurze Pause", await zeitBild(s), "12:25 Vorhersage");
  await s.zeit(600);
  p.eq("Animation: dann wieder von vorn", await zeitBild(s), "10:25 gemessen");
  await s.tippe("#rd-knopf");
  await s.zeit(2 * SEK);
  p.eq("Knopf: hält an", [(await kasten(s)).knopf, await zeitBild(s)], ["Abspielen", "10:25 gemessen"]);
  await s.tippe("#rd-knopf");
  await s.zeit(400);
  p.eq("Knopf: läuft weiter", [(await kasten(s)).knopf, await zeitBild(s)], ["Anhalten", "10:30 Vorhersage"]);
  await s.tippe("#rd-bahn");
  p.eq("Zeitleiste: antippen wählt das Bild (Mitte: 11:25) und hält an", [await zeitBild(s), (await kasten(s)).knopf], ["11:25 Vorhersage", "Abspielen"]);
  await s.zeit(2 * SEK);
  p.eq("Zeitleiste: danach bleibt das Bild stehen", await zeitBild(s), "11:25 Vorhersage");
  await s.js(() => document.querySelector("#rd-bahn").focus());
  const tasten = [];
  for (const k of ["ArrowRight", "ArrowLeft", "ArrowLeft", "End", "ArrowRight", "Home"]) { await s.taste(k); tasten.push(await zeitBild(s)); }
  p.eq("Zeitleiste: Pfeiltasten, Ende, Pos1", tasten, ["11:30 Vorhersage", "11:25 Vorhersage", "11:20 Vorhersage", "12:25 Vorhersage", "12:25 Vorhersage", "10:25 gemessen"]);
  // ziehen: von links nach rechts über die Leiste
  const bahn = await s.js(() => { const r = document.querySelector("#rd-bahn").getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; });
  const zug = [], beruehre = async (type, x) => { await s.cdp("Input.dispatchTouchEvent", { type, touchPoints: x == null ? [] : [{ x, y: bahn.y }] }); await s.js(() => new Promise(r => requestAnimationFrame(() => r(1)))); };
  await beruehre("touchStart", bahn.x + 2); zug.push(await zeitBild(s));
  await beruehre("touchMove", bahn.x + bahn.w * 0.25); zug.push(await zeitBild(s));
  await beruehre("touchMove", bahn.x + bahn.w + 10); zug.push(await zeitBild(s));
  await beruehre("touchEnd");
  p.eq("Zeitleiste: ziehen (auch über das Ende hinaus)", zug, ["10:25 gemessen", "10:55 Vorhersage", "12:25 Vorhersage"]);
  // Seite verlassen (Animation läuft): sie ruht; zurück: wieder ab der Messung, läuft
  await s.tippe("#rd-knopf");
  p.eq("Knopf: läuft wieder", (await kasten(s)).knopf, "Anhalten");
  await auf(s, "start");
  const z0 = await s.js(() => __uhr.zahl()), b0 = await zeitBild(s);
  await s.zeit(5 * SEK);
  p.eq("Seite verlassen: Animation ruht, ihr Zeitgeber ist weg", [await zeitBild(s), await s.js(() => __uhr.zahl()) < z0], [b0, true]);
  await auf(s, "wetter");
  p.eq("Zurück auf „Wetter“: wieder ab der Messung, läuft", [await zeitBild(s), (await kasten(s)).knopf], ["10:25 gemessen", "Anhalten"]);
  await s.zeit(400);
  p.eq("Zurück auf „Wetter“: nächstes Bild nach 0,4 s", await zeitBild(s), "10:30 Vorhersage");
  await s.zu();

  s = await wetterSeite(p, ueberall(2, u + 30 * MIN));
  await s.zeit(3 * SEK);
  p.eq("Weniger Bewegung gewünscht: keine Animation von allein", [(await kasten(s)).knopf, await zeitBild(s)], ["Abspielen", "10:25 gemessen"]);
  await s.tippe("#rd-knopf");
  await s.zeit(400);
  p.eq("Weniger Bewegung gewünscht: auf Knopfdruck läuft sie", [(await kasten(s)).knopf, await zeitBild(s)], ["Anhalten", "10:30 Vorhersage"]);
  await s.zu();
}

// ---------- Abrufe und Takt
async function abrufe(p) {
  const u = p.UHR;
  let s = await wetterSeite(p, () => 0);
  const q = a => Object.fromEntries(new URL(a.url).searchParams);
  p.eq("Abruf auf „Wetter“: Karte 30 km um die gerundete Lage, ab 15 min vor jetzt bis 2 h danach",
    s.an(RADAR).map(q), [{ lat: "48.15", lon: "11.41", distance: "30000", format: "compressed", date: "2027-01-13T09:15:00Z", last_date: "2027-01-13T11:30:00Z" }]);
  // auf „Wetter“ bleiben (antippen hält die Seite offen): alle 5 min neu, kein eigener Abruf für die Übersicht
  for (let i = 0; i < 4; i++) { await s.zeit(MIN); await s.tippe("#rd-satz"); }
  p.eq("Auf „Wetter“: nach 4 min noch kein neuer Abruf", s.an(RADAR).length, 1);
  await s.zeit(MIN);
  p.eq("Auf „Wetter“: nach 5 min die Karte neu (ab 09:20 UTC)", s.an(RADAR).map(a => [q(a).distance, q(a).date]), [["30000", "2027-01-13T09:15:00Z"], ["30000", "2027-01-13T09:20:00Z"]]);
  await s.zu();

  s = await p.seite();
  await s.zeit(5 * SEK);
  p.eq("Übersicht: vor dem 6. Sekunde kein Radar", s.an(RADAR).length, 0);
  await s.zeit(2 * SEK);
  p.eq("Übersicht: dann nur Aubing (3 km)", s.an(RADAR).map(a => new URL(a.url).searchParams.get("distance")), ["3000"]);
  await s.zeit(9 * MIN);
  p.eq("Übersicht: 9 min später noch kein neuer Abruf", s.an(RADAR).length, 1);
  await s.zeit(MIN);
  p.eq("Übersicht: alle 10 min", s.an(RADAR).length, 2);
  await auf(s, "wetter");
  p.eq("„Wetter“ geöffnet: sofort die Karte (30 km)", s.an(RADAR).map(a => new URL(a.url).searchParams.get("distance")), ["3000", "3000", "30000"]);
  await s.zu();
}

// ---------- Ausfall, veraltete und unbrauchbare Antworten, älteres Gerät
async function ausfall(p) {
  const u = p.UHR;
  let s = await p.seite({ laden: false });
  s.quellen.unshift([RADAR, "aus"]);
  await s.lade("wetter");
  await s.warte(() => !/^Lade/.test(document.querySelector("#rd-leer").textContent), { was: "Radar gescheitert" });
  p.eq("Ausfall: Hinweis statt Karte", [(await kasten(s)).leer, await s.sichtbar("#rd-karte")], ["Radar gerade nicht abrufbar, neuer Versuch läuft.", false]);
  await s.zeit(MIN); await s.tippe("#rd-leer");
  p.eq("Ausfall: nach 1 min noch kein neuer Versuch", s.an(RADAR).length, 1);
  s.quellen.shift();
  await s.zeit(MIN);
  p.eq("Ausfall: nach 2 min neuer Versuch, dann die Karte", [s.an(RADAR).length, (await kasten(s)).satz, (await kasten(s)).leer], [2, "Kein Regen in den nächsten 2 Stunden", null]);
  await s.zu();

  // jüngste Messung 45 min alt (die Quelle hängt): Hinweis, Übersicht nimmt wieder die Stundenwerte
  const alt = a => { const u2 = new URL(a.url); for (const k of ["date", "last_date"]) u2.searchParams.set(k, new Date(Date.parse(u2.searchParams.get(k)) - 40 * MIN).toISOString().slice(0, 19) + "Z"); return radar({ url: u2 }, ueberall(2)); };
  s = await p.seite({ laden: false });
  s.quellen.unshift([RADAR, alt]);
  await s.lade("wetter");
  await s.warte(() => !/^Lade/.test(document.querySelector("#rd-leer").textContent), { was: "Radar alt" });
  p.eq("Veraltet: Hinweis mit Stand", (await kasten(s)).leer, "Radar seit 09:45 Uhr ohne neue Messung, neuer Versuch läuft.");
  await auf(s, "start");
  await s.zeit(10 * SEK);
  p.eq("Veraltet: „Regen beginnt“ wieder aus den Stundenwerten", await regenHeute(s), ["15:00 ☂ Regen beginnt 60 %"]);
  await s.zu();

  const gut = radar({ url: new URL("https://api.brightsky.dev/radar?distance=30000&date=2027-01-13T09:15:00Z&last_date=2027-01-13T11:30:00Z") });
  const kaputt = {
    "kein Bilderfeld": { ...gut, radar: "x" },
    "ohne Bilder": { ...gut, radar: [] },
    "Rahmen fehlt": { ...gut, bbox: null },
    "Lage außerhalb": { ...gut, latlon_position: { x: 99, y: 3 } },
    "Bild kein Base64": { ...gut, radar: gut.radar.map(b => ({ ...b, precipitation_5: "%%%" })) },
    "Bild nicht gepackt": { ...gut, radar: gut.radar.map(b => ({ ...b, precipitation_5: "AAAAAAAA" })) },
    "Bild falsche Größe": { ...gut, bbox: [900, 600, 950, 650] },
    "Zeit unlesbar": { ...gut, radar: gut.radar.map(b => ({ ...b, timestamp: "gestern" })) },
    "Text statt JSON": { status: 200, text: "<html>Wartung</html>" },
    "Fehler 500": { status: 500, json: { error: "x" } },
  };
  for (const [name, antwort] of Object.entries(kaputt)) {
    s = await p.seite({ laden: false });
    s.quellen.unshift([RADAR, antwort]);
    await s.lade("wetter");
    await s.warte(() => !/^Lade/.test(document.querySelector("#rd-leer").textContent), { was: "Radar " + name });
    p.eq(`Unbrauchbare Antwort (${name}): Hinweis, keine Karte`, [(await kasten(s)).leer, await s.sichtbar("#rd-karte")], ["Radar gerade nicht abrufbar, neuer Versuch läuft.", false]);
    await s.zu();
  }

  // älteres Gerät (ohne DecompressionStream): kein Kasten, kein Abruf, Übersicht wie ohne Radar
  s = await p.seite({ vorher: () => { delete window.DecompressionStream; }, welt: { regen: ueberall(2, u + 30 * MIN) } });
  await s.zeit(10 * SEK);
  p.eq("Ohne DecompressionStream: Übersicht aus den Stundenwerten", await regenHeute(s), ["15:00 ☂ Regen beginnt 60 %"]);
  await auf(s, "wetter");
  await s.zeit(10 * SEK);
  p.eq("Ohne DecompressionStream: kein Radar-Kasten, kein Abruf", [await s.sichtbar("#radar"), s.an(RADAR).length, await s.sichtbar("#wx-std"), await s.sichtbar("#wx-week")], [false, 0, true, true]);
  p.eq("Ohne DecompressionStream: „Stündlich“ und „7 Tage“ in voller Breite untereinander", await s.js(() => {
    const a = document.querySelector("#wx-std").getBoundingClientRect(), b = document.querySelector("#wx-week").getBoundingClientRect(), w = document.querySelector("#wx .wk4").getBoundingClientRect();
    return [Math.round(a.width) === Math.round(w.width), Math.round(b.width) === Math.round(w.width), a.bottom < b.top];
  }), [true, true, true]);
  await s.zu();
}

// ---------- Übersicht: „Regen beginnt“ in „Heute“
async function uebersicht(p) {
  const u = p.UHR;
  // Abruf 6 s nach dem Start; entpackt wird in echter Zeit – erst danach die Uhr weiterstellen, damit die Übersicht es zeigt
  const geladen = async s => { await s.zeit(7 * SEK); await s.warte(() => !!radarRegen(), { was: "Radar entpackt" }); await s.zeit(10 * SEK); };
  const heute = async (regen, o = {}) => { const s = await p.seite({ ...o, welt: { regen, ...(o.welt || {}) } }); await geladen(s); const r = await regenHeute(s); const pille = await s.sichtbar("#pill-rain"); await s.zu(); return [r, pille]; };
  p.eq("Übersicht: Regen laut Radar ab 11:00 – genauere Zeit mit Stärke statt der Stundenwerte", await heute(ueberall(2, u + 30 * MIN)), [["11:00 ☂ Regen beginnt mäßig · Radar"], false]);
  p.eq("Übersicht: Regen laut Radar erst in 1 h 50 min – trotzdem früher als die Stundenwerte", await heute(ueberall(0.5, u + 110 * MIN)), [["12:20 ☂ Regen beginnt leicht · Radar"], false]);
  p.eq("Übersicht: regnet laut Radar gerade – kein Beginn", await heute(ueberall(0.5)), [[], false]);
  p.eq("Übersicht: Radar trocken – Beginn aus den Stundenwerten wie bisher", await heute(() => 0), [["15:00 ☂ Regen beginnt 60 %"], false]);
  // Schnee: um 15:30 mit Frost (Stundenwerte: Schnee ab 16 Uhr, die laufende Stunde gilt dort schon als nass)
  const u2 = u + 5 * 3600e3, sw = await heute(ueberall(0.5, u2 + 35 * MIN), { uhr: u2, welt: { frost: true } });
  p.eq("Übersicht: Schnee laut Stundenwerten – „Schnee beginnt“ zur Zeit des Radars", sw, [["16:05 ☂ Schnee beginnt leicht · Radar"], false]);
  const s = await wetterSeite(p, ueberall(0.5, u2 + 35 * MIN), { uhr: u2, welt: { frost: true } });
  p.eq("„Wetter“: Schnee laut Stundenwerten", (await kasten(s)).satz, "Schnee ab ca. 16:05, leicht");
  await s.zu();
  // die Zeit rückt weiter: 20 min später ist der Beginn genauer (neuer Abruf nach 10 min)
  const s2 = await p.seite({ welt: { regen: ueberall(2, u + 47 * MIN) } });
  await geladen(s2);
  p.eq("Übersicht: Beginn 11:20 (5-min-Schritte, Regen ab 11:17)", await regenHeute(s2), ["11:20 ☂ Regen beginnt mäßig · Radar"]);
  await s2.zeit(50 * MIN);
  p.eq("Übersicht: regnet inzwischen – kein Beginn mehr", await regenHeute(s2), []);
  await s2.zu();
}
