// Nachgestellte Außenwelt für den Prüflauf der Seite – alles erfunden, nichts davon ist echt.
// Die Grundwelt hält die Seite ruhig (Wetter da, alles Übrige „nicht erreichbar“); jeder Teil stellt davor, was er prüft.

import { deflateSync } from "node:zlib";

const pad = n => String(n).padStart(2, "0");
// Kalendertag in Berlin (JJJJ-MM-TT) und Stunde für einen Zeitpunkt
export const berlinTag = t => new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
export const berlinStunde = t => +new Date(t).toLocaleTimeString("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }) % 24;
export const tagPlus = (tag, n) => { const d = new Date(tag + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Antwort von api.open-meteo.com (8 Tage, stündlich) rund um den Zeitpunkt „uhr“; frost=true: Schnee und Minusgrade
export function wetter(uhr, { frost = false, regenAb = 16, regenBis = 20 } = {}) {
  const h0 = berlinTag(uhr), jetztH = berlinStunde(uhr);
  const time = [], T = [], P = [], R = [], C = [], D = [], W = [], WD = [], G = [];
  for (let i = 0; i < 8 * 24; i++) {
    const hh = i % 24;
    time.push(`${tagPlus(h0, Math.floor(i / 24))}T${pad(hh)}:00`);
    T.push(Math.round((frost ? -2 + 3 * Math.sin((hh - 8) / 24 * 2 * Math.PI) : 4 + 5 * Math.sin((hh - 9) / 24 * 2 * Math.PI)) * 10) / 10);
    const p = hh >= regenAb && hh <= regenBis ? 60 : 5;
    P.push(p); R.push(p >= 50 ? 0.4 : 0); C.push(p >= 50 ? (frost ? 71 : 61) : hh % 5 === 0 ? 3 : 2); D.push(hh >= 8 && hh < 17 ? 1 : 0);
    W.push(6 + hh % 7); WD.push(90 + hh * 5); G.push(14 + hh % 9);
  }
  const daily = { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [], precipitation_probability_max: [], sunrise: [], sunset: [],
    precipitation_sum: [], wind_speed_10m_max: [], wind_gusts_10m_max: [] };
  for (let k = 0; k < 8; k++) {
    const d = tagPlus(h0, k);
    daily.time.push(d); daily.weather_code.push([71, 71, 73, 63, 71, 3, 1, 2][k]); daily.temperature_2m_max.push([1, 2, 1, 5, 5, 0, 1, 3][k]);
    daily.temperature_2m_min.push([-2, -4, 1, 2, -1, -2, -3, -1][k]); daily.precipitation_probability_max.push([60, 44, 100, 100, 100, 77, 10, 5][k]);
    daily.sunrise.push(d + "T07:50"); daily.sunset.push(d + "T16:20"); daily.precipitation_sum.push([1.2, 0.4, 6, 8, 4, 0.6, 0, 0][k]);
    daily.wind_speed_10m_max.push(18 + k); daily.wind_gusts_10m_max.push([25, 18, 22, 30, 26, 14, 9, 48][k]);
  }
  return { current: { time: `${h0}T${pad(jetztH)}:00`, temperature_2m: frost ? -1 : 4, apparent_temperature: frost ? -5 : 1, weather_code: 2, is_day: jetztH >= 8 && jetztH < 17 ? 1 : 0,
      precipitation: 0, wind_speed_10m: 7, wind_direction_10m: 90, wind_gusts_10m: 16 },
    hourly: { time, temperature_2m: T, precipitation_probability: P, precipitation: R, weather_code: C, is_day: D, wind_speed_10m: W, wind_direction_10m: WD, wind_gusts_10m: G }, daily };
}
export const LUFT = { current: { european_aqi: 15, pm10: 14, pm2_5: 12, nitrogen_dioxide: 20, ozone: 40 } };

// Adresse eines Dienstes, wie sie in data/<name>.json steht (Form wie echt; der Browser erreicht nie einen echten Rechner)
export const dienstAdresse = name => `https://katzingers-${name}.katzingers-castle.workers.dev`;
// Quelle für data/<name>.json der Seite
export const datei = (name, inhalt) => [new RegExp(`/Muenchen-radar/data/${name.replace(/[.]/g, "\\.")}\\.json(\\?|$)`), inhalt];

// Regenradar von Bright Sky (api.brightsky.dev/radar, format=compressed) für eine Anfrage der Seite: Bilder alle 5 min von „date“
// bis „last_date“; gemessen bis 10 min nach „date“ (wie echt: die jüngste Messung ist etwa 5 min alt), danach Vorhersage dieses
// Laufs (höchstens 2 h). Gitter 1 km, (2 · Umkreis in km + 1)² Punkte, Aubing liegt leicht neben der Mitte (wie echt).
// regen(t, ost, nord) → mm/h an der Stelle ost/nord km von Aubing zur Zeit t; ohne: überall trocken.
export const MIN5 = 5 * 60e3;
export function radar(anfrage, regen = () => 0) {
  const q = anfrage.url.searchParams, km = Math.round(+q.get("distance") / 1000), von = Date.parse(q.get("date")), bis = Date.parse(q.get("last_date"));
  if (!(km >= 1 && km <= 60) || !Number.isFinite(von) || !Number.isFinite(bis)) return { status: 400, json: { error: "bad request" } };
  const n = 2 * km + 1, x = km + 0.367, y = km - 0.422, lauf = von + 2 * MIN5, zeit = t => new Date(t).toISOString().slice(0, 19) + "+00:00";
  const bilder = [];
  for (let t = von; t <= Math.min(bis, lauf + 24 * MIN5); t += MIN5) {
    const w = new Uint16Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) w[r * n + c] = Math.max(0, Math.min(65535, Math.round(regen(t, c - x, y - r) * 100 / 12)));
    bilder.push({ timestamp: zeit(t), source: "RADARCOMP::RV::" + zeit(Math.min(t, lauf)), precipitation_5: deflateSync(Buffer.from(w.buffer)).toString("base64") });
  }
  return { radar: bilder, geometry: { type: "Polygon", coordinates: [] }, bbox: [900, 600, 900 + n - 1, 600 + n - 1], latlon_position: { x, y } };
}

// Grundwelt: Wetter, Luft, Warnungen und Radar (trocken) antworten; S-Bahn und Kino sind „nicht erreichbar“ (zählt nicht als fremder Abruf).
// Dienste (Speicher, Heizung, Licht …) gibt es nicht: data/<dienst>.json fehlt, die Seite fragt sie dann gar nicht erst.
export function grundwelt(uhr, { frost = false, warnungen = [], regen } = {}) {
  return [
    [/^https:\/\/api\.open-meteo\.com\//, () => wetter(uhr, { frost })],
    [/^https:\/\/air-quality-api\.open-meteo\.com\//, LUFT],
    [/^https:\/\/api\.brightsky\.dev\/alerts/, { alerts: warnungen }],
    [/^https:\/\/api\.brightsky\.dev\/radar\?/, a => radar(a, regen)],
    [/^https:\/\/api\.brightsky\.dev\/(current_)?weather\?/, { status: 503, json: {} }],   // Ersatzquelle fürs Wetter: nur, wenn eine Prüfung sie stellt
    datei("s4-soll", { status: 404, text: "fehlt" }),                                     // echte Datei reicht 3 Wochen weit – nicht vom Tag des Laufs abhängen
    [/^https:\/\/www\.mvg\.de\//, "aus"],
    [/^https:\/\/kntkapi\.apps\.stroeermb\.de\//, "aus"],
    [/^https:\/\/raw\.githubusercontent\.com\//, { status: 404, text: "fehlt" }],
  ];
}
