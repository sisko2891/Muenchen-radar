"""Abendzeitung München (AZ): Schlagzeilen mit Bezug zu Stadtbezirk 22 (Aubing-Lochhausen-Langwied mit Freiham).

Ausgegeben werden nur Überschrift, Link, Quelle, Datum und der Merker AZ-Plus (p, Bezahlartikel) – nie Artikeltext,
Teaser, Bilder, Bildnachweise oder Autorennamen. Teaser und Schlagworte der Artikelseite werden nur zur Einordnung
gelesen (Ortsbezug, Werbung, Blaulicht) und nirgends gespeichert.

Quellen
- RSS „München“ (FEED): die 50 neuesten Artikel der Rubrik München (etwa vier Tage), mit Datum und Teaser.
  Ortsfilter über Titel, Teaser und Adresse: g.ort, dazu Lußsee und „Aubingerin“; „Westkreuz“ zählt nicht, wenn
  Berlin, Frankfurt oder Charlottenburg direkt danebensteht. Treffer kommen in den Merkzettel und bleiben bis
  MAX_TAGE stehen, auch nachdem sie aus dem Feed gerutscht sind.
- Ortsseiten /ort/aubing-lochhausen-langwied/ und /ort/freiham/: von der Redaktion verschlagwortete Artikel; sie
  zählen ohne Wortfilter. Die Stadtteil-Meldungen (/muenchen/stadtviertel/) stehen nur dort, nicht im Feed.
  Neueste zuerst, ohne Datum, lange Titel gekürzt („...“). Gelesen werden nur die Teaser-Abschnitte der Seite
  (section … keywords). Abruf höchstens alle ORT_INTERVALL, dazwischen gilt die gemerkte Liste.
- Artikelseite, nur der Kopf (JSON-LD, meta keywords, Paywall-Merker): Datum, voller Titel, AZ-Plus, Schlagworte.
  Höchstens MAX_DETAIL je Aufruf und jede Seite nur einmal (Ergebnis im Merkzettel). Ein Ortsseiten-Eintrag wird
  erst ausgegeben, wenn sein Datum bekannt ist.

robots.txt der AZ erlaubt /storage/rss/, /ort/ und die Artikelseiten. tz.de ist nicht dabei: deren robots.txt sperrt
alle nicht namentlich genannten Programme. Nutzungsbedingungen der AZ-Feeds: private bzw. nicht-kommerzielle Nutzung,
keine Weitergabe von Texten und Fotos – deshalb nur Überschriften mit Link.
"""
import json
import math
import re
import time
from datetime import datetime, timedelta
from urllib.parse import urlsplit

import gemeinsam as g

NAME = "Abendzeitung"
# Der Feed reicht vier Tage zurück, neue Artikel kommen laufend: stündlich eine kleine Anfrage. Die großen
# Ortsseiten nur alle ORT_INTERVALL, jede Artikelseite nur einmal.
INTERVALL = 3600

AZ = "https://www.abendzeitung-muenchen.de"
FEED = AZ + "/storage/rss/rss/muenchen-news-abendzeitung.xml"
ORTE = (("aubing-lochhausen-langwied", "Aubing-Lochhausen-Langwied"), ("freiham", "Freiham"))
HOSTS = ["abendzeitung-muenchen.de"]
ORT_INTERVALL = 3 * 3600    # Ortsseiten (je 0,2–0,5 MB) höchstens so oft; dort kommt etwa eine Meldung im Monat
ORT_MAX = 10                # je Ortsseite kommen nur die neuesten so viele für die Artikelseite in Frage
ORT_LISTE = 30              # so viele Kennungen je Ortsseite merken („steht noch auf der Seite“)
MAX_DETAIL = 4              # höchstens so viele Artikelseiten je Aufruf
MAX_N = 30
MAX_TAGE = 120
ZUKUNFT = timedelta(days=2)  # weiter in der Zukunft datierte Einträge gelten als kaputt
PAUSE = 1.0                 # Sekunden zwischen zwei Anfragen
MAX_ROH = 3_000_000         # mehr Zeichen einer Antwort werden nicht angesehen
MERK_V = 1
MERK_MAX_ART = 150          # Obergrenze der gemerkten Artikel (etwa 300 Byte je Artikel)
MERK_MAX_BYTES = 40_000

