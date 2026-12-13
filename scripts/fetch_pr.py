#!/usr/bin/env python3
"""P+R-Anlagen (P+R Park & Ride GmbH): Auslastung mitschreiben und auswerten
   -> data/pr.json (für den Teil „P+R“ der Seite „Auslastung“) und data/pr/JJJJ-MM.json (Rohverlauf, nur für die Auswertung).

Gelesen werden alle Anlagen mit Zählung (ANLAGEN). Welche davon die Seite zeigt, wählt man auf dem Gerät – das Projekt
erfährt es nicht. Ereignisse (data/ereignisse.json aus scripts/fetch_ereignisse.py) gehören zu jeder Anlage, deren Bahnhof
höchstens RADIUS km Luftlinie vom Ort entfernt ist – für alle Anlagen nach derselben Regel.

  Zählung     offene Schnittstelle des Betreibers (dieselbe, aus der die Anzeige auf parkundride.de kommt), je Anlage ein
              Abruf (Zeitlimit je Abruf ZEITLIMIT s, gesamt GESAMT s, Abbruch nach FEHLER_FOLGE Fehlern in Folge).
              Ein Wert gilt nur, wenn seine Zeit („zeit“, Ortszeit) lesbar und höchstens ALT min alt ist – eine
              eingefrorene Zählung fällt so nach ALT min heraus – und belegt höchstens UEBER × Plätze beträgt
              (Überzählung an Event-Abenden; roh gespeichert, für die Anzeige auf 100 % gekappt). Neuer Wert frühestens
              ABSTAND min nach dem letzten; ist der letzte jünger, fragt der Lauf gar nicht erst.
  Prognose    die 3-h-Stufen des Betreibers einmal je Tag und Anlage festgehalten („Betreiber-Muster“); sein Trend-Code
              bleibt unbenutzt (Bedeutung unbelegt) – den Trend rechnet die Auswertung aus den eigenen Werten
  Auswertung  je Halbstunde (5:00 … 23:30) Median und Quartile der letzten FENSTER Tage gleicher Tagesart (Mo–Do, Fr, Sa,
              So/Feiertag, Ferien-Werktag) ohne Event-Tage der Anlage und ohne auffällige Tage; ab MIN_N Tagen daraus
              Prognose für heute, „voll ab“, „sicher bis“, 7-Tage-Streifen und 4-Wochen-Ausblick, sonst das Muster des
              Betreibers bzw. „?“. Wirkung der Events je Ort, Anlage und Klasse (mehrtägige Feste zusätzlich je Fest)
              aus den eigenen Messungen (WIRKT); verglichen wird mit Nicht-Event-Tagen gleicher Tagesart im Umfeld (±UMFELD
              Tage, reicht das nicht, die nächsten bis ±UMFELD_WEIT). Ein Tag, dessen Events an der Anlage nachweislich nichts
              bewirken (Stand „keine“), zählt für „üblich“ wie ein gewöhnlicher Tag. Die Schwellen („voll“, „sonst nicht
              voll“, WIRKT) gelten für ganze Prozent, wie die Seite sie zeigt (ist_voll, wirkt_um).
Ohne gültigen neuen Wert schreibt der Lauf nichts (kein leerer Commit); ist keine Anlage lesbar, endet er mit Fehler.
Das Protokoll nennt nur Anzahlen und Fehlerarten, keine Anlagen.

Aufruf:  fetch_pr.py              -> von der Schnittstelle
         fetch_pr.py --test DIR   -> Antworten aus DIR/<Code>.json (Test)
Umgebung (nur Test): PR_OUT (Zielordner statt data/; dort auch ferien.json und ereignisse.json), PR_JETZT (Zeitpunkt, ISO,
Ortszeit München). Datenstand beim Test: QUELLEN_DATEI, sonst PR_OUT/quellen.json, sonst nichts (nie data/quellen.json)
"""
import bisect, builtins, contextlib, http.client, json, math, os, re, socket, ssl, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

import datenstand

