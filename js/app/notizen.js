// ---------- js/app.js, Teil „notizen“: Notizen an der Wand ----------
/* ---------- Notizen an der Wand ----------
   Liegen im Lichtdienst (hinter dem Licht-Passwort) und kommen mit der Futter/Klo-Abfrage mit. Eine neue Notiz steht als
   Spruchband unter der Kopfzeile, der Bildschirmrand leuchtet, bis jemand „Gelesen“ tippt; danach bleibt ein ruhiger
   Zettel in der Hinweiszeile, bis „Erledigt“ (oder die Notiz abläuft). Nachts steht sie gedämpft unter dem Datum. */
let nzListe=[], nzBusy=0, nzGen=0, nzBandKey="", nzNachtKey="", nzZettelKey="";
// Wer schreibt: höchstens zwei Kürzel (je ein Großbuchstabe). Sie kommen vom Dienst (mit /kater) und stehen nicht im Projekt;
// das erste bekommt die erste Farbe (.w1), das zweite die zweite (.w2).
let nzAbs=[];
const NZ_KZ=/^\p{Lu}$/u;
const nzGezeigt=new Set(), NZ_VON="nzVon", NZ_EIGEN="nzEigen";   // beide Namen stehen auch in GERAET_GEHEIM (oben)
const NZ_UNSICHTBAR=/[\p{Cc}\p{Cf}\p{Z}\p{M}\s\u115F\u1160\u3164\uFFA0\u2800]/gu;   // nur solche Zeichen: die Notiz gilt als leer
const nzSauber=l=>(Array.isArray(l)?l:[]).filter(n=>n&&typeof n.id==="string"&&typeof n.text==="string"&&Number.isFinite(n.t)&&typeof n.von==="string"&&NZ_KZ.test(n.von))
  .map(n=>({id:n.id,text:[...n.text].slice(0,200).join(""),t:n.t,von:n.von,bis:Number.isFinite(n.bis)?n.bis:null,gelesen:Number.isFinite(n.gelesen)?n.gelesen:null}));
