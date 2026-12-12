// Syntaxprüfung der Skripte vor dem Veröffentlichen (update.yml, „Seite zusammenstellen“): Ein Skript mit Syntaxfehler legte
// die Wand lahm – Versionsprüfung und nächtliches Neuladen stecken selbst in app.js. Geprüft wird wie im Browser als
// klassisches Skript, übersetzt, aber nicht ausgeführt.
// Aufruf:  node pruefung/syntax.mjs [--seite <index.html>] <Datei …>
//   Jede Datei einzeln; mit --seite zusätzlich alle zusammen, wie sie sich im Browser einen gemeinsamen Namensraum teilen: erst
//   die Skripte aus index.html in ihrer Reihenfolge, dann die übrigen Dateien (von app.js nachgeladen, z. B. lib/qrcode.js).
//   So fällt auch ein doppelt vergebener Name auf (let/const/class in zwei Skripten) – der stoppt im Browser das zweite Skript.
//   Meldet jeden Fehler (in GitHub Actions als Anmerkung) und endet dann mit Status 1.
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Script } from "node:vm";
import { fileURLToPath } from "node:url";

const fehlerAus = (e, datei) => {
  if (!(e instanceof SyntaxError) && e?.name !== "SyntaxError") throw e;
  const z = new RegExp(`${datei.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(\\d+)$`, "m").exec(String(e.stack || "").split("\n")[0]);
  return { zeile: z ? +z[1] : 0, text: e.message };
};

// null = in Ordnung, sonst { zeile, text }
export function syntaxFehler(datei, text = readFileSync(datei, "utf8")) {
  try { new Script(text, { filename: datei }); return null; }
  catch (e) { return fehlerAus(e, datei); }
}

// alle zusammen in einem Namensraum: [{ datei, text }, …] in Ladereihenfolge → null oder { datei, zeile, text }
export function gemeinsamFehler(teile) {
  // „0;“ vorweg: ein "use strict" am Anfang des ersten Skripts gälte sonst für alle (jedes für sich ist oben schon geprüft)
  let quelle = "0;\n", zeile = 2;
  const ab = [];
  for (const t of teile) { ab.push([zeile, t.datei]); quelle += t.text + "\n;\n"; zeile += t.text.split("\n").length + 1; }
  const f = syntaxFehler("<zusammen>", quelle);
  if (!f) return null;
  const [start, datei] = ab.filter(([z]) => z <= f.zeile).pop() || [2, teile[0]?.datei];
  return { datei, zeile: f.zeile - start + 1, text: f.text };
}

// klassische Skripte aus index.html in ihrer Reihenfolge (ohne ?v=…), als Pfade neben der Seite
export function seitenSkripte(seite) {
  return [...readFileSync(seite, "utf8").matchAll(/<script\b([^>]*)>/g)]
    .filter(([, a]) => !/\btype\s*=\s*["']?module/.test(a))
    .map(([, a]) => /\bsrc\s*=\s*"([^"?#]+)/.exec(a)?.[1]).filter(Boolean)
    .map(s => join(dirname(seite), s));
}

const direkt = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };

if (process.argv[1] && direkt()) {
  const args = process.argv.slice(2), i = args.indexOf("--seite");
  const seite = i >= 0 ? args.splice(i, 2)[1] : null;
  const dateien = args;
  const melde = (d, f) => console.log(`::error file=${d.replace(/^_site\//, "")},line=${f.zeile}::Syntaxfehler – ${f.text}. Die Seite wird nicht veröffentlicht, die bisherige Fassung bleibt online.`);
  if (!dateien.length || (i >= 0 && !seite)) { console.log("::error::keine Skripte zum Prüfen angegeben"); process.exit(1); }
  let fehler = 0;
  for (const d of dateien) { const f = syntaxFehler(d); if (f) { fehler++; melde(d, f); } }
  if (seite && !fehler) {
    const reihe = seitenSkripte(seite);
    if (!reihe.length) { console.log(`::error file=${seite}::keine Skripte in der Seite gefunden`); process.exit(1); }
    const fehlt = reihe.filter(r => !dateien.some(d => resolve(d) === resolve(r)));
    if (fehlt.length) { console.log(`::error file=${seite}::Skripte der Seite fehlen in der Liste: ${fehlt.join(", ")}`); process.exit(1); }
    const rest = dateien.filter(d => !reihe.some(r => resolve(r) === resolve(d)));
    const f = gemeinsamFehler([...reihe, ...rest].map(d => ({ datei: d, text: readFileSync(d, "utf8") })));
    if (f) { fehler++; melde(f.datei, { zeile: f.zeile, text: `${f.text} (Name schon in einem anderen Skript der Seite vergeben?)` }); }
  }
  console.log(`${dateien.length} Skripte geprüft${seite ? " (einzeln und zusammen)" : ""}, ${fehler ? fehler + " mit Syntaxfehler" : "alle in Ordnung"}`);
  process.exit(fehler ? 1 : 0);
}
