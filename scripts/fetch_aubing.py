#!/usr/bin/env python3
"""Sammelt Überschriften rund um Aubing & Freiham und schreibt data/aubing.json.

Quellen (je ein Modul in scripts/aubing/): Aubinger Online, Wochenanzeiger, freiham.de, Rathaus (Bezirksausschuss 22,
Bürgerversammlung, Stadtrat, Rathaus Umschau), Abendzeitung. Übernommen werden nur Überschrift, Link, Quelle und Datum.
Jede Quelle hat einen Mindestabstand (INTERVALL); dazwischen bleibt ihr letzter Stand. Als erreicht gilt eine Quelle
nur, wenn ihr Abruf ganz ohne Fehler lief („ok“); sonst zeigt die Seite nach einer Weile einen Hinweis. Gelang 7 Tage
lang kein einziger Abruf einer Quelle, fallen ihre (gemerkten) Meldungen heraus, und der Ablauf meldet es.
Merkzettel des Abgleichs (nicht Teil der Seite): data/aubing-merk.json.
"""
import copy
import difflib
import json
import math
import re
import signal
import sys
import time
import urllib.request
import zlib
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "aubing"))
import gemeinsam as g  # noqa: E402
import aubinger, wochenanzeiger, freiham, rathaus, az  # noqa: E402,E401

QUELLEN = [aubinger, wochenanzeiger, freiham, rathaus, az]
OUT = Path(__file__).resolve().parent.parent / "data" / "aubing.json"
MERK = OUT.with_name("aubing-merk.json")
UA = "Mozilla/5.0 (compatible; Lokalnachrichten-Leser/1.0)"
MAX_BYTES = 16 * 1024 * 1024         # größere Antworten gelten als Fehler (der größte Feed hat entpackt knapp 5 MB)
MAX_ALTER = timedelta(days=120)       # ältere Meldungen fallen heraus
HALTEN = timedelta(days=7)            # so lange bleibt der letzte Stand einer Quelle ohne fehlerfreien Abruf
MAX_JE_QUELLE, MAX_GESAMT = 25, 80
MERK_MAX = 60_000                     # Zeichen je Quelle; größer: Merkzettel der Quelle verwerfen
BUDGET = 7 * 60                       # Sekunden; danach behalten die übrigen Quellen ihren letzten Stand (Schritt: 10 min)
QUELLE_MAX = 150                      # Sekunden je Quelle (hartes Limit: Tröpfel-Antwort, entgleiste Regex)
GESAMT_MAX = 9 * 60 - 20              # spätestens dann ist die letzte Quelle abgebrochen (Schritt: 10 min)
ZEICHENSAETZE = {"utf-8", "utf8", "iso-8859-1", "iso-8859-15", "latin-1", "windows-1252", "cp1252", "us-ascii", "ascii"}
MAX_URL = 500                         # längere Adressen gelten als kaputt


class Frist(BaseException):
    """Zeitlimit einer Quelle. Bewusst keine Exception: die Module fangen „except Exception“ und liefen sonst weiter."""


def _frist(signum, frame):
    raise Frist()


def get(url):
    """Abruf mit ehrlichem, neutralem User-Agent; gzip wird entpackt (mit Obergrenze). Wirft bei Fehlern, auch bei
    abgeschnittenen Antworten."""
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9", "Accept-Encoding": "gzip"})
    with urllib.request.urlopen(req, timeout=30) as r:
        roh = r.read(MAX_BYTES + 1)
        if len(roh) > MAX_BYTES:
            raise ValueError("Antwort zu groß")
        if r.length:                                   # angekündigte Länge nicht erreicht
            raise ValueError("Antwort unvollständig")
        if (r.headers.get("Content-Encoding") or "").lower() == "gzip":
            d = zlib.decompressobj(16 + zlib.MAX_WBITS)
            roh = d.decompress(roh, MAX_BYTES + 1)
            if len(roh) > MAX_BYTES or d.unconsumed_tail:
                raise ValueError("Antwort zu groß")
            if not d.eof:
                raise ValueError("Antwort unvollständig")
        cs = (r.headers.get_content_charset() or "utf-8").lower()
        if cs not in ZEICHENSAETZE:                    # nur Textkodierungen, die die Quellen wirklich benutzen (nicht punycode, utf-7 …)
            cs = "utf-8"
        return roh.decode(cs, "replace")


def ms(dt):
    return int(dt.timestamp() * 1000)


def zahl(x, bis=None):
    """Endliche Zahl (Zeitstempel in ms), höchstens „bis“; sonst None."""
    return x if isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and (bis is None or x <= bis) else None


