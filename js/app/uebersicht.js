// ---------- js/app.js, Teil „uebersicht“: Übersicht zeichnen – Fokus, Kacheln, Zeitleiste, „Zuhause“ ----------
/* ---------- Übersicht zeichnen: Fokus, Kacheln, Zeitleiste (Mitte) und „Zuhause“ (rechte Spalte) ----------
   uebersichtZeigen() rechnet die Lage einmal und zeichnet alles – alle 10 s (Uhr) und nach neuen Daten. */
const lageJetzt=()=>lageBerechnen(Date.now(),lageDaten());
function busZeileHTML(b,jetzt){
  return `<a class="bus-z" href="#s4"><b>Bus statt S4</b>${b.map(x=>`<span><span class="line l-bus">${esc(x.linie)}</span> → ${esc(rein(x.ziel))} in ${Math.max(0,Math.round((x.t-jetzt)/60000))} min <small>ab ${esc(x.halt)}${x.weitere?.length?" · dann "+x.weitere.map(t=>esc(fmtT(t))).join(", "):""}</small></span>`).join("")}</a>`;
}
// Überschrift des Fokus in einer Zeile: passt sie in der vollen Größe nicht, wird die Schrift so weit kleiner, dass sie passt
// (bis 60 % der vollen Größe, mindestens 24 px); reicht auch das nicht, bricht sie um – dann mit 75 %. Gemessen ohne Umbruch,
// im selben Durchlauf entschieden (ohne Flackern); nach jedem Zeichnen und über lueftKnapp (zlRand) bei neuer Breite,
// neuer Schrift und wenn die Mitte kompakt wird (dort ist die volle Größe kleiner).
function fokusPassen(){
  const h=document.querySelector("#fokus h1");if(!h||!h.clientWidth)return;
  h.style.fontSize="";h.classList.add("ein");
  const voll=parseFloat(getComputedStyle(h).fontSize)||0, b=h.clientWidth, w=h.scrollWidth;
  if(!voll||w<=b)return;
  const g=Math.floor(voll*b/w*10)/10, min=Math.max(24,voll*.6);
  if(g>=min){h.style.fontSize=g+"px";if(h.scrollWidth>h.clientWidth)h.style.fontSize=(g-1)+"px";}
  else{h.classList.remove("ein");h.style.fontSize=Math.min(voll,Math.max(24,voll*.75))+"px";}
}
function fokusZeigen(L){
  const f=$("#fokus"), k=$("#fokus-kacheln");if(!f||!k)return;
  L=L||lageJetzt();
  const fo=L.fokus;   // null: heute steht nichts mehr an (mit PIN) – dann bleibt der Platz leer, die Kacheln rücken nach oben
  let h="";
  if(fo){
    // gekürzter Vorname im Fokus: der volle steht im title
    const lang=L.namen?["du","sie"].map(w=>L.namen[w]).filter(n=>n&&nameKurz(n)!==n&&[fo.lab,fo.titel,fo.sub].some(t=>String(t||"").includes(nameKurz(n)))):[];
    h=`<a class="fokus-a" href="#${esc(fo.ziel||"start")}"${lang.length?` title="${esc(lang.join(" · "))}"`:""}><div class="lab ${fo.kl||""}">${fett(fo.lab)}</div><h1>${fett(fo.titel)}</h1>${fo.sub?`<div class="sub">${fett(fo.sub)}</div>`:""}</a>`;
    if(L.wahl&&L.art==="HO_FRAGE")h+=hoWahlHTML(L.wahl);
    if(L.bus&&L.bus.length)h+=busZeileHTML(L.bus,Date.now());
  }
  f.dataset.art=L.art;
  if(f.hidden!==!h)f.hidden=!h;
  if(f._html!==h){f.innerHTML=h;f._html=h;}
  fokusPassen();
  // oben „S4 Ebersberg · 07:14“: nie direkt hinter dem Punkt umbrechen – „· 07:14“ bleibt zusammen (.kz, index.html)
  const oben=t=>esc(t).replace(/ · (\S+)/g,' <span class="kz">· $1</span>');
  // Unterzeile mit Auszeichnung (^^…^^ orange, z. B. „+2 min“); fremde Texte darin sind mit rein() bereinigt
  // „Du morgen“/„Sie morgen“: Symbol + „morgen“ (x.wer, x.ow); mit Symbol/Name darf die Zeile 3 Zeilen nehmen (.mn, index.html):
  // „[du]Alex · nächster Dienst“ bricht in schmalen Kacheln in 3 Zeilen um
  // läuft Musik, steht sie als letzte Kachel da (vor der Zeile der S4-Fahrten) – bei drei Kacheln statt der dritten (die
  // PIN-Kachel bleibt). Länger pausiert nur, wo Platz ist (muKachelHTML)
  const s4=L.s4z?L.s4z.z:L.kacheln.filter(x=>x.f), ka=L.kacheln.filter(x=>!x.f);
  const mk=muKachelHTML(ka.length,!!L.s4z||s4.length>0), kl=mk&&ka.length>2?(ka[2].pin?[ka[0],ka[2]]:ka.slice(0,2)):ka;
  // S4-Fahrten als eine Zeile kleiner Abfahrten (statt drei hoher Kacheln): groß die Minuten, daneben die Planzeit und, was
  // abweicht („+2“ orange, „fällt aus“ bzw. „bis Pasing“ rot); die passende Fahrt grün umrandet. Gleis, Quelle und „auch …“
  // stehen einmal dahinter. Steht davor genau eine Kachel (beide müssen los: dein Auto; oder die Musik), rückt die Zeile neben sie (index.html).
  // Tagsüber (L.s4z) steht „S4 Innenstadt“ davor, ohne Fahrten dahinter der Grund.
  const lab=L.s4z?'<a class="abf-l" href="#s4" aria-label="S4 Richtung Innenstadt"><span class="lin">S4</span>Innenstadt</a>':"";
  let az=L.s4z?`<div class="abf-z">${lab}<small>${esc(L.s4z.leer)}</small></div>`:"";
  if(s4.length){
    const ohne=t=>String(t||"").replace(/\^\^/g,"");
    const ab=s4.map(x=>{const f=x.f, w=!f.aus?esc(x.w):L.s4z?esc(f.zeit):`<s>${esc(x.w)}</s>`;   // tagsüber: eine ausgefallene Fahrt nur mit ihrer Uhrzeit
      const i=f.aus?'<i class="ba">fällt aus</i>':f.kurz?`<i class="ba">${esc(f.kurz)}</i>`:(f.sp>0?`<i>+${f.sp}</i>`:"")+(f.stoer?'<i class="ba">Störung</i>':"");
      return `<a class="abf ${x.kl||""}" href="#s4" aria-label="${esc(`${x.o}: ${f.aus?"fällt aus":"in "+x.w.replace("′"," min")}${x.u&&!f.aus?", "+ohne(x.u):""}${f.stoer?", Störung":""}`)}"><b class="${x.wkl||""}">${w}</b>${f.aus&&L.s4z?"":`<span>${esc(f.zeit)}</span>`}${i}</a>`;}).join("");
    const gl=[...new Set(s4.filter(x=>!x.f.aus&&x.f.gl).map(x=>x.f.gl))], auch=s4.map(x=>x.auch).filter(Boolean);
    const n=[gl.length===1?"Gl. "+gl[0]:"",s4.some(x=>x.f.db&&!x.f.aus)?"Quelle DB":"",s4.every(x=>x.f.aus||!x.f.rt)&&s4.some(x=>!x.f.aus)?"laut Fahrplan":"",...auch].filter(Boolean).join(" · ");
    az=`<div class="abf-z">${lab}${ab}${n?`<small>${fett(n)}</small>`:""}</div>`;
  }
  const kh=kl.map(x=>`<a class="kachel ${x.kl||""}" href="#${esc(x.ziel||"start")}"${x.pin?' data-pin="1"':""}><small${x.wer&&x.ow?' class="mn"':""}>${x.wer&&x.ow?werMit(x.wer,L.namen)+" "+oben(x.ow):oben(x.o)}</small><b class="${x.wkl||""}${String(x.w).length>7?" lang":""}">${esc(x.w)}</b><small>${fett(x.u||"")}</small></a>`).join("")+mk+az;
  if(k._html!==kh){const alt=k.querySelector(".mu-k");k.innerHTML=kh;k._html=kh;muKachelDa(alt);abfPassen();}
}
/* „Heute“ (unter Fokus und Kacheln): links wer heute wo ist (nur mit PIN-Daten, je Person Symbol, Name, Dienst bzw. Büro und
   darunter klein die Zeiten), rechts Termine und was heute läuft (zeitleisteZeigen). Sind beide den ganzen Tag zu Hause, liegt
   ein grüner Schimmer über dem Kasten (.gf). Antippen einer Person → „Dienst“. Für Vorleseprogramme
   steht alles als Satz im aria-label. */
