// Katzingers Castle – Saugroboter: Bedeutung der Gerätewerte (deutsch) und Regeln der Automatik.
// Reine Funktionen ohne Netz und Speicher (geprüft in pruefen.mjs).

// ---------- Zustand (get_status.state) → Text und Art
// Art: aktiv · station · rueck (zurück zur Station) · pause · fehler · steht · aus (offline)
const REINIGT = new Set([5, 11, 17, 18]);
// Schritte an der Station, die auch mitten in einem Auftrag vorkommen (Staub leeren, Mopps waschen oder dorthin fahren,
// Mopps ablegen/aufnehmen): mit offenem Auftrag (in_cleaning) läuft die Reinigung danach weiter – sie zählen dann als „aktiv“
const ZWISCHEN = new Set([22, 23, 25, 26, 33, 34, 6310]);
// Auftrag noch nicht fertig: in_cleaning 1 ganze Wohnung, 2 Zone, 3 Räume, 4 Kartierung (0 = abgeschlossen)
export const imAuftrag = st => [1, 2, 3, 4].includes(st?.in_cleaning);
const NUR_WISCHEN = new Set([6301, 6304, 6307]), SAUGT_WISCHT = new Set([6302, 6303, 6305, 6306, 6308, 6309]);
const ZUSTAND = {
  1: ["startet", "aktiv"], 2: ["Ladegerät getrennt", "steht"], 4: ["fährt ferngesteuert", "aktiv"], 6: ["zurück zur Station", "rueck"],
  7: ["fährt von Hand", "aktiv"], 8: ["lädt", "station"], 9: ["Ladeproblem", "fehler"], 10: ["pausiert", "pause"], 12: ["Fehler", "fehler"],
  13: ["schaltet ab", "steht"], 14: ["Update läuft", "station"], 15: ["dockt an", "rueck"], 16: ["fährt zum Ziel", "aktiv"],
  22: ["leert den Staubbehälter", "station"], 23: ["wäscht die Mopps", "station"], 25: ["wäscht die Mopps", "station"],
  26: ["zurück zur Station", "rueck"], 28: ["Videoanruf", "steht"], 29: ["kartiert", "aktiv"], 30: ["unterwegs", "aktiv"], 32: ["unterwegs", "aktiv"],
  33: ["nimmt die Mopps auf", "station"], 34: ["legt die Mopps ab", "station"], 100: ["in der Station", "station"], 101: ["offline", "aus"],
  103: ["gesperrt", "steht"], 202: ["trocknet die Mopps", "station"], 6310: ["zurück zur Station", "rueck"],
};

// ---------- Roboterfehler (error_code) und Stationsfehler (dock_error_status)
export const FEHLER = {
  1: "Laserkopf blockiert", 2: "Stoßfänger klemmt", 3: "Räder hängen in der Luft", 4: "Absturzsensor-Fehler",
  5: "Hauptbürste verklemmt", 6: "Seitenbürste verklemmt", 7: "Räder blockiert", 8: "Roboter steckt fest", 9: "Staubbehälter fehlt",
  10: "Filter nass oder verstopft", 11: "Starkes Magnetfeld erkannt", 12: "Akku schwach", 13: "Ladefehler", 14: "Akkufehler",
  15: "Wandsensor verschmutzt", 16: "Roboter steht schief", 17: "Seitenbürsten-Fehler", 18: "Gebläsefehler", 19: "Station ohne Strom",
  20: "Bodensensor verschmutzt", 21: "Oberer Stoßfänger gedrückt", 22: "Station nicht gefunden", 23: "Rückkehr zur Station fehlgeschlagen",
  24: "Sperrzone erkannt", 25: "Kamerafehler", 26: "Wandsensor-Fehler", 27: "Wischmodul blockiert", 28: "Roboter auf Teppich",
  29: "Filter verstopft", 30: "Virtuelle Wand erkannt", 31: "Teppich nicht überquerbar", 32: "Interner Fehler",
  34: "Absaugstation reinigen", 35: "Spannungsfehler Absaugstation", 36: "Waschwalze evtl. blockiert", 37: "Waschwalze nicht abgesenkt",
  38: "Frischwassertank prüfen", 39: "Schmutzwassertank prüfen", 40: "Wasserfilter wieder einsetzen", 41: "Frischwassertank leer",
  42: "Sitz des Wasserfilters prüfen", 43: "Fehler Positionierknopf", 44: "Wasserfilter der Station reinigen", 45: "Waschwalze evtl. blockiert",
  48: "Fehler Wasserzufuhr", 49: "Fehler Wasserablauf", 51: "Temperaturschutz aktiv", 52: "Fehler Reinigungskarussell",
  53: "Reinigungskarussell voll", 54: "Wischmodul abgefallen", 55: "Reinigungskarussell prüfen", 56: "Audiofehler",
};
export const STATIONSFEHLER = {
  32: "Staubbehälter oder Filter der Station fehlt", 33: "Gebläsefehler Absaugstation", 34: "Absaugweg verstopft – Staubbeutel voll?",
  35: "Spannungsfehler Absaugstation", 38: "Frischwassertank leer", 39: "Schmutzwassertank voll", 42: "Reinigungsbürste der Station blockiert",
  44: "Wasserfilter verstopft oder Deckel offen", 46: "Staubbehälter nicht eingesetzt", 53: "Reinigungswanne voll oder verstopft",
};
const ganz = v => (Number.isSafeInteger(v) ? v : 0);

