// ---------- js/app.js, Teil „musikansicht“: Musik zeigen – große Ansicht, Räume, Kachel, Kasten auf „Freizeit“ ----------
/* ---------- Musik zeigen: große Ansicht (München im Licht des Titelbilds), Räume, Kachel auf der Übersicht, Kasten auf „Freizeit“ ----------
   Stand und Befehle kommen aus dem Teil „musik“. Auf dem Tablet geht die große Ansicht beim Abspielen von selbst auf; ein Tipp auf
   Himmel, Bild oder Titel macht sie klein, das gilt dann für dieses Hören („seit“, MU_KLEIN). In der Pause wird es Nacht, 2 min
   später geht sie zu. Den Himmel malt js/musikhimmel.js aus den Farben des Titelbilds. */
var muGross=false, muUhr=null, muZ="", muZSeit=0, muKleinBis=0, muKachelAlt="", muKachelPlatz=[0,false],
  muBilder=new Map(), muHi={key:"",n:0,oben:0,t:null}, muSpul=null, muGriff=null, muZugEnde=0;
const MU_KLEIN="muKlein", MU_RUHE=10*60e3;   // so lange steht pausierte Musik in jedem Fall auf der Übersicht, danach nur, wo in der Zeile Platz ist
const muSvg=(d,kl="")=>`<svg viewBox="0 0 24 24" aria-hidden="true"${kl&&` class="${kl}"`}><path d="${d}"/></svg>`;
const MU_SVG={zurueck:muSvg("M6 5h2.5v14H6zM20 5.5v13L10 12z"),weiter:muSvg("M15.5 5H18v14h-2.5zM4 5.5v13L14 12z"),pause:muSvg("M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"),spielen:muSvg("M8 4.8v14.4L19.5 12z"),
  zufall:muSvg("M10.6 9.2 5.4 4 4 5.4l5.2 5.2zM14.5 4l2 2L4 18.6 5.4 20 18 7.5l2 2V4zm.3 9.4-1.4 1.4 3.1 3.1-2 2.1H20v-5.5l-2 2z"),wieder:muSvg("M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z"),
  ton:muSvg("M4 9.2v5.6h3.6L12.5 19V5L7.6 9.2zM15 8.3v7.4a4.2 4.2 0 0 0 0-7.4zm0-3.7v1.9a5.8 5.8 0 0 1 0 11v1.9a7.7 7.7 0 0 0 0-14.8z","zei"),
  an:muSvg("M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zm-1.4 13.7-3.9-3.9 1.5-1.5 2.4 2.4 5.2-5.2 1.5 1.5z","zei"),
  dazu:muSvg("M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zm0 1.7a7.8 7.8 0 1 1 0 15.6 7.8 7.8 0 0 1 0-15.6zm-.9 3.6v3.3H7.8v1.8h3.3v3.3h1.8v-3.3h3.3v-1.8h-3.3V7.8z","zei")};
