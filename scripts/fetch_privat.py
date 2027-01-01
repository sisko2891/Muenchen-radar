#!/usr/bin/env python3
"""Holt die eigenen Einträge, verschlüsselt sie mit der PIN und legt sie im geschützten Speicher ab (Dienst `daten/`).

Im öffentlichen Projekt und im öffentlichen Protokoll erscheint davon nichts – weder Inhalte noch Zählwerte.
Verschlüsselung: PBKDF2-SHA256 (600 000 Runden) + AES-256-GCM, im Browser per WebCrypto lesbar.
Aufruf:  fetch_privat.py   -> abrufen und ablegen
"""
import base64
import contextlib
import hashlib
import http.cookiejar
import io
import json
import os
import random
import re
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import daten  # noqa: E402 – geschützter Speicher

# Adresse des Dienstplan-Portals (mit Pfad, z. B. https://portal.example/app) kommt aus dem Secret DIENSTPLAN_URL –
# sie steht bewusst nicht im öffentlichen Projekt. Alle Wege unten sind relativ dazu.
BASE = os.environ.get("DIENSTPLAN_URL", "").strip().rstrip("/") + "/"
READ = "schedules/duty/week/weekItems-read"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
PAD_TO = 32768  # feste Größe, damit die Länge nichts verrät
ITER = 600_000

jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
op.addheaders = [("User-Agent", UA), ("Accept-Language", "de-DE,de;q=0.9"),
                 ("X-Requested-With", "XMLHttpRequest")]


def req_roh(path, data=None):
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    with op.open(urllib.parse.urljoin(BASE, path), body, timeout=40) as r:
        return r.read()


def req(path, data=None):
    return req_roh(path, data).decode("utf-8", "replace")


def login():
    user, pw = os.environ.get("DIENSTPLAN_USER", ""), os.environ.get("DIENSTPLAN_PASS", "")
    req("signin")
    page = req("signIn", {"AccountName": user, "Password": pw})
    if 'id="loginForm"' in page:
        raise SystemExit("Login fehlgeschlagen")
    req("schedules/duty/week")


def read_items(extra=None):
    params = {"sort": "", "page": "1", "pageSize": "500", "group": "", "filter": ""}
    params.update(extra or {})
    d = json.loads(req(READ, params))
    return d.get("Data") or []


def item_date(it):
    m = re.search(r"/Date\((-?\d+)", it.get("Date") or "")
    if m:
        # .NET liefert Mitternacht lokaler Zeit; +12 h verhindert Verrutschen über UTC
        return (datetime.fromtimestamp(int(m.group(1)) / 1000, timezone.utc) + timedelta(hours=12)).date()
    m = re.match(r"(\d{2})\.(\d{2})\.(\d{4})", it.get("DateString") or "")
    return date(int(m.group(3)), int(m.group(2)), int(m.group(1))) if m else None


def hhmm(s):
    m = re.search(r"(\d{1,2}):(\d{2})", s or "")
    return f"{int(m.group(1)):02d}:{m.group(2)}" if m else None


def normalize(items):
    out = []
    for it in items:
        d = item_date(it)
        if not d:
            continue
        desc = (it.get("ActivityDescription") or "").strip()
        start, end = hhmm(it.get("StartTime")), hhmm(it.get("EndTime"))
        # „gesperrt“ steht im Dienstnamen bzw. im Status. Die Bemerkung zählt bewusst nicht mit: Dort kann das Wort
        # zufällig vorkommen („Haltestelle … gesperrt“) – der Tag würde sonst fälschlich als gesperrt gelten.
        text = " ".join(str(it.get(k) or "") for k in ("ActivityDescription", "DriverInformationStatusDisplayName"))
        out.append({
            "d": d.isoformat(),
            "name": desc,
            "von": start,
            "bis": end,
            "ueber": bool(start and end and end <= start),  # endet am Folgetag
            "gesperrt": bool(re.search(r"gesperrt", text, re.I)),
            "bem": (it.get("Remark") or "").strip(),
        })
    # doppelte Zeilen entfernen, sortieren
    seen, res = set(), []
    for e in sorted(out, key=lambda e: (e["d"], e["von"] or "")):
        # Zeilen ohne Uhrzeit („Änd“ u. Ä.) mit verschiedener Bemerkung bleiben beide; Dienste mit Uhrzeit wie bisher
        k = (e["d"], e["name"], e["von"], e["bis"], "" if e["von"] else e["bem"])
        if k not in seen:
            seen.add(k)
            res.append(e)
    return res


# ---- Stundenkonto: Zeitkonten 1–3 (Z1–Z3) und die drei Positionen der Nachtstunden des laufenden Zeitraums ----
# Die Seite lädt ihre Daten nach: erst die Abrechnungszeiträume (neuester zuerst), dann die Positionen des gewählten
# Zeitraums. Gelesen werden nur die benötigten Zeilen; ins öffentliche Protokoll gelangt davon nichts.
KONTO = "timeInformation/account/workingTimeAccount"
KONTO_PARAM = "workingTimeAccountKeyInfo"           # so fragt die Seite die Positionen eines Zeitraums ab
KONTO_Z = {1: 500, 2: 600, 3: 630}                  # Position der Zeitkonten 1–3, falls die Bezeichnung einmal abweicht
KONTO_NACHT = (90201, 90202, 90203)                 # Positionen unter „NACHTSTUNDEN“ (Monat, Jahr mit/ohne Restwert)
KONTO_FEHL_MAX = 3                                  # so oft in Folge darf das Konto unlesbar sein, bevor es gemeldet wird


def _minuten(v):
    """„12:34“, „-1:15“ → Minuten (mit Vorzeichen); None, wenn es keine Zeitangabe ist."""
    m = re.fullmatch(r"\s*([-+−]?)\s*(\d{1,5}):([0-5]\d)\s*", str(v if v is not None else ""))
    if not m:
        return None
    n = int(m.group(2)) * 60 + int(m.group(3))
    return -n if m.group(1) in ("-", "−") else n


def _konto_tag(t):
    """Beginn eines Zeitraums („/Date(ms)/“, ISO oder TT.MM.JJJJ) → Kalendertag in München; "" wenn unlesbar."""
    try:
        m = re.search(r"/Date\((-?\d{1,15})", str(t))
        if m:
            return datetime.fromtimestamp(int(m.group(1)) / 1000, ZoneInfo("Europe/Berlin")).date().isoformat()
        m = re.search(r"(\d{4})-(\d{2})-(\d{2})", str(t))
        if m:
            return date(*map(int, m.groups())).isoformat()
        m = re.search(r"\b(\d{2})\.(\d{2})\.(\d{4})\b", str(t))
        if m:
            return date(int(m.group(3)), int(m.group(2)), int(m.group(1))).isoformat()
    except (OverflowError, ValueError, OSError):   # z. B. Platzhalter für „offen“ (Jahr 9999 und mehr)
        pass
    return ""


def _nacht_name(t):
    """„Stand-aktueller Monat“ → „aktueller Monat“ (Rückfall, wenn eine Zeile nicht zuzuordnen ist)."""
    t = re.sub(r"\s+", " ", str(t)).strip()
    kurz = re.sub(r"^Nacht\w*\.?\s*", "", re.sub(r"^Stand\b[\s-]*", "", t, flags=re.I), flags=re.I).strip(" -:")
    return (kurz or t)[:40]


# Die drei Nachtstunden-Zeilen des Portals, in der gewünschten Reihenfolge und mit klaren Namen:
#   „Stand-aktueller Monat“                 → Aktueller Monat
#   „Stand aktuelles Jahr (o. Restwert)“    → Dieses Jahr
#   „Stand aktuelles Jahr (mit Restwert)“   → Mit Restwert Vorjahr (dieses Jahr samt Rest aus dem Vorjahr)
NACHT_ARTEN = (("monat", "Aktueller Monat"), ("jahr", "Dieses Jahr"), ("rest", "Mit Restwert Vorjahr"))


def _nacht_art(name):
    """Nur die bekannten Portal-Bezeichnungen (genau, bis auf Groß-/Kleinschreibung und Leerzeichen) – Ähnliches wie
    „Vormonat“ oder „Vorjahr (mit Restwert)“ wird bewusst nicht zugeordnet."""
    t = re.sub(r"\s+", " ", str(name)).strip().lower()
    if re.fullmatch(r"stand ?-? ?aktuelle[rn]? monat:?", t):
        return "monat"
    m = re.fullmatch(r"stand ?-? ?aktuelles jahr ?\( ?(mit |o\. ?|ohne )restwert ?\):?", t)
    if m:
        return "rest" if m.group(1).startswith("mit") else "jahr"
    return None


