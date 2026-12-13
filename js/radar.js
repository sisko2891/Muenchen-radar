/* Regenradar (Deutscher Wetterdienst über Bright Sky, ohne Schlüssel): die jüngste Messung und die Vorhersage des DWD für die
   nächsten 2 Stunden, je 5 min ein Bild, 1 km genau (Radarverbund, Produkt RV).
   - Seite „Wetter“ (Kasten #radar): Karte 30 km um Aubing mit Orten und Ringen (10 und 20 km), darüber ein Satz für Aubing
     („Regen ab ca. 21:25, leicht“). Die Bilder laufen von allein (0,4 s je Bild, am Ende kurze Pause; wünscht das Gerät weniger
     Bewegung, erst auf Knopfdruck), mit Knopf Pause/Weiter und Zeitleiste zum Ziehen. Neu alle 5 min, solange die Seite offen
     ist (rund 25 KB); scheitert der Abruf, steht dort ein Hinweis, neuer Versuch nach 2 min.
   - Übersicht: nur Aubing (3 km Umkreis, rund 4 KB) alle 10 min, nachts alle 30 min. radarRegen() gibt app.js (regenBeginn in app/lage.js)
     die genauere Uhrzeit für „Regen beginnt“.
   Abgefragt wird nur die gerundete Lage (wie Wetter und Warnungen). Ohne Zeitangabe liefert die Quelle die Stunde davor und
   nur 1 Stunde Vorhersage – darum fragt die Seite von 15 min vor jetzt bis 2 h nach jetzt. Die Bilder kommen gepackt (zlib)
   und werden mit DecompressionStream entpackt (Safari ab 16.4); fehlt das, bleibt alles wie ohne Radar (Kasten unsichtbar).
   Daten gelten, solange die jüngste Messung höchstens 30 min alt ist.
   Nutzt aus app.js: $, esc, fmtT, getJSON, seite (app/grund.js), isNight, wakeUntil (app/wand.js), schneeUm (app/lage.js), dsLive (app/datenstand.js; Abrufzustand für „Datenstand“). Stellt bereit: radarAuf, radarRegen. */
