// Absenkplan „beide außer Haus“ (app/absenkung.js): aus Diensten, Homeoffice-Auswahl und Urlaub im Kalender werden Zeitfenster für den
// Heizungsdienst (POST /plan) und – nur bei eingeschalteter Automatik – für den Saugroboter-Dienst. Dazu „Wir sind da“, Fehler, Abgleich mit
// einem anderen Gerät und das Abmelden. Dienste und Speicher sind nachgestellt; Dienstplan, Regeln und Räume sind erfunden.
import { createHash } from "node:crypto";
import { datei, berlinTag, tagPlus } from "../welt.mjs";
import { heizung, raum, H, HP, sp, tippe, warten, gesendet } from "./steuern.mjs";
import { speicher as datenDienst, dienste, termine, angemeldet, zugangSchluessel, PIN, REGELN, FRUEH, SPAET, NACHT, GRUEN } from "./dienst.mjs";
import { sauger, S, LP } from "./sauger.mjs";

const STD = 3600e3;
const ZEITEN = { ...REGELN, abBeginn: "09:11", abEnde: "15:53", abVorheiz: 37, abDauer: 125 };      // erfunden
const AN = { an: true, ab: "09:00", raeume: [], nurNachTag: true, geplant: null, ruht: null, laeuft: false };

// Seite mit Heizungs- und Saugroboter-Dienst (r: null = keiner) und dem Speicher g; Dienst-PIN und Kalender-Passwort gemerkt
async function oeffne(p, h, r, g, o = {}) {
  h.t = o.uhr ?? p.UHR; h.mitPlan = true;
  const s = await p.seite({ hash: "steuern", ...o, speicher: { ...angemeldet({ kal: true }), heizungPass: sp(HP), lichtPass: sp(LP), ...(o.speicher || {}) },
    quellen: [datei("heizung", { url: H }), h.quelle, ...(r ? [datei("sauger", { url: S }), r.quelle] : []), ...g.quellen, ...(o.quellen || [])] });
  h.s = s; if (r) r.s = s;
  await s.warte(() => document.querySelectorAll("#heat-rooms .room").length > 0, { was: "Räume da" });
  await s.ruhe();
  return s;
}
// so lange Minuten vergehen lassen, bis fn() gilt (höchstens max)
const bisMin = async (s, fn, max = 8) => { for (let i = 0; i < max && !fn(); i++) await warten(s, 1); return fn(); };
const band = s => s.js(() => { const e = document.querySelector("#ab-band"); return e.hidden ? null : [...e.querySelectorAll("b,small,.ab-fehler")].map(x => x.textContent.replace(/\u00a0/g, " ").replace(/\u2060/g, "")).join(" | "); });
const toast = s => s.js(() => { const t = document.querySelector("#toast"); return t && !t.hidden ? document.querySelector("#toast-t").textContent : ""; });

