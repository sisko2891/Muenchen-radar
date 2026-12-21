// ---------- js/app.js, Teil „termine“: Termine (TimeTree), Feiertage, Schulferien und Zeitrechnung für Termine ----------
/* ---------- Termine (TimeTree, eigenes Passwort) ---------- */
const CAL_KEY="kalenderPass";
let calDa=false, calData=null;
/* Auf „Dienst“ steht der Kasten „Kalender“ nur, wenn etwas zu tun ist: Passwort eingeben, Stand älter als 12 h (der Abgleich
   mit TimeTree klappt offenbar nicht) oder Kalender-Passwort zu schwach. Die Termine selbst stehen auf der Übersicht („Heute“,
   „Nächste Tage“). */
function renderCal(){
  const box=$("#cal");
  if(uebBereit)uebersichtZeigen();   // „Heute“ und „Nächste Tage“ zeigen die Termine
  try{hoSeiteZeigen();}catch{}   // Urlaub aus dem Kalender gleich in der Homeoffice-Auswahl (kam der Kalender später als sie)
  if(!box)return;
  const alt=!!calData&&Date.now()-Date.parse(calData.stand)>12*3600e3, schwach=calData?.pwSchwach===true;   // pwSchwach: vom Abgleich, nur verschlüsselt
  const st=calData?"Stand "+new Date(calData.stand).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"}):"";
  const t=!calData?"Die Termine sind mit einem eigenen Passwort geschützt – danach stehen sie auf der Übersicht."
    :[alt?"⚠ Der Abgleich mit dem Kalender klappt gerade nicht – die Übersicht zeigt den letzten Stand.":"",schwach?"⚠ Kalender-Passwort zu schwach – bitte ändern.":""].filter(Boolean).join(" ");
  const zeigen=calData?alt||schwach:calDa;
  if(box.hidden!==!zeigen)box.hidden=!zeigen;
  $("#cal-form").hidden=!!calData;
  setzT("#cal-stamp",st);setzT("#cal-t",t);
  $("#cal-t").classList.toggle("alt",!!calData);
}
// holt die Termine mit diesem Passwort und entschlüsselt sie; das Chiffrat wird für Netzaussetzer auf dem Gerät gemerkt
async function calHolen(pw){
  const d=await datenHolen("kalender",pw);
  // unverändert: nicht erneut entschlüsseln. Passt der Zugang, die Ablage aber nicht (beschädigt): eigene Meldung statt „Passwort falsch“
  const klar=d.t&&d.t===calHolen.t&&calData?calData:await decryptPriv(d.inhalt,pw).catch(()=>{throw Object.assign(new Error("Ablage nicht lesbar"),{status:-2});});
  calHolen.t=d.t;store.set("ablage:kalender",d.inhalt);store.set("falsch:kalender",0);calFrisch=Date.now();
  return klar;
}
binde("#cal-form","submit",async e=>{
  e.preventDefault();const pw=$("#cal-pass").value;if(!pw)return;$("#cal-err").textContent="Prüfe…";calHolen.t=0;
  try{calData=await calHolen(pw);store.set(CAL_KEY,pw);$("#cal-pass").value="";$("#cal-err").textContent="";renderCal();if(typeof katerTry==="function")katerTry();}
  catch(e){$("#cal-err").textContent=e.status===401?"Passwort "+sperrText(e):e.status===-2?"Abgelegte Termine nicht lesbar – nach dem nächsten Abgleich erneut versuchen":e.status!=null?sperrText(e):"Passwort falsch";}
});
async function loadCal(){
  calDa=!!(await datenAdresse());
  const pw=store.get(CAL_KEY,null);
  let offen=!calDa;   // true: es fehlt noch etwas, das ein baldiger neuer Versuch bringen könnte
  if(calDa&&pw&&!falschGemerkt("kalender")){
    try{calData=await calHolen(pw);}
    catch(e){
      if(e.status===401){calData=null;store.set("ablage:kalender",null);store.set("falsch:kalender",Date.now());}   // Passwort passt nicht (mehr): neu eingeben
      else if(!calData){   // Netzaussetzer o. Ä.: den zuletzt geholten Stand vom Gerät zeigen
        const alt=store.get("ablage:kalender",null);
        if(alt){try{calData=await decryptPriv(alt,pw);}catch{}}
        offen=e.status!==404;
      }
    }
  }
  if(!calDa&&pw&&!calData&&!falschGemerkt("kalender")){const alt=store.get("ablage:kalender",null);if(alt){try{calData=await decryptPriv(alt,pw);}catch{}}}   // wie bei den Diensten
  renderCal();
  if(calData&&typeof katerTry==="function")katerTry();
  absenkPruefen();   // Urlaub aus dem Kalender kann den Absenkplan ändern
  baldNochmal("kalender",loadCal,offen);
}
loadCal();
// Gesetzliche Feiertage Bayern (München) – selbst berechnet; Schulferien aus data/ferien.json
const _ftCache={};
function feiertageJahr(y){
  if(_ftCache[y])return _ftCache[y];
  const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  const om=Math.floor((h+l-7*m+114)/31), od=((h+l-7*m+114)%31)+1, ostern=Date.UTC(y,om-1,od);
  const iso=t=>new Date(t).toISOString().slice(0,10), o=n=>iso(ostern+n*864e5), f2=(mm,dd)=>`${y}-${String(mm).padStart(2,"0")}-${String(dd).padStart(2,"0")}`;
  const r={[f2(1,1)]:"Neujahr",[f2(1,6)]:"Heilige Drei Könige",[o(-2)]:"Karfreitag",[o(1)]:"Ostermontag",[f2(5,1)]:"Tag der Arbeit",[o(39)]:"Christi Himmelfahrt",
    [o(50)]:"Pfingstmontag",[o(60)]:"Fronleichnam",[f2(8,15)]:"Mariä Himmelfahrt",[f2(10,3)]:"Tag der Deutschen Einheit",[f2(11,1)]:"Allerheiligen",[f2(12,25)]:"1. Weihnachtstag",[f2(12,26)]:"2. Weihnachtstag"};
  return _ftCache[y]=r;
}
const feiertag=d=>feiertageJahr(+d.slice(0,4))[d]||null;
// Buß- und Bettag: Mittwoch vor dem 23. November, in Bayern schulfrei (kein Feiertag)
function schulfrei(d){const y=+d.slice(0,4);const t=new Date(Date.UTC(y,10,22));while(t.getUTCDay()!==3)t.setUTCDate(t.getUTCDate()-1);return d===t.toISOString().slice(0,10)?"Buß- und Bettag":null;}
let ferien=[];
const ferienAm=d=>(ferien.find(f=>f.von<=d&&d<=f.bis)||{}).name||null;
function loadFerien(){getJSON("data/ferien.json").then(x=>{ferien=(Array.isArray(x?.ferien)?x.ferien:[]).filter(f=>f&&typeof f.von==="string"&&typeof f.bis==="string");if(calData)renderCal();if(seite==="dienst")dienstZeigen();nachholen("ferien",loadFerien,x);}).catch(e=>nachholen("ferien",loadFerien,false,e));}
loadFerien();
setInterval(loadCal,60*60000);
anzeigeTakt("renderCal",60e3,()=>{if(calData)renderCal();});

