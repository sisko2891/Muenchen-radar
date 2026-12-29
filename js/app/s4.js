// ---------- js/app.js, Teil „s4“: S4 – Abfahrten und Störungen (MVG) ----------
/* ---------- Abfahrten ---------- */
let deps=[], depsRoh=[], depsOk=0;
// Fehlt der MVG die Echtzeit einer S4, nimmt die Anzeige den Stand der DB (vom S4-Zähler alle 5 min geholt, höchstens 12 min
// alt): Abfahrt, gestrichen, geänderter Laufweg ohne Marienplatz, Grund. Die MVG bleibt Hauptquelle (ihre Streichung gilt).
let dbJ=null, dbJHol=0;
const LOK=new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin",year:"2-digit",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const lokKey=ms=>{const t=Object.fromEntries(LOK.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return t.year+t.month+t.day+t.hour+t.minute;};   // wie im Zähler: JJMMTTHHMM
function mitDb(d){
  if(d.realtime!==false||d.cancelled||WEST.test(d.destination||"")||!dbJ||!Number.isFinite(dbJ.z)||Date.now()-dbJ.z>12*60000)return d;   // nur Richtung Innenstadt (wie der Zähler)
  const p=d.plannedDepartureTime;if(!Number.isFinite(p))return d;
  const k=lokKey(p);
  if(lokKey(p-3600000)===k||lokKey(p+3600000)===k)return d;   // Herbst: die Uhrzeit gibt es zweimal – nicht zuzuordnen
  const e=dbJ.k&&typeof dbJ.k==="object"?dbJ.k[k]:null;
  if(!e||typeof e!=="object"||e.zwei)return d;   // zwei Fahrten zur selben Minute: unklar, welche die MVG meint
  const x={...d,db:true};let neu=false;
  if(e.aus){x.cancelled=true;neu=true;}
  else if(Number.isFinite(e.d)&&e.d>=0&&e.d<=6*3600000){x.realtimeDepartureTime=p+e.d;x.delayInMinutes=Math.round(e.d/60000);x.realtime=true;neu=true;}
  if(e.kurz&&!e.aus&&typeof e.bis==="string"&&KURZ.test(e.bis.replace(/Berg am Laim/gi,""))){x.dbKurz=true;x.dbBis=e.bis;neu=true;}
  if(!neu)return d;
  if(Array.isArray(e.g)&&e.g.length&&!(Array.isArray(d.infos)&&d.infos.length))x.infos=e.g.slice(0,2).map(m=>({message:String(m)}));
  return x;
}
// Fällt die MVG länger als 3 min aus: Abfahrten aus dem Soll-Fahrplan (data/s4-soll.json, dieselbe Datei wie für den Zähler), überall
// als „laut Fahrplan“ gekennzeichnet; Verspätung und Ausfall kommen dann von der DB (mitDb), solange der Zähler sie kennt.
let depsSoll=false, sollPlan=null, sollHol=0;
async function sollLaden(){
  if(Array.isArray(sollPlan?.tage?.[berlinDay()])||Date.now()-sollHol<60000)return;
  sollHol=Date.now();
  try{const d=await getJSON("data/s4-soll.json");if(d&&d.tage&&typeof d.tage==="object"&&Array.isArray(d.ziele))sollPlan=d;}catch{}
}
// Fahrten der nächsten 4 h (und der letzten 35 min – die DB kann sie noch verspätet melden) in der Form der MVG; null: Fahrplan fehlt oder abgelaufen
function sollZuege(){
  const now=Date.now(), p=sollPlan;if(!Array.isArray(p?.tage?.[berlinDay()]))return null;
  return Object.values(p.tage).filter(Array.isArray).flat().filter(x=>Array.isArray(x)&&Number.isFinite(x[0])&&typeof p.ziele[x[1]]==="string")
    .map(([m,z])=>({label:"S4",transportType:"SBAHN",plannedDepartureTime:m*60000,destination:p.ziele[z],realtime:false,delayInMinutes:0,cancelled:false,infos:[],soll:true}))
    .filter(d=>d.plannedDepartureTime>now-35*60000&&d.plannedDepartureTime<now+4*3600000);
}
const sollStempel=()=>setzT("#dep-stamp",`MVG nicht erreichbar (${depsFehler}) · Zeiten laut Fahrplan, ${deps.some(d=>d.db)?"Echtzeit von der DB":"ohne Echtzeit"}`);
const mitDbS=d=>{try{return mitDb(d);}catch{return d;}};
// Fahrten ohne Echtzeit liefert die MVG nur bis zur Planzeit. Meldet die DB für so eine Fahrt eine spätere Abfahrt, bleibt
// sie aus dem zuletzt gesehenen Eintrag der MVG stehen, bis sie laut DB abgefahren ist (sonst verschwände gerade die verspätete S4).
const depsMerk=new Map();   // Planzeit -> letzter Eintrag der MVG (nur Richtung Innenstadt, ohne Echtzeit)
function depsNeu(){
  // nur Fahrten Richtung Innenstadt: eine Fahrt nach Westen mit derselben Planminute darf den gemerkten Eintrag nicht löschen
  const now=Date.now(), ost=depsRoh.filter(d=>!WEST.test(d.destination||"")), da=new Set(ost.map(d=>d.plannedDepartureTime));
  for(const d of ost){if(d.soll)continue;if(d.realtime===false&&!d.cancelled)depsMerk.set(d.plannedDepartureTime,d);else depsMerk.delete(d.plannedDepartureTime);}
  for(const p of [...depsMerk.keys()])if(p<now-35*60000||p>now+4*3600000)depsMerk.delete(p);
  const nach=[...depsMerk.values()].filter(d=>!da.has(d.plannedDepartureTime)&&d.plannedDepartureTime<=now).map(mitDbS)
    .filter(x=>x.db&&x.realtime&&!x.cancelled&&x.realtimeDepartureTime>now-30000);
  deps=[...depsRoh.map(mitDbS),...nach].sort((a,b)=>depT(a)-depT(b));
}
// Stand der DB inzwischen älter als 12 min (etwa während einer Störung der MVG): beim Zeichnen wieder nur die MVG
function dbVeraltet(){if(dbJ&&!(Date.now()-dbJ.z<=12*60000)&&deps.some(d=>d.db))depsNeu();}
async function dbJetzt(){
  // nur nötig, wenn eine der nächsten S4 Richtung Innenstadt ohne Echtzeit der MVG ist – auch eine, die die MVG nach ihrer Planzeit
  // nicht mehr liefert (depsMerk: die DB kann sie später noch verspätet melden); höchstens alle 2 min
  const brauch=depsMerk.size>0||depsRoh.some(d=>d.realtime===false&&!d.cancelled&&!WEST.test(d.destination)&&depT(d)>Date.now()-30000&&depT(d)<Date.now()+3*3600000);
  if(!brauch||Date.now()-dbJHol<2*60000)return;
  dbJHol=Date.now();
  try{const url=await datenAdresse();if(!url)return;
    const r=await fetchT(`${url}/s4/db`,{cache:"no-store"});if(!r.ok)return;
    const j=await r.json();
    if(j&&typeof j==="object"&&j.k&&typeof j.k==="object"&&!Array.isArray(j.k)){dbJ=j;depsNeu();renderDeps(depsSoll);if(depsSoll)sollStempel();nightRefresh();}
  }catch{}
}
// Fährt der Zug bis mindestens Marienplatz? Ziele davor heißen: der Zug endet vor der Stammstrecke oder mittendrin
// (so sieht es bei Bauarbeiten und Sperrungen aus, z. B. „Pasing“ statt „Ebersberg“)
const KURZ=/Leienfels|Pasing|\bLaim\b|Hirschgarten|Donnersbergerbr|Hackerbr|Hauptbahnhof|\bHbf\b|Karlsplatz|Stachus|Heimeranplatz/i;
// Oft bleibt das Ziel das ursprüngliche (z. B. „Haar“) und nur ein Hinweis sagt „Fährt nur bis Pasing“ – gleiche Regel wie im Zähler
const kurzHinweis=t=>/\b(nur bis|endet|wendet)\b/i.test(t)&&KURZ.test(String(t).replace(/Berg am Laim/gi,""));
const hinweisKurz=d=>(Array.isArray(d.infos)?d.infos:[]).map(i=>String(i?.message??"")).find(kurzHinweis)||"";
const zielKurz=d=>!/Berg am Laim/i.test(d.destination)&&KURZ.test(d.destination);
const endetVorher=d=>!!d.sev||zielKurz(d)||!!hinweisKurz(d)||!!d.dbKurz;
const kurzEnde=d=>zielKurz(d)?d.destination:hinweisKurz(d)?((hinweisKurz(d).replace(/Berg am Laim/gi,"").match(KURZ)||[d.destination])[0])
  :d.dbKurz&&d.dbBis?d.dbBis:d.destination;   // wo der Zug tatsächlich endet