const wwWort=w=>esc(w).replace("Homeoffice","Home&shy;office").replace("Wochenende","Wochen&shy;ende");   // lange Wörter trennen in schmalen Spalten
function werwoZeigen(L){
  const el=$("#werwo"), box=$("#heute");if(!el)return;
  L=L||lageJetzt();
  const W=L.werwo, t0=W?.tage?.[0];let h="";
  if(W&&t0){
    const p=w=>{const x=W[w][0], nm=L.namen?.[w];
      return `<span class="hp ${x.k||""}"><span class="av">${werSym(w,nm)}</span><span class="ht"><b>${nm?`<span class="wn">${esc(nameKurz(nm))}</span> · `:""}${wwWort(x.w)}</b>${x.s.length?`<small>${esc(x.s.join(" · "))}</small>`:""}</span></span>`;};
    const satz=w=>`${L.namen?.[w]||w}: ${[W[w][0].w,...W[w][0].s].join(" ")}`;
    h=`<a class="h-wer-a" href="#dienst" aria-label="${esc(`Heute – ${satz("du")}; ${satz("sie")}${t0.beide?"; beide zu Hause":""} – antippen für Dienst`)}">${p("du")}${p("sie")}</a>`;
  }
  if(el.hidden!==!h)el.hidden=!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  if(box){box.classList.toggle("gf",!!t0?.beide);box.classList.toggle("mit-wer",!!h);
    const ft=$("#heute-ft"), f=feiertag(bTag(Date.now()))||"", txt=[f,t0?.beide?"beide zu Hause":""].filter(Boolean).join(" · ");
    if(ft){ft.hidden=!txt;if(ft.textContent!==txt)ft.textContent=txt;}}
}
function zeitleisteZeigen(L){
  const el=$("#zeitleiste");if(!el)return;
  L=L||lageJetzt();
  // „Jetzt“ steht nicht in der Liste: die Uhr steht rechts groß, der Fokus zeigt, was gerade gilt
  const z=L.zeitleiste.filter(x=>x.kl!=="jetzt");
  // der Kasten heißt schon „Heute“ – in der Zeitspalte steht das Wort nicht noch einmal: Aufgaben haben dort den Ring zum Abhaken, Termine
  // ohne Uhrzeit „ganzt.“ (wie „Nächste Tage“), der Rest nichts
  const h=z.map(x=>{
    if(x.u==="heute"&&!x.hh)x=x.kal?.ganz?{...x,u:"ganzt.",s:x.s==="ganztägig"?"":x.s}:{...x,u:""};
    if(x.hh)return `<div class="e ${x.kl}">${hhHaken(x.hh.id,x.b)}${hhText(x.b,x.hh,L.namen,false)}</div>`;
    const inner=`<span class="u">${esc(x.u)}</span><b>${x.s4?'<span class="s4b">S4</span>':""}${x.wer&&x.bw!=null?(x.vor?esc(x.vor)+" ":"")+werMit(x.wer,L.namen)+" "+fett(x.bw):fett(x.b)}${x.tag?`<span class="zl-tag">${esc(x.tag)}</span>`:""}</b>${x.s?`<small>${fett(x.s)}</small>`:""}`;
    return x.ziel?`<a class="e ${x.kl||""}" href="#${esc(x.ziel)}"${x.sprung?` data-sprung="${esc(x.sprung)}"`:""}>${inner}</a>`:`<div class="e ${x.kl||""}">${inner}</div>`;}).join("")
    ||`<div class="zl-leer">Heute steht nichts mehr an</div>`;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  zlRand();
}
// „Nächste Tage“: je Tag eine Zeile – Tag (Feiertag), mit PIN-Daten je Person Dienst bzw. Büro (aus werwo), dann Termine und
// Treffer der Merkliste. Sind beide zu Hause, liegt der grüne Schimmer auf der Zeile. Antippen → „Dienst“ (ohne PIN-Daten und
// nur Merkliste → „Freizeit“). Ohne PIN-Daten (und im Besuchsmodus) nur Tag und Termine – und nur Tage, an denen etwas ansteht
// (sonst fällt der Kasten weg). In schmaler Mitte stehen die Termine unter den Personen (index.html).
function tageskartenZeigen(L){
  const el=$("#tageskarten");if(!el)return;
  L=L||lageJetzt();
  const W=L.werwo, mitW=!!(W&&W.tage?.length>1);
  const zeile=(l,t,kl="",s="")=>`<span class="tn-t ${kl}"><i>${esc(l)}</i><span>${t}${s?` <small>${esc(s)}</small>`:""}</span></span>`;
  const zelle=x=>x?`<span class="tn-p ${x.k||""}"><b>${wwWort(x.w)}</b>${x.s.length?`<small>${esc(x.s.join(" · "))}</small>`:""}</span>`:`<span class="tn-p"></span>`;
  const rows=(L.tage||[]).map(k=>{
    const z=[];if(!mitW&&!k.termine.length&&!k.merk.length)return "";
    // Termine und Merkliste gemeinsam nach Uhrzeit; ganztägige/laufende Termine zuerst, Merkliste ohne Uhrzeit zuletzt
    const uz=(u,ohne)=>/^\d\d:\d\d$/.test(u||"")?hmMin(u):ohne;
    const tm=[...k.termine.map(t=>({o:uz(t.u,-1),h:zeile(t.u,esc(t.titel),"te")})),
      ...k.merk.map(m=>({o:uz(m.u,1e4),h:zeile(m.u,`${esc(m.titel)}<em class="zl-tag">Merkliste</em>`,"mk",m.s)}))].sort((a,b)=>a.o-b.o);
    for(const x of tm)z.push(x.h);
    if(k.mehr)z.push(zeile("",`+${k.mehr} weitere`,"mehr"));
    const i=W?W.tage.findIndex(t=>t.d===k.d):-1, beide=i>0&&W.tage[i].beide;
    const ziel=k.privat||k.termine.length?"dienst":k.merk.length?"freizeit":"dienst";
    const tag=`<span class="tn-d"><b>${esc(k.tag.replace(/\d+\.$/,""))}</b>${k.ft?`<small>${esc(k.ft)}</small>`:""}</span>`;
    return `<a class="tn${beide?" gf":""}" href="#${ziel}" data-d="${esc(k.d)}"${beide?` title="beide zu Hause"`:""}>${tag}${mitW?zelle(i>0?W.du[i]:null)+zelle(i>0?W.sie[i]:null):""}<span class="tn-te${z.length?"":" leer"}">${z.join("")||'<span class="tn-l">–</span>'}</span></a>`;
  }).join("");
  const kopf=mitW?`<div class="tn tn-k" aria-hidden="true"><span></span><span>${werMit("du",L.namen)}</span><span>${werMit("sie",L.namen)}</span><span>Termine</span></div>`:"";
  const h=rows?`<div class="tn-lab">Nächste Tage</div>${kopf}${rows}`:"";
  el.classList.toggle("mit-wer",mitW);
  el.hidden=!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  zlRand();
}
// S4-Leiste („S4 Innenstadt“ und drei Fahrten): Passt neben einer Kachel nicht alles in eine Zeile (Ausfälle, Verspätungen), stehen die
// Fahrten gemeinsam unter der Überschrift (.zwei, index.html) – sonst rutschte nur die dritte in eine zweite Zeile
function abfPassen(){
  const z=document.querySelector("#fokus-kacheln .abf-l")?.parentElement, f=z?z.querySelectorAll(".abf"):[];if(!f.length)return;
  z.classList.remove("zwei");
  if(f[f.length-1].offsetTop>f[0].offsetTop)z.classList.add("zwei");
}
// Wand: Bleiben unter Fokus und Kacheln weniger als KOMPAKT px für „Heute“ und „Nächste Tage“ (z. B. Unwetterband, Notiz und
// Saugroboter-Fehler zugleich), wird die Mitte kompakt (.knapp an .mitte: Bänder einzeilig, Fokus und Kacheln kleiner, index.html);
// unter KNAPP px zeigt das Lüftungsband nur seinen Titel (.knapp, einzeilig – der Hinweis entfällt). Erst ohne „knapp“ messen, im
// selben Durchlauf entscheiden (ohne Flackern). Am Handy blättert die Seite: dort ist unten immer genug Platz.
function lueftKnapp(){
  const el=$("#lueft"), u=$("#heute"), KNAPP=260, KOMPAKT=340;if(!u)return;   // ohne Bänder und Kacheln ~520 px
  const mi=u.parentElement;if(!mi.clientHeight)return;   // andere Seite sichtbar: nichts ändern
  const wand=getComputedStyle(mi).overflowY==="hidden";   // nur an der Wand hat die Mitte eine feste Höhe (index.html)
  mi.classList.remove("knapp");el?.classList.remove("knapp");
  fokusPassen();abfPassen();   // Überschrift und S4-Leiste in der vollen Größe einpassen – sie bestimmen mit, wie viel unten bleibt
  const frei=()=>mi.getBoundingClientRect().bottom-(parseFloat(getComputedStyle(mi).paddingBottom)||0)-u.getBoundingClientRect().top;
  const h=wand?frei():1e9;
  if(h<KOMPAKT){mi.classList.add("knapp");fokusPassen();}
  if(h<KNAPP&&el&&!el.hidden)el.classList.add("knapp");
}
// Wand (iPad quer): „Heute“ und „Nächste Tage“ blättern im eigenen Kasten. Läuft einer über, wird er unten weich ausgeblendet
// (.mehr, index.html), solange darunter noch etwas kommt – nicht mitten in einer Zeile abgeschnitten. Am Handy blättert die
// Seite (kein eigener Bildlauf): dort bleibt die Klasse weg.
function zlRand(e){
  if(e?.type!=="scroll")lueftKnapp();   // ändert die Höhe unten – vor dem Messen; beim Blättern nicht nötig
  for(const el of [$("#zeitleiste"),$("#tageskarten")]){if(!el)continue;
    const mehr=/auto|scroll/.test(getComputedStyle(el).overflowY)&&el.scrollHeight-el.clientHeight-el.scrollTop>2;
    if(el.classList.contains("mehr")!==mehr)el.classList.toggle("mehr",mehr);}
  // beim Blättern Katzinger erst setzen, wenn es ruht (sonst ein voller Lauf je Bild – ruckelt auf dem iPad)
  if(e?.type==="scroll"){clearTimeout(zlRand.t);zlRand.t=setTimeout(katzinger,150);}else katzinger();
}
// Panorama hinter der Seite (#pano, index.html): Türme und Kirchen stehen dort, wo nichts darüber liegt – rechts unter dem letzten Kasten der Spalte
// („Zuhause“ selbst reicht bis ganz unten: sein Inhalt zählt), links unter dem letzten Knopf der Leiste. Wird es rechts eng (Regen-Pille, Fenster-Hinweise …),
// rückt erst die ganze Stadt samt Himmel tiefer (--tief, bis 40 px), dann werden die Kirchen kleiner – sie bleiben immer im Bild. Am Handy stehen sie fest
// am Ende der Seite (index.html).
const PANO_RECHTS=":scope>:not(.zuhause),.zuhause>*", PANO_TIEF=40;
// iPad als Web-App: Die Seite endet dort um die Höhe der Statusleiste zu früh. Den Streifen darunter füllt iOS mit der Farbe der Seite, zeichnen lässt sich
// dort nichts (WebKit-Fehler 313800) – die Stadt läuft deshalb nach unten in diese Farbe aus (index.html, html.rand)
function panoRand(){
  if(!navigator.standalone)return false;
  const {width:b,height:h}=screen, px=(innerWidth>innerHeight?Math.min(b,h):Math.max(b,h))-innerHeight;   // screen gilt dort immer hochkant
  return px>0&&px<=PANO_TIEF;
}
function panoPassen(){
  const p=$("#pano"), re=$(".rechts"), zeigt=!HANDY.matches&&getComputedStyle(p).display!=="none";
  const unten=l=>Math.max(0,...[...l].map(e=>e.getBoundingClientRect()).filter(r=>r.height).map(r=>r.bottom+scrollY));
  const setze=(e,k,v)=>{const neu=e.style.getPropertyValue(k)!==v;if(neu)e.style.setProperty(k,v);return neu;};
  const tiefer=px=>{if(setze(document.documentElement,"--tief",px+"px"))katzinger();};   // hinter Katzinger liegt ein Stück desselben Himmels
  document.documentElement.classList.toggle("rand",zeigt&&panoRand());
  if(!zeigt)tiefer(0);
  else{
    if(re.clientHeight){   // nur die Übersicht zeigt die Kirchen; ihr höchster Turm ist 232 px hoch
      const frei=innerHeight-unten(re.querySelectorAll(PANO_RECHTS))-18, max=Math.min(1.25,re.clientWidth/330), tief=Math.round(Math.max(0,Math.min(PANO_TIEF,.75*max*232-frei)));
      tiefer(tief);setze(p,"--st-r",Math.min(max,Math.max(.3,(frei+tief)/232)).toFixed(3));
    }
    const l=(innerHeight-unten($("#nav").querySelectorAll("a"))-14-95)/179;   // der Olympiaturm ragt 179 px über den Horizont, der 95 px über dem unteren Rand der Stadt liegt
    setze(p,"--st-o",l<.55?"0":Math.min(1.15,l).toFixed(3));   // hinter den Knöpfen ist kein Glas: ohne Platz bleibt er weg
  }
  svUebersicht();   // Silvester: Feuerwerk im Himmel unter den Kästen (app/silvester.js)
}
// passt sich an, sobald rechts etwas kommt, geht oder größer wird, sich das Fenster ändert oder die Übersicht wieder zu sehen ist
if(window.ResizeObserver&&$("#pano")){const b=new ResizeObserver(panoPassen);for(const e of [$(".rechts"),$("#nav"),...$(".rechts").querySelectorAll(PANO_RECHTS)])b.observe(e);}
binde("#zeitleiste","scroll",zlRand,{passive:true});binde("#tageskarten","scroll",zlRand,{passive:true});addEventListener("resize",zlRand);
document.fonts?.ready?.then(zlRand).catch(()=>{});
// PIN-Kachel: auf der Dienst-Seite gleich ins PIN-Feld
binde(document,"click",e=>{if(e.target.closest("a[data-pin]"))setTimeout(()=>$("#pin-input")?.focus(),80);});
/* „Zuhause“ (rechte Spalte der Übersicht):
   - Futter und Klo als große Kacheln: antippen stellt direkt zurück (petTipp, wie auf „Haushalt“, mit „Rückgängig“);
     orange ab PET_DUE, rot ab PET_GRR Stunden
   - je Raum eine Zeile „Name · Ist · Feuchte“ in einem Kasten, antippen → „Steuern“ (dort wird mit −/+ geregelt). Darunter klein,
     was auf „Steuern“ als Hinweis steht (Absenkung, Fenster-Pause, Fenster offen; „lüften“ nur, wenn es nicht schon im Lüftungsband steht) bzw. die Rückmeldung einer Eingabe dort.
   Passt die rechte Spalte der Wand nicht ohne Blättern, rückt sie enger zusammen (rechtsEng, Klasse „eng“ in index.html). */
