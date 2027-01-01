// Himmel der großen Musik-Ansicht (app/musikansicht.js muHimmelMalen): das Panorama im Licht des Titelbilds. farbenAus liest die Farben des Bildes,
// malen zeichnet damit den Abendhimmel und die getönte Stadt auf eine Leinwand – die Bilder sind die des Nachthimmels der Seite
// (js/skin.js panoBilder). Ohne Titelbild und in der Pause: NACHT, die gewöhnliche Nacht. Alles rechnet das Gerät selbst, ohne Abruf.
(function(){
"use strict";
const klemm=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
// ---------- Farbraum OKLab [Helligkeit, a, b]: gleichmäßig für das Auge, Mischungen werden nicht schmutzig
const zuLin=c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}, zuGam=c=>Math.round(255*klemm(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055));
function lab(r,g,b){
  r=zuLin(r);g=zuLin(g);b=zuLin(b);
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];
}
function rgb([L,a,b]){
  const l=(L+.3963377774*a+.2158037573*b)**3,m=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3;
  return [4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s].map(zuGam);
}
const css=(c,al=1)=>{const [r,g,b]=rgb(c);return al<1?`rgba(${r},${g},${b},${al})`:`rgb(${r},${g},${b})`;};
const satt=c=>Math.hypot(c[1],c[2]), misch=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const winkel=(c,d)=>{const a=Math.atan2(c[2],c[1])-Math.atan2(d[2],d[1]);return Math.abs(Math.atan2(Math.sin(a),Math.cos(a)))/Math.PI;};   // Abstand der Farbtöne, 0 bis 1
const ton=(c,L,max,min=0)=>{const s=satt(c)||1e-6,z=klemm(s,min,max);return [L,c[1]/s*z,c[2]/s*z];};   // Helligkeit setzen, Sättigung begrenzen, Farbton behalten
function leinwand(w,h){const c=document.createElement("canvas");c.width=w;c.height=h;return c;}

// ---------- Farben eines Titelbilds: {stufen: Himmel von oben nach unten, haupt, licht: Horizont und Akzent}
function farbenAus(bild){
  const n=44,x=leinwand(n,n).getContext("2d",{willReadFrequently:true});x.drawImage(bild,0,0,n,n);
  const d=x.getImageData(0,0,n,n).data,P=[];for(let i=0;i<d.length;i+=4)P.push(lab(d[i],d[i+1],d[i+2]));
  // sechs Farbgruppen (k-means); Startfarben: jeweils der Punkt, der den bisherigen am unähnlichsten ist. Farbton zählt mehr als Helligkeit
  const ab=(a,b)=>(a[0]-b[0])**2*.6+(a[1]-b[1])**2*4+(a[2]-b[2])**2*4;
  let M=[P[0]],G=[];
  while(M.length<6){let w=0,wer=P[0];for(const p of P){const e=Math.min(...M.map(m=>ab(p,m)));if(e>w){w=e;wer=p;}}M.push(wer);}
  for(let r=0;r<12;r++){
    G=M.map(()=>({n:0,s:[0,0,0]}));
    for(const p of P){let k=0,w=Infinity;M.forEach((m,i)=>{const e=ab(p,m);if(e<w){w=e;k=i;}});const g=G[k];g.n++;for(let i=0;i<3;i++)g.s[i]+=p[i];}
    M=G.map((g,i)=>g.n?g.s.map(v=>v/g.n):M[i]);
  }
  const K=M.map((m,i)=>({c:m,w:G[i].n/P.length})).filter(k=>k.w>.004);
  if(Math.max(...K.map(k=>satt(k.c)*Math.sqrt(k.w)))<.018)   // Schwarz-Weiß-Bild: silbernes Mondlicht
    return {stufen:[[.4,-.004,-.022],[.6,-.003,-.02],[.82,0,-.012]],haupt:[.4,-.004,-.022],licht:[.82,0,-.012],grau:true};
  const beste=(l,wert)=>l.reduce((a,k)=>{const s=wert(k);return s>a.s?{s,c:k.c}:a;},{s:-1}).c;
  const haupt=beste(K,k=>k.w*(.2+satt(k.c)*5));
  const licht=beste(K,k=>(satt(k.c)+.02)*(.15+k.c[0]**2)*k.w**.35*(1+1.4*winkel(k.c,haupt)));   // hell und kräftig, gern als Gegenfarbe
  // dazwischen die kräftigen Farben von dunkel nach hell; kleine Flecken und Gegenfarben bleiben weg
  const T=K.filter(k=>k.c!==licht&&k.w>.05&&(satt(k.c)>.03||k.w>.25)&&k.c[0]<licht[0]+.05).filter(k=>winkel(k.c,haupt)<.42||k.w>.2).sort((p,q)=>p.c[0]-q.c[0]).map(k=>k.c);
  return {stufen:[...(T.length?T:[haupt]),licht],haupt,licht};
}
const NACHT={stufen:[[.25,-.006,-.055],[.4,-.004,-.06],[.62,.004,-.045]],haupt:[.3,-.005,-.06],licht:[.55,.005,-.05],nacht:true};
const akzent=f=>css(ton(f.licht,.86,.1));   // Knöpfe, Balken, Räume
const kachel=f=>[css(ton(f.haupt,.33,.085)),css(ton(f.stufen[0],.23,.06))];   // Verlauf der Kachel auf der Übersicht

