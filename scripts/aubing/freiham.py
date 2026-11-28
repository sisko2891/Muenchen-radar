"""freiham.de – Meldungen des Stadtteilmanagements Freiham (WordPress).

Hauptweg: RSS-Feed der Kategorie „News“ (die zehn neuesten Beiträge). Ausweichweg nur, wenn der News-Feed
ausfällt: der Haupt-Feed (News und Veranstaltungen gemischt), davon nur die News; fehler meldet den Ausfall
trotzdem. Veranstaltungs-Beiträge bleiben draußen (ihr Veröffentlichungsdatum sagt nichts über den Termin).

Gelesen werden nur Überschrift, Link, Datum und Kategorie – nie der Artikeltext (description,
content:encoded), nie der Autor (dc:creator), keine Bilder. robots.txt (Yoast) erlaubt alles. Die
WP-REST-API ist für nicht angemeldete Nutzer gesperrt (401) und wird nicht benutzt.

Alles auf freiham.de betrifft Freiham (Stadtbezirk 22), deshalb kein Ortsfilter.
"""
import re
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

import gemeinsam as g

NAME = "freiham.de"
# Die Seite bringt etwa eine Meldung pro Woche (zehn Beiträge über drei Monate): alle 3 Stunden reicht.
INTERVALL = 3 * 3600

BASIS = "https://www.freiham.de"
NEWS_FEED = BASIS + "/category/news/feed/"   # nur Kategorie „News“
HAUPT_FEED = BASIS + "/feed/"                # News + Veranstaltungen; nur Ersatz, wenn der News-Feed ausfällt
HOSTS = ["freiham.de"]
HOST = "www.freiham.de"     # eine Schreibweise (mit und ohne www wäre derselbe Artikel doppelt)
MAX_N = 30                  # höchstens so viele Einträge gibt holen() zurück
MAX_TAGE = 120              # ältere Einträge fallen heraus
ZUKUNFT = timedelta(days=2)  # weiter in der Zukunft datierte Einträge gelten als kaputt
PAUSE = 1.0                 # Sekunden vor der zweiten Anfrage (nur beim Ausweichweg)
MAX_ROH = 2_000_000         # Notbehelf (ungültiges XML) liest höchstens so viele Zeichen
MERK_V = 1                  # Aufbau von merk

WERBUNG_KATS = {"anzeige", "anzeigen", "werbung", "sponsored", "gesponsert", "advertorial", "gewinnspiel"}
WERBUNG_RE = re.compile(r"^\s*(?:werbung|sponsored|anzeige)\b", re.I)
PRIVAT_KATS = {"nachruf", "nachrufe", "danksagung", "traueranzeige", "traueranzeigen"}
# Rathaus: Bezirksausschuss 22, Bürgerversammlung, Stadtrat, Kommunalwahl (nach Überschrift)
RATHAUS_RE = re.compile(r"\bBA[- ]?22\b|(?i:\bbezirksausschuss|\bbürgerversammlung|\bstadtr[aä]t|\bkommunalwahl)")
# Falsch dekodierter Text (UTF-8 als Latin-1/cp1252 gelesen) oder Ersatzzeichen
KODIERUNG_RE = re.compile("Ã|â€|Â\u00a0|\ufffd")
_RAND = (">", " ", "\t", "\r", "\n", "/")


# ---------- Bausteine ----------

def datum(s):
    """pubDate (RFC 822, bei WordPress „+0000“) -> ISO Berlin; „-0000“/ohne Zone gilt als UTC. Wirft nie."""
    try:
        dt = parsedate_to_datetime(g.clean(s))
        if dt is None:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return g.iso(dt)
    except Exception:
        return None