ART_PFAD = re.compile(r"(?:/[A-Za-z0-9._~%-]+)*/[A-Za-z0-9._~%-]*-art-(\d{3,12})/?")
KENNUNG = re.compile(r"[0-9]{3,12}")

# ---------- Einordnung ----------
# „Westkreuz“ gibt es auch anderswo (S-Bahnhof Berlin Westkreuz, Frankfurter Westkreuz) – nur dann nicht zählen,
# wenn der fremde Ort direkt danebensteht (höchstens zwei Wörter dazwischen)
WESTKREUZ_ANDERSWO = re.compile(
    r"\b(?:berlin|frankfurt|charlottenburg)\w*\W+(?:\w+\W+){0,2}?westkreuz(?:es)?\b"
    r"|\bwestkreuz(?:es)?\W+(?:\w+\W+){0,2}?(?:berlin|frankfurt|charlottenburg)", re.I)
# Ergänzungen zu g.ORT_RE: Lußsee (Langwied), „Aubingerin(nen)“, „Freihamerin(nen)“
ORT_EXTRA = re.compile(r"\blu(?:ß|ss?)see\b|\b(?:(?:neu|alt)[- ]?)?aubingerin(?:nen)?\b|\bfreihamerin(?:nen)?\b", re.I)
# Rathaus nach Überschrift (wie bei freiham.de), sonst Blaulicht nach Überschrift (g.kategorie) oder Schlagworten
RATHAUS_RE = re.compile(r"\bBA[- ]?22\b|(?i:\bbezirksausschuss|\bbürgerversammlung|\bstadtr[aä]t|\bkommunalwahl"
                        r"|\bviertelchef|\brathaus(?:es)?\b)")
# Schlagworte der Artikelseite, je Schlagwort, auch in Zusammensetzungen („Bundespolizei“, „Badeunfall“)
BLAULICHT_KW = re.compile(
    r"polizei|feuerwehr|blaulicht|unfall|unfälle|brand\b|brände|brandstift|raub\b|\braub|räuber|überfall|einbruch"
    r"|einbrech|festnahme|festgenommen|messer(?!schmitt)|diebstahl|\bbetrug|betrüger|notarzt|rettungsdienst"
    r"|wasserwacht|lebensgefahr|verletzt|kriminal|ermittlungen|tatverdächtig|razzia|schlägerei|körperverletzung"
    r"|sachbeschädigung|vandalismus|vermisst", re.I)
WERBUNG_KW = {"anzeige", "advertorial", "sponsored", "gesponsert", "werbung", "promotion", "gewinnspiel", "verlosung",
              "ess-klasse", "vorteilswelt", "leserangebot", "az-angebot", "sonderveröffentlichung"}
# Werbung in eigener Sache, Leser-Angebote, Gewinnspiele, Anzeigen – in Überschrift und Teaser. „Anzeige“ nur als
# Kennzeichnung („Anzeige:“, „[Anzeige]“): „… – Anzeige!“ in Polizeimeldungen ist eine Strafanzeige. Nicht mehr
# als Werbung gelten „Werbung: …“ (Meldung über Werbung) und „… nicht zu gewinnen“.
WERBUNG_AZ = re.compile(
    r"\bAZ-(?:Angebot|Leserangebot|Vorteil|Shop|Leserreise|Aktion)\b|\bLeser-?(?:angebot|reise|vorteil)"
    r"|\bVorteilswelt\b|\bAdvertorial\b|\bSponsored\b|\bGesponsert\b|\bSonderveröffentlichung\b|\bEss-Klasse\b"
    r"|^\s*(?:Anzeige|Gewinnspiel|Verlosung)\s*[:|–-]|[\[(](?:Anzeige|Werbung)[\])]|\bGewinnen Sie\b"
    r"|\bAZ\W+(?:\w+\W+){0,3}?verlost\b|\bexklusiv für (?:AZ-)?Leser"
    r"|\bAZ-Leser(?:innen)?\b[^.!?]{0,60}?(?:Rabatt|exklusiv|vergünstigt|Gutschein|gratis|kostenlos|sparen)", re.I)
WERBE_PFAD = re.compile(r"/(?:vorteilswelt|anzeigen?|advertorial|sonderthemen|gewinnspiele?|shop|ess-klasse"
                        r"|leserreisen?|az-angebote?|mediadaten|abo-services|die-az)/", re.I)

