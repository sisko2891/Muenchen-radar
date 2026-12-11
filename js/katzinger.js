/* ---------- Katzinger, der Hausgeist (Übersicht) ----------
   Eine Strichfigur, die dort auftaucht, wo gerade etwas los ist – immer nur an einer Stelle:
     Nachtanzeige      schläft auf der Uhr
     Fenster offen     linst frierend über den Hinweis „Fenster offen“
     S4 verspätet      sitzt neben den Abfahrten und tippt auf die Uhr (Abfahrtszeile: ab +3 min, Ausfall, endet vorher;
                       tagsüber nur die S4-Kachel: ab +5 min, nächste fällt aus oder endet vorher)
     Futter fällig     sitzt mit leerem Napf auf dem Futter-Knopf
     Besuchsmodus      winkt auf dem Klo-Knopf
     Robby saugt       fährt unter der Robby-Karte mit
     Wetterhinweis     hängt am Hinweis unter der Uhr (Glätte, amtliche Warnung)
     sonst             liegt eingerollt in der Zeile des wärmsten Raums
   In dieser Reihenfolge; die erste Stelle, an der Platz ist, gewinnt.
   Haben beide frei (du: frei/Urlaub, sie: frei/Urlaub/Feiertag/Wochenende – Homeoffice und krank zählen nicht), sitzen statt
   des ruhenden Katzinger zwei Katzen in den Farben der beiden auf der Karte „Heute“ – je nach Tageszeit, Wetter und Kalender:
   nachts schlafend, morgens mit Tassen, bei Regen unter einem Schirm, bei Sonne ab 20° mit Sonnenbrille, mit Popcorn (Kino/Film
   im Kalender), Hütchen (Geburtstag/Feier) oder Kopfhörern (Konzert). Ist der nächste gemeinsame freie Tag in „Nächste Tage“
   zu sehen, warten die zwei klein in dessen Zeile.
   Zur Jahreszeit trägt er etwas auf dem Kopf (die zwei Katzen ebenso, außer mit Hütchen oder Kopfhörern): 1.–26. Dezember eine
   Weihnachtsmütze, an Halloween (31.10.) einen Kürbis, von Karfreitag bis Ostermontag ein Osterei, zur Wiesn einen Trachtenhut,
   an Silvester und Neujahr und wenn heute ein Geburtstag im Kalender steht ein Hütchen. Nicht in der Nachtanzeige.
   Er verdeckt nichts: Vor dem Zeichnen wird geprüft, ob die Stelle frei von Text, Knöpfen und Kästen ist (hindernisse, passt);
   sonst rückt er an der Kante entlang, wird kleiner oder bleibt weg. Er liest nur, was die Übersicht ohnehin zeigt, sendet
   nichts und ist nicht antippbar. Ohne PIN-Daten und im Besuchsmodus gibt es die zwei Katzen nicht (sie verrieten den Dienstplan).
   Aufruf: kzBald() nach jedem Zeichnen der Übersicht (app.js), dazu bei neuer Größe. Aussehen: index.html (Abschnitt Katzinger). */
