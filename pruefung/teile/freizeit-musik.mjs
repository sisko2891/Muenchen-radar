// Reiter „Freizeit“, Teil Musik (Sonos über den eigenen Dienst musik/): Kasten, Abfrage und Takt, Befehle (jeder Tipp zählt), Verbindung für
// Meldungen, Verbinden/Trennen, Ausfälle, Abmelden – alle Daten erfunden. Große Ansicht, Räume, Himmel und Kachel: teile/musik-ansicht.mjs.
// Der nachgestellte Dienst und die Handgriffe stehen in pruefung/musikwelt.mjs.
import { datei } from "../welt.mjs";
import { MU, PASS, SP, XSS, an, bildchen, dienst, gross, kasten, leitung, LIEDER, mitschreiben, offen, raeume, sage, start, status, still, tipp, toast, verlauf, welt } from "../musikwelt.mjs";

const LAUT = '#mu-raeume [data-mu="lauter"]', LEISE = '#mu-raeume [data-mu="leiser"]';
const fuellung = (s, wo) => s.js(w => [...document.querySelectorAll(w + " .mu-rm")].map(e => Math.round(parseFloat(e.style.getPropertyValue("--v")))), wo);
// Musik auf „Freizeit“, die große Ansicht von Hand geöffnet
async function offeneSeite(p, w, o = {}) {
  const s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w), vorher: leitung, ...o });
  await start(s); await s.tippe("#musik .mu-jetzt"); await s.zeit(700);
  return s;
}

// ---------- ohne Dienst, fremde Adresse, kein oder falsches Passwort
async function ohneDienst(p) {
  for (const [name, quellen, speicher] of [
    ["ohne data/musik.json", [], SP],
    ["mit fremder Adresse in data/musik.json", [datei("musik", { url: "https://musik.example.com" })], SP],
    ["ohne Passwort auf dem Gerät", welt(dienst()), {}],
  ]) {
    const s = await p.seite({ hash: "freizeit", quellen, speicher, vorher: leitung });
    await s.zeit(70e3);
    p.eq(`Musik ${name}: kein Kasten, kein Abruf an einen Dienst, nichts an die fremde Adresse, keine Verbindung`, [await kasten(s), await offen(s), s.an("workers.dev").length, s.an("example.com").length, await s.js(() => __ws.length)], [null, false, 0, 0, 0]);
    await s.zu();
  }
  const w = dienst(), s = await p.seite({ hash: "freizeit", speicher: { lichtPass: JSON.stringify("falsch-1") }, quellen: welt(w), vorher: leitung });
  await start(s); await s.zeit(25e3);
  p.eq("falsches Passwort (401): kein Kasten, keine große Ansicht, kein Bild, keine Verbindung", [await kasten(s), await offen(s), an(s, "/bild").length, w.karten.length, an(s, MU + "/status")[0].kopf["x-castle-pass"]], [null, false, 0, 0, "falsch-1"]);
  await s.zu();
}

