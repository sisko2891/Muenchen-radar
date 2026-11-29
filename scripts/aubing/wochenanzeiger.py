"""Münchner Wochenanzeiger: Schlagzeilen aus dem Stadtbezirk 22 (Aubing-Lochhausen-Langwied-Freiham).

Quelle sind die sechs Ortsseiten /orte/... (Aubing, Neuaubing, Freiham, Lochhausen, Langwied, Westkreuz). Sie werden
serverseitig gerendert (Angular) und tragen alle Vorschauen als JSON im Block <script id="ng-state">: Überschrift,
Link, Zeitstempel, Orts-Schlagwörter, Unterzeile und Vorspann. Ausgegeben werden nur Überschrift, Link und Datum.
Unterzeile und Vorspann dienen allein der Einordnung (Ort, Kategorie, Werbung); sie werden weder ausgegeben noch
in merk gespeichert.

Rückfall je Ort: der RSS-Feed, den die Ortsseite selbst anbietet (ohne Orts-Schlagwörter, darum strenger gefiltert:
Ortsname in Überschrift/Vorspann oder schon früher über ein Schlagwort bestätigt), danach der letzte gute Stand aus
merk (höchstens 48 Stunden alt). Verlosungen und gesponserte Beiträge tragen in den Vorschauen meist kein Kennzeichen;
darum wird alle 6 Stunden auch die Seite /gewinnspiele gelesen und deren Artikel-IDs werden verworfen.

robots.txt gibt es nicht (die Adresse liefert mit Status 200 die „Seite nicht gefunden“-Seite), es gilt keine Sperre.
„max-snippet“ der Ortsseiten ist nur die Länge ihrer meta description (CMS-Automatik); gezeigt werden ohnehin nur
Überschriften (live höchstens rund 90 Zeichen), Abrufe: 6 Ortsseiten je Lauf, /gewinnspiele alle 6 Stunden.
"""
import json
import re
import time
from datetime import datetime, timedelta
from urllib.parse import quote, urlsplit

import gemeinsam as g

NAME = "Wochenanzeiger"
# Die Quelle bringt nur wenige Bezirksmeldungen pro Woche; ein Abruf je Stundenlauf reicht. 55 statt 60 Minuten,
# damit ein Lauf, den der Zeitplan ein paar Minuten früher startet, nicht übersprungen wird.
INTERVALL = 55 * 60
PAUSE = 1.0                         # Sekunden zwischen zwei Abrufen
MAX_TAGE = 120
MAX_EINTRAEGE = 30
GEWINNSPIEL_INTERVALL = 6 * 3600    # /gewinnspiele höchstens alle 6 Stunden
VORRAT_STUNDEN = 48                 # so alt darf der gemerkte Stand eines Ortes höchstens sein
MAX_FEHLER_FOLGE = 3                # so viele Abruffehler hintereinander → Rest nicht mehr abfragen
MAX_MERK = 45000                    # Bytes (JSON)

BASIS = "https://www.wochenanzeiger.de"
HOSTS = ("wochenanzeiger.de",)
GEWINNSPIELE = BASIS + "/gewinnspiele"

# Ortsseiten des Bezirks 22. Klammern kodiert schreiben: „(“ unkodiert antwortet mit 307 auf die kodierte Form.
ORTE = {
    "Aubing": "/orte/Aubing-%28M%C3%BCnchen%29",
    "Neuaubing": "/orte/Neuaubing",
    "Freiham": "/orte/Freiham",
    "Lochhausen": "/orte/Lochhausen-%28M%C3%BCnchen%29",
    "Langwied": "/orte/Langwied-%28M%C3%BCnchen%29",
    "Westkreuz": "/orte/Westkreuz",
}
# RSS-Feeds genau so, wie die Ortsseiten sie per <link rel="alternate"> anbieten (path = Base64 des Seitenpfads)
RSS = {
    "Aubing": BASIS + "/api/content/public/rss?path=L29ydGUvYXViaW5nLSUyOG0lYzMlYmNuY2hlbiUyOQ==",
    "Neuaubing": BASIS + "/api/content/public/rss?path=L29ydGUvbmV1YXViaW5n",
    "Freiham": BASIS + "/api/content/public/rss?path=L29ydGUvZnJlaWhhbQ==",
    "Lochhausen": BASIS + "/api/content/public/rss?path=L29ydGUvbG9jaGhhdXNlbi0lMjhtJWMzJWJjbmNoZW4lMjk=",
    "Langwied": BASIS + "/api/content/public/rss?path=L29ydGUvbGFuZ3dpZWQtJTI4bSVjMyViY25jaGVuJTI5",
    "Westkreuz": BASIS + "/api/content/public/rss?path=L29ydGUvd2VzdGtyZXV6",
}

