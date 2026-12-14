// Prüfung des Heizungs-Dienstes ohne Netz: tado ist nachgestellt, alle Daten erfunden.  Aufruf:  node worker/pruefen.mjs
// Geprüft wird von außen, wie die Seite den Dienst nutzt (dienst.fetch → Speicher-Dienst TadoState): Speicher als Map, Wecker
// von Hand, Uhr gestellt. Jede Anfrage nach außen, die das nachgestellte tado nicht kennt, zählt als Fehler; die Meldungen des
// Dienstes werden abgefangen (die Ausgabe bleibt neutral).
import dienst, { TadoState } from "./index.js";

let ok = 0, fehl = 0;
const aus = console.log.bind(console);   // eigene Ausgabe – console.log selbst fängt unten die Meldungen des Dienstes ab
const eq = (name, ist, soll) => {
  const a = typeof ist === "object" ? JSON.stringify(ist) : ist, b = typeof soll === "object" ? JSON.stringify(soll) : soll;
  if (a === b) ok++; else { fehl++; aus("FEHLER", name, "\n  ist :", a, "\n  soll:", b); }
};
const wirft = async (name, fn, test = () => true) => {   // test: Status der Antwort oder eigene Prüfung des Fehlers
  try { await fn(); fehl++; aus("FEHLER", name, "(kein Fehler geworfen)"); }
  catch (e) { if (typeof test === "function" ? test(e) : e.code === test) ok++; else { fehl++; aus("FEHLER", name, e.message, e.code); } }
};
const teil = async (name, fn) => { try { await fn(); } catch (e) { fehl++; aus("FEHLER", name, "– abgebrochen:", e && e.message); } };

// ---------- Uhr, Netz, Fristen und Meldungen ersetzt (am Ende wiederhergestellt)
const EchtDate = Date, echtFetch = globalThis.fetch, echtFrist = AbortSignal.timeout, KANAELE = ["log", "info", "warn", "error", "debug"], echtKonsole = KANAELE.map(k => console[k]);
let uhr = 0;   // die gestellte Zeit in ms – der Dienst liest sie über Date.now() und new Date()
class Uhr extends EchtDate { constructor(...a) { super(...(a.length ? a : [uhr])); } static now() { return uhr; } }
const T = s => EchtDate.parse(s), iso = t => new EchtDate(t).toISOString(), MIN = 60e3, STD = 3600e3, TAG = 864e5;
const warte = ms => new Promise(r => setTimeout(r, ms));
const protokoll = [], fristen = [], hinaus = [], antworten = [], geheim = new Set();
let w = null, unerwartet = 0, ohneFrist = 0, weltNr = 0;
globalThis.Date = Uhr;
AbortSignal.timeout = ms => { fristen.push(ms); return new AbortController().signal; };
KANAELE.forEach(k => { console[k] = (...a) => { protokoll.push(a.join(" ")); }; });
globalThis.fetch = async (u, o) => w.hole(String(u), o || {});

// ---------- nachgestelltes tado (ein Zuhause, vier Räume und Warmwasser), Speicher und Wecker des Speicher-Dienstes
const PASS = "passwort-1", SEITE = "https://heizung.example", H1 = "192.0.2.10";   // Adressen nur aus den Beispielnetzen
geheim.add(PASS).add("alex@example.com").add("RU0000000000");
const AUS = { type: "HEATING", power: "OFF" }, AN = c => ({ type: "HEATING", power: "ON", temperature: { celsius: c } });
// Einstellung „von Hand“ (tado-App): dauerhaft, als Timer oder bis zum nächsten Zeitblock
const hand = c => ({ setting: c == null ? AUS : AN(c), bis: null, termination: { type: "MANUAL", typeSkillBasedApp: "MANUAL", projectedExpiry: null } });
const mitTimer = (c, bis) => ({ setting: AN(c), bis, termination: { type: "TIMER", typeSkillBasedApp: "TIMER", durationInSeconds: Math.round((bis - uhr) / 1000), expiry: iso(bis), projectedExpiry: iso(bis) } });
const bisBlock = (c, bis) => ({ setting: AN(c), bis, termination: { type: "TADO_MODE", typeSkillBasedApp: "NEXT_TIME_BLOCK", projectedExpiry: iso(bis) } });
const antwort = (status, body) => new Response(body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function welt({ pass = PASS } = {}) {
  const m = new Map(), kop = v => (v === undefined ? v : structuredClone(v));
  const sp = { m, wecker: null, kaputt: null, get: async k => kop(m.get(k)),
    put: async (k, v) => { if (sp.kaputt?.test(k)) { sp.kaputt = null; throw new Error("Speicher gestört"); } m.set(k, kop(v)); },   // kaputt: das nächste passende Schreiben scheitert
    delete: async k => { for (const y of [].concat(k)) m.delete(y); },
    setAlarm: async t => { sp.wecker = Number(t); }, deleteAlarm: async () => { sp.wecker = null; } };
  const t = { heim: 4711, anwesend: "HOME", nr: 0, codes: 0, code: null, login: "offen", gueltigS: 300, refresh: null, gueltig: new Set(), neu: true, alt: true, timerOk: true, blockOk: true, blockEnde: uhr + 6 * STD,
    zonen: [{ id: 0, name: "Warmwasser", type: "HOT_WATER" }, { id: 1, name: "Wohnzimmer", type: "HEATING" }, { id: 2, name: "Bad", type: "HEATING" }, { id: 3, name: "Gästezimmer", type: "HEATING" }, { id: 4, name: "Küche", type: "HEATING" }],
    // plan: Temperatur laut Zeitplan (null: aus) · ov: Einstellung von Hand · erkannt: tado meldet ein offenes Fenster · modus: tados eigener Fenstermodus (seit)
    // · wechsel {t, c}: nächster Wechsel im Zeitplan (tado meldet ihn; ab t gilt c)
    raum: { 1: { plan: 21, ist: 20.4, feuchte: 48.2, leistung: 35 }, 2: { plan: 23, ist: 22.1, feuchte: 57.6, leistung: 60 }, 3: { plan: null, ist: 17.3, feuchte: 51, leistung: 0 }, 4: { plan: 18, ist: 18.2, feuchte: 44, leistung: 0 } } };
  const x = { nr: ++weltNr, sp, t, anfragen: [], befehle: [], stoer: [], tore: [], geweckt: 0, namen: [], beiErneuern: null };
  x.env = { HEIZUNG_PASS: pass, TADO: { idFromName: n => { x.namen.push(n); return { n }; }, get: () => { x.geweckt++; return { fetch: req => x.objekt.fetch(req) }; } } };
  x.neu = () => { x.objekt = new TadoState({ storage: sp }, x.env); };   // auch: Dienst entladen und neu geladen (Speicher bleibt)
  x.neu();
  // Wecker: läuft nur, wenn die Uhr ihn erreicht hat; bis(ziel) stellt die Uhr vor und lässt dabei jeden fälligen Wecker laufen
  x.bis = async ziel => { for (let n = 0; sp.wecker != null && sp.wecker <= ziel && n < 2000; n++) { uhr = Math.max(uhr, sp.wecker); sp.wecker = null; await x.objekt.alarm(); } uhr = ziel; };
  x.stoere = (muster, wie, mal = Infinity) => { x.stoer.push({ muster, wie, mal }); };   // wie: {status, body} · {text} · {netz} · {danach} (kommt an, Antwort geht verloren)
  x.heil = () => { x.stoer.length = 0; };
  x.halte = muster => { const g = { muster, zu: false }; g.p = new Promise(r => { g.los = r; }); g.da = Promise.race([new Promise(r => { g.erreicht = r; }), warte(2000)]); x.tore.push(g); return g; };   // nächste passende Anfrage anhalten (da: sie ist angekommen)
  x.seit = () => { const n = x.anfragen.length; return (art = "api") => x.anfragen.slice(n).filter(a => art === "alle" || (art === "login") === a.includes("/oauth2/")); };

  const zustand = id => {
    const r = t.raum[id];
    if (!r) return { setting: { type: "HOT_WATER", power: "ON", temperature: { celsius: 55 } }, overlay: null, openWindow: null, sensorDataPoints: {}, activityDataPoints: {} };
    const setting = r.ov ? r.ov.setting : r.plan == null ? { type: "HEATING", power: "OFF", temperature: null } : AN(r.plan);
    return { tadoMode: t.anwesend || "HOME", setting, overlayType: r.ov ? "MANUAL" : null, overlay: r.ov ? { type: "MANUAL", setting: r.ov.setting, termination: r.ov.termination } : null,
      openWindow: r.modus ? { detectedTime: iso(r.modus), durationInSeconds: 900 } : null, ...(r.erkannt ? { openWindowDetected: true } : {}),
      ...(r.wechsel ? { nextScheduleChange: { start: iso(r.wechsel.t), setting: r.wechsel.c == null ? { type: "HEATING", power: "OFF", temperature: null } : AN(r.wechsel.c) } } : {}),
      activityDataPoints: r.ohne ? {} : { heatingPower: { type: "PERCENTAGE", percentage: r.leistung } },
      sensorDataPoints: r.ohne ? {} : { insideTemperature: { type: "TEMPERATURE", celsius: r.ist }, humidity: { type: "PERCENTAGE", percentage: r.feuchte } } };
  };
  const setzen = (id, b) => {   // wie tado: je nach Konto nur bestimmte Schreibweisen des Endes; Timer laufen von selbst ab
    const r = t.raum[id], term = b?.termination || {}, s = b?.setting || {}, neu = "typeSkillBasedApp" in term, art = neu ? term.typeSkillBasedApp : term.type, d = term.durationInSeconds;
    const nein = was => antwort(422, { errors: [{ code: "invalid", title: was }] });
    if (!r || s.type !== "HEATING" || !(s.power === "OFF" || (s.power === "ON" && typeof s.temperature?.celsius === "number"))) return nein("setting");
    if (neu ? !t.neu : !t.alt) return nein("termination");
    if (art === "TIMER") { if (!t.timerOk || !(Number.isInteger(d) && d > 0)) return nein("timer"); r.ov = { ...mitTimer(0, uhr + d * 1000), setting: s }; }
    else if (art === "MANUAL") r.ov = { ...hand(0), setting: s };
    else if (art === (neu ? "NEXT_TIME_BLOCK" : "TADO_MODE")) { if (!t.blockOk) return nein("block"); r.ov = { ...bisBlock(0, t.blockEnde), setting: s }; }
    else return nein("termination");
    x.befehle.push(`${id} ${s.power === "ON" ? s.temperature.celsius : "aus"} ${art === "TIMER" ? "TIMER " + d : art === "MANUAL" ? "MANUAL" : "BLOCK"}`);
    return antwort(200, { type: "MANUAL", setting: s, termination: r.ov.termination });
  };
  const ausgabe = () => {   // jede Ausgabe ersetzt beide Schlüssel (der alte Erneuerungs-Schlüssel gilt danach nicht mehr)
    const n = ++t.nr, a = `zugang-${x.nr}-${n}`, r = `erneuerung-${x.nr}-${n}`;
    t.gueltig = new Set([a]); t.refresh = r; geheim.add(a).add(r);
    return antwort(200, { access_token: a, refresh_token: r, token_type: "Bearer", expires_in: 600, scope: "offline_access" });
  };
  x.hole = async (u, o) => {
    const url = new URL(u), meth = o.method || "GET", login = url.origin === "https://login.tado.com", api = url.origin === "https://my.tado.com" && url.pathname.startsWith("/api/v2/");
    const pfad = api ? url.pathname.slice(7) : url.pathname, q = url.searchParams, art = q.get("grant_type");
    const key = meth + " " + pfad + (login && art ? (art === "refresh_token" ? " erneuern" : " geraet") : "");
    const fremd = () => { unerwartet++; aus("FEHLER unerwartete Anfrage nach außen:", meth, url.host + url.pathname); throw new Error("unerwartete Anfrage"); };
    hinaus.push({ url: u, kopf: o.headers || {}, koerper: o.body });
    if (!(o.signal instanceof AbortSignal)) ohneFrist++;
    if (!login && !api) fremd();
    x.anfragen.push(key);
    for (const r of Object.values(t.raum)) {   // abgelaufene Timer und Zeitblöcke; Wechsel im Zeitplan
      if (r.ov && r.ov.bis != null && r.ov.bis <= uhr) r.ov = null;
      if (r.wechsel && r.wechsel.t <= uhr) { r.plan = r.wechsel.c; delete r.wechsel; }
    }
    const bearbeiten = () => {
      if (login) {
        if (meth !== "POST" || !q.get("client_id")) return antwort(400, { error: "invalid_request" });
        if (pfad === "/oauth2/device_authorize" && q.get("scope") === "offline_access") {
          t.code = `geraetecode-${x.nr}-${++t.codes}`; t.login = "offen"; geheim.add(t.code);
          return antwort(200, { device_code: t.code, ...(t.gueltigS ? { expires_in: t.gueltigS } : {}), interval: 5, user_code: "ABC" + t.codes, verification_uri: "https://login.tado.com/oauth2/device", verification_uri_complete: "https://login.tado.com/oauth2/device?user_code=ABC" + t.codes });
        }
        if (pfad === "/oauth2/token" && art === "urn:ietf:params:oauth:grant-type:device_code") {
          if (!t.code || q.get("device_code") !== t.code || t.login === "abgelaufen") return antwort(400, { error: "expired_token" });
          if (t.login === "abgelehnt") return antwort(400, { error: "access_denied" });
          if (t.login !== "ok") return antwort(400, { error: "authorization_pending" });
          t.code = null; return ausgabe();
        }
        if (pfad === "/oauth2/token" && art === "refresh_token") {
          if (x.beiErneuern) x.beiErneuern();
          if (!t.refresh || q.get("refresh_token") !== t.refresh) return antwort(400, { error: "invalid_grant", error_description: "Token is not active" });
          return ausgabe();
        }
        return fremd();
      }
      if (!t.gueltig.has(String((o.headers || {}).Authorization).replace(/^Bearer /, ""))) return antwort(401, { errors: [{ code: "unauthorized", title: "Full authentication is required" }] });
      let g;
      if (meth === "GET" && pfad === "/me") return antwort(200, { name: "Alex", email: "alex@example.com", homes: t.heim ? [{ id: t.heim, name: "Zuhause" }] : [] });
      if (!(g = pfad.match(/^\/homes\/(\d+)\/(.+)$/))) return fremd();
      if (+g[1] !== t.heim) return antwort(403, { errors: [{ code: "accessDenied", title: "kein Zugriff auf dieses Zuhause" }] });
      const rest = g[2];
      if (meth === "GET" && rest === "zones") return antwort(200, t.zonen.map(z => ({ ...z, dateCreated: "2020-01-01T00:00:00.000Z", devices: [{ serialNo: "RU0000000000" }] })));
      if (meth === "GET" && rest === "zoneStates") return antwort(200, { zoneStates: Object.fromEntries(t.zonen.map(z => [z.id, zustand(z.id)])) });
      if (meth === "GET" && rest === "state") return antwort(200, t.anwesend ? { presence: t.anwesend, presenceLocked: false } : {});
      if ((g = rest.match(/^zones\/(\d+)\/(state|overlay)$/))) {
        const id = +g[1];
        if (!t.zonen.some(z => z.id === id)) return antwort(404, { errors: [{ code: "notFound", title: "zone not found" }] });
        if (meth === "GET" && g[2] === "state") return antwort(200, zustand(id));
        if (meth === "PUT" && g[2] === "overlay") return setzen(id, JSON.parse(o.body));
        if (meth === "DELETE" && g[2] === "overlay") { if (t.raum[id]) t.raum[id].ov = null; x.befehle.push(id + " frei"); return antwort(204); }
      }
      return fremd();
    };
    const regel = x.stoer.find(s => s.mal > 0 && s.muster.test(key));
    let r;
    if (regel) {
      regel.mal--;
      if (regel.wie.danach) bearbeiten();
      if (regel.wie.netz || regel.wie.danach) throw new TypeError("fetch failed (Einzelheit, die nicht nach außen gehört)");
      r = "text" in regel.wie ? antwort(200, regel.wie.text) : antwort(regel.wie.status, regel.wie.body ?? {});
    } else r = bearbeiten();
    const tor = x.tore.find(g => !g.zu && g.muster.test(key));
    if (tor) { tor.zu = true; tor.erreicht(); await tor.p; }
    return r;
  };
  w = x; return x;
}

// Anfrage wie von der Seite (Passwort, Adresse, Gerätekennung als Kopfzeilen); ruf: Antwort oder Fehler mit dem Status als code
async function anfrage(pfad, { m, k, roh, pass = PASS, ip = H1, ger, origin, kopf = {} } = {}) {
  const h = { ...kopf }, body = roh !== undefined ? roh : k !== undefined ? JSON.stringify(k) : undefined;
  if (pass !== null) h["X-Castle-Pass"] = pass;
  if (ip) h["CF-Connecting-IP"] = ip;
  if (ger) h["X-Castle-Geraet"] = ger;
  if (origin) h.Origin = origin;
  if (body !== undefined) h["Content-Type"] = "application/json";
  const r = await dienst.fetch(new Request(SEITE + pfad, { method: m || (body !== undefined ? "POST" : "GET"), headers: h, body, ...(body instanceof ReadableStream ? { duplex: "half" } : {}) }), w.env, {});
  const txt = await r.text();
  antworten.push(txt + " " + JSON.stringify([...r.headers]));
  let d = null; try { d = txt ? JSON.parse(txt) : null; } catch { d = txt; }
  return { status: r.status, d, kopf: r.headers };
}
const ruf = async (pfad, k, opt = {}) => { const r = await anfrage(pfad, { k, ...opt }); if (r.status !== 200) throw Object.assign(new Error(r.d?.error || "Fehler"), { code: r.status, d: r.d }); return r.d; };
const st = async opt => (await anfrage("/status", opt)).status;
const raum = (s, id) => s.raeume.find(r => r.id === id);
const stand = async (ms = MIN) => { uhr += ms; return ruf("/status"); };   // Uhr vor (der Dienst merkt sich den Stand 50 s), dann abrufen
const puts = n => n().filter(a => a.startsWith("PUT")).length;
const gemeldet = text => protokoll.some(z => z.includes(text));
async function verbunden(opt) {   // Anmeldung bei tado wie von der Seite: beginnen, bestätigen, abfragen
  const x = welt(opt);
  await ruf("/login/start", {}); x.t.login = "ok";
  if (!(await ruf("/login/poll", {})).fertig) throw new Error("Anmeldung im Prüflauf gescheitert");
  return x;
}

try {
// ---------- Vordertür: Freigabe für die Seite, ohne Passwort, angekündigte Größe – ohne den Speicher-Dienst zu wecken
await teil("Vordertür", async () => {
  uhr = T("2026-12-07T08:00:00Z");
  const x = welt(), opt = o => dienst.fetch(new Request(SEITE + "/set", { method: "OPTIONS", headers: o ? { Origin: o } : {} }), x.env, {});
  const o = await opt(), frei = r => r.headers.get("Access-Control-Allow-Origin"), erlaubt = frei(o);
  eq("OPTIONS: 204 ohne Körper", [o.status, await o.text()], [204, ""]);
  eq("Freigabe: genau eine https-Adresse bei github.io (kein Stern)", /^https:\/\/[a-z0-9-]+\.github\.io$/.test(erlaubt), true);
  eq("OPTIONS: Kopfzeilen", ["Access-Control-Allow-Methods", "Access-Control-Allow-Headers", "Access-Control-Max-Age", "Vary"].map(k => o.headers.get(k)), ["GET, POST, OPTIONS", "Content-Type, X-Castle-Pass, X-Castle-Geraet", "600", "Origin"]);
  eq("eigene Herkunft freigegeben", frei(await opt(erlaubt)), erlaubt);
  for (const [i, fremd] of ["https://boese.example", erlaubt + ".boese.example", erlaubt.replace("https:", "http:"), erlaubt + ":8443", "null"].entries())
    eq("fremde Herkunft nicht freigegeben (" + i + ")", frei(await opt(fremd)), erlaubt);
  for (const [m, pfad, k] of [["GET", "/status"], ["GET", "/"], ["GET", "/login/start"], ["POST", "/set", { zone: 1, temp: 21 }], ["POST", "/plan", { v: 1, fenster: [] }], ["POST", "/login/poll", {}]]) {
    const r = await anfrage(pfad, { m, k, pass: null });
    eq(`ohne Passwort abgewiesen: ${m} ${pfad}`, [r.status, r.d], [401, { error: "Passwort fehlt" }]);
  }
  eq("leeres Passwort wie keines", [(await anfrage("/status", { pass: "" })).status], [401]);
  const r = await anfrage("/status", { pass: null, origin: erlaubt }), r2 = await anfrage("/status", { pass: null, origin: "https://boese.example" });
  eq("Antwort: Kopfzeilen", ["Content-Type", "Cache-Control", "X-Content-Type-Options", "Access-Control-Allow-Origin", "Vary"].map(k => r.kopf.get(k)), ["application/json", "no-store", "nosniff", erlaubt, "Origin"]);
  eq("Antwort an fremde Herkunft: nicht freigegeben", frei({ headers: r2.kopf }), erlaubt);
  for (const cl of ["4097", "100000", "-1", "abc"]) {
    const g = await anfrage("/set", { roh: "{}", kopf: { "Content-Length": cl } });
    eq("angekündigter Körper zu groß oder unlesbar (" + cl + ")", [g.status, g.d], [413, { error: "zu groß" }]);
  }
  eq("… alles ohne den Speicher-Dienst zu wecken und ohne tado", [x.geweckt, x.anfragen], [0, []]);
  eq("4096 Byte angekündigt: durchgelassen", (await anfrage("/gibt-es-nicht", { roh: "{}", kopf: { "Content-Length": "4096" } })).status, 404);
  eq("GET: die Angabe zählt nicht", (await anfrage("/gibt-es-nicht", { kopf: { "Content-Length": "100000" } })).status, 404);
  eq("immer derselbe Speicher-Dienst", [x.geweckt, new Set(x.namen).size], [2, 1]);
  const d = await x.objekt.fetch(new Request(SEITE + "/status"));
  eq("der Speicher-Dienst prüft selbst: ohne Passwort 401", [d.status, await d.json()], [401, { error: "Passwort fehlt" }]);
});

// ---------- Wege und Körper (richtiges Passwort; tado nicht verbunden)
await teil("Wege und Körper", async () => {
  uhr = T("2026-12-07T08:00:00Z");
  const x = welt(), erlaubt = (await anfrage("/", { pass: null })).kopf.get("Access-Control-Allow-Origin");
  x.sp.m.set("overlayOk", { type: "MANUAL" });
  for (const pfad of ["/", "/gibt-es-nicht", "/status/", "/STATUS", "/set/1", "/login", "/plan/ende/x"]) {
    const a = await anfrage(pfad), b = await anfrage(pfad, { k: {} });
    eq("unbekannter Weg " + pfad, [a.status, a.d, b.status], [404, { error: "unbekannt" }, 404]);
  }
  for (const pfad of ["/plan", "/plan/ende"]) { const a = await anfrage(pfad); eq(pfad + " nur mit POST", [a.status, a.d], [405, { error: "nur POST" }]); }
  const r = await anfrage("/status", { origin: erlaubt });
  eq("tado nicht verbunden: 409 ohne Grund", [r.status, r.d, r.kopf.get("Access-Control-Allow-Origin"), r.kopf.get("Cache-Control")], [409, { error: "tado nicht verbunden", grund: null }, erlaubt, "no-store"]);
  for (const [pfad, k] of [["/set", { zone: 1, temp: 21 }], ["/off", { zone: 1 }], ["/auto", { zone: 1 }]]) eq("nicht verbunden: " + pfad, (await anfrage(pfad, { k })).status, 409);
  // Körper: höchstens 4096 Byte – auch ohne Größenangabe oder mit falscher
  const leer = JSON.stringify({ zone: 1, temp: 21, x: "" }), genau = n => JSON.stringify({ zone: 1, temp: 21, x: "a".repeat(n - leer.length) });
  eq("Körper mit genau 4096 Byte: angenommen", (await anfrage("/set", { roh: genau(4096) })).status, 409);
  const g = await anfrage("/set", { roh: genau(4097) });
  eq("Körper mit 4097 Byte: zu groß", [g.status, g.d], [413, { error: "zu groß" }]);
  eq("gezählt werden Byte, nicht Zeichen", (await anfrage("/set", { roh: JSON.stringify({ x: "ä".repeat(2050) }) })).status, 413);
  const strom = () => new ReadableStream({ start(c) { for (let i = 0; i < 3; i++) c.enqueue(new Uint8Array(2000).fill(32)); c.close(); } });
  eq("Körper als Strom mit zu kleiner Größenangabe: zu groß", (await anfrage("/set", { roh: strom(), kopf: { "Content-Length": "10" } })).status, 413);
  for (const roh of ["{kaputt", "", "[]", "5", '"text"', "null"]) {
    const a = await anfrage("/set", { m: "POST", roh }), b = await anfrage("/plan", { m: "POST", roh });
    eq("unlesbarer oder unpassender Körper " + JSON.stringify(roh), [a.status, b.status, b.d], [400, 400, { error: "Plan ungültig" }]);
  }
  eq("ohne Körper: /set und /off und /auto → 400", [await st({}), (await anfrage("/set", { m: "POST" })).status, (await anfrage("/off", { m: "POST" })).status, (await anfrage("/auto", { m: "POST" })).status], [409, 400, 400, 400]);
  for (const pfad of ["/set", "/off", "/auto", "/login/start", "/login/poll"]) for (const m of ["GET", "PUT"])
    eq(`nur POST schaltet: ${m} ${pfad} → 405`, [(await anfrage(pfad, { m, ...(m === "PUT" ? { k: { zone: 1, temp: 21 } } : {}) })).status], [405]);
  eq("… alles ohne Anfrage nach außen; ein Speicher-Eintrag der früheren Fassung ist aufgeräumt", [x.anfragen, x.sp.m.has("overlayOk")], [[], false]);
});

// ---------- Passwort und Bremse (tado nicht verbunden: 409 = durchgelassen, 401 = falsch, 429 = gesperrt)
await teil("Passwort", async () => {
  uhr = T("2026-12-07T08:00:00Z");
  let x = welt();
  const A = "203.0.113.7", falsch = async (pass, ip) => (await anfrage("/status", { pass, ip })).d;
  eq("richtiges Passwort: durchgelassen", await st({ ip: A }), 409);
  for (const [i, p] of ["passwort-2", "passwort-", "passwort-11", "Passwort-1", "1-trowssap", "x", "p".repeat(3000)].entries()) {
    const r = await anfrage("/status", { pass: p, ip: "198.51.100." + i });
    eq("nur genau das Passwort gilt (" + i + ")", [r.status, r.d], [401, { error: "Passwort falsch", rest: 4 }]);
  }
  eq("falsches Passwort auf unbekanntem Weg: 401, nicht 404", (await anfrage("/gibt-es-nicht", { pass: "falsch", ip: "198.51.100.9" })).status, 401);
  // je Anschluss 5 Fehlversuche in 15 min
  const t0 = uhr, reste = [];
  for (const p of ["f-1", "f-1", "f-2", "f-3", "f-3", "f-4", "f-5"]) { reste.push((await falsch(p, A)).rest); uhr += MIN; }
  eq("5 Fehlversuche je Anschluss, dasselbe falsche Passwort zählt nur einmal", reste, [4, 4, 3, 2, 2, 1, 0]);
  const g = await anfrage("/status", { ip: A });
  eq("danach gesperrt – auch mit dem richtigen Passwort", [g.status, g.d], [429, { error: "gesperrt", bis: t0 + 15 * MIN }]);
  eq("gesperrt: auch weitere Versuche", await falsch("f-6", A), { error: "gesperrt", bis: t0 + 15 * MIN });
  eq("andere Adresse bleibt frei", await st({ ip: "203.0.113.8" }), 409);
  x.neu();
  eq("Sperre übersteht das Entladen des Dienstes", await st({ ip: A }), 429);
  uhr = t0 + 15 * MIN - 1000; eq("kurz vor Ablauf noch gesperrt", await st({ ip: A }), 429);
  uhr = t0 + 15 * MIN + 1000; eq("nach 15 min wieder frei", await st({ ip: A }), 409);
  eq("… und die Zählung beginnt neu", (await falsch("f-7", A)).rest, 4);
  const B = "203.0.113.20";
  await falsch("g-1", B); await falsch("g-2", B);
  eq("ein Treffer löscht die Fehlversuche des Anschlusses nicht", [await st({ ip: B }), (await falsch("g-3", B)).rest], [409, 2]);
  const par = await Promise.all(Array.from({ length: 10 }, (_, i) => anfrage("/status", { ip: "203.0.113.30", pass: "gleichzeitig-" + i })));
  eq("10 gleichzeitige Fehlversuche: 5 gezählt, 5 gesperrt", [par.map(r => r.status).sort().join(), par.filter(r => r.status === 401).map(r => r.d.rest).sort().join()], ["401,401,401,401,401,429,429,429,429,429", "0,1,2,3,4"]);
  eq("Speicher: weder Adressen noch Passwörter im Klartext", /203\.0\.113|198\.51\.100|192\.0\.2|passwort|f-\d|g-\d|gleichzeitig/i.test(JSON.stringify([...x.sp.m])), false);
  eq("… alles ohne Anfrage nach außen", x.anfragen, []);

  // IPv6: ein /64 zählt als ein Anschluss; ohne Adresse zählen alle zusammen
  x = welt();
  for (let i = 0; i < 5; i++) await falsch("v6-" + i, `2001:db8:1:2:${i + 1}::9`);
  eq("IPv6: ein /64 ist ein Anschluss (auch anders geschrieben), das nächste /64 bleibt frei", [await st({ ip: "2001:db8:1:2::1" }), await st({ ip: "2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd" }), await st({ ip: "2001:db8:1:3::1" })], [429, 429, 409]);
  for (let i = 0; i < 5; i++) await falsch("ohne-" + i, null);
  eq("ohne Adresse: ein gemeinsamer Zähler", [await st({ ip: null }), await st({ ip: H1 })], [429, 409]);

  // ohne hinterlegtes Passwort kommt niemand hinein
  x = welt(); delete x.env.HEIZUNG_PASS;
  for (const [i, p] of ["undefined", "null", "x"].entries()) eq(`kein Passwort hinterlegt: „${p}“ gilt nicht`, await st({ pass: p, ip: "198.51.100." + i }), 401);

  // 30 Fehlversuche von überall in 1 h → 1 h Sperre für Unbekannte; Zuhause und bekannte Geräte bleiben frei
  uhr = T("2026-12-07T08:00:00Z"); x = welt();
  const G = "ab".repeat(16);
  await st({ ip: H1 }); await st({ ip: "192.0.2.77", ger: G });
  const alle = [];
  for (let i = 0; i < 30; i++) alle.push((await anfrage("/status", { ip: "198.51.100." + i, pass: "geraten-" + i })).status);
  eq("30 Fehlversuche von 30 Adressen: jeder einzeln nur „falsch“", alle.join(), Array(30).fill(401).join());
  const u = await anfrage("/status", { ip: "203.0.113.5" });
  eq("… danach sind Unbekannte 1 h gesperrt – auch mit dem richtigen Passwort", [u.status, u.d], [429, { error: "gesperrt", bis: uhr + STD }]);
  eq("das Zuhause bleibt frei", await st({ ip: H1 }), 409);
  eq("ein bekanntes Gerät bleibt frei, auch von neuer Adresse", await st({ ip: "203.0.113.6", ger: G }), 409);
  eq("unbekannte, falsch geformte oder fehlende Gerätekennung: gesperrt", [await st({ ip: "203.0.113.11", ger: "cd".repeat(16) }), await st({ ip: "203.0.113.12", ger: G.toUpperCase() }), await st({ ip: "203.0.113.13", ger: G.slice(1) }), await st({ ip: "203.0.113.14" })], [429, 429, 429, 429]);
  eq("Zuhause mit falschem Passwort: gezählt, nicht ausgesperrt", await falsch("vertippt", H1), { error: "Passwort falsch", rest: 4 });
  uhr += STD - 1000; eq("kurz vor Ablauf der Stunde noch gesperrt", await st({ ip: "203.0.113.5" }), 429);
  uhr += 2000; eq("nach 1 h wieder frei", await st({ ip: "203.0.113.5" }), 409);

  // höchstens 100 Fehlversuche am Tag, auch über viele Adressen und Stunden verteilt
  const tT = uhr = T("2026-12-08T08:00:00Z"); x = welt();
  let nr = 0;
  const raten = async n => { for (let i = 0; i < n; i++, nr++) await falsch("geraten-" + nr, "198.51.100." + nr); };
  await raten(30); uhr = tT + STD + MIN; await raten(30); uhr = tT + 2 * STD + 2 * MIN; await raten(30); uhr = tT + 3 * STD + 3 * MIN; await raten(10);
  const v = await anfrage("/status", { ip: "203.0.113.5" });
  eq("100 Fehlversuche am Tag: Unbekannte gesperrt bis zum Ende der 24 h", [v.status, v.d], [429, { error: "gesperrt", bis: tT + TAG }]);
  uhr = tT + TAG - MIN; eq("… kurz vorher noch gesperrt", await st({ ip: "203.0.113.5" }), 429);
  uhr = tT + TAG + MIN; eq("… danach frei", await st({ ip: "203.0.113.5" }), 409);

  // Freigestellte: je Quelle höchstens 20 verschiedene Fehlversuche in 24 h; ein bekanntes Gerät hat seinen eigenen Zähler
  const tQ = uhr = T("2026-12-07T08:00:00Z"); x = welt();
  const D = "0123456789abcdef".repeat(2);
  await st({ ip: H1 }); await st({ ip: H1, ger: D });
  for (let runde = 0, i = 0; runde < 4; runde++, uhr += 16 * MIN) for (let j = 0; j < 5; j++) await falsch("gast-" + i++, H1);
  const q = await anfrage("/status", { ip: H1 });
  eq("Zuhause: 20 verschiedene Fehlversuche → gesperrt bis 24 h nach dem ersten", [q.status, q.d], [429, { error: "gesperrt", bis: tQ + TAG }]);
  eq("… das bekannte Gerät der Bewohner bleibt frei (ein Gast sperrt es nicht aus)", await st({ ip: H1, ger: D }), 409);
  uhr = tQ + TAG + MIN; eq("… nach 24 h ist auch die Adresse wieder frei", await st({ ip: H1 }), 409);

  // Passwortwechsel: Freistellungen verfallen; nur eine Adresse, an der der vorige Zugang richtig war, darf trotz Sperre weiter versuchen
  uhr = T("2026-12-07T08:00:00Z"); x = welt(); geheim.add("passwort-2");
  await st({ ip: H1 }); await st({ ip: "192.0.2.77", ger: G });
  x.env.HEIZUNG_PASS = "passwort-2";
  for (let i = 0; i < 30; i++) await falsch("geraten-" + i, "198.51.100." + i);
  eq("nach dem Wechsel: Unbekannte gesperrt, das alte Passwort ist falsch", [await st({ ip: "203.0.113.5", pass: "passwort-2" }), await falsch(PASS, H1)], [429, { error: "Passwort falsch", rest: 4 }]);
  eq("Adresse, an der der vorige Zugang richtig war: darf das neue Passwort versuchen", await st({ ip: "192.0.2.77", pass: "passwort-2" }), 409);
  eq("die Gerätekennung allein genügt nach dem Wechsel nicht", await st({ ip: "203.0.113.6", ger: G, pass: "passwort-2" }), 429);
  uhr += 8 * TAG;
  for (let i = 0; i < 30; i++) await falsch("spaeter-" + i, "198.51.100." + i);
  eq("nach 7 Tagen gilt das nicht mehr (wer das neue Passwort schon richtig hatte, bleibt frei)", [await st({ ip: H1, pass: "passwort-2" }), await st({ ip: "192.0.2.77", pass: "passwort-2" })], [429, 409]);

  // Speicher der früheren Fassung (Adressen im Klartext): Sperre und Zuhause bleiben, die Adressen verschwinden
  uhr = T("2026-12-07T08:00:00Z"); x = welt();
  const marke = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(PASS)))].slice(0, 4).map(b => b.toString(16).padStart(2, "0")).join("");
  x.sp.m.set("rl", { ip: { "203.0.113.9": { n: 5, t: uhr - MIN } }, ok: { ["pw:" + marke + "|" + H1]: uhr - TAG, "192.0.2.99": uhr }, alle: { n: 30, t: uhr - MIN }, sperre: uhr + 30 * MIN });
  eq("frühere Fassung: Sperre des Anschlusses bleibt – und schon danach steht keine Adresse mehr im Klartext im Speicher", [await st({ ip: "203.0.113.9" }), /203\.0\.113|192\.0\.2/.test(JSON.stringify([...x.sp.m]))], [429, false]);
  eq("… das Zuhause bleibt frei, Unbekannte gesperrt", [await st({ ip: H1 }), await st({ ip: "203.0.113.5" }), await st({ ip: "192.0.2.99" })], [409, 429, 429]);

  // viele Adressen: die Liste der Freistellungen wächst nicht unbegrenzt
  x = welt();
  for (let i = 0; i < 410; i++) await st({ ip: `198.51.${100 + (i >> 8)}.${i & 255}` });
  eq("Freistellungen: höchstens 400 Einträge", Object.keys(x.sp.m.get("rl").ok).length, 400);
});

