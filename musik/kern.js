// Katzingers Castle – Musik: der Kern des Dienstes (Sonos über die Sonos-Cloud, „Control API“), ohne Cloudflare-Teile –
// Speicher, Netz und Uhr kommen von außen (index.js im Betrieb, pruefen.mjs in der Prüfung mit erfundenen Daten).
// Sonos wird gefragt, wenn die Seite fragt (kein Zeitgeber) – in Ruhe nach der Gruppenliste, beim Spielen nach Zustand und
// Position, seltener nach Titelangaben und Lautstärke – und sobald Sonos selbst eine Änderung meldet („Ereignisse“, nur
// solange eine Seite zuhört). Ändert sich etwas, bekommen alle zuhörenden Seiten den neuen Stand geschickt (verteilen).
export const SONOS_LOGIN = "https://api.sonos.com/login/v3/oauth";
export const SONOS_API = "https://api.ws.sonos.com/control/api/v1";

const WEB_ZEIT = 8e3;
// So alt darf ein Stand sein, bis Sonos wieder gefragt wird (ms) – [üblich · wenn Sonos Änderungen selbst meldet · wenn das
// Tageskontingent knapp wird]. ruhe: Gruppenliste, solange nichts spielt · gruppen: dieselbe, während etwas spielt · spiel: Zustand
// und Stelle im Titel · meta: Titelangaben (früher, sobald der Titel laut Uhr zu Ende ist oder die Stelle springt) · laut:
// Lautstärke der Gruppe · raum: je Raum (früher, sobald sich die der Gruppe ändert) · wert: so lange genügt eine gelesene
// Lautstärke als Ausgangswert für den nächsten Schritt
const ALTER = { ruhe: [6e3, 25e3, 30e3], gruppen: [30e3, 25e3, 60e3], spiel: [4e3, 25e3, 15e3], meta: [15e3, 25e3, 30e3], laut: [10e3, 25e3, 60e3], raum: [60e3, 600e3, 600e3], wert: [3e3, 60e3, 3e3] };
// Sonos nimmt je Konto höchstens 20.000 Anfragen am Tag (UTC) an: ab TAG_KNAPP sparsam. Gezählt wird als Stichprobe (jede 25. zählt
// 25-fach) – so stimmt die Zahl auch, wenn der Dienst zwischendurch aus dem Arbeitsspeicher fällt, und der Speicher bleibt geschont
const TAG_KNAPP = 15e3, TAG_PROBE = 25;
const SPRUNG_MS = 2500;    // weicht die Stelle im Titel stärker von der erwarteten ab: anderer Titel oder gespult
const TV_MS = 30e3;        // Gruppe mit Fernsehton: so oft nachsehen, ob dort inzwischen Musik läuft (eine Anfrage)
const SITZUNG_NEU = 60e3;  // länger als das pausiert oder still: der nächste Start zählt als neuer Start („seit“)
const SITZUNG_LUECKE = 6 * 60e3;   // zuletzt spielte es, und seither sah niemand nach: so lange gilt es als dasselbe Hören
const SITZUNG_SICHERN = 20e3;
const PAUSE_ZEIGEN = 12 * 3600e3;  // so lange gilt „pausiert“ nach dem letzten Spielen; danach „aus“
const BREMSE_MIN = 60e3, BREMSE_MAX = 10 * 60e3;   // Sonos bremst (429): 1 min Pause, dann doppelt so lange, höchstens 10 min
const ALT_OK = [30e3, 180e3, 120e3];   // bei einem Aussetzer so lange den letzten Stand weiter ausgeben (wie ALTER)
const PAUSE_OK = 15 * 60e3;        // … „pausiert“ länger als jede Bremse: Dort ändert sich von allein nichts
const PAUSE_WEG = 2 * 60e3;        // nennt Sonos das Pausierte auf einmal still oder gar nicht mehr: erst nach dieser Zeit „aus“
const BILD_MAX = 2e6, BILD_ARTEN = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const LAUT_HOCH = 20;      // Lautstärke: je Befehl höchstens so viel hinauf (kein Sprung auf 100) – die Seite fragt weiter, bis ihr Wert erreicht ist
const SPRUENGE = 10;       // höchstens so viele Titel je Befehl weiter oder zurück
const WAHL_MS = 10 * 60e3; // ein von Hand gewählter Raum geht so lange vor (danach wieder: was spielt)
const LISTE_KURZ = 3e3;    // für Räume und Befehle darf die Gruppenliste höchstens so alt sein
const RAUM_MAX = 16, RAUM_FRISCH = 8e3;   // fragt die Seite ausdrücklich nach den Räumen, ist die Lautstärke höchstens so alt
// Ereignisse: Sonos ruft die Adresse /ereignis auf, sobald sich etwas ändert (README „Musik“, Schritt 5)
const ABO_NEU = 20 * 3600e3;      // ein Abo lebt bei Sonos höchstens 3 Tage
const ABO_PAUSE = 10 * 60e3;      // abgelehnt (keine Adresse hinterlegt) oder Fehler: so lange kein neuer Versuch – beim Öffnen einer Seite schon nach 1 min
const ANSTOSS_MS = 120;           // kurz sammeln: ein Titelwechsel kommt als mehrere Ereignisse
const WISCHT_MS = 900;            // mitten in einer Folge von Lautstärke-Befehlen nicht nachfragen
const ABO_ARTEN = ["groups", "global", "playback", "playbackMetadata", "groupVolume", "playerVolume"];
const TEXT_MAX = 160;

export const err = (msg, code, extra) => Object.assign(new Error(msg), { code, ...(extra ? { extra } : {}) });

