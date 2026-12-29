// Start ohne Netz: legt die eigenen, öffentlichen Dateien der Seite auf dem Gerät ab (index.html, Skripte, Schriften, Bilder, data/*.json)
// und liefert sie, wenn das Netz fehlt oder länger als 5 s braucht. Mit Netz gilt immer das Netz – eine neue Fassung kommt an wie bisher.
// Nie abgelegt und gar nicht erst angefasst werden: andere Herkunft (Heizung, Licht, Speicher, Wetter, MVG …), alles außer GET und
// der Abruf der Versionsprüfung (js/app/wand.js pageText, js/skin.js) – der muss das Netz sehen, nicht die Ablage.
// Notausschalter: AUS auf true setzen und veröffentlichen – beim nächsten Öffnen löscht sich die Ablage und meldet sich ab.
(() => {
  "use strict";
  const AUS = false;
  const ABLAGE = "castle-1", FRIST = 5000, SCHWACH = 30000;
  const wurzel = new URL("./", self.location.href), START = wurzel.href;
  const DAZU = ["lib/qrcode.js"], TAEGLICH = "data/s4-soll.json";   // erst bei Bedarf geladen, soll aber auch ohne Netz da sein
  let schwachBis = 0;   // Netz fehlte gerade: Skripte und Bilder die nächsten 30 s gleich aus der Ablage (sonst wartete jedes einzelne 5 s)

  // Was zeigt die Seite selbst an: Skripte (mit Prüfsumme ?v=), Bilder, Schriften
  const verweise = html => [...new Set([...html.matchAll(/(?:src|href)="((?:js|img|lib)\/[\w.-]+(?:\?v=[0-9a-f]+)?)"|url\(((?:fonts|img)\/[\w.-]+)\)/g)].map(m => m[1] || m[2]))];
  const ZIERDE = /^img\/pano-/;   // Panorama: Fehlt davon etwas, wird die Fassung trotzdem abgelegt – beim nächsten Mal kommt es dazu
  const gut = r => !!r && r.ok && r.type === "basic" && !r.redirected;
  // Anmeldeseiten fremder WLANs antworten auf alles mit einer HTML-Seite – so etwas nicht als Skript oder Daten ablegen
  const passt = (r, art) => { const t = r.headers.get("content-type") || ""; return art === "seite" ? /html/.test(t) : art === "daten" ? /json/.test(t) : !/html/.test(t); };

  // Neue Fassung ablegen: erst alles, worauf sie verweist, dann sie selbst – so passen Seite und Skripte in der Ablage immer zusammen.
  // Danach fallen Skripte, Schriften und Bilder früherer Fassungen heraus.
  async function ablegen(antwort) {
    const html = await antwort.clone().text(), c = await caches.open(ABLAGE), teile = verweise(html);
    if (!teile.some(t => t.startsWith("js/"))) return;   // keine Seite von uns (Anmeldeseite eines WLANs, Fehlerseite)
    await Promise.all([...teile, ...DAZU].map(async t => {
      const u = new URL(t, wurzel).href;
      if (await c.match(u)) return;
      const r = await fetch(u).catch(() => null);
      if (gut(r) && passt(r, "datei")) await c.put(u, r); else if (!ZIERDE.test(t)) throw new Error(t + " fehlt");
    }));
    await c.put(START, antwort);
    const neu = new Set(teile.map(t => new URL(t, wurzel).href));
    for (const k of await c.keys()) if (/\/(js|fonts|img)\/[^/]+$/.test(k.url) && !neu.has(k.url)) await c.delete(k);
    const s = new URL(TAEGLICH, wurzel).href, alt = await c.match(s), t = Date.parse(alt?.headers.get("date") || "");
    if (!(Date.now() - t < 864e5)) { const r = await fetch(s).catch(() => null); if (gut(r) && passt(r, "daten")) await c.put(s, r); }
  }

  // aus der Ablage; Daten tragen eine Kopfzeile – die Seite holt sie dann nach, sobald es geht (js/app/grund.js getJSON)
  async function ausAblage(schluessel, daten) {
    const r = await (await caches.open(ABLAGE)).match(schluessel);
    if (!r || !daten) return r;
    const kopf = new Headers(r.headers); kopf.set("x-aus-ablage", "1");
    return new Response(r.body, { status: 200, headers: kopf });
  }

  async function antworten(e, schluessel, art) {
    if (art === "datei" && Date.now() < schwachBis) { const a = await ausAblage(schluessel); if (a) return a; }
    const netz = fetch(e.request).then(r => {
      if (gut(r) && passt(r, art)) {
        const k = r.clone();
        e.waitUntil((art === "seite" ? ablegen(k) : caches.open(ABLAGE).then(c => c.put(schluessel, k))).catch(() => {}));
      }
      return r;
    });
    let uhr;
    const frist = new Promise(r => { uhr = setTimeout(() => r(null), FRIST); });
    const r = await Promise.race([netz.catch(() => null), frist]);
    clearTimeout(uhr);
    if (r && (r.ok || r.status < 500)) return r;         // auch „nicht gefunden“ ist eine Antwort; Störung (5xx) nicht
    const a = await ausAblage(schluessel, art === "daten");
    if (!a) return r || netz;                            // nichts abgelegt: weiter auf das Netz warten
    if (art !== "daten") schwachBis = Date.now() + SCHWACH;
    netz.catch(() => {});
    return a;
  }

  self.addEventListener("install", e => {
    self.skipWaiting();
    if (!AUS) e.waitUntil(fetch(START, { cache: "no-cache" }).then(r => gut(r) ? ablegen(r) : null).catch(() => {}));   // schon beim ersten Besuch
  });
  self.addEventListener("activate", e => e.waitUntil((async () => {
    for (const n of await caches.keys()) if (n.startsWith("castle-") && (AUS || n !== ABLAGE)) await caches.delete(n);
    if (AUS) await self.registration.unregister(); else await self.clients.claim();
  })()));
  self.addEventListener("fetch", e => {
    const q = e.request, u = new URL(q.url);
    if (AUS || q.method !== "GET" || u.origin !== wurzel.origin || !u.pathname.startsWith(wurzel.pathname)) return;
    const pfad = u.pathname.slice(wurzel.pathname.length);
    if (q.mode === "navigate") { if (pfad === "" || pfad === "index.html") e.respondWith(antworten(e, START, "seite")); return; }
    if (/^data\/[\w.-]+\.json$/.test(pfad) && !u.search) return e.respondWith(antworten(e, u.href, "daten"));
    if (/^(js|img|lib|fonts)\/[\w.-]+$/.test(pfad)) return e.respondWith(antworten(e, u.href, "datei"));
  });
})();