// ---------- Kasten, Abfrage, Titelbild; Trennen und Verbinden
async function kastenTeil(p) {
  const w = dienst(), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w), vorher: leitung });
  await start(s);
  p.eq("Kasten: was läuft, die Räume, verbunden mit „Trennen“", [await kasten(s), await raeume(s, "#mu-box")], [["Nordlicht über AubingDie Kartografen", "Sonos verbundenTrennen"], ["Lautstärke 21", "✓ Wohnzimmer 24", "✓ Küche 18", "○ Bad", "○ Werkstatt"]]);
  const a0 = an(s, MU)[0];
  p.eq("Abfrage: GET /status ohne Anhang, Passwort und Gerätekennung nur in der Kopfzeile", [a0.methode, a0.url, a0.kopf["x-castle-pass"], /^[0-9a-f]{32}$/.test(a0.kopf["x-castle-geraet"]), "referer" in a0.kopf], ["GET", MU + "/status", PASS, true, false]);
  p.eq("Vorabfrage des Browsers: nur Kopfzeilen, die der Dienst erlaubt", [...new Set(s.an(MU).filter(a => a.methode === "OPTIONS").flatMap(a => a.kopf["access-control-request-headers"].split(/,\s*/)))].sort(), ["content-type", "x-castle-geraet", "x-castle-pass"]);
  await s.warte(() => document.querySelector("#mu-box img[data-mu-bild]")?.naturalWidth === 8, { was: "Titelbild im Kasten" });
  p.eq("Titelbild: vom Dienst geholt, auch gleich das des nächsten Titels (Kennung in der Adresse, Passwort in der Kopfzeile), eingesetzt als data:-Adresse", [an(s, "/bild").map(a => `${a.methode} ${a.url} ${a.kopf["x-castle-pass"]}`), await s.js(() => document.querySelector("#mu-box img").src.slice(0, 22))],
    [[`GET ${MU}/bild?h=0123456789abcdef ${PASS}`, `GET ${MU}/bild?h=fedcba9876543210 ${PASS}`], "data:image/png;base64,"]);
  p.wahr("das Passwort steht in keiner Adresse, auch nicht in der der Verbindung", s.abrufe.every(a => !a.url.includes(PASS)) && await s.js(x => __ws.length === 1 && !__ws[0].url.includes(x), PASS));
  w.zustand = "pause"; await s.zeit(6e3); await still(s);
  p.eq("pausiert: steht im Kasten dabei; die Bilder werden kein zweites Mal geholt", [(await kasten(s))[0], an(s, "/bild").length], ["Nordlicht über AubingDie Kartografen · pausiert", 2]);
  w.zustand = "aus"; await s.zeit(9e3); await still(s);
  p.eq("nichts läuft: „Gerade läuft nichts.“, die Räume bleiben da – mit Lautstärke, ohne die für alle", [await kasten(s), await raeume(s, "#mu-box")], [["Gerade läuft nichts.", "Sonos verbundenTrennen"], ["✓ Wohnzimmer 24", "✓ Küche 18", "○ Bad", "○ Werkstatt"]]);

  await s.tippe('#musik [data-mu="trennen"]');
  p.eq("Trennen fragt nach", [await s.sichtbar("#sa-frage"), await s.text("#sa-frage-t"), await s.text("#sa-frage-h"), await s.text("#sa-frage-ja")], [true, "Sonos trennen?", "Die Musik wird dann nicht mehr angezeigt, bis du neu verbindest.", "Trennen"]);
  await s.zeit(500); await s.tippe("#sa-frage-nein");
  p.eq("Abbrechen: nichts gesendet", [await s.sichtbar("#sa-frage"), w.befehle], [false, []]);
  w.fehler = { status: 502, error: "Sonos nicht erreichbar" };
  await s.tippe('#musik [data-mu="trennen"]'); await s.zeit(500); await s.tippe("#sa-frage-ja"); await s.warte(() => !document.querySelector("#toast").hidden, { was: "Hinweis" });
  p.eq("Trennen scheitert: Hinweis, bleibt verbunden", [await toast(s), (await kasten(s))[1]], [["Sonos nicht erreichbar", ""], "Sonos verbundenTrennen"]);
  w.fehler = null; await s.zeit(10500);              // der Hinweis ist wieder weg
  await s.tippe('#musik [data-mu="trennen"]'); await s.zeit(500); await s.tippe("#sa-frage-ja"); await s.warte(() => document.querySelector('#musik [data-mu="verbinden"]'), { was: "getrennt" });
  p.eq("Trennen: POST /trennen, danach „Mit Sonos verbinden“; auch die Verbindung für Meldungen ist zu, die Titelbilder sind vergessen", [w.befehle, await kasten(s), await s.js(() => [__ws.at(-1).zugemacht, muBilder.size])],
    [["trennen {}", "trennen {}"], ["Zeigt auf dem Tablet groß an, was über Sonos läuft.", "Mit Sonos verbinden"], [true, 0]]);
  w.befehle.length = 0; w.link = "https://evil.example.com/login";
  await s.tippe('#musik [data-mu="verbinden"]'); await s.warte(() => !document.querySelector("#mu-msg").hidden, { was: "Meldung" });
  p.eq("Verbinden: Link, der nicht zu Sonos führt, wird nicht gezeigt", [await s.text("#mu-msg"), await s.js(() => document.querySelectorAll("#mu-msg a").length)], ["unerwartete Antwort", 0]);
  w.link = "javascript:alert(1)"; await s.tippe('#musik [data-mu="verbinden"]');
  p.eq("Verbinden: javascript:-Link wird nicht gezeigt", await s.js(() => document.querySelectorAll("#mu-msg a").length), 0);
  w.link = null; await s.tippe('#musik [data-mu="verbinden"]'); await s.warte(() => document.querySelector("#mu-msg a"), { was: "Link zu Sonos" });
  p.eq("Verbinden: POST /verbinden, Link zur Anmeldung bei Sonos in neuem Fenster", [w.befehle, await s.text("#mu-msg"), await s.js(() => { const a = document.querySelector("#mu-msg a"); return [a.href.split("?")[0], a.target, a.rel]; })],
    [["verbinden {}", "verbinden {}", "verbinden {}"], "1. Bei Sonos anmelden und zustimmen (10 Minuten gültig).\n2. Danach hierher zurück, die Verbindung wird automatisch erkannt.", ["https://api.sonos.com/login/v3/oauth", "_blank", "noopener noreferrer"]]);
  const v = status(s); await s.zeit(11e3);
  p.eq("Verbinden: fragt alle 5 s nach", status(s) - v, 2);
  w.verbunden = true; w.zustand = "spielt"; const n = w.karten.length; await s.zeit(5500); await s.warte(() => document.querySelector("#musik .mu-jetzt"), { was: "verbunden" });
  p.eq("Verbindung erkannt: Hinweis weg, Kasten zeigt, was läuft, und die Seite hört wieder zu", [await s.sichtbar("#mu-msg"), (await kasten(s))[0], w.karten.length - n], [false, "Nordlicht über AubingDie Kartografen", 1]);
  await s.zu();
}

