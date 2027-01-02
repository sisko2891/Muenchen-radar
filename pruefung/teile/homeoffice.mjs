// Homeoffice-Auswahl und Namen im geschützten Speicher (js/app/homeoffice.js, dienst.js): seltene Wege – PIN gewechselt (die Auswahl ist
// noch mit der alten verschlüsselt), Speicher beim Start nicht erreichbar (Ablage auf dem Gerät), gesperrt, leer oder mit Unsinn,
// PIN wird mitten im Lesen bzw. Speichern ungültig. Die üblichen Wege prüft dienst.mjs. Alle Daten sind erfunden.
import { berlinTag, tagPlus } from "../welt.mjs";
import { PIN, speicher, dienste, angemeldet, offen, lager, zugangMerker, verschluesseln, entschluesseln, FRUEH, SPAET } from "./dienst.mjs";

const MIN = 60e3, ALT = "pin-alt-0000", NAMEN = { du: "Alex", sie: "Kim" };

export default async function (p) {
  const U = p.UHR, H = berlinTag(U), T = n => tagPlus(H, n), MO = T(-2);   // p.UHR: Mittwoch, 10:30 Uhr
  const plan = dienste(U, [[0, ...FRUEH], [1, ...SPAET], [3, ...FRUEH]]), wahl = { v: 1, wochen: { [MO]: { 4: "H", 5: "B" } }, geaendert: U - 3600e3, namen: NAMEN };
  const welt = (o = {}) => { const d = speicher({ uhr: U, privat: plan, ...o }); return d; };
  const auf = async (d, mehr = {}) => { const s = await p.seite({ hash: "dienst", quellen: d.quellen, speicher: angemeldet(), fehlerErlaubt: false, ...mehr }); return s; };
  const da = s => s.warte(() => document.querySelector("#ho-wahl .wahl"), { frist: 15000, was: "Auswahl" });
  const gewaehlt = s => s.js(() => [...document.querySelectorAll('#ho-wahl button[aria-pressed="true"]')].map(b => b.dataset.ho).filter(x => !x.endsWith("|U")));
  const namen = s => s.js(() => ["#namen-du", "#namen-sie"].map(w => document.querySelector(w).value));
  const hinweis = s => s.js(() => { const e = document.querySelector("#ho-wahl .ab-fehler, #ho-wahl .ho-st.err"); return e ? e.textContent : ""; });
  const eigen = d => d.gesehen.filter(x => x.pfad === "/eigen/privat").map(x => x.methode);
  const nur = (was, antwort) => a => a.url.pathname === "/eigen/privat" && (was === "*" || a.methode === was) ? antwort : undefined;   // nur diese Anfrage stören
  const ablageAlt = (klar, geheim) => JSON.stringify({ stand: U - 2 * 3600e3, daten: verschluesseln(klar, geheim, { pad: 1024 }) });

  // ---------- PIN gewechselt: Die Auswahl passt nur zur alten PIN – nach der Eingabe der neuen ist sie wieder da und neu verschlüsselt
  {
    const d = welt(); d.eigenSetzen(wahl, ALT);
    const s = await auf(d, { speicher: { privatPin: JSON.stringify(ALT), zugang: { privat: zugangMerker(ALT, "privat") } } });
    await s.warte(() => !document.querySelector("#pin-form").hidden, { frist: 15000, was: "PIN-Feld" });
    p.eq("alte PIN: keine Auswahl, keine Namen", [await gewaehlt(s), eigen(d)], [[], []]);
    await s.schreibe("#pin-input", PIN); await s.tippe("#pin-form button"); await offen(s); await da(s);
    await s.warte(() => document.querySelector('#ho-wahl [aria-pressed="true"]'), { was: "Auswahl" });
    p.eq("neue PIN: Auswahl und Namen sind wieder da, ohne Hinweis", [await gewaehlt(s), await namen(s), await hinweis(s)], [[T(1) + "|H", T(2) + "|B"], ["Alex", "Kim"], ""]);
    for (let i = 0; i < 300 && !d.schreibt.length; i++) { await s.zeit(200); await new Promise(r => setTimeout(r, 10)); }
    await s.ruhe();
    const k = d.eigenKlar.at(-1);
    p.eq("… und liegt jetzt mit der neuen PIN im Speicher", [d.schreibt.length, k?.wochen, k?.namen, (await lager(s)).privatPin], [1, { [MO]: { 4: "H", 5: "B" } }, NAMEN, JSON.stringify(PIN)]);
    p.eq("… auch auf dem Gerät", entschluesseln(JSON.parse((await lager(s))["ablage:eigen"]).daten, PIN)?.wochen, { [MO]: { 4: "H", 5: "B" } });
    await s.zu();
    // ein zweites Gerät mit der neuen PIN liest sie ohne Umweg
    const t = await auf(d); await offen(t); await da(t); await t.warte(() => document.querySelector('#ho-wahl [aria-pressed="true"]'), { was: "Auswahl" });
    p.eq("zweites Gerät: gleiche Auswahl, schreibt nichts", [await gewaehlt(t), await namen(t), d.schreibt.length], [[T(1) + "|H", T(2) + "|B"], ["Alex", "Kim"], 1]);
    await t.zu();
  }

  // ---------- Speicher beim Start nicht erreichbar: die Ablage vom Gerät gilt; passt sie nicht zur PIN, bleibt die Auswahl leer
  {
    const d = welt(); d.eigenSetzen(wahl); d.stoer = nur("*", "aus");
    const s = await auf(d, { speicher: { ...angemeldet(), "ablage:eigen": ablageAlt(wahl, PIN) }, fehlerErlaubt: true });
    await offen(s); await da(s); await s.warte(() => document.querySelector('#ho-wahl [aria-pressed="true"]'), { was: "Auswahl vom Gerät" });
    p.eq("ohne Verbindung: Auswahl und Namen vom Gerät, mit Hinweis", [await gewaehlt(s), await namen(s), await hinweis(s)], [[T(1) + "|H", T(2) + "|B"], ["Alex", "Kim"], "Homeoffice-Auswahl gerade nicht abrufbar"]);
    await s.zu();
    const t = await auf(d, { speicher: { ...angemeldet(), "ablage:eigen": ablageAlt(wahl, ALT) }, fehlerErlaubt: true });
    await offen(t); await t.ruhe(); await t.zeit(500);
    p.eq("… Ablage passt nicht zur PIN: nichts gewählt", [await gewaehlt(t), await namen(t)], [[], ["", ""]]);
    await t.zu();
  }

  // ---------- Speicher antwortet, aber nicht wie erwartet: Meldung, vorhandene Ablage bleibt
  for (const [name, antwort, soll] of [
    ["gesperrt", { status: 429, json: { error: "gesperrt", bis: U + 15 * MIN } }, "Speicher gesperrt (zu viele Fehlversuche) – später erneut"],
    ["noch leer", { status: 404, json: { error: "leer" } }, "Noch keine Dienste im Speicher"],
    ["Unsinn statt Stand", { status: 200, json: { stand: "gestern", daten: null } }, "Homeoffice-Auswahl gerade nicht abrufbar"],
    ["Unsinn statt Hülle", { status: 200, json: { stand: U, daten: { salt: 5 } } }, "Homeoffice-Auswahl gerade nicht abrufbar"],
    ["kein JSON", { status: 200, text: "<html>" }, "Homeoffice-Auswahl gerade nicht abrufbar"],
  ]) {
    const d = welt(); d.eigenSetzen(wahl); d.stoer = nur("GET", { kopf: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, ...antwort });
    const s = await auf(d, { speicher: { ...angemeldet(), "ablage:eigen": ablageAlt(wahl, PIN) }, fehlerErlaubt: true });
    await offen(s); await da(s); await s.warte(() => document.querySelector("#ho-wahl .ho-st.err"), { was: "Meldung" });
    p.eq(`${name}: Meldung, Auswahl vom Gerät`, [await hinweis(s), await gewaehlt(s), d.schreibt.length], [soll, [T(1) + "|H", T(2) + "|B"], 0]);
    await s.zu();
  }

  // ---------- PIN wird ungültig, während die Auswahl gelesen bzw. gespeichert wird: PIN-Feld, nichts Privates bleibt stehen
  const gesperrt = s => s.js(() => ({ feld: !document.querySelector("#pin-form").hidden, dienste: document.querySelector("#dn-inhalt").children.length, wahl: document.querySelectorAll("#ho-wahl .wahl").length, klar: typeof privData !== "undefined" && privData !== null,
    ablage: ["ablage:privat", "ablage:eigen"].some(k => localStorage.getItem(k) && localStorage.getItem(k) !== "null"), namen: document.querySelector("#namen-du").value + document.querySelector("#namen-sie").value }));
  const ZU = { feld: true, dienste: 0, wahl: 0, klar: false, ablage: false, namen: "" }, FALSCH = { status: 401, json: { error: "Zugang falsch", rest: 4 }, kopf: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } };
  {
    const d = welt(); d.eigenSetzen(wahl); d.stoer = nur("GET", FALSCH);
    const s = await auf(d, { fehlerErlaubt: true });
    await s.warte(() => !document.querySelector("#pin-form").hidden && privData === null, { frist: 15000, was: "PIN-Feld" }); await s.ruhe();
    p.eq("beim Lesen: gesperrt, alles weg", await gesperrt(s), ZU);
    await s.zu();
  }
  {
    const d = welt(); d.eigenSetzen(wahl);
    const s = await auf(d, { fehlerErlaubt: true }); await offen(s); await da(s); await s.warte(() => document.querySelector('#ho-wahl [aria-pressed="true"]'), { was: "Auswahl" });
    d.stoer = nur("PUT", FALSCH);
    await s.tippe(`#ho-wahl button[data-ho="${T(2)}|H"]`); await s.zeit(1600);
    await s.warte(() => !document.querySelector("#pin-form").hidden && privData === null, { frist: 15000, was: "PIN-Feld" }); await s.ruhe();
    p.eq("beim Speichern: gesperrt, alles weg, Meldung", [await gesperrt(s), await s.text("#toast-t")], [ZU, "PIN passt nicht mehr – bitte neu eingeben"]);
    await s.zu();
  }
}
