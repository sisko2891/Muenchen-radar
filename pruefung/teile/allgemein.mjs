// Übergreifendes der Seite: Leiste und Adressen, Rücksprung zur Übersicht, Uhr und Datum, neue Fassung und nächtliches Neuladen,
// Dauerbetrieb mit den Takten der Quellen, Selbsttest-Hinweis, Ausfall aller Quellen, sechs Bildschirmgrößen, CSP, Himmel (js/skin.js),
// kaputter Gerätespeicher – alle Daten erfunden.
// Nicht hier: Privates (PIN, Dienste, Termine, Besuch, Nachtanzeige) und das Innere der Seiten – das prüfen die Teile je Seite.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WURZEL, BASIS, HERKUNFT } from "../browser.mjs";
import { datei, dienstAdresse } from "../welt.mjs";

const SEK = 1e3, MIN = 60e3, STD = 3600e3, TAG = 864e5;
const REITER = ["start", "dienst", "steuern", "haushalt", "freizeit", "auslastung", "wetter", "s4"];
const NAMEN = ["Übersicht", "Dienst", "Steuern", "Haushalt", "Freizeit", "Auslastung", "Wetter", "S4"];
// alte Adressen → Seite (die früheren Reiter „Bäder“, „P+R“ und „Robby“ sind in „Auslastung“ bzw. „Haushalt“ aufgegangen)
const ALT = { live: "s4", kino: "freizeit", events: "freizeit", aubing: "start", baeder: "auslastung", pr: "auslastung", robby: "haushalt", sauger: "haushalt" };
const GROESSEN = [[1180, 820, "Wand"], [1180, 640, "Wand niedrig"], [1024, 768, "Tablet quer"], [820, 1180, "Hochformat"], [390, 844, "Handy"], [360, 740, "Handy schmal"]];
// Zeitpunkt in München (Winterzeit: UTC+1, sommer: UTC+2)
const berlin = (j, mo, t, h = 0, m = 0, sek = 0, sommer = false) => Date.UTC(j, mo - 1, t, h - (sommer ? 2 : 1), m, sek);
const iso = t => new Date(t).toISOString();
// Uhr bis zu einem festen Zeitpunkt vorstellen (unabhängig davon, wie lange die Schritte davor in echt gedauert haben)
const bis = async (s, t) => { const j = await s.jetzt(); if (t > j) await s.zeit(t - j); };
const tab = r => `#nav a[data-p="${r}"]`;
// der Router reagiert auf „hashchange“ (kommt kurz nach dem Tipp): abwarten, bis die Seite gewechselt hat
const luft = s => s.js(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))));
const auf = async (s, r) => { await s.tippe(tab(r)); await s.warte(r => document.documentElement.dataset.seite === r, { was: "Seite „" + r + "“ offen" }, r); };
// Ansichten für Prüfungen, die alle Seiten durchgehen: „Auslastung“ je Teil – „auslastung“ mit „Bäder“, „pr“ mit „P+R“ (früher
// eigene Reiter). zeigeSicht öffnet die Seite über die Leiste und wählt den Teil über den Umschalter (die Wahl bleibt gemerkt)
const AUSL_SICHT = { auslastung: "baeder", pr: "pr" };
const SICHTEN = REITER.flatMap(r => r === "auslastung" ? ["auslastung", "pr"] : [r]);
const seiteVon = v => AUSL_SICHT[v] ? "auslastung" : v;
const sektion = v => AUSL_SICHT[v] ? `section[data-teil="${AUSL_SICHT[v]}"]` : `section[data-seite="${v}"]`;
async function zeigeSicht(s, v) {
  const t = AUSL_SICHT[v];
  await auf(s, seiteVon(v));
  if (t && await s.js(t => document.querySelector("#ausl-t-" + t).getAttribute("aria-selected") !== "true", t)) {
    await s.tippe("#ausl-t-" + t);
    await s.warte(t => !document.querySelector(`section[data-teil="${t}"]`).hidden, { was: "Teil „" + t + "“ offen" }, t);
  }
}
const gehe = async (s, h) => { await s.gehe(h); await luft(s); };

// welche Seite gerade steht: Adresse, Kennung am Dokument, sichtbare Seiten, markierter Knopf der Leiste
const stand = s => s.js(() => ({ hash: location.hash, seite: document.documentElement.dataset.seite,
  offen: [...document.querySelectorAll("section[data-seite]")].filter(x => x.getBoundingClientRect().height > 0).map(x => x.dataset.seite).join(","),
  aktiv: [...document.querySelectorAll('#nav a[aria-current="page"]')].map(a => a.dataset.p).join(",") }));
const soll = (r, hash = "#" + r) => ({ hash, seite: r, offen: r, aktiv: r });
const wo = async s => (await stand(s)).seite;

// ---------- nachgestellte Quellen
// Abfahrt der S4, wie sie die MVG liefert (Form aus js/app/s4.js: loadDeps, renderDeps)
const fahrt = (t, o = {}) => ({ plannedDepartureTime: t, realtime: true, delayInMinutes: 0, realtimeDepartureTime: t, transportType: "SBAHN", label: "S4", network: "ddb", trainType: "",
  destination: "Ebersberg", cancelled: false, sev: false, platform: 2, platformChanged: false, messages: [], infos: [], occupancy: "UNKNOWN", stopPointGlobalId: "de:09162:1710:2:2", ...o });
// alle 20 min eine S4, nur kommende (wie die MVG) – jetzt = Uhr der Seite
const abfahrten = jetzt => [0, 1, 2, 3, 4].map(i => fahrt((Math.floor(jetzt / (20 * MIN)) + i) * 20 * MIN + 4 * MIN)).filter(d => d.plannedDepartureTime > jetzt).slice(0, 4);
const ADRESSEN = ["daten", "heizung", "licht", "weg", "sauger", "musik"].map(n => datei(n, { url: dienstAdresse(n) }));
const selbsttest = (t, punkte = [], ok = !punkte.some(x => x.ok === false)) => datei("selbsttest", { t: iso(t), ok, punkte });
// amtliche Warnung, wie Bright Sky sie liefert (Felder aus js/app/warnung.js: warnungBerechnen)
const warnung = (uhr, o = {}) => ({ id: 1, alert_id: "erfunden-1", effective: iso(uhr - STD), onset: iso(uhr - STD), expires: iso(uhr + 6 * STD), category: "met", urgency: "immediate", severity: "severe", certainty: "likely",
  event_de: "ORKANBÖEN", headline_de: "Amtliche UNWETTERWARNUNG vor ORKANBÖEN", description_de: "Es treten Orkanböen bis 120 km/h auf.", instruction_de: "Aufenthalt im Freien vermeiden.", ...o });
// Welt, in der alles antwortet (Adressdateien der Dienste da, aber kein Passwort auf dem Gerät): für Dauerbetrieb und CSP.
// zeit() liefert die Uhr der Seite; Kino bleibt wie in der Grundwelt „nicht erreichbar“.
const volleWelt = (uhr, zeit) => [
  [/^https:\/\/kntkapi\.apps\.stroeermb\.de\/api\/cinema\/\d+\/$/, { name: "Kino", movies: [], showtimes: [] }],   // antwortet: sonst fragte die Seite nach („nachholen“)
  [/^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/departures/, async () => abfahrten(await zeit())],
  [/^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/messages/, []],
  [/^https:\/\/katzingers-daten\.katzingers-castle\.workers\.dev\/s4$/, { status: 502, json: { error: "Zähler gerade nicht erreichbar" } }],
  ...ADRESSEN, selbsttest(uhr - TAG, [{ k: "seite", ok: true, text: "Seite erreichbar, Skripte passen" }]),
  datei("pollen", { stand: iso(uhr), tage: {} }), datei("ferien", { stand: iso(uhr), ferien: [] }), datei("programm", { stand: iso(uhr), quellen: {}, kinoevents: [], bergson: [] }), datei("kino", { stand: iso(uhr), mathaeser: [] }),
];
// Zähler der Abrufe je Quelle (Rechner + Weg, Meldungen getrennt nach „nur laufende“ und „alle“)
const zaehlen = (s, ab = 0) => { const z = {};
  for (const a of s.abrufe.slice(ab)) { const u = new URL(a.url), k = (u.origin === HERKUNFT ? "" : u.host) + u.pathname.replace("/Muenchen-radar", "") + (u.searchParams.has("messageTypes") ? "?laufend" : ""); z[k] = (z[k] || 0) + 1; }
  return z; };

