// Musik sehen und bedienen: große Ansicht (geht von selbst auf und zu), Himmel in den Farben des Titelbilds, Räume (antippen und wischen), Stelle im
// Titel, Kachel auf der Übersicht mit Pause, Konzerthinweis, Bildschirmgrößen, Handy, Tastatur, Nacht – alle Daten erfunden. Abfrage, Verbindung und
// Kasten auf „Freizeit“: teile/freizeit-musik.mjs; der nachgestellte Dienst steht in pruefung/musikwelt.mjs.
import { datei } from "../welt.mjs";
import { LIEDER, SP, XSS, dienst, gross, leitung, loslassen, mitschreiben, offen, raeume, sage, start, status, still, tipp, toast, verlauf, welt, wisch } from "../musikwelt.mjs";

const SEK = 1e3, MIN = 60e3;
const REGELN = { nachtAb: "22:15", nachtBis: "06:45", nachtVorLos: 50 };      // erfunden
const zu = s => s.warte(() => document.querySelector("#mu-g").hidden, { was: "große Ansicht zu" });
const auf = s => s.warte(() => { const g = document.querySelector("#mu-g"); return !g.hidden && !g.getAnimations({ subtree: true }).some(a => a.playState === "running" && a.effect.getComputedTiming().iterations !== Infinity && !a.transitionProperty); }, { was: "große Ansicht offen" });
const kachel = s => s.js(() => { const k = document.querySelector("#fokus-kacheln .mu-k"); return k && [k.querySelector("b").textContent, k.querySelector("em")?.textContent ?? "", k.querySelector(".mu-c").getAttribute("aria-label")]; });
const stelle = s => s.js(() => { const [m, x] = document.querySelector("#mu-pos").textContent.split(":").map(Number); return m * 60 + x; });
const pfeil = async (s, key) => { const k = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Tab: 9 }[key]; for (const type of ["rawKeyDown", "keyUp"]) await s.cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: k }); };
// Musik offen auf der Übersicht, von Hand aufgemacht (über die Kachel)
async function offeneSeite(p, w, o = {}) {
  const s = await p.seite({ hash: "start", quellen: welt(w, ...(o.mehr || [])), vorher: leitung, ...o, speicher: { ...SP, ...o.speicher } });
  await start(s); await s.tippe("#fokus-kacheln .mu-k .t"); await auf(s);
  return s;
}
// Farbe des Himmels (Mittelwert eines Streifens über dem Horizont, rechts der Mitte) auf der Leinwand, die gerade oben liegt
const himmel = s => s.js(() => { const c = [...document.querySelectorAll("#mu-hi canvas")].filter(x => x.classList.contains("da") && x.width).sort((a, b) => b.style.zIndex - a.style.zIndex)[0]; if (!c) return null;
  const x = document.createElement("canvas"); x.width = 32; x.height = 16; const k = x.getContext("2d"); k.drawImage(c, c.width * .3, c.height * .3, c.width * .4, c.height * .1, 0, 0, 32, 16); const d = k.getImageData(0, 0, 32, 16).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) m[j] += d[i + j] / 512; return m.map(Math.round); });
const farbe = f => f && ["rot", "grün", "blau"][f.indexOf(Math.max(...f))];

