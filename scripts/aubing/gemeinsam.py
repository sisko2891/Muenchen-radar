"""Gemeinsame Bausteine der Quellen für den Reiter „Aubing & Freiham“ (nur Standardbibliothek).

Jede Quelle (eigenes Modul) liefert Einträge {t, u, d, q, k[, p]}:
  t  Überschrift (bereinigt, höchstens 200 Zeichen)
  u  absolute Adresse des Artikels bei der Quelle (https)
  d  Datum: "JJJJ-MM-TT" oder ISO-Zeit mit Versatz (Europe/Berlin), sonst None
  q  Name der Quelle für die Anzeige
  k  "nachrichten" | "blaulicht" | "rathaus"
  p  True, wenn der Artikel hinter einer Bezahlschranke steht (nur wenn bekannt)
Angezeigt werden nur Überschrift, Quelle, Datum und Link – nie Artikeltext, Bilder oder Namen von Privatpersonen.
"""
import html
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit, urlunsplit, urljoin
from zoneinfo import ZoneInfo

BERLIN = ZoneInfo("Europe/Berlin")
KATEGORIEN = ("nachrichten", "blaulicht", "rathaus")

# Orte im Stadtbezirk 22 (Aubing-Lochhausen-Langwied) samt Freiham und Westkreuz. Pasing (Bezirk 21) zählt nur, wenn
# zusätzlich einer dieser Orte fällt. „Westkreuzung“ und „Laubinger“ treffen nicht (Wortgrenzen).
ORT_RE = re.compile(
    r"\b(?:(?:neu|alt)[- ]?)?aubing(?:er|ern|s)?\b(?!\s*[-.]?\s*online)"
    r"|\bfreiham(?:er|s)?\b"
    r"|\blochhaus(?:en|ener|er|ens)?\b"
    r"|\blangwied(?:er|s)?\b"
    r"|\bwestkreuz(?:es)?\b"
    r"|\b(?:stadt)?bezirk(?:sausschuss)?(?:es|s)?[- ]?22\b|\b22\.\s*stadtbezirk|\bBA[- ]?22\b"
    r"|\blu(?:ß|ss)see\b|\bleienfels",
    re.I)

# Blaulicht: Polizei, Feuerwehr, Unfälle, Straftaten (nach Überschrift; vorsichtig – lieber „Nachrichten“ als falsch)
BLAULICHT_RE = re.compile(
    r"\bpolizei|\bfeuerwehr|\bblaulicht|unfall|unfälle|\bverletzt|brand(?:es|s)?\b|brände|\bbrennt|\bbrennende|\bfeuer\b"
    r"|\bmesser|\braub\b|\bräuber|\büberfall|\beinbruch|\beinbrech|\bfestgenommen|\bfestnahme|\bverfolgungsjagd"
    r"|\bnotarzt|\brettungs|\blebensgefahr|\bbetrug|\bbetrüger|\bdiebstahl|\bdieb|\bgestohlen|\bangefahren"
    r"|\bvermisst|\bfahrerflucht|\bsachbeschädigung|\bbedrohung|\bschlägerei|\bkörperverletzung",
    re.I)

# Beiträge über Privatpersonen (Nachrufe, Danksagungen, Geburtstage) gehören nicht auf die öffentliche Seite
PRIVAT_RE = re.compile(
    r"\bnachruf|\btrauer um\b|\btrauert um\b|\bstirbt mit \d+|\bim alter von \d+ jahren (?:verstorben|gestorben)|\bsagt danke\b|\bdanksagung"
    r"|\bwird [6-9]\d\b|\bwird 1[01]\d\b",
    re.I)

# Werbung und Eigenwerbung (Titel oder Adresse)
WERBUNG_RE = re.compile(
    r"^\s*(?:anzeige|advertorial|sponsored|gesponsert|promotion|sonderveröffentlichung)\s*(?:[:|–-]|$)|\bgewinnspiel\b|\bzu gewinnen:"
    r"|\bverlosung\b|\bwir verlosen\b|\brabatt für\b|\bleser-?aktion\b",
    re.I)

_STEUER = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def text(x):
    """bytes/None/Zahl → str (UTF-8, fehlertolerant)."""
    if x is None:
        return ""
    if isinstance(x, (bytes, bytearray)):
        return bytes(x).decode("utf-8", "replace")
    return x if isinstance(x, str) else str(x)


