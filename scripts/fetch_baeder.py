#!/usr/bin/env python3
"""Münchner Bäder (SWM): Auslastung mitschreiben, Öffnungszeiten und Hinweise lesen
   -> data/baeder.json (für den Teil „Bäder“ der Seite „Auslastung“) und data/baeder/JJJJ-MM.json (Verlauf, nur für die Auswertung).

Gelesen werden alle Bäder der Liste SEITEN. Welche davon die Seite zeigt, wählt man auf dem Gerät – das Projekt erfährt es nicht.

  Zählung     offene Schnittstelle der SWM (dieselbe, aus der die Anzeige auf swm.de kommt): je Lauf ein Wert je Bereich,
              frühestens ABSTAND min nach dem letzten -> Verlauf. Wert = Besucher im Bereich (swm.de zeigt daraus „% frei“).
              Im Browser lässt die SWM sie nur von ihrer eigenen Seite lesen – deshalb holt sie dieser Abgleich und nicht
              das Gerät; die Seite zeigt als „jetzt“ den jüngsten Wert von hier („letzter“).
  Seiten      je Bad die Seite auf swm.de: Name, Bereiche der Auslastungsanzeige, Öffnungszeiten, Hinweise und was als
              „derzeit geschlossen“ markiert ist; höchstens alle SEITEN_ALT min (öfter wird ohnehin nicht veröffentlicht).
              Scheinen die Seiten umgebaut (keine mehr mit Öffnungszeiten, siehe umbau), bleiben die letzten Fassungen mit
              Zeiten höchstens ZEITEN_HALTEN Tage stehen (Vermerk „zeiten_stand“; Datenstand „format“ bis zur Behebung)
  Auswertung  je Stunde das Mittel ihrer Messungen (18 Uhr = 18:00 bis 18:59); daraus der Durchschnitt je Tagesart und
              Stunde – Mo, Di … Sa, Sonn- und Feiertage, Ferien- und Brückentage (tagesart) – aus ihren jüngsten JE_ART
              Tagen (ohne heute, ohne Tage mit verkürzten Zeiten, KURZ) und die Stundenwerte von heute. Welcher der
              nächsten Tage nicht mit seinem Wochentag verglichen wird und warum, steht in „besonders“

Ohne neuen Wert und ohne neu gelesene Seite schreibt der Lauf nichts (kein leerer Commit).

Aufruf:  fetch_baeder.py              -> von swm.de
         fetch_baeder.py --test DIR   -> Zählung aus DIR/zaehlung.json, Seiten aus DIR/<Pfad, „/“ als „__“>.html (Test)
Umgebung (nur Test): BAEDER_OUT (Zielordner statt data/; dort auch ferien.json), BAEDER_JETZT (Zeitpunkt, ISO, Ortszeit München)
Datenstand beim Test: QUELLEN_DATEI, sonst BAEDER_OUT/quellen.json, sonst nichts (nie data/quellen.json – datenstand.py)
"""
import contextlib, html, json, os, re, sys, time, urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import datenstand
from feiertage import brueckentag, feiertag

OUT = Path(os.environ.get("BAEDER_OUT") or Path(__file__).resolve().parent.parent / "data")
BASIS = "https://www.swm.de"
ZAEHLUNG = BASIS + "/.rest/bath/visitorCount"
# alle Bäder-Seiten der SWM (Stand Dezember 2026); Freibäder haben im Winter weder Zeiten noch Zählung und fallen dann weg
SEITEN = ["bad-forstenrieder-park", "bad-giesing-harlaching", "cosimawellenbad", "eislaufen", "eisstockschiessen-muenchen",
          "freibaeder-muenchen/bad-georgenschwaige", "freibaeder-muenchen/dantebad", "freibaeder-muenchen/maria-einsiedel",
          "freibaeder-muenchen/michaelibad-freibad", "freibaeder-muenchen/prinzregentenbad", "freibaeder-muenchen/schyrenbad",
          "freibaeder-muenchen/ungererbad", "freibaeder-muenchen/westbad-freibad", "michaelibad-hallenbad",
          "muellersches-volksbad", "nordbad", "olympia-schwimmhalle", "suedbad", "westbad-hallenbad"]