(()=>{
"use strict";
const TINTE="#e6ecf7", BLAU="#86b8ff", GRUEN="#63d6a0", ROSA="#ff9db5", GOLD="#f2c14e", ROT="#ff6b6b", KUERBIS="#ffa24a";
const KOPF="l4-32 24 16q24-8 48 0l24-16 4 32", SAUM="q-8.7 12-17.3 0q-8.7 12-17.3 0q-8.7 12-17.4 0q-8.7 12-17.3 0q-8.7 12-17.3 0q-8.7 12-17.4 0";
const HERZ="M0 9L-9 0A6.4 6.4 0 0 1 0-6A6.4 6.4 0 0 1 9 0Z";
const AKZENT={ruhig:"#8fd6ff",genervt:"#ff8f8f",friert:"#8fd6ff",feiert:GOLD,besuch:"#ffb070",schlaeft:"#b9b4ff",hunger:"#ffb070",bang:"#ffb070",froh:ROSA,musik:"#c9a0ff",sonne:GOLD,robby:"#6fe0cf"};
let nr=0;

/* ----- Zeichnung: Einheit = Kopf 104 breit; Anker = der Punkt der Figur, der auf der Kante sitzt ----- */
function gesicht(st,a,o){
  const bx=(o.bl?.[0]||0)*3, by=(o.bl?.[1]||0)*3, p=d=>`<path d="${d}"/>`;
  const pkt=(r=5)=>`<circle cx="${82+bx}" cy="${84+by}" r="${r}" fill="currentColor" stroke="none"/><circle cx="${118+bx}" cy="${84+by}" r="${r}" fill="currentColor" stroke="none"/>`;
  const A={ruhig:pkt(),froh:p("M74 87q8-10 16 0M110 87q8-10 16 0"),zu:p("M74 83q8 7 16 0M110 83q8 7 16 0"),friert:p("M74 79l11 6-11 6M126 79l-11 6 11 6"),
    genervt:`<path d="M72 73l20 7M128 73l-20 7" stroke="${a}"/><circle cx="${84+bx}" cy="89" r="4.5" fill="currentColor" stroke="none"/><circle cx="${116+bx}" cy="89" r="4.5" fill="currentColor" stroke="none"/>`,
    bang:`<circle cx="82" cy="84" r="8.5"/><circle cx="118" cy="84" r="8.5"/><circle cx="${82+bx}" cy="${82+by}" r="3" fill="currentColor" stroke="none"/><circle cx="${118+bx}" cy="${82+by}" r="3" fill="currentColor" stroke="none"/>`,
    hunger:`<circle cx="82" cy="85" r="8.5" fill="currentColor" stroke="none"/><circle cx="118" cy="85" r="8.5" fill="currentColor" stroke="none"/><circle cx="79" cy="81.5" r="2.8" fill="#10162a" stroke="none"/><circle cx="115" cy="81.5" r="2.8" fill="#10162a" stroke="none"/>`,
    sonne:'<rect x="68" y="76" width="27" height="15" rx="6" fill="currentColor"/><rect x="105" y="76" width="27" height="15" rx="6" fill="currentColor"/><path d="M95 82h10"/>'};
  A.feiert=A.musik=A.besuch=A.robby=A.froh;A.schlaeft=A.zu;
  const LACHT="M88 98q12 14 24 0z", M={ruhig:"M92 100q8 7 16 0",froh:LACHT,feiert:LACHT,musik:LACHT,besuch:LACHT,robby:LACHT,sonne:LACHT,friert:"M90 103l5-4 5 4 5-4 5 4",genervt:"M92 104q8-6 16 0",
    bang:"M91 103q4.5-5 9 0t9 0",schlaeft:"M97 102a3 3 0 1 0 6 0a3 3 0 1 0-6 0",hunger:"M96 101q4 4 8 0"};
  const voll=M[st]===LACHT||st==="schlaeft";
  return `<g class="aug">${A[st]||A.ruhig}</g><path d="M97 93h6l-3 4z" fill="${a}" stroke="none"/>`
    +(o.kl?"":`<path d="${M[st]||M.ruhig}"${voll?' fill="currentColor"':""}/><g class="schnurr" opacity=".5"><path d="M70 96H54M70 102l-15 5M130 96h16M130 102l15 5"/></g>`);
}
// Beiwerk um Kopf und Körper (unten = Unterkante des Körpers)
function beiwerk(st,a,o,unten){
  if(o.ob)return "";
  const A=`fill="none" stroke="${a}"`;
  if(st==="genervt")return `<g ${A} class="akz"><circle cx="156" cy="42" r="19"/></g><g ${A}><path class="zeiger" d="M156 42V30"/><path d="M156 42l8 5"/></g>`;
  if(st==="friert")return `<g ${A}><path d="M26 52v18M17 61h18M20 54l12 14M32 54l-12 14"/></g>`;
  if(st==="feiert")return `<g ${A}><path d="M100 6l-17 34h34z"/><circle cx="100" cy="4" r="3" fill="${a}"/><g class="konf"><path d="M30 44l6 6"/><path d="M166 70l6-6"/><path d="M160 26v8"/><path d="M26 96h8"/><path d="M48 18l5 5"/><path d="M178 112h-8"/></g></g>`;
  if(st==="besuch")return `<path class="arm" d="M152 112q24-18 20-46" fill="none"/><g ${A}><path d="M182 50l7-7M188 64h9M172 42v-9"/></g>`;
  if(st==="hunger")return `<g ${A}><path d="M-6 ${unten-30}h46l-7 18h-32z"/></g><g fill="${a}" stroke="none" font-family="system-ui" font-weight="900"><text x="8" y="${unten-42}" font-size="30">?</text></g>`;
  if(st==="musik")return `<g ${A}><path d="M50 84q0-50 50-50t50 50"/><rect x="40" y="76" width="14" height="28" rx="7"/><rect x="146" y="76" width="14" height="28" rx="7"/></g><g fill="${a}" stroke="none" font-family="system-ui" font-weight="800"><text x="166" y="42" font-size="26">♪</text></g>`;
  return "";
}
// Kopfschmuck zur Jahreszeit (Maße wie der sitzende Kopf: Mitte x 100, Scheitel y 50; f: Faktor für kleinere Köpfe;
// sp: gespiegelt – die Mütze fällt dann nach rechts statt nach links)
function deko(d,cx=100,f=1,sp=false){
  if(!d)return "";
  const t=f===1&&cx===100&&!sp?"":` transform="translate(${cx} 50) scale(${sp?-f:f} ${f}) translate(-100 -50)"`;
  const k={muetze:`<path d="M122 46C120 20 98 6 72 12C58 16 50 26 48 38L54 40C58 30 66 26 74 28C76 34 78 40 78 46Z" fill="${ROT}" stroke="${ROT}"/><rect x="72" y="42" width="56" height="12" rx="6" fill="${TINTE}" stroke="${TINTE}"/><circle cx="50" cy="42" r="6.5" fill="${TINTE}" stroke="${TINTE}"/>`,
    kuerbis:`<path d="M74 50C66 34 80 18 100 20C120 18 134 34 126 50Q100 58 74 50Z" fill="${KUERBIS}" stroke="${KUERBIS}"/><path d="M100 22C91 30 91 44 95 53M100 22C109 30 109 44 105 53" stroke="#b8561a"/><path d="M100 20C99 14 101 10 106 7" stroke="${GRUEN}"/><path d="M102 14q8-6 12 2q-8 2-12-2z" fill="${GRUEN}" stroke="${GRUEN}"/>`,
    osterei:`<g transform="rotate(-12 100 44)"><path d="M100 5C86 5 79 28 80 42Q100 54 120 42C121 28 114 5 100 5Z" fill="#8fd6ff" stroke="#8fd6ff"/><path d="M82 30l6-5 6 5 6-5 6 5 6-5 6 5" stroke="${TINTE}"/><circle cx="92" cy="17" r="2.5" fill="${ROSA}" stroke="none"/><circle cx="104" cy="14" r="2.5" fill="${GOLD}" stroke="none"/><circle cx="96" cy="40" r="2.5" fill="${ROSA}" stroke="none"/><circle cx="110" cy="39" r="2.5" fill="${GOLD}" stroke="none"/></g>`,
    wiesn:`<path d="M70 48Q100 40 130 48Q134 52 128 53Q100 47 72 53Q66 52 70 48Z" fill="#3d6b4a" stroke="#3d6b4a"/><path d="M80 47C80 30 86 20 100 20C114 20 120 30 120 47Q100 42 80 47Z" fill="#4f8a5f" stroke="#4f8a5f"/><path d="M81 41Q100 36 119 41" stroke="#c9a46b" stroke-width="4"/><path d="M114 38C118 24 124 14 132 8M116 38C122 26 130 20 138 18M115 38C120 22 122 10 124 2" stroke="#d9cbb0"/><circle cx="114" cy="39" r="3" fill="#c9a46b" stroke="none"/>`,
    huetchen:`<path d="M100 10L84 48H116Z" fill="${GOLD}" stroke="${GOLD}"/><path d="M90 36l14-8M88 44l20-11" stroke="${ROSA}"/><circle cx="100" cy="8" r="4.5" fill="${ROSA}" stroke="${ROSA}"/>`}[d];
  return k?`<g class="deko deko-${d}"${t}>${k}</g>`:"";
}
const PFOTEN=y=>`<g class="pfote"><rect x="${y?27:55}" y="${y?10:89}" width="22" height="25" rx="11"/><path d="M${y?34.5:62.5} ${y?15:104}v6M${y?41.5:69.5} ${y?15:104}v6"/><rect x="${y?151:123}" y="${y?10:89}" width="22" height="25" rx="11"/><path d="M${y?158.5:130.5} ${y?15:104}v6M${y?165.5:137.5} ${y?15:104}v6"/></g>`;
const POSEN={
  // sitzt auf einer Kante: der Saum hängt vorne über, der Schwanz baumelt
  sitz:(st,a,o)=>({vb:[-10,-4,212,190],an:[100,124],in:`<g class="baumel"><path pathLength="1" class="umr schw" d="M152 112q22 0 23 20v22q0 13-11 11"/></g><path pathLength="1" class="umr koer" d="M48 136V70${KOPF}V136${SAUM}z"/><g class="innen">${gesicht(st,a,o)}${beiwerk(st,a,o,136)}</g>${deko(o.deko,100,1,o.dekoSp)}`}),
  // linst über eine Kante: nur der Kopf bis unter die Augen, die Pfoten über der Kante
  guck:(st,a,o)=>{const id="kzc"+(++nr);return {vb:[10,-4,160,124],an:[100,99],kante:1,in:`<clipPath id="${id}"><rect x="-60" y="-60" width="320" height="159"/></clipPath><g clip-path="url(#${id})"><g class="hoch"><path class="koer" d="M48 150V70${KOPF}V150"/><g class="innen">${gesicht(st,a,{...o,kl:true})}${beiwerk(st,a,o,150)}</g>${deko(o.deko,100,1,o.dekoSp)}</g></g>${PFOTEN(0)}`};},
  // hängt an einer Kante (hält sich mit beiden Pfoten fest)
  haeng:(st,a,o)=>({vb:[0,0,200,176],an:[100,22],in:`<g class="pendel"><path pathLength="1" class="umr" d="M48 104C37 90 34 58 38 34M152 104C163 90 166 58 162 34"/><g transform="translate(0 10)"><path pathLength="1" class="umr koer" d="M48 150V70${KOPF}V150${SAUM}z"/><path pathLength="1" class="umr schw" d="M152 132q30 4 32-24q0-14-12-16"/><g class="innen">${gesicht(st,a,o)}</g>${deko(o.deko,100,1,o.dekoSp)}</g>
    <g class="innen"><path d="M22 70q-7 9 0 14q7-5 0-14z" fill="none" stroke="${a}"/></g></g>${PFOTEN(1)}`}),
  // liegt eingerollt und schläft: Kopf links, Rücken, Schwanz
  lieg:(st,a,o)=>({vb:[8,14,204,92],an:[104,96],in:`<g class="atem"><path pathLength="1" class="umr koer" d="M24 96V66l3-25 17 12q18-6 36 0l17-12 3 21q44-13 70 9q13 12 11 25z"/></g><path pathLength="1" class="umr schw" d="M181 94q18-1 17-17q-1-11-11-10"/>
    <g class="innen"><path d="M39 76q6 5 12 0M71 76q6 5 12 0"/><path d="M59.5 83h5l-2.5 3.4z" fill="${a}" stroke="none"/>${o.kl?"":'<path d="M160 96q-2-17-21-19" opacity=".55"/>'}
    <g class="zzz" fill="${a}" stroke="none" font-family="system-ui" font-weight="800"><text x="118" y="44" font-size="19">z</text><text x="133" y="30" font-size="14">z</text><text x="144" y="20" font-size="10">z</text></g></g>${deko(o.deko,62,.75,o.dekoSp)}`}),
  // fährt auf dem Saugroboter mit
  robby:(st,a,o)=>({vb:[-10,-4,212,186],an:[100,176],in:`<g class="ruck"><g transform="translate(0 -8)"><path pathLength="1" class="umr koer" d="M48 150V70${KOPF}V150${SAUM}z"/><path pathLength="1" class="umr schw" d="M152 132q30 4 32-24q0-14-12-16"/><g class="innen">${gesicht("robby",a,o)}</g>${deko(o.deko,100,1,o.dekoSp)}</g>
    <g class="innen"><path d="M36 162q0-12 64-12t64 12v6q0 8-64 8t-64-8z" stroke="${a}"/><path d="M36 163q0 8 64 8t64-8" stroke="${a}"/><circle cx="100" cy="158" r="3.4" fill="${a}" stroke="none"/><path class="wind" d="M22 158H6M26 168H12M18 148H8" stroke="${a}"/></g></g>`}),
};
// h = Höhe in px je 118 Einheiten · st Stimmung · c Linie · a Akzent · sp gespiegelt · kl klein (ohne Mund und Schnurrhaare)
// ob ohne Beiwerk · bl Blick · f feste Füllung (Nachtanzeige) · fuell: Körper verdeckt den Hintergrund · pfoten: Pfoten ebenso
// deko: Kopfschmuck (ohne Angabe der des Tages, null: keiner) · dekoSp: Kopfschmuck gespiegelt
function teil(pose,x,y,o={}){
  if(o.deko===undefined)o={...o,deko:heuteDeko};
  const st=o.st||"ruhig", a=o.a||AKZENT[st]||AKZENT.ruhig, s=(o.h||118)/118, sw=(o.h>=60?2.2:o.h>=40?1.9:1.7)/s;
  if(o.h<50&&o.kl===undefined)o={...o,kl:true};
  const P=POSEN[pose](st,a,o), [vx,vy,vw,vh]=P.vb, [ax,ay]=P.an, w=vw*s, h=vh*s, dx=(o.sp?vx+vw-ax:ax-vx)*s, dy=(ay-vy)*s;
  const d=document.createElement("div");d.className="kzw";
  d.style.cssText=`left:${(x-dx).toFixed(1)}px;top:${(y-dy).toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;`+(o.rot?`transform:rotate(${o.rot}deg);transform-origin:${dx.toFixed(1)}px ${dy.toFixed(1)}px;`:"");
  d.innerHTML=`<svg class="kz p-${pose} s-${st}" viewBox="${vx} ${vy} ${vw} ${vh}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" style="color:${o.c||TINTE};--kzf:${o.f||"none"};--sw:${sw.toFixed(2)};${o.sp?"transform:scaleX(-1);":""}"><g class="fig" fill="none" stroke="currentColor" stroke-width="${sw.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${P.in}</g></svg>`;
  d._f={s,vx,vy,w,h,sp:!!o.sp,fuell:!!o.fuell,pfoten:!!o.pfoten,unten:P.kante?y:null};d._x=x-dx;d._y=y-dy;
  return d;
}
// Beiwerk als eigenes Teil: x,y,w,h in px bei k = 1 (Ursprung = Anker der Gruppe); Flächen mit .koer verdecken, was dahinter liegt
function ding(x,y,w,h,inh,k=1,fuell=false){
  const d=document.createElement("div");d.className="kzw";d.style.cssText=`left:${(x*k).toFixed(1)}px;top:${(y*k).toFixed(1)}px;width:${(w*k).toFixed(1)}px;height:${(h*k).toFixed(1)}px`;
  d.innerHTML=`<svg class="kz" viewBox="0 0 ${w} ${h}" width="${(w*k).toFixed(1)}" height="${(h*k).toFixed(1)}" style="--kzf:none;--sw:${(2/k).toFixed(2)}"><g class="fig" fill="none" stroke-width="${(2/k).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${inh}</g></svg>`;
  d._f={s:k,vx:0,vy:0,w:w*k,h:h*k,sp:false,fuell,pfoten:false,unten:null};d._x=x*k;d._y=y*k;
  return d;
}
const herz=(y,g,f)=>ding(-g,y-g,g*2,g*2,`<path class="herz" transform="translate(${g} ${g}) scale(${(g/11).toFixed(2)})" d="${HERZ}" stroke="${f}" stroke-width="${(22/g).toFixed(2)}"/>`);
// Gruppe: Teile um einen gemeinsamen Anker (0,0); die Gruppe selbst wird später an die Stelle gesetzt
function gruppe(teile,kl=""){const g=document.createElement("div");g.className="kzg"+(kl?" "+kl:"");g.append(...teile);return g;}
/* Die zwei Katzen: links du (blau, gespiegelt), rechts sie (grün); sz = Szene */
function paar(h,sz,fuell){
  const s=h/118, ab=49*s, k=h/84, nacht=sz==="nacht", T=[];
  const st={nacht:"schlaeft",sonne:"sonne",feier:"feiert",musik:"musik"}[sz]||"froh", rot=nacht?7:4, ob=!(sz==="feier"||sz==="musik"), A={h,st,fuell,ob,dekoSp:true,...(ob?{}:{deko:null})};   // Mützen fallen nach außen
  T.push(teil("sitz",-ab,0,{...A,c:BLAU,a:BLAU,sp:true,rot,bl:[-1,0]}),teil("sitz",ab,0,{...A,c:GRUEN,a:GRUEN,rot:-rot}));
  const tasse=x=>ding(x,-34,36,36,`<g stroke="#ffb070"><path d="M5 16h18v13q0 5-5 5h-8q-5 0-5-5z"/><path d="M23 20q8 0 8 5t-8 5"/><g class="dampf" opacity=".8"><path d="M10 11q-3-4 0-8"/><path d="M18 11q-3-4 0-8"/></g></g>`,k);
  if(sz==="fruehstueck")T.push(tasse(-122),tasse(84),herz(-74*k,Math.max(6,8*k),"#ffd0c0"));
  else if(sz==="regen")T.push(ding(-118,-154,236,120,`<g stroke="#8fd6ff"><path d="M14 76Q118-34 222 76q-17-12-34.7 0q-17.3-12-34.6 0q-17.4-12-34.7 0q-17.3-12-34.7 0q-17.3-12-34.6 0q-17.4-12-34.7 0z"/><path d="M118 21v-9"/><g class="tropf" opacity=".8"><path d="M6 96l-4 12"/><path d="M232 92l-4 12"/><path d="M222 112l-4 12"/><path d="M14 118l-4 12"/></g></g>`,k));
  else if(sz==="kino")T.push(ding(-20,-44,40,58,`<g stroke="#ff8f8f"><path class="koer" d="M6 20h28l-4 34h-20z"/><path d="M15 21l1 33M25 21l-1 33" opacity=".7"/><path class="koer" d="M7 19q-2-9 6-9q2-8 9-4q7-5 10 3q7 1 2 10z"/></g>`,k,fuell),herz(-74*k,Math.max(6,8*k),ROSA));
  else if(nacht)T.push(ding(70,-146,60,60,`<path d="M30 8a17 17 0 1 0 17 25a14 14 0 1 1-17-25z" stroke="#8f8ad0"/><g class="zzz" fill="#8f8ad0" stroke="none" font-family="system-ui" font-weight="800"><text x="2" y="50" font-size="15">z</text><text x="-10" y="36" font-size="11">z</text></g>`,k));
  else if(sz==="sonne")T.push(ding(-150,-150,60,60,`<g stroke="${GOLD}"><circle cx="30" cy="30" r="12"/><path d="M30 6V0M30 54v6M6 30H0M54 30h6M13 13l-5-5M47 47l5 5M47 13l5-5M13 47l-5 5"/></g>`,k),herz(-104*s,Math.max(6,11*s),ROSA));
  else if(sz==="herz")T.push(h<50?herz(-93*s,4.5,ROSA):herz(-104*s,11*s,ROSA));
  return gruppe(T,nacht?"matt":"");
}

/* ----- Platz: was auf der Übersicht steht (Fensterkoordinaten) und ob eine Figur daneben passt ----- */
const $=q=>document.querySelector(q), R=e=>e.getBoundingClientRect(), da=e=>!!e&&!e.hidden&&e.offsetWidth>0;
const KASTEN=".kachel,.abf,.bus-z,.pill,.pk,.zh-r,.sa-k,.heute,.tage-n,.wx-hinweis,.gast-wlan,.warnung,.nz-zettel,.zh,.zh-f,.ho-wahl,button,input,select,svg,img";
const SCHNITT="#zeitleiste,#tageskarten,.zh-r,.pill,.kachel,.sa-k,.zh span";   // schneiden überstehenden Text ab
const RAND=3;
function hindernisse(wurzel){
  const H=[], r=document.createRange(), tw=document.createTreeWalker(wurzel,NodeFilter.SHOW_TEXT), M=new Map(), RS=e=>{let b=M.get(e);if(!b)M.set(e,b=R(e));return b;};
  for(let n;(n=tw.nextNode());){
    const p=n.parentElement;if(!p||!n.nodeValue.trim()||p.closest("#kz"))continue;
    r.selectNodeContents(n);const B=r.getClientRects();if(!B.length)continue;
    const sn=p.closest(SCHNITT), c=sn?RS(sn):null;
    for(const b of B){
      // Zeilenkasten → ungefähr die Buchstaben (oben und unten ist Luft)
      let l=b.left, t=b.top+b.height*.16, re=b.right, u=b.bottom-b.height*.1;
      if(c){l=Math.max(l,c.left);t=Math.max(t,c.top);re=Math.min(re,c.right);u=Math.min(u,c.bottom);}
      if(re-l>=1&&u-t>=1)H.push({l,t,r:re,b:u,el:p});}
  }
  for(const el of wurzel.querySelectorAll(KASTEN)){
    if(el.closest("#kz"))continue;const b=R(el);if(b.width<1||b.height<1)continue;
    const sn=el.parentElement?.closest("#zeitleiste,#tageskarten"), c=sn?RS(sn):null;
    const l=c?Math.max(b.left,c.left):b.left, t=c?Math.max(b.top,c.top):b.top, re=c?Math.min(b.right,c.right):b.right, u=c?Math.min(b.bottom,c.bottom):b.bottom;
    if(re-l>=1&&u-t>=1)H.push({l,t,r:re,b:u,el,kasten:true});}
  return H;
}
// K: Rechtecke der Figur um ihren Anker · x,y: Anker · G: Grenzen · erlaubt: Kästen, auf denen sie sitzen darf · weit: Fahrweg nach rechts
function passt(K,x,y,H,G,erlaubt,weit=0){
  for(const k of K){
    const m=k.eng?0:RAND, l=x+k.l-m, t=y+k.t-m, r=x+k.r+m+weit, b=y+k.b+m;
    if(l<G.l||t<G.t||r>G.r||b>G.b)return false;
    for(const h of H){if(h.l>=r||h.r<=l||h.t>=b||h.b<=t)continue;if(h.kasten&&erlaubt.some(e=>e===h.el))continue;return false;}
  }
  return true;
}
// Rechtecke einer Gruppe um ihren Anker (ohne Bewegung gemessen); bei „linst über die Kante“ zählt nur, was über der Kante ist
function messen(g){
  const o=R(g), K=[];
  for(const w of g.children){
    const kante=w._f.unten;
    for(const e of w.querySelectorAll("svg path,svg circle,svg rect,svg text")){
      if(e.closest("clipPath"))continue;const b=R(e);if(b.width<.5&&b.height<.5)continue;
      const t=b.top-o.top, pf=!!e.closest(".pfote");let u=b.bottom-o.top;
      if(kante!=null&&!pf){if(t>=kante)continue;u=Math.min(u,kante);}
      if(pf)u=t+(u-t)*.75;   // Pfoten liegen auf dem Rand des Kastens: knapp über dessen Text ist Platz
      K.push({l:b.left-o.left,t,r:b.right-o.left,b:u,eng:pf});}
  }
  return K;
}
// Ausschnitte des Himmels hinter Körper und Pfoten: verdecken die Kante, auf der er sitzt (statt einer Farbe – der Himmel verläuft)
function ausschnitte(g){
  for(const w of g.children){
    const f=w._f, svg=w.firstElementChild, neu=(clip,art)=>{const d=document.createElement("div");d.className="kzf";d.dataset.art=art;d.style.clipPath=clip;d.append(document.createElement("i"));w.insertBefore(d,svg);};
    if(f.fuell)for(const p of svg.querySelectorAll(".koer")){
      const n=p.getTotalLength();if(!n)continue;
      const z=Math.max(24,Math.min(120,Math.ceil(n*f.s/3))), P=[];
      for(let i=0;i<z;i++){const q=p.getPointAtLength(n*i/z);let px=(q.x-f.vx)*f.s;if(f.sp)px=f.w-px;P.push(`${px.toFixed(1)}px ${((q.y-f.vy)*f.s).toFixed(1)}px`);}
      neu(`polygon(${P.join(",")})`,"k");}
    if(f.pfoten)for(const p of svg.querySelectorAll(".pfote rect")){
      const x=(+p.getAttribute("x")-f.vx)*f.s, y=(+p.getAttribute("y")-f.vy)*f.s, b=+p.getAttribute("width")*f.s, h=+p.getAttribute("height")*f.s;
      neu(`inset(${y.toFixed(1)}px ${(f.w-x-b).toFixed(1)}px ${(f.h-y-h).toFixed(1)}px ${x.toFixed(1)}px round ${(b/2).toFixed(1)}px)`,"p");}
  }
}
const farbe=el=>{const c=el?getComputedStyle(el).backgroundColor:"";return c&&c!=="transparent"&&!/,\s*0\)$/.test(c)?c:"";};
// Ausschnitte auf den festen Himmel ausrichten (nach dem Setzen und beim Blättern am Handy): Getöntes Glas, das dort über
// dem Himmel liegt (rechte Spalte; bei Pfoten zusätzlich der Kasten, an dem er sich festhält), kommt als Farbschicht dazu
function ausrichten(g){
  if(!g||!g.isConnected||!g.querySelector(".kzf"))return;
  const hb=getComputedStyle(document.body,"::before"), W=parseFloat(hb.width)||innerWidth, Hh=parseFloat(hb.height)||innerHeight, o=R(g);
  const re=$(".s-start>.rechts"), rr=re?R(re):null, glas=rr&&o.left>=rr.left&&o.left<=rr.right&&o.top>=rr.top&&o.top<=rr.bottom?farbe(re):"";
  for(const w of g.children)for(const d of w.querySelectorAll(":scope>.kzf")){
    const i=d.firstElementChild, L=[d.dataset.art==="p"?farbe(g._wirt):"",glas].filter(Boolean);
    i.style.cssText=`left:${(-(o.left+w._x)).toFixed(1)}px;top:${(-(o.top+w._y)).toFixed(1)}px;width:${W}px;height:${Hh}px;background:${L.map(c=>`linear-gradient(${c},${c})`).concat("var(--himmel)").join(",")}`;}
}

/* ----- Anlässe: je Anlass eine Liste möglicher Stellen {id, gr: Größen, bau(h), pl(h): Anker [x,y] in Fensterkoordinaten,
         frei: Kästen, die er berühren darf, wirt: Kasten unter den Pfoten, weit(h): Fahrweg} ----- */
// Plätze entlang einer Kante von „von“ nach „bis“
const reihe=(von,bis,y,schritt=16)=>{const P=[], n=Math.max(0,Math.floor(Math.abs(bis-von)/schritt)), v=bis>=von?1:-1;for(let i=0;i<=n;i++)P.push([von+v*i*schritt,y]);return P;};
const textEnde=el=>{const r=document.createRange();r.selectNodeContents(el);return r.getBoundingClientRect().right;};
// Wiesn: vom Samstag nach dem 15. September bis zum ersten Sonntag im Oktober (ist das der 1. oder 2., bis zum 3. Oktober)
function wiesn(y){
  const wt=(m,d)=>new Date(Date.UTC(y,m-1,d)).getUTCDay(), z=n=>String(n).padStart(2,"0");
  let a=16, e=1;while(wt(9,a)!==6)a++;while(wt(10,e)!==0)e++;
  return [`${y}-09-${z(a)}`,`${y}-10-${z(Math.max(3,e))}`];
}
// Kopfschmuck heute: Geburtstag im Kalender (Termin von heute in der Zeitleiste) · Silvester, Neujahr · Halloween · 1.–26. Dezember ·
// Karfreitag bis Ostermontag (Feiertage aus app.js) · Wiesn
function dekoHeute(L){
  const t=bTag(Date.now()), md=t.slice(5), y=+t.slice(0,4);
  if((L&&L.zeitleiste||[]).some(x=>x&&x.kal&&/geburtstag/i.test(String(x.b||"")))||md==="12-31"||md==="01-01")return "huetchen";
  if(md==="10-31")return "kuerbis";
  if(md>="12-01"&&md<="12-26")return "muetze";
  const ft=feiertageJahr(y), f=n=>Object.keys(ft).find(k=>ft[k]===n), kf=f("Karfreitag"), om=f("Ostermontag");
  if(kf&&om&&t>=kf&&t<=om)return "osterei";
  const [wa,we]=wiesn(y);
  return t>=wa&&t<=we?"wiesn":null;
}
const KINO=/kino|film|cinema|imax|sneak/i, FEIER=/geburtstag|party|feier(?!abend|tag)|hochzeit|jubiläum|silvester/i, MUSIK=/konzert|festival|musical|\boper\b/i;
// Szene der zwei Katzen: Nacht · Kalender (ab 3 h vor Beginn, Ganztägiges den ganzen Tag bzw. Kino ab 16 Uhr) · Regen/Schnee · Frühstück · Sonne
function paarSzene(L){
  const m=berlinMinutes(), jetzt=Date.now();
  if(m>=22*60+30||m<6*60)return "nacht";
  const im=(re,abGanz=0)=>(L.zeitleiste||[]).some(x=>x.kal&&re.test(String(x.b||""))&&(x.kal.ganz?m>=abGanz:x.kal.a-jetzt<3*3600e3));
  if(im(KINO,16*60))return "kino";
  if(im(FEIER))return "feier";
  if(im(MUSIK,16*60))return "musik";
  const c=typeof wxRoh!=="undefined"&&wxRoh?wxRoh.c:null, code=c?+c.weather_code:NaN;
  if(c&&((+c.precipitation||0)>0||(code>=51&&code<=67)||(code>=71&&code<=77)||(code>=80&&code<=86)||code>=95))return "regen";
  if(m<10*60+30)return "fruehstueck";
  if(c&&c.is_day&&code<=1&&c.temperature_2m>=20)return "sonne";
  return "herz";
}
function paarStellen(L){
  const W=L&&L.werwo;if(!W||!Array.isArray(W.tage)||typeof besuch!=="undefined"&&besuch)return [];
  const hb=$("#heute");
  if(W.tage[0]?.frei){
    if(!da(hb))return [];
    const sz=paarSzene(L), r=R(hb), S=[];
    // 1. auf der Oberkante von „Heute“, von rechts nach links
    S.push({id:"frei-"+sz,gr:[86,70,56],frei:[hb],bau:h=>paar(h,sz,true),pl:h=>reihe(r.right-150*h/86,r.left+130*h/86,r.top+1,20)});
    // 2. im Kasten unten rechts (Saum endet über dem Rand – nichts läuft hinter den Körpern durch)
    S.push({id:"frei-in-"+sz,gr:[70,56,44],frei:[hb],innen:hb,bau:h=>paar(h,sz,false),pl:h=>reihe(r.right-120*h/86,r.left+r.width*.45,r.bottom-4-18*h/118,20)});
    // 3. klein in der Kopfzeile von „Heute“, hinter Datum und Hinweis
    const kopf=hb.querySelector(".h-kopf");
    if(kopf){const rk=R(kopf);S.push({id:"frei-kopf-"+sz,gr:[32],frei:[hb],bau:h=>paar(h,sz==="nacht"?"nacht":"herz",false),pl:h=>reihe(textEnde(kopf)+46,r.right-50,rk.bottom+1-18*h/118,14)});}
    return S;
  }
  // Vorfreude: der nächste gemeinsame freie Tag steht in „Nächste Tage“
  const i=W.tage.findIndex((t,j)=>j>0&&t.frei), tk=$("#tageskarten");if(i<0||!da(tk))return [];
  const z=tk.querySelector(`.tn[data-d="${W.tage[i].d}"]`);if(!z)return [];
  const r=R(z), rt=R(tk);if(r.top<rt.top-1||r.bottom>rt.bottom+1)return [];   // weggeblättert
  const zl=z.querySelectorAll(".tn-p"), mitte=zl.length>1?(textEnde(zl[0])+R(zl[1]).left)/2:r.left+r.width*.3;
  return [{id:"vorfreude",gr:[36,30],frei:[tk,z],bau:h=>paar(h,"herz",false),
    pl:h=>reihe(r.left+100,r.right-50,r.bottom-4-18*h/118,14).sort((a,b)=>Math.abs(a[0]-mitte)-Math.abs(b[0]-mitte))}];
}
function katzingerStellen(L,paarDa){
  const S=[], hb=$("#heute"), rh=da(hb)?R(hb):null;
  const aufHeute=(id,st,gr,o={})=>{if(rh)S.push({id,gr,frei:[hb],bau:h=>gruppe([teil("sitz",0,0,{h,st,fuell:true,...o})]),pl:h=>reihe(rh.right-90*h/84,rh.left+90*h/84,rh.top+1,20)});};
  // Fenster offen: linst über den Hinweis
  const pf=$("#pill-fenster");
  if(da(pf)){const r=R(pf);S.push({id:"fenster",gr:[62,50],frei:[pf],wirt:pf,bau:h=>gruppe([teil("guck",0,0,{h,st:"friert",bl:[0,1],pfoten:true})]),pl:h=>reihe(r.right-58*h/62,r.left+50*h/62,r.top+1)});}
  // S4 verspätet: auf der Kante von „Heute“ – mit Abfahrtszeile rechts daneben, mit der einzelnen Kachel (tagsüber) von links an
  const az=$("#fokus-kacheln .abf-z"), ks=L&&Array.isArray(L.kacheln)?L.kacheln:[];
  const zeile=da(az)&&ks.some(x=>x&&x.f&&(x.f.aus||x.f.kurz||x.f.sp>=3)), kachel=!zeile&&ks.some(x=>x&&!x.f&&x.kz);
  if(rh&&(zeile||kachel)){
    const ende=zeile?Math.max(...[...az.children].map(e=>R(e).right)):-Infinity;
    S.push({id:"spaet",gr:[84,66,52],frei:[hb],bau:h=>gruppe([teil("sitz",0,0,{h,st:"genervt",bl:[-1,0],fuell:true})]),pl:h=>reihe(Math.max(rh.left+70*h/84,ende+24+62*h/84),rh.right-90*h/84,rh.top+1,20)});}
  // Futter fällig: mit leerem Napf auf dem Futter-Knopf
  const pk=a=>$(`#zuhause-pet .pk[data-art="${a}"]`), fu=pk("futter");
  if(da(fu)&&(fu.classList.contains("due")||fu.classList.contains("alt"))){const r=R(fu);
    S.push({id:"futter",gr:[44,36],frei:[fu,pk("klo")],bau:h=>gruppe([teil("sitz",0,0,{h,st:"hunger",fuell:true,kl:false})]),pl:h=>reihe(r.right-18*h/44,r.left+50*h/44,r.top+1,12)});}
  // Besuchsmodus: winkt
  if(typeof besuch!=="undefined"&&besuch){const kl=pk("klo");
    if(da(kl)){const r=R(kl);S.push({id:"besuch",gr:[62,48],frei:[kl,fu],bau:h=>gruppe([teil("sitz",0,0,{h,st:"besuch",fuell:true,kl:false})]),pl:h=>reihe(r.right-44*h/62,r.left+40*h/62,r.top+1,12)});}
    aufHeute("besuch-h","besuch",[74,58]);}
  // Robby saugt: fährt unter der Karte hin und her, sonst unten in der Mitte
  const rk=$("#zuhause-s .sa-k.lauf");
  if(da(rk)){const r=R(rk), mi=$(".s-start>.mitte"), fahr=(id,l,rr,unten)=>S.push({id,gr:[58,46],frei:[],weit:h=>Math.max(0,rr-l-208*h/118),
      bau:h=>{const g=gruppe([teil("robby",0,0,{h})],"fahrt"), w=Math.max(0,rr-l-208*h/118);g.style.setProperty("--weg",w.toFixed(0)+"px");g.style.setProperty("--dauer",Math.max(6,w/11).toFixed(1)+"s");return g;},
      pl:h=>[[l+104*h/118,unten(h)]]});
    fahr("robby",r.left,r.right,h=>r.bottom+8+148*h/118);
    if(da(mi)){const m=R(mi);fahr("robby-m",m.left+26,m.right-26,()=>Math.min(m.bottom,innerHeight)-12);}}
  // Wetterhinweis (Glätte, amtliche Warnung): hängt daran
  const wh=$("#wx-hinweis");
  if(da(wh)){const r=R(wh);S.push({id:"hinweis",gr:[44,36],frei:[wh],wirt:wh,bau:h=>gruppe([teil("haeng",0,0,{h,st:"bang",bl:[0,-1],pfoten:true,kl:false})]),pl:h=>reihe(r.right-64*h/44,r.left+60*h/44,r.bottom-1)});}
  if(paarDa)return S;   // gemeinsamer freier Tag: Katzinger kommt nur, wenn etwas los ist
  // Ruhe: eingerollt im wärmsten Raum (zwischen Name und Temperatur), sonst sitzt er auf „Heute“
  const zr=$("#zuhause-r"), ist={};
  try{for(const x of heatData.raeume)ist[String(x.id)]=+x.ist;}catch{}
  if(da(zr))for(const z of [...zr.querySelectorAll(".zr[data-z]")].sort((a,b)=>(ist[b.dataset.z]||0)-(ist[a.dataset.z]||0)).slice(0,3)){
    const r=R(z), n=z.querySelector(".zr-n"), t=z.querySelector(".zr-i");if(!n||!t)continue;
    const l=textEnde(n), re=R(t).left;
    S.push({id:"ruhe",gr:[44,36],frei:[zr],bau:h=>gruppe([teil("lieg",0,0,{h,a:"#ffb070",kl:true})]),
      pl:h=>{const mi=(l+re)/2-6*h/118;return reihe(l+10+96*h/118,re-10-100*h/118,r.bottom-3,8).sort((a,b)=>Math.abs(a[0]-mi)-Math.abs(b[0]-mi));}});}
  aufHeute("ruhe-h","ruhig",[70,56,44]);
  return S;
}

/* ----- Zeichnen ----- */
const Z={p:{el:null,sig:""},k:{el:null,sig:""},n:{el:null,sig:""}}, MASS={};
let lage=null, bald=0, ebene=null, heuteDeko=null;
function schicht(sec){
  if(!ebene||!ebene.isConnected){ebene=document.createElement("div");ebene.id="kz";ebene.setAttribute("aria-hidden","true");sec.append(ebene);}
  return ebene;
}
function weg(z){if(!z.el)return;const e=z.el;z.el=null;z.sig="";e.classList.add("ab");setTimeout(()=>e.remove(),450);}
// erste Stelle, an der die Figur passt
function waehle(stellen,H,G,E){
  for(const st of stellen)for(const h of st.gr){
    const key=st.id+"|"+h+"|"+(heuteDeko||"");let m=MASS[key], el=null;
    if(!m){el=st.bau(h);el.classList.add("mess");E.append(el);ausschnitte(el);m=MASS[key]={K:messen(el)};el.remove();el.classList.remove("mess");}
    const weit=st.weit?st.weit(h):0;
    let g=G;if(st.innen){const b=R(st.innen);g={l:Math.max(G.l,b.left+6),t:Math.max(G.t,b.top+6),r:Math.min(G.r,b.right-6),b:G.b};}
    for(const [x,y] of st.pl(h))if(passt(m.K,x,y,H,g,st.frei||[],weit))return {st,h,key,x,y,el,K:m.K,weit};
  }
  return null;
}
function setze(z,w,E){
  if(!w){weg(z);return;}
  const o=R(E), sig=w.key+"|"+(w.st.weit?w.weit.toFixed(0):"");
  if(z.sig!==sig||!z.el||!z.el.isConnected){
    weg(z);let el=w.el;if(!el){el=w.st.bau(w.h);E.append(el);ausschnitte(el);}else E.append(el);
    el.classList.add("auf");el._wirt=w.st.wirt||null;z.el=el;z.sig=sig;}
  z.el.style.left=(w.x-o.left).toFixed(1)+"px";z.el.style.top=(w.y-o.top).toFixed(1)+"px";
  ausrichten(z.el);
}
// Nachtanzeige: schläft auf der letzten Ziffer der Uhr (matt wie die Uhr, ohne Bewegung)
function nachtFigur(an){
  const z=Z.n, uhr=$("#nt-clock"), nt=uhr?.parentElement;
  if(!an||!uhr||!nt){if(z.el){z.el.remove();z.el=null;z.sig="";}return;}
  const fs=parseFloat(getComputedStyle(uhr).fontSize)||160, r=R(uhr), o=R(nt), h=Math.round(.49*fs), sig="n|"+h;
  if(z.sig!==sig||!z.el||!z.el.isConnected){z.el?.remove();z.el=gruppe([teil("lieg",0,0,{h,c:"#6d7692",a:"#6f6aa8",f:"#000",kl:false,deko:null})]);nt.append(z.el);z.sig=sig;}
  z.el.style.left=(r.right-o.left-.325*fs).toFixed(1)+"px";z.el.style.top=(r.top-o.top+.169*fs).toFixed(1)+"px";
}
function zeigen(){
  bald=0;const t0=performance.now();
  try{
    const sec=$(".s-start"), nt=$("#night"), nacht=!!nt&&!nt.hidden;
    nachtFigur(nacht);
    if(!sec||sec.hidden||nacht||typeof abgemeldet!=="undefined"&&abgemeldet||!matchMedia("(min-width:700px)").matches){weg(Z.p);weg(Z.k);return;}
    let L=lage;if(!L)try{L=lage=lageJetzt();}catch{}
    try{heuteDeko=dekoHeute(L);}catch{heuteDeko=null;}
    const E=schicht(sec), s=R(sec), G={l:s.left+2,t:Math.max(0,s.top)+2,r:Math.min(s.right,innerWidth)-2,b:Math.min(s.bottom,innerHeight)-2};
    const H=hindernisse(sec);
    const p=waehle(paarStellen(L),H,G,E);setze(Z.p,p,E);
    if(p)for(const k of p.K)H.push({l:p.x+k.l,t:p.y+k.t,r:p.x+k.r,b:p.y+k.b,el:null});   // Katzinger setzt sich nicht auf die zwei
    setze(Z.k,waehle(katzingerStellen(L,!!p&&!!L.werwo.tage[0].frei),H,G,E),E);
  }catch(e){console.warn("Katzinger:",e&&e.message);}
  window.kzBald.ms=performance.now()-t0;   // Dauer des Durchlaufs, zum Nachsehen
}
// nach jedem Zeichnen der Übersicht (app.js übergibt die Lage), bei neuer Größe und wenn ein Kasten wächst oder schrumpft
window.kzBald=L=>{if(L)lage=L;if(!bald)bald=requestAnimationFrame(zeigen);};
addEventListener("resize",()=>window.kzBald());
addEventListener("scroll",()=>{ausrichten(Z.p.el);ausrichten(Z.k.el);},{passive:true});
document.addEventListener("DOMContentLoaded",()=>{
  if(!window.ResizeObserver)return;
  const ro=new ResizeObserver(()=>window.kzBald());
  for(const el of document.querySelectorAll(".s-start>.mitte>*,.s-start>.rechts>*,.s-start>.rechts>div>*,#zuhause>*"))ro.observe(el);
});
})();
