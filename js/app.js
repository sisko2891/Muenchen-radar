// Die Seite läuft nie eingebettet in einer fremden Seite (dort könnten untergeschobene Tipper Licht oder Heizung schalten)
if(window.top!==window.self){document.documentElement.hidden=true;throw new Error("Einbetten ist nicht erlaubt");}
const MVG = "https://www.mvg.de/api/bgw-pt/v3";
const AUBING = "de:09162:1710";
const KINO = "https://kntkapi.apps.stroeermb.de/api/cinema/";
const WEST = /Buchenau|Geltendorf|F[üu]rstenfeldbruck|Puchheim|Eichenau|Grafrath|T[üu]rkenfeld|Sch[öo]ngeising|Freiham|Neuaubing|Gilching|Germering/i;
const STAMM = /Stammstrecke|Pasing und Ostbahnhof|Ostbahnhof und Pasing|Hauptbahnhof|Karlsplatz|Marienplatz|Isartor|Rosenheimer Platz|Hackerbr[üu]cke|Donnersbergerbr[üu]cke|Hirschgarten|Laim/i;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Adressen aus fremden Quellen: nur http(s) wird zum Link, alles andere (z. B. javascript:) nicht
const safeUrl = u => /^https?:\/\//i.test(String(u ?? "")) ? String(u) : "#";
// Link mit unsicherer oder fehlender Adresse (safeUrl ergab „#“): Antippen tut nichts – sonst öffnete sich die Seite selbst in einem neuen Tab
document.addEventListener("click", e => { if (e.target.closest?.('a[href="#"][target="_blank"]')) e.preventDefault(); }, true);
// Uhrzeit und Tag in München: einmal angelegte Formatierer (toLocale…String legt bei jedem Aufruf einen neuen an – teuer bei
// hunderten Terminen und Vorstellungen); ungültige Zeitpunkte ergeben wie dort „Invalid Date“ statt eines Fehlers
const F_HM=new Intl.DateTimeFormat("de-DE",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"}),
  F_DATUM=new Intl.DateTimeFormat("de-DE",{weekday:"short",day:"2-digit",month:"2-digit",timeZone:"Europe/Berlin"}),
  F_TAG=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin"}),   // "2026-12-12"
  F_SV=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin",year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"numeric",second:"numeric"});   // wie toLocaleString("sv-SE")
const fmtMit=(F,x)=>{const d=new Date(x);return isNaN(d)?"Invalid Date":F.format(d);};
const fmtT = ms => fmtMit(F_HM,ms);
const fmtD = ms => fmtMit(F_DATUM,ms);
let abgemeldet=false;   // nach „Dieses Gerät abmelden“ schreibt bis zum Neuladen nichts mehr auf das Gerät (auch kein noch laufender Abruf)
// Besuchsmodus (Seite „Haushalt“, Übersicht oben rechts): blendet alles zur Arbeit aus – deine Dienste, ihr Arbeitsstatus, Urlaub. Beim
// Einschalten verschwinden Dienst-PIN und alles, was nur mit ihr zu lesen ist, vom Gerät (BESUCH_PRIV, BESUCH_ZUGANG); beendet wird
// er nur mit der Dienst-PIN. Solange er an ist, schreibt nichts davon wieder auf das Gerät (auch kein noch laufender Abruf).
let besuch=false;
// dazu, was aus den Diensten abgeleitet ist: zuletzt gesendete Absenk- und Saugroboter-Fenster (wann beide außer Haus sind),
// zuletzt gemessene Fahrzeit
const BESUCH_PRIV=["privatPin","ablage:privat","ablage:eigen","falsch:privat","abPlan","saPlan","wegMin"], BESUCH_ZUGANG=["privat","kater:p"];   // Zugangsschlüssel aus der PIN
const store = {
  get(k,d){try{const v=localStorage.getItem(k);if(!v)return d;const w=JSON.parse(v);return w==null?d:w}catch{return d}},   // gespeichertes „null“ zählt wie „nichts gespeichert“
  set(k,v){if(abgemeldet||(besuch&&BESUCH_PRIV.includes(k)))return;
    if(besuch&&k==="zugang"&&v&&typeof v==="object"){v={...v};for(const i of BESUCH_ZUGANG)delete v[i];}
    try{localStorage.setItem(k,JSON.stringify(v))}catch{}}
};
besuch=store.get("besuch",false)===true;
/* ---------- Regeln: Zeiten rund um Arbeitsweg, Heizungs-Absenkung und Nachtanzeige ----------
   Sie stehen nicht im öffentlichen Code: Sie kommen verschlüsselt mit den Diensten (privData.regeln, eingetragen über das
   Secret REGELN, siehe scripts/fetch_privat.py) und werden auf dem Gerät gemerkt (Schlüssel „regeln“) – so gelten sie auch im
   Besuchsmodus und beim Start sofort. Ohne Regeln gelten die Vorgaben; was eine Uhrzeit braucht und keine hat (null), ruht.
   Die Prüfung entspricht fetch_privat._regeln_pruefen(): nur bekannte Schlüssel mit gültigen Werten. */
const REGELN_ZEIT=["nachtAb","nachtBis","sieAb","sieBis","sieZurueck","abBeginn","abEnde"],
  REGELN_ZAHL={wegVorlauf:[0,180],wegSchaetz:[5,240],nachtVorLos:[0,240],abVorheiz:[0,180],abDauer:[15,720]},
  REGELN_VORGABE={"wegVorlauf":30,"wegSchaetz":40,"nachtAb":null,"nachtBis":null,"nachtVorLos":45,"sieAb":null,"sieBis":null,"sieZurueck":null,"abBeginn":null,"abEnde":null,"abVorheiz":20,"abDauer":120};
function regelnPruefen(x){
  if(!x||typeof x!=="object"||Array.isArray(x))return null;
  const o={};
  for(const k of REGELN_ZEIT)if(typeof x[k]==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x[k]))o[k]=x[k];
  for(const k of Object.keys(REGELN_ZAHL)){const v=x[k],[lo,hi]=REGELN_ZAHL[k];if(Number.isInteger(v)&&v>=lo&&v<=hi)o[k]=v;}
  return o;
}
const RG={...REGELN_VORGABE,...(regelnPruefen(store.get("regeln",null))||{})};
const rgMin=s=>+s.slice(0,2)*60+ +s.slice(3,5);   // "HH:MM" → Minuten seit Mitternacht
// Uhrzeit für einen Satz: "15:00" → „15 Uhr“, "15:05" → „15:05 Uhr“
const rgUhr=s=>(+s.slice(0,2))+(s.slice(3,5)==="00"?"":":"+s.slice(3,5))+" Uhr";
// Regeln aus den frisch entschlüsselten Diensten übernehmen (fehlen sie dort, gelten wieder die Vorgaben)
function regelnSetzen(x){
  const neu=regelnPruefen(x)||{}, alt=regelnPruefen(store.get("regeln",null))||{};
  for(const k of Object.keys(RG))delete RG[k];
  Object.assign(RG,REGELN_VORGABE,neu);
  if(JSON.stringify(neu)!==JSON.stringify(alt))store.set("regeln",Object.keys(neu).length?neu:null);
}
// Gerätekennung (128 Bit Zufall, nichts über die Person): Die eigenen Dienste erkennen damit ein Gerät wieder, das sich
// schon angemeldet hat – auch nach einem Adresswechsel. Sperren nach fremden Fehlversuchen treffen es dann nicht mit.
const GERAET=(()=>{let g=store.get("geraet","");if(!/^[0-9a-f]{32}$/.test(g)){g=[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,"0")).join("");store.set("geraet",g);}return g;})();
// Abruf mit Zeitlimit, damit hängende Verbindungen (WLAN-Aussetzer) nicht ewig offen bleiben
const fetchT=(url,opt={},ms=20000)=>{
  if(typeof AbortSignal!=="undefined"&&AbortSignal.timeout)return fetch(url,{...opt,signal:AbortSignal.timeout(ms)});
  if(typeof AbortController==="undefined")return fetch(url,opt);
  const c=new AbortController(), t=setTimeout(()=>c.abort(),ms);   // ältere Browser (Safari vor 16): Limit bis zur Antwort
  return fetch(url,{...opt,signal:c.signal}).finally(()=>clearTimeout(t));
};
async function getJSON(url){const r=await fetchT(url,{cache:/^https?:/i.test(url)?"no-store":"no-cache"});if(!r.ok)throw new Error(r.status);return r.json();}
// verständlicher Fehlertext statt Browser-Meldungen wie „Failed to fetch“
const errTxt=e=>e?.name==="TimeoutError"?"Zeitüberschreitung":/^(Failed to fetch|Load failed|NetworkError)/.test(e?.message||"")?"keine Verbindung":(e?.message||"Fehler");
function setPill(el,state,text){if(!el)return;el.className="pill "+state;el.innerHTML='<i></i><span class="pt">'+esc(text)+"</span>";}
// Bindung nur, wenn es das Element gibt: Fehlt eine ID (Umbau), läuft der Rest der Seite trotzdem weiter
function binde(sel,ev,fn,opt){const el=typeof sel==="string"?$(sel):sel;if(el)el.addEventListener(ev,fn,opt);return el;}
const offen=id=>{const e=document.getElementById(id);return !!e&&!e.hidden;};   // Fenster/Overlay gerade sichtbar?
const setzT=(sel,v)=>{const e=$(sel);if(e&&e.textContent!==v)e.textContent=v;};
var seite="start", uebBereit=false;   // gezeigte Seite (Router weiter unten) · Übersicht erst zeichnen, wenn das Skript ganz geladen ist
// Katzinger, der Hausgeist (js/katzinger.js): nach jedem Zeichnen neu setzen – er sucht sich selbst eine freie Stelle
const katzinger=L=>{try{if(typeof kzBald==="function")kzBald(L);}catch{}};

/* ---------- Dieses Gerät (Seite „Haushalt“): Besuchsmodus und Abmelden ---------- */
// „Dieses Gerät abmelden“: entfernt PIN, Passwörter und die gemerkten privaten Daten von diesem Gerät (Einstellungen wie
// Kino oder Merkliste bleiben). Zweimal tippen, damit ein versehentlicher Tipper am Wand-Display nichts löscht.
const GERAET_ZUGANG=["privatPin","kalenderPass","heizungPass","lichtPass","wegPass","zugang"];
const GERAET_GEHEIM=["privatPin","kalenderPass","heizungPass","lichtPass","wegPass","zugang","geraet","ablage:privat","ablage:kalender","ablage:kater","falsch:privat","falsch:kalender","dienstGesehen","wegMin",
  "ablage:eigen","abPlan","abWeg","saPlan","nzVon","nzEigen","regeln","baeder","pr","besuch"];   // Homeoffice-Auswahl (Hülle), zuletzt gesendeter Absenkplan (Heizung, Saugroboter), hier beendete Absenkungen · Notiz-Absender und hier geschriebene Notizen (Zuordnung des Geräts) · Auswahl der Bäder und P+R-Anlagen · Besuchsmodus (ohne PIN und Passwörter gibt es nichts mehr auszublenden)
let abmeldenBis=0, abmeldenAb=0;
binde("#crest","click",()=>zeige("start"));   // Wappen: zurück zur Übersicht
binde("#sp-ab","click",()=>{
  const b=$("#sp-ab");
  if(Date.now()>abmeldenBis){abmeldenBis=Date.now()+6000;abmeldenAb=Date.now()+700;b.classList.add("sicher");b.querySelector("b").textContent="Wirklich? Nochmal tippen";
    setTimeout(()=>{if(Date.now()>=abmeldenBis)abmeldenZurueck();},6100);return;}
  if(Date.now()<abmeldenAb)return;   // Doppeltipp oder Prellen: Die Nachfrage muss erst zu lesen sein
  try{absenkLeeren();}catch{}   // Absenkplan im Heizungsdienst löschen, solange das Passwort noch da ist
  try{saPlanLeeren(true);}catch{}   // ebenso beim Saugroboter-Dienst
  try{if(besuch)saBesuchAus();}catch{}   // Besuch hier beenden (der Dienst merkt ihn je Gerät; sonst ruht die Automatik bis zu 72 h)
  GERAET_GEHEIM.forEach(k=>{try{localStorage.removeItem(k);}catch{}});
  abgemeldetZeigen();
});
// nach dem Abmelden: Inhalt sofort leeren (keine Dienste/Termine mehr im Speicher der Seite) und neu laden, sobald die Seite
// erreichbar ist – offline stünde sonst eine Fehlerseite an der Wand. Gilt auch für weitere offene Tabs dieses Browsers.
function abgemeldetZeigen(){
  if(abgemeldet)return;abgemeldet=true;
  try{dnPause=undefined;dnWahl=null;hoDaten=null;hoGeladen=false;hoAenderung={};clearTimeout(hoTimer);hoTimer=null;clearTimeout(abTimer);namenRaeumen();}catch{}
  // alles Übrige, das hinter einem Passwort lag: Notizen, Heizung, Licht, Futter/Klo, Fahrzeit, WLAN – vor dem Neuzeichnen
  // (renderDuty zeichnet die Übersicht neu; mit noch vorhandenen Daten stünden die Räume sonst wieder da)
  try{heatData=null;lichtData=null;petData=null;nzListe=[];hhListe=[];hhImport=null;hhInfoZu();hhEdZu();wegInfo=null;wegStatus="";heatLoginStop();lichtPollStop();saData=null;saEin=null;saFrageZu();muData=null;muBild={h:"",url:"",laedt:""};muRaum=null;muBlattZu();muVerbStop();muAlles();}catch{}
  try{privData=null;calData=null;renderDuty();renderCal();}catch{}   // Dienste und Termine aus der Seite nehmen
  for(const id of ["dn-inhalt","dn-konto","dn-abruf"]){const el=document.getElementById(id);if(el){el.innerHTML="";el._html="";}}   // auch die Übersicht
  for(const id of ["nz","nz-zettel","nz-nacht","nz-pop-in","heat-rooms","heat-msg","licht-list","licht-msg","nt-rows","wlan-qr","wlan-pw","wlan-name","dn-fuss",
    "fokus","fokus-kacheln","zeitleiste","tageskarten","zuhause-r","zuhause-f","zuhause-ab","zuhause-pet","ho-wahl","ab-band","werwo","nav-licht","lueft",
    "zuhause-s","hh-l","hh-zahl","mu-box","mu-msg","mu-s-i","mu-s-ziel","mu-titel","mu-von","mu-album","mu-info","mu-next","mu-wo-t","sa-band","sa-oben","sa-bed","sa-wa","sa-au","sa-fuss","sa-stamp"]){const el=document.getElementById(id);if(el){el.textContent="";el._html="";}}   // auch die Übersicht
  document.getElementById("heute")?.classList.remove("gf");   // grüner Schimmer „beide zu Hause“ verrät den Dienstplan
  katzinger();   // die zwei Katzen ebenso (abgemeldet: Katzinger räumt alles weg)
  for(const el of [document.querySelector("#duty-days .pt"),document.getElementById("pill-fenster")])if(el)el.textContent="";
  document.querySelectorAll("img[src^='data:'],img[src^='blob:']").forEach(i=>i.removeAttribute("src"));   // Bild des Hausherrn
  const m=document.createElement("div");m.className="abgemeldet";m.textContent="Dieses Gerät ist abgemeldet – die Seite lädt gleich neu.";
  document.body.append(m);document.documentElement.classList.add("abgemeldet");
  const neu=async()=>{try{await pageText();location.reload();}catch{setTimeout(neu,30000);}};neu();
}
// Weitere Tabs desselben Browsers: Besuch an → dort ebenso räumen (die PIN verschwindet dann nicht durch ein Abmelden);
// Besuch aus → die Dienste mit der neu gespeicherten PIN laden
addEventListener("storage",e=>{
  if(e.key==="besuch"){if(abgemeldet)return;const an=e.newValue==="true";
    if(an&&!besuch){besuch=true;besuchRaeumen();besuchZeichnen();}else if(!an&&besuch){besuch=false;besuchZeichnen();loadPriv();}return;}
  if(e.key===PIN_KEY&&e.newValue===null&&localStorage.getItem("besuch")==="true")return;
  if(e.key===null||(GERAET_ZUGANG.includes(e.key)&&e.newValue===null&&e.oldValue!==null))abgemeldetZeigen();});
function abmeldenZurueck(){abmeldenBis=0;const b=$("#sp-ab");if(!b)return;b.classList.remove("sicher");const t=b.querySelector("b");if(t)t.textContent="Gerät abmelden";}
/* Besuchsmodus: Einschalten mit einem Tipp (Seite „Haushalt“, „Besuch – Privates ausblenden“), Beenden nur mit der Dienst-PIN
   (Knopf „Besuch · beenden“ oben rechts auf der Übersicht bzw. derselbe Knopf auf „Haushalt“ → PIN-Feld).
   Einschalten: Eine noch nicht gespeicherte Homeoffice-Auswahl bzw. eingegebene Namen werden zuerst gespeichert (Versuche starten
   höchstens BESUCH_WARTE lang; ein schon gesendetes Speichern wird bis BESUCH_HART abgewartet), sonst verworfen – der Hinweis
   nennt, was davon betroffen war.
   Danach verschwinden vom Gerät die Dienst-PIN, die daraus abgeleiteten Zugangsschlüssel und die nur mit ihr lesbaren Ablagen
   (Dienste, Homeoffice-Auswahl), aus der Seite die entschlüsselten Dienste, Abrufpause, Homeoffice-Auswahl und alle Anzeigen davon.
   Kalender-, Heizungs-, Licht- und Arbeitsweg-Passwort bleiben. Ohne PIN lädt nichts Privates nach, auch kein Takt; die Homeoffice-
   Auswahl ruht, neue Absenkpläne ebenso (der zuletzt gesendete Plan läuft beim Heizungsdienst weiter und bleibt sichtbar).
   Beenden: PIN wie bei der normalen Eingabe über den geschützten Speicher prüfen (Zugangsschlüssel → /blob/privat → entschlüsseln);
   erst danach PIN speichern, Besuch aus, Daten neu laden. Falsch, gesperrt (429), ohne Verbindung oder noch keine Dienste im
   Speicher (404 – ohne sie prüft der Speicher keinen Schlüssel, auch nicht bei Pause oder Homeoffice): Meldung, Besuch bleibt an. */
const BESUCH_WARTE=8000, BESUCH_HART=30000;   // HART: ein gesendetes Speichern endet spätestens nach fetchT (20 s) samt Verschlüsseln
let besuchWechsel=false, besuchPruefe=false;
function besuchKnopf(){
  const b=$("#sp-besuch");
  if(b){b.setAttribute("aria-pressed",String(besuch));
    const s=b.querySelector("small"), t=besuchWechsel?"speichert …":besuch?"an – beenden mit Dienst-PIN":"Privates ausblenden";if(s&&s.textContent!==t)s.textContent=t;}
  const c=$("#pill-besuch");if(c&&c.hidden===besuch)c.hidden=!besuch;
  document.documentElement.classList.toggle("besuch",besuch);
}
// alles Private aus Gerätespeicher, Seite und Anzeige nehmen (siehe oben)
function besuchRaeumen(){
  for(const k of BESUCH_PRIV)try{localStorage.removeItem(k);}catch{}
  try{const z=store.get("zugang",{});if(z&&typeof z==="object"&&BESUCH_ZUGANG.some(i=>i in z)){for(const i of BESUCH_ZUGANG)delete z[i];localStorage.setItem("zugang",JSON.stringify(z));}}catch{}
  for(const i of BESUCH_ZUGANG)delete zugangNeu[i];
  privData=null;privHolen.t=0;privFrisch=0;dnPause=undefined;dnWahl=null;dnFehler="";abGesendet=null;
  hoGen++;hoDaten=null;hoGeladen=false;hoStand=null;hoAenderung={};clearTimeout(hoTimer);hoTimer=null;hoFrisch=0;hoNeu=false;hoHinweis="";hoStatus="";hoFehler="";encMerk=null;
  namenRaeumen();   // Vornamen: aus Seite, Feldern und Zustand
  wegInfo=null;wegShift=null;wegFehler=null;wegStatus="";
  for(const id of ["dn-inhalt","dn-konto","dn-abruf","dn-fuss","dn-stand","ho-wahl","nt-rows","fokus","fokus-kacheln","zeitleiste","tageskarten","werwo"]){
    const el=document.getElementById(id);if(el){el.textContent="";el._html="";}}
  document.getElementById("heute")?.classList.remove("gf");
  const kn=$("#duty-days");if(kn){delete kn.dataset.today;delete kn.dataset.label;const pt=kn.querySelector(".pt");if(pt)pt.textContent="";}
  const pi=$("#pin-input");if(pi)pi.value="";setzT("#pin-err","");
}
function besuchZeichnen(){
  besuchKnopf();
  for(const f of [renderDuty,renderCal,hoSeiteZeigen,renderHeat,loadWeg,nightRefresh,saZeichnen,hhKasten,hhInfoZeigen,hhEdChips])try{f();}catch(e){console.warn("Besuch:",e&&e.message);}
  if(uebBereit)try{uebersichtZeigen();}catch{}
}
// Einschalten: (async) Homeoffice-Auswahl bzw. eingegebene Namen sichern, dann räumen. Ausschalten kann nur besuchBeenden (mit der PIN).
async function besuchSetzen(an){
  if(an!==true||besuch||besuchWechsel)return;
  besuchWechsel=true;besuchKnopf();let verworfen=null, laeuft=null;
  try{
    const offenHO=()=>Object.keys(hoAenderung).length>0||hoNeu||namenOffen;   // auch eingegebene Namen
    if(offenHO()||hoSpeichert){
      // neue Versuche nur bis BESUCH_WARTE; ein schon gesendetes Speichern (langsames WLAN) bis zu seinem Ende abwarten –
      // sonst hieße es „verworfen“, obwohl der Speicher die Auswahl noch annimmt
      const t0=Date.now(), bis=t0+BESUCH_WARTE, hart=t0+BESUCH_HART;let n=0;
      while((offenHO()||hoSpeichert||hoLaeuft)&&(Date.now()<bis||hoSpeichert&&Date.now()<hart)){
        if(!hoSpeichert&&!hoLaeuft&&offenHO()){if(n++>=2||Date.now()>=bis)break;hoSpeichern();}
        await new Promise(r=>setTimeout(r,200));
      }
      // für den Hinweis getrennt: was noch gespeichert wird bzw. was verworfen wird (Homeoffice-Auswahl und/oder Namen)
      if(hoSpeichert)laeuft=besuchWas(hoSpeichertMit.ho,hoSpeichertMit.namen)||besuchWas(true,false);
      else verworfen=besuchWas(Object.keys(hoAenderung).length>0,namenOffen);
    }
  }catch{}
  besuch=true;store.set("besuch",true);besuchRaeumen();besuchWechsel=false;besuchZeichnen();saBesuch(true);   // Saugroboter: Automatik ruht
  toast(laeuft?`Besuchsmodus an – ${laeuft.t} ${laeuft.mz?"werden":"wird"} noch gespeichert, bitte nach dem Besuch prüfen`
    :verworfen?`Besuchsmodus an – ${verworfen.t} ${verworfen.mz?"ließen":"ließ"} sich nicht speichern und ${verworfen.mz?"wurden":"wurde"} verworfen`
    :"Besuchsmodus an – Privates ist ausgeblendet");
}
// Hinweis beim Einschalten: Homeoffice-Auswahl und/oder eingegebene Namen (mz: Mehrzahl fürs Verb); keins von beiden: null
function besuchWas(ho,namen){
  return ho&&namen?{t:"die Homeoffice-Auswahl und die eingegebenen Namen",mz:true}:namen?{t:"die eingegebenen Namen",mz:true}
    :ho?{t:"die Homeoffice-Auswahl",mz:false}:null;
}
async function besuchBeenden(pin){
  const d=await datenHolen("privat",pin);   // 404 (noch keine Dienste im Speicher): ohne sie lässt sich die PIN nirgends prüfen
  let klar=null;try{klar=await entPriv(d.inhalt,pin);}catch{}
  if(!besuch)return;   // inzwischen anders beendet (weiterer Tab)
  besuch=false;store.set("besuch",false);
  store.set(PIN_KEY,pin);zugangMerken("privat");store.set("falsch:privat",0);
  if(klar){privHolen.t=d.t;store.set("ablage:privat",d.inhalt);privData=klar;privFrisch=Date.now();regelnSetzen(klar.regeln);}
  hoGeladen=false;besuchZeichnen();saBesuch(false);
  if(privData){hoLaden();pauseLaden();katerTry();}else loadPriv();
}
function besuchEndeAuf(){
  if(!besuch)return;const w=$("#besuch-ende");if(!w)return;
  w.hidden=false;setzT("#be-err","");const i=$("#be-pin");if(i){i.value="";setTimeout(()=>i.focus(),60);}
}
function besuchEndeZu(){const w=$("#besuch-ende");if(!w)return;w.hidden=true;const i=$("#be-pin");if(i){i.value="";i.blur();}setzT("#be-err","");}
binde("#be-form","submit",async e=>{
  e.preventDefault();const i=$("#be-pin"), ok=$("#be-ok"), pin=i?.value||"";if(!pin||besuchPruefe)return;
  if(i)i.value="";besuchPruefe=true;if(ok)ok.disabled=true;setzT("#be-err","Prüfe …");
  try{await besuchBeenden(pin);besuchEndeZu();toast("Besuchsmodus aus – Dienste und Homeoffice sind wieder da");}
  catch(x){
    for(const k of BESUCH_ZUGANG)delete zugangNeu[k];
    setzT("#be-err",x.status===401?`PIN falsch${x.data?.rest!=null?` – noch ${x.data.rest} ${x.data.rest===1?"Versuch":"Versuche"}`:""}. Der Besuchsmodus bleibt an.`
      :x.status===429?`Zu viele Fehlversuche – gesperrt bis ${x.data?.bis?fmtT(x.data.bis):"später"}. Der Besuchsmodus bleibt an.`
      :x.status===404?"Im Speicher liegen noch keine Dienste – die PIN lässt sich erst nach dem nächsten Abgleich prüfen. Der Besuchsmodus bleibt an."
      :"Keine Verbindung zum Speicher – die PIN lässt sich gerade nicht prüfen. Der Besuchsmodus bleibt an.");
    i?.focus();}
  finally{besuchPruefe=false;if(ok)ok.disabled=false;}
});
binde("#be-nein","click",besuchEndeZu);
binde("#besuch-ende","click",e=>{if(e.target.id==="besuch-ende")besuchEndeZu();});
binde("#besuch-ende","keydown",e=>{if(e.key==="Escape")besuchEndeZu();});
binde("#pill-besuch","click",besuchEndeAuf);
binde("#sp-besuch","click",e=>{e.stopPropagation();if(besuch)besuchEndeAuf();else besuchSetzen(true);});

/* ---------- Uhr (rechte Spalte der Übersicht), Datum im Kopf von „Heute“ ---------- */
const F_LANG=new Intl.DateTimeFormat("de-DE",{weekday:"long",day:"numeric",month:"long",timeZone:"Europe/Berlin"});
function tick(){
  setzT("#clock",fmtT(Date.now()));
  setzT("#heute-dat",F_LANG.format(new Date()));
}
// Takt alle 10 s, an der vollen Minute ausgerichtet (sonst zeigt die Uhr bis zu 10 s lang die alte Minute). Die Übersicht wird
// nur gezeichnet und vermessen, wenn sie zu sehen ist (nicht auf anderen Seiten, nicht unter der Nachtanzeige, nicht bei
// verborgener Seite) – beim Wechsel auf die Übersicht und beim Ende der Nachtanzeige zeichnet sie sich selbst neu.
const uebSichtbar=()=>seite==="start"&&!document.hidden&&document.getElementById("night")?.hidden!==false;
(function takt(){tick();if(uebBereit&&uebSichtbar())uebersichtZeigen();setTimeout(takt,10000-Date.now()%10000+20);})();

/* ---------- Privat: Dienste (verschlüsselt, PIN) ---------- */
const PIN_KEY="privatPin";
let privDa=false, privData=null;
// Besuchsmodus (oben bei store): gilt nur auf diesem Gerät, übersteht das Neuladen und endet nur mit der Dienst-PIN.
const dienstDaten=()=>besuch?null:privData;
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));

/* ---------- Geschützter Speicher (Dienste, Termine, Bild des Hausherrn) ----------
   Die verschlüsselten Daten liegen nicht im öffentlichen Projekt, sondern in einem eigenen Dienst (daten/).
   Er gibt sie nur gegen einen Zugangsschlüssel heraus, der hier aus PIN bzw. Passwort berechnet wird, und
   begrenzt Fehlversuche. Entschlüsselt wird weiterhin erst hier im Browser. */
let datenUrl=null, datenUrlAt=0, datenUrlP=null;
const hexOf=buf=>[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
const LOKAL=/^(localhost|127\.0\.0\.1)$/.test(location.hostname);   // nur für Tests am eigenen Rechner
// Adresse eines eigenen Dienstes aus data/<name>.json – Passwörter und Schlüssel gehen nur an die eigenen Dienste
// (wie scripts/daten.py und scripts/selbsttest.py; die CSP in index.html begrenzt zusätzlich). Sonst "".
const dienstAdresse=u=>{u=typeof u==="string"?u.replace(/\/+$/,""):"";
  return /^https:\/\/[a-z0-9-]+\.katzingers-castle\.workers\.dev$/.test(u)||(LOKAL&&/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(u))?u:"";};
// Adresse des Dienstes (data/daten.json). Gleichzeitige Anfragen teilen sich einen Abruf; nach einem Fehlschlag
// wird frühestens nach 30 s erneut gesucht.
function datenAdresse(){
  if(datenUrl)return Promise.resolve(datenUrl);
  if(datenUrlP)return datenUrlP;
  if(Date.now()-datenUrlAt<30000)return Promise.resolve(null);
  datenUrlAt=Date.now();
  return datenUrlP=(async()=>{
    try{datenUrl=dienstAdresse((await getJSON("data/daten.json")).url)||null;}   // nur eigene Dienste (wie die übrigen)
    catch{datenUrl=null;}
    datenUrlP=null;return datenUrl;})();
}
// Zugangsschlüssel: PBKDF2 wie im Datenabgleich (scripts/daten.py). Die Berechnung dauert spürbar, deshalb wird das
// Ergebnis gemerkt – zusammen mit einem Fingerabdruck des Geheimnisses, damit ein geändertes neu berechnet wird.
async function zugangKey(geheim,name,id){
  const te=new TextEncoder(), fp=hexOf(await crypto.subtle.digest("SHA-256",te.encode(id+"\n"+geheim))).slice(0,16), c=store.get("zugang",{})||{};
  if(c[id]?.f===fp)return c[id].k;
  if(zugangNeu[id]?.f===fp)return zugangNeu[id].k;
  const base=await crypto.subtle.importKey("raw",te.encode(geheim),"PBKDF2",false,["deriveBits"]);
  const k=hexOf(await crypto.subtle.deriveBits({name:"PBKDF2",salt:te.encode("katzingers-castle/zugang/v1/"+name),iterations:600000,hash:"SHA-256"},base,256));
  if(!besuchOhne(id))zugangNeu[id]={f:fp,k};return k;   // noch unbestätigt: nur im Speicher der Seite, nicht auf dem Gerät
}
// erst wenn der Speicher den Schlüssel angenommen hat, wird er auf dem Gerät gemerkt – von einer falschen Eingabe bleibt nichts zurück
const zugangNeu={};
// Besuchsmodus: Schlüssel aus der PIN weder merken noch im Speicher der Seite lassen – auch nicht aus einer Berechnung oder einem
// Abruf, der vor dem Einschalten begann (Fingerabdruck f erlaubte sonst, PIN-Kandidaten ohne Speicher durchzuprobieren).
// Ausnahme: die Prüfung „Besuch beenden“ (besuchPruefe) – ihr Schlüssel „privat“ wird nach dem Beenden gemerkt.
const besuchOhne=id=>besuch&&BESUCH_ZUGANG.includes(id)&&!(besuchPruefe&&id==="privat");
function zugangMerken(id){if(besuchOhne(id)){delete zugangNeu[id];return;}if(besuch&&BESUCH_ZUGANG.includes(id))return;
  const n=zugangNeu[id];if(!n)return;delete zugangNeu[id];const neu=store.get("zugang",{})||{};neu[id]=n;store.set("zugang",neu);}   // frisch lesen: gleichzeitige Berechnungen überschreiben sich nicht
// liefert {inhalt,t}; Fehler tragen .status: 401 Schlüssel falsch, 404 nichts abgelegt, 429 gesperrt, 0 keine Verbindung
async function datenHolen(name,geheim,id=name){
  const url=await datenAdresse();
  if(!url){const e=new Error("Speicher nicht erreichbar");e.status=0;throw e;}
  let r;try{r=await fetchT(`${url}/blob/${name}`,{cache:"no-store",headers:{"X-Castle-Key":await zugangKey(geheim,name,id),"X-Castle-Geraet":GERAET}});}catch(e){e.status=0;throw e;}
  const d=await r.json().catch(()=>({}));
  if(!r.ok){if(r.status===401)delete zugangNeu[id];const e=new Error(d.error||("Fehler "+r.status));e.status=r.status;e.data=d;throw e;}
  zugangMerken(id);
  return d;
}
// Passte ein gespeichertes Geheimnis nicht (z. B. nach PIN-Wechsel), wird es 6 Stunden nicht von selbst erneut probiert –
// sonst würde die Seite ihre eigenen Fehlversuche aufbrauchen. Eine neue Eingabe gilt sofort.
const falschGemerkt=n=>Date.now()-(store.get("falsch:"+n,0)||0)<6*3600e3;
const sperrText=e=>e.status===401?`falsch${e.data?.rest!=null?` (noch ${e.data.rest} ${e.data.rest===1?"Versuch":"Versuche"})`:""}`
  :e.status===-2?"Abgelegte Dienste nicht lesbar – nach dem nächsten Abgleich erneut versuchen"
  :e.status===429?`Zu viele Fehlversuche – gesperrt bis ${e.data?.bis?fmtT(e.data.bis):"später"}`
  :e.status===404?"Noch keine Daten abgelegt":"Keine Verbindung zum Speicher";
// Wiederholung in kurzen Abständen, solange beim Start noch nichts geladen werden konnte (danach reicht der Stundentakt)
// Nach einem geglückten Laden zählt es wieder von vorn (ein späterer Aussetzer bekäme sonst keine schnellen Versuche mehr).
const baldNochmal=(()=>{const z={};return (name,fn,offen=true)=>{z[name]=z[name]||{n:0,t:null};clearTimeout(z[name].t);if(!offen){z[name].n=0;return;}if(z[name].n++<8)z[name].t=setTimeout(fn,60000);};})();
async function decryptPriv(enc,pin){
  if(!enc||typeof enc!=="object"||!Number.isInteger(enc.iter)||enc.iter<1e5||enc.iter>5e6||typeof enc.salt!=="string"||typeof enc.iv!=="string"||typeof enc.ct!=="string")
    throw new Error("Ablage: unerwartetes Format");   // ein defekter Eintrag mit riesiger Rundenzahl hinge sonst endlos
  const c=crypto.subtle;
  const base=await c.importKey("raw",new TextEncoder().encode(pin),"PBKDF2",false,["deriveKey"]);
  const key=await c.deriveKey({name:"PBKDF2",salt:b64(enc.salt),iterations:enc.iter,hash:"SHA-256"},base,{name:"AES-GCM",length:256},false,["decrypt"]);
  return JSON.parse(new TextDecoder().decode(await c.decrypt({name:"AES-GCM",iv:b64(enc.iv)},key,b64(enc.ct))));
}
// Ablage „privat“ nach dem Entschlüsseln in Form bringen: ein Objekt, eintraege nur als Liste von Einträgen mit Tag
// (eine formfremde Ablage ließ die Seite sonst gesperrt stehen)
function privForm(k){
  if(!k||typeof k!=="object"||Array.isArray(k))throw new Error("Ablage: unerwartetes Format");
  return {...k,eintraege:(Array.isArray(k.eintraege)?k.eintraege:[]).filter(e=>e&&typeof e==="object"&&typeof e.d==="string")};
}
const entPriv=async(enc,pin)=>privForm(await decryptPriv(enc,pin));
// Kalendertag in München, um off Tage verschoben. Gerechnet wird mit Kalendertagen (nicht mit 24-Stunden-Blöcken),
// damit rund um die Zeitumstellung kein Tag übersprungen oder doppelt gezählt wird.
const berlinDay=(off=0)=>{const [y,m,d]=F_TAG.format(new Date()).split("-").map(Number);return new Date(Date.UTC(y,m-1,d+off)).toISOString().slice(0,10);};
const nowHM=()=>new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Europe/Berlin"});
// Dienste eines Tages, aufbereitet für das Dienst-Feld und die Übersicht.
// art: krank = Kürzel „K“ oder „O (K)“ (krankgeschrieben; geht allem vor, ein geplanter Dienst des Tages entfällt), work = Dienst mit Uhrzeit,
// closed = gesperrt, sonder = „Änd“ (geänderter Dienst, Näheres steht in der Bemerkung), free = frei/Urlaub, none = kein Eintrag.
// Bei gesperrten Tagen steht in bem, was die Druckansicht als Bemerkung führt; hat sie sich geändert, nennt
// seit den Zeitpunkt (Sekunden) und alt den vorherigen Text. Bei „Änd“-Tagen tragen die Einträge selbst bemSeit/bemAlt.
const DN_ALT=18*3600e3, DN_GESEHEN="dienstGesehen";
// Pause des automatischen Dienstabrufs (krank, Urlaub): liegt im geschützten Speicher, gesetzt mit der Dienst-PIN.
// undefined = noch unbekannt, null = Abruf läuft, {seit, bis} = pausiert (bis = null: bis zum Fortsetzen)
let dnPause, dnWahl=null;
// gilt die Pause noch? (sie endet um 0 Uhr des gewählten Tages; der Speicher räumt sie beim nächsten Abfragen weg)
const pauseAktiv=()=>dnPause&&(!dnPause.bis||dnPause.bis>Date.now())?dnPause:null;
// Während einer Pause (krank, Urlaub) zählen die gemerkten Dienste ab dem Tag, an dem sie gesetzt wurde, bis zu ihrem Ende nicht
// als Dienst: kein Losfahren, keine Fahrzeit, keine Absenkung, keine Saugroboter-Fenster, Nachtanzeige wie an freien Tagen.
// Die Seite „Dienst“ listet sie weiter (Stand vor der Pause).
const dnOhnePause=l=>{const p=pauseAktiv();if(!p)return l;const ab=bTag(p.seit), bis=p.bis||Infinity;
  return l.filter(e=>!e.von||e.d<ab||berlinMs(e.d,e.von)>=bis);};
// Kürzel „K“ oder „O (K)“ aus dem Dienstplan: krankgeschrieben (genau so, Groß/Klein und Leerzeichen egal) – zu Hause wie frei, aber eigens beschriftet:
// kein Losfahren, keine Fahrzeit, keine Absenkung, Nachtanzeige wie an freien Tagen
const dnKrank=e=>!!e&&/^(?:k|o\s*\(\s*k\s*\))$/i.test(String(e.name||"").trim());
const dnName=e=>/^o$/i.test((e.name||"").trim())?"frei":dnKrank(e)?"krank":(e.name||"").trim();   // Kürzel "O" aus dem Dienstplan bedeutet dienstfrei
// Einträge, die als Dienst gelten: alle außer denen an Tagen mit „K“ (dort entfällt auch ein geplanter Dienst mit Uhrzeit)
function dnGilt(ein){const l=(Array.isArray(ein)?ein:[]).filter(e=>e&&typeof e==="object"), k=new Set(l.filter(dnKrank).map(e=>e.d));return k.size?l.filter(e=>!k.has(e.d)):l;}
const dnKurz=(t,n)=>t.length>n?t.slice(0,n-1).trimEnd()+"…":t;
const dnAend=e=>!e.von&&!e.gesperrt&&/^änd/i.test((e.name||"").trim());
function dayInfo(d){
  // „K“ geht allem vor: an dem Tag zählen weder Dienst noch gesperrt noch „Änd“ (auch keine geänderte Bemerkung, kein roter Punkt)
  const es=(dienstDaten()?.eintraege||[]).filter(e=>e.d===d), kr=es.filter(dnKrank), zeit=kr.length?[]:es.filter(e=>e.von), zu=kr.length?[]:es.filter(e=>e.gesperrt);
  const g=zu.find(e=>e.bem||e.bemSeit)||zu[0]||null;
  const aend=kr.length?[]:es.filter(dnAend);
  return {es,zeit,zu,aend,kr,art:kr.length?"krank":zeit.length?"work":zu.length?"closed":aend.length?"sonder":es.length?"free":"none",bem:(g?.bem||"").trim(),alt:(g?.bemAlt||"").trim(),seit:+g?.bemSeit||0,
    krBem:[...new Set(kr.map(e=>(e.bem||"").trim()).filter(Boolean))].join(" · ")};
}
// jüngste Änderung an der Bemerkung eines kommenden gesperrten oder „Änd“-Tages (0 = keine; Tage mit „K“ zählen nicht)
function dienstNeu(){const h=berlinDay();return Math.max(0,...dnGilt(dienstDaten()?.eintraege).filter(e=>(e.gesperrt||dnAend(e))&&e.d>=h).map(e=>+e.bemSeit||0));}
// ohne (sichtbare) Dienste: auch im ausgeblendeten Feld und in der Stand-Zeile nichts Privates stehen lassen
function dienstFeldLeeren(kn){
  kn.classList.remove("pausiert","aend","work","free","closed","sonder","krank");kn.dataset.today="";
  const pt=kn.querySelector(".pt");if(pt)pt.textContent="";const st=$("#dn-stand");if(st)st.textContent="";
  for(const id of ["dn-inhalt","dn-konto","dn-abruf","dn-fuss"]){const el=document.getElementById(id);if(el&&el._html!==""){el.innerHTML="";el._html="";}
    if(el&&id!=="dn-inhalt")el.hidden=true;}   // auch die (verborgene) Übersicht; geleerte Felder lassen keinen leeren Streifen stehen
}
// Hinweis auf der Dienst-Seite statt der Dienste (gesperrt, Besuch, Speicher nicht erreichbar); leer = Dienste zeigen
function dnSperre(text,pin){
  const s=$("#dn-sperre");if(!s)return;s.hidden=!text;setzT("#dn-sperre-t",text||"");
  const f=$("#pin-form");if(f)f.hidden=!pin;
}
function renderDuty(){
  try{hoSeiteZeigen();}catch{}   // Homeoffice-Auswahl (Seite „Dienst“): nur mit PIN, nicht im Besuchsmodus
  try{busPruefen();}catch{}   // Bus-Alternative hängt an PIN und Besuchsmodus: gleich nach dem Entschlüsseln prüfen
  const pill=$("#pill-duty"), kn=$("#duty-days");if(!pill||!kn)return;
  if(besuch){pill.hidden=kn.hidden=true;dnSperre("Besuchsmodus: Dienste und Homeoffice sind ausgeblendet – beenden mit der Dienst-PIN („Besuch · beenden“ oben rechts auf der Übersicht oder unter „Haushalt“).");dienstZu();dienstFeldLeeren(kn);return;}   // Besuch: kein Dienst-Feld, auch keine PIN-Abfrage
  if(!privDa&&!privData){pill.hidden=kn.hidden=true;dnSperre("Dienste gerade nicht erreichbar – neuer Versuch läuft.");dienstZu();dienstFeldLeeren(kn);return;}
  if(!privData){pill.hidden=false;pill.className="pill duty lock";pill.innerHTML="<i></i>Privat · PIN";kn.hidden=true;
    dnSperre("Dienste, Stundenkonto und Fahrzeit sind mit der PIN geschützt.",true);dienstZu();dienstFeldLeeren(kn);return;}
  pill.hidden=true;dnSperre("");   // freigeschaltet: das Dienst-Feld zeigt heute, angetippt die Dienst-Seite
  const today=berlinDay(), yest=berlinDay(-1);
  // laufender Nachtdienst vom Vortag
  const night=dnGilt(privData.eintraege).find(e=>e.d===yest&&e.ueber&&e.von&&nowHM()<e.bis);
  const i0=dayInfo(today);
  kn.classList.remove("work","free","closed","sonder","krank");kn.classList.add(night?"work":i0.art==="none"?"free":i0.art);
  dienstFeld();
  if(seite==="dienst")dienstZeigen();
  if(uebBereit)uebersichtZeigen();
}
/* Feld „Dienste“ rechts unter dem Datum: nur noch, was sonst nirgends steht – Dienstplan geändert (roter Punkt, bis die
   Seite „Dienst“ geöffnet wurde), Abruf pausiert, veralteter Stand (älter als 18 Stunden), Fehler der Fahrzeit-Abfrage.
   Der Dienst von heute steht unter „Heute“ (werwo), Fahrzeit und Losfahrzeit groß im Fokus – ohne Hinweis bleibt das Feld weg. */
function dienstFeld(){
  const kn=$("#duty-days");if(!kn)return;
  if(besuch||!privData){kn.hidden=true;return;}
  const neu=dienstNeu()>(+store.get(DN_GESEHEN,0)||0), pause=!!pauseAktiv(), stand=Date.parse(privData.stand||""), f=[];
  if(neu)f.push("Dienstplan geändert");
  if(pause)f.push("Abruf pausiert");
  // Dienste werden tagsüber etwa alle 3 Stunden geholt: Ist der Stand älter als 18 Stunden, klappt der Abruf nicht (pausiert: gewollt)
  else if(stand&&Date.now()-stand>DN_ALT)f.push("⚠ Stand "+fmtD(stand));
  kn.dataset.today=f.join(" · ");kn.classList.toggle("pausiert",pause);kn.classList.toggle("aend",neu);
  const t=kn.dataset.label||kn.dataset.today, pt=kn.querySelector(".pt");
  if(pt&&pt.textContent!==t)pt.textContent=t;
  kn.hidden=!t;
}
/* Übersicht der kommenden Dienste (Seite „Dienst“), nach Kalenderwochen geordnet */
const dnMontag=d=>{const t=new Date(d+"T12:00:00Z");t.setUTCDate(t.getUTCDate()-(t.getUTCDay()+6)%7);return t.toISOString().slice(0,10);};
const dnPlus=(d,n)=>{const t=new Date(d+"T12:00:00Z");t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
function dnKW(d){const t=new Date(d+"T12:00:00Z");t.setUTCDate(t.getUTCDate()+3-(t.getUTCDay()+6)%7);const j=new Date(Date.UTC(t.getUTCFullYear(),0,4));return 1+Math.round(((t-j)/864e5-3+(j.getUTCDay()+6)%7)/7);}
const dnTM=d=>d.slice(8,10)+"."+d.slice(5,7)+".";
function dnTagHTML(d,today,night){
  const i=dayInfo(d), dt=new Date(d+"T12:00:00Z"), wd=dt.toLocaleDateString("de-DE",{weekday:"short",timeZone:"UTC"}).replace(".","");
  // Feiertag (Bayern), schulfreier Tag und Schulferien
  const ft=feiertag(d), sf=schulfrei(d), fe0=ferienAm(d), fe=fe0&&fe0!==sf?fe0:null;
  const z=[];
  if(ft)z.push(`<span class="dn-ft">Feiertag · ${esc(ft)}</span>`);else if(sf)z.push(`<span class="dn-sf">schulfrei · ${esc(sf)}</span>`);
  if(d===today&&night)z.push(`<span class="dn-b dn-jetzt">Nachtdienst von gestern läuft bis ${esc(night.bis)}</span>`);
  for(const e of i.zeit){
    z.push(`<span class="dn-z">${esc(e.von)}–${esc(e.bis)}${e.ueber?'<sup title="endet am Folgetag">+1</sup>':""}${e.name?`<span class="dn-n">${esc(e.name)}</span>`:""}</span>`);
    if(e.bem)z.push(`<span class="dn-b">${esc(e.bem)}</span>`);
  }
  if(i.zu.length){
    z.push(`<span class="dn-g"><em>gesperrt</em>${i.bem?`<b>${esc(i.bem)}</b>`:i.seit?`<b>Bemerkung entfernt</b>`:""}</span>`);
    if(i.seit)z.push(`<span class="dn-ae">geändert ${esc(fmtD(i.seit*1000))} ${esc(fmtT(i.seit*1000))}${i.alt?` · vorher ${esc(i.alt)}`:""}</span>`);
  }
  // „Änd“: geänderter Dienst ohne Uhrzeit – was gilt, steht in der Bemerkung
  for(const e of i.aend){
    z.push(`<span class="dn-g"><em>${esc(dnName(e))}</em>${(e.bem||"").trim()?`<b>${esc(e.bem.trim())}</b>`:+e.bemSeit?`<b>Bemerkung entfernt</b>`:""}</span>`);
    if(+e.bemSeit)z.push(`<span class="dn-ae">geändert ${esc(fmtD(e.bemSeit*1000))} ${esc(fmtT(e.bemSeit*1000))}${(e.bemAlt||"").trim()?` · vorher ${esc(e.bemAlt.trim())}`:""}</span>`);
  }
  // ihr Tag (Partnerin) an Werktagen: Büro, Homeoffice, frei oder Urlaub (laut Auswahl bzw. Kalender)
  const sieT=!besuch&&!ft&&wTag(d)>=1&&wTag(d)<=5?sieTag(d,{cal:calData,ho:hoGeladen?hoSicht():null}):null;
  if(i.art==="krank")z.push(`<span class="dn-g dn-kr"><em>krank</em>${i.krBem?`<b>${esc(i.krBem)}</b>`:""}</span>`);
  else if(!i.zeit.length&&!i.zu.length&&!i.aend.length){
    z.push(`<span class="dn-frei">${esc(i.es.length?([...new Set(i.es.map(dnName).filter(Boolean))].join(" · ")||"frei"):"kein Eintrag")}</span>`);
    for(const b of new Set(i.es.map(e=>(e.bem||"").trim()).filter(Boolean)))z.push(`<span class="dn-b">${esc(b)}</span>`);
  }
  if(sieT)z.push(`<span class="dn-sie s-${sieT.k}">${werMit("sie",namenSicht())} ${esc(SIE_TXT[sieT.k])}</span>`);
  return `<div class="dn-tag ${i.art}${d===today?" heute":""}${dt.getUTCDay()%6===0?" we":""}${(i.zu.length&&i.seit)||i.aend.some(e=>+e.bemSeit)?" aend":""}${ft?" ft":""}" data-d="${esc(d)}"><span class="dn-d"><b>${esc(d===today?"Heute":wd)}</b><small>${esc(d===today?wd+" ":"")}${dnTM(d)}</small>${fe?`<small class="dn-fe" title="${esc(fe)}">Ferien</small>`:""}</span><span class="dn-m">${z.join("")}</span></div>`;
}
function dienstZeigen(){
  if(!dienstDaten())return;
  const today=berlinDay(), yest=berlinDay(-1), ein=privData.eintraege||[];
  const night=dnGilt(ein).find(e=>e.d===yest&&e.ueber&&e.von&&nowHM()<e.bis);
  const tage=[...new Set([today,...ein.map(e=>e.d).filter(d=>d>today)])].sort();
  const wochen=new Map();for(const d of tage){const m=dnMontag(d);if(!wochen.has(m))wochen.set(m,[]);wochen.get(m).push(d);}
  const m0=dnMontag(today);
  const html=[...wochen].map(([m,ds])=>{
    const titel=m===m0?"Diese Woche":m===dnPlus(m0,7)?"Nächste Woche":"KW "+dnKW(m);
    return `<section class="dn-w"><h3>${titel}<small>${m===m0||m===dnPlus(m0,7)?"KW "+dnKW(m)+" · ":""}${ds.length<2?dnTM(ds[0]):(ds[0].slice(0,7)===ds[ds.length-1].slice(0,7)?ds[0].slice(8,10)+".":dnTM(ds[0]))+"–"+dnTM(ds[ds.length-1])}</small></h3>${ds.map(d=>dnTagHTML(d,today,night)).join("")}</section>`;}).join("");
  const box=$("#dn-inhalt"), st=$("#dn-stand");if(!box||!st)return;
  if(box._html!==html){box.innerHTML=html;box._html=html;}
  const stand=Date.parse(privData.stand||""), alt=stand&&Date.now()-stand>DN_ALT;
  // Bemerkungen gesperrter Tage kommen aus der Druckansicht; ist sie seit über 12 h nicht lesbar, steht ihr Stand dabei
  const bemSt=Date.parse(privData.bemStand||""), bemAlt=!!(stand&&bemSt&&stand-bemSt>12*3600e3&&ein.some(e=>e.gesperrt&&e.d>=today));
  const pz=pauseAktiv();
  // Der Abgleich merkt (nur verschlüsselt) an, wenn die Dienst-PIN schwach ist – ältere Kopien des Projekts (vor dem Bereinigen des
  // Verlaufs) können noch alte Ablagen enthalten, an denen sich eine kurze PIN ohne Sperre durchprobieren ließe
  const pinSchwach=dienstDaten()?.pinSchwach===true;
  // Regeln fehlen in der Ablage (Secret REGELN nie gesetzt oder „{}“): Absenkung, Nachtanzeige und S4 am Morgen ruhen
  const regelnFehlen=!!dienstDaten()&&!besuch&&!Object.keys(regelnPruefen(dienstDaten()?.regeln)||{}).length;
  st.textContent=stand?`Stand ${fmtD(stand)} ${fmtT(stand)}${pz?" · Abruf pausiert":alt?" – Abruf klappt gerade nicht":""}${bemAlt&&!pz?` · Bemerkungen gesperrter Tage: Stand ${fmtD(bemSt)} ${fmtT(bemSt)}`:""}${pinSchwach?" · ⚠ Dienst-PIN zu schwach – bitte in GitHub ändern (mind. 10 Zeichen, Buchstaben und Ziffern)":""}${regelnFehlen?" · ⚠ Regeln fehlen – Secret REGELN setzen (siehe README)":""}`:"";st.classList.toggle("alt",pinSchwach||regelnFehlen||!pz&&(!!alt||bemAlt));
  kontoZeigen();abrufZeigen();
  // Fahrzeit zur Arbeit: einrichten bzw. Stand
  const fuss=$("#dn-fuss"), ohnePass=wegUrl&&!store.get(WEG_KEY,""), ws=typeof wegStatus!=="undefined"?wegStatus:"";if(!fuss)return;
  fuss.hidden=!(ohnePass||ws);
  const fh=ohnePass?`<button type="button" class="dn-weg" id="dn-weg">🚗 Fahrzeit einrichten …</button>`:esc(ws);
  if(fuss._html!==fh){fuss.innerHTML=fh;fuss._html=fh;}
}
// ---------- Automatischen Abruf pausieren (krank, Urlaub) ----------
// Solange pausiert ist, meldet sich der Datenabgleich nicht beim Dienstplan-Portal an; die Dienste bleiben auf dem letzten Stand.
async function pauseRuf(body){
  const pin=store.get(PIN_KEY,null), url=await datenAdresse();
  if(!pin||!url){const e=new Error("Dienste nicht freigeschaltet");e.status=0;throw e;}
  const r=await fetchT(`${url}/pause/privat`,{method:body?"PUT":"GET",cache:"no-store",
    headers:{"X-Castle-Key":await zugangKey(pin,"privat","privat"),"X-Castle-Geraet":GERAET,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d.error||("Fehler "+r.status));e.status=r.status;e.data=d;throw e;}
  zugangMerken("privat");
  const p=d.pause;return p&&typeof p==="object"&&Number.isFinite(p.seit)?{seit:p.seit,bis:Number.isFinite(p.bis)?p.bis:null}:null;
}
// PIN passt nicht (mehr), z. B. nach einem Wechsel: wie beim Laden der Dienste – merken (keine weiteren Fehlversuche,
// die die eigene Adresse sperren könnten), Dienste aus der Seite nehmen, PIN-Feld zeigen
function pinUngueltig(){
  privData=null;store.set("ablage:privat",null);store.set("falsch:privat",Date.now());dnPause=undefined;dnWahl=null;dnFehler="";
  hoDaten=null;hoGeladen=false;hoStand=null;hoAenderung={};clearTimeout(hoTimer);hoTimer=null;store.set("ablage:eigen",null);namenRaeumen();
  dienstZu();renderDuty();if(typeof renderCal==="function"&&calData)renderCal();if(uebBereit)uebersichtZeigen();nightRefresh();   // überall
}
async function pauseLaden(){
  if(!dienstDaten()||falschGemerkt("privat"))return;
  const vor=JSON.stringify(dnPause??"?");
  try{const p=await pauseRuf();if(besuch)return;dnPause=p;dnFehler="";}   // inzwischen Besuchsmodus: nichts übernehmen
  catch(e){if(besuch)return;if(e.status===401)pinUngueltig();}   // nicht erreichbar: bisheriger Stand bleibt
  renderDuty();if(seite==="dienst")dienstZeigen();
  if(JSON.stringify(dnPause??"?")!==vor)pauseFolgen();
}
// Pause bekannt oder geändert: Übersicht, Nachtanzeige, Fahrzeit und Absenkplan rechnen mit den Diensten ohne die pausierten Tage
function pauseFolgen(){
  if(uebBereit)uebersichtZeigen();try{updateNight();nightRefresh();}catch{}
  absenkPruefen();if(typeof loadWeg==="function")loadWeg();
}
const dnTagLang=d=>new Date(d+"T12:00:00Z").toLocaleDateString("de-DE",{weekday:"short",day:"2-digit",month:"2-digit",timeZone:"UTC"});
// „wieder ab“: der Tag, an dem der Abruf wieder läuft (Pause endet dort um 0 Uhr)
const PAUSE_WAHL=[["w1","1 Woche",7],["w2","2 Wochen",14],["w4","4 Wochen",28],["tag","bis Datum",null],["offen","bis ich fortsetze",null]];
function abrufHTML(){
  if(dnPause===undefined||!dienstDaten())return null;
  let h;const pz=pauseAktiv();
  if(dnWahl){
    const morgen=berlinDay(1), max=berlinDay(400), tag=dnWahl.tag||berlinDay(14);
    const ab=dnWahl.art==="offen"?null:dnWahl.art==="tag"?tag:berlinDay(PAUSE_WAHL.find(x=>x[0]===dnWahl.art)[2]);
    h=`<div class="ab-wahl" role="group" aria-label="Abruf pausieren"><div class="ab-k"><b>Automatischen Abruf pausieren</b><small>Der Abgleich meldet sich dann nicht beim Dienstplan-Portal an. Die Dienste bleiben auf dem letzten Stand.</small></div>
      <div class="ab-chips">${PAUSE_WAHL.map(([k,t])=>`<button type="button" data-ab-art="${k}" aria-pressed="${dnWahl.art===k}">${t}</button>`).join("")}</div>
      ${dnWahl.art==="tag"?`<label class="ab-tag">wieder abrufen ab <input type="date" id="ab-tag" min="${morgen}" max="${max}" value="${esc(tag)}"></label>`:""}
      <div class="ab-fuss"><span class="ab-vorschau">${ab?`Abruf wieder ab ${esc(dnTagLang(ab))}`:"Abruf erst wieder, wenn du fortsetzt"}</span>
        <button type="button" class="ab-nein" data-ab="abbrechen">Abbrechen</button><button type="button" class="ab-ja" data-ab="pausieren"${dnWahl.busy?" disabled":""}>${ICON_PAUSE}Pausieren</button></div>
      ${dnWahl.fehler?`<div class="ab-fehler">${esc(dnWahl.fehler)}</div>`:""}</div>`;
  }else if(pz){
    const ab=pz.bis?nzTag(pz.bis):null;
    h=`<div class="ab-an"><span class="ab-sym">${ICON_PAUSE}</span><span class="ab-txt"><b>Automatischer Abruf pausiert</b><small>${ab?`wieder ab ${esc(dnTagLang(ab))}`:"bis du fortsetzt"} · seit ${esc(dnTagLang(nzTag(pz.seit)))}</small></span>
      <button type="button" class="ab-weiter" data-ab="fortsetzen">${ICON_PLAY}Fortsetzen</button></div>${dnFehler?`<div class="ab-fehler">${esc(dnFehler)}</div>`:""}`;
  }else{
    h=`<div class="ab-aus"><span class="ab-punkt"></span><span>Dienste werden automatisch abgerufen</span><button type="button" class="ab-pause" data-ab="wahl">${ICON_PAUSE}Pausieren</button></div>${dnFehler?`<div class="ab-fehler">${esc(dnFehler)}</div>`:""}`;
  }
  return h;
}
function abrufZeigen(fokus){
  const el=$("#dn-abruf");if(!el)return;
  const h=abrufHTML();
  if(h===null){el.hidden=true;el.innerHTML="";el._html="";return;}
  el.hidden=false;
  if(el._html!==h){el.innerHTML=h;el._html=h;if(fokus)el.querySelector(fokus)?.focus();}   // Fokus bleibt beim gewählten Knopf
}
const ICON_PAUSE='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';
const ICON_PLAY='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
let dnFehler="";
// ---------- Stundenkonto: Z1–Z3 und die Nachtstunden (kommt verschlüsselt mit den Diensten) ----------
const ktZeit=(m,vz)=>{const g=Math.round(m), a=Math.abs(g);return (g<0?"−":vz&&g>0?"+":"")+Math.floor(a/60)+":"+String(a%60).padStart(2,"0");};
const ICON_MOND='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a.6.6 0 0 0-.8-.7A9.5 9.5 0 1 0 21.2 15.4a.6.6 0 0 0-.7-.8z"/></svg>';
function kontoZeigen(){
  const el=$("#dn-konto");if(!el)return;
  const k=dienstDaten()?.konto, gut=x=>x&&typeof x==="object"&&Number.isFinite(x.m)&&Math.abs(x.m)<1e6;
  const z=Array.isArray(k?.z)?k.z.filter(gut).slice(0,3):[], n=Array.isArray(k?.n)?k.n.filter(gut).slice(0,3):[];
  if(!z.length&&!n.length){el.hidden=true;el.innerHTML="";el._html="";return;}
  // eigener Stand nur, wenn er vom Stand der Dienste abweicht (z. B. Konto zuletzt vor zwei Tagen lesbar)
  const st=Date.parse(k.stand||""), ds=Date.parse(privData.stand||""), alt=!!(st&&Date.now()-st>36*3600e3), eigen=st&&(alt||!ds||Math.abs(ds-st)>90*60e3);
  const rot=alt&&!pauseAktiv();   // pausiert: alter Stand ist gewollt, nur neutral anzeigen
  const zr=typeof k.zeitraum==="string"?k.zeitraum.slice(0,40):"";
  const h=`<div class="kt-kopf"><h3>Stundenkonto${zr?`<span>${esc(zr)}</span>`:""}</h3>${eigen?`<small class="${rot?"alt":""}">Stand ${esc(fmtD(st))}${alt?"":" "+esc(fmtT(st))}</small>`:""}</div>`
    +(z.length?`<div class="kt-z">${z.map(x=>`<div class="kt-t${x.m<0?" neg":x.m>0?" pos":""}"><span class="kt-k">${esc(String(x.k||"").slice(0,8))}</span><b>${ktZeit(x.m,true)}<i>h</i></b>${x.t?`<small>${esc(String(x.t).slice(0,40))}</small>`:""}</div>`).join("")}</div>`:"")
    +(n.length?`<div class="kt-n"><span class="kt-nk">${ICON_MOND}Nachtstunden</span>${n.map(x=>`<span class="kt-nv">${x.t?`<small>${esc(String(x.t).slice(0,40))}</small>`:""}<b>${ktZeit(x.m)}</b></span>`).join("")}</div>`:"");
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  el.hidden=false;
}
async function abrufSetzen(body){
  try{const p=await pauseRuf(body);if(besuch)return;dnPause=p;dnWahl=null;dnFehler="";renderDuty();dienstZeigen();pauseFolgen();
    toast(dnPause?"Dienstabruf pausiert":"Dienstabruf läuft wieder – die Dienste kommen mit dem nächsten Abgleich");}
  catch(e){if(besuch)return;if(e.status===401){pinUngueltig();toast("PIN passt nicht mehr – bitte neu eingeben");return;}
    const t="Nicht gespeichert: "+(e.status===429?"gesperrt":errTxt(e));
    if(dnWahl){dnWahl.busy=false;dnWahl.fehler=t;}else dnFehler=t;abrufZeigen();}
}
binde("#dienste","click",e=>{
  const art=e.target.closest("[data-ab-art]"), b=e.target.closest("[data-ab]");if(!art&&!b)return;
  if(art){dnWahl={...dnWahl,art:art.dataset.abArt,fehler:""};abrufZeigen(`[data-ab-art="${art.dataset.abArt}"]`);return;}
  const a=b.dataset.ab;
  if(a==="wahl"){dnWahl={art:"offen"};dnFehler="";abrufZeigen();}
  else if(a==="abbrechen"){dnWahl=null;abrufZeigen();}
  else if(a==="fortsetzen")abrufSetzen({aus:true});
  else if(a==="pausieren"&&dnWahl&&!dnWahl.busy){
    const tag=dnWahl.art==="tag"?($("#ab-tag")?.value||dnWahl.tag||""):dnWahl.art==="offen"?null:berlinDay(PAUSE_WAHL.find(x=>x[0]===dnWahl.art)[2]);
    if(dnWahl.art==="tag"&&!(/^\d{4}-\d{2}-\d{2}$/.test(tag)&&tag>berlinDay())){dnWahl.fehler="Bitte einen Tag ab morgen wählen.";abrufZeigen();return;}
    dnWahl.busy=true;abrufZeigen();abrufSetzen({bis:tag?berlinMs(tag,"00:00"):null});
  }
});
// Datum: nur Vorschau und Merker anpassen, das Feld bleibt stehen (sonst ginge beim Tippen der Fokus verloren)
binde("#dienste","change",e=>{
  if(e.target.id!=="ab-tag"||!dnWahl)return;
  const v=e.target.value;dnWahl={...dnWahl,tag:/^\d{4}-\d{2}-\d{2}$/.test(v)?v:dnWahl.tag,fehler:""};
  const el=$("#dn-abruf"), pv=el.querySelector(".ab-vorschau"), f=el.querySelector(".ab-fehler");
  if(pv)pv.textContent=/^\d{4}-\d{2}-\d{2}$/.test(v)?`Abruf wieder ab ${dnTagLang(v)}`:"Bitte ein Datum wählen";
  f?.remove();el._html=abrufHTML();
});
// Die Dienste stehen auf der Seite „Dienst“: der Router ruft dienstSeite()
function dienstSeite(){
  hoSeiteZeigen();
  if(!dienstDaten())return;
  dienstZeigen();pauseLaden();
  if(!hoLaeuft&&(!hoGeladen||Date.now()-hoFrisch>5*60000))hoLaden();   // Auswahl frisch holen (auf einem anderen Gerät geändert?)
  // Änderungen gelten damit als gesehen: der rote Punkt am Feld verschwindet, die Zeile in der Übersicht bleibt rot
  store.set(DN_GESEHEN,Math.max(dienstNeu(),+store.get(DN_GESEHEN,0)||0));dienstFeld();
}
// Seite verlassen (oder Dienste gesperrt): offene Auswahl und alte Meldungen nicht stehen lassen
function dienstZu(){dnWahl=null;dnFehler="";}
binde("#duty-days","click",()=>zeige("dienst"));
binde("#dienste","click",e=>{
  if(e.target.closest("#dn-weg")){const f=$("#weg-form");if(f){f.hidden=false;$("#weg-pass")?.focus();}}
});

/* ---------- Statistik der S4 (Seite „S4“, rechts) ----------
   Gezählt wird im Cloudflare-Dienst daten/ (alle 5 Minuten, je Fahrt der letzte Stand vor der Abfahrt) – öffentliche
   Fahrplandaten, deshalb ohne PIN abrufbar. */
let s4Daten=null, s4Zeit="30", s4Fehler=null, s4Geholt=0;
let s4WvWahl=-1;   // im Wochenverlauf angetippte Woche (-1 = die neueste)
// Verlauf je Woche (nur „Gesamt“): Säule = Anteil ab 5 min verspätet + ausgefallen. Der Zähler rechnet die Fahrten ohne
// Echtzeit hoch wie in den Summen (sp, aus als Kommazahlen, bezogen auf mit). Antippen einer Säule zeigt ihre Werte darunter.
function s4Verlauf(roh){
  const ganz=x=>{x=+x;return Number.isFinite(x)?Math.max(0,Math.round(x)):0;}, kz=x=>{x=+x;return Number.isFinite(x)&&x>0?x:0;};
  const l=(Array.isArray(roh)?roh:[]).filter(w=>w&&typeof w==="object"&&/^\d{4}-\d{2}-\d{2}$/.test(w.ab||"")).slice(-12).map(w=>{
    const n=ganz(w.n), mit=Math.min(n,ganz(w.mit)), aus=Math.min(mit,kz(w.aus)), sp=Math.min(mit-aus,kz(w.sp));
    const d=new Date(w.ab+"T12:00:00Z"), dd=new Date(d.getTime()+3*864e5), j=new Date(Date.UTC(dd.getUTCFullYear(),0,4));   // Kalenderwoche nach ISO
    const kw=1+Math.round(((dd-j)/864e5-3+((j.getUTCDay()+6)%7))/7);
    return {ab:w.ab,kw,n,mit,sp,aus,pSp:mit?sp/mit:0,pAus:mit?aus/mit:0};});
  if(!l.length)return "";
  const heute=new Date(new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Berlin"})+"T12:00:00Z");
  const mo=new Date(heute.getTime()-((heute.getUTCDay()+6)%7)*864e5).toISOString().slice(0,10);   // Montag dieser Woche
  const top=Math.max(.5,Math.ceil(Math.max(...l.map(w=>w.pSp+w.pAus))*10-1e-9)/10);   // Skala: mindestens 50 %, in 10er-Schritten
  const pz=x=>(x*100).toLocaleString("de-DE",{minimumFractionDigits:1,maximumFractionDigits:1})+" %";
  const wahl=s4WvWahl>=0&&s4WvWahl<l.length?s4WvWahl:l.length-1, w=l[wahl], laeuft=x=>x.ab===mo;
  const text=x=>`KW ${x.kw}${laeuft(x)?" (läuft)":""}: `+(x.mit?`${pz(x.pSp)} verspätet · ${pz(x.pAus)} ausgefallen · ${x.n.toLocaleString("de-DE")} Fahrten`:"keine Fahrten mit Echtzeit");
  return `<h3 class="s4-wv-h">Verlauf je Woche <small>Anteil der Fahrten</small></h3>
    <div class="s4-wv"><div class="s4-wv-plot"><span class="s4-wv-max">${Math.round(top*100)} %</span>${l.map((x,i)=>`<button type="button" class="s4-wv-w${laeuft(x)?" laeuft":""}" data-wv="${i}" aria-pressed="${i===wahl}" aria-label="${esc(text(x))}"><span class="s4-wv-s">${x.pAus?`<i class="s4-c-aus" style="height:${(x.pAus/top*100).toFixed(2)}%"></i>`:""}${x.pSp?`<i class="s4-c-sp" style="height:${(x.pSp/top*100).toFixed(2)}%"></i>`:""}</span><small>${x.kw}</small></button>`).join("")}</div>
    <div class="s4-wv-leg"><span class="s4-c-sp">ab 5 min verspätet</span><span class="s4-c-aus">ausgefallen</span></div>
    <p class="s4-wv-t" aria-live="polite">${esc(text(w))}</p></div>`;
}
// Aufteilung (pünktlich / ab 5 min mit Grund / ohne Grund / ausgefallen) aus z.v: nur Fahrten, bei denen „mit Grund“ schon
// gezählt wurde (Tage einer älteren Fassung fehlen darin) – „nicht bis Marienplatz“ und die Ursachen zählen über den ganzen Zeitraum.
// „Nicht planmäßig“ = ab 5 min verspätet + ausgefallen. Ausgefallen: gestrichen, zu spät (erst abgefahren, als laut Fahrplan
// schon die nächste fahren sollte), verschwunden (vor der Abfahrt aus der Anzeige) oder fehlte (im Soll-Fahrplan des MVV, von
// der MVG nie angezeigt). Wegen angekündigter Bauarbeiten entfallene Fahrten zählen nicht.
const S4_ZEITEN=[["7","7 Tage"],["30","30 Tage"],["alle","Gesamt"]];
const S4_ARTEN={g:"gestrichen",s:"zu spät",v:"verschwunden",f:"fehlte"};
let s4AlleAus=false;   // Ausfälle im Einzelnen: alle statt der neuesten vier
let s4Info=false;   // „So wird gezählt“ (Datengrundlage und Regeln) statt der Zahlen
const fz0=x=>(+x||0).toLocaleString("de-DE");
function s4Ausfall(a){
  const p=a.p, art=a.art, wo={timeZone:"Europe/Berlin"};
  const wt=new Date(p).toLocaleDateString("de-DE",{weekday:"short",...wo}).replace(".",""), tg=new Date(p).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit",...wo});
  const g=a.g?` · „${esc(a.g)}“`:"";
  const was=art==="f"?"stand im Fahrplan, die MVG hat sie nie angezeigt"
    :art==="g"?(a.q==="db"?"von der Deutschen Bahn gestrichen":"von der MVG gestrichen")+g
    :art==="v"?"erst angezeigt, dann vor der Abfahrt aus der Anzeige verschwunden"+g
    :`fuhr ${fmtT(a.t)} (+${fz0(a.v)} min)${a.n!==null?` – laut Fahrplan war die nächste um ${fmtT(a.n)}`:""}${g}`;
  return `<div class="s4-a"><span class="t">${esc(wt)} ${fmtT(p)}<small>${esc(tg)}</small></span><span class="w"><b>→ ${esc(a.z||"S4")}</b><small>${was}</small></span><span class="s4-tag ${art}">${S4_ARTEN[art]}</span></div>`;
}
function s4Zeigen(meldung){
  const box=$("#s4-inhalt");if(!box)return;
  if(!s4Daten){box.innerHTML=`<div class="empty">${esc(meldung||"Lade Statistik …")}</div>`;setzT("#s4-stand","");return;}
  const ganz=x=>{x=+x;return Number.isFinite(x)?Math.max(0,Math.round(x)):0;}, zahl=(o,k)=>ganz(o?.[k]);   // kaputte Werte (Text, negativ, unendlich) zählen als 0
  const z=s4Daten.z?.[s4Zeit]||{}, n=zahl(z,"n"), kurz=Math.min(n,zahl(z,"kurz"));
  const top=(Array.isArray(z.top)?z.top:[]).filter(t=>Array.isArray(t)&&typeof t[0]==="string").slice(0,10).map(t=>[t[0],ganz(t[1])]), max=Math.max(1,...top.map(t=>t[1]));
  // (unplausible Zahlen werden gekappt, damit die Anteile zusammen nie über 100 % gehen)
  const v=z.v&&typeof z.v==="object"?z.v:{}, vn=zahl(v,"n"), aus=Math.min(vn,zahl(v,"aus")), oe=Math.min(vn-aus,zahl(v,"oe")), mg=Math.min(vn-aus-oe,zahl(v,"mg")), og=Math.min(vn-aus-oe-mg,zahl(v,"og"));
  // Ausgefallen nach Art: zu spät (ausSp), verschwunden (ausVw), fehlte (ausFe), der Rest gestrichen
  const ausSp=Math.min(aus,zahl(v,"ausSp")), ausVw=Math.min(aus-ausSp,zahl(v,"ausVw")), ausFe=Math.min(aus-ausSp-ausVw,zahl(v,"ausFe")), ausG=aus-ausSp-ausVw-ausFe;
  const bau=zahl(v,"bau"), zus=Math.min(vn,zahl(v,"zus")), dbN=Math.min(vn,zahl(v,"db"));   // dbN: mit der Echtzeit der DB gezählt (Reserve)
  // Hochrechnung (z.h, vom Zähler): Fahrten ohne Echtzeit bekommen die Verteilung der gefahrenen Fahrten mit Echtzeit ihrer
  // Woche. Kommazahlen, gekappt wie oben – zusammen nie mehr als die geschätzten Fahrten
  const h=z.h&&typeof z.h==="object"?z.h:{}, kz=x=>{x=+x;return Number.isFinite(x)&&x>0?x:0;};
  const he=Math.min(oe,ganz(h.n)), hAus=Math.min(he,kz(h.aus)), hMg=Math.min(he-hAus,kz(h.mg)), hOg=Math.min(he-hAus-hMg,kz(h.og));
  const AUS=aus+hAus, MG=mg+hMg, OG=og+hOg, SP=MG+OG, OE=oe-he, OK=Math.max(0,vn-AUS-SP-OE), NP=SP+AUS;
  const minMg=zahl(v,"mgMin")+(hMg?kz(h.mgMin):0), minOg=zahl(v,"ogMin")+(hOg?kz(h.ogMin):0);
  // ganze Zahlen für die Anzeige, die zusammen genau die gezählten Fahrten ergeben (größte Reste zuerst)
  const [rOk,rMg,rOg,rAus,rOe]=(()=>{const w=[OK,MG,OG,AUS,OE].map(x=>Math.max(0,x)),g=w.map(Math.floor);let rest=vn-g.reduce((a,b)=>a+b,0);
    w.map((x,i)=>[x-g[i],i]).sort((a,b)=>b[0]-a[0]).forEach(([,i])=>{if(rest>0){g[i]++;rest--;}});return g;})();
  const rSp=rMg+rOg, rNp=rSp+rAus, ca=he?"≈ ":"";
  const rAusSp=Math.max(0,rAus-ausG-ausVw-ausFe);   // „zu spät“ bekommt den Rest: darin steckt die Schätzung (gestrichen, verschwunden und fehlte sind immer bekannt)
  const tagD=t=>/^\d{4}-\d{2}-\d{2}$/.test(t||"")?t.split("-").reverse().join("."):"";
  const seit=tagD(s4Daten.seit), alt=!s4Daten.stand||Date.now()-s4Daten.stand>30*60000;
  const fz=x=>x.toLocaleString("de-DE"), proz=(a,b)=>a&&a/b<.0005?"<0,1":(a/b*100).toLocaleString("de-DE",{minimumFractionDigits:1,maximumFractionDigits:1});
  const gross=(a,b)=>b?`${proz(a,b)}<small>%</small>`:"–", klein=(a,b)=>b?proz(a,b)+" %":"–", breite=(a,b)=>b?(a/b*100).toFixed(2)+"%":"0";
  const schnitt=(m,k)=>k?`Ø +${Math.round(m/k)} min`:"";
  // Soll-Fahrplan (vom Zähler): Stand aus der Version (JJJJMMTT), sonst die Version selbst
  // (heute=false: der Zähler hat gerade keinen Soll-Fahrplan für heute und gleicht nicht ab)
  const so=s4Daten.soll&&typeof s4Daten.soll==="object"&&typeof s4Daten.soll.version==="string"&&s4Daten.soll.heute!==false?s4Daten.soll:null;
  const sv=so?so.version.slice(0,20):"", sollStand=/^20\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(sv)?`Stand ${sv.slice(6)}.${sv.slice(4,6)}.${sv.slice(0,4)}`:sv?"Version "+sv:"";
  const basis=so?"Fahrten laut Fahrplan":"Fahrten gezählt";
  const ausArt=[[ausG,"gestrichen"],[rAusSp,"zu spät",hAus],[ausVw,"verschwunden"],[ausFe,ausFe===1?"fehlte im Fahrplan der MVG":"fehlten im Fahrplan der MVG"]].filter(x=>x[0]).map(([k,t,s])=>`${s?"≈ ":""}${fz(k)} ${t}`).join(" · ");
  // [Art, Bezeichnung, Zusatz, angezeigte Zahl, Anteil (mit Kommastellen)]
  const zeilen=[["ok","pünktlich","unter 5 min",rOk,OK],["mg","ab 5 min, mit Grund",schnitt(minMg,MG),rMg,MG],["og","ab 5 min, ohne Grund",schnitt(minOg,OG),rOg,OG],["aus","ausgefallen",ausArt,rAus,AUS]];
  if(OE>=0.5)zeilen.push(["oe","ohne Echtzeit","Verspätung unbekannt",rOe,OE]);
  const hinweise=[zus?`${zus===1?"1 Fahrt zeigte":fz(zus)+" Fahrten zeigte"} die MVG zusätzlich (nicht im Fahrplan) – ${zus===1?"sie zählt":"sie zählen"} mit.`:"",
    dbN?`Bei ${dbN===1?"1 Fahrt":fz(dbN)+" Fahrten"} ohne Echtzeit der MVG stammt sie von der Deutschen Bahn.`:"",
    he?`${he===1?"1 Fahrt":fz(he)+" Fahrten"} ohne Echtzeit („laut Fahrplan“) ${he===1?"ist":"sind"} nach dem Schnitt ihrer Woche verteilt (geschätzt).`:"",
    bau?`${bau===1?"1 Fahrt entfiel":fz(bau)+" Fahrten entfielen"} wegen angekündigter Bauarbeiten – ${bau===1?"sie zählt":"sie zählen"} nicht.`:"",
    vn<n?`Verspätungen mit Grund werden ${tagD(z.vAb)?"erst seit "+tagD(z.vAb):"ab jetzt"} gezählt${vn?` – die Aufteilung beruht auf ${fz(vn)} der ${fz(n)} Fahrten`:""}.`:""].filter(Boolean);
  // einzelne Ausfälle (vom Zähler: höchstens die 40 neuesten der letzten 30 Tage); fehlt die Liste (ältere Fassung), kein Abschnitt
  const ausL=Array.isArray(z.ausfaelle)?z.ausfaelle.filter(a=>a&&typeof a==="object"&&Number.isFinite(a.p)&&Object.hasOwn(S4_ARTEN,a.art)).slice(0,40).map(a=>({p:a.p,art:a.art,
    t:Number.isFinite(a.t)?a.t:a.p,v:ganz(a.v),n:Number.isFinite(a.n)?a.n:null,z:typeof a.z==="string"?a.z.slice(0,40):"",g:typeof a.g==="string"?a.g.slice(0,80):"",q:a.q==="db"?"db":""})):null;
  setzT("#s4-stand",seit?`gezählt seit ${seit}`:"");
  const ib=$("#s4-info");if(ib)ib.setAttribute("aria-pressed",String(s4Info));
  const warn=s4Fehler?`⚠ Statistik gerade nicht abrufbar (${esc(s4Fehler)}) – gezeigt wird der Stand von ${fmtT(s4Geholt)}.`:alt?"⚠ Die Zählung läuft gerade nicht (letzter Abruf "+(s4Daten.stand?fmtD(s4Daten.stand)+" "+fmtT(s4Daten.stand):"unbekannt")+").":"";
  const leiste=`<div class="s4-leiste"><div class="s4-tabs" role="group" aria-label="Zeitraum">${S4_ZEITEN.map(([k,t])=>`<button type="button" data-z="${k}" aria-pressed="${k===s4Zeit}">${t}</button>`).join("")}</div>
      <span class="s4-anz"><b>${fz(n)}</b> ${basis}</span></div>`;
  if(s4Info){   // Datengrundlage und Regeln (hinter dem Info-Knopf, damit die Zahlen übersichtlich bleiben)
    const zt=(S4_ZEITEN.find(([k])=>k===s4Zeit)||[,""])[1];
    if(ausL&&ausL.length&&aus>ausL.length)hinweise.push(`Einzeln gezeigt sind die neuesten ${fz(ausL.length)} Ausfälle (aus den letzten 30 Tagen, höchstens 40).`);
    box.innerHTML=`${leiste}<div class="s4-info-t">
      <h3>So wird gezählt</h3>
      <p>${so?`Grundlage ist der Soll-Fahrplan des MVV (offene Fahrplandaten, CC BY 4.0${sollStand?", "+esc(sollStand):""}). Jede Fahrt daraus wird mit der Anzeige der MVG verglichen. `:""}Gezählt wird jede S4 ab Aubing Richtung Innenstadt mit ihrem letzten Stand vor der Abfahrt; fehlt der MVG die Echtzeit, nimmt der Zähler die der Deutschen Bahn.</p>
      <p><b>Pünktlich</b> heißt unter 5 min. <b>Verspätet</b> ist eine Fahrt ab 5 min – getrennt danach, ob ein Grund genannt wurde. <b>Nicht planmäßig</b> = verspätet + ausgefallen.</p>
      <p><b>Ausgefallen</b> ist eine S4, wenn die MVG (ohne ihre Echtzeit: die Deutsche Bahn) sie streicht, wenn sie erst abfährt, wenn laut Fahrplan schon die nächste fahren sollte (eine gestrichene zählt dabei nicht als „die nächste“), wenn sie vor der Abfahrt aus der Anzeige verschwindet${so?" oder wenn die MVG sie nie angezeigt hat. Lief der Zähler gerade nicht oder lieferte die MVG keine Daten, zählt eine fehlende Fahrt nicht":""}. Fahrten, die wegen angekündigter Bauarbeiten entfallen, zählen nicht.</p>
      <p><b>Nicht bis Marienplatz:</b> Die S4 endet vorher (etwa in Pasing) oder fährt Ersatzverkehr; ausgefallene Fahrten zählen dort nicht.</p>
      <p><b>Ohne Echtzeit</b> („laut Fahrplan“, Verspätung unbekannt): Solche Fahrten bekommen die Verteilung der gefahrenen Fahrten mit Echtzeit ihrer Woche – mit ≈ gekennzeichnet.</p>
      <p><b>Häufigste Ursachen:</b> die genannten Gründe von Verspätungen ab 1 min und von Ausfällen; ein Zug kann mehrere Gründe haben.</p>
      ${hinweise.length?`<h3>Zum Zeitraum „${esc(zt)}“</h3><p>${hinweise.join(" ")}</p>`:""}
      <button type="button" class="s4-mehr" data-info>Zurück zur Statistik</button></div>
    ${warn?`<div class="s4-f">${warn}</div>`:""}`;
    return;
  }
  box.innerHTML=`${leiste}
    <div class="s4-cols"><div>
      <div class="s4-k">
        <div class="s4-kz s4-c-sp"><h4>Nicht planmäßig</h4><b>${gross(NP,vn)}</b><p>${vn?`${ca}${fz(rNp)} von ${fz(vn)} ${basis}`:n?"wird ab jetzt gezählt":"noch keine Fahrten"}</p>
          ${vn?`<div class="s4-split" aria-hidden="true"><i class="s4-c-sp" style="width:${breite(SP,NP)}"></i><i class="s4-c-aus" style="width:${breite(AUS,NP)}"></i></div>
          <div class="s4-split-t"><span class="s4-c-sp">${ca}${fz(rSp)} ab 5 min verspätet</span><span class="s4-c-aus">${hAus?ca:""}${fz(rAus)} ausgefallen</span></div>`:""}</div>
        <div class="s4-kz s4-c-kurz"><h4>Nicht bis Marienplatz</h4><b>${gross(kurz,n)}</b><p>${fz(kurz)} von ${fz(n)} Fahrten endeten vorher (etwa in Pasing) oder fuhren mit Ersatzverkehr</p></div>
      </div>
      <h3>So fuhren die Züge ${vn?`<small>${fz(vn)} ${basis}</small>`:""}</h3>
      ${vn?`<div class="s4-vt-bar" aria-hidden="true">${zeilen.filter(r=>r[4]>=0.005).map(r=>`<i class="s4-c-${r[0]}" style="width:${breite(r[4],vn)}"></i>`).join("")}</div>
      <div class="s4-vt">${zeilen.map(([k,l,x,a,w])=>`<i class="d s4-c-${k}"></i><span class="l${k==="aus"?" s4-aus-l":""}">${l}${x?`<small>${x}</small>`:""}</span><span class="z">${fz(a)}</span><span class="p">${klein(w<0.005?0:w,vn)}</span>`).join("")}</div>
      <div class="s4-vt s4-vt-sum"><i></i><span class="l">ab 5 min verspätet</span><span class="z">${fz(rSp)}</span><span class="p">${klein(SP,vn)}</span></div>
      <div class="s4-vt s4-vt-sum s4-vt-np s4-c-sp"><i></i><span class="l">nicht planmäßig gesamt<small>verspätet + ausgefallen</small></span><span class="z">${fz(rNp)}</span><span class="p">${klein(NP,vn)}</span></div>`
      :`<div class="empty">${n?"Die Aufteilung (pünktlich, verspätet mit/ohne Grund, ausgefallen) beginnt mit den nächsten Fahrten.":"Noch keine Fahrten gezählt."}</div>`}
    </div><div>
      ${ausL?`<h3>Ausfälle im Einzelnen <small>neueste zuerst${s4Zeit==="alle"?" · letzte 30 Tage":""}</small></h3>
      <div class="s4-al">${ausL.length?(s4AlleAus?ausL:ausL.slice(0,4)).map(s4Ausfall).join(""):`<div class="empty">${!n?"Noch keine Fahrten gezählt.":aus?"Für diesen Zeitraum sind keine einzelnen Ausfälle gespeichert (nur die letzten 30 Tage).":"Keine Ausfälle in diesem Zeitraum."}</div>`}</div>
      ${ausL.length>4?`<button type="button" class="s4-mehr" data-aus aria-expanded="${s4AlleAus}">${s4AlleAus?"Weniger zeigen":`Alle ${fz(ausL.length)} zeigen`}</button>`:""}
      `:""}
      <h3${ausL?' class="s4-ab"':""}>Häufigste Ursachen <small>Verspätungen ab 1 min und Ausfälle</small></h3>
      <div class="s4-g">${top.length?top.map((t,i)=>`<div class="s4-r"><i>${i+1}</i><span title="${esc(t[0])}">${esc(t[0])}</span><div class="s4-bar"><u style="width:${Math.round(t[1]/max*100)}%"></u></div><em>${fz(t[1])}</em></div>`).join(""):`<div class="empty">${n?"In diesem Zeitraum wurde kein Grund genannt.":"Noch keine Fahrten gezählt."}</div>`}</div>
      ${s4Zeit==="alle"?s4Verlauf(s4Daten.wochen):""}
    </div></div>
    ${warn?`<div class="s4-f">${warn}</div>`:""}`;
}
// Seite „S4“ geöffnet: Statistik holen (öffentlich, ohne PIN); innerhalb einer Minute genügt der gemerkte Stand
async function s4Auf(){
  s4WvWahl=-1;s4AlleAus=false;s4Info=false;s4Zeigen();
  if(s4Daten&&!s4Fehler&&Date.now()-s4Geholt<60000)return;
  try{const url=await datenAdresse();if(!url)throw new Error("Zähler nicht erreichbar");
    const r=await fetchT(`${url}/s4`,{cache:"no-store"});if(!r.ok)throw new Error("Fehler "+r.status);
    const d=await r.json();if(!d||typeof d.z!=="object")throw new Error("unerwartete Antwort");
    s4Daten=d;s4Fehler=null;s4Geholt=Date.now();s4Zeigen();}
  catch(e){if(!s4Daten)s4Zeigen("Statistik nicht abrufbar ("+errTxt(e)+").");else{s4Fehler=errTxt(e);s4Zeigen();}}
}
binde("#s4stat","click",e=>{
  const box=$("#s4-inhalt");if(!box)return;
  if(e.target.closest("#s4-info,button[data-info]")){s4Info=!s4Info;s4Zeigen();$("#s4stat").scrollTop=0;
    (s4Info?box.querySelector("button[data-info]"):$("#s4-info"))?.focus({preventScroll:true});return;}
  const wv=e.target.closest("button[data-wv]");
  if(wv){s4WvWahl=+wv.dataset.wv;s4Zeigen();box.querySelector(`button[data-wv="${s4WvWahl}"]`)?.focus();return;}
  if(e.target.closest("button[data-aus]")){s4AlleAus=!s4AlleAus;s4Zeigen();const k=box.querySelector("button[data-aus]");
    k?.focus({preventScroll:true});if(!s4AlleAus)k?.scrollIntoView({block:"nearest"});return;}   // aufgeklappt: Lesestelle bleibt; zugeklappt: Knopf ins Bild
  const b=e.target.closest("button[data-z]");
  if(b){s4Zeit=b.dataset.z;s4AlleAus=false;s4Zeigen();box.querySelector(`button[data-z="${s4Zeit}"]`)?.focus();}   // Fokus bleibt auf der Auswahl
});
// gesperrt: „Privat · PIN“ führt zur PIN-Eingabe auf der Dienst-Seite
binde("#pill-duty","click",()=>{zeige("dienst");if(!privData)setTimeout(()=>$("#pin-input")?.focus(),60);});
// holt die Dienste mit dieser PIN und entschlüsselt sie; das Chiffrat wird für Netzaussetzer auf dem Gerät gemerkt
async function privHolen(pin){
  const d=await datenHolen("privat",pin);
  if(besuch){for(const k of BESUCH_ZUGANG)delete zugangNeu[k];throw Object.assign(new Error("Besuchsmodus"),{status:-1,besuch:true});}   // inzwischen Besuchsmodus: nichts übernehmen
  // Der Speicher hat die PIN schon bestätigt – scheitert jetzt das Entschlüsseln, liegt es an der Ablage, nicht an der PIN
  let klar=d.t&&d.t===privHolen.t&&privData?privData:null;   // unverändert: nicht erneut entschlüsseln
  if(!klar){try{klar=await entPriv(d.inhalt,pin);}catch{throw Object.assign(new Error("Ablage nicht lesbar"),{status:-2});}}
  privHolen.t=d.t;store.set("ablage:privat",d.inhalt);store.set("falsch:privat",0);privFrisch=Date.now();   // frisch vom Speicher (für den Absenkplan)
  regelnSetzen(klar?.regeln);
  return klar;
}
binde("#pin-form","submit",async e=>{
  e.preventDefault();const pin=$("#pin-input").value;if(!pin||besuch)return;$("#pin-err").textContent="Prüfe…";privHolen.t=0;
  const altPin=store.get(PIN_KEY,null);   // nach einem PIN-Wechsel ist die Homeoffice-Auswahl noch mit der alten verschlüsselt
  try{const k=await privHolen(pin);if(besuch)return;privData=k;store.set(PIN_KEY,pin);hoGeladen=false;hoLaden(altPin&&altPin!==pin?altPin:null);if(typeof renderCal==="function")renderCal();$("#pin-form").hidden=true;$("#pin-input").value="";$("#pin-err").textContent="";renderDuty();pauseLaden();
    if(seite==="dienst")dienstSeite();if(typeof katerTry==="function")katerTry();if(typeof loadWeg==="function")loadWeg();}
  catch(e){if(e.besuch||besuch)return;$("#pin-err").textContent=e.status===401?"PIN "+sperrText(e):e.status!=null?sperrText(e):"PIN falsch";}
});
async function loadPriv(){
  if(besuch){renderDuty();return;}   // Besuchsmodus: keine PIN auf dem Gerät, nichts Privates nachladen (auch nicht aus dem Stundentakt)
  privDa=!!(await datenAdresse());
  if(besuch)return;
  const pin=store.get(PIN_KEY,null);
  let offen=!privDa;   // true: es fehlt noch etwas, das ein baldiger neuer Versuch bringen könnte
  if(privDa&&pin&&!falschGemerkt("privat")){
    try{privData=await privHolen(pin);}
    catch(e){
      if(e.besuch||besuch)return;
      if(e.status===401)pinUngueltig();   // PIN passt nicht (mehr): neu eingeben – auch eine offene Homeoffice-Auswahl verwerfen
      else if(!privData){   // Netzaussetzer o. Ä.: den zuletzt geholten Stand vom Gerät zeigen
        const alt=store.get("ablage:privat",null);
        if(alt){try{const k=await entPriv(alt,pin);if(!besuch){privData=k;regelnSetzen(k?.regeln);}}catch{}}
        offen=e.status!==404;
      }
    }
  }
  // Adresse des Speichers gerade nicht abrufbar (Aussetzer beim Laden): den auf dem Gerät gemerkten Stand zeigen
  if(!privDa&&pin&&!privData&&!falschGemerkt("privat")){const alt=store.get("ablage:privat",null);if(alt){try{const k=await entPriv(alt,pin);if(!besuch){privData=k;regelnSetzen(k?.regeln);}}catch{}}}
  if(besuch){privData=null;return;}
  nightRefresh();
  renderDuty();if(typeof renderCal==="function"&&calData)renderCal();
  if(typeof loadWeg==="function")loadWeg();
  if(privData&&typeof katerTry==="function")katerTry();
  if(privData)pauseLaden();
  if(privData)hoLaden();   // Homeoffice-Auswahl (danach wird auch der Absenkplan geprüft)
  try{updateNight();}catch{}   // Dienst bald: die Nachtanzeige endet schon vor dem Losfahren – nicht erst beim nächsten Takt
  baldNochmal("privat",loadPriv,offen);
}
loadPriv();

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
  return d;
}
function heatFail(e){
  if(e.status===401){store.set(HEAT_KEY,"");heatData=null;$("#heat-form").hidden=false;$("#heat-err").textContent=`Passwort falsch${e.data?.rest!=null?` (noch ${e.data.rest} Versuche)`:""}`;renderHeat();return;}
  if(e.status===429&&e.data?.bis){heatMsg(`Zu viele Fehlversuche, gesperrt bis ${fmtT(e.data.bis)}.`);return;}
  if(e.status===409){heatData=null;renderHeat();
    if(heatLogin)return;   // Anmeldung läuft gerade: Hinweis mit dem Link stehen lassen
    const g=e.data?.grund;const why=g?` (Verbindung getrennt am ${new Date(g.at).toLocaleString("de-DE",{timeZone:"Europe/Berlin",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}, tado meldet: ${esc(g.why)})`:"";
    heatMsg(`tado ist nicht verbunden${why}. <button class="btn" type="button" id="heat-connect">tado verbinden</button>`);$("#heat-connect").onclick=heatConnect;return;}
  heatMsg(esc(errTxt(e))+" – neuer Versuch gleich.");
}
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
/* ---------- Wöchentlicher Selbsttest (Ablauf „Wöchentlicher Selbsttest“ → data/selbsttest.json, öffentlich und neutral) ----------
   Ein Hinweis erscheint nur, wenn etwas nicht stimmt oder der letzte Test älter als 9 Tage ist; Antippen nennt die Punkte. */
let selbst=null;
// Anzahl ehrlich; angezeigt werden höchstens 10. Ohne die Datenquellen („daten-…“): die zeigt der Datenstand (#pill-daten) selbst,
// nach der Uhr – sonst stünde eine längst wieder frische Quelle bis zum nächsten Selbsttest eine Woche lang hier.
const selbstFehler=()=>(selbst&&Array.isArray(selbst.punkte)?selbst.punkte:[]).filter(x=>x&&x.ok===false&&typeof x.text==="string"&&!(typeof x.k==="string"&&x.k.startsWith("daten-"))).map(x=>x.text.slice(0,120));
function showSelbst(){
  const p=$("#pill-selbst"), t=Date.parse(selbst?.t), f=selbstFehler(), alt=Number.isFinite(t)&&Date.now()-t>9*864e5;if(!p)return;
  p.hidden=!selbst||!(f.length||alt);
  if(!p.hidden)setPill(p,f.length?"bad":"warn",f.length?`Selbsttest: ${f.length} ${f.length===1?"Problem":"Probleme"}`:"Selbsttest überfällig");
}
async function loadSelbst(){try{const d=await getJSON("data/selbsttest.json");selbst=d&&typeof d==="object"?d:null;}catch{selbst=null;}showSelbst();}
binde("#pill-selbst","click",()=>{const f=selbstFehler();
  toast(f.length?f.slice(0,10).join(" · ")+(f.length>10?` · und ${f.length-10} weitere`:""):"Der letzte Selbsttest ist älter als 9 Tage – Ablauf „Wöchentlicher Selbsttest“ bei GitHub prüfen.");});
setTimeout(loadSelbst,4000);setInterval(()=>{if(!document.hidden)loadSelbst();else showSelbst();},6*3600e3);
/* ---------- Datenstand (Kasten auf „Haushalt“, Hinweis auf der Übersicht, „Stand …“ der Reiter; README „Datenstand“) ----------
   data/quellen.json (scripts/datenstand.py): je öffentlicher Quelle des Datenabgleichs letzter Versuch, letzter Erfolg, Fehlerart
   und Grenze. Gelesen wie die Bäder: zuerst aus dem Projekt (DS_ROH – der Zählauftrag speichert alle 15 min, veröffentlicht wird
   nur etwa alle 2,5 h), sonst die mitveröffentlichte Fassung; 3 s nach dem Start, dann alle 15 min, solange die Seite sichtbar
   ist. Die Stufe rechnet die Seite genau wie der Selbsttest (dsStufe = stufe() in scripts/datenstand.py), jede Minute neu aus der
   Uhr des Geräts – die Grenze hängt von der Stunde jetzt ab (Nachtfenster).
   - „Haushalt“: alle Quellen mit Punkt (grün, gelb, rot, grau = noch kein Stand), „Stand vor …“ und Grund bzw. Hinweis; darunter
     die Quellen, die dieses Gerät selbst live abruft (dsLive: nur im Speicher der Seite, nie gespeichert oder gesendet).
     Nichts davon ist privat: Dienste, Termine, Heizung, Licht, Saugroboter und Musik stehen nicht darin (auch im Besuchsmodus gleich).
   - Übersicht: keine Ampel – nur wenn eine Quelle rot ist, ein Hinweis neben dem des Selbsttests (#pill-daten); Antippen nennt die
     Gründe und öffnet „Haushalt“.
   - Reiter: das „Stand …“ oben wird gelb, solange eine Quelle dieses Reiters gelb oder rot ist (dahinter, welche).
   Ein Fehler hier hält die Seite nie auf: Laden und Zeichnen fangen alles ab. */
const DS_ROH=(()=>{const m=/^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname), repo=location.pathname.split("/")[1];
  return m&&repo?`https://raw.githubusercontent.com/${m[1]}/${repo}/main/data/quellen.json`:null;})();
const DS_TAKT=15*60e3;
const DS_FEHLER={netz:"Quelle nicht erreichbar",http:"Quelle meldet Fehler",format:"Format der Quelle geändert?",leer:"Quelle liefert keine Daten",
  zu_alt:"Quelle liefert nur veraltete Daten",abbruch:"Abruf abgebrochen – Zeitlimit?",intern:"Fehler im Abrufskript"};
const DS_STUFEN=["rot","gelb","offen","gruen"], DS_PUNKT={rot:"nicht aktuell",gelb:"etwas veraltet",offen:"noch kein Stand",gruen:"aktuell"};
// „Stand …“ je Reiter bzw. Teil der Auslastung (sonst die Zeile neben der Überschrift der Seite)
const DS_STAND={baeder:"#bd-stand",pr:"#pr-stand",s4:"#s4-stand"};
let dsQ=null, dsVersuch=0, dsLaeuft=false, dsGelesen=false, dsSprung=false;   // brauchbare Einträge [{k,e}] (null: keine Fassung lesbar) · letzter Ladeversuch · Abruf läuft · schon einmal gelesen · nach „Haushalt“ zum Kasten
const dsCmp=(a,b)=>a<b?-1:a>b?1:0;   // nach Zeichen (wie Python), nicht nach Sprache
const dsGanz=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
// Zeitpunkt nur genau „JJJJ-MM-TTTHH:MM:SSZ“ und als Datum gültig (kein 30. Februar, kein 24:00) → ms, sonst null
function dsZeit(s){
  if(typeof s!=="string"||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/.test(s)||s.startsWith("0000"))return null;
  try{const d=new Date(s);return d.toISOString().slice(0,19)+"Z"===s?d.getTime():null;}catch{return null;}
}
// brauchbar: Name, Grenze tag (Minuten), optional Nachtgrenze mit vollen Stunden – sonst wird der Eintrag übergangen
function dsBrauchbar(e){
  if(!e||typeof e!=="object"||Array.isArray(e)||typeof e.name!=="string"||!e.name)return false;
  const g=e.grenze;if(!g||typeof g!=="object"||Array.isArray(g)||!dsGanz(g.tag,1,1e7))return false;
  return !Object.hasOwn(g,"nacht")||(dsGanz(g.nacht,1,1e7)&&dsGanz(g.nacht_ab,0,24)&&dsGanz(g.nacht_bis,0,24));
}
// Nachtfenster der Quelle zur Stunde jetzt (München) offen? Über Mitternacht, wenn nacht_ab > nacht_bis
function dsNacht(g,jetzt){
  if(!Object.hasOwn(g,"nacht"))return false;
  const h=+fmtT(jetzt).slice(0,2)%24, ab=g.nacht_ab, bis=g.nacht_bis;
  return ab>bis?h>=ab||h<bis:ab<=h&&h<bis;
}
const dsGrenze=(g,jetzt)=>dsNacht(g,jetzt)?g.nacht:g.tag;   // Grenze in Minuten zur Stunde jetzt
const dsAlter=(e,jetzt)=>{const t=dsZeit(e.erfolg);return t==null?null:Math.max(0,(jetzt-t)/60e3);};   // Minuten seit dem letzten Erfolg
// Stufe: null (unbrauchbar) · offen · rot · gelb · gruen – genau wie stufe() in scripts/datenstand.py
function dsStufe(e,jetzt){
  if(!dsBrauchbar(e))return null;
  if(dsZeit(e.versuch)==null&&dsZeit(e.erfolg)==null)return "offen";
  const g=dsGrenze(e.grenze,jetzt), a=dsAlter(e,jetzt), serie=Number.isInteger(e.serie)?e.serie:0;
  if(a==null||a>2*g)return "rot";
  // zweimal hintereinander unbrauchbare Antwort – nicht im Nachtfenster: dort zählt nur das Alter
  if(e.ok===false&&(e.fehler==="format"||e.fehler==="leer")&&serie>=2&&!dsNacht(e.grenze,jetzt))return "rot";
  return a>g?"gelb":"gruen";
}
function dsGrund(e){
  if(e.ok!==false)return "";
  const f=e.fehler;
  if(f==="http"&&dsGanz(e.code,100,599))return `${DS_FEHLER.http} (HTTP ${e.code})`;
  return typeof f==="string"&&Object.hasOwn(DS_FEHLER,f)?DS_FEHLER[f]:"Abruf gescheitert";
}
const dsDauer=min=>{const m=Math.max(1,Math.floor(min));return m<60?`${m} min`:m<2880?`${Math.floor(m/60)} h`:`${Math.floor(m/1440)} Tagen`;};
// eine Zeile zu einer Quelle, die nicht grün ist (dieselbe wie im Selbsttest); kurz: ohne Grund in Klammern (Pille der Übersicht)
function dsMeldung(e,jetzt,kurz){
  const s=dsStufe(e,jetzt), gr=dsGrund(e), kl=gr&&!kurz?` (${gr})`:"";
  if(s==="offen")return `${e.name}: noch kein Abruf erfasst`;
  const a=dsAlter(e,jetzt);
  if(a==null)return `${e.name}: noch kein erfolgreicher Abruf${kl}`;
  if(a>dsGrenze(e.grenze,jetzt))return kurz?`${e.name} seit ${dsDauer(a)} nicht aktuell`:`${e.name}: seit ${dsDauer(a)} nicht aktuell${kl}`;
  return `${e.name}: ${gr||"nicht aktuell"}`;
}
// Inhalt einer Fassung → brauchbare Einträge (Schlüssel wie im Abgleich) oder null, wenn keiner brauchbar ist
function dsLesen(d){
  const q=d&&typeof d==="object"&&!Array.isArray(d)?d.quellen:null;
  if(!q||typeof q!=="object"||Array.isArray(q))return null;
  const l=Object.keys(q).filter(k=>/^[a-z0-9-]{1,40}$/.test(k)&&dsBrauchbar(q[k])).map(k=>({k,e:q[k]}));
  return l.length?l:null;
}
async function dsLaden(){
  if(dsLaeuft)return;
  dsLaeuft=true;dsVersuch=Date.now();
  let l=null;
  for(const u of [DS_ROH,"data/quellen.json"]){if(!u||l)continue;try{l=dsLesen(await getJSON(u));}catch{}}
  dsQ=l;dsGelesen=true;dsLaeuft=false;
  dsZeigen();
}
// Quellen, die dieses Gerät selbst abruft: Name, Grenze in Minuten (nur nach einem Fehlschlag von Bedeutung). Gezeigt wird nur,
// was seit dem Laden der Seite gefragt wurde (das Radar z. B. nicht, wo der Browser es nicht kann).
const DS_LIVE=[["wetter","Wetter (Open-Meteo)",30],["luft","Luftqualität (Open-Meteo)",60],["warnungen","Wetterwarnungen (DWD)",60],["radar","Regenradar (DWD)",60],
  ["abfahrten","S4-Abfahrten (MVG)",5],["meldungen","S4-Störungsmeldungen (MVG)",15],["kino","Kinoprogramm (kino.de)",120]];
const dsLiveZ=Object.create(null);   // je Quelle {versuch, erfolg, ok, fehler, code} – nur hier im Speicher
// Fehlerart wie im Abgleich: Zeitlimit, keine Verbindung, HTTP-Status (getJSON wirft ihn als Text), sonst unbrauchbare Antwort
function dsFehlerArt(e){
  const m=String(e?.message??"");
  if(e?.name==="TimeoutError"||e?.name==="AbortError")return ["abbruch",null];
  if(/^(Failed to fetch|Load failed|NetworkError)/.test(m))return ["netz",null];
  if(/^[1-5][0-9]{2}$/.test(m))return ["http",+m];
  return ["format",null];
}
// von den Abrufen aufgerufen (auch aus js/radar.js): ok oder der Fehler
function dsLive(k,ok,e){
  try{const z=dsLiveZ[k]||(dsLiveZ[k]={versuch:0,erfolg:0,ok:true,fehler:"",code:null}), t=Date.now();
    z.versuch=t;z.ok=!!ok;
    if(ok){z.erfolg=t;z.fehler="";z.code=null;}else[z.fehler,z.code]=dsFehlerArt(e);
    if(seite==="haushalt"&&!document.hidden)dsZeigen();}catch{}   // offener Kasten: gleich zeigen (sonst mit dem Minutentakt)
}
// gescheitert: gelb, wenn der letzte Erfolg älter als die Grenze ist, rot ab der doppelten (oder ohne Erfolg); sonst grün
function dsLiveStufe(z,g,jetzt){
  if(!z||!z.versuch)return null;
  if(z.ok)return "gruen";
  const a=z.erfolg?(jetzt-z.erfolg)/60e3:Infinity;
  return a>2*g?"rot":a>g?"gelb":"gruen";
}
function dsZeile(name,s,alter,unten){
  return `<div class="ds-z ${s}" role="listitem"><i role="img" aria-label="${DS_PUNKT[s]}"></i><span class="ds-n">${esc(name)}${unten?`<small>${esc(unten)}</small>`:""}</span>`
    +`<span class="ds-t">${alter==null?"noch kein Stand":"Stand vor "+dsDauer(alter)}</span></div>`;
}
function dsKasten(l,jetzt){
  const box=$("#ds-l");if(!box)return;
  const nicht=l.filter(x=>x.s!=="gruen").length;
  setzT("#ds-sum",!dsQ?"":nicht?`${l.length-nicht} von ${l.length} aktuell`:`alle ${l.length} aktuell`);
  const h=!dsQ?`<p class="ds-leer">${dsGelesen?"Datenstand der Quellen fehlt oder ist nicht lesbar.":"Lade …"}</p>`
    :[...l].sort((a,b)=>DS_STUFEN.indexOf(a.s)-DS_STUFEN.indexOf(b.s)||a.e.name.localeCompare(b.e.name,"de"))
      .map(({e,s})=>dsZeile(e.name.slice(0,80),s,dsAlter(e,jetzt),dsGrund(e)||(typeof e.hinweis==="string"?e.hinweis.slice(0,120):""))).join("");
  if(box._html!==h){box.innerHTML=h;box._html=h;}
  const lv=$("#ds-live");if(!lv)return;
  const hl=DS_LIVE.map(([k,name,g])=>{const z=dsLiveZ[k], s=dsLiveStufe(z,g,jetzt);
    return s?dsZeile(name,s,z.erfolg?Math.max(0,(jetzt-z.erfolg)/60e3):null,z.ok?"":dsGrund({ok:false,fehler:z.fehler,code:z.code})):"";}).join("");
  if(lv._html!==hl){lv.innerHTML=hl;lv._html=hl;}
  const lk=$("#ds-live-k");if(lk&&lk.hidden!==!hl)lk.hidden=!hl;
}
// Übersicht: nur bei roten Quellen – eine: ihre Meldung kurz (der Grund steht im Toast), mehrere: die Anzahl
function dsPille(l,jetzt){
  const p=$("#pill-daten");if(!p)return;
  const r=l.filter(x=>x.s==="rot"), rot=r.map(x=>dsMeldung(x.e,jetzt)).sort(dsCmp);
  const t=r.length===1?dsMeldung(r[0].e,jetzt,true):r.length?`${r.length} Datenquellen nicht aktuell`:"";
  p._rot=rot;
  const war=p.hidden;p.hidden=!t;
  if(t&&p.textContent!==t)setPill(p,"bad",t);
  if(war!==p.hidden&&uebBereit){try{rechtsEng();}catch{}katzinger();}
}
// Reiter: „Stand …“ gelb, solange eine seiner Quellen gelb oder rot ist; dahinter (CSS ::after) welche. Die Quellen nennen als
// Reiter weiter „baeder“ bzw. „pr“ (data/quellen.json): das sind die beiden Teile der Seite „Auslastung“ mit je eigener Zeile
// „Stand …“ (#bd-stand, #pr-stand) – die Seite selbst hat keine. Der gerade verborgene Teil zeigt es als Punkt am Umschalter.
let dsTeilT={};   // je Teil der Auslastung: welche Quellen nicht aktuell sind (Punkt am Umschalter, dsReiterHin)
function dsReiter(l,jetzt){
  const je={}, ziele=[...SEITEN.filter(r=>r!=="auslastung"),...AUSL_TEILE];
  for(const x of l)if((x.s==="gelb"||x.s==="rot")&&typeof x.e.reiter==="string"&&ziele.includes(x.e.reiter))(je[x.e.reiter]??=[]).push(x);
  const teil={};
  for(const r of ziele){
    const z=je[r]||[], t=z.length?z.map(x=>x.e.name.slice(0,80)).sort(dsCmp).join(", ")+" nicht aktuell":"";
    if(AUSL_TEILE.includes(r))teil[r]=t;
    const el=document.querySelector(DS_STAND[r]||`section[data-seite="${r}"]>h2>small`);if(!el)continue;
    el.classList.toggle("ds-alt",!!t);
    if(t){if(el.dataset.ds!==t)el.dataset.ds=t;el.title=z.map(x=>dsMeldung(x.e,jetzt)).sort(dsCmp).join("\n");}
    else if(el.dataset.ds!=null){delete el.dataset.ds;el.removeAttribute("title");}
  }
  dsTeilT=teil;dsReiterHin();
}
// Punkt am Knopf des verborgenen Teils der Auslastung, solange dort eine Quelle gelb oder rot ist (welche: title)
function dsReiterHin(){
  for(const b of document.querySelectorAll("#ausl-um button[data-teil]")){
    const t=b.dataset.teil!==auslTeil&&dsTeilT[b.dataset.teil]||"";
    b.classList.toggle("ds-hin",!!t);
    if(t){if(b.title!==t)b.title=t;}else if(b.hasAttribute("title"))b.removeAttribute("title");
  }
}
function dsZeigen(){
  const jetzt=Date.now();let l=[];
  try{l=dsQ?dsQ.map(x=>({...x,s:dsStufe(x.e,jetzt)})).filter(x=>x.s):[];}catch{}
  for(const f of [dsPille,dsReiter,dsKasten])try{f(l,jetzt);}catch(e){console.warn("Datenstand:",e&&e.message);}
}
// beim Öffnen von „Haushalt“ (route): frisch zeichnen, nach dem Antippen des Hinweises zum Kasten
function dsAuf(){
  dsZeigen();
  if(dsSprung){dsSprung=false;try{$("#datenstand")?.scrollIntoView({block:"nearest"});}catch{}}
}
binde("#pill-daten","click",()=>{
  const r=$("#pill-daten")?._rot||[];
  dsSprung=true;zeige("haushalt");
  toast(r.length?r.slice(0,10).map(x=>x.slice(0,160)).join(" · ")+(r.length>10?` · und ${r.length-10} weitere`:""):"Alle Datenquellen sind wieder aktuell.");
});
// neu lesen nach 15 min – oder sofort, wenn die Uhr des Geräts zurückgestellt wurde (sonst erst, wenn die alte Zeit wieder erreicht ist)
const dsFaellig=()=>{const d=Date.now()-dsVersuch;return d<0||d>=DS_TAKT-5e3;};
setTimeout(dsLaden,3000);
setInterval(()=>{if(document.hidden)return;if(dsFaellig())dsLaden();else dsZeigen();},60e3);
document.addEventListener("visibilitychange",()=>{if(document.hidden||!dsGelesen)return;if(dsFaellig())dsLaden();else dsZeigen();});
setInterval(showFenster,60000);
function renderHeat(){
  showFenster();
  if(uebBereit)zuhauseZeigen();   // kompakte Anzeige „Zuhause“ auf der Übersicht
  try{absenkBand();}catch{}   // laufende/nächste Absenkung mit „Wir sind da“
  const box=$("#heat");if(!box||!$("#heat-rooms"))return;
  if(!heatUrl){box.hidden=true;return;}
  box.hidden=false;
  const pass=store.get(HEAT_KEY,"");
  if(!pass){$("#heat-form").hidden=false;$("#heat-stamp").textContent="";$("#heat-rooms").innerHTML='<div class="empty">Die Heizung ist mit einem eigenen Passwort geschützt.</div>';return;}
  $("#heat-form").hidden=true;
  if(!heatData){$("#heat-rooms").innerHTML="";return;}
  // Anwesenheit wird in der tado-App umgestellt; hier nur der Hinweis, falls tado auf „abwesend“ steht
  $("#heat-stamp").textContent=(heatData.zuhause===false?"abwesend · ":"")+(heatData.gedrosselt?"tado-Limit · Stand ":"live · ")+fmtT(heatData.stand);
  $("#heat-rooms").innerHTML=heatData.raeume.map(r=>{
    const pend=heatPending[r.id];const soll=pend!=null?pend.t:r.soll;
    const heating=(r.leistung||0)>0;
    const feucht=raumFeucht(r), pause=raumPause(r), fs=feuchteStufe(r), fw=feuchteWert(r);
    return `<div class="room ${heating?"heating":""} ${r.an||pend?"":"off"} ${pend?.busy?"busy":""} ${feucht?"feucht":""} ${fs?"fe-"+fs:""}" data-z="${esc(r.id)}" title="${esc(r.name)}${heating?` · heizt mit ${Math.round(r.leistung)} %`:""}${feucht?` · ${feuchtTitel(r)}`:""}">
      <span class="nm">${esc(r.name)}</span><span class="tp">${f1(r.ist)}°</span>
      <span class="sub">${fw!=null?fw+" % Feuchte":""}</span>
      ${r.ab?`<span class="badge ab" title="${besuch?"Absenkung":"Ihr seid beide außer Haus"}: 18 °C, danach die vorige Einstellung">Absenkung 18°</span>`:pause?`<span class="badge" title="Fenster offen: Heizung bis ${fmtT(pause.bis)} aus, danach ${pause.danach!=null?"wieder "+f1(pause.danach)+"°":"wieder nach Zeitplan"}">Fenster · bis <span class="nw">${fmtT(pause.bis)}</span></span>`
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
  clearTimeout(heatPending[id]?.timer);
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
async function heatAct(path,body,zone,p){
  heatSeq++;
  try{const d=heatGut(await heatCall(path,body));if(!p||heatPending[zone]===p){heatData=d;heatMsg("");if(zone!=null)heatGesetzt[zone]=Date.now();}}catch(e){heatFail(e);}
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

/* ---------- Saugroboter (Roborock Saros 10 über den eigenen Dienst sauger/, mit dem Licht-Passwort) ----------
   Der Dienst spricht mit der Roborock-Cloud und hält den Zugang; die Seite fragt ihn mit dem Licht-Passwort ab. Adresse aus
   data/sauger.json (schreibt der Ablauf „Saugroboter-Dienst veröffentlichen“) – fehlt sie, bleibt alles ausgeblendet.
   - Übersicht, „Zuhause“ unter den Räumen: eine Zeile (Zustand, Akku, letzte Reinigung, ▶ bzw. ⏸/⌂); der Text führt zum
     Saugroboter in „Haushalt“ (#haushalt, dort hingeblättert: saSprungAus). Fehler zusätzlich als Band oben (wie Unwetter). Türkis
     läuft, rot Fehler, orange Wartung, lila Automatik.
   - Seite „Haushalt“, rechte Spalte (#sa-teil; früher eigene Seite „Robby“ – #robby und #sauger führen dorthin): Zustand und
     Knöpfe, Räume aus der Raumliste des Roboters (keine Karte), Modus und Saugleistung; darunter je ein Kasten Automatik, Wartung
     (antippen = zurücksetzen, mit Rückfrage) und das Konto. Nicht eingerichtet: nur die leise Zeile „Saugroboter einrichten“
     (E-Mail → Code); ohne Dienst bzw. Licht-Passwort ein Hinweis (hhLeerZeigen – ohne Passwort einer für Aufgaben und Saugroboter).
   - Abruf jede Minute, solange die Seite sichtbar ist; nachts alle 5 min, nach einem Befehl 2 min lang alle 15 s (der Dienst hält
     den Stand selbst kurz vor). Nicht erreichbar: der letzte Stand bleibt, nach 15 min grau.
   - Automatik (Dienst, auch ohne offene Seite): Zeitfenster „beide außer Haus“ = der Absenkplan der Heizung (absenkSenden →
     saPlanSenden, nur solange sie an ist); „Wir sind da“ (absenkEnde) beendet das Fenster auch dort. Besuchsmodus: Zeile und Knöpfe
     bleiben, die Automatik ruht (/besuch). Geplanter Start und Lauf stehen lila in der Zeitleiste (nur mit PIN-Daten).
   Raumnamen kommen nur vom Roboter (nie im Code), Zugang und E-Mail-Adresse liegen nie auf dem Gerät. */
var saUrl=null, saUrlFehl=false, saData=null, saStand=0, saZuletzt=0, saBefehlT=0, saBusy="", saLaedt=false, saNicht=false, saMeldung="",
  saWahl={modus:null,leistung:null}, saRaeume=[], saEin=null, saAutoT=null, saFrageFn=null, saFrageAb=0, saPlanLaeuft=false, saZlSchl="", saPlanAnstoss=0, saPlanAbgleich=0;
var SA_MODI=[["saugen","Saugen"],["beides","Saugen + Wischen"],["wischen","Wischen"]],
  SA_LEISTUNG=[["leise","Leise"],["normal","Normal"],["turbo","Turbo"],["max","Max"],["maxplus","Max+"]],
  SA_ARTEN=["aktiv","station","rueck","pause","fehler","steht","aus"],
  SA_ZEITEN=Array.from({length:25},(_,i)=>String(6+Math.floor(i/2)).padStart(2,"0")+(i%2?":30":":00")),   // 06:00 … 18:00
  SA_PLAY='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>',
  SA_PAUSE='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor"/></svg>',
  SA_HEIM='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7v9h-6v-6H9v6H3z" fill="currentColor"/></svg>',
  SA_KN={start:[SA_PLAY,"Alles saugen","go"],pause:[SA_PAUSE,"Pause",""],weiter:[SA_PLAY,"Weiter","go"],station:[SA_HEIM,"Zur Station",""]};
const saIco=fehler=>`<svg class="sa-ico" viewBox="0 0 48 48" aria-hidden="true"><circle class="r" cx="24" cy="24" r="20"/>${fehler?'<path class="x" d="M24 13v13M24 33.5v.5"/>':'<circle class="p" cx="24" cy="15" r="5"/><path class="l" d="M12 31h24"/>'}</svg>`;
const saFin=v=>Number.isFinite(v)?v:null, saTxt=(v,n)=>typeof v==="string"?v.slice(0,n):"";
const saDauer=s=>{const m=Math.round(s/60);return m<60?m+"\u00a0min":Math.floor(m/60)+"\u00a0h\u00a0"+String(m%60).padStart(2,"0");};
const saQm=f=>Math.round(f)+"\u00a0m²";
// Zustand hinter „am Roboter“ nur, wenn er mehr sagt als „Fehler“ (z. B. „pausiert“)
const saZt=z=>z&&z.text&&z.art!=="fehler"&&!/^(fehler|unbekannt|steht)$/i.test(z.text)?" · "+z.text:"";
const saVerb=m=>m==="wischen"?"wischen":m==="beides"?"saugen und wischen":"saugen";
const saZeigen=()=>!!saUrl&&!!store.get(LICHT_KEY,"")&&!abgemeldet&&!saNicht;
const saFrisch=()=>!!saData&&Date.now()-saStand<15*60e3;
const saFehlerText=e=>e?.status===401?"Licht-Passwort falsch – bitte unter „Licht“ neu eingeben":e?.status===429&&e.data?.bis?`Zu viele Fehlversuche – gesperrt bis ${fmtT(e.data.bis)}`
  :e?.status?String(e.message||"Fehler").slice(0,140):errTxt(e);
// „heute 10:12“, „gestern 14:20“, „morgen 09:30“, „Mi 10:12“ (letzte Woche), sonst „02.12.“
function saWann(t){
  const h=berlinDay(), d=bTag(t), tage=Math.round((Date.parse(h+"T12:00:00Z")-Date.parse(d+"T12:00:00Z"))/864e5);
  if(tage===0)return "heute "+fmtT(t);
  if(tage===1)return "gestern "+fmtT(t);
  if(tage===-1)return "morgen "+fmtT(t);
  if(tage>1&&tage<7||tage<-1&&tage>-7)return WT_KURZ[wTag(d)]+" "+fmtT(t);
  return d.slice(8,10)+"."+d.slice(5,7)+".";
}
// Nachweis für die Uhrzeiten der Automatik: aus dem Zugangsschlüssel der Dienst-PIN abgeleitet (der Schlüssel selbst geht nicht an
// den Saugroboter-Dienst). Er kommt mit dem Plan und bei jedem Abruf mit; ohne ihn (nur Licht-Passwort) nennt der Dienst keine Zeiten
const saN={k:null,n:null};
async function saNachweis(){
  const pin=store.get(PIN_KEY,null);if(besuch||!pin||!privData)return null;
  try{const k=await zugangKey(pin,"privat","privat");if(besuch)return null;
    if(saN.k!==k){saN.n=hexOf(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("katzingers-castle/sauger-plan/v1\n"+k)));saN.k=k;}
    return saN.n;}catch{return null;}
}
async function saCall(pfad,body){
  const n=pfad.startsWith("/status")?await saNachweis():null;
  const r=await fetchT(saUrl+pfad,{method:body?"POST":"GET",cache:"no-store",
    headers:{"X-Castle-Pass":store.get(LICHT_KEY,""),"X-Castle-Geraet":GERAET,...(n?{"X-Castle-Plan":n}:{}),...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined},body?45000:25000);
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d.error||("Fehler "+r.status));e.status=r.status;e.data=d;throw e;}
  return d;
}
// Antwort des Dienstes prüfen und auf das Nötige kürzen; alles Unerwartete gilt als Störung (der letzte Stand bleibt stehen)
function saGut(d){
  if(!d||typeof d!=="object"||d.eingerichtet!==true||!d.zustand||typeof d.zustand!=="object")throw new Error("unerwartete Antwort");
  const z=d.zustand, a=d.automatik&&typeof d.automatik==="object"?d.automatik:{}, l=d.lauf&&typeof d.lauf==="object"?d.lauf:null, f=d.fehler&&typeof d.fehler==="object"?d.fehler:null;
  const zeit=x=>x&&Number.isFinite(x.von)&&Number.isFinite(x.bis)?{von:x.von,bis:x.bis}:null;
  return {stand:saFin(d.stand),erreichbar:d.erreichbar!==false,verloren:d.verloren===true,gesperrtBis:saFin(d.gesperrtBis),
    zustand:{text:saTxt(z.text,40)||"unbekannt",art:SA_ARTEN.includes(z.art)?z.art:"steht",modus:saTxt(z.modus,20),leistung:SA_LEISTUNG.some(x=>x[0]===z.leistung)?z.leistung:null,auftrag:z.auftrag===true},
    akku:Number.isFinite(d.akku)?Math.max(0,Math.min(100,Math.round(d.akku))):null,
    fehler:f?{text:saTxt(f.text,80)||"Störung",quelle:f.quelle==="station"?"station":"roboter",code:Number.isSafeInteger(f.code)&&f.code>0?f.code:0}:null,
    hinweise:(Array.isArray(d.hinweise)?d.hinweise:[]).filter(h=>h&&typeof h.text==="string").slice(0,6).map(h=>({text:h.text.slice(0,60),art:h.art==="warn"?"warn":"info"})),
    lauf:l?{seit:saFin(l.seit),raeume:(Array.isArray(l.raeume)?l.raeume:[]).filter(x=>typeof x==="string").slice(0,30).map(x=>x.slice(0,40)),auto:l.auto===true,dauer:saFin(l.dauer),flaeche:saFin(l.flaeche)}:null,
    letzte:d.letzte&&Number.isFinite(d.letzte.ende)?{ende:d.letzte.ende,dauer:saFin(d.letzte.dauer),flaeche:saFin(d.letzte.flaeche)}:null,
    raeume:(Array.isArray(d.raeume)?d.raeume:[]).filter(r=>r&&Number.isSafeInteger(r.id)&&typeof r.name==="string").slice(0,40).map(r=>({id:r.id,name:r.name.slice(0,40)||"Raum"})),
    wartung:(Array.isArray(d.wartung)?d.wartung:[]).filter(w=>w&&typeof w.teil==="string"&&typeof w.name==="string").slice(0,10)
      .map(w=>({teil:w.teil.slice(0,40),name:w.name.slice(0,40),prozent:Math.max(0,Math.min(100,Math.round(+w.prozent||0))),faellig:w.faellig===true,bald:w.bald===true,text:saTxt(w.text,30),getan:saTxt(w.getan,20)||"erledigt"})),
    automatik:{an:a.an===true,ab:typeof a.ab==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(a.ab)?a.ab:"09:00",raeume:(Array.isArray(a.raeume)?a.raeume:[]).filter(Number.isSafeInteger).slice(0,40),
      nurNachTag:a.nurNachTag!==false,geplant:zeit(a.geplant),verdeckt:a.geplant?.verdeckt===true,ruht:saTxt(a.ruht,60)||null,laeuft:a.laeuft===true},
    planT:saFin(d.planT),planNaechstes:zeit(d.planNaechstes),konto:saTxt(d.konto,80)||null};
}
// nächstes Zeitfenster (Beginn in der Zukunft) als Vergleichswert – wie bei der Heizung („anders“)
const saFensterK=f=>f?f.von+"-"+f.bis:"";
// Kennt der Dienst ein anderes nächstes Fenster als das zuletzt von hier gesendete (z. B. hat ein anderes Gerät den Plan beim
// Abmelden oder Ausschalten geleert)?
function saPlanAnders(d,jetzt){
  const alt=store.get("saPlan",null), n=(alt&&Array.isArray(alt.f)?alt.f:[]).find(f=>f&&f.von>jetzt)||null;
  return saFensterK(n)!==saFensterK(d.planNaechstes&&d.planNaechstes.von>jetzt?d.planNaechstes:null);
}
async function saUrlHolen(){
  if(saUrl===null){try{saUrl=dienstAdresse((await getJSON("data/sauger.json")).url);saUrlFehl=false;}
    catch(e){saUrl=e?.message==="404"?"":null;saUrlFehl=saUrl===null;}}   // offline: später erneut (saUrlFehl: Hinweis in „Haushalt“)
  return saUrl;
}
async function saLaden(){
  if(abgemeldet||saLaedt)return;
  await saUrlHolen();
  if(!saUrl||!store.get(LICHT_KEY,"")){saZeichnen();return;}
  saLaedt=true;saZuletzt=Date.now();
  try{const d=saGut(await saCall("/status?besuch="+(besuch?1:0)));
    if(abgemeldet)return;
    if(saAutoT&&saData)d.automatik=saData.automatik;   // Einstellung wird gerade gespeichert: die eigene Eingabe stehen lassen
    saData=d;saStand=Date.now();saNicht=false;saMeldung="";
    // Automatik an, aber der Dienst kennt noch keinen Plan von hier (Seite neu geladen, anderes Gerät, neu eingerichtet):
    // Absenkplan bald neu rechnen – er geht dann auch an den Saugroboter-Dienst (höchstens alle 10 min angestoßen)
    // Ebenso, wenn er ein anderes nächstes Fenster kennt als das von hier gesendete (Plan auf einem anderen Gerät geleert)
    if(d.automatik.an&&!besuch&&!saAutoT&&Date.now()-saPlanAnstoss>10*60e3){const alt=store.get("saPlan",null);
      if((!alt||d.planT==null||d.planT<alt.t-60e3||saPlanAnders(d,Date.now()))&&absenkBereit()){saPlanAnstoss=Date.now();absenkPruefen();}}}
  catch(e){
    if(e.status===409&&e.data?.eingerichtet===false){saData=null;saNicht=true;saMeldung="";}
    else saMeldung=e.status===502||e.status===503||!e.status?"Saugroboter nicht erreichbar"+(e.status?"":" ("+errTxt(e)+")"):saFehlerText(e);}   // 401: Licht-Passwort bleibt (das regelt „Licht“)
  finally{saLaedt=false;}
  saZeichnen();
}
// Angaben im Kasten als Gruppen (je eine Liste von HTML-Stücken, in der Gruppe mit „ · “ verbunden): Umbrochen wird nur zwischen
// den Gruppen, nie mitten in „38 min · 46 m²“; der Trenner „·“ am Anfang einer Folgezeile wird abgeschnitten (index.html .sa-gr)
function saGr(g){
  const x=g.map(t=>t.filter(Boolean).join(" · ")).filter(Boolean);
  return x.length?`<span>${x.map((t,i)=>`<span class="g">${i?'<i class="sp">\u00a0·\u00a0</i>':""}${t}</span>`).join("")}</span>`:"";
}
// Was Zeile und Kasten zeigen: Klasse, Titel und Unterzeile (Zeile), große Zeile und Angaben (Kasten, je als Gruppen: saGr), Knöpfe.
// Zeile: Titel und Unterzeile je einzeilig, kurz gefasst („96 % · gestern 10:12“). Passt es trotzdem nicht, lässt saZeilePassen
// Entbehrliches weg (w: höher = zuerst, z. B. „seit 10:40“; das erste Stück bleibt immer) bzw. zeigt Kurzformen (titelK:
// „in der Station“ statt „Saugroboter · in der Station“; Räume „Lounge +1“), zuletzt kürzt die Auslassung „…“. Der volle Text
// (titel, unterT: „… · zuletzt gestern 10:12“) steht in title und aria-label.
function saSicht(d,jetzt){
  const z=d.zustand, f=d.fehler, alt=jetzt-saStand>=15*60e3, da=d.erreichbar&&!alt&&!d.verloren, lauf=da&&(["aktiv","rueck","pause"].includes(z.art)||z.auftrag);
  const akku=d.akku!=null?{h:`<span class="sa-akku${d.akku<20?" tief":""}" style="--p:${(d.akku/100).toFixed(2)}"><i></i>${d.akku}\u00a0%</span>`,t:d.akku+"\u00a0%",w:lauf?2:1}:null;
  const faellig=d.wartung.filter(w=>w.faellig).map(w=>w.name);
  const warn=[...d.hinweise.filter(h=>h.art==="warn").map(h=>h.text),...faellig.map(n=>n+" fällig")];
  // geplanter Start nur mit PIN-Daten (wie in der Zeitleiste: die Zeiten verraten, wann ihr weg seid)
  const a=d.automatik, plan=da&&!lauf&&!f&&!besuch&&!!privData&&a.an&&!a.ruht&&a.geplant&&a.geplant.von-jetzt<20*3600e3?a.geplant:null;
  const T=(t,w=0)=>t?{h:esc(t),t,w}:null;   // Stück der Unterzeile: angezeigt (HTML), voller Text, entbehrlich (w)
  const mehr=x=>[x?.dauer?esc(saDauer(x.dauer)):"",x?.flaeche?esc(saQm(x.flaeche)):""];
  let kl="", titel, titelK="", unter=[], gross=[], klein=[], kn=[];
  if(d.verloren){kl="wart";titel="Saugroboter · neu anmelden";titelK="neu anmelden";gross=["neu anmelden"];unter=[T("Roborock-Anmeldung abgelaufen")];klein=[[esc("Roborock-Anmeldung abgelaufen")]];}
  else if(!da){const w=z.art==="aus"&&!alt?"offline":"nicht erreichbar",
      s=d.gesperrtBis&&d.gesperrtBis>jetzt?`Roborock bremst – neuer Versuch ab ${fmtT(d.gesperrtBis)}`:"Stand "+saWann(alt?saStand:(d.stand||saStand));
    kl="aus";titel="Saugroboter · "+w;titelK=w;gross=[w];unter=[T(s)];klein=[[esc(s)]];}
  else if(f){const o=f.quelle==="station"?"an der Station":"am Roboter"+saZt(z);
    kl="err";titel=f.text;gross=[f.text];unter=[T(o),akku];klein=[[esc(o)],[akku?.h]];if(z.art==="pause")kn=["station"];}
  else if(lauf){
    const r=d.lauf?.raeume||[], autoL=d.lauf?.auto&&z.art!=="rueck", seit=d.lauf?.seit?"seit "+fmtT(d.lauf.seit):"";
    // Automatik: im Titel (Kurzform ohne); mit PIN-Daten steht sie samt Grund zusätzlich lila in der Zeitleiste
    const auto=autoL?" (Automatik)":"";
    kl=z.art==="pause"||z.auftrag?"":"lauf";titel=z.text+auto;titelK=auto?z.text:"";gross=[z.text+auto,akku?.t];
    if(r.length&&z.art!=="rueck")unter.push(r.length>1?{h:`<span class="l">${esc(r.join(", "))}</span><span class="k">${esc(r[0]+" +"+(r.length-1))}</span>`,t:r.join(", "),w:1}:T(r[0],1));
    unter.push(akku,T(seit,3));
    klein=[[r.length?esc(r.join(", ")):d.lauf&&z.art!=="rueck"?"alle Räume":""],[esc(seit)],mehr(d.lauf)];
    kn=z.art==="aktiv"?["pause","station"]:z.art==="rueck"?["pause"]:z.art==="station"?["weiter"]:["weiter","station"];
  }else{
    const wann=d.letzte?saWann(d.letzte.ende):"";
    kl=plan?"auto":"";titel=plan?"Automatik "+saWann(plan.von):"Saugroboter · "+z.text;titelK=plan?"":z.text;gross=[z.text,akku?.t];
    unter=[akku,plan?T(z.text,3):null,d.letzte?{h:esc(wann),t:"zuletzt "+wann,w:2}:{h:"noch keine Reinigung",t:"noch keine Reinigung bekannt",w:2}];
    klein=d.letzte?[[esc("zuletzt "+wann)],mehr(d.letzte)]:[["noch keine Reinigung bekannt"]];
    kn=z.art==="station"?["start"]:["start","station"];
  }
  // Hinweis (orange): Zeile – der erste (Station oder fälliges Teil); Kasten – fällige Teile (die Hinweise der Station stehen darunter)
  if(warn.length&&kl!=="err"&&kl!=="aus"&&!d.verloren){if(!kl)kl="wart";unter.unshift({h:`<b>${esc(warn[0])}</b>`,t:warn[0]});
    if(faellig.length)klein.unshift([`<b>${esc(faellig[0]+(faellig.length>1?" +"+(faellig.length-1):"")+" fällig")}</b>`]);}
  unter=unter.filter(Boolean);
  return {kl,titel,titelK,teile:unter,unterT:unter.map(x=>x.t).join(" · "),gross:saGr(gross.filter(Boolean).map(t=>[esc(t)])),klein:saGr(klein),kn,da,lauf};
}
function saKnopf(k,text){
  const [ico,lab,kl]=SA_KN[k], l=k==="start"?"Alles "+saVerb(saModusBody().modus||saData?.zustand.modus):lab;
  return text?`<button type="button" class="sa-b ${kl}" data-sa="${k}"${saBusy?" disabled":""}>${ico}${esc(k==="station"?"Station":l)}</button>`
    :`<button type="button" class="${kl}" data-sa="${k}" aria-label="${esc(l)}"${saBusy?" disabled":""}>${ico}</button>`;
}
// Karte „Robby“ (der Name des Roboters) in „Zuhause“ (Übersicht); leer = ausblenden. Kopf: Symbol, „Robby · Zustand“ und Unterzeile
// (Hinweis, Akku) – je einzeilig (saZeilePassen), voller Text in title/aria-label, antippen → Saugroboter in „Haushalt“ (saSprungAus);
// rechts die Knöpfe. Darunter zwei Felder: in Ruhe „zuletzt“ (wann, Dauer, Fläche) und „Automatik“ (nächster Start nur mit
// PIN-Daten – die Zeiten verraten, wann ihr weg seid), unterwegs „bisher“ (Dauer, Fläche, seit) und die Räume. Modus und Räume
// wählt man in „Haushalt“; sind dort Räume gewählt, startet ▶ nur diese.
// Fehler: was kaputt ist, steht groß im Band über dem Fokus (saBand) – die Karte zeigt nur „Fehler“ und den Akku.
function saKarteHTML(){
  if(!saZeigen()||!saData)return "";
  const d=saData, jetzt=Date.now(), s=saSicht(d,jetzt), z=d.zustand, nb=t=>t.replace(/\u00a0/g," "), err=s.kl==="err";
  // Titel: „Robby“, bei Fehler/offline/abgemeldet mit dem Zustand dahinter (Kurzform: nur der Zustand). Unterzeile: Hinweis
  // (orange), Zustand, Akku – was in den Feldern darunter steht (zuletzt, seit, Räume, Plan), steht hier nicht noch einmal
  const sonder=err||d.verloren||!s.da, kurz=err?"Fehler":sonder?s.titelK:"", titel=sonder?"Robby · "+kurz:"Robby";
  const autoL=s.lauf&&d.lauf?.auto&&z.art!=="rueck";
  const teile=(err?s.teile.slice(1):sonder?s.teile:[s.teile.find(x=>/^<b>/.test(x.h)),{h:esc(z.text),t:z.text,w:2},d.akku!=null?s.teile.find(x=>/sa-akku/.test(x.h)):null]).filter(Boolean);
  const voll=nb("Saugroboter: "+s.titel.replace(/^Saugroboter · /,"")+(s.unterT?" – "+s.unterT:"")), lab=nb(`Saugroboter: ${s.titel.replace(/^Saugroboter · /,"")}${s.unterT?", "+s.unterT:""} – antippen für Haushalt`);
  const u=teile.map((x,i)=>`<span class="t"${i&&x.w?` data-w="${x.w}"`:""}>${i?" · ":""}${x.h}</span>`).join("");
  // Start: mit gewählten Räumen nur diese (wie „Räume saugen“ in „Haushalt“), sonst alles
  const st=saStartbar(d), sel=st?saRaeume.filter(id=>d.raeume.some(r=>r.id===id)):[];
  const kn=s.kn.map(k=>{
    if(k!=="start"||!st)return saKnopf(k,false);
    const v=saVerb(saModusBody().modus||z.modus), t=sel.length?(sel.length===1?"1 Raum":sel.length+" Räume"):"Start";
    return `<button type="button" class="go txt" data-sa="${sel.length?"raeume":"start"}" aria-label="${esc(sel.length?`${t} ${v}`:"Start: alles "+v)}"${saBusy?" disabled":""}>${SA_PLAY}<span>${esc(t)}</span></button>`;}).join("");
  let h=`<div class="sa-k ${s.kl}"><div class="sa-z"><a href="#haushalt" data-sprung="sauger" title="${esc(voll)}" aria-label="${esc(lab)}">${saIco(err)}<span class="sa-tx"><b>${kurz?`<span class="l">${esc(titel)}</span><span class="k">${esc(kurz)}</span>`:esc(titel)}</b>${u?`<small>${u}</small>`:""}</span></a>`
    +(kn?`<span class="sa-kz">${kn}</span>`:"")+`</div>`;
  if(s.da&&!err&&!d.verloren){
    const F=(b,t,kl)=>`<div${kl?` class="${kl}"`:""} title="${esc(nb(b+" – "+t))}"><b>${esc(b)}</b>${esc(t)}</div>`, mehr=x=>[x?.dauer?saDauer(x.dauer):"",x?.flaeche?saQm(x.flaeche):""].filter(Boolean).join(" · ");
    let f="";
    if(s.lauf){
      const m=mehr(d.lauf), seit=d.lauf?.seit?"seit "+fmtT(d.lauf.seit):"", r=d.lauf?.raeume||[];
      if(m||seit)f+=F(m||seit,m&&seit?"bisher · "+seit:m?"bisher":"unterwegs");
      if(z.art!=="rueck"&&d.lauf)f+=F(r.length?r.join(", "):"alle Räume",(r.length===1?"Raum":"Räume")+(autoL?" · Automatik":""));
    }else{
      const a=d.automatik, plan=!besuch&&!!privData&&a.an&&!a.ruht&&a.geplant?a.geplant:null, bald=plan&&plan.von-jetzt<20*3600e3, m=mehr(d.letzte);
      f+=d.letzte?F(saWann(d.letzte.ende),"zuletzt"+(m?" · "+m:"")):F("noch keine","Reinigung bekannt");
      f+=plan?F(saWann(plan.von),"Automatik geplant",bald?"auto":""):!a.an?F("aus","Automatik"):besuch||a.ruht==="Besuch"?F("ruht","Automatik · Besuch")
        :privData&&a.ruht&&(a.geplant||a.verdeckt)?F("wartet","Automatik · "+a.ruht):F("an","Automatik"+(!privData?"":a.verdeckt?" · Start geplant":" · kein Start geplant"));
    }
    if(f)h+=`<div class="sa-ki">${f}</div>`;
  }
  return h+`</div>`;
}
// Auswahl geändert: beide Ansichten neu zeichnen und den Fokus auf demselben Knopf halten (Tastatur: sonst fiele er auf die Seite zurück)
function saNeu(b){
  const hatte=document.activeElement===b, box=b.closest("#sa-teil"),
    q=`[data-sa="${b.dataset.sa}"]`+(b.dataset.id?`[data-id="${b.dataset.id}"]`:"");
  saKasten();if(uebBereit)zuhauseZeigen();
  if(hatte&&box&&!b.isConnected)box.querySelector(q)?.focus({preventScroll:true});
}
// Zeile: Passt der Titel bzw. die Unterzeile nicht in eine Zeile, erst Entbehrliches weglassen (.weg, nach data-w), dann die
// Kurzform (.kurz) mit allem und wieder ohne Entbehrliches; reicht auch das nicht, kürzt die Auslassung „…“. Alles im selben
// Durchlauf gemessen und entschieden (ohne Flackern) – nach jedem Zeichnen der rechten Spalte und bei neuer Breite.
function saZeilePassen(){
  for(const el of document.querySelectorAll("#zuhause-s .sa-tx>:is(b,small)")){
    const w=[...el.querySelectorAll(".t[data-w]")].sort((a,b)=>b.dataset.w-a.dataset.w), zu=()=>el.clientWidth>0&&el.scrollWidth>el.clientWidth;
    for(const kurz of el.querySelector(".k")?[false,true]:[false]){
      el.classList.toggle("kurz",kurz);for(const t of w)t.classList.remove("weg");
      if(!zu())break;
      for(let i=0;i<w.length&&zu();i++)w[i].classList.add("weg");
      if(!zu())break;}
  }
}
addEventListener("resize",()=>{try{saZeilePassen();}catch{}});
document.fonts?.ready?.then(()=>saZeilePassen()).catch(()=>{});
// Band, solange der Roboter oder die Station einen Fehler meldet (nur mit frischem Stand). Auf der Übersicht steht es in der Mitte
// über dem Fokus (wie das Lüftungsband): dort blättert die Zeitleiste, die rechte Spalte (ohne Blättern) verliert keine Höhe und
// die Räume behalten ihre Abstände. Auf den anderen Seiten oben über der Seite; route() ruft es bei jedem Seitenwechsel.
// Antippen → Saugroboter in „Haushalt“ (saSprungAus; steht man schon dort, wird nur hingeblättert).
function saBand(){
  const el=$("#sa-band");if(!el)return;
  const d=saZeigen()&&saFrisch()&&saData.erreichbar&&!saData.verloren?saData:null, f=d?.fehler;
  const h=f?`<a class="warn-a" href="#haushalt" data-sprung="sauger"><span><b>Saugroboter: ${esc(f.text)}</b> <small>${esc(f.quelle==="station"?"Fehler an der Station":"Fehler am Roboter"+saZt(d.zustand))} · antippen für Haushalt</small></span></a>`:"";
  const ort=seite==="start"?$("#lueft"):$("#nz");
  let neu=el._html!==h;
  if(ort&&el.nextElementSibling!==ort){ort.before(el);if(h)neu=true;}   // versteckt umziehen ändert nichts am Aufbau
  if($("#warnung")?.nextElementSibling!==el){warnungOrt();if(!$("#warnung").hidden)neu=true;}   // das Unwetterband zieht mit
  if(el.hidden!==!h)el.hidden=!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  if(neu&&uebBereit){rechtsEng();zlRand();}   // das Band nimmt der Mitte (auf anderen Seiten der ganzen Seite) Höhe
}
const saSetz=(id,h)=>{const el=document.getElementById(id);if(!el)return;if(el.hidden!==!h)el.hidden=!h;if(el._html!==h){el.innerHTML=h;el._html=h;}};
// Modus/Saugleistung für den nächsten Start: nur, wenn hier etwas gewählt wurde (sonst bleibt die Einstellung am Gerät)
function saModusBody(){
  const d=saData;if(!d||saWahl.modus==null&&saWahl.leistung==null)return {};
  const cur=d.zustand.modus, m=saWahl.modus??(SA_MODI.some(x=>x[0]===cur)?cur:null);if(!m)return {};
  const l=m==="wischen"?null:(saWahl.leistung??d.zustand.leistung);
  return l?{modus:m,leistung:l}:{modus:m};
}
const saModusText=b=>b.modus?` (${SA_MODI.find(x=>x[0]===b.modus)[1]}${b.leistung?", "+SA_LEISTUNG.find(x=>x[0]===b.leistung)[1]:""})`:"";
// Startbar: in der Station oder stehend, ohne Fehler, erreichbar
const saStartbar=d=>!!d&&d.erreichbar&&!d.verloren&&!d.fehler&&Date.now()-saStand<15*60e3&&["station","steht"].includes(d.zustand.art)&&!d.zustand.auftrag;   // offener Auftrag: erst „Weiter“
// Saugroboter in „Haushalt“ (#sa-teil): Zustand, Knöpfe und Auswahl (#sauger), darunter Automatik, Wartung und Konto (je ein
// Kasten, leer ausgeblendet); der Hinweis ohne Dienst bzw. Passwort kommt aus hhLeerZeigen
function saKasten(){
  const box=$("#sauger"), ein=$("#sa-einr");if(!box)return;
  hhLeerZeigen();
  // Besuchsmodus: Einrichten, Neu anmelden und „Zugang löschen“ erst nach dem Beenden mit der Dienst-PIN; eine offene Einrichtung schließt
  if(besuch&&saEin&&!saEin.busy){saEin=null;for(const id of ["sa-mail","sa-code"]){const i=document.getElementById(id);if(i)i.value="";}setzT("#sa-ein-err","");}
  const da=!!saUrl&&!!store.get(LICHT_KEY,"")&&!abgemeldet;
  if(ein){const z=da&&saNicht&&!saEin&&!besuch;if(ein.hidden!==!z)ein.hidden=!z;}
  const zeigen=da&&(!!saEin||!saNicht&&(!!saData||!!saMeldung));
  if(box.hidden!==!zeigen)box.hidden=!zeigen;
  saEinZeigen();
  const d=zeigen&&!saNicht?saData:null, jetzt=Date.now(), dis=saBusy?" disabled":"";
  setzT("#sa-stamp",d?(jetzt-saStand<15*60e3&&d.erreichbar?"Stand "+fmtT(d.stand||saStand):"nicht erreichbar"):"");
  // Zustand, Knöpfe, Fehler, Hinweise der Station
  let h="";
  if(d){const s=saSicht(d,jetzt);
    // Hinweise der Station (z. B. „Mopps trocknen“) im Statusblock: am Handy über dem großen Knopf, an der Wand darunter (index.html)
    const hw=s.da&&d.hinweise.length?`<div class="sa-hw">${d.hinweise.map(x=>`<span class="${x.art}">${esc(x.text)}</span>`).join("")}</div>`:"";
    h=`<div class="sa-oben ${s.kl}">${saIco(s.kl==="err")}<div class="sa-z1"><b class="sa-gr">${s.gross}</b>${s.klein?`<small class="sa-gr">${s.klein}</small>`:""}</div>${hw}${s.kn.length?`<div class="sa-kn">${s.kn.map(k=>saKnopf(k,true)).join("")}</div>`:""}</div>`;
    if(d.fehler&&s.da)h+=`<div class="sa-fe"><span><b>${esc(d.fehler.text)}</b><small>${esc(d.fehler.quelle==="station"?"Fehler an der Station":"Fehler am Roboter")} – ${d.fehler.code?"beheben, dann quittieren":"am Gerät beheben"}</small></span>${d.fehler.code?`<button type="button" class="sa-b" data-sa="quittieren"${dis}>Fehler quittieren</button>`:""}</div>`;   // ohne Code nichts zu quittieren
    if(d.verloren)h+=`<div class="sa-ms warn">Die Roborock-Anmeldung ist abgelaufen – ${besuch?"neu anmelden nach dem Beenden des Besuchsmodus.":`bitte mit E-Mail und Code neu anmelden. <button type="button" class="sa-b" data-sa="neu">Neu anmelden</button>`}</div>`;}
  if(saMeldung&&!saNicht)h+=`<div class="sa-ms err">${esc(saMeldung)}${d?" – der letzte Stand bleibt stehen":""}</div>`;
  saSetz("sa-oben",h);
  // Räume, Modus, Saugleistung
  h="";
  if(d){
    const st=saStartbar(d)&&!saBusy, sel=saRaeume.filter(id=>d.raeume.some(r=>r.id===id));
    const cur=d.zustand.modus, m=saWahl.modus??(SA_MODI.some(x=>x[0]===cur)?cur:""), lw=m==="wischen"||!m?"":(saWahl.leistung??d.zustand.leistung??"");
    const opt=(l,v)=>l.map(([k,t])=>`<option value="${k}"${k===v?" selected":""}>${t}</option>`).join("");
    h=`<h4 class="sa-h">Räume <small>aus der Raumliste des Roboters</small></h4>`
      +(d.raeume.length?`<div class="sa-chips" role="group" aria-label="Räume">${d.raeume.map(r=>`<button type="button" class="sa-chip" data-sa="raum" data-id="${r.id}" aria-pressed="${sel.includes(r.id)}">${esc(r.name)}</button>`).join("")}</div>`
        :`<div class="sa-ms">Noch keine Räume bekannt – in der Roborock-App die Karte mit Räumen anlegen.</div>`)
      +`<div class="sa-wahl"><label>Modus <select data-sa="modus">${m?"":`<option value="" selected>wie in der App</option>`}${opt(SA_MODI,m)}</select></label>`
      +`<label>Leistung <select data-sa="leistung"${m==="wischen"||!m?" disabled":""}>${lw?"":`<option value="" selected>${m==="wischen"?"–":"wie eingestellt"}</option>`}${opt(SA_LEISTUNG,lw)}</select></label>`
      +(d.raeume.length?`<button type="button" class="sa-b go" data-sa="raeume"${st&&sel.length?"":" disabled"}>${SA_PLAY}${sel.length?esc(`${sel.length===1?"1 Raum":sel.length+" Räume"} ${saVerb(m||cur)}`):"Räume wählen"}</button>`:"")+`</div>`;
  }
  saSetz("sa-bed",h);
  // Wartung: antippen = zurücksetzen (mit Rückfrage)
  h=d&&d.wartung.length?`<h4 class="sa-h">Wartung <small>nach Tausch oder Reinigung\u00a0antippen</small></h4><div class="sa-wl">`+d.wartung.map(w=>`<button type="button" class="sa-wt${w.faellig?" faellig":w.bald?" bald":""}" data-sa="teil" data-teil="${esc(w.teil)}" aria-label="${esc(`${w.name}: ${w.text} – antippen, wenn ${w.getan}`)}"${dis}><span class="n">${esc(w.name)}</span><span class="sa-bar"><i style="width:${w.prozent}%"></i></span><span class="r">${esc(w.text)}</span></button>`).join("")+`</div>`:"";
  saSetz("sa-wa",h);
  // Automatik
  h="";
  if(d){const a=d.automatik;
    h=`<h4 class="sa-h">Automatik</h4><div class="sa-sw"><span>${besuch?"Saugen in den Zeitfenstern der Heizungs-Absenkung":"Saugen, wenn ihr beide außer Haus\u00a0seid"}<small>${besuch?"":"dieselben Zeiten wie die Heizungs-Absenkung · "}höchstens einmal am Tag · nie im Besuchsmodus, nicht bei Fehler oder Akku unter\u00a030\u00a0%</small></span>`
      +`<button type="button" class="sa-tog" role="switch" data-sa="auto-an" aria-checked="${a.an}" aria-label="Automatik"></button></div>`;
    if(a.an){
      h+=`<div class="sa-sw"><span>frühestens</span><select data-sa="auto-ab" aria-label="frühestens">${(SA_ZEITEN.includes(a.ab)?SA_ZEITEN:[a.ab,...SA_ZEITEN]).map(t=>`<option${t===a.ab?" selected":""}>${t}</option>`).join("")}</select></div>`
        +`<div class="sa-sw"><span>nur, wenn die letzte Reinigung etwa einen Tag her\u00a0ist<small>mindestens 20\u00a0h – so startet sie täglich zur selben\u00a0Zeit</small></span><button type="button" class="sa-tog" role="switch" data-sa="auto-tag" aria-checked="${a.nurNachTag}" aria-label="nur, wenn die letzte Reinigung etwa einen Tag her ist"></button></div>`;
      if(d.raeume.length)h+=`<div class="sa-chips" role="group" aria-label="Räume der Automatik"><button type="button" class="sa-chip" data-sa="auto-alle" aria-pressed="${!a.raeume.length}">alle Räume</button>${d.raeume.map(r=>`<button type="button" class="sa-chip" data-sa="auto-raum" data-id="${r.id}" aria-pressed="${a.raeume.includes(r.id)}">${esc(r.name)}</button>`).join("")}</div>`;
      const g=a.geplant;
      // Hinweis als Gruppen (fett | Erklärung): umbrochen wird zwischen den Gruppen – kein „·“ am Zeilenende (index.html .sa-gr)
      const pl=(kl,b,t)=>`<div class="sa-plan${kl}"><span class="sa-gr">${saGr([[`<b>${b}</b>`],[t]])}</span></div>`;
      h+=a.laeuft?pl("","Läuft gerade","„Wir sind da“ oder das Ende des Zeitfensters schickt ihn zur\u00a0Station")
        :besuch||a.ruht==="Besuch"?pl(" ruht","Ruht im Besuchsmodus","")
        :(g||a.verdeckt)&&a.ruht?pl(" ruht",g?`Start ${esc(saWann(g.von))} wartet`:"Start wartet",`${esc(a.ruht)}${/^Zeitfenster/.test(a.ruht)?"":" – neuer Versuch alle 15\u00a0min"}`)
        :g?pl("",`Nächster Start ${esc(saWann(g.von))}`,`Zeitfenster bis\u00a0${esc(fmtT(g.bis))}`)
        :a.verdeckt?pl("","Start geplant","die Uhrzeit steht nur auf Geräten mit Dienst-PIN")
        :pl(" ruht","Kein Start geplant",esc(!d.planT?"die Zeitfenster kommen von der Wand, sobald Dienste, Termine, Homeoffice und Heizung geladen\u00a0sind"
          :"in den nächsten Tagen kein passendes Zeitfenster (ab "+a.ab+", spätestens 20\u00a0Uhr, danach mindestens 1\u00a0h"+(a.nurNachTag&&d.letzte?", frühestens 20\u00a0h nach der letzten\u00a0Reinigung":"")+")"));
    }
  }
  saSetz("sa-au",h);
  saSetz("sa-fuss",d?`<div class="sa-fuss"><span>Roborock-Konto ${esc(d.konto||"verbunden")}</span>${besuch?"":`<button type="button" class="sa-b leise" data-sa="abmelden"${dis}>Zugang löschen</button>`}</div>`:"");
  // rechte Spalte: je Teil ein Kasten – ohne Inhalt fällt er weg
  for(const id of ["sa-au","sa-wa","sa-fuss"]){const b=document.getElementById(id+"-box"), c=document.getElementById(id);if(b&&c&&b.hidden!==c.hidden)b.hidden=c.hidden;}
  saSprungAus();
}
// Sprung zum Saugroboter (alte Adressen #robby/#sauger, Fehlerband, Karte „Robby“, lila Einträge der Zeitleiste – Links mit
// data-sprung="sauger"): „Haushalt“ öffnen und die Gruppe #sa-teil nach oben holen (an der Wand blättert nur die rechte Spalte).
// Ist sie noch leer (Dienst lädt), geschieht das beim nächsten Zeichnen. Danach bleibt sie oben, bis man selbst bedient (Tipp,
// Taste, Mausrad: lastTouch), höchstens 15 s nach dem Tipp bzw. Öffnen (wie dsSprung): Kästen darüber (Aufgaben, Katzen, Haus –
// ihr Abruf läuft daneben) erscheinen oft erst danach und schöben sie aus dem Bild – stand sie schon ganz oben (Scroll 0) oder
// fehlt Scroll-Anchoring (iPad), gleicht das sonst niemand aus. Jede Größenänderung in „Haushalt“ holt sie deshalb erneut hoch.
let saSprungT=0;
function saSprungAus(){
  if(!saSprungT||seite!=="haushalt")return;
  if(Date.now()-saSprungT>15e3||lastTouch>saSprungT){saSprungT=0;return;}   // abgelaufen bzw. selbst bedient (auch geblättert)
  const t=$("#sa-teil");if(!t||!t.getClientRects().length)return;   // nichts sichtbar (display:none): später
  t.scrollIntoView({block:"start"});
}
// Kasten in „Haushalt“ oder Band darüber ändert die Größe (erscheint, wächst): während des Sprungs nachblättern
if(typeof ResizeObserver==="function"){
  const ro=new ResizeObserver(()=>{if(saSprungT)saSprungAus();});
  for(const e of document.querySelectorAll('#warnung,#sa-band,#nz,section[data-seite="haushalt"]>*,section[data-seite="haushalt"]>.spalte>*'))ro.observe(e);
}
binde(document,"click",e=>{
  const a=e.target.closest?.('a[data-sprung="sauger"]');if(!a)return;
  saSprungT=Date.now();
  // schon in „Haushalt“: kein hashchange – gleich hier blättern; der Browser sprünge sonst zum Element #haushalt (Aufgaben)
  if(seite==="haushalt"){e.preventDefault();saSprungAus();}
});
// beim Öffnen von „Haushalt“ (route): Stand höchstens 20 s alt, sonst neu abrufen
function saAuf(){if(Date.now()-saZuletzt>20e3)saLaden();else saZeichnen();saSprungAus();}
function saZeichnen(){
  try{saKasten();}catch(e){console.warn("Saugroboter:",e&&e.message);}
  try{saBand();}catch(e){console.warn("Saugroboter:",e&&e.message);}
  if(!uebBereit)return;
  const k=JSON.stringify(saZl());   // Zeitleiste nur neu rechnen, wenn sich der lila Eintrag ändert
  if(k!==saZlSchl){saZlSchl=k;uebersichtZeigen();}else zuhauseZeigen();
}
// Zeitleiste (lila): geplanter Start bzw. laufende Reinigung der Automatik – nie im Besuchsmodus
function saZl(){
  if(besuch||!saZeigen()||!saFrisch()||!saData.erreichbar||saData.verloren)return null;
  const a=saData.automatik, z=saData.zustand;
  if(a.laeuft)return {laeuft:true};
  return a.an&&!a.ruht&&a.geplant&&!saData.fehler&&!["aktiv","rueck","pause"].includes(z.art)&&!z.auftrag?{geplant:a.geplant}:null;
}
// Rückfrage (Start, Wartung, Zugang löschen); „Ja“ zählt erst nach 0,4 s (ein Doppeltipp auf ▶ startet nicht)
function saFragen(titel,text,ja,fn){
  const w=$("#sa-frage");if(!w)return;
  setzT("#sa-frage-t",titel);setzT("#sa-frage-h",text);setzT("#sa-frage-ja",ja);
  saFrageFn=fn;saFrageAb=Date.now()+400;w.hidden=false;setTimeout(()=>$("#sa-frage-nein")?.focus(),60);
}
function saFrageZu(){const w=$("#sa-frage");if(w&&!w.hidden)w.hidden=true;saFrageFn=null;}
binde("#sa-frage-ja","click",()=>{if(Date.now()<saFrageAb)return;const f=saFrageFn;saFrageZu();if(f)f();});
binde("#sa-frage-nein","click",saFrageZu);
binde("#sa-frage","click",e=>{if(e.target.id==="sa-frage")saFrageZu();});
binde("#sa-frage","keydown",e=>{if(e.key==="Escape")saFrageZu();});
async function saBefehl(pfad,body,ok){
  if(saBusy||!saUrl)return;
  saBusy=pfad;saZeichnen();
  try{await saCall(pfad,body||{});saBefehlT=Date.now();if(pfad==="/raeume")saRaeume=[];if(ok)toast(ok);}
  catch(e){toast("Saugroboter: "+saFehlerText(e));if(e.status===409&&e.data?.eingerichtet===false){saData=null;saNicht=true;}}
  finally{saBusy="";}
  saZeichnen();await saLaden();
}
function saKlick(b){
  const a=b.dataset.sa, d=saData;
  if(a==="einr"||a==="neu"){if(!besuch)saEinAuf();return;}
  if(!d)return;
  if(a==="start"){const mb=saModusBody();
    saFragen(`Jetzt alles ${saVerb(mb.modus||d.zustand.modus)}?`,`Der Saugroboter reinigt die ganze Wohnung${saModusText(mb)}.`,"Starten",()=>saBefehl("/start",mb,"Saugroboter startet"));}
  else if(a==="pause")saBefehl("/pause",{},"Saugroboter pausiert");
  else if(a==="weiter")saBefehl("/weiter",{},"Saugroboter macht weiter");
  else if(a==="station")saBefehl("/station",{},"Saugroboter fährt zur Station");
  else if(a==="quittieren")saBefehl("/quittieren",{},"Fehler quittiert");
  else if(a==="raum"){const id=+b.dataset.id;saRaeume=saRaeume.includes(id)?saRaeume.filter(x=>x!==id):[...saRaeume,id];saNeu(b);}
  else if(a==="raeume"){
    const ids=saRaeume.filter(id=>d.raeume.some(r=>r.id===id));if(!ids.length||!saStartbar(d))return;
    const namen=ids.map(id=>d.raeume.find(r=>r.id===id).name), mb=saModusBody(), v=saVerb(mb.modus||d.zustand.modus);
    saFragen(ids.length===1?`${namen[0]} ${v}?`:`${ids.length} Räume ${v}?`,namen.join(", ")+saModusText(mb),"Starten",()=>saBefehl("/raeume",{ids,...mb},"Saugroboter startet"));}
  else if(a==="teil"){const w=d.wartung.find(x=>x.teil===b.dataset.teil);if(!w)return;
    saFragen(`${w.name} ${w.getan}?`,`Der Zähler beginnt wieder bei 100 % – nur nach dem ${w.getan==="getauscht"?"Tausch":"Reinigen"} zurücksetzen.`,"Zurücksetzen",()=>saBefehl("/wartung",{teil:w.teil},`${w.name}: zurückgesetzt`));}
  else if(a==="auto-an")saAutoSetzen({an:!d.automatik.an});
  else if(a==="auto-tag")saAutoSetzen({nurNachTag:!d.automatik.nurNachTag});
  else if(a==="auto-alle")saAutoSetzen({raeume:[]});
  else if(a==="auto-raum"){const id=+b.dataset.id, l=d.automatik.raeume;saAutoSetzen({raeume:l.includes(id)?l.filter(x=>x!==id):[...l,id]});}
  else if(a==="abmelden"&&!besuch)saFragen("Roborock-Zugang löschen?","Der Dienst vergisst den Zugang zum Roborock-Konto, die Automatik endet. Neu verbinden geht jederzeit mit E-Mail und Code.","Löschen",saAbmelden);
}
binde(document,"click",e=>{const b=e.target.closest?.("button[data-sa]");if(b&&!b.disabled)saKlick(b);});
binde(document,"change",e=>{const s=e.target.closest?.("select[data-sa]");if(!s)return;const a=s.dataset.sa;
  if(a==="modus"){saWahl.modus=s.value||null;saKasten();if(uebBereit)zuhauseZeigen();}
  else if(a==="leistung"){saWahl.leistung=s.value||null;saKasten();}
  else if(a==="auto-ab"&&/^\d\d:\d\d$/.test(s.value))saAutoSetzen({ab:s.value});});
// Automatik ändern: sofort zeigen, 0,7 s nach der letzten Änderung speichern; an → Zeitfenster gleich senden, aus → Plan leeren
function saAutoSetzen(neu){
  if(!saData)return;
  Object.assign(saData.automatik,neu);if(neu.an===false){saData.automatik.geplant=null;saData.automatik.verdeckt=false;saData.automatik.laeuft=false;}
  // Ein weiterer Tipp während des Speicherns plant einen neuen Zeitgeber ein: Der ältere darf ihn danach nicht löschen (sonst
  // überschriebe der nächste Abruf die neue Auswahl mit dem Stand des Dienstes, und sie ginge verloren). Gesendet wird nacheinander.
  saZeichnen();clearTimeout(saAutoT);
  const t=setTimeout(()=>{saAutoKette=saAutoKette.then(async()=>{
    const a=saData?.automatik;if(!a){if(saAutoT===t)saAutoT=null;return;}
    try{await saCall("/automatik",{an:a.an,ab:a.ab,raeume:a.raeume,nurNachTag:a.nurNachTag});
      if(a.an){try{localStorage.removeItem("saPlan");}catch{}absenkPruefen();}else saPlanLeeren(false);}
    catch(e){toast("Automatik nicht gespeichert: "+saFehlerText(e));}
    if(saAutoT===t){saAutoT=null;saZuletzt=0;saLaden();}});},700);
  saAutoT=t;
}
let saAutoKette=Promise.resolve();
async function saAbmelden(){
  if(saBusy||besuch)return;saBusy="/abmelden";saZeichnen();
  try{await saCall("/abmelden",{});saData=null;saNicht=true;saRaeume=[];saWahl={modus:null,leistung:null};try{localStorage.removeItem("saPlan");}catch{}toast("Roborock-Zugang gelöscht");}
  catch(e){toast("Nicht gelöscht: "+saFehlerText(e));}
  finally{saBusy="";}
  saZeichnen();
}
// Einrichtung: E-Mail → Code aus der Mail. Die Adresse bleibt nur bis zum Ende der Anmeldung im Speicher der Seite.
function saEinAuf(){
  saEin={schritt:1,email:"",busy:false};
  for(const id of ["sa-mail","sa-code"]){const i=document.getElementById(id);if(i)i.value="";}
  setzT("#sa-ein-err","");saKasten();setTimeout(()=>$("#sa-mail")?.focus(),60);
}
function saEinZu(){
  if(!saEin||saEin.busy)return;
  saEin=null;for(const id of ["sa-mail","sa-code"]){const i=document.getElementById(id);if(i){i.value="";i.blur();}}
  setzT("#sa-ein-err","");saKasten();
}
function saEinZeigen(){
  const f=$("#sa-ein");if(!f)return;
  const auf=!!saEin;if(f.hidden!==!auf)f.hidden=!auf;if(!auf)return;
  const s2=saEin.schritt===2, a=$("#sa-ein-1"), b=$("#sa-ein-2");
  if(a&&a.hidden!==s2)a.hidden=s2;if(b&&b.hidden!==!s2)b.hidden=!s2;
  setzT("#sa-ein-h",s2?"Roborock hat einen Code an die E-Mail-Adresse geschickt (15 Minuten gültig). Code hier eingeben."
    :"E-Mail-Adresse des Roborock-Kontos eingeben – Roborock schickt einen Code per Mail. Der Zugang liegt danach nur beim eigenen Dienst (Cloudflare), nicht auf diesem Gerät; die E-Mail-Adresse wird nicht gespeichert.");
  for(const x of f.querySelectorAll("input,button[type=submit]"))x.disabled=!!saEin.busy;
}
binde("#sa-ein-ab","click",()=>saEinZu());
binde("#sa-ein","submit",async e=>{
  e.preventDefault();if(!saEin||saEin.busy||besuch)return;
  if(saEin.schritt===1){
    const mail=($("#sa-mail")?.value||"").trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)||mail.length>254){setzT("#sa-ein-err","Bitte die E-Mail-Adresse des Roborock-Kontos eingeben");return;}
    saEin.busy=true;saEin.email=mail;setzT("#sa-ein-err","Sende …");saEinZeigen();
    try{const r=await saCall("/login/code",{email:mail});if(saEin){saEin.schritt=2;saEin.bis=Date.now()+(Number.isFinite(r?.gueltig)?Math.min(r.gueltig,900):900)*1000;setzT("#sa-ein-err","");}}
    catch(x){setzT("#sa-ein-err",saFehlerText(x));}
    finally{if(saEin)saEin.busy=false;saEinZeigen();}
    if(saEin?.schritt===2)setTimeout(()=>$("#sa-code")?.focus(),60);else $("#sa-mail")?.focus();
  }else{
    const c=$("#sa-code"), code=(c?.value||"").replace(/\s+/g,"");
    if(!/^\d{4,8}$/.test(code)){setzT("#sa-ein-err","Der Code aus der Mail hat 4 bis 8 Ziffern");return;}
    saEin.busy=true;setzT("#sa-ein-err","Melde an …");saEinZeigen();let fertig=false;
    try{await saCall("/login/anmelden",{email:saEin.email,code});fertig=true;}
    catch(x){
      if(saEin&&(x.status===410||x.status===429&&/neu anfordern/.test(x.message)))saEin.schritt=1;   // Code abgelaufen oder zu oft falsch
      setzT("#sa-ein-err",x.status===400&&x.data?.rest!=null?`Code falsch – noch ${x.data.rest} ${x.data.rest===1?"Versuch":"Versuche"}`:saFehlerText(x));}
    finally{if(saEin)saEin.busy=false;if(c)c.value="";}
    if(fertig){saEinZu();saNicht=false;saMeldung="";toast("Saugroboter verbunden");saZuletzt=0;saLaden();}
    else{saEinZeigen();(saEin?.schritt===2?c:$("#sa-mail"))?.focus();}
  }
});
// Zeitfenster „beide außer Haus“ (wie an den Heizungsdienst) auch an den Saugroboter-Dienst – nur bei laufender Automatik, nur bei
// Änderung bzw. höchstens alle 12 h; kennt der Dienst keinen neueren Plan (z. B. nach neuer Einrichtung), sofort. Kennt er ein
// anderes nächstes Fenster (ein anderes Gerät hat den Plan beim Abmelden oder Ausschalten geleert), höchstens alle 30 min neu –
// wie bei der Heizung, damit sich zwei Geräte mit verschiedenem Stand nicht ständig abwechseln
async function saPlanSenden(fenster){
  if(saPlanLaeuft||besuch||!saZeigen()||!saData?.automatik.an||saAutoT)return;
  const alt=store.get("saPlan",null), jetzt=Date.now();
  const altF=alt&&Array.isArray(alt.f)?alt.f.filter(f=>f&&f.bis>jetzt):null;
  const n=fenster.find(f=>f.von>jetzt)||null, sn=saData.planNaechstes&&saData.planNaechstes.von>jetzt?saData.planNaechstes:null;
  const anders=saFensterK(n)!==saFensterK(sn);
  const gleich=altF&&JSON.stringify(altF)===JSON.stringify(fenster)&&jetzt-alt.t<12*3600e3&&saData.planT!=null&&saData.planT>=alt.t-60e3;
  if(gleich&&(!anders||jetzt-saPlanAbgleich<30*60e3))return;
  if(gleich)saPlanAbgleich=jetzt;
  saPlanLaeuft=true;
  try{const n=await saNachweis();await saCall("/plan",n?{v:1,fenster,n}:{v:1,fenster});store.set("saPlan",{f:fenster,t:Date.now()});saZuletzt=0;setTimeout(saLaden,500);}
  catch(e){console.warn("Saugroboter-Plan:",e&&e.message);}   // nächster Versuch beim nächsten Abgleich der Absenkung
  finally{saPlanLaeuft=false;}
}
// „Wir sind da“: laufendes Fenster auch beim Saugroboter beenden; hat die Automatik ihn gestartet, fährt er zur Station
async function saPlanEnde(){
  if(!saZeigen()||!saData)return;
  try{const d=await saCall("/plan/ende",{});if(d?.station){saBefehlT=Date.now();setTimeout(()=>toast("Der Saugroboter fährt zur Station"),2500);}saZuletzt=0;saLaden();}catch{}
}
// Plan leeren (Automatik aus, Gerät abmelden – dann noch mit dem Passwort, bevor es entfernt wird)
function saPlanLeeren(keepalive){
  const pass=store.get(LICHT_KEY,"");try{localStorage.removeItem("saPlan");}catch{}
  if(!saUrl||!pass||saNicht)return;
  try{fetch(saUrl+"/plan",{method:"POST",keepalive:!!keepalive,cache:"no-store",headers:{"X-Castle-Pass":pass,"X-Castle-Geraet":GERAET,"Content-Type":"application/json"},
    body:JSON.stringify({v:1,fenster:[]})}).catch(()=>{});}catch{}
}
// Beim Abmelden des Geräts: Besuch beim Dienst beenden, solange das Passwort noch da ist (keepalive – die Seite lädt gleich neu)
function saBesuchAus(){
  const pass=store.get(LICHT_KEY,"");if(!saUrl||!pass||saNicht)return;
  try{fetch(saUrl+"/besuch",{method:"POST",keepalive:true,cache:"no-store",headers:{"X-Castle-Pass":pass,"X-Castle-Geraet":GERAET,"Content-Type":"application/json"},
    body:JSON.stringify({an:false})}).catch(()=>{});}catch{}
}
// Besuchsmodus an/aus: die Automatik ruht (der Dienst merkt es sich je Gerät, höchstens 72 h); der Abruf meldet ihn ebenfalls mit
function saBesuch(an){
  if(!saZeigen())return;
  saCall("/besuch",{an}).then(()=>{saZuletzt=0;saLaden();}).catch(()=>{});
  saZeichnen();
}
setTimeout(saLaden,2000);
// jede Minute, solange sichtbar; nachts alle 5 min; nach einem Befehl 2 min lang alle 15 s; nicht eingerichtet alle 30 min
setInterval(()=>{
  if(document.hidden||abgemeldet)return;
  const jetzt=Date.now(), night=nachtAktiv();
  const takt=saNicht?30*60e3:jetzt-saBefehlT<2*60e3?15e3:night?5*60e3:60e3;
  if(jetzt-saZuletzt>=takt-2000)saLaden();
},15000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-saZuletzt>30e3)saLaden();});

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
function loadFerien(){getJSON("data/ferien.json").then(x=>{ferien=(Array.isArray(x?.ferien)?x.ferien:[]).filter(f=>f&&typeof f.von==="string"&&typeof f.bis==="string");if(calData)renderCal();if(seite==="dienst")dienstZeigen();}).catch(()=>{});}
loadFerien();
setInterval(loadCal,60*60000);
setInterval(()=>{if(calData)renderCal();},60000);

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
setInterval(loadPriv,60*60000);
setInterval(()=>{if(privData)renderDuty();},60000);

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
setInterval(wegShow,20000);                       // Wechsel auf „Jetzt losfahren“ und Ende des Fensters
setInterval(()=>{if(!document.hidden)loadWeg();},60000); // außerhalb des Fensters ohne Abfrage
setTimeout(loadWeg,2500);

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
function loadPollen(){getJSON("data/pollen.json").then(x=>{pollen=x;showLuft();}).catch(()=>{});}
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
const ico=(code,day,label)=>`<svg role="img" aria-label="${esc(label||"")}"><use href="#i-${wxIcon(code,day)}"/></svg>`;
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
async function loadWx(){
  clearTimeout(window._wxRetry);   // ein eingeplanter Neuversuch erübrigt sich (Takt oder Rückkehr auf die Seite laden jetzt)
  try{
    const d=await wxAbruf();
    if(!d.current||!d.hourly||!Array.isArray(d.hourly.time)||!Array.isArray(d.hourly.temperature_2m))throw new Error(d.reason||"unvollständige Antwort");
    const h=d.hourly, c=d.current, nowH=String(c.time||"").slice(0,13);
    const iNow=Math.max(0,h.time.findIndex(t=>t.slice(0,13)===nowH));
    const dy=d.daily&&Array.isArray(d.daily.time)&&Array.isArray(d.daily.temperature_2m_max)&&Array.isArray(d.daily.temperature_2m_min)?d.daily:{time:[]};
    wxRoh={d,c,h,iNow};wxDaily=dy;wxOk=Date.now();dsLive("wetter",true);
    wxState={temp:Math.round(c.temperature_2m),code:c.weather_code,day:c.is_day,morgen:dy.time[1]?{max:Math.round(dy.temperature_2m_max[1]),min:Math.round(dy.temperature_2m_min[1]),pp:dy.precipitation_probability_max?.[1]||0}:null};
    sonneMerken();
    const rg=regenHinweis(c,h,iNow), pr=$("#pill-rain");
    if(pr){pr._rg=rg||null;if(rg)setPill(pr,"warn",`${rg.schnee?"Schnee":"Regen"} ab ${rg.zeit} · ${rg.p} %`);regenPille();}
    wxZeigen();showFenster();nightRefresh();
  }catch(e){
    console.warn("Wetter:",e&&e.message);dsLive("wetter",false,e);
    // alte Anzeige zunächst behalten; in 2 Minuten erneut versuchen. Wird sie zu alt, steht das dabei (ab 30 min)
    // bzw. sie verschwindet ganz (ab 3 h) – ein Wetterbericht von gestern hilft nicht.
    const alt=Date.now()-wxOk, pr=$("#pill-rain");
    if(!wxRoh||alt>3*3600e3){wxRoh=null;wxDaily=null;wxState=null;if(pr){pr._rg=null;pr.hidden=true;}wxZeigen();nightRefresh();}
    else if(alt>30*60000){if(pr){pr._rg=null;pr.hidden=true;}wxZeigen();}
    clearTimeout(window._wxRetry);window._wxRetry=setTimeout(loadWx,120000);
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
    h=`${ico(c.weather_code,c.is_day,"")}<b>${t}°</b>${alt?`<small class="wx-alt">Stand ${esc(fmtT(wxOk))}</small>`:""}`;
    lab=`Wetter jetzt: ${w}, ${t} Grad${alt?", Stand "+fmtT(wxOk):""} – antippen für Stunden und 7 Tage`;}
  if(el.hidden!==!h)el.hidden=!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;el.setAttribute("aria-label",lab);el.title=lab.replace(/ – .*$/,"");}
}
// Handy: Wetter jetzt und Wetterhinweis stehen oben in der Mitte (#handy-kopf, über dem Fokus) – neben der Uhr in der rechten
// Spalte kämen sie dort erst unter allem; breiter wieder zurück an die Uhr
const HANDY=matchMedia("(max-width:699px)");
function handyOrt(){
  const k=$("#handy-kopf"), u=$(".uhr-z"), wj=$("#wx-jetzt"), wh=$("#wx-hinweis");if(!k||!u||!wj||!wh)return;
  if(HANDY.matches){if(wj.parentElement!==k)k.append(wj,wh);}
  else if(wj.parentElement===k){u.querySelector(".uhr")?.after(wj);u.after(wh);}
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
  const k1=`<div class="wk wk-jetzt"><div class="wk-gross">${ico(c.weather_code,c.is_day,WMO[c.weather_code]||"")}<b>${Math.round(c.temperature_2m)}°</b><span>${esc(WMO[c.weather_code]||"")}</span></div>`
    +`<small>${esc((satz&&satz!==WMO[c.weather_code]?satz+" · ":"")+"gefühlt "+Math.round(c.apparent_temperature)+"°"+hm)}${wxAltTxt()}</small></div>`;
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
    +reihe("",i=>i===iNow?ico(c.weather_code,c.is_day,WMO[c.weather_code]||""):ico(codeAb(i),h.is_day?.[i],WMO[codeAb(i)]||""))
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
  let kl="wk", w="", u=[];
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
  try{const d=await getJSON("https://air-quality-api.open-meteo.com/v1/air-quality?latitude=48.15&longitude=11.41&current=european_aqi,pm10,pm2_5,nitrogen_dioxide,ozone&timezone=Europe%2FBerlin");
    if(d.current&&Number.isFinite(+d.current.european_aqi)){luft=d.current;luftOk=Date.now();dsLive("luft",true);}else dsLive("luft",false,new Error("unerwartete Antwort"));}catch(e){dsLive("luft",false,e);}
  showLuft();
}
loadLuft();setInterval(()=>{if(!document.hidden)loadLuft();},30*60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-luftOk>30*60000)loadLuft();});   // nach längerer Pause nicht bis zum nächsten Takt warten

/* ---------- Abfahrten ---------- */
let deps=[], depsRoh=[], depsOk=0;
// Fehlt der MVG die Echtzeit einer S4, nimmt die Anzeige den Stand der DB (vom S4-Zähler alle 5 min geholt, höchstens 12 min
// alt): Abfahrt, gestrichen, geänderter Laufweg ohne Marienplatz, Grund. Die MVG bleibt Hauptquelle (ihre Streichung gilt).
let dbJ=null, dbJHol=0;
const LOK=new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin",year:"2-digit",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const lokKey=ms=>{const t=Object.fromEntries(LOK.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return t.year+t.month+t.day+t.hour+t.minute;};   // wie im Zähler: JJMMTTHHMM
function mitDb(d){
  if(d.realtime!==false||d.cancelled||WEST.test(d.destination||"")||!dbJ||!Number.isFinite(dbJ.z)||Date.now()-dbJ.z>12*60000)return d;   // nur Richtung Innenstadt (wie der Zähler)
  const p=d.plannedDepartureTime;if(!Number.isFinite(p))return d;
  const k=lokKey(p);
  if(lokKey(p-3600000)===k||lokKey(p+3600000)===k)return d;   // Herbst: die Uhrzeit gibt es zweimal – nicht zuzuordnen
  const e=dbJ.k&&typeof dbJ.k==="object"?dbJ.k[k]:null;
  if(!e||typeof e!=="object"||e.zwei)return d;   // zwei Fahrten zur selben Minute: unklar, welche die MVG meint
  const x={...d,db:true};let neu=false;
  if(e.aus){x.cancelled=true;neu=true;}
  else if(Number.isFinite(e.d)&&e.d>=0&&e.d<=6*3600000){x.realtimeDepartureTime=p+e.d;x.delayInMinutes=Math.round(e.d/60000);x.realtime=true;neu=true;}
  if(e.kurz&&!e.aus&&typeof e.bis==="string"&&KURZ.test(e.bis.replace(/Berg am Laim/gi,""))){x.dbKurz=true;x.dbBis=e.bis;neu=true;}
  if(!neu)return d;
  if(Array.isArray(e.g)&&e.g.length&&!(Array.isArray(d.infos)&&d.infos.length))x.infos=e.g.slice(0,2).map(m=>({message:String(m)}));
  return x;
}
const mitDbS=d=>{try{return mitDb(d);}catch{return d;}};
// Fahrten ohne Echtzeit liefert die MVG nur bis zur Planzeit. Meldet die DB für so eine Fahrt eine spätere Abfahrt, bleibt
// sie aus dem zuletzt gesehenen Eintrag der MVG stehen, bis sie laut DB abgefahren ist (sonst verschwände gerade die verspätete S4).
const depsMerk=new Map();   // Planzeit -> letzter Eintrag der MVG (nur Richtung Innenstadt, ohne Echtzeit)
function depsNeu(){
  // nur Fahrten Richtung Innenstadt: eine Fahrt nach Westen mit derselben Planminute darf den gemerkten Eintrag nicht löschen
  const now=Date.now(), ost=depsRoh.filter(d=>!WEST.test(d.destination||"")), da=new Set(ost.map(d=>d.plannedDepartureTime));
  for(const d of ost){if(d.realtime===false&&!d.cancelled)depsMerk.set(d.plannedDepartureTime,d);else depsMerk.delete(d.plannedDepartureTime);}
  for(const p of [...depsMerk.keys()])if(p<now-35*60000||p>now+4*3600000)depsMerk.delete(p);
  const nach=[...depsMerk.values()].filter(d=>!da.has(d.plannedDepartureTime)&&d.plannedDepartureTime<=now).map(mitDbS)
    .filter(x=>x.db&&x.realtime&&!x.cancelled&&x.realtimeDepartureTime>now-30000);
  deps=[...depsRoh.map(mitDbS),...nach].sort((a,b)=>depT(a)-depT(b));
}
// Stand der DB inzwischen älter als 12 min (etwa während einer Störung der MVG): beim Zeichnen wieder nur die MVG
function dbVeraltet(){if(dbJ&&!(Date.now()-dbJ.z<=12*60000)&&deps.some(d=>d.db))depsNeu();}
async function dbJetzt(){
  // nur nötig, wenn eine der nächsten S4 Richtung Innenstadt ohne Echtzeit der MVG ist – auch eine, die die MVG nach ihrer Planzeit
  // nicht mehr liefert (depsMerk: die DB kann sie später noch verspätet melden); höchstens alle 2 min
  const brauch=depsMerk.size>0||depsRoh.some(d=>d.realtime===false&&!d.cancelled&&!WEST.test(d.destination)&&depT(d)>Date.now()-30000&&depT(d)<Date.now()+3*3600000);
  if(!brauch||Date.now()-dbJHol<2*60000)return;
  dbJHol=Date.now();
  try{const url=await datenAdresse();if(!url)return;
    const r=await fetchT(`${url}/s4/db`,{cache:"no-store"});if(!r.ok)return;
    const j=await r.json();
    if(j&&typeof j==="object"&&j.k&&typeof j.k==="object"&&!Array.isArray(j.k)){dbJ=j;depsNeu();renderDeps();nightRefresh();}
  }catch{}
}
// Fährt der Zug bis mindestens Marienplatz? Ziele davor heißen: der Zug endet vor der Stammstrecke oder mittendrin
// (so sieht es bei Bauarbeiten und Sperrungen aus, z. B. „Pasing“ statt „Ebersberg“)
const KURZ=/Leienfels|Pasing|\bLaim\b|Hirschgarten|Donnersbergerbr|Hackerbr|Hauptbahnhof|\bHbf\b|Karlsplatz|Stachus|Heimeranplatz/i;
// Oft bleibt das Ziel das ursprüngliche (z. B. „Haar“) und nur ein Hinweis sagt „Fährt nur bis Pasing“ – gleiche Regel wie im Zähler
const kurzHinweis=t=>/\b(nur bis|endet|wendet)\b/i.test(t)&&KURZ.test(String(t).replace(/Berg am Laim/gi,""));
const hinweisKurz=d=>(Array.isArray(d.infos)?d.infos:[]).map(i=>String(i?.message??"")).find(kurzHinweis)||"";
const zielKurz=d=>!/Berg am Laim/i.test(d.destination)&&KURZ.test(d.destination);
const endetVorher=d=>!!d.sev||zielKurz(d)||!!hinweisKurz(d)||!!d.dbKurz;
const kurzEnde=d=>zielKurz(d)?d.destination:hinweisKurz(d)?((hinweisKurz(d).replace(/Berg am Laim/gi,"").match(KURZ)||[d.destination])[0])
  :d.dbKurz&&d.dbBis?d.dbBis:d.destination;   // wo der Zug tatsächlich endet
const depT=d=>d.realtimeDepartureTime||d.plannedDepartureTime;
const depsFrisch=()=>depsOk>0&&Date.now()-depsOk<180000;   // auch eine leere Liste ist ein frischer Stand („Keine S4 in Sicht“)
const stadtZuege=()=>deps.filter(d=>!WEST.test(d.destination)&&depT(d)>Date.now()-30000);
// eindeutige Sperr-Formulierungen in Störungsmeldungen (allgemeine Hinweise wie „Umleitungen möglich“ zählen nicht)
const SPERR=/gesperrt|Sperrung|kein(?:e|en)? (?:S-Bahn-?|Zug)?[Vv]erkehr|[Vv]erkehr (?:ist |wurde )?eingestellt|unterbrochen|nicht befahrbar/i;
// … außer die Meldung sagt selbst, dass die Sperrung vorbei ist
const FREI=/aufgehoben|wieder (?:frei|befahrbar|freigegeben|aufgenommen)|nicht mehr gesperrt|Sperrung(?:en)? (?:ist |sind |wurde |wurden )?beendet/i;
// Hinweis für den Abfahrtskasten: rot, wenn die nächste S4 nicht bis Marienplatz fährt oder die Stammstrecke gesperrt ist;
// gelb, wenn erst spätere Züge vorher enden oder eine Störung auf der Stammstrecke gemeldet ist
function depAlarm(){
  const zuege=depsFrisch()?stadtZuege():[];
  const fahr=zuege.filter(d=>!d.cancelled), erster=fahr[0];
  const wo=d=>d.sev?"Ersatzverkehr statt S-Bahn":`Endstation: ${kurzEnde(d)}`;
  const wann=d=>(dayKey(new Date(depT(d)).toISOString())===berlinDay()?"":fmtD(depT(d))+" ")+fmtT(depT(d));
  if(zuege.length&&zuege.slice(0,3).every(d=>d.cancelled))return {l:"rot",t:"S4 fällt aus",s:"Die nächsten Züge Richtung Innenstadt entfallen."};
  if(erster&&endetVorher(erster)){
    const durch=fahr.find(d=>!endetVorher(d)), alle=!fahr.slice(0,3).some(d=>!endetVorher(d));
    return {l:"rot",t:alle?"S4 fährt nicht bis Marienplatz":"Nächste S4 fährt nicht bis Marienplatz",s:wo(erster)+(durch?` · wieder durchgehend ab ${wann(durch)}`:"")};
  }
  const inc=msgsAkt().filter(m=>isS4(m)&&m.type==="INCIDENT"&&isNow(m)&&stammRelevant(m));
  const zu=inc.find(m=>SPERR.test(plain(m))&&!FREI.test(plain(m)));
  if(zu)return {l:"rot",t:"Stammstrecke gesperrt",s:zu.title};
  const spaeter=fahr.slice(0,3).find(d=>endetVorher(d));
  if(spaeter)return {l:"gelb",t:`Ab ${wann(spaeter)} nicht mehr bis Marienplatz`,s:wo(spaeter)};
  if(inc.length)return {l:"gelb",t:"Störung auf der Stammstrecke",s:inc[0].title};
  return null;
}
// Pünktlichkeit neben der Überschrift und Hinweis/rote Markierung des Kastens
function showDepStatus(){
  const p=$("#dep-punkt"), z=depsFrisch()?stadtZuege().slice(0,6):[];
  if(p)p.hidden=!z.length;
  if(p&&z.length){
    const cx=z.filter(d=>d.cancelled).length, late=Math.max(0,...z.map(d=>d.cancelled?0:d.delayInMinutes||0));
    const echt=z.some(d=>d.realtime&&!d.cancelled);   // liefert die MVG gerade Echtzeitdaten? Sonst wäre „pünktlich“ nur geraten
    p.className="punkt "+(cx?"bad":late>=5?"warn":echt?"ok":"");
    const nurDb=echt&&!z.some(d=>d.realtime&&!d.cancelled&&!d.db);   // Echtzeit gerade nur von der DB
    p.lastElementChild.textContent=cx?`${cx} ${cx===1?"Ausfall":"Ausfälle"}${late>=3?` · bis +${late} min`:""}`:late>=3?`bis +${late} min`:echt?(nurDb?"pünktlich · DB":"pünktlich"):"laut Fahrplan";
  }
  // Hinweis oben im Kasten: Stammstrecke/Endstation (depAlarm), sonst dieselbe Störung, die die Übersicht meldet (s4Stoerung:
  // Meldung zur S4 auf dem Abschnitt, Ausfälle, große Verspätungen) – wer auf „S4 gestört“ tippt, sieht sie hier wieder
  let a=depAlarm();const el=$("#dep-alarm");
  if(!a){const st=s4Stoerung(depsFrisch()?stadtZuege():[],msgsAkt(),null);
    if(st)a={l:st.meldung||st.aus?"rot":"gelb",t:st.meldung?"Störung: "+st.grund:st.grund,s:st.text!==st.grund?st.text:""};}
  document.querySelector(".board-deps")?.classList.toggle("alarm",a?.l==="rot");
  if(p&&a?.l==="rot")p.classList.remove("ok");   // roter Hinweis darunter: „pünktlich“ bleibt stehen, aber nicht grün
  if(el){el.hidden=!a;
    if(a){el.className="dep-alarm"+(a.l==="gelb"?" gelb":"");el.innerHTML=`<span>${esc(a.t)}${a.s?`<small>${esc(a.s)}</small>`:""}</span>`;}}
  if(uebBereit)uebersichtZeigen();   // Fokus und Zeitleiste der Übersicht zeigen dieselben Züge und Hinweise
}
async function loadDeps(){
  try{
    // nur vollständige Einträge (Linie und Abfahrtszeit) – ein lückenhafter Eintrag stünde sonst als „NaN min“ da
    const roh=await getJSON(`${MVG}/departures?globalId=${AUBING}&limit=40&transportTypes=SBAHN`);
    if(!Array.isArray(roh))throw new Error("unerwartete Antwort");
    depsRoh=roh.filter(d=>d&&d.label==="S4"&&Number.isFinite(d.realtimeDepartureTime||d.plannedDepartureTime))
      .map(d=>({...d,destination:String(d.destination??""),infos:(Array.isArray(d.infos)?d.infos:[]).filter(i=>i&&typeof i==="object")}));
    depsNeu();
    depsOk=Date.now();dsLive("abfahrten",true);
    nightRefresh();
    renderDeps();
    dbJetzt();busPruefen();   // gestört: Bus-Alternative holen
    setzT("#dep-stamp","Stand "+fmtT(Date.now())+" · aktualisiert alle 30 s");
  }catch(e){
    dsLive("abfahrten",false,e);
    // kurzer Aussetzer: die letzten Abfahrten (höchstens 3 min alt) weiter anzeigen, abgefahrene Züge ausblenden
    // (lässt sich der letzte Stand nicht zeichnen, etwa wegen einer unerwarteten Form der Antwort: lieber die klare Meldung als ein stehengebliebener Stand)
    let alt=false;
    if(deps.length&&Date.now()-depsOk<180000){try{renderDeps(true);alt=true;setzT("#dep-stamp","Stand "+fmtT(depsOk)+" · Verbindung gestört, neuer Versuch läuft");}catch{}}
    if(!alt){depsFehler=errTxt(e);const box=$("#deps");if(box)box.innerHTML=`<div class="empty">Abfahrten gerade nicht abrufbar (${esc(depsFehler)}). Neuer Versuch in 30 s.</div>`;showDepStatus();
      setzT("#dep-stamp",(depsOk?"Stand "+fmtT(depsOk)+" · ":"")+"Verbindung gestört");}
  }
}
let depsFehler="";   // letzter Abruffehler (für den Fokus der Übersicht)
const DEP_N=4;   // so viele Fahrten Richtung Innenstadt zeigt die Seite „S4“
function renderDeps(alt){
  dbVeraltet();
  const now=Date.now(), box=$("#deps");if(!box){showDepStatus();return;}
  if(!alt)depsFehler="";
  const list=stadtZuege().slice(0,DEP_N);   // wie Kopf und Übersicht: ab 30 s nach der Abfahrt nicht mehr
  box.innerHTML=list.length?list.map(d=>{
    const t=d.realtimeDepartureTime||d.plannedDepartureTime;
    const m=Math.max(0,Math.round((t-now)/60000));
    const q=d.db?" · DB":"";   // Zeit von der Deutschen Bahn (die MVG hat keine Echtzeit)
    const delay=d.delayInMinutes>0?`<small class="late">+${Math.round(d.delayInMinutes)} · plan ${fmtT(d.plannedDepartureTime)}${q}</small>`:`<small>${fmtT(t)}${q}</small>`;
    const info=[...(d.infos||[]).map(i=>i.message),d.sev?"Ersatzverkehr":""].filter(Boolean).join(" · ");
    const kurz=endetVorher(d)&&!d.cancelled;   // endet vor Marienplatz: Zeile rot markieren
    const sub=[d.db&&d.cancelled?"gestrichen laut DB":"",kurz&&!d.sev?(d.dbKurz&&!zielKurz(d)&&!hinweisKurz(d)?`laut DB nur bis ${d.dbBis}`:"nicht bis Marienplatz"):"",info,!info&&d.platform?"Gl. "+d.platform:""].filter(Boolean).join(" · ");
    return `<div class="dep ${kurz?"kurz":""}"><span><span class="line ${/^[A-Z_]+$/.test(d.transportType)?d.transportType:""} l-${esc(d.label)}">${esc(d.label)}</span></span>
      <span class="dest">${esc(d.destination)}<small>${esc(sub)}</small></span>
      <span class="min ${d.cancelled?"cxl":d.delayInMinutes>0?"late":""}">${d.cancelled?"fällt aus":m===0?"jetzt":m+'<span class="mu"> min</span>'}${d.cancelled?`<small>${fmtT(d.plannedDepartureTime||t)}${q}</small>`:delay}</span></div>`;   // „min“ eigens: klein neben der großen Zahl · Ausfall: welche Fahrt (Planzeit)
  }).join(""):`<div class="empty">Keine Abfahrten in dieser Auswahl.</div>`;
  showDepStatus();
}
loadDeps();
let depTick=0;
setInterval(()=>{depTick++;const night=nachtAktiv();if(!document.hidden&&(!night||depTick%4===0))loadDeps();},30000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadDeps();});

/* ---------- Störungen ---------- */
let msgs=[], msgFilter={now:!!store.get("msgFilter",{}).now};
const isS4=m=>(m.lines||[]).some(l=>l.label==="S4");
// S4-Abschnitt Aubing–Marienplatz vs. Außenäste
const SEG=/Aubing|Leienfelsstra|Pasing|Laim|Hirschgarten|Donnersbergerbr|Hackerbr|Hauptbahnhof|Karlsplatz|Stachus|Marienplatz|Stammstrecke|Westkreuz/i;
const OUTER=/Puchheim|Eichenau|F[üu]rstenfeldbruck|Buchenau|Sch[öo]ngeising|Grafrath|T[üu]rkenfeld|Geltendorf|Isartor|Rosenheimer Platz|Ostbahnhof|Leuchtenbergring|Berg am Laim|Trudering|Gronsdorf|Haar|Vaterstetten|Baldham|Zorneding|Eglharting|Kirchseeon|Grafing|Ebersberg/i;
const plain=m=>m.title+" "+String(m.description||"").replace(/<[^<>]+>/g," ");
// „Berg am Laim“ und „Neuaubing“ enthalten die Namen „Laim“ bzw. „Aubing“, liegen aber nicht auf dem Abschnitt
const ohneOst=s=>String(s).replace(/Berg am Laim|Neuaubing/gi," ");
// betrifft Aubing–Marienplatz: Station im Abschnitt genannt, oder Störung ohne Ortsangabe
const onSeg=m=>SEG.test(ohneOst(plain(m)))||(m.type==="INCIDENT"&&!OUTER.test(plain(m)));
const isU=m=>(m.lines||[]).some(l=>l.transportType==="UBAHN");
const isNow=m=>{const n=Date.now();const d=m.incidentDurations?.length?m.incidentDurations:[{from:m.validFrom,to:m.validTo}];return d.some(x=>x.from<=n&&n<=(x.to||Infinity));};
const lineSet=m=>[...new Set((m.lines||[]).map(l=>l.label))];
const types=m=>new Set((m.lines||[]).map(l=>l.transportType));
function stammRelevant(m){
  if(!types(m).has("SBAHN"))return false;
  const sLines=lineSet(m).filter(l=>/^S\d/.test(l));
  return STAMM.test(ohneOst(m.title))||(sLines.length>=4&&m.type==="INCIDENT");
}
// kurzer Zeitraum für die einzeilige Liste, z. B. „13.–16.11.“, „bis 30.06.28“
function kurzZeitraum(sp,now){
  if(!sp?.from)return "";
  // Tag/Monat/Jahr in München (nicht in der Zeitzone des Geräts)
  const tz=ms=>new Date(ms).toLocaleDateString("sv-SE",{timeZone:"Europe/Berlin"}), y=+tz(Date.now()).slice(0,4);
  const p=ms=>{const t=tz(ms);return {d:t.slice(8,10),m:t.slice(5,7),y:+t.slice(0,4)};};
  const a=p(sp.from), b=sp.to?p(sp.to):null, yy=x=>x.y!==y?String(x.y).slice(2):"";
  const ds=x=>`${x.d}.${x.m}.${yy(x)}`;
  if(!b)return ds(a);
  if(now)return "bis "+ds(b);
  if(a.d===b.d&&a.m===b.m&&a.y===b.y)return ds(a);
  if(a.m===b.m&&a.y===b.y)return `${a.d}.–${ds(b)}`;
  return `${ds(a)}–${ds(b)}`;
}
function msgHTML(m,offen){
  const now=isNow(m);
  const span=(m.incidentDurations?.[0])||{from:m.validFrom,to:m.validTo};
  const when=span.to?`${fmtD(span.from)} ${fmtT(span.from)} – ${fmtD(span.to)} ${fmtT(span.to)}`:"";
  const links=(m.links||[]).map(l=>`<a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">${esc(l.text)}</a>`).join(" · ");
  return `<details class="msg" data-k="${esc(m.title)}"${offen&&offen.has(m.title)?" open":""}><summary><span class="mtags">${now?'<span class="tag now">jetzt</span>':'<span class="tag plan">geplant</span>'}${isU(m)?[...new Set(m.lines.filter(l=>l.transportType==="UBAHN").map(l=>l.label))].map(l=>`<span class="tag">${esc(l)}</span>`).join(""):stammRelevant(m)?'<span class="tag">Stamm</span>':""}</span><span class="mwhen">${esc(kurzZeitraum(span,now))}</span><span class="mt">${esc(m.title)}</span></summary>
    <div class="body"><div class="muted">${esc(when)}</div>${sauber(m.description)}${links?`<p>${links}</p>`:""}</div></details>`;
}
let msgsOk=0, msgsPlan=[], msgsPlanOk=0, msgsPlanVers=0;
// Meldungen für Hinweise und Störungslage: nach 10 min ohne Abruf zählen sie nicht mehr (die Liste zeigt sie weiter)
const msgsAkt=()=>Date.now()-msgsOk<10*60000?msgs:[];
// lückenhafte Einträge auslassen bzw. auffüllen, damit eine einzelne kaputte Meldung nicht alle anderen verschluckt
const nurObj=a=>Array.isArray(a)?a.filter(x=>x&&typeof x==="object"):[];
const msgNorm=a=>a.filter(m=>m&&typeof m==="object").map(m=>({...m,title:String(m.title??""),description:String(m.description??""),lines:nurObj(m.lines),incidentDurations:nurObj(m.incidentDurations),links:nurObj(m.links)}));
// Die volle Liste der MVG ist rund 260 KB groß (ungepackt) und fast nur fremde Linien: Laufende Störungen (für den Hinweis im
// Abfahrtskasten und die U-Bahn-Liste) filtert die MVG selbst (wenige KB) und kommen weiter alle 2 min; geplante Änderungen
// (SCHEDULE_CHANGE, Tage vorher veröffentlicht) holt die Seite nur alle 30 min mit der vollen Liste – nach einem Fehlschlag frühestens
// 10 min später erneut, und erst nach den laufenden Störungen (die große Liste hält diese sonst bis zu 20 s auf). Abgelaufene
// geplante Meldungen fallen beim Zusammenführen weg.
const msgOffen=m=>{const n=Date.now(), d=m.incidentDurations.length?m.incidentDurations:[{to:m.validTo}];return d.some(x=>!x.to||x.to>=n);};
async function loadMsgs(){
  try{
    const neu=await getJSON(`${MVG}/messages?messageTypes=INCIDENT`);if(!Array.isArray(neu))throw new Error("unerwartete Antwort");
    const inc=msgNorm(neu).filter(m=>m.type==="INCIDENT");   // falls die MVG den Filter einmal nicht beachtet: nichts doppelt
    msgs=[...inc,...msgsPlan.filter(msgOffen)];msgsOk=Date.now();dsLive("meldungen",true);renderMsgs();
    const jetzt=Date.now();
    if(jetzt-msgsPlanOk>=29*60000&&jetzt-msgsPlanVers>=10*60000){msgsPlanVers=jetzt;
      try{const alle=await getJSON(`${MVG}/messages`);
        if(Array.isArray(alle)){msgsPlan=msgNorm(alle).filter(m=>m.type!=="INCIDENT");msgsPlanOk=Date.now();msgs=[...inc,...msgsPlan.filter(msgOffen)];renderMsgs();}}catch{}}
  }
  catch(e){
    dsLive("meldungen",false,e);
    // Aussetzer: vorhandene Meldungen stehen lassen; nach 10 min ohne Daten zählen sie nicht mehr für den Hinweis im Abfahrtskasten
    if(!msgs.length){for(const el of [$("#msgs"),$("#umsgs")])if(el)el.innerHTML=`<div class="empty">Störungsmeldungen nicht abrufbar (${esc(errTxt(e))}).</div>`;msgsHtml="";}
    showDepStatus();
  }
}
// Meldungstexte der MVG enthalten HTML. Übernommen werden nur ausdrücklich erlaubte Bausteine (Positivliste), neu aufgebaut
// ohne jedes Attribut außer geprüften http(s)-Links; alles andere wird zu reinem Text bzw. entfällt.
const SAN_OK=new Set(["A","B","STRONG","I","EM","U","P","BR","UL","OL","LI","DIV","SPAN","H3","H4","H5","H6","SMALL","SUB","SUP","TABLE","THEAD","TBODY","TR","TD","TH"]);
const SAN_WEG=new Set(["SCRIPT","STYLE","TEMPLATE","NOSCRIPT","IFRAME","OBJECT","EMBED","TITLE","TEXTAREA","SELECT","HEAD"]);
function sanKopie(src,dst){for(const n of src.childNodes){
  if(n.nodeType===3){dst.appendChild(document.createTextNode(n.data));continue;}
  if(n.nodeType!==1||n.namespaceURI!=="http://www.w3.org/1999/xhtml"||SAN_WEG.has(n.tagName))continue;
  if(!SAN_OK.has(n.tagName)){sanKopie(n,dst);continue;}
  const e=document.createElement(n.tagName);
  if(n.tagName==="A"){const h=n.getAttribute("href")||"";if(/^https?:\/\//i.test(h)){e.setAttribute("href",h);e.setAttribute("target","_blank");e.setAttribute("rel","noopener noreferrer");}}
  sanKopie(n,e);dst.appendChild(e);}}
function sanitize(html){const t=document.createElement("template");t.innerHTML=String(html??"");const out=document.createElement("div");sanKopie(t.content,out);return out.innerHTML;}
// bereinigt wird nur, was auch angezeigt wird (etwa zehn von über zweihundert Meldungen), und je Text nur einmal
const sauberMerk=new Map();
function sauber(html){const h=String(html??"");let c=sauberMerk.get(h);if(c==null){if(sauberMerk.size>300)sauberMerk.clear();c=sanitize(h);sauberMerk.set(h,c);}return c;}
function renderMsgs(){
  document.querySelectorAll("#msg-filter .chip").forEach(b=>b.setAttribute("aria-pressed",!!msgFilter[b.dataset.t]));
  showDepStatus();   // Störung auf der Stammstrecke erscheint als Hinweis im Abfahrtskasten
  try{busPruefen();}catch{}   // Meldung zur S4: Bus-Alternative
  // Liste
  const seen=new Set();
  const list=msgs.filter(m=>{
    if(!isS4(m)||!onSeg(m))return false;
    if(msgFilter.now&&!isNow(m))return false;
    const key=m.title;if(seen.has(key))return false;seen.add(key);   // Doppelte erst nach dem Filtern entfernen
    return true;
  });
  const st0=m=>(m.incidentDurations?.[0]?.from)||m.validFrom;
  list.sort((a,b)=>(isNow(b)-isNow(a))||(st0(a)-st0(b)));
  // U-Bahn: nur laufende Störungen (Liveticker), keine geplanten Baustellen
  const useen=new Set();
  const ul=msgs.filter(m=>isU(m)&&m.type==="INCIDENT"&&isNow(m)&&!useen.has(m.title)&&useen.add(m.title))
    .sort((a,b)=>b.publication-a.publication);
  // unverändert? Dann nichts anfassen (sonst klappt eine gerade gelesene Meldung alle 2 min zu); aufgeklappte bleiben offen
  const sg=m=>m.title+isNow(m)+(m.description||"")+((m.incidentDurations?.[0]?.to)||m.validTo||"");
  const sig=list.map(sg).join("|")+"#"+ul.map(sg).join("|")+"#"+!!msgFilter.now;
  const mb=$("#msgs"), ub=$("#umsgs");
  if(sig===msgsHtml||!mb||!ub)return;
  msgsHtml=sig;
  const offen=new Set([...document.querySelectorAll("#msgs details[open],#umsgs details[open]")].map(d=>d.dataset.k));
  mb.className="";
  mb.innerHTML=list.length?`<p class="muted" style="margin:0 0 6px">${list.length===1?"1 Meldung":list.length+" Meldungen"} zwischen Aubing und Marienplatz · antippen für Details</p>`+list.map(m=>msgHTML(m,offen)).join(""):'<div class="empty">Keine Meldungen zwischen Aubing und Marienplatz.</div>';
  ub.className="";
  ub.innerHTML=ul.length?ul.map(m=>msgHTML(m,offen)).join(""):'<div class="empty">Keine aktuellen U-Bahn-Störungen.</div>';
}
let msgsHtml="";
document.querySelectorAll("#msg-filter .chip").forEach(b=>b.onclick=()=>{msgFilter[b.dataset.t]=!msgFilter[b.dataset.t];store.set("msgFilter",msgFilter);renderMsgs();});
loadMsgs();let msgTick=0;
setInterval(()=>{msgTick++;const night=nachtAktiv();if(!document.hidden&&(!night||msgTick%4===0))loadMsgs();},120000);

/* ---------- Merkliste ---------- */
let keywords=[store.get("keywords",["Harry Potter"])].flat().filter(k=>typeof k==="string"&&k).slice(0,50);
// Merkliste als ein Suchmuster; nur neu gebaut, wenn sich die Stichwörter ändern (die Übersicht fragt alle 10 s)
let kwReM=null, kwReK=null;
const kwRe=()=>{const k=keywords.join("\u0000");if(k!==kwReK){kwReK=k;kwReM=keywords.length?new RegExp(keywords.map(k=>k.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|"),"i"):null;}return kwReM;};
function renderKw(){
  if(!$("#kw-list")){renderHits();return;}
  $("#kw-list").innerHTML=keywords.map((k,i)=>`<span class="chip kw" aria-pressed="true">${esc(k)}<button type="button" data-i="${i}" aria-label="${esc(k)} entfernen">×</button></span>`).join("")||'<span class="empty">Noch keine Stichwörter.</span>';
  $("#kw-list").querySelectorAll("button").forEach(b=>b.onclick=()=>{keywords.splice(+b.dataset.i,1);store.set("keywords",keywords);renderKw();renderFilms();renderKev();});
  renderHits();
}
binde("#kw-form","submit",e=>{e.preventDefault();const v=$("#kw-input").value.trim();if(v&&!keywords.includes(v)){keywords.push(v);store.set("keywords",keywords);}$("#kw-input").value="";renderKw();renderFilms();renderKev();});
// Datumsfeld links: Tag und darunter Monat (oder Wochentag)
const MON=["Jan","Feb","Mär","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Dez"], PWT=["So","Mo","Di","Mi","Do","Fr","Sa"];
const pWt=d=>PWT[new Date(d+"T12:00:00Z").getUTCDay()];
const pDatum=(d,unten)=>d?`<div class="date"><b>${+d.slice(8,10)}</b><span>${unten==="wt"?pWt(d):MON[+d.slice(5,7)-1]}</span></div>`:'<div class="date"><span>offen</span></div>';
function renderHits(){
  const re=kwRe();const hits=[];
  if(re){
    // Kino-Events und Bergson: je Titel ein Treffer (der nächste Termin, dazu „+N weitere Termine“)
    const g=new Map(), ab=berlinDay();
    for(const x of progTermine())if(x.tag>=ab&&re.test(x.titel)&&(!x.t||x.t>Date.now()-30*60e3)){const k=x.q+"|"+x.titel;if(!g.has(k))g.set(k,{x});}
    for(const {x} of [...g.values()].sort((a,b)=>a.x.tag<b.x.tag?-1:a.x.tag>b.x.tag?1:(a.x.t||0)-(b.x.t||0))){
      const tage=new Set(progTermine().filter(y=>y.q===x.q&&y.titel===x.titel&&y.tag>=x.tag).map(y=>y.tag)).size;
      hits.push(`<div class="pz hit">${pDatum(x.tag)}<div><a href="#freizeit" data-c="${x.q}" data-m="${esc(x.tag.slice(0,7))}">${esc(x.titel)}</a><div class="muted">${esc([x.ort,x.t?fmtT(x.t):"",tage>1?`+${tage-1} ${tage===2?"weiterer Tag":"weitere Tage"}`:""].filter(Boolean).join(" · "))}</div></div></div>`);}
    // Filme, deren Vorstellungen alle vor heute liegen (Reserve über Mitternacht), sind keine Treffer mehr
    const heute=dayKey(new Date().toISOString());
    Object.entries(cinemaCache).forEach(([id,c])=>{const laeuft=new Map();c.showtimes.forEach(s=>{const k=String(s.movie?.id);laeuft.set(k,laeuft.get(k)||dayKey(s.showtime)>=heute);});
      c.movies.filter(m=>laeuft.get(String(m.id))!==false&&re.test(m.title)).forEach(m=>hits.push(`<div class="pz hit"><div class="date"><b>🎬</b></div><div><a href="#freizeit" data-c="${esc(id)}">${esc(m.title)}</a><div class="muted">${esc(c.name)}</div></div></div>`));});
  }
  const kh=$("#kw-hits");
  if(kh){const h=hits.length?hits.join(""):(re?'<div class="empty">Aktuell keine Treffer. Die Liste wird mehrmals täglich aktualisiert.</div>':"");
    if(kh._html!==h){kh.innerHTML=h;kh._html=h;kh.querySelectorAll("a[data-c]").forEach(a=>a.onclick=()=>kinoWahl(a.dataset.c,a.dataset.m));}}
  // Anzahl der Treffer als Zahl am Symbol „Freizeit“ in der Leiste (die heutigen stehen in der Zeitleiste der Übersicht)
  const nf=$("#nav-freizeit");if(nf){const n=hits.length?(hits.length>99?"99+":String(hits.length)):"";
    if((nf.dataset.n||"")!==n){if(n)nf.dataset.n=n;else delete nf.dataset.n;}
    const al=n?`Freizeit – ${n} Treffer der Merkliste`:"Freizeit";if(nf.getAttribute("aria-label")!==al)nf.setAttribute("aria-label",al);}
}

/* ---------- Programm: Kino-Events (Mathäser) und Bergson – im Kino-Kasten als eigene Chips neben den Kinos ----------
   data/programm.json aus scripts/fetch_programm.py: {stand, quellen {kinoevents|bergson: {ok}}, kinoevents [{titel, ort, url,
   termine [{tag, zeiten}]}], bergson [{titel, unter, tag, von, bis, ort, rubriken, url, karten, hinweis}]}. Kino-Events stehen als
   Liste (je Event die nächsten Spieltage), das Bergson nach Monaten (Chips statt der Spieltage: die nächsten fünf und „Später“)
   und darin nach Tagen. */
const PROG={kinoevents:"Kino-Events",bergson:"Bergson"};
const PROG_SEITE={kinoevents:["https://www.mathaeser.de/mm/events","mathaeser.de"],bergson:["https://bergson.com/programm","bergson.com"]};
let programm=null, progFehler="", progMonat=null, progListe=null;
const pTag=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v), pZeit=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v), pTxt=v=>typeof v==="string"?v:"";
const bgOrt=o=>!o?"Bergson":/bergson/i.test(o)?o:"Bergson · "+o;
async function loadProgramm(){
  try{const d=await getJSON("data/programm.json");if(!d||typeof d!=="object"||!Array.isArray(d.kinoevents)||!Array.isArray(d.bergson))throw new Error("unerwartete Antwort");
    programm={stand:Date.parse(d.stand),quellen:d.quellen&&typeof d.quellen==="object"?d.quellen:{},
      kinoevents:d.kinoevents.filter(e=>e&&typeof e.titel==="string"&&e.titel).map(e=>({titel:e.titel,ort:pTxt(e.ort)||"Mathäser Filmpalast",url:pTxt(e.url),
        termine:(Array.isArray(e.termine)?e.termine:[]).filter(t=>t&&pTag(t.tag)).map(t=>({tag:t.tag,zeiten:(Array.isArray(t.zeiten)?t.zeiten:[]).filter(pZeit)}))})),
      bergson:d.bergson.filter(e=>e&&typeof e.titel==="string"&&e.titel&&pTag(e.tag)).map(e=>({titel:e.titel,unter:pTxt(e.unter),tag:e.tag,von:pZeit(e.von)?e.von:"",bis:pZeit(e.bis)?e.bis:"",
        ort:pTxt(e.ort),rubriken:(Array.isArray(e.rubriken)?e.rubriken:[]).filter(r=>typeof r==="string"&&r),url:pTxt(e.url),karten:pTxt(e.karten),hinweis:pTxt(e.hinweis)}))};
    progFehler="";progListe=null;
  }catch(e){progFehler=errTxt(e);}   // ein älteres Programm bleibt stehen
  renderHits();if(PROG[cinema])renderFilms();
}
// alle Termine einzeln: {q, titel, tag, t (Beginn, ms oder null), ende (ms oder null), ort} – Grundlage für Merkliste und Übersicht
function progTermine(){
  if(!programm)return [];
  if(progListe)return progListe;
  const out=[];
  for(const e of programm.kinoevents)for(const t of e.termine)(t.zeiten.length?t.zeiten:[""]).forEach(z=>out.push({q:"kinoevents",titel:e.titel,tag:t.tag,t:z?berlinMs(t.tag,z):null,ende:null,ort:e.ort}));
  for(const e of programm.bergson){const t=e.von?berlinMs(e.tag,e.von):null;let ende=e.bis?berlinMs(e.tag,e.bis):null;if(t&&ende&&ende<=t)ende+=864e5;   // bis nach Mitternacht
    out.push({q:"bergson",titel:e.titel,tag:e.tag,t,ende,ort:bgOrt(e.ort)});}
  return progListe=out;
}
const monatName=m=>m==="spaeter"?"Später":new Date(m+"-15T12:00:00Z").toLocaleDateString("de-DE",{month:"long",timeZone:"UTC"});   // ohne Jahr: es sind nur die nächsten fünf
const tagKz=d=>`${pWt(d)} ${d.slice(8,10)}.${d.slice(5,7)}.`;   // „Sa 12.12.“
// Zeiten eines Spieltags kurz: „19:00“, „19:00, 21:30“ oder „ab 10:00 (41×)“
const zeitenKz=z=>!z.length?"":z.length<=3?z.join(", "):`ab ${z[0]} (${z.length}×)`;
function bgHinweis(h){if(!h)return "";if(/ausverkauft/i.test(h))return ' <span class="tag now">ausverkauft</span>';
  return ` <span class="tag plan">${esc(/wenige/i.test(h)?"wenige Tickets":h.slice(0,30))}</span>`;}
function renderProgramm(){
  const f=$("#films"), dp=$("#day-pick");if(!f||!dp)return;
  if(!programm){dp.innerHTML="";f.innerHTML=progFehler?`<div class="empty">Programm nicht abrufbar (${esc(progFehler)}).</div>`:'<div class="empty">Lade Programm…</div>';return;}
  const heute=berlinDay(), jetzt=Date.now(), re=kwRe(), hit=t=>re&&re.test(t)?" hit":"", [url,txt]=PROG_SEITE[cinema];
  const alt=!Number.isFinite(programm.stand)||jetzt-programm.stand>26*3600e3;   // länger als einen Tag nicht abgeglichen
  const stand=[Number.isFinite(programm.stand)?"Stand "+new Date(programm.stand).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"}):"",
    alt?"veraltet":"",programm.quellen[cinema]?.ok===false?"Quelle gerade gestört":"",progFehler?"nicht neu geladen":""].filter(Boolean).join(" · ");
  const kopf=`<p class="muted kino-hinweis prog-stand${alt?" alt":""}">Programm laut <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(txt)}</a>${stand?" · "+esc(stand):""}</p>`;
  let zeilen=[];
  if(cinema==="kinoevents"){
    dp.innerHTML="";
    zeilen=programm.kinoevents.map(e=>({e,t:e.termine.filter(x=>x.tag>=heute)})).filter(x=>x.t.length||!x.e.termine.length).map(({e,t})=>
      `<div class="pz${hit(e.titel)}">${pDatum(t[0]?.tag)}<div style="min-width:0"><a href="${esc(safeUrl(e.url))}" target="_blank" rel="noopener noreferrer">${esc(e.titel)}</a>
      <div class="muted">${esc(t.length?t.slice(0,4).map(x=>[tagKz(x.tag),zeitenKz(x.zeiten)].filter(Boolean).join(" ")).join(" · ")+(t.length>5?` · +${t.length-4} weitere Tage`:t.length===5?" · +1 weiterer Tag":""):"Termine beim Kino")}</div></div></div>`);
  }else{
    const l=programm.bergson.filter(e=>e.tag>=heute), alle=[...new Set(l.map(e=>e.tag.slice(0,7)))].sort();
    const monate=alle.length>5?[...alle.slice(0,5),"spaeter"]:alle, gruppe=m=>alle.indexOf(m)>=5?"spaeter":m;
    if(progMonat&&progMonat!=="spaeter")progMonat=gruppe(progMonat);   // Sprung aus der Merkliste in einen späteren Monat
    if(!monate.includes(progMonat))progMonat=monate[0]||null;
    dp.innerHTML=monate.map(m=>`<button class="chip" data-m="${m}" aria-pressed="${m===progMonat}">${esc(monatName(m))}</button>`).join("");
    dp.querySelectorAll(".chip").forEach(b=>b.onclick=()=>{progMonat=b.dataset.m;renderProgramm();});
    let vor=null;
    zeilen=l.filter(e=>gruppe(e.tag.slice(0,7))===progMonat).map(e=>{
      const neu=e.tag!==vor;vor=e.tag;
      const t=e.von?berlinMs(e.tag,e.von):null;let ende=e.bis?berlinMs(e.tag,e.bis):null;if(t&&ende&&ende<=t)ende+=864e5;
      const vorbei=(ende??(t!=null?t+2*3600e3:Infinity))<jetzt;
      return `<div class="pz${hit(e.titel)}${neu?"":" gleich"}${vorbei?" past":""}">${neu?pDatum(e.tag,progMonat==="spaeter"?"":"wt"):'<div class="date"></div>'}<div style="min-width:0"><a href="${esc(safeUrl(e.url||e.karten))}" target="_blank" rel="noopener noreferrer">${esc(e.titel)}</a>${bgHinweis(e.hinweis)}
      ${e.unter?`<div class="pz-u">${esc(e.unter)}</div>`:""}<div class="muted">${esc([e.von?(e.bis?e.von+"–"+e.bis:e.von+" Uhr"):"",e.ort,e.rubriken.join(", ")].filter(Boolean).join(" · "))}</div></div></div>`;});
  }
  f.innerHTML=kopf+(zeilen.length?`<div class="prog">${zeilen.join("")}</div>`:'<div class="empty">Keine kommenden Termine.</div>');
}

/* ---------- Neu im Kino: Filmstarts der letzten 7 und nächsten 21 Tage aus beiden Kinos ---------- */
function renderKev(){
  if(!$("#kev"))return;
  const re=kwRe(), hit=t=>re&&re.test(t)?"hit":"";
  const now=Date.now(), films=Object.create(null);   // ohne Grundobjekt: eine Kennung wie "constructor" trifft nichts Eingebautes
  Object.entries(cinemaCache).forEach(([id,c])=>c.movies.forEach(m=>{
    const r=Date.parse(m.release_date);
    if(!(r>now-7*864e5&&r<now+21*864e5))return;
    const f=(films[m.id]??={m,where:new Set(),ids:new Set()});f.where.add(c.name.replace(/ Filmpalast| Germering/,""));f.ids.add(id);
  }));
  // gerade gestartete und unmittelbar bevorstehende Filme zuerst (statt: der fernste Starttermin zuerst)
  const nah=x=>Math.abs(Date.parse(x.m.release_date)-now);
  const fl=Object.values(films).sort((a,b)=>nah(a)-nah(b)).slice(0,6);
  const fdate=iso=>{const r=Date.parse(iso);return r>now?"Start "+new Date(r).toLocaleDateString("de-DE",{timeZone:"Europe/Berlin",day:"2-digit",month:"2-digit"}):"seit "+new Date(r).toLocaleDateString("de-DE",{timeZone:"Europe/Berlin",weekday:"short",day:"2-digit",month:"2-digit"});};
  const loaded=Object.keys(cinemaCache).length;
  const kv=$("#kev"), kh=`<h3>Neu im Kino</h3>`+(fl.length?fl.map(({m,where,ids})=>`<a class="kev-item film-n ${hit(m.title)}" href="#freizeit" data-c="${esc(ids.has(cinema)?cinema:[...ids][0])}">${/^https:\/\//i.test(m.media?.poster_url||"")?`<img src="${esc(m.media.poster_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:"<span></span>"}<span style="min-width:0">${esc(m.title)}<div class="muted" style="font-weight:400">${esc(fdate(m.release_date))} · ${esc([...where].join(", "))}</div></span></a>`).join("")
      :`<div class="empty">${loaded?"Keine neuen Filmstarts.":"Lade Kinoprogramm…"}</div>`);
  if(kv._html!==kh){kv.innerHTML=kh;kv._html=kh;kv.querySelectorAll("a[data-c]").forEach(a=>a.onclick=()=>kinoWahl(a.dataset.c));}   // unverändert: Bilder nicht neu laden
}
// Bilder, die sich nicht laden lassen (Plakate), unsichtbar machen statt ein Platzhalter-Symbol zu zeigen
document.addEventListener("error",e=>{const t=e.target;if(t&&t.tagName==="IMG"&&t.closest("#films,#kev"))t.style.visibility="hidden";},true);

/* ---------- Kino ---------- */
let cinema=store.get("cinema","3209"), day=null; const cinemaCache={};
if(!["3209","1081"].includes(cinema)&&!PROG[cinema])cinema="3209";
// Antwort des Kinoprogramms nur übernehmen, wenn sie die erwartete Form hat
const kinoOk=d=>{if(!Array.isArray(d?.movies)||!Array.isArray(d?.showtimes))throw new Error("unerwartete Antwort");d.name=typeof d.name==="string"&&d.name?d.name:"Kino";
  d.movies=d.movies.filter(m=>m&&typeof m==="object"&&typeof m.title==="string");
  d.showtimes=d.showtimes.filter(s=>s&&typeof s==="object"&&typeof s.showtime==="string"&&Number.isFinite(Date.parse(s.showtime))&&s.movie&&typeof s.movie==="object"&&(s.version==null||Array.isArray(s.version)));return d;};
// Treffer aus Merkliste/„Neu im Kino“ öffnet das Kino, in dem der Film läuft (bzw. Kino-Events oder das Bergson im Monat des Termins)
function kinoWahl(id,monat){if(!["3209","1081"].includes(id)&&!PROG[id])return;cinema=id;store.set("cinema",cinema);if(id==="bergson"&&monat)progMonat=monat;if(seite==="freizeit")loadCinema(cinema);}
function dayKey(iso){return fmtMit(F_TAG,iso);}
// Reserve: liefert kino.de für ein Kino kein Programm (oder ist nicht erreichbar), gilt die eigene Datei aus dem Datenabgleich –
// gleiche Form wie die kino.de-Antwort, dazu stand (Abrufzeit) und quelle (Name der Quelle). Älter als 30 h oder ohne
// kommende Vorstellung: nicht verwenden. Liefert kino.de wieder, hat kino.de Vorrang.
const KINO_RESERVE={"3209":"data/kino-germering.json"};
const kommt=x=>Array.isArray(x?.showtimes)&&x.showtimes.some(s=>Date.parse(s.showtime)>Date.now());   // noch eine Vorstellung vor sich
async function kinoHolen(id,alt){
  let d=null,fehler=null;
  // Abruffehler beim Neuladen, aber schon ein echtes kino.de-Programm mit kommenden Vorstellungen da: das bleibt stehen (Aufrufer fängt den Fehler)
  try{d=kinoOk(await getJSON(KINO+id+"/"));dsLive("kino",true);}catch(e){fehler=e;dsLive("kino",false,e);if(alt&&!alt.reserve&&kommt(alt))throw e;}
  if(kommt(d)||!KINO_RESERVE[id]){if(d)return d;throw fehler;}
  try{
    const r=kinoOk(await getJSON(KINO_RESERVE[id])),jetzt=Date.now(),alter=jetzt-Date.parse(r.stand);
    if(alter>=0&&alter<30*3600e3&&r.showtimes.some(s=>Date.parse(s.showtime)>jetzt)){r.reserve=typeof r.quelle==="string"&&r.quelle?r.quelle:"Reservequelle";return r;}
  }catch{}
  if(d)return d;
  if(alt?.reserve)return {name:alt.name,movies:[],showtimes:[]};   // keine gültige Reserve mehr: die alte nicht über 30 h hinaus stehen lassen
  throw fehler;
}
// je Kino nur ein Abruf zugleich (Seitenstart: Kino-Reiter und Hintergrund-Laden wollen dasselbe Kino)
const kinoLauf=Object.create(null);
const kinoLaden=id=>kinoLauf[id]??=kinoHolen(id,cinemaCache[id]).finally(()=>{delete kinoLauf[id];});
async function loadCinema(id){
  if(!$("#films")||!$("#day-pick"))return;
  if(PROG[id]){renderFilms();return;}   // Kino-Events und Bergson: aus data/programm.json (lädt loadProgramm)
  if(!cinemaCache[id]){
    if(id===cinema){document.querySelectorAll("#cinema-pick .chip").forEach(b=>b.setAttribute("aria-pressed",b.dataset.c===id));$("#day-pick").innerHTML="";}
    $("#films").innerHTML='<div class="empty">Lade Programm…</div>';
    try{cinemaCache[id]=await kinoLaden(id);}
    catch(e){if(id===cinema)$("#films").innerHTML=`<div class="empty">Programm nicht abrufbar (${esc(errTxt(e))}).</div>`;return;}   // inzwischen anderes Kino gewählt: dessen Programm stehen lassen
  }
  renderFilms();renderHits();
}
/* Preise für Premium-Sitze
   Mathäser: berechnet in scripts/fetch_kino.py (Programm + Preisliste des Kinos), hier nur zugeordnet.
   Cineplex Germering: feste Online-Preisliste (Stand November 2026); die Website lässt sich nicht automatisch lesen. */
const GER={erw:10,recliner:5.5,sofa:3,ueber:m=>m>=181?3:m>=151?2:m>=121?1:0,rabattTag:2,rabatt:.5,min:5};   // rabattTag 2 = Dienstag (Best Price Day mit Cineplex PLUS)
const eur=v=>Number(v).toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2})+" €";
const berlinWochentag=iso=>new Date(dayKey(iso)+"T12:00:00").getDay();
const KINO_SEITE={"3209":["https://www.cineplex.de/germering/","cineplex.de/germering"],"1081":["https://www.mathaeser.de/","mathaeser.de"]};   // Programm beim Kino selbst
let kinoPreise=null, kinoIdx=null, kinoPreisFehler=false;
function loadKinoPreise(){getJSON("data/kino.json").then(x=>{kinoPreisFehler=!(x&&typeof x==="object");const t=v=>typeof v==="string"?v:"";
  if(x&&typeof x==="object"&&Array.isArray(x.mathaeser))x.mathaeser=x.mathaeser.filter(v=>v&&typeof v==="object"&&typeof v.t==="string").map(v=>({...v,o:t(v.o),s:t(v.s),g:t(v.g),a:t(v.a),v:Array.isArray(v.v)?v.v.filter(y=>typeof y==="string"):[]}));
  kinoPreise=x&&typeof x==="object"?x:null;kinoIdx=null;renderFilms();})
  .catch(()=>{if(kinoPreise)return;kinoPreisFehler=true;try{renderFilms();}catch{}});}   // eine ältere Preisliste bleibt; ohne steht „nicht verfügbar“ statt „wird geladen“
const K_STOP=new Set(["der","die","das","the","und","and","ov","omu","3d","in","a","of"]);
const kNorm=t=>(t||"").toLowerCase().replace(/ß/g,"ss").replace(/\([^()]*\)/g," ").replace(/[^a-z0-9äöü ]+/g," ").split(" ").filter(w=>w&&!K_STOP.has(w));
function kAehn(a,b){const A=new Set(kNorm(a)),B=new Set(kNorm(b));if(!A.size||!B.size)return 0;let n=0;A.forEach(w=>{if(B.has(w))n++;});return n/Math.min(A.size,B.size);}
// Vorstellung der Mathäser-Seite zu Film und Uhrzeit finden (gleicher Tag, gleiche Uhrzeit, ähnlichster Titel).
// Laufen zwei Fassungen desselben Films zur selben Minute, entscheidet die Sprachfassung (Original oder deutsch).
function matVorstellung(titel,iso,ver){
  if(!Array.isArray(kinoPreise?.mathaeser))return null;
  if(!kinoIdx){kinoIdx={};kinoPreise.mathaeser.forEach(x=>(kinoIdx[x.d+"|"+x.z]??=[]).push(x));}
  const orig=v=>(v||[]).some(s=>/^(ov|omu)$/i.test(s)), of=orig(ver);
  let best=null,sc=0;
  (kinoIdx[dayKey(iso)+"|"+fmtT(Date.parse(iso))]||[]).forEach(x=>{let v=Math.max(kAehn(titel,x.t),kAehn(titel,x.o));if(v>=0.5&&orig(x.v)===of)v+=.01;if(v>sc){sc=v;best=x;}});
  return sc>=0.5?best:null;
}
// Preisangabe für eine Vorstellung: {p Preis, k klein gedruckter Zusatz, g günstiger, weg ausblenden (3D)}
function kinoPreis(m,s){
  if(/\b3D\b/i.test((s.version||[]).join(" ")+" "+(m.title||"")))return {weg:true};
  if(cinema==="1081"){
    const x=matVorstellung(m.title,s.showtime,s.version);
    if(!x)return {p:null,k:kinoPreise?"Preis offen":""};
    if(x.a==="3d")return {weg:true};
    const saal=/k6/i.test(x.s)?" · Kino 6":"";
    if(x.a==="sonder")return {p:x.p,ab:true,k:"Sonderpreis",saal:x.s};
    if(x.a==="dolby")return {p:x.p,k:x.g+" · Dolby, ohne Premium",g:x.b,saal:x.s};
    if(x.a==="normal")return {p:x.p,k:x.g+" · ohne Premium",g:x.b,saal:x.s};
    return {p:x.p,k:x.g+saal,g:x.b,saal:x.s};
  }
  const dauer=m.duration||0, basis=GER.erw+GER.ueber(dauer), di=berlinWochentag(s.showtime)===GER.rabattTag, f=v=>di?Math.max(GER.min,v*GER.rabatt):v;
  return {p:f(basis+GER.recliner),ab:!dauer,k:`Recliner\nSofa ${eur(f(basis+GER.sofa))}`+(dauer?"":"\nLaufzeit offen, ggf. + Überlänge"),g:di};
}
function renderFilms(){
  if(seite!=="freizeit")return;   // nur auf „Freizeit“ zu sehen; beim Öffnen zeichnet route() → loadCinema neu
  document.querySelectorAll("#cinema-pick .chip").forEach(b=>b.setAttribute("aria-pressed",b.dataset.c===cinema));
  if(PROG[cinema]){renderProgramm();return;}
  const c=cinemaCache[cinema];if(!c||!$("#films")||!$("#day-pick"))return;
  // Die Quelle (kino.de) liefert für dieses Kino gar kein Programm: das klar sagen und zum Kino selbst verweisen –
  // „keine Vorstellungen“ wäre falsch. Stündlich wird neu geladen; liefert kino.de wieder, steht das Programm von selbst da.
  // nur heute und kommende Tage (die Reserve enthält auch schon gelaufene Vorstellungen; über Mitternacht bleiben Daten im Zwischenspeicher)
  const today=dayKey(new Date().toISOString());
  const days=[...new Set(c.showtimes.map(s=>dayKey(s.showtime)))].filter(d=>d>=today).sort().slice(0,8);
  if(!days.length){
    const [url,txt]=KINO_SEITE[cinema]||[];
    $("#day-pick").innerHTML="";
    $("#films").innerHTML=`<div class="empty kino-leer"><b>Programm gerade nicht verfügbar.</b> Die Quelle kino.de liefert für das ${esc(c.name)} zurzeit keine Vorstellungen – deshalb fehlen hier Programm und Preise.${url?` Das aktuelle Programm steht beim Kino selbst: <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(txt)}</a>.`:""}</div>`;
    return;
  }
  if(!days.includes(day))day=days[0];
  $("#day-pick").innerHTML=days.map(d=>{const dt=new Date(d+"T12:00:00");const lbl=d===today?"Heute":dt.toLocaleDateString("de-DE",{weekday:"short",day:"2-digit",month:"2-digit"});
    const kt=cinema==="3209"&&dt.getDay()===GER.rabattTag;   // Kinotag in Germering
    return `<button class="chip ${kt?"kt":""}" data-d="${d}" aria-pressed="${d===day}" ${kt?'title="Best Price Day: −50 % mit Cineplex PLUS"':""}>${lbl}${kt?" · −50 %":""}</button>`;}).join("");
  $("#day-pick").querySelectorAll(".chip").forEach(b=>b.onclick=()=>{day=b.dataset.d;renderFilms();});
  const movies=new Map(c.movies.map(m=>[String(m.id),m]));
  const by=Object.create(null);c.showtimes.filter(s=>dayKey(s.showtime)===day).forEach(s=>(by[s.movie.id]??=[]).push(s));
  const re=kwRe();const now=Date.now();
  const rows=Object.entries(by).map(([id,st])=>({m:movies.get(id)||{title:"Unbekannter Film"},st:st.sort((a,b)=>a.showtime.localeCompare(b.showtime))}))
    .sort((a,b)=>a.m.title.localeCompare(b.m.title,"de"));
  // je Film: Vorstellungen nach Preis gruppieren (günstigster zuerst), 3D-Vorstellungen fallen weg
  const karten=rows.map(({m,st})=>{
    const gr=new Map();
    st.forEach(s=>{const pi=kinoPreis(m,s);if(pi.weg)return;
      const key=[pi.p,pi.k,pi.g?1:0,pi.ab?1:0].join("|");
      if(!gr.has(key))gr.set(key,{pi,st:[]});gr.get(key).st.push({s,pi});});
    const gruppen=[...gr.values()].sort((a,b)=>(a.pi.p??1e9)-(b.pi.p??1e9));
    if(!gruppen.length)return "";
    return `<div class="film ${re&&re.test(m.title)?"hit":""}">
    ${/^https:\/\//i.test(m.media?.poster_url||"")?`<img src="${esc(m.media.poster_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:"<span></span>"}
    <div style="min-width:0"><strong>${esc(m.title)}</strong>
      <div class="muted">${esc([[m.genres?.names].flat().filter(Boolean).join(", "),m.duration?m.duration+" min":"",m.fsk!=null?"FSK "+m.fsk:""].filter(Boolean).join(" · "))}</div></div>
    <div class="fp">${gruppen.map(({pi,st})=>`<div class="pg ${pi.g?"g":""}"><span class="pr">${pi.p!=null?(pi.ab?"ab ":"")+eur(pi.p):"–"}${pi.k?`<small>${esc(pi.k).replace(/\n/g,"<br>")}</small>`:""}</span>
      <span class="times">${st.map(({s,pi})=>`<a class="${Date.parse(s.showtime)<now?"past":""}" href="${esc(safeUrl(s.ticket_purchase_url))}" target="_blank" rel="noopener noreferrer" title="${esc([pi.saal,...(s.version||[])].filter(Boolean).join(", "))}">${fmtT(Date.parse(s.showtime))}${(s.version||[]).length?`<i>${esc(s.version.join("/"))}</i>`:""}</a>`).join("")}</span></div>`).join("")}</div></div>`;
  }).filter(Boolean);
  const hinweis=cinema==="1081"
    ?(kinoPreise?`Preise für den <b>Premium-Sessel</b>, berechnet aus Programm und Preisliste des Kinos (Stand ${new Date(kinoPreise.stand).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"})}). Grün = günstiger als der Abendpreis des Tages. 3D ist ausgeblendet. Der genaue Preis steht beim Ticketkauf.`:kinoPreisFehler?"Preise gerade nicht verfügbar – der genaue Preis steht beim Ticketkauf.":"Preise werden geladen …")
    :`Preise für den <b>Premium-Recliner</b> (Sofa klein daneben) laut Online-Preisliste: ${eur(GER.erw)} + Überlänge + Sitz. Nicht enthalten: Saalzuschlag Ultimate Studio (+2 €) bzw. ICE (+5 €). <b>Dienstag −50 %</b> mit Cineplex PLUS.`;
  const reserve=c.reserve?` Programm laut ${esc(c.reserve)} (Stand ${new Date(c.stand).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"})}), weil kino.de zurzeit nichts liefert.`:"";
  $("#films").innerHTML=karten.length?`<p class="muted kino-hinweis">${hinweis}${reserve}</p>`+karten.join(""):'<div class="empty">Keine Vorstellungen an diesem Tag.</div>';
}
document.querySelectorAll("#cinema-pick .chip").forEach(b=>b.onclick=()=>{cinema=b.dataset.c;store.set("cinema",cinema);loadCinema(cinema);});


renderKw();renderKev();loadProgramm();   // „Neu im Kino“ sagt gleich, dass das Kinoprogramm lädt
// beide Kinos im Hintergrund laden, damit die Merkliste Filme findet
function loadCinemas(){["3209","1081"].forEach(id=>kinoLaden(id).then(d=>{cinemaCache[id]=d;renderHits();renderKev();if(id===cinema)renderFilms();}).catch(()=>{}));}
loadCinemas();loadKinoPreise();

/* ---------- Dauerbetrieb (iPad an der Wand) ---------- */
// Programm, Kino, Pollen und Ferien stündlich neu laden; fehlgeschlagene Abrufe behalten die alten Daten
setInterval(()=>{loadProgramm();loadCinemas();loadKinoPreise();loadPollen();loadFerien();},60*60000);
// Uhrzeit-Wechsel: nach Mitternacht Kino-Tag neu wählen, Vergangenes aus Programm und Merkliste nehmen
let lastDay=dayKey(new Date().toISOString());
setInterval(()=>{const d=dayKey(new Date().toISOString());if(d!==lastDay){lastDay=d;day=null;renderFilms();renderHits();}},60000);
// Seite aktuell halten, ohne dass die Wand-Anzeige je leer bleibt:
// – neu geladen wird nur, wenn die Seite gerade erreichbar ist (sonst stünde bei einem WLAN-Aussetzer eine Fehlerseite da)
// – stündlich wird geprüft, ob eine neue Version online ist; dann lädt die Seite neu, sobald 2 min niemand bedient hat
// – unabhängig davon einmal nachts um 3:30
let pageSig=null, pageNeu=false, lastTouch=Date.now();   // das Öffnen der Seite zählt als Bedienung (Lesezeichen auf #s4 springt nicht sofort weg)
// jede Berührung zählt als Bedienung; in der Nacht verlängert sie außerdem die helle Phase um 2 Minuten
addEventListener("pointerdown",()=>{lastTouch=Date.now();if(wakeUntil>lastTouch)wakeUntil=lastTouch+2*60000;},{passive:true,capture:true});
addEventListener("keydown",()=>{lastTouch=Date.now();},{passive:true,capture:true});   // Tastatur und Mausrad zählen auch (Rechner, Handy mit Tastatur)
addEventListener("wheel",()=>{lastTouch=Date.now();},{passive:true,capture:true});
addEventListener("focusin",e=>{const t=e.target;if(t&&"value" in t)t._v0=t.value;},true);   // Feldinhalt beim Antippen: vorbelegt ≠ begonnene Eingabe
const sigOf=t=>{let h=0;for(let i=0;i<t.length;i++)h=(h*31+t.charCodeAt(i))|0;return t.length+":"+h;};
async function pageText(){const r=await fetchT(location.pathname,{cache:"no-cache"});if(!r.ok)throw new Error(r.status);return r.text();}
// Bedienung: Berührung vor weniger als 2 min, Fokus im Feld (ein Feld ohne begonnene Eingabe gibt ihn nach 2 min ohne
// Bedienung ab – siehe Takt der Seiten am Ende), laufende Heizungs-/Lichtbefehle, offene Fenster (Notiz, WLAN,
// Rückgängig) oder ein laufendes „Pausieren“ – dann weder neu laden noch zur Übersicht zurückspringen. Eine offene Auswahl der
// Abrufpause schließt der Takt der Seiten nach 2 min ohne Bedienung selbst (sonst bliebe die Wand für immer auf „Dienst“).
const inBedienung=()=>Date.now()-lastTouch<120000||/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName||"")
  ||Object.keys(heatPending).length>0||Object.keys(lichtBusy).length>0||offen("toast")||offen("wlan")
  ||offen("nz-schreib")||offen("nz-pop")||offen("hh-ed")||offen("besuch-ende")||!!dnWahl?.busy||besuchWechsel   // (ein offener Notiz-Entwurf ginge sonst verloren)
  ||Object.keys(hoAenderung||{}).length>0||!!hoSpeichert||namenOffen   // Homeoffice-Auswahl bzw. Namen noch nicht gespeichert
  ||!!saBusy||offen("sa-frage")||!!saAutoT||!!saEin?.busy   // Saugroboter: Befehl läuft, Rückfrage offen, Einstellung oder Anmeldung wird gespeichert
  ||saEin?.schritt===2&&Date.now()<(saEin.bis||0);   // … oder wartet auf den Code aus der Mail (solange er gilt; Mail lesen dauert)
// Prüfsummen-Marken der Skripte (?v=…, beim Veröffentlichen gesetzt): die geladenen gegen die im abgerufenen HTML. Kam die Seite
// beim Start aus dem Zwischenspeicher des Browsers (ältere Fassung), ist der erste Abruf schon die neue – ohne diesen Vergleich
// würde er zur Basis, und die alte Fassung liefe bis zur nächsten Veröffentlichung. Höchstens alle 30 min (falls der Browser
// beim Neuladen doch wieder die alte liefert: keine Schleife).
const vMarken=t=>[...String(t).matchAll(/src="(js\/[\w.-]+\.js)\?v=([0-9a-f]+)"/g)].map(m=>m[1]+"="+m[2]).sort().join(",");
const vLauf=()=>[...document.scripts].map(s=>{const m=/\/(js\/[\w.-]+\.js)\?v=([0-9a-f]+)$/.exec(s.src||"");return m?m[1]+"="+m[2]:"";}).filter(Boolean).sort().join(",");
async function checkVersion(){
  try{const html=await pageText(), sig=sigOf(html);
    if(pageSig===null){pageSig=sig;const l=vLauf(), m=vMarken(html);
      if(l&&m&&l!==m&&!(Math.abs(Date.now()-(+store.get("vNeu",0)||0))<30*60000)){store.set("vNeu",Date.now());pageNeu=true;}}
    else if(sig!==pageSig)pageNeu=true;
    if(pageNeu&&!inBedienung())location.reload();
  }catch{}
}
setTimeout(checkVersion,20000);
setInterval(checkVersion,60*60000);
setInterval(()=>{if(pageNeu)checkVersion();},60000);   // steht eine neue Version an: jede Minute erneut, bis niemand mehr bedient
(function scheduleReload(){
  const now=new Date();
  const berlin=new Date(now.toLocaleString("en-US",{timeZone:"Europe/Berlin"}));
  const next=new Date(berlin);next.setHours(3,30,0,0);if(next<=berlin)next.setDate(next.getDate()+1);
  const versuch=async()=>{if(inBedienung())return setTimeout(versuch,2*60000);   // wird gerade bedient: kurz warten
    try{await pageText();location.reload();}catch{setTimeout(versuch,10*60000);}};   // offline: alle 10 min erneut
  const warte=next-berlin;setTimeout(versuch,Number.isFinite(warte)&&warte>0?warte:6*3600e3);
})();
// Nachts abdunkeln (Beginn, Ende und Vorlauf vor dem Losfahren: Regeln). Antippen zeigt die Seite 2 Minuten hell. Steht ein
// Dienst an, endet die Nacht schon vor der (geschätzten) Losfahrzeit – dann gelten auch wieder die Tagestakte der Abrufe.
let wakeUntil=0;
function berlinMinutes(){const [h,m]=fmtT(Date.now()).split(":").map(Number);return (h%24)*60+m;}
function dienstBald(){try{const l=losfahrMs();return l!=null&&Date.now()>=l-RG.nachtVorLos*60e3;}catch{return false;}}
const nachtAktiv=()=>isNight()&&Date.now()>wakeUntil;   // Nachtanzeige gerade an (nicht kurz geweckt); nur zur Laufzeit aufrufen
const isNight=()=>{if(!RG.nachtAb||!RG.nachtBis)return false;   // ohne Regeln keine Nachtanzeige
  const m=berlinMinutes(), ab=rgMin(RG.nachtAb), bis=rgMin(RG.nachtBis);return (ab>bis?m>=ab||m<bis:m>=ab&&m<bis)&&!dienstBald();};
function updateNight(){const on=nachtAktiv(), n=$("#night");if(!n)return;
  if(on&&n.hidden){   // offen gelassene Notiz-Fenster stünden sonst über der Nachtanzeige
    if(offen("nz-schreib"))nzSchreibZu();const p=$("#nz-pop");if(p)p.hidden=true;if(offen("besuch-ende")&&!besuchPruefe)besuchEndeZu();saFrageZu();
    hhInfoZu();if(offen("hh-ed")&&!hhEd?.busy)hhEdZu();}
  document.documentElement.classList.toggle("nacht",on);   // Animationen unter der Nachtanzeige anhalten (siehe index.html)
  const war=!n.hidden;n.hidden=!on;
  if(on)renderNight();else if(war){try{muLaden().catch(()=>{});}catch{}if(uebBereit&&seite==="start")uebersichtZeigen();}
  katzinger();}   // Nachtanzeige endet: Musik gleich abfragen (nachts gilt der 5-min-Takt)
// Aufwecken mit „click“ (beim Loslassen): So landet das Antippen sicher auf der Nachtanzeige und nicht auf einem
// Knopf darunter (Licht, Heizung, Futter). Danach sofort frische Abfahrten holen.
binde("#night","click",()=>{wakeUntil=Date.now()+2*60000;updateNight();loadDeps();loadPet();});
// Nachtanzeige: Uhr, Wetter, nächste S4, nächster Dienst – gedimmt
function nightRefresh(){const n=document.getElementById("night");if(n&&!n.hidden)renderNight();}
// Futter & Katzenklo: Zeitpunkte im Lichtdienst (gleicher Stand auf allen Geräten), orange nach 12 h bzw. 24 h
const PET_DUE={futter:24,klo:24}, PET_GRR=30, PET_FX={futter:["🐟","❤️","🐟","✨","❤️","🐾"],klo:["✨","🫧","✨","🐾","🫧","✨"]};
let hhListe=[], hhGen=0, hhInfoId=null, hhEd=null, hhImport=null;const hhBusy={};   // Haushalts-Rad (unten: hh…)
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
function toast(text,undo){
  if(!$("#toast")||!$("#toast-t")||!$("#toast-undo"))return;
  $("#toast-t").textContent=text;$("#toast").hidden=false;clearTimeout(toastTimer);
  $("#toast-undo").hidden=!undo;$("#toast-undo").onclick=async()=>{$("#toast").hidden=true;try{await undo();}catch(e){toast("Rückgängig nicht gespeichert: "+errTxt(e));}};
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
  try{petData=await lichtCall("/kater",{art});petGen++;renderPet();
    if(b.classList.contains("pk")){b.classList.remove("pop");void b.offsetWidth;b.classList.add("frisch");clearTimeout(b._frisch);b._frisch=setTimeout(()=>b.classList.remove("frisch"),2200);}
    toast(`${art==="futter"?"Gefüttert":"Klo gereinigt"} um ${fmtT(Date.now())}`,async()=>{petGen++;try{petData=await lichtCall("/kater",{art,zurueck:true});}finally{petGen++;}renderPet();});}
  catch(e){petGen++;toast("Nicht gespeichert: "+errTxt(e));}
}
// Übersicht: Napf und Katzenklo sind dieselben Bilder wie auf „Haushalt“
document.querySelectorAll(".pk").forEach(b=>{const s=document.querySelector(`.petb[data-art="${b.dataset.art}"] svg`);if(s&&!b.querySelector("svg"))b.prepend(s.cloneNode(true));});
document.querySelectorAll(".petb,.pk").forEach(b=>b.onclick=()=>petTipp(b));
setTimeout(loadPet,1200);setInterval(()=>{if(!document.hidden){renderPet();nzZeigen();}},30000);let petTick=0;setInterval(()=>{if(document.hidden)return;const night=nachtAktiv();if(!night||petTick++%3===0)loadPet();},2*60000);   // alle 2 min (nachts alle 6 min): Futter, Klo und Notizen
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadPet();});

/* ---------- Notizen an der Wand ----------
   Liegen im Lichtdienst (hinter dem Licht-Passwort) und kommen mit der Futter/Klo-Abfrage mit. Eine neue Notiz steht als
   Spruchband unter der Kopfzeile, der Bildschirmrand leuchtet, bis jemand „Gelesen“ tippt; danach bleibt ein ruhiger
   Zettel in der Hinweiszeile, bis „Erledigt“ (oder die Notiz abläuft). Nachts steht sie gedämpft unter dem Datum. */
let nzListe=[], nzBusy=0, nzGen=0, nzBandKey="", nzNachtKey="", nzZettelKey="";
// Wer schreibt: höchstens zwei Kürzel (je ein Großbuchstabe). Sie kommen vom Dienst (mit /kater) und stehen nicht im Projekt;
// das erste bekommt die erste Farbe (.w1), das zweite die zweite (.w2).
let nzAbs=[];
const NZ_KZ=/^\p{Lu}$/u;
const nzGezeigt=new Set(), NZ_VON="nzVon", NZ_EIGEN="nzEigen";   // beide Namen stehen auch in GERAET_GEHEIM (oben)
const NZ_UNSICHTBAR=/[\p{Cc}\p{Cf}\p{Z}\p{M}\s\u115F\u1160\u3164\uFFA0\u2800]/gu;   // nur solche Zeichen: die Notiz gilt als leer
const nzSauber=l=>(Array.isArray(l)?l:[]).filter(n=>n&&typeof n.id==="string"&&typeof n.text==="string"&&Number.isFinite(n.t)&&typeof n.von==="string"&&NZ_KZ.test(n.von))
  .map(n=>({id:n.id,text:[...n.text].slice(0,200).join(""),t:n.t,von:n.von,bis:Number.isFinite(n.bis)?n.bis:null,gelesen:Number.isFinite(n.gelesen)?n.gelesen:null}));
// Auf dem Handy, mit dem die Notiz geschrieben wurde, steht sie ruhig als „wartet“ – sonst tippt man dort „Gelesen“, um das
// Band loszuwerden, und an der Wand erscheint sie nie. Auf dem iPad (auch an der Wand selbst) erscheint sie immer groß.
const nzEigene=()=>{const l=store.get(NZ_EIGEN,[]);return Array.isArray(l)?l.filter(x=>typeof x==="string"):[];};
const nzHandy=()=>Math.min(screen.width,screen.height)<600;   // Handy, auch quer gehalten (kürzere Bildschirmseite)
const nzEigen=n=>!n.gelesen&&nzHandy()&&nzEigene().includes(n.id);
const nzAktiv=()=>!!(lichtUrl&&store.get(LICHT_KEY,"")&&petData);
const nzGueltig=()=>nzListe.filter(n=>!n.bis||n.bis>Date.now()).sort((a,b)=>a.t-b.t);
// Satz: kein Umbruch vor „–“ und zwischen Zahl und Einheit („16 Uhr“)
const nzTypo=t=>t.replace(/ (–|-) /g," $1 ").replace(/(\d) (Uhr|min|°)/g,"$1 $2");
const nzWk=v=>v===nzAbs[0]?"w1":"w2";
const nzTag=ms=>fmtMit(F_TAG,ms);
const nzZeit=ms=>{const d=nzTag(ms);return (d===berlinDay()?"heute":d===berlinDay(-1)?"gestern":fmtD(ms))+" "+fmtT(ms);};
const nzGilt=n=>{if(!n.bis)return "bis erledigt";const d=nzTag(n.bis-1);return d===berlinDay()?"bis heute":d===berlinDay(1)?"bis morgen":"bis "+fmtD(n.bis-1);};
function nzAlter(ts){const m=Math.max(1,Math.round((Date.now()-ts)/6e4));return m<60?m+" min":Math.floor(m/60)+" h"+(m%60?" "+(m%60)+" min":"");}
const nzSig=v=>`<svg class="nz-sig" viewBox="0 0 96 96" aria-hidden="true"><circle class="o" cx="48" cy="48" r="45"/><circle class="o2" cx="48" cy="48" r="38"/><circle class="rip" cx="48" cy="48" r="22"/><circle class="rip r2" cx="48" cy="48" r="22"/><circle class="ring" cx="48" cy="48" r="25"/><circle class="core ${nzWk(v)}" cx="48" cy="48" r="22"/><text x="48" y="49.5">${esc(v)}</text></svg>`;
const NZ_OK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12.5l4 4L18 8"/></svg>';
const NZ_ERL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12.5l4.5 4.5L15 8.5"/><path d="M11.5 17L20 8.5"/></svg>';
const NZ_UHR='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
function nzBandHtml(n,mehr){
  return `<section class="nz-band" role="alert" aria-label="Neue Notiz"${[...n.text].length>110?" data-lang":""} data-id="${esc(n.id)}">
  ${nzSig(n.von)}
  <div class="nz-inhalt">
    <div class="nz-meta"><span class="nz-tag"><i class="nz-lampe"></i>Neue Notiz</span><span class="nz-nw">von ${esc(n.von)} · ${esc(nzZeit(n.t))}</span><span class="nz-nw nz-gilt">${esc(nzGilt(n))}</span>${mehr?`<span class="nz-mehr">+${mehr} weitere</span>`:""}
      <span class="nz-alter">${NZ_UHR}seit <span class="nz-a">${esc(nzAlter(n.t))}</span></span></div>
    <div class="nz-text">${esc(nzTypo(n.text))}</div>
  </div>
  <div class="nz-knoepfe">
    <button type="button" class="nz-ok" data-a="gelesen">${NZ_OK}Gelesen</button>
    <button type="button" class="nz-erl" data-a="erledigt">${NZ_ERL}Schon erledigt</button>
  </div>
</section>`;
}
function nzZeigen(){
  const an=nzAktiv(), alle=an?nzGueltig():[], neu=alle.filter(n=>!n.gelesen&&!nzEigen(n)), gel=alle.filter(n=>n.gelesen||nzEigen(n));
  const band=neu[neu.length-1]||null, zettel=gel[gel.length-1]||null, R=document.documentElement;
  const box=$("#nz"), z=$("#nz-zettel"), nb=$("#nz-nacht"), nn=$("#nz-neu");
  if(uebBereit)zuhauseZeigen();
  if(nn)nn.hidden=!an;
  if(!box||!z||!nb)return;
  R.classList.toggle("nz-offen",!!band);R.classList.toggle("nz-gelesen",!band&&!!zettel);
  const li=$("#nz-licht");if(li)li.hidden=!band;
  // Spruchband: nur neu aufbauen, wenn sich etwas geändert hat (das Alter wird nur nachgeführt)
  const bk=band?[band.id,band.text,band.von,band.bis,neu.length,nzTag(Date.now())].join("|"):"";
  if(bk!==nzBandKey||(band&&box.querySelector(".nz-band.zu"))){nzBandKey=bk;   // „zu“: Gelesen schlug fehl – Band wieder aufbauen
    if(!band){box.innerHTML="";box.hidden=true;}
    else{box.innerHTML=nzBandHtml(band,neu.length-1);box.hidden=false;
      const sec=box.querySelector(".nz-band");
      // neue Notiz: die große Musik-Ansicht liegt darüber und verdeckte sie – klein machen (ohne „weggetippt“ zu merken: nach
      // „Gelesen“ und 20 s Ruhe kommt sie von selbst wieder)
      if(!nzGezeigt.has(band.id)){nzGezeigt.add(band.id);sec.classList.add("ein");if(typeof muGross!=="undefined"&&muGross)muZu(false);}}
  }else if(band){const a=box.querySelector(".nz-a");if(a)a.textContent=nzAlter(band.t);}
  // ruhiger Zettel in der Hinweiszeile (neueste gelesene Notiz; weitere über „+n“)
  const wartet=!!zettel&&!zettel.gelesen, zk=zettel&&!band?[zettel.id,zettel.text,zettel.von,gel.length,wartet].join("|"):"";
  if(zk!==nzZettelKey){nzZettelKey=zk;
    if(!zk){z.innerHTML="";z.hidden=true;}
    else{z.innerHTML=`<span class="nz-z-ico" title="${wartet?"wartet auf Bestätigung":"gelesen"}">${wartet?NZ_UHR:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h10.5L19 7.5V20H5z"/><path d="M8.5 12h7M8.5 15.5h5"/></svg>'}</span><span class="nz-z-t" role="button" tabindex="0" title="ganzen Text zeigen">${esc(nzTypo(zettel.text))}</span>${gel.length>1?`<span class="nz-z-mehr">+${gel.length-1}</span>`:""}<span class="nz-z-m">${wartet?'<span class="nz-z-w">wartet</span>':""}<span class="nz-wer ${nzWk(zettel.von)}">${esc(zettel.von)}</span>${esc(fmtT(zettel.t))}</span><button type="button" class="nz-z-ok" data-a="erledigt" data-id="${esc(zettel.id)}">${wartet?"Zurückziehen":NZ_OK+"Erledigt"}</button>`;
      z.classList.toggle("wartet",wartet);z.hidden=false;z.classList.remove("ein");void z.offsetWidth;z.classList.add("ein");}
  }
  // Nachtanzeige: gedämpft unter dem Datum, solange die Notiz ungelesen ist
  const nk=band?[band.id,band.text,band.von].join("|"):"";
  if(nk!==nzNachtKey){nzNachtKey=nk;
    nb.hidden=!band;nb.toggleAttribute("data-lang",!!band&&[...band.text].length>110);
    nb.innerHTML=band?`<div class="nz-n-k"><i class="nz-led"></i>Notiz von <span class="nz-wer ${nzWk(band.von)}">${esc(band.von)}</span> · ${esc(fmtT(band.t))}</div><div class="nz-n-t">${esc(nzTypo(band.text))}</div>`:"";}
  const h=document.querySelector(".nt-hint");if(h)h.textContent=band?"Antippen, um die Notiz zu lesen":"Antippen für 2 Minuten volle Ansicht";
  if(offen("nz-pop"))nzPopZeigen();
  if(uebBereit){rechtsEng();zlRand();}   // Zettel/Band kam oder ging: passt die rechte Spalte noch, wie viel Platz bleibt unten?
}
// Aktion an den Lichtdienst; die Anzeige ändert sich sofort und wird bei einem Fehler zurückgesetzt
async function nzAktion(aktion,id,vorher){
  nzBusy++;nzGen++;
  try{const d=await lichtCall("/notiz",{aktion,id});nzListe=nzSauber(d?.notizen);return true;}
  catch(e){if(vorher)nzListe=vorher;toast("Nicht gespeichert: "+errTxt(e));return false;}
  finally{nzBusy--;nzGen++;nzZeigen();}
}
function nzGelesen(id){
  const vorher=nzListe.map(n=>({...n})), n=nzListe.find(x=>x.id===id);if(!n)return;
  n.gelesen=Date.now();nzBusy++;nzGen++;   // ab jetzt überschreibt keine Abfrage die Anzeige, bis die Antwort da ist
  const sec=document.querySelector(`#nz .nz-band[data-id="${CSS.escape(id)}"]`);
  const weiter=async()=>{nzZeigen();try{await nzAktion("gelesen",id,vorher);}finally{nzBusy--;}};
  if(sec&&!matchMedia("(prefers-reduced-motion:reduce)").matches){sec.classList.remove("ein");sec.classList.add("zu");
    let fertig=false;const f=()=>{if(!fertig){fertig=true;weiter();}};sec.addEventListener("animationend",f,{once:true});setTimeout(f,600);}
  else weiter();
}
async function nzErledigt(id){
  const vorher=nzListe.map(n=>({...n})), n=nzListe.find(x=>x.id===id);if(!n)return;
  const zurueckgezogen=nzEigen(n);
  nzListe=nzListe.filter(x=>x.id!==id);nzGen++;nzZeigen();
  if(await nzAktion("erledigt",id,vorher))toast(zurueckgezogen?"Notiz zurückgezogen":"Notiz erledigt",async()=>{nzBusy++;nzGen++;
    try{const d=await lichtCall("/notiz",{aktion:"zurueck",id});nzListe=nzSauber(d?.notizen);}finally{nzBusy--;nzGen++;nzZeigen();}});
}
binde("#nz","click",e=>{const b=e.target.closest("button[data-a]"),sec=e.target.closest(".nz-band");if(!b||!sec)return;
  if(b.dataset.a==="gelesen")nzGelesen(sec.dataset.id);else nzErledigt(sec.dataset.id);});
// Zettel: „Erledigt“ oder Antippen des Textes zeigt alle gelesenen Notizen mit ganzem Text
function nzPopZeigen(){
  const gel=nzGueltig().filter(n=>n.gelesen||nzEigen(n)).reverse(), box=$("#nz-pop-in");
  if(!gel.length||document.documentElement.classList.contains("nz-offen")){$("#nz-pop").hidden=true;return;}
  box.innerHTML=gel.map(n=>`<div class="nz-pop-n"><div class="nz-pop-k"><span class="nz-wer ${nzWk(n.von)}">${esc(n.von)}</span>${esc(nzZeit(n.t))} · ${esc(nzGilt(n))}${n.gelesen?"":" · wartet auf Bestätigung"}</div><div class="nz-pop-t">${esc(nzTypo(n.text))}</div><div class="nz-pop-z"><button type="button" data-a="zu">Schließen</button><button type="button" class="erl" data-a="erledigt" data-id="${esc(n.id)}">${n.gelesen?NZ_OK+"Erledigt":"Zurückziehen"}</button></div></div>`).join("");
  const r=$("#nz-zettel").getBoundingClientRect(), w=box.offsetWidth, da=r.width>0;   // Zettel nicht zu sehen: mittig
  box.style.left=Math.round(da?Math.max(12,Math.min(innerWidth-w-12,r.left)):(innerWidth-w)/2)+"px";
  box.style.top=Math.round(Math.max(12,Math.min(da?r.bottom+10:innerHeight*.2,innerHeight-box.offsetHeight-12)))+"px";
}
binde("#nz-zettel","click",e=>{const b=e.target.closest("button[data-a=erledigt]");
  if(b){nzErledigt(b.dataset.id);return;}
  if(e.target.closest(".nz-z-t")){$("#nz-pop").hidden=false;nzPopZeigen();}});
binde("#nz-zettel","keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.closest(".nz-z-t")){e.preventDefault();$("#nz-pop").hidden=false;nzPopZeigen();}});
binde("#nz-pop","click",e=>{const b=e.target.closest("button[data-a]");
  if(b?.dataset.a==="erledigt"){nzErledigt(b.dataset.id);return;}
  if(b||e.target===e.currentTarget)$("#nz-pop").hidden=true;});
// Schreiben: Popover am ✎-Knopf; den Absender merkt sich jedes Gerät. Die Knöpfe entstehen aus den Kürzeln des Dienstes;
// solange dort weniger als zwei hinterlegt sind, steht daneben ein Feld für ein neues Kürzel (der Dienst merkt es sich
// mit der ersten Notiz).
let nzGiltWahl="offen";
function nzVonBauen(){
  const box=$("#nz-s-von"), k=nzAbs.join("");
  if(!box||box.dataset.k===k)return;
  box.dataset.k=k;
  box.innerHTML=nzAbs.map((v,i)=>`<button type="button" class="w${i+1}" data-v="${esc(v)}" aria-label="Von ${esc(v)}">${esc(v)}</button>`).join("")
    +(nzAbs.length<2?`<input id="nz-s-kz" type="text" maxlength="1" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="?" aria-label="${nzAbs.length?"Neues Kürzel":"Kürzel"} (ein Buchstabe)">`:"");
}
function nzAbsSetzen(a){
  if(!Array.isArray(a))return;   // Antwort ohne die Angabe: Stand behalten
  const neu=[...new Set(a.filter(x=>typeof x==="string"&&NZ_KZ.test(x)))].slice(0,2);
  if(neu.join("")===nzAbs.join(""))return;
  nzAbs=neu;
  if(offen("nz-schreib"))nzSchreibStand();else nzVonBauen();
}
function nzSchreibStand(){
  nzVonBauen();
  const t=$("#nz-s-text").value, n=[...t.trim()].length, an=Math.ceil(n/10), von=store.get(NZ_VON,"");
  $("#nz-s-seg").innerHTML=Array.from({length:20},(_,i)=>`<i${i<an?` class="an${i>=16?" voll":""}"`:""}></i>`).join("");
  $("#nz-s-zahl").textContent=n+" / 200";
  $("#nz-s-von").querySelectorAll("button").forEach(b=>b.classList.toggle("an",b.dataset.v===von));
  const kz=$("#nz-s-kz");if(kz&&document.activeElement!==kz)kz.value=von&&!nzAbs.includes(von)?von:"";
  $("#nz-s-gilt").querySelectorAll("button").forEach(b=>b.classList.toggle("an",b.dataset.g===nzGiltWahl));
  $("#nz-s-vonhint").textContent=von?`dieses Gerät merkt sich „${von}“`:nzAbs.length?"Wer schreibt? Einmal antippen":"Wer schreibt? Kürzel eintragen (ein Buchstabe)";
  $("#nz-s-sig").innerHTML=nzSig(von||nzAbs[0]||"");$("#nz-s-sig").style.visibility=von?"":"hidden";
  const info=$("#nz-s-info");   // eine Fehlermeldung verschwindet, sobald etwas geändert wird
  if(info.classList.contains("nz-s-fehler")&&(info.dataset.grund==="leer"?n>0:info.dataset.grund==="von"?!!von:true)){info.textContent="Leuchtet an der Wand, bis jemand „Gelesen“ tippt.";info.classList.remove("nz-s-fehler");delete info.dataset.grund;}
}
function nzSchreibAuf(){
  $("#nz-schreib").hidden=false;$("#nz-neu").classList.add("an");$("#nz-s-info").textContent="Leuchtet an der Wand, bis jemand „Gelesen“ tippt.";$("#nz-s-info").classList.remove("nz-s-fehler");
  nzSchreibStand();nzSchreibOrt();
  setTimeout(()=>$("#nz-s-text").focus(),60);
}
// unter den ✎-Knopf setzen, der Pfeil zeigt auf seine Mitte (auch nach dem Drehen des Geräts)
function nzSchreibOrt(){
  const box=$("#nz-s-box");box.style.maxHeight=box.style.overflowY="";
  if(box.offsetHeight>innerHeight-24){box.style.maxHeight=(innerHeight-24)+"px";box.style.overflowY="auto";}   // Handy quer: Knöpfe erreichbar
  const k=$("#nz-neu").getBoundingClientRect(), w=box.offsetWidth, da=k.width>0;   // Knopf nicht zu sehen: mittig, ohne Pfeil
  const left=da?Math.max(12,Math.min(innerWidth-w-12,k.left+k.width/2-w/2)):(innerWidth-w)/2;
  box.style.left=Math.round(left)+"px";box.style.top=Math.round(Math.min(da?k.bottom+14:innerHeight*.12,Math.max(12,innerHeight-box.offsetHeight-12)))+"px";
  box.style.setProperty("--pfeil",Math.round(k.left+k.width/2-left)+"px");box.classList.toggle("mitte",!da);
}
addEventListener("resize",()=>{if(offen("nz-schreib"))nzSchreibOrt();if(offen("nz-pop"))nzPopZeigen();});
function nzSchreibZu(){const w=$("#nz-schreib");if(w)w.hidden=true;$("#nz-neu")?.classList.remove("an");}
binde("#nz-neu","click",()=>{offen("nz-schreib")?nzSchreibZu():nzSchreibAuf();});
// höchstens 200 Zeichen (wie der Dienst zählt: ein Emoji ist ein Zeichen)
binde("#nz-s-text","input",()=>{
  const t=$("#nz-s-text"),z=[...t.value],zuviel=z.length-200;
  if(zuviel>0){const c=[...t.value.slice(0,t.selectionStart)].length, ab=Math.max(0,c-zuviel), vorn=z.slice(0,ab).join("");   // das zuletzt Eingefügte kürzen, nicht das Ende
    t.value=vorn+z.slice(Math.max(c,ab+zuviel)).join("");t.setSelectionRange(vorn.length,vorn.length);}
  if(isNight())wakeUntil=Math.max(wakeUntil,Date.now()+2*60000);   // nachts: solange getippt wird, bleibt die volle Ansicht
  nzSchreibStand();});
binde("#nz-s-gilt","click",e=>{const b=e.target.closest("button[data-g]");if(b){nzGiltWahl=b.dataset.g;nzSchreibStand();}});
binde("#nz-s-von","click",e=>{const b=e.target.closest("button[data-v]");if(b){store.set(NZ_VON,b.dataset.v);nzSchreibStand();}});
binde("#nz-s-von","input",e=>{
  if(e.target.id!=="nz-s-kz")return;
  const v=[...e.target.value.trim().toUpperCase()].slice(0,1).join(""), gut=NZ_KZ.test(v);   // nur ein Buchstabe
  e.target.value=gut?v:"";
  if(gut)store.set(NZ_VON,v);else if(!nzAbs.includes(store.get(NZ_VON,"")))store.set(NZ_VON,"");
  nzSchreibStand();});
binde("#nz-s-zu","click",nzSchreibZu);binde("#nz-s-ab","click",nzSchreibZu);
binde("#nz-schreib","click",e=>{if(e.target===e.currentTarget)nzSchreibZu();});
addEventListener("keydown",e=>{if(e.key!=="Escape")return;if(offen("nz-schreib"))nzSchreibZu();if(offen("nz-pop"))$("#nz-pop").hidden=true;});
binde("#nz-s-box","submit",async e=>{
  e.preventDefault();
  const text=$("#nz-s-text").value.replace(/\s+/g," ").trim(), von=store.get(NZ_VON,""), info=$("#nz-s-info"), los=$("#nz-s-los");
  const fehler=(t,grund="")=>{info.textContent=t;info.classList.add("nz-s-fehler");info.dataset.grund=grund;};
  if(!text.replace(NZ_UNSICHTBAR,"")){fehler("Bitte erst etwas schreiben.","leer");$("#nz-s-text").focus();return;}
  if(!NZ_KZ.test(von)||(nzAbs.length>=2&&!nzAbs.includes(von))){
    fehler(nzAbs.length>=2?`Bitte antippen, wer schreibt (${nzAbs.join(" oder ")}).`:nzAbs.length?"Bitte antippen, wer schreibt – oder ein neues Kürzel eintragen.":"Bitte das Kürzel eintragen, wer schreibt (ein Buchstabe).","von");return;}
  const bis=nzGiltWahl==="heute"?berlinMs(berlinDay(1),"00:00"):nzGiltWahl==="morgen"?berlinMs(berlinDay(2),"00:00"):null;
  los.disabled=true;nzBusy++;nzGen++;
  try{const d=await lichtCall("/notiz",{aktion:"neu",text,von,bis});nzListe=nzSauber(d?.notizen);nzAbsSetzen(d?.absender);
    if(typeof d?.id==="string")store.set(NZ_EIGEN,[...nzEigene().slice(-9),d.id]);   // diese Notiz stammt von hier
    $("#nz-s-text").value="";nzGiltWahl="offen";nzSchreibZu();toast("Notiz hängt an der Wand");}
  catch(e2){fehler("Nicht gespeichert: "+errTxt(e2));}
  finally{los.disabled=false;nzBusy--;nzGen++;nzZeigen();}
});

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
function renderNight(){
  dbVeraltet();
  const setz=setzT;
  setz("#nt-clock",nowHM());
  setz("#nt-date",new Date().toLocaleDateString("de-DE",{weekday:"long",day:"numeric",month:"long",timeZone:"Europe/Berlin"}));
  const it=(l,b,sub)=>`<div class="nt-it"><small>${l}</small><b>${b}</b>${sub?`<span>${sub}</span>`:""}</div>`;
  const rows=[];
  if(typeof wxState!=="undefined"&&wxState){const w=wxState;
    rows.push(it("Wetter",`${ico(w.code,w.day,WMO[w.code])}${w.temp}°`,w.morgen?`Morgen ${w.morgen.max}° / ${w.morgen.min}°${w.morgen.pp>=30?` · Regen ${w.morgen.pp} %`:""}`:""));}
  const now=Date.now();
  const frisch=typeof deps!=="undefined"&&now-depsOk<6*60000;   // nachts wird alle 2 min abgerufen: älter als 6 min gilt als veraltet
  const d=(frisch?deps:[]).filter(x=>!WEST.test(x.destination)&&!x.cancelled&&(x.realtimeDepartureTime||x.plannedDepartureTime)>now)[0];
  if(d){const t=d.realtimeDepartureTime||d.plannedDepartureTime;rows.push(it("S4 → Innenstadt",fmtT(t),`in ${Math.max(0,Math.round((t-now)/60000))} min`+(d.delayInMinutes>0?` · +${Math.round(d.delayInMinutes)}`:"")+(endetVorher(d)?(d.sev?" · Ersatzverkehr":` · nur bis ${esc(kurzEnde(d))}`):"")));}
  else rows.push(it("S4 → Innenstadt","–",frisch?"keine Abfahrt in Sicht":"Abfahrten gerade nicht abrufbar"));
  const fw=typeof fensterWarnung==="function"?fensterWarnung():null;
  if(fw)rows.push(it("Fenster offen",esc(fw.namen),`seit ${dauerTxt(now-fw.seit)}${fw.aussen!=null?` · draußen ${fw.aussen}°`:""}`));
  if(dienstDaten()){
    const n=dnOhnePause(dnGilt(dienstDaten().eintraege)).filter(e=>e.von).map(e=>({e,start:new Date(berlinMs(e.d,e.von))})).filter(x=>x.start.getTime()>now).sort((a,b)=>a.start-b.start)[0];
    if(n){const k=Math.round((new Date(n.e.d+"T12:00:00")-new Date(berlinDay()+"T12:00:00"))/864e5);
      const tag=k===0?"Heute":k===1?"Morgen":new Date(n.e.d+"T12:00:00").toLocaleDateString("de-DE",{weekday:"long"});
      rows.push(it("Nächster Dienst",`${esc(n.e.von)}–${esc(n.e.bis||"")}`,tag));}
  }
  const h=rows.join(""), el=$("#nt-rows");if(el&&el._html!==h){el.innerHTML=h;el._html=h;}   // alle 10 s: nur bei Änderung neu aufbauen
}
(function nachtTakt(){updateNight();setTimeout(nachtTakt,10000-Date.now()%10000+30);})();   // an der Minute ausgerichtet (Uhr der Nachtanzeige)

// Einbrennschutz: alle 2 min wandert die ganze Seite um 1 px (Bereich 7 × 6 px, kehrt nach 2 h zurück);
// die Nachtanzeige wandert sechsmal so weit, weil dort stundenlang dasselbe Bild steht
function schiebe(){
  const s=Math.floor(Date.now()/120000), tri=(n,p)=>{const k=n%(2*p);return k<=p?k:2*p-k;}, r=document.documentElement.style;
  r.setProperty("--sx",(tri(s,6)-3)+"px");r.setProperty("--sy",tri(s,5)+"px");
  katzinger();
}
schiebe();setInterval(schiebe,120000);

// Bildschirm wach halten (Safari ab iOS 16.4); wird beim Zurückkehren erneut angefordert
let wakeLock=null;
async function keepAwake(){
  if(!("wakeLock" in navigator)||document.hidden||wakeLock)return;
  try{wakeLock=await navigator.wakeLock.request("screen");wakeLock.addEventListener("release",()=>{wakeLock=null;});}catch{}
}
keepAwake();
document.addEventListener("visibilitychange",()=>{if(!document.hidden)keepAwake();});
// manche Safari-Versionen erlauben es erst nach einer Berührung
addEventListener("pointerdown",keepAwake,{passive:true});

/* ---------- Lage: Situationslogik für Fokus, Kacheln, „Wer ist wo“ (Heute, Nächste Tage) und Zeitleiste der Übersicht ----------
   Reine Funktionen (kein Seitenzugriff, mit festen Werten prüfbar): sieTag, dienstListe, wegZeiten, s4Stoerung,
   lageBerechnen(jetzt, daten) → {art, fokus (null: nichts steht an), kacheln, wahl, bus, zeitleiste, werwo}. lageDaten(jetzt) sammelt dafür den Stand
   der Seite – im Besuchsmodus ohne alles Private (Dienste, Termine, Homeoffice, Urlaub, Absenkung, ihr Status).
   Vorrang: DU_LOS (mit SIE_S4 = BEIDE) · SIE_S4 · HO_FRAGE · ABEND · TAG. */
const bTag=ms=>F_TAG.format(new Date(ms));                                   // Kalendertag (München) eines Zeitpunkts
const bMin=ms=>{const [h,m]=fmtT(ms).split(":").map(Number);return (h%24)*60+m;}; // Minuten seit Mitternacht (München)
const hmMin=rgMin;
const wTag=d=>new Date(d+"T12:00:00Z").getUTCDay();                             // 0 = Sonntag
const WT_KURZ=["So","Mo","Di","Mi","Do","Fr","Sa"], WT_LANG=["Sonntag","Montag","Dienstag","Mittwoch","Donnerstag","Freitag","Samstag"];
const tagKurz=d=>WT_KURZ[wTag(d)]+" "+dnTM(d);                                  // „Mo 07.12.“
const dauerKurz=m=>m<60?`${m} min`:`${Math.floor(m/60)} h ${String(m%60).padStart(2,"0")}`;
const rein=s=>String(s??"").replace(/\*\*|\^\^/g,"").trim();                    // fremde Texte: keine Auszeichnung
// **fett**, ^^orange^^ – nur in selbst gebauten Texten; alles wird vorher maskiert
const fett=s=>esc(s).replace(/\*\*(.+?)\*\*/g,"<b>$1</b>").replace(/\^\^(.+?)\^\^/g,'<span class="wa">$1</span>');
// „du“ und „sie“ als Symbol (Sprite #i-du/#i-sie in index.html) – überall dort, wo das Wort Beschriftung ist (Leiste
// „Wer ist wo“, Kacheln, Zeitleiste, Diensttage); in Fokus-Sätzen und Großbuchstaben-Kickern bleibt das Wort.
// Vorleseprogramme lesen „du“ bzw. „sie“ (aria-label), mit der Maus steht es als Hinweis daneben (title). Dahinter ein
// Leerzeichen: so bleibt auch der reine Text der Zeile lesbar („du frei · sie Büro“).
// Mit Vornamen (siehe unten): Symbol + Name an denselben Stellen (werMit), in Fokus-Sätzen und Kickern der Name statt des Worts
// („Wo arbeitet Kim nächste Woche?“, „MONTAG · ALEX KRANK · KIM BÜRO“); Sätze über beide („ihr habt beide frei“) bleiben.
// Bewusst unverändert: „bis du fortsetzt“ (Abrufpause) – spricht, wer gerade tippt, an, nicht die Person im Dienstplan.
// n: der Vorname (falls eingerichtet) – dann heißt das Symbol so (aria-label und title, ungekürzt)
function werSym(w,n){if(w!=="du"&&w!=="sie")return "";const t=n?esc(n):w;return `<svg class="wer" role="img" aria-label="${t}"><title>${t}</title><use href="#i-${w}"/></svg>`;}
/* ---------- Vornamen statt „du“/„sie“ (Seite „Dienst“, Bereich „Namen“) ----------
   Privat: verschlüsselt mit der Dienst-PIN zusammen mit der Homeoffice-Auswahl (/eigen/privat, Feld namen:{du,sie}), nur mit
   PIN-Daten und nie im Besuchsmodus sichtbar (namenSicht). Ohne Namen bleibt alles wie bisher (Symbol, „du“/„sie“).
   Je Name 1–20 Zeichen nach NFC: Buchstaben, Leerzeichen, Bindestrich, Apostroph; angezeigt höchstens NAME_ZEIGEN Zeichen
   (sonst mit „…“ gekürzt, der volle Name steht im title). Namen werden nur maskiert eingesetzt (esc/fett), nie als Muster. */
const NAME_MAX=20, NAME_ZEIGEN=12;
// → {wert: Name oder null (leer), fehler: "" oder Grund}
function namePruefen(roh){
  const s=String(roh??"").normalize("NFC").replace(/\s+/gu," ").trim();
  if(!s)return {wert:null,fehler:""};
  if([...s].length>NAME_MAX)return {wert:null,fehler:`höchstens ${NAME_MAX} Zeichen`};
  if(!/^[\p{L} '’-]+$/u.test(s)||!/\p{L}/u.test(s))return {wert:null,fehler:"nur Buchstaben, Leerzeichen, Bindestrich und Apostroph"};
  return {wert:s,fehler:""};
}
// gespeicherte Namen prüfen: {du, sie} (je Name oder null) bzw. null, wenn keiner gilt
function namenSauber(x){
  if(!x||typeof x!=="object")return null;
  const du=typeof x.du==="string"?namePruefen(x.du).wert:null, sie=typeof x.sie==="string"?namePruefen(x.sie).wert:null;
  return du||sie?{du,sie}:null;
}
const nameKurz=n=>{const z=[...String(n||"")];return z.length>NAME_ZEIGEN?z.slice(0,NAME_ZEIGEN-1).join("").replace(/[\s'’-]+$/u,"")+"…":z.join("");};
// Symbol und (falls eingerichtet) Name dahinter; gekürzt mit vollem Namen im title. Vorgelesen wird der Name einmal (am Symbol).
function werMit(w,namen){
  const n=namen&&(w==="du"||w==="sie")?namen[w]:null;if(!n)return werSym(w);
  const k=nameKurz(n);
  return werSym(w,n)+`<span class="wn"${k!==n?` title="${esc(n)}"`:""} aria-hidden="true">${esc(k)}</span>`;
}

/* ---------- Partnerin („sie“): Arbeitstage ----------
   Mo–Fr; Zeitfenster der S4 am Morgen und Rückkehr: Regeln (RG.sieAb, RG.sieBis, RG.sieZurueck; ohne Regeln kein
   Fenster und keine Rückkehrzeit). Kein Arbeitstag: Wochenende, Feiertag (Bayern), Urlaub laut Kalender
   (Titel enthält „Urlaub“ UND Farbe der Partnerin, terminWer = „zwei“), Homeoffice/frei/krank laut Wochenauswahl. Ohne Auswahl: Büro.
   Krank (K) zählt wie Homeoffice und frei als zu Hause: keine S4 im Fokus, keine Absenkung. */
const HO_ART={B:"Büro",H:"Homeoffice",F:"frei",K:"krank"}, HO_CODES=Object.keys(HO_ART);
// Termin mit „Urlaub“ im Titel – im Besuchsmodus ausgeblendet (von beiden: Arbeitsstatus)
function urlaubTitel(t){return !!t&&/urlaub/i.test(String(t.titel||""));}
function ohneUrlaub(cal){return cal&&Array.isArray(cal.termine)?{...cal,termine:cal.termine.filter(t=>!urlaubTitel(t))}:cal;}
const urlaubAm=(d,cal)=>(Array.isArray(cal?.termine)?cal.termine:[]).some(t=>t&&typeof t.d==="string"&&t.d<=d&&(typeof t.bis_d==="string"&&t.bis_d?t.bis_d:t.d)>=d
  &&urlaubTitel(t)&&terminWer(t.farbe)==="zwei");
// Auswahl {wochen:{Montag:{"1".."5":B|H|F|K}}} für einen Tag (null = nichts gewählt)
const hoWahlAm=(d,ho)=>{const w=ho?.wochen?.[dnMontag(d)], v=w&&typeof w==="object"?w[String(wTag(d))]:null;return HO_CODES.includes(v)?v:null;};
// k: B Büro · H Homeoffice · F frei · K krank (gewählt) · U Urlaub (Kalender) · FT Feiertag · WE Wochenende; fest = nicht wählbar
function sieTag(d,q={}){
  const wd=wTag(d);
  if(wd===0||wd===6)return {k:"WE",fest:true,txt:"Wochenende"};
  const ft=feiertag(d);if(ft)return {k:"FT",fest:true,txt:ft};
  if(urlaubAm(d,q.cal))return {k:"U",fest:true,txt:"Urlaub",kal:true};
  const w=hoWahlAm(d,q.ho);
  return w?{k:w,txt:HO_ART[w],wahl:true}:{k:"B",txt:"Büro",std:true};
}
const SIE_TXT={B:"Büro",H:"Homeoffice",F:"frei",K:"krank",U:"Urlaub",FT:"Feiertag",WE:"Wochenende"};

/* ---------- Du: Dienste, Losfahren, Rückkehr ---------- */
// Dienste mit Uhrzeit als Zeitspannen (ms), sortiert; gesperrte Tage und Tage ohne Uhrzeit zählen nicht (Anwesenheit unbekannt),
// Tage mit „K“ (krank) ebenso wenig
function dienstListe(priv){
  const hm=/^\d\d:\d\d$/;
  return dnOhnePause(dnGilt(priv?.eintraege)).filter(e=>e&&typeof e.d==="string"&&/^\d{4}-\d\d-\d\d$/.test(e.d)&&hm.test(e.von||"")&&hm.test(e.bis||"")&&!e.gesperrt)
    .map(e=>({e,d:e.d,a:berlinMs(e.d,e.von),b:berlinMs(e.ueber||e.bis<=e.von?dnPlus(e.d,1):e.d,e.bis)})).filter(s=>s.b>s.a).sort((x,y)=>x.a-y.a);
}
const dienstArt=s=>{const h=+s.e.von.slice(0,2);return h>=3&&h<11?"Frühdienst":h>=11&&h<18?"Spätdienst":"Nachtdienst";};
// Ankunft mit Puffer vor Beginn; Fahrzeit live vom Arbeitsweg-Dienst (nur 60 min vor der Ankunft), sonst die zuletzt
// gemessene, ohne Messung der Schätzwert. Puffer und Schätzwert: Regeln. Heimkehr = Dienstende + Fahrzeit.
function wegZeiten(s,weg={}){
  const ankunft=s.a-RG.wegVorlauf*60e3, li=weg&&weg.info&&weg.key===s.d+"|"+s.e.von&&Number.isFinite(Date.parse(weg.info.los))?weg.info:null;
  const min=li&&+li.minuten>0&&+li.minuten<240?Math.round(+li.minuten):+weg?.min>0&&+weg.min<240?Math.round(+weg.min):RG.wegSchaetz;
  return {ankunft,los:li?Date.parse(li.los):ankunft-min*60e3,heim:s.b+min*60e3,min,stau:li?Math.max(0,Math.round(+li.stau||0)):null,live:!!li};
}

/* ---------- S4-Störung (für Fokus, Zeitleiste und die Bus-Alternative) ----------
   Meldung der MVG zur S4 (laufend, Abschnitt Aubing–Marienplatz), Ausfall oder ab S4_SPAET Verspätung unter den nächsten vier
   Fahrten Richtung Innenstadt, oder rote Ampel (fährt nicht bis Marienplatz, Stammstrecke gesperrt). */
const S4_SPAET=10;
function s4Stoerung(zuege,meld,alarm){
  const z=(zuege||[]).slice(0,4), aus=z.filter(d=>d.cancelled), sp=z.filter(d=>!d.cancelled&&(+d.delayInMinutes||0)>=S4_SPAET);
  const m=(meld||[]).find(x=>x&&isS4(x)&&x.type==="INCIDENT"&&isNow(x)&&onSeg(x)), rot=!!alarm&&alarm.l==="rot";
  if(!aus.length&&!sp.length&&!m&&!rot)return null;
  const max=Math.max(0,...z.filter(d=>!d.cancelled).map(d=>Math.round(+d.delayInMinutes||0)));
  // Grund kurz: „S4: Verspätungen wegen Weichenstörung in Pasing“ → „Weichenstörung in Pasing“
  const kurzG=t=>{const x=rein(t).replace(/^(S\d+\s*[,/+&und ]*)+:\s*/i,"").replace(/^(Verspätungen|Ausfälle|Einschränkungen|Behinderungen)(\s+und\s+\S+)?\s+(wegen|durch|aufgrund)\s+(einer|eines|einem)?\s*/i,"");return x?x.charAt(0).toUpperCase()+x.slice(1):"";};
  const grund=m?kurzG(m.title)||"Störung":rot?alarm.t:aus.length?"S4 fällt aus":`Verspätungen bis ${max} min`;
  const teile=[aus.length?(aus.length===1?`${fmtT(aus[0].plannedDepartureTime||depT(aus[0]))} fällt aus`:`${aus.length} Ausfälle`):"",max>=5?`Verspätungen bis ${max} min`:"",rot&&m?alarm.t:""].filter(Boolean);
  return {grund,text:teile.join(" · "),aus:aus.length,max,meldung:!!m};
}

/* ---------- lageBerechnen: was ist jetzt wichtig? ----------
   daten (siehe lageDaten): besuch, priv (Dienste), cal (Termine), ho (Homeoffice-Auswahl), hoGeladen, pin (PIN fehlt),
   weg {info,key,min}, zuege (S4 Richtung Innenstadt), deps {frisch,ok,fehler}, alarm (depAlarm), stoerung (s4Stoerung),
   bus (busAktuell), wx {satz,heute,morgen}, regen {t,p,schnee}, kino [{t,titel,kino}] (nur Merkliste),
   programm [{t,titel,ort}] (Bergson heute, nur Merkliste), progNext {titel,start,t,ort}, abs {aktiv,naechste};
   für „Nächste Tage“: merk {Tag: [{art,t,titel,ort}]}. P+R steht nur auf der eigenen Seite (js/pr.js), nicht in der Übersicht. */
function lageBerechnen(jetzt,q){
  q=q||{};
  const heute=bTag(jetzt), morgen=dnPlus(heute,1), min=bMin(jetzt), wd=wTag(heute), endeHeute=berlinMs(morgen,"00:00");
  const mitPriv=!q.besuch&&!!q.priv, sieInfo=mitPriv;   // „sie“ nur mit PIN und nie im Besuchsmodus
  // Vornamen (q.namen, nur mit PIN und nie im Besuchsmodus): in Sätzen gekürzt statt „du“/„sie“; ohne Namen alles wie bisher
  const namen=mitPriv?namenSauber(q.namen):null, nDu=namen?.du?nameKurz(namen.du):"", nSie=namen?.sie?nameKurz(namen.sie):"";
  // Besuchsmodus: Termine bleiben, nur Urlaub (von beiden) nicht – Arbeitsstatus; keine Homeoffice-Auswahl
  const qs={cal:q.besuch?ohneUrlaub(q.cal):q.cal,ho:q.besuch?null:q.ho};
  const sieH=sieTag(heute,qs);
  const dl=mitPriv?dienstListe(q.priv):[];
  const lauf=dl.find(s=>s.a<=jetzt&&s.b>jetzt)||null, naechster=dl.find(s=>s.a>jetzt)||null;
  const wz=naechster?wegZeiten(naechster,q.weg):null;
  // Wie lange bist du noch krank bzw. frei? duArt: dein Tag (krank, Dienst – auch ein Nachtdienst vom Vortag –, offen = gesperrt/„Änd“,
  // sonst frei). duBis(d,art): „ bis morgen“ / „ bis Fr“ (in den nächsten 6 Tagen) / „ bis Fr TT.MM.“ – der letzte Tag der Folge
  // gleicher Tage ab d; leer, wenn sie nur diesen einen Tag dauert. „frei“ nur, wenn der Plan danach wieder etwas nennt
  // (sonst ist das Ende offen), höchstens 60 Tage voraus.
  const ein=mitPriv&&Array.isArray(q.priv.eintraege)?q.priv.eintraege.filter(e=>e&&typeof e==="object"&&typeof e.d==="string"):[];
  const planEnde=ein.reduce((m,e)=>e.d>m?e.d:m,"");
  const duArt=d=>{const es=ein.filter(e=>e.d===d);if(es.some(dnKrank))return "krank";const t0=berlinMs(d,"00:00");
    return dl.some(s=>s.d===d||(s.d<d&&s.b>t0))?"dienst":es.some(e=>e.gesperrt||dnAend(e))?"offen":"frei";};
  const duBis=(d,art)=>{
    if(!mitPriv||duArt(d)!==art)return "";
    let l=d;for(let i=1;i<=60;i++){const x=dnPlus(d,i);if(x>planEnde||duArt(x)!==art){if(x>planEnde&&art==="frei")return "";break;}l=x;if(i===60)return "";}
    return l===d?"":l===morgen?" bis morgen":l<=dnPlus(heute,6)?" bis "+WT_KURZ[wTag(l)]:" bis "+tagKurz(l);};
  const zuege=Array.isArray(q.zuege)?q.zuege:[], st=q.stoerung||null, alarm=q.alarm||null, deps=q.deps||{};
  const mz=t=>Math.max(0,Math.round((t-jetzt)/60000));
  const passend=zuege.find(d=>!d.cancelled&&!endetVorher(d))||null;
  // keine passende Fahrt, weil die nächste fahrende S4 vor dem Marienplatz endet (z. B. nur bis Pasing): diese Fahrt
  const kurzErste=passend?null:(d=>d&&endetVorher(d)?d:null)(zuege.find(d=>!d.cancelled));
  const kurzBis=d=>d.sev?"Ersatzverkehr statt S-Bahn":`nur bis ${rein(kurzEnde(d))}`;
  const planT=d=>d.plannedDepartureTime||depT(d);
  // S4-Fenster am Morgen (Zeiten: Regeln) – mit PIN nur an ihren Bürotagen, ohne PIN Mo–Fr ohne Feiertage
  const s4Tag=sieInfo?sieH.k==="B":wd>=1&&wd<=5&&!feiertag(heute);
  const s4Fenster=s4Tag&&!!RG.sieAb&&!!RG.sieBis&&min>=hmMin(RG.sieAb)&&min<hmMin(RG.sieBis);
  const duLos=!!(wz&&naechster.a-jetzt<=3*3600e3&&jetzt<Math.max(wz.los+15*60e3,wz.ankunft));   // überfällig: bis zur Ankunft rot „jetzt“

  // eine S4-Fahrt, überall gleich (auch bei Störung): o „S4 <Ziel> · <Planzeit>“, w die Minuten bis zur Abfahrt, u „Gl. 2 ·
  // pünktlich“ bzw. „Gl. 2 · +N min“ (orange, ab 1 min) bzw. „fällt aus“ (rot). Die passende Fahrt ist grün umrandet; endet sie
  // vor dem Marienplatz, steht rot „nur bis …“. Gezeigt wird sie als kleine Abfahrt in einer Zeile (f, app.js fokusZeigen):
  // Minuten, Planzeit, Abweichung – Gleis und Quelle einmal dahinter.
  const s4Kachel=d=>{
    const kurz=endetVorher(d)&&!d.cancelled, sp=Math.round(+d.delayInMinutes||0), hl=d===passend;
    const o=`S4 ${rein(kurz?kurzEnde(d):d.destination)} · ${fmtT(planT(d))}`;
    const f={zeit:fmtT(planT(d)),sp:d.cancelled?0:sp,aus:!!d.cancelled,kurz:kurz?rein(kurzEnde(d)):"",gl:d.platform?rein(String(d.platform)):"",db:!!d.db,rt:!!d.realtime};
    if(d.cancelled)return {o,w:mz(planT(d))+"′",u:"fällt aus",kl:"aus",ziel:"s4",f};
    return {o,w:mz(depT(d))+"′",wkl:sp>0?"late":"",f,
      u:[d.platform?"Gl. "+rein(d.platform):"",sp>0?`^^+${sp} min^^`:kurz?"":d.realtime?"pünktlich":"laut Fahrplan",kurz?`nur bis ${rein(kurzEnde(d))}`:"",d.db?"Quelle DB":""].filter(Boolean).join(" · "),
      kl:[hl?"hl":"",hl&&sp>0?"wa":"",kurz?"kurz":""].filter(Boolean).join(" "),ziel:"s4"};
  };
  // Untertitel bei Störung: „07:14 fällt aus · 07:24 kommt 12 min später · Verspätungen bis 20 min“
  const stSub=()=>{const t=[];for(const d of zuege.slice(0,3)){if(t.length>=2)break;
      if(d.cancelled)t.push(`${fmtT(planT(d))} fällt aus`);else if((+d.delayInMinutes||0)>=5)t.push(`${fmtT(planT(d))} ^^kommt ${Math.round(d.delayInMinutes)} min später^^`);}
    if(st&&st.max>=5)t.push(`Verspätungen bis ${st.max} min`);return [...new Set(t)].join(" · ")||st?.text||"";};
  // kurz, wenn die Fahrten schon in den Kacheln stehen: nur das Ausmaß („Verspätungen bis 20 min“) bzw. der Meldungstext
  // (gezeigt: die Fahrten in den Kacheln). Ab 5 min Verspätung steht statt des Meldungstexts das Ausmaß – dann dazu, was der Text
  // sonst noch sagt und keine Kachel zeigt: die rote S4-Ampel und Ausfälle unter den nächsten 4 Fahrten
  const stKurz=(grund,gezeigt=[])=>{if(!st)return "";
    const t=[grund?rein(st.grund||""):""];
    if(st.max>=5){t.push(`Verspätungen bis ${st.max} min`);
      if(alarm&&alarm.l==="rot"&&alarm.t&&!String(st.grund||"").includes(alarm.t))t.push(rein(alarm.t));
      for(const d of zuege.slice(0,4))if(d.cancelled&&!gezeigt.includes(d))t.push(`${fmtT(planT(d))} fällt aus`);}
    else{const a1=st.aus===1&&zuege.slice(0,4).some(d=>d.cancelled&&gezeigt.includes(d));   // der eine Ausfall steht schon in einer Kachel
      t.push(...rein(st.text||"").split(" · ").filter(x=>!(a1&&/^\d\d:\d\d fällt aus$/.test(x))));}
    return [...new Set(t.filter(Boolean))].join(" · ");};
  // eine Fahrt kurz (für „auch …“ unter den Kacheln): „07:24“, „07:32 ^^(+8)^^“, „07:24 fällt aus“, „07:24 nur bis Pasing“
  const fahrtKurz=d=>{const sp=Math.round(+d.delayInMinutes||0);
    return fmtT(planT(d))+(d.cancelled?" fällt aus":endetVorher(d)?` nur bis ${rein(kurzEnde(d))}`:sp>0?` ^^(+${sp})^^`:"")+(d.db&&!d.cancelled?" (DB)":"");};
  // „auch …“ für mehrere Fahrten: gleiche Zusätze zusammen („auch 07:19, 07:29 nur bis Pasing“, „07:10, 07:20 fallen aus“)
  const auchFahrten=ds=>{const g=[];for(const d of ds){const f=fahrtKurz(d), t=f.slice(0,5), r=f.slice(5), l=g[g.length-1];if(l&&r&&l.r===r)l.t.push(t);else g.push({t:[t],r});}
    return "auch "+g.map(x=>x.t.join(", ")+(x.t.length>1&&x.r===" fällt aus"?" fallen aus":x.r)).join(", ");};
  const busListe=st&&Array.isArray(q.bus)?q.bus.filter(x=>x&&Array.isArray(x.ab)&&x.ab.length).map(x=>({linie:x.linie,halt:x.halt,ziel:x.ab[0].ziel,t:x.ab[0].t,weitere:x.ab.slice(1,3).map(d=>d.t)})):null;
  const pinKachel=q.pin?{o:"Dienste & Homeoffice",w:"PIN",u:"antippen zum Freischalten",ziel:"dienst",kl:"pin",pin:true}:null;

  // den ganzen Tag zu Hause? du: krank, frei, Urlaub (Eintrag ohne Uhrzeit) – nicht bei Dienst (auch Nachtdienst vom Vortag), gesperrt,
  // „Änd“ oder jenseits des Plans; beide: dazu sie nicht im Büro (Homeoffice zählt mit). Für den grünen Schimmer und die Kachel.
  const duDa=d=>{const es=ein.filter(e=>e.d===d);if(es.some(dnKrank))return true;
    const t0=berlinMs(d,"00:00");if(dl.some(s=>s.d===d||(s.d<d&&s.b>t0)))return false;
    return !es.some(e=>e.gesperrt||dnAend(e))&&(es.length>0||d<=planEnde);};
  const beideDa=d=>mitPriv&&duDa(d)&&sieTag(d,qs).k!=="B";
  let art="TAG", fokus, kacheln=[], wahl=null, bus=null;
  // ---- 1. DU_LOS / BEIDE
  if(duLos){
    const lm=mz(wz.los), vorbei=lm===0, beide=s4Fenster&&sieInfo;   // weniger als 30 s: „jetzt“ (sonst stünde „in 0 min“ da)
    const auto=wz.live?`Auto ${wz.min} min${wz.stau?(wz.stau>=10?` · ^^+${wz.stau} min Stau^^`:` · +${wz.stau} min Stau`):" · frei"}`:`Auto ca. ${wz.min} min`;
    if(beide){
      art="BEIDE";
      const sm=passend?mz(depT(passend)):null;
      // zwei S4-Kacheln: die erste Fahrt und ihre passende (steht die passende weiter hinten, ersetzt sie die zweite); die nächste
      // nicht gezeigte Fahrt steht kurz unter der letzten Kachel („auch 07:24“); liegt die passende weiter hinten, alle übersprungenen
      // davor (höchstens zwei, z. B. „auch 07:10 fällt aus, 07:20 nur bis Pasing“) – die Zeitleiste wiederholt die S4 hier nicht
      const ip=zuege.indexOf(passend), zk=ip>1?[zuege[0],passend]:zuege.slice(0,2), zr=zuege.filter(d=>!zk.includes(d)).slice(0,Math.min(2,Math.max(1,ip-1)));
      fokus={lab:st?`Ihr müsst beide los · S4 gestört`:"Ihr müsst beide los",kl:st||vorbei?"rot":"wa",ziel:"dienst",
        titel:`${nDu||"Du"} ${vorbei?"**jetzt**":`in **${dauerKurz(lm)}**`} · ${nSie||"sie"} ${sm==null?(kurzErste?`– S4 ${kurzBis(kurzErste)}`:"– S4 unklar"):sm===0?"**jetzt**":`in **${sm} min**`}`,
        // die einzelnen Fahrten stehen in den Kacheln darunter, Glätte im Warnband – hier nur Fahrt mit dem Auto und Störung bzw. Hinweis
        // der S4 (die Zeitleiste wiederholt Losfahren und S4 nicht)
        sub:[auto,st?stKurz(true,[...zk,...zr]):alarm?rein(alarm.t):"S4 ohne Störung"].filter(Boolean).join(" · ")};
      const ks=zk.map(d=>s4Kachel(d));
      if(zr.length&&ks.length)ks[ks.length-1]={...ks[ks.length-1],u:[ks[ks.length-1].u,auchFahrten(zr)].filter(Boolean).join(" · "),auch:auchFahrten(zr)};
      kacheln=[{o:nDu?nDu+" · Auto":"Dein Auto",...(nDu?{wer:"du",ow:"· Auto"}:{}),w:vorbei?"jetzt":lm+"′",u:`losfahren ${fmtT(wz.los)} · an ${fmtT(wz.ankunft)}`,
        kl:"hl",wkl:vorbei?"rot":wz.stau>=10?"late":"",ziel:"dienst"},...ks];
      if(busListe&&busListe.length)bus=busListe;
    }else{
      art="DU_LOS";
      fokus={lab:`Gleich los · ${dienstArt(naechster)} ${naechster.e.von}`,kl:vorbei?"rot":"wa",ziel:"dienst",
        titel:vorbei?"**Jetzt losfahren!**":`Losfahren in **${dauerKurz(lm)}**`,
        // Fahrzeit (mit Stau) und Ankunft stehen in den Kacheln, Glätte im Warnband
        sub:`${wz.live?"":"ca. "}um ${fmtT(wz.los)}`};
      kacheln=[{o:"Fahrzeit · Auto",w:`${wz.min} min`,u:wz.live?(wz.stau?`^^davon ${wz.stau} min Stau^^`:"Verkehr frei"):"geschätzt · live ab 60 min vorher",kl:"hl",wkl:wz.stau>=10?"late":"",ziel:"dienst"},
        {o:"Ankunft",w:fmtT(wz.ankunft),u:`Dienst ${naechster.e.von} · ${RG.wegVorlauf} min Puffer`,ziel:"dienst"}];
    }
  }
  // ---- 2. SIE_S4 (ohne PIN: öffentliche S4 Mo–Fr im Zeitfenster der Regeln)
  else if(s4Fenster){
    art="SIE_S4";
    let lab=sieInfo?(nSie?`S4 für ${nSie} · gleich los`:"Ihre S4 · gleich los"):"S4 → Innenstadt · ab Aubing", kl="";
    const fuer=sieInfo&&nSie?`S4 für ${nSie}`:"";   // mit Namen: für wen die S4 ist, steht auch bei Störung im Kopf
    if(st){lab=`${fuer?fuer+" gestört":"S4 gestört"} · ${st.grund}`;kl="rot";}else if(alarm){lab=(fuer?fuer+" · ":"")+alarm.t;kl=alarm.l==="rot"?"rot":"wa";}
    if(passend){const m=mz(depT(passend));
      fokus={lab,kl,ziel:"s4",titel:m===0?"S4 fährt **jetzt**":`Nächste S4 in **${m} min**`,
        // Zeit, Gleis und Verspätung der Fahrt stehen in der grün umrandeten Kachel darunter
        sub:st?stKurz(false,zuege.slice(0,3)):alarm?rein(alarm.s):"keine Störung"};}
    else if(kurzErste){const m=mz(depT(kurzErste));   // S4 fährt, aber nicht bis Marienplatz: die Fahrten stehen mit „nur bis …“ in den Kacheln
      fokus={lab,kl,ziel:"s4",titel:`${m===0?"S4 fährt **jetzt**":`Nächste S4 in **${m} min**`} · ${kurzBis(kurzErste)}`,sub:st?stSub():rein(alarm?.s)};}
    else fokus={lab,kl,ziel:"s4",titel:deps.frisch?(zuege.length?"Die nächsten S4 fallen aus":"Keine S4 in Sicht"):deps.ok||deps.fehler?"Abfahrten gerade nicht abrufbar":"Lade Abfahrten …",sub:st?stSub():rein(alarm?.s)};
    kacheln=zuege.slice(0,3).map(d=>s4Kachel(d));
    if(busListe&&busListe.length)bus=busListe;
  }
  // ---- 3. HO_FRAGE: übers Wochenende (Fr ab ihrer Rückkehr bis Mo vor ihrem Fenster, laut Regeln), mit PIN, nächste Woche nicht vollständig gewählt
  else if(sieInfo&&q.hoGeladen&&((wd===5&&!!RG.sieZurueck&&min>=hmMin(RG.sieZurueck))||wd===6||wd===0||(wd===1&&!!RG.sieAb&&min<hmMin(RG.sieAb)))
    &&(()=>{const mo=wd===1?heute:dnPlus(dnMontag(heute),7);wahl=hoWoche(mo,wd===1?"Homeoffice diese Woche":"Homeoffice nächste Woche",jetzt,qs.ho,qs.cal);return wahl.offen>0;})()){
    art="HO_FRAGE";
    const frei=wahl.tage.filter(t=>!t.fest).length;
    // Was offen ist, steht einmal im Untertitel; „ohne Auswahl gilt Büro“ einmal unten im Kasten (ohne eigenen Kopf, ohneKopf)
    const offenT=wahl.tage.filter(t=>!t.fest&&!t.wahl&&!t.vorbei).map(t=>WT_KURZ[wTag(t.d)]), urlT=wahl.tage.filter(t=>t.k==="U").map(t=>`${WT_KURZ[wTag(t.d)]} Urlaub laut Kalender`);
    // montags vor ihrem Fenster geht es um diese Woche (mo = heute)
    fokus={lab:wd===1?"Diese Woche planen":"Nächste Woche planen",kl:"lila",ziel:"dienst",titel:`Wo arbeitet ${nSie||"sie"} **${wd===1?"diese":"nächste"} Woche?**`,
      sub:[wahl.offen>=frei?"Noch nichts gewählt · einmal antippen pro Tag":`${offenT.join(", ")} noch offen`,...urlT].join(" · ")};
    wahl.ohneKopf=true;
    wahl.tipp="Ohne Auswahl gilt Büro (S4 morgens groß) · jederzeit änderbar unter „Dienst“ · nur mit PIN";
  }
  else wahl=null;
  // Kacheln für Abend und Tag: nur, was nicht schon in „Heute“, „Nächste Tage“ oder rechter Spalte steht (keine Doppelungen)
  // kino, evs: Treffer der eigenen Merkliste von heute – Kino (mit Kino-Events) und Bergson; das ganze Programm steht unter „Freizeit“
  const kino=Array.isArray(q.kino)?q.kino:[], evs=Array.isArray(q.programm)?q.programm:[];
  const pSp=passend?Math.round(+passend.delayInMinutes||0):0;
  // Enden alle nächsten S4 vor dem Marienplatz (Bauarbeiten, Sperrung der Stammstrecke), gibt es keine passende Fahrt: dann die
  // nächste fahrende S4 mit „nur bis …“ (rot) statt nur „–“ und „Störung“; fallen alle aus, steht der Grund („S4 fällt aus“)
  const kS4=()=>{
    if(!passend&&kurzErste){const sp=Math.round(+kurzErste.delayInMinutes||0);
      return {o:"S4 → Innenstadt",w:fmtT(depT(kurzErste)),u:[kurzBis(kurzErste),sp>0?`+${sp} min`:""].filter(Boolean).join(" · "),wkl:sp>0?"late":"",kl:"kurz",ziel:"s4",kz:true};}
    // kz: Katzinger wird ungeduldig (katzinger.js) – nächste Fahrt fällt aus oder endet vorher, passende Fahrt ab +5 min
    return {o:"S4 → Innenstadt",w:passend?fmtT(depT(passend)):"–",u:st?(passend?"Störung":rein(st.grund)||"Störung"):alarm?rein(alarm.t):passend?(pSp>0?`^^+${pSp} min^^`:"keine Störung")
      :deps.ok&&Date.now()-deps.ok<180000?"keine Abfahrt in Sicht":deps.ok||deps.fehler?"Abfahrten nicht abrufbar":"Lade Abfahrten …",wkl:st?"rot":pSp>0?"late":"",ziel:"s4",kz:pSp>=5||zuege[0]?.cancelled===true};};
  // nächster Dienst nur, wenn er nicht schon unter „Heute“/„Nächste Tage“ steht (heute und 4 Tage) – z. B. nach dem Urlaub
  const kFern=()=>{if(!naechster||naechster.d<=dnPlus(heute,WW_TAGE-1))return null;
    return {o:nDu?nDu+" · nächster Dienst":"Dein nächster Dienst",...(nDu?{wer:"du",ow:"· nächster Dienst"}:{}),w:`${WT_KURZ[wTag(naechster.d)]} ${naechster.e.von}`,u:`${tagKurz(naechster.d)} · ${dienstArt(naechster)} bis ${naechster.e.bis}`,ziel:"dienst"};};
  // nächster gemeinsamer freier Tag – nur, wenn unter „Heute“/„Nächste Tage“ (heute und 4 Tage) keiner liegt; gesucht wird, so weit
  // der Dienstplan reicht (ohne Homeoffice-Auswahl gilt an Werktagen Büro)
  const kGemeinsam=()=>{if(!mitPriv)return null;
    for(let i=0;i<WW_TAGE;i++)if(beideDa(dnPlus(heute,i)))return null;
    for(let i=WW_TAGE;i<=60;i++){const d=dnPlus(heute,i);if(d>planEnde)break;
      if(beideDa(d))return {o:"Gemeinsam frei",w:tagKurz(d),u:`in ${i} Tagen`,kl:"gf",ziel:"dienst"};}
    return null;};
  // „Als Nächstes“ mit Countdown: der früheste Zeitpunkt von heute (Losfahren, Feierabend, Termin, Merkliste); null, wenn heute
  // nichts mehr ansteht
  const ftH=feiertag(heute)||"";
  const alsNaechstes=()=>{
    const kand=[], wann=t=>{const m=mz(t);return m<=0?"**jetzt**":`in **${dauerKurz(m)}**`;};
    if(mitPriv){
      if(lauf)kand.push({t:lauf.b,titel:`${nDu?nDu+": ":""}Feierabend ${wann(lauf.b)}`,sub:`${dienstArt(lauf)} bis ${lauf.e.bis}`,ziel:"dienst"});
      const dh=dl.find(s=>s.a>jetzt&&s.a<endeHeute);
      // Losfahren bis zum Ende des Losfahr-Fensters (wie DU_LOS: bis zur Ankunft), danach bis zum Beginn „Dienstbeginn in …“
      if(dh){const w=wegZeiten(dh,q.weg);
        if(jetzt<Math.max(w.los+15*60e3,w.ankunft))kand.push({t:w.los,titel:`${nDu?nDu+": ":""}Losfahren ${wann(w.los)}`,sub:`${dienstArt(dh)} ${dh.e.von}–${dh.e.bis} · Auto ${w.live?"":"ca. "}${w.min} min`,ziel:"dienst"});
        else kand.push({t:dh.a,titel:`${nDu?nDu+": ":""}Dienstbeginn ${wann(dh.a)}`,sub:`${dienstArt(dh)} ${dh.e.von}–${dh.e.bis}`,ziel:"dienst"});}
    }
    for(const t of Array.isArray(qs.cal?.termine)?qs.cal.termine:[]){
      if(!t||t.d!==heute||t.ganztag||!/^\d\d:\d\d$/.test(t.von||""))continue;
      if(urlaubTitel(t)&&(!sieInfo||terminWer(t.farbe)==="zwei"))continue;   // wie „Nächste Tage“: ohne PIN kein Urlaub
      const a=berlinMs(t.d,t.von);if(a<=jetzt)continue;
      kand.push({t:a,titel:`${rein(t.titel)||"Termin"} ${wann(a)}`,sub:`um ${t.von}${/^\d\d:\d\d$/.test(t.bis||"")&&(t.bis_d||t.d)===t.d?" · bis "+t.bis:""}`,ziel:"dienst"});
    }
    const k=kino.find(x=>x.t>jetzt);
    if(k){const mehr=kino.filter(x=>x!==k&&x.titel===k.titel&&x.t>k.t).slice(0,2).map(x=>fmtT(x.t));
      kand.push({t:k.t,titel:`${rein(k.titel)} ${wann(k.t)}`,sub:[rein(k.kino),"um "+fmtT(k.t),mehr.length?"auch "+mehr.join(", "):""].filter(Boolean).join(" · "),ziel:"freizeit",lila:true});}
    const e=evs.find(x=>x.t>jetzt);
    if(e)kand.push({t:e.t,titel:`${rein(e.titel)} ${wann(e.t)}`,sub:[rein(e.ort),"um "+fmtT(e.t)].filter(Boolean).join(" · "),ziel:"freizeit",lila:true});
    const n=kand.sort((a,b)=>a.t-b.t)[0];
    return n?{lab:["Als Nächstes",ftH].filter(Boolean).join(" · "),kl:n.lila?"lila":"",ziel:n.ziel,titel:n.titel,sub:n.sub}:null;
  };
  // ruhig: mit PIN-Daten steht heute nichts mehr an – dann gibt es keinen Fokus (fokus = null, keine Meldung „nichts geplant“);
  // wer wann wo ist, steht darunter unter „Heute“ und „Nächste Tage“
  let ruhig=false;
  // ---- 4. ABEND (ab 17 Uhr): Merkliste-Kino heute, nächster Merkliste-Treffer im Programm, sonst mit PIN „Als Nächstes“, ohne PIN „Morgen“ (Wetter)
  if(!fokus&&min>=17*60){
    art="ABEND";
    const k=kino[0], ev=q.progNext;
    if(k){const mehr=kino.filter(x=>x!==k&&x.titel===k.titel).slice(0,2).map(x=>fmtT(x.t));
      fokus={lab:"Heute Abend · Merkliste",kl:"lila",ziel:"freizeit",titel:`**${rein(k.titel)}** um ${fmtT(k.t)}`,sub:[rein(k.kino),mehr.length?"auch "+mehr.join(", "):""].filter(Boolean).join(" · ")};}
    else if(ev){fokus={lab:"Merkliste · demnächst",kl:"lila",ziel:"freizeit",titel:`**${rein(ev.titel)}**`,sub:[(ev.start===heute?"heute":ev.start===morgen?"morgen":tagKurz(ev.start))+(Number.isFinite(ev.t)?" "+fmtT(ev.t):""),rein(ev.ort)].filter(Boolean).join(" · ")};}
    // mit PIN: was morgen ist (Dienst, Büro), steht unter „Nächste Tage“ – hier nur noch, was heute noch ansteht
    else if(mitPriv){fokus=alsNaechstes();ruhig=!fokus;}
    else fokus={lab:`Morgen · ${WT_LANG[wTag(morgen)]}`,kl:"mu",ziel:"wetter",
      titel:q.wx?.morgen?`Morgen **${q.wx.morgen.max}° / ${q.wx.morgen.min}°**`:"Morgen",sub:q.wx?.morgen?(q.wx.morgen.pp>=30?`Regen ${q.wx.morgen.pp} %`:"trocken"):""};
    // hier nur die PIN-Kachel (ohne PIN), ein ferner nächster Dienst und der nächste gemeinsame freie Tag
    kacheln=[pinKachel,kFern(),kGemeinsam()].filter(Boolean);
  }
  // ---- 5. TAG: „Als Nächstes“ mit Countdown; Wetter steht oben, wer wo ist, in der Leiste
  if(!fokus&&!ruhig){
    art="TAG";
    fokus=alsNaechstes();
    if(!fokus&&!mitPriv){
      // mit PIN bleibt der Fokus leer (ruhiger Tag); ohne PIN und im Besuchsmodus: Wetter-Satz wie bisher („Heute trocken bis 14 Uhr“; Substantive wie „Regen“ bleiben groß)
      const s=q.wx&&q.wx.satz, kl=x=>x&&/^(Trocken|Klar|Überwiegend|Teils|Bedeckt|Leichter|Starker|Gefrierender|Heftige)(?![\wäöüß])/.test(x)?x.charAt(0).toLowerCase()+x.slice(1):x;
      fokus={lab:[WT_LANG[wd],ftH].filter(Boolean).join(" · "),kl:"",ziel:"wetter",
        titel:s?`Heute **${kl(s.t)}**`:`**${WT_LANG[wd]}**, ${new Date(jetzt).toLocaleDateString("de-DE",{day:"numeric",month:"long",timeZone:"Europe/Berlin"})}`,
        sub:[s&&s.s&&s.s!=="trocken"?s.s:"",q.wx&&q.wx.heute?`heute ${q.wx.heute.max}° / ${q.wx.heute.min}°`:""].filter(Boolean).join(" · ")};
    }
    kacheln=[pinKachel,kS4(),kFern(),kGemeinsam()].filter(Boolean).slice(0,3);
  }
  /* ---- Wer ist wo: heute und die nächsten Tage (WW_TAGE), je Person eine Zeile – die eine Stelle der Übersicht für Dienst und
     Büro. Nur mit PIN-Daten und nie im Besuchsmodus (sonst null). Je Feld: k (Farbe), w (groß), s (klein, Liste).
     du: Dienst („Früh“ mit Zeiten; heute dazu „los …“ bzw. „zurück ~…“, morgen „los …“), krank/frei (heute mit „bis Fr“),
     gesperrt, geändert, ein Eintrag ohne Uhrzeit mit seinem Namen, „–“ jenseits des Plans. sie: wie sieTag. ---- */
  const werwo=!mitPriv?null:(()=>{
    const gemessen=+q.weg?.min>0&&+q.weg.min<240, kurzA=s=>dienstArt(s).replace(/dienst$/,"");
    const tage=[], du=[], sie=[];
    for(let i=0;i<WW_TAGE;i++){
      const d=dnPlus(heute,i), t0=berlinMs(d,"00:00"), es=ein.filter(e=>e.d===d), ds=dl.filter(s=>s.d===d);
      tage.push({d});
      const los=w=>`los ${w.live||gemessen?"":"ca. "}${fmtT(w.los)}`, zur=w=>`zurück ~${fmtT(w.heim)}`;
      // Nachtdienst vom Vortag, der erst an diesem Tag endet (über Mitternacht); heute geht er samt Heimweg einem späteren
      // Dienst vor (der steht dann als „+1 weiterer“ dahinter)
      const nv=(ds.length?(!i?dl.find(s=>s.d<d&&s.b>t0&&wegZeiten(s,q.weg).heim>jetzt):null):dl.find(s=>s.d<d&&s.b>t0))||null;
      let x;
      if(es.some(dnKrank))x={k:"fr",w:"krank",s:i?[]:[duBis(d,"krank").trim()]};
      else if(ds.length||nv){
        // heute: der Dienst, der noch läuft oder kommt, sonst der letzte
        const s=nv||(i?ds[0]:ds.find(y=>y.b>jetzt)||ds[ds.length-1]), w=wegZeiten(s,q.weg), zeit=`${s.e.von}–${s.e.bis}`;
        const t=nv?["bis "+s.e.bis]:[zeit];
        if(!i){
          if(s.a>jetzt)t.push(los(w));
          else if(jetzt<w.heim){t[0]="bis "+s.e.bis;t.push(zur(w));}
        }else if(i===1&&!nv)t.push(los(w));
        const mehr=ds.length-(nv?0:1);if(mehr>0)t.push(`+${mehr} weiterer`);
        x={k:!i&&jetzt>=w.heim?"vorbei":"",w:kurzA(s),s:t};
      }
      else if(es.some(e=>e.gesperrt))x={k:"blass",w:"gesperrt",s:[dnKurz(rein(es.find(e=>e.gesperrt).bem||"").trim(),24)]};
      else if(es.some(dnAend)){const b=rein(es.find(dnAend).bem||"").trim();x={k:"aend",w:"geändert",s:[b?dnKurz(b,28):"siehe Dienstplan"]};}
      else{
        const nm=[...new Set(es.map(e=>rein(dnName(e)).trim()).filter(Boolean))].filter(n=>n!=="frei").join(" · ");
        if(nm)x={k:"",w:dnKurz(nm,18),s:[]};   // Eintrag ohne Uhrzeit (z. B. Urlaub): dienstfrei
        else if(!es.length&&d>planEnde)x={k:"blass",w:"–",s:["kein Plan"]};
        else x={k:"fr",w:"frei",s:i?[]:[duBis(d,"frei").trim()]};
      }
      x.s=x.s.filter(Boolean);du.push(x);
      const st=sieTag(d,qs);
      // beide zu Hause (beideDa): grüner Schimmer über die Spalte
      tage[i].beide=beideDa(d);
      // beide frei (für Katzinger, js/katzinger.js): beide zu Hause, aber ohne Homeoffice und ohne krank
      tage[i].frei=tage[i].beide&&!es.some(dnKrank)&&["F","U","FT","WE"].includes(st.k);
      sie.push({k:{B:"",H:"ho",WE:"blass"}[st.k]??"fr",w:SIE_TXT[st.k],
        s:st.k==="B"&&!i&&RG.sieZurueck&&min<hmMin(RG.sieZurueck)?["zurück ~"+RG.sieZurueck]:st.k==="FT"?[rein(st.txt)]:[]});
    }
    return {tage,du,sie};
  })();
  /* ---- Zeitleiste („Heute“, rechts): nur heute, ab jetzt bis Tagesende (die nächsten Tage stehen in „Nächste Tage“ darunter) ---- */
  // Die Zeitspalte zeigt den Zeitpunkt, nach dem sortiert wird (bei Verspätung die tatsächliche Abfahrt, die Planzeit steht
  // dann im Text); was gerade gilt, steht direkt nach „Jetzt“ als „läuft“ bzw. „heute“ (auch der Kopf einer Störung – die
  // Zeiten der Fahrten stehen in den Zeilen darunter) – so läuft die Leiste von oben nach unten vorwärts. Jeder Eintrag führt
  // auf eine Seite, „Jetzt“ auf die Seite des Fokus.
  // (eine eigene Zeile „Jetzt“ gibt es nicht mehr – sie belegte einen der 12 Plätze und wurde beim Zeichnen ohnehin ausgelassen)
  const E=[], add=(t,u,b,o={})=>E.push({t:Math.max(t,jetzt),u,b,...o});   // nichts vor jetzt
  // S4 im Fokus (SIE_S4, BEIDE): Fahrten, Störung und Bus stehen dort groß, in Kacheln und der Buszeile – hier keine Zeile dazu
  const s4Oben=art==="SIE_S4"||art==="BEIDE";
  // Ihre S4 (nur mit PIN): vor dem Fenster Vorschau, im Fenster die nächste Fahrt, bei Störung die einzelnen Fahrten und der Bus
  if(sieInfo&&sieH.k==="B"&&RG.sieAb&&RG.sieBis&&min<hmMin(RG.sieBis)&&!s4Oben){
    const abMs=berlinMs(heute,RG.sieAb), abTxt="ab "+rgUhr(RG.sieAb);
    if(st&&min>=hmMin(RG.sieAb)-30){
      add(jetzt+1,"läuft",`für ${nSie||"sie"} · **Störung**`,{s4:true,wer:"sie",...(nSie?{vor:"für",bw:"· **Störung**"}:{bw:"**Störung**"}),kl:"st",s:[rein(st.grund),st.text].filter(Boolean).join(" · "),ziel:"s4"});
      for(const d of zuege.slice(0,3)){const sp=Math.round(+d.delayInMinutes||0);
        if(d.cancelled)add(planT(d),fmtT(planT(d)),`S4 ${rein(d.destination)}`,{kl:"aus",s:"fällt aus",ziel:"s4"});
        else add(depT(d),fmtT(depT(d)),`S4 ${rein(endetVorher(d)?kurzEnde(d):d.destination)}${sp>0?` · ^^+${sp} (plan ${fmtT(planT(d))})^^`:""}`,{s:`in ${mz(depT(d))} min${d.db?" · Quelle DB":""}${endetVorher(d)?" · nicht bis Marienplatz":""}`,ziel:"s4"});}
      for(const b of busListe||[])add(b.t,fmtT(b.t),`Alternative: Bus ${b.linie} → ${rein(b.ziel)}`,{s:`ab ${b.halt} · in ${mz(b.t)} min${b.weitere.length?" · danach "+b.weitere.map(fmtT).join(", "):""}`,ziel:"s4"});
    }else if(min<hmMin(RG.sieAb)){   // (im Fenster steht ihre S4 immer oben im Fokus – s4Oben)
      const ab=zuege.filter(d=>depT(d)>=abMs&&!d.cancelled).slice(0,3).map(d=>fmtT(depT(d)));
      add(abMs,RG.sieAb,`für ${nSie||"sie"} ${abTxt}`,{s4:true,wer:"sie",...(nSie?{vor:"für"}:{}),bw:abTxt,s:[...ab,alarm?alarm.t:ab.length?"keine Störung":""].filter(Boolean).join(" · "),ziel:"s4"});
    }
  }
  // Dienst (Losfahren, Beginn, Feierabend), krank und ihr Tag stehen unter „Heute“ (werwo) – hier nur Termine und was im Haus läuft
  // Termine von heute (alle; Urlaub der Partnerin steht schon als Status da)
  for(const t of Array.isArray(qs.cal?.termine)?qs.cal.termine:[]){
    if(!t||typeof t.d!=="string")continue;
    const bis=typeof t.bis_d==="string"&&t.bis_d?t.bis_d:t.d;if(bis<heute||t.d>heute)continue;
    if(urlaubTitel(t)&&(!sieInfo||terminWer(t.farbe)==="zwei"))continue;   // wie „Nächste Tage“: ohne PIN kein Urlaub (Arbeitsstatus)
    if(t.ganztag||(t.d<heute&&bis>heute)){add(jetzt+4,"heute",rein(t.titel)||"Termin",{s:"ganztägig",ziel:"dienst",kal:{ganz:true}});continue;}
    if(!/^\d\d:\d\d$/.test(t.von||""))continue;
    // „24:00“ (endet um Mitternacht, so liefert es fetch_kalender): Ende ist 0 Uhr des Folgetags
    const a=berlinMs(t.d,t.von), b=/^\d\d:\d\d$/.test(t.bis||"")?(t.bis==="24:00"?berlinMs(dnPlus(bis,1),"00:00"):berlinMs(bis,t.bis)):a;
    if(Math.max(a,b)<jetzt)continue;
    add(Math.max(a,jetzt+5),a<jetzt?"läuft":t.von,rein(t.titel)||"Termin",{s:t.bis&&bis===t.d?"bis "+t.bis:"",ziel:"dienst",kal:{a}});   // kal: Termin aus dem Kalender (Katzinger)
  }
  if(q.regen&&q.regen.t>=jetzt&&q.regen.t<endeHeute)add(q.regen.t,fmtT(q.regen.t),`☂ ${q.regen.schnee?"Schnee":"Regen"} beginnt`,{s:q.regen.radar?q.regen.staerke+" · Radar":q.regen.p+" %",regen:true,ziel:"wetter"});
  // Merkliste-Kino: je Film und Kino ein Eintrag (erste Vorstellung, die weiteren als „auch 20:30“) – so verdrängt ein Film
  // mit zwei Vorstellungen keinen zweiten Treffer
  const kinoG=[];
  for(const k of kino){const g=kinoG.find(x=>x.titel===k.titel&&x.kino===k.kino);if(g)g.mehr.push(fmtT(k.t));else kinoG.push({...k,mehr:[]});}
  // läuft der Film morgen bzw. übermorgen auch, steht das hier mit den Zeiten („morgen 20:30 · Sa 17:30“) – die Tageskarten
  // zeigen ihn dann nicht noch einmal (kinoZl, nur für Einträge, die wirklich in der Zeitleiste stehen)
  const tagZeiten=(d,k)=>(Array.isArray(q.merk?.[d])?q.merk[d]:[]).filter(y=>y&&y.art==="kino"&&y.titel===k.titel&&y.ort===k.kino&&Number.isFinite(y.t)).map(y=>fmtT(y.t));
  for(const k of kinoG.slice(0,2)){
    const zm=tagZeiten(morgen,k), zu=tagZeiten(dnPlus(heute,2),k);
    add(k.t,k.t>=jetzt?fmtT(k.t):"läuft",rein(k.titel),{tag:"Merkliste",kino:k.titel+"|"+k.kino,s:[rein(k.kino),k.mehr.length?"auch "+k.mehr.slice(0,2).join(", "):"",
      zm.length?"morgen "+zm.slice(0,2).join(", ")+(zm.length>2?" …":""):"",zu.length?WT_KURZ[wTag(dnPlus(heute,2))]+" "+zu.slice(0,2).join(", ")+(zu.length>2?" …":""):""].filter(Boolean).join(" · "),ziel:"freizeit"});}
  // Bergson nur als Treffer der eigenen Merkliste – das ganze Programm steht unter „Freizeit“
  for(const e of evs.slice(0,2))add(e.t&&e.t>jetzt?e.t:jetzt+6,e.t?(e.t>jetzt?fmtT(e.t):"läuft"):"heute",rein(e.titel),{tag:"Merkliste",s:rein(e.ort),ziel:"freizeit"});
  // Heizungs-Absenkung (mit PIN-Daten; im Besuchsmodus der zuletzt gesendete Plan – er läuft beim Heizungsdienst weiter)
  if((mitPriv||q.besuch)&&q.abs){
    if(q.abs.aktiv&&q.abs.aktiv.bis>jetzt)add(jetzt+2,"läuft",`Heizung 18° bis ${fmtT(q.abs.aktiv.bis)}`,{s:q.besuch?"„Wir sind da“ unter Steuern":"beide außer Haus · „Wir sind da“ unter Steuern",ziel:"steuern"});
    const n=q.abs.naechste;if(n&&n.von>jetzt&&n.von<endeHeute)add(n.von,fmtT(n.von),`Heizung 18° bis ${fmtT(n.bis)}`,{s:q.besuch?"":"beide außer Haus",ziel:"steuern"});
  }
  // Saugroboter-Automatik (lila): laufende Reinigung bzw. geplanter Start heute – nur mit PIN-Daten (die Zeiten verraten, wann ihr weg seid)
  if(mitPriv&&q.sauger){
    const g=q.sauger.geplant;
    // laufende Reinigung: Zustand und Räume stehen rechts in „Zuhause“ – hier, dass die Automatik sie gestartet hat, und warum
    if(q.sauger.laeuft)add(jetzt+2,"läuft","Saugroboter-Automatik",{s:"ihr seid beide außer Haus",kl:"lila",ziel:"haushalt",sprung:"sauger"});
    else if(g&&g.bis>jetzt&&g.von<endeHeute)add(Math.max(g.von,jetzt+2),g.von>jetzt?fmtT(g.von):"gleich","Saugroboter startet",{s:"Automatik · wenn ihr beide außer Haus seid",kl:"lila",ziel:"haushalt",sprung:"sauger"});
  }
  // Haushalt (auch im Besuchsmodus): fällige Aufgaben nach dem, was gerade gilt, vor den Uhrzeiten – höchstens HH_ZL, dazu „+N weitere“
  const hhF=Array.isArray(q.haushalt)?hhSortiert(q.haushalt,jetzt).filter(x=>x.s.rest<=0):[];
  hhF.slice(0,HH_ZL).forEach((x,i)=>add(jetzt+5.5+i/100,"heute",x.a.name,{kl:"hh "+x.s.kl,hh:{id:x.a.id,p:x.s.p,txt:x.s.txt,dran:x.s.dran,tage:x.a.tage,info:!!(x.a.hinweis||x.a.link)}}));
  if(hhF.length>HH_ZL)add(jetzt+5.6,"heute",`+${hhF.length-HH_ZL} weitere im Haushalt`,{ziel:"haushalt"});
  const hhN=Math.min(hhF.length,HH_ZL+1);   // sie kommen zu den 12 Einträgen dazu (nichts vom Tag fällt ihretwegen weg)
  // 12 Einträge; liegt ein Merkliste-Treffer weiter hinten, läuft die Leiste lückenlos bis zu ihm weiter (sie blättert) – so
  // fällt weder er noch etwas davor weg
  const zs=E.sort((a,b)=>a.t-b.t), bis=zs.reduce((m,x,i)=>x.tag==="Merkliste"?i+1:m,0);
  const zeitleiste=zs.slice(0,Math.max(12+hhN,bis)), kinoZl=new Set(zeitleiste.filter(x=>x.kino).map(x=>x.kino));
  return {art,fokus,kacheln:kacheln.filter(Boolean).slice(0,3),wahl,bus,zeitleiste,werwo,namen,tage:tageskarten(jetzt,q,mitPriv,qs,kinoZl)};
}
/* ---------- Nächste Tage (Übersicht, unter „Heute“): die nächsten vier Tage, je Tag eine Zeile ----------
   Für alle: Wochentag und Datum, Feiertag, Treffer der eigenen Merkliste (q.merk: Kino, Kino-Events und Bergson des Tages) und die Termine
   (höchstens 3, dazu „+N weitere“; ohne PIN und im Besuch ohne Urlaub). Dienst und Büro je Tag kommen aus werwo (lageBerechnen). */
const TK_TERMINE=3, WW_TAGE=5;   // WW_TAGE: Tage von „Wer ist wo“ (heute und die nächsten vier) – „Nächste Tage“ zeigt die vier
function tageskarten(jetzt,q,mitPriv,qs,kinoZl){
  q=q||{};
  const heute=bTag(jetzt);
  // Merkliste-Kino: ein Film (Titel + Kino) steht nur einmal – heute in der Zeitleiste (dort mit den Zeiten von morgen und
  // übermorgen, kinoZl), sonst am ersten Tag, an dem er läuft (mit „auch Sa 20:30“); das ganze Programm steht unter „Freizeit“
  const gesehen=new Set(kinoZl||[]);
  return Array.from({length:WW_TAGE-1},(_,j)=>j+1).map(i=>{
    const d=dnPlus(heute,i), k={d,tag:`${WT_KURZ[wTag(d)]} ${+d.slice(8,10)}.${+d.slice(5,7)}.`,ft:feiertag(d)||"",
      privat:mitPriv,termine:[],mehr:0,merk:[]};
    // Merkliste: je Film und Kino ein Eintrag (die erste Vorstellung, weitere als „auch …“), dazu das Bergson
    const mg=[];
    for(const x of Array.isArray(q.merk?.[d])?q.merk[d]:[]){if(!x||typeof x.titel!=="string")continue;
      const g=x.art==="kino"&&mg.find(y=>y.art==="kino"&&y.roh===x.titel+"|"+x.ort);if(g){g.mehr.push(fmtT(x.t));continue;}
      if(x.art==="kino"&&gesehen.has(x.titel+"|"+x.ort))continue;
      mg.push({art:x.art==="kino"?"kino":"event",roh:x.titel+"|"+x.ort,t:Number.isFinite(x.t)?x.t:null,titel:rein(x.titel),ort:rein(x.ort),mehr:[]});}
    // läuft ein hier gezeigter Film am Tag danach auch: „auch Sa 20:30“ – nur dann zeigt der Tag danach ihn nicht noch einmal
    const danach=Array.isArray(q.merk?.[dnPlus(d,1)])?q.merk[dnPlus(d,1)]:[], gez=mg.slice(0,2);
    for(const m of gez)if(m.art==="kino"){const z=danach.filter(y=>y&&y.art==="kino"&&y.titel+"|"+y.ort===m.roh&&Number.isFinite(y.t)).map(y=>fmtT(y.t));
      if(z.length){m.tag=`${WT_KURZ[wTag(dnPlus(d,1))]} ${z.slice(0,2).join(", ")}${z.length>2?" …":""}`;gesehen.add(m.roh);}}
    k.merk=gez.map(x=>({u:x.t?fmtT(x.t):"",titel:x.titel,s:[x.ort,x.mehr.length?"auch "+x.mehr.slice(0,2).join(", "):"",x.tag?"auch "+x.tag:""].filter(Boolean).join(" · ")}));
    // Termine des Tages: ganztägige und weiterlaufende zuerst, dann nach Uhrzeit; ihr Urlaub steht bei ihr in der Spalte
    // (ohne PIN und im Besuch fehlt jeder Urlaub – Arbeitsstatus)
    const T=[];
    for(const t of Array.isArray(qs.cal?.termine)?qs.cal.termine:[]){
      if(!t||typeof t.d!=="string")continue;
      const bis=typeof t.bis_d==="string"&&t.bis_d?t.bis_d:t.d;if(t.d>d||bis<d)continue;
      if(urlaubTitel(t)&&(!mitPriv||terminWer(t.farbe)==="zwei"))continue;
      const zeit=!t.ganztag&&t.d===d&&/^\d\d:\d\d$/.test(t.von||"");
      if(!zeit&&!t.ganztag&&!(t.d<d))continue;   // ohne Uhrzeit und nicht ganztägig: wie in der Zeitleiste nicht anzeigen
      T.push({u:zeit?t.von:t.ganztag?"ganzt.":"läuft",titel:rein(t.titel)||"Termin",o:zeit?hmMin(t.von):-1});}
    T.sort((a,b)=>a.o-b.o);
    // viele ganztägige: der erste Termin mit Uhrzeit bleibt trotzdem unter den drei (statt des letzten ganztägigen)
    const tz=T.find(x=>x.o>=0), sel=T.slice(0,TK_TERMINE);if(tz&&!sel.includes(tz))sel[sel.length-1]=tz;
    k.termine=sel.map(({u,titel})=>({u,titel}));k.mehr=Math.max(0,T.length-sel.length);
    return k;});
}
// Woche der Homeoffice-Auswahl: Tage Mo–Fr mit Stand (fest = Urlaub/Feiertag, vorbei = schon gewesen), offene Tage, Hinweis
function hoWoche(mo,titel,jetzt,ho,cal){
  const heute=bTag(jetzt);
  const tage=[0,1,2,3,4].map(i=>{const d=dnPlus(mo,i);return {...sieTag(d,{cal,ho}),d,vorbei:d<heute};});
  const offen=tage.filter(t=>!t.fest&&!t.wahl&&!t.vorbei), waehlbar=tage.filter(t=>!t.fest&&!t.vorbei);
  const info=[waehlbar.length?(offen.length?(offen.length===waehlbar.length&&offen.length>1?`${offen.length} Tage offen`:`${offen.map(t=>WT_KURZ[wTag(t.d)]).join(", ")} noch offen (gilt Büro)`):"alle Tage gewählt"):"",
    ...tage.filter(t=>t.k==="U").map(t=>`${WT_KURZ[wTag(t.d)]} Urlaub laut Kalender`)].filter(Boolean).join(" · ");
  return {montag:mo,titel,info,tage,offen:offen.length};
}

/* ---------- Stand der Seite für die Lage sammeln ---------- */
// Schnee zur Zeit t laut Stundenwerten (Wettercode der Stunde, Wert am Stundenende wie bei regenAb) – das Radar kennt nur die Menge
function schneeUm(t){
  if(!wxRoh||!Array.isArray(wxRoh.h?.time))return false;
  const h=wxRoh.h, i=h.time.indexOf(bTag(t)+"T"+fmtT(t).slice(0,2)+":00");
  return i>=0&&schneeStd(h,i);
}
// Beginn von Regen oder Schnee heute (für „Heute“): Zeigt das Radar (js/radar.js) in den nächsten 2 Stunden Niederschlag über
// Aubing, gilt dessen Zeit (5-min-Schritte, mit Stärke); regnet es dort laut Radar gerade, gibt es keinen Beginn. Sonst – auch
// ohne Radar – aus den Stundenwerten (ab REGEN_AB %); gilt das Radar und ist es bis r.bis trocken, zählen nur Stunden, die über
// r.bis hinausreichen (frühestens ab r.bis) – sonst widerspräche „Heute“ dem Radar auf „Wetter“.
function regenBeginn(jetzt){
  let r=null;try{r=typeof radarRegen==="function"?radarRegen(jetzt):null;}catch{r=null;}
  if(r&&r.jetzt)return null;
  if(r&&r.beginn)return {t:Math.max(r.beginn,jetzt),staerke:r.staerke,radar:true,schnee:schneeUm(r.beginn)};
  if(!wxRoh)return null;const {c,h}=wxRoh, iNow=wxStunde(), ende=berlinMs(dnPlus(bTag(jetzt),1),"00:00");
  if((iNow===wxRoh.iNow&&(c.precipitation||0)>0)||regenAb(h,iNow)>=REGEN_AB)return null;   // regnet gerade: kein Beginn
  for(let i=iNow+1;i<iNow+24&&h.time[i];i++){
    const t=berlinMs(h.time[i].slice(0,10),h.time[i].slice(11,16));if(t>=ende)break;if(t<jetzt)continue;
    if(r&&t+36e5<=r.bis)continue;   // diese Stunde deckt das Radar ganz ab: trocken
    if(regenAb(h,i)>=REGEN_AB){const tt=r?Math.max(t,r.bis):t;return tt<ende?{t:tt,p:regenAb(h,i),schnee:schneeStd(h,i)}:null;}
  }
  return null;
}
// Merkliste-Treffer im Kino heute (noch nicht begonnen bzw. höchstens 10 min her): Filme beider Kinos und Kino-Events
function kinoHeute(jetzt){
  const re=kwRe();if(!re)return [];
  const heute=bTag(jetzt), out=[];
  for(const c of Object.values(cinemaCache)){
    const mv=new Map(c.movies.map(m=>[String(m.id),m]));
    for(const s of c.showtimes){const t=Date.parse(s.showtime);if(!(t>jetzt-10*60e3)||bTag(t)!==heute)continue;
      const m=mv.get(String(s.movie?.id));if(m&&re.test(m.title))out.push({t,titel:m.title,kino:c.name});}
  }
  for(const x of progTermine())if(x.q==="kinoevents"&&x.t>jetzt-10*60e3&&bTag(x.t)===heute&&re.test(x.titel))out.push({t:x.t,titel:x.titel,kino:x.ort});
  return out.sort((a,b)=>a.t-b.t);
}
// Treffer der Merkliste im Bergson heute, die noch nicht vorbei sind (ohne Ende: bis 30 min nach Beginn)
function bergsonHeute(jetzt){
  const re=kwRe();if(!re)return [];
  const heute=bTag(jetzt);
  return progTermine().filter(x=>x.q==="bergson"&&x.tag===heute&&re.test(x.titel)&&!(x.ende?x.ende<=jetzt:x.t&&x.t<jetzt-30*60e3))
    .map(x=>({t:x.t,titel:x.titel,ort:x.ort})).sort((a,b)=>(a.t||0)-(b.t||0));
}
// nächster Treffer der Merkliste im Programm (Kino-Events, Bergson) in den nächsten 14 Tagen, der noch nicht begonnen hat
function merkNaechstes(jetzt){
  const re=kwRe();if(!re)return null;
  const heute=bTag(jetzt), bis=dnPlus(heute,14);
  const x=progTermine().filter(x=>x.tag>=heute&&x.tag<=bis&&(x.t?x.t>jetzt:x.tag>heute)&&re.test(x.titel))
    .sort((a,b)=>a.tag<b.tag?-1:a.tag>b.tag?1:(a.t||0)-(b.t||0))[0];
  return x?{titel:x.titel,start:x.tag,t:x.t,ort:x.ort}:null;
}
// Merkliste-Treffer für „Nächste Tage“ (die vier Tage nach heute und der Tag danach, für „auch …“): Kino-Vorstellungen (mit
// Kino-Events) und Termine im Bergson → {"JJJJ-MM-TT": [{art, t, titel, ort}]}
function merkTage(jetzt){
  const re=kwRe();if(!re)return {};
  const heute=bTag(jetzt), tage=Array.from({length:WW_TAGE},(_,i)=>dnPlus(heute,i+1)), out={};
  for(const c of Object.values(cinemaCache)){
    if(!c||!Array.isArray(c.movies)||!Array.isArray(c.showtimes))continue;
    const mv=new Map(c.movies.map(m=>[String(m.id),m]));
    for(const s of c.showtimes){const t=Date.parse(s?.showtime);if(!Number.isFinite(t)||!tage.includes(bTag(t)))continue;
      const m=mv.get(String(s.movie?.id));if(m&&typeof m.title==="string"&&re.test(m.title))(out[bTag(t)]??=[]).push({art:"kino",t,titel:m.title,ort:c.name||""});}
  }
  for(const x of progTermine())if(tage.includes(x.tag)&&re.test(x.titel))(out[x.tag]??=[]).push({art:x.q==="kinoevents"?"kino":"event",t:x.t,titel:x.titel,ort:x.ort});
  for(const l of Object.values(out))l.sort((a,b)=>(a.t??0)-(b.t??0));
  return out;
}
function lageDaten(jetzt=Date.now()){
  const privat=!besuch, zuege=depsFrisch()?stadtZuege():[], alarm=depAlarm();
  const dy=wxDaily, i0=dy?.time?dy.time.indexOf(bTag(jetzt)):-1;
  return {besuch,haushalt:hhAktiv()?hhListe:[],priv:privat?privData:null,cal:calData,namen:namenSicht(),ho:privat&&privData&&hoGeladen?hoSicht():null,hoGeladen:privat&&!!privData&&hoGeladen,
    merk:merkTage(jetzt),
    pin:privat&&!privData&&!!privDa,
    weg:{info:wegInfo,key:wegShift?wegShift.e.d+"|"+wegShift.e.von:"",min:+store.get("wegMin",0)||0},
    zuege,deps:{frisch:depsFrisch(),ok:depsOk,fehler:depsFehler},alarm,stoerung:s4Stoerung(zuege,msgsAkt(),alarm),bus:busAktuell(jetzt),
    wx:wxRoh?{satz:wxSatz(),morgen:wxState?.morgen||null,heute:i0>=0?{max:Math.round(dy.temperature_2m_max[i0]),min:Math.round(dy.temperature_2m_min[i0])}:null}:null,
    regen:regenBeginn(jetzt),
    kino:kinoHeute(jetzt),programm:bergsonHeute(jetzt),progNext:merkNaechstes(jetzt),
    abs:absenkAnzeige(),sauger:saZl()};
}

/* ---------- Übersicht zeichnen: Fokus, Kacheln, Zeitleiste (Mitte) und „Zuhause“ (rechte Spalte) ----------
   uebersichtZeigen() rechnet die Lage einmal und zeichnet alles – alle 10 s (Uhr) und nach neuen Daten. */
const lageJetzt=()=>lageBerechnen(Date.now(),lageDaten());
function busZeileHTML(b,jetzt){
  return `<a class="bus-z" href="#s4"><b>Bus statt S4</b>${b.map(x=>`<span><span class="line l-bus">${esc(x.linie)}</span> → ${esc(rein(x.ziel))} in ${Math.max(0,Math.round((x.t-jetzt)/60000))} min <small>ab ${esc(x.halt)}${x.weitere?.length?" · dann "+x.weitere.map(t=>esc(fmtT(t))).join(", "):""}</small></span>`).join("")}</a>`;
}
// Überschrift des Fokus in einer Zeile: passt sie in der vollen Größe nicht, wird die Schrift so weit kleiner, dass sie passt
// (bis 60 % der vollen Größe, mindestens 24 px); reicht auch das nicht, bricht sie um – dann mit 75 %. Gemessen ohne Umbruch,
// im selben Durchlauf entschieden (ohne Flackern); nach jedem Zeichnen und über lueftKnapp (zlRand) bei neuer Breite,
// neuer Schrift und wenn die Mitte kompakt wird (dort ist die volle Größe kleiner).
function fokusPassen(){
  const h=document.querySelector("#fokus h1");if(!h||!h.clientWidth)return;
  h.style.fontSize="";h.classList.add("ein");
  const voll=parseFloat(getComputedStyle(h).fontSize)||0, b=h.clientWidth, w=h.scrollWidth;
  if(!voll||w<=b)return;
  const g=Math.floor(voll*b/w*10)/10, min=Math.max(24,voll*.6);
  if(g>=min){h.style.fontSize=g+"px";if(h.scrollWidth>h.clientWidth)h.style.fontSize=(g-1)+"px";}
  else{h.classList.remove("ein");h.style.fontSize=Math.min(voll,Math.max(24,voll*.75))+"px";}
}
function fokusZeigen(L){
  const f=$("#fokus"), k=$("#fokus-kacheln");if(!f||!k)return;
  L=L||lageJetzt();
  const fo=L.fokus;   // null: heute steht nichts mehr an (mit PIN) – dann bleibt der Platz leer, die Kacheln rücken nach oben
  let h="";
  if(fo){
    // gekürzter Vorname im Fokus: der volle steht im title
    const lang=L.namen?["du","sie"].map(w=>L.namen[w]).filter(n=>n&&nameKurz(n)!==n&&[fo.lab,fo.titel,fo.sub].some(t=>String(t||"").includes(nameKurz(n)))):[];
    h=`<a class="fokus-a" href="#${esc(fo.ziel||"start")}"${lang.length?` title="${esc(lang.join(" · "))}"`:""}><div class="lab ${fo.kl||""}">${fett(fo.lab)}</div><h1>${fett(fo.titel)}</h1>${fo.sub?`<div class="sub">${fett(fo.sub)}</div>`:""}</a>`;
    if(L.wahl&&L.art==="HO_FRAGE")h+=hoWahlHTML(L.wahl);
    if(L.bus&&L.bus.length)h+=busZeileHTML(L.bus,Date.now());
  }
  f.dataset.art=L.art;
  if(f.hidden!==!h)f.hidden=!h;
  if(f._html!==h){f.innerHTML=h;f._html=h;}
  fokusPassen();
  // oben „S4 Ebersberg · 07:14“: nie direkt hinter dem Punkt umbrechen – „· 07:14“ bleibt zusammen (.kz, index.html)
  const oben=t=>esc(t).replace(/ · (\S+)/g,' <span class="kz">· $1</span>');
  // Unterzeile mit Auszeichnung (^^…^^ orange, z. B. „+2 min“); fremde Texte darin sind mit rein() bereinigt
  // „Du morgen“/„Sie morgen“: Symbol + „morgen“ (x.wer, x.ow); mit Symbol/Name darf die Zeile 3 Zeilen nehmen (.mn, index.html):
  // „[du]Alex · nächster Dienst“ bricht in schmalen Kacheln in 3 Zeilen um
  // läuft Musik, steht sie als letzte Kachel da (vor der Zeile der S4-Fahrten) – bei drei Kacheln statt der dritten (die
  // PIN-Kachel bleibt)
  const s4=L.kacheln.filter(x=>x.f), ka=L.kacheln.filter(x=>!x.f);
  const mk=muKachelHTML(), kl=mk&&ka.length>2?(ka[2].pin?[ka[0],ka[2]]:ka.slice(0,2)):ka;
  // S4-Fahrten als eine Zeile kleiner Abfahrten (statt drei hoher Kacheln): groß die Minuten, daneben die Planzeit und, was
  // abweicht („+2“ orange, „fällt aus“ bzw. „bis Pasing“ rot); die passende Fahrt grün umrandet. Gleis, Quelle und „auch …“
  // stehen einmal dahinter. Steht davor genau eine Kachel (beide müssen los: dein Auto; oder die Musik), rückt die Zeile neben sie (index.html).
  let az="";
  if(s4.length){
    const ohne=t=>String(t||"").replace(/\^\^/g,"");
    const ab=s4.map(x=>{const f=x.f, w=f.aus?`<s>${esc(x.w)}</s>`:esc(x.w);
      const i=f.aus?'<i class="ba">fällt aus</i>':f.kurz?`<i class="ba">bis ${esc(f.kurz)}</i>`:f.sp>0?`<i>+${f.sp}</i>`:"";
      return `<a class="abf ${x.kl||""}" href="#s4" aria-label="${esc(`${x.o}: ${f.aus?"fällt aus":"in "+x.w.replace("′"," min")}${x.u&&!f.aus?", "+ohne(x.u):""}`)}"><b class="${x.wkl||""}">${w}</b><span>${esc(f.zeit)}</span>${i}</a>`;}).join("");
    const gl=[...new Set(s4.filter(x=>!x.f.aus&&x.f.gl).map(x=>x.f.gl))], auch=s4.map(x=>x.auch).filter(Boolean);
    const n=[gl.length===1?"Gl. "+gl[0]:"",s4.some(x=>x.f.db&&!x.f.aus)?"Quelle DB":"",s4.every(x=>x.f.aus||!x.f.rt)&&s4.some(x=>!x.f.aus)?"laut Fahrplan":"",...auch].filter(Boolean).join(" · ");
    az=`<div class="abf-z">${ab}${n?`<small>${fett(n)}</small>`:""}</div>`;
  }
  const kh=kl.map(x=>`<a class="kachel ${x.kl||""}" href="#${esc(x.ziel||"start")}"${x.pin?' data-pin="1"':""}><small${x.wer&&x.ow?' class="mn"':""}>${x.wer&&x.ow?werMit(x.wer,L.namen)+" "+oben(x.ow):oben(x.o)}</small><b class="${x.wkl||""}${String(x.w).length>7?" lang":""}">${esc(x.w)}</b><small>${fett(x.u||"")}</small></a>`).join("")+mk+az;
  if(k._html!==kh){k.innerHTML=kh;k._html=kh;if(mk)muBilderSetzen();}
}
/* „Heute“ (unter Fokus und Kacheln): links wer heute wo ist (nur mit PIN-Daten, je Person Symbol, Name, Dienst bzw. Büro und
   darunter klein die Zeiten), rechts Termine und was heute läuft (zeitleisteZeigen). Sind beide den ganzen Tag zu Hause, liegt
   der grüne Schimmer der Heizung auf „Steuern“ über dem Kasten (.gf). Antippen einer Person → „Dienst“. Für Vorleseprogramme
   steht alles als Satz im aria-label. */
const wwWort=w=>esc(w).replace("Homeoffice","Home&shy;office").replace("Wochenende","Wochen&shy;ende");   // lange Wörter trennen in schmalen Spalten
function werwoZeigen(L){
  const el=$("#werwo"), box=$("#heute");if(!el)return;
  L=L||lageJetzt();
  const W=L.werwo, t0=W?.tage?.[0];let h="";
  if(W&&t0){
    const p=w=>{const x=W[w][0], nm=L.namen?.[w];
      return `<span class="hp ${x.k||""}"><span class="av">${werSym(w,nm)}</span><span class="ht"><b>${nm?`<span class="wn">${esc(nameKurz(nm))}</span> · `:""}${wwWort(x.w)}</b>${x.s.length?`<small>${esc(x.s.join(" · "))}</small>`:""}</span></span>`;};
    const satz=w=>`${L.namen?.[w]||w}: ${[W[w][0].w,...W[w][0].s].join(" ")}`;
    h=`<a class="h-wer-a" href="#dienst" aria-label="${esc(`Heute – ${satz("du")}; ${satz("sie")}${t0.beide?"; beide zu Hause":""} – antippen für Dienst`)}">${p("du")}${p("sie")}</a>`;
  }
  if(el.hidden!==!h)el.hidden=!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  if(box){box.classList.toggle("gf",!!t0?.beide);box.classList.toggle("mit-wer",!!h);
    const ft=$("#heute-ft"), f=feiertag(bTag(Date.now()))||"", txt=[f,t0?.beide?"beide zu Hause":""].filter(Boolean).join(" · ");
    if(ft){ft.hidden=!txt;if(ft.textContent!==txt)ft.textContent=txt;}}
}
function zeitleisteZeigen(L){
  const el=$("#zeitleiste");if(!el)return;
  L=L||lageJetzt();
  // „Jetzt“ steht nicht in der Liste: die Uhr steht rechts groß, der Fokus zeigt, was gerade gilt
  const z=L.zeitleiste.filter(x=>x.kl!=="jetzt");
  const h=z.map(x=>{
    if(x.hh)return `<div class="e ${x.kl}"><span class="u">${esc(x.u)}</span>${hhText(x.b,x.hh,L.namen)}${hhHaken(x.hh.id,x.b)}</div>`;
    const inner=`<span class="u">${esc(x.u)}</span><b>${x.s4?'<span class="s4b">S4</span>':""}${x.wer&&x.bw!=null?(x.vor?esc(x.vor)+" ":"")+werMit(x.wer,L.namen)+" "+fett(x.bw):fett(x.b)}${x.tag?`<span class="zl-tag">${esc(x.tag)}</span>`:""}</b>${x.s?`<small>${fett(x.s)}</small>`:""}`;
    return x.ziel?`<a class="e ${x.kl||""}" href="#${esc(x.ziel)}"${x.sprung?` data-sprung="${esc(x.sprung)}"`:""}>${inner}</a>`:`<div class="e ${x.kl||""}">${inner}</div>`;}).join("")
    ||`<div class="zl-leer">Heute steht nichts mehr an</div>`;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  zlRand();
}
// „Nächste Tage“: je Tag eine Zeile – Tag (Feiertag), mit PIN-Daten je Person Dienst bzw. Büro (aus werwo), dann Termine und
// Treffer der Merkliste. Sind beide zu Hause, liegt der grüne Schimmer auf der Zeile. Antippen → „Dienst“ (ohne PIN-Daten und
// nur Merkliste → „Freizeit“). Ohne PIN-Daten (und im Besuchsmodus) nur Tag und Termine – und nur Tage, an denen etwas ansteht
// (sonst fällt der Kasten weg). In schmaler Mitte stehen die Termine unter den Personen (index.html).
function tageskartenZeigen(L){
  const el=$("#tageskarten");if(!el)return;
  L=L||lageJetzt();
  const W=L.werwo, mitW=!!(W&&W.tage?.length>1);
  const zeile=(l,t,kl="",s="")=>`<span class="tn-t ${kl}"><i>${esc(l)}</i><span>${t}${s?` <small>${esc(s)}</small>`:""}</span></span>`;
  const zelle=x=>x?`<span class="tn-p ${x.k||""}"><b>${wwWort(x.w)}</b>${x.s.length?`<small>${esc(x.s.join(" · "))}</small>`:""}</span>`:`<span class="tn-p"></span>`;
  const rows=(L.tage||[]).map(k=>{
    const z=[];if(!mitW&&!k.termine.length&&!k.merk.length)return "";
    // Termine und Merkliste gemeinsam nach Uhrzeit; ganztägige/laufende Termine zuerst, Merkliste ohne Uhrzeit zuletzt
    const uz=(u,ohne)=>/^\d\d:\d\d$/.test(u||"")?hmMin(u):ohne;
    const tm=[...k.termine.map(t=>({o:uz(t.u,-1),h:zeile(t.u,esc(t.titel),"te")})),
      ...k.merk.map(m=>({o:uz(m.u,1e4),h:zeile(m.u,`${esc(m.titel)}<em class="zl-tag">Merkliste</em>`,"mk",m.s)}))].sort((a,b)=>a.o-b.o);
    for(const x of tm)z.push(x.h);
    if(k.mehr)z.push(zeile("",`+${k.mehr} weitere`,"mehr"));
    const i=W?W.tage.findIndex(t=>t.d===k.d):-1, beide=i>0&&W.tage[i].beide;
    const ziel=k.privat||k.termine.length?"dienst":k.merk.length?"freizeit":"dienst";
    const tag=`<span class="tn-d"><b>${esc(k.tag.replace(/\d+\.$/,""))}</b>${k.ft?`<small>${esc(k.ft)}</small>`:""}</span>`;
    return `<a class="tn${beide?" gf":""}" href="#${ziel}" data-d="${esc(k.d)}"${beide?` title="beide zu Hause"`:""}>${tag}${mitW?zelle(i>0?W.du[i]:null)+zelle(i>0?W.sie[i]:null):""}<span class="tn-te${z.length?"":" leer"}">${z.join("")||'<span class="tn-l">–</span>'}</span></a>`;
  }).join("");
  const kopf=mitW?`<div class="tn tn-k" aria-hidden="true"><span></span><span>${werMit("du",L.namen)}</span><span>${werMit("sie",L.namen)}</span><span>Termine</span></div>`:"";
  const h=rows?`<div class="tn-lab">Nächste Tage</div>${kopf}${rows}`:"";
  el.classList.toggle("mit-wer",mitW);
  el.hidden=!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  zlRand();
}
// Wand: Bleiben unter Fokus und Kacheln weniger als KOMPAKT px für „Heute“ und „Nächste Tage“ (z. B. Unwetterband, Notiz und
// Saugroboter-Fehler zugleich), wird die Mitte kompakt (.knapp an .mitte: Bänder einzeilig, Fokus und Kacheln kleiner, index.html);
// unter KNAPP px zeigt das Lüftungsband nur seinen Titel (.knapp, einzeilig – der Hinweis entfällt). Erst ohne „knapp“ messen, im
// selben Durchlauf entscheiden (ohne Flackern). Am Handy blättert die Seite: dort ist unten immer genug Platz.
function lueftKnapp(){
  const el=$("#lueft"), u=$("#heute"), KNAPP=260, KOMPAKT=340;if(!u)return;   // ohne Bänder und Kacheln ~520 px
  const mi=u.parentElement;if(!mi.clientHeight)return;   // andere Seite sichtbar: nichts ändern
  const wand=getComputedStyle(mi).overflowY==="hidden";   // nur an der Wand hat die Mitte eine feste Höhe (index.html)
  mi.classList.remove("knapp");el?.classList.remove("knapp");
  fokusPassen();   // Überschrift in der vollen Größe einpassen – sie bestimmt mit, wie viel unten bleibt
  const frei=()=>mi.getBoundingClientRect().bottom-(parseFloat(getComputedStyle(mi).paddingBottom)||0)-u.getBoundingClientRect().top;
  const h=wand?frei():1e9;
  if(h<KOMPAKT){mi.classList.add("knapp");fokusPassen();}
  if(h<KNAPP&&el&&!el.hidden)el.classList.add("knapp");
}
// Wand (iPad quer): „Heute“ und „Nächste Tage“ blättern im eigenen Kasten. Läuft einer über, wird er unten weich ausgeblendet
// (.mehr, index.html), solange darunter noch etwas kommt – nicht mitten in einer Zeile abgeschnitten. Am Handy blättert die
// Seite (kein eigener Bildlauf): dort bleibt die Klasse weg.
function zlRand(e){
  if(e?.type!=="scroll")lueftKnapp();   // ändert die Höhe unten – vor dem Messen; beim Blättern nicht nötig
  for(const el of [$("#zeitleiste"),$("#tageskarten")]){if(!el)continue;
    const mehr=/auto|scroll/.test(getComputedStyle(el).overflowY)&&el.scrollHeight-el.clientHeight-el.scrollTop>2;
    if(el.classList.contains("mehr")!==mehr)el.classList.toggle("mehr",mehr);}
  // beim Blättern Katzinger erst setzen, wenn es ruht (sonst ein voller Lauf je Bild – ruckelt auf dem iPad)
  if(e?.type==="scroll"){clearTimeout(zlRand.t);zlRand.t=setTimeout(katzinger,150);}else katzinger();
}
binde("#zeitleiste","scroll",zlRand,{passive:true});binde("#tageskarten","scroll",zlRand,{passive:true});addEventListener("resize",zlRand);
document.fonts?.ready?.then(zlRand).catch(()=>{});
// PIN-Kachel: auf der Dienst-Seite gleich ins PIN-Feld
binde(document,"click",e=>{if(e.target.closest("a[data-pin]"))setTimeout(()=>$("#pin-input")?.focus(),80);});

/* ---------- Homeoffice-Wochenauswahl (Partnerin): Büro · Homeoffice · frei · krank je Tag Mo–Fr ----------
   Geräteübergreifend im geschützten Speicher (daten/: GET/PUT /eigen/privat), im Browser mit der Dienst-PIN verschlüsselt
   (wie die Dienste; der Speicher sieht nur die Hülle). Zugang wie bei der Abrufpause (Zugangsschlüssel aus der PIN).
   Inhalt: {v:1, wochen:{"JJJJ-MM-TT"(Montag):{"1":"B"|"H"|"F"|"K",…,"5":…}}, geaendert:<ms>} (K = krank kam später dazu; ältere Stände
   ohne K gelten unverändert). Gleichzeitiges Ändern auf zwei Geräten:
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
// Klartext prüfen: nur Montage als Schlüssel, Tage "1"–"5", Werte B/H/F/K – alles andere fällt weg
function hoSauber(x){
  const w={};
  if(x&&typeof x==="object"&&x.wochen&&typeof x.wochen==="object")for(const [mo,t] of Object.entries(x.wochen)){
    if(!/^\d{4}-\d\d-\d\d$/.test(mo)||dnMontag(mo)!==mo||!t||typeof t!=="object")continue;
    const o={};for(const k of ["1","2","3","4","5"])if(HO_CODES.includes(t[k]))o[k]=t[k];
    if(Object.keys(o).length)w[mo]=o;}
  return {v:1,wochen:w,geaendert:Number.isFinite(x?.geaendert)?x.geaendert:0};
}
// Änderungen {"JJJJ-MM-TT": B|H|F|K|null} anwenden (rein); kuerzen: alte Wochen weglassen
function hoAnwenden(daten,diff,jetzt,kuerzen=true){
  const w={};for(const [mo,t] of Object.entries(daten?.wochen||{}))w[mo]={...t};
  for(const [d,v] of Object.entries(diff||{})){
    if(!/^\d{4}-\d\d-\d\d$/.test(d))continue;const wd=wTag(d);if(wd<1||wd>5)continue;
    const mo=dnMontag(d);
    if(HO_CODES.includes(v))(w[mo]??={})[String(wd)]=v;else if(w[mo]){delete w[mo][String(wd)];if(!Object.keys(w[mo]).length)delete w[mo];}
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
// Tipp auf Büro/Homeoffice/frei/krank: sofort zeigen, gebündelt speichern; nochmal auf die gewählte Angabe = wieder offen
function hoTippen(d,k){
  if(besuch||besuchWechsel||!privData||!hoGeladen||!/^\d{4}-\d\d-\d\d$/.test(d)||!HO_ART[k]||d<berlinDay())return;
  const wd=wTag(d);if(wd<1||wd>5)return;
  hoAenderung[d]=hoWert(d)===k?null:k;
  // wieder wie gespeichert – nicht während eines Speicherns: hoDaten ist dann noch der Stand davor, die Rücknahme muss bleiben
  if(!hoSpeichert&&(hoWahlAm(d,hoDaten)||null)===hoAenderung[d])delete hoAenderung[d];
  hoStatus="";hoPlanen();hoAnzeigen();
}
binde(document,"click",e=>{const b=e.target.closest("button[data-ho]");if(!b||b.disabled)return;const [d,k]=b.dataset.ho.split("|");hoTippen(d,k);});
function hoWahlHTML(w){
  const kn=(t,k)=>`<button type="button" class="${{B:"bu",H:"ho",F:"fr",K:"kr"}[k]}${t.wahl&&t.k===k?" an":""}${!t.wahl&&k==="B"?" vg":""}" data-ho="${t.d}|${k}" aria-pressed="${!!(t.wahl&&t.k===k)}" aria-label="${esc(tagKurz(t.d)+": "+HO_ART[k])}"${t.vorbei?" disabled":""}><span class="l">${HO_ART[k]}</span><span class="kz">${k==="H"?"HO":HO_ART[k]}</span></button>`;
  return `<div class="wahl" data-mo="${esc(w.montag)}">${w.ohneKopf?"":`<div class="k"><b>${esc(w.titel)}</b><span>${esc(w.info)}</span></div>`}<div class="wt">${w.tage.map(t=>{
    if(t.fest)return `<div class="ur"><small>${esc(tagKurz(t.d))}</small><div class="opt"><span class="fx${t.k==="U"?" fr":""}">${esc(t.k==="U"?"Urlaub":t.k==="FT"?"Feiertag":t.txt)}</span><span class="qu">${esc(t.k==="U"?"aus Kalender":t.k==="FT"?t.txt:"")}</span></div></div>`;
    return `<div class="${!t.wahl&&!t.vorbei?"u":""}${t.vorbei?" vorbei":""}"><small>${esc(tagKurz(t.d))}</small><div class="opt">${HO_CODES.map(k=>kn(t,k)).join("")}</div></div>`;
  }).join("")}</div>${w.tipp?`<div class="tipp">${esc(w.tipp)}</div>`:""}</div>`;
}
// Seite „Dienst“: diese und nächste Woche (nur mit PIN, nicht im Besuchsmodus)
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
  else h+=hoWahlHTML(hoWoche(m0,"Diese Woche",jetzt,ho,calData))+hoWahlHTML({...hoWoche(dnPlus(m0,7),"Nächste Woche",jetzt,ho,calData),tipp:"Urlaub kommt aus dem gemeinsamen Kalender (grün, „Urlaub“ im Titel) · Feiertage sind vorbelegt"});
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

/* ---------- Heizung: Absenkung auf 18 °C, wenn beide außer Haus sind ----------
   An Tagen, an denen sie Büro hat UND du Dienst hast: Beginn = später von (frühester Beginn, deine Losfahrzeit), Ende =
   früher von (spätestes Ende, Dienstende + Fahrzeit) minus Vorheizen; nur ab einer Mindestdauer – diese vier Werte stehen in
   den Regeln (RG.abBeginn, RG.abEnde, RG.abVorheiz, RG.abDauer; ohne Beginn und Ende gibt es kein Fenster). Gerechnet wird hier (nur hier liegen Dienste, Kalender
   und Auswahl im Klartext) aus den PIN-Daten (privData; im Besuchsmodus gibt es sie nicht – dann ruhen neue Pläne, der zuletzt
   gesendete läuft beim Heizungsdienst weiter); der Heizungsdienst bekommt NUR die Zeitfenster (POST /plan) und führt sie selbst
   aus. Gesendet wird nur mit frischen Daten vom Speicher und nur bei Änderung. Tage, an denen du krank („K“) bist oder sie
   Homeoffice, frei, krank oder Urlaub hat, haben kein Fenster. */
const AB_TAGE=7, AB_LANG=10*3600e3;
function absenkFenster(jetzt,q){
  q=q||{};
  if(!RG.abBeginn||!RG.abEnde)return [];
  const heute=bTag(jetzt), dl=dienstListe(q.priv), wm=+q.wegMin>0&&+q.wegMin<240?Math.round(+q.wegMin):RG.wegSchaetz, roh=[];
  for(let i=0;i<AB_TAGE;i++){
    const d=dnPlus(heute,i);if(sieTag(d,q).k!=="B")continue;
    for(const s of dl.filter(s=>s.d===d)){
      const von=Math.max(berlinMs(d,RG.abBeginn),s.a-(RG.wegVorlauf+wm)*60e3), bis=Math.min(berlinMs(d,RG.abEnde),s.b+wm*60e3)-RG.abVorheiz*60e3;
      if(bis-von>=RG.abDauer*60e3)roh.push({von,bis:Math.min(bis,von+AB_LANG)});
    }
  }
  roh.sort((a,b)=>a.von-b.von);
  const r=[];for(const f of roh){const l=r[r.length-1];if(l&&f.von<=l.bis)l.bis=Math.min(Math.max(l.bis,f.bis),l.von+AB_LANG);else r.push({...f});}
  return r.filter(f=>f.bis>jetzt).slice(0,14);
}
// Was gesendet wird: kommende Fenster; ein schon laufendes nur, wenn der Dienst es gerade führt (bzw. als nächstes hatte) –
// sonst wurde es mit „Wir sind da“ beendet (auch auf einem anderen Gerät) und darf nicht wieder anlaufen. Ein laufendes
// Fenster geht mit dem Beginn an den Dienst, mit dem er es führt. weg: auf diesem Gerät beendete Fenster.
function absenkSendeplan(jetzt,fenster,srv,weg){
  const ueber=(a,f)=>a&&Number.isFinite(a.von)&&Number.isFinite(a.bis)&&a.von<f.bis&&f.von<a.bis;
  const out=[];
  for(const f of fenster||[]){
    if((weg||[]).some(w=>ueber(w,f)))continue;
    if(f.von>jetzt){out.push({von:f.von,bis:f.bis});continue;}
    const a=ueber(srv?.absenkung,f)?srv.absenkung:ueber(srv?.naechste,f)?srv.naechste:null;
    // mit dem Beginn, den der Dienst kennt; wird es dadurch kürzer als erlaubt, endet es lieber jetzt
    if(a&&f.bis-a.von>=RG.abDauer*60e3)out.push({von:a.von,bis:Math.min(f.bis,a.von+AB_LANG)});
  }
  return out;
}
var privFrisch=0, calFrisch=0, abGesendet=null, abTimer=null, abLaeuft=false, abInfo="", abAbgleich=0;
const abWegListe=()=>[store.get("abWeg",[])].flat().filter(w=>w&&Number.isFinite(w.von)&&Number.isFinite(w.bis)&&w.bis>Date.now());
function absenkPruefen(){clearTimeout(abTimer);abTimer=setTimeout(absenkSenden,3000);}
// Nur mit frischen Daten vom Speicher (nicht aus dem Gerätespeicher): Dienste, Termine, Homeoffice-Auswahl; dazu ein frischer
// Stand des Heizungsdienstes (er sagt, welches Fenster gerade läuft)
function absenkBereit(){
  return !abgemeldet&&!!heatUrl&&!!store.get(HEAT_KEY,"")&&!!privData&&!!privFrisch&&dnPause!==undefined&&!!calData&&!!calFrisch&&hoGeladen&&!!hoFrisch
    &&!!heatData&&Date.now()-Date.parse(heatData.stand)<10*60000;
}
async function absenkSenden(){
  if(abLaeuft||!absenkBereit())return;
  const jetzt=Date.now();
  const fenster=absenkSendeplan(jetzt,absenkFenster(jetzt,{priv:privData,cal:calData,ho:hoDaten,wegMin:+store.get("wegMin",0)||0}),
    {absenkung:heatData.absenkung,naechste:heatData.naechste},abWegListe());
  saPlanSenden(fenster);   // dieselben Zeitfenster für die Automatik des Saugroboters (eigener Abgleich, nur wenn sie an ist)
  const alt=abGesendet||store.get("abPlan",null), altF=alt&&Array.isArray(alt.f)?alt.f.filter(f=>f&&f.bis>jetzt):null;
  // Kennt der Dienst ein anderes nächstes Fenster (z. B. ein anderes Gerät hat beim Abmelden den Plan gelöscht), wird neu
  // gesendet – höchstens alle 30 min, damit zwei Geräte mit verschiedenem Stand sich nicht ständig abwechseln
  const n=fenster.find(f=>f.von>jetzt)||null, sn=heatData.naechste||null;
  const anders=(n?n.von+"-"+n.bis:"")!==(sn&&Number.isFinite(sn.von)?sn.von+"-"+sn.bis:"");
  // unverändert (vorbeigegangene Fenster zählen nicht – die vergisst der Dienst selbst): nichts senden, höchstens alle 12 h zur Sicherheit
  const gleich=altF&&JSON.stringify(altF)===JSON.stringify(fenster)&&jetzt-alt.t<12*3600e3;
  if(gleich&&(!anders||jetzt-abAbgleich<30*60000))return;
  if(gleich)abAbgleich=jetzt;
  abLaeuft=true;
  try{
    const d=await heatCall("/plan",{v:1,fenster});
    abGesendet={f:fenster,t:Date.now()};store.set("abPlan",abGesendet);abInfo="";
    if(heatData&&d&&typeof d==="object"&&Array.isArray(d.fenster)){
      const ok=x=>x&&Number.isFinite(x.von)&&Number.isFinite(x.bis)?{von:x.von,bis:x.bis}:null, n=d.fenster.find(f=>f&&f.von>Date.now());
      heatData.absenkung=ok(d.aktiv);heatData.naechste=ok(n);}
  }catch(e){
    abInfo="Absenkplan nicht übertragen ("+errTxt(e)+")";
    if(e.status===401)heatFail(e);else{clearTimeout(abTimer);abTimer=setTimeout(absenkSenden,5*60000);}
  }finally{abLaeuft=false;}
  absenkBand();if(uebBereit)uebersichtZeigen();
}
// laufende/nächste Absenkung laut Heizungsdienst (nur mit Heizungs-Passwort)
function absenkAnzeige(){
  if(!heatData||!store.get(HEAT_KEY,""))return null;
  const ok=x=>x&&Number.isFinite(x.von)&&Number.isFinite(x.bis)&&x.bis>Date.now()?{von:x.von,bis:x.bis}:null;
  const a={aktiv:ok(heatData.absenkung),naechste:ok(heatData.naechste)};
  return a.aktiv||a.naechste?a:null;
}
// „Wir sind da“: laufendes Fenster sofort beenden (der Dienst stellt die vorige Einstellung wieder her); auf diesem Gerät merken,
// damit es nicht wieder mitgesendet wird
async function absenkEnde(){
  const a=heatData?.absenkung, b=$("#ab-da");if(b)b.disabled=true;
  saPlanEnde();   // Saugroboter: Fenster auch dort beenden (hat die Automatik ihn gestartet, fährt er zur Station)
  try{await heatCall("/plan/ende",{});
    if(a&&Number.isFinite(a.von)&&Number.isFinite(a.bis)){const l=abWegListe();l.push({von:a.von,bis:a.bis});store.set("abWeg",l.slice(-10));}
    if(heatData)heatData.absenkung=null;
    toast("Absenkung beendet – die Heizung stellt die vorige Einstellung wieder her");}
  catch(e){toast("Nicht beendet: "+errTxt(e));if(e.status===401)heatFail(e);}
  absenkBand();if(uebBereit)uebersichtZeigen();loadHeat();
}
// Abmelden: Plan im Heizungsdienst löschen (ein laufendes Fenster endet sofort) – noch mit dem Passwort, bevor es entfernt wird
function absenkLeeren(){
  const pass=store.get(HEAT_KEY,"");if(!heatUrl||!pass)return;
  try{fetch(heatUrl+"/plan",{method:"POST",keepalive:true,cache:"no-store",headers:{"X-Castle-Pass":pass,"X-Castle-Geraet":GERAET,"Content-Type":"application/json"},
    body:JSON.stringify({v:1,fenster:[]})}).catch(()=>{});}catch{}
}
// Band über der Heizung (Seite „Steuern“): laufende Absenkung mit „Wir sind da“, sonst die nächste
function absenkBand(){
  const el=$("#ab-band");if(!el)return;
  const a=absenkAnzeige();   // auch im Besuchsmodus: der zuletzt gesendete Plan läuft beim Heizungsdienst weiter
  // Wochentag, Datum und Uhrzeit nicht auseinanderbrechen („Mi 02.12. 09:00“ bleibt eine Einheit): geschützte Leerzeichen,
  // hinter dem Bis-Strich ein Wortverbinder (U+2060), damit auch „09:00–15:00“ zusammenbleibt
  const nb=s=>String(s).replace(/ /g,"\u00a0").replace(/–/g,"–\u2060");
  let h="";
  if(a?.aktiv)h=`<div class="abb an"><span><b>Abgesenkt auf 18° bis ${esc(fmtT(a.aktiv.bis))}</b><small>${besuch?"":"ihr seid beide außer Haus · "}danach die vorige Einstellung${a.naechste?` · nächste ${esc(nb(tagKurz(bTag(a.naechste.von))+" "+fmtT(a.naechste.von)))}`:""}</small></span><button type="button" class="btn" id="ab-da">Wir sind da</button></div>`;
  else if(a?.naechste)h=`<div class="abb"><span><b>Nächste Absenkung ${esc(nb((bTag(a.naechste.von)===berlinDay()?"heute":tagKurz(bTag(a.naechste.von)))+" "+fmtT(a.naechste.von)+"–"+fmtT(a.naechste.bis)))}</b><small>${besuch?"alle Räume 18°":"alle Räume 18°, solange ihr beide außer Haus seid"}</small></span></div>`;
  if(h&&abInfo)h+=`<div class="ab-fehler">${esc(abInfo)}</div>`;
  el.hidden=!h;if(el._html!==h){el.innerHTML=h;el._html=h;}
}
binde(document,"click",e=>{if(e.target.closest("#ab-da"))absenkEnde();});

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
function warnungZeigen(){
  const el=$("#warnung");if(!el)return;
  const jetzt=Date.now(), w=warnungBerechnen(jetzt,dwdAktuell(),wxRoh);
  const wann=a=>[a.von&&a.von>jetzt?"ab "+(bTag(a.von)===bTag(jetzt)?"":WT_KURZ[wTag(bTag(a.von))]+" ")+fmtT(a.von):"",a.bis?"bis "+(bTag(a.bis)===bTag(jetzt)?"":WT_KURZ[wTag(bTag(a.bis))]+" ")+fmtT(a.bis):""].filter(Boolean).join(" ");
  const kurz=t=>t.length>160?t.slice(0,159).replace(/\s+\S*$/,"")+" …":t;
  // je Hinweis: Titel, Text (Band, „Wetter“) und kurz (Hinweis unter der Uhr)
  const L=w.alerts.map(a=>({b:a.titel,s:[wann(a),kurz(a.text)].filter(Boolean).join(" · "),k:wann(a)||"amtliche Warnung",t:a.text}));
  if(w.glatt)L.push({b:`Glätte möglich${w.glatt.t>jetzt+5*60e3?" ab "+fmtT(w.glatt.t):""}`,s:`um ${w.glatt.temp}° und Niederschlag – Wege, Brücken und Bahnsteige vorsichtig`,k:`um ${w.glatt.temp}° und Niederschlag`});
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
  try{const d=await getJSON(DWD_URL);if(!d||!Array.isArray(d.alerts))throw new Error("unerwartete Antwort");dwd=d.alerts.filter(x=>x&&typeof x==="object");dwdOk=Date.now();dwdFehl=false;dsLive("warnungen",true);}
  catch(e){dwdFehl=true;dsLive("warnungen",false,e);console.warn("Warnungen:",e&&e.message);}
  warnungZeigen();
}
setTimeout(loadDwd,5000);
setInterval(()=>{dwdTick++;const night=nachtAktiv();if(!document.hidden&&(!night||dwdTick%3===0))loadDwd();else warnungZeigen();},10*60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-dwdOk>10*60000)loadDwd();});
/* „Zuhause“ (rechte Spalte der Übersicht):
   - Futter und Klo als große Kacheln: antippen stellt direkt zurück (petTipp, wie auf „Haushalt“, mit „Rückgängig“);
     orange ab PET_DUE, rot ab PET_GRR Stunden
   - je Raum eine Zeile „Name · Ist · Feuchte“ in einem Kasten, antippen → „Steuern“ (dort wird mit −/+ geregelt). Darunter klein,
     was auf „Steuern“ als Hinweis steht (Absenkung, Fenster-Pause, Fenster offen, lüften) bzw. die Rückmeldung einer Eingabe dort.
   Passt die rechte Spalte der Wand nicht ohne Blättern, rückt sie enger zusammen (rechtsEng, Klasse „eng“ in index.html). */
function petVor(t){const a=petAgo(t);return !t?"noch nie":a==="jetzt"?"jetzt":"vor "+a;}
const ZH_RAEUME=6, ZH_OK_MS=5000;   // höchstens 6 Räume · „gesetzt“ steht 5 s
const ZH_TROPFEN='<svg viewBox="0 0 10 13" aria-hidden="true"><path d="M5 .6C3.6 2.8.8 6 .8 8.5a4.2 4.2 0 0 0 8.4 0C9.2 6 6.4 2.8 5 .6Z" fill="currentColor"/></svg>';
let zhTimer=null;
function raeumeHTML(){
  const jetzt=Date.now();let bald=Infinity;
  const h=(Array.isArray(heatData?.raeume)?heatData.raeume:[]).slice(0,ZH_RAEUME).map(r=>{
    const pend=heatPending[r.id], soll=pend?pend.t:r.soll, heizt=(r.leistung||0)>0, feucht=raumFeucht(r), pause=raumPause(r), fs=feuchteStufe(r), fw=feuchteWert(r);
    const ok=!pend&&jetzt-(heatGesetzt[r.id]||0)<ZH_OK_MS;if(ok)bald=Math.min(bald,heatGesetzt[r.id]+ZH_OK_MS-jetzt);
    const sv=soll!=null?f1(soll)+"°":"aus";
    // Hinweis unter dem Namen: zuerst die eigene Eingabe, sonst wie die Hinweise auf „Steuern“
    const [st,stk]=pend?[`stellt auf ${sv} …`,"neu"]:ok?["✓ gesetzt","ok"]:r.ab?["Absenkung 18°","ab"]:pause?[`Fenster · bis ${fmtT(pause.bis)}`,"fe"]
      :r.fenster?["Fenster offen","fe"]:r.fensterOffen?["Fenster offen?","fr"]:feucht?["lüften","lu"]:["",""];
    const fe=fw!=null?fw+" %":"";
    const kl=["zr",heizt?"heizt":"",feucht?"feucht":"",fs?"fe-"+fs:"",r.an||pend?"":"aus",pend?"neu":"",pend?.busy?"busy":"",ok?"ok":""].filter(Boolean).join(" ");
    const tit=`${r.name}${heizt?` · heizt mit ${Math.round(r.leistung)} %`:""}${feucht?` · ${feuchtTitel(r)}`:""}`;
    return `<div class="${kl}" data-z="${esc(r.id)}" title="${esc(tit+" · eingestellt "+sv)}"><a class="zr-a" href="#steuern" aria-label="${esc(`${r.name}: ${f1(r.ist)} Grad${fe?", Luftfeuchte "+fe:""}, eingestellt ${sv}${st?", "+st:""} – antippen für Steuern`)}">`
      +`<span class="zr-n">${esc(r.name)}</span><span class="zr-i">${f1(r.ist)}°</span><span class="zr-h">${fe?ZH_TROPFEN+esc(fe):""}</span>${st?`<small class="zr-st ${stk}">${esc(st)}</small>`:""}</a></div>`;
  }).join("");
  // „gesetzt“ nach 5 s wieder ausblenden
  clearTimeout(zhTimer);if(bald<Infinity)zhTimer=setTimeout(()=>{if(uebBereit)zuhauseZeigen();},bald+50);
  return h;
}
function zuhauseZeigen(){
  const box=$("#zuhause"), rz=$("#zuhause-r");if(!box||!rz)return;
  const heizPw=!!store.get(HEAT_KEY,""), lichtPw=!!store.get(LICHT_KEY,"");
  const pz=$("#zuhause-pet"), petOk=!!(pz&&lichtUrl&&lichtPw&&petData);
  if(pz){pz.hidden=!petOk;
    if(petOk)for(const b of pz.querySelectorAll(".pk")){
      const a=b.dataset.art, x=petData[a], alt=x?Date.now()-x:Infinity, v=b.querySelector("b"), txt=petVor(x);
      if(v&&v.textContent!==txt)v.textContent=txt;
      b.classList.toggle("due",!x||(alt>PET_DUE[a]*3600e3&&alt<=PET_GRR*3600e3));b.classList.toggle("alt",!!x&&alt>PET_GRR*3600e3);
      const was=a==="futter"?"Futter":"Katzenklo", lab=`${was}: ${txt} – antippen: jetzt ${a==="futter"?"gefüttert":"gereinigt"}`;
      if(b.getAttribute("aria-label")!==lab)b.setAttribute("aria-label",lab);
      b.title=(a==="futter"?"Zuletzt gefüttert":"Klo zuletzt gereinigt")+(x?": "+new Date(x).toLocaleString("de-DE",{timeZone:"Europe/Berlin",weekday:"short",hour:"2-digit",minute:"2-digit"}):": noch nie");}}
  // Räume (Anzeige, geregelt wird auf „Steuern“); ohne Heizungsdaten und ohne Passwort der Hinweis darauf
  const rh=raeumeHTML(), hp=$("#zuhause-h"), ohnePw=!rh&&!!heatUrl&&!heizPw;
  rz.hidden=!rh;if(rz._html!==rh){rz.innerHTML=rh;rz._html=rh;}
  if(hp)hp.hidden=!ohnePw;
  // Störung der Heizung (wie auf „Steuern“ im Hinweis über den Räumen): kurz, antippen → „Steuern“
  const hm=$("#heat-msg"), hf=$("#zuhause-f"), fehler=heizPw&&hm&&!hm.hidden?hm.textContent.replace(/\s+/g," ").trim():"";
  if(hf){hf.hidden=!fehler;if(hf.textContent!==fehler)hf.textContent=fehler;}
  // Saugroboter: Karte unter den Räumen (auch im Besuchsmodus)
  const sz=$("#zuhause-s");let sh="";try{sh=saKarteHTML();}catch(e){console.warn("Saugroboter:",e&&e.message);}
  if(sz){if(sz.hidden!==!sh)sz.hidden=!sh;if(sz._html!==sh){sz.innerHTML=sh;sz._html=sh;}}
  // Licht: Zahl der Bereiche, in denen es brennt, am Knopf „Steuern“ der Leiste (nichts, wenn alles aus ist); die Namen stehen
  // im title. Offene Notizen stehen als Zettel in der rechten Spalte – dafür gibt es hier kein eigenes Feld mehr.
  const an=lichtData&&lichtPw?lichtData.bereiche.filter(b=>b.an&&!LICHT_AUSBLENDEN.includes(b.name.trim().toLowerCase())):[];
  const nl=$("#nav-licht"), na=nl?.parentElement;
  if(nl&&na){
    const lh=an.length?`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2zM9 20h6v1a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"/></svg>${an.length}`:"";
    const lt=lh?"Licht an: "+an.map(b=>b.name).join(", "):"", la=lh?`Steuern – Licht in ${an.length===1?"einem Bereich":an.length+" Bereichen"} an`:"";
    if(nl.hidden!==!lh)nl.hidden=!lh;
    if(nl._html!==lh){nl.innerHTML=lh;nl._html=lh;}
    if((nl.getAttribute("title")||"")!==lt){if(lt)nl.title=lt;else nl.removeAttribute("title");}
    if((na.getAttribute("aria-label")||"")!==la){if(la)na.setAttribute("aria-label",la);else na.removeAttribute("aria-label");}
  }
  // laufende Absenkung (beide außer Haus) – mit PIN und im Besuchsmodus (der gesendete Plan läuft weiter) – klein neben der Überschrift
  const ab=besuch||privData?absenkAnzeige():null, abEl=$("#zuhause-ab"), abT=ab?.aktiv?`abgesenkt 18° bis ${fmtT(ab.aktiv.bis)}`:"";
  if(abEl){abEl.hidden=!abT;if(abEl.textContent!==abT)abEl.textContent=abT;}
  box.hidden=!petOk&&!rh&&!fehler&&!ohnePw&&!sh;
  lueftZeigen();gastWlanZeigen();
  rechtsEng();
}
/* Lüftungsband (nur auf der Übersicht, über dem Fokus; Aufbau wie das Unwetterband): Räume, die gelüftet werden sollten
   (raumFeucht: ab 65 %, weg erst unter 63 %, nicht bei offenem Fenster) – „Bad lüften · 68 % Luftfeuchte“, mehrere zusammen
   „Bad und Schlafen lüften · 68 % / 66 %“ (feuchteste zuerst); orange, ab 70 % rot. Antippen → „Steuern“. Nichts Privates: auch
   im Besuchsmodus. Nur mit Heizungs-Passwort und höchstens 20 min altem Stand. Es steht in der Mitte (nicht über der ganzen
   Seite): Die Zeitleiste darunter blättert und blendet unten weich aus (zlRand), die rechte Spalte verliert keine Höhe. */
function lueftListe(){
  if(!heatData||!Array.isArray(heatData.raeume)||!store.get(HEAT_KEY,"")||!(Date.now()-Date.parse(heatData.stand)<20*60000))return [];
  return heatData.raeume.filter(r=>r&&raumFeucht(r)).map(r=>({name:String(r.name||"Raum").trim()||"Raum",f:feuchteWert(r)})).sort((a,b)=>b.f-a.f);
}
function lueftZeigen(){
  const el=$("#lueft");if(!el)return;
  const l=lueftListe(), n=l.map(x=>x.name), rot=l.some(x=>x.f>=FEUCHT_BA);
  const wer=n.length<2?n.join(""):n.slice(0,-1).join(", ")+" und "+n[n.length-1];
  // Zahl und „%“ untrennbar (geschütztes Leerzeichen): am Handy bricht die Zeile nie zwischen „72“ und „%“ um
  const h=l.length?`<a class="warn-a" href="#steuern"><b>${ZH_TROPFEN}${esc(`${wer} lüften · ${l.length===1?l[0].f+"\u00a0% Luftfeuchte":l.map(x=>x.f+"\u00a0%").join(" / ")}`)}</b> <small>Fenster 5–10 min weit öffnen · antippen für Steuern</small></a>`:"";
  const kl="warnung lueft"+(h?(rot?" rot":" orange")+(el.classList.contains("knapp")?" knapp":""):"");   // „knapp“ setzt lueftKnapp
  if(el.className!==kl)el.className=kl;
  const neu=el._html!==h||el.hidden!==!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  if(el.hidden!==!h)el.hidden=!h;
  if(neu&&uebBereit)zlRand();   // Band kam, ging oder wurde länger: Platz unten neu prüfen
}
// Sicherheitsnetz Wand: Die rechte Spalte soll ohne Blättern passen. Erst ohne Hilfen messen; läuft sie über, zuerst „knapp“
// (die Felder der Robby-Karte fallen weg), reicht das nicht, zusätzlich „eng“ (alles rückt zusammen) – im selben Durchlauf,
// also ohne Flackern. Unsichtbar (andere Seite): nichts ändern.
function rechtsEng(){
  const re=$(".rechts");if(!re||!re.clientHeight)return;
  re.classList.remove("knapp","eng");
  if(re.scrollHeight>re.clientHeight+1)re.classList.add("knapp");   // 1. Stufe: Felder der Robby-Karte (zuletzt, Automatik) weglassen
  if(re.scrollHeight>re.clientHeight+1)re.classList.add("eng");
  saZeilePassen();   // „eng“ ändert die Breite für den Text der Saugroboter-Zeile (kleineres Symbol)
  katzinger();
}
// Pille „Regen ab 13:00 · 70 %“ rechts: nur, wenn der Beginn nicht schon in der Zeitleiste steht (heute, unter den 12 Einträgen)
// und es laut Radar (js/radar.js) nicht gerade regnet
function regenPille(L){
  const pr=$("#pill-rain");if(!pr)return;
  // … und nicht, wenn das Radar die Stunde der Pille ganz als trocken abdeckt
  let inZl=false;if(pr._rg)try{const r=typeof radarRegen==="function"?radarRegen(Date.now()):null;
    inZl=(L||lageJetzt()).zeitleiste.some(x=>x.regen)||!!r?.jetzt||!!(r&&!r.beginn&&Number.isFinite(pr._rg.t)&&pr._rg.t+36e5<=r.bis);}catch{}
  const h=!pr._rg||inZl;if(pr.hidden!==h)pr.hidden=h;
}
function uebersichtZeigen(){
  try{lueftZeigen();}catch(e){console.warn("Übersicht:",e&&e.message);}   // vor dem Zeichnen: das Band ändert die Höhe
  let L=null;try{L=lageJetzt();}catch(e){console.warn("Lage:",e&&e.message);}
  if(L)for(const f of [fokusZeigen,werwoZeigen,zeitleisteZeigen,tageskartenZeigen,regenPille])try{f(L);}catch(e){console.warn("Übersicht:",e&&e.message);}
  try{zuhauseZeigen();}catch(e){console.warn("Übersicht:",e&&e.message);}
  katzinger(L);
}

/* ---------- Musik (Sonos) ----------
   Eigener Dienst (musik/, mit dem Licht-Passwort) meldet, was gerade über Sonos läuft. Startet Musik, erscheint sie auf dem
   Tablet von selbst groß über allem (auch im Besuchsmodus; nicht nachts, nicht auf dem Handy, nicht bei Fernsehton); ein Tipp
   macht sie klein – dann steht sie als Kachel in der Kachelreihe (statt der dritten Kachel), ein Tipp auf die Kachel zeigt sie
   wieder groß. Bei Pause oder Ende schließt sich die große Ansicht von selbst. Warnungen (S4, Unwetter) schließen sie nicht:
   die wichtigste Zeile der Übersicht steht oben in der großen Ansicht mit.
   Weggetippt wird je Gerät und je Hören gemerkt („seit“ vom Dienst): ein neuer Titel holt die große Ansicht nicht zurück,
   ein neuer Start nach über 1 min Ruhe schon. Das Titelbild holt der Dienst (die Seite lädt keine fremden Adressen).
   Bedienung in der großen Ansicht: Pause, Titel vor/zurück, Lautstärke, Zufall, Wiederholen, Spulen (Tipp auf den Balken).
   „Räume“ öffnet ein Fenster (auch von „Freizeit“ aus): Räume zusammenschalten oder trennen, Lautstärke je Raum, zu einem
   Raum mit anderer Musik wechseln. */
var muUrl=null, muData=null, muEmpfang=0, muLaedt=false, muFehl=0, muTimer=null, muGross=false, muHand=false, muBild={h:"",url:"",laedt:""},
  muBusy="", muMeldT=null, muVerbPoll=null, muUhr=null, muKachelAlt="",
  muBlatt=false, muRaum=null, muSBusy="", muSTimer=null, muSMeldT=null;
const MU_KLEIN="muKlein", MU_SCHRITT=3;
const MU_SVG={zurueck:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h2.5v14H6zM20 5.5v13L10 12z"/></svg>',weiter:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 5H18v14h-2.5zM4 5.5v13L14 12z"/></svg>',
  pause:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/></svg>',spielen:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.8v14.4L19.5 12z"/></svg>',
  zufall:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.6 9.2 5.4 4 4 5.4l5.2 5.2zM14.5 4l2 2L4 18.6 5.4 20 18 7.5l2 2V4zm.3 9.4-1.4 1.4 3.1 3.1-2 2.1H20v-5.5l-2 2z"/></svg>',
  wieder:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z"/></svg>'};
const muText=(v,max=160)=>typeof v==="string"?v.slice(0,max):"";
// Antwort des Dienstes prüfen und auf das Nötige kürzen; alles Unerwartete gilt als Störung
function muGut(d){
  if(!d||typeof d!=="object"||typeof d.verbunden!=="boolean")throw new Error("unerwartete Antwort");
  if(!d.verbunden)return {verbunden:false,eingerichtet:d.eingerichtet===true,verloren:d.verloren===true,zustand:"aus"};
  const z=["spielt","pause"].includes(d.zustand)?d.zustand:"aus";
  if(z==="aus")return {verbunden:true,zustand:"aus"};
  const zahl=v=>Number.isFinite(v)&&v>=0?v:0, k=d.kann&&typeof d.kann==="object"?d.kann:{}, n=d.naechstes&&typeof d.naechstes==="object"?d.naechstes:null;
  return {verbunden:true,zustand:z,jetzt:zahl(d.jetzt),seit:zahl(d.seit),zuletzt:zahl(d.zuletzt),raum:muText(d.raum,60),art:["musik","radio","eingang"].includes(d.art)?d.art:"musik",
    titel:muText(d.titel)||"Musik",von:muText(d.von),album:muText(d.album),dienst:muText(d.dienst,40),dauer:zahl(d.dauer),pos:zahl(d.pos),posZeit:zahl(d.posZeit),
    laut:Number.isFinite(d.laut)?Math.max(0,Math.min(100,Math.round(d.laut))):null,stumm:d.stumm===true,
    kann:{pause:k.pause!==false,weiter:k.weiter===true,zurueck:k.zurueck===true,laut:k.laut===true&&Number.isFinite(d.laut),spulen:k.spulen===true,zufall:k.zufall===true,wieder:k.wieder===true},
    zufall:d.zufall===true,wieder:["alle","eins"].includes(d.wieder)?d.wieder:"aus",
    bild:/^[0-9a-f]{16}$/.test(d.bild||"")?d.bild:"",naechstes:n&&muText(n.titel)?{titel:muText(n.titel),von:muText(n.von)}:null};
}
async function muCall(pfad,body){
  const r=await fetchT(muUrl+pfad,{method:body?"POST":"GET",cache:"no-store",
    headers:{"X-Castle-Pass":store.get(LICHT_KEY,""),"X-Castle-Geraet":GERAET,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined},15000);
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d.error||("Fehler "+r.status));e.status=r.status;throw e;}
  return d;
}
async function muUrlHolen(){
  if(muUrl===null){try{muUrl=dienstAdresse((await getJSON("data/musik.json")).url);}catch(e){muUrl=e?.message==="404"?"":null;}}   // offline: später erneut
  return muUrl;
}
const muBereit=()=>!!muUrl&&!!store.get(LICHT_KEY,"")&&!abgemeldet;
const muLaeuft=()=>muBereit()&&!!muData&&muData.verbunden&&muData.zustand!=="aus";
const muNacht=()=>{const n=$("#night");return !!n&&!n.hidden;};
// Abfragetakt: beim Spielen 5 s, sonst 30 s (kurz nach einer Bedienung 15 s); ohne Zugang 1 min; in der Nachtanzeige und
// nicht verbunden 5 min.
// Ein verdecktes Fenster fragt nicht (muLaden), ohne eingerichteten Dienst (keine Adresse) endet der Takt.
function muTakt(){
  clearTimeout(muTimer);
  if(muUrl==="")return;
  const ms=!muBereit()?60e3:muNacht()?5*60e3:!muData?30e3:muData.zustand==="spielt"?5e3:!muData.verbunden?5*60e3:Date.now()-lastTouch<120000?15e3:30e3;
  muTimer=setTimeout(muLaden,ms);
}
async function muLaden(){
  if(muLaedt)return;
  if(document.hidden||abgemeldet){muTakt();return;}
  muLaedt=true;
  try{
    await muUrlHolen();
    if(muBereit()){
      try{const d=muGut(await muCall("/status"));if(!abgemeldet){muData=d;muEmpfang=Date.now();muFehl=0;}}
      catch(e){if(e.status===401||e.status===429||++muFehl>=3)muData=null;}   // drei Aussetzer in Folge: nichts mehr zeigen
    }else muData=null;
  }finally{muLaedt=false;}
  muAlles();muTakt();
}
function muAlles(){
  try{if(muBlatt&&(!muBereit()||!muData||!muData.verbunden||muNacht()))muBlattZu();
    muAuto();muGrossZeigen();muKasten();
    const k=muKachelHTML();if(k!==muKachelAlt){muKachelAlt=k;if(uebBereit)fokusZeigen();}
    if(muLaeuft()&&muData.bild)muBildHolen(muData.bild);
    muBilderSetzen();}
  catch(e){console.warn("Musik:",e&&e.message);}
}
// Groß von selbst: nur wenn gerade gespielt wird, dieses Hören hier noch nicht weggetippt wurde, auf dem Tablet/Rechner
// (ab 700 px), nicht nachts und nicht mitten in einer Bedienung (20 s Ruhe, kein Eingabefeld). Zu von selbst: bei Pause/Ende.
function muAuto(){
  const d=muData, an=muLaeuft();
  if(muGross){
    if(!an||muNacht()||(d.zustand!=="spielt"&&!muHand))muZu(false);
    else if(d.zustand==="spielt")muHand=false;
    return;
  }
  if(!an||d.zustand!=="spielt"||!d.seit||store.get(MU_KLEIN,0)===d.seit)return;
  if(innerWidth<700||isNight()||muNacht()||muBlatt||document.documentElement.classList.contains("nz-offen")||Date.now()-lastTouch<20e3||/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName||""))return;
  muAuf(false);
}
function muAuf(hand){
  const g=$("#mu-g");if(!g||!muLaeuft())return;
  muGross=true;muHand=!!hand&&muData.zustand!=="spielt";g.hidden=false;   // „von Hand“ zählt nur für die pausierte Ansicht (sie bliebe sonst nicht offen)
  clearInterval(muUhr);muUhr=setInterval(muLauf,1000);
  muGrossZeigen();muBilderSetzen();
}
// merken=true: von Hand weggetippt – dieses Hören kommt hier nicht von selbst wieder
function muZu(merken){
  const g=$("#mu-g");if(g)g.hidden=true;
  if(merken&&muData&&muData.seit)store.set(MU_KLEIN,muData.seit);
  muGross=false;muHand=false;clearInterval(muUhr);muUhr=null;
}
const muZeit=ms=>{const s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");};
// Position jetzt: Stand des Dienstes + seither vergangene Zeit (nur beim Spielen)
function muPos(){
  const d=muData;if(!d)return 0;
  let p=d.pos;if(d.zustand==="spielt")p+=Math.max(0,d.jetzt-d.posZeit)+(Date.now()-muEmpfang);
  return d.dauer?Math.min(p,d.dauer):p;
}
function muLauf(){
  if(!muGross)return;
  setzT("#mu-uhr",new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"}));
  const d=muData, l=$("#mu-lauf");if(!d||!l)return;
  const da=d.dauer>0;if(l.hidden===da)l.hidden=!da;
  if(da){const p=muPos();setzT("#mu-pos",muZeit(p));setzT("#mu-dauer",muZeit(d.dauer));const b=$("#mu-balken");if(b)b.style.width=(100*p/d.dauer).toFixed(1)+"%";}
}
function muGrossZeigen(){
  const g=$("#mu-g");if(!g)return;
  if(!muGross||!muLaeuft()){if(muGross||!g.hidden)muZu(false);return;}
  const d=muData, sp=d.zustand==="spielt";
  g.dataset.z=d.zustand;
  setzT("#mu-wo-t",(sp?(d.art==="radio"?"Radio":d.art==="eingang"?"Eingang":"läuft"):"pausiert")+" · "+d.raum+(d.dienst?" · "+d.dienst:""));
  setzT("#mu-titel",d.titel);setzT("#mu-von",d.von);setzT("#mu-album",d.album&&d.album!==d.titel?d.album:"");
  const kn=$("#mu-kn");
  if(kn){
    const h=(d.kann.zurueck?`<button type="button" data-mu="zurueck" aria-label="Voriger Titel">${MU_SVG.zurueck}</button>`:"")
      +(sp&&!d.kann.pause?"":`<button type="button" class="haupt" data-mu="pp" aria-label="${sp?"Pause":"Weiter spielen"}">${sp?MU_SVG.pause:MU_SVG.spielen}</button>`)
      +(d.kann.weiter?`<button type="button" data-mu="weiter" aria-label="Nächster Titel">${MU_SVG.weiter}</button>`:"")
      +(d.kann.laut?`<span class="mu-laut" role="group" aria-label="Lautstärke"><button type="button" data-mu="leiser" aria-label="Leiser">−</button><b aria-live="polite">${d.stumm?"stumm":d.laut}</b><button type="button" data-mu="lauter" aria-label="Lauter">+</button></span>`:"");
    if(kn._html!==h){kn.innerHTML=h;kn._html=h;}
    kn.classList.toggle("busy",!!muBusy);
  }
  const mm=$("#mu-mehr");
  if(mm){
    const wt={aus:"aus",alle:"alle Titel",eins:"dieser Titel"}[d.wieder];
    const h=(d.kann.zufall?`<button type="button" class="rund${d.zufall?" an":""}" data-mu="zufall" aria-pressed="${d.zufall}" aria-label="Zufällige Reihenfolge">${MU_SVG.zufall}</button>`:"")
      +(d.kann.wieder?`<button type="button" class="rund${d.wieder!=="aus"?" an":""}" data-mu="wieder" aria-pressed="${d.wieder!=="aus"}" aria-label="Wiederholen: ${wt}">${MU_SVG.wieder}${d.wieder==="eins"?"<i>1</i>":""}</button>`:"")
      +'<button type="button" data-mu="blatt-raum">Räume</button>';
    if(mm._html!==h){mm.innerHTML=h;mm._html=h;}
    mm.classList.toggle("busy",!!muBusy);
  }
  const sp2=$("#mu-spul");if(sp2)sp2.classList.toggle("kann",d.kann.spulen&&d.dauer>0);
  const nx=$("#mu-next");if(nx){const h=d.naechstes?`Als Nächstes: <b>${esc(d.naechstes.titel)}</b>${d.naechstes.von?" · "+esc(d.naechstes.von):""}`:"";if(nx._html!==h){nx.innerHTML=h;nx._html=h;}}
  // die wichtigste Zeile der Übersicht (auch eine Warnung) steht oben mit
  const inf=$("#mu-info");
  if(inf){let h="";try{const fo=uebBereit?lageJetzt().fokus:null;if(fo)h=`<b class="${["wa","rot"].includes(fo.kl)?fo.kl:""}">${fett(fo.titel)}</b>${fo.sub?"<span>"+fett(fo.sub)+"</span>":""}`;}catch{}
    if(inf._html!==h){inf.innerHTML=h;inf._html=h;}}
  muLauf();
}
// Bilder: vom Dienst (mit Passwort) holen und als data:-Adresse einsetzen – die Seite lädt nichts von fremden Adressen
async function muBildLaden(h){
  try{
    const r=await fetchT(muUrl+"/bild?h="+h,{headers:{"X-Castle-Pass":store.get(LICHT_KEY,""),"X-Castle-Geraet":GERAET}},15000);
    if(r.ok){const b=await r.blob();
      if(/^image\/(jpeg|png|webp|gif)$/.test(b.type)&&b.size>0&&b.size<=2.1e6)
        return await new Promise((ok,nein)=>{const f=new FileReader();f.onload=()=>ok(String(f.result));f.onerror=()=>nein(new Error("Bild"));f.readAsDataURL(b);});}
  }catch{}
  return "";
}
async function muBildHolen(h){
  if(!h||muBild.h===h||muBild.laedt===h||!muBereit())return;
  muBild.laedt=h;
  const url=await muBildLaden(h);
  if(muBild.laedt!==h)return;
  muBild={h,url:abgemeldet?"":url,laedt:""};muBilderSetzen();   // ohne Bild bleibt der Platzhalter (kein neuer Versuch für diesen Titel)
}
function muBilderSetzen(){
  const u=muLaeuft()&&muData.bild&&muBild.h===muData.bild?muBild.url:"";
  document.querySelectorAll("img[data-mu-bild]").forEach(i=>{if((i.getAttribute("src")||"")!==u){if(u)i.src=u;else i.removeAttribute("src");}});
  const hg=$("#mu-hg");if(hg&&hg._u!==u){hg._u=u;hg.style.backgroundImage=u?`url("${u}")`:"";}
}
function muKachelHTML(){
  if(!muLaeuft())return "";
  const d=muData, sp=d.zustand==="spielt";
  return `<a class="kachel mu-k${sp?"":" pause"}" href="#start" data-mu="auf" role="button" aria-label="Musik groß zeigen: ${esc(d.titel)}${d.von?" – "+esc(d.von):""}"><span class="mu-c"><img data-mu-bild alt=""></span><span class="t"><small class="wo"><i></i><span>${sp?"Musik":"pausiert"} · ${esc(d.raum)}</span></small><b>${esc(d.titel)}</b>${d.von?`<em>${esc(d.von)}</em>`:""}</span></a>`;
}
function muMeld(t){
  const m=$("#mu-meld");if(!m)return;
  clearTimeout(muMeldT);m.textContent=t||"";m.hidden=!t;
  if(t)muMeldT=setTimeout(()=>muMeld(""),5000);
}
async function muBefehl(was,extra){
  if(muBusy||!muLaeuft())return;
  const body=extra||(was==="lauter"?{was:"laut",um:MU_SCHRITT}:was==="leiser"?{was:"laut",um:-MU_SCHRITT}:was==="pp"?{was:muData.zustand==="spielt"?"pause":"spielen"}:["weiter","zurueck","zufall","wieder"].includes(was)?{was}:null);
  if(!body)return;
  muBusy=was;muGrossZeigen();
  try{const d=muGut(await muCall("/befehl",body));if(!abgemeldet){muData=d;muEmpfang=Date.now();muFehl=0;}muMeld("");}
  catch(e){muMeld(muFehlerText(e));}
  finally{muBusy="";muAlles();muTakt();}
}
const muFehlerText=e=>[409,503].includes(e.status)&&e.message?e.message:"Das hat gerade nicht geklappt";
// Spulen: Tipp auf den Balken
function muSpulen(e,t){
  const d=muData;if(muBusy||!muLaeuft()||!d.kann.spulen||!(d.dauer>0))return;
  const r=t.getBoundingClientRect();if(!(r.width>0))return;
  muBefehl("spulen",{was:"spulen",auf:Math.round(d.dauer*Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)))});
}

// ---------- Räume: ein Fenster über allem (aus der großen Ansicht und von „Steuern“)
const muId=v=>typeof v==="string"&&v.length>0&&v.length<=200;
function muRaumGut(d){
  if(!d||typeof d!=="object"||!Array.isArray(d.raeume))throw new Error("unerwartete Antwort");
  return {ziel:muText(d.ziel,60),laeuft:d.laeuft===true,liste:d.raeume.filter(r=>r&&muId(r.id)).slice(0,16)
    .map(r=>({id:r.id,name:muText(r.name,60)||"Raum",dabei:r.dabei===true,lage:["spielt","pause","tv","aus"].includes(r.lage)?r.lage:"weg",
      laut:Number.isFinite(r.laut)?Math.max(0,Math.min(100,Math.round(r.laut))):null,stumm:r.stumm===true}))};
}
function muSMeld(t){
  const m=$("#mu-s-meld");if(!m)return;
  clearTimeout(muSMeldT);m.textContent=t||"";m.hidden=!t;
  if(t)muSMeldT=setTimeout(()=>muSMeld(""),6000);
}
function muBlattAuf(){
  const s=$("#mu-s");if(!s||!muBereit()||!muData||!muData.verbunden||muNacht())return;
  muBlatt=true;s.hidden=false;muSMeld("");muBlattZeigen();muBlattLaden(true);
  clearInterval(muSTimer);muSTimer=setInterval(()=>{if(muBlatt&&!document.hidden)muBlattLaden(false);},10e3);   // alle 10 s frisch, solange offen
}
function muBlattZu(){const s=$("#mu-s");if(s)s.hidden=true;muBlatt=false;clearInterval(muSTimer);muSTimer=null;}
async function muBlattLaden(melden){
  if(!muBlatt||muSBusy)return;
  try{const d=muRaumGut(await muCall("/raeume"));if(abgemeldet||muSBusy)return;muRaum=d;}
  catch(e){if(melden)muSMeld(muFehlerText(e));}
  if(muBlatt)muBlattZeigen();
}
function muBlattZeigen(){
  const s=$("#mu-s"), i=$("#mu-s-i"), z=$("#mu-s-ziel");if(!s||!i||!z||!muBlatt)return;
  let h, zh="";
  const r=muRaum;
  if(!r)h='<p class="muted">Lädt …</p>';
  else if(!r.liste.length)h='<p class="muted">Keine Räume gefunden.</p>';
  else{
    const n=r.liste.filter(x=>x.dabei).length;
    h='<div class="mu-raeume">'+r.liste.map(x=>{
      const weg=x.lage==="weg", id=esc(x.id), nm=esc(x.name);
      const sub=x.dabei?(r.laeuft?"spielt mit":"gewählt"):{spielt:"spielt etwas anderes",pause:"pausiert",tv:"Fernsehton",aus:"still",weg:"nicht erreichbar"}[x.lage];
      return `<div class="mu-raum${x.dabei?" dabei":""}"><button type="button" class="mu-r-h" data-mu="raum-um" data-id="${id}" role="checkbox" aria-checked="${x.dabei}" aria-label="${nm}: ${x.dabei?"aus der Gruppe nehmen":"dazuschalten"}"${weg||(x.dabei&&n<2)?" disabled":""}><i></i></button>`
        +`<span class="t"><b>${nm}</b><small>${sub}</small></span>`
        +(!x.dabei&&["spielt","pause"].includes(x.lage)?`<button type="button" class="mu-link" data-mu="raum-ziel" data-id="${id}" aria-label="${nm} anzeigen">anzeigen</button>`:"")
        +(x.laut!==null?`<span class="mu-rl" role="group" aria-label="Lautstärke ${nm}"><button type="button" data-mu="raum-leiser" data-id="${id}" aria-label="${nm} leiser">−</button><b>${x.stumm?"stumm":x.laut}</b><button type="button" data-mu="raum-lauter" data-id="${id}" aria-label="${nm} lauter">+</button></span>`:"")
        +"</div>";}).join("")+'</div>';
  }
  if(r&&r.ziel)zh=r.laeuft?`<span>Musik spielt in <b>${esc(r.ziel)}</b></span>`:`<span>Gewählt: <b>${esc(r.ziel)}</b></span>`;
  if(i._html!==h){i.innerHTML=h;i._html=h;}
  if(z._html!==zh){z.innerHTML=zh;z._html=zh;}
  i.classList.toggle("busy",!!muSBusy);
}
async function muSBefehl(body,danach){
  if(muSBusy||!muBereit())return;
  muSBusy=body.was;muBlattZeigen();
  try{const d=await muCall("/befehl",body);if(!abgemeldet){muSMeld("");danach(d);}}
  catch(e){muSMeld(muFehlerText(e));}
  finally{muSBusy="";muBlattZeigen();}
}
function muRaumBefehl(w,id){
  const r=muRaum&&muRaum.liste.find(x=>x.id===id);if(!r)return;
  const body=w==="raum-um"?{was:r.dabei?"raumWeg":"raumDazu",raum:id}:w==="raum-ziel"?{was:"ziel",raum:id}:{was:"raumLaut",raum:id,um:w==="raum-lauter"?MU_SCHRITT:-MU_SCHRITT};
  muSBefehl(body,d=>{muRaum=muRaumGut(d);if(body.was!=="raumLaut")muLaden();});   // Gruppe geändert: die Anzeige gleich nachziehen
}
// Kasten auf „Freizeit“: Verbinden (einmalig, nicht im Besuchsmodus), sonst was gerade läuft, dazu „Räume“
function muMsg(h){const m=$("#mu-msg");if(!m)return;m.hidden=!h;m.innerHTML=h||"";}
function muKasten(){
  const box=$("#musik"), l=$("#mu-box");if(!box||!l)return;
  const d=muData, an=muBereit()&&!!d&&(d.verbunden||!besuch);
  if(box.hidden!==!an)box.hidden=!an;
  if(!an){if(l._html){l.innerHTML="";l._html="";}muMsg("");return;}
  let h;
  if(!d.verbunden)h=d.eingerichtet
    ?`<p class="muted">${d.verloren?"Die Freigabe bei Sonos gilt nicht mehr – bitte neu verbinden.":"Zeigt auf dem Tablet groß an, was über Sonos läuft."}</p><button type="button" class="mu-b" data-mu="verbinden">Mit Sonos verbinden</button>`
    :'<p class="muted">Noch nicht eingerichtet: Es fehlen die beiden Sonos-Schlüssel (siehe README, „Musik“).</p>';
  else h=(muLaeuft()
      ?`<button type="button" class="mu-jetzt" data-mu="auf" aria-label="Musik groß zeigen"><span class="mu-c"><img data-mu-bild alt=""></span><span class="t"><b>${esc(d.titel)}</b><small>${esc([d.von,d.raum,d.zustand==="pause"?"pausiert":""].filter(Boolean).join(" · "))}</small></span></button>`
      :'<p class="muted">Gerade läuft nichts.</p>')
    +'<div class="mu-wahl"><button type="button" class="mu-b" data-mu="blatt-raum">Räume</button></div>'
    +(besuch?"":'<div class="mu-fz"><span>Sonos verbunden</span><button type="button" class="mu-b leise" data-mu="trennen">Trennen</button></div>');
  if(l._html!==h){l.innerHTML=h;l._html=h;}
}
function muVerbStop(){clearInterval(muVerbPoll);muVerbPoll=null;}
async function muVerbinden(){
  if(besuch||!muBereit())return;
  try{const d=await muCall("/verbinden",{});
    if(!/^https:\/\/api\.sonos\.com\//.test(String(d.link||"")))throw new Error("unerwartete Antwort");
    muMsg(`1. <a href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">Bei Sonos anmelden und zustimmen</a> (10 Minuten gültig).<br>2. Danach hierher zurück, die Verbindung wird automatisch erkannt.`);
    muVerbStop();const bis=Date.now()+10*60e3;
    muVerbPoll=setInterval(async()=>{
      if(Date.now()>bis||abgemeldet){muVerbStop();muMsg("");return;}
      try{const s=muGut(await muCall("/status"));if(s.verbunden){muVerbStop();muMsg("");muData=s;muEmpfang=Date.now();muAlles();muTakt();}}catch{}
    },5000);
  }catch(e){muMsg(esc(e.message||"Fehler"));}
}
function muTrennen(){
  if(besuch)return;
  saFragen("Sonos trennen?","Die Musik wird dann nicht mehr angezeigt, bis du neu verbindest.","Trennen",async()=>{
    try{await muCall("/trennen",{});muData={verbunden:false,eingerichtet:true,verloren:false,zustand:"aus"};muBild={h:"",url:"",laedt:""};}catch(e){toast(e.message||"Das hat nicht geklappt");}
    muAlles();muTakt();});
}
document.addEventListener("click",e=>{
  const t=e.target.closest("[data-mu]");
  if(t){const w=t.dataset.mu;
    if(w==="auf"){e.preventDefault();muAuf(true);}
    else if(w==="zu")muZu(true);
    else if(w==="verbinden")muVerbinden();
    else if(w==="trennen")muTrennen();
    else if(w==="blatt-raum"){e.preventDefault();muBlattAuf();}
    else if(w==="blatt-zu")muBlattZu();
    else if(w.startsWith("raum-"))muRaumBefehl(w,t.dataset.id||"");
    else if(w==="spulen")muSpulen(e,t);
    else muBefehl(w);
    return;}
  if(muBlatt){if(e.target.id==="mu-s")muBlattZu();return;}   // neben das Fenster getippt: zu (die große Ansicht darunter bleibt)
  if(muGross&&e.target.closest("#mu-g"))muZu(true);   // irgendwo getippt: klein
});
addEventListener("keydown",e=>{if(e.key!=="Escape")return;if(muBlatt)muBlattZu();else if(muGross)muZu(true);});
document.addEventListener("visibilitychange",()=>{if(!document.hidden)muLaden();});
setTimeout(muLaden,2500);

/* ---------- Haushalts-Rad: wiederkehrende Aufgaben ----------
   Liegen im Lichtdienst (hinter dem Licht-Passwort, /haushalt) und kommen mit der Futter/Klo-Abfrage mit – gleicher Stand auf
   allen Geräten, nichts davon steht im öffentlichen Code. Jede Aufgabe: Name, Abstand in Tagen, wer (du/sie/abwechselnd/egal),
   zuletzt erledigt, dazu frei ein Hinweis und ein Link (z. B. zu Bildern). Fällig ist sie am Tag „zuletzt + Abstand“ (noch nie
   erledigt: heute). Fällige stehen oben in der Zeitleiste der Übersicht (✓ hakt ab, mit „Rückgängig“; Text antippen: Hinweis),
   ihre Zahl neben „Zuhause“; alle stehen im Kasten „Aufgaben“ auf „Haushalt“. Auch im Besuchsmodus sichtbar. */
const HH_MAX=30, HH_ZL=3, HH_TAGE=[[1,"täglich"],[3,"alle 3 Tage"],[7,"jede Woche"],[14,"alle 2 Wochen"],[28,"alle 4 Wochen"],[56,"alle 8 Wochen"],[91,"alle 3 Monate"]];
const hhAktiv=()=>nzAktiv();
// nur übernehmen, was die Seite anzeigen kann (Link: nur https)
const hhAdresse=u=>{try{return new URL(u).protocol==="https:";}catch{return false;}};   // (URL.canParse kennt ein älteres iPad nicht)
function hhFelder(a){
  if(!a||typeof a!=="object"||typeof a.name!=="string"||!Number.isInteger(a.tage)||a.tage<1||a.tage>400)return null;
  const name=[...a.name.replace(/\p{Cc}/gu," ").replace(/\s+/g," ").trim()].slice(0,60).join("");if(!name)return null;
  const wer=["du","sie","ab"].includes(a.wer)?a.wer:"";
  return {name,tage:a.tage,wer,dran:wer==="ab"?(a.dran==="sie"?"sie":"du"):null,zuletzt:Number.isFinite(a.zuletzt)&&a.zuletzt>0?a.zuletzt:null,
    hinweis:typeof a.hinweis==="string"?[...a.hinweis.replace(/[^\P{Cc}\n]/gu," ")].slice(0,800).join("").trim():"",
    link:typeof a.link==="string"&&a.link.length<=300&&/^https:\/\/[^\s<>"'`\\]+$/.test(a.link)&&hhAdresse(a.link)?a.link:""};
}
const hhSauber=l=>(Array.isArray(l)?l:[]).filter(a=>a&&/^[0-9a-f]{12}$/.test(a.id)).map(a=>{const f=hhFelder(a);return f?{id:a.id,...f}:null;}).filter(Boolean).slice(0,HH_MAX);
const hhDiff=(a,b)=>Math.round((Date.parse(b+"T12:00:00Z")-Date.parse(a+"T12:00:00Z"))/864e5);   // Tage von a bis b
const hhAlle=t=>(HH_TAGE.find(x=>x[0]===t)||[])[1]||(t%7===0&&t<=84?`alle ${t/7} Wochen`:`alle ${t} Tage`);
// Stand einer Aufgabe: Rest in Tagen (0 = heute fällig, negativ = überfällig), Text, Farbe, Anteil des Abstands, wer dran ist
function hhStand(a,jetzt){
  const heute=bTag(jetzt), nie=!a.zuletzt, faellig=nie?heute:dnPlus(bTag(a.zuletzt),a.tage), rest=hhDiff(heute,faellig);
  const txt=nie?"noch nie erledigt":rest<-1?`seit ${-rest} Tagen fällig`:rest===-1?"seit gestern fällig":rest===0?"heute fällig":rest===1?"morgen fällig":rest<=14?`in ${rest} Tagen`:"am "+tagKurz(faellig);
  return {rest,txt,kl:rest<0?"ba":rest===0?"wa":"",p:nie?1:Math.min(1,Math.max(0,(a.tage-rest)/a.tage)),dran:a.wer==="ab"?a.dran||"du":a.wer||""};
}
const hhSortiert=(l,jetzt)=>l.map(a=>({a,s:hhStand(a,jetzt)})).sort((x,y)=>x.s.rest-y.s.rest||x.a.name.localeCompare(y.a.name,"de"));
const hhRing=p=>`<svg class="hh-ring" viewBox="0 0 24 24" aria-hidden="true"><circle class="g" cx="12" cy="12" r="9.5"/><circle class="v" cx="12" cy="12" r="9.5" stroke-dasharray="${(59.7*Math.min(1,Math.max(.05,p))).toFixed(1)} 60"/></svg>`;
// Text einer Aufgabe (Zeitleiste und Kasten): antippen öffnet den Hinweis; k = {id,p,txt,dran,tage,info}
function hhText(name,k,namen){
  return `<button type="button" class="hh-t" data-hh-info="${esc(k.id)}" aria-haspopup="dialog"><b>${hhRing(k.p)}<span>${esc(name)}</span></b>`
    +`<small><span class="hh-f">${esc(k.txt)}</span> · ${k.dran?werMit(k.dran,namen)+" ist dran":esc(hhAlle(k.tage))}${k.info?" · Hinweis ›":""}</small></button>`;
}
const hhHaken=(id,name)=>`<button type="button" class="hh-ok" data-hh-ok="${esc(id)}" aria-label="${esc(name)}: erledigt"${hhBusy[id]?" disabled":""}>✓</button>`;
function hhKasten(){
  const box=$("#haushalt"), l=$("#hh-l");if(!box||!l)return;
  const an=hhAktiv();if(box.hidden!==!an)box.hidden=!an;
  hhLeerZeigen();
  if(!an){if(l._html){l.innerHTML="";l._html="";}return;}
  const nm=namenSicht(), s=hhSortiert(hhListe,Date.now()), n=s.filter(x=>x.s.rest<=0).length;
  setzT("#hh-zahl",s.length?(n?n+" fällig":"nichts fällig"):"");
  const h=s.map(({a,s})=>`<div class="hh-z ${s.kl}">${hhText(a.name,{id:a.id,p:s.p,txt:s.txt,dran:s.dran,tage:a.tage,info:!!(a.hinweis||a.link)},nm)}${hhHaken(a.id,a.name)}</div>`).join("")
    ||'<p class="muted hh-leer">Noch keine Aufgaben – mit „＋ Aufgabe“ anlegen.</p>';
  if(l._html!==h){l.innerHTML=h;l._html=h;}
  const nb=$("#hh-neu");if(nb)nb.hidden=hhListe.length>=HH_MAX;
}
// Hinweise in „Haushalt“, wenn ohne Licht-Passwort bzw. Dienst nichts zu bedienen ist (Dieses Gerät bleibt bedienbar). Ohne
// Passwort steht oben einer für alles (Aufgaben, Futter, Klo und – mit Dienst – der Saugroboter); der Saugroboter bekommt dann
// keinen zweiten, auch nicht „kein Dienst eingerichtet“ bzw. „gerade nicht erreichbar“ (das sagt er erst mit Passwort). Sonst beim
// Saugroboter leise: kein Dienst eingerichtet, gerade nicht erreichbar, Passwort fehlt (ohne Lichtdienst) – nie zwei zugleich
function hhLeerZeigen(){
  let an=false;try{an=hhAktiv();}catch{}   // (vor dem Ende des Skripts noch nicht da: dann gilt „nicht aktiv“)
  const pass=!!store.get(LICHT_KEY,""), hh=!an&&!!lichtUrl&&!pass&&!abgemeldet, sa=!!saUrl;
  const lt=hh?(sa?"Aufgaben, Futter, Klo und der Saugroboter brauchen":"Aufgaben, Futter und Klo brauchen")+" das Licht-Passwort – unter „Steuern“ → Licht eingeben.":"";
  const st=abgemeldet||hh?"":saUrl===""?"Kein Saugroboter-Dienst eingerichtet.":!saUrl?(saUrlFehl?"Saugroboter-Dienst gerade nicht erreichbar – neuer Versuch läuft.":"")
    :!pass?"Der Saugroboter braucht das Licht-Passwort – unter „Steuern“ → Licht eingeben.":"";
  for(const [id,t] of [["hh-leer",lt],["sa-leer",st]]){const el=document.getElementById(id);if(el){if(el.hidden!==!t)el.hidden=!t;setzT("#"+id,t);}}
}
// nach neuen Daten: Kasten, offenes Fenster, Übersicht (Zeitleiste und Zähler) – und ein wartender Link mit Aufgaben
function hhZeigen(){
  try{hhKasten();hhInfoZeigen();if(uebBereit)uebersichtZeigen();hhImportWeiter();}catch(e){console.warn("Haushalt:",e&&e.message);}
}
function hhNeu(l){hhListe=hhSauber(l);hhZeigen();}
async function hhSenden(body){
  hhGen++;
  try{const d=await lichtCall("/haushalt",body);hhNeu(d.haushalt);}
  catch(e){if(e.status===401||e.status===429)lichtFail(e);throw e;}
  finally{hhGen++;}
}
// ✓: jetzt erledigt (bei „abwechselnd“ ist danach der andere dran); 3 s kein zweiter Tipp (er überschriebe den Stand für „Rückgängig“)
async function hhErledigt(id){
  const a=hhListe.find(x=>x.id===id);if(!a||hhBusy[id])return;
  hhBusy[id]=true;setTimeout(()=>{delete hhBusy[id];hhZeigen();},3000);hhZeigen();
  if(navigator.vibrate)navigator.vibrate(20);
  try{await hhSenden({aktion:"erledigt",id});toast(`„${a.name}“ erledigt`,()=>hhSenden({aktion:"zurueck",id}));}
  catch(e){toast("Nicht gespeichert: "+errTxt(e));}
}
// ---- Fenster „Hinweis“: Stand, Hinweistext, Link ----
function hhInfoZu(){const w=$("#hh-info");if(w&&!w.hidden)w.hidden=true;hhInfoId=null;}
function hhInfoZeigen(){
  const w=$("#hh-info");if(!w||w.hidden)return;
  const a=hhListe.find(x=>x.id===hhInfoId);if(!a||!hhAktiv())return hhInfoZu();
  const s=hhStand(a,Date.now()), el=$("#hh-info-s"), hi=$("#hh-info-h"), li=$("#hh-info-l");
  setzT("#hh-info-t",a.name);
  const h=`<span class="${s.kl}"><span class="hh-f">${esc(s.txt)}</span></span> · ${esc(hhAlle(a.tage))}${a.zuletzt?" · zuletzt "+esc(tagKurz(bTag(a.zuletzt))):""}${s.dran?` · ${werMit(s.dran,namenSicht())} ist dran`:""}`;
  if(el&&el._html!==h){el.innerHTML=h;el._html=h;}
  if(hi){hi.hidden=!a.hinweis;if(hi.textContent!==a.hinweis)hi.textContent=a.hinweis;}
  if(li){li.hidden=!a.link;if(a.link){if(li.getAttribute("href")!==a.link)li.setAttribute("href",a.link);let host="";try{host=new URL(a.link).hostname;}catch{}setzT("#hh-info-lh",host?"("+host+")":"");}else li.removeAttribute("href");}
  const ok=$("#hh-info-ok");if(ok)ok.disabled=!!hhBusy[a.id];
}
function hhInfoAuf(id){
  const w=$("#hh-info");if(!w||!hhListe.some(x=>x.id===id))return;
  hhInfoId=id;w.hidden=false;hhInfoZeigen();setTimeout(()=>$("#hh-info-zu")?.focus(),60);
}
// ---- Fenster „Aufgabe“: anlegen und ändern ----
function hhEdZu(){const w=$("#hh-ed");if(w&&!w.hidden)w.hidden=true;hhEd=null;}
function hhEdChips(){
  if(!hhEd)return;
  const nm=namenSicht(), wn=w=>werSym(w,nm?.[w])+`<span aria-hidden="true">${esc(nm?.[w]?nameKurz(nm[w]):w==="du"?"Du":"Sie")}</span>`;
  const chip=(feld,wert,html,an)=>`<button type="button" data-hh-feld="${feld}" data-hh-wert="${esc(String(wert))}" aria-pressed="${an?"true":"false"}">${html}</button>`;
  const setze=(id,h)=>{const e=$(id);if(e&&e._html!==h){e.innerHTML=h;e._html=h;}};
  // Der Abstand als Zahl steht im Feld daneben; die Knöpfe setzen sie
  const tg=$("#hh-tage-ch");
  if(tg&&!tg._gebaut){tg._gebaut=true;tg.innerHTML=HH_TAGE.map(([t,n])=>chip("tage",t,esc(n),false)).join("")+'<span class="hh-tg">alle <input type="text" id="hh-tage" inputmode="numeric" maxlength="3" aria-label="Abstand in Tagen"> Tage</span>';
    binde("#hh-tage","input",e=>{if(!hhEd)return;const v=e.target.value.trim();hhEd.tage=/^\d{1,3}$/.test(v)?+v:NaN;hhEdChips();});}
  tg?.querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(+b.dataset.hhWert===hhEd.tage)));
  const ti=$("#hh-tage");if(ti&&document.activeElement!==ti)ti.value=Number.isFinite(hhEd.tage)?String(hhEd.tage):"";
  setze("#hh-wer-ch",chip("wer","","egal",hhEd.wer==="")+chip("wer","du",wn("du"),hhEd.wer==="du")+chip("wer","sie",wn("sie"),hhEd.wer==="sie")+chip("wer","ab","abwechselnd",hhEd.wer==="ab"));
  const ab=hhEd.wer==="ab";for(const id of ["#hh-dran-l","#hh-dran-ch"]){const e=$(id);if(e)e.hidden=!ab;}
  setze("#hh-dran-ch",chip("dran","du",wn("du"),hhEd.dran!=="sie")+chip("dran","sie",wn("sie"),hhEd.dran==="sie"));
  const heute=bTag(Date.now()), gestern=dnPlus(heute,-1), zd=hhEd.zuletzt?bTag(hhEd.zuletzt):"";
  const zl=$("#hh-zul-ch");
  if(zl&&!zl._gebaut){zl._gebaut=true;zl.innerHTML=chip("zul","heute","heute",false)+chip("zul","gestern","gestern",false)+chip("zul","nie","noch nie",false)+'<input type="date" id="hh-zul" aria-label="Zuletzt erledigt am">';
    binde("#hh-zul","change",e=>{if(!hhEd)return;const d=e.target.value;hhEd.zuletzt=/^\d{4}-\d\d-\d\d$/.test(d)?Math.min(Date.now(),berlinMs(d,"12:00")):null;hhEdChips();});}
  zl?.querySelectorAll("button").forEach(b=>{const w=b.dataset.hhWert;b.setAttribute("aria-pressed",String(w==="nie"?!zd:w==="heute"?zd===heute:zd===gestern));});
  const di=$("#hh-zul");if(di){di.max=heute;di.min=dnPlus(heute,-799);if(di.value!==zd)di.value=zd;}
}
function hhEdAuf(id){
  const w=$("#hh-ed");if(!w||!hhAktiv())return;
  const a=id?hhListe.find(x=>x.id===id):null;if(id&&!a)return;
  if(!a&&hhListe.length>=HH_MAX)return toast("Höchstens "+HH_MAX+" Aufgaben");
  hhInfoZu();
  hhEd={id:a?a.id:null,tage:a?a.tage:7,wer:a?a.wer:"",dran:a?.dran||"du",zuletzt:a?a.zuletzt:Date.now()};
  setzT("#hh-ed-t",a?"Aufgabe ändern":"Neue Aufgabe");setzT("#hh-ed-err","");
  $("#hh-name").value=a?a.name:"";$("#hh-hinweis").value=a?a.hinweis:"";$("#hh-link").value=a?a.link:"";
  const weg=$("#hh-ed-weg");if(weg){weg.hidden=!a;weg.textContent="Löschen";delete weg.dataset.sicher;}
  $("#hh-ed-ok").disabled=false;
  w.hidden=false;hhEdChips();w.querySelector(".be-in").scrollTop=0;
  if(!a)setTimeout(()=>$("#hh-name")?.focus(),60);
}
async function hhEdSpeichern(){
  if(!hhEd||hhEd.busy)return;
  const name=$("#hh-name").value.replace(/\s+/g," ").trim(), hinweis=$("#hh-hinweis").value.trim(), link=$("#hh-link").value.trim(), F=t=>setzT("#hh-ed-err",t);
  if(!name)return F("Bitte eintragen, was zu tun ist.");
  if(!Number.isInteger(hhEd.tage)||hhEd.tage<1||hhEd.tage>400)return F("Abstand: 1 bis 400 Tage.");
  if(link&&!/^https:\/\/\S+$/.test(link))return F("Der Link muss mit https:// beginnen.");
  hhEd.busy=true;$("#hh-ed-ok").disabled=true;F("");
  const id=hhEd.id;
  try{await hhSenden({aktion:id?"aendern":"neu",...(id?{id}:{}),name,tage:hhEd.tage,wer:hhEd.wer,dran:hhEd.wer==="ab"?hhEd.dran:null,zuletzt:hhEd.zuletzt,hinweis,link});hhEdZu();toast(id?"Aufgabe geändert":`„${name}“ angelegt`);}
  catch(e){if(hhEd){hhEd.busy=false;$("#hh-ed-ok").disabled=false;F("Nicht gespeichert: "+errTxt(e));}}
}
// „Löschen“ fragt erst nach (zweiter Tipp löscht)
async function hhEdLoeschen(){
  const b=$("#hh-ed-weg");if(!hhEd||!hhEd.id||hhEd.busy||!b)return;
  if(!b.dataset.sicher){b.dataset.sicher="1";b.textContent="Wirklich?";return;}
  hhEd.busy=true;const id=hhEd.id, name=hhListe.find(x=>x.id===id)?.name||"Aufgabe";
  try{await hhSenden({aktion:"loeschen",id});hhEdZu();toast(`„${name}“ gelöscht`);}
  catch(e){if(hhEd){hhEd.busy=false;setzT("#hh-ed-err","Nicht gelöscht: "+errTxt(e));}}
}
// ---- Aufgaben aus einem Link („#haushalt=…“, base64url eines JSON-Felds) übernehmen – erst nach Rückfrage mit den Namen ----
function hhImportLesen(s){
  hhImport=null;
  try{if(s.length>24000)throw 0;
    const l=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))));
    const g=(Array.isArray(l)?l:[]).slice(0,HH_MAX).map(a=>{const f=hhFelder(a);return f?{...f,zuletzt:null,dran:f.wer==="ab"?"du":null}:null;}).filter(Boolean);
    if(g.length)hhImport=g;else throw 0;
  }catch{setTimeout(()=>toast("Der Link mit den Aufgaben ist unvollständig oder beschädigt."),300);}
}
function hhImportWeiter(){
  if(!hhImport||offen("sa-frage"))return;
  if(lichtUrl&&!store.get(LICHT_KEY,"")){hhImport=null;return toast("Aufgaben übernehmen: erst hier unter „Licht“ das Passwort eingeben, dann den Link noch einmal öffnen.");}
  if(!hhAktiv())return;   // Daten noch nicht da: loadPet ruft wieder
  const gibt=new Set(hhListe.map(a=>a.name.toLowerCase())), neu=hhImport.filter(a=>{const k=a.name.toLowerCase();if(gibt.has(k))return false;gibt.add(k);return true;}).slice(0,HH_MAX-hhListe.length);   // auch doppelte Namen im selben Link nur einmal
  hhImport=null;
  if(!neu.length)return toast("Diese Aufgaben gibt es schon.");
  // Die Rückfrage nennt auch, was sonst ungesehen mitkäme: Hinweistext und das Ziel eines Links
  const zus=a=>{let h="";try{h=a.link?new URL(a.link).hostname:"";}catch{}return (a.hinweis?", mit Hinweis":"")+(a.link?", Link zu "+(h||"?"):"");};
  saFragen(neu.length===1?"Aufgabe übernehmen?":`${neu.length} Aufgaben übernehmen?`,neu.map(a=>`${a.name} (${hhAlle(a.tage)}${zus(a)})`).join(" · "),"Übernehmen",async()=>{
    let n=0;
    try{for(const a of neu){await hhSenden({aktion:"neu",...a});n++;}toast(n===1?"Aufgabe übernommen":`${n} Aufgaben übernommen`);}
    catch(e){toast(`${n} von ${neu.length} übernommen – ${errTxt(e)}`);}
  });
}
document.addEventListener("click",e=>{
  const t=e.target instanceof Element?e.target.closest("[data-hh-ok],[data-hh-info],[data-hh-feld]"):null;if(!t)return;
  if(t.dataset.hhOk)return void hhErledigt(t.dataset.hhOk);
  if(t.dataset.hhInfo)return hhInfoAuf(t.dataset.hhInfo);
  if(!hhEd)return;
  const f=t.dataset.hhFeld, w=t.dataset.hhWert;
  if(f==="tage")hhEd.tage=+w;
  else if(f==="wer")hhEd.wer=w;
  else if(f==="dran")hhEd.dran=w==="sie"?"sie":"du";
  else if(f==="zul")hhEd.zuletzt=w==="nie"?null:w==="heute"?Date.now():Math.min(Date.now(),berlinMs(dnPlus(bTag(Date.now()),-1),"12:00"));
  hhEdChips();
});
binde("#hh-neu","click",()=>hhEdAuf(null));
binde("#hh-info-zu","click",hhInfoZu);
binde("#hh-info","click",e=>{if(e.target.id==="hh-info")hhInfoZu();});
binde("#hh-info-ed","click",()=>{const id=hhInfoId;hhEdAuf(id);});
binde("#hh-info-ok","click",()=>{const id=hhInfoId;hhInfoZu();if(id)hhErledigt(id);});
binde("#hh-ed-f","submit",e=>{e.preventDefault();hhEdSpeichern();});
binde("#hh-ed-ab","click",hhEdZu);
binde("#hh-ed-weg","click",hhEdLoeschen);
addEventListener("keydown",e=>{if(e.key!=="Escape")return;if(offen("hh-ed"))hhEdZu();else if(offen("hh-info"))hhInfoZu();});

/* ---------- Seiten (Symbolleiste, Hash-Router) ----------
   Acht Seiten: #start (Übersicht) · #dienst · #steuern (Heizung, Licht) · #haushalt (Aufgaben, Katzen, Haus, Saugroboter, dieses
   Gerät) · #freizeit (mit Musik) · #auslastung (Bäder | P+R, oben umzuschalten) · #wetter · #s4.
   Alte Adressen: #live → #s4, #kino/#events → #freizeit, #aubing → Übersicht, #baeder bzw. #pr → #auslastung mit diesem Teil
   (gewählt und gemerkt), #robby/#sauger → #haushalt zum Saugroboter (saSprungAus). Nur diese Werte gelten (Unbekanntes → Übersicht).
   Nach 2 min ohne Bedienung geht es zurück zur Übersicht. */
const SEITEN=["start","dienst","steuern","haushalt","freizeit","auslastung","wetter","s4"],
  SEITE_ALT={live:"s4",kino:"freizeit",events:"freizeit",aubing:"start",baeder:"auslastung",pr:"auslastung",robby:"haushalt",sauger:"haushalt"};   // #aubing: Reiter entfernt; #baeder/#pr/#robby: Reiter zusammengelegt
const ALT_TEIL={baeder:"baeder",pr:"pr"}, ALT_SAUGER=["robby","sauger"];
function zeige(p){if(!SEITEN.includes(p))p="start";if(location.hash!=="#"+p)location.hash=p;else route();}
function route(){
  // „#haushalt=…“ (Link mit Aufgaben zum Übernehmen): merken, aus der Adresse nehmen, weiter als „#haushalt“
  if(location.hash.startsWith("#haushalt=")){hhImportLesen(location.hash.slice(10));history.replaceState(null,"","#haushalt");}
  const h=location.hash.slice(1), p=SEITEN.includes(h)?h:Object.hasOwn(SEITE_ALT,h)?SEITE_ALT[h]:"start";   // nur eigene Einträge (nicht „constructor“ o. Ä.)
  if(h&&h!==p)history.replaceState(null,"","#"+p);
  if(Object.hasOwn(ALT_TEIL,h))auslSetzen(ALT_TEIL[h]);   // alte Adresse #baeder/#pr: diesen Teil zeigen und merken
  if(ALT_SAUGER.includes(h))saSprungT=Date.now();   // alte Adresse #robby/#sauger: zum Saugroboter blättern
  else if(p!=="haushalt")saSprungT=0;
  const vorher=seite;seite=p;document.documentElement.dataset.seite=p;
  document.querySelectorAll("section[data-seite]").forEach(x=>x.hidden=x.dataset.seite!==p||auslVerdeckt(x));
  document.querySelectorAll("#nav a[data-p]").forEach(a=>a.setAttribute("aria-current",a.dataset.p===p?"page":"false"));
  if(vorher==="dienst"&&p!=="dienst")dienstZu();
  // offene Nachfrage „Wirklich? Nochmal tippen“ (Abmelden, Besuch beenden) gilt nur auf der Seite, auf der sie gestellt wurde
  if(p!==vorher){try{abmeldenZurueck();besuchKnopf();saFrageZu();hhInfoZu();if(vorher==="haushalt")saEinZu();saBand();warnungZeigen();}catch{}}   // auch die Rückfrage und die Einrichtung des Saugroboters; sein Fehlerband wechselt den Platz (Übersicht: Mitte), Warnungen stehen nur auf Übersicht und „Wetter“
  if(p!==vorher){katzinger();scrollTo(0,0);document.querySelectorAll(`[data-seite="${p}"] .box,[data-seite="${p}"] .spalte,#zeitleiste,#tageskarten`).forEach(x=>{x.scrollTop=0;});}
  const auf={start:uebersichtZeigen,dienst:dienstSeite,s4:s4Auf,freizeit:()=>{loadCinema(cinema);muKasten();},wetter:()=>{wxZeigen();if(typeof radarAuf==="function")radarAuf();},steuern:()=>{loadHeat();loadLicht();},
    haushalt:()=>{hhKasten();loadPet();dsAuf();saAuf();},auslastung:auslAuf}[p];
  try{auf();}catch(e){console.warn("Seite:",e&&e.message);}
  if(h==="haushalt")hhImportWeiter();
}
addEventListener("hashchange",route);

/* ---------- Auslastung: Bäder | P+R ----------
   Zwei Teile einer Seite (index.html, section[data-teil]); oben schaltet ein Umschalter (Reiter, ≥ 44 px) um – er steht statt des
   Titels in der Überschrift des sichtbaren Teils (auslKopf), Zeile „Stand …“ und „Auswahl“ bleiben je Teil. Die Wahl bleibt auf dem
   Gerät (Schlüssel „auslTeil“, kein Geheimnis: bleibt auch beim Abmelden), ohne Wahl Bäder. Abgerufen wird nur, was zu sehen ist:
   js/baeder.js und js/pr.js fragen teilOffen() (Seite offen UND Teil gewählt) – beim Umschalten ruft der neue Teil gleich ab,
   der andere hört mit seinem nächsten Takt auf. */
const AUSL_TEILE=["baeder","pr"], AUSL_KEY="auslTeil";
let auslTeil=(t=>AUSL_TEILE.includes(t)?t:"baeder")(store.get(AUSL_KEY,"baeder"));
function teilOffen(t){return seite==="auslastung"&&auslTeil===t;}
const auslVerdeckt=x=>x.dataset.teil!=null&&x.dataset.teil!==auslTeil;   // Teil der Auslastung, der gerade nicht gewählt ist
function auslSetzen(t){if(!AUSL_TEILE.includes(t))return;auslTeil=t;store.set(AUSL_KEY,t);}
// Umschalter in die Überschrift des sichtbaren Teils (vor die Zeile „Stand …“), Reiter-Zustand (aria-selected, nur der gewählte
// per Tab erreichbar) und Punkt für eine gelbe/rote Quelle des verborgenen Teils (dsReiter → .ds-hin)
function auslKopf(){
  const um=$("#ausl-um"), h=document.querySelector(`section[data-teil="${auslTeil}"]>h2`);if(!um||!h)return;
  if(um.parentElement!==h){const f=um.contains(document.activeElement);h.prepend(um);if(f)um.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});}
  for(const b of um.querySelectorAll("button[data-teil]")){const an=b.dataset.teil===auslTeil;
    b.setAttribute("aria-selected",String(an));b.tabIndex=an?0:-1;}
}
function auslAuf(){
  auslKopf();try{dsReiterHin();}catch{}
  if(auslTeil==="baeder"&&typeof baederAuf==="function")baederAuf();
  if(auslTeil==="pr"&&typeof prAuf==="function")prAuf();
}
// Umschalten: Teil zeigen und merken, der neue ruft gleich ab; Fokus bleibt auf dem Umschalter (Tastatur). Der schon gewählte
// Teil (Tipp darauf, Pos1/Pfeil am Rand) bleibt, wie er ist: baederAuf/prAuf schlössen sonst die offene Auswahl und setzten den
// gewählten Wochentag eines Bades auf heute zurück
function auslWahl(t,fokus){
  if(!AUSL_TEILE.includes(t))return;
  const neu=t!==auslTeil;auslSetzen(t);
  if(seite!=="auslastung"){zeige("auslastung");return;}
  if(neu){
    document.querySelectorAll('section[data-seite="auslastung"]').forEach(x=>{const v=auslVerdeckt(x);if(x.hidden!==v)x.hidden=v;});
    scrollTo(0,0);document.querySelectorAll(`section[data-teil="${t}"] .box`).forEach(x=>{x.scrollTop=0;});katzinger();
    try{auslAuf();}catch(e){console.warn("Auslastung:",e&&e.message);}
  }
  if(fokus)$(`#ausl-t-${t}`)?.focus({preventScroll:true});
}
binde("#ausl-um","click",e=>{const b=e.target.closest?.("button[data-teil]");if(b)auslWahl(b.dataset.teil,true);});
// Tastatur wie bei Reitern: Pfeile links/rechts (bzw. hoch/runter), Pos1/Ende wechseln den Teil
binde("#ausl-um","keydown",e=>{
  const i=AUSL_TEILE.indexOf(auslTeil), n=AUSL_TEILE.length;
  const z={ArrowRight:(i+1)%n,ArrowDown:(i+1)%n,ArrowLeft:(i-1+n)%n,ArrowUp:(i-1+n)%n,Home:0,End:n-1}[e.key];
  if(z==null)return;e.preventDefault();auslWahl(AUSL_TEILE[z],true);
});
// Wand: nach 2 min ohne Bedienung zurück zur Übersicht (nicht während einer Eingabe, offener Notiz o. Ä. – siehe inBedienung)
// Eine offene Auswahl der Abrufpause (auch nach einem Fehler) schließt nach 2 min ohne Bedienung; das Neuzeichnen nimmt
// dabei auch ein fokussiertes Datumsfeld weg. Ein laufendes „Pausieren“ (busy) bleibt stehen.
// Ein Feld, das nach 2 min ohne Bedienung nur noch den Fokus hält (leeres PIN-Feld, in das die Seite selbst den Fokus gesetzt
// hat; Regler, Auswahl, Datum), gibt ihn ab – sonst gälte die Seite für immer als bedient. Begonnene Eingabe (Text) bleibt.
setInterval(()=>{
  if(dnWahl&&!dnWahl.busy&&Date.now()-lastTouch>=120000){dienstZu();abrufZeigen();}
  if(offen("besuch-ende")&&!besuchPruefe&&Date.now()-lastTouch>=120000)besuchEndeZu();   // PIN-Feld „Besuch beenden“ nicht offen stehen lassen
  if(offen("sa-frage")&&Date.now()-lastTouch>=120000)saFrageZu();   // Rückfrage des Saugroboters ebenso
  if(offen("hh-info")&&Date.now()-lastTouch>=120000)hhInfoZu();   // Hinweis zu einer Aufgabe im Haushalt
  // Fenster „Aufgabe“ und die gelesenen Notizen blieben sonst für immer offen: die Wand gälte als bedient (kein Neuladen,
  // kein Rücksprung). Die Aufgabe bekommt 5 min (Eingabe am Tablet), das reine Lesefenster 2 min.
  if(offen("hh-ed")&&!hhEd?.busy&&Date.now()-lastTouch>=300000)hhEdZu();
  if(offen("nz-pop")&&Date.now()-lastTouch>=120000){const p=$("#nz-pop");if(p)p.hidden=true;}
  // Ein leer stehen gelassenes Schreibfenster für Notizen schließt nach 5 min (mit Text bleibt es offen, beim Senden ohnehin)
  if(offen("nz-schreib")&&!$("#nz-s-los")?.disabled&&!($("#nz-s-text")?.value||"").replace(NZ_UNSICHTBAR,"").trim()&&Date.now()-lastTouch>=300000)nzSchreibZu();
  if(muGross&&muHand&&Date.now()-lastTouch>=120000)muZu(false);   // von Hand geöffnete Musik-Ansicht (pausiert) nicht stehen lassen
  if(muBlatt&&!muSBusy&&Date.now()-lastTouch>=120000)muBlattZu();   // Fenster „Räume“ ebenso
  // … und eine liegen gebliebene Auswahl (Räume, Modus, Saugkraft) gilt nicht für den Nächsten weiter
  if((saRaeume.length||saWahl.modus!=null||saWahl.leistung!=null)&&!saBusy&&Date.now()-lastTouch>=120000){
    saRaeume=[];saWahl={modus:null,leistung:null};try{saKasten();if(uebBereit)zuhauseZeigen();}catch{}}
  // Ein liegen gebliebenes Passwort/eine PIN (z. B. nach einem Tippfehler) bleibt nicht im Feld stehen: nach 5 min leeren.
  // Sonst hielte das gefüllte Feld den Fokus, und die Seite gälte für immer als bedient.
  if(Date.now()-lastTouch>=300000)for(const f of document.querySelectorAll('input[type="password"]'))if(f.value){f.value="";if(f===document.activeElement)f.blur();}
  const ae=document.activeElement;
  if(ae&&Date.now()-lastTouch>=120000&&/^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName)
    &&!((ae.tagName==="TEXTAREA"||/^(text|password|search|email|url|tel|number)$/.test(ae.type))&&ae.value&&ae.value!==ae._v0))ae.blur();
  if(seite!=="start"&&!inBedienung())zeige("start");
},15000);

// Besuchsmodus beim Laden (Neuladen, 3:30, ältere Fassung mit noch gespeicherter PIN): nichts Privates darf auf dem Gerät bleiben
if(besuch)besuchRaeumen();
besuchKnopf();
uebBereit=true;route();if(seite!=="start")uebersichtZeigen();
window.castleBereit=true;   // bis hier durchgelaufen: der Notfall-Wächter in skin.js bleibt still