// ---------- Modus und Saugleistung (Codes des Saros 10 laut python-roborock)
export const LEISTUNG = { leise: 101, normal: 102, turbo: 103, max: 104, maxplus: 108 };
export const LEISTUNG_TEXT = { 101: "Leise", 102: "Normal", 103: "Turbo", 104: "Max", 108: "Max+", 105: "aus", 110: "SmartPlan", 106: "Individuell" };
export const MODI = ["saugen", "beides", "wischen"];
const WASSER_OK = new Set([201, 202, 203, 208]), ROUTE_OK = new Set([300, 301, 303, 304]);
export function modusAus(st) {
  const f = st.fan_power, w = st.water_box_mode, m = st.mop_mode;
  if ([110, 209, 306].includes(f) || [110, 209, 306].includes(w) || [110, 209, 306].includes(m)) return "smart";
  if ([106, 204, 302].includes(f) || [106, 204, 302].includes(w) || [106, 204, 302].includes(m)) return "individuell";
  if (w !== undefined && w !== 200 && f === 105) return "wischen";
  if (w === 200 || w === undefined) return "saugen";
  return "beides";
}
export function leistungAus(st) { const k = Object.keys(LEISTUNG).find(x => LEISTUNG[x] === st.fan_power); return k || null; }
// Werte für set_clean_motor_mode (speichert nur – danach app_start bzw. app_segment_clean). Wasser und Wischroute bleiben,
// wie sie am Gerät eingestellt sind, solange sie zum Modus passen.
export function motorModus(modus, leistung, st = {}) {
  if (typeof modus !== "string" || !MODI.includes(modus)) throw Object.assign(new Error("Modus unbekannt"), { code: 400 });
  if (leistung != null && (typeof leistung !== "string" || !Object.hasOwn(LEISTUNG, leistung))) throw Object.assign(new Error("Saugleistung unbekannt"), { code: 400 });
  const fan = leistung ? LEISTUNG[leistung] : Object.values(LEISTUNG).includes(st.fan_power) ? st.fan_power : 102;
  const wasser = WASSER_OK.has(st.water_box_mode) ? st.water_box_mode : 202, route = ROUTE_OK.has(st.mop_mode) ? st.mop_mode : 300;
  if (modus === "saugen") return { fan_power: fan, water_box_mode: 200, mop_mode: 300 };
  if (modus === "beides") return { fan_power: fan, water_box_mode: wasser, mop_mode: route };
  return { fan_power: 105, water_box_mode: wasser, mop_mode: route };
}

