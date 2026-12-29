// Prüft Katzinger nach Wetter und Kalender: Schwellen (Gewitter, Sturm, Hitze, Frost, Pollen), altes Wetter, Regen in Kürze, Nikolaus,
// Silvester (auf „Heute“, in der Nachtanzeige, die zwei Katzen am gemeinsamen freien Tag) und Vollmond über der Nachtuhr – mit
// gestellter Uhr, alle Daten erfunden. Varianten, Plätze und Reihenfolge: katzinger.mjs; abends mit PIN („Heute“ ganz oben):
// katzinger-abend.mjs.
import { berlinTag, tagPlus, wetter } from "../welt.mjs";
import { speicher, dienste, termine, angemeldet, REGELN, FRUEH } from "./dienst.mjs";
import { kz, paarFig, an, bereit, neu, wx, platz, verdeckt, schmuck, sichtbar, bewegt, wetterMit, radarAb, pollenHoch, licht, MIN } from "./katzinger.mjs";

const am = (j, m, t, h = 10, mi = 30) => Date.UTC(j, m - 1, t, h - 1, mi);   // Berliner Winterzeit
const RUHE = "ruhe-h [p-sitz s-ruhig]";
const OHNE_FW = { svAus: "2027" };   // Silvester 2026 ohne Feuerwerk (hat eigene Prüfungen: feuerwerk.mjs) – sonst stünde nach 2 min die Bühne da
export const eigen = (U, wochen = {}) => ({ v: 1, wochen, geaendert: U - 5000, namen: { du: "Alex", sie: "Kim" } });
// Platz auf „Heute“: auf der Oberkante oder (kein Platz darüber) unten darin
const inHeute = async s => { const k = await platz(s, "#heute"); return k === "ok" ? k : await platz(s, "#heute", "innen"); };
const GROESSEN = [[820, 1180], [1024, 768]];