NGSTATE_RE = re.compile(r"<script\b[^<>]{0,2000}\bid\s*=\s*[\"']?ng-state\b[\"']?[^<>]{0,2000}>(.*?)</script\s*>", re.S | re.I)
UUID_RE = re.compile(r"cnt-id-ps-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![0-9a-f])", re.I)
ALT_RE = re.compile(r"^(?:https?://(?:www\.)?wochenanzeiger\.de)?/((?:mwa)?\d{1,9})/?$", re.I)  # Altartikel: /167911
MOJI_RE = re.compile("Ã[\u0080-¿„–—œŸ]")  # UTF-8, als Latin-1/cp1252 gelesen („GrÃ¼nen“)

# ---- Kategorie (Überschrift + Unterzeile breit, Vorspann nur mit deutlichen Wörtern) ----
BLAULICHT_RE = re.compile(
    r"\w+brand\b|\w+brände|\w*unfall\b|\w*unfälle\b|\bprallt|\bgeprallt|\bzusammenstoß|\bkollision|\büberschl[au]g"
    r"|\bkontrolle verloren|\bverunglückt|\bgetötet|\bgeplündert|\bentwendet|\berbeut|\bgeraubt|\bausgeraubt"
    r"|\büberfallen|\bstehlen|\bstiehlt|\bsexuelle[rnm]? missbrauch|\bbrandstift|\bzeugen gesucht|\btatverdächtig"
    r"|\bertrunken|\bertrinkt|\bwaffe\b|\bgelöscht\b|\bpolizeibericht|\beingebrochen|\bfestgenommen", re.I)
# Im Vorspann nur Wörter für ein Ereignis – „Polizei“ oder „Feuerwehr“ allein fallen auch in Haushalts- oder
# Ortstermin-Meldungen („Vertreter … der Polizei und des Baureferats“).
BLAULICHT_VORSPANN_RE = re.compile(
    r"\bpolizei\w* (?:ermittelt|sucht|bittet|fahndet|nahm|stellte|konnte|wurde (?:gerufen|alarmiert))"
    r"|\bpolizeiinspektion \d|\bermittelt (?:wegen|gegen)\b|\bkripo\b|\bstaatsanwaltschaft|\btatverdächtig"
    r"|\bfestgenommen|\bfestnahme|\bmit einer waffe|\bbedroht (?:den|die|das|ihn|sie|einen|eine)\b|\berbeut"
    r"|\bgeraubt|\bausgeraubt|\bgestohlen|\bentwendet|\beingebrochen|\beinbrecher|\bflüchtet(?:e|en)?\b"
    r"|\bfahrerflucht|\bunfallflucht|\b(?:schwer|leicht|lebensgefährlich|tödlich) verletzt|\brettungshubschrauber"
    r"|\bfeuerwehr\w* (?:löscht|rückt|musste|konnte|befreit|rettet|war mit)|\bbrandstiftung|\bin brand\b"
    r"|\bangefahren|\bzeugen (?:werden gebeten|gesucht)|\btaucher\b|\bertrunken|\bins krankenhaus\b", re.I)
RATHAUS_RE = re.compile(
    r"\bstadtrat|\bstadträt|\bbezirksausschu|\bbürgerversammlung|(?<!pasinger )\brathaus\b(?!\s+pasing)"
    r"|\boberbürgermeister|\bbürgermeisterin?\b|\b(?:bau|planungs|mobilitäts|kreisverwaltungs|kommunal|sozial|kultur"
    r"|gesundheits|umwelt|klima\w*|bildungs|wirtschafts)referat|\breferat für\b|\bstadtverwaltung|\bbebauungsplan"
    r"|\bflächennutzungsplan|\b\w*fraktion\b|\bkommunalwahl|\bstadtbezirks? 22\b|\b22\. stadtbezirk", re.I)
