// Prüft Katzinger abends mit PIN, wenn heute nichts mehr ansteht: Der Fokus bleibt leer, „Heute“ steht ganz oben – über ihm ist kein
// Platz, unter Uhr und Wetter auch nicht. Jede Variante, die sonst über „Heute“ säße, muss trotzdem erscheinen: unten rechts in
// „Heute“ (ganz darin, ohne Ausschnitte des Himmels im Körper) bzw. – wer über eine Kante linst – von unten über dessen Rand. Robby-
// Fehler steht frei unter der Robby-Karte; viele Aufgaben füllen „Heute“ (rechts die Haken) – dann frei unter Futter/Klo; mit dem
// Unwetter- bzw. Saugroboterband steht „Heute“ gleich darunter. Wand 1180×820 und Tablet quer 1024×768, alle Daten erfunden. Varianten bei Tag:
// katzinger.mjs, Datum und Schwellen: katzinger-zeit.mjs, Störung, Robby-Fehler und Aufgaben: katzinger-stoerung.mjs.
import { speicher, dienste, angemeldet, FRUEH } from "./dienst.mjs";
import { an, bereit, neu, platz, verdeckt, drin, sichtbar, radarDa, wetterMit, radarAb, pollenHoch, licht, notiz, MIN } from "./katzinger.mjs";
import { eigen } from "./katzinger-zeit.mjs";
import { warnung, sauger, aufgaben, unterKasten } from "./katzinger-stoerung.mjs";

const am = (j, m, t, h = 10, mi = 30) => Date.UTC(j, m - 1, t, h - 1, mi);   // Berliner Winterzeit

export default async function (p) {
  const A = am(2027, 1, 13, 20, 0);   // Mittwoch, 20 Uhr: beide hatten Frühdienst bzw. Büro, nichts steht mehr an
  // Übersicht mit PIN um „uhr“, dazu weitere Quellen (mehr: quellen, speicher, warte; welt: Warnungen – sie kommen nach 5 s)
  const abend = async (uhr, mehr = {}) => {
    const d = speicher({ uhr, privat: dienste(uhr, [[0, ...FRUEH], [1, ...FRUEH]], { regeln: {} }), eigen: eigen(uhr) });   // ohne Regeln: keine Nachtanzeige
    const s = await p.seite({ uhr, quellen: [...d.quellen, ...(mehr.quellen || [])], speicher: { ...angemeldet(), svAus: "2027", ...(mehr.speicher || {}) }, welt: mehr.welt });   // svAus: Silvester ohne Feuerwerk (feuerwerk.mjs)
    if (mehr.welt) await s.zeit(6000);
    await s.warte(() => document.querySelector("#werwo")?.children.length, { frist: 15000, was: "Übersicht mit Diensten" }).catch(() => {});
    await bereit(s); await sichtbar(s, ...(mehr.warte || []));
    return s;
  };
  // „Heute“ ganz oben (bzw. gleich unter dem Unwetter- oder Saugroboterband): über ihm ist kein Platz
  const oben = s => s.js(() => { const o = Math.max(0, ...[...document.querySelectorAll("#warnung,#sa-band")].filter(e => !e.hidden).map(e => e.getBoundingClientRect().bottom));
    return document.querySelector("#heute").getBoundingClientRect().top < o + 40; });
  const q = (...quellen) => ({ quellen });
  const mitL = (...t) => ({ quellen: t.flatMap(x => x.quellen || []), speicher: Object.assign({}, ...t.map(x => x.speicher || {})), warte: t.flatMap(x => x.warte || []) });

  const KLO = '#zuhause-pet .pk[data-art="klo"]';
  for (const [name, uhr, mehr, soll, art, wo = "#heute"] of [
    ["Silvester, 20 Uhr", am(2026, 12, 31, 20, 0), {}, "silvester [p-sitz s-silvester]", "innen"],
    ["Nikolaus, 20 Uhr", am(2027, 12, 6, 20, 0), {}, "nikolaus [p-stiefel s-froh]", "innen"],
    ["Notiz vor 1 h gelesen", A, licht(A, { notizen: [notiz(A, 1)] }), "notiz [p-zeig s-notiz]", "unten"],
    ["Gewitter (Code 95)", A, q(wetterMit(A, { weather_code: 95 })), "gewitter [p-versteck s-gewitter]", "unten"],
    ["Sturm (Böen 70 km/h)", A, q(wetterMit(A, { wind_gusts_10m: 70 })), "sturm [p-sturm s-sturm]", "innen"],
    ["Frost (−6 °C)", A, q(wetterMit(A, { temperature_2m: -6 })), "frost [p-sitz s-frost]", "innen"],
    ["Hitze (31 °C)", A, q(wetterMit(A, { temperature_2m: 31 })), "hitze [p-platt s-hitze]", "innen"],
    ["Pollen (Erle mittel bis hoch)", A, q(pollenHoch(A)), "pollen [p-sitz s-pollen]", "innen"],
    ["Regen in 20 min", A, q(radarAb(A + 20 * MIN)), "regen [p-sitz s-regenbald]", "innen"],
    ["Störung: Unwetter (rot)", A, { welt: { warnungen: [warnung(A)] }, warte: ["#warnung"] }, "stoerung [p-sitz s-stoerung]", "innen"],
    ["Robby-Fehler", A, mitL(licht(A), sauger(A)), "robbyfehler [p-sitz s-ratlos]", "unter", "#zuhause-s .sa-k"],
    ["3 Aufgaben fällig", A, licht(A, { haushalt: aufgaben(A, 3) }), "aufgaben [p-sitz s-wedel]", "unter", KLO],
  ]) {
    const s = await abend(uhr, mehr), stelle = soll.split(" ")[0];
    if (stelle === "regen") await radarDa(s);
    for (const [b, h] of [[1180, 820], [1024, 768]]) {
      if (b !== 1180) { await s.groesse(b, h); await neu(s); }
      const fig = await an(s, stelle); await sichtbar(s);
      p.eq(`abends mit PIN, ${name} (${b}×${h}): „Heute“ oben, Figur ${art === "innen" ? "unten in „Heute“" : art === "unten" ? "von unten in „Heute“" : "frei unter " + wo}, verdeckt nichts`,
        [await oben(s), fig, art === "unter" ? await unterKasten(s, wo, ".s-start>.rechts") : await platz(s, wo, art), await verdeckt(s)], [true, soll, "ok", []]);
      // wer unten in „Heute“ sitzt: ganz darin (auch der Schwanz) und ohne dunkles Loch im Körper
      if (art === "innen") p.eq(`abends mit PIN, ${name} (${b}×${h}): ganz in „Heute“, Körper ohne Ausschnitte`, await drin(s, "#heute"), "ok");
    }
    await s.zu();
  }
}