const muSetz=(e,h)=>{if(e&&e._html!==h){e.innerHTML=h;e._html=h;}};
const muAttr=(e,o)=>{for(const k in o)if(e.getAttribute(k)!==String(o[k]))e.setAttribute(k,o[k]);};
const muRuhig=()=>matchMedia("(prefers-reduced-motion:reduce)").matches;
const muZeit=ms=>{const s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");};

// Nach jedem neuen Stand und jedem Tipp alles nachziehen
function muAlles(){
  try{
    const z=muLaeuft()?muData.zustand:"aus";if(z!==muZ){muZ=z;muZSeit=Date.now();}
    muAuto();muGrossZeigen();muKasten();
    const k=muKachelHTML(...muKachelPlatz);if(k!==muKachelAlt){muKachelAlt=k;if(uebBereit)fokusZeigen();}
    if(z!=="aus"){muBildHolen(muData.bild);if(muData.naechstes&&(muGross||!HANDY.matches))muBildHolen(muData.naechstes.bild);}
    muBilderSetzen();muUhrStellen();
  }catch(e){console.warn("Musik:",e&&e.message);}
}
// Sekundentakt für Balken und Uhr: nur solange etwas davon zu sehen ist
function muUhrStellen(){
  const an=muLaeuft()&&!document.hidden&&(muGross||(muData.zustand==="spielt"&&muData.dauer>0&&seite==="start"&&!!$("#fokus-kacheln .mu-k")));
  if(an&&!muUhr)muUhr=setInterval(muLauf,1000);else if(!an&&muUhr){clearInterval(muUhr);muUhr=null;}
}
function muLauf(){
  const d=muData;if(!d||d.zustand==="aus"||document.hidden)return;
  const p=muSpul??muPos(), q=d.dauer?(100*p/d.dauer).toFixed(2)+"%":"0%";
  $("#fokus-kacheln .mu-k .bal")?.style.setProperty("--p",q);
  if(!muGross)return;
  const zeit=fmtT(Date.now());if($("#mu-uhr")?.textContent!==zeit){setzT("#mu-uhr",zeit);muInfo();}
  const s=$("#mu-spul");if(!s||!d.dauer)return;
  setzT("#mu-pos",muZeit(p));setzT("#mu-dauer",muZeit(d.dauer));s.style.setProperty("--p",q);
  muAttr(s,{"aria-valuemax":Math.round(d.dauer/1000),"aria-valuenow":Math.round(p/1000),"aria-valuetext":muZeit(p)+" von "+muZeit(d.dauer)});
}
// Oben neben der Uhr: die wichtigste Zeile der Übersicht. Eine amtliche Warnung (orange, rot), die noch nicht quittiert ist, steht davor –
// die Ansicht verdeckt ja Band und Hinweis der Übersicht.
function muInfo(){
  let h="", f=null;
  if(uebBereit){
    try{f=lageJetzt().fokus;}catch{}
    const L=warnListe(Date.now()).offen.filter(x=>x.stufe>1), w=L[0];
    if(w)h=`<b class="${w.stufe>2?"rot":"wa"}">${WARN_SVG}${esc(w.name)} · ${esc(w.k)}${L.length>1?` · +${L.length-1}`:""}</b>${f?`<span>${fett(f.titel)}</span>`:""}`;
    else if(f)h=`<b class="${["wa","rot"].includes(f.kl)?f.kl:""}">${fett(f.titel)}</b>${f.sub?`<span>${fett(f.sub)}</span>`:""}`;
  }
  muSetz($("#mu-info"),h);
}

// ---------- Große Ansicht: auf und zu
// Von selbst auf: nur wenn gerade gespielt wird, dieses Hören hier noch nicht weggetippt wurde, auf dem Tablet/Rechner (ab 700 px), nicht
// nachts und nicht mitten in einer Bedienung (20 s Ruhe, kein Eingabefeld). Von selbst zu: wenn nichts mehr läuft und in der Nachtanzeige
function muAuto(){
  const d=muData, an=muLaeuft();
  if(muGross){if(!an||muNacht())muZu(false);return;}
  if(!an||d.zustand!=="spielt"||!d.seit)return;
  if(Date.now()<muKleinBis)store.set(MU_KLEIN,d.seit);   // gerade auf der Kachel gestartet: bleibt klein
  if(store.get(MU_KLEIN,0)===d.seit)return;
  if(innerWidth<700||isNight()||muNacht()||document.documentElement.classList.contains("nz-offen")||Date.now()-lastTouch<20e3||/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName||""))return;
  muAuf(false);
}
// Takt alle 15 s (Teil „seiten“): pausiert und 2 min nicht bedient – zu; zu und inzwischen Ruhe – auf
function muRuhePruefen(){
  if(!muGross)muAuto();
  else if(muData?.zustand==="pause"&&Date.now()-Math.max(lastTouch,muZSeit)>=120e3)muZu(false);
}
function muAuf(hand){
  const g=$("#mu-g");if(!g||muGross||!muLaeuft()||muNacht())return;
  muGross=true;g.getAnimations().forEach(a=>a.cancel());g.classList.remove("geht");g.hidden=false;
  muGrossZeigen();muBilderSetzen();muUhrStellen();muFlug(true);
  if(hand&&document.activeElement?.closest?.(".mu-k,.mu-jetzt"))g.querySelector(".zu")?.focus({preventScroll:true});   // mit der Tastatur: weiter in der Ansicht
}
// merken=true: von Hand weggetippt – dieses Hören kommt hier nicht von selbst wieder · sofort: ohne Übergang
function muZu(merken,sofort){
  const g=$("#mu-g");if(!g)return;
  if(merken&&muData&&muData.seit)store.set(MU_KLEIN,muData.seit);
  if(!muGross&&!(sofort&&!g.hidden))return;
  const fokus=g.contains(document.activeElement);
  muGross=false;muSpul=muGriff=muZug=null;
  const fertig=()=>{if(muGross)return;g.hidden=true;g.getAnimations().forEach(a=>a.cancel());g.classList.remove("geht");muHimmelLeeren();};
  if(sofort||document.hidden||muNacht()||!muFlug(false))fertig();else{g.classList.add("geht");setTimeout(fertig,340);}
  if(fokus){const k=$("#fokus-kacheln .mu-k .t");if(k&&seite==="start")k.focus({preventScroll:true});else document.activeElement.blur();}
  muUhrStellen();
}
// Übergang: Das Titelbild fliegt von der Kachel an seinen Platz bzw. zurück, der Rest blendet über
function muFlug(hin){
  if(muRuhig()||document.hidden)return false;
  const g=$("#mu-g"), c=$("#mu-cover"), q=[...document.querySelectorAll(".mu-k .mu-c,.mu-jetzt .mu-c")].map(e=>e.getBoundingClientRect()).find(r=>r.width>0&&r.bottom>0&&r.top<innerHeight);
  g.animate({opacity:hin?[0,1]:[1,0]},{duration:hin?450:340,easing:"ease",fill:hin?"none":"forwards"});
  if(c&&q){
    const ruhe={transform:getComputedStyle(c).transform}, r=c.getBoundingClientRect(), dort={transform:`translate(${q.left+q.width/2-r.left-r.width/2}px,${q.top+q.height/2-r.top-r.height/2}px) scale(${q.width/c.offsetWidth})`};
    c.animate(hin?[dort,ruhe]:[ruhe,dort],{duration:hin?620:340,easing:"cubic-bezier(.22,.9,.28,1)"});
  }
  return true;
}
function muGrossZeigen(){
  const g=$("#mu-g");if(!g||!muGross)return;
  if(!muLaeuft()){muZu(false);return;}
  const d=muData, sp=d.zustand==="spielt", musik=d.art==="musik";
  g.classList.toggle("pause",!sp);g.classList.toggle("blass",d.blass===true);
  setzT("#mu-titel",d.titel);
  const von=d.von===d.titel?"":d.von, album=[d.titel,d.von].includes(d.album)?"":d.album;
  muSetz($("#mu-von"),[von&&`<b>${esc(von)}</b>`,esc(album)].filter(Boolean).join(" · "));
  if(musik)konzertLaden();
  const ko=musik?konzertText(d.von):"", l=$("#mu-live");setzT("#mu-live span",ko);if(l&&l.hidden!==!ko)l.hidden=!ko;
  // Balken: nur, was eine Länge hat; verschieben, was Sonos verschieben lässt
  const la=$("#mu-lauf");if(la&&la.hidden!==!d.dauer)la.hidden=!d.dauer;
  const s=$("#mu-spul");if(s){s.classList.toggle("fest",!d.kann.spulen);s.tabIndex=d.kann.spulen?0:-1;}
  // Tasten: immer an derselben Stelle; was gerade nicht geht, ist blass
  const kn=$("#mu-kn");
  if(kn){
    if(!kn.firstChild)kn.innerHTML=[["zufall","k","Zufällige Reihenfolge"],["zurueck","","Voriger Titel"],["pp","mu-pp",""],["weiter","","Nächster Titel"],["wieder","k",""]]
      .map(([w,k,t])=>`<button type="button" data-mu="${w}" class="${k}" aria-label="${t}">${MU_SVG[w]||""}</button>`).join("");
    const [zu,vor,pp,wei,wi]=kn.children;
    for(const [b,geht,paar] of [[zu,d.kann.zufall,d.kann.wieder],[vor,d.kann.zurueck,d.kann.weiter],[pp,!sp||d.kann.pause,true],[wei,d.kann.weiter,d.kann.zurueck],[wi,d.kann.wieder,d.kann.zufall]]){b.disabled=!geht;b.hidden=!geht&&!paar;}
    zu.classList.toggle("an",d.zufall);muAttr(zu,{"aria-pressed":d.zufall});
    wi.classList.toggle("an",d.wieder!=="aus");muAttr(wi,{"aria-pressed":d.wieder!=="aus","aria-label":"Wiederholen: "+{aus:"aus",alle:"alle Titel",eins:"dieser Titel"}[d.wieder]});
    muSetz(wi,MU_SVG.wieder+(d.wieder==="eins"?"<i>1</i>":""));
    muSetz(pp,sp?MU_SVG.pause:MU_SVG.spielen);muAttr(pp,{"aria-label":sp?"Pause":"Weiter spielen"});
  }
  const n=d.naechstes;muSetz($("#mu-next"),n?`Als Nächstes: <b>${esc(n.titel)}</b>${n.von?`<span> · ${esc(n.von)}</span>`:""}`:"");
  muRaeume($("#mu-raeume"));muInfo();muLauf();muHimmelMalen();
}