// Zustand für die Seite: { code, text, art, modus, leistung }
export function zustandAus(st) {
  const code = ganz(st.state), modus = modusAus(st);
  let [text, art] = ZUSTAND[code] || ["steht", "steht"];
  if (REINIGT.has(code)) { text = modus === "wischen" ? "wischt" : modus === "beides" ? "saugt und wischt" : modus === "saugen" ? "saugt" : "reinigt"; art = "aktiv"; }
  else if (NUR_WISCHEN.has(code)) { text = "wischt"; art = "aktiv"; }
  else if (SAUGT_WISCHT.has(code)) { text = "saugt und wischt"; art = "aktiv"; }
  else if (code === 3) { [text, art] = st.charge_status === 1 ? ["in der Station", "station"] : ["steht bereit", "steht"]; }
  if (code === 8) text = ganz(st.battery) >= 100 ? "in der Station" : "lädt";
  if (art === "steht" && st.charge_status === 1) { art = "station"; text = "in der Station"; }   // lädt = steht in der Station
  if (ZWISCHEN.has(code) && imAuftrag(st)) art = "aktiv";   // Zwischenschritt eines laufenden Auftrags (Text bleibt)
  if (ganz(st.error_code) > 0) art = "fehler";
  // Offener Auftrag in der Station oder im Stehen (Zwischenladen, nach Pause → Station): nicht fertig – die Seite bietet „Weiter“
  // statt eines neuen Starts (app_start begänne eine neue Gesamtreinigung), Lauf und Automatik bleiben (auftrag: true)
  const auftrag = (art === "station" || art === "steht") && imAuftrag(st);
  if (auftrag) text = code === 8 && ganz(st.battery) < 100 ? "lädt zwischendurch" : "unterbrochen";
  return { code, text, art, modus, leistung: leistungAus(st), leistungText: LEISTUNG_TEXT[st.fan_power] || null, ...(auftrag ? { auftrag: true } : {}) };
}
// Fehler: Roboter vor Station; Codes ohne Text heißen neutral „Störung (Code n)“. Meldet der Zustand selbst einen Fehler
// (9 Ladeproblem, 12 Fehler) ohne Fehlercode, gilt er trotzdem als Fehler am Roboter (rot, Band oben)
const FEHLER_ZUSTAND = { 9: "Ladeproblem", 12: "Störung am Roboter" };
export function fehlerAus(st) {
  const e = ganz(st.error_code), d = ganz(st.dock_error_status), z = ganz(st.state);
  if (e > 0) return { code: e, text: FEHLER[e] || `Störung (Code ${e})`, quelle: "roboter" };
  if (d > 0) return { code: d, text: STATIONSFEHLER[d] || `Station: Störung (Code ${d})`, quelle: "station" };
  if (Object.hasOwn(FEHLER_ZUSTAND, z)) return { code: 0, text: FEHLER_ZUSTAND[z], quelle: "roboter" };
  return null;
}
// Station und Mopps: Hinweise aus dss (Bitfeld), Wassermangel und Trocknen – art "warn" (orange) oder "info"
export function hinweiseAus(st) {
  const h = [], dazu = (text, art) => { if (!h.some(x => x.text === text)) h.push({ text, art }); };
  const dss = ganz(st.dss);
  if (dss) {
    if (((dss >> 2) & 3) === 1) dazu("Frischwasser leer", "warn");
    if (((dss >> 4) & 3) === 1) dazu("Schmutzwasser voll", "warn");
    if (((dss >> 6) & 3) === 1) dazu("Staubbeutel fehlt", "warn");
    if (((dss >> 10) & 3) === 1) dazu("Reinigungsmittel leer", "warn");
  }
  if (st.water_shortage_status === 1) dazu("Frischwasser leer", "warn");
  if (st.dry_status === 1) {
    const r = ganz(st.rdt);
    dazu("Mopps trocknen" + (r > 0 ? " · noch " + dauerText(r) : ""), "info");
  }
  return h;
}

// ---------- Verbrauchsteile (get_consumable): Sollwerte laut python-roborock, nur vorhandene Felder
export const TEILE = [
  { teil: "main_brush_work_time", name: "Hauptbürste", soll: 1080000, s: true, getan: "getauscht" },
  { teil: "side_brush_work_time", name: "Seitenbürste", soll: 720000, s: true, getan: "getauscht" },
  { teil: "filter_work_time", name: "Filter", soll: 540000, s: true, getan: "getauscht" },
  { teil: "sensor_dirty_time", name: "Sensoren reinigen", soll: 108000, s: true, getan: "gereinigt" },
  { teil: "strainer_work_times", name: "Wasserfilter der Station", soll: 150, s: false, getan: "gereinigt" },
  { teil: "cleaning_brush_work_times", name: "Reinigungsbürste der Station", soll: 300, s: false, getan: "gereinigt" },
  { teil: "dust_collection_work_times", name: "Staubbeutel der Station", soll: 90, s: false, getan: "getauscht" },
];
export const TEIL_NAMEN = new Set(TEILE.map(t => t.teil));
export function dauerText(s) {
  const m = Math.round(s / 60);
  if (m < 120) return m + " min";
  const h = Math.round(s / 3600);
  return h + " h";
}
export function wartungAus(roh) {
  const c = Array.isArray(roh) ? roh[0] : roh;
  if (!c || typeof c !== "object") return [];
  return TEILE.filter(t => Number.isFinite(c[t.teil])).map(t => {
    const ist = Math.max(0, c[t.teil]), rest = t.soll - ist, prozent = Math.max(0, Math.min(100, Math.round(100 * (1 - ist / t.soll))));
    const faellig = rest <= 0, bald = !faellig && prozent < 10;
    const text = faellig ? "fällig" : t.s ? "noch " + dauerText(rest) : "noch " + rest + "×";
    return { teil: t.teil, name: t.name, prozent, faellig, bald, text, getan: t.getan };
  });
}

