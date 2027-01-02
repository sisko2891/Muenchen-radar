// Reiter „Haushalt“: Futter und Klo, Aufgaben (Reihenfolge, abhaken, anlegen, ändern, löschen), Notiz, Gäste-WLAN, Besuch, Gerät abmelden – alle Daten erfunden.
// Die Daten kommen vom Lichtdienst (licht/: /kater, /haushalt, /notiz, /wlan); er ist nach seinem Programm nachgestellt und prüft das Passwort wie der echte.
import { HERKUNFT } from "../browser.mjs";
import { datei, dienstAdresse } from "../welt.mjs";

const MIN = 60e3, STD = 3600e3, TAG = 24 * STD;
const L = dienstAdresse("licht");
const LP = "licht-passwort-2";                                    // erfunden
const XSS = '<img src=x onerror="window.__xss=1">';
const sp = v => JSON.stringify(v);                                // so legt die Seite Werte im Speicher des Geräts ab
const fehler = (code, text, extra) => Object.assign(new Error(text), { code, extra });
const bis = async (fn, was) => { for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 10)); } throw new Error("Frist abgelaufen: " + was); };
const kopf = { "access-control-allow-origin": HERKUNFT, "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "Content-Type, X-Castle-Pass, X-Castle-Geraet", "cache-control": "no-store" };
const hid = n => n.toString(16).padStart(12, "0");
const aufgabe = (n, name, tage, zuletzt, o = {}) => ({ id: hid(n), name, tage, wer: "", dran: null, zuletzt, hinweis: "", link: "", ...o });

// Lichtdienst, nachgestellt: Passwort in X-Castle-Pass; /kater liefert Futter, Klo, Notizen, Aufgaben; Änderungen per POST
function licht(o = {}) {
  const d = { aus: false, stoerung: null, s: null, futter: null, klo: null, wlan: null, notizen: [], absender: [], haushalt: [], nr: 100, vorher: {}, erledigt: [], ...o };
  const antwort = (status, json) => ({ status, kopf, json });
  const kater = () => ({ futter: d.futter, klo: d.klo, wlan: !!d.wlan, notizen: d.notizen, absender: d.absender, haushalt: d.haushalt });
  const wege = (pfad, b, a, now) => {
    switch (pfad) {
      case "/status": return { stand: new Date(now).toISOString(), bereiche: [] };
      case "/kater":
        if (a.methode === "GET") return kater();
        if (b.art !== "futter" && b.art !== "klo") throw fehler(400, "Art fehlt");
        if (b.zurueck) d[b.art] = d.vorher[b.art] ?? null; else { d.vorher[b.art] = d[b.art]; d[b.art] = now; }
        return kater();
      case "/wlan": if (!d.wlan) throw fehler(404, "WLAN ist nicht eingerichtet"); return d.wlan;
      case "/notiz": {
        if (b.aktion === "neu") {
          if (typeof b.text !== "string" || !b.text.trim() || b.text.length > 200) throw fehler(400, "Text fehlt");
          if (!/^\p{Lu}$/u.test(b.von || "")) throw fehler(400, "Kürzel fehlt");
          if (d.notizen.length >= 3) throw fehler(409, "Es hängen schon 3 Notizen");
          const id = "n" + (++d.nr); d.notizen.push({ id, text: b.text, von: b.von, t: now, bis: b.bis ?? null, gelesen: null });
          if (!d.absender.includes(b.von)) d.absender.push(b.von);
          return { notizen: d.notizen, absender: d.absender, id };
        }
        if (b.aktion === "zurueck") {                                   // erledigte Notiz wieder aufhängen (5 min lang)
          const w = d.erledigt.find(x => x.id === b.id); if (!w) throw fehler(409, "nichts zum Zurücknehmen");
          d.erledigt = d.erledigt.filter(x => x !== w); d.notizen = [...d.notizen, w].sort((x, y) => x.t - y.t);
          return { notizen: d.notizen, absender: d.absender };
        }
        const n = d.notizen.find(x => x.id === b.id); if (!n) throw fehler(404, "Notiz fehlt");
        if (b.aktion === "gelesen") n.gelesen = now; else if (b.aktion === "erledigt") { d.notizen = d.notizen.filter(x => x !== n); d.erledigt.push(n); } else throw fehler(400, "Aktion unbekannt");
        return { notizen: d.notizen, absender: d.absender };
      }
      case "/haushalt": {
        const pruefe = () => {
          if (typeof b.name !== "string" || !b.name.trim() || [...b.name].length > 60) throw fehler(400, "Name fehlt");
          if (!Number.isInteger(b.tage) || b.tage < 1 || b.tage > 400) throw fehler(400, "Abstand 1–400 Tage");
          if (!["", "du", "sie", "ab"].includes(b.wer)) throw fehler(400, "wer?");
          if (b.link && !/^https:\/\/\S{1,292}$/.test(b.link)) throw fehler(400, "Link ungültig");
          return { name: b.name, tage: b.tage, wer: b.wer, dran: b.wer === "ab" ? (b.dran === "sie" ? "sie" : "du") : null, zuletzt: Number.isFinite(b.zuletzt) ? b.zuletzt : null, hinweis: String(b.hinweis || "").slice(0, 800), link: b.link || "" };
        };
        if (b.aktion === "neu") { if (d.haushalt.length >= 30) throw fehler(409, "Höchstens 30 Aufgaben"); d.haushalt.push({ id: hid(++d.nr), ...pruefe() }); return { haushalt: d.haushalt }; }
        const x = d.haushalt.find(y => y.id === b.id); if (!x) throw fehler(404, "Aufgabe fehlt");
        if (b.aktion === "aendern") Object.assign(x, pruefe());
        else if (b.aktion === "erledigt") { d.vorher[x.id] = { zuletzt: x.zuletzt, dran: x.dran }; x.zuletzt = now; if (x.wer === "ab") x.dran = x.dran === "sie" ? "du" : "sie"; }
        else if (b.aktion === "zurueck") { if (!d.vorher[x.id]) throw fehler(409, "Nichts zurückzunehmen"); Object.assign(x, d.vorher[x.id]); delete d.vorher[x.id]; }
        else if (b.aktion === "loeschen") d.haushalt = d.haushalt.filter(y => y !== x);
        else throw fehler(400, "Aktion unbekannt");
        return { haushalt: d.haushalt };
      }
      default: return undefined;
    }
  };
  d.quelle = [u => u.origin === L, async a => {
    if (d.aus) return "aus";
    if (a.methode === "OPTIONS") return { status: 204, kopf, text: "" };
    const pw = a.kopf["x-castle-pass"] || "";
    let now = 0; try { now = await d.s.jetzt(); } catch {}
    if (!pw) return antwort(401, { error: "Passwort fehlt" });
    if (pw !== LP) return antwort(401, { error: "Passwort falsch", rest: 4 });
    if (d.stoerung) return antwort(d.stoerung[0], d.stoerung[1]);
    let b = {};
    if (a.methode === "POST") { try { b = JSON.parse(a.text) || {}; } catch { b = {}; } }
    try { const r = wege(a.url.pathname, b, a, now); return r === undefined ? antwort(404, { error: "unbekannt" }) : antwort(200, r); }
    catch (e) { if (!Number.isInteger(e.code)) throw e; return antwort(e.code, { error: e.message, ...(e.extra || {}) }); }
  }];
  return d;
}
async function auf(p, d, o = {}) {
  const s = await p.seite({ hash: "haushalt", speicher: { lichtPass: sp(LP) }, ...o, quellen: [datei("licht", { url: L }), d.quelle, ...(o.quellen || [])] });
  d.s = s;
  return s;
}
const gesendet = (s, pfad, methode = "POST") => s.an(L + pfad).filter(a => a.methode === methode && new URL(a.url).pathname === pfad);
const warten = async (s, min) => { for (let i = 0; i < min; i++) { await s.taste("Shift"); await s.zeit(MIN); } };
// Antippen und abwarten, bis nichts mehr in Bewegung ist: Fenster gleiten ins Bild – ein Tipp währenddessen träfe daneben
const still = s => s.js(() => Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => 0))).then(() => 1));
const bilder = s => s.js(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))));   // der Klick folgt der Berührung nicht immer sofort
const tippe = async (s, w) => { await s.tippe(w); await bilder(s); await still(s); await s.ruhe(); };
// Antippen, das sicher ankommt: der Browser verschluckt gelegentlich eine Berührung kurz nach einer anderen (kein Klick) –
// dann noch einmal, aber nur, solange die erwartete Wirkung (fn, in der Seite geprüft) ausbleibt
async function sicher(s, wahl, fn, ...a) {
  for (let i = 0; i < 4; i++) { await tippe(s, wahl); for (let k = 0; k < 40; k++) { if (await s.js(fn, ...a)) return s.ruhe(); await new Promise(r => setTimeout(r, 10)); } }
  throw new Error("Antippen ohne Wirkung: " + wahl);
}
const toast = s => s.js(() => { const e = document.querySelector("#toast"); return e && !e.hidden ? document.querySelector("#toast-t").textContent.replace(/\s+/g, " ") : ""; });
// Zeilen des Kastens „Aufgaben“: Farbe | Name | Unterzeile
const zeilen = s => s.js(() => [...document.querySelectorAll("#hh-l .hh-z")].map(z => [[...z.classList].filter(k => k !== "hh-z").join(""), z.querySelector(".hh-t b").textContent, z.querySelector(".hh-t small").textContent.replace(/\s+/g, " ").trim()].join(" | ")));
const tier = (s, art) => s.js(a => { const b = document.querySelector(`.petb[data-art="${a}"]`); return [b.querySelector("small").textContent, b.classList.contains("due")]; }, art);
const gedrueckt = (s, q) => s.js(q => [...document.querySelectorAll(q + ' button[aria-pressed="true"]')].map(b => b.textContent.replace(/\s+/g, " ").trim()).join(","), q);
const bild = s => s.js(() => {
  const w = innerWidth, raus = [];
  for (const k of document.querySelectorAll('section[data-seite="haushalt"] :is(.box,button,.hh-z)')) { const b = k.getBoundingClientRect(); if (b.width && (b.left < -0.5 || b.right > w + 0.5)) raus.push(k.className || k.id || k.tagName); }
  for (const z of document.querySelectorAll("#hh-l .hh-z")) { const b = z.getBoundingClientRect(); for (const x of z.querySelectorAll("button")) { const c = x.getBoundingClientRect(); if (c.right > b.right + 0.5 || c.left < b.left - 0.5) raus.push("Zeile > " + x.className); } }
  return { quer: document.documentElement.scrollWidth > w || document.body.scrollWidth > w, raus };
});

