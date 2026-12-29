// Seite „S4“ und die S4 auf der Übersicht: Abfahrten der MVG (Verspätung, Ausfall, endet vorher, ohne Echtzeit mit Stand der DB),
// Meldungen, Statistik aus dem Zähler (Dienst daten/, öffentlicher Weg /s4), Ausfall, alter Stand, Takt – alle Daten erfunden.
// Fahrzeit (Dienst weg/): braucht Dienste und Passwort – hier nur, dass ohne beides nichts dorthin geht.
import { datei, dienstAdresse } from "../welt.mjs";

const SEK = 1e3, MIN = 60e3, STD = 3600e3, TAG = 864e5;
const DEP = /^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/departures/, MSG = /^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/messages/;
const ZAEHLER = dienstAdresse("daten"), S4 = u => u.href === ZAEHLER + "/s4", S4DB = u => u.href === ZAEHLER + "/s4/db";
const XSS = '<img src=x onerror="window.__xss=1">';
const tab = r => `#nav a[data-p="${r}"]`;
const auf = async (s, r) => { await s.tippe(tab(r)); await s.warte(r => document.documentElement.dataset.seite === r, { was: "Seite „" + r + "“ offen" }, r); await s.ruhe(); };
const txt = (s, wahl) => s.js(w => { const e = document.querySelector(w); return e && e.getBoundingClientRect().height > 0 ? e.innerText.replace(/\s+/g, " ").trim() : null; }, wahl);
const liste = (s, wahl) => s.js(w => [...document.querySelectorAll(w)].map(e => e.innerText.replace(/\s+/g, " ").trim()), wahl);
const kachel = s => s.js(() => { const e = document.querySelector("#fokus-kacheln .abf-z:has(> .abf-l)"); return e ? e.innerText.replace(/\s+/g, " ").trim() : null; });
const S4KACHEL = '#fokus-kacheln .abf-l';
// Stimmung der Katzinger-Figur auf der Übersicht (ungeduldig = „genervt“), wartet, bis eine Figur steht
const figur = async s => { await s.warte(() => document.querySelector("#kz .kzg:not(.ab) svg.kz"), { was: "Katzinger" }); await s.zeit(500);
  return s.js(() => [...document.querySelectorAll("#kz .kzg:not(.ab) svg.kz")].map(x => (x.getAttribute("class").match(/\bs-(\w+)/) || [])[1]).join(",")); };
const harmlos = s => s.js(() => !window.__xss && !document.querySelector('img[src="x"], script:not([src]), [onerror], a[href^="javascript"]'));

// Abfahrt, wie die MVG sie liefert (Felder aus js/app/s4.js: loadDeps, renderDeps, mitDb); min = Minuten ab uhr
export const fahrt = (uhr, min, o = {}) => { const t = uhr + min * MIN, v = o.delayInMinutes || 0;
  return { plannedDepartureTime: t, realtime: true, delayInMinutes: v, realtimeDepartureTime: t + v * MIN, transportType: "SBAHN", label: "S4", network: "ddb", trainType: "", destination: "Ebersberg",
    cancelled: false, sev: false, platform: 2, platformChanged: false, messages: [], infos: [], occupancy: "UNKNOWN", stopPointGlobalId: "de:09162:1710:2:2", ...o }; };
// Meldung, wie die MVG sie liefert (Felder aus js/app/s4.js: msgNorm, renderMsgs, msgHTML)
const meldung = (uhr, o = {}) => ({ title: "S4: Verspätungen wegen Weichenstörung in Pasing", description: "<p>Es kommt zu <b>Verspätungen</b>.</p>", publication: uhr - 20 * MIN, validFrom: uhr - 30 * MIN, validTo: uhr + 3 * STD,
  type: "INCIDENT", provider: "MVG", links: [], lines: [{ label: "S4", transportType: "SBAHN", network: "ddb", sev: false }], incidentDurations: [{ from: uhr - 30 * MIN, to: uhr + 3 * STD }], ...o });
