// ---------- js/app.js, Teil „lage“: Lage – was jetzt wichtig ist (Fokus, wer ist wo, S4-Störung, Nächste Tage) ----------
/* ---------- Lage: Situationslogik für Fokus, Kacheln, „Wer ist wo“ (Heute, Nächste Tage) und Zeitleiste der Übersicht ----------
   Reine Funktionen (kein Seitenzugriff, mit festen Werten prüfbar): sieTag, dienstListe, wegZeiten, s4Stoerung,
   lageBerechnen(jetzt, daten) → {art, fokus (null: nichts steht an), kacheln, s4z (S4 tagsüber), wahl, bus, zeitleiste, werwo}. lageDaten(jetzt) sammelt dafür den Stand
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
   (Titel enthält „Urlaub“ UND Farbe der Partnerin, terminWer = „zwei“; eine trotzdem getroffene Auswahl geht vor), Homeoffice/frei/krank laut Wochenauswahl. Ohne Auswahl: Büro.
   Krank (K) zählt wie Homeoffice und frei als zu Hause: keine S4 im Fokus, keine Absenkung. */
const HO_ART={B:"Büro",H:"Homeoffice",F:"frei",K:"krank"}, HO_CODES=Object.keys(HO_ART);
// gespeicherter Wert: B|H|F|K, mit „!“ dahinter trotz Urlaub im Kalender gewählt („B!“)
const HO_WERT=/^[BHFK]!?$/, hoGueltig=v=>typeof v==="string"&&HO_WERT.test(v);
// Termin mit „Urlaub“ im Titel – im Besuchsmodus ausgeblendet (von beiden: Arbeitsstatus)
function urlaubTitel(t){return !!t&&/urlaub/i.test(String(t.titel||""));}
function ohneUrlaub(cal){return cal&&Array.isArray(cal.termine)?{...cal,termine:cal.termine.filter(t=>!urlaubTitel(t))}:cal;}
const urlaubAm=(d,cal)=>(Array.isArray(cal?.termine)?cal.termine:[]).some(t=>t&&typeof t.d==="string"&&t.d<=d&&(typeof t.bis_d==="string"&&t.bis_d?t.bis_d:t.d)>=d
  &&urlaubTitel(t)&&terminWer(t.farbe)==="zwei");
