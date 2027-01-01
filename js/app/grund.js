// ---------- js/app.js, Teil „grund“: Grundlagen – Adressen, kleine Hilfen ($, esc, Zeitformate), Speicher auf dem Gerät, Regeln (Zeiten), Uhr und der gemeinsame 10-s-Takt (Anzeige-Takt) ----------
// Die Seite läuft nie eingebettet in einer fremden Seite (dort könnten untergeschobene Tipper Licht oder Heizung schalten)
if(window.top!==window.self){document.documentElement.hidden=true;throw new Error("Einbetten ist nicht erlaubt");}
const MVG = "https://www.mvg.de/api/bgw-pt/v3";
const AUBING = "de:09162:1710";
const KINO = "https://kntkapi.apps.stroeermb.de/api/cinema/";
const WEST = /Buchenau|Geltendorf|F[üu]rstenfeldbruck|Puchheim|Eichenau|Grafrath|T[üu]rkenfeld|Sch[öo]ngeising|Freiham|Neuaubing|Gilching|Germering/i;
const STAMM = /Stammstrecke|Pasing und Ostbahnhof|Ostbahnhof und Pasing|Hauptbahnhof|Karlsplatz|Marienplatz|Isartor|Rosenheimer Platz|Hackerbr[üu]cke|Donnersbergerbr[üu]cke|Hirschgarten|Laim/i;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Adressen aus fremden Quellen: nur http(s) wird zum Link, alles andere (z. B. javascript:) nicht
const safeUrl = u => /^https?:\/\//i.test(String(u ?? "")) ? String(u) : "#";
// Link mit unsicherer oder fehlender Adresse (safeUrl ergab „#“): Antippen tut nichts – sonst öffnete sich die Seite selbst in einem neuen Tab
document.addEventListener("click", e => { if (e.target.closest?.('a[href="#"][target="_blank"]')) e.preventDefault(); }, true);
// Uhrzeit und Tag in München: einmal angelegte Formatierer (toLocale…String legt bei jedem Aufruf einen neuen an – teuer bei
// hunderten Terminen und Vorstellungen); ungültige Zeitpunkte ergeben wie dort „Invalid Date“ statt eines Fehlers
const F_HM=new Intl.DateTimeFormat("de-DE",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"}),
  F_DATUM=new Intl.DateTimeFormat("de-DE",{weekday:"short",day:"2-digit",month:"2-digit",timeZone:"Europe/Berlin"}),
  F_TAG=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin"}),   // "2026-12-12"
  F_SV=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin",year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"numeric",second:"numeric"});   // wie toLocaleString("sv-SE")
const fmtMit=(F,x)=>{const d=new Date(x);return isNaN(d)?"Invalid Date":F.format(d);};
const fmtT = ms => fmtMit(F_HM,ms);
const fmtD = ms => fmtMit(F_DATUM,ms);
let abgemeldet=false;   // nach „Dieses Gerät abmelden“ schreibt bis zum Neuladen nichts mehr auf das Gerät (auch kein noch laufender Abruf)
// Besuchsmodus (Seite „Haushalt“, Übersicht oben rechts): blendet alles zur Arbeit aus – deine Dienste, ihr Arbeitsstatus, Urlaub. Beim
// Einschalten verschwinden Dienst-PIN und alles, was nur mit ihr zu lesen ist, vom Gerät (BESUCH_PRIV, BESUCH_ZUGANG); beendet wird
// er nur mit der Dienst-PIN. Solange er an ist, schreibt nichts davon wieder auf das Gerät (auch kein noch laufender Abruf).
let besuch=false;
// dazu, was aus den Diensten abgeleitet ist: zuletzt gesendete Absenk- und Saugroboter-Fenster (wann beide außer Haus sind),
// zuletzt gemessene Fahrzeit
const BESUCH_PRIV=["privatPin","ablage:privat","ablage:eigen","falsch:privat","abPlan","saPlan","wegMin"], BESUCH_ZUGANG=["privat","kater:p"];   // Zugangsschlüssel aus der PIN
const store = {
  get(k,d){try{const v=localStorage.getItem(k);if(!v)return d;const w=JSON.parse(v);return w==null?d:w}catch{return d}},   // gespeichertes „null“ zählt wie „nichts gespeichert“
  set(k,v){if(abgemeldet||(besuch&&BESUCH_PRIV.includes(k)))return;
    if(besuch&&k==="zugang"&&v&&typeof v==="object"){v={...v};for(const i of BESUCH_ZUGANG)delete v[i];}
    try{localStorage.setItem(k,JSON.stringify(v))}catch{}}
};
besuch=store.get("besuch",false)===true;
/* ---------- Regeln: Zeiten rund um Arbeitsweg, Heizungs-Absenkung und Nachtanzeige ----------
   Sie stehen nicht im öffentlichen Code: Sie kommen verschlüsselt mit den Diensten (privData.regeln, eingetragen über das
   Secret REGELN, siehe scripts/fetch_privat.py) und werden auf dem Gerät gemerkt (Schlüssel „regeln“) – so gelten sie auch im
   Besuchsmodus und beim Start sofort. Ohne Regeln gelten die Vorgaben; was eine Uhrzeit braucht und keine hat (null), ruht.
   Die Prüfung entspricht fetch_privat._regeln_pruefen(): nur bekannte Schlüssel mit gültigen Werten. */
const REGELN_ZEIT=["nachtAb","nachtBis","sieAb","sieBis","sieZurueck","abBeginn","abEnde"],
  REGELN_ZAHL={wegVorlauf:[0,180],wegSchaetz:[5,240],nachtVorLos:[0,240],abVorheiz:[0,180],abDauer:[15,720]},
  REGELN_VORGABE={"wegVorlauf":30,"wegSchaetz":40,"nachtAb":null,"nachtBis":null,"nachtVorLos":45,"sieAb":null,"sieBis":null,"sieZurueck":null,"abBeginn":null,"abEnde":null,"abVorheiz":20,"abDauer":120};
function regelnPruefen(x){
  if(!x||typeof x!=="object"||Array.isArray(x))return null;
  const o={};
  for(const k of REGELN_ZEIT)if(typeof x[k]==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x[k]))o[k]=x[k];
  for(const k of Object.keys(REGELN_ZAHL)){const v=x[k],[lo,hi]=REGELN_ZAHL[k];if(Number.isInteger(v)&&v>=lo&&v<=hi)o[k]=v;}
  return o;
}
const RG={...REGELN_VORGABE,...(regelnPruefen(store.get("regeln",null))||{})};
const rgMin=s=>+s.slice(0,2)*60+ +s.slice(3,5);   // "HH:MM" → Minuten seit Mitternacht
// Uhrzeit für einen Satz: "15:00" → „15 Uhr“, "15:05" → „15:05 Uhr“
const rgUhr=s=>(+s.slice(0,2))+(s.slice(3,5)==="00"?"":":"+s.slice(3,5))+" Uhr";
// Regeln aus den frisch entschlüsselten Diensten übernehmen (fehlen sie dort, gelten wieder die Vorgaben)
function regelnSetzen(x){
  const neu=regelnPruefen(x)||{}, alt=regelnPruefen(store.get("regeln",null))||{};
  for(const k of Object.keys(RG))delete RG[k];
  Object.assign(RG,REGELN_VORGABE,neu);
  if(JSON.stringify(neu)!==JSON.stringify(alt))store.set("regeln",Object.keys(neu).length?neu:null);
}
// Gerätekennung (128 Bit Zufall, nichts über die Person): Die eigenen Dienste erkennen damit ein Gerät wieder, das sich
// schon angemeldet hat – auch nach einem Adresswechsel. Sperren nach fremden Fehlversuchen treffen es dann nicht mit.
const GERAET=(()=>{let g=store.get("geraet","");if(!/^[0-9a-f]{32}$/.test(g)){g=[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,"0")).join("");store.set("geraet",g);}return g;})();
// Abruf mit Zeitlimit, damit hängende Verbindungen (WLAN-Aussetzer) nicht ewig offen bleiben
const fetchT=(url,opt={},ms=20000)=>{
  if(typeof AbortSignal!=="undefined"&&AbortSignal.timeout)return fetch(url,{...opt,signal:AbortSignal.timeout(ms)});
  if(typeof AbortController==="undefined")return fetch(url,opt);
  const c=new AbortController(), t=setTimeout(()=>c.abort(),ms);   // ältere Browser (Safari vor 16): Limit bis zur Antwort
  return fetch(url,{...opt,signal:c.signal}).finally(()=>clearTimeout(t));
};
async function getJSON(url){const r=await fetchT(url,{cache:/^https?:/i.test(url)?"no-store":"no-cache"});if(!r.ok)throw new Error(r.status);
  const d=await r.json();if(d&&typeof d==="object"&&r.headers.get("x-aus-ablage"))ausAblage.add(d);return d;}
