// Seite „Wetter“ und das Wetter auf der Übersicht: jetzt, Wind, Sonne, Luft & Pollen, 12 Stunden, 7 Tage, Regen- und Glättehinweis,
// amtliche Warnungen (orange/rot), alter Stand, Ausfall und Erholung, Takt – alle Daten erfunden.
import { wetter, datei, berlinTag, tagPlus } from "../welt.mjs";

const SEK = 1e3, MIN = 60e3, STD = 3600e3;
const iso = t => new Date(t).toISOString();
const WX = /^https:\/\/api\.open-meteo\.com\//, LUFT = /^https:\/\/air-quality-api\.open-meteo\.com\//, DWD = /^https:\/\/api\.brightsky\.dev\/alerts/;
const tab = r => `#nav a[data-p="${r}"]`;
const auf = async (s, r) => { await s.tippe(tab(r)); await s.warte(r => document.documentElement.dataset.seite === r, { was: "Seite „" + r + "“ offen" }, r); };
// Text eines Elements in einer Zeile (null: fehlt oder unsichtbar)
const txt = (s, wahl) => s.js(w => { const e = document.querySelector(w); return e && e.getBoundingClientRect().height > 0 ? e.innerText.replace(/\s+/g, " ").trim() : null; }, wahl);
const liste = (s, wahl) => s.js(w => [...document.querySelectorAll(w)].map(e => e.innerText.replace(/\s+/g, " ").trim()), wahl);
const himmel = async s => { await s.warte(() => document.documentElement.dataset.himmel === himmelZiel, { was: "Himmel gewechselt" }); return s.js(() => document.documentElement.dataset.himmel); };   // wechselt, sobald seine Bilder da sind
// Antwort von Open-Meteo aus der Grundwelt, mit Änderungen (aendern(d) bekommt current, hourly, daily)
const wx = (uhr, aendern = () => {}, o = {}) => { const d = wetter(uhr, o); aendern(d); return d; };
// amtliche Warnung des DWD, wie Bright Sky sie liefert (Felder aus js/app/warnung.js: warnungBerechnen)
const warnung = (uhr, o = {}) => ({ id: 1, alert_id: "erfunden-1", effective: iso(uhr - STD), onset: iso(uhr - STD), expires: iso(uhr + 6 * STD), category: "met", urgency: "immediate", severity: "moderate", certainty: "likely",
  event_de: "STURMBÖEN", headline_de: "Amtliche WARNUNG vor STURMBÖEN", description_de: "Es treten Sturmböen mit Geschwindigkeiten um 70 km/h auf.", instruction_de: "Achten Sie auf herabfallende Gegenstände.", ...o });
// was Übersicht und „Wetter“ an Warnungen zeigen (Warnungen kommen 5 s nach dem Start)
const hinweise = async s => ({ band: await txt(s, "#warnung"), uhr: await txt(s, "#wx-hinweis"), wetter: await txt(s, "#wx-warn") });
const mitWarnungen = async (p, warnungen, o = {}) => { const s = await p.seite({ welt: { warnungen }, ...o }); await s.zeit(6 * SEK); return s; };

