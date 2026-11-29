"""Aubinger Online (aubinger.online) – Lokalmagazin für Aubing und den Münchner Westen.

Hauptweg: Atom-Feed der Hugo-Seite (alle Artikel seit 2023 mit Schlagworten; 4,6 MB ungepackt,
1,3 MB mit gzip, ändert sich etwa einmal am Tag – daher INTERVALL 6 h). Ausweichweg nur, wenn der
Feed ausfällt: Startseite (die zehn neuesten Artikel, ohne Schlagworte, Ortsfilter nur über die
Überschrift) zusammen mit den Einträgen, die sich das Modul beim letzten erfolgreichen Feed gemerkt hat.

Übernommen werden nur Überschrift, Link und Datum. Den Artikeltext im Feed zählt das Modul nur nach
Ortsnamen aus (für den Ortsfilter); er wird nie gespeichert oder ausgegeben.

Das Magazin berichtet auch über Pasing, Obermenzing, Germering und das Würmtal. Übrig bleibt, was per
Orts-Schlagwort, Überschrift oder – ganz ohne Orts-Schlagwort – häufige Nennung im Text zum
Stadtbezirk 22 gehört. Bezahlte Beiträge (Schlagwort „sponsored“) und Nachrufe/Danksagungen
(Namen von Privatpersonen) fallen heraus.
"""
import hashlib
import re
import time
import urllib.parse
from datetime import date, datetime, timedelta

import gemeinsam as g

NAME = "Aubinger Online"
# Der Feed ist 4,6 MB groß (1,3 MB gepackt) und ändert sich etwa einmal am Tag: höchstens alle 6 Stunden holen.
INTERVALL = 6 * 3600

BASIS = "https://aubinger.online"
FEED = BASIS + "/atom.xml"
START = BASIS + "/"
HOSTS = ("aubinger.online",)
ATOM = "{http://www.w3.org/2005/Atom}"
MAX_N = 30          # höchstens so viele Einträge gibt holen() zurück
MAX_TAGE = 120      # ältere Einträge fallen heraus
PAUSE = 1.0         # Sekunden zwischen zwei Abrufen (nur beim Ausweichweg gibt es einen zweiten)
MERK_V = 1          # Aufbau von merk
MERK_RAUS = 60      # so viele ausgeschlossene Adressen (Werbung/Nachrufe) merkt sich das Modul höchstens

# Orts-Schlagworte, die eindeutig zum Stadtbezirk 22 gehören (samt Tippfehler „neuaubgin“ der Seite).
# Bewusst nicht dabei: „ba“ (für BA 21 und BA 22 benutzt) und „münchen“.
ORTE_TAGS = {"aubing", "neuaubing", "neuaubgin", "freiham", "lochhausen", "langwied", "westkreuz",
             "ba22", "ba-22", "bezirksausschuss-22", "bezirksausschuss22"}
