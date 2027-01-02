// Steuert einen Chrome ohne Zusatzpakete (DevTools-Protokoll über eine Pipe) für den Prüflauf der Seite.
// Der Browser kommt nie ins echte Netz: Jede Anfrage wird abgefangen und aus dem Projektordner oder von den
// nachgestellten Quellen des Prüflaufs beantwortet; was niemand nachstellt, scheitert und wird gemeldet.
// Zusätzlich zeigt der Browser auf einen toten Proxy – selbst eigene Hintergrundabrufe von Chrome kommen nicht hinaus.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, normalize, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { appText } from "./app.mjs";

export const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..");
export const HERKUNFT = "https://sisko2891.github.io";          // die Seite läuft unter ihrer echten Adresse (CSP, Herkunft)
export const BASIS = HERKUNFT + "/Muenchen-radar/";
const PROGRAMMFEHLER = /Cannot (?:read|set|access|convert|destructure)|is not (?:a function|defined|iterable|a constructor)|constant variable|Invalid (?:time value|array length|count value)|call stack|Reduce of empty|argument must be|digits/;
const ARTEN = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const VON_PLATTE = /^(index\.html|js\/[\w.-]+|lib\/[\w./-]+|img\/[\w./-]+|fonts\/[\w./-]+)$/;   // data/ nie von der Platte: nur erfundene Daten

