// ---------- js/app.js, Teil „musik“: Musik (Sonos über den eigenen Dienst) – Stand, Verbindung und Befehle ----------
/* ---------- Musik (Sonos): Stand, Verbindung, Befehle – was man davon sieht, zeichnet der Teil „musikansicht“ ----------
   Eigener Dienst (musik/, mit dem Licht-Passwort) meldet, was gerade über Sonos läuft. Die Seite hält eine Verbindung zu ihm
   (muWs…): Ändert sich etwas, schickt er den neuen Stand sofort. Meldet Sonos Änderungen von selbst („live“, README „Musik“,
   Schritt 5), fragt die Seite nur noch selten nach, sonst alle paar Sekunden (muTakt).
   Jeder Tipp zählt: Die Anzeige ändert sich sofort, die Befehle gehen nacheinander hinaus (muTu), Gleiches gebündelt. Solange
   einer unterwegs ist oder ein Finger wischt, wartet ein neuer Stand (muNimm) – sonst spränge die Anzeige kurz zurück. */
var muUrl=null, muData=null, muEmpfang=0, muLaedt=false, muFehl=0, muTimer=null, muUm=0, muVerbPoll=null,   // Stand und Abfragetakt
  muNeu=null, muStand=0, muQ=[], muWeg=null, muZug=null, muEigen=0, muErw=null, muReihe=null,               // Befehle: wartend, unterwegs, Finger
  muWs=null, muWsT=null, muWsP=null, muWsN=0, muWsGut=0, muGefragt=0, muTaub=0, muTaubBis=0;        // Verbindung
