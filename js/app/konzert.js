// ---------- js/app.js, Teil „konzert“: Konzerthinweis – tritt der Künstler, der gerade läuft, in München auf? ----------
/* Steht er in der Veranstaltungsliste (data/ereignisse.json aus scripts/fetch_ereignisse.py – dieselbe wie für die P+R-Auswertung), nennt
   die große Musik-Ansicht den Termin. Verglichen wird hier auf dem Gerät, und zwar vorsichtig: nur gleiche Namen, lieber kein Hinweis
   als ein falscher (bei „ABBA – The Concert“ oder einem Musical steht der Name im Titel, der Künstler aber nicht auf der Bühne). */
var konzertListe=null, konzertZeit=0;
const KONZERT_TEILER=/\s*(?:[,;/&+]|\b(?:feat|ft|vs)\b\.?|\b(?:featuring|with|mit|und|and|x)\b)\s*/i,
  KONZERT_OHNE=/tribute|musical|concert|\bstage\b|\bshow\b|\bmusic\b|musik|story|revival|symphon|experience|legend|celebrat|hommage|erinnerung|orchest|magic/i,   // … im Zusatz hinter dem Namen („in concert“ zählt nicht)
  KONZERT_ENDE=/(?: (?:live|in concert|on tour|tour|tournee|open air|unplugged|akustik|acoustic|solo|world|welt|stadion|stadium|arena|europe|european|europa|germany|deutschland|20\d\d|und (?:seine |ihre )?(?:band|friends|freunde|gaste)))+$/,
  KONZERT_LEER=/^(?:|.|band|friends|freunde|gaste|guests?|special guests?|support|orchester|live|various artists|verschiedene interpreten|diverse)$/;
// „Rea Garvey’s“ → „rea garvey“, „The Rolling Stones“ → „rolling stones“, „Ina Müller & Band“ → „ina muller und band“
const konzertNorm=s=>String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ß/g,"ss").replace(/[’'‘`´]s(?![\p{L}\p{N}])|[’'‘`´]/gu,"")
  .replace(/[&+]/g," und ").replace(/[^\p{L}\p{N}]+/gu," ").replace(/\band\b/g,"und").trim().replace(/^(?:the|die|der|das) (?=.)/,"");
// Namen in einem Text: der ganze und seine Teile („Bonez MC & RAF Camora“), jeweils normalisiert → wie geschrieben
function konzertNamen(t){
  const m=new Map();
  for(const x of [t,...t.split(KONZERT_TEILER)]){const n=konzertNorm(x).replace(KONZERT_ENDE,"");if(!KONZERT_LEER.test(n)&&!m.has(n))m.set(n,x.trim());}
  return m;
}
async function konzertLaden(){
  if(Date.now()-konzertZeit<6*3600e3)return;
  konzertZeit=Date.now();
  try{
    const d=await getJSON("data/ereignisse.json");
    konzertListe=(Array.isArray(d.liste)?d.liste:[]).filter(e=>["konzert","sonstiges"].includes(e?.art)&&/^\d{4}-\d\d-\d\d$/.test(e.tag)&&typeof e.titel==="string").map(e=>{
      const kopf=e.titel.split(/\s[-–—]\s|[:|(„“”"«»]/)[0];
      return {tag:e.tag,min:Number.isInteger(e.beginn)?e.beginn:null,ort:String(e.ort||"").slice(0,60),namen:KONZERT_OHNE.test(e.titel.slice(kopf.length).replace(/in concert/gi,""))?[]:[...konzertNamen(kopf).keys()]};
    }).filter(e=>e.namen.length).sort((a,b)=>a.tag<b.tag?-1:a.tag>b.tag?1:0);
    muAlles();
  }catch{konzertZeit-=6*3600e3-10*60e3;}   // in 10 min noch einmal
}
// Satz zum laufenden Künstler, sonst "": „Live in München: Fr 26. Februar, Olympiahalle“ · mehrere Termine dort: „2., 3. und 6. Juli“
function konzertText(von){
  if(!von||!konzertListe)return "";
  const heute=berlinDay(), N=konzertNamen(von);
  for(const [n,name] of N){
    const l=konzertListe.filter(e=>e.tag>=heute&&e.namen.includes(n)), e=l[0];if(!e)continue;
    const wer=n===konzertNorm(von).replace(KONZERT_ENDE,"")?"":name+" ", bald=e.tag===heute?"Heute":e.tag===berlinDay(1)?"Morgen":"";
    if(bald)return `${wer?wer+bald.toLowerCase():bald} live in München: ${e.min!==null?rgUhr(String(Math.floor(e.min/60)).padStart(2,"0")+":"+String(e.min%60).padStart(2,"0"))+", ":""}${e.ort}`;
    const T=l.filter(x=>x.ort===e.ort).slice(0,4).map(x=>F_LANG.format(new Date(x.tag+"T12:00:00Z")).split(", ")), letzt=T.length-1;   // ["Freitag","26. Februar"]
    const tage=T.map(([,t],i)=>i<letzt&&T[i+1][1].split(" ")[1]===t.split(" ")[1]?t.split(" ")[0]:t);
    return `${wer?wer+"live":"Live"} in München: ${letzt?tage.slice(0,-1).join(", ")+" und "+tage[letzt]:T[0][0].slice(0,2)+" "+tage[0]}${e.tag.slice(0,4)===heute.slice(0,4)?"":" "+e.tag.slice(0,4)}, ${e.ort}`;
  }
  return "";
}