def _nacht_ordnen(roh):
    """[(Portalname, Minuten)] → [{t, m}] in fester Reihenfolge. Genommen werden nur genau erkannte Zeilen; Unbekanntes
    im Abschnitt (z. B. eine neue Zeile „Vormonat“) bleibt weg. Wird gar nichts erkannt oder eine Art doppelt, bleibt es
    bei Portal-Reihenfolge und gekürzten Portalnamen – lieber unschön als falsch beschriftet."""
    bekannt = [(_nacht_art(n), m) for n, m in roh if _nacht_art(n)]
    if bekannt and len({a for a, _ in bekannt}) == len(bekannt):
        nach = dict(bekannt)
        return [{"t": t, "m": nach[a]} for a, t in NACHT_ARTEN if a in nach]
    return [{"t": _nacht_name(n), "m": m} for n, m in roh][:3]


def konto_zeilen(zeilen):
    """Aus den Positionen des Zeitraums: {"z": [{k, m}], "n": [{t, m}]} – nur Z1–Z3 und die drei Nachtpositionen."""
    zeilen = sorted((r for r in zeilen if isinstance(r, dict)), key=lambda r: r.get("Position") if isinstance(r.get("Position"), int) else 10 ** 9)
    name = lambda r: re.sub(r"\s+", " ", str(r.get("Name") or "")).strip()
    z = []
    for i, pos in KONTO_Z.items():
        r = next((r for r in zeilen if re.fullmatch(rf"Zeitkonto {i}", name(r), re.I)), None) or next((r for r in zeilen if r.get("Position") == pos), None)
        m = _minuten(r.get("Value")) if r else None
        if m is not None and abs(m) < 10 ** 6:
            z.append({"k": f"Z{i}", "m": m})
    n = []
    kopf = next((i for i, r in enumerate(zeilen) if re.fullmatch(r"-*\s*NACHTSTUNDEN\s*-*", name(r), re.I)), None)
    if kopf is not None:
        erste, block = None, 0
        for r in zeilen[kopf + 1:]:
            pos = r.get("Position") if isinstance(r.get("Position"), int) else None
            erste = erste if erste is not None else pos
            # Ende des Abschnitts: Trenner oder nächste Überschrift („-- … --“), oder ein anderer Positionsblock
            if re.match(r"^\s*-{2,}", name(r)) or block >= 20 or (erste is not None and pos is not None and pos // 100 != erste // 100):
                break
            block += 1                     # alle Zeilen des Abschnitts zählen, auch ohne lesbaren Wert
            m = _minuten(r.get("Value"))
            if m is not None and abs(m) < 10 ** 6:
                n.append((name(r), m))
    if not n:   # Überschrift nicht gefunden: feste Positionen
        for pos in KONTO_NACHT:
            r = next((r for r in zeilen if r.get("Position") == pos), None)
            m = _minuten(r.get("Value")) if r else None
            if m is not None and abs(m) < 10 ** 6:
                n.append((name(r), m))
    return {"z": z, "n": _nacht_ordnen(n)}


def konto_lesen():
    """Stundenkonto des laufenden Zeitraums (Anmeldung muss bestehen). Wirft bei jeder Unstimmigkeit – dann bleibt
    der letzte Stand."""
    seite = req(KONTO)
    if 'id="loginForm"' in seite:
        raise RuntimeError("nicht angemeldet")
    adressen = {u.split("?")[0].rsplit("/", 1)[-1]: u for u in
                (x.replace("\\u0026", "&").replace("\\/", "/") for x in re.findall(r'"url"\s*:\s*"([^"]{1,300})"', seite))}
    liste_url, pos_url = adressen.get("getWorkingTimeAccounts"), adressen.get("getWorkingTimeAccountItems")
    if not liste_url or not pos_url:
        raise RuntimeError("Datenquellen nicht gefunden")
    liste = json.loads(req(liste_url))
    if not isinstance(liste, list) or not liste:
        raise RuntimeError("keine Zeiträume")
    heute_s = heute().isoformat()
    laufend = [x for x in liste if isinstance(x, dict) and x.get("KeyInfo") and _konto_tag(x.get("Begin")) and _konto_tag(x.get("Begin")) <= heute_s]
    if not laufend:   # lieber den letzten Stand behalten als einen falschen (künftigen) Zeitraum zeigen
        raise RuntimeError("laufender Zeitraum nicht erkennbar")
    akt = max(laufend, key=lambda x: _konto_tag(x.get("Begin")))
    d = json.loads(req(pos_url, {"sort": "", "page": "1", "pageSize": "500", "group": "", "filter": "", KONTO_PARAM: str(akt["KeyInfo"])}))
    zeilen = d.get("Data") if isinstance(d, dict) else None
    if not isinstance(zeilen, list) or not zeilen:
        raise RuntimeError("keine Positionen")
    k = konto_zeilen(zeilen)
    if not k["z"] and not k["n"]:
        raise RuntimeError("Z1–Z3 und Nachtstunden nicht gefunden")
    zr = re.sub(r"\s+", " ", str(akt.get("RepresentationText") or "")).strip()[:40]
    return {"stand": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), **({"zeitraum": zr} if zr else {}), **k}


# ---- Druckansicht der Wochenübersicht: Nur dort steht bei gesperrten Tagen in der Spalte „Bemerkung“, was geplant ist ----
DRUCK = "report/report/preview?rt=IndividualWeekDutyRosterReport&mm=true"
# Beginn einer Tageszeile: Wochentag und Datum. Je nach PDF-Leser stehen die Zellen einer Zeile nebeneinander oder
# jede in einer eigenen Textzeile – deshalb dürfen zwischen ihnen auch Zeilenwechsel liegen.
_DRUCK_TAG = re.compile(r"^[ \t]*(?:Mo|Di|Mi|Do|Fr|Sa|So)\.?\s+(\d{2})\.(\d{2})\.(\d{4}|\d{2})\b", re.M)
# Hier endet eine Bemerkung spätestens: Tabellenkopf, Kopf mit Namen, Seitenzahl, Druckdatum am Fuß
_DRUCK_ENDE = re.compile(r"^[ \t]*(?:(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag),\s*\d|Tag\s+Datum\b|Name,|Seite\s+\d)", re.M | re.I)


def druck_zeilen():
    """Textzeilen der Druckansicht. Die Seite zeigt ein PDF in einem Betrachter; dessen Adresse steht in der Seite.
    Der Zeitraum ist fest (15 Tage ab heute): Die Druckansicht kennt keine Wochenauswahl, und Datumsangaben in der
    Adresse wirken sich nicht aus (im November 2026 ausprobiert)."""
    seite = req(DRUCK)
    m = re.search(r"(?:/[A-Za-z0-9_-]+)*/report/report/Pdf/IndividualWeekDutyRosterReport/[A-Za-z0-9_./?=&%:;()\\-]+", seite)
    if not m:
        raise RuntimeError("Adresse des Berichts fehlt")
    adresse = m.group(0).replace("\\u0026", "&").replace("&amp;", "&").replace("\\/", "/")
    import logging
    import warnings
    from pypdf import PdfReader
    logging.getLogger("pypdf").setLevel(logging.CRITICAL)   # Hinweise zu PDF-Mängeln gäbe es nur bei echten Abrufen
    pdf = req_roh(adresse)
    if not pdf.startswith(b"%PDF"):
        raise RuntimeError("Bericht ist kein PDF")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return [z for seite in PdfReader(io.BytesIO(pdf)).pages for z in (seite.extract_text() or "").splitlines()]


def druck_lesen(zeilen):
    """Aus den Textzeilen der Druckansicht: ({Tag: Bemerkung} für gesperrte Tage, alle Tage, die sie abdeckt).
    Eine Tageszeile beginnt mit Wochentag und Datum („Sa 21.11.26 gesperrt …“); alles bis zur nächsten Tageszeile
    oder zum Seitenfuß gehört zu ihr. Bei gesperrten Tagen steht nach „gesperrt“ nur noch die Bemerkung."""
    text = "\n".join(zeilen)
    anf = list(_DRUCK_TAG.finditer(text))
    tage, bem = set(), {}
    for m, nxt in zip(anf, anf[1:] + [None]):
        jahr = int(m.group(3))
        try:
            d = date(jahr + (2000 if jahr < 100 else 0), int(m.group(2)), int(m.group(1))).isoformat()
        except ValueError:
            continue
        tage.add(d)
        rest = text[m.end():nxt.start() if nxt else len(text)]
        e = _DRUCK_ENDE.search(rest)
        if e:
            rest = rest[:e.start()]
        g = re.match(r"\s*gesperrt\b(.*)$", rest, re.I | re.S)
        if g:
            bem[d] = " ".join(g.group(1).split())[:120]
    return bem, tage


def _ist_aend(e):
    """Tag mit dem Kürzel „Änd“ (geänderter Dienst ohne Uhrzeit); was gilt, steht in der Bemerkung der Wochenliste."""
    return not e["von"] and not e["gesperrt"] and bool(re.match(r"änd", (e["name"] or "").strip(), re.I))


def _merken(merk, k, neu, now):
    """Hält unter k den Text neu fest. Stand vorher etwas anderes da, gilt das als Änderung (mit Zeitpunkt und
    vorherigem Text); die erste Eintragung nach „leer“ ist keine."""
    st = merk.get(k)
    if st is None:
        merk[k] = {"t": neu}
    elif st.get("t", "") != neu:
        if not st.get("t") and neu == st.get("alt"):   # gestrichen und wieder eingetragen: keine Änderung „X → X“
            merk[k] = {"t": neu}
        elif st.get("t") or st.get("seit"):
            merk[k] = {"t": neu, "alt": st.get("t") or st.get("alt", ""), "seit": now}
        else:
            merk[k] = {"t": neu}


