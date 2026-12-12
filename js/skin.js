// Himmel schon vor dem ersten Zeichnen setzen (kein Aufblitzen): data-himmel = morgen | tag | abend | nacht nach dem Sonnenstand
// in Aubing (Dämmerung: 40 min vor bis 80 min nach Sonnenaufgang bzw. 80 min vor bis 40 min nach Sonnenuntergang), bei trübem
// Wetter (bedeckt, Nebel, Niederschlag) grau bzw. nachtgrau. Die Sonnenzeiten merkt sich app.js aus dem Wetter (localStorage
// „sonne“, {"JJJJ-MM-TT":[auf,unter]} in ms); fehlen sie für heute, rechnet die Seite selbst (±3 min genügen für die Farbe).
// Ob es trüb ist, merkt app.js ebenfalls (localStorage „himmel“, {t:<ms>,grau:true|false}; gilt 2 h).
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
var HIMMEL_FARBE={morgen:"#0f1322",tag:"#0c1422",abend:"#0e111e",nacht:"#070914",grau:"#101319",nachtgrau:"#0b0d13"};
function himmelPhase(n,z){var M=6e4;return n<z[0]-40*M||n>=z[1]+40*M?"nacht":n<z[0]+80*M?"morgen":n>=z[1]-80*M?"abend":"tag";}
function themaSetzen(){
  var z=sonneHeute(),n=Date.now(),p=himmelPhase(n,z),r=document.documentElement,g=null;
  try{g=JSON.parse(localStorage.getItem("himmel")||"null");}catch(e){}
  var grau=!!(g&&g.grau===true&&isFinite(g.t)&&n>=g.t&&n-g.t<2*3600e3), h=grau?(p==="nacht"?"nachtgrau":"grau"):p;
  if(r.dataset.himmel!==h)r.dataset.himmel=h;
  var m=document.querySelector('meta[name="theme-color"]');if(m&&m.getAttribute("content")!==HIMMEL_FARBE[h])m.setAttribute("content",HIMMEL_FARBE[h]);
}
try{localStorage.removeItem("skin");}catch(e){}   // Rest der früheren Design-Auswahl
try{themaSetzen();}catch(e){}