// Daten, die ohne Netz aus der Ablage des Geräts kamen (sw.js): zeigen ja, aber weiter nachholen
const ausAblage=new WeakSet();
// Gescheiterte Abrufe mit langem Takt (Warnungen, Luft, Pollen, Ferien, Programm, Kino …) nachholen: nach 1, 2, 3 … höchstens
// 10 min, sofort, wenn das Gerät wieder Netz meldet – sonst fehlten sie nach einem Aussetzer bis zu einer Stunde. Meldet eine
// Quelle „zu viele Abfragen“ (429), wird sie frühestens nach 10 min wieder gefragt. nachholen(name,fn,ok,fehler) nach jedem Versuch.
const nachholen=(()=>{
  const z={}, MIN=60000;
  const lauf=netz=>{const t=Date.now();
    for(const n of Object.keys(z)){const x=z[n];if(t<(netz&&!x.voll?0:x.ab))continue;
      x.ab=t+15*MIN;try{Promise.resolve(x.fn()).catch(()=>{});}catch{}}};   // 15 min: falls ein Versuch gar nicht endet
  setInterval(()=>{if(!document.hidden)lauf();},MIN);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)lauf();});
  addEventListener("online",()=>setTimeout(()=>lauf(true),3000));   // kurz warten: Das WLAN steht oft vor dem Internet
  // ok: Ergebnis des Abrufs (oder true) – ein Stand aus der Ablage des Geräts zählt nicht als geglückt
  return (name,fn,ok,fehler)=>{
    if(ok&&!(typeof ok==="object"&&ausAblage.has(ok))){delete z[name];return;}
    const x=z[name]||(z[name]={n:0});x.n++;x.fn=fn;x.voll=fehler?.message==="429";
    x.ab=Date.now()+(x.voll?10:Math.min(x.n,10))*MIN-10000;
  };
})();
// verständlicher Fehlertext statt Browser-Meldungen wie „Failed to fetch“
const errTxt=e=>e?.name==="TimeoutError"?"Zeitüberschreitung":/^(Failed to fetch|Load failed|NetworkError)/.test(e?.message||"")?"keine Verbindung":(e?.message||"Fehler");
function setPill(el,state,text){if(!el)return;el.className="pill "+state;el.innerHTML='<i></i><span class="pt">'+esc(text)+"</span>";}
// Bindung nur, wenn es das Element gibt: Fehlt eine ID (Umbau), läuft der Rest der Seite trotzdem weiter
function binde(sel,ev,fn,opt){const el=typeof sel==="string"?$(sel):sel;if(el)el.addEventListener(ev,fn,opt);return el;}
const offen=id=>{const e=document.getElementById(id);return !!e&&!e.hidden;};   // Fenster/Overlay gerade sichtbar?
const setzT=(sel,v)=>{const e=$(sel);if(e&&e.textContent!==v)e.textContent=v;};
var seite="start", uebBereit=false;   // gezeigte Seite (Router: Teil „seiten“) · Übersicht erst zeichnen, wenn das Skript ganz geladen ist
// Katzinger, der Hausgeist (js/katzinger.js): nach jedem Zeichnen neu setzen – er sucht sich selbst eine freie Stelle
const katzinger=L=>{try{if(typeof kzBald==="function")kzBald(L);}catch{}};
// … und seine kurze Reaktion auf einen Tipp hier: „aufgabe“ erledigt (hebt die Pfote) bzw. „futter“ eingetragen (frisst)
const katzingerTat=art=>{try{if(typeof kzTat==="function")kzTat(art);}catch{}};