// ---------- Leiste und Adressen (Hash-Router)
async function leiste(p) {
  let s = await p.seite();
  p.eq("Start ohne Adresse: Übersicht", await stand(s), soll("start", ""));
  p.eq("Leiste: acht Seiten in fester Reihenfolge", await s.js(() => [...document.querySelectorAll("#nav a[data-p]")].map(a => a.dataset.p + "=" + a.textContent.trim())), REITER.map((r, i) => r + "=" + NAMEN[i]));
  p.eq("Leiste: jedes Symbol ein Strichbild 24×24", await s.js(() => [...document.querySelectorAll("#nav a[data-p]")].map(a => a.querySelector("svg")?.getAttribute("viewBox"))), REITER.map(() => "0 0 24 24"));
  p.eq("Seite: kein Link mehr auf die alten Reiter (#baeder, #pr, #robby, #sauger)", await s.js(() => document.querySelectorAll('a[href="#baeder"], a[href="#pr"], a[href="#robby"], a[href="#sauger"], a[data-p="baeder"], a[data-p="pr"], a[data-p="robby"]').length), 0);
  for (const r of [...REITER.slice(1), "start"]) {
    await auf(s, r);
    p.eq(`Leiste: Tipp auf „${r}“ zeigt genau diese Seite und markiert sie`, await stand(s), soll(r));
  }
  await auf(s, "wetter");
  await s.tippe("#crest"); await luft(s);
  p.eq("Wappen: zurück zur Übersicht", await stand(s), soll("start"));
  for (const h of ["gibtsnicht", "constructor", "__proto__", "S4", "s4?x=1"]) {
    await auf(s, "s4");
    await gehe(s, h);
    p.eq(`Adresse: unbekanntes „#${h}“ führt zur Übersicht`, await stand(s), soll("start"));
  }
  for (const [alt, neu] of Object.entries(ALT)) {
    await auf(s, "dienst");
    await gehe(s, alt);
    p.eq(`Adresse: alte „#${alt}“ zeigt „${neu}“ und steht danach auch so in der Adresse`, await stand(s), soll(neu));
  }
  await s.zu();

  // Zurück und Vor des Browsers
  s = await p.seite();
  const schritt = async (richtung, hash) => { await s.js(r => history[r](), richtung); await s.warte(h => location.hash === h, { was: `${richtung} → „${hash}“` }, hash); await s.ruhe(); };
  await auf(s, "wetter"); await auf(s, "s4");
  await schritt("back", "#wetter"); p.eq("Zurück: von „s4“ auf „wetter“", await stand(s), soll("wetter"));
  await schritt("back", ""); p.eq("Zurück: von „wetter“ auf die Übersicht", await stand(s), soll("start", ""));
  await schritt("forward", "#wetter"); p.eq("Vor: wieder „wetter“", await stand(s), soll("wetter"));
  await schritt("forward", "#s4"); p.eq("Vor: wieder „s4“", await stand(s), soll("s4"));
  await s.zu();
  s = await p.seite();
  await gehe(s, "live");
  p.eq("Alte Adresse: „#live“ zeigt die S4", await stand(s), soll("s4"));
  await s.js(() => history.back()); await s.warte(() => location.hash === "", { was: "zurück zur Seite ohne Adresse" }); await s.ruhe();
  p.eq("Alte Adresse: Zurück führt nicht wieder auf „#live“ (kein Kreis)", await stand(s), soll("start", ""));
  await s.zu();

  // Lesezeichen: Seite gleich mit Adresse öffnen
  for (const [h, r] of [["wetter", "wetter"], ["sauger", "haushalt"], ["robby", "haushalt"], ["baeder", "auslastung"], ["pr", "auslastung"], ["quatsch", "start"]]) {
    s = await p.seite({ hash: h });
    p.eq(`Lesezeichen „#${h}“ öffnet „${r}“`, await stand(s), soll(r));
    await s.zu();
  }
}

// ---------- Auslastung: Umschalter „Bäder | P+R“ statt des Titels, Wahl bleibt auf dem Gerät (ohne Wahl Bäder), alte Adressen
// #baeder und #pr wählen ihren Teil. Was dabei abgerufen wird, prüfen die Teile „baeder“ und „pr“.
const ausl = s => s.js(() => ({ teile: [...document.querySelectorAll('section[data-seite="auslastung"]')].filter(x => x.getBoundingClientRect().height > 0).map(x => x.dataset.teil).join(","),
  reiter: [...document.querySelectorAll('#ausl-um [role="tab"]')].map(b => `${b.dataset.teil}:${b.getAttribute("aria-selected")}:${b.tabIndex}`).join(" "),
  kopf: document.querySelector("#ausl-um")?.closest("section[data-teil]")?.dataset.teil ?? null, gemerkt: localStorage.getItem("auslTeil") }));
const teilSoll = (t, gemerkt = JSON.stringify(t)) => ({ teile: t, reiter: t === "pr" ? "baeder:false:-1 pr:true:0" : "baeder:true:0 pr:false:-1", kopf: t, gemerkt });
async function auslastung(p) {
  let s = await p.seite({ hash: "auslastung" });
  p.eq("Auslastung: ohne Wahl der Teil „Bäder“, der Umschalter steht in seiner Überschrift", await ausl(s), teilSoll("baeder", null));
  p.eq("Auslastung: Umschalter als Reiterliste mit zwei Reitern, je mindestens 44 × 44 px", await s.js(() => { const u = document.querySelector("#ausl-um");
    return [u.getAttribute("role"), u.getAttribute("aria-label"), u.parentElement.tagName, ...[...u.querySelectorAll("button")].map(b => { const q = b.getBoundingClientRect(); return [b.getAttribute("role"), b.textContent, b.getAttribute("aria-controls"), q.width >= 44 && q.height >= 44]; })]; }),
    ["tablist", "Auslastung", "H2", ["tab", "Bäder", "ausl-baeder", true], ["tab", "P+R", "ausl-pr", true]]);
  p.eq("Auslastung: neben dem Umschalter bleibt die Zeile „Stand …“ des Teils", await s.js(() => [...document.querySelector("#ausl-baeder>h2").children].map(e => e.id).filter(Boolean)), ["ausl-um", "bd-stand", "bd-wahl-k"]);
  await s.tippe("#ausl-t-pr"); await luft(s);
  p.eq("Umschalten auf „P+R“: nur dieser Teil zu sehen, Umschalter in seiner Überschrift, Wahl gemerkt", [await ausl(s), await stand(s)], [teilSoll("pr"), soll("auslastung")]);
  p.eq("„P+R“: Zeile „Stand …“ und „Auswahl“ bleiben neben dem Umschalter", await s.js(() => [...document.querySelector("#ausl-pr>h2").children].map(e => e.id).filter(Boolean)), ["ausl-um", "pr-stand", "pr-wahl-k"]);
  await s.neuLaden();
  p.eq("neu geladen: die Wahl „P+R“ bleibt", [await ausl(s), await stand(s)], [teilSoll("pr"), soll("auslastung")]);
  await auf(s, "wetter"); await auf(s, "auslastung");
  p.eq("andere Seite und zurück: „P+R“ bleibt gewählt", await ausl(s), teilSoll("pr"));
  // Tastatur wie bei Reitern: Pfeile wechseln den Teil, der Fokus bleibt auf dem Umschalter
  await s.js(() => document.querySelector("#ausl-t-pr").focus());
  await s.taste("ArrowLeft"); await luft(s);
  p.eq("Tastatur: Pfeil links wählt „Bäder“, der Fokus wandert mit", [await ausl(s), await s.js(() => document.activeElement?.id)], [teilSoll("baeder"), "ausl-t-baeder"]);
  await s.taste("End"); await luft(s);
  p.eq("Tastatur: Ende wählt „P+R“", [(await ausl(s)).teile, await s.js(() => document.activeElement?.id)], ["pr", "ausl-t-pr"]);
  await s.tippe("#ausl-t-pr"); await luft(s);
  p.eq("Tipp auf den schon gewählten Teil ändert nichts", await ausl(s), teilSoll("pr"));
  // alte Adressen wählen ihren Teil – auch, wenn die Seite schon offen ist
  await gehe(s, "baeder");
  p.eq("alte Adresse „#baeder“: Auslastung mit „Bäder“, gemerkt", [await stand(s), await ausl(s)], [soll("auslastung"), teilSoll("baeder")]);
  await gehe(s, "pr");
  p.eq("alte Adresse „#pr“: Auslastung mit „P+R“, gemerkt", [await stand(s), await ausl(s)], [soll("auslastung"), teilSoll("pr")]);
  await s.zu();
  s = await p.seite({ hash: "baeder", speicher: { auslTeil: JSON.stringify("pr") } });
  p.eq("Lesezeichen „#baeder“ wählt „Bäder“, auch wenn zuletzt „P+R“ gewählt war", [await stand(s), await ausl(s)], [soll("auslastung"), teilSoll("baeder")]);
  await s.zu();
  // kaputte bzw. unbekannte Wahl im Speicher: Bäder
  for (const w of ["{kaputt", JSON.stringify("robby"), JSON.stringify(["pr"]), JSON.stringify("constructor")]) {
    s = await p.seite({ hash: "auslastung", speicher: { auslTeil: w } });
    p.eq(`Wahl im Speicher unbrauchbar (${w}): „Bäder“`, (await ausl(s)).teile, "baeder");
    await s.zu();
  }
  // die Wahl ist kein Geheimnis: auch im Besuchsmodus gemerkt
  s = await p.seite({ hash: "auslastung", speicher: { besuch: "true" } });
  await s.tippe("#ausl-t-pr"); await luft(s);
  p.eq("Besuchsmodus: Umschalten geht und wird gemerkt", await ausl(s), teilSoll("pr"));
  await s.zu();
}

