// ---------- js/app.js, Teil „datenstand“: wöchentlicher Selbsttest und Datenstand (Kasten auf „Haushalt“, Hinweis auf der Übersicht) ----------
/* ---------- Wöchentlicher Selbsttest (Ablauf „Wöchentlicher Selbsttest“ → data/selbsttest.json, öffentlich und neutral) ----------
   Ein Hinweis erscheint nur, wenn etwas nicht stimmt oder der letzte Test älter als 9 Tage ist; Antippen nennt die Punkte. */
let selbst=null;
// Anzahl ehrlich; angezeigt werden höchstens 10. Ohne die Datenquellen („daten-…“): die zeigt der Datenstand (#pill-daten) selbst,
// nach der Uhr – sonst stünde eine längst wieder frische Quelle bis zum nächsten Selbsttest eine Woche lang hier.
const selbstFehler=()=>(selbst&&Array.isArray(selbst.punkte)?selbst.punkte:[]).filter(x=>x&&x.ok===false&&typeof x.text==="string"&&!(typeof x.k==="string"&&x.k.startsWith("daten-"))).map(x=>x.text.slice(0,120));
function showSelbst(){
  const p=$("#pill-selbst"), t=Date.parse(selbst?.t), f=selbstFehler(), alt=Number.isFinite(t)&&Date.now()-t>9*864e5;if(!p)return;
  p.hidden=!selbst||!(f.length||alt);
  if(!p.hidden)setPill(p,f.length?"bad":"warn",f.length?`Selbsttest: ${f.length} ${f.length===1?"Problem":"Probleme"}`:"Selbsttest überfällig");
}
async function loadSelbst(){try{const d=await getJSON("data/selbsttest.json");selbst=d&&typeof d==="object"?d:null;}catch{selbst=null;}showSelbst();}
binde("#pill-selbst","click",()=>{const f=selbstFehler();
  toast(f.length?f.slice(0,10).join(" · ")+(f.length>10?` · und ${f.length-10} weitere`:""):"Der letzte Selbsttest ist älter als 9 Tage – Ablauf „Wöchentlicher Selbsttest“ bei GitHub prüfen.");});
setTimeout(loadSelbst,4000);setInterval(()=>{if(!document.hidden)loadSelbst();else showSelbst();},6*3600e3);
/* ---------- Datenstand (Kasten auf „Haushalt“, Hinweis auf der Übersicht, „Stand …“ der Reiter; README „Datenstand“) ----------
   data/quellen.json (scripts/datenstand.py): je öffentlicher Quelle des Datenabgleichs letzter Versuch, letzter Erfolg, Fehlerart
   und Grenze. Gelesen wie die Bäder: zuerst aus dem Projekt (DS_ROH – der Zählauftrag speichert alle 15 min, veröffentlicht wird
   nur etwa alle 2,5 h), sonst die mitveröffentlichte Fassung; 3 s nach dem Start, dann alle 15 min, solange die Seite sichtbar
   ist. Die Stufe rechnet die Seite genau wie der Selbsttest (dsStufe = stufe() in scripts/datenstand.py), jede Minute neu aus der
   Uhr des Geräts – die Grenze hängt von der Stunde jetzt ab (Nachtfenster).
   - „Haushalt“: alle Quellen mit Punkt (grün, gelb, rot, grau = noch kein Stand), „Stand vor …“ und Grund bzw. Hinweis; darunter
     die Quellen, die dieses Gerät selbst live abruft (dsLive: nur im Speicher der Seite, nie gespeichert oder gesendet).
     Nichts davon ist privat: Dienste, Termine, Heizung, Licht, Saugroboter und Musik stehen nicht darin (auch im Besuchsmodus gleich).
   - Übersicht: keine Ampel – nur wenn eine Quelle rot ist, ein Hinweis neben dem des Selbsttests (#pill-daten); Antippen nennt die
     Gründe und öffnet „Haushalt“.
   - Reiter: das „Stand …“ oben wird gelb, solange eine Quelle dieses Reiters gelb oder rot ist (dahinter, welche).
   Ein Fehler hier hält die Seite nie auf: Laden und Zeichnen fangen alles ab. */
