// Prüft Stellen, die sonst kein Teil erreicht: verspätete S4, die die MVG nicht mehr liefert, Störung der Stammstrecke, Nachtanzeige
// mit S4 und offenem Fenster, neue Fassung trotz altem Zwischenspeicher (genau einmal neu laden), Browser ohne AbortSignal.timeout,
// Aufgaben-Link mit mehreren Aufgaben, Grenzen und Fehlschläge im Haushalt, Heizung in der Fenster-Pause, viele Termine an einem
// Tag, abgelehntes Kalender-Passwort, Statistik ohne Echtzeit, Texte für Dauerregen und lange fehlende Warnungen. Alle Daten erfunden.
import { datei } from "../welt.mjs";
import { BASIS, WURZEL } from "../browser.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fahrt, mvg, dbKey } from "./s4.mjs";
import { heizung, raum, H, HP, sp, gesendet } from "./steuern.mjs";
import { licht, L, LP } from "./haushalt.mjs";
import { speicher, dienste, termine, angemeldet, offen, FRUEH, KAL_PASS } from "./dienst.mjs";

const MIN = 60e3, STD = 3600e3, TAG = 864e5;
const t = async (s, wahl) => (await s.text(wahl) ?? "").replace(/\s+/g, " ").trim();
const toast = s => s.js(() => { const e = document.querySelector("#toast"); return e && !e.hidden ? document.querySelector("#toast-t").textContent.replace(/\s+/g, " ") : ""; });
const abZeilen = s => s.js(() => [...document.querySelectorAll("#deps .dep")].map(e => e.innerText.replace(/\s+/g, " ").trim()));