def bemerkungen(items, merk_alt, druck, now):
    """Bemerkungen gesperrter Tage (aus der Druckansicht) und von „Änd“-Tagen (aus der Wochenliste): trägt sie ein
    und hält fest, wenn sie sich ändern.
    items: Rohzeilen mit dem Datum, unter dem das Portal sie führt. druck: Ergebnis von druck_lesen oder None, wenn
    die Druckansicht nicht lesbar war – dann bleibt bei gesperrten Tagen der zuletzt bekannte Stand stehen.
    Rückgabe: neuer Merker {Tag: {...}} für gesperrte Tage und {Tag + "|a": {...}} für „Änd“-Tage, jeweils
    {"t": Bemerkung, "alt": vorherige, "seit": Zeitpunkt der Änderung}."""
    merk = {d: dict(v) for d, v in (merk_alt or {}).items() if isinstance(v, dict)}
    gesperrt = {e["d"] for e in items if e["gesperrt"]}
    if druck:
        bem, tage = druck
        for d in gesperrt & tage:
            _merken(merk, d, bem.get(d, ""), now)
    aend = {}
    for e in items:
        if _ist_aend(e):
            aend.setdefault(e["d"], []).append(" ".join((e.get("bem") or "").split()))
    for d, texte in aend.items():
        _merken(merk, d + "|a", " / ".join(dict.fromkeys(t for t in texte if t)), now)
    # Tage, die nicht mehr gesperrt bzw. nicht mehr „Änd“ sind, vergessen
    merk = {k: v for k, v in merk.items() if k in gesperrt or (k.endswith("|a") and k[:-2] in aend)}
    for e in items:
        if e["gesperrt"]:
            st = merk.get(e["d"])
            if st and st.get("t"):
                e["bem"] = st["t"]
        else:
            st = merk.get(e["d"] + "|a") if _ist_aend(e) else None
        if st and st.get("seit"):
            e["bemAlt"], e["bemSeit"] = st.get("alt", ""), st["seit"]
    return merk


TURBO = []  # Beginnzeiten der Schichtfolge (4 Dienste in 3 Tagen): aus den Regeln, siehe regeln_feld(); leer = keine Folge


def _nah(a, b, spanne):
    """Liegen zwei Uhrzeiten („HH:MM“) höchstens spanne Minuten auseinander?"""
    m = lambda t: int(t[:2]) * 60 + int(t[3:])
    return abs(m(a) - m(b)) <= spanne


def _beginn(e):
    """Beginn eines Dienstes, bei gesperrten Tagen der vermutete; None = unbekannt"""
    return e["von"] or (e.get("vm") or {}).get("von")


def _turbo_idx(e):
    """Position einer Dienstzeile in der Turbo-Abfolge (0–3) oder None; 30 min Toleranz"""
    von = _beginn(e)
    return next((k for k, t in enumerate(TURBO) if _nah(von, t, 30)), None) if von else None


# ---- Gesperrte Tage: was dort vermutlich steht ----
# Das Portal nennt bei gesperrten Tagen weder Dienst noch Uhrzeit. Dienste kommen aber in Blöcken von BLOCK Tagen am Stück, deren
# Nummern durchlaufen, und jeder Block kehrt nach einigen Wochen wieder. Der Abgleich merkt sich deshalb (nur im internen Verlauf)
# die Zeiten und Bemerkungen offener Dienste je Block – Schlüssel ist die Nummer seines ersten Tages – und ergänzt daraus gesperrte
# Tage (Feld „vm“). Das ist nur zum Anzeigen da. Was sich nicht ableiten lässt, bleibt schlicht „gesperrt“. Wer nicht warten will,
# bis alle Blöcke einmal offen waren, hinterlegt sie im Secret DIENST_MUSTER; was danach gelernt wird, geht ihm vor.
BLOCK = 4
MUSTER_TAGE, MUSTER_MAX = 200, 16      # so lange werden Zeiten gemerkt, höchstens so viele Blöcke
_PLATZ = re.compile(r"[^\W\d_]{2,}(?:[- ]\w{1,10})?")   # Bemerkung, die einen Arbeitsplatz nennt (kein freier Text, keine Uhrzeit)
# Bemerkungen, nach denen der Tag nicht der übliche Dienst ist: nichts vermuten, nicht vorziehen
_ANDERS = re.compile(r"bildung|schulung|lehrgang|seminar|kurs|prüfung|unterweis|urlaub|krank|ausgleich|abwesen|tausch|\bfrei\b", re.I)
_MUSTER_TEXT = re.compile(r"((?:[01]\d|2[0-3]):[0-5]\d)-((?:[01]\d|2[0-3]):[0-5]\d)(?: (.{1,20}))?")


def _nummer(e):
    """Dienstnummer eines offenen Dienstes oder None"""
    m = re.match(r"\d{3,5}\b", (e["name"] or "").strip()) if e["von"] and e["bis"] and not e["gesperrt"] else None
    return int(m.group()) if m else None


def _platz(e):
    t = " ".join((e.get("bem") or "").split())
    return t if len(t) <= 20 and _PLATZ.fullmatch(t) else ""


def bloecke(zeilen):
    """Blöcke: genau BLOCK Diensttage am Stück (offen, gesperrt oder „Änd“, je Tag eine Zeile), davor und danach ein bekannter
    Tag ohne Dienst."""
    tage = {}
    for e in zeilen:
        tage.setdefault(e["d"], []).append(e)
    dienst = {d for d, es in tage.items() if any(e["von"] or e["gesperrt"] or _ist_aend(e) for e in es)}
    plus = lambda d, n: (date.fromisoformat(d) + timedelta(days=n)).isoformat()
    out = []
    for d in sorted(dienst):
        folge = [plus(d, i) for i in range(-1, BLOCK + 1)]
        if folge[0] in tage and folge[-1] in tage and [t in dienst for t in folge] == [False] + [True] * BLOCK + [False] \
                and all(len(tage[t]) == 1 for t in folge[1:-1]):
            out.append([tage[t][0] for t in folge[1:-1]])
    return out


def _block_nummern(block):
    """Nummern, die der erste Tag des Blocks nach den offenen Diensten haben müsste: ([häufigste], wie oft)"""
    z = Counter(_nummer(e) - i for i, e in enumerate(block) if _nummer(e))
    n = max(z.values(), default=0)
    return [k for k, v in z.items() if v == n], n


def muster_lernen(zeilen, muster):
    """Merkt Zeiten und Bemerkungen der offenen Dienste je Block (muster wird ergänzt). Gelernt wird nur aus Blöcken, in denen
    mindestens zwei Nummern zusammenpassen; das Jüngste gilt. Weicht eine Uhrzeit um mehr als eine Stunde vom Gemerkten ab, ist
    der Plan ein neuer: Dann verfällt, was der Block vorher hatte."""
    for block in bloecke(zeilen):
        nummern, n = _block_nummern(block)
        if n < 2 or len(nummern) > 1:
            continue
        alt = muster.get(str(nummern[0])) or [None] * BLOCK
        neu = [{"d": e["d"], "von": e["von"], "bis": e["bis"], "bem": _platz(e)} if _nummer(e) == nummern[0] + i else None for i, e in enumerate(block)]
        neu = [None if x and a and x["d"] < a["d"] else x for x, a in zip(neu, alt)]
        if any(x and a and not _nah(x["von"], a["von"], 60) for x, a in zip(neu, alt)):
            alt = [None] * BLOCK
        muster[str(nummern[0])] = [{**x, "bem": x["bem"] or (a or {}).get("bem", "")} if x else a for x, a in zip(neu, alt)]
    grenze = (heute() - timedelta(days=MUSTER_TAGE)).isoformat()
    frisch = {k: [x if x and x["d"] >= grenze else None for x in v] for k, v in muster.items()}
    letzte = lambda k: max((x["d"] for x in frisch[k] if x), default="")
    behalten = sorted((k for k in frisch if letzte(k)), key=letzte)[-MUSTER_MAX:]
    muster.clear()
    muster.update({k: frisch[k] for k in behalten})


def muster_secret(roh):
    """Inhalt von DIENST_MUSTER → Blöcke wie im Verlauf, {} wenn nicht gesetzt oder unbrauchbar (still). JSON-Objekt: Nummer des
    ersten Dienstes → BLOCK Texte „HH:MM-HH:MM Bemerkung“ (ohne Bemerkung möglich, "" = unbekannt)."""
    try:
        d = json.loads(roh) if roh and len(roh) <= 8192 else {}
        out = {}
        for k, v in d.items():
            if re.fullmatch(r"[1-9]\d{2,4}", k) and isinstance(v, list) and len(v) == BLOCK and len(out) < MUSTER_MAX:
                m = [_MUSTER_TEXT.fullmatch(x) if isinstance(x, str) else None for x in v]
                out[k] = [x and {"d": "", "von": x[1], "bis": x[2], "bem": _platz({"bem": x[3]})} for x in m]
        return out
    except Exception:  # noqa: BLE001 – kein JSON oder kein Objekt: wie nicht gesetzt
        return {}


