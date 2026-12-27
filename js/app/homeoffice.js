// ---------- js/app.js, Teil „homeoffice“: Homeoffice-Wochenauswahl und Vornamen (Seite „Dienst“) ----------
/* ---------- Homeoffice-Wochenauswahl (Partnerin): Büro · Homeoffice · frei · krank je Tag Mo–Fr ----------
   Geräteübergreifend im geschützten Speicher (daten/: GET/PUT /eigen/privat), im Browser mit der Dienst-PIN verschlüsselt
   (wie die Dienste; der Speicher sieht nur die Hülle). Zugang wie bei der Abrufpause (Zugangsschlüssel aus der PIN).
   Inhalt: {v:1, wochen:{"JJJJ-MM-TT"(Montag):{"1":"B"|"H"|"F"|"K",…,"5":…}}, geaendert:<ms>} (K = krank kam später dazu; ältere Stände
   ohne K gelten unverändert; „B!“ usw.: trotz Urlaub im Kalender gewählt, siehe hoGilt). Gleichzeitiges Ändern auf zwei Geräten:
   Der Speicher nimmt nur den zuletzt gelesenen Stand an (409) – dann neu lesen und die eigenen Änderungen erneut anwenden.
   Getippt wird sofort angezeigt und gebündelt gespeichert (1,5 s), damit mehrere Tipper ein Schreibvorgang sind. */
// hoGen zählt erfolgreiche Speichervorgänge und das Räumen (Besuchsmodus): Ein Lesen, das davor begonnen hat, bringt einen älteren
// Stand und wird nicht übernommen (nach dem Räumen wird neu gelesen, siehe hoLaden)
var hoGen=0, hoDaten=null, hoStand=null, hoGeladen=false, hoFrisch=0, hoFehler="", hoHinweis="", hoStatus="", hoAenderung={}, hoTimer=null,
  hoLaeuft=false, hoSpeichert=false, hoSpeichertMit={ho:false,namen:false}, hoNeu=false, encMerk=null;