// ---------- normale Anzeige
async function anzeige(p) {
  const u = p.UHR, heute = berlinTag(u);
  const s = await p.seite({ quellen: [datei("pollen", { stand: iso(u), region: "Musterregion", tage: { [heute]: { Hasel: 1, Erle: 2.5, Birke: 0, Esche: 0.5, Gräser: 3 }, [tagPlus(heute, 1)]: { Hasel: 3 } } })] });
  p.eq("Übersicht: Wetter jetzt neben der Uhr", [await txt(s, "#wx-jetzt"), await s.js(() => document.querySelector("#wx-jetzt").getAttribute("aria-label"))], ["4°", "Wetter jetzt: Teils bewölkt, 4 Grad – antippen für Stunden und 7 Tage"]);
  await s.warte(() => document.querySelector("#zeitleiste")?.textContent.includes("Regen"), { was: "Regen in „Heute“" });   // „Heute“ wird nach dem Wetter neu gezeichnet
  p.eq("Übersicht: Beginn des Regens steht in „Heute“ (statt als eigener Hinweis)", [(await liste(s, "#zeitleiste .e")).filter(x => x.includes("Regen")), await s.sichtbar("#pill-rain")], [["15:00 ☂ Regen beginnt 60 %"], false]);
  p.eq("Abruf: Open-Meteo mit gerundeter Lage, Zeitzone München, 8 Tagen", (u => [u.pathname, u.searchParams.get("latitude"), u.searchParams.get("longitude"), u.searchParams.get("timezone"), u.searchParams.get("forecast_days")])(new URL(s.an(WX)[0].url)), ["/v1/forecast", "48.15", "11.41", "Europe/Berlin", "8"]);
  await s.tippe("#wx-jetzt");
  await s.warte(() => document.documentElement.dataset.seite === "wetter", { was: "Wetter offen" });
  p.eq("Übersicht: Tipp auf das Wetter öffnet „Wetter“", await s.js(() => location.hash), "#wetter");
  p.eq("Wetter jetzt: Temperatur, Lage, Satz, gefühlt, Höchst/Tiefst", [await txt(s, ".wk-jetzt .wk-gross"), await txt(s, ".wk-jetzt small")], ["4° Teils bewölkt", "Trocken bis 15 Uhr, danach Regen 60 % · gefühlt 1° · heute 1° / -2°"]);
  p.eq("Wind: Stärke, Richtung (Herkunft), Böen jetzt und heute", await txt(s, ".wk4 .wk:nth-child(2)"), "Wind 7 km/h aus O Böen 16 · heute bis 25 km/h");
  p.eq("Wind: der Pfeil zeigt, wohin der Wind weht (Ost → nach Westen)", await s.js(() => document.querySelector(".wk4 .wk:nth-child(2) .wpf").style.transform), "rotate(270deg)");
  p.eq("Sonne: Auf- und Untergang, Rest des Tages, Tageslänge", await txt(s, "#sun"), "Sonne Aufgang07:50 Untergang16:20 noch 5 h 50 min hell · Tag 8 h 30 min");
  p.eq("Luft & Pollen: Index mit Stufe, Werte, die drei stärksten Pollen von heute", [await txt(s, "#luft"), await s.js(() => document.querySelector("#luft").className), await s.js(() => document.querySelector("#luft small.wa")?.textContent)],
    ["Luft & Pollen LQI 15 sehr gut Feinstaub 12 · Ozon 40 · NO₂ 20 Pollen: Gräser hoch, Erle mittel bis hoch, Hasel gering", "wk", "Pollen: Gräser hoch, Erle mittel bis hoch, Hasel gering"]);
  p.eq("Stündlich: zwölf Spalten ab jetzt", await liste(s, ".wk-std .z"), ["Jetzt", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00"]);
  p.eq("Stündlich: Temperatur (jetzt der aktuelle Wert) und Regen der Stunde, die dort beginnt", [await liste(s, ".wk-std .t"), await liste(s, ".wk-std .r")],
    [["4°", "7°", "8°", "8°", "9°", "9°", "9°", "8°", "8°", "7°", "5°", "4°"], ["5 %", "5 %", "5 %", "5 %", "5 %", "60 %", "60 %", "60 %", "60 %", "60 %", "5 %", "5 %"]]);
  // Böen: Open-Meteo nennt je Stunde das Maximum der Stunde davor – die Spalte „11:00“ zeigt also den Wert von 12:00
  p.eq("Stündlich: Wind und Böen (Böen der Stunde, die dort beginnt)", [(await liste(s, ".wk-std .w")).slice(0, 4), (await liste(s, ".wk-std .g")).slice(0, 4)], [["9", "10", "11", "12"], ["16", "17", "18", "19"]]);
  p.eq("7 Tage: Tag, Höchst/Tiefst, Regenwahrscheinlichkeit ab 20 %, Menge, Wind", await liste(s, "#wx-week .tg"),
    ["Heute 1° / -2° 60 % 1,2 mm Wind bis 18", "Morgen 2° / -4° 44 % 0,4 mm Wind bis 19", "Fr 1° / 1° 100 % 6 mm Wind bis 20", "Sa 5° / 2° 100 % 8 mm Wind bis 21", "So 5° / -1° 100 % 4 mm Wind bis 22", "Mo 0° / -2° 77 % 0,6 mm Wind bis 23", "Di 1° / -3° trocken Wind bis 24"]);
  p.eq("Wetter: ohne Warnung und Glätte kein Hinweis", await hinweise(s), { band: null, uhr: null, wetter: null });
  p.eq("Himmel: bei „teils bewölkt“ am Vormittag blau (Tag)", await himmel(s), "tag");
  // Takt: alle 15 min neu, die Anzeige folgt
  s.quellen.unshift([WX, () => wx(u, d => { d.current.temperature_2m = 9.4; d.current.weather_code = 3; d.current.wind_gusts_10m = 62; d.current.wind_direction_10m = 225; d.daily.wind_gusts_10m_max[1] = 48; })],
    [LUFT, { current: { european_aqi: 65, pm10: 40, pm2_5: 33, nitrogen_dioxide: 51, ozone: 12 } }]);
  await s.taste("Shift"); await s.zeit(110 * SEK); await s.taste("Shift");   // Bedienung: die Seite bleibt offen
  p.eq("Takt: nach 2 min noch kein neuer Abruf", [s.an(WX).length, await txt(s, ".wk-jetzt .wk-gross")], [1, "4° Teils bewölkt"]);
  for (let i = 0; i < 14; i++) { await s.zeit(MIN); await s.taste("Shift"); }
  p.eq("Takt: nach 15 min ein neuer Abruf, die Anzeige folgt", [s.an(WX).length, await txt(s, ".wk-jetzt .wk-gross")], [2, "9° Bedeckt"]);
  p.eq("Wind: Böen ab 50 km/h orange, Richtung Südwest", [await txt(s, ".wk4 .wk:nth-child(2)"), await s.js(() => document.querySelector(".wk4 .wk:nth-child(2)").className)], ["Wind 7 km/h aus SW Böen 62 · heute bis 25 km/h", "wk wa"]);
  p.eq("7 Tage: Böen ab 45 km/h statt „Wind bis“, hervorgehoben", [(await liste(s, "#wx-week .tg"))[1], await s.js(() => document.querySelector("#wx-week .tg:nth-child(2) small.sturm")?.textContent)], ["Morgen 2° / -4° 44 % 0,4 mm Böen 48", "Böen 48"]);
  p.eq("Himmel: bei „bedeckt“ grau", await himmel(s), "grau");
  for (let i = 0; i < 15; i++) { await s.zeit(MIN); await s.taste("Shift"); }
  p.eq("Luft: alle 30 min neu – „schlecht“ färbt die Kachel rot", [s.an(LUFT).length, await txt(s, "#luft .wk-wert"), await s.js(() => document.querySelector("#luft").className)], [2, "LQI 65 schlecht", "wk rot"]);
  await s.zu();
}

// ---------- Luft, Pollen, Sonne in anderen Lagen
async function kacheln(p) {
  const u = p.UHR, heute = berlinTag(u);
  let s = await p.seite({ hash: "wetter", quellen: [[LUFT, { current: { european_aqi: 45, pm10: 20, pm2_5: null, nitrogen_dioxide: 30, ozone: 70 } }], datei("pollen", { tage: { [heute]: { Hasel: 0, Erle: 0 } } })] });
  p.eq("Luft „mäßig“: orange, fehlender Wert als Strich; Pollen ohne Belastung", [await txt(s, "#luft"), await s.js(() => document.querySelector("#luft").className)], ["Luft & Pollen LQI 45 mäßig Feinstaub – · Ozon 70 · NO₂ 30 Pollen: keine Belastung", "wk wa"]);
  await s.zu();
  s = await p.seite({ hash: "wetter", quellen: [[LUFT, "aus"], datei("pollen", { tage: { [tagPlus(heute, -1)]: { Hasel: 3 } } })] });
  p.eq("Luft nicht abrufbar: steht da; Pollen nur von gestern: keine Zeile; das Wetter bleibt", [await txt(s, "#luft"), await txt(s, ".wk-jetzt .wk-gross")], ["Luft & Pollen Luft gerade nicht abrufbar", "4° Teils bewölkt"]);
  await s.zu();
  // Sommer (Sommerzeit): 14 Uhr in München, lange Tage
  const sommer = Date.UTC(2027, 6, 15, 12, 0), sonne = d => { d.daily.sunrise = d.daily.time.map(t => t + "T05:30"); d.daily.sunset = d.daily.time.map(t => t + "T21:05"); d.current.temperature_2m = 27.6; d.current.weather_code = 0; d.current.is_day = 1; };
  s = await p.seite({ uhr: sommer, hash: "wetter", zone: "UTC", quellen: [[WX, () => wx(sommer, sonne)]] });
  p.eq("Sommer: 14 Uhr Ortszeit, Stunden ab 15:00, Sonne bis 21:05", [await txt(s, ".wk-jetzt .wk-gross"), (await liste(s, ".wk-std .z")).slice(0, 3), await txt(s, "#sun")],
    ["28° Klar", ["Jetzt", "15:00", "16:00"], "Sonne Aufgang05:30 Untergang21:05 noch 7 h 05 min hell · Tag 15 h 35 min"]);
  p.eq("Sommer: Symbol „Sonne“ am Tag", await s.js(() => document.querySelector(".wk-jetzt use").getAttribute("href")), "#i-sun");
  await s.zu();
  const abend = Date.UTC(2027, 6, 15, 20, 30);
  s = await p.seite({ uhr: abend, hash: "wetter", quellen: [[WX, () => wx(abend, d => { sonne(d); d.current.is_day = 0; })]] });
  p.eq("Nach Sonnenuntergang: nächster Aufgang, Symbol „Mond“", [await txt(s, "#sun"), await s.js(() => document.querySelector(".wk-jetzt use").getAttribute("href"))], ["Sonne Aufgang05:30 Untergang21:05 morgen hell ab 05:30 · Tag 15 h 35 min", "#i-moon"]);
  await s.zu();
  const frueh = Date.UTC(2027, 0, 13, 5, 0);
  s = await p.seite({ uhr: frueh, hash: "wetter" });
  p.eq("Vor Sonnenaufgang im Winter: „hell in …“", await txt(s, "#sun"), "Sonne Aufgang07:50 Untergang16:20 hell in 1 h 50 min · Tag 8 h 30 min");
  await s.zu();
  // die Quelle lehnt die erweiterte Abfrage ab (400): Wetter läuft mit der einfachen weiter
  s = await p.seite({ hash: "wetter", quellen: [[u => WX.test(u.href) && u.searchParams.get("forecast_days") === "8", { status: 400, json: { error: true, reason: "erfunden" } }],
    [WX, () => wx(u, d => { for (const k of ["precipitation_sum", "wind_speed_10m_max", "wind_gusts_10m_max"]) delete d.daily[k]; })]] });
  p.eq("Einfache Abfrage als Rückfall: zweiter Abruf mit 4 Tagen, Wetter steht da, 7 Tage ohne Menge und Wind", [s.an(WX).map(a => new URL(a.url).searchParams.get("forecast_days")), await txt(s, ".wk-jetzt .wk-gross"), (await liste(s, "#wx-week .tg"))[0]], [["8", "4"], "4° Teils bewölkt", "Heute 1° / -2° 60 %"]);
  await s.zu();
  // es schneit gerade
  s = await p.seite({ quellen: [[WX, () => wx(u, d => { d.current.weather_code = 73; d.current.precipitation = 0.6; d.current.temperature_2m = 3; for (let i = 0; i < 14; i++) { d.hourly.precipitation_probability[i] = 80; d.hourly.weather_code[i] = 73; } })]] });
  p.eq("Schnee jetzt: Symbol Schnee, kein „beginnt“-Hinweis (es schneit schon)", [await s.js(() => document.querySelector("#wx-jetzt use").getAttribute("href")), (await liste(s, "#zeitleiste .e")).filter(x => /Regen|Schnee/.test(x)), await s.sichtbar("#pill-rain")], ["#i-snow", [], false]);
  await auf(s, "wetter");
  p.eq("Schnee jetzt: Satz nennt das Ende", await txt(s, ".wk-jetzt small"), "Schnee bis 13 Uhr, danach trocken · gefühlt 1° · heute 1° / -2°");
  await s.zu();
  // Handy: nichts ragt seitlich hinaus (die Stunden blättern im eigenen Kasten)
  s = await p.seite({ hash: "wetter", breite: 390, hoehe: 844, welt: { warnungen: [warnung(u, { description_de: "Sehr langer Text ohneLeerzeichen".repeat(30) })] } });
  await s.zeit(6 * SEK); await s.taste("Shift");
  p.eq("Handy: „Wetter“ mit langer Warnung ohne seitliches Blättern", await s.js(() => [innerWidth, document.documentElement.scrollWidth <= innerWidth, document.querySelector("#wx-warn").getBoundingClientRect().right <= innerWidth]), [390, true, true]);
  await s.zu();
}

// ---------- Glätte und amtliche Warnungen
async function warnungen(p) {
  const u = p.UHR;
  let s = await mitWarnungen(p, [], { welt: { frost: true } });
  p.eq("Glätte (um 0 °C Niederschlag erwartet): Hinweis unter der Uhr, kein Band", await hinweise(s), { band: null, uhr: "Glätte möglich ab 15:00 um 1° und Niederschlag", wetter: null });
  p.eq("Glätte: in „Heute“ steht „Schnee beginnt“", (await liste(s, "#zeitleiste .e")).filter(x => /Schnee|Regen/.test(x)), ["15:00 ☂ Schnee beginnt 60 %"]);
  await s.tippe("#wx-hinweis");
  await s.warte(() => document.documentElement.dataset.seite === "wetter", { was: "Wetter offen" });
  p.eq("Glätte: Tipp auf den Hinweis öffnet „Wetter“, dort steht er oben (nicht rot)", [await hinweise(s), await s.js(() => document.querySelector("#wx-warn").classList.contains("rot"))],
    [{ band: null, uhr: null, wetter: "Glätte möglich ab 15:00 um 1° und Niederschlag – Wege, Brücken und Bahnsteige vorsichtig DWD · Open-Meteo" }, false]);
  await s.zu();

  s = await mitWarnungen(p, [warnung(u, { expires: iso(u + 150 * MIN) })]);
  p.eq("Warnung Stufe orange („markant“): Hinweis unter der Uhr mit Ende, kein Band", await hinweise(s), { band: null, uhr: "Amtliche WARNUNG vor STURMBÖEN bis 13:00", wetter: null });
  p.eq("Abruf: Bright Sky mit gerundeter Lage", new URL(s.an(DWD)[0].url).search, "?lat=48.15&lon=11.41");
  await auf(s, "wetter");
  p.eq("Warnung orange: auf „Wetter“ oben mit ganzem Text", [await hinweise(s), await s.js(() => document.querySelector("#wx-warn").classList.contains("rot"))],
    [{ band: null, uhr: null, wetter: "Amtliche WARNUNG vor STURMBÖEN bis 13:00 · Es treten Sturmböen mit Geschwindigkeiten um 70 km/h auf. DWD · Open-Meteo" }, false]);
  await auf(s, "s4");
  p.eq("Warnung: auf anderen Seiten steht nichts davon", await hinweise(s), { band: null, uhr: null, wetter: null });
  await s.zu();

  const XSS = '<img src=x onerror="window.__xss=1">';
  s = await mitWarnungen(p, [warnung(u), warnung(u, { id: 2, severity: "severe", headline_de: "Amtliche UNWETTERWARNUNG vor ORKANBÖEN " + XSS, description_de: "Orkanböen " + XSS, onset: iso(u + 2 * STD), expires: iso(u + 26 * STD) })]);
  p.eq("Unwetter (rot) und markant zugleich: rotes Band auf der Übersicht, die schwerere zuerst, mit Beginn und Ende", [await hinweise(s), await s.js(() => document.querySelector("#warnung").className)],
    [{ band: `Amtliche UNWETTERWARNUNG vor ORKANBÖEN ${XSS} ab 12:30 bis Do 12:30 · Orkanböen ${XSS} Amtliche WARNUNG vor STURMBÖEN bis 16:30 · Es treten Sturmböen mit Geschwindigkeiten um 70 km/h auf.`, uhr: null, wetter: null }, "warnung rot"]);
  p.eq("Warnung: Text der Quelle wird nicht als HTML ausgeführt", await s.js(() => !window.__xss && !document.querySelector('img[src="x"]')), true);
  await s.tippe("#warnung a");
  await s.warte(() => document.documentElement.dataset.seite === "wetter", { was: "Wetter offen" });
  p.eq("Unwetter: Tipp auf das Band öffnet „Wetter“, dort rot", [(await hinweise(s)).band, (await hinweise(s)).wetter.startsWith("Amtliche UNWETTERWARNUNG vor ORKANBÖEN"), await s.js(() => document.querySelector("#wx-warn").classList.contains("rot"))], [null, true, true]);
  await s.zu();

  s = await mitWarnungen(p, [warnung(u, { severity: "extreme", headline_de: null, event_de: "EXTREMEM UNWETTER", description_de: null, expires: null })]);
  p.eq("Extremes Unwetter ohne Überschrift und Ende: rotes Band mit Ersatztext", [(await hinweise(s)).band, await s.js(() => document.querySelector("#warnung").className)], ["Amtliche Warnung vor EXTREMEM UNWETTER", "warnung rot"]);
  await s.zu();
  s = await mitWarnungen(p, [warnung(u, { severity: "minor" }), warnung(u, { id: 2, expires: iso(u - MIN) }), warnung(u, { id: 3, severity: "severe", onset: iso(u + 13 * STD), expires: iso(u + 20 * STD) }), warnung(u, { id: 4, severity: "constructor" }), null, 7]);
  p.eq("Keine Anzeige: unterste Stufe, abgelaufen, Beginn erst in über 12 h, unbekannte Stufe, Unsinn", await hinweise(s), { band: null, uhr: null, wetter: null });
  // Takt: alle 10 min; eine neue Warnung erscheint, eine abgelaufene verschwindet von selbst
  s.quellen.unshift([DWD, { alerts: [warnung(u, { severity: "severe", expires: iso(u + 25 * MIN) })] }]);
  await s.zeit(9 * MIN);
  p.eq("Takt der Warnungen: vor Ablauf von 10 min kein neuer Abruf", [s.an(DWD).length, (await hinweise(s)).band], [1, null]);
  await s.zeit(2 * MIN);
  p.eq("Takt der Warnungen: nach 10 min steht die neue Warnung als Band da", [s.an(DWD).length, (await hinweise(s)).band], [2, "Amtliche WARNUNG vor STURMBÖEN bis 10:55 · Es treten Sturmböen mit Geschwindigkeiten um 70 km/h auf."]);
  s.quellen.unshift([DWD, "aus"]);
  await s.zeit(10 * MIN);
  p.eq("Warnungen nicht abrufbar: die letzte bleibt stehen, solange sie gilt", (await hinweise(s)).band?.startsWith("Amtliche WARNUNG"), true);
  await s.zeit(10 * MIN);
  p.eq("Warnungen nicht abrufbar: nach ihrem Ende verschwindet sie", (await hinweise(s)).band, null);
  await s.zu();
  // gar nicht abrufbar: „keine Warnung“ sähe aus wie „unbekannt“ – „Wetter“ sagt es ruhig, die Übersicht bleibt frei
  s = await p.seite({ quellen: [[DWD, "aus"]] });
  await s.zeit(6 * SEK);
  p.eq("Warnungen beim Start nicht abrufbar: Übersicht ohne Hinweis", await hinweise(s), { band: null, uhr: null, wetter: null });
  await auf(s, "wetter");
  p.eq("… auf „Wetter“ ein ruhiger Hinweis (nicht orange, nicht rot)", [(await hinweise(s)).wetter, await s.js(() => document.querySelector("#wx-warn").className)], ["Amtliche Warnungen gerade nicht abrufbar", "wx-warn fehl"]);
  s.quellen.unshift([DWD, { alerts: [] }]);
  await s.zeit(MIN + SEK);
  p.eq("… nach einer Minute erneut gefragt (nicht erst nach zehn), der Hinweis ist weg", [s.an(DWD).length, (await hinweise(s)).wetter], [2, null]);
  await s.zu();
}

// ---------- Quittieren: Haken am Band, am Hinweis und auf „Wetter“; rote Zahl am Symbol „Wetter“
async function quittieren(p) {
  const u = p.UHR, ORKAN = "Amtliche UNWETTERWARNUNG vor ORKANARTIGEN BÖEN", STURM = "Amtliche WARNUNG vor SCHWEREN STURMBÖEN";
  const orkan = (o = {}) => warnung(u, { severity: "severe", event_de: "ORKANARTIGE BÖEN", headline_de: ORKAN, onset: iso(u + 8 * STD), expires: iso(u + 14 * STD),
    description_de: "Es treten orkanartige Böen zwischen 90 km/h (25 m/s, 48 kn, Bft 10) und 110 km/h (31 m/s, 60 kn, Bft 11) auf.", ...o });
  const sturm = (o = {}) => warnung(u, { id: 2, event_de: "SCHWERE STURMBÖEN", headline_de: STURM, onset: iso(u + 6 * STD), expires: iso(u + 18 * STD), description_de: "Es treten schwere Sturmböen auf. " + "Langer Text. ".repeat(20) + "Ende des Textes.", ...o });
  // rote Zahl, ihr Name, und welche Warnungen die Übersicht noch zeigt
  const leiste = s => s.js(() => { const e = document.querySelector("#nav-wetter"); return [e.dataset.n ?? null, e.getAttribute("aria-label")]; });
  const zeigt = async s => { const h = await hinweise(s); return [h.band ?? h.uhr, (await leiste(s))[0]]; };
  const neu = async (s, ...alerts) => { s.quellen.unshift([DWD, { alerts }]); await s.zeit(10 * MIN + SEK); };
  const HAKEN = "#warnung .warn-ok";

  let s = await mitWarnungen(p, [orkan(), sturm()]);
  const band = `${ORKAN} ab 18:30 bis Do 00:30 · Es treten orkanartige Böen zwischen 90 km/h und 110 km/h auf. ${STURM} ab 16:30 bis Do 04:30 · Es treten schwere Sturmböen auf.`;
  p.eq("zwei Warnungen: Band mit beiden (Geschwindigkeit nur in km/h), ohne Zahl in der Leiste", [(await hinweise(s)).band.startsWith(band), (await hinweise(s)).band.endsWith(" …"), await leiste(s)], [true, true, [null, "Wetter"]]);
  p.eq("Haken am Band: Tippfläche mindestens 44 px, mit Namen", await s.js(w => { const e = document.querySelector(w), r = e.getBoundingClientRect(); return [r.width >= 44, r.height >= 44, e.getAttribute("aria-label")]; }, HAKEN),
    [true, true, "2 Warnungen quittieren – danach nur noch auf „Wetter“"]);
  await s.tippe(HAKEN);
  p.eq("quittiert: Band weg, rote 2 an „Wetter“, Hinweis mit „Rückgängig“, weiter auf der Übersicht", [await hinweise(s), await leiste(s), await txt(s, "#toast"), await s.js(() => seite)],
    [{ band: null, uhr: null, wetter: null }, ["2", "Wetter – 2 quittierte Warnungen gelten noch"], "2 Warnungen quittiert – nachlesen: rote 2 bei „Wetter“ Rückgängig", "start"]);
  p.eq("rote Zahl: weiße Schrift auf kräftigem Rot, mindestens 20 px hoch", await s.js(() => { const c = getComputedStyle(document.querySelector("#nav-wetter"), "::after"); return [c.content, c.color, c.backgroundColor, parseFloat(c.height) >= 20]; }),
    ['"2"', "rgb(255, 255, 255)", "rgb(214, 40, 57)", true]);
  await s.tippe("#toast-undo");
  p.eq("Rückgängig: beide wieder da, keine Zahl", [(await hinweise(s)).band.startsWith(band), (await leiste(s))[0], await s.js(() => store.get("warnOk"))], [true, null, []]);
  await s.tippe(HAKEN); await s.tippe("#nav-wetter"); await s.warte(() => document.documentElement.dataset.seite === "wetter", { was: "Wetter offen" });
  p.eq("Tipp auf die rote Zahl: „Wetter“ zeigt beide mit ganzem Text, ohne Haken", [(w => [w.includes(ORKAN), w.includes(STURM), w.includes("Ende des Textes.")])((await hinweise(s)).wetter), await s.sichtbar("#wx-warn .warn-ok"), await s.js(() => document.querySelector("#wx-warn").classList.contains("rot"))],
    [[true, true, true], false, true]);
  await s.neuLaden(); await s.zeit(6 * SEK); await auf(s, "start");
  p.eq("nach dem Neuladen weiter quittiert", await zeigt(s), [null, "2"]);
  // der Wetterdienst erneuert, ändert oder ergänzt
  await neu(s, orkan({ id: 7, alert_id: "erfunden-7", onset: iso(u + 7 * STD), expires: iso(u + 16 * STD) }), sturm({ id: 8 }));
  p.eq("erneuert, etwas früher und länger: bleibt quittiert", await zeigt(s), [null, "2"]);
  await neu(s, sturm({ id: 9 }), warnung(u, { id: 10, onset: iso(u + 9 * STD), expires: iso(u + 16 * STD) }));
  p.eq("abgeschwächt (Orkanböen → Sturmböen): bleibt quittiert", await zeigt(s), [null, "2"]);
  await neu(s, orkan(), sturm(), warnung(u, { id: 11, severity: "severe", event_de: "SCHWERES GEWITTER", headline_de: "Amtliche UNWETTERWARNUNG vor SCHWEREM GEWITTER", description_de: "Blitz und Hagel.", expires: iso(u + 3 * STD) }));
  p.eq("etwas Neues (Gewitter): nur das steht als Band da, die Zahl bleibt", await zeigt(s), ["Amtliche UNWETTERWARNUNG vor SCHWEREM GEWITTER bis 13:30 · Blitz und Hagel.", "2"]);
  await auf(s, "wetter");
  p.eq("„Wetter“ mit einer neuen: alle drei, mit Haken für die neue", [await liste(s, "#wx-warn b"), await s.js(() => document.querySelector("#wx-warn .warn-ok").getAttribute("aria-label"))],
    [["Amtliche UNWETTERWARNUNG vor SCHWEREM GEWITTER", ORKAN, STURM], "Warnung quittieren – danach nur noch auf „Wetter“"]);
  await s.tippe("#wx-warn .warn-ok");
  p.eq("Haken auf „Wetter“: Zahl 3, der Text bleibt, der Haken ist weg", [(await leiste(s))[0], await s.js(() => document.querySelectorAll("#wx-warn b").length), await s.sichtbar("#wx-warn .warn-ok")], ["3", 3, false]);
  await auf(s, "start");
  await neu(s, orkan({ severity: "extreme", event_de: "EXTREME ORKANBÖEN", headline_de: "Amtliche UNWETTERWARNUNG vor EXTREMEN ORKANBÖEN" }), sturm());
  p.eq("schwerer als quittiert: wieder als Band, die andere bleibt quittiert", [(await zeigt(s))[0].startsWith("Amtliche UNWETTERWARNUNG vor EXTREMEN ORKANBÖEN"), (await zeigt(s))[1]], [true, "1"]);
  await neu(s, orkan({ expires: iso(u + 24 * STD) }));
  p.eq("deutlich länger als quittiert: wieder als Band, keine Zahl", [(await zeigt(s))[0].startsWith(ORKAN), (await zeigt(s))[1]], [true, null]);
  await neu(s);
  p.eq("aufgehoben: nichts mehr, keine Zahl", [await zeigt(s), await leiste(s)], [[null, null], [null, "Wetter"]]);
  await s.zu();

  // Hinweis unter der Uhr: orange Warnung und Glätte zusammen quittieren; nach dem Ende der Warnung verschwindet auch die Zahl
  s = await mitWarnungen(p, [warnung(u, { expires: iso(u + 45 * MIN) })], { welt: { frost: true, warnungen: [warnung(u, { expires: iso(u + 45 * MIN) })] } });
  p.eq("orange und Glätte: ein Hinweis mit „+1“", await zeigt(s), ["Amtliche WARNUNG vor STURMBÖEN bis 11:15 · +1", null]);
  await s.tippe("#wx-hinweis .warn-ok");
  p.eq("Hinweis quittiert: weg, rote 2", [await zeigt(s), await s.js(() => seite)], [[null, "2"], "start"]);
  await s.zeit(50 * MIN);
  p.eq("Warnung abgelaufen: nur noch die Glätte zählt", [await zeigt(s), (await leiste(s))[1]], [[null, "1"], "Wetter – eine quittierte Warnung gilt noch"]);
  await s.zu();

  // wofür eine Quittung gilt (ohne Zeitablauf gerechnet): [Name, Stufe, Beginn, Ende in Stunden ab jetzt] quittiert → dieselben Angaben später
  s = await mitWarnungen(p, [orkan(), sturm(), warnung(u, { id: 3, event_de: "FROST", headline_de: "Amtliche WARNUNG vor FROST" })], { speicher: { warnOk: [null, 7, "x", { g: "wind" }, { g: "wind", k: "ORKANARTIGE BÖEN", s: 3, ab: 0, bis: null }, { g: "wind", k: "ORKANARTIGE BÖEN", s: 3, ab: 0, bis: u - MIN }] } });
  p.eq("Unsinn und Abgelaufenes im Speicher: nichts ist quittiert; drei Warnungen: zwei ausführlich, die dritte mit Namen", [(await hinweise(s)).band.endsWith(" außerdem: " + STURM), (await leiste(s))[0]], [true, null]);
  const gilt = await s.js(faelle => faelle.map(([a, b, spaeter = 0]) => { const t = Date.now(), x = ([name, stufe, von, bis]) => ({ name, g: warnGruppe(name), stufe, von: von == null ? null : t + von * 36e5, bis: bis == null ? null : t + bis * 36e5 });
    return warnDeckt(warnQuittung(x(a), t), x(b), t + spaeter * 36e5); }), [
    [["STURMBÖEN", 2, 0, 12], ["STURMBÖEN", 2, 0, 17]], [["STURMBÖEN", 2, 0, 12], ["STURMBÖEN", 2, 0, 19]], [["STURMBÖEN", 2, 10, 16], ["STURMBÖEN", 2, 6, 16]],       // Spielraum: halbe Dauer
    [["GEWITTER", 2, 0, 1], ["GEWITTER", 2, 0, 2]], [["GEWITTER", 2, 0, 1], ["GEWITTER", 2, 3, 4]], [["FROST", 2, 0, 48], ["FROST", 2, 0, 55]],                         // mindestens 1, höchstens 6 Stunden
    [["SCHWERES GEWITTER mit ORKANBÖEN", 3, 0, 2], ["STARKES GEWITTER", 2, 0, 2]], [["STARKES GEWITTER", 2, 0, 2], ["SCHWERES GEWITTER mit ORKANBÖEN", 3, 0, 2]],        // schwächer ja, schwerer nein
    [["ORKANARTIGE BÖEN", 3, 0, 8], ["ORKANBÖEN", 3, 0, 8]], [["STURMBÖEN", 3, 0, 8], ["DAUERREGEN", 2, 0, 8]],                                                        // gleich schwer, anderer Name · andere Gruppe
    [["Glätte möglich", 1, 2, null], ["Glätte möglich", 1, 9, null], 9], [["Glätte möglich", 1, 2, null], ["Glätte möglich", 1, 12.5, null], 12.5], [["NEBEL", 2, 0, null], ["NEBEL", 2, 0, null], 11], [["NEBEL", 2, 0, null], ["NEBEL", 2, 0, null], 13]]);   // ohne Ende: 12 Stunden
  p.eq("Quittung gilt für: erneuert, etwas länger, schwächer – nicht für: viel länger, neuer Abend, schwerer, anderes; ohne Ende 12 h", gilt, [true, false, false, true, false, false, true, false, false, false, true, false, true, false]);
  await s.zu();

  // Handy: Haken neben dem Text, Zahl in der unteren Leiste, Hinweis mit „Rückgängig“ passt ins Bild
  s = await p.seite({ breite: 375, hoehe: 667, beruehrung: true, welt: { warnungen: [orkan(), sturm()] } }); await s.zeit(6 * SEK);
  const lage = w => s.js(w => { const r = document.querySelector(w).getBoundingClientRect(); return [r.width >= 44, r.height >= 44, r.left >= 0 && r.right <= innerWidth, document.documentElement.scrollWidth <= innerWidth]; }, w);
  p.eq("Handy: Haken am Band groß genug und im Bild", await lage(HAKEN), [true, true, true, true]);
  await s.tippe(HAKEN);
  p.eq("Handy: quittiert, rote 2 in der Leiste, Rückmeldung höchstens zwei Zeilen und im Bild", [await zeigt(s), await s.js(() => { const r = document.querySelector("#toast").getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, r.height < 70]; })], [[null, "2"], [true, true, true]]);
  await s.zu();
  s = await p.seite({ breite: 375, hoehe: 667, beruehrung: true, welt: { warnungen: [sturm()] } }); await s.zeit(6 * SEK);
  p.eq("Handy: Haken am Hinweis groß genug und im Bild", await lage("#wx-hinweis .warn-ok"), [true, true, true, true]);
  await s.tippe("#wx-hinweis .warn-ok"); p.eq("Handy: Hinweis quittiert", await zeigt(s), [null, "1"]);
  await s.zu();
}

// ---------- alter Stand, Ausfall, Erholung
async function ausfall(p) {
  const u = p.UHR;
  let s = await p.seite({ quellen: [[WX, "aus"]] });
  await auf(s, "wetter");
  p.eq("Wetter beim Start nicht abrufbar: Meldung auf „Wetter“, nichts neben der Uhr", [await txt(s, "#wx"), await s.sichtbar("#wx-week"), await txt(s, "#wx-jetzt")], ["Wetter gerade nicht abrufbar, neuer Versuch läuft.", false, null]);
  s.quellen.unshift([WX, () => wetter(u)]);
  await s.zeit(110 * SEK);
  p.eq("Neuer Versuch erst nach 2 min", s.an(WX).length, 1);
  await s.taste("Shift"); await s.zeit(15 * SEK);
  p.eq("Erholung: nach 2 min steht das Wetter da", [s.an(WX).length, await txt(s, ".wk-jetzt .wk-gross"), (await liste(s, "#wx-week .tg")).length], [2, "4° Teils bewölkt", 7]);
  await s.zu();

  let da = true;
  s = await p.seite({ quellen: [[WX, () => da ? wetter(u) : { status: 503, text: "Wartung" }]] });
  da = false;
  await s.zeit(29 * MIN);
  p.eq("Ausfall nach dem Start: 29 min lang bleibt die Anzeige unverändert", await txt(s, "#wx-jetzt"), "4°");
  await s.zeit(4 * MIN);
  p.eq("Ausfall: ab 30 min steht der Stand dabei", [await txt(s, "#wx-jetzt"), await s.js(() => document.querySelector("#wx-jetzt").title)], ["4° Stand 10:30", "Wetter jetzt: Teils bewölkt, 4 Grad, Stand 10:30"]);
  await auf(s, "wetter");
  p.eq("Ausfall: auch „Wetter“ nennt den Stand", (await txt(s, ".wk-jetzt small")).endsWith("· Stand 10:30"), true);
  await auf(s, "start");
  await s.zeit(150 * MIN);
  p.eq("Ausfall: nach über 3 h verschwindet das Wetter von der Übersicht", [await txt(s, "#wx-jetzt"), (await liste(s, "#zeitleiste .e")).filter(x => x.includes("Regen"))], [null, []]);
  await auf(s, "wetter");
  p.eq("Ausfall: „Wetter“ sagt, seit wann", await txt(s, "#wx"), "Wetter seit 10:30 Uhr nicht abrufbar, neuer Versuch läuft.");
  da = true;
  await s.zeit(110 * SEK); await s.taste("Shift"); await s.zeit(15 * SEK);
  p.eq("Erholung nach langem Ausfall: Wetter wieder da, ohne „Stand“", [await txt(s, ".wk-jetzt .wk-gross"), (await txt(s, ".wk-jetzt small")).includes("Stand")], ["4° Teils bewölkt", false]);
  await s.zu();

  for (const [name, antwort] of [["ohne Stundenwerte", { current: { temperature_2m: 3 } }], ["Fehlertext der Quelle", { error: true, reason: "erfunden" }], ["kein JSON", { text: "Wartung" }]]) {
    s = await p.seite({ hash: "wetter", quellen: [[WX, antwort]] });
    p.eq(`Unbrauchbare Antwort (${name}): Meldung statt halber Anzeige`, await txt(s, "#wx"), "Wetter gerade nicht abrufbar, neuer Versuch läuft.");
    await s.zu();
  }
}

// Bright Sky (DWD), wie die Quelle antwortet: stündlich ab 0 Uhr, Symbol und Menge je Stunde (erfunden: heute trüb, abends Regen)
function dwdWetter(uhr) {
  const weather = [], null0 = uhr - 10 * STD - 30 * MIN;             // 0 Uhr an diesem Tag (Uhr der Prüfung: 10:30, keine Zeitumstellung in der Woche)
  for (let i = 0; i < 193; i++) {
    const h = i % 24, regen = h >= 18 && h <= 20;
    weather.push({ timestamp: new Date(null0 + i * STD).toISOString(), temperature: 2 + (h >= 12 && h <= 15 ? 4 : 0), precipitation: regen ? 1.2 : 0, precipitation_probability: i < 10 ? null : regen ? 80 : 10,
      wind_speed: 9, wind_direction: 270, wind_gust_speed: h === 14 ? 52 : 20, condition: regen ? "rain" : "dry", icon: regen ? "rain" : h >= 8 && h < 17 ? "partly-cloudy-day" : "cloudy" });
  }
  return { weather };
}
const BS = /^https:\/\/api\.brightsky\.dev\/weather\?/, BSJ = /^https:\/\/api\.brightsky\.dev\/current_weather\?/;
async function ersatz(p) {
  const u = p.UHR;
  let da = false;
  let s = await p.seite({ hash: "wetter", quellen: [[WX, () => da ? wetter(u) : "aus"], [BS, dwdWetter(u)], [BSJ, { weather: { temperature: 3.4, icon: "cloudy", precipitation_10: 0, wind_speed_10: 11, wind_direction_10: 90, wind_gust_speed_10: 24 } }]] });
  p.eq("Open-Meteo weg: Werte vom DWD, Quelle steht dabei, ohne „gefühlt“", [await txt(s, ".wk-jetzt .wk-gross"), await txt(s, ".wk-jetzt small")], ["3° Bedeckt", "Trocken bis 17 Uhr, danach Regen 80 % · heute 6° / 2° · Quelle DWD"]);
  p.eq("… Wind, zwölf Stunden, sieben Tage", [(await txt(s, "#wx")).includes("11 km/h aus O"), await s.js(() => document.querySelectorAll("#wx-std .z").length), await s.js(() => document.querySelectorAll("#wx-week .tg").length), (await liste(s, "#wx-week .tg"))[1]],
    [true, 12, 7, "Morgen 6° / 2° 80 % 3,6 mm Böen 52"]);
  p.eq("… nirgends „NaN“ oder „undefined“", /NaN|undefined|null/.test(await s.js(() => document.querySelector("main").innerText)), false);
  p.eq("… gefragt wird nur mit der gerundeten Lage", new URL(s.an(BS)[0].url).search, "?lat=48.15&lon=11.41&tz=Europe%2FBerlin&date=2027-01-13&last_date=2027-01-21");
  da = true;
  await s.zeit(15 * MIN); await auf(s, "wetter");
  p.eq("Open-Meteo wieder da: wieder dessen Werte, ohne Hinweis", [await txt(s, ".wk-jetzt .wk-gross"), (await txt(s, ".wk-jetzt small")).includes("DWD")], ["4° Teils bewölkt", false]);
  p.eq("… der Stand liegt auf dem Gerät", await s.js(() => { const g = JSON.parse(localStorage.getItem("wetter")); return [g.ersatz, Array.isArray(g.d.hourly.time)]; }), [false, true]);
  await s.zu();

  // Neuladen ohne Wetterquelle: der gemerkte Stand (höchstens 3 h alt) mit Uhrzeit
  for (const [name, alter, soll] of [["40 min alt", 40, "4° Stand 09:50"], ["über 3 h alt", 181, null]]) {
    s = await p.seite({ speicher: { wetter: JSON.stringify({ t: u - alter * MIN, ersatz: false, d: wetter(u - alter * MIN) }) }, quellen: [[WX, "aus"]] });
    p.eq(`Neu geladen ohne Quelle, gemerkter Stand ${name}`, await txt(s, "#wx-jetzt"), soll);
    await s.zu();
  }
  s = await p.seite({ speicher: { wetter: '{"t":' + (u - MIN) + ',"d":{"current":{}}}' }, quellen: [[WX, "aus"]] });
  p.eq("Kaputter gemerkter Stand: wie ohne", [await txt(s, "#wx-jetzt"), s.fehler], [null, []]);
  await s.zu();

  // „zu viele Abfragen“: nicht alle 2 min nachlegen
  s = await p.seite({ quellen: [[WX, { status: 429, json: { error: true } }]] });
  const n0 = s.an(WX).length;
  await s.zeit(14 * MIN);
  p.eq("429 von Open-Meteo: in 14 min keine weitere Anfrage", s.an(WX).length - n0, 0);
  await s.zeit(2 * MIN);
  p.eq("… erst der normale Takt fragt wieder", s.an(WX).length - n0, 1);
  await s.zu();

  // Netz weg beim Start: gescheiterte Abrufe kommen nach, sobald das Gerät wieder Netz meldet
  let netz = false;
  const PDAT = /\/data\/pollen\.json/, FDAT = /\/data\/ferien\.json/, PROG = /\/data\/programm\.json/;
  s = await p.seite({ quellen: [[LUFT, () => netz ? { current: { european_aqi: 15, pm10: 14, pm2_5: 12, nitrogen_dioxide: 20, ozone: 40 } } : "aus"], ...[PDAT, FDAT, PROG].map(m => [m, () => netz ? {} : "aus"])] });
  const zahl = () => [LUFT, PDAT, FDAT, PROG].map(m => s.an(m).length);
  const v = await zahl();
  netz = true;
  await s.js(() => window.dispatchEvent(new Event("online"))); await s.zeit(3100);
  p.eq("Netz wieder da: Luft, Pollen, Ferien und Programm sofort neu", (await zahl()).map((x, i) => x - v[i]), [1, 1, 1, 1]);
  await s.js(() => window.dispatchEvent(new Event("online"))); await s.zeit(3100);
  p.eq("… und nicht noch einmal, wenn nichts mehr fehlt", (await zahl()).slice(0, 3).map((x, i) => x - v[i]), [1, 1, 1]);
  await s.zu();
}

export default async function (p) {
  await ersatz(p);
  await anzeige(p);
  await kacheln(p);
  await warnungen(p);
  await quittieren(p);
  await ausfall(p);
}
