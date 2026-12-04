// Katzingers Castle – Roborock-Cloud-Protokoll (V1, Rahmenversion "1.0") als reine, testbare Bausteine.
// Läuft unverändert in Cloudflare Workers und in Node ≥ 18 (WebCrypto nur für HMAC-SHA256).
// Eigene Umsetzung nach Lektüre von python-roborock (MIT); geprüft mit dessen Testvektoren (pruefen.mjs).
// Nichts hier loggt – Schlüssel, Tokens und Raumnamen bleiben im Speicher des Dienstes.

const te = new TextEncoder();
const td = new TextDecoder();
const bytes = x => (typeof x === "string" ? te.encode(x) : x);
export const hex = b => Array.from(b, v => v.toString(16).padStart(2, "0")).join("");
export const fromHex = h => new Uint8Array((h.match(/../g) || []).map(x => parseInt(x, 16)));
export const b64 = b => { let s = ""; for (const v of b) s += String.fromCharCode(v); return btoa(s); };
export const concat = (...teile) => {
  const o = new Uint8Array(teile.reduce((n, t) => n + t.length, 0));
  let p = 0;
  for (const t of teile) { o.set(t, p); p += t.length; }
  return o;
};

// ---------- MD5 (RFC 1321) – WebCrypto kennt MD5 nicht überall, deshalb in reinem JS
const MD5_K = new Uint32Array(64).map((_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
export function md5(eingabe) {
  const msg = bytes(eingabe), len = msg.length, padLen = ((len + 8) >> 6) * 64 + 64;
  const buf = new Uint8Array(padLen);
  buf.set(msg); buf[len] = 0x80;
  const dv = new DataView(buf.buffer), bits = len * 8;
  dv.setUint32(padLen - 8, bits >>> 0, true);
  dv.setUint32(padLen - 4, Math.floor(bits / 2 ** 32), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < padLen; off += 64) {
    for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      const s = MD5_S[(i >> 4) * 4 + (i & 3)];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16), ov = new DataView(out.buffer);
  ov.setUint32(0, a0, true); ov.setUint32(4, b0, true); ov.setUint32(8, c0, true); ov.setUint32(12, d0, true);
  return out;
}
export const md5hex = s => hex(md5(s));

// ---------- CRC32 (wie zlib)
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// ---------- AES-128-ECB mit PKCS#7 (synchron; WebCrypto bietet kein ECB)
const SBOX = new Uint8Array(256), INV = new Uint8Array(256);
(() => {
  const rotl8 = (x, s) => ((x << s) | (x >> (8 - s))) & 0xff;
  let p = 1, q = 1;
  do {
    p = (p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0)) & 0xff;
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09;
    const x = (q ^ rotl8(q, 1) ^ rotl8(q, 2) ^ rotl8(q, 3) ^ rotl8(q, 4) ^ 0x63) & 0xff;
    SBOX[p] = x; INV[x] = p;
  } while (p !== 1);
  SBOX[0] = 0x63; INV[0x63] = 0;
})();
const xt = a => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
const mul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = xt(a); b >>= 1; } return r; };
function schluesselPlan(key) {
  const w = new Uint8Array(176); w.set(key);
  let rcon = 1;
  for (let i = 16; i < 176; i += 4) {
    let t0 = w[i - 4], t1 = w[i - 3], t2 = w[i - 2], t3 = w[i - 1];
    if (i % 16 === 0) { const t = t0; t0 = SBOX[t1] ^ rcon; t1 = SBOX[t2]; t2 = SBOX[t3]; t3 = SBOX[t]; rcon = xt(rcon); }
    w[i] = w[i - 16] ^ t0; w[i + 1] = w[i - 15] ^ t1; w[i + 2] = w[i - 14] ^ t2; w[i + 3] = w[i - 13] ^ t3;
  }
  return w;
}
function blockVer(w, s) {
  const t = new Uint8Array(16);
  for (let i = 0; i < 16; i++) s[i] ^= w[i];
  for (let r = 1; r <= 10; r++) {
    for (let i = 0; i < 16; i++) t[i] = SBOX[s[i]];
    for (let c = 0; c < 4; c++) for (let z = 0; z < 4; z++) s[z + 4 * c] = t[z + 4 * ((c + z) & 3)];
    if (r < 10) for (let c = 0; c < 4; c++) {
      const a0 = s[4 * c], a1 = s[4 * c + 1], a2 = s[4 * c + 2], a3 = s[4 * c + 3];
      s[4 * c] = xt(a0) ^ xt(a1) ^ a1 ^ a2 ^ a3;
      s[4 * c + 1] = a0 ^ xt(a1) ^ xt(a2) ^ a2 ^ a3;
      s[4 * c + 2] = a0 ^ a1 ^ xt(a2) ^ xt(a3) ^ a3;
      s[4 * c + 3] = xt(a0) ^ a0 ^ a1 ^ a2 ^ xt(a3);
    }
    for (let i = 0; i < 16; i++) s[i] ^= w[16 * r + i];
  }
  return s;
}
function blockEnt(w, s) {
  const t = new Uint8Array(16);
  for (let i = 0; i < 16; i++) s[i] ^= w[160 + i];
  for (let r = 9; r >= 0; r--) {
    for (let c = 0; c < 4; c++) for (let z = 0; z < 4; z++) t[z + 4 * ((c + z) & 3)] = s[z + 4 * c];
    for (let i = 0; i < 16; i++) s[i] = INV[t[i]] ^ w[16 * r + i];
    if (r > 0) for (let c = 0; c < 4; c++) {
      const a0 = s[4 * c], a1 = s[4 * c + 1], a2 = s[4 * c + 2], a3 = s[4 * c + 3];
      s[4 * c] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9);
      s[4 * c + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13);
      s[4 * c + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11);
      s[4 * c + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14);
    }
  }
  return s;
}
export function aesEcbVer(key16, klar) {
  if (!klar.length) return klar;   // wie python-roborock: leere Nutzlast bleibt leer
  const w = schluesselPlan(key16), n = 16 - (klar.length % 16), p = new Uint8Array(klar.length + n);
  p.set(klar); p.fill(n, klar.length);
  for (let o = 0; o < p.length; o += 16) p.set(blockVer(w, p.slice(o, o + 16)), o);
  return p;
}
export function aesEcbEnt(key16, ct) {
  if (!ct.length) return ct;
  if (ct.length % 16) throw new Error("Länge");
  const w = schluesselPlan(key16), p = new Uint8Array(ct.length);
  for (let o = 0; o < ct.length; o += 16) p.set(blockEnt(w, ct.slice(o, o + 16)), o);
  const n = p[p.length - 1];
  if (n < 1 || n > 16) throw new Error("Auffüllung");
  for (let i = p.length - n; i < p.length; i++) if (p[i] !== n) throw new Error("Auffüllung");
  return p.slice(0, p.length - n);
}