BA_RE = re.compile(r"\bBA(?:[- ]?22)?\b")                                  # Groß geschrieben: Bezirksausschuss
PARTEI_RE = re.compile(r"\b(?:CSU|SPD|Grünen?|FDP|ÖDP|FW|Freie Wähler|Linke|AfD|Volt)\b[^.:?!]{0,60}?"
                       r"\b(?:forder\w*|beantrag\w*|Antrag\w*|wünsch\w*|verlang\w*|kritisier\w*)")
RATHAUS_VORSPANN_RE = re.compile(
    r"\bstadtrat(?:es|s)?\b|\bstadtrats\w+|\bbezirksausschu\w*|\bBA[- ]?22\b|\bbürgerversammlung"
    r"|\b(?:bau|planungs|mobilitäts|kreisverwaltungs|kommunal|sozial|gesundheits|umwelt|bildungs)referat\w*"
    r"|\breferat für (?:stadtplanung|klima|bildung|arbeit)|\bmünchner rathaus|\boberbürgermeister\w*", re.I)
RATHAUS_NICHT_RE = re.compile(r"förder|unterstütz|finanzier|zuschuss|spons|dank|schirmherr", re.I)

# ---- Werbung, Verlosungen, gesponserte Beiträge ----
# „Anzeige“ nur als Kennzeichnung am Anfang oder in Klammern – sonst fiele „Strafanzeige …“ mit heraus.
WERBUNG_RE = re.compile(
    r"sonderveröffentlichung|advertorial|\bsponsored\b|\bgesponsert|\bpromotion\b|\bverlosung|\bverlost\b"
    r"|\bverlosen\b|\bgewinnspiel|\bzu gewinnen\b|\bgewinnen sie\b|\bfreikarten|\bin kooperation mit\b"
    r"|\bpräsentiert von\b|\bpowered by\b|\bmit freundlicher unterstützung|\bpartnerinhalt|\bverlagsbeilage"
    r"|\bverlagsthema|[\[(]\s*(?:anzeige|werbung|sponsored)\s*[\])]", re.I)
WERBUNG_ANFANG_RE = re.compile(r"^\s*(?:anzeige|werbung|anz\.|pr)\s*(?:[:|–—-]|$)", re.I)
WERBUNG_VORSPANN_RE = re.compile(
    r"\bwochenanzeiger verlost|\bverlost der (?:münchner )?wochenanzeiger|\bwir verlosen|\bverlosen wir"
    r"|\bgewinnen sie\b|\bmitmachen und gewinnen|\bteilnahmebedingungen|\bsonderveröffentlichung|\badvertorial"
    r"|\bsponsored\b|\bgesponsert|[\[(]\s*anzeige\s*[\])]|\bpräsentiert von\b|\bpartnerinhalt", re.I)
WERBUNG_SLUG_RE = re.compile(
    r"(?:^|-)(?:gewinnspiel\w*|verlosung|sonderveroeffentlichung|advertorial|sponsored|anzeige|freikarten)(?:-|$)"
    r"|^(?:werbung|zu-gewinnen|wir-verlosen)-|-zu-gewinnen(?:-|$)")
WERBUNG_RESSORT_RE = re.compile(r"anzeige|sonderveröffentlichung|gewinnspiel|promotion|advertorial|partnerinhalt"
                                r"|verlagsbeilage|verlagsthema|sonderthem", re.I)
FIRMA_RE = re.compile(r"\bmit (?:der |dem )?[A-ZÄÖÜ][\w&.'’-]*(?: [A-ZÄÖÜ&][\w&.'’-]*){0,3} "
                      r"(?:GmbH|AG|KG|SE|OHG|GbR|e\.\s?K\.|& Co\b)")
# Sponsorzeile „Adventskranz selber basteln mit Ferrero“: Firmenname am Ende, im Vorspann mehrfach und mit Produkt
SPONSOR_RE = re.compile(r"\bmit ([A-ZÄÖÜ][\w&'’.-]*\w)\s*[.!]?\s*$")
LOKALE_NAMEN = {"grete", "ubo9", "bergson", "boom", "feierwerk", "asz", "musik", "kindern", "kinder", "familie"}