function petVor(t){const a=petAgo(t);return !t?"noch nie":a==="jetzt"?"jetzt":"vor "+a;}
const ZH_RAEUME=6, ZH_OK_MS=5000;   // höchstens 6 Räume · „gesetzt“ steht 5 s
const ZH_TROPFEN='<svg viewBox="0 0 10 13" aria-hidden="true"><path d="M5 .6C3.6 2.8.8 6 .8 8.5a4.2 4.2 0 0 0 8.4 0C9.2 6 6.4 2.8 5 .6Z" fill="currentColor"/></svg>';
let zhTimer=null;
function raeumeHTML(){
  const jetzt=Date.now();let bald=Infinity;
  const imBand=new Set(lueftListe().map(x=>x.id));   // „lüften“ steht schon im Lüftungsband – im Raum bleiben Farbe und Prozent
  const alt=heatAlt();   // Werte zu alt: grau, ohne Hinweise (lüften, Fenster …) – der Stand steht darunter (zuhauseZeigen)
  const h=(Array.isArray(heatData?.raeume)?heatData.raeume:[]).slice(0,ZH_RAEUME).map(r=>{
    const pend=heatPending[r.id], soll=pend?pend.t:r.soll, heizt=(r.leistung||0)>0, feucht=raumFeucht(r), pause=raumPause(r), fs=feuchteStufe(r), fw=feuchteWert(r);
    const ok=!pend&&jetzt-(heatGesetzt[r.id]||0)<ZH_OK_MS;if(ok)bald=Math.min(bald,heatGesetzt[r.id]+ZH_OK_MS-jetzt);
    const sv=soll!=null?f1(soll)+"°":"aus";
    // Hinweis unter dem Namen: zuerst die eigene Eingabe, sonst wie die Hinweise auf „Steuern“
    const [st,stk]=pend?[`stellt auf ${sv} …`,"neu"]:ok?["✓ gesetzt","ok"]:heatNicht[r.id]?["nicht geändert","nicht"]:alt?["",""]:r.ab?[abMarke()[0],"ab"]:pause?[`Fenster · bis ${fmtT(pause.bis)}`,"fe"]
      :r.fenster?["Fenster offen","fe"]:r.fensterOffen?["Fenster offen?","fr"]:feucht&&!imBand.has(r.id)?["lüften","lu"]:["",""];
    const fe=fw!=null?fw+" %":"";
    const kl=["zr",alt?"alt":"",heizt&&!alt?"heizt":"",feucht&&!alt?"feucht":"",fs&&!alt?"fe-"+fs:"",r.an||pend?"":"aus",pend?"neu":"",pend?.busy?"busy":"",ok?"ok":""].filter(Boolean).join(" ");
    const tit=`${r.name}${heizt?` · heizt mit ${Math.round(r.leistung)} %`:""}${feucht?` · ${feuchtTitel(r)}`:""}`;
    return `<div class="${kl}" data-z="${esc(r.id)}" title="${esc(tit+" · eingestellt "+sv)}"><a class="zr-a" href="#steuern" aria-label="${esc(`${r.name}: ${f1(r.ist)} Grad${fe?", Luftfeuchte "+fe:""}, eingestellt ${sv}${st?", "+st:""} – antippen für Steuern`)}">`
      +`<span class="zr-n">${esc(r.name)}</span><span class="zr-i">${f1(r.ist)}°</span><span class="zr-h">${fe?ZH_TROPFEN+esc(fe):""}</span>${st?`<small class="zr-st ${stk}">${esc(st)}</small>`:""}</a></div>`;
  }).join("");
  // „gesetzt“ nach 5 s wieder ausblenden
  clearTimeout(zhTimer);if(bald<Infinity)zhTimer=setTimeout(()=>{if(uebBereit)zuhauseZeigen();},bald+50);
  return h;
}
function zuhauseZeigen(){
  const box=$("#zuhause"), rz=$("#zuhause-r");if(!box||!rz)return;
  const heizPw=!!store.get(HEAT_KEY,""), lichtPw=!!store.get(LICHT_KEY,"");
  const pz=$("#zuhause-pet"), petOk=!!(pz&&lichtUrl&&lichtPw&&petData);
  if(pz){pz.hidden=!petOk;
    if(petOk)for(const b of pz.querySelectorAll(".pk")){
      const a=b.dataset.art, x=petData[a], alt=x?Date.now()-x:Infinity, v=b.querySelector("b"), txt=petVor(x);
      if(v&&v.textContent!==txt){v.textContent=txt;v.classList.toggle("lang",txt.length>8);}
      b.classList.toggle("due",!x||(alt>PET_DUE[a]*3600e3&&alt<=PET_GRR*3600e3));b.classList.toggle("alt",!!x&&alt>PET_GRR*3600e3);
      const was=a==="futter"?"Futter":"Katzenklo", lab=`${was}: ${txt} – antippen: jetzt ${a==="futter"?"gefüttert":"gereinigt"}`;
      if(b.getAttribute("aria-label")!==lab)b.setAttribute("aria-label",lab);
      b.title=(a==="futter"?"Zuletzt gefüttert":"Klo zuletzt gereinigt")+(x?": "+new Date(x).toLocaleString("de-DE",{timeZone:"Europe/Berlin",weekday:"short",hour:"2-digit",minute:"2-digit"}):": noch nie");}}
  // Räume (Anzeige, geregelt wird auf „Steuern“); ohne Heizungsdaten und ohne Passwort der Hinweis darauf
  const rh=raeumeHTML(), hp=$("#zuhause-h"), ohnePw=!rh&&!!heatUrl&&!heizPw;
  rz.hidden=!rh;if(rz._html!==rh){rz.innerHTML=rh;rz._html=rh;}
  if(hp)hp.hidden=!ohnePw;
  // Störung der Heizung (wie auf „Steuern“ im Hinweis über den Räumen) direkt unter den Räumen: kurz, antippen → „Steuern“;
  // bei alten Werten mit ihrem Stand
  const hm=$("#heat-msg"), hf=$("#zuhause-f"), meld=heizPw&&hm&&!hm.hidden?hm.textContent.replace(/\s+/g," ").trim():"";
  const fehler=heizPw&&rh&&heatAlt()?`Heizung: Stand ${heatStandTxt()}${meld?" · "+meld.replace(/ – neuer Versuch gleich\.$/,""):""}`:meld?"Heizung: "+meld:"";
  if(hf){hf.hidden=!fehler;if(hf.textContent!==fehler)hf.textContent=fehler;}
  // Saugroboter: Karte unter den Räumen (auch im Besuchsmodus)
  const sz=$("#zuhause-s");let sh="";try{sh=saKarteHTML();}catch(e){console.warn("Saugroboter:",e&&e.message);}
  if(sz){if(sz.hidden!==!sh)sz.hidden=!sh;if(sz._html!==sh){sz.innerHTML=sh;sz._html=sh;}}
  // Licht: Zahl der Bereiche, in denen es brennt, am Knopf „Steuern“ der Leiste (nichts, wenn alles aus ist); die Namen stehen
  // im title. Offene Notizen stehen als Zettel in der rechten Spalte – dafür gibt es hier kein eigenes Feld mehr.
  const an=lichtData&&lichtPw?lichtData.bereiche.filter(b=>b.an&&!LICHT_AUSBLENDEN.includes(b.name.trim().toLowerCase())):[];
  const nl=$("#nav-licht"), na=nl?.parentElement;
  if(nl&&na){
    const lh=an.length?`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2zM9 20h6v1a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"/></svg>${an.length}`:"";
    const lt=lh?"Licht an: "+an.map(b=>b.name).join(", "):"", la=lh?`Steuern – Licht in ${an.length===1?"einem Bereich":an.length+" Bereichen"} an`:"";
    if(nl.hidden!==!lh)nl.hidden=!lh;
    if(nl._html!==lh){nl.innerHTML=lh;nl._html=lh;}
    if((nl.getAttribute("title")||"")!==lt){if(lt)nl.title=lt;else nl.removeAttribute("title");}
    if((na.getAttribute("aria-label")||"")!==la){if(la)na.setAttribute("aria-label",la);else na.removeAttribute("aria-label");}
  }
  // laufende Absenkung klein neben der Überschrift: „außer Haus“ mit PIN und im Besuchsmodus (der gesendete Plan läuft weiter),
  // Nacht und Abwesenheit mit dem Heizungs-Passwort; im Besuchsmodus ohne Grund
  const ab=absenkAnzeige()?.aktiv, abEl=$("#zuhause-ab");
  const abT=!ab||ab.art==="aussen"&&!besuch&&!privData?"":besuch?`abgesenkt 18° bis ${abWann(ab.bis)}`:ab.art==="nacht"?`Nachtabsenkung bis ${fmtT(ab.bis)}${ab.frueh?" (Frühdienst)":""}`
    :ab.art==="abwesend"?`Abwesend – 18° bis ${abWann(ab.bis)}`:`abgesenkt 18° bis ${fmtT(ab.bis)}`;
  if(abEl){abEl.hidden=!abT;if(abEl.textContent!==abT)abEl.textContent=abT;}
  box.hidden=!petOk&&!rh&&!fehler&&!ohnePw&&!sh;
  lueftZeigen();gastWlanZeigen();
  rechtsEng();
}
/* Lüftungsband (nur auf der Übersicht, über dem Fokus; Aufbau wie das Unwetterband): Räume, die gelüftet werden sollten
   (raumFeucht: ab 65 %, weg erst unter 63 %, nicht bei offenem Fenster) – „Bad lüften · 68 % Luftfeuchte“, mehrere zusammen
   „Bad und Schlafen lüften · 68 % / 66 %“ (feuchteste zuerst); orange, ab 70 % rot. Antippen → „Steuern“. Nichts Privates: auch
   im Besuchsmodus. Nur mit Heizungs-Passwort und höchstens 20 min altem Stand. Es steht in der Mitte (nicht über der ganzen
   Seite): Die Zeitleiste darunter blättert und blendet unten weich aus (zlRand), die rechte Spalte verliert keine Höhe. */
