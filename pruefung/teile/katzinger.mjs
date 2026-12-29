// Prüft Katzinger, den Hausgeist der Übersicht (js/katzinger.js): die Varianten Klo, Notiz, Lupe, Gewitter, Sturm, Hitze, Frost und
// Pollen – erscheinen sie, an der richtigen Stelle, ohne Text zu verdecken, bei mehreren Wandgrößen –, die Reihenfolge, das Zeitfenster
// der Notiz, Bewegungen, Handy und Besuchsmodus. Schwellen, altes Wetter, Regen in Kürze, Datum und Nacht: katzinger-zeit.mjs; abends
// mit PIN („Heute“ ganz oben): katzinger-abend.mjs; Störung, Robby-Fehler und viele Aufgaben: katzinger-stoerung.mjs. Alle Daten erfunden.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HERKUNFT, WURZEL } from "../browser.mjs";
import { datei, dienstAdresse, wetter, radar } from "../welt.mjs";

export const MIN = 60e3, STD = 3600e3, TAG = 864e5;
const iso = t => new Date(t).toISOString();

/* ---------- Werkzeuge (auch für katzinger-zeit.mjs) ---------- */
const GRUPPEN = "#kz .kzg:not(.ab), #night .kzg";
// Katzinger (nicht die zwei Katzen): Stelle und Zeichnungen, z. B. „klo [p-sitz s-klo]“; null, wenn er nicht da ist
export const kz = s => s.js(q => { const g = [...document.querySelectorAll(q)].find(x => !/^(frei|vorfreude)/.test(x.dataset.stelle || ""));
  return g ? `${g.dataset.stelle} [${[...g.querySelectorAll("svg.kz")].map(x => x.getAttribute("class").replace(/^kz /, "")).join(", ")}]` : null; }, GRUPPEN);
// die zwei Katzen: Stelle und Zeichnungen
export const paarFig = s => s.js(() => { const g = [...document.querySelectorAll("#kz .kzg:not(.ab)")].find(x => /^(frei|vorfreude)/.test(x.dataset.stelle || ""));
  return g ? `${g.dataset.stelle} [${[...g.querySelectorAll("svg.kz")].map(x => x.getAttribute("class").replace(/^kz /, "")).join(", ")}]` : null; });
