// ---------- js/app.js, Teil „absenkung“: Heizung absenken – wenn beide außer Haus sind, nachts, bei Abwesenheit (Automatik) ----------
/* ---------- Heizung: Absenkung auf 18 °C, wenn beide außer Haus sind ----------
   An Tagen, an denen sie Büro hat UND du Dienst hast: Beginn = später von (frühester Beginn, deine Losfahrzeit), Ende =
   früher von (spätestes Ende, Dienstende + Fahrzeit) minus Vorheizen; nur ab einer Mindestdauer – diese vier Werte stehen in
   den Regeln (RG.abBeginn, RG.abEnde, RG.abVorheiz, RG.abDauer; ohne Beginn und Ende gibt es kein Fenster). Gerechnet wird hier (nur hier liegen Dienste, Kalender
   und Auswahl im Klartext) aus den PIN-Daten (privData; im Besuchsmodus gibt es sie nicht – dann ruhen neue Pläne, der zuletzt
   gesendete läuft beim Heizungsdienst weiter); der Heizungsdienst bekommt NUR die Zeitfenster (POST /plan) und führt sie selbst
   aus. Gesendet wird nur mit frischen Daten vom Speicher und nur bei Änderung. Tage, an denen du krank („K“) bist oder sie
   Homeoffice, frei, krank oder Urlaub hat, haben kein Fenster.
   Nachtabsenkung, Abwesenheit, Pause und Sommermodus (Kasten „Automatik“ unten) rechnet der Heizungsdienst selbst; nur diese
   Fenster „außer Haus“ gehen auch an den Saugroboter. Der Dienst meldet bei absenkung/naechste die Art (art: "aussen", "nacht",
   "abwesend"; ein alter Dienst ohne art: „außer Haus“). */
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
// Art einer Absenkung laut Heizungsdienst; ohne art (alter Dienst) „außer Haus“
function abArt(x){return x&&(x.art==="nacht"||x.art==="abwesend")?x.art:"aussen";}
// Ist ein eigenes künftiges Fenster f im Stand des Dienstes verdeckt? Er meldet als nächste nur die früheste Absenkung über alle
// Quellen (bei gleichem Beginn: abwesend vor außer Haus vor Nacht), keine, die ganz in einer laufenden Nacht oder Abwesenheit
// liegt, und im Sommermodus keine. Verdeckt: Ob er f kennt, lässt sich nicht sehen; sonst müsste er es melden
function abVerdeckt(f,srv){
  const l=srv?.absenkung, n=srv?.naechste, zeit=x=>!!x&&Number.isFinite(x.von)&&Number.isFinite(x.bis);
  return srv?.sommer===true||zeit(l)&&abArt(l)!=="aussen"&&f.bis<=l.bis
    ||zeit(n)&&abArt(n)!=="aussen"&&(n.von<f.von||n.von===f.von&&abArt(n)==="abwesend");
}
// Was gesendet wird: kommende Fenster; ein schon laufendes nur, wenn der Dienst es gerade führt (bzw. als nächstes hatte) –
// sonst wurde es mit „Wir sind da“ beendet (auch auf einem anderen Gerät) und darf nicht wieder anlaufen. Ein laufendes
// Fenster geht mit dem Beginn an den Dienst, mit dem er es führt. weg: auf diesem Gerät beendete Fenster. Es zählen nur
// Absenkungen „außer Haus“ des Dienstes (eine Nacht oder Abwesenheit ist kein Fenster dieses Plans). Hat eine Abwesenheit
// Vorrang oder ruht im Sommermodus alles, meldet er ein laufendes Fenster nicht, führt es aber weiter bzw. setzt es danach
// fort: Dann bleibt es so, wie es zuletzt gesendet wurde (srv.vorher) – „Wir sind da“ hätte die Abwesenheit mit beendet.
function absenkSendeplan(jetzt,fenster,srv,weg){
  const ueber=(a,f)=>a&&Number.isFinite(a.von)&&Number.isFinite(a.bis)&&a.von<f.bis&&f.von<a.bis;
  const au=x=>x&&abArt(x)==="aussen"?x:null, sa=au(srv?.absenkung), sn=au(srv?.naechste);
  const still=srv?.sommer===true||!!srv?.absenkung&&abArt(srv.absenkung)==="abwesend", vorher=still&&Array.isArray(srv.vorher)?srv.vorher:[];
  const out=[];
  for(const f of fenster||[]){
    if((weg||[]).some(w=>ueber(w,f)))continue;
    if(f.von>jetzt){out.push({von:f.von,bis:f.bis});continue;}
    const a=ueber(sa,f)?sa:ueber(sn,f)?sn:vorher.find(v=>ueber(v,f))||null;
    // mit dem Beginn, den der Dienst kennt; wird es dadurch kürzer als erlaubt, endet es lieber jetzt
    if(a&&f.bis-a.von>=RG.abDauer*60e3)out.push({von:a.von,bis:Math.min(f.bis,a.von+AB_LANG)});
  }
  return out;
}
// Meldet der Dienst ein anderes nächstes Fenster als das eigene (fenster: der Plan, der gesendet würde)? Verdeckt eine Nacht
// oder Abwesenheit das eigene nächste Fenster (sie beginnt vorher), lässt sich nichts vergleichen; ohne eigenes nächstes
// Fenster zählt nur ein gemeldetes „außer Haus“
function abAnders(jetzt,fenster,srv){
  const n=(fenster||[]).find(f=>f.von>jetzt)||null, sn=srv?.naechste, snA=!!sn&&abArt(sn)==="aussen"&&Number.isFinite(sn.von);
  return n?!abVerdeckt(n,srv)&&!(snA&&sn.von===n.von&&sn.bis===n.bis):snA;
}
var privFrisch=0, calFrisch=0, abGesendet=null, abTimer=null, abLaeuft=false, abInfo="", abAbgleich=0;
const abWegListe=()=>[store.get("abWeg",[])].flat().filter(w=>w&&Number.isFinite(w.von)&&Number.isFinite(w.bis)&&w.bis>Date.now());
// Absenkplan und Frühdienst-Zeiten bald neu rechnen (gebündelt: 3 s nach dem letzten Anstoß)
function absenkPruefen(){clearTimeout(abTimer);abTimer=setTimeout(()=>{absenkSenden();fruehSenden();},3000);}
// Nur mit frischen Daten vom Speicher (nicht aus dem Gerätespeicher): Dienste, Termine, Homeoffice-Auswahl; dazu ein frischer
// Stand des Heizungsdienstes (er sagt, welches Fenster gerade läuft)
function absenkBereit(){
  return !abgemeldet&&!!heatUrl&&!!store.get(HEAT_KEY,"")&&!!privData&&!!privFrisch&&dnPause!==undefined&&!!calData&&!!calFrisch&&hoGeladen&&!!hoFrisch
    &&!!heatData&&Date.now()-Date.parse(heatData.stand)<10*60000;
}
// Antwort von /plan einarbeiten: ersetzt wird nur „außer Haus“; eine Abwesenheit geht vor, eine Nacht steht hinter einem
// laufenden Fenster zurück (Vorrang wie im Dienst); als nächste gilt die frühere
function abMisch(alt,neu,naechste){
  const andere=alt&&abArt(alt)!=="aussen"?alt:null;
  if(!neu)return andere;
  if(!andere)return {...neu,art:"aussen"};
  if(naechste)return neu.von<andere.von?{...neu,art:"aussen"}:andere;
  return andere.art==="abwesend"?andere:{...neu,art:"aussen"};
}
async function absenkSenden(){
  if(abLaeuft||!absenkBereit())return;
  const jetzt=Date.now(), alt=abGesendet||store.get("abPlan",null), altF=alt&&Array.isArray(alt.f)?alt.f.filter(f=>f&&f.bis>jetzt):null;
  const srv={absenkung:heatData.absenkung,naechste:heatData.naechste,sommer:heatData.automatik?.sommer===true,vorher:altF||[]};
  const fenster=absenkSendeplan(jetzt,absenkFenster(jetzt,{priv:privData,cal:calData,ho:hoDaten,wegMin:+store.get("wegMin",0)||0}),srv,abWegListe());
  saPlanSenden(fenster);   // dieselben Zeitfenster für die Automatik des Saugroboters (eigener Abgleich, nur wenn sie an ist) – nie Nacht oder Abwesenheit
  // Kennt der Dienst ein anderes nächstes Fenster (z. B. ein anderes Gerät hat beim Abmelden den Plan gelöscht), wird neu
  // gesendet – höchstens alle 30 min, damit zwei Geräte mit verschiedenem Stand sich nicht ständig abwechseln
  const anders=abAnders(jetzt,fenster,srv);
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
      if(heatData.automatik){heatData.absenkung=abMisch(heatData.absenkung,ok(d.aktiv),false);heatData.naechste=abMisch(heatData.naechste,ok(n),true);}
      else{heatData.absenkung=ok(d.aktiv);heatData.naechste=ok(n);}}
  }catch(e){
    abInfo="Absenkplan nicht übertragen ("+errTxt(e)+")";
    if(e.status===401)heatFail(e);else{clearTimeout(abTimer);abTimer=setTimeout(absenkSenden,5*60000);}
  }finally{abLaeuft=false;}
  absenkBand();if(uebBereit)uebersichtZeigen();
}
/* ---------- Frühdienst-Zeiten für die Nachtabsenkung (POST /nacht/frueh) ----------
   Die Nachtabsenkung endet früher, wenn (Dienstbeginn − Vorlauf) in die Nacht fällt. Den Vorlauf kennt der Heizungsdienst
   (automatik.nacht.vorlauf), die Dienste nur diese Seite: Sie schickt je Dienst der nächsten FR_TAGE Tage (dienstListe – ohne
   krank, gesperrt und pausierte Tage) den Zeitpunkt Beginn − Vorlauf; ob er in einer Nacht liegt, entscheidet der Dienst. Ohne
   Vorlauf geht eine leere Liste. Zeiten der letzten Stunden bleiben in der Liste (sonst setzte eine schon früher beendete Nacht
   wieder ein). Voraussetzung: Heizungs-Passwort, frische PIN-Daten samt Abrufpause, ein frischer Stand des Dienstes MIT automatik
   (ein alter Dienst bekommt nichts) – der Kalender nicht; nie im Besuchsmodus. Gesendet wird nur bei Änderung (dazu alle 12 h)
   oder wenn der Stand des Dienstes andere Zeiten verrät (fruehAnders – etwa nach dem Abmelden eines anderen Geräts), nach einem
   Fehler 5 min später wieder. Gemerkt wird nur im Speicher der Seite (keine Dienstzeiten auf dem Gerät). */