// ---------- nach 2 min ohne Bedienung zurück zur Übersicht (Takt alle 15 s; Regel: inBedienung in js/app/wand.js)
async function ruecksprung(p) {
  let s = await p.seite({ hash: "s4", quellen: [datei("heizung", { url: dienstAdresse("heizung") })] });   // Adresse der Heizung bekannt: das Passwortfeld auf „Steuern“ steht da
  const t0 = await s.jetzt();
  await bis(s, t0 + 100 * SEK);
  p.eq("Rücksprung: Lesezeichen „#s4“ bleibt 100 s nach dem Öffnen stehen (Öffnen zählt als Bedienung)", await stand(s), soll("s4"));
  await bis(s, t0 + 140 * SEK);
  p.eq("Rücksprung: nach gut 2 min ohne Bedienung steht die Übersicht da", await stand(s), soll("start"));

  // Berührung, Taste und Mausrad zählen als Bedienung und halten die Seite offen
  await auf(s, "wetter");
  await s.zeit(110 * SEK);
  p.eq("Rücksprung: 110 s nach dem Tipp steht „wetter“ noch", await wo(s), "wetter");
  await s.tippe('section[data-seite="wetter"] h2');
  await s.zeit(110 * SEK);
  p.eq("Rücksprung: eine Berührung dazwischen hält die Seite offen", await wo(s), "wetter");
  await s.taste("Shift");
  await s.zeit(110 * SEK);
  p.eq("Rücksprung: ein Tastendruck dazwischen ebenso", await wo(s), "wetter");
  await s.js(() => { window.__rad = new Promise(r => addEventListener("wheel", () => r(1), { once: true, passive: true })); });
  await s.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: 600, y: 400, deltaX: 0, deltaY: 30 });
  await Promise.race([s.js(() => window.__rad), new Promise(r => setTimeout(r, 5000))]);      // das Mausrad kommt erst mit dem nächsten Bild an – vorher darf die Uhr nicht weiter
  await s.zeit(110 * SEK);
  p.eq("Rücksprung: das Mausrad ebenso", await wo(s), "wetter");
  await s.zeit(30 * SEK);
  p.eq("Rücksprung: danach geht es von „wetter“ zurück", await stand(s), soll("start"));
  // ein bloßer Wechsel der Adresse ist keine Bedienung
  await s.zeit(2 * MIN);
  await gehe(s, "freizeit");
  p.eq("Rücksprung: Adresse von Hand gewechselt – „freizeit“ steht da", await wo(s), "freizeit");
  await s.zeit(16 * SEK);
  p.eq("Rücksprung: ohne Berührung springt die Seite beim nächsten Takt (15 s) zurück", await wo(s), "start");

  // Fokus in einem leeren Feld hält die Seite nicht fest: nach 2 min gibt das Feld den Fokus ab
  const fokus = () => s.js(() => document.activeElement?.id || "");
  await auf(s, "freizeit"); await s.tippe("#kw-input");
  p.eq("Rücksprung: Feld der Merkliste hat den Fokus", await fokus(), "kw-input");
  await s.zeit(100 * SEK);
  p.eq("Rücksprung: leeres Feld mit Fokus – nach 100 s unverändert", [await wo(s), await fokus()], ["freizeit", "kw-input"]);
  await s.zeit(50 * SEK);
  p.eq("Rücksprung: leeres Feld gibt den Fokus ab, die Übersicht steht da", [await wo(s), await fokus()], ["start", ""]);
  // begonnene Eingabe (Text) bleibt stehen
  await auf(s, "freizeit"); await s.tippe("#kw-input"); await s.schreibe("#kw-input", "Chorprobe");
  await s.zeit(6 * MIN);
  p.eq("Rücksprung: begonnene Eingabe bleibt auch nach 6 min stehen", [await wo(s), await fokus(), await s.js(() => document.querySelector("#kw-input").value)], ["freizeit", "kw-input", "Chorprobe"]);
  await s.tippe('section[data-seite="freizeit"] h2');   // woanders hingetippt: Feld verliert den Fokus
  await s.zeit(140 * SEK);
  p.eq("Rücksprung: Feld verlassen – nach 2 min zurück", await wo(s), "start");
  // ein liegen gebliebenes Passwort wird nach 5 min geleert (nichts davon wird gesendet)
  await auf(s, "steuern"); await s.tippe("#heat-pin"); await s.schreibe("#heat-pin", "passwort-1");
  await s.zeit(4 * MIN);
  p.eq("Rücksprung: getipptes, nicht abgeschicktes Passwort steht nach 4 min noch im Feld", [await wo(s), await s.js(() => document.querySelector("#heat-pin").value)], ["steuern", "passwort-1"]);
  await s.zeit(80 * SEK);
  p.eq("Rücksprung: nach 5 min ist das Passwortfeld geleert und die Übersicht steht da", [await wo(s), await s.js(() => document.querySelector("#heat-pin").value)], ["start", ""]);
  p.eq("Rücksprung: das liegen gebliebene Passwort ging nirgends hin", s.abrufe.filter(a => /workers\.dev/.test(a.url) || a.text.includes("passwort-1") || Object.values(a.kopf).some(v => String(v).includes("passwort-1"))).length, 0);
  await s.zu();
}

// ---------- Uhr und Datum (immer Zeit in München, gleich in welcher Zone das Gerät steht)
async function uhr(p) {
  const zeigt = async s => [await s.text("#clock"), await s.text("#heute-dat")];
  let s = await p.seite({ zone: "America/New_York" });
  p.eq("Uhr: 10:30 Uhr am Mittwoch, 13. Januar (Gerät in anderer Zeitzone)", await zeigt(s), ["10:30", "Mittwoch, 13. Januar"]);
  await bis(s, p.UHR + 65 * SEK);
  p.eq("Uhr: läuft weiter", await zeigt(s), ["10:31", "Mittwoch, 13. Januar"]);
  await s.zu();
  // jeder Wochentag: Datum im Kopf von „Heute“ und Wochentag im Fokus der Übersicht (ohne PIN)
  const tage = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
  for (let i = 0; i < 7; i++) {
    s = await p.seite({ uhr: berlin(2027, 1, 18 + i, 12, 0), zone: i % 2 ? "Pacific/Auckland" : "Europe/Berlin" });
    p.eq(`Datum: ${tage[i]}, ${18 + i}. Januar`, [await s.text("#heute-dat"), await s.js(() => document.querySelector("#fokus .lab")?.textContent)], [`${tage[i]}, ${18 + i}. Januar`, tage[i]]);
    await s.zu();
  }
  // Tageswechsel
  let t = berlin(2027, 2, 28, 23, 59, 40);
  s = await p.seite({ uhr: t });
  p.eq("Tageswechsel: kurz vor Mitternacht am Sonntag, 28. Februar", await zeigt(s), ["23:59", "Sonntag, 28. Februar"]);
  await bis(s, t + 30 * SEK);
  p.eq("Tageswechsel: nach Mitternacht 00:00 und Montag, 1. März", await zeigt(s), ["00:00", "Montag, 1. März"]);
  p.eq("Tageswechsel: auch der Fokus nennt den neuen Tag", await s.js(() => document.querySelector("#fokus .lab")?.textContent), "Montag");
  await s.zu();
  t = berlin(2027, 12, 31, 23, 59, 40);
  s = await p.seite({ uhr: t, speicher: { svAus: "2028" } });   // ohne Feuerwerk (feuerwerk.mjs)
  await bis(s, t + 30 * SEK);
  p.eq("Jahreswechsel: Samstag, 1. Januar – mit Feiertag im Kopf von „Heute“", [...await zeigt(s), await s.text("#heute-ft")], ["00:00", "Samstag, 1. Januar", "Neujahr"]);
  await s.zu();
  // Sommerzeit und die beiden Umstellungen
  s = await p.seite({ uhr: Date.UTC(2027, 6, 15, 12, 0), zone: "UTC" });
  p.eq("Sommerzeit: 12:00 UTC ist 14:00 Uhr in München", await zeigt(s), ["14:00", "Donnerstag, 15. Juli"]);
  await s.zu();
  t = Date.UTC(2027, 2, 28, 0, 59, 40);
  s = await p.seite({ uhr: t });
  p.eq("Zeitumstellung im März: 01:59 Uhr", await zeigt(s), ["01:59", "Sonntag, 28. März"]);
  await bis(s, t + 30 * SEK);
  p.eq("Zeitumstellung im März: danach 03:00 Uhr", await zeigt(s), ["03:00", "Sonntag, 28. März"]);
  await s.zu();
  t = Date.UTC(2027, 9, 31, 0, 59, 40);
  s = await p.seite({ uhr: t });
  p.eq("Zeitumstellung im Oktober: 02:59 Uhr Sommerzeit", await zeigt(s), ["02:59", "Sonntag, 31. Oktober"]);
  await bis(s, t + 30 * SEK);
  p.eq("Zeitumstellung im Oktober: danach noch einmal 02:00 Uhr", await zeigt(s), ["02:00", "Sonntag, 31. Oktober"]);
  await s.zu();
}

