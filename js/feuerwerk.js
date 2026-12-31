/* Silvester: Feuerwerk über dem Panorama (index.html #pano) – jedes Jahr vom 31.12., 17:00 bis 1.1., 7:20 Uhr (Berliner Zeit); sonst
   tut dieses Skript nichts. Wann und wo es zu sehen ist (Übersicht, Bühne, Handy), entscheidet js/app/silvester.js.
   Gezeichnet mit WebGL auf einer Leinwand in #pano: Raketen und Sterne nach der Flugbahn echter Bomben (Luftwiderstand, Sinken), Rauch und
   Dunst, vom Feuerwerk beleuchtet. Die Stadt deckt ab, was hinter ihr liegt, und wird selbst angestrahlt – dafür dienen die Bilder des
   trüben Himmels (gleichmäßiges Licht) als Vorlage.
   Alles ist eine Funktion der Uhrzeit (fester Zufall je halbe Sekunde): Nach dem Neuladen läuft es genau dort weiter, und alle Geräte
   zeigen dasselbe. Dazu kommen die Raketen, die jemand antippt (zuenden). */
(function(){
"use strict";
const SEK=1e3, MIN=6e4, STD=36e5, VON=-7*STD, BIS=7*STD+20*MIN;   // gerechnet ab Mitternacht: 17:00 bis 7:20
// Mitternacht des Jahreswechsels, zu dem t gehört; hier gilt dann immer die Winterzeit (UTC+1)
const jahr=t=>new Date(t+12*STD).getUTCFullYear(), mitternacht=t=>Date.UTC(jahr(t),0,1)-STD, seit=t=>t-mitternacht(t);
const fenster=t=>seit(t)>=VON&&seit(t)<BIS;

/* ---------- Zufall mit festem Anfang ---------- */
function zufall(a){return ()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
const zwischen=(z,a,b)=>a+(b-a)*z(), eins=(z,l)=>l[Math.floor(z()*l.length)];
function gewicht(z,l){let s=0;for(const x of l)s+=x[1];s*=z();for(const x of l)if((s-=x[1])<=0)return x[0];return l[0][0];}
const weich=x=>x<=0?0:x>=1?1:x*x*(3-2*x);

/* ---------- Farben und Arten ---------- */
const F={gold:[1,.66,.28],warm:[1,.84,.6],weiss:[.86,.92,1],rot:[1,.13,.09],gruen:[.2,1,.38],blau:[.24,.42,1],hellblau:[.36,.7,1],tuerkis:[.14,.92,.86],
  violett:[.66,.3,1],gelb:[1,.8,.22]};
// n Sterne · satz/m: Richtungen und Punkte je Spur · spur (s) · leben (s) · k Luftwiderstand (1/s) · g Sinken (Anteil des Radius je s) · streu:
// Unterschied der Geschwindigkeiten · px Größe · hell · kopf: Helligkeit der Sterne selbst · glut: wie golden die Spur wird · funkel: Anteil, der blinkt
const ARTEN={
  peonie:{satz:"kugel",m:20,n:130,spur:.17,leben:1.75,k:2.7,g:.16,streu:.07,px:2.1,hell:1,kopf:1.15,glut:0,funkel:0},
  chrys:{satz:"kugel",m:40,n:112,spur:.55,leben:2.3,k:2.35,g:.17,streu:.07,px:1.9,hell:.8,kopf:1.15,glut:.5,funkel:.2},
  weide:{satz:"kugel",m:90,n:96,spur:1.8,leben:4.1,k:1.6,g:.25,streu:.14,px:1.75,hell:.78,kopf:.6,glut:1,funkel:.35},   // Goldregen
  palme:{satz:"palme",m:90,n:14,spur:1.1,leben:2.5,k:1.9,g:.3,streu:.14,px:3.5,hell:.95,kopf:.85,glut:1,funkel:.3},
  ring:{satz:"ring",m:20,n:52,spur:.15,leben:1.8,k:2.7,g:.15,streu:0,px:2.2,hell:1.1,kopf:1.15,glut:0,funkel:0},
  funkel:{satz:"kugel",m:1,n:150,spur:0,leben:3.1,k:2.9,g:.13,streu:.5,px:2.4,hell:1.2,kopf:1.15,glut:0,funkel:1},
  punkt:{n:34,spur:0,leben:1.3,k:3,g:.2,streu:.2,px:1.7,hell:.8},        // in der Ferne
  schuss:{n:26,spur:0,leben:.95,k:3.6,g:.25,streu:.25,px:2,hell:.9}};    // Batterien in den Straßen

/* ---------- Ablauf der Nacht ---------- */
// Wie viel los ist (Stunden ab Mitternacht · Raketen je Minute: fern, mittel, nah · Batterien je Minute · Dunst über der Stadt)
const NACHT=[[-7,36,12,8.5,1,0],[-5,46,14,9,1.4,.03],[-3,60,16,9.5,1.8,.05],[-1,95,20,10.5,3,.09],[-.2,170,24,11.5,5,.13],[-.01,420,28,12,8,.17],[0,3600,150,34,40,.22],
  [.2,3400,130,30,36,.7],[.5,1300,52,18,15,.78],[1,360,30,13,6,.55],[2,110,19,10,2.6,.32],[3,60,14,8.5,1.6,.22],[5,40,12,7.5,1.1,.14],[7,32,11,7,.9,.09],[7.34,2,.5,0,0,.06]];
function stand(h){let i=1;while(i<NACHT.length-1&&NACHT[i][0]<h)i++;const a=NACHT[i-1],b=NACHT[i],q=Math.min(1,Math.max(0,(h-a[0])/(b[0]-a[0])));return a.map((x,j)=>x+(b[j]-x)*q);}
// Zur vollen Stunde ein Salut für den Ort, an dem gerade das neue Jahr beginnt, in den Farben der Flagge: Stunden ab Mitternacht hier, Ort
const ORTE=[[-7,"Singapur",["rot","weiss"]],[-6,"Bangkok",["rot","weiss","blau"]],[-5,"Dhaka",["gruen","rot"]],[-4,"Malediven",["rot","gruen","weiss"]],
  [-3,"Dubai",["gruen","weiss","rot"]],[-2,"Istanbul",["rot","weiss"]],[-1,"Athen",["blau","weiss"]],[0,"München",["weiss","blau","gold"]],[1,"London",["rot","weiss","blau"]],
  [2,"Azoren",["blau","weiss","gold"]],[3,"Grönland",["weiss","rot"]],[4,"Rio de Janeiro",["gruen","gelb","blau"]],[5,"Puerto Rico",["rot","weiss","hellblau"]],
  [6,"New York",["rot","weiss","blau"]],[7,"Chicago",["hellblau","weiss","rot"]]];
const SALUT=std=>(std?66:200)*SEK;   // Dauer: gut eine Minute, um Mitternacht länger

/* ---------- Raketen ---------- */
// Maße der Leinwand (CSS-Pixel): B/H · hor: Horizont · decke: bis hier hinauf ist der Himmel frei · gross: Bühne
let raum={B:0,H:0,hor:0,decke:0,gross:true};
const himmelHoch=()=>Math.max(60,raum.hor-raum.decke), eng=()=>raum.gross?Math.min(1,.55+raum.B/2600):Math.max(.36,Math.min(1,himmelHoch()/480));
let bomben=[], getippt=[], rauch=[], nr=0;
// eine Bombe: t0 Abschuss (ms) · T Steigzeit (s) · (x0,y0) → (x,y) · R Radius · stufe: 0 fern, 1 mittel, 2 nah
function bombe(z,o){
  const a=ARTEN[o.art], c=o.farben||["gold"], u=z()*6.283, v=o.art==="ring"?zwischen(z,.9,1.35):z()*6.283, w=z()*6.283;   // Drehung der Kugel
  const [s1,c1,s2,c2,s3,c3]=[Math.sin(w),Math.cos(w),Math.sin(v),Math.cos(v),Math.sin(u),Math.cos(u)];
  return {id:++nr,t0:o.t0,T:o.T,x0:o.x0,y0:o.y0,x:o.x,y:o.y,R:o.R,art:o.art,a,A:F[c[0]],C:F[c[1]||c[0]],wechsel:c[1]?zwischen(z,.42,.6):2,stufe:o.stufe,
    leben:a.leben*(o.stufe===0?.9:Math.sqrt(Math.max(.5,o.R/130)))*zwischen(z,.92,1.1),hell:a.hell,schlinger:zwischen(z,-1,1)*5,ver:Math.floor(z()*997),
    schweif:o.stufe===0?.3:z()<.35?.3:1,rauch:false,M:[c1*c3-s1*c2*s3,c1*s3+s1*c2*c3,s1*s2, -s1*c3-c1*c2*s3,-s1*s3+c1*c2*c3,c1*s2, s2*s3,-s2*c3,c2],
    kern:o.kern?{farbe:F[o.kern],R:o.R*.46}:null};
}
const ende=b=>b.t0+(b.T+b.leben*1.2+b.a.spur+.1)*SEK;
const TON=[["gold",36],["warm",15],["weiss",13],["rot",12],["blau",8],["gruen",6],["violett",5],["tuerkis",5]];   // überwiegend Gold und Weiß, wenige tiefe Farben
const NAH=[["weide",24],["chrys",26],["peonie",18],["palme",10],["ring",8],["funkel",8],["doppel",12]], MITTEL=[["peonie",38],["chrys",30],["weide",12],["palme",8],["funkel",7],["doppel",8]];
function farbwahl(z,art){
  if(art==="weide"||art==="palme")return [eins(z,["gold","gold","warm"])];
  if(art==="funkel")return ["weiss"];
  const a=gewicht(z,TON);return z()<.3?[a,gewicht(z,TON)]:[a];
}
function rakete(z,t0,stufe,x,y,R,art,farben){   // „doppel“: Kugel mit andersfarbigem Kern
  const h=raum.hor-y, doppel=art==="doppel";
  return bombe(z,{t0,stufe,x,y,R,art:doppel?"peonie":art,farben,kern:doppel?gewicht(z,TON):null,T:stufe===0?0:zwischen(z,.95,1.1)*(.75+1.15*Math.sqrt(h/656)),x0:x+zwischen(z,-.09,.09)*h-6,y0:raum.hor+14});
}
// zufällige Raketen einer halben Sekunde
const SLOT=500, ZELLE=16;
// Die großen sind gleichmäßiger verteilt, damit der Himmel nie lange leer bleibt: je 8 s eine feste Zahl (n im Mittel), der Zeitpunkt darin zufällig
function grosse(i,n){const z=zufall(Math.imul(Math.floor(i/ZELLE),0x85EBCA6B)^0x2C1B3C6D), zahl=Math.floor(n)+(z()<n%1?1:0);let k=0;for(let j=0;j<zahl;j++)if(Math.floor((j+zwischen(z,.15,.85))/zahl*ZELLE)===i%ZELLE)k++;return k;}
function slot(i,m){
  const u=i*SLOT-m, z=zufall(Math.imul(i,0x9E3779B1)^0x51ED27), s=stand(u/STD), l=[], hh=himmelHoch(), e=eng(), salut=ORTE.some(o=>u>o[0]*STD-4*SEK&&u<o[0]*STD+SALUT(o[0]));
  for(let k=0;k<3;k++){
    let p=s[k+1]*SLOT/MIN;if(salut&&k)p*=Math.abs(u)<STD/2?.6:k===2?.15:.5;   // während eines Saluts gehört der Himmel ihm
    if(k===2)p=grosse(i,p*ZELLE);
    for(;p>0;p--)if(z()<p){
      const t0=i*SLOT+z()*SLOT;
      if(!k){   // weiter weg: kleiner, tiefer, blasser
        const q=z()*z(), b=rakete(z,t0,0,zwischen(z,.01,.99)*raum.B,raum.hor-zwischen(z,.62,1.15)*(16+Math.min(112,hh*.4)*q),(7+17*q)*Math.max(.6,e),"punkt",[gewicht(z,TON)]);
        b.hell*=.5+.6*q;l.push(b);
      }else{
        const nah=k===2, art=gewicht(z,nah?NAH:MITTEL), R=(nah?zwischen(z,105,170):zwischen(z,40,74))*e, y=raum.hor-hh*(nah?zwischen(z,.56,.9):zwischen(z,.26,.56));
        l.push(rakete(z,t0,k,zwischen(z,nah?.1:.04,nah?.9:.96)*raum.B,raum.gross?y:Math.max(y,raum.decke+R*.8),R,art,farbwahl(z,art)));
      }
    }
  }
  if(z()<s[4]*SLOT/MIN){   // Batterie: schnelle Folge kleiner Schüsse vom selben Platz in den Straßen
    const x=zwischen(z,.03,.97)*raum.B, n=Math.round(zwischen(z,8,18)), takt=zwischen(z,.28,.6), hoch=zwischen(z,70,130)*(raum.gross?1:.6), f=[gewicht(z,TON),gewicht(z,TON)], weit=zwischen(z,.03,.16);
    for(let k=0;k<n;k++){const b=rakete(z,i*SLOT+k*takt*SEK,1,x+Math.sin(k*1.9)*weit*hoch*2,raum.hor-hoch*zwischen(z,.86,1.1),zwischen(z,13,24)*(raum.gross?1:.7),"schuss",[f[k%2]]);
      b.T=.5;b.x0=x;b.schlinger=0;b.klein=true;l.push(b);}
  }
  return l;
}
// Salut: Fächer zur vollen Stunde, Paare in den Farben des Ortes, Wellen, Palmen, Glitzer, dichter Schluss mit Goldregen
function salut(i,m){
  const [std,,farben]=ORTE[i], z=zufall(7919*(i+3)), l=[], t=m+std*STD, B=raum.B, hh=himmelHoch(), e=eng(), Y=q=>raum.hor-hh*q, f=k=>farben[k%farben.length];
  // Bombe, die genau s Sekunden nach der vollen Stunde aufgeht
  const auf=(s,x,q,R,art,fb)=>{const r=R*e, b=rakete(z,0,q>.5?2:1,x*B,raum.gross?Y(q):Math.max(Y(q),raum.decke+r*.8),r,art,fb);b.t0=t+(s-b.T)*SEK;l.push(b);};
  const faecher=(s,x,n,weit,hoch,fb)=>{for(let k=0;k<n;k++){const w=n>1?k/(n-1)*2-1:0, b=rakete(z,0,1,x*B+w*weit*B,Y(hoch*(1-.22*w*w)),40*e,"peonie",[fb(k)]);b.T=1.05;b.x0=x*B;b.t0=t+(s-b.T)*SEK;b.schlinger=0;b.schweif=1;l.push(b);}};
  const paare=(von,bis,takt)=>{let k=0;for(let s=von;s<bis;s+=takt,k++){const d=[.16,.3,.4,.23][k%4], q=[.72,.6,.78,.5][k%4], art=["peonie","chrys","doppel","ring","chrys"][k%5], R=[140,120,150,108][k%4];
    auf(s,.5-d,q,R,art,[f(k)]);auf(s+(k%3===2?.35:0),.5+d,q,R,art,[f(k)]);if(k%4===3)auf(s+.9,.5,.82,165,"chrys",[f(k+1)]);}};
  const welle=(s,hin,fb)=>{for(let k=0;k<9;k++)auf(s+k*.21,.1+.1*(hin?k:8-k),.36+.05*Math.sin(k*1.1),46,"peonie",[fb(k)]);};
  const palmen=s=>{auf(s,.28,.6,150,"palme",["gold"]);auf(s+.25,.72,.6,150,"palme",["gold"]);auf(s+.9,.5,.78,175,"palme",["warm"]);};
  const glitzer=s=>{for(let k=0;k<4;k++)auf(s+k*.5,.2+.2*k,.55+.12*(k%2),110,"funkel",["weiss"]);};
  const dicht=(von,bis,takt=.42)=>{let k=0;for(let s=von;s<bis;s+=takt,k++){const oben=k%3===1;auf(s,zwischen(z,.08,.92),oben?zwischen(z,.74,.92):zwischen(z,.34,.7),oben?zwischen(z,110,150):zwischen(z,52,95),eins(z,["peonie","peonie","chrys"]),[f(k)]);}};
  const goldregen=s=>{for(const [x,q,R,d] of [[.5,.86,200,0],[.28,.74,175,.3],[.72,.74,175,.3],[.1,.6,150,.6],[.9,.6,150,.6]])auf(s+d,x,q,R,"weide",["gold"]);};
  if(std){faecher(0,.5,7,.3,.42,f);paare(4,27,2.7);welle(29,true,f);welle(31.6,false,k=>f(k+1));palmen(36);glitzer(41);dicht(46,54);goldregen(56);}
  else{
    for(let k=0;k<9;k++)auf(0,.06+.11*k,.5+.3*Math.sin(Math.PI*k/8),150,k%2?"chrys":"peonie",[f(k)]);
    goldregen(2.2);faecher(7,.3,7,.2,.4,f);faecher(8,.7,7,.2,.4,k=>f(k+1));paare(11,36,2.2);welle(38,true,f);welle(39.5,false,k=>f(k+1));welle(41,true,k=>f(k+2));palmen(45);palmen(48.5);
    dicht(52,64,.3);goldregen(66);glitzer(73);paare(78,104,2);faecher(106,.5,11,.42,.5,f);faecher(108,.5,11,.42,.62,k=>f(k+1));dicht(111,128,.3);goldregen(130);palmen(138);paare(142,166,1.9);
    welle(168,true,()=>"gold");welle(169.6,false,()=>"weiss");dicht(172,188,.24);goldregen(190);goldregen(193);
  }
  return l;
}
// alle Raketen bis t vormerken (beim Start und nach einer Pause auch die, die noch zu sehen sind)
let geplant=0, salute=new Set();
function vormerken(t){
  const m=mitternacht(t);let i=Math.max(Math.floor(geplant/SLOT)+1,Math.floor((t-9*SEK)/SLOT));
  for(;i*SLOT<=t+SLOT;i++){const u=i*SLOT-m;if(u>=VON&&u<BIS)bomben.push(...slot(i,m));geplant=i*SLOT;}
  ORTE.forEach((o,j)=>{const u=t-m-o[0]*STD, k=j+"|"+m;if(!salute.has(k)&&u>-4*SEK&&u<SALUT(o[0])+5*SEK){salute.add(k);bomben.push(...salut(j,m));}});
  bomben=bomben.filter(b=>ende(b)>t);getippt=getippt.filter(b=>ende(b)>t);rauch=rauch.filter(w=>w.t+w.leben*SEK>t);
  for(const b of [...bomben,...getippt]){   // Rauch dort, wo gerade etwas aufgegangen ist
    const a=t-b.t0-(b.T+.15)*SEK;if(b.rauch||!b.stufe||b.klein||a<0)continue;b.rauch=true;if(rauch.length>70||a>4*SEK)continue;
    const z=zufall(b.ver*31+7);for(let k=b.stufe===2?5:3;k>0;k--){const w=z()*6.283,r=Math.sqrt(z())*b.R*.5;
      rauch.push({t:b.t0+(b.T+.15)*SEK,x:b.x+Math.cos(w)*r,y:b.y+Math.sin(w)*r*.8+b.R*.06,r:b.R*zwischen(z,.42,.72),vx:zwischen(z,5,12),vy:zwischen(z,-1,4),leben:zwischen(z,7,12),d:zwischen(z,.13,.27),w:z()*6.283});}
  }
}
function leeren(){bomben=[];rauch=[];geplant=0;salute=new Set();}
// Angetippt (Koordinaten der Leinwand): im Himmel geht die Rakete genau dort auf, über den Dächern steigt sie von dort in den Himmel
const TIPP=[["weide",["gold"]],["peonie",["rot","weiss"]],["palme",["gold"]],["doppel",["blau"]],["chrys",["warm"]],["ring",["tuerkis"]],["funkel",["weiss"]],["chrys",["violett","gold"]],["peonie",["gruen"]],["doppel",["gold"]]];
let tipps=0;
function steigen(x,y,t){
  if(getippt.length>=14)return null;   // viele Finger: genug für jeden, ohne dass es stockt
  const z=zufall((t|0)^tipps*7717), [art,farben]=TIPP[tipps++%TIPP.length], unten=y>raum.hor-70, R=zwischen(z,120,165)*eng(), hh=himmelHoch();
  const ziel=unten?raum.hor-hh*zwischen(z,.45,.8):y, zy=raum.gross?Math.max(30,ziel):Math.max(ziel,raum.decke+R*.8), h=raum.hor-zy, b=rakete(z,t,2,unten?Math.min(raum.B-30,Math.max(30,x+zwischen(z,-.14,.14)*h)):x,zy,R,art,farben);
  b.T=.55+.55*Math.sqrt(h/656);b.schweif=1;b.x0=unten?x:x+zwischen(z,-.07,.07)*h;if(unten)b.y0=Math.min(y,raum.H);getippt.push(b);return b;
}

/* ---------- WebGL ---------- */
const KOPF="precision highp float;", ECKE="gl_Position=vec4(p/uB*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);", LICHTER=6;
// Sterne einer Bombe samt Spur. V: 0 Breite, Höhe, Dichte, Zeit · 1 Mitte · 2–4 Drehung · 5 Radius, Luftwiderstand, Sinken, Wind · 6 Alter, Leben, Spur, Streuung ·
// 7 Farbwechsel, Helligkeit, Größe, Funkeln · 8 erste Farbe, Glut · 9 zweite Farbe, Streuung der Spur
const VS_STERN=KOPF+`attribute vec3 aD;attribute vec2 aZ;attribute vec2 aS;uniform vec4 V[10];varying vec3 vF;
void main(){vec4 R=V[5],L=V[6],W=V[7];float A=max(L.x,0.),k=R.y,x=mix(exp(-k*A),exp(-k*max(A-L.z,0.)),aS.x),a=-log(x)/k,u=max(A-a,0.),s=L.z>0.?u/L.z:0.,l=L.y*(.8+.36*aZ.x),e=1.-x,f=a-e/k;
vec2 d=V[2].xy*aD.x+V[3].xy*aD.y+V[4].xy*aD.z,p=V[1].xy+d*(R.x*(1.-L.w*aZ.y)*e)+vec2(R.w,R.z)*f;
p+=vec2(R.w*.4,R.z*.35)*u+vec2(aS.y-.5,fract(aS.y*7.31)-.5)*s*V[9].w;
float an=1.-smoothstep(l*.62,l,a),heiss=exp(-a*7.),q=max(0.,1.-s);
vec3 c=mix(V[8].rgb,V[9].rgb,smoothstep(W.x-.06,W.x+.06,a/l));c=mix(c,vec3(1.,.36,.08),V[8].w*min(1.,.2+s*1.5));c=mix(c,vec3(1.,.93,.82),.8*heiss*q);
float bl=step(.5,fract(sin(dot(vec2(aZ.x*91.7+aS.y*37.,floor(V[0].w*11.+aZ.y*17.)),vec2(12.9898,78.233)))*43758.5453)),w=W.w*(W.w>.9?smoothstep(.2,.38,a/l):min(1.,s*2.5));
vF=c*an*pow(q,1.6)*mix(1.,bl*1.9,w)*W.y*(1.+1.2*heiss)*smoothstep(.008,.22,A);
gl_Position=an<=0.?vec4(2.,2.,0.,1.):vec4(p/V[0].xy*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);gl_PointSize=V[0].z*W.z*(1.-.4*s)*(1.+.4*heiss);}`;
const FS_PUNKT=`precision mediump float;varying vec3 vF;void main(){vec2 q=gl_PointCoord*2.-1.;float r=max(0.,1.-dot(q,q));vec3 c=min(vF*r*r,1.);gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));}`;
const FS_KOPF=`precision mediump float;varying vec3 vF;void main(){vec2 q=gl_PointCoord*2.-1.;float r=dot(q,q),w=max(0.,1.-r),k=exp(-r*26.);vec3 c=min(mix(vF,vec3(max(vF.r,max(vF.g,vF.b))),.45*k)*(1.25*k+.1*w*w*w),1.);gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));}`;
// fertig gerechnete Punkte (Ferne, Batterien, steigende Raketen), alle in einem Aufruf
const VS_PUNKT=KOPF+`attribute vec3 aP;attribute vec3 aF;uniform vec2 uB;uniform float uD;varying vec3 vF;void main(){vec2 p=aP.xy;vF=aF;${ECKE}gl_PointSize=aP.z*uD;}`;
// weiche Scheine (Blitz, Schein) und Rauchwolken: Vierecke
const VS_BILD=KOPF+`attribute vec4 aP;attribute vec4 aF;uniform vec2 uB;varying vec2 vU;varying vec4 vF;void main(){vec2 p=aP.xy;vU=aP.zw;vF=aF;${ECKE}}`;
const FS_SCHEIN=`precision mediump float;varying vec2 vU;varying vec4 vF;void main(){float r=max(0.,1.-dot(vU,vU));vec3 c=min(vF.rgb*r*r*r,1.);gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));}`;
const FS_RAUCH=`precision mediump float;varying vec2 vU;varying vec4 vF;uniform sampler2D uN;void main(){float d=texture2D(uN,vU).a*vF.a;vec3 c=min(vF.rgb,1.)*d;gl_FragColor=vec4(c,max(d*.8,max(c.r,max(c.g,c.b))));}`;
// Flächen: Dunst über der Stadt (von unten vom Stadtlicht, sonst vom Feuerwerk beleuchtet) und die Stadt selbst
const VS_FELD=KOPF+`attribute vec2 aE;uniform vec2 uB;uniform vec4 uR;varying vec2 vP,vT;void main(){vec2 p=mix(uR.xy,uR.zw,aE);vP=p;vT=aE;${ECKE}}`;
const LICHT=`uniform vec4 uQ[${LICHTER}];uniform vec3 uK[${LICHTER}];`;
const FS_DUNST=KOPF+`varying vec2 vP;uniform sampler2D uN;uniform vec4 uD;${LICHT}
void main(){float y=max(0.,(uD.x-vP.y)/uD.z),n=texture2D(uN,vP*vec2(.00105,.0021)+vec2(uD.w,0.)).r*.62+texture2D(uN,vP*vec2(.0029,.0052)-vec2(uD.w*1.9,.3)).r*.38;
float d=uD.y*exp(-y*y*2.4)*smoothstep(.16,.8,n+.34*(1.-y));vec3 l=mix(vec3(.46,.37,.33),vec3(.2,.19,.23),min(1.,y*1.15));
for(int i=0;i<${LICHTER};i++){vec2 v=(vP-uQ[i].xy)/uQ[i].z;l+=uK[i]*.62/(1.+dot(v,v)*2.2);}
vec3 c=min(l,1.)*d;gl_FragColor=vec4(c,max(d*.82,max(c.r,max(c.g,c.b))));}`;
const FS_STADT=KOPF+`varying vec2 vP,vT;uniform sampler2D uS;uniform float uHell;${LICHT}
void main(){vec4 s=texture2D(uS,vT);if(uHell<=0.){gl_FragColor=vec4(0.,0.,0.,s.a);}else{vec3 l=vec3(0.);
for(int i=0;i<${LICHTER};i++){vec2 v=(vP-uQ[i].xy)/(uQ[i].z*2.);l+=uK[i]/(1.+dot(v,v)*1.6);}
vec3 c=min(s.rgb*l*uHell,1.);gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));}}`;

let g=null, lw=null, P=null, dichte=1.5, tStadt=null, tRauch=null, tDunst=null, puffer={}, folge=null, eck=null, drift=0, zuletzt=0, KU=[];
function programm(vs,fs){
  const p=g.createProgram();
  for(const [art,q] of [[g.VERTEX_SHADER,vs],[g.FRAGMENT_SHADER,fs]]){const s=g.createShader(art);g.shaderSource(s,q);g.compileShader(s);g.attachShader(p,s);
    if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw new Error(g.getShaderInfoLog(s)||"Shader");}
  g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS))throw new Error(g.getProgramInfoLog(p)||"Programm");
  const o={p,u:{},a:{}};
  for(let i=0,n=g.getProgramParameter(p,g.ACTIVE_UNIFORMS);i<n;i++){const x=g.getActiveUniform(p,i).name.replace(/\[0\]$/,"");o.u[x]=g.getUniformLocation(p,x);}
  for(let i=0,n=g.getProgramParameter(p,g.ACTIVE_ATTRIBUTES);i<n;i++){const x=g.getActiveAttrib(p,i).name;o.a[x]=g.getAttribLocation(p,x);}
  return o;
}
// gleichmäßig verteilte Richtungen auf der Kugel, dazu zwei Zufallszahlen (gemischt, damit auch die ersten n gleichmäßig liegen)
function kugel(n,z){
  const l=[];for(let i=0;i<n;i++){const y=1-2*(i+.5)/n,r=Math.sqrt(1-y*y),w=i*2.39996323;l.push([Math.cos(w)*r+zwischen(z,-.05,.05),y+zwischen(z,-.05,.05),Math.sin(w)*r,z(),z()]);}
  for(let i=n-1;i>0;i--){const j=Math.floor(z()*(i+1));[l[i],l[j]]=[l[j],l[i]];}
  return l;
}
function speicher(daten,art){const b=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,daten,art||g.STATIC_DRAW);return b;}
function sternPuffer(richtungen,m,z){   // je Stern m Punkte entlang der Spur: Richtung (3), Zufall (2), Stelle, Zufall
  const a=new Float32Array(richtungen.length*m*7);let i=0;
  for(const d of richtungen)for(let j=0;j<m;j++){a.set([...d,m>1?Math.min(1,(j+(j?z():0))/m):0,z()],i);i+=7;}
  return speicher(a);
}
function textur(quelle,wdh){
  const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,quelle);
  for(const w of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D,w,wdh?g.REPEAT:g.CLAMP_TO_EDGE);
  for(const f of [g.TEXTURE_MIN_FILTER,g.TEXTURE_MAG_FILTER])g.texParameteri(g.TEXTURE_2D,f,g.LINEAR);
  return t;
}
// Rauschen aus mehreren Schichten, nahtlos wiederholbar (gr×gr Bildpunkte)
function rauschen(gr,z,start,stufen){
  const f=new Float32Array(gr*gr);let ges=0;
  for(let s=0,n=start,st=1;s<stufen;s++,n*=2,st*=.55){ges+=st;const w=Float32Array.from({length:n*n},z);
    for(let y=0;y<gr;y++)for(let x=0;x<gr;x++){const u=x/gr*n,v=y/gr*n,i=Math.floor(u),j=Math.floor(v),p=weich(u-i),q=weich(v-j),i2=(i+1)%n,j2=(j+1)%n;
      f[y*gr+x]+=st*((w[j*n+i]*(1-p)+w[j*n+i2]*p)*(1-q)+(w[j2*n+i]*(1-p)+w[j2*n+i2]*p)*q);}}
  for(let i=0;i<f.length;i++)f[i]/=ges;
  return f;
}
function bildAus(gr,fn){const c=document.createElement("canvas");c.width=c.height=gr;const k=c.getContext("2d"),d=k.createImageData(gr,gr);for(let i=0;i<gr*gr;i++)fn(d.data,i);k.putImageData(d,0,0);return c;}
function einrichten(){
  const z=zufall(20261231), pa=kugel(14,z), ri=Array.from({length:52},(_,i)=>[Math.cos(i/52*6.2832),Math.sin(i/52*6.2832),0,z(),z()]);KU=kugel(150,z);
  P={stern:programm(VS_STERN,FS_PUNKT),kopf:programm(VS_STERN,FS_KOPF),punkt:programm(VS_PUNKT,FS_PUNKT),schein:programm(VS_BILD,FS_SCHEIN),rauch:programm(VS_BILD,FS_RAUCH),dunst:programm(VS_FELD,FS_DUNST),stadt:programm(VS_FELD,FS_STADT)};
  puffer={};for(const [n,l,m] of [["kugel",KU,[1,20,40,90]],["palme",pa,[1,90]],["ring",ri,[1,20]]])for(const k of m)puffer[n+k]=sternPuffer(l,k,z);
  folge=g.createBuffer();eck=speicher(new Float32Array([0,0,1,0,0,1,1,1]));tStadt=null;
  const n1=rauschen(128,z,5,5), n2=rauschen(256,z,4,6);
  tRauch=textur(bildAus(128,(d,i)=>{const x=(i%128)/64-1,y=(i>>7)/64-1,v=Math.max(0,1-Math.sqrt(x*x+y*y))*(.35+1.5*Math.max(0,n1[i]-.22));d[i*4]=d[i*4+1]=d[i*4+2]=255;d[i*4+3]=Math.min(255,255*v*v*1.9);}));
  tDunst=textur(bildAus(256,(d,i)=>{d[i*4]=d[i*4+1]=d[i*4+2]=Math.max(0,Math.min(255,255*(n2[i]-.18)*1.55));d[i*4+3]=255;}),true);
}
const STERN=[["aD",3],["aZ",2],["aS",2]], PUNKT=[["aP",3],["aF",3]], ECKEN=[["aP",4],["aF",4]], FELD=[["aE",2]];
function felder(pr,buf,l){const n=l.reduce((s,x)=>s+x[1],0);let o=0;g.bindBuffer(g.ARRAY_BUFFER,buf);for(const [a,k] of l){const i=pr.a[a];if(i!==undefined){g.enableVertexAttribArray(i);g.vertexAttribPointer(i,k,g.FLOAT,false,n*4,o*4);}o+=k;}}