# ---- Privatpersonen (zusätzlich zu g.privat) ----
NAME_RE = re.compile(r"\b\d{1,3}-[Jj]ährige[rnm]?\s+[A-ZÄÖÜ][a-zäöüß]+(?:-[A-ZÄÖÜ][a-zäöüß]+)?\s+[A-ZÄÖÜ][a-zäöüß]{2,}")
NAME_ALTER_RE = re.compile(r"\b[A-ZÄÖÜ][a-zäöüß]+(?:-[A-ZÄÖÜ][a-zäöüß]+)? [A-ZÄÖÜ][a-zäöüß]{2,} \(\d{1,3}\)")
VERMISST_RE = re.compile(r"\bvermisst", re.I)     # Vermisstenmeldungen nennen fast immer den Namen


# ======================================================================================== Hilfen

def _text(x):
    """bytes/None → str; als Latin-1/cp1252 gelesenes UTF-8 wird repariert."""
    s = g.text(x)
    if len(MOJI_RE.findall(s[:300000])) >= 3:
        for kod in ("cp1252", "latin-1"):
            try:
                return s.encode(kod).decode("utf-8")
            except UnicodeError:
                pass
    return s


def _str(x):
    return x if isinstance(x, str) else ""


def _zahl(x):
    try:
        return float(x) if isinstance(x, (int, float, str)) else 0.0
    except ValueError:
        return 0.0


def _kennung(link):
    """Artikel-ID aus dem Link (neu: UUID, alt: Nummer) oder None, wenn es kein Artikellink ist."""
    if not isinstance(link, str):
        return None
    link = link.strip()
    m = UUID_RE.search(link)
    if m:
        return m.group(1).lower()
    m = ALT_RE.match(link)
    return m.group(1).lower() if m else None


def _adresse(link):
    u = g.absolut(link, BASIS + "/", HOSTS)
    if u and not u.isascii():
        u = quote(u, safe=":/?&=%#~+-_.,;@!$'()*")
    return u


def _datum_ok(d):
    try:
        datetime.strptime(d, "%Y-%m-%d")
        return 2000 <= int(d[:4]) <= 2100
    except (TypeError, ValueError):
        return False


def _datum(create, info):
    """createTimeAsDate („2026-11-18T13:36:19.595+00:00“), sonst dateInfo („18.11.2026 14:36 Uhr“, Ortszeit)."""
    if isinstance(create, str) and create.strip():
        d = g.iso_lesen(create)
        if d and (len(d) > 10 or _datum_ok(d)):
            return d
    m = re.search(r"(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\D{1,3}(\d{1,2})[:.](\d{2}))?", _str(info))
    if not m:
        return None
    tag, mon, jahr, std, mi = m.groups()
    try:
        if std is None:
            d = f"{int(jahr):04d}-{int(mon):02d}-{int(tag):02d}"
            return d if _datum_ok(d) else None
        return g.iso(datetime(int(jahr), int(mon), int(tag), int(std), int(mi), tzinfo=g.BERLIN))
    except (ValueError, OverflowError):
        return None


def _zeit(s):
    """ISO-Zeit aus merk → datetime mit Zeitzone, sonst None."""
    try:
        dt = datetime.fromisoformat(s)
        return dt if dt.tzinfo is not None else None
    except (TypeError, ValueError):
        return None


def _sortwert(d):
    if not d:
        return float("-inf")
    try:
        dt = datetime.fromisoformat(d)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=g.BERLIN)
        return dt.timestamp()
    except (TypeError, ValueError, OverflowError):
        return float("-inf")


def _norm(t):
    return re.sub(r"[^a-z0-9äöüß]+", "", _str(t).casefold())


def _jetzt(jetzt):
    if isinstance(jetzt, datetime):
        return (jetzt if jetzt.tzinfo else jetzt.replace(tzinfo=g.BERLIN)).astimezone(g.BERLIN)
    return datetime.now(g.BERLIN)


def _grenze(jetzt):
    return (_jetzt(jetzt) - timedelta(days=MAX_TAGE)).date().isoformat() if jetzt is not None else ""


# ======================================================================================== Einordnung

def kategorie(titel, unter="", vorspann=""):
    """Blaulicht vor Rathaus vor Nachrichten. Der Vorspann zählt nur mit deutlichen Wörtern."""
    titel, unter, vorspann = _str(titel), _str(unter), _str(vorspann)
    kopf = f"{titel} | {unter}"
    if (g.kategorie(titel) == "blaulicht" or g.BLAULICHT_RE.search(unter) or BLAULICHT_RE.search(kopf)
            or BLAULICHT_VORSPANN_RE.search(vorspann)):
        return "blaulicht"
    if RATHAUS_RE.search(kopf) or BA_RE.search(kopf) or PARTEI_RE.search(kopf):
        return "rathaus"
    for m in RATHAUS_VORSPANN_RE.finditer(vorspann):
        if not RATHAUS_NICHT_RE.search(vorspann[max(0, m.start() - 50):m.start()]):
            return "rathaus"
    return g.kategorie(titel, "nachrichten")