// ---------- Befehle: Jeder Tipp zählt, die Anzeige springt nicht zurück, Fehler stellen den wirklichen Stand wieder her
async function befehle(p) {
  const w = dienst(), s = await offeneSeite(p, w);
  const neu = async fn => { const n = w.befehle.length; await fn(); await still(s); return w.befehle.slice(n); };
  p.eq("große Ansicht von Hand geöffnet: Tasten und Räume", [(await gross(s)).tasten, await raeume(s)], [["Zufällige Reihenfolge", "Voriger Titel", "Pause", "Nächster Titel", "Wiederholen: aus"], ["Lautstärke 21", "✓ Wohnzimmer 24", "✓ Küche 18", "○ Bad", "○ Werkstatt"]]);

  // acht schnelle Tipps, während der Dienst noch am ersten arbeitet
  let frei; w.tor = new Promise(r => { frei = r; });
  const n0 = w.befehle.length; await mitschreiben(s, "#mu-raeume .alle .z");
  for (let i = 0; i < 8; i++) { await tipp(s, LAUT); await s.js(() => new Promise(r => requestAnimationFrame(r))); }
  p.eq("8 schnelle Tipps auf „+“, der Dienst hat noch nicht geantwortet: Die Anzeige zählt jeden (je 3), die Räume ziehen im gleichen Verhältnis mit", await raeume(s), ["Lautstärke 45", "✓ Wohnzimmer 51", "✓ Küche 39", "○ Bad", "○ Werkstatt"]);
  p.eq("… bis zur Antwort ist genau ein Befehl unterwegs", w.befehle.slice(n0), ['{"was":"laut","um":3}']);
  w.tor = null; frei(); await still(s);
  p.eq("… danach gehen die übrigen gebündelt hinaus (höchstens 20 auf einmal), beim Dienst kommt alles an", [w.befehle.slice(n0), w.laut()], [['{"was":"laut","um":3}', '{"was":"laut","um":18}', '{"was":"laut","um":3}'], 45]);
  p.eq("… und die Anzeige ist nie zurückgesprungen", [await verlauf(s), (await raeume(s))[0]], [["21", "24", "27", "30", "33", "36", "39", "42", "45"], "Lautstärke 45"]);
  w.verzug = 250; await mitschreiben(s, "#mu-raeume .alle .z");
  p.eq("langsamer Dienst (250 ms je Befehl), acht Tipps auf „−“ hintereinander: alle kommen an", [(await neu(async () => { for (let i = 0; i < 8; i++) { await tipp(s, LEISE); await s.js(() => new Promise(r => requestAnimationFrame(r))); } })).reduce((a, b) => a + JSON.parse(b).um, 0), w.laut()], [-24, 21]);
  p.eq("… ohne Rücksprung", await verlauf(s), ["45", "42", "39", "36", "33", "30", "27", "24", "21"]);
  p.eq("„+“ und gleich „−“: hebt sich auf, solange es noch wartet", [await neu(async () => { await tipp(s, LAUT); await tipp(s, LAUT); await tipp(s, LEISE); await tipp(s, LEISE); }), w.laut()], [['{"was":"laut","um":3}', '{"was":"laut","um":-3}'], 21]);
  p.eq("Pause, weiter, Pause, während der Dienst noch am ersten arbeitet: am Ende gilt der letzte Tipp, mehr als nötig geht nicht hinaus", [await neu(async () => { w.tor = new Promise(r => { frei = r; }); for (let i = 0; i < 3; i++) await tipp(s, '#mu-kn [data-mu="pp"]'); w.tor = null; frei(); }), w.zustand, (await gross(s)).tasten[2]],
    [['{"was":"pause"}'], "pause", "Weiter spielen"]);
  p.eq("weiter spielen", [await neu(() => s.tippe('#mu-kn [data-mu="pp"]')), w.zustand, (await gross(s)).tasten[2]], [['{"was":"spielen"}'], "spielt", "Pause"]);

  // Titel: sofort da (der nächste ist bekannt), mehrere auf einmal
  await mitschreiben(s, "#mu-titel");
  await tipp(s, '#mu-kn [data-mu="weiter"]');
  p.eq("Nächster Titel: steht sofort da, noch vor der Antwort", [await s.text("#mu-titel"), await s.js(() => !!muWeg)], ["Gleis ohne Ende", true]);
  await still(s);
  p.eq("… nach der Antwort mit Länge und nächstem Titel (Album gleich dem Titel entfällt)", await gross(s), { titel: "Gleis ohne Ende", von: "Die Kartografen", live: "", dauer: "3:00", tasten: ["Zufällige Reihenfolge", "Voriger Titel", "Pause", "Nächster Titel", "Wiederholen: aus"], next: "Als Nächstes: Seeluft · Hafen Süd" });
  p.eq("zweimal schnell „zurück“: einmal gleich, das zweite gebündelt danach; am Ende der richtige Titel", [await neu(async () => { await tipp(s, '#mu-kn [data-mu="zurueck"]'); await tipp(s, '#mu-kn [data-mu="zurueck"]'); }), await s.text("#mu-titel")], [['{"was":"zurueck","n":1}', '{"was":"zurueck","n":1}'], "Seeluft"]);
  w.tor = new Promise(r => { frei = r; });
  const n1 = w.befehle.length; for (let i = 0; i < 5; i++) await tipp(s, '#mu-kn [data-mu="weiter"]');
  w.tor = null; frei(); await still(s);
  p.eq("fünfmal schnell „weiter“: einer unterwegs, vier in einem Befehl", [w.befehle.slice(n1), await s.text("#mu-titel"), await s.js(() => document.querySelector("#mu-g").classList.contains("blass"))], [['{"was":"weiter","n":1}', '{"was":"weiter","n":4}'], "Gleis ohne Ende", false]);

  // Sonos nennt nach „weiter“ manchmal noch kurz den alten Titel
  w.verzug = 0;
  for (const [name, pos] of [["der schon eine Minute läuft", 60000], ["der selbst gerade erst anfing", 1000]]) {
    w.lied = 1; w.pos = pos; await s.zeit(5500); await still(s); w.traege = 2;
    await mitschreiben(s, "#mu-titel"); const n2 = status(s);
    await tipp(s, '#mu-kn [data-mu="weiter"]'); await still(s); await s.zeit(2700); await still(s);
    p.eq(`der Dienst nennt nach „weiter“ noch zweimal den alten Titel, ${name}: Die Anzeige bleibt beim neuen, und die Seite sieht gleich nach`, [await verlauf(s), status(s) - n2, await s.js(() => muErw)], [["Gleis ohne Ende", "Seeluft"], 2, null]);
  }
  w.lied = 1; await s.zeit(5500); await still(s); w.traege = 99;
  await tipp(s, '#mu-kn [data-mu="weiter"]'); await still(s); await s.zeit(3500); const warten = await s.text("#mu-titel"); await s.zeit(1000); await still(s);
  p.eq("bleibt der alte Titel, gilt er nach 4 s doch (das „weiter“ kam nicht an)", [warten, await s.text("#mu-titel")], ["Seeluft", "Gleis ohne Ende"]);
  w.traege = 0; w.lieder = [LIEDER[1]]; w.lied = 0; w.pos = 60000; await s.zeit(5500); await still(s);
  await tipp(s, '#mu-kn [data-mu="zurueck"]'); await still(s);
  p.eq("„zurück“ und derselbe Titel beginnt von vorn: gilt gleich", await s.js(() => [document.querySelector("#mu-g").classList.contains("blass"), muErw, muPos() < 3000]), [false, null, true]);
  w.lieder = LIEDER; w.lied = 1; await s.zeit(5500); await still(s);

  // Zufall, Wiederholen, Fehler
  p.eq("Zufall an", [await neu(() => s.tippe('[data-mu="zufall"]')), (await gross(s)).tasten[0]], [['{"was":"zufall"}'], "Zufällige Reihenfolge ✓"]);
  p.eq("Zufall zweimal schnell getippt: hebt sich auf oder geht zweimal hinaus – am Ende wie vorher", [(await neu(async () => { await tipp(s, '[data-mu="zufall"]'); await tipp(s, '[data-mu="zufall"]'); })).length % 2, w.zufall, (await gross(s)).tasten[0]], [0, true, "Zufällige Reihenfolge ✓"]);
  p.eq("Wiederholen: alle Titel", [await neu(() => s.tippe('[data-mu="wieder"]')), (await gross(s)).tasten[4]], [['{"was":"wieder"}'], "Wiederholen: alle Titel ✓"]);
  p.eq("Wiederholen: dieser Titel (mit „1“)", [await neu(() => s.tippe('[data-mu="wieder"]')), (await gross(s)).tasten[4], await s.js(() => document.querySelector('[data-mu="wieder"] i')?.textContent)], [['{"was":"wieder"}'], "Wiederholen: dieser Titel ✓", "1"]);
  const bf = an(s, MU + "/befehl").at(-1);
  p.eq("Befehl: POST /befehl als JSON mit Passwort und derselben Gerätekennung", [bf.methode, bf.url, bf.kopf["content-type"], bf.kopf["x-castle-pass"], bf.kopf["x-castle-geraet"] === an(s, MU)[0].kopf["x-castle-geraet"]], ["POST", MU + "/befehl", "application/json", PASS, true]);
  for (const [fehler, meldung] of [[{ status: 409, error: "Gerade läuft nichts " + XSS }, "Gerade läuft nichts " + XSS], [{ status: 502, error: "Sonos nicht erreichbar" }, "Das hat gerade nicht geklappt"], [{ status: 503, error: "Sonos bremst gerade" }, "Sonos bremst gerade"]]) {
    w.fehler = fehler; const vorher = [await raeume(s), await s.text("#mu-titel")];
    await tipp(s, LAUT); await tipp(s, LAUT); await tipp(s, '#mu-kn [data-mu="weiter"]');
    await s.warte(() => !document.querySelector("#toast").hidden, { was: "Hinweis" });
    w.fehler = null; await s.zeit(400); await still(s);
    p.eq(`Befehl scheitert (${fehler.status}): Hinweis, die wartenden Tipps verfallen, die Anzeige zeigt wieder den wirklichen Stand`, [await toast(s), [await raeume(s), await s.text("#mu-titel")]], [[meldung, ""], vorher]);
    await s.zeit(10500);
  }
  p.eq("Hinweis: Text bleibt Text", await s.js(() => document.querySelectorAll("#toast-t *").length), 0);
  p.eq("der Dienst hat keinen Befehl als ungültig abgelehnt", w.abgelehnt, []);
  p.eq("Bedienung schließt die große Ansicht nicht", await offen(s), true);

  // „−“ hält bei 1 an (auf 0 wüsste Sonos das Verhältnis der Räume nicht mehr), „+“ bei 100
  for (const r of w.raeume) if (r.dabei) r.laut = 4; await s.zeit(5500); await still(s);
  p.eq("leise: „−“ bleibt für alle zusammen bei 1 stehen", [await neu(async () => { await tipp(s, LEISE); await tipp(s, LEISE); }), w.laut(), (await raeume(s))[0]], [['{"was":"laut","um":-3}'], 1, "Lautstärke 1"]);
  for (const r of w.raeume) if (r.dabei) r.laut = 98; await s.zeit(5500); await still(s);
  p.eq("laut: „+“ bleibt bei 100 stehen", [await neu(async () => { await tipp(s, LAUT); await tipp(s, LAUT); }), w.laut(), (await raeume(s))[0], await fuellung(s, "#mu-raeume")], [['{"was":"laut","um":2}'], 100, "Lautstärke 100", [100, 100, 100, 0, 0]]);
  w.stumm = true; for (const r of w.raeume) if (r.dabei) { r.laut = 30; r.stumm = true; } await s.zeit(5500); await still(s);
  p.eq("stumm: steht so da, ohne Füllung", [await raeume(s), await fuellung(s, "#mu-raeume")], [["Lautstärke stumm", "✓ Wohnzimmer stumm", "✓ Küche stumm", "○ Bad", "○ Werkstatt"], [0, 0, 0, 0, 0]]);
  for (const r of w.raeume) r.stumm = false;
  p.eq("… lauter hebt „stumm“ auf", [await neu(() => s.tippe(LAUT)), (await raeume(s))[0]], [['{"was":"laut","um":3}'], "Lautstärke 33"]);
  await s.zu();
}