// ---------- Titelbilder: vom Dienst (mit Passwort) holen und als data:-Adresse einsetzen – die Seite lädt nichts von fremden Adressen.
// Auch das des nächsten Titels ist schon da. Je Bild: {url, f: Farben für Himmel und Kachel, da}; ohne Bild bleibt der Platzhalter
async function muBildHolen(h){
  const alt=h&&muBilder.get(h), jetzt=muData?.bild===h;
  if(!h||!muBereit()||(alt&&(alt.url||!alt.da||alt.jetzt||!jetzt)))return;   // ein zweiter Versuch nur, wenn es beim Vorausladen nicht klappte
  const e={url:"",f:null,da:false,jetzt};muBilder.delete(h);muBilder.set(h,e);
  try{
    const r=await fetchT(muUrl+"/bild?h="+h,{headers:{"X-Castle-Pass":store.get(LICHT_KEY,""),"X-Castle-Geraet":GERAET}},15000);
    const b=r.ok?await r.blob():null;
    if(b&&/^image\/(jpeg|png|webp|gif)$/.test(b.type)&&b.size>0&&b.size<=2.1e6){
      const url=await new Promise((ok,nein)=>{const f=new FileReader();f.onload=()=>ok(String(f.result));f.onerror=()=>nein(new Error("Bild"));f.readAsDataURL(b);});
      const i=new Image();i.src=url;await i.decode();
      e.url=url;e.f=window.MuHimmel?.farbenAus(i)||null;
    }
  }catch{}
  if(abgemeldet)return;
  e.da=true;
  for(const k of [...muBilder.keys()].slice(0,-6))if(k!==muData?.bild&&k!==muData?.naechstes?.bild)muBilder.delete(k);   // die letzten sechs genügen
  if(muLaeuft()&&muData.bild===h)muAlles();
}
function muBilderSetzen(){
  const d=muLaeuft()?muData:null, b=d&&muBilder.get(d.bild), u=b?.url||"";
  document.querySelectorAll("img[data-mu-bild]").forEach(i=>{if((i.getAttribute("src")||"")!==u){if(u)i.src=u;else i.removeAttribute("src");}});
  // groß: zwei Bilder übereinander, das neue blendet über das alte
  const c=$("#mu-cover");if(!c||!d)return;
  c.classList.toggle("laedt",!!d.bild&&!b?.da);
  if((d.bild&&!b?.da)||c._u===u)return;   // solange das neue lädt, bleibt das alte (blass) stehen
  c._u=u;
  const [x,y]=c.querySelectorAll("img"), neu=x.classList.contains("da")?y:x, alt=neu===x?y:x;
  clearTimeout(c._t);
  if(!u){x.classList.remove("da");y.classList.remove("da");return;}
  neu.src=u;neu.style.zIndex=1;alt.style.zIndex=0;
  const zeig=()=>{if(c._u===u){neu.classList.add("da");c._t=setTimeout(()=>alt.classList.remove("da"),950);}};
  neu.decode().then(zeig,zeig);
}