export const mvg = (ab, meld = []) => [[DEP, ab], [MSG, a => a.url.searchParams.has("messageTypes") ? meld.filter(m => m?.type === "INCIDENT") : meld]];
const ADRESSE = datei("daten", { url: ZAEHLER });
// Schlüssel der DB je Planzeit wie im Zähler: JJMMTTHHMM in Ortszeit
export const dbKey = t => { const x = Object.fromEntries(new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", year: "2-digit", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t)).map(p => [p.type, p.value])); return x.year + x.month + x.day + x.hour + x.minute; };
const zeilen = s => liste(s, "#deps .dep");
const kopf = async s => ({ punkt: await txt(s, "#dep-punkt"), alarm: await txt(s, "#dep-alarm"), stand: await txt(s, "#dep-stamp") });

// ---------- Abfahrten
async function abfahrten(p) {
  const u = p.UHR;
  let ab = [fahrt(u, 4), fahrt(u, 9, { destination: "Geltendorf", platform: 1 }), fahrt(u, 24, { delayInMinutes: 7, infos: [{ message: "Grund: Reparatur an einem Signal " + XSS }] }), fahrt(u, 44, { cancelled: true, destination: "Grafing Bahnhof" }),
    fahrt(u, 64, { platform: 1 }), fahrt(u, 84), { ...fahrt(u, 6), label: "S3", destination: "Holzkirchen" }, null, { label: "S4" }, fahrt(u, 104)];
  let s = await p.seite({ hash: "s4", quellen: [...mvg(() => ab), ADRESSE, [S4, { status: 502, json: { error: "Zähler gerade nicht erreichbar" } }], datei("weg", { url: dienstAdresse("weg") })] });
  p.eq("Abruf: S-Bahn-Abfahrten ab Aubing bei der MVG", new URL(s.an(DEP)[0].url).search, "?globalId=de:09162:1710&limit=40&transportTypes=SBAHN");
  p.eq("Abfahrten: die nächsten vier Richtung Innenstadt (ohne stadtauswärts, ohne andere Linien, ohne lückenhafte Einträge)", await zeilen(s),
    ["S4 Ebersberg Gl. 2 4 min 10:34", `S4 Ebersberg Grund: Reparatur an einem Signal ${XSS} 31 min +7 · plan 10:54`, "S4 Grafing Bahnhof Gl. 2 fällt aus 11:14", "S4 Ebersberg Gl. 1 64 min 11:34"]);
  p.eq("Abfahrten: Text der MVG wird nicht als HTML ausgeführt", await harmlos(s), true);
  p.eq("Abfahrten: Verspätung orange, Ausfall rot", await s.js(() => [...document.querySelectorAll("#deps .dep .min")].map(e => e.className.replace("min", "").trim())), ["", "late", "cxl", ""]);
  p.eq("Abfahrten: Kopf nennt Ausfall und größte Verspätung, Stand mit Uhrzeit", await kopf(s), { punkt: "1 Ausfall · bis +7 min", alarm: "S4 fällt aus 11:14 fällt aus · Verspätungen bis 7 min", stand: "Stand 10:30 · aktualisiert alle 30 s" });
  p.eq("Fahrzeit: ohne Dienste und Passwort geht nichts an den Fahrzeit-Dienst", s.an(dienstAdresse("weg")).length, 0);
  p.eq("Soll-Fahrplan: die Seite selbst liest data/s4-soll.json nicht (das tut der Zähler)", s.an("s4-soll").length, 0);
  // Takt 30 s
  ab = [fahrt(u, 4), fahrt(u, 24), fahrt(u, 44)];
  await s.zeit(25 * SEK);
  p.eq("Takt: vor Ablauf von 30 s kein neuer Abruf", s.an(DEP).length, 1);
  await s.zeit(10 * SEK);
  p.eq("Takt: nach 30 s neu – alles pünktlich", [s.an(DEP).length, await zeilen(s), await kopf(s)],
    [2, ["S4 Ebersberg Gl. 2 3 min 10:34", "S4 Ebersberg Gl. 2 23 min 10:54", "S4 Ebersberg Gl. 2 43 min 11:14"], { punkt: "pünktlich", alarm: null, stand: "Stand 10:30 · aktualisiert alle 30 s" }]);
  p.eq("Kopf: „pünktlich“ ist grün", await s.js(() => document.querySelector("#dep-punkt").className), "punkt ok");
  // kurzer Aussetzer: letzter Stand bleibt höchstens 3 min, abgefahrene Züge fallen heraus
  s.quellen.unshift([DEP, "aus"]);
  await s.zeit(MIN); await s.taste("Shift"); await s.zeit(MIN); await s.taste("Shift");   // Bedienung: Seite bleibt offen
  p.eq("Aussetzer: letzte Abfahrten bleiben stehen, mit Hinweis", [(await zeilen(s)).length, (await kopf(s)).stand], [3, "Stand 10:30 · Verbindung gestört, neuer Versuch läuft"]);
  await s.zeit(MIN); await s.taste("Shift"); await s.zeit(MIN); await s.taste("Shift");
  p.eq("Aussetzer über 3 min: klare Meldung statt alter Abfahrten", [await txt(s, "#deps"), await kopf(s)],
    ["Abfahrten gerade nicht abrufbar (keine Verbindung). Neuer Versuch in 30 s.", { punkt: null, alarm: null, stand: "Stand 10:30 · Verbindung gestört" }]);
  s.quellen.unshift([DEP, () => [fahrt(u, 24), fahrt(u, 44)]]);
  await s.zeit(31 * SEK);
  p.eq("Erholung: nach 30 s stehen wieder Abfahrten da", [(await zeilen(s)).length, (await kopf(s)).stand], [2, "Stand 10:35 · aktualisiert alle 30 s"]);
  // keine Fahrt, unbrauchbare Antwort, hängende Verbindung
  s.quellen.unshift([DEP, () => [fahrt(u, 30, { destination: "Geltendorf" })]]);
  await s.zeit(31 * SEK);
  p.eq("Nur Züge stadtauswärts: keine Abfahrt in der Auswahl", [await txt(s, "#deps"), (await kopf(s)).punkt], ["Keine Abfahrten in dieser Auswahl.", null]);
  s.quellen.unshift([DEP, { fehler: "kein Feld" }]);
  for (let i = 0; i < 4; i++) { await s.taste("Shift"); await s.zeit(MIN); }
  await s.taste("Shift");
  p.eq("Unbrauchbare Antwort: nach 3 min Meldung", (await txt(s, "#deps")).startsWith("Abfahrten gerade nicht abrufbar (unerwartete Antwort)"), true);
  await s.zu();

  s = await p.seite({ hash: "s4", quellen: [[DEP, () => new Promise(() => {})]] });   // die MVG antwortet nie
  await s.zeit(21 * SEK);
  p.eq("Hängende Verbindung: nach 20 s Zeitüberschreitung", await txt(s, "#deps"), "Abfahrten gerade nicht abrufbar (Zeitüberschreitung). Neuer Versuch in 30 s.");
  await s.zu();
}

// ---------- einzelne Server der MVG liefern Listen mit einem Loch: nach der nächsten S4 gleich die nach Mitternacht
async function loch(p) {
  const u = p.UHR, voll = [fahrt(u, 8, { destination: "Geltendorf" }), ...[11, 31, 51, 71].map(m => fahrt(u, m))], luecke = [...voll.slice(0, 2), ...[811, 851, 1091].map(m => fahrt(u, m, { realtime: false }))];
  const folge = [luecke]; let sonst = voll;   // erst die Antworten der Folge, danach immer „sonst“
  const zeiten = async s => (await zeilen(s)).map(z => z.slice(-5)), richtig = ["10:41", "11:01", "11:21", "11:41"];
  let s = await p.seite({ hash: "s4", quellen: [...mvg(() => (folge.length ? folge.shift() : sonst)), ADRESSE, [S4, { status: 502, json: {} }]] });
  p.eq("Liste mit Loch gleich beim Öffnen: sofort ein zweiter Abruf, dessen Fahrten gelten", [s.an(DEP).length, await zeiten(s)], [2, richtig]);
  folge.push(luecke, luecke); await s.zeit(31 * SEK);
  p.eq("… später zweimal hintereinander: beim dritten Abruf stimmt sie", [s.an(DEP).length, await zeiten(s)], [5, richtig]);
  folge.push(luecke, "aus"); await s.zeit(30 * SEK);
  p.eq("… und der zweite Abruf scheitert: der letzte volle Stand bleibt", [s.an(DEP).length, await zeiten(s), (await kopf(s)).stand], [7, richtig, "Stand 10:30 · Verbindung gestört, neuer Versuch läuft"]);
  sonst = luecke; await s.zeit(30 * SEK);
  p.eq("Zeigen alle drei Antworten das Loch, fährt wirklich keine", [s.an(DEP).length, await zeiten(s)], [10, ["10:41", "00:01", "00:41", "04:41"]]);
  await s.zeit(30 * SEK);
  p.eq("… und solange es bleibt, genügt ein Abruf", s.an(DEP).length, 11);
  sonst = voll; await s.zeit(30 * SEK);
  p.eq("… bis die Liste wieder voll ist", [s.an(DEP).length, await zeiten(s)], [12, richtig]);
  await s.zu();
  const nachts = Date.UTC(2027, 0, 14, 1, 10);   // 02:10 Uhr, die erste S4 um 04:41
  s = await p.seite({ uhr: nachts, hash: "s4", quellen: [...mvg(() => [fahrt(nachts, 151), fahrt(nachts, 166)]), ADRESSE, [S4, { status: 502, json: {} }]] });
  p.eq("Nachts ruht die S4: kein Loch, ein Abruf", [s.an(DEP).length, await zeiten(s)], [1, ["04:41", "04:56"]]);
  await s.zu();
}

// ---------- endet vorher, Ausfälle, Ersatzverkehr, ohne Echtzeit (Stand der DB vom Zähler)
async function lagen(p) {
  const u = p.UHR;
  const mit = async (ab, weiter = []) => p.seite({ hash: "s4", quellen: [...weiter, ...mvg(ab), ADRESSE, [S4, { status: 502, json: {} }]] });
  let s = await mit([fahrt(u, 5, { destination: "Pasing" }), fahrt(u, 25, { infos: [{ message: "Fährt heute nur bis München Hbf" }] }), fahrt(u, 45)]);
  p.eq("Endet vorher: Zeilen markiert, roter Hinweis mit Endstation und nächster durchgehender Fahrt", [await zeilen(s), await kopf(s), await s.js(() => [...document.querySelectorAll("#deps .dep")].map(e => e.classList.contains("kurz")))],
    [["S4 Pasing nicht bis Marienplatz · Gl. 2 5 min 10:35", "S4 Ebersberg nicht bis Marienplatz · Fährt heute nur bis München Hbf 25 min 10:55", "S4 Ebersberg Gl. 2 45 min 11:15"],
      { punkt: "pünktlich", alarm: "Nächste S4 fährt nicht bis Marienplatz Endstation: Pasing · wieder durchgehend ab 11:15", stand: "Stand 10:30 · aktualisiert alle 30 s" }, [true, true, false]]);
  p.eq("Endet vorher: Kasten rot, „pünktlich“ nicht mehr grün", await s.js(() => [document.querySelector(".board-deps").classList.contains("alarm"), document.querySelector("#dep-punkt").classList.contains("ok")]), [true, false]);
  await auf(s, "start");
  p.eq("Übersicht: die S4-Zeile nennt je Fahrt, wo sie endet, und die nächste durchgehende", await kachel(s), "S4 Innenstadt 5′ 10:35 bis Pasing 25′ 10:55 bis Hbf 45′ 11:15");
  await s.zu();
  s = await mit([fahrt(u, 5, { cancelled: true }), fahrt(u, 25, { cancelled: true }), fahrt(u, 45, { cancelled: true }), fahrt(u, 65)]);
  p.eq("Drei Ausfälle am Stück: „S4 fällt aus“", await kopf(s), { punkt: "3 Ausfälle", alarm: "S4 fällt aus Die nächsten Züge Richtung Innenstadt entfallen.", stand: "Stand 10:30 · aktualisiert alle 30 s" });
  await s.zu();
  s = await mit([fahrt(u, 5, { sev: true }), fahrt(u, 25, { delayInMinutes: 12 })]);
  p.eq("Ersatzverkehr: Hinweis in Zeile und Kopf", [(await zeilen(s))[0], (await kopf(s)).alarm], ["S4 Ebersberg Ersatzverkehr 5 min 10:35", "Nächste S4 fährt nicht bis Marienplatz Ersatzverkehr statt S-Bahn · wieder durchgehend ab 11:07"]);
  await s.zu();

  // ohne Echtzeit der MVG: „laut Fahrplan“; der Zähler liefert den Stand der DB (öffentlich, ohne Schlüssel)
  const ohne = [fahrt(u, 5, { realtime: false }), fahrt(u, 25, { realtime: false }), fahrt(u, 45, { realtime: false }), fahrt(u, 65, { realtime: false })];
  s = await mit(ohne, [[S4DB, { z: null, k: {} }]]);
  p.eq("Ohne Echtzeit, DB ohne Stand: „laut Fahrplan“ (nicht „pünktlich“)", [(await kopf(s)).punkt, (await zeilen(s))[0], await s.js(() => document.querySelector("#dep-punkt").className)], ["laut Fahrplan", "S4 Ebersberg Gl. 2 5 min 10:35", "punkt "]);
  const db = s.an(ZAEHLER + "/s4/db");
  p.eq("Ohne Echtzeit: Stand der DB beim Zähler erfragt – GET ohne Schlüssel und Passwort", [db.length, db[0]?.methode, Object.keys(db[0]?.kopf || {}).filter(k => /^x-castle|authorization/.test(k))], [1, "GET", []]);
  await s.zu();
  s = await mit(ohne, [[S4DB, { z: u - 3 * MIN, k: { [dbKey(u + 5 * MIN)]: { d: 6 * MIN, g: ["Reparatur am Zug"] }, [dbKey(u + 25 * MIN)]: { aus: true }, [dbKey(u + 45 * MIN)]: { d: 0, kurz: true, bis: "München-Pasing" }, [dbKey(u + 65 * MIN)]: { d: 2 * MIN, zwei: true } } }]]);
  await s.warte(() => document.querySelector("#deps")?.textContent.includes("DB"), { was: "Stand der DB eingearbeitet" });
  p.eq("Ohne Echtzeit, mit Stand der DB: Verspätung, Streichung und verkürzter Laufweg als „DB“ gekennzeichnet; doppelte Planzeit bleibt unberührt", await zeilen(s),
    ["S4 Ebersberg Reparatur am Zug 11 min +6 · plan 10:35 · DB", "S4 Ebersberg gestrichen laut DB · Gl. 2 fällt aus 10:55 · DB", "S4 Ebersberg laut DB nur bis München-Pasing · Gl. 2 45 min 11:15 · DB", "S4 Ebersberg Gl. 2 65 min 11:35"]);
  await s.zu();
  s = await mit(ohne, [[S4DB, { z: u - 13 * MIN, k: { [dbKey(u + 5 * MIN)]: { d: 6 * MIN } } }]]);
  p.eq("Stand der DB älter als 12 min: zählt nicht", [(await zeilen(s))[0], (await kopf(s)).punkt], ["S4 Ebersberg Gl. 2 5 min 10:35", "laut Fahrplan"]);
  await s.zu();
}

// ---------- Meldungen
async function meldungen(p) {
  const u = p.UHR;
  const meld = [meldung(u, { description: `<p>Es kommt zu <b>Verspätungen</b>.</p><script>window.__xss=1</script>${XSS}<a href="javascript:window.__xss=1">Falle</a> <a href="https://www.example.com/info" onclick="window.__xss=1">Mehr</a>`, links: [{ text: "Fahrplan", url: "https://www.example.com/fahrplan" }, { text: "Böse", url: "javascript:alert(1)" }] }),
    meldung(u, { title: "S4: Signalstörung in Grafrath", description: "Zwischen Grafrath und Geltendorf" }),                       // Außenast: nicht auf dem Abschnitt
    meldung(u, { title: "S2: Störung in Pasing", lines: [{ label: "S2", transportType: "SBAHN" }] }),                             // andere Linie
    meldung(u, { title: "S4: Bauarbeiten in Pasing " + XSS, type: "SCHEDULE_CHANGE", validFrom: u + 2 * TAG, validTo: u + 4 * TAG, incidentDurations: [{ from: u + 2 * TAG, to: u + 4 * TAG }] }),
    meldung(u, { title: "U5: Betriebsstörung", lines: [{ label: "U5", transportType: "UBAHN" }], description: "Verzögerungen" }),
    meldung(u, { title: "U6: Bauarbeiten", type: "SCHEDULE_CHANGE", lines: [{ label: "U6", transportType: "UBAHN" }] }), null, { title: 5 }];
  let s = await p.seite({ hash: "s4", quellen: mvg(() => [fahrt(u, 5), fahrt(u, 25)], meld) });
  p.eq("Abruf: laufende Störungen eigens, dazu die volle Liste", s.an(MSG).map(a => new URL(a.url).search).sort(), ["", "?messageTypes=INCIDENT"]);
  p.eq("Meldungen: nur S4 zwischen Aubing und Marienplatz – laufende zuerst, dann geplante", [await txt(s, "#msgs p"), await liste(s, "#msgs summary")],
    ["2 Meldungen zwischen Aubing und Marienplatz · antippen für Details", ["JETZT bis 13.01. S4: Verspätungen wegen Weichenstörung in Pasing", `GEPLANT 15.–17.01. S4: Bauarbeiten in Pasing ${XSS}`]]);
  p.eq("U-Bahn: nur laufende Störungen, mit Linie", await liste(s, "#umsgs summary"), ["JETZT U5 bis 13.01. U5: Betriebsstörung"]);
  await s.tippe("#msgs details summary");
  p.eq("Meldung: Antippen klappt die Details auf (Zeitraum, Text, Links)", [await s.js(() => document.querySelector("#msgs details").open), (await txt(s, "#msgs details .body")).includes("Es kommt zu Verspätungen.")], [true, true]);
  p.eq("Meldung: HTML der MVG wird bereinigt – Fettdruck bleibt, Skript, Bild, Handler und javascript:-Links nicht", await s.js(() => { const b = document.querySelector("#msgs details .body");
    return [!!b.querySelector("b"), [...b.querySelectorAll("a")].map(a => a.textContent + "→" + (a.getAttribute("href") || "")), !window.__xss && !b.querySelector("script, img, [onclick]")]; }),
    [true, ["Falle→", "Mehr→https://www.example.com/info", "Fahrplan→https://www.example.com/fahrplan", "Böse→#"], true]);
  p.eq("Meldungen: nichts aus den Texten wird ausgeführt", await harmlos(s), true);
  p.eq("Störung auf dem Abschnitt: gelber/roter Hinweis im Abfahrtskasten", (await kopf(s)).alarm, "Störung: Weichenstörung in Pasing");
  await s.zeit(MIN); await s.taste("Shift"); await s.zeit(70 * SEK);
  p.eq("Takt der Meldungen (2 min): eine gelesene Meldung bleibt aufgeklappt", [s.an(/messageTypes=INCIDENT/).length, await s.js(() => document.querySelector("#msgs details").open)], [2, true]);
  await s.tippe("#msg-filter .chip");
  p.eq("„Nur aktuell“: geplante Meldungen fallen weg, die Wahl wird gemerkt", [await liste(s, "#msgs summary"), await s.js(() => [document.querySelector("#msg-filter .chip").getAttribute("aria-pressed"), localStorage.getItem("msgFilter")])],
    [["JETZT bis 13.01. S4: Verspätungen wegen Weichenstörung in Pasing"], ["true", '{"now":true}']]);
  await auf(s, "start");
  p.eq("Übersicht: die S4-Zeile meldet die Störung einmal, an der ersten Fahrt", await kachel(s), "S4 Innenstadt 3′ 10:35 Störung 23′ 10:55");
  await s.zu();
  {                                                    // Takt 2 min: die volle Liste alle 30 min (bei 0, 30, 60), nicht erst nach 32
    const m = await p.seite({ hash: "s4", quellen: mvg(() => [fahrt(u, 5)], []) });
    await m.zeit(61 * MIN);
    p.eq("volle Meldungsliste: in 61 min dreimal abgerufen", m.an(MSG).filter(a => !new URL(a.url).searchParams.has("messageTypes")).length, 3);
    await m.zu();
  }
  s = await p.seite({ hash: "s4", speicher: { msgFilter: { now: true } }, quellen: mvg(() => [fahrt(u, 5), fahrt(u, 25)],
    [meldung(u, { title: "Stammstrecke: Sperrung zwischen Pasing und Ostbahnhof", description: "Die Stammstrecke ist gesperrt.", lines: ["S1", "S2", "S3", "S4", "S6", "S8"].map(l => ({ label: l, transportType: "SBAHN" })) })]) });
  p.eq("Stammstrecke gesperrt: roter Hinweis, Meldung mit Marke „Stamm“; gemerkter Filter gilt beim Start", [(await kopf(s)).alarm, await liste(s, "#msgs summary"), await s.js(() => document.querySelector(".board-deps").classList.contains("alarm")), await s.js(() => document.querySelector("#msg-filter .chip").getAttribute("aria-pressed"))],
    ["Stammstrecke gesperrt Stammstrecke: Sperrung zwischen Pasing und Ostbahnhof", ["JETZT STAMM bis 13.01. Stammstrecke: Sperrung zwischen Pasing und Ostbahnhof"], true, "true"]);
  await s.zu();
  s = await p.seite({ hash: "s4", quellen: [[DEP, () => [fahrt(u, 5)]], [MSG, "aus"]] });
  p.eq("Meldungen nicht abrufbar: steht da, die Abfahrten bleiben", [await txt(s, "#msgs"), await txt(s, "#umsgs"), (await zeilen(s)).length], ["Störungsmeldungen nicht abrufbar (keine Verbindung).", "Störungsmeldungen nicht abrufbar (keine Verbindung).", 1]);
  s.quellen.unshift([MSG, []]);
  await s.zeit(MIN); await s.taste("Shift"); await s.zeit(65 * SEK);
  p.eq("Meldungen wieder da (keine): „Keine Meldungen …“", [await txt(s, "#msgs"), await txt(s, "#umsgs")], ["Keine Meldungen zwischen Aubing und Marienplatz.", "Keine aktuellen U-Bahn-Störungen."]);
  await s.zu();
}

// ---------- S4 auf der Übersicht
async function uebersicht(p) {
  const u = p.UHR;
  let s = await p.seite({ quellen: mvg(() => [fahrt(u, 5, { delayInMinutes: 4 }), fahrt(u, 25)]) });
  p.eq("Übersicht tagsüber: S4 als flache Zeile mit den nächsten Abfahrten und Verspätung", await kachel(s), "S4 Innenstadt 9′ 10:35 +4 25′ 10:55");
  p.eq("Kachel +4 min: Katzinger bleibt ruhig", await figur(s), "ruhig");
  await s.tippe(S4KACHEL);
  await s.warte(() => document.documentElement.dataset.seite === "s4", { was: "S4 offen" });
  p.eq("Übersicht: Tipp auf die Kachel öffnet „S4“", await s.js(() => location.hash), "#s4");
  await s.zu();
  for (const [name, ab, text] of [["+5 min", [fahrt(u, 5, { delayInMinutes: 5 }), fahrt(u, 25)], "S4 Innenstadt 10′ 10:35 +5 25′ 10:55"],
    ["nächste fällt aus", [fahrt(u, 5, { cancelled: true }), fahrt(u, 25)], "S4 Innenstadt 10:35 fällt aus 25′ 10:55"],
    ["nächste endet vorher", [fahrt(u, 5, { destination: "Pasing" }), fahrt(u, 25, { destination: "Pasing" })], null]]) {
    s = await p.seite({ quellen: mvg(() => ab) });
    if (text) p.eq(`Kachel ${name}: Text`, await kachel(s), text);
    p.eq(`Kachel ${name}: Katzinger wird ungeduldig`, await figur(s), "genervt");
    await s.zu();
  }
  s = await p.seite({ quellen: mvg(() => [fahrt(u, 5), fahrt(u, 25)]) });
  p.eq("Übersicht: ohne Störung nur die Zeiten", await kachel(s), "S4 Innenstadt 5′ 10:35 25′ 10:55");
  p.eq("Kachel pünktlich: Katzinger ruhig", await figur(s), "ruhig");
  s.quellen.unshift([DEP, () => []]);
  await s.zeit(31 * SEK);
  p.eq("Übersicht: die MVG nennt keine Fahrt (Betriebsruhe) – „keine Abfahrt in Sicht“", await kachel(s), "S4 Innenstadt keine Abfahrt in Sicht");
  await s.zu();
  // fährt erst die vierte bis zum Marienplatz durch, steht sie an dritter Stelle; Minuten und Uhrzeit für Vorleseprogramme als Satz
  s = await p.seite({ quellen: mvg(() => [fahrt(u, 5, { cancelled: true }), fahrt(u, 25, { destination: "Pasing" }), fahrt(u, 45, { destination: "Pasing" }), fahrt(u, 65), fahrt(u, 85)]) });
  p.eq("S4-Zeile: die nächste durchgehende Fahrt ist immer dabei", [await kachel(s), await s.js(() => document.querySelector("#fokus-kacheln .abf:last-child").getAttribute("aria-label"))],
    ["S4 Innenstadt 10:35 fällt aus 25′ 10:55 bis Pasing 65′ 11:35", "S4 Ebersberg · 11:35: in 65 min, Gl. 2 · pünktlich"]);
  await s.zu();
  s = await p.seite({ quellen: mvg(() => [fahrt(u, 5), fahrt(u, 25, { delayInMinutes: 7 }), fahrt(u, 45, { cancelled: true })]) });
  p.eq("S4-Zeile an der Wand: alles in einer Zeile, höchstens 48 px hoch", await s.js(() => { const r = document.querySelector("#fokus-kacheln .abf-z").getBoundingClientRect(); return [new Set([...document.querySelectorAll("#fokus-kacheln .abf")].map(e => Math.round(e.getBoundingClientRect().top))).size, r.height <= 48]; }), [1, true]);
  await s.zu();
  // morgens im Zeitfenster der Regeln (erfundene Zeiten, auf dem Gerät gemerkt): die S4 steht groß im Fokus – ohne PIN neutral benannt
  const frueh = Date.UTC(2027, 0, 13, 6, 10), regeln = { sieAb: "06:30", sieBis: "08:30" };
  s = await p.seite({ uhr: frueh, speicher: { regeln }, quellen: mvg(() => [fahrt(frueh, 6, { cancelled: true }), fahrt(frueh, 16, { delayInMinutes: 3 }), fahrt(frueh, 36, { platform: 1, destination: "Pasing" }), fahrt(frueh, 56)]) });
  p.eq("Morgens im S4-Fenster: Fokus nennt die nächste fahrende S4", [await s.js(() => document.querySelector("#fokus").dataset.art), await txt(s, "#fokus .lab"), await txt(s, "#fokus h1"), await s.js(() => document.querySelector("#fokus a").getAttribute("href"))],
    ["SIE_S4", "S4 gestört · S4 fällt aus", "Nächste S4 in 19 min", "#s4"]);
  p.eq("Morgens: drei Abfahrten als Zeile – Ausfall, Verspätung (die passende Fahrt hervorgehoben), endet vorher", [await liste(s, "#fokus-kacheln .abf"), await s.js(() => [...document.querySelectorAll("#fokus-kacheln .abf")].map(a => a.className.replace("abf", "").trim()))],
    [["6′ 07:16 fällt aus", "19′ 07:26 +3", "36′ 07:46 bis Pasing"], ["aus", "hl wa", "kurz"]]);
  p.eq("Morgens: ohne PIN steht nichts über Personen im Fokus", /sie|ihre|du\b/i.test(await txt(s, "#fokus")), false);
  await s.zu();
  s = await p.seite({ uhr: frueh + 3 * STD, speicher: { regeln }, quellen: mvg(() => [fahrt(frueh + 3 * STD, 6)]) });
  p.eq("Nach dem Fenster: wieder die flache Zeile", [await s.js(() => document.querySelector("#fokus").dataset.art), await kachel(s)], ["TAG", "S4 Innenstadt 6′ 10:16"]);
  await s.zu();
  s = await p.seite({ uhr: Date.UTC(2027, 0, 16, 6, 10), speicher: { regeln }, quellen: mvg(() => [fahrt(Date.UTC(2027, 0, 16, 6, 10), 6)]) });
  p.eq("Samstag im selben Zeitfenster: kein S4-Fokus", await s.js(() => document.querySelector("#fokus").dataset.art), "TAG");
  await s.zu();
}

// ---------- Statistik aus dem Zähler (daten/index.js: GET /s4 ohne Schlüssel; Form der Antwort aus s4Lesen)
const ausfall = (t, art, o = {}) => ({ tag: "2027-01-12", p: t, t, v: 0, art, z: "Ebersberg", n: null, g: "", ...o });
function zaehlung(u, o = {}) {
  const v = { n: 1000, aus: 40, ausSp: 10, ausVw: 5, ausFe: 5, bau: 3, zus: 2, og: 60, ogMin: 600, mg: 100, mgMin: 800, oe: 0, db: 20 }, h = { n: 0, aus: 0, ausSp: 0, og: 0, ogMin: 0, mg: 0, mgMin: 0 };
  const g = u - 20 * STD, ausfaelle = [ausfall(g, "g", { g: "Reparatur an der Strecke " + XSS }), ausfall(g - STD, "s", { t: g - STD + 25 * MIN, v: 25, n: g - STD + 20 * MIN }), ausfall(g - 2 * STD, "v"), ausfall(g - 3 * STD, "f"),
    ausfall(g - 4 * STD, "g", { q: "db", z: "Grafing Bahnhof" }), ausfall(g - 5 * STD, "g"), { p: "kaputt", art: "g" }, ausfall(g, "x")];
  return { seit: "2026-11-26", stand: u - 4 * MIN, db: { ok: u - 4 * MIN, fehler: null, plan: u - STD, abruf: u - STD }, luecken: [],
    soll: { version: "20270111", quelle: "MVV", bis: "2027-02-01", geholt: u - STD, heute: true },
    z: { 7: { n: 200, kurz: 4, v: { ...v, n: 200, aus: 2, ausSp: 0, ausVw: 0, ausFe: 0, bau: 0, zus: 0, og: 10, ogMin: 80, mg: 8, mgMin: 96, db: 0 }, vAb: "2027-01-07", h, top: [], ausfaelle: [] },
      30: { n: 1000, kurz: 50, v, vAb: "2026-12-15", h, top: [["Reparatur an der Strecke", 30], ["Verspätung eines vorausfahrenden Zuges " + XSS, 12]], ausfaelle },
      alle: { n: 1500, kurz: 60, v: { ...v, n: 1200 }, vAb: "2026-12-01", h, top: [["Reparatur an der Strecke", 41]], ausfaelle } },
    wochen: [{ ab: "2026-12-28", n: 300, mit: 300, sp: 30, aus: 3 }, { ab: "2027-01-04", n: 320, mit: 320, sp: 64, aus: 16 }, { ab: "2027-01-11", n: 100, mit: 100, sp: 5, aus: 0 }], ...o };
}
async function statistik(p) {
  const u = p.UHR, inhalt = s => txt(s, "#s4-inhalt");
  let antwort = () => zaehlung(u);
  // der nachgestellte Zähler: wie daten/index.js nur GET, Antwort als JSON; Schlüssel braucht und bekommt er nicht
  const zaehler = [S4, a => a.methode !== "GET" ? { status: 404, json: { error: "unbekannt" } } : antwort()];
  let s = await p.seite({ quellen: [...mvg(() => [fahrt(u, 5)]), ADRESSE, zaehler] });
  p.eq("Statistik: auf der Übersicht wird der Zähler noch nicht gefragt", s.an(ZAEHLER).length, 0);
  await auf(s, "s4");
  await s.warte(() => document.querySelector("#s4-inhalt .s4-kz"), { was: "Statistik gezeichnet" });
  const ruf = s.an(ZAEHLER);
  p.eq("Statistik: ein GET an /s4 des Zählers, ohne Schlüssel, Passwort oder Gerätekennung", [ruf.map(a => a.methode + " " + new URL(a.url).pathname), Object.keys(ruf[0].kopf).filter(k => /^x-castle|authorization|cookie/.test(k)), ruf[0].text], [["GET /s4"], [], ""]);
  p.eq("Statistik: Kopf mit Beginn der Zählung, Vorgabe 30 Tage, Anzahl laut Soll-Fahrplan", [await txt(s, "#s4-stand"), await s.js(() => [...document.querySelectorAll(".s4-tabs button")].map(b => b.textContent + ":" + b.getAttribute("aria-pressed"))), await txt(s, ".s4-anz")],
    ["gezählt seit 26.11.2026", ["7 Tage:false", "30 Tage:true", "Gesamt:false"], "1.000 Fahrten laut Fahrplan"]);
  p.eq("Statistik 30 Tage: nicht planmäßig = verspätet + ausgefallen; nicht bis Marienplatz", await liste(s, ".s4-kz"),
    ["Nicht planmäßig 20,0% 200 von 1.000 Fahrten laut Fahrplan 160 ab 5 min verspätet 40 ausgefallen", "Nicht bis Marienplatz 5,0% 50 von 1.000 Fahrten endeten vorher (etwa in Pasing) oder fuhren mit Ersatzverkehr"]);
  p.eq("Statistik: Aufteilung mit Ø-Verspätung und Ausfällen nach Art – die Zeilen ergeben zusammen alle Fahrten", (await liste(s, ".s4-vt")).join(" | "),
    "pünktlichunter 5 min 800 80,0 % ab 5 min, mit GrundØ +8 min 100 10,0 % ab 5 min, ohne GrundØ +10 min 60 6,0 % ausgefallen 20 gestrichen · 10 zu spät · 5 verschwunden · 5 fehlten im Fahrplan der MVG 40 4,0 % | ab 5 min verspätet 160 16,0 % | nicht planmäßig gesamtverspätet + ausgefallen 200 20,0 %");
  p.eq("Statistik: die neuesten vier Ausfälle mit Art und Begründung; Unbrauchbares ausgelassen", [await liste(s, ".s4-al .s4-a"), await txt(s, "button[data-aus]")],
    [[`Di 14:30 12.01. → Ebersberg von der MVG gestrichen · „Reparatur an der Strecke ${XSS}“ gestrichen`, "Di 13:30 12.01. → Ebersberg fuhr 13:55 (+25 min) – laut Fahrplan war die nächste um 13:50 zu spät",
      "Di 12:30 12.01. → Ebersberg erst angezeigt, dann vor der Abfahrt aus der Anzeige verschwunden verschwunden", "Di 11:30 12.01. → Ebersberg stand im Fahrplan, die MVG hat sie nie angezeigt fehlte"], "Alle 6 zeigen"]);
  await s.tippe("button[data-aus]");
  p.eq("Statistik: „Alle zeigen“ klappt die übrigen Ausfälle auf (Streichung der DB eigens benannt)", [(await liste(s, ".s4-al .s4-a")).length, (await liste(s, ".s4-al .s4-a"))[4], await txt(s, "button[data-aus]")], [6, "Di 10:30 12.01. → Grafing Bahnhof von der Deutschen Bahn gestrichen gestrichen", "Weniger zeigen"]);
  p.eq("Statistik: häufigste Ursachen in Reihenfolge, Text wörtlich", await liste(s, ".s4-g .s4-r"), ["1 Reparatur an der Strecke 30", `2 Verspätung eines vorausfahrenden Zuges ${XSS} 12`]);
  p.eq("Statistik: nichts aus dem Zähler wird ausgeführt", await harmlos(s), true);
  p.eq("Statistik: kein Wochenverlauf außerhalb von „Gesamt“, kein Warnhinweis bei frischem Stand", [await s.sichtbar(".s4-wv"), await s.sichtbar(".s4-f")], [false, false]);
  await s.tippe('.s4-tabs button[data-z="7"]');
  p.eq("Statistik 7 Tage: eigene Zahlen, leere Listen mit Text", [await txt(s, ".s4-anz"), (await liste(s, ".s4-kz"))[0], await txt(s, ".s4-al"), await txt(s, ".s4-g")],
    ["200 Fahrten laut Fahrplan", "Nicht planmäßig 10,0% 20 von 200 Fahrten laut Fahrplan 18 ab 5 min verspätet 2 ausgefallen", "Für diesen Zeitraum sind keine einzelnen Ausfälle gespeichert (nur die letzten 30 Tage).", "In diesem Zeitraum wurde kein Grund genannt."]);
  await s.tippe('.s4-tabs button[data-z="alle"]');
  p.eq("Statistik Gesamt: Hinweis-freie Zahlen und Verlauf je Woche (die laufende Woche gewählt)", [await txt(s, ".s4-anz"), await liste(s, ".s4-wv-w"), await txt(s, ".s4-wv-t")],
    ["1.500 Fahrten laut Fahrplan", ["53", "1", "2"], "KW 2 (läuft): 5,0 % verspätet · 0,0 % ausgefallen · 100 Fahrten"]);
  await s.tippe('.s4-wv-w[data-wv="1"]');
  p.eq("Statistik Gesamt: Antippen einer Woche zeigt ihre Werte", [await txt(s, ".s4-wv-t"), await s.js(() => document.querySelector('.s4-wv-w[data-wv="1"]').getAttribute("aria-pressed"))], ["KW 1: 20,0 % verspätet · 5,0 % ausgefallen · 320 Fahrten", "true"]);
  await s.tippe("#s4-info");
  const info = await inhalt(s);
  p.eq("Statistik: „So wird gezählt“ nennt Grundlage (Soll-Fahrplan mit Stand), Regeln und die Besonderheiten des Zeitraums",
    [info.includes("Soll-Fahrplan des MVV (offene Fahrplandaten, CC BY 4.0, Stand 11.01.2027)"), info.includes("Pünktlich heißt unter 5 min."), info.includes("2 Fahrten zeigte die MVG zusätzlich"), info.includes("3 Fahrten entfielen wegen angekündigter Bauarbeiten"),
      info.includes("Bei 20 Fahrten ohne Echtzeit der MVG stammt sie von der Deutschen Bahn."), info.includes("die Aufteilung beruht auf 1.200 der 1.500 Fahrten")], [true, true, true, true, true, true]);
  await s.tippe("button[data-info]");
  p.eq("Statistik: „Zurück zur Statistik“ zeigt wieder die Zahlen", (await liste(s, ".s4-kz")).length, 2);
  // innerhalb einer Minute genügt der gemerkte Stand; danach holt das Öffnen der Seite neu – der Zähler fällt aus
  await auf(s, "start"); await auf(s, "s4");
  p.eq("Statistik: erneutes Öffnen innerhalb einer Minute fragt nicht noch einmal", s.an(ZAEHLER).length, 1);
  antwort = () => ({ status: 502, json: { error: "Zähler gerade nicht erreichbar" } });
  await auf(s, "start"); await s.zeit(65 * SEK); await auf(s, "s4");
  await s.warte(() => document.querySelector("#s4-inhalt .s4-f"), { was: "Warnhinweis der Statistik" });
  p.eq("Statistik: Zähler fällt aus – der letzte Stand bleibt, mit Hinweis und Uhrzeit", [s.an(ZAEHLER).length, await txt(s, ".s4-f"), (await liste(s, ".s4-kz")).length, await s.js(() => document.querySelector('.s4-tabs button[aria-pressed="true"]').dataset.z)],
    [2, "⚠ Statistik gerade nicht abrufbar (Fehler 502) – gezeigt wird der Stand von 10:30.", 2, "alle"]);
  await s.zu();

  // Zähler steht (Stand älter als 30 min), ohne Soll-Fahrplan für heute, mit geschätzten Fahrten ohne Echtzeit
  const alt = zaehlung(u, { stand: u - 45 * MIN, soll: { version: "20270111", heute: false } });
  alt.z[30] = { n: 100, kurz: 0, v: { n: 100, aus: 0, ausSp: 0, ausVw: 0, ausFe: 0, bau: 0, zus: 0, og: 5, ogMin: 50, mg: 5, mgMin: 50, oe: 10, db: 0 }, vAb: "2026-12-15", h: { n: 10, aus: 0, ausSp: 0, og: 1, ogMin: 10, mg: 1, mgMin: 10 }, top: [] };
  s = await p.seite({ hash: "s4", quellen: [...mvg(() => []), ADRESSE, [S4, alt]] });
  await s.warte(() => document.querySelector("#s4-inhalt .s4-kz"), { was: "Statistik gezeichnet" });
  p.eq("Statistik: Zählung steht seit 45 min – Hinweis mit Zeitpunkt; ohne Soll für heute „gezählt“; Schätzung mit ≈", [await txt(s, ".s4-f"), await txt(s, ".s4-anz"), (await liste(s, ".s4-kz"))[0], await s.sichtbar(".s4-al")],
    ["⚠ Die Zählung läuft gerade nicht (letzter Abruf Mi., 13.01. 09:45).", "100 Fahrten gezählt", "Nicht planmäßig 12,0% ≈ 12 von 100 Fahrten gezählt ≈ 12 ab 5 min verspätet 0 ausgefallen", false]);
  await s.zu();
  for (const [name, quelle, text] of [["Fehler 502", [S4, { status: 502, json: {} }], "Statistik nicht abrufbar (Fehler 502)."], ["nicht erreichbar", [S4, "aus"], "Statistik nicht abrufbar (keine Verbindung)."],
    ["unbrauchbare Antwort", [S4, { z: "kaputt" }], "Statistik nicht abrufbar (unerwartete Antwort)."], ["noch leer", [S4, { seit: null, stand: u, z: { 7: {}, 30: {}, alle: {} }, wochen: [] }], null]]) {
    s = await p.seite({ hash: "s4", quellen: [...mvg(() => []), ADRESSE, quelle] });
    await s.warte(() => !document.querySelector("#s4-inhalt")?.textContent.includes("Lade"), { was: "Statistik entschieden" });
    if (text) p.eq(`Statistik beim ersten Abruf (${name}): Meldung`, await inhalt(s), text);
    else p.eq("Statistik ohne gezählte Fahrten: sagt das, ohne Prozentwerte", [(await liste(s, ".s4-kz"))[0], (await inhalt(s)).includes("Noch keine Fahrten gezählt."), /NaN|undefined/.test(await inhalt(s))], ["Nicht planmäßig – noch keine Fahrten", true, false]);
    await s.zu();
  }
  s = await p.seite({ hash: "s4", quellen: [...mvg(() => []), datei("daten", { url: "https://zaehler.example.com" })] });
  p.eq("Statistik: eine fremde Adresse in data/daten.json wird nicht angefragt", [await inhalt(s), s.an("example.com").length], ["Statistik nicht abrufbar (Zähler nicht erreichbar).", 0]);
  await s.zu();
  // Handy: lange Texte ragen nicht hinaus
  const lang = zaehlung(u); lang.z[30].top = [["Sehr lange Ursache ohneLeerzeichen".repeat(12), 30]];
  s = await p.seite({ hash: "s4", breite: 390, hoehe: 844, quellen: [...mvg(() => [fahrt(u, 5, { destination: "Sehr langes Ziel ohneLeerzeichen".repeat(6), infos: [{ message: "Sehr langer Hinweis ".repeat(20) }] })]), ADRESSE, [S4, lang]] });
  await s.warte(() => document.querySelector("#s4-inhalt .s4-kz"), { was: "Statistik gezeichnet" });
  p.eq("Handy: „S4“ mit langen Texten ohne seitliches Blättern", await s.js(() => [innerWidth, document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll("#deps .dep, .s4-r, .s4box")].every(e => e.getBoundingClientRect().right <= innerWidth + 1)]), [390, true, true]);
  await s.zu();
}

// ---------- MVG länger weg: Abfahrten laut Soll-Fahrplan, Verspätung von der DB
async function fahrplan(p) {
  const u = p.UHR, min = m => Math.round((u + m * MIN) / MIN), tag = "2027-01-13";
  const plan = { ziele: ["München Ost", "Musterhausen"], tage: { [tag]: [[min(-20), 0], [min(6), 0], [min(26), 1], [min(46), 0], [min(66), 0], [min(86), 0]], "2027-01-14": [[min(20 * 60), 0]] } };
  let da = false;
  let s = await p.seite({ hash: "s4", quellen: [...mvg(() => da ? [fahrt(u, 9)] : "aus"), datei("s4-soll", plan), ADRESSE, [S4, { status: 502, json: {} }], [S4DB, { status: 502, json: {} }]] });
  p.eq("MVG weg: die nächsten vier laut Fahrplan, jede so gekennzeichnet", await zeilen(s), ["S4 München Ost laut Fahrplan 6 min 10:36", "S4 Musterhausen laut Fahrplan 26 min 10:56", "S4 München Ost laut Fahrplan 46 min 11:16", "S4 München Ost laut Fahrplan 66 min 11:36"]);
  p.eq("… Kopf und Stand sagen es", await kopf(s), { punkt: "laut Fahrplan", alarm: null, stand: "MVG nicht erreichbar (keine Verbindung) · Zeiten laut Fahrplan, ohne Echtzeit" });
  await s.zeit(7 * MIN); await auf(s, "s4");
  p.eq("… abgefahrene fallen heraus, die Minuten laufen", (await zeilen(s))[0], "S4 Musterhausen laut Fahrplan 19 min 10:56");
  await auf(s, "start");
  p.eq("… Übersicht: Zeit aus dem Fahrplan, nicht „keine Störung“", [(await kachel(s)).includes("10:56"), (await kachel(s)).includes("laut Fahrplan"), (await kachel(s)).includes("keine Störung")], [true, true, false]);
  await auf(s, "s4");
  da = true; await s.zeit(31 * SEK);
  p.eq("MVG wieder da: nur noch deren Fahrten", [(await kopf(s)).stand.endsWith("aktualisiert alle 30 s"), (await zeilen(s)).some(z => z.includes("Fahrplan"))], [true, false]);
  await s.zu();

  s = await p.seite({ hash: "s4", quellen: [...mvg("aus"), datei("s4-soll", plan), ADRESSE, [S4, { status: 502, json: {} }],
    [S4DB, { z: u - MIN, k: { [dbKey(u - 20 * MIN)]: { d: 24 * MIN }, [dbKey(u + 6 * MIN)]: { aus: true }, [dbKey(u + 26 * MIN)]: { d: 5 * MIN } } }]] });
  await s.ruhe();
  p.eq("Fahrplan mit Stand der DB: verspätete noch da, Ausfall und Verspätung", await zeilen(s),
    ["S4 München Ost 4 min +24 · plan 10:10 · DB", "S4 München Ost gestrichen laut DB fällt aus 10:36 · DB", "S4 Musterhausen 31 min +5 · plan 10:56 · DB", "S4 München Ost laut Fahrplan 46 min 11:16"]);
  p.eq("… Stand nennt die DB", (await kopf(s)).stand, "MVG nicht erreichbar (keine Verbindung) · Zeiten laut Fahrplan, Echtzeit von der DB");
  await s.zu();

  for (const [name, datei0] of [["abgelaufen", { ziele: ["München Ost"], tage: { "2027-01-02": [[min(-11 * 24 * 60), 0]] } }], ["unbrauchbar", { tage: [1], ziele: "x" }]]) {
    s = await p.seite({ hash: "s4", quellen: [...mvg("aus"), datei("s4-soll", datei0), ADRESSE, [S4, { status: 502, json: {} }]] });
    p.eq(`Fahrplan ${name}: klare Meldung wie bisher`, await txt(s, "#deps"), "Abfahrten gerade nicht abrufbar (keine Verbindung). Neuer Versuch in 30 s.");
    await s.zu();
  }
}

export default async function (p) {
  await fahrplan(p);
  await abfahrten(p);
  await loch(p);
  await lagen(p);
  await meldungen(p);
  await uebersicht(p);
  await statistik(p);
}
