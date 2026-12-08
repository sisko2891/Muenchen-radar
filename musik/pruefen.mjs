// Prüfung des Musik-Dienstes ohne Netz: Sonos ist nachgestellt, alle Daten sind erfunden.  Aufruf:  node musik/pruefen.mjs
import { Musik, SONOS_LOGIN, SONOS_API, text, zustand, bildAdresse, kennung, titelAus } from "./kern.js";

let ok = 0, fehl = 0;
const eq = (name, ist, soll) => {
  const a = typeof ist === "object" ? JSON.stringify(ist) : ist, b = typeof soll === "object" ? JSON.stringify(soll) : soll;
  if (a === b) ok++; else { fehl++; console.log("FEHLER", name, "\n  ist :", a, "\n  soll:", b); }
};
const wirft = async (name, fn, code) => {
  try { await fn(); fehl++; console.log("FEHLER", name, "(kein Fehler geworfen)"); }
  catch (e) { if (e.code === code) ok++; else { fehl++; console.log("FEHLER", name, e.message, e.code); } }
};

// ---------- reine Bausteine
eq("Text: Steuerzeichen und Länge", text("  A\u0000B\n‮C  "), "A B C");
eq("Text: gekürzt", text("x".repeat(300)).length, 160);
eq("Text: kein Text", text(5), "");
eq("Zustand spielt", zustand("PLAYBACK_STATE_PLAYING"), "spielt");
eq("Zustand lädt", zustand("PLAYBACK_STATE_BUFFERING"), "spielt");
eq("Zustand Pause", zustand("PLAYBACK_STATE_PAUSED"), "pause");
eq("Zustand Ruhe", zustand("PLAYBACK_STATE_IDLE"), "aus");
eq("Bild https", bildAdresse("https://bilder.example.com/a/b.jpg?x=1"), "https://bilder.example.com/a/b.jpg?x=1");
eq("Bild http abgelehnt", bildAdresse("http://bilder.example.com/a.jpg"), "");
eq("Bild Heimnetz abgelehnt", bildAdresse("http://192.168.1.20:1400/getaa?s=1"), "");
eq("Bild IP abgelehnt", bildAdresse("https://10.0.0.5/a.jpg"), "");
eq("Bild Port abgelehnt", bildAdresse("https://bilder.example.com:8443/a.jpg"), "");
eq("Bild Zugang abgelehnt", bildAdresse("https://a:b@bilder.example.com/a.jpg"), "");
eq("Bild localhost abgelehnt", bildAdresse("https://localhost/a.jpg"), "");
eq("Bild .local abgelehnt", bildAdresse("https://box.local/a.jpg"), "");
eq("Bild Unsinn", bildAdresse("kein Link"), "");
eq("Kennung stabil", kennung("abc") === kennung("abc") && kennung("abc") !== kennung("abd") && /^[0-9a-f]{16}$/.test(kennung("abc")), true);
const META = {
  container: { name: "Atlas der Nächte", type: "album", service: { name: "Musikdienst" } },
  currentItem: { track: { type: "track", name: "Nordlicht über Aubing", imageUrl: "https://bilder.example.com/cover1.jpg", album: { name: "Atlas der Nächte" }, artist: { name: "Die Kartografen" }, service: { name: "Musikdienst" }, durationMillis: 221000 } },
  nextItem: { track: { name: "Gleis ohne Ende", artist: { name: "Die Kartografen" } } },
};
eq("Titel Musik", titelAus(META), { art: "musik", titel: "Nordlicht über Aubing", von: "Die Kartografen", album: "Atlas der Nächte", dienst: "Musikdienst", dauer: 221000, bildUrl: "https://bilder.example.com/cover1.jpg", naechstes: { titel: "Gleis ohne Ende", von: "Die Kartografen" } });
const RADIO = { container: { name: "Radio Beispiel", type: "station.broadcast", imageUrl: "http://192.168.1.20:1400/getaa?x" }, streamInfo: "Die Kartografen - Nordlicht", currentItem: { track: { type: "track" } } };
eq("Titel Radio", titelAus(RADIO), { art: "radio", titel: "Die Kartografen - Nordlicht", von: "Radio Beispiel", album: "", dienst: "", dauer: 0, bildUrl: "", naechstes: null });
eq("Titel Fernsehton", titelAus({ container: { name: "TV Audio", type: "linein.homeTheater.hdmi" } }).art, "tv");
eq("Titel Eingang", titelAus({ container: { type: "linein" } }), { art: "eingang", titel: "Eingang", von: "", album: "", dienst: "", dauer: 0, bildUrl: "", naechstes: null });
eq("Titel leer", titelAus(null).titel, "");