OUT = Path(os.environ.get("PR_OUT") or Path(__file__).resolve().parent.parent / "data")
API = "https://statistik.parkundride.de/api/auslastung/"
SEITE = "https://www.parkundride.de/"
QUELLE = "P+R Park & Ride GmbH"
UA = "Mozilla/5.0 (compatible; Datenabruf/1.0)"
TZ = ZoneInfo("Europe/Berlin")
# Alle Anlagen mit Zählung (Stand Dezember 2026; die übrigen Anlagen-Seiten des Betreibers fragen keine Zählung ab):
# Kennung = Pfad der Anlagen-Seite, Code der Schnittstelle, Name wie beim Betreiber, Lage des U-/S-Bahnhofs
# (öffentliche Ortssuche der MVG, www.mvg.de/api/bgw-pt/v3/locations, Haltestelle, Dezember 2026)
ANLAGEN = [
    ("allach", "all", "Allach", 48.189937, 11.467875),
    ("froettmaning", "föt", "Fröttmaning", 48.211809, 11.616672),
    ("fuerstenried-west-tiefgarage", "fuwtg", "Fürstenried-West TG", 48.088514, 11.480442),
    ("heimeranplatz", "hei", "Heimeranplatz", 48.133534, 11.533021),
    ("mangfallplatz", "map", "Mangfallplatz", 48.097448, 11.579967),
    ("messestadt-ost", "mso", "Messestadt Ost", 48.133384, 11.703261),
    ("moosach", "moo", "Moosach", 48.180792, 11.507643),
    ("neuperlach-sued", "nps", "Neuperlach Süd", 48.089372, 11.644609),
    ("olympiazentrum", "oly", "Olympiazentrum", 48.178893, 11.556170),
    ("westfriedhof-parkplatz", "wefpp", "Westfriedhof Parkplatz", 48.169829, 11.528538),
    ("westfriedhof-tiefgarage", "weftg", "Westfriedhof Tiefgarage", 48.169829, 11.528538),
]
ABSTAND = 10        # min zwischen zwei Werten im Verlauf (der Zählauftrag startet alle 15 min)
ALT = 30            # min: älter darf die Zeit eines Werts nicht sein
UEBER = 1.2         # belegt bis 120 % der Plätze gilt noch (Überzählung)
ZEITLIMIT = 8       # s je Abruf
GESAMT = 90         # s für alle Abrufe zusammen
FEHLER_FOLGE = 4    # so viele Fehler hintereinander: Rest nicht mehr fragen
PAUSE = 0.3         # s zwischen zwei Abrufen
STUFEN = {"m": 75, "v": 95}     # eigene Stufen: g < 75 % ≤ m < 95 % ≤ v
# deutlich unter „voll“ (gerundet höchstens so viel): erst wenn die Auslastung seit dem letzten vollen Wert so tief fiel, zählt
# ein neues „voll“ als Übergang ins Volle (voll_uebergang) – Pendeln um 95 % und das Ende einer Spitze zählen so nicht
UNTER_VOLL = STUFEN["v"] - 5
SICHER = 90         # „Plätze sicher“, solange p75 darunter liegt
FENSTER = 56        # Tage für „üblich“ (8 Wochen)
UMFELD = 28         # Tage vor und nach einem Event, aus denen sein „üblich“ kommt …
UMFELD_WEIT = 182   # … und so weit, wenn dort zu wenige Tage ohne Event liegen (Orte mit Events an fast jedem Wochenende)
HALTEN = 400        # Tage Rohverlauf, die die Wirkungsmessung liest
MIN_N = 4           # Tage einer Tagesart, ab denen eigene Kurven, Prognose usw. gelten
MIN_PUNKTE = 8      # Halbstunden mit Wert, ab denen ein Tag als „Tag mit Daten“ zählt
HALBSTUNDEN = range(300, 1440, 30)          # 5:00 … 23:30
LUECKE = 75         # min: weiter auseinander liegende Werte werden nicht verbunden
NAH = 20            # min: ein einzelner Wert gilt so weit für die nächste Halbstunde
ABKLINGEN = 180     # min, über die die aktuelle Abweichung von „üblich“ in der Prognose ausläuft
RADIUS = 2.0        # km Luftlinie Bahnhof ↔ Ort, bis zu der ein Event zu einer Anlage gehört (für alle Anlagen gleich)
WIRKT = 15          # Punkte über „üblich“ im Fenster eines Events: es wirkt
AUFFAELLIG = 25     # Punkte über „üblich“ …
AUFF_DAUER = 4      # … über so viele Halbstunden (2 h) ohne bekanntes Event: auffälliger Tag
AUFF_TAGE = 14      # so weit zurück werden auffällige Tage gemeldet
BELEGT_N, KEINE_N = 5, 8        # gemessene Events für „belegt“ (≥ 80 % wirken) bzw. „keine“ (≤ 20 % wirken)
TAGE, AUSBLICK, VORSCHAU = 7, 28, 28
ARENA = "Allianz Arena"     # Ort, zu dem der Betreiber selbst auf höhere Auslastung hinweist (gilt für jede Anlage in RADIUS)
TAGESARTEN = ("mo-do", "fr", "sa", "so", "ferien")
KLASSEN = {"werktag-abend": "Abendterminen unter der Woche", "werktag-tag": "Tagesterminen unter der Woche",
           "wochenende-abend": "Abendterminen am Wochenende", "wochenende-tag": "Tagesterminen am Wochenende",
           "mehrtaegig": "Veranstaltungstagen"}
BETREIBER_STUFE = {"gering": "g", "mittel": "m", "hoch": "h", "voll": "v"}
# Stufen des Betreibers im 7-Tage-Streifen: seine oberste Stufe (rot, „hoch“/„voll“) zählt als „voll“
STREIFEN = {"g": "g", "m": "m", "h": "v", "v": "v"}
TEST = Path(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[1] == "--test" else None


def jetzt():
    t = os.environ.get("PR_JETZT")
    return datetime.fromisoformat(t).replace(tzinfo=TZ) if t else datetime.now(TZ)


def iso(t):
    return t.astimezone(TZ).isoformat(timespec="seconds")


def seit(a, b):
    """a − b als echte Dauer (über die Weltzeit: bei gleicher Zone rechnete Python mit der Wanduhr, falsch an der Zeitumstellung)"""
    return a.astimezone(timezone.utc) - b.astimezone(timezone.utc)


def rund(x):
    return int(math.floor(x + 0.5))


def holen(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=ZEITLIMIT) as r:
        return r.read(500_000).decode("utf-8", "replace")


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


def datum_ok(k):
    if not isinstance(k, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", k):
        return False
    try:
        date.fromisoformat(k)
        return True
    except ValueError:
        return False


def ganzzahl(x):
    return isinstance(x, int) and not isinstance(x, bool)


# ---------- Kalender ----------
@lru_cache(maxsize=None)
def feiertage(y):
    """gesetzliche Feiertage in Bayern (München) – dieselbe Rechnung wie feiertageJahr() in js/app/termine.js"""
    a, b, c = y % 19, y // 100, y % 100
    d, e, f = b // 4, b % 4, (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    ostern = date(y, (h + l - 7 * m + 114) // 31, (h + l - 7 * m + 114) % 31 + 1)
    o = lambda n: (ostern + timedelta(days=n)).isoformat()
    t = lambda mm, dd: date(y, mm, dd).isoformat()
    return {t(1, 1): "Neujahr", t(1, 6): "Heilige Drei Könige", o(-2): "Karfreitag", o(1): "Ostermontag", t(5, 1): "Tag der Arbeit",
            o(39): "Christi Himmelfahrt", o(50): "Pfingstmontag", o(60): "Fronleichnam", t(8, 15): "Mariä Himmelfahrt",
            t(10, 3): "Tag der Deutschen Einheit", t(11, 1): "Allerheiligen", t(12, 25): "1. Weihnachtstag", t(12, 26): "2. Weihnachtstag"}


def tagesart(d, ferien):
    """so (Sonntag oder Feiertag) | sa | ferien (Mo–Fr in den Schulferien) | fr | mo-do"""
    k = d.isoformat()
    if d.weekday() == 6 or k in feiertage(d.year):
        return "so"
    if d.weekday() == 5:
        return "sa"
    if any(von <= k <= bis for von, bis in ferien):
        return "ferien"
    return "fr" if d.weekday() == 4 else "mo-do"


def ferien_lesen():
    d = lesen(OUT / "ferien.json", {})
    return [(f["von"], f["bis"]) for f in (d.get("ferien") if isinstance(d.get("ferien"), list) else [])
            if isinstance(f, dict) and datum_ok(f.get("von")) and datum_ok(f.get("bis"))]


# ---------- Zählung ----------
def zahl(x):
    """Zahl oder Zahl als Text (so liefert sie die Schnittstelle) -> int"""
    if ganzzahl(x):
        return x
    if isinstance(x, str) and re.fullmatch(r"\s*\d{1,6}\s*", x):
        return int(x)
    raise ValueError("keine Zahl")


def zeit_lesen(s, mit_zone=True):
    """„12.12.2026 17:37“ (Ortszeit) -> datetime (Europe/Berlin bzw. ohne Zone) oder None"""
    m = re.fullmatch(r"\s*(\d{1,2})\.(\d{1,2})\.(\d{4}),?\s+(\d{1,2}):(\d{2})\s*", s) if isinstance(s, str) else None
    if not m:
        return None
    try:
        t = datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)), int(m.group(4)), int(m.group(5)))
    except ValueError:
        return None
    return t.replace(tzinfo=TZ) if mit_zone else t


