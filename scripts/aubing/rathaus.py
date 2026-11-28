"""Rathaus – Bezirksausschuss 22, Bürgerversammlung 22, Stadtrat und Rathaus Umschau (Stadt München).

Quellen (öffentliche RSS-Feeds der Stadt):
- RIS, bei jedem Aufruf: BA-Sitzungen (nur BA 22), BA-Anträge, StR-Anträge/-Anfragen.
- RIS, höchstens einmal am Tag (zusammen etwa 0,8 MB): BV-Empfehlungen und BV-Anfragen. Davon werden höchstens 5
  gezeigt und keine, die älter als 60 Tage ist. Eine einzige Bürgerversammlung bringt sonst rund 40 Einträge, und
  die stehen acht Monate im Feed.
- Rathaus Umschau (RU), bei jedem Aufruf. Der Feed reicht nur etwa drei Ausgaben zurück.
Ortsbezug: RIS-Vorgänge aus Bezirk 22 immer. Vorgänge aus anderen Bezirken (z. B. 21 Pasing) nur, wenn der Betreff
einen Ort aus Bezirk 22 nennt. StR nur mit Ort im Betreff. RU nur mit Ort in der Überschrift oder in den ersten
300 Zeichen der Meldung. Ankündigungen von BA- und BV-Sitzungen („Bürgerangelegenheit“) gehen nach der
Bezirksnummer. Kündigt die RU eine Sitzung des BA 22 an, die das RIS auch führt, bleibt nur der RIS-Eintrag.

Übernommen werden nur Überschrift (bei RIS-Vorgängen der Betreff), Link und Datum. Die Beschreibung dient nur
zum Filtern (Bezirk, Sitzungsort, Anfang der Meldung) und wird nie ausgegeben. „Gestellt von:“ wird nicht gelesen.
robots.txt: risi.muenchen.de sperrt für „*“ nur /*jsessionid* (das wird aus den Links entfernt); ru.muenchen.de
sperrt nichts.

merk (etwa 10 KB): {"v": 1, "tag": {"bve": "JJJJ-MM-TT", "bva": …}, "items": [{t, u, d, q, f[, s][, a]}, …]}
- tag: Kalendertag (Berlin) des letzten Abrufversuchs je BV-Feed, also höchstens ein Versuch am Tag.
- items: die zuletzt ausgegebenen Einträge (f = Teil-Feed, s = Termintag, a = Art einer RU-Ankündigung). Die Feeds
  reichen nur Tage (RU) bis Wochen (RIS) zurück. Ein gemerkter Eintrag bleibt stehen, wenn er älter ist als der
  älteste Eintrag seines Feeds (höchstens 120 Tage; Termine bis zum Termintag). Ein gemerkter Eintrag, der in den
  Zeitraum eines erfolgreich gelesenen Feeds fällt, dort aber fehlt, gilt als gelöscht. Ist sein Feed diesmal nicht
  gelesen worden (BV nicht fällig, Ausfall), bleibt er.
"""
import html
import re
import time
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit, urlunsplit

import gemeinsam as g

NAME = "Rathaus"
# RIS und RU kommen mehrmals am Tag neu (RU werktags gegen Mittag, RIS laufend); die vier kleinen Feeds stündlich
# reichen, die großen BV-Feeds holt das Modul selbst nur einmal am Tag (merk["tag"]).
INTERVALL = 3600

