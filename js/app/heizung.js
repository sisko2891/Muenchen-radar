// ---------- js/app.js, Teil „heizung“: Heizung (tado über den eigenen Dienst) – Räume, Fenster-Hinweis, Feuchte und Lüften ----------
/* ---------- Heizung (tado über eigenen Dienst, Passwort serverseitig geprüft) ---------- */
const HEAT_KEY="heizungPass";
let heatUrl=null, heatData=null, heatPending={}, heatLogin=null, heatSeq=0, heatZuletzt=0;   // heatSeq: zählt Eingaben – ein Abruf von davor ist überholt · heatZuletzt: letzter Abruf
const f1=v=>v==null?"–":(Math.round(v*10)/10).toLocaleString("de-DE",{minimumFractionDigits:1,maximumFractionDigits:1});
async function heatCall(path,body){
  const r=await fetchT(heatUrl+path,{method:body?"POST":"GET",cache:"no-store",
    headers:{"X-Castle-Pass":store.get(HEAT_KEY,""),"X-Castle-Geraet":GERAET,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d.error||("Fehler "+r.status));e.status=r.status;e.data=d;throw e;}
  return d;
}
function heatMsg(html){const m=$("#heat-msg");if(!m)return;m.hidden=!html;m.innerHTML=html||"";}
// Antwort des Heizungsdienstes prüfen: Übernommen wird nur eine Liste von Räumen – alles andere gilt als Störung
// (der bisherige Stand bleibt stehen), statt die Anzeige mit einem Programmfehler anzuhalten.
function heatGut(d){
  if(!d||!Array.isArray(d.raeume))throw new Error("unerwartete Antwort");
  d.raeume=d.raeume.filter(r=>r&&typeof r==="object"&&r.id!=null);
  if(isNaN(Date.parse(d.stand)))d.stand=new Date().toISOString();
  d.automatik=haSauber(d.automatik);   // Automatik (Nacht, Abwesenheit, Sommer) – null: Dienst ohne Automatik, der Kasten fehlt
  return d;
}
// eingabe: Name des Raums, dessen Einstellung gerade scheiterte – sie wird nicht wiederholt (nur das Lesen läuft von selbst weiter)
function heatFail(e,eingabe){
  if(e.status===401){store.set(HEAT_KEY,"");heatData=null;$("#heat-form").hidden=false;$("#heat-err").textContent=`Passwort falsch${e.data?.rest!=null?` (noch ${e.data.rest} Versuche)`:""}`;renderHeat();return;}
  if(e.status===429&&e.data?.bis){heatMsg(`Zu viele Fehlversuche, gesperrt bis ${fmtT(e.data.bis)}.`);return;}
  if(e.status===409){heatData=null;renderHeat();
    if(heatLogin)return;   // Anmeldung läuft gerade: Hinweis mit dem Link stehen lassen
    const g=e.data?.grund;const why=g?` (Verbindung getrennt am ${new Date(g.at).toLocaleString("de-DE",{timeZone:"Europe/Berlin",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}, tado meldet: ${esc(g.why)})`:"";
    heatMsg(`tado ist nicht verbunden${why}. <button class="btn" type="button" id="heat-connect">tado verbinden</button>`);$("#heat-connect").onclick=heatConnect;return;}
  heatMsg(eingabe?`${esc(eingabe)} nicht geändert: ${esc(errTxt(e))}. Bitte noch einmal tippen.`:esc(errTxt(e))+" – neuer Versuch gleich.");
}
// Raumwerte älter als HEAT_ALT: Steuern und Übersicht zeigen sie grau und nennen den Stand (statt „live“ bzw. gar nichts)
const HEAT_ALT=20*60000;
const heatAlt=()=>!!heatData&&Date.now()-Date.parse(heatData.stand)>HEAT_ALT;
const heatStandTxt=()=>{const t=Date.parse(heatData.stand);return (bTag(t)===bTag(Date.now())?"":new Date(t).toLocaleDateString("de-DE",{timeZone:"Europe/Berlin",weekday:"short",day:"numeric",month:"numeric"})+" ")+fmtT(t);};
const heatLoginStop=()=>{clearInterval(heatLogin);heatLogin=null;};
async function heatConnect(){
  try{const d=await heatCall("/login/start",{});
    heatMsg(`1. <a href="${esc(safeUrl(d.link))}" target="_blank" rel="noopener noreferrer">Diesen Link öffnen</a> und bei tado bestätigen (5 Minuten gültig).<br>2. Danach hierher zurück, die Verbindung wird automatisch erkannt.`);
    heatLoginStop();const until=Date.now()+(Number.isFinite(+d.gueltig)&&+d.gueltig>0?Math.min(+d.gueltig,900):300)*1000;
    heatLogin=setInterval(async()=>{
      try{const p=await heatCall("/login/poll",{});
        if(p.fertig){heatLoginStop();heatMsg("");loadHeat();}
        else if(p.abgelaufen||Date.now()>until){heatLoginStop();heatMsg(`Zeit abgelaufen. <button class="btn" type="button" id="heat-connect">Erneut verbinden</button>`);$("#heat-connect").onclick=heatConnect;}
      }catch(e){if(e.status===401||e.status===429||Date.now()>until){heatLoginStop();heatFail(e);}}   // einzelner Aussetzer: weiter warten
    },5000);
  }catch(e){heatFail(e);}
}
/* Hinweise aus den Heizungsdaten. Der Heizungsdienst merkt sich je Raum, seit wann tado ein offenes Fenster meldet
   (bzw. der Raum danach weiter auskühlt) und seit wann die Luftfeuchte über 65 % liegt (feuchtSeit, bis unter 63 %, beides nach
   dem gerundeten Wert wie hier).
   Luftfeuchte (nach dem angezeigten, gerundeten Wert): unter FEUCHT_WA grün, ab FEUCHT_WA orange, ab FEUCHT_BA rot (Raumzeilen und
   Raumkarten). „Lüften“ (Hinweis am Raum und Lüftungsband) ab LUEFT_AB, weg erst unter LUEFT_BIS (gegen Flackern an der Grenze) –
   nicht, solange im Raum ein Fenster offen ist (Fenster-Pause, „Fenster offen“, „Fenster offen?“): dort wird schon gelüftet. */
const FENSTER_MIN=10, AUSSEN_KALT=10;   // Minuten, °C
const FEUCHT_WA=60, FEUCHT_BA=70, LUEFT_AB=65, LUEFT_BIS=63;   // % Luftfeuchte
const dauerTxt=ms=>{const m=Math.max(0,Math.round(ms/60000));return m<60?`${m} min`:`${Math.floor(m/60)} h ${String(m%60).padStart(2,"0")}`;};
// Fenster seit mindestens FENSTER_MIN offen und draußen kälter als AUSSEN_KALT (ohne Wetterdaten zählt nur das Fenster);
// nur mit frischen Heizungsdaten (höchstens 15 min alt)
function fensterWarnung(){
  if(!heatData?.raeume||!(Date.now()-Date.parse(heatData.stand)<15*60000))return null;
  const aussen=typeof wxState!=="undefined"&&wxState?wxState.temp:null;
  if(aussen!=null&&aussen>=AUSSEN_KALT)return null;
  const r=heatData.raeume.filter(x=>x.fensterOffen&&x.fensterSeit&&Date.now()-x.fensterSeit>=FENSTER_MIN*60000).sort((a,b)=>a.fensterSeit-b.fensterSeit);
  // Räume, für die tado nichts mehr meldet (die aber weiter auskühlen), bekommen ein Fragezeichen
  return r.length?{raeume:r,aussen,seit:r[0].fensterSeit,namen:r.map(x=>x.name+(x.fenster?"":"?")).join(", ")}:null;
}
// Hinweis in der rechten Spalte der Übersicht; Antippen zeigt die Heizung (Seite „Steuern“)
function showFenster(){
  const p=$("#pill-fenster"), w=fensterWarnung();if(!p)return;
  p.hidden=!w;
  // das Feste zuerst: Wird der Hinweis aus Platzgründen gekürzt, bleibt lesbar, worum es geht
  if(w)setPill(p,"bad",`Fenster offen: ${w.namen} · seit ${dauerTxt(Date.now()-w.seit)}${w.aussen!=null?` · draußen ${w.aussen}°`:""}`);
  if(typeof nightRefresh==="function")nightRefresh();
  katzinger();
}
binde("#pill-fenster","click",()=>{zeige("steuern");loadHeat();});
anzeigeTakt("showFenster",60e3,()=>showFenster());
function renderHeat(){
  showFenster();
  if(uebBereit)zuhauseZeigen();   // kompakte Anzeige „Zuhause“ auf der Übersicht
  try{absenkBand();}catch{}   // laufende/nächste Absenkung mit „Wir sind da“
  try{haZeigen();}catch(e){console.warn("Automatik:",e&&e.message);}   // Kasten „Automatik“ unter den Räumen (absenkung.js)
  const box=$("#heat");if(!box||!$("#heat-rooms"))return;
  if(!heatUrl){box.hidden=true;return;}
  box.hidden=false;
  const pass=store.get(HEAT_KEY,"");
  if(!pass){$("#heat-form").hidden=false;$("#heat-stamp").textContent="";$("#heat-rooms").innerHTML='<div class="empty">Die Heizung ist mit einem eigenen Passwort geschützt.</div>';return;}
  $("#heat-form").hidden=true;
  if(!heatData){$("#heat-rooms").innerHTML="";return;}
  const alt=heatAlt();
  // Anwesenheit wird in der tado-App umgestellt; hier nur der Hinweis, falls tado auf „abwesend“ steht
  $("#heat-stamp").textContent=(heatData.zuhause===false?"abwesend · ":"")+(heatData.gedrosselt?"tado-Limit · Stand ":alt?"nicht aktuell · Stand ":"live · ")+heatStandTxt();
  $("#heat-rooms").classList.toggle("alt",alt);
  $("#heat-rooms").innerHTML=heatData.raeume.map(r=>{
    const pend=heatPending[r.id];const soll=pend!=null?pend.t:r.soll;
    const heating=(r.leistung||0)>0;
    const feucht=raumFeucht(r), pause=raumPause(r), fs=feuchteStufe(r), fw=feuchteWert(r);
    return `<div class="room ${heating?"heating":""} ${r.an||pend?"":"off"} ${pend?.busy?"busy":""} ${feucht?"feucht":""} ${fs?"fe-"+fs:""}" data-z="${esc(r.id)}" title="${esc(r.name)}${heating?` · heizt mit ${Math.round(r.leistung)} %`:""}${feucht?` · ${feuchtTitel(r)}`:""}">
      <span class="nm">${esc(r.name)}</span><span class="tp">${f1(r.ist)}°</span>
      <span class="sub">${fw!=null?fw+" % Feuchte":""}</span>
      ${heatNicht[r.id]?'<span class="badge nicht">nicht geändert</span>':r.ab?`<span class="badge ab" title="${esc(abMarke()[1])}">${esc(abMarke()[0])}</span>`:pause?`<span class="badge" title="Fenster offen: Heizung bis ${fmtT(pause.bis)} aus, danach ${pause.danach!=null?"wieder "+f1(pause.danach)+"°":"wieder nach Zeitplan"}">Fenster · bis <span class="nw">${fmtT(pause.bis)}</span></span>`
        :r.fenster?'<span class="badge">Fenster offen</span>':r.fensterOffen?'<span class="badge frage">Fenster offen?</span>':feucht?'<span class="badge lueften">lüften</span>':""}
      <div class="rc"><div class="ctl tmp"><button class="rb" data-a="minus" aria-label="${esc(r.name)} kälter">−</button><span class="sv">${soll!=null?f1(soll)+"°":"aus"}</span><button class="rb" data-a="plus" aria-label="${esc(r.name)} wärmer">+</button></div>
      <div class="ctl">${r.an?'<button class="rb sm" data-a="off">Aus</button>':""}${r.manuell?'<button class="rb sm" data-a="auto">Zeitplan</button>':""}</div></div>
      ${heating?`<span class="bar" style="width:${Math.min(100,Math.max(8,r.leistung))}%"></span>`:""}</div>`;
  }).join("");
  $("#heat-rooms").querySelectorAll(".room").forEach(el=>{
    const id=+el.dataset.z;
    el.querySelectorAll("button").forEach(b=>b.onclick=()=>heatTipp(id,b.dataset.a));
  });
}
// Luftfeuchte eines Raums wie angezeigt (ganze Prozent), ohne Wert null
const feuchteWert=r=>{const v=r?.feuchte;if(v==null||v===""||typeof v==="boolean")return null;const n=+v;return Number.isFinite(n)&&n>=0&&n<=100?Math.round(n):null;};
// Stufe für die Farbe: "ok" (unter 60 %), "wa" (ab 60 %), "ba" (ab 70 %), "" ohne Wert
const feuchteStufe=r=>{const f=feuchteWert(r);return f==null?"":f>=FEUCHT_BA?"ba":f>=FEUCHT_WA?"wa":"ok";};
// zu feucht mit Hysterese: an ab LUEFT_AB, aus erst unter LUEFT_BIS – allein nach diesen Schwellen der Seite (eine Regel). Der Merker
// des Heizungsdienstes (feuchtSeit, gleiche Schwellen) zählt nur, wenn ein Raum in dieser Sitzung zum ersten Mal mit einem Wert
// dazwischen kommt (nach dem Neuladen): dann als „war schon an“. Danach bleibt der eigene Zustand (auch „war aus“) stehen.
const lueftAn={};
function raumLueftet(r){
  const f=feuchteWert(r), k=String(r?.id);
  if(f==null||f<LUEFT_BIS)lueftAn[k]=false;else if(f>=LUEFT_AB)lueftAn[k]=true;else if(!(k in lueftAn))lueftAn[k]=!!r.feuchtSeit;
  return !!lueftAn[k];
}
const fensterAuf=r=>!!(r.fenster||r.fensterOffen||raumPause(r));
// Hinweis „lüften“ am Raum und im Lüftungsband: zu feucht (mit Hysterese) und kein Fenster offen
const raumFeucht=r=>raumLueftet(r)&&!fensterAuf(r);
const feuchtTitel=r=>`${feuchteWert(r)} % Luftfeuchte${r.feuchtSeit&&Date.now()-r.feuchtSeit>=60000?`, seit ${dauerTxt(Date.now()-r.feuchtSeit)} über 65 %`:""} – lüften`;
// Fenster-Pause des Heizungsdienstes: Heizung kurz aus, danach die vorige Einstellung
const raumPause=r=>r.pause&&Number.isFinite(r.pause.bis)&&r.pause.bis>Date.now()?{bis:r.pause.bis,danach:Number.isFinite(r.pause.danach)?r.pause.danach:null}:null;
// Ein Tipp auf −/+ (bzw. „Aus“/„Zeitplan“) eines Raums – auf „Steuern“ und in „Zuhause“ auf der Übersicht derselbe Weg:
// −/+ in 0,5er-Schritten (5–25 °C) gebündelt – erst 1,2 s nach dem letzten Tipp geht EIN /set an den Heizungsdienst; „Aus“ und
// „Zeitplan“ sofort. Jeder Eingriff an der Wand gibt den Raum aus einer laufenden Absenkung frei (Heizungsdienst).
function heatTipp(id,a){
  const r=heatData?.raeume?.find(x=>x.id===id);if(!r||!store.get(HEAT_KEY,""))return;
  clearTimeout(heatPending[id]?.timer);delete heatNicht[id];
  if(a==="off"||a==="auto"){const p=heatPending[id]={t:a==="off"?null:r.soll,busy:true};renderHeat();return heatAct("/"+a,{zone:id},id,p);}
  if(a!=="plus"&&a!=="minus")return;
  const ps=r.pause&&Number.isFinite(r.pause.bis)&&r.pause.bis>Date.now()?(Number.isFinite(r.pause.soll)?r.pause.soll:Number.isFinite(r.pause.danach)?r.pause.danach:null):null;   // Einstellung von vor der Fenster-Pause
  const cur=heatPending[id]?.t??r.soll??ps??(r.ist!=null?Math.round(r.ist*2)/2:20);
  const t=Math.min(25,Math.max(5,cur+(a==="plus"?.5:-.5)));
  const p=heatPending[id]={t};
  p.timer=setTimeout(()=>{if(heatPending[id]!==p)return;p.busy=true;renderHeat();heatAct("/set",{zone:id,temp:t},id,p);},1200);
  renderHeat();
}
let heatGesetzt={};   // Raum → Zeitpunkt, zu dem der Heizungsdienst eine Eingabe bestätigt hat (Übersicht: kurz „gesetzt“)
let heatNicht={};     // Raum → Zeitpunkt einer gescheiterten Eingabe (1 min lang Marke „nicht geändert“ am Raum)
async function heatAct(path,body,zone,p){
  heatSeq++;
  try{const d=heatGut(await heatCall(path,body));if(!p||heatPending[zone]===p){if(!d.automatik&&heatData?.automatik)d.automatik=heatData.automatik;   // Antwort ohne Automatik: den bekannten Stand behalten
      heatData=d;heatMsg("");if(zone!=null)heatGesetzt[zone]=Date.now();}}
  catch(e){
    // Meldung immer im Bild (der Platz über den Räumen kann am Handy weggeblättert sein), dazu die Marke am Raum
    const name=String(heatData?.raeume?.find(r=>r.id===zone)?.name||"Heizung"), neuer=p&&heatPending[zone]!==p;   // neuer: schon weitergetippt
    heatFail(e,name);
    if(!neuer){toast(`${name} nicht geändert: ${errTxt(e)}`);heatNicht[zone]=Date.now();
      setTimeout(()=>{if(Date.now()-(heatNicht[zone]||0)>=59e3){delete heatNicht[zone];renderHeat();}},60e3);}}
  heatSeq++;
  if(zone!=null&&(!p||heatPending[zone]===p))delete heatPending[zone];   // nur die eigene Eingabe abräumen, nicht eine neuere
  renderHeat();
}
async function loadHeat(){
  if(!heatUrl){try{heatUrl=dienstAdresse((await getJSON("data/heizung.json")).url)||null;}catch{heatUrl=null;}}
  if(!heatUrl||!store.get(HEAT_KEY,"")){renderHeat();return;}
  if($("#heat")?.hidden)renderHeat();   // Feld sofort zeigen, nicht erst nach der ersten Antwort
  if(Object.keys(heatPending).length)return; // während einer Eingabe nicht überschreiben
  const seq=heatSeq;heatZuletzt=Date.now();
  try{const d=heatGut(await heatCall("/status"));if(seq===heatSeq&&!Object.keys(heatPending).length){heatData=d;heatMsg("");}}catch(e){heatFail(e);}
  renderHeat();absenkPruefen();if(uebBereit)uebersichtZeigen();   // Zeitleiste: Absenkung
}
binde("#heat-form","submit",async e=>{
  e.preventDefault();store.set(HEAT_KEY,$("#heat-pin").value);$("#heat-pin").value="";$("#heat-err").textContent="Prüfe…";
  await loadHeat();if(store.get(HEAT_KEY,""))$("#heat-err").textContent="";
});
loadHeat();
// regelmäßig aktualisieren: tagsüber auf der Seite „Steuern“ alle 2 Minuten, sonst („Zuhause“ auf der Übersicht, Fenster-Hinweis,
// Absenkplan) alle 6 Minuten – Temperaturen ändern sich langsam, tado begrenzt die Abfragen. Nachts ebenfalls alle 6 Minuten; ganz
// ohne Abruf gäbe es keine Hinweise auf offene Fenster. Der Absenkplan braucht einen Stand von höchstens 10 min (absenkBereit).
// Das Öffnen von „Steuern“ lädt sofort (route). Gezählt wird ab dem letzten Abruf, gleich woher er kam.
const heatTakt=()=>{const night=nachtAktiv();return !night&&seite==="steuern"?2*60000:6*60000;};
setInterval(()=>{if(document.hidden)return;if(Date.now()-heatZuletzt>=heatTakt()-10000)loadHeat();},60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadHeat();});