// ---------- nachgestelltes Sonos
function welt() {
  const w = {
    uhr: 1_800_000_000_000, anfragen: [], speicher: new Map(),
    tokenNr: 0, tokenOk: true, grund: "invalid_grant", gueltig: new Set(), status429: false, netzAus: false,
    haushalte: [{ id: "Sonos_H1" }],
    gruppen: [{ id: "G1:1", name: "Wohnzimmer", playbackState: "PLAYBACK_STATE_IDLE", coordinatorId: "P1", playerIds: ["P1"] }, { id: "G2:1", name: "Küche", playbackState: "PLAYBACK_STATE_IDLE", coordinatorId: "P2", playerIds: ["P2"] }],
    spieler: [{ id: "P1", name: "Wohnzimmer" }, { id: "P2", name: "Küche" }, { id: "P3", name: "Bad" }],
    rlaut: { P1: { volume: 24, muted: false, fixed: false }, P2: { volume: 10, muted: false, fixed: false }, P3: { volume: 15, muted: true, fixed: false } },
    favoriten: [{ id: "7", name: "Radio Beispiel", service: { name: "Radiodienst" }, imageUrl: "https://bilder.example.com/fav7.png" }, { id: "12", name: "Abendliste", description: "Liste", service: { name: "Musikdienst" }, images: [{ url: "https://bilder.example.com/fav12.jpg" }] },
      { id: "13", name: "Ohne Bild", imageUrl: "http://192.168.1.20:1400/getaa?f" }, { id: "", name: "kaputt" }, { name: "auch kaputt" }],
    umbau: 1,
    lage: { "G1:1": { playbackState: "PLAYBACK_STATE_IDLE", positionMillis: 0, playModes: { repeat: false, repeatOne: false, shuffle: false, crossfade: false }, availablePlaybackActions: { canPause: true, canSkip: true, canSkipToPrevious: true, canSeek: true, canShuffle: true, canRepeat: true } } },
    meta: { "G1:1": META, "G2:1": RADIO },
    laut: { "G1:1": { volume: 24, muted: false, fixed: false }, "G2:1": { volume: 10, muted: false, fixed: false } },
    befehle: [], bild: { status: 200, art: "image/jpeg", daten: new Uint8Array([255, 216, 255, 1, 2, 3]) },
  };
  const antwort = (status, body, kopf = {}) => new Response(body === undefined ? null : typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...kopf } });
  w.hole = async (u, o = {}) => {
    const url = new URL(u), m = o.method || "GET";
    w.anfragen.push(m + " " + url.origin + url.pathname);
    if (w.netzAus) throw new Error("kein Netz");
    if (u === `${SONOS_LOGIN}/access`) {
      if (!/^Basic /.test(o.headers.Authorization) || atob(o.headers.Authorization.slice(6)) !== "schluessel:geheim") return antwort(401, { error: "invalid_client" });
      const p = new URLSearchParams(o.body);
      w.letzterTausch = Object.fromEntries(p);
      const gut = w.tokenOk && (p.get("grant_type") === "authorization_code" ? p.get("code") === "code-1" && p.get("redirect_uri") === "https://musik.example/callback" : p.get("refresh_token") === "r" + w.tokenNr);
      if (!gut) return antwort(400, { error: w.grund });
      w.tokenNr++; w.gueltig = new Set(["a" + w.tokenNr]);
      return antwort(200, { access_token: "a" + w.tokenNr, token_type: "Bearer", expires_in: 86400, refresh_token: "r" + w.tokenNr, scope: "playback-control-all" });
    }
    if (url.origin + "/control/api/v1" === SONOS_API && url.pathname.startsWith("/control/api/v1/")) {
      if (w.status429) return antwort(429, { errorCode: "ERROR_RATE_LIMIT" });
      if (!w.gueltig.has(String(o.headers.Authorization).replace(/^Bearer /, ""))) return antwort(401, {});
      const pf = decodeURIComponent(url.pathname.slice("/control/api/v1".length));
      let x;
      if (pf === "/households") return antwort(200, { households: w.haushalte });
      if ((x = pf.match(/^\/households\/([^/]+)\/groups$/))) return x[1] === "Sonos_H1" ? antwort(200, { groups: w.gruppen, players: w.spieler }) : antwort(404, { errorCode: "ERROR_RESOURCE_GONE" });
      if (pf === "/households/Sonos_H1/favorites") return antwort(200, { version: "v1", items: w.favoriten });
      if ((x = pf.match(/^\/players\/([^/]+)\/playerVolume$/))) {
        const v = w.rlaut[x[1]];
        if (!v) return antwort(404, { errorCode: "ERROR_RESOURCE_GONE" });
        if (m === "GET") return antwort(200, v);
        const b = JSON.parse(o.body); v.volume = b.volume; if ("muted" in b) v.muted = b.muted;
        w.befehle.push("raum " + x[1] + " " + v.volume + ("muted" in b ? " stumm " + b.muted : "")); return antwort(200, {});
      }
      if ((x = pf.match(/^\/groups\/([^/]+)\/(.+)$/))) {
        const g = x[1], rest = x[2];
        if (!w.gruppen.some(y => y.id === g)) return antwort(410, { errorCode: "ERROR_RESOURCE_GONE" });
        if (rest === "playback" && m === "GET") return antwort(200, w.lage[g] || { playbackState: "PLAYBACK_STATE_IDLE" });
        if (rest === "playbackMetadata") return antwort(200, w.meta[g] || {});
        if (rest === "groupVolume" && m === "GET") return antwort(200, w.laut[g]);
        if (rest === "groupVolume" && m === "POST") { w.laut[g].volume = JSON.parse(o.body).volume; w.befehle.push("laut " + w.laut[g].volume); return antwort(200, {}); }
        if (rest === "groupVolume/mute" && m === "POST") { w.laut[g].muted = JSON.parse(o.body).muted; w.befehle.push("stumm " + w.laut[g].muted); return antwort(200, {}); }
        if (rest === "favorites" && m === "POST") {
          const b = JSON.parse(o.body); w.befehle.push("favorit " + g + " " + JSON.stringify(b));
          if (!w.favoriten.some(f => f.id === b.favoriteId)) return antwort(400, { errorCode: "ERROR_INVALID_OBJECT_ID" });
          if (b.playOnCompletion && !w.favLangsam) w.spiel(g, "PLAYING", 0);
          return antwort(200, {});
        }
        if (rest === "groups/modifyGroupMembers" && m === "POST") {
          // wie bei Sonos: erst dazu, dann weg; geht der führende Raum, bekommt die Gruppe eine neue Kennung
          const b = JSON.parse(o.body), gr = w.gruppen.find(y => y.id === g); w.befehle.push("umbau " + g + " " + JSON.stringify(b));
          for (const pid of b.playerIdsToAdd || []) {
            for (const y of w.gruppen) y.playerIds = y.playerIds.filter(q => q !== pid);
            gr.playerIds.push(pid);
          }
          for (const pid of b.playerIdsToRemove || []) {
            gr.playerIds = gr.playerIds.filter(q => q !== pid);
            w.gruppen.push({ id: "GN" + ++w.umbau + ":1", name: w.spieler.find(q => q.id === pid).name, playbackState: "PLAYBACK_STATE_IDLE", coordinatorId: pid, playerIds: [pid] });
            if (gr.coordinatorId === pid) {
              const neu = "GN" + ++w.umbau + ":1";
              for (const k of ["lage", "meta", "laut"]) { w[k][neu] = w[k][gr.id]; }
              gr.id = neu; gr.coordinatorId = gr.playerIds[0];
            }
          }
          w.gruppen = w.gruppen.filter(y => y.playerIds.length);
          gr.name = w.spieler.find(q => q.id === gr.coordinatorId).name + (gr.playerIds.length > 1 ? " + " + (gr.playerIds.length - 1) : "");
          return antwort(200, { group: { id: gr.id, name: gr.name, coordinatorId: gr.coordinatorId, playerIds: gr.playerIds } });
        }
        if (rest === "playback/playMode" && m === "POST") {
          const b = JSON.parse(o.body); w.befehle.push("modus " + JSON.stringify(b.playModes));
          w.lage[g].playModes = { ...w.lage[g].playModes, ...b.playModes };
          return antwort(200, {});
        }
        if (rest === "playback/seek" && m === "POST") {
          const b = JSON.parse(o.body); w.befehle.push("spulen " + b.positionMillis);
          w.lage[g].positionMillis = b.positionMillis;
          return antwort(200, {});
        }
        if (m === "POST" && /^playback\//.test(rest)) {
          w.befehle.push(rest.slice(9));
          if (rest === "playback/pause") w.spiel(g, "PAUSED"); else if (rest === "playback/play") w.spiel(g, "PLAYING");
          return antwort(200, {});
        }
      }
      return antwort(404, {});
    }
    if (url.hostname === "bilder.example.com") return w.bild.status === 302 ? antwort(302, undefined, { Location: w.bild.ziel }) : antwort(w.bild.status, w.bild.daten, { "Content-Type": w.bild.art });
    if (url.hostname === "cdn.example.org") return antwort(200, new Uint8Array([137, 80, 78, 71]), { "Content-Type": "image/png" });
    throw new Error("unerwartete Adresse " + u);
  };
  w.spiel = (g, z, pos) => {
    w.gruppen.find(y => y.id === g).playbackState = "PLAYBACK_STATE_" + z;
    w.lage[g] = { ...(w.lage[g] || { availablePlaybackActions: {}, playModes: {} }), playbackState: "PLAYBACK_STATE_" + z, positionMillis: pos ?? w.lage[g]?.positionMillis ?? 0 };
  };
  const sp = { get: async k => (w.speicher.has(k) ? structuredClone(w.speicher.get(k)) : undefined), put: async (k, v) => { w.speicher.set(k, structuredClone(v)); }, delete: async k => w.speicher.delete(k) };
  w.neu = (env = { SONOS_KEY: "schluessel", SONOS_SECRET: "geheim" }) => new Musik({ speicher: sp, env, hole: w.hole, jetzt: () => w.uhr, warte: async () => {} });
  w.k = w.neu();
  w.seit = () => { const n = w.anfragen.length; return () => w.anfragen.slice(n).map(a => decodeURIComponent(a.replace(SONOS_API, "").replace("https://api.sonos.com", ""))); };
  return w;
}
const stateAus = link => new URL(link).searchParams.get("state");
async function verbunden() {
  const w = welt();
  const { link } = await w.k.verbinden("https://musik.example");
  await w.k.rueck(new URL("https://musik.example/callback?state=" + stateAus(link) + "&code=code-1"));
  return w;
}