def _sponsor(titel, unter, vorspann):
    for s in (titel, unter):
        m = SPONSOR_RE.search(s)
        if not m:
            continue
        wort = m.group(1)
        if len(wort) < 3 or wort.lower() in LOKALE_NAMEN or g.ort(wort):
            continue
        treffer = list(re.finditer(r"\b" + re.escape(wort) + r"\b( [A-ZÄÖÜ]\w+)?", vorspann))
        if len(treffer) >= 2 and any(t.group(1) for t in treffer):
            return True
    return False


def ist_werbung(titel, unter="", vorspann="", link="", ressorts=()):
    titel, unter, vorspann = _str(titel), _str(unter), _str(vorspann)
    if g.werbung(titel, _str(link)) or g.werbung(unter):
        return True
    for s in (titel, unter):
        if WERBUNG_RE.search(s) or WERBUNG_ANFANG_RE.search(s) or FIRMA_RE.search(s):
            return True
    if WERBUNG_VORSPANN_RE.search(vorspann):
        return True
    if any(WERBUNG_RESSORT_RE.search(_str(r)) for r in ressorts or ()):
        return True
    try:
        slug = urlsplit(_str(link)).path.strip("/").split("/")[0].lower()
    except ValueError:
        slug = ""
    return bool(WERBUNG_SLUG_RE.search(slug)) or _sponsor(titel, unter, vorspann)


def ist_privat(titel):
    t = _str(titel)
    return g.privat(t) or bool(NAME_RE.search(t) or NAME_ALTER_RE.search(t) or VERMISST_RE.search(t))


def im_bezirk(orte, titel="", unter="", vorspann=""):
    """Orts-Schlagwort aus Bezirk 22 oder ein Ortsname in Überschrift, Unterzeile oder Vorspann (g.ort)."""
    return any(g.ort(o) for o in orte or () if isinstance(o, str)) or g.ort(titel, unter, vorspann)


# ======================================================================================== Parser

def _vorschauen(o):
    """Alle Artikel-Vorschauen im ng-state, egal wo im Seitenaufbau (ohne Rekursion, Reihenfolge wie auf der Seite)."""
    stapel = [o]
    while stapel:
        x = stapel.pop()
        if isinstance(x, dict):
            if "articleLink" in x and "headline" in x:
                yield x
            else:
                stapel.extend(reversed(list(x.values())))
        elif isinstance(x, list):
            stapel.extend(reversed(x))


def _vorschau(v):
    """Eine Vorschau → Rohdatensatz (mit Unterzeile/Vorspann nur zur Einordnung) oder None."""
    if v.get("type") not in (None, "article"):          # z. B. „mediaOnly“ = Bild-/Werbefläche
        return None
    link = v.get("articleLink")
    kid, u = _kennung(link), _adresse(link) if isinstance(link, str) else None
    titel = g.kurz(_str(v.get("headline")))
    if not kid or not u or not titel:
        return None
    meta = v.get("metaDataItems")
    meta = [md for md in meta if isinstance(md, dict)] if isinstance(meta, list) else []
    paid = v.get("restricted") is True or v.get("subscribe") is True or _zahl(v.get("paidContentLevel")) > 0
    return {
        "id": kid, "t": titel, "u": u, "d": _datum(v.get("createTimeAsDate"), v.get("dateInfo")),
        "unter": g.clean(_str(v.get("subHeadline")))[:300], "vorspann": g.clean(_str(v.get("teaser")))[:1500],
        "orte": [_str(md.get("name")) for md in meta if md.get("type") == "location"],
        "ressorts": [_str(md.get("name")) for md in meta if md.get("type") in ("department", "ressort", "category")],
        "p": paid,
    }


def parse_ortsseite(text):
    """Ortsseite (HTML mit ng-state) → Rohdatensätze aller Artikel-Vorschauen, ungefiltert. Wirft nie."""
    try:
        m = NGSTATE_RE.search(_text(text))
        if not m:
            return []
        state = json.loads(m.group(1))
    except (ValueError, TypeError, RecursionError):
        return []
    out = []
    for v in _vorschauen(state):
        try:
            r = _vorschau(v)
        except (TypeError, ValueError, AttributeError, OverflowError):
            r = None
        if r:
            out.append(r)
    return out