# Orte außerhalb des Bezirks: steht eins davon neben einem Bezirk-22-Schlagwort und nennt die Überschrift
# keinen Ort aus dem Bezirk, muss der Text den Bezirk mindestens MIN_FREMD-mal nennen; ohne Bezirk-22-
# Schlagwort zählt nur die Überschrift.
FREMD_TAGS = {"pasing", "menzing", "obermenzing", "germering", "würmtal", "starnberg", "gauting", "fürstenried"}
MIN_FREMD = 2
# Ganz ohne Orts-Schlagwort (etwa nur „ba“, „lokalpolitik“, „kommunalwahl“): mindestens so viele Nennungen im Text
MIN_INHALT = 3
# Bezahlte Beiträge: Schlagwort „sponsored“ (einmal auch „sponsoring“); Eigenwerbung: „in-eigener-sache“
WERBUNG_TAGS = {"sponsored", "sponsoring", "anzeige", "werbung", "advertorial", "in-eigener-sache"}
WERBUNG_RE = re.compile(r"^\s*(?:werbung|sponsored|anzeige)\b", re.I)
PRIVAT_TAGS = {"nachruf", "nachrufe", "danksagung"}
# Rathaus: Bezirksausschuss, Kommunalwahl, Bürgerversammlung, Stadtrat (Schlagwort oder Überschrift)
RATHAUS_TAGS = {"ba", "ba22", "ba-22"}
RATHAUS_TAG_ANFANG = ("bezirksausschuss", "kommunalwahl", "bürgerversammlung")
RATHAUS_RE = re.compile(r"\bBA\b|(?i:bezirksausschuss|kommunalwahl|bürgerversammlung|\bstadtr[aä]t)")
# Name der Seite („Aubinger . Online“, „Aubinger.Online“) ist kein Ortsbezug; eine Überschrift mit dem
# Namen der Seite ist Eigenwerbung („Aubinger.Online im Netz“)
SEITE_RE = re.compile(r"aubinger\s*[-.]?\s*online", re.I)
# Web- und Mail-Adressen im Text zählen nicht als Ortsnennung
ADRESSE_RE = re.compile(r"https?://\S+|www\.\S+|\S+@\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:de|com|org|net|eu|info|online|bayern)\b\S*",
                        re.I)


# ---------- Bausteine ----------

def titel_ort(titel):
    """Nennt die Überschrift einen Ort aus dem Stadtbezirk 22 (ohne den Namen der Seite)?"""
    return bool(g.ORT_RE.search(SEITE_RE.sub(" ", g.text(titel))))


def ort_worte(inhalt):
    """Die Bezirk-22-Ortsnennungen eines HTML-Textes (ohne Adressen wie „esv-neuaubing.de“). Wirft nie."""
    try:
        s = ADRESSE_RE.sub(" ", g.clean(inhalt))
        return g.ORT_RE.findall(SEITE_RE.sub(" ", s))
    except Exception:
        return []


def ort_treffer(inhalt):
    """Zahl der Ortsnennungen (nur zum Filtern; der Text selbst wird verworfen)."""
    return len(ort_worte(inhalt))


def datum(s):
    """ISO-Zeit aus dem Feed -> 'JJJJ-MM-TT' (Hugo setzt bei reinen Datumsangaben 00:00 UTC) oder ISO Berlin."""
    s = g.clean(s)
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return None
    if (dt.hour, dt.minute, dt.second) == (0, 0, 0) and (dt.tzinfo is None or dt.utcoffset() == timedelta(0)):
        return dt.date().isoformat() if 2000 <= dt.year <= 2100 else None
    return g.iso(dt)


def _url(x):
    """Nur Artikel-Adressen von aubinger.online, ohne Anfrageteil (?utm_source=atom_feed) und Anker."""
    if not g.clean(x):
        return None
    u = g.absolut(x, START, HOSTS)
    if not u:
        return None
    p = urllib.parse.urlsplit(u)
    if not p.path.startswith("/article/") or len(p.path) <= len("/article/"):
        return None
    host = p.netloc[4:] if p.netloc.startswith("www.") else p.netloc      # eine Schreibweise, sonst doppelt
    return urllib.parse.urlunsplit(("https", host, p.path, "", ""))


def _kenn(u):
    """Kennung einer ausgeschlossenen Adresse für merk: Nachruf-Adressen tragen den Namen im Kürzel und
    gehören nicht in den Merkzettel (der liegt im öffentlichen Projekt)."""
    return hashlib.sha256(u.encode()).hexdigest()[:16]


def _tag(x):
    return re.sub(r"\s+", "-", urllib.parse.unquote(g.clean(x)).strip().lower())


def ist_werbung(tags, titel, url=""):
    titel = g.text(titel)
    return bool(tags & WERBUNG_TAGS) or g.werbung(titel, url) or bool(WERBUNG_RE.search(titel) or SEITE_RE.search(titel))


def ist_privat(tags, titel):
    return bool(tags & PRIVAT_TAGS) or g.privat(titel)


