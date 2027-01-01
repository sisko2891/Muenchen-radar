// Prüft das Silvesterfeuerwerk (js/feuerwerk.js, app/silvester.js): Zeitfenster und Orte der Salute, Texte und Countdown, Bühne (kommt nach 2 min Ruhe,
// um Mitternacht schneller, statt der schwarzen Nachtanzeige; macht vor einem Dienst Platz; bleibt nach dem Neuladen), Tippen (Rakete bzw. normale
// Ansicht, nie ein Knopf darunter), Ausschalten, Übersicht und Handy, Vorschau, ohne WebGL und bei „weniger Bewegung“. Alle Daten erfunden.
// Der Ablauf wird mit nachgestelltem WebGL geprüft (auf jedem Rechner gleich), gezeichnet wird am Ende einmal echt.
import { readFileSync } from "node:fs";
import { BASIS } from "../browser.mjs";
import { speicher, dienste, angemeldet, REGELN, FRUEH } from "./dienst.mjs";

const SEK = 1e3, MIN = 60e3, STD = 3600e3, M = Date.UTC(2026, 11, 31, 23);   // Mitternacht in Berlin: 1.1.2027, 0:00 Uhr
const am = (h, m = 0, s = 0) => M + (h > 12 ? h - 24 : h) * STD + m * MIN + s * SEK;   // Uhrzeit in dieser Nacht
const NACHTS = { regeln: REGELN };   // Nachtanzeige 22:15 bis 6:45 Uhr (auch ohne PIN)
const GL = () => { const echt = HTMLCanvasElement.prototype.getContext;
  const gl = () => new Proxy({}, { get: (_, k) => typeof k !== "string" ? undefined : /^[A-Z0-9_]+$/.test(k) ? k
    : k === "getShaderParameter" ? () => true : k === "getProgramParameter" ? (_p, w) => w === "LINK_STATUS" ? true : 0 : k === "getExtension" ? () => null : () => ({}) });
  HTMLCanvasElement.prototype.getContext = function (art, ...r) { return art === "webgl" ? this.__gl = this.__gl || gl() : echt.call(this, art, ...r); }; };
const OHNE_GL = () => { const echt = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (art, ...r) { return /webgl/.test(art) ? null : echt.call(this, art, ...r); }; };
// was zu sehen ist: Ansicht und Feuerwerk (gross: ganzer Schirm · klein: Übersicht · ruht: Leinwand steht bereit)
const bild = s => s.js(() => { const R = document.documentElement, fw = document.querySelector("#pano .fw");
  return `${document.querySelector("#night").hidden ? seite === "start" ? "Übersicht" : seite : R.classList.contains("fest") ? "Bühne" : "Nachtanzeige"}, ${!fw ? "kein" : !feuerwerk.laeuft ? "ruhendes" : fw.classList.contains("gross") ? "großes" : "kleines"} Feuerwerk`; });
const BUEHNE = "Bühne, großes Feuerwerk", UEBERSICHT = "Übersicht, kleines Feuerwerk", OHNE = "Übersicht, kein Feuerwerk";
const texte = s => s.js(() => ["#sv-l", "#sv-h", "#sv-s"].map(x => document.querySelector(x).textContent));
const raketen = s => s.js(() => feuerwerk.stand.getippt);
const tipp = async (s, x, y) => { await s.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await s.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await s.ruhe(30); };
const uhrTippen = async s => { const [x, y] = await s.js(() => { const r = document.querySelector("#nt-clock").getBoundingClientRect(); return [r.left + 50, r.top + r.height / 2]; }); await tipp(s, x, y); };

