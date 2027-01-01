// Fügt die Teile in js/app/ zu js/app.js zusammen – dem einen Skript, das die Seite lädt.
// Warum eines: Alle Teile laufen so in einem Zug wie früher die eine Datei – keine Antwort aus dem Netz, kein Zeitgeber und kein
// Tipp kommt zwischen zwei Teile (sonst fehlte z. B. eine Funktion, die erst ein späterer Teil bringt), und der Browser holt nur
// ein Skript. Die Teile teilen sich einen Namensraum: Funktionen gelten überall, const/let/var erst ab ihrer Zeile – was beim
// Laden sofort läuft, darf also nur Werte aus früheren Teilen (oder weiter oben im selben Teil) brauchen.
// Aufruf: node pruefung/app.mjs <ziel>   (update.yml schreibt so _site/js/app.js; die Prüfläufe holen den Text über appText())
// Im Projekt liegt js/app.js nicht – nur die Teile.
import { readFileSync, writeFileSync, readdirSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..");

// Reihenfolge im zusammengefügten Skript (zählt: siehe oben); „seiten“ zuletzt – dort startet die Seite und meldet sich bereit
export const TEILE = ["grund", "geraet", "speicher", "dienst", "s4-statistik", "heizung", "datenstand", "licht", "sauger", "termine", "weg",
  "wetter", "s4", "kino", "haushalt", "silvester", "wand", "zuhause", "notizen", "lage", "uebersicht", "homeoffice", "absenkung", "bus", "warnung",
  "musik", "konzert", "musikansicht", "seiten"];

const KOPF = "// Programm der Seite – zusammengefügt aus js/app/ (pruefung/app.mjs). Nicht hier ändern, sondern im jeweiligen Teil.\n";

export function appText(wurzel = WURZEL) {
  const ordner = join(wurzel, "js", "app");
  const da = readdirSync(ordner).filter(f => f.endsWith(".js")).map(f => f.slice(0, -3));
  const fehlt = TEILE.filter(t => !da.includes(t)), fremd = da.filter(t => !TEILE.includes(t));
  if (fehlt.length) throw new Error(`js/app/: Teil fehlt: ${fehlt.join(", ")}`);
  if (fremd.length) throw new Error(`js/app/: Teil nicht in TEILE (pruefung/app.mjs): ${fremd.join(", ")}`);
  return KOPF + TEILE.map(t => readFileSync(join(ordner, t + ".js"), "utf8").replace(/\s*$/, "\n")).join("");
}

const direkt = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && direkt()) {
  const ziel = process.argv[2];
  if (!ziel) { console.error("Aufruf: node pruefung/app.mjs <ziel>"); process.exit(2); }
  const t = appText();
  writeFileSync(ziel, t);
  console.log(`${ziel}: ${TEILE.length} Teile, ${t.split("\n").length - 1} Zeilen`);
}