const MU_SCHRITT=3, MU_HOCH=20, MU_TITEL=10;   // Lautstärke je Tipp · so viel hebt ein Befehl höchstens an · so viele Titel springt einer höchstens (wie im Dienst)
const MU_RUHE=10*60e3;   // so lange nach dem letzten Ton gilt Musik als „pausiert“, auch ohne Antwort des Dienstes; danach läuft nichts mehr (wie im Dienst)
const muText=(v,max=160)=>typeof v==="string"?v.slice(0,max):"";
const muWert=v=>Number.isFinite(v)?Math.max(0,Math.min(100,Math.round(v))):null;
// Antwort des Dienstes prüfen und auf das Nötige kürzen; alles Unerwartete gilt als Störung
function muGut(d){
  if(!d||typeof d!=="object"||typeof d.verbunden!=="boolean")throw new Error("unerwartete Antwort");
  if(!d.verbunden)return {verbunden:false,eingerichtet:d.eingerichtet===true,verloren:d.verloren===true,zustand:"aus",raeume:[]};
  const zahl=v=>Number.isFinite(v)&&v>=0?v:0, bild=v=>/^[0-9a-f]{16}$/.test(v||"")?v:"";
  const um={verbunden:true,jetzt:zahl(d.jetzt),live:d.live===true,alt:d.alt===true,
    raeume:(Array.isArray(d.raeume)?d.raeume:[]).filter(r=>r&&typeof r.id==="string"&&r.id&&r.id.length<=200).slice(0,16)
      .map(r=>({id:r.id,name:muText(r.name,60)||"Raum",dabei:r.dabei===true,lage:["spielt","pause","tv","aus"].includes(r.lage)?r.lage:"weg",laut:muWert(r.laut),stumm:r.stumm===true}))};
  if(!["spielt","pause"].includes(d.zustand))return {...um,zustand:"aus"};
  const k=d.kann&&typeof d.kann==="object"?d.kann:{}, n=d.naechstes&&typeof d.naechstes==="object"?d.naechstes:null;
  return {...um,zustand:d.zustand,seit:zahl(d.seit),zuletzt:zahl(d.zuletzt),raum:muText(d.raum,60),art:["musik","radio","eingang"].includes(d.art)?d.art:"musik",
    titel:muText(d.titel)||"Musik",von:muText(d.von),album:muText(d.album),dauer:zahl(d.dauer),pos:zahl(d.pos),posZeit:zahl(d.posZeit),
    laut:muWert(d.laut),stumm:d.stumm===true,
    kann:{pause:k.pause!==false,weiter:k.weiter===true,zurueck:k.zurueck===true,laut:k.laut===true&&Number.isFinite(d.laut),spulen:k.spulen===true,zufall:k.zufall===true,wieder:k.wieder===true},
    zufall:d.zufall===true,wieder:["alle","eins"].includes(d.wieder)?d.wieder:"aus",
    bild:bild(d.bild),naechstes:n&&muText(n.titel)?{titel:muText(n.titel),von:muText(n.von),bild:bild(n.bild)}:null};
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
const muLaeuft=()=>muBereit()&&!!muData&&muData.verbunden&&(muData.zustand==="spielt"||(muData.zustand==="pause"&&muJetzt()-muData.zuletzt<MU_RUHE));
const muNacht=()=>{const n=$("#night");return !!n&&!n.hidden;};
const muFehlerText=e=>[409,503].includes(e.status)&&e.message?e.message:"Das hat gerade nicht geklappt";
const muKurz=d=>[d?.zustand,d?.titel||"",d?.von||""].join("|");
// Zeit des Dienstes jetzt · Stelle im Titel jetzt: Stand des Dienstes + seither vergangene Zeit (nur beim Spielen)
const muJetzt=()=>muData.jetzt+Date.now()-muEmpfang;
function muPos(){
  const d=muData;if(!d)return 0;
  const p=d.zustand==="spielt"?d.pos+Math.max(0,muJetzt()-d.posZeit):d.pos;
  return d.dauer?Math.min(p,d.dauer):p;
}

// ---------- Stand holen
// Abfragetakt: Meldet Sonos Änderungen selbst, beim Spielen 1 min, sonst 2,5 min; ohne das 5 und 8 s. Endet der Titel vorher, gleich danach.
// Ohne Zugang 1 min; in der Nachtanzeige und nicht verbunden 5 min; antwortet der Dienst nicht, 30 s. Steht nach „weiter“ noch der neue Titel
// aus (muErw), 1,2 s. Ein verdecktes Fenster fragt nicht (muLaden), ohne eingerichteten Dienst (keine Adresse) endet der Takt.
// vorziehen===true: eine frühere (auch eben fällige) bleibt stehen
const muLiveAn=()=>!!muWs&&muWs.readyState===1&&!!muData&&muData.live===true&&Date.now()>muTaubBis;
function muTakt(vorziehen){
  if(muUrl===""){clearTimeout(muTimer);return;}
  const d=muData, sp=!!d&&d.zustand==="spielt", rest=sp&&d.dauer>muPos()?d.dauer-muPos()+700:Infinity;
  const ms=!muBereit()?60e3:muNacht()?5*60e3:!d||muFehl>2?30e3:!d.verbunden?5*60e3:muErw&&Date.now()<muErw.bis?1200:d.alt?10e3:Math.min(muLiveAn()?(sp?60e3:150e3):sp?5e3:8e3,Math.max(1e3,rest));
  const um=Date.now()+ms;if(vorziehen===true&&muUm>Date.now()-3e3&&muUm<=um)return;
  clearTimeout(muTimer);muUm=um;muTimer=setTimeout(muLaden,ms);
}
// raeume===true: mit den Lautstärken aller Räume, auch wenn nichts spielt (Kasten auf „Freizeit“)
async function muLaden(raeume){
  if(muLaedt){if(raeume===true)setTimeout(()=>muLaden(true),1500);return;}
  if(document.hidden||abgemeldet){muTakt();return;}
  muLaedt=true;
  try{
    await muUrlHolen();
    if(muBereit()){
      try{const d=muGut(await muCall(raeume===true&&muData?.verbunden?"/raeume":"/status"));muFehl=0;muTaubPruefen(d);muGefragt=Date.now();muNimm(d);}
      catch(e){   // drei Aussetzer in Folge: nichts mehr zeigen – außer Pausiertem (von allein ändert sich dort nichts), sonst käme und ginge die Kachel
        if([401,429].includes(e.status)||(++muFehl>2&&!(muData?.zustand==="pause"&&muLaeuft())))muData=muNeu=null;
      }
    }else muData=muNeu=null;
  }finally{muLaedt=false;}
  muAlles();muTakt();muWsPflegen();
}
// Neuer Stand (Antwort oder Meldung des Dienstes). Antworten können sich überholen: ein älterer als der letzte gilt nicht
function muNimm(d){
  if(abgemeldet||(d.verbunden&&d.jetzt<muStand&&muStand-d.jetzt<60e3))return;
  muStand=d.jetzt||0;muNeu={d,t:Date.now()};muUebernehmen();
}
// Finger noch auf einem Raum oder dem Balken: So lange kommt ihm nichts dazwischen. Kam sein Loslassen nie an, gilt er nach 20 s nicht mehr
const muBelegt=g=>!!g&&Date.now()-g.t<20e3;
function muUebernehmen(){
  if(!muNeu||muQ.length||muWeg||muBelegt(muZug))return;
  const d=muNeu.d;
  // nach „weiter“ nennt Sonos manchmal kurz noch den alten Titel: der wartet höchstens 4 s. Nach „zurück“ kann derselbe Titel auch von vorn
  // beginnen – der gilt gleich (alt ist nur, was schon länger läuft)
  if(muErw&&Date.now()<muErw.bis&&muErw.alt.includes(d.titel+"|"+d.von)&&(muErw.vor||d.jetzt-(d.posZeit-d.pos)>6e3))return;
  muData=d;muEmpfang=muNeu.t;muNeu=muErw=muReihe=null;
  muAlles();muTakt();
}

// ---------- Verbindung: nur solange die Seite zu sehen ist (nicht verdeckt, nicht in der Nachtanzeige). Die Eintrittskarte dafür gibt es
// gegen das Passwort (POST /live). Alle 30 s ein Lebenszeichen; bricht sie ab, neuer Versuch nach 2, 5, 15, 60, dann alle 300 s
const muWsSoll=()=>muBereit()&&!!muData&&muData.verbunden&&!document.hidden&&!muNacht();
function muWsPflegen(){if(!muWsSoll())muWsZu();else if(!muWs&&!muWsT)muWsAuf();}
function muWsZu(){clearTimeout(muWsT);clearInterval(muWsP);const w=muWs;muWs=muWsT=muWsP=null;muWsN=0;if(w)try{w.close();}catch{}}
function muWsWeg(){clearInterval(muWsP);muWs=muWsP=null;muWsT=setTimeout(()=>{muWsT=null;muWsPflegen();},[2e3,5e3,15e3,60e3,300e3][Math.min(4,muWsN++)]);muTakt(true);}
async function muWsAuf(){
  const w=muWs={close(){}};   // hält den Platz frei, solange die Karte unterwegs ist
  try{
    const k=String((await muCall("/live",{})).karte||"");
    if(muWs!==w)return;
    if(!/^[0-9a-f-]{36}$/.test(k))throw new Error("unerwartete Antwort");
    const s=muWs=new WebSocket(muUrl.replace(/^http/,"ws")+"/live?karte="+k);
    muWsGut=Date.now();
    s.onopen=()=>{if(muWs===s)muLaden();};   // was inzwischen geschah; und der Dienst bestellt jetzt bei Sonos die Meldungen
    s.onmessage=e=>{
      if(muWs!==s)return;
      muWsGut=Date.now();muWsN=0;
      let d=null;try{if(e.data!=="pong")d=muGut(JSON.parse(e.data));}catch{}
      if(!d)return;
      if(Date.now()-muGefragt>3e3&&muKurz(d)!==muKurz(muData))muTaub=0;
      muNimm(d);
    };
    s.onclose=()=>{if(muWs===s)muWsWeg();};
    muWsP=setInterval(()=>{
      if(Date.now()-muWsGut>(s.readyState===1?75e3:20e3)){s.onclose=null;try{s.close();}catch{}if(muWs===s)muWsWeg();}   // keine Antwort mehr (WLAN weg)
      else if(s.readyState===1)s.send("ping");
    },30e3);
  }catch{if(muWs===w)muWsWeg();}
}
// Meldet Sonos Änderungen selbst, darf beim Nachfragen nichts Neues auffallen (dass Pausiertes abläuft, ist nichts Neues). Geschieht das doch
// zweimal, verlässt sich die Seite eine halbe Stunde nicht darauf (fragt wieder öfter) und lässt den Dienst die Meldungen neu bestellen
function muTaubPruefen(d){
  if(!muLiveAn()||!d.live||muKurz(d)===muKurz(muData)||(d.zustand==="aus"&&!muLaeuft())||Date.now()-muEigen<10e3||(d.dauer&&d.jetzt-(d.posZeit-d.pos)<8e3)||++muTaub<2)return;
  muTaub=0;muTaubBis=Date.now()+30*60e3;muCall("/live",{neu:true}).catch(()=>{});
}

// ---------- Befehle
// Einreihen; was zum letzten wartenden passt, geht in ihm auf: Schritte zählen zusammen, vom Wischen gilt der letzte Wert, und
// Gegensätze (Pause/Weiter, dazu/weg) heben sich auf
const MU_GEGEN={pause:"spielen",spielen:"pause",raumDazu:"raumWeg",raumWeg:"raumDazu",zufall:"zufall"};
function muTu(b){
  const l=muQ[muQ.length-1], selb=!!l&&l.raum===b.raum&&l.was===b.was, um=selb&&b.um&&l.um?l.um+b.um:null;
  if(selb&&b.auf!==undefined&&l.auf!==undefined)l.auf=b.auf;
  else if(um===0||(l&&l.raum===b.raum&&l.was===MU_GEGEN[b.was]))muQ.pop();
  else if(um!==null&&um<=MU_HOCH&&um>=-100)l.um=um;
  else if(selb&&b.n&&l.n+b.n<=MU_TITEL)l.n+=b.n;
  else muQ.push(b);
  muEigen=Date.now();muSenden();
}
async function muSenden(){
  if(muWeg)return;
  while(muQ.length){
    const {war,...b}=muWeg=muQ.shift();   // war: Lautstärke nach dem vorigen Stück (steigt sie nicht mehr, ist Schluss)
    try{
      const d=muGut(await muCall("/befehl",b)), r=b.was==="raumLaut"?d.raeume.find(x=>x.id===b.raum):d;
      // je Befehl hebt der Dienst die Lautstärke nur ein Stück an: weiter, bis der gewischte Wert erreicht ist
      if(/laut/i.test(b.was)&&b.auf>r?.laut&&r.laut>(war??-1)&&!muQ.some(x=>x.was===b.was&&x.raum===b.raum))muQ.unshift({...b,war:r.laut});
      muEigen=Date.now();muNimm(d);
    }catch(e){muQ=[];muNeu=muErw=null;if(!abgemeldet)toast(muFehlerText(e));setTimeout(muLaden,300);}   // gescheitert: den wirklichen Stand holen
  }
  muWeg=null;muUebernehmen();
  if(muErw){muTakt();setTimeout(muUebernehmen,Math.max(0,muErw.bis-Date.now())+50);}   // noch der alte Titel: bald nachsehen
}
// Ein Tipp: erst die Anzeige, dann der Befehl
const muHalten=()=>{muData.pos=muPos();muData.posZeit=muData.jetzt=muJetzt();muEmpfang=Date.now();};   // Stelle im Titel festhalten
function muBefehl(was){
  const d=muData;if(!muLaeuft())return;
  if(was==="pp"){
    if(d.zustand==="spielt"&&!d.kann.pause)return;
    muHalten();d.zustand=d.zustand==="spielt"?"pause":"spielt";muTu({was:d.zustand==="pause"?"pause":"spielen"});
  }else if(was==="weiter"||was==="zurueck"){
    if(!d.kann[was])return;
    const n=was==="weiter"?d.naechstes:null;   // der nächste Titel ist meist bekannt: gleich zeigen
    muErw={alt:[...(muErw?.alt||[]),d.titel+"|"+d.von],vor:was==="weiter",bis:Date.now()+4e3};
    muHalten();Object.assign(d,{zustand:"spielt",pos:0,naechstes:null,...(n?{titel:n.titel,von:n.von,album:"",bild:n.bild,dauer:0}:{blass:true})});
    muTu({was,n:1});
  }else if(was==="zufall"&&d.kann.zufall){d.zufall=!d.zufall;muTu({was});}
  else if(was==="wieder"&&d.kann.wieder){d.wieder={aus:"alle",alle:"eins",eins:"aus"}[d.wieder];muTu({was});}
  else if(was==="lauter"||was==="leiser"){muLauter("",was==="lauter"?MU_SCHRITT:-MU_SCHRITT);return;}
  else return;
  muAlles();
}
// Lautstärke: id "" = alle Räume, die mitspielen – sie ziehen im gleichen Verhältnis mit, so rechnet auch Sonos. Auf 0 geht es nur je Raum:
// Danach wüsste Sonos das Verhältnis nicht mehr. alt: Stand zu Beginn des Wischens bzw. vor dem ersten Tipp einer Reihe (muReihe; so schaukeln
// sich Rundungen nicht auf)
const muLautVon=id=>{const r=id?muData?.raeume.find(x=>x.id===id&&x.lage!=="weg"):muLaeuft()&&muData.kann.laut?muData:null;return r&&r.laut!==null?r:null;};
const muLautStand=()=>({laut:muData.laut,raeume:muData.raeume.map(r=>r.laut)});
const muLautUnten=(id,v)=>id?0:Math.min(1,v);
function muLautZeigen(id,v,alt){
  const d=muData, r=muLautVon(id);if(!r)return;
  if(!id)d.raeume.forEach((x,i)=>{if(x.dabei&&x.laut!==null)x.laut=Math.min(100,Math.round(alt.laut?alt.raeume[i]*v/alt.laut:v));});
  if(v>r.laut)r.stumm=false;
  r.laut=v;if(id){muLautMittel();muReihe=null;}
}
// die Lautstärke der Gruppe ist der Mittelwert ihrer Räume
function muLautMittel(){const d=muData, l=d.raeume.filter(x=>x.dabei);if(d.kann?.laut&&l.length&&l.every(x=>x.laut!==null))d.laut=Math.round(l.reduce((a,x)=>a+x.laut,0)/l.length);}
function muLauter(id,um){
  const r=muLautVon(id);if(!r)return;
  const v=Math.max(muLautUnten(id,r.laut),Math.min(100,r.laut+um)), d=v-r.laut;if(!d)return;
  if(!id)muReihe=muReihe||muLautStand();
  muLautZeigen(id,v,muReihe);muTu(id?{was:"raumLaut",raum:id,um:d}:{was:"laut",um:d});muAlles();
}
function muLautAuf(id,v,alt){muLautZeigen(id,v,alt);muTu(id?{was:"raumLaut",raum:id,auf:v}:{was:"laut",auf:v});}
// Raum dazu oder weg. Läuft dort der Fernseher oder andere Musik, fragt ein Hinweis nach – sonst bräche ein Tipp das ab
function muRaum(id,sicher){
  const d=muData, r=d?.raeume.find(x=>x.id===id);if(!r)return;
  if(r.lage==="weg"){toast(r.name+" ist gerade nicht erreichbar");return;}
  if(r.dabei&&d.raeume.filter(x=>x.dabei).length<2){toast(muLaeuft()?"Der letzte Raum bleibt dabei – zum Anhalten Pause antippen":"Ein Raum muss bleiben");return;}
  if(!r.dabei&&!sicher&&(r.lage==="tv"||r.lage==="spielt")){toast(r.name+(r.lage==="tv"?": Dort läuft der Fernseher":": Dort läuft andere Musik"),()=>muRaum(id,true),"Trotzdem dazu");return;}
  r.dabei=!r.dabei;r.lage=r.dabei?d.zustand:"aus";muLautMittel();muReihe=null;
  muTu({was:r.dabei?"raumDazu":"raumWeg",raum:id});muAlles();
}
// dort läuft andere Musik: sie ansehen und bedienen
function muZiel(id){const r=muData?.raeume.find(x=>x.id===id);if(!r||r.dabei)return;if(muLaeuft())muData.blass=true;muTu({was:"ziel",raum:id});muAlles();}
function muSpulen(auf){if(!muLaeuft()||!muData.kann.spulen)return;muHalten();muData.pos=auf;muTu({was:"spulen",auf});muAlles();}

// ---------- Verbinden und Trennen (Kasten auf „Freizeit“)
function muVerbStop(){clearInterval(muVerbPoll);muVerbPoll=null;}
async function muVerbinden(){
  if(besuch||!muBereit())return;
  try{const d=await muCall("/verbinden",{});
    if(!/^https:\/\/api\.sonos\.com\//.test(String(d.link||"")))throw new Error("unerwartete Antwort");
    muMsg(`1. <a href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">Bei Sonos anmelden und zustimmen</a> (10 Minuten gültig).<br>2. Danach hierher zurück, die Verbindung wird automatisch erkannt.`);
    muVerbStop();const bis=Date.now()+10*60e3;
    muVerbPoll=setInterval(async()=>{
      if(Date.now()>bis||abgemeldet){muVerbStop();muMsg("");return;}
      try{const s=muGut(await muCall("/status"));if(s.verbunden){muVerbStop();muMsg("");muNimm(s);muWsPflegen();}}catch{}
    },5000);
  }catch(e){muMsg(esc(e.message||"Fehler"));}
}
function muTrennen(){
  if(besuch)return;
  saFragen("Sonos trennen?","Die Musik wird dann nicht mehr angezeigt, bis du neu verbindest.","Trennen",async()=>{
    try{await muCall("/trennen",{});muQ=[];muNeu=muErw=null;muStand=0;muData=muGut({verbunden:false,eingerichtet:true});muBilder.clear();}catch(e){toast(e.message||"Das hat nicht geklappt");}
    muAlles();muTakt();muWsPflegen();});
}
// Gerät abgemeldet (app/geraet.js): alles vergessen
function muVergessen(){muVerbStop();muWsZu();clearTimeout(muTimer);muData=muNeu=muZug=muErw=muReihe=null;muQ=[];muAnsichtLeeren();muAlles();}
document.addEventListener("visibilitychange",()=>{if(document.hidden)muWsZu();else muLaden();});
setTimeout(muLaden,2500);