// ---------- Anmeldung bei tado (Geräte-Code)
await teil("Anmeldung", async () => {
  uhr = T("2026-12-07T08:00:00Z");
  let x = welt(), n = x.seit();
  eq("Abfrage ohne begonnene Anmeldung: abgelaufen, ohne tado", [await ruf("/login/poll", {}), n("alle")], [{ fertig: false, abgelaufen: true }, []]);
  eq("Anmeldung beginnen: Link und Gültigkeit (Gerätecode bleibt beim Dienst)", await ruf("/login/start", {}), { link: "https://login.tado.com/oauth2/device?user_code=ABC1", gueltig: 300 });
  const u1 = new URL(hinaus.at(-1).url);
  eq("… Anfrage an tado", [u1.origin + u1.pathname, !!u1.searchParams.get("client_id"), u1.searchParams.get("scope")], ["https://login.tado.com/oauth2/device_authorize", true, "offline_access"]);
  eq("noch nicht bestätigt", await ruf("/login/poll", {}), { fertig: false });
  const u2 = new URL(hinaus.at(-1).url);
  eq("… Abfrage mit Gerätecode", [u2.origin + u2.pathname, u2.searchParams.get("device_code"), u2.searchParams.get("grant_type"), u2.searchParams.get("client_id") === u1.searchParams.get("client_id")], ["https://login.tado.com/oauth2/token", x.t.code, "urn:ietf:params:oauth:grant-type:device_code", true]);
  eq("vor der Bestätigung: nicht verbunden", await st({}), 409);
  uhr += 299e3; eq("kurz vor Ablauf des Codes: noch gefragt", [await ruf("/login/poll", {}), n("login").length], [{ fertig: false }, 3]);
  x.t.login = "ok";
  eq("bestätigt: fertig", await ruf("/login/poll", {}), { fertig: true });
  eq("danach: Räume da", (await ruf("/status")).raeume.length, 4);
  n = x.seit();
  eq("weitere Abfrage: erledigt, ohne tado", [await ruf("/login/poll", {}), n("alle")], [{ fertig: false, abgelaufen: true }, []]);

  for (const [lage, name] of [["abgelehnt", "bei tado abgelehnt"], ["abgelaufen", "Code bei tado abgelaufen"]]) {
    x = welt(); await ruf("/login/start", {}); x.t.login = lage;
    eq(name + ": sofort gemeldet", await ruf("/login/poll", {}), { fertig: false, abgelaufen: true });
    n = x.seit();
    eq("… und nicht weiter nachgefragt", [await ruf("/login/poll", {}), n("alle")], [{ fertig: false, abgelaufen: true }, []]);
  }
  x = welt(); x.t.gueltigS = 120;
  eq("Gültigkeit laut tado", (await ruf("/login/start", {})).gueltig, 120);
  n = x.seit(); uhr += 121e3; x.t.login = "ok";
  eq("Code laut Uhr abgelaufen: keine Abfrage mehr (auch wenn inzwischen bestätigt)", [await ruf("/login/poll", {}), n("alle"), await st({})], [{ fertig: false, abgelaufen: true }, [], 409]);
  x = welt(); x.t.gueltigS = 0;
  eq("ohne Angabe von tado: 5 min", (await ruf("/login/start", {})).gueltig, 300);
  x.stoere(/token geraet/, { status: 500, body: "<html>" }, 1);
  eq("Störung bei der Abfrage: weiter warten", await ruf("/login/poll", {}), { fertig: false });
  x = welt(); x.stoere(/device_authorize/, { status: 503 }, 1);
  await wirft("tado-Anmeldung gestört → 502", () => ruf("/login/start", {}), e => e.code === 502 && e.message === "tado-Anmeldung nicht erreichbar");
  x.stoere(/device_authorize/, { netz: true }, 1);
  await wirft("tado-Anmeldung ohne Netz → 502, ohne Einzelheiten", () => ruf("/login/start", {}), e => e.code === 502 && e.message === "tado gerade nicht erreichbar");

  // neues Konto: nichts vom alten bleibt (Zuhause, Räume, Stand) – nur der Absenk-Plan (er enthält nur Zeiten)
  x = await verbunden();
  const von = uhr + 3 * STD, bis = uhr + 6 * STD;
  await ruf("/plan", { v: 1, fenster: [{ von, bis }] });
  eq("altes Konto", (await ruf("/status")).raeume.map(r => r.name), ["Wohnzimmer", "Bad", "Gästezimmer", "Küche"]);
  x.t.heim = 4712; x.t.zonen = [{ id: 7, name: "Arbeitszimmer", type: "HEATING" }]; x.t.raum = { 7: { plan: 20, ist: 19.5, feuchte: 40, leistung: 10 } };
  await ruf("/login/start", {}); x.t.login = "ok"; await ruf("/login/poll", {});
  const s = await ruf("/status");
  eq("neues Konto: sofort dessen Räume, der Plan bleibt", [s.raeume.map(r => r.id + " " + r.name), s.naechste], [["7 Arbeitszimmer"], { von, bis, art: "aussen" }]);
});

