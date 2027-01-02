// Prüfungen der reinen Bausteine (Protokoll, Krypto, Bedeutung der Werte, Automatik).  Aufruf:  node sauger/pruefen.mjs
// Testvektoren: python-roborock (Snapshot-Bytes und tests/protocols/test_v1_protocol.py), unabhängige Python-Gegenrechnung,
// Normvektoren (RFC 1321, FIPS-197, CRC-32/zlib). Alle Daten erfunden; die Ausgabe ist neutral (öffentliches Protokoll).
import * as R from "./roborock.js";
import * as L from "./logik.js";
import { createHash, createCipheriv, randomBytes } from "node:crypto";
import { crc32 as zlibCrc } from "node:zlib";
import { register } from "node:module";

let ok = 0, fehl = 0;
const eq = (name, ist, soll) => {
  const a = typeof ist === "object" ? JSON.stringify(ist) : ist, b = typeof soll === "object" ? JSON.stringify(soll) : soll;
  if (a === b) ok++; else { fehl++; console.log("FEHLER", name, "\n  ist :", a, "\n  soll:", b); }
};
const wirft = async (name, fn, test = () => true) => {
  try { await fn(); fehl++; console.log("FEHLER", name, "(kein Fehler geworfen)"); }
  catch (e) { if (test(e)) ok++; else { fehl++; console.log("FEHLER", name, e.message, e.code); } }
};
const h = s => s.replace(/\s+/g, "");
const LK = "key123key123key1";

// ---------- Grundbausteine
eq("md5 leer", R.md5hex(""), "d41d8cd98f00b204e9800998ecf8427e");
eq("md5 abc", R.md5hex("abc"), "900150983cd24fb0d6963f7d28e17f72");
eq("crc32 123456789", R.crc32(new TextEncoder().encode("123456789")), 3421780262);
eq("AES FIPS-197 C.1", R.hex(R.aesEcbVer(R.fromHex("000102030405060708090a0b0c0d0e0f"), R.fromHex("00112233445566778899aabbccddeeff")).slice(0, 16)), "69c4e0d86a7b0430d8cdb78070b4c55a");
let zufallOk = true;
for (let i = 0; i < 200; i++) {
  const len = 1 + Math.floor(Math.random() * 300), d = randomBytes(len), k = randomBytes(16);
  if (R.md5hex(new Uint8Array(d)) !== createHash("md5").update(d).digest("hex")) zufallOk = false;
  const c = createCipheriv("aes-128-ecb", k, null), soll = Buffer.concat([c.update(d), c.final()]).toString("hex");
  if (R.hex(R.aesEcbVer(new Uint8Array(k), new Uint8Array(d))) !== soll) zufallOk = false;
  if (Buffer.from(R.aesEcbEnt(new Uint8Array(k), R.fromHex(soll))).toString("hex") !== d.toString("hex")) zufallOk = false;
  if (R.crc32(new Uint8Array(d)) !== zlibCrc(d)) zufallOk = false;
}
eq("200 Zufallsfälle md5/aes-ecb/crc32 wie Node", zufallOk, true);

// ---------- Rahmen
eq("Zeitkodierung 0x68a6a223", R.zeitKodiert(0x68a6a223), "22638a6a");
eq("Zeitkodierung 1737374400", R.zeitKodiert(1737374400), "ace07863");
eq("Zeitkodierung 0x12345678", R.zeitKodiert(0x12345678), "67482315");
eq("Rahmenschlüssel publish", R.hex(R.rahmenSchluessel(0x68a6a223, LK)), "e8dc577bbb3c1b6f1d69b0f48db7816d");
eq("Rahmenschlüssel get_status", R.hex(R.rahmenSchluessel(1737374400, LK)), "c810fc1c2ab5bbf4f7cca2c4c2bb92f5");
const fr = R.rahmenBauen({ seq: 456, random: 9090, ts: 0x68a6a223, protokoll: 101, nutzlast: '{"method":"get_status"}' }, LK);
eq("Rahmen publish", R.hex(fr), "312e30000001c80000238268a6a223006500209122f1911a6e8971caec2d442a1657e75b4a9ac8974b13373bf58113457ce748039971bf");
eq("MQTT-PUBLISH (Snapshot)", R.hex(R.mqttPublish("topic-1", fr)), h(`30 41 00 07 74 6f 70 69 63 2d 31 00 31 2e 30 00 00 01 c8 00 00 23 82 68 a6 a2 23 00 65 00 20 91
  22 f1 91 1a 6e 89 71 ca ec 2d 44 2a 16 57 e7 5b 4a 9a c8 97 4b 13 37 3b f5 81 13 45 7c e7 48 03 99 71 bf`));
const empf = R.fromHex("312e300000007b0000238268a6a22300660010453bc32b12a677d955f6e089f593a5305da072fa");
const pe = R.rahmenLesen(empf, LK);
eq("Rahmen receive: Nutzlast", new TextDecoder().decode(pe.nutzlast), '{"result":"ok"}');
eq("Rahmen receive: seq/protokoll", `${pe.seq}/${pe.protokoll}`, "123/102");
const kaputt = empf.slice(); kaputt[25] ^= 1;
await wirft("Rahmen mit falscher Prüfsumme", () => R.rahmenLesen(kaputt, LK), e => /Prüfsumme/.test(e.message));
await wirft("Rahmen falsche Version", () => R.rahmenLesen(R.concat(new TextEncoder().encode("A01"), empf.slice(3)), LK));
eq("MQTT-CONNECT v5 (Snapshot)", R.hex(R.mqttConnect({ benutzer: "username", passwort: "password" })), h("10 21 00 04 4d 51 54 54 05 c2 00 2d 00 00 00 00 08 75 73 65 72 6e 61 6d 65 00 08 70 61 73 73 77 6f 72 64"));
eq("MQTT-SUBSCRIBE v5 (Snapshot)", R.hex(R.mqttSubscribe(1, "topic-1")), h("82 0d 00 01 00 00 07 74 6f 70 69 63 2d 31 00"));

// ---------- RPC
const sec = { endpoint: "87ItGWdb", nonce: "91be10c9622b9d8acd482a19f6fe8168" };
const nl = R.rpcNutzlast({ id: 44444, method: "get_status", t: 1737374400, security: sec });
eq("RPC-Nutzlast", nl, '{"dps":{"101":"{\\"id\\":44444,\\"method\\":\\"get_status\\",\\"params\\":[],\\"security\\":{\\"endpoint\\":\\"87ItGWdb\\",\\"nonce\\":\\"91be10c9622b9d8acd482a19f6fe8168\\"}}"},"t":1737374400}');
const fr3 = R.rahmenBauen({ seq: 100001, random: 12345, ts: 1737374400, protokoll: 101, nutzlast: nl }, LK);
eq("Rahmen get_status", R.hex(fr3), "312e30000186a100003039678e3ac0006500b0898384cc94d6962d0768ab27d9a4d96aaf83cc49b74932f02be1c99fa4d1a789a2a54a492f119f5491306964b5dce5964d89e34358b20a381a62e03ecadc63803a2c21b1725d090f06b6cecff9f42dd37b1a753390e9be2b21e34e6193fe5ae1245f8d48d2e556c4a8d0cf4970c933b0c84b5a8a9469e52f34fba98f0d7c2d1e02ad8f5fd7921d82518dbac4f67fa2a3679a42e829b3bc3b85d36a0d82e92f70a37764e953ddd664c64abaa2a8fdc818adb89131");
eq("Rahmen get_status Rundlauf", new TextDecoder().decode(R.rahmenLesen(fr3, LK).nutzlast), nl);
const ant = R.rpcAntwort(new TextEncoder().encode('{"t":1652547161,"dps":{"102":"{\\"id\\":20005,\\"result\\":[{\\"state\\":8,\\"battery\\":100}]}"}}'));
eq("RPC-Antwort", [ant.art, ant.id, ant.result[0].state], ["rpc", 20005, 8]);
eq("Push ohne 102", R.rpcAntwort(new TextEncoder().encode('{"dps":{"121":8},"t":1}')).art, "push");

// ---------- Zugang, Endpunkt, Kennung, Hawk
const rriot = { u: "user123", s: "pass123", h: "unknown123", k: "qiCNieZa", r: { r: "US", a: "https://api-us.roborock.com", m: "ssl://mqtt-us.roborock.com:8883", l: "" } };
const mz = R.mqttZugang(rriot);
eq("MQTT-Benutzer/Passwort", mz, { host: "mqtt-us.roborock.com", port: 8883, benutzer: "19648f94", passwort: "234678ea854f199e" });
for (const m of ["tcp://mqtt-us.roborock.com:1883", "ssl://mqtt-us.roborock.com", "ssl://a@b:1:2", "", null])
  await wirft(`Broker abgelehnt (ohne TLS oder unlesbar): ${m}`, () => R.mqttZugang({ ...rriot, r: { m } }));
eq("Themen", [R.themaHin(rriot, mz.benutzer, "D1"), R.themaZurueck(rriot, mz.benutzer, "D1")], ["rr/m/i/user123/19648f94/D1", "rr/m/o/user123/19648f94/D1"]);
eq("Endpunkt aus k", R.endpunkt("qiCNieZa"), "87ItGWdb");
eq("header_clientid", R.clientKennung("test@example.com", "abcdefghijklmnopqrstuv"), "G8h/2/Q+ep5wAxMMsu8TAg==");
const hg = await R.hawk(rriot, "/v3/user/homes/123456", { ts: 1700000000, nonce: "fixednonce" });
eq("Hawk GET", [hg.pre, hg.kopf], ["user123:pass123:fixednonce:1700000000:ce4232b852070dbf45846e7679fb5696::", 'Hawk id="user123",s="pass123",ts="1700000000",nonce="fixednonce",mac="8NziI1VLpCSHC85Up0Rv89meTtA9T5Cmxp0p9hAJm8U="']);
eq("Hawk Parameter", (await R.hawk(rriot, "/user/devices/newadd", { ts: 1700000000, nonce: "fixednonce", params: { t: "x", s: "y" } })).kopf.match(/mac="([^"]+)"/)[1], "qTJcNb52MIEc4doX3YTH1rYSOtu84uPc1Gv/ECoa3fw=");
eq("Hawk Körper", (await R.hawk(rriot, "/p", { ts: 1700000000, nonce: "fixednonce", body: { b: 2, a: 1 } })).kopf.match(/mac="([^"]+)"/)[1], "DI1AOOG1lDhCSRFvTLKONjGuTuHlQuJrMoA+WIxb0Cg=");
eq("Zufallstext", /^[A-Za-z0-9]{16}$/.test(R.zufallsText(16)), true);