// ---------- Himmel: js/musikhimmel.js malt ihn auf eine von zwei Leinwänden, sie blenden über. Neu nur, wenn sich Farben oder Maße ändern – und
// einen Augenblick später: Erst reagiert die Taste, und bei schnellen Tipps zählt nur der letzte
async function muHimmelMalen(){
  const H=window.MuHimmel, hi=$("#mu-hi");if(!H||!hi||!muGross||!muLaeuft())return;
  const sp=muData.zustand==="spielt", b=sp&&muData.bild?muBilder.get(muData.bild):null, n=++muHi.n;
  if(sp&&muData.bild&&!b?.da&&muHi.key)return;   // das Titelbild lädt noch: der Himmel bleibt solange
  const B=await H.bilder();if(muHi.key)await new Promise(r=>setTimeout(r,180));
  if(n!==muHi.n||!muGross||!muLaeuft())return;
  const f=b?.f||H.NACHT, breite=hi.clientWidth, hoehe=hi.clientHeight, k=Math.min(devicePixelRatio||1,2), r=$("#mu-raeume"), u=r&&!r.hidden?r:$("#mu-g .mu-mitte");
  if(!breite||!hoehe||!u)return;
  // Türme so groß, wie unter den Räumen Platz ist (Rechenweg wie js/app/uebersicht.js panoPassen)
  const frei=hoehe-u.offsetTop-u.offsetHeight-10, hdy=breite<700, zw=(v,a,c)=>Math.round(50*Math.max(a,Math.min(c,v)))/50;
  const kirche=hdy?zw(frei/232,.5,.74):zw(frei/238,.5,1.16), turm=hdy?zw((frei-95)/179+.1,.5,.72):zw((frei-65)/179,.5,1.16);
  const key=[b?.f?muData.bild:"",breite,hoehe,k,turm,kirche].join();if(key===muHi.key)return;
  const c=hi.querySelectorAll("canvas"), neu=c[1-muHi.oben], alt=c[muHi.oben], erst=!muHi.key;
  muHi.key=key;muHi.oben=1-muHi.oben;clearTimeout(muHi.t);
  neu.classList.remove("da");   // falls sie gerade noch verschwand
  H.malen(neu,f,{bilder:B,breite,hoehe,k,turm,kirche,sonne:hdy?.5:.6});
  hi.style.setProperty("--st-r",kirche);$("#mu-g").style.setProperty("--licht",b?.f?H.akzent(f):"#dfe6f5");
  if(!hi.querySelector("svg")){const z=document.querySelector("#pano .ki svg");if(z)hi.append(z.cloneNode(true));}   // Zeiger der Turmuhren (app/grund.js turmUhren stellt beide)
  neu.style.zIndex=1;alt.style.zIndex=0;neu.style.transitionDuration=erst?".5s":"";
  void neu.offsetWidth;neu.classList.add("da");
  muHi.t=setTimeout(()=>{alt.classList.remove("da");alt.width=alt.height=0;},2300);   // gibt den Speicher frei
}
function muHimmelLeeren(){
  clearTimeout(muHi.t);muHi.key="";muHi.n++;
  for(const c of document.querySelectorAll("#mu-hi canvas")){c.classList.remove("da");c.width=c.height=0;}
}

