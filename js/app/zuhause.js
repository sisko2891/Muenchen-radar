// ---------- js/app.js, Teil „zuhause“: Katzen (Futter, Klo), Gäste-WLAN, Besuch im Kalender, Bild des Hausherrn ----------
// Futter & Katzenklo: Zeitpunkte im Lichtdienst (gleicher Stand auf allen Geräten), orange nach 12 h bzw. 24 h
const PET_DUE={futter:24,klo:24}, PET_GRR=30, PET_FX={futter:["🐟","❤️","🐟","✨","❤️","🐾"],klo:["✨","🫧","✨","🐾","🫧","✨"]};
let petData=null, toastTimer=null, petGen=0;   // petGen: zählt Einträge – eine Abfrage von davor ist überholt
function petAgo(t){if(!t)return "–";const m=Math.max(0,Math.round((Date.now()-t)/60000));
  if(m<1)return "jetzt";if(m<60)return m+" min";const h=Math.floor(m/60);if(h<3)return `${h} h ${String(m%60).padStart(2,"0")}`;if(h<48)return h+" h";return Math.floor(h/24)+" Tg";}
// ab 30 h ohne Eintrag: großer verärgerter Kater; Antippen schließt ihn für 3 h (pro Gerät), nie nachts
const GRR_KEY="grrPause";
function grrCheck(){
  const g=$("#grr");if(!g)return;if(!petData||!lichtUrl||!store.get(LICHT_KEY,"")){g.hidden=true;return;}
  const over=["futter","klo"].filter(a=>petData[a]&&Date.now()-petData[a]>PET_GRR*3600e3);
  const night=nachtAktiv();
  if(!over.length||night||Date.now()<store.get(GRR_KEY,0)){g.hidden=true;return;}
  const h=a=>Math.floor((Date.now()-petData[a])/3600e3);
  $("#grr-t").textContent=over[0]==="futter"?"Hunger!":"Klo!";
  $("#grr-s").innerHTML=over.map(a=>a==="futter"?`Seit ${h(a)} Stunden kein Futter.`:`Klo seit ${h(a)} Stunden nicht gereinigt.`).join("<br>");
  $("#grr-acts").innerHTML=over.map(a=>`<button type="button" data-art="${a}">${a==="futter"?"🍽️ Jetzt gefüttert":"🧹 Jetzt gereinigt"}</button>`).join("");
  $("#grr-acts").querySelectorAll("button").forEach(b=>b.onclick=e=>{e.stopPropagation();g.hidden=true;document.querySelector(`.petb[data-art="${b.dataset.art}"]`)?.click();});
  g.hidden=false;
}
binde("#grr","click",()=>{store.set(GRR_KEY,Date.now()+3*3600e3);$("#grr").hidden=true;});
function renderPet(){
  const box=$("#pet");const ok=!!(lichtUrl&&store.get(LICHT_KEY,"")&&petData);
  if(uebBereit)zuhauseZeigen();
  const wl=$("#pill-wlan");if(wl)wl.hidden=!(ok&&petData.wlan);   // WLAN-Knopf nur, wenn im Lichtdienst ein Gäste-WLAN hinterlegt ist
  if(!box)return;box.hidden=!ok;
  if(!ok)return;
  box.querySelectorAll(".petb").forEach(b=>{const a=b.dataset.art,t=petData[a];
    b.querySelector("small").textContent=petAgo(t);b.classList.toggle("due",!t||Date.now()-t>PET_DUE[a]*3600e3);
    b.title=(a==="futter"?"Zuletzt gefüttert":"Klo zuletzt gereinigt")+(t?": "+new Date(t).toLocaleString("de-DE",{timeZone:"Europe/Berlin",weekday:"short",hour:"2-digit",minute:"2-digit"}):": noch nie");});
  grrCheck();
}
async function loadPet(){
  if(!lichtUrl){try{lichtUrl=dienstAdresse((await getJSON("data/licht.json")).url)||null;}catch{}}
  if(!lichtUrl||!store.get(LICHT_KEY,"")){renderPet();nzZeigen();hhZeigen();return;}
  const gen=nzGen, hg=hhGen;   // ändert jemand an diesem Gerät eine Notiz, während die Abfrage läuft, ist ihre Antwort schon überholt
  const pg=petGen;
  try{const d=await lichtCall("/kater");if(pg===petGen||!petData)petData=d;if(!nzBusy&&gen===nzGen)nzListe=nzSauber(d?.notizen);nzAbsSetzen(d?.absender);if(hg===hhGen)hhListe=hhSauber(d?.haushalt);}
  catch(e){if(e.status===401){petData=null;nzListe=[];hhListe=[];}if(e.status===401||e.status===429)lichtFail(e);}   // altes Passwort: nicht alle 2 min weiter falsch fragen (der Dienst sperrt sonst den Anschluss)
  renderPet();nzZeigen();hhZeigen();
}
function petBurst(b,art){
  const r=b.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;if(!r.width)return;   // Knopf gerade nicht zu sehen (vom Kater-Alarm aus)
  PET_FX[art].forEach((e,i)=>{const s=document.createElement("span");s.className="petfx";s.textContent=e;
    const ang=-Math.PI/2+(i-2.5)*0.42+(Math.random()-.5)*.3, dist=46+Math.random()*30;
    s.style.cssText=`left:${cx}px;top:${cy}px;--dx:${Math.cos(ang)*dist}px;--dy:${Math.sin(ang)*dist+18}px;--rot:${(Math.random()-.5)*60}deg;animation-delay:${i*35}ms`;
    document.body.appendChild(s);setTimeout(()=>s.remove(),1200);});
}
function toast(text,undo,knopf="Rückgängig"){
  if(!$("#toast")||!$("#toast-t")||!$("#toast-undo"))return;
  $("#toast-t").textContent=text;$("#toast").hidden=false;clearTimeout(toastTimer);
  $("#toast-undo").hidden=!undo;$("#toast-undo").textContent=knopf;$("#toast-undo").onclick=async()=>{$("#toast").hidden=true;try{await undo();}catch(e){toast("Rückgängig nicht gespeichert: "+errTxt(e));}};
  toastTimer=setTimeout(()=>{$("#toast").hidden=true;},10000);
}
// Ein Tipp auf Futter/Klo – auf „Haushalt“ (.petb) und auf der Übersicht (.pk) derselbe Weg: Eintrag im Lichtdienst, Hinweis mit
// „Rückgängig“; die Kachel der Übersicht blinkt danach kurz grün („jetzt“)
const petBusy={};   // ein zweiter Tipp innerhalb von 3 s würde den Wert für „Rückgängig“ überschreiben (gilt für beide Knöpfe je Art)
async function petTipp(b){
  const art=b.dataset.art;if(petBusy[art])return;petBusy[art]=true;setTimeout(()=>{petBusy[art]=false;},3000);
  b.classList.remove("pop","frisch");void b.offsetWidth;b.classList.add("pop");petBurst(b,art);
  if(navigator.vibrate)navigator.vibrate(20);
  petGen++;
  try{petData=await lichtCall("/kater",{art});petGen++;if(art==="futter")katzingerTat("futter");renderPet();
    if(b.classList.contains("pk")){b.classList.remove("pop");void b.offsetWidth;b.classList.add("frisch");clearTimeout(b._frisch);b._frisch=setTimeout(()=>b.classList.remove("frisch"),2200);}
    toast(`${art==="futter"?"Gefüttert":"Klo gereinigt"} um ${fmtT(Date.now())}`,async()=>{petGen++;try{petData=await lichtCall("/kater",{art,zurueck:true});}finally{petGen++;}renderPet();});}
  catch(e){petGen++;toast("Nicht gespeichert: "+errTxt(e));}
}
// Übersicht: Napf und Katzenklo sind dieselben Bilder wie auf „Haushalt“
document.querySelectorAll(".pk").forEach(b=>{const s=document.querySelector(`.petb[data-art="${b.dataset.art}"] svg`);if(s&&!b.querySelector("svg"))b.prepend(s.cloneNode(true));});
document.querySelectorAll(".petb,.pk").forEach(b=>b.onclick=()=>petTipp(b));
setTimeout(loadPet,1200);setInterval(()=>{if(!document.hidden){renderPet();nzZeigen();}},30000);let petTick=0;setInterval(()=>{if(document.hidden)return;const night=nachtAktiv();if(!night||petTick++%3===0)loadPet();},2*60000);   // alle 2 min (nachts alle 6 min): Futter, Klo und Notizen
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadPet();});