def prognose_kette(fenster):
    """Prognose des Betreibers -> „JJJJ-MM-TTTHH:MM <Stufen>“: Beginn des ersten 3-h-Fensters, dann je Fenster ein Zeichen
    (g gering, m mittel, h hoch, v voll, ? unbekannt oder fehlend); Ende der Fenster (nur Uhrzeit) wird nicht gebraucht"""
    stufen = {}
    for f in fenster if isinstance(fenster, list) else []:
        start = zeit_lesen(f.get("zeitfenster_start"), mit_zone=False) if isinstance(f, dict) else None
        if start is not None:
            stufen.setdefault(start, BETREIBER_STUFE.get(str(f.get("auslastung") or "").strip().lower(), "?"))
    if not stufen:
        return None
    erst, letzt = min(stufen), max(stufen)
    kette, t = [], erst
    while t <= letzt and len(kette) < 80:
        kette.append(stufen.get(t, "?"))
        t += timedelta(hours=3)
    return erst.strftime("%Y-%m-%dT%H:%M") + " " + "".join(kette)


def antwort_lesen(roh):
    """Antwort der Schnittstelle -> {"belegt", "gesamt", "zeit" (oder None), "p" (Prognose-Kette oder None)}"""
    d = json.loads(roh)
    if not isinstance(d, dict):
        raise ValueError("unerwartete Antwort")
    gesamt, belegt = zahl(d.get("gesamt")), zahl(d.get("belegt"))
    if not 0 < gesamt <= 20_000:
        raise ValueError("Plätze unplausibel")
    return {"belegt": belegt, "gesamt": gesamt, "zeit": zeit_lesen(d.get("zeit")), "p": prognose_kette(d.get("prognose"))}


def gueltig(a, zeit):
    """Wert für den Verlauf brauchbar: Zeit lesbar, höchstens ALT min alt (5 min Vorlauf der Uhr verziehen), belegt plausibel"""
    return (a["zeit"] is not None and timedelta(minutes=-5) <= seit(zeit, a["zeit"]) <= timedelta(minutes=ALT)
            and 0 <= a["belegt"] <= UEBER * a["gesamt"])


def fehlerart(e):
    if isinstance(e, urllib.error.HTTPError):
        return f"HTTP {e.code}"
    if isinstance(e, TimeoutError) or isinstance(getattr(e, "reason", None), TimeoutError):
        return "Zeitüberschreitung"
    if isinstance(e, urllib.error.URLError):
        return "Netz"
    if isinstance(e, (ValueError, TypeError, KeyError)):
        return "Antwort unlesbar"
    return type(e).__name__


def datenstand_fehler(fehler):
    """{Fehlerart: Anzahl} aus abrufen() -> (Fehlerart, HTTP-Status) für den Datenstand: die häufigste Art ohne die Abbrüche"""
    arten = sorted(((n, k) for k, n in fehler.items() if not k.startswith("Abbruch")), key=lambda x: (-x[0], x[1]))
    if not arten:
        return "intern", None
    k = arten[0][1]
    m = re.fullmatch(r"HTTP (\d{3})", k)
    if m:
        return "http", int(m.group(1))
    # sonst Name der Ausnahme – eingebaut (ConnectionResetError) oder aus http.client, ssl, socket (RemoteDisconnected,
    # IncompleteRead, SSLError): Verbindungsfehler sind „netz“, wie datenstand.fehlerart sie einordnet
    art = next((x for x in (getattr(mod, k, None) for mod in (builtins, http.client, ssl, socket, urllib.error)) if isinstance(x, type)), None)
    if k in ("Zeitüberschreitung", "Netz") or (art is not None and issubclass(art, (OSError, http.client.HTTPException))):
        return "netz", None
    return ("format", None) if k == "Antwort unlesbar" else ("intern", None)


def abrufen():
    """-> ({Kennung: Antwort}, {Fehlerart: Anzahl}); Pause zwischen den Abrufen, Abbruch nach FEHLER_FOLGE Fehlern in Folge
    oder nach GESAMT s (der Rest zählt dann als ein Fehler je Anlage)"""
    erg, fehler, folge, start = {}, {}, 0, time.time()
    for i, (kennung, code, *_) in enumerate(ANLAGEN):
        if folge >= FEHLER_FOLGE or time.time() - start > GESAMT:
            grund = f"Abbruch nach {FEHLER_FOLGE} Fehlern in Folge" if folge >= FEHLER_FOLGE else "Abbruch (Zeitlimit)"
            fehler[grund] = len(ANLAGEN) - i
            break
        if i and not TEST:
            time.sleep(PAUSE)
        try:
            roh = (TEST / f"{code}.json").read_text(encoding="utf-8") if TEST else holen(API + urllib.parse.quote(code, safe=""))
            erg[kennung] = antwort_lesen(roh)
            folge = 0
        except Exception as e:
            art = fehlerart(e)
            fehler[art] = fehler.get(art, 0) + 1
            folge += 1
    return erg, fehler


# ---------- Rohverlauf ----------
def monat_datei(monat):
    return OUT / "pr" / f"{monat}.json"


def monat_lesen(monat):
    d = lesen(monat_datei(monat), {})
    d.setdefault("v", 1)
    if not isinstance(d.get("tage"), dict):
        d["tage"] = {}
    return d


def letzte_minute(zeit):
    tag = monat_lesen(zeit.strftime("%Y-%m"))["tage"].get(zeit.strftime("%Y-%m-%d"))
    t = tag.get("t") if isinstance(tag, dict) else None
    return t[-1] if isinstance(t, list) and t and ganzzahl(t[-1]) else None


