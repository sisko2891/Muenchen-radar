// ---------- js/app.js, Teil „warnung“: Unwetterwarnung (DWD über Bright Sky) und Glätte ----------
/* ---------- Unwetterwarnung (DWD über Bright Sky) und Glätte-Hinweis ----------
   minor (gelb) wird nicht gezeigt, moderate orange, severe/extreme rot. Glätte: um 1 °C oder kälter und Niederschlag erwartet.
   Nur auf der Übersicht und auf „Wetter“ (warnungZeigen): Übersicht rot als Band in der Mitte, orange und Glätte als Hinweis unter
   der Uhr (#wx-hinweis); „Wetter“ oben auf der Seite (#wx-warn). Die anderen Seiten zeigen keine Warnung.
   Der runde Haken quittiert: Die Übersicht lässt quittierte Warnungen weg, „Wetter“ zeigt weiter alle; wie viele quittierte noch
   gelten, steht als rote Zahl am Symbol „Wetter“ der Leiste (#nav-wetter). */
const DWD_URL="https://api.brightsky.dev/alerts?lat=48.15&lon=11.41", DWD_STUFE=Object.assign(Object.create(null),{moderate:2,severe:3,extreme:4});   // ohne geerbte Schlüssel („constructor“ ist keine Warnstufe)
var dwd=null, dwdOk=0, dwdTick=0, dwdFehl=false;   // dwdFehl: letzter Abruf gescheitert
// Glätte in den nächsten 12 Stunden: Temperatur ≤ 1 °C und Niederschlag (Menge oder Wahrscheinlichkeit ab REGEN_AB) zur selben Stunde
function glaette(wx,jetzt){
  if(!wx||!wx.h||!Array.isArray(wx.h.time))return null;
  const {c,h,iNow}=wx;
  if(c&&Number.isFinite(c.temperature_2m)&&c.temperature_2m<=1&&(c.precipitation||0)>0)return {t:jetzt,temp:Math.round(c.temperature_2m)};
  for(let i=iNow;i<iNow+12&&h.time[i];i++){
    const t=+h.temperature_2m?.[i], nass=(+h.precipitation?.[i+1]||0)>0||regenAb(h,i)>=REGEN_AB;
    if(Number.isFinite(t)&&t<=1&&nass){const ms=berlinMs(h.time[i].slice(0,10),h.time[i].slice(11,16));if(ms+3600e3<jetzt)continue;return {t:Math.max(ms,jetzt),temp:Math.round(t)};}
  }
  return null;
}
// Warnungen ab Stufe orange, die gelten oder in 12 h beginnen; Geschwindigkeiten nur in km/h – „(25 m/s, 48 kn, Bft 10)“ fällt weg
function warnungBerechnen(jetzt,alerts,wx){
  const a=(Array.isArray(alerts)?alerts:[]).filter(x=>x&&DWD_STUFE[x.severity]&&(x.expires==null||Date.parse(x.expires)>jetzt)&&!(Date.parse(x.onset)>jetzt+12*3600e3))
    .map(x=>({stufe:DWD_STUFE[x.severity],titel:rein(x.headline_de||(x.event_de?"Amtliche Warnung vor "+x.event_de:"Amtliche Unwetterwarnung")),
      name:rein(x.event_de||x.headline_de||"?"),text:rein(x.description_de||"").replace(/\s*\([^()]*\bkn\b[^()]*\)/g,""),von:Date.parse(x.onset)||null,bis:Date.parse(x.expires)||null}))
    .sort((x,y)=>y.stufe-x.stufe||(x.von||0)-(y.von||0));
  return {alerts:a,glatt:glaette(wx,jetzt)};
}
const dwdAktuell=()=>dwd&&Date.now()-dwdOk<3*3600e3?dwd:[];
// Warnungen stehen nur auf der Übersicht und auf „Wetter“ (die anderen Seiten bleiben frei – der Hinweis führt zu „Wetter“):
// Übersicht: rot als Band direkt vor dem Fehlerband des Saugroboters in der Mitte (saBand; die rechte Spalte verliert so keine
// Höhe), orange und Glätte kurz unter der Uhr · „Wetter“: oben mit dem ganzen Text. Beim Seitenwechsel zeichnet route() neu.
function warnungOrt(){const el=$("#warnung"), sb=$("#sa-band");if(el&&sb&&el.nextElementSibling!==sb)sb.before(el);}
/* Quittiert wird je Gerät (Schlüssel „warnOk“, Liste von {g Gruppe, k Name, s Stufe, ab, bis}). Der Wetterdienst erneuert seine Warnungen
   laufend unter neuer Nummer und stuft ein Ereignis auf und ab – gemerkt werden deshalb Ereignis, Stufe und Zeitraum: Eine Quittung gilt
   auch für die erneuerte Warnung und für eine schwächere derselben Gruppe (Wind, Gewitter …). Wieder auf die Übersicht kommt, was schwerer
   ist, gleich schwer unter anderem Namen, oder deutlich früher beginnt bzw. länger dauert (Spielraum: halbe Dauer, 1 bis 6 Stunden).
   Ohne Ende (Glätte laut Vorhersage) gilt sie 12 Stunden. */