// ---------- Räume: in der großen Ansicht und im Kasten auf „Freizeit“ dieselbe Leiste. Antippen nimmt einen Raum dazu oder weg, Wischen macht ihn
// lauter oder leiser; vorn die Lautstärke aller zusammen mit − und +
function muRaeume(box){
  const d=muData;if(!box||!d)return;
  const laut=muLaeuft()&&d.kann.laut, L=d.raeume.length>1?d.raeume:[], leer=!laut&&!L.length;
  if(box.hidden!==leer)box.hidden=leer;
  const bau=JSON.stringify([laut,L.map(r=>[r.id,r.name,!r.dabei&&r.lage==="spielt"])]);
  if(box._bau!==bau){
    box._bau=bau;
    box.innerHTML=(laut?`<div class="mu-rm alle" data-r="" role="group" aria-label="Lautstärke"><button type="button" class="s" data-mu="leiser" aria-label="Leiser">−</button><span class="h">${MU_SVG.ton}<span class="n">Lautstärke</span><span class="z"></span></span><button type="button" class="s" data-mu="lauter" aria-label="Lauter">+</button></div>`:"")
      +L.map(r=>`<div class="mu-rm" data-r="${esc(r.id)}"><button type="button" class="h" data-mu="raum"><span class="sy"></span><span class="n">${esc(r.name)}</span><span class="z"></span></button>${!r.dabei&&r.lage==="spielt"?`<button type="button" class="s" data-mu="ziel" aria-label="${esc(r.name)}: zeigen, was dort läuft">♪</button>`:""}</div>`).join("");
  }
  for(const e of box.children){
    const alle=!e.dataset.r, r=alle?d:L.find(x=>x.id===e.dataset.r);if(!r)continue;
    const dabei=alle||r.dabei, zahl=(dabei||e.classList.contains("zieht"))&&r.laut!==null;
    e.classList.toggle("aus",!dabei);e.classList.toggle("fern",r.lage==="weg");
    e.style.setProperty("--v",zahl&&!r.stumm?(100*muFuell(r.laut)).toFixed(1)+"%":"0%");
    const z=e.querySelector(".z"), t=zahl?r.stumm?"stumm":String(r.laut):r.lage==="tv"?"TV":"";if(z.textContent!==t)z.textContent=t;
    if(alle)continue;
    muSetz(e.querySelector(".sy"),r.dabei?MU_SVG.an:MU_SVG.dazu);
    const h=e.querySelector(".h");muAttr(h,{"aria-pressed":r.dabei,"aria-label":r.name+(r.lage==="weg"?", nicht erreichbar":dabei&&r.laut!==null?", Lautstärke "+(r.stumm?"stumm":r.laut):"")});
  }
}
const muRaeumeAlle=()=>{if(muGross)muRaeume($("#mu-raeume"));muRaeume($("#mu-box .mu-raeume"));};
// Wischen: ab dem jetzigen Wert, springt nie; halbes Tempo, und leise Werte bekommen mehr Weg – so lässt sich auch zwischen 10 und 30 fein einstellen
const muFuell=v=>(v/100)**.6, muWisch=f=>Math.round(100*Math.max(0,Math.min(1,f))**(1/.6));
document.addEventListener("pointerdown",e=>{
  const el=e.target.closest?.(".mu-rm");if(!el||e.button||!muData||muBelegt(muGriff)&&muGriff.el.isConnected)return;
  const id=el.dataset.r, r=muLautVon(id);
  if(r)muGriff={el,id,p:e.pointerId,x:e.clientX,b:el.offsetWidth,v:r.laut,w:r.laut,alt:muLautStand(),t:Date.now()};
});
document.addEventListener("pointermove",e=>{
  const g=muGriff;if(!g||e.pointerId!==g.p)return;
  const dx=e.clientX-g.x;
  if(muZug!==g){if(Math.abs(dx)<7)return;muZug=g;try{g.el.setPointerCapture(g.p);}catch{}g.el.classList.add("zieht");}
  g.t=Date.now();
  const v=Math.max(muLautUnten(g.id,g.v),muWisch(muFuell(g.v)+dx/Math.max(g.b,230)/1.9));
  if(v!==g.w){g.w=v;muLautAuf(g.id,v,g.alt);muRaeumeAlle();}
});
function muLos(e){
  const g=muGriff;if(!g||e.pointerId!==g.p)return;
  muGriff=null;if(muZug!==g)return;
  muZug=null;muZugEnde=Date.now();g.el.classList.remove("zieht");
  const r=muData?.raeume.find(x=>x.id===g.id);
  if(e.type==="pointerup"&&r&&!r.dabei&&g.w>g.v&&["aus","pause"].includes(r.lage))muRaum(g.id,true);   // ein stiller Raum, lauter gewischt: spielt mit
  muUebernehmen();muAlles();
}
document.addEventListener("pointerup",muLos);document.addEventListener("pointercancel",muLos);
// Stelle im Titel: ziehen oder antippen, beim Loslassen springt die Musik
function muSpulZu(e){const r=$("#mu-spul").getBoundingClientRect();muZug.t=Date.now();muSpul=Math.round(muData.dauer*Math.max(0,Math.min(.995,(e.clientX-r.left)/r.width)));muLauf();}
binde("#mu-spul","pointerdown",e=>{
  if(e.button||muBelegt(muZug)||!muLaeuft()||!muData.kann.spulen||!muData.dauer)return;
  try{e.currentTarget.setPointerCapture(e.pointerId);}catch{}
  muZug={spul:e.pointerId};muSpulZu(e);
});
binde("#mu-spul","pointermove",e=>{if(muZug&&muZug.spul===e.pointerId)muSpulZu(e);});
for(const art of ["pointerup","pointercancel"])binde("#mu-spul",art,e=>{
  if(!muZug||muZug.spul!==e.pointerId)return;
  const p=muSpul;muZug=muSpul=null;
  if(art==="pointerup"&&p!==null)muSpulen(p);else muUebernehmen();
  muLauf();
});