BEZIRK = 22
RIS = "https://risi.muenchen.de/risi/rss?feed="
RU = "https://ru.muenchen.de/rss"
RIS_HOST, RU_HOST = "risi.muenchen.de", "ru.muenchen.de"
# (Schlüssel, Name in fehler, Adresse, höchstens einmal am Tag)
FEEDS = [
    ("sitz", "BA-Sitzungen", RIS + "BA-Sitzungen", False),
    ("ba", "BA-Anträge", RIS + "BA-Antraege", False),
    ("str", "StR-Anträge", RIS + "StR-Antraege", False),
    ("ru", "Rathaus Umschau", RU, False),
    ("bve", "BV-Empfehlungen", RIS + "BV-Empfehlungen", True),
    ("bva", "BV-Anfragen", RIS + "BV-Anfragen", True),
]
FEED_KEYS = {f[0] for f in FEEDS}
KAT = "rathaus"
PAUSE = 1.5                           # Sekunden zwischen zwei Abrufen
MAX_N = 30                            # höchstens so viele Einträge gibt holen() zurück
MAX_TAGE = 120                        # ältere Einträge fallen heraus
BV_MAX, BV_TAGE = 5, 60               # Bürgerversammlung: höchstens 5, keine älter als 60 Tage
ZUKUNFT = timedelta(days=2)           # weiter in der Zukunft datiert: kaputt …
ZUKUNFT_TERMIN = timedelta(days=120)  # … außer Sitzungsterminen
RU_ANFANG = 300                       # so viele Zeichen der RU-Meldung zählen für den Ortsfilter
DUBLETTE_TAGE = 14                    # gleiche Überschrift derselben Quelle so nah beieinander: nur die neueste
MAX_BESCHR = 6000                     # mehr der Beschreibung wird nie angesehen
MERK_V = 1

# Zusätzlich zu g.ORT_RE (Vorschlag für gemeinsam.py): Seen und Straßen in Bezirk 22, gebeugte Bezirksnamen.
ORT_EXTRA = re.compile(
    r"\bLu(?:ß|ss)see\b|\bLeienfels"
    r"|\bBezirksausschusses\s*22\b|\bStadtbezirks\s*22\b|\b22\.\s*Stadtbezirk", re.I)
# Überschriften mit Personennamen („Frau Müller“, „Herrn Dr. Maier“) fallen weg
PERSON = re.compile(r"\b(?:Herrn?|Frau)\s+(?:Dr\.\s*)?[A-ZÄÖÜ][a-zäöüß]+")
Q_RE = re.compile(r"(?:Bezirksausschuss|Bürgerversammlung)(?: \d{1,2})?|Stadtrat|Rathaus Umschau")
KODIERUNG_RE = re.compile("\u00c3|\u00e2\u20ac|\ufffd")         # falsch dekodiert (UTF-8 als Latin-1) oder Ersatzzeichen

RU_OHNE_RUBRIK = ("Meldungen", "Pressemitteilungen Städtischer Beteiligungsgesellschaften")
RU_TERMIN = ("Bürgerangelegenheit", "Terminhinweis")    # Überschrift = Termin, Ort, Adresse
RU_WERBUNG = {"anzeige", "werbung", "sponsored", "advertorial", "gewinnspiel", "verlosung"}
ART_BA = re.compile(r"Sitzung des Bezirksausschusses\s+0?(\d{1,2})\b", re.I)
ART_BV = re.compile(r"Bürgerversammlung", re.I)
BEZIRK_NR = re.compile(r"\b0?(\d{1,2})\.\s*Stadtbezirk|\bStadtbezirks?\s+0?(\d{1,2})\b"
                       r"|\bBezirk(?:sausschuss(?:es)?)?\s+0?(\d{1,2})\b", re.I)
SITZUNG_RE = re.compile(r"^BA-Sitzung\s+BA\s*0?(\d{1,2})\s*-\s*(.{1,80}?)\s+am\s+(.{1,80}?)\s*$")
FELD_RE = re.compile(r"<strong>\s*([^<>:]{1,40}?)\s*:\s*</strong>(.*?)(?=<strong>|\Z)", re.S | re.I)
VORGANG = {"ba": ("Antrag", "Bezirksausschuss"), "bve": ("Empfehlung", "Bürgerversammlung"),
           "bva": ("Anfrage", "Bürgerversammlung")}
FEED_NAMEN = {"BA-Antraege": "ba", "BV-Empfehlungen": "bve", "BV-Anfragen": "bva"}

MONATE_EN = {m: i + 1 for i, m in enumerate(("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct",
                                                "Nov", "Dec"))}
MONATE_DE = {m: i + 1 for i, m in enumerate(("januar", "februar", "märz", "april", "mai", "juni", "juli", "august",
                                                "september", "oktober", "november", "dezember"))}