// Fremder Text (Titel, Namen): nur druckbare Zeichen, begrenzte Länge – die Seite maskiert ihn zusätzlich
export function text(v, max = TEXT_MAX) {
  if (typeof v !== "string") return "";
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2066-\u2069\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}
export function zustand(s) {
  if (s === "PLAYBACK_STATE_PLAYING" || s === "PLAYBACK_STATE_BUFFERING") return "spielt";
  if (s === "PLAYBACK_STATE_PAUSED") return "pause";
  return "aus";
}
// Bild-Adresse: nur https zu einem öffentlichen Namen (keine IP, kein Zugang in der Adresse, kein eigener Port). Bilder, die
// nur der Lautsprecher im Heimnetz ausliefert (http://192.168…:1400/getaa…), erreicht der Dienst nicht – dann ohne Bild.
export function bildAdresse(u) {
  if (typeof u !== "string" || u.length > 600) return "";
  let x; try { x = new URL(u); } catch { return ""; }
  if (x.protocol !== "https:" || x.username || x.password || x.port) return "";
  const h = x.hostname;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h) || /^[\d.]+$/.test(h) || /\.(local|lan|home|internal|intern)$/i.test(h) || h === "localhost") return "";
  return x.href;
}
// kurze Kennung einer Adresse (kein Schutz, nur Wiedererkennung: die Seite lädt ein Bild je Kennung einmal)
export function kennung(s) {
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619) >>> 0; b = (Math.imul(b, 33) + c) >>> 0; }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}
// Antwort von „playbackMetadata“ → das, was die Seite zeigt
export function titelAus(d) {
  const c = d?.container || {}, it = d?.currentItem || {}, t = it.track || {}, art0 = String(c.type || "");
  const art = /^linein\.homeTheater/.test(art0) ? "tv" : /^linein/.test(art0) ? "eingang" : /^station/.test(art0) ? "radio" : "musik";
  const sender = text(c.name);
  let titel = text(t.name) || text(d?.streamInfo) || sender;
  let von = text(t.artist?.name);
  if (art === "radio" && !von && sender && sender !== titel) von = sender;
  if (art === "eingang" && !titel) titel = "Eingang";
  const n = d?.nextItem?.track;
  return {
    art, titel, von, album: text(t.album?.name),
    dienst: text(t.service?.name || c.service?.name, 40),
    dauer: Number.isFinite(t.durationMillis) && t.durationMillis > 0 ? Math.round(t.durationMillis) : 0,
    bildUrl: bildAdresse(t.imageUrl) || bildAdresse(c.imageUrl),
    naechstes: n && text(n.name) ? { titel: text(n.name), von: text(n.artist?.name), bildUrl: bildAdresse(n.imageUrl) } : null,
  };
}
const titelKurz = t => (t ? t.titel + "|" + t.von : "");
const lautWert = v => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null);
// Gewünschte Lautstärke: um so viel (um) oder auf diesen Wert (auf) – hinauf je Befehl höchstens LAUT_HOCH. ist = null: nur die Form prüfen
export function lautZiel({ um, auf }, ist) {
  if (Number.isInteger(auf) && auf >= 0 && auf <= 100 && um === undefined) return ist === null ? 0 : Math.min(auf, ist + LAUT_HOCH);
  if (Number.isInteger(um) && um !== 0 && um <= LAUT_HOCH && um >= -100 && auf === undefined) return ist === null ? 0 : Math.max(0, Math.min(100, ist + um));
  throw err("Lautstärke ungültig", 400);
}
// Ereignis von Sonos: Echt ist es nur mit Unterschrift – SHA-256 über fünf Kopfzeilen, Schlüssel und Geheimnis der eigenen
// Integration (base64url). Liefert, was sich wo geändert hat, sonst null. Den Inhalt liest der Dienst nicht: Er ist nicht
// unterschrieben, und der neue Stand wird ohnehin frisch geholt.
export async function ereignisLesen(kopf, env) {
  const w = n => kopf.get("X-Sonos-" + n) || "", k = [w("Event-Seq-Id"), w("Namespace"), w("Type"), w("Target-Type"), w("Target-Value")], u = w("Event-Signature");
  if (!env?.SONOS_KEY || !env?.SONOS_SECRET || !ABO_ARTEN.includes(k[1]) || !k[4] || k.some(x => x.length > 200) || !/^[\w-]{43}=?$/.test(u)) return null;
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(k.join("") + env.SONOS_KEY + env.SONOS_SECRET)));
  const soll = btoa(String.fromCharCode(...h)).replace(/\+/g, "-").replace(/\//g, "_").slice(0, 43);
  let anders = 0;
  for (let i = 0; i < 43; i++) anders |= soll.charCodeAt(i) ^ u.charCodeAt(i);   // Vergleich ohne verräterische Dauer
  return anders ? null : { art: k[1], ziel: k[4] };
}

export class Musik {
  // speicher: get/put/delete (Durable-Object-Speicher) · env: SONOS_KEY, SONOS_SECRET · hole: fetch · jetzt: Uhr · warte: Pause ·
  // zufall: 0 bis 1 · hoerer: Seiten mit offener Verbindung – zahl() und senden(Text) · bis: Arbeit, die nach der Antwort weiterläuft
  constructor({ speicher, env, hole, jetzt, warte, zufall, hoerer, bis }) {
    this.s = speicher; this.env = env || {};
    this.hole = hole || ((u, o) => fetch(u, o));
    this.jetzt = jetzt || (() => Date.now());
    this.warte = warte || (ms => new Promise(r => setTimeout(r, ms)));
    this.zufall = zufall || Math.random;
    this.hoerer = hoerer || { zahl: () => 0, senden: () => {} };
    this.bis = bis || (() => {});
    this.tag = null; this.stufe = 0;
    this.leer();
  }
  leer() {
    this.m = { gid: "", raum: "", zustand: "aus", zeit: 0, gruppenZeit: 0, meta: null, metaGid: "", metaZeit: 0, pos: 0, posZeit: 0, lief: "", da: 0, kann: null, modus: null, laut: null, stumm: false, fest: false, lautZeit: 0, gut: 0 };
    this.liste = []; this.spieler = []; this.rlaut = new Map(); this.ziel = null; this.tv = new Map(); this.sitzung = null; this.gesichert = 0; this.bremseBis = 0; this.bremse = 0; this.bremseGeladen = false; this.bremseDa = false; this.laeuft = null; this.bilder = [];
    this.abos = null; this.neu = new Set(); this.stoss = null; this.nach = null; this.nochmal = false; this.wischt = -Infinity; this.wischNr = 0; this.gemeldet = ""; this.anfang = 0;
  }
  eingerichtet() { return !!(this.env.SONOS_KEY && this.env.SONOS_SECRET); }
  // Bremse (Sonos antwortete mit 429): Sie liegt auch im Speicher – sonst wäre sie weg, sobald der Dienst aus dem
  // Arbeitsspeicher entladen wird, und er fragte Sonos mitten in der Pause wieder.
  async gebremst() {
    if (!this.bremseGeladen) {
      this.bremseGeladen = true;
      const b = await this.s.get("bremse"), now = this.jetzt();
      if (b && Number.isFinite(b.bis) && Number.isFinite(b.ms) && b.bis > now - BREMSE_MAX) {
        this.bremseDa = true;
        this.bremse = Math.max(this.bremse, Math.min(BREMSE_MAX, Math.max(BREMSE_MIN, b.ms)));
        if (b.bis > now) this.bremseBis = Math.max(this.bremseBis, Math.min(b.bis, now + BREMSE_MAX));
      }
    }
    return this.bremseBis > this.jetzt();
  }

