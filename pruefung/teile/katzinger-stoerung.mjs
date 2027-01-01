// Prüft Katzinger bei Störungen und viel Arbeit (js/katzinger.js): Störung – rotes Unwetterband oder S4 gestört im Fokus – mit
// blauer Rundumleuchte, Robby-Fehler (kratzt sich ratlos am Kopf), viele Aufgaben (ab 3 fälligen mit Staubwedel): erscheinen sie, an der
// erwarteten Stelle, ohne Text zu verdecken, bei mehreren Wandgrößen; ihre Auslöser und Schwellen, ihr Platz in der Reihenfolge,
// Bewegungen, gemeinsamer freier Tag. Übrige Varianten: katzinger.mjs; abends mit PIN: katzinger-abend.mjs. Alle Daten erfunden.
import { HERKUNFT } from "../browser.mjs";
import { datei, dienstAdresse, berlinTag, tagPlus } from "../welt.mjs";
import { speicher, dienste, angemeldet, FRUEH } from "./dienst.mjs";
import { MIN, STD, TAG, kz, paarFig, an, bereit, sichtbar, neu, platz, verdeckt, drin, bewegt, schmuck, wetterMit, selbstRot, licht, LP } from "./katzinger.mjs";
import { eigen } from "./katzinger-zeit.mjs";

const SEK = 1e3;
const iso = t => new Date(t).toISOString();
const am = (j, m, t, h = 10, mi = 30) => Date.UTC(j, m - 1, t, h - 1, mi);   // Berliner Winterzeit

/* ---------- nachgestellte Quellen (auch für katzinger-abend.mjs) ---------- */
// amtliche Warnung des DWD, wie Bright Sky sie liefert (wie in wetter.mjs): severe = rot (Band auf der Übersicht), moderate = orange
// (Hinweis unter der Uhr). Warnungen kommen 5 s nach dem Start.
export const warnung = (uhr, severity = "severe") => ({ id: 1, alert_id: "erfunden-1", effective: iso(uhr - STD), onset: iso(uhr - STD), expires: iso(uhr + 6 * STD), category: "met",
  urgency: "immediate", severity, certainty: "likely", event_de: "ORKANBÖEN", headline_de: severity === "severe" ? "Amtliche UNWETTERWARNUNG vor ORKANBÖEN" : "Amtliche WARNUNG vor STURMBÖEN",
  description_de: "Es treten Böen um 100 km/h auf.", instruction_de: "Achten Sie auf herabfallende Gegenstände." });
const DEP = /^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/departures/, MSG = /^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/messages/;
// Abfahrt und Meldung der MVG (wie in s4.mjs); min = Minuten ab uhr
const fahrt = (uhr, min, o = {}) => { const t = uhr + min * MIN, v = o.delayInMinutes || 0;
  return { plannedDepartureTime: t, realtime: true, delayInMinutes: v, realtimeDepartureTime: t + v * MIN, transportType: "SBAHN", label: "S4", network: "ddb", trainType: "", destination: "Ebersberg",
    cancelled: false, sev: false, platform: 2, platformChanged: false, messages: [], infos: [], occupancy: "UNKNOWN", stopPointGlobalId: "de:09162:1710:2:2", ...o }; };
const meldung = uhr => ({ title: "S4: Verspätungen wegen Weichenstörung in Pasing", description: "<p>Es kommt zu Verspätungen.</p>", publication: uhr - 20 * MIN, validFrom: uhr - 30 * MIN, validTo: uhr + 3 * STD,
  type: "INCIDENT", provider: "MVG", links: [], lines: [{ label: "S4", transportType: "SBAHN", network: "ddb", sev: false }], incidentDurations: [{ from: uhr - 30 * MIN, to: uhr + 3 * STD }] });