UA = "Mozilla/5.0 (compatible; Datenabruf/1.0)"
TZ = ZoneInfo("Europe/Berlin")
ZEITLIMIT = 8       # s je Abruf der Zählung (normal unter 1 s; manchmal antwortet die SWM einem Rechner von GitHub gar nicht)
SEITE_LIMIT = 15    # s je Bad-Seite
NOCHMAL = 10        # s bis zum zweiten Versuch der Zählung nach einem Netzfehler
RESERVE_GESAMT = 60 # s für die Abfrage je Bereich (Reserve) zusammen
FEHLER_FOLGE = 4    # so viele Fehler hintereinander (Bereiche bzw. Bad-Seiten): Rest nicht mehr fragen
ABSTAND = 10        # min zwischen zwei Werten im Verlauf (der Ablauf startet alle 15 min; ein Lauf dicht dahinter zählt nicht noch einmal)
SEITEN_ALT = 150    # min, bis eine Bad-Seite erneut gelesen wird
ZEITEN_HALTEN = 14  # Tage: so lange bleiben die letzten Öffnungszeiten stehen, wenn die Seiten umgebaut scheinen (umbau)
JE_ART = 8          # Tage, aus denen der Durchschnitt einer Tagesart gerechnet wird: die jüngsten (bei Wochentagen 8 Wochen –
                    # folgt so der Jahreszeit) …
