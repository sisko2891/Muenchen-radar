// Notizen auf der Übersicht (app/notizen.js) und der Katzen-Alarm (app/zuhause.js): Band und Zettel, „Gelesen“, „Erledigt“, „Rückgängig“,
// Fenster mit allen Notizen, Handy des Schreibenden, Nacht, Ablauf; Futter und Klo nach 30 Stunden. Lichtdienst nachgestellt (haushalt.mjs),
// Texte und Kürzel erfunden.
import { datei, grundwelt } from "../welt.mjs";
import { licht, L, LP } from "./haushalt.mjs";

const MIN = 60e3, STD = 3600e3, XSS = '<img src=x onerror="window.__xss=1">';
const notiz = (id, text, von, t, o = {}) => ({ id, text, von, t, bis: null, gelesen: null, ...o });
const glatt = t => (t ?? "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
const toast = s => s.js(() => { const t = document.querySelector("#toast"); return t && !t.hidden ? [document.querySelector("#toast-t").textContent, !document.querySelector("#toast-undo").hidden] : null; });
const band = s => s.js(() => { const e = document.querySelector("#nz .nz-band"); return e && !document.querySelector("#nz").hidden ? [e.querySelector(".nz-text").textContent, ...[...e.querySelectorAll(".nz-nw,.nz-mehr,.nz-alter")].map(x => x.textContent)] : null; }).then(x => x && x.map(glatt));
const zettel = s => s.js(() => { const z = document.querySelector("#nz-zettel"); return z.hidden ? null : z.textContent; }).then(x => x && glatt(x));
const fenster = s => s.js(() => document.querySelector("#nz-pop").hidden ? null : [...document.querySelectorAll("#nz-pop-in .nz-pop-n")].map(x => [x.querySelector(".nz-pop-k").textContent, x.querySelector(".nz-pop-t").textContent, [...x.querySelectorAll("button")].map(b => b.textContent.trim()).join("|")])).then(x => x && x.map(y => y.map(glatt)));
const gesendet = s => s.an(L + "/notiz").filter(a => a.methode === "POST").map(a => JSON.parse(a.text));

export default async function (p) {
  const U = p.UHR;                                                   // Mittwoch, 13.1.2027, 10:30 Uhr
  const MITTERNACHT = Date.parse("2027-01-14T00:00:00+01:00");
  const auf = async (d, o = {}) => {
    const s = await p.seite({ ...o, quellen: [datei("licht", { url: L }), d.quelle, ...grundwelt(o.uhr ?? U)], speicher: { lichtPass: JSON.stringify(LP), ...(o.speicher || {}) } });
    d.s = s; await s.warte(() => petData !== null, { was: "Futter, Klo und Notizen geladen" }); await s.ruhe();
    return s;
  };
  const zweite = () => [notiz("aaaaaaaaaaa1", "Bitte ab 16 Uhr lüften – Danke " + XSS, "A", U - 65 * MIN), notiz("aaaaaaaaaaa2", "Paket liegt beim Nachbarn", "B", U - 5 * MIN, { bis: MITTERNACHT })];

  // ---------- zwei neue Notizen: die jüngste als Band, „+1“; „Schon erledigt“ mit „Rückgängig“; „Gelesen“, auch wenn es scheitert
  {
    const d = licht({ futter: U - STD, klo: U - STD, notizen: zweite(), absender: ["A", "B"] }), s = await auf(d, { fehlerErlaubt: true });
    p.eq("Band: jüngste Notiz mit Absender, Gültigkeit, Alter und Zahl der weiteren", await band(s), ["Paket liegt beim Nachbarn", "von B · heute 10:25", "bis heute", "+1 weitere", "seit 5 min"]);
    p.eq("solange eine neu ist, kein Zettel; der Rand leuchtet", [await zettel(s), await s.js(() => [document.documentElement.classList.contains("nz-offen"), document.querySelector("#nz-licht").hidden])], [null, [true, false]]);
    await s.tippe('#nz [data-a="erledigt"]'); await s.ruhe();
    p.eq("„Schon erledigt“: gesendet, Meldung mit „Rückgängig“, die ältere rückt nach", [gesendet(s).at(-1), await toast(s), await band(s)],
      [{ aktion: "erledigt", id: "aaaaaaaaaaa2" }, ["Notiz erledigt", true], ["Bitte ab 16 Uhr lüften – Danke " + XSS, "von A · heute 09:25", "bis erledigt", "seit 1 h 5 min"]]);
    await s.tippe("#toast-undo"); await s.ruhe();
    p.eq("„Rückgängig“: hängt wieder", [gesendet(s).at(-1), (await band(s))[0], d.notizen.length], [{ aktion: "zurueck", id: "aaaaaaaaaaa2" }, "Paket liegt beim Nachbarn", 2]);
    d.stoerung = [500, { error: "gerade nicht möglich" }];
    await s.tippe('#nz [data-a="gelesen"]'); await s.zeit(700); await s.ruhe();
    p.eq("„Gelesen“ scheitert: Meldung, das Band steht wieder da", [await toast(s), (await band(s))[0], await s.js(() => document.querySelector("#nz .nz-band").classList.contains("zu"))], [["Nicht gespeichert: gerade nicht möglich", false], "Paket liegt beim Nachbarn", false]);
    await s.tippe('#nz [data-a="erledigt"]'); await s.ruhe();
    p.eq("„Erledigt“ scheitert: bleibt hängen", [(await toast(s))[0], (await band(s))[0]], ["Nicht gespeichert: gerade nicht möglich", "Paket liegt beim Nachbarn"]);
    d.stoerung = null;
    for (const t of ["Bitte ab 16 Uhr", null]) { await s.tippe('#nz [data-a="gelesen"]'); await s.zeit(700); await s.ruhe(); p.eq("„Gelesen“: " + (t ? "die nächste" : "keine neue mehr"), ((await band(s)) || [null])[0]?.slice(0, 15) ?? null, t); }

    // beide gelesen: ein Zettel, alle im Fenster
    p.eq("Zettel: jüngste gelesene Notiz, „+1“", [/Paket liegt beim Nachbarn/.test(await zettel(s)), /\+\s?1/.test(await zettel(s)), await s.js(() => document.querySelector("#nz-zettel").classList.contains("wartet"))], [true, true, false]);
    await s.tippe("#nz-zettel .nz-z-t");
    p.eq("Fenster: alle Notizen mit ganzem Text, wörtlich", await fenster(s),
      [["Bheute 10:25 · bis heute", "Paket liegt beim Nachbarn", "Schließen|Erledigt"], ["Aheute 09:25 · bis erledigt", "Bitte ab 16 Uhr lüften – Danke " + XSS, "Schließen|Erledigt"]]);
    p.eq("Fenster liegt ganz im Bild", await s.js(() => { const b = document.querySelector("#nz-pop-in").getBoundingClientRect(); return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; }), true);
    await s.taste("Escape"); p.eq("Esc: zu", await fenster(s), null);
    await s.js(() => document.querySelector("#nz-zettel .nz-z-t").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    p.eq("Eingabetaste auf dem Zettel: offen", (await fenster(s))?.length, 2);
    await s.groesse(820, 1180); p.eq("gedreht: Fenster liegt weiter im Bild", await s.js(() => { const b = document.querySelector("#nz-pop-in").getBoundingClientRect(); return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; }), true);
    await s.groesse(1180, 820);
    await s.tippe('#nz-pop-in [data-a="zu"]'); p.eq("„Schließen“: zu", await fenster(s), null);
    await s.tippe("#nz-zettel .nz-z-t");
    await s.js(() => document.querySelector("#nz-pop").dispatchEvent(new MouseEvent("click", { bubbles: true }))); p.eq("daneben getippt: zu", await fenster(s), null);
    await s.tippe("#nz-zettel .nz-z-t");
    await s.tippe('#nz-pop-in .nz-pop-n:nth-child(2) [data-a="erledigt"]'); await s.ruhe();
    p.eq("„Erledigt“ im Fenster: nur diese weg, Fenster bleibt", [gesendet(s).at(-1), (await fenster(s))?.map(x => x[1])], [{ aktion: "erledigt", id: "aaaaaaaaaaa1" }, ["Paket liegt beim Nachbarn"]]);
    await s.taste("Escape");
    await s.tippe('#nz-zettel [data-a="erledigt"]'); await s.ruhe();
    p.eq("„Erledigt“ am Zettel: nichts hängt mehr, kein Rest in der Seite", [d.notizen.length, await zettel(s), await band(s), await fenster(s), await s.js(() => [...document.documentElement.classList].filter(k => k.startsWith("nz-")))], [0, null, null, null, []]);
    p.eq("nichts eingeschleust", await s.js(() => [window.__xss, document.querySelectorAll('img[src="x"]').length]), [undefined, 0]);
    await s.zu();
  }

  // ---------- Handy, mit dem sie geschrieben wurde: ruhig als „wartet“, „Zurückziehen“; am iPad groß; läuft um Mitternacht ab
  {
    const eigen = { nzEigen: ["aaaaaaaaaaa2"], nzVon: '"B"' };
    const d = licht({ notizen: zweite().slice(1), absender: ["A", "B"] }), s = await auf(d, { breite: 390, hoehe: 844, speicher: eigen });
    p.eq("Handy: eigene Notiz steht ruhig als „wartet“, kein Band", [await band(s), await s.js(() => document.querySelector("#nz-zettel").classList.contains("wartet")), /Paket liegt beim Nachbarn/.test(await zettel(s))], [null, true, true]);
    await s.tippe("#nz-zettel .nz-z-t");
    p.eq("Handy: im Fenster „wartet auf Bestätigung“", (await fenster(s))[0], ["Bheute 10:25 · bis heute · wartet auf Bestätigung", "Paket liegt beim Nachbarn", "Schließen|Zurückziehen"]);
    await s.tippe('#nz-pop-in [data-a="erledigt"]'); await s.ruhe();
    p.eq("Handy: zurückgezogen", [gesendet(s).at(-1), await toast(s), await zettel(s)], [{ aktion: "erledigt", id: "aaaaaaaaaaa2" }, ["Notiz zurückgezogen", true], null]);
    await s.zu();
    const d2 = licht({ notizen: zweite().slice(1), absender: ["A", "B"] }), t = await auf(d2, { uhr: MITTERNACHT - 3 * MIN, speicher: eigen });
    p.eq("iPad: dieselbe Notiz groß", (await band(t))[0], "Paket liegt beim Nachbarn");
    await t.taste("Shift"); await t.zeit(4 * MIN); await t.ruhe();
    p.eq("nach Mitternacht abgelaufen: Band weg, auch ohne neuen Abruf", [await band(t), await zettel(t)], [null, null]);
    await t.zu();
  }

  // ---------- lange Notiz, Schreibfenster: höchstens 200 Zeichen (ein Emoji zählt eins), drittes Kürzel gibt es nicht, Kürzel nur Buchstaben
  {
    const d = licht({ notizen: [notiz("aaaaaaaaaaa3", "Wort ".repeat(36).trim(), "A", U - 70 * MIN)], absender: ["A"] }), s = await auf(d);
    p.eq("lange Notiz: kleinere Schrift, auch in der Nachtanzeige", await s.js(() => [document.querySelector("#nz .nz-band").hasAttribute("data-lang"), document.querySelector("#nz-nacht").hasAttribute("data-lang"), document.querySelector("#nz-nacht").textContent.startsWith("Notiz von A · 09:20")]), [true, true, true]);
    await s.gehe("haushalt"); await s.tippe("#nz-neu");
    const schreib = (t, c = t.length) => s.js((t, c) => { const e = document.querySelector("#nz-s-text"); e.value = t; e.setSelectionRange(c, c); e.dispatchEvent(new Event("input", { bubbles: true })); return [[...e.value].length, e.selectionStart, document.querySelector("#nz-s-zahl").textContent]; }, t, c);
    p.eq("200 Zeichen gehen, auch mit Emoji", await schreib("🐈".repeat(200)), [200, 400, "200 / 200"]);
    p.eq("zu lang: das zuletzt Eingefügte wird gekürzt, nicht das Ende", [await schreib("a".repeat(150) + "b".repeat(70) + "ENDE", 220), await s.js(() => document.querySelector("#nz-s-text").value.slice(-8))], [[200, 196, "200 / 200"], "bbbbENDE"]);
    await s.schreibe("#nz-s-kz", "7");
    p.eq("Kürzel: nur ein Buchstabe", await s.js(() => [document.querySelector("#nz-s-kz").value, localStorage.getItem("nzVon")]), ["", '""']);
    // während geschrieben wird, kommt vom Dienst das zweite Kürzel: aus dem Feld werden zwei Knöpfe
    d.absender = ["A", "B"]; await s.taste("Shift"); await s.zeit(2 * MIN); await s.ruhe();
    p.eq("zweites Kürzel vom Dienst: zwei Knöpfe statt Feld", await s.js(() => [[...document.querySelectorAll("#nz-s-von button")].map(b => b.dataset.v), !!document.querySelector("#nz-s-kz")]), [["A", "B"], false]);
    await s.tippe("#nz-s-los");
    p.eq("noch niemand gewählt: Hinweis mit beiden Kürzeln, nichts gesendet", [await s.text("#nz-s-info"), gesendet(s).length], ["Bitte antippen, wer schreibt (A oder B).", 0]);
    await s.tippe('#nz-s-von [data-v="B"]'); await s.tippe('#nz-s-gilt [data-g="morgen"]');
    d.notizen = [1, 2, 3].map(i => notiz("aaaaaaaaaab" + i, "voll", "A", U, { gelesen: U })); await s.tippe("#nz-s-los"); await s.ruhe();
    p.eq("drei hängen schon: Grund des Dienstes, Text bleibt stehen", [await s.text("#nz-s-info"), await s.sichtbar("#nz-schreib"), (await s.js(() => document.querySelector("#nz-s-text").value)).length], ["Nicht gespeichert: Es hängen schon 3 Notizen", true, 200]);
    d.notizen = []; await s.tippe("#nz-s-los"); await s.ruhe();
    p.eq("„bis morgen“: Ende um Mitternacht des nächsten Tages", [gesendet(s).at(-1).bis, gesendet(s).at(-1).von, await s.sichtbar("#nz-schreib")], [MITTERNACHT + 24 * STD, "B", false]);
    await s.zu();
  }

  // ---------- Katzen-Alarm: ab 30 h ohne Futter bzw. Klo groß; Knopf trägt ein, Antippen schließt für 3 h; nachts nicht
  {
    const d = licht({ futter: U - 31 * STD - 5 * MIN, klo: U - 47 * STD }), s = await auf(d), alarm = () => s.js(() => document.querySelector("#grr").hidden ? null : [document.querySelector("#grr-t").textContent, document.querySelector("#grr-s").innerText.replace(/\n/g, " / "), [...document.querySelectorAll("#grr-acts button")].map(b => b.textContent.trim()).join("|")]);
    p.eq("beides überfällig: Alarm mit beiden Knöpfen", await alarm(), ["Hunger!", "Seit 31 Stunden kein Futter. / Klo seit 47 Stunden nicht gereinigt.", "🍽️ Jetzt gefüttert|🧹 Jetzt gereinigt"]);
    p.eq("Knöpfe der Übersicht rot", await s.js(() => [...document.querySelectorAll("#zuhause-pet .pk")].map(b => [b.classList.contains("alt"), b.classList.contains("due")])), [[true, false], [true, false]]);
    await s.tippe('#grr-acts [data-art="futter"]'); await s.ruhe();
    p.eq("„Jetzt gefüttert“: eingetragen, der Alarm bleibt nur noch fürs Klo", [s.an(L + "/kater").filter(a => a.methode === "POST").map(a => a.text), d.futter > U, await alarm()],
      [['{"art":"futter"}'], true, ["Klo!", "Klo seit 47 Stunden nicht gereinigt.", "🧹 Jetzt gereinigt"]]);
    await s.tippe("#grr-t"); p.eq("angetippt: zu", await alarm(), null);
    for (let i = 0; i < 3; i++) { await s.taste("Shift"); await s.zeit(MIN); }
    p.eq("für 3 Stunden zu", await alarm(), null);
    await s.js(`__uhr.springe(${3 * STD})`); await s.taste("Shift"); await s.zeit(MIN); await s.ruhe();
    p.eq("danach wieder", (await alarm())?.[0], "Klo!");
    await s.zu();
    const d2 = licht({ futter: U - 20 * STD, klo: U - 20 * STD }), t = await auf(d2, { uhr: Date.parse("2027-01-13T23:30:00+01:00"), speicher: { regeln: { nachtAb: "22:15", nachtBis: "06:45" } } });
    p.eq("nachts kein Alarm", await t.js(() => [document.querySelector("#grr").hidden, nachtAktiv()]), [true, true]);
    await t.zu();
  }

  // ---------- Besuch im Kalender: welche Titel Besuch zu Hause meinen
  {
    const s = await p.seite({});
    const JA = ["Besuch Oma", "Besuch von Kim", "Besuchswochenende", "Familienbesuch", "Oma besucht uns", "Besuch bei uns", "Alex kommt uns besuchen", "Zoobesuch, danach Besuch von Kim"];
    const NEIN = ["Arztbesuch", "Kundenbesuch", "Kino-Besuch", "Krankenhausbesuch", "Besuchsdienst", "Besuchszeit", "Besuch bei Oma", "Besuch beim Arzt", "Oma besuchen", "Zahnarzt", "", null];
    p.eq("Titel, die Besuch zu Hause meinen", await s.js((a, b) => [a.filter(x => !besuchTitel(x)), b.filter(x => besuchTitel(x))], JA, NEIN), [[], []]);
    await s.zu();
  }
}