// ---------- Schlüssel erneuern, Fehler von tado
await teil("Schlüssel", async () => {
  const t0 = uhr = T("2026-12-07T08:00:00Z");
  let x = await verbunden(), n = x.seit();
  await ruf("/status");
  eq("Aufrufe bei tado tragen den Zugangsschlüssel", hinaus.at(-1).kopf.Authorization, "Bearer " + [...x.t.gueltig][0]);
  uhr = t0 + 530e3; await ruf("/status");
  eq("Schlüssel gilt 10 min abzüglich 1 min: noch keine Erneuerung", n("login"), []);
  uhr = t0 + 11 * MIN; await ruf("/status");
  eq("abgelaufen: genau eine Erneuerung, auch bei zwei gleichzeitigen Aufrufen", [n("login"), n().slice(-2).sort()], [["POST /oauth2/token erneuern"], ["GET /homes/4711/state", "GET /homes/4711/zoneStates"]]);
  const u = new URL(hinaus.findLast(h => h.url.includes("refresh_token")).url);
  eq("… Erneuerung mit dem Erneuerungs-Schlüssel", [u.origin + u.pathname, u.searchParams.get("grant_type"), u.searchParams.get("refresh_token")], ["https://login.tado.com/oauth2/token", "refresh_token", `erneuerung-${x.nr}-1`]);
  for (let i = 0; i < 6; i++) { uhr += 10 * MIN; await ruf("/status"); }
  eq("jede Erneuerung ersetzt den Schlüssel (6 weitere in 1 h, tado nimmt nur den jeweils neuesten)", n("login").length, 7);
  x.neu(); uhr += 10 * MIN; await ruf("/status");
  eq("Schlüssel liegen im Speicher (Dienst entladen): weiter verbunden", n("login").length, 8);
  // Störungen beim Erneuern: Zugang bleibt
  uhr += 10 * MIN; x.stoere(/erneuern/, { status: 503 }, 1);
  await wirft("Erneuerung gestört (503) → 502", () => ruf("/status"), e => e.code === 502 && e.message === "tado-Anmeldung gestört (503)");
  x.stoere(/erneuern/, { netz: true }, 1);
  await wirft("Erneuerung ohne Netz → 502", () => ruf("/status"), e => e.code === 502 && e.message === "tado nicht erreichbar");
  eq("… danach wieder in Ordnung (Zugang nicht verworfen)", (await ruf("/status")).raeume.length, 4);
  // Freigabe entzogen
  uhr += 10 * MIN; x.t.refresh = null;
  const r = await anfrage("/status");
  eq("Freigabe entzogen → 409 mit Grund", [r.status, r.d], [409, { error: "tado-Zugang abgelaufen, bitte neu verbinden", grund: { at: uhr, why: "Token is not active" } }]);
  n = x.seit(); uhr += MIN;
  const r2 = await anfrage("/set", { k: { zone: 1, temp: 21 } });
  eq("danach: nicht verbunden (Grund bleibt), ohne Anfrage an tado", [r2.status, r2.d.error, r2.d.grund?.why, n("alle")], [409, "tado nicht verbunden", "Token is not active", []]);
  await ruf("/login/start", {}); x.t.login = "ok"; await ruf("/login/poll", {});
  eq("neu verbunden: Stand wieder da, Grund vergessen", [(await ruf("/status")).raeume.length, x.sp.m.has("lostReason")], [4, false]);

  // tado lehnt den alten Erneuerungs-Schlüssel ab, im Speicher liegt inzwischen ein neuerer (andere Anfrage): mit dem neuen erneut
  x = await verbunden(); await ruf("/status"); uhr += 10 * MIN; n = x.seit(); geheim.add("erneuerung-fremd");
  x.beiErneuern = () => { x.beiErneuern = null; x.t.refresh = "erneuerung-fremd"; x.sp.m.set("refresh", "erneuerung-fremd"); };
  eq("Erneuerung überholt: zweiter Versuch mit dem neueren Schlüssel, Zugang bleibt", [(await ruf("/status")).raeume.length, n("login").length, x.sp.m.has("lostReason")], [4, 2, false]);

  // tado lehnt den gemerkten Zugangsschlüssel vorzeitig ab (401)
  x = await verbunden(); await ruf("/status"); uhr += MIN; x.t.gueltig.clear(); n = x.seit();
  eq("401 von tado: einmal erneuert und wiederholt", [(await ruf("/status")).raeume.length, n("login"), n()], [4, ["POST /oauth2/token erneuern"], ["GET /homes/4711/zoneStates", "GET /homes/4711/zoneStates"]]);
  uhr += MIN; x.stoere(/^GET \/homes/, { status: 401 }); n = x.seit();
  await wirft("401 auch mit neuem Schlüssel → 502 statt Schleife", () => ruf("/status"), e => e.code === 502 && /^tado-Fehler 401/.test(e.message));
  eq("… eine Erneuerung, zwei Versuche", [n("login").length, n().length], [1, 2]);
  x.heil();
  // Fehler von tado beim Abruf: was die Seite bekommt
  for (const [name, wie, text] of [["Störung (500)", { status: 500 }, "tado-Fehler 500"], ["Störung mit Begründung", { status: 503, body: { errors: [{ code: "wartung", title: "gleich wieder da" }, { title: "ohne Code" }] } }, "tado-Fehler 503 – wartung: gleich wieder da; ohne Code"],
    ["kein Netz", { netz: true }, "tado gerade nicht erreichbar"], ["unlesbare Antwort", { text: "<html>kaputt</html>" }, "tado gerade nicht erreichbar"]]) {
    uhr += MIN; x.stoere(/zoneStates/, wie, 1);
    await wirft("Abruf: " + name + " → 502", () => ruf("/status"), e => e.code === 502 && e.message === text);
  }
  eq("… danach wieder ein Stand", (await ruf("/status")).raeume.length, 4);
  x = await verbunden(); x.t.heim = 0;
  await wirft("Konto ohne Zuhause → 502 ohne Laufzeit-Meldung", () => ruf("/status"), e => e.code === 502 && e.message === "tado gerade nicht erreichbar");
});

// ---------- Stand der Räume, Zwischenspeicher, Abfragegrenze
await teil("Stand", async () => {
  const t0 = uhr = T("2026-12-07T08:00:00Z");
  let x = await verbunden(), n = x.seit();
  x.t.raum[2].ov = hand(24); x.t.raum[4].ohne = true;
  let s = await ruf("/status");
  eq("erster Abruf: Zuhause, Räume, Zustände, Anwesenheit", n().sort(), ["GET /homes/4711/state", "GET /homes/4711/zoneStates", "GET /homes/4711/zones", "GET /me"]);
  eq("Stand: Felder", [Object.keys(s), s.stand, s.zuhause, s.absenkung, s.naechste], [["stand", "zuhause", "raeume", "absenkung", "naechste", "automatik"], iso(uhr), true, null, null]);
  eq("nur Heizungsräume (kein Warmwasser)", s.raeume.map(r => r.id + " " + r.name), ["1 Wohnzimmer", "2 Bad", "3 Gästezimmer", "4 Küche"]);
  eq("Raum nach Zeitplan", raum(s, 1), { id: 1, name: "Wohnzimmer", ist: 20.4, feuchte: 48.2, an: true, soll: 21, leistung: 35, fenster: false, manuell: false, fensterOffen: false, fensterSeit: null, feuchtSeit: null, pause: null, ab: false });
  eq("Raum von Hand eingestellt", [raum(s, 2).soll, raum(s, 2).manuell, raum(s, 2).an], [24, true, true]);
  eq("Raum aus", [raum(s, 3).an, raum(s, 3).soll, raum(s, 3).manuell], [false, null, false]);
  eq("Raum ohne Messwerte", [raum(s, 4).ist, raum(s, 4).feuchte, raum(s, 4).leistung, raum(s, 4).soll], [null, null, null, 18]);
  eq("Antwort ohne Kontodaten von tado (Name, Adresse, Seriennummern, Zuhause)", /alex|example\.com|serial|RU0000|4711|dateCreated/i.test(JSON.stringify(s)), false);
  n = x.seit(); uhr = t0 + 49e3; await ruf("/status"); await ruf("/status", undefined, { ip: "192.0.2.11" });
  eq("binnen 50 s: aus dem Zwischenspeicher", n("alle"), []);
  uhr = t0 + 51e3; x.t.raum[1].ist = 20.9; s = await ruf("/status");
  eq("nach 50 s: nur die Zustände neu", [n(), raum(s, 1).ist, s.stand], [["GET /homes/4711/zoneStates"], 20.9, iso(uhr)]);
  n = x.seit(); x.t.anwesend = "AWAY"; uhr = t0 + 9 * MIN; s = await ruf("/status");
  eq("Anwesenheit 10 min gemerkt", [n(), s.zuhause], [["GET /homes/4711/zoneStates"], true]);
  n = x.seit(); uhr = t0 + 10 * MIN + 1000; s = await ruf("/status");
  eq("… danach neu: niemand zu Hause", [n().sort(), s.zuhause], [["GET /homes/4711/state", "GET /homes/4711/zoneStates"], false]);
  x.neu(); n = x.seit(); uhr += 1000; s = await ruf("/status");
  eq("Dienst entladen: Zuhause, Räume, Anwesenheit aus dem Speicher", [n(), s.zuhause, s.raeume.length], [["GET /homes/4711/zoneStates"], false, 4]);
  x.t.anwesend = null; s = await stand(11 * MIN);
  eq("Anwesenheit unbekannt", s.zuhause, null);
  // zwei Abrufe zur selben Zeit teilen sich eine Runde
  uhr += MIN; n = x.seit();
  const tor = x.halte(/zoneStates/), zwei = [ruf("/status"), ruf("/status", undefined, { ip: "192.0.2.11" })];
  await tor.da; await warte(40); tor.los();
  const [a, b] = await Promise.all(zwei);
  eq("zwei Abrufe zur selben Zeit: eine Runde bei tado", [n().length, a.stand === b.stand], [1, true]);
  // Räume-Liste einmal je Tag (UTC)
  uhr = T("2026-12-07T23:59:00Z"); n = x.seit(); await ruf("/status");
  eq("Räume-Liste am selben Tag nicht neu", n().includes("GET /homes/4711/zones"), false);
  uhr = T("2026-12-08T00:00:30Z"); x.t.zonen[1].name = "Wohnen"; s = await ruf("/status");
  eq("neuer Tag: Räume-Liste neu", [n().includes("GET /homes/4711/zones"), raum(s, 1).name, n().includes("GET /me")], [true, "Wohnen", false]);

  // Abfragegrenze (429): letzter Stand, 30 min keine Anfrage
  x = await verbunden(); s = await ruf("/status"); const erster = s.stand;
  uhr += MIN; x.stoere(/zoneStates/, { status: 429 }, 1); const tG = uhr;
  let g = await ruf("/status");
  eq("Abfragegrenze: letzter Stand mit Kennzeichen", [g.gedrosselt, g.stand, g.raeume.length], [true, erster, 4]);
  n = x.seit(); uhr += 5 * MIN; g = await ruf("/status");
  eq("… danach keine Anfrage an tado", [g.gedrosselt, n("alle")], [true, []]);
  x.neu(); uhr = tG + 30 * MIN - 1000; g = await ruf("/status");
  eq("… 30 min lang, auch nach dem Entladen", [g.gedrosselt, n("alle")], [true, []]);
  uhr = tG + 30 * MIN + 1000; g = await ruf("/status");
  eq("nach 30 min wieder frisch", ["gedrosselt" in g, g.stand, n().includes("GET /homes/4711/zoneStates")], [false, iso(uhr), true]);
  uhr += MIN; x.stoere(/zoneStates/, { status: 429 }, 1); await ruf("/status"); uhr += MIN;
  g = await ruf("/set", { zone: 1, temp: 20 });
  eq("eigener Eingriff trotz Grenze: geht an tado, frischer Stand", ["gedrosselt" in g, raum(g, 1).soll, x.befehle.splice(0)], [false, 20, ["1 20 BLOCK"]]);
  x = await verbunden(); x.stoere(/zoneStates/, { status: 429 }, 1);
  await wirft("Abfragegrenze ohne früheren Stand → 429", () => ruf("/status"), e => e.code === 429 && e.message === "tado-Abfragegrenze erreicht");
  n = x.seit(); uhr += 5 * MIN;
  await wirft("… und 30 min keine Anfrage", () => ruf("/status"), 429);
  eq("… wirklich keine", n("alle"), []);
});

// ---------- Merker je Raum: Luftfeuchte (ab 65 %, weg unter 63 %, gerundet) und offenes Fenster
await teil("Merker", async () => {
  uhr = T("2026-12-07T08:00:00Z");
  let x = await verbunden();
  const bad = async (f, ms) => { x.t.raum[2].feuchte = f; return raum(await stand(ms), 2).feuchtSeit; };
  eq("64,4 %: kein Merker", await bad(64.4), null);
  eq("64,5 % (gerundet 65): Beginn", await bad(64.5), uhr);
  const t1 = uhr;
  eq("63,2 %: bleibt", await bad(63.2), t1);
  eq("62,5 % (gerundet 63): bleibt", await bad(62.5), t1);
  eq("62,4 %: Ende", await bad(62.4), null);
  eq("64 % danach: kein neuer Beginn", await bad(64), null);
  eq("70 %: neuer Beginn", await bad(70), uhr);
  const t2 = uhr;
  eq("nach 25 min ohne Abruf: Beginn bleibt", await bad(66, 25 * MIN), t2);
  eq("nach 45 min ohne Abruf: nicht belegt, Beginn neu", await bad(66, 45 * MIN), uhr);
  eq("nach 45 min ohne Abruf und unter 65 %: weg", await bad(64, 45 * MIN), null);
  x.t.raum[2].ohne = true;
  eq("ohne Messwert: kein Merker", [await bad(70), await bad(70)], [null, null]);

  // Fenster (hier tados eigener Fenstermodus – dann greift der Dienst nicht ein): Beginn laut tado, gilt weiter, solange der Raum auskühlt
  x = await verbunden(); await ruf("/status");
  const wz = async (ms, ist) => { if (ist != null) x.t.raum[1].ist = ist; const r = raum(await stand(ms), 1); return [r.fenster, r.fensterOffen, r.fensterSeit]; };
  const tF = uhr; x.t.raum[1].modus = tF;
  eq("tado meldet ein offenes Fenster: Beginn laut tado", await wz(2 * MIN), [true, true, tF]);
  eq("… Raum kühlt aus", await wz(10 * MIN, 18.0), [true, true, tF]);
  x.t.raum[1].modus = null;
  eq("tados Meldung endet, Raum kühlt weiter aus: gilt weiter als offen", await wz(5 * MIN, 17.8), [false, true, tF]);
  eq("… bleibt kühl: weiter offen", await wz(5 * MIN, 17.9), [false, true, tF]);
  eq("Raum wird wieder wärmer: geschlossen", await wz(5 * MIN, 18.6), [false, false, null]);
  x.t.raum[1].modus = uhr;
  eq("erneute Meldung binnen 30 min: dieselbe Öffnung (Beginn bleibt)", await wz(5 * MIN), [true, true, tF]);
  x.t.raum[1].modus = null; await wz(5 * MIN, 19.5);
  for (let i = 0; i < 7; i++) await wz(5 * MIN);
  const tN = uhr + 3 * MIN; x.t.raum[1].modus = tN;
  eq("Meldung über 30 min nach dem Ende: neue Öffnung", await wz(5 * MIN), [true, true, tN]);
  eq("Dienst schaltet nicht, solange tados eigener Fenstermodus läuft", x.befehle, []);
  // Zeitangabe von tado in der Zukunft oder unlesbar: Zeitpunkt des Abrufs
  x = await verbunden(); await ruf("/status"); x.t.raum[1].modus = uhr + STD;
  eq("Beginn laut tado in der Zukunft: Zeitpunkt des Abrufs", await wz(MIN), [true, true, uhr]);
  // höchstens 3 h nach tados letzter Meldung
  x = await verbunden(); await ruf("/status"); x.t.raum[1].modus = uhr;
  await wz(MIN, 19); const tL = uhr; x.t.raum[1].modus = null;
  let offen = [];
  for (let i = 1; i <= 38; i++) { const r = await wz(5 * MIN, 19 - i * 0.05); if (i === 35 || i === 38) offen.push(r[1]); }
  eq("Raum kühlt ohne Ende aus: nach 2 h 55 noch offen, nach 3 h 10 nicht mehr", [offen, uhr - tL], [[true, false], 190 * MIN]);
});

// ---------- Eingriffe der Seite: Temperatur, Aus, Zeitplan
await teil("Eingriffe", async () => {
  uhr = T("2026-12-07T08:00:00Z");
  let x = await verbunden(); await ruf("/status");
  let n = x.seit(), s = await ruf("/set", { zone: 1, temp: 21.3 });
  eq("Temperatur setzen: bis zum nächsten Zeitblock, auf halbe Grad gerundet", x.befehle.splice(0), ["1 21.5 BLOCK"]);
  eq("… Antwort ist der frische Stand (trotz Zwischenspeicher, samt Anwesenheit)", [raum(s, 1).soll, raum(s, 1).manuell, raum(s, 1).an, s.stand, n().sort()], [21.5, true, true, iso(uhr), ["GET /homes/4711/state", "GET /homes/4711/zoneStates", "PUT /homes/4711/zones/1/overlay"]]);
  eq("… Auftrag an tado", JSON.parse(hinaus.findLast(h => h.koerper).koerper), { setting: { type: "HEATING", power: "ON", temperature: { celsius: 21.5 } }, termination: { typeSkillBasedApp: "NEXT_TIME_BLOCK" } });
  for (const [temp, soll] of [[21.2, 21], [5, 5], [25, 25], [5.2, 5], [24.8, 25], [18.75, 19]]) { await ruf("/set", { zone: 2, temp }); eq("Temperatur " + temp + " → " + soll, x.befehle.splice(0), ["2 " + soll + " BLOCK"]); }
  eq("Raumnummer auch als Ziffernfolge", [raum(await ruf("/set", { zone: "3", temp: 19 }), 3).soll, x.befehle.splice(0)], [19, ["3 19 BLOCK"]]);
  s = await ruf("/off", { zone: 2 });
  eq("Aus: dauerhaft", [x.befehle.splice(0), raum(s, 2).an, raum(s, 2).soll, raum(s, 2).manuell], [["2 aus MANUAL"], false, null, true]);
  s = await ruf("/auto", { zone: 2 });
  eq("Zeitplan: Einstellung von Hand gelöscht", [x.befehle.splice(0), raum(s, 2).an, raum(s, 2).soll, raum(s, 2).manuell], [["2 frei"], true, 23, false]);
  // ungültige Eingaben: 400, nichts geht an tado
  n = x.seit();
  for (const temp of [4.5, 4, 0, -3, 25.5, 26, 100, 1e9, "warm", "", null, undefined, true, false, {}, []])
    await wirft("Temperatur abgelehnt: " + JSON.stringify(temp), () => ruf("/set", { zone: 1, temp }), e => e.code === 400 && e.message === "Temperatur 5–25 °C");
  for (const zone of [undefined, null, -1, 1.5, 1e21, "1a", "", " 1", "1.0", "-1", "0x1", "1234567890", true, [1], { id: 1 }, "../2", "1/../../me"])
    for (const [pfad, k] of [["/set", { zone, temp: 21 }], ["/off", { zone }], ["/auto", { zone }]])
      await wirft(`Raum abgelehnt: ${pfad} ${JSON.stringify(zone)}`, () => ruf(pfad, k), e => e.code === 400 && e.message === "Raum fehlt");
  eq("… nichts davon geht an tado", [n("alle"), x.befehle], [[], []]);
  await wirft("Raum, den tado nicht kennt: kein Erfolg (Fehler von tado)", () => ruf("/set", { zone: 99, temp: 21 }), e => e.code === 502 && e.message === "tado-Fehler 404 – notFound: zone not found");
  await wirft("Warmwasser lässt sich nicht als Heizung stellen", () => ruf("/off", { zone: 0 }), e => e.code === 502 && /^tado-Fehler 422/.test(e.message));
  eq("… nichts geschaltet", x.befehle, []);
  // Fehler von tado beim Schreiben
  for (const [name, wie, code, text, versuche] of [["Störung", { status: 500 }, 502, "tado-Fehler 500", 1], ["Abfragegrenze", { status: 429 }, 429, "tado-Abfragegrenze erreicht", 1], ["kein Netz", { netz: true }, 502, "tado gerade nicht erreichbar", 1],
    ["abgelehnt mit Begründung", { status: 403, body: { errors: [{ code: "accessDenied", title: "kein Zugriff" }] } }, 502, "tado-Fehler 403 – accessDenied: kein Zugriff", 1]]) {
    x.stoere(/^PUT /, wie, 1); n = x.seit();
    await wirft("Schreiben: " + name, () => ruf("/set", { zone: 1, temp: 20 }), e => e.code === code && e.message === text);
    eq("… ohne weitere Schreibweisen zu probieren", puts(n), versuche);
  }
  x.stoere(/^DELETE /, { status: 500 }, 1);
  await wirft("Zeitplan: Störung → 502", () => ruf("/auto", { zone: 1 }), 502);

  // tado nimmt je nach Konto nur bestimmte Schreibweisen: durchprobieren, die erfolgreiche merken – getrennt je gewünschtem Ende
  x = await verbunden(); x.t.neu = false; await ruf("/status");
  n = x.seit(); await ruf("/set", { zone: 1, temp: 20 });
  eq("neue Schreibweise abgelehnt: die alte gelingt", [puts(n), x.befehle.splice(0)], [2, ["1 20 BLOCK"]]);
  n = x.seit(); await ruf("/set", { zone: 1, temp: 20.5 });
  eq("… beim nächsten Mal gleich die richtige", [puts(n), x.befehle.splice(0)], [1, ["1 20.5 BLOCK"]]);
  n = x.seit(); await ruf("/off", { zone: 1 }); await ruf("/off", { zone: 2 });
  eq("„Aus“ merkt sich seine eigene Schreibweise", [puts(n), x.befehle.splice(0)], [3, ["1 aus MANUAL", "2 aus MANUAL"]]);
  n = x.seit(); await ruf("/set", { zone: 1, temp: 21 });
  eq("… eine Temperatur danach gilt weiter nur bis zum Zeitblock", [puts(n), x.befehle.splice(0)], [1, ["1 21 BLOCK"]]);
  x.neu(); n = x.seit(); await ruf("/set", { zone: 1, temp: 21.5 });
  eq("… auch nach dem Entladen des Dienstes", puts(n), 1);
  x = await verbunden(); x.t.blockOk = false; await ruf("/status");
  n = x.seit(); await ruf("/set", { zone: 1, temp: 20 });
  eq("„bis zum Zeitblock“ gibt es nicht: dauerhaft als Notlösung", [puts(n), x.befehle.splice(0)], [3, ["1 20 MANUAL"]]);
  n = x.seit(); await ruf("/set", { zone: 1, temp: 20.5 });
  eq("… die Notlösung wird nicht gemerkt", puts(n), 3);
  x.t.neu = x.t.alt = false; n = x.seit();
  await wirft("tado nimmt keine Schreibweise: Fehler nach allen vier", () => ruf("/set", { zone: 1, temp: 22 }), e => e.code === 502 && e.message === "tado-Fehler 422 – invalid: termination");
  eq("… vier Versuche", puts(n), 4);
});