(()=>{
"use strict";
const LAT=48.15, LON=11.41;      // gerundete Lage (wie Wetter und Warnungen)
const MIN=60e3, SCHRITT=5*MIN;
const AB=0.1;                    // mm/h: ab hier zählt es als Niederschlag (über Aubing: Mittel der 3 × 3 km um den Punkt)
const ALT=30*MIN;                // älter darf die jüngste Messung nicht sein
const BILD_MS=400, ENDE_MS=1600; // Animation: je Bild, Pause auf dem letzten Bild
const UNGUELTIG=2500;            // Werte darüber (über 300 mm/h) gibt es nicht – zählen als „keine Angabe“
// Stufen (mm/h, bis unter): Name und Farbe auf der Karte (RGBA, Deckkraft 0–255) – dieselben Farben in der Legende (index.html)
const STUFEN=[[1,"leicht",[143,214,255,150]],[4,"mäßig",[79,139,255,215]],[10,"stark",[242,193,78,230]],[Infinity,"sehr stark",[255,122,122,240]]];
const ORTE=[["Aubing",48.15,11.41,true],["Innenstadt",48.137,11.575],["Dachau",48.26,11.434],["Fürstenfeldbruck",48.178,11.255],["Starnberg",47.998,11.34]];
const geht=window.top===window.self&&typeof DecompressionStream==="function"&&typeof Blob==="function"&&typeof Blob.prototype.stream==="function"&&typeof Response==="function";

let gross=null, klein=null;      // Karte („Wetter“, 30 km) und nur Aubing (Übersicht, 3 km): {bilder:[{t,lauf,w}], stand, zeilen, spalten, x, y, abruf}
const laeuft={g:false,k:false}, versuch={g:0,k:0}, fehler={g:false,k:false};
let pos=0, timer=null, angehalten=false, los=false;   // Animation: Bild, Zeitgeber, von Hand angehalten, von Hand gestartet
// gezeigte Seite (app.js; das Skript hier läuft vorher – bis dahin gibt es sie noch nicht)
const aufWetter=()=>typeof seite!=="undefined"&&seite==="wetter";
// Abrufzustand für den Kasten „Datenstand“ (app/datenstand.js dsLive; bleibt im Speicher der Seite)
const live=(ok,e)=>{try{if(typeof dsLive==="function")dsLive("radar",ok,e);}catch{}};

/* ---------- Daten ---------- */
const iso=t=>new Date(t).toISOString().slice(0,19)+"Z";
function adresse(km,jetzt){const t=jetzt-jetzt%SCHRITT;
  return `https://api.brightsky.dev/radar?lat=${LAT}&lon=${LON}&distance=${km*1000}&format=compressed&date=${iso(t-15*MIN)}&last_date=${iso(t+120*MIN)}`;}
// ein Bild: Base64 → zlib → je Punkt eine Zahl (0,01 mm je 5 min), Zeile für Zeile von Nord nach Süd
async function entpacken(b64,anzahl){
  const bin=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
  const buf=await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
  if(buf.byteLength!==anzahl*2)throw new Error("Bildgröße passt nicht");
  return new Uint16Array(buf);
}
async function lesen(d,jetzt){
  const bb=d&&d.bbox, p=d&&d.latlon_position;
  if(!d||!Array.isArray(d.radar)||!Array.isArray(bb)||bb.length!==4||!bb.every(Number.isInteger)||!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))throw new Error("unerwartete Antwort");
  const zeilen=bb[2]-bb[0]+1, spalten=bb[3]-bb[1]+1;
  if(!(zeilen>=3&&zeilen<=200&&spalten>=3&&spalten<=200&&p.x>=1&&p.y>=1&&p.x<=spalten-2&&p.y<=zeilen-2))throw new Error("unerwartete Größe");
  const roh=d.radar.filter(r=>r&&typeof r.precipitation_5==="string"&&Number.isFinite(Date.parse(r.timestamp)))
    .map(r=>({t:Date.parse(r.timestamp),lauf:Date.parse(String(r.source||"").split("::").pop()),b64:r.precipitation_5}))
    .sort((a,b)=>a.t-b.t).filter((r,i,l)=>!i||r.t!==l[i-1].t).slice(0,60);
  // jüngste Messung: das letzte Bild, dessen Lauf seine eigene Zeit ist (danach Vorhersage) – was davor liegt, ist vorbei
  let a=-1;roh.forEach((r,i)=>{if(r.lauf===r.t)a=i;});
  const bilder=roh.slice(Math.max(0,a));
  if(!bilder.length)throw new Error("keine Bilder");
  for(const b of bilder){b.w=await entpacken(b.b64,zeilen*spalten);delete b.b64;}
  const stand=a>=0?roh[a].t:Number.isFinite(bilder[0].lauf)?bilder[0].lauf:bilder[0].t;
  return {bilder,stand,zeilen,spalten,x:p.x,y:p.y,abruf:jetzt};
}
const gilt=(R,jetzt=Date.now())=>!!R&&jetzt-R.stand<=ALT&&R.bilder[R.bilder.length-1].t>jetzt;
async function laden(g){
  const k=g?"g":"k";if(!geht||laeuft[k]||typeof getJSON!=="function")return;
  laeuft[k]=true;versuch[k]=Date.now();
  try{const R=await lesen(await getJSON(adresse(g?30:3,versuch[k])),versuch[k]);if(g)gross=R;else klein=R;fehler[k]=false;live(true);}
  catch(e){fehler[k]=true;live(false,e);console.warn("Radar:",e&&e.message);}
  finally{laeuft[k]=false;}
  if(g&&aufWetter()){zeigen();starten();}
}

/* ---------- Aubing: Regen jetzt, Beginn, Ende, Stärke ---------- */
const mmh=v=>v>UNGUELTIG?0:v*12/100;
function beiAubing(R,w){
  const cx=Math.round(R.x), cy=Math.round(R.y);let s=0;
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)s+=mmh(w[(cy+dy)*R.spalten+cx+dx]);
  return s/9;
}
const stufe=v=>STUFEN.find(s=>v<s[0])[1];
// ab dem Bild von jetzt (dem letzten, das schon begonnen hat): {jetzt, staerke, ende, beginn, bis}
function auswerten(R,jetzt){
  let j=0;R.bilder.forEach((b,i)=>{if(b.t<=jetzt)j=i;});
  const B=R.bilder.slice(j), r=B.map(b=>beiAubing(R,b.w)), nass=r.map(v=>v>=AB), bis=B[B.length-1].t;
  const st=(a,e)=>stufe(Math.max(...r.slice(a,e<0?r.length:e)));
  if(nass[0]){const e=nass.indexOf(false);return {jetzt:true,staerke:st(0,e),ende:e<0?null:B[e].t,bis};}
  const a=nass.indexOf(true);
  return a<0?{jetzt:false,beginn:null,bis}:{jetzt:false,beginn:B[a].t,staerke:st(a,nass.indexOf(false,a)),bis};
}
// für app.js (regenBeginn in app/lage.js): Auswertung aus den jüngsten gültigen Daten (Karte oder nur Aubing), sonst null
window.radarRegen=(jetzt=Date.now())=>{
  const R=[gross,klein].filter(x=>gilt(x,jetzt)).sort((a,b)=>b.stand-a.stand||b.abruf-a.abruf)[0];
  return R?auswerten(R,jetzt):null;
};
const schnee=t=>{try{return typeof schneeUm==="function"&&schneeUm(t);}catch{return false;}};
function satz(R,jetzt){
  const a=auswerten(R,jetzt), b=x=>`<b>${esc(x)}</b>`;
  if(a.jetzt)return `${schnee(jetzt)?"Schneit":"Regnet"} in Aubing, ${b(a.staerke)} – `+(a.ende?`trocken ab ca. ${b(fmtT(a.ende))}`:`noch mindestens bis ${b(fmtT(a.bis))}`);
  if(a.beginn)return `${schnee(a.beginn)?"Schnee":"Regen"} ab ca. ${b(fmtT(a.beginn))}, ${b(a.staerke)}`;
  return a.bis-jetzt>=105*MIN?"Kein Regen in den nächsten 2 Stunden":`Kein Regen bis ${b(fmtT(a.bis))}`;
}

