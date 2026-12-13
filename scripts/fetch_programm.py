#!/usr/bin/env python3
"""Programm für den Reiter „Freizeit“: Kino-Events des Mathäser und das Programm des Bergson. Schreibt data/programm.json.

Aufbau: {stand, quellen: {kinoevents|bergson: {ok, anzahl | fehler}}, kinoevents: [...], bergson: [...]}
  kinoevents: {id, titel, ort, url, termine: [{tag "JJJJ-MM-TT", zeiten ["HH:MM", ...]}]}
  bergson:    {id, titel, unter, tag "JJJJ-MM-TT", von "HH:MM", bis "HH:MM", ort, rubriken [...], url, karten, hinweis}
Fällt eine Quelle aus (oder liefert sie plötzlich nichts), bleibt ihr letzter Stand – ohne Vergangenes – stehen.
"""
import contextlib
import html
import json
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import datenstand

OUT = Path(__file__).resolve().parent.parent / "data" / "programm.json"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
NOW = datetime.now(timezone.utc)
MAX_BYTES = 20 * 1024 * 1024
MATHAESER = "https://www.mathaeser.de"
BERGSON = "https://bergson.com"


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9"})
    with urllib.request.urlopen(req, timeout=40) as r:
        roh = r.read(MAX_BYTES + 1)        # Obergrenze: eine endlose oder riesige Antwort legt nicht den ganzen Lauf lahm
        if len(roh) > MAX_BYTES:
            raise ValueError("Antwort zu groß")
        return roh.decode("utf-8", "replace")


