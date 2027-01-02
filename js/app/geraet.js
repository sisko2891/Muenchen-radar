// ---------- js/app.js, Teil „geraet“: dieses Gerät – Besuchsmodus und Abmelden (Seite „Haushalt“) ----------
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
  abgemeldetZeigen();
});
// Abmelden: Privates vom Gerät löschen, Inhalt sofort leeren (keine Dienste/Termine mehr im Speicher der Seite) und neu laden,
// sobald die Seite erreichbar ist – offline stünde sonst eine Fehlerseite an der Wand. Gilt auch für weitere offene Tabs dieses
// Browsers: Jeder löscht selbst noch einmal, was er zwischen dem Abmelden im anderen Tab und der Nachricht davon abgelegt hat.
function abgemeldetZeigen(){
  if(abgemeldet)return;abgemeldet=true;   // ab hier schreibt nichts mehr auf das Gerät
  GERAET_GEHEIM.forEach(k=>{try{localStorage.removeItem(k);}catch{}});
  try{dnPause=undefined;dnWahl=null;hoDaten=null;hoGeladen=false;hoAenderung={};clearTimeout(hoTimer);hoTimer=null;clearTimeout(abTimer);clearTimeout(frTimer);namenRaeumen();}catch{}
  // alles Übrige, das hinter einem Passwort lag: Notizen, Heizung, Licht, Futter/Klo, Fahrzeit, WLAN – vor dem Neuzeichnen
  // (renderDuty zeichnet die Übersicht neu; mit noch vorhandenen Daten stünden die Räume sonst wieder da)
  try{heatData=null;lichtData=null;petData=null;nzListe=[];hhListe=[];hhImport=null;hhInfoZu();hhEdZu();wegInfo=null;wegStatus="";heatLoginStop();lichtPollStop();saData=null;saEin=null;saFrageZu();muVergessen();}catch{}
  try{privData=null;calData=null;renderDuty();renderCal();}catch{}   // Dienste und Termine aus der Seite nehmen
  for(const id of ["dn-inhalt","dn-konto","dn-abruf"]){const el=document.getElementById(id);if(el){el.innerHTML="";el._html="";}}   // auch die Übersicht
  for(const id of ["nz","nz-zettel","nz-nacht","nz-pop-in","heat-rooms","heat-msg","licht-list","licht-msg","nt-rows","wlan-qr","wlan-pw","wlan-name","dn-fuss",
    "fokus","fokus-kacheln","zeitleiste","tageskarten","zuhause-r","zuhause-f","zuhause-ab","zuhause-pet","ho-wahl","ab-band","werwo","nav-licht","lueft",
    "zuhause-s","hh-l","hh-zahl","mu-box","mu-msg","sa-band","sa-oben","sa-bed","sa-wa","sa-au","sa-fuss","sa-stamp"]){const el=document.getElementById(id);if(el){el.textContent="";el._html="";}}   // auch die Übersicht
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
  privData=null;privHolen.t=0;privFrisch=0;dnPause=undefined;dnWahl=null;dnFehler="";abGesendet=null;frGesendet=null;clearTimeout(frTimer);
  hoGen++;hoDaten=null;hoGeladen=false;hoStand=null;hoAenderung={};clearTimeout(hoTimer);hoTimer=null;hoFrisch=0;hoNeu=false;hoHinweis="";hoStatus="";hoFehler="";encMerk=null;
  namenRaeumen();   // Vornamen: aus Seite, Feldern und Zustand
  wegInfo=null;wegShift=null;wegFehler=null;wegStatus="";
  for(const id of ["dn-inhalt","dn-konto","dn-abruf","dn-fuss","dn-stand","ho-wahl","nt-rows","fokus","fokus-kacheln","zeitleiste","tageskarten","werwo"]){
    const el=document.getElementById(id);if(el){el.textContent="";el._html="";}}
  document.getElementById("heute")?.classList.remove("gf");
  const kn=$("#duty-days");if(kn){delete kn.dataset.today;delete kn.dataset.label;const pt=kn.querySelector(".pt");if(pt)pt.textContent="";}
  const pi=$("#pin-input");if(pi)pi.value="";setzT("#pin-err","");
  try{haForm=null;haMerk=null;haZeigen();}catch{}   // Kasten „Automatik“ (absenkung.js): weg, samt der gemerkten Nacht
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