// ---------- geht von selbst auf, Inhalt, Stelle im Titel
async function ansicht(p) {
  const w = dienst(), s = await p.seite({ hash: "start", speicher: SP, quellen: welt(w), vorher: leitung });
  await start(s); await s.zeit(12 * SEK);
  p.eq("große Ansicht: nicht in den ersten 20 s nach einer Bedienung (hier: dem Öffnen); die Kachel ist da", [await offen(s), await kachel(s)], [false, ["Nordlicht über Aubing", "Die Kartografen", "Pause"]]);
  await s.zeit(10 * SEK); await auf(s);
  p.eq("große Ansicht von selbst: Titel, Interpret, Album, Länge, Tasten, nächster Titel, Räume", [await gross(s), await raeume(s)], [{ titel: "Nordlicht über Aubing", von: "Die Kartografen · Atlas der Nächte", live: "", dauer: "3:41",
    tasten: ["Zufällige Reihenfolge", "Voriger Titel", "Pause", "Nächster Titel", "Wiederholen: aus"], next: "Als Nächstes: Gleis ohne Ende · Die Kartografen" }, ["Lautstärke 21", "✓ Wohnzimmer 24", "✓ Küche 18", "○ Bad", "○ Werkstatt"]]);
  await s.warte(() => document.querySelector("#mu-cover img.da")?.naturalWidth === 8, { was: "Titelbild groß" });
  p.eq("große Ansicht: Uhr, Titelbild, die wichtigste Zeile der Übersicht oben mit", await s.js(() => [document.querySelector("#mu-uhr").textContent, document.querySelector("#mu-cover").classList.contains("laedt"), document.querySelector("#mu-info b").textContent === document.querySelector("#fokus h1").textContent]), ["10:30", false, true]);
  await sage(s, w.sicht()); const t0 = await stelle(s); await s.zeit(3000);
  p.eq("Stelle im Titel läuft mit (Stand des Dienstes plus vergangene Zeit), der Balken auch", [t0, [2, 3].includes(await stelle(s) - t0), await s.js(() => Math.floor(parseFloat(document.querySelector("#mu-spul").style.getPropertyValue("--p"))))], [60, true, 28]);

  const neu = async fn => { const n = w.befehle.length; await fn(); await still(s); return w.befehle.slice(n).map(b => JSON.parse(b)); }, breite = await s.js(() => document.querySelector("#mu-spul").offsetWidth);
  let b = await neu(() => tipp(s, "#mu-spul", 0.5));
  p.eq("Tipp in die Mitte des Balkens: Mitte des Titels", [b.length, b[0]?.was, Math.abs(b[0]?.auf - 110500) < 2000, Math.abs(await stelle(s) - 110) <= 2], [1, "spulen", true, true]);
  const mitte = await neu(async () => { await wisch(s, "#mu-spul", breite / 2, { fx: 0.25, los: "" }); });
  p.eq("Balken ziehen: Die Zeit läuft mit, gesprungen wird erst beim Loslassen", [mitte, Math.abs(await stelle(s) - 0.75 * 221) <= 2], [[], true]);
  w.pos = 5000; await sage(s, w.sicht());
  p.eq("… ein neuer Stand mittendrin stört nicht", Math.abs(await stelle(s) - 0.75 * 221) <= 2, true);
  b = await neu(() => loslassen(s));
  p.eq("… dann ein Befehl mit der Stelle unter dem Finger", [b.length, b[0]?.was, Math.abs(b[0]?.auf - 0.75 * 221000) < 2000], [1, "spulen", true]);
  p.eq("Balken ziehen und abbrechen: nichts geschieht", [await neu(() => wisch(s, "#mu-spul", -breite / 2, { fx: 0.9, los: "touchCancel" })), Math.abs(await stelle(s) - 0.75 * 221) <= 4], [[], true]);
  b = await neu(() => tipp(s, "#mu-spul", 0.999));
  p.eq("ganz rechts: nie über das Ende hinaus", b[0].auf < 221000 && b[0].auf > 218000, true);
  p.eq("keine ungültigen Befehle", w.abgelehnt, []);

  // Zustände, die selten sind
  for (const [name, o, soll] of [
    ["Radio: kein Balken, keine Titelsprünge", { art: "radio" }, { dauer: "", tasten: ["Pause"], next: "" }],
    ["Eingang mit fester Lautstärke, ohne Pause", { art: "eingang", fest: true, kann: { pause: false } }, { dauer: "", tasten: ["Pause –"], raeume: ["✓ Wohnzimmer 24", "✓ Küche 18", "○ Bad", "○ Werkstatt"] }],
    ["letzter Titel, nichts danach: „weiter“ blass an seinem Platz", { art: "musik", fest: false, kann: { weiter: false, wieder: false }, extra: { naechstes: null } }, { tasten: ["Zufällige Reihenfolge", "Voriger Titel", "Pause", "Nächster Titel –", "Wiederholen: aus –"], next: "" }],
    ["Stand hinter dem Ende: bleibt bei der Länge", { kann: {}, extra: {}, pos: 400000 }, { dauer: "3:41", pos: "3:41", balken: "100.00%" }],
    ["Länge unbekannt: kein Balken", { pos: 0, extra: { dauer: 0 } }, { dauer: "" }],
    ["Interpret gleich Titel, kein Album: keine doppelte Zeile", { extra: { titel: "Regen", von: "Regen", album: "Regen" } }, { titel: "Regen", von: "" }],
    ["nur ein Raum im Haus: keine Raumliste, nur die Lautstärke", { extra: {}, raeume: [{ id: "P1", name: "Wohnzimmer", dabei: true, laut: 40, stumm: false }] }, { raeume: ["Lautstärke 40"] }],
  ]) {
    Object.assign(w, o); await sage(s, w.sicht()); await s.zeit(600);
    const ist = { ...await gross(s), raeume: await raeume(s), ...await s.js(() => ({ pos: document.querySelector("#mu-pos").textContent, balken: document.querySelector("#mu-spul").style.getPropertyValue("--p") })) };
    p.eq(name, Object.fromEntries(Object.keys(soll).map(k => [k, ist[k]])), soll);
  }
  await s.zu();
}

