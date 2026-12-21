// ---------- js/app.js, Teil „kino“: Freizeit – Merkliste, Programm (Kino-Events, Bergson), Kino und Neu im Kino ----------
/* ---------- Merkliste ---------- */
let keywords=[store.get("keywords",["Harry Potter"])].flat().filter(k=>typeof k==="string"&&k).slice(0,50);
// Merkliste als ein Suchmuster; nur neu gebaut, wenn sich die Stichwörter ändern (die Übersicht fragt alle 10 s)
let kwReM=null, kwReK=null;
const kwRe=()=>{const k=keywords.join("\u0000");if(k!==kwReK){kwReK=k;kwReM=keywords.length?new RegExp(keywords.map(k=>k.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|"),"i"):null;}return kwReM;};
function renderKw(){
  if(!$("#kw-list")){renderHits();return;}
  $("#kw-list").innerHTML=keywords.map((k,i)=>`<span class="chip kw" aria-pressed="true">${esc(k)}<button type="button" data-i="${i}" aria-label="${esc(k)} entfernen">×</button></span>`).join("")||'<span class="empty">Noch keine Stichwörter.</span>';
  $("#kw-list").querySelectorAll("button").forEach(b=>b.onclick=()=>{keywords.splice(+b.dataset.i,1);store.set("keywords",keywords);renderKw();renderFilms();renderKev();});
  renderHits();
}
binde("#kw-form","submit",e=>{e.preventDefault();const v=$("#kw-input").value.trim();if(v&&!keywords.includes(v)){keywords.push(v);store.set("keywords",keywords);}$("#kw-input").value="";renderKw();renderFilms();renderKev();});
// Datumsfeld links: Tag und darunter Monat (oder Wochentag)
const MON=["Jan","Feb","Mär","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Dez"], PWT=["So","Mo","Di","Mi","Do","Fr","Sa"];
const pWt=d=>PWT[new Date(d+"T12:00:00Z").getUTCDay()];
const pDatum=(d,unten)=>d?`<div class="date"><b>${+d.slice(8,10)}</b><span>${unten==="wt"?pWt(d):MON[+d.slice(5,7)-1]}</span></div>`:'<div class="date"><span>offen</span></div>';
function renderHits(){
  const re=kwRe();const hits=[];
  if(re){
    // Kino-Events und Bergson: je Titel ein Treffer (der nächste Termin, dazu „+N weitere Termine“)
    const g=new Map(), ab=berlinDay();
    for(const x of progTermine())if(x.tag>=ab&&re.test(x.titel)&&(!x.t||x.t>Date.now()-30*60e3)){const k=x.q+"|"+x.titel;if(!g.has(k))g.set(k,{x});}
    for(const {x} of [...g.values()].sort((a,b)=>a.x.tag<b.x.tag?-1:a.x.tag>b.x.tag?1:(a.x.t||0)-(b.x.t||0))){
      const tage=new Set(progTermine().filter(y=>y.q===x.q&&y.titel===x.titel&&y.tag>=x.tag).map(y=>y.tag)).size;
      hits.push(`<div class="pz hit">${pDatum(x.tag)}<div><a href="#freizeit" data-c="${x.q}" data-m="${esc(x.tag.slice(0,7))}">${esc(x.titel)}</a><div class="muted">${esc([x.ort,x.t?fmtT(x.t):"",tage>1?`+${tage-1} ${tage===2?"weiterer Tag":"weitere Tage"}`:""].filter(Boolean).join(" · "))}</div></div></div>`);}
    // Filme, deren Vorstellungen alle vor heute liegen (Reserve über Mitternacht), sind keine Treffer mehr
    const heute=dayKey(new Date().toISOString());
    Object.entries(cinemaCache).forEach(([id,c])=>{const laeuft=new Map();c.showtimes.forEach(s=>{const k=String(s.movie?.id);laeuft.set(k,laeuft.get(k)||dayKey(s.showtime)>=heute);});
      c.movies.filter(m=>laeuft.get(String(m.id))!==false&&re.test(m.title)).forEach(m=>hits.push(`<div class="pz hit"><div class="date"><b>🎬</b></div><div><a href="#freizeit" data-c="${esc(id)}">${esc(m.title)}</a><div class="muted">${esc(c.name)}</div></div></div>`));});
  }
  const kh=$("#kw-hits");
  if(kh){const h=hits.length?hits.join(""):(re?'<div class="empty">Aktuell keine Treffer. Die Liste wird mehrmals täglich aktualisiert.</div>':"");
    if(kh._html!==h){kh.innerHTML=h;kh._html=h;kh.querySelectorAll("a[data-c]").forEach(a=>a.onclick=()=>kinoWahl(a.dataset.c,a.dataset.m));}}
  // Anzahl der Treffer als Zahl am Symbol „Freizeit“ in der Leiste (die heutigen stehen in der Zeitleiste der Übersicht)
  const nf=$("#nav-freizeit");if(nf){const n=hits.length?(hits.length>99?"99+":String(hits.length)):"";
    if((nf.dataset.n||"")!==n){if(n)nf.dataset.n=n;else delete nf.dataset.n;}
    const al=n?`Freizeit – ${n} Treffer der Merkliste`:"Freizeit";if(nf.getAttribute("aria-label")!==al)nf.setAttribute("aria-label",al);}
}

/* ---------- Programm: Kino-Events (Mathäser) und Bergson – im Kino-Kasten als eigene Chips neben den Kinos ----------
   data/programm.json aus scripts/fetch_programm.py: {stand, quellen {kinoevents|bergson: {ok}}, kinoevents [{titel, ort, url,
   termine [{tag, zeiten}]}], bergson [{titel, unter, tag, von, bis, ort, rubriken, url, karten, hinweis}]}. Kino-Events stehen als
   Liste (je Event die nächsten Spieltage), das Bergson nach Monaten (Chips statt der Spieltage: die nächsten fünf und „Später“)
   und darin nach Tagen. */
const PROG={kinoevents:"Kino-Events",bergson:"Bergson"};
const PROG_SEITE={kinoevents:["https://www.mathaeser.de/mm/events","mathaeser.de"],bergson:["https://bergson.com/programm","bergson.com"]};
let programm=null, progFehler="", progMonat=null, progListe=null;
const pTag=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v), pZeit=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v), pTxt=v=>typeof v==="string"?v:"";
const bgOrt=o=>!o?"Bergson":/bergson/i.test(o)?o:"Bergson · "+o;
async function loadProgramm(){
  try{const d=await getJSON("data/programm.json");if(!d||typeof d!=="object"||!Array.isArray(d.kinoevents)||!Array.isArray(d.bergson))throw new Error("unerwartete Antwort");
    programm={stand:Date.parse(d.stand),quellen:d.quellen&&typeof d.quellen==="object"?d.quellen:{},
      kinoevents:d.kinoevents.filter(e=>e&&typeof e.titel==="string"&&e.titel).map(e=>({titel:e.titel,ort:pTxt(e.ort)||"Mathäser Filmpalast",url:pTxt(e.url),
        termine:(Array.isArray(e.termine)?e.termine:[]).filter(t=>t&&pTag(t.tag)).map(t=>({tag:t.tag,zeiten:(Array.isArray(t.zeiten)?t.zeiten:[]).filter(pZeit)}))})),
      bergson:d.bergson.filter(e=>e&&typeof e.titel==="string"&&e.titel&&pTag(e.tag)).map(e=>({titel:e.titel,unter:pTxt(e.unter),tag:e.tag,von:pZeit(e.von)?e.von:"",bis:pZeit(e.bis)?e.bis:"",
        ort:pTxt(e.ort),rubriken:(Array.isArray(e.rubriken)?e.rubriken:[]).filter(r=>typeof r==="string"&&r),url:pTxt(e.url),karten:pTxt(e.karten),hinweis:pTxt(e.hinweis)}))};
    progFehler="";progListe=null;nachholen("programm",loadProgramm,d);
  }catch(e){progFehler=errTxt(e);nachholen("programm",loadProgramm,false,e);}   // ein älteres Programm bleibt stehen
  renderHits();if(PROG[cinema])renderFilms();
}
// alle Termine einzeln: {q, titel, tag, t (Beginn, ms oder null), ende (ms oder null), ort} – Grundlage für Merkliste und Übersicht
function progTermine(){
  if(!programm)return [];
  if(progListe)return progListe;
  const out=[];
  for(const e of programm.kinoevents)for(const t of e.termine)(t.zeiten.length?t.zeiten:[""]).forEach(z=>out.push({q:"kinoevents",titel:e.titel,tag:t.tag,t:z?berlinMs(t.tag,z):null,ende:null,ort:e.ort}));
  for(const e of programm.bergson){const t=e.von?berlinMs(e.tag,e.von):null;let ende=e.bis?berlinMs(e.tag,e.bis):null;if(t&&ende&&ende<=t)ende+=864e5;   // bis nach Mitternacht
    out.push({q:"bergson",titel:e.titel,tag:e.tag,t,ende,ort:bgOrt(e.ort)});}
  return progListe=out;
}
const monatName=m=>m==="spaeter"?"Später":new Date(m+"-15T12:00:00Z").toLocaleDateString("de-DE",{month:"long",timeZone:"UTC"});   // ohne Jahr: es sind nur die nächsten fünf
const tagKz=d=>`${pWt(d)} ${d.slice(8,10)}.${d.slice(5,7)}.`;   // „Sa 12.12.“
// Zeiten eines Spieltags kurz: „19:00“, „19:00, 21:30“ oder „ab 10:00 (41×)“
const zeitenKz=z=>!z.length?"":z.length<=3?z.join(", "):`ab ${z[0]} (${z.length}×)`;
function bgHinweis(h){if(!h)return "";if(/ausverkauft/i.test(h))return ' <span class="tag now">ausverkauft</span>';
  return ` <span class="tag plan">${esc(/wenige/i.test(h)?"wenige Tickets":h.slice(0,30))}</span>`;}
function renderProgramm(){
  const f=$("#films"), dp=$("#day-pick");if(!f||!dp)return;
  if(!programm){dp.innerHTML="";f.innerHTML=progFehler?`<div class="empty">Programm nicht abrufbar (${esc(progFehler)}).</div>`:'<div class="empty">Lade Programm…</div>';return;}
  const heute=berlinDay(), jetzt=Date.now(), re=kwRe(), hit=t=>re&&re.test(t)?" hit":"", [url,txt]=PROG_SEITE[cinema];
  const alt=!Number.isFinite(programm.stand)||jetzt-programm.stand>26*3600e3;   // länger als einen Tag nicht abgeglichen
  const stand=[Number.isFinite(programm.stand)?"Stand "+new Date(programm.stand).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"}):"",
    alt?"veraltet":"",programm.quellen[cinema]?.ok===false?"Quelle gerade gestört":"",progFehler?"nicht neu geladen":""].filter(Boolean).join(" · ");
  const kopf=`<p class="muted kino-hinweis prog-stand${alt?" alt":""}">Programm laut <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(txt)}</a>${stand?" · "+esc(stand):""}</p>`;
  let zeilen=[];
  if(cinema==="kinoevents"){
    dp.innerHTML="";
    zeilen=programm.kinoevents.map(e=>({e,t:e.termine.filter(x=>x.tag>=heute)})).filter(x=>x.t.length||!x.e.termine.length).map(({e,t})=>
      `<div class="pz${hit(e.titel)}">${pDatum(t[0]?.tag)}<div style="min-width:0"><a href="${esc(safeUrl(e.url))}" target="_blank" rel="noopener noreferrer">${esc(e.titel)}</a>
      <div class="muted">${esc(t.length?t.slice(0,4).map(x=>[tagKz(x.tag),zeitenKz(x.zeiten)].filter(Boolean).join(" ")).join(" · ")+(t.length>5?` · +${t.length-4} weitere Tage`:t.length===5?" · +1 weiterer Tag":""):"Termine beim Kino")}</div></div></div>`);
  }else{
    const l=programm.bergson.filter(e=>e.tag>=heute), alle=[...new Set(l.map(e=>e.tag.slice(0,7)))].sort();
    const monate=alle.length>5?[...alle.slice(0,5),"spaeter"]:alle, gruppe=m=>alle.indexOf(m)>=5?"spaeter":m;
    if(progMonat&&progMonat!=="spaeter")progMonat=gruppe(progMonat);   // Sprung aus der Merkliste in einen späteren Monat
    if(!monate.includes(progMonat))progMonat=monate[0]||null;
    dp.innerHTML=monate.map(m=>`<button class="chip" data-m="${m}" aria-pressed="${m===progMonat}">${esc(monatName(m))}</button>`).join("");
    dp.querySelectorAll(".chip").forEach(b=>b.onclick=()=>{progMonat=b.dataset.m;renderProgramm();});
    let vor=null;
    zeilen=l.filter(e=>gruppe(e.tag.slice(0,7))===progMonat).map(e=>{
      const neu=e.tag!==vor;vor=e.tag;
      const t=e.von?berlinMs(e.tag,e.von):null;let ende=e.bis?berlinMs(e.tag,e.bis):null;if(t&&ende&&ende<=t)ende+=864e5;
      const vorbei=(ende??(t!=null?t+2*3600e3:Infinity))<jetzt;
      return `<div class="pz${hit(e.titel)}${neu?"":" gleich"}${vorbei?" past":""}">${neu?pDatum(e.tag,progMonat==="spaeter"?"":"wt"):'<div class="date"></div>'}<div style="min-width:0"><a href="${esc(safeUrl(e.url||e.karten))}" target="_blank" rel="noopener noreferrer">${esc(e.titel)}</a>${bgHinweis(e.hinweis)}
      ${e.unter?`<div class="pz-u">${esc(e.unter)}</div>`:""}<div class="muted">${esc([e.von?(e.bis?e.von+"–"+e.bis:e.von+" Uhr"):"",e.ort,e.rubriken.join(", ")].filter(Boolean).join(" · "))}</div></div></div>`;});
  }
  f.innerHTML=kopf+(zeilen.length?`<div class="prog">${zeilen.join("")}</div>`:'<div class="empty">Keine kommenden Termine.</div>');
}

/* ---------- Neu im Kino: Filmstarts der letzten 7 und nächsten 21 Tage aus beiden Kinos ---------- */
function renderKev(){
  if(!$("#kev"))return;
  const re=kwRe(), hit=t=>re&&re.test(t)?"hit":"";
  const now=Date.now(), films=Object.create(null);   // ohne Grundobjekt: eine Kennung wie "constructor" trifft nichts Eingebautes
  Object.entries(cinemaCache).forEach(([id,c])=>c.movies.forEach(m=>{
    const r=Date.parse(m.release_date);
    if(!(r>now-7*864e5&&r<now+21*864e5))return;
    const f=(films[m.id]??={m,where:new Set(),ids:new Set()});f.where.add(c.name.replace(/ Filmpalast| Germering/,""));f.ids.add(id);
  }));
  // gerade gestartete und unmittelbar bevorstehende Filme zuerst (statt: der fernste Starttermin zuerst)
  const nah=x=>Math.abs(Date.parse(x.m.release_date)-now);
  const fl=Object.values(films).sort((a,b)=>nah(a)-nah(b)).slice(0,6);
  const fdate=iso=>{const r=Date.parse(iso);return r>now?"Start "+new Date(r).toLocaleDateString("de-DE",{timeZone:"Europe/Berlin",day:"2-digit",month:"2-digit"}):"seit "+new Date(r).toLocaleDateString("de-DE",{timeZone:"Europe/Berlin",weekday:"short",day:"2-digit",month:"2-digit"});};
  const loaded=Object.keys(cinemaCache).length;
  const kv=$("#kev"), kh=`<h3>Neu im Kino</h3>`+(fl.length?fl.map(({m,where,ids})=>`<a class="kev-item film-n ${hit(m.title)}" href="#freizeit" data-c="${esc(ids.has(cinema)?cinema:[...ids][0])}">${/^https:\/\//i.test(m.media?.poster_url||"")?`<img src="${esc(m.media.poster_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:"<span></span>"}<span style="min-width:0">${esc(m.title)}<div class="muted" style="font-weight:400">${esc(fdate(m.release_date))} · ${esc([...where].join(", "))}</div></span></a>`).join("")
      :`<div class="empty">${loaded?"Keine neuen Filmstarts.":"Lade Kinoprogramm…"}</div>`);
  if(kv._html!==kh){kv.innerHTML=kh;kv._html=kh;kv.querySelectorAll("a[data-c]").forEach(a=>a.onclick=()=>kinoWahl(a.dataset.c));}   // unverändert: Bilder nicht neu laden
}
// Bilder, die sich nicht laden lassen (Plakate), unsichtbar machen statt ein Platzhalter-Symbol zu zeigen
document.addEventListener("error",e=>{const t=e.target;if(t&&t.tagName==="IMG"&&t.closest("#films,#kev"))t.style.visibility="hidden";},true);

/* ---------- Kino ---------- */
let cinema=store.get("cinema","3209"), day=null; const cinemaCache={};
if(!["3209","1081"].includes(cinema)&&!PROG[cinema])cinema="3209";
// Antwort des Kinoprogramms nur übernehmen, wenn sie die erwartete Form hat
const kinoOk=d=>{if(!Array.isArray(d?.movies)||!Array.isArray(d?.showtimes))throw new Error("unerwartete Antwort");d.name=typeof d.name==="string"&&d.name?d.name:"Kino";
  d.movies=d.movies.filter(m=>m&&typeof m==="object"&&typeof m.title==="string");
  d.showtimes=d.showtimes.filter(s=>s&&typeof s==="object"&&typeof s.showtime==="string"&&Number.isFinite(Date.parse(s.showtime))&&s.movie&&typeof s.movie==="object"&&(s.version==null||Array.isArray(s.version)));return d;};
// Treffer aus Merkliste/„Neu im Kino“ öffnet das Kino, in dem der Film läuft (bzw. Kino-Events oder das Bergson im Monat des Termins)
function kinoWahl(id,monat){if(!["3209","1081"].includes(id)&&!PROG[id])return;cinema=id;store.set("cinema",cinema);if(id==="bergson"&&monat)progMonat=monat;if(seite==="freizeit")loadCinema(cinema);}
function dayKey(iso){return fmtMit(F_TAG,iso);}
// Reserve: liefert kino.de für ein Kino kein Programm (oder ist nicht erreichbar), gilt die eigene Datei aus dem Datenabgleich –
// gleiche Form wie die kino.de-Antwort, dazu stand (Abrufzeit) und quelle (Name der Quelle). Älter als 30 h oder ohne
// kommende Vorstellung: nicht verwenden. Liefert kino.de wieder, hat kino.de Vorrang.
const KINO_RESERVE={"3209":"data/kino-germering.json"};
const kommt=x=>Array.isArray(x?.showtimes)&&x.showtimes.some(s=>Date.parse(s.showtime)>Date.now());   // noch eine Vorstellung vor sich
async function kinoHolen(id,alt){
  let d=null,fehler=null;
  // Abruffehler beim Neuladen, aber schon ein echtes kino.de-Programm mit kommenden Vorstellungen da: das bleibt stehen (Aufrufer fängt den Fehler)
  try{d=kinoOk(await getJSON(KINO+id+"/"));dsLive("kino",true);}catch(e){fehler=e;dsLive("kino",false,e);if(alt&&!alt.reserve&&kommt(alt))throw e;}
  if(kommt(d)||!KINO_RESERVE[id]){if(d)return d;throw fehler;}
  try{
    const r=kinoOk(await getJSON(KINO_RESERVE[id])),jetzt=Date.now(),alter=jetzt-Date.parse(r.stand);
    if(alter>=0&&alter<30*3600e3&&r.showtimes.some(s=>Date.parse(s.showtime)>jetzt)){r.reserve=typeof r.quelle==="string"&&r.quelle?r.quelle:"Reservequelle";return r;}
  }catch{}
  if(d)return d;
  if(alt?.reserve)return {name:alt.name,movies:[],showtimes:[]};   // keine gültige Reserve mehr: die alte nicht über 30 h hinaus stehen lassen
  throw fehler;
}
// je Kino nur ein Abruf zugleich (Seitenstart: Kino-Reiter und Hintergrund-Laden wollen dasselbe Kino)
const kinoLauf=Object.create(null);
const kinoLaden=id=>kinoLauf[id]??=kinoHolen(id,cinemaCache[id]).finally(()=>{delete kinoLauf[id];});
async function loadCinema(id){
  if(!$("#films")||!$("#day-pick"))return;
  if(PROG[id]){renderFilms();return;}   // Kino-Events und Bergson: aus data/programm.json (lädt loadProgramm)
  if(!cinemaCache[id]){
    if(id===cinema){document.querySelectorAll("#cinema-pick .chip").forEach(b=>b.setAttribute("aria-pressed",b.dataset.c===id));$("#day-pick").innerHTML="";}
    $("#films").innerHTML='<div class="empty">Lade Programm…</div>';
    try{cinemaCache[id]=await kinoLaden(id);}
    catch(e){if(id===cinema)$("#films").innerHTML=`<div class="empty">Programm nicht abrufbar (${esc(errTxt(e))}).</div>`;return;}   // inzwischen anderes Kino gewählt: dessen Programm stehen lassen
  }
  renderFilms();renderHits();
}
/* Preise für Premium-Sitze
   Mathäser: berechnet in scripts/fetch_kino.py (Programm + Preisliste des Kinos), hier nur zugeordnet.
   Cineplex Germering: feste Online-Preisliste (Stand November 2026); die Website lässt sich nicht automatisch lesen. */
const GER={erw:10,recliner:5.5,sofa:3,ueber:m=>m>=181?3:m>=151?2:m>=121?1:0,rabattTag:2,rabatt:.5,min:5};   // rabattTag 2 = Dienstag (Best Price Day mit Cineplex PLUS)
const eur=v=>Number(v).toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2})+" €";
const berlinWochentag=iso=>new Date(dayKey(iso)+"T12:00:00").getDay();
const KINO_SEITE={"3209":["https://www.cineplex.de/germering/","cineplex.de/germering"],"1081":["https://www.mathaeser.de/","mathaeser.de"]};   // Programm beim Kino selbst
let kinoPreise=null, kinoIdx=null, kinoPreisFehler=false;
function loadKinoPreise(){getJSON("data/kino.json").then(x=>{kinoPreisFehler=!(x&&typeof x==="object");const t=v=>typeof v==="string"?v:"";
  if(x&&typeof x==="object"&&Array.isArray(x.mathaeser))x.mathaeser=x.mathaeser.filter(v=>v&&typeof v==="object"&&typeof v.t==="string").map(v=>({...v,o:t(v.o),s:t(v.s),g:t(v.g),a:t(v.a),v:Array.isArray(v.v)?v.v.filter(y=>typeof y==="string"):[]}));
  kinoPreise=x&&typeof x==="object"?x:null;kinoIdx=null;nachholen("kinopreise",loadKinoPreise,x);renderFilms();})
  .catch(e=>{nachholen("kinopreise",loadKinoPreise,false,e);if(kinoPreise)return;kinoPreisFehler=true;try{renderFilms();}catch{}});}   // eine ältere Preisliste bleibt; ohne steht „nicht verfügbar“ statt „wird geladen“
const K_STOP=new Set(["der","die","das","the","und","and","ov","omu","3d","in","a","of"]);
const kNorm=t=>(t||"").toLowerCase().replace(/ß/g,"ss").replace(/\([^()]*\)/g," ").replace(/[^a-z0-9äöü ]+/g," ").split(" ").filter(w=>w&&!K_STOP.has(w));
function kAehn(a,b){const A=new Set(kNorm(a)),B=new Set(kNorm(b));if(!A.size||!B.size)return 0;let n=0;A.forEach(w=>{if(B.has(w))n++;});return n/Math.min(A.size,B.size);}
// Vorstellung der Mathäser-Seite zu Film und Uhrzeit finden (gleicher Tag, gleiche Uhrzeit, ähnlichster Titel).
// Laufen zwei Fassungen desselben Films zur selben Minute, entscheidet die Sprachfassung (Original oder deutsch).
function matVorstellung(titel,iso,ver){
  if(!Array.isArray(kinoPreise?.mathaeser))return null;
  if(!kinoIdx){kinoIdx={};kinoPreise.mathaeser.forEach(x=>(kinoIdx[x.d+"|"+x.z]??=[]).push(x));}
  const orig=v=>(v||[]).some(s=>/^(ov|omu)$/i.test(s)), of=orig(ver);
  let best=null,sc=0;
  (kinoIdx[dayKey(iso)+"|"+fmtT(Date.parse(iso))]||[]).forEach(x=>{let v=Math.max(kAehn(titel,x.t),kAehn(titel,x.o));if(v>=0.5&&orig(x.v)===of)v+=.01;if(v>sc){sc=v;best=x;}});
  return sc>=0.5?best:null;
}
// Preisangabe für eine Vorstellung: {p Preis, k klein gedruckter Zusatz, g günstiger, weg ausblenden (3D)}
function kinoPreis(m,s){
  if(/\b3D\b/i.test((s.version||[]).join(" ")+" "+(m.title||"")))return {weg:true};
  if(cinema==="1081"){
    const x=matVorstellung(m.title,s.showtime,s.version);
    if(!x)return {p:null,k:kinoPreise?"Preis offen":""};
    if(x.a==="3d")return {weg:true};
    const saal=/k6/i.test(x.s)?" · Kino 6":"";
    if(x.a==="sonder")return {p:x.p,ab:true,k:"Sonderpreis",saal:x.s};
    if(x.a==="dolby")return {p:x.p,k:x.g+" · Dolby, ohne Premium",g:x.b,saal:x.s};
    if(x.a==="normal")return {p:x.p,k:x.g+" · ohne Premium",g:x.b,saal:x.s};
    return {p:x.p,k:x.g+saal,g:x.b,saal:x.s};
  }
  const dauer=m.duration||0, basis=GER.erw+GER.ueber(dauer), di=berlinWochentag(s.showtime)===GER.rabattTag, f=v=>di?Math.max(GER.min,v*GER.rabatt):v;
  return {p:f(basis+GER.recliner),ab:!dauer,k:`Recliner\nSofa ${eur(f(basis+GER.sofa))}`+(dauer?"":"\nLaufzeit offen, ggf. + Überlänge"),g:di};
}
function renderFilms(){
  if(seite!=="freizeit")return;   // nur auf „Freizeit“ zu sehen; beim Öffnen zeichnet route() → loadCinema neu
  document.querySelectorAll("#cinema-pick .chip").forEach(b=>b.setAttribute("aria-pressed",b.dataset.c===cinema));
  if(PROG[cinema]){renderProgramm();return;}
  const c=cinemaCache[cinema];if(!c||!$("#films")||!$("#day-pick"))return;
  // Die Quelle (kino.de) liefert für dieses Kino gar kein Programm: das klar sagen und zum Kino selbst verweisen –
  // „keine Vorstellungen“ wäre falsch. Stündlich wird neu geladen; liefert kino.de wieder, steht das Programm von selbst da.
  // nur heute und kommende Tage (die Reserve enthält auch schon gelaufene Vorstellungen; über Mitternacht bleiben Daten im Zwischenspeicher)
  const today=dayKey(new Date().toISOString());
  const days=[...new Set(c.showtimes.map(s=>dayKey(s.showtime)))].filter(d=>d>=today).sort().slice(0,8);
  if(!days.length){
    const [url,txt]=KINO_SEITE[cinema]||[];
    $("#day-pick").innerHTML="";
    $("#films").innerHTML=`<div class="empty kino-leer"><b>Programm gerade nicht verfügbar.</b> Die Quelle kino.de liefert für das ${esc(c.name)} zurzeit keine Vorstellungen – deshalb fehlen hier Programm und Preise.${url?` Das aktuelle Programm steht beim Kino selbst: <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(txt)}</a>.`:""}</div>`;
    return;
  }
  if(!days.includes(day))day=days[0];
  $("#day-pick").innerHTML=days.map(d=>{const dt=new Date(d+"T12:00:00");const lbl=d===today?"Heute":dt.toLocaleDateString("de-DE",{weekday:"short",day:"2-digit",month:"2-digit"});
    const kt=cinema==="3209"&&dt.getDay()===GER.rabattTag;   // Kinotag in Germering
    return `<button class="chip ${kt?"kt":""}" data-d="${d}" aria-pressed="${d===day}" ${kt?'title="Best Price Day: −50 % mit Cineplex PLUS"':""}>${lbl}${kt?" · −50 %":""}</button>`;}).join("");
  $("#day-pick").querySelectorAll(".chip").forEach(b=>b.onclick=()=>{day=b.dataset.d;renderFilms();});
  const movies=new Map(c.movies.map(m=>[String(m.id),m]));
  const by=Object.create(null);c.showtimes.filter(s=>dayKey(s.showtime)===day).forEach(s=>(by[s.movie.id]??=[]).push(s));
  const re=kwRe();const now=Date.now();
  const rows=Object.entries(by).map(([id,st])=>({m:movies.get(id)||{title:"Unbekannter Film"},st:st.sort((a,b)=>a.showtime.localeCompare(b.showtime))}))
    .sort((a,b)=>a.m.title.localeCompare(b.m.title,"de"));
  // je Film: Vorstellungen nach Preis gruppieren (günstigster zuerst), 3D-Vorstellungen fallen weg
  const karten=rows.map(({m,st})=>{
    const gr=new Map();
    st.forEach(s=>{const pi=kinoPreis(m,s);if(pi.weg)return;
      const key=[pi.p,pi.k,pi.g?1:0,pi.ab?1:0].join("|");
      if(!gr.has(key))gr.set(key,{pi,st:[]});gr.get(key).st.push({s,pi});});
    const gruppen=[...gr.values()].sort((a,b)=>(a.pi.p??1e9)-(b.pi.p??1e9));
    if(!gruppen.length)return "";
    return `<div class="film ${re&&re.test(m.title)?"hit":""}">
    ${/^https:\/\//i.test(m.media?.poster_url||"")?`<img src="${esc(m.media.poster_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:"<span></span>"}
    <div style="min-width:0"><strong>${esc(m.title)}</strong>
      <div class="muted">${esc([[m.genres?.names].flat().filter(Boolean).join(", "),m.duration?m.duration+" min":"",m.fsk!=null?"FSK "+m.fsk:""].filter(Boolean).join(" · "))}</div></div>
    <div class="fp">${gruppen.map(({pi,st})=>`<div class="pg ${pi.g?"g":""}"><span class="pr">${pi.p!=null?(pi.ab?"ab ":"")+eur(pi.p):"–"}${pi.k?`<small>${esc(pi.k).replace(/\n/g,"<br>")}</small>`:""}</span>
      <span class="times">${st.map(({s,pi})=>`<a class="${Date.parse(s.showtime)<now?"past":""}" href="${esc(safeUrl(s.ticket_purchase_url))}" target="_blank" rel="noopener noreferrer" title="${esc([pi.saal,...(s.version||[])].filter(Boolean).join(", "))}">${fmtT(Date.parse(s.showtime))}${(s.version||[]).length?`<i>${esc(s.version.join("/"))}</i>`:""}</a>`).join("")}</span></div>`).join("")}</div></div>`;
  }).filter(Boolean);
  const hinweis=cinema==="1081"
    ?(kinoPreise?`Preise für den <b>Premium-Sessel</b>, berechnet aus Programm und Preisliste des Kinos (Stand ${new Date(kinoPreise.stand).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"})}). Grün = günstiger als der Abendpreis des Tages. 3D ist ausgeblendet. Der genaue Preis steht beim Ticketkauf.`:kinoPreisFehler?"Preise gerade nicht verfügbar – der genaue Preis steht beim Ticketkauf.":"Preise werden geladen …")
    :`Preise für den <b>Premium-Recliner</b> (Sofa klein daneben) laut Online-Preisliste: ${eur(GER.erw)} + Überlänge + Sitz. Nicht enthalten: Saalzuschlag Ultimate Studio (+2 €) bzw. ICE (+5 €). <b>Dienstag −50 %</b> mit Cineplex PLUS.`;
  const reserve=c.reserve?` Programm laut ${esc(c.reserve)} (Stand ${new Date(c.stand).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"})}), weil kino.de zurzeit nichts liefert.`:"";
  $("#films").innerHTML=karten.length?`<p class="muted kino-hinweis">${hinweis}${reserve}</p>`+karten.join(""):'<div class="empty">Keine Vorstellungen an diesem Tag.</div>';
}
document.querySelectorAll("#cinema-pick .chip").forEach(b=>b.onclick=()=>{cinema=b.dataset.c;store.set("cinema",cinema);loadCinema(cinema);});


renderKw();renderKev();loadProgramm();   // „Neu im Kino“ sagt gleich, dass das Kinoprogramm lädt
// beide Kinos im Hintergrund laden, damit die Merkliste Filme findet
function loadCinemas(){["3209","1081"].forEach(kinoFrisch);}
function kinoFrisch(id){return kinoLaden(id).then(d=>{nachholen("kino"+id,()=>kinoFrisch(id),true);cinemaCache[id]=d;renderHits();renderKev();if(id===cinema)renderFilms();}).catch(e=>nachholen("kino"+id,()=>kinoFrisch(id),false,e));}
loadCinemas();loadKinoPreise();
// Uhrzeit-Wechsel: nach Mitternacht Kino-Tag neu wählen, Vergangenes aus Programm und Merkliste nehmen
let lastDay=dayKey(new Date().toISOString());
anzeigeTakt("kinoTag",60e3,()=>{const d=dayKey(new Date().toISOString());if(d!==lastDay){lastDay=d;day=null;renderFilms();renderHits();}});