// warten, bis Katzinger an dieser Stelle ist (läuft die Frist ab, zeigt die Prüfung danach, was stattdessen da ist)
export const an = async (s, stelle) => {
  await s.warte((q, st) => [...document.querySelectorAll(q)].some(g => g.dataset.stelle === st), { frist: 12000, was: "Katzinger: " + stelle }, GRUPPEN, stelle).catch(() => {});
  return kz(s);
};
// Seite fertig: Wetter da, eine Figur steht – dann noch einmal zeichnen lassen (zwei Bilder), damit nichts mehr unterwegs ist
export const bereit = async s => {
  await s.warte(q => typeof wxRoh !== "undefined" && !!wxRoh && !!document.querySelector(q), { frist: 8000, was: "Wetter und Figur" }, GRUPPEN).catch(() => {});
  await s.zeit(500); await neu(s);
};
// warten, bis diese Kästen sichtbar sind (Daten der Dienste kommen nach dem Wetter), und bis ein Kasten, der mit Bewegung
// erscheint (Zettel), steht – Katzinger misst danach neu
export const sichtbar = async (s, ...wahl) => {
  if (wahl.length) await s.warte(w => w.every(q => { const e = document.querySelector(q); return e && !e.hidden && e.getClientRects().length > 0; }), { frist: 8000, was: "sichtbar: " + wahl.join(", ") }, wahl).catch(() => {});
  await s.js(() => Promise.all(document.getAnimations().filter(a => { const t = a.effect?.target;   // endliche Bewegungen außerhalb der Figuren
    return t instanceof Element && !t.closest("#kz,#night") && a.playState === "running" && a.effect.getTiming().iterations !== Infinity; }).map(a => a.finished.catch(() => {}))).then(() => 1));
  await neu(s);
};
// Übersicht neu zeichnen lassen (wie ihr 10-s-Takt; sie gibt Katzinger die neue Lage) und zwei Bilder abwarten
export const neu = s => s.js(() => { try { if (uebBereit) uebersichtZeigen(); } catch {} window.kzBald(); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))); });
// Werte des Wetters von jetzt ändern (wie eine neue Antwort mit diesen Werten) und neu setzen lassen
export const wx = (s, aend) => s.js(a => { Object.assign(wxRoh.c, a); window.kzBald(); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))); }, aend);
// Platz: Anker (Ursprung der Gruppe) auf der Oberkante von „wahl“ (kante), rechts neben „wahl“ mit dem Saum auf Höhe seiner
// Unterkante (neben), unten in „wahl“ (innen), auf dessen Unterkante – linst von unten hinein (unten), auf der Uhr der Nachtanzeige (uhr)
export const platz = (s, wahl, art = "kante") => s.js((w, art, q) => {
  const g = [...document.querySelectorAll(q)].find(x => !/^(frei|vorfreude)/.test(x.dataset.stelle || "")), e = document.querySelector(w);
  if (!g || !e) return "fehlt: " + (g ? w : "Katzinger");
  const a = g.getBoundingClientRect(), r = e.getBoundingClientRect(), z = n => Math.round(n);
  const ok = art === "kante" ? Math.abs(a.top - r.top - 1) <= 1.5 && a.left >= r.left && a.left <= r.right
    : art === "neben" ? a.left > r.right && a.top > r.top && a.top < r.bottom
    : art === "innen" ? a.left > r.left && a.left < r.right && a.top > r.top + r.height / 2 && a.top < r.bottom
    : art === "unten" ? Math.abs(a.top - r.bottom + 1) <= 1.5 && a.left > r.left + r.width * .4 && a.left < r.right
    : a.left >= r.left && a.left <= r.right && a.top >= r.top && a.top <= r.top + r.height / 2;
  return ok ? "ok" : `Anker ${z(a.left)},${z(a.top)} – ${w} ${z(r.left)}…${z(r.right)} × ${z(r.top)}…${z(r.bottom)}`;
}, wahl, art, GRUPPEN);
// Text, den eine Figur verdeckt (wie in katzinger.js gemessen: Zeilen ohne Luft oben und unten; was beim Linsen unter der Kante
// liegt, ist nicht zu sehen; Pfoten liegen auf dem Rand) – dazu „außerhalb“, wenn eine Figur nicht ganz im Bild steht
export const verdeckt = s => s.js(() => {
  const R = e => e.getBoundingClientRect(), T = [], aus = new Set();
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = tw.nextNode());) { const p = n.parentElement; if (!p || !n.nodeValue.trim() || p.closest("#kz,#night,script,style")) continue;
    const r = document.createRange(); r.selectNodeContents(n); for (const b of r.getClientRects()) if (b.width > 0 && b.height > 0) T.push([b, n.nodeValue.trim().slice(0, 30)]); }
  for (const g of document.querySelectorAll("#kz .kzg:not(.ab)")) {
    const kante = g.querySelector(".p-guck,.p-zeig,.p-lupe,.p-versteck") ? R(g).top : null;
    for (const x of g.querySelectorAll("svg.kz")) { const b = R(x); if (b.left < 0 || b.top < 0 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) aus.add("außerhalb"); }
    for (const e of g.querySelectorAll("svg path,svg circle,svg rect,svg text")) {
      if (e.closest("clipPath")) continue; const b = R(e); if (b.width < .5 && b.height < .5) continue;
      const pf = !!e.closest(".pfote"); let o = b.top, u = b.bottom;
      if (kante != null && !pf) { if (o >= kante) continue; u = Math.min(u, kante); }
      if (pf) u = o + (u - o) * .75;
      for (const [t, txt] of T) { const l = Math.max(b.left, t.left), r = Math.min(b.right, t.right), oo = Math.max(o, t.top + t.height * .16), uu = Math.min(u, t.bottom - t.height * .1);
        if (r - l > 1 && uu - oo > 1) aus.add(txt); }
    }
  }
  return [...aus];
});
// Katzinger ganz in „wahl“ (alles, was er zeichnet) und ohne Ausschnitte des Himmels im Körper (dort wären sie ein dunkles Loch):
// "ok" oder was übersteht bzw. wie viele Ausschnitte es gibt
export const drin = (s, wahl) => s.js((w, q) => {
  const g = [...document.querySelectorAll(q)].find(x => !/^(frei|vorfreude)/.test(x.dataset.stelle || "")), e = document.querySelector(w);
  if (!g || !e) return "fehlt: " + (g ? w : "Katzinger");
  const r = e.getBoundingClientRect(), z = n => Math.round(n), aus = [];
  for (const x of g.querySelectorAll("svg path,svg circle,svg rect,svg text")) { if (x.closest("clipPath,defs")) continue; const b = x.getBoundingClientRect(); if (b.width < .5 && b.height < .5) continue;
    if (b.left < r.left - .5 || b.top < r.top - .5 || b.right > r.right + .5 || b.bottom > r.bottom + .5) aus.push(`${x.tagName} ${z(b.left)},${z(b.top)}…${z(b.right)},${z(b.bottom)}`); }
  const loch = g.querySelectorAll('.kzf[data-art="k"]').length;
  return aus.length || loch ? `über ${w} (${z(r.left)},${z(r.top)}…${z(r.right)},${z(r.bottom)}) hinaus: ${aus.slice(0, 3).join("; ") || "–"} · Ausschnitte im Körper: ${loch}` : "ok";
}, wahl, GRUPPEN);
// Bewegung eines Teils der Figur: Namen der Animationen je passendem Element (z. B. Windlinien → ["kz-wind"])
export const bewegt = (s, wahl) => s.js((w, q) => { const g = [...document.querySelectorAll(q)].find(x => !/^(frei|vorfreude)/.test(x.dataset.stelle || ""));
  return g ? [...new Set([...g.querySelectorAll(w)].map(e => getComputedStyle(e).animationName))] : null; }, wahl, GRUPPEN);
