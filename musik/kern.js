// Katzingers Castle – Musik: der Kern des Dienstes (Sonos über die Sonos-Cloud, „Control API“), ohne Cloudflare-Teile –
// Speicher, Netz und Uhr kommen von außen (index.js im Betrieb, pruefen.mjs in der Prüfung mit erfundenen Daten).
// Abgefragt wird nur, wenn die Seite fragt (kein Zeitgeber), und so sparsam wie möglich: in Ruhe eine Anfrage an Sonos je
// Abruf (Gruppenliste), beim Spielen Zustand/Position und – seltener – Titelangaben, Lautstärke und Gruppenliste.
export const SONOS_LOGIN = "https://api.sonos.com/login/v3/oauth";
export const SONOS_API = "https://api.ws.sonos.com/control/api/v1";

const WEB_ZEIT = 8e3;
const RUHE_MS = 8e3;       // Gruppenliste, solange nichts läuft
const SPIEL_MS = 4e3;      // Zustand und Position, solange etwas läuft
const META_MS = 15e3;      // Titelangaben (früher, sobald der Titel laut Uhr zu Ende ist)
const GRUPPEN_MS = 30e3;   // Gruppenliste, während etwas läuft
const LAUT_MS = 30e3;
const TV_MS = 30e3;        // Gruppe mit Fernsehton: so lange nicht wieder ansehen (danach genügt eine Anfrage zum Nachsehen)
const SITZUNG_NEU = 60e3;  // länger als das nicht gespielt: der nächste Start zählt als neuer Start („seit“)
const SITZUNG_SICHERN = 20e3;
const PAUSE_ZEIGEN = 10 * 60e3;   // so lange gilt „pausiert“ nach dem letzten Spielen; danach „aus“
const BREMSE_MIN = 60e3, BREMSE_MAX = 10 * 60e3;   // Sonos bremst (429): 1 min Pause, dann doppelt so lange, höchstens 10 min
const ALT_OK = 30e3;       // bei einem Aussetzer so lange den letzten Stand weiter ausgeben
const BILD_MAX = 2e6, BILD_ARTEN = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const LAUT_SCHRITT = 5;    // Lautstärke nur in kleinen Schritten (kein Sprung auf 100)
const WAHL_MS = 10 * 60e3; // ein von Hand gewählter Raum geht so lange vor (danach wieder: was spielt)
const LISTE_KURZ = 3e3;    // für Räume und Befehle darf die Gruppenliste höchstens so alt sein
const RAUM_LAUT_MS = 8e3;  // Lautstärke je Raum
const FAV_MS = 5 * 60e3, FAV_MAX = 40, RAUM_MAX = 16;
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
    naechstes: n && text(n.name) ? { titel: text(n.name), von: text(n.artist?.name) } : null,
  };
}