  // ---------- Anmeldung bei Sonos (OAuth): Die Seite holt mit dem Passwort einen Link; der Rücksprung von Sonos kommt ohne
  // Passwort und gilt nur mit der einmaligen, 10 min gültigen Kennung („state“) aus diesem Link
  async verbinden(herkunft) {
    if (!this.eingerichtet()) throw err("Sonos-Zugangsdaten fehlen (Secrets)", 501);
    const state = crypto.randomUUID(), redirect = herkunft + "/callback";
    await this.s.put("state", { v: state, until: this.jetzt() + 10 * 60e3, redirect });
    const q = new URLSearchParams({ client_id: this.env.SONOS_KEY, response_type: "code", state, scope: "playback-control-all", redirect_uri: redirect });
    return { link: `${SONOS_LOGIN}?${q}` };
  }
  async rueck(url) {
    const st = await this.s.get("state");
    if (!st || st.until < this.jetzt() || url.searchParams.get("state") !== st.v)
      return ["Anmeldung abgelaufen", "Bitte auf der Seite erneut „Mit Sonos verbinden“ tippen."];
    await this.s.delete("state");
    const code = url.searchParams.get("code");
    if (!code) return ["Anmeldung abgebrochen", "Sonos hat keine Freigabe erteilt."];
    try { await this.tokenAnfrage({ grant_type: "authorization_code", code, redirect_uri: st.redirect }); }
    catch { return ["Verbindung fehlgeschlagen", "Sonos hat die Anmeldung nicht angenommen. Bitte auf der Seite noch einmal „Mit Sonos verbinden“ tippen."]; }
    for (const k of ["haushalt", "sitzung", "verloren", "ziel", "abos"]) await this.s.delete(k);
    this.leer();
    try { await this.haushalt(); }
    catch (e) { if (e.code === 409) return ["Kein Sonos-System gefunden", "In diesem Sonos-Konto ist kein System eingerichtet."]; }
    return ["Sonos verbunden ✓", "Du kannst dieses Fenster schließen und zur Seite zurückkehren."];
  }
  async trennen() {
    for (const k of ["access", "refresh", "haushalt", "sitzung", "state", "verloren", "ziel", "abos", "tag"]) await this.s.delete(k);
    this.leer();
    return { ok: true };
  }
  async tokenAnfrage(params) {
    let r, d;
    try {
      r = await this.hole(`${SONOS_LOGIN}/access`, {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(WEB_ZEIT),
        headers: { Authorization: "Basic " + btoa(`${this.env.SONOS_KEY}:${this.env.SONOS_SECRET}`), "Content-Type": "application/x-www-form-urlencoded;charset=utf-8", Accept: "application/json" },
        body: new URLSearchParams(params).toString(),
      });
      d = await r.json().catch(() => null);
    } catch { throw err("Sonos nicht erreichbar", 502); }
    if (!r.ok || !d || typeof d.access_token !== "string" || !d.access_token)
      throw err("Sonos-Anmeldung abgelehnt", 502, { grund: typeof d?.error === "string" ? d.error : "" });
    const sek = Number.isFinite(d.expires_in) && d.expires_in > 120 ? d.expires_in : 3600;
    await this.s.put("access", { t: d.access_token, until: this.jetzt() + (sek - 60) * 1000 });
    if (typeof d.refresh_token === "string" && d.refresh_token) await this.s.put("refresh", d.refresh_token);
    return d.access_token;
  }
  async token() {
    const a = await this.s.get("access");
    if (a && a.until > this.jetzt()) return a.t;
    // nur eine Erneuerung gleichzeitig (der Erneuerungs-Schlüssel kann bei Benutzung ersetzt werden)
    if (!this.erneuert) this.erneuert = (async () => {
      const a2 = await this.s.get("access");
      if (a2 && a2.until > this.jetzt()) return a2.t;
      const rt = await this.s.get("refresh");
      if (!rt) throw err("Sonos nicht verbunden", 409, { fest: true });
      try { return await this.tokenAnfrage({ grant_type: "refresh_token", refresh_token: rt }); }
      catch (e) {
        if (e.extra?.grund === "invalid_grant") {   // Freigabe bei Sonos entzogen oder abgelaufen: neu verbinden
          const now = await this.s.get("refresh");
          if (now === rt) { await this.s.delete("refresh"); await this.s.delete("access"); await this.s.put("verloren", true); }
          throw err("Sonos nicht verbunden", 409, { fest: true });
        }
        throw e;
      }
    })().finally(() => { this.erneuert = null; });
    return this.erneuert;
  }
  async heute() {
    const d = new Date(this.jetzt()).toISOString().slice(0, 10);
    if (!this.tag) { const t = await this.s.get("tag"); this.tag = this.tag || { d: String(t?.d || d), n: Number(t?.n) || 0 }; }
    if (this.tag.d !== d) this.tag = { d, n: 0 };
    return this.tag;
  }
  async zaehlen() {
    const t = await this.heute();
    if (this.zufall() * TAG_PROBE < 1) { t.n += TAG_PROBE; await this.s.put("tag", { ...t }); }
  }
  // Eine Anfrage an die Sonos-Steuerung. 401: Schlüssel einmal erneuern; 429: Pause (Bremse); 404/410: Gruppe gibt es nicht mehr
  async api(method, pfad, body, nochmal = true) {
    const tok = await this.token();
    await this.zaehlen();
    let r;
    try {
      r = await this.hole(SONOS_API + pfad, {
        method, redirect: "manual", signal: AbortSignal.timeout(WEB_ZEIT),
        headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json", Accept: "application/json" },
        ...(method === "POST" ? { body: JSON.stringify(body || {}) } : {}),
      });
    } catch { throw err("Sonos nicht erreichbar", 502); }
    if (r.status === 401 && nochmal) {   // nur den abgelehnten Schlüssel verwerfen – nicht einen, den eine parallele Anfrage gerade erneuert hat
      const a = await this.s.get("access");
      if (a && a.t === tok) await this.s.delete("access");
      return this.api(method, pfad, body, false);
    }
    if (r.status === 429) {
      if (!(this.bremseBis > this.jetzt())) {   // mehrere Anfragen zugleich abgelehnt: zählt einmal
        this.bremse = Math.min(BREMSE_MAX, this.bremse ? this.bremse * 2 : BREMSE_MIN);
        this.bremseBis = this.jetzt() + this.bremse;
        this.bremseDa = true; await this.s.put("bremse", { bis: this.bremseBis, ms: this.bremse });
      }
      throw err("Sonos bremst gerade", 503);
    }
    const d = await r.json().catch(() => null);
    if (r.status === 404 || r.status === 410) throw err("Gruppe nicht mehr vorhanden", 410);
    if (r.ok && !d && method === "POST") return {};   // ein Abo bestätigt Sonos auch mit leerem Inhalt
    if (!r.ok || !d || typeof d !== "object") throw err(r.status === 499 ? "Sonos kann das gerade nicht" : "Sonos antwortet nicht wie erwartet", r.status === 499 ? 409 : 502, { status: r.status });
    return d;
  }
  async haushalt() {
    let h = await this.s.get("haushalt");
    if (h) return h;
    const d = await this.api("GET", "/households");
    h = Array.isArray(d.households) ? d.households.map(x => x?.id).find(x => typeof x === "string" && x && x.length < 200) : "";
    if (!h) throw err("Kein Sonos-System in diesem Konto gefunden", 409, { fest: true });
    await this.s.put("haushalt", h);
    return h;
  }