// ---------- Himmel: in den Farben des Titelbilds, in der Pause Nacht; malt nur, wenn sich etwas ändert; räumt auf
async function himmelTeil(p) {
  const w = dienst(), s = await p.seite({ hash: "start", speicher: SP, quellen: welt(w), vorher: leitung });
  await start(s);
  await s.js(() => { const H = window.MuHimmel, m = H.malen; window.__mal = 0; H.malen = (...a) => { window.__mal++; return m(...a); }; });
  const gemalt = () => s.js(() => window.__mal), licht = () => s.js(() => document.querySelector("#mu-g").style.getPropertyValue("--licht"));
  const bis = async (n, was) => { await s.warte(x => window.__mal >= x && [...document.querySelectorAll("#mu-hi canvas")].some(c => c.classList.contains("da")), { was }, n); await s.zeit(2600); };
  await s.tippe("#fokus-kacheln .mu-k .t"); await auf(s); await bis(1, "erster Himmel");
  const f1 = await himmel(s), l1 = await licht();
  await s.zeit(30 * SEK);
  p.eq("Himmel: einmal gemalt, auch nach vielen Abfragen", [await gemalt(), farbe(f1)], [1, "rot"]);
  await s.tippe('#mu-kn [data-mu="weiter"]'); await still(s); await bis(2, "Himmel zum zweiten Titel"); const f2 = await himmel(s), l2 = await licht();
  await s.tippe('#mu-kn [data-mu="weiter"]'); await still(s); await bis(3, "Himmel zum dritten Titel"); const f3 = await himmel(s);
  p.eq("jedes Titelbild färbt den Himmel in seiner Farbe (rot, grün, blau)", [f1, f2, f3].map(farbe), ["rot", "grün", "blau"]);
  await s.tippe('#mu-kn [data-mu="pp"]'); await still(s); await bis(4, "Nacht in der Pause"); const fp = await himmel(s);
  p.eq("Pause: wieder Nacht – dunkler, bläulich, Tasten in neutralem Weiß", [farbe(fp), fp.reduce((a, b) => a + b) < f3.reduce((a, b) => a + b), await licht()], ["blau", true, "#dfe6f5"]);
  const n = await gemalt(); for (let i = 0; i < 4; i++) await tipp(s, '#mu-kn [data-mu="pp"]'); await still(s); await s.zeit(1500);
  p.eq("Pause viermal schnell hin und her: kein Malen zwischendurch nötig", await gemalt() - n <= 2, true);
  p.wahr("Farbe der Tasten kommt aus dem Titelbild", /^rgb\(/.test(l1) && /^rgb\(/.test(l2));
  const zwei = await s.js(() => [...document.querySelectorAll("#mu-hi canvas")].filter(c => c.width).length); await s.zeit(2600);
  p.eq("nach dem Überblenden ist nur noch eine Leinwand im Speicher", [zwei <= 2, await s.js(() => [...document.querySelectorAll("#mu-hi canvas")].filter(c => c.width).length)], [true, 1]);
  p.eq("Turmuhren: Zeiger auch über dem Himmel der Musik", await s.js(() => document.querySelectorAll("#mu-hi svg").length), 1);
  await s.groesse(1024, 768); await s.zeit(600); await s.ruhe();
  p.eq("anderes Bildformat: neu gemalt in passender Größe", await s.js(() => { const c = [...document.querySelectorAll("#mu-hi canvas")].filter(x => x.width).sort((a, b) => b.style.zIndex - a.style.zIndex)[0]; return [c.width, c.height]; }), [1024, 768]);
  await s.taste("Escape"); await zu(s);
  p.eq("geschlossen: Leinwände leer", await s.js(() => [...document.querySelectorAll("#mu-hi canvas")].map(c => c.width)), [0, 0]);
  w.bild = () => null; w.lieder = [{ ...LIEDER[0], bild: "00000000000000aa" }]; w.lied = 0; w.zustand = "spielt"; await s.zeit(9 * SEK); await still(s); await s.tippe("#fokus-kacheln .mu-k .t"); await auf(s); await s.zeit(3000); await s.ruhe();
  p.eq("ohne Titelbild: Platzhalter und gewöhnlicher Nachthimmel", [farbe(await himmel(s)), await licht(), await s.js(() => document.querySelectorAll("#mu-cover img.da").length)], ["blau", "#dfe6f5", 0]);
  await s.zu();
}

// ---------- Räume: antippen nimmt dazu oder weg, wischen macht lauter oder leiser
async function raeumeTeil(p) {
  const w = dienst(), s = await offeneSeite(p, w), P = id => `#mu-raeume [data-r="${id}"] .h`;
  const neu = async fn => { const n = w.befehle.length; await fn(); await still(s); return w.befehle.slice(n); };
  let frei; w.tor = new Promise(r => { frei = r; }); const n0 = w.befehle.length; await tipp(s, P("P3"));
  p.eq("Raum antippen: gleich dabei, noch vor der Antwort; die Lautstärke aller ist der Mittelwert", [await raeume(s), w.befehle.slice(n0)], [["Lautstärke 19", "✓ Wohnzimmer 24", "✓ Küche 18", "✓ Bad 15", "○ Werkstatt"], ['{"was":"raumDazu","raum":"P3"}']]);
  await tipp(s, P("P3")); await tipp(s, P("P3")); w.tor = null; frei(); await still(s);
  p.eq("… dreimal schnell getippt: bleibt dabei, mehr als der erste Befehl geht nicht hinaus", [w.befehle.slice(n0), (await raeume(s))[3]], [['{"was":"raumDazu","raum":"P3"}'], "✓ Bad 15"]);
  p.eq("noch einmal antippen: weg", [await neu(() => s.tippe(P("P3"))), await raeume(s)], [['{"was":"raumWeg","raum":"P3"}'], ["Lautstärke 21", "✓ Wohnzimmer 24", "✓ Küche 18", "○ Bad", "○ Werkstatt"]]);
  await s.tippe(P("P2"));
  p.eq("letzter Raum bleibt: Hinweis statt Befehl", [await neu(() => s.tippe(P("P1"))), await toast(s), (await raeume(s))[1]], [[], ["Der letzte Raum bleibt dabei – zum Anhalten Pause antippen", ""], "✓ Wohnzimmer 24"]);

  Object.assign(w.raeume[1], { lage: "tv" }); Object.assign(w.raeume[2], { lage: "weg", laut: null }); Object.assign(w.raeume[3], { lage: "spielt" }); await sage(s, w.sicht());
  p.eq("Fernseher, nicht erreichbar, andere Musik: so beschriftet, mit „♪“ zum Ansehen", await raeume(s), ["Lautstärke 24", "✓ Wohnzimmer 24", "○ Küche TV", "○ Bad fern", "○ Werkstatt ♪"]);
  p.eq("nicht erreichbarer Raum: Hinweis statt Befehl", [await neu(() => s.tippe(P("P3"))), await toast(s)], [[], ["Bad ist gerade nicht erreichbar", ""]]);
  p.eq("dort läuft der Fernseher: fragt erst nach", [await neu(() => s.tippe(P("P2"))), await toast(s)], [[], ["Küche: Dort läuft der Fernseher", "Trotzdem dazu"]]);
  p.eq("… „Trotzdem dazu“", [await neu(() => s.tippe("#toast-undo")), (await raeume(s))[2]], [['{"was":"raumDazu","raum":"P2"}'], "✓ Küche 18"]);
  p.eq("dort läuft andere Musik: fragt auch nach", [await neu(() => s.tippe(P("P4"))), await toast(s)], [[], ["Werkstatt: Dort läuft andere Musik", "Trotzdem dazu"]]);
  p.eq("„♪“: die Musik dort ansehen und bedienen", [await neu(() => s.tippe('#mu-raeume [data-mu="ziel"]')), await s.text("#mu-titel"), await raeume(s)], [['{"was":"ziel","raum":"P4"}'], "Seeluft", ["Lautstärke 20", "○ Wohnzimmer ♪", "○ Küche ♪", "○ Bad fern", "✓ Werkstatt 20"]]);

  // Wischen
  w.raeume = dienst().raeume; await sage(s, w.sicht()); await s.zeit(11e3);
  await mitschreiben(s, "#mu-raeume .alle .z");
  let b = await neu(() => wisch(s, "#mu-raeume .alle .h", 130)); let v = await verlauf(s);
  p.eq("Lautstärke aller wischen: steigt stufenlos, springt nie zurück; die Räume bleiben im Verhältnis; beim Dienst kommt genau der Wert der Anzeige an",
    [v.length > 4, v.every((x, i) => !i || +x > +v[i - 1]), w.laut() === +v.at(-1), (await raeume(s))[0] === "Lautstärke " + v.at(-1), w.raeume[0].laut > w.raeume[1].laut, b.every(x => /^\{"was":"laut","auf":\d+\}$/.test(x))], [true, true, true, true, true, true]);
  p.eq("… am Ende des Wischens liegt kein Tipp: Ansicht offen, Räume unverändert dabei", [await offen(s), (await raeume(s)).map(x => x[0]).join("")], [true, "L✓✓○○"]);
  await s.zeit(500); await neu(() => wisch(s, "#mu-raeume .alle .h", -600));
  p.eq("ganz nach links: alle zusammen bleiben bei 1", [w.laut(), (await raeume(s))[0]], [1, "Lautstärke 1"]);
  await s.zeit(500); w.verzug = 60; b = await neu(() => wisch(s, "#mu-raeume .alle .h", 560, { fx: 0.3, schritte: 20 })); w.verzug = 0;
  const ziel = +(await raeume(s))[0].slice(11);
  p.eq("weit nach rechts: Der Dienst hebt je Befehl höchstens um 20 an, die Seite fragt weiter, bis der Wert erreicht ist", [ziel > 60, w.laut() === ziel, b.length >= 3], [true, true, true]);
  for (const r of w.raeume) if (r.dabei) r.laut = 20; await s.zeit(6e3); await still(s);
  b = await neu(() => wisch(s, P("P2"), 60));
  p.eq("einen Raum wischen: nur er ändert sich, die Lautstärke aller rechnet mit", [b.every(x => /^\{"was":"raumLaut","raum":"P2","auf":\d+\}$/.test(x)), w.raeume[0].laut, w.raeume[1].laut > 25, (await raeume(s)).slice(0, 3)], [true, 20, true, [`Lautstärke ${Math.round((20 + w.raeume[1].laut) / 2)}`, "✓ Wohnzimmer 20", `✓ Küche ${w.raeume[1].laut}`]]);
  await s.zeit(500); await neu(() => wisch(s, P("P2"), -500));
  p.eq("… ein einzelner Raum darf auf 0", [w.raeume[1].laut, (await raeume(s))[2]], [0, "✓ Küche 0"]);
  await s.zeit(500); b = await neu(() => wisch(s, P("P3"), 50));
  p.eq("stillen Raum lauter wischen: spielt danach mit", [w.raeume[2].dabei, w.raeume[2].laut > 15, b.at(-1), (await raeume(s))[3]], [true, true, '{"was":"raumDazu","raum":"P3"}', `✓ Bad ${w.raeume[2].laut}`]);
  await s.zeit(500); await neu(() => s.tippe(P("P3"))); const l3 = w.raeume[2].laut; await s.zeit(500); b = await neu(() => wisch(s, P("P3"), -50));
  p.eq("… leiser gewischt bleibt er still", [w.raeume[2].dabei, w.raeume[2].laut < l3, (await raeume(s))[3]], [false, true, "○ Bad"]);
  await s.zeit(500); const vorher = JSON.stringify(w.raeume);
  p.eq("kleines Zittern beim Antippen ist noch ein Tipp", [(await neu(() => wisch(s, P("P3"), 4, { schritte: 2 }))).length, w.raeume[2].dabei], [1, true]); await neu(() => s.tippe(P("P3")));
  await s.zeit(500); p.eq("senkrecht gewischt (Blättern): nichts ändert sich", [await neu(() => wisch(s, P("P2"), 2, { dy: -60 })), JSON.stringify(w.raeume) === vorher], [[], true]);

  // der Finger liegt noch auf der Fläche, da kommt ein neuer Stand
  for (const r of w.raeume) if (r.dabei) r.laut = 20; await s.zeit(6e3); await still(s); await mitschreiben(s, "#mu-raeume .alle .z");
  await wisch(s, "#mu-raeume .alle .h", 80, { los: "" }); await still(s); w.raeume[0].laut = w.raeume[1].laut = 7; await sage(s, w.sicht()); const gehalten = await verlauf(s); await s.zeit(1000);
  p.eq("Meldung während des Wischens: Anzeige folgt weiter dem Finger", [(await verlauf(s)).at(-1) === gehalten.at(-1), +gehalten.at(-1) > 20], [true, true]);
  await loslassen(s); await still(s); await s.zeit(6e3); await still(s);
  p.eq("… danach gilt wieder der Stand des Dienstes", (await raeume(s))[0], "Lautstärke 7");
  // ein Finger, dessen Loslassen nie ankommt: Kurz gehört ihm die Fläche, nach 20 s (oder wenn es sie nicht mehr gibt) lässt sich wieder wischen
  const liegt = q => s.js(q => { document.querySelector(q).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 77, clientX: 9, clientY: 9 })); return 1; }, q);
  await liegt(P("P2")); const zweiter = await neu(() => wisch(s, P("P1"), 60)); await s.zeit(21e3); await still(s);
  p.eq("Loslassen ging verloren: ein zweiter Finger wartet, nach 20 s geht das Wischen wieder", [zweiter, (await neu(() => wisch(s, P("P1"), 60))).length > 0, w.raeume[0].laut > 7], [[], true, true]);
  await s.zeit(6e3); await liegt(P("P2")); await s.js(() => { const e = document.querySelector("#mu-raeume"); e._bau = ""; muRaeumeAlle(); });
  p.eq("… ebenso, wenn die Räume inzwischen neu gezeichnet sind", (await neu(() => wisch(s, P("P1"), 40))).length > 0, true);
  await s.zeit(21e3); await still(s);
  p.eq("keine ungültigen Befehle", w.abgelehnt, []);
  w.fest = true; w.raeume[0].laut = null; await sage(s, w.sicht());
  p.eq("feste Lautstärke: keine Fläche für alle, der Raum ohne Zahl; Wischen tut dort nichts", [await neu(() => wisch(s, P("P1"), 60)), (await raeume(s)).slice(0, 2)], [[], ["✓ Wohnzimmer", "✓ Küche 7"]]);
  await s.zu();
}

