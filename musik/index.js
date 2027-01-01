// Katzingers Castle – Musik (Sonos): was gerade läuft, für die Anzeige auf der Seite, dazu Pause / weiter / Lautstärke,
// Zufall / Wiederholen / Spulen und Räume (wählen, zusammenschalten, Lautstärke je Raum). Solange die Seite offen ist, hält sie eine
// Verbindung (WebSocket) hierher: Ändert sich etwas, bekommt sie den neuen Stand sofort geschickt.
// Eigener Cloudflare-Dienst; die Seite fragt ihn mit dem Licht-Passwort ab (Kopfzeile X-Castle-Pass). Das Passwort prüft der
// Licht-Dienst selbst (Bindung LICHT an seinen Speicher-Dienst, Weg /check): LICHT_PASS liegt nur dort, Fehlversuche zählen
// dort gemeinsam mit denen am Licht.
// Der Sonos-Zugang entsteht über die Seite („Mit Sonos verbinden“ → Anmeldung bei Sonos → Rücksprung hierher) und liegt nur
// im Speicher dieses Dienstes (Durable Object) – nie im Projekt, nie in Protokollen. Titel und Raumnamen werden nur
// durchgereicht und nicht aufbewahrt. Kein Zeitgeber: Sonos wird nur gefragt, wenn die Seite fragt – oder wenn Sonos selbst eine
// Änderung meldet (POST /ereignis, gilt nur mit der Unterschrift von Sonos). Einzelheiten: kern.js.
import { DurableObject } from "cloudflare:workers";
import { Musik, ereignisLesen } from "./kern.js";

const ORIGINS = ["https://sisko2891.github.io"];
const MAX_KOERPER = 512;        // Obergrenze für den Körper einer Anfrage (Byte)
const PASS_GUT_MS = 5 * 60e3;   // ein eben geprüftes Passwort gilt so lange ohne neue Rückfrage beim Licht-Dienst
const KARTE_MS = 30e3;          // so lange gilt die einmalige Eintrittskarte für die Verbindung der Seite
const HOERER_MAX = 12, HOERER_STILL_MS = 150e3;   // so viele Seiten zugleich; wer so lange nicht „ping“ sagt (alle 30 s), ist weg

