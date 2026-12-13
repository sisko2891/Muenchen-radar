// Reiter „Freizeit“, Teil Musik (Sonos über den eigenen Dienst musik/): Kasten, große Ansicht, Kachel, Bedienung, Räume, Verbinden/Trennen,
// Titelbild, Ausfälle, Abfragetakt – alle Daten erfunden. Der Dienst ist nachgestellt wie musik/index.js und musik/kern.js: gleiche Wege,
// gleiche Antworten, Passwort und Gerätekennung in der Kopfzeile, dieselben CORS-Regeln (andere Kopfzeilen kämen im Browser nicht durch).
import { datei, dienstAdresse } from "../welt.mjs";

const MU = dienstAdresse("musik"), PASS = "passwort-1", SP = { lichtPass: JSON.stringify(PASS) };   // das Licht-Passwort, wie es die Seite auf dem Gerät merkt
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const XSS = "<img src=x onerror=alert(1)>";
const LIEDER = [
  { titel: "Nordlicht über Aubing", von: "Die Kartografen", album: "Atlas der Nächte", dauer: 221000, bild: "0123456789abcdef" },
  { titel: "Gleis ohne Ende", von: "Die Kartografen", album: "Gleis ohne Ende", dauer: 180000, bild: "fedcba9876543210" },
];
const RAEUME = () => [{ id: "P1", name: "Wohnzimmer", dabei: true, lage: "spielt", laut: 24, stumm: false }, { id: "P2", name: "Küche", dabei: false, lage: "pause", laut: 10, stumm: false },
  { id: "P3", name: "Bad", dabei: false, lage: "aus", laut: 15, stumm: true }, { id: "P4", name: "Fernseher", dabei: false, lage: "tv", laut: null, stumm: false }, { id: "P5", name: XSS, dabei: false, lage: "weg", laut: null, stumm: false }];

