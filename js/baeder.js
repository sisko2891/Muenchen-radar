/* Seite „Bäder“ (Münchner Bäder der SWM): Auslastung jetzt, Verlauf heute, üblicher Wert und Prognose, Öffnungszeiten, Hinweise.
   Zwei Quellen:
     data/baeder.json   vom Datenabgleich (scripts/fetch_baeder.py) – alle Bäder mit Bereichen, Zeiten, Hinweisen, dem
                        Durchschnitt je Wochentag und Stunde und den Stundenwerten von heute
     Zählung der SWM    direkt vom Gerät, alle 5 min solange die Seite offen ist (sonst alle 15 min für den Verlauf von heute)
   Welche Bäder hier stehen, wählt man auf der Seite; die Auswahl bleibt im Speicher des Geräts (Schlüssel „baeder“), der
   eigene Verlauf von heute ebenso („baederHeute“). Das Projekt selbst kennt die Auswahl nicht.
   Nutzt aus app.js: $, esc, safeUrl, fmtT, fetchT, getJSON, store, seite, berlinMinutes, bTag, wTag. */
(()=>{
"use strict";
const QUELLE="https://www.swm.de/.rest/bath/visitorCount";
const TG=["Mo","Di","Mi","Do","Fr","Sa","So"], TGL=["Montag","Dienstag","Mittwoch","Donnerstag","Freitag","Samstag","Sonntag"],
  TGS=["montags","dienstags","mittwochs","donnerstags","freitags","samstags","sonntags"];
const MAX_WAHL=4;        // so viele Bäder passen auf die Seite
const AB_UEBLICH=2;      // ab so vielen Tagen desselben Wochentags gilt der Durchschnitt als „üblich“
const AB_PROGNOSE=4;     // ab so vielen wird daraus eine Prognose
const ZU_WORT=/geschlossen|gesperrt|au(?:ß|ss)er Betrieb|nicht zur Verfügung|nicht nutzbar/i;
let D=null, dZeit=0, dLaeuft=null;                           // Auswertung des Abgleichs
let live=null, liveZeit=0, liveFehler=false, liveLaeuft=null; // Zählung: {Bereichs-Nr.: {z, max}}
let wahlAuf=false, gebunden=false, letztes="", letzteWahl="";
const sicht={};                                               // je Bad, nur Anzeige: gewählter Wochentag, Hinweise aufgeklappt

const einst=()=>{const e=store.get("baeder",null), ok=e&&typeof e==="object"&&Array.isArray(e.wahl);
  return {wahl:ok?e.wahl.filter(k=>typeof k==="string").slice(0,MAX_WAHL):[],ber:ok&&e.ber&&typeof e.ber==="object"?e.ber:{}};};
const gewaehlt=()=>D?einst().wahl.map(k=>D.baeder.find(b=>b.k===k)).filter(Boolean):[];
const heuteTag=()=>bTag(Date.now()), wochentag=()=>(wTag(heuteTag())+6)%7;   // Montag = 0, wie im Abgleich
const fz=min=>Math.floor(min/60)+(min%60?":"+String(min%60).padStart(2,"0"):"");   // 450 -> „7:30“, 1380 -> „23“
const uhr=min=>Math.floor(min/60)+":"+String(min%60).padStart(2,"0");

/* ---------- Daten ---------- */
function datenLaden(){
  if(D&&Date.now()-dZeit<30*60e3)return Promise.resolve();
  return dLaeuft||(dLaeuft=(async()=>{
    try{const d=await getJSON("data/baeder.json");
      if(d&&Array.isArray(d.baeder)&&d.bereiche&&Number.isInteger(d.h0)&&Number.isInteger(d.h1)){
        d.baeder=d.baeder.filter(b=>b&&typeof b.k==="string"&&Array.isArray(b.bereiche)&&Array.isArray(b.zeiten));D=d;dZeit=Date.now();}
    }catch{}
    dLaeuft=null;
  })());
}
// Ohne Zusatz in der Adresse antwortet die SWM mit einem Stunden alten Zwischenstand; mit einem wechselnden Zusatz kommen
// alle Bereiche frisch. Die Seite der SWM selbst fragt je Bereich mit ?area_id=<Nr.> – das ist die Reserve.
async function zaehlungLesen(zusatz){
  const r=await fetchT(QUELLE+zusatz,{cache:"no-store",credentials:"omit"},15000);if(!r.ok)throw new Error(r.status);
  const j=await r.json(), neu={};
  for(const o of j?.data||[])for(const b of o?.area_list||[]){const z=b?.customer_amount, m=b?.customer_amount_max;
    if(Number.isInteger(b?.area_id)&&Number.isInteger(z)&&Number.isInteger(m)&&z>=0&&m>0)neu[b.area_id]={z,max:m};}
  return neu;
}
function liveHolen(){
  return liveLaeuft||(liveLaeuft=(async()=>{
    try{
      let neu=await zaehlungLesen("?t="+Math.floor(Date.now()/60e3)).catch(()=>({}));
      if(Object.keys(neu).length<3){
        neu={};
        for(const id of gewaehlt().flatMap(b=>b.bereiche.map(x=>x.id)).filter(id=>/^\d+$/.test(id)))Object.assign(neu,await zaehlungLesen("?area_id="+id).catch(()=>({})));
      }
      if(!Object.keys(neu).length)throw new Error("leer");
      live=neu;liveZeit=Date.now();liveFehler=false;merken();
    }catch{liveFehler=true;}
    liveLaeuft=null;
  })());
}
// eigener Verlauf von heute (nur die gewählten Bäder): füllt die Stunden seit dem letzten Abgleich
function merken(){
  if(!D||!live)return;
  const ids=gewaehlt().flatMap(b=>b.bereiche.map(x=>x.id));if(!ids.length)return;
  const tag=heuteTag(), m=berlinMinutes();let e=store.get("baederHeute",null);
  if(!e||e.tag!==tag||!Array.isArray(e.w))e={tag,w:[]};
  const letzter=e.w.length&&Array.isArray(e.w[e.w.length-1])?e.w[e.w.length-1]:null;
  if(letzter&&m-letzter[0]<10){   // gerade erst gemerkt: nur ergänzen, was ein eben gewähltes Bad dazubringt
    let neu=false;for(const id of ids)if(live[id]&&letzter[1]&&!(id in letzter[1])){letzter[1][id]=live[id].z;neu=true;}
    if(neu)store.set("baederHeute",e);
    return;
  }
  const a={};for(const id of ids)if(live[id])a[id]=live[id].z;
  e.w.push([m,a]);if(e.w.length>150)e.w.shift();
  store.set("baederHeute",e);
}
// Wert zur Minute „ziel“ (wie im Abgleich): zwischen den Nachbarn gemittelt, ein einzelner naher Wert direkt
function wertUm(w,id,ziel){
  let vor=null, nach=null;
  for(const [t,a] of w){const v=a[id];if(typeof v!=="number")continue;if(t<=ziel)vor=[t,v];else if(!nach)nach=[t,v];}
  if(vor&&vor[0]===ziel)return vor[1];
  if(vor&&nach&&nach[0]-vor[0]<=130)return vor[1]+(nach[1]-vor[1])*(ziel-vor[0])/(nach[0]-vor[0]);
  if(vor&&ziel-vor[0]<=35)return vor[1];
  if(nach&&nach[0]-ziel<=35)return nach[1];
  return null;
}
// Besucher je voller Stunde heute (Index 0 = D.h0 Uhr): Abgleich, sonst eigener Verlauf; Lücken bis 3 Stunden werden verbunden
function heuteReihe(id){
  const n=D.h1-D.h0+1, m=berlinMinutes(), aus=new Array(n).fill(null), b=D.bereiche[id]||{};
  const sync=bTag(Date.parse(D.stand))===heuteTag()&&Array.isArray(b.heute)?b.heute:[];
  const e=store.get("baederHeute",null), w=e&&e.tag===heuteTag()&&Array.isArray(e.w)?e.w.filter(x=>Array.isArray(x)&&x.length===2&&x[1]&&typeof x[1]==="object"):[];
  for(let i=0;i<n&&(D.h0+i)*60<=m;i++)aus[i]=typeof sync[i]==="number"?sync[i]:wertUm(w,id,(D.h0+i)*60);
  const pkt=[];aus.forEach((v,i)=>{if(v!=null)pkt.push([(D.h0+i)*60,v]);});
  if(live&&live[id])pkt.push([m,live[id].z]);
  for(let i=0;i<n&&(D.h0+i)*60<=m;i++){
    if(aus[i]!=null)continue;
    const ziel=(D.h0+i)*60;let vor=null, nach=null;
    for(const p of pkt){if(p[0]<=ziel)vor=p;else if(!nach)nach=p;}
    if(vor&&nach&&nach[0]-vor[0]<=180)aus[i]=vor[1]+(nach[1]-vor[1])*(ziel-vor[0])/(nach[0]-vor[0]);
  }
  return aus;
}
// üblicher Wert (Besucher) eines Wochentags zur Minute m: zwischen den vollen Stunden gemittelt
function ueblich(info,wt,m){
  const r=info.schnitt?.[wt];if(!r||(info.anz?.[wt]||0)<AB_UEBLICH)return null;
  const i=Math.floor(m/60)-D.h0, a=r[i], b=r[i+1];
  if(typeof a!=="number")return typeof b==="number"?b:null;
  return typeof b==="number"?a+(b-a)*(m%60)/60:a;
}
// Prognose für eine spätere volle Stunde: der übliche Wert, verschoben um die Abweichung von jetzt – sie klingt über 4 Stunden ab
function prognose(schnitt,max,jetzt,ueJetzt,voraus){
  if(typeof schnitt!=="number")return null;
  const k=Math.min(1,voraus/4);let v;
  if(ueJetzt>=max*.02){const r=Math.min(4,Math.max(.25,jetzt/ueJetzt));v=schnitt*(r+(1-r)*k);}
  else v=schnitt+(jetzt-ueJetzt)*(1-k);
  return Math.max(0,Math.min(max,v));
}

/* ---------- Öffnungszeiten ---------- */
// Zeiten-Gruppe der Bad-Seite, die zu einem Bereich gehört (gleicher Name, sonst „Sauna“ zur Sauna, sonst die erste fürs Bad)
function gruppeFuer(bad,ber){
  const g=bad.zeiten;if(!g.length)return null;
  const n=(ber?.name||"").toLowerCase();
  return (n&&g.find(x=>x.name.toLowerCase()===n))||(ber?.art==="sauna"&&g.find(x=>/sauna/i.test(x.name)))||g.find(x=>!/sauna/i.test(x.name)&&x.z.some(z=>z.tage))||g[0];
}
// heute: {von,bis} · {zu:true} · null (aus dem Text nicht lesbar)
function heuteZeit(g,wt){
  if(!g)return null;
  const z=g.z.find(z=>Array.isArray(z.tage)&&z.tage.includes(wt));
  return z||(g.z.some(z=>z.tage||z.zu)?{zu:true}:null);
}
function tageText(t){
  if(t.length===7)return "täglich";
  for(let s=0;s<7&&t.length>=3;s++)if(t.every((_,i)=>t.includes((s+i)%7)))return TG[s]+"–"+TG[(s+t.length-1)%7];   // auch über Sonntag hinweg („Sa–Mo“)
  return t.map(i=>TG[i]).join(", ");
}
// Stunden, die Verlauf und Woche zeigen: von der frühesten Öffnung bis zum spätesten Schluss der Woche
function spanne(bad,ber){
  const z=(gruppeFuer(bad,ber)?.z||[]).filter(x=>x.tage);
  let lo=z.length?Math.min(...z.map(x=>Math.floor(x.von/60))):7, hi=z.length?Math.max(...z.map(x=>Math.ceil(x.bis/60)))-1:22;
  lo=Math.max(D.h0,Math.min(lo,D.h1-1));hi=Math.min(D.h1,Math.max(hi,lo+1));
  return [lo,hi];
}
function zeitenHtml(bad,wt){
  let s="", saunaDa=false;
  const tageS=bad.sauna?[["herren","Herren"],["damen","Damen"]].flatMap(([k,n])=>(bad.sauna[k]||[]).map(t=>[t,n])).sort((a,b)=>a[0]-b[0]).map(([t,n])=>TG[t]+" "+n).join(", "):"";
  for(const g of bad.zeiten){
    const istSauna=/sauna/i.test(g.name);
    const zeilen=g.z.map(z=>z.tage?`<span class="${z.tage.includes(wt)?"jetzt":""}">${esc(tageText(z.tage))} ${fz(z.von)}–${fz(z.bis)} Uhr</span>`:`<span class="${z.zu?"zu":""}">${esc(z.t)}</span>`).join(" · ");
    s+=`<dt>${esc(g.name||bad.kurz)}</dt><dd>${zeilen}${istSauna&&tageS?` <small>· ${esc(tageS)}</small>`:""}</dd>`;
    saunaDa=saunaDa||istSauna;
  }
  if(tageS&&!saunaDa)s+=`<dt>Sauna</dt><dd><small>${esc(tageS)}</small></dd>`;
  const hz=heuteZeit(gruppeFuer(bad,bad.bereiche[0]),wt), teile=[];
  if(hz&&!hz.zu){if(bad.kasse)teile.push("Kassenschluss "+uhr(hz.bis-bad.kasse));if(bad.schluss)teile.push("Badeschluss "+uhr(hz.bis-bad.schluss));}
  const link=safeUrl(bad.url)!=="#"?`<a href="${esc(safeUrl(bad.url))}" target="_blank" rel="noopener noreferrer">Seite der SWM</a>`:"";
  if(teile.length||link)s+=`<dt></dt><dd><small>${esc(teile.join(" · "))}${teile.length&&link?" · ":""}${link}</small></dd>`;
  return s?`<div><div class="h3">Öffnungszeiten</div><dl class="bd-oz">${s}</dl></div>`:"";
}

/* ---------- geschlossene Bereiche und Hinweise ---------- */
// Nennt ein Hinweis den Bereich zusammen mit „geschlossen“, „gesperrt“ …? Gefragt wird nur, wenn dort niemand gezählt ist.
function hinweisTrifft(bad,ber){
  const wort=ber.art==="sauna"?/\bsauna/i:/\b(hallenbad|schwimmhalle|schwimmbad|freibad|eislaufbahn|das bad)\b/i;
  const name=(ber.name||"").toLowerCase();
  return (bad.hinweise||[]).some(h=>(h.match(/[^.!?]+[.!?]*/g)||[]).some(satz=>ZU_WORT.test(satz)&&(wort.test(satz)||(name.length>4&&satz.toLowerCase().includes(name)))));
}
function zuGrund(bad,ber,wt,m){
  const hz=heuteZeit(gruppeFuer(bad,ber),wt);
  if(hz&&hz.zu)return "heute geschlossen";
  if(hz&&m>=hz.bis)return "für heute geschlossen";
  if(hz&&m<hz.von)return "öffnet um "+fz(hz.von)+" Uhr";
  return hinweisTrifft(bad,ber)?"laut Hinweis der SWM":null;
}
function hinweisHtml(bad,s){
  const h=(bad.hinweise||[]).map(t=>({t,zu:ZU_WORT.test(t)})).sort((a,b)=>b.zu-a.zu), zu=bad.zu||[];
  if(!h.length&&!zu.length)return "";
  const fett=t=>esc(t).replace(new RegExp(ZU_WORT.source,"gi"),x=>"<b>"+x+"</b>");
  return `<div class="bd-hin${s.hinAuf?" auf":""}${h.some(x=>x.zu)||zu.length?"":" info"}" data-bd="hin" data-k="${esc(bad.k)}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 2.8 19.5h18.4Z"/><path d="M12 10v4.5M12 17.3v.2"/></svg><div>`+
    h.map(x=>`<p${x.zu?"":' class="neben"'}>${fett(x.t)}</p>`).join("")+
    (zu.length?`<p class="neben"><b>Derzeit geschlossen:</b> ${esc(zu.join(" · "))}</p>`:"")+
    `<small>Hinweis der SWM<span class="mehr"> · antippen: ganzer Text</span></small></div></div>`;
}

/* ---------- Zeichnen ---------- */
function kachel(bad,b,an,wt,m){
  const info=D.bereiche[b.id], lv=live&&live[b.id], max=lv?lv.max:info.max, name=esc(b.name||info.name);
  const kopf=`<button type="button" class="bd-b${an?" an":""}`, daten=` data-bd="ber" data-k="${esc(bad.k)}" data-id="${esc(b.id)}" aria-pressed="${an}">`;
  if(!lv)return `${kopf} zu"${daten}<span class="n">${name}</span><span class="p">–</span><span class="z">${max} Plätze</span><span class="bk"></span><span class="v">gerade keine Angabe</span></button>`;
  const grund=lv.z===0?zuGrund(bad,b,wt,m):null;
  if(grund)return `${kopf} zu"${daten}<span class="n">${name}</span><span class="p">geschlossen</span><span class="z">0 von ${max} Plätzen</span><span class="bk"></span><span class="v">${esc(grund)}</span></button>`;
  const pz=lv.z/max*100, ue=ueblich(info,wt,m), up=ue==null?null:ue/max*100, d=up==null?0:pz-up;
  const wort=Math.abs(d)<2?"wie üblich":(d<0?(d<-8?"deutlich ruhiger":"etwas ruhiger"):(d>8?"deutlich voller":"etwas voller"))+" als üblich";
  return `${kopf}"${daten}<span class="n">${name}</span><span class="p">${Math.round(pz)}<small>%</small></span><span class="z">${lv.z} von ${max} Plätzen belegt</span>
    <span class="bk"><i style="width:${Math.min(100,Math.max(pz,lv.z?2:0)).toFixed(1)}%"></i>${up==null?"":`<u style="left:${Math.min(99,up).toFixed(1)}%"></u>`}</span>
    <span class="v">${up==null?"Vergleich folgt mit den Daten":`<b class="${d>=2?"wa":""}">${wort}</b> (${Math.round(up)} %)`}</span></button>`;
}
// Balken je Stunde (am Handy schmaler gezeichnet, damit die Beschriftung lesbar bleibt). Heute: bis jetzt gemessen, die laufende Stunde hell mit Zahl, danach Prognose (schraffiert); Strich = üblich.
// Anderer Wochentag: nur der Durchschnitt.
function verlauf(o){
  const N=o.hi-o.lo+1, W=innerWidth<700?340:500, H=106, l=26, u=18, ob=8, bb=(W-l-4)/N, pz=v=>v==null?null:v/o.max*100;
  const std=Math.floor(o.m/60), bars=[];
  for(let i=0;i<N;i++){
    const h=o.lo+i, di=h-D.h0, ue=pz(o.schnitt?.[di]);let v=null, art="";
    if(o.nurSchnitt){v=ue;art="schnitt";}
    else if(h<std){v=pz(o.heute[di]);art="alt";}
    else if(h===std){v=o.jetzt==null?pz(o.heute[di]):pz(o.jetzt);art="jetzt";}
    else if(o.prognose&&o.jetzt!=null&&o.ueJetzt!=null){v=pz(prognose(o.schnitt?.[di],o.max,o.jetzt,o.ueJetzt,(h*60-o.m)/60));art="prognose";}
    bars.push({h,v,ue:o.nurSchnitt?null:ue,art});
  }
  // Höhe der Achse: volle Zehner; über dem Balken von jetzt bleibt Platz für seine Zahl
  const jb=bars.find(b=>b.art==="jetzt"&&b.v!=null), hoch=Math.max(10,Math.ceil(Math.max(0,jb?Math.max(jb.v,jb.ue||0)/.8:0,...bars.flatMap(b=>[b.v,b.ue]).filter(x=>x!=null))/10)*10), y=v=>ob+(H-ob-u)*(1-v/hoch);
  let s=`<svg class="bd-ch" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.titel)}"><defs><pattern id="bd-s${o.nr}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--ac)" opacity=".22"/><rect width="2" height="5" fill="var(--ac)" opacity=".6"/></pattern></defs>`;
  for(const g of [0,hoch/2,hoch])s+=`<path d="M${l} ${y(g).toFixed(1)}H${W-4}" stroke="var(--k3)" stroke-width="1"${g?' stroke-dasharray="2 4"':""}/><text x="${l-5}" y="${(y(g)+3.5).toFixed(1)}" text-anchor="end">${g} %</text>`;
  bars.forEach((b,i)=>{
    const x=l+i*bb+2.5, bw=bb-5;
    if(b.v!=null)s+=`<rect x="${x.toFixed(1)}" y="${y(b.v).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1.5,H-u-y(b.v)).toFixed(1)}" rx="3" fill="${b.art==="prognose"?`url(#bd-s${o.nr})`:"var(--ac)"}" opacity="${b.art==="alt"?.55:b.art==="schnitt"?.8:1}"/>`;
    if(b.ue!=null)s+=`<path d="M${(x-1.5).toFixed(1)} ${y(b.ue).toFixed(1)}h${(bw+3).toFixed(1)}" stroke="var(--ink)" stroke-width="1.6" opacity=".8"/>`;
    if(b.art==="jetzt"&&b.v!=null)s+=`<text x="${Math.min(W-16,Math.max(l+14,x+bw/2)).toFixed(1)}" y="${Math.max(9,Math.min(y(b.v),b.ue==null?1e9:y(b.ue))-5).toFixed(1)}" text-anchor="middle" class="jetzt">${Math.round(b.v)} %</text>`;
    if(b.h%2===0)s+=`<text x="${(x+bw/2).toFixed(1)}" y="${H-4}" text-anchor="middle"${b.art==="jetzt"?' class="jetzt"':""}>${b.h}</text>`;
  });
  return {svg:s+"</svg>",bars};
}
function wocheHtml(info,lo,hi,wt,m){
  const N=hi-lo+1, pro=t=>(info.anz?.[t]||0)>0&&info.schnitt?.[t]||null, alle=[];
  for(let t=0;t<7;t++){const r=pro(t);if(r)for(let h=lo;h<=hi;h++){const v=r[h-D.h0];if(typeof v==="number")alle.push(v);}}
  const mi=alle.length?Math.min(...alle):0, ma=alle.length?Math.max(...alle):1, std=Math.floor(m/60);
  let s=`<div class="bd-wo" style="--n:${N}">`;
  for(let t=0;t<7;t++){
    s+=`<span class="${t===wt?"an":""}">${TG[t]}</span>`;const r=pro(t);
    for(let h=lo;h<=hi;h++){const v=r?r[h-D.h0]:null, st=typeof v==="number"?Math.pow((v-mi)/Math.max(1e-9,ma-mi),.8):null;
      s+=`<i class="${t===wt&&h===std?"jetzt":""}"${st==null?"":` style="background:color-mix(in srgb,var(--ac) ${Math.round(8+st*92)}%,transparent)"`}></i>`;}
  }
  s+="<span></span>";for(let h=lo;h<=hi;h++)s+=`<em>${h%4===0?h:""}</em>`;
  return s+"</div>";
}
function badHtml(bad,nr){
  const e=einst(), wt=wochentag(), m=berlinMinutes(), s=sicht[bad.k]||(sicht[bad.k]={});
  const ber=bad.bereiche.filter(x=>D.bereiche[x.id]), sel=ber.find(x=>x.id===e.ber[bad.k])||ber[0]||null;
  const hz=heuteZeit(gruppeFuer(bad,ber[0]),wt);let pille="";
  if(hz){const zu=hz.zu||m<hz.von||m>=hz.bis;
    pille=`<span class="bd-offen${zu?" zu":""}">${hz.zu?"heute geschlossen":m<hz.von?"öffnet um "+fz(hz.von)+" Uhr":m>=hz.bis?"jetzt geschlossen":"geöffnet · bis "+fz(hz.bis)+" Uhr"}</span>`;}
  let h=`<section class="box bad" data-k="${esc(bad.k)}"><div class="bd-kopf"><b>${esc(bad.kurz||bad.name)}</b>${pille}</div>${hinweisHtml(bad,s)}`;
  if(ber.length)h+=`<div class="bd-ber${ber.length===1?" eins":""}">${ber.map(b=>kachel(bad,b,b===sel,wt,m)).join("")}</div>`;
  if(sel){
    const info=D.bereiche[sel.id], anz=info.anz||[], lv=live&&live[sel.id], max=lv?lv.max:info.max, [lo,hi]=spanne(bad,sel);
    const tageDa=Array.isArray(info.schnitt)&&anz.some(n=>n>=AB_UEBLICH), tag=tageDa&&s.tag!=null&&s.tag!==wt&&anz[s.tag]>=AB_UEBLICH?s.tag:null;
    const ue=ueblich(info,wt,m), zeigt=tag??wt, kannPrognose=(anz[wt]||0)>=AB_PROGNOSE, name=sel.name||info.name;
    const v=verlauf(tag!=null?{nr,lo,hi,max,m,nurSchnitt:true,schnitt:info.schnitt[tag],titel:`${name}: üblich am ${TGL[tag]}`}
      :{nr,lo,hi,max,m,heute:heuteReihe(sel.id),schnitt:ue==null?null:info.schnitt[wt],jetzt:lv?lv.z:null,ueJetzt:ue,prognose:kannPrognose,titel:`${name}: Verlauf heute`});
    h+=`<div class="bd-ck"><span class="h3">${tag!=null?"Üblich am "+TGL[tag]:ue==null?"Heute":"Heute und üblich"}${ber.length>1?` <small>${esc(name)}</small>`:""}</span>`+
      (tageDa?`<span class="bd-tg">${TG.map((t,i)=>`<button type="button" data-bd="tag" data-k="${esc(bad.k)}" data-t="${i}" class="${i===zeigt?"an":""}"${i===wt||anz[i]>=AB_UEBLICH?"":" disabled"}>${t}</button>`).join("")}</span>`:"")+`</div>${v.svg}`;
    if(tag!=null){
      const r=v.bars.filter(b=>b.v!=null), sp=r.length?r.reduce((a,b)=>b.v>a.v?b:a):null;
      h+=`<div class="bd-pr">${sp?`${TGS[tag]} am vollsten um <b>${sp.h} Uhr</b> (${Math.round(sp.v)} %) · `:""}Durchschnitt aus ${anz[tag]} ${TGL[tag]}en</div>`;
    }else if(ue!=null){
      const fut=v.bars.filter(b=>b.art==="prognose"&&b.v!=null).slice(0,2), r=v.bars.filter(b=>b.ue!=null), sp=r.length?r.reduce((a,b)=>b.ue>a.ue?b:a):null;
      h+=`<div class="bd-pr"><span class="lg"><i class="g"></i>gemessen</span>${kannPrognose?'<span class="lg"><i class="p"></i>Prognose</span>':""}<span class="lg"><i class="s"></i>üblich</span><br>`+
        (fut.length?"Prognose: "+fut.map((b,i)=>i?`${b.h} Uhr ≈ ${Math.round(b.v)} %`:`<b>${b.h} Uhr ≈ ${Math.round(b.v)} %</b>`).join(" · ")+" · ":kannPrognose?"":`Prognose ab ${AB_PROGNOSE} ${TGL[wt]}en (bisher ${anz[wt]}) · `)+
        (sp?`${TGS[wt]} am vollsten um ${sp.h} Uhr`:"")+`</div>`;
    }else{
      const seit=/^\d{4}-\d{2}-\d{2}$/.test(D.seit||"")?(D.seit===heuteTag()?"heute":"dem "+D.seit.slice(8)+"."+D.seit.slice(5,7)+"."):"";
      h+=`<div class="bd-samm"><b>Durchschnitt und Prognose folgen.</b> Gesammelt wird${seit?" seit "+seit:""}, jede Stunde: Durchschnitt nach ${AB_UEBLICH} Wochen, Prognose nach ${AB_PROGNOSE}.</div>`;
    }
    const wochen=Math.max(0,...anz);
    h+=`<div><div class="h3">Woche · Durchschnitt je Stunde <small>${wochen>=AB_UEBLICH?"aus "+wochen+" Wochen":"füllt sich"}</small></div>${wocheHtml(info,lo,hi,wt,m)}</div>`;
  }
  return h+zeitenHtml(bad,wt)+"</section>";
}
function wahlHtml(e){
  const liste=D.baeder.filter(b=>b.bereiche.length||b.zeiten.length);
  return `<div class="h3">Welche Bäder sollen hier stehen?</div><div class="chips">`+liste.map(b=>{
      const an=e.wahl.includes(b.k), unter=b.bereiche.map(x=>x.name).join(" · ");
      return `<button type="button" class="chip" data-bd="bad" data-k="${esc(b.k)}" aria-pressed="${an}"${!an&&e.wahl.length>=MAX_WAHL?" disabled":""}>${esc(b.kurz||b.name)}${unter?`<small>${esc(unter)}</small>`:""}</button>`;}).join("")+
    `</div><p>Bis zu ${MAX_WAHL} Bäder. Die Auswahl bleibt auf diesem Gerät.${e.wahl.length?' <button type="button" class="bd-knopf" data-bd="fertig">Fertig</button>':""}</p>`;
}
function zeichnen(){
  const sec=document.querySelector('section[data-seite="baeder"]');if(!sec)return;
  if(!gebunden){gebunden=true;sec.addEventListener("click",klick);}
  const e=einst(), baeder=gewaehlt(), auf=!!D&&(wahlAuf||!baeder.length);
  const st=$("#bd-stand");
  if(st)st.textContent=!D?(dLaeuft?"Daten werden geladen …":"Daten noch nicht da – sie kommen mit dem nächsten Abgleich"):
    !baeder.length?"Auslastung · Öffnungszeiten · Hinweise · Quelle: swm.de":live?`Stand ${fmtT(liveZeit)} · Auslastung alle 5 min · Quelle: swm.de`:liveFehler?"Auslastung gerade nicht erreichbar · Quelle: swm.de":"Quelle: swm.de";
  const wk=$("#bd-wahl-k");if(wk){wk.hidden=!D||!baeder.length;wk.setAttribute("aria-expanded",auf?"true":"false");}
  const wb=$("#bd-wahl");if(wb){wb.hidden=!auf;const w=auf?wahlHtml(e):"";if(w!==letzteWahl){letzteWahl=w;wb.innerHTML=w;}}
  sec.classList.toggle("wahl-auf",auf);sec.classList.toggle("viele",baeder.length>2);
  const html=D?baeder.map(badHtml).join(""):"";
  if(html===letztes)return;
  letztes=html;
  const roll={};sec.querySelectorAll(".bad").forEach(x=>{roll[x.dataset.k]=x.scrollTop;x.remove();});
  sec.insertAdjacentHTML("beforeend",html);
  sec.querySelectorAll(".bad").forEach(x=>{if(roll[x.dataset.k])x.scrollTop=roll[x.dataset.k];});
  // gekürzte Hinweise bekommen den Zusatz „antippen: ganzer Text“
  sec.querySelectorAll(".bd-hin:not(.auf)").forEach(x=>x.classList.toggle("lang",[...x.querySelectorAll("p")].some(p=>p.scrollHeight>p.clientHeight+2)));
}
function klick(ev){
  const t=ev.target.closest("[data-bd]");if(!t||t.disabled||!D)return;
  if(ev.target.closest("a"))return;
  const art=t.dataset.bd, k=t.dataset.k, e=einst(), s=k?(sicht[k]||(sicht[k]={})):null;
  if(art==="wahl")wahlAuf=!wahlAuf;
  else if(art==="fertig")wahlAuf=false;
  else if(art==="bad"){
    const i=e.wahl.indexOf(k);
    if(i>=0){e.wahl.splice(i,1);delete e.ber[k];}
    else if(e.wahl.length<MAX_WAHL&&D.baeder.some(b=>b.k===k)){e.wahl.push(k);wahlAuf=true;}   // beim ersten Bad bleibt die Auswahl offen
    store.set("baeder",e);
    if(e.wahl.length&&!liveLaeuft&&Date.now()-liveZeit>2*60e3)liveHolen().then(zeichnen);else merken();
  }
  else if(art==="ber"){e.ber[k]=t.dataset.id;store.set("baeder",e);s.tag=null;}
  else if(art==="tag")s.tag=+t.dataset.t;
  else if(art==="hin")s.hinAuf=!s.hinAuf;
  zeichnen();
}

/* ---------- Takt ---------- */
// Aufruf beim Öffnen der Seite (Router in app.js)
window.baederAuf=()=>{
  for(const k of Object.keys(sicht))sicht[k].tag=null;   // wieder „heute“
  wahlAuf=false;zeichnen();
  datenLaden().then(()=>{zeichnen();if(gewaehlt().length&&Date.now()-liveZeit>2*60e3)liveHolen().then(zeichnen);});
};
setInterval(()=>{
  try{
    if(document.hidden||navigator.onLine===false)return;
    const offen=seite==="baeder", std=Math.floor(berlinMinutes()/60);
    if(offen){datenLaden().then(zeichnen);if(gewaehlt().length&&Date.now()-liveZeit>=5*60e3-5e3)liveHolen().then(zeichnen);else zeichnen();return;}
    // im Hintergrund nur für den Verlauf von heute – und nur, wenn hier Bäder gewählt sind und sie offen haben können
    if(!einst().wahl.length||std<6||std>=23||Date.now()-liveZeit<15*60e3-5e3)return;
    datenLaden().then(()=>{if(D)liveHolen();});
  }catch{}
},60e3);
})();