// ---------- klein tippen, von selbst wieder auf und zu, Kachel mit Pause, 10-Minuten-Regel
async function kachelTeil(p) {
  const w = dienst(), s = await p.seite({ hash: "start", speicher: SP, quellen: welt(w), vorher: leitung }), merk = () => s.js(() => localStorage.getItem("muKlein"));
  const neu = async fn => { const n = w.befehle.length; await fn(); await still(s); return w.befehle.slice(n); };
  await start(s); await s.zeit(22 * SEK); await auf(s);
  await tipp(s, { x: 40, y: 300 }); await zu(s);
  p.eq("Tipp auf den Himmel macht klein und merkt sich dieses Hören; die Kachel zeigt den Titel", [await merk(), await kachel(s)], [String(w.seit), ["Nordlicht über Aubing", "Die Kartografen", "Pause"]]);
  w.lied = 1; await s.zeit(40 * SEK); await still(s);
  p.eq("weggetippt: auch ein neuer Titel holt sie nicht zurück", [await offen(s), (await kachel(s))[0]], [false, "Gleis ohne Ende"]);
  w.seit += 600e3; await s.zeit(11 * SEK); await auf(s);
  p.eq("neues Hören: große Ansicht kommt wieder", (await gross(s)).titel, "Gleis ohne Ende");
  for (const [name, wahl] of [["Titelbild", "#mu-cover"], ["Titel", "#mu-titel"], ["Knopf „Übersicht ›“", '#mu-g [data-mu="zu"]']]) {
    await s.tippe(wahl); await zu(s); const a = await offen(s); await s.tippe("#fokus-kacheln .mu-k .t"); await auf(s);
    p.eq(`${name} angetippt: klein; Kachel antippen: wieder groß, die Seite bleibt die Übersicht`, [a, await offen(s), await s.js(() => location.hash)], [false, true, "#start"]);
  }
  await s.tippe("#mu-pos").catch(() => {});
  p.eq("Tipp zwischen die Tasten schließt nicht", await offen(s), true);
  await s.taste("Escape"); await zu(s);
  p.eq("Esc schließt", await offen(s), false);

  // Pause auf der Kachel: ein Tipp, die Ansicht bleibt zu
  p.eq("Tipp aufs Titelbild der Kachel: Pause, ohne die große Ansicht", [await neu(() => s.tippe("#fokus-kacheln .mu-k .mu-c")), await offen(s), await kachel(s), await s.js(() => document.querySelector("#fokus-kacheln .mu-k").classList.contains("still"))], [['{"was":"pause"}'], false, ["Gleis ohne Ende", "Die Kartografen", "Weiter spielen"], true]);
  w.seit += 600e3;
  p.eq("… noch ein Tipp: spielt weiter", [await neu(() => s.tippe("#fokus-kacheln .mu-k .mu-c")), (await kachel(s))[2]], [['{"was":"spielen"}'], "Pause"]);
  await s.zeit(60 * SEK); await still(s);
  p.eq("… auf der Kachel gestartet bleibt klein, auch wenn es als neues Hören zählt", [await offen(s), await merk()], [false, String(w.seit)]);
  const bild = await s.js(() => { window.__img = document.querySelector("#fokus-kacheln .mu-k img"); return window.__img.naturalWidth; }); await s.zeit(130 * SEK);
  p.eq("Kachel: Titelbild und Balken; beim Auffrischen der Übersicht bleibt dasselbe Bild stehen (kein Flackern)", [bild, await s.js(() => document.querySelector("#fokus-kacheln .mu-k img") === window.__img && window.__img.isConnected), await s.js(() => parseFloat(document.querySelector("#fokus-kacheln .mu-k .bal").style.getPropertyValue("--p")) > 30)], [8, true, true]);

  // Pause in der großen Ansicht: bleibt noch 2 min, geht dann zu; spielt es weiter, kommt sie wieder
  w.seit += 600e3; await s.zeit(25 * SEK); await auf(s); await s.tippe('#mu-kn [data-mu="pp"]'); await still(s); await s.zeit(90 * SEK);
  p.eq("Pause: Ansicht bleibt zunächst offen, die Stelle steht", [await offen(s), await s.js(() => document.querySelector("#mu-g").classList.contains("pause"))], [true, true]);
  await s.zeit(50 * SEK); await zu(s);
  p.eq("… 2 min ohne Bedienung: zu, ohne sich das als „weggetippt“ zu merken", await merk() !== String(w.seit), true);
  w.zustand = "spielt"; await s.zeit(9 * SEK); await auf(s);
  p.eq("… am Handy weiter gespielt: wieder groß", (await gross(s)).tasten[2], "Pause");
  w.zustand = "aus"; await s.zeit(9 * SEK); await still(s); await zu(s);
  p.eq("Musik aus: Ansicht zu, Kachel weg", await kachel(s), null);

  // pausiert: 10 min nach dem letzten Ton ist die Kachel weg
  w.zustand = "pause"; w.ruhe = 9 * MIN; await s.zeit(9 * SEK); await still(s); const neun = !!await kachel(s); w.ruhe = 10 * MIN; await s.zeit(9 * SEK); await still(s);
  p.eq("9 min pausiert: Kachel da, nach 10 min weg – auch unter „Freizeit“ läuft dann nichts mehr", [neun, await kachel(s), await s.js(() => document.querySelector("#mu-box .mu-lz").textContent)], [true, null, "Gerade läuft nichts."]);
  w.live = true; w.ruhe = 8 * MIN; await sage(s, w.sicht()); const n0 = status(s); await s.zeit(105 * SEK); const knapp = !!await kachel(s); await s.zeit(30 * SEK);
  p.eq("… auch zwischen zwei Abfragen (Sonos meldet Änderungen selbst, die Seite fragt in der Pause nur alle 2,5 min)", [knapp, await kachel(s), status(s) - n0], [true, null, 0]);
  w.live = false; w.ruhe = 0; await sage(s, w.sicht()); await s.zeit(9 * SEK); await still(s);

  // Dienst nicht erreichbar (etwa das WLAN hakt): An pausierter Musik ändert sich von allein nichts – die Kachel bleibt stehen, statt zu kommen und zu gehen
  const minuten = async n => { const l = []; for (let i = 0; i < n; i++) { await s.zeit(MIN); await still(s); l.push(!!await kachel(s)); } return l; };
  w.statusFehler = "aus"; const n1 = status(s), da = await minuten(9), n2 = status(s);
  p.eq("9 min ohne Antwort: die Kachel der pausierten Musik steht durchgehend", da, Array(9).fill(true));
  p.wahr("… gefragt wird dabei nur noch alle 30 s", n2 - n1 >= 16 && n2 - n1 <= 21);
  p.eq("… 10 min nach dem letzten Ton ist sie weg", (await minuten(2)).at(-1), false);
  w.statusFehler = null; w.ruhe = 11 * MIN; await s.zeit(31 * SEK); await still(s);
  p.eq("… Dienst wieder da: Es bleibt dabei", await kachel(s), null);
  w.ruhe = MIN; await s.zeit(9 * SEK); await still(s); const steht = await kachel(s); w.statusFehler = { status: 429, body: { error: "gesperrt", bis: p.UHR + 3600e3 } }; await s.zeit(9 * SEK); await still(s);
  p.eq("gesperrt (429): auch Pausiertes ist sofort weg", [steht, await kachel(s)], [["Gleis ohne Ende", "Die Kartografen", "Weiter spielen"], null]);
  await s.zu();
}