def url(x):
    """Artikel-Adresse auf freiham.de (auch Unterdomains) als https, „freiham.de“ ohne www als
    „www.freiham.de“, ohne Port und Anker; sonst None. Wirft nie."""
    try:
        if not isinstance(x, str) or not g.clean(x):
            return None
        u = g.absolut(x, BASIS + "/", HOSTS)
        if not u:
            return None
        p = urllib.parse.urlsplit(u)
        if p.path == "/" and not p.query:          # Startseite ist kein Artikel
            return None
        host = HOST if p.netloc == "freiham.de" else p.netloc
        if not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+freiham\.de", host):    # „w!w.freiham.de“
            return None
        return urllib.parse.urlunsplit(("https", host, p.path, p.query, ""))
    except Exception:
        return None


def norm_titel(t):
    return re.sub(r"\W+", " ", g.text(t).lower()).strip()


def zeit(d):
    """Datum eines Eintrags -> datetime mit Zone (reines Datum: 12 Uhr Berlin) oder None. Wirft nie."""
    if not isinstance(d, str):
        return None
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d):
            return datetime.fromisoformat(d + "T12:00").replace(tzinfo=g.BERLIN)
        dt = datetime.fromisoformat(d)
        return dt if dt.tzinfo else None
    except (ValueError, TypeError):
        return None


def ist_werbung(titel, u, kats):
    return bool(kats & WERBUNG_KATS) or g.werbung(titel, u) or bool(WERBUNG_RE.search(g.text(titel)))


def ist_privat(titel, kats):
    return bool(kats & PRIVAT_KATS) or g.privat(titel)


def ist_news(r):
    return "news" in r["kats"] or urllib.parse.urlsplit(r["u"]).path.startswith("/news/")


def kategorie(titel):
    return "rathaus" if RATHAUS_RE.search(g.text(titel)) else g.kategorie(titel, "nachrichten")


def _sortkey(e):
    z = zeit(e.get("d"))
    return (z is not None, z.timestamp() if z else 0)


def ordnen(items):
    """Neueste zuerst (ohne Datum ans Ende); doppelte weg: g.entdoppeln und dazu gleiche Überschrift
    (normalisiert) – der neueste bleibt (die Seite datiert alte Beiträge um und legt sie neu an, z. B. „-2“)."""
    items = sorted((e for e in items if e), key=_sortkey, reverse=True)
    out, gesehen = [], set()
    for e in g.entdoppeln(items):
        k = norm_titel(e["t"])
        if k in gesehen:
            continue
        gesehen.add(k)
        out.append(e)
    return out


# ---------- Feed lesen ----------

def _inhalt(s):
    """Textinhalt eines Elements im Notbehelf: CDATA-Hüllen weg (linear). None, wenn außerhalb von CDATA ein
    Tag steht oder CDATA offen bleibt – dann ist das Element nicht sauber abgegrenzt (fehlendes Schluss-Tag),
    und es würde fremden Text (etwa den Autor) mitnehmen."""
    out, i = [], 0
    while True:
        a = s.find("<![CDATA[", i)
        stueck = s[i:] if a == -1 else s[i:a]
        if "<" in stueck:
            return None
        out.append(stueck)
        if a == -1:
            return "".join(out)
        b = s.find("]]>", a + 9)
        if b == -1:
            return None
        out.append(s[a + 9:b])
        i = b + 3


def _felder(block, tag):
    """Inhalte aller <tag …>…</tag> in block (linear, ohne Regex über den ganzen Block)."""
    out, i, auf, zu = [], 0, "<" + tag, "</" + tag
    while True:
        a = block.find(auf, i)
        if a == -1:
            return out
        i = a + len(auf)
        if block[i:i + 1] not in _RAND:              # <titles>, <linkx> …
            continue
        b = block.find(">", i)
        if b == -1:
            return out
        if block[b - 1] == "/":                        # <link/>
            i = b + 1
            continue
        c = block.find(zu, b)
        if c == -1:
            return out
        inhalt = _inhalt(block[b + 1:c])
        if inhalt is not None:
            out.append(inhalt)
        i = c + len(zu)


