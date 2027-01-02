// ---------- js/app.js, Teil „wetter“: Wetter (Open-Meteo) – jetzt, Stunden, 7 Tage, Sonne, Pollen, Regen-Hinweis ----------
/* ---------- Wetter (Open-Meteo, Aubing) ---------- */
let wxState=null, wxOk=0;
// Pollenflug (DWD, Oberbayern): heute, die stärksten 3 Arten mit Balken (0–3), Tooltip mit morgen
let pollen=null;
const POL_TXT={0.5:"sehr gering",1:"gering",1.5:"gering bis mittel",2:"mittel",2.5:"mittel bis hoch",3:"hoch"};
// Pollen heute als Text für die Kachel „Luft & Pollen“: die drei stärksten mit Stufe („Hasel gering, Erle mittel“)
function pollenText(){
  const t=pollen?.tage?.[berlinDay()];if(!t)return null;
  const hit=Object.entries(t).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,3);
  return {txt:hit.length?hit.map(([n,v])=>`${n} ${POL_TXT[v]||""}`.trim()).join(", "):"keine Belastung",hoch:hit.some(x=>x[1]>=2.5)};
}
function loadPollen(){getJSON("data/pollen.json").then(x=>{pollen=x;showLuft();nachholen("pollen",loadPollen,x);}).catch(e=>nachholen("pollen",loadPollen,false,e));}
loadPollen();
const WMO={0:"Klar",1:"Überwiegend klar",2:"Teils bewölkt",3:"Bedeckt",45:"Nebel",48:"Reifnebel",51:"Leichter Niesel",53:"Niesel",55:"Starker Niesel",56:"Gefrierender Niesel",57:"Gefrierender Niesel",61:"Leichter Regen",63:"Regen",65:"Starker Regen",66:"Eisregen",67:"Eisregen",71:"Leichter Schnee",73:"Schnee",75:"Starker Schnee",77:"Schneegriesel",80:"Regenschauer",81:"Regenschauer",82:"Heftige Schauer",85:"Schneeschauer",86:"Schneeschauer",95:"Gewitter",96:"Gewitter mit Hagel",99:"Gewitter mit Hagel"};
function wxIcon(code,day){
  if(code===0)return day?"sun":"moon";
  if(code===1||code===2)return day?"pday":"pnight";
  if(code===45||code===48)return "fog";
  if([51,53,55].includes(code))return "drizzle";
  if([56,57,66,67].includes(code))return "sleet";
  if([61,63,65,80,81,82].includes(code))return "rain";
  if([71,73,75,77,85,86].includes(code))return "snow";
  if(code>=95)return "thunder";
  return "cloud";
}
// Wind: Pfeil zeigt, wohin der Wind weht; Richtung als Herkunft (z. B. "aus SW")
const DIRS=["N","NO","O","SO","S","SW","W","NW"];
const windRicht=c=>DIRS[Math.round(((c.wind_direction_10m%360)+360)%360/45)%8];
// Pfeil in Windrichtung (wohin der Wind weht); dir = woher in Grad
const windPfeil=dir=>`<svg class="wpf" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${(Math.round(+dir||0)+180)%360}deg)"><path d="M12 3v18M12 3l-5 5.5M12 3l5 5.5"/></svg>`;
const ico=(code,day,label)=>`<svg ${label?`role="img" aria-label="${esc(label)}"`:'aria-hidden="true"'}><use href="#i-${wxIcon(code,day)}"/></svg>`;
// Sonnenauf- und -untergang gehören zur Grundabfrage (auch die einfache Rückfall-Abfrage liefert sie): Daraus kommt der Himmel (Morgen, Tag, Abend, Nacht)
const WX_URL="https://api.open-meteo.com/v1/forecast?latitude=48.15&longitude=11.41&current=temperature_2m,apparent_temperature,weather_code,is_day,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,is_day,wind_speed_10m,wind_direction_10m,wind_gusts_10m&timezone=Europe%2FBerlin&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset";
// wxRoh: letzte vollständige Antwort {d,c,h,iNow} – Abruf (loadWx) und Darstellung (wxZeigen) sind getrennt
let wxDaily=null, wxRoh=null;
// mit Werten für 7 Tage; lehnt die Quelle die erweiterte Abfrage ab, läuft das Wetter mit der einfachen weiter
async function wxAbruf(){
  try{return await getJSON(WX_URL+",precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max&forecast_days=8");}
  catch(e){if(e.message!=="400")throw e;return getJSON(WX_URL+"&forecast_days=4");}
}
// Sonnenzeiten aus dem Wetter für heute und die nächsten Tage merken (ms) – js/skin.js setzt damit beim nächsten Start
// sofort die richtigen Farben; fehlen sie, rechnet skin.js selbst
function sonneMerken(){
  const d=wxDaily;
  if(d&&Array.isArray(d.time)&&Array.isArray(d.sunrise)&&Array.isArray(d.sunset)){
    const heute=berlinDay(), m={}, ok=t=>typeof t==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(t);
    d.time.forEach((t,i)=>{if(typeof t==="string"&&t>=heute&&ok(d.sunrise[i])&&ok(d.sunset[i])){const a=berlinMs(t,d.sunrise[i].slice(11,16)),u=berlinMs(t,d.sunset[i].slice(11,16));if(a<u)m[t]=[a,u];}});
    if(Object.keys(m).length)store.set("sonne",m);
  }
  himmelMerken();   // auch ohne Sonnenzeiten: grauer Himmel bei trübem Wetter
}
// Trübes Wetter (bedeckt, Nebel, Niederschlag: Wettercode 3 und ab 45) macht den Himmel grau – gemerkt für js/skin.js (gilt 2 h),
// das danach den Himmel neu setzt
function himmelMerken(){
  const k=wxRoh?.c?.weather_code;
  if(Number.isFinite(k))store.set("himmel",{t:Date.now(),grau:k===3||k>=45});
  if(typeof themaSetzen==="function")themaSetzen();
}
// heutige Sonnenzeiten als "HH:MM" (aus dem Wetter, sonst gemerkt/gerechnet über js/skin.js)
function sonnenZeiten(){
  const d=wxDaily, i=d?.time?d.time.indexOf(berlinDay()):-1;
  if(d?.sunrise?.[i]&&d?.sunset?.[i])return {auf:d.sunrise[i].slice(11,16),unter:d.sunset[i].slice(11,16),morgen:d.sunrise[i+1]?d.sunrise[i+1].slice(11,16):""};
  if(typeof sonneHeute!=="function")return null;
  const z=sonneHeute();return {auf:fmtT(z[0]),unter:fmtT(z[1]),morgen:""};
}
// Kachel „Sonne“ (Seite „Wetter“): Auf- und Untergang, Balken vom Aufgang bis zum Untergang (hell bis jetzt, Marke = jetzt),
// darunter wie lange es noch hell ist und die Tageslänge; nach Sonnenuntergang der nächste Aufgang. Minütlich neu (Minutentakt).
function showSun(){
  const el=$("#sun");if(!el)return;
  const z=sonnenZeiten();if(!z){el.innerHTML=`<div class="wk-lab">Sonne</div><div class="empty">keine Sonnenzeiten</div>`;return;}
  const min=t=>+t.slice(0,2)*60+ +t.slice(3,5), a=min(z.auf), u=min(z.unter), n=min(nowHM());
  const dauer=m=>m<60?`${m} min`:`${Math.floor(m/60)} h ${String(m%60).padStart(2,"0")} min`;
  const hell=n>=a&&n<u, txt=n<a?`hell in ${dauer(a-n)}`:hell?`noch ${dauer(u-n)} hell`:z.morgen?`morgen hell ab ${z.morgen}`:"dunkel";
  const pr=n<a?0:n>=u?100:Math.round((n-a)/(u-a)*1000)/10;
  const h=`<div class="wk-lab">Sonne</div><div class="wk-sonne"><b><span>Aufgang</span>${esc(z.auf)}</b><b><span>Untergang</span>${esc(z.unter)}</b></div>`
    +`<div class="wk-bahn${hell?"":" aus"}"><i style="width:${pr}%"></i>${hell?`<u style="left:${pr}%"></u>`:""}</div><small>${esc(txt)} · Tag ${esc(dauer(u-a))}</small>`;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  el.title=`Sonnenaufgang ${z.auf}, Sonnenuntergang ${z.unter}, Tageslänge ${dauer(u-a)}`;
}
// 7 Tage ab heute (Seite „Wetter“): Symbol, Höchst/Tiefst, Regenwahrscheinlichkeit, Regenmenge, Wind bzw. Böen (ab 45 km/h orange)
function showWeek(){
  const el=$("#wx-week"), d=wxDaily;if(!el)return;
  if(!d?.time?.length||!wxRoh){el.hidden=true;el.innerHTML="";el._html="";return;}
  const i0=Math.max(0,d.time.indexOf(berlinDay())), z=x=>(Math.round(x*10)/10).toLocaleString("de-DE");
  const h=`<h3>7 Tage</h3><div class="tage">`+[...Array(7)].map((_,k)=>i0+k).filter(i=>d.time[i]).map((i,k)=>{
      const dt=new Date(d.time[i]+"T12:00:00"), p=d.precipitation_probability_max?.[i]||0, mm=d.precipitation_sum?.[i], g=Math.round(d.wind_gusts_10m_max?.[i]||0), w=Math.round(d.wind_speed_10m_max?.[i]||0);
      const wd=k===0?"Heute":k===1?"Morgen":dt.toLocaleDateString("de-DE",{weekday:"short"}).replace(".","");
      return `<div class="tg"><span class="wd">${wd}</span>${ico(d.weather_code[i],1,WMO[d.weather_code[i]])}<b>${Math.round(d.temperature_2m_max[i])}° <span>/ ${Math.round(d.temperature_2m_min[i])}°</span></b><u>${p>=20?p+" %":""}</u>`
        +(mm!=null?`<small>${mm>=0.1?z(mm)+" mm":"trocken"}</small>`:"")+(d.wind_speed_10m_max?`<small class="${g>=45?"sturm":""}">${g>=45?`Böen ${g}`:`Wind bis ${w}`}</small>`:"")+`</div>`;}).join("")+`</div>`;
  el.hidden=false;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
}
// Himmel, Sonne und Wetter an der Uhr minütlich – jedes für sich, ein Fehler in einem hält die anderen nicht auf
setInterval(()=>{for(const f of [typeof themaSetzen==="function"?themaSetzen:null,showSun,wxJetztZeigen])try{if(f)f();}catch(e){console.warn("Minutentakt:",e&&e.message);}},60000);
// Die Stundenwerte der Wetterquelle für Niederschlag gelten für die Stunde VOR ihrer Zeitmarke: Der Wert bei 14:00
// beschreibt 13–14 Uhr. regenAb(h,i) ist deshalb die Regenwahrscheinlichkeit der Stunde, die bei h.time[i] beginnt.
const istSchnee=k=>/^(7[1-7]|8[56])$/.test(String(k));   // Wettercode Schnee (Schneefall, Schneegriesel, Schneeschauer)
// Schnee in der Stunde ab Index i (Code am Stundenende, sonst am Anfang – wie regenAb und „Stündlich“)
const schneeStd=(h,i)=>[i+1,i].some(k=>istSchnee(h.weather_code?.[k]));
// Index der laufenden Stunde in den gemerkten Stundenwerten: der Abruf kann (bei Störungen bis 3 h) älter sein – dann nicht die
// Stunde des Abrufs nehmen, sonst nennt „Heute trocken bis …“ eine schon vergangene Stunde
function wxStunde(){
  if(!wxRoh)return 0;const n=Date.now(), i=wxRoh.h.time.indexOf(bTag(n)+"T"+fmtT(n).slice(0,2)+":00");
  return i>wxRoh.iNow?i:wxRoh.iNow;
}
const regenAb=(h,i)=>{const v=+h.precipitation_probability?.[i+1];return Number.isFinite(v)?Math.max(0,Math.min(100,Math.round(v))):0;};   // immer eine Zahl 0–100 (landet ungefiltert im HTML)
// Regen-Hinweis in der Statuszeile: Er kündigt nur den Beginn eines Niederschlags an („Regen ab 14:00“).
// Regnet es oder gilt die laufende Stunde als nass, verschwindet er – auch bei Dauerregen. Ein Beginn, der weniger
// als REGEN_PAUSE nach dem letzten Regen liegt, gehört noch zu diesem und wird nicht neu angekündigt (Schauertag).
const REGEN_AB=50, REGEN_PAUSE=3*3600e3, REGEN_WEIT=6;
let regenMerk=0;   // letzter nasser Abruf; zusätzlich im Gerätespeicher, damit er ein Neuladen übersteht
function regenHinweis(c,h,iNow,jetzt=Date.now()){
  // Der Wettercode der Quelle gilt jeweils für eine ganze Stunde und meldet oft „Regen“ ohne messbare Menge; er zählt
  // deshalb nur zusammen mit einer Menge für die laufende Stunde (fehlt die Angabe, zählt er allein). Der aktuelle
  // Code beschreibt in der ersten Viertelstunde noch die Stunde davor, darum zählt auch der Code am Stundenende.
  const nass=(c.precipitation||0)>0||regenAb(h,iNow)>=REGEN_AB||((c.weather_code>=51||h.weather_code?.[iNow+1]>=51)&&(h.precipitation?.[iNow+1]??1)>0);
  if(nass){regenMerk=jetzt;store.set("regenNass",jetzt);return null;}
  // ein Zeitpunkt in der Zukunft (Uhr verstellt) oder ein unlesbarer Wert zählt nicht
  const zuletzt=Math.max(0,...[regenMerk,store.get("regenNass",0)].filter(t=>typeof t==="number"&&t<=jetzt));
  for(let i=iNow+1;i<=iNow+REGEN_WEIT&&h.time[i];i++)if(regenAb(h,i)>=REGEN_AB){
    if(jetzt-jetzt%3600e3+(i-iNow)*3600e3-zuletzt<REGEN_PAUSE)return null;
    return {zeit:h.time[i].slice(11,16),t:berlinMs(h.time[i].slice(0,10),h.time[i].slice(11,16)),p:regenAb(h,i),schnee:schneeStd(h,i)};
  }
  return null;
}
// Abruf: merkt die Rohdaten (wxRoh), Zustand für Nachtanzeige und Fensterhinweis (wxState) und die Sonnenzeiten; gezeichnet wird in wxZeigen
// Antwort übernehmen: gerade geholt oder vom Gerät (gemerkt: true); t = Zeitpunkt des Abrufs, ersatz: Werte vom DWD (wxErsatz)
function wxSetzen(d,t,ersatz,gemerkt){
    if(!d||typeof d!=="object"||!d.current||!d.hourly||!Array.isArray(d.hourly.time)||!Array.isArray(d.hourly.temperature_2m))throw new Error(d.reason||"unvollständige Antwort");
    d.hourly.time=d.hourly.time.map(String);
    const h=d.hourly, c=d.current, nowH=String(c.time||"").slice(0,13);
    const iNow=Math.max(0,h.time.findIndex(t=>t.slice(0,13)===nowH));
    const dy=d.daily&&Array.isArray(d.daily.time)&&Array.isArray(d.daily.temperature_2m_max)&&Array.isArray(d.daily.temperature_2m_min)?d.daily:{time:[]};
    wxRoh={d,c,h,iNow,ersatz:!!ersatz};wxDaily=dy;wxOk=t;
    if(!gemerkt)store.set("wetter",{t,ersatz:!!ersatz,d});
    wxState={temp:Math.round(c.temperature_2m),code:c.weather_code,day:c.is_day,morgen:dy.time[1]?{max:Math.round(dy.temperature_2m_max[1]),min:Math.round(dy.temperature_2m_min[1]),pp:dy.precipitation_probability_max?.[1]||0}:null};
    sonneMerken();
    const rg=gemerkt?null:regenHinweis(c,h,iNow), pr=$("#pill-rain");   // Regen-Hinweis nur aus einem frischen Abruf
    if(pr){pr._rg=rg||null;if(rg)setPill(pr,"warn",`${rg.schnee?"Schnee":"Regen"} ab ${rg.zeit} · ${rg.p} %`);regenPille();}
    wxZeigen();showFenster();nightRefresh();
}
// Ersatzquelle, wenn Open-Meteo ausfällt: Messwerte und Vorhersage des DWD über Bright Sky (wie Warnungen und Radar), umgeformt in
// dieselbe Form. Es fehlen „gefühlt“ und die Sonnenzeiten (die rechnet js/skin.js).
const WX_ERSATZ="https://api.brightsky.dev/";
// Wettercode aus dem Symbol des DWD; ohne messbare Menge kein Regen
function wxDwdCode(w){
  const i=String(w.icon||""), mm=+w.precipitation||+w.precipitation_60||0;
  if(i==="thunderstorm")return 95;if(i==="hail")return 96;
  if(i==="snow"||i==="sleet")return mm>2?75:mm>.8?73:71;
  if(i==="rain")return mm>7.5?65:mm>2.5?63:61;
  if(i==="fog")return 45;
  return i.startsWith("clear")?0:i.startsWith("partly")?2:3;
}
function wxVomDwd(liste,jetztW,jetzt=Date.now()){
  const zahl=v=>Number.isFinite(v)?v:null, z=(Array.isArray(liste)?liste:[]).filter(w=>w&&Number.isFinite(w.temperature)&&Number.isFinite(Date.parse(w.timestamp)))
    .map(w=>({...w,ms:Date.parse(w.timestamp)})).map(w=>({...w,tag:bTag(w.ms),zeit:bTag(w.ms)+"T"+fmtT(w.ms).slice(0,2)+":00"}));
  if(z.length<24)throw new Error("unvollständige Antwort");
  // hell oder dunkel: aus dem Symbol, sonst aus den Sonnenzeiten von heute (auf wenige Minuten gleich)
  const s=typeof sonneHeute==="function"?sonneHeute():null, uhr=t=>{const [h,m]=fmtT(t).split(":");return h*60+ +m;};
  const hell=(w,t)=>/-day$/.test(w.icon||"")?1:/-night$/.test(w.icon||"")?0:s?+(uhr(t)>=uhr(s[0])&&uhr(t)<uhr(s[1])):1;
  const hourly={time:z.map(w=>w.zeit),temperature_2m:z.map(w=>w.temperature),precipitation:z.map(w=>zahl(w.precipitation)??0),
    precipitation_probability:z.map(w=>zahl(w.precipitation_probability)??((+w.precipitation||0)>0?100:0)),weather_code:z.map(wxDwdCode),is_day:z.map(w=>hell(w,w.ms)),
    wind_speed_10m:z.map(w=>zahl(w.wind_speed)??0),wind_direction_10m:z.map(w=>zahl(w.wind_direction)??0),wind_gusts_10m:z.map(w=>zahl(w.wind_gust_speed)??zahl(w.wind_speed)??0)};
  const std=bTag(jetzt)+"T"+fmtT(jetzt).slice(0,2)+":00", i=hourly.time.indexOf(std), n=z[i<0?0:i];
  const j=jetztW&&Number.isFinite(jetztW.temperature)?jetztW:null;   // Messung der nächsten Station; fehlt sie, der Stundenwert
  const current={time:std,temperature_2m:j?j.temperature:n.temperature,apparent_temperature:null,weather_code:wxDwdCode(j||n),is_day:hell(j||n,jetzt),precipitation:zahl((j||n).precipitation_10)??zahl((j||n).precipitation)??0,
    wind_speed_10m:zahl(j?.wind_speed_10)??zahl(n.wind_speed)??0,wind_direction_10m:zahl(j?.wind_direction_10)??zahl(n.wind_direction)??0,wind_gusts_10m:zahl(j?.wind_gust_speed_10)??zahl(n.wind_gust_speed)??0};
  // Tage: nur (fast) vollständige; Symbol: das schwerste der Tagesstunden mit Niederschlag, sonst das häufigste
  const daily={time:[],weather_code:[],temperature_2m_max:[],temperature_2m_min:[],precipitation_probability_max:[],precipitation_sum:[],wind_speed_10m_max:[],wind_gusts_10m_max:[]};
  for(const tag of new Set(z.map(w=>w.tag))){
    const k=z.map((w,x)=>w.tag===tag?x:-1).filter(x=>x>=0);if(k.length<20)continue;
    const w=n=>k.map(x=>hourly[n][x]), tags=k.filter(x=>+hourly.time[x].slice(11,13)>=7&&+hourly.time[x].slice(11,13)<=21).map(x=>hourly.weather_code[x]);
    const nass=tags.filter(c=>c>=51), oft=c=>tags.filter(x=>x===c).length;
    daily.time.push(tag);daily.weather_code.push(nass.length?Math.max(...nass):[...tags].sort((a,b)=>oft(b)-oft(a))[0]??3);
    daily.temperature_2m_max.push(Math.max(...w("temperature_2m")));daily.temperature_2m_min.push(Math.min(...w("temperature_2m")));
    daily.precipitation_probability_max.push(Math.max(...w("precipitation_probability")));daily.precipitation_sum.push(w("precipitation").reduce((a,b)=>a+b,0));
    daily.wind_speed_10m_max.push(Math.max(...w("wind_speed_10m")));daily.wind_gusts_10m_max.push(Math.max(...w("wind_gusts_10m")));
  }
  return {current,hourly,daily};
}
async function wxErsatz(){
  const ort="lat=48.15&lon=11.41&tz=Europe%2FBerlin", h=berlinDay();
  const [l,j]=await Promise.all([getJSON(`${WX_ERSATZ}weather?${ort}&date=${h}&last_date=${dnPlus(h,8)}`),getJSON(`${WX_ERSATZ}current_weather?${ort}`).catch(()=>null)]);
  return wxVomDwd(l?.weather,j?.weather);
}
// letzter Stand vom Gerät (höchstens 3 h alt): nach dem Neuladen steht das Wetter sofort da, auch wenn die Quelle gerade nicht antwortet
function wxGemerkt(){
  const g=store.get("wetter",null), t=+g?.t;
  if(!(Date.now()-t<3*3600e3)||t>Date.now()+60000)return;
  try{wxSetzen(g.d,t,g.ersatz,true);}catch(e){console.warn("Wetter (gemerkt):",e&&e.message);}
}
async function loadWx(){
  clearTimeout(window._wxRetry);   // ein eingeplanter Neuversuch erübrigt sich (Takt oder Rückkehr auf die Seite laden jetzt)
  await null;if(!wxRoh)wxGemerkt();   // „await“: beim Start erst, wenn das ganze Skript geladen ist
  try{wxSetzen(await wxAbruf(),Date.now());dsLive("wetter",true);}
  catch(e){
    console.warn("Wetter:",e&&e.message);dsLive("wetter",false,e);
    // kurzer Aussetzer: der letzte Stand reicht; sonst die Ersatzquelle (dort alle 15 min neu, wie sonst auch)
    if(!wxRoh||Date.now()-wxOk>(wxRoh.ersatz?10:30)*60000)try{wxSetzen(await wxErsatz(),Date.now(),true);return;}catch(e2){console.warn("Wetter (DWD):",e2&&e2.message);}
    // alte Anzeige zunächst behalten; in 2 Minuten erneut versuchen. Wird sie zu alt, steht das dabei (ab 30 min)
    // bzw. sie verschwindet ganz (ab 3 h) – ein Wetterbericht von gestern hilft nicht.
    const alt=Date.now()-wxOk, pr=$("#pill-rain");
    if(!wxRoh||alt>3*3600e3){wxRoh=null;wxDaily=null;wxState=null;if(pr){pr._rg=null;pr.hidden=true;}wxZeigen();nightRefresh();}
    else if(alt>30*60000){if(pr){pr._rg=null;pr.hidden=true;}wxZeigen();}
    // „zu viele Abfragen“ (429): nicht nachlegen, der 15-Minuten-Takt fragt wieder
    clearTimeout(window._wxRetry);if(e?.message!=="429")window._wxRetry=setTimeout(loadWx,120000);
  }
}
// Wetter als Satz für die Übersicht: „Trocken bis 14 Uhr“ / „Regen bis 16 Uhr“ (Wechsel in den nächsten 12 Stunden, ab REGEN_AB %)
function wxSatz(){
  if(!wxRoh)return null;
  const {c,h}=wxRoh, iNow=wxStunde(), schnee=istSchnee, nass=i=>regenAb(h,i)>=REGEN_AB;
  // Schnee oder Regen: aktueller Code oder Code der laufenden Stunde (Wert am Stundenende, wie regenHinweis und „Stündlich“);
  // die aktuelle Menge zählt nur, solange der Abruf aus dieser Stunde stammt
  const jetztNass=(iNow===wxRoh.iNow&&(c.precipitation||0)>0)||nass(iNow), wort=schnee(c.weather_code)||schnee(h.weather_code?.[iNow+1])?"Schnee":"Regen";
  for(let i=iNow+1;i<=iNow+12&&h.time[i];i++){
    if(nass(i)===jetztNass)continue;
    const u=+h.time[i].slice(11,13)+" Uhr";
    return jetztNass?{t:`${wort} bis ${u}`,s:"danach trocken"}
      :{t:`Trocken bis ${u}`,s:`danach ${schnee(h.weather_code?.[i+1])||schnee(h.weather_code?.[i])?"Schnee":"Regen"} ${regenAb(h,i)} %`};
  }
  return jetztNass?{t:WMO[c.weather_code]||wort,s:"die nächsten Stunden nass"}:{t:WMO[c.weather_code]||"Trocken",s:"trocken"};
}
const wxAltTxt=()=>wxRoh&&Date.now()-wxOk>30*60000?`<small class="wx-alt"> · Stand ${fmtT(wxOk)}</small>`:"";
const wxFehlTxt=()=>`Wetter ${wxOk?"seit "+fmtT(wxOk)+" Uhr nicht abrufbar":"gerade nicht abrufbar"}, neuer Versuch läuft.`;
// Wetter jetzt neben der Uhr (Übersicht): Symbol und Temperatur, antippen → „Wetter“; ist der Stand älter als 30 min, steht
// seine Uhrzeit klein darunter. Ohne Wetter (Abruf gescheitert, über 3 h alt) bleibt der Platz leer – „Wetter“ sagt, warum.
function wxJetztZeigen(){
  const el=$("#wx-jetzt");if(!el)return;
  let h="", lab="";
  if(wxRoh){const {c}=wxRoh, t=Math.round(c.temperature_2m), w=WMO[c.weather_code]||"Wetter", alt=Date.now()-wxOk>30*60000;
    h=`${ico(c.weather_code,c.is_day)}<b>${t}°</b>${alt?`<small class="wx-alt">Stand ${esc(fmtT(wxOk))}</small>`:""}`;
    lab=`Wetter jetzt: ${w}, ${t} Grad${alt?", Stand "+fmtT(wxOk):""} – antippen für Stunden und 7 Tage`;}
  if(el.hidden!==!h)el.hidden=!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;el.setAttribute("aria-label",lab);el.title=lab.replace(/ – .*$/,"");}
}
// Handy: Wetter jetzt, Uhr und Wetterhinweis stehen oben in der Mitte (#handy-kopf, über dem Fokus) – in der rechten Spalte kämen
// sie dort erst unter allem; breiter wieder zurück an ihren Platz
const HANDY=matchMedia("(max-width:699px)");
function handyOrt(){
  const k=$("#handy-kopf"), u=$(".uhr-z"), uhr=$("#clock"), wj=$("#wx-jetzt"), wh=$("#wx-hinweis");if(!k||!u||!uhr||!wj||!wh)return;
  if(HANDY.matches){if(wj.parentElement!==k)k.append(wj,uhr,wh);}
  else if(wj.parentElement===k){u.append(uhr,wj);u.after(wh);}
}
if(HANDY.addEventListener)HANDY.addEventListener("change",handyOrt);else HANDY.addListener?.(handyOrt);
handyOrt();
// Seite „Wetter“: oben vier Kacheln (jetzt groß · Wind · Sonne · Luft & Pollen), darunter die nächsten 12 Stunden (#wx-std: Symbol,
// Temperatur, Regen, Wind mit Richtung, Böen) – die 7 Tage zeichnet showWeek, das Regenradar js/radar.js, Hinweise (Glätte,
// Warnung orange) warnungZeigen
function wxSeiteZeigen(){
  const el=$("#wx"), es=$("#wx-std");if(!el)return;
  if(!wxRoh){const h=`<div class="box wk-fehl"><div class="empty">${esc(wxFehlTxt())}</div></div>`;if(el._html!==h){el.innerHTML=h;el._html=h;}
    if(es){es.hidden=true;es.innerHTML="";es._html="";}return;}
  const {c,h,iNow}=wxRoh, dy=wxDaily, s=wxSatz(), i0=dy.time?dy.time.indexOf(berlinDay()):-1;
  // Spalte „14:00“ = die Stunde 14–15 Uhr: Temperatur zu ihrem Beginn (Augenblickswert bei 14:00), Symbol und Regen aus den
  // Werten bei 15:00 – Wettercode und Niederschlag der Quelle gelten für die Stunde VOR ihrer Zeitmarke (wie regenAb)
  const codeAb=i=>h.weather_code?.[i+1]??h.weather_code?.[i];
  const hm=i0>=0?` · heute ${Math.round(dy.temperature_2m_max[i0])}° / ${Math.round(dy.temperature_2m_min[i0])}°`:"";
  const satz=s?s.t+(s.s&&s.s!=="trocken"?", "+s.s:""):"";
  const k1=`<div class="wk wk-jetzt"><div class="wk-gross">${ico(c.weather_code,c.is_day,WMO[c.weather_code])}<b>${Math.round(c.temperature_2m)}°</b><span>${esc(WMO[c.weather_code]||"")}</span></div>`
    +`<small>${esc((satz&&satz!==WMO[c.weather_code]?satz+" · ":"")+[c.apparent_temperature!=null?"gefühlt "+Math.round(c.apparent_temperature)+"°":"",hm.replace(/^ · /,"")].filter(Boolean).join(" · "))}${wxRoh.ersatz?" · Quelle DWD":""}${wxAltTxt()}</small></div>`;
  let k2="";
  if(c.wind_speed_10m!=null){const g=Math.round(c.wind_gusts_10m||0), gm=i0>=0&&dy.wind_gusts_10m_max?Math.round(dy.wind_gusts_10m_max[i0]||0):null;
    k2=`<div class="wk${g>=50?" wa":""}"><div class="wk-lab">Wind</div><div class="wk-wert">${windPfeil(c.wind_direction_10m)}${Math.round(c.wind_speed_10m)} km/h <i>aus ${esc(windRicht(c))}</i></div>`
      +`<small>Böen ${g}${gm!=null?` · heute bis ${gm} km/h`:" km/h"}</small></div>`;}
  const k3=`<div class="wk" id="sun"></div>`, k4=`<div class="wk" id="luft"></div>`;
  // 12 Stunden ab jetzt: je Spalte eine Stunde, Zeilen Zeit · Symbol · Temperatur · Regen · Wind · Böen
  const ii=[iNow,...h.time.map((t,i)=>i).filter(i=>i>iNow).slice(0,11)];
  const reihe=(lab,f)=>`<span class="rl">${lab}</span>`+ii.map(f).join("");
  const rp=i=>{const p=regenAb(h,i);return `<span class="r${p?"":" n"}"><i><b style="height:${Math.min(100,p)}%"></b></i>${p} %</span>`;};
  const std=reihe("",i=>`<span class="z${i===iNow?" j":""}">${i===iNow?"Jetzt":esc(h.time[i].slice(11,16))}</span>`)
    +reihe("",i=>i===iNow?ico(c.weather_code,c.is_day,WMO[c.weather_code]):ico(codeAb(i),h.is_day?.[i],WMO[codeAb(i)]))
    +reihe("Temp.",i=>`<span class="t">${Math.round(i===iNow?c.temperature_2m:h.temperature_2m[i])}°</span>`)
    +`<span class="sep"></span>`+reihe("Regen",rp)
    +(Array.isArray(h.wind_speed_10m)?`<span class="sep"></span>`+reihe('Wind <small>km/h</small>',i=>`<span class="w">${windPfeil(h.wind_direction_10m?.[i])}${Math.round(h.wind_speed_10m[i]||0)}</span>`)
      // Böen: Open-Meteo meldet je Stunde das Maximum der Stunde davor – für die Spalte 14:00 (14–15 Uhr) also den Wert um 15:00
      +reihe("Böen",i=>{const g=Math.round((i===iNow?c.wind_gusts_10m:null)??h.wind_gusts_10m?.[i+1]??h.wind_gusts_10m?.[i]??0);return `<span class="g${g>=50?" wa":""}">${g}</span>`;}):"");
  const html=`<div class="wk4">${k1}${k2}${k3}${k4}</div>`, hs=`<h3>Stündlich</h3><div class="wk-std-w"><div class="wk-std">${std}</div></div>`;
  if(el._html!==html){el.innerHTML=html;el._html=html;}
  if(es){es.hidden=false;if(es._html!==hs){es.innerHTML=hs;es._html=hs;}}
}
function wxZeigen(){wxJetztZeigen();wxSeiteZeigen();showSun();showLuft();showWeek();try{warnungZeigen();}catch{}}   // Glätte-Hinweis hängt am Wetter
loadWx();setInterval(()=>{if(!document.hidden)loadWx();},15*60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-wxOk>5*60000)loadWx();});
// Luftqualität (Open-Meteo, Europäischer Luftqualitätsindex): 0–20 sehr gut … ab 60 schlecht → Wetterfeld rot
let luft=null, luftOk=0;
const LUFT_ST=[[20,"sehr gut"],[40,"gut"],[60,"mäßig"],[80,"schlecht"],[100,"sehr schlecht"],[1e9,"extrem schlecht"]];
const luftAktuell=()=>luft&&Date.now()-luftOk<3*3600e3&&luft.european_aqi!=null?luft:null;
const luftStufe=v=>{const i=LUFT_ST.findIndex(x=>v<x[0]);return i<0?LUFT_ST.length-1:i;};
// Kachel „Luft & Pollen“ (Seite „Wetter“): Luftqualitätsindex (mäßig orange, ab schlecht rot), Feinstaub, Ozon, NO₂ und die
// Pollen von heute (ab mittel bis hoch orange)
function showLuft(){
  const el=$("#luft");if(!el)return;
  const c=luftAktuell(), p=pollenText(), r=x=>x==null?"–":Math.round(x);
  let kl="wk", w, u=[];
  if(c){const k=luftStufe(c.european_aqi);kl+=k>=3?" rot":k===2?" wa":"";
    w=`<div class="wk-wert">LQI ${Math.round(c.european_aqi)} <i>${esc(LUFT_ST[k][1])}</i></div>`;u.push(`Feinstaub ${r(c.pm2_5)} · Ozon ${r(c.ozone)} · NO₂ ${r(c.nitrogen_dioxide)}`);}
  else w=`<div class="wk-wert"><i>Luft gerade nicht abrufbar</i></div>`;
  const ph=p?`<small class="${p.hoch?"wa":""}">Pollen: ${esc(p.txt)}</small>`:"";
  const h=`<div class="wk-lab">Luft &amp; Pollen</div>${w}${u.length?`<small>${esc(u.join(""))}</small>`:""}${ph}`;
  if(el.className!==kl)el.className=kl;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  el.title=c?`Luftqualitätsindex (0–20 sehr gut, ab 60 schlecht) · Feinstaub ${r(c.pm2_5)}, Ozon ${r(c.ozone)}, NO₂ ${r(c.nitrogen_dioxide)} µg/m³`:"";
}
async function loadLuft(){
  let fehler=null;
  try{const d=await getJSON("https://air-quality-api.open-meteo.com/v1/air-quality?latitude=48.15&longitude=11.41&current=european_aqi,pm10,pm2_5,nitrogen_dioxide,ozone&timezone=Europe%2FBerlin");
    if(d.current&&Number.isFinite(+d.current.european_aqi)){luft=d.current;luftOk=Date.now();dsLive("luft",true);}else throw new Error("unerwartete Antwort");}catch(e){fehler=e;dsLive("luft",false,e);}
  nachholen("luft",loadLuft,!fehler,fehler);
  showLuft();
}
loadLuft();setInterval(()=>{if(!document.hidden)loadLuft();},30*60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-luftOk>30*60000)loadLuft();});   // nach längerer Pause nicht bis zum nächsten Takt warten