// ---------- Verbindung: Änderungen kommen von selbst; Abbruch, Stille, verdeckte Seite, Nacht, kaputte Meldungen
async function verbindung(p) {
  const verdeckt = (s, an) => s.js(x => { Object.defineProperty(document, "hidden", { configurable: true, get: () => x }); document.dispatchEvent(new Event("visibilitychange")); }, an);
  const w = dienst({ live: true }), s = await offeneSeite(p, w), zahl = () => s.js(() => __ws.length);
  p.eq("Verbindung: Eintrittskarte gegen das Passwort (POST /live), dann zum Musikdienst, nur mit der Karte", [w.karten, an(s, MU + "/live")[0].kopf["x-castle-pass"], await s.js(() => __ws.map(x => x.url))], [["{}"], PASS, [MU.replace("https", "wss") + "/live?karte=00000000-0000-4000-8000-000000000001"]]);
  p.eq("Kasten: „meldet Änderungen sofort“", (await kasten(s))[1], "Sonos verbunden · meldet Änderungen sofortTrennen");
  let v = status(s); await s.zeit(50e3);
  const a = status(s) - v; await s.zeit(12e3);
  p.eq("Takt mit Meldungen beim Spielen: nur noch einmal in der Minute", [a, status(s) - v], [0, 1]);
  p.eq("Lebenszeichen alle 30 s", await s.js(() => __ws[0].raus), ["ping", "ping"]);

  v = status(s); w.lied = 1; await sage(s, w.sicht());
  p.eq("Meldung: neuer Titel sofort, ohne Abfrage", [await s.text("#mu-titel"), status(s) - v], ["Gleis ohne Ende", 0]);
  const alt = w.sicht(); w.raeume[1].laut = 30; w.raeume[2].dabei = true; await sage(s, w.sicht());
  p.eq("Meldung: Lautstärke und Räume", await raeume(s), ["Lautstärke 23", "✓ Wohnzimmer 24", "✓ Küche 30", "✓ Bad 15", "○ Werkstatt"]);
  for (const t of [JSON.stringify(alt), "kein JSON", '{"verbunden":"ja"}', "null", "[1]", "{}"]) await sage(s, t);
  p.eq("ältere, unlesbare und unsinnige Meldungen ändern nichts", [await s.text("#mu-titel"), (await raeume(s)).length, (await raeume(s))[0]], ["Gleis ohne Ende", 5, "Lautstärke 23"]);
  w.zustand = "pause"; await sage(s, w.sicht());
  p.eq("Meldung: Pause vom Handy aus", [(await gross(s)).tasten[2], await s.js(() => document.querySelector("#mu-g").classList.contains("pause"))], ["Weiter spielen", true]);
  w.zustand = "spielt"; await sage(s, w.sicht());

  // eigener Befehl unterwegs: Die Meldung wartet, sonst spränge die Anzeige kurz zurück
  let frei; w.tor = new Promise(r => { frei = r; }); await mitschreiben(s, "#mu-raeume .alle .z");
  await tipp(s, LAUT); await sage(s, w.sicht()); const mitten = (await raeume(s))[0]; w.tor = null; frei(); await still(s);
  p.eq("Meldung während eines eigenen Befehls: kein Rücksprung", [mitten, await verlauf(s)], ["Lautstärke 26", ["23", "26"]]);

  // Abbruch: neue Versuche mit wachsendem Abstand, solange fragt die Seite wieder öfter; eine Meldung stellt den Abstand zurück
  const abstand = [];
  for (const sek of [2, 5, 15, 60, 300, 300]) {
    await s.js(() => __ws.at(-1).weg()); const n = await zahl();
    await s.zeit(sek * 1000 - 500); const vor = await zahl() - n; await s.zeit(1000); await s.ruhe(); abstand.push([sek, vor, await zahl() - n]);
  }
  p.eq("Abbruch: neuer Versuch nach 2, 5, 15, 60, dann alle 300 s – jedes Mal mit neuer Karte", [abstand, w.karten.length], [[2, 5, 15, 60, 300, 300].map(x => [x, 0, 1]), 7]);
  await sage(s, w.sicht()); await s.js(() => __ws.at(-1).weg()); let n = await zahl(); await s.zeit(2500); await s.ruhe();
  p.eq("… kam zwischendurch etwas an, geht es wieder bei 2 s los", await zahl() - n, 1);
  w.liveFehler = { status: 503, body: { error: "Passwortprüfung gerade nicht möglich" } }; await s.js(() => __ws.at(-1).weg()); v = status(s); n = await zahl(); await s.zeit(31e3);
  p.eq("ohne Verbindung (keine Karte zu bekommen): Abfrage wieder alle 5 s", [await zahl() - n, status(s) - v], [0, 6]);
  w.liveFehler = { status: 200, body: { karte: "../x?y=" } }; await s.zeit(70e3);
  p.eq("unerwartete Karte: keine Verbindung damit", await zahl() - n, 0);
  w.liveFehler = null; await s.zeit(301e3); await s.ruhe();
  p.eq("Karten gibt es wieder: verbunden", [await zahl() - n, await s.js(() => __ws.at(-1).readyState)], [1, 1]);

  // Stille: kein „pong“ mehr (WLAN weg, der Browser merkt es nicht) → neu verbinden
  await s.zeit(31e3); n = await zahl(); await s.js(() => { __ws.stumm = true; }); await s.zeit(125e3); await s.ruhe();
  p.eq("keine Antwort auf das Lebenszeichen: alte Verbindung zu, neue auf", [await zahl() > n, await s.js(i => __ws[i].zugemacht, n - 1)], [true, true]);
  await s.js(() => { __ws.stumm = false; }); await s.zeit(31e3);

  // verdeckt: keine Verbindung, keine Abfrage; wieder zu sehen: beides sofort
  await verdeckt(s, true); v = status(s); n = await zahl(); await s.zeit(200e3);
  p.eq("Seite verdeckt: Verbindung zu, keine Abfrage", [await s.js(() => __ws.at(-1).zugemacht), status(s) - v, await zahl() - n], [true, 0, 0]);
  w.lied = 2; await verdeckt(s, false); await s.warte(() => document.querySelector("#mu-titel").textContent === "Seeluft", { was: "neuer Stand nach dem Aufdecken" }); await s.ruhe();
  p.eq("wieder zu sehen: sofort der neue Stand und eine neue Verbindung", await zahl() - n, 1);
  p.eq("Abmelden des Dienstes („verbunden: false“): Ansicht zu, Verbindung zu", await (async () => { w.verbunden = false; await sage(s, w.sicht()); await s.zeit(1000); await s.warte(() => document.querySelector("#mu-g").hidden, { was: "Ansicht zu" }); await s.zeit(301e3); return [await offen(s), (await kasten(s))?.[1], await s.js(() => __ws.at(-1).zugemacht)]; })(), [false, "Mit Sonos verbinden", true]);
  await s.zu();
}

