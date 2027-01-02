// Prüft Szenen von Katzinger, die die anderen Teile nicht erreichen: die zwei Katzen am gemeinsamen freien Tag (Nacht, Frühstück,
// Regen, Schnee, Sonne, Kino, Feier, Konzert; über 30 min altes Wetter zählt nicht), Katzinger am offenen Fenster, unterwegs mit
// dem Saugroboter und strampelnd im Feierabend. Alle Daten erfunden.
// KZ_BILDER=<Ordner>: legt dazu Bilder ab (zum Ansehen).
import { berlinTag, tagPlus, datei, dienstAdresse } from "../welt.mjs";
import { HERKUNFT } from "../browser.mjs";
import { speicher, dienste, termine, angemeldet, FRUEH } from "./dienst.mjs";
import { paarFig, kz, an, bereit, neu, sichtbar, verdeckt, wetterMit, licht, LP, MIN, STD } from "./katzinger.mjs";
import { eigen } from "./katzinger-zeit.mjs";
import { heizung, raum, H, HP, sp } from "./steuern.mjs";

const am = (j, m, t, h = 10, mi = 30) => Date.UTC(j, m - 1, t, h - 1, mi);   // Berliner Winterzeit
const TAG = (h, mi = 0) => am(2027, 1, 13, h, mi);

