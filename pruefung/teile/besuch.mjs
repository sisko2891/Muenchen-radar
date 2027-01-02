// Besuchsmodus und Abmelden, die seltenen Fälle (app/geraet.js): Einschalten mit ungespeicherter Homeoffice-Auswahl oder ungespeicherten Namen,
// Beenden mit gesperrtem oder leerem Speicher, Fenster schließen, zwei offene Tabs desselben Browsers. Der übliche Weg steht in start.mjs.
// Speicher nachgestellt (dienst.mjs); Dienste und Namen erfunden.
import { berlinTag, tagPlus } from "../welt.mjs";
import { speicher, dienste, angemeldet, offen, PIN, FRUEH, SPAET } from "./dienst.mjs";

const toast = s => s.js(() => { const t = document.querySelector("#toast"); return t && !t.hidden ? document.querySelector("#toast-t").textContent : ""; });
const knopf = s => s.js(() => [document.querySelector("#sp-besuch").getAttribute("aria-pressed"), document.querySelector("#sp-besuch small").textContent]);
// steht noch etwas aus den Diensten in der Seite oder ein Zugang auf dem Gerät?
const privates = s => s.js(() => ({ seite: /Früh A|Spät B|06:13|13:42/.test(document.body.textContent), pin: localStorage.getItem("privatPin"), ablage: localStorage.getItem("ablage:privat") !== null, klar: privData !== null }));
const NICHTS = { seite: false, pin: null, ablage: false, klar: false };

