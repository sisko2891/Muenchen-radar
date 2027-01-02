// Prüfung des Musik-Dienstes ohne Netz: Sonos ist nachgestellt, alle Daten sind erfunden.  Aufruf:  node musik/pruefen.mjs
import { createHash } from "node:crypto";
import { register } from "node:module";
import { Musik, SONOS_LOGIN, SONOS_API, text, zustand, bildAdresse, kennung, titelAus, lautZiel, ereignisLesen } from "./kern.js";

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
  nextItem: { track: { name: "Gleis ohne Ende", imageUrl: "https://bilder.example.com/cover2.jpg", artist: { name: "Die Kartografen" } } },
};
eq("Titel Musik", titelAus(META), { art: "musik", titel: "Nordlicht über Aubing", von: "Die Kartografen", album: "Atlas der Nächte", dienst: "Musikdienst", dauer: 221000, bildUrl: "https://bilder.example.com/cover1.jpg", naechstes: { titel: "Gleis ohne Ende", von: "Die Kartografen", bildUrl: "https://bilder.example.com/cover2.jpg" } });
const RADIO = { container: { name: "Radio Beispiel", type: "station.broadcast", imageUrl: "http://192.168.1.20:1400/getaa?x" }, streamInfo: "Die Kartografen - Nordlicht", currentItem: { track: { type: "track" } } };
eq("Titel Radio", titelAus(RADIO), { art: "radio", titel: "Die Kartografen - Nordlicht", von: "Radio Beispiel", album: "", dienst: "", dauer: 0, bildUrl: "", naechstes: null });
eq("Titel Fernsehton", titelAus({ container: { name: "TV Audio", type: "linein.homeTheater.hdmi" } }).art, "tv");
eq("Titel Eingang", titelAus({ container: { type: "linein" } }), { art: "eingang", titel: "Eingang", von: "", album: "", dienst: "", dauer: 0, bildUrl: "", naechstes: null });
eq("Titel leer", titelAus(null).titel, "");
eq("Lautstärke: um", [lautZiel({ um: 3 }, 20), lautZiel({ um: -5 }, 2), lautZiel({ um: 20 }, 95), lautZiel({ um: -60 }, 80)], [23, 0, 100, 20]);
eq("Lautstärke: auf einen Wert, hinauf höchstens 20 je Befehl", [lautZiel({ auf: 30 }, 20), lautZiel({ auf: 90 }, 20), lautZiel({ auf: 0 }, 70), lautZiel({ auf: 100 }, 85)], [30, 40, 0, 100]);
for (const b of [{}, { um: 21 }, { um: -101 }, { um: 0 }, { um: 1.5 }, { um: "3" }, { um: null }, { auf: -1 }, { auf: 101 }, { auf: 5.5 }, { auf: "7" }, { auf: 20, um: 3 }]) await wirft("Lautstärke ungültig " + JSON.stringify(b), async () => lautZiel(b, 20), 400);

// ---------- nachgestelltes Sonos
function welt() {
  const w = {
    uhr: 1_800_000_000_000, anfragen: [], speicher: new Map(),
    tokenNr: 0, tokenOk: true, grund: "invalid_grant", gueltig: new Set(), status429: false, netzAus: false,
    haushalte: [{ id: "Sonos_H1" }],
    gruppen: [{ id: "G1:1", name: "Wohnzimmer", playbackState: "PLAYBACK_STATE_IDLE", coordinatorId: "P1", playerIds: ["P1"] }, { id: "G2:1", name: "Küche", playbackState: "PLAYBACK_STATE_IDLE", coordinatorId: "P2", playerIds: ["P2"] }],
    spieler: [{ id: "P1", name: "Wohnzimmer" }, { id: "P2", name: "Küche" }, { id: "P3", name: "Bad" }],
    rlaut: { P1: { volume: 24, muted: false, fixed: false }, P2: { volume: 10, muted: false, fixed: false }, P3: { volume: 15, muted: true, fixed: false } },
    umbau: 1,
    lage: { "G1:1": { playbackState: "PLAYBACK_STATE_IDLE", positionMillis: 0, playModes: { repeat: false, repeatOne: false, shuffle: false, crossfade: false }, availablePlaybackActions: { canPause: true, canSkip: true, canSkipToPrevious: true, canSeek: true, canShuffle: true, canRepeat: true } } },
    meta: { "G1:1": META, "G2:1": RADIO },
    laut: { "G1:1": { volume: 24, muted: false, fixed: false }, "G2:1": { volume: 10, muted: false, fixed: false } },
    befehle: [], adresse: false, abos: [], hoerer: 0, post: [], gewartet: [], zufall: 1, bild: { status: 200, art: "image/jpeg", daten: new Uint8Array([255, 216, 255, 1, 2, 3]) },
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
      if (m === "POST" && pf.endsWith("/subscription")) {   // ohne hinterlegte Adresse lehnt Sonos ab; sonst Antwort ohne Inhalt
        if (!w.adresse) return antwort(403, { errorCode: "ERROR_NOT_AUTHORIZED" });
        if (w.aboNein && pf.includes(w.aboNein)) return antwort(400, { errorCode: "ERROR_UNSUPPORTED_COMMAND" });
        w.abos.push(pf.replace(/\/subscription$/, "")); return new Response(null, { status: 200 });
      }
      if (pf === "/households") return antwort(200, { households: w.haushalte });
      if ((x = pf.match(/^\/households\/([^/]+)\/groups$/))) return x[1] === "Sonos_H1" ? antwort(200, { groups: w.gruppen, players: w.spieler }) : antwort(404, { errorCode: "ERROR_RESOURCE_GONE" });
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
  w.neu = (env = { SONOS_KEY: "schluessel", SONOS_SECRET: "geheim" }) => new Musik({ speicher: sp, env, hole: w.hole, jetzt: () => w.uhr, warte: ms => { w.gewartet.push(ms); return new Promise(r => setImmediate(r)); }, zufall: () => w.zufall,
    hoerer: { zahl: () => w.hoerer, senden: x => w.post.push(JSON.parse(x)) } });
  w.k = w.neu();
  w.still = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };   // bis die Nacharbeit (Räume, Abos, Verteilen) fertig ist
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
  const raeume = (lage, laut = [null, null, null], stumm = false) => [{ id: "P1", name: "Wohnzimmer", dabei: true, lage, laut: laut[0], stumm: false }, { id: "P2", name: "Küche", dabei: false, lage: "aus", laut: laut[1], stumm: false }, { id: "P3", name: "Bad", dabei: false, lage: "weg", laut: laut[2], stumm }];
  eq("Ruhe", await w.k.status(), { verbunden: true, zustand: "aus", jetzt: w.uhr, ziel: "Wohnzimmer", laeuft: false, raeume: raeume("aus") });
  eq("Ruhe: nur die Gruppenliste", n(), ["GET /households/Sonos_H1/groups"]);
  n = w.seit(); w.uhr += 3000; await w.k.status();
  eq("Ruhe: nach 3 s keine neue Anfrage", n(), []);
  w.uhr += 6000; n = w.seit(); await w.k.status();
  eq("Ruhe: nach 9 s wieder die Liste", n().length, 1);

  w.spiel("G1:1", "PLAYING", 84000); w.uhr += 9000; n = w.seit();
  const t0 = w.uhr, s = await w.k.status();
  eq("Start", s, { verbunden: true, zustand: "spielt", jetzt: t0, seit: t0, zuletzt: t0, raum: "Wohnzimmer", art: "musik", titel: "Nordlicht über Aubing", von: "Die Kartografen", album: "Atlas der Nächte", dienst: "Musikdienst",
    dauer: 221000, pos: 84000, posZeit: t0, laut: 24, stumm: false, kann: { pause: true, weiter: true, zurueck: true, laut: true, spulen: true, zufall: true, wieder: true }, zufall: false, wieder: "aus", bild: kennung("https://bilder.example.com/cover1.jpg"), naechstes: { titel: "Gleis ohne Ende", von: "Die Kartografen", bild: kennung("https://bilder.example.com/cover2.jpg") },
    ziel: "Wohnzimmer", laeuft: true, raeume: raeume("spielt") });
  await w.still();
  eq("Start: Liste + drei Einzelheiten, danach die Räume", n().sort(), ["GET /groups/G1:1/groupVolume", "GET /groups/G1:1/playback", "GET /groups/G1:1/playbackMetadata", "GET /households/Sonos_H1/groups", "GET /players/P1/playerVolume", "GET /players/P2/playerVolume", "GET /players/P3/playerVolume"]);
  eq("Räume: Lautstärke in der nächsten Antwort", (await w.k.status()).raeume, raeume("spielt", [24, 10, 15], true));
  eq("Sitzung gespeichert", w.speicher.get("sitzung"), { seit: t0, zuletzt: t0, gid: "G1:1", lief: true });
  eq("Antwort ohne Bild-Adresse", JSON.stringify(s).includes("example.com"), false);
  n = w.seit(); w.uhr += 2000; await w.k.status();
  eq("Spielen: nach 2 s nichts Neues", n(), []);
  w.uhr += 3000; w.lage["G1:1"].positionMillis = 89000; n = w.seit();
  eq("Spielen: nach 5 s Position neu", (await w.k.status()).pos, 89000);
  eq("Spielen: nur der Zustand", n(), ["GET /groups/G1:1/playback"]);
  w.uhr += 11000; n = w.seit(); await w.k.status();
  eq("Spielen: nach 16 s auch Titelangaben und Lautstärke", n().sort(), ["GET /groups/G1:1/groupVolume", "GET /groups/G1:1/playback", "GET /groups/G1:1/playbackMetadata"]);
  // Titel laut Uhr zu Ende → Titelangaben sofort neu
  w.lage["G1:1"].positionMillis = 219000; w.uhr += 5000; await w.k.status();
  w.meta["G1:1"] = { ...META, currentItem: { track: { ...META.currentItem.track, name: "Gleis ohne Ende", durationMillis: 180000 } }, nextItem: null };
  w.lage["G1:1"].positionMillis = 2000; w.uhr += 5000; n = w.seit();
  const s2 = await w.k.status();
  eq("Titelwechsel", [s2.titel, s2.dauer, s2.pos, s2.naechstes, s2.seit], ["Gleis ohne Ende", 180000, 2000, null, t0]);
  eq("Titelwechsel: Angaben vor Ablauf der 15 s geholt", n().includes("GET /groups/G1:1/playbackMetadata"), true);

  // Pause: sofort erkannt, gilt 10 min nach dem letzten Ton, „seit“ bleibt bei kurzer Unterbrechung
  w.spiel("G1:1", "PAUSED"); w.uhr += 5000;
  const s3 = await w.k.status();
  eq("Pause", [s3.zustand, s3.titel, s3.seit, s3.zuletzt], ["pause", "Gleis ohne Ende", t0, w.uhr]);
  w.spiel("G1:1", "PLAYING"); w.uhr += 20000;
  eq("weiter nach 25 s: gleiche Sitzung", (await w.k.status()).seit, t0);
  w.spiel("G1:1", "PAUSED"); w.uhr += 5000; await w.k.status();
  const tp = w.uhr; w.uhr += 10 * 60e3 - 1; const s3b = await w.k.status();
  eq("Pause: bis 10 min nach dem letzten Ton da, mit der Zeit des letzten Spielens", [s3b.zustand, s3b.titel, s3b.zuletzt], ["pause", "Gleis ohne Ende", tp]);
  w.uhr += 1; const s3c = await w.k.status();
  eq("… dann „aus“: ohne Titel, die Räume sind noch da", [s3c.zustand, s3c.titel, s3c.raeume.length], ["aus", undefined, 3]);
  w.k = w.neu(); w.uhr += 3600e3;
  eq("… das bleibt so, auch nach einem Neustart des Dienstes", (await w.k.status()).zustand, "aus");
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
  eq("nach Neustart in der Pause: Titel wieder da, Lautstärke bedienbar", [s5.zustand, s5.titel, s5.kann.laut], ["pause", "Gleis ohne Ende", true]);
}