MONATE_DE["maerz"] = 3
_MONAT_DE = r"(Januar|Februar|März|Maerz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)"
_STEUER = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_RAND = (">", " ", "\t", "\r", "\n", "/")


# ---------- Bausteine ----------

def _text(s):
    """HTML-Schnipsel → Text: erst Tags weg, dann Entities (diese Reihenfolge, damit ein maskiertes „&lt;“ im Text
    keinen Text verschluckt); „<“ und „>“ im Text werden zu „‹“/„›“, weil g.eintrag noch einmal Tags entfernt."""
    s = re.sub(r"<[^>]{0,500}>", " ", g.text(s))
    s = _STEUER.sub("", html.unescape(s)).replace("<", "‹").replace(">", "›")
    return re.sub(r"\s+", " ", s).strip()


def ort(*texte):
    """Ortsbezug Bezirk 22: g.ort plus ORT_EXTRA."""
    return g.ort(*texte) or any(ORT_EXTRA.search(g.text(t)) for t in texte if t)


def _norm(t):
    return re.sub(r"\W+", " ", g.text(t).lower()).strip()


def _url(x, host):
    """Absolute https-Adresse auf genau diesem Host, ohne jsessionid; Anker nur „#page=N“ (RU-PDF, eine Seite je
    Meldung). Sonst None. Wirft nie."""
    try:
        s = g.clean(x)
        if not s:
            return None
        anker = urlsplit(s).fragment
        u = g.absolut(s, f"https://{host}/", [host])
        if not u:
            return None
        p = urlsplit(u)
        if p.netloc != host:
            return None
        pfad = re.sub(r";jsessionid=[^/?#]*", "", p.path, flags=re.I)
        query = "&".join(x for x in p.query.split("&") if x and not x.lower().startswith("jsessionid"))
        if pfad in ("", "/") and not query:
            return None
        anker = anker if re.fullmatch(r"page=\d{1,4}", anker or "") else ""
        return urlunsplit(("https", host, pfad, query, anker))
    except Exception:
        return None


def _tag_iso(j, m, t):
    try:
        return date(j, m, t).isoformat() if 2000 <= j <= 2100 else None
    except (ValueError, TypeError, OverflowError):
        return None


def titel_datum(titel):
    """Datum aus einer RIS-Überschrift: „… vom 18.11.2026“ → Tag; „9. Dezember 2026, 19:00 Uhr“ → Zeit. Wirft nie."""
    try:
        s = g.clean(titel)
        m = re.search(r"\bvom (\d{1,2})\.(\d{1,2})\.(\d{4})\b", s)
        if m:
            return _tag_iso(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        m = re.search(r"\b(\d{1,2})\.\s*" + _MONAT_DE + r"\s+(\d{4})(?:,\s*(\d{1,2})[:.](\d{2})\s*Uhr)?", s, re.I)
        if m:
            j, mo, t = int(m.group(3)), MONATE_DE[m.group(2).lower()], int(m.group(1))
            if m.group(4):
                return g.iso(datetime(j, mo, t, int(m.group(4)), int(m.group(5)), tzinfo=g.BERLIN))
            return _tag_iso(j, mo, t)
    except Exception:
        pass
    return None


def ris_datum(pub, titel=""):
    """RIS-pubDate → d. Gemeint ist Berliner Wanduhrzeit; der Versatz stimmt (BV-Feeds: +0200 im Sommer, +0100 im
    Winter), wird bei +0100/+0200 aber nicht gebraucht – Wanduhrzeit + Europe/Berlin ist in jedem Fall richtig.
    Ein anderer Versatz wird umgerechnet. 00:00:00 heißt: nur der Tag. Rückfall: Datum im Titel. Wirft nie."""
    try:
        s = g.clean(pub)
        m = re.search(r"(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([+-]\d{4}|[A-Za-z]{1,5}))?",
                      s)
        if m and m.group(2).title() in MONATE_EN:
            j, mo, t = int(m.group(3)), MONATE_EN[m.group(2).title()], int(m.group(1))
            h, mi, se = int(m.group(4)), int(m.group(5)), int(m.group(6) or 0)
            if m.group(7) in (None, "+0100", "+0200"):
                if (h, mi, se) == (0, 0, 0):
                    r = _tag_iso(j, mo, t)
                else:
                    r = g.iso(datetime(j, mo, t, h, mi, se, tzinfo=g.BERLIN))
            else:
                r = g.rfc822(s)
            if r:
                return r
    except Exception:
        pass
    return titel_datum(titel)


def ru_datum(pub):
    """RU-pubDate ist echtes UTC („+0000“) → ISO Berlin; ohne Zone gilt UTC. Wirft nie."""
    try:
        dt = parsedate_to_datetime(g.clean(pub))
        if dt is None:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return g.iso(dt)
    except Exception:
        return None


def zeit(d):
    """d → datetime mit Zone (reines Datum: 12 Uhr Berlin) oder None. Wirft nie."""
    if not isinstance(d, str):
        return None
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d):
            return datetime.fromisoformat(d + "T12:00").replace(tzinfo=g.BERLIN)
        dt = datetime.fromisoformat(d)
        return dt if dt.tzinfo else None
    except (ValueError, TypeError, OverflowError):
        return None


