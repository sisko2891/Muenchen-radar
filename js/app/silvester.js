// ---------- js/app.js, Teil „silvester“: Silvesternacht – Feuerwerk (js/feuerwerk.js) auf der Bühne und hinter der Übersicht ----------
/* Jedes Jahr vom 31.12., 17:00 bis 1.1., 7:20 Uhr:
   - Bühne: das Panorama über den ganzen Schirm mit Feuerwerk, dazu Uhr, Wetter, nächste S4 und nächster Dienst. Sie ist in dieser Nacht die
     Ruheansicht und ersetzt auch die schwarze Nachtanzeige, deren Elemente sie benutzt (#night, updateNight in app/wand.js): Sie kommt,
     sobald 2 min niemand bedient (rund um Mitternacht nach 20 s). Antippen zündet eine Rakete, ein Tipp auf die Uhr zeigt die normale Ansicht,
     dort bringt ein Tipp auf die Uhr sie sofort zurück; steht ein Dienst an, macht sie von selbst Platz.
   - Übersicht: dasselbe Feuerwerk klein im freien Himmel unter den Kästen, auch hier zündet ein Tipp in den Himmel. Andere Seiten: keins.
   - Zur vollen Stunde grüßt ein Salut den Ort, an dem gerade das neue Jahr beginnt; oben steht, welcher als Nächstes dran ist.
   Ohne WebGL, bei „weniger Bewegung“ oder nach „Ausschalten“ (gilt auf diesem Gerät für diese Nacht; ein Tipp in den Himmel der Übersicht
   bietet „Einschalten“ an) bleibt alles wie sonst.
   Vorschau an jedem Tag: Adresse mit ?silvester (kurz vor Mitternacht) bzw. ?silvester=21 (kurz vor 21 Uhr) – danach zeigt sich die normale Seite. */
let svBuehne=false, svVorschau=null, svUhr=null, svImBild=false;   // Bühne steht · Vorschau: {versatz} in ms · Zeitgeber des Textes · Handy: Panorama gerade zu sehen
try{svBuehne=sessionStorage.getItem("svBuehne")==="1";}catch{}     // nach dem Neuladen (nachts um 3:30, neue Fassung) gleich wieder da
const svJetzt=()=>Date.now()+(svVorschau?svVorschau.versatz:0);
const svKann=()=>!!window.feuerwerk&&feuerwerk.fenster(svJetzt())&&feuerwerk.geht, svAus=()=>!svVorschau&&store.get("svAus",0)===feuerwerk.jahr(svJetzt());
const svLaeuft=()=>svKann()&&!svAus();
// Soll die Bühne gerade stehen? (gefragt von updateNight: alle 10 s und nach jedem Tipp auf die Uhr)
function svSoll(){
  if(!svLaeuft())return false;
  if(svVorschau)return true;
  if(dienstBald())return false;
  const u=feuerwerk.seit(svJetzt()), ruhe=Date.now()-lastTouch;
  if(u>-90e3&&u<feuerwerk.SALUT(0)&&ruhe>20e3&&!inArbeit())return true;
  return Date.now()>wakeUntil&&(svBuehne||isNight()||!inBedienung());
}
// Bühne auf- bzw. abbauen; false, wenn das Feuerwerk hier nicht geht (dann gilt die normale Nachtanzeige)
function svStellen(an){
  const R=document.documentElement, neu=an!==R.classList.contains("fest");
  if(an){
    if(neu&&seite!=="start")zeige("start");
    R.classList.add("fest");
    if(!feuerwerk.an($("#pano"),{gross:true,zeit:svJetzt})){an=false;svEnde();}
  }
  R.classList.toggle("fest",an);svBuehne=an;$("#sv").hidden=!an;$("#night").classList.toggle("spaet",an&&isNight()&&feuerwerk.seit(svJetzt())>2*3600e3);
  try{if(an)sessionStorage.setItem("svBuehne","1");else sessionStorage.removeItem("svBuehne");}catch{}
  if(an)svZeigen();else{clearTimeout(svUhr);svUhr=null;svUebersicht();}
  return an;
}
// Übersicht: Feuerwerk im freien Himmel über der Stadt – unter dem letzten Kasten, sofern dort Platz ist; Handy: im Panorama am Ende der Seite
function svUebersicht(){
  if(!window.feuerwerk||svBuehne)return;
  if(!svLaeuft())return feuerwerk.aus();
  let oben=null;
  if(seite==="start"&&!offen("night")){
    if(HANDY.matches)oben=svImBild?0:null;
    else{const u=Math.max(0,...[...document.querySelectorAll(".mitte>*,.rechts>:not(.zuhause),.zuhause>*")].map(e=>e.getBoundingClientRect()).filter(r=>r.height).map(r=>r.bottom));if($("#pano").getBoundingClientRect().bottom-95-u>=85)oben=u;}
  }
  if(oben==null)feuerwerk.ruhen();else feuerwerk.an($("#pano"),{oben,zeit:svJetzt});
}
if(window.IntersectionObserver&&$("#pano"))new IntersectionObserver(l=>{svImBild=l[l.length-1].isIntersecting;if(HANDY.matches&&svLaeuft())svUebersicht();}).observe($("#pano"));