const depT=d=>d.realtimeDepartureTime||d.plannedDepartureTime;
const depsFrisch=()=>depsOk>0&&Date.now()-depsOk<180000;   // auch eine leere Liste ist ein frischer Stand („Keine S4 in Sicht“)
const zuegeJetzt=()=>depsFrisch()||depsSoll?stadtZuege():[];   // von der MVG oder, wenn sie ausfällt, laut Fahrplan
const stadtZuege=()=>deps.filter(d=>!WEST.test(d.destination)&&depT(d)>Date.now()-30000);
// eindeutige Sperr-Formulierungen in Störungsmeldungen (allgemeine Hinweise wie „Umleitungen möglich“ zählen nicht)
const SPERR=/gesperrt|Sperrung|kein(?:e|en)? (?:S-Bahn-?|Zug)?[Vv]erkehr|[Vv]erkehr (?:ist |wurde )?eingestellt|unterbrochen|nicht befahrbar/i;
// … außer die Meldung sagt selbst, dass die Sperrung vorbei ist
const FREI=/aufgehoben|wieder (?:frei|befahrbar|freigegeben|aufgenommen)|nicht mehr gesperrt|Sperrung(?:en)? (?:ist |sind |wurde |wurden )?beendet/i;
// Hinweis für den Abfahrtskasten: rot, wenn die nächste S4 nicht bis Marienplatz fährt oder die Stammstrecke gesperrt ist;
// gelb, wenn erst spätere Züge vorher enden oder eine Störung auf der Stammstrecke gemeldet ist
function depAlarm(){
  const zuege=zuegeJetzt();
  const fahr=zuege.filter(d=>!d.cancelled), erster=fahr[0];
  const wo=d=>d.sev?"Ersatzverkehr statt S-Bahn":`Endstation: ${kurzEnde(d)}`;
  const wann=d=>(dayKey(new Date(depT(d)).toISOString())===berlinDay()?"":fmtD(depT(d))+" ")+fmtT(depT(d));
  if(zuege.length&&zuege.slice(0,3).every(d=>d.cancelled))return {l:"rot",t:"S4 fällt aus",s:"Die nächsten Züge Richtung Innenstadt entfallen."};
  if(erster&&endetVorher(erster)){
    const durch=fahr.find(d=>!endetVorher(d)), alle=!fahr.slice(0,3).some(d=>!endetVorher(d));
    return {l:"rot",t:alle?"S4 fährt nicht bis Marienplatz":"Nächste S4 fährt nicht bis Marienplatz",s:wo(erster)+(durch?` · wieder durchgehend ab ${wann(durch)}`:"")};
  }
  const inc=msgsAkt().filter(m=>isS4(m)&&m.type==="INCIDENT"&&isNow(m)&&stammRelevant(m));
  const zu=inc.find(m=>SPERR.test(plain(m))&&!FREI.test(plain(m)));
  if(zu)return {l:"rot",t:"Stammstrecke gesperrt",s:zu.title};
  const spaeter=fahr.slice(0,3).find(d=>endetVorher(d));
  if(spaeter)return {l:"gelb",t:`Ab ${wann(spaeter)} nicht mehr bis Marienplatz`,s:wo(spaeter)};
  if(inc.length)return {l:"gelb",t:"Störung auf der Stammstrecke",s:inc[0].title};
  return null;
}
// Pünktlichkeit neben der Überschrift und Hinweis/rote Markierung des Kastens
function showDepStatus(){
  const p=$("#dep-punkt"), z=zuegeJetzt().slice(0,6);
  if(p)p.hidden=!z.length;
  if(p&&z.length){
    const cx=z.filter(d=>d.cancelled).length, late=Math.max(0,...z.map(d=>d.cancelled?0:d.delayInMinutes||0));
    const echt=z.some(d=>d.realtime&&!d.cancelled);   // liefert die MVG gerade Echtzeitdaten? Sonst wäre „pünktlich“ nur geraten
    p.className="punkt "+(cx?"bad":late>=5?"warn":echt?"ok":"");
    const nurDb=echt&&!z.some(d=>d.realtime&&!d.cancelled&&!d.db);   // Echtzeit gerade nur von der DB
    p.lastElementChild.textContent=cx?`${cx} ${cx===1?"Ausfall":"Ausfälle"}${late>=3?` · bis +${late} min`:""}`:late>=3?`bis +${late} min`:echt?(nurDb?"pünktlich · DB":"pünktlich"):"laut Fahrplan";
  }
  // Hinweis oben im Kasten: Stammstrecke/Endstation (depAlarm), sonst dieselbe Störung, die die Übersicht meldet (s4Stoerung:
  // Meldung zur S4 auf dem Abschnitt, Ausfälle, große Verspätungen) – wer auf „S4 gestört“ tippt, sieht sie hier wieder
  let a=depAlarm();const el=$("#dep-alarm");
  if(!a){const st=s4Stoerung(zuegeJetzt(),msgsAkt(),null);
    if(st)a={l:st.meldung||st.aus?"rot":"gelb",t:st.meldung?"Störung: "+st.grund:st.grund,s:st.text!==st.grund?st.text:""};}
  document.querySelector(".board-deps")?.classList.toggle("alarm",a?.l==="rot");
  if(p&&a?.l==="rot")p.classList.remove("ok");   // roter Hinweis darunter: „pünktlich“ bleibt stehen, aber nicht grün
  if(el){el.hidden=!a;
    if(a){el.className="dep-alarm"+(a.l==="gelb"?" gelb":"");el.innerHTML=`<span>${esc(a.t)}${a.s?`<small>${esc(a.s)}</small>`:""}</span>`;}}
  if(uebBereit)uebersichtZeigen();   // Fokus und Zeitleiste der Übersicht zeigen dieselben Züge und Hinweise
}
async function depsHolen(){
  // nur vollständige Einträge (Linie und Abfahrtszeit) – ein lückenhafter Eintrag stünde sonst als „NaN min“ da
  const roh=await getJSON(`${MVG}/departures?globalId=${AUBING}&limit=40&transportTypes=SBAHN`);
  if(!Array.isArray(roh))throw new Error("unerwartete Antwort");
  return roh.filter(d=>d&&d.label==="S4"&&Number.isFinite(d.realtimeDepartureTime||d.plannedDepartureTime))
    .map(d=>({...d,destination:String(d.destination??""),infos:(Array.isArray(d.infos)?d.infos:[]).filter(i=>i&&typeof i==="object")}));
}
// Einzelne Server der MVG liefern zeitweise Listen mit einem Loch: Nach der nächsten S4 folgt gleich die erste nach Mitternacht.
// Laut Plan fährt tagsüber mindestens alle 45 min eine; fehlt über eine Stunde lang jede, stimmt die Liste vermutlich nicht.
const depsLoch=l=>{const now=Date.now(),t=[now,...l.map(depT).filter(x=>x>now)].sort((a,b)=>a-b);
  return t.some((x,i)=>i>0&&x-t[i-1]>3600000&&+fmtT(t[i-1]).slice(0,2)>=5);};   // nachts (bis 5 Uhr) ruht die S4