def ist_bezirk22(tags, titel, n=None):
    """tags: Schlagworte (klein), n: Ortsnennungen im Text (None = Text unbekannt)."""
    if titel_ort(titel):
        return True
    if tags & ORTE_TAGS:
        # Bezirk-Schlagwort an einem Pasing-Artikel, der den Bezirk im Text kaum nennt: falscher Treffer
        return not (tags & FREMD_TAGS and n is not None and n < MIN_FREMD)
    if tags & FREMD_TAGS:
        return False
    return n is not None and n >= MIN_INHALT


def kategorie(tags, titel):
    titel = g.text(titel)
    if tags & RATHAUS_TAGS or any(t.startswith(RATHAUS_TAG_ANFANG) for t in tags) or RATHAUS_RE.search(titel):
        return "rathaus"
    if "lokalpolitik" in tags:      # Lokalpolitik („Feuerwehrhaus“, „Polizeiinspektion“) ist kein Blaulicht
        return "nachrichten"
    return g.kategorie(titel, "nachrichten")


def _sortkey(e):
    d = e.get("d") or ""
    return (bool(d), d[:10], d)


def _tag_von(d):
    try:
        return date.fromisoformat((d or "")[:10])
    except (ValueError, TypeError):
        return None


def ordnen(items):
    """Neueste zuerst (ohne Datum ans Ende), doppelte weg: g.entdoppeln und dazu gleiche Überschrift
    innerhalb von drei Tagen (die Seite veröffentlicht manches doppelt, z. B. Slug mit und ohne „-1“)."""
    items = sorted((e for e in items if e), key=_sortkey, reverse=True)
    out, gesehen = [], {}
    for e in g.entdoppeln(items):
        schluessel = re.sub(r"\W+", " ", e["t"].lower()).strip()
        tag = _tag_von(e.get("d"))
        frueher = gesehen.get(schluessel)
        if frueher and tag and any(abs((tag - f).days) <= 3 for f in frueher):
            continue
        if tag:
            gesehen.setdefault(schluessel, []).append(tag)
        out.append(e)
    return out


# ---------- Atom-Feed ----------

def roh_atom(text):
    """Alle Feed-Einträge mit Schlagworten und Zahl der Ortsnennungen, noch ungefiltert. Wirft nie."""
    try:
        wurzel = g.xml_wurzel(text)
        if wurzel is None:
            return []
        out = []
        for e in wurzel.findall(ATOM + "entry"):
            titel = g.clean(e.findtext(ATOM + "title"))
            url = _url(e.findtext(ATOM + "id"))
            if not url:
                for link in e.findall(ATOM + "link"):
                    if (link.get("rel") or "alternate") == "alternate":
                        url = _url(link.get("href"))
                        if url:
                            break
            if not titel or not url:
                continue
            tags = set()
            for c in e.findall(ATOM + "category"):
                for x in (c.get("term"), c.get("label")):
                    if x:
                        tags.add(_tag(x))
            tags.discard("")
            d = datum(e.findtext(ATOM + "published")) or datum(e.findtext(ATOM + "updated"))
            inhalt = e.find(ATOM + "content")
            if inhalt is None:
                inhalt = e.find(ATOM + "summary")
            n = ort_treffer("".join(inhalt.itertext())) if inhalt is not None else None
            out.append({"titel": titel, "url": url, "d": d, "tags": tags, "n": n})
        return out
    except Exception:
        return []


def auswerten(roh):
    """Rohe Einträge -> (Einträge aus Bezirk 22, ausgeschlossene [(url, d)] wegen Werbung/Nachruf)."""
    items, raus = [], []
    for r in roh:
        try:
            if ist_werbung(r["tags"], r["titel"], r["url"]) or ist_privat(r["tags"], r["titel"]):
                raus.append((r["url"], r["d"]))
                continue
            if not ist_bezirk22(r["tags"], r["titel"], r["n"]):
                continue
            items.append(g.eintrag(r["titel"], r["url"], r["d"], NAME, kategorie(r["tags"], r["titel"])))
        except Exception:
            continue
    return ordnen(items), raus