// ---------- V1-Rahmen: "1.0" | seq u32 | random u32 | ts u32 | protocol u16 | len u16 | AES-ECB(Nutzlast) | CRC32 (Big-Endian)
export const SALZ = "TXdfu$jyZ#TZHsg4";
export function zeitKodiert(ts) { const h = (ts >>> 0).toString(16).padStart(8, "0"); return [5, 6, 3, 7, 1, 2, 0, 4].map(i => h[i]).join(""); }
export function rahmenSchluessel(ts, localKey) { return md5(zeitKodiert(ts) + localKey + SALZ); }
export function rahmenBauen({ seq, random, ts, protokoll, nutzlast }, localKey) {
  const ct = aesEcbVer(rahmenSchluessel(ts, localKey), bytes(nutzlast));
  const kopf = new Uint8Array(19), dv = new DataView(kopf.buffer);
  kopf.set(te.encode("1.0"), 0);
  dv.setUint32(3, seq >>> 0); dv.setUint32(7, random >>> 0); dv.setUint32(11, ts >>> 0);
  dv.setUint16(15, protokoll); dv.setUint16(17, ct.length);
  const rumpf = concat(kopf, ct), crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(rumpf));
  return concat(rumpf, crc);
}
export function rahmenLesen(buf, localKey) {
  if (buf.length < 23) throw new Error("Rahmen zu kurz");
  const version = td.decode(buf.slice(0, 3));
  if (version !== "1.0") throw new Error("Rahmenversion nicht unterstützt");
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const seq = dv.getUint32(3), random = dv.getUint32(7), ts = dv.getUint32(11), protokoll = dv.getUint16(15), len = dv.getUint16(17);
  if (buf.length < 19 + len + 4) throw new Error("Rahmenlänge");
  if (crc32(buf.slice(0, 19 + len)) !== dv.getUint32(19 + len)) throw new Error("Prüfsumme");
  const nutzlast = aesEcbEnt(rahmenSchluessel(ts, localKey), buf.slice(19, 19 + len));
  return { seq, random, ts, protokoll, nutzlast };
}