/* ----- Punkte im Prozessor: viele kleine auf einmal ----- */
const PLATZ=26000;let feld=null, zahl=0;
function punkt(x,y,px,r,gr,b){if(zahl<PLATZ){const i=zahl++*6;feld[i]=x;feld[i+1]=y;feld[i+2]=px;feld[i+3]=r;feld[i+4]=gr;feld[i+5]=b;}}
function kleine(b,a){   // Sterne in der Ferne und der Batterien: dieselbe Flugbahn wie VS_STERN, ohne Spur
  const r=b.a, M=b.M, e=1-Math.exp(-r.k*a), f=a-e/r.k, heiss=Math.exp(-a*7), w=.8*heiss, s0=b.hell*(1+1.2*heiss)*weich((a-.008)/.2), y0=b.y+r.g*b.R*f, x0=b.x+b.R*.05*f;
  for(let i=0;i<r.n;i++){
    const d=KU[(i*7+b.ver)%KU.length], l=b.leben*(.8+.36*d[3]);if(a>=l)continue;
    const s=s0*(1-weich((a/l-.62)/.38)), v=b.R*(1-r.streu*d[4])*e, c=a/l<b.wechsel?b.A:b.C;
    punkt(x0+(d[0]*M[0]+d[1]*M[3]+d[2]*M[6])*v,y0+(d[0]*M[1]+d[1]*M[4]+d[2]*M[7])*v,r.px*(1+.4*heiss),(c[0]*(1-w)+w)*s,(c[1]*(1-w)+w*.93)*s,(c[2]*(1-w)+w*.82)*s);
  }
}
// steigende Rakete: glühende Spur aus Funken, die dort bleiben, wo sie entstanden sind, und langsam sinken; u: Sekunden seit dem Abschuss
function spur(b,u){
  const lang=b.klein?.16:.36, n=b.klein?14:b.stufe===2?90:60, st=lang/n, px=b.klein?1.5:b.stufe===2?1.9:1.6, hell=b.schweif*(b.klein?.55:.9), dx=b.x-b.x0, dy=b.y-b.y0;
  for(let j=Math.floor(u/st),i=0;i<n&&j>=0;i++,j--){
    const v=j*st, alt=u-v, s=alt/lang;if(s>=1)break;
    const q=v/b.T, r=1-q, z=Math.sin((j+b.ver)*127.1)*43758.5453, z1=z-Math.floor(z), z2=(z1*13.7)%1, h=hell*(1-s)**1.8*(.55+.6*z1)*(.45+.55*r), c=Math.min(1,s*1.6), st2=j%5?1.1:5;   // jeder fünfte Funke fliegt weiter weg
    punkt(b.x0+dx*q+b.schlinger*Math.sin(q*7)*r+(z1-.5)*s*st2+3*alt,b.y0+dy*(1-r*r)+(z2-.5)*s*st2+26*alt*alt,px*(1-.35*s),h,h*(.84-.46*c),h*(.6-.5*c));
  }
}
// Helligkeit eines Aufgangs über die Zeit: Blitz, dann glimmend bis zum Verlöschen
const leuchten=(b,a)=>Math.min(1,a/.035)*(1.15*Math.exp(-a*6.5)+.5*Math.max(0,1-a/(b.leben*.95)));
const V=new Float32Array(40), WEISS=[1,.93,.82], ECK=[[-1,-1],[1,-1],[-1,1],[1,-1],[1,1],[-1,1]];