def mitschreiben(werte, zeit):
    """hängt an den Tag an: t (Minute des Laufs), b {Kennung: [belegt|null]}, g {Kennung: Plätze}, p {Kennung: Prognose,
    einmal je Tag}. werte: {Kennung: {"wert": belegt|None, "gesamt", "p"}} der lesbaren Anlagen; die übrigen bekommen null.
    -> True, wenn etwas gespeichert wurde"""
    monat = zeit.strftime("%Y-%m")
    d = monat_lesen(monat)
    tag = d["tage"].get(zeit.strftime("%Y-%m-%d"))
    tag = tag if isinstance(tag, dict) else {}
    for k, art in (("t", list), ("b", dict), ("g", dict), ("p", dict)):
        if not isinstance(tag.get(k), art):
            tag[k] = art()
    minute = zeit.hour * 60 + zeit.minute
    if tag["t"] and ganzzahl(tag["t"][-1]) and minute - tag["t"][-1] < ABSTAND:
        return False
    neu_p = {k: w["p"] for k, w in werte.items() if w.get("p") and k not in tag["p"]}
    if not any(w["wert"] is not None for w in werte.values()) and not neu_p:
        return False
    n = len(tag["t"])
    tag["t"].append(minute)
    for k in sorted(set(tag["b"]) | {a[0] for a in ANLAGEN} | set(werte)):
        reihe = tag["b"].get(k)
        reihe = reihe[:n] if isinstance(reihe, list) else []
        reihe.extend([None] * (n - len(reihe)))       # Anlage neu oder beschädigte Reihe
        reihe.append(werte[k]["wert"] if k in werte else None)
        tag["b"][k] = reihe
    tag["g"].update({k: w["gesamt"] for k, w in werte.items()})
    tag["p"].update(neu_p)
    d["tage"][zeit.strftime("%Y-%m-%d")] = tag
    schreiben(monat_datei(monat), d)
    return True


# ---------- Ereignisse ----------
def entfernung(a, b):
    """Luftlinie in km zwischen (Breite, Länge) a und b"""
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(h))


def zuordnung(lage):
    """alle Anlagen, deren Bahnhof höchstens RADIUS km vom Ort entfernt ist"""
    return [k for k, _, _, lat, lon in ANLAGEN if entfernung((lat, lon), lage) <= RADIUS]


def klasse(tag, beginn, ende):
    if beginn is None or (ende and ende > tag):
        return "mehrtaegig"
    werktag = tag.weekday() < 5 and tag.isoformat() not in feiertage(tag.year)
    return ("werktag-" if werktag else "wochenende-") + ("abend" if beginn >= 17 * 60 else "tag")


def ereignisse_lesen():
    """data/ereignisse.json -> Liste brauchbarer Events mit zugeordneten Anlagen (ohne Anlage: entfällt)"""
    d = lesen(OUT / "ereignisse.json", {})
    orte = {}
    for name, o in (d.get("orte").items() if isinstance(d.get("orte"), dict) else []):
        if isinstance(o, dict) and all(isinstance(o.get(x), (int, float)) and not isinstance(o.get(x), bool) for x in ("lat", "lon")):
            orte[name] = (float(o["lat"]), float(o["lon"]))
    aus = []
    for e in d.get("liste") if isinstance(d.get("liste"), list) else []:
        try:
            tag = date.fromisoformat(e["tag"])
            ende = date.fromisoformat(e["ende"]) if e.get("ende") else None
            beginn = e.get("beginn")
            if beginn is not None and not (ganzzahl(beginn) and 0 <= beginn < 1440):
                raise ValueError
            if ende and ende < tag or e["ort"] not in orte or not isinstance(e.get("titel"), str):
                raise ValueError
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        anlagen = zuordnung(orte[e["ort"]])
        if not anlagen:
            continue
        ende = ende if ende and ende > tag else None
        tage = [tag + timedelta(days=i) for i in range(min(((ende or tag) - tag).days, 60) + 1)]
        aus.append({"tag": tag, "ende": ende, "beginn": beginn, "ort": e["ort"], "titel": e["titel"][:120],
                    "art": e.get("art") if isinstance(e.get("art"), str) else "sonstiges", "offen": e.get("uhrzeit_offen") is True,
                    "anlagen": anlagen, "tage": tage, "klasse": klasse(tag, beginn, ende)})
    return aus


def gruppe(e):
    """Schlüssel, unter dem die Wirkung eines Events an einer Anlage gemessen wird: (Ort, Klasse); mehrtägige Feste zusätzlich
    mit ihrem Titel ohne Zahlen (Jahr) – ein Fest über Wochen bestimmt so nicht den Stand eines anderen am selben Ort. Messen
    und mehrtägige Shows sind sich ähnlicher und bleiben je Ort beisammen (sonst kämen kaum je genug Tage zusammen)."""
    if e["klasse"] == "mehrtaegig" and e.get("art") == "fest":
        return e["ort"], e["klasse"], " ".join(re.findall(r"[^\W\d_]+", e["titel"].lower()))
    return e["ort"], e["klasse"]


def stand_von(g):
    """belegt | keine | vermutet aus den gemessenen Events einer Gruppe (Ort, Anlage, Klasse)"""
    n, w = (g["n"], g["w"]) if g else (0, 0)
    if n >= BELEGT_N and 5 * w >= 4 * n:
        return "belegt"
    if n >= KEINE_N and 5 * w <= n:
        return "keine"
    return "vermutet"


def uhr(minute):
    return f"{minute // 60:02d}:{minute % 60:02d}"


def stand_text(g, ort, kl):
    stand, n = stand_von(g), g["n"] if g else 0
    if stand == "belegt":
        if 5 * g["k"] >= 4 * n:
            return stand, f"bei {g['k']} von {n} {KLASSEN[kl]} voll, frühestens {uhr(g['frueh'])}"
        return stand, f"bei {g['w']} von {n} {KLASSEN[kl]} deutlich voller als üblich"
    if stand == "keine":
        return stand, f"keine messbare Wirkung ({n} {'Tage' if kl == 'mehrtaegig' else 'Events'})"
    text = f"noch zu wenig gemessen ({g['w']} von {n})" if n else "noch nicht gemessen"
    if ort == ARENA:
        text += " · Betreiber: bei Veranstaltungen in der Arena höhere Auslastung"
    return stand, text


def versatz(e, h):
    """Schlüssel der Event-Kurve für Halbstunde h: mehrtägig die Uhrzeit, sonst der Abstand zum Beginn (auf 30 min)"""
    return h if e["klasse"] == "mehrtaegig" else 30 * math.floor((h - e["beginn"] + 15) / 30)


def ist_voll(p):
    """„voll“ wie auf der Seite: auf ganze Prozent gerundet mindestens STUFEN["v"] (94,6 % zählt als 95 % = voll)"""
    return rund(p) >= STUFEN["v"]


def wirkt_um(i, b, q):
    """wirkt ein Event bei gemessen i gegenüber üblich (Median b, 75-%-Quantil q der Vergleichstage)? Mindestens WIRKT
    Punkte über dem Median oder voll, wo es sonst nicht voll ist – „sonst nicht voll“: auch das 75-%-Quantil nicht voll
    (an einer Pendler-Anlage, deren Spitze je Tag verschieden spät endet, ist ihre Flanke keine Wirkung). Verglichen wird
    auf ganzen Prozent, wie die Seite die Werte zeigt."""
    return rund(i) - rund(b) >= WIRKT or (ist_voll(i) and not ist_voll(q))