# ---------- Seitenaufbau ----------
LDJSON_RE = re.compile(r"<script\b[^<>]{0,2000}application/ld\+json[^<>]{0,2000}>(.*?)</script>", re.S | re.I)
PAYWALL_RE = re.compile(r"contentIsPaywall\s*=\s*(true|false)\b")
HEADLINE_RE = re.compile(r"<h[1-6]\b[^>]*\bclass=\"[^\"]*\bheadline\b[^\"]*\"[^>]*>\s*"
                         r"<a\b[^>]*?\bhref=\"([^\"]+)\"[^>]*>(.{0,1500}?)</a>", re.S | re.I)
SEKTION_RE = re.compile(r"<section\b[^>]*\bclass=\"[^\"]*\bkeywords\b[^\"]*\"", re.I)
SEKTION_TAG = re.compile(r"<section\b|</section\s*>", re.I)
PLUS_RE = re.compile(r"badge-azplus|art-perm--azplus", re.I)
GEKUERZT_RE = re.compile(r"\s*(?:\.\.\.|…)\s*$")


def _meta_re(name):
    n = re.escape(name)
    return re.compile(r"<meta\b[^>]*?\b(?:name|property)=\"%s\"[^>]*?\bcontent=\"([^\"]*)\""
                      r"|<meta\b[^>]*?\bcontent=\"([^\"]*)\"[^>]*?\b(?:name|property)=\"%s\"" % (n, n), re.I)


META_KEYWORDS = (_meta_re("keywords"), _meta_re("news_keywords"))
META_TITEL = _meta_re("og:title")
META_ZEIT = _meta_re("article:published_time")


# ---------- Bausteine ----------

def url(x):
    """AZ-Artikeladresse → „https://www.abendzeitung-muenchen.de/…-art-NNN“ (ohne Query, Anker, Schrägstrich am Ende);
    nur www oder ohne Unterdomain; sonst None. Wirft nie."""
    try:
        if not isinstance(x, str) or not x.strip() or len(x) > 2000:
            return None
        u = g.absolut(x, AZ + "/", HOSTS)
        if not u:
            return None
        p = urlsplit(u)
        if p.hostname not in ("abendzeitung-muenchen.de", "www.abendzeitung-muenchen.de"):
            return None
        if not ART_PFAD.fullmatch(p.path):
            return None
        return AZ + p.path.rstrip("/")
    except Exception:
        return None


def art_id(u):
    """Artikelkennung aus der Adresse (…-art-1176343) oder None. Wirft nie."""
    m = re.search(r"-art-(\d{3,12})/?$", g.text(u))
    return m.group(1) if m else None


def adress_text(u):
    """Wörter aus dem Adress-Kürzel (für den Ortsfilter): „…/unfall-in-aubing-art-1“ → „unfall in aubing“."""
    teil = g.text(u).rstrip("/").rsplit("/", 1)[-1]
    return re.sub(r"-art-\d+$", "", teil).replace("-", " ")


def ort(*texte):
    """True, wenn einer der Texte einen Ort aus Stadtbezirk 22 nennt."""
    s = " | ".join(g.text(t) for t in texte if t)
    s = WESTKREUZ_ANDERSWO.sub(" ", s)
    return g.ort(s) or bool(ORT_EXTRA.search(s))


def kategorie(titel, blaulicht_kw=False):
    t = g.text(titel)
    if RATHAUS_RE.search(t):
        return "rathaus"
    k = g.kategorie(t, "nachrichten")
    return "blaulicht" if k == "nachrichten" and blaulicht_kw else k


def ist_werbung(titel, u="", teaser=""):
    pfad = urlsplit(g.text(u)).path if isinstance(u, str) else ""
    return (g.werbung(titel, u) or bool(WERBUNG_AZ.search(g.text(titel)) or WERBUNG_AZ.search(g.text(teaser)))
            or bool(WERBE_PFAD.search(pfad)))


def norm_titel(t):
    return re.sub(r"\W+", " ", g.text(t).lower()).strip()


def zeit(d):
    """Datum eines Eintrags → datetime mit Zone (reines Datum: 12 Uhr Berlin) oder None. Wirft nie."""
    if not isinstance(d, str):
        return None
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d):
            return datetime.fromisoformat(d + "T12:00").replace(tzinfo=g.BERLIN)
        dt = datetime.fromisoformat(d)
        return dt if dt.tzinfo else None
    except (ValueError, TypeError, OverflowError):
        return None


