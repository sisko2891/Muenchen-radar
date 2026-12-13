// ---------- js/app.js, Teil „weg“: Arbeitsweg – Fahrzeit und Losfahren (eigener Dienst) ----------
/* ---------- Arbeitsweg (eigener Dienst; Adressen nur dort als Secrets) ---------- */
const WEG_KEY="wegPass";      // Puffer vor Dienstbeginn: RG.wegVorlauf (Regeln)
let wegUrl=null, wegInfo=null, wegShift=null, wegStatus="", wegCheckAt=0, wegCheckOk=false, wegFehler=null;
function setWegStatus(t){if(t!==wegStatus){wegStatus=t;if(privData)renderDuty();}}
const wegTag=d=>d.toLocaleString("de-DE",{weekday:"short",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"});
const WEG_FENSTER=60;                          // Anzeige ab 60 min vor der Ankunft bis zur Ankunft
// Datum + Uhrzeit immer als deutsche Zeit (Europe/Berlin) deuten, unabhängig von der Gerätezeitzone
function nextShift(){
  // nächster Dienst, dessen Ankunftszeit (Beginn − Puffer) noch bevorsteht
  const now=Date.now();
  return dnOhnePause(dnGilt(dienstDaten()?.eintraege)).filter(e=>e.von).map(e=>({e,start:new Date(berlinMs(e.d,e.von))}))
    .filter(x=>x.start.getTime()-RG.wegVorlauf*60e3>now).sort((a,b)=>a.start-b.start)[0]||null;
}
// Fahrzeit und Losfahrzeit stehen groß im Fokus („Losfahren in …“) – im Feld „Dienste“ nur ein Fehler der Abfrage
function wegShow(){
  const kn=$("#duty-days");if(!kn)return;
  kn.classList.remove("weg-ok","weg-warn","weg-bad");
  if(wegFehler){kn.dataset.label=wegFehler;kn.classList.add("weg-bad");}else delete kn.dataset.label;
  dienstFeld();
}
async function wegAbfrage(arrive,pass){
  const r=await fetchT(`${wegUrl}/verkehr?ankunft=${encodeURIComponent(arrive.toISOString())}`,{headers:{"X-Castle-Pass":pass,"X-Castle-Geraet":GERAET},cache:"no-store"});
  const d=await r.json().catch(()=>({}));
  if(r.status===401){store.set(WEG_KEY,"");const f=$("#weg-form");if(f)f.hidden=false;setzT("#weg-err","Passwort falsch");renderDuty();throw new Error("Passwort falsch");}
  if(!r.ok)throw new Error(d.error||("Fehler "+r.status));
  // Fahrzeit merken: Daraus schätzt die Nachtanzeige die Losfahrzeit, solange noch keine Abfrage läuft
  if(Number.isFinite(+d.minuten)&&+d.minuten>0&&+d.minuten<240)store.set("wegMin",Math.round(+d.minuten));
  return d;
}
async function loadWeg(){
  if(!wegUrl){try{wegUrl=dienstAdresse((await getJSON("data/weg.json")).url)||null;}catch{wegUrl=null;}
    if(wegUrl&&privData)renderDuty();}
  const pass=store.get(WEG_KEY,"");
  // ohne Dienste (auch: Besuchsmodus, der während einer Abfrage eingeschaltet wurde) nichts von Dienst und Losfahrzeit stehen lassen
  const ohne=()=>{wegInfo=null;wegShift=null;wegFehler=null;if(besuch)wegStatus="";wegShow();};
  if(!wegUrl||!pass||!dienstDaten())return ohne();
  const ns=nextShift();
  if(!ns){wegInfo=null;setWegStatus("🚗 Fahrzeit: kein Dienst mit Uhrzeit in Sicht");wegShow();return;}
  const arrive=new Date(ns.start.getTime()-RG.wegVorlauf*60e3), ab=new Date(arrive.getTime()-WEG_FENSTER*60e3);
  const imFenster=Date.now()>=ab.getTime()&&Date.now()<arrive.getTime();
  if(!imFenster){
    wegInfo=null;wegShift=null;wegFehler=null;wegShow();
    // prüfen, ob der Dienst grundsätzlich funktioniert (Adressen, Schlüssel): bis es einmal geklappt hat, höchstens alle 10 min
    if(!wegCheckOk){
      if(Date.now()-wegCheckAt<10*60e3)return;
      wegCheckAt=Date.now();
      try{await wegAbfrage(arrive,pass);if(!dienstDaten())return ohne();wegCheckOk=true;}catch(e){if(!dienstDaten())return ohne();setWegStatus("🚗 Fahrzeit-Fehler: "+errTxt(e));return;}
    }
    setWegStatus(`🚗 Fahrzeit ab ${wegTag(ab)} (Dienst ${wegTag(ns.start)})`);
    return;
  }
  let info;
  try{info=await wegAbfrage(arrive,pass);if(!dienstDaten())return ohne();wegInfo=info;wegShift=ns;wegFehler=null;wegCheckOk=true;setWegStatus(`🚗 Fahrzeit aktiv bis ${wegTag(arrive)}`);}
  catch(e){if(!dienstDaten())return ohne();wegInfo=null;wegFehler="🚗 Fahrzeit-Fehler – Details in der Liste";setWegStatus("🚗 Fahrzeit-Fehler: "+errTxt(e));}
  wegShow();
}
binde("#weg-form","submit",async e=>{
  e.preventDefault();store.set(WEG_KEY,$("#weg-pass").value);$("#weg-pass").value="";$("#weg-err").textContent="Prüfe…";
  try{const r=await fetchT(`${wegUrl}/check`,{headers:{"X-Castle-Pass":store.get(WEG_KEY,""),"X-Castle-Geraet":GERAET},cache:"no-store"});
    if(r.ok){$("#weg-form").hidden=true;$("#weg-err").textContent="";wegCheckAt=0;wegCheckOk=false;renderDuty();loadWeg();}
    else{store.set(WEG_KEY,"");$("#weg-err").textContent=r.status===429?"Gesperrt, später erneut":"Passwort falsch";}
  }catch{$("#weg-err").textContent="Dienst nicht erreichbar";}
});
// Geschätzte Losfahrzeit (ms) zum nächsten Dienst: aus der laufenden Fahrzeit-Abfrage, sonst Ankunft minus der zuletzt
// gemessenen Fahrzeit (ohne Messung der Schätzwert aus den Regeln). null = kein Dienst mit Uhrzeit in Sicht (oder Besuchsmodus).
function losfahrMs(){
  const ns=nextShift();if(!ns)return null;
  const ankunft=ns.start.getTime()-RG.wegVorlauf*60e3;
  if(wegInfo&&wegShift&&wegShift.e.d===ns.e.d&&wegShift.e.von===ns.e.von&&wegInfo.los){const l=Date.parse(wegInfo.los);if(Number.isFinite(l))return l;}
  const m=+store.get("wegMin",0);
  return ankunft-(m>0&&m<240?m:RG.wegSchaetz)*60e3;
}
anzeigeTakt("wegShow",20e3,()=>wegShow());        // Wechsel auf „Jetzt losfahren“ und Ende des Fensters
setInterval(()=>{if(!document.hidden)loadWeg();},60000); // außerhalb des Fensters ohne Abfrage
setTimeout(loadWeg,2500);
