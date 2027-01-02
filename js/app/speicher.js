// ---------- js/app.js, Teil „speicher“: geschützter Speicher – Adresse, Zugangsschlüssel, Abruf und Entschlüsseln (Dienste, Termine, Bild des Hausherrn) ----------
/* ---------- Geschützter Speicher (Dienste, Termine, Bild des Hausherrn) ----------
   Die verschlüsselten Daten liegen nicht im öffentlichen Projekt, sondern in einem eigenen Dienst (daten/).
   Er gibt sie nur gegen einen Zugangsschlüssel heraus, der hier aus PIN bzw. Passwort berechnet wird, und
   begrenzt Fehlversuche. Entschlüsselt wird weiterhin erst hier im Browser. */
let datenUrl=null, datenUrlAt=0, datenUrlP=null;
const hexOf=buf=>[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
const LOKAL=/^(localhost|127\.0\.0\.1)$/.test(location.hostname);   // nur für Tests am eigenen Rechner
// Adresse eines eigenen Dienstes aus data/<name>.json – Passwörter und Schlüssel gehen nur an die eigenen Dienste
// (wie scripts/daten.py und scripts/selbsttest.py; die CSP in index.html begrenzt zusätzlich). Sonst "".
const dienstAdresse=u=>{u=typeof u==="string"?u.replace(/\/+$/,""):"";
  return /^https:\/\/[a-z0-9-]+\.katzingers-castle\.workers\.dev$/.test(u)||(LOKAL&&/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(u))?u:"";};
// Adresse des Dienstes (data/daten.json). Gleichzeitige Anfragen teilen sich einen Abruf; nach einem Fehlschlag
// wird frühestens nach 30 s erneut gesucht.
function datenAdresse(){
  if(datenUrl)return Promise.resolve(datenUrl);
  if(datenUrlP)return datenUrlP;
  if(Date.now()-datenUrlAt<30000)return Promise.resolve(null);
  datenUrlAt=Date.now();
  return datenUrlP=(async()=>{
    try{datenUrl=dienstAdresse((await getJSON("data/daten.json")).url)||null;}   // nur eigene Dienste (wie die übrigen)
    catch{datenUrl=null;}
    datenUrlP=null;return datenUrl;})();
}
// Zugangsschlüssel: PBKDF2 wie im Datenabgleich (scripts/daten.py). Die Berechnung dauert spürbar, deshalb wird das
// Ergebnis gemerkt – zusammen mit einem Fingerabdruck des Geheimnisses, damit ein geändertes neu berechnet wird.
async function zugangKey(geheim,name,id){
  const te=new TextEncoder(), fp=hexOf(await crypto.subtle.digest("SHA-256",te.encode(id+"\n"+geheim))).slice(0,16), c=store.get("zugang",{})||{};
  if(c[id]?.f===fp)return c[id].k;
  if(zugangNeu[id]?.f===fp)return zugangNeu[id].k;
  const base=await crypto.subtle.importKey("raw",te.encode(geheim),"PBKDF2",false,["deriveBits"]);
  const k=hexOf(await crypto.subtle.deriveBits({name:"PBKDF2",salt:te.encode("katzingers-castle/zugang/v1/"+name),iterations:600000,hash:"SHA-256"},base,256));
  if(!besuchOhne(id))zugangNeu[id]={f:fp,k};return k;   // noch unbestätigt: nur im Speicher der Seite, nicht auf dem Gerät
}
// erst wenn der Speicher den Schlüssel angenommen hat, wird er auf dem Gerät gemerkt – von einer falschen Eingabe bleibt nichts zurück
const zugangNeu={};
// Besuchsmodus: Schlüssel aus der PIN weder merken noch im Speicher der Seite lassen – auch nicht aus einer Berechnung oder einem
// Abruf, der vor dem Einschalten begann (Fingerabdruck f erlaubte sonst, PIN-Kandidaten ohne Speicher durchzuprobieren).
// Ausnahme: die Prüfung „Besuch beenden“ (besuchPruefe) – ihr Schlüssel „privat“ wird nach dem Beenden gemerkt.
const besuchOhne=id=>besuch&&BESUCH_ZUGANG.includes(id)&&!(besuchPruefe&&id==="privat");
function zugangMerken(id){if(besuchOhne(id)){delete zugangNeu[id];return;}if(besuch&&BESUCH_ZUGANG.includes(id))return;
  const n=zugangNeu[id];if(!n)return;delete zugangNeu[id];const neu=store.get("zugang",{})||{};neu[id]=n;store.set("zugang",neu);}   // frisch lesen: gleichzeitige Berechnungen überschreiben sich nicht
// liefert {inhalt,t}; Fehler tragen .status: 401 Schlüssel falsch, 404 nichts abgelegt, 429 gesperrt, 0 keine Verbindung
async function datenHolen(name,geheim,id=name){
  const url=await datenAdresse();
  if(!url){const e=new Error("Speicher nicht erreichbar");e.status=0;throw e;}
  let r;try{r=await fetchT(`${url}/blob/${name}`,{cache:"no-store",headers:{"X-Castle-Key":await zugangKey(geheim,name,id),"X-Castle-Geraet":GERAET}});}catch(e){e.status=0;throw e;}
  const d=await r.json().catch(()=>({}));
  if(!r.ok){if(r.status===401)delete zugangNeu[id];const e=new Error(d.error||("Fehler "+r.status));e.status=r.status;e.data=d;throw e;}
  zugangMerken(id);
  return d;
}
// Passte ein gespeichertes Geheimnis nicht (z. B. nach PIN-Wechsel), wird es 6 Stunden nicht von selbst erneut probiert –
// sonst würde die Seite ihre eigenen Fehlversuche aufbrauchen. Eine neue Eingabe gilt sofort.
const falschGemerkt=n=>Date.now()-(store.get("falsch:"+n,0)||0)<6*3600e3;
const sperrText=e=>e.status===401?`falsch${e.data?.rest!=null?` (noch ${e.data.rest} ${e.data.rest===1?"Versuch":"Versuche"})`:""}`
  :e.status===-2?"Abgelegte Dienste nicht lesbar – nach dem nächsten Abgleich erneut versuchen"
  :e.status===429?`Zu viele Fehlversuche – gesperrt bis ${e.data?.bis?fmtT(e.data.bis):"später"}`
  :e.status===404?"Noch keine Daten abgelegt":"Keine Verbindung zum Speicher";
// Wiederholung in kurzen Abständen, solange beim Start noch nichts geladen werden konnte (danach reicht der Stundentakt)
// Nach einem geglückten Laden zählt es wieder von vorn (ein späterer Aussetzer bekäme sonst keine schnellen Versuche mehr).
const baldNochmal=(()=>{const z={};return (name,fn,offen=true)=>{z[name]=z[name]||{n:0,t:null};clearTimeout(z[name].t);if(!offen){z[name].n=0;return;}if(z[name].n++<8)z[name].t=setTimeout(fn,60000);};})();
async function decryptPriv(enc,pin){
  if(!enc||typeof enc!=="object"||!Number.isInteger(enc.iter)||enc.iter<1e5||enc.iter>5e6||typeof enc.salt!=="string"||typeof enc.iv!=="string"||typeof enc.ct!=="string")
    throw new Error("Ablage: unerwartetes Format");   // ein defekter Eintrag mit riesiger Rundenzahl hinge sonst endlos
  const c=crypto.subtle;
  const base=await c.importKey("raw",new TextEncoder().encode(pin),"PBKDF2",false,["deriveKey"]);
  const key=await c.deriveKey({name:"PBKDF2",salt:b64(enc.salt),iterations:enc.iter,hash:"SHA-256"},base,{name:"AES-GCM",length:256},false,["decrypt"]);
  return JSON.parse(new TextDecoder().decode(await c.decrypt({name:"AES-GCM",iv:b64(enc.iv)},key,b64(enc.ct))));
}
// Ablage „privat“ nach dem Entschlüsseln in Form bringen: ein Objekt, eintraege nur als Liste von Einträgen mit lesbarem Tag
// und lesbaren Uhrzeiten (oder ohne), Texte nur als Text (ein einziger formfremder Eintrag ließ die Seite sonst gesperrt oder leer stehen)
function privForm(k){
  if(!k||typeof k!=="object"||Array.isArray(k))throw new Error("Ablage: unerwartetes Format");
  const tag=d=>typeof d==="string"&&/^\d{4}-\d\d-\d\d$/.test(d)&&!isNaN(new Date(d+"T12:00:00Z")), hm=x=>!x||typeof x==="string"&&/^\d?\d:\d\d$/.test(x);
  const form=e=>{const n={...e};for(const f of ["name","bem","bemAlt"])if(n[f]!=null&&typeof n[f]!=="string")n[f]="";return n;};
  return {...k,eintraege:(Array.isArray(k.eintraege)?k.eintraege:[]).filter(e=>e&&typeof e==="object"&&tag(e.d)&&hm(e.von)&&hm(e.bis)).map(form)};
}
const entPriv=async(enc,pin)=>privForm(await decryptPriv(enc,pin));