function lueftListe(){
  if(!heatData||!Array.isArray(heatData.raeume)||!store.get(HEAT_KEY,"")||!(Date.now()-Date.parse(heatData.stand)<20*60000))return [];
  return heatData.raeume.filter(r=>r&&raumFeucht(r)).map(r=>({id:r.id,name:String(r.name||"Raum").trim()||"Raum",f:feuchteWert(r)})).sort((a,b)=>b.f-a.f);
}
function lueftZeigen(){
  const el=$("#lueft");if(!el)return;
  const l=lueftListe(), n=l.map(x=>x.name), rot=l.some(x=>x.f>=FEUCHT_BA);
  const wer=n.length<2?n.join(""):n.slice(0,-1).join(", ")+" und "+n[n.length-1];
  // Zahl und „%“ untrennbar (geschütztes Leerzeichen): am Handy bricht die Zeile nie zwischen „72“ und „%“ um
  const h=l.length?`<a class="warn-a" href="#steuern"><b>${ZH_TROPFEN}${esc(`${wer} lüften · ${l.length===1?l[0].f+"\u00a0% Luftfeuchte":l.map(x=>x.f+"\u00a0%").join(" / ")}`)}</b> <small>Fenster 5–10 min weit öffnen · antippen für Steuern</small></a>`:"";
  const kl="warnung lueft"+(h?(rot?" rot":" orange")+(el.classList.contains("knapp")?" knapp":""):"");   // „knapp“ setzt lueftKnapp
  if(el.className!==kl)el.className=kl;
  const neu=el._html!==h||el.hidden!==!h;
  if(el._html!==h){el.innerHTML=h;el._html=h;}
  if(el.hidden!==!h)el.hidden=!h;
  if(neu&&uebBereit)zlRand();   // Band kam, ging oder wurde länger: Platz unten neu prüfen
}
// Sicherheitsnetz Wand: Die rechte Spalte soll ohne Blättern passen. Zuerst „weit“ (große Schrift), dann ohne Hilfen messen; läuft sie über, zuerst „knapp“
// (die Felder der Robby-Karte fallen weg), reicht das nicht, zusätzlich „eng“ (alles rückt zusammen) – im selben Durchlauf,
// also ohne Flackern. Unsichtbar (andere Seite): nichts ändern.
function rechtsEng(){
  const re=$(".rechts");if(!re||!re.clientHeight)return;
  re.classList.remove("knapp","eng");re.classList.add("weit");      // größere Schrift, solange sie ohne Blättern passt (nur an der Wand, index.html)
  if(re.scrollHeight>re.clientHeight+1)re.classList.remove("weit");
  if(re.scrollHeight>re.clientHeight+1)re.classList.add("knapp");   // 1. Stufe: Felder der Robby-Karte (zuletzt, Automatik) weglassen
  if(re.scrollHeight>re.clientHeight+1)re.classList.add("eng");
  saZeilePassen();   // „eng“ ändert die Breite für den Text der Saugroboter-Zeile (kleineres Symbol)
  katzinger();
}
// Pille „Regen ab 13:00 · 70 %“ rechts: nur, wenn der Beginn nicht schon in der Zeitleiste steht (heute, unter den 12 Einträgen)
// und es laut Radar (js/radar.js) nicht gerade regnet
function regenPille(L){
  const pr=$("#pill-rain");if(!pr)return;
  // … und nicht, wenn das Radar die Stunde der Pille ganz als trocken abdeckt
  let inZl=false;if(pr._rg)try{const r=typeof radarRegen==="function"?radarRegen(Date.now()):null;
    inZl=(L||lageJetzt()).zeitleiste.some(x=>x.regen)||!!r?.jetzt||!!(r&&!r.beginn&&Number.isFinite(pr._rg.t)&&pr._rg.t+36e5<=r.bis);}catch{}
  const h=!pr._rg||inZl;if(pr.hidden!==h)pr.hidden=h;
}
function uebersichtZeigen(){
  try{lueftZeigen();}catch(e){console.warn("Übersicht:",e&&e.message);}   // vor dem Zeichnen: das Band ändert die Höhe
  let L=null;try{L=lageJetzt();}catch(e){console.warn("Lage:",e&&e.message);}
  if(L)for(const f of [fokusZeigen,werwoZeigen,zeitleisteZeigen,tageskartenZeigen,regenPille])try{f(L);}catch(e){console.warn("Übersicht:",e&&e.message);}
  try{zuhauseZeigen();}catch(e){console.warn("Übersicht:",e&&e.message);}
  katzinger(L);
}