def zeit(d):
    """Datum eines Eintrags → datetime (reines Datum: 12 Uhr) oder None."""
    if not isinstance(d, str):
        return None
    try:
        dt = datetime.fromisoformat(d + "T12:00" if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d) else d)
        return dt if dt.tzinfo else dt.replace(tzinfo=g.BERLIN)
    except ValueError:
        return None


def pruefen(items, name):
    """Einträge einer Quelle nachprüfen (Form, Werbung, Privates) – ein fehlerhaftes Modul verdirbt nichts."""
    out = []
    for e in items if isinstance(items, list) else []:
        if not isinstance(e, dict):
            continue
        u = e.get("u") if isinstance(e.get("u"), str) and e["u"].startswith("https://") and len(e["u"]) <= MAX_URL else None
        d = e.get("d") if zeit(e.get("d")) else None
        x = g.eintrag(e.get("t"), u, d, g.kurz(e.get("q") or name, 40), e.get("k"), e.get("p") is True)
        if x and not g.werbung(x["t"], x["u"]) and not g.privat(x["t"]):
            out.append(x)
    return out[:MAX_JE_QUELLE]


def laden(p):
    try:
        j = json.loads(p.read_text(), parse_constant=lambda c: None)   # NaN/Infinity aus einer kaputten Datei: weg
        return j if isinstance(j, dict) else {}
    except (OSError, ValueError, RecursionError):
        return {}


NORM = lambda t: re.sub(r"\W+", " ", t.lower()).strip()   # noqa: E731


def gleich(a, b):
    """Dieselbe Meldung bei zwei Quellen? Nur bei fast gleicher, nicht zu kurzer Überschrift mit denselben Zahlen."""
    x, y = NORM(a), NORM(b)
    if len(x.split()) < 4 or len(y.split()) < 4 or re.findall(r"\d+", x) != re.findall(r"\d+", y):
        return False
    return difflib.SequenceMatcher(None, x, y, autojunk=False).ratio() >= 0.9