def plan_seit(plan, alt):
    """Seit wann der hinterlegte Plan gilt: {"k": Prüfsumme, "ab": Tag} – ein neuer oder geänderter ab heute, sonst wie gemerkt (alt)."""
    k = hashlib.sha256(json.dumps(plan, sort_keys=True).encode()).hexdigest()[:16]
    return alt if not plan or alt and alt.get("k") == k else {"k": k, "ab": heute().isoformat()}


def muster_mit(muster, plan, ab=""):
    """Gelerntes, ergänzt um den hinterlegten Plan. Der gilt ab dem Tag ab (plan_seit): Was an früheren Diensten gelernt wurde, gehört
    zum alten Plan und zählt dann nicht mehr. Passt er selbst bei einem Block nicht mehr (Uhrzeit über eine Stunde anders), gilt dort
    nur das Gelernte."""
    if plan:
        muster = {k: [x if x and x["d"] >= ab else None for x in v] for k, v in muster.items() if any(x and x["d"] >= ab for x in v)}
    out = {**plan, **muster}
    for k in muster.keys() & plan.keys():
        paare = list(zip(muster[k], plan[k]))
        if all(_nah(a["von"], b["von"], 60) for a, b in paare if a and b):
            out[k] = [{**a, "bem": a["bem"] or (b or {}).get("bem", "")} if a else b for a, b in paare]
    return out


def _ist_folge(zellen):
    """Gehört der Block zur Schichtfolge (Turbo)? Die gibt es nur im Ganzen: Es genügt ein Dienst, dessen Uhrzeit an seine Stelle
    passt, sofern keine andere widerspricht – auf die Nummern kommt es nicht an, einzelne werden ersetzt."""
    da = [(i, x) for i, x in enumerate(zellen) if x and _beginn(x)]
    return bool(da) and all(_turbo_idx(x) == i for i, x in da)


def _folge_zeiten(muster):
    """Zeiten der Schichtfolge ohne Plätze: je Stelle die jüngsten, die ein solcher Block dort hatte"""
    folgen = [v for v in muster.values() if _ist_folge(v)]
    jung = [max((v[i] for v in folgen if v[i]), key=lambda x: x["d"], default=None) for i in range(BLOCK)]
    return [x and {**x, "bem": ""} for x in jung]


def _schluss(muster):
    """Letzter Dienst der gewöhnlichen Blöcke, wenn die gemerkten darin übereinstimmen"""
    letzte = {(v[-1]["von"], v[-1]["bis"]) for v in muster.values() if v[-1] and not _ist_folge(v)}
    if not TURBO or len(letzte) != 1:
        return None
    von, bis = letzte.pop()
    return {"von": von, "bis": bis}


def _dazwischen(block, i, schluss):
    """Gewöhnliche Blöcke laufen rückwärts: Kein Dienst beginnt später als der am Tag davor, der letzte am frühesten (schluss).
    Liefert den Dienst, dessen Zeiten damit auch am gesperrten Tag i gelten – wenn der offene davor und der danach gleich beginnen."""
    offen = [e for e in block if e["von"]]
    if not block[-1]["von"] and schluss:
        offen.append(schluss)
    if any(a["von"] < b["von"] for a, b in zip(offen, offen[1:])):
        return None
    davor = next((e for e in reversed(block[:i]) if e["von"]), None)
    danach = next((e for e in block[i + 1:] if e["von"]), schluss)
    return danach if danach and (i == BLOCK - 1 or davor and davor["von"] == danach["von"]) else None


def vermuten(zeilen, muster):
    """Trägt bei gesperrten Tagen „vm“ ein: {"von", "bis"[, "bem"]}. Welcher Block es ist, sagen die Bemerkungen (mindestens drei von
    vier wie gemerkt), sonst die Nummern der offenen Dienste; passen mehrere gleich gut, zählt nur, worin sie übereinstimmen.
    In der Schichtfolge stehen die Zeiten fest, sobald ein Dienst offen ist (_ist_folge): die jüngsten, die eine solche Folge hatte;
    der Block nennt nur noch die Plätze.
    Gewöhnliche Blöcke sind freier gemischt: Was nur aus einer Nummer folgt, muss dort die eigene Bemerkung bestätigen – sonst gilt
    allein, was zwischen den offenen Tagen feststeht (_dazwischen). Bei Schulung, Urlaub oder Tausch (_ANDERS) nie."""
    folge, schluss = _folge_zeiten(muster), _schluss(muster)
    voll = {k: [y and {**y, "bem": x["bem"] if x else ""} for x, y in zip(v, folge)] if _ist_folge(v) else v for k, v in muster.items()}
    for block in bloecke(zeilen):
        if not any(e["gesperrt"] for e in block):
            continue
        offen, turbo = any(e["von"] for e in block), _ist_folge(block)
        moeglich = {k: v for k, v in voll.items() if (not offen or _ist_folge(v) == turbo)
                    and all(_nah(e["von"], x["von"], 60) for e, x in zip(block, v) if e["von"] and x)}
        gleich = {k: sum(1 for e, x in zip(block, v) if x and x["bem"] and x["bem"] == _platz(e)) for k, v in moeglich.items()}
        n = max(gleich.values(), default=0)
        erkannt = [moeglich[k] for k in gleich if gleich[k] == n] if n >= BLOCK - 1 else []
        passend = erkannt or [moeglich[k] for k in map(str, _block_nummern(block)[0]) if k in moeglich] or ([folge] if turbo else [])
        reihe = bool(passend) and all(map(_ist_folge, passend))
        for i, e in enumerate(block):
            if not e["gesperrt"] or _ANDERS.search(e["bem"]):
                continue
            platz, zellen = _platz(e), [v[i] for v in passend]
            passt = lambda x: x and (reihe or x["bem"] == platz != "" or erkannt and "" in (platz, x["bem"]))
            zeiten = {(x["von"], x["bis"]) for x in zellen} if all(map(passt, zellen)) else set()
            if len(zeiten) == 1:
                von, bis = zeiten.pop()
                plaetze = {x["bem"] for x in zellen}
                bem = plaetze.pop() if len(plaetze) == 1 and not e["bem"] else ""
                e["vm"] = {"von": von, "bis": bis, **({"bem": bem} if bem else {})}
            elif offen and not turbo and (x := _dazwischen(block, i, schluss)):
                e["vm"] = {"von": x["von"], "bis": x["bis"]}


def fix_turbo(entries):
    """Turbo-Woche: 4 Dienste in 3 Tagen (Beginnzeiten aus den Regeln, Schlüssel „turbo“). Das Portal führt jeden Dienst in einer
    eigenen Tageszeile, tatsächlich beginnen Dienst 2–4 aber einen Kalendertag früher.
    Ganze Blöcke erkennt _ist_folge(). Fehlt etwas davon (Rand der Daten, krank, Urlaub), entscheiden die Nachbarn: Ein Dienst gehört
    zur Folge, wenn er mit seinen Nachbartagen eine lückenlose Folge von mindestens drei passenden Tagen bildet (gesperrte Tage
    zählen als passend, aber nur, wenn mindestens zwei Tage der Folge eine passende Uhrzeit haben – die eines offenen Dienstes oder
    die vermutete, siehe vermuten()). Reicht die Folge bis an den Rand der Daten (sie kann davor bzw. danach weitergehen, das Portal
    liefert erst ab heute), genügen zwei. Ein einzelnes passendes Paar in einer normalen Woche (zwei Beginnzeiten der Folge an
    aufeinanderfolgenden Tagen) bleibt so täglich.
    Gesperrte Tage der Folge rücken mit vor; der Tag, der dadurch leer wird, ist nur vermutlich frei."""
    by_day = {}
    for e in entries:
        by_day.setdefault(e["d"], []).append(e)
    days = sorted(by_day)
    first = days[0] if days else None
    shift = lambda d, n: (date.fromisoformat(d) + timedelta(days=n)).isoformat()

    def k_of(d):
        ks = [_turbo_idx(e) for e in by_day.get(d, []) if e["von"] or e.get("vm")]
        return ks[0] if len(ks) == 1 else None

    def gesperrt(d):
        es = by_day.get(d, [])
        return bool(es) and all(e["gesperrt"] for e in es)

    last = days[-1] if days else None

    def passt(t, j):
        return k_of(t) == j or gesperrt(t) and not any(e.get("vm") for e in by_day[t])

    def kette(d, k):
        """Die lückenlose Folge um d: ihre Plätze (von … bis), wie viele davon eine passende Uhrzeit haben (echt);
        offen = sie reicht an den Datenrand und kann dort weitergehen"""
        ab, bis, echt, offen = k, k, 1, False
        while ab > 0 and passt(shift(d, ab - 1 - k), ab - 1):
            ab -= 1
            echt += k_of(shift(d, ab - k)) == ab
        offen |= ab > 0 and shift(d, ab - k) == first
        while bis < 3 and passt(shift(d, bis + 1 - k), bis + 1):
            bis += 1
            echt += k_of(shift(d, bis - k)) == bis
        offen |= bis < 3 and shift(d, bis - k) == last
        return range(ab, bis + 1), echt, offen

    # Tag -> Position in der Folge (1–3 werden vorgezogen)
    rolle = {e["d"]: i for block in bloecke(entries) if _ist_folge(block) for i, e in enumerate(block) if e["von"] or not _ANDERS.search(e["bem"])}
    for d in days:
        k = k_of(d)
        if k is None or d in rolle:
            continue
        plaetze, echt, offen = kette(d, k)
        # gesperrte Tage zählen nur mit mindestens zwei bekannten Uhrzeiten (sonst würde ein einzelner Dienst neben gesperrten
        # Tagen vorgezogen); Ausnahme: die Folge begann vor dem ersten Datentag
        if (len(plaetze) >= 3 or (len(plaetze) == 2 and offen)) and (echt >= 2 or (d == first and k in (1, 2))):
            rolle[d] = k
            # die gesperrten Tage der Folge ebenso
            rolle.update({t: j for j in plaetze for t in [shift(d, j - k)] if gesperrt(t) and not any(_ANDERS.search(e["bem"]) for e in by_day[t])})
    count = sum(1 for k in rolle.values() if k == 0) or (1 if rolle else 0)
    geleert = []
    for d, k in sorted(rolle.items()):
        if k == 0:
            for e in by_day[d]:
                if e["von"] or e["gesperrt"]:
                    e["turbo"] = 1
            continue
        for e in by_day[d]:
            if e["von"] or e["gesperrt"]:
                e["d"] = shift(d, -1)
                e["turbo"] = k + 1
        geleert.append(d)
    # Tage, die durch das Vorziehen leer wurden, sind frei (in der Regel der letzte Tag der Folge) – sind sie gesperrt, nur vermutlich
    for d in geleert:
        if not any(e["d"] == d for e in entries):
            zu = gesperrt(d)
            entries.append({"d": d, "name": by_day[d][0]["name"] if zu else "frei", "von": None, "bis": None,
                            "ueber": False, "gesperrt": zu, "bem": "", **({"vm": {"frei": True}} if zu else {}), "turbo": 5})
    return sorted(entries, key=lambda e: (e["d"], e["von"] or "99")), count