def _tag_ok(s):
    try:
        return isinstance(s, str) and len(s) == 10 and bool(date.fromisoformat(s))
    except ValueError:
        return False


def termin(rest, d):
    """Termintag aus einer RU-Terminüberschrift („3. Dezember, 19 Uhr, …“); Jahr aus dem Datum der Meldung
    (liegt der Tag mehr als 60 Tage davor: nächstes Jahr). None, wenn nichts passt. Wirft nie."""
    try:
        m = re.match(r"\s*(\d{1,2})\.\s*" + _MONAT_DE + r"\b(?:\s+(\d{4}))?", g.text(rest), re.I)
        z = zeit(d)
        if not m or (z is None and not m.group(3)):
            return None
        j = int(m.group(3)) if m.group(3) else z.year
        s = _tag_iso(j, MONATE_DE[m.group(2).lower()], int(m.group(1)))
        if s and not m.group(3) and date.fromisoformat(s) < z.date() - timedelta(days=60):
            s = _tag_iso(j + 1, MONATE_DE[m.group(2).lower()], int(m.group(1)))
        return s
    except Exception:
        return None


def _weg(t, u):
    """Werbung, Privates oder Personenname in der Überschrift?"""
    return g.werbung(t, u) or g.privat(t) or bool(PERSON.search(t))


def _neu(t, u, d, q, f, s=None, a=None):
    """g.eintrag samt internen Angaben (_f Teil-Feed, _s Termintag, _a Art der RU-Ankündigung); None bei fehlender
    Überschrift/Adresse, Werbung oder Privatem."""
    e = g.eintrag(t, u, d, q, KAT)
    if not e or _weg(e["t"], e["u"]):
        return None
    e.update({"_f": f, "_s": s, "_a": a})
    return e


def _aussen(e):
    return {k: e[k] for k in ("t", "u", "d", "q", "k")}


def _kurz_fehler(e):
    s = g.clean(str(e))[:60]
    return f"{type(e).__name__}: {s}" if s else type(e).__name__


# ---------- Feed lesen ----------

def _cdata_auf(s):
    """Inhalt eines XML-Elements wie ElementTree ihn liefert: CDATA roh, sonst Entities aufgelöst (linear)."""
    out, i = [], 0
    while True:
        a = s.find("<![CDATA[", i)
        if a == -1:
            out.append(html.unescape(s[i:]))
            return "".join(out)
        out.append(html.unescape(s[i:a]))
        b = s.find("]]>", a + 9)
        if b == -1:
            out.append(s[a + 9:])
            return "".join(out)
        out.append(s[a + 9:b])
        i = b + 3


def _feld(block, tag):
    """Inhalt des ersten <tag>…</tag> in block (linear); "" wenn keiner."""
    auf, zu, i = "<" + tag, "</" + tag + ">", 0
    while True:
        a = block.find(auf, i)
        if a == -1:
            return ""
        i = a + len(auf)
        if block[i:i + 1] not in _RAND:          # <titles>, <linkx> …
            continue
        b = block.find(">", i)
        if b == -1:
            return ""
        if block[b - 1] == "/":                    # <link/>
            continue
        c = block.find(zu, b)
        return _cdata_auf(block[b + 1:c]) if c != -1 else ""