// ---------- Kachel auf der Übersicht: ein Tipp aufs Titelbild hält an bzw. spielt weiter, daneben geht die große Ansicht auf. n: andere Kacheln in
// der Zeile, s4: Leiste der S4-Fahrten da. Länger als 10 min pausiert bleibt sie nur, wo sie keine neue Zeile braucht
function muKachelHTML(n=0,s4=false){
  muKachelPlatz=[n,s4];
  if(!muLaeuft())return "";
  const d=muData, sp=d.zustand==="spielt", f=muBilder.get(d.bild)?.f, H=window.MuHimmel;
  if(!sp&&d.zuletzt&&muJetzt()-d.zuletzt>MU_RUHE&&(HANDY.matches||!(n===2||(n===0&&s4)||(n===1&&!s4))))return "";
  const geht=!sp||d.kann.pause, [a,b]=f&&H?H.kachel(f):["#2c3358","#1b2140"];
  return `<div class="kachel mu-k${sp?"":" still"}${d.blass?" blass":""}" style="--mu-a:${a};--mu-b:${b};--mu-l:${f&&H?H.akzent(f):"#dfe6f5"}">`
    +`<button type="button" class="mu-c" data-mu="${geht?"pp":"auf"}" aria-label="${geht?sp?"Pause":"Weiter spielen":"Musik groß zeigen"}"><img data-mu-bild alt="">${geht?`<span class="pp">${sp?MU_SVG.pause:MU_SVG.spielen}</span>`:""}</button>`
    +`<a class="t" href="#start" data-mu="auf" role="button" aria-label="Musik groß zeigen: ${esc(d.titel)}${d.von?" – "+esc(d.von):""}"><b>${esc(d.titel)}</b>${d.von&&d.von!==d.titel?`<em>${esc(d.von)}</em>`:""}</a>${d.dauer?'<span class="bal"></span>':""}</div>`;
}
// Die Übersicht hat ihre Kacheln neu gesetzt (app/uebersicht.js fokusZeigen): unverändert kommt die alte Kachel wieder hinein, sonst flackerte das Bild
function muKachelDa(alt){
  const neu=$("#fokus-kacheln .mu-k");
  if(neu){if(alt&&alt._sig===muKachelAlt)neu.replaceWith(alt);else{neu._sig=muKachelAlt=muKachelHTML(...muKachelPlatz);muBilderSetzen();}muLauf();}
  muUhrStellen();
}