def clean(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def heute():
    return NOW.astimezone(ZoneInfo("Europe/Berlin")).date()


# ---------- Mathäser: Kino-Events ----------
def _mat_termine(page):
    """Spieltage + Uhrzeiten von einer Mathäser-Eventseite: [(date, ['HH:MM', ...]), ...]"""
    times = {}
    for m in re.finditer(r'data-performance-id="([^"]+)"', page):
        t = re.search(r'prog2__time[^"]*"[^>]*>\s*(\d{1,2}:\d{2})', page[m.end():m.end() + 900])
        if t:
            times[m.group(1)] = t.group(1).zfill(5)          # „9:30“ -> „09:30“
    tage = {}
    h = heute()
    for m in re.finditer(r'data-performance-ids=\[([^\]]*)\]>.*?prog-nav__day">([^<]*)<', page, re.S):
        lab = m.group(2).strip()
        if lab.startswith("Heute"):
            dt = h
        elif lab.startswith("Morgen"):
            dt = h + timedelta(days=1)
        else:
            mm = re.search(r"(\d{1,2})\.(\d{1,2})\.", lab)
            if not mm:
                continue
            try:
                dt = date(h.year, int(mm.group(2)), int(mm.group(1)))
                if dt < h - timedelta(days=60):
                    dt = dt.replace(year=h.year + 1)
            except ValueError:
                continue
        ts = {times[x.strip()] for x in m.group(1).split(",") if x.strip() in times}
        tage.setdefault(dt, set()).update(ts)
    return [(dt, sorted(ts)) for dt, ts in sorted(tage.items())]   # ein Eintrag je Spieltag, auch bei mehreren Filmen


def fetch_kinoevents(alt=None):
    """Liste der Kino-Events, je Event die Spieltage von seiner Seite. Ist eine Eventseite kurz gestört, bleiben die Termine
    des letzten Stands (alt: id -> Eintrag)."""
    alt = alt or {}
    liste = get(MATHAESER + "/mm/events")
    out, gesehen = [], set()
    for pfad, name in re.findall(r'href="(/mm/events/detail/[^"&\']+)"[^>]*>(.*?)</a>', liste, re.S):
        name = clean(name)
        if pfad in gesehen or len(name) < 3:
            continue
        gesehen.add(pfad)
        kennung = "mat:" + pfad
        try:
            termine = [{"tag": d.isoformat(), "zeiten": z} for d, z in _mat_termine(get(MATHAESER + pfad))]
        except Exception:
            termine = None
        if termine is None or (not termine and alt.get(kennung, {}).get("termine")):
            termine = alt.get(kennung, {}).get("termine") or []
        out.append({"id": kennung, "titel": name, "ort": "Mathäser Filmpalast", "url": MATHAESER + pfad, "termine": termine})
    return out


# ---------- Bergson Kunstkraftwerk ----------
MONATE = {"jan": 1, "feb": 2, "mär": 3, "maer": 3, "mar": 3, "apr": 4, "mai": 5, "jun": 6, "jul": 7, "aug": 8, "sep": 9, "okt": 10, "nov": 11, "dez": 12}


def _datum(text):
    """„Fr. 11. Dez. 2026“ / „Freitag, 11. Dezember 2026“ / „11. März 2027“ -> date (sonst None)"""
    m = re.search(r"(\d{1,2})\.\s*([A-Za-zÄÖÜäöü]+)\.?\s*(\d{4})", text or "")
    if not m:
        return None
    monat = MONATE.get(m.group(2).lower()[:3]) or MONATE.get(m.group(2).lower()[:4])
    try:
        return date(int(m.group(3)), monat, int(m.group(1))) if monat else None
    except ValueError:
        return None


def _uhr(text):
    """„18.30 Uhr - 22.00 Uhr“ -> ("18:30", "22:00"); fehlt das Ende: ("18:30", "")"""
    z = [f"{int(h):02d}:{m}" for h, m in re.findall(r"\b(\d{1,2})[.:](\d{2})\b", text or "") if int(h) < 24 and int(m) < 60]
    return (z[0] if z else "", z[1] if len(z) > 1 else "")


# Merkmale eines Tags, auch wenn ein Wert „>“ enthält (data-action="click->…")
ATTR = r"""(?:[^>"']|"[^"]*"|'[^']*')*"""


def _feld(block, klasse):
    m = re.search(r'<(div|span|p|h\d)\s' + ATTR + r'\bclass="' + klasse + r'(?:\s[^"]*)?"' + ATTR + r'>(.*?)</\1>', block, re.S)
    return clean(m.group(2)) if m else ""


def _https(url, *erlaubt):
    """nur https-Adressen der genannten Rechner (sonst "")"""
    url = html.unescape(url or "").strip()
    m = re.match(r"https://([^/?#:]+)(?:[/?#]|$)", url)
    return url if m and m.group(1).lower() in erlaubt else ""


def parse_bergson(seite):
    """Programmseite -> Einträge (je Termin einer). Der Tag steht am Eintrag; fehlt er, gilt die Tagesüberschrift darüber."""
    out, tag_kopf = [], None
    teile = re.split(r'(<div class="program-day"[^>]*>.*?</div>|<div class="program-item[\s"])', seite, flags=re.S)
    i = 1
    while i < len(teile):
        kopf, rest = teile[i], teile[i + 1] if i + 1 < len(teile) else ""
        i += 2
        if kopf.startswith('<div class="program-day"'):
            tag_kopf = _datum(clean(kopf))
            continue
        tag = _datum(_feld(rest, "event-date")) or tag_kopf
        titel = _feld(rest, "program-title")
        if not tag or not titel:
            continue
        pfad = re.search(r'data-util-url-param="(/event/[^"]+)"', rest)
        pfad = html.unescape(pfad.group(1)) if pfad else ""
        von, bis = _uhr(_feld(rest, "time"))
        karten = re.search(r'<a\s' + ATTR + r'\bclass="program-ticket[^"]*"' + ATTR + r'\bhref="([^"]+)"|<a\s' + ATTR + r'\bhref="([^"]+)"' + ATTR + r'\bclass="program-ticket', rest)
        rubriken = []
        for r in re.findall(r'<div\s' + ATTR + r'\bclass="hashtag(?:\s[^"]*)?"' + ATTR + r'>(.*?)</div>', rest, re.S):
            r = clean(r)
            if r and r not in rubriken:
                rubriken.append(r)
        url = _https(BERGSON + pfad, "bergson.com") if pfad else ""
        out.append({
            "id": "bg:" + (pfad or re.sub(r"[^a-z0-9]+", "-", titel.lower()).strip("-")[:60]) + ":" + tag.isoformat() + ":" + von,
            "titel": titel, "unter": _feld(rest, "program-subtitle"), "tag": tag.isoformat(), "von": von, "bis": bis,
            "ort": _feld(rest, "location"), "rubriken": rubriken[:4], "url": url,
            "karten": _https(karten.group(1) or karten.group(2), "tickets.bergson.com", "bergson.com") if karten else "",
            "hinweis": _feld(rest, "program-extra"),
        })
    # dieselbe Kennung zweimal (Seite doppelt geliefert): nur einmal
    einmal = {}
    for e in out:
        einmal.setdefault(e["id"], e)
    return list(einmal.values())


def fetch_bergson():
    return parse_bergson(get(BERGSON + "/programm"))


# ---------- zusammenführen ----------
def _kommend_kino(e, ab):
    """Kino-Event ohne vergangene Spieltage; None, wenn keiner mehr kommt (ohne bekannte Termine bleibt es stehen)"""
    if not e["termine"]:
        return e
    t = [x for x in e["termine"] if x["tag"] >= ab]
    return {**e, "termine": t} if t else None


def _gueltig_kino(e):
    return (isinstance(e, dict) and isinstance(e.get("id"), str) and isinstance(e.get("titel"), str) and isinstance(e.get("termine"), list)
            and all(isinstance(x, dict) and isinstance(x.get("tag"), str) and isinstance(x.get("zeiten"), list) for x in e["termine"]))


def _gueltig_bergson(e):
    return isinstance(e, dict) and isinstance(e.get("id"), str) and isinstance(e.get("titel"), str) and isinstance(e.get("tag"), str)


def main():
    stand = NOW.strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        alt = json.loads(OUT.read_text(encoding="utf-8"))
        alt = alt if isinstance(alt, dict) else {}
    except (OSError, ValueError):
        alt = {}
    liste = lambda k, ok: [e for e in (alt.get(k) if isinstance(alt.get(k), list) else []) if ok(e)]
    alt_kino, alt_bg = liste("kinoevents", _gueltig_kino), liste("bergson", _gueltig_bergson)
    ab = heute().isoformat()
    quellen, daten = {}, {}
    # Datenstand (data/quellen.json): je Quelle Zeitpunkt, Erfolg oder neutrale Fehlerart; die Versuche bleiben offen, bis
    # programm.json geschrieben ist (stürzt es vorher ab, steht dort kein Erfolg, sondern „intern“)
    with contextlib.ExitStack() as stapel:
        for name, schluessel, holen, bisher in (("kinoevents", "kino-events", lambda: fetch_kinoevents({e["id"]: e for e in alt_kino}), alt_kino),
                                                ("bergson", "bergson", fetch_bergson, alt_bg)):
            abruf = stapel.enter_context(datenstand.Abruf(schluessel, NOW))
            try:
                neu = holen()
                if not neu and bisher:
                    raise datenstand.Leer("0 Einträge gelesen (Seite geändert?) – der letzte Stand bleibt")
                quellen[name] = {"ok": True, "anzahl": len(neu)}
                daten[name] = neu
                abruf.ok(anzahl=len(neu))
            except Exception as e:
                print(name, "FEHLER", e, file=sys.stderr)
                quellen[name] = {"ok": False, "fehler": str(e)[:200]}
                daten[name] = bisher
                abruf.ausnahme(e)
        kino = [x for x in (_kommend_kino(e, ab) for e in daten["kinoevents"]) if x]
        kino.sort(key=lambda e: (e["termine"][0]["tag"] if e["termine"] else "9999", e["titel"]))
        bergson = sorted((e for e in daten["bergson"] if e["tag"] >= ab), key=lambda e: (e["tag"], e.get("von") or "", e["titel"]))
        OUT.parent.mkdir(exist_ok=True)
        # ohne Einrückung: die Seite lädt diese Datei stündlich
        OUT.write_text(json.dumps({"stand": stand, "quellen": quellen, "kinoevents": kino, "bergson": bergson}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"Programm gespeichert: {len(kino)} Kino-Events, {len(bergson)} Termine im Bergson", quellen)


if __name__ == "__main__":
    main()