// ---------- neue Fassung der Seite, Neuladen um 3:30
// Die Seite holt ihre eigene Adresse (20 s nach dem Start, dann stündlich) und vergleicht den Text; weicht er ab, lädt sie neu,
// sobald 2 min niemand bedient hat – und nur, wenn sie erreichbar ist.
const HTML = readFileSync(join(WURZEL, "index.html"), "utf8");
function eigeneSeite() {
  const q = { neu: "", da: true };
  q.quelle = [u => u.href === BASIS, () => q.da ? { kopf: { "content-type": "text/html; charset=utf-8" }, text: HTML + q.neu } : "aus"];
  return q;
}
const markieren = s => s.js(() => { window.__marke = 1; });
const marke = s => s.js(() => window.__marke === 1);   // weg, sobald die Seite neu geladen hat
// Uhr vorstellen über einen Zeitpunkt, an dem die Seite sich selbst neu lädt: Das bricht den Aufruf im Gerüst ab, und die Uhr
// des Gerüsts merkt sich den Versatz erst am Ende – deshalb vorher von Hand merken (sonst spränge die Uhr beim Neuladen zurück).
async function zeitMitNeuladen(s, ms) {
  await s.js(m => sessionStorage.setItem("__uhr", String(+sessionStorage.getItem("__uhr") + m)), ms);
  await s.js(`__uhr.vor(${ms})`).catch(() => {});
  await s.warte(() => document.readyState === "complete" && window.__marke !== 1 && !!window.__uhr && document.querySelector("#clock")?.textContent.includes(":"), { was: "Seite hat sich neu geladen" });
  await s.ruhe(120);
}
async function fassung(p) {
  const q = eigeneSeite(), s = await p.seite({ quellen: [q.quelle] }), t0 = await s.jetzt();
  const geholt = () => s.abrufe.filter(a => a.url === BASIS).length, programm = () => s.abrufe.filter(a => a.url === BASIS + "js/app.js").length;
  await markieren(s);
  await bis(s, t0 + 10 * SEK);
  p.eq("Fassung: in den ersten Sekunden holt die Seite sich nicht selbst", geholt(), 1);
  await bis(s, t0 + 30 * SEK);
  p.eq("Fassung: 20 s nach dem Start merkt sie sich ihren Stand (ein Abruf der eigenen Adresse)", geholt(), 2);
  p.eq("Fassung: der Abruf ist ein einfaches GET ohne Zusätze", [s.abrufe.filter(a => a.url === BASIS)[1].methode, s.abrufe.filter(a => a.url === BASIS)[1].text], ["GET", ""]);
  q.neu = "<!-- neue Fassung -->";
  await bis(s, t0 + 59 * MIN + 20 * SEK);
  p.eq("Fassung: bis zur stündlichen Prüfung fällt die neue Fassung nicht auf", [geholt(), await marke(s)], [2, true]);
  await s.tippe("#clock");                               // jemand bedient die Wand
  await bis(s, t0 + 60 * MIN + 20 * SEK);
  p.wahr("Fassung: stündlich wird die Seite erneut geholt", geholt() >= 3);
  p.eq("Fassung: neue Fassung erkannt, aber während der Bedienung wird nicht neu geladen", await marke(s), true);
  q.da = false;                                          // WLAN weg
  await bis(s, t0 + 62 * MIN + 20 * SEK);
  p.eq("Fassung: 2 min nach der letzten Berührung, Seite nicht erreichbar – kein Neuladen (sonst stünde eine Fehlerseite da)", [await marke(s), /^\d\d:\d\d$/.test(await s.text("#clock"))], [true, true]);
  q.da = true;
  await zeitMitNeuladen(s, MIN);
  p.eq("Fassung: wieder erreichbar – die Seite lädt innerhalb einer Minute neu", [await marke(s), programm()], [false, 2]);
  p.eq("Fassung: danach läuft die neue Fassung", await s.js(() => [...document.childNodes].some(n => n.nodeType === 8 && n.data.includes("neue Fassung"))), true);
  p.eq("Fassung: nach dem Neuladen steht die Übersicht da, die Uhr läuft weiter", [(await stand(s)).seite, await s.text("#clock")], ["start", "11:33"]);
  await s.zu();
}
async function nachts(p) {
  const q = eigeneSeite(), t = berlin(2027, 1, 14, 3, 0, 0), um = (m, sek = 0) => t + m * MIN + sek * SEK;
  const s = await p.seite({ uhr: um(24), quellen: [q.quelle] });
  await markieren(s);
  await bis(s, um(29, 20));
  p.eq("Nachts: vor 3:30 Uhr kein Neuladen", await marke(s), true);
  await s.tippe("#clock");                               // jemand steht gerade davor
  await bis(s, um(30, 40));
  p.eq("Nachts: um 3:30 Uhr wird gerade bedient – kein Neuladen", await marke(s), true);
  q.da = false;
  await bis(s, um(32, 40));
  p.eq("Nachts: 2 min später ist die Seite nicht erreichbar – sie bleibt stehen", [await marke(s), (await s.text("#clock")).slice(0, 4)], [true, "03:3"]);
  q.da = true;
  await bis(s, um(41, 40));
  p.eq("Nachts: der nächste Versuch kommt erst nach 10 min", await marke(s), true);
  await zeitMitNeuladen(s, MIN);
  p.eq("Nachts: dann lädt die Seite neu", [await marke(s), s.abrufe.filter(a => a.url === BASIS + "js/app.js").length, await s.text("#clock")], [false, 2, "03:42"]);
  await markieren(s);
  await s.zeit(5 * MIN);
  p.eq("Nachts: danach kein weiteres Neuladen in dieser Nacht", await marke(s), true);
  await s.zu();
}

// ---------- Dauerbetrieb: vier Stunden am Stück, Takte der Quellen (README „Dauerbetrieb an der Wand“, Tabelle „Bausteine“)
async function dauerbetrieb(p) {
  const t = berlin(2027, 1, 13, 20, 2, 0);
  let s = null;
  s = await p.seite({ uhr: t, quellen: volleWelt(t, async () => { try { return s ? await s.jetzt() : t; } catch { return t; } }) });
  await markieren(s);
  await bis(s, t + 5 * MIN);                             // Anlauf vorbei (Selbsttest nach 4 s, Warnungen nach 5 s, eigene Fassung nach 20 s)
  let ab = s.abrufe.length;
  await s.zeit(STD);
  const h1 = zaehlen(s, ab), jeStunde = { "www.mvg.de/api/bgw-pt/v3/messages?laufend": 30, "api.open-meteo.com/v1/forecast": 4, "air-quality-api.open-meteo.com/v1/air-quality": 2,
    "api.brightsky.dev/alerts": 6, "api.brightsky.dev/radar": 6, "/": 1, "/data/programm.json": 1, "/data/kino.json": 1, "/data/pollen.json": 1, "/data/ferien.json": 1, "kntkapi.apps.stroeermb.de/api/cinema/3209/": 1, "kntkapi.apps.stroeermb.de/api/cinema/1081/": 1,
    // Datenstand alle 15 min: zuerst aus dem Projekt, das hier fehlt (404) – dann die Fassung der Seite
    "raw.githubusercontent.com/sisko2891/main/data/quellen.json": 4, "/data/quellen.json": 4 };
  p.wahr(`Takt je Stunde: Abfahrten alle 30 s (${h1["www.mvg.de/api/bgw-pt/v3/departures"]} Abrufe)`, [120, 121].includes(h1["www.mvg.de/api/bgw-pt/v3/departures"]));
  for (const [k, n] of Object.entries(jeStunde)) p.eq(`Takt je Stunde: ${k}`, h1[k] || 0, n);
  // alle Meldungen (auch geplante): gedacht alle 30 min, geprüft im 2-min-Takt der laufenden Meldungen – ein oder zwei Abrufe je Stunde
  p.wahr("Takt je Stunde: alle Meldungen der MVG höchstens zweimal", [1, 2].includes(h1["www.mvg.de/api/bgw-pt/v3/messages"]));
  const bekannt = new Set([...Object.keys(jeStunde), "www.mvg.de/api/bgw-pt/v3/departures", "www.mvg.de/api/bgw-pt/v3/messages", "/data/kino-germering.json", "/img/burg.svg"]);
  p.eq("Dauerbetrieb: in einer ruhigen Stunde keine weiteren Abrufe (kein Dienst ohne Passwort, keine Adressdatei erneut)", Object.keys(h1).filter(k => !bekannt.has(k)), []);
  const gross1 = await s.js(() => ({ zeitgeber: __uhr.zahl(), knoten: document.querySelectorAll("*").length }));
  await s.zeit(3 * STD);
  const h6 = zaehlen(s, ab);
  p.eq("Takt in 4 Stunden: laufende Meldungen alle 2 min, Wetter alle 15 min, Luft alle 30 min, Warnungen und Radar (Aubing) alle 10 min, eigene Fassung stündlich, Datenstand alle 15 min",
    ["www.mvg.de/api/bgw-pt/v3/messages?laufend", "api.open-meteo.com/v1/forecast", "air-quality-api.open-meteo.com/v1/air-quality", "api.brightsky.dev/alerts", "api.brightsky.dev/radar", "/", "raw.githubusercontent.com/sisko2891/main/data/quellen.json"].map(k => h6[k] || 0), [120, 16, 8, 24, 24, 4, 16]);
  p.wahr("Takt in 4 Stunden: Abfahrten alle 30 s", Math.abs(h6["www.mvg.de/api/bgw-pt/v3/departures"] - 480) <= 2);
  p.eq("Dauerbetrieb: in 4 Stunden kein Abruf bei einem der eigenen Dienste (ohne Passwort)", s.an(/workers\.dev/).length, 0);
  await bis(s, berlin(2027, 1, 14, 0, 7, 20));   // unter Last hält die Uhr während der Abrufe kurz an – auf die volle Minute nachziehen
  p.eq("Dauerbetrieb: nach 4 Stunden ist es 00:07 Uhr am nächsten Tag", [await s.text("#clock"), await s.text("#heute-dat"), (await stand(s)).seite], ["00:07", "Donnerstag, 14. Januar", "start"]);
  p.eq("Dauerbetrieb: ohne neue Fassung lädt die Seite nicht neu", await marke(s), true);
  const gross6 = await s.js(() => ({ zeitgeber: __uhr.zahl(), knoten: document.querySelectorAll("*").length }));
  p.wahr(`Dauerbetrieb: keine Zeitgeber sammeln sich an (${gross1.zeitgeber} → ${gross6.zeitgeber})`, gross6.zeitgeber <= gross1.zeitgeber + 3);   // einzelne laufende Fristen schwanken, ein Leck wären Hunderte
  p.wahr(`Dauerbetrieb: die Seite wächst nicht (Elemente ${gross1.knoten} → ${gross6.knoten})`, gross6.knoten <= gross1.knoten * 1.05);
  p.eq("Dauerbetrieb: die Abfahrten sind auch nach Mitternacht frisch (Kachel S4)", (await s.text("#fokus-kacheln")).replace(/\s+/g, " ").includes("00:24"), true);
  await s.zu();
}