const DS_ROH=(()=>{const m=/^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname), repo=location.pathname.split("/")[1];
  return m&&repo?`https://raw.githubusercontent.com/${m[1]}/${repo}/main/data/quellen.json`:null;})();
const DS_TAKT=15*60e3;
const DS_FEHLER={netz:"Quelle nicht erreichbar",http:"Quelle meldet Fehler",format:"Format der Quelle geändert?",leer:"Quelle liefert keine Daten",
  zu_alt:"Quelle liefert nur veraltete Daten",abbruch:"Abruf abgebrochen – Zeitlimit?",intern:"Fehler im Abrufskript"};
const DS_STUFEN=["rot","gelb","offen","gruen"], DS_PUNKT={rot:"nicht aktuell",gelb:"etwas veraltet",offen:"noch kein Stand",gruen:"aktuell"};
// „Stand …“ je Reiter bzw. Teil der Auslastung (sonst die Zeile neben der Überschrift der Seite)
const DS_STAND={baeder:"#bd-stand",pr:"#pr-stand",s4:"#s4-stand"};
let dsQ=null, dsVersuch=0, dsLaeuft=false, dsGelesen=false, dsSprung=false;   // brauchbare Einträge [{k,e}] (null: keine Fassung lesbar) · letzter Ladeversuch · Abruf läuft · schon einmal gelesen · nach „Haushalt“ zum Kasten
const dsCmp=(a,b)=>a<b?-1:a>b?1:0;   // nach Zeichen (wie Python), nicht nach Sprache
const dsGanz=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
// Zeitpunkt nur genau „JJJJ-MM-TTTHH:MM:SSZ“ und als Datum gültig (kein 30. Februar, kein 24:00) → ms, sonst null
function dsZeit(s){
  if(typeof s!=="string"||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/.test(s)||s.startsWith("0000"))return null;
  try{const d=new Date(s);return d.toISOString().slice(0,19)+"Z"===s?d.getTime():null;}catch{return null;}
}
// brauchbar: Name, Grenze tag (Minuten), optional Nachtgrenze mit vollen Stunden – sonst wird der Eintrag übergangen
function dsBrauchbar(e){
  if(!e||typeof e!=="object"||Array.isArray(e)||typeof e.name!=="string"||!e.name)return false;
  const g=e.grenze;if(!g||typeof g!=="object"||Array.isArray(g)||!dsGanz(g.tag,1,1e7))return false;
  return !Object.hasOwn(g,"nacht")||(dsGanz(g.nacht,1,1e7)&&dsGanz(g.nacht_ab,0,24)&&dsGanz(g.nacht_bis,0,24));
}
// Nachtfenster der Quelle zur Stunde jetzt (München) offen? Über Mitternacht, wenn nacht_ab > nacht_bis
function dsNacht(g,jetzt){
  if(!Object.hasOwn(g,"nacht"))return false;
  const h=+fmtT(jetzt).slice(0,2)%24, ab=g.nacht_ab, bis=g.nacht_bis;
  return ab>bis?h>=ab||h<bis:ab<=h&&h<bis;
}
const dsGrenze=(g,jetzt)=>dsNacht(g,jetzt)?g.nacht:g.tag;   // Grenze in Minuten zur Stunde jetzt
const dsAlter=(e,jetzt)=>{const t=dsZeit(e.erfolg);return t==null?null:Math.max(0,(jetzt-t)/60e3);};   // Minuten seit dem letzten Erfolg
// Stufe: null (unbrauchbar) · offen · rot · gelb · gruen – genau wie stufe() in scripts/datenstand.py
function dsStufe(e,jetzt){
  if(!dsBrauchbar(e))return null;
  if(dsZeit(e.versuch)==null&&dsZeit(e.erfolg)==null)return "offen";
  const g=dsGrenze(e.grenze,jetzt), a=dsAlter(e,jetzt), serie=Number.isInteger(e.serie)?e.serie:0;
  if(a==null||a>2*g)return "rot";
  // zweimal hintereinander unbrauchbare Antwort – nicht im Nachtfenster: dort zählt nur das Alter
  if(e.ok===false&&(e.fehler==="format"||e.fehler==="leer")&&serie>=2&&!dsNacht(e.grenze,jetzt))return "rot";
  return a>g?"gelb":"gruen";
}
function dsGrund(e){
  if(e.ok!==false)return "";
  const f=e.fehler;
  if(f==="http"&&dsGanz(e.code,100,599))return `${DS_FEHLER.http} (HTTP ${e.code})`;
  return typeof f==="string"&&Object.hasOwn(DS_FEHLER,f)?DS_FEHLER[f]:"Abruf gescheitert";
}
const dsDauer=min=>{const m=Math.max(1,Math.floor(min));return m<60?`${m} min`:m<2880?`${Math.floor(m/60)} h`:`${Math.floor(m/1440)} Tagen`;};
// eine Zeile zu einer Quelle, die nicht grün ist (dieselbe wie im Selbsttest); kurz: ohne Grund in Klammern (Pille der Übersicht)
function dsMeldung(e,jetzt,kurz){
  const s=dsStufe(e,jetzt), gr=dsGrund(e), kl=gr&&!kurz?` (${gr})`:"";
  if(s==="offen")return `${e.name}: noch kein Abruf erfasst`;
  const a=dsAlter(e,jetzt);
  if(a==null)return `${e.name}: noch kein erfolgreicher Abruf${kl}`;
  if(a>dsGrenze(e.grenze,jetzt))return kurz?`${e.name} seit ${dsDauer(a)} nicht aktuell`:`${e.name}: seit ${dsDauer(a)} nicht aktuell${kl}`;
  return `${e.name}: ${gr||"nicht aktuell"}`;
}
// Inhalt einer Fassung → brauchbare Einträge (Schlüssel wie im Abgleich) oder null, wenn keiner brauchbar ist
function dsLesen(d){
  const q=d&&typeof d==="object"&&!Array.isArray(d)?d.quellen:null;
  if(!q||typeof q!=="object"||Array.isArray(q))return null;
  const l=Object.keys(q).filter(k=>/^[a-z0-9-]{1,40}$/.test(k)&&dsBrauchbar(q[k])).map(k=>({k,e:q[k]}));
  return l.length?l:null;
}
async function dsLaden(){
  if(dsLaeuft)return;
  dsLaeuft=true;dsVersuch=Date.now();
  let l=null;
  for(const u of [DS_ROH,"data/quellen.json"]){if(!u||l)continue;try{l=dsLesen(await getJSON(u));}catch{}}
  dsQ=l;dsGelesen=true;dsLaeuft=false;
  dsZeigen();
}
// Quellen, die dieses Gerät selbst abruft: Name, Grenze in Minuten (nur nach einem Fehlschlag von Bedeutung). Gezeigt wird nur,
// was seit dem Laden der Seite gefragt wurde (das Radar z. B. nicht, wo der Browser es nicht kann).
const DS_LIVE=[["wetter","Wetter (Open-Meteo)",30],["luft","Luftqualität (Open-Meteo)",60],["warnungen","Wetterwarnungen (DWD)",60],["radar","Regenradar (DWD)",60],
  ["abfahrten","S4-Abfahrten (MVG)",5],["meldungen","S4-Störungsmeldungen (MVG)",15],["kino","Kinoprogramm (kino.de)",120]];