// ---------- Raumliste (get_room_mapping): [[Segment, iot-Kennung, Raumtyp], …] – bei nur einem Raum auch flach
// [Segment, iot-Kennung] (wie python-roborock RoomsConverter). Ergebnis: [[Segment, "iot-Kennung"], …]
export function raumMap(m) {
  if (!Array.isArray(m)) return [];
  const liste = m.length === 2 && !Array.isArray(m[0]) ? [m] : m;
  return liste.filter(x => Array.isArray(x) && Number.isSafeInteger(x[0])).slice(0, 60).map(x => [x[0], String(x[1] ?? "")]);
}

// ---------- Letzte Reinigung (get_clean_summary → get_clean_record)
export function letzteId(sum) {
  const rec = Array.isArray(sum) ? sum[3] : sum && typeof sum === "object" ? sum.records : null;
  if (!Array.isArray(rec)) return null;
  const ids = rec.map(x => (Array.isArray(x) ? x[0] : x)).filter(Number.isSafeInteger);
  return ids.length ? Math.max(...ids) : null;
}
export function letzteAus(roh) {
  let liste = Array.isArray(roh) ? roh : roh && typeof roh === "object" ? [roh] : [];
  if (liste.length && typeof liste[0] === "number") liste = [liste];   // eine einzelne Liste ohne Hülle
  const teile = liste.map(x => (Array.isArray(x) ? { begin: x[0], end: x[1], duration: x[2], area: x[3], complete: x[5] } : x))
    .filter(x => x && Number.isFinite(x.begin));
  if (!teile.length) return null;
  const erst = teile[0], letzt = teile[teile.length - 1];
  const dauer = teile.reduce((n, x) => n + (Number.isFinite(x.duration) ? x.duration : 0), 0);
  const flaeche = teile.reduce((n, x) => n + (Number.isFinite(x.area) ? x.area : 0), 0);
  const ende = Number.isFinite(letzt.end) && letzt.end > 0 ? letzt.end : erst.begin + dauer;
  return { beginn: erst.begin * 1000, ende: ende * 1000, dauer, flaeche: Math.round(flaeche / 1e5) / 10 };
}

// ---------- Region (getUrlByEmail, Forschung a1): code 200 mit country oder countrycode → diese Region; beide leer → null (nächste
// Region probieren). Jeder andere Code ist ein Fehler – dann keine weitere Region: die E-Mail geht nicht ohne Not an weitere Server
export function regionAntwort(d) {
  const falsch = (t, code) => { throw Object.assign(new Error(t), { code }); };
  if (d?.code === 2003) falsch("E-Mail-Adresse ungültig", 400);
  if (d?.code === 9002) falsch("Roborock: zu viele Anfragen – bitte später erneut", 429);
  if (d?.code !== 200) falsch("Roborock lehnt die Anfrage ab", 502);
  const x = d.data;
  if (!x || typeof x !== "object" || (!x.country && !x.countrycode)) return null;
  if (typeof x.url !== "string") falsch("Roborock antwortet unverständlich", 502);
  return { url: x.url.replace(/\/+$/, ""), country: String(x.country || ""), countrycode: String(x.countrycode || "") };
}