// Auf dem Handy, mit dem die Notiz geschrieben wurde, steht sie ruhig als „wartet“ – sonst tippt man dort „Gelesen“, um das
// Band loszuwerden, und an der Wand erscheint sie nie. Auf dem iPad (auch an der Wand selbst) erscheint sie immer groß.
const nzEigene=()=>{const l=store.get(NZ_EIGEN,[]);return Array.isArray(l)?l.filter(x=>typeof x==="string"):[];};
const nzHandy=()=>Math.min(screen.width,screen.height)<600;   // Handy, auch quer gehalten (kürzere Bildschirmseite)
const nzEigen=n=>!n.gelesen&&nzHandy()&&nzEigene().includes(n.id);
const nzAktiv=()=>!!(lichtUrl&&store.get(LICHT_KEY,"")&&petData);
const nzGueltig=()=>nzListe.filter(n=>!n.bis||n.bis>Date.now()).sort((a,b)=>a.t-b.t);
// Satz: kein Umbruch vor „–“ und zwischen Zahl und Einheit („16 Uhr“)
const nzTypo=t=>t.replace(/ (–|-) /g," $1 ").replace(/(\d) (Uhr|min|°)/g,"$1 $2");
const nzWk=v=>v===nzAbs[0]?"w1":"w2";
const nzTag=ms=>fmtMit(F_TAG,ms);
const nzZeit=ms=>{const d=nzTag(ms);return (d===berlinDay()?"heute":d===berlinDay(-1)?"gestern":fmtD(ms))+" "+fmtT(ms);};
const nzGilt=n=>{if(!n.bis)return "bis erledigt";const d=nzTag(n.bis-1);return d===berlinDay()?"bis heute":d===berlinDay(1)?"bis morgen":"bis "+fmtD(n.bis-1);};
function nzAlter(ts){const m=Math.max(1,Math.round((Date.now()-ts)/6e4));return m<60?m+" min":Math.floor(m/60)+" h"+(m%60?" "+(m%60)+" min":"");}
const nzSig=v=>`<svg class="nz-sig" viewBox="0 0 96 96" aria-hidden="true"><circle class="o" cx="48" cy="48" r="45"/><circle class="o2" cx="48" cy="48" r="38"/><circle class="rip" cx="48" cy="48" r="22"/><circle class="rip r2" cx="48" cy="48" r="22"/><circle class="ring" cx="48" cy="48" r="25"/><circle class="core ${nzWk(v)}" cx="48" cy="48" r="22"/><text x="48" y="49.5">${esc(v)}</text></svg>`;
const NZ_OK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12.5l4 4L18 8"/></svg>';
const NZ_ERL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12.5l4.5 4.5L15 8.5"/><path d="M11.5 17L20 8.5"/></svg>';
const NZ_UHR='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
function nzBandHtml(n,mehr){
  return `<section class="nz-band" role="alert" aria-label="Neue Notiz"${[...n.text].length>110?" data-lang":""} data-id="${esc(n.id)}">
  ${nzSig(n.von)}
  <div class="nz-inhalt">
    <div class="nz-meta"><span class="nz-tag"><i class="nz-lampe"></i>Neue Notiz</span><span class="nz-nw">von ${esc(n.von)} · ${esc(nzZeit(n.t))}</span><span class="nz-nw nz-gilt">${esc(nzGilt(n))}</span>${mehr?`<span class="nz-mehr">+${mehr} weitere</span>`:""}
      <span class="nz-alter">${NZ_UHR}seit <span class="nz-a">${esc(nzAlter(n.t))}</span></span></div>
    <div class="nz-text">${esc(nzTypo(n.text))}</div>
  </div>
  <div class="nz-knoepfe">
    <button type="button" class="nz-ok" data-a="gelesen">${NZ_OK}Gelesen</button>
    <button type="button" class="nz-erl" data-a="erledigt">${NZ_ERL}Schon erledigt</button>
  </div>
</section>`;
}
function nzZeigen(){
  const an=nzAktiv(), alle=an?nzGueltig():[], neu=alle.filter(n=>!n.gelesen&&!nzEigen(n)), gel=alle.filter(n=>n.gelesen||nzEigen(n));
  const band=neu[neu.length-1]||null, zettel=gel[gel.length-1]||null, R=document.documentElement;
  const box=$("#nz"), z=$("#nz-zettel"), nb=$("#nz-nacht"), nn=$("#nz-neu");
  if(uebBereit)zuhauseZeigen();
  if(nn)nn.hidden=!an;
  if(!box||!z||!nb)return;
  R.classList.toggle("nz-offen",!!band);R.classList.toggle("nz-gelesen",!band&&!!zettel);
  const li=$("#nz-licht");if(li)li.hidden=!band;
  // Spruchband: nur neu aufbauen, wenn sich etwas geändert hat (das Alter wird nur nachgeführt)
  const bk=band?[band.id,band.text,band.von,band.bis,neu.length,nzTag(Date.now())].join("|"):"";
  if(bk!==nzBandKey||(band&&box.querySelector(".nz-band.zu"))){nzBandKey=bk;   // „zu“: Gelesen schlug fehl – Band wieder aufbauen
    if(!band){box.innerHTML="";box.hidden=true;}
    else{box.innerHTML=nzBandHtml(band,neu.length-1);box.hidden=false;
      const sec=box.querySelector(".nz-band");
      // neue Notiz: die große Musik-Ansicht liegt darüber und verdeckte sie – klein machen (ohne „weggetippt“ zu merken: nach
      // „Gelesen“ und 20 s Ruhe kommt sie von selbst wieder)
      if(!nzGezeigt.has(band.id)){nzGezeigt.add(band.id);sec.classList.add("ein");if(typeof muGross!=="undefined"&&muGross)muZu(false);}}
  }else if(band){const a=box.querySelector(".nz-a");if(a)a.textContent=nzAlter(band.t);}
  // ruhiger Zettel in der Hinweiszeile (neueste gelesene Notiz; weitere über „+n“)
  const wartet=!!zettel&&!zettel.gelesen, zk=zettel&&!band?[zettel.id,zettel.text,zettel.von,gel.length,wartet].join("|"):"";
  if(zk!==nzZettelKey){nzZettelKey=zk;
    if(!zk){z.innerHTML="";z.hidden=true;}
    else{z.innerHTML=`<span class="nz-z-ico" title="${wartet?"wartet auf Bestätigung":"gelesen"}">${wartet?NZ_UHR:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h10.5L19 7.5V20H5z"/><path d="M8.5 12h7M8.5 15.5h5"/></svg>'}</span><span class="nz-z-t" role="button" tabindex="0" title="ganzen Text zeigen">${esc(nzTypo(zettel.text))}</span>${gel.length>1?`<span class="nz-z-mehr">+${gel.length-1}</span>`:""}<span class="nz-z-m">${wartet?'<span class="nz-z-w">wartet</span>':""}<span class="nz-wer ${nzWk(zettel.von)}">${esc(zettel.von)}</span>${esc(fmtT(zettel.t))}</span><button type="button" class="nz-z-ok" data-a="erledigt" data-id="${esc(zettel.id)}">${wartet?"Zurückziehen":NZ_OK+"Erledigt"}</button>`;
      z.classList.toggle("wartet",wartet);z.hidden=false;z.classList.remove("ein");void z.offsetWidth;z.classList.add("ein");}
  }
  // Nachtanzeige: gedämpft unter dem Datum, solange die Notiz ungelesen ist
  const nk=band?[band.id,band.text,band.von].join("|"):"";
  if(nk!==nzNachtKey){nzNachtKey=nk;
    nb.hidden=!band;nb.toggleAttribute("data-lang",!!band&&[...band.text].length>110);
    nb.innerHTML=band?`<div class="nz-n-k"><i class="nz-led"></i>Notiz von <span class="nz-wer ${nzWk(band.von)}">${esc(band.von)}</span> · ${esc(fmtT(band.t))}</div><div class="nz-n-t">${esc(nzTypo(band.text))}</div>`:"";}
  const h=document.querySelector(".nt-hint");if(h)h.textContent=band?"Antippen, um die Notiz zu lesen":"Antippen für 2 Minuten volle Ansicht";
  if(offen("nz-pop"))nzPopZeigen();
  if(uebBereit){rechtsEng();zlRand();}   // Zettel/Band kam oder ging: passt die rechte Spalte noch, wie viel Platz bleibt unten?
}
// Aktion an den Lichtdienst; die Anzeige ändert sich sofort und wird bei einem Fehler zurückgesetzt
async function nzAktion(aktion,id,vorher){
  nzBusy++;nzGen++;
  try{const d=await lichtCall("/notiz",{aktion,id});nzListe=nzSauber(d?.notizen);return true;}
  catch(e){if(vorher)nzListe=vorher;toast("Nicht gespeichert: "+errTxt(e));return false;}
  finally{nzBusy--;nzGen++;nzZeigen();}
}
function nzGelesen(id){
  const vorher=nzListe.map(n=>({...n})), n=nzListe.find(x=>x.id===id);if(!n)return;
  n.gelesen=Date.now();nzBusy++;nzGen++;   // ab jetzt überschreibt keine Abfrage die Anzeige, bis die Antwort da ist
  const sec=document.querySelector(`#nz .nz-band[data-id="${CSS.escape(id)}"]`);
  const weiter=async()=>{nzZeigen();try{await nzAktion("gelesen",id,vorher);}finally{nzBusy--;}};
  if(sec&&!matchMedia("(prefers-reduced-motion:reduce)").matches){sec.classList.remove("ein");sec.classList.add("zu");
    let fertig=false;const f=()=>{if(!fertig){fertig=true;weiter();}};sec.addEventListener("animationend",f,{once:true});setTimeout(f,600);}
  else weiter();
}
async function nzErledigt(id){
  const vorher=nzListe.map(n=>({...n})), n=nzListe.find(x=>x.id===id);if(!n)return;
  const zurueckgezogen=nzEigen(n);
  nzListe=nzListe.filter(x=>x.id!==id);nzGen++;nzZeigen();
  if(await nzAktion("erledigt",id,vorher))toast(zurueckgezogen?"Notiz zurückgezogen":"Notiz erledigt",async()=>{nzBusy++;nzGen++;
    try{const d=await lichtCall("/notiz",{aktion:"zurueck",id});nzListe=nzSauber(d?.notizen);}finally{nzBusy--;nzGen++;nzZeigen();}});
}
binde("#nz","click",e=>{const b=e.target.closest("button[data-a]"),sec=e.target.closest(".nz-band");if(!b||!sec)return;
  if(b.dataset.a==="gelesen")nzGelesen(sec.dataset.id);else nzErledigt(sec.dataset.id);});