def hebt(g, o):
    """hebt das Event (Gruppe g) die Auslastung beim Versatz o über üblich (dieselbe Regel wie „wirkt“, wirkt_um) – mit den
    Medianen über die gemessenen Events: gemessen abs, Median üblich = abs − delta, 75-%-Quantil üblich oben"""
    d, a, q = g["delta"].get(o), g["abs"].get(o), g["oben"].get(o)
    return d is not None and a is not None and q is not None and wirkt_um(a, a - d, q)


def voll_uebergang(punkte, von, bis, oben):
    """erste gemessene Minute in [von, bis), an der ein Event die Anlage füllt – ein echter Übergang ins Volle: voll (ist_voll),
    wo es sonst nicht voll ist (auch das 75-%-Quantil oben der Vergleichstage nicht; ohne Vergleich zählt sie nicht), und seit
    dem letzten vollen Wert des Tages davor (auch vor dem Fenster) fiel die Auslastung mindestens einmal auf UNTER_VOLL – oder
    davor gab es keinen. So zählt weder die durchgehende Pendlerspitze samt ihrer Flanke (auch wenn sie an dem Tag später
    endet als üblich) noch ein Pendeln um 95 %; ein Event, das die Anlage nach der Spitze erneut füllt, schon. Sonst None.
    punkte: [(Minute, %)] des Tages, nach der Minute sortiert"""
    frei = True                         # seit dem letzten vollen Wert deutlich unter voll gewesen (oder noch keiner)
    for t, p in punkte:
        if ist_voll(p):
            if frei and von <= t < bis and not ist_voll(ueblich_um(oben, t, 100.0)):
                return t
            frei = False
        elif rund(p) <= UNTER_VOLL:
            frei = True
    return None


def mess_fenster(e):
    """Halbstunden, in denen ein Event wirkt: beginn − 4 h … beginn + 2 h, mehrtägig 9 … 24 Uhr"""
    if e["klasse"] == "mehrtaegig":
        return [h for h in HALBSTUNDEN if h >= 540]
    return [h for h in HALBSTUNDEN if e["beginn"] - 240 <= h <= e["beginn"] + 120]


def streifen_fenster(e):
    """3-h-Fenster (0 … 7) mit Event: beginn − 3 h … beginn + 1 h; ganztags, mehrtägig oder Uhrzeit offen: 9 … 24 Uhr"""
    if e["klasse"] == "mehrtaegig" or e["offen"]:
        return [3, 4, 5, 6, 7]
    a, b = e["beginn"] - 180, e["beginn"] + 60
    return [w for w in range(8) if w * 180 < b and w * 180 + 180 > a]


# ---------- Auswertung ----------
def quantil(xs, q):
    xs = sorted(xs)
    pos = q * (len(xs) - 1)
    lo = math.floor(pos)
    return xs[lo] + (xs[min(lo + 1, len(xs) - 1)] - xs[lo]) * (pos - lo)