// ---------- Hinweis des wöchentlichen Selbsttests (data/selbsttest.json, 4 s nach dem Start) und wo Hinweise stehen dürfen
const XSS = '<img src=x onerror="window.__xss=1">';
const harmlos = s => s.js(() => !window.__xss && !document.querySelector('img[src="x"]'));
async function selbsttestHinweis(p) {
  const pille = async s => (await s.sichtbar("#pill-selbst")) ? [await s.text("#pill-selbst"), await s.js(() => document.querySelector("#pill-selbst").className)] : null;
  const mit = async (quelle, o = {}) => { const s = await p.seite({ quellen: quelle ? [quelle] : [], ...o }); await s.zeit(6 * SEK); return s; };
  const u = p.UHR;
  let s = await mit(selbsttest(u - 2 * TAG, [{ k: "seite", ok: true, text: "Seite erreichbar, Skripte passen" }, { k: "heizung", ok: true, text: "Heizung: in Ordnung" }]));
  p.eq("Selbsttest in Ordnung: kein Hinweis", await pille(s), null);
  await s.zu();
  s = await mit(selbsttest(u - 2 * TAG, [{ k: "seite", ok: true, text: "Seite erreichbar" }, { k: "heizung", ok: false, text: "Heizung: Anmeldung abgelaufen" }, { k: "weg", ok: false, text: "Arbeitsweg " + XSS }]));
  p.eq("Selbsttest mit zwei Problemen: roter Hinweis mit der Anzahl", await pille(s), ["Selbsttest: 2 Probleme", "pill bad"]);
  await s.tippe("#pill-selbst");
  p.eq("Selbsttest: Antippen nennt die Probleme (nur die gescheiterten Punkte, Text wörtlich)", [await s.sichtbar("#toast"), await s.text("#toast-t")], [true, "Heizung: Anmeldung abgelaufen · Arbeitsweg " + XSS]);
  p.eq("Selbsttest: Text aus der Datei wird nicht als HTML ausgeführt", await harmlos(s), true);
  await s.zeit(11 * SEK);
  p.eq("Selbsttest: die Auskunft verschwindet nach 10 s von selbst, der Hinweis bleibt", [await s.sichtbar("#toast"), (await pille(s))?.[0]], [false, "Selbsttest: 2 Probleme"]);
  for (const v of SICHTEN.slice(1)) { await zeigeSicht(s, v); if (await s.sichtbar("#pill-selbst")) p.wahr(`Selbsttest: Hinweis steht nur auf der Übersicht, nicht auf „${v}“`, false); }
  await auf(s, "start");
  p.eq("Selbsttest: zurück auf der Übersicht steht der Hinweis wieder da", (await pille(s))?.[0], "Selbsttest: 2 Probleme");
  await s.zu();
  s = await mit(selbsttest(u - 2 * TAG, Array.from({ length: 13 }, (_, i) => ({ k: "p" + i, ok: false, text: "Punkt " + i }))));
  p.eq("Selbsttest mit 13 Problemen: die Anzahl stimmt (nicht bei 10 gekappt)", await pille(s), ["Selbsttest: 13 Probleme", "pill bad"]);
  await s.tippe("#pill-selbst");
  p.eq("Selbsttest: Antippen nennt höchstens 10 und den Rest als Zahl", await s.text("#toast-t"), Array.from({ length: 10 }, (_, i) => "Punkt " + i).join(" · ") + " · und 3 weitere");
  await s.zu();
  // Datenquellen (daten-…) zeigt der Datenstand selbst, nach der Uhr – der Selbsttest wiederholt sie nicht eine Woche lang
  s = await mit(selbsttest(u - 2 * TAG, [{ k: "seite", ok: true, text: "Seite erreichbar" }, { k: "daten-baeder", ok: false, text: "Bäder-Auslastung: seit 3 h nicht aktuell" },
    { k: "daten-pr", ok: false, text: "P+R-Auslastung: Format der Quelle geändert?" }]));
  p.eq("Selbsttest nur mit nicht aktuellen Datenquellen (daten-…): kein Hinweis", await pille(s), null);
  await s.zu();
  s = await mit(selbsttest(u - 2 * TAG, [{ k: "daten-pr", ok: false, text: "P+R-Auslastung: seit 2 h nicht aktuell" }, { k: "heizung", ok: false, text: "Heizung: Anmeldung abgelaufen" },
    { k: "datenstand", ok: false, text: "Datenstand der Quellen fehlt oder ist nicht lesbar" }]));
  p.eq("Selbsttest mit Datenquelle und anderen Problemen: zählt nur die anderen (auch „Datenstand fehlt“)", await pille(s), ["Selbsttest: 2 Probleme", "pill bad"]);
  await s.tippe("#pill-selbst");
  p.eq("Selbsttest: Antippen nennt die Datenquelle nicht", await s.text("#toast-t"), "Heizung: Anmeldung abgelaufen · Datenstand der Quellen fehlt oder ist nicht lesbar");
  await s.zu();
  s = await mit(selbsttest(u - 12 * TAG, [{ k: "licht", ok: false, text: "Licht: " + "sehr langer Text ".repeat(20) }]), { breite: 390, hoehe: 844 });
  p.eq("Selbsttest mit einem Problem: Einzahl (geht vor „überfällig“)", await pille(s), ["Selbsttest: 1 Problem", "pill bad"]);
  await s.tippe("#pill-selbst");
  p.eq("Selbsttest: langer Text wird auf 120 Zeichen gekürzt", (await s.text("#toast-t")).length, 120);
  p.eq("Selbsttest am Handy: Auskunft passt in die Breite und verdeckt die Leiste nicht", await s.js(() => { const r = document.querySelector("#toast").getBoundingClientRect(), n = document.querySelector("#nav").getBoundingClientRect();
    return [r.left >= 0 && r.right <= innerWidth, r.bottom <= n.top, document.documentElement.scrollWidth <= innerWidth]; }), [true, true, true]);
  await s.zu();
  s = await mit(selbsttest(u - 9 * TAG - STD, [{ k: "seite", ok: true, text: "Seite erreichbar" }]));
  p.eq("Selbsttest älter als 9 Tage: gelber Hinweis „überfällig“", await pille(s), ["Selbsttest überfällig", "pill warn"]);
  await s.tippe("#pill-selbst");
  p.eq("Selbsttest überfällig: Antippen sagt, was zu tun ist", (await s.text("#toast-t")).startsWith("Der letzte Selbsttest ist älter als 9 Tage"), true);
  await s.zu();
  s = await mit(selbsttest(u - 9 * TAG + STD, [{ k: "seite", ok: true, text: "Seite erreichbar" }]));
  p.eq("Selbsttest knapp 9 Tage alt: noch kein Hinweis", await pille(s), null);
  await s.zu();
  s = await mit(null);
  p.eq("Selbsttest: Datei fehlt – kein Hinweis", await pille(s), null);
  await s.zu();
  for (const [name, inhalt] of [["Text statt Liste", { t: iso(u - 20 * TAG), punkte: "kaputt" }], ["Liste statt Objekt", { json: [1, 2] }], ["kein JSON", { text: "<html>Wartung</html>" }], ["Punkte ohne Text", { t: "gestern", ok: false, punkte: [null, 7, { ok: false }, { ok: false, text: 5 }] }]]) {
    s = await mit(datei("selbsttest", inhalt));
    p.eq(`Selbsttest: unbrauchbare Datei (${name}) – kein Hinweis mit Problemen, kein Fehler`, (await pille(s))?.[0]?.includes("Problem") ?? false, false);
    await s.zu();
  }
  // wo Bänder und Hinweise stehen: Unwetter (rot) als Band nur auf der Übersicht, mit Text oben auf „Wetter“, sonst nirgends
  s = await mit(selbsttest(u - 2 * TAG, [{ k: "heizung", ok: false, text: "Heizung: Anmeldung abgelaufen" }]), { welt: { warnungen: [warnung(u)] } });
  const HINWEISE = ["#warnung", "#wx-hinweis", "#wx-warn", "#pill-selbst", "#pill-daten", "#sa-band", "#nz", "#lueft", "#pill-fenster", "#toast", "#night", "#grr"];
  const sichtbare = async () => { const l = []; for (const h of HINWEISE) if (await s.sichtbar(h)) l.push(h); return l.join(" "); };
  for (const v of SICHTEN) {
    await zeigeSicht(s, v);
    p.eq(`Hinweise auf „${v}“ (rote Unwetterwarnung, Selbsttest mit Problem)`, await sichtbare(), v === "start" ? "#warnung #pill-selbst" : v === "wetter" ? "#wx-warn" : "");
  }
  await s.zu();
}