FENSTER = 120       # … höchstens so viele Tage zurück (weit genug über sechs Wochen Sommerferien), …
JAHR = 400          # … Ferientage bis zu den Ferien im Jahr davor: Zwischen zwei Ferien desselben Halbjahrs liegen Monate
SOMMER = range(5, 10)                   # Mai–September: Da füllen Ferien die Freibäder, sonst die Hallenbäder – beides mischt sich nicht
SO, FREI = 6, 7     # Tagesarten: 0 … 5 Mo–Sa, dann Sonn- und Feiertage, Ferien- und Brückentage
KURZ = {"12-24", "12-31", "01-01"}      # an diesen Tagen öffnen die Bäder kürzer: kein Maßstab für andere Tage
VORAUS = 7          # Tage, für die „besonders“ vorausblickt (die Seite zeigt die nächsten sieben, auch kurz nach Mitternacht)
H0, H1 = 6, 23      # Stunden der Auswertung (6 … 23 Uhr; jede reicht von h:00 bis h:59)
LUECKE = 130        # min: weiter auseinander liegende Werte werden nicht verbunden (ein ausgefallener Lauf ist erlaubt)
NAH = 35            # min: Stunde ohne eigene Messung – ein einzelner Wert gilt für sie, wenn er so nah an ihrer Mitte liegt
TEST = Path(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[1] == "--test" else None


def jetzt():
    t = os.environ.get("BAEDER_JETZT")
    return datetime.fromisoformat(t).replace(tzinfo=TZ) if t else datetime.now(TZ)


def holen(url, limit=ZEITLIMIT):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de"})
    with urllib.request.urlopen(req, timeout=limit) as r:
        return r.read(3_000_000).decode("utf-8", "replace")


def schreiben(datei, inhalt):
    """erst daneben schreiben, dann umbenennen – ein abgebrochener Lauf hinterlässt keine halbe Datei"""
    datei.parent.mkdir(parents=True, exist_ok=True)
    neu = datei.with_suffix(".neu")
    neu.write_text(json.dumps(inhalt, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    neu.replace(datei)


def lesen(datei, vorgabe):
    try:
        d = json.loads(datei.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else vorgabe
    except (OSError, ValueError):
        return vorgabe


# ---------- Zählung ----------
def bereiche_aus(roh):
    """Antwort der Schnittstelle -> {Bereichs-Nr.: {"z": Besucher, "max": Plätze, "name": …}} – nur plausible Zahlen"""
    roh = json.loads(roh)
    if roh.get("return_code") != "success" or not isinstance(roh.get("data"), list):
        raise ValueError("unerwartete Antwort")
    aus = {}
    for ort in roh["data"]:
        for b in ort.get("area_list") or []:
            nr, z, m = b.get("area_id"), b.get("customer_amount"), b.get("customer_amount_max")
            if isinstance(nr, int) and isinstance(z, int) and isinstance(m, int) and 0 <= z <= 100_000 and 0 < m <= 100_000:
                aus[str(nr)] = {"z": z, "max": m, "name": str(b.get("area_name") or "")[:60]}
    return aus


def zaehlung(bekannt):
    """Besucher je Bereich. Ohne Zusatz in der Adresse antwortet die SWM mit einem Stunden alten Zwischenstand; mit einem
    wechselnden Zusatz kommen alle Bereiche frisch. Die Seite der SWM selbst fragt je Bereich mit ?area_id=<Nr.> – das ist
    die Reserve für die bekannten Bereiche, falls der erste Weg einmal nicht mehr alles liefert."""
    if TEST:
        aus = bereiche_aus((TEST / "zaehlung.json").read_text(encoding="utf-8"))
        if not aus:
            raise datenstand.Leer("keine Bereiche")
        return aus
    erster = None                   # erster Fehler: bestimmt die Fehlerart im Datenstand (Netz, HTTP, Format)
    for versuch in (1, 2):
        try:
            aus = bereiche_aus(holen(f"{ZAEHLUNG}?t={int(time.time() // 60)}"))
            break
        except Exception as e:
            print("Zählung (alle Bereiche) nicht lesbar:", type(e).__name__)
            aus, erster = {}, erster or e
            if datenstand.fehlerart(e)[0] != "netz":
                break                   # die SWM hat geantwortet: gleich zur Reserve
            if versuch == 2:            # zweimal keine Antwort: jeden Bereich einzeln zu fragen hinge nur bis zum Zeitlimit des Ablaufs
                raise
            time.sleep(NOCHMAL)
    if len(aus) < min(5, len(bekannt)):
        aus, folge, start = {}, 0, time.time()
        for nr in sorted(bekannt, key=int)[:60]:
            if folge >= FEHLER_FOLGE or time.time() - start > RESERVE_GESAMT:
                print("Reserve abgebrochen (zu viele Fehler oder zu langsam)")
                break
            try:
                aus.update({k: v for k, v in bereiche_aus(holen(f"{ZAEHLUNG}?area_id={int(nr)}")).items() if k == nr})
                folge = 0
            except Exception as e:
                erster, folge = erster or e, folge + 1
            time.sleep(0.3)
        print("Zählung je Bereich:", len(aus), "von", len(bekannt))
    if not aus:
        raise datenstand.Leer("keine Bereiche") from erster     # ohne Fehler: Antwort ohne Bereiche („leer“)
    return aus


def monat_datei(monat):
    return OUT / "baeder" / f"{monat}.json"


def monat_lesen(monat):
    d = lesen(monat_datei(monat), {})
    d.setdefault("v", 1)
    for k in ("max", "tage"):
        if not isinstance(d.get(k), dict):
            d[k] = {}
    return d


def mitschreiben(werte, zeit):
    """hängt die Werte an den Tag an: tage[JJJJ-MM-TT] = {"t": [Minute des Tages, …], "a": {Nr.: [Besucher, …]}}"""
    d = monat_lesen(zeit.strftime("%Y-%m"))
    tag = d["tage"].setdefault(zeit.strftime("%Y-%m-%d"), {"t": [], "a": {}})
    minute = zeit.hour * 60 + zeit.minute
    if tag["t"] and minute - tag["t"][-1] < ABSTAND:
        return False
    n = len(tag["t"])
    tag["t"].append(minute)
    for nr in sorted(set(tag["a"]) | set(werte), key=int):
        reihe = tag["a"].setdefault(nr, [])
        reihe.extend([None] * (n - len(reihe)))       # Bereich neu oder zwischendurch ohne Angabe
        reihe.append(werte[nr]["z"] if nr in werte else None)
    d["max"].update({nr: w["max"] for nr, w in werte.items()})
    schreiben(monat_datei(zeit.strftime("%Y-%m")), d)
    return True


# ---------- Seiten ----------
def text(s):
    s = re.sub(r"<(script|style)\b.*?</\1>", " ", s, flags=re.S)
    s = html.unescape(re.sub(r"<[^>]+>", " ", s)).replace("\xa0", " ")
    return re.sub(r"\s+", " ", s).strip()


def attribut(tag, name):
    m = re.search(r"\b" + name + r"""\s*=\s*(?:"([^"]*)"|'([^']*)')""", tag)
    return html.unescape(m.group(1) if m.group(1) is not None else m.group(2)).strip() if m else ""


WT = {"mo": 0, "di": 1, "mi": 2, "do": 3, "fr": 4, "sa": 5, "so": 6}
WT_LANG = {"montag": 0, "dienstag": 1, "mittwoch": 2, "donnerstag": 3, "freitag": 4, "samstag": 5, "sonntag": 6}


def tage_von(s):
    """„Mo bis So“, „Mo, Mi, Fr“, „Fr und Sa“, „Sa bis Mo“ -> [0 … 6] (Montag = 0) oder None"""
    s = s.lower().replace(".", "").strip()
    if s in ("täglich", "taeglich"):
        return list(range(7))
    aus = set()
    for teil in re.split(r"\s*(?:,|\bund\b|&|\+)\s*", s):
        m = re.fullmatch(r"(mo|di|mi|do|fr|sa|so)(?:\s*(?:bis|-|–)\s*(mo|di|mi|do|fr|sa|so))?", teil.strip())
        if not m:
            return None
        i, bis = WT[m.group(1)], WT[m.group(2) or m.group(1)]
        while True:
            aus.add(i)
            if i == bis:
                break
            i = (i + 1) % 7
    return sorted(aus)


ZEIT = re.compile(r"(?P<tage>[^:]+?):?\s+(?P<a>\d{1,2})(?:[.:](?P<am>\d{2}))?\s*(?:Uhr\s*)?(?:bis|-|–)\s*(?P<b>\d{1,2})(?:[.:](?P<bm>\d{2}))?\s*Uhr\.?")


def zeit_zeile(s):
    """„Mo bis So: 7.30 bis 23 Uhr“ -> {"t": …, "tage": […], "von": 450, "bis": 1380}; sonst nur der Text"""
    if re.fullmatch(r"(derzeit |aktuell )?geschlossen\.?", s, flags=re.I):
        return {"t": s, "zu": True}
    m = ZEIT.fullmatch(s)
    tage = tage_von(m.group("tage")) if m else None
    if not tage:
        return {"t": s[:160]}
    von, bis = int(m.group("a")) * 60 + int(m.group("am") or 0), int(m.group("b")) * 60 + int(m.group("bm") or 0)
    if not (0 <= von < bis <= 1440):
        return {"t": s[:160]}
    return {"t": s, "tage": tage, "von": von, "bis": bis}


def zeiten(t):
    """Öffnungszeiten aus dem Kasten mit dem Uhr-Symbol: Gruppen (z. B. „Bad“, „Sauna“) mit ihren Zeilen"""
    j = t.find('icon-name="careerTime"')
    if j < 0:
        return []
    ende = t.find("</li>", j)
    if ende < 0:                                  # Kasten ohne Abschluss: lieber keine Zeiten als der Rest der Seite
        return []
    block = t[j:ende]
    w = block.find('class="text-wrapper"')
    block = block[block.find(">", w) + 1:] if w >= 0 else block
    block = re.sub(r"<a\b.*?</a>", " ", block, flags=re.S)                                   # Verweis „Öffnungszeiten“
    block = re.sub(r"<strong[^>]*>(.*?)</strong>", lambda m: "\n§" + m.group(1) + "\n", block, flags=re.S)
    block = re.sub(r"<br\s*/?>|</p>|</div>", "\n", block)
    gruppen, akt = [], None
    for z in block.split("\n"):
        z = text(z)
        if not z:
            continue
        if z.startswith("§"):
            name = z[1:].strip().rstrip(":").strip()[:40]
            if name:
                akt = {"name": name, "z": []}
                gruppen.append(akt)
            continue
        if akt is None:
            akt = {"name": "", "z": []}
            gruppen.append(akt)
        if len(akt["z"]) < 8:
            akt["z"].append(zeit_zeile(z))
    return [g for g in gruppen if g["z"]][:6]


def hinweise(t):
    """Texte der Kästen „Hinweis“ (ohne die mit eigener Überschrift – das sind allgemeine Infos, keine Störungen)"""
    aus = []
    for m in re.finditer(r'<span class="header-box--headline[^"]*">\s*Hinweis\s*</span>', t):
        a, e = t.rfind('<div class="module', 0, m.start()), t.find("<section", m.end())
        if a < 0 or e < 0 or re.search(r"<h[23]\b", t[a:e]):
            continue
        z = t.find("</section>", e)
        if z < 0:                                 # ohne Abschluss: nicht bis zum Seitenende lesen
            continue
        inhalt = t[e:z]
        inhalt = re.sub(r"<a\b[^>]*>(.*?)</a>", lambda x: "" if re.match(r"\s*(Mehr|Weitere) Info|\s*(Hier|Zur|Zum) ", text(x.group(1))) else x.group(1), inhalt, flags=re.S)
        for st in re.findall(r"<(?:li|p)\b[^>]*>(.*?)</(?:li|p)>", inhalt, flags=re.S):
            s = re.sub(r"\s+([.,;:!?])", r"\1", text(st).lstrip("•·-– ").strip())
            if len(s) >= 8 and not s.endswith(":") and not any(s in x or x in s for x in aus):     # „… finden Sie hier:“ führt nur zu einem Verweis
                aus.append(s[:400])
    return aus[:6]


def derzeit_zu(t):
    """Einträge der Angebotslisten mit dem Zusatz „(derzeit geschlossen)“ o. Ä. – ohne den Zusatz"""
    aus = []
    for st in re.findall(r"<li\b[^>]*>(.*?)</li>", t, flags=re.S):
        s = text(st)
        m = re.search(r"\s*\((?:derzeit|aktuell|vorübergehend|bis auf Weiteres)[^)]*(?:geschlossen|außer Betrieb|gesperrt)[^)]*\)", s, flags=re.I)
        if m and len(s) < 300:
            s = (s[:m.start()] + s[m.end():]).strip(" .")
            if s and s not in aus:
                aus.append(s[:140])
    return aus[:8]


def seite_lesen(pfad, zeit):
    t = (TEST / (pfad.replace("/", "__") + ".html")).read_text(encoding="utf-8") if TEST else holen(f"{BASIS}/baeder/{pfad}", SEITE_LIMIT)
    m = re.search(r"<h1\b[^>]*>(.*?)</h1>", t, flags=re.S)
    name = text(m.group(1))[:80] if m else ""
    if not name:
        raise ValueError("kein Name")
    bereiche = []
    for m in re.finditer(r"<bath-capacity-item\b(.*?)endpoint-url", t, flags=re.S):
        nr = attribut(m.group(1), "area-id")
        if nr.isdigit() and not any(b["id"] == nr for b in bereiche):
            bereiche.append({"id": nr, "art": attribut(m.group(1), "icon-name")[:20], "name": attribut(m.group(1), "bath-name")[:50]})
    flach = text(t)
    bad = {"k": pfad.rsplit("/", 1)[-1], "name": name, "kurz": re.split(r"\s+[–-]\s+|:\s", name)[0],
           "url": f"{BASIS}/baeder/{pfad}", "stand": zeit.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "bereiche": bereiche[:6], "zeiten": zeiten(t), "hinweise": hinweise(t), "zu": derzeit_zu(t)}
    # Zeiten an Feiertagen: sagt die Seite selbst (Ausnahmen sind Heiligabend, Silvester und Neujahr – dafür gibt es Pressemitteilungen)
    if re.search(r"An Feiertagen gelten die für den jeweiligen Wochentag üblichen (?:Öffnungsz|Z)eiten", flach):
        bad["feiertage"] = "wochentag"
    for feld, muster in (("kasse", r"Kassenschluss:\s*(\d{1,3})\s*Minuten vor"), ("schluss", r"(?:Bade|Sauna)[^.:]{0,30}schluss:\s*(\d{1,3})\s*Minuten vor")):
        m = re.search(muster, flach)
        if m:
            bad[feld] = int(m.group(1))
    sauna = {}
    for m in re.finditer(r"(Damen|Herren)tag in der Sauna\s+Jeden\s+(\w+)", flach):
        if m.group(2).lower() in WT_LANG:
            sauna.setdefault(m.group(1).lower(), [])
            if WT_LANG[m.group(2).lower()] not in sauna[m.group(1).lower()]:
                sauna[m.group(1).lower()].append(WT_LANG[m.group(2).lower()])
    if sauna:
        bad["sauna"] = sauna
    return bad


def echte_zeiten(b):
    """Fassung mit Öffnungszeiten vom letzten Lesen (behaltene tragen „zeiten_stand“ und zählen hier nicht)"""
    return isinstance(b, dict) and bool(b.get("zeiten")) and not b.get("zeiten_stand")


def hatte_zeiten(b):
    """Fassung, die Öffnungszeiten hat oder hatte: zuletzt gelesen, bei einem Umbau behalten oder nach ZEITEN_HALTEN vermerkt"""
    return isinstance(b, dict) and bool(b.get("zeiten") or b.get("zeiten_stand"))


def umbau(bekannt, vorher):
    """Seiten umgebaut (z. B. Wartungsseiten: Überschrift da, keine Öffnungszeiten)? Ja, wenn keine Seite mit bekanntem Stand
    – gerade gelesen oder noch frisch – Öffnungszeiten hat, aber eine gelesene beim letzten Mal welche hatte oder eine noch
    behaltene trägt. Seiten ohne Zeiten gibt es auch sonst (Freibäder im Winter); solange ein anderes Bad Zeiten zeigt, ist
    das kein Umbau – auch nicht, wenn gerade nur Freibäder fällig waren.
    bekannt: Fassungen der gelesenen und der frischen Seiten (nicht der gerade unlesbaren); vorher: alte Fassungen der gelesenen"""
    return not any(echte_zeiten(b) for b in bekannt) and any(hatte_zeiten(b) for b in [*vorher, *bekannt])


def behalten(neu, vor, zeit):
    """Fassung einer Seite bei einem Umbau: die alte mit ihren Öffnungszeiten – besser die letzten bekannten als keine; beim
    nächsten Lesen greift so der Vergleich wieder (zweimal „format“: rot). „stand“ wird neu (gelesen wird erst wieder nach
    SEITEN_ALT), „zeiten_stand“ sagt, wann die Zeiten zuletzt wirklich gelesen wurden. Höchstens ZEITEN_HALTEN Tage; danach
    die neue Fassung ohne Zeiten – der Vermerk bleibt, die Quelle bleibt „format“, bis eine Seite wieder Zeiten hat."""
    seit = vor.get("zeiten_stand") or vor.get("stand")
    try:
        alter = zeit.astimezone(timezone.utc) - datetime.strptime(seit, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):     # Zeitpunkt unlesbar: Alter unbekannt, Zeiten nicht behalten
        return {**neu, "zeiten_stand": neu["stand"]}
    if vor.get("zeiten") and alter <= timedelta(days=ZEITEN_HALTEN):
        return {**vor, "stand": neu["stand"], "zeiten_stand": seit}
    return {**neu, "zeiten_stand": seit}


# ---------- Auswertung ----------
def wert_um(ts, vs, ziel):
    """Wert zur Minute „ziel“: zwischen den Nachbarn gemittelt, ein einzelner naher Wert direkt, sonst None"""
    vor = nach = None
    for t, v in zip(ts, vs):
        if v is None:
            continue
        if t <= ziel:
            vor = (t, v)
        elif nach is None:
            nach = (t, v)
    if vor and vor[0] == ziel:
        return vor[1]
    if vor and nach and nach[0] - vor[0] <= LUECKE:
        return vor[1] + (nach[1] - vor[1]) * (ziel - vor[0]) / (nach[0] - vor[0])
    if vor and ziel - vor[0] <= NAH:
        return vor[1]
    if nach and nach[0] - ziel <= NAH:
        return nach[1]
    return None


def stunden(tag, nr, bis_minute=None):
    """Wert je Stunde (H0 … H1): das Mittel aller Messungen der Stunde (h:00 bis h:59). Ohne Messung in der Stunde
       (ausgefallene Läufe) der Wert zur halben Stunde aus den Nachbarn, siehe wert_um. Mit bis_minute (heute): Stunden,
       die noch nicht begonnen haben, bleiben leer; die laufende ist das Mittel ihrer bisherigen Messungen."""
    a = tag.get("a")
    reihe, ts = (a.get(nr) if isinstance(a, dict) else None) or [], tag.get("t") or []   # beschädigter Tag: keine Werte
    if not isinstance(reihe, list) or not isinstance(ts, list):
        return [None] * (H1 - H0 + 1)
    aus = []
    for h in range(H0, H1 + 1):
        if bis_minute is not None and h * 60 > bis_minute:
            aus.append(None)
            continue
        in_stunde = [v for t, v in zip(ts, reihe) if v is not None and h * 60 <= t < h * 60 + 60]
        aus.append(sum(in_stunde) / len(in_stunde) if in_stunde else wert_um(ts, reihe, h * 60 + 30))
    return aus


def datum_ok(k):
    """Tagesschlüssel JJJJ-MM-TT eines echten Datums? Beschädigte (z. B. „2026-13-45“) werden übersprungen."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", k):
        return False
    try:
        date.fromisoformat(k)
        return True
    except ValueError:
        return False


def ferien_lesen():
    """Schulferien aus data/ferien.json: [(erster Tag, letzter Tag, Name)]"""
    liste = lesen(OUT / "ferien.json", {}).get("ferien")
    return [(f["von"], f["bis"], str(f.get("name") or "Ferien")[:40]) for f in (liste if isinstance(liste, list) else [])
            if isinstance(f, dict) and all(isinstance(f.get(x), str) and datum_ok(f[x]) for x in ("von", "bis"))]


def tagesart(d, ferien):
    """Womit ein Tag verglichen wird (0 … 5 Mo–Sa, SO, FREI) und der Name des Anlasses, wenn es nicht nur sein Wochentag ist.
    Feiertage verlaufen wie Sonntage; in den Ferien ist es an jedem Wochentag ähnlich voll, auch am Wochenende, und viel voller
    als sonst. Der Sonntag vor einem Feiertag (Ostern) bleibt ein Sonntag."""
    name = feiertag(d)
    if name:
        return SO, name
    if d.weekday() == 6 and feiertag(d + timedelta(days=1)):
        return SO, ""
    k = d.isoformat()
    name = next(("Ferien" if n.endswith("ferien") else n for von, bis, n in ferien if von <= k <= bis), "") or ("Brückentag" if brueckentag(d) else "")
    return (FREI, name) if name else (d.weekday(), "")


def besondere_tage(heute, ferien):
    """heute und die nächsten VORAUS Tage, soweit sie einen Anlass haben: {JJJJ-MM-TT: [Tagesart, Name]}"""
    tage = [heute + timedelta(days=n) for n in range(VORAUS + 1)]
    return {d.isoformat(): [art, name] for d in tage for art, name in [tagesart(d, ferien)] if name}


def mittel(werte):
    """Durchschnitt einer Stunde über die Vergleichstage. Tage, an denen zu dieser Stunde niemand da war, zählen nur, wenn es alle
    waren: Unter Feier- und Ferientagen sind verschiedene Wochentage, und manches Bad öffnet nicht an allen gleich lang."""
    werte = [w for w in werte if w is not None]
    belebt = [w for w in werte if w]
    return round(sum(belebt) / len(belebt), 1) if belebt else 0.0 if werte else None


def auswerten(zeit, namen, ferien=()):
    heute = zeit.date()
    monate, tage = sorted({(heute - timedelta(days=n)).strftime("%Y-%m") for n in range(JAHR + 1)}), {}
    maxe = {}
    for m in monate:
        d = monat_lesen(m)
        if m >= (heute - timedelta(days=FENSTER)).strftime("%Y-%m"):   # Bereiche, die es länger nicht mehr gibt, bleiben weg
            maxe.update({k: v for k, v in d["max"].items() if isinstance(v, int) and v > 0})
        for k, v in d["tage"].items():
            if isinstance(v, dict) and datum_ok(k):
                tage[k] = v
    alter = {k: (heute - date.fromisoformat(k)).days for k in sorted(tage, reverse=True)}   # jüngste zuerst
    arten = {k: tagesart(date.fromisoformat(k), ferien)[0] for k, n in alter.items() if 0 < n <= JAHR and k[5:] not in KURZ}
    arten = {k: art for k, art in arten.items() if art == FREI or alter[k] <= FENSTER}
    bereiche = {}
    for nr in sorted(maxe, key=int):
        vergleich, andere = [[] for _ in range(FREI + 1)], []     # andere: Ferientage aus dem anderen Halbjahr
        for k, art in arten.items():
            reihe = andere if art == FREI and (int(k[5:7]) in SOMMER) != (heute.month in SOMMER) else vergleich[art]
            if len(reihe) < JE_ART:
                werte = stunden(tage[k], nr)
                if any(werte):          # kein Wert oder den ganzen Tag 0 (geschlossen): zählt nicht als „üblich“
                    reihe.append(werte)
        if len(vergleich[FREI]) < 2:    # noch nichts Passendes: lieber andere Ferientage als keine
            vergleich[FREI] = (vergleich[FREI] + andere)[:JE_ART]
        tag_heute = tage.get(heute.isoformat())
        b = {"max": maxe[nr], "name": namen.get(nr, ""), "anz": [len(v) for v in vergleich],
             "heute": [None if w is None else round(w) for w in stunden(tag_heute, nr, zeit.hour * 60 + zeit.minute)] if tag_heute else [None] * (H1 - H0 + 1)}
        if any(vergleich):
            b["schnitt"] = [[mittel([werte[i] for werte in v]) for i in range(H1 - H0 + 1)] for v in vergleich]
        bereiche[nr] = b
    erste = sorted((OUT / "baeder").glob("[0-9][0-9][0-9][0-9]-[0-9][0-9].json"))
    seit = min((k for k in monat_lesen(erste[0].stem)["tage"] if datum_ok(k)), default=None) if erste else None
    # der jüngste Wert mit seinem Zeitpunkt: daraus zeigt die Seite „jetzt“
    letzter = None
    mit_wert = [k for k, v in tage.items() if isinstance(v.get("t"), list) and v["t"] and isinstance(v.get("a"), dict)]
    if mit_wert:
        k = max(mit_wert)
        minute = tage[k]["t"][-1]
        wann = datetime.combine(date.fromisoformat(k), datetime.min.time(), tzinfo=TZ) + timedelta(minutes=minute)
        letzter = {"zeit": wann.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                   "z": {nr: r[-1] for nr, r in sorted(tage[k]["a"].items(), key=lambda x: int(x[0]))
                         if isinstance(r, list) and len(r) == len(tage[k]["t"]) and isinstance(r[-1], int)}}
    return bereiche, seit, sum(1 for n in alter.values() if 0 <= n <= FENSTER), letzter


def main():
    zeit = jetzt()
    alt = lesen(OUT / "baeder.json", {})
    alt_baeder = {b.get("k"): b for b in alt.get("baeder") or [] if isinstance(b, dict)}
    namen = {nr: b.get("name", "") for nr, b in (alt.get("bereiche") or {}).items() if isinstance(b, dict)}

    # Datenstand (data/quellen.json): Zählung als „baeder“, Seiten als „baeder-seiten“. Beide Versuche bleiben offen, bis
    # baeder.json geschrieben ist – stürzt die Auswertung danach ab, steht dort kein Erfolg, sondern „intern“.
    with contextlib.ExitStack() as stapel:
        neu_wert = False
        # Nachts zählt die SWM nicht – eine leere oder unbrauchbare Antwort im Nachtfenster der Quelle ist dann kein Versuch
        # (der Eintrag bleibt); Netz- und HTTP-Fehler zählen immer.
        abruf = stapel.enter_context(datenstand.Abruf("baeder", zeit, OUT, test=TEST is not None))
        try:
            werte = zaehlung([nr for nr in namen if nr.isdigit()])
            namen.update({nr: w["name"] for nr, w in werte.items()})
            neu_wert = mitschreiben(werte, zeit)
            print("Zählung:", len(werte), "Bereiche –", "Wert gespeichert" if neu_wert else f"letzter Wert jünger als {ABSTAND} min, nichts gespeichert")
            abruf.ok(anzahl=len(werte))
        except Exception as e:
            print("Zählung nicht lesbar:", type(e).__name__)
            werte = None
            art, code = datenstand.fehlerart(e)
            if art in datenstand.UNBRAUCHBAR and datenstand.nacht("baeder", zeit):
                abruf.verwerfen()
            else:
                abruf.fehler(art, code)

        baeder, fehler, faellig, art = [], 0, [], None
        for pfad in SEITEN:
            k, vor = pfad.rsplit("/", 1)[-1], None
            vor = alt_baeder.get(k)
            frisch = False
            if vor:
                try:
                    frisch = (zeit.astimezone(timezone.utc) - datetime.strptime(vor["stand"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)).total_seconds() < SEITEN_ALT * 60
                except (KeyError, ValueError, TypeError):
                    frisch = False
            baeder.append(vor if frisch else None)
            if not frisch:
                faellig.append((len(baeder) - 1, pfad, vor))
        # die Seiten: nur, wenn eine fällig war (sonst kein Versuch). Umbau der Seiten (umbau): „format“, und die Seiten, die
        # Öffnungszeiten hatten, behalten ihre letzte Fassung (behalten) – so greift der Vergleich beim nächsten Lesen wieder
        abruf = stapel.enter_context(datenstand.Abruf("baeder-seiten", zeit, OUT, test=TEST is not None)) if faellig else None
        folge = 0                           # Netzfehler hintereinander: ab FEHLER_FOLGE gelten die übrigen Seiten als unlesbar
        gelesene, unlesbar = [], set()      # (Platz, Fassung vom letzten Lesen) je gelesener Seite; Plätze der unlesbaren
        for i, pfad, vor in faellig:
            if folge >= FEHLER_FOLGE:
                fehler += 1
                unlesbar.add(i)
                baeder[i] = vor
                continue
            try:
                baeder[i] = seite_lesen(pfad, zeit)
                gelesene.append((i, vor))
                folge = 0
            except Exception as e:
                folge = folge + 1 if datenstand.fehlerart(e)[0] == "netz" else 0
                fehler += 1
                unlesbar.add(i)
                art = art or datenstand.fehlerart(e)
                print("Seite nicht lesbar:", pfad, type(e).__name__)
                baeder[i] = vor             # letzter Stand bleibt (mit seinem alten Zeitpunkt)
            if not TEST:
                time.sleep(0.5)             # die Seiten der SWM nicht im Sekundentakt abfragen
        gelesen = len(gelesene)
        if abruf and gelesen and umbau([b for i, b in enumerate(baeder) if b and i not in unlesbar], [vor for _, vor in gelesene]):
            print(f"Seiten: keine mehr mit Öffnungszeiten – Aufbau geändert? Letzte Fassungen bleiben (höchstens {ZEITEN_HALTEN} Tage)")
            for i, vor in gelesene:
                if hatte_zeiten(vor):
                    baeder[i] = behalten(baeder[i], vor, zeit)
            abruf.fehler("format")
        elif abruf and gelesen:
            abruf.ok(anzahl=gelesen, hinweis=f"{fehler} von {len(faellig)} Seiten nicht lesbar" if fehler else None)
        elif abruf and len(faellig) < len(SEITEN):
            # nur einzelne unlesbare Seiten erneut versucht (sie behalten ihren alten Zeitpunkt und sind deshalb alle 15 min
            # fällig), die übrigen sind frisch gelesen: kein Versuch – sonst wäre die Quelle schon nach 30 min rot. Ob die
            # Seiten lesbar sind, zeigt das nächste volle Lesen (Erfolg mit Hinweis „n von m Seiten nicht lesbar“)
            abruf.verwerfen()
        elif abruf:
            abruf.fehler(*art)
        baeder = [b for b in baeder if b]
        print("Seiten: gelesen", gelesen, "· unverändert übernommen", len(baeder) - gelesen, "· Fehler", fehler)

        if not neu_wert and not gelesen:
            if werte is None and fehler:   # auch beim ersten Lauf ohne alte Datei: keine leere baeder.json schreiben
                raise SystemExit("weder Zählung noch Seiten lesbar – alte Daten bleiben")
            if "letzter" in alt:           # (ohne „letzter“: Datei eines älteren Stands, einmal neu schreiben)
                print("nichts Neues – nichts geschrieben")
                return
        ferien = ferien_lesen()
        bereiche, seit, tage, letzter = auswerten(zeit, namen, ferien)
        schreiben(OUT / "baeder.json", {"stand": zeit.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "h0": H0, "h1": H1,
                                        "seit": seit, "tage": tage, "besonders": besondere_tage(zeit.date(), ferien), "letzter": letzter,
                                        "baeder": baeder, "bereiche": bereiche})
        print("gespeichert:", len(baeder), "Bäder,", len(bereiche), "Bereiche, Verlauf seit", seit, f"({tage} Tage im Fenster)")


if __name__ == "__main__":
    main()