def verteilung(profile):
    """[{h: proz}] -> {h: (median, p25, p75)} für Halbstunden, die mindestens die Hälfte der Tage (mindestens 2) haben"""
    aus = {}
    for h in HALBSTUNDEN:
        xs = [p[h] for p in profile if h in p]
        if xs and len(xs) >= max(2, (len(profile) + 1) // 2):
            aus[h] = (quantil(xs, 0.5), quantil(xs, 0.25), quantil(xs, 0.75))
    return aus


def bei(kurve, m):
    """Wert einer Halbstunden-Kurve {h: x} zur Minute m (zwischen den Nachbarn), außerhalb None"""
    if m in kurve:
        return kurve[m]
    a, b = 30 * (m // 30), 30 * (m // 30) + 30
    if a in kurve and b in kurve:
        return kurve[a] + (kurve[b] - kurve[a]) * (m - a) / 30
    return None


def ueblich_um(kurve, m, sonst=None):
    """üblicher Wert zur Minute m (zwischen den Halbstunden; fehlt die nächste, der Wert der Halbstunde davor), sonst sonst"""
    x = bei(kurve, m)
    return kurve.get(30 * (m // 30), sonst) if x is None else x


def stufe(p):
    p = rund(p)
    return "v" if ist_voll(p) else "m" if p >= STUFEN["m"] else "g"


class Verlauf:
    """Rohverlauf der letzten HALTEN Tage mit Tagesprofilen je Anlage (Halbstunden in % der Plätze, auf 100 gekappt)"""

    def __init__(self, heute):
        self.tage = {}
        for monat in sorted({(heute - timedelta(days=n)).strftime("%Y-%m") for n in range(HALTEN + 1)}):
            for k, v in monat_lesen(monat)["tage"].items():
                if isinstance(v, dict) and datum_ok(k) and 0 <= (heute - date.fromisoformat(k)).days <= HALTEN:
                    self.tage[date.fromisoformat(k)] = v
        self.cache = {}

    def gesamt(self, kennung):
        """Plätze laut jüngstem Tag, der sie nennt"""
        for d in sorted(self.tage, reverse=True):
            g = self.tage[d].get("g")
            if isinstance(g, dict) and ganzzahl(g.get(kennung)) and g[kennung] > 0:
                return g[kennung]
        return None

    def punkte(self, d, kennung, gesamt):
        """[(Minute, %)] eines Tages (nur gültige Werte, auf 100 gekappt)"""
        tag = self.tage.get(d)
        if not isinstance(tag, dict):
            return []
        ts, b, g = tag.get("t"), tag.get("b"), tag.get("g")
        reihe = b.get(kennung) if isinstance(b, dict) else None
        if not isinstance(ts, list) or not isinstance(reihe, list):
            return []
        plaetze = g.get(kennung) if isinstance(g, dict) and ganzzahl(g.get(kennung)) and g[kennung] > 0 else gesamt
        return sorted((t, min(100.0, 100.0 * v / plaetze)) for t, v in zip(ts, reihe)
                      if ganzzahl(t) and ganzzahl(v) and v >= 0 and 0 <= t < 1440)

    def profil(self, d, kennung, gesamt):
        """-> ({Halbstunde: %}, [(Minute, %)]) oder None (weniger als MIN_PUNKTE Halbstunden)"""
        if (d, kennung) in self.cache:
            return self.cache[(d, kennung)]
        pts = self.punkte(d, kennung, gesamt)
        ts, aus = [t for t, _ in pts], {}
        for h in HALBSTUNDEN:
            i = bisect.bisect_right(ts, h)
            vor, nach = (pts[i - 1] if i else None), (pts[i] if i < len(pts) else None)
            if vor and vor[0] == h:
                aus[h] = vor[1]
            elif vor and nach and nach[0] - vor[0] <= LUECKE:
                aus[h] = vor[1] + (nach[1] - vor[1]) * (h - vor[0]) / (nach[0] - vor[0])
            elif vor and h - vor[0] <= NAH:
                aus[h] = vor[1]
            elif nach and nach[0] - h <= NAH:
                aus[h] = nach[1]
        r = (aus, pts) if len(aus) >= MIN_PUNKTE else None
        self.cache[(d, kennung)] = r
        return r


def auffaellig_lauf(ist, ueblich):
    """längste Strecke mit ≥ AUFFAELLIG Punkten über üblich (Median); ab AUFF_DAUER Halbstunden -> (max %, üblich dort)"""
    bestes, lauf = None, []
    for h in list(HALBSTUNDEN) + [None]:
        if h is not None and h in ist and h in ueblich and ist[h] - ueblich[h][0] >= AUFFAELLIG:
            lauf.append(h)
            continue
        if len(lauf) >= AUFF_DAUER:
            spitze = max(lauf, key=lambda x: ist[x])
            if bestes is None or ist[spitze] > bestes[0]:
                bestes = (ist[spitze], ueblich[spitze][0])
        lauf = []
    return bestes


def wirkung(kennung, events, verlauf, art, ev_tage, heute, gesamt):
    """Wirkung der vergangenen Events an einer Anlage je Gruppe (gruppe()): n gemessen, w wirkten, k voll, frueh (erste
    Minute voll), delta/abs/oben (Median über die Events: Abweichung vom Median, Auslastung bzw. 75-%-Quantil üblich je
    Versatz). „Voll“ zählt nur als echter Übergang ins Volle im Fenster, wo es sonst nicht voll ist (voll_uebergang) – an
    einer Pendler-Anlage, die ohnehin bis in den Nachmittag voll ist, ist die Pendlerspitze im Fenster keine Wirkung, auch
    nicht ihre Flanke, wenn sie an dem Tag später endet. Bewusst vorsichtig: Geht die Spitze ohne Einbruch direkt in die
    Füllung durch das Event über (oder beginnt die Füllung vor dem Fenster), gibt es kein „voll“ im Text, auch wenn Prognose
    und Streifen dort voll zeigen (die Anlage ist es ja). Alle Schwellen auf ganzen Prozent (ist_voll, wirkt_um) wie auf der
    Seite."""
    gruppen = {}
    for e in events:
        if kennung not in e["anlagen"] or e["offen"]:
            continue
        fenster = mess_fenster(e)
        for d in e["tage"]:
            if d >= heute or (heute - d).days > HALTEN or not fenster:
                continue
            ist = verlauf.profil(d, kennung, gesamt)
            if not ist:
                continue
            vergleich = lambda weit: [x for x in (d + timedelta(days=i) for i in range(-weit, weit + 1))
                                      if x != d and x < heute and art(x) == art(d) and x not in ev_tage and verlauf.profil(x, kennung, gesamt)]
            umfeld = vergleich(UMFELD)
            if len(umfeld) < MIN_N:                     # zu wenige Tage ohne Event nah dran: die nächstgelegenen bis ±UMFELD_WEIT
                umfeld = sorted(vergleich(UMFELD_WEIT), key=lambda x: (abs((x - d).days), x))[:MIN_N]
            if len(umfeld) < MIN_N:
                continue
            basis = verteilung([verlauf.profil(x, kennung, gesamt)[0] for x in umfeld])
            oben = {h: x[2] for h, x in basis.items()}  # 75-%-Quantil der Vergleichstage
            paare = [(h, ist[0][h], basis[h][0], basis[h][2]) for h in fenster if h in ist[0] and h in basis]
            if 2 * len(paare) < len(fenster):
                continue                                # zu wenig gemessen
            wirkt = any(wirkt_um(i, b, q) for _, i, b, q in paare)
            voll = voll_uebergang(ist[1], fenster[0], fenster[-1] + 30, oben)
            g = gruppen.setdefault(gruppe(e), {"n": 0, "w": 0, "k": 0, "frueh": None, "delta": {}, "abs": {}, "oben": {}})
            g["n"] += 1
            g["w"] += 1 if wirkt else 0
            if voll is not None:
                g["k"] += 1
                g["frueh"] = voll if g["frueh"] is None else min(g["frueh"], voll)
            for h, i, b, q in paare:
                o = versatz(e, h)
                g["delta"].setdefault(o, []).append(i - b)
                g["abs"].setdefault(o, []).append(i)
                g["oben"].setdefault(o, []).append(q)
    for g in gruppen.values():
        for x in ("delta", "abs", "oben"):
            g[x] = {o: quantil(l, 0.5) for o, l in g[x].items()}
    return gruppen


def betreiber_muster(verlauf, kennung, heute):
    """{(Tag, Fenster 0…7): Stufe} aus der jüngsten festgehaltenen Prognose des Betreibers (höchstens 7 Tage alt)"""
    for d in sorted((x for x in verlauf.tage if 0 <= (heute - x).days < TAGE), reverse=True):
        p = verlauf.tage[d].get("p")
        kette = p.get(kennung) if isinstance(p, dict) else None
        m = re.fullmatch(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}) ([gmhv?]+)", kette) if isinstance(kette, str) else None
        if not m:
            continue
        try:
            start = datetime.fromisoformat(m.group(1))
        except ValueError:
            continue
        aus = {}
        for i, c in enumerate(m.group(2)):
            t = start + timedelta(hours=3 * i)
            if t.hour % 3 == 0 and t.minute == 0:
                aus[(t.date(), t.hour // 3)] = STREIFEN.get(c, "?")
        return aus
    return {}


def anlage_auswerten(kennung, name, gesamt, zeit, antwort, alt_jetzt, verlauf, art, events):
    heute, minute = zeit.date(), zeit.hour * 60 + zeit.minute
    ev_tage = {}
    for e in events:
        if kennung in e["anlagen"]:
            for d in e["tage"]:
                ev_tage.setdefault(d, []).append(e)
    profil = lambda d: verlauf.profil(d, kennung, gesamt)
    gruppen = wirkung(kennung, events, verlauf, art, ev_tage, heute, gesamt)
    # Event-Tage: Tage mit einem Event, dessen Wirkung an dieser Anlage nicht nachweislich fehlt (Stand „keine“)
    wirksam = {d for d, l in ev_tage.items() if any(stand_von(gruppen.get(gruppe(e))) != "keine" for e in l)}
    # Tage gleicher Tagesart der letzten FENSTER Tage (ohne heute, ohne Event-Tage), auffällige heraus
    roh = {a: [] for a in TAGESARTEN}
    for i in range(1, FENSTER + 1):
        d = heute - timedelta(days=i)
        if d not in wirksam and profil(d):
            roh[art(d)].append(d)
    auff = {}
    for tage in roh.values():
        for d in tage:
            andere = [x for x in tage if x != d]
            if len(andere) >= MIN_N:
                r = auffaellig_lauf(profil(d)[0], verteilung([profil(x)[0] for x in andere]))
                if r:
                    auff[d] = r
    stat = {}
    for a, tage in roh.items():
        tage = [d for d in tage if d not in auff]
        v = verteilung([profil(d)[0] for d in tage]) if len(tage) >= MIN_N else {}
        stat[a] = {"n": len(tage), "tage": tage, "v": v, "med": {h: x[0] for h, x in v.items()}}

    def belegte(d):
        """Events am Tag d mit belegter Wirkung (Uhrzeit bekannt) und ihre Gruppe"""
        return [(e, gruppen[gruppe(e)]) for e in ev_tage.get(d, [])
                if not e["offen"] and stand_von(gruppen.get(gruppe(e))) == "belegt"]

    def tageswerte(d):
        """{Halbstunde: %} eines Tages: üblich der Tagesart (ab MIN_N Tagen) + belegte Event-Wirkung, nur wo das Event über
        üblich hebt (hebt()); ohne „üblich“ die Auslastung bei belegten Events (Median), ebenso nur wo das Event hebt – sonst
        stünde etwa die Pendlerspitze einer Anlage, die ohnehin bis in den Nachmittag voll ist, oder deren Flanke, wenn sie
        je Tag verschieden spät endet, als Event-Wirkung da"""
        s, werte = stat[art(d)], {}
        if s["n"] >= MIN_N:
            werte = dict(s["med"])
            for e, g in belegte(d):
                for h in HALBSTUNDEN:
                    o = versatz(e, h)
                    if h in s["med"] and hebt(g, o):
                        werte[h] = max(werte[h], s["med"][h] + g["delta"][o])
        else:
            for e, g in belegte(d):
                for h in HALBSTUNDEN:
                    o = versatz(e, h)
                    if hebt(g, o):
                        werte[h] = max(werte.get(h, 0), g["abs"][o])
        return {h: max(0.0, min(100.0, x)) for h, x in werte.items()}

    # jetzt: Wert dieses Laufs (auch wenn zu alt für den Verlauf – die Seite zeigt dann „keine Angabe (Stand …)“),
    # sonst der vorige, solange er höchstens 6 h alt ist
    heute_pts = verlauf.punkte(heute, kennung, gesamt)
    jetzt_wert = None
    if antwort and antwort["zeit"] is not None and 0 <= antwort["belegt"] <= UEBER * antwort["gesamt"] \
            and timedelta(minutes=-5) <= seit(zeit, antwort["zeit"]) <= timedelta(hours=6):
        belegt = min(antwort["belegt"], antwort["gesamt"])
        proz = 100.0 * belegt / antwort["gesamt"]
        trend = None
        if gueltig(antwort, zeit):
            ref = [(t, p) for t, p in heute_pts if minute - 45 <= t <= minute - 20]
            if ref:
                diff = proz - min(ref, key=lambda x: abs(minute - 30 - x[0]))[1]
                trend = "auf" if diff >= 3 else "ab" if diff <= -3 else "gleich"
        jetzt_wert = {"zeit": iso(antwort["zeit"]), "belegt": belegt, "frei": antwort["gesamt"] - belegt, "proz": rund(proz), "trend": trend}
    elif isinstance(alt_jetzt, dict):
        try:
            if timedelta(minutes=-5) <= seit(zeit, datetime.fromisoformat(alt_jetzt["zeit"])) <= timedelta(hours=6):
                jetzt_wert = alt_jetzt
        except (KeyError, TypeError, ValueError):
            pass

    s = stat[art(heute)]
    eigen = s["n"] >= MIN_N
    heute_werte = tageswerte(heute)
    # Prognose: üblich + belegte Event-Wirkung + Abweichung von jetzt (läuft über ABKLINGEN min aus); die Abweichung zählt
    # gegen das Erwartete samt Event-Wirkung – sonst stünde die Wirkung, die der jetzige Wert schon zeigt, doppelt darin
    abw, erwartet = 0.0, bei(heute_werte, minute)
    erwartet = bei(s["med"], minute) if erwartet is None else erwartet
    if antwort and gueltig(antwort, zeit) and eigen and erwartet is not None:
        abw = min(100.0, 100.0 * antwort["belegt"] / antwort["gesamt"]) - erwartet
    prognose = []
    if eigen or heute_werte:
        for h in HALBSTUNDEN:
            if h > minute and h in heute_werte:
                x = heute_werte[h] + (abw * max(0.0, 1 - (h - minute) / ABKLINGEN) if eigen else 0)
                prognose.append([h, rund(max(0.0, min(100.0, x)))])
    voll_ab = [next(t for t, p in profil(d)[1] if ist_voll(p)) for d in s["tage"] if any(ist_voll(p) for _, p in profil(d)[1])]
    voll = {"ab": rund(quantil(voll_ab, 0.5)), "k": len(voll_ab), "n": s["n"]} if eigen and voll_ab else None
    sicher_bis = None
    if eigen:
        sicher_bis = next((h - 30 for h in HALBSTUNDEN if h in s["v"] and s["v"][h][2] >= SICHER), 1440)

    # 7-Tage-Streifen und 4-Wochen-Ausblick
    muster = betreiber_muster(verlauf, kennung, heute)
    tage, ausblick = [], []
    for i in range(max(TAGE, AUSBLICK)):
        d = heute + timedelta(days=i)
        st = stat[art(d)]
        werte = tageswerte(d)
        punkte = list(werte.items())
        if i == 0:                                      # heute: bisher gemessen, dann die Prognose
            punkte = list(heute_pts) + ([(h, x) for h, x in prognose] if prognose else [(h, x) for h, x in werte.items() if h > minute])
        fenster_ev = sorted({w for e in ev_tage.get(d, []) for w in streifen_fenster(e)})
        if i < TAGE:
            if st["n"] >= MIN_N:
                q = "eigen"
                f = []
                for w in range(8):
                    im = lambda reihe: [x for t, x in reihe if w * 180 <= t < w * 180 + 180]
                    xs = im(punkte) or im(werte.items())  # heute ohne Messung im Fenster: üblich
                    f.append(stufe(max(xs)) if xs else "?")
            elif any(dd == d for dd, _ in muster):
                q = "betreiber"
                f = [muster.get((d, w), "?") for w in range(8)]
                for w in range(8):                      # belegte Event-Wirkung hebt das Muster an
                    xs = [x for t, x in werte.items() if w * 180 <= t < w * 180 + 180]
                    if xs and f[w] != "?" and "gmv".index(stufe(max(xs))) > "gmv".index(f[w]):
                        f[w] = stufe(max(xs))
            else:
                q, f = "keine", ["?"] * 8
            for e in ev_tage.get(d, []):                # Event ohne belegte Wirkung: „?“ statt „gering“
                if stand_von(gruppen.get(gruppe(e))) == "vermutet" or e["offen"]:
                    for w in streifen_fenster(e):
                        if f[w] == "g":
                            f[w] = "?"
            tage.append({"tag": d.isoformat(), "f": f, "q": q, "e": fenster_ev})
        if i < AUSBLICK:
            if st["n"] >= MIN_N and punkte:
                ausblick.append({"tag": d.isoformat(), "s": stufe(max(x for _, x in punkte)), "q": "eigen", "e": d in ev_tage})
            else:
                ausblick.append({"tag": d.isoformat(), "s": "?", "q": "keine", "e": d in ev_tage})

    auffaellig = [{"tag": d.isoformat(), "proz": rund(r[0]), "ueblich": rund(r[1])}
                  for d, r in sorted(auff.items()) if (heute - d).days <= AUFF_TAGE and d not in ev_tage]   # nur ohne bekanntes Event
    return {"name": name, "seite": SEITE + kennung, "gesamt": gesamt, "jetzt": jetzt_wert,
            "heute": [[t, rund(p)] for t, p in heute_pts], "tagesart": art(heute),
            "ueblich": {"n": s["n"], "kurve": [[h, rund(m), rund(a), rund(b)] for h, (m, a, b) in sorted(s["v"].items())] if eigen else []},
            "prognose": prognose, "voll": voll, "sicher_bis": sicher_bis, "tage": tage, "ausblick": ausblick,
            "auffaellig": auffaellig}, gruppen


def auswerten(zeit, neu, alt):
    heute = zeit.date()
    ferien = ferien_lesen()
    art = lru_cache(maxsize=None)(lambda d: tagesart(d, ferien))
    verlauf = Verlauf(heute)
    events = ereignisse_lesen()
    alt_anlagen = alt.get("anlagen") if isinstance(alt.get("anlagen"), dict) else {}
    anlagen, gruppen = {}, {}
    for kennung, _, name, _, _ in ANLAGEN:
        gesamt = neu[kennung]["gesamt"] if kennung in neu else verlauf.gesamt(kennung)
        if not gesamt:
            continue                                    # noch nie gezählt
        vor = alt_anlagen.get(kennung) if isinstance(alt_anlagen.get(kennung), dict) else {}
        anlagen[kennung], gruppen[kennung] = anlage_auswerten(kennung, name, gesamt, zeit, neu.get(kennung), vor.get("jetzt"),
                                                              verlauf, art, events)
    ereignisse = []
    for e in events:
        if (e["ende"] or e["tag"]) < heute or (e["tag"] - heute).days >= VORSCHAU:
            continue
        zu = {}
        for k in e["anlagen"]:
            if k in anlagen:
                g = gruppen[k].get(gruppe(e))
                stand, text = stand_text(g, e["ort"], e["klasse"])
                zu[k] = {"stand": stand, "text": text}
        if zu:
            ereignisse.append({"tag": e["tag"].isoformat(), "beginn": e["beginn"], "ende": e["ende"].isoformat() if e["ende"] else None,
                               "ort": e["ort"], "titel": e["titel"], "art": e["art"], "uhrzeit_offen": e["offen"], "anlagen": zu})
    ereignisse.sort(key=lambda x: (x["tag"], -1 if x["beginn"] is None else x["beginn"], x["ort"], x["titel"]))
    return {"v": 1, "stand": iso(zeit), "quelle": QUELLE, "stufen": dict(STUFEN), "anlagen": anlagen, "ereignisse": ereignisse}


def main():
    zeit = jetzt()
    alt = lesen(OUT / "pr.json", {})
    letzte = letzte_minute(zeit)
    neu = {}
    # Datenstand (data/quellen.json): „pr“ gilt als gelungen ab einer Anlage mit gültigem Wert; nur veraltete Zeiten
    # -> „zu_alt“, sonst unbrauchbar -> „format“; gar keine Antwort -> die häufigste Fehlerart der Abrufe. Der Versuch bleibt
    # offen, bis pr.json geschrieben ist – stürzt die Auswertung danach ab, steht dort kein Erfolg, sondern „intern“.
    with contextlib.ExitStack() as stapel:
        if letzte is not None and zeit.hour * 60 + zeit.minute - letzte < ABSTAND:
            if alt.get("v") == 1:
                print(f"letzter Wert jünger als {ABSTAND} min – nichts abgefragt, nichts geschrieben")
                return
        else:
            abruf = stapel.enter_context(datenstand.Abruf("pr", zeit, OUT, test=TEST is not None))
            neu, fehler = abrufen()
            werte = {k: {"wert": a["belegt"] if gueltig(a, zeit) else None, "gesamt": a["gesamt"], "p": a["p"]} for k, a in neu.items()}
            ok = sum(1 for w in werte.values() if w["wert"] is not None)
            print(f"P+R: {len(ANLAGEN)} Anlagen – {ok} gültige Werte, {len(neu) - ok} ohne gültigen Wert (zu alt oder unplausibel),",
                  sum(fehler.values()), "Fehler")
            if fehler:
                print("Fehlerarten:", ", ".join(f"{k} ×{n}" for k, n in sorted(fehler.items())))
            if not neu:
                abruf.fehler(*datenstand_fehler(fehler))
                raise SystemExit("keine Anlage lesbar – alte Daten bleiben")
            if ok:
                abruf.ok(anzahl=ok, hinweis=f"{ok} von {len(ANLAGEN)} Anlagen mit gültigem Wert" if ok < len(ANLAGEN) else None)
            else:
                abruf.fehler("zu_alt" if any(a["zeit"] is not None and seit(zeit, a["zeit"]) > timedelta(minutes=ALT) for a in neu.values()) else "format")
            gespeichert = mitschreiben(werte, zeit)
            print("Rohverlauf:", "Wert gespeichert" if gespeichert else "nichts Gültiges – nichts gespeichert")
            if not gespeichert and alt.get("v") == 1:
                print("nichts Neues – nichts geschrieben")
                return
        daten = auswerten(zeit, neu, alt)
        schreiben(OUT / "pr.json", daten)
        print("gespeichert:", len(daten["anlagen"]), "Anlagen,", len(daten["ereignisse"]), "Ereignisse in den nächsten", VORSCHAU, "Tagen")


if __name__ == "__main__":
    main()
