// ---------- js/app.js, Teil „haushalt“: Haushalts-Rad – wiederkehrende Aufgaben ----------
let hhListe=[], hhGen=0, hhInfoId=null, hhEd=null, hhImport=null;const hhBusy={};   // Haushalts-Rad (unten: hh…)

/* ---------- Haushalts-Rad: wiederkehrende Aufgaben ----------
   Liegen im Lichtdienst (hinter dem Licht-Passwort, /haushalt) und kommen mit der Futter/Klo-Abfrage mit – gleicher Stand auf
   allen Geräten, nichts davon steht im öffentlichen Code. Jede Aufgabe: Name, Abstand in Tagen, wer (du/sie/abwechselnd/egal),
   zuletzt erledigt, dazu frei ein Hinweis und ein Link (z. B. zu Bildern). Fällig ist sie am Tag „zuletzt + Abstand“ (noch nie
   erledigt: heute). Fällige stehen oben in der Zeitleiste der Übersicht (✓ hakt ab, mit „Rückgängig“; Text antippen: Hinweis),
   ihre Zahl neben „Zuhause“; alle stehen im Kasten „Aufgaben“ auf „Haushalt“. Auch im Besuchsmodus sichtbar. */
const HH_MAX=30, HH_ZL=3, HH_TAGE=[[1,"täglich"],[3,"alle 3 Tage"],[7,"jede Woche"],[14,"alle 2 Wochen"],[28,"alle 4 Wochen"],[56,"alle 8 Wochen"],[91,"alle 3 Monate"]];
const hhAktiv=()=>nzAktiv();
// nur übernehmen, was die Seite anzeigen kann (Link: nur https)
const hhAdresse=u=>{try{return new URL(u).protocol==="https:";}catch{return false;}};   // (URL.canParse kennt ein älteres iPad nicht)
function hhFelder(a){
  if(!a||typeof a!=="object"||typeof a.name!=="string"||!Number.isInteger(a.tage)||a.tage<1||a.tage>400)return null;
  const name=[...a.name.replace(/\p{Cc}/gu," ").replace(/\s+/g," ").trim()].slice(0,60).join("");if(!name)return null;
  const wer=["du","sie","ab"].includes(a.wer)?a.wer:"";
  return {name,tage:a.tage,wer,dran:wer==="ab"?(a.dran==="sie"?"sie":"du"):null,zuletzt:Number.isFinite(a.zuletzt)&&a.zuletzt>0?a.zuletzt:null,
    hinweis:typeof a.hinweis==="string"?[...a.hinweis.replace(/[^\P{Cc}\n]/gu," ")].slice(0,800).join("").trim():"",
    link:typeof a.link==="string"&&a.link.length<=300&&/^https:\/\/[^\s<>"'`\\]+$/.test(a.link)&&hhAdresse(a.link)?a.link:""};
}
const hhSauber=l=>(Array.isArray(l)?l:[]).filter(a=>a&&/^[0-9a-f]{12}$/.test(a.id)).map(a=>{const f=hhFelder(a);return f?{id:a.id,...f}:null;}).filter(Boolean).slice(0,HH_MAX);
const hhDiff=(a,b)=>Math.round((Date.parse(b+"T12:00:00Z")-Date.parse(a+"T12:00:00Z"))/864e5);   // Tage von a bis b
const hhAlle=t=>(HH_TAGE.find(x=>x[0]===t)||[])[1]||(t%7===0&&t<=84?`alle ${t/7} Wochen`:`alle ${t} Tage`);
// Stand einer Aufgabe: Rest in Tagen (0 = heute fällig, negativ = überfällig), Text, Farbe, Anteil des Abstands, wer dran ist
function hhStand(a,jetzt){
  const heute=bTag(jetzt), nie=!a.zuletzt, faellig=nie?heute:dnPlus(bTag(a.zuletzt),a.tage), rest=hhDiff(heute,faellig);
  const txt=nie?"noch nie erledigt":rest<-1?`seit ${-rest} Tagen fällig`:rest===-1?"seit gestern fällig":rest===0?"heute fällig":rest===1?"morgen fällig":rest<=14?`in ${rest} Tagen`:"am "+tagKurz(faellig);
  return {rest,txt,kl:rest<0?"ba":rest===0?"wa":"",p:nie?1:Math.min(1,Math.max(0,(a.tage-rest)/a.tage)),dran:a.wer==="ab"?a.dran||"du":a.wer||""};
}
const hhSortiert=(l,jetzt)=>l.map(a=>({a,s:hhStand(a,jetzt)})).sort((x,y)=>x.s.rest-y.s.rest||x.a.name.localeCompare(y.a.name,"de"));
const hhRing=p=>`<svg class="hh-ring" viewBox="0 0 24 24" aria-hidden="true"><circle class="g" cx="12" cy="12" r="9.5"/><circle class="v" cx="12" cy="12" r="9.5" stroke-dasharray="${(59.7*Math.min(1,Math.max(.05,p))).toFixed(1)} 60"/></svg>`;
// Text einer Aufgabe (Zeitleiste und Kasten): antippen öffnet den Hinweis; k = {id,p,txt,dran,tage,info}; ring: ob der Ring davor
// steht (in der Zeitleiste steht er in der Zeitspalte)
function hhText(name,k,namen,ring=true){
  return `<button type="button" class="hh-t" data-hh-info="${esc(k.id)}" aria-haspopup="dialog"><b>${ring?hhRing(k.p):""}<span>${esc(name)}</span></b>`
    +`<small><span class="hh-f">${esc(ring?k.txt:k.txt.replace(/ (fällig|erledigt)$/,""))}</span> · ${k.dran?werMit(k.dran,namen)+(ring?" ist dran":""):esc(hhAlle(k.tage))}${k.info?(ring?" · Hinweis ›":" ›"):""}</small></button>`;
}
const hhHaken=(id,name)=>`<button type="button" class="hh-ok" data-hh-ok="${esc(id)}" aria-label="${esc(name)}: erledigt"${hhBusy[id]?" disabled":""}>✓</button>`;
function hhKasten(){
  const box=$("#haushalt"), l=$("#hh-l");if(!box||!l)return;
  const an=hhAktiv();if(box.hidden!==!an)box.hidden=!an;
  hhLeerZeigen();
  if(!an){if(l._html){l.innerHTML="";l._html="";}return;}
  const nm=namenSicht(), s=hhSortiert(hhListe,Date.now()), n=s.filter(x=>x.s.rest<=0).length;
  setzT("#hh-zahl",s.length?(n?n+" fällig":"nichts fällig"):"");
  const h=s.map(({a,s})=>`<div class="hh-z ${s.kl}">${hhText(a.name,{id:a.id,p:s.p,txt:s.txt,dran:s.dran,tage:a.tage,info:!!(a.hinweis||a.link)},nm)}${hhHaken(a.id,a.name)}</div>`).join("")
    ||'<p class="muted hh-leer">Noch keine Aufgaben – mit „＋ Aufgabe“ anlegen.</p>';
  if(l._html!==h){l.innerHTML=h;l._html=h;}
  const nb=$("#hh-neu");if(nb)nb.hidden=hhListe.length>=HH_MAX;
}
// Hinweise in „Haushalt“, wenn ohne Licht-Passwort bzw. Dienst nichts zu bedienen ist (Dieses Gerät bleibt bedienbar). Ohne
// Passwort steht oben einer für alles (Aufgaben, Futter, Klo und – mit Dienst – der Saugroboter); der Saugroboter bekommt dann
// keinen zweiten, auch nicht „kein Dienst eingerichtet“ bzw. „gerade nicht erreichbar“ (das sagt er erst mit Passwort). Sonst beim
// Saugroboter leise: kein Dienst eingerichtet, gerade nicht erreichbar, Passwort fehlt (ohne Lichtdienst) – nie zwei zugleich
function hhLeerZeigen(){
  let an=false;try{an=hhAktiv();}catch{}   // (vor dem Ende des Skripts noch nicht da: dann gilt „nicht aktiv“)
  const pass=!!store.get(LICHT_KEY,""), hh=!an&&!!lichtUrl&&!pass&&!abgemeldet, sa=!!saUrl;
  const lt=hh?(sa?"Aufgaben, Futter, Klo und der Saugroboter brauchen":"Aufgaben, Futter und Klo brauchen")+" das Licht-Passwort – unter „Steuern“ → Licht eingeben.":"";
  const st=abgemeldet||hh?"":saUrl===""?"Kein Saugroboter-Dienst eingerichtet.":!saUrl?(saUrlFehl?"Saugroboter-Dienst gerade nicht erreichbar – neuer Versuch läuft.":"")
    :!pass?"Der Saugroboter braucht das Licht-Passwort – unter „Steuern“ → Licht eingeben.":"";
  for(const [id,t] of [["hh-leer",lt],["sa-leer",st]]){const el=document.getElementById(id);if(el){if(el.hidden!==!t)el.hidden=!t;setzT("#"+id,t);}}
}
// nach neuen Daten: Kasten, offenes Fenster, Übersicht (Zeitleiste und Zähler) – und ein wartender Link mit Aufgaben
function hhZeigen(){
  try{hhKasten();hhInfoZeigen();if(uebBereit)uebersichtZeigen();hhImportWeiter();}catch(e){console.warn("Haushalt:",e&&e.message);}
}
function hhNeu(l){hhListe=hhSauber(l);hhZeigen();}
async function hhSenden(body){
  hhGen++;
  try{const d=await lichtCall("/haushalt",body);hhNeu(d.haushalt);}
  catch(e){if(e.status===401||e.status===429)lichtFail(e);throw e;}
  finally{hhGen++;}
}
// ✓: jetzt erledigt (bei „abwechselnd“ ist danach der andere dran); 3 s kein zweiter Tipp (er überschriebe den Stand für „Rückgängig“)
async function hhErledigt(id){
  const a=hhListe.find(x=>x.id===id);if(!a||hhBusy[id])return;
  hhBusy[id]=true;setTimeout(()=>{delete hhBusy[id];hhZeigen();},3000);hhZeigen();
  if(navigator.vibrate)navigator.vibrate(20);
  try{await hhSenden({aktion:"erledigt",id});katzingerTat("aufgabe");toast(`„${a.name}“ erledigt`,()=>hhSenden({aktion:"zurueck",id}));}
  catch(e){toast("Nicht gespeichert: "+errTxt(e));}
}
// ---- Fenster „Hinweis“: Stand, Hinweistext, Link ----
function hhInfoZu(){const w=$("#hh-info");if(w&&!w.hidden)w.hidden=true;hhInfoId=null;}
function hhInfoZeigen(){
  const w=$("#hh-info");if(!w||w.hidden)return;
  const a=hhListe.find(x=>x.id===hhInfoId);if(!a||!hhAktiv())return hhInfoZu();
  const s=hhStand(a,Date.now()), el=$("#hh-info-s"), hi=$("#hh-info-h"), li=$("#hh-info-l");
  setzT("#hh-info-t",a.name);
  const h=`<span class="${s.kl}"><span class="hh-f">${esc(s.txt)}</span></span> · ${esc(hhAlle(a.tage))}${a.zuletzt?" · zuletzt "+esc(tagKurz(bTag(a.zuletzt))):""}${s.dran?` · ${werMit(s.dran,namenSicht())} ist dran`:""}`;
  if(el&&el._html!==h){el.innerHTML=h;el._html=h;}
  if(hi){hi.hidden=!a.hinweis;if(hi.textContent!==a.hinweis)hi.textContent=a.hinweis;}
  if(li){li.hidden=!a.link;if(a.link){if(li.getAttribute("href")!==a.link)li.setAttribute("href",a.link);let host="";try{host=new URL(a.link).hostname;}catch{}setzT("#hh-info-lh",host?"("+host+")":"");}else li.removeAttribute("href");}
  const ok=$("#hh-info-ok");if(ok)ok.disabled=!!hhBusy[a.id];
}
function hhInfoAuf(id){
  const w=$("#hh-info");if(!w||!hhListe.some(x=>x.id===id))return;
  hhInfoId=id;w.hidden=false;hhInfoZeigen();setTimeout(()=>$("#hh-info-zu")?.focus(),60);
}
// ---- Fenster „Aufgabe“: anlegen und ändern ----
function hhEdZu(){const w=$("#hh-ed");if(w&&!w.hidden)w.hidden=true;hhEd=null;}
function hhEdChips(){
  if(!hhEd)return;
  const nm=namenSicht(), wn=w=>werSym(w,nm?.[w])+`<span aria-hidden="true">${esc(nm?.[w]?nameKurz(nm[w]):w==="du"?"Du":"Sie")}</span>`;
  const chip=(feld,wert,html,an)=>`<button type="button" data-hh-feld="${feld}" data-hh-wert="${esc(String(wert))}" aria-pressed="${an?"true":"false"}">${html}</button>`;
  const setze=(id,h)=>{const e=$(id);if(e&&e._html!==h){e.innerHTML=h;e._html=h;}};
  // Der Abstand als Zahl steht im Feld daneben; die Knöpfe setzen sie
  const tg=$("#hh-tage-ch");
  if(tg&&!tg._gebaut){tg._gebaut=true;tg.innerHTML=HH_TAGE.map(([t,n])=>chip("tage",t,esc(n),false)).join("")+'<span class="hh-tg">alle <input type="text" id="hh-tage" inputmode="numeric" maxlength="3" aria-label="Abstand in Tagen"> Tage</span>';
    binde("#hh-tage","input",e=>{if(!hhEd)return;const v=e.target.value.trim();hhEd.tage=/^\d{1,3}$/.test(v)?+v:NaN;hhEdChips();});}
  tg?.querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(+b.dataset.hhWert===hhEd.tage)));
  const ti=$("#hh-tage");if(ti&&document.activeElement!==ti)ti.value=Number.isFinite(hhEd.tage)?String(hhEd.tage):"";
  setze("#hh-wer-ch",chip("wer","","egal",hhEd.wer==="")+chip("wer","du",wn("du"),hhEd.wer==="du")+chip("wer","sie",wn("sie"),hhEd.wer==="sie")+chip("wer","ab","abwechselnd",hhEd.wer==="ab"));
  const ab=hhEd.wer==="ab";for(const id of ["#hh-dran-l","#hh-dran-ch"]){const e=$(id);if(e)e.hidden=!ab;}
  setze("#hh-dran-ch",chip("dran","du",wn("du"),hhEd.dran!=="sie")+chip("dran","sie",wn("sie"),hhEd.dran==="sie"));
  const heute=bTag(Date.now()), gestern=dnPlus(heute,-1), zd=hhEd.zuletzt?bTag(hhEd.zuletzt):"";
  const zl=$("#hh-zul-ch");
  if(zl&&!zl._gebaut){zl._gebaut=true;zl.innerHTML=chip("zul","heute","heute",false)+chip("zul","gestern","gestern",false)+chip("zul","nie","noch nie",false)+'<input type="date" id="hh-zul" aria-label="Zuletzt erledigt am">';
    binde("#hh-zul","change",e=>{if(!hhEd)return;const d=e.target.value;hhEd.zuletzt=/^\d{4}-\d\d-\d\d$/.test(d)?Math.min(Date.now(),berlinMs(d,"12:00")):null;hhEdChips();});}
  zl?.querySelectorAll("button").forEach(b=>{const w=b.dataset.hhWert;b.setAttribute("aria-pressed",String(w==="nie"?!zd:w==="heute"?zd===heute:zd===gestern));});
  const di=$("#hh-zul");if(di){di.max=heute;di.min=dnPlus(heute,-799);if(di.value!==zd)di.value=zd;}
}
function hhEdAuf(id){
  const w=$("#hh-ed");if(!w||!hhAktiv())return;
  const a=id?hhListe.find(x=>x.id===id):null;if(id&&!a)return;
  if(!a&&hhListe.length>=HH_MAX)return toast("Höchstens "+HH_MAX+" Aufgaben");
  hhInfoZu();
  hhEd={id:a?a.id:null,tage:a?a.tage:7,wer:a?a.wer:"",dran:a?.dran||"du",zuletzt:a?a.zuletzt:Date.now()};
  setzT("#hh-ed-t",a?"Aufgabe ändern":"Neue Aufgabe");setzT("#hh-ed-err","");
  $("#hh-name").value=a?a.name:"";$("#hh-hinweis").value=a?a.hinweis:"";$("#hh-link").value=a?a.link:"";
  const weg=$("#hh-ed-weg");if(weg){weg.hidden=!a;weg.textContent="Löschen";delete weg.dataset.sicher;}
  $("#hh-ed-ok").disabled=false;
  w.hidden=false;hhEdChips();w.querySelector(".be-in").scrollTop=0;
  if(!a)setTimeout(()=>$("#hh-name")?.focus(),60);
}
async function hhEdSpeichern(){
  if(!hhEd||hhEd.busy)return;
  const name=$("#hh-name").value.replace(/\s+/g," ").trim(), hinweis=$("#hh-hinweis").value.trim(), link=$("#hh-link").value.trim(), F=t=>setzT("#hh-ed-err",t);
  if(!name)return F("Bitte eintragen, was zu tun ist.");
  if(!Number.isInteger(hhEd.tage)||hhEd.tage<1||hhEd.tage>400)return F("Abstand: 1 bis 400 Tage.");
  if(link&&!/^https:\/\/\S+$/.test(link))return F("Der Link muss mit https:// beginnen.");
  hhEd.busy=true;$("#hh-ed-ok").disabled=true;F("");
  const id=hhEd.id;
  try{await hhSenden({aktion:id?"aendern":"neu",...(id?{id}:{}),name,tage:hhEd.tage,wer:hhEd.wer,dran:hhEd.wer==="ab"?hhEd.dran:null,zuletzt:hhEd.zuletzt,hinweis,link});hhEdZu();toast(id?"Aufgabe geändert":`„${name}“ angelegt`);}
  catch(e){if(hhEd){hhEd.busy=false;$("#hh-ed-ok").disabled=false;F("Nicht gespeichert: "+errTxt(e));}}
}
// „Löschen“ fragt erst nach (zweiter Tipp löscht)
async function hhEdLoeschen(){
  const b=$("#hh-ed-weg");if(!hhEd||!hhEd.id||hhEd.busy||!b)return;
  if(!b.dataset.sicher){b.dataset.sicher="1";b.textContent="Wirklich?";return;}
  hhEd.busy=true;const id=hhEd.id, name=hhListe.find(x=>x.id===id)?.name||"Aufgabe";
  try{await hhSenden({aktion:"loeschen",id});hhEdZu();toast(`„${name}“ gelöscht`);}
  catch(e){if(hhEd){hhEd.busy=false;setzT("#hh-ed-err","Nicht gelöscht: "+errTxt(e));}}
}
// ---- Aufgaben aus einem Link („#haushalt=…“, base64url eines JSON-Felds) übernehmen – erst nach Rückfrage mit den Namen ----
function hhImportLesen(s){
  hhImport=null;
  try{if(s.length>24000)throw 0;
    const l=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0))));
    const g=(Array.isArray(l)?l:[]).slice(0,HH_MAX).map(a=>{const f=hhFelder(a);return f?{...f,zuletzt:null,dran:f.wer==="ab"?"du":null}:null;}).filter(Boolean);
    if(g.length)hhImport=g;else throw 0;
  }catch{setTimeout(()=>toast("Der Link mit den Aufgaben ist unvollständig oder beschädigt."),300);}
}
function hhImportWeiter(){
  if(!hhImport||offen("sa-frage"))return;
  if(lichtUrl&&!store.get(LICHT_KEY,"")){hhImport=null;return toast("Aufgaben übernehmen: erst hier unter „Licht“ das Passwort eingeben, dann den Link noch einmal öffnen.");}
  if(!hhAktiv())return;   // Daten noch nicht da: loadPet ruft wieder
  const gibt=new Set(hhListe.map(a=>a.name.toLowerCase())), neu=hhImport.filter(a=>{const k=a.name.toLowerCase();if(gibt.has(k))return false;gibt.add(k);return true;}).slice(0,HH_MAX-hhListe.length);   // auch doppelte Namen im selben Link nur einmal
  hhImport=null;
  if(!neu.length)return toast("Diese Aufgaben gibt es schon.");
  // Die Rückfrage nennt auch, was sonst ungesehen mitkäme: Hinweistext und das Ziel eines Links
  const zus=a=>{let h="";try{h=a.link?new URL(a.link).hostname:"";}catch{}return (a.hinweis?", mit Hinweis":"")+(a.link?", Link zu "+(h||"?"):"");};
  saFragen(neu.length===1?"Aufgabe übernehmen?":`${neu.length} Aufgaben übernehmen?`,neu.map(a=>`${a.name} (${hhAlle(a.tage)}${zus(a)})`).join(" · "),"Übernehmen",async()=>{
    let n=0;
    try{for(const a of neu){await hhSenden({aktion:"neu",...a});n++;}toast(n===1?"Aufgabe übernommen":`${n} Aufgaben übernommen`);}
    catch(e){toast(`${n} von ${neu.length} übernommen – ${errTxt(e)}`);}
  });
}
document.addEventListener("click",e=>{
  const t=e.target instanceof Element?e.target.closest("[data-hh-ok],[data-hh-info],[data-hh-feld]"):null;if(!t)return;
  if(t.dataset.hhOk)return void hhErledigt(t.dataset.hhOk);
  if(t.dataset.hhInfo)return hhInfoAuf(t.dataset.hhInfo);
  if(!hhEd)return;
  const f=t.dataset.hhFeld, w=t.dataset.hhWert;
  if(f==="tage")hhEd.tage=+w;
  else if(f==="wer")hhEd.wer=w;
  else if(f==="dran")hhEd.dran=w==="sie"?"sie":"du";
  else if(f==="zul")hhEd.zuletzt=w==="nie"?null:w==="heute"?Date.now():Math.min(Date.now(),berlinMs(dnPlus(bTag(Date.now()),-1),"12:00"));
  hhEdChips();
});
binde("#hh-neu","click",()=>hhEdAuf(null));
binde("#hh-info-zu","click",hhInfoZu);
binde("#hh-info","click",e=>{if(e.target.id==="hh-info")hhInfoZu();});
binde("#hh-info-ed","click",()=>{const id=hhInfoId;hhEdAuf(id);});
binde("#hh-info-ok","click",()=>{const id=hhInfoId;hhInfoZu();if(id)hhErledigt(id);});
binde("#hh-ed-f","submit",e=>{e.preventDefault();hhEdSpeichern();});
binde("#hh-ed-ab","click",hhEdZu);
binde("#hh-ed-weg","click",hhEdLoeschen);
addEventListener("keydown",e=>{if(e.key!=="Escape")return;if(offen("hh-ed"))hhEdZu();else if(offen("hh-info"))hhInfoZu();});