def _lokal(tag):
    return tag.rsplit("}", 1)[-1].lower() if isinstance(tag, str) else ""


def _kind(el, name):
    for ch in el:
        if _lokal(ch.tag) == name.lower():
            return "".join(ch.itertext())
    return ""


def parse_rss(text):
    """RSS-Feed einer Ortsseite → Rohdatensätze (ohne Orts-Schlagwörter), ungefiltert. Wirft nie."""
    root = g.xml_wurzel(_text(text))
    if root is None:
        return []
    out = []
    try:
        for it in root.iter():
            if _lokal(it.tag) != "item":
                continue
            link = _kind(it, "link").strip()
            kid, u, titel = _kennung(link), _adresse(link), g.kurz(_kind(it, "title"))
            if not kid or not u or not titel:      # erster Eintrag = Ortsbeschreibung ohne Titel
                continue
            out.append({"id": kid, "t": titel, "u": u, "d": g.rfc822(_kind(it, "pubDate")), "unter": "",
                        "vorspann": g.clean(_kind(it, "description"))[:1500], "orte": [],
                        "ressorts": [_str(ch.text) for ch in it if _lokal(ch.tag) == "category"], "p": False})
    except (TypeError, ValueError, AttributeError):
        pass
    return out


def auswaehlen(roh, jetzt=None, gewinnspiele=(), bekannte=()):
    """Rohdatensätze → Einträge (g.eintrag): Ort, Werbung, Privat, Alter. bekannte = früher bestätigte Artikel-IDs
    (für den RSS-Rückfall ohne Orts-Schlagwörter)."""
    grenze, out = _grenze(jetzt), []
    for r in roh if isinstance(roh, list) else ():
        try:
            if r["d"] and grenze and r["d"][:10] < grenze:
                continue
            if r["id"] in gewinnspiele or ist_privat(r["t"]):
                continue
            if ist_werbung(r["t"], r["unter"], r["vorspann"], r["u"], r["ressorts"]):
                continue
            if not (im_bezirk(r["orte"], r["t"], r["unter"], r["vorspann"]) or r["id"] in bekannte):
                continue
            e = g.eintrag(r["t"], r["u"], r["d"], NAME, kategorie(r["t"], r["unter"], r["vorspann"]), r["p"])
        except (TypeError, KeyError, AttributeError, ValueError):
            e = None
        if e:
            out.append(e)
    return out


def zusammenfuehren(items):
    """Neueste zuerst (ohne Datum zuletzt); gleiche Artikel-ID (mehrere Ortsseiten) oder gleiche Überschrift (dieselbe
    Meldung unter zwei IDs, auch an verschiedenen Tagen) nur einmal – der neueste bleibt; dann g.entdoppeln."""
    items = sorted((e for e in items if isinstance(e, dict) and isinstance(e.get("t"), str)
                    and isinstance(e.get("u"), str)), key=lambda e: _sortwert(e.get("d")), reverse=True)
    out, ids, titel = [], set(), set()
    for e in items:
        kid, kt = _kennung(e.get("u")) or e.get("u"), _norm(e.get("t"))
        if kid in ids or kt in titel:
            continue
        ids.add(kid)
        titel.add(kt)
        out.append(e)
    return g.entdoppeln(out)


# ======================================================================================== merk

def _merk_eintrag(kid, e):
    if not isinstance(e, dict) or not isinstance(e.get("t"), str) or not isinstance(e.get("u"), str):
        return None
    d = e.get("d")
    if d is not None and not (isinstance(d, str) and (_zeit(d) or _datum_ok(d))):
        return None
    if _kennung(e["u"]) != kid or not e["u"].startswith(BASIS + "/") or ist_privat(e["t"]) or ist_werbung(e["t"]):
        return None
    return g.eintrag(e["t"], e["u"], d, NAME, e.get("k"), e.get("p"))


