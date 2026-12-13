// ---------- js/app.js, Teil „absenkung“: Heizung absenken, wenn beide außer Haus sind ----------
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