// ---------- S4
async function s4(p) {
  const u = p.UHR;
  // die MVG liefert Fahrten ohne Echtzeit nur bis zur Planzeit; die DB kennt eine davon mit +14 min: Sie bleibt stehen, bis sie fährt
  const alle = [fahrt(u, 3, { realtime: false }), fahrt(u, 23, { realtime: false }), fahrt(u, 43, { realtime: false })];
  let s;
  const ab = async () => { const j = s ? await s.jetzt().catch(() => u) : u; return alle.filter(d => d.plannedDepartureTime > j); };
  const stand = async () => ({ z: s ? await s.jetzt().catch(() => u) : u, k: { [dbKey(u + 3 * MIN)]: { d: 14 * MIN }, [dbKey(u + 23 * MIN)]: { d: 0 } } });
  s = await p.seite({ hash: "s4", quellen: [[x => x.pathname === "/s4/db", stand], datei("daten", { url: "https://katzingers-daten.katzingers-castle.workers.dev" }), [/\/s4$/, { status: 502, json: { error: "gerade nicht" } }], ...mvg(ab)] });
  await s.warte(() => document.querySelector("#deps")?.textContent.includes("DB"), { was: "Stand der DB" });
  const weiter = async min => { for (let i = 0; i < min; i++) { await s.taste("Shift"); await s.zeit(MIN); } };
  p.eq("S4 ohne Echtzeit der MVG, laut DB +14", (await abZeilen(s))[0], "S4 Ebersberg laut DB · Gl. 2 17 min +14 · plan 10:33 · DB".replace("laut DB · ", ""));
  await weiter(10);
  p.eq("10 min später (die MVG liefert sie nicht mehr): steht noch da", [(await abZeilen(s))[0], await s.js(() => [depsRoh.length, deps.length])], ["S4 Ebersberg Gl. 2 7 min +14 · plan 10:33 · DB", [2, 3]]);
  await weiter(9);
  p.eq("abgefahren: weg, die nächste steht oben", [(await abZeilen(s))[0], await s.js(() => deps.length)], ["S4 Ebersberg Gl. 2 4 min 10:53 · DB", 2]);
  // Hinweis im Abfahrtskasten, direkt gerechnet: gesperrt (rot), Störung (gelb), aufgehobene Sperrung (gelb), anderswo (nichts)
  p.eq("Stammstrecke: gesperrt rot, Störung gelb, Sperrung aufgehoben gelb, Außenast nichts", await s.js(() => {
    const j = Date.now(), m = (title, description = "") => ({ title, description, type: "INCIDENT", validFrom: j - 6e5, validTo: j + 36e5, publication: j, lines: ["S1", "S2", "S3", "S4", "S6"].map(label => ({ label, transportType: "SBAHN" })) });
    const alt = msgs, altOk = msgsOk; msgsOk = j;
    const r = [["Stammstrecke gesperrt zwischen Pasing und Ostbahnhof"], ["Stammstrecke: Verzögerungen wegen einer Signalstörung"], ["Stammstrecke: Signalstörung", "Die Sperrung ist aufgehoben."]]
      .map(x => { msgs = [m(...x)]; const a = depAlarm(); return a && [a.l, a.t, a.s === x[0]]; });
    msgs = [{ ...m("S4: Signalstörung in Grafrath"), lines: [{ label: "S4", transportType: "SBAHN" }] }]; r.push(depAlarm());
    msgs = alt; msgsOk = altOk; return r; }),
    [["rot", "Stammstrecke gesperrt", true], ["gelb", "Störung auf der Stammstrecke", true], ["gelb", "Störung auf der Stammstrecke", true], null]);
  // geplante Meldungen ohne Zeitabschnitte (nur validFrom): die frühere zuerst
  p.eq("geplante Meldungen: nach Beginn sortiert, auch ohne Zeitabschnitte", await s.js(() => {
    const j = Date.now(), m = (title, tage, mit) => ({ title, description: "", type: "SCHEDULE_CHANGE", publication: j, validFrom: j + tage * 864e5, validTo: j + (tage + 1) * 864e5, lines: [{ label: "S4", transportType: "SBAHN" }], ...(mit ? { incidentDurations: [{ from: j + mit * 864e5, to: j + (mit + 1) * 864e5 }] } : {}) });
    msgs = [m("S4: Bauarbeiten in Laim C", 9), m("S4: Bauarbeiten in Laim A", 20, 2), m("S4: Bauarbeiten in Laim B", 5)]; renderMsgs();
    return [...document.querySelectorAll("#msgs summary")].map(e => e.textContent.trim().slice(-1)); }), ["A", "B", "C"]);
  await s.zu();

  // Statistik: eine Woche ganz ohne Echtzeit (nicht hochzurechnen), keine Ausfälle, Zähler gerade nicht erreichbar
  s = await p.seite({ hash: "s4" });
  const stat = await s.js(j => {
    s4Daten = { stand: j, seit: "2026-12-01", soll: { version: "20270104" }, z: { 30: { n: 200, kurz: 0, v: { oe: 40, mg: 10, mgMin: 60, og: 0, aus: 0 }, top: [], ausfaelle: [] } } };
    s4Zeit = "30"; s4Geholt = j; s4Fehler = "Dienst nicht erreichbar"; s4Zeigen();
    const q = w => [...document.querySelectorAll("#s4-inhalt " + w)].map(e => e.innerText.replace(/\s+/g, " ").trim());
    const r = [q(".s4-vt")[0], q(".s4-al"), /Statistik gerade nicht abrufbar \(Dienst nicht erreichbar\)/.test(q(".s4-f").join())];
    s4Info = true; s4Zeigen(); r.push(/Stand 04\.01\.2027/.test(q(".s4-info-t").join()), /nicht abrufbar/.test(q(".s4-f").join())); return r;
  }, p.UHR);
  p.eq("Statistik: Zeile „ohne Echtzeit“, keine Ausfälle, Hinweis auf den alten Stand – auch hinter dem Info-Knopf", stat,
    ["pünktlichunter 5 min 150 75,0 % ab 5 min, mit GrundØ +6 min 10 5,0 % ab 5 min, ohne Grund 0 0,0 % ausgefallen 0 0,0 % ohne EchtzeitVerspätung unbekannt 40 20,0 %", ["Keine Ausfälle in diesem Zeitraum."], true, true, true]);
  await s.zu();
}