export default async function (p) {
  const auf = (uhr, o = {}) => p.seite({ uhr, vorher: GL, ...o, speicher: { ...NACHTS, ...(o.speicher || {}) } });
  const buehne = async (uhr, o) => { const s = await auf(uhr - 131 * SEK, o); await s.zeit(131 * SEK); return s; };   // nach gut 2 min ohne Bedienung

  // ---------- Zeiten, Orte und Texte (Funktionen für sich) ----------
  {
    const s = await auf(am(16, 30));
    p.eq("Fenster: jedes Jahr 31.12., 17:00 bis 1.1., 7:20 Uhr (Berlin)", await s.js(() => { const F = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Berlin" });
      return [2026, 2027, 2028, 2031].map(j => { const m = feuerwerk.mitternacht(Date.UTC(j, 11, 31, 20)), l = [];
        for (let t = m - 12 * 36e5, war = false; t < m + 12 * 36e5; t += 1e3) { const an = feuerwerk.fenster(t); if (an !== war) l.push(F.format(t)); war = an; }
        return [feuerwerk.jahr(m - 1), feuerwerk.jahr(m + 1), ...l].join(" · "); }); }),
    [27, 28, 29, 32].map(j => `20${j} · 20${j} · 31.12.${j - 1}, 17:00:00 · 01.01.${j}, 07:20:00`));
    // Jeder Ort des Saluts hat dann wirklich Mitternacht (Zeitzonen des Rechners)
    const ZONE = { Singapur: "Asia/Singapore", Bangkok: "Asia/Bangkok", Dhaka: "Asia/Dhaka", Malediven: "Indian/Maldives", Dubai: "Asia/Dubai", Istanbul: "Europe/Istanbul", Athen: "Europe/Athens", "München": "Europe/Berlin",
      London: "Europe/London", Azoren: "Atlantic/Azores", "Grönland": "America/Nuuk", "Rio de Janeiro": "America/Sao_Paulo", "Puerto Rico": "America/Puerto_Rico", "New York": "America/New_York", Chicago: "America/Chicago" };
    const orte = await s.js(() => feuerwerk.ORTE.map(o => [o[0], o[1]]));
    p.eq("Salute: jede volle Stunde von 17 bis 7 Uhr, am Ort beginnt gerade 2027", orte.map(([h, n]) => `${h} ${new Date(M + h * STD).toLocaleString("de-DE", { timeZone: ZONE[n] || "UTC" })}`),
      Array.from({ length: 15 }, (_, i) => `${i - 7} 1.1.2027, 00:00:00`));
    const bei = (...z) => s.js(l => l.map(t => { const x = svText(t); return [x.l, x.h.replace(/<\/?b>/g, "*"), x.s, x.zahl].join(" | "); }), z);
    p.eq("Texte: Salut 90 s lang, danach der nächste Ort mit Minuten", await bei(am(17), am(17, 1, 29), am(17, 1, 30), am(20, 37), am(22, 59, 1)), [
      "Jetzt | Frohes neues Jahr, *Singapur* | dort beginnt gerade 2027 | 0", "Jetzt | Frohes neues Jahr, *Singapur* | dort beginnt gerade 2027 | 0", "Als Nächstes | Bangkok: 2027 in *59 min* | danach Dhaka, Malediven, Dubai | 0",
      "Als Nächstes | Dubai: 2027 in *23 min* | danach Istanbul, Athen, München | 0", "Als Nächstes | Athen: 2027 in *59 s* | danach München, London, Azoren | 0"]);
    p.eq("Texte: Countdown bis Mitternacht, dann groß das neue Jahr", await bei(am(23, 59), am(23, 59, 49), am(23, 59, 50), am(23, 59, 59), am(0), am(0, 0, 6), am(0, 0, 7), am(0, 29, 59), am(0, 30)), [
      "Als Nächstes | München: 2027 in *60 s* | danach London, Azoren, Grönland | 0", "Als Nächstes | München: 2027 in *11 s* | danach London, Azoren, Grönland | 0", "Als Nächstes | München: 2027 in *10 s* | danach London, Azoren, Grönland | 10",
      "Als Nächstes | München: 2027 in *1 s* | danach London, Azoren, Grönland | 1", "2027 | Frohes neues Jahr |  | 2027", "2027 | Frohes neues Jahr |  | 2027", "2027 | Frohes neues Jahr |  | 0", "2027 | Frohes neues Jahr |  | 0",
      "Als Nächstes | London: 2027 in *30 min* | danach Azoren, Grönland, Rio de Janeiro | 0"]);
    p.eq("Texte: am Morgen", await bei(am(6, 1), am(6, 10), am(7, 0, 30), am(7, 2)), ["Jetzt | Frohes neues Jahr, *New York* | dort beginnt gerade 2027 | 0", "Als Nächstes | Chicago: 2027 in *50 min* |  | 0",
      "Jetzt | Frohes neues Jahr, *Chicago* | dort beginnt gerade 2027 | 0", "2027 | Frohes neues Jahr |  | 0"]);
    // „bis“ nennt genau den nächsten Wechsel: dazwischen ändert sich nichts, danach steht etwas anderes da
    p.eq("Texte: der Zeitgeber trifft jeden Wechsel der Nacht", await s.js((von, bis) => { const f = t => { const { bis: _, ...x } = svText(t); return JSON.stringify(x); }; let n = 0, falsch = 0;
      for (let t = von; t < bis && n < 5e3; n++) { const x = svText(t), a = f(t); if (!(x.bis > 0) || [.3, .7].some(q => f(t + x.bis * q) !== a) || f(t + x.bis - 1) !== a) falsch++; t += Math.max(1, x.bis); }
      return [n > 900 && n < 2500, falsch]; }, am(17), am(7, 1, 30)), [true, 0]);
    await s.tippe("#clock");
    p.eq("16:30 Uhr: noch nichts davon, auch nicht mit einem Tipp auf die Uhr", [await bild(s), await s.js(() => !!document.querySelector("canvas.fw"))], [OHNE, false]);
    await s.zu();
  }

  // ---------- Wand: Übersicht, Bühne, Tippen, Ausschalten ----------
  {
    const s = await auf(am(16, 58, 50));
    await s.zeit(65 * SEK); p.eq("16:59 Uhr: normale Übersicht", await bild(s), OHNE);
    await s.zeit(15 * SEK); p.eq("17:00 Uhr: Feuerwerk über der Übersicht", await bild(s), UEBERSICHT);
    p.eq("… nur im freien Himmel unter den Kästen, liegt hinter der Seite und fängt keine Tipps ab", await s.js(() => { const r = document.querySelector(".fw").getBoundingClientRect(), u = Math.max(...[...document.querySelectorAll(".mitte>*,.rechts>:not(.zuhause),.zuhause>*")]
      .map(e => e.getBoundingClientRect()).filter(x => x.height).map(x => x.bottom)); return [Math.abs(r.top - u) <= 1, r.bottom === innerHeight, r.width === innerWidth, !!document.elementFromPoint(innerWidth / 2, innerHeight - 100).closest("#pano")]; }), [true, true, true, false]);
    await tipp(s, 420, 640); await tipp(s, 640, 610);
    p.eq("Tipp in den Himmel der Übersicht: Rakete", [await raketen(s), await bild(s)], [2, UEBERSICHT]);
    await s.gehe("#wetter"); await s.warte(() => !feuerwerk.laeuft, { was: "Feuerwerk ruht" });
    p.eq("andere Seite: kein Feuerwerk", await bild(s), "wetter, ruhendes Feuerwerk");
    await tipp(s, 640, 610); p.eq("… und kein Zünden", [await raketen(s), await bild(s)], [2, "wetter, ruhendes Feuerwerk"]);
    await s.zeit(131 * SEK);
    p.eq("nach 2 min ohne Bedienung: Bühne (auch von einer anderen Seite aus)", [await bild(s), await s.js(() => [seite, document.querySelector("#sv").hidden, document.querySelector("#nt-clock").textContent])], [BUEHNE, ["start", false, "17:02"]]);
    p.eq("Bühne: Text, Datum, volle Schrift", [await texte(s), await s.js(() => [document.querySelector("#nt-date").textContent, document.querySelector("#night").className])],
      [["Als Nächstes", "Bangkok: 2027 in 58 min", "danach Dhaka, Malediven, Dubai"], ["Donnerstag, 31. Dezember", ""]]);
    await s.warte(() => getComputedStyle(document.querySelector(".app")).visibility === "hidden", { was: "Kästen ausgeblendet" });
    p.eq("Bühne: Kästen weg, Türme und Kirchen in voller Größe über dem ganzen Schirm", await s.js(() => { const r = document.querySelector(".fw").getBoundingClientRect(), k = document.querySelector("#pano .ki").getBoundingClientRect(), o = document.querySelector("#pano .ol").getBoundingClientRect();
      return [r.top, r.left, r.width === innerWidth, r.height === innerHeight, k.width, k.bottom === innerHeight, Math.round(o.width)]; }), [0, 0, true, true, 495, true, 648]);
    // jeder Punkt außerhalb der Uhr zündet – auch dort, wo auf der Übersicht Knöpfe liegen (Leiste links, Futter, Räume)
    const vor = await s.js(() => [location.hash, feuerwerk.stand.getippt]);
    for (const [x, y] of [[38, 110], [38, 400], [940, 460], [590, 300], [300, 790]]) await tipp(s, x, y);
    p.eq("Bühne: jeder Tipp in den Himmel zündet, nichts darunter wird ausgelöst", [await bild(s), await s.js(() => [location.hash, feuerwerk.stand.getippt])], [BUEHNE, [vor[0], vor[1] + 5]]);
    p.eq("mehrere Finger zugleich: mehrere Raketen, höchstens 14 auf einmal", await s.js(() => { const n = document.querySelector("#night"); for (let i = 0; i < 30; i++) n.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: i + 1, clientX: 100 + i * 20, clientY: 300 }));
      return feuerwerk.stand.getippt; }), 14);
    await uhrTippen(s);
    const hinweis = () => s.js(() => { const t = document.querySelector("#toast"); return t.hidden ? "" : document.querySelector("#toast-t").textContent + " [" + document.querySelector("#toast-undo").textContent + "]"; });
    p.eq("Tipp auf die Uhr: normale Ansicht, Hinweis mit „Ausschalten“", [await bild(s), await hinweis(), await s.sichtbar("#fokus")], [UEBERSICHT, "Zurück zum Feuerwerk: Uhr antippen [Ausschalten]", true]);
    await s.zeit(100 * SEK); p.eq("… 2 min lang", await bild(s), UEBERSICHT);
    await s.zeit(31 * SEK); p.eq("… dann wieder die Bühne", await bild(s), BUEHNE);
    await uhrTippen(s); const weg = await bild(s); await s.tippe("#clock");
    p.eq("Tipp auf die Uhr der Übersicht: sofort wieder die Bühne, Hinweis weg", [weg, await bild(s), await hinweis()], [UEBERSICHT, BUEHNE, ""]);
    await s.zeit(25 * SEK); p.eq("… und sie bleibt stehen", await bild(s), BUEHNE);
    await s.neuLaden(); p.eq("Neuladen (neue Fassung, 3:30 Uhr): gleich wieder die Bühne", await bild(s), BUEHNE);
    await uhrTippen(s); await s.tippe("#toast-undo");
    p.eq("Ausschalten: Feuerwerk weg, Hinweis mit „Rückgängig“", [await bild(s), await hinweis()], [OHNE, "Feuerwerk ist für heute Nacht aus [Rückgängig]"]);
    await s.zeit(140 * SEK); p.eq("… und bleibt aus", await bild(s), OHNE);
    await s.neuLaden(); await s.zeit(140 * SEK); p.eq("… auch nach dem Neuladen", await bild(s), OHNE);
    await tipp(s, 640, 610); const angebot = await hinweis(); await s.tippe("#toast-undo");
    p.eq("ausgeschaltet, Tipp in den Himmel der Übersicht: „Einschalten“, dann läuft es wieder", [angebot, await bild(s)], ["Das Feuerwerk ist für heute Nacht aus [Einschalten]", UEBERSICHT]);
    await s.js(() => { store.set("svAus", 2027); updateNight(); }); const aus = await bild(s); await s.tippe("#clock");
    p.eq("ausgeschaltet, Tipp auf die Uhr der Übersicht: eingeschaltet und gleich die Bühne", [aus, await bild(s), await s.js(() => store.get("svAus", 0))], [OHNE, BUEHNE, 0]);
    await uhrTippen(s);
    p.eq("andere Hinweise behalten ihren Knopf „Rückgängig“", await s.js(() => { toast("Probe", () => {}); return document.querySelector("#toast-undo").textContent; }), "Rückgängig");
    await s.js(() => { store.set("svAus", 2026); document.querySelector("#toast").hidden = true; }); await s.zeit(140 * SEK);
    p.eq("voriges Jahr ausgeschaltet: gilt dieses Jahr nicht mehr", await bild(s), BUEHNE);
    await uhrTippen(s); await s.tippe("#toast-undo"); await s.tippe("#toast-undo"); await s.zeit(140 * SEK);
    p.eq("Ausschalten und „Rückgängig“: läuft weiter", await bild(s), BUEHNE);
    await s.zu();
  }

  // ---------- Rechte Spalte lang (Regen-Pille, Fenster-Hinweise): Die Stadt liegt tiefer (app/uebersicht.js panoPassen), das Feuerwerk geht mit ----------
  {
    const s = await auf(am(17, 5)); await s.zeit(3 * SEK);
    await s.js(() => { const e = document.createElement("div"); e.style.cssText = "flex:none;width:100%"; document.querySelector("#status").append(e);   // unter der rechten Spalte genau 150 px frei lassen
      for (let h = 0, i = 0; i < 3; i++) { h += innerHeight - 150 - Math.max(...[...document.querySelectorAll(".rechts>:not(.zuhause),.zuhause>*")].map(e => e.getBoundingClientRect()).filter(r => r.height).map(r => r.bottom)); e.style.height = h + "px"; } });
    const platz = () => s.js(() => { const P = document.querySelector("#pano").getBoundingClientRect(), r = document.querySelector(".fw").getBoundingClientRect(), k = document.querySelector("#pano .ki").getBoundingClientRect();
      return { frei: Math.round(innerHeight - r.top), unten: [P.bottom, r.bottom, k.bottom, parseFloat(getComputedStyle(document.body, "::before").height)].map(x => x - innerHeight), hor: Math.round(P.bottom - r.top - 95) - feuerwerk.stand.hor, kirchen: +(k.width / 450).toFixed(3) }; });
    await s.warte(() => document.querySelector("#pano").getBoundingClientRect().bottom > innerHeight, { was: "Stadt tiefer" }); await s.zeit(2 * SEK);
    p.eq("150 px frei: Feuerwerk über der tieferen Stadt, Horizont stimmt", [await bild(s), await platz()], [UEBERSICHT, { frei: 150, unten: [40, 40, 40, 40], hor: 0, kirchen: .741 }]);
    await s.zeit(131 * SEK); await s.warte(() => getComputedStyle(document.querySelector(".app")).visibility === "hidden", { was: "Kästen ausgeblendet" });
    p.eq("Bühne danach: Stadt wieder am unteren Rand, Kirchen in voller Größe", [await bild(s), await platz()], [BUEHNE, { frei: 820, unten: [0, 0, 0, 0], hor: 0, kirchen: 1.1 }]);
    await uhrTippen(s); await s.zeit(2 * SEK);
    const z = await platz();   // der Schutz vor dem Einbrennen darf die Spalte inzwischen um ein paar Pixel verschoben haben
    p.eq("zurück auf der Übersicht: wieder tiefer", [await bild(s), z.unten, z.hor, Math.abs(z.frei - 150) <= 4, Math.abs(z.kirchen - .741) <= .02], [UEBERSICHT, [40, 40, 40, 40], 0, true, true]);
    await s.zu();
  }

  // ---------- Nacht, Mitternacht und Morgen ----------
  {
    let s = await buehne(am(22, 20));
    p.eq("22:20 Uhr: Bühne statt schwarzer Nachtanzeige, Schrift nicht gedämpft", [await bild(s), await s.js(() => document.querySelector("#night").className)], [BUEHNE, ""]);
    await s.js(() => store.set("svAus", 2027)); await s.zeit(11 * SEK);
    p.eq("ausgeschaltet: nachts die schwarze Nachtanzeige", [await bild(s), await s.js(() => [document.querySelector("#sv").hidden, getComputedStyle(document.querySelector("#night")).backgroundColor, document.querySelector("#nt-clock").textContent])],
      ["Nachtanzeige, kein Feuerwerk", [true, "rgb(0, 0, 0)", "22:20"]]);
    await s.zu();

    s = await buehne(am(23, 58, 40)); await uhrTippen(s);
    p.eq("23:58 Uhr: angetippt, normale Ansicht", await bild(s), UEBERSICHT);
    await s.js(() => { document.querySelector("#toast").hidden = true; }); await s.zeit(15 * SEK); p.eq("… nach 15 s noch", await bild(s), UEBERSICHT);
    await s.zeit(25 * SEK); p.eq("um Mitternacht kommt die Bühne schon nach 20 s Ruhe zurück", await bild(s), BUEHNE);
    const zahl = () => s.js(() => { const z = document.querySelector("#sv-z"); return z.hidden ? "" : z.textContent + " " + z.className; });
    await s.zeit(am(23, 59, 52) + 500 - await s.jetzt()); const z8 = await zahl(); await s.zeit(1000); const z7 = await zahl();
    await s.zeit(am(0, 0, 1) - await s.jetzt()); const z0 = await zahl();
    p.eq("Countdown: 8, 7, … 2027, Datum und Turmuhren springen mit", [z8, z7, z0, await texte(s), await s.js(() => [document.querySelector("#nt-clock").textContent, document.querySelector("#nt-date").textContent, document.querySelector("#pano .zm").getAttribute("transform")])],
      ["8 sv-z an", "7 sv-z an", "2027 sv-z jahr", ["2027", "Frohes neues Jahr", ""], ["00:00", "Freitag, 1. Januar", "rotate(0)"]]);
    await s.zeit(8 * SEK); p.eq("… die große Zahl geht wieder", await zahl(), "");
    await s.zu();

    s = await buehne(am(2, 40));
    p.eq("nach 2 Uhr: gedämpfte Schrift, Katzinger schläft", [await bild(s), await s.js(() => [document.querySelector("#night").className, document.querySelector("#night .kzg")?.dataset.stelle])], [BUEHNE, ["spaet", "buehne-schlaeft"]]);
    await s.zu();

    s = await buehne(am(7, 19, 30)); p.eq("7:19 Uhr: noch Feuerwerk", await bild(s), BUEHNE);
    await s.zeit(45 * SEK); p.eq("7:20 Uhr: vorbei, normale Übersicht", [await bild(s), await s.js(() => [document.documentElement.className, sessionStorage.getItem("svBuehne")])], [OHNE, ["", null]]);
    await s.zu();
  }

  // ---------- Dienst, Eingaben, Warnung, Notiz ----------
  {
    // Frühdienst am 1.1. um 6:13, los ca. 5:13: Wie die Nachtanzeige macht die Bühne 50 min vorher Platz
    const uhr = am(4, 17), d = speicher({ uhr, privat: dienste(uhr, [[0, ...FRUEH], [1, "O"]]) });
    const s = await auf(uhr, { quellen: d.quellen, speicher: angemeldet() });
    await s.zeit(130 * SEK);
    p.eq("4:19 Uhr: Bühne mit dem nächsten Dienst", [await bild(s), await s.js(() => [...document.querySelectorAll("#nt-rows .nt-it")].map(e => e.innerText.replace(/\s+/g, " ")).filter(t => /Dienst/.test(t)))], [BUEHNE, ["Nächster Dienst 06:13–14:27 Heute"]]);
    const b = await buehne(uhr, { quellen: d.quellen, speicher: { ...angemeldet(), besuch: "true" } });
    p.eq("Besuchsmodus: Bühne ohne den Dienst", [await bild(b), await b.js(() => [besuch, /Dienst|06:13/.test(document.querySelector("#night").innerText)])], [BUEHNE, [true, false]]);
    await b.zu();
    await s.zeit(am(4, 24) - await s.jetzt());
    p.eq("50 min vor dem Losfahren: normale Übersicht mit „Gleich los“", [(await bild(s)).split(",")[0], await s.js(() => /Losfahren in/.test(document.querySelector("#fokus").innerText))], ["Übersicht", true]);
    await s.tippe("#clock");
    p.eq("… auch nach einem Tipp auf die Uhr, mit Hinweis", [(await bild(s)).split(",")[0], await s.text("#toast-t")], ["Übersicht", "Kurz vor dem Dienst bleibt die normale Ansicht"]);
    await s.zu();

    const x = await auf(am(18, 10));
    await x.js(() => { const f = document.createElement("textarea"); f.id = "probe"; document.body.append(f); f.focus(); f.value = "angefangen"; }); await x.zeit(140 * SEK);
    p.eq("während einer Eingabe keine Bühne", await bild(x), UEBERSICHT);
    await x.js(() => document.querySelector("#probe").remove()); await x.zeit(11 * SEK); p.eq("… danach schon", await bild(x), BUEHNE);
    await x.zu();

    const warnt = { welt: { warnungen: [{ id: 1, severity: "moderate", event_de: "GLÄTTE", headline_de: "Amtliche WARNUNG vor GLÄTTE", description_de: "Es wird glatt.", onset: new Date(am(18)).toISOString(), expires: new Date(am(22)).toISOString() }] } };
    const w = await buehne(am(19, 40), warnt);
    p.eq("Unwetterwarnung steht auch auf der Bühne", await w.js(() => document.querySelector("#nt-rows .nt-it").innerText.replace(/\s+/g, " ")), "Warnung Amtliche WARNUNG vor GLÄTTE bis 22:00");
    await w.zu();
    const q = await buehne(am(19, 40), { ...warnt, speicher: { warnOk: [{ g: "glatt", k: "GLÄTTE", s: 2, ab: am(16), bis: am(24) }] } });
    p.eq("… quittiert nicht mehr", [await bild(q), await q.js(() => /GLÄTTE/.test(document.querySelector("#nt-rows").innerText))], [BUEHNE, false]);
    await q.zu();
  }

  // ---------- Handy ----------
  {
    const uhr = am(19, 5), d = speicher({ uhr, privat: dienste(uhr, [[0, ...FRUEH], [1, "O"]]) }), s = await auf(uhr, { breite: 375, hoehe: 600, quellen: d.quellen, speicher: angemeldet() });
    await s.warte(() => document.querySelector("#werwo")?.children.length, { frist: 15000, was: "Dienste" });
    await s.js(() => { document.querySelector(".mitte").style.paddingBottom = "900px"; }); await s.zeit(11 * SEK); await s.warte(() => !feuerwerk.laeuft, { was: "Panorama nicht im Bild" }).catch(() => {});
    p.eq("Handy, Panorama weiter unten: rechnet nichts", await bild(s), "Übersicht, ruhendes Feuerwerk");
    await s.js(() => scrollTo(0, 1e5)); await s.warte(() => feuerwerk.laeuft, { was: "Feuerwerk am Ende der Seite" });
    const [y] = await s.js(() => [document.querySelector("#pano").getBoundingClientRect().top]); await tipp(s, 200, y + 90);
    p.eq("Handy, am Ende der Seite: im Panorama, Tipp zündet", [await bild(s), await raketen(s)], [UEBERSICHT, 1]);
    const finger = (type, y) => s.cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 200, y }] }), unten = await s.js(() => scrollY);
    await finger("touchStart", y + 40); for (let i = 1; i <= 8; i++) { await finger("touchMove", y + 40 + i * 14); await s.ruhe(16); } await finger("touchEnd"); await s.ruhe(200);
    p.eq("Handy: Blättern dort zündet nichts", [await s.js(vor => scrollY < vor - 40, unten), await raketen(s)], [true, 1]);
    await s.js(() => scrollTo(0, 1e5));
    await s.zeit(131 * SEK);
    p.eq("Handy: Bühne über den ganzen Schirm, nichts ragt hinaus oder überlappt", [await bild(s), await s.js(() => { const r = document.querySelector(".fw").getBoundingClientRect(); return [r.width, r.height, document.documentElement.scrollWidth, [...document.querySelectorAll(".sv-k,.nt,.sv-hin")].every(e => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight; }),
      document.querySelector(".sv-k").getBoundingClientRect().top - document.querySelector(".nt").getBoundingClientRect().bottom >= 20]; })], [BUEHNE, [375, 600, 375, true, true]]);
    const sicht = da => s.js(da => { if (da) delete document.hidden; else Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); }, da);
    await sicht(false); await s.zeit(5 * MIN); await sicht(true);
    p.eq("Handy: wieder nach vorn geholt – zuerst die normale Ansicht", /^Übersicht/.test(await bild(s)), true);
    await s.zu();
  }

  // ---------- Geht hier nicht: ohne WebGL, weniger Bewegung ----------
  for (const [name, vorher, vorbereiten] of [["ohne WebGL", OHNE_GL, null], ["„weniger Bewegung“", GL, s => s.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] })]]) {
    const s = await auf(am(22, 12), { vorher }); if (vorbereiten) { await vorbereiten(s); await s.neuLaden(); }
    await s.zeit(140 * SEK); const abends = await bild(s); await s.zeit(3 * MIN);
    p.eq(name + ": alles wie sonst (Übersicht, ab 22:15 Uhr schwarze Nachtanzeige)", [abends, await bild(s), await s.js(() => document.documentElement.className)], [OHNE, "Nachtanzeige, kein Feuerwerk", "nacht"]);
    await s.zu();
  }

  // ---------- Vorschau an jedem Tag: ?silvester ----------
  {
    const s = await auf(p.UHR, { laden: false });
    const vorschau = async q => { await s.cdp("Page.navigate", { url: BASIS + q }); await s.warte(() => document.readyState === "complete" && typeof svVorschau !== "undefined", { was: "Seite geladen" }); await s.ruhe(120); };
    const himmel = async soll => { await s.warte(h => document.documentElement.dataset.himmel === h, { was: "Himmel " + soll }, soll).catch(() => {}); return s.js(() => document.documentElement.dataset.himmel); };   // wechselt erst, wenn die Bilder da sind
    await vorschau("?silvester");
    p.eq("Vorschau: kurz vor Mitternacht, dunkler Himmel, Turmuhren gehen mit, Adresse wieder normal", [await bild(s), await himmel("nacht"), await s.js(() => [document.querySelector("#nt-clock").textContent, location.search, document.querySelector("#pano .zs").getAttribute("transform")]), (await texte(s))[1].replace(/\d+ (s|min)/, "…")],
      [BUEHNE, "nacht", ["23:58", "", "rotate(359)"], "München: 2028 in …"]);
    await s.zeit(80 * SEK); p.eq("… Mitternacht", [await texte(s), await s.js(() => document.querySelector("#nt-clock").textContent)], [["2028", "Frohes neues Jahr", ""], "00:00"]);
    await tipp(s, 500, 400); p.eq("… Tippen zündet", [await raketen(s), await bild(s)], [1, BUEHNE]);
    await uhrTippen(s);
    p.eq("… Tipp auf die Uhr: normale Seite mit echter Zeit", [await bild(s), await himmel("tag"), await s.js(() => [document.querySelector("#clock").textContent, document.querySelector("#pano .zs").getAttribute("transform"), document.querySelector("#toast").hidden])], [OHNE, "tag", ["10:31", "rotate(315.5)", true]]);
    await s.zeit(140 * SEK); p.eq("… und dabei bleibt es", await bild(s), OHNE);
    await vorschau("?silvester=21"); const t = await texte(s); await s.zeit(25 * SEK);
    p.eq("Vorschau für 21 Uhr", [t[1].replace(/\d+ s/, "… s"), await texte(s)], ["Dubai: 2028 in … s", ["Jetzt", "Frohes neues Jahr, Dubai", "dort beginnt gerade 2028"]]);
    await s.zeit(80 * SEK); p.eq("… endet von selbst", [await bild(s), await himmel("tag")], [OHNE, "tag"]);
    for (const q of ["?silvester=12", "?silvester=99", "?silvesterx"]) { await vorschau(q); p.eq(`${q}: normale Seite`, [await bild(s), await himmel("tag")], [OHNE, "tag"]); }
    await s.zu();
  }
  {
    const s = await auf(am(17, 30) - 7 * 864e5); await s.zeit(140 * SEK);
    p.eq("24.12., 17:30 Uhr: nichts davon", [await bild(s), await s.js(() => document.documentElement.className)], [OHNE, ""]);
    await s.zu();
  }

  // ---------- Tempo: Feinheit nach dem, was das Gerät schafft (gestellte Bildfolge) ----------
  {
    const s = await auf(am(16, 30));
    const neu = readFileSync(new URL("../../js/feuerwerk.js", import.meta.url), "utf8");   // jedes Gerät fängt neu an zu messen
    const lauf = async (...abstaende) => { await s.js(neu); return s.js((M, l) => { const echt = [window.requestAnimationFrame, window.cancelAnimationFrame], g = []; let f = null, T = M + 3e3, ts = 1e5;
      window.requestAnimationFrame = x => { f = x; return 1; }; window.cancelAnimationFrame = () => { f = null; };
      try { feuerwerk.aus(); feuerwerk.an(document.querySelector("#pano"), { gross: true, zeit: () => T });
        for (const [n, wie] of l) { for (let i = 0; i < n && f; i++) { const ms = typeof wie === "number" ? wie : wie[feuerwerk.stand.stufe], x = f; f = null; T += ms; ts += ms; x(ts); } g.push(feuerwerk.geht ? feuerwerk.stand.stufe : "aus"); }
        return g; } finally { feuerwerk.aus(); [window.requestAnimationFrame, window.cancelAnimationFrame] = echt; } }, M, abstaende); };
    p.eq("60 Bilder je Sekunde: volle Feinheit", await lauf([400, 16.7]), [0]);
    p.eq("Stromsparmodus (immer 30 Bilder): eine Stufe versucht, dann doch wieder fein", await lauf([90, 33.4], [90, 33.4], [400, 33.4]), [1, 0, 0]);
    p.eq("schwacher Grafikchip: gröber, bis es flüssig läuft", await lauf([90, [60, 40, 20, 20]], [90, [60, 40, 20, 20]], [400, [60, 40, 20, 20]]), [1, 2, 2]);
    p.eq("kein Grafikchip (7 Bilder je Sekunde): hört auf, die Seite geht vor", await lauf([500, 140]), ["aus"]);
    await s.zu();
  }

  // ---------- einmal echt gezeichnet (sofern der Browser WebGL kann) ----------
  {
    const s = await p.seite({ uhr: am(16, 30) });
    const echt = await s.js(() => !!document.createElement("canvas").getContext("webgl"));
    if (!echt) console.log("   Hinweis: kein WebGL in diesem Browser – das Zeichnen selbst ist nicht geprüft");
    else p.eq("gezeichnet: um Mitternacht hell über den ganzen Himmel, abends ruhiger, morgens am ruhigsten, ohne Fehler der Grafik", await s.js(async M => {
      feuerwerk.an(document.querySelector("#pano"), { gross: true, zeit: () => M }); const c = document.querySelector(".fw"), k = Object.assign(document.createElement("canvas"), { width: 118, height: 82 }).getContext("2d", { willReadFrequently: true });
      const hell = u => { feuerwerk.bild(M + u * 1e3); k.fillStyle = "#000"; k.fillRect(0, 0, 118, 82); k.drawImage(c, 0, 0, 118, 82); const d = k.getImageData(0, 0, 118, 60).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) > 40) n++; return n / (118 * 60); };
      const mittel = (von, takt) => { let s = 0; for (let i = 0; i < 12; i++) s += hell(von + i * takt); return s / 12; };   // zwölf Augenblicke: Einzelne sind Zufall
      const abends = mittel(-3 * 3600 - 1800, 9), nacht = mittel(.4, 5), morgens = mittel(5.5 * 3600, 9), fehler = c.getContext("webgl").getError(); feuerwerk.aus();
      return [nacht > .015, abends < nacht / 2.5, morgens < nacht / 4, abends + morgens > 0, fehler]; }, M), [true, true, true, true, 0]);
    await s.zu();
  }
}