def _sortkey(e):
    z = zeit(e.get("d"))
    return (z is not None, z.timestamp() if z else 0)


def ordnen(items):
    """Neueste zuerst (ohne Datum ans Ende), doppelte weg (g.entdoppeln)."""
    return g.entdoppeln(sorted((e for e in items if e), key=_sortkey, reverse=True))


def _kurz_fehler(e):
    s = g.clean(str(e))[:60]
    return f"{type(e).__name__}: {s}" if s else type(e).__name__


# ---------- Feed ----------

def _cdata(v):
    return re.sub(r"<!\[CDATA\[(.*?)\]\]>", r"\1", v, flags=re.S)


def _feed_regex(s):
    """Notbehelf für ungültiges XML (abgeschnitten, Steuerzeichen): <item>-Blöcke einzeln lesen."""
    out = []
    for m in re.finditer(r"<item\b[^>]*>(.*?)</item>", s, re.S):
        block = m.group(1)

        def feld(tag):
            f = re.search(r"<%s\b[^>]*>(.*?)</%s\s*>" % (tag, tag), block, re.S)
            return _cdata(f.group(1)) if f else ""
        out.append((feld("title"), feld("link"), feld("guid"), feld("pubDate"), feld("description")))
    return out


def roh_feed(text):
    """RSS-Text → (Einträge ungefiltert, Notbehelf benutzt?). Eintrag: {id, t, u, d, teaser}. Wirft nie."""
    try:
        s = g.text(text)[:MAX_ROH]
        wurzel = g.xml_wurzel(s)
        if wurzel is not None:
            roh = [(it.findtext("title"), it.findtext("link"), it.findtext("guid"), it.findtext("pubDate"),
                    it.findtext("description")) for it in wurzel.iter("item")]
            notbehelf = False
        else:
            roh = _feed_regex(s) if "<item" in s else []
            notbehelf = True
        out, ids = [], set()
        for titel, link, guid, pub, teaser in roh:
            t = g.kurz(titel)
            u = url(g.text(link)) or url(g.text(guid))
            kid = art_id(u)
            if not t or not u or not kid or kid in ids:
                continue
            ids.add(kid)
            out.append({"id": kid, "t": t, "u": u, "d": g.rfc822(pub), "teaser": g.kurz(teaser, 1000)})
        return out, notbehelf and bool(out)
    except Exception:
        return [], False


def parse_feed(text, alle=False):
    """RSS-Text → Einträge (g.eintrag), neueste zuerst; ohne alle=True nur mit Ortsbezug. Werbung und Privates
    fliegen immer raus. Ohne Schlagworte der Artikelseite (die kennt erst holen()). Wirft nie; Müll ergibt []."""
    try:
        items = []
        for r in roh_feed(text)[0]:
            if ist_werbung(r["t"], r["u"], r["teaser"]) or g.privat(r["t"]):
                continue
            if not alle and not ort(r["t"], r["teaser"], adress_text(r["u"])):
                continue
            items.append(g.eintrag(r["t"], r["u"], r["d"], NAME, kategorie(r["t"])))
        return ordnen(items)
    except Exception:
        return []


# ---------- Ortsseite ----------

def _bereiche(s):
    """Die Teaser-Abschnitte der Ortsseite (<section class="… keywords">, samt verschachtelter Abschnitte)."""
    out, bis = [], 0
    for m in SEKTION_RE.finditer(s):
        if m.start() < bis:            # liegt in einem schon gelesenen Abschnitt
            continue
        tiefe, ende = 0, len(s)
        for t in SEKTION_TAG.finditer(s, m.start()):
            tiefe += -1 if t.group(0)[1] == "/" else 1
            if tiefe <= 0:
                ende = t.end()
                break
        out.append(s[m.start():ende])
        bis = ende
    return out


def _bloecke(s):
    teile = s.split("<article")
    return [t.split("</article>", 1)[0] for t in teile[1:]]