// warten, bis die Übersicht den Regenbeginn vom Radar kennt („Regen beginnt“ in „Heute“), und neu zeichnen lassen
export const radarDa = async s => {
  await s.warte(() => lageJetzt().zeitleiste.some(x => x.regen && /Radar/.test(x.s)), { frist: 12000, was: "Regenbeginn vom Radar" }).catch(() => {});
  await neu(s);
};
// Kopfschmuck an Katzinger
export const schmuck = s => s.js(q => { const g = [...document.querySelectorAll(q)].find(x => !/^(frei|vorfreude)/.test(x.dataset.stelle || ""));
  return g ? [...g.querySelectorAll(".deko")].map(x => x.getAttribute("class").replace(/^deko /, "")) : []; }, GRUPPEN);

/* ---------- nachgestellte Quellen ---------- */
// Wetter von jetzt mit geänderten Werten (warm: alle Stunden 6° wärmer – keine Glätte)
export const wetterMit = (uhr, aend = {}, o = {}) => [/^https:\/\/api\.open-meteo\.com\//, () => {
  const w = wetter(uhr, o); Object.assign(w.current, aend);
  if (o.warm) { w.hourly.temperature_2m = w.hourly.temperature_2m.map(t => t + 6); w.current.temperature_2m += 6; }
  return w; }];
// Regenradar: Regen über Aubing ab „ab“ (ms) bzw. immer
export const radarAb = ab => [/^https:\/\/api\.brightsky\.dev\/radar\?/, a => radar(a, t => (t >= ab ? 2 : 0))];
export const pollenHoch = (uhr, wert = 2.5) => datei("pollen", { stand: iso(uhr), tage: { [new Date(uhr).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })]: { Erle: wert, Hasel: 1 } } });
export const selbstRot = uhr => datei("selbsttest", { t: iso(uhr - STD), ok: false, punkte: [{ k: "seite", ok: false, text: "Seite nicht erreichbar" }] });
// Lichtdienst (licht/: /kater, /status) mit Futter, Klo, Notizen und Haushaltsaufgaben – Passwort wie beim echten
const LICHT = dienstAdresse("licht");
export const LP = "licht-passwort-k";   // erfunden (auch für den Saugroboter: katzinger-stoerung.mjs)
const KOPF = { "access-control-allow-origin": HERKUNFT, "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet", "cache-control": "no-store" };
export function licht(uhr, { futter = 2, klo = 2, notizen = [], haushalt = [] } = {}) {   // futter/klo: vor so vielen Stunden
  const kater = { futter: uhr - futter * STD, klo: uhr - klo * STD, wlan: false, notizen, absender: ["K"], haushalt };
  const quelle = [u => u.origin === LICHT, a => {
    if (a.methode === "OPTIONS") return { status: 204, kopf: KOPF, text: "" };
    if (a.kopf["x-castle-pass"] !== LP) return { status: 401, kopf: KOPF, json: { error: "Passwort falsch" } };
    if (a.url.pathname === "/kater") return { status: 200, kopf: KOPF, json: kater };
    if (a.url.pathname === "/status") return { status: 200, kopf: KOPF, json: { stand: iso(uhr), bereiche: [] } };
    return { status: 404, kopf: KOPF, json: { error: "unbekannt" } };
  }];
  return { quellen: [datei("licht", { url: LICHT }), quelle], speicher: { lichtPass: JSON.stringify(LP) }, warte: [notizen.length ? "#nz-zettel" : "#zuhause-pet .pk"] };
}
// Notiz von K, gelesen vor „vor“ Stunden (null: noch nicht gelesen)
export const notiz = (uhr, vor, id = "n1") => ({ id, text: "Milch kaufen", von: "K", t: uhr - 3 * STD, bis: null, gelesen: vor == null ? null : uhr - vor * STD });