// ---------- Meldungen bleiben aus, obwohl Sonos sie schicken sollte: Die Seite merkt es und fragt wieder öfter
async function taub(p) {
  const w = dienst({ live: true }), s = await offeneSeite(p, w);
  w.lied = 1; await s.zeit(61e3); await still(s);
  const v = status(s); await s.zeit(30e3);
  p.eq("eine Änderung fällt erst beim Nachfragen auf: Das kann ein Zufall sein, der Takt bleibt", [await s.text("#mu-titel"), status(s) - v, w.karten], ["Gleis ohne Ende", 0, ["{}"]]);
  w.lied = 2; await s.zeit(40e3); await still(s);
  p.eq("zum zweiten Mal: Die Seite lässt die Meldungen neu bestellen", [await s.text("#mu-titel"), w.karten], ["Seeluft", ["{}", '{"neu":true}']]);
  const v1 = status(s); await s.zeit(30e3); const a = status(s) - v1; await s.zeit(31 * 60e3); await still(s);
  const v2 = status(s); await s.zeit(50e3);
  p.eq("… und fragt eine halbe Stunde lang wieder alle 5 s, danach wieder selten", [a >= 5 && a <= 7, status(s) - v2 <= 1], [true, true]);
  w.lief = 0; w.pos = 3000; w.lied = 0; await s.zeit(61e3); w.lied = 1; await s.zeit(61e3); await still(s);
  p.eq("ein Titel, der gerade erst anfing, zählt nicht (die Meldung wäre gleich gekommen)", w.karten.length, 2);
  w.zustand = "pause"; w.ruhe = 9 * 60e3; await sage(s, w.sicht()); await s.zeit(100e3); w.zustand = "aus"; await s.zeit(60e3); await still(s);
  w.zustand = "spielt"; w.ruhe = 0; w.pos = 60000; await s.zeit(151e3); await still(s);
  p.eq("Pausiertes, das nach 10 min von selbst abläuft, zählt auch nicht", w.karten.length, 2);
  await s.zu();
}