// ---------- Fenster-Pause: frisch geöffnetes Fenster → Raum 20 min aus, danach die vorige Einstellung
const pauseWelt = async vor => { uhr = T("2026-12-07T09:00:00Z"); const x = await verbunden(); if (vor) vor(x); await ruf("/status"); return x; };
await teil("Fenster-Pause", async () => {
  // Raum nach Zeitplan: tado-Timer, endet bei tado von selbst
  let x = await pauseWelt(); x.t.raum[1].erkannt = true;
  let n = x.seit(), s = await stand(), t0 = uhr, r = raum(s, 1);
  eq("Fenster frisch offen, Raum nach Zeitplan: aus als tado-Timer über 20 min", x.befehle.splice(0), ["1 aus TIMER 1200"]);
  eq("… die Antwort zeigt schon den neuen Stand und die Pause", [r.an, r.soll, r.fensterOffen, r.fensterSeit, r.pause], [false, null, true, t0, { bis: t0 + 20 * MIN, danach: null, plan: true, soll: 21 }]);
  eq("… Wecker auf das Ende, andere Räume unberührt", [x.sp.wecker, raum(s, 2).pause, raum(s, 2).an], [t0 + 20 * MIN, null, true]);
  await stand(); await stand(5 * MIN);
  eq("weitere Abrufe: kein zweites Ausschalten", x.befehle, []);
  await x.bis(t0 + 20 * MIN);
  eq("nach 20 min: tados Timer ist abgelaufen, nichts zu schreiben, kein Wecker mehr", [x.befehle, x.sp.wecker], [[], null]);
  r = raum(await ruf("/status"), 1);
  eq("… Raum heizt wieder nach Zeitplan", [r.an, r.soll, r.manuell, r.pause], [true, 21, false, null]);
  await stand(); await stand(5 * MIN);
  eq("Fenster bleibt gemeldet: keine neue Pause (nur auf eine frische Erkennung)", x.befehle, []);

  // tado nimmt keinen Timer bzw. nur die alte Schreibweise
  x = await pauseWelt(x => { x.t.timerOk = false; }); x.t.raum[1].erkannt = true;
  n = x.seit(); await stand(); t0 = uhr;
  eq("tado nimmt keinen Timer: dauerhaft aus (nach zwei abgelehnten Versuchen)", [x.befehle.splice(0), puts(n)], [["1 aus MANUAL"], 3]);
  await x.bis(t0 + 20 * MIN);
  eq("… dann stellt der Wecker auf den Zeitplan zurück", x.befehle.splice(0), ["1 frei"]);
  x = await pauseWelt(x => { x.t.neu = false; }); x.t.raum[1].erkannt = true;
  n = x.seit(); await stand();
  eq("nur die alte Schreibweise: Timer im zweiten Versuch", [x.befehle.splice(0), puts(n)], [["1 aus TIMER 1200"], 2]);

  // Temperatur war von Hand gesetzt: dauerhaft aus, der Wecker stellt genau sie wieder her
  for (const [name, vorher, danach] of [["dauerhaft", () => hand(24), "2 24 MANUAL"], ["als Timer (noch 2 h)", () => mitTimer(24, uhr + MIN + 2 * STD), "2 24 TIMER 6000"],
    ["bis zum nächsten Zeitblock", () => bisBlock(24, uhr + 3 * STD), "2 24 BLOCK"], ["als Timer, der in der Pause abläuft", () => mitTimer(24, uhr + 11 * MIN), "2 frei"],
    ["bis zu einem Zeitblock, der in der Pause endet", () => bisBlock(24, uhr + 21 * MIN - 30e3), "2 frei"]]) {
    x = await pauseWelt(); x.t.raum[2].ov = vorher(); x.t.raum[2].erkannt = true;
    s = await stand(); t0 = uhr;
    eq(`von Hand gesetzt (${name}): dauerhaft aus, Pause nennt die Temperatur danach`, [x.befehle.splice(0), raum(s, 2).pause], [["2 aus MANUAL"], { bis: t0 + 20 * MIN, danach: 24, plan: false, soll: 24 }]);
    await x.bis(t0 + 20 * MIN);
    eq("… danach: " + danach, [x.befehle.splice(0), x.sp.wecker], [[danach], null]);
  }

  // kein Eingriff: Raum aus, tados eigener Fenstermodus
  x = await pauseWelt(); x.t.raum[3].erkannt = true; x.t.raum[1].erkannt = true; x.t.raum[1].modus = uhr;
  s = await stand();
  eq("Raum aus oder tados Fenstermodus läuft: kein Eingriff", [x.befehle, raum(s, 3).fensterOffen, raum(s, 3).pause, raum(s, 1).pause, x.sp.wecker], [[], true, null, null, null]);

  // eigener Eingriff in der Pause gilt: nichts wird zurückgestellt
  for (const [pfad, k, befehl] of [["/set", { zone: 1, temp: 22 }, "1 22 BLOCK"], ["/off", { zone: 1 }, "1 aus MANUAL"], ["/auto", { zone: 1 }, "1 frei"]]) {
    x = await pauseWelt(); x.t.raum[1].erkannt = true; await stand(); t0 = uhr; x.befehle.splice(0);
    uhr += 5 * MIN; s = await ruf(pfad, k);
    eq(`Eingriff an der Wand in der Pause (${pfad}): Pause beendet, kein Wecker`, [x.befehle.splice(0), raum(s, 1).pause, x.sp.wecker], [[befehl], null, null]);
    await x.bis(t0 + 25 * MIN); await stand();
    eq("… und später stellt nichts mehr zurück", x.befehle, []);
  }
  // in der tado-App geändert: beim Ende bleibt alles, die Kachel zeigt keine Pause an einem heizenden Raum
  x = await pauseWelt(); x.t.raum[1].erkannt = true; await stand(); t0 = uhr; x.befehle.splice(0);
  x.t.raum[1].ov = hand(19); s = await stand(5 * MIN);
  eq("in der tado-App geändert: keine Pause mehr gemeldet", [raum(s, 1).pause, raum(s, 1).soll], [null, 19]);
  await x.bis(t0 + 20 * MIN);
  eq("… beim Ende bleibt die Einstellung stehen", [x.befehle, raum(await ruf("/status"), 1).soll, x.sp.wecker], [[], 19, null]);

  // Ausschalten scheitert: der Abruf antwortet trotzdem; der nächste holt es nach
  // (Störung oder kein Netz: „Aus“ kann angekommen sein → vorgemerkt, Wecker steht; eindeutig abgelehnt: keine Vormerkung)
  for (const [name, wie, vorgemerkt] of [["Störung 500", { status: 500 }, true], ["Abfragegrenze", { status: 429 }, false], ["abgelehnt 403", { status: 403 }, false], ["kein Netz", { netz: true }, true]]) {
    x = await pauseWelt(); x.t.raum[1].erkannt = true; x.stoere(/^PUT /, wie, 1); protokoll.length = 0;
    s = await stand(); t0 = uhr;
    eq(`Ausschalten scheitert (${name}): Stand kommt trotzdem, ohne Pause`, [raum(s, 1).an, raum(s, 1).pause, x.befehle, gemeldet("Fenster-Pause nicht gesetzt"), x.sp.wecker], [true, null, [], true, vorgemerkt ? t0 + 20 * MIN : null]);
    s = await stand();
    eq("… der nächste Abruf holt es nach", [x.befehle.splice(0), raum(s, 1).pause?.bis, raum(s, 1).fensterSeit], [["1 aus TIMER 1200"], uhr + 20 * MIN, t0]);
  }
  // … aber nur, solange die Erkennung frisch ist (15 min)
  x = await pauseWelt(); x.t.raum[1].erkannt = true; x.stoere(/^PUT /, { status: 500 });
  n = x.seit(); for (let i = 0; i <= 15; i++) await stand();
  const frueh = puts(n); for (let i = 0; i < 10; i++) await stand();
  eq("Ausschalten scheitert dauerhaft: Versuche nur 15 min lang, danach Ruhe", [frueh, puts(n) - frueh, x.befehle, x.sp.wecker], [16, 0, [], null]);

  // „Aus“ kommt an, die Antwort geht verloren: vorgemerkt – der Wecker stellt trotzdem zurück (mit und ohne Abruf dazwischen)
  for (const abruf of [false, true]) {
    x = await pauseWelt(); x.t.raum[2].ov = hand(24); x.t.raum[2].erkannt = true; x.stoere(/^PUT /, { danach: true }, 1);
    s = await stand(); t0 = uhr;
    eq("Antwort auf „Aus“ geht verloren: vorgemerkt, Wecker gestellt", [x.befehle.splice(0), x.sp.wecker], [["2 aus MANUAL"], t0 + 20 * MIN]);
    if (abruf) eq("… der nächste Abruf sieht den Raum aus und meldet die Pause", raum(await stand(), 2).pause, { bis: t0 + 20 * MIN, danach: 24, plan: false, soll: 24 });
    await x.bis(t0 + 20 * MIN);
    eq("… der Wecker stellt die Einstellung wieder her" + (abruf ? " (nach Abruf)" : ""), [x.befehle.splice(0), x.sp.wecker], [["2 24 MANUAL"], null]);
  }

  // Wecker verpasst: der nächste Abruf stellt zurück
  x = await pauseWelt(); x.t.raum[2].ov = hand(24); x.t.raum[2].erkannt = true; await stand(); x.befehle.splice(0);
  s = await stand(21 * MIN);
  eq("Wecker verpasst: der Abruf stellt zurück und zeigt den neuen Stand", [x.befehle.splice(0), raum(s, 2).soll, raum(s, 2).pause], [["2 24 MANUAL"], 24, null]);

  // Zurückstellen scheitert: alle 5 min erneut (Abfragegrenze: 30 min), nach 12 Versuchen alle 30 min, nach 2 Tagen aufgegeben
  const offen = async () => { const y = await pauseWelt(); y.t.raum[2].ov = hand(24); y.t.raum[2].erkannt = true; await stand(); y.befehle.splice(0); return y; };
  x = await offen(); t0 = uhr; x.stoere(/zones\/2\/state/, { status: 500 }, 2);
  await x.bis(t0 + 20 * MIN);
  eq("Zurückstellen gestört: neuer Versuch in 5 min", [x.befehle, x.sp.wecker], [[], t0 + 25 * MIN]);
  await x.bis(t0 + 25 * MIN);
  eq("… und noch einmal", [x.befehle, x.sp.wecker], [[], t0 + 30 * MIN]);
  await x.bis(t0 + 30 * MIN);
  eq("… der dritte Versuch gelingt", [x.befehle.splice(0), x.sp.wecker], [["2 24 MANUAL"], null]);
  x = await offen(); t0 = uhr; x.stoere(/zones\/2\/state/, { status: 429 }, 1);
  await x.bis(t0 + 20 * MIN);
  eq("Zurückstellen an der Abfragegrenze: neuer Versuch erst in 30 min", x.sp.wecker, t0 + 50 * MIN);
  x = await offen(); t0 = uhr; x.stoere(/zones\/2\/state/, { status: 500 }); n = x.seit(); protokoll.length = 0;
  await x.bis(t0 + 49 * STD);
  eq("tado 2 Tage gestört: 13 Versuche im 5-Minuten-Takt, dann alle 30 min, dann aufgegeben", [n().length, x.sp.wecker, gemeldet("Zurückstellen nach 2 Tagen aufgegeben"), x.befehle], [107, null, true, []]);
  // tado nicht mehr verbunden: die Pause bleibt vorgemerkt (der Raum stünde sonst dauerhaft auf „Aus“)
  const neuVerbinden = async () => { await ruf("/login/start", {}); x.t.login = "ok"; if (!(await ruf("/login/poll", {})).fertig) throw new Error("Neuverbinden gescheitert"); };
  x = await offen(); t0 = uhr; x.t.refresh = null;
  await x.bis(t0 + 20 * MIN);
  eq("tado nicht mehr verbunden: Pause bleibt vorgemerkt, neuer Versuch in 30 min", [x.sp.wecker, x.befehle, await st({})], [t0 + 50 * MIN, [], 409]);
  await neuVerbinden();
  await x.bis(t0 + 50 * MIN);
  eq("… nach dem Neuverbinden (dasselbe Zuhause) stellt der nächste Versuch zurück", [x.befehle.splice(0), x.sp.wecker], [["2 24 MANUAL"], null]);
  x = await offen(); t0 = uhr; x.t.refresh = null;
  await x.bis(t0 + 20 * MIN);
  x.t.heim = 4712; await neuVerbinden(); n = x.seit();
  await x.bis(t0 + 50 * MIN);
  eq("… mit einem anderen Zuhause neu verbunden: alte Pause verworfen, kein Befehl", [x.befehle, n().filter(a => /zones\/2/.test(a)), x.sp.wecker], [[], [], null]);
  x = await offen(); t0 = uhr; x.t.refresh = null;
  await x.bis(t0 + 49 * STD);
  eq("… 2 Tage nicht verbunden: aufgegeben", [x.sp.wecker, x.befehle], [null, []]);

  // Abruf mit veraltetem Stand (hing bei tado), inzwischen an der Wand eingestellt: nicht ausschalten, neueren Stand nicht überschreiben
  x = await pauseWelt(); uhr += MIN; x.t.raum[1].erkannt = true;
  const tor = x.halte(/zoneStates/), alt = ruf("/status");
  await tor.da; x.t.raum[1].erkannt = false; uhr += 1000;
  await ruf("/set", { zone: 1, temp: 19 });
  tor.los(); s = await alt;
  eq("veralteter Abruf sah „Fenster offen, 21 °C nach Zeitplan“: schaltet den inzwischen eingestellten Raum nicht aus", [raum(s, 1).soll, x.befehle.splice(0)], [21, ["1 19 BLOCK"]]);
  eq("… und der neuere Stand bleibt im Zwischenspeicher", raum(await ruf("/status"), 1).soll, 19);
});

// ---------- Absenkung: in den Zeitfenstern der Seite heizende Räume auf 18 °C, danach die vorige Einstellung
// Fenster 00:30–06:30 UTC am gewählten Tag – an den Tagen der Zeitumstellung liegt sie (01:00 UTC) mitten im Fenster
const abWelt = async (tag = "2026-12-08", vor) => {
  uhr = T(tag + "T00:10:00Z");
  const x = await verbunden(); x.t.raum[2].ov = hand(24); if (vor) vor(x);
  await ruf("/status");
  const von = uhr + 20 * MIN, bis = von + 6 * STD;
  return { x, von, bis, plan: { v: 1, fenster: [{ von, bis }] } };
};
const abLaeuft = async (tag, vor) => { const a = await abWelt(tag, vor); await ruf("/plan", a.plan); await a.x.bis(a.von); a.x.befehle.splice(0); return a; };
await teil("Absenkung: Plan prüfen", async () => {
  const { x, von, bis, plan } = await abWelt(), t = uhr, f = (a, b) => ({ von: t + a, bis: t + b });
  let n = x.seit();
  eq("Plan angenommen", await ruf("/plan", plan), { ok: true, fenster: [{ von, bis }], aktiv: null });
  for (const [name, k, text] of [["kein Objekt", [], "Plan ungültig"], ["ohne Fenster", { v: 1 }, "Plan ungültig"], ["ohne Fassung", { fenster: [] }, "Plan ungültig"], ["falsche Fassung", { v: 2, fenster: [] }, "Plan ungültig"],
    ["Fassung als Text", { v: "1", fenster: [] }, "Plan ungültig"], ["Fenster keine Liste", { v: 1, fenster: {} }, "Plan ungültig"], ["Zusatzfeld (etwa ein Grund)", { v: 1, fenster: [], grund: "Dienst" }, "Plan ungültig"],
    ["15 Fenster", { v: 1, fenster: Array.from({ length: 15 }, (_, i) => f(i * 2 * STD, i * 2 * STD + 90 * MIN)) }, "zu viele Fenster"],
    ["Fenster leer", { v: 1, fenster: [null] }, "Fenster ungültig"], ["Fenster als Liste", { v: 1, fenster: [[t, t + 2 * STD]] }, "Fenster ungültig"], ["Fenster mit Zusatzfeld", { v: 1, fenster: [{ ...f(STD, 3 * STD), wer: "Alex" }] }, "Fenster ungültig"],
    ["Zeit als Text", { v: 1, fenster: [{ von: String(t), bis: t + 2 * STD }] }, "Fenster ungültig"], ["Zeit mit Bruchteil", { v: 1, fenster: [f(0.5, 2 * STD)] }, "Fenster ungültig"], ["ohne Ende", { v: 1, fenster: [{ von: t }] }, "Fenster ungültig"],
    ["kürzer als 90 min", { v: 1, fenster: [f(STD, STD + 90 * MIN - 1)] }, "Fenster 90 min bis 10 h"], ["länger als 10 h", { v: 1, fenster: [f(STD, 11 * STD + 1)] }, "Fenster 90 min bis 10 h"], ["Ende vor Beginn", { v: 1, fenster: [f(3 * STD, STD)] }, "Fenster 90 min bis 10 h"],
    ["schon vorbei", { v: 1, fenster: [f(-5 * STD, -2 * STD)] }, "Fenster außerhalb des Zeitraums"], ["Ende mehr als 8 Tage voraus", { v: 1, fenster: [f(8 * TAG - 2 * STD, 8 * TAG + 1)] }, "Fenster außerhalb des Zeitraums"],
    ["nicht sortiert", { v: 1, fenster: [f(5 * STD, 8 * STD), f(STD, 4 * STD)] }, "Fenster überlappen oder sind nicht sortiert"], ["überlappend", { v: 1, fenster: [f(STD, 4 * STD), f(3 * STD, 6 * STD)] }, "Fenster überlappen oder sind nicht sortiert"]])
    await wirft("Plan abgelehnt: " + name, () => ruf("/plan", k), e => e.code === 400 && e.message === text);
  const kontakt = n("alle"), s = await ruf("/status");
  eq("abgelehnte Pläne ändern nichts: der gültige Plan steht weiter, kein Kontakt zu tado", [s.naechste, s.absenkung, x.sp.wecker, kontakt], [{ von, bis, art: "aussen" }, null, von, []]);
  n = x.seit();
  for (const [name, fenster] of [["genau 90 min und genau 10 h, nahtlos", [f(STD, STD + 90 * MIN), f(STD + 90 * MIN, 11 * STD + 90 * MIN)]], ["Ende genau 8 Tage voraus", [f(8 * TAG - 2 * STD, 8 * TAG)]],
    ["14 Fenster", Array.from({ length: 14 }, (_, i) => f((i + 1) * 3 * STD, (i + 1) * 3 * STD + 2 * STD))], ["leere Liste", []]])
    eq("Plan angenommen: " + name, await ruf("/plan", { v: 1, fenster }), { ok: true, fenster, aktiv: null });
  eq("… immer noch kein Kontakt zu tado", [n("alle"), x.befehle], [[], []]);
});