/* ---------- Karte („Wetter“) ---------- */
// Niederschlag eines Bildes als kleines Bild (je km ein Punkt) – einmal je Bild, danach nur noch vergrößert gezeichnet
function farbbild(R,b){
  if(b.bild)return b.bild;
  const c=document.createElement("canvas");c.width=R.spalten;c.height=R.zeilen;
  const g=c.getContext("2d"), d=g.createImageData(R.spalten,R.zeilen);
  for(let i=0;i<b.w.length;i++){const v=mmh(b.w[i]);if(v>=AB)d.data.set(STUFEN.find(s=>v<s[0])[2],i*4);}
  g.putImageData(d,0,0);
  return b.bild=c;
}
// Ringe, Orte und Schrift ändern sich zwischen den Bildern nicht: einmal auf eine eigene Ebene zeichnen (Schatten sind teuer),
// je Bild nur darüberlegen. Neu gezeichnet wird bei anderer Größe/Pixeldichte/Karte und sobald die Schrift geladen ist.
let ebene=null;
function karte(){
  const cv=$("#rd-karte"), R=gross;if(!cv||!R)return;
  const css=cv.clientWidth;if(!css)return;
  const k=Math.min(3,devicePixelRatio||1), px=Math.round(css*k);
  if(cv.width!==px||cv.height!==px){cv.width=px;cv.height=px;}
  const g=cv.getContext("2d"), z=px/R.spalten, b=R.bilder[pos];
  g.clearRect(0,0,px,px);
  g.imageSmoothingEnabled=true;g.imageSmoothingQuality="high";
  g.drawImage(farbbild(R,b),0,0,px,R.zeilen*z);
  const f=getComputedStyle(cv).fontFamily||"sans-serif", key=[px,k,R.spalten,R.zeilen,R.x,R.y,f].join("|");
  if(!ebene||ebene.key!==key){ebene=document.createElement("canvas");ebene.width=ebene.height=px;ebeneZeichnen(ebene.getContext("2d"),px,k,z,R,f);ebene.key=key;}
  g.drawImage(ebene,0,0);
}
function ebeneZeichnen(g,px,k,z,R,f){
  const cx=(R.x+.5)*z, cy=(R.y+.5)*z;
  // Ringe 10 und 20 km um Aubing, Beschriftung unten auf dem Ring
  g.strokeStyle="rgba(200,210,235,.32)";g.lineWidth=k;g.setLineDash([3*k,5*k]);
  for(const r of [10,20]){g.beginPath();g.arc(cx,cy,r*z,0,2*Math.PI);g.stroke();}
  g.setLineDash([]);g.font=`500 ${10.5*k}px ${f}`;g.fillStyle="rgba(207,216,232,.7)";g.textAlign="center";
  for(const r of [10,20])g.fillText(r+" km",cx,cy+r*z-4*k);
  // Orte: Aubing groß (Punkt mit Ring), die anderen klein; die Beschriftung rechts daneben, am rechten Rand links
  g.shadowColor="rgba(0,0,0,.7)";g.shadowBlur=3*k;
  for(const [n,la,lo,heim] of ORTE){
    const x=cx+(lo-LON)*111.32*Math.cos(LAT*Math.PI/180)*z, y=cy-(la-LAT)*111.2*z;
    if(x<0||y<0||x>px||y>px)continue;
    g.fillStyle=heim?"#fff":"rgba(238,241,247,.85)";g.beginPath();g.arc(x,y,(heim?4:2.4)*k,0,2*Math.PI);g.fill();
    if(heim){g.strokeStyle="#fff";g.lineWidth=1.6*k;g.beginPath();g.arc(x,y,9*k,0,2*Math.PI);g.stroke();}
    g.font=`${heim?700:500} ${(heim?13:11.5)*k}px ${f}`;
    const dx=(heim?12:5)*k, links=x+dx+g.measureText(n).width>px-4*k;
    g.textAlign=links?"right":"left";g.fillText(n,links?x-dx:x+dx,y-(heim?7:4)*k);
  }
  g.shadowBlur=0;
}
if(document.fonts){const neu=()=>{ebene=null;if(aufWetter()&&gross)bildZeigen();};document.fonts.ready.then(neu).catch(()=>{});
  try{document.fonts.addEventListener("loadingdone",neu);}catch{}}