// ---------- nichts erreichbar: keine Fehler, verständliche Meldungen, Erholung
const NUR_SEITE = u => u.origin !== HERKUNFT || u.pathname.includes("/data/");   // alles außer den Dateien der Seite selbst
async function ausfall(p) {
  const q = { aus: true };
  const quellen = [[u => q.aus && NUR_SEITE(u), "aus"],
    [/^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/departures/, () => abfahrten(p.UHR + 10 * MIN)], [/^https:\/\/www\.mvg\.de\/api\/bgw-pt\/v3\/messages/, []]];
  let s = await p.seite({ quellen });
  await s.zeit(6 * SEK);
  const text = async v => (await s.text(sektion(v))).replace(/\s+/g, " ").trim();   // „pr“: Teil „P+R“ der Auslastung
  p.eq("Ausfall: die Übersicht zeigt Uhr und Datum, kein Wetter", [await s.text("#clock"), await s.text("#heute-dat"), await s.sichtbar("#wx-jetzt"), (await s.text("#fokus h1")).replace(/\s+/g, " ")], ["10:30", "Mittwoch, 13. Januar", false, "Mittwoch, 13. Januar"]);
  const erwartet = { wetter: ["Wetter gerade nicht abrufbar, neuer Versuch läuft."],
    s4: ["Abfahrten gerade nicht abrufbar (keine Verbindung). Neuer Versuch in 30 s.", "Störungsmeldungen nicht abrufbar (keine Verbindung).", "Statistik nicht abrufbar (Zähler nicht erreichbar)."],
    freizeit: ["Programm nicht abrufbar (keine Verbindung)."], haushalt: ["Saugroboter-Dienst gerade nicht erreichbar – neuer Versuch läuft."], dienst: ["Dienste gerade nicht erreichbar – neuer Versuch läuft."] };
  for (const v of SICHTEN) {
    await zeigeSicht(s, v);
    const t = await text(v);
    p.eq(`Ausfall: „${v}“ steht da, ohne „undefined“, „NaN“ oder „null“`, [(await stand(s)).offen, /undefined|NaN|\bnull\b|\[object/.test(t)], [seiteVon(v), false]);
    for (const e of erwartet[v] || [])   // die Meldung kommt, sobald der Abruf gescheitert ist – darauf warten statt sofort lesen
      p.eq(`Ausfall: „${v}“ meldet „${e}“`, await s.warte((q, e) => document.querySelector(q).innerText.replace(/\s+/g, " ").includes(e), { was: e }, sektion(v), e).then(() => true, () => false), true);
  }
  // die Quellen kommen wieder (Adressdateien der Dienste fehlen weiter: 404 wie in der Grundwelt)
  q.aus = false;
  await auf(s, "start");
  await s.zeit(2 * MIN + 5 * SEK);
  p.eq("Erholung: nach 2 min steht das Wetter wieder neben der Uhr", [await s.sichtbar("#wx-jetzt"), (await s.text("#wx-jetzt")).trim()], [true, "4°"]);
  await auf(s, "wetter");
  p.eq("Erholung: „Wetter“ zeigt wieder Werte", (await text("wetter")).includes("Teils bewölkt"), true);
  await auf(s, "s4");
  p.eq("Erholung: „S4“ zeigt wieder Abfahrten und Meldungen", [(await s.text("#deps")).includes("Ebersberg"), (await s.text("#msgs")).trim()], [true, "Keine Meldungen zwischen Aubing und Marienplatz."]);
  await s.zu();

  // Quellen antworten, aber unbrauchbar: Die Seite darf an keiner Antwort scheitern (s.zu prüft „keine Fehler in der Seite“)
  const unsinn = { "Fehler 500": { status: 500, text: "Internal Server Error" }, "kein JSON": { text: "<html><body>Wartung</body></html>" }, "leeres Objekt": { json: {} }, "Liste aus Unsinn": { json: [null, 7, "x", {}, []] },
    "falsche Formen": { json: { url: 7, current: "x", hourly: { time: "x", temperature_2m: 5 }, daily: 3, alerts: {}, kinoevents: "x", bergson: 3, tage: [], punkte: {}, t: 5, z: 3, k: 1, baeder: 5, movies: {}, showtimes: 1, stand: [], mathaeser: 5, ferien: "x", seit: {}, quellen: 5 } },
    "halbe Formen": { json: { url: dienstAdresse("daten"), current: {}, hourly: { time: [], temperature_2m: [] }, daily: { time: [null], temperature_2m_max: ["x"], temperature_2m_min: [{}] }, alerts: [null, 5, { severity: "severe" }, { severity: "constructor" }],
      kinoevents: [null, { titel: 5 }, { titel: "Chorprobe", termine: [null, { tag: 5 }, { tag: "2027-01-13", zeiten: "x" }] }],
      bergson: [null, { titel: "Chorprobe", tag: 3 }, { titel: "Probe", tag: "2027-01-13", rubriken: "x", von: 5, bis: "25:00" }], tage: { "2027-01-13": "x" }, punkte: [null], z: { 7: null, 30: 5, alle: "x" }, wochen: "x", movies: [null], showtimes: [null, {}], baeder: [null, {}], bereiche: [], letzter: 5,
      quellen: { a: null, b: { name: "B", grenze: { tag: "x" } }, c: { name: "C", grenze: { tag: 60, nacht: 5 } }, d: { name: "D", grenze: { tag: 60 }, versuch: 5, erfolg: "gestern", ok: "ja", serie: "x", fehler: {}, reiter: 7, hinweis: [] },
        e: { name: "E", reiter: "constructor", grenze: { tag: 60 }, versuch: "2027-01-13T09:00:00Z", ok: false, fehler: "__proto__", code: "x" } } } } };
  for (const [name, antwort] of Object.entries(unsinn)) {
    s = await p.seite({ quellen: [[NUR_SEITE, antwort]] });
    await s.zeit(6 * SEK);
    let alle = true;
    for (const v of SICHTEN) { await zeigeSicht(s, v); if ((await stand(s)).offen !== seiteVon(v)) alle = false; }
    await s.zeit(31 * SEK);
    p.eq(`Unbrauchbare Antworten (${name}): alle Seiten lassen sich öffnen, die Uhr läuft`, [alle, await s.text("#clock")], [true, "10:30"]);
    p.eq(`Unbrauchbare Antworten (${name}): Datenstand ohne „undefined“, „NaN“ oder „null“`, /undefined|NaN|\bnull\b|\[object/.test(await s.js(() => document.querySelector("#datenstand").textContent)), false);
    await s.zu();
  }
}

// ---------- sechs Bildschirmgrößen × acht Seiten (Auslastung mit beiden Teilen; Grundwelt): nichts ragt seitlich hinaus, die Leiste bleibt bedienbar
async function groessen(p) {
  for (const [b, h, name] of GROESSEN) {
    const s = await p.seite({ breite: b, hoehe: h }), handy = b < 700;   // je Größe eine frische Seite (ein Handy wird nicht zum Tablet)
    await s.zeit(6 * SEK);
    for (const [r, t] of [...REITER.slice(1), "start"].flatMap(r => r === "auslastung" ? [[r, "baeder"], [r, "pr"]] : [[r, ""]])) {
      if (r !== "auslastung" || t === "baeder") await auf(s, r);
      if (t) { await s.tippe("#ausl-t-" + t); await luft(s); }
      const m = await s.js(r => {
        const de = document.documentElement, nav = document.querySelector("#nav").getBoundingClientRect(), sek = document.querySelector(`section[data-seite="${r}"]:not([hidden])`), sr = sek.getBoundingClientRect();
        const knopf = [...document.querySelectorAll("#nav a[data-p], #crest")].filter(a => getComputedStyle(a).display !== "none").map(a => { const q = a.getBoundingClientRect(), e = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2);
          return { da: q.width >= 36 && q.height >= 40, drin: q.left >= 0 && q.right <= innerWidth + 1 && q.top >= 0 && q.bottom <= innerHeight + 1, frei: a.contains(e) }; });
        const raus = [...sek.querySelectorAll(".box, h2, h3, .wk, .kachel, .tn, #fokus, .heute, .rechts")].filter(e => { const q = e.getBoundingClientRect(); return q.width > 0 && (q.left < -1 || q.right > innerWidth + 1); }).length;
        return { breite: innerWidth, quer: de.scrollWidth > de.clientWidth + 1 || document.body.scrollWidth > innerWidth + 1, hoch: de.scrollHeight > innerHeight + 1, oben: scrollY,
          knoepfe: knopf.length, da: knopf.every(k => k.da), drin: knopf.every(k => k.drin), frei: knopf.every(k => k.frei), raus,
          neben: nav.right <= sr.left + 1 || nav.top >= innerHeight - 90, navUnten: Math.round(innerHeight - nav.bottom) };
      }, r);
      const rn = t ? `${r}: ${t}` : r;
      p.eq(`${name} ${b}×${h}, „${rn}“: kein seitliches Blättern, nichts ragt hinaus`, [m.breite, m.quer, m.raus], [b, false, 0]);
      p.eq(`${name} ${b}×${h}, „${rn}“: Leiste vollständig (acht Seiten${handy ? "" : " und Wappen"}), groß genug, im Bild und nicht verdeckt`, [m.knoepfe, m.da, m.drin, m.frei, m.neben], [handy ? 8 : 9, true, true, true, true]);
      if (!handy) p.eq(`${name} ${b}×${h}, „${rn}“: die Seite blättert nicht als Ganzes (nur in ihren Kästen)`, m.hoch, false);
      else {
        // Handy: Leiste unten fest; ganz nach unten geblättert endet der Inhalt über ihr
        const u = await s.js(r => { scrollTo(0, document.documentElement.scrollHeight); const nav = document.querySelector("#nav").getBoundingClientRect(), sek = document.querySelector(`section[data-seite="${r}"]:not([hidden])`);
          const letzte = Math.max(0, ...[...sek.querySelectorAll("*")].filter(e => !e.closest("svg") && getComputedStyle(e).position !== "fixed").map(e => { const q = e.getBoundingClientRect(); return q.width && q.height ? q.bottom : 0; }));
          const erg = [Math.round(innerHeight - nav.bottom), letzte <= nav.top + 1]; scrollTo(0, 0); return erg; }, r);
        p.eq(`${name} ${b}×${h}, „${rn}“: Leiste bleibt unten stehen, der Inhalt endet darüber`, u, [0, true]);
      }
    }
    if (handy) {
      await auf(s, "wetter");
      await s.js(() => scrollTo(0, 200));
      await auf(s, "s4");
      p.eq(`${name}: Seitenwechsel beginnt oben`, await s.js(() => scrollY), 0);
    }
    await s.zu();
  }
}

// ---------- Content-Security-Policy, keine eingebetteten Handler, Schutz vor Einbetten, Abrufe nur an bekannte Rechner
async function csp(p) {
  const meta = HTML.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] || "";
  const regel = Object.fromEntries(meta.split(";").map(x => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(" ")]));
  p.eq("CSP: Grundregel „nichts“, Skripte nur eigene, keine Formulare nach außen, kein <base>", [regel["default-src"], regel["script-src"], regel["form-action"], regel["base-uri"]], ["'none'", "'self'", "'none'", "'none'"]);
  p.eq("CSP: Verbindungen nur zu den genannten Quellen und eigenen Diensten", regel["connect-src"].split(" ").sort(),
    ["'self'", "https://*.katzingers-castle.workers.dev", "https://air-quality-api.open-meteo.com", "https://api.brightsky.dev", "https://api.open-meteo.com", "https://kntkapi.apps.stroeermb.de", "https://raw.githubusercontent.com", "https://www.mvg.de", "wss://katzingers-musik.katzingers-castle.workers.dev"]);
  p.eq("Seite: kein Skript im HTML selbst, kein on…-Handler, kein javascript:-Link", [/<script(?![^>]*\ssrc=)[^>]*>/i.test(HTML), /<[a-z][^>]*\son[a-z]+\s*=/i.test(HTML), /javascript:/i.test(HTML)], [false, false, false]);
  p.eq("Seite: fremde Quellen bekommen die Seitenadresse nicht (referrer)", /<meta name="referrer" content="no-referrer">/.test(HTML), true);

  const t = p.UHR;
  let s = null;
  s = await p.seite({ quellen: volleWelt(t, async () => { try { return s ? await s.jetzt() : t; } catch { return t; } }),
    vorher: () => { window.__csp = []; document.addEventListener("securitypolicyviolation", e => window.__csp.push(e.effectiveDirective + " " + e.blockedURI)); } });
  await s.zeit(6 * SEK);
  for (const r of [...REITER.slice(1), "start"]) { await auf(s, r); if (r === "auslastung") { await s.tippe("#ausl-t-pr"); await luft(s); await s.tippe("#ausl-t-baeder"); await luft(s); } }
  await s.zeit(35 * SEK);
  p.eq("CSP: auf keiner der acht Seiten (Auslastung mit beiden Teilen) ein Verstoß", await s.js(() => window.__csp), []);
  p.eq("Seite: auch nach dem Zeichnen kein on…-Handler als Attribut", await s.js(() => [...document.querySelectorAll("*")].filter(e => [...e.attributes].some(a => /^on/i.test(a.name))).length), 0);
  const erlaubt = /^https:\/\/(sisko2891\.github\.io\/Muenchen-radar\/|www\.mvg\.de\/api\/|api\.open-meteo\.com\/|air-quality-api\.open-meteo\.com\/|api\.brightsky\.dev\/|kntkapi\.apps\.stroeermb\.de\/|raw\.githubusercontent\.com\/sisko2891\/Muenchen-radar\/|katzingers-daten\.katzingers-castle\.workers\.dev\/s4$)/;
  p.eq("Abrufe: nur an die eigene Seite, die bekannten Quellen und (Seite „S4“) den Zähler", [...new Set(s.abrufe.filter(a => !erlaubt.test(a.url)).map(a => a.url))], []);
  p.eq("Abrufe: ohne Passwort auf dem Gerät nur GET, ohne Körper und ohne Kennwort-Kopfzeilen", s.abrufe.filter(a => a.methode !== "GET" || a.text || Object.keys(a.kopf).some(k => /^x-castle|^authorization|^cookie/.test(k))).length, 0);
  p.eq("Abrufe: fremde Quellen erfahren die Seitenadresse nicht (kein Referer)", s.abrufe.filter(a => !a.url.startsWith(HERKUNFT) && a.kopf.referer).length, 0);
  p.eq("Abrufe: Wetter, Luft und Warnungen fragen nur die gerundete Lage ab", s.abrufe.filter(a => /open-meteo|brightsky/.test(a.url)).map(a => { const u = new URL(a.url).searchParams; return (u.get("latitude") || u.get("lat")) + "/" + (u.get("longitude") || u.get("lon")); }).filter((x, i, l) => l.indexOf(x) === i), ["48.15/11.41"]);
  // Gegenprobe: Die Regeln greifen wirklich (sonst wäre „kein Verstoß“ nichts wert) – nichts davon erreicht das Netz
  const vorher = s.abrufe.length;
  const probe = await s.js(async () => {
    const bild = new Image(); bild.src = "https://bilder.example/x.png";
    const abruf = await fetch("https://fremd.example/daten").then(() => "durch", () => "gesperrt");
    const sk = document.createElement("script"); sk.textContent = "window.__eingebettet=1"; document.head.append(sk);
    const d = document.createElement("div"); d.innerHTML = '<a id="probe-a" onclick="window.__handler=1">x</a>'; document.body.append(d); d.firstChild.click(); d.remove();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { abruf, skript: window.__eingebettet === 1, handler: window.__handler === 1, verstoesse: window.__csp.map(x => x.split(" ")[0]).sort().join(" ") };
  });
  p.eq("CSP greift: fremder Abruf gesperrt, eingebettetes Skript und on…-Handler laufen nicht, fremdes Bild gesperrt", probe, { abruf: "gesperrt", skript: false, handler: false, verstoesse: "connect-src img-src script-src-attr script-src-elem" });
  p.eq("CSP greift: von den gesperrten Versuchen ging nichts hinaus", s.abrufe.slice(vorher).map(a => a.url), []);
  await s.zu();

  // Eingebettet in einen Rahmen zeigt und lädt die Seite nichts (der Fehler „Einbetten ist nicht erlaubt“ ist gewollt)
  s = await p.seite({ laden: false, fehlerErlaubt: true, quellen: [[u => u.href === BASIS + "rahmen.html", { kopf: { "content-type": "text/html; charset=utf-8" }, text: `<!doctype html><title>Rahmen</title><link rel="icon" href="data:,"><iframe src="${BASIS}" width="900" height="700"></iframe>` }]] });
  await s.cdp("Page.navigate", { url: BASIS + "rahmen.html" });
  await s.warte(() => document.readyState === "complete" && document.querySelector("iframe")?.contentDocument?.readyState === "complete", { was: "Rahmen geladen" });
  await s.ruhe(200);
  p.eq("Einbetten: die Seite im Rahmen bleibt unsichtbar", await s.js(() => { const d = document.querySelector("iframe").contentDocument; return [d.documentElement.hidden, d.querySelector("#clock")?.textContent]; }), [true, "--:--"]);
  p.eq("Einbetten: das Programm bricht mit einer klaren Meldung ab", s.fehler.filter(f => f.includes("Einbetten ist nicht erlaubt")).length, 1);
  p.eq("Einbetten: kein einziger Abruf von Daten", s.abrufe.filter(a => !a.url.startsWith(BASIS) || a.url.includes("/data/")).map(a => a.url), []);
  await s.zeit(2 * 60e3); await s.ruhe(200);
  p.eq("Einbetten: auch nach 2 min nur diese eine Meldung (Radar und andere Skripte laufen im Rahmen nicht an), weiter ohne Abruf",
    [s.fehler.filter(f => !f.includes("Einbetten ist nicht erlaubt")), s.abrufe.filter(a => !a.url.startsWith(BASIS) || a.url.includes("/data/")).length], [[], 0]);
  await s.zu();
}