// ---------- Himmel: Farben des Liedes auf festen Helligkeiten – oben immer dunkel genug für die Schrift, zum Horizont hell
const LEITER=[[0,.165,.062,.028],[.34,.255,.092,.045],[.62,.39,.112,.055],[.84,.59,.112,.055],[1,.80,.1,.042]];   // Stelle, Helligkeit, Sättigung höchstens und mindestens
function leiter(f){
  const S=f.stufen,n=S.length-1;
  return LEITER.map(([p,L,max,min])=>{const u=p**.9*n,i=Math.min(n-1,Math.floor(u)),c=misch(S[i],S[i+1],u-i);return [p,f.nacht?ton(c,L*.72,.055):ton(c,L,max,f.grau?0:min)];});
}
// Zwischenwerte der Leiter ohne Knick (kubisch, Steigung aus den Nachbarn)
function glatt(L,p){
  let i=0;while(i<L.length-2&&p>L[i+1][0])i++;
  const st=j=>{const a=L[Math.max(0,j-1)],b=L[Math.min(L.length-1,j+1)];return a[1].map((v,q)=>(b[1][q]-v)/(b[0]-a[0]));};
  const [p0,c0]=L[i],[p1,c1]=L[i+1],h=p1-p0,u=klemm((p-p0)/h),m0=st(i),m1=st(i+1),u2=u*u,u3=u2*u;
  return c0.map((v,q)=>(2*u3-3*u2+1)*v+(u3-2*u2+u)*h*m0[q]+(3*u2-2*u3)*c1[q]+(u3-u2)*h*m1[q]);
}
let kornBild=null;   // feines Korn gegen Streifen im Verlauf
function korn(){
  if(kornBild)return kornBild;
  const c=leinwand(160,160),x=c.getContext("2d"),d=x.createImageData(160,160);let s=9;
  for(let i=0;i<d.data.length;i+=4){s=s*16807%2147483647;d.data[i]=d.data[i+1]=d.data[i+2]=s%2?255:0;d.data[i+3]=2+s%4;}
  x.putImageData(d,0,0);return kornBild=c;
}
// Bilder des Nachthimmels, einmal geladen: {wolken, alpen, fern, oly, kirchen, nah, sterne}; fehlt eines, bleibt seine Ebene weg
let geladen=null;
function bilder(){
  return geladen=geladen||Promise.all(panoBilder("nacht").map(u=>new Promise(fertig=>{
    const b=new Image(),name=/pano-([a-z]+)/.exec(u)[1];b.onload=()=>fertig([name,b]);b.onerror=()=>fertig([name,null]);b.src=u;
  }))).then(l=>{if(l.some(([,b])=>!b))geladen=null;return Object.fromEntries(l);});   // Lücke: beim nächsten Mal noch einmal
}
// cv: Leinwand · f: Farben · o: {bilder, breite, hoehe, k: Bildpunkte je CSS-Punkt, turm, kirche: Größen wie --st-o/--st-r der Seite, sonne: Licht am Horizont, Anteil der Breite}
function malen(cv,f,o){
  const k=o.k,W=o.breite,H=o.hoehe,B=o.bilder,x=cv.getContext("2d"),hor=H-95,L=leiter(f);
  cv.width=Math.round(W*k);cv.height=Math.round(H*k);x.setTransform(k,0,0,k,0,0);
  const g=x.createLinearGradient(0,0,0,hor);for(let i=0;i<=40;i++)g.addColorStop(i/40,css(glatt(L,i/40)));x.fillStyle=g;x.fillRect(0,0,W,H);
  // Licht hinter dem Horizont
  const gx=W*o.sonne,s=ton(f.licht,f.nacht?.5:.9,.1),r=x.createRadialGradient(gx,hor+10,0,gx,hor+10,Math.max(W,900)*.62);
  r.addColorStop(0,css(s,f.nacht?.22:.62));r.addColorStop(.35,css(s,f.nacht?.1:.24));r.addColorStop(1,css(s,0));
  x.save();x.translate(0,hor+10);x.scale(1,.42);x.translate(0,-(hor+10));x.fillStyle=r;x.fillRect(-W,-H*3,W*3,H*6);x.restore();
  // Wolkenschleier und Sterne wie auf der Seite
  if(B.wolken){const w=B.wolken,q=Math.max(W/w.width,H/w.height);x.globalCompositeOperation="soft-light";x.globalAlpha=.8;x.drawImage(w,(W-w.width*q)/2,H-w.height*q,w.width*q,w.height*q);x.globalCompositeOperation="source-over";}
  if(B.sterne){x.globalAlpha=f.nacht?.9:.5;for(let i=0;i<W;i+=1180)x.drawImage(B.sterne,i,0,1180,500);}
  x.globalAlpha=1;
  // Ebenen der Stadt: auf einer Hilfsleinwand (nur der untere Streifen) den Farbton des Liedes auflegen [Farbe, Anteil], dann Licht vom Horizont
  const hoch=Math.min(H,Math.ceil(Math.max(225,300*o.kirche,95+205*o.turm)+1)),ab=H-hoch,T=leinwand(cv.width,Math.ceil(hoch*k)),t=T.getContext("2d");
  const ebene=(b,ex,ey,ew,eh,farbe,stark,hell)=>{
    if(!b)return;
    t.setTransform(1,0,0,1,0,0);t.globalCompositeOperation="source-over";t.globalAlpha=1;t.clearRect(0,0,T.width,T.height);t.setTransform(k,0,0,k,0,-ab*k);
    t.drawImage(b,ex,ey,ew,eh);
    for(const [art,c,a] of [["color",farbe,stark],["soft-light",ton(f.licht,.85,.12),hell]]){t.globalCompositeOperation=art;t.globalAlpha=a;t.fillStyle=css(c);t.fillRect(ex,ey,ew,eh);}
    t.globalAlpha=1;t.globalCompositeOperation="destination-in";t.drawImage(b,ex,ey,ew,eh);
    x.setTransform(1,0,0,1,0,0);x.drawImage(T,0,ab*k);x.setTransform(k,0,0,k,0,0);
  };
  const bw=Math.max(2400,W),bx=Math.min(W/2-1200,0),mi=ton(glatt(L,.74),.5,.12,f.nacht||f.grau?0:.05),ha=ton(f.haupt,.5,.11);
  ebene(B.alpen,bx,H-83-142,bw,142,mi,.72,.55);
  const du=x.createLinearGradient(0,hor-95,0,hor+34),dc=misch(L[3][1],L[4][1],.35);   // Dunst über der Ebene
  du.addColorStop(0,css(dc,0));du.addColorStop(.78,css(dc,f.nacht?.08:.3));du.addColorStop(1,css(dc,0));x.fillStyle=du;x.fillRect(0,hor-95,W,140);
  ebene(B.fern,bx,H-160,bw,160,mi,.55,.35);
  ebene(B.oly,0,H-95-205*o.turm,600*o.turm,300*o.turm,ha,.5,.35);
  ebene(B.kirchen,W-450*o.kirche,H-300*o.kirche,450*o.kirche,300*o.kirche,ha,.3,.12);
  ebene(B.nah,bx,H-90,bw,90,ha,.5,.15);
  T.width=T.height=0;   // gibt den Speicher gleich frei (iPad)
  x.setTransform(1,0,0,1,0,0);x.fillStyle=x.createPattern(korn(),"repeat");x.fillRect(0,0,cv.width,cv.height);x.setTransform(k,0,0,k,0,0);
  // ruhiger Grund für die Schrift oben und unten
  for(const [y,h,von,bis] of [[0,H*.3,.34,0],[H-70,70,0,.5]]){const v=x.createLinearGradient(0,y,0,y+h);v.addColorStop(0,`rgba(4,6,14,${von})`);v.addColorStop(1,`rgba(4,6,14,${bis})`);x.fillStyle=v;x.fillRect(0,y,W,h);}
}
window.MuHimmel={farbenAus,malen,bilder,akzent,kachel,NACHT};
})();