def _roh_eintrag(titel, link, guid, pub, beschr):
    r = {"titel": g.text(titel), "link": g.text(link).strip(), "guid": g.text(guid).strip(), "pub": g.text(pub),
         "beschr": g.text(beschr)[:MAX_BESCHR]}
    return r if r["titel"].strip() or r["link"] else None


def _roh_notbehelf(s):
    """Für ungültiges XML (Steuerzeichen, unmaskiertes &, abgeschnitten): <item>-Blöcke linear zerlegen."""
    out = []
    for teil in s.split("<item")[1:]:
        ende = teil.find("</item>")
        if teil[:1] not in _RAND or ende == -1:
            continue
        block = teil[:ende]
        r = _roh_eintrag(*(_feld(block, t) for t in ("title", "link", "guid", "pubDate", "description")))
        if r:
            out.append(r)
    return out


def lesen(text):
    """RSS-Text → (ungefilterte Einträge {titel, link, guid, pub, beschr}, Notbehelf benutzt?). Wirft nie;
    Müll (None, bytes, '', HTML-Fehlerseite, Atom, abgeschnittenes XML ohne ganzes <item>) → ([], False)."""
    try:
        s = g.text(text)
        w = g.xml_wurzel(s)
        if w is not None:
            roh = (_roh_eintrag(it.findtext("title"), it.findtext("link"), it.findtext("guid"),
                                it.findtext("pubDate"), it.findtext("description")) for it in w.iter("item"))
            return [r for r in roh if r], False
        if "<rss" not in s[:3000]:
            return [], False
        out = _roh_notbehelf(s)
        return out, bool(out)
    except Exception:
        return [], False


def ris_felder(beschr):
    """RIS-Beschreibung (HTML) → {Betreff, Bezirksausschuss, Stadtbezirk, Typ, Sitzungsort} (nur vorhandene)."""
    out = {}
    try:
        for m in FELD_RE.finditer(g.text(beschr)[:MAX_BESCHR]):
            k = m.group(1).strip()
            if k in ("Betreff", "Bezirksausschuss", "Stadtbezirk", "Typ", "Sitzungsort") and k not in out:
                out[k] = _text(m.group(2))
    except Exception:
        pass
    return out


def _bezirk_nr(felder):
    m = re.match(r"0?(\d{1,2})\b", felder.get("Bezirksausschuss") or felder.get("Stadtbezirk") or "")
    return int(m.group(1)) if m else None


# ---------- Auswerten (ungefilterte Einträge → Einträge mit internen Angaben) ----------

def _sitzungen(roh, bezirk=BEZIRK):
    out = []
    for r in roh:
        try:
            titel = _text(r["titel"])
            m = SITZUNG_RE.match(titel)
            if not m or int(m.group(1)) != bezirk:
                continue
            sitzungsort = ris_felder(r["beschr"]).get("Sitzungsort", "")
            sitzungsort = re.split(r";|,?\s*Hinweis:", sitzungsort)[0].strip(" ,")
            t = f"BA-Sitzung ({m.group(2)}) am {m.group(3)}" + (f" · {g.kurz(sitzungsort, 80)}" if sitzungsort else "")
            d = ris_datum(r["pub"], titel)
            e = _neu(t, _url(r["link"], RIS_HOST), d, f"Bezirksausschuss {bezirk}", "sitz", s=d[:10] if d else None)
            if e:
                out.append(e)
        except Exception:
            continue
    return out


def _vorgaenge(roh, f, bezirk=BEZIRK):
    """BA-Anträge, BV-Empfehlungen, BV-Anfragen: Bezirk 22, andere Bezirke nur mit Ort aus Bezirk 22 im Betreff."""
    vorsatz, q = VORGANG[f]
    out = []
    for r in roh:
        try:
            felder = ris_felder(r["beschr"])
            betreff, n = felder.get("Betreff"), _bezirk_nr(felder)
            if not betreff or (n != bezirk and not ort(betreff)):
                continue
            e = _neu(f"{vorsatz}: {betreff}", _url(r["link"], RIS_HOST), ris_datum(r["pub"], r["titel"]),
                     f"{q} {n}" if n else q, f)
            if e:
                out.append(e)
        except Exception:
            continue
    return out