  // ---------- Stand
  async status() {
    if (!(await this.s.get("refresh"))) return { verbunden: false, eingerichtet: this.eingerichtet(), ...((await this.s.get("verloren")) ? { verloren: true } : {}) };
    await this.frisch(false);
    this.danach();
    return this.sicht();
  }
  // Höchstens eine Abfrage gleichzeitig. Was vorher da war, gilt weiter, wenn sie abbricht und schon eine andere Gruppe gewählt war (von
  // der ist noch nichts da) – und Pausiertes auch dann, wenn es nur kurz nicht zu finden ist: Die Seite soll es nicht weg- und wieder hinzeigen
  einmal(zwang) {
    const m = this.m, { gid, raum, zustand } = m, zurueck = () => Object.assign(m, { gid, raum, zustand });
    if (!this.laeuft) this.laeuft = this.abfragen(zwang).then(
      () => { if (zustand === "pause" && m.zustand === "aus" && m.metaGid === gid && !this.tv.has(gid) && this.jetzt() - m.da < PAUSE_WEG) zurueck(); },
      e => { if (gid && m.gid !== gid) zurueck(); throw e; },
    ).finally(() => { this.laeuft = null; });
    return this.laeuft;
  }
  // bei einem Aussetzer gilt kurz der letzte Stand weiter
  async frisch(zwang) {
    try { await this.einmal(zwang); }
    catch (e) {
      if (e.extra?.fest) throw e;                                  // nicht (mehr) verbunden, kein System im Konto
      if (!this.m.gut || this.jetzt() - this.m.gut > (this.m.zustand === "pause" ? PAUSE_OK : ALT_OK[this.stufe])) { this.m.zustand = "aus"; this.m.gid = ""; this.m.gruppenZeit = 0; if (!this.m.gut) throw e; }
    }
  }
  // Nach einer Abfrage, ohne dass jemand darauf wartet: den neuen Stand an alle zuhörenden Seiten, die Lautstärke der Räume
  // (sie ist Beiwerk und soll Titel und Zustand nicht aufhalten), die Abos bei Sonos
  danach() {
    this.nochmal = true;
    if (!this.nach) this.bis(this.nach = (async () => {
      while (this.nochmal) {
        this.nochmal = false;
        try {
          await this.verteilen();
          if (this.m.zustand !== "aus" && await this.raumLauter(ALTER.raum[this.stufe])) await this.verteilen();
          await this.aboPflegen();
        } catch {}
      }
    })().finally(() => { this.nach = null; }));
    return this.nach;
  }
  async verteilen() {
    if (!this.hoerer.zahl()) return;
    const s = await this.sicht(), { jetzt, pos, posZeit, zuletzt, ...rest } = s, k = JSON.stringify(rest), anfang = s.zustand === "spielt" ? posZeit - pos : 0;
    if (k === this.gemeldet && Math.abs(anfang - this.anfang) < 1500) return;   // nur die Uhr lief weiter
    this.gemeldet = k; this.anfang = anfang;
    this.hoerer.senden(JSON.stringify(s));
  }
  // Etwas gilt als überholt („gruppen“, „lage“, „meta“, „laut“, Kennung eines Raums): gleich neu holen und verteilen
  anstossen(...was) {
    for (const x of was) this.neu.add(x);
    if (!this.stoss) this.bis(this.stoss = (async () => {
      await this.warte(ANSTOSS_MS);
      for (let i = 0; i < 8; i++) { const rest = this.wischt + WISCHT_MS - this.jetzt(); if (!(rest > 0)) break; await this.warte(rest); }
      if (this.laeuft) await this.laeuft.catch(() => {});   // eine gerade laufende Abfrage kennt die Änderung womöglich noch nicht
      const m = this.m, neu = this.neu; this.neu = new Set(); this.stoss = null;
      if (neu.has("gruppen")) m.gruppenZeit = 0;
      if (neu.has("lage")) m.zeit = 0;
      if (neu.has("meta")) m.metaZeit = 0;
      if (neu.has("laut")) m.lautZeit = 0;
      for (const [pid, v] of this.rlaut) if (neu.has("raeume") || neu.has(pid)) v.zeit = 0;
      await this.frisch(false);
      await this.danach();
    })().catch(() => {}));
    return this.stoss;
  }
  async gruppen() {
    let d;
    try { d = await this.api("GET", `/households/${encodeURIComponent(await this.haushalt())}/groups`); }
    catch (e) {
      if (e.code === 410) await this.s.delete("haushalt");   // System neu eingerichtet: Kennung beim nächsten Abruf neu holen
      throw e;
    }
    const kurz = x => typeof x === "string" && !!x && x.length < 100;
    this.liste = (Array.isArray(d.groups) ? d.groups : []).filter(g => g && typeof g.id === "string" && g.id && g.id.length < 200)
      .map(g => ({ id: g.id, name: text(g.name, 60), z: zustand(g.playbackState), pids: (Array.isArray(g.playerIds) ? g.playerIds : []).filter(kurz) }));
    this.spieler = (Array.isArray(d.players) ? d.players : []).filter(p => p && kurz(p.id)).slice(0, RAUM_MAX).map(p => ({ id: p.id, name: text(p.name, 60) || "Raum" }));
    this.m.gruppenZeit = this.jetzt();
    await this.tvNachsehen();
    await this.waehlen();
  }
  // Fernsehton: Eine Soundbar meldet dabei „spielt“. Spielt sonst nichts, alle TV_MS nachsehen, ob dort inzwischen Musik läuft –
  // nebenbei, ohne die Anzeige anzurühren: Sonst wäre pausierte Musik aus einem anderen Raum jedes Mal kurz weg
  async tvNachsehen() {
    const now = this.jetzt(), spielt = this.liste.filter(g => g.z === "spielt");
    if (!spielt.every(g => this.tv.has(g.id))) return;
    for (const g of spielt) if (now - this.tv.get(g.id) >= TV_MS) {
      const t = await this.api("GET", `/groups/${encodeURIComponent(g.id)}/playbackMetadata`).then(titelAus, e => { if (e.code === 503 || e.extra?.fest) throw e; });   // keine Antwort: nächstes Mal
      if (t && t.art !== "tv") this.tv.delete(g.id); else this.tv.set(g.id, now);
    }
  }
  // Gruppenliste höchstens „alt“ ms alt – nie gleichzeitig mit einer laufenden Abfrage
  async listeFrisch(alt) {
    if (this.laeuft) await this.laeuft.catch(() => {});
    const fehlt = () => this.jetzt() - this.m.gruppenZeit >= alt;
    if (!fehlt()) return;
    this.m.gruppenZeit = 0;
    await this.einmal(false).catch(e => { if (fehlt()) throw e; });
  }
  // Der von Hand gewählte Raum (Kennung des Lautsprechers – die der Gruppe ändert sich beim Zusammenschalten)
  async zielLesen() {
    if (!this.ziel) {
      const z = await this.s.get("ziel");
      this.ziel = z && typeof z === "object" && typeof z.pid === "string" ? { pid: z.pid, zeit: Number(z.zeit) || 0 } : { pid: "", zeit: 0 };
    }
    return this.ziel;
  }
  async zielSetzen(pid) { this.ziel = { pid, zeit: this.jetzt() }; await this.s.put("ziel", { ...this.ziel }); }
  // Die Gruppe, auf die sich die Räume beziehen: der eben (10 min) von Hand gewählte Raum, sonst was gezeigt wird,
  // sonst das Jüngere aus „zuletzt gewählt“ und „zuletzt hier gespielt“, sonst die erste Gruppe
  async zielGruppe() {
    const z = await this.zielLesen(), s = await this.sitzungLesen(), now = this.jetzt();
    const gz = z.pid ? this.liste.find(x => x.pids.includes(z.pid)) : null;
    if (gz && now - z.zeit < WAHL_MS) return gz;
    const gm = this.m.gid ? this.liste.find(x => x.id === this.m.gid) : null;
    if (gm) return gm;
    const gs = s.gid ? this.liste.find(x => x.id === s.gid) : null;
    return (z.zeit >= s.zuletzt ? gz || gs : gs || gz) || this.liste[0] || null;
  }
  // Gruppe aus der zuletzt geholten Liste wählen: Was spielt, geht vor (die bisherige Gruppe zuerst); pausiert zählt nur die
  // Gruppe, die zuletzt hier gespielt hat. Gruppen mit Fernsehton bleiben außen vor – sonst verdeckte der Fernseher die Musik in
  // einem anderen Raum. Ein eben von Hand gewählter Raum geht vor, solange dort etwas spielt oder pausiert ist. Kommt ein Raum dazu
  // oder geht einer, ändert sich die Kennung der Gruppe nur hinter dem „:“ – davor steht der führende Lautsprecher.
  async waehlen() {
    const m = this.m, da = this.liste.filter(g => g.z !== "aus" && !this.tv.has(g.id)), spielt = da.filter(g => g.z === "spielt");
    const bisher = m.gid && !this.tv.has(m.gid) ? m.gid : (await this.sitzungLesen()).gid, z = await this.zielLesen();
    const wahl = z.pid && this.jetzt() - z.zeit < WAHL_MS ? da.find(x => x.pids.includes(z.pid)) : null;
    const dieselbe = x => x.id === bisher || (!!bisher && x.id.split(":")[0] === bisher.split(":")[0]);
    const g = wahl || spielt.find(dieselbe) || spielt[0] || da.find(dieselbe) || null;
    if (!g) { m.gid = ""; m.raum = ""; m.zustand = "aus"; return; }
    if (g.id !== m.gid) { m.metaZeit = 0; m.lautZeit = 0; m.zeit = 0; }
    m.gid = g.id; m.raum = g.name; m.zustand = g.z; m.da = this.jetzt();
  }
  // Einzelheiten zur gewählten Gruppe; stellt sich dort Fernsehton heraus, kommt die nächste dran
  async einzelheiten(zwang) {
    let da;
    while ((da = await this.gruppeLesen(zwang)) === "tv") await this.waehlen();
    return da;
  }
  // false = die Gruppe gibt es so nicht mehr (Räume zusammengelegt oder getrennt), "tv" = dort läuft Fernsehton.
  // In der Pause ändert sich von allein nichts: Zustand und Titel nur einmal (und wenn sie als überholt gelten, Zeit 0).
  async gruppeLesen(zwang) {
    const m = this.m, now = this.jetzt(), nr = this.wischNr, alt = (zeit, k) => now - zeit >= ALTER[k][this.stufe];
    if (!m.gid || m.zustand === "aus") return true;
    const g = encodeURIComponent(m.gid), spielt = m.zustand === "spielt", pause = !spielt;
    const ende = m.meta?.dauer && spielt && m.metaGid === m.gid ? m.posZeit + (m.meta.dauer - m.pos) : Infinity;
    const erwartet = spielt && m.lief === m.gid && m.meta?.dauer ? m.pos + now - m.posZeit : null;   // Radio hat keine Stelle
    const brauche = {
      lage: (spielt && (zwang || alt(m.zeit, "spiel"))) || (pause && (!m.modus || !m.zeit)),
      meta: m.metaGid !== m.gid || !m.meta || (spielt && (zwang || alt(m.metaZeit, "meta") || now >= ende)) || (pause && !m.metaZeit),
      laut: spielt ? zwang || alt(m.lautZeit, "laut") : pause && now - m.lautZeit >= 60e3,
    };
    try {
      let [lage, meta, laut] = await Promise.all([
        brauche.lage ? this.api("GET", `/groups/${g}/playback`) : null,
        brauche.meta ? this.api("GET", `/groups/${g}/playbackMetadata`) : null,
        // die Lautstärke ist Beiwerk: scheitert nur sie, bleibt der übrige Stand gültig
        brauche.laut ? this.api("GET", `/groups/${g}/groupVolume`).catch(e => { if (e.code === 410 || e.code === 503) throw e; return null; }) : null,
      ]);
      let sprung = false;
      const fern = x => { const ja = !!x && titelAus(x).art === "tv"; if (ja) this.tv.set(m.gid, now); return ja; };
      if (fern(meta)) return "tv";   // davon nichts übernehmen: Gleich gilt wieder, was vorher da war
      if (lage) {
        const z = zustand(lage.playbackState); if (!(pause && z === "aus")) m.zustand = z;   // ob eine pausierte Gruppe still ist, sagt allein die Liste
        m.zeit = now;
        m.pos = Number.isFinite(lage.positionMillis) && lage.positionMillis >= 0 ? Math.round(lage.positionMillis) : 0; m.posZeit = now;
        m.lief = m.zustand === "spielt" ? m.gid : "";
        sprung = erwartet !== null && m.zustand === "spielt" && Math.abs(m.pos - erwartet) > SPRUNG_MS;
        const a = lage.availablePlaybackActions || {};
        m.kann = { pause: a.canPause !== false, weiter: a.canSkip !== false, zurueck: a.canSkipToPrevious !== false, spulen: a.canSeek !== false, zufall: a.canShuffle !== false, wieder: a.canRepeat !== false };
        const pm = lage.playModes || {};
        m.modus = { zufall: pm.shuffle === true, wieder: pm.repeatOne === true ? "eins" : pm.repeat === true ? "alle" : "aus" };
      }
      if (sprung && !meta && fern(meta = await this.api("GET", `/groups/${g}/playbackMetadata`))) return "tv";   // anderer Titel (oder gespult)
      if (meta) {
        const vor = titelKurz(m.meta);
        m.meta = titelAus(meta); m.metaGid = m.gid; m.metaZeit = sprung && titelKurz(m.meta) === vor ? 0 : now;   // gesprungen und doch derselbe Titel: beim nächsten Mal noch einmal fragen
      }
      if (laut && nr === this.wischNr) {   // kam inzwischen ein eigener Lautstärke-Befehl, ist der gelesene Wert schon überholt
        const neu = lautWert(laut.volume);
        if (neu !== m.laut) this.raumLautAlt(m.gid);
        m.laut = neu; m.stumm = laut.muted === true; m.fest = laut.fixed === true; m.lautZeit = now;
      }
    } catch (e) {
      if (e.code !== 410) throw e;
      m.gid = ""; m.zustand = "aus";
      return false;
    }
    return true;
  }
  async abfragen(zwang) {
    const m = this.m, now = this.jetzt();
    if (await this.gebremst()) throw err("Sonos bremst gerade", 503);
    this.stufe = (await this.heute()).n >= TAG_KNAPP ? 2 : (await this.live()) ? 1 : 0;
    const aktiv = !!m.gid && m.zustand === "spielt";
    let liste = false;
    if (zwang || now - m.gruppenZeit >= ALTER[aktiv ? "gruppen" : "ruhe"][this.stufe]) { await this.gruppen(); liste = true; }
    const da = await this.einzelheiten(zwang);
    // Gruppe umgebaut – oder gerade nicht mehr am Spielen (Pause, Ende): nachsehen, ob (woanders) etwas läuft
    if (!liste && (!da || (aktiv && m.zustand !== "spielt"))) {
      const vorher = m.gid;
      await this.gruppen();
      if (m.gid && m.gid !== vorher) await this.einzelheiten(zwang);
    }
    await this.sitzungFuehren();
    m.gut = now; this.bremse = 0;
    if (this.bremseDa) { this.bremseDa = false; await this.s.delete("bremse"); }
  }
  async sitzungLesen() {
    if (!this.sitzung) {
      const s = await this.s.get("sitzung");
      this.sitzung = this.sitzung || { seit: Number(s?.seit) || 0, zuletzt: Number(s?.zuletzt) || 0, gid: typeof s?.gid === "string" ? s.gid : "", lief: s?.lief === true };
    }
    return this.sitzung;
  }
  // „seit“ = Beginn des laufenden Hörens: ändert sich, wenn nach mehr als 1 min Ruhe wieder etwas spielt. Die Seite zeigt
  // die große Ansicht je „seit“ einmal von selbst (kurze Unterbrechungen holen eine weggetippte Ansicht nicht zurück).
  // „lief“: Beim letzten Nachsehen spielte es – dann ist eine Lücke ohne Nachsehen (Seite zu, Nacht) noch kein neuer Start.
  async sitzungFuehren() {
    const m = this.m, now = this.jetzt(), s = await this.sitzungLesen();
    if (!(m.zustand === "spielt" && m.gid && m.meta && m.meta.art !== "tv")) {
      if (!s.lief) return;
      s.lief = false;
      if (now - s.zuletzt <= SITZUNG_LUECKE) s.zuletzt = now;
      return this.s.put("sitzung", { ...s });
    }
    let neu = !s.lief || s.gid !== m.gid;
    if (!s.seit || now - s.zuletzt > (s.lief ? SITZUNG_LUECKE : SITZUNG_NEU)) { s.seit = now; neu = true; }
    s.gid = m.gid; s.zuletzt = now; s.lief = true;
    if (neu || now - this.gesichert >= SITZUNG_SICHERN) { this.gesichert = now; await this.s.put("sitzung", { ...s }); }
  }
  // Was die Seite bekommt: was läuft (oder pausiert ist) und die Räume – jeder mit Lautstärke; „dabei“ = gehört zur Ziel-Gruppe
  // (siehe zielGruppe), „live“ = Sonos meldet Änderungen selbst, die Seite muss nur noch selten fragen
  async sicht() {
    if (this.laeuft && this.m.metaGid !== this.m.gid) await this.laeuft.catch(() => {});   // gerade wird umgeschaltet: nichts Halbes zeigen
    const m = this.m, now = this.jetzt(), s = await this.sitzungLesen(), g = await this.zielGruppe(), live = await this.live(), t = m.meta && m.metaGid === m.gid ? m.meta : null;
    let z = m.gid && t && t.art !== "tv" ? m.zustand : "aus";
    if (z === "pause" && !(s.zuletzt && now - s.zuletzt < PAUSE_ZEIGEN)) z = "aus";
    const um = { ...(live ? { live } : {}), ...(this.bremseBis > now || (m.gut && now - m.gut > ALT_OK[this.stufe]) ? { alt: true } : {}),
      ziel: g ? g.name : "", laeuft: !!g && g.id === m.gid && m.zustand !== "aus",
      raeume: this.spieler.map(p => {
        const x = this.liste.find(y => y.pids.includes(p.id)), v = this.rlaut.get(p.id);
        return { id: p.id, name: p.name, dabei: !!g && !!x && x.id === g.id, lage: x ? (x.z !== "aus" && this.tv.has(x.id) ? "tv" : x.z) : "weg", laut: v && !v.fest ? v.laut : null, stumm: !!v && v.stumm };
      }) };
    if (z === "aus") return { verbunden: true, zustand: "aus", jetzt: now, ...um };
    const lied = t.art === "musik", k = m.kann || {}, n = t.naechstes;
    return {
      verbunden: true, zustand: z, jetzt: now, seit: s.seit, zuletzt: s.zuletzt,
      raum: m.raum, art: t.art, titel: t.titel, von: t.von, album: t.album, dienst: t.dienst,
      dauer: t.dauer, pos: Math.min(m.pos, t.dauer || m.pos), posZeit: m.posZeit,
      laut: m.fest ? null : m.laut, stumm: m.stumm,
      kann: { pause: k.pause !== false, weiter: k.weiter !== false && lied, zurueck: k.zurueck !== false && lied, laut: !m.fest && m.laut !== null,
        spulen: k.spulen !== false && lied && t.dauer > 0, zufall: k.zufall !== false && lied, wieder: k.wieder !== false && lied },
      zufall: m.modus?.zufall === true, wieder: m.modus?.wieder || "aus",
      bild: t.bildUrl ? kennung(t.bildUrl) : "",
      naechstes: n ? { titel: n.titel, von: n.von, bild: n.bildUrl ? kennung(n.bildUrl) : "" } : null,
      ...um,
    };
  }