// ---------- Anmeldung
{
  const w = welt();
  eq("Status ohne Zugang", await w.k.status(), { verbunden: false, eingerichtet: true });
  eq("Status ohne Secrets", await w.neu({}).status(), { verbunden: false, eingerichtet: false });
  await wirft("Verbinden ohne Secrets", () => w.neu({}).verbinden("https://musik.example"), 501);
  eq("ohne Zugang keine Anfrage an Sonos", w.anfragen.length, 0);
  const { link } = await w.k.verbinden("https://musik.example"), q = new URL(link).searchParams;
  eq("Link: Adresse", link.startsWith(SONOS_LOGIN + "?"), true);
  eq("Link: Angaben", [q.get("client_id"), q.get("response_type"), q.get("scope"), q.get("redirect_uri")], ["schluessel", "code", "playback-control-all", "https://musik.example/callback"]);
  eq("Link: kein Geheimnis", link.includes("geheim"), false);
  eq("Rücksprung falsche Kennung", (await w.k.rueck(new URL("https://musik.example/callback?state=falsch&code=code-1")))[0], "Anmeldung abgelaufen");
  eq("Rücksprung falsche Kennung: kein Tausch", w.anfragen.length, 0);
  eq("Rücksprung ohne Code", (await w.k.rueck(new URL("https://musik.example/callback?state=" + q.get("state"))))[0], "Anmeldung abgebrochen");
  eq("Kennung nur einmal", (await w.k.rueck(new URL("https://musik.example/callback?state=" + q.get("state") + "&code=code-1")))[0], "Anmeldung abgelaufen");
  const l2 = (await w.k.verbinden("https://musik.example")).link;
  w.uhr += 11 * 60e3;
  eq("Kennung nach 10 min ungültig", (await w.k.rueck(new URL("https://musik.example/callback?state=" + stateAus(l2) + "&code=code-1")))[0], "Anmeldung abgelaufen");
  const l3 = (await w.k.verbinden("https://musik.example")).link;
  eq("falscher Code", (await w.k.rueck(new URL("https://musik.example/callback?state=" + stateAus(l3) + "&code=falsch")))[0], "Verbindung fehlgeschlagen");
  eq("falscher Code: nichts gespeichert", w.speicher.has("refresh"), false);
  const l4 = (await w.k.verbinden("https://musik.example")).link;
  eq("Rücksprung gut", (await w.k.rueck(new URL("https://musik.example/callback?state=" + stateAus(l4) + "&code=code-1")))[0], "Sonos verbunden ✓");
  eq("Tausch: Angaben", w.letzterTausch, { grant_type: "authorization_code", code: "code-1", redirect_uri: "https://musik.example/callback" });
  eq("Zugang gespeichert", [w.speicher.get("refresh"), w.speicher.get("access").t, w.speicher.get("haushalt"), w.speicher.has("state")], ["r1", "a1", "Sonos_H1", false]);
  const w2 = welt(); w2.haushalte = [];
  const l5 = (await w2.k.verbinden("https://musik.example")).link;
  eq("Konto ohne System", (await w2.k.rueck(new URL("https://musik.example/callback?state=" + stateAus(l5) + "&code=code-1")))[0], "Kein Sonos-System gefunden");
}