def _str(roh):
    """StR-Anträge/-Anfragen: nur mit Ort aus Bezirk 22 im Betreff."""
    out = []
    for r in roh:
        try:
            felder = ris_felder(r["beschr"])
            betreff = felder.get("Betreff")
            if not betreff or not ort(betreff):
                continue
            typ = felder.get("Typ", "")
            typ = typ if re.fullmatch(r"[A-Za-zÄÖÜäöüß-]{3,30}", typ) else "Antrag"
            e = _neu(f"{typ}: {betreff}", _url(r["link"], RIS_HOST), ris_datum(r["pub"], r["titel"]), "Stadtrat", "str")
            if e:
                out.append(e)
        except Exception:
            continue
    return out


def _ru(roh, alle=False):
    """Rathaus Umschau. alle=True: ohne Ortsfilter (für Tests)."""
    out = []
    for r in roh:
        try:
            titel = _text(r["titel"])
            rubrik, _, rest = titel.partition(": ")
            if not rest:
                rubrik, rest = "", titel
            if rubrik.lower() in RU_WERBUNG:
                continue
            link = r["link"] or (r["guid"] if r["guid"].startswith("http") else "")
            anfang = _text(r["beschr"])[:RU_ANFANG]
            art = n = None
            if rubrik in RU_TERMIN:                       # Ankündigung einer BA-Sitzung / Bürgerversammlung?
                m = ART_BA.search(anfang[:80])
                if m:
                    art, n = "sitz", int(m.group(1))
                elif ART_BV.search(anfang[:80]):
                    art = "bv"
                    mm = BEZIRK_NR.search(anfang)
                    n = int(next(x for x in mm.groups() if x)) if mm else None
            if art and n is not None:
                if not (alle or n == BEZIRK):
                    continue
            elif not (alle or ort(titel) or ort(anfang)):
                continue
            if art == "sitz":
                t = f"Sitzung des Bezirksausschusses {n}: {rest}"
            elif art == "bv":
                t = "Bürgerversammlung" + (f" des {n}. Stadtbezirks" if n else "") + f": {rest}"
            elif rubrik in RU_OHNE_RUBRIK or not rubrik:
                t = rest
            else:
                t = f"{rubrik}: {rest}"
            d = ru_datum(r["pub"])
            e = _neu(t, _url(link, RU_HOST), d, "Rathaus Umschau", "ru",
                     s=termin(rest, d) if rubrik in RU_TERMIN else None, a=art if n == BEZIRK else None)
            if e:
                out.append(e)
        except Exception:
            continue
    return out


def _auswerten(key, roh):
    if key == "sitz":
        return _sitzungen(roh)
    if key == "str":
        return _str(roh)
    if key == "ru":
        return _ru(roh)
    return _vorgaenge(roh, key)


def _fenster(key, roh):
    """(ältester Zeitpunkt, Adressen) eines gelesenen Feeds – für die Entscheidung über gemerkte Einträge."""
    host = RU_HOST if key == "ru" else RIS_HOST
    datum = ru_datum if key == "ru" else ris_datum
    zeiten = [z for z in (zeit(datum(r["pub"])) for r in roh) if z]
    urls = {_url(r["link"] or (r["guid"] if key == "ru" else ""), host) for r in roh} - {None}
    return (min(zeiten) if zeiten else None), urls


# ---------- Ordnen ----------

def _sortkey(e):
    z = zeit(e.get("d"))
    return (z is not None, z.timestamp() if z else 0)


def _ist_bv(e):
    return e["q"].startswith("Bürgerversammlung")