// ---------- Nachtanzeige: nächste S4 mit Verspätung, endet vorher, Ersatzverkehr; Fenster seit über einer Stunde offen
async function nacht(p) {
  const uhr = p.UHR + 11 * STD + 50 * MIN;                                // Mittwoch 22:20 Uhr; Nacht laut (erfundenen) Regeln ab 22:15
  const d = speicher({ uhr, privat: dienste(uhr, [[0, ...FRUEH], [1, ...FRUEH], [2, "O"]]) });
  const h = heizung([raum(1, "Bad", { ist: 17.2, fenster: true, fensterOffen: true, fensterSeit: uhr - 95 * MIN }), raum(2, "Flur", { ist: 19, fenster: false, fensterOffen: true, fensterSeit: uhr - 20 * MIN })], {}); h.t = uhr;
  let ab = [fahrt(uhr, 9, { destination: "Geltendorf" }), fahrt(uhr, 12, { delayInMinutes: 6 })];
  const s = await p.seite({ uhr, quellen: [...d.quellen, datei("heizung", { url: H }), h.quelle, ...mvg(() => ab)], speicher: { ...angemeldet(), heizungPass: sp(HP) } }); h.s = s;
  await s.warte(() => !document.querySelector("#night").hidden && /FENSTER OFFEN/i.test(document.querySelector("#nt-rows").textContent), { frist: 15000, was: "Nachtanzeige mit Fenster" });
  const reihe = async was => ((await s.js(w => [...document.querySelectorAll("#nt-rows .nt-it")].map(e => [...e.children].map(x => x.textContent.replace(/\s+/g, " ").trim()).join(" | ")).find(x => x.startsWith(w)), was)) ?? null);
  p.eq("Nacht: nächste S4 Richtung Innenstadt mit Verspätung", await reihe("S4"), "S4 → Innenstadt | 22:38 | in 18 min · +6");
  p.eq("Nacht: Fenster offen seit 1 h 35 – Räume, längster zuerst; ohne Meldung des Thermostats mit Fragezeichen", await reihe("Fenster"), "Fenster offen | Bad, Flur? | seit 1 h 35 · draußen 4°");
  ab = [fahrt(uhr, 12, { destination: "Pasing" })]; await s.zeit(2.5 * MIN);
  p.eq("Nacht: S4 endet vorher", await reihe("S4"), "S4 → Innenstadt | 22:32 | in 9 min · nur bis Pasing");
  ab = [fahrt(uhr, 30, { sev: true })]; await s.zeit(2.5 * MIN);
  p.eq("Nacht: Ersatzverkehr", await reihe("S4"), "S4 → Innenstadt | 22:50 | in 25 min · Ersatzverkehr");
  h.raeume.forEach(r => { r.fensterOffen = false; r.fensterSeit = null; }); await s.zeit(6 * MIN);
  p.eq("Nacht: Fenster zu – Zeile weg", await reihe("Fenster"), null);
  await s.zu();
}

