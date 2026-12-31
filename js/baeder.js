/* Seite „Auslastung“, Teil „Bäder“ (Münchner Bäder der SWM): Auslastung, Verlauf heute, üblicher Wert und Prognose, Öffnungszeiten, Hinweise.
   Alles kommt aus data/baeder.json vom Datenabgleich (scripts/fetch_baeder.py): alle Bäder mit Bereichen, Zeiten, Hinweisen,
   dem Durchschnitt je Wochentag und Stunde (Stundenwert = Mittel der Messungen von h:00 bis h:59), den Stundenwerten von heute und dem jüngsten Wert („letzter“, alle 15 min).
   Die Zählung selbst lässt die SWM im Browser nur von ihrer eigenen Seite lesen – das Gerät fragt dort nicht an. Damit
   dieser Wert nicht auf die nächste Veröffentlichung der Seite wartet (etwa alle 3 Stunden), liest die Seite die
   Datei direkt aus dem Projekt (ROH) und nimmt die mitveröffentlichte Fassung nur als Reserve.
   Welche Bäder hier stehen, wählt man auf der Seite; die Auswahl bleibt im Speicher des Geräts (Schlüssel „baeder“).
   Das Projekt selbst kennt die Auswahl nicht. Abgerufen und gezeichnet wird nur, solange der Teil zu sehen ist (app/seiten.js teilOffen:
   Seite „Auslastung“ offen und „Bäder“ gewählt) – beim Umschalten ruft app.js baederAuf.
   Nutzt aus app.js: $, esc, safeUrl, fmtT, getJSON, store (app/grund.js), feiertag (app/termine.js), teilOffen (app/seiten.js), berlinMinutes (app/wand.js), bTag, wTag (app/lage.js). */