await teil("Absenkung: Ablauf", async () => {
  // Beginn und Ende per Wecker – im Winter, im Sommer und über beide Zeitumstellungen hinweg (gerechnet wird in echter Zeit)
  for (const [zeit, tag] of [["Winter", "2026-12-08"], ["Umstellung auf Sommerzeit", "2027-03-28"], ["Sommer", "2027-07-06"], ["Umstellung auf Winterzeit", "2027-10-31"]]) {
    const { x, von, bis, plan } = await abWelt(tag);
    let n = x.seit();
    eq(zeit + ": Plan angenommen, Fenster in der Zukunft – kein Kontakt zu tado, Wecker auf den Beginn", [await ruf("/plan", plan), n("alle"), x.sp.wecker], [{ ok: true, fenster: plan.fenster, aktiv: null }, [], von]);
    let s = await ruf("/status");
    eq(zeit + ": Stand nennt das nächste Fenster", [s.absenkung, s.naechste, s.raeume.map(r => r.ab)], [null, { von, bis, art: "aussen" }, [false, false, false, false]]);
    await x.bis(von);
    eq(zeit + ": Beginn – heizende Räume über 18 °C auf 18 °C, als tado-Timer bis Fensterende + 15 min", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 22500", "2 18 TIMER 22500"], bis]);
    s = await ruf("/status");
    eq(zeit + ": Stand während der Absenkung (Raum aus und Raum mit 18 °C bleiben unberührt)", [s.absenkung, s.naechste, s.raeume.map(r => r.ab), s.raeume.map(r => r.soll)], [{ von, bis, art: "aussen" }, null, [true, true, false, false], [18, 18, null, 18]]);
    await x.bis(bis - MIN);
    eq(zeit + ": bis zum Ende geschieht nichts", [x.befehle, x.sp.wecker], [[], bis]);
    await x.bis(bis);
    eq(zeit + ": Ende – Zeitplan-Raum zurück auf den Zeitplan, von Hand gesetzte Temperatur wiederhergestellt", [x.befehle.splice(0), x.sp.wecker], [["1 frei", "2 24 MANUAL"], null]);
    s = await ruf("/status");
    eq(zeit + ": Stand danach", [s.absenkung, s.naechste, s.raeume.map(r => r.ab), s.raeume.map(r => r.soll), s.raeume.map(r => r.manuell)], [null, null, [false, false, false, false], [21, 24, null, 18], [false, true, false, false]]);
  }
  // Schwelle: 18,5 °C wird gesenkt, 18 °C und 17 °C nicht; Warmwasser nie
  let { x, von, bis, plan } = await abWelt("2026-12-08", x => { x.t.raum[1].plan = 18.5; x.t.raum[3].plan = 17; x.t.raum[4].ov = hand(18); });
  await ruf("/plan", plan); let n = x.seit(); await x.bis(von);
  eq("nur Räume über 18 °C, das Warmwasser (55 °C) nie", [x.befehle.splice(0), puts(n)], [["1 18 TIMER 22500", "2 18 TIMER 22500"], 2]);

  // laufendes Fenster im Plan: beginnt sofort; fast vorbei: ausgelassen
  ({ x } = await abWelt());
  let p = await ruf("/plan", { v: 1, fenster: [{ von: uhr - 2 * STD, bis: uhr + 3 * STD }] });
  eq("Plan mit laufendem Fenster (Beginn vor 2 h): beginnt sofort", [p.aktiv, x.befehle.splice(0), x.sp.wecker], [{ von: uhr - 2 * STD, bis: uhr + 3 * STD }, ["1 18 TIMER 11700", "2 18 TIMER 11700"], uhr + 3 * STD]);
  ({ x } = await abWelt());
  p = await ruf("/plan", { v: 1, fenster: [{ von: uhr - 3 * STD, bis: uhr + 10 * MIN }] });
  eq("laufendes Fenster, das in 10 min endet: ausgelassen", [p.aktiv, x.befehle, (await ruf("/status")).absenkung], [null, [], null]);

  // Wecker verpasst: der nächste Abruf holt den Beginn nach – außer das Fenster ist fast vorbei
  ({ x, von, bis, plan } = await abWelt()); await ruf("/plan", plan);
  uhr = von + STD; let s = await ruf("/status");
  eq("Wecker verpasst: der Abruf holt den Beginn nach und zeigt ihn", [x.befehle.splice(0), s.absenkung, raum(s, 1).ab, raum(s, 1).soll], [["1 18 TIMER 18900", "2 18 TIMER 18900"], { von, bis, art: "aussen" }, true, 18]);
  ({ x, von, bis, plan } = await abWelt()); await ruf("/plan", plan);
  uhr = bis - 10 * MIN; s = await ruf("/status");
  eq("Wecker verpasst, Fenster fast vorbei: ausgelassen", [x.befehle, s.absenkung, s.naechste], [[], null, null]);
  ({ x, von, bis, plan } = await abWelt()); await ruf("/plan", plan);
  uhr = bis + STD; s = await ruf("/status"); await x.bis(uhr);
  eq("Wecker kommt erst nach dem Fenster: nichts geschieht, kein Wecker mehr", [x.befehle, s.absenkung, s.naechste, x.sp.wecker], [[], null, null, null]);

  // Eingriff an der Wand gibt den Raum frei; eine Änderung in der tado-App bleibt beim Ende stehen
  ({ x, von, bis, plan } = await abLaeuft());
  uhr += STD; x.t.raum[1].ov = hand(20);
  s = await ruf("/set", { zone: 2, temp: 18 });
  eq("Eingriff an der Wand (selbst auf 18 °C) bzw. in der tado-App: Räume gelten nicht mehr als abgesenkt", [x.befehle.splice(0), s.raeume.map(r => r.ab), s.absenkung], [["2 18 BLOCK"], [false, false, false, false], { von, bis, art: "aussen" }]);
  await ruf("/plan", plan);
  eq("derselbe Plan noch einmal: der freigegebene Raum wird nicht erneut gesenkt", x.befehle, []);
  await x.bis(bis);
  eq("… am Ende bleiben beide, wie sie eingestellt wurden", [x.befehle, x.sp.wecker], [[], null]);

  // „Wir sind da“
  ({ x, von, bis } = await abWelt());
  const von2 = von + TAG, bis2 = bis + TAG, beide = { v: 1, fenster: [{ von, bis }, { von: von2, bis: bis2 }] };
  eq("„Wir sind da“ ohne Plan", [await ruf("/plan/ende", {}), x.befehle], [{ ok: true }, []]);
  await ruf("/plan", beide);
  eq("„Wir sind da“ vor dem Fenster: nichts geschieht, der Plan bleibt", [await ruf("/plan/ende", {}), (await ruf("/status")).naechste, x.sp.wecker], [{ ok: true }, { von, bis, art: "aussen" }, von]);
  await x.bis(von); x.befehle.splice(0); uhr += STD;
  eq("„Wir sind da“ im Fenster: sofort zurückgestellt", [await ruf("/plan/ende", {}), x.befehle.splice(0)], [{ ok: true }, ["1 frei", "2 24 MANUAL"]]);
  s = await ruf("/status");
  eq("… das laufende Fenster ist weg, das nächste bleibt (Wecker darauf)", [s.absenkung, s.naechste, x.sp.wecker], [null, { von: von2, bis: bis2, art: "aussen" }, von2]);
  p = await ruf("/plan", beide);
  eq("anderes Gerät schickt das beendete Fenster erneut: beginnt nicht wieder", [p.aktiv, x.befehle, (await ruf("/status")).absenkung], [null, [], null]);
  await x.bis(bis + STD);
  eq("… auch später nicht", x.befehle, []);
  await x.bis(von2);
  eq("das nächste Fenster beginnt wie geplant", x.befehle.splice(0), ["1 18 TIMER 22500", "2 18 TIMER 22500"]);

  // Plan geändert: verlängert (Timer neu), gekürzt (nur der Wecker), geleert (sofort zurück)
  ({ x, von, bis } = await abLaeuft());
  uhr += STD; p = await ruf("/plan", { v: 1, fenster: [{ von, bis: bis + 2 * STD }] });
  eq("Fenster verlängert: tado-Timer bis zum neuen Ende", [p.aktiv, x.befehle.splice(0), x.sp.wecker], [{ von, bis: bis + 2 * STD }, ["1 18 TIMER 26100", "2 18 TIMER 26100"], bis + 2 * STD]);
  p = await ruf("/plan", { v: 1, fenster: [{ von, bis: bis - STD }] });
  eq("Fenster gekürzt: nichts an tado, Wecker auf das neue Ende", [p.aktiv, x.befehle, x.sp.wecker], [{ von, bis: bis - STD }, [], bis - STD]);
  p = await ruf("/plan", { v: 1, fenster: [] });
  eq("Plan geleert: sofort zurückgestellt", [p, x.befehle.splice(0), x.sp.wecker], [{ ok: true, fenster: [], aktiv: null }, ["1 frei", "2 24 MANUAL"], null]);
});

await teil("Absenkung und Fenster-Pause", async () => {
  // Pause läuft beim Beginn: der Raum wartet und wird nach ihrem Ende gesenkt
  let { x, von, bis, plan } = await abWelt(); await ruf("/plan", plan);
  uhr = von - 5 * MIN; x.t.raum[1].erkannt = true; await ruf("/status");
  eq("Fenster kurz vor dem Beginn: Pause", x.befehle.splice(0), ["1 aus TIMER 1200"]);
  await x.bis(von);
  eq("Beginn während der Pause: der Raum wartet (Wecker auf das Ende der Pause)", [x.befehle.splice(0), x.sp.wecker], [["2 18 TIMER 22500"], von + 15 * MIN]);
  await x.bis(von + 15 * MIN);
  eq("… und wird nach der Pause gesenkt", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 21600"], bis]);
  await x.bis(bis);
  eq("… am Ende zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);

  // Raum wartet auf das Ende der Pause und wird in der Pause an der Wand eingestellt: der Eingriff gilt, kein Absenken danach
  ({ x, von, bis, plan } = await abWelt()); await ruf("/plan", plan);
  uhr = von - 5 * MIN; x.t.raum[1].erkannt = true; await ruf("/status"); await x.bis(von);
  uhr = von + 5 * MIN; await ruf("/set", { zone: 1, temp: 21.5 }); x.befehle.splice(0); x.t.raum[1].erkannt = false;   // Fenster wieder zu
  await x.bis(von + STD);
  eq("wartender Raum, in der Pause an der Wand eingestellt: wird nicht mehr gesenkt", [x.befehle, raum(await ruf("/status"), 1).soll], [[], 21.5]);

  // Fenster während der Absenkung: von 18 °C aus, danach wieder 18 °C bis zum Ende des Fensters
  ({ x, von, bis } = await abLaeuft());
  uhr = von + STD; x.t.raum[1].erkannt = true; let s = await ruf("/status");
  eq("Fenster während der Absenkung: aus, danach wieder 18 °C", [x.befehle.splice(0), raum(s, 1).pause, raum(s, 1).ab], [["1 aus MANUAL"], { bis: uhr + 20 * MIN, danach: 18, plan: false, soll: 18 }, false]);
  await x.bis(von + STD + 20 * MIN);
  eq("… nach der Pause 18 °C als Timer für den Rest", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 17700"], bis]);
  await x.bis(bis);
  eq("… am Ende zurück auf den Zeitplan", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);

  // Absenkung endet während einer Pause: die Pause übernimmt die Einstellung von VOR der Absenkung
  ({ x, von, bis } = await abLaeuft());
  uhr = bis - 10 * MIN; x.t.raum[2].erkannt = true; x.t.raum[1].erkannt = true; await ruf("/status");
  eq("Fenster kurz vor dem Ende: beide Räume aus", x.befehle.splice(0), ["1 aus MANUAL", "2 aus MANUAL"]);
  await x.bis(bis);
  s = await ruf("/status");
  eq("Ende während der Pause: nichts an tado, die Pause nennt die Einstellung von vorher", [x.befehle, s.absenkung, raum(s, 1).pause, raum(s, 2).pause], [[], null, { bis: bis + 10 * MIN, danach: null, plan: true, soll: 21 }, { bis: bis + 10 * MIN, danach: 24, plan: false, soll: 24 }]);
  await x.bis(bis + 10 * MIN);
  eq("… und stellt sie nach ihrem Ende her", [x.befehle.splice(0), x.sp.wecker], [["1 frei", "2 24 MANUAL"], null]);
});

await teil("Absenkung: Störungen", async () => {
  // tado beim Beginn gestört: neuer Versuch in 5 min, an der Abfragegrenze in 30 min
  for (const [name, wie, min, d] of [["gestört", { status: 500 }, 5, 22200], ["an der Abfragegrenze", { status: 429 }, 30, 20700], ["ohne Netz", { netz: true }, 5, 22200]]) {
    const { x, von, plan } = await abWelt(); await ruf("/plan", plan);
    x.stoere(/zoneStates/, wie, 1); protokoll.length = 0;
    await x.bis(von);
    eq(`tado beim Beginn ${name}: nichts gesenkt, neuer Versuch in ${min} min`, [x.befehle, x.sp.wecker, gemeldet("Absenkung: tado gerade nicht erreichbar")], [[], von + min * MIN, true]);
    await x.bis(von + min * MIN);
    eq("… dann gesenkt (Timer weiter bis Fensterende + 15 min)", x.befehle.splice(0), [`1 18 TIMER ${d}`, `2 18 TIMER ${d}`]);
  }
  // Beginn gestört, inzwischen an der Wand eingestellt: beim Nachholen bleibt der Raum frei
  {
    const { x, von, plan } = await abWelt(); await ruf("/plan", plan);
    x.stoere(/zoneStates/, { status: 500 }, 1); await x.bis(von);
    uhr = von + 2 * MIN; await ruf("/set", { zone: 1, temp: 21.5 }); x.befehle.splice(0);
    await x.bis(von + 5 * MIN);
    eq("Beginn gestört, Raum inzwischen an der Wand eingestellt: beim Nachholen bleibt er frei", x.befehle.splice(0), ["2 18 TIMER 22200"]);
  }
  // tado nimmt keinen Timer: Raum bleibt unberührt – nie 18 °C ohne Ende
  let { x, von, bis, plan } = await abWelt("2026-12-08", x => { x.t.timerOk = false; }); await ruf("/plan", plan);
  let n = x.seit(); await x.bis(von);
  let s = await ruf("/status");
  eq("tado nimmt keinen Timer: Räume bleiben unberührt (kein dauerhaftes 18 °C)", [x.befehle, puts(n), s.raeume.map(r => r.ab), s.raeume.map(r => r.soll)], [[], 4, [false, false, false, false], [21, 24, null, 18]]);
  await x.bis(bis);
  eq("… am Ende nichts zurückzustellen", [x.befehle, x.sp.wecker], [[], null]);
  // nur die alte Schreibweise
  ({ x, von, plan } = await abWelt("2026-12-08", x => { x.t.neu = false; })); await ruf("/plan", plan); await x.bis(von);
  eq("nur die alte Schreibweise: Timer im zweiten Versuch", x.befehle.splice(0), ["1 18 TIMER 22500", "2 18 TIMER 22500"]);

  // „18 °C“ kommt an, die Antwort geht verloren: vorgemerkt, nach 5 min nachgesehen, am Ende zurückgestellt
  ({ x, von, bis, plan } = await abWelt()); await ruf("/plan", plan);
  x.stoere(/^PUT .*zones\/1\/overlay/, { danach: true }, 1); await x.bis(von);
  eq("Antwort auf „18 °C“ geht verloren: vorgemerkt, Nachsehen in 5 min", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 22500", "2 18 TIMER 22500"], von + 5 * MIN]);
  await x.bis(von + 5 * MIN);
  eq("… angekommen: gilt als abgesenkt", [x.befehle, x.sp.wecker, raum(await ruf("/status"), 1).ab], [[], bis, true]);
  await x.bis(bis);
  eq("… und wird am Ende zurückgestellt", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
  ({ x, von, bis, plan } = await abWelt()); await ruf("/plan", plan);
  x.stoere(/^PUT .*zones\/1\/overlay/, { netz: true }, 1); await x.bis(von);
  eq("„18 °C“ kommt nicht an: der andere Raum wird trotzdem gesenkt", [x.befehle.splice(0), x.sp.wecker], [["2 18 TIMER 22500"], von + 5 * MIN]);
  await x.bis(von + 5 * MIN);
  eq("… nach 5 min nachgeholt", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 22200"], bis]);

  // tado beim Ende gestört: alle 5 min erneut, zuletzt kurz bevor tados eigener Timer abläuft
  ({ x, von, bis } = await abLaeuft());
  x.stoere(/zoneStates/, { status: 500 }, 3);
  await x.bis(bis);
  eq("tado beim Ende gestört: neuer Versuch in 5 min", [x.befehle, x.sp.wecker, (await ruf("/status").catch(e => e.code))], [[], bis + 5 * MIN, 502]);
  await x.bis(bis + 5 * MIN);
  eq("… noch einmal in 5 min", [x.befehle, x.sp.wecker], [[], bis + 10 * MIN]);
  x.heil(); x.stoere(/zoneStates/, { status: 500 }, 1);
  await x.bis(bis + 10 * MIN);
  eq("… dann 1 min bevor tados Timer abläuft", [x.befehle, x.sp.wecker], [[], bis + 14 * MIN]);
  await x.bis(bis + 14 * MIN);
  eq("… und nun gelingt es", [x.befehle.splice(0), x.sp.wecker], [["1 frei", "2 24 MANUAL"], null]);
  ({ x, von, bis } = await abLaeuft());
  x.t.refresh = null; await x.bis(bis);
  eq("tado beim Ende nicht mehr verbunden: aufgegeben, kein Wecker", [x.befehle, x.sp.wecker], [[], null]);

  // Speicher gestört (Wecker zum Beginn bzw. neuer Plan mit laufendem Fenster): Meldung, neuer Versuch in 5 min
  ({ x, von, plan } = await abWelt()); await ruf("/plan", plan);
  x.sp.kaputt = /^ab$/; protokoll.length = 0; await x.bis(von);
  eq("Speicher beim Beginn gestört: nichts gesenkt, Wecker in 5 min", [x.befehle, x.sp.wecker, gemeldet("Absenkung gestört")], [[], von + 5 * MIN, true]);
  await x.bis(von + 5 * MIN);
  eq("… dann gesenkt", x.befehle.splice(0), ["1 18 TIMER 22200", "2 18 TIMER 22200"]);
  ({ x } = await abWelt()); x.sp.kaputt = /^ab$/;
  const t9 = uhr, lf = { von: t9 - STD, bis: t9 + 3 * STD };
  eq("Speicher gestört, während ein Plan mit laufendem Fenster kommt: der Plan ist angenommen, Wecker in 5 min", [await ruf("/plan", { v: 1, fenster: [lf] }), x.befehle, x.sp.wecker], [{ ok: true, fenster: [lf], aktiv: null }, [], t9 + 5 * MIN]);
  await x.bis(t9 + 5 * MIN);
  eq("… dann gesenkt", [x.befehle.splice(0), (await ruf("/status")).absenkung], [["1 18 TIMER 11400", "2 18 TIMER 11400"], { ...lf, art: "aussen" }]);
});

// ---------- Automatik: Nachtabsenkung, Abwesenheit, Sommermodus – alle Zeiten erfunden
// Nacht 22:10–06:20 Ortszeit (im Dezember 21:10–05:20 UTC), Vorlauf 80 min. Raum 3 heizt hier (20 °C) und ist nachts
// ausgenommen; Raum 4 steht auf 18 °C (unberührt), Raum 2 von Hand auf 24 °C
const NACHT = { ab: "22:10", bis: "06:20", ohne: [3], vorlauf: 80 };
const N1 = T("2026-12-08T21:10:00Z"), E1 = T("2026-12-09T05:20:00Z"), N2 = N1 + TAG, E2 = E1 + TAG;
const nachtWelt = async (beginn = "2026-12-08T12:00:00Z", vor) => {
  uhr = T(beginn);
  const x = await verbunden(); x.t.raum[2].ov = hand(24); x.t.raum[3].plan = 20; if (vor) vor(x);
  await ruf("/status");
  return x;
};
const nachtLaeuft = async vor => { const x = await nachtWelt(undefined, vor); await ruf("/automatik", { nacht: NACHT }); await x.bis(N1); x.befehle.splice(0); return x; };
const automatik = async () => (await ruf("/status")).automatik;

await teil("Automatik: Eingaben prüfen", async () => {
  const x = await nachtWelt(), t = uhr;
  let n = x.seit(), s = await ruf("/status");
  eq("ohne Eingabe keine Nachtabsenkung (keine Voreinstellung)", s.automatik, { nacht: null, sommer: false, weg: null, pause: null, laeuft: null, naechste: null });
  for (const pfad of ["/automatik", "/nacht/pause", "/nacht/frueh"]) {
    const g = await anfrage(pfad), p = await anfrage(pfad, { k: {}, pass: null }), gross = await anfrage(pfad, { roh: JSON.stringify({ x: "a".repeat(4100) }) });
    eq(pfad + ": nur POST, nur mit Passwort, Körper höchstens 4096 Byte", [g.status, g.d, p.status, p.d, gross.status], [405, { error: "nur POST" }, 401, { error: "Passwort fehlt" }, 413]);
  }
  n = x.seit();
  const N = o => ({ nacht: { ...NACHT, ...o } });
  for (const [name, k, text] of [
    ["Liste", [], "Automatik ungültig"], ["Text", "nacht", "Automatik ungültig"], ["null", null, "Automatik ungültig"], ["unbekannter Schlüssel (etwa ein Grund)", { nacht: null, grund: "Dienst" }, "Automatik ungültig"],
    ["Nacht als Text", { nacht: "22:10-06:20" }, "Nachtabsenkung ungültig"], ["Nacht als Liste", { nacht: [] }, "Nachtabsenkung ungültig"], ["Nacht wahr", { nacht: true }, "Nachtabsenkung ungültig"],
    ["Nacht ohne Vorlauf", { nacht: { ab: "22:10", bis: "06:20", ohne: [] } }, "Nachtabsenkung ungültig"], ["Nacht mit Zusatzfeld", N({ wer: "x" }), "Nachtabsenkung ungültig"],
    ["Uhrzeit ohne Doppelpunkt", N({ ab: "2210" }), "Nachtabsenkung ungültig"], ["24:00", N({ bis: "24:00" }), "Nachtabsenkung ungültig"], ["einstellige Stunde", N({ ab: "7:05" }), "Nachtabsenkung ungültig"],
    ["Minute 60", N({ ab: "22:60" }), "Nachtabsenkung ungültig"], ["Uhrzeit als Zahl", N({ ab: 2210 }), "Nachtabsenkung ungültig"], ["Uhrzeit mit Sekunden", N({ bis: "06:20:00" }), "Nachtabsenkung ungültig"],
    ["von = bis", N({ bis: "22:10" }), "Nachtfenster 1–12 h"], ["59 min", N({ bis: "23:09" }), "Nachtfenster 1–12 h"], ["12 h 1 min über Mitternacht", N({ ab: "18:10", bis: "06:11" }), "Nachtfenster 1–12 h"],
    ["13 h am selben Tag", N({ ab: "07:10", bis: "20:10" }), "Nachtfenster 1–12 h"],
    ["Räume kein Feld", N({ ohne: "3" }), "Räume ungültig"], ["Räume null", N({ ohne: null }), "Räume ungültig"], ["31 Räume", N({ ohne: Array.from({ length: 31 }, (_, i) => i + 1) }), "Räume ungültig"],
    ["Raum doppelt (auch als Ziffernfolge)", N({ ohne: [3, "3"] }), "Räume ungültig"], ["Raum negativ", N({ ohne: [-1] }), "Räume ungültig"], ["Raum mit Bruchteil", N({ ohne: [1.5] }), "Räume ungültig"],
    ["Raum mit 10 Ziffern", N({ ohne: ["1234567890"] }), "Räume ungültig"], ["Raum zu groß", N({ ohne: [1e9] }), "Räume ungültig"], ["Raum mit Zeichen", N({ ohne: ["1a"] }), "Räume ungültig"], ["Raum wahr", N({ ohne: [true] }), "Räume ungültig"],
    ["Raum leer", N({ ohne: [null] }), "Räume ungültig"], ["Raum als Objekt", N({ ohne: [{ id: 3 }] }), "Räume ungültig"],
    ["Vorlauf 14", N({ vorlauf: 14 }), "Vorlauf 15–240 min"], ["Vorlauf 241", N({ vorlauf: 241 }), "Vorlauf 15–240 min"], ["Vorlauf mit Bruchteil", N({ vorlauf: 80.5 }), "Vorlauf 15–240 min"], ["Vorlauf als Text", N({ vorlauf: "80" }), "Vorlauf 15–240 min"],
    ["Sommer als Text", { sommer: "ja" }, "Sommermodus ungültig"], ["Sommer als Zahl", { sommer: 1 }, "Sommermodus ungültig"], ["Sommer null", { sommer: null }, "Sommermodus ungültig"],
    ["Abwesenheit als Text", { weg: "morgen" }, "Abwesenheit ungültig"], ["Abwesenheit als Liste", { weg: [t, t + STD] }, "Abwesenheit ungültig"], ["Abwesenheit ohne Ende", { weg: { von: t } }, "Abwesenheit ungültig"],
    ["Abwesenheit mit Zusatzfeld", { weg: { von: t, bis: t + STD, wohin: "x" } }, "Abwesenheit ungültig"], ["Zeit als Text", { weg: { von: String(t), bis: t + STD } }, "Abwesenheit ungültig"],
    ["Zeit mit Bruchteil", { weg: { von: t + 0.5, bis: t + STD } }, "Abwesenheit ungültig"],
    ["Ende vorbei", { weg: { von: t - 2 * STD, bis: t - MIN } }, "Abwesenheit außerhalb des Zeitraums"], ["Ende genau jetzt", { weg: { von: t - STD, bis: t } }, "Abwesenheit außerhalb des Zeitraums"],
    ["Ende vor Beginn", { weg: { von: t + 3 * STD, bis: t + 2 * STD } }, "Abwesenheit außerhalb des Zeitraums"], ["länger als 60 Tage", { weg: { von: t, bis: t + 60 * TAG + 1 } }, "Abwesenheit außerhalb des Zeitraums"],
    ["Beginn in 10 Tagen, länger als 60 Tage", { weg: { von: t + 10 * TAG, bis: t + 70 * TAG + 1 } }, "Abwesenheit außerhalb des Zeitraums"],
    ["Teil gültig, Teil nicht: nichts übernommen", { sommer: true, weg: "x" }, "Abwesenheit ungültig"]])
    await wirft("Automatik abgelehnt: " + name, () => ruf("/automatik", k), e => e.code === 400 && e.message === text);
  for (const roh of ["{kaputt", "", "5"]) { const r = await anfrage("/automatik", { m: "POST", roh }); eq("unlesbarer Körper " + JSON.stringify(roh), [r.status, r.d], [400, { error: "Automatik ungültig" }]); }
  for (const [name, k, text] of [["leer", {}, "Pause ungültig"], ["Liste", [], "Pause ungültig"], ["an als Zahl", { an: 1 }, "Pause ungültig"], ["an als Text", { an: "ja" }, "Pause ungültig"],
    ["Zusatzfeld", { an: true, nacht: "heute" }, "Pause ungültig"], ["keine Nacht eingestellt", { an: true }, "keine Nachtabsenkung eingestellt"]])
    await wirft("Pause abgelehnt: " + name, () => ruf("/nacht/pause", k), e => e.code === 400 && e.message === text);
  for (const [name, k, text] of [["leer", {}, "Zeiten ungültig"], ["Liste", [], "Zeiten ungültig"], ["Zeiten als Text", { zeiten: "x" }, "Zeiten ungültig"], ["Zusatzfeld", { zeiten: [], dienst: "F" }, "Zeiten ungültig"],
    ["Zeit mit Bruchteil", { zeiten: [t + 0.5] }, "Zeiten ungültig"], ["Zeit als Text", { zeiten: [String(t + STD)] }, "Zeiten ungültig"], ["Zeit null", { zeiten: [null] }, "Zeiten ungültig"],
    ["17 Zeiten", { zeiten: Array.from({ length: 17 }, (_, i) => t + i * STD) }, "zu viele Zeiten"], ["genau 12 h zurück", { zeiten: [t - 12 * STD] }, "Zeit außerhalb des Zeitraums"],
    ["mehr als 8 Tage voraus", { zeiten: [t + 8 * TAG + 1] }, "Zeit außerhalb des Zeitraums"]])
    await wirft("Frühdienst-Zeiten abgelehnt: " + name, () => ruf("/nacht/frueh", k), e => e.code === 400 && e.message === text);
  eq("abgelehnte Eingaben ändern nichts und gehen nicht an tado", [n("alle"), x.sp.m.has("auto"), (await ruf("/status")).automatik], [[], false, { nacht: null, sommer: false, weg: null, pause: null, laeuft: null, naechste: null }]);
  // angenommen: Grenzen, Teil-Änderungen, Raum als Ziffernfolge; Pause aufheben geht immer
  n = x.seit();
  eq("Pause aufheben ohne Nacht: in Ordnung", await ruf("/nacht/pause", { an: false }), { ok: true, automatik: { nacht: null, sommer: false, weg: null, pause: null, laeuft: null, naechste: null } });
  eq("Frühdienst-Zeiten an den Grenzen (knapp 12 h zurück, genau 8 Tage voraus, 16 Stück)", [await ruf("/nacht/frueh", { zeiten: [t - 12 * STD + 1, t + 8 * TAG] }), await ruf("/nacht/frueh", { zeiten: Array.from({ length: 16 }, (_, i) => t + i * STD) }), await ruf("/nacht/frueh", { zeiten: [] })], [{ ok: true }, { ok: true }, { ok: true }]);
  let a = await ruf("/automatik", N({ ab: "23:10", bis: "00:10", ohne: ["4", 2], vorlauf: 15 }));
  eq("genau 1 h, Vorlauf 15, Räume als Zahl oder Ziffernfolge (sortiert gespeichert)", [a.ok, a.automatik.nacht, a.automatik.naechste], [true, { ab: "23:10", bis: "00:10", ohne: [2, 4], vorlauf: 15 }, { art: "nacht", von: T("2026-12-08T22:10:00Z"), bis: T("2026-12-08T23:10:00Z") }]);
  a = await ruf("/automatik", N({ ab: "18:10", bis: "06:10", vorlauf: 240, ohne: Array.from({ length: 30 }, (_, i) => i + 1) }));
  eq("genau 12 h über Mitternacht, Vorlauf 240, 30 Räume", [a.automatik.nacht.vorlauf, a.automatik.nacht.ohne.length, a.automatik.naechste], [240, 30, { art: "nacht", von: T("2026-12-08T17:10:00Z"), bis: T("2026-12-09T05:10:00Z") }]);
  a = await ruf("/automatik", N({ ab: "13:10", bis: "15:20", vorlauf: null }));
  eq("Fenster am selben Tag (bis nach von), ohne Vorlauf", [a.automatik.nacht.vorlauf, a.automatik.naechste], [null, { art: "nacht", von: T("2026-12-08T12:10:00Z"), bis: T("2026-12-08T14:20:00Z") }]);
  a = await ruf("/automatik", { sommer: true });
  eq("Teil-Änderung: nur der Sommermodus (die Nacht bleibt, ruht aber)", [a.automatik.sommer, a.automatik.nacht.ab, a.automatik.naechste], [true, "13:10", null]);
  a = await ruf("/automatik", {});
  eq("leere Änderung: nur der Stand", [a.ok, a.automatik.sommer], [true, true]);
  a = await ruf("/automatik", { nacht: null, sommer: false });
  eq("Nacht aus", a.automatik, { nacht: null, sommer: false, weg: null, pause: null, laeuft: null, naechste: null });
  a = await ruf("/automatik", { weg: { von: t + 2 * TAG, bis: t + 62 * TAG } });
  eq("Abwesenheit genau 60 Tage (in der Zukunft): nächste Absenkung", [a.automatik.weg, a.automatik.naechste], [{ von: t + 2 * TAG, bis: t + 62 * TAG }, { art: "abwesend", von: t + 2 * TAG, bis: t + 62 * TAG }]);
  eq("… bis hier nichts an tado (keine Absenkung lief)", [n("alle"), x.befehle], [[], []]);
  a = await ruf("/automatik", { weg: null });
  eq("Abwesenheit gelöscht", [a.automatik.weg, a.automatik.naechste], [null, null]);
});

await teil("Nachtabsenkung: Ablauf", async () => {
  let x = await nachtWelt(), n = x.seit();
  await x.bis(N1 + STD);
  eq("ohne Einstellung geschieht nachts nichts", [x.befehle, n("alle").filter(a => !a.startsWith("GET")), x.sp.wecker], [[], [], null]);
  x = await nachtWelt(); n = x.seit();
  let a = await ruf("/automatik", { nacht: NACHT });
  eq("Nacht eingestellt: Antwort mit den Einstellungen und der nächsten Nacht", a, { ok: true, automatik: { nacht: NACHT, sommer: false, weg: null, pause: null, laeuft: null, naechste: { art: "nacht", von: N1, bis: E1 } } });
  eq("… kein Kontakt zu tado, Wecker auf den Beginn", [n("alle"), x.sp.wecker], [[], N1]);
  let s = await ruf("/status");
  eq("Stand: nächste Absenkung ist die Nacht (samt Art)", [s.absenkung, s.naechste, s.automatik.laeuft, s.automatik.naechste], [null, { von: N1, bis: E1, art: "nacht" }, null, { art: "nacht", von: N1, bis: E1 }]);
  await x.bis(N1 - MIN);
  eq("bis zum Beginn geschieht nichts", x.befehle, []);
  await x.bis(N1);
  eq("Beginn: heizende Räume über 18 °C als tado-Timer bis Ende + 15 min; ausgenommener Raum und Raum mit 18 °C unberührt", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 30300", "2 18 TIMER 30300"], E1]);
  s = await ruf("/status");
  eq("Stand in der Nacht", [s.absenkung, s.naechste, s.automatik.laeuft, s.automatik.naechste, s.raeume.map(r => r.ab), s.raeume.map(r => r.soll)],
    [{ von: N1, bis: E1, art: "nacht" }, { von: N2, bis: E2, art: "nacht" }, { art: "nacht", bis: E1 }, { art: "nacht", von: N2, bis: E2 }, [true, true, false, false], [18, 18, 20, 18]]);
  n = x.seit(); uhr += 2 * STD; await ruf("/status");
  eq("Abruf mitten in der Nacht: keine zusätzliche Abfrage bei tado, nichts geschrieben", [n().sort(), x.befehle], [["GET /homes/4711/state", "GET /homes/4711/zoneStates"], []]);
  await x.bis(E1 - MIN);
  eq("bis zum Ende geschieht nichts", [x.befehle, x.sp.wecker], [[], E1]);
  await x.bis(E1);
  eq("Ende: Zeitplan-Raum auf den Zeitplan, von Hand gesetzte Temperatur wiederhergestellt; Wecker auf die nächste Nacht", [x.befehle.splice(0), x.sp.wecker], [["1 frei", "2 24 MANUAL"], N2]);
  s = await ruf("/status");
  eq("Stand danach", [s.absenkung, s.naechste, s.raeume.map(r => r.ab), s.raeume.map(r => r.soll), s.raeume.map(r => r.manuell)], [null, { von: N2, bis: E2, art: "nacht" }, [false, false, false, false], [21, 24, 20, 18], [false, true, false, false]]);
  await x.bis(N2);
  eq("jede Nacht wieder", x.befehle.splice(0), ["1 18 TIMER 30300", "2 18 TIMER 30300"]);
  await x.bis(E2);
  eq("… und am Morgen zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);

  // Rückkehr wie bisher: vorige Einstellung samt Ende – abgelaufen: Zeitplan; bis zum Zeitblock: wieder bis zum Zeitblock
  x = await nachtWelt(undefined, x => { x.t.raum[1].ov = mitTimer(22.5, N1 + 3 * STD); x.t.raum[4].ov = bisBlock(22, E1 + STD); });
  await ruf("/automatik", { nacht: NACHT }); await x.bis(N1);
  eq("Beginn mit Einstellungen von Hand (Timer, bis zum Zeitblock)", x.befehle.splice(0), ["1 18 TIMER 30300", "2 18 TIMER 30300", "4 18 TIMER 30300"]);
  await x.bis(E1);
  eq("Ende: abgelaufener Timer → Zeitplan, dauerhaft → dauerhaft, Zeitblock → bis zum Zeitblock", x.befehle.splice(0), ["1 frei", "2 24 MANUAL", "4 22 BLOCK"]);
  // ausgeschaltete Räume (Zeitplan aus oder von Hand aus) und Räume mit höchstens 18 °C bleiben unberührt – auch ohne Ausnahme
  x = await nachtWelt(undefined, x => { x.t.raum[3].plan = null; x.t.raum[1].ov = hand(null); x.t.raum[4].ov = hand(17.5); });
  await ruf("/automatik", { nacht: { ...NACHT, ohne: [] } }); await x.bis(N1);
  eq("ausgeschaltet oder ≤ 18 °C: unberührt, nur Raum 2 gesenkt", [x.befehle.splice(0), (await ruf("/status")).raeume.map(r => r.ab)], [["2 18 TIMER 30300"], [false, true, false, false]]);
  await x.bis(E1);
  eq("… am Ende nur Raum 2 zurück", x.befehle.splice(0), ["2 24 MANUAL"]);
  // Raum mit 18 °C, dessen Zeitplan noch in der Nacht steigt (tado meldet den Wechsel): zum Wechsel abgesenkt
  x = await nachtWelt(undefined, x => { x.t.raum[4].wechsel = { t: E1 - 50 * MIN, c: 21 }; });
  await ruf("/automatik", { nacht: NACHT }); await x.bis(N1);
  eq("Raum mit 18 °C: unberührt, Wecker 2 min nach dem Wechsel seines Zeitplans", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 30300", "2 18 TIMER 30300"], E1 - 48 * MIN]);
  await x.bis(E1 - 48 * MIN);
  eq("… sein Zeitplan steigt vor dem Nachtende: abgesenkt bis Ende + 15 min", [x.befehle.splice(0), x.sp.wecker], [["4 18 TIMER 3780"], E1]);
  await x.bis(E1);
  eq("… am Ende mit den übrigen zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL", "4 frei"]);

  // ausgenommene Räume: auch als Ziffernfolge; ändert sich die Auswahl mitten in der Nacht, kommt der Raum dazu bzw. geht zurück
  x = await nachtLaeuft(); uhr = N1 + STD;
  a = await ruf("/automatik", { nacht: { ...NACHT, ohne: [] } });
  eq("Auswahl geändert, Raum 3 nicht mehr ausgenommen: kommt sofort dazu (nur er)", [x.befehle.splice(0), a.automatik.nacht.ohne], [["3 18 TIMER 26700"], []]);
  uhr += STD; await ruf("/automatik", { nacht: { ...NACHT, ohne: ["1", 3] } });
  eq("Räume 1 und 3 nun ausgenommen: nur diese zurück", x.befehle.splice(0), ["1 frei", "3 frei"]);
  await x.bis(E1);
  eq("… am Ende nur noch Raum 2", x.befehle.splice(0), ["2 24 MANUAL"]);

  // Nacht fast vorbei, wenn sie (wieder) gilt: nicht mehr anfassen; Nacht ausgeschaltet: sofort zurück
  x = await nachtWelt(); uhr = E1 - 10 * MIN; await ruf("/automatik", { nacht: NACHT });
  eq("Nacht eingestellt, als nur noch 10 min bleiben: nichts geschrieben", [x.befehle, (await ruf("/status")).automatik.laeuft], [[], { art: "nacht", bis: E1 }]);
  await x.bis(E1);
  eq("… und am Ende nichts zurückzustellen", x.befehle, []);
  x = await nachtLaeuft(); uhr = N1 + STD;
  a = await ruf("/automatik", { nacht: null });
  eq("Nacht ausgeschaltet: sofort zurück, kein Wecker mehr", [x.befehle.splice(0), a.automatik, x.sp.wecker], [["1 frei", "2 24 MANUAL"], { nacht: null, sommer: false, weg: null, pause: null, laeuft: null, naechste: null }, null]);
  x = await nachtLaeuft(); uhr = N1 + STD;
  a = await ruf("/automatik", { nacht: { ...NACHT, bis: "07:50" } });
  eq("Nacht verlängert: tado-Timer bis zum neuen Ende", [x.befehle.splice(0), a.automatik.laeuft, x.sp.wecker], [["1 18 TIMER 32100", "2 18 TIMER 32100"], { art: "nacht", bis: E1 + 90 * MIN }, E1 + 90 * MIN]);
  a = await ruf("/automatik", { nacht: { ...NACHT, bis: "03:20" } });
  eq("Nacht gekürzt: nichts an tado, Wecker auf das neue Ende", [x.befehle, a.automatik.laeuft, x.sp.wecker], [[], { art: "nacht", bis: E1 - 3 * STD }, E1 - 3 * STD]);
  a = await ruf("/automatik", { nacht: { ...NACHT, ab: "23:40" } });
  eq("Beginn später gelegt (die Nacht hätte noch nicht begonnen): sofort zurück", [x.befehle.splice(0), a.automatik.laeuft, a.automatik.naechste], [["1 frei", "2 24 MANUAL"], null, { art: "nacht", von: N1 + 90 * MIN, bis: E1 }]);
});

await teil("Nachtabsenkung: Sommer- und Winterzeit", async () => {
  for (const [name, tag, von, ende, d] of [["Umstellung auf Sommerzeit (Nacht 1 h kürzer)", "2027-03-27", "2027-03-27T21:10:00Z", "2027-03-28T04:20:00Z", 26700],
    ["Umstellung auf Winterzeit (Nacht 1 h länger)", "2027-10-30", "2027-10-30T20:10:00Z", "2027-10-31T05:20:00Z", 33900], ["Sommer", "2027-07-06", "2027-07-06T20:10:00Z", "2027-07-07T04:20:00Z", 30300]]) {
    const x = await nachtWelt(tag + "T12:00:00Z"); await ruf("/automatik", { nacht: NACHT });
    eq(name + ": Wecker auf 22:10 Ortszeit", x.sp.wecker, T(von));
    await x.bis(T(von));
    eq(name + ": Timer über die echte Dauer + 15 min, Wecker auf 06:20 Ortszeit", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER " + d, "2 18 TIMER " + d], T(ende)]);
    await x.bis(T(ende));
    eq(name + ": Ende", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
  }
  // Uhrzeiten, die es an diesem Tag nicht gibt (nach vorn geschoben) bzw. zweimal gibt (die erste)
  await nachtWelt("2027-03-27T12:00:00Z");
  const nx = async n => (await ruf("/automatik", { nacht: { ...n, ohne: [], vorlauf: null } })).automatik.naechste;
  eq("Ende in der Lücke (02:35 gibt es nicht): 03:35 Sommerzeit", await nx({ ab: "22:10", bis: "02:35" }), { art: "nacht", von: T("2027-03-27T21:10:00Z"), bis: T("2027-03-28T01:35:00Z") });
  eq("Beginn in der Lücke (02:15): 03:15 Sommerzeit", await nx({ ab: "02:15", bis: "06:20" }), { art: "nacht", von: T("2027-03-28T01:15:00Z"), bis: T("2027-03-28T04:20:00Z") });
  await nachtWelt("2027-10-30T12:00:00Z");
  eq("Ende doppelt (02:35 zweimal): das erste", await nx({ ab: "22:10", bis: "02:35" }), { art: "nacht", von: T("2027-10-30T20:10:00Z"), bis: T("2027-10-31T00:35:00Z") });
  eq("Beginn doppelt (02:15 zweimal): das erste", await nx({ ab: "02:15", bis: "06:20" }), { art: "nacht", von: T("2027-10-31T00:15:00Z"), bis: T("2027-10-31T05:20:00Z") });
});

await teil("Nachtabsenkung: Frühdienst", async () => {
  const F = T("2026-12-09T03:40:00Z");   // erfundener Dienstbeginn 06:00 Ortszeit − 80 min
  let x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT });
  eq("Frühdienst-Zeiten gemerkt", await ruf("/nacht/frueh", { zeiten: [F + TAG + 5 * MIN, F] }), { ok: true });
  let s = await ruf("/status");
  eq("nächste Nacht endet früher (frueh)", [s.naechste, s.automatik.naechste], [{ von: N1, bis: F, art: "nacht" }, { art: "nacht", von: N1, bis: F, frueh: true }]);
  await x.bis(N1);
  eq("Beginn: Timer bis zur Frühdienst-Zeit + 15 min", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 24300", "2 18 TIMER 24300"], F]);
  eq("Stand in der Nacht: Ende vorgezogen", [(await ruf("/status")).automatik.laeuft], [{ art: "nacht", bis: F, frueh: true }]);
  await x.bis(F);
  eq("Ende an der Frühdienst-Zeit", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
  s = await ruf("/status");
  eq("die nächste Nacht hat ihre eigene Zeit", [s.absenkung, s.automatik.naechste], [null, { art: "nacht", von: N2, bis: F + TAG + 5 * MIN, frueh: true }]);
  // nur Zeiten IM Fenster zählen; bleiben weniger als 30 min, entfällt die Nacht
  x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT });
  await ruf("/nacht/frueh", { zeiten: [N1 - 30 * MIN, N1, E1] });
  eq("Zeiten vor dem Beginn, genau am Beginn oder am Ende: zählen nicht", (await automatik()).naechste, { art: "nacht", von: N1, bis: E1 });
  await ruf("/nacht/frueh", { zeiten: [N1 + 29 * MIN] });
  eq("Zeit 29 min nach dem Beginn: diese Nacht entfällt", (await automatik()).naechste, { art: "nacht", von: N2, bis: E2 });
  await x.bis(N1 + STD);
  eq("… es geschieht nichts, Wecker auf die nächste Nacht", [x.befehle, x.sp.wecker], [[], N2]);
  x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT });
  await ruf("/nacht/frueh", { zeiten: [N1 + 30 * MIN] });
  await x.bis(N1);
  eq("genau 30 min: die Nacht findet statt (Timer 45 min)", [x.befehle.splice(0), (await automatik()).laeuft], [["1 18 TIMER 2700", "2 18 TIMER 2700"], { art: "nacht", bis: N1 + 30 * MIN, frueh: true }]);
  await x.bis(N1 + 30 * MIN);
  eq("… und endet nach 30 min", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
  // ohne Vorlauf zählen die Zeiten nicht
  x = await nachtWelt(); await ruf("/automatik", { nacht: { ...NACHT, vorlauf: null } }); await ruf("/nacht/frueh", { zeiten: [F] });
  eq("ohne Vorlauf („früher hoch“ aus): Zeiten zählen nicht", (await automatik()).naechste, { art: "nacht", von: N1, bis: E1 });
  // mitten in der Nacht: neue Zeit, die schon vorbei ist → Ende sofort; eine spätere Liste ohne sie lässt die Nacht nicht wieder beginnen
  x = await nachtLaeuft(); uhr = N1 + 5 * STD;
  await ruf("/nacht/frueh", { zeiten: [N1 + 4 * STD] });
  eq("Frühdienst-Zeit liegt schon hinter uns: Nacht endet sofort", [x.befehle.splice(0), (await automatik()).laeuft], [["1 frei", "2 24 MANUAL"], null]);
  uhr += 5 * MIN; await ruf("/nacht/frueh", { zeiten: [] });
  eq("… spätere Liste ohne diese Zeit: die Nacht beginnt nicht wieder", [x.befehle, (await automatik()).laeuft], [[], null]);
  await x.bis(N2);
  eq("… die nächste Nacht wie gewohnt", x.befehle.splice(0), ["1 18 TIMER 30300", "2 18 TIMER 30300"]);
  // Zeit fällt weg, bevor sie erreicht ist: die Nacht läuft bis zum Fensterende (Timer verlängert)
  x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT }); await ruf("/nacht/frueh", { zeiten: [F] }); await x.bis(N1); x.befehle.splice(0);
  uhr = N1 + 2 * STD; await ruf("/nacht/frueh", { zeiten: [] });
  eq("Frühdienst entfällt: Timer bis Fensterende + 15 min", [x.befehle.splice(0), (await automatik()).laeuft, x.sp.wecker], [["1 18 TIMER 23100", "2 18 TIMER 23100"], { art: "nacht", bis: E1 }, E1]);
  eq("dieselbe Liste noch einmal: nichts geschieht", [await ruf("/nacht/frueh", { zeiten: [] }), x.befehle], [{ ok: true }, []]);
});

await teil("Nachtabsenkung: Pause", async () => {
  let x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT });
  let a = await ruf("/nacht/pause", { an: true });
  eq("Pause vor der Nacht: gilt für die nächste Nacht", [a.automatik.pause, a.automatik.naechste, x.sp.wecker], [{ von: N1, bis: E1 }, { art: "nacht", von: N2, bis: E2 }, N2]);
  eq("noch einmal: dieselbe Nacht", (await ruf("/nacht/pause", { an: true })).automatik.pause, { von: N1, bis: E1 });
  await x.bis(N2 - MIN);
  eq("die ausgelassene Nacht: nichts geschieht", x.befehle, []);
  eq("… danach verfällt die Pause von selbst", (await automatik()).pause, null);
  await x.bis(N2);
  eq("die Nacht darauf wie gewohnt", x.befehle.splice(0), ["1 18 TIMER 30300", "2 18 TIMER 30300"]);
  // laufende Nacht: endet sofort; Pause aufheben: setzt sofort wieder ein
  x = await nachtLaeuft(); uhr = N1 + STD;
  a = await ruf("/nacht/pause", { an: true });
  eq("Pause in der laufenden Nacht: sie endet sofort", [x.befehle.splice(0), a.automatik.pause, a.automatik.laeuft, a.automatik.naechste], [["1 frei", "2 24 MANUAL"], { von: N1, bis: E1 }, null, { art: "nacht", von: N2, bis: E2 }]);
  uhr += STD; a = await ruf("/nacht/pause", { an: true });
  eq("noch einmal in derselben Nacht: bleibt bei dieser Nacht", [x.befehle, a.automatik.pause], [[], { von: N1, bis: E1 }]);
  uhr += STD; a = await ruf("/nacht/pause", { an: false });
  eq("Pause aufgehoben mitten in der Nacht: sofort wieder 18 °C bis zum Ende", [x.befehle.splice(0), a.automatik.pause, a.automatik.laeuft], [["1 18 TIMER 19500", "2 18 TIMER 19500"], null, { art: "nacht", bis: E1 }]);
  await x.bis(E1);
  eq("… und am Ende zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
  // Pause und geänderte Nacht: bleibt nur, wenn die Nacht noch denselben Beginn hat
  x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT }); await ruf("/nacht/pause", { an: true });
  a = await ruf("/automatik", { nacht: { ...NACHT, ohne: [], bis: "07:10" } });
  eq("andere Räume, anderes Ende: Pause bleibt (bis zum neuen Ende)", a.automatik.pause, { von: N1, bis: E1 + 50 * MIN });
  a = await ruf("/automatik", { nacht: { ...NACHT, ab: "22:40" } });
  eq("anderer Beginn: Pause verworfen", [a.automatik.pause, a.automatik.naechste], [null, { art: "nacht", von: N1 + 30 * MIN, bis: E1 }]);
  await ruf("/nacht/pause", { an: true });
  a = await ruf("/automatik", { nacht: null });
  eq("Nacht aus: Pause verworfen", a.automatik.pause, null);
  await wirft("… und keine neue Pause ohne Nacht", () => ruf("/nacht/pause", { an: true }), e => e.code === 400 && e.message === "keine Nachtabsenkung eingestellt");
  eq("… alles ohne Befehl an tado", x.befehle, []);
});

await teil("Sommermodus", async () => {
  const x = await nachtLaeuft(); uhr = N1 + STD;
  let a = await ruf("/automatik", { sommer: true });
  eq("Sommermodus an in der Nacht: sofort alles zurück, nichts mehr geplant", [x.befehle.splice(0), a.automatik.sommer, a.automatik.laeuft, a.automatik.naechste, x.sp.wecker], [["1 frei", "2 24 MANUAL"], true, null, null, null]);
  let s = await ruf("/status");
  eq("Stand: keine Absenkung", [s.absenkung, s.naechste, s.raeume.map(r => r.ab)], [null, null, [false, false, false, false]]);
  uhr = N1 + 14 * STD;
  await ruf("/plan", { v: 1, fenster: [{ von: uhr + STD, bis: uhr + 4 * STD }] });
  a = await ruf("/automatik", { weg: { von: uhr + 5 * STD, bis: uhr + 2 * TAG } });
  eq("Fenster „außer Haus“ und Abwesenheit im Sommermodus: angenommen, aber nicht geplant", [a.automatik.weg, a.automatik.naechste, (await ruf("/status")).naechste, x.sp.wecker], [{ von: uhr + 5 * STD, bis: uhr + 2 * TAG }, null, null, null]);
  await x.bis(N2 + STD);
  eq("… es geschieht nichts (auch nicht in der Nacht)", x.befehle, []);
  a = await ruf("/automatik", { sommer: false });
  eq("Sommermodus aus mitten in Nacht und Abwesenheit: setzt sofort ein (alle Räume)", [x.befehle.splice(0), a.automatik.laeuft], [["1 18 TIMER 43200", "2 18 TIMER 43200", "3 18 TIMER 43200"], { art: "abwesend", bis: N1 + 14 * STD + 2 * TAG }]);
});

await teil("Abwesenheit", async () => {
  // mehrere Tage, mit Nächten: alle Räume (auch der nachts ausgenommene), Timer höchstens 12 h, rechtzeitig erneuert
  const W0 = T("2026-12-09T08:00:00Z"), W1 = T("2026-12-11T15:30:00Z");
  let x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT });
  let a = await ruf("/automatik", { weg: { von: W0, bis: W1 } });
  eq("Abwesenheit eingetragen: nächste Absenkung bleibt die Nacht davor", [a.automatik.weg, a.automatik.naechste], [{ von: W0, bis: W1 }, { art: "nacht", von: N1, bis: E1 }]);
  await x.bis(E1); x.befehle.splice(0);
  await x.bis(W0);
  eq("Beginn der Abwesenheit: alle heizenden Räume, Timer 12 h", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 43200", "2 18 TIMER 43200", "3 18 TIMER 43200"], W0 + 11 * STD]);
  let s = await ruf("/status");
  eq("Stand: abwesend (Vorrang vor der Nacht)", [s.absenkung, s.automatik.laeuft, s.raeume.map(r => r.ab)], [{ von: W0, bis: W1, art: "abwesend" }, { art: "abwesend", bis: W1 }, [true, true, true, false]]);
  await x.bis(W0 + 11 * STD);
  eq("1 h vor Ablauf: Timer erneuert", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 43200", "2 18 TIMER 43200", "3 18 TIMER 43200"], N2]);
  await x.bis(N2 + STD); s = await ruf("/status");
  eq("Stand in der Nacht während der Abwesenheit: abwesend", [s.absenkung.art, s.naechste], ["abwesend", { von: N2 + 2 * TAG, bis: E2 + 2 * TAG, art: "nacht" }]);
  // ältere Seite: hält die gemeldete Abwesenheit für ein laufendes Fenster „außer Haus“ und schickt es mit deren Beginn (hier schon
  // vorbei, da auf 10 h gekürzt) – nicht übernommen, statt den ganzen Plan abzulehnen
  const alt = await anfrage("/plan", { k: { v: 1, fenster: [{ von: W0, bis: W0 + 10 * STD }] } });
  eq("ältere Seite schickt die Abwesenheit als Fenster: nicht übernommen (keine 400)", [alt.status, alt.d, x.befehle], [200, { ok: true, fenster: [], aktiv: null }, []]);
  await x.bis(W1 - MIN);
  eq("weitere Erneuerungen, zuletzt nur bis zum Ende + 15 min; Nächte dazwischen ohne Befehl", x.befehle.splice(0), [...Array(2).fill(["1 18 TIMER 43200", "2 18 TIMER 43200", "3 18 TIMER 43200"]).flat(), "1 18 TIMER 42300", "2 18 TIMER 42300", "3 18 TIMER 42300"]);
  await x.bis(W1);
  eq("Ende der Abwesenheit (Ankunft): alle zurück, Wecker auf die nächste Nacht", [x.befehle.splice(0), x.sp.wecker, (await automatik()).weg], [["1 frei", "2 24 MANUAL", "3 frei"], N1 + 3 * TAG, null]);
  eq("jeder Timer höchstens 12 h", hinaus.filter(h => h.koerper && h.koerper.includes("TIMER")).every(h => JSON.parse(h.koerper).termination.durationInSeconds <= 43200), true);

  // Räume aus oder mit 18 °C bei Beginn: im Blick – steigt ihr Zeitplan (tado meldet den Wechsel), werden sie dann abgesenkt
  const V0 = W0, V1 = W0 + 3 * TAG;
  x = await nachtWelt(undefined, x => { x.t.raum[3].plan = null; x.t.raum[3].wechsel = { t: V0 + 6 * STD, c: 20 }; x.t.raum[4].wechsel = { t: V0 + 6 * STD + 20 * MIN, c: 21 }; });
  await ruf("/automatik", { weg: { von: V0, bis: V1 } }); await x.bis(V0);
  eq("Abwesenheit: Raum aus und Raum mit 18 °C unberührt, Wecker auf den nächsten Wechsel ihres Zeitplans", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 43200", "2 18 TIMER 43200"], V0 + 6 * STD + 2 * MIN]);
  await x.bis(V0 + 6 * STD + 22 * MIN);
  eq("… ihr Zeitplan steigt: jeweils zum Wechsel abgesenkt", x.befehle.splice(0), ["3 18 TIMER 43200", "4 18 TIMER 43200"]);
  await x.bis(V1 - MIN); x.befehle.splice(0);
  eq("… bis zur Ankunft alle auf 18 °C", (await ruf("/status")).raeume.map(r => r.ab), [true, true, true, true]);
  await x.bis(V1);
  eq("… bei Ankunft alle vier zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL", "3 frei", "4 frei"]);
  // ohne gemeldeten Wechsel, nichts abgesenkt (alle Räume ≤ 18 °C bei Beginn): bei langer Absenkung spätestens nach 12 h wieder angesehen
  x = await nachtWelt(undefined, x => { x.t.raum[1].plan = 17; x.t.raum[2].ov = null; x.t.raum[2].plan = 18; x.t.raum[3].plan = null; });
  await ruf("/automatik", { weg: { von: V0, bis: V1 } }); await x.bis(V0);
  eq("Abwesenheit, alle Räume ≤ 18 °C: nichts gesenkt, Wecker in 12 h", [x.befehle.splice(0), x.sp.wecker], [[], V0 + 12 * STD]);
  uhr = V0 + 3 * STD; x.t.raum[1].plan = 21;
  await x.bis(V0 + 12 * STD);
  eq("… Zeitplan ohne Meldung gestiegen: nach 12 h abgesenkt", x.befehle.splice(0), ["1 18 TIMER 43200"]);
  uhr = V0 + 14 * STD; x.t.raum[2].ov = hand(22);
  await x.bis(V0 + 23 * STD + MIN);
  eq("… Raum im Blick in der tado-App über 18 °C gestellt: in Ruhe (wie eine fremde Änderung)", [x.befehle.splice(0), raum(await ruf("/status"), 2).soll], [["1 18 TIMER 43200"], 22]);

  // Ende mitten in der Nacht: nur der ausgenommene Raum zurück, die übrigen bleiben nahtlos abgesenkt
  x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT });
  await ruf("/automatik", { weg: { von: N1 - 190 * MIN, bis: N1 + 90 * MIN } });
  await x.bis(N1 - 190 * MIN);
  eq("Abwesenheit bis in die Nacht: Timer bis Nachtende bzw. (Raum 3) bis Ankunft + 15 min", x.befehle.splice(0), ["1 18 TIMER 41700", "2 18 TIMER 41700", "3 18 TIMER 17700"]);
  await x.bis(N1);
  eq("Beginn der Nacht während der Abwesenheit: nichts zu tun", x.befehle, []);
  await x.bis(N1 + 90 * MIN);
  s = await ruf("/status");
  eq("Ankunft in der Nacht: nur Raum 3 zurück; Stand nun Nacht", [x.befehle.splice(0), s.absenkung, s.raeume.map(r => r.ab)], [["3 frei"], { von: N1, bis: E1, art: "nacht" }, [true, true, false, false]]);
  await x.bis(E1);
  eq("… am Morgen die übrigen", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);

  // Beginn mitten in der Nacht: Raum 3 kommt dazu, die übrigen bleiben (Timer bis zum neuen Ende)
  x = await nachtLaeuft(); uhr = N1 + 140 * MIN;
  a = await ruf("/automatik", { weg: { von: N1 + 140 * MIN, bis: E1 + 280 * MIN } });
  eq("Abwesenheit ab jetzt mitten in der Nacht: Raum 3 kommt dazu, Timer der übrigen bis zum neuen Ende", [x.befehle.splice(0), a.automatik.laeuft], [["1 18 TIMER 38700", "2 18 TIMER 38700", "3 18 TIMER 38700"], { art: "abwesend", bis: E1 + 280 * MIN }]);
  await x.bis(E1 + 280 * MIN - MIN);
  eq("… Nachtende ohne Befehl", x.befehle, []);
  await x.bis(E1 + 280 * MIN);
  eq("… Ankunft: alle zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL", "3 frei"]);

  // „Wir sind da“ beendet eine laufende Abwesenheit (eine künftige bleibt), aber keine Nacht
  x = await nachtWelt(); uhr = T("2026-12-08T13:00:00Z");
  a = await ruf("/automatik", { weg: { von: uhr - 2 * STD, bis: uhr + 2 * TAG } });
  eq("Beginn in der Vergangenheit: gilt ab sofort", [x.befehle.splice(0), a.automatik.laeuft], [["1 18 TIMER 43200", "2 18 TIMER 43200", "3 18 TIMER 43200"], { art: "abwesend", bis: uhr + 2 * TAG }]);
  uhr += STD;
  eq("„Wir sind da“ in der Abwesenheit: sofort alle zurück, Abwesenheit gelöscht", [await ruf("/plan/ende", {}), x.befehle.splice(0), (await automatik()).weg], [{ ok: true }, ["1 frei", "2 24 MANUAL", "3 frei"], null]);
  await ruf("/automatik", { weg: { von: uhr + TAG, bis: uhr + 2 * TAG } });
  eq("„Wir sind da“ vor einer künftigen Abwesenheit: sie bleibt", [await ruf("/plan/ende", {}), (await automatik()).weg], [{ ok: true }, { von: uhr + TAG, bis: uhr + 2 * TAG }]);
  a = await ruf("/automatik", { weg: null, nacht: NACHT });
  x.befehle.splice(0); await x.bis(N1); x.befehle.splice(0); uhr = N1 + STD;
  eq("„Wir sind da“ in der Nacht: die Nacht läuft weiter", [await ruf("/plan/ende", {}), x.befehle, (await automatik()).laeuft], [{ ok: true }, [], { art: "nacht", bis: E1 }]);
  // Abwesenheit gelöscht, während sie läuft
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: uhr, bis: uhr + 5 * STD } }); x.befehle.splice(0);
  uhr += STD; a = await ruf("/automatik", { weg: null });
  eq("laufende Abwesenheit gelöscht: sofort zurück", [x.befehle.splice(0), a.automatik.weg, a.automatik.laeuft], [["1 frei", "2 24 MANUAL", "3 frei"], null, null]);
});

