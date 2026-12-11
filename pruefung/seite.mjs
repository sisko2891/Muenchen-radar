// Prüfung der Seite im Browser ohne Netz: Alle Quellen und Dienste sind nachgestellt, alle Daten erfunden.
// Aufruf:  node pruefung/seite.mjs [teil …]      (ohne Angabe: alle Teile aus pruefung/teile/)
//
// Jeder Teil ist eine Datei pruefung/teile/<name>.mjs mit  export default async function (p) { … }.
//   p.eq(name, ist, soll) · p.wahr(name, wert) · await p.wirft(name, fn)
//   s = await p.seite({ quellen, uhr, breite, hoehe, speicher, hash, zone, … })   öffnet die Seite in einer eigenen, leeren Sitzung;
//     quellen des Teils gelten vor der Grundwelt (welt.mjs). Werkzeuge von s: siehe browser.mjs (js, warte, tippe, zeit, gehe, …).
//   await s.zu()   schließt sie und prüft dabei: keine Fehler in der Seite, kein Abruf, den niemand nachgestellt hat
//     (bewusst anders: p.seite({ …, fehlerErlaubt: true, fremdErlaubt: true })).
// Die Uhr der Seite ist gestellt (Vorgabe: Mittwoch, 13.1.2027, 10:30 Uhr in Berlin) – nichts hängt an Datum oder Uhrzeit des Rechners.
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { browserStarten } from "./browser.mjs";
import { grundwelt } from "./welt.mjs";

const HIER = dirname(fileURLToPath(import.meta.url));
const FRIST_TEIL = 240e3;                                  // je Teil; ein hängender Teil zählt als Fehler
export const UHR = Date.UTC(2027, 0, 13, 9, 30);           // Mittwoch, 13.1.2027, 10:30 Uhr in Berlin (Winterzeit)

let ok = 0, fehl = 0, teil = "";
const fest = x => typeof x === "object" ? JSON.stringify(x) : x;
const p = {
  UHR,
  eq(name, ist, soll) { if (fest(ist) === fest(soll)) ok++; else { fehl++; console.log(`FEHLER ${teil}: ${name}\n  ist : ${fest(ist)}\n  soll: ${fest(soll)}`); } },
  wahr(name, wert) { p.eq(name, !!wert, true); },
  async wirft(name, fn, test = () => true) {
    try { await fn(); fehl++; console.log(`FEHLER ${teil}: ${name} (kein Fehler geworfen)`); }
    catch (e) { if (test(e)) ok++; else { fehl++; console.log(`FEHLER ${teil}: ${name} (${e.message})`); } }
  },
};

const teile = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(join(HIER, "teile")).filter(f => /^[a-z0-9-]+\.mjs$/.test(f)).map(f => f.slice(0, -4)).sort();
if (!teile.length) { fehl++; console.log("FEHLER: keine Teile gefunden (pruefung/teile/)"); }
const b = await browserStarten();
try {
  for (teil of teile) {
    const offen = new Set(), vorher = ok + fehl, t0 = Date.now();
    p.seite = async (o = {}) => {
      const uhr = o.uhr ?? UHR;
      const s = await b.seite({ ...o, uhr, quellen: [...(o.quellen || []), ...grundwelt(uhr, o.welt)] });
      const zu = s.zu;
      offen.add(s);
      s.zu = async () => {
        if (!offen.delete(s)) return;
        if (!o.fehlerErlaubt) p.eq("keine Fehler in der Seite", s.fehler, []);
        if (!o.fremdErlaubt) p.eq("kein Abruf, den niemand nachgestellt hat", s.fremd, []);
        await zu();
      };
      return s;
    };
    try {
      const lauf = (await import(pathToFileURL(join(HIER, "teile", teil + ".mjs")).href)).default;
      let wecker;
      await Promise.race([lauf(p), new Promise((_, nein) => { wecker = setTimeout(() => nein(new Error(`Frist von ${FRIST_TEIL / 1000} s überschritten`)), FRIST_TEIL); })]).finally(() => clearTimeout(wecker));
    } catch (e) { fehl++; console.log(`FEHLER ${teil}: Teil abgebrochen – ${e.stack || e.message}`); }
    for (const s of [...offen]) await s.zu().catch(() => {});      // vergessene Seiten: schließen (und dabei prüfen)
    if (ok + fehl === vorher) { fehl++; console.log(`FEHLER ${teil}: keine einzige Prüfung gelaufen`); }
    if (process.env.PRUEFEN_ZEIT) console.log(`${teil}: ${ok + fehl - vorher} Prüfungen, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
} finally { await b.ende(); }
console.log(`${ok} Prüfungen in Ordnung, ${fehl} fehlgeschlagen`);
process.exit(fehl ? 1 : 0);