(()=>{
"use strict";
// die Auswertung im Projekt selbst (GitHub): Adresse aus der der Seite abgeleitet, lokal und anderswo gibt es sie nicht
const ROH=(()=>{const m=/^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname), repo=location.pathname.split("/")[1];
  return m&&repo?`https://raw.githubusercontent.com/${m[1]}/${repo}/main/data/baeder.json`:null;})();
const ALT=60;            // min: älter gilt der jüngste Wert nicht mehr als „jetzt“ (gezählt wird alle 15 min)
const TG=["Mo","Di","Mi","Do","Fr","Sa","So"], TGL=["Montag","Dienstag","Mittwoch","Donnerstag","Freitag","Samstag","Sonntag"],
  TGS=["montags","dienstags","mittwochs","donnerstags","freitags","samstags","sonntags"];
const MAX_WAHL=4;        // so viele Bäder passen auf die Seite
const AB_UEBLICH=2;      // ab so vielen Tagen desselben Wochentags gilt der Durchschnitt als „üblich“
const AB_PROGNOSE=4;     // ab so vielen wird daraus eine Prognose
const ZU_WORT=/geschlossen|gesperrt|au(?:ß|ss)er Betrieb|nicht zur Verfügung|nicht nutzbar/i;
let D=null, dZeit=0, dLaeuft=null;                           // Auswertung des Abgleichs
let live=null, liveZeit=0;                                    // jüngster Wert daraus: {Bereichs-Nr.: {z, max}} und sein Zeitpunkt
let wahlAuf=false, gebunden=false, letztes="", letzteWahl="";
const plan={};                                                // je Bad: was der Verlauf zeigt (gezeichnet nach dem Einsetzen, siehe verlaeufe)
const sicht={};                                               // je Bad, nur Anzeige: gewählter Wochentag, Hinweise aufgeklappt

const einst=()=>{const e=store.get("baeder",null), ok=e&&typeof e==="object"&&Array.isArray(e.wahl);
  return {wahl:ok?e.wahl.filter(k=>typeof k==="string").slice(0,MAX_WAHL):[],ber:ok&&e.ber&&typeof e.ber==="object"?e.ber:{}};};
const gewaehlt=()=>D?einst().wahl.map(k=>D.baeder.find(b=>b.k===k)).filter(Boolean):[];
const heuteTag=()=>bTag(Date.now()), wochentag=()=>(wTag(heuteTag())+6)%7;   // Montag = 0, wie im Abgleich
const fz=min=>Math.floor(min/60)+(min%60?":"+String(min%60).padStart(2,"0"):"");   // 450 -> „7:30“, 1380 -> „23“
const uhr=min=>Math.floor(min/60)+":"+String(min%60).padStart(2,"0");
// Minute des Tages (München), zu der der jüngste Wert gezählt wurde – mit ihr wird „üblich“ verglichen; ohne Wert: jetzt
const wertMin=()=>{if(!live)return berlinMinutes();const p=fmtT(liveZeit).split(":");return +p[0]*60+ +p[1];};

/* ---------- Daten ---------- */
const brauchbar=d=>d&&typeof d.stand==="string"&&Number.isFinite(Date.parse(d.stand))&&Array.isArray(d.baeder)&&d.bereiche&&Number.isInteger(d.h0)&&Number.isInteger(d.h1)?d:null;
function datenLaden(){
  if(D&&Date.now()-dZeit<5*60e3-5e3)return Promise.resolve();
  return dLaeuft||(dLaeuft=(async()=>{
    let d=null;
    if(ROH)try{d=brauchbar(await getJSON(ROH));}catch{}
    if(!d)try{d=brauchbar(await getJSON("data/baeder.json"));}catch{}
    if(d&&(!D||d.stand>=D.stand)){
      d.baeder=d.baeder.filter(b=>b&&typeof b.k==="string"&&Array.isArray(b.bereiche)&&Array.isArray(b.zeiten));D=d;
    }
    if(d)dZeit=Date.now();
    jetztSetzen();dLaeuft=null;
  })());
}
// „jetzt“ = der jüngste Wert des Abgleichs, solange er nicht zu alt ist
function jetztSetzen(){
  live=null;liveZeit=0;
  const l=D&&D.letzter, t=l&&Date.parse(l.zeit);
  if(!t||!l.z||typeof l.z!=="object"||Date.now()-t>ALT*60e3||Date.now()-t<-10*60e3)return;
  const neu={};
  for(const [id,z] of Object.entries(l.z)){const max=D.bereiche[id]?.max;if(Number.isInteger(z)&&z>=0&&max>0)neu[id]={z,max};}
  if(Object.keys(neu).length){live=neu;liveZeit=t;}
}
// Besucher je Stunde heute (Index 0 = D.h0 Uhr; Mittel der Messungen von h:00 bis h:59) aus dem Abgleich; Lücken bis 3 Stunden werden verbunden
function heuteReihe(id){
  const n=D.h1-D.h0+1, m=berlinMinutes(), aus=new Array(n).fill(null), b=D.bereiche[id]||{};
  const sync=bTag(Date.parse(D.stand))===heuteTag()&&Array.isArray(b.heute)?b.heute:[];
  for(let i=0;i<n&&(D.h0+i)*60<=m;i++)aus[i]=typeof sync[i]==="number"?sync[i]:null;
  const pkt=[];aus.forEach((v,i)=>{if(v!=null)pkt.push([(D.h0+i)*60,v]);});
  for(let i=0;i<n&&(D.h0+i)*60<=m;i++){
    if(aus[i]!=null)continue;
    const ziel=(D.h0+i)*60;let vor=null, nach=null;
    for(const p of pkt){if(p[0]<=ziel)vor=p;else if(!nach)nach=p;}
    if(vor&&nach&&nach[0]-vor[0]<=180)aus[i]=vor[1]+(nach[1]-vor[1])*(ziel-vor[0])/(nach[0]-vor[0]);
  }
  return aus;
}
// üblicher Wert (Besucher) eines Wochentags zur Minute m. Ein Stundenwert ist das Mittel seiner Stunde und gilt deshalb
// für deren Mitte (18 Uhr -> 18:30); dazwischen wird gemittelt, vor der ersten und nach der letzten Mitte gilt der Randwert.
function ueblich(info,wt,m){
  const r=info.schnitt?.[wt];if(!r||(info.anz?.[wt]||0)<AB_UEBLICH)return null;
  const p=(m-30)/60-D.h0, i=Math.floor(p), a=r[i], b=r[i+1];
  if(typeof a!=="number")return typeof b==="number"?b:null;
  return typeof b==="number"?a+(b-a)*(p-i):a;
}
// Prognose für eine spätere Stunde: ihr üblicher Wert, verschoben um die Abweichung von jetzt – sie klingt über 4 Stunden ab
function prognose(schnitt,max,jetzt,ueJetzt,voraus){
  if(typeof schnitt!=="number")return null;
  const k=Math.min(1,voraus/4);let v;
  if(ueJetzt>=max*.02){const r=Math.min(4,Math.max(.25,jetzt/ueJetzt));v=schnitt*(r+(1-r)*k);}
  else v=schnitt+(jetzt-ueJetzt)*(1-k);
  return Math.max(0,Math.min(max,v));
}
// Ruhigste Zeit des restlichen Tages laut Prognose: nur volle Stunden, in denen der Bereich heute offen ist; dazu bis zu zwei
// Nachbarstunden, die höchstens RUH_SPIEL Punkte darüber liegen. Ist es jetzt schon so ruhig, heißt es „jetzt“.
// null: keine solche Stunde mehr, Öffnungszeit unbekannt oder der Bereich laut Hinweis zu
const RUH_SPIEL=2, RUH_STD=3;
function ruhigste(bad,ber,bars,wt,m,lv){
  const hz=heuteZeit(gruppeFuer(bad,ber),wt);
  if(!hz||hz.zu||(lv&&lv.z===0&&hinweisTrifft(bad,ber)))return null;
  const offen=h=>h*60>=hz.von&&(h+1)*60<=hz.bis, r=b=>Math.round(b.v);
  const k=bars.filter(b=>b.art==="prognose"&&b.v!=null&&offen(b.h));
  if(!k.length)return null;
  const best=k.reduce((a,b)=>r(b)<r(a)?b:a), jb=bars.find(b=>b.art==="jetzt");
  if(lv&&jb&&jb.v!=null&&m>=hz.von&&m<hz.bis&&r(jb)<=r(best))return {jetzt:true,p:r(jb)};
  let i=k.indexOf(best), j=i;
  const nb=(x,h)=>x&&x.h===h&&r(x)<=r(best)+RUH_SPIEL?x:null;
  while(j-i+1<RUH_STD){
    const l=nb(k[i-1],k[i].h-1), rr=nb(k[j+1],k[j].h+1);
    if(!l&&!rr)break;
    if(l&&(!rr||r(l)<=r(rr)))i--;else j++;
  }
  return {von:k[i].h,bis:k[j].h+1,p:r(best)};
}

/* ---------- Öffnungszeiten ---------- */
// Zeiten-Gruppe der Bad-Seite, die zu einem Bereich gehört (gleicher Name, sonst „Sauna“ zur Sauna, sonst die erste fürs Bad)
function gruppeFuer(bad,ber){
  const g=bad.zeiten;if(!g.length)return null;
  const n=(ber?.name||"").toLowerCase();
  return (n&&g.find(x=>String(x.name).toLowerCase()===n))||(ber?.art==="sauna"&&g.find(x=>/sauna/i.test(x.name)))||g.find(x=>!/sauna/i.test(x.name)&&x.z.some(z=>z.tage))||g[0];
}
// Sonderzeiten der SWM für alle Bäder (Pressemitteilung; auf den Seiten der Bäder steht dazu nur ein Verweis) – von Hand gepflegt:
// bis/von in Minuten des Tages, kasse = Kassenschluss (min vor bis), ohne von/bis gelten die Zeiten des Wochentags.
// Ein Feiertag (auch 24. und 31.12.), der hier fehlt, gilt als unbekannt: keine Zeit statt einer falschen, dafür der Hinweis „Feiertag“.
const SONDER={
  "2026-12-24":{bis:840,kasse:30,txt:"bis 14 Uhr"},"2026-12-25":{},"2026-12-26":{},
  "2026-12-31":{bis:840,kasse:30,txt:"bis 14 Uhr"},"2027-01-01":{von:720,bis:1200,txt:"12–20 Uhr"}};
const SONDER_VORAUS=10;  // Tage: so früh nennt „Öffnungszeiten“ die Sonderzeiten
const festtag=d=>/-12-24$/.test(d)?"Heiligabend":/-12-31$/.test(d)?"Silvester":feiertag(d);
const tagPlus=(d,n)=>new Date(Date.parse(d+"T12:00:00Z")+n*864e5).toISOString().slice(0,10);
const sonderHeute=()=>SONDER[heuteTag()]||null, zeitenOffen=()=>!sonderHeute()&&!!festtag(heuteTag());   // zeitenOffen: Feiertag ohne Eintrag
// heute: {von,bis} · {zu:true} · null (aus dem Text nicht lesbar oder Feiertag ohne bekannte Zeiten); wt ist immer der heutige Wochentag
function heuteZeit(g,wt){
  if(!g||zeitenOffen())return null;
  const z=g.z.find(z=>Array.isArray(z.tage)&&z.tage.includes(wt))||(g.z.some(z=>z.tage||z.zu)?{zu:true}:null), so=sonderHeute();
  if(!z||!so||!so.bis)return z;
  if(so.von!=null)return g.z.some(x=>x.tage)?{von:so.von,bis:so.bis}:z;     // Neujahr: eigene Zeiten, gleich für alle
  if(z.zu)return z;
  return z.von<so.bis?{von:z.von,bis:Math.min(z.bis,so.bis)}:null;           // öffnet sonst erst nach dem Sonderschluss: unbekannt
}
// Zeile „Feiertage“: heute und die nächsten Tage mit abweichenden oder unbekannten Zeiten
function feiertageText(){
  const h=heuteTag(), aus=[];
  for(let i=0;i<=SONDER_VORAUS;i++){
    const d=tagPlus(h,i), so=SONDER[d], n=festtag(d);
    if(so?!so.txt:!n||i>0)continue;
    aus.push(`<span class="${i?"":"jetzt"}">${i?TG[(wTag(d)+6)%7]+" "+ +d.slice(8)+"."+ +d.slice(5,7)+".":"heute"} ${esc(so?so.txt:`${n}: Zeiten können abweichen`)}</span>`);
  }
  return aus.join(" · ");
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
  const anders=zeitenOffen()||!!sonderHeute()?.bis, ft=bad.zeiten.some(g=>g.z.some(z=>z.tage))?feiertageText():"";
  if(ft)s+=`<dt>Feiertage</dt><dd>${ft}</dd>`;
  for(const g of bad.zeiten){
    const istSauna=/sauna/i.test(g.name);
    const zeilen=g.z.map(z=>z.tage?`<span class="${!anders&&z.tage.includes(wt)?"jetzt":""}">${esc(tageText(z.tage))} ${fz(z.von)}–${fz(z.bis)} Uhr</span>`:`<span class="${z.zu?"zu":""}">${esc(z.t)}</span>`).join(" · ");
    s+=`<dt>${esc(g.name||bad.kurz)}</dt><dd>${zeilen}${istSauna&&tageS?` <small>· ${esc(tageS)}</small>`:""}</dd>`;
    saunaDa=saunaDa||istSauna;
  }
  if(tageS&&!saunaDa)s+=`<dt>Sauna</dt><dd><small>${esc(tageS)}</small></dd>`;
  const hz=heuteZeit(gruppeFuer(bad,bad.bereiche[0]),wt), teile=[];
  if(hz&&!hz.zu){const ks=sonderHeute()?.kasse||bad.kasse;if(ks)teile.push("Kassenschluss "+uhr(hz.bis-ks));if(bad.schluss)teile.push("Badeschluss "+uhr(hz.bis-bad.schluss));}
  const link=safeUrl(bad.url)!=="#"?`<a href="${esc(safeUrl(bad.url))}" target="_blank" rel="noopener noreferrer">Seite der SWM</a>`:"";
  if(teile.length||link)s+=`<dt></dt><dd><small>${esc(teile.join(" · "))}${teile.length&&link?" · ":""}${link}</small></dd>`;
  return s?`<div><div class="h3">Öffnungszeiten</div><dl class="bd-oz">${s}</dl></div>`:"";
}

/* ---------- geschlossene Bereiche und Hinweise ---------- */
// Sätze eines Hinweises (ein Punkt nach einer Zahl – „10. Dezember“, „15.00 Uhr“ – beendet keinen Satz)
const saetze=t=>String(t).replace(/([^\d\s][.!?])\s+(?=[A-ZÄÖÜ„"])/g,"$1\n").split("\n").map(x=>x.trim()).filter(Boolean);
// Nennt ein Hinweis den Bereich zusammen mit „geschlossen“, „gesperrt“ …? Gefragt wird nur, wenn dort niemand gezählt ist.
function hinweisTrifft(bad,ber){
  const wort=ber.art==="sauna"?/\bsauna/i:/\b(hallenbad|schwimmhalle|schwimmbad|freibad|eislaufbahn|das bad)\b/i;
  const name=(ber.name||"").toLowerCase();
  return (bad.hinweise||[]).some(h=>saetze(h).some(satz=>ZU_WORT.test(satz)&&(wort.test(satz)||(name.length>4&&satz.toLowerCase().includes(name)))));
}
function zuGrund(bad,ber,wt,m){
  const hz=heuteZeit(gruppeFuer(bad,ber),wt);
  if(hz&&hz.zu)return "heute geschlossen";
  if(hz&&m>=hz.bis)return "für heute geschlossen";
  if(hz&&m<hz.von)return "öffnet um "+fz(hz.von)+" Uhr";
  return hinweisTrifft(bad,ber)?"laut Hinweis der SWM":null;
}
/* Sperrungen als kurze Zeilen – wer („Saunabereich“) und was („geschlossen“) –, aus den Hinweisen der SWM und den dort als
   „derzeit geschlossen“ markierten Angeboten. Der Satzbau wird nur grob gelesen: Gesucht ist das Hauptwort mit Artikel
   (der/die/das) vor dem Wort der Sperrung, nicht hinter einem Verhältniswort („aufgrund der …“, „in der …“). Findet sich
   keins, steht der Satz selbst in der Zeile. Ein Datum im Satz wird genannt (liegt es zurück, entfällt die Zeile), andere
   Zeitangaben heißen „zeitweise“ – der ganze Text steht einen Tipp entfernt. */
const SP_WORT=/\b(?:geschlossen|gesperrt)\b|au(?:ß|ss)er Betrieb|nicht zur Verfügung|nicht nutzbar/gi;
const SP_VOR=/^(?:aufgrund|grund|wegen|infolge|in|an|auf|aus|bei|mit|nach|von|zu|für|über|unter|während|trotz|durch|bis|ab|seit|vor|hinter|neben|zwischen|gegen|ohne|um|statt|innerhalb|außerhalb)$/i;
const SP_KEIN=/^(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|Uhr|Weiteres|Sie|Ihnen|Ihre[rnms]?|Wir|Verständnis|Verfügung|Betrieb|Zeit|Dauer|Grund|Gründen|Fall|Woche|Tag|Tage|Jahr|Monat)$/;
const SP_ZEITW=/\b(?:montags?|dienstags?|mittwochs?|donnerstags?|freitags?|samstags?|sonntags?|feiertag\w*|wochenende\w*|morgen|täglich|jeden|vormittags|nachmittags|abends|morgens|(?:ab|bis|von)\s+\d{1,2}(?:[:.]\d\d)?\s*Uhr)\b/i;
const SP_MONAT=["januar","februar","märz","april","mai","juni","juli","august","september","oktober","november","dezember"];
function hauptwort(text){
  const B="A-ZÄÖÜ", W="[\\wÄÖÜäöüß’'-]", re=new RegExp(`(^|[\\s,;:(„"–])([Dd]er|[Dd]ie|[Dd]as)\\s+((?:[a-zäöüß]+(?:e|er|en|es|em)\\s+){0,2})([${B}]${W}*)((?:\\s+[${B}]${W}*){0,2})`,"g");
  let wer="", ende=-1, m;
  while((m=re.exec(text))){
    const start=m.index+m[1].length, davor=/([\wÄÖÜäöüß-]+)[\s,]*$/.exec(text.slice(0,start));
    re.lastIndex=start+m[2].length;                                   // das nächste Hauptwort darf gleich dahinter beginnen
    if(SP_KEIN.test(m[4])||(davor&&SP_VOR.test(davor[1])))continue;
    let name=(m[3]+m[4]).trim(), bis=start+m[2].length+m[0].slice(m[1].length+m[2].length).indexOf(m[4])+m[4].length;
    for(const w of m[5].trim().split(/\s+/).filter(Boolean)){if(SP_KEIN.test(w))break;name+=" "+w;bis=text.indexOf(w,bis)+w.length;}
    const luecke=ende<0?null:text.slice(ende,start).trim();
    if(luecke===""&&m[2]==="der")wer+=" der "+name;                       // „die Rutsche der Sauna“
    else if(luecke!==null&&/^(?:und|sowie|oder|,)$/.test(luecke))wer+=(luecke===","?", ":" "+luecke+" ")+name;   // „die Sauna und das Dampfbad“
    else wer=name;
    ende=bis;
  }
  if(!wer)return "";
  const zusatz=new RegExp(`^\\s+(des\\s+[${B}]${W}*|(?:im|am|in der|in den|an der|auf der|auf dem)\\s+[${B}]${W}*)`).exec(text.slice(ende));
  if(zusatz&&!SP_KEIN.test(zusatz[1].split(/\s+/).pop()))wer+=" "+zusatz[1];
  return wer[0].toUpperCase()+wer.slice(1);
}
// Zeitangabe eines Satzes: "" (keine), " heute", " am 11.12.", " zeitweise" – oder null, wenn das genannte Datum vorbei ist
function sperrZeit(satz){
  const d=/(?:^|\D)(\d{1,2})\.\s*(?:(\d{1,2})\.|(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember))(?:\s*(20\d\d)(?!\d))?/i.exec(satz);
  const tag=d?+d[1]:0, mon=d?(d[2]?+d[2]:SP_MONAT.indexOf(d[3].toLowerCase())+1):0;
  if(tag>=1&&tag<=31&&mon>=1&&mon<=12){
    if(/\b(?:bis|vom|seit)\s+(?:zum\s+|dem\s+)?(?:\w+,?\s+)?(?:den\s+)?\d{1,2}\.|\bab\s+(?:dem\s+)?\d{1,2}\./i.test(satz))return " zeitweise";   // Zeitraum
    const h=heuteTag(), hz=Date.UTC(+h.slice(0,4),+h.slice(5,7)-1,+h.slice(8));
    const j=+h.slice(0,4);let z=Date.UTC(d[4]?+d[4]:j,mon-1,tag);
    if(!d[4]){                                                            // Datum ohne Jahr: das nächstliegende
      if(hz-z>183*864e5)z=Date.UTC(j+1,mon-1,tag);                        // im Dezember ist „6. Januar“ der kommende …
      else if(z-hz>183*864e5)z=Date.UTC(j-1,mon-1,tag);                   // … im Januar „24. Dezember“ der vergangene
    }
    return z===hz?" heute":z<hz?null:` am ${tag}.${mon}.`;
  }
  return /\bheute\b/i.test(satz)?" heute":SP_ZEITW.test(satz)?" zeitweise":"";
}
function sperren(bad){
  const zeilen=[], da=new Set();let ohne=0;
  const dazu=z=>{const k=(z.wer||z.satz).toLowerCase()+"|"+z.was.toLowerCase();if(!da.has(k)){da.add(k);zeilen.push(z);}};
  for(const t of bad.hinweise||[]){
    let n=0;
    for(const satz of saetze(t)){
      let ab=0, erster=true;
      for(const m of satz.matchAll(SP_WORT)){
        const zeit=sperrZeit(satz), wer=hauptwort(satz.slice(ab,m.index))||(erster?hauptwort(satz.slice(m.index+m[0].length)):"");
        ab=m.index+m[0].length;
        if(zeit===null||(!wer&&!erster)){erster=false;continue;}
        erster=false;n++;
        dazu({wer,was:m[0].replace(/ausser/i,"außer").replace(/^(?:Geschlossen|Gesperrt|Außer|Nicht)/,x=>x.toLowerCase()),zeit,satz});
      }
    }
    if(!n)ohne++;
  }
  for(const z of bad.zu||[])dazu({wer:String(z).split(/\s+mit\s|[,(:]/)[0].trim()||String(z),was:"geschlossen",zeit:"",satz:String(z)});
  return {zeilen,ohne};
}
// Kasten der Hinweise: zugeklappt je Sperrung eine Zeile (höchstens zwei, „+n“ = weitere Sperrungen und Hinweise),
// ohne Sperrung der Anfang des ersten Hinweises; ein Tipp zeigt den ganzen Text der SWM.
function hinweisHtml(bad,s){
  const hin=bad.hinweise||[], zu=bad.zu||[];
  if(!hin.length&&!zu.length)return "";
  const {zeilen,ohne}=sperren(bad), warn=zeilen.length>0;
  const fett=t=>esc(t).replace(new RegExp(ZU_WORT.source,"gi"),x=>"<b>"+x+"</b>");
  let innen, mehr=0;
  if(s.hinAuf)innen=hin.map(t=>({t,zu:ZU_WORT.test(t)})).sort((a,b)=>b.zu-a.zu).map(x=>`<p${x.zu?"":' class="neben"'}>${fett(x.t)}</p>`).join("")+
    (zu.length?`<p class="neben"><b>Derzeit geschlossen:</b> ${esc(zu.join(" · "))}</p>`:"")+`<small>Hinweis der SWM</small>`;
  else if(warn){
    mehr=Math.max(0,zeilen.length-2)+ohne;
    innen=zeilen.slice(0,2).map(z=>`<p class="sp">${z.wer?`${esc(z.wer)} <b>${esc(z.was)}</b>`:`<b>${esc(z.was[0].toUpperCase()+z.was.slice(1))}</b> · ${esc(z.satz)}`}${z.zeit&&z.wer?`<i>${esc(z.zeit)}</i>`:""}</p>`).join("");
  }else{mehr=hin.length-1;innen=`<p class="sp nb">${esc(hin[0])}</p>`;}
  return `<div class="bd-hin${s.hinAuf?" auf":""}${warn?"":" info"}" data-bd="hin" data-k="${esc(bad.k)}" title="${s.hinAuf?"Hinweise einklappen":"Hinweise der SWM ganz zeigen"}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 2.8 19.5h18.4Z"/><path d="M12 10v4.5M12 17.3v.2"/></svg><div>${innen}</div>
    <span class="zs">${mehr>0?"+"+mehr:""}<svg class="pf" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span></div>`;
}

/* ---------- Zeichnen ---------- */
function kachel(bad,b,an,wt,m){
  const info=D.bereiche[b.id], lv=live&&live[b.id], max=lv?lv.max:info.max, name=esc(b.name||info.name);
  const kopf=`<button type="button" class="bd-b${an?" an":""}`, daten=` data-bd="ber" data-k="${esc(bad.k)}" data-id="${esc(b.id)}" aria-pressed="${an}">`;
  if(!lv)return `${kopf} zu"${daten}<span class="n">${name}</span><span class="p">–</span><span class="z">${esc(max)} Plätze</span><span class="bk"></span><span class="v">gerade keine Angabe</span></button>`;
  const grund=lv.z===0?zuGrund(bad,b,wt,m):null;
  if(grund)return `${kopf} zu"${daten}<span class="n">${name}</span><span class="p">geschlossen</span><span class="z">0 von ${max} Plätzen</span><span class="bk"></span><span class="v">${esc(grund)}</span></button>`;
  const pz=lv.z/max*100, ue=ueblich(info,wt,wertMin()), up=ue==null?null:ue/max*100, d=up==null?0:pz-up;
  const wort=Math.abs(d)<2?"wie üblich":(d<0?(d<-8?"deutlich ruhiger":"etwas ruhiger"):(d>8?"deutlich voller":"etwas voller"))+" als üblich";
  return `${kopf}"${daten}<span class="n">${name}</span><span class="p">${Math.round(pz)}<small>%</small></span><span class="z">${lv.z} von ${max} Plätzen belegt</span>
    <span class="bk"><i style="width:${Math.min(100,Math.max(pz,lv.z?2:0)).toFixed(1)}%"></i>${up==null?"":`<u style="left:${Math.min(99,up).toFixed(1)}%"></u>`}</span>
    <span class="v">${up==null?"Vergleich folgt mit den Daten":`<b class="${d>=2?"wa":""}">${wort}</b> (${Math.round(up)} %)`}</span></button>`;
}
// Balken je Stunde. Heute: bis jetzt gemessen, die laufende Stunde hell mit Zahl, danach Prognose (schraffiert); Strich = üblich.
// Anderer Wochentag: nur der Durchschnitt.
function verlaufBalken(o){
  const N=o.hi-o.lo+1, pz=v=>v==null?null:v/o.max*100;
  const std=Math.floor(o.m/60), bars=[];
  for(let i=0;i<N;i++){
    const h=o.lo+i, di=h-D.h0, ue=pz(o.schnitt?.[di]);let v=null, art="";
    if(o.nurSchnitt){v=ue;art="schnitt";}
    else if(h<std){v=pz(o.heute[di]);art="alt";}
    else if(h===std){v=o.jetzt==null?pz(o.heute[di]):pz(o.jetzt);art="jetzt";}
    else if(o.prognose&&o.jetzt!=null&&o.ueJetzt!=null&&!(h*60>=o.schluss)){v=pz(prognose(o.schnitt?.[di],o.max,o.jetzt,o.ueJetzt,(h*60+30-(o.mw??o.m))/60));art="prognose";}
    bars.push({h,v,ue:o.nurSchnitt?null:ue,art});
  }
  return bars;
}
// W, H: Größe der Fläche in Pixeln – der Verlauf füllt, was der Kasten frei lässt (siehe verlaeufe)
function verlaufSvg(o,bars,W,H){
  const N=bars.length, l=32, u=18, ob=8, bb=(W-l-4)/N;
  // Höhe der Achse: so hoch wie der größte Wert (mindestens 10 %), damit die Balken die Fläche nutzen; über dem Balken
  // von jetzt bleiben 17 px für seine Zahl. Hilfslinien bei runden Werten – so viele, dass höchstens vier über null liegen.
  const fl=Math.max(40,H-ob-u), jb=bars.find(b=>b.art==="jetzt"&&b.v!=null), hoch=Math.max(10,jb?Math.max(jb.v,jb.ue||0)/(1-17/fl):0,...bars.flatMap(b=>[b.v,b.ue]).filter(x=>x!=null).map(x=>x/(1-4/fl))),
    schritt=[5,10,20,25,50].find(s=>hoch/s<=4)||50, linien=[], y=v=>ob+fl*(1-v/hoch);
  for(let g=0;g<=hoch+1e-6;g+=schritt)linien.push(g);
  let s=`<svg class="bd-ch" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.titel)}"><defs><pattern id="bd-s${o.nr}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--ac)" opacity=".22"/><rect width="2" height="5" fill="var(--ac)" opacity=".6"/></pattern></defs>`;
  for(const g of linien)s+=`<path d="M${l} ${y(g).toFixed(1)}H${W-4}" stroke="var(--k3)" stroke-width="1"${g?' stroke-dasharray="2 4"':""}/><text x="${l-5}" y="${(y(g)+3.5).toFixed(1)}" text-anchor="end">${g} %</text>`;
  bars.forEach((b,i)=>{
    const x=l+i*bb+2.5, bw=bb-5;
    if(b.v!=null)s+=`<rect x="${x.toFixed(1)}" y="${y(b.v).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1.5,H-u-y(b.v)).toFixed(1)}" rx="3" fill="${b.art==="prognose"?`url(#bd-s${o.nr})`:"var(--ac)"}" opacity="${b.art==="alt"?.55:b.art==="schnitt"?.8:1}"/>`;
    if(b.ue!=null)s+=`<path d="M${(x-1.5).toFixed(1)} ${y(b.ue).toFixed(1)}h${(bw+3).toFixed(1)}" stroke="var(--ink)" stroke-width="1.6" opacity=".8"/>`;
    if(b.art==="jetzt"&&b.v!=null)s+=`<text x="${Math.min(W-16,Math.max(l+14,x+bw/2)).toFixed(1)}" y="${Math.max(9,Math.min(y(b.v),b.ue==null?1e9:y(b.ue))-5).toFixed(1)}" text-anchor="middle" class="jetzt">${Math.round(b.v)} %</text>`;
    if(b.h%2===0)s+=`<text x="${(x+bw/2).toFixed(1)}" y="${H-4}" text-anchor="middle"${b.art==="jetzt"?' class="jetzt"':""}>${b.h}</text>`;
  });
  return s+"</svg>";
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
  else if(zeitenOffen()&&gruppeFuer(bad,ber[0]))pille=`<span class="bd-offen zu">Feiertag · Zeiten bei der SWM</span>`;
  let h=`<section class="box bad" data-k="${esc(bad.k)}"><div class="bd-kopf"><b>${esc(bad.kurz||bad.name)}</b>${pille}</div>${hinweisHtml(bad,s)}`;
  if(ber.length)h+=`<div class="bd-ber${ber.length===1?" eins":""}">${ber.map(b=>kachel(bad,b,b===sel,wt,m)).join("")}</div>`;
  if(sel){
    const info=D.bereiche[sel.id], anz=info.anz||[], lv=live&&live[sel.id], max=lv?lv.max:info.max, [lo,hi]=spanne(bad,sel);
    const tageDa=Array.isArray(info.schnitt)&&anz.some(n=>n>=AB_UEBLICH), tag=tageDa&&s.tag!=null&&s.tag!==wt&&anz[s.tag]>=AB_UEBLICH?s.tag:null;
    const ue=ueblich(info,wt,wertMin()), zeigt=tag??wt, kannPrognose=(anz[wt]||0)>=AB_PROGNOSE, name=sel.name||info.name;
    const vo=tag!=null?{nr,lo,hi,max,m,nurSchnitt:true,schnitt:info.schnitt[tag],titel:`${name}: üblich am ${TGL[tag]}`}
      :{nr,lo,hi,max,m,heute:heuteReihe(sel.id),schnitt:ue==null?null:info.schnitt[wt],jetzt:lv?lv.z:null,ueJetzt:ue,mw:wertMin(),prognose:kannPrognose,schluss:sonderHeute()?.bis,titel:`${name}: Verlauf heute`};
    const v={bars:verlaufBalken(vo)};plan[bad.k]={o:vo,bars:v.bars};
    h+=`<div class="bd-ck"><span class="h3">${tag!=null?"Üblich am "+TGL[tag]:ue==null?"Heute":"Heute und üblich"}${ber.length>1?` <small>${esc(name)}</small>`:""}</span>`+
      (tageDa?`<span class="bd-tg">${TG.map((t,i)=>`<button type="button" data-bd="tag" data-k="${esc(bad.k)}" data-t="${i}" class="${i===zeigt?"an":""}"${i===wt||anz[i]>=AB_UEBLICH?"":" disabled"}>${t}</button>`).join("")}</span>`:"")+`</div><div class="bd-chw" data-k="${esc(bad.k)}"></div>`;
    if(tag!=null){
      const r=v.bars.filter(b=>b.v!=null), sp=r.length?r.reduce((a,b)=>b.v>a.v?b:a):null;
      h+=`<div class="bd-pr">${sp?`${TGS[tag]} am vollsten um <b>${sp.h} Uhr</b> (${Math.round(sp.v)} %) · `:""}Durchschnitt aus ${anz[tag]} ${TGL[tag]}en</div>`;
    }else if(ue!=null){
      const fut=v.bars.filter(b=>b.art==="prognose"&&b.v!=null).slice(0,2), r=v.bars.filter(b=>b.ue!=null), sp=r.length?r.reduce((a,b)=>b.ue>a.ue?b:a):null;
      const ruh=kannPrognose?ruhigste(bad,sel,v.bars,wt,m,lv):null;
      h+=`<div class="bd-pr"><span class="lg"><i class="g"></i>gemessen</span>${kannPrognose?'<span class="lg"><i class="p"></i>Prognose</span>':""}<span class="lg"><i class="s"></i>üblich</span><br>`+
        (fut.length?"Prognose: "+fut.map((b,i)=>i?`${b.h} Uhr ≈ ${Math.round(b.v)} %`:`<b>${b.h} Uhr ≈ ${Math.round(b.v)} %</b>`).join(" · ")+" · ":kannPrognose?"":`Prognose ab ${AB_PROGNOSE} ${TGL[wt]}en (bisher ${esc(anz[wt])}) · `)+
        (sp?`${TGS[wt]} am vollsten um ${sp.h} Uhr`:"")+
        (ruh?`<br><span class="bd-ruh">Am ruhigsten heute: <b>${ruh.jetzt?"jetzt":`${ruh.von}–${ruh.bis} Uhr`}</b> (${ruh.jetzt?"":"≈ "}${ruh.p} %)</span>`:"")+`</div>`;
    }else{
      const seit=/^\d{4}-\d{2}-\d{2}$/.test(D.seit||"")?(D.seit===heuteTag()?"heute":+D.seit.slice(8)+"."+ +D.seit.slice(5,7)+"."):"";
      h+=`<div class="bd-samm"><b>Durchschnitt nach ${AB_UEBLICH} Wochen, Prognose nach ${AB_PROGNOSE}</b>${seit?" · gesammelt seit "+seit:""}</div>`;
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
  const sec=document.querySelector('section[data-teil="baeder"]');if(!sec)return;
  if(!gebunden){gebunden=true;sec.addEventListener("click",klick);}
  const e=einst(), baeder=gewaehlt(), auf=!!D&&(wahlAuf||!baeder.length);
  const st=$("#bd-stand");
  if(st)st.textContent=!D?(dLaeuft?"Daten werden geladen …":"Daten noch nicht da – sie kommen mit dem nächsten Abgleich"):
    !baeder.length?"Auslastung · Öffnungszeiten · Hinweise · Quelle: swm.de":live?`Stand ${fmtT(liveZeit)} · Auslastung alle 15 min · Quelle: swm.de`:"Auslastung gerade nicht bekannt · Quelle: swm.de";
  const wk=$("#bd-wahl-k");if(wk){wk.hidden=!D||!baeder.length;wk.setAttribute("aria-expanded",auf?"true":"false");}
  const wb=$("#bd-wahl");if(wb){wb.hidden=!auf;const w=auf?wahlHtml(e):"";if(w!==letzteWahl){letzteWahl=w;wb.innerHTML=w;}}
  sec.classList.toggle("wahl-auf",auf);sec.classList.toggle("viele",baeder.length>2);
  for(const k of Object.keys(plan))delete plan[k];
  const html=D?baeder.map(badHtml).join(""):"";
  if(html!==letztes){
    letztes=html;
    const roll={};sec.querySelectorAll(".bad").forEach(x=>{roll[x.dataset.k]=x.scrollTop;x.remove();});
    sec.insertAdjacentHTML("beforeend",html);
    sec.querySelectorAll(".bad").forEach(x=>{if(roll[x.dataset.k])x.scrollTop=roll[x.dataset.k];});
  }
  verlaeufe(sec);
}
// Verläufe in ihre Flächen zeichnen – so groß, wie sie gerade sind: An der Wand bekommt der Verlauf, was der Kasten frei
// lässt (weniger, wenn die Hinweise aufgeklappt sind), am Handy eine feste Höhe. Neu gezeichnet wird nur bei Änderung.
function verlaeufe(sec){
  sec.querySelectorAll(".bd-chw").forEach(x=>{
    const p=plan[x.dataset.k], w=Math.round(x.clientWidth), h=Math.round(x.clientHeight);
    if(!p||w<140||h<70)return;
    const s=verlaufSvg(p.o,p.bars,w,h);
    if(x._bild!==s){x._bild=s;x.innerHTML=s;}
  });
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
  }
  else if(art==="ber"){e.ber[k]=t.dataset.id;store.set("baeder",e);s.tag=null;}
  else if(art==="tag")s.tag=+t.dataset.t;
  else if(art==="hin")s.hinAuf=!s.hinAuf;
  zeichnen();
}

/* ---------- Takt ---------- */
// Aufruf beim Öffnen der Seite bzw. beim Umschalten auf „Bäder“ (app/seiten.js auslAuf)
window.baederAuf=()=>{
  for(const k of Object.keys(sicht))sicht[k].tag=null;   // wieder „heute“
  wahlAuf=false;jetztSetzen();zeichnen();
  datenLaden().then(zeichnen);
};
// solange der Teil zu sehen ist: jede Minute neu zeichnen (Uhrzeit, „geöffnet“), alle 5 min die Daten neu lesen
setInterval(()=>{
  try{
    if(document.hidden||!teilOffen("baeder"))return;
    jetztSetzen();zeichnen();
    if(navigator.onLine!==false)datenLaden().then(zeichnen);
  }catch{}
},60e3);
// andere Fenstergröße (Gerät gedreht): Die Verläufe passen sich ihrer Fläche an
addEventListener("resize",()=>{try{if(teilOffen("baeder")&&!document.hidden)zeichnen();}catch{}});
})();