// ---------- Abfragetakt ohne Meldungen
async function takt(p) {
  const w = dienst(), s = await p.seite({ hash: "start", speicher: SP, quellen: welt(w), vorher: leitung });
  await start(s); await s.zeit(1000); let v = status(s); await s.zeit(30e3);
  p.eq("Takt beim Spielen: alle 5 s", [v <= 2, status(s) - v], [true, 6]);
  w.zustand = "pause"; await s.zeit(6e3); await still(s); v = status(s); await s.zeit(32e3);
  p.eq("… pausiert alle 8 s", status(s) - v, 4);
  w.zustand = "aus"; await s.zeit(9e3); await still(s); v = status(s); await s.zeit(32e3);
  p.eq("… wenn nichts läuft ebenso: Musik vom Handy erscheint nach spätestens 8 s", status(s) - v, 4);
  w.zustand = "spielt"; w.pos = w.lieder[0].dauer - 3000; await s.zeit(9e3); await still(s); v = status(s); await s.zeit(4500);
  p.eq("endet der Titel gleich, fragt die Seite kurz danach", status(s) - v, 1);
  w.pos = w.lieder[0].dauer; w.lief = 9000; await s.zeit(6e3); await still(s); v = status(s); await s.zeit(20e3);
  p.eq("… steht der Dienst noch am Ende des Titels, bleibt es beim gewöhnlichen Takt", status(s) - v, 4);
  w.alt = true; w.pos = 60000; w.lief = 0; await s.zeit(6e3); await still(s); v = status(s); await s.zeit(30e3);
  p.eq("Sonos antwortet dem Dienst gerade nicht (alter Stand): alle 10 s, die Anzeige bleibt", [status(s) - v, await s.js(() => !!document.querySelector("#fokus-kacheln .mu-k"))], [3, true]);
  w.verbunden = false; await s.zeit(11e3); await still(s); v = status(s); await s.zeit(290e3); const a = status(s) - v; await s.zeit(11e3);
  p.eq("nicht mit Sonos verbunden: alle 5 min", [a, status(s) - v], [0, 1]);
  await s.zu();
}