const FR_TAGE=8, FR_MAX=16;
function fruehZeiten(jetzt,priv,vorlauf){
  if(!Number.isInteger(vorlauf)||vorlauf<=0)return [];
  // der Dienst nimmt Zeiten in (jetzt − 12 h, jetzt + 8 Tage] – mit Abstand zu beiden Grenzen (Uhren gehen nie ganz gleich)
  const ab=jetzt-11*3600e3, bis=jetzt+FR_TAGE*864e5-3600e3;
  return [...new Set(dienstListe(priv).map(s=>s.a-vorlauf*60e3))].filter(t=>t>ab&&t<=bis).sort((a,b)=>a-b).slice(0,FR_MAX);
}
// Kennt der Dienst andere Frühdienst-Zeiten als z (z. B. hat ein anderes Gerät sie beim Abmelden geleert)? Er meldet sie nicht,
// wohl aber das Ende der laufenden (ab: absenkung, au.laeuft) bzw. der nächsten Nacht (au.naechste): Liegt eine Zeit aus z
// darin, fehlt sie ihm; endet die Nacht früher an einer Zeit, die z nicht hat, hat er eine andere. Eine Nacht hinter einer
// Abwesenheit oder einem Fenster „außer Haus“ (Vorrang) meldet er nicht – dann lässt sich nichts vergleichen
function fruehAnders(z,au,ab){
  const l=ab&&abArt(ab)==="nacht"?{von:ab.von,bis:ab.bis,frueh:au?.laeuft?.art==="nacht"&&au.laeuft.frueh===true}:null;
  return [l,au?.naechste?.art==="nacht"?au.naechste:null].some(x=>!!x&&Number.isFinite(x.von)&&Number.isFinite(x.bis)
    &&(z.some(t=>t>x.von&&t<x.bis)||x.frueh===true&&!z.includes(x.bis)));
}
var frGesendet=null, frTimer=null, frLaeuft=false, frAbgleich=0;
function fruehBereit(){
  return !abgemeldet&&!besuch&&!!heatUrl&&!!store.get(HEAT_KEY,"")&&!!privData&&!!privFrisch&&dnPause!==undefined
    &&!!heatData?.automatik&&Date.now()-Date.parse(heatData.stand)<10*60000;
}
async function fruehSenden(){
  if(frLaeuft||!fruehBereit())return;
  const jetzt=Date.now(), z=fruehZeiten(jetzt,privData,heatData.automatik.nacht?.vorlauf??null);
  // unverändert: nicht senden (alle 12 h zur Sicherheit) – außer der Stand des Dienstes (nach dem letzten Senden geholt) zeigt
  // andere Zeiten; dann höchstens alle 30 min, damit zwei Geräte mit verschiedenem Stand sich nicht ständig abwechseln
  const gleich=!!frGesendet&&JSON.stringify(frGesendet.z)===JSON.stringify(z)&&jetzt-frGesendet.t<12*3600e3;
  const anders=gleich&&Date.parse(heatData.stand)>frGesendet.t&&fruehAnders(z,heatData.automatik,heatData.absenkung);
  if(gleich&&(!anders||jetzt-frAbgleich<30*60000))return;
  if(gleich)frAbgleich=jetzt;
  frLaeuft=true;clearTimeout(frTimer);
  try{await heatCall("/nacht/frueh",{zeiten:z});if(!besuch&&!abgemeldet)frGesendet={z,t:Date.now()};}
  catch(e){if(e.status===401)heatFail(e);else frTimer=setTimeout(fruehSenden,5*60000);}
  finally{frLaeuft=false;}
}
// laufende/nächste Absenkung laut Heizungsdienst (nur mit Heizungs-Passwort); art wie beim Dienst, frueh: endet wegen eines
// Frühdienstes früher (der Dienst meldet es bei automatik.laeuft bzw. automatik.naechste). aussen: das nächste Fenster „außer
// Haus“ – das gemeldete oder, wenn eine Nacht davor beginnt (der Dienst meldet nur die früheste), das nächste des zuletzt von
// diesem Gerät gesendeten Plans (eines, das vor der Nacht begänne, kennt der Dienst nicht: dann keines)
function absenkAnzeige(){
  if(!heatData||!store.get(HEAT_KEY,""))return null;
  const au=heatData.automatik, jetzt=Date.now();
  const ok=(x,z)=>x&&Number.isFinite(x.von)&&Number.isFinite(x.bis)&&x.bis>jetzt
    ?{von:x.von,bis:x.bis,art:abArt(x),frueh:x.frueh===true||(!!z&&z.art===abArt(x)&&z.frueh===true)}:null;
  const a={aktiv:ok(heatData.absenkung,au?.laeuft),naechste:ok(heatData.naechste,au?.naechste)}, n=a.naechste;
  a.aussen=n?.art==="aussen"?n:n?.art==="nacht"?abEigenesNaechstes(jetzt,a.aktiv,n):null;
  return a.aktiv||a.naechste?a:null;
}
// nächstes Fenster des zuletzt gesendeten Plans (nicht ganz in einer laufenden Nacht oder Abwesenheit l), wenn die gemeldete
// nächste Absenkung sn vor ihm beginnt
function abEigenesNaechstes(jetzt,l,sn){
  const alt=abGesendet||store.get("abPlan",null), f=(alt&&Array.isArray(alt.f)?alt.f:[])
    .find(f=>f&&Number.isFinite(f.von)&&Number.isFinite(f.bis)&&f.von>jetzt&&!(l&&l.art!=="aussen"&&f.bis<=l.bis));
  return f&&f.von>sn.von?{von:f.von,bis:f.bis,art:"aussen",frueh:false}:null;
}
// Zeitpunkt kurz: heute nur die Uhrzeit (mitHeute: „heute 14:35“), morgen „morgen 14:35“, sonst „Fr 15.01. 14:35“
function abWann(t,jetzt=Date.now(),mitHeute=false){
  const d=bTag(t), h=bTag(jetzt);
  return (d===h?(mitHeute?"heute ":""):d===dnPlus(h,1)?"morgen ":tagKurz(d)+" ")+fmtT(t);
}
// Marke eines abgesenkten Raums (Steuern und Übersicht): [Text, Erklärung] nach der Art der laufenden Absenkung; im
// Besuchsmodus neutral
function abMarke(){
  const x=heatData?.absenkung, art=abArt(x), bis=x&&Number.isFinite(x.bis)?x.bis:null;
  if(besuch)return ["Absenkung 18°","Absenkung: 18 °C, danach die vorige Einstellung"];
  if(art==="nacht")return ["Nacht 18°",`Nachtabsenkung: 18 °C${bis?" bis "+fmtT(bis):""}, danach die vorige Einstellung`];
  if(art==="abwesend")return ["Abwesend 18°",`Abwesend: 18 °C${bis?" bis "+abWann(bis):""}, danach die vorige Einstellung`];
  return ["Absenkung 18°","Ihr seid beide außer Haus: 18 °C, danach die vorige Einstellung"];
}
// „Wir sind da“: laufendes Fenster (bzw. eine laufende Abwesenheit) sofort beenden (der Dienst stellt die vorige Einstellung
// wieder her); ein Fenster „außer Haus“ auf diesem Gerät merken, damit es nicht wieder mitgesendet wird
async function absenkEnde(){
  const a=heatData?.absenkung, b=$("#ab-da"), weg=abArt(a)==="abwesend";if(b)b.disabled=true;
  saPlanEnde();   // Saugroboter: Fenster auch dort beenden (hat die Automatik ihn gestartet, fährt er zur Station)
  try{await heatCall("/plan/ende",{});
    if(!weg&&a&&Number.isFinite(a.von)&&Number.isFinite(a.bis)){const l=abWegListe();l.push({von:a.von,bis:a.bis});store.set("abWeg",l.slice(-10));}
    if(heatData){heatData.absenkung=null;if(heatData.automatik?.weg&&heatData.automatik.weg.von<=Date.now())heatData.automatik.weg=null;}
    toast((weg?"Abwesenheit":"Absenkung")+" beendet – die Heizung stellt die vorige Einstellung wieder her");}
  catch(e){toast("Nicht beendet: "+errTxt(e));if(e.status===401)heatFail(e);}
  renderHeat();if(uebBereit)uebersichtZeigen();loadHeat();
  const k=$("#ab-da");if(k)k.disabled=false;   // gescheitert: Band unverändert (nicht neu aufgebaut) – wieder antippbar
}
// Abmelden: Plan (und die Frühdienst-Zeiten) im Heizungsdienst löschen (ein laufendes Fenster endet sofort) – noch mit dem
// Passwort, bevor es entfernt wird
function absenkLeeren(){
  const pass=store.get(HEAT_KEY,"");if(!heatUrl||!pass)return;
  const senden=(pfad,body)=>{try{fetch(heatUrl+pfad,{method:"POST",keepalive:true,cache:"no-store",headers:{"X-Castle-Pass":pass,"X-Castle-Geraet":GERAET,"Content-Type":"application/json"},
    body:JSON.stringify(body)}).catch(()=>{});}catch{}};
  senden("/plan",{v:1,fenster:[]});
  if(heatData?.automatik)senden("/nacht/frueh",{zeiten:[]});
  frGesendet=null;clearTimeout(frTimer);
}
// Band über der Heizung (Seite „Steuern“): laufende Absenkung (außer Haus und Abwesenheit mit „Wir sind da“), sonst die nächste;
// dazu Sommermodus und eine ausgesetzte Nacht. Nächtliche Absenkungen stehen nur, solange sie laufen (jede Nacht – sonst Rauschen);
// als nächste steht statt einer Nacht das nächste Fenster „außer Haus“ dahinter (absenkAnzeige: aussen).
// Im Besuchsmodus neutral: kein Grund (außer Haus, abwesend, Frühdienst), keine ausgenommenen Räume
function absenkBand(){
  const el=$("#ab-band");if(!el)return;
  const a=absenkAnzeige(), au=heatData&&store.get(HEAT_KEY,"")?heatData.automatik:null, jetzt=Date.now();   // auch im Besuchsmodus: der zuletzt gesendete Plan läuft beim Heizungsdienst weiter
  // Wochentag, Datum und Uhrzeit nicht auseinanderbrechen („Mi 02.12. 09:00“ bleibt eine Einheit): geschützte Leerzeichen,
  // hinter dem Bis-Strich ein Wortverbinder (U+2060), damit auch „09:00–15:00“ zusammenbleibt
  const nb=s=>String(s).replace(/ /g,"\u00a0").replace(/–/g,"–\u2060");
  const da='<button type="button" class="btn" id="ab-da">Wir sind da</button>';
  let h="";
  const x=a?.aktiv, n=a?.naechste?.art==="nacht"?a.aussen:a?.naechste||null;   // statt einer Nacht das Fenster „außer Haus“ dahinter
  if(x){
    const nx=n?` · nächste ${esc(nb(tagKurz(bTag(n.von))+" "+fmtT(n.von)))}`:"";
    if(besuch)h=`<div class="abb an"><span><b>Abgesenkt auf 18° bis ${esc(nb(abWann(x.bis,jetzt)))}</b><small>danach die vorige Einstellung${nx}</small></span>${x.art==="nacht"?"":da}</div>`;
    else if(x.art==="nacht"){
      const ohne=(au?.nacht?.ohne||[]).map(id=>heatData.raeume.find(r=>r.id===id)?.name).filter(Boolean);
      h=`<div class="abb an nacht"><span><b>Nachtabsenkung bis ${esc(fmtT(x.bis))}${x.frueh?" (Frühdienst)":""}</b><small>${ohne.length?"ausgenommen: "+esc(ohne.join(", ")):"alle Räume 18°"} · danach die vorige Einstellung</small></span></div>`;}
    else if(x.art==="abwesend")h=`<div class="abb an"><span><b>Abwesend – 18° bis ${esc(nb(abWann(x.bis,jetzt)))}</b><small>alle Räume · danach die vorige Einstellung${nx}</small></span>${da}</div>`;
    else h=`<div class="abb an"><span><b>Abgesenkt auf 18° bis ${esc(fmtT(x.bis))}</b><small>ihr seid beide außer Haus · danach die vorige Einstellung${nx}</small></span>${da}</div>`;
  }
  else if(n){
    const tag=t=>(bTag(t)===berlinDay()?"heute":tagKurz(bTag(t)))+" "+fmtT(t), bis=bTag(n.bis)===bTag(n.von)?fmtT(n.bis):tag(n.bis);
    if(n.art==="abwesend"&&!besuch)h=`<div class="abb"><span><b>Abwesend ab ${esc(nb(tag(n.von)))}</b><small>bis ${esc(nb(tag(n.bis)))} alle Räume 18°</small></span></div>`;
    else h=`<div class="abb"><span><b>Nächste Absenkung ${esc(nb(tag(n.von)+"–"+bis))}</b><small>${besuch||n.art!=="aussen"?"alle Räume 18°":"alle Räume 18°, solange ihr beide außer Haus seid"}</small></span></div>`;
  }
  if(au?.sommer)h+=`<div class="abb aus"><span><b>Sommermodus – keine Absenkung</b><small>tado regelt wie eingestellt</small></span></div>`;
  else if(!besuch&&au?.nacht&&au.pause&&au.pause.bis>jetzt&&x?.art!=="nacht")h+=`<div class="abb aus"><span><b>Nachtabsenkung heute ausgesetzt</b><small>${au.pause.von>jetzt?esc(fmtT(au.pause.von))+"–":"bis "}${esc(fmtT(au.pause.bis))} bleibt alles wie eingestellt</small></span></div>`;
  if(h&&abInfo)h+=`<div class="ab-fehler">${esc(abInfo)}</div>`;
  el.hidden=!h;if(el._html!==h){el.innerHTML=h;el._html=h;}
}
binde(document,"click",e=>{if(e.target.closest("#ab-da"))absenkEnde();});