// ---------- Himmel (js/skin.js): Tageszeit nach Sonnenstand, grau bei trübem Wetter – gesetzt vor dem ersten Zeichnen, danach minütlich
const FARBE = { morgen: "#0a1120", tag: "#0a1120", abend: "#090f1e", nacht: "#060a14", grau: "#0c121c", nachtgrau: "#080b12" };
async function himmel(p) {
  const zeigt = s => s.js(() => [document.documentElement.dataset.himmel, document.querySelector('meta[name="theme-color"]').content]);
  // Uhr auf eine andere Tageszeit desselben Tages stellen und den Minutentakt abwarten, dazu das Laden der Bilder zum neuen Himmel (teile/panorama.mjs)
  const um = async (s, t) => { await s.js(t => __uhr.auf(t), t); await s.zeit(61 * SEK); await s.warte(() => document.documentElement.dataset.himmel === himmelZiel, { was: "Himmel gewechselt" }); return zeigt(s); };
  const tag = (h, m = 0) => berlin(2027, 1, 13, h, m);
  // Sonnenzeiten aus dem Wetter (Grundwelt: auf 07:50, unter 16:20; Wetter „teils bewölkt“)
  let s = await p.seite({ uhr: tag(6, 0), speicher: { skin: "alt" } });
  p.eq("Himmel um 6 Uhr im Januar: Nacht (Farbe der Browserleiste passt dazu)", await zeigt(s), ["nacht", FARBE.nacht]);
  p.eq("Himmel: Rest der früheren Design-Auswahl ist aus dem Gerätespeicher entfernt", await s.js(() => localStorage.getItem("skin")), null);
  p.eq("Himmel 08:00 (bis 80 min nach Sonnenaufgang): Morgen", await um(s, tag(8, 0)), ["morgen", FARBE.morgen]);
  p.eq("Himmel 12:00: Tag", await um(s, tag(12, 0)), ["tag", FARBE.tag]);
  p.eq("Himmel 15:10 (ab 80 min vor Sonnenuntergang laut Wetter): Abend", await um(s, tag(15, 10)), ["abend", FARBE.abend]);
  p.eq("Himmel 17:30 (ab 40 min nach Sonnenuntergang): Nacht", await um(s, tag(17, 30)), ["nacht", FARBE.nacht]);
  await s.zu();
  // ohne Wetter rechnet die Seite den Sonnenstand selbst (Aubing am 13.1.: auf etwa 07:58, unter etwa 16:44)
  const OHNE_WETTER = [[/open-meteo\.com/, "aus"]];
  s = await p.seite({ uhr: tag(15, 10), quellen: OHNE_WETTER, speicher: { sonne: "kaputt" } });
  p.eq("Himmel ohne Wetter 15:10: noch Tag (selbst gerechnet, unlesbare gemerkte Sonnenzeiten zählen nicht)", await zeigt(s), ["tag", FARBE.tag]);
  p.eq("Himmel ohne Wetter 15:40: Abend", await um(s, tag(15, 40)), ["abend", FARBE.abend]);
  p.eq("Himmel ohne Wetter 17:10: noch Abend", await um(s, tag(17, 10)), ["abend", FARBE.abend]);
  p.eq("Himmel ohne Wetter 17:40: Nacht", await um(s, tag(17, 40)), ["nacht", FARBE.nacht]);
  await s.zu();
  // gemerkte Sonnenzeiten des Tages gelten schon beim Start (vor dem ersten Wetterabruf)
  s = await p.seite({ uhr: tag(15, 10), quellen: OHNE_WETTER, speicher: { sonne: { "2027-01-13": [tag(7, 50), tag(16, 20)], "2027-01-14": "kaputt" } } });
  p.eq("Himmel mit gemerkten Sonnenzeiten 15:10: Abend", await zeigt(s), ["abend", FARBE.abend]);
  await s.zu();
  // trübes Wetter gemerkt: grau, nachts nachtgrau – gilt 2 Stunden
  s = await p.seite({ uhr: tag(16, 0), quellen: OHNE_WETTER, speicher: { himmel: { t: tag(15, 50), grau: true } } });
  p.eq("Himmel trüb gemerkt (vor 10 min): grau", await zeigt(s), ["grau", FARBE.grau]);
  p.eq("Himmel trüb gemerkt, nach Einbruch der Nacht: nachtgrau", await um(s, tag(17, 40)), ["nachtgrau", FARBE.nachtgrau]);
  p.eq("Himmel: der Merker gilt nur 2 Stunden", await um(s, tag(17, 55)), ["nacht", FARBE.nacht]);
  await s.zu();
  for (const [name, wert] of [["aus der Zukunft", { t: tag(13, 0), grau: true }], ["kein JSON", "{kaputt"]]) {
    s = await p.seite({ uhr: tag(12, 0), quellen: OHNE_WETTER, speicher: { himmel: wert } });
    p.eq(`Himmel: unbrauchbarer Merker (${name}) zählt nicht`, await zeigt(s), ["tag", FARBE.tag]);
    await s.zu();
  }
  // Sommer: um 19 Uhr noch Tag, Abend erst gegen 20 Uhr, Nacht nach 22 Uhr
  const juni = (h, m = 0) => berlin(2027, 6, 21, h, m, 0, true);
  s = await p.seite({ uhr: juni(19, 0), quellen: OHNE_WETTER });
  p.eq("Himmel im Juni um 19 Uhr: Tag", await zeigt(s), ["tag", FARBE.tag]);
  p.eq("Himmel im Juni um 20:30: Abend", await um(s, juni(20, 30)), ["abend", FARBE.abend]);
  p.eq("Himmel im Juni um 22:15: Nacht", await um(s, juni(22, 15)), ["nacht", FARBE.nacht]);
  await s.zu();
}

