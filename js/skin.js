// Tag- oder Nachtfarben schon vor dem ersten Zeichnen setzen (kein Aufblitzen): „Schiefer-Türkis“ zwischen Sonnenauf- und
// -untergang in Aubing, sonst „Mitternachtsblau“. Die Sonnenzeiten merkt sich app.js aus dem Wetter (localStorage „sonne“,
// {"JJJJ-MM-TT":[auf,unter]} in ms); fehlen sie für heute, rechnet die Seite selbst (±3 min genügen für die Farbe).
// Sonnenauf-/-untergang [ms, ms] für den Tag "JJJJ-MM-TT" in Aubing (Sonnenmittelpunkt −0,833°)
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
function themaSetzen(){
  var z=sonneHeute(),n=Date.now(),t=n>=z[0]&&n<z[1]?"tag":"nacht",r=document.documentElement;
  if(r.dataset.theme!==t)r.dataset.theme=t;
  var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",t==="tag"?"#283039":"#0d1320");
}
try{localStorage.removeItem("skin");}catch(e){}   // Rest der früheren Design-Auswahl
try{themaSetzen();}catch(e){}