def _aktuell(e, jetzt):
    """Altersgrenzen: 120 Tage (BV: 60), nicht weit in der Zukunft (Sitzungen: 120 Tage), Termin nicht vorbei."""
    z = zeit(e["d"])
    if e["d"] and z is None:
        return False
    if e.get("_s") and _tag_ok(e["_s"]) and date.fromisoformat(e["_s"]) < jetzt.date():
        return False
    if z is None:
        return not _ist_bv(e)
    if z > jetzt + (ZUKUNFT_TERMIN if e.get("_f") == "sitz" else ZUKUNFT):
        return False
    return jetzt - z <= timedelta(days=BV_TAGE if _ist_bv(e) else MAX_TAGE)


def _gleiche_sitzung(e, tage):
    """RU-Ankündigung e einer BA-22-Sitzung, die das RIS (Termintage tage) auch führt?"""
    if e.get("_a") != "sitz" or not tage:
        return False
    if e.get("_s"):
        return e["_s"] in tage
    z = zeit(e["d"])               # Termin nicht lesbar: RIS-Sitzung in den drei Wochen nach der Ankündigung
    return bool(z) and any(0 <= (date.fromisoformat(t) - z.date()).days <= 21 for t in tage)


def _ordnen(items, jetzt=None):
    """Doppelte weg, neueste zuerst (ohne Datum ans Ende). Mit jetzt außerdem Altersgrenzen und die Obergrenze für
    die Bürgerversammlung. Bei gleicher Adresse bleibt der erste (frisch gelesene vor gemerkten)."""
    nach_url = {}
    for e in items:
        if e:
            nach_url.setdefault(e["u"], e)
    items = list(nach_url.values())
    if jetzt is not None:
        items = [e for e in items if _aktuell(e, jetzt)]
    items.sort(key=_sortkey, reverse=True)
    out, zuletzt = [], {}
    for e in g.entdoppeln(items):                 # gleiche Überschrift derselben Quelle kurz hintereinander
        k, z = (e["q"], _norm(e["t"])), zeit(e["d"])
        if k in zuletzt and (z is None or zuletzt[k] is None or zuletzt[k] - z <= timedelta(days=DUBLETTE_TAGE)):
            continue
        zuletzt[k] = z
        out.append(e)
    tage = {e["_s"] for e in out if e.get("_f") == "sitz" and e["q"] == f"Bezirksausschuss {BEZIRK}" and e.get("_s")}
    out = [e for e in out if not _gleiche_sitzung(e, tage)]
    if jetzt is not None:
        bv = {id(e) for e in [e for e in out if _ist_bv(e)][:BV_MAX]}
        out = [e for e in out if not _ist_bv(e) or id(e) in bv][:MAX_N]
    return out


def _oeffentlich(items):
    try:
        return [_aussen(e) for e in _ordnen(items)]
    except Exception:
        return []


# ---------- öffentliche Parser (werfen nie; Müll → []) ----------

def parse_ba_sitzungen(text, bezirk=BEZIRK):
    """BA-Sitzungen des Bezirks: „BA-Sitzung (Vollgremium) am Mittwoch, 9. Dezember 2026, 19:00 Uhr · Ort“,
    d = Sitzungstermin."""
    try:
        return _oeffentlich(_sitzungen(lesen(text)[0], bezirk))
    except Exception:
        return []


def parse_ris_vorgaenge(text, feed, bezirk=BEZIRK):
    """feed: "BA-Antraege", "BV-Empfehlungen" oder "BV-Anfragen" (oder ba/bve/bva)."""
    try:
        return _oeffentlich(_vorgaenge(lesen(text)[0], FEED_NAMEN.get(feed, feed), bezirk))
    except Exception:
        return []


def parse_str_antraege(text):
    try:
        return _oeffentlich(_str(lesen(text)[0]))
    except Exception:
        return []


def parse_ru(text, alle=False):
    try:
        return _oeffentlich(_ru(lesen(text)[0], alle))
    except Exception:
        return []


# ---------- merk ----------

def _tage(merk):
    t = merk.get("tag") if isinstance(merk, dict) else None
    return {k: v for k, v in t.items() if k in FEED_KEYS and _tag_ok(v)} if isinstance(t, dict) else {}


