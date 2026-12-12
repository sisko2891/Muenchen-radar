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
eq("MQTT-Benutzer/Passwort", [mz.benutzer, mz.passwort, mz.host, mz.port, mz.tls], ["19648f94", "234678ea854f199e", "mqtt-us.roborock.com", 8883, true]);
await wirft("Broker ohne TLS abgelehnt", () => R.mqttZugang({ ...rriot, r: { m: "tcp://127.0.0.1:1883" } }));
eq("Broker ohne TLS nur im Test", R.mqttZugang({ ...rriot, r: { m: "tcp://127.0.0.1:1883" } }, { klartextErlaubt: true }).tls, false);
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
function geraet(leitung, { rc = 0, antworten = {}, stumm = false, verzoegert = {}, roh = {}, ohneFremd = false, still = [] }) {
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
        if (still.includes(innen.method)) continue;   // Antwort geht verloren (QoS 0)
        const a = antworten[innen.method] ?? ["ok"], t = 1700000001;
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
const { SaugerState } = await import("./index.js");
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

console.log(`${ok} Prüfungen in Ordnung, ${fehl} fehlgeschlagen`);
process.exit(fehl ? 1 : 0);