// Vornamen (siehe werSym): liegen im selben verschlüsselten Inhalt wie die Auswahl ({…, namen:{du,sie}}; ältere Stände ohne Namen
// gelten weiter). namenDaten: zuletzt gelesen/gespeichert · namenNeu/namenOffen: eingegeben, noch nicht gespeichert (wie hoAenderung:
// bei 409 wird neu gelesen und die Eingabe erneut angewandt). Gespeichert wird immer beides zusammen – die Auswahl überschreibt
// die Namen nicht und umgekehrt.
// namenFehler: Speichern der Namen gescheitert (nur im Bereich „Namen“ gezeigt; hoFehler betrifft nur Laden und Auswahl)
var namenDaten=null, namenNeu=null, namenOffen=false, namenStatus="", namenFehler="";
// gezeigt werden Namen nur mit PIN-Daten und geladener Ablage, nie im Besuchsmodus
function namenSicht(){if(besuch||abgemeldet||!privData||!hoGeladen)return null;return namenOffen?namenNeu:namenDaten;}
function namenRaeumen(){
  namenDaten=null;namenNeu=null;namenOffen=false;namenStatus="";namenFehler="";
  for(const id of ["namen-du","namen-sie"]){const i=document.getElementById(id);if(i){i.value="";i.dataset.geaendert="";}}
  setzT("#namen-err","");setzT("#namen-st","");const b=$("#namen");if(b){b.hidden=true;b.open=false;}
}
const HO_WOCHEN=10;   // so viele Wochen werden höchstens aufgehoben (ab der Vorwoche)
// Klartext prüfen: nur Montage als Schlüssel, Tage "1"–"5", Werte B/H/F/K (auch mit „!“) – alles andere fällt weg
function hoSauber(x){
  const w={};
  if(x&&typeof x==="object"&&x.wochen&&typeof x.wochen==="object")for(const [mo,t] of Object.entries(x.wochen)){
    if(!/^\d{4}-\d\d-\d\d$/.test(mo)||dnMontag(mo)!==mo||!t||typeof t!=="object")continue;
    const o={};for(const k of ["1","2","3","4","5"])if(hoGueltig(t[k]))o[k]=t[k];
    if(Object.keys(o).length)w[mo]=o;}
  return {v:1,wochen:w,geaendert:Number.isFinite(x?.geaendert)?x.geaendert:0};
}
// Änderungen {"JJJJ-MM-TT": B|H|F|K (auch mit „!“)|null} anwenden (rein); kuerzen: alte Wochen weglassen
function hoAnwenden(daten,diff,jetzt,kuerzen=true){
  const w={};for(const [mo,t] of Object.entries(daten?.wochen||{}))w[mo]={...t};
  for(const [d,v] of Object.entries(diff||{})){
    if(!/^\d{4}-\d\d-\d\d$/.test(d))continue;const wd=wTag(d);if(wd<1||wd>5)continue;
    const mo=dnMontag(d);
    if(hoGueltig(v))(w[mo]??={})[String(wd)]=v;else if(w[mo]){delete w[mo][String(wd)];if(!Object.keys(w[mo]).length)delete w[mo];}
  }
  if(kuerzen){const ab=dnPlus(dnMontag(bTag(jetzt)),-7);
    for(const mo of Object.keys(w).sort())if(mo<ab)delete w[mo];
    const l=Object.keys(w).sort();for(const mo of l.slice(0,Math.max(0,l.length-HO_WOCHEN)))delete w[mo];}
  return {v:1,wochen:w,geaendert:jetzt};
}
const hoWert=d=>Object.hasOwn(hoAenderung,d)?hoAenderung[d]:hoWahlAm(d,hoDaten);
function hoSicht(){return Object.keys(hoAenderung).length?hoAnwenden(hoDaten,hoAenderung,Date.now(),false):hoDaten;}
// Gegenstück zu decryptPriv (wie fetch_privat.encrypt): Klartext auf ein Vielfaches von 1024 Byte mit Leerzeichen auffüllen,
// Salz 16 und IV 12 Byte zufällig, PBKDF2-SHA256 600 000 Runden, AES-256-GCM. Der Schlüssel wird je PIN und Salz gemerkt
// (die Ableitung dauert), der IV ist bei jedem Verschlüsseln neu.
async function encryptPriv(obj,pin,pad=1024){
  const c=crypto.subtle, te=new TextEncoder(), raw=te.encode(JSON.stringify(obj)), n=Math.max(pad,Math.ceil(raw.length/pad)*pad);
  const p=new Uint8Array(n).fill(32);p.set(raw);
  if(!encMerk||encMerk.pin!==pin){
    const salt=crypto.getRandomValues(new Uint8Array(16)), base=await c.importKey("raw",te.encode(pin),"PBKDF2",false,["deriveKey"]);
    encMerk={pin,salt,key:await c.deriveKey({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},base,{name:"AES-GCM",length:256},false,["encrypt"])};
  }
  const iv=crypto.getRandomValues(new Uint8Array(12)), ct=new Uint8Array(await c.encrypt({name:"AES-GCM",iv},encMerk.key,p));
  const b64e=u=>{let s="";for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192));return btoa(s);};
  return {v:1,kdf:"PBKDF2-SHA256",iter:600000,salt:b64e(encMerk.salt),iv:b64e(iv),ct:b64e(ct)};
}
// GET (ohne body) bzw. PUT {daten, vorher} auf /eigen/privat; Fehler tragen .status (0 keine Verbindung)
async function eigenRuf(body){
  const pin=store.get(PIN_KEY,null), url=await datenAdresse();
  if(!pin||!url){const e=new Error("Speicher nicht erreichbar");e.status=0;throw e;}
  let r;try{r=await fetchT(`${url}/eigen/privat`,{method:body?"PUT":"GET",cache:"no-store",
    headers:{"X-Castle-Key":await zugangKey(pin,"privat","privat"),"X-Castle-Geraet":GERAET,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});}
  catch(e){e.status=0;throw e;}
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d.error||("Fehler "+r.status));e.status=r.status;e.data=d;throw e;}
  zugangMerken("privat");
  if(!d||typeof d!=="object"||!(d.stand===null||Number.isSafeInteger(d.stand))){const e=new Error("unerwartete Antwort");e.status=0;throw e;}
  return d;
}
const hueGut=x=>x&&typeof x==="object"&&typeof x.salt==="string"&&typeof x.iv==="string"&&typeof x.ct==="string"&&Number.isFinite(x.iter);
// Auswahl holen und entschlüsseln. altPin: die PIN vor einem Wechsel – passt nur sie, wird mit der neuen neu verschlüsselt.
async function hoLaden(altPin){
  const pin=store.get(PIN_KEY,null);
  if(!privData||!pin||falschGemerkt("privat")||hoLaeuft||abgemeldet)return;
  hoLaeuft=true;const gen=hoGen;let veraltet=false;
  try{
    const d=await eigenRuf();
    let klar=null, hinweis="", mitAlt=false;
    if(d.daten){
      if(!hueGut(d.daten))throw Object.assign(new Error("unerwartete Antwort"),{status:0});
      try{klar=await decryptPriv(d.daten,pin);}catch{}
      if(!klar&&altPin){try{klar=await decryptPriv(d.daten,altPin);mitAlt=true;}catch{}}
      hinweis=klar?"":"Die gespeicherte Auswahl passt nicht zur PIN (PIN geändert?) – bitte neu wählen.";
    }
    if(besuch)return;   // inzwischen Besuchsmodus: nichts übernehmen
    // inzwischen geräumt (Besuch an und gleich wieder mit PIN aus, auch über einen anderen Tab), während dieses Lesen lief:
    // nichts übernehmen und NICHT als geladen/frisch werten (sonst blieben Auswahl und Namen leer und ein Absenkplan ginge
    // aus einer leeren Auswahl hinaus) – unten neu lesen. Ein Aufruf von hoLaden in dieser Zeit lief ins Leere (hoLaeuft).
    veraltet=gen!==hoGen&&!hoGeladen;
    if(!veraltet){
      // inzwischen gespeichert (Lesen und Speichern liefen gleichzeitig): der gelesene Stand ist älter – den gespeicherten behalten
      if(gen===hoGen){hoDaten=hoSauber(klar);namenDaten=namenSauber(klar?.namen);hoStand=d.stand;hoHinweis=hinweis;store.set("ablage:eigen",d.daten?{stand:d.stand,daten:d.daten}:null);}
      if(mitAlt)hoNeu=true;
      hoGeladen=true;hoFrisch=Date.now();hoFehler="";
      if(hoNeu)hoPlanen(100);   // mit der neuen PIN neu verschlüsseln
      else if((Object.keys(hoAenderung).length||namenOffen)&&!hoTimer&&!hoSpeichert)hoPlanen();   // liegengebliebene Auswahl (z. B. Speichern ohne geladenen Stand abgebrochen)
    }
  }catch(e){
    if(besuch)return;
    if(e.status===401){hoLaeuft=false;pinUngueltig();return;}
    veraltet=gen!==hoGen&&!hoGeladen;   // Fehler von vor dem Räumen: ebenso neu lesen
    if(!veraltet){
      hoFehler=e.status===429?"Speicher gesperrt (zu viele Fehlversuche) – später erneut":e.status===404?"Noch keine Dienste im Speicher":"Homeoffice-Auswahl gerade nicht abrufbar";
      if(!hoGeladen){const alt=store.get("ablage:eigen",null);   // Netzaussetzer: der zuletzt geholte Stand vom Gerät
        if(alt&&hueGut(alt.daten)){try{const k=await decryptPriv(alt.daten,pin);if(besuch)return;hoDaten=hoSauber(k);namenDaten=namenSauber(k?.namen);hoStand=Number.isSafeInteger(alt.stand)?alt.stand:null;hoGeladen=true;}catch{}}}
    }
  }finally{hoLaeuft=false;}
  if(veraltet&&!besuch&&!abgemeldet&&privData)return hoLaden(altPin);   // mit dem jetzigen Stand (PIN, Zugang) neu lesen
  hoAnzeigen();absenkPruefen();
}
function hoPlanen(ms=1500){clearTimeout(hoTimer);hoTimer=setTimeout(hoSpeichern,ms);}
async function hoSpeichern(n=0){
  clearTimeout(hoTimer);hoTimer=null;
  const pin=store.get(PIN_KEY,null);
  // im Besuchsmodus gibt es weder PIN noch Auswahl: Eine offene Auswahl speichert besuchSetzen vor dem Einschalten (oder verwirft sie)
  if(besuch||!privData||!pin||!hoGeladen||abgemeldet)return;
  const diff={...hoAenderung}, nOffen=namenOffen, nNeu=namenNeu;
  if(!Object.keys(diff).length&&!hoNeu&&!nOffen)return;
  if(hoSpeichert||hoLaeuft){hoPlanen();return;}   // läuft schon: danach erneut
  const hoTeil=Object.keys(diff).length>0||hoNeu;
  hoSpeichert=true;hoSpeichertMit={ho:hoTeil,namen:nOffen};if(hoTeil)hoStatus="speichert …";if(nOffen)namenStatus="speichert …";hoAnzeigen();
  let nochmal=false;
  try{
    // nur Namen geändert: die Auswahl bleibt, wie sie ist (auch ihr „geändert“); die Namen kommen immer mit
    const neu=Object.keys(diff).length||hoNeu?hoAnwenden(hoDaten,diff,Date.now()):hoSauber(hoDaten), nm=nOffen?namenSauber(nNeu):namenDaten;
    const daten=await encryptPriv(nm?{...neu,namen:nm}:neu,pin);
    const d=await eigenRuf({daten,vorher:hoStand});
    if(besuch)return;   // gespeichert, aber inzwischen Besuchsmodus: nichts mehr übernehmen
    hoGen++;hoDaten=neu;namenDaten=nm;hoStand=d.stand;hoNeu=false;hoHinweis="";hoFehler="";namenFehler="";
    if(nOffen){if(namenNeu===nNeu){namenOffen=false;namenNeu=null;}namenStatus=(nm?"gespeichert ":"entfernt ")+fmtT(Date.now());}
    for(const [k,v] of Object.entries(diff))if(hoAenderung[k]===v)delete hoAenderung[k];   // inzwischen erneut getippt: bleibt offen
    store.set("ablage:eigen",{stand:d.stand,daten});
    if(hoTeil)hoStatus="gespeichert "+fmtT(Date.now());
    absenkPruefen();
  }catch(e){
    if(hoTeil)hoStatus="";if(nOffen)namenStatus="";if(besuch)return;
    if(e.status===409&&n<3)nochmal=true;   // auf einem anderen Gerät geändert: neu lesen, eigene Änderungen erneut anwenden
    else if(e.status===401){hoSpeichert=false;pinUngueltig();toast("PIN passt nicht mehr – bitte neu eingeben");return;}
    else{const f="Nicht gespeichert: "+(e.status===429?"zu oft oder gesperrt – neuer Versuch in 5 min":errTxt(e)+" – neuer Versuch läuft");
      if(hoTeil)hoFehler=f;if(nOffen)namenFehler=f;   // nur dort zeigen, wo etwas offen ist (nur Namen: nicht im Homeoffice-Kopf)
      hoPlanen(e.status===429?5*60000:60000);}
  }finally{hoSpeichert=false;}
  if(nochmal){await hoLaden();return hoSpeichern(n+1);}
  if((Object.keys(hoAenderung).length||namenOffen)&&!hoTimer)hoPlanen();
  hoAnzeigen();
}
// Tipp auf Büro/Homeoffice/frei/krank: sofort zeigen, gebündelt speichern; nochmal auf die gewählte Angabe = wieder offen;
// an Urlaubstagen (Kalender) gilt dann bzw. mit „Urlaub“ (k "U") wieder der Urlaub
function hoTippen(d,k){
  if(besuch||besuchWechsel||!privData||!hoGeladen||!/^\d{4}-\d\d-\d\d$/.test(d)||!(HO_ART[k]||k==="U")||d<berlinDay())return;
  const wd=wTag(d);if(wd<1||wd>5)return;
  const u=urlaubAm(d,calData);
  hoAenderung[d]=k==="U"||hoGilt(hoWert(d),u)===k?null:k+(u?"!":"");
  // wieder wie gespeichert – nicht während eines Speicherns: hoDaten ist dann noch der Stand davor, die Rücknahme muss bleiben
  if(!hoSpeichert&&(hoWahlAm(d,hoDaten)||null)===hoAenderung[d])delete hoAenderung[d];
  hoStatus="";hoPlanen();hoAnzeigen();
}
binde(document,"click",e=>{const b=e.target.closest("button[data-ho]");if(!b||b.disabled)return;const [d,k]=b.dataset.ho.split("|");hoTippen(d,k);});
function hoWahlHTML(w){
  const kn=(t,k)=>`<button type="button" class="${{B:"bu",H:"ho",F:"fr",K:"kr"}[k]}${t.wahl&&t.k===k?" an":""}${!t.wahl&&!t.fest&&k==="B"?" vg":""}" data-ho="${t.d}|${k}" aria-pressed="${!!(t.wahl&&t.k===k)}" aria-label="${esc(tagKurz(t.d)+": "+HO_ART[k])}"${t.vorbei?" disabled":""}><span class="l">${HO_ART[k]}</span><span class="kz">${k==="H"?"HO":HO_ART[k]}</span></button>`;
  // Urlaub laut Kalender: gilt, solange nichts anderes gewählt ist – der Knopf nimmt eine Auswahl wieder zurück
  const url=t=>`<button type="button" class="fr url${t.k==="U"?" an":""}" data-ho="${t.d}|U" aria-pressed="${t.k==="U"}" aria-label="${esc(tagKurz(t.d)+": Urlaub laut Kalender")}"><span>Urlaub <small>aus Kalender</small></span></button>`;
  return `<div class="wahl" data-mo="${esc(w.montag)}">${w.ohneKopf?"":`<div class="k"><b>${esc(w.titel)}</b><span>${esc(w.info)}</span></div>`}<div class="wt">${w.tage.map(t=>{
    if(t.fest&&(t.k!=="U"||t.vorbei))return `<div class="ur"><small>${esc(tagKurz(t.d))}</small><div class="opt"><span class="fx${t.k==="U"?" fr":""}">${esc(t.k==="U"?"Urlaub":t.k==="FT"?"Feiertag":t.txt)}</span><span class="qu">${esc(t.k==="U"?"aus Kalender":t.k==="FT"?t.txt:"")}</span></div></div>`;
    return `<div class="${!t.wahl&&!t.fest&&!t.vorbei?"u":""}${t.vorbei?" vorbei":""}"><small>${esc(tagKurz(t.d))}</small><div class="opt">${HO_CODES.map(k=>kn(t,k)).join("")}${(t.k==="U"||t.urlaub)&&!t.vorbei?url(t):""}</div></div>`;
  }).join("")}</div>${w.tipp?`<div class="tipp">${esc(w.tipp)}</div>`:""}</div>`;
}
// Seite „Dienst“: diese und nächste Woche (nur mit PIN, nicht im Besuchsmodus). Ist die laufende Woche durch (Wochenende, oder es
// kommen nur noch Feiertage), stehen die nächsten beiden da.
function hoSeiteZeigen(){
  try{namenFormZeigen();}catch{}
  const el=$("#ho-wahl");if(!el)return;
  if(besuch||!privData){el.hidden=true;if(el._html!==""){el.innerHTML="";el._html="";}return;}
  el.hidden=false;
  const jetzt=Date.now(), m0=dnMontag(berlinDay()), ho=hoSicht();
  const st=hoFehler?`<span class="ho-st err">${esc(hoFehler)}</span>`:hoStatus?`<span class="ho-st">${esc(hoStatus)}</span>`
    :ho?.geaendert?`<span class="ho-st">geändert ${esc(fmtD(ho.geaendert))} ${esc(fmtT(ho.geaendert))}</span>`:"";
  let h=`<div class="kopf"><h3>Homeoffice ${werMit("sie",namenSicht())}<small>Mo–Fr · ohne Auswahl gilt Büro</small></h3>${st}</div>`;
  if(!hoGeladen)h+=`<div class="empty">${esc(hoFehler||"Lade Auswahl …")}</div>`;
  else{
    const w=[["Diese Woche",0],["Nächste Woche",7],["Übernächste Woche",14]].map(([t,n])=>hoWoche(dnPlus(m0,n),t,jetzt,ho,calData)), i=w[0].tage.every(t=>t.vorbei||t.k==="FT")?1:0;
    h+=hoWahlHTML(w[i])+hoWahlHTML({...w[i+1],tipp:"Urlaub kommt aus dem gemeinsamen Kalender (grün, „Urlaub“ im Titel) und gilt, solange nichts anderes gewählt ist · Feiertage sind vorbelegt"});
  }
  if(hoHinweis)h+=`<div class="ab-fehler">${esc(hoHinweis)}</div>`;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
}
function hoAnzeigen(){hoSeiteZeigen();if(uebBereit)uebersichtZeigen();if(seite==="dienst")dienstZeigen();}
// Bereich „Namen“ (Seite „Dienst“, index.html #namen): nur mit PIN-Daten, nie im Besuchsmodus. Die Felder werden nur gefüllt,
// solange niemand darin tippt (data-geaendert); Werte nur über .value, nie als HTML.
function namenFormZeigen(){
  const box=$("#namen");if(!box)return;
  if(besuch||abgemeldet||!privData){if(!box.hidden||namenDaten||namenOffen)namenRaeumen();return;}
  box.hidden=false;
  const n=namenSicht(), bereit=hoGeladen&&!besuchWechsel;
  for(const [id,w] of [["namen-du","du"],["namen-sie","sie"]]){const i=document.getElementById(id);if(!i)continue;
    i.disabled=!bereit;if(i.dataset.geaendert!=="1"&&document.activeElement!==i){const v=n?.[w]||"";if(i.value!==v)i.value=v;}}
  for(const b of box.querySelectorAll("button"))b.disabled=!bereit;
  setzT("#namen-st",!hoGeladen?(hoFehler||"Lade …"):namenOffen&&namenFehler?namenFehler:namenStatus||(n?"eingerichtet":"nicht eingerichtet"));
  $("#namen-st")?.classList.toggle("err",!hoGeladen?!!hoFehler:!!(namenOffen&&namenFehler));
}
function namenUebernehmen(du,sie){
  if(besuch||besuchWechsel||abgemeldet||!privData||!hoGeladen){setzT("#namen-err","Gerade nicht möglich – bitte gleich noch einmal.");return;}
  const a=namePruefen(du), b=namePruefen(sie);
  if(a.fehler||b.fehler){setzT("#namen-err",[a.fehler?"Dein Name: "+a.fehler:"",b.fehler?"Ihr Name: "+b.fehler:""].filter(Boolean).join(" · "));return;}
  setzT("#namen-err","");
  for(const id of ["namen-du","namen-sie"]){const i=document.getElementById(id);if(i)i.dataset.geaendert="";}
  namenNeu=a.wert||b.wert?{du:a.wert,sie:b.wert}:null;namenOffen=true;namenStatus="speichert …";namenFehler="";
  hoPlanen(50);hoAnzeigen();
}
binde("#namen-form","submit",e=>{e.preventDefault();namenUebernehmen($("#namen-du")?.value,$("#namen-sie")?.value);});
binde("#namen-form","input",e=>{if(e.target.matches?.("input"))e.target.dataset.geaendert="1";setzT("#namen-err","");});
binde("#namen-leer","click",()=>{for(const id of ["namen-du","namen-sie"]){const i=document.getElementById(id);if(i)i.value="";}namenUebernehmen("","");});
