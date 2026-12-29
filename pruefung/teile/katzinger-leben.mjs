// Prüft, wie Katzinger lebt (js/katzinger.js): Er malt sich beim Abgang weg, blinzelt unregelmäßig, schaut hin, rührt sich in Ruhe – und die
// kurzen Reaktionen auf einen Tipp: Aufgabe abgehakt, Futter eingetragen. Losfahren, Feierabend, erster Schnee: katzinger-dienst.mjs, übrige
// Varianten: katzinger.mjs. Alle Daten erfunden.
// KZ_BILDER=<Ordner>: legt dazu Bilder ab (zum Ansehen).
import { HERKUNFT } from "../browser.mjs";
import { datei, dienstAdresse } from "../welt.mjs";
import { heizung, raum, H, HP, sp } from "./steuern.mjs";
import { MIN, STD, kz, an, bereit, sichtbar, neu, wx, platz, verdeckt, licht } from "./katzinger.mjs";
import { aufgaben } from "./katzinger-stoerung.mjs";

const FUTTER = '#zuhause-pet .pk[data-art="futter"]';
const warten = ms => new Promise(r => setTimeout(r, ms));   // echte Zeit: Bewegungen laufen nicht nach der gestellten Uhr
const steht = () => warten(2000);   // Auftritt vorbei