def merk_lesen(merk):
    """merk prüfen; alles Unbrauchbare fällt weg. Ergebnis: {"orte": {...}, "a": {...}, "gw": {"z", "ids"}}."""
    z = {"orte": {}, "a": {}, "gw": {"z": None, "ids": {}}}
    if not isinstance(merk, dict) or merk.get("v") != 1:
        return z
    a = merk.get("a")
    for kid, e in list(a.items())[:300] if isinstance(a, dict) else ():
        e = _merk_eintrag(kid, e)
        if e:
            z["a"][kid] = e
    orte = merk.get("orte")
    for ort in ORTE:
        o = orte.get(ort) if isinstance(orte, dict) else None
        if isinstance(o, dict) and _zeit(o.get("z")) and isinstance(o.get("ids"), list):
            z["orte"][ort] = {"z": o["z"], "ids": [i for i in o["ids"] if isinstance(i, str) and i in z["a"]]}
    gw = merk.get("gw")
    if isinstance(gw, dict):
        z["gw"]["z"] = gw.get("z") if _zeit(gw.get("z")) else None
        ids = gw.get("ids")
        for k, v in list(ids.items())[:300] if isinstance(ids, dict) else ():
            if isinstance(k, str) and isinstance(v, str) and _datum_ok(v):
                z["gw"]["ids"][k] = v
    return z


def _alter_s(z, jetzt):
    """Sekunden seit z; None bei Unsinn oder Zeit in der Zukunft."""
    dt = _zeit(z)
    if dt is None:
        return None
    s = (jetzt - dt).total_seconds()
    return s if s >= -300 else None


def _merk_schreiben(merk, zustand, orte, items, jetzt):
    if not isinstance(merk, dict):
        return
    a = {}
    for e in items[:100]:
        kid = _kennung(e["u"])
        if kid:
            a[kid] = {k: e[k] for k in ("t", "u", "d", "k", "p") if k in e}
    grenze_gw = (jetzt - timedelta(days=MAX_TAGE + 10)).date().isoformat()
    gw_ids = sorted(((k, v) for k, v in zustand["gw"]["ids"].items() if v >= grenze_gw), key=lambda kv: kv[1])[-150:]
    neu = {"v": 1, "orte": {o: {"z": w["z"], "ids": [i for i in w["ids"] if i in a]} for o, w in orte.items()},
           "a": a, "gw": {"z": zustand["gw"]["z"], "ids": dict(gw_ids)}}
    if len(json.dumps(neu)) > MAX_MERK:                  # ASCII-kodiert: obere Schranke für die Bytes
        neu["orte"], neu["a"] = {}, {}
    merk.clear()
    merk.update(neu)


# ======================================================================================== Abruf

class _Netz:
    """get() mit Pause zwischen den Abrufen und Abbruch nach MAX_FEHLER_FOLGE Fehlern hintereinander."""

    def __init__(self, get):
        self.get, self.anzahl, self.folge, self.aus = get, 0, 0, False

    def hole(self, url):
        if self.aus:
            return None, "nicht abgefragt"
        if self.anzahl:
            time.sleep(PAUSE)
        self.anzahl += 1
        try:
            text = self.get(url)
        except Exception as e:  # noqa: BLE001 – get wirft bei HTTP-Fehlern/Zeitüberschreitung beliebige Typen
            self.folge += 1
            self.aus = self.folge >= MAX_FEHLER_FOLGE
            return None, _grund(e)
        self.folge = 0
        return text, None


def _grund(e):
    code = getattr(e, "code", None)
    if isinstance(code, int):
        return f"HTTP {code}"
    if isinstance(e, TimeoutError) or "timed out" in str(e).lower():
        return "Zeitüberschreitung"
    return f"{type(e).__name__}: {str(e)[:60]}".rstrip(": ")


def _stand(z):
    dt = _zeit(z)
    return dt.astimezone(g.BERLIN).strftime("%d.%m. %H:%M") if dt else "?"


def holen(get, merk, jetzt):
    """→ (Einträge, Fehlertext oder None). Wirft nie."""
    try:
        return _holen(get, merk, jetzt)
    except Exception as e:  # noqa: BLE001 – holen() darf nie werfen
        return [], f"Wochenanzeiger: interner Fehler ({type(e).__name__})"