// für weitere Teile (notizen.mjs): der nachgestellte Lichtdienst
export { licht, L, LP };

export default async function (p) {
  const U = p.UHR;                                   // Mittwoch, 13.1.2027, 10:30 Uhr
  const liste = () => [aufgabe(1, "Bad putzen", 7, U - 10 * TAG), aufgabe(2, "Müll rausbringen", 1, U - 2 * TAG), aufgabe(3, "Pflanzen gießen", 3, U - 3 * TAG, { wer: "ab", dran: "sie" }),
    aufgabe(4, "Altglas wegbringen", 14, null, { hinweis: "Container an der Ecke\nnur werktags " + XSS, link: "https://bilder.example.com/altglas" }), aufgabe(5, "Staub wischen", 7, U - 6 * TAG, { wer: "du" }),
    aufgabe(6, "Fenster putzen", 28, U - 18 * TAG), aufgabe(7, XSS, 91, U - 1 * TAG)];

  // ---------- ohne Licht-Passwort: Hinweis, nichts wird gefragt; „Dieses Gerät“ bleibt
  {
    const d = licht({ haushalt: liste() });
    const s = await auf(p, d, { speicher: {} });
    await s.ruhe();
    p.eq("ohne Licht-Passwort: Hinweis statt Aufgaben, Futter/Klo und Notiz fehlen", [await s.text("#hh-leer"), await s.sichtbar("#haushalt"), await s.sichtbar('.petb[data-art="futter"]'), await s.sichtbar("#nz-neu"), await s.sichtbar("#pill-wlan")],
      ["Aufgaben, Futter und Klo brauchen das Licht-Passwort – unter „Steuern“ → Licht eingeben.", false, false, false, false]);
    p.eq("ohne Licht-Passwort: kein Abruf an den Dienst, „Dieses Gerät“ bleibt bedienbar", [s.an(L).length, await s.sichtbar("#sp-besuch"), await s.sichtbar("#sp-ab")], [0, true, true]);
    // ohne data/sauger.json (hier: 404) kein zweiter Hinweis „kein Saugroboter-Dienst“ – nur der eine oben
    p.eq("ohne Licht-Passwort: genau ein Hinweis auf der Seite, keiner beim Saugroboter", await s.js(() => [[...document.querySelectorAll('section[data-seite="haushalt"] .seite-leer')].filter(e => !e.hidden && e.getClientRects().length).length,
      document.querySelector("#sa-leer").hidden]), [1, true]);
    await s.zu();
  }

  // ---------- Futter und Klo: Alter, fällig ab 24 h, eintragen und zurücknehmen
  {
    const d = licht({ futter: U - 95 * MIN, klo: U - 26 * STD });
    const s = await auf(p, d);
    await s.warte(() => !document.querySelector("#pet").hidden, { was: "Futter und Klo" });
    const a = gesendet(s, "/kater", "GET");
    p.eq("Abruf: GET /kater mit Licht-Passwort und Gerätekennung in Kopfzeilen", [a[0].kopf["x-castle-pass"], /^[0-9a-f]{32}$/.test(a[0].kopf["x-castle-geraet"]), a[0].text], [LP, true, ""]);
    p.eq("das Passwort steht in keiner Adresse und geht nur an den Lichtdienst", s.abrufe.filter(x => x.url.includes(LP) || (x.kopf["x-castle-pass"] && !x.url.startsWith(L + "/"))).length, 0);
    p.eq("Futter vor 1 h 35 (nicht fällig), Klo vor 26 h (fällig)", [await tier(s, "futter"), await tier(s, "klo")], [["1 h 35", false], ["26 h", true]]);
    p.eq("ohne Aufgaben: Hinweis im Kasten, kein Zähler", [await s.text("#hh-l"), await s.text("#hh-zahl")], ["Noch keine Aufgaben – mit „＋ Aufgabe“ anlegen.", ""]);
    await tippe(s, '.petb[data-art="klo"]');
    await bis(() => gesendet(s, "/kater").length > 0, "/kater gesendet"); await s.ruhe();
    p.eq("Klo antippen: POST /kater mit der Art, Anzeige „jetzt“, Meldung mit Uhrzeit", [gesendet(s, "/kater").map(x => x.text), await tier(s, "klo"), await toast(s), await s.sichtbar("#toast-undo")], [['{"art":"klo"}'], ["jetzt", false], "Klo gereinigt um 10:30", true]);
    await tippe(s, '.petb[data-art="klo"]');
    p.eq("zweiter Tipp innerhalb von 3 s sendet nichts", gesendet(s, "/kater").length, 1);
    await tippe(s, "#toast-undo");
    await bis(() => gesendet(s, "/kater").length > 1, "Rückgängig gesendet"); await s.ruhe();
    p.eq("Rückgängig: POST /kater mit zurueck, alter Stand wieder da", [gesendet(s, "/kater")[1].text, await tier(s, "klo")], ['{"art":"klo","zurueck":true}', ["26 h", true]]);
    d.stoerung = [502, { error: "Speicher gerade nicht erreichbar" }];
    await s.zeit(3100);
    await tippe(s, '.petb[data-art="futter"]');
    await s.warte(() => /Nicht gespeichert/.test(document.querySelector("#toast-t").textContent), { was: "Fehlermeldung" });
    p.eq("Eintragen scheitert: Meldung, Anzeige unverändert", [await toast(s), (await tier(s, "futter"))[0]], ["Nicht gespeichert: Speicher gerade nicht erreichbar", "1 h 35"]);
    d.stoerung = null;
    // Zeit vergeht: die Anzeige läuft mit (Abruf alle 2 min), nach 30 h meldet sich der Kater
    d.futter = U - 29 * STD - 50 * MIN;
    await warten(s, 4);
    p.eq("nach 4 min: Futter seit 29 h fällig, noch kein Alarm", [await tier(s, "futter"), await s.sichtbar("#grr")], [["29 h", true], false]);
    await warten(s, 8);
    p.eq("ab 30 h: großer Hinweis mit Knopf", [await s.sichtbar("#grr"), ...(await s.js(() => ["#grr-t", "#grr-s", "#grr-acts"].map(q => document.querySelector(q).textContent)))], [true, "Hunger!", "Seit 30 Stunden kein Futter.", "🍽️ Jetzt gefüttert"]);
    await tippe(s, '#grr-acts button[data-art="futter"]');
    await bis(() => gesendet(s, "/kater").length > 3, "Futter gesendet"); await s.ruhe();
    p.eq("„Jetzt gefüttert“ trägt ein und schließt den Hinweis", [gesendet(s, "/kater").at(-1).text, (await tier(s, "futter"))[0], await s.sichtbar("#grr")], ['{"art":"futter"}', "jetzt", false]);
    await s.zu();
  }

  // ---------- Übersicht: Aufgaben in „Heute“ kurz und in einer Zeile, nichts abgeschnitten; Futter/Klo mit langer Zeit einzeilig
  {
    const d = licht({ haushalt: liste(), futter: U - 125 * MIN, klo: U - 45 * MIN });
    const s = await auf(p, d);
    await tippe(s, '#nav a[data-p="start"]');
    await s.warte(() => document.querySelectorAll("#zeitleiste .e.hh").length === 3, { was: "Aufgaben in „Heute“" });
    p.eq("„Heute“: Aufgaben kurz – ohne „fällig“, „ist dran“ und „Hinweis“", await s.js(() => [...document.querySelectorAll("#zeitleiste .hh-t")].map(e => [...e.children].map(x => x.textContent.replace(/\s+/g, " ").trim()).join(" | "))),
      ["Bad putzen | seit 3 Tagen · jede Woche", "Müll rausbringen | seit gestern · täglich", "Altglas wegbringen | noch nie · alle 2 Wochen ›"]);
    p.eq("„Heute“ an der Wand: Name und Zusatz in einer Zeile", await s.js(() => [...document.querySelectorAll("#zeitleiste .hh-t")].map(e => { const [a, b] = [...e.children].map(x => x.getBoundingClientRect()); return b.top < a.bottom && b.left >= a.right; })), [true, true, true]);
    for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [390, 844], [360, 740]]) { await s.groesse(b, h); await bilder(s);
      p.eq(`Übersicht ${b}×${h}: kein Text in „Heute“, S4-Zeile, Futter/Klo und Robby abgeschnitten, Futter/Klo einzeilig`, await s.js(() => [
        [...document.querySelectorAll("#zeitleiste *, #fokus-kacheln *, #zuhause-pet .pk *, .sa-ki > div")].filter(e => e.clientWidth && getComputedStyle(e).display !== "inline" && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent),
        [...document.querySelectorAll("#zuhause-pet .pk b")].map(e => { const r = document.createRange(); r.selectNodeContents(e); return [e.textContent, r.getClientRects().length]; })]), [[], [["vor 2 h 05", 1], ["vor 45 min", 1]]]); }
    await s.zu();
  }

  // ---------- Aufgaben: Reihenfolge, Texte, abhaken, Hinweisfenster
  {
    const d = licht({ haushalt: liste(), futter: U - STD, klo: U - STD });
    const s = await auf(p, d);
    await s.warte(() => document.querySelectorAll("#hh-l .hh-z").length === 7, { was: "Aufgaben" });
    p.eq("Aufgaben: Überfälliges zuerst, dann heute, dann nach Rest; bei Gleichstand nach Name", await zeilen(s), [
      "ba | Bad putzen | seit 3 Tagen fällig · jede Woche", "ba | Müll rausbringen | seit gestern fällig · täglich", "wa | Altglas wegbringen | noch nie erledigt · alle 2 Wochen · Hinweis ›",
      "wa | Pflanzen gießen | heute fällig · sie ist dran", " | Staub wischen | morgen fällig · du ist dran", " | Fenster putzen | in 10 Tagen · alle 4 Wochen", " | " + XSS + " | am Di 13.04. · alle 3 Monate"]);
    p.eq("Zähler im Kopf; ohne PIN-Daten keine Namen (nur das Symbol)", [await s.text("#hh-zahl"), await s.js(() => document.querySelectorAll("#hh-l .wn").length)], ["4 fällig", 0]);
    p.eq("Aufgabenname wird als Text gezeigt, nicht ausgeführt", await s.js(() => [window.__xss === undefined, document.querySelectorAll("#hh-l img").length]), [true, 0]);
    for (const [b, h] of [[1180, 820], [1024, 768], [820, 1180], [390, 844]]) { await s.groesse(b, h); p.eq(`Format ${b}×${h}: nichts ragt aus dem Bild`, await bild(s), { quer: false, raus: [] }); }
    await s.groesse(1180, 820);

    // abhaken (abwechselnd: danach ist der andere dran), Rückgängig
    await tippe(s, `#hh-l [data-hh-ok="${hid(3)}"]`);
    await bis(() => gesendet(s, "/haushalt").length > 0, "/haushalt gesendet"); await s.ruhe();
    p.eq("✓: POST /haushalt „erledigt“ mit der Kennung, Meldung mit Rückgängig", [gesendet(s, "/haushalt").map(x => x.text), await toast(s), await s.sichtbar("#toast-undo")], [[`{"aktion":"erledigt","id":"${hid(3)}"}`], "„Pflanzen gießen“ erledigt", true]);
    p.eq("erledigt: rückt nach hinten, Zähler sinkt", [(await zeilen(s)).findIndex(z => z.includes("Pflanzen")), (await zeilen(s))[4], await s.text("#hh-zahl"), d.haushalt[2].dran], [4, " | Pflanzen gießen | in 3 Tagen · du ist dran", "3 fällig", "du"]);
    await tippe(s, `#hh-l [data-hh-ok="${hid(3)}"]`);
    p.eq("zweiter Tipp innerhalb von 3 s sendet nichts", gesendet(s, "/haushalt").length, 1);
    await tippe(s, "#toast-undo");
    await bis(() => gesendet(s, "/haushalt").length > 1, "Rückgängig gesendet"); await s.ruhe();
    p.eq("Rückgängig: POST „zurueck“, Aufgabe wieder heute fällig", [gesendet(s, "/haushalt")[1].text, (await zeilen(s))[3], await s.text("#hh-zahl")], [`{"aktion":"zurueck","id":"${hid(3)}"}`, "wa | Pflanzen gießen | heute fällig · sie ist dran", "4 fällig"]);
    d.stoerung = [502, { error: "Speicher gerade nicht erreichbar" }];
    await s.zeit(3100);
    await tippe(s, `#hh-l [data-hh-ok="${hid(1)}"]`);
    await s.warte(() => /Nicht gespeichert/.test(document.querySelector("#toast-t").textContent), { was: "Fehlermeldung" });
    p.eq("Abhaken scheitert: Meldung, Aufgabe bleibt fällig", [await toast(s), (await zeilen(s))[0]], ["Nicht gespeichert: Speicher gerade nicht erreichbar", "ba | Bad putzen | seit 3 Tagen fällig · jede Woche"]);
    d.stoerung = null;

    // Hinweisfenster: Stand, Hinweistext (wörtlich), Link sicher
    await tippe(s, `#hh-l [data-hh-info="${hid(4)}"]`);
    p.eq("Zeile antippen: Fenster mit Stand, Hinweis und Link", await s.js(() => { const l = document.querySelector("#hh-info-l"); return [document.querySelector("#hh-info").hidden, document.querySelector("#hh-info-t").textContent, document.querySelector("#hh-info-s").textContent, document.querySelector("#hh-info-h").textContent, l.getAttribute("href"), l.target, l.rel, document.querySelector("#hh-info-lh").textContent, document.querySelectorAll("#hh-info img").length]; }),
      [false, "Altglas wegbringen", "noch nie erledigt · alle 2 Wochen", "Container an der Ecke\nnur werktags " + XSS, "https://bilder.example.com/altglas", "_blank", "noopener noreferrer", "(bilder.example.com)", 0]);
    await s.zeit(3100);
    await tippe(s, "#hh-info-ok");
    await bis(() => gesendet(s, "/haushalt").filter(x => x.text.includes(hid(4))).length > 0, "erledigt gesendet"); await s.ruhe();
    p.eq("„✓ Erledigt“ im Fenster: hakt ab und schließt", [gesendet(s, "/haushalt").at(-1).text, await s.sichtbar("#hh-info"), (await zeilen(s)).at(-2)], [`{"aktion":"erledigt","id":"${hid(4)}"}`, false, " | Altglas wegbringen | in 14 Tagen · alle 2 Wochen · Hinweis ›"]);
    await tippe(s, `#hh-l [data-hh-info="${hid(6)}"]`);
    p.eq("Fenster ohne Hinweis und Link: beides ausgeblendet, „zuletzt“ genannt", [await s.text("#hh-info-s"), await s.sichtbar("#hh-info-h"), await s.sichtbar("#hh-info-l")], ["in 10 Tagen · alle 4 Wochen · zuletzt Sa 26.12.", false, false]);
    await tippe(s, "#hh-info-zu");
    p.eq("„Schließen“ schließt das Fenster", await s.sichtbar("#hh-info"), false);
    // Tageswechsel: die Fälligkeit rechnet nach Berliner Tagen
    const n = gesendet(s, "/kater", "GET").length;
    await warten(s, 4);
    p.eq("alle 2 min neuer Abruf von /kater", gesendet(s, "/kater", "GET").length - n, 2);
    await s.zu();
    const s2 = await auf(p, d, { uhr: Date.UTC(2027, 0, 13, 22, 59) });          // 23:59 Uhr in Berlin
    await s2.warte(() => document.querySelectorAll("#hh-l .hh-z").length === 7, { was: "Aufgaben" });
    p.eq("23:59 Uhr: Staub wischen noch „morgen fällig“", (await zeilen(s2)).find(z => z.includes("Staub")), " | Staub wischen | morgen fällig · du ist dran");
    await warten(s2, 2);
    p.eq("nach Mitternacht: „heute fällig“", (await zeilen(s2)).find(z => z.includes("Staub")), "wa | Staub wischen | heute fällig · du ist dran");
    await s2.zu();
  }

  // ---------- Aufgabe anlegen, ändern, löschen – mit Prüfung der Eingaben
  {
    const d = licht({ haushalt: [aufgabe(1, "Bad putzen", 7, U - 10 * TAG)], futter: U - STD, klo: U - STD });
    const s = await auf(p, d);
    await s.warte(() => document.querySelectorAll("#hh-l .hh-z").length === 1, { was: "Aufgaben" });
    await tippe(s, "#hh-neu");
    p.eq("„＋ Aufgabe“: leeres Fenster, Vorgabe jede Woche / egal / zuletzt heute, kein „Löschen“", [await s.text("#hh-ed-t"), await s.js(() => document.querySelector("#hh-name").value + "|" + document.querySelector("#hh-tage").value), await gedrueckt(s, "#hh-tage-ch"), await gedrueckt(s, "#hh-wer-ch"), await gedrueckt(s, "#hh-zul-ch"), await s.sichtbar("#hh-ed-weg"), await s.sichtbar("#hh-dran-ch")],
      ["Neue Aufgabe", "|7", "jede Woche", "egal", "heute", false, false]);
    await sicher(s, "#hh-ed-ok", () => document.querySelector("#hh-ed-err").textContent !== "");
    p.eq("ohne Namen: Hinweis, nichts gesendet", [await s.text("#hh-ed-err"), gesendet(s, "/haushalt").length], ["Bitte eintragen, was zu tun ist.", 0]);
    await s.schreibe("#hh-name", "  Bettwäsche   wechseln " + XSS);
    await s.schreibe("#hh-tage", "0");
    await sicher(s, "#hh-ed-ok", () => /Abstand/.test(document.querySelector("#hh-ed-err").textContent));
    p.eq("Abstand 0: abgelehnt", [await s.text("#hh-ed-err"), gesendet(s, "/haushalt").length], ["Abstand: 1 bis 400 Tage.", 0]);
    await s.schreibe("#hh-tage", "401");
    await tippe(s, "#hh-ed-ok");
    p.eq("Abstand 401: abgelehnt", [await s.text("#hh-ed-err"), gesendet(s, "/haushalt").length], ["Abstand: 1 bis 400 Tage.", 0]);
    await s.schreibe("#hh-tage", "400");
    await s.schreibe("#hh-link", "http://bilder.example.com/x");
    await sicher(s, "#hh-ed-ok", () => /Link/.test(document.querySelector("#hh-ed-err").textContent));
    p.eq("Link ohne https: abgelehnt", [await s.text("#hh-ed-err"), gesendet(s, "/haushalt").length], ["Der Link muss mit https:// beginnen.", 0]);
    await s.schreibe("#hh-link", "https://bilder.example.com/bett");
    await s.schreibe("#hh-hinweis", "Bezüge im Schrank oben");
    await tippe(s, '#hh-wer-ch [data-hh-wert="ab"]');
    p.eq("„abwechselnd“: Auswahl, wer beginnt (ohne PIN-Daten neutral „Du“/„Sie“, davor das vorgelesene Kürzel)", [await s.sichtbar("#hh-dran-ch"), await s.js(() => [...document.querySelectorAll("#hh-dran-ch button")].map(b => b.textContent.trim()).join(","))], [true, "duDu,sieSie"]);
    await tippe(s, '#hh-dran-ch [data-hh-wert="sie"]');
    await tippe(s, '#hh-zul-ch [data-hh-wert="nie"]');
    await sicher(s, "#hh-ed-ok", () => document.querySelector("#hh-ed").hidden);
    p.eq("Speichern: POST /haushalt „neu“ mit allen Feldern (Name bereinigt, Grenze 400 Tage gilt)", JSON.parse(gesendet(s, "/haushalt")[0].text),
      { aktion: "neu", name: "Bettwäsche wechseln " + XSS, tage: 400, wer: "ab", dran: "sie", zuletzt: null, hinweis: "Bezüge im Schrank oben", link: "https://bilder.example.com/bett" });
    p.eq("angelegt: Fenster zu, Meldung, Zeile da (noch nie erledigt = heute fällig)", [await s.sichtbar("#hh-ed"), await toast(s), (await zeilen(s))[1], await s.js(() => window.__xss === undefined && !document.querySelector("#hh-l img, #toast img"))],
      [false, "„Bettwäsche wechseln " + XSS + "“ angelegt", "wa | Bettwäsche wechseln " + XSS + " | noch nie erledigt · sie ist dran · Hinweis ›", true]);

    // ändern über das Hinweisfenster
    await tippe(s, `#hh-l [data-hh-info="${hid(1)}"]`);
    p.eq("Fenster offen: die Meldung „angelegt“ (noch keine 10 s alt) liegt nicht darüber", [await s.sichtbar("#hh-info"), await s.sichtbar("#toast")], [true, false]);
    await s.zeit(10100);                                               // Meldung abgelaufen, damit spätere Meldungen eindeutig sind
    await tippe(s, "#hh-info-ed");
    p.eq("„Ändern“: Fenster mit den Werten der Aufgabe und „Löschen“", [await s.text("#hh-ed-t"), await s.js(() => document.querySelector("#hh-name").value + "|" + document.querySelector("#hh-tage").value + "|" + document.querySelector("#hh-zul").value), await gedrueckt(s, "#hh-wer-ch"), await s.sichtbar("#hh-ed-weg"), await s.sichtbar("#hh-info")],
      ["Aufgabe ändern", "Bad putzen|7|2027-01-03", "egal", true, false]);
    await s.schreibe("#hh-name", "Bad gründlich putzen");
    await tippe(s, '#hh-tage-ch [data-hh-wert="14"]');
    await tippe(s, '#hh-wer-ch [data-hh-wert="du"]');
    await tippe(s, '#hh-zul-ch [data-hh-wert="gestern"]');
    d.stoerung = [502, { error: "Speicher gerade nicht erreichbar" }];
    await sicher(s, "#hh-ed-ok", () => /Nicht gespeichert/.test(document.querySelector("#hh-ed-err").textContent));
    p.eq("Speichern scheitert: Fenster bleibt mit Meldung, Liste unverändert", [await s.text("#hh-ed-err"), await s.sichtbar("#hh-ed"), (await zeilen(s))[0], await s.js(() => document.querySelector("#hh-ed-ok").disabled)], ["Nicht gespeichert: Speicher gerade nicht erreichbar", true, "ba | Bad putzen | seit 3 Tagen fällig · jede Woche", false]);
    d.stoerung = null;
    await sicher(s, "#hh-ed-ok", () => document.querySelector("#hh-ed").hidden);
    p.eq("Ändern: POST „aendern“ mit Kennung; „gestern“ = gestern 12 Uhr", JSON.parse(gesendet(s, "/haushalt").at(-1).text), { aktion: "aendern", id: hid(1), name: "Bad gründlich putzen", tage: 14, wer: "du", dran: null, zuletzt: Date.UTC(2027, 0, 12, 11), hinweis: "", link: "" });
    p.eq("geändert: Meldung und neue Zeile", [await toast(s), (await zeilen(s)).at(-1)], ["Aufgabe geändert", " | Bad gründlich putzen | in 13 Tagen · du ist dran"]);
    // Abbrechen sendet nichts
    await s.zeit(10100);
    const n = gesendet(s, "/haushalt").length;
    await tippe(s, `#hh-l [data-hh-info="${hid(1)}"]`); await tippe(s, "#hh-info-ed");
    await s.schreibe("#hh-name", "verworfen");
    await tippe(s, "#hh-ed-ab");
    p.eq("„Abbrechen“: Fenster zu, nichts gesendet", [await s.sichtbar("#hh-ed"), gesendet(s, "/haushalt").length - n], [false, 0]);
    // löschen: erst Nachfrage
    await tippe(s, `#hh-l [data-hh-info="${hid(1)}"]`); await tippe(s, "#hh-info-ed");
    await tippe(s, "#hh-ed-weg");
    p.eq("„Löschen“ fragt erst nach", [await s.text("#hh-ed-weg"), gesendet(s, "/haushalt").length - n], ["Wirklich?", 0]);
    await tippe(s, "#hh-ed-weg");
    await s.warte(() => document.querySelector("#hh-ed").hidden, { was: "gelöscht" });
    p.eq("zweiter Tipp löscht: POST „loeschen“, Meldung, Zeile weg", [gesendet(s, "/haushalt").at(-1).text, await toast(s), (await zeilen(s)).length], [`{"aktion":"loeschen","id":"${hid(1)}"}`, "„Bad gründlich putzen“ gelöscht", 1]);
    // Obergrenze: bei 30 Aufgaben kein „＋ Aufgabe“ mehr
    d.haushalt = Array.from({ length: 30 }, (_, i) => aufgabe(200 + i, "Aufgabe " + String(i + 1).padStart(2, "0"), 7, U - TAG));
    await warten(s, 2);
    p.eq("30 Aufgaben: alle gezeigt, „＋ Aufgabe“ ausgeblendet", [(await zeilen(s)).length, await s.sichtbar("#hh-neu")], [30, false]);
    await s.zu();
  }

  // ---------- Notiz schreiben und lesen, Gäste-WLAN
  {
    const d = licht({ futter: U - STD, klo: U - STD, wlan: { ssid: "Gast;Netz " + XSS, pass: "gast-passwort-3", typ: "WPA" }, notizen: [{ id: "n1", text: "Paket beim Nachbarn " + XSS, von: "K", t: U - 20 * MIN, bis: null, gelesen: null }], absender: ["K"] });
    const s = await auf(p, d);
    await s.warte(() => !!document.querySelector("#nz .nz-band"), { was: "Band der Notiz" });
    p.eq("neue Notiz: Band mit Text (wörtlich) und Absender", await s.js(() => [document.querySelector("#nz .nz-text").textContent, document.querySelector("#nz .nz-nw").textContent.replace(/\s+/g, " "), document.querySelectorAll("#nz img").length, window.__xss === undefined]), ["Paket beim Nachbarn " + XSS, "von K · heute 10:10", 0, true]);
    await tippe(s, '#nz .nz-band [data-a="gelesen"]');
    await bis(() => gesendet(s, "/notiz").length > 0, "/notiz gesendet"); await s.ruhe();
    p.eq("„Gelesen“: POST /notiz mit Aktion und Kennung", gesendet(s, "/notiz").map(x => x.text), ['{"aktion":"gelesen","id":"n1"}']);
    await s.warte(() => !document.querySelector("#nz .nz-band"), { was: "Band weg" });
    // schreiben
    await tippe(s, "#nz-neu");
    await tippe(s, "#nz-s-los");
    p.eq("leere Notiz: Hinweis, nichts gesendet", [await s.text("#nz-s-info"), gesendet(s, "/notiz").length], ["Bitte erst etwas schreiben.", 1]);
    await s.schreibe("#nz-s-text", "Bin  beim Zahnarzt,\nzurück um drei");
    await tippe(s, "#nz-s-los");
    p.eq("ohne Absender: Hinweis, nichts gesendet", [await s.text("#nz-s-info"), gesendet(s, "/notiz").length], ["Bitte antippen, wer schreibt – oder ein neues Kürzel eintragen.", 1]);
    await s.schreibe("#nz-s-kz", "A");
    await tippe(s, '#nz-s-gilt [data-g="heute"]');
    await tippe(s, "#nz-s-los");
    await bis(() => gesendet(s, "/notiz").length > 1, "Notiz gesendet"); await s.ruhe();
    p.eq("Notiz „heute“: POST /notiz „neu“ mit Text (Leerraum bereinigt), Kürzel und Ende um Mitternacht (Berlin)", JSON.parse(gesendet(s, "/notiz")[1].text), { aktion: "neu", text: "Bin beim Zahnarzt, zurück um drei", von: "A", bis: Date.UTC(2027, 0, 13, 23) });
    p.eq("gesendet: Fenster zu, Meldung", [await s.sichtbar("#nz-schreib"), await toast(s)], [false, "Notiz hängt an der Wand"]);
    // WLAN: Zugangsdaten erst beim Antippen, Passwort erst nach „zeigen“
    p.eq("vor dem Antippen wurde /wlan nicht abgefragt", gesendet(s, "/wlan", "GET").length, 0);
    const vor = s.abrufe.length;
    await tippe(s, "#pill-wlan");
    await s.warte(() => !document.querySelector("#wlan").hidden, { was: "WLAN-Fenster" }); await still(s);
    p.eq("Gäste-WLAN: GET /wlan mit Passwort in der Kopfzeile; QR-Code, Name wörtlich, Passwort verdeckt", [gesendet(s, "/wlan", "GET").map(x => x.kopf["x-castle-pass"]), await s.js(() => !!document.querySelector("#wlan-qr svg path")), await s.text("#wlan-name"), await s.sichtbar("#wlan-pw"), await s.js(() => document.querySelectorAll("#wlan img").length)],
      [[LP], true, "Gast;Netz " + XSS, false, 0]);
    p.eq("der QR-Code entsteht im Browser: Name und Passwort gehen an keinen anderen Rechner", s.abrufe.slice(vor).filter(x => !x.url.startsWith(HERKUNFT) && !x.url.startsWith(L + "/") && /gast|passwort|\bqr/i.test(x.url + x.text)).map(x => x.url), []);
    await tippe(s, "#wlan-zeig");
    p.eq("„zeigen“ deckt das Passwort auf", [await s.sichtbar("#wlan-pw"), await s.text("#wlan-pw")], [true, "gast-passwort-3"]);
    await s.zeit(3 * MIN + 1000);
    p.eq("nach 3 min schließt das Fenster von selbst, Zugangsdaten aus der Seite entfernt", [await s.sichtbar("#wlan"), await s.js(() => document.querySelector("#wlan-pw").textContent + document.querySelector("#wlan-name").textContent + document.querySelector("#wlan-qr").innerHTML)], [false, ""]);
    p.eq("die WLAN-Zugangsdaten bleiben nicht auf dem Gerät", await s.js(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes("gast-passwort")), false);
    d.wlan = null; d.stoerung = null;
    await s.zu();
  }

  // ---------- Notiz-Schreibfenster: leer stehen gelassen schließt es nach 5 min (Rücksprung zur Übersicht); mit Text bleibt es
  for (const text of ["", "Bin gleich zurück"]) {
    const d = licht({ haushalt: liste() });
    const s = await auf(p, d);
    await s.warte(() => document.querySelectorAll("#hh-l .hh-z").length === 7, { was: "Aufgaben" });
    await tippe(s, "#nz-neu");
    if (text) await s.schreibe("#nz-s-text", text);
    for (let i = 0; i < 6; i++) await s.zeit(MIN);
    await s.ruhe();
    p.eq(text ? "Notiz mit Text: Fenster bleibt nach 6 min offen, Seite bleibt" : "leeres Notiz-Fenster: nach 5 min zu, zurück zur Übersicht",
      [await s.sichtbar("#nz-schreib"), await s.js(() => document.documentElement.dataset.seite), gesendet(s, "/notiz").length], text ? [true, "haushalt", 0] : [false, "start", 0]);
    await s.zu();
  }

  // ---------- Aufgaben per Link: derselbe Name doppelt im Link (Groß/klein) wird nur einmal angelegt
  {
    const d = licht({ haushalt: liste() });
    const b64 = Buffer.from(JSON.stringify([{ name: "Balkon fegen", tage: 7 }, { name: "balkon fegen", tage: 14 }, { name: "Bad putzen", tage: 7 }])).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const s = await auf(p, d, { hash: "haushalt=" + b64 });
    await s.warte(() => !document.querySelector("#sa-frage").hidden, { was: "Rückfrage" });
    p.eq("Link mit doppeltem Namen: Rückfrage nennt die Aufgabe einmal (vorhandene bleibt außen vor)", [await s.text("#sa-frage-t"), (await s.text("#sa-frage-h")).split("Balkon").length - 1], ["Aufgabe übernehmen?", 1]);
    await s.zeit(1000);
    await tippe(s, "#sa-frage-ja");
    await bis(() => gesendet(s, "/haushalt").length > 0, "Aufgabe gesendet"); await s.zeit(2000); await s.ruhe();
    p.eq("… genau eine neue Aufgabe gesendet", gesendet(s, "/haushalt").map(x => [JSON.parse(x.text).aktion, JSON.parse(x.text).name]), [["neu", "Balkon fegen"]]);
    await s.zu();
  }

  // ---------- Störungen: falsches Passwort, Ausfall; Besuchsmodus; Gerät abmelden
  {
    const d = licht({ haushalt: liste(), futter: U - STD, klo: U - STD });
    const s = await auf(p, d);
    await s.warte(() => document.querySelectorAll("#hh-l .hh-z").length === 7, { was: "Aufgaben" });
    d.aus = true;
    await warten(s, 2);
    p.eq("Dienst fällt aus: der letzte Stand bleibt stehen", [(await zeilen(s)).length, await s.sichtbar('.petb[data-art="futter"]')], [7, true]);
    d.aus = false; d.stoerung = [401, { error: "Passwort falsch", rest: 4 }];
    await warten(s, 2);
    p.eq("Passwort inzwischen falsch (401): Aufgaben, Futter/Klo und Notiz verschwinden", [await s.sichtbar("#haushalt"), await s.sichtbar('.petb[data-art="futter"]'), await s.sichtbar("#nz-neu")], [false, false, false]);
    await s.zu();
  }
  {
    const d = licht({ haushalt: liste(), futter: U - STD, klo: U - STD });
    const s = await auf(p, d);
    await s.warte(() => document.querySelectorAll("#hh-l .hh-z").length === 7, { was: "Aufgaben" });
    await tippe(s, "#sp-besuch");
    await s.warte(() => document.querySelector("#sp-besuch").getAttribute("aria-pressed") === "true", { was: "Besuchsmodus an" });
    p.eq("„Besuch“: ein Tipp schaltet ein (auf dem Gerät gemerkt), Aufgaben und Futter/Klo bleiben sichtbar und neutral", [await s.js(() => localStorage.getItem("besuch")), (await zeilen(s)).length, await s.sichtbar('.petb[data-art="futter"]'), await s.js(() => document.querySelectorAll("#hh-l .wn").length)], ["true", 7, true, 0]);
    await tippe(s, "#sp-besuch");
    p.eq("Besuch beenden verlangt die PIN (kein Ausschalten mit einem Tipp)", [await s.js(() => localStorage.getItem("besuch")), await s.js(() => document.querySelector("#sp-besuch").getAttribute("aria-pressed"))], ["true", "true"]);
    await s.zu();
  }
  {
    const d = licht({ haushalt: liste(), futter: U - STD, klo: U - STD });
    const s = await auf(p, d);
    await s.warte(() => document.querySelectorAll("#hh-l .hh-z").length === 7, { was: "Aufgaben" });
    await tippe(s, "#sp-ab");
    p.eq("„Gerät abmelden“ fragt erst nach, Passwort noch da", [await s.js(() => document.querySelector("#sp-ab").classList.contains("sicher")), await s.js(() => localStorage.getItem("lichtPass") !== null)], [true, true]);
    await s.zeit(1000);
    await s.tippe("#sp-ab").catch(() => 0);                            // die Seite lädt danach neu – Abfragen währenddessen scheitern, deshalb wiederholen
    let weg = false;
    await bis(() => { s.js(() => localStorage.getItem("lichtPass") === null && document.readyState === "complete").then(v => { weg = v; }, () => 0); return weg; }, "abgemeldet");
    await s.ruhe();
    p.eq("abgemeldet: Licht-Passwort vom Gerät entfernt, Aufgaben und Futter/Klo weg", [await s.js(() => localStorage.getItem("lichtPass")), await s.sichtbar("#haushalt"), await s.sichtbar('.petb[data-art="futter"]')], [null, false, false]);
    await s.zu();
  }
}