// Der nachgestellte Dienst: w ist sein Zustand (die Prüfung stellt ihn um), w.befehle merkt, was die Seite verlangt hat
function dienst(o = {}) {
  const w = { verbunden: true, eingerichtet: true, verloren: false, zustand: "spielt", art: "musik", seit: 1_800_000_000_000, lied: 0, pos: 60000, lief: 0, laut: 24, stumm: false, zufall: false, wieder: "aus",
    raum: "Wohnzimmer", dienst: "Musikdienst", kann: {}, raeume: RAEUME(), ziel: "Wohnzimmer", befehle: [], fehler: null, statusFehler: null, tor: null, link: null, bild: { art: "image/png", daten: PNG }, extra: {}, ...o };
  const J = 1_800_000_100_000;
  const cors = { "access-control-allow-origin": "https://sisko2891.github.io", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet", vary: "Origin" };
  const json = (status, body) => ({ status, kopf: { ...cors, "content-type": "application/json", "cache-control": "no-store" }, text: JSON.stringify(body) });
  w.sicht = () => {
    if (!w.verbunden) return { verbunden: false, eingerichtet: w.eingerichtet, ...(w.verloren ? { verloren: true } : {}) };
    if (w.zustand === "aus") return { verbunden: true, zustand: "aus", jetzt: J };
    const l = LIEDER[w.lied], lied = w.art === "musik";
    return { verbunden: true, zustand: w.zustand, jetzt: J, seit: w.seit, zuletzt: J, raum: w.raum, art: w.art, titel: l.titel, von: l.von, album: l.album, dienst: w.dienst, dauer: lied ? l.dauer : 0, pos: w.pos, posZeit: J - w.lief,
      laut: w.laut, stumm: w.stumm, kann: { pause: true, weiter: lied, zurueck: lied, laut: w.laut !== null, spulen: lied, zufall: lied, wieder: lied, ...w.kann }, zufall: w.zufall, wieder: w.wieder,
      bild: l.bild, naechstes: lied ? { titel: LIEDER[1 - w.lied].titel, von: LIEDER[1 - w.lied].von } : null, ...w.extra };
  };
  w.raeumeSicht = () => ({ ziel: w.ziel, laeuft: w.zustand !== "aus", raeume: w.raeume });
  w.quelle = [u => u.origin === MU, async a => {
    if (a.methode === "OPTIONS") return { status: 204, kopf: cors, text: "" };
    const pf = a.url.pathname, pass = a.kopf["x-castle-pass"];
    if (!pass) return json(401, { error: "Passwort fehlt" });
    if (w.sperre) return json(429, { error: "gesperrt", bis: w.sperre });
    if (pass !== PASS) return json(401, { error: "Passwort falsch", rest: 4 });
    if (!/^[0-9a-f]{32}$/.test(a.kopf["x-castle-geraet"] || "")) return json(400, { error: "Gerät fehlt" });
    if (a.url.search && pf !== "/bild") return json(400, { error: "Anhang nicht erwartet" });
    if (pf === "/status") { if (a.methode !== "GET") return json(405, { error: "nur GET" }); return w.statusFehler === "aus" ? "aus" : w.statusFehler ? json(w.statusFehler.status, w.statusFehler.body) : json(200, w.sicht()); }
    if (pf === "/raeume") return !w.verbunden ? json(409, { error: "Sonos nicht verbunden" }) : w.raumFehler ? json(w.raumFehler.status, { error: w.raumFehler.error }) : json(200, w.raeumeSicht());
    if (pf === "/bild") { const h = a.url.searchParams.get("h"); w.bilder = (w.bilder || 0) + 1; return w.bild && LIEDER.some(l => l.bild === h) ? { status: 200, kopf: { ...cors, "content-type": w.bild.art }, bytes: w.bild.daten } : json(404, { error: "kein Bild" }); }
    if (a.methode !== "POST" || a.kopf["content-type"] !== "application/json") return json(405, { error: "nur POST" });
    let b; try { b = JSON.parse(a.text); } catch { return json(400, { error: "kein JSON" }); }
    if (pf === "/verbinden") { w.befehle.push("verbinden " + a.text); return w.eingerichtet ? json(200, { link: w.link ?? "https://api.sonos.com/login/v3/oauth?client_id=schluessel&response_type=code&state=0000&scope=playback-control-all&redirect_uri=" + encodeURIComponent(MU + "/callback") }) : json(501, { error: "Sonos-Zugangsdaten fehlen (Secrets)" }); }
    if (pf === "/trennen") { w.befehle.push("trennen " + a.text); if (w.fehler) return json(w.fehler.status, { error: w.fehler.error }); w.verbunden = false; return json(200, { ok: true }); }
    if (pf !== "/befehl") return json(404, { error: "unbekannt" });
    w.befehle.push(a.text);
    if (w.tor) await w.tor;
    if (w.fehler) return json(w.fehler.status, { error: w.fehler.error });
    const r = w.raeume.find(x => x.id === b.raum);
    switch (b.was) {
      case "pause": w.zustand = "pause"; break;
      case "spielen": w.zustand = "spielt"; break;
      case "weiter": case "zurueck": w.lied = 1 - w.lied; w.pos = 0; break;
      case "laut": if (!Number.isInteger(b.um) || !b.um || Math.abs(b.um) > 5) return json(400, { error: "Lautstärke: nur kleine Schritte" }); w.laut = Math.max(0, Math.min(100, w.laut + b.um)); break;
      case "zufall": w.zufall = !w.zufall; break;
      case "wieder": w.wieder = { aus: "alle", alle: "eins", eins: "aus" }[w.wieder]; break;
      case "spulen": if (!Number.isInteger(b.auf) || b.auf < 0 || b.auf > LIEDER[w.lied].dauer) return json(400, { error: "Spulen: Stelle ungültig" }); w.pos = b.auf; w.lief = 0; break;
      case "raumLaut": if (!r || !Number.isInteger(b.um) || Math.abs(b.um) > 5) return json(400, { error: "Raum unbekannt" }); r.laut = Math.max(0, Math.min(100, r.laut + b.um)); if (b.um > 0) r.stumm = false; return json(200, w.raeumeSicht());
      case "raumDazu": case "raumWeg": if (!r) return json(400, { error: "Raum unbekannt" }); r.dabei = b.was === "raumDazu"; r.lage = r.dabei ? "spielt" : "aus"; return json(200, w.raeumeSicht());
      case "ziel": if (!r) return json(400, { error: "Raum unbekannt" }); w.ziel = r.name; w.raum = r.name; for (const x of w.raeume) { if (x.dabei && x !== r) x.lage = "aus"; x.dabei = x === r; } w.zustand = r.lage === "pause" ? "pause" : "spielt"; return json(200, w.raeumeSicht());
      default: return json(400, { error: "unbekannter Befehl" });
    }
    return json(200, w.sicht());
  }];
  return w;
}
const welt = (w, ...mehr) => [datei("musik", { url: MU }), w.quelle, ...mehr];

// Antippen ohne das Abwarten von s.tippe (das wartete auf eine absichtlich zurückgehaltene Antwort); auch für eine Stelle (x, y)
const tipp = async (s, wahl, x, y) => {
  if (wahl) ({ x, y } = await s.js((w, fx) => { const b = document.querySelector(w).getBoundingClientRect(); return { x: b.x + b.width * fx, y: b.y + b.height / 2 }; }, wahl, x ?? 0.5));
  await s.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await s.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
// die Abfrage der Seite ist durch (muLaedt/muBusy/muSBusy sind Merker in app/musik.js – nur zum Abwarten gelesen, es gibt dafür nichts Sichtbares)
const still = s => s.warte(() => !muLaedt && !muBusy && !muSBusy, { was: "Musik: Abruf fertig" });
const start = async (s, ms = 3000) => { await s.zeit(ms); await still(s); };     // die erste Abfrage läuft 2,5 s nach dem Laden
const kasten = s => s.js(() => { const b = document.querySelector("#musik"); return b.hidden ? null : [...b.querySelectorAll("#mu-box > *, #mu-msg:not([hidden])")].map(e => e.textContent.replace(/\s+/g, " ").trim()); });
const gross = s => s.js(() => { const g = document.querySelector("#mu-g"), t = q => document.querySelector(q).textContent; if (g.hidden) return null;
  return { wo: t("#mu-wo-t"), titel: t("#mu-titel"), von: t("#mu-von"), album: t("#mu-album"), lauf: document.querySelector("#mu-lauf").hidden ? null : t("#mu-dauer"),
    knoepfe: [...document.querySelectorAll("#mu-kn button, #mu-kn b")].map(e => e.getAttribute("aria-label") || e.textContent), mehr: [...document.querySelectorAll("#mu-mehr button")].map(e => (e.getAttribute("aria-label") || e.textContent) + (e.getAttribute("aria-pressed") === "true" ? " ✓" : "")), next: t("#mu-next"), z: g.dataset.z }; });
const offen = s => s.js(() => !document.querySelector("#mu-g").hidden);
const laut = s => s.js(() => document.querySelector("#mu-kn .mu-laut b")?.textContent ?? null);
const sek = s => s.js(() => { const [m, x] = document.querySelector("#mu-pos").textContent.split(":").map(Number); return m * 60 + x; });
const blatt = s => s.js(() => document.querySelector("#mu-s").hidden ? null : [document.querySelector("#mu-s-ziel").textContent, ...[...document.querySelectorAll("#mu-s .mu-raum")].map(r => { const h = r.querySelector(".mu-r-h");
  return [r.querySelector(".t b").textContent, r.querySelector(".t small").textContent, r.querySelector(".mu-rl b")?.textContent ?? "–", (h.getAttribute("aria-checked") === "true" ? "✓" : "○") + (h.disabled ? " fest" : "") + (r.querySelector(".mu-link") ? " anzeigen" : "")].join(" | "); }),
  ...[...document.querySelectorAll("#mu-s-i > p")].map(x => x.textContent)]);
// Abrufe an den Dienst ohne die Vorabfragen des Browsers (OPTIONS)
const an = (s, m) => s.an(m).filter(a => a.methode !== "OPTIONS");
// das Element steht still (die Rückfrage springt mit einer kurzen Bewegung auf – ein Tipp mittendrin ginge daneben)
const fest = (s, wahl) => s.warte(w => new Promise(r => { const e = document.querySelector(w), a = e.getBoundingClientRect(); requestAnimationFrame(() => requestAnimationFrame(() => { const b = e.getBoundingClientRect();
  r(b.width > 0 && a.x === b.x && a.y === b.y && a.width === b.width && e.getAnimations({ subtree: false }).length + e.parentElement.parentElement.getAnimations().length === 0); })); }), { was: wahl + " steht still" }, wahl);
const status = s => an(s, MU + "/status").length;
const gruen = (s, was) => s.warte(() => !document.querySelector("#mu-g").hidden, { was: was || "große Ansicht offen" });

export default async function (p) {
  const U = p.UHR;

  // ---------- nicht eingerichtet, fremde Adresse, kein Passwort: kein Kasten, kein Abruf
  for (const [name, quellen, speicher] of [
    ["Musik ohne data/musik.json", [], SP],
    ["Musik mit fremder Adresse in data/musik.json", [datei("musik", { url: "https://musik.example.com" })], SP],
    ["Musik ohne Passwort auf dem Gerät", welt(dienst()), {}],
  ]) {
    const s = await p.seite({ hash: "freizeit", quellen, speicher });
    await s.zeit(70e3);
    p.eq(name + ": kein Kasten, kein Abruf an einen Dienst, nichts an die fremde Adresse", [await kasten(s), await offen(s), s.an("workers.dev").length, s.an("example.com").length], [null, false, 0, 0]);
    await s.zu();
  }

  // ---------- Musik läuft: Kasten, Titelbild, große Ansicht von selbst, Bedienung, Fehler, Pause, Kachel
  {
    const w = dienst(), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w) });
    p.eq("vor der ersten Abfrage: kein Kasten", await kasten(s), null);
    await start(s);
    p.eq("Kasten: was läuft, wo; „Räume“; verbunden mit „Trennen“", await kasten(s), ["Nordlicht über AubingDie Kartografen · Wohnzimmer", "Räume", "Sonos verbundenTrennen"]);
    const a0 = an(s, MU)[0], st = an(s, MU + "/status")[0];
    p.eq("Abfrage: GET /status ohne Anhang, Passwort und Gerätekennung nur in der Kopfzeile", [st.methode, st.url, st.kopf["x-castle-pass"], /^[0-9a-f]{32}$/.test(st.kopf["x-castle-geraet"]), "referer" in st.kopf],
      ["GET", MU + "/status", PASS, true, false]);
    p.wahr("Abfrage: das Passwort steht in keiner Adresse", a0 && s.abrufe.every(a => !a.url.includes(PASS)));
    await s.warte(() => document.querySelector("#mu-box img[data-mu-bild]")?.naturalWidth === 1, { was: "Titelbild im Kasten" });
    p.eq("Titelbild: vom Dienst geholt (Kennung, Passwort in der Kopfzeile) und als data:-Adresse eingesetzt", [an(s, "/bild").map(a => `${a.methode} ${a.url} ${a.kopf["x-castle-pass"]}`), await s.js(() => document.querySelector("#mu-box img").src.slice(0, 22))],
      [[`GET ${MU}/bild?h=0123456789abcdef ${PASS}`], "data:image/png;base64,"]);
    p.eq("große Ansicht: nicht in den ersten 20 s nach einer Bedienung (hier: dem Öffnen)", await offen(s), false);
    await s.zeit(21e3); await gruen(s);
    p.eq("große Ansicht von selbst: Ort, Titel, Interpret, Album, Dauer, Knöpfe, Nächstes", await gross(s), { wo: "läuft · Wohnzimmer · Musikdienst", titel: "Nordlicht über Aubing", von: "Die Kartografen", album: "Atlas der Nächte", lauf: "3:41",
      knoepfe: ["Voriger Titel", "Pause", "Nächster Titel", "Leiser", "24", "Lauter"], mehr: ["Zufällige Reihenfolge", "Wiederholen: aus", "Räume"], next: "Als Nächstes: Gleis ohne Ende · Die Kartografen", z: "spielt" });
    p.eq("große Ansicht: Uhr, Titelbild und Hintergrund", await s.js(() => [document.querySelector("#mu-uhr").textContent, document.querySelector("#mu-g img").naturalWidth, /^url\("data:image\/png/.test(document.querySelector("#mu-hg").style.backgroundImage)]), ["10:30", 1, true]);
    p.eq("große Ansicht: die wichtigste Zeile der Übersicht steht oben mit", await s.js(() => document.querySelector("#mu-info b")?.textContent === document.querySelector("#fokus h1")?.textContent), true);
    p.wahr("Stand im Titel: Dienst-Stand plus vergangene Zeit (ab 1:00), Balken passend", await s.js(() => { const [m, x] = document.querySelector("#mu-pos").textContent.split(":").map(Number), b = parseFloat(document.querySelector("#mu-balken").style.width); return m * 60 + x >= 60 && m * 60 + x <= 221 && b >= 27 && b <= 100; }));
    p.eq("Titelbild: je Titel nur ein Abruf, auch nach vielen Abfragen", [an(s, "/bild").length, status(s) >= 5], [1, true]);

    // Lautstärke, Titel, Zufall, Wiederholen, Spulen
    const befehl = async (wahl, soll) => { const n = w.befehle.length; await s.tippe(wahl); await still(s); return w.befehle.slice(n); };
    p.eq("Lauter: ein Schritt von 3, Anzeige aus der Antwort", [await befehl('[data-mu="lauter"]'), await laut(s)], [['{"was":"laut","um":3}'], "27"]);
    p.eq("Leiser", [await befehl('[data-mu="leiser"]'), await laut(s)], [['{"was":"laut","um":-3}'], "24"]);
    const bf = s.an(MU + "/befehl").filter(a => a.methode === "POST").pop();
    p.eq("Befehl: POST /befehl als JSON mit Passwort und Gerätekennung", [bf.url, bf.kopf["content-type"], bf.kopf["x-castle-pass"], bf.kopf["x-castle-geraet"] === st.kopf["x-castle-geraet"]], [MU + "/befehl", "application/json", PASS, true]);
    p.eq("Vorabfrage des Browsers: die Seite schickt nur Kopfzeilen, die der Dienst erlaubt", [...new Set(s.an(MU).filter(a => a.methode === "OPTIONS").flatMap(a => a.kopf["access-control-request-headers"].split(/,\s*/)))].sort(), ["content-type", "x-castle-geraet", "x-castle-pass"]);
    p.eq("Nächster Titel: neuer Titel, Album gleich dem Titel entfällt, neues Bild", [await befehl('[data-mu="weiter"]'), await s.js(() => [document.querySelector("#mu-titel").textContent, document.querySelector("#mu-album").textContent, document.querySelector("#mu-next").textContent])],
      [['{"was":"weiter"}'], ["Gleis ohne Ende", "", "Als Nächstes: Nordlicht über Aubing · Die Kartografen"]]);
    await s.warte(() => document.querySelector("#mu-g img").naturalWidth === 1, { was: "Bild zum neuen Titel" });
    p.eq("neuer Titel: Bild neu geholt", an(s, "/bild").map(a => a.url.slice(-16)), ["0123456789abcdef", "fedcba9876543210"]);
    p.eq("Voriger Titel", [await befehl('[data-mu="zurueck"]'), await s.text("#mu-titel")], [['{"was":"zurueck"}'], "Nordlicht über Aubing"]);
    p.eq("Zufall an", [await befehl('[data-mu="zufall"]'), (await gross(s)).mehr[0]], [['{"was":"zufall"}'], "Zufällige Reihenfolge ✓"]);
    p.eq("Wiederholen: alle Titel", [await befehl('[data-mu="wieder"]'), (await gross(s)).mehr[1]], [['{"was":"wieder"}'], "Wiederholen: alle Titel ✓"]);
    p.eq("Wiederholen: dieser Titel (mit „1“)", [await befehl('[data-mu="wieder"]'), (await gross(s)).mehr[1], await s.js(() => document.querySelector('[data-mu="wieder"] i')?.textContent)], [['{"was":"wieder"}'], "Wiederholen: dieser Titel ✓", "1"]);
    const n0 = w.befehle.length; await tipp(s, "#mu-spul", 0.5); await s.warte(() => !muBusy && document.querySelector("#mu-pos").textContent >= "1:5", { was: "gespult" });
    const sp = JSON.parse(w.befehle[n0]);
    p.eq("Spulen: Tipp in die Mitte des Balkens → Mitte des Titels", [w.befehle.length - n0, sp.was, Math.abs(sp.auf - 110500) < 3000, (await sek(s)) >= 107], [1, "spulen", true, true]);
    p.eq("Bedienung schließt die große Ansicht nicht", await offen(s), true);

    // ein Befehl zugleich; Fehler lassen die Anzeige, wie sie war
    let frei; w.tor = new Promise(r => { frei = r; });
    const n1 = w.befehle.length; await tipp(s, '[data-mu="lauter"]');
    await s.warte(() => document.querySelector("#mu-kn").classList.contains("busy") && document.querySelector("#mu-mehr").classList.contains("busy"), { was: "Knöpfe blass, solange der Befehl läuft" });
    await tipp(s, '[data-mu="lauter"]'); await tipp(s, '[data-mu="weiter"]');
    p.eq("läuft ein Befehl, zeigt die Anzeige noch den alten Wert", await laut(s), "24");
    frei(); w.tor = null; await s.warte(() => document.querySelector("#mu-kn .mu-laut b").textContent === "27" && !muBusy, { was: "Befehl fertig" });
    p.eq("läuft ein Befehl, gehen weitere Tipps nicht hinaus", [w.befehle.slice(n1), await s.js(() => document.querySelector("#mu-kn").classList.contains("busy"))], [['{"was":"laut","um":3}'], false]);
    w.fehler = { status: 409, error: "Gerade läuft nichts " + XSS };
    p.eq("Fehler 409: Meldung des Dienstes wörtlich, Lautstärke unverändert", [await befehl('[data-mu="lauter"]'), await s.text("#mu-meld"), await laut(s), await s.js(() => document.querySelectorAll("#mu-meld *").length)], [['{"was":"laut","um":3}'], "Gerade läuft nichts " + XSS, "27", 0]);
    w.fehler = { status: 502, error: "Sonos nicht erreichbar" };
    await befehl('[data-mu="leiser"]');
    p.eq("Fehler 502: allgemeine Meldung", [await s.text("#mu-meld"), await laut(s)], ["Das hat gerade nicht geklappt", "27"]);
    w.fehler = { status: 503, error: "Sonos bremst gerade" };
    await befehl('[data-mu="weiter"]');
    p.eq("Fehler 503: Meldung des Dienstes, Titel bleibt", [await s.text("#mu-meld"), await s.text("#mu-titel")], ["Sonos bremst gerade", "Nordlicht über Aubing"]);
    w.fehler = null; await s.zeit(5500);
    p.eq("Meldung verschwindet nach 5 s", await s.sichtbar("#mu-meld"), false);

    // Pause: Ansicht schließt sich; Kasten und Kachel zeigen „pausiert“; von Hand wieder groß
    p.eq("Pause", await befehl('[data-mu="pp"]'), ['{"was":"pause"}']);
    await s.warte(() => document.querySelector("#mu-g").hidden, { was: "große Ansicht zu" });
    p.eq("Pause: große Ansicht schließt sich, Kasten sagt „pausiert“", (await kasten(s))[0], "Nordlicht über AubingDie Kartografen · Wohnzimmer · pausiert");
    await s.tippe("#musik .mu-jetzt");
    p.eq("Kasten antippen: große Ansicht von Hand, mit „Weiter spielen“", [(await gross(s)).wo, (await gross(s)).knoepfe[1], (await gross(s)).z], ["pausiert · Wohnzimmer · Musikdienst", "Weiter spielen", "pause"]);
    const p1 = await sek(s); await s.zeit(12e3); await still(s);
    p.eq("pausiert: Stand im Titel läuft nicht weiter, Ansicht von Hand bleibt offen", [await sek(s), await offen(s)], [p1, true]);
    await s.taste("Escape");
    p.eq("Esc schließt die große Ansicht", await offen(s), false);
    await s.gehe("start");
    await s.warte(() => document.querySelector("#fokus-kacheln .mu-k"), { was: "Kachel auf der Übersicht" });
    p.eq("Übersicht: Kachel „pausiert“ mit Titel, Interpret und Bild", await s.js(() => { const k = document.querySelector("#fokus-kacheln .mu-k"); return [k.textContent.replace(/\s+/g, " ").trim(), k.classList.contains("pause"), k.getAttribute("aria-label"), k.querySelector("img").naturalWidth]; }),
      ["pausiert · WohnzimmerNordlicht über AubingDie Kartografen", true, "Musik groß zeigen: Nordlicht über Aubing – Die Kartografen", 1]);
    await s.tippe("#fokus-kacheln .mu-k");
    p.eq("Kachel antippen: groß, Seite bleibt die Übersicht", [await offen(s), await s.js(() => location.hash)], [true, "#start"]);
    p.eq("Weiter spielen", [await befehl('[data-mu="pp"]'), (await gross(s)).wo], [['{"was":"spielen"}'], "läuft · Wohnzimmer · Musikdienst"]);

    // wegtippen gilt für dieses Hören; ein neuer Start holt die Ansicht zurück
    await s.tippe('#mu-g [data-mu="zu"]');
    p.eq("„Übersicht ›“ schließt und merkt sich das Hören", [await offen(s), await s.js(() => localStorage.getItem("muKlein"))], [false, String(w.seit)]);
    w.lied = 1; await s.zeit(40e3); await still(s);
    p.eq("weggetippt: auch ein neuer Titel holt sie nicht zurück; die Kachel zeigt ihn", [await offen(s), await s.js(() => document.querySelector("#fokus-kacheln .mu-k b").textContent), await s.js(() => document.querySelector("#fokus-kacheln .mu-k .wo").textContent)], [false, "Gleis ohne Ende", "Musik · Wohnzimmer"]);
    w.seit += 600e3; await s.zeit(11e3); await gruen(s, "neuer Start: groß");
    p.eq("neuer Start (neues „seit“): große Ansicht kommt wieder", (await gross(s)).titel, "Gleis ohne Ende");
    await tipp(s, null, 30, 400);
    await s.warte(() => document.querySelector("#mu-g").hidden, { was: "weggetippt" });
    p.eq("Tipp irgendwo in die Ansicht macht sie klein", await s.js(() => localStorage.getItem("muKlein")), String(w.seit));
    w.zustand = "aus"; await s.zeit(6e3); await still(s);
    p.eq("Musik aus: Kachel weg", await s.js(() => !!document.querySelector("#fokus-kacheln .mu-k")), false);
    await s.gehe("freizeit");
    p.eq("Musik aus: Kasten „Gerade läuft nichts.“", await kasten(s), ["Gerade läuft nichts.", "Räume", "Sonos verbundenTrennen"]);
    await s.zu();
  }

  // ---------- Räume: Fenster aus dem Kasten und aus der großen Ansicht
  {
    const w = dienst({ zustand: "pause" }), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w) });
    await start(s);
    await s.tippe('#musik [data-mu="blatt-raum"]'); await s.warte(() => document.querySelector("#mu-s .mu-raum"), { was: "Räume geladen" });
    p.eq("Räume: Liste mit Lage, Lautstärke, Haken; letzter Raum der Gruppe und Unerreichbares gesperrt; Name wörtlich", await blatt(s), ["Musik spielt in Wohnzimmer",
      "Wohnzimmer | spielt mit | 24 | ✓ fest", "Küche | pausiert | 10 | ○ anzeigen", "Bad | still | stumm | ○", "Fernseher | Fernsehton | – | ○", `${XSS} | nicht erreichbar | – | ○ fest`]);
    p.eq("Räume: aus dem Namen entsteht kein Element; Abruf GET /raeume", [await s.js(() => document.querySelectorAll("#mu-s img").length), an(s, MU + "/raeume").map(a => a.methode + " " + a.kopf["x-castle-pass"])], [0, ["GET " + PASS]]);
    const befehl = async wahl => { const n = w.befehle.length; await s.tippe(wahl); await still(s); return w.befehle.slice(n); };
    p.eq("Raum lauter (hebt „stumm“ auf)", [await befehl('.mu-raum:nth-child(3) [data-mu="raum-lauter"]'), (await blatt(s))[3]], [['{"was":"raumLaut","raum":"P3","um":3}'], "Bad | still | 18 | ○"]);
    p.eq("Raum leiser", [await befehl('.mu-raum:nth-child(1) [data-mu="raum-leiser"]'), (await blatt(s))[1]], [['{"was":"raumLaut","raum":"P1","um":-3}'], "Wohnzimmer | spielt mit | 21 | ✓ fest"]);
    const v = status(s);
    p.eq("Raum dazuschalten: Haken, beide Räume lassen sich wieder lösen; die Anzeige wird gleich nachgezogen", [await befehl('.mu-raum:nth-child(3) .mu-r-h'), (await blatt(s)).slice(1, 4), status(s) - v],
      [['{"was":"raumDazu","raum":"P3"}'], ["Wohnzimmer | spielt mit | 21 | ✓", "Küche | pausiert | 10 | ○ anzeigen", "Bad | spielt mit | 18 | ✓"], 1]);
    p.eq("Raum herausnehmen", [await befehl('.mu-raum:nth-child(1) .mu-r-h'), (await blatt(s))[1]], [['{"was":"raumWeg","raum":"P1"}'], "Wohnzimmer | still | 21 | ○"]);
    await s.tippe(".mu-raum:nth-child(4) .mu-r-h"); await s.tippe(".mu-raum:nth-child(5) .mu-r-h");
    p.eq("gesperrter Haken (nicht erreichbar) sendet nichts", w.befehle.filter(b => /P5/.test(b)), []);
    p.eq("„anzeigen“ wechselt zum Raum mit anderer Musik", [await befehl('.mu-raum:nth-child(2) [data-mu="raum-ziel"]'), (await blatt(s)).slice(0, 3), (await kasten(s))[0]],
      [['{"was":"ziel","raum":"P2"}'], ["Musik spielt in Küche", "Wohnzimmer | still | 21 | ○", "Küche | spielt mit | 10 | ✓ fest"], "Nordlicht über AubingDie Kartografen · Küche · pausiert"]);
    w.fehler = { status: 409, error: "Ein Raum muss bleiben" };
    await befehl('.mu-raum:nth-child(3) [data-mu="raum-lauter"]');
    p.eq("Räume: Fehler des Dienstes als Meldung, Liste bleibt", [await s.text("#mu-s-meld"), (await blatt(s))[3]], ["Ein Raum muss bleiben", "Bad | still | 18 | ○"]);
    w.fehler = null; w.raeume[2].laut = 40; const r0 = an(s, MU + "/raeume").length;
    await s.zeit(10500); await s.warte(() => /40/.test(document.querySelector(".mu-raum:nth-child(3) .mu-rl b").textContent), { was: "Räume aufgefrischt" });
    p.eq("Räume: alle 10 s frisch, solange offen; Meldung nach 6 s weg", [an(s, MU + "/raeume").length - r0, await s.sichtbar("#mu-s-meld")], [1, false]);
    await s.tippe('#mu-s [data-mu="blatt-zu"]');
    p.eq("× schließt das Fenster", await blatt(s), null);
    await s.tippe('#musik [data-mu="blatt-raum"]'); await tipp(s, null, 6, 6); await s.warte(() => document.querySelector("#mu-s").hidden, { was: "Räume zu" });
    p.eq("Tipp neben das Fenster schließt es", await blatt(s), null);
    await s.tippe('#musik [data-mu="blatt-raum"]'); await s.taste("Escape");
    p.eq("Esc schließt es", await blatt(s), null);
    const r1 = an(s, MU + "/raeume").length; await s.zeit(25e3);
    p.eq("geschlossen: keine Abfrage der Räume mehr", an(s, MU + "/raeume").length, r1);
    await s.tippe('#musik [data-mu="blatt-raum"]'); await s.zeit(140e3);
    p.eq("offen gelassen: schließt nach 2 min ohne Bedienung (die Seite geht zur Übersicht)", [await blatt(s), await s.js(() => location.hash)], [null, "#start"]);
    // leer, Fehler beim Laden, sehr viele Räume
    await s.gehe("freizeit"); w.raeume = []; w.ziel = "";
    await s.tippe('#musik [data-mu="blatt-raum"]'); await s.warte(() => /Keine Räume/.test(document.querySelector("#mu-s-i").textContent), { was: "leere Räume" });
    p.eq("keine Räume: Hinweis", await blatt(s), ["", "Keine Räume gefunden."]);
    await s.taste("Escape"); w.raeume = Array.from({ length: 20 }, (_, i) => ({ id: "R" + i, name: "Raum " + i + " mit einem ziemlich langen Namen im Dachgeschoss hinten links", dabei: i < 2, lage: "spielt", laut: 100, stumm: false })); w.ziel = "Raum 0 + 1";
    await s.tippe('#musik [data-mu="blatt-raum"]'); await s.warte(() => document.querySelectorAll("#mu-s .mu-raum").length > 5, { was: "viele Räume" });
    for (const [b, h] of [[1180, 820], [390, 844]]) {
      await s.groesse(b, h);
      p.eq(`${b}×${h}: höchstens 16 Räume, Fenster nicht breiter als das Bild, Liste rollt, Namen gekürzt, Fenster ganz im Bild`, await s.js(() => { const k = document.querySelector(".mu-s-k").getBoundingClientRect(), i = document.querySelector("#mu-s-i");
        return [document.querySelectorAll("#mu-s .mu-raum").length, k.left >= 0 && k.right <= innerWidth && k.top >= 0 && k.bottom <= innerHeight, i.scrollHeight > i.clientHeight, i.scrollWidth <= i.clientWidth + 1,
          [...document.querySelectorAll("#mu-s .mu-raum button")].every(x => { const r = x.getBoundingClientRect(); return r.right <= innerWidth && r.width >= 44; })]; }), [16, true, true, true, true]);
    }
    await s.groesse(1180, 820); await s.taste("Escape");
    w.raumFehler = { status: 502, error: "Sonos nicht erreichbar" };
    await s.tippe('#musik [data-mu="blatt-raum"]'); await s.warte(() => !document.querySelector("#mu-s-meld").hidden, { was: "Fehler beim Laden der Räume" });
    p.eq("Räume nicht ladbar: Meldung", await s.text("#mu-s-meld"), "Das hat gerade nicht geklappt");
    await s.zu();
  }

  // ---------- Trennen und Verbinden
  {
    const w = dienst({ zustand: "aus" }), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w) });
    await start(s);
    await s.tippe('#musik [data-mu="trennen"]');
    p.eq("Trennen fragt nach", [await s.sichtbar("#sa-frage"), await s.text("#sa-frage-t"), await s.text("#sa-frage-h"), await s.text("#sa-frage-ja")], [true, "Sonos trennen?", "Die Musik wird dann nicht mehr angezeigt, bis du neu verbindest.", "Trennen"]);
    await fest(s, "#sa-frage-nein"); await s.tippe("#sa-frage-nein");
    p.eq("Abbrechen: nichts gesendet", [await s.sichtbar("#sa-frage"), w.befehle], [false, []]);
    w.fehler = { status: 502, error: "Sonos nicht erreichbar" };
    await s.tippe('#musik [data-mu="trennen"]'); await s.zeit(500); await fest(s, "#sa-frage-ja"); await s.tippe("#sa-frage-ja"); await s.warte(() => !document.querySelector("#toast").hidden, { was: "Hinweis" });
    p.eq("Trennen scheitert: Hinweis, bleibt verbunden", [await s.text("#toast-t"), (await kasten(s))[2]], ["Sonos nicht erreichbar", "Sonos verbundenTrennen"]);
    w.fehler = null; await s.zeit(10500);              // der Hinweis ist wieder weg
    await s.tippe('#musik [data-mu="trennen"]'); await s.zeit(500); await fest(s, "#sa-frage-ja"); await s.tippe("#sa-frage-ja"); await still(s); await s.zeit(16e3);   // (eine Abfrage, die gerade unterwegs war, ist damit überholt)
    await s.warte(() => document.querySelector('#musik [data-mu="verbinden"]'), { was: "getrennt" });
    p.eq("Trennen: POST /trennen, danach „Mit Sonos verbinden“", [w.befehle, await kasten(s)], [["trennen {}", "trennen {}"], ["Zeigt auf dem Tablet groß an, was über Sonos läuft.", "Mit Sonos verbinden"]]);
    w.befehle.length = 0; w.link = "https://evil.example.com/login";
    await s.tippe('#musik [data-mu="verbinden"]'); await s.warte(() => !document.querySelector("#mu-msg").hidden, { was: "Meldung" });
    p.eq("Verbinden: Link, der nicht zu Sonos führt, wird nicht gezeigt", [await s.text("#mu-msg"), await s.js(() => document.querySelectorAll("#mu-msg a").length)], ["unerwartete Antwort", 0]);
    w.link = "javascript:alert(1)"; await s.tippe('#musik [data-mu="verbinden"]'); await still(s);
    p.eq("Verbinden: javascript:-Link wird nicht gezeigt", await s.js(() => document.querySelectorAll("#mu-msg a").length), 0);
    w.link = null; await s.tippe('#musik [data-mu="verbinden"]'); await s.warte(() => document.querySelector("#mu-msg a"), { was: "Link zu Sonos" });
    p.eq("Verbinden: POST /verbinden, Link zur Anmeldung bei Sonos in neuem Fenster", [w.befehle, await s.text("#mu-msg"), await s.js(() => { const a = document.querySelector("#mu-msg a"); return [a.href.split("?")[0], a.target, a.rel]; })],
      [["verbinden {}", "verbinden {}", "verbinden {}"], "1. Bei Sonos anmelden und zustimmen (10 Minuten gültig).\n2. Danach hierher zurück, die Verbindung wird automatisch erkannt.", ["https://api.sonos.com/login/v3/oauth", "_blank", "noopener noreferrer"]]);
    const v = status(s); await s.zeit(11e3);
    p.eq("Verbinden: fragt alle 5 s nach", status(s) - v, 2);
    w.verbunden = true; w.zustand = "spielt"; await s.zeit(5500); await s.warte(() => document.querySelector("#musik .mu-jetzt"), { was: "verbunden" });
    p.eq("Verbindung erkannt: Hinweis weg, Kasten zeigt, was läuft", [await s.sichtbar("#mu-msg"), (await kasten(s))[0]], [false, "Nordlicht über AubingDie Kartografen · Wohnzimmer"]);
    await s.zu();
  }

  // ---------- Zustände des Dienstes
  for (const [name, o, soll, grossSoll] of [
    ["nicht eingerichtet (Schlüssel fehlen)", { verbunden: false, eingerichtet: false }, ["Noch nicht eingerichtet: Es fehlen die beiden Sonos-Schlüssel (siehe README, „Musik“)."], null],
    ["Freigabe verloren", { verbunden: false, verloren: true }, ["Die Freigabe bei Sonos gilt nicht mehr – bitte neu verbinden.", "Mit Sonos verbinden"], null],
    ["Fernsehton (der Dienst meldet dann „aus“)", { zustand: "aus" }, ["Gerade läuft nichts.", "Räume", "Sonos verbundenTrennen"], null],
    ["Radio: kein Titelsprung, kein Balken, keine Zusatzknöpfe", { art: "radio", raum: "Küche", dienst: "" }, null, { wo: "Radio · Küche", lauf: null, knoepfe: ["Pause", "Leiser", "24", "Lauter"], mehr: ["Räume"], next: "" }],
    ["Eingang mit fester Lautstärke, stumm", { art: "eingang", laut: null, kann: { pause: false } }, null, { wo: "Eingang · Wohnzimmer · Musikdienst", lauf: null, knoepfe: [], mehr: ["Räume"], next: "" }],
    ["stumm geschaltet", { stumm: true }, null, { wo: "läuft · Wohnzimmer · Musikdienst", lauf: "3:41", knoepfe: ["Voriger Titel", "Pause", "Nächster Titel", "Leiser", "stumm", "Lauter"] }],
    ["Stand hinter dem Ende: bleibt bei der Dauer", { pos: 400000 }, null, { lauf: "3:41", pos: "3:41", balken: "100%" }],
    ["Bild ohne Kennung (Adresse statt Kennung): kein Abruf, Platzhalter", { extra: { bild: "https://bilder.example.com/cover.jpg" } }, null, { bilder: 0, src: null }],
    ["Bild in falschem Format (SVG): Platzhalter", { bild: { art: "image/svg+xml", daten: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>") } }, null, { bilder: 1, src: null }],
    ["Bild fehlt (404): Platzhalter, kein zweiter Versuch", { bild: null }, null, { bilder: 1, src: null }],
    ["fremder Text mit HTML und Überlänge", { extra: { titel: XSS + " " + "sehr lang ".repeat(40), von: "<b>fett</b>", album: "<i>Album</i>", raum: "<u>Raum</u>", dienst: "<s>Dienst</s>", naechstes: { titel: XSS, von: "<b>x</b>" } } }, null,
      { wo: "läuft · <u>Raum</u> · <s>Dienst</s>", von: "<b>fett</b>", album: "<i>Album</i>", next: `Als Nächstes: ${XSS} · <b>x</b>`, elemente: 0, titelLang: 160 }],
  ]) {
    const w = dienst(o), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w) });
    await start(s);
    if (soll) p.eq("Zustand " + name, [await kasten(s), await offen(s)], [soll, false]);
    else {
      await s.zeit(21e3); await gruen(s); const g = await gross(s);
      const mehr = await s.js(() => ({ pos: document.querySelector("#mu-pos").textContent, balken: document.querySelector("#mu-balken").style.width, src: document.querySelector("#mu-g img").getAttribute("src"),
        elemente: document.querySelectorAll("#mu-titel *, #mu-von *, #mu-album *, #mu-wo-t *, #mu-next :not(b), #musik .mu-jetzt b *, #musik .mu-jetzt small *").length, titelLang: document.querySelector("#mu-titel").textContent.length }));
      const ist = { ...g, ...mehr, bilder: w.bilder || 0 };
      p.eq("Zustand " + name, Object.fromEntries(Object.keys(grossSoll).map(k => [k, ist[k]])), grossSoll);
      if (grossSoll.src === null) p.eq(name + ": Platzhalter sichtbar, nichts an fremde Adressen", [await s.js(() => getComputedStyle(document.querySelector("#mu-g img")).display), s.an("example.com").length, an(s, "/bild").length], ["none", 0, grossSoll.bilder]);
      if (grossSoll.titelLang) for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180]]) { await s.groesse(b, h);
        p.eq(`${b}×${h}: große Ansicht mit überlangem Text – alles im Bild, Knöpfe mindestens 44 px`, await s.js(() => { const g = document.querySelector("#mu-g");
          return [document.documentElement.scrollWidth <= innerWidth,
            [...g.querySelectorAll("button, #mu-titel, #mu-von, #mu-next, .mu-cover")].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight); }).map(e => e.id || e.dataset.mu || e.className),
            [...g.querySelectorAll("button")].every(e => e.getBoundingClientRect().width >= 44 && e.getBoundingClientRect().height >= 44)]; }), [true, [], true]); }
    }
    await s.zu();
  }

  // ---------- falsches Passwort, Sperre, Ausfall, Unsinn
  {
    const w = dienst(), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w) });
    await start(s); await s.zeit(21e3); await gruen(s);
    w.statusFehler = "aus"; await s.zeit(11e3); await still(s);
    p.eq("zwei Aussetzer: Anzeige bleibt stehen", [await offen(s), (await kasten(s))?.[0]], [true, "Nordlicht über AubingDie Kartografen · Wohnzimmer"]);
    await s.zeit(5e3); await still(s);
    p.eq("dritter Aussetzer in Folge: nichts mehr zeigen (Ansicht zu, Kasten weg)", [await offen(s), await kasten(s)], [false, null]);
    const v = status(s); await s.zeit(61e3);
    p.eq("ohne Stand: weiter im 30-s-Takt gefragt", status(s) - v, 2);
    w.statusFehler = null; await s.taste("Shift"); await s.zeit(31e3); await still(s);
    p.eq("Dienst wieder da: Kasten wieder da", (await kasten(s))?.[0], "Nordlicht über AubingDie Kartografen · Wohnzimmer");
    w.statusFehler = { status: 200, body: { zustand: "spielt", titel: "ohne verbunden" } }; await s.zeit(6e3); await still(s);
    p.eq("unerwartete Antwort zählt als Aussetzer (Anzeige bleibt zunächst)", (await kasten(s))?.[0], "Nordlicht über AubingDie Kartografen · Wohnzimmer");
    w.statusFehler = { status: 429, body: { error: "gesperrt", bis: U + 3600e3 } }; await s.zeit(6e3); await still(s);
    p.eq("gesperrt (429): sofort nichts mehr zeigen", [await kasten(s), await offen(s)], [null, false]);
    await s.zu();
  }
  {
    const w = dienst(), s = await p.seite({ hash: "freizeit", speicher: { lichtPass: JSON.stringify("falsch-1") }, quellen: welt(w) });
    await start(s); await s.zeit(25e3);
    p.eq("falsches Passwort (401): kein Kasten, keine große Ansicht, kein Bild-Abruf", [await kasten(s), await offen(s), an(s, "/bild").length, an(s, MU + "/status")[0].kopf["x-castle-pass"]], [null, false, 0, "falsch-1"]);
    await s.zu();
  }

  // ---------- Abfragetakt
  {
    const w = dienst(), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w) });
    await s.zeit(3000); const a = status(s); await s.zeit(27e3);
    p.eq("Takt beim Spielen: erste Abfrage nach 2,5 s, dann alle 5 s", [a, status(s)], [1, 6]);
    await s.zu();
  }
  {
    const w = dienst({ zustand: "aus" }), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w) });
    await s.zeit(130e3); const a = status(s); await s.zeit(70e3);
    p.eq("Takt in Ruhe: 2 min nach der Bedienung alle 15 s, danach alle 30 s", [a, status(s)], [9, 11]);
    await s.zu();
  }
  {
    const w = dienst({ verbunden: false }), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w) });
    await s.zeit(290e3); const a = status(s); await s.zeit(30e3);
    p.eq("Takt ohne Verbindung zu Sonos: alle 5 min", [a, status(s)], [1, 2]);
    await s.zu();
  }

  // ---------- Handy: nur die Kachel, groß erst nach Antippen; Besuchsmodus; Tippen in ein Feld
  {
    const w = dienst(), s = await p.seite({ hash: "start", breite: 390, hoehe: 844, speicher: SP, quellen: welt(w) });
    await start(s); await s.zeit(25e3); await still(s);
    p.eq("Handy: Musik öffnet sich nicht von selbst, die Kachel steht da", [await offen(s), await s.js(() => document.querySelector("#fokus-kacheln .mu-k b")?.textContent)], [false, "Nordlicht über Aubing"]);
    await s.tippe("#fokus-kacheln .mu-k");
    p.eq("Handy: Kachel antippen zeigt groß", [await offen(s), (await gross(s)).titel], [true, "Nordlicht über Aubing"]);
    p.eq("Handy: große Ansicht ragt nirgends über den Rand", await s.js(() => [...document.querySelectorAll("#mu-g *")].filter(x => !x.closest("#mu-hg")).filter(x => { const r = x.getBoundingClientRect(); return r.width && (r.right > innerWidth + 0.5 || r.left < -0.5); }).map(x => x.id || x.className || x.tagName)), []);
    await s.tippe('#mu-g [data-mu="zu"]'); await s.gehe("freizeit");
    p.eq("Handy: Kasten auf „Freizeit“ passt ins Bild", await s.js(() => { const b = document.querySelector("#musik").getBoundingClientRect(); return [document.documentElement.scrollWidth <= innerWidth, b.left >= 0 && b.right <= innerWidth, document.querySelector("#musik .mu-jetzt b").textContent]; }), [true, true, "Nordlicht über Aubing"]);
    await s.zu();
  }
  {
    const w = dienst(), s = await p.seite({ hash: "freizeit", speicher: { ...SP, besuch: true }, quellen: welt(w) });
    await start(s);
    p.eq("Besuchsmodus: Kasten ohne „Trennen“", await kasten(s), ["Nordlicht über AubingDie Kartografen · Wohnzimmer", "Räume"]);
    await s.zeit(21e3); await gruen(s, "Besuch: groß");
    p.eq("Besuchsmodus: große Ansicht erscheint auch", (await gross(s)).titel, "Nordlicht über Aubing");
    w.verbunden = false; await s.zeit(6e3); await still(s);
    p.eq("Besuchsmodus, Sonos nicht verbunden: kein Kasten (kein „Verbinden“ für Gäste)", [await kasten(s), await offen(s)], [null, false]);
    await s.zu();
  }
  {
    const w = dienst(), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w) });
    await s.tippe("#kw-input"); await s.zeit(40e3); await still(s);
    p.eq("Eingabefeld hat den Fokus: Musik drängt sich nicht davor", [await s.js(() => document.activeElement.id), await offen(s), (await kasten(s))?.[0]], ["kw-input", false, "Nordlicht über AubingDie Kartografen · Wohnzimmer"]);
    await s.zu();
  }
}