/* ---------- Was oben steht ---------- */
// l: Zeile darüber · h: Überschrift · s: Zeile darunter · zahl: groß im Himmel (die letzten zehn Sekunden, dann das neue Jahr) · bis: ms bis zum nächsten Wechsel
function svText(t){
  const STD=3600e3, MIN=60e3, u=feuerwerk.seit(t), jahr=feuerwerk.jahr(t), O=feuerwerk.ORTE;
  if(u>=0&&u<STD/2)return {l:String(jahr),h:"Frohes neues Jahr",s:"",zahl:u<7e3?jahr:0,bis:(u<7e3?7e3:STD/2)-u};
  const da=O.find(o=>o[0]&&u>=o[0]*STD&&u<o[0]*STD+90e3);
  if(da)return {l:"Jetzt",h:`Frohes neues Jahr, <b>${da[1]}</b>`,s:`dort beginnt gerade ${jahr}`,zahl:0,bis:da[0]*STD+90e3-u};
  const i=O.findIndex(o=>u<o[0]*STD);
  if(i<0)return {l:String(jahr),h:"Frohes neues Jahr",s:"",zahl:0,bis:MIN};
  const rest=O[i][0]*STD-u, s=Math.ceil(rest/1e3), m=Math.ceil(rest/MIN), danach=O.slice(i+1,i+4).map(o=>o[1]).join(", ");
  return {l:"Als Nächstes",h:`${O[i][1]}: ${jahr} in <b>${s<=60?s+" s":m+" min"}</b>`,s:danach?"danach "+danach:"",zahl:!O[i][0]&&s<=10?s:0,bis:s<=60?rest-(s-1)*1e3:rest-(m-1)*MIN};
}
function svZeigen(){
  clearTimeout(svUhr);svUhr=null;if(!svBuehne)return;
  const t=svJetzt(), x=svText(t), h=$("#sv-h"), z=$("#sv-z");
  setzT("#nt-clock",fmtT(t));setzT("#nt-date",F_LANG.format(t));setzT("#sv-l",x.l);setzT("#sv-s",x.s);if(h._h!==x.h)h.innerHTML=h._h=x.h;
  if(svVorschau)turmUhren(turmUhren.vor=fmtT(t));
  z.hidden=!x.zahl;if(x.zahl&&z.textContent!==String(x.zahl)){z.textContent=x.zahl;z.className="sv-z";void z.offsetWidth;z.className="sv-z "+(x.zahl>10?"jahr":"an");}   // jede Ziffer blendet neu ein
  svUhr=setTimeout(svZeigen,Math.min(x.bis,60e3-t%60e3)+15);
}