def roh_ort(text):
    """Ortsseite → (Einträge in Seitenreihenfolge, Notbehelf benutzt?). Eintrag: {id, t, u, g, p}; g: Titel war
    gekürzt (endet dann auf „ …“), p: True bei AZ-Plus-Abzeichen im Teaser (zurzeit nie zu sehen). Notbehelf: keine
    Teaser-Abschnitte gefunden, dann alle <article> der Seite. Wirft nie."""
    try:
        s = g.text(text)[:MAX_ROH]
        bereiche = _bereiche(s)
        notbehelf = not bereiche
        bloecke = [b for x in (bereiche or [s]) for b in _bloecke(x)]
        out, ids = [], set()
        for block in bloecke:
            m = HEADLINE_RE.search(block)
            if not m:
                continue
            u = url(g.clean(m.group(1)))
            kid = art_id(u)
            t = g.kurz(m.group(2))
            if not u or not kid or not t or kid in ids:
                continue
            ids.add(kid)
            gekuerzt = bool(GEKUERZT_RE.search(t))
            if gekuerzt:
                t = GEKUERZT_RE.sub("", t) + " …"
            out.append({"id": kid, "t": t, "u": u, "g": gekuerzt, "p": True if PLUS_RE.search(block) else None})
        return out, notbehelf and bool(out)
    except Exception:
        return [], False


def parse_ort(text):
    """Ortsseite → Einträge {id, t, u, g, p} in Seitenreihenfolge (neueste zuerst). Wirft nie; Müll ergibt []."""
    return roh_ort(text)[0]


# ---------- Artikelseite (nur Metadaten) ----------

def _objekte(j):
    kandidaten = j if isinstance(j, list) else [j]
    for o in kandidaten[:50]:
        if isinstance(o, dict):
            yield o
            if isinstance(o.get("@graph"), list):
                yield from (x for x in o["@graph"][:50] if isinstance(x, dict))


def _ist_artikel(o):
    typ = o.get("@type")
    return any(isinstance(x, str) and "Article" in x for x in (typ if isinstance(typ, list) else [typ]))


def _meta(rx, s):
    m = rx.search(s)
    return (m.group(1) if m.group(1) is not None else m.group(2)) if m else None


def parse_artikel(text):
    """Kopf der Artikelseite → {"t": Titel, "d": Zeit (ISO), "p": AZ-Plus (True/False/None), "b": Schlagworte
    sprechen für Blaulicht, "w": Schlagworte sprechen für Werbung}; {} ohne Titel, Zeit und Paywall-Merker.
    Gelesen wird nur JSON-LD (headline, datePublished, isAccessibleForFree, keywords), meta keywords,
    og:title, article:published_time und contentIsPaywall – kein Text, kein Autor. Wirft nie."""
    try:
        s = g.text(text)[:MAX_ROH]
        t = d = p = None
        kws = []
        for b in LDJSON_RE.findall(s):
            try:
                j = json.loads(b)
            except (ValueError, RecursionError):
                continue
            for o in _objekte(j):
                if not _ist_artikel(o):
                    continue
                if t is None and isinstance(o.get("headline"), str):
                    t = g.kurz(o["headline"]) or None
                if d is None and isinstance(o.get("datePublished"), str):
                    d = g.iso_lesen(o["datePublished"])
                frei = o.get("isAccessibleForFree")
                if frei in (False, "false", "False"):
                    p = True
                elif frei in (True, "true", "True") and p is None:
                    p = False
                kw = o.get("keywords")
                if isinstance(kw, str):
                    kws.append(kw)
                elif isinstance(kw, list):
                    kws.extend(x for x in kw[:100] if isinstance(x, str))
        if t is None:
            t = g.kurz(_meta(META_TITEL, s)) or None
        if d is None:
            d = g.iso_lesen(_meta(META_ZEIT, s) or "")
        if p is None:
            m = PAYWALL_RE.search(s)
            p = (m.group(1) == "true") if m else None
        for rx in META_KEYWORDS:
            kws.append(_meta(rx, s) or "")
        if t is None and d is None and p is None:
            return {}
        woerter = [g.clean(w) for w in re.split(r"[,;|]|\.\s", ",".join(kws)) if g.clean(w)]
        return {"t": t, "d": d, "p": p, "b": any(BLAULICHT_KW.search(w) for w in woerter),
                "w": any(w.lower() in WERBUNG_KW for w in woerter)}
    except Exception:
        return {}


# ---------- merk ----------