// ---------- neue Fassung, obwohl der Browser die Seite aus dem Zwischenspeicher lädt: einmal neu laden, dann Ruhe
async function fassung(p) {
  const roh = readFileSync(join(WURZEL, "index.html"), "utf8");
  const mit = v => ({ status: 200, kopf: { "content-type": "text/html; charset=utf-8" }, text: roh.replace(/src="(js\/[\w.-]+\.js)"/g, `src="$1?v=${v}"`) });
  const start = a => a.methode === "GET" && /document|navigate/.test(a.kopf["sec-fetch-dest"] || a.kopf["sec-fetch-mode"] || "") || !!a.kopf["upgrade-insecure-requests"];
  for (const [name, geladen, laeuft] of [["der Browser lädt danach die neue", n => n > 1 ? "bbbbbbbbbbbb" : "aaaaaaaaaaaa", "bbbbbbbbbbbb"], ["der Browser liefert weiter die alte", () => "aaaaaaaaaaaa", "aaaaaaaaaaaa"]]) {
    let n = 0;                                                            // so oft wurde die Seite selbst geladen
    const s = await p.seite({ quellen: [[u => u.href.split("#")[0] === BASIS, a => start(a) ? mit(geladen(++n)) : mit("bbbbbbbbbbbb")]] });
    const marke = () => s.js(() => /\?v=([0-9a-f]+)/.exec([...document.scripts].map(x => x.src).find(x => /app\.js/.test(x)))[1]);
    p.eq(`neue Fassung (${name}): geladen ist die alte`, [n, await marke()], [1, "aaaaaaaaaaaa"]);
    await s.zeit(110e3);
    p.eq("… erkannt nach 20 s, aber in den ersten 2 min gilt die Seite als bedient", n, 1);
    for (let i = 0; i < 12 && n < 2; i++) { await s.js(() => { setTimeout(() => __uhr.vor(10000), 0); }).catch(() => {}); await new Promise(r => setTimeout(r, 150)); }
    await s.warte(() => document.readyState === "complete" && typeof uebBereit !== "undefined" && uebBereit, { was: "neu geladen" }); await s.ruhe();
    p.eq("… danach von selbst neu geladen", [n, await marke()], [2, laeuft]);
    for (let i = 0; i < 5; i++) await s.zeit(5 * MIN);
    p.eq("… in den nächsten 25 min kein weiteres Mal (keine Schleife)", [n, await marke()], [2, laeuft]);
    await s.zu();
  }
}

// ---------- älterer Browser ohne AbortSignal.timeout: Seite steht, hängende Abrufe enden trotzdem
async function alterBrowser(p) {
  let los = null;
  const s = await p.seite({ quellen: [[/haengt\.json/, () => new Promise(r => { los = () => r("aus"); })]], vorher: () => { AbortSignal.timeout = undefined; } });
  p.wahr("ohne AbortSignal.timeout: Wetter steht", await s.js(() => !!wxRoh && typeof AbortSignal.timeout === "undefined"));
  p.eq("… ein hängender Abruf endet nach dem Zeitlimit", await s.js(async () => { const a = fetchT("data/haengt.json", {}, 5000).then(() => "da", e => e.name); await __uhr.vor(6000); return a; }), "AbortError");
  los?.(); await s.zu();
}