await teil("Vorrang und Übergänge mit „außer Haus“", async () => {
  // Nacht, danach nahtlos ein Fenster „außer Haus“ (05:55–09:35 Ortszeit): Raum 3 kommt dazu, die übrigen bleiben
  const A0 = T("2026-12-09T04:55:00Z"), A1 = T("2026-12-09T08:35:00Z");
  let x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT });
  let p = await ruf("/plan", { v: 1, fenster: [{ von: A0, bis: A1 }] });
  eq("Plan wie bisher beantwortet (ohne art)", p, { ok: true, fenster: [{ von: A0, bis: A1 }], aktiv: null });
  await x.bis(N1);
  eq("Beginn der Nacht: Timer reicht bis zum Ende des anschließenden Fensters + 15 min", x.befehle.splice(0), ["1 18 TIMER 42000", "2 18 TIMER 42000"]);
  await x.bis(A0);
  eq("Fenster beginnt in der Nacht: nur Raum 3 kommt dazu", x.befehle.splice(0), ["3 18 TIMER 14100"]);
  uhr = A0 + 10 * MIN; let s = await ruf("/status");
  eq("Überlappung: außer Haus vor Nacht", [s.absenkung, s.automatik.laeuft, s.raeume.map(r => r.ab)], [{ von: A0, bis: A1, art: "aussen" }, { art: "aussen", bis: A1 }, [true, true, true, false]]);
  await x.bis(E1);
  eq("Ende der Nacht im Fenster: nichts geschieht", x.befehle, []);
  await x.bis(A1);
  eq("Ende des Fensters: alle zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL", "3 frei"]);
  // „Wir sind da“ in der Überlappung: Fenster endet, die Nacht läuft weiter – nur Raum 3 zurück
  x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT }); await ruf("/plan", { v: 1, fenster: [{ von: A0, bis: A1 }] });
  await x.bis(A0); x.befehle.splice(0); uhr = A0 + 10 * MIN;
  await ruf("/plan/ende", {});
  s = await ruf("/status");
  eq("„Wir sind da“ in der Überlappung: nur Raum 3 zurück, die Nacht läuft weiter", [x.befehle.splice(0), s.absenkung, s.raeume.map(r => r.ab)], [["3 frei"], { von: N1, bis: E1, art: "nacht" }, [true, true, false, false]]);
  // ältere Seite: hält die gemeldete Nacht für das laufende Fenster und schickt es mit deren Beginn (auf 10 h gekürzt)
  p = await ruf("/plan", { v: 1, fenster: [{ von: N1, bis: N1 + 10 * STD }, { von: A0 + TAG, bis: A1 + TAG }] }); s = await ruf("/status");
  eq("… ältere Seite schickt die Nacht als laufendes Fenster: nicht übernommen (Raum 3 bleibt oben), spätere Fenster schon",
    [p, x.befehle, s.absenkung, s.raeume.map(r => r.ab)], [{ ok: true, fenster: [{ von: A0 + TAG, bis: A1 + TAG }], aktiv: null }, [], { von: N1, bis: E1, art: "nacht" }, [true, true, false, false]]);
  await x.bis(E1);
  eq("… am Ende der Nacht die übrigen", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
  // Fenster „außer Haus“ bis 22:10, dann die Nacht: nahtlos; Raum 3 geht zurück
  const B0 = T("2026-12-08T14:00:00Z");
  x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT }); await ruf("/plan", { v: 1, fenster: [{ von: B0, bis: N1 }] });
  await x.bis(B0);
  eq("Fenster vor der Nacht: Timer 12 h (Nacht schließt an), Raum 3 nur bis zum Fensterende + 15 min", x.befehle.splice(0), ["1 18 TIMER 43200", "2 18 TIMER 43200", "3 18 TIMER 26700"]);
  uhr = B0 + 6 * STD; s = await ruf("/status");
  eq("Stand: außer Haus, als nächste die Nacht", [s.absenkung, s.naechste], [{ von: B0, bis: N1, art: "aussen" }, { von: N1, bis: E1, art: "nacht" }]);
  await x.bis(N1);
  eq("Übergang zur Nacht: nur Raum 3 zurück, die übrigen ohne Befehl", [x.befehle.splice(0), x.sp.wecker], [["3 frei"], B0 + 11 * STD]);
  await x.bis(B0 + 11 * STD);
  eq("Timer 1 h vor Ablauf bis Nachtende + 15 min erneuert", x.befehle.splice(0), ["1 18 TIMER 16500", "2 18 TIMER 16500"]);
  await x.bis(E1);
  eq("… Ende der Nacht", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
  // Plan geleert in der Nacht: die Nacht bleibt
  x = await nachtLaeuft(); uhr = N1 + STD;
  eq("Plan geleert während der Nacht: kein Zurückstellen", [await ruf("/plan", { v: 1, fenster: [] }), x.befehle], [{ ok: true, fenster: [], aktiv: null }, []]);
});