export default async function (p) {
  const U = p.UHR;   // Mittwoch, 13.1.2027, 10:30 Uhr
  const KLO = '#zuhause-pet .pk[data-art="klo"]';
  // Seite öffnen und warten, bis Katzinger steht; o.groessen: dieselbe Seite danach in weiteren Wandgrößen
  const blick = async (name, { quellen = [], speicher = {}, uhr = U, breite = 1180, hoehe = 820, warte = [], ...rest } = {}) => {
    const s = await p.seite({ uhr, breite, hoehe, quellen, speicher, ...rest });
    await bereit(s); await sichtbar(s, ...warte);
    return s;
  };
  // eine Variante: erscheint an der Stelle, auf dem erwarteten Kasten, verdeckt nichts – an der Wand und in weiteren Größen
  // ([Breite, Höhe, Kasten, Art]: anderer Platz als an der Wand)
  const variante = async (name, o, soll, wo, art = "kante", groessen = [[820, 1180], [1024, 768]]) => {
    const s = await blick(name, o);
    const stelle = soll.split(" ")[0];
    p.eq(`${name} (1180×820): Figur`, await an(s, stelle), soll); await sichtbar(s);
    if (wo) p.eq(`${name} (1180×820): Platz`, await platz(s, wo, art), "ok");
    p.eq(`${name} (1180×820): verdeckt nichts, ganz im Bild`, await verdeckt(s), []);
    for (const [b, h, wo2 = wo, art2 = art] of groessen) {
      await s.groesse(b, h); await neu(s);
      p.eq(`${name} (${b}×${h}): Figur`, await an(s, stelle), soll); await sichtbar(s);
      if (wo2) p.eq(`${name} (${b}×${h}): Platz`, await platz(s, wo2, art2), "ok");
      p.eq(`${name} (${b}×${h}): verdeckt nichts, ganz im Bild`, await verdeckt(s), []);
    }
    return s;
  };
  const mit = (...teile) => ({ quellen: teile.flatMap(t => t.quellen || []), speicher: Object.assign({}, ...teile.map(t => t.speicher || {})), warte: teile.flatMap(t => t.warte || []) });
  const q = (...quellen) => ({ quellen });
  // im Hochformat steht die S4-Leiste über die ganze Breite dicht über „Heute“: auf dessen Kante ist kein Platz, er weicht aus
  const hoch = (wo, art) => ["kante", [[820, 1180, wo, art], [1024, 768]]];

  // ---------- die Varianten an ihren Plätzen (Wand 1180×820, dazu Hochformat und Tablet quer)
  let s = await variante("Klo fällig", licht(U, { klo: 26 }), "klo [p-sitz s-klo]", KLO);
  p.wahr("Durchlauf bleibt schnell (kzBald.ms unter 40 ms)", (await s.js(() => window.kzBald.ms)) < 40);
  p.eq("Klo: die Duftwellen bewegen sich", await bewegt(s, ".duft path"), ["kz-dampf"]);
  await s.zu();
  // Notiz: unter Uhr und Wetter ist über dem Zettel kein Platz – er lugt über „Heute“
  s = await variante("Notiz vor 1 h gelesen", licht(U, { notizen: [notiz(U, 1)] }), "notiz [p-zeig s-notiz]", "#heute", ...hoch("#nz-zettel", "kante"));
  p.eq("Notiz: der Zettel steht daneben", await s.sichtbar("#nz-zettel"), true); await s.zu();
  s = await variante("Selbsttest rot", q(selbstRot(U)), "lupe [p-lupe s-lupe]", "#heute", ...hoch("#pill-selbst", "neben")); await s.zu();
  s = await variante("Selbsttest rot, mit Zuhause", mit(licht(U), q(selbstRot(U))), "lupe [p-lupe s-lupe]", KLO, "kante", [[1024, 768]]); await s.zu();
  const VORLAGE = JSON.parse(readFileSync(join(WURZEL, "pruefung/vorlagen/quellen-beispiel.json"), "utf8"));
  s = await variante("Datenstand: Quellen rot", q(datei("quellen", VORLAGE)), "lupe [p-lupe s-lupe]", "#heute", "kante", [[1024, 768]]);
  p.eq("Datenstand: der Hinweis steht da", await s.sichtbar("#pill-daten"), true); await s.zu();
  s = await variante("Gewitter (Code 95)", q(wetterMit(U, { weather_code: 95 })), "gewitter [p-versteck s-gewitter]", "#heute", ...hoch("#heute", "unten"));
  p.eq("Gewitter: Blitz und Zitterstriche bewegen sich", [await bewegt(s, ".blitz"), await bewegt(s, ".zitter")], [["kz-puls"], ["kz-wind"]]); await s.zu();
  s = await variante("Gewitter, mit Zuhause", mit(licht(U), q(wetterMit(U, { weather_code: 95 }))), "gewitter [p-versteck s-gewitter]", KLO, "kante", [[820, 1180]]); await s.zu();
  s = await variante("Sturm (Böen 60 km/h)", q(wetterMit(U, { wind_gusts_10m: 60 })), "sturm [p-sturm s-sturm]", "#heute", ...hoch("#heute", "innen"));
  // die Windlinien haben eine eigene Bewegung – nicht nur den einmaligen Auftritt (kz-ein) ihrer Gruppe
  p.eq("Sturm: die Windlinien bewegen sich", await bewegt(s, ".wind"), ["kz-wind"]); await s.zu();
  s = await variante("Hitze (30 °C)", q(wetterMit(U, { temperature_2m: 30 })), "hitze [p-platt s-hitze]", "#heute", ...hoch("#heute", "innen"));
  p.eq("Hitze: die Luft flimmert", await bewegt(s, ".flimmer"), ["kz-dampf"]); await s.zu();
  s = await variante("Frost (−5 °C)", q(wetterMit(U, { temperature_2m: -5 })), "frost [p-sitz s-frost]", "#heute", ...hoch("#heute", "innen")); await s.zu();
  s = await variante("Pollen (Erle mittel bis hoch)", q(pollenHoch(U)), "pollen [p-sitz s-pollen]", "#heute", ...hoch("#heute", "innen")); await s.zu();
  // Frost im Dezember: Ohrenschützer statt Weihnachtsmütze
  s = await blick("Frost im Dezember", { uhr: Date.UTC(2026, 11, 9, 9, 30), quellen: [wetterMit(Date.UTC(2026, 11, 9, 9, 30), { temperature_2m: -6 })] });
  p.eq("Frost im Dezember: Ohrenschützer, keine Mütze", [await an(s, "frost"), await schmuck(s)], ["frost [p-sitz s-frost]", []]); await s.zu();

  // ---------- Reihenfolge: 4 Futter · 5 Klo · 6 Notiz · 10 Gewitter · 11 Wetterhinweis · 12 Sturm · 13 Regen in Kürze · 14 Selbsttest · 16 Hitze · 17 Pollen
  // (3 Störung, 8 Robby-Fehler, 15 Aufgaben: katzinger-stoerung.mjs)
  const alles = { weather_code: 95, wind_gusts_10m: 60, temperature_2m: 30 };
  for (const [name, o, soll, mitRadar] of [
    ["Futter vor Klo und allem Wetter", mit(licht(U, { futter: 25, klo: 26 }), q(wetterMit(U, alles), pollenHoch(U))), "futter [p-sitz s-hunger]"],
    ["Klo vor Notiz", mit(licht(U, { klo: 26, notizen: [notiz(U, 1)] }), q(selbstRot(U), wetterMit(U, alles), pollenHoch(U))), "klo [p-sitz s-klo]"],
    ["Notiz vor Gewitter und Selbsttest", mit(licht(U, { notizen: [notiz(U, 1)] }), q(selbstRot(U), wetterMit(U, alles), pollenHoch(U))), "notiz [p-zeig s-notiz]"],
    ["Gewitter vor Wetterhinweis (Glätte)", q(wetterMit(U, { weather_code: 95, wind_gusts_10m: 60 }, { frost: true }), selbstRot(U)), "gewitter [p-versteck s-gewitter]"],
    ["Wetterhinweis vor Sturm", q(wetterMit(U, { wind_gusts_10m: 60 }, { frost: true }), selbstRot(U)), "hinweis [p-haeng s-bang]"],
    // Regen in Kürze erst, wenn die Übersicht den Beginn vom Radar kennt (sonst gewönne der Sturm auch in falscher Reihenfolge)
    ["Sturm vor Regen in Kürze", q(wetterMit(U, { wind_gusts_10m: 60, temperature_2m: 30 }), radarAb(U + 20 * MIN), selbstRot(U)), "sturm [p-sturm s-sturm]", true],
    ["Regen in Kürze vor Selbsttest", q(radarAb(U + 20 * MIN), selbstRot(U), wetterMit(U, { temperature_2m: 30 })), "regen [p-sitz s-regenbald]", true],
    ["Selbsttest vor Hitze und Pollen", q(selbstRot(U), wetterMit(U, { temperature_2m: 30 }), pollenHoch(U)), "lupe [p-lupe s-lupe]"],
    ["Hitze vor Pollen", q(wetterMit(U, { temperature_2m: 30 }), pollenHoch(U)), "hitze [p-platt s-hitze]"],
  ]) {
    s = await blick(name, o);
    if (mitRadar) await radarDa(s);
    p.eq("Reihenfolge: " + name, await an(s, soll.split(" ")[0]), soll);
    await s.zu();
  }

  // ---------- Notiz: nur, wenn die gezeigte Notiz vor höchstens 2 h gelesen wurde; eigene, die noch warten, zählen nicht
  s = await blick("Notiz vor 3 h", licht(U, { notizen: [notiz(U, 3)] }));
  p.eq("Notiz vor 3 h gelesen: keine Notiz-Figur", [await s.sichtbar("#nz-zettel"), await an(s, "ruhe-h")], [true, "ruhe-h [p-sitz s-ruhig]"]); await s.zu();
  // Handy quer (kürzere Bildschirmseite unter 600 px, breiter als 700 px): die eigene Notiz steht als „wartet“ auf dem Zettel
  const quer = { breite: 844, hoehe: 390, vorher: () => { for (const [k, v] of [["width", 844], ["height", 390]]) Object.defineProperty(screen, k, { get: () => v }); } };   // Bildschirm wie das Handy
  s = await blick("Notiz gelesen, Handy quer", { ...licht(U, { notizen: [notiz(U, 1)] }), ...quer });
  p.eq("Handy quer, Notiz vor 1 h gelesen: Notiz-Figur", await an(s, "notiz"), "notiz [p-zeig s-notiz]"); await s.zu();
  const eigen = licht(U, { notizen: [notiz(U, null, "e1")] });
  s = await blick("eigene Notiz wartet", { ...eigen, speicher: { ...eigen.speicher, nzEigen: ["e1"] }, ...quer });
  p.eq("eigene Notiz wartet: Zettel „wartet“ da, keine Notiz-Figur", [await s.js(() => document.querySelector("#nz-zettel").classList.contains("wartet")), /^notiz/.test(await kz(s) || "")], [true, false]); await s.zu();

  // ---------- Selbsttest nur überfällig (gelb): keine Lupe
  s = await blick("Selbsttest überfällig", { ...q(datei("selbsttest", { t: iso(U - 10 * TAG), ok: true, punkte: [] })), warte: ["#pill-selbst"] });
  p.eq("Selbsttest überfällig: Hinweis gelb, keine Lupe", [await s.js(() => document.querySelector("#pill-selbst").className), await an(s, "ruhe-h")], ["pill warn", "ruhe-h [p-sitz s-ruhig]"]); await s.zu();

  // ---------- Handy: keine Figuren · Besuchsmodus: Klo geht dem Winken vor, privat bleibt nichts
  s = await blick("Handy", { ...licht(U, { klo: 26 }), breite: 390, hoehe: 844 });
  p.eq("Handy: keine Figur, auch nicht bei fälligem Klo", await s.js(() => document.querySelectorAll(".kzg:not(.ab)").length), 0); await s.zu();
  const kl = licht(U, { klo: 26 });
  s = await blick("Besuch", { ...kl, speicher: { ...kl.speicher, besuch: true } });
  p.eq("Besuch: Klo fällig geht dem Winken vor", await an(s, "klo"), "klo [p-sitz s-klo]"); await s.zu();
  s = await blick("Besuch ohne Anlass", { speicher: { besuch: true } });
  p.eq("Besuch ohne Anlass: winkt", await an(s, "besuch-h"), "besuch-h [p-sitz s-besuch]"); await s.zu();
}
