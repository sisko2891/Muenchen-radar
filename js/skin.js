// Himmel schon vor dem ersten Zeichnen setzen (kein Aufblitzen): data-himmel = morgen | tag | abend | nacht nach dem Sonnenstand
// in Aubing (Dämmerung: 40 min vor bis 80 min nach Sonnenaufgang bzw. 80 min vor bis 40 min nach Sonnenuntergang), bei trübem
// Wetter (bedeckt, Nebel, Niederschlag) grau bzw. nachtgrau. Die Sonnenzeiten merkt sich app.js aus dem Wetter (localStorage
// „sonne“, {"JJJJ-MM-TT":[auf,unter]} in ms); fehlen sie für heute, rechnet die Seite selbst (±3 min genügen für die Farbe).
// Ob es trüb ist, merkt app.js ebenfalls (localStorage „himmel“, {t:<ms>,grau:true|false}; gilt 2 h).
// Zum Himmel gehören die Bilder des Panoramas (index.html, #pano): Wechselt er bei laufender Seite, werden sie erst geladen.
// Sonnenauf-/-untergang [ms, ms] für den Tag "JJJJ-MM-TT" in Aubing (Sonnenmittelpunkt −0,833°)
// Eingebettet in eine fremde Seite: sofort unsichtbar (bevor katzinger/baeder/radar laufen); den Abbruch meldet app.js
if(window.top!==window.self)document.documentElement.hidden=true;
function sonneLokal(d,lat,lon){lat=lat||48.15;lon=lon||11.41;var r=Math.PI/180,J=Date.UTC(+d.slice(0,4),+d.slice(5,7)-1,+d.slice(8,10),12)/864e5+2440587.5,
  n=Math.round(J-2451545-0.0009+lon/360),Js=2451545+0.0009+n-lon/360,M=(357.5291+0.98560028*(Js-2451545))%360,
  C=1.9148*Math.sin(M*r)+0.02*Math.sin(2*M*r)+0.0003*Math.sin(3*M*r),L=(M+C+282.9372)%360,Jt=Js+0.0053*Math.sin(M*r)-0.0069*Math.sin(2*L*r),
  dec=Math.asin(Math.sin(L*r)*Math.sin(23.4397*r)),w=Math.acos((Math.sin(-0.833*r)-Math.sin(lat*r)*Math.sin(dec))/(Math.cos(lat*r)*Math.cos(dec)))/r,
  ms=function(j){return (j-2440587.5)*864e5;};return [ms(Jt-w/360),ms(Jt+w/360)];}
// heutige Sonnenzeiten: gemerkte aus dem Wetter, sonst selbst gerechnet
function sonneHeute(){
  var d=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Berlin"}),s=null;
  try{s=JSON.parse(localStorage.getItem("sonne")||"null");}catch(e){}
  var z=s&&s[d];
  return z&&z.length===2&&isFinite(z[0])&&isFinite(z[1])&&z[0]<z[1]?z:sonneLokal(d);
}
var HIMMEL_FARBE={morgen:"#0a1120",tag:"#0a1120",abend:"#090f1e",nacht:"#060a14",grau:"#0c121c",nachtgrau:"#080b12"};   // Farbe ganz oben (Statusleiste)
function himmelPhase(n,z){var M=6e4;return n<z[0]-40*M||n>=z[1]+40*M?"nacht":n<z[0]+80*M?"morgen":n>=z[1]-80*M?"abend":"tag";}
function themaSetzen(){
  var z=sonneHeute(),n=Date.now(),p=himmelPhase(n,z),r=document.documentElement,g=null;
  try{g=JSON.parse(localStorage.getItem("himmel")||"null");}catch(e){}
  var grau=!!(g&&g.grau===true&&isFinite(g.t)&&n>=g.t&&n-g.t<2*3600e3), h=window.himmelVorschau||(grau?(p==="nacht"?"nachtgrau":"grau"):p);   // himmelVorschau: app/silvester.js
  if(h!==himmelZiel){himmelZiel=h;if(r.dataset.himmel&&panoZuSehen())panoLaden(h);else himmelAn(h);}
}
var himmelZiel="",panoGeladen=[];
function himmelAn(h){
  document.documentElement.dataset.himmel=h;
  var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",HIMMEL_FARBE[h]);
}
// Bilder des Panoramas zu einem Himmel – dieselben wie in index.html (--p-wolken … --p-sterne); die trübe Nacht hat nur eigene Wolken
function panoBilder(h){
  var l=["fern","oly","kirchen","nah"];if(!/grau$/.test(h))l.unshift("alpen");
  l=l.map(function(e){return "img/pano-"+e+"-"+h.replace(/^nachtgrau$/,"nacht")+"-3.webp";});l.unshift("img/pano-wolken-"+h+"-2.webp");if(h==="nacht")l.push("img/pano-sterne.webp");return l;
}
function panoZuSehen(){var p=document.getElementById("pano");return !!p&&!document.hidden&&getComputedStyle(p).display!=="none";}
// erst laden und entpacken, dann wechseln – sonst stünde der neue Himmel kurz ohne Stadt da; nach 10 s wechselt er auch ohne sie
function panoLaden(h){
  var offen=0,um=function(){if(himmelZiel===h&&document.documentElement.dataset.himmel!==h)himmelAn(h);},da=function(){if(--offen===0)um();};
  panoGeladen=panoBilder(h).map(function(u){var b=new Image();offen++;b.onload=function(){if(b.decode)b.decode().then(da,da);else da();};b.onerror=da;b.src=u;return b;});
  setTimeout(um,1e4);
}
try{localStorage.removeItem("skin");}catch(e){}   // Rest der früheren Design-Auswahl
try{themaSetzen();}catch(e){}