// ---------- kaputter Gerätespeicher: unlesbare Werte und falsche Typen in allen Schlüsseln der Seite
async function speicher(p) {
  const SCHLUESSEL = ["msgFilter", "keywords", "cinema", "regeln", "regenNass", "sonne", "himmel", "zugang", "geraet", "wegMin", "baeder", "pr", "auslTeil", "besuch", "abPlan", "abWeg", "saPlan",
    "falsch:privat", "falsch:kalender", "dienstGesehen", "nzVon", "nzEigen", "muKlein", "grrPause", "skin", "privatPin", "kalenderPass", "heizungPass", "lichtPass", "wegPass", "ablage:privat", "ablage:kalender", "ablage:kater", "ablage:eigen"];
  const werte = { "kein JSON": "{kaputt", "Text": "kaputt", "Liste": [1, "x", null, {}], "Objekt": { a: 1, wahl: 5, now: "x", t: "x", du: 3 }, "wahr": true,
    "geschachtelt": { wahl: [null, 5, {}], ber: 7, now: {}, grau: {}, t: {}, privat: 5, v: 1, k: [], enc: 5, inhalt: { img: 7 }, plan: [null], bis: "x" } };
  for (const [name, wert] of Object.entries(werte)) {
    const s = await p.seite({ speicher: Object.fromEntries(SCHLUESSEL.map(k => [k, wert])) });
    await s.zeit(6 * SEK);
    let alle = true;
    for (const v of [...SICHTEN.slice(1), "start"]) { await zeigeSicht(s, v); if ((await stand(s)).offen !== seiteVon(v)) alle = false; }
    await s.zeit(31 * SEK);
    p.eq(`Gerätespeicher voller Unsinn (${name}): alle Seiten öffnen sich, Uhr und Wetter stehen da`, [alle, await s.text("#clock"), (await s.text("#wx-jetzt")).trim()], [true, "10:30", "4°"]);
    p.eq(`Gerätespeicher voller Unsinn (${name}): nichts davon wird irgendwohin gesendet`, s.abrufe.filter(a => a.methode !== "GET" || /workers\.dev/.test(a.url) || Object.keys(a.kopf).some(k => k.startsWith("x-castle"))).map(a => a.url), []);
    await s.zu();
  }
}

export default async function (p) {
  for (const teil of [leiste, auslastung, ruecksprung, uhr, fassung, nachts, dauerbetrieb, selbsttestHinweis, ausfall, groessen, csp, himmel, speicher]) {
    const t0 = Date.now();
    await teil(p);
    if (process.env.PRUEFEN_ZEIT) console.log(`  ${teil.name}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}