// Auswahl {wochen:{Montag:{"1".."5":B|H|F|K, auch mit „!“}}} für einen Tag (null = nichts gewählt)
const hoWahlAm=(d,ho)=>{const w=ho?.wochen?.[dnMontag(d)], v=w&&typeof w==="object"?w[String(wTag(d))]:null;return hoGueltig(v)?v:null;};
// was davon gilt: An Urlaubstagen zählt nur eine Auswahl, die trotz Urlaub getroffen wurde – kommt der Urlaub erst nach der Auswahl
// in den Kalender, gilt der Urlaub
const hoGilt=(v,urlaub)=>hoGueltig(v)&&(!urlaub||v[1]==="!")?v[0]:null;
// k: B Büro · H Homeoffice · F frei · K krank (gewählt) · U Urlaub (Kalender) · FT Feiertag · WE Wochenende; fest = vorbelegt (ohne Auswahl
// nicht „offen“), nur Urlaub lässt sich überschreiben; urlaub = trotz Urlaub im Kalender gewählt
function sieTag(d,q={}){
  const wd=wTag(d);
  if(wd===0||wd===6)return {k:"WE",fest:true,txt:"Wochenende"};
  const ft=feiertag(d);if(ft)return {k:"FT",fest:true,txt:ft};
  const u=urlaubAm(d,q.cal), w=hoGilt(hoWahlAm(d,q.ho),u);
  if(u&&!w)return {k:"U",fest:true,txt:"Urlaub",kal:true};
  return w?{k:w,txt:HO_ART[w],wahl:true,...(u?{urlaub:true}:{})}:{k:"B",txt:"Büro",std:true};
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
// was an gesperrten Tagen vermutlich ansteht (dnVm), ebenso – nur zum Anzeigen
const vermutListe=priv=>dienstListe({eintraege:dnGilt(priv?.eintraege).map(e=>({d:e.d,...dnVm(e)}))});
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
const nurPlan=d=>!!d.soll&&!d.realtime;   // MVG ausgefallen, die DB kennt die Fahrt nicht: nur die Zeit aus dem Fahrplan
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
  const kurzBis=d=>d.sev?"Ersatzverkehr statt S-Bahn":`nur bis ${rein(kurzEnde(d))}`, kurzTxt=d=>d.sev?"Ersatzverkehr":kurzBis(d);
  const planT=d=>d.plannedDepartureTime||depT(d);
  // S4-Fenster am Morgen (Zeiten: Regeln) – mit PIN nur an ihren Bürotagen, ohne PIN Mo–Fr ohne Feiertage
  const s4Tag=sieInfo?sieH.k==="B":wd>=1&&wd<=5&&!feiertag(heute);
  const s4Fenster=s4Tag&&!!RG.sieAb&&!!RG.sieBis&&min>=hmMin(RG.sieAb)&&min<hmMin(RG.sieBis);
  const duLos=!!(wz&&naechster.a-jetzt<=3*3600e3&&jetzt<Math.max(wz.los+15*60e3,wz.ankunft));   // überfällig: bis zur Ankunft rot „jetzt“

  // eine S4-Fahrt, überall gleich (auch bei Störung): o „S4 <Ziel> · <Planzeit>“, w die Minuten bis zur Abfahrt, u „Gl. 2 ·
  // pünktlich“ bzw. „Gl. 2 · +N min“ (orange, ab 1 min) bzw. „fällt aus“ (rot). Die passende Fahrt ist grün umrandet; endet sie
  // vor dem Marienplatz, steht rot „nur bis …“ bzw. „Ersatzverkehr“. Gezeigt wird sie als kleine Abfahrt in einer Zeile (f, app/uebersicht.js fokusZeigen):
  // Minuten, Planzeit, Abweichung – Gleis und Quelle einmal dahinter.
  const s4Kachel=d=>{
    const kurz=endetVorher(d)&&!d.cancelled, sp=Math.round(+d.delayInMinutes||0), hl=d===passend;
    const o=`S4 ${rein(kurz?kurzEnde(d):d.destination)} · ${fmtT(planT(d))}`;
    const f={zeit:fmtT(planT(d)),sp:d.cancelled?0:sp,aus:!!d.cancelled,kurz:kurz?kurzTxt(d).replace(/^nur /,""):"",gl:d.platform?rein(String(d.platform)):"",db:!!d.db,rt:!!d.realtime};
    if(d.cancelled)return {o,w:mz(planT(d))+"′",u:"fällt aus",kl:"aus",ziel:"s4",f};
    return {o,w:mz(depT(d))+"′",wkl:sp>0?"late":"",f,
      u:[d.platform?"Gl. "+rein(d.platform):"",sp>0?`^^+${sp} min^^`:kurz?"":d.realtime?"pünktlich":"laut Fahrplan",kurz?kurzTxt(d):"",d.db?"Quelle DB":""].filter(Boolean).join(" · "),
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
    return fmtT(planT(d))+(d.cancelled?" fällt aus":endetVorher(d)?" "+kurzTxt(d):sp>0?` ^^(+${sp})^^`:"")+(d.db&&!d.cancelled?" (DB)":"");};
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
  let art="TAG", fokus, kacheln=[], s4z=null, wahl=null, bus=null;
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
        titel:`${nDu||"Du"} ${vorbei?"**jetzt**":`in **${dauerKurz(lm)}**`} · ${nSie||"sie"} ${sm==null?(kurzErste?`– ${kurzErste.sev?"":"S4 "}${kurzBis(kurzErste)}`:"– S4 unklar"):sm===0?"**jetzt**":`in **${sm} min**`}`,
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
      kacheln=[{o:"Autofahrt",w:`${wz.min} min`,u:wz.live?(wz.stau?`^^davon ${wz.stau} min Stau^^`:"Verkehr frei"):"geschätzt · live ab 60 min vorher",kl:"hl",wkl:wz.stau>=10?"late":"",ziel:"dienst"},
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
        sub:st?stKurz(false,zuege.slice(0,3)):alarm?rein(alarm.s):nurPlan(passend)?"laut Fahrplan, ohne Echtzeit":"keine Störung"};}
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
  // Die S4 tagsüber: eine flache Leiste „S4 Innenstadt“ mit den nächsten drei Fahrten (Zeichnung wie morgens, app/uebersicht.js fokusZeigen);
  // fährt erst eine spätere durch bis zum Marienplatz, steht sie an dritter Stelle. „Störung“ steht einmal an der ersten fahrenden (Meldung zur
  // S4 oder Stammstrecke – Ausfall, Verspätung und „bis Pasing“ zeigen die Fahrten selbst). Ohne Fahrten steht der Grund da.
  // kz: Katzinger wird ungeduldig (katzinger.js) – nächste Fahrt fällt aus oder endet vorher, passende Fahrt ab +5 min
  const s4Tags=()=>{
    const z=zuege.slice(0,3);if(zuege.indexOf(passend)>2)z[2]=passend;
    const erste=z.find(d=>!d.cancelled), stoer=!!st?.meldung||/Stammstrecke/.test(alarm?.t||"");
    return {z:z.map(d=>{const k=s4Kachel(d);return {...k,kl:d.cancelled?"aus":"",f:{...k.f,gl:"",stoer:stoer&&d===erste}};}),
      leer:z.length?"":st||alarm?rein(st?.grund||alarm.t)||"Störung":deps.ok&&Date.now()-deps.ok<180000?"keine Abfahrt in Sicht":deps.ok||deps.fehler?"Abfahrten nicht abrufbar":"Lade Abfahrten …",
      kz:pSp>=5||zuege[0]?.cancelled===true||!!kurzErste};};
  // nächster Dienst nur, wenn er nicht schon unter „Heute“/„Nächste Tage“ steht (heute und 4 Tage) – z. B. nach dem Urlaub.
  // Liegt davor ein gesperrter Tag, an dem vermutlich einer ist, gilt der
  const kFern=()=>{const v=mitPriv?vermutListe(q.priv).find(s=>s.a>jetzt&&!(naechster?.a<=s.a)):null, n=v||naechster;
    if(!n||n.d<=dnPlus(heute,WW_TAGE-1))return null;
    return {o:nDu?nDu+" · nächster Dienst":"Dein nächster Dienst",...(nDu?{wer:"du",ow:"· nächster Dienst"}:{}),w:`${WT_KURZ[wTag(n.d)]} ${n.e.von}${v?"?":""}`,u:`${tagKurz(n.d)} · ${v?"vermutlich ":""}${dienstArt(n)} bis ${n.e.bis}`,ziel:"dienst"};};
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
    kacheln=[pinKachel,kFern(),kGemeinsam()];s4z=s4Tags();
  }
  /* ---- Wer ist wo: heute und die nächsten Tage (WW_TAGE), je Person eine Zeile – die eine Stelle der Übersicht für Dienst und
     Büro. Nur mit PIN-Daten und nie im Besuchsmodus (sonst null). Je Feld: k (Farbe), w (groß), s (klein, Liste).
     du: Dienst („Früh“ mit Zeiten; heute dazu „los …“ bzw. „zurück ~…“, morgen „los …“), krank/frei (heute mit „bis Fr“),
     gesperrt (mit Vermutung blass „Spät?“ bzw. „frei?“), geändert, ein Eintrag ohne Uhrzeit mit seinem Namen, „–“ jenseits des
     Plans. sie: wie sieTag. ---- */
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
      const vm=es.map(dnVm).filter(Boolean), vmT=v=>`vermutlich ${v.von}–${v.bis}`;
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
        t.push(...vm.filter(v=>!v.frei).map(vmT));
        x={k:!i&&jetzt>=w.heim?"vorbei":"",w:kurzA(s),s:t};
      }
      else if(vm.length){const v=vm.find(v=>!v.frei);x=v?{k:"blass",w:kurzA({e:v})+"?",s:vm.filter(v=>!v.frei).map(vmT)}:{k:"blass",w:"frei?",s:["vermutlich"]};}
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
        else add(depT(d),fmtT(depT(d)),`S4 ${rein(endetVorher(d)?kurzEnde(d):d.destination)}${sp>0?` · ^^+${sp} (plan ${fmtT(planT(d))})^^`:""}`,{s:`in ${mz(depT(d))} min${d.db?" · Quelle DB":""}${d.sev?" · Ersatzverkehr":endetVorher(d)?" · nicht bis Marienplatz":""}`,ziel:"s4"});}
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
  // Heizungs-Absenkung: „außer Haus“ mit PIN-Daten (im Besuchsmodus der zuletzt gesendete Plan – er läuft beim Heizungsdienst
  // weiter), eine Abwesenheit mit dem Heizungs-Passwort; die Nachtabsenkung nicht (jede Nacht – Rauschen). Im Besuchsmodus ohne Grund
  if(q.abs){
    const zeigen=x=>x&&x.art!=="nacht"&&(x.art==="abwesend"||mitPriv||q.besuch), weg=x=>x.art==="abwesend"&&!q.besuch;
    const bisT=x=>x.art==="abwesend"?abWann(x.bis,jetzt):fmtT(x.bis);
    const x=q.abs.aktiv, n=q.abs.naechste?.art==="nacht"?q.abs.aussen:q.abs.naechste;   // statt einer Nacht das Fenster „außer Haus“ dahinter
    if(zeigen(x)&&x.bis>jetzt)add(jetzt+2,"läuft",`${weg(x)?"Abwesend – ":""}Heizung 18° bis ${bisT(x)}`,{s:q.besuch?"„Wir sind da“ unter Steuern":weg(x)?"alle Räume · „Wir sind da“ unter Steuern":"beide außer Haus · „Wir sind da“ unter Steuern",ziel:"steuern"});
    if(zeigen(n)&&n.von>jetzt&&n.von<endeHeute)add(n.von,fmtT(n.von),`${weg(n)?"Abwesend – ":""}Heizung 18° bis ${bisT(n)}`,{s:q.besuch?"":weg(n)?"alle Räume":"beide außer Haus",ziel:"steuern"});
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
  // für Katzinger (js/katzinger.js), nur mit PIN und nie im Besuchsmodus: Losfahren zum nächsten Dienst; feier: wann der letzte Dienst
  // samt Heimweg vorbei war (nicht, solange einer läuft oder bei „krank“)
  const kz=!mitPriv?null:{los:wz?wz.los:null,feier:lauf||duArt(heute)==="krank"?null:dl.reduce((m,s)=>s.b<=jetzt?Math.max(m??0,wegZeiten(s,q.weg).heim):m,null)};
  return {art,fokus,kacheln:kacheln.filter(Boolean).slice(0,3),s4z,wahl,bus,zeitleiste,werwo,namen,kz,tage:tageskarten(jetzt,q,mitPriv,qs,kinoZl)};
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
  let r;try{r=typeof radarRegen==="function"?radarRegen(jetzt):null;}catch{r=null;}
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
  const privat=!besuch, zuege=zuegeJetzt(), alarm=depAlarm();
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