// ---------- Plan „beide außer Haus“ (dieselbe Prüfung wie im Heizungsdienst worker/index.js)
export const AB_MIN = 90 * 60e3, AB_MAX = 10 * 3600e3, AB_FENSTER = 14, AB_VORAUS = 8 * 864e5, AB_ZURUECK = 3600e3;
// Die Seite schickt den Plan bei jeder Änderung, sonst spätestens alle 12 h neu. Ist er älter als 13 h, rechnet kein Gerät mehr
// für den Saugroboter (Homeoffice oder „krank“ kämen nicht an) – die Automatik startet dann nicht
export const PLAN_GILT = 13 * 3600e3;
export const planAlt = (plan, now) => !plan || !Number.isFinite(plan.t) || now - plan.t > PLAN_GILT;
export const nachweisGut = n => typeof n === "string" && /^[0-9a-f]{64}$/.test(n);
export function planPruefen(b, now) {
  const falsch = t => { throw Object.assign(new Error(t), { code: 400 }); };
  // n: Nachweis der Seite (aus der Dienst-PIN abgeleitet, 64 Hex-Zeichen) – nur wer ihn kennt, bekommt die Zeiten in /status zurück
  const k = b && typeof b === "object" && !Array.isArray(b) ? Object.keys(b).sort().join() : "";
  if ((k !== "fenster,v" && k !== "fenster,n,v") || b.v !== 1 || !Array.isArray(b.fenster)) falsch("Plan ungültig");
  if (k === "fenster,n,v" && !nachweisGut(b.n)) falsch("Nachweis ungültig");
  if (b.fenster.length > AB_FENSTER) falsch("zu viele Fenster");
  let vor = -Infinity;
  return b.fenster.map(f => {
    if (!f || typeof f !== "object" || Array.isArray(f) || Object.keys(f).sort().join() !== "bis,von" || !Number.isSafeInteger(f.von) || !Number.isSafeInteger(f.bis)) falsch("Fenster ungültig");
    if (!(f.bis - f.von >= AB_MIN && f.bis - f.von <= AB_MAX)) falsch("Fenster 90 min bis 10 h");
    // Beginn höchstens 1 h zurück – ein laufendes Fenster darf mit seinem ursprünglichen Beginn kommen; Ende höchstens 8 Tage voraus
    const laeuft = f.von <= now && f.bis > now;
    if (!(f.von >= now - AB_ZURUECK || laeuft) || f.bis > now + AB_VORAUS) falsch("Fenster außerhalb des Zeitraums");
    if (f.von < vor) falsch("Fenster überlappen oder sind nicht sortiert");
    vor = f.bis;
    return { von: f.von, bis: f.bis };
  });
}

// ---------- Zeit in Aubing (Europe/Berlin)
const ZONE = "Europe/Berlin";
export function berlin(t) {
  const s = new Date(t).toLocaleString("sv-SE", { timeZone: ZONE, hour12: false });   // "2026-12-04 10:12:33"
  return { tag: s.slice(0, 10), min: +s.slice(11, 13) * 60 + +s.slice(14, 16) };
}
// Zeitpunkt „Tag des Zeitpunkts t, hh:mm Ortszeit“ (auf die Minute) – aus Datum und Uhrzeit, mit dem Versatz zur Zielzeit
// (am Tag der Zeitumstellung gilt der Versatz nach der Umstellung, wie berlinMs auf der Seite)
const versatz = x => { const b = berlin(x); return Date.parse(b.tag + "T00:00:00Z") + b.min * 60e3 - (x - (x % 60e3)); };
export function amTag(t, hhmm) {
  const [h, m] = hhmm.split(":").map(Number), u = Date.parse(berlin(t).tag + "T00:00:00Z") + (h * 60 + m) * 60e3;
  return u - versatz(u - versatz(u));
}