async function loadDeps(){
  try{
    // mit Loch: sofort noch einmal holen (meist antwortet dann ein anderer Server), höchstens zweimal. Zeigen alle das Loch,
    // gilt es – und solange es bleibt, genügt wieder ein Abruf
    let l=await depsHolen();
    for(let n=0;n<2&&depsLoch(l)&&!depsLoch(depsRoh);n++)l=await depsHolen();
    depsRoh=l;depsSoll=false;depsNeu();
    depsOk=Date.now();dsLive("abfahrten",true);
    nightRefresh();
    renderDeps();
    dbJetzt();busPruefen();   // gestört: Bus-Alternative holen
    setzT("#dep-stamp","Stand "+fmtT(Date.now())+" · aktualisiert alle 30 s");
  }catch(e){
    dsLive("abfahrten",false,e);
    // kurzer Aussetzer: die letzten Abfahrten (höchstens 3 min alt) weiter anzeigen, abgefahrene Züge ausblenden
    // (lässt sich der letzte Stand nicht zeichnen, etwa wegen einer unerwarteten Form der Antwort: lieber die klare Meldung als ein stehengebliebener Stand)
    let alt=false;
    if(!depsSoll&&deps.length&&Date.now()-depsOk<180000){try{renderDeps(true);alt=true;setzT("#dep-stamp","Stand "+fmtT(depsOk)+" · Verbindung gestört, neuer Versuch läuft");}catch{}}
    if(!alt&&Date.now()-depsOk>=180000){
      await sollLaden();const l=Date.now()-depsOk>=180000?sollZuege():null;   // inzwischen kann ein anderer Abruf geklappt haben
      if(l){depsFehler=errTxt(e);depsSoll=true;depsRoh=l;depsNeu();
        try{renderDeps(true);nightRefresh();sollStempel();alt=true;}catch{depsSoll=false;}
        dbJetzt();}
      else depsSoll=false;
      if(Date.now()-depsOk<180000)return;
    }
    if(!alt){depsFehler=errTxt(e);const box=$("#deps");if(box)box.innerHTML=`<div class="empty">Abfahrten gerade nicht abrufbar (${esc(depsFehler)}). Neuer Versuch in 30 s.</div>`;showDepStatus();
      setzT("#dep-stamp",(depsOk?"Stand "+fmtT(depsOk)+" · ":"")+"Verbindung gestört");}
  }
}
let depsFehler="";   // letzter Abruffehler (für den Fokus der Übersicht)
const DEP_N=4;   // so viele Fahrten Richtung Innenstadt zeigt die Seite „S4“
function renderDeps(alt){
  dbVeraltet();
  const now=Date.now(), box=$("#deps");if(!box){showDepStatus();return;}
  if(!alt)depsFehler="";
  const list=stadtZuege().slice(0,DEP_N);   // wie Kopf und Übersicht: ab 30 s nach der Abfahrt nicht mehr
  box.innerHTML=list.length?list.map(d=>{
    const t=d.realtimeDepartureTime||d.plannedDepartureTime;
    const m=Math.max(0,Math.round((t-now)/60000));
    const q=d.db?" · DB":"";   // Zeit von der Deutschen Bahn (die MVG hat keine Echtzeit)
    const delay=d.delayInMinutes>0?`<small class="late">+${Math.round(d.delayInMinutes)} · plan ${fmtT(d.plannedDepartureTime)}${q}</small>`:`<small>${fmtT(t)}${q}</small>`;
    const info=[...(d.infos||[]).map(i=>i.message),d.sev?"Ersatzverkehr":""].filter(Boolean).join(" · ");
    const kurz=endetVorher(d)&&!d.cancelled;   // endet vor Marienplatz: Zeile rot markieren
    const sub=[d.db&&d.cancelled?"gestrichen laut DB":"",kurz&&!d.sev?(d.dbKurz&&!zielKurz(d)&&!hinweisKurz(d)?`laut DB nur bis ${d.dbBis}`:"nicht bis Marienplatz"):"",info,!info&&d.platform?"Gl. "+d.platform:"",d.soll&&!d.realtime&&!d.cancelled?"laut Fahrplan":""].filter(Boolean).join(" · ");
    return `<div class="dep ${kurz?"kurz":""}"><span><span class="line ${/^[A-Z_]+$/.test(d.transportType)?d.transportType:""} l-${esc(d.label)}">${esc(d.label)}</span></span>
      <span class="dest">${esc(d.destination)}<small>${esc(sub)}</small></span>
      <span class="min ${d.cancelled?"cxl":d.delayInMinutes>0?"late":""}">${d.cancelled?"fällt aus":m===0?"jetzt":m+'<span class="mu"> min</span>'}${d.cancelled?`<small>${fmtT(d.plannedDepartureTime||t)}${q}</small>`:delay}</span></div>`;   // „min“ eigens: klein neben der großen Zahl · Ausfall: welche Fahrt (Planzeit)
  }).join(""):`<div class="empty">Keine Abfahrten in dieser Auswahl.</div>`;
  showDepStatus();
}
loadDeps();
let depTick=0;
setInterval(()=>{depTick++;const night=nachtAktiv();if(!document.hidden&&(!night||depTick%4===0))loadDeps();},30000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadDeps();});