export class Musik {
  // speicher: get/put/delete (Durable-Object-Speicher) · env: SONOS_KEY, SONOS_SECRET · hole: fetch · jetzt: Uhr · warte: Pause
  constructor({ speicher, env, hole, jetzt, warte }) {
    this.s = speicher; this.env = env || {};
    this.hole = hole || ((u, o) => fetch(u, o));
    this.jetzt = jetzt || (() => Date.now());
    this.warte = warte || (ms => new Promise(r => setTimeout(r, ms)));
    this.leer();
  }
  leer() {
    this.m = { gid: "", raum: "", zustand: "aus", zeit: 0, gruppenZeit: 0, meta: null, metaGid: "", metaZeit: 0, pos: 0, posZeit: 0, kann: null, modus: null, laut: null, stumm: false, fest: false, lautZeit: 0, gut: 0 };
    this.liste = []; this.spieler = []; this.rlaut = new Map(); this.fav = null; this.ziel = null; this.tv = new Map(); this.sitzung = null; this.gesichert = 0; this.bremseBis = 0; this.bremse = 0; this.laeuft = null; this.bildPuffer = null;
  }
  eingerichtet() { return !!(this.env.SONOS_KEY && this.env.SONOS_SECRET); }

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
    for (const k of ["haushalt", "sitzung", "verloren", "ziel"]) await this.s.delete(k);
    this.leer();
    try { await this.haushalt(); }
    catch (e) { if (e.code === 409) return ["Kein Sonos-System gefunden", "In diesem Sonos-Konto ist kein System eingerichtet."]; }
    return ["Sonos verbunden ✓", "Du kannst dieses Fenster schließen und zur Seite zurückkehren."];
  }
  async trennen() {
    for (const k of ["access", "refresh", "haushalt", "sitzung", "state", "verloren", "ziel"]) await this.s.delete(k);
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
  // Eine Anfrage an die Sonos-Steuerung. 401: Schlüssel einmal erneuern; 429: Pause (Bremse); 404/410: Gruppe gibt es nicht mehr
  async api(method, pfad, body, nochmal = true) {
    const tok = await this.token();
    let r;
    try {
      r = await this.hole(SONOS_API + pfad, {
        method, redirect: "manual", signal: AbortSignal.timeout(WEB_ZEIT),
        headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json", Accept: "application/json" },
        ...(method === "POST" ? { body: JSON.stringify(body || {}) } : {}),
      });
    } catch { throw err("Sonos nicht erreichbar", 502); }
    if (r.status === 401 && nochmal) { await this.s.delete("access"); return this.api(method, pfad, body, false); }
    if (r.status === 429) {
      this.bremse = Math.min(BREMSE_MAX, this.bremse ? this.bremse * 2 : BREMSE_MIN);
      this.bremseBis = this.jetzt() + this.bremse;
      throw err("Sonos bremst gerade", 503);
    }
    const d = await r.json().catch(() => null);
    if (r.status === 404 || r.status === 410) throw err("Gruppe nicht mehr vorhanden", 410);
    if (!r.ok || !d || typeof d !== "object") throw err(r.status === 499 ? "Sonos kann das gerade nicht" : "Sonos antwortet nicht wie erwartet", r.status === 499 ? 409 : 502);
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
    return this.sicht();
  }
  // höchstens eine Abfrage gleichzeitig; bei einem Aussetzer gilt kurz der letzte Stand weiter
  async frisch(zwang) {
    if (!this.laeuft) this.laeuft = this.abfragen(zwang).finally(() => { this.laeuft = null; });
    try { await this.laeuft; }
    catch (e) {
      if (e.extra?.fest) throw e;                                  // nicht (mehr) verbunden, kein System im Konto
      if (!this.m.gut || this.jetzt() - this.m.gut > ALT_OK) { if (this.m.zustand !== "aus") { this.m.zustand = "aus"; this.m.gid = ""; } if (!this.m.gut) throw e; }
    }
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
    await this.waehlen();
  }
  // Gruppenliste höchstens „alt“ ms alt – nie gleichzeitig mit einer laufenden Abfrage
  async listeFrisch(alt) {
    if (this.laeuft) await this.laeuft.catch(() => {});
    if (this.jetzt() - this.m.gruppenZeit < alt) return;
    if (this.bremseBis > this.jetzt()) throw err("Sonos bremst gerade", 503);
    if (!this.laeuft) this.laeuft = this.gruppen().finally(() => { this.laeuft = null; });
    await this.laeuft;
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
  // Die Gruppe, auf die sich Räume und Favoriten beziehen: der eben (10 min) von Hand gewählte Raum, sonst was gezeigt wird,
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
  // Gruppe, die zuletzt hier gespielt hat. Gruppen mit Fernsehton (Soundbar bei laufendem Fernseher meldet „spielt“) bleiben
  // außen vor – sonst verdeckte der Fernseher die Musik in einem anderen Raum. Ein eben von Hand gewählter Raum geht vor,
  // solange dort etwas spielt oder pausiert ist.
  async waehlen() {
    const m = this.m, now = this.jetzt();
    const bisher = m.gid || (await this.sitzungLesen()).gid || "";
    const spielt = this.liste.filter(g => g.z === "spielt" && !((this.tv.get(g.id) ?? -Infinity) > now - TV_MS));
    const z = await this.zielLesen(), gz = z.pid && now - z.zeit < WAHL_MS ? this.liste.find(x => x.pids.includes(z.pid)) : null;
    const wahl = gz && (spielt.includes(gz) || (gz.z === "pause" && !this.tv.has(gz.id))) ? gz : null;
    const g = wahl || spielt.find(x => x.id === bisher) || spielt[0] || this.liste.find(x => x.id === bisher && x.z === "pause" && !this.tv.has(x.id)) || null;
    if (!g) { m.gid = ""; m.raum = ""; m.zustand = "aus"; return; }
    if (g.id !== m.gid) { m.metaZeit = 0; m.lautZeit = 0; m.zeit = 0; }
    m.gid = g.id; m.raum = g.name; m.zustand = g.z;
  }
  // Einzelheiten zur gewählten Gruppe; false = die Gruppe gibt es so nicht mehr (Räume zusammengelegt oder getrennt),
  // "tv" = dort läuft Fernsehton. War es beim letzten Mal Fernsehton, wird zuerst nur danach gesehen (eine Anfrage).
  async einzelheiten(zwang) {
    const m = this.m, now = this.jetzt();
    if (!m.gid || m.zustand === "aus") return true;
    const g = encodeURIComponent(m.gid), nurMeta = this.tv.has(m.gid), spielt = m.zustand === "spielt" && !nurMeta;
    const ende = m.meta?.dauer && spielt && m.metaGid === m.gid ? m.posZeit + (m.meta.dauer - m.pos) : Infinity;
    const brauche = {
      lage: (spielt && (zwang || now - m.zeit >= SPIEL_MS)) || (m.zustand === "pause" && !nurMeta && !m.modus),   // in der Pause nur einmal (nach einem Neustart des Dienstes)
      meta: nurMeta || m.metaGid !== m.gid || !m.meta || (spielt && (zwang || now - m.metaZeit >= META_MS || now >= ende)),
      laut: spielt && (zwang || now - m.lautZeit >= LAUT_MS),
    };
    try {
      const [lage, meta, laut] = await Promise.all([
        brauche.lage ? this.api("GET", `/groups/${g}/playback`) : null,
        brauche.meta ? this.api("GET", `/groups/${g}/playbackMetadata`) : null,
        // die Lautstärke ist Beiwerk: scheitert nur sie, bleibt der übrige Stand gültig
        brauche.laut ? this.api("GET", `/groups/${g}/groupVolume`).catch(e => { if (e.code === 410 || e.code === 503) throw e; return null; }) : null,
      ]);
      if (lage) {
        m.zustand = zustand(lage.playbackState); m.zeit = now;
        m.pos = Number.isFinite(lage.positionMillis) && lage.positionMillis >= 0 ? Math.round(lage.positionMillis) : 0; m.posZeit = now;
        const a = lage.availablePlaybackActions || {};
        m.kann = { pause: a.canPause !== false, weiter: a.canSkip !== false, zurueck: a.canSkipToPrevious !== false, spulen: a.canSeek !== false, zufall: a.canShuffle !== false, wieder: a.canRepeat !== false };
        const pm = lage.playModes || {};
        m.modus = { zufall: pm.shuffle === true, wieder: pm.repeatOne === true ? "eins" : pm.repeat === true ? "alle" : "aus" };
      }
      if (meta) {
        m.meta = titelAus(meta); m.metaGid = m.gid; m.metaZeit = now;
        if (m.meta.art === "tv") { this.tv.set(m.gid, now); return "tv"; }
        if (nurMeta) { this.tv.delete(m.gid); m.zeit = 0; m.lautZeit = 0; return this.einzelheiten(false); }   // kein Fernsehton mehr: jetzt den Rest holen
      }
      if (laut) { m.laut = Number.isFinite(laut.volume) ? Math.max(0, Math.min(100, Math.round(laut.volume))) : null; m.stumm = laut.muted === true; m.fest = laut.fixed === true; m.lautZeit = now; }
    } catch (e) {
      if (e.code !== 410) throw e;
      m.gid = ""; m.zustand = "aus"; m.meta = null; m.metaGid = "";
      return false;
    }
    return true;
  }
  async abfragen(zwang) {
    const m = this.m, now = this.jetzt();
    if (this.bremseBis > now) throw err("Sonos bremst gerade", 503);
    const aktiv = !!m.gid && m.zustand === "spielt";
    let liste = false;
    if (zwang || now - m.gruppenZeit >= (aktiv ? GRUPPEN_MS : RUHE_MS)) { await this.gruppen(); liste = true; }
    let da = await this.einzelheiten(zwang);
    // Fernsehton: eine andere spielende Gruppe nehmen, falls es eine gibt (höchstens zwei weitere Versuche)
    for (let i = 0; da === "tv" && i < 2; i++) { await this.waehlen(); da = await this.einzelheiten(zwang); }
    // Gruppe umgebaut – oder gerade nicht mehr am Spielen (Pause, Ende): nachsehen, ob (woanders) etwas läuft
    if (!liste && (!da || (aktiv && m.zustand !== "spielt"))) {
      const vorher = m.gid;
      await this.gruppen();
      if (m.gid && m.gid !== vorher) da = await this.einzelheiten(zwang);
    }
    await this.sitzungFuehren();
    m.gut = now; this.bremse = 0;
  }
  async sitzungLesen() {
    if (!this.sitzung) {
      const s = await this.s.get("sitzung");
      this.sitzung = s && typeof s === "object" ? { seit: Number(s.seit) || 0, zuletzt: Number(s.zuletzt) || 0, gid: typeof s.gid === "string" ? s.gid : "" } : { seit: 0, zuletzt: 0, gid: "" };
    }
    return this.sitzung;
  }
  // „seit“ = Beginn des laufenden Hörens: ändert sich, wenn nach mehr als 1 min Ruhe wieder etwas spielt. Die Seite zeigt
  // die große Ansicht je „seit“ einmal von selbst (kurze Unterbrechungen holen eine weggetippte Ansicht nicht zurück).
  async sitzungFuehren() {
    const m = this.m, now = this.jetzt(), s = await this.sitzungLesen();
    if (!(m.zustand === "spielt" && m.gid && m.meta && m.meta.art !== "tv")) return;
    let neu = false;
    if (!s.seit || now - s.zuletzt > SITZUNG_NEU) { s.seit = now; neu = true; }
    if (s.gid !== m.gid) { s.gid = m.gid; neu = true; }
    s.zuletzt = now;
    if (neu || now - this.gesichert >= SITZUNG_SICHERN) { this.gesichert = now; await this.s.put("sitzung", { ...s }); }
  }
  sicht() {
    const m = this.m, now = this.jetzt(), s = this.sitzung || { seit: 0, zuletzt: 0 }, t = m.meta && m.metaGid === m.gid ? m.meta : null;
    let z = m.gid && t && t.art !== "tv" ? m.zustand : "aus";
    if (z === "pause" && !(s.zuletzt && now - s.zuletzt < PAUSE_ZEIGEN)) z = "aus";
    const alt = this.bremseBis > now || (m.gut && now - m.gut > ALT_OK);
    if (z === "aus") return { verbunden: true, zustand: "aus", jetzt: now, ...(alt ? { alt: true } : {}) };
    const lied = t.art === "musik", k = m.kann || {};
    return {
      verbunden: true, zustand: z, jetzt: now, seit: s.seit, zuletzt: s.zuletzt,
      raum: m.raum, art: t.art, titel: t.titel, von: t.von, album: t.album, dienst: t.dienst,
      dauer: t.dauer, pos: Math.min(m.pos, t.dauer || m.pos), posZeit: m.posZeit,
      laut: m.fest ? null : m.laut, stumm: m.stumm,
      kann: { pause: k.pause !== false, weiter: k.weiter !== false && lied, zurueck: k.zurueck !== false && lied, laut: !m.fest && m.laut !== null,
        spulen: k.spulen !== false && lied && t.dauer > 0, zufall: k.zufall !== false && lied, wieder: k.wieder !== false && lied },
      zufall: m.modus?.zufall === true, wieder: m.modus?.wieder || "aus",
      bild: t.bildUrl ? kennung(t.bildUrl) : "",
      naechstes: t.naechstes,
      ...(alt ? { alt: true } : {}),
    };
  }

  // ---------- Bedienung: Pause, weiter spielen, nächster/voriger Titel, Lautstärke in kleinen Schritten, Zufall, Wiederholen,
  // Spulen; dazu Räume (wählen, zusammenschalten, trennen, Lautstärke je Raum) und Favoriten starten
  async befehl(body) {
    if (!(await this.s.get("refresh"))) throw err("Sonos nicht verbunden", 409);
    const was = body?.was, m = this.m;
    if (["ziel", "raumDazu", "raumWeg", "raumLaut"].includes(was)) return this.raumBefehl(was, body);
    if (was === "favorit") return this.favorit(body);
    if (!["pause", "spielen", "weiter", "zurueck", "laut", "zufall", "wieder", "spulen"].includes(was)) throw err("unbekannter Befehl", 400);
    if (!m.gid || !m.meta || m.meta.art === "tv") { await this.frisch(true); }
    if (!m.gid || !m.meta || m.meta.art === "tv") throw err("Gerade läuft nichts", 409);
    if (this.bremseBis > this.jetzt()) throw err("Sonos bremst gerade", 503);
    const g = encodeURIComponent(m.gid);
    try {
      if (was === "laut") {
        const um = body.um;
        if (!Number.isInteger(um) || um === 0 || Math.abs(um) > LAUT_SCHRITT) throw err("Lautstärke: nur kleine Schritte", 400);
        const v = await this.api("GET", `/groups/${g}/groupVolume`);
        if (v.fixed === true) throw err("Lautstärke ist fest eingestellt", 409);
        if (!Number.isFinite(v.volume)) throw err("Sonos antwortet nicht wie erwartet", 502);
        const neu = Math.max(0, Math.min(100, Math.round(v.volume) + um));
        await this.api("POST", `/groups/${g}/groupVolume`, { volume: neu });
        m.laut = neu; m.stumm = v.muted === true && um < 0; m.fest = false; m.lautZeit = this.jetzt();
        if (v.muted === true && um > 0) await this.api("POST", `/groups/${g}/groupVolume/mute`, { muted: false }).catch(() => {});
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
          if (was === "zufall") m.modus.zufall = !m.modus.zufall; else m.modus.wieder = w;   // gilt, bis der nächste Abruf es bestätigt (in der Pause fragt der Dienst den Zustand nicht ab)
        }
      } else {
        const weg = { pause: "pause", spielen: "play", weiter: "skipToNextTrack", zurueck: "skipToPreviousTrack" }[was];
        await this.api("POST", `/groups/${g}/playback/${weg}`);
      }
    } catch (e) {
      if (e.code === 410) { m.gid = ""; m.zustand = "aus"; m.gruppenZeit = 0; throw err("Die Gruppe hat sich geändert – bitte noch einmal", 409); }
      throw e;
    }
    // Sonos braucht einen Augenblick, bis der neue Stand abrufbar ist
    await this.warte(was === "pause" || was === "spielen" ? 350 : 700);
    if (this.laeuft) await this.laeuft.catch(() => {});   // eine gerade laufende Abfrage kennt den Befehl noch nicht
    m.zeit = 0; m.metaZeit = 0;
    if (was === "pause") m.zustand = "pause"; else if (["spielen", "weiter", "zurueck"].includes(was)) m.zustand = "spielt";
    if (was === "spulen") { m.pos = body.auf; m.posZeit = this.jetzt(); }
    await this.frisch(true);
    return this.sicht();
  }

  // ---------- Räume: alle Lautsprecher mit Lautstärke; „dabei“ = gehört zur Ziel-Gruppe (siehe zielGruppe)
  async raeume() {
    if (!(await this.s.get("refresh"))) throw err("Sonos nicht verbunden", 409);
    await this.listeFrisch(LISTE_KURZ);
    const now = this.jetzt();
    await Promise.all(this.spieler.filter(p => !(now - (this.rlaut.get(p.id)?.zeit ?? -Infinity) < RAUM_LAUT_MS)).map(async p => {
      try {
        const v = await this.api("GET", `/players/${encodeURIComponent(p.id)}/playerVolume`);
        this.rlaut.set(p.id, { laut: Number.isFinite(v.volume) ? Math.max(0, Math.min(100, Math.round(v.volume))) : null, stumm: v.muted === true, fest: v.fixed === true, zeit: now });
      } catch (e) { if (e.code === 503) throw e; }   // ein Raum ohne Antwort: ohne Lautstärke zeigen
    }));
    return this.raeumeSicht();
  }
  async raeumeSicht() {
    const z = await this.zielGruppe();
    return {
      ziel: z ? z.name : "", laeuft: !!z && z.id === this.m.gid && this.m.zustand !== "aus",
      raeume: this.spieler.map(p => {
        const g = this.liste.find(x => x.pids.includes(p.id)), v = this.rlaut.get(p.id);
        return { id: p.id, name: p.name, dabei: !!z && !!g && g.id === z.id, lage: g ? (this.tv.has(g.id) ? "tv" : g.z) : "weg",
          laut: v && !v.fest ? v.laut : null, stumm: !!v && v.stumm };
      }),
    };
  }
  async raumBefehl(was, body) {
    if (this.bremseBis > this.jetzt()) throw err("Sonos bremst gerade", 503);
    await this.listeFrisch(LISTE_KURZ);
    const pid = body.raum, m = this.m, now = this.jetzt();
    if (typeof pid !== "string" || !this.spieler.some(x => x.id === pid)) throw err("Raum unbekannt", 400);
    const p = encodeURIComponent(pid);
    if (was === "raumLaut") {
      const um = body.um;
      if (!Number.isInteger(um) || um === 0 || Math.abs(um) > LAUT_SCHRITT) throw err("Lautstärke: nur kleine Schritte", 400);
      const v = await this.api("GET", `/players/${p}/playerVolume`);
      if (v.fixed === true) throw err("Lautstärke ist fest eingestellt", 409);
      if (!Number.isFinite(v.volume)) throw err("Sonos antwortet nicht wie erwartet", 502);
      const neu = Math.max(0, Math.min(100, Math.round(v.volume) + um)), auf = v.muted === true && um > 0;
      await this.api("POST", `/players/${p}/playerVolume`, { volume: neu, ...(auf ? { muted: false } : {}) });
      this.rlaut.set(pid, { laut: neu, stumm: v.muted === true && !auf, fest: false, zeit: now });
      m.lautZeit = 0;   // die Lautstärke der Gruppe hat sich damit auch geändert
      return this.raeumeSicht();
    }
    const eigene = this.liste.find(x => x.pids.includes(pid));
    if (was === "ziel") {
      if (!eigene) throw err("Raum gerade nicht erreichbar", 409);
      await this.zielSetzen(pid);
      if (eigene.z !== "aus" && !this.tv.has(eigene.id)) {   // dort läuft oder pausiert etwas: die Anzeige folgt
        const s = await this.sitzungLesen();
        s.gid = eigene.id; if (!s.seit) s.seit = now; if (eigene.z === "pause") s.zuletzt = now;
        await this.s.put("sitzung", { ...s });
      }
      if (this.laeuft) await this.laeuft.catch(() => {});   // eine gerade laufende Abfrage kennt die Wahl noch nicht
      await this.frisch(true);
      return this.raeumeSicht();
    }
    const z = await this.zielGruppe();
    if (!z) throw err("Kein Raum gewählt", 409);
    const drin = z.pids.includes(pid);
    if (was === "raumDazu" ? drin : !drin) return this.raeumeSicht();   // ist schon so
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
      if (m.gid === z.id) { m.gid = neuId; if (m.metaGid === z.id) m.metaGid = neuId; }
    }
    await this.warte(800);
    m.gruppenZeit = 0; m.lautZeit = 0;
    await this.listeFrisch(0);
    return this.raeumeSicht();
  }

  // ---------- Favoriten (aus der Sonos-App, „Mein Sonos“): Liste 5 min gemerkt; Start in der Ziel-Gruppe
  async favoriten() {
    if (!(await this.s.get("refresh"))) throw err("Sonos nicht verbunden", 409);
    const now = this.jetzt();
    if (!this.fav || now - this.fav.zeit >= FAV_MS) {
      if (this.bremseBis > now) throw err("Sonos bremst gerade", 503);
      const d = await this.api("GET", `/households/${encodeURIComponent(await this.haushalt())}/favorites`);
      this.fav = { zeit: now, liste: (Array.isArray(d.items) ? d.items : []).filter(x => x && typeof x.id === "string" && x.id && x.id.length <= 100 && text(x.name)).slice(0, FAV_MAX)
        .map(x => ({ id: x.id, name: text(x.name, 80), dienst: text(x.service?.name, 40), bildUrl: bildAdresse(x.imageUrl) || bildAdresse(x.images?.[0]?.url) })) };
    }
    await this.listeFrisch(GRUPPEN_MS).catch(() => {});   // nur für den Namen des Ziels
    const z = await this.zielGruppe();
    return { ziel: z ? z.name : "", favoriten: this.fav.liste.map(f => ({ id: f.id, name: f.name, dienst: f.dienst, bild: f.bildUrl ? kennung(f.bildUrl) : "" })) };
  }
  async favorit(body) {
    if (this.bremseBis > this.jetzt()) throw err("Sonos bremst gerade", 503);
    const id = body.id, m = this.m;
    if (typeof id !== "string" || !id) throw err("Favorit unbekannt", 400);
    if (!this.fav) await this.favoriten();
    if (!this.fav.liste.some(f => f.id === id)) throw err("Favorit unbekannt", 400);   // nur, was Sonos selbst genannt hat
    await this.listeFrisch(LISTE_KURZ);
    const z = await this.zielGruppe();
    if (!z) throw err("Kein Raum gefunden", 409);
    try { await this.api("POST", `/groups/${encodeURIComponent(z.id)}/favorites`, { favoriteId: id, playOnCompletion: true, action: "REPLACE" }); }
    catch (e) {
      if (e.code === 410) { m.gruppenZeit = 0; throw err("Die Gruppe hat sich geändert – bitte noch einmal", 409); }
      throw e;
    }
    // die Anzeige folgt diesem Raum
    if (z.pids[0]) await this.zielSetzen(z.pids[0]);
    const s = await this.sitzungLesen();
    if (s.gid !== z.id) { s.gid = z.id; await this.s.put("sitzung", { ...s }); }
    this.tv.delete(z.id);
    await this.warte(1200);
    if (this.laeuft) await this.laeuft.catch(() => {});
    m.zeit = 0; m.metaZeit = 0; m.lautZeit = 0;
    await this.frisch(true);
    return this.sicht();
  }

  // ---------- Bilder: Der Dienst holt nur Adressen, die Sonos selbst genannt hat – zum laufenden Titel oder zu einem Favoriten (die Seite nennt
  // nur deren Kennung) – https, nur Bildformate, höchstens 2 MB, Weiterleitung nur einmal und nur wieder auf eine solche Adresse
  async bild(h) {
    const t = this.m.meta, titel = !!h && !!t && !!t.bildUrl && kennung(t.bildUrl) === h;
    const f = !h || titel ? null : this.fav?.liste.find(x => x.bildUrl && kennung(x.bildUrl) === h);   // Bilder der Favoriten: gleiche Regeln
    if (!titel && !f) throw err("kein Bild", 404);
    if (this.bildPuffer && this.bildPuffer.h === h) return this.bildPuffer;
    let u = titel ? t.bildUrl : f.bildUrl, r;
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
    if (titel) this.bildPuffer = b;   // gemerkt wird nur das Bild des laufenden Titels (die Seite merkt sich die übrigen)
    return b;
  }
}
