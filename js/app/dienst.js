// ---------- js/app.js, Teil „dienst“: Dienste (verschlüsselt, PIN) – Feld und Seite „Dienst“, Pause, Abruf mit der PIN ----------
/* ---------- Privat: Dienste (verschlüsselt, PIN) ---------- */
const PIN_KEY="privatPin";
let privDa=false, privData=null;
// Besuchsmodus (oben bei store): gilt nur auf diesem Gerät, übersteht das Neuladen und endet nur mit der Dienst-PIN.
const dienstDaten=()=>besuch?null:privData;
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
// Dienste eines Tages, aufbereitet für das Dienst-Feld und die Übersicht.
// art: krank = Kürzel „K“ oder „O (K)“ (krankgeschrieben; geht allem vor, ein geplanter Dienst des Tages entfällt), work = Dienst mit Uhrzeit,
// closed = gesperrt, sonder = „Änd“ (geänderter Dienst, Näheres steht in der Bemerkung), free = frei/Urlaub, none = kein Eintrag.
// Bei gesperrten Tagen steht in bem, was die Druckansicht als Bemerkung führt; hat sie sich geändert, nennt
// seit den Zeitpunkt (Sekunden) und alt den vorherigen Text. Bei „Änd“-Tagen tragen die Einträge selbst bemSeit/bemAlt.
// Was an einem gesperrten Tag vermutlich steht, leitet der Abgleich ab (Feld „vm“, dnVm): nur zum Anzeigen – Losfahren, Absenkung,
// Nachtanzeige und „beide zu Hause“ rechnen nicht damit.
const DN_ALT=18*3600e3, DN_GESEHEN="dienstGesehen";
// Pause des automatischen Dienstabrufs (krank, Urlaub): liegt im geschützten Speicher, gesetzt mit der Dienst-PIN.
// undefined = noch unbekannt, null = Abruf läuft, {seit, bis} = pausiert (bis = null: bis zum Fortsetzen)
let dnPause, dnPauseNr=0, dnWahl=null;   // dnPauseNr: zählt Änderungen – ein Abruf von davor ist überholt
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
// Vermutung zu einem gesperrten Tag: {von,bis,ueber,bem} oder {frei:true}; null = keine (oder unbrauchbar)
function dnVm(e){
  const v=e?.gesperrt&&!e.von?e.vm:null, hm=/^([01]\d|2[0-3]):[0-5]\d$/;
  return v?.frei===true?{frei:true}:hm.test(v?.von)&&hm.test(v?.bis)?{von:v.von,bis:v.bis,ueber:v.bis<=v.von,bem:typeof v.bem==="string"?v.bem.trim():""}:null;
}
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
  // Dienste werden mehrmals am Tag geholt, nachts nicht: Ist der Stand älter als 18 Stunden, klappt der Abruf nicht (pausiert: gewollt)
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
  // offene und gesperrte Dienste nach (vermuteter) Uhrzeit
  const uhr=(x,name,kl="")=>`<span class="dn-z${kl}">${esc(x.von)}–${esc(x.bis)}${x.ueber?'<sup title="endet am Folgetag">+1</sup>':""}${name?`<span class="dn-n">${esc(name)}</span>`:""}</span>`;
  for(const e of [...i.zeit,...i.zu].sort((a,b)=>(a.von||dnVm(a)?.von||"99").localeCompare(b.von||dnVm(b)?.von||"99"))){
    if(e.von){z.push(uhr(e,e.name));if(e.bem)z.push(`<span class="dn-b">${esc(e.bem)}</span>`);continue;}
    const v=dnVm(e), bem=(e.bem||"").trim(), seit=+e.bemSeit||0, alt=(e.bemAlt||"").trim();
    if(v)z.push(v.frei?'<span class="dn-frei dn-vm">vermutlich frei</span>':uhr(v,"vermutlich"," dn-vm"));
    z.push(`<span class="dn-g"><em>gesperrt</em>${bem?`<b>${esc(bem)}</b>`:seit?`<b>Bemerkung entfernt</b>`:v?.bem?`<b class="dn-vm">${esc(v.bem)}</b>`:""}</span>`);
    if(seit)z.push(`<span class="dn-ae">geändert ${esc(fmtD(seit*1000))} ${esc(fmtT(seit*1000))}${alt?` · vorher ${esc(alt)}`:""}</span>`);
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
  // Bemerkungen gesperrter Tage kommen aus der Druckansicht; ist sie seit über 18 h nicht lesbar, steht ihr Stand dabei
  const bemSt=Date.parse(privData.bemStand||""), bemAlt=!!(stand&&bemSt&&stand-bemSt>DN_ALT&&ein.some(e=>e.gesperrt&&e.d>=today));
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
  const vor=JSON.stringify(dnPause??"?"), nr=dnPauseNr;
  try{const p=await pauseRuf();if(besuch||nr!==dnPauseNr)return;dnPause=p;dnFehler="";}   // inzwischen Besuchsmodus oder hier geändert: nichts übernehmen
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
  dnPauseNr++;
  try{const p=await pauseRuf(body);dnPauseNr++;if(besuch)return;dnPause=p;dnWahl=null;dnFehler="";renderDuty();dienstZeigen();pauseFolgen();
    toast(dnPause?"Dienstabruf pausiert":"Dienstabruf läuft wieder – die Dienste kommen mit dem nächsten Abruf");}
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
setInterval(loadPriv,60*60000);
anzeigeTakt("renderDuty",60e3,()=>{if(privData)renderDuty();});