// ---------- Sitzung über eine Leitung im Speicher (erfundenes Gerät)
// wie ein ReadableStream-Leser: mehrere offene read() warten der Reihe nach (das erste bekommt die nächsten Bytes)
function leitungsPaar() {
  const mk = () => ({ q: [], w: [], zu: false });
  const a = mk(), b = mk();
  const ende = (von, nach) => ({
    write: async u8 => { if (nach.zu) throw new Error("zu"); if (nach.w.length) nach.w.shift()(u8); else nach.q.push(u8); },
    read: () => (von.q.length ? Promise.resolve(von.q.shift()) : von.zu ? Promise.resolve(null) : new Promise(r => { von.w.push(r); })),
    close: async () => { for (const x of [a, b]) { x.zu = true; for (const w of x.w.splice(0)) w(null); } },
  });
  return [ende(a, b), ende(b, a)];
}
// antworten: je Befehl das Ergebnis (oder eine Funktion seiner Parameter), { fehler } für einen Gerätefehler; gehoert sammelt die
// Befehle, abreissen: bei diesen Befehlen endet die Leitung ohne Antwort
function geraet(leitung, { rc = 0, antworten = {}, stumm = false, verzoegert = {}, roh = {}, ohneFremd = false, still = [], gehoert = [], abreissen = [] }) {
  const leser = new R.PaketLeser(leitung), LKG = "0123456789abcdef";
  (async () => {
    for (;;) {
      let p; try { p = await leser.paket(); } catch { return; }
      if (p.typ === 1) { await leitung.write(new Uint8Array([0x20, 3, 0, rc, 0])); if (rc) return; }
      else if (p.typ === 8) {
        await leitung.write(new Uint8Array([0x90, 4, p.body[0], p.body[1], 0, 0]));
        const t = 1700000000;   // Push wie echte Geräte und ein Kartenrahmen (301) – beides muss übergangen werden
        await leitung.write(R.mqttPublish("x", R.rahmenBauen({ seq: 1, random: 2, ts: t, protokoll: 102, nutzlast: JSON.stringify({ dps: { 121: 8 }, t }) }, LKG)));
        await leitung.write(R.mqttPublish("x", R.rahmenBauen({ seq: 1, random: 2, ts: t, protokoll: 301, nutzlast: "xx" }, LKG)));
      } else if (p.typ === 3 && !stumm) {
        const pub = R.publishLesen(p), f = R.rahmenLesen(pub.nutzlast, LKG);
        const innen = JSON.parse(JSON.parse(new TextDecoder().decode(f.nutzlast)).dps["101"]);
        gehoert.push(innen.params.length === 0 ? innen.method : [innen.method, innen.params]);
        if (abreissen.includes(innen.method)) { await leitung.close(); return; }
        if (still.includes(innen.method)) continue;   // Antwort geht verloren (QoS 0)
        const a0 = antworten[innen.method], a = (typeof a0 === "function" ? a0(innen.params) : a0) ?? ["ok"], t = 1700000001;
        const body = innen.method in roh ? { id: innen.id, ...roh[innen.method] } : a && a.fehler ? { id: innen.id, error: a.fehler } : { id: innen.id, result: a };
        // erst eine fremde Antwort (andere id), dann die richtige – auf Wunsch verspätet (nach Ablauf der Frist)
        const senden = async () => {
          if (!ohneFremd) await leitung.write(R.mqttPublish("x", R.rahmenBauen({ seq: 9, random: 9, ts: t, protokoll: 102, nutzlast: JSON.stringify({ dps: { 102: JSON.stringify({ id: 1, result: "fremd" }) } }) }, LKG)));
          await leitung.write(R.mqttPublish("x", R.rahmenBauen({ seq: 9, random: 9, ts: t, protokoll: 102, nutzlast: JSON.stringify({ dps: { 102: JSON.stringify(body) } }) }, LKG)));
        };
        if (verzoegert[innen.method]) setTimeout(() => senden().catch(() => {}), verzoegert[innen.method]); else await senden();
      } else if (p.typ === 14) return;
    }
  })();
}
const opt = { benutzer: "b", passwort: "p", themaAbo: "o", themaPub: "i", localKey: "0123456789abcdef", endpunkt: "e", fristMs: 400 };
{
  const [hier, dort] = leitungsPaar();
  geraet(dort, { antworten: { get_status: [{ state: 8, battery: 77 }], reset_consumable: { fehler: { code: -10007, message: "invalid" } } } });
  const s = new R.Sitzung(hier, opt);
  await s.start();
  eq("Sitzung get_status", (await s.rpc("get_status"))[0].battery, 77);
  eq("Sitzung app_start", await s.rpc("app_start"), ["ok"]);
  await wirft("Sitzung Gerätefehler", () => s.rpc("reset_consumable", ["x"]), e => e.code === "geraet" && e.geraet.code === -10007);
  eq("Sitzung Push gemerkt", s.pushes.length >= 1, true);
  await s.ende();
}
{
  // verspätete Antwort (nach der Frist): Sie darf die Antwort des nächsten Befehls nicht verschlucken (nur EIN Lesevorgang offen)
  const [hier, dort] = leitungsPaar();
  geraet(dort, { verzoegert: { get_clean_summary: 600 }, antworten: { get_clean_summary: { records: [] } } });
  const s = new R.Sitzung(hier, opt);
  await s.start();
  await wirft("verspätete Antwort → Frist", () => s.rpc("get_clean_summary"), e => e.code === "zeit");
  await new Promise(r => setTimeout(r, 300));   // die verspätete Antwort kommt, während der nächste Befehl wartet
  eq("nächster Befehl bekommt seine Antwort trotz verspäteter Antwort davor", await s.rpc("app_start"), ["ok"]);
  eq("und der übernächste ebenso", await s.rpc("app_pause"), ["ok"]);
  await s.ende();
}
{
  // verlorene Antwort (QoS 0): Der nach der Frist weiter offene Lesevorgang darf die nächste Antwort nicht abfangen
  const [hier, dort] = leitungsPaar();
  geraet(dort, { still: ["get_clean_summary"], ohneFremd: true });
  const s = new R.Sitzung(hier, opt);
  await s.start();
  await wirft("verlorene Antwort → Frist", () => s.rpc("get_clean_summary"), e => e.code === "zeit");
  eq("Befehl nach verlorener Antwort bekommt seine Antwort", await s.rpc("app_start").catch(e => e.code), ["ok"]);
  eq("und der nächste ebenso", await s.rpc("app_pause").catch(e => e.code), ["ok"]);
  await s.ende();
}
{
  // wie python-roborock: Ergebnistext außer "ok" ist ein Fehler ("unknown_method" = nicht unterstützt), ebenso kein Ergebnis
  const [hier, dort] = leitungsPaar();
  geraet(dort, { antworten: { resume_segment_clean: "unknown_method", resolve_error: "fail", app_stop: "ok" }, roh: { app_pause: {} } });
  const s = new R.Sitzung(hier, opt);
  await s.start();
  await wirft("Ergebnis unknown_method → Fehler", () => s.rpc("resume_segment_clean"), e => e.code === "geraet" && e.geraet.code === "unknown_method");
  await wirft("Ergebnis fail → Fehler", () => s.rpc("resolve_error"), e => e.code === "geraet" && e.geraet.code === "fail");
  await wirft("Antwort ohne Ergebnis → Fehler", () => s.rpc("app_pause"), e => e.code === "geraet");
  eq("Ergebnis \"ok\" als Text", await s.rpc("app_stop"), "ok");
  await s.ende();
}
{
  const [hier, dort] = leitungsPaar();
  geraet(dort, { rc: 135 });
  await wirft("CONNACK 135", () => new R.Sitzung(hier, opt).start(), e => e.code === 135);
}
{
  const [hier, dort] = leitungsPaar();
  geraet(dort, { stumm: true });
  const s = new R.Sitzung(hier, opt);
  await s.start();
  await wirft("keine Antwort → Frist", () => s.rpc("get_status"), e => e.code === "zeit");
  await s.ende();
}

// ---------- Bedeutung der Werte
eq("Zustand lädt", L.zustandAus({ state: 8, battery: 64, charge_status: 1, fan_power: 102, water_box_mode: 200 }).text, "lädt");
eq("Zustand voll in der Station", L.zustandAus({ state: 8, battery: 100, charge_status: 1 }).text, "in der Station");
eq("Zustand saugt", L.zustandAus({ state: 18, fan_power: 102, water_box_mode: 200 }), { code: 18, text: "saugt", art: "aktiv", modus: "saugen", leistung: "normal", leistungText: "Normal" });
eq("Zustand saugt und wischt", L.zustandAus({ state: 5, fan_power: 103, water_box_mode: 202, mop_mode: 300 }).text, "saugt und wischt");
eq("Zustand wischt", L.zustandAus({ state: 5, fan_power: 105, water_box_mode: 202, mop_mode: 300 }).text, "wischt");
eq("Zustand 6301", L.zustandAus({ state: 6301 }).text, "wischt");
eq("Zustand zurück", L.zustandAus({ state: 6 }).art, "rueck");
eq("Zustand Pause", L.zustandAus({ state: 10 }).text, "pausiert");
eq("Zustand Fehler", L.zustandAus({ state: 12, error_code: 5 }).art, "fehler");
eq("Zustand offline", L.zustandAus({ state: 101 }).art, "aus");
// Schritte an der Station mitten in einem Auftrag (in_cleaning ≠ 0) zählen als „aktiv“, nach dem Auftrag nicht
eq("Zwischenschritte im Auftrag", [22, 23, 25, 26, 33, 34, 6310].map(c => L.zustandAus({ state: c, in_cleaning: 3 }).art), Array(7).fill("aktiv"));
eq("Zwischenschritte nach dem Auftrag", [22, 23, 25, 26, 33, 34, 6310].map(c => L.zustandAus({ state: c, in_cleaning: 0 }).art), ["station", "station", "station", "rueck", "station", "station", "rueck"]);
eq("Mopps waschen im Auftrag: Text bleibt", L.zustandAus({ state: 23, in_cleaning: 1 }).text, "wäscht die Mopps");
eq("imAuftrag", [0, 1, 2, 3, 4, undefined].map(v => L.imAuftrag({ in_cleaning: v })), [false, true, true, true, true, false]);
// Zustand 2 (Ladegerät getrennt) ist kein Fehler (wie python-roborock/Home Assistant: idle); 9 und 12 ohne Code schon
eq("Zustand 2 steht", [L.zustandAus({ state: 2 }).art, L.fehlerAus({ state: 2, error_code: 0 })], ["steht", null]);
eq("Zustand 9 ohne Code = Fehler", [L.zustandAus({ state: 9, error_code: 0 }).art, L.fehlerAus({ state: 9, error_code: 0 })], ["fehler", { code: 0, text: "Ladeproblem", quelle: "roboter" }]);
eq("Zustand 12 ohne Code = Fehler", L.fehlerAus({ state: 12, error_code: 0 })?.text, "Störung am Roboter");
eq("Zustand 12 mit Code: Text des Codes", L.fehlerAus({ state: 12, error_code: 5 })?.text, "Hauptbürste verklemmt");
eq("Fehlertext", L.fehlerAus({ error_code: 5 }), { code: 5, text: "Hauptbürste verklemmt", quelle: "roboter" });
eq("Fehler unbekannt", L.fehlerAus({ error_code: 77 }).text, "Störung (Code 77)");
eq("Stationsfehler", L.fehlerAus({ error_code: 0, dock_error_status: 39 }).text, "Schmutzwassertank voll");
eq("kein Fehler", L.fehlerAus({ error_code: 0, dock_error_status: 0 }), null);
eq("dss Hinweise", L.hinweiseAus({ dss: (1 << 2) | (1 << 4) | (1 << 10) | (2 << 6), dry_status: 1, rdt: 7200 }).map(x => x.text), ["Frischwasser leer", "Schmutzwasser voll", "Reinigungsmittel leer", "Mopps trocknen · noch 2 h"]);
eq("Modus saugen", L.motorModus("saugen", "turbo", { fan_power: 102, water_box_mode: 203, mop_mode: 301 }), { fan_power: 103, water_box_mode: 200, mop_mode: 300 });
eq("Modus beides", L.motorModus("beides", null, { fan_power: 104, water_box_mode: 203, mop_mode: 301 }), { fan_power: 104, water_box_mode: 203, mop_mode: 301 });
eq("Modus wischen", L.motorModus("wischen", "max", { fan_power: 104, water_box_mode: 200 }), { fan_power: 105, water_box_mode: 202, mop_mode: 300 });
await wirft("Modus unbekannt", () => L.motorModus("tanzen"), e => e.code === 400);
for (const x of ["constructor", "__proto__", "toString", "hasOwnProperty", 102, ["turbo"]])
  await wirft("Saugleistung " + JSON.stringify(x) + " abgelehnt", () => L.motorModus("saugen", x), e => e.code === 400);
