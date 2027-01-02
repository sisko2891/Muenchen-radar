// Prüft die Übersicht mit privaten Daten: Heute-Karte, „wer ist wo“, nächste Tage, Losfahren, Besuchsmodus, Nachtanzeige, Katzinger-Figuren – alle Daten erfunden.
import { speicher, wegDienst, dienste, termine, angemeldet, lager, sauber, passtBreite, zugangSchluessel, PIN, KAL_PASS, WEG_PASS, BOESE, FRUEH, SPAET, NACHT, GRUEN, BLAU, REGELN } from "./dienst.mjs";
import { berlinTag, tagPlus, dienstAdresse } from "../welt.mjs";
import { fahrt, mvg, dbKey } from "./s4.mjs";

const kurz = t => (t ?? "").replace(/\s+/g, " ").trim();
const H = 3600e3, MIN = 60e3;
// warten, bis Dienste da sind – und die Namen aus der Auswahl (kommen danach), wenn „namen“ gesetzt ist
const da = (s, { namen = true, termin = "", was = "Übersicht mit Diensten" } = {}) => s.warte((n, tm) => { const w = document.querySelector("#werwo"), k = document.querySelector("#tageskarten");
  return w?.children.length > 0 && k?.children.length > 0 && (!n || /Alex/.test(w.textContent)) && (!tm || document.querySelector("#heute").textContent.includes(tm)); }, { frist: 15000, was }, namen, termin);
const t = async (s, q) => kurz(await s.text(q)).replace(/\u00ad/g, "");
const karten = s => s.js(() => [...document.querySelectorAll("#tageskarten a.tn")].map(x => (x.classList.contains("gf") ? "★ " : "") + [...x.children].map(c => c.innerText.replace(/\s+/g, " ").replace(/­/g, "").trim()).join(" | ")));
// Katzinger-Figuren: wo, welche Gruppe, welche Haltung/Stimmung; „außerhalb“, wenn eine Figur nicht ganz im Bild steht
const katzen = s => s.js(() => [...document.querySelectorAll(".kzg:not(.ab)")].map(g => { const f = [...g.querySelectorAll("svg.kz")];
  const drin = f.length > 0 && f.every(x => { const b = x.getBoundingClientRect(); return b.width > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1; });
  return (g.closest("#night") ? "Nacht: " : g.closest("#kz") ? "" : "fremd: ") + g.className.replace(/\bkzg\b|\bauf\b/g, "").trim() + "[" + f.map(x => x.getAttribute("class").replace(/^kz /, "")).join(", ") + "]" + (drin ? "" : " außerhalb"); }));
const eigen = (U, wochen = {}) => ({ v: 1, wochen, geaendert: U - 5000, namen: { du: "Alex", sie: "Kim" } });

const szene = s => s.js(() => { const k = document.querySelector("#kz");
  return ["dampf", "tropf", "herz", "konf", "zzz", "arm"].filter(c => k.querySelector(".kzg:not(.ab) ." + c)); });
// Kopfschmuck zur Jahreszeit (Mütze, Kürbis, Hütchen) an den sichtbaren Figuren
const schmuck = s => s.js(() => [...document.querySelectorAll(".kzg:not(.ab) .deko")].map(x => (x.closest("#night") ? "Nacht: " : "") + x.getAttribute("class").replace(/^deko /, "")));
const PRIVAT = ["· Früh", "Früh A", "Spät B", "Frühdienst", "Spätdienst", "Schulung", "Alex", "Kim", "Bergtour", "Feierabend in", "Losfahren in", "06:13", "14:27", "13:42", "21:56", "beide zu Hause", "Januar 2027", "12:34", 'aria-pressed="true" aria-label="Do'];
// was von den privaten Merkmalen irgendwo in der Seite steht (sichtbar oder nicht)
const privatDrin = s => s.js(m => { const h = document.documentElement.innerHTML; return m.filter(x => h.includes(x)); }, PRIVAT);
// die acht Seiten, dazu alte Adressen: #pr und #baeder wählen ihren Teil der Auslastung, #robby führt zum Saugroboter in „Haushalt“
const REITER = ["start", "dienst", "steuern", "haushalt", "freizeit", "pr", "auslastung", "baeder", "wetter", "s4", "robby"];
const l0 = l => { const { privatPin, kalenderPass, wegPass, ...rest } = l; return rest; };   // PIN und Passwörter bleiben laut README auf dem Gerät
// im Prüflauf warten, bis der nachgestellte Dienst etwas bekommen hat (kein fester Schlaf: fragt nach, bis es so weit ist)
const bis = async (fn, was, frist = 8000) => { const ende = Date.now() + frist; while (!fn()) { if (Date.now() > ende) throw new Error("Frist abgelaufen: " + was); await new Promise(r => setTimeout(r, 20)); } };
const meldung = s => s.js(() => document.querySelector("#toast").hidden ? "" : document.querySelector("#toast-t").textContent);