  // ---------- Bedienung: Pause, weiter spielen, nächster/voriger Titel (n: mehrere auf einmal), Lautstärke, Zufall, Wiederholen,
  // Spulen; dazu Räume (wählen, zusammenschalten, trennen, Lautstärke je Raum). Jeder Befehl antwortet mit dem neuen Stand.
  async befehl(body) {
    if (!(await this.s.get("refresh"))) throw err("Sonos nicht verbunden", 409);
    const was = body?.was, m = this.m, n = body?.n === undefined ? 1 : body.n;
    if (["ziel", "raumDazu", "raumWeg", "raumLaut"].includes(was)) return this.raumBefehl(was, body);
    if (!["pause", "spielen", "weiter", "zurueck", "laut", "zufall", "wieder", "spulen"].includes(was) || !Number.isInteger(n) || n < 1 || n > SPRUENGE) throw err("unbekannter Befehl", 400);
    if (was === "laut") lautZiel(body, null);
    if (!m.gid || !m.meta || m.meta.art === "tv") { await this.frisch(true); }
    if (!m.gid || !m.meta || m.meta.art === "tv") throw err("Gerade läuft nichts", 409);
    if (await this.gebremst()) throw err("Sonos bremst gerade", 503);
    const gid = m.gid, g = encodeURIComponent(gid), pids = this.liste.find(x => x.id === gid)?.pids || [], vor = titelKurz(m.meta);
    try {
      if (was === "laut") {
        this.wischt = this.jetzt();
        const kennt = m.laut !== null && this.wischt - m.lautZeit < ALTER.wert[this.stufe];
        const v = kennt ? { volume: m.laut, muted: m.stumm, fixed: m.fest } : await this.api("GET", `/groups/${g}/groupVolume`), ist = lautWert(v.volume);
        if (v.fixed === true) throw err("Lautstärke ist fest eingestellt", 409);
        if (ist === null) throw err("Sonos antwortet nicht wie erwartet", 502);
        const neu = lautZiel(body, ist), hoch = neu > ist;
        this.wischNr++;
        if (neu !== ist) await this.api("POST", `/groups/${g}/groupVolume`, { volume: neu });
        if (v.muted === true && hoch) await this.api("POST", `/groups/${g}/groupVolume/mute`, { muted: false }).catch(() => {});
        this.wischNr++; m.laut = neu; m.stumm = v.muted === true && !hoch; m.fest = false; m.lautZeit = this.wischt = this.jetzt();
        this.anstossen("laut", ...pids);   // Sonos rechnet die Räume selbst um: gleich nachsehen
        return this.sicht();
      }
      if (was === "zufall" || was === "wieder" || was === "spulen") {
        if (m.meta.art !== "musik" || !m.modus) throw err("Das geht bei diesem Titel nicht", 409);
        if (was === "spulen") {
          const auf = body.auf;
          if (!Number.isInteger(auf) || auf < 0 || !(m.meta.dauer > 0) || auf > m.meta.dauer) throw err("Spulen: Stelle ungültig", 400);
          await this.api("POST", `/groups/${g}/playback/seek`, { positionMillis: Math.min(auf, Math.max(0, m.meta.dauer - 1000)) });
        } else {
          const w = { aus: "alle", alle: "eins", eins: "aus" }[m.modus.wieder] || "alle";
          await this.api("POST", `/groups/${g}/playback/playMode`, { playModes: was === "zufall" ? { shuffle: !m.modus.zufall } : { repeat: w === "alle", repeatOne: w === "eins" } });
          if (was === "zufall") m.modus.zufall = !m.modus.zufall; else m.modus.wieder = w;
        }
      } else if (was === "weiter" || was === "zurueck") {
        for (let i = 0; i < n; i++) {
          try { await this.api("POST", `/groups/${g}/playback/${was === "weiter" ? "skipToNextTrack" : "skipToPreviousTrack"}`); }
          catch (e) { if (!i) throw e; break; }   // Ende der Liste
        }
      } else {
        await this.api("POST", `/groups/${g}/playback/${was === "pause" ? "pause" : "play"}`);
        if (was === "pause" && pids.length) await this.zielSetzen(pids[0]);   // die Anzeige bleibt bei der Pause, auch wenn in einem anderen Raum etwas läuft
      }
    } catch (e) {
      if (e.code === 410) { m.gid = ""; m.zustand = "aus"; m.gruppenZeit = 0; throw err("Die Gruppe hat sich geändert – bitte noch einmal", 409); }
      throw e;
    }
    // Sonos braucht einen Augenblick, bis der neue Stand abrufbar ist
    await this.warte(was === "pause" || was === "spielen" ? 350 : 700);
    if (this.laeuft) await this.laeuft.catch(() => {});   // eine gerade laufende Abfrage kennt den Befehl noch nicht
    m.zeit = 0; m.metaZeit = 0; m.lief = "";
    if (was === "pause") m.zustand = "pause"; else if (["spielen", "weiter", "zurueck"].includes(was)) m.zustand = "spielt";
    if (was === "spulen") { m.pos = body.auf; m.posZeit = this.jetzt(); }
    await this.frisch(true);
    // … manchmal einen längeren: dann gilt, was verlangt war, und gleich wird noch einmal nachgesehen
    const soll = { pause: "pause", spielen: "spielt" }[was];
    if (soll && m.gid === gid && m.zustand !== soll && m.zustand !== "aus") { m.zustand = soll; this.anstossen("gruppen", "lage"); }
    if (was === "weiter" || was === "zurueck") this.bis(this.titelAbwarten(vor).catch(() => {}));
    this.danach();
    return this.sicht();
  }
  async titelAbwarten(vor) {   // nach „weiter“ nennt Sonos womöglich noch den alten Titel: bis zu dreimal nachsehen
    for (const ms of [500, 1000, 2000]) {
      if (titelKurz(this.m.meta) !== vor) return;
      await this.warte(ms);
      await this.anstossen("lage", "meta");
    }
  }

