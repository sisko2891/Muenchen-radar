// Kaputte Fassung abfangen: Syntaxprüfung vor dem Veröffentlichen (pruefung/syntax.mjs, update.yml) und der Notfall-Wächter
// in js/skin.js – läuft app.js nicht bis zum Ende durch, sucht er nach einer neuen Fassung und lädt neu. Alle Daten erfunden.
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, symlinkSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { WURZEL, BASIS } from "../browser.mjs";
import { syntaxFehler, gemeinsamFehler, seitenSkripte } from "../syntax.mjs";
import { appText, TEILE } from "../app.mjs";

const SEK = 1e3, MIN = 60e3;
const HTML = readFileSync(join(WURZEL, "index.html"), "utf8");
const JS = text => ({ kopf: { "content-type": "text/javascript; charset=utf-8" }, text });
const KAPUTT = JS("function kaputt( {\n");
const STARTFEHLER = JS("throw new Error('Startfehler (Prüfung)');\n");
const SEITE = text => ({ kopf: { "content-type": "text/html; charset=utf-8" }, text });
const ANMELDUNG = SEITE("<!doctype html><title>WLAN-Anmeldung</title><p>Bitte melden Sie sich an.</p>");
const A = "aaaaaaaaaaaa", B = "bbbbbbbbbbbb", C = "cccccccccccc";
// Seite, wie sie nach dem Veröffentlichen aussieht: Skripte mit Prüfsummen-Marke (?v=…)
const markiert = v => HTML.replace(/(src|href)="(js\/[\w.-]+\.js)"/g, `$1="$2?v=${v}"`);
const istSeite = a => /text\/html/.test(a.kopf.accept || "");     // Laden der Seite selbst (nicht der Abruf des Wächters)
const bis = async (s, t) => { const j = await s.jetzt(); if (t > j) await s.zeit(t - j); };
const markieren = s => s.js(() => { window.__marke = 1; });
const marke = s => s.js(() => window.__marke === 1);   // weg, sobald die Seite neu geladen hat
const zeile = s => s.js(() => { const z = document.getElementById("notfall"); return z ? z.textContent : null; });
const stand = s => s.js(() => { let t = null; try { t = sessionStorage.getItem("castleNotfall"); } catch {} return { t: t && JSON.parse(t), name: window.name }; });
const geholt = s => s.abrufe.filter(a => a.url === BASIS).length;
// Uhr über ein Neuladen hinweg vorstellen (den Versatz vorher merken, sonst spränge die Uhr beim Neuladen zurück) und warten,
// bis die neue Seite steht – mit laufendem app.js (läuft) oder mit der Zeile des Wächters
async function neuLaden(s, ms, laeuft) {
  await s.js(m => sessionStorage.setItem("__uhr", String(+sessionStorage.getItem("__uhr") + m)), ms);
  await s.js(`__uhr.vor(${ms})`).catch(() => {});
  await s.warte(l => document.readyState === "complete" && window.__marke !== 1 && !!window.__uhr && (l ? window.castleBereit === true : !!document.getElementById("notfall")),
    { was: "Seite hat sich neu geladen", frist: 15000 }, laeuft);
  await s.ruhe(120);
}