// ---------- Ausfälle
async function ausfaelle(p) {
  const w = dienst(), s = await offeneSeite(p, w), U = p.UHR;
  w.statusFehler = "aus"; await s.zeit(11e3); await still(s);
  p.eq("zwei Aussetzer: Anzeige bleibt stehen", [await offen(s), (await kasten(s))?.[0]], [true, "Nordlicht über AubingDie Kartografen"]);
  await s.zeit(5e3); await still(s); await s.zeit(500);
  p.eq("dritter Aussetzer in Folge: nichts mehr zeigen (Ansicht zu, Kasten weg)", [await offen(s), await kasten(s)], [false, null]);
  let v = status(s); await s.zeit(61e3);
  p.eq("ohne Stand: weiter im 30-s-Takt gefragt", status(s) - v, 2);
  w.statusFehler = null; await s.zeit(31e3); await still(s);
  p.eq("Dienst wieder da: Kasten wieder da", (await kasten(s))?.[0], "Nordlicht über AubingDie Kartografen");
  w.statusFehler = { status: 200, body: { zustand: "spielt", titel: "ohne verbunden" } }; await s.zeit(6e3); await still(s);
  p.eq("unerwartete Antwort zählt als Aussetzer (Anzeige bleibt zunächst)", (await kasten(s))?.[0], "Nordlicht über AubingDie Kartografen");
  w.statusFehler = { status: 429, body: { error: "gesperrt", bis: U + 3600e3 } }; await s.zeit(6e3); await still(s);
  p.eq("gesperrt (429): sofort nichts mehr zeigen", [await kasten(s), await offen(s)], [null, false]);
  await s.zu();
}

