// ---------- js/app.js, Teil „sauger“: Saugroboter (Roborock über den eigenen Dienst) – Karte, Band, Kasten auf „Haushalt“, Automatik ----------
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
var saUrl=null, saUrlFehl=false, saData=null, saStand=0, saZuletzt=0, saBefehlT=0, saBusy="", saLaedt=false, saNochmal=false, saNicht=false, saMeldung="",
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
// neu: nach einem Befehl – eine Abfrage, die da noch läuft, kennt ihn nicht: ihre Antwort verwerfen und gleich noch einmal fragen
async function saLaden(neu){
  if(abgemeldet)return;
  if(saLaedt){if(neu===true)saNochmal=true;return;}
  await saUrlHolen();
  if(!saUrl||!store.get(LICHT_KEY,"")){saZeichnen();return;}
  saLaedt=true;saZuletzt=Date.now();
  try{const d=saGut(await saCall("/status?besuch="+(besuch?1:0)));
    if(abgemeldet||saNochmal)return;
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
  finally{saLaedt=false;if(saNochmal){saNochmal=false;saLaden();}}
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
        :privData&&a.ruht&&(a.geplant||a.verdeckt)?F("Automatik wartet",a.ruht,"lang"):!privData?F("an","Automatik"):F(a.verdeckt?"Start geplant":"kein Start","Automatik an");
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
  saZeichnen();saLaden(true);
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
    if(saAutoT===t){saAutoT=null;saLaden(true);}});},700);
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
    if(fertig){saEinZu();saNicht=false;saMeldung="";toast("Saugroboter verbunden");saLaden(true);}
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
  try{const n=await saNachweis();await saCall("/plan",n?{v:1,fenster,n}:{v:1,fenster});store.set("saPlan",{f:fenster,t:Date.now()});setTimeout(()=>saLaden(true),500);}
  catch(e){console.warn("Saugroboter-Plan:",e&&e.message);}   // nächster Versuch beim nächsten Abgleich der Absenkung
  finally{saPlanLaeuft=false;}
}
// „Wir sind da“: laufendes Fenster auch beim Saugroboter beenden; hat die Automatik ihn gestartet, fährt er zur Station
async function saPlanEnde(){
  if(!saZeigen()||!saData)return;
  try{const d=await saCall("/plan/ende",{});if(d?.station){saBefehlT=Date.now();setTimeout(()=>toast("Der Saugroboter fährt zur Station"),2500);}saLaden(true);}catch{}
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
  saCall("/besuch",{an}).then(()=>saLaden(true)).catch(()=>{});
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