def _roh_regex(s):
    """Notbehelf für ungültiges XML (PHP-Warnung vor dem Feed, abgeschnittener Text, Steuerzeichen)."""
    out = []
    teile = s[:MAX_ROH].split("<item")
    for teil in teile[1:]:
        if teil[:1] not in _RAND or "</item>" not in teil:
            continue
        block = teil.split("</item>", 1)[0]
        for ende in ("<description", "<content:encoded"):     # Artikeltext gar nicht erst ansehen
            block = block.split(ende, 1)[0]
        titel, link, guid, pub = (next(iter(_felder(block, t)), "") for t in ("title", "link", "guid", "pubDate"))
        out.append((titel, link or guid, pub, _felder(block, "category")))
    return out


def _roh_xml(wurzel):
    out = []
    for it in wurzel.iter("item"):
        out.append((it.findtext("title"), it.findtext("link") or it.findtext("guid"), it.findtext("pubDate"),
                    [c.text for c in it.findall("category")]))
    return out


def roh_feed(text):
    """RSS-Text -> (Einträge noch ungefiltert, Notbehelf benutzt?). Ein Eintrag: {t, u, d, kats}. Wirft nie."""
    try:
        s = g.text(text)
        wurzel = g.xml_wurzel(s)
        notbehelf = wurzel is None
        if notbehelf:
            roh = _roh_regex(s) if "<rss" in s[:MAX_ROH] else []
        else:
            roh = _roh_xml(wurzel)
        out = []
        for titel, link, pub, kats in roh:
            t, u = g.kurz(titel), url(g.text(link))
            if not t or not u:
                continue
            out.append({"t": t, "u": u, "d": datum(pub), "kats": {g.clean(k).lower() for k in kats} - {""}})
        return out, (notbehelf and bool(out))
    except Exception:
        return [], False


def auswerten(roh, nur_news=False):
    """Ungefilterte Einträge -> Einträge (ohne Werbung, Privates; bei nur_news nur Kategorie News)."""
    items = []
    for r in roh:
        try:
            if nur_news and not ist_news(r):
                continue
            if ist_werbung(r["t"], r["u"], r["kats"]) or ist_privat(r["t"], r["kats"]):
                continue
            items.append(g.eintrag(r["t"], r["u"], r["d"], NAME, kategorie(r["t"])))
        except Exception:
            continue
    return ordnen(items)


def parse_feed(text, nur_news=False):
    """RSS-Text -> Einträge, neueste zuerst (ohne Altersgrenze). nur_news: für den gemischten Haupt-Feed.
    Wirft nie; Müll ergibt []."""
    try:
        return auswerten(roh_feed(text)[0], nur_news)
    except Exception:
        return []


# ---------- merk ----------

def gemerkt(merk):
    """Gemerkte Einträge [{t, u, d}] aus merk, geprüft (Müll fällt heraus). Wirft nie."""
    out = []
    try:
        if not isinstance(merk, dict) or merk.get("v") != MERK_V or not isinstance(merk.get("items"), list):
            return out
        for x in merk["items"][:MAX_N]:
            if not isinstance(x, dict) or not isinstance(x.get("t"), str) or not isinstance(x.get("d"), str):
                continue
            u, d = url(x.get("u")), x["d"]
            if u and zeit(d):
                out.append({"t": g.kurz(x["t"]), "u": u, "d": d})
    except Exception:
        pass
    return [x for x in out if x["t"]]


def _merken(merk, items):
    if isinstance(merk, dict):
        # nur die eigenen Schlüssel ersetzen (alter Müll fällt damit weg)
        merk.update({"v": MERK_V, "items": [{"t": e["t"], "u": e["u"], "d": e["d"]} for e in items[:MAX_N]
                                            if zeit(e.get("d"))]})


