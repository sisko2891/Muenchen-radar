// ---------- js/app.js, Teil „s4-statistik“: Statistik der S4 (Seite „S4“, rechts) ----------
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
