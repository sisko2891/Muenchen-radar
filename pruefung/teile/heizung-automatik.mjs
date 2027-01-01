// Heizungs-Automatik auf „Steuern“ (Kasten „Automatik“, app/absenkung.js): Nachtabsenkung, Pause, Abwesenheit, Sommermodus,
// Frühdienst-Zeiten an den Heizungsdienst (POST /nacht/frueh), Texte nach der Art der Absenkung, Besuchsmodus, Breiten.
// Der Heizungsdienst ist nachgestellt (steuern.mjs, mit automatik); Nacht, Vorlauf, Dienste und Räume sind erfunden.
import { datei, berlinTag, tagPlus } from "../welt.mjs";
import { heizung, raum, H, HP, MIN, sp, tippe, warten, gesendet, koerper } from "./steuern.mjs";
import { speicher as datenDienst, dienste, angemeldet } from "./dienst.mjs";

const STD = 3600e3;
const NACHT = { ab: "22:10", bis: "06:20", ohne: [], vorlauf: 80 };          // erfunden
const LANG = "Sehr langer Raumname im Dachgeschoss hinten links neben der Treppe";
const raeume = (mehr = []) => [raum(1, "Wohnzimmer"), raum(2, "Küche"), raum(3, "Bad"), raum(4, "Arbeitszimmer"), ...mehr];

// Seite „Steuern“ (bzw. o.hash) nur mit dem Heizungsdienst; Heizungs-Passwort gemerkt
async function oeffne(p, h, o = {}) {
  h.t = o.uhr ?? p.UHR;                                               // Uhr des Dienstes, bis er die der Seite lesen kann (erster Stand frisch)
  const s = await p.seite({ hash: "steuern", ...o, speicher: { heizungPass: sp(HP), ...(o.speicher || {}) }, quellen: [datei("heizung", { url: H }), h.quelle, ...(o.quellen || [])] });
  h.s = s;
  await s.warte(() => document.querySelectorAll("#heat-rooms .room").length > 0, { was: "Räume da" });
  await s.ruhe();
  return s;
}
const rufe = (s, pfad) => koerper(gesendet(s, H, pfad));
// Feld setzen wie eine Eingabe (Uhrzeit- und Datumsfelder lassen sich nicht tippen): Wert, dann „input“ und „change“
const wert = (s, q, v) => s.js((q, v) => { const e = document.querySelector(q); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, q, v);
const klick = (s, q) => s.js(q => document.querySelector(q).click(), q);
// was der Kasten zeigt (null: ausgeblendet); Textteile mit „ | “ getrennt, leere Fehlerzeilen als null
const kasten = s => s.js(() => {
  const e = document.querySelector("#ha"); if (!e || e.hidden) return null;
  const sicht = x => !!x && !x.hidden && x.getClientRects().length > 0, $ = q => document.querySelector(q);
  const teile = q => sicht($(q)) ? [...$(q).querySelectorAll("b,small,button")].map(x => x.textContent.replace(/\s+/g, " ").trim()).join(" | ") : "";
  const t = q => sicht($(q)) ? $(q).textContent.replace(/\s+/g, " ").trim() : null;
  return { nacht: $("#ha-nacht").getAttribute("aria-checked"), form: sicht($("#ha-nacht-f")), ab: $("#ha-ab").value, bis: $("#ha-bis").value, vorlauf: $("#ha-vorlauf").value,
    raeume: [...document.querySelectorAll("#ha-raeume label")].map(l => (l.querySelector("input").checked ? "✓" : "") + l.textContent.trim()).join(" "),
    speichern: $("#ha-nacht-sp").disabled ? "aus" : "an", fehlerNacht: t("#ha-nacht-err"), pause: teile("#ha-pause"),
    weg: teile("#ha-weg-z"), wegForm: sicht($("#ha-weg-f")), von: $("#ha-weg-von").value, ankunft: $("#ha-weg-bis").value, fehlerWeg: t("#ha-weg-err"),
    sommer: $("#ha-sommer").getAttribute("aria-checked"), fehler: t("#ha-err") };
});
const nur = (k, ...f) => k && Object.fromEntries(f.map(x => [x, k[x]]));
const band = s => s.js(() => { const e = document.querySelector("#ab-band"); return e.hidden ? null : [...e.querySelectorAll("b,small")].map(x => x.textContent.replace(/\u00a0/g, " ").replace(/\u2060/g, "")).join(" | "); });
const daKnopf = s => s.js(() => !!document.querySelector("#ab-da"));
const marke = (s, z) => s.js(z => { const b = document.querySelector(`#heat-rooms .room[data-z="${z}"] .badge.ab`); return b ? [b.textContent, b.title] : null; }, z);
const zuhause = s => s.js(() => { const e = document.querySelector("#zuhause-ab"); return e.hidden ? "" : e.textContent; });
// Einträge der Zeitleiste (Übersicht), die zur Heizung führen
const zeitleiste = s => s.js(() => lageBerechnen(Date.now(), lageDaten()).zeitleiste.filter(x => x.ziel === "steuern").map(x => [x.u, x.b, x.s]));
// nichts ragt aus dem Kasten oder aus dem Bild; Tippflächen mindestens 40 px hoch (Haken: das ganze Feld mit Namen)
const passt = s => s.js(() => {
  const w = innerWidth, k = document.querySelector("#ha").getBoundingClientRect(), raus = [], klein = [];
  for (const x of document.querySelectorAll("#ha *")) {
    const b = x.getBoundingClientRect(); if (!b.width || !b.height) continue;
    if (b.left < k.left - 0.5 || b.right > k.right + 0.5) raus.push(x.id || x.className || x.tagName);
    if (x.matches("button, input:not([type=checkbox]), .ha-r") && b.height < 40) klein.push(x.id || x.className || x.tagName);
  }
  return { quer: document.documentElement.scrollWidth > w || document.body.scrollWidth > w, breit: k.width > 0 && k.right <= w + 0.5, raus, klein };
});
// in echter Zeit warten (die Uhr der Seite läuft dabei normal weiter, wird aber nicht vorgestellt)
const bis = async (fn, was) => { for (let i = 0; i < 1500; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 10)); } throw new Error("Frist abgelaufen: " + was); };