  // ---------- Räume: Lautstärke je Lautsprecher (die Liste selbst steht in jeder Antwort, siehe sicht)
  async raeume() {
    if (!(await this.s.get("refresh"))) throw err("Sonos nicht verbunden", 409);
    await this.frisch(false);
    await this.listeFrisch(LISTE_KURZ);
    await this.raumLauter(this.stufe === 1 ? ALTER.raum[1] : RAUM_FRISCH);
    this.danach();
    return this.sicht();
  }
  // Lautstärke der Räume holen, die älter ist als „alt“ ms; true = es gab etwas zu holen. Ein Raum ohne Antwort bleibt ohne Wert.
  async raumLauter(alt) {
    const now = this.jetzt(), nr = this.wischNr, l = this.spieler.filter(p => !(now - (this.rlaut.get(p.id)?.zeit ?? -Infinity) < alt));
    await Promise.all(l.map(async p => {
      let v = null;
      try { v = await this.api("GET", `/players/${encodeURIComponent(p.id)}/playerVolume`); }
      catch (e) { if (e.code === 503) throw e; }
      if (nr === this.wischNr) this.rlaut.set(p.id, { laut: lautWert(v?.volume), stumm: v?.muted === true, fest: v?.fixed === true, zeit: now });
    }));
    return l.length > 0;
  }
  raumLautAlt(gid) { for (const pid of this.liste.find(x => x.id === gid)?.pids || []) if (this.rlaut.has(pid)) this.rlaut.get(pid).zeit = 0; }
  async raumBefehl(was, body) {
    if (was === "raumLaut") lautZiel(body, null);
    if (await this.gebremst()) throw err("Sonos bremst gerade", 503);
    const pid = body.raum, m = this.m, kenntRaum = () => typeof pid === "string" && this.spieler.some(x => x.id === pid);
    if (was !== "raumLaut" || !kenntRaum()) await this.listeFrisch(LISTE_KURZ);
    if (!kenntRaum()) throw err("Raum unbekannt", 400);
    const p = encodeURIComponent(pid), eigene = this.liste.find(x => x.pids.includes(pid));
    if (was === "raumLaut") {
      this.wischt = this.jetzt();
      const r = this.rlaut.get(pid), kennt = r && r.laut !== null && this.wischt - r.zeit < ALTER.wert[this.stufe];
      const v = kennt ? { volume: r.laut, muted: r.stumm, fixed: r.fest } : await this.api("GET", `/players/${p}/playerVolume`), ist = lautWert(v.volume);
      if (v.fixed === true) throw err("Lautstärke ist fest eingestellt", 409);
      if (ist === null) throw err("Sonos antwortet nicht wie erwartet", 502);
      const neu = lautZiel(body, ist), auf = v.muted === true && neu > ist;
      this.wischNr++;
      if (neu !== ist) await this.api("POST", `/players/${p}/playerVolume`, { volume: neu, ...(auf ? { muted: false } : {}) });
      this.wischt = this.jetzt(); this.wischNr++;
      this.rlaut.set(pid, { laut: neu, stumm: v.muted === true && !auf, fest: false, zeit: this.wischt });
      if (eigene && eigene.id === m.gid) this.anstossen("laut");   // die Lautstärke der Gruppe hat sich damit auch geändert
      return this.sicht();
    }
    if (was === "ziel") {
      if (!eigene) throw err("Raum gerade nicht erreichbar", 409);
      await this.zielSetzen(pid);
      if (eigene.z !== "aus" && !this.tv.has(eigene.id)) {   // dort läuft oder pausiert etwas: die Anzeige folgt
        const s = await this.sitzungLesen(), now = this.jetzt();
        s.gid = eigene.id; if (!s.seit) s.seit = now; if (eigene.z === "pause") s.zuletzt = now;
        await this.s.put("sitzung", { ...s });
      }
      if (this.laeuft) await this.laeuft.catch(() => {});   // eine gerade laufende Abfrage kennt die Wahl noch nicht
      await this.frisch(true);
      this.danach();
      return this.sicht();
    }
    const z = await this.zielGruppe();
    if (!z) throw err("Kein Raum gewählt", 409);
    const drin = z.pids.includes(pid);
    if (was === "raumDazu" ? drin : !drin) return this.sicht();   // ist schon so
    if (was === "raumWeg" && z.pids.length < 2) throw err("Ein Raum muss bleiben", 409);
    let r;
    try { r = await this.api("POST", `/groups/${encodeURIComponent(z.id)}/groups/modifyGroupMembers`, was === "raumDazu" ? { playerIdsToAdd: [pid] } : { playerIdsToRemove: [pid] }); }
    catch (e) {
      if (e.code === 410) { m.gruppenZeit = 0; throw err("Die Gruppe hat sich geändert – bitte noch einmal", 409); }
      throw e;
    }
    // Die Gruppe kann danach eine neue Kennung haben (etwa wenn der führende Raum geht): Ziel und Anzeige ziehen mit
    await this.zielSetzen(was === "raumWeg" ? z.pids.find(x => x !== pid) : z.pids[0] || pid);
    const neuId = typeof r.group?.id === "string" && r.group.id && r.group.id.length < 200 ? r.group.id : "";
    if (neuId && neuId !== z.id) {
      const s = await this.sitzungLesen();
      if (s.gid === z.id) { s.gid = neuId; await this.s.put("sitzung", { ...s }); }
      if (m.gid === z.id) { m.gid = neuId; if (m.metaGid === z.id) m.metaGid = neuId; if (m.lief === z.id) m.lief = neuId; }
    }
    await this.warte(800);
    if (this.laeuft) await this.laeuft.catch(() => {});
    m.gruppenZeit = 0; m.lautZeit = 0;
    await this.frisch(false);
    this.danach();
    return this.sicht();
  }

