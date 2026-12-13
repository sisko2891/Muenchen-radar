// ---------- js/app.js, Teil „bus“: Bus statt S4 (nur bei Störung) ----------
/* ---------- Bus statt S4 (nur bei Störung) ----------
   Welche Haltestellen, Linien und Richtungen gelten, steht nicht im öffentlichen Code: Das kommt verschlüsselt mit den
   Diensten (privData.ort.halte, eingetragen über das Secret ORT_HALTE, siehe scripts/fetch_privat.py). Ohne PIN, im
   Besuchsmodus oder ohne Einrichtung gibt es keine Bus-Alternative. MVG-Abfahrten, nur abgerufen, solange die S4 gestört
   ist (höchstens jede Minute). Die Prüfung entspricht fetch_privat.ort_halte(): höchstens 4 Einträge
   {id: "de:12345:123", linie: bis 6 Buchstaben/Ziffern, halt: bis 40 Zeichen, nur?/nicht?: Teil des Fahrtziels, bis 40 Zeichen};
   ungültige Einträge fallen weg. Function-Deklarationen: renderDuty ruft busPruefen schon beim Laden der Seite. */
function busText(s,n){
  if(typeof s!=="string")return null;s=s.trim();
  return s&&[...s].length<=n&&!/[\u0000-\u001f\u007f]/.test(s)?s:null;
}
// Richtung: einfacher Teiltext-Vergleich, klein geschrieben, ä/ae, ö/oe, ü/ue und ß/ss gleich (kein RegExp aus Daten)
function busNorm(s){return String(s??"").normalize("NFC").toLowerCase().replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss").replace(/\s+/g," ").trim();}
function busHalte(){
  const l=dienstDaten()?.ort?.halte;   // dienstDaten(): null ohne PIN und im Besuchsmodus
  if(!Array.isArray(l)||l.length>4)return [];
  const out=[];
  for(const h of l){
    if(!h||typeof h!=="object"||Array.isArray(h))continue;
    const halt=busText(h.halt,40), nur=h.nur==null?"":busText(h.nur,40), nicht=h.nicht==null?"":busText(h.nicht,40);
    if(typeof h.id!=="string"||!/^de:\d{5}:\d{1,6}$/.test(h.id)||typeof h.linie!=="string"||!/^[A-Za-z0-9]{1,6}$/.test(h.linie)||!halt||nur===null||nicht===null)continue;
    out.push({id:h.id,linie:h.linie,halt:rein(halt),nur:busNorm(nur),nicht:busNorm(nicht)});
  }
  return out;
}
function busPasst(h,ziel){const z=busNorm(ziel);return (!h.nur||z.includes(h.nur))&&(!h.nicht||!z.includes(h.nicht));}
function busSchluessel(l){return l.map(h=>[h.id,h.linie,h.halt,h.nur,h.nicht].join("|")).join(";");}
var busAlt=null, busHol=0;
function busPruefen(){
  const halte=busHalte(), st=halte.length?s4Stoerung(depsFrisch()?stadtZuege():[],msgsAkt(),depAlarm()):null;
  if(!st){if(busAlt){busAlt=null;busZeigen();}else busKasten();return;}
  busKasten();   // Zeile „nicht eingerichtet“ gleich aktualisieren: busLaden kehrt nachts, im Hintergrund und binnen 60 s ohne Anzeige zurück
  busLaden(halte);
}
async function busLaden(halte){
  const night=nachtAktiv();
  if(document.hidden||night||Date.now()-busHol<60000)return;
  busHol=Date.now();
  const l=await Promise.all(halte.map(async h=>{
    try{const roh=await getJSON(`${MVG}/departures?globalId=${h.id}&limit=20&transportTypes=BUS`);if(!Array.isArray(roh))throw new Error("unerwartete Antwort");
      const ab=roh.filter(d=>d&&String(d.label)===h.linie&&!d.cancelled&&busPasst(h,d.destination)&&Number.isFinite(d.realtimeDepartureTime||d.plannedDepartureTime))
        .map(d=>({t:d.realtimeDepartureTime||d.plannedDepartureTime,ziel:String(d.destination??""),sp:Math.max(0,Math.round(+d.delayInMinutes||0))})).sort((a,b)=>a.t-b.t).slice(0,4);
      return {linie:h.linie,halt:h.halt,ab};}
    catch{return {linie:h.linie,halt:h.halt,ab:null};}}));
  busAlt={t:Date.now(),k:busSchluessel(halte),l};busZeigen();
}
// höchstens 10 min alter Stand, abgefahrene Busse weg; nur solange dieselben Haltestellen gelten (nicht nach Besuchsmodus,
// Abmelden oder geänderter Einrichtung)
function busAktuell(jetzt){
  if(!busAlt||jetzt-busAlt.t>=10*60000||busAlt.k!==busSchluessel(busHalte()))return null;
  return busAlt.l.map(x=>({...x,ab:x.ab?x.ab.filter(d=>d.t>jetzt-30000):null}));
}
// Kasten auf der Seite „S4“; mit PIN, aber ohne eingerichtete Haltestellen dort nur eine leise Zeile
function busKasten(){
  const el=$("#bus-alt"), b=busAktuell(Date.now());
  if(el){
    const h=b?`<h3>Alternative: Bus <small>solange die S4 gestört ist</small></h3>`+b.map(x=>{const n=x.ab&&x.ab[0], m=n?Math.max(0,Math.round((n.t-Date.now())/60000)):null;
      return `<div class="dep"><span><span class="line l-bus">${esc(x.linie)}</span></span><span class="dest">${esc(n?n.ziel:x.ab?"keine Abfahrt in Sicht":"gerade nicht abrufbar")}<small>ab ${esc(x.halt)}${x.ab&&x.ab.length>1?" · danach "+x.ab.slice(1,3).map(d=>fmtT(d.t)).join(", "):""}</small></span><span class="min${n&&n.sp>=3?" late":""}">${n?`${m===0?"jetzt":m+'<span class="mu"> min</span>'}<small>${fmtT(n.t)}${n.sp?` · +${n.sp}`:""}</small>`:"–"}</span></div>`;}).join(""):"";
    el.hidden=!h;if(el._html!==h){el.innerHTML=h;el._html=h;}
  }
  const hw=$("#bus-hinweis");if(hw)hw.hidden=!(dienstDaten()&&!busHalte().length);
}
function busZeigen(){
  busKasten();
  if(uebBereit)uebersichtZeigen();
}