function zeichne(t){
  const {B,H,hor}=raum;drift+=Math.min(.1,Math.max(0,(t-zuletzt)/SEK))*.0042;zuletzt=t;
  const dunst=stand(seit(t)/STD)[5]*(raum.gross?1:.8), alle=[];
  for(const b of [...bomben,...getippt])if(t>=b.t0)alle.push([b,(t-b.t0)/SEK-b.T]);   // [Bombe, Alter seit dem Aufgehen (s)]
  g.viewport(0,0,lw.width,lw.height);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.BLEND);g.disable(g.DEPTH_TEST);
  // Lichtquellen: die hellsten Aufgänge
  const licht=[], uQ=new Float32Array(LICHTER*4), uK=new Float32Array(LICHTER*3);
  for(const [b,a] of alle){if(a<0)continue;const l=leuchten(b,a);if(l>.01)licht.push({b,a,l,s:l*Math.min(1.6,b.R/95)*(b.stufe?1:.5)});}
  licht.sort((x,y)=>y.s-x.s);
  for(let i=0;i<LICHTER;i++){const x=licht[i];uQ[i*4+2]=1;if(!x)continue;const w=Math.exp(-x.a*5)*.6;
    uQ.set([x.b.x,x.b.y+x.b.a.g*x.b.R*x.a*.5,60+x.b.R*1.15],i*4);uK.set([0,1,2].map(j=>(x.b.A[j]*(1-w)+WEISS[j]*w)*x.s*.62),i*3);}
  const starte=p=>{g.useProgram(p.p);if(p.u.uB)g.uniform2f(p.u.uB,B,H);if(p.u.uQ){g.uniform4fv(p.u.uQ,uQ);g.uniform3fv(p.u.uK,uK);}return p;};
  const ablegen=(p,daten,l,art,n)=>{g.bindBuffer(g.ARRAY_BUFFER,folge);g.bufferData(g.ARRAY_BUFFER,daten,g.DYNAMIC_DRAW);felder(p,folge,l);g.drawArrays(art,0,n);};
  const scheine=fern=>{   // Blitz und farbiger Schein
    const f=[], viereck=(x,y,r,c,s)=>{for(const [a,b] of ECK)f.push(x+a*r,y+b*r,a,b,c[0]*s,c[1]*s,c[2]*s,1);};
    for(const x of licht){const b=x.b;if(!b.stufe!==fern)continue;const w=Math.exp(-x.a*13);
      if(w>.02)viereck(b.x,b.y,b.R*(.2+.7*x.a),WEISS,w*(fern?.8:.75));
      viereck(b.x,b.y+b.a.g*b.R*x.a*.4,b.R*(fern?2.2:2.4),b.A,x.l*(fern?.2:.15));}
    if(f.length)ablegen(starte(P.schein),new Float32Array(f),ECKEN,g.TRIANGLES,f.length/8);
  };
  const punkte=()=>{if(!zahl)return;const p=starte(P.punkt);g.uniform1f(p.u.uD,dichte);ablegen(p,feld.subarray(0,zahl*6),PUNKT,g.POINTS,zahl);zahl=0;};
  // 1. die Ferne, davor der Dunst
  g.blendFunc(g.ONE,g.ONE);scheine(true);for(const [b,a] of alle)if(!b.stufe&&a>=0)kleine(b,a);punkte();
  g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
  if(dunst>.005){const p=starte(P.dunst), hoch=Math.min(330,himmelHoch()*.62);g.uniform4f(p.u.uR,0,Math.max(0,hor-hoch*1.45),B,Math.min(H,hor+50));g.uniform4f(p.u.uD,hor+30,dunst,hoch,drift%1000);
    g.bindTexture(g.TEXTURE_2D,tDunst);felder(p,eck,FELD);g.drawArrays(g.TRIANGLE_STRIP,0,4);}
  // 2. Rauch der näheren Bomben, beleuchtet von denen, die gerade brennen
  const f=[];
  for(const w of rauch){
    const a=(t-w.t)/SEK, q=a/w.leben;if(a<0||q>=1)continue;
    const r=w.r*(.55+.75*Math.sqrt(q)), x=w.x+w.vx*a, y=w.y+w.vy*a, d=w.d*Math.min(1,a/.5)*(1-q)*(1-q), c=[.1,.1,.125], co=Math.cos(w.w+a*.05)*r, si=Math.sin(w.w+a*.05)*r;
    for(const l of licht.slice(0,LICHTER)){const dx=(x-l.b.x)/(l.b.R*1.3+40),dy=(y-l.b.y)/(l.b.R*1.3+40),s=l.s*.55/(1+2.4*(dx*dx+dy*dy));for(let j=0;j<3;j++)c[j]+=l.b.A[j]*s;}
    for(const [i,j] of ECK)f.push(x+i*co-j*si,y+i*si+j*co,(i+1)/2,(j+1)/2,c[0],c[1],c[2],d);
  }
  if(f.length){const p=starte(P.rauch);g.bindTexture(g.TEXTURE_2D,tRauch);ablegen(p,new Float32Array(f),ECKEN,g.TRIANGLES,f.length/8);}
  // 3. steigende Raketen, Batterien und die näheren Bomben (erst alle Spuren, dann die Sterne)
  g.blendFunc(g.ONE,g.ONE);scheine(false);
  for(const [b,a] of alle){if(!b.stufe)continue;if(a<0)spur(b,a+b.T);else if(b.klein)kleine(b,a);}
  punkte();
  for(const kopf of [false,true]){
    const p=starte(kopf?P.kopf:P.stern);
    for(const [b,a] of alle){
      if(!b.stufe||b.klein||a<0||!kopf&&b.a.m===1)continue;
      const r=b.a, px=r.px*Math.max(.62,Math.min(1.15,b.R/120)), n0=r.satz==="kugel"?r.n*Math.min(1,Math.max(.4,b.R/120)):r.n;
      felder(p,puffer[r.satz+(kopf?1:r.m)],STERN);
      for(const innen of b.kern?[false,true]:[false]){
        const R=innen?b.kern.R:b.R, A=innen?b.kern.farbe:b.A, C=innen?A:b.C, M=b.M;
        V.set([B,H,dichte,t%6e4/SEK, b.x,b.y,0,0, M[0],M[1],M[2],0, M[3],M[4],M[5],0, M[6],M[7],M[8],0, R,r.k,r.g*b.R,b.R*.05, a,b.leben,kopf?0:r.spur,r.streu,
          b.wechsel,b.hell*(kopf?r.kopf:1),px*(kopf?5.2:1),r.funkel, A[0],A[1],A[2],r.glut, C[0],C[1],C[2],b.R*.045]);
        g.uniform4fv(p.u.V,V);g.drawArrays(g.POINTS,0,Math.round(n0*(innen?.6:1))*(kopf?1:r.m));
      }
    }
  }
  // 4. die Stadt: deckt ab, was hinter ihr liegt, und wird angestrahlt
  if(tStadt){const p=starte(P.stadt);g.uniform4f(p.u.uR,0,H-tStadt.h,B,H);g.bindTexture(g.TEXTURE_2D,tStadt.t);felder(p,eck,FELD);
    g.blendFunc(g.ZERO,g.ONE_MINUS_SRC_ALPHA);g.uniform1f(p.u.uHell,0);g.drawArrays(g.TRIANGLE_STRIP,0,4);
    if(licht.length){g.blendFunc(g.ONE,g.ONE);g.uniform1f(p.u.uHell,1);g.drawArrays(g.TRIANGLE_STRIP,0,4);}}
  return alle.some(([b,a])=>b.stufe&&!b.klein&&(a>=0||b.stufe===2));   // bewegt sich gerade etwas Großes?
}