// Zettel: „Erledigt“ oder Antippen des Textes zeigt alle gelesenen Notizen mit ganzem Text
function nzPopZeigen(){
  const gel=nzGueltig().filter(n=>n.gelesen||nzEigen(n)).reverse(), box=$("#nz-pop-in");
  if(!gel.length||document.documentElement.classList.contains("nz-offen")){$("#nz-pop").hidden=true;return;}
  box.innerHTML=gel.map(n=>`<div class="nz-pop-n"><div class="nz-pop-k"><span class="nz-wer ${nzWk(n.von)}">${esc(n.von)}</span>${esc(nzZeit(n.t))} · ${esc(nzGilt(n))}${n.gelesen?"":" · wartet auf Bestätigung"}</div><div class="nz-pop-t">${esc(nzTypo(n.text))}</div><div class="nz-pop-z"><button type="button" data-a="zu">Schließen</button><button type="button" class="erl" data-a="erledigt" data-id="${esc(n.id)}">${n.gelesen?NZ_OK+"Erledigt":"Zurückziehen"}</button></div></div>`).join("");
  const r=$("#nz-zettel").getBoundingClientRect(), w=box.offsetWidth, da=r.width>0;   // Zettel nicht zu sehen: mittig
  box.style.left=Math.round(da?Math.max(12,Math.min(innerWidth-w-12,r.left)):(innerWidth-w)/2)+"px";
  box.style.top=Math.round(Math.max(12,Math.min(da?r.bottom+10:innerHeight*.2,innerHeight-box.offsetHeight-12)))+"px";
}
binde("#nz-zettel","click",e=>{const b=e.target.closest("button[data-a=erledigt]");
  if(b){nzErledigt(b.dataset.id);return;}
  if(e.target.closest(".nz-z-t")){$("#nz-pop").hidden=false;nzPopZeigen();}});