def _holen(get, merk, jetzt):
    jetzt = _jetzt(jetzt)
    jetzt_iso = jetzt.isoformat(timespec="minutes")
    zustand = merk_lesen(merk)
    netz, fehler = _Netz(get), []

    # 1. Verlosungen/Gesponsertes: Liste der Gewinnspiel-Artikel (höchstens alle 6 Stunden)
    gw = zustand["gw"]
    alter = _alter_s(gw["z"], jetzt)
    if alter is None or alter >= GEWINNSPIEL_INTERVALL:
        text, grund = netz.hole(GEWINNSPIELE)
        roh = parse_ortsseite(text) if grund is None else []
        if roh:
            for r in roh:
                gw["ids"][r["id"]] = gw["ids"].get(r["id"]) or (r["d"] or jetzt_iso)[:10]
            gw["z"] = jetzt_iso
        else:
            fehler.append("Gewinnspiel-Liste " + (f"nicht abrufbar ({grund})" if grund
                                                  else "0 Einträge gelesen – Seite geändert?"))
    gewinnspiele, bekannte, grenze = set(gw["ids"]), set(zustand["a"]), _grenze(jetzt)

    # 2. Ortsseiten, je Ort Rückfall auf RSS und danach auf den gemerkten Stand
    alle, orte, vorrat, leer, ersatz = [], {}, [], [], []
    for ort, pfad in ORTE.items():
        teil, notiz = None, []
        if not netz.aus:
            text, grund = netz.hole(BASIS + pfad)
            roh = parse_ortsseite(text) if grund is None else []
            if roh:
                ohne_orte = not any(r["orte"] for r in roh)     # Schlagwörter verschwunden → wie RSS filtern
                teil = auswaehlen(roh, jetzt, gewinnspiele, bekannte if ohne_orte else ())
                if ohne_orte:
                    notiz.append("Ortsseite ohne Orts-Schlagwörter – Seite geändert?")
            elif not netz.aus:
                notiz.append(f"Ortsseite nicht abrufbar ({grund})" if grund
                             else "Ortsseite: 0 Einträge gelesen – Seite geändert?")
                text, grund = netz.hole(RSS[ort])
                roh = parse_rss(text) if grund is None else []
                if roh:
                    teil = auswaehlen(roh, jetzt, gewinnspiele, bekannte)
                    notiz.append("RSS-Ersatz genutzt")
                elif not netz.aus:
                    notiz.append(f"RSS nicht abrufbar ({grund})" if grund
                                 else "RSS: 0 Einträge gelesen – Seite geändert?")
        if teil is not None:
            orte[ort] = {"z": jetzt_iso, "ids": [_kennung(e["u"]) for e in teil]}
        else:
            alt = zustand["orte"].get(ort)
            alter = _alter_s(alt["z"], jetzt) if alt else None
            if alter is not None and alter <= VORRAT_STUNDEN * 3600:
                teil = [zustand["a"][i] for i in alt["ids"]
                        if i not in gewinnspiele and (not zustand["a"][i]["d"] or zustand["a"][i]["d"][:10] >= grenze)]
                orte[ort] = alt
                if netz.aus and not notiz:
                    vorrat.append(f"{ort} ({_stand(alt['z'])})")
                else:
                    notiz.append(f"letzter Stand vom {_stand(alt['z'])} genutzt")
            elif netz.aus and not notiz:
                leer.append(ort)
            else:
                notiz.append("keine Daten")
        if notiz and "RSS-Ersatz genutzt" in notiz and teil is not None:
            ersatz.append(f"{ort}: " + ", ".join(notiz))       # Ersatz hat geklappt – Störung nur, wenn alle Ortsseiten ausfallen
        elif notiz:
            fehler.append(f"{ort}: " + ", ".join(notiz))
        alle += teil or []
    if ersatz and len(ersatz) == len(ORTE):
        fehler.extend(ersatz)                                  # keine einzige Ortsseite lesbar: Seite umgebaut?
    else:
        for x in ersatz:
            print("Wochenanzeiger " + x)                       # einzelne Ortsseite gestört, RSS sprang ein: nur ins Protokoll
    if netz.aus:
        fehler.append(f"Abruf nach {MAX_FEHLER_FOLGE} Fehlern in Folge abgebrochen"
                      + (f"; letzter Stand: {', '.join(vorrat)}" if vorrat else "")
                      + (f"; ohne Daten: {', '.join(leer)}" if leer else ""))

    items = zusammenfuehren(alle)
    _merk_schreiben(merk, zustand, orte, items, jetzt)
    text = "; ".join(fehler)
    return items[:MAX_EINTRAEGE], (text if len(text) <= 500 else text[:499] + "…") or None