async function kurzLesen(req, max) {
  if (!req.body) return "";
  const leser = req.body.getReader(), teile = [];
  let n = 0;
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await leser.cancel(); } catch {} return null; }
    teile.push(value);
  }
  const alles = new Uint8Array(n);
  let o = 0;
  for (const t of teile) { alles.set(t, o); o += t.byteLength; }
  return new TextDecoder().decode(alles);
}
function cors(req) {
  const o = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  };
}
const json = (req, status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...cors(req) } });
const escH = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const page = (title, text) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escH(title)}</title>` +
  `<body style="font:17px system-ui;background:#0f1b2d;color:#f4f6fa;display:grid;place-items:center;min-height:90vh;text-align:center;padding:20px">` +
  `<div><h1 style="font-size:1.3rem">${escH(title)}</h1><p>${escH(text)}</p></div></body>`,
  { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
const stub = env => env.MUSIK.get(env.MUSIK.idFromName("musik"));

// Passwort beim Licht-Dienst prüfen (dort liegt LICHT_PASS, dort zählt die Bremse für Fehlversuche). null = in Ordnung.
// Die Seite fragt alle paar Sekunden: Ein eben als richtig bestätigtes Passwort gilt deshalb 5 min ohne neue Rückfrage
// (gemerkt wird nur sein Fingerabdruck mit einem Zufallswert dieser Laufzeit, nie das Passwort). Falsche Passwörter gehen
// immer an den Licht-Dienst; ein Passwortwechsel greift hier spätestens nach 5 min.
let salz = null, passGut = { h: "", bis: 0 };
async function abdruck(p) {
  if (!salz) salz = crypto.getRandomValues(new Uint8Array(16));   // erst bei der ersten Anfrage (beim Laden des Dienstes ist Zufall nicht erlaubt)
  const t = new TextEncoder().encode(p), b = new Uint8Array(salz.length + t.length);
  b.set(salz); b.set(t, salz.length);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function passwortPruefen(req, env) {
  const h0 = await abdruck(req.headers.get("X-Castle-Pass") || "");
  if (passGut.h === h0 && passGut.bis > Date.now()) return null;
  const h = new Headers();
  for (const k of ["X-Castle-Pass", "X-Castle-Geraet", "CF-Connecting-IP"]) { const v = req.headers.get(k); if (v) h.set(k, v); }
  let r, d;
  try {
    r = await env.LICHT.get(env.LICHT.idFromName("licht")).fetch("https://licht.intern/check", { headers: h });
    d = await r.json().catch(() => ({}));
  } catch { r = null; }
  if (r && r.status === 200) { passGut = { h: h0, bis: Date.now() + PASS_GUT_MS }; return null; }
  if (passGut.h === h0) passGut = { h: "", bis: 0 };
  if (r && r.status === 401) return { status: 401, body: { error: "Passwort falsch", ...(Number.isFinite(d?.rest) ? { rest: d.rest } : {}) } };
  if (r && r.status === 429) return { status: 429, body: { error: "gesperrt", ...(Number.isFinite(d?.bis) ? { bis: d.bis } : {}) } };
  return { status: 503, body: { error: "Passwortprüfung gerade nicht möglich" } };
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    const url = new URL(req.url);
    // Rücksprung von Sonos: ohne Passwort, gilt nur mit der einmaligen Kennung aus dem Anmelde-Link (Form wird hier schon
    // geprüft – Unsinn weckt den Speicher-Dienst nicht)
    if (url.pathname === "/callback") {
      const st = url.searchParams.get("state") || "", code = url.searchParams.get("code") || "";
      if (req.method !== "GET" || !/^[0-9a-f-]{36}$/.test(st) || code.length > 400)
        return page("Anmeldung abgelaufen", "Bitte auf der Seite erneut „Mit Sonos verbinden“ tippen.");
      return stub(env).fetch(req);
    }
    // Ereignis von Sonos (README „Musik“): ohne Passwort, gilt nur mit richtiger Unterschrift – geprüft, bevor der Speicher-Dienst
    // geweckt wird. Der Inhalt bleibt ungelesen (er ist nicht unterschrieben). GET: nur ein Lebenszeichen für die Anmeldung der Adresse.
    if (url.pathname === "/ereignis" || url.pathname.startsWith("/ereignis/")) {
      try { await req.body?.cancel(); } catch {}
      if (req.method === "GET" || req.method === "HEAD") return new Response(null, { status: 200 });
      const e = req.method === "POST" ? await ereignisLesen(req.headers, env) : null;
      if (!e) return new Response(null, { status: 403 });
      return stub(env).fetch("https://musik.intern/ereignis", { method: "POST", headers: { "X-Art": e.art, "X-Ziel": e.ziel } });
    }
    // Verbindung der Seite: Ein Browser kann dabei kein Passwort mitschicken – sie gilt nur von der Seite aus und mit der einmaligen
    // Karte, die es kurz vorher gegen das Passwort gab (POST /live)
    if (url.pathname === "/live" && (req.headers.get("Upgrade") || "").toLowerCase() === "websocket") {
      if (!ORIGINS.includes(req.headers.get("Origin") || "") || !/^[0-9a-f-]{36}$/.test(url.searchParams.get("karte") || "")) return new Response(null, { status: 403 });
      return stub(env).fetch(req);
    }
    // Anfragen ganz ohne Passwort sofort abweisen – sie wecken keinen Speicher-Dienst
    if (!req.headers.get("X-Castle-Pass")) return json(req, 401, { error: "Passwort fehlt" });
    const roh = req.method === "POST" ? req.headers.get("Content-Length") : null;
    if (roh !== null && roh !== "" && !(Number(roh) >= 0 && Number(roh) <= MAX_KOERPER)) return json(req, 413, { error: "zu groß" });
    const p = await passwortPruefen(req, env);
    if (p) return json(req, p.status, p.body);
    return stub(env).fetch(req);
  },
};

export class MusikState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.karten = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));   // beantwortet Cloudflare selbst, der Dienst schläft dabei weiter
    this.k = new Musik({ speicher: ctx.storage, env, bis: p => ctx.waitUntil(p), hoerer: {
      zahl: () => this.hoerer().length,
      senden: t => { for (const w of this.hoerer()) try { w.send(t); } catch {} },
    } });
  }
  // Seiten mit lebender Verbindung (ein Tablet, dem das WLAN wegbrach, meldet sich nicht ab – sein „ping“ bleibt aus)
  hoerer() {
    const now = Date.now();
    return this.ctx.getWebSockets().filter(w => now - Math.max(this.ctx.getWebSocketAutoResponseTimestamp(w)?.getTime() || 0, w.deserializeAttachment()?.seit || 0) < HOERER_STILL_MS);
  }
  karte() {
    const now = Date.now(), k = crypto.randomUUID();
    for (const [x, bis] of this.karten) if (bis < now) this.karten.delete(x);
    this.karten.set(k, now + KARTE_MS);
    return { karte: k };
  }
  verbindung(karte) {
    const bis = this.karten.get(karte) || 0;
    this.karten.delete(karte);
    if (bis < Date.now()) return new Response(null, { status: 403 });
    const da = new Set(this.hoerer());
    for (const w of this.ctx.getWebSockets()) if (!da.has(w)) try { w.close(1001, "still"); } catch {}
    if (da.size >= HOERER_MAX) return new Response(null, { status: 429 });
    const [seite, hier] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(hier);
    hier.serializeAttachment({ seit: Date.now() });
    return new Response(null, { status: 101, webSocket: seite });
  }
  webSocketMessage() {}   // die Seite hört nur zu (Befehle kommen über POST /befehl)
  webSocketClose(w, code) { try { w.close(code >= 3000 && code < 5000 ? code : 1000, ""); } catch {} }
  webSocketError() {}
  // erreichbar nur über fetch() oben – das Passwort ist dort schon geprüft (Ausnahmen: /callback, /ereignis, Verbindung /live, siehe dort)
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/callback") {
      try { const [t, x] = await this.k.rueck(url); return page(t, x); }
      catch { return page("Verbindung fehlgeschlagen", "Bitte später noch einmal versuchen."); }
    }
    if (url.pathname === "/ereignis") {   // sofort antworten (Sonos wartet höchstens 1 s), nachgesehen wird danach. 410: Abo fallen lassen
      let gut = true;
      try { gut = await this.k.ereignis(req.headers.get("X-Art") || "", req.headers.get("X-Ziel") || ""); } catch {}
      return new Response(null, { status: gut ? 200 : 410 });
    }
    if (url.pathname === "/live" && req.method === "GET") return this.verbindung(url.searchParams.get("karte") || "");
    try {
      let roh = null;
      if (req.method === "POST") {
        const txt = await kurzLesen(req, MAX_KOERPER);
        if (txt === null) return json(req, 413, { error: "zu groß" });
        try { roh = txt ? JSON.parse(txt) : null; } catch { roh = null; }
      }
      const body = roh && typeof roh === "object" && !Array.isArray(roh) ? roh : {};
      const nurPost = fn => (req.method === "POST" ? fn() : Promise.reject(Object.assign(new Error("nur POST"), { code: 405 })));
      switch (url.pathname) {
        case "/status": return json(req, 200, await this.k.status());
        case "/raeume": return json(req, 200, await this.k.raeume());
        case "/befehl": return json(req, 200, await nurPost(() => this.k.befehl(body)));
        case "/live": return json(req, 200, await nurPost(async () => { await this.k.zuhoeren(body.neu === true); return this.karte(); }));
        case "/verbinden": return json(req, 200, await nurPost(() => this.k.verbinden(url.origin)));
        case "/trennen": return json(req, 200, await nurPost(() => this.k.trennen()));
        case "/bild": {
          const b = await this.k.bild(url.searchParams.get("h") || "");
          return new Response(b.daten, { status: 200, headers: { "Content-Type": b.art, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", ...cors(req) } });
        }
        default: return json(req, 404, { error: "unbekannt" });
      }
    } catch (e) {
      // Unerwartetes: keine rohe Laufzeit-Meldung nach außen
      if (!(Number.isInteger(e.code) && e.code >= 400 && e.code <= 599)) return json(req, 502, { error: "Sonos nicht erreichbar" });
      return json(req, e.code, { error: e.message || "Fehler" });
    }
  }
}