// ---------- „seit“ über Lücken ohne Nachsehen hinweg (Seite zu, Nachtanzeige fragt nur alle 5 min)
{
  const w = await verbunden(); w.spiel("G1:1", "PLAYING"); w.uhr += 10000;
  const t0 = (await w.k.status()).seit;
  w.uhr += 5 * 60e3; eq("5 min nicht nachgesehen, spielt noch: gleiches Hören", (await w.k.status()).seit, t0);
  w.uhr += 7 * 60e3; const t1 = (await w.k.status()).seit;
  eq("7 min nicht nachgesehen: neuer Start", t1, w.uhr);
  w.spiel("G1:1", "PAUSED"); w.uhr += 5000; await w.k.status(); w.uhr += 50000; w.spiel("G1:1", "PLAYING");
  eq("50 s Pause: gleiches Hören", (await w.k.status()).seit, t1);
  w.spiel("G1:1", "PAUSED"); w.uhr += 5000; await w.k.status(); w.uhr += 70000; w.spiel("G1:1", "PLAYING");
  eq("70 s Pause: neuer Start", (await w.k.status()).seit, w.uhr);
  w.spiel("G1:1", "PAUSED"); w.uhr += 8 * 60e3; const s = await w.k.status(); w.uhr += 2 * 60e3;
  eq("Pause erst nach 8 min bemerkt: als Ende gilt das letzte Nachsehen, 10 min danach „aus“", [s.zustand, w.uhr - s.zuletzt, (await w.k.status()).zustand], ["pause", 10 * 60e3, "aus"]);
}