HISTORIE_TAGE = 14  # so lange werden vergangene Rohzeilen behalten (Turbo-Erkennung über den Wochenwechsel)


def decrypt(enc, pin):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    b = base64.b64decode
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=b(enc["salt"]), iterations=enc["iter"]).derive(pin.encode())
    return json.loads(AESGCM(key).decrypt(b(enc["iv"]), b(enc["ct"]), None))


def roh_aus(eintraege):
    """Rohzeilen (wie das Portal sie liefert) aus fertigen Einträgen zurückgewinnen: Turbo-Vorziehen rückgängig."""
    out = []
    for e in eintraege:
        e = {k: v for k, v in e.items() if k != "vm"}
        t = e.pop("turbo", None)
        if t == 5:          # künstlicher "frei"-Tag nach dem Vorziehen
            continue
        if t in (2, 3, 4):  # wurde einen Tag vorgezogen
            e["d"] = (date.fromisoformat(e["d"]) + timedelta(days=1)).isoformat()
        out.append(e)
    return out


def verlauf_lesen():
    """Merker des Abgleichs (Rohzeilen der letzten Tage, Zeitpunkte) aus der internen Ablage – nur der Abgleich
    kann sie lesen, weder die Seite noch das iPad. Leer, wenn es (noch) keine gibt."""
    g = daten.intern()
    if not g:
        return {}
    enc, _ = daten.lesen("verlauf", g)
    if not enc:
        return {}
    try:
        return decrypt(enc, g)
    except Exception as e:  # noqa: BLE001
        print("Verlauf nicht lesbar:", type(e).__name__)
        return {}


def verlauf_schreiben(v):
    g = daten.intern()
    if g:
        daten.schreiben("verlauf", encrypt(v, g, 16384), {"a": g})


def historie(pin, verlauf, vorhanden=None):
    """Vergangene Rohzeilen – das Portal selbst liefert erst ab heute. Quelle ist der interne Verlauf; fehlt er
    (z. B. nach einem neuen Cloudflare-Token), dient die bisherige Ablage als Startwert."""
    quellen = [verlauf.get("roh") or []]
    if not quellen[0]:
        if vorhanden:
            try:
                alt = decrypt(vorhanden, pin)
                quellen.append(roh_aus(alt.get("eintraege") or []))
            except Exception as e:  # noqa: BLE001
                print("bisherige Ablage nicht lesbar:", type(e).__name__)
    roh, seen = [], set()
    for q in quellen:
        for e in q:
            k = (e.get("d"), e.get("name"), e.get("von"), e.get("bis"), "" if e.get("von") else e.get("bem"))   # wie in normalize()
            if e.get("d") and k not in seen:
                seen.add(k)
                roh.append(e)
    grenze = (heute() - timedelta(days=HISTORIE_TAGE)).isoformat()
    return [e for e in roh if e["d"] >= grenze]


def collect(alt_roh=(), nach=None, muster=None, plan=None, ab=""):
    """Aktuelle Woche plus folgende Wochen (sofern der Server einen Datumsparameter akzeptiert), davor die Historie.
    nach(items) läuft, sobald alle Zeilen da sind und bevor Tage vorgezogen werden (Bemerkungen der Druckansicht).
    muster: gemerkte Zeiten je Block (wird ergänzt), plan: hinterlegte (gültig ab) – daraus die Vermutungen für gesperrte Tage.
    Rückgabe: (Einträge ab gestern, Rohzeilen, lückenhaft, gestört). gestört = eine Folgewoche ließ sich nicht
    abrufen; lückenhaft = deshalb steht für spätere Tage der zuletzt bekannte Stand da."""
    items = normalize(read_items())
    if not items:
        return items, [], False, False
    have = {e["d"] for e in items}
    last = max(date.fromisoformat(e["d"]) for e in items)
    gestoert = False
    for weeks in range(1, 6):
        target = last + timedelta(days=1 + 7 * (weeks - 1))
        got, fehler = [], False
        for key in ("date", "startDate", "Date"):
            try:
                cand = normalize(read_items({key: target.strftime("%d.%m.%Y")}))
            except Exception:
                cand, fehler = [], True
            if any(e["d"] not in have for e in cand):
                got = cand
                break
        new = [e for e in got if e["d"] not in have]
        if not new:
            gestoert = fehler
            break
        items += new
        have |= {e["d"] for e in new}
    # Ein gescheiterter Abruf einer Folgewoche (Zeitüberschreitung, Störung) darf den Plan nicht stillschweigend kürzen:
    # Reichte der letzte Abruf weiter, bleiben dessen spätere Tage stehen – samt ihrer Änderungsmarken.
    lueckenhaft = False
    if gestoert:
        # ohne die Marken des letzten Laufs; bei gesperrten Tagen auch ohne dessen Bemerkung (kommt neu aus dem Merker)
        spaeter = [{**{k: v for k, v in e.items() if k not in ("bemAlt", "bemSeit")}, **({"bem": ""} if e.get("gesperrt") else {})}
                   for e in alt_roh if e["d"] > max(have)]
        if spaeter:
            items += spaeter
            lueckenhaft = True
    if nach:
        nach(items)
    erster = min(e["d"] for e in items)
    alt = [e for e in alt_roh if e["d"] < erster]
    roh, items = [dict(e) for e in alt + items], [dict(e) for e in alt + items]
    if muster is not None:
        try:
            muster_lernen(items, muster)
            vermuten(items, muster_mit(muster, plan or {}, ab))
        except Exception:  # noqa: BLE001 – Vermutungen sind Zugabe: Die Dienste kommen trotzdem, gelernt wird von vorn (still)
            muster.clear()
    items, _ = fix_turbo(items)
    # angezeigt wird ab gestern (laufender Nachtdienst), gemerkt werden die Rohzeilen für den nächsten Abruf
    gestern = (heute() - timedelta(days=1)).isoformat()
    return [e for e in items if e["d"] >= gestern], roh, lueckenhaft, gestoert