// ---------- RPC (Protokoll 101 hin, 102 zurück)
export function rpcNutzlast({ id, method, params, t, security }) {
  const innen = { id, method, params: params ?? [] };
  if (security) innen.security = security;
  return JSON.stringify({ dps: { "101": JSON.stringify(innen) }, t });
}
export function endpunkt(k) { return b64(md5(k).slice(8, 14)); }
export function rpcAntwort(nutzlast) {
  const o = JSON.parse(td.decode(nutzlast)), dps = (o && o.dps) || {};
  if (typeof dps["102"] === "string") { const r = JSON.parse(dps["102"]); return { art: "rpc", id: r.id, result: r.result, error: r.error }; }
  return { art: "push", dps };
}

// ---------- Zugang zum Broker aus rriot
export function mqttZugang(rriot, { klartextErlaubt = false } = {}) {
  const m = /^(ssl|tcp):\/\/([^:/]+):(\d+)$/.exec(String(rriot?.r?.m || ""));
  if (!m) throw new Error("Broker-Adresse unlesbar");
  if (m[1] !== "ssl" && !klartextErlaubt) throw new Error("Broker ohne TLS abgelehnt");
  return {
    host: m[2], port: +m[3], tls: m[1] === "ssl",
    benutzer: md5hex(rriot.u + ":" + rriot.k).slice(2, 10),
    passwort: md5hex(rriot.s + ":" + rriot.k).slice(16),
  };
}
export const themaHin = (rriot, benutzer, duid) => `rr/m/i/${rriot.u}/${benutzer}/${duid}`;    // wir → Gerät
export const themaZurueck = (rriot, benutzer, duid) => `rr/m/o/${rriot.u}/${benutzer}/${duid}`; // Gerät → wir