export default async function (p) {
  const U = p.UHR, T = n => tagPlus(berlinTag(U), n);              // Mittwoch, 13.1.2027, 10:30 Uhr (Winterzeit, UTC+1)
  const ms = (n, hm) => Date.parse(`${T(n)}T${hm}:00+01:00`), f = (n, von, bis) => ({ von: ms(n, von), bis: ms(n, bis) });
  // lesbar zurück: „Tage ab heute, von–bis“
  const les = l => (l || []).map(x => `${Math.round((Date.parse(berlinTag(x.von)) - Date.parse(T(0))) / 864e5)} ${new Date(x.von + STD).toISOString().slice(11, 16)}–${new Date(x.bis + STD).toISOString().slice(11, 16)}`);
  // Mi Früh (läuft schon) · Do Spät · Fr Nacht · Sa Früh (Wochenende) · Mo und Di Früh · Mi in einer Woche (außerhalb der 7 Tage)
  const plan = (mehr = {}) => dienste(U, [[0, ...FRUEH], [1, ...SPAET], [2, ...NACHT], [3, ...FRUEH], [5, ...FRUEH], [6, ...FRUEH], [7, ...FRUEH]], { regeln: ZEITEN, ...mehr });
  const DO = "1 12:42–15:16", MO = "5 09:11–14:25", DI = "6 09:11–14:25";
  const robo = s => gesendet(s, S, "/plan").map(a => JSON.parse(a.text));

  // ---------- die Zeitfenster: Beginn frühestens mit dem Losfahren, Ende vor der Rückkehr minus Vorheizen; Urlaub und Auswahl zählen
  {
    const g = datenDienst({ uhr: U, privat: plan(), kalender: termine(U, [[6, "Urlaub", null, null, GRUEN], [1, "Urlaub", null, null]]) });
    const h = heizung([raum(1, "Wohnzimmer"), raum(2, "Küche")]), r = sauger({ automatik: { ...AN } });
    const s = await oeffne(p, h, r, g);
    await bisMin(s, () => h.plaene.length > 0 && robo(s).length > 0);
    p.eq("Plan: Spätdienst ab Losfahrt, Frühdienst ab dem frühesten Beginn; kein Fenster bei Nachtdienst, Wochenende, Urlaub der zweiten Person, nach 7 Tagen; das schon laufende nicht von hier",
      [h.plaene.map(x => [x.v, les(x.fenster)])], [[[1, [DO, MO]]]]);
    const nachweis = createHash("sha256").update("katzingers-castle/sauger-plan/v1\n" + zugangSchluessel(PIN, "privat")).digest("hex");
    p.eq("Saugroboter: dieselben Fenster, dazu der Nachweis", robo(s), [{ v: 1, fenster: h.plaene[0].fenster, n: nachweis }]);
    p.eq("an beide Dienste gehen nur Zeiten, nichts aus dem Dienstplan", [...gesendet(s, H, "/plan"), ...gesendet(s, S, "/plan")].some(a => /Früh|Spät|Urlaub|eintraege/.test(a.text)), false);
    p.eq("Band: nächste Absenkung mit Grund", await band(s), "Nächste Absenkung Do 14.01. 12:42–15:16 | alle Räume 18°, solange ihr beide außer Haus seid");
    await warten(s, 12);
    p.eq("unverändert: nichts noch einmal", [h.plaene.length, robo(s).length], [1, 1]);

    // Homeoffice gewählt: Der Montag fällt weg – sofort, bei beiden Diensten
    await s.gehe("dienst");
    await s.tippe(`#ho-wahl button[data-ho="${T(5)}|H"]`); await s.zeit(1600);
    await s.warte(() => /^gespeichert/.test(document.querySelector("#ho-wahl .ho-st")?.textContent), { was: "Auswahl gespeichert" });
    await bisMin(s, () => h.plaene.length > 1 && robo(s).length > 1, 3);
    p.eq("Homeoffice am Montag: neuer Plan ohne diesen Tag", [les(h.plaene[1]?.fenster), les(robo(s)[1]?.fenster)], [[DO], [DO]]);
    // doch Büro: wieder da
    await s.tippe(`#ho-wahl button[data-ho="${T(5)}|B"]`); await s.zeit(1600);
    await bisMin(s, () => h.plaene.length > 2, 3);
    p.eq("doch Büro: Fenster wieder da", les(h.plaene[2]?.fenster), [DO, MO]);

    // ein anderes Gerät hat den Plan geleert (Abmelden): einmal gleich neu, danach höchstens alle 30 min
    h.naechste = null; r.planNaechstes = null;
    await s.gehe("steuern");
    await bisMin(s, () => h.plaene.length > 3);
    p.eq("Plan von einem anderen Gerät geleert: gleich noch einmal gesendet", les(h.plaene[3]?.fenster), [DO, MO]);
    h.naechste = null;
    await warten(s, 12);
    p.eq("wieder geleert: nicht gleich wieder", h.plaene.length, 4);
    await bisMin(s, () => h.plaene.length > 4, 24);
    p.eq("erst nach 30 min", [h.plaene.length, les(h.plaene[4]?.fenster)], [5, [DO, MO]]);
    p.eq("Saugroboter ebenso wieder mit Plan", les([r.planNaechstes].filter(Boolean)), [DO]);

    // alle 12 h zur Sicherheit, auch unverändert
    const n = h.plaene.length, m = robo(s).length;
    h.naechste = { ...f(1, "12:42", "15:16"), art: "aussen" };
    await s.js(`__uhr.springe(${11 * STD})`); await warten(s, 7);
    p.eq("nach 11 h: noch nicht wieder", h.plaene.length, n);
    await s.js(`__uhr.springe(${STD})`);
    await bisMin(s, () => h.plaene.length > n && robo(s).length > m, 12);
    p.eq("nach 12 h: derselbe Plan noch einmal an beide", [les(h.plaene.at(-1).fenster), les(robo(s).at(-1).fenster), robo(s).length], [[DO, MO], [DO, MO], m + 1]);
    await s.zu();
  }

  // ---------- laufendes Fenster: bleibt im Plan, solange der Dienst es führt; „Wir sind da“ beendet es bei beiden
  {
    const g = datenDienst({ uhr: U, privat: plan(), kalender: termine(U, []) }), h = heizung([raum(1, "Wohnzimmer", { ab: true, soll: 18, manuell: true })]), r = sauger({ automatik: { ...AN }, station: true });
    h.absenkung = { ...f(0, "09:16", "14:25"), art: "aussen" }; h.naechste = { ...f(1, "12:42", "15:16"), art: "aussen" };   // der Dienst führt es mit einem etwas späteren Beginn
    const s = await oeffne(p, h, r, g);
    await bisMin(s, () => h.plaene.length > 0 && robo(s).length > 0);
    p.eq("laufendes Fenster: im Plan mit dem Beginn, den der Dienst kennt", les(h.plaene[0].fenster), ["0 09:16–14:25", DO, MO, DI]);
    p.eq("Band: bis wann, warum, was danach, mit „Wir sind da“", [await band(s), await s.sichtbar("#ab-da")],
      ["Abgesenkt auf 18° bis 14:25 | ihr seid beide außer Haus · danach die vorige Einstellung · nächste Do 14.01. 12:42", true]);
    p.eq("Marke des Raums", await s.js(() => { const b = document.querySelector("#heat-rooms .badge.ab"); return [b.textContent, b.title]; }), ["Absenkung 18°", "Ihr seid beide außer Haus: 18 °C, danach die vorige Einstellung"]);
    p.eq("Übersicht: in der Zeitleiste", await s.js(() => lageBerechnen(Date.now(), lageDaten()).zeitleiste.filter(x => x.ziel === "steuern").map(x => [x.u, x.b, x.s])), [["läuft", "Heizung 18° bis 14:25", "beide außer Haus · „Wir sind da“ unter Steuern"]]);
    await tippe(s, "#ab-da");
    p.eq("„Wir sind da“: beide Dienste beenden es", [gesendet(s, H, "/plan/ende").map(a => a.methode + a.text), gesendet(s, S, "/plan/ende").map(a => a.methode + a.text), await toast(s)],
      [["POST{}"], ["POST{}"], "Absenkung beendet – die Heizung stellt die vorige Einstellung wieder her"]);
    await s.zeit(2600);
    p.eq("der Saugroboter war unterwegs: Hinweis", await toast(s), "Der Saugroboter fährt zur Station");
    await bisMin(s, () => h.plaene.length > 1);
    p.eq("danach: Plan ohne das beendete Fenster, auch beim Saugroboter", [les(h.plaene[1]?.fenster), les(robo(s).at(-1).fenster), await band(s)], [[DO, MO, DI], [DO, MO, DI], "Nächste Absenkung Do 14.01. 12:42–15:16 | alle Räume 18°, solange ihr beide außer Haus seid"]);
    // kennt der Dienst es wieder (ein anderes Gerät hat es mitgeschickt), läuft es von hier trotzdem nicht wieder an
    h.absenkung = { ...f(0, "09:16", "14:25"), art: "aussen" };
    const n = h.plaene.length;
    await warten(s, 4);
    p.eq("hier beendet: geht von diesem Gerät nicht wieder mit", h.plaene.slice(n).concat(h.plaene.at(-1)).every(x => !les(x.fenster).some(y => y.startsWith("0 "))), true);
    await s.zu();
  }

  // ---------- Fehler: Hinweis unter dem Band, nach 5 min neu; 401 nimmt das Passwort zurück; scheitert „Wir sind da“, bleibt das Fenster
  {
    const g = datenDienst({ uhr: U, privat: plan(), kalender: termine(U, []) }), h = heizung([raum(1, "Wohnzimmer")]);
    h.absenkung = { ...f(0, "09:11", "14:25"), art: "aussen" }; h.fehlerWeg["/plan"] = [502, { error: "tado gerade nicht erreichbar" }]; h.fehlerWeg["/plan/ende"] = [502, { error: "tado gerade nicht erreichbar" }];
    const s = await oeffne(p, h, null, g), versuche = () => gesendet(s, H, "/plan").length;
    await bisMin(s, () => versuche() > 0);
    p.eq("nicht übertragen: steht unter dem Band", (await band(s)).split(" | ").at(-1), "Absenkplan nicht übertragen (tado gerade nicht erreichbar)");
    await tippe(s, "#ab-da");
    p.eq("„Wir sind da“ scheitert: Meldung, Fenster bleibt, Knopf wieder da", [await toast(s), (await band(s)).split(" | ")[0], await s.js(() => document.querySelector("#ab-da").disabled)],
      ["Nicht beendet: tado gerade nicht erreichbar", "Abgesenkt auf 18° bis 14:25", false]);
    h.fehlerWeg = {};
    await bisMin(s, () => h.plaene.length > 0, 7);
    p.eq("neuer Versuch geglückt: Hinweis weg", [les(h.plaene[0]?.fenster), (await band(s)).includes("nicht übertragen")], [["0 09:11–14:25", DO, MO, DI], false]);
    h.fehlerWeg["/plan"] = [401, { error: "Passwort falsch", rest: 2 }]; h.naechste = null;
    const n = versuche();
    await bisMin(s, () => versuche() > n, 35);
    p.eq("401: Passwort vergessen wie bei den übrigen Heizungs-Aktionen", await s.js(() => localStorage.getItem("heizungPass")), '""');
    await s.zu();
  }

  // ---------- nur mit frischen Diensten, Kalender und Auswahl; ohne Automatik nichts an den Saugroboter; ohne Regeln kein Fenster
  {
    const h = heizung([raum(1, "Wohnzimmer")]), r = sauger(), g = datenDienst({ uhr: U, privat: plan({ regeln: REGELN }), kalender: termine(U, []) });
    const s = await oeffne(p, h, r, g);
    await bisMin(s, () => h.plaene.length > 0);
    p.eq("Regeln ohne Beginn und Ende: leerer Plan; Automatik aus: nichts an den Saugroboter", [h.plaene, robo(s).length], [[{ v: 1, fenster: [] }], 0]);
    await s.zu();
    for (const [was, o, ohne] of [["ohne Kalender-Passwort", { speicher: { kalenderPass: '""' } }, null], ["Auswahl nicht ladbar", {}, a => (a.url.pathname === "/eigen/privat" ? "aus" : undefined)], ["Dienste nicht ladbar", {}, a => (a.url.pathname === "/blob/privat" ? "aus" : undefined)]]) {
      const g = datenDienst({ uhr: U, privat: plan(), kalender: termine(U, []) }), h = heizung([raum(1, "Wohnzimmer")]), r = sauger({ automatik: { ...AN } });
      if (ohne) g.stoer = ohne;
      const s = await oeffne(p, h, r, g, { ...o, fehlerErlaubt: true });
      await warten(s, 4);
      p.eq(was + ": kein Plan", [h.plaene.length, robo(s).length], [0, 0]);
      await s.zu();
    }
  }

  // ---------- Rechnen: geteilte Dienste eines Tages, Überschneidung, höchstens 10 h, Fahrzeit vom Arbeitsweg, krank
  {
    const g = datenDienst({ uhr: U, privat: plan(), kalender: termine(U, []) }), h = heizung([raum(1, "Wohnzimmer")]);
    const s = await oeffne(p, h, null, g);
    await bisMin(s, () => h.plaene.length > 0);
    const rechne = (eintraege, regeln = {}, mehr = {}) => s.js((e, r, m) => {
      const alt = { ...RG }; Object.assign(RG, r);
      try { return absenkFenster(Date.now(), { priv: { eintraege: e.map(([d, name, von, bis]) => ({ d, name, von, bis, ueber: bis <= von, gesperrt: false, bem: "" })) }, cal: { termine: [] }, ho: { wochen: {} }, ...m }); }
      finally { Object.assign(RG, alt); }
    }, eintraege, regeln, mehr).then(les);
    p.eq("geteilter Dienst: zwei Fenster eines Tages", await rechne([[T(1), "A", "05:50", "09:40"], [T(1), "B", "14:10", "19:30"]], { abBeginn: "05:05", abEnde: "20:20" }), ["1 05:05–09:38", "1 13:10–19:28"]);
    p.eq("sich überschneidende Dienste: ein Fenster", await rechne([[T(1), "A", "06:10", "12:10"], [T(1), "B", "11:40", "15:10"]], { abBeginn: "05:05", abEnde: "20:20" }), ["1 05:10–15:08"]);
    p.eq("höchstens 10 Stunden", await rechne([[T(1), "A", "06:10", "18:10"]], { abBeginn: "05:05", abEnde: "20:20" }), ["1 05:10–15:10"]);
    p.eq("gemessene Fahrzeit statt Schätzung", await rechne([[T(1), "A", "13:42", "21:56"]], {}, { wegMin: 52 }), ["1 12:25–15:16"]);
    p.eq("unsinnige Fahrzeit: Schätzung", await rechne([[T(1), "A", "13:42", "21:56"]], {}, { wegMin: 999 }), [DO]);
    p.eq("zu kurz: kein Fenster", await rechne([[T(1), "A", "14:50", "21:56"]]), []);
    p.eq("krank: kein Fenster", await rechne([[T(1), "A", "06:13", "14:27"], [T(1), "K", null, null]]), []);
    await s.zu();
  }

  // ---------- Abmelden im Besuchsmodus: Pläne bei beiden Diensten leeren, Besuch beim Saugroboter beenden – noch mit den Passwörtern
  {
    const g = datenDienst({ uhr: U, privat: plan(), kalender: termine(U, []) }), h = heizung([raum(1, "Wohnzimmer")]), r = sauger({ automatik: { ...AN } });
    const s = await oeffne(p, h, r, g, { hash: "haushalt", speicher: { besuch: true } });
    await warten(s, 2);
    p.eq("Besuchsmodus: kein neuer Plan", [h.plaene.length, robo(s).length], [0, 0]);
    await tippe(s, "#sp-ab"); await s.zeit(1000);
    await s.tippe("#sp-ab").catch(() => 0);                            // die Seite lädt danach neu – Abfragen währenddessen scheitern
    for (let i = 0; i < 400 && !(h.plaene.length && robo(s).length && gesendet(s, S, "/besuch").some(a => a.text === '{"an":false}')); i++) await new Promise(r => setTimeout(r, 10));
    p.eq("Abmelden: beide Pläne leer, Besuch beendet, mit Passwort", [h.plaene, robo(s), gesendet(s, S, "/besuch").filter(a => a.text === '{"an":false}').map(a => a.kopf["x-castle-pass"])],
      [[{ v: 1, fenster: [] }], [{ v: 1, fenster: [] }], [LP]]);
    await s.ruhe().catch(() => 0);
    await s.zu();
  }
}
