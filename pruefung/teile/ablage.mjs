// Start ohne Netz (sw.js): läuft hier in Node mit nachgestelltem Netz und nachgestellter Ablage des Browsers – was wird abgelegt,
// was aus der Ablage geliefert, was nie angefasst. Dazu in der Seite: Anmeldung des Skripts, Nachholen von Daten aus der Ablage.
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const W = "https://beispiel.test/Muenchen-radar/", text = readFileSync(new URL("../../sw.js", import.meta.url), "utf8");
const seite = (v, s = "a") => `<link rel="icon" href="img/burg.svg"><style>@font-face{src:url(fonts/${s}.woff2)}:root{--p-nah:url(img/pano-${s}.webp)}</style><script src="js/skin.js?v=${v}"></script><script src="js/app.js?v=${v}"></script>`;

function umgebung(quelle = text) {
  const speicher = new Map(), hoerer = {}, warten = [], u = { netz: {}, rufe: [], abgemeldet: false, warten };
  const url = r => typeof r === "string" ? new URL(r, W).href : r.url;
  const cache = n => { if (!speicher.has(n)) speicher.set(n, new Map()); const m = speicher.get(n); return {
    match: async r => m.get(url(r))?.clone(), put: async (r, a) => { m.set(url(r), a); }, delete: async r => m.delete(url(r)), keys: async () => [...m.keys()].map(k => ({ url: k })) }; };
  u.ablage = () => [...(speicher.get("castle-1") || new Map()).keys()].map(k => k.replace(W, "") || "SEITE").sort();
  u.speicher = speicher;
  // Netz: Pfad → Text | { status, text, typ } | "aus" | "haengt"
  const fetch = async r => {
    const p = url(r).replace(W, ""); u.rufe.push(p || "SEITE");
    let a = u.netz[p]; if (a === "aus" || u.netz.aus) throw new TypeError("Failed to fetch"); if (a === "haengt" || u.netz.haengt) return new Promise(() => {});
    if (a === undefined) a = { status: 404, text: "fehlt" }; if (typeof a === "string") a = { text: a };
    const typ = a.typ || (p === "" ? "text/html" : p.endsWith(".json") ? "application/json" : "text/javascript");
    const x = new Response(a.text, { status: a.status || 200, headers: { "content-type": typ, date: new Date(u.jetzt).toUTCString() } });
    const echt = x.clone.bind(x), basic = y => { Object.defineProperty(y, "type", { value: "basic" }); return y; };
    x.clone = () => basic(echt()); return basic(x);
  };
  u.jetzt = Date.now(); let frist = 0;
  const self = { location: { href: W + "sw.js" }, addEventListener: (n, f) => { hoerer[n] = f; }, skipWaiting() {}, clients: { claim: async () => {} }, registration: { unregister: async () => { u.abgemeldet = true; } } };
  const D = class extends Date { static now() { return u.jetzt; } };
  runInContext(quelle, createContext({ self, caches: { open: async n => cache(n), keys: async () => [...speicher.keys()], delete: async n => speicher.delete(n) }, fetch, URL, Response, Headers, Set, Date: D, console,
    setTimeout: (f, ms) => { frist = ms; return setTimeout(f, u.netz.haengt || Object.values(u.netz).includes("haengt") ? 5 : ms); }, clearTimeout }));
  u.frist = () => frist;
  const erledigt = async () => { while (warten.length) await warten.shift(); };
  u.ereignis = async n => { hoerer[n]({ waitUntil: p => warten.push(p) }); await erledigt(); };
  // Abruf der Seite: null = der Dienst fasst ihn nicht an
  u.hole = async (pfad, o = {}) => {
    let antwort = null;
    hoerer.fetch({ request: { url: new URL(pfad, W).href, method: "GET", mode: pfad === "" ? "navigate" : "cors", ...o }, waitUntil: p => warten.push(p), respondWith: p => { antwort = p; } });
    if (!antwort) return null;
    const r = await antwort.catch(e => ({ fehler: e.message })); await erledigt();
    return r.fehler ? r.fehler : [r.status, await r.text(), r.headers.get("x-aus-ablage")].filter(x => x !== null).join("|");
  };
  return u;
}
const welt = v => ({ "": seite(v), ["js/skin.js?v=" + v]: "skin " + v, ["js/app.js?v=" + v]: "app " + v, "img/burg.svg": "burg", "fonts/a.woff2": "schrift", "img/pano-a.webp": "stadt", "lib/qrcode.js": "qr", "data/s4-soll.json": '{"s4":1}', "data/pollen.json": '{"p":1}' });
const DATEIEN = v => ["SEITE", "data/s4-soll.json", "fonts/a.woff2", "img/burg.svg", "img/pano-a.webp", `js/app.js?v=${v}`, `js/skin.js?v=${v}`, "lib/qrcode.js"].sort();

