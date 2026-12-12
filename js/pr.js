/* Seite „P+R“ (Park-and-Ride-Anlagen): Auslastung jetzt, Verlauf heute mit üblichem Band und Prognose, „sicher bis“ und
   „voll ab“, sieben Tage in 3-Stunden-Fenstern, Ausblick über vier Wochen, Veranstaltungen in der Nähe, auffällig volle Tage.
   Alles kommt fertig ausgewertet aus data/pr.json (scripts/fetch_pr.py) – die Seite rechnet keine Prognose, sie zeichnet nur.
   Beim Betreiber und bei den Veranstaltungslisten fragt das Gerät nie an: Gelesen wird wie bei den Bädern die Datei direkt aus
   dem Projekt (ROH), die mitveröffentlichte Fassung ist die Reserve.
   Welche Anlagen hier stehen, wählt man auf der Seite; die Auswahl bleibt im Speicher des Geräts (Schlüssel „pr“, Liste der
   Kennungen, höchstens 4; „Gerät abmelden“ löscht sie). Das Projekt kennt sie nicht, keine Anfrage enthält sie.
   Ohne Auswahl ruft die Seite nichts ab – erst ein Tipp auf „Anlagen zeigen“ holt die Liste. Mit Auswahl liest sie alle 5 min neu,
   solange der Reiter offen ist, sonst alle 15 min – für die Übersicht (prUebersicht): „Heute“ nennt eine Veranstaltung heute an
   einer gewählten Anlage und eine Anlage, die jetzt deutlich voller ist als üblich, „Nächste Tage“ Veranstaltungen an ihnen.
   Im Besuchsmodus steht dort nichts davon (lageDaten in app.js).
   Nutzt aus app.js: $, esc, safeUrl, fmtT, getJSON, store, seite, besuch, rein, bTag, bMin, wTag, dnPlus, berlinMs, berlinMinutes,
   uebBereit, uebSichtbar, uebersichtZeigen. */