// ---------- Haushalt: Aufgaben-Link, Grenzen, Fehlschläge
async function haushalt(p) {
  const U = p.UHR, hid = n => n.toString(16).padStart(12, "0"), auf = (n, name, o = {}) => ({ id: hid(n), name, tage: 7, wer: "", dran: null, zuletzt: U - 3 * TAG, hinweis: "", link: "", ...o });
  const b64 = x => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const seite = async (d, link, o = {}) => { const s = await p.seite({ hash: "haushalt" + (link ? "=" + link : ""), speicher: { lichtPass: sp(LP) }, ...o, quellen: [datei("licht", { url: L }), d.quelle] }); d.s = s; return s; };
  const neu = s => gesendet(s, L, "/haushalt").map(a => JSON.parse(a.text)).map(b => [b.aktion, b.name]);
  const dreierLink = b64([{ name: "Bad putzen", tage: 7 }, { name: "Balkon fegen", tage: 14, wer: "ab", hinweis: "Besen im Keller" }, { name: "Herd reinigen", tage: 30, link: "https://www.example.com/anleitung" }]);
  for (const [name, scheitert, sendet, meldung] of [["alle gespeichert", 0, 2, "2 Aufgaben übernommen"], ["die zweite scheitert", 2, 2, /^1 von 2 übernommen – /]]) {
    const d = licht({ haushalt: [auf(1, "Bad putzen")] }); let n = 0;
    const s = await seite(d, dreierLink);
    if (scheitert) s.quellen.unshift([u => u.href === L + "/haushalt", a => a.methode === "POST" && ++n === scheitert ? { status: 500, kopf: { "access-control-allow-origin": "https://sisko2891.github.io" }, json: { error: "geht gerade nicht" } } : d.quelle[1](a)]);
    await s.warte(() => !document.querySelector("#sa-frage").hidden, { was: "Rückfrage" });
    p.eq(`Aufgaben-Link, ${name}: Rückfrage nennt beide neuen mit Hinweis und Ziel des Links`, [await t(s, "#sa-frage-t"), await t(s, "#sa-frage-h")],
      ["2 Aufgaben übernehmen?", "Balkon fegen (alle 2 Wochen, mit Hinweis) · Herd reinigen (alle 30 Tage, Link zu www.example.com)"]);
    await s.zeit(1000); await s.tippe("#sa-frage-ja");
    await s.warte(() => !document.querySelector("#toast").hidden && /übernommen/.test(document.querySelector("#toast-t").textContent), { was: "Meldung" });
    const m = await toast(s);
    p.eq("… gesendet und gemeldet", [neu(s).length, typeof meldung === "string" ? m === meldung : meldung.test(m)], [sendet, true]);
    await s.zu();
  }
  for (const [name, link, sollT, o] of [["alle schon da", b64([{ name: "bad putzen", tage: 7 }]), "Diese Aufgaben gibt es schon."], ["unvollständig kopiert", dreierLink.slice(0, 50), "Der Link mit den Aufgaben ist unvollständig oder beschädigt."],
    ["ohne gültige Aufgabe", b64([{ name: "", tage: 7 }, { name: "x", tage: 9999 }]), "Der Link mit den Aufgaben ist unvollständig oder beschädigt."],
    ["ohne Passwort", dreierLink, "Aufgaben übernehmen: erst hier unter „Licht“ das Passwort eingeben, dann den Link noch einmal öffnen.", { speicher: {} }]]) {
    const d = licht({ haushalt: [auf(1, "Bad putzen")] }), s = await seite(d, link, o); await s.zeit(1000);
    await s.warte(() => !document.querySelector("#toast").hidden, { was: "Meldung" }).catch(() => {});
    p.eq(`Aufgaben-Link, ${name}: nur eine Meldung, nichts gesendet, Adresse aufgeräumt`, [await toast(s), neu(s), await s.js(() => [location.hash, document.querySelector("#sa-frage").hidden])], [sollT, [], ["#haushalt", true]]);
    await s.zu();
  }
  {
    const d = licht({ haushalt: [auf(1, "Bad putzen"), auf(2, "Balkon fegen")] }), s = await seite(d);
    await s.warte(() => document.querySelectorAll("#hh-l .hh-z").length === 2, { was: "Aufgaben" });
    // Löschen scheitert: Fenster bleibt mit Meldung offen, die Aufgabe bleibt stehen; Datum „zuletzt“ frei wählbar, nie in der Zukunft
    await s.js(() => hhEdAuf(hhListe[0].id)); await s.zeit(500);
    const datum = v => s.js(w => { const e = document.querySelector("#hh-zul"); e.value = w; e.dispatchEvent(new Event("change", { bubbles: true })); return hhEd.zuletzt && new Date(hhEd.zuletzt).toISOString().slice(0, 16); }, v);
    p.eq("Aufgabe bearbeiten: Datum „zuletzt“ – gestern, in der Zukunft (gilt als jetzt), geleert", [await datum("2027-01-12"), (await datum("2027-02-01"))?.slice(0, 10), await datum("")], ["2027-01-12T11:00", "2027-01-13", null]);
    d.stoerung = [500, { error: "geht gerade nicht" }];
    const weg = await s.js(() => { const b = document.querySelector("#hh-ed-weg"); b.click(); return b.textContent; }); await s.zeit(800);
    await s.js(() => document.querySelector("#hh-ed-weg").click());
    await s.warte(() => /Nicht gelöscht/.test(document.querySelector("#hh-ed-err").textContent), { was: "Fehlermeldung" }).catch(() => {});
    p.eq("Löschen fragt nach; scheitert es: Meldung, Fenster bleibt offen, Aufgabe bleibt", [weg, /^Nicht gelöscht: /.test(await t(s, "#hh-ed-err")), await s.sichtbar("#hh-ed"), await s.js(() => hhListe.length)], ["Wirklich?", true, true, 2]);
    await s.zu();
  }
}