export default async function (p) {
  // ---------- Syntaxprüfung
  // js/app.js entsteht aus den Teilen in js/app/ (pruefung/app.mjs): jeder Teil für sich, dann das zusammengefügte Skript
  const dateien = ["js", "lib", "js/app"].flatMap(o => readdirSync(join(WURZEL, o)).filter(f => f.endsWith(".js")).map(f => join(WURZEL, o, f)));
  const APP = join(WURZEL, "js", "app.js"), appT = appText(), teil = d => dirname(d) === join(WURZEL, "js", "app");
  p.wahr("Syntaxprüfung: Skripte gefunden", dateien.filter(d => !teil(d)).length >= 6 && dateien.filter(teil).length === TEILE.length);
  p.eq("Syntaxprüfung: alle Skripte der Seite in Ordnung (jeder Teil von app.js für sich)", dateien.map(d => [d.slice(WURZEL.length + 1), syntaxFehler(d)]).filter(([, f]) => f), []);
  p.eq("Syntaxprüfung: das zusammengefügte app.js in Ordnung", syntaxFehler("js/app.js", appT), null);
  p.eq("Skripte: kein Rückblick in Suchmustern – iPads vor iPadOS 16.4 könnten sonst die ganze Datei nicht lesen", dateien.filter(d => /\(\?<[!=]/.test(readFileSync(d, "utf8"))).map(d => d.slice(WURZEL.length + 1)), []);
  p.eq("app.js: liegt nicht im Projekt (wird zusammengefügt – eine alte Kopie führte nur in die Irre)", existsSync(APP), false);
  p.eq("app.js: jeder Teil beginnt mit seinem Kopf, in der Reihenfolge von TEILE", TEILE.filter((t, i) => !appT.split("\n").some(z => z.startsWith(`// ---------- js/app.js, Teil „${t}“: `))
    || appT.indexOf(`Teil „${t}“: `) < (i ? appT.indexOf(`Teil „${TEILE[i - 1]}“: `) : 0)), []);
  p.eq("Syntaxprüfung: Fehler mit Zeile erkannt", syntaxFehler("x.js", "var a = 1;\nfunction x( {\n  return 2;\n}\n")?.zeile, 3);
  p.eq("Syntaxprüfung: geprüft wie im Browser (kein return außerhalb einer Funktion)", !!syntaxFehler("x.js", "return 1;\n"), true);
  const reihe = seitenSkripte(join(WURZEL, "index.html"));
  p.eq("Syntaxprüfung: Skripte der Seite in Ladereihenfolge", reihe.map(d => d.slice(WURZEL.length + 1)), ["js/skin.js", "js/katzinger.js", "js/baeder.js", "js/pr.js", "js/radar.js", "js/feuerwerk.js", "js/musikhimmel.js", "js/app.js"]);
  const rest = dateien.filter(d => !reihe.includes(d) && !teil(d)).sort();
  p.eq("Syntaxprüfung: alle zusammen (ein Namensraum, dazu die nachgeladenen) in Ordnung",
    gemeinsamFehler([...reihe, ...rest].map(d => ({ datei: d, text: d === APP ? appT : readFileSync(d, "utf8") }))), null);
  p.eq("Syntaxprüfung: doppelt vergebener Name in zwei Skripten erkannt (Datei und Zeile)",
    gemeinsamFehler([{ datei: "a.js", text: "var x = 1;\nfunction notfallAus() {}\n" }, { datei: "b.js", text: "// b\nlet y = 2;\nconst notfallAus = 3;\n" }]),
    { datei: "b.js", zeile: 3, text: "Identifier 'notfallAus' has already been declared" });
  p.eq("Syntaxprüfung: zusammen – \"use strict\" des ersten Skripts gilt nicht für die anderen",
    gemeinsamFehler([{ datei: "a.js", text: "\"use strict\";\nvar a = 1;" }, { datei: "b.js", text: "with ({}) {}" }]), null);
  // Aufruf von der Kommandozeile, wie in update.yml (auch über einen verlinkten Pfad – sonst prüfte er still nichts)
  const tmp = mkdtempSync(join(tmpdir(), "syntax-"));
  try {
    const PRG = join(WURZEL, "pruefung/syntax.mjs");
    writeFileSync(join(tmp, "gut.js"), "var gut = 1;\n"); writeFileSync(join(tmp, "kaputt.js"), "var a = 1;\nfunction x( {\n");
    writeFileSync(join(tmp, "doppelt.js"), "let gut = 2;\n");
    writeFileSync(join(tmp, "index.html"), '<script src="gut.js?v=1"></script>\n<script type="module" src="modul.js"></script>\n<script src="doppelt.js"></script>');
    symlinkSync(PRG, join(tmp, "verlinkt.mjs"));
    const lauf = (...a) => { const r = spawnSync(process.execPath, a, { encoding: "utf8" }); return [r.status, r.stdout.trim()]; };
    const [s1, o1] = lauf(PRG, join(tmp, "gut.js")), [s2, o2] = lauf(PRG, join(tmp, "gut.js"), join(tmp, "kaputt.js"));
    p.eq("Kommandozeile: in Ordnung → Status 0", [s1, /1 Skripte geprüft, alle in Ordnung/.test(o1)], [0, true]);
    p.eq("Kommandozeile: Syntaxfehler → Status 1 mit Anmerkung (Datei, Zeile)", [s2, /::error file=.*kaputt\.js,line=3::Syntaxfehler/.test(o2)], [1, true]);
    p.eq("Kommandozeile: ohne Dateien → Status 1", lauf(PRG)[0], 1);
    p.eq("Kommandozeile: über einen verlinkten Pfad aufgerufen → prüft trotzdem", lauf(join(tmp, "verlinkt.mjs"), join(tmp, "kaputt.js"))[0], 1);
    const [s3, o3] = lauf(PRG, "--seite", join(tmp, "index.html"), join(tmp, "doppelt.js"), join(tmp, "gut.js"));
    p.eq("Kommandozeile: --seite – doppelter Name über zwei Skripte → Status 1", [s3, /::error file=.*doppelt\.js,line=1::Syntaxfehler – Identifier 'gut'/.test(o3)], [1, true]);
    p.eq("Kommandozeile: --seite – Skript der Seite fehlt in der Liste → Status 1", lauf(PRG, "--seite", join(tmp, "index.html"), join(tmp, "gut.js"))[0], 1);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  const yml = readFileSync(join(WURZEL, ".github/workflows/update.yml"), "utf8");
  const zus = yml.indexOf("- name: Seite zusammenstellen"), syn = yml.indexOf("\n          node pruefung/syntax.mjs --seite _site/index.html $(find _site -name '*.js' | sort)\n"),
    hoch = yml.indexOf("actions/upload-pages-artifact");
  p.wahr("Syntaxprüfung: im Ablauf beim Zusammenstellen der Seite, vor dem Hochladen, ohne Ausnahme bei Fehler", zus > 0 && syn > zus && hoch > syn && !/\n\s+- name:/.test(yml.slice(zus + 5, syn)));
  p.wahr("Syntaxprüfung: im Ablauf mit demselben Node wie bei den Prüfläufen", /\n {6}- uses: actions\/setup-node@[0-9a-f]{40} # v[\d.]+\n {8}continue-on-error: true\n {8}with:\n {10}node-version: "22"\n/.test(yml.slice(0, zus)));
  p.wahr("app.js: setzt am Ende das Zeichen für den Wächter", appT.trimEnd().split("\n").pop().startsWith("window.castleBereit=true;"));

  // ---------- Normalbetrieb: der Wächter bleibt still
  let s = await p.seite();
  await bis(s, p.UHR + 10 * MIN);
  p.eq("Normalbetrieb: app.js läuft, keine Zeile des Wächters", [await s.js(() => window.castleBereit), await zeile(s)], [true, null]);
  p.eq("Normalbetrieb: in 10 min kein zusätzlicher Abruf der Seite (nur die eigene Versionsprüfung nach 20 s)", geholt(s), 2);
  await s.zu();

  // ---------- Syntaxfehler in app.js; dann eine neue Fassung, die der Browser beim Neuladen noch nicht liefert; dann eine heile
  const q = { nav: A, holen: A, kaputt: new Set([A, B]) };
  s = await p.seite({ fehlerErlaubt: true, quellen: [[u => u.href === BASIS, a => SEITE(markiert(istSeite(a) ? q.nav : q.holen))],
    [u => u.pathname.endsWith("/js/app.js"), a => q.kaputt.has(a.url.searchParams.get("v")) ? KAPUTT : undefined]] });
  const t0 = await s.jetzt();
  p.eq("Syntaxfehler: Seite ist gestartet, app.js aber nicht", [await s.js(() => window.castleBereit ?? null), await s.js(() => !!window.__uhr)], [null, true]);
  p.wahr("Syntaxfehler: ruhige Zeile unten", /nicht richtig gestartet.*lädt dann selbst neu/.test(await zeile(s) || ""));
  p.eq("Syntaxfehler: die Zeile nimmt keine Berührung weg", await s.js(() => getComputedStyle(document.getElementById("notfall")).pointerEvents), "none");
  await markieren(s);
  await bis(s, t0 + 50 * SEK);
  p.eq("Syntaxfehler: in der ersten Minute holt der Wächter nichts", geholt(s), 1);
  await neuLaden(s, 20 * SEK, false);
  const holen = s.abrufe.filter(a => a.url === BASIS && !istSeite(a));
  p.eq("Syntaxfehler: nach 1 min holt er die Seite (einfaches GET) und lädt einmal neu – auch bei gleicher Fassung, ein Fehler kann vorübergehend sein",
    [holen.length, holen[0]?.methode, holen[0]?.text, await marke(s)], [1, "GET", "", false]);
  let st = await stand(s), t1 = await s.jetzt();
  p.wahr("Syntaxfehler: nächster Versuch mit derselben Fassung erst in 10 min", st.t?.n === 1 && st.t.ab - t1 > 9 * MIN && st.t.ab - t1 <= 10 * MIN && st.t.ziel.includes("js/app.js=" + A));
  await markieren(s);
  q.holen = B;                                           // neue Fassung veröffentlicht – der Browser liefert beim Neuladen aber noch die alte
  await neuLaden(s, 70 * SEK, false);
  p.eq("Neue Fassung: beim nächsten Nachsehen sofort neu geladen, ohne die 10 min abzuwarten", [await marke(s), (await s.jetzt()) - t0 < 5 * MIN], [false, true]);
  p.eq("Neue Fassung: der Browser lieferte noch die alte – wieder die Zeile", !!(await zeile(s)), true);
  await markieren(s);
  const t2 = await s.jetzt(), g2 = geholt(s);
  await bis(s, t2 + 15 * MIN + 30 * SEK);
  p.eq("Neue Fassung: kein Neuladen in Dauerschleife, solange der Browser die alte liefert (nachgesehen nach 1, 6, 11 min; Abstand jetzt 20 min)",
    [await marke(s), geholt(s) - g2], [true, 3]);
  q.nav = q.holen = C;                                   // noch eine Fassung, heil – sie wird geladen, ohne die 20 min abzuwarten
  await neuLaden(s, 1 * MIN, true);
  p.eq("Noch neuere Fassung: sofort geladen – app.js läuft, Zeile weg, Stand gelöscht",
    [(await s.jetzt()) - t2 < 20 * MIN, await s.js(() => window.castleBereit), await zeile(s), await stand(s)], [true, true, null, { t: null, name: "" }]);
  p.wahr("Noch neuere Fassung: ihre Skripte wurden geladen", s.abrufe.some(a => a.url === BASIS + "js/app.js?v=" + C));
  const n = geholt(s);
  await s.zeit(20 * MIN);
  p.eq("Neue Fassung: danach ist der Wächter still (nur noch die eigene Versionsprüfung)", geholt(s) - n, 1);
  await s.zu();

  // ---------- app.js kommt nicht an (WLAN weg beim Neuladen), und sessionStorage ist gesperrt (Safari „Alle Cookies blockieren“)
  const w = { da: false };
  s = await p.seite({ fehlerErlaubt: true,
    vorher: () => { for (const f of ["getItem", "setItem", "removeItem"]) { const echt = Storage.prototype[f];
      Storage.prototype[f] = function (k, ...a) { if (k === "castleNotfall") throw new DOMException("gesperrt", "SecurityError"); return echt.call(this, k, ...a); }; } },
    quellen: [[u => u.href === BASIS, () => SEITE(markiert(A))], [u => u.pathname.endsWith("/js/app.js"), () => w.da ? undefined : "aus"]] });
  const t3 = await s.jetzt();
  p.wahr("Skript fehlt: Zeile des Wächters", !!(await zeile(s)));
  await markieren(s);
  await neuLaden(s, 70 * SEK, false);
  p.eq("Skript fehlt: nach 1 min neu geladen, obwohl die Fassung gleich ist", await marke(s), false);
  p.wahr("Speicher gesperrt: der Stand liegt in window.name", (await stand(s)).name.startsWith("castleNotfall:{\"n\":1,"));
  await markieren(s);
  await bis(s, t3 + 10 * MIN);
  p.eq("Speicher gesperrt, Skript fehlt weiter: trotzdem kein erneutes Neuladen vor Ablauf von 10 min", await marke(s), true);
  w.da = true;
  await neuLaden(s, 4 * MIN, true);
  p.eq("Skript wieder da: neu geladen, app.js läuft, Zeile weg, window.name geleert", [await marke(s), await s.js(() => window.castleBereit), await zeile(s), (await stand(s)).name], [false, true, null, ""]);
  await s.zu();

  // ---------- Laufzeitfehler beim Start; der Abruf hängt; dann antwortet eine Anmeldeseite im WLAN; nach vielen Versuchen höchstens alle 120 min
  const h = { haengt: false, anmeldung: false, los: null };
  s = await p.seite({ fehlerErlaubt: true,
    vorher: () => { if (!sessionStorage.getItem("__vorbelegt")) { sessionStorage.setItem("__vorbelegt", "1"); sessionStorage.setItem("castleNotfall", JSON.stringify({ n: 6, ab: 0, ziel: "" })); } },
    quellen: [[u => u.href === BASIS, a => istSeite(a) ? SEITE(markiert(A)) : h.haengt ? new Promise(r => { h.los = r; }) : h.anmeldung ? ANMELDUNG : SEITE(markiert(A))],
      [u => u.pathname.endsWith("/js/app.js"), () => STARTFEHLER]] });
  const t4 = await s.jetzt();
  p.eq("Laufzeitfehler beim Start: app.js lief nicht durch – Zeile des Wächters", [await s.js(() => window.castleBereit ?? null), !!(await zeile(s))], [null, true]);
  await markieren(s);
  h.haengt = h.anmeldung = true;
  await bis(s, t4 + 90 * SEK);
  h.haengt = false; h.los?.(ANMELDUNG);                  // die hängende Anfrage freigeben (die Seite hat sie nach 20 s abgebrochen)
  p.eq("Abruf hängt: kein Neuladen", [geholt(s), await marke(s)], [2, true]);
  await bis(s, t4 + 6 * MIN + 30 * SEK);
  p.eq("Abruf hing: 5 min später trotzdem der nächste – die Anmeldeseite im WLAN führt zu keinem Neuladen", [geholt(s), await marke(s)], [3, true]);
  h.anmeldung = false;
  await neuLaden(s, 5 * MIN, false);
  st = await stand(s);
  const t5 = await s.jetzt();
  p.eq("Wieder diese Seite: neu geladen (gleiche Fassung, ein Startfehler kann vorübergehend sein)", await marke(s), false);
  p.wahr("Nach vielen Versuchen: nächster frühestens in 120 min (nicht länger)", st.t?.n === 7 && st.t.ab - t5 > 118 * MIN && st.t.ab - t5 <= 120 * MIN);
  await s.zu();

  // ---------- Das Laden hängt (app.js antwortet weder noch meldet es einen Fehler): kein „load“ – der Wächter startet nach 3 min trotzdem
  const l = { haengt: true, los: null };
  s = await p.seite({ laden: false, fehlerErlaubt: true, quellen: [[u => u.href === BASIS, () => SEITE(markiert(A))],
    [u => u.pathname.endsWith("/js/app.js"), () => l.haengt ? new Promise(r => { l.los = r; }) : undefined]] });
  await s.cdp("Page.navigate", { url: BASIS });
  await s.warte(() => !!window.__uhr && typeof notfallStart === "function" && !!document.body, { was: "skin.js geladen" });
  const t6 = await s.jetzt();
  await bis(s, t6 + 2 * MIN + 50 * SEK);
  p.eq("Laden hängt: zunächst noch keine Zeile (Seite lädt noch)", [await s.js(() => document.readyState), await zeile(s)], ["loading", null]);
  await bis(s, t6 + 3 * MIN + 10 * SEK);
  p.wahr("Laden hängt: nach 3 min die Zeile des Wächters", !!(await zeile(s)));
  l.haengt = false;
  await neuLaden(s, 70 * SEK, true);
  l.los?.(undefined);
  p.eq("Laden hing: 1 min später neu geladen – app.js läuft, Zeile weg", [await s.js(() => window.castleBereit), await zeile(s)], [true, null]);
  await s.zu();

  // ---------- Eingebettet in einen Rahmen (app.js bricht dort bewusst ab): der Wächter bleibt aus
  s = await p.seite({ laden: false, fehlerErlaubt: true, quellen: [[u => u.href === BASIS + "rahmen.html", SEITE(`<!doctype html><title>Rahmen</title><link rel="icon" href="data:,"><iframe src="${BASIS}" width="900" height="700"></iframe>`)]] });
  await s.cdp("Page.navigate", { url: BASIS + "rahmen.html" });
  await s.warte(() => document.readyState === "complete" && document.querySelector("iframe")?.contentDocument?.readyState === "complete", { was: "Rahmen geladen" });
  await s.js(m => document.querySelector("iframe").contentWindow.__uhr.vor(m), 10 * MIN);   // die Uhr im Rahmen (eigene Zeitgeber)
  await s.ruhe(120);
  p.eq("Eingebettet: keine Zeile, kein Abruf der Seite durch den Wächter (nur das Laden im Rahmen)",
    [await s.js(() => !!document.querySelector("iframe").contentDocument.getElementById("notfall")), geholt(s)], [false, 1]);
  await s.zu();
}