/* Gäste-WLAN: Die Zugangsdaten liegen nur im Lichtdienst (hinter dem Licht-Passwort) und werden erst beim Antippen geholt.
   Der QR-Code entsteht hier im Browser (lib/qrcode.js, MIT-Lizenz) – nichts geht an einen fremden Dienst. */
let wlanTimer=null;
const wlanText=w=>{const e=t=>String(t).replace(/([\\;,:"])/g,"\\$1");return `WIFI:T:${w.typ||"WPA"};S:${e(w.ssid)};P:${e(w.pass)};;`;};
const ladeSkript=src=>new Promise((ok,nein)=>{if(window.qrcode)return ok();const t=document.createElement("script");t.src=src;t.onload=ok;t.onerror=()=>nein(new Error("QR-Programm nicht geladen"));document.head.appendChild(t);});
function qrSvg(text){
  qrcode.stringToBytes=qrcode.stringToBytesFuncs["UTF-8"];
  const q=qrcode(0,"M");q.addData(text);q.make();
  const n=q.getModuleCount(), r=4;let d="";
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))d+=`M${x+r} ${y+r}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n+2*r} ${n+2*r}" shape-rendering="crispEdges" role="img" aria-label="QR-Code für das WLAN"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
function wlanZu(){const w=$("#wlan");if(!w)return;w.hidden=true;$("#wlan-qr").innerHTML="";$("#wlan-pw").textContent="";$("#wlan-name").textContent="";clearTimeout(wlanTimer);}
async function wlanZeigen(){
  try{
    const [w]=await Promise.all([lichtCall("/wlan"),ladeSkript("lib/qrcode.js")]);
    $("#wlan-qr").innerHTML=qrSvg(wlanText(w));
    $("#wlan-name").textContent=w.ssid;$("#wlan-pw").textContent=w.pass;$("#wlan-pw").hidden=true;$("#wlan-zeig").hidden=false;
    $("#wlan").hidden=false;clearTimeout(wlanTimer);wlanTimer=setTimeout(wlanZu,3*60000);   // schließt nach 3 min von selbst
  }catch(e){toast("WLAN-Code nicht verfügbar: "+errTxt(e));}
}
binde("#pill-wlan","click",wlanZeigen);
binde("#wlan","click",wlanZu);
binde("#wlan-zeig","click",e=>{e.stopPropagation();$("#wlan-pw").hidden=false;$("#wlan-zeig").hidden=true;});
binde("#wlan-pw","click",e=>e.stopPropagation());
/* Gäste-WLAN auch auf der Übersicht (Feld unter der Uhr), solange Besuch da ist: laut Kalender oder im Besuchsmodus. Gleiche
   Funktion und gleicher Schutz wie die Kachel auf „Haushalt“ (wlanZeigen: Zugangsdaten nur mit Licht-Passwort, erst beim Antippen
   geholt) – der Knopf steht nur da, wenn im Lichtdienst ein Gäste-WLAN hinterlegt ist (petData.wlan).
   Besuch im Kalender: Termin mit „Besuch“ im Titel (Wortteil, Groß/Klein egal: „Besuch Oma“, „Besuch von …“, „Besuchswochenende“,
   „Familienbesuch“, „Oma besucht uns“) – gemeint ist Besuch zu Hause. Nicht, wenn man selbst irgendwohin geht: „Besuchsdienst“,
   „Besuchszeit“, Orte und Anlässe davor („Arztbesuch“, „Kundenbesuch“, „Kinobesuch“, „Krankenhausbesuch“ … BESUCH_WEG),
   „Besuch bei/beim …“ (außer „bei uns“) und „… besuchen“ (außer „kommt/kommen … besuchen“). Jedes Vorkommen zählt für sich.
   Zeitraum: ganztägig (oder ohne Uhrzeit) alle Tage des Termins; mit Uhrzeit ab 2 h vor Beginn bis zum Ende des letzten Tages.
   Ohne Kalender-Passwort gibt es keine Termine, dann nur im Besuchsmodus. Der Knopf verrät nichts vom Termin (kein Titel, keine Zeit). */
const BESUCH_RE=/besuch/i, BESUCH_VOR=2*3600e3,
  BESUCH_WEG=/(?:arzt|ärzte|kunden|kino|museums?|kranken(?:haus)?|klinik|praxis|messe|markt|konzert|theater|opern?|zoo|park|bad|thermen?|sauna|schul|kita|restaurant|stadion|friseur|frisör|firmen|betriebs|amts|behörden|kirchen|gottesdienst|friedhofs?|grab|ausstellungs|stadt|städte|wiesn|gegen)-?besuch|besuchs?-?(?:dienst|zeit)|^besuchen$/i;
// Titel meint Besuch zu Hause (siehe oben): mindestens ein Wort mit „besuch“, das nicht für einen Weg nach draußen steht
function besuchTitel(s){
  s=String(s||"");if(!BESUCH_RE.test(s))return false;
  for(const m of s.matchAll(/[\p{L}-]*besuch\p{L}*/giu)){
    const w=m[0], rest=s.slice(m.index+w.length);
    if(BESUCH_WEG.test(w)&&!(/^besuchen$/i.test(w)&&/\bkomm(?:t|en)\b/i.test(s)))continue;
    if(/^besuch$/i.test(w)&&/^\s+beim?\b(?!\s+uns\b)/i.test(rest))continue;
    return true;
  }
  return false;
}
function besuchImKalender(jetzt,cal){
  const tag=/^\d{4}-\d\d-\d\d$/;
  for(const t of Array.isArray(cal?.termine)?cal.termine:[]){
    if(!t||typeof t.d!=="string"||!tag.test(t.d)||!besuchTitel(t.titel))continue;
    const zeit=!t.ganztag&&/^\d\d:\d\d$/.test(t.von||"");
    let bis=typeof t.bis_d==="string"&&tag.test(t.bis_d)&&t.bis_d>=t.d?t.bis_d:t.d;
    if(zeit&&bis>t.d&&t.bis==="00:00")bis=dnPlus(bis,-1);   // endet um 0 Uhr: letzter Tag ist der Vortag
    const ab=zeit?berlinMs(t.d,t.von)-BESUCH_VOR:berlinMs(t.d,"00:00"), ende=berlinMs(dnPlus(bis,1),"00:00");
    if(jetzt>=ab&&jetzt<ende)return true;
  }
  return false;
}
function gastWlanZeigen(){
  const k=$("#gast-wlan");if(!k)return;
  const da=!!(lichtUrl&&store.get(LICHT_KEY,"")&&petData&&petData.wlan)&&(besuch||besuchImKalender(Date.now(),calData));
  if(k.hidden===da)k.hidden=!da;
}
binde("#gast-wlan","click",wlanZeigen);

// Der Hausherr: Das Bild liegt im geschützten Speicher und wird nur mit Kalender-Passwort oder Dienst-PIN herausgegeben;
// ohne bleibt die Burg. Gezeigt wird es erst, wenn eines der beiden Geheimnisse auf diesem Gerät nachweislich stimmt
// (Termine oder Dienste sind entschlüsselt). Einmal geholt, bleibt es auf dem Gerät gemerkt (Abruf höchstens täglich).
let katerOk=false, katerLeer=false, katerBusy=false, katerAt=0;
const katerBild=src=>{const img=document.querySelector(".crest img");if(img&&/^data:image\/(jpeg|png|webp|avif|gif);base64,[A-Za-z0-9+/=]+$/.test(src||"")){img.src=src;katerOk=true;}};
async function katerTry(){
  if(katerBusy||!(calData||privData))return;
  if(!katerOk)katerBild(store.get("ablage:kater",null));
  if(Date.now()-katerAt<(katerOk||katerLeer?24*3600e3:10*60e3))return;   // kein Bild abgelegt: nur einmal am Tag nachfragen
  katerBusy=true;katerAt=Date.now();
  try{
    for(const [pw,id,da] of [[store.get(CAL_KEY,null),"kater:k",calData],[store.get(PIN_KEY,null),"kater:p",privData]]){
      if(!pw||!da||besuch&&BESUCH_ZUGANG.includes(id))continue;   // Besuch, während der Abruf mit dem Kalender-Passwort lief: nicht mit der PIN weiter
      try{const d=await datenHolen("kater",pw,id);if(d.inhalt?.img){katerLeer=false;store.set("ablage:kater",d.inhalt.img);katerBild(d.inhalt.img);break;}}
      catch(e){if(e.status===404){katerLeer=true;break;}if(e.status===0||e.status===429)break;}   // keine Verbindung oder gesperrt: später erneut, nichts weiter probieren
    }
  }finally{katerBusy=false;}
}
setTimeout(katerTry,3000);setInterval(katerTry,60000);