export default async function (p) {
  const U = p.UHR, T = n => tagPlus(berlinTag(U), n);              // Mittwoch, 13.1.2027, 10:30 Uhr
  const welt = (o = {}) => speicher({ uhr: U, privat: dienste(U, [[0, ...FRUEH], [1, ...SPAET]]), eigen: { v: 1, wochen: {}, geaendert: U - 5000 }, ...o });
  const auf = async (d, o = {}) => {
    const s = await p.seite({ hash: "dienst", quellen: d.quellen, speicher: angemeldet(), ...o });
    await offen(s); await s.warte(() => document.querySelector("#ho-wahl .wahl"), { was: "Auswahl" });
    return s;
  };
  const waehle = (s, n, k) => s.tippe(`#ho-wahl button[data-ho="${T(n)}|${k}"]`);
  const namen = async s => { if (!await s.js(() => document.querySelector("#namen").open)) await s.tippe("#namen summary"); await s.schreibe("#namen-du", "Alex"); await s.schreibe("#namen-sie", "Kim"); await s.tippe('#namen-form button[type="submit"]'); };
  const besuchAn = async s => { await s.gehe("haushalt"); await s.tippe("#sp-besuch"); };
  const an = s => s.warte(() => document.querySelector("#sp-besuch").getAttribute("aria-pressed") === "true", { was: "Besuch an" });

  // ---------- gerade erst gewählt: Die Auswahl wird noch gespeichert, erst dann verschwindet das Private
  {
    const d = welt(), s = await auf(d);
    await waehle(s, 1, "H"); await besuchAn(s); await s.zeit(1000); await an(s);
    p.eq("offene Auswahl: vor dem Einschalten gespeichert", [d.eigenKlar.at(-1)?.wochen, await toast(s), await privates(s)], [{ [T(-2)]: { 4: "H" } }, "Besuchsmodus an – Privates ist ausgeblendet", NICHTS]);
    await s.zu();
  }

  // ---------- Speicher nicht erreichbar: nach 8 s trotzdem an; der Hinweis nennt, was verworfen wurde
  for (const [was, tut, text] of [
    ["Auswahl", async s => waehle(s, 1, "H"), "die Homeoffice-Auswahl ließ sich nicht speichern und wurde verworfen"],
    ["Namen", namen, "die eingegebenen Namen ließen sich nicht speichern und wurden verworfen"],
    ["Auswahl und Namen", async s => { await waehle(s, 1, "H"); await namen(s); }, "die Homeoffice-Auswahl und die eingegebenen Namen ließen sich nicht speichern und wurden verworfen"]]) {
    const d = welt(), s = await auf(d, { fehlerErlaubt: true });
    d.aus = true;
    await tut(s); await besuchAn(s);
    p.eq(`${was} nicht speicherbar: erst der Versuch`, await knopf(s), ["false", "speichert …"]);
    await s.zeit(9000); await an(s);
    p.eq(`${was} nicht speicherbar: Besuch trotzdem an, mit Hinweis`, [await toast(s), await knopf(s), await privates(s), d.schreibt.length], ["Besuchsmodus an – " + text, ["true", "an – beenden mit Dienst-PIN"], NICHTS, 0]);
    d.aus = false; await s.zeit(70e3);
    p.eq(`${was} nicht speicherbar: wird auch später nicht nachgereicht`, d.schreibt.length, 0);
    await s.zu();
  }

  // ---------- Speichern hängt im langsamen WLAN: nach 30 s an, das gesendete kommt noch an
  {
    const d = welt(), s = await auf(d);
    let los; const halt = new Promise(r => { los = r; });
    d.stoer = a => a.methode === "PUT" ? halt : undefined;
    await waehle(s, 1, "F"); await besuchAn(s); await s.zeit(31e3); await an(s);
    p.eq("Speichern hängt: Hinweis, das Private ist weg", [await toast(s), await privates(s)], ["Besuchsmodus an – die Homeoffice-Auswahl wird noch gespeichert, bitte nach dem Besuch prüfen", NICHTS]);
    los({ status: 200, json: { stand: U + 1 }, kopf: { "access-control-allow-origin": "https://sisko2891.github.io" } }); await s.ruhe(200);
    p.eq("kommt die Antwort noch, bleibt alles ausgeblendet", [await privates(s), await s.js(() => hoDaten)], [NICHTS, null]);
    await s.zu();
  }

  // ---------- Beenden: Fenster schließen (Esc, daneben tippen), Speicher leer, letzter Versuch, Sperre
  {
    const d = welt(), s = await p.seite({ hash: "haushalt", quellen: d.quellen, speicher: { besuch: true }, fehlerErlaubt: true });
    const fenster = () => s.sichtbar("#besuch-ende"), auf = async () => { await s.tippe("#sp-besuch"); await s.zeit(100); };
    await auf(); p.eq("Knopf bei Besuch: fragt nach der PIN", await fenster(), true);
    await s.schreibe("#be-pin", "123"); await s.taste("Escape");
    p.eq("Esc: zu, Eingabe weg, Besuch bleibt", [await fenster(), await s.js(() => document.querySelector("#be-pin").value), (await knopf(s))[0]], [false, "", "true"]);
    await auf(); await s.js(() => { const w = document.querySelector("#besuch-ende"); w.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    p.eq("daneben getippt: zu", await fenster(), false);
    await auf(); await s.js(() => document.querySelector("#besuch-ende").firstElementChild.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    p.eq("ins Fenster getippt: bleibt offen", await fenster(), true);
    const ende = async pin => { await s.schreibe("#be-pin", pin); await s.tippe("#be-ok"); await s.warte(() => { const t = document.querySelector("#be-err").textContent; return document.querySelector("#besuch-ende").hidden || (t && !/Prüfe/.test(t)); }, { frist: 15000, was: "PIN geprüft" }); return s.text("#be-err"); };
    await s.tippe("#be-ok");
    p.eq("leeres Feld: nichts gefragt", [d.gesehen.length, await s.text("#be-err")], [0, ""]);
    const merk = d.ablagen.privat; delete d.ablagen.privat;
    p.eq("noch keine Dienste im Speicher", await ende(PIN), "Im Speicher liegen noch keine Dienste – die PIN lässt sich erst nach dem nächsten Abgleich prüfen. Der Besuchsmodus bleibt an.");
    d.ablagen.privat = merk;
    for (let i = 0; i < 3; i++) await ende("pin-falsch-" + i);
    p.eq("vorletzter Fehlversuch: Einzahl", await ende("pin-falsch-3"), "PIN falsch – noch 1 Versuch. Der Besuchsmodus bleibt an.");
    await ende("pin-falsch-4");
    p.eq("gesperrt: bis wann, auch mit der richtigen PIN", await ende(PIN), "Zu viele Fehlversuche – gesperrt bis 10:45. Der Besuchsmodus bleibt an.");
    p.eq("nichts davon bleibt auf dem Gerät", [await privates(s), (await knopf(s))[0]], [NICHTS, "true"]);
    await s.zu();
  }

  // ---------- zweiter Tab: Besuch an und aus gelten dort ebenso; fehlt dort die PIN wegen des Besuchs, ist das kein Abmelden
  {
    const d = welt(), s = await auf(d);
    // der andere Tab: schreibt in den gemeinsamen Speicher, hier kommt nur das Ereignis an
    const tab = (k, neu, alt) => s.js((k, neu, alt) => { if (neu === null) localStorage.removeItem(k); else localStorage.setItem(k, neu); dispatchEvent(new StorageEvent("storage", { key: k, newValue: neu, oldValue: alt })); }, k, neu, alt);
    const pin = await s.js(() => localStorage.getItem("privatPin"));
    await tab("besuch", "true", null); await tab("privatPin", null, pin);
    p.eq("Besuch im anderen Tab an: auch hier alles weg, nicht abgemeldet", [await privates(s), (await knopf(s))[0], await s.js(() => abgemeldet)], [NICHTS, "true", false]);
    await tab("privatPin", pin, null); await tab("besuch", "false", "true");
    await s.warte(() => privData !== null, { was: "Dienste wieder geladen" });
    p.eq("Besuch im anderen Tab aus: Dienste wieder da", [(await privates(s)).seite, (await knopf(s))[0]], [true, "false"]);
    const n = s.abrufe.filter(a => /Muenchen-radar\/(\?|$)/.test(a.url)).length;
    await tab("privatPin", null, pin);
    await s.js(() => 1).catch(() => 0);
    for (let i = 0; i < 400 && s.abrufe.filter(a => /Muenchen-radar\/(\?|$)/.test(a.url)).length <= n; i++) await new Promise(r => setTimeout(r, 10));
    await s.warte(() => document.readyState === "complete" && typeof abgemeldet !== "undefined" && !abgemeldet, { was: "neu geladen" }); await s.ruhe();
    p.eq("im anderen Tab abgemeldet: hier ebenso, neu geladen ohne Privates", [await privates(s), await s.js(() => abgemeldet)], [NICHTS, false]);
    await s.zu();
  }
}