function chromePfad() {
  const kandidaten = [process.env.CHROME_BIN, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/opt/pw-browsers/chromium"];
  const p = kandidaten.find(k => k && existsSync(k));
  if (!p) throw new Error("kein Chrome gefunden (CHROME_BIN setzen)");
  return p;
}

// ---------- Uhr und Zeitgeber in der Seite: Zeit läuft normal weiter, lässt sich aber vorstellen (fällige Zeitgeber laufen dann sofort)
function uhrSkript(start) {
  const D = Date, echtSetT = setTimeout, echtClrT = clearTimeout;
  // der Versatz überlebt ein Neuladen der Seite (sessionStorage), sonst spränge die Uhr dabei zurück
  const merk = v => { try { sessionStorage.setItem("__uhr", String(v)); } catch {} return v; };
  let versatz = start - D.now();
  try { const v = sessionStorage.getItem("__uhr"); if (v != null) versatz = +v; else merk(versatz); } catch {}
  const jetzt = () => D.now() + versatz;
  class Datum extends D {
    constructor(...a) { if (a.length) super(...a); else super(jetzt()); }
    static now() { return jetzt(); }
  }
  window.Date = Datum;
  const uhren = new Map();
  let nr = 1e6;
  const stellen = u => { u.h = echtSetT(() => laufen(u), Math.max(0, u.um - jetzt())); };
  function laufen(u) {
    if (!uhren.has(u.id)) return;
    if (u.takt == null) uhren.delete(u.id); else { u.um = Math.max(u.um + u.takt, jetzt()); stellen(u); }
    if (typeof u.fn === "function") u.fn(...u.a);
  }
  const neu = (fn, ms, a, takt) => { const u = { id: nr++, fn, a, um: jetzt() + (+ms || 0), takt }; uhren.set(u.id, u); stellen(u); return u.id; };
  window.setTimeout = (fn, ms, ...a) => neu(fn, ms, a, null);
  window.setInterval = (fn, ms, ...a) => neu(fn, ms, a, Math.max(1, +ms || 0));
  window.clearTimeout = window.clearInterval = id => { const u = uhren.get(id); if (u) { echtClrT(u.h); uhren.delete(id); } };
  const luft = () => new Promise(r => { const k = new MessageChannel(); k.port1.onmessage = () => r(); k.port2.postMessage(0); });
  // Abrufe brauchen echte Zeit (das Prüfgerüst beantwortet sie von außen): Beim Vorstellen wartet die Uhr deshalb, bis
  // keiner mehr läuft – sonst überholte sie die Antworten, und in einer vorgestellten Stunde käme nur ein Abruf zustande.
  // Ein Abruf, der nach 1,5 s (echt) noch offen ist, gilt als hängend und hält die Uhr nicht weiter auf.
  const echtFetch = window.fetch, laufend = new Set();
  window.fetch = function (...a) {
    const m = { t: performance.now() }; laufend.add(m);
    const pr = echtFetch.apply(this, a), weg = () => echtSetT(() => laufend.delete(m), 2);   // kurz nachlaufen: der Körper wird noch gelesen
    pr.then(weg, weg);
    return pr;
  };
  const netzRuhe = async () => {
    for (;;) {
      let wartet = false;
      for (const m of laufend) { if (m.haengt) continue; if (performance.now() - m.t > 1500) m.haengt = true; else wartet = true; }
      if (!wartet) return;
      await new Promise(r => echtSetT(r, 2));
    }
  };
  // Zeitlimits von Abrufen (AbortSignal.timeout) laufen nach der gestellten Uhr
  if (typeof AbortSignal !== "undefined" && AbortSignal.timeout)
    AbortSignal.timeout = ms => { const c = new AbortController(); window.setTimeout(() => c.abort(new DOMException("The operation timed out.", "TimeoutError")), ms); return c.signal; };
  window.__uhr = {
    jetzt, zahl: () => uhren.size,
    // Uhr um ms vorstellen; alles, was bis dahin fällig wird, läuft in der richtigen Reihenfolge (zur jeweils gestellten Zeit)
    async vor(ms) {
      const ziel = jetzt() + ms;
      await netzRuhe();
      for (let n = 0; n < 200000; n++) {
        let u = null;
        for (const x of uhren.values()) if (x.um <= ziel && (!u || x.um < u.um)) u = x;
        if (!u) break;
        if (u.um > jetzt()) versatz += u.um - jetzt();
        echtClrT(u.h);
        if (u.takt == null) uhren.delete(u.id); else u.um += u.takt;
        try { if (typeof u.fn === "function") u.fn(...u.a); } catch (e) { echtSetT(() => { throw e; }, 0); }
        await luft(); await netzRuhe();
      }
      versatz += ziel - jetzt(); merk(versatz);
      for (const x of uhren.values()) { echtClrT(x.h); stellen(x); }
    },
    // Uhr auf einen festen Zeitpunkt stellen, ohne Zeitgeber auszulösen (vor dem Laden der Seite gedacht)
    auf(t) { versatz = merk(t - D.now()); for (const x of uhren.values()) { echtClrT(x.h); stellen(x); } },
    // die Uhr des Geräts wird verstellt (ging vor, wird zurückgestellt): Date springt um ms, die Zeitgeber laufen weiter wie
    // bisher – im Browser hängen sie nicht an der Uhrzeit
    springe(ms) { versatz = merk(versatz + ms); for (const x of uhren.values()) { echtClrT(x.h); x.um += ms; stellen(x); } },
  };
}

export async function browserStarten() {
  const profil = mkdtempSync(join(tmpdir(), "pruefung-"));
  const kind = spawn(chromePfad(), ["--headless=new", "--remote-debugging-pipe", "--user-data-dir=" + profil, "--no-sandbox", "--no-first-run",
    "--no-default-browser-check", "--disable-gpu", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage", "--disable-background-networking", "--disable-component-update",
    "--disable-sync", "--disable-default-apps", "--disable-extensions", "--metrics-recording-only", "--mute-audio", "--hide-scrollbars",
    "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>", "--disable-features=Translate,MediaRouter,OptimizationHints,InterestFeedContentSuggestions",
    "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const [hin, her] = [kind.stdio[3], kind.stdio[4]];
  let nr = 0, rest = Buffer.alloc(0), zu = false;
  const offen = new Map(), hoerer = new Set();
  her.on("data", stueck => {
    rest = Buffer.concat([rest, stueck]);
    for (let i; (i = rest.indexOf(0)) >= 0;) {
      const m = JSON.parse(rest.subarray(0, i).toString()); rest = rest.subarray(i + 1);
      if (m.id) { const o = offen.get(m.id); offen.delete(m.id); if (o) m.error ? o.nein(new Error(`${o.was}: ${m.error.message}`)) : o.ja(m.result); }
      else for (const h of hoerer) h(m);
    }
  });
  kind.on("exit", () => { zu = true; for (const o of offen.values()) o.nein(new Error("Browser beendet")); offen.clear(); });
  const sende = (method, params = {}, sessionId) => new Promise((ja, nein) => {
    if (zu) return nein(new Error("Browser beendet"));
    const id = ++nr; offen.set(id, { ja, nein, was: method });
    hin.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  });
  const ende = async () => {
    if (!zu) { try { await Promise.race([sende("Browser.close"), new Promise(r => setTimeout(r, 2000))]); } catch {} }
    await new Promise(r => { if (zu) r(); else { kind.once("exit", r); setTimeout(() => { try { kind.kill("SIGKILL"); } catch {} r(); }, 3000); } });
    try { rmSync(profil, { recursive: true, force: true, maxRetries: 3 }); } catch {}
  };
  const b = { sende, hoerer, ende, wiederholt: [], seite: o => seiteOeffnen(b, o) };
  return b;
}

// Eine Seite (eigener, leerer Speicher) mit nachgestellter Welt.
//   quellen: Liste aus [Muster, Antwort]; Muster = RegExp auf die ganze Adresse oder Funktion(URL, anfrage) → true.
//     Die erste passende Quelle gilt. Antwort: Objekt/Liste (JSON) | Text | { status, kopf, text | json | bytes } | "aus"
//     (Netzfehler) | Funktion(anfrage) → eines davon (auch async). anfrage = { url: URL, methode, kopf, text }.
//   Ohne passende Quelle: Dateien der Seite kommen von der Platte, data/*.json fehlt (404), alles andere scheitert und
//   steht danach in s.fremd (Abruf, den niemand nachgestellt hat).
async function seiteOeffnen(b, { quellen = [], breite = 1180, hoehe = 820, uhr = Date.UTC(2027, 0, 13, 9, 30), zone = "Europe/Berlin",
  speicher = {}, hash = "", beruehrung = true, laden = true, vorher = null } = {}) {
  const { browserContextId } = await b.sende("Target.createBrowserContext", { disposeOnDetach: true });
  const { targetId } = await b.sende("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await b.sende("Target.attachToTarget", { targetId, flatten: true });
  const s = (m, p) => b.sende(m, p, sessionId);
  const fehler = [], fremd = [], abrufe = [], meldungen = [];
  let unterwegs = 0, zuletzt = Date.now();
  const seite = { quellen: [...quellen], fehler, fremd, abrufe, meldungen };

  const antworten = async e => {
    const url = new URL(e.request.url), anfrage = { url, methode: e.request.method, kopf: Object.fromEntries(Object.entries(e.request.headers).map(([k, v]) => [k.toLowerCase(), v])), text: e.request.postData ?? "" };
    if (url.protocol === "data:" || url.protocol === "blob:" || url.href === "about:blank") return s("Fetch.continueRequest", { requestId: e.requestId });
    abrufe.push({ url: url.href, methode: anfrage.methode, kopf: anfrage.kopf, text: anfrage.text, zeit: Date.now() });
    let a;
    for (const [muster, antwort] of seite.quellen)
      if (muster instanceof RegExp ? muster.test(url.href) : muster(url, anfrage)) { a = typeof antwort === "function" ? await antwort(anfrage) : antwort; break; }
    if (a === undefined && url.href.startsWith(BASIS)) {
      const pfad = decodeURIComponent(url.pathname.slice(new URL(BASIS).pathname.length)) || "index.html";
      const datei = normalize(join(WURZEL, pfad));
      // js/app.js gibt es im Projekt nicht: zusammengefügt aus den Teilen in js/app/, wie beim Veröffentlichen (pruefung/app.mjs)
      if (pfad === "js/app.js") a = { status: 200, kopf: { "content-type": ARTEN[".js"] }, text: appText() };
      else if (VON_PLATTE.test(pfad) && datei.startsWith(WURZEL) && existsSync(datei) && statSync(datei).isFile())
        a = { status: 200, kopf: { "content-type": ARTEN[extname(datei)] || "application/octet-stream" }, bytes: readFileSync(datei) };
      else a = { status: 404, text: "fehlt" };
    }
    if (a === undefined) { fremd.push(`${anfrage.methode} ${url.href}`); a = "aus"; }
    if (a === "aus") return s("Fetch.failRequest", { requestId: e.requestId, errorReason: "ConnectionRefused" });
    if (typeof a === "string") a = { text: a };
    else if (!a || typeof a !== "object" || !("status" in a || "text" in a || "json" in a || "bytes" in a)) a = { json: a };
    const koerper = a.bytes ? Buffer.from(a.bytes) : Buffer.from(a.json !== undefined ? JSON.stringify(a.json) : a.text ?? "");
    const kopf = { "content-type": a.json !== undefined ? "application/json" : "text/plain; charset=utf-8", ...(a.kopf || {}) };
    // fremde Herkunft: wie die echten Quellen CORS erlauben, sonst sähe die Seite die Antwort nie (eigene Kopfzeilen gehen vor)
    if (url.origin !== HERKUNFT && !Object.keys(kopf).some(k => k.toLowerCase() === "access-control-allow-origin")) {
      kopf["access-control-allow-origin"] = anfrage.kopf.origin || "*";
      kopf["access-control-allow-headers"] = anfrage.kopf["access-control-request-headers"] || "*";
      kopf["access-control-allow-methods"] = "GET, POST, PUT, DELETE, OPTIONS";
    }
    return s("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: a.status || 200,
      responseHeaders: Object.entries(kopf).map(([name, value]) => ({ name, value: String(value) })), body: koerper.toString("base64") });
  };
  const hoerer = m => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Fetch.requestPaused") {
      unterwegs++;
      antworten(m.params).catch(e => { if (/Invalid InterceptionId/.test(e.message)) return; fehler.push("Prüfgerüst: " + e.message); return s("Fetch.failRequest", { requestId: m.params.requestId, errorReason: "Failed" }).catch(() => {}); })
        .finally(() => { unterwegs--; zuletzt = Date.now(); });
    } else if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails; fehler.push("Fehler in der Seite: " + (d.exception?.description || d.text || "").split("\n").slice(0, 2).join(" "));
    } else if (m.method === "Runtime.consoleAPICalled") {
      const t = m.params.args.map(a => a.value ?? a.description ?? "").join(" ").slice(0, 300);
      meldungen.push(`${m.params.type}: ${t}`);
      // Die Seite fängt Fehler je Kasten ab und warnt nur: Ein Programmfehler bleibt trotzdem einer (Netzfehler dagegen sind erlaubt)
      if (m.params.type === "warning" && PROGRAMMFEHLER.test(t)) fehler.push("Abgefangener Fehler in der Seite: " + t);
    } else if (m.method === "Log.entryAdded") {
      const e = m.params.entry; meldungen.push(`${e.level}: ${e.text} ${e.url || ""}`.trim().slice(0, 300));
    }
  };
  b.hoerer.add(hoerer);

  await s("Page.enable"); await s("Runtime.enable"); await s("Log.enable");
  await s("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await s("Emulation.setTimezoneOverride", { timezoneId: zone });
  await s("Emulation.setLocaleOverride", { locale: "de-DE" }).catch(() => {});
  await s("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Pruefung)", acceptLanguage: "de-DE,de" });
  const groesse = (w, h) => s("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
  await groesse(breite, hoehe);
  if (beruehrung) await s("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const anfang = `(${uhrSkript})(${uhr});` + `(${sp => { try { if (sessionStorage.getItem("__voll")) return; sessionStorage.setItem("__voll", "1");   // nur beim ersten Laden: Neuladen behält, was die Seite gespeichert hat
      for (const [k, v] of Object.entries(sp)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); } catch {} }})(${JSON.stringify(speicher)});`
    + 'try{ServiceWorkerContainer.prototype.register=async u=>{(window.__sw=window.__sw||[]).push(String(u));};}catch{}'   // sw.js liefe am Prüfgerüst vorbei ins Netz (eigene Prüfung: teile/ablage.mjs)
    + (vorher ? `(${vorher})();` : "");
  await s("Page.addScriptToEvaluateOnNewDocument", { source: anfang });

  // ---------- Werkzeuge für die Prüfungen
  // Ausdruck oder Funktion in der Seite auswerten (Ergebnis als Wert; Promises werden abgewartet)
  seite.js = async (fn, ...args) => {
    const expression = typeof fn === "function" ? `(${fn})(...${JSON.stringify(args)})` : String(fn);
    const r = await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error("in der Seite: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).split("\n")[0]);
    return r.result.value;
  };
  // warten, bis keine Abrufe mehr unterwegs sind (und die Seite kurz Luft hatte)
  seite.ruhe = async (ms = 60, hoechstens = 8000) => {
    const bis = Date.now() + hoechstens;
    while (Date.now() < bis) { if (!unterwegs && Date.now() - zuletzt >= ms) return true; await new Promise(r => setTimeout(r, 15)); }
    return false;
  };
  // warten, bis die Bedingung (Funktion oder Ausdruck, in der Seite) wahr ist; liefert den Wert oder wirft nach der Frist
  seite.warte = async (fn, { frist = 5000, was = "" } = {}, ...args) => {
    const bis = Date.now() + frist;
    for (;;) {
      const w = await seite.js(fn, ...args).catch(() => null);
      if (w) return w;
      if (Date.now() > bis) throw new Error("Frist abgelaufen: " + (was || String(fn).slice(0, 120)));
      await new Promise(r => setTimeout(r, 25));
    }
  };
  // Uhr der Seite vorstellen (fällige Zeitgeber laufen), danach Abrufe abwarten
  seite.zeit = async ms => { await seite.js(`__uhr.vor(${+ms})`); await seite.ruhe(); };
  seite.jetzt = () => seite.js("__uhr.jetzt()");
  // gleitet das Element gerade ins Bild (Fenster, Bänder), warten, bis es steht (höchstens 1,5 s)
  const steht = wahl => Promise.race([new Promise(r => setTimeout(r, 1500)), seite.js(w => { const e = document.querySelector(w);
    const rueckt = a => a.effect?.target?.contains(e) && !a.effect.pseudoElement && a.effect.getComputedTiming().iterations !== Infinity
      && a.effect.getKeyframes().some(k => Object.keys(k).some(n => /^(transform|translate|scale|rotate|top|left|right|bottom|inset|width|height|margin|padding|flex)/.test(n)));
    return e && Promise.all(document.getAnimations().filter(a => a.playState === "running" && rueckt(a)).map(a => a.finished.catch(() => 0))).then(() => 1); }, wahl)]);
  // Mitte des Elements; ab hier schreibt die Seite mit, ob der Tipp ankommt (__tipp)
  const mitte = async wahl => {
    const r = await seite.js(w => { const e = typeof w === "string" ? document.querySelector(w) : null; if (!e) return null; e.scrollIntoView({ block: "center", inline: "center" });
      const b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2; if (!b.width || !b.height) return null;
      window.__tipp?.ende.abort();
      const T = window.__tipp = { ende: new AbortController(), klick: false, weg: false, gesperrt: !!e.closest(":disabled,[inert]"), finger: [] }, o = { capture: true, passive: true, signal: T.ende.signal };
      addEventListener("pointerdown", () => { const n = e.getBoundingClientRect(); T.weg = !e.isConnected || x < n.left || x > n.right || y < n.top || y > n.bottom; }, o);
      for (const k of ["touchstart", "touchend"]) addEventListener(k, ev => T.finger.push(ev), o);
      addEventListener("click", () => { T.klick = true; }, o);
      return { x, y }; }, wahl);
    if (!r) throw new Error("nicht sichtbar: " + wahl);
    return r;
  };
  // echtes Antippen (Berührung) bzw. Klicken (Maus) in die Mitte des Elements – auf einem ausgelasteten Rechner geht es gelegentlich
  // ins Leere: Das Ziel rückt zwischen Messen und Tippen weiter, oder der Browser macht aus der Berührung keinen Klick (zwei kurz
  // nacheinander gelten ihm als Doppeltipp). Dann noch einmal. Kommt der Tipp an, aber auf etwas, das davorliegt, bleibt es dabei.
  seite.tippe = async wahl => {
    for (let i = 0; i < 3; i++) {
      await steht(wahl); const m = await mitte(wahl).catch(e => { if (!i) throw e; }); if (!m) break;      // inzwischen weg: Der Tipp kam doch noch an
      const { x, y } = m;
      if (beruehrung) { await s("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await s("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
      else { for (const type of ["mousePressed", "mouseReleased"]) await s("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); }
      let t; for (let k = 0; k < 12; k++) {      // null: Die Seite wurde dabei neu geladen
        t = await seite.js(() => { const T = window.__tipp; return T ? { an: T.klick || T.gesperrt || T.finger.some(f => f.defaultPrevented), weg: T.weg } : null; }).catch(() => null);
        if (!t || t.weg || t.an) break;
        await new Promise(r => setTimeout(r, 20));
      }
      if (!t || (t.an && !t.weg)) break;
      b.wiederholt.push(`${wahl} (${t.weg ? "rückte weiter" : "kein Klick"})`);
    }
    await seite.ruhe(30);
  };
  seite.schreibe = async (wahl, text) => {
    await seite.js(w => { const e = document.querySelector(w); e.focus(); if ("value" in e) e.value = ""; }, wahl);
    await s("Input.insertText", { text });
    await seite.js(w => { const e = document.querySelector(w); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, wahl);
  };
  seite.taste = async key => { for (const type of ["keyDown", "keyUp"]) await s("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: key === "Enter" ? 13 : key === "Escape" ? 27 : 0, text: key === "Enter" && type === "keyDown" ? "\r" : undefined }); await seite.ruhe(30); };
  seite.groesse = async (w, h) => { await groesse(w, h); await seite.js(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))); };
  seite.text = wahl => seite.js(w => { const e = document.querySelector(w); return e ? e.innerText : null; }, wahl);
  seite.sichtbar = wahl => seite.js(w => { const e = document.querySelector(w); if (!e) return false; const b = e.getBoundingClientRect(), st = getComputedStyle(e);
    return b.width > 0 && b.height > 0 && st.visibility !== "hidden" && st.display !== "none"; }, wahl);
  seite.gehe = async h => { await seite.js(x => { location.hash = x; }, h); await seite.ruhe(); };
  seite.bild = async datei => { const { data } = await s("Page.captureScreenshot", { format: "png" }); (await import("node:fs")).writeFileSync(datei, Buffer.from(data, "base64")); };
  // Abrufe an einen Rechner bzw. passend zum Muster (für „was ging wohin?“)
  seite.an = muster => abrufe.filter(a => muster instanceof RegExp ? muster.test(a.url) : a.url.includes(muster));
  seite.lade = async (h = hash) => {
    await s("Page.navigate", { url: BASIS + (h ? "#" + h : "") });
    await seite.warte(() => document.readyState === "complete", { was: "Seite geladen" });
    await seite.ruhe(120);
  };
  seite.neuLaden = async () => { await s("Page.reload", { ignoreCache: true }); await seite.warte(() => document.readyState === "complete", { was: "Seite neu geladen" }); await seite.ruhe(120); };
  seite.cdp = s;        // rohe DevTools-Aufrufe (Methode, Parameter) für Sonderfälle
  seite.zu = async () => { b.hoerer.delete(hoerer); await b.sende("Target.disposeBrowserContext", { browserContextId }).catch(() => {}); };
  if (laden) await seite.lade();
  return seite;
}