const dsLiveZ=Object.create(null);   // je Quelle {versuch, erfolg, ok, fehler, code} – nur hier im Speicher
// Fehlerart wie im Abgleich: Zeitlimit, keine Verbindung, HTTP-Status (getJSON wirft ihn als Text), sonst unbrauchbare Antwort
function dsFehlerArt(e){
  const m=String(e?.message??"");
  if(e?.name==="TimeoutError"||e?.name==="AbortError")return ["abbruch",null];
  if(/^(Failed to fetch|Load failed|NetworkError)/.test(m))return ["netz",null];
  if(/^[1-5][0-9]{2}$/.test(m))return ["http",+m];
  return ["format",null];
}
// von den Abrufen aufgerufen (auch aus js/radar.js): ok oder der Fehler
function dsLive(k,ok,e){
  try{const z=dsLiveZ[k]||(dsLiveZ[k]={versuch:0,erfolg:0,ok:true,fehler:"",code:null}), t=Date.now();
    z.versuch=t;z.ok=!!ok;
    if(ok){z.erfolg=t;z.fehler="";z.code=null;}else[z.fehler,z.code]=dsFehlerArt(e);
    if(seite==="haushalt"&&!document.hidden)dsZeigen();}catch{}   // offener Kasten: gleich zeigen (sonst mit dem Minutentakt)
}
// gescheitert: gelb, wenn der letzte Erfolg älter als die Grenze ist, rot ab der doppelten (oder ohne Erfolg); sonst grün
function dsLiveStufe(z,g,jetzt){
  if(!z||!z.versuch)return null;
  if(z.ok)return "gruen";
  const a=z.erfolg?(jetzt-z.erfolg)/60e3:Infinity;
  return a>2*g?"rot":a>g?"gelb":"gruen";
}
function dsZeile(name,s,alter,unten){
  return `<div class="ds-z ${s}" role="listitem"><i role="img" aria-label="${DS_PUNKT[s]}"></i><span class="ds-n">${esc(name)}${unten?`<small>${esc(unten)}</small>`:""}</span>`
    +`<span class="ds-t">${alter==null?"noch kein Stand":"Stand vor "+dsDauer(alter)}</span></div>`;
}
function dsKasten(l,jetzt){
  const box=$("#ds-l");if(!box)return;
  const nicht=l.filter(x=>x.s!=="gruen").length;
  setzT("#ds-sum",!dsQ?"":nicht?`${l.length-nicht} von ${l.length} aktuell`:`alle ${l.length} aktuell`);
  const h=!dsQ?`<p class="ds-leer" role="listitem">${dsGelesen?"Datenstand der Quellen fehlt oder ist nicht lesbar.":"Lade …"}</p>`
    :[...l].sort((a,b)=>DS_STUFEN.indexOf(a.s)-DS_STUFEN.indexOf(b.s)||a.e.name.localeCompare(b.e.name,"de"))
      .map(({e,s})=>dsZeile(e.name.slice(0,80),s,dsAlter(e,jetzt),dsGrund(e)||(typeof e.hinweis==="string"?e.hinweis.slice(0,120):""))).join("");
  if(box._html!==h){box.innerHTML=h;box._html=h;}
  const lv=$("#ds-live");if(!lv)return;
  const hl=DS_LIVE.map(([k,name,g])=>{const z=dsLiveZ[k], s=dsLiveStufe(z,g,jetzt);
    return s?dsZeile(name,s,z.erfolg?Math.max(0,(jetzt-z.erfolg)/60e3):null,z.ok?"":dsGrund({ok:false,fehler:z.fehler,code:z.code})):"";}).join("");
  if(lv._html!==hl){lv.innerHTML=hl;lv._html=hl;}
  const lk=$("#ds-live-k");if(lk&&lk.hidden!==!hl)lk.hidden=!hl;
}
// Übersicht: nur bei roten Quellen – eine: ihre Meldung kurz (der Grund steht im Toast), mehrere: die Anzahl
function dsPille(l,jetzt){
  const p=$("#pill-daten");if(!p)return;
  const r=l.filter(x=>x.s==="rot"), rot=r.map(x=>dsMeldung(x.e,jetzt)).sort(dsCmp);
  const t=r.length===1?dsMeldung(r[0].e,jetzt,true):r.length?`${r.length} Datenquellen nicht aktuell`:"";
  p._rot=rot;
  const war=p.hidden;p.hidden=!t;
  if(t&&p.textContent!==t)setPill(p,"bad",t);
  if(war!==p.hidden&&uebBereit){try{rechtsEng();}catch{}katzinger();}
}
// Reiter: „Stand …“ gelb, solange eine seiner Quellen gelb oder rot ist; dahinter (CSS ::after) welche. Die Quellen nennen als
// Reiter weiter „baeder“ bzw. „pr“ (data/quellen.json): das sind die beiden Teile der Seite „Auslastung“ mit je eigener Zeile
// „Stand …“ (#bd-stand, #pr-stand) – die Seite selbst hat keine. Der gerade verborgene Teil zeigt es als Punkt am Umschalter.
let dsTeilT={};   // je Teil der Auslastung: welche Quellen nicht aktuell sind (Punkt am Umschalter, dsReiterHin)
function dsReiter(l,jetzt){
  const je={}, ziele=[...SEITEN.filter(r=>r!=="auslastung"),...AUSL_TEILE];
  for(const x of l)if((x.s==="gelb"||x.s==="rot")&&typeof x.e.reiter==="string"&&ziele.includes(x.e.reiter))(je[x.e.reiter]??=[]).push(x);
  const teil={};
  for(const r of ziele){
    const z=je[r]||[], t=z.length?z.map(x=>x.e.name.slice(0,80)).sort(dsCmp).join(", ")+" nicht aktuell":"";
    if(AUSL_TEILE.includes(r))teil[r]=t;
    const el=document.querySelector(DS_STAND[r]||`section[data-seite="${r}"]>h2>small`);if(!el)continue;
    el.classList.toggle("ds-alt",!!t);
    if(t){if(el.dataset.ds!==t)el.dataset.ds=t;el.title=z.map(x=>dsMeldung(x.e,jetzt)).sort(dsCmp).join("\n");}
    else if(el.dataset.ds!=null){delete el.dataset.ds;el.removeAttribute("title");}
  }
  dsTeilT=teil;dsReiterHin();
}
// Punkt am Knopf des verborgenen Teils der Auslastung, solange dort eine Quelle gelb oder rot ist (welche: title)
function dsReiterHin(){
  for(const b of document.querySelectorAll("#ausl-um button[data-teil]")){
    const t=b.dataset.teil!==auslTeil&&dsTeilT[b.dataset.teil]||"";
    b.classList.toggle("ds-hin",!!t);
    if(t){if(b.title!==t)b.title=t;}else if(b.hasAttribute("title"))b.removeAttribute("title");
  }
}
function dsZeigen(){
  const jetzt=Date.now();let l=[];
  try{l=dsQ?dsQ.map(x=>({...x,s:dsStufe(x.e,jetzt)})).filter(x=>x.s):[];}catch{}
  for(const f of [dsPille,dsReiter,dsKasten])try{f(l,jetzt);}catch(e){console.warn("Datenstand:",e&&e.message);}
}
// beim Öffnen von „Haushalt“ (route): frisch zeichnen, nach dem Antippen des Hinweises zum Kasten
function dsAuf(){
  dsZeigen();
  if(dsSprung){dsSprung=false;try{$("#datenstand")?.scrollIntoView({block:"nearest"});}catch{}}
}
binde("#pill-daten","click",()=>{
  const r=$("#pill-daten")?._rot||[];
  dsSprung=true;zeige("haushalt");
  toast(r.length?r.slice(0,10).map(x=>x.slice(0,160)).join(" · ")+(r.length>10?` · und ${r.length-10} weitere`:""):"Alle Datenquellen sind wieder aktuell.");
});
// neu lesen nach 15 min – oder sofort, wenn die Uhr des Geräts zurückgestellt wurde (sonst erst, wenn die alte Zeit wieder erreicht ist)
const dsFaellig=()=>{const d=Date.now()-dsVersuch;return d<0||d>=DS_TAKT-5e3;};
setTimeout(dsLaden,3000);
setInterval(()=>{if(document.hidden)return;if(dsFaellig())dsLaden();else dsZeigen();},60e3);
document.addEventListener("visibilitychange",()=>{if(document.hidden||!dsGelesen)return;if(dsFaellig())dsLaden();else dsZeigen();});
