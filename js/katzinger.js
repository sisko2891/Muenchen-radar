/* ---------- Katzinger, der Hausgeist (Übersicht) ----------
   Eine Strichfigur, die dort auftaucht, wo gerade etwas los ist – immer nur an einer Stelle:
     Nachtanzeige      schläft auf der Uhr; Vollmond (±1 Tag, berechnet): der Mond steht über ihm; Silvesternacht
                       (31.12. 18 Uhr bis 1.1. 1 Uhr): sitzt wach mit Wunderkerze (fällt Vollmond darauf: Mond darüber)
      0 eben getippt   nur ein paar Sekunden: Haushaltsaufgabe auf diesem Gerät abgehakt – hebt die Pfote · Futter eingetragen – frisst aus
                       dem Napf und leckt sich das Maul (kzTat, aus app/haushalt.js und app/zuhause.js)
      1 Fenster offen  linst frierend über den Hinweis „Fenster offen“
     1a Losfahren      sitzt mit Dienstmütze und Tasche auf „Heute“, so nah am Countdown wie möglich: von 20 min vor bis 5 min nach dem
                       Losfahren (nur mit PIN, nie im Besuchsmodus – lage.kz)
      2 S4 verspätet   sitzt neben den Abfahrten und tippt auf die Uhr (Abfahrtszeile: ab +3 min, Ausfall, endet vorher;
                       tagsüber nur die S4-Kachel: ab +5 min, nächste fällt aus oder endet vorher)
      3 Störung        steht mit blauer Rundumleuchte auf dem Kopf daneben: rotes Unwetterband (amtliche Unwetterwarnung, bis sie quittiert
                       ist – nur sie steht auf der Übersicht als Band) oder S4 gestört im Fokus (rotes „… gestört“)
      4 Futter fällig  sitzt mit leerem Napf auf dem Futter-Knopf
      5 Klo fällig     sitzt auf dem Klo-Knopf und hält sich die Nase zu (Knopf „fällig“ bzw. „alt“, wie beim Futter)
      6 Notiz          lugt mit einem Notizblatt über den ruhigen Zettel (bzw. die nächste Kante darunter, sonst über „Heute“) –
                       nur in den ersten 2 h, nachdem die gezeigte Notiz gelesen wurde (eigene, die noch „wartet“, zählen nicht;
                       ungelesen steht sie als Band oben, danach säße er sonst tagelang dort)
      7 Besuchsmodus   winkt auf dem Klo-Knopf
      8 Robby-Fehler   kratzt sich ratlos am Kopf, Fragezeichen (Band „Saugroboter: …“ oder Karte „Robby · Fehler“)
      9 Robby saugt    fährt unter der Robby-Karte mit
     10 Gewitter       versteckt sich, nur Ohren und große Augen, Blitz (Wettercode 95–99)
     11 Wetterhinweis  hängt am Hinweis unter der Uhr (Glätte, amtliche Warnung)
     12 Sturm          hält sich an der Kante fest, alles weht (Böen ab 60 km/h)
    12a Erster Schnee  es schneit (Wettercode 71–77, 85, 86) zum ersten Mal in diesem Winter oder nach mehr als einer Woche ohne Schnee
                       (kzSchnee, nur auf dem Gerät gemerkt), an diesem Tag: fängt eine Flocke mit der Zunge, daneben ein Schneekater
     13 Regen in Kürze streckt die Pfote aus, Schirm noch zu: Regen beginnt laut Übersicht in höchstens 30 min (Hinweis „Regen ab …“
                       oder „Regen beginnt“ unter „Heute“, Radar bzw. Stundenwerte) und es regnet noch nicht
     14 Selbsttest rot linst mit der Lupe (roter Hinweis „Selbsttest …“ oder Hinweis „Datenstand“)
     15 Aufgaben       sitzt mit Staubwedel da: mindestens 3 fällige Haushaltsaufgaben, wie „Heute“ sie zählt (je Aufgabe eine Zeile,
                       dazu „+N weitere im Haushalt“)
     16 Hitze / Frost  ab 30° platt mit Eis am Stiel · ab −5° mit Schal und Ohrenschützern (statt Kopfschmuck)
     17 Pollen         niest (heute starke Belastung einer Art, dieselbe Schwelle wie „Luft & Pollen“ auf „Wetter“: ab „mittel bis
                       hoch“). Die Übersicht zeigt keine Pollen – sie kommen aus data/pollen.json (öffentlich, DWD), das die Seite
                       ohnehin lädt; kein eigener Abruf
    17a Feierabend     liegt auf dem Rücken, alle viere von sich: 2 h ab der Heimkehr vom Dienst (nur mit PIN, nie im Besuchsmodus)
     18 sonst          liegt eingerollt in der Zeile des wärmsten Raums (kein Platz: sitzt auf „Heute“); am 6.12. sitzt er
                       stattdessen in einem roten Nikolausstiefel, Silvester abends (31.12. 18 Uhr bis 1.1. 1 Uhr) mit Wunderkerze –
                       beide auf „Heute“, sonst unten rechts darin
   In dieser Reihenfolge; die erste Stelle, an der Platz ist, gewinnt. Wetter (10, 12, 13, 16, 17) nur mit frischem Wetter (wie
   „jetzt“ neben der Uhr: höchstens 30 min alt, sonst steht dort „Stand …“): Wettercode, Temperatur und Böen von jetzt.
   Plätze rechts: Unter Uhr und Wetter (ohne Kasten) bleiben bis zum nächsten Kasten nur etwa 15–28 px – zu wenig für eine Figur.
   Gewitter, Sturm, Hitze, Frost und Pollen sitzen darum auf der Oberkante des nächsten Kastens unter dem Wetter (meist Futter/Klo),
   sonst auf der Oberkante von „Heute“. Steht „Heute“ ganz oben (abends mit PIN), ist darüber kein Platz: dann in „Heute“ unten rechts
   (ganz im Kasten, ohne Füllung) – wer über eine Kante linst (Gewitter, Notiz, Lupe), linst dort von unten über dessen Rand. Regen in
   Kürze steht rechts neben dem Hinweis „Regen ab …“ (den gibt es nur, wenn der Beginn nicht mehr in „Heute“ steht – kurz vor
   Mitternacht), sonst wie das Wetter. Selbsttest/Datenstand: über die nächste Kante unter dem Hinweis, sonst über „Heute“, dann neben
   dem Hinweis, zuletzt von unten in „Heute“. Notiz: über den Zettel bzw. die nächste Kante darunter, über „Heute“, von unten in „Heute“.
   Störung: Unwetterband und Fokus stehen oben in der Mitte (über dem Band ist kein Platz) – er steht auf der Oberkante von „Heute“,
   von links gesucht (gleich rechts neben Kacheln bzw. Abfahrten, so nah am Fokus wie möglich), sonst unten rechts in „Heute“.
   Robby-Fehler: auf der Oberkante der Robby-Karte; darüber stehen meist Futter/Klo bzw. die Räume (kein Platz) – dann frei unter der
   Karte (wo er sonst mitfährt, wenn Robby saugt), sonst auf bzw. in „Heute“. Aufgaben: auf „Heute“ (dort stehen sie), sonst darin;
   abends mit PIN ist „Heute“ mit den Aufgaben voll – dann frei unter dem untersten Kasten der rechten Spalte.
   Haben beide frei (du: frei/Urlaub, sie: frei/Urlaub/Feiertag/Wochenende – Homeoffice und krank zählen nicht), sitzen statt
   des ruhenden Katzinger zwei Katzen in den Farben der beiden auf der Karte „Heute“ – je nach Tageszeit, Wetter und Kalender:
   Silvester abends mit Wunderkerzen (geht Nacht und Kalender vor), nachts schlafend, morgens mit Tassen, bei Regen unter einem
   Schirm, bei Sonne ab 20° mit Sonnenbrille, mit Popcorn (Kino/Film im Kalender), Hütchen (Geburtstag/Feier) oder Kopfhörern
   (Konzert). Katzinger kommt dann nur bei 1–17. Ist der nächste gemeinsame freie Tag in „Nächste Tage“ zu sehen, warten die zwei
   klein in dessen Zeile.
   Zur Jahreszeit trägt er etwas auf dem Kopf (die zwei Katzen ebenso, außer mit Hütchen oder Kopfhörern): 1.–26. Dezember eine
   Weihnachtsmütze, an Halloween (31.10.) einen Kürbis, von Karfreitag bis Ostermontag Hasenohren, zur Wiesn einen Trachtenhut,
   an Silvester und Neujahr und wenn heute ein Geburtstag im Kalender steht ein Hütchen. Nicht in der Nachtanzeige.
   Leben (leben, unten): blinzelt unregelmäßig – mal kurz, mal doppelt, mal langsam –, schaut kurz dorthin, worum es geht (Countdown,
   Abfahrten, Uhr, Napf, Hinweis) und rührt sich in Ruhe alle paar Minuten (Ohr zuckt, gähnt, Pfote streckt sich – nur, wenn dafür Platz
   ist). Geht er, malt er sich rückwärts weg (weg, .malt). Alles still bei „weniger Bewegung“ und in der Nachtanzeige.
   Er verdeckt nichts: Vor dem Zeichnen wird geprüft, ob die Stelle frei von Text, Knöpfen und Kästen ist (hindernisse, passt);
   sonst rückt er an der Kante entlang, wird kleiner oder bleibt weg. Er liest nur, was die Übersicht ohnehin zeigt (bzw. die
   öffentlichen Pollen), sendet nichts, ruft nichts ab und ist nicht antippbar. Ohne PIN-Daten und im Besuchsmodus gibt es die zwei
   Katzen nicht (sie verrieten den Dienstplan). Die Gruppe trägt den Namen ihrer Stelle (data-stelle, zum Nachsehen und Prüfen).
   Aufruf: kzBald() nach jedem Zeichnen der Übersicht (app/uebersicht.js), dazu bei neuer Größe. Aussehen: index.html (Abschnitt Katzinger). */