// ---------- Web-API: Kennung und Hawk-Signatur
export function clientKennung(email, geraeteKennung) { return b64(md5(concat(te.encode(email), te.encode(geraeteKennung)))); }
export function hawkExtra(o) { if (!o) return ""; return md5hex(Object.keys(o).sort().map(k => `${k}=${o[k]}`).join("&")); }
export async function hawk(rriot, pfad, { params, form, body, ts, nonce } = {}) {
  const zeit = ts ?? Math.floor(Date.now() / 1000);
  const nutz = body !== undefined ? md5hex(JSON.stringify(body)) : hawkExtra(form);
  const pre = [rriot.u, rriot.s, nonce, String(zeit), md5hex(pfad), hawkExtra(params), nutz].join(":");
  const key = await crypto.subtle.importKey("raw", te.encode(rriot.h), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = b64(new Uint8Array(await crypto.subtle.sign("HMAC", key, te.encode(pre))));
  return { pre, kopf: `Hawk id="${rriot.u}",s="${rriot.s}",ts="${zeit}",nonce="${nonce}",mac="${mac}"` };
}
const ZEICHEN = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export function zufallsText(n, zeichen = ZEICHEN) {
  const z = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(z, v => zeichen[v % zeichen.length]).join("");
}

// ---------- minimale MQTT-5-Pakete (QoS 0, ohne Eigenschaften)
function varint(n) { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 0x80; o.push(b); } while (n > 0); return new Uint8Array(o); }
function mstr(s) { const b = bytes(s), o = new Uint8Array(2 + b.length); o[0] = b.length >> 8; o[1] = b.length & 255; o.set(b, 2); return o; }
export function mqttConnect({ benutzer, passwort, clientId = "", keepalive = 45 }) {
  const rest = concat(mstr("MQTT"), new Uint8Array([5, 0xc2, keepalive >> 8, keepalive & 255, 0]), mstr(clientId), mstr(benutzer), mstr(passwort));
  return concat(new Uint8Array([0x10]), varint(rest.length), rest);
}
export function mqttSubscribe(paketId, thema) {
  const rest = concat(new Uint8Array([paketId >> 8, paketId & 255, 0]), mstr(thema), new Uint8Array([0]));
  return concat(new Uint8Array([0x82]), varint(rest.length), rest);
}
export function mqttPublish(thema, nutzlast) {
  const rest = concat(mstr(thema), new Uint8Array([0]), nutzlast);
  return concat(new Uint8Array([0x30]), varint(rest.length), rest);
}
export const mqttDisconnect = () => new Uint8Array([0xe0, 0x01, 0x00]);

// Pakete aus einer Byte-Leitung {write(u8), read(): Promise<u8|null>, close()} lesen
export class PaketLeser {
  constructor(leitung) { this.l = leitung; this.buf = new Uint8Array(0); }
  async paket() {
    for (;;) {
      if (this.buf.length >= 2) {
        let mult = 1, len = 0, i = 1, fertig = false;
        while (i < this.buf.length && i <= 4) { const d = this.buf[i]; len += (d & 127) * mult; mult *= 128; i++; if (!(d & 128)) { fertig = true; break; } }
        if (!fertig && i > 4) throw new Error("MQTT-Länge ungültig");
        if (fertig && this.buf.length >= i + len) {
          const p = { typ: this.buf[0] >> 4, flags: this.buf[0] & 15, body: this.buf.slice(i, i + len) };
          this.buf = this.buf.slice(i + len);
          return p;
        }
      }
      const b = await this.l.read();
      if (!b) throw new Error("Verbindung beendet");
      if (this.buf.length + b.length > 1 << 20) throw new Error("Paket zu groß");
      this.buf = concat(this.buf, b);
    }
  }
}
function varintLesen(b, o) { let mult = 1, v = 0, i = o; for (;;) { const d = b[i++]; v += (d & 127) * mult; mult *= 128; if (!(d & 128) || i - o >= 4) break; } return [v, i]; }
export function publishLesen(p) {
  const tl = (p.body[0] << 8) | p.body[1], thema = td.decode(p.body.slice(2, 2 + tl));
  let o = 2 + tl;
  if ((p.flags >> 1) & 3) o += 2;   // Paket-ID bei QoS > 0
  const [plen, n] = varintLesen(p.body, o);
  return { thema, nutzlast: p.body.slice(n + plen) };
}

// Fehler mit Code (CONNACK 135 = nicht angemeldet bzw. vom Broker gebremst; "zeit" = keine Antwort)
const fehler = (text, code) => Object.assign(new Error(text), { code });