/* ---------- Antippen ---------- */
// Bühne: überall außer auf Uhr und Zeilen darunter – beim Aufsetzen des Fingers, mehrere Finger zünden mehrere Raketen
binde("#night","pointerdown",e=>{if(svBuehne&&!e.target.closest(".nt"))feuerwerk.zuenden(e.clientX,e.clientY);});
// Übersicht: nur dort, wo nichts anderes liegt (Flächen zwischen und unter den Kästen); ausgeschaltet: anbieten, es wieder einzuschalten.
// „pointerup“ statt „click“: Safari meldet auf solchen Flächen keinen Klick – und wer dort zu blättern anfängt, löst nichts aus
document.addEventListener("pointerup",e=>{
  if(svBuehne||seite!=="start"||!svKann()||!e.target.matches?.("html,body,.app,.haupt,.seite,.s-start,.mitte,.rechts"))return;
  if(svAus())toast("Das Feuerwerk ist für heute Nacht aus",()=>{store.set("svAus",0);updateNight();},"Einschalten");else feuerwerk.zuenden(e.clientX,e.clientY);
});
// Uhr der Übersicht: sofort zurück auf die Bühne, auch nach „Ausschalten“
binde("#clock","click",()=>{
  if(svBuehne||!svKann())return;
  if(dienstBald())return toast("Kurz vor dem Dienst bleibt die normale Ansicht");
  store.set("svAus",0);$("#toast").hidden=true;wakeUntil=0;svBuehne=true;updateNight();
});
// Tipp auf #night (app/wand.js): true = die Bühne bleibt stehen (in den Himmel getippt)
function svTipp(e){
  if(!svBuehne)return false;
  if(!e.target.closest(".nt"))return true;
  if(svVorschau)svEnde();
  else toast("Zurück zum Feuerwerk: Uhr antippen",()=>{store.set("svAus",feuerwerk.jahr(svJetzt()));updateNight();
    toast("Feuerwerk ist für heute Nacht aus",()=>{store.set("svAus",0);updateNight();});},"Ausschalten");
  return false;
}

// Handy: Wer die Seite wieder nach vorn holt, will meist etwas nachsehen – dann zuerst die normale Ansicht (zur Zeit der Nachtanzeige wie sonst diese)
document.addEventListener("visibilitychange",()=>{if(document.hidden||!HANDY.matches||svVorschau||!svLaeuft()||isNight())return;lastTouch=Date.now();if(svBuehne){svBuehne=false;updateNight();}});

/* ---------- Vorschau (?silvester) ---------- */
function svEnde(){
  if(!svVorschau)return;svVorschau=null;turmUhren.vor=null;window.himmelVorschau="";themaSetzen();tick();setTimeout(updateNight,0);
  if(!feuerwerk.geht)setTimeout(()=>toast("Kein Feuerwerk: Dieser Browser kann es nicht zeichnen"),2e3);
}
(()=>{
  const m=/^\?silvester(?:=(\d{1,2}))?$/.exec(location.search);if(!m||!window.feuerwerk)return;
  history.replaceState(null,"",location.pathname+location.hash);   // Neuladen zeigt wieder die normale Seite
  const n=new Date(), std=m[1]==null?0:+m[1]>=12?+m[1]-24:+m[1], vor=std||m[1]!=null?20e3:75e3;
  const ziel=Date.UTC(n.getUTCFullYear()+(n.getUTCMonth()||n.getUTCDate()>1?1:0),0,1)+(std-1)*3600e3-vor;
  if(!feuerwerk.fenster(ziel))return;
  if(!feuerwerk.geht)return void setTimeout(()=>toast("Kein Feuerwerk: Auf diesem Gerät ist „Bewegung reduzieren“ eingeschaltet"),2e3);
  svVorschau={versatz:ziel-Date.now()};window.himmelVorschau="nacht";themaSetzen();
  setTimeout(svEnde,vor+feuerwerk.SALUT(std)+5e3);
})();