def parse_atom(text):
    """Atom-Feed -> Einträge aus dem Stadtbezirk 22 (ohne Altersgrenze), neueste zuerst. Wirft nie."""
    try:
        return auswerten(roh_atom(text))[0]
    except Exception:
        return []


# ---------- Startseite (Ausweichweg) ----------

def roh_liste(page_html):
    """Artikel-Kacheln der Start-/Listenseite (ohne Anzeigen-Kacheln), noch ungefiltert. Wirft nie."""
    try:
        s = g.text(page_html)
        out = []
        for block in re.split(r"<article\b", s)[1:]:
            kopf = block[:300]
            block = block.split("</article>", 1)[0]
            if re.search(r'class="[^"]*\bad\b', kopf) or "/werbung-schalten" in block:
                continue
            m = re.search(r'class="article-title"[^>]*>\s*<a\b[^>]*?href="([^"]+)"[^>]*>(.*?)</a>', block, re.S)
            if not m:
                continue
            url, titel = _url(m.group(1)), g.clean(m.group(2))
            if not url or not titel:
                continue
            rubrik = set()
            r = re.search(r'class="article-category"[^>]*>(.*?)</header>', block, re.S)
            if r:
                for href, name in re.findall(r'<a\b[^>]*?href="([^"]*)"[^>]*>(.*?)</a>', r.group(1), re.S):
                    slug = re.search(r"/(?:categories|tags)/([^/?#]+)", href)
                    rubrik.update(t for t in (_tag(name), _tag(slug.group(1)) if slug else "") if t)
            d = None
            t = re.search(r'class="article-time--published"[^>]*>(.*?)</time>', block, re.S)
            z = re.search(r"\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b", g.clean(t.group(1))) if t else None
            if z:
                try:
                    d = date(int(z.group(3)), int(z.group(2)), int(z.group(1))).isoformat()
                except ValueError:
                    d = None
                if d and not 2000 <= int(d[:4]) <= 2100:
                    d = None
            out.append({"titel": titel, "url": url, "d": d, "tags": rubrik})
        return out
    except Exception:
        return []


def parse_liste(page_html):
    """Startseite -> Einträge. Kennt keine Schlagworte: Ortsfilter nur über die Überschrift. Bezahlte
    Artikel stehen dort ohne Rubrik (das Schlagwort „sponsored“ sieht man nur im Feed); hat keine Kachel
    eine Rubrik, ist das Seitenmuster geändert und die Regel gilt nicht. Wirft nie."""
    try:
        items, roh = [], roh_liste(page_html)
        mit_rubrik = any(r["tags"] for r in roh)
        for r in roh:
            if (mit_rubrik and not r["tags"]) or ist_werbung(r["tags"], r["titel"], r["url"]) \
                    or ist_privat(r["tags"], r["titel"]):
                continue
            if not titel_ort(r["titel"]):
                continue
            items.append(g.eintrag(r["titel"], r["url"], r["d"], NAME, kategorie(r["tags"], r["titel"])))
        return ordnen(items)
    except Exception:
        return []


# ---------- merk ----------

def _d_ok(d):
    if d is None:
        return True
    if not isinstance(d, str):
        return False
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d):
        return _tag_von(d) is not None
    try:
        return datetime.fromisoformat(d).utcoffset() is not None
    except (ValueError, TypeError):
        return False


def gemerkt(merk):
    """Gemerkte Einträge und ausgeschlossene Adressen aus merk, geprüft (Müll fällt heraus). Wirft nie."""
    items, raus, seit = [], {}, None
    try:
        if not isinstance(merk, dict) or merk.get("v") != MERK_V:
            return items, raus, seit
        for x in merk.get("items") if isinstance(merk.get("items"), list) else []:
            if not isinstance(x, dict) or not isinstance(x.get("t"), str) or not _d_ok(x.get("d")):
                continue
            k = x.get("k") if x.get("k") in g.KATEGORIEN else "nachrichten"
            e = g.eintrag(x["t"], _url(x.get("u")) if isinstance(x.get("u"), str) else None, x.get("d"), NAME, k)
            if e:
                items.append(e)
        for x in merk.get("raus") if isinstance(merk.get("raus"), list) else []:
            if isinstance(x, list) and len(x) == 2 and isinstance(x[0], str) and _d_ok(x[1]) and re.fullmatch(r"[0-9a-f]{16}", x[0]):
                raus[x[0]] = x[1]
        if isinstance(merk.get("feed"), str) and _d_ok(merk["feed"]):
            seit = merk["feed"]
    except Exception:
        pass
    return items[:MAX_N], raus, seit