await teil("Automatik: Wand, Fenster, fremde Änderung", async () => {
  // Eingriff an der Wand: Raum frei bis zum Ende seiner Absenkung – eine Abwesenheit, die dazukommt, senkt aber ALLE Räume
  let x = await nachtLaeuft(); uhr = N1 + STD;
  let s = await ruf("/set", { zone: 1, temp: 21.5 });
  eq("Eingriff an der Wand in der Nacht: der Raum ist frei", [x.befehle.splice(0), raum(s, 1).ab, raum(s, 2).ab], [["1 21.5 BLOCK"], false, true]);
  uhr += STD; await ruf("/automatik", { weg: { von: uhr, bis: uhr + STD } });
  eq("Abwesenheit kommt dazu: Raum 3 und der freigegebene Raum 1 (bis Nachtende) gesenkt", [x.befehle.splice(0), x.sp.m.get("ab").frei], [["1 18 TIMER 23100", "3 18 TIMER 4500"], undefined]);
  // Eingriff an der Wand WÄHREND der Abwesenheit: gilt (frei bis zum Ende der Absenkung)
  uhr += 10 * MIN; s = await ruf("/set", { zone: 3, temp: 20 });
  eq("… Eingriff an der Wand in der Abwesenheit: der Raum ist frei", [x.befehle.splice(0), raum(s, 3).ab, x.sp.m.get("ab").frei], [["3 20 BLOCK"], false, ["3"]]);
  await x.bis(uhr + 50 * MIN);
  eq("… Ende der Abwesenheit: Raum 3 frei, nichts zurückzustellen", x.befehle.splice(0), []);
  await x.bis(E1);
  eq("… Ende der Nacht: Raum 1 (Zeitblock inzwischen vorbei: Zeitplan) und Raum 2 zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
  await x.bis(N2);
  eq("die nächste Nacht senkt beide Räume wieder (frei galt nur bis zum Ende der Absenkung)", x.befehle.splice(0), ["1 18 TIMER 30300", "2 18 TIMER 30300"]);
  // Änderung in der tado-App: Raum bleibt in Ruhe (kein Zurückstellen, kein neuer Timer, nicht erneut)
  x = await nachtLaeuft(); uhr = N1 + STD; x.t.raum[2].ov = hand(22);
  await x.bis(N1 + 2 * STD); const n0 = x.seit(); await x.objekt.inKette(() => x.objekt.abSenken(uhr));   // ein Durchgang
  eq("fremde Änderung in der Nacht: Raum 2 in Ruhe (nicht erneut, nicht zurück)", [x.befehle.splice(0), x.sp.m.get("ab").r[2].nie, n0().some(a => a.startsWith("PUT"))], [[], 1, false]);
  // … beginnt danach eine Abwesenheit, gilt die Änderung nicht weiter: ALLE Räume auf 18 °C, die Einstellung aus der App kommt bei Ankunft zurück
  const g0 = uhr + MIN, g1 = g0 + 20 * STD;
  await ruf("/automatik", { weg: { von: g0, bis: g1 } }); await x.bis(g0);
  eq("fremde Änderung, dann Abwesenheit: alle Räume gesenkt (Raum 1 Timer verlängert)", x.befehle.splice(0), ["1 18 TIMER 43200", "2 18 TIMER 43200", "3 18 TIMER 43200"]);
  await x.bis(g0 + 11 * STD);
  eq("… Erneuerung aller Räume (Raum 1 schon beim Eintragen verlängert, daher 1 min früher)", x.befehle.splice(0), ["1 18 TIMER 33360", "2 18 TIMER 33300", "3 18 TIMER 33300"]);
  await x.bis(g1);
  eq("… bei Ankunft Raum 2 wie in der App eingestellt", [x.befehle.splice(0), raum(await ruf("/status"), 2).soll], [["1 frei", "2 22 MANUAL", "3 frei"], 22]);
  // Fenster-Pause hat Vorrang
  x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT });
  uhr = N1 - 5 * MIN; x.t.raum[1].erkannt = true; await ruf("/status");
  eq("Fenster kurz vor der Nacht: Pause", x.befehle.splice(0), ["1 aus TIMER 1200"]);
  await x.bis(N1);
  eq("Beginn während der Pause: der Raum wartet", [x.befehle.splice(0), x.sp.wecker], [["2 18 TIMER 30300"], N1 + 15 * MIN]);
  await x.bis(N1 + 15 * MIN);
  eq("… nach der Pause gesenkt", x.befehle.splice(0), ["1 18 TIMER 29400"]);
  await x.bis(E1);
  eq("… am Ende zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
  x = await nachtLaeuft(); uhr = N1 + STD; x.t.raum[1].erkannt = true;
  s = await ruf("/status");
  eq("Fenster mitten in der Nacht: aus (die Pause merkt sich unsere 18 °C)", [x.befehle.splice(0), raum(s, 1).pause], [["1 aus MANUAL"], { bis: uhr + 20 * MIN, danach: 18, plan: false, soll: 18 }]);
  await x.bis(uhr + 20 * MIN);
  eq("… nach der Pause 18 °C für den Rest der Nacht", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 25500"], E1]);
  await x.bis(E1);
  eq("… am Ende zurück", x.befehle.splice(0), ["1 frei", "2 24 MANUAL"]);
});

await teil("Automatik: Störungen und Neuanmeldung", async () => {
  // Abfragegrenze beim Beginn: neuer Versuch in 30 min
  let x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT });
  x.stoere(/zoneStates/, { status: 429 }, 1); await x.bis(N1);
  eq("Abfragegrenze zu Beginn der Nacht: nichts gesenkt, neuer Versuch in 30 min", [x.befehle, x.sp.wecker], [[], N1 + 30 * MIN]);
  await x.bis(N1 + 30 * MIN);
  eq("… dann gesenkt", x.befehle.splice(0), ["1 18 TIMER 28500", "2 18 TIMER 28500"]);
  // Abfragegrenze beim Erneuern eines Timers: dieser Raum in 30 min erneut
  const W0 = T("2026-12-09T08:00:00Z");
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 20 * STD } });
  await x.bis(W0); x.befehle.splice(0);
  x.stoere(/^PUT .*zones\/1\/overlay/, { status: 429 }, 1); await x.bis(W0 + 11 * STD);
  eq("Abfragegrenze beim Erneuern: die übrigen erneuert, neuer Versuch in 30 min", [x.befehle.splice(0), x.sp.wecker], [["2 18 TIMER 33300", "3 18 TIMER 33300"], W0 + 11 * STD + 30 * MIN]);
  await x.bis(W0 + 11 * STD + 30 * MIN);
  eq("… dann auch Raum 1", [x.befehle.splice(0), x.sp.wecker], [["1 18 TIMER 31500"], W0 + 20 * STD]);
  await x.bis(W0 + 20 * STD);
  eq("… Ende", x.befehle.splice(0), ["1 frei", "2 24 MANUAL", "3 frei"]);
  // tados eigener Fenstermodus, wenn die Erneuerung fällig ist: wie wartende Räume alle 15 min nachsehen (nicht jede Minute)
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 2 * TAG } });
  await x.bis(W0 + 11 * STD - MIN); x.befehle.splice(0); x.t.raum[1].modus = uhr;
  const n = x.seit(); await x.bis(W0 + 11 * STD + 40 * MIN);
  eq("Fenstermodus zur Erneuerung: die übrigen erneuert, Raum 1 nur alle 15 min nachgesehen", [x.befehle.splice(0), n().filter(a => a.endsWith("zoneStates")).length, x.sp.wecker], [["2 18 TIMER 43200", "3 18 TIMER 43200"], 3, W0 + 11 * STD + 45 * MIN]);
  delete x.t.raum[1].modus; await x.bis(W0 + 11 * STD + 45 * MIN);
  eq("… nach dem Fenstermodus erneuert", x.befehle.splice(0), ["1 18 TIMER 43200"]);
  // Ankunft nach mehrtägiger Abwesenheit, tado einmal gestört: neuer Versuch in 5 min (die 2 Tage zählen ab der Fälligkeit)
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 + 3 * TAG - MIN); x.befehle.splice(0); const p0 = protokoll.length;
  x.stoere(/zoneStates/, { status: 502 }, 1); await x.bis(W0 + 3 * TAG);
  eq("Ankunft nach 3 Tagen, tado gestört: nicht aufgegeben, neuer Versuch in 5 min", [x.befehle, x.sp.wecker, protokoll.slice(p0).some(z => z.includes("aufgegeben"))], [[], W0 + 3 * TAG + 5 * MIN, false]);
  await x.bis(W0 + 3 * TAG + 5 * MIN);
  eq("… dann alle zurück (von Hand gesetzte Temperatur wiederhergestellt)", x.befehle.splice(0), ["1 frei", "2 24 MANUAL", "3 frei"]);
  // Abfragegrenze rund um die Erneuerung, bis tados Timer abläuft: letzter Versuch 2 min vor Ablauf; danach ist der Raum nicht
  // „fremd geändert“, sondern wird wieder gesenkt – die gemerkte Einstellung bleibt und kommt bei Ankunft zurück
  const grenze = () => x.stoere(/^(GET|PUT) \/homes/, { status: 429 });
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 + 11 * STD - MIN); x.befehle.splice(0); grenze();
  await x.bis(W0 + 11 * STD);
  eq("Abfragegrenze bei der Erneuerung: neuer Versuch in 30 min", [x.befehle, x.sp.wecker], [[], W0 + 11 * STD + 30 * MIN]);
  await x.bis(W0 + 11 * STD + 30 * MIN);
  eq("… noch einmal 2 min vor Ablauf des Timers", x.sp.wecker, W0 + 12 * STD - 2 * MIN);
  await x.bis(W0 + 12 * STD - 2 * MIN);
  eq("… danach wieder in 30 min", x.sp.wecker, W0 + 12 * STD + 28 * MIN);
  x.heil(); await x.bis(W0 + 12 * STD + 28 * MIN);
  eq("Timer abgelaufen, tado wieder da: alle Räume wieder gesenkt (keine „fremde Änderung“)", [x.befehle.splice(0), Object.values(x.sp.m.get("ab").r).filter(y => y.nie).length], [["1 18 TIMER 43200", "2 18 TIMER 43200", "3 18 TIMER 43200"], 0]);
  await x.bis(W0 + 3 * TAG);
  eq("… bei Ankunft zurück, von Hand gesetzte Temperatur wiederhergestellt", x.befehle.splice(0).slice(-3), ["1 frei", "2 24 MANUAL", "3 frei"]);
  // nur das Erneuern scheitert (Lesen geht): ebenso ein letzter Versuch 2 min vor Ablauf, danach wieder gesenkt
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 + 11 * STD - MIN); x.befehle.splice(0); x.stoere(/^PUT .*zones\/1\/overlay/, { status: 429 });
  await x.bis(W0 + 11 * STD + 30 * MIN);
  eq("Erneuern von Raum 1 scheitert zweimal: die übrigen erneuert, letzter Versuch 2 min vor Ablauf", [x.befehle.splice(0), x.sp.wecker], [["2 18 TIMER 43200", "3 18 TIMER 43200"], W0 + 12 * STD - 2 * MIN]);
  await x.bis(W0 + 12 * STD - 2 * MIN); x.heil();
  eq("… danach in 30 min", x.sp.wecker, W0 + 12 * STD + 28 * MIN);
  await x.bis(W0 + 12 * STD + 28 * MIN);
  eq("… Raum 1 wieder gesenkt", x.befehle.splice(0), ["1 18 TIMER 43200"]);
  // abgelaufen, und der Zeitplan steht gerade nicht über 18 °C: ruht bis zum nächsten Wechsel des Zeitplans, dann gesenkt
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 + 11 * STD - MIN); x.befehle.splice(0); grenze();
  await x.bis(W0 + 12 * STD); x.t.raum[1].plan = 17; x.t.raum[1].wechsel = { t: W0 + 16 * STD, c: 21 };
  x.t.raum[2].plan = 17;   // Raum 2 (vorher von Hand 24 °C) nach Ablauf nach Zeitplan 17 °C, ohne Wechsel
  x.heil(); await x.bis(W0 + 12 * STD + 28 * MIN);
  eq("abgelaufen, Zeitplan 17 °C: Raum 1 und 2 ruhen (Raum 1 bis zum Wechsel, Raum 2 höchstens 12 h), Raum 3 gesenkt",
    [x.befehle.splice(0), x.sp.m.get("ab").r[1].ruht, x.sp.m.get("ab").r[2].ruht, x.sp.wecker], [["3 18 TIMER 43200"], W0 + 16 * STD + 2 * MIN, W0 + 24 * STD + 28 * MIN, W0 + 16 * STD + 2 * MIN]);
  let ab = x.seit(); await x.bis(W0 + 16 * STD + 2 * MIN);
  eq("… Raum 1 zum Wechsel gesenkt (dazwischen keine Abfrage)", [x.befehle.splice(0), x.sp.m.get("ab").r[1].ruht, ab().filter(q => q.endsWith("zoneStates")).length], [["1 18 TIMER 43200"], undefined, 1]);
  await x.bis(W0 + 3 * TAG);
  eq("… bei Ankunft: Raum 2 bekommt seine 24 °C (ruhte nach Zeitplan)", x.befehle.splice(0).slice(-3), ["1 frei", "2 24 MANUAL", "3 frei"]);
  // ruhender Raum, dann in der tado-App gestellt: in Ruhe, ruht entfällt (kein Durchgang jede Minute)
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 + 11 * STD - MIN); grenze(); await x.bis(W0 + 12 * STD); x.t.raum[1].plan = 17; x.t.raum[1].wechsel = { t: W0 + 16 * STD, c: 21 };
  x.heil(); await x.bis(W0 + 14 * STD); x.befehle.splice(0); x.t.raum[1].ov = hand(25);
  ab = x.seit(); await x.bis(W0 + 18 * STD);
  eq("ruhender Raum in der tado-App gestellt: in Ruhe, ruht weg, nur eine Abfrage in 4 h", [x.befehle, x.sp.m.get("ab").r[1].nie, x.sp.m.get("ab").r[1].ruht, ab().filter(q => q.endsWith("zoneStates")).length], [[], 1, undefined, 1]);
  // Wiederabsenken kommt an, die Antwort nicht: ruht entfällt, der nächste Durchgang erneuert den Timer (kein Durchgang jede Minute)
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 + 11 * STD - MIN); grenze(); await x.bis(W0 + 12 * STD); x.t.raum[1].plan = 17; x.t.raum[1].wechsel = { t: W0 + 16 * STD, c: 21 };
  x.heil(); await x.bis(W0 + 14 * STD); x.befehle.splice(0); x.stoere(/^PUT .*zones\/1\/overlay/, { danach: true }, 1);
  ab = x.seit(); await x.bis(W0 + 18 * STD);
  eq("Wiederabsenken ohne Antwort: in 5 min tados Timer übernommen (kein zweites Mal gestellt), danach Ruhe",
    [x.befehle, x.sp.m.get("ab").r[1].ruht, x.sp.m.get("ab").r[1].ende, ab().filter(q => q.endsWith("zoneStates")).length, x.sp.wecker], [["1 18 TIMER 43200"], undefined, W0 + 28 * STD + 2 * MIN, 2, W0 + 23 * STD + 28 * MIN]);
  // Wiederabsenken an der Abfragegrenze gescheitert, Ankunft vor dem nächsten Versuch: die gemerkte Einstellung kommt trotzdem
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 16 * STD + 20 * MIN } });
  await x.bis(W0 + 11 * STD - MIN); grenze(); await x.bis(W0 + 12 * STD); x.t.raum[2].plan = 17; x.t.raum[2].wechsel = { t: W0 + 16 * STD, c: 23 };
  x.heil(); await x.bis(W0 + 14 * STD); x.befehle.splice(0); x.stoere(/^PUT .*zones\/2\/overlay/, { status: 429 }, 1);
  await x.bis(W0 + 16 * STD + 2 * MIN);
  eq("Wiederabsenken scheitert (Abfragegrenze): ruht bleibt", [x.befehle.splice(0), x.sp.m.get("ab").r[2].ruht], [[], W0 + 16 * STD + 2 * MIN]);
  await x.bis(W0 + 16 * STD + 20 * MIN);
  eq("… Ankunft vor dem nächsten Versuch: Raum 2 bekommt seine 24 °C", x.befehle.splice(0), ["1 frei", "2 24 MANUAL", "3 frei"]);
  // Ankunft, nachdem tados Timer abgelaufen ist, ohne dass ein Durchgang es sah: die gemerkte Einstellung kommt trotzdem
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 12 * STD + 10 * MIN } });
  await x.bis(W0 + 11 * STD - MIN); grenze(); await x.bis(W0 + 12 * STD + 5 * MIN); x.heil(); x.befehle.splice(0);
  await x.bis(W0 + 12 * STD + 10 * MIN);
  eq("Ankunft nach abgelaufenem Timer: von Hand gesetzte Temperatur wiederhergestellt", x.befehle.splice(0), ["2 24 MANUAL"]);
  // tados Fenstermodus zum Zeitpunkt, an dem der Raum ruht: alle 15 min nachsehen (nicht jede Minute)
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 + 11 * STD - MIN); grenze(); await x.bis(W0 + 12 * STD); x.t.raum[1].plan = 17; x.t.raum[1].wechsel = { t: W0 + 16 * STD, c: 21 };
  x.heil(); await x.bis(W0 + 16 * STD - 5 * MIN); x.befehle.splice(0); x.t.raum[1].modus = uhr;
  ab = x.seit(); await x.bis(W0 + 16 * STD + 40 * MIN);
  eq("Fenstermodus, als der Raum ruhen sollte: nur alle 15 min nachgesehen", [x.befehle, ab().filter(q => q.endsWith("zoneStates")).length], [[], 3]);
  delete x.t.raum[1].modus; await x.bis(W0 + 16 * STD + 50 * MIN);
  eq("… danach gesenkt", x.befehle.splice(0), ["1 18 TIMER 43200"]);
  // in der tado-App „zurück auf Zeitplan“, lange vor Ablauf des Timers: der Abruf der Seite merkt es – auch eine gescheiterte
  // Erneuerung senkt dann nicht wieder ab
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 + 2 * STD); x.befehle.splice(0); x.t.raum[1].ov = null; await ruf("/status");
  eq("Abruf sieht den fehlenden Timer: als fremde Änderung gemerkt", x.sp.m.get("ab").r[1].nie, 1);
  await x.bis(W0 + 11 * STD - MIN); grenze(); await x.bis(W0 + 12 * STD); x.heil(); await x.bis(W0 + 12 * STD + 30 * MIN);
  eq("… nach gescheiterter Erneuerung nicht wieder abgesenkt", x.befehle.splice(0), ["2 18 TIMER 43200", "3 18 TIMER 43200"]);
  // zeigt tado einen eben gesetzten Timer noch nicht, gilt das in den ersten 2 min nicht als fremde Änderung
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0); x.t.raum[1].ov = null; uhr = W0 + MIN; await ruf("/status");
  eq("tado zieht nach: kurz nach dem Schreiben nicht fremd", x.sp.m.get("ab").r[1].nie, undefined);
  uhr = W0 + 4 * MIN; await ruf("/status");
  eq("… fehlt er später, gilt es als fremde Änderung", x.sp.m.get("ab").r[1].nie, 1);
  // ein eben gesetzter Timer gilt nicht als fremd, nur weil der Abruf älter ist (Stand vor dem Schreiben)
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 - MIN); const tor = x.halte(/zoneStates/); const st = anfrage("/status"); await tor.da;
  uhr = W0; await x.objekt.alarm(); tor.los(); await st;
  eq("Abruf, der vor dem Absenken las: nichts als fremd gemerkt", [x.befehle.splice(0), Object.values(x.sp.m.get("ab").r).filter(y => y.nie).length], [["1 18 TIMER 43200", "2 18 TIMER 43200", "3 18 TIMER 43200"], 0]);
  // abgelaufen, und inzwischen in der tado-App gestellt: das gilt als fremde Änderung (in Ruhe lassen)
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0 + 11 * STD - MIN); x.befehle.splice(0); grenze();
  await x.bis(W0 + 12 * STD + 10 * MIN); x.t.raum[1].ov = hand(25);
  x.heil(); await x.bis(W0 + 12 * STD + 28 * MIN);
  eq("abgelaufen, in der tado-App auf 25 °C: Raum 1 in Ruhe", [x.befehle.splice(0), x.sp.m.get("ab").r[1].nie], [["2 18 TIMER 43200", "3 18 TIMER 43200"], 1]);
  await x.bis(W0 + 3 * TAG);
  eq("… bei Ankunft bleibt Raum 1, wie er gestellt wurde", [x.befehle.splice(0).slice(-2), raum(await ruf("/status"), 1).soll], [["2 24 MANUAL", "3 frei"], 25]);
  // Neuanmeldung: dasselbe Zuhause behält ausgenommene Räume und Frühdienst-Zeiten, ein anderes verwirft sie
  const F = T("2026-12-09T03:40:00Z"), neu = async () => { await ruf("/login/start", {}); x.t.login = "ok"; if (!(await ruf("/login/poll", {})).fertig) throw new Error("Neuverbinden gescheitert"); };
  x = await nachtWelt(); await ruf("/automatik", { nacht: NACHT }); await ruf("/nacht/frueh", { zeiten: [F] });
  await neu(); let a = await automatik();
  eq("neu angemeldet, dasselbe Zuhause: alles bleibt", [a.nacht, a.naechste], [NACHT, { art: "nacht", von: N1, bis: F, frueh: true }]);
  x.t.heim = 4712; x.t.zonen = [{ id: 7, name: "Arbeitszimmer", type: "HEATING" }]; x.t.raum = { 7: { plan: 20, ist: 19.5, feuchte: 40, leistung: 10 } };
  await ruf("/automatik", { weg: { von: N2, bis: N2 + STD } });
  await neu(); a = await automatik();
  eq("anderes Zuhause: ausgenommene Räume und Frühdienst-Zeiten verworfen, der Rest bleibt", [a.nacht, a.naechste, a.weg], [{ ...NACHT, ohne: [] }, { art: "nacht", von: N1, bis: E1 }, { von: N2, bis: N2 + STD }]);
  await x.bis(N1);
  eq("… die Nacht im neuen Zuhause", x.befehle.splice(0), ["7 18 TIMER 30300"]);
  // Zugang verloren und neu verbunden (dasselbe Zuhause) mitten in einer Abwesenheit: der Absenk-Stand bleibt
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0); x.befehle.splice(0);
  x.t.refresh = "ungueltig"; uhr = W0 + STD;
  eq("Zugang verloren in der Abwesenheit", (await anfrage("/status")).status, 409);
  uhr = W0 + 3 * STD; await neu();
  eq("… neu verbunden, dasselbe Zuhause: die Räume gelten weiter als abgesenkt", (await ruf("/status")).raeume.map(r => r.ab), [true, true, true, false]);
  await x.bis(W0 + 3 * TAG - MIN); x.befehle.splice(0);
  eq("… und bleiben es bis zur Ankunft (Timer weiter erneuert)", (await ruf("/status")).raeume.map(r => r.ab), [true, true, true, false]);
  await x.bis(W0 + 3 * TAG);
  eq("… bei Ankunft zurück, von Hand gesetzte Temperatur wiederhergestellt", x.befehle.splice(0), ["1 frei", "2 24 MANUAL", "3 frei"]);
  // anderes Zuhause mitten in einer Abwesenheit: der alte Absenk-Stand ist verworfen, das neue Zuhause wird gesenkt
  x = await nachtWelt(); await ruf("/automatik", { weg: { von: W0, bis: W0 + 3 * TAG } });
  await x.bis(W0); x.befehle.splice(0); uhr = W0 + STD;
  x.t.heim = 4712; x.t.zonen = [{ id: 7, name: "Arbeitszimmer", type: "HEATING" }]; x.t.raum = { 7: { plan: 20, ist: 19.5, feuchte: 40, leistung: 10 } };
  await neu(); await ruf("/status");
  eq("anderes Zuhause in der Abwesenheit: alter Stand verworfen, der Raum des neuen Zuhauses gesenkt", [x.befehle.splice(0), Object.keys(x.sp.m.get("ab").r)], [["7 18 TIMER 43200"], ["7"]]);
});