def gemerkt(merk):
    """Gemerkte Einträge aus merk, geprüft (Müll fällt heraus). Wirft nie."""
    out = []
    try:
        if not isinstance(merk, dict) or merk.get("v") != MERK_V or not isinstance(merk.get("items"), list):
            return out
        for x in merk["items"][:2 * MAX_N]:
            try:
                if not isinstance(x, dict) or x.get("f") not in FEED_KEYS:
                    continue
                t, q, d, s, a = (x.get(k) for k in ("t", "q", "d", "s", "a"))
                if not isinstance(t, str) or not isinstance(q, str) or not Q_RE.fullmatch(q):
                    continue
                if d is not None and zeit(d) is None:
                    continue
                e = _neu(t, _url(x.get("u"), RU_HOST if x["f"] == "ru" else RIS_HOST), d, q, x["f"],
                         s if _tag_ok(s) else None, a if a in ("sitz", "bv") else None)
                if e:
                    out.append(e)
            except Exception:
                continue
    except Exception:
        pass
    return out


def _behalten(e, fenster):
    """Gemerkten Eintrag behalten? Ja, wenn sein Feed diesmal nicht gelesen wurde oder er älter ist als der
    älteste Eintrag des Feeds. Steht er noch im Feed, gilt die frisch gelesene Fassung (auch wenn sie jetzt
    ausgefiltert wird); fehlt er im Zeitraum des Feeds, ist er gelöscht."""
    f = fenster.get(e.get("_f"))
    if f is None:
        return True
    aeltester, urls = f
    if e["u"] in urls:
        return False
    z = zeit(e["d"])
    return aeltester is not None and z is not None and z < aeltester


def _merken(merk, items, tage):
    for k in list(merk):                          # alte/fremde Schlüssel weg
        if k not in ("v", "tag", "items"):
            del merk[k]
    merk["v"], merk["tag"] = MERK_V, tage
    merk["items"] = [{k: v for k, v in (("t", e["t"]), ("u", e["u"]), ("d", e["d"]), ("q", e["q"]), ("f", e["_f"]),
                                         ("s", e.get("_s")), ("a", e.get("_a"))) if v is not None}
                     for e in items[:MAX_N]]


# ---------- Abruf ----------

def _jetzt(j):
    if isinstance(j, datetime):
        return j.replace(tzinfo=g.BERLIN) if j.tzinfo is None else j.astimezone(g.BERLIN)
    return datetime.now(g.BERLIN)


def holen(get, merk, jetzt):
    """Holt die Feeds über get(url) → str. Gibt (items, fehler_oder_None) zurück, wirft nie.
    Je Aufruf 4 Abrufe (BA-Sitzungen, BA-Anträge, StR-Anträge, RU), einmal am Tag 2 mehr (BV), dazwischen PAUSE."""
    try:
        jetzt = _jetzt(jetzt)
        if not isinstance(merk, dict):
            merk = {}
        heute = jetzt.date().isoformat()
        tage, alt = _tage(merk), gemerkt(merk)
        fehler, frisch, fenster, abrufe = [], [], {}, 0
        for key, name, url, taeglich in FEEDS:
            if taeglich and tage.get(key) == heute:
                continue                          # BV: heute schon versucht
            if abrufe:
                time.sleep(PAUSE)
            abrufe += 1
            if taeglich:
                tage[key] = heute
            try:
                text = get(url)
            except Exception as e:                # Netz, HTTP-Fehler, Zeitüberschreitung
                fehler.append(f"{name}: {_kurz_fehler(e)}")
                continue
            roh, notbehelf = lesen(text)
            if not roh:
                fehler.append(f"{name}: 0 Einträge gelesen – Seite geändert?")
                continue
            if notbehelf:
                fehler.append(f"{name}: kein gültiges XML (Notbehelf)")
            if any(KODIERUNG_RE.search(r["titel"]) for r in roh):
                fehler.append(f"{name}: Zeichenkodierung gestört?")
            frisch += _auswerten(key, roh)
            fenster[key] = _fenster(key, roh)
        items = _ordnen(frisch + [e for e in alt if _behalten(e, fenster)], jetzt)
        _merken(merk, items, tage)
        return [_aussen(e) for e in items], ("; ".join(fehler) or None)
    except Exception as e:
        return [], "Rathaus: interner Fehler " + _kurz_fehler(e)