// ---------- Ruhe, Start, Verlauf
{
  const w = await verbunden();
  let n = w.seit();
  eq("Ruhe", await w.k.status(), { verbunden: true, zustand: "aus", jetzt: w.uhr });
  eq("Ruhe: nur die Gruppenliste", n(), ["GET /households/Sonos_H1/groups"]);
  n = w.seit(); w.uhr += 3000; await w.k.status();
  eq("Ruhe: nach 3 s keine neue Anfrage", n(), []);
  w.uhr += 6000; n = w.seit(); await w.k.status();
  eq("Ruhe: nach 9 s wieder die Liste", n().length, 1);

  w.spiel("G1:1", "PLAYING", 84000); w.uhr += 9000; n = w.seit();
  const t0 = w.uhr, s = await w.k.status();
  eq("Start", s, { verbunden: true, zustand: "spielt", jetzt: t0, seit: t0, zuletzt: t0, raum: "Wohnzimmer", art: "musik", titel: "Nordlicht über Aubing", von: "Die Kartografen", album: "Atlas der Nächte", dienst: "Musikdienst",
    dauer: 221000, pos: 84000, posZeit: t0, laut: 24, stumm: false, kann: { pause: true, weiter: true, zurueck: true, laut: true, spulen: true, zufall: true, wieder: true }, zufall: false, wieder: "aus", bild: kennung("https://bilder.example.com/cover1.jpg"), naechstes: { titel: "Gleis ohne Ende", von: "Die Kartografen" } });
  eq("Start: Liste + drei Einzelheiten", n().sort(), ["GET /groups/G1:1/groupVolume", "GET /groups/G1:1/playback", "GET /groups/G1:1/playbackMetadata", "GET /households/Sonos_H1/groups"]);
  eq("Sitzung gespeichert", w.speicher.get("sitzung"), { seit: t0, zuletzt: t0, gid: "G1:1" });
  eq("Antwort ohne Bild-Adresse", JSON.stringify(s).includes("example.com"), false);
  n = w.seit(); w.uhr += 2000; await w.k.status();
  eq("Spielen: nach 2 s nichts Neues", n(), []);
  w.uhr += 3000; w.lage["G1:1"].positionMillis = 89000; n = w.seit();
  eq("Spielen: nach 5 s Position neu", (await w.k.status()).pos, 89000);
  eq("Spielen: nur der Zustand", n(), ["GET /groups/G1:1/playback"]);
  w.uhr += 11000; n = w.seit(); await w.k.status();
  eq("Spielen: nach 16 s auch Titelangaben", n().sort(), ["GET /groups/G1:1/playback", "GET /groups/G1:1/playbackMetadata"]);
  // Titel laut Uhr zu Ende → Titelangaben sofort neu
  w.lage["G1:1"].positionMillis = 219000; w.uhr += 5000; await w.k.status();
  w.meta["G1:1"] = { ...META, currentItem: { track: { ...META.currentItem.track, name: "Gleis ohne Ende", durationMillis: 180000 } }, nextItem: null };
  w.lage["G1:1"].positionMillis = 2000; w.uhr += 5000; n = w.seit();
  const s2 = await w.k.status();
  eq("Titelwechsel", [s2.titel, s2.dauer, s2.pos, s2.naechstes, s2.seit], ["Gleis ohne Ende", 180000, 2000, null, t0]);
  eq("Titelwechsel: Angaben vor Ablauf der 15 s geholt", n().includes("GET /groups/G1:1/playbackMetadata"), true);

  // Pause: sofort erkannt, Kachel bleibt 10 min, „seit“ bleibt bei kurzer Unterbrechung
  w.spiel("G1:1", "PAUSED"); w.uhr += 5000; const tp = w.uhr - 5000;
  const s3 = await w.k.status();
  eq("Pause", [s3.zustand, s3.titel, s3.seit, s3.zuletzt], ["pause", "Gleis ohne Ende", t0, tp]);
  w.spiel("G1:1", "PLAYING"); w.uhr += 20000;
  eq("weiter nach 25 s: gleiche Sitzung", (await w.k.status()).seit, t0);
  w.spiel("G1:1", "PAUSED"); w.uhr += 5000; await w.k.status();
  w.uhr += 9 * 60e3;
  eq("Pause nach 9 min noch gezeigt", (await w.k.status()).zustand, "pause");
  w.uhr += 2 * 60e3;
  eq("Pause nach 11 min: aus", await w.k.status(), { verbunden: true, zustand: "aus", jetzt: w.uhr });
  w.spiel("G1:1", "PLAYING"); w.uhr += 10000;
  const s4 = await w.k.status();
  eq("Neustart nach langer Pause: neue Sitzung", [s4.zustand, s4.seit], ["spielt", w.uhr]);

  // Dienst neu gestartet (Speicher bleibt): Sitzung bleibt, die pausierte Gruppe wird wiedergefunden
  w.uhr += 5000; await w.k.status(); const seit4 = s4.seit;
  w.k = w.neu(); w.uhr += 5000;
  eq("nach Neustart des Dienstes: gleiche Sitzung", (await w.k.status()).seit, seit4);
  w.spiel("G1:1", "PAUSED"); w.uhr += 5000; await w.k.status();
  w.k = w.neu(); w.uhr += 30000;
  const s5 = await w.k.status();
  eq("nach Neustart in der Pause: Titel wieder da", [s5.zustand, s5.titel], ["pause", "Gleis ohne Ende"]);
}

// ---------- zwei Räume, Gruppenwechsel, Fernsehton, Radio
{
  const w = await verbunden();
  w.spiel("G2:1", "PLAYING"); w.uhr += 10000;
  let s = await w.k.status();
  eq("Radio in der Küche", [s.zustand, s.raum, s.art, s.titel, s.von, s.bild, s.dauer, s.kann.weiter, s.kann.zurueck, s.kann.pause], ["spielt", "Küche", "radio", "Die Kartografen - Nordlicht", "Radio Beispiel", "", 0, false, false, true]);
  w.spiel("G1:1", "PLAYING"); w.uhr += 31000;
  eq("zweiter Raum startet: der erste bleibt", (await w.k.status()).raum, "Küche");
  w.spiel("G2:1", "IDLE"); w.uhr += 5000;
  s = await w.k.status();
  eq("erster Raum endet: Wechsel zum zweiten, sofort mit Titel", [s.zustand, s.raum, s.titel], ["spielt", "Wohnzimmer", "Nordlicht über Aubing"]);
  // Räume zusammengelegt: neue Gruppen-Kennung
  w.gruppen = [{ id: "G1:2", name: "Wohnzimmer + 1", playbackState: "PLAYBACK_STATE_PLAYING" }];
  w.lage["G1:2"] = { playbackState: "PLAYBACK_STATE_PLAYING", positionMillis: 5000, availablePlaybackActions: {} }; w.meta["G1:2"] = META; w.laut["G1:2"] = { volume: 30, muted: false, fixed: false };
  w.uhr += 5000;
  s = await w.k.status();
  eq("Gruppe umgebaut: neue Gruppe gefunden", [s.zustand, s.raum, s.laut], ["spielt", "Wohnzimmer + 1", 30]);
  // Fernsehton
  w.meta["G1:2"] = { container: { name: "TV Audio", type: "linein.homeTheater.hdmi" } }; w.uhr += 16000;
  eq("Fernsehton wird nicht gezeigt", (await w.k.status()).zustand, "aus");
  await wirft("Fernsehton: kein Befehl", () => w.k.befehl({ was: "pause" }), 409);
  // feste Lautstärke
  w.meta["G1:2"] = META; w.laut["G1:2"].fixed = true; w.uhr += 31000;
  s = await w.k.status();
  eq("feste Lautstärke", [s.laut, s.kann.laut], [null, false]);
  await wirft("feste Lautstärke: kein Ändern", () => w.k.befehl({ was: "laut", um: 2 }), 409);
}