// Zeit des Bildes (oben auf der Karte) und Zeitleiste
function bildZeigen(){
  const R=gross;if(!R)return;
  pos=Math.max(0,Math.min(pos,R.bilder.length-1));
  const b=R.bilder[pos], n=R.bilder.length, gem=b.lauf===b.t;
  karte();
  const zt=$("#rd-zeit"), h=`${esc(fmtT(b.t))} <small>${gem?"gemessen":"Vorhersage"}</small>`;
  if(zt&&zt._html!==h){zt.innerHTML=h;zt._html=h;}
  const pr=n>1?pos/(n-1)*100:0, sl=$("#rd-bahn");
  if(sl){sl.style.setProperty("--p",pr+"%");sl.setAttribute("aria-valuemax",String(n-1));sl.setAttribute("aria-valuenow",String(pos));
    sl.setAttribute("aria-valuetext",`${fmtT(b.t)} Uhr, ${gem?"gemessen":"Vorhersage"}`);}
}
const PLAY='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>', PAUSE='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/></svg>';
function knopf(){const k=$("#rd-knopf");if(!k)return;const sp=!!timer, h=sp?PAUSE:PLAY;
  if(k._html!==h){k.innerHTML=h;k._html=h;}k.setAttribute("aria-label",sp?"Anhalten":"Abspielen");}
function zeigen(){
  const box=$("#radar");if(!box)return;
  if(box.hidden!==!geht)box.hidden=!geht;if(!geht)return;
  const jetzt=Date.now(), ok=gilt(gross,jetzt), leer=$("#rd-leer"), da=$("#rd-da");
  const msg=ok?"":laeuft.g||!versuch.g?"Lade Radar …":`Radar ${gross?`seit ${fmtT(gross.stand)} Uhr ohne neue Messung`:"gerade nicht abrufbar"}, neuer Versuch läuft.`;
  if(leer){if(leer.hidden!==ok)leer.hidden=ok;if(leer.textContent!==msg)leer.textContent=msg;}
  if(da&&da.hidden!==!ok)da.hidden=!ok;
  if(!ok)return;
  const s=satz(gross,jetzt), st=$("#rd-satz");
  if(st&&st._html!==s){st.innerHTML=s;st._html=s;}
  const cv=$("#rd-karte");if(cv)cv.setAttribute("aria-label","Regenradar: "+s.replace(/<[^>]+>/g,""));
  // Zeitleiste: jetzt, dann alle 30 min die Uhrzeit
  const n=gross.bilder.length, tk=$("#rd-ticks");
  const th=[...Array(n).keys()].filter(i=>i%6===0).map(i=>`<span style="left:${n>1?i/(n-1)*100:0}%">${i?esc(fmtT(gross.bilder[i].t)):"jetzt"}</span>`).join("");
  if(tk&&tk._html!==th){tk.innerHTML=th;tk._html=th;}
  const sd=$("#rd-stand"), sh=`Radar DWD · Stand ${fmtT(gross.stand)}`;if(sd&&sd.textContent!==sh)sd.textContent=sh;
  bildZeigen();knopf();
}