export default async function (p) {
  const U = p.UHR, HE = berlinTag(U), T = n => tagPlus(HE, n), MO = T(-2);       // Mittwoch, 13.01.2027, 10:30 Uhr; MO = Montag dieser Woche
  const kalender = U => termine(U, [[0, "Stadtfest"], [0, "Zahnarzt " + BOESE, "16:30", "17:15"], [1, "Chorprobe", "19:00", "20:30", GRUEN], [2, "Urlaub Bergtour", null, null, GRUEN], [4, "Urlaub", null, null, BLAU]]);
  const woche = U => dienste(U, [[0, ...FRUEH], [1, ...SPAET], [2, "O"], [3, "", null, null, { gesperrt: true, bem: "Schulung" }], [4, "Urlaub"]],
    { konto: { stand: new Date(U).toISOString(), zeitraum: "Januar 2027", z: [{ k: "Z1", m: 754 }] } });

  // ---------- freigeschaltet, ein gewöhnlicher Mittwoch: Fokus, Heute-Karte, nächste Tage, Fahrzeit, Figuren, Breiten
  {
    const d = speicher({ uhr: U, privat: woche(U), kalender: kalender(U), eigen: eigen(U) }), w = wegDienst({ uhr: U });
    const s = await p.seite({ quellen: [...d.quellen, ...w.quellen], speicher: angemeldet({ kal: true, weg: true }) });
    await da(s, { termin: "Zahnarzt" });
    p.eq("Fokus: was als Nächstes kommt", await t(s, "#fokus"), "Als Nächstes Alex: Feierabend in 3 h 57 Frühdienst bis 14:27");
    // „zurück ~14:55“ = Dienstende 14:27 + gemessene Fahrzeit 28 min; Kim ohne Auswahl im Büro, zurück laut Regel 17:40
    p.eq("Heute-Karte: beide mit Namen, Termine der Reihe nach, böser Titel wörtlich", await t(s, "#heute"),
      "Heute Mittwoch, 13. Januar Alex · Früh bis 14:27 · zurück ~14:55 Kim · Büro zurück ~17:40 ganzt. Stadtfest 15:00 ☂ Regen beginnt 60 % 16:30 Zahnarzt " + BOESE + " bis 17:15");
    p.eq("Heute-Karte: Zeile führt zum Dienst und ist vorlesbar", await s.js(() => { const a = document.querySelector("#werwo a.h-wer-a"); return [a.getAttribute("href"), a.getAttribute("aria-label")]; }),
      ["#dienst", "Heute – Alex: Früh bis 14:27 zurück ~14:55; Kim: Büro zurück ~17:40 – antippen für Dienst"]);
    p.eq("nächste Tage: Dienst, Abfahrt, Tag der zweiten Person, Termine; ★ = beide zu Hause", await karten(s),
      ["Do 14. | Spät 13:42–21:56 · los 12:49 | Büro | 19:00 Chorprobe", "★ Fr 15. | frei | Urlaub | –", "Sa 16. | gesperrt Schulung | Wochenende | –", "★ So 17. | Urlaub | Wochenende | ganzt. Urlaub"]);
    p.eq("nächste Tage: Kopfzeile mit Namen", await t(s, "#tageskarten .tn-k"), "Alex Kim Termine");
    p.eq("Pillen: weder „Privat · PIN“ noch „Besuch“", [await s.sichtbar("#pill-duty"), await s.sichtbar("#pill-besuch")], [false, false]);
    p.wahr("nichts eingeschleust", await sauber(s));
    // Arbeitsweg: Passwort nur im Kopf, gefragt wird nur mit der Ankunftszeit (morgen 13:42 − 25 min), nichts davon steht in der Seite
    const a = s.an("katzingers-weg.").filter(x => x.methode === "GET");
    p.eq("Arbeitsweg: Abfrage", [a.map(x => new URL(x.url).pathname + new URL(x.url).search), a.every(x => x.kopf["x-castle-pass"] === WEG_PASS && x.kopf["x-castle-geraet"] === w.gesehen[0].geraet), /^[0-9a-f]{32}$/.test(w.gesehen[0].geraet)],
      [["/verkehr?ankunft=2027-01-14T12%3A17%3A00.000Z"], true, true]);
    p.eq("keine Geheimnisse in der Seite", await s.js(m => m.filter(x => document.documentElement.innerHTML.includes(x)), [PIN, KAL_PASS, WEG_PASS, zugangSchluessel(PIN, "privat")]), []);
    const roh = JSON.stringify(l0(await lager(s)));
    p.eq("Speicher des Geräts: kein Klartext von Diensten, Terminen, Namen", ["Früh A", "Zahnarzt", "Chorprobe", '"du"', "Bergtour", "wochen"].filter(x => roh.includes(x)), []);
    // Figuren: eine ruhige Katze, dazu das kleine Paar am nächsten gemeinsamen freien Tag
    await s.warte(() => document.querySelectorAll("#kz .kzg:not(.ab)").length === 2, { was: "Figuren" });
    p.eq("Figuren: ruhige Katze und Vorfreude-Paar", await katzen(s), ["[p-sitz s-ruhig]", "[p-sitz s-froh, p-sitz s-froh, kz]"]);
    await s.js(() => { document.querySelectorAll("#kz .kzg").forEach(g => { g.__selbe = true; }); });
    await s.zeit(60e3);
    p.eq("eine Minute später: Restzeit zählt herunter", await t(s, "#fokus"), "Als Nächstes Alex: Feierabend in 3 h 56 Frühdienst bis 14:27");
    p.eq("Figuren bleiben dieselben (kein Neuaufbau beim Neuzeichnen)", await s.js(() => [...document.querySelectorAll("#kz .kzg:not(.ab)")].map(g => g.__selbe === true)), [true, true]);
    for (const [b, h] of [[1024, 768], [820, 1180], [1180, 820]]) {
      await s.groesse(b, h); await s.zeit(1000);
      await s.warte(() => document.querySelectorAll("#kz .kzg:not(.ab)").length > 0, { was: "Figuren bei " + b });
      p.eq(`${b}×${h}: kein Querrollen, Figuren im Bild`, [await passtBreite(s), (await katzen(s)).filter(x => /außerhalb/.test(x))], [true, []]);
    }
    await s.groesse(390, 844); await s.zeit(1000);
    await s.warte(() => !document.querySelector("#kz .kzg:not(.ab)"), { was: "Figuren weg am Handy" });
    p.eq("Handy: kein Querrollen, keine Figuren, Karten da", [await passtBreite(s), await katzen(s), (await karten(s)).length], [true, [], 4]);
    await s.groesse(1180, 820); await s.zeit(1000);
    await s.warte(() => document.querySelector("#kz .kzg:not(.ab)"), { was: "Figuren wieder da" });
    await s.gehe("wetter"); await s.warte(() => !document.querySelector("#kz .kzg:not(.ab)"), { was: "Figuren weg auf anderem Reiter" });
    p.eq("anderer Reiter: keine Figuren", await katzen(s), []);
    await s.gehe("start");
    await s.tippe("#werwo a.h-wer-a"); p.eq("Tipp auf die Heute-Zeile: Dienst-Seite", await s.js(() => location.hash), "#dienst");
    await s.gehe("start"); await s.tippe('#tageskarten a.tn[data-d="' + T(1) + '"]'); p.eq("Tipp auf einen Tag: Dienst-Seite", await s.js(() => location.hash), "#dienst");
    await s.zu();
  }

  // ---------- ohne PIN: Kachel statt Diensten; nur mit Kalender-Passwort: Termine, aber nichts vom Dienstplan
  {
    const d = speicher({ uhr: U, privat: woche(U), kalender: kalender(U), eigen: eigen(U) });
    const s = await p.seite({ quellen: d.quellen });
    await s.warte(() => document.querySelector("a.kachel[data-pin]") && /Regen/.test(document.querySelector("#heute").textContent), { was: "PIN-Kachel und Wetterzeile" });
    p.eq("ohne PIN: Kachel, Pille, leere Karten", [await t(s, "#fokus-kacheln a.kachel[data-pin]"), await t(s, "#pill-duty"), await t(s, "#werwo"), await t(s, "#tageskarten"), await t(s, "#heute")],
      ["Dienste & Homeoffice PIN antippen zum Freischalten", "Privat · PIN", "", "", "Heute Mittwoch, 13. Januar 15:00 ☂ Regen beginnt 60 %"]);
    p.eq("ohne PIN: nichts Privates, nichts Geschütztes abgerufen", [await privatDrin(s), d.gesehen], [[], []]);
    await s.warte(() => document.querySelector("#kz .kzg:not(.ab)"), { was: "Figur" });
    p.eq("ohne PIN: nur die ruhige Katze", await katzen(s), ["[p-sitz s-ruhig]"]);
    await s.tippe("a.kachel[data-pin]"); await s.warte(() => document.querySelector("#pin-input").getBoundingClientRect().width > 0, { was: "Dienst-Seite offen" }); await s.zeit(100);
    p.eq("Tipp auf die Kachel: Dienst-Seite, PIN-Feld im Fokus", [await s.js(() => location.hash), await s.js(() => document.activeElement?.id)], ["#dienst", "pin-input"]);
    await s.zu();
  }
  {
    const d = speicher({ uhr: U, privat: woche(U), kalender: kalender(U), eigen: eigen(U) });
    const s = await p.seite({ quellen: d.quellen, speicher: { kalenderPass: JSON.stringify(KAL_PASS) } });
    await s.warte(() => /Zahnarzt/.test(document.querySelector("#heute").textContent), { frist: 15000, was: "Termine" });
    p.eq("nur Kalender: Termine ja, Dienste nein", [await t(s, "#heute"), await t(s, "#werwo"), await karten(s), await t(s, "#fokus-kacheln a.kachel[data-pin]")],
      ["Heute Mittwoch, 13. Januar ganzt. Stadtfest 15:00 ☂ Regen beginnt 60 % 16:30 Zahnarzt " + BOESE + " bis 17:15", "", ["Do 14. | 19:00 Chorprobe"], "Dienste & Homeoffice PIN antippen zum Freischalten"]);
    p.eq("nur Kalender: Urlaub und Namen bleiben verborgen", (await privatDrin(s)).filter(x => x !== "Zahnarzt"), []);
    p.eq("nur Kalender: kein Abruf mit PIN-Schlüssel", d.gesehen.filter(x => x.pfad !== "/blob/kalender" && x.pfad !== "/blob/kater").map(x => x.pfad), []);
    await s.zu();
  }

  // ---------- gesperrte Tage mit Vermutung des Abgleichs (Feld „vm“): blass mit „?“; Losfahren, Nachtanzeige und „beide zu Hause“ rechnen nicht damit
  {
    const zu = (vm, mehr = {}) => ["", null, null, { gesperrt: true, vm, ...mehr }], V = { von: "13:42", bis: "21:56", bem: "Halle-01" }, VN = { von: "21:18", bis: "06:36", bem: "Halle-02" };
    const bild = async (uhr, tage, mehr = {}) => {
      const d = speicher({ uhr, privat: dienste(uhr, tage), eigen: eigen(uhr, { [MO]: { 4: "F", 5: "F" } }) }), w = wegDienst({ uhr });
      const s = await p.seite({ uhr, quellen: [...d.quellen, ...w.quellen], speicher: angemeldet({ weg: true }), ...mehr });
      return { s, d, w };
    };
    // heute gesperrt, morgen vermutlich Spät, Freitag vermutlich frei (zweite Person frei), Samstag offen und dazu vermutlich Nacht, Sonntag ohne Vermutung
    let { s } = await bild(U, [[0, ...zu(V)], [1, ...zu(V)], [2, ...zu({ frei: true })], [3, ...FRUEH], [3, ...zu(VN)], [4, ...zu(undefined, { bem: "Schulung" })]]);
    await da(s); await s.zeit(3000);
    p.eq("vermutet: nächste Tage mit „?“, zusätzlicher Dienst als eigene Angabe, nie „beide zu Hause“", await karten(s),
      ["Do 14. | Spät? vermutlich 13:42–21:56 | frei | –", "Fr 15. | frei? vermutlich | frei | –", "Sa 16. | Früh 06:13–14:27 · vermutlich 21:18–06:36 | Wochenende | –", "So 17. | gesperrt Schulung | Wochenende | –"]);
    p.eq("vermutet: heute ohne Abfahrt und Heimweg, kein Fokus, keine Kachel", [await t(s, "#werwo"), await t(s, "#fokus"), /Autofahrt|nächster Dienst/.test(await t(s, "#fokus-kacheln"))], ["Alex · Spät? vermutlich 13:42–21:56 Kim · Büro zurück ~17:40", "", false]);
    // gefragt wird nur zum nächsten offenen Dienst (Samstag 06:13 − 25 min)
    p.eq("vermutet: keine Fahrzeit-Abfrage dafür", s.an("katzingers-weg.").filter(x => x.methode === "GET").map(x => new URL(x.url).search), ["?ankunft=2027-01-16T04%3A48%3A00.000Z"]);
    await s.warte(() => document.querySelector("#kz .kzg:not(.ab)"), { was: "Figur" });
    p.eq("vermutet: die ruhige Katze, kein Paar", await katzen(s), ["[p-sitz s-ruhig]"]);
    for (const [b, h] of [[1024, 768], [820, 1180], [390, 844]]) { await s.groesse(b, h); p.wahr(`vermutet: kein Querrollen bei ${b}×${h}`, await passtBreite(s)); }
    await s.zu();
    // Kachel „nächster Dienst“ (erst nach heute und vier Tagen): der vermutete, wenn er vor dem nächsten offenen liegt
    const FREI = [0, 1, 2, 3, 4].map(n => [n, "O"]);
    for (const [name, tage, soll] of [
      ["vermutet vor dem offenen", [[5, ...zu(V)], [6, ...FRUEH]], "Alex · nächster Dienst Mo 13:42? Mo 18.01. · vermutlich Spätdienst bis 21:56"],
      ["offen vor dem vermuteten", [[5, ...FRUEH], [6, ...zu(V)]], "Alex · nächster Dienst Mo 06:13 Mo 18.01. · Frühdienst bis 14:27"],
      ["gesperrt ohne Vermutung oder vermutlich frei", [[5, ...zu()], [6, ...zu({ frei: true })], [7, ...SPAET]], "Alex · nächster Dienst Mi 13:42 Mi 20.01. · Spätdienst bis 21:56"]]) {
      ({ s } = await bild(U, [...FREI, ...tage])); await da(s);
      p.eq("Kachel „nächster Dienst“: " + name, (await s.js(() => [...document.querySelectorAll("#fokus-kacheln .kachel")].map(x => x.innerText.replace(/\s+/g, " ").trim()))).filter(x => /nächster Dienst/.test(x)), [soll]);
      await s.zu();
    }
    // Besuchsmodus: nichts davon in der Seite, auf keinem der beiden Reiter
    ({ s } = await bild(U, [[0, ...zu(V)], [1, ...zu(V)], [5, ...zu(VN)]], { speicher: { ...angemeldet(), besuch: "true" } }));
    await s.warte(() => document.querySelector("#kz .kzg:not(.ab)"), { was: "Besuch: Figur" }); await s.zeit(2000);
    const offenbar = () => s.js(() => ["vermutlich", "13:42", "Spät?", "Halle-0"].filter(x => document.documentElement.innerHTML.includes(x)));
    const erst = await offenbar(); await s.gehe("dienst");
    p.eq("Besuchsmodus: keine Vermutung in der Seite", [await s.sichtbar("#dn-sperre-t"), erst, await offenbar()], [true, [], []]);
    await s.zu();
  }

  // ---------- beide frei: Hervorhebung und das Katzenpaar je nach Tageszeit und Anlass
  {
    const frei = async (uhr, kal, erwartet, name, mehr = {}) => {
      const h = berlinTag(uhr), mo = tagPlus(h, -((new Date(h + "T12:00:00Z").getUTCDay() + 6) % 7)), wt = (new Date(h + "T12:00:00Z").getUTCDay() + 6) % 7 + 1;
      const d = speicher({ uhr, privat: dienste(uhr, [[0, "O"], [1, ...FRUEH]]), kalender: kal ? termine(uhr, kal) : null, eigen: eigen(uhr, { [mo]: { [wt]: "F" } }) });
      const s = await p.seite({ uhr, quellen: d.quellen, speicher: angemeldet({ kal: !!kal }), ...mehr });
      await da(s, { termin: kal ? kal[0][1] : "" });
      await s.warte(() => document.querySelector("#kz .kzg:not(.ab) svg.p-sitz + svg.p-sitz, #kz .kzg:not(.ab) .kzw + .kzw"), { was: "Katzenpaar (" + name + ")" }).catch(() => {});
      p.eq("beide frei, " + name, [await katzen(s), await szene(s)], erwartet);
      return s;
    };
    let s = await frei(U, null, [["[p-sitz s-froh, p-sitz s-froh, kz]"], ["herz"]], "Vormittag: Paar mit Herz");
    p.eq("beide frei: Heute-Karte hebt es hervor", [await t(s, "#heute"), await s.js(() => [document.querySelector("#heute").classList.contains("gf"), document.querySelector("#heute-ft").textContent])],
      ["Heute Mittwoch, 13. Januar beide zu Hause Alex · frei Kim · frei 15:00 ☂ Regen beginnt 60 %", [true, "beide zu Hause"]]);
    p.eq("beide frei: Fokus und Kacheln", [await t(s, "#fokus"), await t(s, "#fokus-kacheln")], ["", "S4 Innenstadt Abfahrten nicht abrufbar"]);   // die MVG ist in dieser Welt aus
    // Figuren hängen an der Übersicht: Besuch an → winkende Katze statt Paar (ohne PIN-Daten), siehe Besuchsmodus unten
    await s.js(() => { document.querySelector("#kz .kzg:not(.ab)").__selbe = true; }); await s.zeit(30e3);
    p.eq("Paar bleibt beim Neuzeichnen dasselbe", await s.js(() => [...document.querySelectorAll("#kz .kzg:not(.ab)")].map(g => g.__selbe === true)), [true]);
    for (const [b, h] of [[1024, 768], [820, 1180]]) { await s.groesse(b, h); await s.zeit(1000); await s.warte(() => document.querySelector("#kz .kzg:not(.ab)"), { was: "Paar bei " + b });
      p.eq(`Paar im Bild bei ${b}×${h}`, [(await katzen(s)).length, (await katzen(s)).filter(x => /außerhalb/.test(x))], [1, []]); }
    await s.zu();
    s = await frei(U - 2 * H, null, [["[p-sitz s-froh, p-sitz s-froh, kz, kz, kz]"], ["dampf", "herz"]], "08:30 Uhr: Frühstück mit zwei dampfenden Tassen"); await s.zu();
    s = await frei(U + 7 * H, [[0, "Kino Probefilm", "20:00", "22:00"]], [["[p-sitz s-froh, p-sitz s-froh, kz, kz]"], ["herz"]], "Kino am Abend: Popcorn und Herz"); await s.zu();
    s = await frei(U, [[0, "Geburtstag Tante"]], [["[p-sitz s-feiert, p-sitz s-feiert]"], ["konf"]], "Geburtstag: Feier mit Konfetti"); await s.zu();
    s = await frei(U + 7 * H, [[0, "Konzert im Park", "19:30", "22:00"]], [["[p-sitz s-musik, p-sitz s-musik]"], []], "Konzert am Abend: Kopfhörer"); await s.zu();
    // Dezember: beide mit Weihnachtsmütze; mit Feier-Hütchen (Geburtstag) keine Mütze darüber
    const DEZ = Date.UTC(2026, 11, 9, 9, 30);   // Mittwoch, 9.12.2026, 10:30 Uhr
    s = await frei(DEZ, null, [["[p-sitz s-froh, p-sitz s-froh, kz]"], ["herz"]], "Dezember: Paar mit Herz");
    p.eq("Dezember: beide tragen die Weihnachtsmütze", await schmuck(s), ["deko-muetze", "deko-muetze"]); await s.zu();
    s = await frei(DEZ, [[0, "Geburtstag Tante"]], [["[p-sitz s-feiert, p-sitz s-feiert]"], ["konf"]], "Dezember mit Geburtstag: Feier");
    p.eq("Dezember mit Feier: Hütchen der Feier, keine Mütze darüber", await schmuck(s), []); await s.zu();
    s = await frei(Date.UTC(2026, 8, 23, 8, 30), null, [["[p-sitz s-froh, p-sitz s-froh, kz]"], ["herz"]], "Wiesn: Paar mit Herz");   // Mittwoch, 23.9.2026, 10:30 Uhr
    p.eq("Wiesn: beide mit Trachtenhut", await schmuck(s), ["deko-wiesn", "deko-wiesn"]); await s.zu();
  }

  // ---------- Kopfschmuck zur Jahreszeit: Katzinger (ohne PIN sitzt er ruhig auf „Heute“); nicht in der Nachtanzeige
  {
    const am = (j, m, t, h = 10, mi = 30) => Date.UTC(j, m - 1, t, h - 1, mi);   // Berliner Winterzeit
    const blick = async (uhr, o = {}) => {
      const s = await p.seite({ uhr, ...o });
      if (o.termin) await s.warte(tm => document.querySelector("#heute").textContent.includes(tm), { frist: 15000, was: "Termin" }, o.termin);
      await s.warte(() => document.querySelector("#kz .kzg:not(.ab) svg.kz"), { was: "Katzinger" }); await s.zeit(500);
      return s;
    };
    for (const [name, uhr, soll] of [["1. Dezember: Weihnachtsmütze", am(2026, 12, 1), ["deko-muetze"]], ["26. Dezember: noch die Mütze", am(2026, 12, 26), ["deko-muetze"]],
      ["27. Dezember: nichts", am(2026, 12, 27), []], ["Silvester: Hütchen", am(2026, 12, 31), ["deko-huetchen"]], ["Neujahr: Hütchen", am(2027, 1, 1), ["deko-huetchen"]],
      ["30. November: nichts", am(2026, 11, 30), []], ["Halloween: Kürbis", am(2026, 10, 31), ["deko-kuerbis"]], ["1. November: nichts", am(2026, 11, 1), []],
      // Ostern 2027: Karfreitag 26.3., Ostermontag 29.3.
      ["Gründonnerstag: nichts", am(2027, 3, 25), []], ["Karfreitag: Hasenohren", am(2027, 3, 26), ["deko-hase"]], ["Ostermontag: Hasenohren", am(2027, 3, 29), ["deko-hase"]], ["Dienstag nach Ostern: nichts", am(2027, 3, 30), []],
      // Wiesn 2026: 19.9.–4.10.; 2028 fällt der erste Sonntag im Oktober auf den 1. – dann bis 3.10.
      ["Tag vor der Wiesn: nichts", am(2026, 9, 18), []], ["erster Wiesn-Tag: Trachtenhut", am(2026, 9, 19), ["deko-wiesn"]], ["letzter Wiesn-Tag: Trachtenhut", am(2026, 10, 4), ["deko-wiesn"]],
      ["Tag nach der Wiesn: nichts", am(2026, 10, 5), []], ["Wiesn 2028 beginnt am 16.9.", am(2028, 9, 16), ["deko-wiesn"]], ["Wiesn 2028 bis 3. Oktober", am(2028, 10, 3), ["deko-wiesn"]], ["4.10.2028: nichts", am(2028, 10, 4), []]]) {
      const s = await blick(uhr);
      p.eq("Kopfschmuck " + name, [await katzen(s), await schmuck(s)], [["[p-sitz s-ruhig]"], soll]);
      await s.zu();
    }
    // Mitternacht ohne Neuladen: die Mütze kommt mit dem 1. Dezember (ohne PIN gibt es keine Nachtanzeige)
    let s = await blick(am(2026, 11, 30, 23, 58));
    p.eq("30.11., 23:58: noch nichts", await schmuck(s), []);
    await s.zeit(3 * MIN); await s.warte(() => document.querySelector("#kz .kzg:not(.ab) .deko"), { was: "Mütze nach Mitternacht" }).catch(() => {});
    p.eq("nach Mitternacht: Mütze ohne Neuladen", [await katzen(s), await schmuck(s)], [["[p-sitz s-ruhig]"], ["deko-muetze"]]);
    await s.zu();
    // Geburtstag im Kalender: nur ein Termin von heute zählt
    for (const [name, tag, soll] of [["Geburtstag heute: Hütchen", 0, ["deko-huetchen"]], ["Geburtstag morgen: nichts", 1, []]]) {
      const d = speicher({ uhr: U, kalender: termine(U, [[0, "Stadtfest"], [tag, "Geburtstag Kim"]]) });
      s = await blick(U, { quellen: d.quellen, speicher: { kalenderPass: JSON.stringify(KAL_PASS) }, termin: "Stadtfest" });
      p.eq(name, [await katzen(s), await schmuck(s)], [["[p-sitz s-ruhig]"], soll]);
      await s.zu();
    }
    // Nachtanzeige im Dezember: die Katze an der Uhr schläft ohne Mütze
    const UN = am(2026, 12, 9, 22, 20);
    const d = speicher({ uhr: UN, privat: dienste(UN, [[0, ...FRUEH], [1, ...FRUEH]]), eigen: eigen(UN) });
    s = await p.seite({ uhr: UN, quellen: d.quellen, speicher: angemeldet() });
    await s.warte(() => document.querySelector("#night .kzg"), { frist: 15000, was: "Katze an der Nachtuhr" });
    p.eq("Nacht im Dezember: Katze an der Uhr ohne Mütze", [await katzen(s), await schmuck(s)], [["Nacht: [p-lieg s-ruhig]"], []]);
    await s.zu();
  }

  // ---------- Losfahren: geschätzt, live mit Stau, überfällig
  {
    const UL = U + 24 * H + 100 * MIN;   // Donnerstag 12:10 Uhr, Spätdienst 13:42 → Ankunft 13:17, live ab 12:17
    const d = speicher({ uhr: UL, privat: dienste(UL, [[0, ...SPAET], [1, ...FRUEH]]), eigen: eigen(UL) }), w = wegDienst({ uhr: UL, minuten: 31, stau: 0 });
    const s = await p.seite({ uhr: UL, quellen: [...d.quellen, ...w.quellen], speicher: angemeldet({ weg: true }) });
    await da(s); await s.zeit(3000); await s.warte(() => /31 min/.test(document.querySelector("#fokus-kacheln").textContent), { was: "Fahrzeit gemessen" });
    p.eq("über 60 min vor der Ankunft: gemessene Fahrzeit als Schätzung", [await t(s, "#fokus"), await t(s, "#fokus-kacheln .kachel"), await t(s, "#werwo")],
      ["Gleich los · Spätdienst 13:42 Losfahren in 36 min ca. um 12:46", "Autofahrt 31 min geschätzt · live ab 60 min vorher", "Alex · Spät 13:42–21:56 · los 12:46 Kim · Büro zurück ~17:40"]);
    w.jetzt = UL + 10 * MIN; w.minuten = 37; w.stau = 9;
    await s.zeit(10 * MIN); await s.warte(() => /37 min/.test(document.querySelector("#fokus-kacheln").textContent), { was: "live" });
    p.eq("im Fenster: live mit Stau, Abfahrt entsprechend früher", [await t(s, "#fokus"), await t(s, "#fokus-kacheln .kachel")], ["Gleich los · Spätdienst 13:42 Losfahren in 20 min um 12:40", "Autofahrt 37 min davon 9 min Stau"]);
    p.eq("Arbeitsweg: immer nur die Ankunftszeit gefragt", [...new Set(w.gesehen.map(x => x.pfad + x.suche))], ["/verkehr?ankunft=2027-01-14T12%3A17%3A00.000Z"]);
    p.eq("Arbeitsweg: nichts vom Weg außer Minuten steht in der Seite", await s.js(m => m.filter(x => document.documentElement.innerHTML.includes(x)), [WEG_PASS, "ankunft", "katzingers-weg"]), []);
    w.jetzt = UL + 32 * MIN; await s.zeit(22 * MIN);   // 12:42 Uhr
    p.eq("Abfahrtszeit vorbei", [await t(s, "#fokus"), await t(s, "#fokus-kacheln .kachel")], ["Gleich los · Spätdienst 13:42 Jetzt losfahren! um 12:40", "Autofahrt 37 min davon 9 min Stau"]);
    w.aus = true; await s.zeit(2 * MIN);
    p.eq("Arbeitsweg fällt aus: zurück zur Schätzung, kein Absturz", [await t(s, "#fokus"), await t(s, "#fokus-kacheln .kachel")], ["Gleich los · Spätdienst 13:42 Jetzt losfahren! ca. um 12:40", "Autofahrt 37 min geschätzt · live ab 60 min vorher"]);
    await s.zu();
  }
  {
    // Arbeitsweg-Dienst lehnt das Passwort ab bzw. fällt aus: Schätzung aus der Regel (35 min), kein Absturz
    const UL = U + 24 * H + 60 * MIN;   // Donnerstag 11:30 Uhr
    const d = speicher({ uhr: UL, privat: dienste(UL, [[0, ...SPAET]]), eigen: eigen(UL) }), w = wegDienst({ uhr: UL, pass: "passwort-2-neu" });
    const s = await p.seite({ uhr: UL, quellen: [...d.quellen, ...w.quellen], speicher: angemeldet({ weg: true }) });
    await da(s); await s.zeit(3000); await s.warte(() => localStorage.getItem("wegPass") === '""', { was: "Passwort verworfen" });
    p.eq("Arbeitsweg-Passwort falsch: Schätzung, Passwort vom Gerät entfernt", [await t(s, "#fokus"), await t(s, "#fokus-kacheln .kachel"), (await lager(s)).wegPass],
      ["Gleich los · Spätdienst 13:42 Losfahren in 1 h 12 ca. um 12:42", "Autofahrt 35 min geschätzt · live ab 60 min vorher", '""']);
    await s.zu();
  }

  // ---------- eine Kachel und die S4-Leiste nebeneinander: beide müssen los (dein Auto, S4 gestört, Bus) · ohne PIN mit Zeiten der DB
  {
    const GROESSEN = [[1180, 820], [1024, 768], [820, 1180], [390, 844]];
    // Texte der Leiste, die sich überdecken oder aus ihr herausragen; Luft unter der letzten Zeile (px)
    const leiste = s => s.js(() => { const z = document.querySelector("#fokus-kacheln .abf-z"), r = z.getBoundingClientRect(), k = [...z.children].map(e => { const b = document.createRange(); b.selectNodeContents(e); return [e.innerText.replace(/\s+/g, " ").trim(), b.getBoundingClientRect()]; });
      const f = k.filter(([, b]) => b.left < r.left || b.right > r.right || b.bottom > r.bottom).map(([x]) => x + " ragt heraus");
      k.forEach(([x, a], i) => k.slice(i + 1).forEach(([y, b]) => { if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) f.push(x + " über " + y); }));
      return [f, r.bottom - Math.max(...k.map(([, b]) => b.bottom)) >= 6]; });
    const UB = U - 175 * MIN;   // Mittwoch 07:35 Uhr: Dienst 08:50, los 07:50; die S4 im Zeitfenster der Regeln
    const d = speicher({ uhr: UB, eigen: eigen(UB), privat: dienste(UB, [[0, "Tag D", "08:50", "17:00"], [1, ...FRUEH]], { ort: { halte: [{ id: "de:09162:9999", linie: "X99", halt: "Musterweg" }] } }) });
    const bus = [6, 26].map(m => fahrt(UB, m, { transportType: "BUS", label: "X99", destination: "Beispielplatz" })), s4 = [fahrt(UB, 4), fahrt(UB, 24, { delayInMinutes: 7 }), fahrt(UB, 44, { cancelled: true })];
    let s = await p.seite({ uhr: UB, quellen: [...d.quellen, ...mvg(a => a.url.searchParams.get("transportTypes") === "BUS" ? bus : s4)], speicher: angemeldet() });
    await da(s); await s.warte(() => document.querySelector("#fokus .bus-z"), { was: "Bus im Fokus" });
    p.eq("beide müssen los: Fokus mit Bus, Auto als Kachel, S4 mit Gleis und späterer Fahrt", [await t(s, "#fokus h1"), await t(s, "#fokus .bus-z"), await t(s, "#fokus-kacheln .kachel"), await t(s, "#fokus-kacheln .abf-z")],
      ["Alex in 15 min · Kim in 4 min", "Bus statt S4 X99 → Beispielplatz in 6 min ab Musterweg · dann 08:01", "Alex · Auto 15′ losfahren 07:50 · an 08:25", "4′ 07:39 31′ 07:59 +7 Gl. 2 · auch 08:19 fällt aus"]);
    for (const [b, h] of GROESSEN) { await s.groesse(b, h); await s.zeit(1000); p.eq(`beide müssen los (${b}×${h}): in der S4-Leiste überdeckt sich nichts`, await leiste(s), [[], true]); }
    await s.zu();
    s = await p.seite({ quellen: [[a => a.href === dienstAdresse("daten") + "/s4/db", { z: U - MIN, k: Object.fromEntries([12, 32, 52].map(m => [dbKey(U + m * MIN), { d: 7 * MIN }])) }],
      ...speicher({ uhr: U, privat: dienste(U, [[0, ...FRUEH]]) }).quellen, ...mvg([12, 32, 52].map(m => fahrt(U, m, { realtime: false })))] });
    await s.warte(() => /Quelle DB/.test(document.querySelector("#fokus-kacheln").textContent), { was: "Zeiten der DB" });
    p.eq("PIN-Kachel neben der S4-Leiste mit Zeiten der DB", [await t(s, "#fokus-kacheln .kachel"), await t(s, "#fokus-kacheln .abf-z")], ["Dienste & Homeoffice PIN antippen zum Freischalten", "S4 Innenstadt 19′ 10:42 +7 39′ 11:02 +7 59′ 11:22 +7 Quelle DB"]);
    for (const [b, h] of GROESSEN) { await s.groesse(b, h); await s.zeit(1000); p.eq(`PIN-Kachel (${b}×${h}): in der S4-Leiste überdeckt sich nichts`, await leiste(s), [[], true]); }
    await s.zu();
    // alle drei fallen aus: zu breit für eine Zeile neben der Kachel – die Fahrten bleiben beisammen, unter „S4 Innenstadt“
    s = await p.seite({ quellen: [...speicher({ uhr: U, privat: dienste(U, [[0, ...FRUEH]]) }).quellen, ...mvg([12, 32, 52].map(m => fahrt(U, m, { cancelled: true })))] });
    await s.warte(() => document.querySelectorAll("#fokus-kacheln .kachel+.abf-z .abf.aus").length === 3, { was: "drei Ausfälle neben der PIN-Kachel" });
    const lagen = () => s.js(() => { const m = e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }, l = m(document.querySelector("#fokus-kacheln .abf-l")), a = [...document.querySelectorAll("#fokus-kacheln .abf")].map(m); return [new Set(a).size, a[0] > l + 20]; });
    for (const [b, h, unter] of [[1920, 1080, false], ...GROESSEN.map(g => [...g, true])]) { await s.groesse(b, h); await s.zeit(1000);
      p.eq(`drei Ausfälle (${b}×${h}): die Fahrten stehen in einer Zeile, nichts überdeckt sich`, [await lagen(), await leiste(s)], [[1, unter], [[], true]]); }
    await s.groesse(1180, 820); await s.zeit(1000); await s.js(() => { document.querySelector("#fokus-kacheln")._html = ""; fokusZeigen(); });
    p.eq("drei Ausfälle, nur die Kacheln neu gezeichnet (wie bei einem neuen Musikstück): die Fahrten bleiben beisammen", await lagen(), [1, true]);
    await s.zu();
  }

  // ---------- Tageswechsel um Mitternacht
  {
    const UM = U + 13 * H + 20 * MIN;   // Mittwoch 23:50 Uhr
    const d = speicher({ uhr: UM, privat: dienste(UM, [[0, ...FRUEH], [1, "O"], [2, ...SPAET]], { regeln: {} }), eigen: eigen(UM) });   // ohne Regeln: keine Nachtanzeige
    const s = await p.seite({ uhr: UM, quellen: d.quellen, speicher: angemeldet() });
    await da(s);
    p.eq("23:50 Uhr", [await t(s, "#heute-dat"), await t(s, "#werwo"), (await karten(s))[0], await s.sichtbar("#night")],
      ["Mittwoch, 13. Januar", "Alex · Früh 06:13–14:27 Kim · Büro", "Do 14. | frei | Büro | –", false]);
    await s.zeit(11 * MIN);
    p.eq("00:01 Uhr: der neue Tag", [await t(s, "#heute-dat"), await t(s, "#werwo"), (await karten(s))[0]], ["Donnerstag, 14. Januar", "Alex · frei Kim · Büro", "Fr 15. | Spät 13:42–21:56 · los ca. 12:32 | Büro | –"]);
    await s.zu();
  }

  // ---------- Wochenende, Feiertag, Sommerzeit
  {
    const US = Date.UTC(2027, 2, 27, 9, 30);   // Samstag, 27.03.2027, 10:30 Uhr; in der Nacht beginnt die Sommerzeit, Montag ist Ostermontag
    const d = speicher({ uhr: US, privat: dienste(US, [[0, ...FRUEH], [1, ...NACHT], [2, ...FRUEH], [3, "O"], [4, ...SPAET]]), eigen: eigen(US, { "2027-03-29": { 2: "H", 3: "K" } }) });
    const s = await p.seite({ uhr: US, quellen: d.quellen, speicher: angemeldet() });
    await da(s);
    p.eq("Samstag: zweite Person hat Wochenende", await t(s, "#werwo"), "Alex · Früh bis 14:27 · zurück ~15:02 Kim · Wochenende");
    // Nachtdienst am Sonntag der Zeitumstellung, Ostermontag, dann Homeoffice (beide zu Hause) und krank aus der Auswahl
    p.eq("Sommerzeit, Feiertag, Homeoffice, krank in den nächsten Tagen", await karten(s),
      ["So 28. | Nacht 21:18–06:36 · los ca. 20:18 | Wochenende | –", "Mo 29. Ostermontag | Früh 06:13–14:27 | Feiertag Ostermontag | –", "★ Di 30. | frei | Homeoffice | –", "Mi 31. | Spät 13:42–21:56 | krank | –"]);
    // am Wochenende fragt die Übersicht nach der nächsten Woche – die Auswahl geht von hier aus
    p.eq("Wochenende: Frage nach der nächsten Woche", (await t(s, "#fokus")).startsWith("Nächste Woche planen Wo arbeitet Kim nächste Woche? Do, Fr noch offen Mo 29.03. Feiertag Ostermontag Di 30.03. Büro Homeoffice frei krank"), true);
    await s.tippe('#fokus button[data-ho="2027-04-01|H"]'); await s.zeit(1600);
    await bis(() => d.schreibt.length, "Auswahl gespeichert");
    p.eq("Auswahl von der Übersicht aus: verschlüsselt gespeichert, Frage zählt weiter", [d.eigenKlar.at(-1)?.wochen, (await t(s, "#fokus")).slice(0, 65)],
      [{ "2027-03-29": { 2: "H", 3: "K", 4: "H" } }, "Nächste Woche planen Wo arbeitet Kim nächste Woche? Fr noch offen"]);
    await s.zu();
  }

  // ---------- Besuchsmodus: ein Tipp an, nichts Privates auf irgendeinem Reiter, übersteht Neuladen, endet nur mit der PIN
  {
    const d = speicher({ uhr: U, privat: woche(U), kalender: kalender(U), kater: null, eigen: eigen(U, { [MO]: { 4: "H" } }) }), w = wegDienst({ uhr: U });
    const s = await p.seite({ quellen: [...d.quellen, ...w.quellen], speicher: angemeldet({ kal: true, weg: true }) });
    await da(s, { termin: "Zahnarzt" });
    await s.gehe("haushalt");
    p.eq("Knopf im Haushalt: aus", [await t(s, "#sp-besuch"), await s.js(() => document.querySelector("#sp-besuch").getAttribute("aria-pressed"))], ["Besuch Privates ausblenden", "false"]);
    await s.tippe("#sp-besuch");
    await s.warte(() => document.querySelector("#sp-besuch").getAttribute("aria-pressed") === "true", { was: "Besuch an" });
    p.eq("ein Tipp: an, Meldung", [await t(s, "#sp-besuch"), await meldung(s)], ["Besuch an – beenden mit Dienst-PIN", "Besuchsmodus an – Privates ist ausgeblendet"]);
    const l = await lager(s);
    p.eq("Gerät: PIN, Ablagen und PIN-Zugang entfernt", [Object.keys(l).filter(k => /privatPin|ablage:privat|ablage:eigen|falsch:privat/.test(k) && l[k] !== "null"), JSON.parse(l.zugang).privat ?? null, l.besuch], [[], null, "true"]);
    p.wahr("Gerät: weder PIN noch ihr Schlüssel bleiben zurück", !JSON.stringify(l).includes(PIN) && !JSON.stringify(l).includes(zugangSchluessel(PIN, "privat")));
    const vor = d.gesehen.length, vorW = w.gesehen.length;
    for (const r of REITER) {
      await s.gehe(r);
      p.eq(`Besuch, Reiter ${r}: nichts Privates in der Seite`, await privatDrin(s), []);
    }
    await s.gehe("start");
    p.eq("Besuch, Übersicht: Pille, kein Wer-ist-wo, keine Tageskarten mit Diensten", [await t(s, "#pill-besuch"), await t(s, "#werwo"), await karten(s), await s.js(() => !document.querySelector("#fokus-kacheln a.kachel[data-pin]"))], ["Besuch · beenden", "", ["Do 14. | 19:00 Chorprobe"], true]);
    // Termine aus dem Kalender bleiben (eigenes Passwort) – aber ohne Urlaub: der Freitag mit „Urlaub Bergtour“ fehlt oben
    p.eq("Besuch, Übersicht: Heute-Karte ohne Personen", await t(s, "#heute"), "Heute Mittwoch, 13. Januar ganzt. Stadtfest 15:00 ☂ Regen beginnt 60 % 16:30 Zahnarzt " + BOESE + " bis 17:15");
    await s.warte(() => document.querySelector("#kz .kzg:not(.ab) svg.s-besuch"), { was: "winkende Katze" });
    p.eq("Besuch: winkende Katze", [await katzen(s), await szene(s)], [["[p-sitz s-besuch]"], ["arm"]]);
    await s.gehe("dienst");
    p.eq("Besuch, Dienst-Seite: Hinweis, kein PIN-Feld, keine Auswahl", [await t(s, "#dn-sperre-t"), await s.sichtbar("#pin-form"), await s.sichtbar("#ho-wahl"), await s.sichtbar("#namen")],
      ["Besuchsmodus: Dienste und Homeoffice sind ausgeblendet – beenden mit der Dienst-PIN („Besuch · beenden“ oben rechts auf der Übersicht oder unter „Haushalt“).", false, false, false]);
    // übersteht Neuladen und die Zeit; nichts Geschütztes wird mit der PIN abgerufen
    await s.ruhe(80); await s.neuLaden(); await s.gehe("start"); await s.zeit(70e3);
    p.eq("Besuch nach Neuladen: bleibt an, nichts Privates", [await s.sichtbar("#pill-besuch"), await privatDrin(s), await t(s, "#werwo")], [true, [], ""]);
    p.eq("Besuch: kein Abruf mit PIN-Schlüssel, keine Fahrzeit-Abfrage", [d.gesehen.slice(vor).filter(x => x.key !== zugangSchluessel(KAL_PASS, "kalender") && x.key !== zugangSchluessel(KAL_PASS, "kater")).map(x => x.pfad), w.gesehen.length - vorW], [[], 0]);
    // beenden: nur mit der PIN
    // Fenster öffnen und abwarten, bis es steht (es blendet sich ein – ein Tipp träfe sonst daneben)
    const auf = async () => { await s.tippe("#pill-besuch"); await s.warte(() => !document.querySelector("#besuch-ende").hidden && !document.getAnimations().some(a => a.playState === "running" && a.effect?.target?.closest?.("#besuch-ende")), { was: "Fenster steht" }); };
    await auf();
    p.eq("Beenden: Fenster fragt nach der PIN", [await s.sichtbar("#besuch-ende"), await t(s, "#besuch-ende")], [true, "Besuch beenden Mit der Dienst-PIN kommen Dienste, Homeoffice und Urlaub zurück. Abbrechen Beenden"]);
    await s.tippe("#be-nein");
    p.eq("Abbrechen: bleibt an", [await s.sichtbar("#besuch-ende"), await s.sichtbar("#pill-besuch")], [false, true]);
    const ende = async pin => { if (!await s.sichtbar("#besuch-ende")) await auf(); await s.schreibe("#be-pin", pin); await s.tippe("#be-ok");
      await s.warte(() => document.querySelector("#besuch-ende").hidden || (document.querySelector("#be-err").textContent && !/Prüfe/.test(document.querySelector("#be-err").textContent)), { frist: 15000, was: "PIN geprüft" }); return t(s, "#be-err"); };
    p.eq("Beenden mit falscher PIN: bleibt an", [await ende("pin-9999-falsch"), await s.sichtbar("#pill-besuch"), await privatDrin(s)], ["PIN falsch – noch 4 Versuche. Der Besuchsmodus bleibt an.", true, []]);
    d.aus = true;
    p.eq("Beenden ohne Netz: bleibt an", [await ende(PIN), await s.sichtbar("#pill-besuch"), (await lager(s)).privatPin ?? "null"], ["Keine Verbindung zum Speicher – die PIN lässt sich gerade nicht prüfen. Der Besuchsmodus bleibt an.", true, "null"]);
    d.aus = false;
    p.eq("Beenden mit richtiger PIN", await ende(PIN), "");
    await da(s, { termin: "Zahnarzt" });
    p.eq("Besuch aus: Meldung, Pille weg, alles wieder da", [await meldung(s), await s.sichtbar("#pill-besuch"), await t(s, "#werwo"), (await lager(s)).besuch ?? "null", (await lager(s)).privatPin],
      ["Besuchsmodus aus – Dienste und Homeoffice sind wieder da", false, "Alex · Früh bis 14:27 · zurück ~14:55 Kim · Büro zurück ~17:40", "false", JSON.stringify(PIN)]);
    p.eq("Besuch aus: Urlaub und Auswahl wieder da", (await karten(s))[1], "★ Fr 15. | frei | Urlaub | –");
    await s.zu();
  }

  // ---------- Nachtanzeige
  {
    const UM2 = U - 8.5 * H, d = speicher({ uhr: UM2, privat: dienste(UM2, [[0, "O"], [1, ...FRUEH]]), eigen: eigen(UM2) });   // Mittwoch 02:00 Uhr
    const s = await p.seite({ uhr: UM2, quellen: d.quellen, speicher: angemeldet() });
    await da(s); await s.zeit(11e3);
    p.eq("02:00 Uhr: Dienst am Folgetag mit Wochentag statt „Morgen“", [await s.sichtbar("#night"), (await t(s, "#nt-rows")).replace(/^.*(?=NÄCHSTER DIENST)/, "")], [true, "NÄCHSTER DIENST 06:13–14:27 Donnerstag"]);
    await s.zu();
  }
  {
    const UN = U + 11 * H + 40 * MIN;   // Mittwoch 22:10 Uhr; Nacht laut Regeln 22:15–06:45
    const d = speicher({ uhr: UN, privat: dienste(UN, [[0, ...FRUEH], [1, ...FRUEH], [2, "O"]]), kalender: termine(UN, [[1, "Zahnarzt", "08:00", "09:00"]]), eigen: eigen(UN) });
    const s = await p.seite({ uhr: UN, quellen: d.quellen, speicher: angemeldet({ kal: true }) });
    await da(s);
    p.eq("22:10 Uhr: noch keine Nachtanzeige", await s.sichtbar("#night"), false);
    await s.zeit(6 * MIN);
    p.eq("22:16 Uhr: Nachtanzeige", [await s.sichtbar("#night"), await t(s, "#nt-clock"), await t(s, "#nt-date"), (await t(s, "#nt-rows")).replace(/^.*(?=NÄCHSTER DIENST)/, "")], [true, "22:16", "MITTWOCH, 13. JANUAR", "NÄCHSTER DIENST 06:13–14:27 Morgen"]);
    p.eq("vor Mitternacht: Wetter von morgen", (await t(s, "#nt-rows")).match(/(Heute|Morgen) -?\d+° \/ -?\d+°/)?.[0], "Morgen 2° / -4°");
    await s.warte(() => document.querySelector("#night .kzg"), { was: "Katze an der Nachtuhr" });
    p.eq("Nacht: Katze nur an der Uhr, keine auf der Übersicht", await katzen(s), ["Nacht: [p-lieg s-ruhig]"]);
    p.eq("Nacht: nichts Privates außer dem nächsten Dienst", await s.js(() => ["Alex", "Kim", "Zahnarzt", "Früh A"].filter(x => document.querySelector("#night").innerHTML.includes(x))), []);
    // Anzeige-Takt (Kalender, Dienste, Arbeitsweg, Fenster-Hinweis, Kino-Tag): lief vor der Nacht, ruht unter der Nachtanzeige,
    // Aufwecken holt jede Aufgabe sofort einmal nach
    const laeufe = () => s.js(() => Object.fromEntries(anzeigeAufgaben.map(a => [a.name, a.n])));
    const n0 = await laeufe();
    p.eq("Anzeige-Takt: fünf Aufgaben, jede lief vor der Nacht", Object.entries(n0).map(([k, v]) => k + (v > 0 ? " lief" : " nie")).sort(),
      ["kinoTag lief", "renderCal lief", "renderDuty lief", "showFenster lief", "wegShow lief"]);
    await s.zeit(10 * MIN);
    p.eq("Anzeige-Takt: unter der Nachtanzeige 10 min lang kein Lauf", await laeufe(), n0);
    await s.tippe("#night");
    p.eq("Antippen weckt: volle Ansicht", [await s.sichtbar("#night"), await s.sichtbar("#werwo")], [false, true]);
    const n1 = await laeufe();
    p.eq("Anzeige-Takt: Aufwecken holt jede Aufgabe genau einmal nach", Object.keys(n0).filter(k => n1[k] !== n0[k] + 1), []);
    await s.zeit(90e3); p.eq("nach 90 Sekunden noch wach", await s.sichtbar("#night"), false);
    await s.zeit(45e3); p.eq("nach gut zwei Minuten wieder Nacht", await s.sichtbar("#night"), true);
    await s.zu();
  }
  {
    // Anzeige-Takt, wenn die Uhr des Geräts zurückgestellt wird (ging 1 h vor): die Aufgaben laufen gleich weiter,
    // nicht erst, wenn die alte Zeit wieder erreicht ist
    const d = speicher({ uhr: U, privat: dienste(U, [[0, ...FRUEH]]), eigen: eigen(U) });
    const s = await p.seite({ uhr: U, quellen: d.quellen, speicher: angemeldet() });
    await da(s);
    const laeufe = () => s.js(() => Object.fromEntries(anzeigeAufgaben.map(a => [a.name, a.n])));
    await s.zeit(2 * MIN);
    const n0 = await laeufe();
    await s.js(() => __uhr.springe(-3600e3));
    await s.zeit(30e3);
    const n1 = await laeufe();
    p.eq("Anzeige-Takt: Uhr zurückgestellt – jede Aufgabe läuft binnen 30 s wieder", Object.keys(n0).filter(k => !(n1[k] > n0[k])), []);
    await s.zeit(3 * MIN);
    const n2 = await laeufe();
    p.eq("Anzeige-Takt: … und danach im gewohnten Abstand (3 min: Arbeitsweg alle 20 s, die übrigen jede Minute)",
      Object.entries(n2).filter(([k, v]) => k === "wegShow" ? v - n1[k] < 8 || v - n1[k] > 10 : v - n1[k] < 2 || v - n1[k] > 4).map(([k]) => k), []);
    await s.zu();
  }
  {
    // früh am Morgen: die Nachtanzeige endet 50 min vor der Abfahrt (Früh 06:13 − 25 − 35 = 05:13 → ab 04:23 volle Ansicht)
    const UF = U - 6 * H - 10 * MIN;   // Mittwoch 04:20 Uhr
    const d = speicher({ uhr: UF, privat: dienste(UF, [[0, ...FRUEH]]), eigen: eigen(UF) });
    const s = await p.seite({ uhr: UF, quellen: d.quellen, speicher: angemeldet() });
    await da(s); await s.zeit(11e3);
    p.eq("04:20 Uhr: Nacht, nächster Dienst heute", [await s.sichtbar("#night"), (await t(s, "#nt-rows")).replace(/^.*(?=NÄCHSTER DIENST)/, "")], [true, "NÄCHSTER DIENST 06:13–14:27 Heute"]);
    p.eq("nach Mitternacht: Wetter von heute, nicht „Morgen“", (await t(s, "#nt-rows")).match(/(Heute|Morgen) -?\d+° \/ -?\d+°/)?.[0], "Heute 1° / -2°");
    await s.zeit(4 * MIN);
    p.eq("04:24 Uhr: 50 min vor der Abfahrt endet die Nacht", [await s.sichtbar("#night"), await t(s, "#fokus")], [false, "Gleich los · Frühdienst 06:13 Losfahren in 49 min ca. um 05:13"]);
    await s.zu();
  }
  {
    // Abruf pausiert (krank, Urlaub): Dienste in der Pause zählen nicht – kein „Nächster Dienst“, kein Losfahren, die Nacht bleibt
    const UF = U - 6 * H - 10 * MIN;   // Mittwoch 04:20 Uhr
    const d = speicher({ uhr: UF, privat: dienste(UF, [[0, ...FRUEH]]), eigen: eigen(UF), pause: { seit: UF - 24 * H, bis: null } });
    const s = await p.seite({ uhr: UF, quellen: d.quellen, speicher: angemeldet() });
    await da(s); await s.zeit(11e3);
    p.eq("Pause: 04:20 Uhr Nacht ohne „Nächster Dienst“", [await s.sichtbar("#night"), (await t(s, "#nt-rows")).includes("NÄCHSTER DIENST")], [true, false]);
    await s.zeit(4 * MIN);
    p.eq("Pause: 04:24 Uhr bleibt es Nacht (kein Losfahren zum pausierten Dienst)", await s.sichtbar("#night"), true);
    await s.zu();
  }
  {
    // heute früh gesperrt, nur vermutet: kein „Nächster Dienst“, kein Losfahren, die Nacht bleibt
    const UF = U - 6 * H - 10 * MIN;   // Mittwoch 04:20 Uhr
    const d = speicher({ uhr: UF, privat: dienste(UF, [[0, "", null, null, { gesperrt: true, vm: { von: "06:13", bis: "14:27", bem: "" } }]]), eigen: eigen(UF) });
    const s = await p.seite({ uhr: UF, quellen: d.quellen, speicher: angemeldet() });
    await da(s); await s.zeit(11e3);
    p.eq("vermutet: 04:20 Uhr Nacht ohne „Nächster Dienst“", [await s.sichtbar("#night"), (await t(s, "#nt-rows")).includes("NÄCHSTER DIENST")], [true, false]);
    await s.zeit(4 * MIN);
    p.eq("vermutet: 04:24 Uhr bleibt es Nacht", await s.sichtbar("#night"), true);
    await s.zu();
  }
  {
    // ohne PIN (keine Regeln auf dem Gerät) und im Besuchsmodus
    const UN = U + 12 * H + 30 * MIN;   // 23:00 Uhr
    const d = speicher({ uhr: UN, privat: dienste(UN, [[1, ...FRUEH]]) });
    let s = await p.seite({ uhr: UN, quellen: d.quellen });
    await s.zeit(21e3);
    p.eq("ohne PIN: keine Nachtanzeige (die Zeiten stehen in den geschützten Regeln)", await s.sichtbar("#night"), false);
    await s.zu();
    s = await p.seite({ uhr: UN, quellen: d.quellen, speicher: { besuch: true, regeln: REGELN } });
    await s.zeit(21e3);
    p.eq("Besuch in der Nacht: Anzeige ohne nächsten Dienst", [await s.sichtbar("#night"), /DIENST|\d\d:\d\d–/.test(await t(s, "#nt-rows")), await katzen(s), d.gesehen], [true, false, ["Nacht: [p-lieg s-ruhig]"], []]);
    await s.zu();
  }
}