// ---------- Fernseher an (Soundbar meldet „spielt“) und Musik in einem anderen Raum
{
  const w = await verbunden(), TV = { container: { name: "TV Audio", type: "linein.homeTheater.hdmi" } };
  w.meta["G1:1"] = TV; w.spiel("G1:1", "PLAYING"); w.uhr += 10000;
  let n = w.seit();
  eq("nur Fernsehton: aus", (await w.k.status()).zustand, "aus");
  eq("nur Fernsehton: keine Sitzung", w.speicher.has("sitzung"), false);
  n = w.seit(); w.uhr += 9000; await w.k.status(); w.uhr += 9000; await w.k.status();
  eq("Fernsehton: 30 s lang nur die Gruppenliste", n(), ["GET /households/Sonos_H1/groups", "GET /households/Sonos_H1/groups"]);
  w.uhr += 15000; n = w.seit(); await w.k.status();
  eq("Fernsehton: danach eine Anfrage zum Nachsehen", n().sort(), ["GET /groups/G1:1/playbackMetadata", "GET /households/Sonos_H1/groups"]);
  w.spiel("G2:1", "PLAYING"); w.uhr += 9000;
  let s = await w.k.status();
  eq("Fernseher an, Radio in der Küche: die Küche wird gezeigt", [s.zustand, s.raum, s.art], ["spielt", "Küche", "radio"]);
  w.uhr += 40000; s = await w.k.status();
  eq("… bleibt bei der Küche", [s.zustand, s.raum], ["spielt", "Küche"]);
  w.spiel("G2:1", "IDLE"); w.uhr += 5000;
  eq("Küche aus, Fernseher läuft: aus", (await w.k.status()).zustand, "aus");
  w.meta["G1:1"] = META; w.uhr += 31000; s = await w.k.status();
  eq("statt Fernsehton jetzt Musik auf der Soundbar: wird gezeigt, mit Lautstärke", [s.zustand, s.raum, s.titel, s.laut], ["spielt", "Wohnzimmer", "Nordlicht über Aubing", 24]);
  // Fernseher zuerst in der Liste, Musik läuft schon: der Fernseher verdrängt sie nicht
  const v = await verbunden();
  v.spiel("G2:1", "PLAYING"); v.uhr += 10000; await v.k.status();
  v.meta["G1:1"] = TV; v.spiel("G1:1", "PLAYING"); v.uhr += 31000;
  eq("Fernseher kommt dazu: Musik bleibt", (await v.k.status()).raum, "Küche");
}

// ---------- Befehle
{
  const w = await verbunden();
  await wirft("Befehl ohne Musik", () => w.k.befehl({ was: "pause" }), 409);
  w.spiel("G1:1", "PLAYING", 1000); w.uhr += 10000; await w.k.status();
  await wirft("unbekannter Befehl", () => w.k.befehl({ was: "loeschen" }), 400);
  await wirft("kein Befehl", () => w.k.befehl({}), 400);
  let s = await w.k.befehl({ was: "pause" });
  eq("Pause", [w.befehle.at(-1), s.zustand], ["pause", "pause"]);
  s = await w.k.befehl({ was: "spielen" });
  eq("Weiter spielen", [w.befehle.at(-1), s.zustand], ["play", "spielt"]);
  await w.k.befehl({ was: "weiter" }); eq("nächster Titel", w.befehle.at(-1), "skipToNextTrack");
  await w.k.befehl({ was: "zurueck" }); eq("voriger Titel", w.befehle.at(-1), "skipToPreviousTrack");
  s = await w.k.befehl({ was: "laut", um: 3 });
  eq("lauter", [w.befehle.at(-1), s.laut], ["laut 27", 27]);
  s = await w.k.befehl({ was: "laut", um: -5 });
  eq("leiser", [w.befehle.at(-1), s.laut], ["laut 22", 22]);
  for (const um of [6, -6, 0, 1.5, "3", null, 100]) await wirft("Lautstärke nur in kleinen Schritten: " + um, () => w.k.befehl({ was: "laut", um }), 400);
  eq("kein Sprung ausgeführt", w.laut["G1:1"].volume, 22);
  w.laut["G1:1"].volume = 99; s = await w.k.befehl({ was: "laut", um: 5 }); eq("oben begrenzt", s.laut, 100);
  w.laut["G1:1"].volume = 2; s = await w.k.befehl({ was: "laut", um: -5 }); eq("unten begrenzt", s.laut, 0);
  w.laut["G1:1"] = { volume: 10, muted: true, fixed: false }; await w.k.befehl({ was: "laut", um: 2 });
  eq("lauter hebt stumm auf", w.befehle.slice(-2), ["laut 12", "stumm false"]);
  // Gruppe inzwischen umgebaut
  w.gruppen = [{ id: "G1:9", name: "Wohnzimmer", playbackState: "PLAYBACK_STATE_PLAYING" }];
  await wirft("Befehl an verschwundene Gruppe", () => w.k.befehl({ was: "pause" }), 409);
  const w0 = welt();
  await wirft("Befehl ohne Zugang", () => w0.k.befehl({ was: "pause" }), 409);
  eq("Befehl ohne Zugang: keine Anfrage", w0.anfragen.length, 0);
}