// ---------- Zustände des Dienstes im Kasten; fremder Text; Besuch; Eingabefeld; Abmelden
async function zustaende(p) {
  for (const [name, o, soll] of [
    ["nicht eingerichtet (Schlüssel fehlen)", { verbunden: false, eingerichtet: false }, ["Noch nicht eingerichtet: Es fehlen die beiden Sonos-Schlüssel (siehe README, „Musik“)."]],
    ["Freigabe verloren", { verbunden: false, verloren: true }, ["Die Freigabe bei Sonos gilt nicht mehr – bitte neu verbinden.", "Mit Sonos verbinden"]],
    ["nichts läuft (auch: Fernsehton)", { zustand: "aus" }, ["Gerade läuft nichts.", "Sonos verbundenTrennen"]],
  ]) {
    const s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(dienst(o)), vorher: leitung });
    await start(s); await s.zeit(25e3);
    p.eq("Zustand " + name, [await kasten(s), await offen(s), await s.js(() => __ws.length)], [soll, false, o.verbunden === false ? 0 : 1]);
    await s.zu();
  }
  {   // nichts läuft: Die Lautstärken der Räume holt die Seite erst für den Kasten
    const w = dienst({ zustand: "aus" }), s = await p.seite({ hash: "start", speicher: SP, quellen: welt(w), vorher: leitung });
    await start(s); const vor = an(s, MU + "/raeume").length; await s.gehe("freizeit"); await s.warte(() => document.querySelector("#mu-box .mu-rm .z")?.textContent === "24", { was: "Lautstärken der Räume" });
    p.eq("nichts läuft: Räume mit Lautstärke, sobald „Freizeit“ offen ist (GET /raeume)", [vor, an(s, MU + "/raeume").map(a => a.methode), await raeume(s, "#mu-box")], [0, ["GET"], ["✓ Wohnzimmer 24", "✓ Küche 18", "○ Bad", "○ Werkstatt"]]);
    await s.zu();
  }
  {   // fremder Text mit HTML und Überlänge, zu viele und kaputte Räume
    const raum = (i, name) => ({ id: "R" + i, name, dabei: i < 2, lage: "spielt", laut: i === 1 ? 250 : 33.4, stumm: false });
    const w = dienst({ raeume: [raum(0, XSS), raum(1, "<b>Küche</b> " + "lang ".repeat(40)), null, { name: "ohne Kennung" }, { id: "x".repeat(300) }, ...Array.from({ length: 20 }, (_, i) => ({ ...raum(i + 2, "Raum " + i), lage: ["quatsch", "aus"][i % 2] }))].filter(Boolean),
      extra: { titel: XSS + " " + "sehr lang ".repeat(40), von: "<b>fett</b>", album: "<i>Album</i>", bild: "https://bilder.example.com/cover.jpg", naechstes: { titel: XSS, von: "<b>x</b>", bild: "../x" } } });
    const s = await offeneSeite(p, w), g = await gross(s), r = await raeume(s);
    p.eq("fremder Text: Titel gekürzt, alles bleibt Text, kein Bild von fremden Adressen", [g.titel.length, g.titel.startsWith(XSS), g.von, g.next, await s.js(() => document.querySelectorAll("#mu-titel *, #mu-von :not(b), #mu-next :not(b,span), #mu-raeume .n *, .mu-jetzt b *").length), s.an("example.com").length, an(s, "/bild").length],
      [160, true, "<b>fett</b> · <i>Album</i>", `Als Nächstes: ${XSS} · <b>x</b>`, 0, 0, 0]);
    p.eq("Räume: höchstens 16, ohne Kennung oder mit überlanger gar nicht, Lautstärke 0 bis 100 und ganzzahlig, unbekannte Lage = nicht erreichbar", [r.length, r[1], r[2].slice(-4), r.some(x => /ohne Kennung/.test(x)), r.slice(3, 5)], [17, `✓ ${XSS} 33`, " 100", false, ["○ Raum 0 fern", "○ Raum 1"]]);
    await s.zu();
  }
  {   // Besuch: ohne Verbinden und Trennen; Bilder fehlen oder haben ein falsches Format
    const w = dienst({ bild: i => i ? null : { art: "image/svg+xml", daten: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>") } }), s = await p.seite({ hash: "freizeit", speicher: { ...SP, besuch: true }, quellen: welt(w), vorher: leitung });
    await start(s);
    p.eq("Besuchsmodus: Kasten ohne „Trennen“, Räume da", [await kasten(s), (await raeume(s, "#mu-box")).length], [["Nordlicht über AubingDie Kartografen"], 5]);
    await s.zeit(20e3); await still(s);
    p.eq("Titelbild in falschem Format (SVG) oder keines (404): Platzhalter, kein zweiter Versuch", [await s.js(() => document.querySelector("#mu-box img").getAttribute("src")), an(s, "/bild").length], [null, 2]);
    w.bild = bildchen; w.lied = 1; await s.zeit(6e3); await still(s); await s.warte(() => document.querySelector("#mu-box img").naturalWidth === 8, { was: "Bild beim zweiten Versuch" });
    p.eq("… klappte nur das Vorausladen nicht, holt die Seite das Bild, wenn der Titel dran ist", an(s, "/bild").map(a => a.url.slice(-4)), ["cdef", "3210", "3210", "3333"]);
    w.verbunden = false; await s.zeit(6e3); await still(s);
    p.eq("Besuchsmodus, Sonos nicht verbunden: kein Kasten (kein „Verbinden“ für Gäste)", [await kasten(s), await offen(s)], [null, false]);
    await s.zu();
  }
  {   // Abmelden räumt alles weg
    const w = dienst(), s = await p.seite({ hash: "start", speicher: SP, quellen: welt(w), vorher: leitung });
    await start(s); await s.zeit(25e3); await s.warte(() => document.querySelector("#mu-cover img.da"), { was: "große Ansicht mit Bild" });
    await s.js(() => { const f = window.pageText; window.pageText = () => new Promise(() => {}); void f; });   // das Neuladen danach abwarten hieße: Seite weg
    await s.taste("Escape"); await s.gehe("haushalt"); await s.tippe("#sp-ab"); await s.zeit(1000); await s.tippe("#sp-ab"); const v = status(s); await s.zeit(400e3);
    p.eq("Gerät abmelden: nichts von der Musik bleibt auf der Seite, keine Abfrage, keine Verbindung mehr", [await s.js(() => [document.querySelectorAll(".mu-k").length, document.querySelector("#musik").hidden, document.querySelector("#mu-g").hidden, ["#mu-titel", "#mu-von", "#mu-next", "#mu-raeume", "#mu-box", "#mu-info"].map(q => document.querySelector(q).textContent).join(""),
      document.querySelectorAll("#mu-cover img[src]").length, muBilder.size, muData, __ws.every(x => x.zugemacht || x.readyState === 3)]), status(s) - v], [[0, true, true, "", 0, 0, null, true], 0]);
    await s.zu();
  }
}

export default async function (p) {
  for (const teil of [ohneDienst, kastenTeil, befehle, verbindung, taub, takt, ausfaelle, zustaende]) await teil(p);
}