const mvg = (ab, meld = []) => [[DEP, () => ab], [MSG, () => meld]];
// Saugroboter-Dienst (sauger/: /status) mit einem Fehler am Roboter (fehler null: in der Station) – Licht-Passwort wie beim echten
const SAUGER = dienstAdresse("sauger");
const KOPF = { "access-control-allow-origin": HERKUNFT, "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet, X-Castle-Plan", "cache-control": "no-store" };
export function sauger(uhr, fehler = { code: 5, text: "Hauptbürste blockiert", quelle: "roboter" }) {
  const zustand = fehler ? { code: 12, text: "Fehler", art: "fehler", modus: "saugen", leistung: "normal" } : { code: 8, text: "in der Station", art: "station", modus: "saugen", leistung: "normal" };
  const quelle = [u => u.origin === SAUGER, a => {
    if (a.methode === "OPTIONS") return { status: 204, kopf: KOPF, text: "" };
    if (a.kopf["x-castle-pass"] !== LP) return { status: 401, kopf: KOPF, json: { error: "Passwort falsch" } };
    if (a.url.pathname === "/status") return { status: 200, kopf: KOPF, json: { eingerichtet: true, stand: uhr, erreichbar: true, online: true, verloren: false, gesperrtBis: null, zustand, akku: 72,
      laedt: false, fehler, hinweise: [], lauf: null, letzte: { ende: uhr - 26 * STD, dauer: 2400, flaeche: 48 }, raeume: [{ id: 16, name: "Wohnzimmer" }, { id: 17, name: "Küche" }], wartung: [],
      automatik: { an: false, ab: "09:00", raeume: [], nurNachTag: true, geplant: null, ruht: null, laeuft: false }, planT: null, planNaechstes: null, konto: "a…@e….com" } };
    return { status: 404, kopf: KOPF, json: { error: "unbekannt" } };
  }];
  return { quellen: [datei("sauger", { url: SAUGER }), quelle], speicher: { lichtPass: JSON.stringify(LP) }, warte: ["#zuhause-s .sa-k"] };
}
// Haushaltsaufgaben (Lichtdienst /kater): n fällige (seit einem Tag überfällig), dazu eine, die noch Zeit hat
const NAMEN = ["Bad putzen", "Blumen gießen", "Staubsaugen Flur", "Fenster putzen", "Kühlschrank auswischen"];   // erfunden
export const aufgaben = (uhr, n) => [...NAMEN.slice(0, n).map((name, i) => ({ id: (i + 1).toString(16).padStart(12, "0"), name, tage: 7, wer: "", dran: null, zuletzt: uhr - 8 * TAG, hinweis: "", link: "" })),
  { id: "00000000000f", name: "Altglas wegbringen", tage: 14, wer: "", dran: null, zuletzt: uhr - TAG, hinweis: "", link: "" }];

/* ---------- Werkzeuge ---------- */
// frei unter einem Kasten (Robby-Fehler unter der Karte, Aufgaben abends unter Futter/Klo): der oberste Punkt der Figur 6 px (3–10)
// unter dessen Rand, der Anker zwischen den Rändern von „quer“ (sonst des Kastens)
export const unterKasten = (s, wahl, quer = wahl) => s.js((w, qu) => {
  const g = [...document.querySelectorAll("#kz .kzg:not(.ab)")].find(x => !/^(frei|vorfreude)/.test(x.dataset.stelle || "")), e = document.querySelector(w), k = document.querySelector(qu);
  if (!g || !e || !k) return "fehlt: " + (g ? w : "Katzinger");
  const r = e.getBoundingClientRect(), b = k.getBoundingClientRect(), a = g.getBoundingClientRect(), z = Math.round;
  const o = Math.min(...[...g.querySelectorAll("svg.kz :is(path,circle,rect,text)")].filter(x => !x.closest("clipPath,defs")).map(x => x.getBoundingClientRect()).filter(x => x.width || x.height).map(x => x.top));
  return o >= r.bottom + 3 && o <= r.bottom + 10 && a.left > b.left && a.left < b.right ? "ok" : `oben ${z(o)}, Anker ${z(a.left)} – ${w} …${z(r.bottom)}, ${qu} ${z(b.left)}…${z(b.right)}`;
}, wahl, quer);
// Anzahl der fälligen Aufgaben, die „Heute“ als eigene Zeile zeigt
const hhZeilen = s => s.js(() => lageJetzt().zeitleiste.filter(x => x.hh).length);