/* ---------- Zeitrechnung für Dienste, Termine und die Zeitleiste ---------- */
// Zeitpunkt (ms) einer Münchner Ortszeit; zweistufig, damit auch die Tage der Zeitumstellung stimmen
// (gemerkt: dieselben Tage und Zeiten kommen in jedem Takt wieder)
const BMS=new Map();
function berlinMs(d,hm){
  const k=d+"|"+hm;let v=BMS.get(k);if(v!==undefined)return v;
  const [y,m,t]=d.split("-").map(Number), [h,mi]=(hm||"00:00").split(":").map(Number), u=Date.UTC(y,m-1,t,h,mi||0);
  const ab=x=>Date.parse(fmtMit(F_SV,x).replace(" ","T")+"Z")-x;
  v=u-ab(u-ab(u));if(BMS.size>5000)BMS.clear();BMS.set(k,v);return v;
}
// wem ein Termin gehört, sagt seine Farbe: Blautöne = ich, Grüntöne = zweite Person, alles andere: niemandem zugeordnet
function terminWer(f){
  const m=/^#([0-9a-f]{6})$/i.exec(f||"");if(!m)return null;
  const n=parseInt(m[1],16), r=(n>>16)/255, g=(n>>8&255)/255, b=(n&255)/255, mx=Math.max(r,g,b), dl=mx-Math.min(r,g,b);
  if(dl<.15)return null;   // Grau, Schwarz, Weiß
  const h=((mx===r?((g-b)/dl)%6:mx===g?(b-r)/dl+2:(r-g)/dl+4)*60+360)%360;
  return h>=75&&h<165?"zwei":h>=165&&h<262?"ich":null;
}