def _zahl(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def merk_lesen(merk):
    """merk → (art, orte), geprüft; Müll fällt heraus. Wirft nie.
    art:  {Kennung: {u, t, d?, g?, m?, f?, b?, w?, p?, x?}}
    orte: {slug: {"z": letzter erfolgreicher Abruf (Unix-Sekunden), "ids": [Kennungen in Seitenfolge]}}"""
    art, orte = {}, {}
    try:
        if not isinstance(merk, dict) or merk.get("v") != MERK_V:
            return art, orte
        a = merk.get("art")
        for kid, e in (list(a.items())[:MERK_MAX_ART * 2] if isinstance(a, dict) else []):
            if not isinstance(kid, str) or not KENNUNG.fullmatch(kid) or not isinstance(e, dict):
                continue
            u = url(e.get("u"))
            t = g.kurz(e["t"]) if isinstance(e.get("t"), str) else ""
            if not u or not t or art_id(u) != kid:
                continue
            x = {"u": u, "t": t}
            if isinstance(e.get("d"), str) and zeit(e["d"]):
                x["d"] = e["d"]
            for f in ("g", "m", "f", "b", "w", "p"):
                if e.get(f) is True or (e.get(f) == 1 and not isinstance(e.get(f), float)):
                    x[f] = 1
            if isinstance(e.get("x"), str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", e["x"]):
                x["x"] = e["x"]
            art[kid] = x
        o = merk.get("orte")
        for slug, _ in ORTE:
            v = o.get(slug) if isinstance(o, dict) else None
            if not isinstance(v, dict):
                continue
            ids = v.get("ids") if isinstance(v.get("ids"), list) else []
            orte[slug] = {"z": int(v["z"]) if _zahl(v.get("z")) and 0 <= v["z"] < 1e11 else 0,
                          "ids": list(dict.fromkeys(k for k in ids if isinstance(k, str) and KENNUNG.fullmatch(k)))
                          [:ORT_LISTE]}
    except Exception:
        return {}, {}
    return art, orte


def _merk_schreiben(merk, art, orte, schuetzen):
    """Eigenen Stand in merk ablegen (ersetzt den alten ganz); auf MERK_MAX_ART / MERK_MAX_BYTES gekürzt,
    zuerst die ältesten Feed-Treffer, die auf keiner Ortsseite stehen."""
    if len(art) > MERK_MAX_ART or len(json.dumps(art, ensure_ascii=False)) > MERK_MAX_BYTES:
        frei = sorted((k for k in art if k not in schuetzen), key=lambda k: (art[k].get("d") or "", int(k)))
        while frei and (len(art) > MERK_MAX_ART or len(json.dumps(art, ensure_ascii=False)) > MERK_MAX_BYTES):
            del art[frei.pop(0)]
    merk.clear()
    merk.update({"v": MERK_V, "art": art, "orte": orte})


# ---------- Abruf ----------

def _jetzt(jetzt):
    if not isinstance(jetzt, datetime):
        return datetime.now(g.BERLIN)
    return jetzt.replace(tzinfo=g.BERLIN) if jetzt.tzinfo is None else jetzt.astimezone(g.BERLIN)


def _mit_pause(get):
    """get() mit PAUSE vor jeder weiteren Anfrage dieses Aufrufs."""
    stand = {"n": 0}

    def holer(adresse):
        if stand["n"]:
            time.sleep(PAUSE)
        stand["n"] += 1
        return get(adresse)
    return holer


def _faellig(z, jetzt):
    ts = jetzt.timestamp()
    return not z or ts - z >= ORT_INTERVALL - 300 or z > ts + 300


def _frisch(d, jetzt):
    z = zeit(d)
    return bool(z) and jetzt - timedelta(days=MAX_TAGE) <= z <= jetzt + ZUKUNFT


def _zu_alt(d, jetzt):
    z = zeit(d)
    return bool(z) and z < jetzt - timedelta(days=MAX_TAGE)


def _titel_von_ortsseite(e, r):
    """Titel eines Ortsseiten-Eintrags: der Feed-Titel bleibt (aktuell und ungekürzt); ein ungekürzter Ortsseiten-Titel
    gilt; ein gekürzter nur, wenn der gemerkte volle Titel (Artikelseite) nicht mehr dazu passt."""
    if e.get("f") and e.get("t"):
        return
    if not r["g"]:
        e["t"] = r["t"]
        e.pop("g", None)
        return
    anfang = norm_titel(GEKUERZT_RE.sub("", r["t"]))
    if e.get("t") and not e.get("g") and norm_titel(e["t"]).startswith(anfang):
        return
    e["t"], e["g"] = r["t"], 1


def _feed_lesen(get, art, fehler):
    """Feed lesen, Treffer in art eintragen (f). → (Kennungen im Feed, Grenze für „verschwunden“ oder None).
    Die Grenze (kleinste Kennung, ältestes Datum) gibt es nur bei vollständig gelesenem Feed."""
    try:
        roh, notbehelf = roh_feed(get(FEED))
    except Exception as e:
        fehler.append("Feed: " + _kurz_fehler(e))
        return set(), None
    if not roh:
        fehler.append("Feed: 0 Einträge gelesen – Seite geändert?")
        return set(), None
    if notbehelf:
        fehler.append("Feed: kein gültiges XML (Notbehelf)")
    for r in roh:
        e = art.get(r["id"])
        if ist_werbung(r["t"], r["u"], r["teaser"]) or g.privat(r["t"]):
            if e:
                e["w"] = 1
            continue
        if not ort(r["t"], r["teaser"], adress_text(r["u"])):
            if e:
                e.pop("f", None)      # Ortsbezug weggefallen (Titel oder Teaser geändert)
            continue
        e = art.setdefault(r["id"], {})
        e.update(u=r["u"], t=r["t"], f=1)
        e.pop("g", None)
        if r["d"]:
            e["d"] = r["d"]
    zeiten = [zeit(r["d"]) for r in roh if zeit(r["d"])]
    grenze = None
    if not notbehelf and len(roh) >= 20 and zeiten:
        grenze = (min(int(r["id"]) for r in roh), min(zeiten))
    return {r["id"] for r in roh}, grenze


def _ortsseiten(get, art, orte, jetzt, fehler):
    """Fällige Ortsseiten lesen, Einträge in art und orte. → {slug: [Kennungen]} (neu gelesen oder gemerkt)."""
    listen = {}
    for slug, name in ORTE:
        o = orte.get(slug) or {"z": 0, "ids": []}
        if _faellig(o.get("z"), jetzt):
            try:
                roh, notbehelf = roh_ort(get(f"{AZ}/ort/{slug}/"))
                if not roh:
                    fehler.append(f"Ortsseite {name}: 0 Einträge gelesen – Seite geändert?")
                else:
                    if notbehelf:
                        fehler.append(f"Ortsseite {name}: Aufbau geändert (Notbehelf)")
                    roh = roh[:ORT_LISTE]
                    o = {"z": int(jetzt.timestamp()), "ids": [r["id"] for r in roh]}
                    for pos, r in enumerate(roh):
                        e = art.get(r["id"])
                        if e is None:
                            if pos >= ORT_MAX or ist_werbung(r["t"], r["u"]) or g.privat(r["t"]):
                                continue
                            e = art[r["id"]] = {}
                        if not e.get("f"):
                            e["u"] = r["u"]   # Feed-Adresse hat Vorrang, sonst die aktuelle der Ortsseite
                        _titel_von_ortsseite(e, r)
                        if r["p"]:
                            e["p"] = 1
            except Exception as ex:
                fehler.append(f"Ortsseite {name}: {_kurz_fehler(ex)}")
        orte[slug] = o
        listen[slug] = [k for k in o["ids"]]
    return listen


def _details(get, art, listen, jetzt, fehler):
    """Artikelseiten für noch unbekannte Artikel, einzeln ausgewählt: zuerst Feed-Treffer (neueste zuerst), dann die
    Ortsseiten nach Position (abwechselnd). Unter einem schon als zu alt bekannten Eintrag seiner Ortsseite kommt ein
    Eintrag erst danach dran, unter zweien gar nicht mehr (die Seite ist nach Datum geordnet; zwei, falls oben ein
    alter Artikel angeheftet ist)."""
    heute = jetzt.date().isoformat()

    def offen(e):
        return bool(e) and not e.get("m") and not e.get("w") and (e.get("x") or "") < heute

    def naechster(versucht):
        kand = [(0, 0, -_sortkey(e)[1], 0, k) for k, e in art.items() if e.get("f") and offen(e) and k not in versucht]
        for pi, (slug, _) in enumerate(ORTE):
            alt = 0
            for pos, kid in enumerate(listen.get(slug, [])[:ORT_MAX]):
                e = art.get(kid)
                if alt >= 2:
                    break
                if offen(e) and kid not in versucht:
                    kand.append((1, alt, pos, pi, kid))
                elif e and _zu_alt(e.get("d"), jetzt):
                    alt += 1
        return min(kand)[-1] if kand else None

    versucht, erfolge, grund = set(), 0, None
    while len(versucht) < MAX_DETAIL:
        kid = naechster(versucht)
        if kid is None:
            break
        versucht.add(kid)
        e = art[kid]
        try:
            a = parse_artikel(get(e["u"]))
        except Exception as ex:
            a, grund = {}, _kurz_fehler(ex)
        if not a or not (a.get("d") or e.get("d")):
            e["x"] = heute            # morgen erneut versuchen
            continue
        erfolge += 1
        e["m"] = 1
        e.pop("x", None)
        if a.get("t") and (e.get("g") or not e.get("t")):
            e["t"] = a["t"]
            e.pop("g", None)
        if a.get("d") and not (e.get("f") and e.get("d")):
            e["d"] = a["d"]
        if a.get("p") is not None:
            e.pop("p", None)
            if a["p"]:
                e["p"] = 1
        for f in ("b", "w"):
            if a.get(f):
                e[f] = 1
    if versucht and not erfolge:
        fehler.append(f"Artikelseiten: {len(versucht)}× ohne Datum"
                      + (f" ({grund})" if grund else " – Seite geändert?"))


def holen(get, merk, jetzt):
    """Holt AZ-Schlagzeilen mit Bezug zu Bezirk 22 über get(url) -> str. Gibt (items, fehler_oder_None), wirft nie.

    Anfragen je Aufruf: Feed (1), fällige Ortsseiten (0 oder 2, alle ORT_INTERVALL), Artikelseiten (höchstens
    MAX_DETAIL), mit PAUSE dazwischen. Im eingeschwungenen Zustand meist nur der Feed.
    merk (einige KB, höchstens MERK_MAX_BYTES für die Artikel): {"v": 1, "art": {Kennung: {...}}, "orte": {...}}
      art[Kennung]: u Adresse, t Titel, d Datum, g Titel gekürzt, m Artikelseite gelesen, x Tag des letzten
        Fehlversuchs (erneut ab dem Folgetag), f Feed-Treffer, b Blaulicht-Schlagworte, w Werbung, p AZ-Plus.
      orte[slug]: z letzter erfolgreicher Abruf (Unix-Sekunden), ids Kennungen der Seite (neueste zuerst).
    Gemerkt bleiben Artikel, die auf einer (gemerkten) Ortsseiten-Liste stehen, und Feed-Treffer bis MAX_TAGE.
    Ein Feed-Treffer, der im Zeitraum des Feeds fehlt (Kennung und Datum jünger als dessen ältester Eintrag), gilt
    als gelöscht. Fällt der Feed oder eine Ortsseite aus, kommen deren bekannte Einträge aus merk (mit fehler)."""
    try:
        jetzt = _jetzt(jetzt)
        if not isinstance(merk, dict):
            merk = {}
        holer = _mit_pause(get)
        art, orte = merk_lesen(merk)
        fehler = []
        feed_ids, grenze = _feed_lesen(holer, art, fehler)
        listen = _ortsseiten(holer, art, orte, jetzt, fehler)
        _details(holer, art, listen, jetzt, fehler)

        gelistet = {k for ids in listen.values() for k in ids}
        for kid, e in list(art.items()):
            if e.get("f") and grenze and kid not in feed_ids and int(kid) > grenze[0] \
                    and (zeit(e.get("d")) or grenze[1]) > grenze[1]:
                e.pop("f")            # im Zeitraum des Feeds verschwunden: gelöscht oder verschoben
            if kid not in gelistet and not (e.get("f") and not _zu_alt(e.get("d"), jetzt) and e.get("d")):
                del art[kid]

        items = []
        for kid, e in art.items():
            if not (kid in gelistet or e.get("f")) or not _frisch(e.get("d"), jetzt):
                continue
            if e.get("w") or ist_werbung(e["t"], e["u"]) or g.privat(e["t"]):
                continue
            items.append(g.eintrag(e["t"], e["u"], e["d"], NAME, kategorie(e["t"], e.get("b")), e.get("p") == 1))
        items = ordnen(items)[:MAX_N]
        for e in art.values():            # Titel über Privatpersonen (Nachruf …) nicht im öffentlichen Merkzettel halten
            if g.privat(e["t"]):
                e["t"], e["w"] = "(ausgeschlossen)", 1
                e.pop("g", None)
        _merk_schreiben(merk, art, orte, gelistet)
        return items, ("; ".join(fehler) or None)
    except Exception as e:
        return [], "interner Fehler " + _kurz_fehler(e)
