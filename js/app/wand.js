// ---------- js/app.js, Teil „wand“: Dauerbetrieb an der Wand – Bedienung, Versionsprüfung, Nachtanzeige, Bildschirm wach halten ----------
/* ---------- Dauerbetrieb (iPad an der Wand) ---------- */
// Programm, Kino, Pollen und Ferien stündlich neu laden; fehlgeschlagene Abrufe behalten die alten Daten
setInterval(()=>{loadProgramm();loadCinemas();loadKinoPreise();loadPollen();loadFerien();},60*60000);
// Netz wieder da: auch das mit eigenem Takt gleich neu holen (Abfahrten, Heizung, Dienste, Termine, Wetter); was scheiterte, holt „nachholen“
addEventListener("online",()=>setTimeout(()=>{loadDeps();loadHeat();loadPriv();loadCal();if(Date.now()-wxOk>5*60000)loadWx();},3000));
// Start ohne Netz (sw.js): die eigenen Dateien der Seite liegen auf dem Gerät; angemeldet erst, wenn alles steht
if("serviceWorker" in navigator)setTimeout(()=>{try{navigator.serviceWorker.register("sw.js").catch(e=>console.warn("Ablage:",e&&e.message));}catch{}},10000);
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
const inBedienung=()=>Date.now()-lastTouch<120000||inArbeit();
const inArbeit=()=>/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName||"")   // … ohne die 2 min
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
function updateNight(){const n=$("#night");if(!n)return;
  let fest=svSoll();const on=fest||nachtAktiv();   // Silvesternacht: statt der schwarzen Nachtanzeige die Bühne mit Feuerwerk (app/silvester.js)
  if(on&&n.hidden){   // offen gelassene Notiz-Fenster stünden sonst über der Nachtanzeige
    if(offen("nz-schreib"))nzSchreibZu();const p=$("#nz-pop");if(p)p.hidden=true;if(offen("besuch-ende")&&!besuchPruefe)besuchEndeZu();saFrageZu();
    hhInfoZu();if(offen("hh-ed")&&!hhEd?.busy)hhEdZu();}
  const war=!n.hidden;n.hidden=!on;
  if(!svStellen(fest)&&fest&&!nachtAktiv())return updateNight();   // Feuerwerk geht hier nicht: doch die normale Ansicht
  document.documentElement.classList.toggle("nacht",on);   // Animationen unter der Nachtanzeige anhalten (siehe index.html)
  if(on!==war)try{muLaden().catch(()=>{});}catch{}   // Musik: nachts zu und nur alle 5 min abgefragt, danach gleich wieder verbunden
  if(on)renderNight();else if(war){if(uebBereit&&seite==="start")uebersichtZeigen();anzeigeNachholen();}
  katzinger();}
// Aufwecken mit „click“ (beim Loslassen): So landet das Antippen sicher auf der Nachtanzeige und nicht auf einem
// Knopf darunter (Licht, Heizung, Futter). Danach sofort frische Abfahrten holen.
binde("#night","click",e=>{if(svTipp(e))return;wakeUntil=Date.now()+2*60000;updateNight();loadDeps();loadPet();});
// Nachtanzeige: Uhr, Wetter, nächste S4, nächster Dienst – gedimmt
function nightRefresh(){const n=document.getElementById("night");if(n&&!n.hidden)renderNight();}
function renderNight(){
  dbVeraltet();
  const setz=setzT;
  if(!svBuehne){setz("#nt-clock",nowHM());setz("#nt-date",F_LANG.format(new Date()));}   // auf der Bühne: svZeigen
  const it=(l,b,sub)=>`<div class="nt-it"><small>${l}</small><b>${b}</b>${sub?`<span>${sub}</span>`:""}</div>`;
  const rows=[];
  if(svBuehne&&uebBereit){const x=warnListe(Date.now()).offen[0];if(x)rows.push(it("Warnung",esc(x.b),esc(x.k)));}   // die Bühne steht auch, wenn sonst die Übersicht zu sehen wäre
  if(typeof wxState!=="undefined"&&wxState){const w=wxState;
    // vor Mittag (nach Mitternacht) zählt der angebrochene Tag: „Heute“ statt „Morgen“; das Datum entscheidet, nicht der Platz in der Vorhersage
    const vm=bMin(Date.now())<720, dy=wxDaily, i=dy?.time?dy.time.indexOf(vm?berlinDay():dnPlus(berlinDay(),1)):-1, pp=i<0?0:dy.precipitation_probability_max?.[i]||0;
    rows.push(it("Wetter",`${ico(w.code,w.day,WMO[w.code])}${w.temp}°`,i<0?"":`${vm?"Heute":"Morgen"} ${Math.round(dy.temperature_2m_max[i])}° / ${Math.round(dy.temperature_2m_min[i])}°${pp>=30?` · Regen ${pp} %`:""}`));}
  const now=Date.now();
  const frisch=typeof deps!=="undefined"&&(now-depsOk<6*60000||depsSoll);   // nachts wird alle 2 min abgerufen: älter als 6 min gilt als veraltet
  const d=(frisch?deps:[]).filter(x=>!WEST.test(x.destination)&&!x.cancelled&&(x.realtimeDepartureTime||x.plannedDepartureTime)>now)[0];
  if(d){const t=d.realtimeDepartureTime||d.plannedDepartureTime;rows.push(it("S4 → Innenstadt",fmtT(t),`in ${Math.max(0,Math.round((t-now)/60000))} min`+(d.delayInMinutes>0?` · +${Math.round(d.delayInMinutes)}`:"")+(endetVorher(d)?(d.sev?" · Ersatzverkehr":` · nur bis ${esc(kurzEnde(d))}`):"")+(d.soll&&!d.realtime?" · laut Fahrplan":"")));}
  else rows.push(it("S4 → Innenstadt","–",frisch?"keine Abfahrt in Sicht":"Abfahrten gerade nicht abrufbar"));
  const fw=typeof fensterWarnung==="function"?fensterWarnung():null;
  if(fw)rows.push(it("Fenster offen",esc(fw.namen),`seit ${dauerTxt(now-fw.seit)}${fw.aussen!=null?` · draußen ${fw.aussen}°`:""}`));
  if(dienstDaten()){
    const n=dnOhnePause(dnGilt(dienstDaten().eintraege)).filter(e=>e.von).map(e=>({e,start:new Date(berlinMs(e.d,e.von))})).filter(x=>x.start.getTime()>now).sort((a,b)=>a.start-b.start)[0];
    if(n){const k=Math.round((new Date(n.e.d+"T12:00:00")-new Date(berlinDay()+"T12:00:00"))/864e5);
      const tag=k===0?"Heute":k===1&&bMin(now)>=720?"Morgen":new Date(n.e.d+"T12:00:00").toLocaleDateString("de-DE",{weekday:"long"});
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