def _aus_merk(merk, roh):
    """Gemerkte Einträge, die nicht mehr im Feed stehen, weil sie älter sind als sein ältester Eintrag.
    Ein gemerkter Eintrag aus dem Zeitraum des Feeds, der dort fehlt, ist gelöscht – er fällt weg."""
    zeiten = [z for z in (zeit(r["d"]) for r in roh) if z]
    if not zeiten:
        return []
    grenze, im_feed = min(zeiten), {r["u"] for r in roh}
    out = []
    for x in gemerkt(merk):
        if x["u"] in im_feed or zeit(x["d"]) >= grenze:
            continue
        out.append({"t": x["t"], "u": x["u"], "d": x["d"], "kats": set()})
    return out


# ---------- Abruf ----------

def _frisch(items, jetzt):
    """Ohne Einträge älter als MAX_TAGE und ohne solche mit Datum weit in der Zukunft."""
    out = []
    for e in items:
        z = zeit(e.get("d"))
        if e.get("d") and z is None:
            continue
        if z and not (jetzt - timedelta(days=MAX_TAGE) <= z <= jetzt + ZUKUNFT):
            continue
        out.append(e)
    return out


def _kurz_fehler(e):
    s = g.clean(str(e))[:60]
    return f"{type(e).__name__}: {s}" if s else type(e).__name__


def _lesen(get, adresse, name):
    """Ein Feed -> (ungefilterte Einträge, Fehlertext oder None)."""
    try:
        roh, notbehelf = roh_feed(get(adresse))
    except Exception as e:      # Netz, HTTP-Fehler, Zeitüberschreitung
        return [], f"{name}: {_kurz_fehler(e)}"
    if not roh:
        return [], f"{name}: 0 Einträge gelesen – Seite geändert?"
    return roh, (f"{name}: kein gültiges XML (Notbehelf)" if notbehelf else None)


def holen(get, merk, jetzt):
    """Holt die Freiham-News über get(url) -> str. Gibt (items, fehler_oder_None) zurück, wirft nie.

    Normalfall eine Anfrage (News-Feed); nur wenn der ausfällt, nach PAUSE der Haupt-Feed.
    merk (höchstens ca. 8 KB): {"v": 1, "items": [{t, u, d}, …]} – die zuletzt ausgegebenen Einträge
    (höchstens 30, nicht älter als 120 Tage). Damit bleiben Meldungen stehen, die aus dem Feed (nur zehn
    Beiträge) herausgerutscht sind, und alte Fassungen umbenannter Beiträge fallen per Überschrift heraus.
    Bei Totalausfall bleibt merk unverändert (den letzten Stand hält das Hauptskript)."""
    try:
        if not isinstance(jetzt, datetime):
            jetzt = datetime.now(g.BERLIN)
        elif jetzt.tzinfo is None:
            jetzt = jetzt.replace(tzinfo=g.BERLIN)
        fehler = []
        roh, f = _lesen(get, NEWS_FEED, "News-Feed")
        nur_news = False
        if f:
            fehler.append(f)
        if not roh:                     # News-Feed ausgefallen: Haupt-Feed, Ausfall bleibt in fehler
            time.sleep(PAUSE)
            roh, f = _lesen(get, HAUPT_FEED, "Haupt-Feed")
            nur_news = True
            if roh:
                fehler[0] += " – Ersatz: Haupt-Feed"
                if not any(ist_news(r) for r in roh):
                    fehler.append("Haupt-Feed: keine News unter den neuesten Beiträgen")
            if f:
                fehler.append(f)
        if not roh:
            return [], "; ".join(fehler)
        if any(KODIERUNG_RE.search(r["t"]) for r in roh):
            fehler.append("Zeichenkodierung gestört?")
        items = auswerten(roh, nur_news) + auswerten(_aus_merk(merk, roh))
        items = ordnen(_frisch(items, jetzt))[:MAX_N]
        _merken(merk, items)
        return items, ("; ".join(fehler) or None)
    except Exception as e:
        return [], "freiham.de: interner Fehler " + _kurz_fehler(e)