// Eine kurze MQTT-Sitzung: verbinden → abonnieren → Befehle nacheinander → trennen.
// rpc() wartet auf die Antwort mit derselben id; Pushes (ohne 102) und Karten-/Blob-Rahmen (300/301) werden übergangen.
// Es ist immer höchstens EIN Lesevorgang offen: Läuft eine Frist ab, wartet derselbe Lesevorgang weiter und gibt das nächste
// Paket an den nächsten rpc() – eine verspätete Antwort wird dort an ihrer id erkannt und übergangen, die eigene geht nicht verloren.
export class Sitzung {
  constructor(leitung, { benutzer, passwort, themaAbo, themaPub, localKey, endpunkt: ep, fristMs = 10000, jetzt = () => Math.floor(Date.now() / 1000) }) {
    Object.assign(this, { leitung, benutzer, passwort, themaAbo, themaPub, localKey, ep, fristMs, jetzt });
    this.leser = new PaketLeser(leitung);
    this.pushes = [];
    this.offen = null;
  }
  naechstes() {
    if (!this.offen) {
      const p = this.leser.paket(), weg = () => { if (this.offen === p) this.offen = null; };
      p.then(weg, weg);   // zuerst angemeldet: ist das Paket da, ist der Platz frei, bevor der Wartende weitermacht
      this.offen = p;
    }
    return this.offen;
  }
  mitFrist(pr, ms = this.fristMs) {
    let t;
    const frist = new Promise((_, nein) => { t = setTimeout(() => nein(fehler("keine Antwort", "zeit")), ms); });
    return Promise.race([pr, frist]).finally(() => clearTimeout(t));
  }
  async start() {
    await this.leitung.write(mqttConnect({ benutzer: this.benutzer, passwort: this.passwort }));
    const ack = await this.mitFrist(this.naechstes());
    if (ack.typ !== 2) throw fehler("kein CONNACK", "mqtt");
    if (ack.body[1] !== 0) throw fehler("Broker lehnt ab (" + ack.body[1] + ")", ack.body[1]);
    await this.leitung.write(mqttSubscribe(1, this.themaAbo));
    for (;;) {
      const p = await this.mitFrist(this.naechstes());
      if (p.typ === 9) { if (p.body[p.body.length - 1] >= 0x80) throw fehler("Abo abgelehnt", "mqtt"); break; }
    }
  }
  async rpc(method, params = [], ms = this.fristMs) {
    const id = 10000 + Math.floor(Math.random() * 22767), t = this.jetzt();
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
    const nutzlast = rpcNutzlast({ id, method, params, t, security: { endpoint: this.ep, nonce } });
    const rahmen = rahmenBauen({ seq: 100000 + Math.floor(Math.random() * 900000), random: 10000 + Math.floor(Math.random() * 90000), ts: t, protokoll: 101, nutzlast }, this.localKey);
    await this.leitung.write(mqttPublish(this.themaPub, rahmen));
    const ende = Date.now() + ms;
    for (;;) {
      const rest = ende - Date.now();
      if (rest <= 0) throw fehler("keine Antwort", "zeit");
      const p = await this.mitFrist(this.naechstes(), rest);
      if (p.typ !== 3) continue;
      let fr;
      try { fr = rahmenLesen(publishLesen(p).nutzlast, this.localKey); } catch { continue; }
      if (fr.protokoll !== 102) continue;
      let a;
      try { a = rpcAntwort(fr.nutzlast); } catch { continue; }
      if (a.art === "push") { if (this.pushes.length < 20) this.pushes.push(a.dps); continue; }
      if (a.id !== id) continue;
      if (a.error) throw Object.assign(fehler("Gerät meldet Fehler", "geraet"), { geraet: a.error });
      // wie python-roborock: ein Text außer "ok" ("unknown_method" = nicht unterstützt) und eine Antwort ohne Ergebnis sind Fehler
      if (a.result === undefined || a.result === null) throw Object.assign(fehler("Antwort ohne Ergebnis", "geraet"), { geraet: { code: "leer" } });
      if (typeof a.result === "string" && a.result !== "ok") throw Object.assign(fehler("Gerät meldet Fehler", "geraet"), { geraet: { code: a.result.slice(0, 40) } });
      return a.result;
    }
  }
  async ende() {
    try { await this.leitung.write(mqttDisconnect()); } catch {}
    try { await this.leitung.close(); } catch {}
  }
}