(()=>{
"use strict";
if(window.top!==window.self)return;   // eingebettet in eine fremde Seite läuft nichts (app/grund.js)
const TINTE="#e6ecf7", BLAU="#86b8ff", GRUEN="#63d6a0", ROSA="#ff9db5", GOLD="#f2c14e", ROT="#ff6b6b", KUERBIS="#ffa24a";
const KOPF="l4-32 24 16q24-8 48 0l24-16 4 32", SAUM="q-8.7 12-17.3 0q-8.7 12-17.3 0q-8.7 12-17.4 0q-8.7 12-17.3 0q-8.7 12-17.3 0q-8.7 12-17.4 0";
const HERZ="M0 9L-9 0A6.4 6.4 0 0 1 0-6A6.4 6.4 0 0 1 9 0Z";
const AKZENT={ruhig:"#8fd6ff",genervt:"#ff8f8f",friert:"#8fd6ff",feiert:GOLD,besuch:"#ffb070",schlaeft:"#b9b4ff",hunger:"#ffb070",bang:"#ffb070",froh:ROSA,musik:"#c9a0ff",sonne:GOLD,robby:"#6fe0cf",
  // neu: Klo fällig · neue Notiz · Selbsttest/Datenstand rot · Regen in Kürze · Gewitter · Hitze · Frost · Sturm · Pollen · Silvester
  klo:"#a9d46a",notiz:"#ffd36b",lupe:"#ff8f8f",regenbald:"#7cc4ff",gewitter:GOLD,hitze:"#ffa24a",frost:"#bfe6ff",sturm:"#9fc4ff",pollen:"#e3d65a",silvester:GOLD,
  // neu: Störung (Blaulicht: Kuppel und Strahlen der Rundumleuchte) · Robby-Fehler (Fragezeichen in der Farbe von Robby) · viele Aufgaben (Staubwedel)
  stoerung:"#3d8bff",ratlos:"#6fe0cf",wedel:"#ffb070",
  gut:GOLD,frisst:ROSA,los:"#9db8ee",schnee:"#8fd6ff",feierabend:ROSA};
const SCHAL="#ff6b6b", EIS=ROSA, STIEL="#d9cbb0", SCHWEISS="#8fd6ff";
// Störung: Glanz auf der Kuppel der Rundumleuchte · Staubwedel: Federn
const GLANZ="#eef3fb", FEDERN=[ROSA,GOLD,"#7cc4ff",GRUEN,"#c9a0ff",KUERBIS,ROSA];
// Notiz: Papier und Schrift wie der Zettel (index.html .nz-zettel) · Pfoten auf hellem Grund dunkel gefüllt (helle Kontur bleibt)
const ZETTEL="#fff8e1", ZETTEL_TINTE="#9a6406", PFOTE_DUNKEL="#16203a";
// Stimmungen mit eigenem Kopfschmuck: der des Tages entfällt (Frost: Ohrenschützer · Störung: Rundumleuchte · Losfahren: Dienstmütze)
const EIGENER_KOPF={frost:1,stoerung:1,los:1};
let nr=0;

/* ----- Zeichnung: Einheit = Kopf 104 breit; Anker = der Punkt der Figur, der auf der Kante sitzt ----- */
function gesicht(st,a,o){
  const bx=(o.bl?.[0]||0)*3, by=(o.bl?.[1]||0)*3, p=d=>`<path d="${d}"/>`;
  const pkt=(r=5)=>`<circle cx="${82+bx}" cy="${84+by}" r="${r}" fill="currentColor" stroke="none"/><circle cx="${118+bx}" cy="${84+by}" r="${r}" fill="currentColor" stroke="none"/>`;
  const A={ruhig:pkt(),froh:p("M74 87q8-10 16 0M110 87q8-10 16 0"),zu:p("M74 83q8 7 16 0M110 83q8 7 16 0"),friert:p("M74 79l11 6-11 6M126 79l-11 6 11 6"),
    genervt:`<path d="M72 73l20 7M128 73l-20 7" stroke="${a}"/><circle cx="${84+bx}" cy="89" r="4.5" fill="currentColor" stroke="none"/><circle cx="${116+bx}" cy="89" r="4.5" fill="currentColor" stroke="none"/>`,
    bang:`<circle cx="82" cy="84" r="8.5"/><circle cx="118" cy="84" r="8.5"/><circle cx="${82+bx}" cy="${82+by}" r="3" fill="currentColor" stroke="none"/><circle cx="${118+bx}" cy="${82+by}" r="3" fill="currentColor" stroke="none"/>`,
    hunger:`<circle cx="82" cy="85" r="8.5" fill="currentColor" stroke="none"/><circle cx="118" cy="85" r="8.5" fill="currentColor" stroke="none"/><circle cx="79" cy="81.5" r="2.8" fill="#10162a" stroke="none"/><circle cx="115" cy="81.5" r="2.8" fill="#10162a" stroke="none"/>`,
    sonne:'<rect x="68" y="76" width="27" height="15" rx="6" fill="currentColor"/><rect x="105" y="76" width="27" height="15" rx="6" fill="currentColor"/><path d="M95 82h10"/>',
    // neu: Klo – Lider halb zu (angewidert) · Lupe – ein Auge zugekniffen, das andere groß hinter dem Glas · Gewitter – große Augen ·
    // Sturm und Pollen – zusammengekniffen wie „friert“ (> <)
    klo:`<path d="M71 80h22M107 80h22"/><circle cx="${82+bx}" cy="85" r="4.2" fill="currentColor" stroke="none"/><circle cx="${118+bx}" cy="85" r="4.2" fill="currentColor" stroke="none"/>`,
    lupe:`<path d="M73 86q9-6 18 0"/><circle cx="${118+bx}" cy="${81+by}" r="8" fill="currentColor" stroke="none"/><circle cx="${115+bx}" cy="${78+by}" r="2.6" fill="#10162a" stroke="none"/>`,
    gewitter:`<circle cx="81" cy="80" r="11.5"/><circle cx="119" cy="80" r="11.5"/><circle cx="${81+bx}" cy="${80+by}" r="3.6" fill="currentColor" stroke="none"/><circle cx="${119+bx}" cy="${80+by}" r="3.6" fill="currentColor" stroke="none"/>`,
    // neu: Störung – ernst, die Brauen leicht zur Mitte gesenkt · Robby-Fehler – ratlos, eine Braue hoch, Blick nach oben ·
    // Aufgaben – Lider halb zu (leicht genervt, aber bei der Arbeit)
    stoerung:`<path d="M72 75l19 4M128 75l-19 4"/><circle cx="${83+bx}" cy="${87+by}" r="4.6" fill="currentColor" stroke="none"/><circle cx="${117+bx}" cy="${87+by}" r="4.6" fill="currentColor" stroke="none"/>`,
    ratlos:`<path d="M71 72q10-9 21-3M109 78q9-3 19 0"/><circle cx="${82+bx}" cy="${86+by}" r="4.6" fill="currentColor" stroke="none"/><circle cx="${118+bx}" cy="${86+by}" r="4.6" fill="currentColor" stroke="none"/>`,
    wedel:`<path d="M71 79l22 2M129 79l-22 2"/><circle cx="${82+bx}" cy="85" r="4.2" fill="currentColor" stroke="none"/><circle cx="${118+bx}" cy="85" r="4.2" fill="currentColor" stroke="none"/>`};
  A.feiert=A.musik=A.besuch=A.robby=A.silvester=A.froh;A.gut=A.frisst=A.feierabend=A.froh;A.schlaeft=A.zu;A.notiz=A.regenbald=A.frost=A.los=A.schnee=A.ruhig;A.pollen=A.sturm=A.friert;
  // Klo: angewiderter Wellenmund, etwas rechts und tiefer (über der Nase liegt die Pfote)
  const LACHT="M88 98q12 14 24 0z", OH="M96.5 102a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0", M={ruhig:"M92 100q8 7 16 0",froh:LACHT,feiert:LACHT,musik:LACHT,besuch:LACHT,robby:LACHT,sonne:LACHT,friert:"M90 103l5-4 5 4 5-4 5 4",genervt:"M92 104q8-6 16 0",
    bang:"M91 103q4.5-5 9 0t9 0",schlaeft:"M97 102a3 3 0 1 0 6 0a3 3 0 1 0-6 0",hunger:"M96 101q4 4 8 0",
    klo:"M101 116q4-4.5 8 0t8 0",notiz:LACHT,silvester:LACHT,regenbald:OH,frost:OH,sturm:"M91 103q4.5-5 9 0t9 0",pollen:"M93 99q7-3 14 0q1 12-7 12t-7-12z",
    gut:LACHT,frisst:LACHT,feierabend:LACHT,stoerung:"M93 103h14",ratlos:"M92 104q4-4 8-1t8-1",wedel:"M92 104q8-4 16 0"};
  const voll=M[st]===LACHT||st==="schlaeft"||st==="pollen";
  return `<g class="ges"><g class="aug">${A[st]||A.ruhig}</g>${st==="klo"?"":`<path d="M97 93h6l-3 4z" fill="${a}" stroke="none"/>`}`
    +(o.kl?"":`${st in M&&!M[st]?"":`<path d="${M[st]||M.ruhig}"${voll?' fill="currentColor"':""}/>`}<g class="schnurr" opacity=".5"><path d="M70 96H54M70 102l-15 5M130 96h16M130 102l15 5"/></g>`)+"</g>";
}
const ZUNGE='<path class="zunge" d="M95 101q5 14 10 0z" fill="#ff9db5" stroke="#ff9db5"/>';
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
  // neu – Klo fällig: hält sich die Nase zu – der Arm setzt links an der Körperkante an, die runde Pfote (Zehenstriche oben) liegt
  // genau auf der Nase; Schaufel links, grünliche Duftwellen rechts
  if(st==="klo")return `<g class="pfote"><path d="M48 117q24 2 42-12"/><g transform="rotate(14 99 99)"><rect x="88.5" y="88" width="21" height="22" rx="10.5"/><path d="M95.5 91.5v5.5M102.5 91.5v5.5"/></g></g>`
    +`<g><path d="M24 ${unten-72}v36M17 ${unten-72}h14"/><path d="M11 ${unten-36}h26l-3 ${24}h-20z"/><path d="M20 ${unten-31}v12M28 ${unten-31}v12"/></g>`
    +`<g ${A} class="duft"><path d="M166 96q-7-8 0-16t0-16t0-16"/><path d="M184 86q-7-8 0-16t0-16"/><path d="M200 98q-6-7 0-14t0-14"/></g>`;
  // Regen in Kürze: streckt eine Pfote aus (Arm oben an der Körperkante, leichter Ellbogen; Pfote aufrecht, Ballen nach oben)
  // und fängt den ersten Tropfen; geschlossener Schirm lehnt links
  if(st==="regenbald")return `<path d="M151 94q22 10 32-7"/><g class="pfote"><rect x="172" y="62" width="22" height="25" rx="11"/><path d="M179.5 67v6M186.5 67v6"/></g>`
    +`<g ${A}><path d="M183 30q-7 10-7 15a7 7 0 0 0 14 0q0-5-7-15z" fill="${a}"/>`
    +`<g transform="rotate(-9 26 ${unten-12})"><path d="M26 ${unten-12}v-7"/><path d="M26 ${unten-19}L15 ${unten-62}q11-6 22 0z"/><path d="M19 ${unten-44}h14"/><path d="M26 ${unten-62}V${unten-80}q0-9-7-9t-7 8"/></g></g>`;
  // Frost: Ohrenschützer, Schal (das Ende reicht nur bis zum Saum), Hauchkringel – der erste gleich am Mund, nach außen größer –, Schneeflocke
  if(st==="frost")return `<g stroke="${SCHAL}"><path d="M57 34q43-34 86 0"/><circle cx="56" cy="45" r="12.5" fill="${SCHAL}"/><circle cx="144" cy="45" r="12.5" fill="${SCHAL}"/>`
    +`<path d="M46 106q54 14 108 0v13q-54 14-108 0z" fill="${SCHAL}"/><path d="M61 120l-4 13h13l3-12z" fill="${SCHAL}"/><path d="M59 137v2M64 137v2M69 137v2"/></g>`
    +`<g ${A}><circle cx="108.5" cy="100" r="2.2"/><circle cx="120" cy="96" r="3"/><circle cx="136" cy="91" r="3.8"/><circle cx="164" cy="85" r="5.2"/><path d="M26 52v18M17 61h18M20 54l12 14M32 54l-12 14"/></g>`;
  // Pollen: niest („hatschi“ rechts neben dem Kopf auf Augenhöhe – oben ist Platz für den Kopfschmuck), zerknülltes Taschentuch
  // an der Wange, ein paar Pollen darüber
  if(st==="pollen")return `<path class="tuch" d="M37 93q2-9 11-7q5-6 12 0q8-1 8 7q5 6-1 11q1 8-8 8q-4 6-11 2q-8 2-9-6q-7-4-2-15z" fill="#f4f7fc" stroke="currentColor"/><path d="M47 95l7 5M52 106l7-4" stroke="#8d9bb8"/>`
    +`<g class="pfote"><rect x="34" y="106" width="25" height="18" rx="9" style="fill:var(--kzf)"/><path d="M38.5 110v5M45 109v5"/></g>`
    +`<g fill="${a}" stroke="none"><circle cx="166" cy="36" r="3.4"/><circle cx="181" cy="24" r="2.8"/><circle cx="198" cy="38" r="3.4"/><circle cx="212" cy="26" r="2.4"/><circle cx="226" cy="40" r="2.6"/>`
    +`<text x="161" y="74" font-size="21" font-family="system-ui" font-weight="900">hatschi!</text></g>`;
  // Silvester: hält eine funkelnde Wunderkerze hoch (Funken golden, in der Nachtanzeige matt: o.funke)
  if(st==="silvester"){const f=o.funke||GOLD;return `<path d="M152 112q22-12 22-40"/><path d="M174 74l9-38" opacity=".75"/>`
    +`<g fill="none" stroke="${f}" class="funken"><path d="M190 30h10M180 30h-10M185 25v-10M185 35v10M189 26l7-7M181 34l-7 7M189 34l7 7M181 26l-7-7"/><circle cx="185" cy="30" r="3" fill="${f}"/>`
    +`<g fill="${f}" stroke="none"><circle cx="203" cy="12" r="2"/><circle cx="166" cy="10" r="1.8"/><circle cx="206" cy="46" r="1.8"/></g></g>`;}
  // neu – Störung: blaue Rundumleuchte mitten auf dem Kopf (blaue Kuppel mit Glanz auf dunklem Sockel; eigener Kopfschmuck, der des
  // Tages entfällt) – die Strahlen blinken links (mit dem nach oben) und rechts im Wechsel (.blau)
  if(st==="stoerung")return `<path class="kuppel" d="M86 47q0-24 14-24t14 24z" fill="${a}"/><path d="M93 40q0-9 5-11" stroke="${GLANZ}" style="stroke-width:calc(var(--sw) * .9)"/>`
    +`<rect x="81" y="46" width="38" height="9" rx="3" fill="${PFOTE_DUNKEL}"/>`
    +`<g class="blau" stroke="${a}"><path d="M76 30l-13-8M73 43H57M100 15V3"/><path d="M124 30l13-8M127 43h16"/></g>`;
  // neu – Robby-Fehler: kratzt sich ratlos am Kopf (der Arm kommt rechts hoch, die Pfote liegt schräg am Ohr und kratzt: .kratz),
  // zwei Fragezeichen pulsen daneben
  if(st==="ratlos")return `<path d="M152 108q22-8 15-37"/><g class="kratz"><g class="pfote" transform="rotate(-24 160 60)"><rect x="149" y="47.5" width="22" height="25" rx="11" fill="${PFOTE_DUNKEL}"/><path d="M156.5 52v6M163.5 52v6"/></g></g>`
    +`<g class="zitter" stroke="${a}"><path d="M178 50l7-4M180 61h8M178 72l7 4"/></g>`
    +`<g class="frage" fill="${a}" stroke="none" font-family="system-ui" font-weight="900"><text x="170" y="34" font-size="42">?</text><text x="198" y="21" font-size="28" transform="rotate(14 206 12)">?</text></g>`;
  // neu – viele Aufgaben: hält einen Staubwedel hoch (Stiel, bunte Federn im Fächer) und wedelt (.wedel); ein Schweißtropfen, Staubwölkchen
  if(st==="wedel"){const F=[[-34,32],[34,32],[-22,38],[22,38],[-11,42],[11,42],[0,45]].map(([w,l],i)=>`<path transform="translate(191 45) rotate(${w+16})" d="M0 0C-9-${(l*.3).toFixed(1)}-8.5-${(l*.8).toFixed(1)} 0-${l}C8.5-${(l*.8).toFixed(1)} 9-${(l*.3).toFixed(1)} 0 0Z" fill="${FEDERN[i]}"/>`).join("");
    return `<path d="M36 60q-4 6-4 9a4 4 0 0 0 8 0q0-3-4-9z" fill="${SCHWEISS}" stroke="none"/><path d="M152 112q19 0 22-20"/>`
    +`<g class="wedel"><path d="M178 88L190 48" stroke="${STIEL}" style="stroke-width:calc(var(--sw) * 1.4)"/><g stroke="none">${F}</g><rect x="185" y="43" width="12" height="8" rx="3" fill="${GOLD}" stroke="none" transform="rotate(17 191 47)"/>`
    +`<g class="pfote"><rect x="166" y="74" width="22" height="25" rx="11" fill="${PFOTE_DUNKEL}"/><path d="M173.5 79v6M180.5 79v6"/></g></g>`
    +`<g class="staub" fill="#9aa5c0" stroke="none"><circle cx="224" cy="46" r="3.4"/><circle cx="218" cy="62" r="2.6"/><circle cx="230" cy="60" r="2"/></g>`;}
  // Aufgabe erledigt: hebt die Pfote, Funken (der Arm in .gib – pfoteHeben bewegt ihn, hier steht er oben)
  if(st==="gut")return `<g class="gib"><path class="gib-a" d="${GIB(1)[0]}"/><g class="gib-p" transform="${GIB(1)[1]}"><rect x="-11" y="-13" width="22" height="25" rx="11" fill="${PFOTE_DUNKEL}"/><path d="M-3.5-8v6M3.5-8v6"/><path class="gib-f" d="M0-22v-10M16-16l7-7M-16-16l-7-7M22 0h10" stroke="${a}"/></g></g>`;
  // Losfahren: Dienstmütze (Mitte wie der Kopfschmuck) und Tasche rechts daneben auf der Kante
  if(st==="los")return `<path d="M64 47q-10-19 6-27q30-13 60 0q16 8 6 27z" fill="#2f4a86" stroke="${a}"/><path d="M65 47q35-9 70 0v9q-35-8-70 0z" fill="#1c2c55" stroke="${a}"/><path d="M69 56q31-7 62 0q-6 12-31 12t-31-12z" fill="#0c142c" stroke="${a}"/><circle cx="100" cy="32" r="6" fill="${GOLD}" stroke="none"/>`
    +`<g class="tasche"><path d="M194 88q0-15 14-15t14 15" stroke="#d6a26a"/><rect x="180" y="88" width="56" height="34" rx="7" fill="#7b5230" stroke="#d6a26a"/><path d="M180 102q28 12 56 0M208 104v8" stroke="#d6a26a"/></g>`;
  // Erster Schnee: Flocken, eine große fällt auf die Zunge; rechts auf der Kante ein kleiner Schneekater
  if(st==="schnee")return `<g class="flocken" fill="#dbe8ff" stroke="none"><circle cx="22" cy="30" r="3"/><circle cx="52" cy="6" r="2.4"/><circle cx="160" cy="14" r="3"/><circle cx="38" cy="58" r="2.2"/><circle cx="186" cy="4" r="2.4"/><circle cx="238" cy="10" r="2.8"/></g>`
    +`<g class="fang" stroke="#fff"><path d="M100 -2v16M93 2l14 8M93 10l14-8"/></g>`
    +`<g transform="translate(180 36)"><path d="M12 68L0 56M56 68l12-10" stroke="#a98a62"/><g stroke="#dbe8ff" fill="#23345c"><path d="M8 88a27 25 0 1 1 52 0z"/><path d="M16 34l1-19 11 8q7-2 13 0l11-8 1 19a19 18 0 1 1-37 0z"/></g><g fill="#eef3ff" stroke="none"><circle cx="28" cy="33" r="2.6"/><circle cx="42" cy="33" r="2.6"/><circle cx="34" cy="64" r="2.2"/><circle cx="34" cy="74" r="2.2"/></g><path d="M35 38l13 3-13 2.5z" fill="${KUERBIS}" stroke="${KUERBIS}"/></g>`;
  return "";
}
// erhobene Pfote: Arm und Pfote bei u (0 unten … 1 oben), w: winkt seitlich
const GIB=(u,w=0)=>{const x=172+6*u+w, y=96-62*u;return [`M152 112q${(22+6*u).toFixed(1)} ${(-8*u).toFixed(1)} ${(x-152).toFixed(1)} ${(y-101).toFixed(1)}`,`translate(${x.toFixed(1)} ${y.toFixed(1)})`];};
// Kopf im Liegen: e zuckt das linke Ohr, h hebt den Kopf (gähnt)
const LIEG=(e=0,h=0)=>`M24 96V${66-h}l${3-7*e}-${25-8*e} ${17+7*e} ${12-8*e}q18-6 36 0l17-12 3 ${21+h}q44-13 70 9q13 12 11 25z`;
// auf dem Rücken: Hals, vier Beine (Neigung in Grad, dazu k: strampelt), Rücken – eine Linie; dazu die Zehenstriche
const BEINE=[[124,68,-13],[147,65,-3],[180,65,5],[203,69,17]];
function ruecken(k=[0,0,0,0]){
  const z=n=>n.toFixed(1);let d="M97 80Q103 71 113 69", zehen="";
  BEINE.forEach(([x,y,g],i)=>{const w=(g+k[i])*Math.PI/180, s=Math.sin(w), c=Math.cos(w), tx=x+s*32, ty=y-c*32;
    if(i)d+=`Q${z((BEINE[i-1][0]+x)/2)} ${z(y+2)} ${x-9} ${y}`;else d+=`L${x-9} ${y}`;
    d+=`L${z(tx-9*c)} ${z(ty-9*s)}A9 9 0 0 1 ${z(tx+9*c)} ${z(ty+9*s)}L${x+9} ${y}`;
    for(const q of [-3.5,3.5])zehen+=`M${z(tx+q*c+s*5)} ${z(ty+q*s-c*5)}l${z(-s*6)} ${z(c*6)}`;});
  return [d+"Q225 80 222 104H80",zehen];
}
// Kopfschmuck zur Jahreszeit (Maße wie der sitzende Kopf: Mitte x 100, Scheitel y 50; f: Faktor für kleinere Köpfe;
// sp: gespiegelt – die Mütze fällt dann nach rechts statt nach links)
function deko(d,cx=100,f=1,sp=false){
  if(!d)return "";
  const t=f===1&&cx===100&&!sp?"":` transform="translate(${cx} 50) scale(${sp?-f:f} ${f}) translate(-100 -50)"`;
  const k={muetze:`<path d="M122 46C120 20 98 6 72 12C58 16 50 26 48 38L54 40C58 30 66 26 74 28C76 34 78 40 78 46Z" fill="${ROT}" stroke="${ROT}"/><rect x="72" y="42" width="56" height="12" rx="6" fill="${TINTE}" stroke="${TINTE}"/><circle cx="50" cy="42" r="6.5" fill="${TINTE}" stroke="${TINTE}"/>`,
    kuerbis:`<path d="M74 50C66 34 80 18 100 20C120 18 134 34 126 50Q100 58 74 50Z" fill="${KUERBIS}" stroke="${KUERBIS}"/><path d="M100 22C91 30 91 44 95 53M100 22C109 30 109 44 105 53" stroke="#b8561a"/><path d="M100 20C99 14 101 10 106 7" stroke="${GRUEN}"/><path d="M102 14q8-6 12 2q-8 2-12-2z" fill="${GRUEN}" stroke="${GRUEN}"/>`,
    hase:`<path d="M86 50C82 30 81 9 89 5C97 3 98 28 96 50" stroke="currentColor"/><path d="M89 40C87 28 87 16 90 12" stroke="${ROSA}"/><path d="M104 50C104 34 108 24 116 20C126 16 141 18 144 26C146 33 136 33 128 30C120 30 114 38 113 50" stroke="currentColor"/><path d="M118 26C126 23 134 23 138 26" stroke="${ROSA}"/>`,
    wiesn:`<path d="M70 48Q100 40 130 48Q134 52 128 53Q100 47 72 53Q66 52 70 48Z" fill="#3d6b4a" stroke="#3d6b4a"/><path d="M80 47C80 30 86 20 100 20C114 20 120 30 120 47Q100 42 80 47Z" fill="#4f8a5f" stroke="#4f8a5f"/><path d="M81 41Q100 36 119 41" stroke="#c9a46b" stroke-width="4"/><path d="M114 38C118 24 124 14 132 8M116 38C122 26 130 20 138 18M115 38C120 22 122 10 124 2" stroke="#d9cbb0"/><circle cx="114" cy="39" r="3" fill="#c9a46b" stroke="none"/>`,
    huetchen:`<path d="M100 10L84 48H116Z" fill="${GOLD}" stroke="${GOLD}"/><path d="M90 36l14-8M88 44l20-11" stroke="${ROSA}"/><circle cx="100" cy="8" r="4.5" fill="${ROSA}" stroke="${ROSA}"/>`}[d];
  return k?`<g class="deko deko-${d}"${t}>${k}</g>`:"";
}
// neu: Kopf, der über eine Kante linst (unter y 99 abgeschnitten); dy: tiefer hinter der Kante (versteckt sich)
const linsKopf=(st,a,o,dy=0)=>{const id="kzc"+(++nr);return `<clipPath id="${id}"><rect x="-60" y="-60" width="320" height="159"/></clipPath><g clip-path="url(#${id})"><g class="hoch"><g${dy?` transform="translate(0 ${dy})"`:""}><path class="koer" d="M48 150V70${KOPF}V150"/><g class="innen">${gesicht(st,a,{...o,kl:true})}</g>${deko(o.deko,100,1,o.dekoSp)}</g></g></g>`;};
// neu: Kopf im Sturm – die Ohren wehen nach rechts
const KOPF_WIND="l16-32 16 16q22-8 44 0l36-10-8 26";
const PFOTEN=y=>`<g class="pfote"><rect x="${y?27:55}" y="${y?10:89}" width="22" height="25" rx="11"/><path d="M${y?34.5:62.5} ${y?15:104}v6M${y?41.5:69.5} ${y?15:104}v6"/><rect x="${y?151:123}" y="${y?10:89}" width="22" height="25" rx="11"/><path d="M${y?158.5:130.5} ${y?15:104}v6M${y?165.5:137.5} ${y?15:104}v6"/></g>`;
const POSEN={
  // sitzt auf einer Kante: der Saum hängt vorne über, der Schwanz baumelt
  sitz:(st,a,o)=>({vb:[-10,-4,{pollen:254,wedel:244,ratlos:226,gut:226,los:252,schnee:266}[st]||212,190],an:[100,124],in:`<g class="baumel"><path pathLength="1" class="umr schw" d="M152 112q22 0 23 20v22q0 13-11 11"/></g><path pathLength="1" class="umr koer" d="M48 136V70${KOPF}V136${SAUM}z"/><g class="innen">${st==="schnee"?`<g class="g-schau">${gesicht(st,a,o)}${ZUNGE}</g><g class="g-froh">${gesicht("froh",ROSA,o)}</g>`:gesicht(st,a,o)}${beiwerk(st,a,o,136)}</g>${deko(o.deko,100,1,o.dekoSp)}`}),
  // Napf gefüllt: beugt sich zum Napf links (.leib neigt fressen), Futter (.futter) wird weniger, Krümel, danach die Zunge
  friss:(st,a,o)=>({vb:[-70,-10,264,196],an:[100,124],in:`<g class="leib"><g class="baumel"><path pathLength="1" class="umr schw" d="M152 112q22 0 23 20v22q0 13-11 11"/></g><path pathLength="1" class="umr koer" d="M48 136V70${KOPF}V136${SAUM}z"/><g class="innen">${gesicht(st,a,o)}<path class="leckt" opacity="0" d="M95 101q5 14 10 0z" fill="${ROSA}" stroke="${ROSA}"/></g>${deko(o.deko,100,1,o.dekoSp)}</g>
    <g class="innen"><path class="futter" d="M-51 101q6-15 13-9q6-10 13-1q8-8 12 10z" fill="#c98b52" stroke="none"/><path d="M-57 100h50l-8 23h-34z" fill="${PFOTE_DUNKEL}" stroke="${AKZENT.hunger}"/><g class="kruemel" fill="#c98b52" stroke="none" opacity="0"><circle r="2.6"/><circle r="2"/><circle r="2.3"/></g></g>`}),
  // Feierabend: liegt auf dem Rücken, der Kopf links zur Seite gekippt, alle viere oben
  ruecken:(st,a,o)=>{const [d,z]=ruecken();return {vb:[-14,-4,278,116],an:[110,104],in:`<g class="atem"><path pathLength="1" class="umr bauch" d="${d}"/><g class="innen"><path class="zehen" d="${z}"/></g></g><path pathLength="1" class="umr schw" d="M222 96q20 8 30-4q7-10-3-14"/>
    <g transform="translate(56 66) rotate(-62) scale(.72) translate(-100 -92)"><path pathLength="1" class="umr" d="M48 104V70${KOPF}V104Q100 160 48 104z"/><g class="innen">${gesicht(st,a,o)}<path d="M96 110q5 13 10 0z" fill="${ROSA}" stroke="${ROSA}"/></g>${deko(o.deko,100,1,o.dekoSp)}</g>`};},
  // linst über eine Kante: nur der Kopf bis unter die Augen, die Pfoten über der Kante
  guck:(st,a,o)=>{const id="kzc"+(++nr);return {vb:[10,-4,160,124],an:[100,99],kante:1,in:`<clipPath id="${id}"><rect x="-60" y="-60" width="320" height="159"/></clipPath><g clip-path="url(#${id})"><g class="hoch"><path class="koer" d="M48 150V70${KOPF}V150"/><g class="innen">${gesicht(st,a,{...o,kl:true})}${beiwerk(st,a,o,150)}</g>${deko(o.deko,100,1,o.dekoSp)}</g></g>${PFOTEN(0)}`};},
  // hängt an einer Kante (hält sich mit beiden Pfoten fest)
  haeng:(st,a,o)=>({vb:[0,0,200,176],an:[100,22],in:`<g class="pendel"><path pathLength="1" class="umr" d="M48 104C37 90 34 58 38 34M152 104C163 90 166 58 162 34"/><g transform="translate(0 10)"><path pathLength="1" class="umr koer" d="M48 150V70${KOPF}V150${SAUM}z"/><path pathLength="1" class="umr schw" d="M152 132q30 4 32-24q0-14-12-16"/><g class="innen">${gesicht(st,a,o)}</g>${deko(o.deko,100,1,o.dekoSp)}</g>
    <g class="innen"><path d="M22 70q-7 9 0 14q7-5 0-14z" fill="none" stroke="${a}"/></g></g>${PFOTEN(1)}`}),
  // liegt eingerollt und schläft: Kopf links, Rücken, Schwanz
  lieg:(st,a,o)=>({vb:[8,14,204,92],an:[104,96],in:`<g class="atem"><path pathLength="1" class="umr koer" d="${LIEG()}"/></g><path pathLength="1" class="umr schw" d="M181 94q18-1 17-17q-1-11-11-10"/>
    <g class="innen"><path class="lider" d="M39 76q6 5 12 0M71 76q6 5 12 0"/><path class="nase" d="M59.5 83h5l-2.5 3.4z" fill="${a}" stroke="none"/>${o.kl?"":'<path d="M160 96q-2-17-21-19" opacity=".55"/>'}
    <g class="zzz" fill="${a}" stroke="none" font-family="system-ui" font-weight="800"><text x="118" y="44" font-size="19">z</text><text x="133" y="30" font-size="14">z</text><text x="144" y="20" font-size="10">z</text></g></g>${deko(o.deko,62,.75,o.dekoSp)}`}),
  // fährt auf dem Saugroboter mit
  robby:(st,a,o)=>({vb:[-10,-4,212,186],an:[100,176],in:`<g class="ruck"><g transform="translate(0 -8)"><path pathLength="1" class="umr koer" d="M48 150V70${KOPF}V150${SAUM}z"/><path pathLength="1" class="umr schw" d="M152 132q30 4 32-24q0-14-12-16"/><g class="innen">${gesicht("robby",a,o)}</g>${deko(o.deko,100,1,o.dekoSp)}</g>
    <g class="innen"><path d="M36 162q0-12 64-12t64 12v6q0 8-64 8t-64-8z" stroke="${a}"/><path d="M36 163q0 8 64 8t64-8" stroke="${a}"/><circle cx="100" cy="158" r="3.4" fill="${a}" stroke="none"/><path class="wind" d="M22 158H6M26 168H12M18 148H8" stroke="${a}"/></g></g>`}),
  /* --- neu --- */
  // Neue Notiz: lugt über den Zettel, eine Pfote auf der Kante, mit der anderen hält er ein Notizblatt hoch (Papier in Zettelfarbe,
  // Eselsohr, zwei Schreibzeilen). Die Pfoten sind dunkel gefüllt: auf dem hellen Zettel bliebe die helle Linie sonst unsichtbar
  zeig:(st,a,o)=>({vb:[10,-32,196,152],an:[100,99],kante:1,in:`${linsKopf(st,a,o)}<g class="pfote"><rect x="55" y="89" width="22" height="25" rx="11" fill="${PFOTE_DUNKEL}"/><path d="M62.5 104v6M69.5 104v6"/></g>
    <g class="innen"><g class="blatt" transform="rotate(9 176 6)"><path d="M155 -19q0-5 5-5h24l13 13v38q0 5-5 5h-32q-5 0-5-5z" fill="${ZETTEL}" stroke="${a}"/><path d="M184 -24v13h13" stroke="${a}"/>
      <path d="M163 3h25M163 15h17" stroke="${ZETTEL_TINTE}" style="stroke-width:calc(var(--sw) * .8)"/></g></g>
    <path d="M149 100q14-14 16-40"/><g class="pfote"><rect x="155" y="32" width="22" height="25" rx="11" fill="${PFOTE_DUNKEL}"/><path d="M162.5 37v6M169.5 37v6"/></g>`}),
  // Selbsttest/Datenstand rot: linst mit der Lupe über den Hinweis (rechtes Auge groß hinter hellem Glas); der lange Griff führt frei
  // nach rechts unten über die Kopfkontur hinaus, die rechte Pfote hält sein Ende
  lupe:(st,a,o)=>({vb:[10,-4,172,124],an:[100,99],kante:1,in:`${linsKopf(st,a,o)}<g class="innen"><path d="M133 91L164 104" stroke="${a}" style="stroke-width:calc(var(--sw) * 1.9)"/><circle cx="118" cy="81" r="18" stroke="${a}" fill="#fff" fill-opacity=".15"/><path d="M106 72q3-6 9-8" stroke="#fff" opacity=".8"/></g>
    <g class="pfote"><rect x="55" y="89" width="22" height="25" rx="11"/><path d="M62.5 104v6M69.5 104v6"/><rect x="155" y="89" width="22" height="25" rx="11"/><path d="M162.5 104v6M169.5 104v6"/></g>`}),
  // Gewitter: versteckt sich – nur Ohren und große Augen über der Kante, die Pfotenspitzen halten sich fest, Blitz daneben
  versteck:(st,a,o)=>({vb:[10,-4,192,124],an:[100,99],kante:1,in:`${linsKopf(st,a,o,7)}<g class="pfote"><rect x="44" y="91" width="20" height="15" rx="7.5"/><rect x="136" y="91" width="20" height="15" rx="7.5"/></g>
    <g class="innen"><path class="blitz" d="M178 4l-19 36h13l-10 30 29-41h-14l12-25z" fill="${a}" stroke="${a}"/><path class="zitter" d="M38 58l-9-4M36 72h-10M38 86l-9 4" stroke="${a}"/></g>`}),
  // Sturm: hält sich mit beiden Pfoten an der Kante fest, Körper, Ohren und Schwanz wehen zur Seite
  sturm:(st,a,o)=>({vb:[-34,-4,254,190],an:[100,124],in:`<path pathLength="1" class="umr schw" d="M154 110q14-8 28-2t28-4q8-2 11-9"/><g class="weh" transform="translate(0 124) skewX(-11) translate(0 -124)"><path pathLength="1" class="umr koer" d="M48 136V70${KOPF_WIND}V136${SAUM}z"/><g class="innen">${gesicht(st,a,o)}</g>${deko(o.deko,100,1,o.dekoSp)}</g>
    <g class="pfote"><rect x="54" y="104" width="22" height="25" rx="11"/><path d="M61.5 109v6M68.5 109v6"/><rect x="122" y="104" width="22" height="25" rx="11"/><path d="M129.5 109v6M136.5 109v6"/></g>
    <g class="innen"><g class="wind" stroke="${a}"><path d="M-30 52h36M-34 76h28M-26 100h24M198 30h18M206 50h12"/></g></g>`}),   // eigene Gruppe: .innen trägt den Auftritt, .wind die Bewegung
  // Hitze: liegt platt auf der Kante, hält mit der Pfote (am Kinn angesetzt, Zehenstriche um den Stiel) das Eis am Stiel vor der Nase,
  // Schweißtropfen, flimmernde Luft
  platt:(st,a,o)=>({vb:[-14,22,238,82],an:[104,96],in:`<path pathLength="1" class="umr koer" d="M24 96V72l3-24 17 12q18-6 36 0l17-12 3 26q42-6 78-2q14 2 14 24z"/><path pathLength="1" class="umr schw" d="M192 95q14 1 24-4"/>
    <g class="innen"><path d="M36 78h14M70 78h14"/><path d="M59.5 82h5l-2.5 3.4z" fill="${a}" stroke="none"/><path d="M58.5 88q3.5 11 7 0z" fill="${ROSA}" stroke="${ROSA}"/>
    <path d="M10 85V73" stroke="${STIEL}"/><g class="pfote"><path d="M24 90H18"/><rect x="-2" y="84" width="22" height="13" rx="6.5"/><path d="M4 87.5v5M15 87.5v5"/></g><path d="M0 73V51q0-9 10-9t10 9v22z" fill="${EIS}" stroke="${EIS}"/><path d="M5 52v14" stroke="#ffd0dc" opacity=".8"/>
    <g fill="${SCHWEISS}" stroke="none"><path d="M24 34q-4 6-4 9a4 4 0 0 0 8 0q0-3-4-9z"/><path d="M108 40q-4 6-4 9a4 4 0 0 0 8 0q0-3-4-9z"/><path d="M118 54q-3 5-3 7a3 3 0 0 0 6 0q0-2-3-7z"/></g>
    <g stroke="${a}" class="flimmer"><path d="M140 62q4-5 0-10t0-10M160 62q4-5 0-10t0-10M180 64q4-5 0-10t0-10"/></g></g><g transform="translate(0 8)">${deko(o.deko,62,.75,o.dekoSp)}</g>`}),
  // Nikolaus (6.12.): die Ruhe-Figur sitzt in einem roten Nikolausstiefel (hoher Schaft, Spitze nach oben gebogen), Fellrand unterm Kinn
  stiefel:(st,a,o)=>({vb:[-30,-4,228,208],an:[100,200],in:`<path pathLength="1" class="umr koer" d="M48 122V70${KOPF}V122"/><g class="innen">${gesicht(st,a,o)}</g>
    <g class="stiefel"><path d="M46 126H156V200H6Q-14 200-20 186Q-24 175-17 169Q-9 175 4 172H46z" fill="${ROT}" stroke="${ROT}"/><path d="M-8 192H154" stroke="#c94a4a"/><rect x="38" y="110" width="124" height="21" rx="10.5" fill="${TINTE}" stroke="${TINTE}"/></g>${deko(o.deko,100,1,o.dekoSp)}`}),
};
// h = Höhe in px je 118 Einheiten · st Stimmung · c Linie · a Akzent · sp gespiegelt · kl klein (ohne Mund und Schnurrhaare)
// ob ohne Beiwerk · bl Blick · f feste Füllung (Nachtanzeige) · fuell: Körper verdeckt den Hintergrund · pfoten: Pfoten ebenso
// deko: Kopfschmuck (ohne Angabe der des Tages, null: keiner) · dekoSp: Kopfschmuck gespiegelt
function teil(pose,x,y,o={}){
  if(o.deko===undefined)o={...o,deko:heuteDeko};
  if(EIGENER_KOPF[o.st])o={...o,deko:null};
  const st=o.st||"ruhig", a=o.a||AKZENT[st]||AKZENT.ruhig, s=(o.h||118)/118, sw=(o.h>=60?2.2:o.h>=40?1.9:1.7)/s;
  if(o.h<50&&o.kl===undefined)o={...o,kl:true};
  const P=POSEN[pose](st,a,o), [vx,vy,vw,vh]=P.vb, [ax,ay]=P.an, w=vw*s, h=vh*s, dx=(o.sp?vx+vw-ax:ax-vx)*s, dy=(ay-vy)*s;
  const d=document.createElement("div");d.className="kzw";
  d.style.cssText=`left:${(x-dx).toFixed(1)}px;top:${(y-dy).toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;`+(o.rot?`transform:rotate(${o.rot}deg);transform-origin:${dx.toFixed(1)}px ${dy.toFixed(1)}px;`:"");
  d.innerHTML=`<svg class="kz p-${pose} s-${st}" viewBox="${vx} ${vy} ${vw} ${vh}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" style="color:${o.c||TINTE};--kzf:${o.f||"none"};--sw:${sw.toFixed(2)};${o.sp?"transform:scaleX(-1);":""}"><g class="fig" fill="none" stroke="currentColor" stroke-width="${sw.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${P.in}</g></svg>`;
  d._f={s,vx,vy,w,h,sp:!!o.sp,fuell:!!o.fuell,pfoten:!!o.pfoten,unten:P.kante?y:null,bl:o.bl||[0,0]};d._x=x-dx;d._y=y-dy;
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
  // neu: Silvester (31.12. ab 18 Uhr) – beide halten eine Wunderkerze (nach außen), Kopfschmuck des Tages bleibt (Hütchen)
  const st={nacht:"schlaeft",sonne:"sonne",feier:"feiert",musik:"musik",silvester:"silvester"}[sz]||"froh", rot=nacht?7:4, eigen=sz==="feier"||sz==="musik", ob=!(eigen||sz==="silvester"), A={h,st,fuell,ob,dekoSp:true,...(eigen?{deko:null}:{})};   // Mützen fallen nach außen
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
/* neu: Nachtanzeige (matt wie die Uhr; der Mond nie heller als die Ziffern #5a6474) – art: schlaeft (wie bisher) · vollmond (großer voller Mond über ihm) ·
   silvester (Silvesternacht bis 1 Uhr: sitzt wach mit Wunderkerze). Anker wie bisher: lieg = Unterkante, sitz = Kante unter dem Saum.
   Fallen beide zusammen (z. B. 31.12.2028/1.1.2029): Silvesternacht geht vor, mond = true setzt den Vollmond zusätzlich darüber */
const NACHT={c:"#6d7692",a:"#6f6aa8",f:"#000",kl:false,deko:null};
const MOND=(x,y,s)=>{const id="kzm"+(++nr);return ding(x,y,124,124,`<defs><radialGradient id="${id}"><stop offset=".42" stop-color="#5a6474" stop-opacity=".22"/><stop offset="1" stop-color="#5a6474" stop-opacity="0"/></radialGradient></defs>`
    +`<circle cx="62" cy="62" r="62" fill="url(#${id})"/><circle cx="62" cy="62" r="36" fill="#535a68"/><g fill="#474d5a"><circle cx="50" cy="53" r="7.5"/><circle cx="73" cy="72" r="5.5"/><circle cx="71" cy="47" r="3.6"/><circle cx="52" cy="76" r="3"/></g>`,s);};
function nachtGruppe(h,art,mond=false){
  const s=h/118;
  if(art==="silvester")return gruppe([teil("sitz",0,0,{...NACHT,h,st:"silvester",funke:"#a3925e"}),...(mond?[MOND(-150,-250,s)]:[])]);
  const T=[teil("lieg",0,0,{...NACHT,h})];
  if(art==="vollmond")T.push(MOND(-62,-206,s));
  return gruppe(T);
}
// neu: Vollmond ±1 Tag (berechnet, kein Abruf) – Vollmond nach Meeus (Kap. 49, Hauptglieder, genau auf wenige Minuten);
// tag: Kalendertag in Berlin "JJJJ-MM-TT"
function vollmondZeit(k){
  const T=k/1236.85, r=Math.PI/180, E=1-.002516*T, M=(2.5534+29.1053567*k)*r, Mp=(201.5643+385.81693528*k+.0107582*T*T)*r, F=(160.7108+390.67050284*k-.0016118*T*T)*r;
  const jde=2451550.09766+29.530588861*k+.00015437*T*T-.40614*Math.sin(Mp)+.17302*E*Math.sin(M)+.01614*Math.sin(2*Mp)+.01043*Math.sin(2*F)
    +.00734*E*Math.sin(Mp-M)-.00515*E*Math.sin(Mp+M)+.00209*E*E*Math.sin(2*M)-.00111*Math.sin(Mp-2*F)-.00057*Math.sin(Mp+2*F)+.00056*E*Math.sin(2*Mp+M)-.00042*Math.sin(3*Mp);
  return (jde-2440587.5)*864e5;   // ms seit 1970 (ΔT von gut einer Minute vernachlässigt)
}
function vollmondNah(tag){
  const t=Date.parse(tag+"T12:00:00Z"), k0=Math.round((t/864e5+2440587.5-2451550.09766)/29.530588861-.5)+.5;
  const berlin=ms=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin"}).format(ms);
  return [k0-1,k0,k0+1].some(k=>Math.abs(Date.parse(berlin(vollmondZeit(k))+"T12:00:00Z")-t)<=864e5);
}

/* ----- Platz: was auf der Übersicht steht (Fensterkoordinaten) und ob eine Figur daneben passt ----- */
const $=q=>document.querySelector(q), R=e=>e.getBoundingClientRect(), da=e=>!!e&&!e.hidden&&e.offsetWidth>0;
const KASTEN=".kachel,.abf-z,.bus-z,.pill,.pk,.zh-r,.sa-k,.heute,.tage-n,.wx-hinweis,.gast-wlan,.warnung,.nz-zettel,.zh,.zh-f,.ho-wahl,button,input,select,svg,img";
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
  if(g.querySelector(".leib")&&!g._mess){g._mess=true;neigen(g,1);const K=messen(g);neigen(g,0);K.push(...messen(g));g._mess=false;return K;}   // frisst: auch vorgebeugt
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
    i.style.cssText=`left:${(-(o.left+w._x)).toFixed(1)}px;top:${(-(o.top+w._y)).toFixed(1)}px;width:${W}px;height:${Hh}px;background:${L.map(c=>`linear-gradient(${c},${c})`).concat("var(--himmel)").join(",")};background-blend-mode:${L.map(()=>"normal").concat("soft-light","normal").join(",")}`;}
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
// Karfreitag bis Ostermontag (Feiertage aus app/termine.js) · Wiesn
function dekoHeute(L){
  const t=bTag(Date.now()), md=t.slice(5), y=+t.slice(0,4);
  if((L&&L.zeitleiste||[]).some(x=>x&&x.kal&&/geburtstag/i.test(String(x.b||"")))||md==="12-31"||md==="01-01")return "huetchen";
  if(md==="10-31")return "kuerbis";
  if(md>="12-01"&&md<="12-26")return "muetze";
  const ft=feiertageJahr(y), f=n=>Object.keys(ft).find(k=>ft[k]===n), kf=f("Karfreitag"), om=f("Ostermontag");
  if(kf&&om&&t>=kf&&t<=om)return "hase";
  const [wa,we]=wiesn(y);
  return t>=wa&&t<=we?"wiesn":null;
}
const KINO=/kino|film|cinema|imax|sneak/i, FEIER=/geburtstag|party|feier(?!abend|tag)|hochzeit|jubiläum|silvester/i, MUSIK=/konzert|festival|musical|\boper\b/i;
// Silvester abends: 31.12. ab 18 Uhr bis 1.1. 1 Uhr (Berliner Zeit) · Nikolaus: 6.12.
const silvesterAbend=()=>{const md=bTag(Date.now()).slice(5), m=berlinMinutes();return md==="12-31"&&m>=18*60||md==="01-01"&&m<60;};
const nikolaus=()=>bTag(Date.now()).slice(5)==="12-06";
// Vollmond ±1 Tag für den Kalendertag von jetzt – je Tag einmal gerechnet
let mondTag="", mondJa=false;
const vollmond=()=>{const t=bTag(Date.now());if(t!==mondTag){mondTag=t;try{mondJa=vollmondNah(t);}catch{mondJa=false;}}return mondJa;};
// Szene der zwei Katzen: Silvester abends (geht allem vor) · Nacht · Kalender (ab 3 h vor Beginn, Ganztägiges den ganzen Tag bzw.
// Kino ab 16 Uhr) · Regen/Schnee · Frühstück · Sonne
function paarSzene(L){
  const m=berlinMinutes(), jetzt=Date.now();
  if(silvesterAbend())return "silvester";
  if(m>=22*60+30||m<6*60)return "nacht";
  const im=(re,abGanz=0)=>(L.zeitleiste||[]).some(x=>x.kal&&re.test(String(x.b||""))&&(x.kal.ganz?m>=abGanz:x.kal.a-jetzt<3*3600e3));
  if(im(KINO,16*60))return "kino";
  if(im(FEIER))return "feier";
  if(im(MUSIK,16*60))return "musik";
  const c=wxJetzt(), code=c?+c.weather_code:NaN;   // nur frisch, wie bei Katzinger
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
    // 3. klein in der Kopfzeile von „Heute“, hinter Datum und Hinweis (Nacht und Silvester bleiben, sonst mit Herz)
    const kopf=hb.querySelector(".h-kopf");
    if(kopf){const rk=R(kopf);S.push({id:"frei-kopf-"+sz,gr:[32],frei:[hb],bau:h=>paar(h,sz==="nacht"||sz==="silvester"?sz:"herz",false),pl:h=>reihe(textEnde(kopf)+46,r.right-50,rk.bottom+1-18*h/118,14)});}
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
// Wetter von jetzt (wie neben der Uhr), nur frisch: höchstens 30 min alt – älter steht dort „Stand …“ (wxJetztZeigen in app/wetter.js)
function wxJetzt(){
  if(typeof wxRoh==="undefined"||!wxRoh||!wxRoh.c||typeof wxOk==="undefined"||!(Date.now()-wxOk<=30*60000))return null;
  return wxRoh.c;
}
// Regen in Kürze: Beginn laut Übersicht (Hinweis „Regen ab …“ bzw. „Regen beginnt“ unter „Heute“ – Radar oder Stundenwerte) in
// höchstens 30 min (nicht schon über 15 min vorbei), und es regnet noch nicht (Radar über Aubing, Menge von jetzt)
function regenBald(L,c){
  const jetzt=Date.now(), pr=$("#pill-rain"), T=[];
  if(da(pr)&&Number.isFinite(pr._rg?.t))T.push(pr._rg.t);
  for(const x of L&&Array.isArray(L.zeitleiste)?L.zeitleiste:[])if(x&&x.regen&&Number.isFinite(x.t))T.push(x.t);
  if(!T.some(t=>t-jetzt<=30*60e3&&t>jetzt-15*60e3))return false;
  let r;try{r=typeof radarRegen==="function"?radarRegen(jetzt):null;}catch{r=null;}
  return !(r&&r.jetzt)&&!((+c.precipitation||0)>0);
}
// Notiz: der ruhige Zettel zeigt eine Notiz, die vor höchstens 2 h gelesen wurde (eigene, die noch „wartet“, haben kein „gelesen“)
function notizFrisch(z){
  const id=z.querySelector("[data-id]")?.dataset.id, l=typeof nzListe!=="undefined"&&Array.isArray(nzListe)?nzListe:[], n=l.find(x=>x&&x.id===id);
  return !!n&&Number.isFinite(n.gelesen)&&Date.now()-n.gelesen<=2*3600e3;
}
// Losfahren: von 20 min vor bis 5 min nach der Zeit · Feierabend: 2 h ab der Heimkehr
const LOS_VOR=20*60e3, LOS_NACH=5*60e3, FEIERABEND=2*3600e3;
// Erster Schnee: es schneit jetzt, und heute ist der erste Schneetag seit mehr als einer Woche. Gemerkt nur auf diesem Gerät:
// kzSchnee {ab: erster Tag dieser Schneezeit, zuletzt: letzter Schneetag}
function ersterSchnee(code){
  if(!(code>=71&&code<=77||code===85||code===86))return false;
  const t=bTag(Date.now()), alt=store.get("kzSchnee",null), tage=alt&&typeof alt.zuletzt==="string"?(Date.parse(t)-Date.parse(alt.zuletzt))/864e5:NaN;
  const neu=tage>=0&&tage<=7?{ab:alt.ab,zuletzt:t}:{ab:t,zuletzt:t};
  if(!alt||alt.ab!==neu.ab||alt.zuletzt!==neu.zuletzt)store.set("kzSchnee",neu);
  return neu.ab===t;
}
// neu – fällige Haushaltsaufgaben, wie „Heute“ sie zählt (app/lage.js lageBerechnen: je fällige Aufgabe eine Zeile, höchstens HH_ZL, dazu
// „+N weitere im Haushalt“)
function aufgabenFaellig(L){
  let n=0;
  for(const x of L&&Array.isArray(L.zeitleiste)?L.zeitleiste:[]){if(!x)continue;
    if(x.hh)n++;else{const m=/^\+(\d+) weitere im Haushalt$/.exec(String(x.b||""));if(m)n+=+m[1];}}
  return n;
}
// Kästen der rechten Spalte mit einer Oberkante, auf der er sitzen oder über die er linsen kann – von oben nach unten (gleiche Höhe:
// der rechte zuerst), nur unterhalb von „ab“, höchstens n
const KANTE=".pill,.nz-zettel,.wx-hinweis,.gast-wlan,.pk,.zr,.sa-k,.zh-f,.zh";
function kanten(ab,n=6){
  const re=$(".s-start>.rechts");if(!re)return [];
  return [...re.querySelectorAll(KANTE)].filter(e=>da(e)).map(e=>[e,R(e)]).filter(([,r])=>r.top>=ab-1).sort((a,b)=>a[1].top-b[1].top||b[1].right-a[1].right).slice(0,n).map(([e])=>e);
}
function katzingerStellen(L,paarDa){
  const S=[], hb=$("#heute"), rh=da(hb)?R(hb):null;
  const aufHeute=(id,st,gr,o={})=>{if(rh)S.push({id,gr,frei:[hb],bau:h=>gruppe([teil("sitz",0,0,{h,st,fuell:true,...o})]),pl:h=>reihe(rh.right-90*h/84,rh.left+90*h/84,rh.top+1,20)});};
  // auf der Oberkante eines Kastens, von rechts nach links: der Anker bleibt li bzw. re Einheiten (s = h/118) von dessen Rändern;
  // wirt: die Pfoten liegen auf dem Kasten (Farbschicht der Ausschnitte)
  const aufKante=(id,el,gr,bau,li,re,o={})=>{if(!da(el))return;const r=R(el);
    S.push({id,gr,frei:[el],wirt:o.wirt?el:null,bau,pl:h=>reihe(r.right-re*h/118,r.left+li*h/118,r.top+1,o.schritt||12)});};
  // rechts neben einem Hinweis, Unterkante der Figur (unten Einheiten unter dem Anker) auf Höhe seiner Unterkante; li: linker Rand
  // der Figur, re: rechter Rand (Einheiten vom Anker)
  const neben=(id,el,gr,bau,li,re,unten)=>{if(!da(el))return;const r=R(el), rr=R(el.closest(".rechts")||el);
    S.push({id,gr,frei:[],bau,pl:h=>reihe(r.right+6+li*h/118,rr.right-4-re*h/118,r.bottom-unten*h/118,8)});};
  // Ausweichstellen in einem Kasten (steht „Heute“ ganz oben – abends mit PIN –, ist über ihm kein Platz), rechts beginnend, höchstens
  // bis zur Mitte; Platz nach den gemessenen Rechtecken K (rechter Rand, tiefster Punkt). bau(h,{fuell:false}): ohne Ausschnitte des
  // Himmels – mitten in der Karte wären sie ein dunkles Loch; art trennt die Figur von der gleichnamigen auf der Kante (MASS, setze)
  const rand=(K,f)=>K.length?Math.max(...K.map(f)):NaN;   // nichts gemessen: NaN – reihe() liefert dann keinen Platz
  const rechtsIn=(r,K,y)=>reihe(r.right-10-rand(K,k=>k.r),r.left+r.width*.45,y,20);
  //   innen: sitzt unten im Kasten, ganz darin (auch der Schwanz) – tiefster Punkt 5 px über seinem Rand
  const innen=(id,el,gr,bau)=>{if(!da(el))return;const r=R(el);
    S.push({id,art:"innen",gr,frei:[el],innen:el,zu:true,wirt:el,bau:h=>bau(h,{fuell:false}),pl:(h,K)=>rechtsIn(r,K,r.bottom-5-rand(K,k=>k.b))});};
  //   vonUnten: wer über eine Kante linst, linst von unten über den unteren Rand in den Kasten (Pfoten auf dem Rand)
  const vonUnten=(id,el,gr,bau)=>{if(!da(el))return;const r=R(el);
    S.push({id,art:"unten",gr,frei:[el],innen:el,wirt:el,bau:h=>bau(h,{fuell:false}),pl:(h,K)=>rechtsIn(r,K,r.bottom-1)});};
  //   unter (neu): steht frei unter einem Kasten (rechte Spalte, wo sonst nichts steht – wie Robby saugt), sein oberster Punkt 6 px
  //   unter dessen Rand, rechts beginnend, zwischen den Rändern von „quer“ (sonst des Kastens); ohne Ausschnitte des Himmels (keine
  //   Kante zu verdecken)
  const unter=(id,el,gr,bau,quer=el)=>{if(!da(el)||!quer)return;const r=R(quer), y=R(el).bottom;
    S.push({id,art:"unter",gr,frei:[],bau:h=>bau(h,{fuell:false}),pl:(h,K)=>reihe(r.right-6-rand(K,k=>k.r),r.left+6+rand(K,k=>-k.l),y+6+rand(K,k=>-k.t),16)});};
  // eben hier getippt (kzTat): Futter eingetragen – frisst auf dem Futter-Knopf · Aufgabe abgehakt – hebt die Pfote, auf bzw. in „Heute“,
  // sonst frei unter dem untersten Kasten der rechten Spalte (wie die Aufgaben)
  const tut=tat&&Date.now()<tat.bis?tat.art:"", unterster=()=>kanten(0,99).sort((a,b)=>R(b).bottom-R(a).bottom)[0];
  if(tut==="futter"){const fu=$('#zuhause-pet .pk[data-art="futter"]'), kl=$('#zuhause-pet .pk[data-art="klo"]');
    if(da(fu)){const r=R(fu);S.push({id:"frisst",tut:fressen,gr:[44,36,30],frei:[fu,kl],bau:h=>gruppe([teil("friss",0,0,{h,st:"frisst",fuell:true,kl:false})]),pl:h=>reihe(r.right-18*h/44,r.left+50*h/44,r.top+1,8)});}}
  if(tut==="aufgabe"&&rh){const bau=(h,x)=>gruppe([teil("sitz",0,0,{h,st:"gut",fuell:true,...x})]);
    aufKante("erledigt",hb,[70,56,44],bau,60,100,{schritt:20});innen("erledigt",hb,[56,44,36],bau);
    const un=unterster();if(un)unter("erledigt",un,[56,46,36],bau,$(".s-start>.rechts"));
    for(const s of S)if(s.id==="erledigt")s.tut=pfoteHeben;}
  // Fenster offen: linst über den Hinweis – unter Uhr und Wetter ist dafür meist kein Platz –, über die nächste Kante darunter, sonst
  // über „Heute“, zuletzt von unten in „Heute“
  const pf=$("#pill-fenster");
  if(da(pf)){const gr=[62,50,40,32], figur=bl=>(h,x)=>gruppe([teil("guck",0,0,{h,st:"friert",bl:[0,bl],pfoten:true,...x})]), bau=figur(-1);   // schaut zum Hinweis
    aufKante("fenster",pf,gr,figur(1),95,110,{wirt:true});for(const el of kanten(R(pf).bottom,4))aufKante("fenster",el,gr,bau,95,110,{wirt:true});
    if(rh){aufKante("fenster",hb,gr,bau,95,110,{wirt:true,schritt:20});vonUnten("fenster",hb,gr.slice(1),bau);}}
  // Losfahren (nur mit PIN): mit Dienstmütze und Tasche auf „Heute“, von links gesucht (nah am Countdown), sonst unten rechts darin
  const lz=typeof besuch!=="undefined"&&besuch?null:L&&L.kz, bisLos=Number.isFinite(lz?.los)?lz.los-Date.now():NaN;
  if(rh&&bisLos<=LOS_VOR&&bisLos>=-LOS_NACH){const bau=(h,x)=>gruppe([teil("sitz",0,0,{h,st:"los",bl:[-1,-1],fuell:true,...x})]);
    S.push({id:"los",gr:[84,66,52],frei:[hb],bau,pl:h=>reihe(rh.left+70*h/84,rh.right-110*h/84,rh.top+1,20)});
    innen("los",hb,[56,44,36],bau);}
  // S4 verspätet: auf der Kante von „Heute“ rechts neben der Leiste mit den Abfahrten, sonst unten rechts darin (tagsüber ab +5 min: L.s4z.kz)
  const az=$("#fokus-kacheln .abf-z"), ks=L&&Array.isArray(L.kacheln)?L.kacheln:[];
  if(rh&&da(az)&&(L?.s4z?L.s4z.kz:ks.some(x=>x&&x.f&&(x.f.aus||x.f.kurz||x.f.sp>=3)))){
    const ende=R(az).right, bau=(h,x)=>gruppe([teil("sitz",0,0,{h,st:"genervt",bl:[-1,0],fuell:true,...x})]);
    S.push({id:"spaet",gr:[84,66,52],frei:[hb],bau,pl:h=>reihe(Math.max(rh.left+70*h/84,ende+24+62*h/84),rh.right-90*h/84,rh.top+1,20)});
    innen("spaet",hb,[56,44,36],bau);}
  // neu – Störung: rotes Unwetterband (steht nur bei einer amtlichen Unwetterwarnung auf der Übersicht, bis sie quittiert ist; orange steht als Hinweis unter
  // der Uhr) oder S4 gestört im Fokus (rotes „… gestört“, app/lage.js s4Stoerung): steht mit blauer Rundumleuchte daneben. Band und Fokus
  // stehen oben in der Mitte, über dem Band ist kein Platz – auf der Oberkante von „Heute“, von links gesucht (gleich rechts neben
  // Kacheln bzw. Abfahrten, so nah am Fokus wie möglich), sonst unten rechts in „Heute“
  const wb=$("#warnung"), fl=$("#fokus .lab.rot");
  if(rh&&(da(wb)&&wb.classList.contains("rot")||da(fl)&&/gestört/i.test(fl.textContent))){const bau=(h,x)=>gruppe([teil("sitz",0,0,{h,st:"stoerung",bl:[-1,0],fuell:true,...x})]);
    S.push({id:"stoerung",gr:[84,66,52],frei:[hb],bau,pl:h=>reihe(rh.left+70*h/84,rh.right-100*h/84,rh.top+1,20)});
    innen("stoerung",hb,[56,44,36],bau);}
  // Futter fällig: mit leerem Napf auf dem Futter-Knopf
  const pk=a=>$(`#zuhause-pet .pk[data-art="${a}"]`), fu=pk("futter"), kl=pk("klo"), faellig=b=>da(b)&&(b.classList.contains("due")||b.classList.contains("alt"));
  if(faellig(fu)){const r=R(fu);
    S.push({id:"futter",gr:[44,36],frei:[fu,kl],bau:h=>gruppe([teil("sitz",0,0,{h,st:"hunger",fuell:true,kl:false})]),pl:h=>reihe(r.right-18*h/44,r.left+50*h/44,r.top+1,12)});}
  // Klo fällig: sitzt auf dem Klo-Knopf und hält sich die Nase zu (Schaufel links, Duft rechts)
  if(faellig(kl)){const r=R(kl);
    S.push({id:"klo",gr:[44,36],frei:[kl,fu],bau:h=>gruppe([teil("sitz",0,0,{h,st:"klo",fuell:true,kl:false})]),pl:h=>reihe(r.right-18*h/44,r.left+50*h/44,r.top+1,12)});}
  // Notiz (vor höchstens 2 h gelesen): lugt mit einem Blatt über den Zettel – unter Uhr und Wetter ist dafür meist kein Platz –,
  // über die nächste Kante darunter, sonst über „Heute“, zuletzt von unten in „Heute“ (Pfoten fest gefüllt: kein Ausschnitt)
  const nz=$("#nz-zettel");
  if(da(nz)&&notizFrisch(nz)){const bau=(h,x)=>gruppe([teil("zeig",0,0,{h,st:"notiz",bl:[1,-1],...x})]);
    for(const el of [nz,...kanten(R(nz).bottom,4)])aufKante("notiz",el,[50,40,32],bau,50,110);
    if(rh){aufKante("notiz",hb,[50,40,32],bau,50,110,{schritt:20});vonUnten("notiz",hb,[50,40,32],bau);}}
  // Besuchsmodus: winkt
  if(typeof besuch!=="undefined"&&besuch){
    if(da(kl)){const r=R(kl);S.push({id:"besuch",gr:[62,48],frei:[kl,fu],bau:h=>gruppe([teil("sitz",0,0,{h,st:"besuch",fuell:true,kl:false})]),pl:h=>reihe(r.right-44*h/62,r.left+40*h/62,r.top+1,12)});}
    aufHeute("besuch-h","besuch",[74,58]);}
  // neu – Robby-Fehler (Band „Saugroboter: …“ oder Karte „Robby · Fehler“, beide nur mit frischem Stand): kratzt sich ratlos am Kopf –
  // auf der Oberkante der Karte; darüber stehen meist Futter/Klo bzw. die Räume (gemessen: 6 px Luft), dann frei unter der Karte, sonst
  // auf „Heute“, zuletzt unten darin
  const sb=$("#sa-band"), sk=$("#zuhause-s .sa-k");
  if(da(sb)||da(sk)&&sk.classList.contains("err")){const bau=(h,x)=>gruppe([teil("sitz",0,0,{h,st:"ratlos",bl:[1,-1],fuell:true,...x})]);
    if(da(sk)){aufKante("robbyfehler",sk,[56,46,36],bau,54,116);unter("robbyfehler",sk,[56,46,36],bau);}
    if(rh){aufKante("robbyfehler",hb,[70,56,44],bau,110,132,{schritt:20});innen("robbyfehler",hb,[56,44,36],bau);}}
  // Robby saugt: fährt unter der Karte hin und her, sonst unten in der Mitte
  const rk=$("#zuhause-s .sa-k.lauf");
  if(da(rk)){const r=R(rk), mi=$(".s-start>.mitte"), fahr=(id,l,rr,unten)=>S.push({id,gr:[58,46],frei:[],weit:h=>Math.max(0,rr-l-208*h/118),
      bau:h=>{const g=gruppe([teil("robby",0,0,{h})],"fahrt"), w=Math.max(0,rr-l-208*h/118);g.style.setProperty("--weg",w.toFixed(0)+"px");g.style.setProperty("--dauer",Math.max(6,w/11).toFixed(1)+"s");return g;},
      pl:h=>[[l+104*h/118,unten(h)]]});
    fahr("robby",r.left,r.right,h=>r.bottom+8+148*h/118);
    if(da(mi)){const m=R(mi);fahr("robby-m",m.left+26,m.right-26,()=>Math.min(m.bottom,innerHeight)-12);}}
  // Wetter (nur frisch): auf der Oberkante des nächsten Kastens unter dem Wetter (rechte Spalte), sonst auf „Heute“, zuletzt in
  // „Heute“ (unten rechts bzw. – wer über eine Kante linst – von unten über dessen Rand)
  const c=wxJetzt(), wj=$("#wx-jetzt"), unterWx=c?kanten(da(wj)?R(wj).bottom:0):[];
  const wetter=(id,gr,bau,li,re,o={})=>{for(const el of unterWx)aufKante(id,el,gr,bau,li,re,o);
    if(rh){aufKante(id,hb,gr,bau,li,re,{...o,schritt:20});(o.linst?vonUnten:innen)(id,hb,gr,bau);}};
  const code=c?+c.weather_code:NaN, temp=c?+c.temperature_2m:NaN, boe=c?+c.wind_gusts_10m:NaN;
  // Gewitter (Wettercode 95–99): versteckt sich hinter der Kante, nur Ohren und große Augen, Blitz
  if(code>=95&&code<=99)wetter("gewitter",[56,44,36],(h,x)=>gruppe([teil("versteck",0,0,{h,st:"gewitter",bl:[1,0],pfoten:true,...x})]),60,105,{wirt:true,linst:true});
  // Wetterhinweis (Glätte, amtliche Warnung): hängt daran
  const wh=$("#wx-hinweis");
  if(da(wh)){const r=R(wh);S.push({id:"hinweis",gr:[44,36],frei:[wh],wirt:wh,bau:h=>gruppe([teil("haeng",0,0,{h,st:"bang",bl:[0,-1],pfoten:true,kl:false})]),pl:h=>reihe(r.right-64*h/44,r.left+60*h/44,r.bottom-1)});}
  // Sturm (Böen ab 60 km/h): hält sich an der Kante fest, Körper, Ohren und Schwanz wehen
  if(boe>=60)wetter("sturm",[56,44,36],(h,x)=>gruppe([teil("sturm",0,0,{h,st:"sturm",fuell:true,pfoten:true,...x})]),60,60,{wirt:true});
  // Erster Schnee: fängt eine Flocke
  if(ersterSchnee(code))wetter("schnee",[62,50,40],(h,x)=>gruppe([teil("sitz",0,0,{h,st:"schnee",bl:[0,-1],fuell:true,...x})]),54,152);
  // Regen in Kürze: streckt die Pfote aus, Schirm noch zu – neben dem Hinweis „Regen ab …“ bzw. auf der nächsten Kante darunter,
  // sonst auf „Heute“ (dort steht dann „Regen beginnt“), zuletzt unten in „Heute“
  if(c&&regenBald(L,c)){const pr=$("#pill-rain"), bau=(h,x)=>gruppe([teil("sitz",0,0,{h,st:"regenbald",bl:[1,-1],fuell:true,...x})]);
    if(da(pr)){neben("regen",pr,[50,44,36],bau,90,96,18);for(const el of kanten(R(pr).bottom,2))aufKante("regen",el,[50,44,36],bau,54,96);}
    if(rh){aufKante("regen",hb,[50,44,36],bau,54,96,{schritt:20});innen("regen",hb,[50,44,36],bau);}}
  // Selbsttest rot bzw. Datenstand: linst mit der Lupe – über die nächste Kante unter dem Hinweis, sonst über „Heute“; erst wenn
  // beides nicht geht, neben dem Hinweis (Pfoten auf Höhe seiner Unterkante – dort fehlt die Kante, über die er linst), zuletzt von
  // unten in „Heute“
  const ps=$("#pill-selbst"), pd=$("#pill-daten"), rot=[pd,ps].filter(e=>da(e)&&(e===pd||e.classList.contains("bad")));
  if(rot.length){const bau=(h,x)=>gruppe([teil("lupe",0,0,{h,st:"lupe",pfoten:true,...x})]);
    for(const p of rot)for(const el of kanten(R(p).bottom,2))aufKante("lupe",el,[50,44,36],bau,50,80,{wirt:true});
    if(rh)aufKante("lupe",hb,[50,44,36],bau,50,80,{wirt:true,schritt:20});
    for(const p of rot)neben("lupe",p,[50,44,36],bau,48,80,15);
    if(rh)vonUnten("lupe",hb,[50,44,36],bau);}
  // neu – viele Aufgaben (mindestens 3 fällig, wie „Heute“ sie zählt): sitzt mit Staubwedel auf „Heute“ (dort stehen sie), sonst darin;
  // abends mit PIN steht „Heute“ oben und ist mit den Aufgaben (rechts die Haken) voll – dann frei unter dem untersten Kasten der
  // rechten Spalte (Aufgaben kommen vom Lichtdienst, Futter und Klo stehen also immer da)
  if(rh&&aufgabenFaellig(L)>=3){const bau=(h,x)=>gruppe([teil("sitz",0,0,{h,st:"wedel",bl:[1,0],fuell:true,...x})]);
    aufKante("aufgaben",hb,[70,56,44],bau,110,140,{schritt:20});innen("aufgaben",hb,[56,44,36],bau);
    const un=unterster();if(un)unter("aufgaben",un,[56,46,36],bau,$(".s-start>.rechts"));}
  // Hitze (ab 30°): liegt platt mit Eis am Stiel · Frost (ab −5°): Schal und Ohrenschützer (statt Kopfschmuck)
  if(temp>=30)wetter("hitze",[62,50,40],(h,x)=>gruppe([teil("platt",0,0,{h,st:"hitze",fuell:true,...x})]),112,104);
  else if(temp<=-5)wetter("frost",[56,44,36],(h,x)=>gruppe([teil("sitz",0,0,{h,st:"frost",fuell:true,...x})]),54,54);
  // Pollen (heute starke Belastung einer Art – öffentliche Daten, die die Seite für „Wetter“ ohnehin lädt): niest
  let pol;try{pol=!!c&&typeof pollenText==="function"&&!!pollenText()?.hoch;}catch{pol=false;}
  if(pol)wetter("pollen",[56,44,36],(h,x)=>gruppe([teil("sitz",0,0,{h,st:"pollen",fuell:true,kl:false,...x})]),54,54);
  if(paarDa)return S;   // gemeinsamer freier Tag: Katzinger kommt nur, wenn etwas los ist
  // Ruhe – Silvester abends: sitzt mit Hütchen und Wunderkerze auf „Heute“ · 6.12.: sitzt im Nikolausstiefel auf „Heute“ – steht
  // „Heute“ ganz oben (Silvester gibt es nur abends, da meist mit PIN), unten rechts darin
  if(silvesterAbend()){aufHeute("silvester","silvester",[70,56,44]);if(rh)innen("silvester",hb,[56,44,36],(h,x)=>gruppe([teil("sitz",0,0,{h,st:"silvester",...x})]));}
  else if(nikolaus()&&rh){const bau=(h,x)=>gruppe([teil("stiefel",0,0,{h,st:"froh",fuell:true,...x})]);
    S.push({id:"nikolaus",gr:[56,48,40],frei:[hb],bau,pl:h=>reihe(rh.right-64*h/118,rh.left+130*h/118,rh.top+1,20)});innen("nikolaus",hb,[48,40,34],bau);}
  // Feierabend (nur mit PIN): auf dem Rücken auf „Heute“, sonst darin bzw. frei unter dem untersten Kasten der rechten Spalte
  if(rh&&Number.isFinite(lz?.feier)&&Date.now()>=lz.feier&&Date.now()<lz.feier+FEIERABEND){const bau=h=>gruppe([teil("ruecken",0,0,{h,st:"feierabend",kl:false})]);
    aufKante("feierabend",hb,[84,70,56],bau,130,160,{schritt:20});innen("feierabend",hb,[70,56,46],bau);
    const un=unterster();if(un)unter("feierabend",un,[70,56,46],bau,$(".s-start>.rechts"));}
  // sonst (und wenn dort kein Platz ist): eingerollt im wärmsten Raum (zwischen Name und Temperatur), sonst sitzt er auf „Heute“
  const zr=$("#zuhause-r"), ist={};
  for(const x of typeof heatData!=="undefined"&&heatData?heatData.raeume:[])ist[String(x.id)]=+x.ist;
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
let lage=null, bald=0, ebene=null, heuteDeko=null, tat=null;   // tat: {art, bis} – eben hier getippt (kzTat)
function schicht(sec){
  if(!ebene||!ebene.isConnected){ebene=document.createElement("div");ebene.id="kz";ebene.setAttribute("aria-hidden","true");sec.append(ebene);}
  return ebene;
}
// Rückt sein Kasten weiter (z. B. Warnung quittiert: „Heute“ rutscht hoch), geht er beim Wegmalen mit – sonst hinge er so lange in der
// Luft; ist der Kasten ganz weg, blendet er nur aus (false)
function mitgehen(e){
  const k=e._halt;if(!k)return true;if(!da(k))return false;
  const dy=R(k)[e._rand]-e._lage;if(Math.abs(dy)>1){e.style.top=(parseFloat(e.style.top)+dy).toFixed(1)+"px";ausrichten(e);}
  return true;
}
// geht: malt sich rückwärts weg (.malt); schnell – andere Seite, Nacht, Besuch, abgemeldet, noch im Auftritt, weniger Bewegung – blendet nur aus
function weg(z,schnell=false){
  if(!z.el)return;const e=z.el;z.el=null;z.sig="";
  const malt=mitgehen(e)&&!schnell&&!RUHIG.matches&&performance.now()-e._seit>1800;
  e.classList.remove("auf");e.classList.add("ab");if(malt)e.classList.add("malt");
  setTimeout(()=>e.remove(),malt?1750:450);
}
// erste Stelle, an der die Figur passt (MASS: gemessene Rechtecke je Stelle, Art – Kante, innen, von unten –, Größe und Kopfschmuck;
// pl bekommt sie mit) · innen: nicht über den Kasten hinaus (zu: auch nicht unten)
function waehle(stellen,H,G,E){
  for(const st of stellen)for(const h of st.gr){
    const key=st.id+"|"+(st.art||"")+"|"+h+"|"+(heuteDeko||"");let m=MASS[key], el=null;
    if(!m){el=st.bau(h);el.classList.add("mess");E.append(el);ausschnitte(el);m=MASS[key]={K:messen(el)};el.remove();el.classList.remove("mess");}
    const weit=st.weit?st.weit(h):0;
    let g=G;if(st.innen){const b=R(st.innen);g={l:Math.max(G.l,b.left+6),t:Math.max(G.t,b.top+6),r:Math.min(G.r,b.right-6),b:st.zu?Math.min(G.b,b.bottom-1):G.b};}
    for(const [x,y] of st.pl(h,m.K))if(passt(m.K,x,y,H,g,st.frei||[],weit))return {st,h,key,x,y,el,K:m.K,weit};
  }
  return null;
}
function setze(z,w,E){
  const gast=typeof besuch!=="undefined"&&besuch;   // Besuch: Privates (Losfahren, Feierabend, die zwei Katzen) sofort weg
  if(!w){weg(z,gast);return;}
  const o=R(E), sig=w.key+"|"+(w.st.weit?w.weit.toFixed(0):"");
  if(z.sig!==sig||!z.el||!z.el.isConnected){
    // vom Warten vor dem leeren Napf direkt zum Fressen: ohne neuen Auftritt
    const gleich=w.st.id==="frisst"&&z.el?.dataset.stelle==="futter";if(gleich){z.el.remove();z.el=null;}
    weg(z,gast);let el=w.el;if(!el){el=w.st.bau(w.h);E.append(el);ausschnitte(el);}else E.append(el);
    if(!gleich)el.classList.add("auf");el._seit=performance.now()-(gleich?1800:0);el.dataset.stelle=w.st.id;z.el=el;z.sig=sig;z.geste=Date.now()+zufall(...GESTE_ALLE(w.st.id));
    if(w.st.tut)w.st.tut(el,gleich?.2:1.8).catch(()=>{}).then(()=>{if(z.el===el){tat=null;window.kzBald();}});}
  z.x=w.x;z.y=w.y;z.K=w.K;z.tut=w.st.tut?tat:null;
  z.el._st=w.st;z.el._wirt=w.st.wirt||null;   // dieselbe Figur kann an einem anderen Kasten sitzen (gleiche Stelle, anderer Platz)
  const k=z.el._halt=w.st.innen||w.st.frei?.[0]||null;   // Kasten, in oder auf dem er sitzt, und dessen nähere Kante (mitgehen)
  if(k){const r=R(k);z.el._rand=Math.abs(w.y-r.top)<=Math.abs(w.y-r.bottom)?"top":"bottom";z.el._lage=r[z.el._rand];}
  z.el.style.left=(w.x-o.left).toFixed(1)+"px";z.el.style.top=(w.y-o.top).toFixed(1)+"px";
  ausrichten(z.el);
}
/* ----- Bewegung: kleine Abläufe, von Hand angestoßen (ein Bild je Schritt nur, solange sie laufen) ----- */
const RUHIG=matchMedia("(prefers-reduced-motion:reduce)"), zufall=(a,b)=>a+Math.random()*(b-a), pause=s=>new Promise(r=>setTimeout(r,s*1000));
// f(weich 0…1, gerade 0…1) über s Sekunden; bricht ab (wirft), sobald die Figur geht
const lauf=(el,s,f)=>new Promise((ok,nein)=>{const t0=performance.now(), g=()=>{if(!el.isConnected||el.classList.contains("ab"))return nein(new Error("weg"));
  const u=Math.min(1,(performance.now()-t0)/s/1000);f(u*u*(3-2*u),u);u<1?requestAnimationFrame(g):ok();};g();});
const hin=u=>Math.sin(u*Math.PI);   // hin und zurück
// frisst: Körper samt Ausschnitt des Himmels zum Napf neigen (u 0…1, w: kaut)
function neigen(g,u,w=0){
  for(const d of g.children){const f=d._f, l=d.querySelector(".leib");if(!l)continue;
    l.setAttribute("transform",`translate(${(-20*u).toFixed(2)} ${w.toFixed(2)}) rotate(${(-21*u).toFixed(2)} 100 124)`);
    for(const k of d.querySelectorAll(':scope>.kzf[data-art="k"]')){k.style.transformOrigin=`${((100-f.vx)*f.s).toFixed(1)}px ${((124-f.vy)*f.s).toFixed(1)}px`;k.style.transform=`translate(${(-20*u*f.s).toFixed(2)}px,${(w*f.s).toFixed(2)}px) rotate(${(-21*u).toFixed(2)}deg)`;}}
}
async function fressen(el,nach){
  if(RUHIG.matches)return pause(4);
  const fu=el.querySelector(".futter"), kr=el.querySelector(".kruemel"), le=el.querySelector(".leckt"), voll=u=>fu.setAttribute("transform",`translate(0 ${(20*(1-u)).toFixed(1)})`);
  await pause(nach);await lauf(el,.4,u=>neigen(el,u));kr.setAttribute("opacity","1");
  for(let i=0;i<6;i++)await lauf(el,.34,(_,u)=>{neigen(el,1,hin(u)*4);voll(1-(i+u)/6);
    [...kr.children].forEach((k,j)=>k.setAttribute("transform",`translate(${(-32+(j-1)*(8+18*u)).toFixed(1)} ${(92-22*hin(u*.8)+18*u*u).toFixed(1)})`));});
  kr.setAttribute("opacity","0");await lauf(el,.4,u=>neigen(el,1-u));le.setAttribute("opacity","1");
  for(let i=0;i<2;i++)await lauf(el,.6,(_,u)=>le.setAttribute("transform",`translate(${(-11*Math.cos(u*Math.PI)).toFixed(1)} ${(-4*hin(u)).toFixed(1)})`));
  le.setAttribute("opacity","0");await pause(1.1);
}
async function pfoteHeben(el,nach){
  if(RUHIG.matches)return pause(4);
  const g=el.querySelector(".gib"), a=g.querySelector(".gib-a"), p=g.querySelector(".gib-p"), f=g.querySelector(".gib-f"), setz=(u,w)=>{const [d,t]=GIB(u,w);a.setAttribute("d",d);p.setAttribute("transform",t);f.setAttribute("opacity",u>.92?"1":"0");};
  g.setAttribute("opacity","0");setz(0);await pause(nach);g.setAttribute("opacity","1");
  await lauf(el,.28,u=>setz(u));for(let i=0;i<3;i++)await lauf(el,.4,(_,u)=>setz(1,Math.sin(u*2*Math.PI)*7));
  await pause(.8);await lauf(el,.3,u=>setz(1-u));g.setAttribute("opacity","0");await pause(.3);
}
/* Leben: ein Zeitgeber mit unregelmäßigem Abstand, solange eine Figur steht und die Seite zu sehen ist */
const GESTE_ALLE=id=>/^feierabend/.test(id)?[25e3,70e3]:[3*60e3,7*60e3];   // ms bis zur nächsten Geste
const BLICKE={los:["#fokus h1","#clock"],spaet:["#fokus-kacheln","#clock"],stoerung:["#warnung","#fokus h1"],futter:[[-1,.5]],regen:["#pill-rain","#wx-jetzt"],lupe:["#pill-daten","#pill-selbst"],fenster:["#pill-fenster"]};
let lebt=0;
const sichtbarJetzt=()=>!document.hidden&&!RUHIG.matches&&($("#night")?.hidden??true)&&(Z.k.el||Z.p.el);
function leben(){if(!lebt&&sichtbarJetzt())lebt=setTimeout(()=>{lebt=0;if(!sichtbarJetzt())return;try{regt();}catch(e){console.warn("Katzinger:",e&&e.message);}leben();},zufall(1500,5200));}
const steht=z=>!!z.el&&z.el.isConnected&&performance.now()-z.el._seit>1800;
function regt(){
  const F=[Z.k,Z.p].filter(steht);if(!F.length)return;
  for(const z of F)if(Date.now()>=z.geste){z.geste=Date.now()+zufall(...GESTE_ALLE(z.el.dataset.stelle));geste(z).catch(()=>{});return;}
  const A=F.flatMap(z=>[...z.el.querySelectorAll(".aug")]).filter(a=>a.querySelector("circle[fill]"));   // geschlossene und lachende Augen blinzeln nicht
  if(A.length)blinzeln(A[Math.floor(Math.random()*A.length)]);
  if(steht(Z.k)&&!tat&&Math.random()<.35)schauen(Z.k);
}
// kurz, doppelt oder langsam
function blinzeln(a){
  const zu=(ms,nach=0)=>a.animate([{transform:"scaleY(1)"},{transform:"scaleY(.1)"},{transform:"scaleY(1)"}],{duration:ms,delay:nach,easing:"ease-in-out"}), w=Math.random();
  if(w<.22){zu(140);zu(140,240);}else if(w<.42)zu(950);else zu(140);
}
// schaut kurz zu etwas hin (Pupillen und ein wenig das Gesicht), nach gut 2 s wieder wie gezeichnet
function schauen(z){
  const el=z.el, g=el.querySelector(".ges"), P=g?[...g.querySelectorAll(".aug circle[fill]")]:[];if(!P.length)return;
  const L=(BLICKE[el.dataset.stelle]||["#fokus h1","#clock","#zeitleiste"]).filter(q=>typeof q!=="string"||da($(q)));if(!L.length)return;
  let q=L[Math.floor(Math.random()*L.length)];
  if(typeof q==="string"){const a=R(g), b=R($(q)), x=(b.left+b.right-a.left-a.right)/2, y=(b.top+b.bottom-a.top-a.bottom)/2, l=Math.hypot(x,y)||1;q=[x/l,y/l];}
  const bl=el.firstElementChild._f?.bl||[0,0];
  for(const c of P)c.style.transform=`translate(${(q[0]*5-bl[0]*3).toFixed(1)}px,${(q[1]*4-bl[1]*3).toFixed(1)}px)`;
  if(!/klo|lupe/.test(el.dataset.stelle))g.style.transform=`translate(${(q[0]*3).toFixed(1)}px,${(q[1]*2).toFixed(1)}px)`;   // Pfote auf der Nase bzw. Glas vor dem Auge
  setTimeout(()=>{for(const c of [...P,g])c.style.transform="";},zufall(1800,2800));
}
// ist um die Figur noch so viel Platz (Einheiten der Zeichnung nach links und oben)?
function luft(z,links,oben){
  const sec=$(".s-start"), s=z.el.firstElementChild._f.s, st=z.el._st;if(!sec||!st)return false;
  return passt(z.K.map(k=>({...k,l:k.l-links*s,t:k.t-oben*s})),z.x,z.y,hindernisse(sec),{l:0,t:0,r:innerWidth,b:innerHeight},st.frei||[]);
}
// kleine Geste in Ruhe: Ohr zuckt; im Liegen auch gähnen oder eine Pfote strecken (art: nur zum Prüfen); auf dem Rücken strampeln
async function geste(z,art){
  const el=z.el, id=el.dataset.stelle, NS="http://www.w3.org/2000/svg", dazu=(e,html)=>{const g=document.createElementNS(NS,"g");g.innerHTML=html;e.append(g);return g;};
  if(id==="feierabend"){const b=el.querySelector(".bauch"), zn=el.querySelector(".zehen");
    return lauf(el,2.4,(_,u)=>{const [d,t]=ruecken([0,1,2,3].map(i=>Math.sin(u*Math.PI*6+i*1.7)*9*hin(u)));b.setAttribute("d",d);zn.setAttribute("d",t);});}
  const svg=el.querySelector("svg.p-lieg");
  if(!svg){   // Umriss mit Kopf: linkes Ohr
    const U=[...el.querySelectorAll(".koer")].filter(k=>k.getAttribute("d").includes(KOPF));if(!U.length)return;
    const k=U[Math.floor(Math.random()*U.length)], d=k.getAttribute("d");
    for(let i=0;i<3;i++)await lauf(el,.13,(_,u)=>{const e=hin(u);k.setAttribute("d",d.replace(KOPF,`l${(4-6*e).toFixed(1)}-${(32-6*e).toFixed(1)} ${(24+6*e).toFixed(1)} ${(16-6*e).toFixed(1)}q24-8 48 0l24-16 4 32`));});
    k.setAttribute("d",d);return;}
  const k=svg.querySelector(".koer"), in_=svg.querySelector(".innen"), w=art||["ohr","gaehnt","pfote"][Math.floor(Math.random()*3)];
  if(w==="gaehnt"&&luft(z,0,18)){
    const zz=svg.querySelector(".zzz"), auf=[svg.querySelector(".lider"),svg.querySelector(".nase"),svg.querySelector(".deko")].filter(Boolean), dk=auf.map(e=>e.getAttribute("transform")||"");
    const m=dazu(in_,'<path d="M52 89q10-5 20 0q2 15-10 15t-10-15z" fill="#7d2f46" stroke="currentColor"/><path d="M57 100q5-6 10 0q-2 3.5-5 3.5t-5-3.5z" fill="#ff9db5" stroke="none"/>');
    const setz=u=>{m.setAttribute("transform",`translate(62 77) scale(${(.2+.8*u).toFixed(2)} ${Math.max(.03,u).toFixed(2)}) translate(-62 -89)`);k.setAttribute("d",LIEG(.25*u,17*u));auf.forEach((e,i)=>e.setAttribute("transform",`translate(0 ${(-17*u).toFixed(1)}) ${dk[i]}`));};
    zz.style.visibility="hidden";await lauf(el,.7,setz);await pause(.8);await lauf(el,.45,u=>setz(1-u));
    m.remove();zz.removeAttribute("style");k.setAttribute("d",LIEG());auf.forEach((e,i)=>dk[i]?e.setAttribute("transform",dk[i]):e.removeAttribute("transform"));return "gaehnt";}
  if(w==="pfote"&&luft(z,34,0)){
    const g=dazu(svg.querySelector(".fig"),"<path/><path/>"), setz=u=>{const x=24-24*u;g.children[0].setAttribute("d",`M24 81H${x.toFixed(1)}a7.5 7.5 0 0 0 0 15H24`);g.children[1].setAttribute("d",u>.6?`M${(x-3).toFixed(1)} 86h5M${(x-3).toFixed(1)} 91h5`:"");g.setAttribute("opacity",Math.min(1,u*5).toFixed(2));};
    await lauf(el,.8,setz);await pause(.4);await lauf(el,.25,(_,u)=>setz(1+.12*hin(u)));await pause(.8);await lauf(el,.7,u=>setz(1-u));g.remove();return "pfote";}
  for(let i=0;i<3;i++)await lauf(el,.13,(_,u)=>k.setAttribute("d",LIEG(hin(u))));
  k.setAttribute("d",LIEG());return "ohr";
}
// Nachtanzeige: schläft auf der letzten Ziffer der Uhr (matt wie die Uhr, ohne Bewegung) · Silvesternacht (bis 1 Uhr): sitzt wach
// mit Wunderkerze mitten auf der letzten Ziffer · Vollmond (±1 Tag): der Mond steht über ihm (in der Silvesternacht zusätzlich)
function nachtFigur(an){
  const z=Z.n, uhr=$("#nt-clock"), nt=uhr?.parentElement;
  if(!an||!uhr||!nt){if(z.el){z.el.remove();z.el=null;z.sig="";}return;}
  const fs=parseFloat(getComputedStyle(uhr).fontSize)||160, r=R(uhr), o=R(nt), mond=vollmond();
  if(document.documentElement.classList.contains("fest"))return buehnenFigur(uhr,nt,fs,r,o);
  const sil=silvesterAbend(), art=sil?"silvester":mond?"vollmond":"schlaeft", h=Math.round((sil?.4:.49)*fs), sig="n|"+h+"|"+art+"|"+mond;
  if(z.sig!==sig||!z.el||!z.el.isConnected){z.el?.remove();z.el=nachtGruppe(h,art,sil&&mond);z.el.dataset.stelle="nacht-"+art+(sil&&mond?"-mond":"");nt.append(z.el);z.sig=sig;}
  let x=r.right-o.left-.325*fs, y=r.top-o.top+.169*fs;
  if(sil){const t=uhr.firstChild;if(t&&t.nodeType===3&&t.length){const g=document.createRange();g.setStart(t,t.length-1);g.setEnd(t,t.length);const b=g.getBoundingClientRect();x=(b.left+b.right)/2-o.left;}
    y-=18*h/118;}   // Saum auf der Ziffer
  z.el.style.left=x.toFixed(1)+"px";z.el.style.top=y.toFixed(1)+"px";
}
// Silvesterbühne (app/silvester.js): rechts neben der Uhr auf ihrer Grundlinie, in den Farben der Übersicht – bis 1 Uhr mit Wunderkerze, danach schläft er
function buehnenFigur(uhr,nt,fs,r,o){
  const z=Z.n, std=+(turmUhren.vor||fmtT(Date.now())).slice(0,2), wach=std>=12||std<1, h=Math.round((wach?.84:.62)*fs), sig="b|"+h+"|"+wach;
  if(z.sig!==sig||!z.el||!z.el.isConnected){z.el?.remove();z.el=gruppe([wach?teil("sitz",0,0,{h,st:"silvester"}):teil("lieg",0,0,{h})]);z.el.dataset.stelle="buehne-"+(wach?"silvester":"schlaeft");nt.append(z.el);z.sig=sig;}
  const t=document.createRange();t.selectNodeContents(uhr);
  z.el.style.left=(t.getBoundingClientRect().right-o.left+(wach?.62:.8)*fs).toFixed(1)+"px";z.el.style.top=(r.top-o.top+.862*fs-(wach?18*h/118:0)).toFixed(1)+"px";
}
function zeigen(){
  bald=0;const t0=performance.now();
  try{
    const sec=$(".s-start"), nt=$("#night"), nacht=!!nt&&!nt.hidden;
    nachtFigur(nacht);
    if(!sec||sec.hidden||nacht||typeof abgemeldet!=="undefined"&&abgemeldet||!matchMedia("(min-width:700px)").matches){weg(Z.p,true);weg(Z.k,true);return;}
    let L=lage;if(!L)try{L=lage=lageJetzt();}catch{}
    try{heuteDeko=dekoHeute(L);}catch{heuteDeko=null;}
    const E=schicht(sec), s=R(sec), G={l:s.left+2,t:Math.max(0,s.top)+2,r:Math.min(s.right,innerWidth)-2,b:Math.min(s.bottom,innerHeight)-2};
    const H=hindernisse(sec);
    const p=waehle(paarStellen(L),H,G,E);setze(Z.p,p,E);
    if(p)for(const k of p.K)H.push({l:p.x+k.l,t:p.y+k.t,r:p.x+k.r,b:p.y+k.b,el:null});   // Katzinger setzt sich nicht auf die zwei
    // die kurze Reaktion auf einen Tipp läuft an ihrem Platz zu Ende
    if(tat&&Z.k.tut===tat&&Z.k.el&&Z.k.el.isConnected)ausrichten(Z.k.el);
    else setze(Z.k,waehle(katzingerStellen(L,!!p&&!!L.werwo.tage[0].frei),H,G,E),E);
    leben();
  }catch(e){console.warn("Katzinger:",e&&e.message);}
  window.kzBald.ms=performance.now()-t0;   // Dauer des Durchlaufs, zum Nachsehen
}
// nach jedem Zeichnen der Übersicht (app/uebersicht.js übergibt die Lage), bei neuer Größe und wenn ein Kasten wächst oder schrumpft
window.kzBald=L=>{if(L)lage=L;if(!bald)bald=requestAnimationFrame(zeigen);};
window.kzBald.geste=art=>steht(Z.k)?geste(Z.k,art).catch(()=>null):null;window.kzBald.schauen=()=>{if(steht(Z.k))schauen(Z.k);};   // zum Prüfen und Vorführen
// eben hier getippt: „aufgabe“ abgehakt bzw. „futter“ eingetragen – kurze Reaktion, wenn dafür Platz ist (spätestens nach 12 s vorbei)
window.kzTat=art=>{if(art!=="aufgabe"&&art!=="futter")return;const t=tat={art,bis:Date.now()+12e3};window.kzBald();setTimeout(()=>{if(tat===t){tat=null;window.kzBald();}},12e3);};
addEventListener("resize",()=>window.kzBald());
addEventListener("scroll",()=>{ausrichten(Z.p.el);ausrichten(Z.k.el);},{passive:true});
// ein Kasten, der mit Bewegung erscheint (Zettel), steht erst danach an seinem Platz (vorher misst er kleiner): dann neu messen
document.addEventListener("animationend",e=>{const t=e.target;if(t instanceof Element&&!t.closest("#kz,#night")&&t.closest(".s-start"))window.kzBald();},true);
document.addEventListener("DOMContentLoaded",()=>{
  if(!window.ResizeObserver)return;
  const ro=new ResizeObserver(()=>window.kzBald());
  for(const el of document.querySelectorAll(".s-start>.mitte>*,.s-start>.rechts>*,.s-start>.rechts>div>*,#zuhause>*"))ro.observe(el);
});
})();