/* ---------- Umriss der Stadt: dieselben Bilder wie im Panorama, an derselben Stelle ---------- */
const EBENEN=[[".fe","fern"],[".ol","oly"],[".ki","kirchen"],[".na","nah"]];
let bilder=null, umriss="";
const bilderLaden=()=>bilder||(bilder=Promise.all(EBENEN.map(([,n])=>new Promise(r=>{const b=new Image();b.onload=()=>(b.decode?b.decode():Promise.resolve()).then(()=>r(b),()=>r(b));b.onerror=()=>{bilder=null;r(null);};b.src="img/pano-"+n+"-grau-3.webp";}))));
// Lage der Ebenen auf der Leinwand; ändert sie sich (Fenster, Größe der Türme, Kirchen blenden aus), wird der Umriss neu gezeichnet
const lage=()=>{const o=lw.getBoundingClientRect();return EBENEN.map(([q])=>{const e=lw.parentElement.querySelector(q),r=e.getBoundingClientRect(),s=getComputedStyle(e);return [r.left-o.left,r.top-o.top,r.width,r.height,s.display==="none"?0:+s.opacity].map(x=>Math.round(x*10)/10);});};
async function stadt(sofort){
  const L=lage(), sig=JSON.stringify([L,raum.B,raum.H,dichte]);if(sig===umriss&&!sofort)return;umriss=sig;
  const l=await bilderLaden();if(!g||sig!==umriss)return;
  const hoch=Math.min(raum.H,420), c=document.createElement("canvas"), d=Math.min(2,dichte*1.34), k=c.getContext("2d");c.width=Math.round(raum.B*d);c.height=Math.round(hoch*d);k.scale(d,d);
  L.forEach(([x,y,b,h,o],i)=>{if(l[i]&&b&&o){k.globalAlpha=o;k.drawImage(l[i],x,y-(raum.H-hoch),b,h);}});
  if(tStadt)g.deleteTexture(tStadt.t);tStadt={t:textur(c),h:hoch};
}