binde("#nz-zettel","keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.closest(".nz-z-t")){e.preventDefault();$("#nz-pop").hidden=false;nzPopZeigen();}});
binde("#nz-pop","click",e=>{const b=e.target.closest("button[data-a]");
  if(b?.dataset.a==="erledigt"){nzErledigt(b.dataset.id);return;}
  if(b||e.target===e.currentTarget)$("#nz-pop").hidden=true;});
// Schreiben: Popover am ✎-Knopf; den Absender merkt sich jedes Gerät. Die Knöpfe entstehen aus den Kürzeln des Dienstes;
// solange dort weniger als zwei hinterlegt sind, steht daneben ein Feld für ein neues Kürzel (der Dienst merkt es sich
// mit der ersten Notiz).
let nzGiltWahl="offen";
function nzVonBauen(){
  const box=$("#nz-s-von"), k=nzAbs.join("");
  if(!box||box.dataset.k===k)return;
  box.dataset.k=k;
  box.innerHTML=nzAbs.map((v,i)=>`<button type="button" class="w${i+1}" data-v="${esc(v)}" aria-label="Von ${esc(v)}">${esc(v)}</button>`).join("")
    +(nzAbs.length<2?`<input id="nz-s-kz" type="text" maxlength="1" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="?" aria-label="${nzAbs.length?"Neues Kürzel":"Kürzel"} (ein Buchstabe)">`:"");
}
function nzAbsSetzen(a){
  if(!Array.isArray(a))return;   // Antwort ohne die Angabe: Stand behalten
  const neu=[...new Set(a.filter(x=>typeof x==="string"&&NZ_KZ.test(x)))].slice(0,2);
  if(neu.join("")===nzAbs.join(""))return;
  nzAbs=neu;
  if(offen("nz-schreib"))nzSchreibStand();else nzVonBauen();
}
function nzSchreibStand(){
  nzVonBauen();
  const t=$("#nz-s-text").value, n=[...t.trim()].length, an=Math.ceil(n/10), von=store.get(NZ_VON,"");
  $("#nz-s-seg").innerHTML=Array.from({length:20},(_,i)=>`<i${i<an?` class="an${i>=16?" voll":""}"`:""}></i>`).join("");
  $("#nz-s-zahl").textContent=n+" / 200";
  $("#nz-s-von").querySelectorAll("button").forEach(b=>b.classList.toggle("an",b.dataset.v===von));
  const kz=$("#nz-s-kz");if(kz&&document.activeElement!==kz)kz.value=von&&!nzAbs.includes(von)?von:"";
  $("#nz-s-gilt").querySelectorAll("button").forEach(b=>b.classList.toggle("an",b.dataset.g===nzGiltWahl));
  $("#nz-s-vonhint").textContent=von?`dieses Gerät merkt sich „${von}“`:nzAbs.length?"Wer schreibt? Einmal antippen":"Wer schreibt? Kürzel eintragen (ein Buchstabe)";
  $("#nz-s-sig").innerHTML=nzSig(von||nzAbs[0]||"");$("#nz-s-sig").style.visibility=von?"":"hidden";
  const info=$("#nz-s-info");   // eine Fehlermeldung verschwindet, sobald etwas geändert wird
  if(info.classList.contains("nz-s-fehler")&&(info.dataset.grund==="leer"?n>0:info.dataset.grund==="von"?!!von:true)){info.textContent="Leuchtet an der Wand, bis jemand „Gelesen“ tippt.";info.classList.remove("nz-s-fehler");delete info.dataset.grund;}
}
function nzSchreibAuf(){
  $("#nz-schreib").hidden=false;$("#nz-neu").classList.add("an");$("#nz-s-info").textContent="Leuchtet an der Wand, bis jemand „Gelesen“ tippt.";$("#nz-s-info").classList.remove("nz-s-fehler");
  nzSchreibStand();nzSchreibOrt();
  setTimeout(()=>$("#nz-s-text").focus(),60);
}
// unter den ✎-Knopf setzen, der Pfeil zeigt auf seine Mitte (auch nach dem Drehen des Geräts)
function nzSchreibOrt(){
  const box=$("#nz-s-box");box.style.maxHeight=box.style.overflowY="";
  if(box.offsetHeight>innerHeight-24){box.style.maxHeight=(innerHeight-24)+"px";box.style.overflowY="auto";}   // Handy quer: Knöpfe erreichbar
  const k=$("#nz-neu").getBoundingClientRect(), w=box.offsetWidth, da=k.width>0;   // Knopf nicht zu sehen: mittig, ohne Pfeil
  const left=da?Math.max(12,Math.min(innerWidth-w-12,k.left+k.width/2-w/2)):(innerWidth-w)/2;
  box.style.left=Math.round(left)+"px";box.style.top=Math.round(Math.min(da?k.bottom+14:innerHeight*.12,Math.max(12,innerHeight-box.offsetHeight-12)))+"px";
  box.style.setProperty("--pfeil",Math.round(k.left+k.width/2-left)+"px");box.classList.toggle("mitte",!da);
}
addEventListener("resize",()=>{if(offen("nz-schreib"))nzSchreibOrt();if(offen("nz-pop"))nzPopZeigen();});
function nzSchreibZu(){const w=$("#nz-schreib");if(w)w.hidden=true;$("#nz-neu")?.classList.remove("an");}
binde("#nz-neu","click",()=>{offen("nz-schreib")?nzSchreibZu():nzSchreibAuf();});
// höchstens 200 Zeichen (wie der Dienst zählt: ein Emoji ist ein Zeichen)
binde("#nz-s-text","input",()=>{
  const t=$("#nz-s-text"),z=[...t.value],zuviel=z.length-200;
  if(zuviel>0){const c=[...t.value.slice(0,t.selectionStart)].length, ab=Math.max(0,c-zuviel), vorn=z.slice(0,ab).join("");   // das zuletzt Eingefügte kürzen, nicht das Ende
    t.value=vorn+z.slice(Math.max(c,ab+zuviel)).join("");t.setSelectionRange(vorn.length,vorn.length);}
  if(isNight())wakeUntil=Math.max(wakeUntil,Date.now()+2*60000);   // nachts: solange getippt wird, bleibt die volle Ansicht
  nzSchreibStand();});
binde("#nz-s-gilt","click",e=>{const b=e.target.closest("button[data-g]");if(b){nzGiltWahl=b.dataset.g;nzSchreibStand();}});
binde("#nz-s-von","click",e=>{const b=e.target.closest("button[data-v]");if(b){store.set(NZ_VON,b.dataset.v);nzSchreibStand();}});
binde("#nz-s-von","input",e=>{
  if(e.target.id!=="nz-s-kz")return;
  const v=[...e.target.value.trim().toUpperCase()].slice(0,1).join(""), gut=NZ_KZ.test(v);   // nur ein Buchstabe
  e.target.value=gut?v:"";
  if(gut)store.set(NZ_VON,v);else if(!nzAbs.includes(store.get(NZ_VON,"")))store.set(NZ_VON,"");
  nzSchreibStand();});
binde("#nz-s-zu","click",nzSchreibZu);binde("#nz-s-ab","click",nzSchreibZu);
binde("#nz-schreib","click",e=>{if(e.target===e.currentTarget)nzSchreibZu();});
addEventListener("keydown",e=>{if(e.key!=="Escape")return;if(offen("nz-schreib"))nzSchreibZu();if(offen("nz-pop"))$("#nz-pop").hidden=true;});
binde("#nz-s-box","submit",async e=>{
  e.preventDefault();
  const text=$("#nz-s-text").value.replace(/\s+/g," ").trim(), von=store.get(NZ_VON,""), info=$("#nz-s-info"), los=$("#nz-s-los");
  const fehler=(t,grund="")=>{info.textContent=t;info.classList.add("nz-s-fehler");info.dataset.grund=grund;};
  if(!text.replace(NZ_UNSICHTBAR,"")){fehler("Bitte erst etwas schreiben.","leer");$("#nz-s-text").focus();return;}
  if(!NZ_KZ.test(von)||(nzAbs.length>=2&&!nzAbs.includes(von))){
    fehler(nzAbs.length>=2?`Bitte antippen, wer schreibt (${nzAbs.join(" oder ")}).`:nzAbs.length?"Bitte antippen, wer schreibt – oder ein neues Kürzel eintragen.":"Bitte das Kürzel eintragen, wer schreibt (ein Buchstabe).","von");return;}
  const bis=nzGiltWahl==="heute"?berlinMs(berlinDay(1),"00:00"):nzGiltWahl==="morgen"?berlinMs(berlinDay(2),"00:00"):null;
  los.disabled=true;nzBusy++;nzGen++;
  try{const d=await lichtCall("/notiz",{aktion:"neu",text,von,bis});nzListe=nzSauber(d?.notizen);nzAbsSetzen(d?.absender);
    if(typeof d?.id==="string")store.set(NZ_EIGEN,[...nzEigene().slice(-9),d.id]);   // diese Notiz stammt von hier
    $("#nz-s-text").value="";nzGiltWahl="offen";nzSchreibZu();toast("Notiz hängt an der Wand");}
  catch(e2){fehler("Nicht gespeichert: "+errTxt(e2));}
  finally{los.disabled=false;nzBusy--;nzGen++;nzZeigen();}
});