await wirft("Modus constructor abgelehnt", () => L.motorModus("constructor"), e => e.code === 400);
// Raumliste: Liste von Paaren (mit Raumtyp) und das flache Format eines einzelnen Raums (python-roborock)
eq("Raumliste Paare", L.raumMap([[16, "101"], [17, "102", 1], [18], "x", [1.5, "y"]]), [[16, "101"], [17, "102"], [18, ""]]);
eq("Raumliste flach (ein Raum)", L.raumMap([16, "101"]), [[16, "101"]]);
eq("Raumliste flach mit Zahl", L.raumMap([16, 101]), [[16, "101"]]);
eq("Raumliste leer/ungültig", [L.raumMap([]), L.raumMap(null), L.raumMap({ a: 1 })], [[], [], []]);
eq("Modus erkennen", [L.modusAus({ fan_power: 110 }), L.modusAus({ fan_power: 106, water_box_mode: 200 }), L.modusAus({ fan_power: 105, water_box_mode: 201 }), L.modusAus({ fan_power: 102, water_box_mode: 201 })], ["smart", "individuell", "wischen", "beides"]);
const w = L.wartungAus([{ main_brush_work_time: 324000, side_brush_work_time: 720000, filter_work_time: 520000, sensor_dirty_time: 0, strainer_work_times: 12, dust_collection_work_times: 30 }]);
eq("Wartung", w.map(x => [x.name, x.text, x.faellig, x.bald]), [["Hauptbürste", "noch 210 h", false, false], ["Seitenbürste", "fällig", true, false], ["Filter", "noch 6 h", false, true], ["Sensoren reinigen", "noch 30 h", false, false], ["Wasserfilter der Station", "noch 138×", false, false], ["Staubbeutel der Station", "noch 60×", false, false]]);
eq("letzte Id Objekt", L.letzteId({ clean_time: 1, records: [1764700000, 1764800000, 1764600000] }), 1764800000);
eq("letzte Id Liste", L.letzteId([1, 2, 3, [1764000000, 1765000000]]), 1765000000);
eq("letzte Reinigung Liste", L.letzteAus([[1764800000, 1764802280, 2280, 46000000, 0, 1]]), { beginn: 1764800000000, ende: 1764802280000, dauer: 2280, flaeche: 46 });
eq("letzte Reinigung Phasen", L.letzteAus([{ begin: 100, end: 200, duration: 60, area: 1e6 }, { begin: 300, end: 900, duration: 500, area: 2.55e7 }]), { beginn: 100000, ende: 900000, dauer: 560, flaeche: 26.5 });
eq("Maske", L.maske("test@example.com"), "t…@e….com");

// ---------- Plan und Automatik (Zeiten in Ortszeit, Winter = UTC+1)
const T = s => Date.parse(s);
const jetzt = T("2026-12-07T08:00:00Z");   // Montag 09:00 in Aubing
eq("Ortszeit", L.berlin(jetzt), { tag: "2026-12-07", min: 540 });
eq("amTag", new Date(L.amTag(jetzt, "09:30")).toISOString(), "2026-12-07T08:30:00.000Z");
const plan = { fenster: [{ von: T("2026-12-07T06:30:00Z"), bis: T("2026-12-07T15:30:00Z") }, { von: T("2026-12-08T06:30:00Z"), bis: T("2026-12-08T15:30:00Z") }] };
eq("Plan gültig", L.planPruefen({ v: 1, fenster: plan.fenster }, jetzt).length, 2);
await wirft("Plan ungültig", () => L.planPruefen({ v: 1, fenster: [{ von: 1, bis: 2 }] }, jetzt), e => e.code === 400);
await wirft("Plan mit Zusatzfeld", () => L.planPruefen({ v: 1, fenster: [], x: 1 }, jetzt), e => e.code === 400);
eq("Plan mit Nachweis", L.planPruefen({ v: 1, fenster: plan.fenster, n: "ab".repeat(32) }, jetzt).length, 2);
for (const n of ["AB".repeat(32), "ab".repeat(31), 5, null, "ab".repeat(32) + "\n"])
  await wirft("Plan mit ungültigem Nachweis " + JSON.stringify(n), () => L.planPruefen({ v: 1, fenster: [], n }, jetzt), e => e.code === 400);
const auto = { an: true, ab: "09:30", raeume: [], nurNachTag: true };
eq("Automatik aus", L.autoNaechster({ auto: { ...auto, an: false }, plan }, jetzt), null);
const n1 = L.autoNaechster({ auto, plan }, jetzt);
eq("Automatik geplant 09:30", [new Date(n1.von).toISOString(), n1.faellig], ["2026-12-07T08:30:00.000Z", false]);
eq("Automatik fällig", L.autoNaechster({ auto, plan }, T("2026-12-07T09:00:00Z")).faellig, true);
eq("Automatik heute schon gelaufen → morgen", new Date(L.autoNaechster({ auto, plan, tagGelaufen: "2026-12-07" }, T("2026-12-07T09:00:00Z")).von).toISOString(), "2026-12-08T08:30:00.000Z");
eq("Automatik ausgelassen (Wir sind da) → morgen", L.autoNaechster({ auto, plan, aus: [plan.fenster[0].von] }, T("2026-12-07T09:00:00Z")).faellig, false);
eq("Automatik zu knapp vor Fensterende", L.autoNaechster({ auto, plan: { fenster: [plan.fenster[0]] } }, T("2026-12-07T14:45:00Z")), null);
eq("Automatik nie nach 20 Uhr", L.autoNaechster({ auto: { ...auto, ab: "21:00" }, plan: { fenster: [plan.fenster[0]] } }, jetzt), null);
const gut = { state: 8, battery: 90, charge_status: 1, error_code: 0, dock_error_status: 0 };
eq("Gerät bereit", L.autoGeraet(gut, T("2026-12-05T10:00:00Z"), auto, jetzt), null);
eq("Gerät Akku", L.autoGeraet({ ...gut, battery: 29 }, null, auto, jetzt), "Akku unter 30 %");
eq("Gerät Fehler", L.autoGeraet({ ...gut, error_code: 8 }, null, auto, jetzt), "Fehler am Roboter");
eq("Gerät Station", L.autoGeraet({ ...gut, dock_error_status: 38 }, null, auto, jetzt), "Fehler an der Station");
eq("Gerät unterwegs", L.autoGeraet({ ...gut, state: 5, charge_status: 0 }, null, auto, jetzt), "nicht in der Station");
eq("Gerät wäscht mitten im Auftrag die Mopps", L.autoGeraet({ ...gut, state: 23, in_cleaning: 1 }, null, auto, jetzt), "Reinigung läuft");
eq("Gerät lädt mitten im Auftrag", L.autoGeraet({ ...gut, state: 8, in_cleaning: 3 }, null, auto, jetzt), "Reinigung läuft");
eq("Gerät Ladeproblem ohne Code", L.autoGeraet({ ...gut, state: 9 }, null, auto, jetzt), "Fehler am Roboter");
eq("Gerät schon gereinigt", L.autoGeraet(gut, T("2026-12-06T18:00:00Z"), auto, jetzt), "letzte Reinigung keinen Tag her");
eq("Regel abgeschaltet", L.autoGeraet(gut, T("2026-12-06T18:00:00Z"), { ...auto, nurNachTag: false }, jetzt), null);
// „über einen Tag her“ = 20 h: Die Reinigung von gestern 09:30–10:30 hindert den Start heute 09:30 nicht (kein Wandern der Startzeit)
eq("gestern zur selben Zeit gereinigt (1 h): heute wieder", L.autoGeraet(gut, T("2026-12-06T09:30:00Z"), auto, T("2026-12-07T08:30:00Z")), null);
eq("nichtVor aus letzter Reinigung", [L.nichtVorAus(auto, { ende: 1000 }), L.nichtVorAus({ ...auto, nurNachTag: false }, { ende: 1000 }), L.nichtVorAus(auto, { leer: true }), L.nichtVorAus(auto, null)], [1000 + 20 * 3600e3, 0, 0, 0]);
{
  // Woche Mo–Fr, Fenster 09:00–15:30, frühestens 09:00, Reinigung 1 h: Start jeden Tag 09:00
  const tage = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"], planW = { fenster: tage.map(d => ({ von: T(d + "T08:00:00Z"), bis: T(d + "T14:30:00Z") })) };
  let letzte = null, tag = null; const starts = [];
  for (const d of tage) for (let t = T(d + "T05:00:00Z"); t < T(d + "T15:00:00Z"); t += 5 * 60e3) {
    const n = L.autoNaechster({ auto: { ...auto, ab: "09:00" }, plan: planW, tagGelaufen: tag, nichtVor: L.nichtVorAus(auto, letzte) }, t);
    if (n?.faellig && !L.autoGeraet(gut, letzte?.ende ?? null, auto, t)) { starts.push(new Date(t).toISOString().slice(5, 16)); tag = L.berlin(t).tag; letzte = { ende: t + 3600e3 }; }
  }
  eq("keine wandernde Startzeit (1 h Reinigung)", starts, tage.map(d => d.slice(5) + "T08:00"));
  // gestern 14:00–15:00 von Hand gereinigt → heute frühestens 11:00 (so steht es auch in Zeile und Zeitleiste)
  const n = L.autoNaechster({ auto: { ...auto, ab: "09:00" }, plan: planW, nichtVor: L.nichtVorAus(auto, { ende: T("2026-12-07T14:00:00Z") }) }, T("2026-12-08T06:00:00Z"));
  eq("geplanter Start nach letzter Reinigung", new Date(n.von).toISOString(), "2026-12-08T10:00:00.000Z");
}
// Zeitumstellung: frühestens 09:00 bleibt 09:00 Ortszeit (Fenster ab 01:30 vor der Umstellung)
eq("amTag Umstellung Oktober", new Date(L.amTag(T("2027-10-30T23:30:00Z"), "09:00")).toISOString(), "2027-10-31T08:00:00.000Z");
eq("amTag Umstellung März", new Date(L.amTag(T("2027-03-28T00:30:00Z"), "09:00")).toISOString(), "2027-03-28T07:00:00.000Z");
eq("Automatik am Tag der Umstellung", new Date(L.autoNaechster({ auto: { ...auto, ab: "09:00" }, plan: { fenster: [{ von: T("2027-10-30T23:30:00Z"), bis: T("2027-10-31T10:00:00Z") }] } }, T("2027-10-30T23:00:00Z")).von).toISOString(), "2027-10-31T08:00:00.000Z");
eq("Besuch", [L.besuchAktiv({ a: { an: true, t: jetzt - 3600e3 } }, jetzt), L.besuchAktiv({ a: { an: true, t: jetzt - 80 * 3600e3 } }, jetzt), L.besuchAktiv({}, jetzt)], [true, false, false]);
eq("Einstellung prüfen", L.autoPruefen({ an: true, ab: "08:15", raeume: [16, 16, 17], nurNachTag: false }), { an: true, ab: "08:15", raeume: [16, 17], nurNachTag: false });
await wirft("Einstellung ungültig", () => L.autoPruefen({ an: true, ab: "25:00" }), e => e.code === 400);