def encrypt(obj, pin, pad=PAD_TO):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    # auf feste Größe auffüllen; wird es einmal mehr, dann in 16-KB-Stufen (die Länge verrät so nie den genauen Umfang)
    n = len(raw.encode())
    raw = raw + " " * (max(pad, -(-n // 16384) * 16384) - n)
    salt, iv = secrets.token_bytes(16), secrets.token_bytes(12)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITER).derive(pin.encode())
    ct = AESGCM(key).encrypt(iv, raw.encode(), None)
    b = lambda x: base64.b64encode(x).decode()
    return {"v": 1, "kdf": "PBKDF2-SHA256", "iter": ITER, "salt": b(salt), "iv": b(iv), "ct": b(ct)}


# ---- Haltestellen der Bus-Alternative (Secret ORT_HALTE) ----
# Sie stehen bewusst nicht im öffentlichen Projekt: Die Seite bekommt sie verschlüsselt mit den Diensten (Feld „ort“,
# nur mit PIN lesbar). Fehlt das Secret, bleibt der zuletzt abgelegte Stand; "[]" entfernt ihn. Ins Protokoll gelangt
# davon nichts – weder Werte noch, ob es gesetzt, gültig oder geändert ist.
ORT_MAX = 4
_ORT_ID = re.compile(r"de:[0-9]{5}:[0-9]{1,6}")
_ORT_LINIE = re.compile(r"[A-Za-z0-9]{1,6}")
_ORT_STEUER = re.compile(r"[\x00-\x1f\x7f]")


def _ort_text(v, n):
    """Kurzer Text (Name der Haltestelle, Teil des Fahrtziels): getrimmt, 1–n Zeichen, ohne Steuerzeichen; sonst None."""
    if not isinstance(v, str):
        return None
    v = v.strip()
    return v if v and len(v) <= n and not _ORT_STEUER.search(v) else None


def _ort_liste(liste):
    """Geprüfte Einträge [{id, linie, halt, nur?, nicht?}] oder None, wenn die Liste als Ganzes unbrauchbar ist
    (keine Liste, mehr als ORT_MAX Einträge, oder kein einziger gültiger in einer nicht leeren Liste). Einzelne
    ungültige Einträge fallen weg. Die Seite prüft genauso (js/app/bus.js, busHalte)."""
    if not isinstance(liste, list) or len(liste) > ORT_MAX:
        return None
    out = []
    for h in liste:
        if not isinstance(h, dict):
            continue
        hid, linie = h.get("id"), h.get("linie")
        if isinstance(linie, int) and not isinstance(linie, bool) and 0 <= linie < 10 ** 6:
            linie = str(linie)   # „linie": 99 ohne Anführungszeichen
        halt = _ort_text(h.get("halt"), 40)
        nur = "" if h.get("nur") is None else _ort_text(h.get("nur"), 40)
        nicht = "" if h.get("nicht") is None else _ort_text(h.get("nicht"), 40)
        if not (isinstance(hid, str) and _ORT_ID.fullmatch(hid) and isinstance(linie, str) and _ORT_LINIE.fullmatch(linie)
                and halt and nur is not None and nicht is not None):
            continue
        e = {"id": hid, "linie": linie, "halt": halt}
        if nur:
            e["nur"] = nur
        if nicht:
            e["nicht"] = nicht
        out.append(e)
    return out if out or not liste else None


def ort_halte(roh):
    """Inhalt von ORT_HALTE → None (nicht gesetzt oder unbrauchbar: der bisherige Stand bleibt), [] (entfernen) oder
    die geprüften Einträge."""
    if roh is None or not str(roh).strip() or len(str(roh)) > 8192:
        return None
    try:
        return _ort_liste(json.loads(roh))
    except Exception:  # noqa: BLE001 – kein JSON (oder zu tief verschachtelt): wie nicht gesetzt, still
        return None


def ort_feld(bisher):
    """Feld „ort“ der Ablage: aus ORT_HALTE; ist es nicht (brauchbar) gesetzt, das bisherige (erneut geprüft).
    None heißt: kein Feld."""
    neu = ort_halte(os.environ.get("ORT_HALTE"))
    if neu is None:
        neu = _ort_liste(bisher.get("halte")) if isinstance(bisher, dict) else None
    return {"halte": neu} if neu else None


def mit_ort(payload, ort):
    """Ablage mit dem Feld „ort“ (oder ohne, wenn ort None ist)."""
    p = {k: v for k, v in payload.items() if k != "ort"}
    if ort:
        p["ort"] = ort
    return p


# ---- Regeln: Zeiten rund um Arbeitsweg, Heizungs-Absenkung, Nachtanzeige und die Schichtfolge ----
# Sie stehen nicht im öffentlichen Code. Quelle ist das Secret REGELN (JSON-Objekt, Schlüssel siehe README); abgelegt werden
# sie verschlüsselt mit den Diensten (Feld „regeln“, nur mit PIN lesbar). Fehlt das Secret, bleibt der zuletzt abgelegte
# Stand; "{}" entfernt ihn. Ins Protokoll gelangt davon nichts.
_HM = re.compile(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]")
_REGEL_ZEIT = ("nachtAb", "nachtBis", "sieAb", "sieBis", "sieZurueck", "abBeginn", "abEnde")
_REGEL_ZAHL = {"wegVorlauf": (0, 180), "wegSchaetz": (5, 240), "nachtVorLos": (0, 240), "abVorheiz": (0, 180), "abDauer": (15, 720)}


def _regeln_pruefen(r):
    """Geprüfte Regeln – nur bekannte Schlüssel mit gültigen Werten – oder None, wenn r kein Objekt ist.
    Die Seite prüft genauso (js/app/grund.js, regelnPruefen)."""
    if not isinstance(r, dict):
        return None
    out = {}
    for k in _REGEL_ZEIT:
        v = r.get(k)
        if isinstance(v, str) and _HM.fullmatch(v):
            out[k] = v
    for k, (lo, hi) in _REGEL_ZAHL.items():
        v = r.get(k)
        if isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi:
            out[k] = v
    t = r.get("turbo")
    if isinstance(t, list) and len(t) == 4 and all(isinstance(x, str) and _HM.fullmatch(x) for x in t):
        out["turbo"] = list(t)
    return out


def regeln_secret(roh):
    """Inhalt von REGELN → None (nicht gesetzt oder unbrauchbar: der bisherige Stand bleibt), {} (entfernen) oder die
    geprüften Regeln."""
    if roh is None or not str(roh).strip() or len(str(roh)) > 4096:
        return None
    try:
        return _regeln_pruefen(json.loads(roh))
    except Exception:  # noqa: BLE001 – kein JSON: wie nicht gesetzt, still
        return None


def regeln_feld(bisher):
    """Feld „regeln“ der Ablage: aus REGELN; ist es nicht (brauchbar) gesetzt, das bisherige (erneut geprüft).
    None heißt: kein Feld."""
    neu = regeln_secret(os.environ.get("REGELN"))
    if neu is None:
        neu = _regeln_pruefen(bisher)
    return neu or None


def mit_regeln(payload, regeln):
    """Ablage mit dem Feld „regeln“ (oder ohne, wenn regeln None ist)."""
    p = {k: v for k, v in payload.items() if k != "regeln"}
    if regeln:
        p["regeln"] = regeln
    return p


def turbo_setzen(regeln):
    """Schichtfolge für fix_turbo() aus den Regeln übernehmen (ohne Regeln: keine Folge, nichts wird vorgezogen)."""
    global TURBO
    TURBO = list(regeln["turbo"]) if isinstance(regeln, dict) and regeln.get("turbo") else []


def bisher_klar(verlauf, vorhanden, pin):
    """Der zuletzt abgelegte Stand im Klartext (oder {}): aus der bisherigen Ablage, wenn sie mit dieser PIN lesbar ist –
    sie ist nie älter als der interne Verlauf (der wird erst nach ihr geschrieben, und das kann scheitern); sonst (PIN
    geändert, noch nichts abgelegt) aus dem internen Verlauf."""
    if vorhanden:
        try:
            alt = decrypt(vorhanden, pin)
            if isinstance(alt, dict):
                return alt
        except Exception:  # noqa: BLE001
            pass
    letzte = verlauf.get("letzte")
    return letzte if isinstance(letzte, dict) else {}


def ort_nachziehen(pin, verlauf, vorhanden):
    """Zwischen zwei Abrufen (noch keine Abrufzeit, Abrufpause): Weichen ORT_HALTE oder REGELN von der
    Ablage ab, wird sie gleich neu geschrieben – ohne Anmeldung beim Portal, Dienste und ihr Stand bleiben unverändert.
    Nur wenn die Ablage mit dieser PIN lesbar ist; still und ohne Fehler nach außen (das Protokoll sieht aus wie ohne
    Änderung). Rückgabe: der (ggf. ergänzte) Verlauf."""
    if not vorhanden:
        return verlauf
    try:
        klar = decrypt(vorhanden, pin)
        if not isinstance(klar, dict) or not isinstance(klar.get("eintraege"), list):
            return verlauf
        ort = ort_feld(klar.get("ort")) if ort_halte(os.environ.get("ORT_HALTE")) is not None else klar.get("ort")
        neu = mit_regeln(mit_ort(klar, ort), regeln_feld(klar.get("regeln")))
        if neu == klar:
            return verlauf
        daten.schreiben("privat", encrypt(neu, pin), {"p": pin})
        verlauf = {**verlauf, "letzte": neu}   # ein späterer PIN-Wechsel in der Pause legt diesen Stand ab
        verlauf_schreiben(verlauf)
    except Exception:  # noqa: BLE001 – still: bleibt es beim alten Stand, versucht es der nächste Lauf erneut
        pass
    return verlauf


DRUCK_FEHL_MAX = 3   # so oft in Folge darf die Druckansicht unlesbar sein, bevor der Lauf als gescheitert gemeldet wird
LUECKE_MAX = 2       # dito für nicht abrufbare Folgewochen (ein einzelner Aussetzer bleibt still)
SOFORT = os.environ.get("PRIVAT_SOFORT") == "1"   # manueller Start: ohne Wartezeiten


ORT = ZoneInfo("Europe/Berlin")


def heute():
    """Kalendertag in München (der Abgleich läuft auf Rechnern mit Weltzeit)."""
    return datetime.now(ORT).date()


def jetzt():
    return int(datetime.now(timezone.utc).timestamp())


# Abrufzeiten: je Tag drei oder vier – eine am Morgen, eine am Abend, dazwischen ein oder zwei –, nachts keine. Sie ergeben
# sich aus dem internen Geheimnis und dem Datum und sind jeden Tag andere: Aus dem öffentlichen Projekt und Protokoll lässt
# sich nicht ablesen, wann abgerufen wird, und zu merken ist nichts. Abgerufen wird je Abrufzeit höchstens einmal, beim ersten
# Lauf danach (der Auftrag „privat“ in update.yml startet etwa stündlich); ein gescheiterter Versuch zählt mit.
MORGENS, TAGS, ABENDS = (7 * 60, 9 * 60), (10 * 60 + 30, 16 * 60 + 30), (17 * 60 + 30, 20 * 60)   # Minuten seit Mitternacht (München)
TAGS_ABSTAND = 90          # min zwischen den beiden Abrufzeiten tagsüber
OFFEN = range(7, 22)       # nur in diesen Stunden (München) meldet sich ein geplanter Lauf an; was am Abend liegen bleibt, verfällt


def abrufzeiten(tag):
    """Abrufzeiten eines Tages (Sekunden seit 1970, aufsteigend)"""
    z = random.Random(f"abrufzeiten/{tag.isoformat()}/{os.environ.get('DATEN_INTERN', '')}")
    minuten = [z.uniform(*MORGENS), z.uniform(*ABENDS)]
    if z.random() < 2 / 3:
        a, b = sorted(z.uniform(TAGS[0], TAGS[1] - TAGS_ABSTAND) for _ in range(2))
        minuten += [a, b + TAGS_ABSTAND]
    else:
        minuten.append(z.uniform(*TAGS))
    beginn = datetime(tag.year, tag.month, tag.day, tzinfo=ORT)
    return sorted(int((beginn + timedelta(minutes=m)).timestamp()) for m in minuten)


def tagsueber():
    return datetime.now(ORT).hour in OFFEN


def faellig(zuletzt):
    """Ist seit dem letzten Versuch (Sekunden seit 1970) eine Abrufzeit von heute vorbei – und nicht Nacht?"""
    return tagsueber() and any(zuletzt < t <= jetzt() for t in abrufzeiten(heute()))


# Jeder Lauf dauert gleich lang (zufällig in diesem Band, Sekunden) – echt abgerufen, nicht fällig, pausiert oder gescheitert.
# Das Band liegt klar über der Dauer eines echten Abrufs; sonst verriete die Schrittdauer im öffentlichen Protokoll, wann
# wirklich abgerufen wurde und damit auch eine Pause. Geplante Läufe beginnen außerdem zufällig bis zu 5 min später – vor
# jeder Entscheidung, also in allen Zweigen gleich; darin geht auch ein ungewöhnlich langer echter Lauf unter.
RUHIG_BAND = (40, 55)
RUHIG_VERSATZ = 300


def ruhig():
    """Wartezeiten nur in GitHub Actions; RUHIG_WARTEN=0 schaltet sie ab."""
    return os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUHIG_WARTEN", "1") == "1"


def ruhig_versetzen():
    if ruhig() and not SOFORT:
        time.sleep(random.uniform(0, RUHIG_VERSATZ))


def ruhig_auffuellen(t0):
    """Bis zur zufälligen Zieldauer warten."""
    if ruhig():
        rest = random.uniform(*RUHIG_BAND) - (time.monotonic() - t0)
        if rest > 0:
            time.sleep(rest)


def ruhig_melden():
    """Eine einzige, neutrale Zeile fürs öffentliche Protokoll – egal ob abgerufen, noch nicht fällig oder pausiert. Sonst
    ließe sich dort ablesen, wann jemand krank oder im Urlaub ist. (Für die gleiche Dauer sorgt main über ruhig_auffuellen.)"""
    print("Dienste: erledigt")


def grund_neutral(e):
    """Grund eines gescheiterten Abrufs fürs öffentliche Protokoll: nur grobe Klassen. Eine leere Antwort (keine Dienste,
    keine Termine) sieht aus wie jede andere unerwartete Antwort – sonst verriete der Typ, dass nichts eingetragen ist."""
    if isinstance(e, SystemExit):
        return str(e)
    return "Netz" if isinstance(e, (urllib.error.URLError, TimeoutError, OSError)) else "Antwort unerwartet"


class _Mitschrift:
    """Gibt alles wie gewohnt aus und merkt sich die Zeilen – ein pausierter Lauf gibt später genau dieselben aus."""
    def __init__(self, ziel):
        self.ziel, self.teile = ziel, []

    def write(self, t):
        self.teile.append(t)
        return self.ziel.write(t)

    def flush(self):
        self.ziel.flush()

    def zeilen(self):
        return [z for z in "".join(self.teile).splitlines() if z.strip()][:20]


def pause_lauf(verlauf, pin):
    """Pausiert: keine Anmeldung beim Portal. Nach außen (Protokoll, Ausgang, Takt) sieht der Lauf aus wie ohne Pause –
    wie der letzte echte Lauf, auch wenn der rot war (z. B. Stundenkonto dauerhaft unlesbar). Sonst verriete das
    öffentliche Protokoll durch ausbleibende Fehlermeldungen, wann jemand krank oder im Urlaub ist."""
    daten.bild_pflegen("p", pin)
    if not SOFORT and not faellig(max(verlauf.get(k) or 0 for k in ("t", "fehler_t", "pause_t", "pause_fehler_t"))):
        ruhig_melden()
        return
    a = verlauf.get("ausgang") if isinstance(verlauf.get("ausgang"), dict) else {}
    # zu denselben Abrufzeiten wie echte Abrufe – mit eigenen Zeitpunkten: der echte Stand („t“, „fehler_t“) bleibt unberührt,
    # damit nach dem Fortsetzen im Normalfall (letzter Lauf grün) gleich wieder abgerufen wird
    neu = {**verlauf, "pause_t": jetzt()}
    if a.get("fehler"):
        neu["pause_fehler_t"] = jetzt()
    elif not a.get("exit"):   # grün nachgebildet: Zähler wie nach einem sauberen Lauf, sonst würde der erste echte Lauf
        neu.update(druck_fehl=0, luecke_n=0, konto_fehl=0)   # nach der Pause zu früh rot und verriete sie
    verlauf_schreiben(neu)
    if a.get("exit"):   # nur dauerhafte Zustände wiederholen (rot); einmalige Meldungen nicht
        zeilen = [z for z in (a["zeilen"] if isinstance(a.get("zeilen"), list) else []) if isinstance(z, str)]
        if not a.get("fehler"):   # Hinweis-Lauf: die Druckansicht-Zeile gehört nur zum Druckansicht-Hinweis
            zeilen = [z for z in zeilen if z.startswith("Druckansicht nicht lesbar") and "Druckansicht" in a["exit"]] + ["Dienste: erledigt"]
        for z in zeilen:
            if not z.startswith(("Zugang zum Bild", "bisherige Ablage")):
                print(z)
        raise SystemExit(a["exit"])
    print("Dienste: erledigt")


def main():
    pin = os.environ.get("DIENSTE_PIN", "")
    if not daten.eingerichtet():
        print("übersprungen: geschützter Speicher ist noch nicht veröffentlicht")
        return
    if not BASE.startswith("https://") or not os.environ.get("DIENSTPLAN_USER") or not os.environ.get("DIENSTPLAN_PASS") or len(pin) < 6:
        print("übersprungen: DIENSTPLAN_URL, Zugangsdaten oder DIENSTE_PIN fehlen (PIN mindestens 6 Zeichen)")
        return
    if not daten.aktiv() or not daten.intern():
        raise SystemExit("Schlüssel für den geschützten Speicher fehlen (werden aus CLOUDFLARE_API_TOKEN abgeleitet)")
    ruhig_versetzen()
    t0 = time.monotonic()
    try:
        abgleich(pin)
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001 – ohne Traceback: Funktionsnamen und Zeilen verrieten sonst, ob pausiert ist
        raise SystemExit(f"Abruf der Dienste gescheitert ({grund_neutral(e)}) – der bisherige Stand bleibt") from None
    finally:   # alle Zweige gleich lang, auch rote (echte wie nachgebildete)
        ruhig_auffuellen(t0)


def abgleich(pin):
    verlauf = verlauf_lesen()
    # Pause von der Seite (krank, Urlaub): dann meldet sich der Abgleich gar nicht beim Portal an – auch nicht von Hand
    if daten.pause("privat"):
        try:   # PIN während der Pause geändert: Ablage mit der neuen PIN neu ablegen (letzter Stand aus dem internen
            # Verlauf), sonst ließen sich weder die Dienste lesen noch die Pause beenden
            vorhanden_p = daten.lesen("privat", pin)[0]
            if vorhanden_p is None and not daten.stand("privat").get("leer"):
                if isinstance(verlauf.get("letzte"), dict):   # ohne gemerkten Stand nichts umstellen: dann bleibt
                    letzte = {k: v for k, v in verlauf["letzte"].items() if k != "pinSchwach"}   # wenigstens die alte PIN
                    if daten.schwach(pin):
                        letzte["pinSchwach"] = True
                    # Haltestellen: wie gemerkt, oder die aus ORT_HALTE, wenn es seitdem geändert wurde
                    neu = mit_regeln(mit_ort(letzte, ort_feld(letzte.get("ort"))), regeln_feld(letzte.get("regeln")))
                    daten.schreiben("privat", encrypt(neu, pin), {"p": pin})
                    # den abgelegten Stand auch merken (pause_lauf schreibt den Verlauf nicht immer), sonst fiele ein
                    # späterer Lauf ohne ORT_HALTE auf die alten Haltestellen zurück
                    verlauf = {**verlauf, "letzte": neu}
                    verlauf_schreiben(verlauf)
            else:   # Haltestellen geändert: auch in der Pause gleich ablegen (Dienste bleiben, wie sie sind)
                verlauf = ort_nachziehen(pin, verlauf, vorhanden_p)
        except Exception:  # noqa: BLE001 – still: das Protokoll bleibt mit und ohne Pause gleich
            pass
        pause_lauf(verlauf, pin)
        return
    vorhanden, _ = daten.lesen("privat", pin)   # None: noch nichts abgelegt oder PIN geändert
    if not SOFORT:
        # Hat eine Pause zuletzt rote Läufe nachgebildet, zählen auch deren Zeitpunkte – ein vorzeitiger Lauf würde sonst im
        # Protokoll verraten, dass die roten Läufe davor nur nachgebildet waren. Im grünen Normalfall wird nach dem
        # Fortsetzen beim nächsten Lauf abgerufen, sobald eine Abrufzeit des Tages vorbei ist.
        rot = isinstance(verlauf.get("ausgang"), dict) and bool(verlauf["ausgang"].get("exit"))
        zuletzt = max(verlauf.get(k) or 0 for k in ("t", "fehler_t", *(("pause_t", "pause_fehler_t") if rot else ())))
        # ohne lesbare Ablage nicht erst auf die nächste Abrufzeit warten – außer der letzte Versuch ist gescheitert
        eilig = not vorhanden and not verlauf.get("fehler_t") and tagsueber()
        if not eilig and not faellig(zuletzt):
            ort_nachziehen(pin, verlauf, vorhanden)   # geänderte Haltestellen warten nicht auf den nächsten Abruf
            daten.bild_pflegen("p", pin)
            ruhig_melden()
            return
    mit = _Mitschrift(sys.stdout)
    with contextlib.redirect_stdout(mit), contextlib.redirect_stderr(io.StringIO()):   # Bibliotheken schreiben sonst
        echter_lauf(pin, verlauf, vorhanden, mit)                                    # Warnungen nur bei echten Abrufen


def echter_lauf(pin, verlauf, vorhanden, mit):
    merk, muster, plan = verlauf.get("bem") or {}, dict(verlauf.get("muster") or {}), muster_secret(os.environ.get("DIENST_MUSTER"))
    seit = plan_seit(plan, verlauf.get("plan"))
    druck_fehl, druck_t = int(verlauf.get("druck_fehl") or 0), verlauf.get("druck_t")
    konto, konto_fehl = verlauf.get("konto"), int(verlauf.get("konto_fehl") or 0)   # letzter guter Stand des Stundenkontos

    def mit_bemerkungen(items):
        nonlocal merk, druck_fehl, druck_t
        druck = None
        try:
            druck = druck_lesen(druck_zeilen())
            if not druck[1]:
                raise RuntimeError("keine Tageszeilen erkannt")
            druck_fehl, druck_t = 0, jetzt()
        except Exception as e:  # noqa: BLE001 – ohne Druckansicht bleiben die Dienste trotzdem aktuell
            druck = None
            druck_fehl += 1
            print("Druckansicht nicht lesbar:", type(e).__name__, "– Bemerkungen bleiben auf dem letzten Stand")
        merk = bemerkungen(items, merk, druck, jetzt())

    # Regeln und Haltestellen: aus den Secrets, sonst wie zuletzt abgelegt (still, siehe regeln_feld und ort_halte)
    try:
        alt_klar = bisher_klar(verlauf, vorhanden, pin)
        regeln, ort = regeln_feld(alt_klar.get("regeln")), ort_feld(alt_klar.get("ort"))
    except Exception:  # noqa: BLE001
        regeln, ort = None, None
    turbo_setzen(regeln)
    try:
        login()
        entries, roh, lueckenhaft, gestoert = collect(historie(pin, verlauf, vorhanden), mit_bemerkungen, muster, plan, (seit or {}).get("ab", ""))
        if not entries:
            raise RuntimeError("keine Einträge erhalten")
        try:
            konto, konto_fehl = konto_lesen(), 0
        except Exception:  # noqa: BLE001 – ohne Stundenkonto bleiben die Dienste aktuell; das Konto zeigt den letzten Stand
            konto_fehl += 1
    except (Exception, SystemExit) as e:  # noqa: BLE001 – Inhalte des Fehlers bleiben aus dem Protokoll
        text = f"Abruf der Dienste gescheitert ({grund_neutral(e)}) – der bisherige Stand bleibt"
        try:
            verlauf_schreiben({**verlauf, "fehler_t": jetzt(), "ausgang": {"zeilen": mit.zeilen(), "exit": text, "fehler": True}})
        except Exception:  # noqa: BLE001
            pass
        raise SystemExit(text) from None
    zeit = lambda t: datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = {"stand": zeit(jetzt()), "eintraege": entries}
    if daten.schwach(pin):   # nur verschlüsselt: die Seite bittet dann darum, die PIN zu ändern
        payload["pinSchwach"] = True
    if druck_t:   # wann die Bemerkungen gesperrter Tage zuletzt gelesen wurden – die Seite weist darauf hin, wenn das länger her ist
        payload["bemStand"] = zeit(druck_t)
    if isinstance(konto, dict):   # mit eigenem Stand: ist das Konto einmal nicht lesbar, zeigt die Seite das Alter an
        payload["konto"] = konto
    payload = mit_regeln(mit_ort(payload, ort), regeln)
    # Wie viele Tage der Plan vorausreicht. Hält die Störung so lange an, dass keine alten Tage mehr zum Übernehmen
    # da sind, bliebe sie sonst unbemerkt: Reicht der Plan klar kürzer als nach dem letzten störungsfreien Abruf,
    # zählt das ebenfalls als Lücke.
    weit, weit_alt = (date.fromisoformat(max(e["d"] for e in roh)) - heute()).days, verlauf.get("weit")
    if gestoert and isinstance(weit_alt, int) and weit <= weit_alt - 7:
        lueckenhaft = True
    luecke_n = int(verlauf.get("luecke_n") or 0) + 1 if lueckenhaft else 0
    # Dauerhafte Teil-Ausfälle sichtbar machen: Die Dienste sind gespeichert, der Lauf gilt trotzdem als gescheitert
    # (rot in GitHub Actions). Ein einzelner Aussetzer bleibt still.
    hinweise = []
    if luecke_n >= LUECKE_MAX:
        hinweise.append("Folgewochen mehrfach nicht abrufbar – spätere Tage zeigen den letzten bekannten Stand")
    if konto_fehl >= KONTO_FEHL_MAX:
        hinweise.append("Stundenkonto mehrfach in Folge nicht lesbar – es zeigt den letzten Stand")
    if druck_fehl >= DRUCK_FEHL_MAX:
        hinweise.append("Druckansicht mehrfach in Folge nicht lesbar – Bemerkungen gesperrter Tage können veraltet sein")
    ausgang = "Dienste gespeichert, aber: " + "; ".join(hinweise) if hinweise else ""
    daten.schreiben("privat", encrypt(payload, pin), {"p": pin})
    daten.bild_pflegen("p", pin)
    verlauf_schreiben({**{k: v for k, v in verlauf.items() if k.startswith("kal_")}, "t": jetzt(), "roh": roh, "bem": merk, "muster": muster, "plan": seit,
                       "druck_fehl": druck_fehl, "druck_t": druck_t, "luecke_n": luecke_n, "konto": konto, "konto_fehl": konto_fehl,
                       "weit": weit_alt if gestoert else weit, "letzte": payload,
                       "ausgang": {"zeilen": mit.zeilen() + ["Dienste: erledigt"], "exit": ausgang}})
    print("Dienste: erledigt")
    if ausgang:
        raise SystemExit(ausgang)


if __name__ == "__main__":
    main()