// ---------- Heizung: Plus in der Fenster-Pause beginnt beim Wert von vorher; Absenkplan neben der Automatik
async function heizen(p) {
  const U = p.UHR, h = heizung([raum(1, "Bad", { soll: null, an: false, ist: 16.5, pause: { bis: U + STD, soll: 21.5 } }), raum(2, "Flur", { soll: null, an: false, ist: 17.2, pause: { bis: U + STD, danach: 19 } }),
    raum(3, "Büro", { soll: null, an: false, ist: 18.3, pause: { bis: U - MIN, soll: 22 } })], { automatik: { nacht: { ab: "22:10", bis: "06:20", ohne: [], vorlauf: null } } }); h.t = U;
  const s = await p.seite({ hash: "steuern", quellen: [datei("heizung", { url: H }), h.quelle], speicher: { heizungPass: sp(HP) } }); h.s = s;
  await s.warte(() => document.querySelectorAll("#heat-rooms .room").length === 3, { was: "drei Räume" });
  for (const z of [1, 2, 3]) await s.js(z => heatTipp(z, "plus"), z);
  await s.zeit(1500); await s.ruhe();
  p.eq("Plus in der Fenster-Pause: vom Wert vor der Pause aus (21,5 → 22; 19 → 19,5), nach der Pause von der Temperatur im Raum (18,5 → 19)", gesendet(s, H, "/set").map(a => JSON.parse(a.text)).sort((a, b) => a.zone - b.zone),
    [{ zone: 1, temp: 22 }, { zone: 2, temp: 19.5 }, { zone: 3, temp: 19 }]);
  p.eq("Absenkplan neben der Automatik: läuft beides, gilt „außer Haus“ vor der Nacht, eine Abwesenheit vor allem; als nächstes das frühere", await s.js(() => {
    const nacht = { von: 100, bis: 200, art: "nacht" }, weg = { ...nacht, art: "abwesend" }, plan = { von: 150, bis: 260 }, frueh = { von: 50, bis: 80 }, f = x => x && [x.art, x.von];
    return [[abMisch(nacht, plan, false), abMisch(weg, plan, false), abMisch(null, plan, false), abMisch(nacht, null, false), abMisch({ ...plan, art: "aussen" }, null, false)].map(f), [abMisch(nacht, plan, true), abMisch(nacht, frueh, true)].map(f)]; }),
    [[["aussen", 150], ["abwesend", 100], ["aussen", 150], ["nacht", 100], null], [["nacht", 100], ["aussen", 50]]]);
  await s.zu();
}