  // ---------- Ereignisse: Ist bei Sonos die Adresse dieses Dienstes hinterlegt (README „Musik“), meldet Sonos Änderungen von
  // selbst. Abonniert wird nur, solange eine Seite zuhört; ohne diese Adresse lehnt Sonos das Abo ab – dann fragt die Seite
  // einfach öfter. Gespeichert sind nur Art, Kennung und Zeit je Abo; „live“ gilt ab dem ersten echten Ereignis.
  async abosLesen() {
    if (!this.abos) {
      const a = await this.s.get("abos"), da = (Array.isArray(a?.da) ? a.da : []).filter(x => Array.isArray(x) && typeof x[0] === "string" && Number.isFinite(x[1]));
      this.abos = this.abos || { da: new Map(da), live: a?.live === true, pause: 0, versuch: -Infinity };
    }
    return this.abos;
  }
  abosSichern() { return this.s.put("abos", { da: [...this.abos.da], live: this.abos.live }); }
  async live() { return (await this.abosLesen()).live && this.hoerer.zahl() > 0; }
  // Eine Seite will zuhören. neu: Ihr ist eine Änderung aufgefallen, die Sonos nicht gemeldet hat – alle Abos neu anlegen;
  // hörte länger niemand zu, kann Sonos sie ebenfalls verworfen haben
  async zuhoeren(neu) {
    if (!(await this.s.get("refresh"))) throw err("Sonos nicht verbunden", 409);
    const a = await this.abosLesen(), now = this.jetzt();
    if (now - a.versuch > 60e3) a.pause = 0;
    if (neu) { a.da.clear(); a.live = false; }
    else if (!this.hoerer.zahl()) for (const [k, zeit] of a.da) if (now - zeit > 10 * 60e3) a.da.delete(k);
    await this.abosSichern();
  }
  async aboPflegen() {
    const a = await this.abosLesen(), now = this.jetzt(), m = this.m;
    if (!this.hoerer.zahl() || a.pause > now || !this.liste.length) return;
    const h = await this.haushalt(), soll = new Map([["groups " + h, `/households/${encodeURIComponent(h)}/groups`]]);
    for (const g of this.liste) soll.set("playback " + g.id, `/groups/${encodeURIComponent(g.id)}/playback`);
    if (m.gid) for (const art of ["playbackMetadata", "groupVolume"]) soll.set(`${art} ${m.gid}`, `/groups/${encodeURIComponent(m.gid)}/${art}`);
    for (const p of this.spieler) soll.set("playerVolume " + p.id, `/players/${encodeURIComponent(p.id)}/playerVolume`);
    let anders = false;
    for (const k of [...a.da.keys()]) if (!soll.has(k)) { a.da.delete(k); anders = true; }   // Gruppe oder Raum gibt es nicht mehr
    const fehlt = [...soll.keys()].filter(k => !(now - (a.da.get(k) ?? -Infinity) < ABO_NEU));
    const einer = async k => { await this.api("POST", soll.get(k) + "/subscription"); a.da.set(k, now); anders = true; };
    try {
      if (fehlt.length) { a.versuch = now; await einer(fehlt[0]); }   // erst eines allein: ohne hinterlegte Adresse lehnt Sonos jedes ab
      await Promise.all(fehlt.slice(1).map(k => einer(k).catch(e => { if (e.code === 503) throw e; a.da.set(k, now - ABO_NEU + ABO_PAUSE); })));   // einzelne abgelehnt: in 10 min wieder
    } catch (e) {
      a.pause = now + ABO_PAUSE;
      if (a.live && e.extra?.status === 403) { a.live = false; anders = true; }
    }
    if (anders) await this.abosSichern();
  }
  // Ein Ereignis (Unterschrift geprüft, siehe ereignisLesen): Was sich geändert hat, wird gleich neu geholt. false = niemand
  // braucht es mehr (keine Seite offen, andere Gruppe) – dann antwortet der Dienst mit 410, und Sonos lässt dieses Abo fallen.
  async ereignis(art, ziel) {
    const a = await this.abosLesen(), m = this.m;
    const fremd = (art === "playbackMetadata" || art === "groupVolume") && m.gid && ziel !== m.gid || art === "playback" && this.liste.length && !this.liste.some(g => g.id === ziel);
    if (!this.hoerer.zahl() || !(await this.s.get("refresh")) || fremd) { if (a.da.delete(`${art} ${ziel}`)) await this.abosSichern(); return false; }
    if (!a.live) { a.live = true; await this.abosSichern(); }
    const was = { playbackMetadata: ["meta", "lage"], groupVolume: ["laut"], playerVolume: [ziel], playback: m.gid === ziel && m.zustand === "spielt" ? ["lage"] : ["gruppen", "lage"] }[art] || ["gruppen"];
    this.anstossen(...was);
    return true;
  }