export default async function (p) {
  const U = p.UHR;   // Mittwoch, 13.1.2027, 10:30 Uhr

  // ---------- Schwellen: Werte des Wetters von jetzt knapp unter und auf der Grenze
  {
    const s = await p.seite({ quellen: [pollenHoch(U, 2)] });   // Erle „mittel“: noch keine Pollen-Figur
    await bereit(s);
    p.eq("Grundwelt: ruhig auf „Heute“", await an(s, "ruhe-h"), RUHE);
    for (const [name, aend, soll] of [
      ["Wettercode 94: kein Gewitter", { weather_code: 94 }, RUHE], ["Wettercode 95: Gewitter", { weather_code: 95 }, "gewitter [p-versteck s-gewitter]"],
      ["Wettercode 99: Gewitter", { weather_code: 99 }, "gewitter [p-versteck s-gewitter]"],
      ["Böen 59 km/h: kein Sturm", { weather_code: 2, wind_gusts_10m: 59 }, RUHE], ["Böen 60 km/h: Sturm", { wind_gusts_10m: 60 }, "sturm [p-sturm s-sturm]"],
      ["29,9 °C: keine Hitze", { wind_gusts_10m: 16, temperature_2m: 29.9 }, RUHE], ["30 °C: Hitze", { temperature_2m: 30 }, "hitze [p-platt s-hitze]"],
      ["−4,9 °C: kein Frost", { temperature_2m: -4.9 }, RUHE], ["−5 °C: Frost", { temperature_2m: -5 }, "frost [p-sitz s-frost]"],
    ]) { await wx(s, aend); p.eq("Schwelle " + name, await kz(s), soll); }
    await wx(s, { temperature_2m: 4 });
    p.eq("Schwelle Pollen „mittel“ (2): keine Pollen-Figur", await kz(s), RUHE);
    await s.js(() => { pollen.tage[berlinDay()].Erle = 2.5; });
    await neu(s);
    p.eq("Schwelle Pollen „mittel bis hoch“ (2,5): niest", await kz(s), "pollen [p-sitz s-pollen]");
    await s.zu();
  }

  // ---------- altes Wetter (über 30 min, neben der Uhr steht dann „Stand …“): keine Wetter-Variante, auch keine Pollen
  {
    let n = 0;
    const s = await p.seite({ quellen: [[/^https:\/\/api\.open-meteo\.com\//, () => { if (n++) return "aus"; const w = wetter(U); w.current.weather_code = 95; return w; }], pollenHoch(U)] });
    await bereit(s);
    p.eq("frisches Wetter: Gewitter", await an(s, "gewitter"), "gewitter [p-versteck s-gewitter]");
    await s.zeit(29 * MIN); await neu(s);
    p.eq("29 min alt: noch Gewitter, kein „Stand“", [await kz(s), /Stand/.test(await s.text("#wx-jetzt"))], ["gewitter [p-versteck s-gewitter]", false]);
    await s.zeit(2 * MIN); await neu(s);
    p.eq("31 min alt: „Stand …“, weder Gewitter noch Pollen", [await an(s, "ruhe-h"), /Stand/.test(await s.text("#wx-jetzt"))], [RUHE, true]);
    await s.zu();
  }

  // ---------- Regen in Kürze: Beginn in höchstens 30 min, es regnet noch nicht
  {
    let s = await p.seite({ quellen: [radarAb(U + 20 * MIN)] });
    await bereit(s);
    p.eq("Radar: Regen in 20 min – streckt die Pfote aus", await an(s, "regen"), "regen [p-sitz s-regenbald]");
    p.eq("Regen in Kürze: auf „Heute“ (dort steht „Regen beginnt“), verdeckt nichts", [await platz(s, "#heute"), await verdeckt(s), /10:50 ☂ Regen beginnt/.test((await s.text("#heute")).replace(/\s+/g, " "))], ["ok", [], true]);
    await s.groesse(1024, 768); await neu(s);
    p.eq("Regen in Kürze (1024×768)", [await an(s, "regen"), await platz(s, "#heute"), await verdeckt(s)], ["regen [p-sitz s-regenbald]", "ok", []]);
    await s.zu();
    // Regen erst in 45 min: noch nicht
    s = await p.seite({ quellen: [radarAb(U + 45 * MIN)] });
    await bereit(s);
    await s.warte(() => lageJetzt().zeitleiste.some(x => x.regen && /Radar/.test(x.s)), { frist: 12000, was: "Regenbeginn vom Radar" }).catch(() => {}); await neu(s);
    p.eq("Radar: Regen in 45 min – noch ruhig", [/11:15 ☂ Regen beginnt/.test((await s.text("#heute")).replace(/\s+/g, " ")), await kz(s)], [true, RUHE]);
    await s.zu();
    // es regnet schon (Radar über Aubing)
    s = await p.seite({ quellen: [radarAb(U - 60 * MIN)] });
    await bereit(s);
    await s.warte(() => radarRegen(Date.now())?.jetzt, { frist: 12000, was: "Radar: Regen jetzt" }).catch(() => {}); await neu(s);
    p.eq("Radar: es regnet schon – keine Regen-in-Kürze-Figur", await kz(s), RUHE);
    await s.zu();
    // kurz vor Mitternacht: „Regen ab 00:00“ steht als Hinweis rechts (nicht mehr in „Heute“) – er steht daneben
    const UN = am(2027, 1, 13, 23, 40);
    s = await p.seite({ uhr: UN, quellen: [wetterMit(UN, {}, { regenAb: 1, regenBis: 3, warm: true }), [/^https:\/\/api\.brightsky\.dev\/radar\?/, "aus"]] });
    await bereit(s);
    p.eq("Hinweis „Regen ab 00:00“: Figur daneben, verdeckt nichts", [await an(s, "regen"), await s.text("#pill-rain"), await platz(s, "#pill-rain", "neben"), await verdeckt(s)],
      ["regen [p-sitz s-regenbald]", "Regen ab 00:00 · 60 %", "ok", []]);
    await s.groesse(820, 1180); await neu(s);
    p.eq("Hinweis „Regen ab 00:00“ (820×1180)", [await an(s, "regen"), await platz(s, "#pill-rain", "neben"), await verdeckt(s)], ["regen [p-sitz s-regenbald]", "ok", []]);
    await wx(s, { precipitation: 0.3 });
    p.eq("es regnet schon (Menge jetzt): keine Regen-in-Kürze-Figur", /^regen/.test(await kz(s) || ""), false);
    await s.zu();
  }

  // ---------- Nikolaus (6.12.): im Stiefel auf „Heute“, mit der Mütze des Tages; am 7.12. wieder wie sonst
  {
    const s = await p.seite({ uhr: am(2026, 12, 6, 23, 58) });
    await bereit(s);
    p.eq("6.12., 23:58: im Nikolausstiefel mit Mütze", [await an(s, "nikolaus"), await schmuck(s)], ["nikolaus [p-stiefel s-froh]", ["deko-muetze"]]);
    p.eq("Nikolaus: auf „Heute“, verdeckt nichts", [await platz(s, "#heute"), await verdeckt(s)], ["ok", []]);
    await s.zeit(3 * MIN);
    p.eq("7.12., 00:01: wieder ruhig (mit Mütze)", [await an(s, "ruhe-h"), await schmuck(s)], [RUHE, ["deko-muetze"]]);
    await s.zu();
    // weitere Wandgrößen (6.12., 10:30)
    const t = await p.seite({ uhr: am(2026, 12, 6) });
    await bereit(t);
    for (const [b, h] of GROESSEN) {
      await t.groesse(b, h); await neu(t);
      p.eq(`Nikolaus (${b}×${h}): im Stiefel auf bzw. in „Heute“, verdeckt nichts`, [await an(t, "nikolaus"), await inHeute(t), await verdeckt(t)], ["nikolaus [p-stiefel s-froh]", "ok", []]);
    }
    await t.zu();
  }

  // ---------- Silvester auf „Heute“: 31.12. ab 18 Uhr bis 1.1. 1 Uhr mit Hütchen und Wunderkerze
  {
    let s = await p.seite({ uhr: am(2026, 12, 31, 17, 59), speicher: OHNE_FW });
    await bereit(s);
    p.eq("31.12., 17:59: ruhig mit Hütchen", [await an(s, "ruhe-h"), await schmuck(s)], [RUHE, ["deko-huetchen"]]);
    await s.zeit(MIN);
    p.eq("31.12., 18:00: Wunderkerze und Hütchen", [await an(s, "silvester"), await schmuck(s)], ["silvester [p-sitz s-silvester]", ["deko-huetchen"]]);
    p.eq("Silvester: auf „Heute“, verdeckt nichts", [await platz(s, "#heute"), await verdeckt(s)], ["ok", []]);
    p.eq("Silvester: die Wunderkerze funkelt", await bewegt(s, ".funken"), ["kz-puls"]);
    for (const [b, h] of GROESSEN) {
      await s.groesse(b, h); await neu(s);
      p.eq(`Silvester (${b}×${h}): auf bzw. in „Heute“, verdeckt nichts`, [await an(s, "silvester"), await inHeute(s), await verdeckt(s)], ["silvester [p-sitz s-silvester]", "ok", []]);
    }
    await s.zu();
    s = await p.seite({ uhr: am(2027, 1, 1, 0, 59), speicher: OHNE_FW });
    await bereit(s);
    p.eq("1.1., 00:59: noch Silvester", await an(s, "silvester"), "silvester [p-sitz s-silvester]");
    await s.zeit(MIN);
    p.eq("1.1., 01:00: wieder ruhig (Hütchen für Neujahr)", [await an(s, "ruhe-h"), await schmuck(s)], [RUHE, ["deko-huetchen"]]);
    await s.zu();
  }

  // ---------- Nachtanzeige: Vollmond (±1 Tag, berechnet) über ihm · Silvesternacht bis 1 Uhr wach mit Wunderkerze · beides 2028
  {
    const nacht = async uhr => {
      const s = await p.seite({ uhr, speicher: { regeln: REGELN, svAus: String(new Date(uhr + 864e5).getUTCFullYear()) } });   // gespeicherte Regeln: Nachtanzeige (auch ohne PIN); Silvester ohne Feuerwerk, sonst stünde statt ihrer die Bühne da
      await s.warte(() => document.querySelector("#night .kzg"), { frist: 15000, was: "Katze an der Nachtuhr" }).catch(() => {});
      return s;
    };
    for (const [name, uhr, soll] of [["22.12.2026: kein Vollmond", am(2026, 12, 22, 23, 30), "nacht-schlaeft [p-lieg s-ruhig]"],
      ["23.12.2026: Vollmond (Tag davor)", am(2026, 12, 23, 23, 30), "nacht-vollmond [p-lieg s-ruhig, kz]"],
      ["24.12.2026: Vollmond", am(2026, 12, 24, 23, 30), "nacht-vollmond [p-lieg s-ruhig, kz]"],
      ["25.12.2026: Vollmond (Tag danach)", am(2026, 12, 25, 23, 30), "nacht-vollmond [p-lieg s-ruhig, kz]"],
      ["27.12.2026: kein Vollmond", am(2026, 12, 27, 23, 30), "nacht-schlaeft [p-lieg s-ruhig]"]]) {
      const s = await nacht(uhr);
      p.eq("Nacht " + name, [await kz(s), await platz(s, "#nt-clock", "uhr")], [soll, "ok"]);
      if (/24\.12/.test(name)) {
        // matt: der Mond ist nie heller als die Ziffern der Nachtuhr
        const [mond, uhrF] = await s.js(() => [getComputedStyle(document.querySelector("#night .kzg circle[r='36']")).fill, getComputedStyle(document.querySelector("#nt-clock")).color]);
        const hell = c => (c.match(/\d+/g) || []).slice(0, 3).reduce((a, b) => a + +b, 0);
        p.wahr(`Vollmond nicht heller als die Uhr (${mond} / ${uhrF})`, hell(mond) > 0 && hell(mond) <= hell(uhrF));
      }
      await s.zu();
    }
    let s = await nacht(am(2026, 12, 31, 23, 30));
    p.eq("Silvesternacht: wach mit Wunderkerze auf der Uhr", [await kz(s), await platz(s, "#nt-clock", "uhr"), await s.js(() => !!document.querySelector("#night .kzg .funken"))], ["nacht-silvester [p-sitz s-silvester]", "ok", true]);
    await s.zu();
    s = await nacht(am(2027, 1, 1, 0, 59));
    p.eq("1.1., 00:59 nachts: noch Silvester", await kz(s), "nacht-silvester [p-sitz s-silvester]");
    await s.zeit(MIN); await s.warte(() => document.querySelector("#night .kzg svg.p-lieg"), { frist: 5000, was: "schläft wieder" }).catch(() => {});
    p.eq("1.1., 01:00 nachts: schläft wieder", await kz(s), "nacht-schlaeft [p-lieg s-ruhig]");
    await s.zu();
    s = await nacht(am(2028, 12, 31, 23, 30));
    p.eq("Silvester mit Vollmond (31.12.2028): Wunderkerze und Mond", await kz(s), "nacht-silvester-mond [p-sitz s-silvester, kz]");
    await s.zu();
  }

  // ---------- die zwei Katzen am gemeinsamen freien Tag: Silvester ab 18 Uhr geht Nacht, Kino und Feier vor; Katzinger nur bei Anlass
  {
    // Szene der zwei Katzen ohne ihren Platz (auf, in oder über „Heute“)
    const szene = async s => (await paarFig(s) || "–").replace(/^frei-(in-|kopf-)?/, "");
    const frei = async (uhr, kal, mehr = {}) => {   // mehr: quellen, speicher, warte, breite, hoehe
      const h = berlinTag(uhr), mo = tagPlus(h, -((new Date(h + "T12:00:00Z").getUTCDay() + 6) % 7)), wt = (new Date(h + "T12:00:00Z").getUTCDay() + 6) % 7 + 1;
      const d = speicher({ uhr, privat: dienste(uhr, [[0, "O"], [1, ...FRUEH]], { regeln: {} }), kalender: kal ? termine(uhr, kal) : null, eigen: eigen(uhr, { [mo]: { [wt]: "F" } }) });   // ohne Regeln: keine Nachtanzeige
      const s = await p.seite({ uhr, breite: mehr.breite, hoehe: mehr.hoehe, quellen: [...d.quellen, ...(mehr.quellen || [])], speicher: { ...angemeldet({ kal: !!kal }), ...OHNE_FW, ...(mehr.speicher || {}) } });
      await s.warte(() => document.querySelector("#kz .kzg:not(.ab) .kzw + .kzw") && document.querySelector("#werwo")?.children.length, { frist: 15000, was: "Katzenpaar" }).catch(() => {});
      if (kal) await s.warte(t => document.querySelector("#heute").textContent.includes(t), { frist: 15000, was: "Termin" }, kal[0][1]).catch(() => {});
      await bereit(s); await sichtbar(s, ...(mehr.warte || []));
      return s;
    };
    let s = await frei(am(2026, 12, 31, 23, 0), [[0, "Silvesterparty"], [0, "Kino Probefilm", "23:30", "23:59"]]);
    p.eq("beide frei, 31.12. 23:00 mit Feier und Kino: Wunderkerzen statt Nacht, Kino, Feier – kein Katzinger dazu",
      [await szene(s), await kz(s)], ["silvester [p-sitz s-silvester, p-sitz s-silvester]", null]);
    await s.zu();
    s = await frei(am(2026, 12, 31, 17, 0));
    p.eq("beide frei, 31.12. 17:00: noch mit Herz", await szene(s), "herz [p-sitz s-froh, p-sitz s-froh, kz]");
    await s.zu();
    // „Heute“ ganz oben (nichts im Fokus, die Termine laufen schon) und unten rechts voll: die zwei sitzen klein in der Kopfzeile –
    // auch dort mit Wunderkerzen (nicht mit Herz)
    s = await frei(am(2026, 12, 31, 23, 0), [[0, "Silvesterparty"], ...["Raclette bei den Nachbarn", "Bleigießen im Wohnzimmer", "Feuerwerk vorbereiten", "Anstoßen", "Spieleabend", "Kino Probefilm"]
      .map((t, i) => [0, t + " mit der ganzen Runde von nebenan", `21:${i}0`, "23:59"])], { breite: 1024, hoehe: 768 });
    p.eq("beide frei, 31.12. 23:00, kein Platz auf und in „Heute“: klein in der Kopfzeile mit Wunderkerzen", [await paarFig(s), await verdeckt(s)],
      ["frei-kopf-silvester [p-sitz s-silvester, p-sitz s-silvester]", []]);
    await s.zu();
    s = await frei(am(2026, 12, 31, 23, 0), null, licht(am(2026, 12, 31, 23, 0), { klo: 26 }));
    p.eq("beide frei, Klo fällig: Katzinger kommt dazu", [await szene(s), await an(s, "klo"), await verdeckt(s)], ["silvester [p-sitz s-silvester, p-sitz s-silvester]", "klo [p-sitz s-klo]", []]);
    await s.zu();
  }
}