export default async function (p) {
  const bild = async (s, name) => { if (process.env.KZ_BILDER) { await new Promise(r => setTimeout(r, 1800)); await s.bild(`${process.env.KZ_BILDER}/${name}.png`); } };

  // ---------- die zwei Katzen: beide haben heute frei (sie: „frei“ gewählt), ohne Regeln – also keine Nachtanzeige
  const beideFrei = async (uhr, kal, quellen = []) => {
    const h = berlinTag(uhr), wt = (new Date(h + "T12:00:00Z").getUTCDay() + 6) % 7, mo = tagPlus(h, -wt);
    const d = speicher({ uhr, privat: dienste(uhr, [[0, "O"], [1, ...FRUEH]], { regeln: {} }), kalender: kal ? termine(uhr, kal) : null, eigen: eigen(uhr, { [mo]: { [wt + 1]: "F" } }) });
    const s = await p.seite({ uhr, quellen: [...d.quellen, ...quellen], speicher: angemeldet({ kal: !!kal }) });
    await s.warte(() => document.querySelector("#kz .kzg:not(.ab) .kzw + .kzw") && document.querySelector("#werwo")?.children.length, { frist: 15000, was: "Katzenpaar" }).catch(() => {});
    if (kal) await s.warte(t => document.querySelector("#heute").textContent.includes(t), { frist: 15000, was: "Termin" }, kal[0][1]).catch(() => {});
    await bereit(s); await sichtbar(s);
    return s;
  };
  const szene = async s => (await paarFig(s) || "–").replace(/^frei-(in-|kopf-)?/, "");
  const SONNE = { weather_code: 0, temperature_2m: 23, is_day: 1, precipitation: 0 }, REGEN = { weather_code: 61, precipitation: 0.6 };
  const froh = "p-sitz s-froh, p-sitz s-froh, kz";
  for (const [name, uhr, kal, wetter, soll] of [
    ["23 Uhr: schlafen aneinander", TAG(23), null, SONNE, "nacht [p-sitz s-schlaeft, p-sitz s-schlaeft, kz]"],
    ["5 Uhr: schlafen aneinander", TAG(5), null, REGEN, "nacht [p-sitz s-schlaeft, p-sitz s-schlaeft, kz]"],
    ["9:30 Uhr: Frühstück mit zwei Tassen", TAG(9, 30), null, SONNE, `fruehstueck [${froh}, kz, kz]`],
    ["9:30 Uhr mit Regen: Schirm geht vor", TAG(9, 30), null, REGEN, `regen [${froh}]`],
    ["14 Uhr, trocken und kalt: mit Herz", TAG(14), null, {}, `herz [${froh}]`],
    ["14 Uhr, Regen: unter einem Schirm", TAG(14), null, REGEN, `regen [${froh}]`],
    ["14 Uhr, Schneefall: unter einem Schirm", TAG(14), null, { weather_code: 73, precipitation: 0 }, `regen [${froh}]`],
    ["14 Uhr, klar und 23°: in der Sonne", TAG(14), null, SONNE, "sonne [p-sitz s-sonne, p-sitz s-sonne, kz, kz]"],
    ["14 Uhr, klar und 19°: mit Herz", TAG(14), null, { ...SONNE, temperature_2m: 19 }, `herz [${froh}]`],
    ["17:30 Uhr, Kino um 20 Uhr: mit Popcorn", TAG(17, 30), [[0, "Kino Probefilm", "20:00", "22:00"]], REGEN, `kino [${froh}, kz]`],
    ["16:30 Uhr, Kino erst in 3,5 h: noch nicht", TAG(16, 30), [[0, "Kino Probefilm", "20:00", "22:00"]], {}, `herz [${froh}]`],
    ["14 Uhr, Geburtstagsfeier um 16 Uhr", TAG(14), [[0, "Geburtstag Testperson", "16:00", "20:00"]], {}, "feier [p-sitz s-feiert, p-sitz s-feiert]"],
    ["18 Uhr, Konzert um 20 Uhr", TAG(18), [[0, "Konzert Probeband", "20:00", "22:30"]], {}, "musik [p-sitz s-musik, p-sitz s-musik]"],
  ]) {
    const s = await beideFrei(uhr, kal, [wetterMit(uhr, wetter)]);
    p.eq(`beide frei, ${name}`, [await szene(s), await verdeckt(s)], [soll, []]);
    await bild(s, "paar-" + name.replace(/[^\wäöüß]+/gi, "-"));
    if (wetter === REGEN && soll.startsWith("regen") && uhr === TAG(14)) {   // das Wetter bleibt aus: nach 30 min gilt der Regen nicht mehr
      await s.js(() => { wxOk = Date.now() - 29 * 60e3; }); await neu(s);
      p.eq("Wetter 29 min alt: gilt noch", await szene(s), soll);
      await s.js(() => { wxOk = Date.now() - 31 * 60e3; }); await neu(s);
      p.eq("Wetter 31 min alt: kein Schirm mehr (wie bei Katzinger)", await szene(s), `herz [${froh}]`);
    }
    await s.zu();
  }

  const blick = async ({ uhr = p.UHR, breite = 1180, hoehe = 820, quellen = [], speicher: sp0 = {}, warte = [], ...rest }) => {
    const s = await p.seite({ uhr, breite, hoehe, quellen, speicher: sp0, ...rest });
    await bereit(s); await sichtbar(s, ...warte); return s;
  };
  // ---------- Fenster offen (Heizungsdienst): linst über den Hinweis – unter der Uhr ist dafür kein Platz –, über die nächste Kante darunter
  // oder über „Heute“, abends (mit PIN steht „Heute“ oben) von unten hinein; am Handy steht nur der Hinweis
  const offenesBad = (U, namen = ["Bad", "Küche"]) => { const d = heizung(namen.map((n, i) => raum(i + 1, n, i ? { ist: 20.8 } : { ist: 18.4, fenster: true, fensterOffen: true, fensterSeit: U - 40 * MIN }))); d.t = U; return d; };
  const hinweis = s => s.js(() => { const e = document.querySelector("#pill-fenster"), t = e.querySelector(".pt"); return [e.textContent.trim(), t.scrollWidth <= t.clientWidth]; });
  const wo = s => s.js(() => { const g = document.querySelector('#kz .kzg:not(.ab)[data-stelle="fenster"]'); if (!g) return null; const a = g.getBoundingClientRect(), nah = (e, k) => { const r = e.getBoundingClientRect(); return r.width > 0 && a.left >= r.left && a.left <= r.right && Math.abs(a.top - r[k]) <= 2.5; };
    if (nah(document.querySelector("#pill-fenster"), "top")) return "Hinweis"; if (nah(document.querySelector("#heute"), "top")) return "Heute"; if (nah(document.querySelector("#heute"), "bottom")) return "Heute, von unten";
    return [...document.querySelectorAll(".s-start>.rechts *")].some(e => nah(e, "top")) ? "rechte Spalte" : "frei"; });
  for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [1366, 1024], [1920, 1080], [390, 844]]) {
    const U = p.UHR, d = offenesBad(U), handy = b < 700, s = await blick({ breite: b, hoehe: h, quellen: [datei("heizung", { url: H }), d.quelle], speicher: { heizungPass: sp(HP) }, warte: ["#pill-fenster"] }); d.s = s;
    p.eq(`Fenster offen (${b}×${h}): Hinweis ganz zu lesen${handy ? "" : ", Katzinger linst über eine Kante, verdeckt nichts"}`, [await hinweis(s), handy ? await kz(s) : await an(s, "fenster"), handy || !!await wo(s), await verdeckt(s)],
      [["Fenster offen: Bad · seit 40 min", true], handy ? null : "fenster [p-guck s-friert]", true, []]);
    await bild(s, `fenster-${b}`);
    if (b === 1180) {
      await s.tippe("#pill-fenster");
      p.eq("Antippen: Seite „Steuern“", await s.js(() => document.documentElement.dataset.seite), "steuern");
    }
    await s.zu();
  }
  {
    const U = TAG(19, 30), d = offenesBad(U), l = licht(U), pr = speicher({ uhr: U, privat: dienste(U, [[0, ...FRUEH], [1, ...FRUEH]], { regeln: {} }), eigen: eigen(U) });
    const s = await blick({ uhr: U, quellen: [datei("heizung", { url: H }), d.quelle, ...pr.quellen, ...l.quellen], speicher: { ...angemeldet(), ...l.speicher, heizungPass: sp(HP) }, warte: ["#pill-fenster", "#werwo", ...l.warte] }); d.s = s;
    p.eq("Fenster offen, abends mit PIN und vollem Zuhause: Katzinger findet seinen Platz, verdeckt nichts", [(await hinweis(s))[1], await an(s, "fenster"), !!await wo(s), await verdeckt(s)], [true, "fenster [p-guck s-friert]", true, []]);
    await bild(s, "fenster-abends");
    await s.zu();
  }

  // ---------- Robby saugt (Saugroboter-Dienst): Katzinger fährt unter der Karte mit; ohne Platz dort unten in der Mitte
  const SAUGER = dienstAdresse("sauger"), KOPF = { "access-control-allow-origin": HERKUNFT, "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet, X-Castle-Plan", "cache-control": "no-store" };
  const saugt = uhr => [datei("sauger", { url: SAUGER }), [u => u.origin === SAUGER, a => a.methode === "OPTIONS" ? { status: 204, kopf: KOPF, text: "" }
    : { status: 200, kopf: KOPF, json: { eingerichtet: true, stand: uhr, erreichbar: true, online: true, verloren: false, gesperrtBis: null, zustand: { code: 5, text: "saugt", art: "aktiv", modus: "saugen", leistung: "normal" }, akku: 81,
      laedt: false, fehler: null, hinweise: [], lauf: { seit: uhr - 12 * MIN, raeume: ["Wohnzimmer"], auto: false, dauer: 720, flaeche: 9 }, letzte: { ende: uhr - 26 * STD, dauer: 2400, flaeche: 48 }, raeume: [{ id: 16, name: "Wohnzimmer" }], wartung: [],
      automatik: { an: false, ab: "09:00", raeume: [], nurNachTag: true, geplant: null, ruht: null, laeuft: false }, planT: null, planNaechstes: null, konto: "a…@e….com" } }]];
  for (const [b, h] of [[1180, 820], [1024, 768]]) {
    const s = await blick({ breite: b, hoehe: h, quellen: saugt(p.UHR), speicher: { lichtPass: JSON.stringify(LP) }, warte: ["#zuhause-s .sa-k.lauf"] });
    await s.warte(() => document.querySelector('#kz .kzg:not(.ab)[data-stelle^="robby"]'), { frist: 12000, was: "Katzinger fährt mit" }).catch(() => {});
    const weg = await s.js(() => { const g = document.querySelector('#kz .kzg:not(.ab)[data-stelle^="robby"]'), f = g?.classList.contains("fahrt") ? g : g?.querySelector(".fahrt"); return f ? [parseFloat(f.style.getPropertyValue("--weg")), parseFloat(f.style.getPropertyValue("--dauer")), getComputedStyle(f).animationName !== "none"] : null; });
    p.eq(`Robby saugt (${b}×${h}): Katzinger fährt mit, verdeckt nichts`, [/^robby(-m)? \[p-robby/.test(await kz(s) || ""), !!weg && weg[0] > 20 && weg[1] >= 6 && weg[2], await verdeckt(s)], [true, true, []]);
    await bild(s, `robby-${b}`);
    await s.zu();
  }

  // ---------- Feierabend: Geste auf dem Rücken – Bauch und Zehen strampeln, danach liegt er wieder wie vorher
  {
    const uhr = TAG(15, 40), d = speicher({ uhr, privat: dienste(uhr, [[0, ...FRUEH], [1, ...FRUEH]], { regeln: {} }), eigen: eigen(uhr) });
    const s = await blick({ uhr, quellen: d.quellen, speicher: angemeldet(), warte: ["#werwo"] });
    p.eq("nach dem Frühdienst zu Hause: Feierabend auf dem Rücken", await an(s, "feierabend"), "feierabend [p-ruecken s-feierabend]");
    await new Promise(r => setTimeout(r, 2000));                         // Auftritt vorbei
    p.eq("Geste im Feierabend: Zehen und Bauch bewegen sich, danach wie vorher", await s.js(async () => {
      const g = document.querySelector('#kz [data-stelle="feierabend"]'), z = g.querySelector(".zehen"), b = g.querySelector(".bauch"), vor = [z.getAttribute("d"), b.getAttribute("d")]; let n = 0;
      const m = new MutationObserver(x => { n += x.length; }); m.observe(z, { attributes: true }); m.observe(b, { attributes: true });
      await window.kzBald.geste(); await new Promise(r => requestAnimationFrame(r)); m.disconnect();
      return [n > 10, z.getAttribute("d") === vor[0] && b.getAttribute("d") === vor[1]]; }), [true, true]);
    await bild(s, "feierabend");
    await s.zu();
  }
}