(()=>{
"use strict";
// die Auswertung im Projekt selbst (GitHub): Adresse aus der der Seite abgeleitet, lokal und anderswo gibt es sie nicht
const ROH=(()=>{const m=/^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname), repo=location.pathname.split("/")[1];
  return m&&repo?`https://raw.githubusercontent.com/${m[1]}/${repo}/main/data/pr.json`:null;})();
const MAX_WAHL=4;          // so viele Anlagen passen nebeneinander an die Wand
const ALT=30;              // min: älter gilt der Wert nicht mehr als „jetzt“ (der Betreiber zählt alle 3 min, gelesen wird alle 10)
const AB_UEBLICH=2;        // ab so vielen Tagen der Tagesart steht „üblich“ als Vergleich da
const AB_EIGEN=4;          // ab so vielen rechnet der Abgleich eigene Prognose, „sicher bis“ und „voll ab“
const DEUTLICH=15;         // Prozentpunkte über üblich: „deutlich voller als üblich“
const OFFEN_MS=5*60e3, ZU_MS=15*60e3;   // Abstand der Abrufe: Reiter offen · sonst (nur für die Übersicht)
const TG=["So","Mo","Di","Mi","Do","Fr","Sa"], STUFEN=["g","m","h","v"];
const STUFE_TXT={g:"wenig",m:"mittel",h:"hoch",v:"voll"};
const ART={"mo-do":"Tagen Mo–Do",fr:"Freitagen",sa:"Samstagen",so:"Sonn- und Feiertagen",ferien:"Ferientagen (Mo–Fr)"};
const TREND={auf:"füllt sich ↗",ab:"leert sich ↘",gleich:"gleichbleibend"};
const STAND={vermutet:"vermutet",belegt:"belegt",keine:"ohne Wirkung"};
let D=null, dVersuch=0, dLaeuft=null, geholt=false;           // Auswertung des Abgleichs · letzter Versuch · laufender Abruf · schon einmal versucht
let wahlAuf=false, gebunden=false, letztes="", letzteWahl="";
const plan={};                                                 // je Anlage: was der Verlauf zeigt (gezeichnet nach dem Einsetzen, siehe verlaeufe)

const zahl=x=>typeof x==="number"&&Number.isFinite(x)?x:null;
const minOk=x=>Number.isInteger(x)&&x>=0&&x<=1440;
const proz=x=>Math.round(Math.max(0,Math.min(100,x)));
const hm=min=>String(Math.floor(min/60)%24).padStart(2,"0")+":"+String(min%60).padStart(2,"0");   // 1230 → „20:30“
const uhr=min=>Math.floor(min/60)+":"+String(min%60).padStart(2,"0");                              // 540 → „9:00“
// Kalendertag „JJJJ-MM-TT“, den es gibt (ein „2027-13-01“ bräche sonst das Zeichnen ab, „2027-02-30“ stünde als 2. März da)
const tagOk=d=>{if(typeof d!=="string"||!/^\d{4}-\d\d-\d\d$/.test(d))return false;try{return dnPlus(d,0)===d;}catch{return false;}};
const tagTM=d=>+d.slice(8,10)+"."+ +d.slice(5,7)+".";                                               // „8.1.“
const tagKurz=d=>TG[wTag(d)]+" "+tagTM(d);                                                          // „Fr 8.1.“
const standUm=(ms,heute)=>(bTag(ms)!==heute?tagKurz(bTag(ms))+", ":"")+fmtT(ms);                   // „10:21“, von einem anderen Tag „So 17.1., 23:40“
const stufe=p=>{const s=D&&D.stufen||{}, v=zahl(s.v)??95, m=zahl(s.m)??75;return p>=v?"v":p>=m?"m":"g";};
const vollAb=()=>zahl(D&&D.stufen&&D.stufen.v)??95;

/* ---------- Auswahl (Speicher des Geräts) ---------- */
const wahl=()=>{const w=store.get("pr",null);return Array.isArray(w)?[...new Set(w.filter(k=>typeof k==="string"))].slice(0,MAX_WAHL):[];};
const anl=k=>D&&Object.hasOwn(D.anlagen,k)?D.anlagen[k]:null;
const gewaehlt=()=>D?wahl().filter(anl):[];

/* ---------- Daten ---------- */
// brauchbar: Stand und mindestens eine Anlage da; jede Anlage braucht einen Namen, jede Veranstaltung Tag und Anlagen – alles Übrige wird beim Zeichnen geprüft
function brauchbar(d){
  if(!d||typeof d!=="object"||typeof d.stand!=="string"||!Number.isFinite(Date.parse(d.stand))||!d.anlagen||typeof d.anlagen!=="object"||Array.isArray(d.anlagen))return null;
  const anlagen={};
  for(const [k,a] of Object.entries(d.anlagen))if(a&&typeof a==="object"&&typeof a.name==="string"&&a.name.trim())anlagen[k]=a;
  if(!Object.keys(anlagen).length)return null;
  const ereignisse=(Array.isArray(d.ereignisse)?d.ereignisse:[]).filter(e=>e&&typeof e==="object"&&tagOk(e.tag)&&e.anlagen&&typeof e.anlagen==="object")
    .map(e=>({...e,ende:tagOk(e.ende)&&e.ende>e.tag?e.ende:null,beginn:minOk(e.beginn)&&e.beginn<1440?e.beginn:null}));
  return {...d,anlagen,ereignisse};
}
// liefert den laufenden Abruf, einen neuen (letzter Versuch älter als frist) oder null (noch nicht fällig)
function datenLaden(frist){
  if(dLaeuft)return dLaeuft;
  if(Date.now()-dVersuch<frist-5e3)return null;
  dVersuch=Date.now();
  return dLaeuft=(async()=>{
    let d=null;
    if(ROH)try{d=brauchbar(await getJSON(ROH));}catch{}
    if(!d)try{d=brauchbar(await getJSON("data/pr.json"));}catch{}
    if(d&&(!D||Date.parse(d.stand)>=Date.parse(D.stand)))D=d;   // eine ältere Reserve ersetzt die neuere Auswertung nicht
    geholt=true;dLaeuft=null;
  })();
}
// der jüngste Wert einer Anlage: {t, alt (älter als ALT min oder aus der Zukunft), proz, belegt, frei, trend, min}
function jetztVon(a,jetzt){
  const j=a.jetzt, t=j&&typeof j==="object"?Date.parse(j.zeit):NaN;
  if(!Number.isFinite(t)||zahl(j.proz)==null)return null;
  const g=zahl(a.gesamt), b=zahl(j.belegt);
  return {t,alt:jetzt-t>ALT*60e3||t-jetzt>10*60e3,proz:proz(j.proz),belegt:b==null?null:Math.round(g?Math.min(b,g):b),frei:zahl(j.frei)==null?null:Math.max(0,Math.round(j.frei)),
    trend:Object.hasOwn(TREND,j.trend)?j.trend:null,min:bMin(t)};
}
// gilt die Auswertung für heute? (sonst gehören Verlauf, üblich und Prognose zu einem anderen Tag)
const gilt=jetzt=>!!D&&bTag(Date.parse(D.stand))===bTag(jetzt);
const reihe=l=>Array.isArray(l)?l.filter(p=>Array.isArray(p)&&minOk(p[0])&&zahl(p[1])!=null).map(p=>[p[0],proz(p[1])]).sort((x,y)=>x[0]-y[0]):[];
const kurve=a=>{const u=a.ueblich, l=u&&Array.isArray(u.kurve)?u.kurve:[];
  return l.filter(p=>Array.isArray(p)&&minOk(p[0])&&[1,2,3].every(i=>zahl(p[i])!=null)).map(p=>[p[0],proz(p[1]),proz(p[2]),proz(p[3])]).sort((x,y)=>x[0]-y[0]);};
const tageN=a=>Math.max(0,Math.round(zahl(a.ueblich&&a.ueblich.n)||0));
// üblicher Wert (Median) zur Minute m: zwischen den Halbstunden gemittelt, höchstens 30 min über den Rand hinaus; null ohne genug Tage
function ueblichUm(a,m){
  if(tageN(a)<AB_UEBLICH)return null;
  const k=kurve(a);if(!k.length||m<k[0][0]-30||m>k[k.length-1][0]+30)return null;
  if(m<=k[0][0])return k[0][1];
  for(let i=1;i<k.length;i++)if(m<=k[i][0]){const [a0,v0]=k[i-1], [a1,v1]=k[i];return Math.round(v0+(v1-v0)*(m-a0)/Math.max(1,a1-a0));}
  return k[k.length-1][1];
}

// Fenster [von, bis] (Minuten) einer Veranstaltung heute an Anlage a: mit Uhrzeit Beginn −4 h … +1 h, sonst die Fenster mit
// Veranstaltung im 7-Tage-Streifen (3 h je Fenster), ohne sie 9–24 Uhr
function evFenster(a,ev,heute,mitZeit){
  if(mitZeit)return [ev.beginn-240,ev.beginn+60];
  const tg=(Array.isArray(a.tage)?a.tage:[]).find(x=>x&&x.tag===heute), e=tg&&Array.isArray(tg.e)?tg.e.filter(w=>Number.isInteger(w)&&w>=0&&w<8):[];
  return e.length?[Math.min(...e)*180,Math.max(...e)*180+180]:[540,1440];
}
/* ---------- Übersicht: „Heute“ und „Nächste Tage“ (app.js lageDaten/lageBerechnen) ----------
   → null oder {heute: [{t, u, b, s}], tage: {"JJJJ-MM-TT": [{u, titel, s}]}} – nur für gewählte Anlagen und nur bei Anlass:
   eine Veranstaltung mit vermuteter oder belegter Wirkung (nicht „keine“), eine Anlage jetzt deutlich voller als üblich.
   Texte mit Auszeichnung für fett() (**…**, ^^…^^), fremde Texte darin mit rein() bereinigt. */
window.prUebersicht=jetzt=>{
  const ids=gewaehlt();if(!ids.length)return null;
  const heute=bTag(jetzt), jm=bMin(jetzt), H=[], T={}, name=k=>"P+R "+rein(anl(k).name);
  for(const k of ids){
    const a=anl(k), j=jetztVon(a,jetzt), ue=j&&!j.alt&&gilt(jetzt)?ueblichUm(a,j.min):null;
    if(ue!=null&&j.proz-ue>=DEUTLICH)H.push({t:jetzt+3,u:"jetzt",b:`${name(k)} ^^deutlich voller als üblich^^`,s:`${j.proz} % belegt · üblich ${ue} %`});
  }
  for(const ev of D.ereignisse){
    const bis=ev.ende||ev.tag, an=ids.filter(k=>{const x=ev.anlagen[k];return x&&(x.stand==="vermutet"||x.stand==="belegt");});
    if(!an.length||bis<heute||ev.tag>dnPlus(heute,4))continue;
    const was=[rein(ev.ort),rein(ev.titel)].filter(Boolean).join(": ")||"Veranstaltung", mitZeit=ev.beginn!=null&&!ev.uhrzeit_offen;
    for(let i=0;i<=4;i++){
      const d=dnPlus(heute,i);if(d<ev.tag||d>bis)continue;
      if(!i){
        const t=mitZeit&&ev.tag===heute?berlinMs(heute,hm(ev.beginn)):null;
        if(t!=null&&jetzt>t+60*60e3)continue;   // eine Stunde nach Beginn ist der Andrang vorbei
        // voll ab: erste Halbstunde der Prognose ab jetzt mit „voll“ im Fenster der Veranstaltung (Beginn −4 h … +1 h; ohne
        // Uhrzeit ihre Fenster im 7-Tage-Streifen, sonst 9–24 Uhr) – nur bei belegter Wirkung, die dann in der Prognose steckt
        // (sonst nennte es die übliche Morgenspitze einer Pendleranlage)
        const s=an.map(k=>{const a=anl(k), [von,bis]=evFenster(a,ev,heute,t!=null);
          const p=gilt(jetzt)&&ev.anlagen[k].stand==="belegt"&&!ev.uhrzeit_offen?reihe(a.prognose).find(x=>x[0]>=Math.max(jm-15,von)&&x[0]<=bis&&x[1]>=vollAb()):null;
          return name(k)+(p?" voll ab ca. "+hm(p[0]):" mehr Andrang erwartet");});
        H.push({t:t??jetzt+4.2,u:t!=null?hm(ev.beginn):"heute",b:was,s:s.join(" · ")});
      }else{
        // voll erwartet: an diesem Tag steht in einem Fenster der Veranstaltung „voll“ (eigene Werte mit belegter Wirkung)
        const s=an.map(k=>{const tg=(Array.isArray(anl(k).tage)?anl(k).tage:[]).find(x=>x&&x.tag===d), e=tg&&Array.isArray(tg.e)?tg.e:[];
          return name(k)+(tg&&Array.isArray(tg.f)&&e.some(w=>tg.f[w]==="v")?" voll erwartet":" mehr Andrang erwartet");});
        (T[d]??=[]).push({u:d>ev.tag?"läuft":mitZeit?hm(ev.beginn):"",titel:was,s:s.join(" · ")});
      }
    }
  }
  return {heute:H,tage:T};
};

/* ---------- Zeichnen ---------- */
// Tagesverlauf 5–24 Uhr: üblich als Band (p25–p75) mit Median, heute gemessen (Linie), Prognose gestrichelt, „voll“ als rote Linie
function verlaufSvg(o,W,H){
  const X0=300, X1=1440, l=32, r=6, ob=8, u=17, fw=W-l-r, fh=Math.max(30,H-ob-u), f=n=>n.toFixed(1);
  const x=m=>l+fw*(Math.min(X1,Math.max(X0,m))-X0)/(X1-X0), y=v=>ob+fh*(1-v/100);
  const linie=(pk,i=1)=>pk.map((p,j)=>(j?"L":"M")+f(x(p[0]))+" "+f(y(p[i]))).join("");
  let s=`<svg class="pr-ch" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.titel)}">`;
  for(const g of [0,50,100])s+=`<path d="M${l} ${f(y(g))}H${W-r}" stroke="var(--k3)" stroke-width="1"${g?' stroke-dasharray="2 4"':""}/><text x="${l-5}" y="${f(y(g)+3.5)}" text-anchor="end">${g} %</text>`;
  s+=`<path class="vl" d="M${l} ${f(y(o.voll))}H${W-r}" stroke="var(--ba)" stroke-width="1.2" stroke-dasharray="5 4" opacity=".6"/>`;
  for(let h=6;h<=21;h+=3)s+=`<text x="${f(x(h*60))}" y="${H-4}" text-anchor="middle">${h}</text>`;
  const k=o.kurve.filter(p=>p[0]>=X0);
  if(k.length>1){
    s+=`<path class="b" d="${linie(k,3)}${k.slice().reverse().map(p=>"L"+f(x(p[0]))+" "+f(y(p[2]))).join("")}Z" fill="var(--ink)" opacity=".13"/>`;
    s+=`<path class="m" d="${linie(k)}" fill="none" stroke="var(--ink)" stroke-width="1.3" opacity=".5"/>`;
  }
  const g=o.heute.filter(p=>p[0]>=X0);
  // gemessen: Lücken über 2 Stunden bleiben offen
  const teile=[];for(const p of g){const t=teile[teile.length-1];if(t&&p[0]-t[t.length-1][0]<=120)t.push(p);else teile.push([p]);}
  const letzt=g.length?g[g.length-1]:null;
  if(o.prognose.length){const pk=(letzt&&letzt[0]<o.prognose[0][0]?[letzt]:[]).concat(o.prognose.filter(p=>p[0]>=X0));
    if(pk.length>1)s+=`<path class="p" d="${linie(pk)}" fill="none" stroke="var(--ac)" stroke-width="2.2" stroke-dasharray="6 4" stroke-linecap="round"/>`;}
  for(const t of teile)s+=t.length>1?`<path class="g" d="${linie(t)}" fill="none" stroke="var(--ac)" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>`
    :`<circle class="g" cx="${f(x(t[0][0]))}" cy="${f(y(t[0][1]))}" r="2" fill="var(--ac)"/>`;
  if(o.jetzt>=X0&&o.jetzt<X1)s+=`<path d="M${f(x(o.jetzt))} ${ob}V${f(ob+fh)}" stroke="var(--mu)" stroke-width="1" stroke-dasharray="1 3"/>`;
  if(letzt)s+=`<circle cx="${f(x(letzt[0]))}" cy="${f(y(letzt[1]))}" r="4" fill="var(--ac)" stroke="var(--bg)" stroke-width="1.5"/>`;
  return s+"</svg>";
}
// sieben Tage in 3-Stunden-Fenstern: eigene Werte gefüllt, Betreiber-Muster umrandet, unbekannt „?“ grau, Veranstaltung ◆
function streifenHtml(a,heute){
  const tage=(Array.isArray(a.tage)?a.tage:[]).filter(t=>t&&tagOk(t.tag)&&t.tag>=heute&&Array.isArray(t.f)).slice(0,7);
  if(!tage.length)return "";
  const da=new Set();
  let s=`<div class="pr-wo"><span></span>${[0,3,6,9,12,15,18,21].map(h=>`<em>${h}</em>`).join("")}`;
  for(const t of tage){
    const bt=t.q==="betreiber", e=new Set(Array.isArray(t.e)?t.e.filter(Number.isInteger):[]);
    if(bt)da.add("bt");
    s+=`<span class="${t.tag===heute?"an":""}">${t.tag===heute?"heute":TG[wTag(t.tag)]+" "+ +t.tag.slice(8,10)+"."}</span>`;
    for(let i=0;i<8;i++){
      const st=t.q==="keine"||!STUFEN.includes(t.f[i])?"?":t.f[i];da.add(st);if(e.has(i))da.add("e");
      s+=`<i class="st-${st==="?"?"u":st}${bt?" bt":""}"${st==="?"?"":` title="${STUFE_TXT[st]}"`}>${e.has(i)?"◆":""}${st==="?"?"?":""}</i>`;
    }
  }
  s+="</div>";
  const lg=STUFEN.filter(x=>x!=="h"||da.has("h")).map(x=>`<span><i class="st-${x}"></i>${STUFE_TXT[x]}</span>`);
  if(da.has("bt"))lg.push('<span><i class="st-g bt"></i>Betreiber-Muster</span>');
  if(da.has("?"))lg.push('<span><i class="st-u">?</i>unbekannt</span>');
  if(da.has("e"))lg.push("<span><b>◆</b> Veranstaltung</span>");
  return `<div><div class="h3">7 Tage <small>je 3 Stunden</small></div>${s}<div class="pr-lg2">${lg.join("")}</div></div>`;
}
// vier Wochen als Kalender (Mo–So): Tagesspitze der Tagesart, Veranstaltung ◆; ohne eigene Werte und ohne Veranstaltung entfällt er
function ausblickHtml(a,heute){
  const l=(Array.isArray(a.ausblick)?a.ausblick:[]).filter(x=>x&&tagOk(x.tag)&&x.tag>=heute).slice(0,28);
  if(!l.some(x=>STUFEN.includes(x.s)||x.e===true))return "";
  const nach=new Map(l.map(x=>[x.tag,x])), letzt=l[l.length-1].tag;
  let d=dnPlus(l[0].tag,-((wTag(l[0].tag)+6)%7)), s=`<div class="pr-aus">${["Mo","Di","Mi","Do","Fr","Sa","So"].map(t=>`<em>${t}</em>`).join("")}`;
  for(let n=0;n<42&&d<=letzt;n++,d=dnPlus(d,1)){
    const x=nach.get(d);if(!x){s+="<span></span>";continue;}
    const st=STUFEN.includes(x.s)?x.s:"u";
    s+=`<span class="st-${st}${x.q==="betreiber"?" bt":""}${d===heute?" heute":""}"${st==="u"?"":` title="${STUFE_TXT[st]}"`}>${+d.slice(8,10)}${x.e===true?"<b>◆</b>":""}</span>`;
  }
  return `<div><div class="h3">4 Wochen <small>Tagesspitze</small></div>${s}</div></div>`;
}
// Veranstaltungen der nächsten 7 Tage an dieser Anlage, mit Stand der Wirkung (vermutet · belegt · keine)
function ereignisHtml(k,heute){
  const bis=dnPlus(heute,6), morgen=dnPlus(heute,1);
  const l=D.ereignisse.filter(e=>e.anlagen[k]&&typeof e.anlagen[k]==="object"&&e.tag<=bis&&(e.ende||e.tag)>=heute);
  if(!l.length)return "";
  return `<div><div class="h3">Veranstaltungen <small>nächste 7 Tage</small></div>`+l.map(e=>{
    const x=e.anlagen[k], st=Object.hasOwn(STAND,x.stand)?x.stand:"vermutet";
    const tag=e.ende?(e.tag<=heute?"bis "+tagKurz(e.ende):`${tagKurz(e.tag)}–${tagTM(e.ende)}`):e.tag===heute?"heute":e.tag===morgen?"morgen":tagKurz(e.tag);
    const zeit=e.uhrzeit_offen?" · Uhrzeit offen":e.beginn!=null&&e.tag>=heute?" "+hm(e.beginn):"";
    return `<div class="pr-e ${st}"><span class="w">${esc(tag+zeit)}</span><span class="t"><b>${esc([e.ort,e.titel].filter(x=>typeof x==="string"&&x).join(": ")||"Veranstaltung")}</b>`+
      `<small><em>${STAND[st]}</em>${typeof x.text==="string"&&x.text?" "+esc(x.text):""}</small></span></div>`;}).join("")+"</div>";
}
function anlageHtml(k){
  const a=anl(k), jetzt=Date.now(), heute=bTag(jetzt), ok=gilt(jetzt), j=jetztVon(a,jetzt), g=zahl(a.gesamt), n=tageN(a), art=Object.hasOwn(ART,a.tagesart)?ART[a.tagesart]:"gleichen Tagen";
  const frisch=j&&!j.alt, ue=frisch&&ok?ueblichUm(a,j.min):null, st=frisch?stufe(j.proz):"";
  let h=`<section class="box pr-a" data-k="${esc(k)}"><div class="pr-kopf"><b>${esc(a.name)}</b>`+
    (frisch&&j.frei!=null?`<span class="pr-frei st-${st}">${j.frei} frei${j.trend?" · "+TREND[j.trend]:""}</span>`:"")+"</div>";
  if(frisch){
    const d=ue==null?0:j.proz-ue;
    h+=`<div class="pr-jetzt st-${st}"><span class="pr-p">${j.proz}<small>%</small></span><span class="pr-z">${j.belegt!=null&&g?`${j.belegt} von ${g} belegt · `:""}Stand ${standUm(j.t,heute)}</span></div>`+
      `<div class="pr-bk st-${st}"><i style="width:${Math.max(j.proz,j.proz?2:0)}%"></i>${ue==null?"":`<u style="left:${Math.min(99,ue)}%"></u>`}</div>`+
      `<div class="pr-v">${ue==null?"Vergleich mit üblich folgt mit den Daten":d>=DEUTLICH?`<b class="wa">deutlich voller als üblich</b> · üblich ${ue} %`:d<=-DEUTLICH?`deutlich leerer als üblich · üblich ${ue} %`:`etwa wie üblich · üblich ${ue} %`}</div>`;
  }else h+=`<div class="pr-jetzt alt"><span class="pr-p">–</span><span class="pr-z">gerade keine Angabe${j?` (Stand ${standUm(j.t,heute)})`:""}</span></div>`;
  // Verlauf heute (gezeichnet nach dem Einsetzen, so groß wie seine Fläche) – ohne Werte, üblich und Prognose entfällt er
  plan[k]={titel:`${a.name}: Verlauf heute`,heute:ok?reihe(a.heute):[],kurve:ok&&n>=AB_UEBLICH?kurve(a):[],prognose:ok?reihe(a.prognose):[],voll:vollAb(),jetzt:berlinMinutes()};
  const pl=plan[k];
  if(pl.heute.length||pl.kurve.length||pl.prognose.length)h+=`<div class="pr-ck"><span class="h3">Heute${plan[k].kurve.length?` <small>üblich aus ${n} ${art}</small>`:""}</span><span class="pr-lg"><span><i class="lg-g"></i>gemessen</span>${plan[k].kurve.length?'<span><i class="lg-b"></i>üblich</span>':""}${plan[k].prognose.length?'<span><i class="lg-p"></i>Prognose</span>':""}</span></div><div class="pr-chw" data-k="${esc(k)}"></div>`;
  // „sicher bis · voll ab“ gilt für die Tagesart der Auswertung – ist sie nicht von heute (nachts ruht der Abgleich), entfällt es
  if(!ok){const vom=bTag(Date.parse(D.stand));h+=`<div class="pr-sv neben">Auswertung ${vom===dnPlus(heute,-1)?"von gestern":"vom "+tagKurz(vom)} – die neue kommt mit dem nächsten Abgleich</div>`;}
  else if(n<AB_EIGEN)h+=`<div class="pr-sv neben">Eigene Prognose nach ${AB_EIGEN} ${art} – bisher ${n}</div>`;
  else{
    const sb=minOk(a.sicher_bis)?a.sicher_bis:null, v=a.voll&&typeof a.voll==="object"&&minOk(a.voll.ab)?a.voll:null, t=[];
    if(sb!=null)t.push(sb>=1440?"Plätze sicher ganztags":`Plätze sicher bis <b>~${uhr(sb)}</b>`);
    if(v)t.push(`voll ab ca. <b>${uhr(v.ab)}</b> <small>(an ${Math.round(zahl(v.k)||0)} von ${Math.round(zahl(v.n)||n)} ${art})</small>`);
    else t.push(`<small>bisher an keinem von ${n} ${art} voll</small>`);
    h+=`<div class="pr-sv">${t.join(" · ")}</div>`;
  }
  h+=streifenHtml(a,heute)+ausblickHtml(a,heute)+ereignisHtml(k,heute);
  const auf=(Array.isArray(a.auffaellig)?a.auffaellig:[]).filter(x=>x&&tagOk(x.tag)&&zahl(x.proz)!=null);
  if(auf.length)h+=`<div class="pr-auf"><div class="h3">Auffällig voll <small>ohne bekannte Veranstaltung</small></div>${auf.map(x=>`<span>${esc(tagKurz(x.tag))} <b>${proz(x.proz)} %</b>${zahl(x.ueblich)!=null?` statt üblich ${proz(x.ueblich)} %`:""}</span>`).join("")}</div>`;
  const url=safeUrl(a.seite);
  h+=`<div class="pr-fuss">${g?`${Math.round(g)} Plätze`:""}${g&&url!=="#"?" · ":""}${url!=="#"?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">beim Betreiber</a>`:""}</div>`;
  return h+"</section>";
}
// eine Anlage mit unlesbaren Daten verdrängt nicht die Kästen der anderen
function anlageSicher(k){
  try{return anlageHtml(k);}catch{delete plan[k];return `<section class="box pr-a" data-k="${esc(k)}"><div class="pr-kopf"><b>${esc(anl(k).name)}</b></div><div class="pr-sv neben">Daten dieser Anlage gerade nicht lesbar</div></section>`;}
}
function wahlHtml(w){
  const kopf=`<div class="h3">Welche P+R-Anlagen sollen hier stehen?</div>`;
  if(!D)return kopf+`<p>Bis zu ${MAX_WAHL} Anlagen – die Auswahl bleibt auf diesem Gerät.${dLaeuft?"":` <button type="button" class="bd-knopf" data-pr="laden">${geholt?"Erneut versuchen":"Anlagen zeigen"}</button>`}</p>`;
  const liste=Object.keys(D.anlagen).sort((x,y)=>D.anlagen[x].name.localeCompare(D.anlagen[y].name,"de"));
  return kopf+`<div class="chips">`+liste.map(k=>{const a=D.anlagen[k], an=w.includes(k), g=zahl(a.gesamt);
      return `<button type="button" class="chip" data-pr="anl" data-k="${esc(k)}" aria-pressed="${an}"${!an&&w.length>=MAX_WAHL?" disabled":""}>${esc(a.name)}${g?`<small>${Math.round(g)} Plätze</small>`:""}</button>`;}).join("")+
    `</div><p>Bis zu ${MAX_WAHL} Anlagen. Die Auswahl bleibt auf diesem Gerät.${w.length?' <button type="button" class="bd-knopf" data-pr="fertig">Fertig</button>':""}</p>`;
}
function zeichnen(){
  const sec=document.querySelector('section[data-seite="pr"]');if(!sec)return;
  if(!gebunden){gebunden=true;sec.addEventListener("click",klick);}
  const w=gewaehlt(), auf=wahlAuf||!w.length, st=$("#pr-stand");
  if(st)st.textContent=dLaeuft&&!D?"Daten werden geladen …":!D?(geholt?"Daten noch nicht da – sie kommen mit dem nächsten Abgleich":"Auslastung der Park-and-Ride-Anlagen"):
    `Stand ${standUm(Date.parse(D.stand),bTag(Date.now()))} · Quelle: ${typeof D.quelle==="string"&&D.quelle?D.quelle:"P+R Park & Ride GmbH"} · Spiele: OpenLigaDB (ODbL)`;
  const wk=$("#pr-wahl-k");if(wk){wk.hidden=!w.length;wk.setAttribute("aria-expanded",auf?"true":"false");}
  const wb=$("#pr-wahl");if(wb){wb.hidden=!auf;const x=auf?wahlHtml(w):"";if(x!==letzteWahl){letzteWahl=x;wb.innerHTML=x;}}
  sec.classList.toggle("wahl-auf",auf);sec.style.setProperty("--n",String(Math.max(1,w.length)));
  for(const k of Object.keys(plan))delete plan[k];
  const html=w.map(anlageSicher).join("");
  if(html!==letztes){
    letztes=html;
    const roll={};sec.querySelectorAll(".pr-a").forEach(x=>{roll[x.dataset.k]=x.scrollTop;x.remove();});
    sec.insertAdjacentHTML("beforeend",html);
    sec.querySelectorAll(".pr-a").forEach(x=>{if(roll[x.dataset.k])x.scrollTop=roll[x.dataset.k];});
  }
  verlaeufe(sec);
}
// Verläufe in ihre Flächen zeichnen – so groß, wie sie gerade sind; neu gezeichnet wird nur bei Änderung
function verlaeufe(sec){
  sec.querySelectorAll(".pr-chw").forEach(x=>{
    const p=plan[x.dataset.k], w=Math.round(x.clientWidth), h=Math.round(x.clientHeight);
    if(!p||w<140||h<70)return;
    const s=verlaufSvg(p,w,h);
    if(x._bild!==s){x._bild=s;x.innerHTML=s;}
  });
}
function klick(ev){
  const t=ev.target.closest("[data-pr]");if(!t||t.disabled||ev.target.closest("a"))return;
  const art=t.dataset.pr;
  if(art==="laden"){wahlAuf=true;const p=datenLaden(0);zeichnen();if(p)p.then(zeichnen);return;}
  if(!D)return;
  if(art==="wahl")wahlAuf=!wahlAuf;
  else if(art==="fertig")wahlAuf=false;
  else if(art==="anl"){
    const k=t.dataset.k, w=gewaehlt(), i=w.indexOf(k);
    if(i>=0)w.splice(i,1);else if(w.length<MAX_WAHL&&anl(k)){w.push(k);wahlAuf=true;}   // beim ersten Tipp bleibt die Auswahl offen
    store.set("pr",w);
  }
  zeichnen();
}

/* ---------- Takt ---------- */
// nach einem Abruf: offenen Reiter bzw. die sichtbare Übersicht neu zeichnen
function neu(){
  try{if(seite==="pr")zeichnen();else if(uebBereit&&uebSichtbar())uebersichtZeigen();}catch{}
}
// Aufruf beim Öffnen der Seite (Router in app.js)
window.prAuf=()=>{
  wahlAuf=false;zeichnen();
  const p=wahl().length?datenLaden(OFFEN_MS):null;if(p)p.then(neu);
};
// beim Start (nach allen Skripten): mit Auswahl einmal lesen – die Übersicht braucht die Veranstaltungen
addEventListener("DOMContentLoaded",()=>{try{if(wahl().length&&!besuch){const p=datenLaden(ZU_MS);if(p)p.then(neu);}}catch{}});
// jede Minute: offenen Reiter neu zeichnen (Alter des Werts, Strich „jetzt“); mit Auswahl neu lesen – alle 5 min bei offenem
// Reiter, sonst alle 15 min (im Besuchsmodus zeigt die Übersicht nichts davon: dann nur bei offenem Reiter)
setInterval(()=>{
  try{
    if(document.hidden)return;
    const auf=seite==="pr";
    if(auf)zeichnen();
    if(!wahl().length||(!auf&&besuch)||navigator.onLine===false)return;
    const p=datenLaden(auf?OFFEN_MS:ZU_MS);if(p)p.then(neu);
  }catch{}
},60e3);
// andere Fenstergröße (Gerät gedreht): Die Verläufe passen sich ihrer Fläche an
addEventListener("resize",()=>{try{if(seite==="pr"&&!document.hidden)zeichnen();}catch{}});
})();