/* ---------- Kasten „Automatik“ (Seite „Steuern“, unter den Räumen; IDs ha-…) ----------
   Nachtabsenkung (von–bis, früher hoch vor Frühdienst, je Raum „nachts absenken“), Pause der nächsten bzw. laufenden Nacht,
   Abwesenheit (von–bis Ankunft, alle Räume) und Sommermodus – gespeichert nur im Heizungsdienst (POST /automatik, /nacht/pause);
   es gibt keine Voreinstellung. Nur mit einem Dienst, der automatik meldet; im Besuchsmodus ausgeblendet.
   haForm: eigene, noch nicht gespeicherte Eingaben der Nacht (null: die Felder zeigen den Stand des Dienstes); haMerk: zuletzt
   gesehene Nacht (nur im Speicher der Seite) – nach dem Ausschalten füllt sie die Felder beim Wiedereinschalten vor. */
const HA_HM=/^([01]\d|2[0-3]):[0-5]\d$/;
let haForm=null, haMerk=null, haBusy="", haFehler={};
// Stand aus /status bzw. den Antworten prüfen; null = alter Dienst ohne Automatik (oder unbrauchbar)
function haSauber(a){
  if(!a||typeof a!=="object"||Array.isArray(a))return null;
  const zeit=x=>x&&typeof x==="object"&&Number.isFinite(x.von)&&Number.isFinite(x.bis)&&x.bis>x.von?{von:x.von,bis:x.bis}:null;
  const art=x=>x&&["nacht","abwesend","aussen"].includes(x.art)?x.art:null, n=a.nacht;
  const nacht=n&&typeof n==="object"&&HA_HM.test(n.ab)&&HA_HM.test(n.bis)?{ab:n.ab,bis:n.bis,
    ohne:(Array.isArray(n.ohne)?n.ohne:[]).filter(Number.isSafeInteger).slice(0,30),vorlauf:Number.isInteger(n.vorlauf)&&n.vorlauf>=15&&n.vorlauf<=240?n.vorlauf:null}:null;
  const l=a.laeuft, x=a.naechste;
  return {nacht,sommer:a.sommer===true,weg:zeit(a.weg),pause:zeit(a.pause),
    laeuft:l&&typeof l==="object"&&Number.isFinite(l.bis)&&art(l)?{art:l.art,bis:l.bis,frueh:l.frueh===true}:null,
    naechste:zeit(x)&&art(x)?{...zeit(x),art:x.art,frueh:x.frueh===true}:null};
}
// „Früher hoch vor Frühdienst“: Stunden:Minuten (auch 1.20 oder 1,20) oder ganze Minuten → Minuten; leer = null (aus);
// ungültig oder außerhalb 15 min – 4 h: undefined
function haVorlauf(t){
  const s=String(t??"").trim();if(!s)return null;
  const m=/^(\d{1,2})[:.,](\d\d)$/.exec(s);let v;
  if(m){if(+m[2]>59)return undefined;v=+m[1]*60+ +m[2];}
  else if(/^\d{1,3}(\s*min)?$/.test(s))v=parseInt(s,10);
  else return undefined;
  return v>=15&&v<=240?v:undefined;
}
const haVorlaufTxt=v=>Number.isInteger(v)?Math.floor(v/60)+":"+String(v%60).padStart(2,"0"):"";
// Eingaben der Nacht → {nacht} für POST /automatik oder {fehler}; mit: Räume mit Haken, raeume: Räume des Dienstes,
// altOhne: bisher ausgenommene Räume (Räume, die der Dienst gerade nicht meldet, bleiben ausgenommen)
function haNachtPruefen(f,raeume,altOhne){
  if(!HA_HM.test(f.ab||"")||!HA_HM.test(f.bis||""))return {fehler:"Bitte Beginn und Ende der Nacht angeben"};
  const lang=(rgMin(f.bis)-rgMin(f.ab)+1440)%1440;
  if(!lang)return {fehler:"Beginn und Ende dürfen nicht gleich sein"};
  if(lang<60||lang>720)return {fehler:"Die Nacht muss 1 bis 12 Stunden dauern"};
  const v=haVorlauf(f.vorlauf);
  if(v===undefined)return {fehler:"Früher hoch: Stunden:Minuten zwischen 0:15 und 4:00 – leer = aus"};
  const ids=raeume.map(r=>r.id), ohne=[...ids.filter(id=>!f.mit.includes(id)),...(altOhne||[]).filter(id=>!ids.includes(id))];
  if(ohne.length>30)return {fehler:"Höchstens 30 Räume ausnehmen"};
  return {nacht:{ab:f.ab,bis:f.bis,ohne,vorlauf:v}};
}
// Abwesenheit: Werte der Felder (datetime-local, Ortszeit München) → {weg:{von,bis}} oder {fehler}; ohne Beginn: ab sofort
// (ein halb ausgefülltes Feld kommt nicht leer, sondern als „?“)
function haWegPruefen(von,bis,jetzt){
  const t=v=>{const m=/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)/.exec(v||"");return m?berlinMs(m[1],m[2]):null;};
  const a=von?t(von):jetzt, b=t(bis);
  if(a==null)return {fehler:"Beginn bitte mit Datum und Uhrzeit (leer = ab sofort)"};
  if(b==null)return {fehler:"Bitte die Ankunft mit Datum und Uhrzeit angeben"};
  if(b<=jetzt)return {fehler:"Die Ankunft muss in der Zukunft liegen"};
  if(b<=a)return {fehler:"Die Ankunft muss nach dem Beginn liegen"};
  if(b-Math.max(a,jetzt)>60*864e5)return {fehler:"Höchstens 60 Tage"};
  return {weg:{von:a,bis:b}};
}
// Läuft gerade eine Nacht? Die Pause gilt dann ihr (der Dienst nimmt die laufende Nacht, sonst die nächste) – auch, wenn eine
// Abwesenheit oder ein Fenster „außer Haus“ sie verdeckt (Vorrang: der Dienst meldet dann nur diese). Verdeckt zählt das
// Nachtfenster von–bis; endet es früher an einer eigenen Frühdienst-Zeit z (soweit dieses Gerät sie kennt), nur bis dahin,
// und eine Nacht unter 30 min gibt es nicht. a: automatik, ab: laufende Absenkung laut Dienst
function haNachtLaeuft(a,ab,jetzt,z){
  if(a?.laeuft?.art==="nacht"||!!ab&&abArt(ab)==="nacht")return true;
  const n=a?.nacht;if(!n||!ab||!HA_HM.test(n.ab)||!HA_HM.test(n.bis))return false;
  const h=bTag(jetzt);
  return [dnPlus(h,-1),h].some(d=>{
    const von=berlinMs(d,n.ab), ende=berlinMs(n.bis<=n.ab?dnPlus(d,1):d,n.bis);
    const bis=Math.min(ende,...(n.vorlauf!=null?z||[]:[]).filter(t=>t>von&&t<ende));
    return von<=jetzt&&bis>jetzt&&bis-von>=30*60e3;
  });
}
const haRaeume=()=>Array.isArray(heatData?.raeume)?heatData.raeume:[];
// Felder der Nacht ↔ haForm
function haFormLesen(){
  const f=$("#ha-nacht-f");if(!f)return;
  haForm={an:true,ab:$("#ha-ab").value,bis:$("#ha-bis").value,vorlauf:$("#ha-vorlauf").value,
    mit:[...f.querySelectorAll("#ha-raeume input[data-z]")].filter(c=>c.checked).map(c=>+c.dataset.z)};
}
function haFormSchreiben(w){
  const s=(id,v)=>{const e=$(id);if(e&&e.value!==v)e.value=v;};
  s("#ha-ab",w.ab);s("#ha-bis",w.bis);s("#ha-vorlauf",w.vorlauf);
  for(const c of document.querySelectorAll("#ha-raeume input[data-z]"))c.checked=w.mit.includes(+c.dataset.z);
}
// Stand des Dienstes als Formular (ohne Nacht: leer bzw. die zuletzt gesehene Nacht; alle Räume mit Haken)
function haFormVomDienst(n){
  const ids=haRaeume().map(r=>r.id);
  return n?{an:true,ab:n.ab,bis:n.bis,vorlauf:haVorlaufTxt(n.vorlauf),mit:ids.filter(id=>!n.ohne.includes(id))}:{an:false,ab:"",bis:"",vorlauf:"",mit:ids};
}
// Zustand in Kurzform für die zugeklappte Kopfzeile am Handy
function haKurz(a,jetzt){
  if(a.weg&&a.weg.bis>jetzt)return (a.weg.von>jetzt?"abwesend ab "+abWann(a.weg.von,jetzt,true):"abwesend bis "+abWann(a.weg.bis,jetzt,true));
  if(a.sommer)return "Sommermodus";
  if(!a.nacht)return "aus";
  return a.pause&&a.pause.bis>jetzt?"nächste Nacht ausgesetzt":`nachts ${a.nacht.ab}–${a.nacht.bis} Uhr`;
}
function haZeigen(){
  const box=$("#ha");if(!box)return;
  const a=heatData&&store.get(HEAT_KEY,"")&&!besuch?heatData.automatik:null;
  // die Beschriftung nennt den Dienst – nur, solange der Kasten zu sehen ist (im Besuchsmodus steht nichts davon in der Seite)
  box.hidden=!a;setzT("#ha-vl-t",a?"Früher hoch vor Frühdienst:":"");if(!a){haForm=null;return;}
  if(a.nacht)haMerk=a.nacht;
  setzT("#ha-kurz",haKurz(a,Date.now()));
  const jetzt=Date.now(), an=haForm?haForm.an:!!a.nacht;
  const sw=(id,on)=>{const e=$(id);if(e){e.setAttribute("aria-checked",String(on));e.disabled=!!haBusy;}};
  sw("#ha-nacht",an);sw("#ha-sommer",a.sommer);
  $("#ha-nacht-f").hidden=!an;
  // Räume: je Raum ein Haken „nachts absenken“ – neu gezeichnet nur, wenn sich die Räume ändern
  const rz=$("#ha-raeume"), rh=haRaeume().map(r=>`<label class="ha-r"><input type="checkbox" data-z="${esc(r.id)}"><span>${esc(r.name)}</span></label>`).join("");
  if(rz._html!==rh){rz.innerHTML=rh;rz._html=rh;if(haForm)haFormSchreiben(haForm);}
  if(!haForm)haFormSchreiben(haFormVomDienst(a.nacht||haMerk));
  const sp=$("#ha-nacht-sp");sp.disabled=!haForm||!!haBusy;sp.textContent=haBusy==="nacht"?"Speichert …":"Speichern";
  setzT("#ha-nacht-err",haFehler.nacht||"");
  // Pause: nur mit eingestellter Nacht und nicht im Sommermodus
  let ph="";
  if(a.nacht&&!a.sommer){
    const p=a.pause&&a.pause.bis>jetzt?a.pause:null, laeuft=haNachtLaeuft(a,heatData.absenkung,jetzt,frGesendet?.z);
    const dis=haBusy?" disabled":"";
    ph=p?`<span><b>Nachtabsenkung heute ausgesetzt</b><small>${p.von>jetzt?esc(fmtT(p.von))+"–":"bis "}${esc(fmtT(p.bis))} bleibt alles wie eingestellt</small></span><button type="button" class="btn leise" id="ha-pause-aus"${dis}>Pause aufheben</button>`
      :`<button type="button" class="btn leise" id="ha-pause-an"${dis}>${laeuft?"Heute Nacht nicht mehr absenken":"Nächste Nacht nicht absenken"}</button>`;
  }
  const pz=$("#ha-pause");pz.hidden=!ph;if(pz._html!==ph){pz.innerHTML=ph;pz._html=ph;}
  // Abwesenheit: gesetzt → Zeile mit „Löschen“, sonst die Felder
  const w=a.weg&&a.weg.bis>jetzt?a.weg:null;
  const wh=w?`<span><b>Abwesend vom ${esc(abWann(w.von,jetzt,true))} bis ${esc(abWann(w.bis,jetzt,true))}</b><small>alle Räume 18° – auch die ohne Haken; ab der Ankunft wieder wie eingestellt</small></span><button type="button" class="btn leise" id="ha-weg-los"${haBusy?" disabled":""}>Löschen</button>`:"";
  const wz=$("#ha-weg-z");wz.hidden=!w;if(wz._html!==wh){wz.innerHTML=wh;wz._html=wh;}
  $("#ha-weg-f").hidden=!!w;
  const ws=$("#ha-weg-sp");ws.disabled=!!haBusy;ws.textContent=haBusy==="weg"?"Speichert …":"Speichern";
  setzT("#ha-weg-err",haFehler.weg||"");
  setzT("#ha-err",haFehler.sommer||"");
}
// Anfrage an den Heizungsdienst; die Antwort bringt den neuen Stand der Automatik. Danach den ganzen Stand neu holen (Räume
// und laufende Absenkung ändern sich mit). 401, Sperre und „nicht verbunden“ wie bei den übrigen Heizungs-Aktionen
async function haRuf(wo,pfad,body,text){
  if(haBusy)return false;
  haBusy=wo;haFehler[wo]="";haZeigen();
  let ok=false;
  try{const d=await heatCall(pfad,body);ok=true;
    const a=d&&typeof d==="object"?haSauber(d.automatik):null;if(a&&heatData)heatData.automatik=a;}
  catch(e){haFehler[wo]=text+": "+errTxt(e);if(e.status===401||e.status===409||e.status===429&&e.data?.bis)heatFail(e);}
  finally{haBusy="";}
  renderHeat();
  if(ok){if(uebBereit)uebersichtZeigen();loadHeat();}
  return ok;
}
async function haNachtSpeichern(){
  if(!haForm||!heatData?.automatik)return;
  const r=haNachtPruefen(haForm,haRaeume(),heatData.automatik.nacht?.ohne||haMerk?.ohne);
  if(r.fehler){haFehler.nacht=r.fehler;haZeigen();return;}
  if(await haRuf("nacht","/automatik",{nacht:r.nacht},"Nicht gespeichert")){haForm=null;haZeigen();absenkPruefen();}   // Vorlauf geändert: Frühdienst-Zeiten neu
}
binde(document,"click",e=>{
  const b=e.target.closest?.("#ha button");if(!b||b.disabled||!heatData?.automatik)return;
  const a=heatData.automatik;
  if(b.id==="ha-kopf"){const auf=$("#ha").classList.toggle("auf");b.setAttribute("aria-expanded",String(auf));return;}   // nur am Handy zu sehen
  if(b.id==="ha-nacht"){
    const an=haForm?haForm.an:!!a.nacht;haFehler.nacht="";
    if(an){haForm=null;if(a.nacht)haRuf("nacht","/automatik",{nacht:null},"Nicht gespeichert").then(ok=>{if(ok)absenkPruefen();});else haZeigen();}
    else{haForm={...haFormVomDienst(haMerk),an:true};haFormSchreiben(haForm);haZeigen();}
  }
  else if(b.id==="ha-nacht-sp")haNachtSpeichern();
  else if(b.id==="ha-pause-an")haRuf("nacht","/nacht/pause",{an:true},"Nicht geändert");
  else if(b.id==="ha-pause-aus")haRuf("nacht","/nacht/pause",{an:false},"Nicht geändert");
  else if(b.id==="ha-weg-sp"){
    // halb ausgefüllt (etwa nur das Datum) meldet das Feld ebenfalls einen leeren Wert – das ist nicht „ab sofort“
    const feld=q=>{const e=$(q);return e.validity?.badInput?"?":e.value;};
    const r=haWegPruefen(feld("#ha-weg-von"),feld("#ha-weg-bis"),Date.now());
    if(r.fehler){haFehler.weg=r.fehler;haZeigen();return;}
    haRuf("weg","/automatik",{weg:r.weg},"Nicht gespeichert").then(ok=>{if(ok){$("#ha-weg-von").value="";$("#ha-weg-bis").value="";}});
  }
  else if(b.id==="ha-weg-los")haRuf("weg","/automatik",{weg:null},"Nicht gelöscht");
  else if(b.id==="ha-sommer")haRuf("sommer","/automatik",{sommer:!a.sommer},"Nicht gespeichert");
});
// Eingaben der Nacht: ab der ersten Änderung gilt das Formular (der Stand des Dienstes überschreibt es nicht mehr)
const haEingabe=e=>{if(!e.target.closest?.("#ha-nacht-f"))return;haFormLesen();haFehler.nacht="";haZeigen();};
binde(document,"input",haEingabe);binde(document,"change",haEingabe);