  // ---------- Bilder: Der Dienst holt nur die Adresse, die Sonos selbst zum laufenden oder nächsten Titel genannt hat (die Seite nennt
  // nur deren Kennung) – https, nur Bildformate, höchstens 2 MB, Weiterleitung nur einmal und nur wieder auf eine solche Adresse
  async bild(h) {
    const fertig = this.bilder.find(b => b.h === h), kenne = () => [this.m.meta?.bildUrl, this.m.meta?.naechstes?.bildUrl].find(u => u && kennung(u) === h);
    if (fertig) return fertig;
    if (!/^[0-9a-f]{16}$/.test(h || "")) throw err("kein Bild", 404);
    if (!this.m.meta && (await this.s.get("refresh"))) await this.frisch(false);   // der Dienst war aus dem Arbeitsspeicher gefallen
    let u = kenne(), r;
    if (!u) throw err("kein Bild", 404);
    for (let i = 0; i < 2; i++) {
      try { r = await this.hole(u, { redirect: "manual", signal: AbortSignal.timeout(WEB_ZEIT), headers: { Accept: BILD_ARTEN.join(", ") } }); }
      catch { throw err("Bild nicht erreichbar", 502); }
      if (r.status >= 300 && r.status < 400 && i === 0) {
        let z = ""; try { z = bildAdresse(new URL(r.headers.get("Location") || "", u).href); } catch {}
        if (!z) throw err("kein Bild", 404);
        u = z; continue;
      }
      break;
    }
    const art = String(r.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (!r.ok || !BILD_ARTEN.includes(art)) throw err("kein Bild", 404);
    const gr = Number(r.headers.get("Content-Length"));
    if (gr > BILD_MAX) throw err("Bild zu groß", 404);
    const teile = []; let n = 0;
    if (r.body && r.body.getReader) {
      const leser = r.body.getReader();
      for (;;) {
        const { done, value } = await leser.read();
        if (done) break;
        n += value.byteLength;
        if (n > BILD_MAX) { try { await leser.cancel(); } catch {} throw err("Bild zu groß", 404); }
        teile.push(value);
      }
    } else { const b = new Uint8Array(await r.arrayBuffer()); if (b.byteLength > BILD_MAX) throw err("Bild zu groß", 404); teile.push(b); n = b.byteLength; }
    if (!n) throw err("kein Bild", 404);
    const daten = new Uint8Array(n); let o = 0;
    for (const x of teile) { daten.set(x, o); o += x.byteLength; }
    const b = { h, art, daten };
    this.bilder = [b, ...this.bilder].slice(0, 3);
    return b;
  }
}