// ---------- Schlüssel erneuern, Freigabe entzogen, Bremse, Aussetzer, Trennen
{
  const w = await verbunden();
  w.spiel("G1:1", "PLAYING"); w.uhr += 10000; await w.k.status();
  w.uhr += 25 * 3600e3;   // Schlüssel abgelaufen
  let n = w.seit(), s = await w.k.status();
  eq("Schlüssel erneuert", [s.zustand, w.speicher.get("refresh"), w.speicher.get("access").t, n().filter(a => a.includes("/oauth/access")).length], ["spielt", "r2", "a2", 1]);
  w.gueltig = new Set(); w.uhr += 10000;   // Sonos erklärt den Schlüssel vorzeitig für ungültig → einmal erneuern
  s = await w.k.status();
  eq("401: einmal erneuert und wiederholt", [s.zustand, w.speicher.get("access").t], ["spielt", "a3"]);
  // gleichzeitig: nur eine Erneuerung
  w.uhr += 25 * 3600e3; n = w.seit();
  await Promise.all([w.k.token(), w.k.token(), w.k.token()]);
  eq("nur eine Erneuerung gleichzeitig", n().length, 1);
  await w.k.status();
  // Bremse
  w.status429 = true; w.uhr += 10000; n = w.seit();
  s = await w.k.status();
  eq("Bremse: letzter Stand bleibt kurz", [s.zustand, s.alt], ["spielt", true]);
  w.uhr += 10000; const vor = w.anfragen.length; await w.k.status();
  eq("Bremse: 1 min keine Anfrage", w.anfragen.length, vor);
  await wirft("Bremse: kein Befehl", () => w.k.befehl({ was: "pause" }), 503);
  w.uhr += 30000;
  eq("Bremse: nach 30 s ohne Stand → aus", (await w.k.status()).zustand, "aus");
  w.status429 = false; w.uhr += 30000;
  eq("Bremse vorbei", (await w.k.status()).zustand, "spielt");
  // Netz weg
  w.netzAus = true; w.uhr += 10000;
  eq("Aussetzer: letzter Stand", (await w.k.status()).zustand, "spielt");
  w.uhr += 40000;
  eq("Aussetzer länger: aus", (await w.k.status()).zustand, "aus");
  w.netzAus = false; w.uhr += 10000;
  eq("Netz wieder da", (await w.k.status()).zustand, "spielt");
  // Freigabe entzogen
  w.tokenOk = false; w.uhr += 25 * 3600e3;
  await wirft("Freigabe entzogen", () => w.k.status(), 409);
  eq("danach: nicht verbunden, mit Hinweis", await w.k.status(), { verbunden: false, eingerichtet: true, verloren: true });
  eq("Zugang gelöscht", [w.speicher.has("refresh"), w.speicher.has("access")], [false, false]);
  // vorübergehender Fehler beim Erneuern löscht nichts
  const v = await verbunden(); v.tokenOk = false; v.grund = "server_error"; v.uhr += 25 * 3600e3;
  await wirft("Erneuern scheitert vorübergehend", () => v.k.status(), 502);
  eq("Zugang bleibt", v.speicher.get("refresh"), "r1");
  // Trennen
  const t = await verbunden();
  eq("Trennen", await t.k.trennen(), { ok: true });
  eq("Trennen: Speicher leer", [...t.speicher.keys()], []);
  eq("nach dem Trennen", await t.k.status(), { verbunden: false, eingerichtet: true });
  // erster Abruf scheitert: Fehler statt erfundener Ruhe
  const e = await verbunden(); e.netzAus = true;
  await wirft("erster Abruf ohne Netz", () => e.k.status(), 502);
}

// ---------- Titelbild
{
  const w = await verbunden();
  await wirft("Bild ohne Musik", () => w.k.bild("abc"), 404);
  w.spiel("G1:1", "PLAYING"); w.uhr += 10000;
  const h = (await w.k.status()).bild;
  await wirft("Bild: falsche Kennung", () => w.k.bild("0000000000000000"), 404);
  await wirft("Bild: fremde Adresse statt Kennung", () => w.k.bild("https://boese.example/x.jpg"), 404);
  let n = w.seit(), b = await w.k.bild(h);
  eq("Bild geholt", [b.art, [...b.daten], n()], ["image/jpeg", [255, 216, 255, 1, 2, 3], ["GET https://bilder.example.com/cover1.jpg"]]);
  n = w.seit(); await w.k.bild(h);
  eq("Bild: zweites Mal aus dem Zwischenspeicher", n(), []);
  const pruef = async (name, bild) => { const x = await verbunden(); x.bild = bild; x.spiel("G1:1", "PLAYING"); x.uhr += 10000; const hh = (await x.k.status()).bild; await wirft(name, () => x.k.bild(hh), 404); };
  await pruef("Bild: kein Bildformat", { status: 200, art: "text/html", daten: new Uint8Array([60, 33]) });
  await pruef("Bild: SVG abgelehnt", { status: 200, art: "image/svg+xml", daten: new Uint8Array([60, 115]) });
  await pruef("Bild: zu groß", { status: 200, art: "image/jpeg", daten: new Uint8Array(2_000_001) });
  await pruef("Bild: Fehler der Quelle", { status: 404, art: "image/jpeg", daten: new Uint8Array([1]) });
  await pruef("Bild: leer", { status: 200, art: "image/png", daten: new Uint8Array(0) });
  await pruef("Bild: Weiterleitung ins Heimnetz", { status: 302, ziel: "http://192.168.1.20:1400/getaa" });
  await pruef("Bild: Weiterleitung auf http", { status: 302, ziel: "http://cdn.example.org/a.png" });
  const x = await verbunden(); x.bild = { status: 302, ziel: "https://cdn.example.org/a.png" }; x.spiel("G1:1", "PLAYING"); x.uhr += 10000;
  eq("Bild: eine Weiterleitung auf https ist erlaubt", (await x.k.bild((await x.k.status()).bild)).art, "image/png");
}

// ---------- Zufall, Wiederholen, Spulen
{
  const w = await verbunden();
  w.spiel("G1:1", "PLAYING", 1000); w.uhr += 10000; await w.k.status();
  let s = await w.k.befehl({ was: "zufall" });
  eq("Zufall an", [w.befehle.at(-1), s.zufall, s.zustand], ['modus {"shuffle":true}', true, "spielt"]);
  s = await w.k.befehl({ was: "zufall" });
  eq("Zufall aus", [w.befehle.at(-1), s.zufall], ['modus {"shuffle":false}', false]);
  s = await w.k.befehl({ was: "wieder" });
  eq("Wiederholen: alle", [w.befehle.at(-1), s.wieder], ['modus {"repeat":true,"repeatOne":false}', "alle"]);
  s = await w.k.befehl({ was: "wieder" });
  eq("Wiederholen: einen Titel", [w.befehle.at(-1), s.wieder], ['modus {"repeat":false,"repeatOne":true}', "eins"]);
  s = await w.k.befehl({ was: "wieder" });
  eq("Wiederholen: aus", [w.befehle.at(-1), s.wieder], ['modus {"repeat":false,"repeatOne":false}', "aus"]);
  s = await w.k.befehl({ was: "spulen", auf: 120000 });
  eq("Spulen", [w.befehle.at(-1), s.pos, s.posZeit, s.zustand], ["spulen 120000", 120000, w.uhr, "spielt"]);
  s = await w.k.befehl({ was: "spulen", auf: 221000 });
  eq("Spulen ans Ende: kurz davor", w.befehle.at(-1), "spulen 220000");
  for (const auf of [-1, 221001, 1.5, "5", null]) await wirft("Spulen: ungültige Stelle " + auf, () => w.k.befehl({ was: "spulen", auf }), 400);
  // in der Pause: Zustand bleibt Pause; nach einem Neustart des Dienstes wird der Modus einmal geholt
  await w.k.befehl({ was: "pause" });
  s = await w.k.befehl({ was: "zufall" });
  eq("Zufall in der Pause: bleibt pausiert", [s.zustand, s.zufall], ["pause", true]);
  w.k = w.neu(); w.uhr += 20000;
  let n = w.seit(); s = await w.k.status();
  eq("nach Neustart in der Pause: Modus bekannt", [s.zustand, s.zufall, n().filter(a => a.endsWith("/playback")).length], ["pause", true, 1]);
  n = w.seit(); w.uhr += 9000; await w.k.status();
  eq("… danach in der Pause kein Zustand mehr geholt", n().filter(a => a.endsWith("/playback")).length, 0);
  // Radio: weder Zufall noch Spulen
  const r = await verbunden(); r.spiel("G2:1", "PLAYING"); r.uhr += 10000;
  s = await r.k.status();
  eq("Radio: kein Zufall, kein Wiederholen, kein Spulen", [s.kann.zufall, s.kann.wieder, s.kann.spulen], [false, false, false]);
  await wirft("Radio: Zufall abgelehnt", () => r.k.befehl({ was: "zufall" }), 409);
  await wirft("Radio: Spulen abgelehnt", () => r.k.befehl({ was: "spulen", auf: 1000 }), 409);
  // Sonos erlaubt es nicht
  const v = await verbunden(); v.lage["G1:1"].availablePlaybackActions = { canSeek: false, canShuffle: false, canRepeat: false }; v.spiel("G1:1", "PLAYING"); v.uhr += 10000;
  s = await v.k.status();
  eq("laut Sonos nicht möglich", [s.kann.zufall, s.kann.wieder, s.kann.spulen], [false, false, false]);
}