/* ---------- Animation ---------- */
const sichtbar=()=>aufWetter()&&!document.hidden&&gilt(gross);
const wenigBewegung=()=>{try{return matchMedia("(prefers-reduced-motion:reduce)").matches;}catch{return false;}};
function starten(){
  if(timer||angehalten||!(los||!wenigBewegung())||!sichtbar())return;
  timer=setTimeout(weiter,pos>=gross.bilder.length-1?ENDE_MS:BILD_MS);knopf();
}
function weiter(){
  timer=null;
  if(!sichtbar()){knopf();return;}   // Seite verlassen oder Daten zu alt: Animation ruht
  const n=gross.bilder.length;pos=pos>=n-1?0:pos+1;bildZeigen();
  timer=setTimeout(weiter,pos>=n-1?ENDE_MS:BILD_MS);
}
function anhalten(){clearTimeout(timer);timer=null;angehalten=true;knopf();}
function knopfTipp(){if(timer){anhalten();return;}angehalten=false;los=true;starten();if(timer&&pos>=gross.bilder.length-1){clearTimeout(timer);timer=null;weiter();}}
// Zeitleiste: tippen oder ziehen wählt das Bild (und hält an), Pfeiltasten/Pos1/Ende ebenso
function ausLeiste(e){
  const sl=$("#rd-bahn");if(!sl||!gross)return;
  const r=sl.getBoundingClientRect(), n=gross.bilder.length;
  pos=Math.round(Math.max(0,Math.min(1,(e.clientX-r.left)/(r.width||1)))*(n-1));bildZeigen();
}
function binden(){
  const sl=$("#rd-bahn"), kn=$("#rd-knopf");
  if(kn)kn.addEventListener("click",knopfTipp);
  if(!sl)return;
  let zieht=false;
  sl.addEventListener("pointerdown",e=>{if(!gross)return;zieht=true;anhalten();try{sl.setPointerCapture(e.pointerId);}catch{}ausLeiste(e);});
  sl.addEventListener("pointermove",e=>{if(zieht)ausLeiste(e);});
  for(const ev of ["pointerup","pointercancel"])sl.addEventListener(ev,()=>{zieht=false;});
  sl.addEventListener("keydown",e=>{
    if(!gross)return;const n=gross.bilder.length, alt=pos;
    if(e.key==="ArrowRight"||e.key==="ArrowUp")pos=Math.min(n-1,pos+1);else if(e.key==="ArrowLeft"||e.key==="ArrowDown")pos=Math.max(0,pos-1);
    else if(e.key==="Home")pos=0;else if(e.key==="End")pos=n-1;else return;
    e.preventDefault();anhalten();if(pos!==alt)bildZeigen();
  });
}

/* ---------- Seite „Wetter“ geöffnet (Router in app.js), Takt ---------- */
window.radarAuf=()=>{
  if(!geht){zeigen();return;}
  clearTimeout(timer);timer=null;pos=0;angehalten=false;los=false;
  zeigen();starten();
  if(!gilt(gross)||Date.now()-versuch.g>=5*MIN-20e3)laden(true);
};
// nur, wenn das Radar läuft (eingebettet in eine fremde Seite fehlen app.js und seine Helfer)
if(geht){if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",binden);else binden();}
addEventListener("resize",()=>{if(aufWetter()&&gross)bildZeigen();});
// Wieder sichtbar (Tablet aufgeweckt, Reiter gewechselt): Animation gleich weiterlaufen lassen, nicht erst mit dem Minutentakt
document.addEventListener("visibilitychange",()=>{if(geht&&!document.hidden&&aufWetter()){zeigen();starten();}});
// Übersicht: nur Aubing, kurz nach dem Start, dann alle 10 min (nachts 30 min); auf „Wetter“ die Karte alle 5 min
// (nach einem Fehlschlag 2 min) – die Karte dient dann auch der Übersicht
if(geht)setTimeout(()=>{if(!aufWetter())laden(false);},6000);
setInterval(()=>{
  if(!geht||document.hidden||typeof getJSON!=="function")return;
  const jetzt=Date.now(), nacht=typeof isNight==="function"&&isNight()&&jetzt>wakeUntil;
  if(aufWetter()){zeigen();starten();if(jetzt-versuch.g>=(fehler.g||!gilt(gross,jetzt)?2:5)*MIN-20e3)laden(true);return;}
  if(jetzt-Math.max(versuch.k,gilt(gross,jetzt)?versuch.g:0)>=(nacht?30:fehler.k?2:10)*MIN-20e3)laden(false);
},MIN);
})();
