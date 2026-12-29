// ---------- js/app.js, Teil „warnung“: Unwetterwarnung (DWD über Bright Sky) und Glätte ----------
/* ---------- Unwetterwarnung (DWD über Bright Sky) und Glätte-Hinweis ----------
   minor (gelb) wird nicht gezeigt, moderate orange, severe/extreme rot. Glätte: um 1 °C oder kälter und Niederschlag erwartet.
   Nur auf der Übersicht und auf „Wetter“ (warnungZeigen): Übersicht rot als Band in der Mitte, orange und Glätte als Hinweis unter
   der Uhr (#wx-hinweis); „Wetter“ oben auf der Seite (#wx-warn). Die anderen Seiten zeigen keine Warnung. */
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
function warnungBerechnen(jetzt,alerts,wx){
  const a=(Array.isArray(alerts)?alerts:[]).filter(x=>x&&DWD_STUFE[x.severity]&&(x.expires==null||Date.parse(x.expires)>jetzt)&&!(Date.parse(x.onset)>jetzt+12*3600e3))
    .map(x=>({stufe:DWD_STUFE[x.severity],titel:rein(x.headline_de||(x.event_de?"Amtliche Warnung vor "+x.event_de:"Amtliche Unwetterwarnung")),
      text:rein(x.description_de||""),von:Date.parse(x.onset)||null,bis:Date.parse(x.expires)||null}))
    .sort((x,y)=>y.stufe-x.stufe||(x.von||0)-(y.von||0));
  const glatt=glaette(wx,jetzt);
  return {stufe:a.length?(a[0].stufe>=3?"rot":"orange"):glatt?"glatt":null,alerts:a.slice(0,2),glatt};
}
const dwdAktuell=()=>dwd&&Date.now()-dwdOk<3*3600e3?dwd:[];
// Warnungen stehen nur auf der Übersicht und auf „Wetter“ (die anderen Seiten bleiben frei – der Hinweis führt zu „Wetter“):
// Übersicht: rot als Band direkt vor dem Fehlerband des Saugroboters in der Mitte (saBand; die rechte Spalte verliert so keine
// Höhe), orange und Glätte kurz unter der Uhr · „Wetter“: oben mit dem ganzen Text. Beim Seitenwechsel zeichnet route() neu.
function warnungOrt(){const el=$("#warnung"), sb=$("#sa-band");if(el&&sb&&el.nextElementSibling!==sb)sb.before(el);}
const WARN_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/></svg>';
// was gerade gilt: w (warnungBerechnen) und je Hinweis L: b Titel, s Text (Band, „Wetter“), k kurz (Hinweis unter der Uhr), t ganzer Text
function warnListe(jetzt){
  const w=warnungBerechnen(jetzt,dwdAktuell(),wxRoh);
  const wann=a=>[a.von&&a.von>jetzt?"ab "+(bTag(a.von)===bTag(jetzt)?"":WT_KURZ[wTag(bTag(a.von))]+" ")+fmtT(a.von):"",a.bis?"bis "+(bTag(a.bis)===bTag(jetzt)?"":WT_KURZ[wTag(bTag(a.bis))]+" ")+fmtT(a.bis):""].filter(Boolean).join(" ");
  const kurz=t=>t.length>160?t.slice(0,159).replace(/\s+\S*$/,"")+" …":t;
  const L=w.alerts.map(a=>({b:a.titel,s:[wann(a),kurz(a.text)].filter(Boolean).join(" · "),k:wann(a)||"amtliche Warnung",t:a.text}));
  if(w.glatt)L.push({b:`Glätte möglich${w.glatt.t>jetzt+5*60e3?" ab "+fmtT(w.glatt.t):""}`,s:`um ${w.glatt.temp}° und Niederschlag – Wege, Brücken und Bahnsteige vorsichtig`,k:`um ${w.glatt.temp}° und Niederschlag`});
  return {w,L};
}
function warnungZeigen(){
  const el=$("#warnung");if(!el)return;
  const jetzt=Date.now(), {w,L}=warnListe(jetzt);
  const z=L.map(x=>`<span><b>${esc(x.b)}</b> <small${x.t?` title="${esc(x.t)}"`:""}>${esc(x.s)}</small></span>`);
  const p=seite||"start", ort=!L.length?"":p==="start"?(w.stufe==="rot"?"band":"uhr"):p==="wetter"?"wetter":"";
  const h=ort==="band"?`<a class="warn-a" href="#wetter">${z.join("")}</a>`:"";
  warnungOrt();
  el.className="warnung"+(w.stufe?" "+w.stufe:"");el.hidden=!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  // Übersicht: kurz unter der Uhr – der erste Hinweis, weitere als „+1“
  const u=$("#wx-hinweis");
  if(u){const x=L[0], hu=ort==="uhr"?`${WARN_SVG}<span><b>${esc(x.b)}</b><small>${esc(x.k)}${L.length>1?` · +${L.length-1}`:""}</small></span><i aria-hidden="true">›</i>`:"";
    if(u.hidden!==!hu)u.hidden=!hu;
    if(u._html!==hu){u.innerHTML=hu;u._html=hu;u.setAttribute("aria-label",hu?L.map(y=>y.b+": "+y.s).join(" · ")+" – antippen für Wetter":"");}}
  // „Wetter“: oben auf der Seite, mit dem ganzen Text (rot wie das Band der Übersicht)
  const ww=$("#wx-warn");
  // Sind die amtlichen Warnungen nicht abrufbar (und der letzte Stand älter als 3 h), sagt „Wetter“ das – sonst sähe
  // „keine Warnung“ genauso aus wie „Warnungen unbekannt“. Die Übersicht bleibt ruhig.
  const stumm=dwdFehl&&(!dwd||jetzt-dwdOk>=3*3600e3), fehlTxt=stumm&&p==="wetter"?`<span><small>Amtliche Warnungen ${dwdOk?"seit "+(bTag(dwdOk)===bTag(jetzt)?"":WT_KURZ[wTag(bTag(dwdOk))]+" ")+fmtT(dwdOk)+" Uhr ":"gerade "}nicht abrufbar</small></span>`:"";
  if(ww){const hw=ort==="wetter"?`${WARN_SVG}<span>${z.join("")}</span>${fehlTxt}<em>DWD · Open-Meteo</em>`:fehlTxt?`${WARN_SVG}${fehlTxt}`:"";
    ww.classList.toggle("rot",w.stufe==="rot");ww.classList.toggle("fehl",!!fehlTxt&&ort!=="wetter");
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