// ---------- Räume
{
  const w = await verbunden();
  let n = w.seit(), r = await w.k.raeume();
  eq("Räume in Ruhe", r, { ziel: "Wohnzimmer", laeuft: false, raeume: [
    { id: "P1", name: "Wohnzimmer", dabei: true, lage: "aus", laut: 24, stumm: false }, { id: "P2", name: "Küche", dabei: false, lage: "aus", laut: 10, stumm: false }, { id: "P3", name: "Bad", dabei: false, lage: "weg", laut: 15, stumm: true }] });
  eq("Räume: Liste + Lautstärke je Raum", n().sort(), ["GET /households/Sonos_H1/groups", "GET /players/P1/playerVolume", "GET /players/P2/playerVolume", "GET /players/P3/playerVolume"]);
  n = w.seit(); w.uhr += 2000; await w.k.raeume();
  eq("Räume: nach 2 s nichts Neues", n(), []);
  w.uhr += 7000; n = w.seit(); await w.k.raeume();
  eq("Räume: nach 9 s alles neu", n().length, 4);
  // Lautstärke je Raum
  r = await w.k.befehl({ was: "raumLaut", raum: "P2", um: 3 });
  eq("Raum lauter", [w.befehle.at(-1), r.raeume[1].laut], ["raum P2 13", 13]);
  r = await w.k.befehl({ was: "raumLaut", raum: "P3", um: 2 });
  eq("Raum lauter hebt stumm auf", [w.befehle.at(-1), r.raeume[2].laut, r.raeume[2].stumm], ["raum P3 17 stumm false", 17, false]);
  for (const um of [6, 0, "2", null]) await wirft("Raum: nur kleine Schritte " + um, () => w.k.befehl({ was: "raumLaut", raum: "P1", um }), 400);
  for (const raum of ["P9", "", null, 5, "../groups/G1:1"]) await wirft("Raum unbekannt: " + raum, () => w.k.befehl({ was: "raumLaut", raum, um: 1 }), 400);
  w.rlaut.P1.fixed = true;
  await wirft("Raum mit fester Lautstärke", () => w.k.befehl({ was: "raumLaut", raum: "P1", um: 1 }), 409);
  w.uhr += 9000; r = await w.k.raeume();
  eq("feste Lautstärke: ohne Wert", r.raeume[0].laut, null);
  w.rlaut.P1.fixed = false;
  // Raum wählen
  r = await w.k.befehl({ was: "ziel", raum: "P2" });
  eq("Raum gewählt", [r.ziel, r.raeume.map(x => x.dabei)], ["Küche", [false, true, false]]);
  eq("Wahl gespeichert", w.speicher.get("ziel"), { pid: "P2", zeit: w.uhr });
  await wirft("Raum ohne Gruppe wählen", () => w.k.befehl({ was: "ziel", raum: "P3" }), 409);
  // zusammenschalten und trennen
  r = await w.k.befehl({ was: "raumDazu", raum: "P1" });
  eq("Raum dazu", [w.befehle.at(-1), r.ziel, r.raeume.map(x => x.dabei)], ['umbau G2:1 {"playerIdsToAdd":["P1"]}', "Küche + 1", [true, true, false]]);
  n = w.seit(); await w.k.befehl({ was: "raumDazu", raum: "P1" });
  eq("Raum dazu, ist schon dabei: kein Befehl", n().filter(a => a.startsWith("POST")), []);
  r = await w.k.befehl({ was: "raumWeg", raum: "P1" });
  eq("Raum weg", [w.befehle.at(-1), r.ziel, r.raeume.map(x => x.dabei)], ['umbau G2:1 {"playerIdsToRemove":["P1"]}', "Küche", [false, true, false]]);
  await wirft("letzter Raum bleibt", () => w.k.befehl({ was: "raumWeg", raum: "P2" }), 409);
  // läuft Musik, zieht die Anzeige mit, wenn die Gruppe eine neue Kennung bekommt (führender Raum geht)
  w.meta["G2:1"] = META; w.laut["G2:1"] = { volume: 20, muted: false, fixed: false }; w.spiel("G2:1", "PLAYING", 5000); w.uhr += 10000;
  let s = await w.k.status();
  eq("Musik in der Küche", [s.raum, s.titel], ["Küche", "Nordlicht über Aubing"]);
  await w.k.befehl({ was: "raumDazu", raum: "P1" });
  r = await w.k.befehl({ was: "raumWeg", raum: "P2" });
  eq("führender Raum geht: Musik bleibt im anderen", [r.ziel, r.laeuft, r.raeume.map(x => x.dabei)], ["Wohnzimmer", true, [true, false, false]]);
  s = await w.k.status();
  eq("Anzeige folgt der neuen Gruppe", [s.zustand, s.raum, s.titel], ["spielt", "Wohnzimmer", "Nordlicht über Aubing"]);
  // Wahl eines anderen spielenden Raums: die Anzeige wechselt und bleibt dort
  const v = await verbunden();
  v.spiel("G1:1", "PLAYING"); v.spiel("G2:1", "PLAYING"); v.uhr += 10000;
  eq("zwei Räume spielen: der erste", (await v.k.status()).raum, "Wohnzimmer");
  r = await v.k.befehl({ was: "ziel", raum: "P2" });
  eq("anderer Raum gewählt: Liste", [r.ziel, r.laeuft, r.raeume.map(x => x.lage)], ["Küche", true, ["spielt", "spielt", "weg"]]);
  eq("anderer Raum gewählt: Anzeige wechselt", (await v.k.status()).raum, "Küche");
  v.uhr += 11 * 60e3;
  eq("… und bleibt nach Ablauf der Wahl dort", (await v.k.status()).raum, "Küche");
  // Wahl eines stillen Raums: die Anzeige bleibt bei der Musik, Ziel für Favoriten ist der gewählte Raum
  const u = await verbunden();
  u.spiel("G1:1", "PLAYING"); u.uhr += 10000; await u.k.status();
  r = await u.k.befehl({ was: "ziel", raum: "P2" });
  eq("stiller Raum gewählt", [r.ziel, r.laeuft, (await u.k.status()).raum], ["Küche", false, "Wohnzimmer"]);
  u.uhr += 11 * 60e3; await u.k.status();
  eq("nach 10 min gilt wieder, was spielt", (await u.k.raeume()).ziel, "Wohnzimmer");
  // Fernsehton wird in der Liste gekennzeichnet
  const t = await verbunden();
  t.meta["G1:1"] = { container: { name: "TV Audio", type: "linein.homeTheater.hdmi" } }; t.spiel("G1:1", "PLAYING"); t.uhr += 10000; await t.k.status();
  eq("Fernsehton in der Liste", (await t.k.raeume()).raeume[0].lage, "tv");
  // ohne Zugang, Bremse
  const w0 = welt();
  await wirft("Räume ohne Zugang", () => w0.k.raeume(), 409);
  await wirft("Raumbefehl ohne Zugang", () => w0.k.befehl({ was: "ziel", raum: "P1" }), 409);
  const b = await verbunden(); await b.k.status(); b.status429 = true; b.uhr += 10000;
  await wirft("Räume: Bremse", () => b.k.raeume(), 503);
  const vor = b.anfragen.length;
  await wirft("Räume: in der Bremse keine Anfrage", () => b.k.befehl({ was: "raumLaut", raum: "P1", um: 1 }), 503);
  eq("… wirklich keine", b.anfragen.length, vor);
}