// ---------- Korrektur nach der zweiten Gegenprüfung: reine Bausteine
// offener Auftrag in der Station bzw. im Stehen (Zwischenladen, nach Pause zur Station): auftrag → „Weiter“ statt neuer Start
{
  const z1 = L.zustandAus({ state: 8, battery: 41, charge_status: 1, in_cleaning: 3, error_code: 0 });
  const z2 = L.zustandAus({ state: 100, battery: 100, charge_status: 1, in_cleaning: 3, error_code: 0 });
  const z3 = L.zustandAus({ state: 3, battery: 80, charge_status: 0, in_cleaning: 1, error_code: 0 });
  const z4 = L.zustandAus({ state: 8, battery: 90, charge_status: 1, in_cleaning: 0, error_code: 0 });
  eq("offener Auftrag beim Zwischenladen", [z1.art, z1.text, z1.auftrag], ["station", "lädt zwischendurch", true]);
  eq("offener Auftrag in der Station (voll)", [z2.art, z2.text, z2.auftrag], ["station", "unterbrochen", true]);
  eq("offener Auftrag im Stehen", [z3.art, z3.auftrag], ["steht", true]);
  eq("ohne Auftrag kein Merkmal", z4.auftrag, undefined);
}
// Region: Fehlercode (9002 gebremst, sonstige) bricht ab – keine weitere Region; country/countrycode leer → nächste Region
await wirft("Region: 9002 → 429", () => L.regionAntwort({ code: 9002, msg: "too many" }), e => e.code === 429);
await wirft("Region: unbekannter Code → 502", () => L.regionAntwort({ code: 1001 }), e => e.code === 502);
await wirft("Region: 2003 → 400", () => L.regionAntwort({ code: 2003 }), e => e.code === 400);
eq("Region: Konto nicht hier", L.regionAntwort({ code: 200, data: { url: "https://usiot.roborock.com", country: null, countrycode: null } }), null);
eq("Region: Konto hier", L.regionAntwort({ code: 200, data: { url: "https://euiot.roborock.com/", country: "DE", countrycode: "49" } }),
  { url: "https://euiot.roborock.com", country: "DE", countrycode: "49" });
// Plan der Seite: älter als 13 h → nicht mehr danach starten
eq("Plan alt", [L.planAlt({ t: 0 }, 13 * 3600e3 + 1), L.planAlt({ t: 0 }, 13 * 3600e3), L.planAlt(null, 1), L.planAlt({}, 1)], [true, false, true, true]);

