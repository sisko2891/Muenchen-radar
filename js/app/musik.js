// ---------- js/app.js, Teil „musik“: Musik (Sonos über den eigenen Dienst) ----------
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
