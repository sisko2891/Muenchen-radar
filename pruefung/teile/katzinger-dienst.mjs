// Prüft Katzinger rund um den Dienst (js/katzinger.js; nur mit PIN, nie im Besuchsmodus): Losfahren mit Dienstmütze und Tasche, Feierabend auf
// dem Rücken – dazu den ersten Schnee: Auslöser, Zeitfenster, Platz in mehreren Wandgrößen, nichts verdeckt. Alle Daten erfunden.
// KZ_BILDER=<Ordner>: legt dazu Bilder ab (zum Ansehen).
import { speicher, dienste, angemeldet, FRUEH } from "./dienst.mjs";
import { MIN, STD, TAG, kz, an, bereit, sichtbar, platz, verdeckt, wetterMit, licht } from "./katzinger.mjs";
import { eigen } from "./katzinger-zeit.mjs";

const am = (j, m, t, h = 10, mi = 30) => Date.UTC(j, m - 1, t, h - 1, mi);   // Berliner Winterzeit
const steht = () => new Promise(r => setTimeout(r, 2000));   // echte Zeit: Auftritt vorbei (Bewegungen laufen nicht nach der gestellten Uhr)

export default async function (p) {
  const U = p.UHR;
  // Bild nur auf Wunsch – sonst auch nicht warten
  const bild = async (s, name, warten = 0) => { if (!process.env.KZ_BILDER) return; await steht(); await new Promise(r => setTimeout(r, warten)); await s.bild(`${process.env.KZ_BILDER}/${name}.png`); };
  const blick = async ({ quellen = [], speicher = {}, uhr = U, breite = 1180, hoehe = 820, warte = [], ...rest } = {}) => {
    const s = await p.seite({ uhr, breite, hoehe, quellen, speicher, ...rest });
    await bereit(s); await sichtbar(s, ...warte); return s;
  };

  // ---------- Dienst (nur mit PIN): Losfahren und Feierabend
  const mitDienst = async (uhr, o = {}) => {
    const d = speicher({ uhr, privat: dienste(uhr, o.plan || [[0, ...FRUEH], [1, ...FRUEH]], { regeln: {} }), eigen: eigen(uhr) }), l = o.licht || { quellen: [], speicher: {}, warte: [] };   // ohne Regeln: keine Nachtanzeige
    const s = await p.seite({ uhr, breite: o.breite, hoehe: o.hoehe, quellen: [...d.quellen, ...l.quellen], speicher: { ...(o.ohnePin ? {} : angemeldet()), ...l.speicher, ...(o.speicher || {}) } });
    if (!o.ohnePin && !o.speicher?.besuch) await s.warte(() => document.querySelector("#werwo")?.children.length, { frist: 15000, was: "Dienste" }).catch(() => {});
    await bereit(s); await sichtbar(s, ...l.warte); return s;
  };
  const T = am(2027, 1, 13, 4, 0);
  let s = await mitDienst(T);
  const los = await s.js(() => lageJetzt().kz.los); p.wahr("Lage nennt das Losfahren", los > T && los < T + 3 * STD); await s.zu();
  for (const [b, h] of [[1180, 820], [820, 1180], [1024, 768]]) {
    s = await mitDienst(los - 8 * MIN, { breite: b, hoehe: h });
    p.eq(`8 min vor dem Losfahren (${b}×${h}): Dienstmütze und Tasche, verdeckt nichts`, [await an(s, "los"), await platz(s, "#heute"), await verdeckt(s)], ["los [p-sitz s-los]", "ok", []]);
    p.eq(`Losfahren (${b}×${h}): die Tasche hüpft`, await s.js(() => getComputedStyle(document.querySelector("#kz .tasche")).animationName), "kz-hopf");
    await bild(s, `los-${b}`); await s.zu();
  }
  for (const [name, uhr, o, soll] of [["21 min vorher", los - 21 * MIN, {}, false], ["20 min vorher", los - 20 * MIN + 1000, {}, true], ["4 min danach", los + 4 * MIN, {}, true], ["6 min danach", los + 6 * MIN, {}, false],
    ["ohne PIN", los - 8 * MIN, { ohnePin: true }, false], ["im Besuchsmodus", los - 8 * MIN, { speicher: { besuch: true } }, false]]) {
    s = await mitDienst(uhr, o); p.eq(`Losfahren ${name}: ${soll ? "mahnt" : "keine Dienstmütze"}`, /^los /.test(await kz(s) || ""), soll); await s.zu();
  }
  // wird der Besuchsmodus eingeschaltet, ist er sofort weg (malt sich nicht erst weg)
  s = await mitDienst(los - 8 * MIN); await an(s, "los"); await steht();
  p.eq("Besuch an: Dienstmütze blendet sofort aus", await s.js(() => { besuch = true; return new Promise(r => { window.kzBald(); requestAnimationFrame(() => requestAnimationFrame(() => r(document.querySelector('#kz [data-stelle="los"]')?.className))); }); }), "kzg ab"); await s.zu();

  s = await mitDienst(am(2027, 1, 13, 14, 0)); const ende = am(2027, 1, 13, 14, 27);
  p.eq("im Dienst: noch kein Feierabend", [await s.js(() => lageJetzt().kz.feier), /^feierabend/.test(await kz(s) || "")], [null, false]); await s.zu();
  s = await mitDienst(ende + 2 * STD); const heim = await s.js(() => lageJetzt().kz.feier); p.wahr("Feierabend zählt ab der Heimkehr", heim > ende && heim < ende + 2 * STD); await s.zu();
  for (const [b, h] of [[1180, 820], [820, 1180], [1024, 768]]) for (const [wie, l] of [["", null], [", mit Zuhause", licht(heim + 30 * MIN)]]) {
    s = await mitDienst(heim + 30 * MIN, { breite: b, hoehe: h, licht: l });
    p.eq(`Feierabend (${b}×${h}${wie}): auf dem Rücken, verdeckt nichts`, [await an(s, "feierabend"), await verdeckt(s)], ["feierabend [p-ruecken s-feierabend]", []]);
    await bild(s, `feierabend-${b}${l ? "-zuhause" : ""}`); await s.zu();
  }
  for (const [name, uhr, o, soll] of [["kurz vor der Heimkehr", heim - 2 * MIN, {}, false], ["1:58 h danach", heim + 118 * MIN, {}, true], ["2:01 h danach", heim + 121 * MIN, {}, false], ["im Besuchsmodus", heim + 30 * MIN, { speicher: { besuch: true } }, false]]) {
    s = await mitDienst(uhr, o); p.eq(`Feierabend ${name}`, /^feierabend/.test(await kz(s) || ""), soll); await s.zu();
  }

  // ---------- Erster Schnee: am ersten Schneetag, nicht am nächsten, nach mehr als einer Woche wieder
  const TAGH = t => new Date(t).toISOString().slice(0, 10), schnee = (code = 73) => [wetterMit(U, { weather_code: code, precipitation: .4 })];
  for (const [b, h] of [[1180, 820], [820, 1180], [1024, 768]]) {
    s = await blick({ quellen: schnee(), breite: b, hoehe: h });
    p.eq(`erster Schnee (${b}×${h}): fängt eine Flocke, verdeckt nichts`, [await an(s, "schnee"), await verdeckt(s)], ["schnee [p-sitz s-schnee]", []]);
    if (b === 1180) p.eq("erster Schnee: auf dem Gerät gemerkt", await s.js(() => localStorage.getItem("kzSchnee")), JSON.stringify({ ab: TAGH(U), zuletzt: TAGH(U) }));
    await bild(s, `schnee-${b}`, 900); await s.zu();
  }
  for (const [name, code, merk, soll] of [["zweiter Schneetag", 73, { ab: TAGH(U - TAG), zuletzt: TAGH(U - TAG) }, false], ["selber Tag", 85, { ab: TAGH(U), zuletzt: TAGH(U) }, true], ["nach 8 Tagen Pause", 86, { ab: TAGH(U - 9 * TAG), zuletzt: TAGH(U - 8 * TAG) }, true],
    ["nach 7 Tagen Pause", 71, { ab: TAGH(U - 9 * TAG), zuletzt: TAGH(U - 7 * TAG) }, false], ["Regen statt Schnee", 63, null, false]]) {
    s = await blick({ quellen: schnee(code), speicher: merk ? { kzSchnee: merk } : {} }); p.eq("Schnee, " + name, /^schnee/.test(await kz(s) || ""), soll); await s.zu();
  }
}