// ---------- Konzerthinweis: nur der laufende Künstler, lieber keiner als ein falscher
async function konzertTeil(p) {
  const e = (tag, titel, o = {}) => ({ id: titel + tag, tag, beginn: 1200, ende: null, ort: "Musterhalle", titel, art: "konzert", quelle: "x", uhrzeit_offen: false, ...o });
  const liste = [e("2027-02-26", "Die Kartografen – Atlas der Nächte Tour 2027"), e("2027-01-12", "Hafen Süd"), e("2027-01-14", "Kleiner Mond & Band", { ort: "Testwiese", beginn: 1170 }), e("2027-01-13", "Paula Probe: Live 2027"), e("2027-01-13", "Nora Nebel’s Abend"), e("2027-07-02", "The Beispiele live"), e("2027-07-03", "Beispiele"), e("2027-07-06", "The Beispiele"), e("2028-02-01", "Übermorgen"),
    e("2027-03-01", "Lichtspiel – The Concert"), e("2027-03-02", "Silberblick Tribute Show"), e("2027-03-03", "Nebelhorn – Das Musical"), e("2027-03-04", "Erster gegen Zweiter", { art: "fussball" }), e("2027-03-05", "Rauschen, Stille"), { tag: "morgen", titel: "Ohne Datum", art: "konzert" }, null];
  const w = dienst(), s = await offeneSeite(p, w, { mehr: [datei("ereignisse", { v: 1, stand: "2027-01-13T05:00:00+01:00", quellen: {}, orte: {}, liste })] });
  await s.warte(() => !document.querySelector("#mu-live").hidden, { was: "Konzerthinweis" });
  p.eq("Konzerthinweis zum laufenden Künstler, als Text unter dem Titel", [(await gross(s)).live, await s.js(() => { const a = document.querySelector("#mu-von").getBoundingClientRect(), b = document.querySelector("#mu-live").getBoundingClientRect(); return b.top >= a.bottom; })], ["Live in München: Fr 26. Februar, Musterhalle", true]);
  w.lied = 2; await sage(s, w.sicht());
  p.eq("Konzert war gestern: kein Hinweis", (await gross(s)).live, "");
  w.lied = 0; w.art = "radio"; await sage(s, w.sicht());
  p.eq("Radio: kein Hinweis (der Name ist dort der Sender)", (await gross(s)).live, "");
  p.eq("Schreibweisen und Grenzfälle", await s.js(l => l.map(v => konzertText(v)), ["Kleiner Mond", "KLEINER MOND feat. Alex", "Paula Probe", "Nora Nebel", "Beispiele", "Übermorgen", "Lichtspiel", "Silberblick", "Nebelhorn", "Erster", "Rauschen", "Stille & Rauschen", "Kartografen", "Die", "", "Mond", "Alex, Die Kartografen"]),
    ["Morgen live in München: 19:30 Uhr, Testwiese", "KLEINER MOND morgen live in München: 19:30 Uhr, Testwiese", "Heute live in München: 20 Uhr, Musterhalle", "", "Live in München: 2., 3. und 6. Juli, Musterhalle", "Live in München: Di 1. Februar 2028, Musterhalle", "", "", "", "",
      "Live in München: Fr 5. März, Musterhalle", "Stille live in München: Fr 5. März, Musterhalle", "Live in München: Fr 26. Februar, Musterhalle", "", "", "", "Die Kartografen live in München: Fr 26. Februar, Musterhalle"]);
  p.eq("die Liste wird nur einmal geholt", s.an("/data/ereignisse.json").length, 1);
  await s.zu();
}