/* ---------- Störungen ---------- */
let msgs=[], msgFilter={now:!!store.get("msgFilter",{}).now};
const isS4=m=>(m.lines||[]).some(l=>l.label==="S4");
// S4-Abschnitt Aubing–Marienplatz vs. Außenäste
const SEG=/Aubing|Leienfelsstra|Pasing|Laim|Hirschgarten|Donnersbergerbr|Hackerbr|Hauptbahnhof|Karlsplatz|Stachus|Marienplatz|Stammstrecke|Westkreuz/i;
const OUTER=/Puchheim|Eichenau|F[üu]rstenfeldbruck|Buchenau|Sch[öo]ngeising|Grafrath|T[üu]rkenfeld|Geltendorf|Isartor|Rosenheimer Platz|Ostbahnhof|Leuchtenbergring|Berg am Laim|Trudering|Gronsdorf|Haar|Vaterstetten|Baldham|Zorneding|Eglharting|Kirchseeon|Grafing|Ebersberg/i;
const plain=m=>m.title+" "+String(m.description||"").replace(/<[^<>]+>/g," ");
// „Berg am Laim“ und „Neuaubing“ enthalten die Namen „Laim“ bzw. „Aubing“, liegen aber nicht auf dem Abschnitt
const ohneOst=s=>String(s).replace(/Berg am Laim|Neuaubing/gi," ");
// betrifft Aubing–Marienplatz: Station im Abschnitt genannt, oder Störung ohne Ortsangabe
const onSeg=m=>SEG.test(ohneOst(plain(m)))||(m.type==="INCIDENT"&&!OUTER.test(plain(m)));
const isU=m=>(m.lines||[]).some(l=>l.transportType==="UBAHN");
const isNow=m=>{const n=Date.now();const d=m.incidentDurations?.length?m.incidentDurations:[{from:m.validFrom,to:m.validTo}];return d.some(x=>x.from<=n&&n<=(x.to||Infinity));};
const lineSet=m=>[...new Set((m.lines||[]).map(l=>l.label))];
const types=m=>new Set((m.lines||[]).map(l=>l.transportType));
function stammRelevant(m){
  if(!types(m).has("SBAHN"))return false;
  const sLines=lineSet(m).filter(l=>/^S\d/.test(l));
  return STAMM.test(ohneOst(m.title))||(sLines.length>=4&&m.type==="INCIDENT");
}
// kurzer Zeitraum für die einzeilige Liste, z. B. „13.–16.11.“, „bis 30.06.28“
function kurzZeitraum(sp,now){
  if(!sp?.from)return "";
  // Tag/Monat/Jahr in München (nicht in der Zeitzone des Geräts)
  const tz=ms=>new Date(ms).toLocaleDateString("sv-SE",{timeZone:"Europe/Berlin"}), y=+tz(Date.now()).slice(0,4);
  const p=ms=>{const t=tz(ms);return {d:t.slice(8,10),m:t.slice(5,7),y:+t.slice(0,4)};};
  const a=p(sp.from), b=sp.to?p(sp.to):null, yy=x=>x.y!==y?String(x.y).slice(2):"";
  const ds=x=>`${x.d}.${x.m}.${yy(x)}`;
  if(!b)return ds(a);
  if(now)return "bis "+ds(b);
  if(a.d===b.d&&a.m===b.m&&a.y===b.y)return ds(a);
  if(a.m===b.m&&a.y===b.y)return `${a.d}.–${ds(b)}`;
  return `${ds(a)}–${ds(b)}`;
}
function msgHTML(m,offen){
  const now=isNow(m);
  const span=(m.incidentDurations?.[0])||{from:m.validFrom,to:m.validTo};
  const when=span.to?`${fmtD(span.from)} ${fmtT(span.from)} – ${fmtD(span.to)} ${fmtT(span.to)}`:"";
  const links=(m.links||[]).map(l=>`<a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">${esc(l.text)}</a>`).join(" · ");
  return `<details class="msg" data-k="${esc(m.title)}"${offen&&offen.has(m.title)?" open":""}><summary><span class="mtags">${now?'<span class="tag now">jetzt</span>':'<span class="tag plan">geplant</span>'}${isU(m)?[...new Set(m.lines.filter(l=>l.transportType==="UBAHN").map(l=>l.label))].map(l=>`<span class="tag">${esc(l)}</span>`).join(""):stammRelevant(m)?'<span class="tag">Stamm</span>':""}</span><span class="mwhen">${esc(kurzZeitraum(span,now))}</span><span class="mt">${esc(m.title)}</span></summary>
    <div class="body"><div class="muted">${esc(when)}</div>${sauber(m.description)}${links?`<p>${links}</p>`:""}</div></details>`;
}
let msgsOk=0, msgsPlan=[], msgsPlanOk=0, msgsPlanVers=0;
// Meldungen für Hinweise und Störungslage: nach 10 min ohne Abruf zählen sie nicht mehr (die Liste zeigt sie weiter)
const msgsAkt=()=>Date.now()-msgsOk<10*60000?msgs:[];
// lückenhafte Einträge auslassen bzw. auffüllen, damit eine einzelne kaputte Meldung nicht alle anderen verschluckt
const nurObj=a=>Array.isArray(a)?a.filter(x=>x&&typeof x==="object"):[];
const msgNorm=a=>a.filter(m=>m&&typeof m==="object").map(m=>({...m,title:String(m.title??""),description:String(m.description??""),lines:nurObj(m.lines),incidentDurations:nurObj(m.incidentDurations),links:nurObj(m.links)}));
// Die volle Liste der MVG ist rund 260 KB groß (ungepackt) und fast nur fremde Linien: Laufende Störungen (für den Hinweis im
// Abfahrtskasten und die U-Bahn-Liste) filtert die MVG selbst (wenige KB) und kommen weiter alle 2 min; geplante Änderungen
// (SCHEDULE_CHANGE, Tage vorher veröffentlicht) holt die Seite nur alle 30 min mit der vollen Liste – nach einem Fehlschlag frühestens
// 10 min später erneut, und erst nach den laufenden Störungen (die große Liste hält diese sonst bis zu 20 s auf). Abgelaufene
// geplante Meldungen fallen beim Zusammenführen weg.
const msgOffen=m=>{const n=Date.now(), d=m.incidentDurations.length?m.incidentDurations:[{to:m.validTo}];return d.some(x=>!x.to||x.to>=n);};
async function loadMsgs(){
  try{
    const neu=await getJSON(`${MVG}/messages?messageTypes=INCIDENT`);if(!Array.isArray(neu))throw new Error("unerwartete Antwort");
    const inc=msgNorm(neu).filter(m=>m.type==="INCIDENT");   // falls die MVG den Filter einmal nicht beachtet: nichts doppelt
    msgs=[...inc,...msgsPlan.filter(msgOffen)];msgsOk=Date.now();dsLive("meldungen",true);renderMsgs();
    const jetzt=Date.now();
    if(jetzt-msgsPlanOk>=29*60000&&jetzt-msgsPlanVers>=10*60000){msgsPlanVers=jetzt;
      try{const alle=await getJSON(`${MVG}/messages`);
        if(Array.isArray(alle)){msgsPlan=msgNorm(alle).filter(m=>m.type!=="INCIDENT");msgsPlanOk=Date.now();msgs=[...inc,...msgsPlan.filter(msgOffen)];renderMsgs();}}catch{}}
  }
  catch(e){
    dsLive("meldungen",false,e);
    // Aussetzer: vorhandene Meldungen stehen lassen; nach 10 min ohne Daten zählen sie nicht mehr für den Hinweis im Abfahrtskasten
    if(!msgs.length){for(const el of [$("#msgs"),$("#umsgs")])if(el)el.innerHTML=`<div class="empty">Störungsmeldungen nicht abrufbar (${esc(errTxt(e))}).</div>`;msgsHtml="";}
    showDepStatus();
  }
}
// Meldungstexte der MVG enthalten HTML. Übernommen werden nur ausdrücklich erlaubte Bausteine (Positivliste), neu aufgebaut
// ohne jedes Attribut außer geprüften http(s)-Links; alles andere wird zu reinem Text bzw. entfällt.
const SAN_OK=new Set(["A","B","STRONG","I","EM","U","P","BR","UL","OL","LI","DIV","SPAN","H3","H4","H5","H6","SMALL","SUB","SUP","TABLE","THEAD","TBODY","TR","TD","TH"]);
const SAN_WEG=new Set(["SCRIPT","STYLE","TEMPLATE","NOSCRIPT","IFRAME","OBJECT","EMBED","TITLE","TEXTAREA","SELECT","HEAD"]);
function sanKopie(src,dst){for(const n of src.childNodes){
  if(n.nodeType===3){dst.appendChild(document.createTextNode(n.data));continue;}
  if(n.nodeType!==1||n.namespaceURI!=="http://www.w3.org/1999/xhtml"||SAN_WEG.has(n.tagName))continue;
  if(!SAN_OK.has(n.tagName)){sanKopie(n,dst);continue;}
  const e=document.createElement(n.tagName);
  if(n.tagName==="A"){const h=n.getAttribute("href")||"";if(/^https?:\/\//i.test(h)){e.setAttribute("href",h);e.setAttribute("target","_blank");e.setAttribute("rel","noopener noreferrer");}}
  sanKopie(n,e);dst.appendChild(e);}}
function sanitize(html){const t=document.createElement("template");t.innerHTML=String(html??"");const out=document.createElement("div");sanKopie(t.content,out);return out.innerHTML;}
// bereinigt wird nur, was auch angezeigt wird (etwa zehn von über zweihundert Meldungen), und je Text nur einmal
const sauberMerk=new Map();
function sauber(html){const h=String(html??"");let c=sauberMerk.get(h);if(c==null){if(sauberMerk.size>300)sauberMerk.clear();c=sanitize(h);sauberMerk.set(h,c);}return c;}
function renderMsgs(){
  document.querySelectorAll("#msg-filter .chip").forEach(b=>b.setAttribute("aria-pressed",!!msgFilter[b.dataset.t]));
  showDepStatus();   // Störung auf der Stammstrecke erscheint als Hinweis im Abfahrtskasten
  try{busPruefen();}catch{}   // Meldung zur S4: Bus-Alternative
  // Liste
  const seen=new Set();
  const list=msgs.filter(m=>{
    if(!isS4(m)||!onSeg(m))return false;
    if(msgFilter.now&&!isNow(m))return false;
    const key=m.title;if(seen.has(key))return false;seen.add(key);   // Doppelte erst nach dem Filtern entfernen
    return true;
  });
  const st0=m=>(m.incidentDurations?.[0]?.from)||m.validFrom;
  list.sort((a,b)=>(isNow(b)-isNow(a))||(st0(a)-st0(b)));
  // U-Bahn: nur laufende Störungen (Liveticker), keine geplanten Baustellen
  const useen=new Set();
  const ul=msgs.filter(m=>isU(m)&&m.type==="INCIDENT"&&isNow(m)&&!useen.has(m.title)&&useen.add(m.title))
    .sort((a,b)=>b.publication-a.publication);
  // unverändert? Dann nichts anfassen (sonst klappt eine gerade gelesene Meldung alle 2 min zu); aufgeklappte bleiben offen
  const sg=m=>m.title+isNow(m)+(m.description||"")+((m.incidentDurations?.[0]?.to)||m.validTo||"");
  const sig=list.map(sg).join("|")+"#"+ul.map(sg).join("|")+"#"+!!msgFilter.now;
  const mb=$("#msgs"), ub=$("#umsgs");
  if(sig===msgsHtml||!mb||!ub)return;
  msgsHtml=sig;
  const offen=new Set([...document.querySelectorAll("#msgs details[open],#umsgs details[open]")].map(d=>d.dataset.k));
  mb.className="";
  mb.innerHTML=list.length?`<p class="muted" style="margin:0 0 6px">${list.length===1?"1 Meldung":list.length+" Meldungen"} zwischen Aubing und Marienplatz · antippen für Details</p>`+list.map(m=>msgHTML(m,offen)).join(""):'<div class="empty">Keine Meldungen zwischen Aubing und Marienplatz.</div>';
  ub.className="";
  ub.innerHTML=ul.length?ul.map(m=>msgHTML(m,offen)).join(""):'<div class="empty">Keine aktuellen U-Bahn-Störungen.</div>';
}
let msgsHtml="";
document.querySelectorAll("#msg-filter .chip").forEach(b=>b.onclick=()=>{msgFilter[b.dataset.t]=!msgFilter[b.dataset.t];store.set("msgFilter",msgFilter);renderMsgs();});
loadMsgs();let msgTick=0;
setInterval(()=>{msgTick++;const night=nachtAktiv();if(!document.hidden&&(!night||msgTick%4===0))loadMsgs();},120000);