// ---------- Datenschutz und Schluss: was über alle Abschnitte hinweg gelten muss
await teil("Datenschutz", async () => {
  const drin = (liste, was) => liste.some(z => [...was].some(g => z.includes(g)));
  eq("Schlüssel wurden ausgegeben und Antworten gesammelt (die Prüfung unten ist nicht leer)", [geheim.size > 100, antworten.length > 1000, hinaus.length > 1000, protokoll.length > 0], [true, true, true, true]);
  eq("keine Antwort enthält Passwort, Schlüssel, Gerätecode oder Kontodaten", drin(antworten, geheim), false);
  eq("keine Meldung des Dienstes enthält Passwort, Schlüssel, Gerätecode oder Kontodaten", drin(protokoll, geheim), false);
  eq("keine Meldung des Dienstes enthält eine Uhrzeit oder ein Datum", protokoll.filter(z => /\b\d{1,2}:\d{2}\b|\d{4}-\d{2}-\d{2}/.test(z)), []);
  eq("keine Meldung des Dienstes enthält eine Adresse", protokoll.some(z => /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|2001:db8/i.test(z)), false);
  eq("Anfragen nach außen nur an tado, nur über https", [...new Set(hinaus.map(h => new URL(h.url).origin))].sort(), ["https://login.tado.com", "https://my.tado.com"]);
  eq("nach außen gehen nur Zugangsschlüssel und Inhaltstyp als Kopfzeilen", [...new Set(hinaus.flatMap(h => Object.keys(h.kopf)))].sort(), ["Authorization", "Content-Type"]);
  eq("das Passwort der Seite geht nie an tado", hinaus.some(h => [PASS, "passwort-2"].some(p => (h.url + JSON.stringify(h.kopf) + (h.koerper || "")).includes(p))), false);
  eq("jeder Aufruf bei tado hat ein Zeitlimit von 15 s", [ohneFrist, [...new Set(fristen)]], [0, [15000]]);
  eq("keine unerwartete Anfrage nach außen", unerwartet, 0);
});
} finally {
  globalThis.Date = EchtDate; globalThis.fetch = echtFetch; AbortSignal.timeout = echtFrist; KANAELE.forEach((k, i) => { console[k] = echtKonsole[i]; });
}

console.log(`${ok} Prüfungen in Ordnung, ${fehl} fehlgeschlagen`); process.exit(fehl ? 1 : 0);