// ---------- Automatik
export const AUTO_STANDARD = { an: false, ab: "09:00", raeume: [], nurNachTag: true };
export const AUTO_REST = 60 * 60e3;          // nach dem Start bleibt mindestens 1 h im Fenster
export const AUTO_SPAETESTENS = "20:00";     // nie später starten (Nachbarn, Nachtdienst-Fenster)
// „nur, wenn die letzte Reinigung etwa einen Tag her ist“: 20 h – so darf die Reinigung von gestern bis zu 4 h gedauert haben
// und die Automatik startet heute trotzdem zur selben Zeit (mit starren 24 h wanderte der Start täglich um die Dauer nach hinten)
export const AUTO_AKKU = 30, AUTO_TAG = 20 * 3600e3, BESUCH_GILT = 72 * 3600e3;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export function autoPruefen(b) {
  const falsch = t => { throw Object.assign(new Error(t), { code: 400 }); };
  if (!b || typeof b !== "object" || Array.isArray(b)) falsch("Einstellung ungültig");
  const o = {};
  if (typeof b.an !== "boolean") falsch("an: ja oder nein");
  o.an = b.an;
  if (b.ab !== undefined) { if (typeof b.ab !== "string" || !HHMM.test(b.ab)) falsch("frühestens: hh:mm"); o.ab = b.ab; }
  if (b.raeume !== undefined) {
    if (!Array.isArray(b.raeume) || b.raeume.length > 40 || !b.raeume.every(x => Number.isSafeInteger(x) && x >= 0 && x < 1e6)) falsch("Räume ungültig");
    o.raeume = [...new Set(b.raeume)];
  }
  if (b.nurNachTag !== undefined) { if (typeof b.nurNachTag !== "boolean") falsch("nurNachTag: ja oder nein"); o.nurNachTag = b.nurNachTag; }
  return o;
}
export function besuchAktiv(besuch, now) {
  return Object.values(besuch || {}).some(x => x && x.an && now - x.t < BESUCH_GILT);
}
// Nächster Start der Automatik laut Plan (ohne Gerät): { von, bis, fenster } oder null.
// Je Fenster: frühestens „ab“ und nie nach AUTO_SPAETESTENS (Ortszeit, am Tag des Beginns bzw. des Endes), danach noch
// mindestens AUTO_REST im Fenster, höchstens einmal am Tag (tagGelaufen), nicht in ausgelassenen Fenstern („Wir sind da“),
// nicht vor nichtVor (Ende der letzten bekannten Reinigung + AUTO_TAG, wenn „nur nach einem Tag“ gilt – so zeigen Zeile und
// Zeitleiste die tatsächliche Startzeit).
export function nichtVorAus(auto, letzte) {
  return auto?.nurNachTag !== false && letzte && !letzte.leer && Number.isFinite(letzte.ende) ? letzte.ende + AUTO_TAG : 0;
}
export function autoNaechster({ auto, plan, aus = [], tagGelaufen = null, nichtVor = 0 }, now) {
  if (!auto || !auto.an) return null;
  for (const w of plan?.fenster || []) {
    if (!(w.bis > now) || aus.includes(w.von)) continue;
    for (const t of [w.von, w.bis - 1]) {   // Tag des Beginns, bei Fenstern über Mitternacht auch der Tag des Endes
      const start = Math.max(w.von, amTag(t, auto.ab || AUTO_STANDARD.ab), Math.ceil((nichtVor || 0) / 60e3) * 60e3), sp = amTag(t, AUTO_SPAETESTENS);
      if (berlin(start).tag === tagGelaufen) continue;
      if (start > now) {
        if (start <= sp && start + AUTO_REST <= w.bis) return { von: start, bis: w.bis, fenster: w, faellig: false };
        continue;
      }
      // Startzeit erreicht: jetzt starten, solange es nicht zu spät ist und noch genug Zeit im Fenster bleibt
      if (now <= sp && now + AUTO_REST <= w.bis && berlin(now).tag === berlin(start).tag) return { von: start, bis: w.bis, fenster: w, faellig: true };
    }
  }
  return null;
}
// Prüfung am Gerät kurz vor dem Start: null = starten, sonst der Grund (neutral)
export function autoGeraet(st, letzteEnde, auto, now) {
  const z = zustandAus(st), f = fehlerAus(st);
  if (z.art === "aus") return "nicht erreichbar";
  if (f) return f.quelle === "station" ? "Fehler an der Station" : "Fehler am Roboter";
  if (ganz(st.battery) < AUTO_AKKU) return "Akku unter 30 %";
  if (imAuftrag(st)) return "Reinigung läuft";   // auch beim Mopps-Waschen oder Zwischenladen eines laufenden Auftrags
  if (z.art !== "station") return "nicht in der Station";
  if (auto.nurNachTag !== false && Number.isFinite(letzteEnde) && now - letzteEnde < AUTO_TAG) return "letzte Reinigung keinen Tag her";
  return null;
}

// E-Mail nur maskiert anzeigen (t…@e….com); die Adresse selbst wird nicht gespeichert
export function maske(email) {
  const [l, d = ""] = String(email).split("@"), p = d.lastIndexOf(".");
  return (l[0] || "") + "…@" + (d[0] || "") + "…" + (p > 0 ? d.slice(p) : "");
}