export default async function (p) {
  const U = p.UHR, F = am(2027, 1, 13, 7, 10);   // Mittwoch, 13.1.2027, 10:30 Uhr bzw. 7:10 Uhr (morgens im S4-Fenster)
  const MORGEN = { uhr: F, speicher: { regeln: { sieAb: "06:30", sieBis: "08:30" } } };   // erfundene Zeiten, auf dem Gerät gemerkt: die S4 steht groß im Fokus
  const mit = (...teile) => ({ quellen: teile.flatMap(t => t.quellen || []), speicher: Object.assign({}, ...teile.map(t => t.speicher || {})), warte: teile.flatMap(t => t.warte || []),
    ...Object.assign({}, ...teile.map(t => t.uhr ? { uhr: t.uhr } : {})), ...(teile.some(t => t.welt) ? { welt: Object.assign({}, ...teile.map(t => t.welt || {})) } : {}) });
  const q = (...quellen) => ({ quellen });
  const rot = (uhr = U) => ({ welt: { warnungen: [warnung(uhr)] }, warte: ["#warnung"] });
  // Seite öffnen und warten, bis Katzinger steht (mit Warnungen: 6 s weiter, bis sie da sind)
  const blick = async ({ quellen = [], speicher = {}, uhr = U, breite = 1180, hoehe = 820, warte = [], welt } = {}) => {
    const s = await p.seite({ uhr, breite, hoehe, quellen, speicher, welt });
    if (welt) await s.zeit(6 * SEK);
    await bereit(s); await sichtbar(s, ...warte);
    return s;
  };
  // eine Variante: erscheint an der Stelle, am erwarteten Platz, verdeckt nichts, steht ganz im Bild – an der Wand und in weiteren
  // Größen; art: wie bei platz() oder „unter“ (unterKasten), je Größe abweichend als { "B×H": art oder [art, Kasten] }; wer innen sitzt,
  // ganz darin
  const variante = async (name, o, soll, wo, art = "kante", groessen = [[820, 1180], [1024, 768]]) => {
    const s = await blick(o), stelle = soll.split(" ")[0];
    for (const [b, h] of [[1180, 820], ...groessen]) {
      if (b !== 1180) { await s.groesse(b, h); await neu(s); }
      const [ar, kasten = wo] = [].concat(typeof art === "string" ? art : art[`${b}×${h}`] || "kante");
      p.eq(`${name} (${b}×${h}): Figur`, await an(s, stelle), soll); await sichtbar(s);
      p.eq(`${name} (${b}×${h}): Platz (${ar})`, ar === "unter" ? await unterKasten(s, kasten) : await platz(s, kasten, ar), "ok");
      if (ar === "innen") p.eq(`${name} (${b}×${h}): ganz in ${kasten}, Körper ohne Ausschnitte`, await drin(s, kasten), "ok");
      p.eq(`${name} (${b}×${h}): verdeckt nichts, ganz im Bild`, await verdeckt(s), []);
    }
    return s;
  };

  // ---------- Störung: rotes Unwetterband (tagsüber, ohne S4-Störung) – blaue Rundumleuchte auf dem Kopf; steht auf „Heute“
  let s = await variante("Störung: Unwetter (rot)", rot(), "stoerung [p-sitz s-stoerung]", "#heute", { "820×1180": "innen" });
  p.eq("Störung: das rote Band steht da", [await s.sichtbar("#warnung"), await s.js(() => document.querySelector("#warnung").classList.contains("rot"))], [true, true]);
  p.eq("Störung: Rundumleuchte mitten auf dem Kopf (blaue Kuppel, dunkler Sockel), Strahlen links und rechts, kein Kopfschmuck des Tages",
    await s.js(() => { const g = document.querySelector('#kz .kzg[data-stelle="stoerung"]'), k = g?.querySelector('svg.kz .kuppel[fill="#3d8bff"]'), f = g?.querySelector("svg.kz .fig");
      if (!k || !f) return "fehlt";
      const kr = k.getBoundingClientRect(), fr = f.getBoundingClientRect(), mitte = (kr.left + kr.right) / 2;
      return [Math.abs(mitte - (fr.left + fr.right) / 2) < fr.width * 0.15, kr.bottom < fr.top + fr.height * 0.4, !!g.querySelector('svg.kz rect[fill="#16203a"]'),
        g.querySelectorAll(".blau path").length, g.querySelector(".blau").getAttribute("stroke"), g.querySelectorAll(".deko").length]; }),
    [true, true, true, 2, "#3d8bff", 0]);
  p.eq("Störung: die Strahlen blinken, links und rechts im Wechsel", [await bewegt(s, ".blau path"),
    await s.js(() => [...document.querySelectorAll('#kz .kzg:not(.ab)[data-stelle="stoerung"] .blau path')].map(e => getComputedStyle(e).animationDelay))], [["kz-blau"], ["0s", "-0.45s"]]);
  p.wahr("Durchlauf bleibt schnell (kzBald.ms unter 40 ms)", (await s.js(() => window.kzBald.ms)) < 40);
  await s.tippe("#warnung .warn-ok"); await neu(s);
  p.eq("Warnung quittiert: kein Band, keine Störung mehr", [await s.sichtbar("#warnung"), /^stoerung/.test(await kz(s) || "")], [false, false]);
  await s.zu();
  // dabei rückt „Heute“ hoch: Er malt sich in bzw. auf dem Kasten weg, nicht an der alten Stelle in der Luft
  const imKasten = (ab, stelle = "stoerung") => s.js((ab, st) => { const g = document.querySelector(`#kz .kzg${ab ? ".ab" : ":not(.ab)"}[data-stelle="${st}"]`), h = document.querySelector("#heute").getBoundingClientRect(), r = g?.getBoundingClientRect();
    if (g && !ab) g._seit = -1e4;   // steht schon länger da – wer noch gezeichnet wird, blendet immer nur aus
    return g ? { platz: [r.left - h.left, r.top - h.top].map(Math.round), malt: g.classList.contains("malt"), oben: h.top } : null; }, ab, stelle);
  for (const [b, h, wo] of [[1180, 820, "auf „Heute“"], [820, 1180, "in „Heute“"]]) {
    s = await blick({ ...rot(), breite: b, hoehe: h }); const vor = await imKasten(false);
    await s.tippe("#warnung .warn-ok"); await neu(s); const nach = await imKasten(true);
    p.eq(`Störung ${wo}, quittiert: Der Kasten rückt hoch, er geht mit und malt sich dort weg`, [nach?.platz, nach?.malt, vor.oben - nach?.oben > 60], [vor.platz, true, true]);
    await s.zeit(2 * SEK); p.eq(`Störung ${wo}, quittiert: danach ist er fort`, await imKasten(true), null); await s.zu();
  }
  // im Dezember: die Rundumleuchte ist sein eigener Kopfschmuck – keine Weihnachtsmütze darunter
  { const D = am(2026, 12, 9); s = await blick(mit({ uhr: D }, rot(D)));
    p.eq("Störung im Dezember: Rundumleuchte statt Mütze", [await an(s, "stoerung"), await schmuck(s)], ["stoerung [p-sitz s-stoerung]", []]); await s.zu(); }
  // S4 gestört nur durch eine Meldung (alle Züge pünktlich, kein Band): Fokus „S4 gestört“ morgens im Fenster – im Hochformat ist
  // die Mitte schmal, die Abfahrten stehen knapp über „Heute“: dort sitzt er unten rechts darin
  s = await variante("Störung: S4 gestört (Meldung)", mit(MORGEN, q(...mvg([fahrt(F, 6), fahrt(F, 16), fahrt(F, 26)], [meldung(F)]))), "stoerung [p-sitz s-stoerung]", "#heute", { "820×1180": "innen" });
  p.eq("S4 gestört: rotes Label im Fokus, kein Band", [await s.js(() => document.querySelector("#fokus .lab.rot")?.textContent), await s.sichtbar("#warnung")],
    ["S4 gestört · Weichenstörung in Pasing", false]);
  await s.zu();
  // dieselbe Lage ohne Meldung: kein Anlass
  s = await blick(mit(MORGEN, q(...mvg([fahrt(F, 6), fahrt(F, 16), fahrt(F, 26)]))));
  p.eq("S4 pünktlich, ohne Meldung: keine Störung", /^stoerung/.test(await kz(s) || ""), false); await s.zu();
  // orange Warnung (markant): steht als Hinweis unter der Uhr – Katzinger hängt daran, keine Rundumleuchte
  s = await blick({ welt: { warnungen: [warnung(U, "moderate")] }, warte: ["#wx-hinweis"] });
  p.eq("orange Warnung: kein Band, Hinweis – keine Störung", [await s.sichtbar("#warnung"), await an(s, "hinweis")], [false, "hinweis [p-haeng s-bang]"]);
  await imKasten(false, "hinweis"); await s.tippe("#wx-hinweis .warn-ok"); await neu(s);
  p.eq("Hinweis quittiert: Sein Kasten ist weg, er blendet nur schnell aus", (await imKasten(true, "hinweis"))?.malt, false); await s.zu();

  // ---------- Robby-Fehler: Band „Saugroboter: …“ und Karte „Robby · Fehler“ – über der Karte ist kein Platz (Futter/Klo), er steht frei darunter
  s = await variante("Robby-Fehler", mit(licht(U), sauger(U)), "robbyfehler [p-sitz s-ratlos]", "#zuhause-s .sa-k", "unter");
  p.eq("Robby-Fehler: Band und Karte zeigen den Fehler", [await s.sichtbar("#sa-band"), await s.js(() => !!document.querySelector("#zuhause-s .sa-k")?.classList.contains("err"))], [true, true]);
  p.eq("Robby-Fehler: Pfote kratzt, Fragezeichen pulsen", [await bewegt(s, ".kratz"), await bewegt(s, ".frage text")], [["kz-kratz"], ["kz-puls"]]);
  // jeder Auslöser für sich: nur die Karte im Fehler (Band weg), nur das Band (Karte ohne Fehler), keins von beiden
  const allein = async (band, karte) => { await s.js((b, k) => { const e = document.querySelector("#sa-band"); if (e) e.hidden = !b; document.querySelector("#zuhause-s .sa-k")?.classList.toggle("err", k); window.kzBald();
    return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))); }, band, karte); return /^robbyfehler/.test(await kz(s) || ""); };
  p.eq("Robby-Fehler: Band allein, Karte allein, keins", [await allein(false, true), await allein(true, false), await allein(false, false)], [true, true, false]);
  await s.zu();
  s = await blick(mit(licht(U), sauger(U, null)));
  p.eq("Robby in der Station: kein Robby-Fehler", [await s.sichtbar("#sa-band"), /^robbyfehler/.test(await kz(s) || "")], [false, false]); await s.zu();

  // ---------- viele Aufgaben: ab 3 fälligen (wie „Heute“ sie zählt) sitzt er mit Staubwedel auf „Heute“; 2 reichen nicht
  s = await blick(licht(U, { haushalt: aufgaben(U, 2) }));
  p.eq("2 Aufgaben fällig: Heute zeigt 2, kein Staubwedel", [await hhZeilen(s), await an(s, "ruhe-h")], [2, "ruhe-h [p-sitz s-ruhig]"]); await s.zu();
  s = await variante("3 Aufgaben fällig", licht(U, { haushalt: aufgaben(U, 3) }), "aufgaben [p-sitz s-wedel]", "#heute", { "820×1180": ["unter", "#zuhause-pet"] });
  p.eq("3 Aufgaben: Heute zeigt 3", await hhZeilen(s), 3);
  p.eq("Aufgaben: Staubwedel wedelt, Staub atmet", [await bewegt(s, ".wedel"), await bewegt(s, ".staub circle")], [["kz-wedel"], ["kz-dampf"]]);
  // weniger Bewegung gewünscht: alles steht still
  await s.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  p.eq("weniger Bewegung: Wedel, Staub und Auftritt stehen still", [await bewegt(s, ".wedel"), await bewegt(s, ".staub circle"), await bewegt(s, ".pfote")], [["none"], ["none"], ["none"]]);
  await s.zu();

  // ---------- Reihenfolge: 2 S4 verspätet · 3 Störung · 4 Futter · 7 Besuch · 8 Robby-Fehler · 10 Gewitter · 14 Selbsttest · 15 Aufgaben · 16 Hitze
  const A3 = { haushalt: aufgaben(U, 3) };
  for (const [name, o, soll] of [
    ["S4 verspätet vor Störung (S4 gestört, ein Zug +3)", mit(MORGEN, q(...mvg([fahrt(F, 6, { delayInMinutes: 3 }), fahrt(F, 16), fahrt(F, 26)], [meldung(F)]))), "spaet [p-sitz s-genervt]"],
    ["Störung vor Futter", mit(licht(U, { futter: 25, klo: 26 }), rot()), "stoerung [p-sitz s-stoerung]"],
    ["Besuch vor Robby-Fehler", mit(licht(U), sauger(U), { speicher: { besuch: true } }), "besuch [p-sitz s-besuch]"],
    ["Robby-Fehler vor Gewitter und Aufgaben", mit(licht(U, A3), sauger(U), q(wetterMit(U, { weather_code: 95 }))), "robbyfehler [p-sitz s-ratlos]"],
    ["Selbsttest vor Aufgaben", mit(licht(U, A3), q(selbstRot(U))), "lupe [p-lupe s-lupe]"],
    ["Aufgaben vor Hitze", mit(licht(U, A3), q(wetterMit(U, { temperature_2m: 30 }))), "aufgaben [p-sitz s-wedel]"],
  ]) {
    s = await blick(o);
    p.eq("Reihenfolge: " + name, await an(s, soll.split(" ")[0]), soll);
    await s.zu();
  }

  // ---------- gemeinsamer freier Tag (die zwei Katzen sitzen da): Katzinger kommt trotzdem, wenn etwas los ist
  const h = berlinTag(U), mo = tagPlus(h, -((new Date(h + "T12:00:00Z").getUTCDay() + 6) % 7)), wt = (new Date(h + "T12:00:00Z").getUTCDay() + 6) % 7 + 1;
  const d = speicher({ uhr: U, privat: dienste(U, [[0, "O"], [1, ...FRUEH]], { regeln: {} }), eigen: eigen(U, { [mo]: { [wt]: "F" } }) });
  const la = licht(U, A3);
  s = await p.seite({ uhr: U, quellen: [...d.quellen, ...la.quellen], speicher: { ...angemeldet(), ...la.speicher } });
  await s.warte(() => document.querySelector("#kz .kzg:not(.ab) .kzw + .kzw") && document.querySelector("#werwo")?.children.length, { frist: 15000, was: "Katzenpaar" }).catch(() => {});
  await bereit(s); await sichtbar(s, ...la.warte);
  p.eq("beide frei, 3 Aufgaben fällig: die zwei Katzen und Katzinger mit Staubwedel, nichts verdeckt",
    [/^frei/.test(await paarFig(s) || ""), await an(s, "aufgaben"), await verdeckt(s)], [true, "aufgaben [p-sitz s-wedel]", []]);
  await s.zu();
}