def main():
    start, jetzt = time.monotonic(), datetime.now(g.BERLIN)
    jetzt_ms = ms(jetzt)
    merk = laden(MERK)
    st_alle = merk.get("quellen") if isinstance(merk.get("quellen"), dict) else {}
    erst = merk.get("erst") if isinstance(merk.get("erst"), dict) else {}
    status, alle, info, warn = [], [], {}, []
    for mod in QUELLEN:
        st = st_alle.get(mod.NAME) if isinstance(st_alle.get(mod.NAME), dict) else {}
        for k in ("lauf", "ok", "teil", "start"):   # nur endliche Zeitpunkte, nicht in der Zukunft
            st[k] = zahl(st.get(k), jetzt_ms + 300_000)
        vorher = st["lauf"]
        alt = pruefen(st.get("items"), mod.NAME)
        if (vorher and jetzt_ms - vorher < (mod.INTERVALL - 300) * 1000) or time.monotonic() - start > BUDGET:
            items, neu = alt, False              # Mindestabstand (oder Zeit aufgebraucht): letzter Stand bleibt
        else:
            m_alt = st.get("merk") if isinstance(st.get("merk"), dict) else {}
            m = copy.deepcopy(m_alt)             # bei Abbruch mitten im Modul bleibt der alte Merkzettel
            gelungen = [0]                       # Abrufe, die geklappt haben (Totalausfall oder nur teilweise gestört?)

            def get_z(url):
                r = get(url)
                gelungen[0] += 1
                return r
            signal.signal(signal.SIGALRM, _frist)
            signal.alarm(max(5, int(min(QUELLE_MAX, GESAMT_MAX - (time.monotonic() - start)))))
            try:
                roh, fehler = mod.holen(get_z, m, jetzt)
            except Frist:                        # hängt (Tröpfel-Antwort, Regex): nur diese Quelle, die anderen laufen weiter
                roh, fehler, m = None, "Zeitlimit überschritten", m_alt
            except Exception as e:               # Module werfen nicht – falls doch, nur diese Quelle
                roh, fehler = None, type(e).__name__
            finally:
                signal.alarm(0)
            items, neu = pruefen(roh, mod.NAME), True
            if not isinstance(roh, list):
                fehler = fehler or "ungültige Rückgabe"
            elif roh and not items:
                fehler = fehler or f"ungültige Einträge ({len(roh)} verworfen)"
            st["lauf"], st["start"] = jetzt_ms, st["start"] or jetzt_ms
            st["fehler"] = g.kurz(fehler, 200) if fehler else None
            if not fehler:
                st["ok"] = jetzt_ms
            elif gelungen[0]:
                st["teil"] = jetzt_ms            # teilweise gestört: lebt noch, die Seite zeigt trotzdem einen Hinweis
            if fehler and not items:
                items = alt                      # Ausfall: letzter Stand bleibt (höchstens HALTEN, siehe unten)
            st["merk"] = m if len(json.dumps(m, ensure_ascii=False, default=str)) <= MERK_MAX else {}
        # 7 Tage lang kein einziger gelungener Abruf (seit „ok“/„teil“ bzw. dem ersten Lauf): Meldungen fallen heraus
        seit = max(st["ok"] or 0, st["teil"] or 0) or st["start"]
        if seit and jetzt_ms - seit > HALTEN.total_seconds() * 1000:
            if items:
                warn.append(mod.NAME)
            items = []
        if neu:
            st["items"] = items
        st_alle[mod.NAME] = st
        info[mod.NAME] = {"erst": vorher is None, "vorher": vorher}
        status.append({"n": mod.NAME, "ok": st["ok"], "lauf": st["lauf"], "iv": mod.INTERVALL, "fehler": st.get("fehler")})
        alle.extend(dict(e, _m=mod.NAME) for e in items)
        print(f"{mod.NAME}: {len(items)} Meldungen" + ("" if neu else " (letzter Stand)") + (" – Abruf gestört" if neu and st.get("fehler") else ""))

    # zu alt; doppelt (gleiche Adresse/Überschrift; dieselbe Meldung bei einer anderen Quelle innerhalb von 3 Tagen)
    alle = [e for e in alle if not zeit(e["d"]) or jetzt - zeit(e["d"]) <= MAX_ALTER]
    alle.sort(key=lambda e: zeit(e["d"]) or datetime(1970, 1, 1, tzinfo=g.BERLIN), reverse=True)
    out, adressen, titel = [], set(), {}
    for e in alle:
        if e["u"] in adressen:
            continue
        adressen.add(e["u"])
        z, k = zeit(e["d"]), (NORM(e["t"]), (e.get("d") or "")[:10])
        o = titel.get(k)                         # wortgleich am selben Tag (auch kurze Überschriften)
        if o is None:
            o = next((x for x in out if x["_m"] != e["_m"] and (not z or not zeit(x["d"]) or abs(z - zeit(x["d"])) <= timedelta(days=3))
                      and gleich(x["t"], e["t"])), None)
        if o is None:
            titel[k] = e = dict(e)
            out.append(e)
        elif o["_m"] != e["_m"] and len(o.setdefault("a", [])) < 3:   # andere Quelle: als „auch bei“ nennen
            o["a"].append({"q": e["q"], "u": e["u"]})
    out = out[:MAX_GESAMT]
    # wann jede Meldung zuerst auftauchte („NEU“ auf der Seite). Rückdatiert auf ihr eigenes Datum wird nur beim ersten
    # Lauf einer Quelle (Erstimport) oder bei einer deutlich älteren Meldung (nachgerückt) – sonst gilt der jetzige Lauf.
    for e in out:
        z, q = zeit(e["d"]), info[e["_m"]]
        if zahl(erst.get(e["u"])) is None:
            alt_genug = z and (q["erst"] or (q["vorher"] and ms(z) < q["vorher"] - 864e5))
            erst[e["u"]] = min(jetzt_ms, ms(z)) if alt_genug else jetzt_ms
        e["s"] = int(erst[e["u"]])
        del e["_m"]
    gesehen = {e["u"] for e in out}
    erst = {u: s for u, s in erst.items() if zahl(s) is not None and (u in gesehen or jetzt_ms - s < 30 * 864e5)}

    OUT.write_text(json.dumps({"stand": jetzt_ms, "quellen": status, "eintraege": out}, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n")
    MERK.write_text(json.dumps({"v": 1, "quellen": st_alle, "erst": erst}, ensure_ascii=False, separators=(",", ":"), default=str) + "\n")
    print(f"Aubing & Freiham: {len(out)} Meldungen")
    for n in warn:
        print(f"::warning::Aubing & Freiham: {n} seit über 7 Tagen nicht erreichbar – Meldungen ausgeblendet")
    # ganz ohne Ergebnis und alle Quellen gestört: Schritt rot (der Lauf geht weiter)
    return 1 if not out and all(s.get("fehler") for s in status) else 0


if __name__ == "__main__":
    sys.exit(main())