// ---------- Titelwechsel vor der Zeit (am Handy weitergetippt): Die Stelle springt – Titelangaben gleich mit
{
  const w = await verbunden(); w.spiel("G1:1", "PLAYING", 60000); w.uhr += 10000; await w.k.status(); await w.still();
  const ANDERER = { ...META, currentItem: { track: { ...META.currentItem.track, name: "Gleis ohne Ende", durationMillis: 180000 } }, nextItem: null };
  w.meta["G1:1"] = ANDERER; w.lage["G1:1"].positionMillis = 1000; w.uhr += 5000; let n = w.seit();
  eq("Stelle springt: neuer Titel nach 5 s", (await w.k.status()).titel, "Gleis ohne Ende");
  eq("… mit einer Anfrage mehr", n(), ["GET /groups/G1:1/playback", "GET /groups/G1:1/playbackMetadata"]);
  // Sonos nennt beim ersten Mal noch den alten Titel: beim nächsten Abruf noch einmal
  w.lage["G1:1"].positionMillis = 500; w.uhr += 5000; await w.k.status();
  w.meta["G1:1"] = META; w.lage["G1:1"].positionMillis = 5500; w.uhr += 5000; n = w.seit();
  eq("alter Titel trotz Sprung: beim nächsten Abruf der neue", [(await w.k.status()).titel, n().length], ["Nordlicht über Aubing", 2]);
  w.lage["G1:1"].positionMillis = 10500; w.uhr += 5000; n = w.seit(); await w.k.status();
  eq("… danach wieder nur der Zustand", n().filter(a => a.endsWith("playbackMetadata")), []);
  // Radio nennt keine Stelle (immer 0): kein „Sprung“, Titelangaben nur im üblichen Takt
  const r = await verbunden(); r.spiel("G2:1", "PLAYING", 0); r.uhr += 10000; await r.k.status(); await r.still(); r.uhr += 5000; n = r.seit(); await r.k.status(); r.uhr += 5000; await r.k.status();
  eq("Radio: keine zusätzlichen Anfragen", n().filter(a => a.endsWith("playbackMetadata")), []);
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

// ---------- Pausiertes bleibt stehen und verschwindet nach 10 min ein für alle Mal: Die Kachel der Seite darf nicht kommen und gehen
{
  const TV = { container: { name: "TV Audio", type: "linein.homeTheater.hdmi" } };
  const pausiert = async () => { const w = await verbunden(); w.spiel("G2:1", "PLAYING"); w.uhr += 10000; await w.k.status(); w.spiel("G2:1", "PAUSED"); w.uhr += 10000; await w.k.status(); await w.still(); w.post = []; return w; };
  // alle 8 s nachgefragt, wie die Seite es tut: „Zustand Raum“, gleiche Antworten hintereinander zusammengefasst
  const folge = async (w, ms) => { const l = []; for (const ende = w.uhr + ms; w.uhr < ende;) { w.uhr += 8000; const s = await w.k.status(), x = `${s.zustand} ${s.raum || ""}`.trim(); await w.still(); if (l.at(-1) !== x) l.push(x); } return l; };
  let w = await pausiert(); w.meta["G1:1"] = TV; w.spiel("G1:1", "PLAYING"); let n = w.seit();
  eq("Fernseher an, Küche pausiert: 10 min ohne Unterbrechung „pausiert“, dann „aus“ – und dabei bleibt es", [await folge(w, 9.5 * 60e3), await folge(w, 20.5 * 60e3)], [["pause Küche"], ["pause Küche", "aus"]]);
  const tv = n().filter(a => a.includes("G1:1"));
  eq("… beim Fernseher nur alle 32 s nachgesehen (erst alles, dann je eine Anfrage)", [tv.length, [...new Set(tv.slice(3))]], [3 + 56, ["GET /groups/G1:1/playbackMetadata"]]);
  eq("… der Raum ist als Fernsehton gekennzeichnet", (await w.k.raeume()).raeume[0].lage, "tv");
  w = await pausiert(); w.meta["G1:1"] = TV; w.spiel("G1:1", "PLAYING"); await folge(w, 2 * 60e3); w.spiel("G1:1", "IDLE");
  eq("Fernseher nach 2 min aus: weiter pausiert, der Raum ist still", [await folge(w, 60e3), (await w.k.raeume()).raeume[0].lage], [["pause Küche"], "aus"]);
  w.meta["G1:1"] = META; w.spiel("G1:1", "PLAYING");
  eq("jetzt Musik auf der Soundbar: die wird gezeigt", await folge(w, 40e3), ["spielt Wohnzimmer"]);
  w = await pausiert(); w.meta["G2:1"] = TV; w.spiel("G2:1", "PLAYING");
  eq("Fernseher im selben Raum: nicht mehr „pausiert“", await folge(w, 60e3), ["aus"]);

  // Sonos antwortet nicht oder bremst: dort ändert sich von allein nichts
  w = await pausiert(); w.netzAus = true;
  eq("kein Netz zu Sonos: auch dann 10 min „pausiert“, dann „aus“", [await folge(w, 9.5 * 60e3), await folge(w, 5 * 60e3)], [["pause Küche"], ["pause Küche", "aus"]]);
  w.netzAus = false;
  eq("… Netz wieder da: Es bleibt dabei", await folge(w, 60e3), ["aus"]);
  w = await pausiert(); w.netzAus = true; const hakt = await folge(w, 3 * 60e3); w.netzAus = false;
  eq("3 min kein Netz: durchgehend „pausiert“", [hakt, await folge(w, 5 * 60e3)], [["pause Küche"], ["pause Küche"]]);
  w = await pausiert(); w.status429 = true; const brems = await folge(w, 5 * 60e3); w.status429 = false;
  eq("Sonos bremst 5 min: durchgehend „pausiert“", [brems, await folge(w, 4 * 60e3)], [["pause Küche"], ["pause Küche"]]);
  // der Fehler trifft genau das Umschalten: Fernseher geht an, von ihm kommt aber nichts
  w = await pausiert(); w.meta["G1:1"] = TV; w.spiel("G1:1", "PLAYING"); delete w.laut["G1:1"]; delete w.lage["G1:1"]; const hole = w.hole;
  w.k.hole = async (u, o) => { if (decodeURIComponent(u).includes("/groups/G1:1/")) throw new Error("Aussetzer"); return hole(u, o); };
  eq("keine Einzelheiten von der neuen Gruppe: die pausierte bleibt", [await folge(w, 60e3), (await w.k.raeume()).raeume.length], [["pause Küche"], 3]);

  // Was eine Abfrage erst halb umgeschaltet hat, sieht niemand
  w = await pausiert(); w.hoerer = 1; w.meta["G1:1"] = TV; w.spiel("G1:1", "PLAYING"); w.uhr += 10000;
  let los; const tor = new Promise(r => { los = r; }); w.k.hole = async (u, o) => { if (decodeURIComponent(u).includes("/groups/G1:1/")) await tor; return w.hole(u, o); };
  const lauf = w.k.status(); await w.still();
  const mitten = [w.k.verteilen(), w.k.befehl({ was: "raumLaut", raum: "P3", um: 2 })]; await w.still(); los();
  eq("mitten im Umschalten verteilt und bedient: nirgends „aus“", [(await lauf).zustand, (await Promise.all(mitten))[1].zustand, [...new Set(w.post.map(x => x.zustand))]], ["pause", "pause", ["pause"]]);

  // Sonos nennt die Gruppe kurz still, die Einzelheiten widersprechen der Liste, oder sie heißt nach einem Umbau anders
  w = await pausiert(); w.spiel("G2:1", "IDLE"); const kurz = await folge(w, 90e3); w.spiel("G2:1", "PAUSED");
  eq("90 s still gemeldet, dann wieder pausiert: durchgehend „pausiert“", [kurz, await folge(w, 60e3)], [["pause Küche"], ["pause Küche"]]);
  w.spiel("G2:1", "IDLE");
  eq("länger als 2 min still: aus", await folge(w, 4 * 60e3), ["pause Küche", "aus"]);
  w = await pausiert(); w.lage["G2:1"].playbackState = "PLAYBACK_STATE_IDLE"; w.k.m.zeit = 0;
  eq("nur die Einzelheiten sagen „still“: Es gilt die Liste", await folge(w, 5 * 60e3), ["pause Küche"]);
  w = await pausiert(); for (const k of ["lage", "meta", "laut"]) w[k]["G2:7"] = w[k]["G2:1"];
  w.gruppen = [w.gruppen[0], { ...w.gruppen[1], id: "G2:7", name: "Küche + 1", playerIds: ["P2", "P3"] }];
  eq("Raum in der Sonos-App dazugenommen (neue Kennung, gleicher führender Lautsprecher): weiter „pausiert“", await folge(w, 5 * 60e3), ["pause Küche + 1"]);
  w.k = w.neu();
  eq("… auch nach dem Entladen des Dienstes", await folge(w, 30e3), ["pause Küche + 1"]);
  // ein Ereignis von Sonos holt alles neu: auch dabei keine Lücke
  w = await pausiert(); w.adresse = true; w.hoerer = 1; await w.k.zuhoeren(false); w.meta["G1:1"] = TV; w.spiel("G1:1", "PLAYING");
  for (let i = 0; i < 30; i++) { w.uhr += 7000; await w.k.ereignis("playback", i % 2 ? "G1:1" : "G2:1"); await w.still(); if (i % 9 === 0) { await w.k.status(); await w.still(); } }
  eq("mit Ereignissen von Sonos: an die Seite geht nie „aus“", [w.post.length > 0, [...new Set(w.post.map(x => x.zustand))]], [true, ["pause"]]);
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
  for (const um of [21, -101, 0, 1.5, "3", null]) await wirft("Lautstärke: ungültig " + um, () => w.k.befehl({ was: "laut", um }), 400);
  eq("kein Sprung ausgeführt", w.laut["G1:1"].volume, 22);
  s = await w.k.befehl({ was: "laut", auf: 80 });
  eq("auf 80: in einem Befehl höchstens 20 hinauf", [w.befehle.at(-1), s.laut], ["laut 42", 42]);
  s = await w.k.befehl({ was: "laut", auf: 80 }); s = await w.k.befehl({ was: "laut", auf: 80 });
  eq("auf 80: nach drei Befehlen da", s.laut, 80);
  s = await w.k.befehl({ was: "laut", auf: 15 });
  eq("auf 15: hinunter ohne Grenze", s.laut, 15);
  await w.still(); let n = w.seit();
  for (const auf of [16, 17, 18, 19]) await w.k.befehl({ was: "laut", auf });
  eq("beim Wischen: eine Anfrage je Wert, ohne vorher nachzufragen", n().filter(a => a.startsWith("POST")).length, 4);
  await w.still(); n = w.seit(); w.uhr += 3500; await w.k.befehl({ was: "laut", auf: 19 });
  eq("nach 3,5 s wird vorher nachgesehen; gleicher Wert: kein Befehl", n().slice(0, 1).concat(n().filter(a => a.startsWith("POST"))), ["GET /groups/G1:1/groupVolume"]);
  await w.still();
  w.laut["G1:1"].volume = 99; w.uhr += 4000; s = await w.k.befehl({ was: "laut", um: 5 }); eq("oben begrenzt", s.laut, 100);
  w.laut["G1:1"].volume = 2; w.uhr += 4000; s = await w.k.befehl({ was: "laut", um: -5 }); eq("unten begrenzt", s.laut, 0);
  w.laut["G1:1"] = { volume: 10, muted: true, fixed: false }; w.uhr += 4000; await w.k.befehl({ was: "laut", um: 2 });
  eq("lauter hebt stumm auf", w.befehle.slice(-2), ["laut 12", "stumm false"]);
  // mehrere Titel auf einmal (schnelle Tipps, gebündelt)
  let vor = w.befehle.length; await w.k.befehl({ was: "weiter", n: 3 });
  eq("drei Titel weiter", w.befehle.slice(vor), ["skipToNextTrack", "skipToNextTrack", "skipToNextTrack"]);
  for (const n of [0, 11, 1.5, "2", null]) await wirft("Titel weiter: ungültige Zahl " + n, () => w.k.befehl({ was: "weiter", n }), 400);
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
  eq("Räume in Ruhe", r, { verbunden: true, zustand: "aus", jetzt: w.uhr, ziel: "Wohnzimmer", laeuft: false, raeume: [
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
  for (const um of [21, 0, "2", null]) await wirft("Raum: Lautstärke ungültig " + um, () => w.k.befehl({ was: "raumLaut", raum: "P1", um }), 400);
  r = await w.k.befehl({ was: "raumLaut", raum: "P2", auf: 60 });
  eq("Raum auf 60: höchstens 20 je Befehl", [w.befehle.at(-1), r.raeume[1].laut], ["raum P2 33", 33]);
  r = await w.k.befehl({ was: "raumLaut", raum: "P2", auf: 13 });
  eq("Raum auf 13", [w.befehle.at(-1), r.raeume[1].laut], ["raum P2 13", 13]);
  for (const raum of ["P9", "", null, 5, "../groups/G1:1"]) await wirft("Raum unbekannt: " + raum, () => w.k.befehl({ was: "raumLaut", raum, um: 1 }), 400);
  w.rlaut.P1.fixed = true; w.uhr += 4000;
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
  // Wahl eines stillen Raums: die Anzeige bleibt bei der Musik, die Räume-Liste bezieht sich auf den gewählten Raum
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

// ---------- Favoriten gibt es nicht mehr: weder Befehl noch Bild
{
  const w = await verbunden(); w.spiel("G1:1", "PLAYING"); w.uhr += 10000; await w.k.status();
  const n = w.seit();
  await wirft("Befehl „favorit“ ist unbekannt", () => w.k.befehl({ was: "favorit", id: "7" }), 400);
  eq("… und fragt Sonos nicht", n().filter(a => /favorites/.test(a)), []);
  eq("keine Funktion „favoriten“ mehr", typeof w.k.favoriten, "undefined");
  await wirft("Bild: unbekannte Kennung", () => w.k.bild("0123456789abcdef"), 404);
}

// ---------- Bremse übersteht das Entladen des Dienstes (neues Objekt, gleicher Speicher)
{
  const w = await verbunden(); w.spiel("G1:1", "PLAYING"); w.uhr += 10000; await w.k.status();
  w.status429 = true; w.uhr += 10000; await w.k.status();
  eq("Bremse liegt im Speicher", typeof w.speicher.get("bremse")?.bis, "number");
  w.k = w.neu(); w.uhr += 20000;   // 30 s nach der Bremse: frisch geladen, noch in der ersten Minute
  let vor = w.anfragen.length;
  await wirft("Bremse nach Entladen: Stand meldet die Bremse", () => w.k.status(), 503);
  await wirft("Bremse nach Entladen: kein Befehl", () => w.k.befehl({ was: "pause" }), 503);
  eq("… wirklich keine Anfrage an Sonos", w.anfragen.length, vor);
  w.k = w.neu(); w.uhr += 45000;   // Pause vorbei, Sonos bremst weiter: die nächste Pause ist doppelt so lang (2 min)
  await w.k.status().catch(() => {}); w.k = w.neu(); w.uhr += 90000; vor = w.anfragen.length; await w.k.status().catch(() => {});
  eq("Bremse nach Entladen: Verdopplung bleibt", w.anfragen.length, vor);
  w.status429 = false; w.uhr += 60000;
  eq("Bremse vorbei: wieder Stand", (await w.k.status()).zustand, "spielt");
  eq("… und der Eintrag ist gelöscht", w.speicher.has("bremse"), false);
}
// ---------- 401: nur den abgelehnten Schlüssel verwerfen
{
  const w = await verbunden(); w.spiel("G1:1", "PLAYING"); w.uhr += 10000; await w.k.status();
  const alt = w.speicher.get("access").t;
  w.gueltig = new Set(["neu-1"]);   // der bisherige Schlüssel gilt nicht mehr; im Speicher liegt inzwischen ein neuer (parallele Erneuerung)
  const echt = w.k.token.bind(w.k); let einmal = true;
  w.k.token = async () => { if (einmal) { einmal = false; w.speicher.set("access", { t: "neu-1", until: w.uhr + 3600e3 }); return alt; } return echt(); };
  w.uhr += 10000; const n = w.seit(); await w.k.status();
  eq("401 mit altem Schlüssel: der neue bleibt liegen", w.speicher.get("access")?.t, "neu-1");
  eq("… und es gab keine neue Anmeldung", n().filter(a => /login/.test(a)), []);
}

// ---------- Ereignisse: Unterschrift
const unterschrift = (k, schluessel = "schluessel", geheim = "geheim") => createHash("sha256").update(k.join("") + schluessel + geheim).digest("base64url");
const meldung = (art, ziel, o = {}) => {
  const k = [o.nr || "1234", art, o.typ || art, o.zielArt || (art === "playerVolume" ? "playerId" : art === "groups" ? "householdId" : "groupId"), ziel];
  return new Headers({ "X-Sonos-Event-Seq-Id": k[0], "X-Sonos-Namespace": k[1], "X-Sonos-Type": k[2], "X-Sonos-Target-Type": k[3], "X-Sonos-Target-Value": k[4], "X-Sonos-Household-Id": "Sonos_H1", "X-Sonos-Event-Signature": o.sig ?? unterschrift(k) });
};
{
  const env = { SONOS_KEY: "schluessel", SONOS_SECRET: "geheim" };
  eq("Unterschrift: unabhängig gerechneter Wert", await ereignisLesen(meldung("groupVolume", "G1:1", { sig: "RrUFCN-58p29WNg_AZvFIKNX7ydqZ3k-MbOUOJ-nBSo" }), env), { art: "groupVolume", ziel: "G1:1" });
  eq("Unterschrift mit Auffüllzeichen gilt auch", await ereignisLesen(meldung("groupVolume", "G1:1", { sig: "RrUFCN-58p29WNg_AZvFIKNX7ydqZ3k-MbOUOJ-nBSo=" }), env), { art: "groupVolume", ziel: "G1:1" });
  for (const art of ["groups", "global", "playback", "playbackMetadata", "playerVolume"]) eq("Ereignis " + art, await ereignisLesen(meldung(art, "Z9"), env), { art, ziel: "Z9" });
  const nein = async (name, h, e = env) => eq("abgelehnt: " + name, await ereignisLesen(h, e), null);
  await nein("falsche Unterschrift", meldung("playback", "G1:1", { sig: unterschrift(["1234", "playback", "playback", "groupId", "G1:1"], "schluessel", "anderes") }));
  await nein("ohne Unterschrift", meldung("playback", "G1:1", { sig: "" }));
  await nein("zu kurze Unterschrift", meldung("playback", "G1:1", { sig: "abc" }));
  const h = meldung("playback", "G1:1"); h.set("X-Sonos-Target-Value", "G2:1"); await nein("Ziel nachträglich geändert", h);
  const h2 = meldung("playback", "G1:1"); h2.set("X-Sonos-Event-Seq-Id", "1235"); await nein("Nummer nachträglich geändert", h2);
  await nein("unbekannte Art", meldung("favorites", "Sonos_H1"));
  await nein("ohne Ziel", meldung("playback", ""));
  await nein("überlange Angabe", meldung("playback", "G".repeat(300)));
  await nein("ohne Zugangsdaten im Dienst", meldung("playback", "G1:1", { sig: unterschrift(["1234", "playback", "playback", "groupId", "G1:1"], "", "") }), {});
  await nein("leere Kopfzeilen", new Headers());
}

// ---------- Abos: nur wenn eine Seite zuhört; ohne hinterlegte Adresse lehnt Sonos ab
const ABO = a => a.startsWith("POST") && a.endsWith("/subscription");
{
  const w = await verbunden(); w.spiel("G1:1", "PLAYING"); w.uhr += 10000;
  let n = w.seit(); await w.k.status(); await w.still();
  eq("keine Seite hört zu: kein Abo", n().filter(ABO), []);
  w.hoerer = 1; w.uhr += 5000; n = w.seit(); let s = await w.k.status(); await w.still();
  eq("Adresse fehlt bei Sonos: nach der ersten Ablehnung Schluss", n().filter(ABO), ["POST /households/Sonos_H1/groups/subscription"]);
  eq("… die Musik stört das nicht", [s.zustand, s.live], ["spielt", undefined]);
  w.uhr += 5 * 60e3; n = w.seit(); await w.k.status(); await w.still();
  eq("… 10 min kein neuer Versuch", n().filter(ABO), []);
  w.uhr += 6 * 60e3; n = w.seit(); await w.k.status(); await w.still();
  eq("… dann wieder einer", n().filter(ABO).length, 1);
  w.adresse = true; w.uhr += 30000; await w.k.zuhoeren(false); await w.k.status(); await w.still();
  eq("Seite öffnet sich 30 s danach: noch nicht", w.abos, []);
  w.uhr += 31000; await w.k.zuhoeren(false); n = w.seit(); await w.k.status(); await w.still();
  eq("Adresse hinterlegt, Seite neu geöffnet: alle Abos", w.abos.sort(), ["/groups/G1:1/groupVolume", "/groups/G1:1/playback", "/groups/G1:1/playbackMetadata", "/groups/G2:1/playback", "/households/Sonos_H1/groups", "/players/P1/playerVolume", "/players/P2/playerVolume", "/players/P3/playerVolume"]);
  eq("Abos gespeichert, nur Kennung und Zeit", [w.speicher.get("abos").da.length, w.speicher.get("abos").da[0], w.speicher.get("abos").live], [8, ["groups Sonos_H1", w.uhr], false]);
  w.uhr += 10000; n = w.seit(); await w.k.status(); await w.still();
  eq("danach keine weiteren", n().filter(ABO), []);
  // andere Gruppe wird gezeigt, eine neue kommt dazu
  w.abos = []; w.spiel("G1:1", "IDLE"); w.spiel("G2:1", "PLAYING"); w.gruppen.push({ id: "G3:1", name: "Bad", playbackState: "PLAYBACK_STATE_IDLE", playerIds: ["P3"] }); w.uhr += 30000; await w.k.status(); await w.still();
  eq("Wechsel: nur was fehlt", w.abos.sort(), ["/groups/G2:1/groupVolume", "/groups/G2:1/playbackMetadata", "/groups/G3:1/playback"]);
  // Erneuern vor Ablauf; ein einzelnes wird abgelehnt: nach 10 min wieder
  w.abos = []; w.aboNein = "G3:1"; w.uhr += 21 * 3600e3; await w.k.status(); await w.still();
  eq("nach 21 h erneuert, auch wenn eines abgelehnt wird", w.abos.length, 8);
  w.abos = []; w.aboNein = ""; w.uhr += 5 * 60e3; await w.k.status(); await w.still();
  eq("abgelehntes: nach 5 min noch nicht", w.abos, []);
  w.uhr += 6 * 60e3; await w.k.status(); await w.still();
  eq("abgelehntes: nach 11 min noch einmal", w.abos, ["/groups/G3:1/playback"]);
  // Dienst neu geladen: weiß noch, was abonniert ist; Seite war länger weg: alles neu
  w.k = w.neu(); w.abos = []; w.uhr += 5000; await w.k.status(); await w.still();
  eq("nach Neustart des Dienstes: nichts doppelt", w.abos, []);
  w.hoerer = 0; w.uhr += 3600e3; await w.k.zuhoeren(false); w.hoerer = 1; await w.k.status(); await w.still();
  eq("Seite war länger weg: alle neu", w.abos.length, 9);
  w.abos = []; w.uhr += 5000; await w.k.zuhoeren(true); await w.k.status(); await w.still();
  eq("Seite meldet verpasste Änderungen: alle neu", w.abos.length, 9);
  eq("Trennen löscht auch die Abos", [await w.k.trennen(), w.speicher.has("abos")], [{ ok: true }, false]);
  await wirft("Zuhören ohne Zugang", () => w.k.zuhoeren(false), 409);
}

// ---------- Ereignis → nachsehen → verteilen
{
  const w = await verbunden(); w.adresse = true; w.hoerer = 1; w.spiel("G1:1", "PLAYING", 1000); w.uhr += 10000;
  let s = await w.k.status(); await w.still();
  eq("eine Seite fragt: der Stand geht an alle, mit den Räumen", [w.post.length, w.post[0].titel, w.post.at(-1).raeume.map(r => r.laut)], [2, "Nordlicht über Aubing", [24, 10, 15]]);
  eq("noch kein Ereignis: nicht „live“", s.live, undefined);
  w.post = []; w.uhr += 5000; w.lage["G1:1"].positionMillis = 6000; await w.k.status(); await w.still();
  eq("nur die Uhr lief weiter: nichts zu verteilen", w.post.length, 0);
  // Titelwechsel am Handy
  w.meta["G1:1"] = { ...META, currentItem: { track: { ...META.currentItem.track, name: "Gleis ohne Ende", durationMillis: 180000 } }, nextItem: null }; w.lage["G1:1"].positionMillis = 300; w.uhr += 1000;
  let n = w.seit(); w.gewartet = [];
  eq("Ereignis angenommen", [await w.k.ereignis("playbackMetadata", "G1:1"), await w.k.ereignis("playback", "G1:1")], [true, true]);
  await w.still();
  eq("Titelwechsel: einmal nachgesehen (gesammelt), einmal verteilt", [n().sort(), w.post.map(x => [x.titel, x.pos, x.live])], [["GET /groups/G1:1/playback", "GET /groups/G1:1/playbackMetadata"], [["Gleis ohne Ende", 300, true]]]);
  eq("kurz gesammelt", w.gewartet, [120]);
  eq("„live“ gespeichert", w.speicher.get("abos").live, true);
  // jetzt fragt der Dienst selbst nur noch selten
  w.uhr += 26000; w.lage["G1:1"].positionMillis = 26300; await w.k.status(); await w.still();
  w.uhr += 20000; n = w.seit(); await w.k.status(); await w.still();
  eq("live: nach 20 s keine Anfrage", n(), []);
  w.uhr += 6000; w.lage["G1:1"].positionMillis = 52300; n = w.seit(); await w.k.status(); await w.still();
  eq("live: nach 26 s einmal alles zur Kontrolle", n().sort(), ["GET /groups/G1:1/groupVolume", "GET /groups/G1:1/playback", "GET /groups/G1:1/playbackMetadata", "GET /households/Sonos_H1/groups"]);
  // Lautstärke am Gerät
  w.post = []; w.laut["G1:1"].volume = 31; w.rlaut.P1.volume = 31; w.uhr += 1000; n = w.seit();
  await w.k.ereignis("groupVolume", "G1:1"); await w.k.ereignis("playerVolume", "P1"); await w.still();
  eq("Lautstärke: Gruppe und Raum", [n().sort(), w.post.at(-1).laut, w.post.at(-1).raeume[0].laut], [["GET /groups/G1:1/groupVolume", "GET /players/P1/playerVolume"], 31, 31]);
  // Pause am Handy, dann Start in einem anderen Raum
  w.post = []; w.spiel("G1:1", "PAUSED"); w.uhr += 1000; await w.k.ereignis("playback", "G1:1"); await w.still();
  eq("Pause", w.post.map(x => x.zustand), ["pause"]);
  w.post = []; w.spiel("G2:1", "PLAYING"); w.uhr += 1000; await w.k.ereignis("playback", "G2:1"); await w.still();
  eq("Start in der Küche", [w.post[0].zustand, w.post[0].raum], ["spielt", "Küche"]);
  w.post = []; w.spiel("G2:1", "IDLE"); w.uhr += 1000; await w.k.ereignis("playback", "G2:1"); await w.still();
  eq("Ende in der Küche: wieder die Pause im Wohnzimmer?", w.post.at(-1).zustand, "aus");
  // Räume zusammengelegt
  w.spiel("G1:1", "PLAYING"); w.uhr += 1000; await w.k.ereignis("playback", "G1:1"); await w.still(); w.post = [];
  w.gruppen = [{ id: "G1:1", name: "Wohnzimmer + 1", playbackState: "PLAYBACK_STATE_PLAYING", playerIds: ["P1", "P2"] }]; w.uhr += 1000;
  await w.k.ereignis("groups", "Sonos_H1"); await w.still();
  eq("Gruppe geändert", [w.post[0].raum, w.post[0].raeume.map(r => r.dabei)], ["Wohnzimmer + 1", [true, true, false]]);
  eq("Ereignis einer Gruppe, die es nicht mehr gibt: Abo fallen lassen", [await w.k.ereignis("playback", "G2:1"), w.speicher.get("abos").da.some(x => x[0] === "playback G2:1")], [false, false]);
  eq("Titelangaben einer anderen Gruppe: Abo fallen lassen", await w.k.ereignis("playbackMetadata", "G7:1"), false);
  // niemand hört mehr zu
  w.hoerer = 0; n = w.seit();
  eq("keine Seite mehr offen: Abo fallen lassen, nichts fragen", [await w.k.ereignis("playback", "G1:1"), n()], [false, []]);
  eq("ohne Zuhörer gilt „live“ nicht", (await w.k.status()).live, undefined);
  // Adresse bei Sonos wieder entfernt: nach der nächsten Ablehnung wieder wie ohne
  w.hoerer = 1; w.adresse = false; w.uhr += 61000; await w.k.zuhoeren(true); await w.k.status(); await w.still(); w.uhr += 1000;
  eq("Adresse entfernt: nicht mehr „live“", [(await w.k.status()).live, w.speicher.get("abos").live], [undefined, false]);
  // aufgewacht ohne Arbeitsspeicher: das Ereignis holt alles neu
  w.adresse = true; w.k = w.neu(); w.post = []; w.uhr += 61000; eq("nach dem Aufwachen", await w.k.ereignis("playback", "G1:1"), true); await w.still();
  eq("… voller Stand verteilt", [w.post.at(-1).zustand, w.post.at(-1).titel, w.post.at(-1).raeume.length], ["spielt", "Gleis ohne Ende", 3]);
}

// ---------- Befehle und laufende Abfragen kommen sich nicht in die Quere
{
  const w = await verbunden(); w.spiel("G1:1", "PLAYING", 1000); w.uhr += 10000; w.hoerer = 1; await w.k.status(); await w.still();
  // Lautstärke geändert, während eine Abfrage noch den alten Wert liest
  w.uhr += 11000; const lauf = w.k.status(); const b = await w.k.befehl({ was: "laut", auf: 30 }); const s = await lauf;
  eq("Abfrage überholt den Befehl nicht", [b.laut, s.laut === 24 || s.laut === 30, w.k.m.laut], [30, true, 30]);
  w.rlaut.P1.volume = 30; await w.still();
  eq("danach die Räume neu", w.k.rlaut.get("P1").laut, 30);
  w.gewartet = []; await w.k.befehl({ was: "laut", auf: 28 }); await w.still();
  eq("nachgesehen wird erst nach der Folge von Befehlen", w.gewartet.slice(0, 2), [120, 900]);
  // Sonos nennt nach dem Befehl noch den alten Zustand
  const hole = w.k.hole; let traege = 2; w.uhr += 2000;
  w.k.hole = async (u, o) => { const r = await hole(u, o); if (traege > 0 && /\/(groups|playback)$/.test(u) && (o.method || "GET") === "GET") { const d = await r.json(); if (d.groups) d.groups[0].playbackState = "PLAYBACK_STATE_PLAYING"; else d.playbackState = "PLAYBACK_STATE_PLAYING"; traege--; return new Response(JSON.stringify(d)); } return r; };
  const p = await w.k.befehl({ was: "pause" });
  eq("Pause gilt, auch wenn Sonos noch „spielt“ sagt", p.zustand, "pause");
  await w.still(); eq("… und bleibt nach dem Nachsehen", w.k.m.zustand, "pause");
  // … und nach „weiter“ noch den alten Titel
  await w.k.befehl({ was: "spielen" }); await w.still(); w.k.hole = hole;
  w.k.hole = async (u, o) => { const r = await hole(u, o); if (/skipToNextTrack$/.test(u)) setImmediate(() => { w.meta["G1:1"] = { ...META, currentItem: { track: { ...META.currentItem.track, name: "Gleis ohne Ende" } } }; }); return r; };
  w.post = []; await w.k.befehl({ was: "weiter" }); await w.still(); await w.still();
  eq("neuer Titel kommt gleich hinterher", w.post.at(-1).titel, "Gleis ohne Ende");
  eq("Befehl einer Seite geht an alle", w.post.length > 0, true);
}
// ---------- Pause hier, Musik woanders: Die Anzeige bleibt bei der Pause (10 min), danach gilt wieder, was spielt
{
  const w = await verbunden(); w.spiel("G1:1", "PLAYING"); w.spiel("G2:1", "PLAYING"); w.uhr += 10000; await w.k.status();
  let s = await w.k.befehl({ was: "pause" });
  eq("Pause im Wohnzimmer, Küche spielt: Pause bleibt stehen", [s.zustand, s.raum], ["pause", "Wohnzimmer"]);
  w.uhr += 9 * 60e3; s = await w.k.status(); eq("… auch nach 9 min", [s.zustand, s.raum], ["pause", "Wohnzimmer"]);
  w.uhr += 2 * 60e3; s = await w.k.status(); eq("… nach 11 min die Küche", [s.zustand, s.raum], ["spielt", "Küche"]);
}
// ---------- Tageskontingent: gezählt als Stichprobe, ab 15.000 Anfragen sparsam, am nächsten Tag (UTC) wieder wie üblich
{
  const w = await verbunden(); w.zufall = 0; w.spiel("G1:1", "PLAYING"); w.uhr += 10000; await w.k.status(); await w.still();
  eq("jede gezählte Anfrage zählt 25-fach", [w.speicher.get("tag").n % 25, w.speicher.get("tag").n >= 25, /^\d{4}-\d\d-\d\d$/.test(w.speicher.get("tag").d)], [0, true, true]);
  w.zufall = 1; const d = w.speicher.get("tag").d; w.speicher.set("tag", { d, n: 15000 }); w.k = w.neu(); w.uhr += 5000; await w.k.status(); await w.still();
  w.uhr += 10000; let n = w.seit(); await w.k.status(); await w.still();
  eq("sparsam: nach 10 s keine Anfrage", n(), []);
  w.uhr += 6000; w.lage["G1:1"].positionMillis += 16000; n = w.seit(); await w.k.status(); await w.still();
  eq("sparsam: nach 16 s nur der Zustand", n(), ["GET /groups/G1:1/playback"]);
  w.uhr += 24 * 3600e3;
  for (let i = 0; i < 2; i++) { await w.k.status(); await w.still(); w.uhr += 5000; w.lage["G1:1"].positionMillis += 5000; }
  n = w.seit(); await w.k.status(); await w.still();
  eq("nächster Tag: wieder alle 5 s", n().includes("GET /groups/G1:1/playback"), true);
  const dauer = async (stufe, sek) => {   // Anfragen je Stunde beim Spielen, eine Seite fragt alle „sek“ Sekunden
    const v = await verbunden(); v.zufall = 1; if (stufe === 1) { v.hoerer = 1; v.adresse = true; } v.spiel("G1:1", "PLAYING", 0); v.meta["G1:1"] = { ...META, currentItem: { track: { ...META.currentItem.track, durationMillis: 36e5 * 3 } } }; v.uhr += 10000; await v.k.status(); await v.still();
    if (stufe === 1) { await v.k.ereignis("playback", "G1:1"); await v.still(); } if (stufe === 2) { v.k.tag.n = 15000; }
    const m = v.seit(); for (let i = 0; i < 3600 / sek; i++) { v.uhr += sek * 1000; v.lage["G1:1"].positionMillis += sek * 1000; await v.k.status(); await v.still(); }
    return m().length;
  };
  const [a, b, c] = [await dauer(0, 5), await dauer(1, 60), await dauer(2, 5)];
  eq(`Anfragen je Stunde: üblich ${a}, live ${b}, sparsam ${c}`, a <= 1750 && b <= 260 && c <= 500, true);
}

// ---------- Bild zum nächsten Titel, Bild nach dem Aufwachen
{
  const w = await verbunden(); w.spiel("G1:1", "PLAYING"); w.uhr += 10000; const s = await w.k.status();
  let n = w.seit(); eq("Bild des nächsten Titels vorab", [(await w.k.bild(s.naechstes.bild)).art, n()], ["image/jpeg", ["GET https://bilder.example.com/cover2.jpg"]]);
  await w.k.bild(s.bild); n = w.seit(); await w.k.bild(s.bild); await w.k.bild(s.naechstes.bild);
  eq("beide im Zwischenspeicher", n(), []);
  w.k = w.neu(); eq("nach dem Aufwachen: Bild kommt trotzdem", (await w.k.bild(s.bild)).art, "image/jpeg");
  w.k = w.neu(); n = w.seit(); await wirft("keine Kennung: weckt Sonos nicht", () => w.k.bild("../x"), 404); eq("… wirklich nicht", n(), []);
}

// ---------- Dienst im Prozess: Wege, Passwort, Karte, Verbindung, Ereignis-Adresse (cloudflare:workers ersetzt, ohne Netz)
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { return s === "cloudflare:workers" ? { url: "data:text/javascript," + encodeURIComponent("export class DurableObject { constructor(c, e) { this.ctx = c; this.env = e; } }"), shortCircuit: true } : n(s, c); }`));
{
  const echtJetzt = Date.now, echtResponse = globalThis.Response, echtFetch = globalThis.fetch;
  let uhr = 1_800_000_000_000; Date.now = () => uhr;
  // Response mit Status 101 und Verbindung kennt nur Cloudflare
  globalThis.Response = class extends echtResponse { constructor(b, o = {}) { super(b, o.status === 101 ? { ...o, status: 200 } : o); if (o.status === 101) { Object.defineProperty(this, "status", { value: 101 }); this.webSocket = o.webSocket; } } };
  globalThis.WebSocketRequestResponsePair = class { constructor(a, b) { this.request = a; this.response = b; } };
  const buchse = () => ({ post: [], zu: null, beilage: null, send(x) { if (this.zu) throw new Error("zu"); this.post.push(x); }, close(c) { this.zu = c; }, serializeAttachment(x) { this.beilage = structuredClone(x); }, deserializeAttachment() { return this.beilage; } });
  globalThis.WebSocketPair = class { constructor() { this[0] = buchse(); this[1] = buchse(); } };
  const { default: weg, MusikState } = await import("./index.js");
  const w = welt(); w.adresse = true; w.uhr = uhr;
  globalThis.fetch = (u, o) => w.hole(u, o);
  const buchsen = [], ctx = { storage: { get: async k => (w.speicher.has(k) ? structuredClone(w.speicher.get(k)) : undefined), put: async (k, v) => { w.speicher.set(k, structuredClone(v)); }, delete: async k => w.speicher.delete(k) },
    waitUntil() {}, setWebSocketAutoResponse(p) { this.antwort = p; }, acceptWebSocket(x) { buchsen.push(x); }, getWebSockets: () => buchsen.filter(x => !x.zu), getWebSocketAutoResponseTimestamp: x => x.ping || null };
  let geweckt = 0, gefragt = 0;
  const env = { SONOS_KEY: "schluessel", SONOS_SECRET: "geheim" }, d = new MusikState(ctx, env);
  env.MUSIK = { idFromName: x => x, get: () => ({ fetch: (u, o) => { geweckt++; return d.fetch(u instanceof Request ? u : new Request(u, o)); } }) };
  env.LICHT = { idFromName: x => x, get: () => ({ fetch: async (u, o) => { gefragt++; const gut = new Headers(o.headers).get("X-Castle-Pass") === "test-passwort"; return new echtResponse(JSON.stringify(gut ? { ok: true } : { rest: 4 }), { status: gut ? 200 : 401 }); } }) };
  const H = "https://sisko2891.github.io", ruf = (pfad, o = {}) => weg.fetch(new Request("https://musik.example" + pfad, { ...o, headers: { Origin: H, ...(o.ohne ? {} : { "X-Castle-Pass": "test-passwort" }), ...o.headers } }), env);
  const still = () => w.still();
  try {
    d.k.warte = () => new Promise(r => setImmediate(r));
    eq("„ping“ beantwortet Cloudflare selbst", [ctx.antwort.request, ctx.antwort.response], ["ping", "pong"]);
    eq("ohne Passwort: 401, niemand geweckt", [(await ruf("/status", { ohne: true })).status, geweckt, gefragt], [401, 0, 0]);
    eq("falsches Passwort", [(await ruf("/live", { method: "POST", headers: { "X-Castle-Pass": "falsch" } })).status, geweckt], [401, 0]);
    eq("Karte ohne Sonos-Zugang: 409", (await ruf("/live", { method: "POST" })).status, 409);
    const { link } = await (await ruf("/verbinden", { method: "POST" })).json();
    w.tokenOk = true; const st = new URL(link).searchParams.get("state");
    // (der Ersatz für Sonos kennt nur diese Rücksprung-Adresse)
    eq("Rücksprung", (await (await ruf("/callback?state=" + st + "&code=code-1", { ohne: true })).text()).includes("Sonos verbunden"), true);
    w.spiel("G1:1", "PLAYING", 1000); uhr += 10000; w.uhr = uhr;
    eq("Stand über den ganzen Weg", (await (await ruf("/status")).json()).titel, "Nordlicht über Aubing");
    eq("Karte nur mit POST", (await ruf("/live")).status, 403);
    // Verbindung
    const karte = async (body) => (await (await ruf("/live", { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) })).json()).karte;
    const auf = (k, kopf = {}) => ruf("/live?karte=" + k, { ohne: true, headers: { Upgrade: "websocket", ...kopf } });
    const k1 = await karte();
    eq("Karte", /^[0-9a-f-]{36}$/.test(k1), true);
    let g = geweckt;
    eq("Verbindung von fremder Seite: 403, niemand geweckt", [(await auf(k1, { Origin: "https://boese.example" })).status, geweckt], [403, g]);
    eq("Unsinn statt Karte: 403, niemand geweckt", [(await auf("../../x")).status, geweckt], [403, g]);
    eq("erfundene Karte: 403", (await auf("00000000-0000-4000-8000-000000000000")).status, 403);
    eq("richtige Karte: Verbindung", [(await auf(k1)).status, buchsen.length], [101, 1]);
    eq("Karte gilt nur einmal", (await auf(k1)).status, 403);
    const k2 = await karte(); uhr += 31000; w.uhr = uhr;
    eq("Karte nach 31 s abgelaufen", (await auf(k2)).status, 403);
    // Verteilen und Ereignis
    const k3 = await karte(); await auf(k3); await ruf("/status"); await still();
    eq("neuer Stand geht an beide Seiten", buchsen.map(x => JSON.parse(x.post.at(-1)).titel), ["Nordlicht über Aubing", "Nordlicht über Aubing"]);
    g = geweckt;
    eq("Ereignis mit falscher Unterschrift: 403, niemand geweckt", [(await weg.fetch(new Request("https://musik.example/ereignis", { method: "POST", headers: meldung("playback", "G1:1", { sig: unterschrift(["x"]) }), body: "{}" }), env)).status, geweckt], [403, g]);
    eq("Lebenszeichen der Adresse", [(await weg.fetch(new Request("https://musik.example/ereignis"), env)).status, geweckt], [200, g]);
    for (const x of buchsen) x.post = [];
    w.spiel("G1:1", "PAUSED"); uhr += 1000; w.uhr = uhr;
    eq("Ereignis von Sonos: 200", (await weg.fetch(new Request("https://musik.example/ereignis/playback", { method: "POST", headers: meldung("playback", "G1:1"), body: '{"playbackState":"erfunden"}' }), env)).status, 200);
    await still();
    eq("… und beide Seiten wissen es", buchsen.map(x => x.post.map(y => JSON.parse(y).zustand)), [["pause"], ["pause"]]);
    // verwaiste Verbindung (kein „ping“ mehr)
    uhr += 200e3; w.uhr = uhr; buchsen[1].ping = new Date(uhr - 20e3);
    eq("nur wer sich meldet, zählt", d.hoerer().length, 1);
    await auf(await karte()); eq("verwaiste Verbindung wird beim nächsten Öffnen geschlossen", [buchsen[0].zu, buchsen[1].zu], [1001, null]);
    for (let i = 0; i < 12; i++) await auf(await karte());
    eq("höchstens 12 Seiten", d.hoerer().length, 12);
    eq("die 13.: 429", (await auf(await karte())).status, 429);
    for (const x of buchsen) x.close(1000);
    eq("keine Seite mehr offen: 410", (await weg.fetch(new Request("https://musik.example/ereignis", { method: "POST", headers: meldung("playback", "G1:1") }), env)).status, 410);
    d.webSocketMessage(); d.webSocketError(); const x = buchse(); d.webSocketClose(x, 1006); eq("Verbindung sauber geschlossen", x.zu, 1000);
    eq("zu großer Befehl: 413", (await ruf("/befehl", { method: "POST", body: "x".repeat(600) })).status, 413);
    eq("unbekannter Weg: 404", (await ruf("/favoriten")).status, 404);
    d.webSocketClose(buchsen[0] = buchse(), 3001); eq("Verbindung: eigener Schlusscode der Seite bleibt", buchsen[0].zu, 3001);
    buchsen.length = 0; for (let i = 0; i < 2; i++) { const b = buchse(); b.serializeAttachment({ seit: uhr }); buchsen.push(b); }
    buchsen[0].send = () => { throw new Error("weg"); }; d.k.hoerer.senden("{}"); eq("Verteilen: eine abgerissene Verbindung hält die übrigen nicht auf", buchsen[1].post, ["{}"]);
    buchsen.length = 0;
    await karte(); uhr += 31000; w.uhr = uhr; await karte(); eq("abgelaufene Karten werden vergessen", d.karten.size, 1);
    // Befehle, Räume, Bild und Trennen über den ganzen Weg
    const js = async (pfad, o) => { const r = await ruf(pfad, o); return [r.status, await r.json()]; }, post = k => ({ method: "POST", ...(k === undefined ? {} : { body: typeof k === "string" ? k : JSON.stringify(k) }) });
    w.spiel("G1:1", "PLAYING"); uhr += 10000; w.uhr = uhr;
    const stand = (await js("/status"))[1]; let a = await js("/befehl", post({ was: "pause" }));
    eq("Befehl über den ganzen Weg", [a[0], a[1].zustand, w.befehle.at(-1)], [200, "pause", "pause"]);
    const vorher = w.befehle.length;
    for (const k of [undefined, "{", [1], "null", { was: "alles" }]) eq(`Befehl unbrauchbar (${JSON.stringify(k)}): 400`, (await js("/befehl", post(k)))[0], 400);
    eq("… und nichts davon ging an Sonos", w.befehle.length, vorher);
    a = await js("/raeume"); eq("Räume über den ganzen Weg", [a[0], a[1].raeume.map(x => [x.name, x.laut])], [200, [["Wohnzimmer", 24], ["Küche", 10], ["Bad", 15]]]);
    const b = await ruf("/bild?h=" + stand.bild);
    eq("Bild über den ganzen Weg", [b.status, b.headers.get("Content-Type"), b.headers.get("X-Content-Type-Options"), b.headers.get("Cache-Control"), [...new Uint8Array(await b.arrayBuffer())]], [200, "image/jpeg", "nosniff", "private, max-age=86400", [255, 216, 255, 1, 2, 3]]);
    eq("Bild mit fremder Adresse oder ohne Kennung: 404", [(await js("/bild?h=" + encodeURIComponent("https://boese.example/x.jpg")))[0], (await js("/bild"))[0]], [404, 404]);
    for (const p of ["/befehl", "/verbinden", "/trennen"]) eq(`${p} nur per POST: 405`, (await js(p))[0], 405);
    eq("… Sonos bleibt verbunden", (await js("/status"))[1].verbunden, true);
    eq("zu großer Befehl mit Längenangabe: 413, niemand geweckt", await (async () => { const n = geweckt, r = await ruf("/befehl", { ...post("x".repeat(600)), headers: { "Content-Length": "600" } }); return [r.status, geweckt - n]; })(), [413, 0]);
    const vorab = await ruf("/befehl", { method: "OPTIONS", ohne: true, headers: { Origin: "https://boese.example" } });
    eq("Vorabfrage einer fremden Seite: nur die eigene Adresse erlaubt", [vorab.status, vorab.headers.get("Access-Control-Allow-Origin")], [204, H]);
    // Passwortprüfung: gesperrt, gestört, Wechsel
    const licht = env.LICHT.get, lichtSagt = (status, body) => { env.LICHT.get = () => ({ fetch: async () => { if (!status) throw new Error("weg"); return new echtResponse(body, { status }); } }); }, mit = p => ({ headers: { "X-Castle-Pass": p } });
    lichtSagt(429, '{"bis":5}'); eq("gesperrt: 429 mit Ende", await js("/status", mit("x")), [429, { error: "gesperrt", bis: 5 }]);
    lichtSagt(0); eq("Licht-Dienst nicht erreichbar: 503", (await js("/status", mit("x")))[0], 503);
    lichtSagt(500, "kaputt"); eq("Licht-Dienst gestört: 503", (await js("/status", mit("x")))[0], 503);
    lichtSagt(401, "{}"); uhr += 6 * 60e3; w.uhr = uhr; eq("nach einem Passwortwechsel gilt das alte nicht weiter", [(await js("/status"))[0], (await js("/status"))[0]], [401, 401]);
    env.LICHT.get = licht;
    // Rücksprung: Unsinn weckt niemanden; eine erfundene Kennung ändert nichts
    g = geweckt; const seite = async (pfad, o) => { const r = await ruf(pfad, { ohne: true, ...o }); return [r.status, (await r.text()).match(/<h1[^>]*>([^<]*)/)[1]]; };
    eq("Rücksprung mit Unsinn: niemand geweckt", [await seite("/callback?state=x&code=1"), await seite("/callback"), await seite("/callback?state=" + "a".repeat(36) + "&code=" + "x".repeat(401)), geweckt - g], [[200, "Anmeldung abgelaufen"], [200, "Anmeldung abgelaufen"], [200, "Anmeldung abgelaufen"], 0]);
    await ruf("/callback?state=00000000-0000-4000-8000-000000000000&code=code-1", { ohne: true }); eq("Rücksprung mit erfundener Kennung: Zugang bleibt", (await js("/status"))[1].verbunden, true);
    const sg = ctx.storage.get; ctx.storage.get = async () => { throw new Error("Speicher: innere Einzelheit"); };
    eq("Unerwartetes verrät keine Einzelheiten", [await js("/raeume"), await seite("/callback?state=00000000-0000-4000-8000-000000000000&code=1")], [[502, { error: "Sonos nicht erreichbar" }], [200, "Verbindung fehlgeschlagen"]]); ctx.storage.get = sg;
    eq("Ereignis: andere Verfahren 403, Kopfabfrage 200", [(await weg.fetch(new Request("https://musik.example/ereignis", { method: "PUT", body: "x" }), env)).status, (await weg.fetch(new Request("https://musik.example/ereignis", { method: "HEAD" }), env)).status], [403, 200]);
    eq("Trennen", [await js("/trennen", post()), (await js("/status"))[1].verbunden, (await js("/raeume"))[0], ["refresh", "access"].map(k => w.speicher.has(k))], [[200, { ok: true }], false, 409, [false, false]]);
  } finally { Date.now = echtJetzt; globalThis.Response = echtResponse; globalThis.fetch = echtFetch; }
}

console.log(`Musik-Dienst: ${ok} Prüfungen in Ordnung, ${fehl} Fehler`);
if (fehl) process.exit(1);