// ---------- Kasten auf „Freizeit“: Verbinden (einmalig, nicht im Besuchsmodus), sonst was gerade läuft und die Räume
function muMsg(h){const m=$("#mu-msg");if(!m)return;m.hidden=!h;m.innerHTML=h||"";}
function muKasten(){
  const box=$("#musik"), l=$("#mu-box");if(!box||!l)return;
  const d=muData, an=muBereit()&&!!d&&(d.verbunden||!besuch);
  if(box.hidden!==!an)box.hidden=!an;
  if(!an){muSetz(l,"");muMsg("");return;}
  if(!d.verbunden){
    muSetz(l,d.eingerichtet
      ?`<p class="muted">${d.verloren?"Die Freigabe bei Sonos gilt nicht mehr – bitte neu verbinden.":"Zeigt auf dem Tablet groß an, was über Sonos läuft."}</p><button type="button" class="mu-b" data-mu="verbinden">Mit Sonos verbinden</button>`
      :'<p class="muted">Noch nicht eingerichtet: Es fehlen die beiden Sonos-Schlüssel (siehe README, „Musik“).</p>');
    return;
  }
  muSetz(l,'<div class="mu-lz"></div><div class="mu-raeume"></div>'+(besuch?"":'<div class="mu-fz"><span></span><button type="button" class="mu-b leise" data-mu="trennen">Trennen</button></div>'));
  muSetz(l.firstChild,muLaeuft()
    ?`<button type="button" class="mu-jetzt" data-mu="auf" aria-label="Musik groß zeigen"><span class="mu-c"><img data-mu-bild alt=""></span><span class="t"><b>${esc(d.titel)}</b><small>${esc([d.von,d.zustand==="pause"?"pausiert":""].filter(Boolean).join(" · "))}</small></span></button>`
    :'<p class="muted">Gerade läuft nichts.</p>');
  muRaeume(l.children[1]);
  const f=l.querySelector(".mu-fz span");if(f){const t="Sonos verbunden"+(d.live?" · meldet Änderungen sofort":"");if(f.textContent!==t)f.textContent=t;}
}