// ---------- Favoriten
{
  const w = await verbunden();
  let n = w.seit(), f = await w.k.favoriten();
  eq("Favoriten", f, { ziel: "Wohnzimmer", favoriten: [
    { id: "7", name: "Radio Beispiel", dienst: "Radiodienst", bild: kennung("https://bilder.example.com/fav7.png") },
    { id: "12", name: "Abendliste", dienst: "Musikdienst", bild: kennung("https://bilder.example.com/fav12.jpg") },
    { id: "13", name: "Ohne Bild", dienst: "", bild: "" }] });
  eq("Favoriten: keine Adresse in der Antwort", JSON.stringify(f).includes("example.com"), false);
  n = w.seit(); w.uhr += 60000; await w.k.favoriten();
  eq("Favoriten: 5 min gemerkt", n().filter(a => a.endsWith("/favorites")), []);
  w.uhr += 5 * 60e3; n = w.seit(); await w.k.favoriten();
  eq("Favoriten: danach neu", n().filter(a => a.endsWith("/favorites")).length, 1);
  // Bild eines Favoriten: gleiche Regeln, nicht gemerkt
  w.bild = { status: 200, art: "image/png", daten: new Uint8Array([137, 80, 78, 71]) };
  n = w.seit(); const b = await w.k.bild(f.favoriten[0].bild);
  eq("Favoriten-Bild", [b.art, n()], ["image/png", ["GET https://bilder.example.com/fav7.png"]]);
  await wirft("Favoriten-Bild: unbekannte Kennung", () => w.k.bild("0123456789abcdef"), 404);
  // Start in Ruhe: im zuletzt gewählten Raum
  await wirft("Favorit unbekannt", () => w.k.befehl({ was: "favorit", id: "99" }), 400);
  for (const id of ["", null, 7, {}]) await wirft("Favorit: ungültige Kennung " + JSON.stringify(id), () => w.k.befehl({ was: "favorit", id }), 400);
  let s = await w.k.befehl({ was: "favorit", id: "12" });
  eq("Favorit gestartet", [w.befehle.at(-1), s.zustand, s.raum], ['favorit G1:1 {"favoriteId":"12","playOnCompletion":true,"action":"REPLACE"}', "spielt", "Wohnzimmer"]);
  // Musik läuft im Wohnzimmer, Küche gewählt: der Favorit startet in der Küche, die Anzeige folgt
  await w.k.befehl({ was: "ziel", raum: "P2" });
  eq("Favoriten: Ziel ist der gewählte Raum", (await w.k.favoriten()).ziel, "Küche");
  w.meta["G2:1"] = META; w.laut["G2:1"] = { volume: 20, muted: false, fixed: false };
  s = await w.k.befehl({ was: "favorit", id: "7" });
  eq("Favorit im gewählten Raum", [w.befehle.at(-1).slice(0, 12), s.zustand, s.raum], ["favorit G2:1", "spielt", "Küche"]);
  // ohne vorher geholte Liste (Dienst neu gestartet): die Liste wird nachgeholt
  w.k = w.neu(); n = w.seit();
  s = await w.k.befehl({ was: "favorit", id: "12" });
  eq("Favorit nach Neustart des Dienstes", [n().filter(a => a.endsWith("/favorites")).length, s.zustand], [2, "spielt"]);
  // Sonos braucht länger: erst „aus“, der nächste Abruf zeigt die Musik
  const v = await verbunden(); v.favLangsam = true;
  s = await v.k.befehl({ was: "favorit", id: "12" });
  eq("Favorit startet verzögert: noch aus", s.zustand, "aus");
  v.spiel("G1:1", "PLAYING"); v.uhr += 9000;
  eq("… dann gezeigt", (await v.k.status()).zustand, "spielt");
  // auf der Soundbar mit Fernsehton: der Favorit ersetzt ihn
  const t = await verbunden();
  t.meta["G1:1"] = { container: { name: "TV Audio", type: "linein.homeTheater.hdmi" } }; t.spiel("G1:1", "PLAYING"); t.uhr += 10000; await t.k.status();
  t.meta["G1:1"] = META;
  s = await t.k.befehl({ was: "favorit", id: "12" });
  eq("Favorit statt Fernsehton", [s.zustand, s.titel], ["spielt", "Nordlicht über Aubing"]);
  const w0 = welt();
  await wirft("Favoriten ohne Zugang", () => w0.k.favoriten(), 409);
  // mehr als 40 Favoriten: gekürzt
  const g = await verbunden(); g.favoriten = Array.from({ length: 60 }, (_, i) => ({ id: "f" + i, name: "Favorit " + i }));
  eq("Favoriten: höchstens 40", (await g.k.favoriten()).favoriten.length, 40);
}

console.log(`Musik-Dienst: ${ok} Prüfungen in Ordnung, ${fehl} Fehler`);
if (fehl) process.exit(1);