// Notfall-Wächter: Läuft app.js nicht bis zum Ende durch (Syntax- oder Startfehler einer Fassung, Skript kam nicht an oder
// sein Laden hängt), hinge die Wand, bis jemand von Hand neu lädt – Versionsprüfung und nächtliches Neuladen stecken selbst in
// app.js. Dann steht unten eine ruhige Zeile, und der Wächter holt nach 1 min, danach alle 5 min die Seite: Nennt sie neue
// Skripte (?v=…), lädt er sofort neu. Sonst lädt er auch neu (ein Startfehler kann vorübergehend sein, ein Skript beim
// nächsten Mal ankommen), aber nur nach 0, 10, 20, 40, 80, dann alle 120 min, damit eine dauerhaft kaputte Fassung nicht
// ständig neu lädt. Neu geladen wird nur, wenn die Antwort wirklich diese Seite ist (Skripte mit Marke) – nicht bei einer
// Anmeldeseite im WLAN oder einer Fehlerseite des Routers. Ohne Netz oder bei hängendem Abruf (nach 20 s abgebrochen) geht es
// einfach 5 min später weiter. Läuft app.js, tut er nichts (kein einziger Abruf).
var notfallAn=false,notfallUnterwegs=0;
function notfallMarken(t){var m,r=/src="(js\/[\w.-]+\.js)\?v=([0-9a-f]+)"/g,a=[];while((m=r.exec(t)))a.push(m[1]+"="+m[2]);return a.sort().join(",");}
function notfallGeladen(){var a=[],s=document.scripts,m;for(var i=0;i<s.length;i++)if((m=/\/(js\/[\w.-]+\.js)\?v=([0-9a-f]+)$/.exec(s[i].src||"")))a.push(m[1]+"="+m[2]);return a.sort().join(",");}
// Stand über das Neuladen hinweg ({n: Zahl der Versuche, ab: nächster erlaubter, ziel: zuletzt angesteuerte Fassung}), ohne
// Argument lesen, null löschen. Ist sessionStorage gesperrt (Safari „Alle Cookies blockieren“), trägt window.name den Stand.
function notfallStand(o){
  var k="castleNotfall",w=window.name.indexOf(k+":")===0,t="";
  if(o===undefined){try{t=sessionStorage.getItem(k)||"";}catch(e){}if(!t&&w)t=window.name.slice(k.length+1);try{return JSON.parse(t)||{};}catch(e){return {};}}
  t=o?JSON.stringify(o):"";
  try{if(t)sessionStorage.setItem(k,t);else sessionStorage.removeItem(k);if(w)window.name="";}catch(e){if(t||w)window.name=t?k+":"+t:"";}
}
function notfallAus(){notfallStand(null);var z=document.getElementById("notfall");if(z)z.parentNode.removeChild(z);}
function notfallPruefen(){
  if(window.castleBereit)return notfallAus();             // app.js kam doch noch durch (langsamer Start)
  setTimeout(notfallPruefen,5*6e4);                        // die nächste Prüfung steht schon fest – auch wenn dieser Abruf hängt
  if(notfallUnterwegs&&Date.now()-notfallUnterwegs<2*6e4)return;
  notfallUnterwegs=Date.now();
  var c=window.AbortController?new AbortController():null,u=setTimeout(function(){if(c)c.abort();},2e4);
  fetch(location.pathname,{cache:"no-cache",signal:c?c.signal:undefined}).then(function(r){if(!r.ok)throw new Error(r.status);return r.text();}).then(function(t){
    var neu=notfallMarken(t),st=notfallStand(),n=+st.n||0;
    if(neu&&!window.castleBereit&&(neu!==notfallGeladen()&&neu!==st.ziel||Date.now()>=(+st.ab||0))){
      notfallStand({n:n+1,ab:Date.now()+Math.min(120,10*Math.pow(2,n))*6e4,ziel:neu});
      location.reload();}
  }).catch(function(){}).then(function(){clearTimeout(u);notfallUnterwegs=0;});
}
function notfallStart(){
  if(notfallAn)return;
  if(window.castleBereit)return notfallStand(null);
  notfallAn=true;
  var z=document.createElement("div");z.id="notfall";
  z.textContent="Die Seite ist nicht richtig gestartet – sie sucht alle paar Minuten nach einer neuen Fassung und lädt dann selbst neu.";
  z.style.cssText="position:fixed;left:0;right:0;bottom:14px;padding:0 16px;text-align:center;font:15px/1.4 system-ui,sans-serif;color:#8b93a7;z-index:2147483647;pointer-events:none";
  (document.body||document.documentElement).appendChild(z);
  setTimeout(notfallPruefen,6e4);
}
if(window.top===window.self){
  addEventListener("load",notfallStart);
  setTimeout(notfallStart,3*6e4);   // hängt das Laden eines Skripts (weder Antwort noch Fehler), kommt kein „load“
}