def _frisch(items, jetzt):
    """Ohne Einträge älter als MAX_TAGE und ohne solche, die mehr als zwei Tage in der Zukunft liegen."""
    heute = jetzt.date()
    out = []
    for e in items:
        tag = _tag_von(e.get("d"))
        if tag is None and e.get("d"):
            continue
        if tag and not (heute - timedelta(days=MAX_TAGE) <= tag <= heute + timedelta(days=2)):
            continue
        out.append(e)
    return out


def _merken(merk, items, raus, jetzt):
    if not isinstance(merk, dict):
        return
    grenze = (jetzt.date() - timedelta(days=MAX_TAGE)).isoformat()
    raus = sorted({_kenn(u): d for u, d in raus if d is None or d[:10] >= grenze}.items(),
                  key=lambda x: x[1] or "", reverse=True)[:MERK_RAUS]
    # nur die eigenen Schlüssel ersetzen (alte Werte samt Müll fallen damit weg), fremde nicht anfassen
    merk.update({"v": MERK_V, "feed": g.iso(jetzt), "items": [dict(e) for e in items[:MAX_N]],
                 "raus": [[u, d] for u, d in raus]})


def _kurz_fehler(e):
    s = g.clean(str(e))[:60]
    return f"{type(e).__name__}: {s}" if s else type(e).__name__


def _tt_mm(iso_zeit):
    tag = _tag_von(iso_zeit)
    return tag.strftime("%d.%m.") if tag else "?"


# ---------- Abruf ----------

def holen(get, merk, jetzt):
    """Holt die Einträge über get(url) -> str. Gibt (items, fehler_oder_None) zurück, wirft nie.

    merk (zwischen den Läufen gespeichert, ca. 10 KB): {"v": 1, "feed": ISO-Zeit des letzten guten Feeds,
    "items": dessen Einträge (höchstens 30), "raus": [[url, d], …] dort als Werbung/Nachruf erkannte Artikel}.
    Beides braucht nur der Ausweichweg: die Startseite kennt keine Schlagworte."""
    try:
        try:
            roh = roh_atom(get(FEED))
            if roh:
                items, raus = auswerten(roh)
                items = _frisch(items, jetzt)[:MAX_N]
                _merken(merk, items, raus, jetzt)
                return items, None
            fehler = "atom.xml: 0 Einträge gelesen – Seite geändert?"
        except Exception as e:      # Netz, HTTP-Fehler, Zeitüberschreitung
            fehler = "atom.xml: " + _kurz_fehler(e)

        alt, raus, seit = gemerkt(merk)
        neu = []
        try:
            time.sleep(PAUSE)
            seite = get(START)
            if roh_liste(seite):
                neu = [e for e in parse_liste(seite) if _kenn(e["u"]) not in raus]
                fehler += " – Ausweichweg Startseite"
            else:
                fehler += "; Startseite: 0 Einträge gelesen – Seite geändert?"
        except Exception as e:
            fehler += "; Startseite: " + _kurz_fehler(e)
        alt = _frisch(alt, jetzt)
        if alt:
            fehler += f" (dazu gemerkte Einträge vom Feed am {_tt_mm(seit)})"
        return _frisch(ordnen(neu + alt), jetzt)[:MAX_N], fehler
    except Exception as e:
        return [], "Aubinger Online: interner Fehler " + _kurz_fehler(e)