def clean(s):
    """Tags weg, Entities (auch doppelt kodierte) auflösen, Steuerzeichen weg, Leerraum zusammenfassen."""
    s = text(s)
    for _ in range(2):
        s = html.unescape(s)
    s = re.sub(r"</?[a-zA-Z][^<>]{0,500}>", " ", s)   # nur echte Tags („a < b“ bleibt stehen)
    s = _STEUER.sub("", s)
    return re.sub(r"\s+", " ", s).strip()


def kurz(s, n=200):
    s = clean(s)
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def absolut(url, basis, hosts):
    """Absolute https-Adresse, nur für die erlaubten Hosts (exakt oder Unterdomain); sonst None. Wirft nie."""
    if not isinstance(url, str) or not url.strip():
        return None
    try:
        u = urljoin(basis, clean(url))
        p = urlsplit(u)
        host = (p.hostname or "").lower()
        if p.scheme not in ("http", "https") or not re.fullmatch(r"[a-z0-9.-]+", host) \
                or not any(host == h or host.endswith("." + h) for h in hosts):
            return None
        u = urlunsplit(("https", host, p.path or "/", p.query, ""))
        return u if len(u) <= 500 else None        # überlange Adressen sind kaputt (und blähten data/aubing*.json auf)
    except (ValueError, TypeError, AttributeError):
        return None


def xml_wurzel(x):
    """XML parsen; None bei Müll, abgeschnittenem Text oder HTML-Fehlerseite. Wirft nie."""
    s = text(x).lstrip("﻿ \t\r\n")
    if not s.startswith("<"):
        return None
    try:
        return ET.fromstring(s)
    except (ET.ParseError, ValueError, TypeError):
        return None


def iso(dt):
    """datetime → ISO mit Versatz in Berliner Zeit (Minuten genau); None bei Unsinn."""
    try:
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=BERLIN)
        dt = dt.astimezone(BERLIN)
        if not 2000 <= dt.year <= 2100:
            return None
        return dt.isoformat(timespec="minutes")
    except (ValueError, OverflowError, TypeError, AttributeError):
        return None


def rfc822(s):
    """Datum aus RSS (pubDate) → ISO; None bei Unsinn."""
    try:
        dt = parsedate_to_datetime(clean(s))
        return iso(dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc))   # „-0000“/ohne Zone: UTC (RFC 5322)
    except (ValueError, TypeError, IndexError, OverflowError):
        return None


def iso_lesen(s):
    """ISO-8601-Zeit (auch mit Z) → ISO Berlin; reines Datum bleibt "JJJJ-MM-TT"."""
    s = clean(s)
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        try:
            return s if 2000 <= datetime.fromisoformat(s).year <= 2100 else None
        except ValueError:
            return None
    try:
        return iso(datetime.fromisoformat(s.replace("Z", "+00:00")))
    except (ValueError, TypeError, OverflowError):
        return None


def ort(*texte):
    return any(ORT_RE.search(text(t)) for t in texte if t)


def kategorie(titel, vorgabe="nachrichten"):
    """Blaulicht nach Überschrift, sonst die Vorgabe der Quelle."""
    return "blaulicht" if vorgabe == "nachrichten" and BLAULICHT_RE.search(text(titel)) else vorgabe


def privat(titel):
    return bool(PRIVAT_RE.search(text(titel)))


def werbung(titel, url=""):
    return bool(WERBUNG_RE.search(text(titel))) or "/advertorial" in text(url).lower() or "/anzeige" in text(url).lower()


def eintrag(t, u, d, q, k, p=None):
    """Einheitlicher Eintrag; None, wenn Überschrift oder Adresse fehlt."""
    t = kurz(t)
    if not t or not u or k not in KATEGORIEN:
        return None
    e = {"t": t, "u": u, "d": d, "q": q, "k": k}
    if p is True:
        e["p"] = True
    return e


def entdoppeln(items):
    """Gleiche Adresse oder gleiche Überschrift am selben Tag: nur einmal (der erste bleibt)."""
    gesehen, out = set(), []
    for e in items:
        k1, k2 = e["u"], (re.sub(r"\W+", " ", e["t"].lower()).strip(), (e.get("d") or "")[:10])
        if k1 in gesehen or k2 in gesehen:
            continue
        gesehen.update((k1, k2))
        out.append(e)
    return out