// ---------- Kalender: viele Termine an einem Tag, Passwort zu schwach, Passwort abgelehnt; Warnungen und Wetter als Text
async function texte(p) {
  const U = p.UHR, viele = ["Zahnarzt", "Friseur", "Werkstatt", "Anruf", "Paket", "Essen", "Lesung"].map((x, i) => [1, x, `1${i}:00`, `1${i}:30`]);
  let d = speicher({ uhr: U, privat: dienste(U, [[0, ...FRUEH], [1, "O"]], { regeln: {} }), kalender: termine(U, viele, { pwSchwach: true }) });
  let s = await p.seite({ uhr: U, quellen: d.quellen, speicher: angemeldet({ kal: true }) });
  await s.warte(() => document.querySelector("#tageskarten")?.textContent.includes("Zahnarzt"), { frist: 15000, was: "Termine" });
  const tag = await s.js(() => [...document.querySelectorAll('#tageskarten .tn[data-d="2027-01-14"] .tn-t')].map(e => e.textContent.replace(/\s+/g, " ").trim()));
  p.eq("7 Termine an einem Tag: die ersten, der Rest als Zahl", [tag.length < 7, tag.at(-1), tag.length - 1 + +(/\d+/.exec(tag.at(-1)) || [0])[0]], [true, `+${7 - (tag.length - 1)} weitere`, 7]);
  await s.gehe("dienst"); await offen(s);
  p.eq("Kalender-Passwort zu schwach: steht auf „Dienst“", [await s.sichtbar("#cal"), await t(s, "#cal-t")], [true, "⚠ Kalender-Passwort zu schwach – bitte ändern."]);
  // das Passwort wurde geändert: Termine verschwinden, die Eingabe kommt wieder; das falsche wird nicht noch einmal probiert
  d.ablegen("kalender", termine(U, viele), "anderes-passwort-9", { k: "0".repeat(64) });
  const vor = d.gesehen.filter(x => x.pfad === "/blob/kalender").length;
  await s.js(() => loadCal()); await s.ruhe(); await s.js(() => loadCal()); await s.ruhe();
  p.eq("Kalender-Passwort abgelehnt: Eingabe wieder da, Termine weg, nur ein Versuch", [await s.sichtbar("#cal-form"), await s.js(() => [calData, localStorage.getItem("ablage:kalender")]), d.gesehen.filter(x => x.pfad === "/blob/kalender").length - vor], [true, [null, "null"], 1]);
  await s.schreibe("#cal-pass", KAL_PASS); await s.js(() => document.querySelector("#cal-form").requestSubmit()); await s.ruhe();
  await s.warte(() => /falsch/.test(document.querySelector("#cal-err").textContent), { was: "Meldung" }).catch(() => {});
  p.wahr("… dasselbe noch einmal eingetippt: Meldung „Passwort falsch“", /^Passwort falsch/.test(await t(s, "#cal-err")));
  await s.zu();

  s = await p.seite({ hash: "wetter" });
  p.eq("Wetter als Satz: nass und trocken über zwölf Stunden", await s.js(() => { const h = wxRoh.h, alt = { ...h }, c = { ...wxRoh.c };
    h.precipitation_probability = h.time.map(() => 90); h.weather_code = h.time.map(() => 63); wxRoh.c = { ...c, weather_code: 63, precipitation: 1 }; const a = wxSatz();
    h.precipitation_probability = h.time.map(() => 0); h.precipitation = h.time.map(() => 0); h.weather_code = h.time.map(() => 1); wxRoh.c = { ...c, weather_code: 1, precipitation: 0 }; const b = wxSatz();
    Object.assign(h, alt); wxRoh.c = c; return [a.t === WMO[63], a.s, b.t === WMO[1], b.s]; }), [true, "die nächsten Stunden nass", true, "trocken"]);
  p.eq("Warnungen seit gestern Abend nicht abrufbar: „Wetter“ sagt es mit Tag und Uhrzeit", await s.js(() => { dwd = []; dwdFehl = true; dwdOk = Date.now() - 14 * 36e5; warnungZeigen(); return document.querySelector("#wx-warn").textContent.replace(/\s+/g, " ").trim(); }),
    "Amtliche Warnungen seit Di 20:30 Uhr nicht abrufbar");
  await s.zu();

  // „Privat · PIN“ rechts: öffnet „Dienst“ mit dem Cursor im PIN-Feld
  d = speicher({ uhr: U }); s = await p.seite({ uhr: U, quellen: d.quellen });
  await s.warte(() => { const e = document.querySelector("#pill-duty"); return e && !e.hidden && e.getClientRects().length; }, { was: "Hinweis „PIN“" });
  await s.tippe("#pill-duty"); await s.warte(() => document.documentElement.dataset.seite === "dienst", { was: "Seite Dienst" }); await s.zeit(200);
  p.eq("Hinweis „PIN“ antippen: „Dienst“ mit Cursor im PIN-Feld", await s.js(() => [document.documentElement.dataset.seite, document.activeElement?.id]), ["dienst", "pin-input"]);
  await s.zu();
}

export default async function (p) {
  await s4(p); await nacht(p); await fassung(p); await alterBrowser(p); await haushalt(p); await heizen(p); await texte(p);
}