/* ---------- Betrieb ---------- */
// Feinheit nach der Größe der Leinwand (höchstens gut 2 Mio. Bildpunkte); kommen die Bilder zu langsam, geht sie in zwei Stufen herunter, dann
// bleibt es bei 30 Bildern je Sekunde. Ist selbst das zu viel (kein Grafikchip), hört das Feuerwerk auf – die Seite geht vor.
let uhr=Date.now, takt=0, stufe=0, letztes=0, lebhaft=false, traege=0, gemessen=0, summe=0, vorher=0, gedeckelt=false, geprueft=0, zuSehen=false, geht=null, letzteZeit=NaN;
const feinheit=()=>Math.min(2,window.devicePixelRatio||1,Math.sqrt(23e5/Math.max(1,raum.B*raum.H)))*[1,.74,.55,.55][stufe];
function messen(){   // Leinwand an ihren Platz anpassen
  const r=lw.getBoundingClientRect(), b=Math.round(r.width), h=Math.round(r.height);if(!b||!h)return false;
  const o=lw.parentElement.getBoundingClientRect(), hor=Math.round(o.bottom-r.top)-95, gross=lw.classList.contains("gross"), decke=gross?Math.round(h*.07):14;
  if(b!==raum.B||h!==raum.H||hor!==raum.hor||gross!==raum.gross){raum={B:b,H:h,hor,decke,gross};leeren();getippt=[];}
  const d=feinheit(), w=Math.round(b*d), hh=Math.round(h*d);if(lw.width!==w||lw.height!==hh){lw.width=w;lw.height=hh;dichte=d;}
  return true;
}
function bild(t){vormerken(t);lebhaft=zeichne(t);}
function lauf(ts){
  takt=requestAnimationFrame(lauf);
  const t=uhr(), pause=ts-letztes;if(t===letzteZeit||pause<(lebhaft&&stufe<3?12:28))return;   // nur Fernes zu sehen: 30 Bilder je Sekunde genügen
  if(ts-geprueft>900){geprueft=ts;zuSehen=messen();if(zuSehen)stadt();}
  if(!zuSehen)return;
  letztes=ts;letzteZeit=t;
  try{bild(t);}catch(e){console.warn("Feuerwerk:",e&&e.message);geht=false;return aus();}
  if(!lebhaft||pause>400)return;   // Pausen (Seite war nicht zu sehen) zählen nicht
  gemessen++;summe+=pause;if(pause>27)traege++;
  if(gemessen<80)return;
  const mittel=summe/gemessen, langsam=traege>gemessen*.5;gemessen=traege=summe=0;if(!langsam)return;
  if(stufe>=3){if(mittel>110){geht=false;aus();}return;}
  // Brachte die gröbere Stufe nichts, zeigt das Gerät von sich aus nur 30 Bilder je Sekunde (Stromsparmodus): dann doch wieder fein
  if(mittel<45&&gedeckelt)return;
  if(mittel<45&&stufe&&mittel>vorher*.85){gedeckelt=true;stufe--;}else{vorher=mittel;stufe++;}
  messen();stadt(true);
}
// Leinwand in #pano anlegen (gross: Bühne über den ganzen Schirm, sonst nur der freie Himmel über der Stadt); false: geht hier nicht
function an(pano,{gross=false,oben=0,zeit=Date.now}={}){
  uhr=zeit;if(geht===false||!pano)return false;
  if(!lw){
    const c=document.createElement("canvas");c.className="fw";c.setAttribute("aria-hidden","true");
    try{g=c.getContext("webgl",{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,powerPreference:"low-power"});if(!g)throw new Error("kein WebGL");
      feld=feld||new Float32Array(PLATZ*6);einrichten();}
    catch(e){console.warn("Feuerwerk:",e&&e.message);g=null;geht=false;return false;}
    c.addEventListener("webglcontextlost",e=>{e.preventDefault();if(lw===c)aus();});   // der nächste Aufruf (alle 10 s) fängt neu an
    lw=c;pano.append(c);umriss="";raum={B:0,H:0,hor:0,decke:0,gross:true};
  }
  geht=true;lw.style.display="";lw.classList.toggle("gross",gross);lw.style.setProperty("--o",(gross?0:Math.round(oben))+"px");
  zuSehen=messen();if(zuSehen)stadt();if(!takt){letztes=0;letzteZeit=NaN;takt=requestAnimationFrame(lauf);}
  return true;
}
function ruhen(){cancelAnimationFrame(takt);takt=0;if(lw)lw.style.display="none";}   // gerade nicht zu sehen (andere Seite): steht bereit, rechnet nichts
function aus(){
  cancelAnimationFrame(takt);takt=0;if(!lw)return;
  const c=lw, e=g.getExtension("WEBGL_lose_context");lw=null;c.remove();if(e)e.loseContext();g=null;P=null;tStadt=null;umriss="";leeren();getippt=[];lebhaft=false;
}
// Rakete antippen (Koordinaten im Fenster)
function zuenden(x,y){if(!takt)return false;const r=lw.getBoundingClientRect();return !!steigen(x-r.left,y-r.top,uhr());}
window.feuerwerk={fenster,mitternacht,seit,jahr,ORTE,SALUT,an,aus,ruhen,zuenden,bild,
  get geht(){return geht!==false&&!matchMedia("(prefers-reduced-motion:reduce)").matches;},get laeuft(){return !!takt;},
  get stand(){return {...raum,bomben:bomben.length,getippt:getippt.length,rauch:rauch.length,stufe,dichte};}};
})();
