// ---------- js/app.js, Teil „seiten“: Seiten (Symbolleiste, Hash-Router), Auslastung, Rücksprung zur Übersicht und der Start (läuft als Letztes) ----------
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