/* ---------- Uhr (rechte Spalte der Übersicht), Datum im Kopf von „Heute“, Turmuhren im Panorama ---------- */
const F_LANG=new Intl.DateTimeFormat("de-DE",{weekday:"long",day:"numeric",month:"long",timeZone:"Europe/Berlin"});
// Zeiger der Turmuhren (#pano, index.html; in der großen Musik-Ansicht #mu-hi): Stunden .zs, Minuten .zm; gestellt nur, wenn die Minute wechselt
// (turmUhren.vor: Zeit der Silvester-Vorschau)
function turmUhren(zeit){
  zeit=turmUhren.vor||zeit;if(turmUhren.z===zeit)return;turmUhren.z=zeit;
  const [h,m]=zeit.split(":").map(Number);
  for(const [q,w] of [[".zs",h%12*30+m/2],[".zm",m*6]])for(const e of document.querySelectorAll(":is(#pano,#mu-hi) "+q))e.setAttribute("transform",`rotate(${w})`);
}
function tick(){
  const zeit=fmtT(Date.now());
  setzT("#clock",zeit);turmUhren(zeit);
  setzT("#heute-dat",F_LANG.format(new Date()));
}
// Takt alle 10 s, an der vollen Minute ausgerichtet (sonst zeigt die Uhr bis zu 10 s lang die alte Minute). Die Übersicht wird
// nur gezeichnet und vermessen, wenn sie zu sehen ist (nicht auf anderen Seiten, nicht unter der Nachtanzeige, nicht bei
// verborgener Seite) – beim Wechsel auf die Übersicht und beim Ende der Nachtanzeige zeichnet sie sich selbst neu.
const uebSichtbar=()=>seite==="start"&&!document.hidden&&document.getElementById("night")?.hidden!==false;
// Anzeige-Takt: Aufgaben, die nur Angezeigtes auffrischen (keine Abrufe – Kalender, Dienste, Arbeitsweg, Fenster-Hinweis,
// Tageswechsel im Kino), laufen gebündelt in diesem Takt statt mit eigenen Zeitgebern – und nur, wenn man etwas sehen kann:
// nicht bei verborgener Seite (anderer Tab, Bildschirm aus) und nicht unter der Nachtanzeige (sie zeigt eigene Werte, renderNight).
// Endet das, holen alle einmal sofort nach (anzeigeNachholen). n zählt die Läufe (zum Prüfen); ein Fehler bricht nur die eine
// Aufgabe ab und erscheint wie zuvor als Fehler der Seite.
const anzeigeAufgaben=[];
const anzeigeVerdeckt=()=>document.hidden||document.getElementById("night")?.hidden===false;
function anzeigeTakt(name,ms,fn){anzeigeAufgaben.push({name,ms,fn,t:Date.now(),n:0});}
function anzeigeLauf(a){a.t=Date.now();a.n++;try{a.fn();}catch(e){setTimeout(()=>{throw e;},0);}}
function anzeigeNachholen(){if(!anzeigeVerdeckt())for(const a of anzeigeAufgaben)anzeigeLauf(a);}
document.addEventListener("visibilitychange",()=>{if(!document.hidden)anzeigeNachholen();});
(function takt(){tick();if(uebBereit&&uebSichtbar())uebersichtZeigen();
  // fällig nach ms (1 s Spielraum für den Takt); Uhr des Geräts zurückgestellt (d<0): gleich, nicht erst bei der alten Zeit
  if(!anzeigeVerdeckt()){const j=Date.now();for(const a of anzeigeAufgaben){const d=j-a.t;if(d<0||d>=a.ms-1000)anzeigeLauf(a);}}
  setTimeout(takt,10000-Date.now()%10000+20);})();
// Kalendertag in München, um off Tage verschoben. Gerechnet wird mit Kalendertagen (nicht mit 24-Stunden-Blöcken),
// damit rund um die Zeitumstellung kein Tag übersprungen oder doppelt gezählt wird.
const berlinDay=(off=0)=>{const [y,m,d]=F_TAG.format(new Date()).split("-").map(Number);return new Date(Date.UTC(y,m-1,d+off)).toISOString().slice(0,10);};
const nowHM=()=>new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Europe/Berlin"});