export default async function (p) {
  const U = p.UHR, HEUTE = berlinTag(U);                         // Mittwoch, 13.1.2027, 10:30 Uhr (Winterzeit, UTC+1)
  const ms = (n, hm) => Date.parse(`${tagPlus(HEUTE, n)}T${hm}:00+01:00`);
  // erfundener Dienstplan: jede Art von Tag einmal; Vorlauf 80 min → Zeitpunkt = Beginn − 1:20
  const plan = () => dienste(U, [
    [-1, "Nacht C", "21:18", "06:36"],                // gestern 19:58: älter als 11 h – nicht mehr
    [0, "Früh A", "06:13", "14:27"],                  // heute 04:53: schon vorbei, bleibt (eine früher beendete Nacht setzt nicht wieder ein)
    [1, "Früh A", "06:13", "14:27"],                  // morgen 04:53
    [2, "Spät B", "13:42", "21:56"],                  // jeder Dienstbeginn zählt: 12:22
    [3, "Früh A", "06:13", "14:27"], [3, "K"],        // krank: der ganze Tag fällt weg
    [4, "", "06:47", "15:02", { gesperrt: true }],    // gesperrt
    [5, "Nacht C", "21:18", "06:36"],                 // 19:58
    [6, "", null, null, { gesperrt: true, vm: { von: "06:13", bis: "14:27", bem: "" } }],   // gesperrt, nur vermutet
    [8, "Früh A", "06:13", "14:27"],                  // in 8 Tagen 04:53: noch im Fenster
    [9, "Früh A", "06:13", "14:27"],                  // in 9 Tagen: zu weit
  ]);
  const zeiten = (min, tage) => tage.map(([n, hm]) => ms(n, hm) - min * MIN);
  const ALLE = [[0, "06:13"], [1, "06:13"], [2, "13:42"], [5, "21:18"], [8, "06:13"]];

  // ---------- alter Heizungsdienst (ohne automatik): kein Kasten, keine Frühdienst-Zeiten – auch mit Dienst-PIN
  {
    const g = datenDienst({ uhr: U, privat: plan() }), h = heizung(raeume());
    const s = await oeffne(p, h, { speicher: angemeldet(), quellen: g.quellen });
    await warten(s, 4);
    p.eq("alter Dienst: kein Kasten „Automatik“, nichts an /automatik oder /nacht/…", [await s.sichtbar("#ha"), s.an(H + "/automatik").length + s.an(H + "/nacht").length], [false, 0]);
    await s.zu();
  }

  // ---------- Nacht einstellen: Schalter, Felder, Haken je Raum, Prüfung der Eingaben, genau gesendeter Körper
  {
    const h = heizung(raeume(), { automatik: true });
    const s = await oeffne(p, h);
    p.eq("neuer Dienst: Kasten da, Nacht und Sommer aus, Abwesenheit zum Eintragen", nur(await kasten(s), "nacht", "form", "pause", "wegForm", "sommer", "fehler"),
      { nacht: "false", form: false, pause: "", wegForm: true, sommer: "false", fehler: null });
    p.eq("Beschriftung des Vorlaufs", await s.js(() => document.querySelector(".ha-vl").textContent), "Früher hoch vor Frühdienst:vor Dienstbeginn (leer = aus)");
    await tippe(s, "#ha-nacht");
    p.eq("Nacht einschalten: leere Felder, alle Räume mit Haken, noch nichts gesendet", [nur(await kasten(s), "nacht", "form", "ab", "bis", "vorlauf", "raeume", "speichern"), rufe(s, "/automatik").length],
      [{ nacht: "true", form: true, ab: "", bis: "", vorlauf: "", raeume: "✓Wohnzimmer ✓Küche ✓Bad ✓Arbeitszimmer", speichern: "an" }, 0]);
    const fehlerBei = async (felder, text) => {
      for (const [q, v] of felder) await wert(s, q, v);
      await tippe(s, "#ha-nacht-sp");
      p.eq("Nacht prüfen: " + text, (await kasten(s)).fehlerNacht, text);
    };
    await fehlerBei([], "Bitte Beginn und Ende der Nacht angeben");
    await fehlerBei([["#ha-ab", "22:10"], ["#ha-bis", "22:10"]], "Beginn und Ende dürfen nicht gleich sein");
    await fehlerBei([["#ha-bis", "22:55"]], "Die Nacht muss 1 bis 12 Stunden dauern");
    await fehlerBei([["#ha-bis", "10:35"]], "Die Nacht muss 1 bis 12 Stunden dauern");
    await fehlerBei([["#ha-bis", "06:20"], ["#ha-vorlauf", "0:10"]], "Früher hoch: Stunden:Minuten zwischen 0:15 und 4:00 – leer = aus");
    await fehlerBei([["#ha-vorlauf", "1:75"]], "Früher hoch: Stunden:Minuten zwischen 0:15 und 4:00 – leer = aus");
    p.eq("ungültige Eingaben: nichts gesendet", rufe(s, "/automatik").length, 0);
    await wert(s, "#ha-vorlauf", "1:20");
    p.eq("neue Eingabe nimmt die Fehlermeldung weg", (await kasten(s)).fehlerNacht, null);
    await klick(s, '#ha-raeume input[data-z="2"]'); await klick(s, '#ha-raeume input[data-z="4"]');
    await tippe(s, "#ha-nacht-sp");
    await s.warte(() => document.querySelector("#ha-nacht-sp").disabled && !document.querySelector("#ha-pause").hidden, { was: "Nacht gespeichert" });
    p.eq("Speichern: POST /automatik mit Nacht, Räumen ohne Haken und Vorlauf in Minuten", rufe(s, "/automatik"), ['{"nacht":{"ab":"22:10","bis":"06:20","ohne":[2,4],"vorlauf":80}}']);
    p.eq("/automatik: POST mit Passwort und JSON", gesendet(s, H, "/automatik").map(a => [a.methode, a.kopf["x-castle-pass"], a.kopf["content-type"]]), [["POST", HP, "application/json"]]);
    p.eq("gespeichert: Stand des Dienstes in den Feldern, Speichern aus, Pause-Knopf", nur(await kasten(s), "nacht", "form", "ab", "bis", "vorlauf", "raeume", "speichern", "fehlerNacht", "pause"),
      { nacht: "true", form: true, ab: "22:10", bis: "06:20", vorlauf: "1:20", raeume: "✓Wohnzimmer Küche ✓Bad Arbeitszimmer", speichern: "aus", fehlerNacht: null, pause: "Nächste Nacht nicht absenken" });
    p.eq("eine eingestellte Nacht steht nicht im Band (jede Nacht – Rauschen)", await band(s), null);
    // Vorlauf: Stunden:Minuten (auch mit Punkt oder Komma) oder Minuten; 15 min bis 4 h; leer = aus
    p.eq("Vorlauf lesen", await s.js(() => ["1:20", "1.20", "1,20", "80", "80 min", " 0:15 ", "4:00", "", "0:14", "4:01", "1:60", "2h", "-1:20"].map(t => { const v = haVorlauf(t); return v === undefined ? "ungültig" : v; })),
      [80, 80, 80, 80, 80, 15, 240, null, "ungültig", "ungültig", "ungültig", "ungültig", "ungültig"]);

    // Dienst lehnt ab: Meldung wie bei den übrigen Heizungs-Aktionen, Eingabe bleibt; leerer Vorlauf geht als null
    h.fehlerWeg["/automatik"] = [400, { error: "Nacht: 1 bis 12 Stunden" }];
    await wert(s, "#ha-vorlauf", "");
    await tippe(s, "#ha-nacht-sp");
    await s.warte(() => !!document.querySelector("#ha-nacht-err").textContent, { was: "Fehler gemeldet" });
    p.eq("abgelehnt: Meldung, Eingabe bleibt, Speichern wieder möglich", [nur(await kasten(s), "vorlauf", "speichern", "fehlerNacht"), rufe(s, "/automatik").at(-1)],
      [{ vorlauf: "", speichern: "an", fehlerNacht: "Nicht gespeichert: Nacht: 1 bis 12 Stunden" }, '{"nacht":{"ab":"22:10","bis":"06:20","ohne":[2,4],"vorlauf":null}}']);
    h.fehlerWeg = {};
    await tippe(s, "#ha-nacht-sp");
    await s.warte(() => document.querySelector("#ha-nacht-sp").disabled, { was: "gespeichert" });
    p.eq("zweiter Versuch: gespeichert, Vorlauf aus", [nur(await kasten(s), "vorlauf", "speichern", "fehlerNacht"), h.automatik.nacht], [{ vorlauf: "", speichern: "aus", fehlerNacht: null }, { ab: "22:10", bis: "06:20", ohne: [2, 4], vorlauf: null }]);

    // ausschalten: sofort {nacht:null}; wieder einschalten füllt die Felder mit der letzten Nacht (gesendet erst mit Speichern)
    await tippe(s, "#ha-nacht");
    await s.warte(() => document.querySelector("#ha-nacht").getAttribute("aria-checked") === "false" && document.querySelector("#ha-pause").hidden, { was: "Nacht aus" });
    p.eq("Nacht aus: POST {nacht:null}, Felder und Pause weg", [rufe(s, "/automatik").at(-1), nur(await kasten(s), "nacht", "form", "pause"), h.automatik.nacht], ['{"nacht":null}', { nacht: "false", form: false, pause: "" }, null]);
    const n = rufe(s, "/automatik").length;
    await tippe(s, "#ha-nacht");
    p.eq("wieder an: Felder mit der letzten Nacht, nichts gesendet", [nur(await kasten(s), "nacht", "form", "ab", "bis", "vorlauf", "raeume", "speichern"), rufe(s, "/automatik").length],
      [{ nacht: "true", form: true, ab: "22:10", bis: "06:20", vorlauf: "", raeume: "✓Wohnzimmer Küche ✓Bad Arbeitszimmer", speichern: "an" }, n]);
    await tippe(s, "#ha-nacht");
    p.eq("ungespeichert wieder aus: nichts gesendet", [nur(await kasten(s), "nacht", "form"), rufe(s, "/automatik").length], [{ nacht: "false", form: false }, n]);

    // Saugroboter: seine Zeitfenster bleiben „außer Haus“ – eine Nacht oder Abwesenheit des Dienstes setzt kein Fenster fort
    p.eq("Plan (auch für den Saugroboter) zählt nur Absenkungen „außer Haus“", await s.js(() => {
      const j = Date.now(), f = [{ von: j - 3600e3, bis: j + 4 * 3600e3 }, { von: j + 864e5, bis: j + 864e5 + 5 * 3600e3 }];
      const lauf = art => absenkSendeplan(j, f, { absenkung: { von: j - 3600e3, bis: j + 4 * 3600e3, ...(art ? { art } : {}) }, naechste: null }, []).length;
      return { alterDienst: lauf(null), aussen: lauf("aussen"), nacht: lauf("nacht"), abwesend: lauf("abwesend") };
    }), { alterDienst: 2, aussen: 2, nacht: 1, abwesend: 1 });
    p.eq("Antwort von /plan: Nacht und Abwesenheit bleiben, Vorrang wie im Dienst", await s.js(() => [
      abMisch({ von: 1, bis: 9, art: "nacht" }, { von: 2, bis: 4 }, false), abMisch({ von: 1, bis: 9, art: "abwesend" }, { von: 2, bis: 4 }, false),
      abMisch(null, { von: 2, bis: 4 }, false), abMisch({ von: 10, bis: 20, art: "nacht" }, { von: 30, bis: 40 }, true), abMisch({ von: 10, bis: 20, art: "aussen" }, null, false)]),
      [{ von: 2, bis: 4, art: "aussen" }, { von: 1, bis: 9, art: "abwesend" }, { von: 2, bis: 4, art: "aussen" }, { von: 10, bis: 20, art: "nacht" }, null]);
    // Vorrang einer Abwesenheit, Sommermodus: Der Dienst meldet ein laufendes Fenster nicht, führt es aber weiter (bzw. danach
    // fort) – es bleibt im Plan (auch des Saugroboters), so wie es zuletzt gesendet wurde; nie gesendet oder hier beendet: nicht
    p.eq("laufendes Fenster hinter Abwesenheit oder Sommermodus bleibt im Plan", await s.js(() => {
      const j = Date.now(), M = 60e3, f = [{ von: j - 50 * M, bis: j + 7 * 3600e3 }, { von: j + 864e5, bis: j + 864e5 + 8 * 3600e3 }];
      const vorher = [{ von: j - 62 * M, bis: j + 7 * 3600e3 }, f[1]];   // mit dem Beginn, unter dem der Dienst es führt
      const weg = { von: j - 3 * 3600e3, bis: j + 3 * 3600e3, art: "abwesend" }, nacht = { von: j + 9 * 3600e3, bis: j + 17 * 3600e3, art: "nacht" };
      const lauf = (srv, hier = []) => absenkSendeplan(j, f, srv, hier).map(x => [Math.round((x.von - j) / M), Math.round((x.bis - j) / M)]);
      return { abwesend: lauf({ absenkung: weg, naechste: nacht, vorher }), sommer: lauf({ absenkung: null, naechste: null, sommer: true, vorher }),
        nieGesendet: lauf({ absenkung: weg, naechste: nacht, vorher: [f[1]] }), nacht: lauf({ absenkung: { ...nacht, von: j - 3600e3 }, naechste: null, vorher }),
        hierBeendet: lauf({ absenkung: weg, naechste: null, vorher }, [vorher[0]]) };
    }), { abwesend: [[-62, 420], [1440, 1920]], sommer: [[-62, 420], [1440, 1920]], nieGesendet: [[1440, 1920]], nacht: [[1440, 1920]], hierBeendet: [[1440, 1920]] });
    // Abgleich „Dienst kennt ein anderes nächstes Fenster“: Er meldet nur die früheste nächste Absenkung – verglichen wird nur,
    // wo er das eigene nächste Fenster melden müsste (keine Nacht oder Abwesenheit beginnt davor)
    p.eq("Abgleich des nächsten Fensters nur, wo der Dienst es melden müsste", await s.js(() => {
      const j = Date.now(), M = 60e3, H = 3600e3, F = [{ von: j + 30 * M, bis: j + 8.5 * H }, { von: j + 24.5 * H, bis: j + 32.5 * H }];
      const nacht = von => ({ von, bis: von + 8 * H, art: "nacht" }), a = (naechste, o = {}, f = F) => abAnders(j, f, { absenkung: null, naechste, ...o });
      return [a(nacht(j + 11.5 * H)), a(nacht(j + 11.5 * H), {}, F.slice(1)), a({ ...F[0], art: "aussen" }), a({ ...F[0] }), a({ von: F[0].von, bis: F[0].bis + H }), a(null),
        a(null, { sommer: true }), a(null, { absenkung: { von: j - H, bis: j + 40 * H, art: "abwesend" } }), a({ von: F[0].von, bis: j + 40 * H, art: "abwesend" }), a(nacht(F[0].von)),
        a(nacht(j + 11.5 * H), {}, []), a({ ...F[1], art: "aussen" }, {}, [])];
    }), [true, false, false, false, true, true, false, false, false, true, false, true]);
    // Frühdienst-Zeiten: Der Dienst meldet sie nicht, aber das Ende der laufenden bzw. nächsten Nacht
    p.eq("Frühdienst-Abgleich: woran der Stand andere Zeiten verrät", await s.js(() => {
      const j = Date.now(), H = 3600e3, z = [j + 5 * H, j + 30 * H], n = (von, bis, frueh) => ({ art: "nacht", von, bis, ...(frueh ? { frueh: true } : {}) });
      return [fruehAnders(z, { naechste: n(j + 2 * H, j + 10 * H) }, null), fruehAnders(z, { naechste: n(j + 2 * H, j + 5 * H, true) }, null),
        fruehAnders(z, { naechste: n(j + 2 * H, j + 4 * H, true) }, null), fruehAnders(z, { naechste: n(j + 6 * H, j + 14 * H) }, null),
        fruehAnders(z, { laeuft: { art: "nacht", bis: j + 8 * H }, naechste: null }, { von: j - H, bis: j + 8 * H, art: "nacht" }),
        fruehAnders(z, { laeuft: { art: "abwesend", bis: j + 8 * H }, naechste: null }, { von: j - H, bis: j + 8 * H, art: "abwesend" }),
        fruehAnders([], { naechste: n(j + 2 * H, j + 10 * H) }, null)];
    }), [true, false, true, false, true, false, false]);
    // Pause: Läuft gerade eine Nacht – auch hinter einer Abwesenheit oder einem Fenster „außer Haus“ –, gilt die Pause ihr
    p.eq("Pause-Knopf: läuft gerade eine Nacht (auch verdeckt)?", await s.js(() => {
      const t = (d, hm) => Date.parse(`2027-01-${d}T${hm}:00+01:00`), N = { ab: "22:10", bis: "06:20", ohne: [], vorlauf: 80 }, weg = { von: t("13", "18:05"), bis: t("16", "20:15"), art: "abwesend" };
      const fr = [t("14", "04:53")], l = (jetzt, ab, a = {}, z = fr) => haNachtLaeuft({ nacht: N, laeuft: null, ...a }, ab, jetzt, z);
      return [l(t("14", "00:35"), weg), l(t("13", "22:20"), weg), l(t("13", "10:30"), weg), l(t("14", "05:10"), weg), l(t("14", "05:10"), weg, { nacht: { ...N, vorlauf: null } }),
        l(t("14", "05:10"), weg, {}, []), l(t("14", "05:40"), { von: t("14", "05:30"), bis: t("14", "13:45"), art: "aussen" }, {}, []), l(t("14", "00:35"), null),
        l(t("14", "00:35"), { von: t("13", "22:10"), bis: t("14", "06:20"), art: "nacht" }), l(t("13", "22:20"), weg, {}, [t("13", "22:25")]), l(t("14", "00:35"), weg, { nacht: null })];
    }), [true, true, false, false, true, true, true, false, true, false, false]);

    // Besuchsmodus einschalten: Kasten sofort weg, die gemerkte Nacht vergessen, „Frühdienst“ nirgends mehr in der Seite
    await s.gehe("haushalt");
    await klick(s, "#sp-besuch");
    await s.warte(() => document.querySelector("#sp-besuch").getAttribute("aria-pressed") === "true", { was: "Besuch an" });
    p.eq("Besuch an: Kasten weg, gemerkte Nacht vergessen, „Frühdienst“ nicht mehr in der Seite",
      [await kasten(s), await s.js(() => haMerk), await s.js(() => document.documentElement.innerHTML.includes("Frühdienst"))], [null, null, false]);
    await s.zu();
  }

  // ---------- laufende Nacht: Band, Marke, Übersicht, Zeitleiste; Pause in beiden Zuständen
  {
    const nb = ms(1, "06:20");
    const h = heizung(raeume().map(r => r.id === 1 || r.id === 3 ? { ...r, ab: true, soll: 18, manuell: true } : r),
      { automatik: { nacht: { ...NACHT, ohne: [2, 4] }, laeuft: { art: "nacht", bis: nb } } });
    h.absenkung = { von: U - 40 * MIN, bis: nb, art: "nacht" };
    const s = await oeffne(p, h);
    p.eq("laufende Nacht: Band mit Ende und ausgenommenen Räumen, ohne „Wir sind da“", [await band(s), await daKnopf(s)], ["Nachtabsenkung bis 06:20 | ausgenommen: Küche, Arbeitszimmer · danach die vorige Einstellung", false]);
    p.eq("laufende Nacht: Marke des Raums", await marke(s, 1), ["Nacht 18°", "Nachtabsenkung: 18 °C bis 06:20, danach die vorige Einstellung"]);
    p.eq("laufende Nacht: Übersicht klein neben „Zuhause“, nicht in der Zeitleiste", [await zuhause(s), await zeitleiste(s)], ["Nachtabsenkung bis 06:20", []]);
    p.eq("laufende Nacht: Pause-Knopf für diese Nacht", (await kasten(s)).pause, "Heute Nacht nicht mehr absenken");
    // endet wegen eines Frühdienstes früher (meldet der Dienst)
    const fb = ms(1, "04:55");
    h.absenkung = { ...h.absenkung, bis: fb }; h.automatik.laeuft = { art: "nacht", bis: fb, frueh: true };
    await warten(s, 2);
    p.eq("Frühdienst: Band und Übersicht nennen den Grund", [(await band(s)).split(" | ")[0], await zuhause(s)], ["Nachtabsenkung bis 04:55 (Frühdienst)", "Nachtabsenkung bis 04:55 (Frühdienst)"]);
    await tippe(s, "#ha-pause-an");
    await s.warte(() => !!document.querySelector("#ha-pause-aus"), { was: "Pause gesetzt" });
    p.eq("„Heute Nacht nicht mehr absenken“: POST /nacht/pause {an:true}", rufe(s, "/nacht/pause"), ['{"an":true}']);
    p.eq("Pause der laufenden Nacht: Hinweis im Kasten und im Band", [(await kasten(s)).pause, await band(s)],
      ["Nachtabsenkung heute ausgesetzt | bis 04:55 bleibt alles wie eingestellt | Pause aufheben", "Nachtabsenkung heute ausgesetzt | bis 04:55 bleibt alles wie eingestellt"]);
    await tippe(s, "#ha-pause-aus");
    await s.warte(() => !!document.querySelector("#ha-pause-an"), { was: "Pause aufgehoben" });
    p.eq("„Pause aufheben“: POST {an:false}, Hinweis weg", [rufe(s, "/nacht/pause").at(-1), (await kasten(s)).pause, await band(s)], ['{"an":false}', "Nächste Nacht nicht absenken", null]);
    h.naechsteNacht = { von: ms(0, "22:10"), bis: nb };
    await tippe(s, "#ha-pause-an");
    await s.warte(() => !!document.querySelector("#ha-pause-aus"), { was: "Pause gesetzt" });
    p.eq("„Nächste Nacht nicht absenken“: Hinweis mit beiden Zeiten", [rufe(s, "/nacht/pause").at(-1), (await kasten(s)).pause, await band(s)],
      ['{"an":true}', "Nachtabsenkung heute ausgesetzt | 22:10–06:20 bleibt alles wie eingestellt | Pause aufheben", "Nachtabsenkung heute ausgesetzt | 22:10–06:20 bleibt alles wie eingestellt"]);
    h.fehlerWeg["/nacht/pause"] = [502, { error: "tado gerade nicht erreichbar" }];
    await tippe(s, "#ha-pause-aus");
    await s.warte(() => !!document.querySelector("#ha-nacht-err").textContent, { was: "Fehler gemeldet" });
    p.eq("Pause scheitert: Meldung, Pause bleibt", [(await kasten(s)).fehlerNacht, (await kasten(s)).pause.split(" | ")[0]], ["Nicht geändert: tado gerade nicht erreichbar", "Nachtabsenkung heute ausgesetzt"]);

    // Breiten: Wand und Handy – nichts ragt hinaus, Tippflächen groß genug (mit langem Raumnamen)
    h.fehlerWeg = {}; h.raeume.push(raum(5, LANG));
    await warten(s, 2);
    p.eq("Kasten für die Breiten: Felder der Nacht, Pause mit Fehler, Felder der Abwesenheit", nur(await kasten(s), "form", "raeume", "wegForm"),
      { form: true, raeume: "✓Wohnzimmer Küche ✓Bad Arbeitszimmer ✓" + LANG, wegForm: true });
    for (const [b, ho] of [[1180, 820], [820, 1180], [390, 844]]) {
      await s.groesse(b, ho);
      if (b < 700) {
        const klappe = () => s.js(() => [document.querySelector("#ha-kopf").getAttribute("aria-expanded"), [...document.querySelectorAll("#ha > *")].filter(x => x.getClientRects().length).length]);
        p.eq("Handy: der Kasten steht anfangs zu, die Kopfzeile nennt den Zustand", [await klappe(), await s.text("#ha-kurz")], [["false", 1], "nächste Nacht ausgesetzt"]);
        await tippe(s, "#ha-kopf");
        const [auf, n] = await klappe();
        p.eq("Handy: Antippen klappt auf", [auf, n > 5], ["true", true]);
        await tippe(s, "#ha-kopf");
        p.eq("Handy: nochmal antippen klappt zu", await klappe(), ["false", 1]);
        await tippe(s, "#ha-kopf");
      } else p.eq(`${b} px: Kasten offen, keine Klappzeile`, await s.sichtbar("#ha-kopf"), false);
      p.eq(`Kasten bei ${b}×${ho}: nichts ragt hinaus, kein Querrollen, Tippflächen ≥ 40 px`, await passt(s), { quer: false, breit: true, raus: [], klein: [] });
    }
    p.eq("390 px: langer Raumname gekürzt", await s.js(() => { const x = document.querySelector('#ha-raeume input[data-z="5"] + span'); return x.scrollWidth > x.clientWidth; }), true);
    await s.groesse(1180, 820);
    await s.zu();
  }

  // ---------- Abwesenheit: Prüfung, speichern, löschen, laufend mit „Wir sind da“; Übersicht und Zeitleiste
  {
    const h = heizung(raeume(), { automatik: { nacht: { ...NACHT, ohne: [2] } } });
    const s = await oeffne(p, h);
    const fehlerBei = async (von, an, text) => {
      await wert(s, "#ha-weg-von", von); await wert(s, "#ha-weg-bis", an);
      await tippe(s, "#ha-weg-sp");
      p.eq("Abwesenheit prüfen: " + text, (await kasten(s)).fehlerWeg, text);
    };
    await fehlerBei("", "", "Bitte die Ankunft mit Datum und Uhrzeit angeben");
    await fehlerBei("", "2027-01-13T09:15", "Die Ankunft muss in der Zukunft liegen");
    await fehlerBei("2027-01-16T08:40", "2027-01-15T19:25", "Die Ankunft muss nach dem Beginn liegen");
    await fehlerBei("", "2027-03-20T12:05", "Höchstens 60 Tage");
    // Beginn halb getippt (nur das Datum): Das Feld meldet dann ebenfalls einen leeren Wert – das ist nicht „ab sofort“
    await wert(s, "#ha-weg-bis", "2027-01-18T16:25");
    await s.js(() => document.querySelector("#ha-weg-von").focus());
    for (const z of "15012027") for (const type of ["keyDown", "keyUp"]) await s.cdp("Input.dispatchKeyEvent", { type, key: z, code: "Digit" + z, text: type === "keyDown" ? z : undefined });
    p.eq("Beginn halb getippt: leerer Wert, aber keine gültige Eingabe", await s.js(() => { const e = document.querySelector("#ha-weg-von"); return [e.value, e.validity.badInput]; }), ["", true]);
    await tippe(s, "#ha-weg-sp");
    p.eq("Abwesenheit prüfen: Beginn halb getippt", (await kasten(s)).fehlerWeg, "Beginn bitte mit Datum und Uhrzeit (leer = ab sofort)");
    p.eq("ungültige Abwesenheit: nichts gesendet", rufe(s, "/automatik").length, 0);
    await wert(s, "#ha-weg-von", "2027-01-15T07:40"); await wert(s, "#ha-weg-bis", "2027-01-18T16:25");
    await tippe(s, "#ha-weg-sp");
    await s.warte(() => !document.querySelector("#ha-weg-z").hidden, { was: "Abwesenheit gespeichert" });
    p.eq("Abwesenheit speichern: POST /automatik {weg:{von,bis}} in ms", rufe(s, "/automatik"), [JSON.stringify({ weg: { von: ms(2, "07:40"), bis: ms(5, "16:25") } })]);
    p.eq("gespeichert: Zeile mit „Löschen“ statt Feldern, Felder geleert", nur(await kasten(s), "weg", "wegForm", "von", "ankunft", "fehlerWeg"),
      { weg: "Abwesend vom Fr 15.01. 07:40 bis Mo 18.01. 16:25 | alle Räume 18° – auch die ohne Haken; ab der Ankunft wieder wie eingestellt | Löschen", wegForm: false, von: "", ankunft: "", fehlerWeg: null });
    p.eq("kommende Abwesenheit im Band", await band(s), "Abwesend ab Fr 15.01. 07:40 | bis Mo 18.01. 16:25 alle Räume 18°");
    await tippe(s, "#ha-weg-los");
    await s.warte(() => document.querySelector("#ha-weg-z").hidden, { was: "Abwesenheit gelöscht" });
    p.eq("„Löschen“: POST {weg:null}, Felder wieder da, Band leer", [rufe(s, "/automatik").at(-1), nur(await kasten(s), "weg", "wegForm"), await band(s)], ['{"weg":null}', { weg: "", wegForm: true }, null]);

    // ohne Beginn: ab sofort – läuft gleich (alle Räume, auch die ohne Haken)
    await wert(s, "#ha-weg-bis", "2027-01-14T18:35");
    await tippe(s, "#ha-weg-sp");
    await s.warte(() => !document.querySelector("#ha-weg-z").hidden, { was: "Abwesenheit läuft" });
    const w = JSON.parse(rufe(s, "/automatik").at(-1)).weg, jetzt = await s.jetzt();
    p.eq("ab sofort: Beginn = jetzt, Ankunft wie eingegeben", [w.von >= U && w.von <= jetzt, w.bis], [true, ms(1, "18:35")]);
    for (const r of h.raeume) Object.assign(r, { ab: true, soll: 18, manuell: true });
    await warten(s, 2);
    p.eq("laufende Abwesenheit: Band mit Tag und Uhrzeit und „Wir sind da“", [await band(s), await daKnopf(s)], ["Abwesend – 18° bis morgen 18:35 | alle Räume · danach die vorige Einstellung", true]);
    p.eq("laufende Abwesenheit: Marke, Übersicht, Zeitleiste", [await marke(s, 2), await zuhause(s), await zeitleiste(s)],
      [["Abwesend 18°", "Abwesend: 18 °C bis morgen 18:35, danach die vorige Einstellung"], "Abwesend – 18° bis morgen 18:35", [["läuft", "Abwesend – Heizung 18° bis morgen 18:35", "alle Räume · „Wir sind da“ unter Steuern"]]]);
    p.eq("laufende Abwesenheit im Kasten", (await kasten(s)).weg.split(" | ")[0].replace(/\d\d:\d\d bis/, "hh:mm bis"), "Abwesend vom heute hh:mm bis morgen 18:35");
    for (const r of h.raeume) Object.assign(r, { ab: false, soll: 21, manuell: false });
    await tippe(s, "#ab-da");
    await s.warte(() => !document.querySelector("#toast").hidden && /beendet/.test(document.querySelector("#toast-t").textContent), { was: "Abwesenheit beendet" });
    await s.ruhe();
    p.eq("„Wir sind da“ in der Abwesenheit: /plan/ende, Hinweis, Band leer, Felder wieder da, nichts gemerkt",
      [rufe(s, "/plan/ende"), await s.text("#toast-t"), await band(s), nur(await kasten(s), "weg", "wegForm"), await s.js(() => localStorage.getItem("abWeg")), h.automatik.weg.bis <= await s.jetzt()],
      [["{}"], "Abwesenheit beendet – die Heizung stellt die vorige Einstellung wieder her", null, { weg: "", wegForm: true }, null, true]);
    await s.zu();
  }

  // ---------- Sommermodus, Fehler, abgelehntes Passwort
  {
    const h = heizung(raeume(), { automatik: { nacht: NACHT } });
    const s = await oeffne(p, h);
    await tippe(s, "#ha-sommer");
    await s.warte(() => document.querySelector("#ha-sommer").getAttribute("aria-checked") === "true", { was: "Sommer an" });
    p.eq("Sommermodus an: POST {sommer:true}, Pause-Knopf weg, Hinweis im Band", [rufe(s, "/automatik"), nur(await kasten(s), "sommer", "pause", "fehler"), await band(s)],
      [['{"sommer":true}'], { sommer: "true", pause: "", fehler: null }, "Sommermodus – keine Absenkung | tado regelt wie eingestellt"]);
    h.fehlerWeg["/automatik"] = [502, { error: "tado gerade nicht erreichbar" }];
    await tippe(s, "#ha-sommer");
    await s.warte(() => !!document.querySelector("#ha-err").textContent, { was: "Fehler gemeldet" });
    p.eq("Sommer scheitert: Meldung, Schalter bleibt", nur(await kasten(s), "sommer", "fehler"), { sommer: "true", fehler: "Nicht gespeichert: tado gerade nicht erreichbar" });
    h.fehlerWeg = {};
    await tippe(s, "#ha-sommer");
    await s.warte(() => document.querySelector("#ha-sommer").getAttribute("aria-checked") === "false", { was: "Sommer aus" });
    p.eq("Sommermodus aus: Meldung weg, Pause-Knopf wieder da, Band leer", [rufe(s, "/automatik").at(-1), nur(await kasten(s), "sommer", "pause", "fehler"), await band(s)],
      ['{"sommer":false}', { sommer: "false", pause: "Nächste Nacht nicht absenken", fehler: null }, null]);
    h.fehlerWeg["/automatik"] = [401, { error: "Passwort falsch", rest: 3 }];
    await tippe(s, "#ha-sommer");
    await s.warte(() => !document.querySelector("#heat-form").hidden, { was: "Passwortfeld" });
    p.eq("401: wie bei den übrigen Heizungs-Aktionen – Passwortfeld, Kasten weg", [await s.text("#heat-err"), await kasten(s), await s.js(() => localStorage.getItem("heizungPass"))], ["Passwort falsch (noch 3 Versuche)", null, '""']);
    await s.zu();
  }

  // ---------- Band: Der Dienst meldet nur die früheste nächste Absenkung – mit eingestellter Nacht fast immer diese. Das nächste
  // Fenster „außer Haus“ dahinter kommt aus dem zuletzt gesendeten Plan; eines vor der Nacht kennt der Dienst nicht
  {
    const NV = ms(0, "22:10"), F = [{ von: ms(1, "07:05"), bis: ms(1, "14:50") }, { von: ms(2, "07:05"), bis: ms(2, "14:50") }];
    const h = heizung(raeume(), { automatik: { nacht: NACHT, naechste: { art: "nacht", von: NV, bis: ms(1, "06:20") } } });
    h.naechste = { von: NV, bis: ms(1, "06:20"), art: "nacht" };
    const s = await oeffne(p, h, { speicher: { abPlan: { f: F, t: U - 2 * STD } } });
    p.eq("nächste Absenkung eine Nacht: im Band das Fenster „außer Haus“ dahinter", await band(s), "Nächste Absenkung Do 14.01. 07:05–14:50 | alle Räume 18°, solange ihr beide außer Haus seid");
    h.absenkung = { von: U - 25 * MIN, bis: ms(0, "14:50"), art: "aussen" }; h.automatik.laeuft = { art: "aussen", bis: ms(0, "14:50") };
    await warten(s, 2);
    p.eq("laufendes Fenster: „nächste“ nennt das Fenster hinter der Nacht", await band(s), "Abgesenkt auf 18° bis 14:50 | ihr seid beide außer Haus · danach die vorige Einstellung · nächste Do 14.01. 07:05");
    h.absenkung = null; h.automatik.laeuft = null;
    await s.js(f => localStorage.setItem("abPlan", JSON.stringify({ f, t: Date.now() })), [{ von: ms(0, "16:05"), bis: ms(0, "19:40") }, ...F]);
    await warten(s, 2);
    p.eq("eigenes Fenster vor der Nacht (der Dienst kennt es nicht): nichts im Band", await band(s), null);
    p.eq("Zeitleiste: statt einer Nacht das Fenster dahinter (heute)", await s.js((nacht, aussen) => {
      const abs = { aktiv: null, naechste: { ...nacht, art: "nacht", frueh: false }, aussen: { ...aussen, art: "aussen", frueh: false } };
      return lageBerechnen(Date.now(), { ...lageDaten(), besuch: true, abs }).zeitleiste.filter(x => x.ziel === "steuern").map(x => [x.u, x.b]);
    }, { von: ms(0, "11:50"), bis: ms(0, "13:20") }, { von: ms(0, "14:05"), bis: ms(0, "17:35") }), [["14:05", "Heizung 18° bis 17:35"]]);
    await s.zu();
  }

  // ---------- Pause, während eine Abwesenheit die laufende Nacht verdeckt: Der Dienst nimmt die laufende Nacht – der Knopf sagt es
  {
    const wb = ms(3, "20:15");
    const h = heizung(raeume(), { automatik: { nacht: NACHT, weg: { von: ms(-1, "18:05"), bis: wb }, laeuft: { art: "abwesend", bis: wb } } });
    h.absenkung = { von: ms(-1, "18:05"), bis: wb, art: "abwesend" };
    const s = await oeffne(p, h, { uhr: ms(1, "00:35") });
    p.eq("Abwesenheit verdeckt die laufende Nacht: „Heute Nacht nicht mehr absenken“", (await kasten(s)).pause, "Heute Nacht nicht mehr absenken");
    await s.zu();
  }

  // ---------- Frühdienst-Zeiten: aus den Diensten (ohne krank, gesperrt, vermutet), 8 Tage, Beginn − Vorlauf; ohne Kalender; nur bei Änderung
  {
    const g = datenDienst({ uhr: U, privat: plan() }), h = heizung(raeume(), { automatik: { nacht: NACHT } });
    const s = await oeffne(p, h, { speicher: angemeldet(), quellen: g.quellen });
    for (let i = 0; i < 5 && !rufe(s, "/nacht/frueh").length; i++) await warten(s, 1);
    p.eq("Frühdienst-Zeiten: je Dienst Beginn − 1:20, ohne krank/gesperrt/vermutet, heute schon vorbei bleibt, 8 Tage", rufe(s, "/nacht/frueh"), [JSON.stringify({ zeiten: zeiten(80, ALLE) })]);
    p.eq("/nacht/frueh: POST mit Heizungs-Passwort; der Dienst hat sie angenommen; kein Kalender nötig, kein Absenkplan", [gesendet(s, H, "/nacht/frueh")[0].kopf["x-castle-pass"], h.frueh, s.an(H + "/plan").length],
      [HP, zeiten(80, ALLE), 0]);
    await warten(s, 5);
    p.eq("unverändert: nicht noch einmal gesendet (trotz neuer Stände)", [rufe(s, "/nacht/frueh").length, gesendet(s, H, "/status").length > 2], [1, true]);
    // Vorlauf ändern → neue Zeiten; Vorlauf leer → leere Liste
    await wert(s, "#ha-vorlauf", "1:05");
    await tippe(s, "#ha-nacht-sp");
    await s.warte(() => document.querySelector("#ha-nacht-sp").disabled, { was: "gespeichert" });
    for (let i = 0; i < 3 && rufe(s, "/nacht/frueh").length < 2; i++) await s.zeit(4000);
    p.eq("Vorlauf 1:05: Zeiten neu gerechnet und gesendet", rufe(s, "/nacht/frueh").slice(1), [JSON.stringify({ zeiten: zeiten(65, ALLE) })]);
    await wert(s, "#ha-vorlauf", "");
    await tippe(s, "#ha-nacht-sp");
    await s.warte(() => document.querySelector("#ha-nacht-sp").disabled, { was: "gespeichert" });
    for (let i = 0; i < 3 && rufe(s, "/nacht/frueh").length < 3; i++) await s.zeit(4000);
    p.eq("ohne Vorlauf: leere Liste", rufe(s, "/nacht/frueh").slice(2), ['{"zeiten":[]}']);
    await s.zu();
  }

  // ---------- Abgleich: Ein anderes Gerät hat die Frühdienst-Zeiten beim Abmelden geleert. Der Dienst meldet sie nicht, aber die
  // nächste Nacht endet nicht mehr an der eigenen Zeit – dann gleich wieder senden (danach höchstens alle 30 min)
  {
    const g = datenDienst({ uhr: U, privat: plan() }), h = heizung(raeume(), { automatik: { nacht: NACHT } });
    const s = await oeffne(p, h, { speicher: angemeldet(), quellen: g.quellen });
    for (let i = 0; i < 5 && !rufe(s, "/nacht/frueh").length; i++) await warten(s, 1);
    const B = JSON.stringify({ zeiten: zeiten(80, ALLE) }), NV = ms(0, "22:10"), F1 = ms(1, "06:13") - 80 * MIN;
    const nacht = (bis, frueh) => { h.naechste = { von: NV, bis, art: "nacht" }; h.automatik.naechste = { art: "nacht", von: NV, bis, ...(frueh ? { frueh: true } : {}) }; };
    nacht(F1, true);
    await warten(s, 4);
    p.eq("nächste Nacht endet an der eigenen Zeit: nicht noch einmal gesendet", rufe(s, "/nacht/frueh"), [B]);
    nacht(ms(1, "06:20"));
    for (let i = 0; i < 5 && rufe(s, "/nacht/frueh").length < 2; i++) await warten(s, 1);
    p.eq("nächste Nacht ohne die eigene Zeit: dieselbe Liste gleich noch einmal", rufe(s, "/nacht/frueh"), [B, B]);
    await warten(s, 6);
    p.eq("weiter ohne: erst 30 min später wieder", rufe(s, "/nacht/frueh").length, 2);
    nacht(F1, true);
    await warten(s, 30);
    p.eq("Dienst hat sie wieder: nichts mehr gesendet", rufe(s, "/nacht/frueh").length, 2);
    nacht(ms(1, "05:07"), true);
    for (let i = 0; i < 5 && rufe(s, "/nacht/frueh").length < 3; i++) await warten(s, 1);
    p.eq("Nacht endet an einer fremden Zeit: die eigene Liste noch einmal", rufe(s, "/nacht/frueh").slice(2), [B]);
    await s.zu();
  }

  // ---------- Abrufpause (pausierte Tage zählen nicht), Fehler → nach 5 min neu, alle 12 h zur Sicherheit, 401 → Passwortfeld
  {
    const g = datenDienst({ uhr: U, privat: plan(), pause: { seit: U - 2 * STD, bis: ms(2, "00:00") } });
    const h = heizung(raeume(), { automatik: { nacht: NACHT } });
    h.fehlerWeg["/nacht/frueh"] = [502, { error: "tado gerade nicht erreichbar" }];
    const s = await oeffne(p, h, { hash: "wetter", speicher: angemeldet(), quellen: g.quellen });   // anderswo: Heizung nur alle 6 min
    const B = JSON.stringify({ zeiten: zeiten(80, [[2, "13:42"], [5, "21:18"], [8, "06:13"]]) });
    await bis(() => gesendet(s, H, "/nacht/frueh").length > 0, "erster Versuch (ohne die Uhr vorzustellen)");
    p.eq("Abrufpause: Tage in der Pause fallen weg", rufe(s, "/nacht/frueh"), [B]);
    await warten(s, 1);
    p.eq("Fehler: nicht gleich wieder", rufe(s, "/nacht/frueh").length, 1);
    await warten(s, 3); await s.zeit(70e3);
    p.eq("Fehler: 5 min später ein neuer Versuch (vor dem nächsten Abruf des Stands)", [rufe(s, "/nacht/frueh"), gesendet(s, H, "/status").length], [[B, B], 1]);
    h.fehlerWeg = {};
    await warten(s, 6);
    p.eq("geglückt: unveränderte Liste nicht noch einmal", [rufe(s, "/nacht/frueh").length, h.frueh?.length], [3, 3]);
    await s.js(`__uhr.springe(${11 * STD})`);
    await warten(s, 7);
    p.eq("nach 11 h: noch nicht wieder", rufe(s, "/nacht/frueh").length, 3);
    await s.js(`__uhr.springe(${STD})`);
    await warten(s, 7);
    p.eq("nach 12 h: dieselbe Liste noch einmal", rufe(s, "/nacht/frueh").slice(3), [B]);
    h.fehlerWeg["/nacht/frueh"] = [401, { error: "Passwort falsch", rest: 2 }];
    await s.js(`__uhr.springe(${12 * STD})`);
    await warten(s, 7);
    const n = s.an(H).length;
    p.eq("401: Passwort vergessen wie bei den übrigen Heizungs-Aktionen", [rufe(s, "/nacht/frueh").length, await s.js(() => localStorage.getItem("heizungPass"))], [5, '""']);
    await warten(s, 7);
    p.eq("401: danach nichts mehr an den Heizungsdienst", s.an(H).length, n);
    await s.zu();
  }

  // ---------- Gerät abmelden: Plan und Frühdienst-Zeiten beim Heizungsdienst leeren (noch mit dem Passwort)
  {
    const h = heizung(raeume(), { automatik: { nacht: NACHT } });
    h.mitPlan = true;
    const s = await oeffne(p, h, { hash: "haushalt" });
    await tippe(s, "#sp-ab");
    await s.zeit(1000);
    await s.tippe("#sp-ab").catch(() => 0);                            // die Seite lädt danach neu – Abfragen währenddessen scheitern
    await bis(() => gesendet(s, H, "/nacht/frueh").length > 0 && h.plaene.length > 0, "Abmelden gesendet");
    await bis(() => { s.js(() => document.readyState === "complete" && localStorage.getItem("heizungPass") === null).then(v => { s.__weg = v; }, () => 0); return s.__weg; }, "abgemeldet");
    await s.ruhe();
    p.eq("Abmelden: Plan und Frühdienst-Zeiten geleert, mit Passwort", [rufe(s, "/nacht/frueh"), h.plaene, gesendet(s, H, "/nacht/frueh")[0].kopf["x-castle-pass"]], [['{"zeiten":[]}'], [{ v: 1, fenster: [] }], HP]);
    await s.zu();
  }

  // ---------- Besuchsmodus: kein Kasten, keine Frühdienst-Zeiten, neutrale Texte ohne Grund
  {
    const nb = ms(1, "04:55");
    const h = heizung(raeume().map(r => r.id === 1 ? { ...r, ab: true, soll: 18, manuell: true } : r),
      { automatik: { nacht: { ...NACHT, ohne: [2, 4] }, laeuft: { art: "nacht", bis: nb, frueh: true }, pause: null } });
    h.absenkung = { von: U - 40 * MIN, bis: nb, art: "nacht" };
    const s = await oeffne(p, h, { speicher: { besuch: true } });
    await warten(s, 3);
    const ohneGrund = () => s.js(() => /Nacht|Frühdienst|Abwesend|ausgenommen|außer Haus|Sommer/.test(document.querySelector('[data-seite="steuern"]').innerText + " " + document.querySelector("#zuhause-ab").textContent));
    p.eq("Besuch: kein Kasten „Automatik“, nichts an /automatik oder /nacht/…, „Frühdienst“ nirgends in der Seite", [await s.sichtbar("#ha"), s.an(H + "/automatik").length + s.an(H + "/nacht").length,
      await s.js(() => document.documentElement.innerHTML.includes("Frühdienst"))], [false, 0, false]);
    p.eq("Besuch, laufende Nacht: Band neutral ohne Frühdienst, ohne „Wir sind da“", [await band(s), await daKnopf(s)], ["Abgesenkt auf 18° bis morgen 04:55 | danach die vorige Einstellung", false]);
    p.eq("Besuch: Marke und Übersicht neutral, Nacht nicht in der Zeitleiste, nirgends ein Grund", [await marke(s, 1), await zuhause(s), await zeitleiste(s), await ohneGrund()],
      [["Absenkung 18°", "Absenkung: 18 °C, danach die vorige Einstellung"], "abgesenkt 18° bis morgen 04:55", [], false]);
    const wb = ms(5, "16:25");
    h.absenkung = { von: U - 20 * MIN, bis: wb, art: "abwesend" }; Object.assign(h.automatik, { weg: { von: U - 20 * MIN, bis: wb }, laeuft: { art: "abwesend", bis: wb } });
    await warten(s, 2);
    p.eq("Besuch, laufende Abwesenheit: neutral, mit „Wir sind da“", [await band(s), await daKnopf(s), await zuhause(s), await zeitleiste(s), await ohneGrund()],
      ["Abgesenkt auf 18° bis Mo 18.01. 16:25 | danach die vorige Einstellung", true, "abgesenkt 18° bis Mo 18.01. 16:25", [["läuft", "Heizung 18° bis Mo 18.01. 16:25", "„Wir sind da“ unter Steuern"]], false]);
    await s.zu();
  }
}
