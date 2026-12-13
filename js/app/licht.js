// ---------- js/app.js, Teil „licht“: Licht (Philips Hue über den eigenen Dienst) ----------
/* ---------- Licht (Philips Hue, eigener Dienst und eigenes Passwort) ---------- */
const LICHT_KEY="lichtPass";
const LICHT_AUSBLENDEN=["badezimmer","balkon","flur","wohnung"];   // Bereiche, die im Licht-Feld nicht angezeigt und bei „Licht N an“ nicht gezählt werden („Alles aus“ schaltet sie mit)
const LICHT_REIHENFOLGE=["küche","wohnzimmer","arbeitszimmer","schlafzimmer"]; // weitere Bereiche danach
let lichtUrl=null, lichtData=null, lichtBusy={}, lichtPoll=null, lichtSeq=0;   // lichtSeq: zählt Eingaben – ein Abruf von davor ist überholt
const BULB='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
async function lichtCall(path,body){
  const r=await fetchT(lichtUrl+path,{method:body?"POST":"GET",cache:"no-store",
    headers:{"X-Castle-Pass":store.get(LICHT_KEY,""),"X-Castle-Geraet":GERAET,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d.error||("Fehler "+r.status));e.status=r.status;e.data=d;throw e;}
  return d;
}
function lichtMsg(h){const m=$("#licht-msg");if(!m)return;m.hidden=!h;m.innerHTML=h||"";}
// wie bei der Heizung: nur eine Liste von Bereichen übernehmen, fehlende Angaben auffüllen
function lichtGut(d){
  if(!d||!Array.isArray(d.bereiche))throw new Error("unerwartete Antwort");
  d.bereiche=d.bereiche.filter(b=>b&&typeof b==="object"&&typeof b.id==="string")
    .map(b=>({...b,name:String(b.name??"Bereich"),szenen:Array.isArray(b.szenen)?b.szenen.filter(z=>z&&typeof z==="object"):[]}));
  if(isNaN(Date.parse(d.stand)))d.stand=new Date().toISOString();
  return d;
}
function lichtFail(e){
  if(e.status===401){store.set(LICHT_KEY,"");lichtData=null;$("#licht-err").textContent=`Passwort falsch${e.data?.rest!=null?` (noch ${e.data.rest} Versuche)`:""}`;renderLicht();return;}
  if(e.status===429&&e.data?.bis){lichtMsg(`Zu viele Fehlversuche, gesperrt bis ${fmtT(e.data.bis)}.`);return;}
  if(e.status===409){lichtData=null;renderLicht();
    if(lichtPoll)return;   // Anmeldung läuft gerade: Hinweis mit dem Link stehen lassen
    lichtMsg(`Hue ist nicht verbunden. <button class="btn" type="button" id="licht-connect">Hue verbinden</button>`);$("#licht-connect").onclick=lichtConnect;return;}
  lichtMsg(esc(errTxt(e)));
}
const lichtPollStop=()=>{clearInterval(lichtPoll);lichtPoll=null;};
async function lichtConnect(){
  try{const d=await lichtCall("/login/start",{});
    lichtMsg(`1. <a href="${esc(safeUrl(d.link))}" target="_blank" rel="noopener noreferrer">Bei Philips Hue anmelden und zustimmen</a> (10 Minuten gültig).<br>2. Danach hierher zurück, die Verbindung wird automatisch erkannt.`);
    lichtPollStop();const until=Date.now()+10*60e3;
    lichtPoll=setInterval(async()=>{
      try{lichtData=lichtGut(await lichtCall("/status"));lichtPollStop();lichtMsg("");renderLicht();}
      catch(e){if(e.status===401||e.status===429||Date.now()>until){lichtPollStop();lichtFail(e);}}   // „noch nicht verbunden“ oder ein Aussetzer: weiter warten
    },5000);
  }catch(e){lichtFail(e);}
}
function renderLicht(){
  if(uebBereit)zuhauseZeigen();
  const box=$("#licht");if(!box||!$("#licht-list"))return;
  if(!lichtUrl){box.hidden=true;return;}
  box.hidden=false;
  const pass=store.get(LICHT_KEY,"");
  $("#licht-form").hidden=!!pass;
  $("#licht-aus").hidden=!lichtData;
  if(!pass){$("#licht-list").innerHTML='<div class="empty">Das Licht ist mit einem eigenen Passwort geschützt.</div>';$("#licht-stamp").textContent="";return;}
  if(!lichtData){$("#licht-list").innerHTML="";return;}
  $("#licht-stamp").textContent="live · "+new Date(lichtData.stand).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"});
  if(lichtTouch){lichtDirty=true;return;}   // Finger liegt gerade auf einem Regler: erst danach neu zeichnen
  const rang=b=>{const i=LICHT_REIHENFOLGE.indexOf(b.name.trim().toLowerCase());return i<0?99:i;};
  const sichtbar=lichtData.bereiche.filter(b=>!LICHT_AUSBLENDEN.includes(b.name.trim().toLowerCase()))
    .map((b,i)=>({b,i})).sort((x,y)=>rang(x.b)-rang(y.b)||x.i-y.i).map(x=>x.b);
  $("#licht-list").innerHTML=sichtbar.map(b=>{
    const p=lichtBusy[b.id]||{}, an=p.an??b.an, hell=p.hell??b.hell;
    return `<div class="lamp ${an?"on":""}" data-id="${esc(b.id)}">
      <button class="lamp-btn" type="button" data-a="toggle" aria-pressed="${an?"true":"false"}" aria-label="${esc(b.name)} ${an?"ausschalten":"einschalten"}">${BULB}</button>
      <div class="lamp-top"><span class="nm">${esc(b.name)}${b.typ==="zone"?" <small>· Zone</small>":""}</span>
        ${b.szenen.length?`<select data-a="szene" aria-label="Szene ${esc(b.name)}"><option value="">Szene …</option>${b.szenen.map(z=>`<option value="${esc(z.id)}">${esc(z.name)}</option>`).join("")}</select>`:""}</div>
      <div class="lamp-ctl">${hell!=null?`<input type="range" min="1" max="100" value="${esc(hell)}" data-a="hell" aria-label="Helligkeit ${esc(b.name)}"><span class="pct">${an?esc(hell)+" %":"aus"}</span>`:`<span class="pct">${an?"an":"aus"}</span>`}</div></div>`;
  }).join("")||'<div class="empty">Keine Räume oder Zonen in Hue gefunden.</div>';
  $("#licht-list").querySelectorAll(".lamp").forEach(el=>{
    const id=el.dataset.id, b=lichtData.bereiche.find(x=>x.id===id);
    el.querySelector('[data-a="toggle"]').onclick=()=>lichtAct("/set",{id,an:!(lichtBusy[id]?.an??b.an)},id,{an:!(lichtBusy[id]?.an??b.an)});
    const r=el.querySelector('[data-a="hell"]');
    if(r){r.oninput=()=>{el.querySelector(".pct").textContent=r.value+" %";};r.onchange=()=>lichtAct("/set",{id,hell:+r.value},id,{an:true,hell:+r.value});}
    const sz=el.querySelector('[data-a="szene"]');
    if(sz)sz.onchange=()=>{if(sz.value)lichtAct("/szene",{id:sz.value},id,{an:true});};
  });
}
// Solange ein Finger in der Liste liegt (Regler ziehen), wird sie nicht neu aufgebaut – sonst bräche das Ziehen ab.
// Sicherheitsnetz: spätestens nach 15 s gilt die Berührung als beendet.
let lichtTouch=false, lichtDirty=false, lichtTouchT=null, lichtZuletzt=0;
function lichtLos(){if(!lichtTouch)return;lichtTouch=false;clearTimeout(lichtTouchT);setTimeout(()=>{if(lichtDirty&&!lichtTouch){lichtDirty=false;renderLicht();}},0);}
binde("#licht-list","pointerdown",()=>{lichtTouch=true;clearTimeout(lichtTouchT);lichtTouchT=setTimeout(lichtLos,15000);});
addEventListener("pointerup",lichtLos);addEventListener("pointercancel",lichtLos);
async function lichtAct(path,body,id,optimistic){
  if(id)lichtBusy[id]=optimistic||{};renderLicht();
  lichtSeq++;
  try{lichtData=lichtGut(await lichtCall(path,body));lichtMsg("");}catch(e){lichtFail(e);}
  lichtSeq++;
  if(id)delete lichtBusy[id];renderLicht();
}
async function loadLicht(){
  if(!lichtUrl){try{lichtUrl=dienstAdresse((await getJSON("data/licht.json")).url)||null;}catch{lichtUrl=null;}}
  if(!lichtUrl||!store.get(LICHT_KEY,"")){renderLicht();return;}
  if($("#licht")?.hidden)renderLicht();   // Feld sofort zeigen, nicht erst nach der ersten Antwort
  if(Object.keys(lichtBusy).length||lichtTouch)return;
  if(document.activeElement&&document.activeElement.closest&&document.activeElement.closest("#licht-list"))return; // nicht während der Bedienung neu zeichnen
  const seq=lichtSeq;lichtZuletzt=Date.now();
  try{const d=lichtGut(await lichtCall("/status"));if(seq===lichtSeq&&!Object.keys(lichtBusy).length){lichtData=d;lichtMsg("");}}catch(e){lichtFail(e);}
  renderLicht();
}
binde("#licht-form","submit",async e=>{
  e.preventDefault();store.set(LICHT_KEY,$("#licht-pass").value);$("#licht-pass").value="";$("#licht-err").textContent="Prüfe…";
  await loadLicht();if(store.get(LICHT_KEY,"")){$("#licht-err").textContent="";loadPet();}   // Futter/Klo und Notizen gleich frisch holen
});
binde("#licht-aus","click",()=>lichtAct("/allesaus",{}));
loadLicht();
// Seite „Steuern“ offen: jede Minute (nachts alle 5 min); sonst für „Zuhause“ auf der Übersicht alle 5 min, nachts gar nicht
setInterval(()=>{if(document.hidden)return;const night=nachtAktiv(), takt=seite==="steuern"?(night?5*60e3:60e3):(night?Infinity:5*60e3);
  if(Date.now()-lichtZuletzt>=takt-10e3)loadLicht();},60000);   // nach verstrichener Zeit, nicht nach der Minute auf der Uhr
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadLicht();});