// Gerät abgemeldet: nichts von der Musik bleibt auf der Seite
function muAnsichtLeeren(){
  muZu(false,true);muBilder.clear();
  const c=$("#mu-cover");if(c){c._u="";for(const i of c.querySelectorAll("img")){i.removeAttribute("src");i.classList.remove("da");}}
  for(const id of ["mu-raeume","mu-next","mu-info","mu-von"]){const e=document.getElementById(id);if(e){e.textContent="";e._html=e._bau="";}}
  setzT("#mu-titel","");setzT("#mu-live span","");
}

// ---------- Tippen und Tasten
document.addEventListener("click",e=>{
  const t=e.target.closest?.("[data-mu]");
  if(t){
    if(Date.now()-muZugEnde<400&&t.closest(".mu-rm"))return;   // das Ende eines Wischens ist kein Tipp
    const w=t.dataset.mu, id=t.closest("[data-r]")?.dataset.r||"";
    if(w==="auf"){e.preventDefault();muAuf(true);}
    else if(w==="zu")muZu(true);
    else if(w==="verbinden")muVerbinden();
    else if(w==="trennen")muTrennen();
    else if(w==="raum")muRaum(id);
    else if(w==="ziel")muZiel(id);
    else{if(w==="pp"&&!muGross&&muData?.zustand==="pause")muKleinBis=Date.now()+30e3;muBefehl(w);}
    return;
  }
  if(muGross&&e.target.closest?.("#mu-g")&&!e.target.closest(".mu-steuer,.mu-raeume"))muZu(true);   // Himmel, Bild oder Titel getippt: klein
});
addEventListener("keydown",e=>{
  if(e.key==="Escape"){if(muGross)muZu(true);return;}
  const d={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[e.key], t=d&&e.target.closest?.(".mu-rm,#mu-spul");if(!t)return;
  e.preventDefault();
  if(t.id==="mu-spul"){if(muLaeuft())muSpulen(Math.max(0,Math.min(muData.dauer*.995,muPos()+d*10e3)));}else muLauter(t.dataset.r,d*2);
});
let muGr=null;addEventListener("resize",()=>{clearTimeout(muGr);muGr=setTimeout(muHimmelMalen,200);});