export default async function (p) {
  const U = p.UHR;
  const bild = async (s, name) => { if (process.env.KZ_BILDER) await s.bild(`${process.env.KZ_BILDER}/${name}.png`); };
  const blick = async ({ quellen = [], speicher = {}, uhr = U, breite = 1180, hoehe = 820, warte = [], ...rest } = {}) => {
    const s = await p.seite({ uhr, breite, hoehe, quellen, speicher, ...rest });
    await bereit(s); await sichtbar(s, ...warte); return s;
  };
  // Lichtdienst, der auch schreibt: Futter/Klo eintragen und Aufgaben abhaken; aus: lehnt ab
  const schreibt = (uhr, o = {}) => {
    const l = licht(uhr, o), d = { futter: uhr - (o.futter ?? 2) * STD, klo: uhr - 2 * STD, haushalt: o.haushalt || [], aus: false }, HAUS = dienstAdresse("licht");
    const kopf = { "access-control-allow-origin": HERKUNFT, "access-control-allow-headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet", "cache-control": "no-store" };
    const q = [u => u.origin === HAUS && /^\/(kater|haushalt)$/.test(u.pathname), a => {
      if (a.methode === "OPTIONS") return { status: 204, kopf: { ...kopf, "access-control-allow-methods": "GET, POST, OPTIONS" }, text: "" };
      if (a.methode === "POST") { if (d.aus) return { status: 500, kopf, json: { error: "geht nicht" } };
        const b = JSON.parse(a.text); if (b.art) d[b.art] = uhr; else d.haushalt = d.haushalt.map(x => x.id === b.id ? { ...x, zuletzt: uhr } : x); }
      return { status: 200, kopf, json: { futter: d.futter, klo: d.klo, wlan: false, notizen: [], absender: ["K"], haushalt: d.haushalt } }; }];
    return { ...l, d, quellen: [l.quellen[0], q, l.quellen[1]] };
  };

  // ---------- Futter: wartet vor dem leeren Napf, frisst nach dem Tipp (ohne neuen Auftritt), malt sich danach weg
  for (const [b, h] of [[1180, 820], [1024, 768]]) {
    const l = schreibt(U, { futter: 25 }), s = await blick({ ...l, breite: b, hoehe: h });
    p.eq(`Futter fällig (${b}×${h}): wartet`, await an(s, "futter"), "futter [p-sitz s-hunger]"); await steht();
    await s.js(w => document.querySelector(w).click(), FUTTER);
    p.eq(`Futter eingetragen (${b}×${h}): frisst`, await an(s, "frisst"), "frisst [p-friss s-frisst]");
    p.eq(`frisst (${b}×${h}): ohne neuen Auftritt, auf dem Futter-Knopf`, [await s.js(() => document.querySelector('#kz [data-stelle="frisst"]').classList.contains("auf")), await platz(s, FUTTER)], [false, "ok"]);
    await s.warte(() => /rotate\(-21/.test(document.querySelector("#kz .leib")?.getAttribute("transform") || ""), { frist: 6000, was: "beugt sich" }).catch(() => {});
    // (die Herzen und Krümel, die der Knopf wirft, fliegen einfach durchs Bild)
    p.eq(`frisst vorgebeugt (${b}×${h}): verdeckt nichts`, (await verdeckt(s)).filter(x => /[\p{L}\d]/u.test(x)), []); await bild(s, `frisst-${b}`);
    await s.warte(() => document.querySelector("#kz .leckt")?.getAttribute("opacity") === "1", { frist: 9000, was: "leckt sich" }).then(() => p.wahr("leckt sich das Maul", true), () => p.wahr("leckt sich das Maul", false)); await bild(s, `leckt-${b}`);
    await s.warte(() => document.querySelector('#kz [data-stelle="frisst"].ab.malt'), { frist: 9000, was: "malt sich weg" }).then(() => p.wahr("malt sich danach weg", true), () => p.wahr("malt sich danach weg", false)); await warten(450); await bild(s, `malt-${b}`);
    await warten(2200);
    p.eq(`nach dem Fressen (${b}×${h}): keine Reste, wieder in Ruhe`, [await s.js(() => document.querySelectorAll("#kz .kzg.ab").length), /^ruhe/.test(await kz(s) || "")], [0, true]);
    await s.zu();
  }
  { // Dienst lehnt ab: keine Freude
    const l = schreibt(U, { futter: 25 }), s = await blick(l); l.d.aus = true; await an(s, "futter");
    await s.js(w => document.querySelector(w).click(), FUTTER); await s.ruhe(); await neu(s);
    p.eq("Futter nicht gespeichert: wartet weiter", await kz(s), "futter [p-sitz s-hunger]"); await s.zu();
  }

  // ---------- Aufgabe abgehakt: hebt die Pfote (hochkant steht die S4-Leiste dicht über „Heute“: dort sitzt er darin)
  for (const [b, h, art] of [[1180, 820], [820, 1180, "innen"], [1024, 768]]) {
    const l = schreibt(U, { haushalt: aufgaben(U, 1) }), s = await blick({ ...l, breite: b, hoehe: h });
    await s.warte(() => document.querySelector("#zeitleiste [data-hh-ok]"), { frist: 8000, was: "Aufgabe" });
    await s.js(() => document.querySelector("#zeitleiste [data-hh-ok]").click());
    p.eq(`Aufgabe abgehakt (${b}×${h}): Figur auf „Heute“, verdeckt nichts`, [await an(s, "erledigt"), await platz(s, "#heute", art), await verdeckt(s)], ["erledigt [p-sitz s-gut]", "ok", []]);
    await s.warte(() => document.querySelector("#kz .gib-f")?.getAttribute("opacity") === "1", { frist: 6000, was: "Pfote oben" }).then(() => p.wahr("Pfote oben", true), () => p.wahr("Pfote oben", false)); await bild(s, `erledigt-${b}`);
    await s.warte(() => !document.querySelector('#kz [data-stelle="erledigt"]:not(.ab)'), { frist: 9000, was: "geht wieder" }).then(() => p.wahr("geht wieder", true), () => p.wahr("geht wieder", false));
    await s.zu();
  }

  // ---------- Leben: blinzeln, schauen, Gesten – und Stille bei „weniger Bewegung“
  let s = await blick({}); await an(s, "ruhe-h"); await steht();
  await s.js(() => { window.__bl = []; const alt = Element.prototype.animate; Element.prototype.animate = function (k, o) { if (this.classList.contains("aug")) window.__bl.push(o.duration); return alt.call(this, k, o); }; });
  await s.zeit(3 * MIN); const bl = await s.js(() => window.__bl);
  p.wahr(`blinzelt unregelmäßig, kurz und langsam (${bl.length}-mal in 3 min)`, bl.length > 25 && bl.length < 140 && bl.includes(140) && bl.includes(950));
  p.eq("schaut hin: Pupillen gehen zur Seite", await s.js(() => { window.kzBald.schauen(); return /translate/.test(document.querySelector("#kz .aug circle[fill]").style.transform); }), true);
  p.eq("Geste im Sitzen: Ohr zuckt, danach wieder wie vorher", await s.js(async () => { const k = document.querySelector("#kz .koer"), a = k.getAttribute("d"); let n = 0; const m = new MutationObserver(x => { n += x.length; }); m.observe(k, { attributes: true });
    await window.kzBald.geste(); await new Promise(r => requestAnimationFrame(r)); return [n > 3, k.getAttribute("d") === a]; }), [true, true]); await s.zu();
  // im Raum eingerollt (Weihnachtsmütze: Dezember): gähnen und Pfote strecken nur, wenn dafür Platz ist – dann verdeckt es nichts
  for (const uhr of [U, Date.UTC(2026, 11, 16, 9, 30)]) {
    const h = heizung([raum("1", "Bad", { ist: 22.4 }), raum("2", "Büro", { ist: 20.1 }), raum("3", "Küche", { ist: 20.8 })], { jetzt: uhr });
    s = await blick({ uhr, quellen: [datei("heizung", { url: H }), h.quelle], speicher: { heizungPass: sp(HP) }, warte: ["#zuhause-r .zr"] });
    p.eq("Ruhe im wärmsten Raum", await an(s, "ruhe"), "ruhe [p-lieg s-ruhig]"); await steht();
    for (const [art, mitte] of [["gaehnt", 1000], ["pfote", 1000], ["ohr", 60]]) {
      const erg = s.js(a => { const k = document.querySelector("#kz .p-lieg"), vor = k.innerHTML; return window.kzBald.geste(a).then(w => [w, k.innerHTML === vor]); }, art);
      await warten(mitte); const text = await verdeckt(s); await bild(s, `${art}-${uhr === U ? "januar" : "dezember"}`);
      const [w, wieVorher] = await erg; p.eq(`Geste „${art}“: verdeckt nichts, danach wie vorher (${w})`, [text, wieVorher, [art, "ohr"].includes(w)], [[], true, true]);
    }
    await s.zu();
  }
  { // ohne Figur auf der Seite (andere Seite): kein Zeitgeber läuft weiter
    s = await blick({}); await an(s, "ruhe-h"); await s.gehe("#wetter"); await s.zeit(20e3);
    await s.js(() => { window.__bl = 0; const alt = Element.prototype.animate; Element.prototype.animate = function (...a) { if (this.classList.contains("aug")) window.__bl++; return alt.apply(this, a); }; }); await s.zeit(MIN);
    p.eq("andere Seite: blinzelt nicht", await s.js(() => window.__bl), 0); await s.zu(); }
  s = await blick({ vorher: () => { const alt = window.matchMedia; window.matchMedia = q => /reduced-motion/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : alt.call(window, q); } });
  await an(s, "ruhe-h"); await steht();
  p.eq("weniger Bewegung: geht ohne Wegmalen", await s.js(() => { wxRoh.c.weather_code = 95; window.kzBald(); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r([...document.querySelectorAll("#kz .ab")].map(x => x.className).join())))); }), "kzg ab"); await s.zu();
  // Anlass wechselt: malt sich weg, wer über eine Kante linst, duckt sich; danach ist nichts übrig
  s = await blick({}); await an(s, "ruhe-h"); await steht(); await wx(s, { weather_code: 95 });
  p.eq("Wechsel: die alte Figur malt sich weg", await s.js(() => [...document.querySelectorAll("#kz .ab")].map(x => [x.dataset.stelle, x.classList.contains("malt"), getComputedStyle(x.querySelector(".umr.koer")).animationName].join(" "))), ["ruhe-h true kz-radier"]);
  await steht(); await wx(s, { weather_code: 1 });
  p.eq("Gewitter vorbei: duckt sich weg", await s.js(() => { const x = document.querySelector('#kz [data-stelle="gewitter"].ab'); return x && getComputedStyle(x.querySelector(".hoch")).animationName; }), "kz-runter");
  await warten(2200); p.eq("Wechsel: nichts übrig", await s.js(() => document.querySelectorAll("#kz .ab").length), 0); await s.zu();
}