// ---------- Größen: alles im Bild, Flächen groß genug – auch mit langen Namen; Handy, Tastatur, ruhige Darstellung, Nacht, Eingabefeld
const lage = (s, mind) => s.js(m => {
  const g = document.querySelector("#mu-g"), i = g.querySelector(".mu-i"), da = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }, r = e => e.getBoundingClientRect();
  const teile = [...g.querySelectorAll("button,.mu-rm,.mu-cover,.mu-titel,.mu-von,.mu-lauf,.mu-fuss,.mu-kopf>*")].filter(da), name = e => e.id || e.dataset.mu || e.dataset.r || e.className;
  const reihe = [g.querySelector(".mu-kopf"), g.querySelector(".mu-mitte"), g.querySelector(".mu-raeume"), g.querySelector(".mu-fuss")].filter(da).map(r);
  return { raus: teile.filter(e => r(e).left < -.5 || r(e).right > innerWidth + .5 || r(e).top < -.5 || (i.scrollHeight <= i.clientHeight + 1 && r(e).bottom > innerHeight + .5)).map(name), klein: [...g.querySelectorAll("button")].filter(da).filter(e => r(e).width < m || r(e).height < m).map(name),
    ueber: reihe.slice(1).filter((x, k) => x.top < reihe[k].bottom - 1).length, rollt: i.scrollHeight > i.clientHeight + 1 };
}, mind);
async function groessen(p) {
  const lang = [["P1", "Wohnzimmer mit Empore"], ["P2", "Küche"], ["P3", "Badezimmer oben"], ["P4", "Werkstatt"], ["P5", "Arbeitszimmer"], ["P6", "Terrasse hinten links"]].map(([id, name], i) => ({ id, name, dabei: i < 3, lage: ["spielt", "spielt", "spielt", "aus", "spielt", "tv"][i], laut: 100, stumm: false }));
  const w = dienst(), s = await offeneSeite(p, w), passt = { raus: [], klein: [], ueber: 0, rollt: false };
  for (const [name, o] of [["vier Räume", {}], ["lange Namen, sechs Räume, überlanger Titel", { raeume: lang, extra: { titel: "Ein ziemlich langer Titel über die letzte Bahn nach Hause (Live aus der Musterhalle, Neuaufnahme 2027)", von: "Das sehr große Orchester der Beispielstadt und ihre vielen Gäste", album: "Alle Aufnahmen aus den Jahren danach" } }]]) {
    Object.assign(w, o); await sage(s, w.sicht());
    for (const [b, h] of [[1180, 820], [1024, 768], [1366, 1024], [1920, 1080], [820, 1180]]) { await s.groesse(b, h); p.eq(`${b}×${h}, ${name}: alles im Bild, Tasten mindestens 44 px, nichts übereinander, kein Blättern`, await lage(s, 44), passt); }
  }
  for (const [b, h] of [[844, 390], [768, 600]]) { await s.groesse(b, h); const l = await lage(s, 44); p.eq(`${b}×${h}: nichts ragt seitlich hinaus, Tasten groß genug`, [l.raus, l.klein, l.ueber], [[], [], 0]); }
  await s.zu();

  // Handy
  const h = dienst(), q = await p.seite({ hash: "start", breite: 390, hoehe: 844, speicher: SP, quellen: welt(h), vorher: leitung });
  await start(q); await q.zeit(25 * SEK); await still(q);
  p.eq("Handy: Musik öffnet sich nicht von selbst, die Kachel steht in eigener Zeile, mit Pause", [await offen(q), await kachel(q), await q.js(() => { const k = document.querySelector("#fokus-kacheln .mu-k").getBoundingClientRect(), z = document.querySelector("#fokus-kacheln").getBoundingClientRect(), c = document.querySelector("#fokus-kacheln .mu-c").getBoundingClientRect(); return [Math.abs(k.width - z.width) < 1, c.width >= 44 && c.height >= 44]; })],
    [false, ["Nordlicht über Aubing", "Die Kartografen", "Pause"], [true, true]]);
  await q.tippe("#fokus-kacheln .mu-k .t"); await auf(q);
  for (const [b, ho] of [[390, 844], [360, 640]]) { await q.groesse(b, ho); const l = await lage(q, 40); p.eq(`Handy ${b}×${ho}: große Ansicht ragt nirgends über den Rand, Tasten groß genug`, [l.raus, l.klein, l.ueber, l.rollt && ho > 800], [[], [], 0, false]); }
  await q.groesse(390, 844); const v = h.befehle.length; await wisch(q, '#mu-raeume [data-r="P1"] .h', 50); await still(q);
  p.eq("Handy: Wischen geht auch hier", [h.befehle.length > v, h.raeume[0].laut > 24, h.abgelehnt], [true, true, []]);
  await new Promise(r => setTimeout(r, 150));      // ein Tipp im selben Augenblick wie das Loslassen gälte dem Browser als Teil des Wischens
  await q.tippe('#mu-g [data-mu="zu"]'); await zu(q); await q.gehe("freizeit");
  p.eq("Handy: Kasten auf „Freizeit“ passt ins Bild, Raumnamen ganz zu lesen", await q.js(() => { const b = document.querySelector("#musik").getBoundingClientRect(); return [document.documentElement.scrollWidth <= innerWidth, b.left >= 0 && b.right <= innerWidth, [...document.querySelectorAll("#mu-box .mu-rm .n")].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)]; }), [true, true, []]);
  h.zustand = "pause"; h.ruhe = 10 * MIN; await q.gehe("start"); await q.zeit(9 * SEK); await still(q);
  p.eq("Handy: nach 10 min Pause ist die Kachel weg", await kachel(q), null);
  await q.zu();
}
async function sonstiges(p) {
  {   // Tastatur
    const w = dienst(), s = await p.seite({ hash: "start", speicher: SP, quellen: welt(w), vorher: leitung, beruehrung: false });
    const neu = async fn => { const n = w.befehle.length; await fn(); await still(s); return w.befehle.slice(n); };
    await start(s); await s.js(() => document.querySelector("#fokus-kacheln .mu-k .t").focus()); await s.taste("Enter"); await auf(s);
    p.eq("Tastatur: Enter auf der Kachel öffnet, der Fokus geht mit", [await offen(s), await s.js(() => document.activeElement.dataset.mu)], [true, "zu"]);
    await s.js(() => document.querySelector('#mu-raeume [data-r="P2"] .h').focus());
    p.eq("Pfeiltasten auf einem Raum: lauter und leiser; Enter: dazu oder weg", [await neu(() => pfeil(s, "ArrowRight")), await neu(() => pfeil(s, "ArrowDown")), await neu(() => s.taste("Enter"))], [['{"was":"raumLaut","raum":"P2","um":2}'], ['{"was":"raumLaut","raum":"P2","um":-2}'], ['{"was":"raumWeg","raum":"P2"}']]);
    await s.js(() => document.querySelector("#mu-spul").focus()); const t = await stelle(s), b = JSON.parse((await neu(() => pfeil(s, "ArrowRight")))[0]);
    p.eq("Pfeiltaste auf dem Balken: 10 s weiter", [b.was, Math.abs(b.auf / 1000 - t - 10) < 2], ["spulen", true]);
    p.eq("Vorlesen: Balken und Räume sagen ihren Wert", await s.js(() => [document.querySelector("#mu-spul").getAttribute("aria-valuetext").endsWith(" von 3:41"), document.querySelector('#mu-raeume [data-r="P1"] .h').getAttribute("aria-label"), document.querySelector('#mu-raeume [data-r="P3"] .h').getAttribute("aria-pressed")]), [true, "Wohnzimmer, Lautstärke 24", "false"]);
    await s.taste("Escape"); await zu(s);
    p.eq("Esc: zu, der Fokus ist wieder auf der Kachel", await s.js(() => document.activeElement.matches("#fokus-kacheln .mu-k .t")), true);
    await s.zu();
  }
  {   // wenig Bewegung gewünscht; geöffnet per Tipp: kein Rahmen um „Übersicht ›“
    const w = dienst(), s = await p.seite({ hash: "start", speicher: SP, quellen: welt(w), vorher: leitung });
    await s.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await start(s); await s.tippe("#fokus-kacheln .mu-k .t");
    p.eq("„Bewegung reduzieren“: sofort da, ohne Flug; kein Fokusrahmen nach einem Tipp", [await offen(s), await s.js(() => [document.querySelector("#mu-g").getAnimations().length, document.querySelector("#mu-cover").getAnimations().length, !!document.querySelector("#mu-g :focus-visible")])], [true, [0, 0, false]]);
    await s.taste("Escape");
    p.eq("… und sofort zu", await s.js(() => document.querySelector("#mu-g").hidden), true);
    await s.zu();
  }
  {   // Eingabefeld hat den Fokus: Die Ansicht drängt sich nicht davor
    const w = dienst(), s = await p.seite({ hash: "freizeit", speicher: SP, quellen: welt(w), vorher: leitung });
    await s.tippe("#kw-input"); await s.zeit(40 * SEK); await still(s);
    p.eq("wer gerade etwas eintippt, bleibt ungestört", [await s.js(() => document.activeElement.id), await offen(s)], ["kw-input", false]);
    await s.js(() => document.activeElement.blur()); await s.zeit(6 * SEK); await auf(s);
    p.eq("… danach kommt sie", await offen(s), true);
    await s.zu();
  }
  {   // Unwetter: Die Ansicht verdeckt das Band der Übersicht – die Warnung steht darum oben neben der Uhr, bis sie quittiert ist
    const uhr = Date.UTC(2027, 0, 13, 9, 30), iso = t => new Date(t).toISOString(), STD = 60 * MIN;
    const warnung = (id, severity, event_de, bis) => ({ id, severity, event_de, headline_de: "Amtliche WARNUNG vor " + event_de, description_de: "Erfunden.", onset: iso(uhr - STD), expires: iso(uhr + bis * STD) });
    const kopf = s => s.js(() => [...document.querySelectorAll("#mu-info > *")].map(e => [e.className, !!e.querySelector("svg"), e.textContent]));
    const DWD = /^https:\/\/api\.brightsky\.dev\/alerts/, w = dienst();
    const s = await p.seite({ uhr, hash: "start", speicher: SP, quellen: welt(w), vorher: leitung, welt: { warnungen: [warnung(1, "minor", "FROST", 9), warnung(2, "moderate", "STURMBÖEN", 9), warnung(3, "severe", "ORKANARTIGE BÖEN" + XSS, 5)] } });
    await start(s); await s.zeit(25 * SEK); await auf(s); await s.zeit(MIN);
    const zeile = await s.js(() => document.querySelector("#fokus h1").textContent);
    p.eq("Unwetter: oben neben der Uhr, rot, mit Ende und Zahl der weiteren – darunter die wichtigste Zeile der Übersicht; Gelb (Frost) bleibt draußen", await kopf(s), [["rot", true, `ORKANARTIGE BÖEN${XSS} · bis 15:30 · +1`], ["", false, zeile]]);
    p.eq("… Text des Wetterdienstes bleibt Text, und die Kopfzeile behält ihre Höhe", await s.js(() => [document.querySelector("#mu-info img") === null, document.querySelector("#mu-info").offsetHeight <= document.querySelector(".mu-kopf .zu").offsetHeight + 2]), [true, true]);
    s.quellen.unshift([DWD, { alerts: [warnung(2, "moderate", "STURMBÖEN", 9)] }]); await s.zeit(11 * MIN);
    p.eq("nur noch Orange: in Orange", await kopf(s), [["wa", true, "STURMBÖEN · bis 19:30"], ["", false, zeile]]);
    await s.taste("Escape"); await zu(s); await s.js(() => document.querySelector("#wx-hinweis .warn-ok").click()); await s.tippe("#fokus-kacheln .mu-k .t"); await auf(s);
    p.eq("auf der Übersicht quittiert: auch hier weg, oben steht wieder die wichtigste Zeile", (await kopf(s))[0], ["", false, zeile]);
    await s.zu();
  }
  {   // Nacht: Die Nachtanzeige liegt darüber, die Ansicht geht zu, abgefragt wird kaum
    const w = dienst({ live: true }), s = await p.seite({ uhr: Date.UTC(2027, 0, 13, 21, 13), hash: "start", speicher: { ...SP, regeln: REGELN }, quellen: welt(w), vorher: leitung });
    await start(s); await s.zeit(40 * SEK); await auf(s); const vor = await offen(s); await s.zeit(2 * MIN); await s.warte(() => !document.querySelector("#night").hidden, { was: "Nachtanzeige" }); await zu(s); await still(s);
    const v = status(s); await s.zeit(14 * MIN);
    p.eq("Nachtanzeige: Ansicht zu, Verbindung zu, Abfrage nur alle 5 min", [vor, await offen(s), await s.js(() => __ws.at(-1).zugemacht), status(s) - v], [true, false, true, 2]);
    await s.tippe("#night"); await s.zeit(2 * SEK); await still(s); await s.zeit(25 * SEK);
    p.eq("nachts kurz geweckt: Kachel da, wieder verbunden, aber nicht groß", [await kachel(s), await s.js(() => __ws.at(-1).readyState), await offen(s)], [["Nordlicht über Aubing", "Die Kartografen", "Pause"], 1, false]);
    await s.zu();
  }
}

export default async function (p) {
  for (const teil of [ansicht, himmelTeil, raeumeTeil, kachelTeil, konzertTeil, groessen, sonstiges]) await teil(p);
}