export default async function (p) {
  let u = umgebung(); u.netz = welt("a1");
  await u.ereignis("install"); await u.ereignis("activate");
  p.eq("Ablage: schon beim ersten Besuch die Seite mit allem, worauf sie verweist", u.ablage(), DATEIEN("a1"));
  p.eq("Ablage: Daten kommen beim Abruf dazu", [await u.hole("data/pollen.json"), u.ablage().includes("data/pollen.json")], ['200|{"p":1}', true]);
  // neue Fassung
  Object.assign(u.netz, welt("b2"));
  p.eq("Mit Netz gilt das Netz: neue Fassung sofort", await u.hole(""), "200|" + seite("b2"));
  p.eq("… danach liegen nur noch ihre Skripte da", u.ablage().filter(x => x.startsWith("js/")), ["js/app.js?v=b2", "js/skin.js?v=b2"]);
  // Skript der neuen Fassung kommt nicht an: die alte bleibt vollständig
  u.netz[""] = seite("c3"); u.netz["js/skin.js?v=c3"] = "skin c3"; u.netz["js/app.js?v=c3"] = "aus";
  await u.hole("");
  u.netz = { aus: true };
  p.eq("Halb angekommene Fassung wird nicht zur Ablage", [await u.hole(""), await u.hole("js/app.js?v=b2")], ["200|" + seite("b2"), "200|app b2"]);
  p.eq("Ohne Netz: Daten aus der Ablage tragen die Kopfzeile", await u.hole("data/pollen.json"), '200|{"p":1}|1');
  p.eq("Ohne Netz und ohne Ablage: Fehler wie sonst", await u.hole("data/ferien.json"), "Failed to fetch");
  p.eq("Danach Skripte 30 s gleich aus der Ablage, ohne das Netz zu fragen", (u.rufe.length = 0, await u.hole("img/burg.svg"), u.rufe), []);
  u.jetzt += 31e3; await u.hole("img/burg.svg");
  p.eq("… dann wieder erst das Netz", u.rufe, ["img/burg.svg"]);
  // langsames Netz, Störung, fremde Anmeldeseite
  u.netz = { haengt: true };
  p.eq("Netz hängt: nach 5 s aus der Ablage", [await u.hole(""), u.frist()], ["200|" + seite("b2"), 5000]);
  u.jetzt += 31e3; u.netz = { "": { status: 503, text: "Störung" }, "data/pollen.json": { status: 404, text: "fehlt" } };
  p.eq("Störung (503): die Ablage; „nicht gefunden“ (404) kommt durch", [await u.hole(""), await u.hole("data/pollen.json")], ["200|" + seite("b2"), "404|fehlt"]);
  const portal = { text: "<html>WLAN-Anmeldung</html>", typ: "text/html" };
  u.jetzt += 31e3; u.netz = { "": portal, "data/pollen.json": portal, "img/burg.svg": portal };
  for (const x of ["", "data/pollen.json", "img/burg.svg"]) await u.hole(x);
  u.jetzt += 31e3; u.netz = { aus: true };
  p.eq("Anmeldeseite eines WLANs verdirbt die Ablage nicht", [await u.hole(""), await u.hole("data/pollen.json"), await u.hole("img/burg.svg")], ["200|" + seite("b2"), '200|{"p":1}|1', "200|burg"]);
  // nie angefasst
  const nie = [["https://katzingers-heizung.katzingers-castle.workers.dev/status"], ["https://api.open-meteo.com/v1/forecast?x=1"], ["", { mode: "cors" }], ["data/pollen.json", { method: "POST" }], ["data/baeder/2027.json"], ["https://beispiel.test/anderes/js/app.js"], ["andere.html", { mode: "navigate" }]];
  p.eq("Nie angefasst: andere Herkunft, Versionsprüfung, POST, andere Pfade", await Promise.all(nie.map(x => u.hole(...x))), nie.map(() => null));
  // Bilder des Panoramas sind Zierde: fehlt eines, wird die Fassung trotzdem abgelegt, beim nächsten Mal kommt es dazu
  u = umgebung(); u.netz = { ...welt("a1"), "img/pano-a.webp": "aus" }; await u.ereignis("install");
  p.eq("Bild des Panoramas kommt nicht an: die Fassung liegt trotzdem da", u.ablage(), DATEIEN("a1").filter(x => x !== "img/pano-a.webp"));
  u.netz = welt("a1"); await u.hole("");
  p.eq("… beim nächsten Laden kommt es dazu", u.ablage(), DATEIEN("a1"));
  // andere Schrift, andere Bilder: Was die neue Fassung nicht mehr nennt, fällt heraus
  Object.assign(u.netz, welt("b2"), { "": seite("b2", "neu"), "fonts/neu.woff2": "schrift 2", "img/pano-neu.webp": "stadt 2" }); await u.hole("");
  p.eq("Neue Fassung mit anderer Schrift und anderen Bildern: die alten fallen heraus", u.ablage(), DATEIEN("b2").map(x => x.replace("fonts/a.", "fonts/neu.").replace("pano-a.", "pano-neu.")).sort());
  // Fahrplan täglich
  u = umgebung(); u.netz = welt("a1"); await u.ereignis("install"); u.rufe.length = 0;
  await u.hole(""); const heute = u.rufe.filter(x => x.includes("s4-soll")).length; u.jetzt += 25 * 3600e3; await u.hole("");
  p.eq("Soll-Fahrplan: höchstens einmal am Tag neu", [heute, u.rufe.filter(x => x.includes("s4-soll")).length], [0, 1]);
  // Installation ohne Netz; Notausschalter; alte Ablage
  u = umgebung(); u.netz = { aus: true }; await u.ereignis("install");
  p.eq("Installation ohne Netz: kein Fehler, leere Ablage", u.ablage(), []);
  u.speicher.set("castle-0", new Map()); u.speicher.set("fremd", new Map()); await u.ereignis("activate");
  p.eq("Ablage einer früheren Bauart fällt weg, fremde bleibt", [...u.speicher.keys()].filter(k => k !== "castle-1"), ["fremd"]);
  u = umgebung(text.replace("const AUS = false;", "const AUS = true;")); u.speicher.set("castle-1", new Map([[W, new Response("x")]])); await u.ereignis("install"); await u.ereignis("activate");
  p.eq("Notausschalter: Ablage gelöscht, abgemeldet, nichts mehr angefasst", [[...u.speicher.keys()], u.abgemeldet, await u.hole("")], [[], true, null]);

  // in der Seite
  let netz = false;
  const POL = /\/data\/pollen\.json/;
  const s = await p.seite({ quellen: [[POL, () => ({ json: {}, kopf: netz ? {} : { "x-aus-ablage": "1" } })]] });
  p.eq("Seite: angemeldet erst nach 10 s", await s.js(() => window.__sw || null), null);
  await s.zeit(10100);
  p.eq("… dann sw.js neben der Seite", await s.js(() => window.__sw), ["sw.js"]);
  const n = s.an(POL).length; netz = true;
  await s.zeit(61e3);
  p.eq("Daten aus der Ablage: nach einer Minute nachgeholt", s.an(POL).length - n, 1);
  await s.zeit(5 * 60e3);
  p.eq("… und dann nicht mehr", s.an(POL).length - n, 1);
  p.eq("keine Fehler in der Seite", s.fehler, []);
  await s.zu();
}