const WARN_STD=3600e3, WARN_GRUPPE=[["gewitter",/GEWITTER/i],["schnee",/SCHNEE/i],["wind",/BÖEN|STURM|WIND/i],["glatt",/GLÄTTE|GLATTEIS/i],["regen",/REGEN/i],["frost",/FROST/i],["hitze",/HITZE|WÄRME/i]];
const warnGruppe=n=>(WARN_GRUPPE.find(x=>x[1].test(n))||[n])[0];
var warnOk=store.get("warnOk",[]);
warnOk=(Array.isArray(warnOk)?warnOk:[]).filter(e=>e&&typeof e.g==="string"&&typeof e.k==="string"&&[e.s,e.ab,e.bis].every(Number.isFinite));
const warnDeckt=(e,x,jetzt)=>e.bis>jetzt&&e.g===x.g&&(x.stufe<e.s||x.stufe===e.s&&x.name===e.k)&&(x.von||jetzt)>=e.ab&&(x.bis||x.von||jetzt)<=e.bis;
function warnQuittung(x,jetzt){
  const von=x.von||jetzt, luft=x.bis?Math.min(6*WARN_STD,Math.max(WARN_STD,(x.bis-von)/2)):0;
  return {g:x.g,k:x.name,s:x.stufe,ab:x.bis?von-luft:0,bis:x.bis?x.bis+luft:jetzt+12*WARN_STD};
}
function warnMerken(l){const jetzt=Date.now();warnOk=l.filter(e=>e.bis>jetzt);store.set("warnOk",warnOk);warnungZeigen();}
function warnQuittieren(){
  const jetzt=Date.now(), vorher=warnOk, {L,offen}=warnListe(jetzt);if(!offen.length)return;
  warnMerken([...vorher,...offen.map(x=>warnQuittung(x,jetzt))]);
  toast(`${offen.length===1?"Warnung":offen.length+" Warnungen"} quittiert – nachlesen: rote ${L.length} bei „Wetter“`,()=>warnMerken(vorher));
}
for(const sel of ["#warnung","#wx-hinweis","#wx-warn"])binde(sel,"click",e=>{if(e.target.closest?.(".warn-ok"))warnQuittieren();});
const warnKnopf=n=>`<button type="button" class="warn-ok" title="Quittieren" aria-label="${n===1?"Warnung":n+" Warnungen"} quittieren – danach nur noch auf „Wetter“"></button>`;
const WARN_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/></svg>';
// was gerade gilt (L, das Schwerste zuerst, Glätte zuletzt) und davon nicht quittiert (offen); je Hinweis: b Titel, s gekürzter Text (Band),
// t ganzer Text („Wetter“), k kurz (Hinweis unter der Uhr, Bühne), dazu g Gruppe, name, stufe, von, bis (warnDeckt)
function warnListe(jetzt){
  const w=warnungBerechnen(jetzt,dwdAktuell(),wxRoh);
  const wann=a=>[a.von&&a.von>jetzt?"ab "+(bTag(a.von)===bTag(jetzt)?"":WT_KURZ[wTag(bTag(a.von))]+" ")+fmtT(a.von):"",a.bis?"bis "+(bTag(a.bis)===bTag(jetzt)?"":WT_KURZ[wTag(bTag(a.bis))]+" ")+fmtT(a.bis):""].filter(Boolean).join(" ");
  const kurz=t=>t.length>160?t.slice(0,159).replace(/\s+\S*$/,"")+" …":t;
  const satz=(...x)=>x.filter(Boolean).join(" · ");
  const L=w.alerts.map(a=>({...a,g:warnGruppe(a.name),b:a.titel,s:satz(wann(a),kurz(a.text)),t:satz(wann(a),a.text),k:wann(a)||"amtliche Warnung"}));
  if(w.glatt){const um=`um ${w.glatt.temp}° und Niederschlag`, s=um+" – Wege, Brücken und Bahnsteige vorsichtig";
    L.push({g:"glatt",name:"Glätte möglich",stufe:1,von:w.glatt.t,bis:null,b:`Glätte möglich${w.glatt.t>jetzt+5*60e3?" ab "+fmtT(w.glatt.t):""}`,s,t:s,k:um});}
  return {L,offen:L.filter(x=>!warnOk.some(e=>warnDeckt(e,x,jetzt)))};
}
const warnFarbe=l=>!l.length?"":l[0].stufe>=3?"rot":l[0].stufe===2?"orange":"glatt";
function warnungZeigen(){
  const el=$("#warnung");if(!el)return;
  const jetzt=Date.now(), {L,offen}=warnListe(jetzt), p=seite||"start", ok=offen.length?warnKnopf(offen.length):"";
  const zeile=(x,s)=>`<span><b>${esc(x.b)}</b> <small>${esc(s)}</small></span>`;
  // Übersicht: nur, was nicht quittiert ist. Das Schwerste rot: Band mit den ersten zwei, weitere nur mit Namen
  const farbe=warnFarbe(offen), ort=p==="start"&&offen.length?(farbe==="rot"?"band":"uhr"):"", mehr=offen.slice(2).map(x=>x.b).join(" · ");
  const h=ort==="band"?`<a class="warn-a" href="#wetter">${offen.slice(0,2).map(x=>zeile(x,x.s)).join("")}${mehr?`<span><small>außerdem: ${esc(mehr)}</small></span>`:""}</a>${ok}`:"";
  warnungOrt();
  el.className="warnung"+(farbe?" "+farbe:"");el.hidden=!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  // … sonst kurz unter der Uhr – der erste Hinweis, weitere als „+1“
  const u=$("#wx-hinweis");
  if(u){const x=offen[0], lab=offen.map(y=>y.b+": "+y.s).join(" · ")+" – antippen für Wetter";
    const hu=ort==="uhr"?`<a href="#wetter" aria-label="${esc(lab)}">${WARN_SVG}<span><b>${esc(x.b)}</b><small>${esc(x.k)}${offen.length>1?` · +${offen.length-1}`:""}</small></span></a>${ok}`:"";
    if(u.hidden!==!hu)u.hidden=!hu;
    if(u._html!==hu){u.innerHTML=hu;u._html=hu;}}
  // Leiste: so viele quittierte gelten noch – antippen öffnet „Wetter“
  const nw=$("#nav-wetter"), n=L.length-offen.length;
  if(nw){const z=n?String(n):"", lab=n?`Wetter – ${n===1?"eine quittierte Warnung gilt":n+" quittierte Warnungen gelten"} noch`:"Wetter";
    if((nw.dataset.n||"")!==z){if(z)nw.dataset.n=z;else delete nw.dataset.n;}
    if(nw.getAttribute("aria-label")!==lab)nw.setAttribute("aria-label",lab);}
  // „Wetter“: oben auf der Seite alle mit dem ganzen Text (rot wie das Band der Übersicht)
  const ww=$("#wx-warn");
  // Sind die amtlichen Warnungen nicht abrufbar (und der letzte Stand älter als 3 h), sagt „Wetter“ das – sonst sähe
  // „keine Warnung“ genauso aus wie „Warnungen unbekannt“. Die Übersicht bleibt ruhig.
  const stumm=dwdFehl&&(!dwd||jetzt-dwdOk>=3*3600e3), fehlTxt=stumm&&p==="wetter"?`<span><small>Amtliche Warnungen ${dwdOk?"seit "+(bTag(dwdOk)===bTag(jetzt)?"":WT_KURZ[wTag(bTag(dwdOk))]+" ")+fmtT(dwdOk)+" Uhr ":"gerade "}nicht abrufbar</small></span>`:"";
  if(ww){const da=p==="wetter"&&L.length>0, hw=da?`${WARN_SVG}<span>${L.map(x=>zeile(x,x.t)).join("")}</span>${fehlTxt}${ok}<em>DWD · Open-Meteo</em>`:fehlTxt?`${WARN_SVG}${fehlTxt}`:"";
    ww.classList.toggle("rot",warnFarbe(L)==="rot");ww.classList.toggle("fehl",!!fehlTxt&&!da);
    if(ww.hidden!==!hw)ww.hidden=!hw;
    if(ww._html!==hw){ww.innerHTML=hw;ww._html=hw;}}
  if(uebBereit){rechtsEng();zlRand();}   // Band und Hinweis nehmen der rechten Spalte und unten in der Mitte Höhe
}
async function loadDwd(){
  try{const d=await getJSON(DWD_URL);if(!d||!Array.isArray(d.alerts))throw new Error("unerwartete Antwort");dwd=d.alerts.filter(x=>x&&typeof x==="object");dwdOk=Date.now();dwdFehl=false;dsLive("warnungen",true);nachholen("warnungen",loadDwd,true);}
  catch(e){dwdFehl=true;dsLive("warnungen",false,e);nachholen("warnungen",loadDwd,false,e);console.warn("Warnungen:",e&&e.message);}
  warnungZeigen();
}
setTimeout(loadDwd,5000);
setInterval(()=>{dwdTick++;const night=nachtAktiv();if(!document.hidden&&(!night||dwdTick%3===0))loadDwd();else warnungZeigen();},10*60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-dwdOk>10*60000)loadDwd();});