// ---------- Dienst im Prozess (ohne Netz und ohne Broker): cloudflare:workers/sockets ersetzt, Speicher als Map, Uhr gestellt.
// Verbindungen zum Broker werden nur gezählt und schlagen fehl; Web-Anfragen beantwortet ein Ersatz im Prozess (erfunden).
const HAKEN = `const W = "data:text/javascript," + encodeURIComponent("export class DurableObject { constructor(c, e) { this.ctx = c; this.env = e; } }");
const S = "data:text/javascript," + encodeURIComponent("export const connect = (...a) => globalThis.__saugerVerbinde(...a);");
export async function resolve(spec, ctx, next) {
  if (spec === "cloudflare:workers") return { url: W, shortCircuit: true };
  if (spec === "cloudflare:sockets") return { url: S, shortCircuit: true };
  return next(spec, ctx);
}`;
register("data:text/javascript," + encodeURIComponent(HAKEN));
const { default: dienstNachAussen, SaugerState } = await import("./index.js");
{
  const echtJetzt = Date.now, echtFetch = globalThis.fetch;
  let uhr = Date.parse("2026-12-08T09:00:00Z"), verbindungen = 0, brokerCode = 136;
  const web = [];
  let regionEU = null;   // Antwort der EU-Region (null: Konto nicht hier)
  Date.now = () => uhr;
  globalThis.__saugerVerbinde = () => { verbindungen++; throw Object.assign(new Error("Broker lehnt ab"), { code: brokerCode }); };
  globalThis.fetch = async u => {   // nur erfundene Antworten, nie ins Netz
    const x = new URL(String(u)); web.push(x.hostname);
    const d = x.hostname === "euiot.roborock.com" && regionEU ? regionEU : { code: 200, msg: "success", data: { url: x.origin, country: null, countrycode: null } };
    return new Response(JSON.stringify(d), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const speicher = () => { const m = new Map(), k = v => (v === undefined ? v : structuredClone(v));
    return { m, get: async x => k(m.get(x)), put: async (x, v) => { m.set(x, k(v)); }, delete: async x => { for (const y of [].concat(x)) m.delete(y); } }; };
  const dienst = (werte = {}) => { const s = speicher(); for (const [x, v] of Object.entries(werte)) s.m.set(x, v); return { d: new SaugerState({ storage: s }, {}), s }; };
  const zug = { token: "tok-erfunden", rriot, homeId: 4711, duid: "TESTDUID01", localKey: "0123456789abcdef", model: "roborock.vacuum.a147", pv: "1.0", online: true, seit: 1, konto: "t…@e….com" };
  try {
    // Region: EU gebremst (9002) → 429, nur die EU gefragt; Konto in keiner Region → nur EU und USA gefragt (nicht China/Russland)
    let { d } = dienst();
    regionEU = { code: 9002, msg: "too many" };
    await wirft("Dienst: Region gebremst → 429", () => d.loginCode({ email: "test@example.com" }), e => e.code === 429);
    eq("Dienst: gebremst – keine weitere Region gefragt", web.splice(0), ["euiot.roborock.com"]);
    regionEU = null;
    await wirft("Dienst: kein Konto → 400", () => d.loginCode({ email: "test@example.com" }), e => e.code === 400);
    eq("Dienst: E-Mail nur an EU und USA", web.splice(0), ["euiot.roborock.com", "usiot.roborock.com"]);

    // Automatik: Plan seit über 13 h nicht erneuert → kein Start (kein Kontakt zum Roboter), Grund in /status
    const fenster = [{ von: uhr - 10 * 60e3, bis: uhr + 3 * 3600e3 }];
    const roh = { state: 8, battery: 100, charge_status: 1, in_cleaning: 0, error_code: 0, dock_error_status: 0, fan_power: 102 };
    ({ d } = dienst({ zugang: zug, auto: { an: true, ab: "00:00", raeume: [], nurNachTag: false }, plan: { t: uhr - 14 * 3600e3, fenster },
      stand: { t: uhr, kt: uhr, ok: true, status: roh } }));
    verbindungen = 0;
    await d.taktLauf();
    eq("Dienst: alter Plan → kein Start", verbindungen, 0);
    eq("Dienst: alter Plan → Grund sichtbar", (await d.antwort(zug, { t: uhr, kt: uhr, ok: true, status: roh })).automatik.ruht, "Zeitfenster seit über 13 h nicht erneuert");

    // Uhrzeiten der Automatik nur mit dem Nachweis, der mit dem Plan kam (aus der Dienst-PIN); gespeichert wird nur sein Hash
    {
      const NW = "c0ffee".repeat(10) + "0123", ANDERS = "0".repeat(64), st = { t: uhr, kt: uhr, ok: true, status: roh };
      const fe = [{ von: uhr + 60 * 60e3, bis: uhr + 4 * 3600e3 }];
      let s2;
      ({ d, s: s2 } = dienst({ zugang: zug, auto: { an: true, ab: "00:00", raeume: [], nurNachTag: false } }));
      await d.planSetzen({ v: 1, fenster: fe, n: NW });
      eq("Dienst: Nachweis nur als Hash gespeichert", [s2.m.get("plan").n === createHash("sha256").update(NW).digest("hex"), JSON.stringify(s2.m.get("plan")).includes(NW)], [true, false]);
      const sicht = async n => { const a = await d.antwort(zug, st, n); return [a.automatik.geplant, a.planNaechstes]; };
      eq("Dienst: mit Nachweis Uhrzeiten", await sicht(NW), [{ von: fe[0].von, bis: fe[0].bis }, { von: fe[0].von, bis: fe[0].bis }]);
      for (const [was, n] of [["ohne", null], ["falscher", ANDERS], ["kaputter", "x"]])
        eq(`Dienst: ${was} Nachweis keine Uhrzeiten`, await sicht(n), [{ verdeckt: true }, null]);
      await d.planSetzen({ v: 1, fenster: fe });
      eq("Dienst: Plan ohne Nachweis → niemand sieht Uhrzeiten", [s2.m.get("plan").n, await sicht(NW)], [null, [{ verdeckt: true }, null]]);
      await d.planSetzen({ v: 1, fenster: fe, n: NW });
      await d.planEnde();
      eq("Dienst: „Wir sind da“ behält den Nachweis", s2.m.get("plan").n === createHash("sha256").update(NW).digest("hex"), true);
    }

    // Abruf ohne je einen Status, Broker lehnt ab (136): nicht bei jedem Abruf neu anmelden, danach 1, 2, 4 … min Pause (≤ 1 h)
    ({ d } = dienst({ zugang: zug }));
    verbindungen = 0;
    for (let i = 0; i < 120; i++) { await d.status().catch(() => {}); await d.status().catch(() => {}); uhr += 30e3; }
    eq("Dienst: 60 min, 2 Seiten, Broker 136 → höchstens 7 Anmeldungen", verbindungen <= 7 && verbindungen >= 3, true);
    // Bremscodes von MQTT 5 (151 Kontingent) sperren wie 135
    let s;
    ({ d, s } = dienst({ zugang: zug }));
    brokerCode = 151;
    await d.status().catch(() => {});
    eq("Dienst: Broker 151 → Sperre", (s.m.get("sperre")?.bis || 0) > uhr, true);

    // abgelaufene Anmeldung (2010) bleibt nach einer gelungenen MQTT-Sitzung stehen; „abgelehnt“ (135) ist damit erledigt
    ({ d, s } = dienst({ zugang: zug, verloren: { t: uhr, grund: "abgelaufen" } }));
    await d.kontaktOk();
    eq("Dienst: „neu anmelden“ bleibt nach gelungener Sitzung", s.m.get("verloren")?.grund, "abgelaufen");
    ({ d, s } = dienst({ zugang: zug, verloren: { t: uhr, grund: "abgelehnt" } }));
    await d.kontaktOk();
    eq("Dienst: „abgelehnt“ nach gelungener Sitzung weg", s.m.has("verloren"), false);

    // „Zugang löschen“: danach legen weder der Abruf (/status?besuch=) noch /besuch, /automatik, /plan, /plan/ende etwas ab
    ({ d, s } = dienst({ zugang: zug, besuch: { x: { an: true, t: uhr } }, plan: { t: uhr, fenster: [] } }));
    await d.abmelden();
    for (const f of [() => d.besuchSetzen("-", true, true), () => d.besuchSetzen("-", false), () => d.automatikSetzen({ an: true }),
      () => d.planSetzen({ v: 1, fenster: [] }), () => d.planEnde()])
      await wirft("Dienst: ohne Zugang nichts speichern → 409", f, e => e.code === 409);
    eq("Dienst: nach „Zugang löschen“ bleibt nichts", [...s.m.keys()].filter(k => k !== "anmZaehler"), []);

    // jeder Anmeldeversuch zählt sofort (vor der Anfrage an Roborock), nach 5 Versuchen ist der Code verbraucht
    ({ d, s } = dienst({ anm: { base: "https://euiot.roborock.com", country: "DE", countrycode: "49", clientid: "x", bis: uhr + 60e3, versuche: 0 } }));
    for (let i = 0; i < 5; i++) await d.loginAnmelden({ email: "test@example.com", code: "123456" }).catch(() => {});
    eq("Dienst: jeder Anmeldeversuch zählt", s.m.get("anm")?.versuche, 5);
    await wirft("Dienst: 6. Versuch → 429", () => d.loginAnmelden({ email: "test@example.com", code: "123456" }), e => e.code === 429);
    web.splice(0);
  } finally { Date.now = echtJetzt; globalThis.fetch = echtFetch; delete globalThis.__saugerVerbinde; }
}

// ---------- Dienst mit nachgebautem Roboter: Anmeldung, Status, Befehle, Automatik, Wege (alles erfunden, nichts geht ins Netz)
{
  const echtJetzt = Date.now, echtFetch = globalThis.fetch, echtWecker = globalThis.setTimeout;
  const MIN = 60e3, H = 3600e3, TAG0 = Date.parse("2026-12-08T09:00:00Z");   // Dienstag, 10 Uhr in Aubing
  let uhr = TAG0, robo = {}, leitungen = [], web = [], netz = {};
  Date.now = () => uhr;
  globalThis.setTimeout = (f, ms, ...a) => echtWecker(f, ms / 100, ...a);   // Wartezeiten (3 s vor einer Wiederholung, 10 s Frist) hundertmal schneller
  globalThis.__saugerVerbinde = (ziel, art) => {
    leitungen.push([ziel.hostname, ziel.port, art.secureTransport]);
    if (robo.keineLeitung) throw new Error("keine Verbindung");
    const [hier, dort] = leitungsPaar();
    geraet(dort, robo);
    return { writable: { getWriter: () => ({ write: b => hier.write(b) }) }, close: () => hier.close(),
      readable: { getReader: () => ({ read: async () => { const value = await hier.read(); return value ? { done: false, value } : { done: true }; } }) } };
  };
  const EU = "https://euiot.roborock.com", API = "https://api-eu.roborock.com", SCHLUESSEL = "0123456789abcdef";
  const ROBO = { duid: "TESTDUID01", productId: "p1", localKey: SCHLUESSEL, pv: "1.0", online: true };
  const LISTE = { products: [{ id: "p1", model: "roborock.vacuum.a147" }], devices: [ROBO], rooms: [{ id: 101, name: "Zimmer A" }, { id: "102", name: "Zimmer B" }] };
  const RR = { u: "user123", s: "pass123", h: "unknown123", k: "qiCNieZa", r: { r: "EU", a: API + "/", m: "ssl://mqtt-eu.roborock.com:8883", l: "" } };
  const NETZ = () => ({
    "/api/v1/getUrlByEmail": { code: 200, data: { url: EU, country: "DE", countrycode: "49" } },
    "/api/v4/email/code/send": { code: 200 }, "/api/v3/key/sign": { code: 200, data: { k: "schluessel" } },
    "/api/v3/app/agreement/latest": { code: 200, data: { majorVersion: 15, minorVersion: 2 } },
    "/api/v4/auth/email/login/code": { code: 200, data: { token: "tok-erfunden", nickname: "Nicht Speichern", rruid: "konto-4711", rriot: RR } },
    "/api/v1/getHomeDetail": { code: 200, data: { rrHomeId: 4711, name: "Nicht Speichern" } },
    "/v3/user/homes/4711": { success: true, result: LISTE },
  });
  globalThis.fetch = async (u, opt = {}) => {
    const x = new URL(String(u)), a = netz[x.pathname];
    web.push({ host: x.hostname, pfad: x.pathname, frage: Object.fromEntries(x.searchParams), kopf: opt.headers || {}, koerper: opt.body ? Object.fromEntries(new URLSearchParams(opt.body)) : null, um: opt.redirect });
    if (a === undefined) throw new TypeError("nicht erreichbar");
    return new Response(typeof a === "string" ? a : JSON.stringify(a), { status: 200 });
  };
  const speicher = () => { const m = new Map(), k = v => (v === undefined ? v : structuredClone(v));
    return { m, get: async x => k(m.get(x)), put: async (x, v) => { m.set(x, k(v)); }, delete: async x => { for (const y of [].concat(x)) m.delete(y); } }; };
  const dienst = (werte = {}) => { const s = speicher(); for (const [x, v] of Object.entries(werte)) s.m.set(x, v); return { d: new SaugerState({ storage: s }, {}), s }; };
  const zug = { token: "tok-erfunden", rriot: { ...RR, r: { a: API, m: RR.r.m } }, base: EU, clientid: "kennung", homeId: 4711, duid: ROBO.duid, localKey: SCHLUESSEL, model: "roborock.vacuum.a147", pv: "1.0", online: true, seit: 1, konto: "t…@e….com" };
  const ruhe = { state: 8, battery: 100, charge_status: 1, in_cleaning: 0, error_code: 0, dock_error_status: 0, fan_power: 102, water_box_mode: 200, mop_mode: 300, map_status: 3 };
  const faehrt = { ...ruhe, state: 18, charge_status: 0, in_cleaning: 3, battery: 88, clean_percent: 40, clean_time: 900, clean_area: 14250000 };
  const gestern = t => Math.round(t / 1000);
  // ein Roboter mit veränderlichem Zustand; letzte Reinigung vor 30 h
  const roboter = (status = ruhe, mehr = {}) => { const r = { gehoert: [], status, antworten: {
    get_status: () => [r.status], get_consumable: [{ main_brush_work_time: 540000, filter_work_time: 540000 }], get_room_mapping: [[16, "101"], [17, "102"]],
    get_clean_summary: { records: [gestern(uhr - 31 * H)] }, get_clean_record: [[gestern(uhr - 31 * H), gestern(uhr - 30 * H), 3600, 40500000, 0, 1]] }, ...mehr };
    return r; };
  const namen = { t: TAG0, n: { 101: "Zimmer A", 102: "Zimmer B" } };
  const neu = (r, werte = {}) => { robo = r; leitungen = []; web = []; netz = NETZ(); return dienst({ zugang: zug, namen, ...werte }); };
  const MAIL = "test@example.com";
  try {
    // ---- Anmeldung
    let { d, s } = dienst(); netz = NETZ();
    eq("Anmeldung: ohne Zugang meldet /status „nicht eingerichtet“", await d.fetch(new Request("https://x/status")).then(async r => [r.status, await r.json()]),
      [409, { error: "Saugroboter nicht eingerichtet", eingerichtet: false, codeOffen: false }]);
    await wirft("Anmeldung: keine E-Mail-Adresse → 400", () => d.loginCode({ email: "kein-at" }), e => e.code === 400);
    eq("Anmeldung: Code angefordert", await d.loginCode({ email: ` ${MAIL} ` }), { ok: true, gueltig: 900 });
    eq("Anmeldung: Anfrage an die zuständige Region, Weiterleitungen nie gefolgt", web.map(x => [x.host, x.pfad, x.um]), [["euiot.roborock.com", "/api/v1/getUrlByEmail", "manual"], ["euiot.roborock.com", "/api/v4/email/code/send", "manual"]]);
    eq("Anmeldung: Art der Code-Anfrage", web[1].koerper, { email: MAIL, type: "login", platform: "" });
    eq("Anmeldung: Code offen", (await d.fetch(new Request("https://x/status")).then(r => r.json())).codeOffen, true);
    await wirft("Anmeldung: Code ohne Ziffern → 400", () => d.loginAnmelden({ email: MAIL, code: "abc" }), e => e.code === 400);
    web = []; uhr += MIN;
    eq("Anmeldung: gelungen", await d.loginAnmelden({ email: MAIL, code: "738201" }), { ok: true, konto: "t…@e….com" });
    eq("Anmeldung: Reihenfolge der Anfragen", web.map(x => x.pfad), ["/api/v3/key/sign", "/api/v3/app/agreement/latest", "/api/v4/auth/email/login/code", "/api/v1/getHomeDetail", "/v3/user/homes/4711"]);
    eq("Anmeldung: Version der Nutzungsbedingungen", [web[2].koerper.majorVersion, web[2].koerper.minorVersion], ["15", "2"]);
    eq("Anmeldung: Gerät und Raumnamen gespeichert", [s.m.get("zugang").duid, s.m.get("zugang").rriot.r, s.m.get("namen").n], ["TESTDUID01", { a: API, m: RR.r.m }, { 101: "Zimmer A", 102: "Zimmer B" }]);
    eq("Anmeldung: weder E-Mail noch Name, Konto-ID oder Code im Speicher", /example\.com|Nicht Speichern|konto-4711|738201/.test(JSON.stringify([...s.m])), false);
    eq("Anmeldung: der offene Code ist verbraucht", s.m.has("anm"), false);
    // neu anmelden: derselbe Roboter behält Automatik und Plan, ein anderer beginnt leer
    const offen = { base: EU, country: "DE", countrycode: "49", clientid: "x", bis: uhr + 10 * MIN, versuche: 0 };
    const vorher = { zugang: zug, auto: { an: true }, plan: { t: uhr, fenster: [] }, verloren: { t: 1, grund: "abgelaufen" }, sperre: { bis: uhr + H, stufe: 1 } };
    ({ d, s } = dienst({ ...vorher, anm: offen }));
    await d.loginAnmelden({ email: MAIL, code: "1234" });
    eq("neu anmelden: derselbe Roboter behält Automatik und Plan, Sperre und Hinweis sind weg", ["auto", "plan", "verloren", "sperre"].map(k => s.m.has(k)), [true, true, false, false]);
    ({ d, s } = dienst({ ...vorher, zugang: { ...zug, duid: "ANDERER" }, anm: offen }));
    await d.loginAnmelden({ email: MAIL, code: "1234" });
    eq("neu anmelden: anderer Roboter beginnt ohne Automatik und Plan", ["auto", "plan"].map(k => s.m.has(k)), [false, false]);
    // Antworten von Roborock auf die Code-Anfrage und die Anmeldung
    for (const [code, soll] of [[2008, 400], [9002, 429], [3030, 400], [500, 502]]) {
      ({ d, s } = dienst()); netz = { ...NETZ(), "/api/v4/email/code/send": { code } };
      await wirft(`Code-Anfrage: Antwort ${code} → ${soll}`, () => d.loginCode({ email: MAIL }), e => e.code === soll);
      eq(`Code-Anfrage: Antwort ${code} – kein offener Code`, s.m.has("anm"), false);
    }
    netz = {}; ({ d } = dienst());
    await wirft("Code-Anfrage: keine Region erreichbar → 502", () => d.loginCode({ email: MAIL }), e => e.code === 502 && e.message === "Roborock nicht erreichbar");
    netz = { ...NETZ(), "/api/v1/getUrlByEmail": { code: 200, data: { url: "https://euiot.roborock.com.example.net", country: "DE" } } };
    web = []; ({ d } = dienst());
    await wirft("Code-Anfrage: fremde Adresse als Region → 502", () => d.loginCode({ email: MAIL }), e => e.code === 502);
    eq("Code-Anfrage: an die fremde Adresse geht nichts", web.map(x => x.host), ["euiot.roborock.com"]);
    netz = NETZ(); ({ d } = dienst());
    for (let i = 0; i < 3; i++) { await d.loginCode({ email: MAIL }); uhr += MIN; }
    await wirft("Code-Anfrage: höchstens drei je Stunde", () => d.loginCode({ email: MAIL }), e => e.code === 429);
    const anmelden = async (netzNeu, werte = {}) => { netz = { ...NETZ(), ...netzNeu }; const x = dienst({ anm: { ...offen, bis: uhr + 10 * MIN }, ...werte }); return [x, () => x.d.loginAnmelden({ email: MAIL, code: "1234" })]; };
    const LOGIN = "/api/v4/auth/email/login/code", HAUS = "/v3/user/homes/4711", kontoOhne = rr => ({ code: 200, data: { token: "t", rriot: { ...RR, ...rr } } });
    for (const [was, n, soll, text] of [
      ["Code falsch", { [LOGIN]: { code: 2018 } }, 400, /^Code falsch$/], ["Nutzungsbedingungen offen", { [LOGIN]: { code: 3009 } }, 400, /Nutzungsbedingungen/],
      ["Nutzungsbedingungen neu", { [LOGIN]: { code: 3006 } }, 400, /Nutzungsbedingungen/], ["Region unbekannt", { [LOGIN]: { code: 3039 } }, 400, /Region/],
      ["abgelehnt", { [LOGIN]: { code: 1 } }, 502, /lehnt/], ["Signatur fehlt", { "/api/v3/key/sign": { code: 200, data: {} } }, 502, /gestört/],
      ["Zugang unvollständig", { [LOGIN]: kontoOhne({ h: "" }) }, 502, /unvollständig/], ["API-Adresse fremd", { [LOGIN]: kontoOhne({ r: { a: "https://example.net", m: RR.r.m } }) }, 502, /unvollständig/],
      ["API-Adresse ohne TLS", { [LOGIN]: kontoOhne({ r: { a: "http://api-eu.roborock.com", m: RR.r.m } }) }, 502, /unvollständig/],
      ["Broker fremd", { [LOGIN]: kontoOhne({ r: { a: API, m: "ssl://mqtt.example.net:8883" } }) }, 502, /Broker/], ["Broker ohne TLS", { [LOGIN]: kontoOhne({ r: { a: API, m: "tcp://mqtt-eu.roborock.com:1883" } }) }, 502, /Broker/],
      ["Antwort unlesbar", { [LOGIN]: "<html>" }, 502, /unverständlich/], ["kein Zuhause", { "/api/v1/getHomeDetail": { code: 200, data: {} } }, 400, /Zuhause/],
      ["Anmeldung schon abgelaufen", { "/api/v1/getHomeDetail": { code: 2010 } }, 409, /abgelaufen/], ["Geräteliste gesperrt", { [HAUS]: { success: false } }, 502, /Geräteliste/],
      ["kein Saugroboter", { [HAUS]: { success: true, result: { ...LISTE, products: [{ id: "p1", model: "roborock.wm.a102" }] } } }, 400, /Kein Saugroboter/],
      ["anderes Protokoll", { [HAUS]: { success: true, result: { ...LISTE, devices: [{ ...ROBO, pv: "B01" }] } } }, 400, /Protokoll/],
      ["Gerätedaten kaputt", { [HAUS]: { success: true, result: { ...LISTE, devices: [{ ...ROBO, duid: "../x" }] } } }, 502, /Gerätedaten/]]) {
      const [x, los] = await anmelden(n);
      await wirft(`Anmeldung: ${was} → ${soll}`, los, e => e.code === soll && text.test(e.message));
      eq(`Anmeldung: ${was} – nichts gespeichert`, x.s.m.has("zugang"), false);
    }
    { // ohne Antwort zu den Nutzungsbedingungen: Ersatzwert; geteilter Roboter zählt auch; der Saros 10 geht vor
      const [x, los] = await anmelden({ "/api/v3/app/agreement/latest": "kaputt", [HAUS]: { success: true, result: { products: [{ id: "a", model: "roborock.vacuum.s7" }, { id: "b", model: "roborock.vacuum.a147" }], devices: [{ ...ROBO, duid: "ERSTER", productId: "a" }], receivedDevices: [{ ...ROBO, duid: "GETEILT", productId: "b" }] } } });
      web = []; await los();
      eq("Anmeldung: Ersatz für die Version, geteilter Saros 10 gewählt, ohne Raumliste", [web.find(w => w.pfad === LOGIN).koerper.majorVersion, x.s.m.get("zugang").duid, x.s.m.get("namen").n], ["14", "GETEILT", {}]);
      const [y, los2] = await anmelden({}, { anm: { ...offen, bis: uhr - 1 } });
      await wirft("Anmeldung: Code abgelaufen → 410", los2, e => e.code === 410);
      eq("Anmeldung: abgelaufener Code – kein Zugang", y.s.m.has("zugang"), false);
    }

    // ---- Status
    uhr = TAG0;
    let r = roboter(); ({ d, s } = neu(r));
    let a = await d.status();
    eq("Status: verschlüsselt zum Broker des Kontos", leitungen, [["mqtt-eu.roborock.com", 8883, "on"]]);
    eq("Status: eine Sitzung für alles", r.gehoert, ["get_status", "get_consumable", "get_room_mapping", "get_clean_summary", ["get_clean_record", [gestern(uhr - 31 * H)]]]);
    eq("Status: Antwort", [a.eingerichtet, a.erreichbar, a.online, a.zustand.art, a.zustand.text, a.akku, a.laedt, a.fehler, a.lauf], [true, true, true, "station", "in der Station", 100, false, null, null]);
    eq("Status: Räume mit Namen, Verbrauchsteile, letzte Reinigung", [a.raeume, a.wartung.map(x => [x.name, x.prozent]), a.letzte],
      [[{ id: 16, name: "Zimmer A" }, { id: 17, name: "Zimmer B" }], [["Hauptbürste", 50], ["Filter", 0]], { ende: uhr - 30 * H, dauer: 3600, flaeche: 40.5 }]);
    await d.status(); uhr += 4 * MIN; await d.status();
    eq("Status: in Ruhe 5 min aus dem Zwischenspeicher", leitungen.length, 1);
    uhr += MIN; r.gehoert.length = 0; await Promise.all([d.status(), d.status(), d.status()]);
    eq("Status: danach eine Sitzung für alle Fragenden, nur der Zustand", [leitungen.length, r.gehoert], [2, ["get_status"]]);
    // Reinigung läuft: alle 50 s; ist sie fertig, wird die letzte Reinigung sofort neu gelesen und der Lauf vergessen
    r.status = faehrt; await s.put("lauf", { seit: uhr - 20 * MIN, raeume: ["Zimmer A"], auto: false }); uhr += 5 * MIN;
    a = await d.status();
    eq("Status: läuft", [a.zustand.art, a.lauf], ["aktiv", { seit: uhr - 25 * MIN, raeume: ["Zimmer A"], auto: false, prozent: 40, dauer: 900, flaeche: 14.3 }]);
    r.status = ruhe; r.antworten.get_clean_summary = { records: [gestern(uhr - 20 * MIN)] }; r.antworten.get_clean_record = [{ begin: gestern(uhr - 20 * MIN), end: gestern(uhr), duration: 1200, area: 15e6 }];
    uhr += 51e3; r.gehoert.length = 0; a = await d.status();
    eq("Status: fertig – letzte Reinigung gleich gelesen, Lauf vergessen", [r.gehoert.includes("get_clean_summary"), a.lauf, a.letzte.flaeche, s.m.has("lauf")], [true, null, 15, false]);
    // Karte gewechselt: Raumliste neu; unbekannter Raum: Namen höchstens stündlich über die Web-API
    r.status = { ...ruhe, map_status: 7 }; r.antworten.get_room_mapping = [[16, "101"], [18, "103"]]; uhr += 61 * MIN; web = [];
    netz[HAUS] = { success: true, result: { ...LISTE, devices: [{ ...ROBO, online: false }], rooms: [...LISTE.rooms, { id: 103, name: "Zimmer C" }] } };
    await d.status(); a = await d.status();
    eq("Status: andere Karte – neue Räume samt Namen, Netzstand des Geräts", [a.raeume, a.online, web.map(x => x.pfad)], [[{ id: 16, name: "Zimmer A" }, { id: 18, name: "Zimmer C" }], false, ["/api/v1/getHomeDetail", HAUS]]);
    // Anmeldung abgelaufen (2010): Hinweis bleibt, Namen und Status gehen weiter
    netz["/api/v1/getHomeDetail"] = { code: 2010 }; uhr += 25 * H; await d.status(); a = await d.status();
    eq("Status: Anmeldung abgelaufen → „neu anmelden“, Räume behalten ihre Namen", [a.verloren, a.erreichbar, a.raeume[1].name, (await d.check()).verloren], [true, true, "Zimmer C", true]);
    netz = NETZ(); uhr += 61 * MIN; await d.status(); a = await d.status();
    eq("Status: Token wieder gültig → Hinweis weg", [a.verloren, (await d.check()).verloren], [false, false]);
    // Roboter antwortet nicht: letzter Stand bleibt, „nicht erreichbar“, danach Pause
    r.still = ["get_status"]; uhr += 6 * MIN; leitungen = []; a = await d.status();
    eq("Status: keine Antwort → letzter Stand, nicht erreichbar", [a.erreichbar, a.akku, s.m.get("fehlschlag").n, leitungen.length], [false, 100, 1, 1]);
    uhr += 55e3; await d.status();
    eq("Status: in der Wartezeit keine neue Sitzung", leitungen.length, 1);
    r.still = []; uhr += MIN; a = await d.status();
    eq("Status: danach wieder da", [a.erreichbar, s.m.has("fehlschlag")], [true, false]);
    r = roboter({ ...ruhe, state: 12, error_code: 8 }); ({ d, s } = neu(r)); a = await d.status();
    eq("Status: Fehler am Roboter", [a.zustand.art, a.fehler.text], ["fehler", "Roboter steckt fest"]);
    r = roboter(ruhe, { antworten: { get_status: ["unlesbar"] } }); ({ d, s } = neu(r));
    await wirft("Status: unlesbarer Zustand und kein früherer → 502", () => d.status(), e => e.code === 502);
    r = roboter(ruhe, { abreissen: ["get_consumable"] }); ({ d, s } = neu(r)); a = await d.status();
    eq("Status: Leitung reißt nach dem Zustand ab → Zustand gilt, der Rest fehlt", [a.erreichbar, a.wartung, a.raeume, a.letzte], [true, [], [], null]);
    r = roboter(); r.antworten.get_consumable = { fehler: { code: -10007 } }; r.antworten.get_clean_summary = { records: [] }; ({ d, s } = neu(r)); a = await d.status();
    eq("Status: ein Gerätefehler verdirbt den Rest nicht; noch nie gereinigt", [a.wartung, a.raeume.length, a.letzte], [[], 2, null]);
    // ein gespeicherter Zugang mit fremden Adressen (dürfte es nicht geben): weder Token noch Befehl verlassen den Dienst
    r = roboter(); ({ d, s } = neu(r)); web = []; leitungen = [];
    await wirft("fremde Web-Adresse im Zugang → nichts geht hinaus", () => d.homeId({ ...zug, base: "https://euiot.roborock.com.example.net" }), e => e.code === 502);
    await wirft("fremder Broker im Zugang → keine Verbindung", () => d.sitzung({ ...zug, rriot: { ...RR, r: { a: API, m: "ssl://mqtt.example.net:8883" } } }, async () => {}), e => e.code === 502);
    eq("fremde Adressen: niemand gefragt", [web.length, leitungen.length], [0, 0]);
    // dreimal vom Broker abgelehnt: neu anmelden anbieten; die Sperre ist in der Antwort sichtbar
    r = roboter(); ({ d, s } = neu(r)); await d.status(); r.rc = 135;
    for (let i = 0; i < 3; i++) { uhr += 7 * H; await d.status(); }
    a = await d.status();
    eq("Status: dreimal abgelehnt → Sperre und „neu anmelden“", [a.gesperrtBis > uhr, a.verloren, s.m.get("verloren").grund, s.m.get("kontakt").n135], [true, true, "abgelehnt", 3]);
    await wirft("Befehl während der Sperre → 503", () => d.befehl("start", {}), e => e.code === 503);

    // ---- Befehle
    uhr = TAG0;
    const befehl = async (art, b, st, mehr, werte) => { r = roboter(st, mehr); ({ d, s } = neu(r, { raeume: { t: uhr, karte: 0, map: [[16, "101"], [17, "102"]] }, ...werte })); const e = await d.befehl(art, b || {}).then(x => x, f => [f.code, f.message]); return [e, r.gehoert]; };
    eq("Befehl: ganze Wohnung", await befehl("start"), [{ ok: true }, ["app_start"]]);
    eq("Befehl: gemerkter Lauf", s.m.get("lauf"), { seit: uhr, raeume: [], auto: false });
    eq("Befehl: mit Modus und Leistung", await befehl("start", { modus: "beides", leistung: "turbo" }), [{ ok: true }, [["set_clean_motor_mode", [{ fan_power: 103, water_box_mode: 202, mop_mode: 300 }]], "app_start"]]);
    eq("Befehl: Räume (doppelt genannt nur einmal)", await befehl("raeume", { ids: [17, 16, 17], modus: "saugen" }), [{ ok: true }, [["set_clean_motor_mode", [{ fan_power: 102, water_box_mode: 200, mop_mode: 300 }]], ["app_segment_clean", [{ segments: [17, 16], repeat: 1 }]]]]);
    eq("Befehl: gemerkte Räume", s.m.get("lauf").raeume, ["Zimmer B", "Zimmer A"]);
    for (const [was, art, b, soll] of [["Leistung ohne Modus", "start", { leistung: "max" }, 400], ["unbekannter Modus", "start", { modus: "x" }, 400], ["keine Räume", "raeume", {}, 400], ["leere Räume", "raeume", { ids: [] }, 400],
      ["Räume als Text", "raeume", { ids: ["16"] }, 400], ["fremder Raum", "raeume", { ids: [99] }, 400], ["unbekanntes Teil", "wartung", { teil: "x" }, 400]]) {
      const [e, g] = await befehl(art, b);
      eq(`Befehl: ${was} → ${soll}, nichts an den Roboter`, [e[0], g, leitungen.length], [soll, [], 0]);
    }
    eq("Befehl: Pause", await befehl("pause", {}, faehrt), [{ ok: true }, ["app_pause"]]);
    for (const [n, m] of [[1, "app_start"], [2, "resume_zoned_clean"], [3, "resume_segment_clean"]])
      eq(`Befehl: Weiter bei Auftrag ${n}`, await befehl("weiter", {}, { ...faehrt, state: 10, in_cleaning: n }), [{ ok: true }, ["get_status", m]]);
    eq("Befehl: Weiter auf dem Rückweg", await befehl("weiter", {}, { ...faehrt, state: 10, in_returning: 1 }), [{ ok: true }, ["get_status", "app_charge"]]);
    eq("Befehl: Weiter ohne Auftrag → 400", (await befehl("weiter"))[0], [400, "Keine unterbrochene Reinigung"]);
    let n10003 = 0;
    eq("Befehl: zur Station – „gesperrt“ nach einer Pause wird wiederholt", await befehl("station", {}, faehrt, { antworten: { app_charge: () => (++n10003 < 3 ? { fehler: { code: -10003 } } : ["ok"]) } }), [{ ok: true }, ["app_charge", "app_charge", "app_charge"]]);
    eq("Befehl: zur Station – bleibt „gesperrt“ → 422", (await befehl("station", {}, faehrt, { antworten: { app_charge: { fehler: { code: -10003 } } } }))[0], [422, "Der Roboter lehnt die Rückfahrt ab"]);
    eq("Befehl: zur Station – Leitung reißt ab → 502", (await befehl("station", {}, faehrt, { abreissen: ["app_charge"] }))[0], [502, "Saugroboter nicht erreichbar"]);
    eq("Befehl: Teil getauscht", await befehl("wartung", { teil: "filter_work_time" }, ruhe, { antworten: { get_consumable: [{ filter_work_time: 0 }] } }), [{ ok: true }, [["reset_consumable", ["filter_work_time"]], "get_consumable"]]);
    eq("Befehl: Teil getauscht – neuer Stand gemerkt", s.m.get("wartung").roh, [{ filter_work_time: 0 }]);
    await befehl("wartung", { teil: "filter_work_time" }, ruhe, { antworten: { get_consumable: { fehler: { code: 1 } } } }, { wartung: { t: uhr, roh: [{ filter_work_time: 9 }] } });
    eq("Befehl: Teil getauscht, neuer Stand nicht lesbar → alter verworfen", s.m.has("wartung"), false);
    eq("Befehl: Fehler quittieren", await befehl("quittieren", {}, { ...ruhe, dock_error_status: 39 }), [{ ok: true }, ["get_status", ["resolve_error", { error_code: 39 }]]]);
    eq("Befehl: nichts zu quittieren → 422", (await befehl("quittieren"))[0][0], 422);
    eq("Befehl: beschäftigt, nicht unterstützt, abgelehnt → 422", [(await befehl("start", {}, ruhe, { antworten: { app_start: { fehler: { code: -10003 } } } }))[0], (await befehl("pause", {}, ruhe, { antworten: { app_pause: "unknown_method" } }))[0], (await befehl("pause", {}, ruhe, { antworten: { app_pause: { fehler: { code: -1 } } } }))[0]],
      [[422, "Roboter gerade beschäftigt – gleich noch einmal"], [422, "Vom Roboter nicht unterstützt"], [422, "Der Roboter lehnt den Befehl ab"]]);
    eq("Befehl: abgelehnt zählt nicht als Fehlschlag der Verbindung", s.m.has("fehlschlag"), false);
    eq("Befehl: keine Verbindung → 502, danach wartet der Abruf", [(await befehl("start", {}, ruhe, { keineLeitung: true }))[0], s.m.get("fehlschlag").n, s.m.has("lauf")], [[502, "Saugroboter nicht erreichbar"], 1, false]);
    { // nach einem Befehl ist der Stand sofort neu zu lesen, danach alle 10 s
      r = roboter(); ({ d, s } = neu(r)); await d.status(); await d.befehl("start", {}); r.status = faehrt; leitungen = [];
      eq("nach einem Befehl: gleich neu gelesen", [(await d.status()).zustand.art, leitungen.length], ["aktiv", 1]);
      uhr += 9e3; await d.status(); uhr += 2e3; await d.status();
      eq("nach einem Befehl: danach alle 10 s", leitungen.length, 2);
    }
    { // „Zugang löschen“ während ein Befehl läuft: danach bleibt nichts zurück
      let ab; r = roboter(); ({ d, s } = neu(r)); await d.status();
      r.antworten.app_start = () => { ab = d.abmelden(); return ["ok"]; };
      await d.befehl("start", {}); await ab;
      eq("„Zugang löschen“ wartet auf den laufenden Befehl, danach bleibt nichts", [...s.m.keys()], []);
      await wirft("nach „Zugang löschen“: kein Status", () => d.status(), e => e.code === 409);
    }

    // ---- Automatik
    const fenster = { von: TAG0 - H, bis: TAG0 + 5 * H }, an = { an: true, ab: "09:00", raeume: [], nurNachTag: true };   // beide weg von 9 bis 15 Uhr
    const auto = (st = ruhe, mehr = {}, werte = {}) => { uhr = TAG0; r = roboter(st, mehr); return ({ d, s } = neu(r, { auto: an, plan: { t: TAG0 - H, fenster: [fenster] }, raeume: { t: uhr, karte: 0, map: [[16, "101"], [17, "102"]] }, ...werte })); };
    auto(); await d.takt();
    eq("Automatik: startet die ganze Wohnung", [r.gehoert.at(-1), s.m.get("autoLauf"), s.m.get("lauf").auto], ["app_start", { tag: "2026-12-08", von: fenster.von, bis: fenster.bis, t: TAG0 }, true]);
    uhr += 10 * MIN; r.status = faehrt; r.gehoert.length = 0; await d.takt();
    eq("Automatik: am selben Tag kein zweiter Start, im Fenster keine Rückfahrt", r.gehoert, []);
    eq("Automatik: Status nennt den Lauf", [(a = await d.status()).automatik.laeuft, a.lauf.auto], [true, true]);
    uhr = fenster.bis; r.gehoert.length = 0; r.antworten.get_clean_summary = { records: [] }; await d.takt();
    eq("Automatik: Fenster vorbei → zur Station", r.gehoert, ["get_status", "get_clean_summary", "app_charge"]);
    r.status = { ...faehrt, state: 6 }; uhr += 5 * MIN; r.gehoert.length = 0; await d.takt();
    eq("Automatik: auf dem Rückweg nur nachsehen", [r.gehoert, s.m.get("autoLauf").zurueck], [["get_status"], undefined]);
    r.status = ruhe; uhr += 5 * MIN; await d.takt();
    eq("Automatik: in der Station → fertig", s.m.get("autoLauf").zurueck, uhr);
    auto(ruhe, {}, { auto: { ...an, raeume: [17, 99] } }); await d.takt();
    eq("Automatik: nur die gewählten Räume (gelöschte fallen weg)", [r.gehoert.at(-1), s.m.get("lauf").raeume], [["app_segment_clean", [{ segments: [17], repeat: 1 }]], ["Zimmer B"]]);
    for (const [was, st, mehr, werte, grund] of [
      ["Räume gibt es nicht mehr", ruhe, {}, { auto: { ...an, raeume: [99] } }, "gewählte Räume unbekannt"], ["Akku schwach", { ...ruhe, battery: 20 }, {}, {}, "Akku unter 30 %"],
      ["Fehler an der Station", { ...ruhe, dock_error_status: 39 }, {}, {}, "Fehler an der Station"], ["Roboter lehnt ab", ruhe, { lehnt: { fehler: { code: -1 } } }, {}, "Roboter lehnt ab"],
      ["keine Verbindung", ruhe, { keineLeitung: true }, {}, "nicht erreichbar"], ["in der Wartezeit", ruhe, {}, { fehlschlag: { n: 1, bis: TAG0 + MIN } }, "nicht erreichbar"]]) {
      auto(st, mehr, werte); if (mehr.lehnt) r.antworten.app_start = mehr.lehnt; await d.takt();
      eq(`Automatik: ${was} → kein Lauf, Grund gemerkt`, [s.m.get("versuch")?.grund, s.m.has("autoLauf"), s.m.has("lauf")], [grund, false, false]);
      r.gehoert.length = 0; uhr += 5 * MIN; await d.takt();
      eq(`Automatik: ${was} – nächster Versuch frühestens nach 15 min`, r.gehoert, []);
    }
    auto(); r.antworten.get_clean_record = [[gestern(TAG0 - 11 * H), gestern(TAG0 - 10 * H), 3600, 4e7, 0, 1]]; await d.takt();
    eq("Automatik: gestern Abend schon gereinigt → kein Start, kein Fehlversuch, Start rückt nach hinten", [r.gehoert.includes("app_start"), s.m.has("versuch"), s.m.get("letzte").ende], [false, false, TAG0 - 10 * H]);
    for (const [was, werte] of [["ausgeschaltet", { auto: { ...an, an: false } }], ["Besuch", { besuch: { x: { an: true, t: TAG0 } } }], ["ohne Plan", { plan: null }], ["ausgelassen", { aus: [fenster.von] }]]) {
      auto(ruhe, {}, werte); await d.takt(); eq(`Automatik: ${was} → kein Kontakt zum Roboter`, leitungen.length, 0);
    }
    // Antwort auf den Start geht verloren: Der Roboter reinigt womöglich – Lauf bleibt vorgemerkt und wird später heimgeschickt
    auto(ruhe, { abreissen: ["app_start"] }); await d.takt();
    eq("Automatik: Antwort auf den Start verloren → als eigener Lauf gemerkt", [s.m.get("autoLauf").unsicher, s.m.get("lauf").auto], [true, true]);
    r.abreissen = []; r.status = faehrt; uhr += 5 * MIN; r.gehoert.length = 0;
    eq("„Wir sind da“: schickt ihn trotz Wartezeit zur Station", [await d.planEnde(), r.gehoert.at(-1)], [{ ok: true, station: true }, "app_charge"]);
    eq("„Wir sind da“: Fenster ausgelassen und aus dem Plan", [s.m.get("aus"), s.m.get("plan").fenster], [[fenster.von], []]);
    // „Wir sind da“, aber die laufende Reinigung ist eine andere (per App gestartet): in Ruhe lassen
    auto(faehrt, {}, { autoLauf: { tag: "2026-12-08", von: fenster.von, bis: fenster.bis, t: TAG0 - 3 * H }, lauf: { seit: TAG0 - 3 * H, raeume: [], auto: true } });
    r.antworten.get_clean_record = [[gestern(TAG0 - 3 * H), gestern(TAG0 - 2 * H), 3600, 4e7, 0, 1]];
    eq("„Wir sind da“: fremde Reinigung läuft weiter", [(await d.planEnde()).station, r.gehoert.includes("app_charge"), !!s.m.get("autoLauf").zurueck, s.m.has("lauf")], [false, false, true, false]);
    // nach Fensterende offline: weiter versuchen, nach 3 h aufgeben
    auto({ ...ruhe, state: 101 }, {}, { autoLauf: { tag: "2026-12-08", von: fenster.von, bis: fenster.bis, t: TAG0 } });
    uhr = fenster.bis + 5 * MIN; await d.takt(); const offenNoch = s.m.get("autoLauf").zurueck; uhr = fenster.bis + 3 * H + MIN; leitungen = []; await d.takt();
    eq("Automatik: nach Fensterende offline – weiter versuchen, nach 3 h aufgeben", [offenNoch, s.m.get("autoLauf").zurueck, leitungen.length], [undefined, uhr, 0]);
    // von Hand gestartet, während ein Lauf der Automatik offen ist: nicht mehr ihre Sache; „zur Station“ beendet ihn
    auto(ruhe, {}, { autoLauf: { tag: "2026-12-08", von: fenster.von, bis: fenster.bis, t: TAG0 } });
    await d.befehl("start", {}); eq("von Hand gestartet: Automatik nicht mehr zuständig", s.m.get("autoLauf").fertig, true);
    auto(faehrt, {}, { autoLauf: { tag: "2026-12-08", von: fenster.von, bis: fenster.bis, t: TAG0 } });
    await d.befehl("station", {}); eq("von Hand zur Station: Lauf der Automatik beendet", s.m.get("autoLauf").zurueck, uhr);
    // Fertig, während die Seite abfragt: Lauf der Automatik gilt als erledigt
    auto(ruhe, {}, { autoLauf: { tag: "2026-12-08", von: fenster.von, bis: fenster.bis, t: TAG0 - H }, lauf: { seit: TAG0 - H, raeume: [], auto: true } });
    await d.status(); eq("Lauf der Automatik in der Station beendet", [s.m.has("lauf"), s.m.get("autoLauf").fertig], [false, true]);

    // ---- Wege von außen: Passwort beim Licht-Dienst, Grenzen, Verfahren
    auto();
    let licht = { status: 200, body: { ok: true } }, gefragt = [];
    const env = { LICHT: { idFromName: n => n, get: () => ({ fetch: async (u, o) => { gefragt.push([u, Object.fromEntries(o.headers)]); if (!licht) throw new Error("weg"); return new Response(JSON.stringify(licht.body), { status: licht.status }); } }) }, SAUGER: { idFromName: n => n, get: () => d } };
    const ruf = async (pfad, { m = "GET", pass = "richtig", k, kopf = {} } = {}) => { const x = await dienstNachAussen.fetch(new Request("https://dienst.example" + pfad, { method: m, headers: { ...(pass ? { "X-Castle-Pass": pass } : {}), ...kopf }, ...(k !== undefined ? { body: typeof k === "string" ? k : JSON.stringify(k) } : {}) }), env); return [x.status, x.status === 204 ? null : await x.json(), x.headers]; };
    const GER = "ab".repeat(16);
    licht = { status: 401, body: { error: "Passwort falsch", rest: 4 } };
    eq("Wege: falsches Passwort → 401 mit Restversuchen", (await ruf("/status")).slice(0, 2), [401, { error: "Passwort falsch", rest: 4 }]);
    licht = { status: 429, body: { bis: 5 } }; eq("Wege: gesperrt → 429 mit Ende", (await ruf("/status")).slice(0, 2), [429, { error: "gesperrt", bis: 5 }]);
    licht = { status: 500, body: {} }; eq("Wege: Licht-Dienst gestört → 503", (await ruf("/status"))[0], 503);
    licht = null; eq("Wege: Licht-Dienst nicht erreichbar → 503", (await ruf("/status"))[0], 503);
    gefragt = []; eq("Wege: ohne Passwort → 401, niemand gefragt", [(await ruf("/status", { pass: "" }))[0], gefragt.length, leitungen.length], [401, 0, 0]);
    licht = { status: 200, body: { ok: true } };
    eq("Wege: Prüfweg", (await ruf("/check", { kopf: { "X-Castle-Geraet": GER, "CF-Connecting-IP": "192.0.2.7" } })).slice(0, 2), [200, { ok: true, eingerichtet: true, verloren: false, kontakt: null }]);
    eq("Wege: an den Licht-Dienst gehen nur Passwort, Gerätekennung und Adresse", gefragt, [["https://licht.intern/check", { "cf-connecting-ip": "192.0.2.7", "x-castle-geraet": GER, "x-castle-pass": "richtig" }]]);
    await ruf("/check"); eq("Wege: dasselbe Passwort gilt 5 min ohne Rückfrage", gefragt.length, 1);
    await ruf("/check", { pass: "anderes" }); eq("Wege: ein anderes wird immer geprüft", gefragt.length, 2);
    uhr += 6 * MIN; await ruf("/check"); eq("Wege: nach 5 min neue Rückfrage", gefragt.length, 3);
    licht = { status: 401, body: {} }; uhr += 6 * MIN;
    eq("Wege: nach einem Passwortwechsel gilt das alte nicht weiter", [(await ruf("/check"))[0], (await ruf("/check"))[0]], [401, 401]);
    licht = { status: 200, body: { ok: true } };
    const vor = await ruf("/start", { m: "OPTIONS", pass: "", kopf: { Origin: "https://fremd.example" } });
    eq("Wege: Vorabfrage einer fremden Seite bekommt nur die eigene Adresse", [vor[0], vor[2].get("Access-Control-Allow-Origin")], [204, "https://sisko2891.github.io"]);
    for (const p of ["/start", "/raeume", "/pause", "/weiter", "/station", "/wartung", "/quittieren", "/automatik", "/plan", "/plan/ende", "/besuch", "/login/code", "/login/anmelden", "/abmelden"])
      eq(`Wege: ${p} nur per POST`, (await ruf(p))[0], 405);
    eq("Wege: davon ging nichts an den Roboter und nichts ist gelöscht", [r.gehoert, s.m.has("zugang")], [[], true]);
    eq("Wege: unbekannter Weg → 404", (await ruf("/alles"))[0], 404);
    eq("Wege: zu großer Körper → 413 (mit und ohne Längenangabe)", [(await ruf("/plan", { m: "POST", k: "x".repeat(4097), kopf: { "Content-Length": "4097" } }))[0], (await ruf("/plan", { m: "POST", k: "x".repeat(4097) }))[0]], [413, 413]);
    eq("Wege: unlesbarer Plan → 400, unlesbare Einstellung → 400", [(await ruf("/plan", { m: "POST", k: "{" }))[0], (await ruf("/automatik", { m: "POST", k: "[1]" }))[0]], [400, 400]);
    eq("Wege: Automatik", (await ruf("/automatik", { m: "POST", k: { an: false, ab: "10:15" } })).slice(0, 2), [200, { ok: true, automatik: { an: false, ab: "10:15", raeume: [], nurNachTag: true } }]);
    eq("Wege: Plan", (await ruf("/plan", { m: "POST", k: { v: 1, fenster: [] } })).slice(0, 2), [200, { ok: true, fenster: [] }]);
    eq("Wege: Besuch je Gerät", [(await ruf("/besuch", { m: "POST", k: { an: true }, kopf: { "X-Castle-Geraet": GER } }))[0], s.m.get("besuch")[GER].an], [200, true]);
    eq("Wege: Status meldet und merkt den Besuch", [(await ruf("/status?besuch=0", { kopf: { "X-Castle-Geraet": GER } }))[1].eingerichtet, s.m.get("besuch")[GER].an], [true, false]);
    eq("Wege: alle Befehle kommen an", await (async () => { const g = []; for (const [p, k, st] of [["/start", {}, ruhe], ["/raeume", { ids: [16] }, ruhe], ["/pause", {}, faehrt], ["/weiter", {}, { ...faehrt, state: 10 }], ["/station", {}, faehrt], ["/wartung", { teil: "filter_work_time" }, ruhe], ["/quittieren", {}, { ...ruhe, error_code: 8 }]]) { r.status = st; r.gehoert.length = 0; const x = await ruf(p, { m: "POST", k }); g.push([x[0], [].concat(r.gehoert.filter(y => y !== "get_status")[0])[0]]); } return g; })(),
      [[200, "app_start"], [200, "app_segment_clean"], [200, "app_pause"], [200, "resume_segment_clean"], [200, "app_charge"], [200, "reset_consumable"], [200, "resolve_error"]]);
    eq("Wege: „Wir sind da“, Code und Anmeldung", [(await ruf("/plan/ende", { m: "POST" }))[0], (await ruf("/login/code", { m: "POST", k: { email: "x" } }))[0], (await ruf("/login/anmelden", { m: "POST", k: { email: MAIL, code: "1" } }))[0]], [200, 400, 400]);
    { const alt = s.get; s.get = async () => { throw new Error("Speicher: innere Einzelheit"); };
      eq("Wege: Unerwartetes verrät keine Einzelheiten", (await ruf("/check")).slice(0, 2), [502, { error: "Saugroboter nicht erreichbar" }]); s.get = alt; }
    eq("Wege: „Zugang löschen“", [(await ruf("/abmelden", { m: "POST" }))[0], (await ruf("/status"))[0]], [200, 409]);
    { let wartet = null; auto(); await dienstNachAussen.scheduled({}, env, { waitUntil: p => { wartet = p; } }); await wartet;
      eq("Zeitgeber: startet die Automatik", r.gehoert.at(-1), "app_start"); }
  } finally { Date.now = echtJetzt; globalThis.fetch = echtFetch; globalThis.setTimeout = echtWecker; delete globalThis.__saugerVerbinde; }
}

console.log(`${ok} Prüfungen in Ordnung, ${fehl} fehlgeschlagen`);
process.exit(fehl ? 1 : 0);
