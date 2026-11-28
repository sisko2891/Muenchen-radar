#!/usr/bin/env python3
"""Sammelt Überschriften rund um Aubing & Freiham und schreibt data/aubing.json.

Quellen (je ein Modul in scripts/aubing/): Aubinger Online, Wochenanzeiger, freiham.de, Rathaus (Bezirksausschuss 22,
Bürgerversammlung, Stadtrat, Rathaus Umschau), Abendzeitung. Übernommen werden nur Überschrift, Link, Quelle und Datum.
Jede Quelle hat einen Mindestabstand (INTERVALL); dazwischen bleibt ihr letzter Stand. Fällt eine Quelle aus, bleibt
ihr letzter Stand bis zu 7 Tage stehen, und die Seite zeigt einen Hinweis.
Merkzettel des Abgleichs (nicht Teil der Seite): data/aubing-merk.json.
"""
import difflib
import json
import re
import sys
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
MAX_BYTES = 8 * 1024 * 1024          # größere Antworten gelten als Fehler
MAX_ALTER = timedelta(days=120)       # ältere Meldungen fallen heraus
HALTEN = timedelta(days=7)            # so lange bleibt der letzte Stand einer ausgefallenen Quelle
MAX_JE_QUELLE, MAX_GESAMT = 25, 80
MERK_MAX = 60_000                     # Zeichen je Quelle; größer: Merkzettel der Quelle verwerfen


def get(url):
    """Abruf mit ehrlichem, neutralem User-Agent; gzip wird entpackt (mit Obergrenze). Wirft bei Fehlern."""
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9", "Accept-Encoding": "gzip"})
    with urllib.request.urlopen(req, timeout=30) as r:
        roh = r.read(MAX_BYTES + 1)
        if len(roh) > MAX_BYTES:
            raise ValueError("Antwort zu groß")
        if (r.headers.get("Content-Encoding") or "").lower() == "gzip":
            d = zlib.decompressobj(16 + zlib.MAX_WBITS)
            roh = d.decompress(roh, MAX_BYTES + 1)
            if len(roh) > MAX_BYTES or d.unconsumed_tail:
                raise ValueError("Antwort zu groß")
        return roh.decode(r.headers.get_content_charset() or "utf-8", "replace")


def ms(dt):
    return int(dt.timestamp() * 1000)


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
        u = e.get("u") if isinstance(e.get("u"), str) and e["u"].startswith("https://") else None
        d = e.get("d") if zeit(e.get("d")) else None
        x = g.eintrag(e.get("t"), u, d, g.kurz(e.get("q") or name, 40), e.get("k"), e.get("p") is True)
        if x and not g.werbung(x["t"], x["u"]) and not g.privat(x["t"]):
            out.append(x)
    return out[:MAX_JE_QUELLE]


def laden(p):
    try:
        j = json.loads(p.read_text())
        return j if isinstance(j, dict) else {}
    except (OSError, ValueError):
        return {}


def main():
    jetzt = datetime.now(g.BERLIN)
    merk = laden(MERK)
    st_alle = merk.get("quellen") if isinstance(merk.get("quellen"), dict) else {}
    erst = merk.get("erst") if isinstance(merk.get("erst"), dict) else {}
    status, alle = [], []
    for mod in QUELLEN:
        st = st_alle.get(mod.NAME) if isinstance(st_alle.get(mod.NAME), dict) else {}
        lauf = st.get("lauf") if isinstance(st.get("lauf"), (int, float)) else 0
        alt = pruefen(st.get("items"), mod.NAME)
        if ms(jetzt) - lauf < (mod.INTERVALL - 300) * 1000:
            items, neu = alt, False          # Mindestabstand: letzter Stand bleibt
        else:
            m = st.get("merk") if isinstance(st.get("merk"), dict) else {}
            try:
                roh, fehler = mod.holen(get, m, jetzt)
            except Exception as e:           # Module werfen nicht – falls doch, nur diese Quelle
                roh, fehler = None, type(e).__name__
            items = pruefen(roh, mod.NAME)
            neu = True
            st["lauf"], st["fehler"] = ms(jetzt), (g.kurz(fehler, 200) if fehler else None)
            if roh is not None and (items or not fehler):
                st["ok"] = ms(jetzt)
            elif alt and isinstance(st.get("ok"), (int, float)) and ms(jetzt) - st["ok"] < HALTEN.total_seconds() * 1000:
                items = alt                  # Ausfall: letzter Stand bleibt eine Weile
            st["merk"] = m if len(json.dumps(m, ensure_ascii=False)) <= MERK_MAX else {}
            st["items"] = items
        st_alle[mod.NAME] = st
        status.append({"n": mod.NAME, "ok": st.get("ok"), "lauf": st.get("lauf"), "fehler": st.get("fehler")})
        alle.extend(items)
        print(f"{mod.NAME}: {len(items)} Meldungen" + (" (letzter Stand)" if not neu else "") + (" – Fehler" if neu and st.get("fehler") else ""))

    # zu alt, doppelt (gleiche Adresse/Überschrift; sehr ähnliche Überschrift bei anderer Quelle innerhalb von 3 Tagen)
    alle = [e for e in alle if not zeit(e["d"]) or jetzt - zeit(e["d"]) <= MAX_ALTER]
    alle.sort(key=lambda e: zeit(e["d"]) or datetime(1970, 1, 1, tzinfo=g.BERLIN), reverse=True)
    norm = lambda t: re.sub(r"\W+", " ", t.lower()).strip()   # noqa: E731
    out = []
    for e in g.entdoppeln(alle):
        z = zeit(e["d"])
        for o in out:
            zo = zeit(o["d"])
            if o["q"] != e["q"] and (not z or not zo or abs(z - zo) <= timedelta(days=3)) \
                    and difflib.SequenceMatcher(None, norm(o["t"]), norm(e["t"])).ratio() >= 0.88:
                if e["q"] not in o.setdefault("a", []):
                    o["a"].append(e["q"])
                break
        else:
            out.append(dict(e))
    out = out[:MAX_GESAMT]
    # wann jede Meldung zuerst auftauchte („neu“ auf der Seite); Merkliste 30 Tage
    # (beim ersten Auftauchen höchstens ihr eigenes Datum: Ältere Meldungen, etwa beim ersten Lauf, gelten nicht als neu)
    for e in out:
        z = zeit(e["d"])
        erst.setdefault(e["u"], min(ms(jetzt), ms(z)) if z else ms(jetzt))
        e["s"] = erst[e["u"]]
    gesehen = {e["u"] for e in out}
    erst = {u: s for u, s in erst.items() if isinstance(s, (int, float)) and (u in gesehen or ms(jetzt) - s < 30 * 864e5)}

    OUT.write_text(json.dumps({"stand": ms(jetzt), "quellen": status, "eintraege": out}, ensure_ascii=False, separators=(",", ":")) + "\n")
    MERK.write_text(json.dumps({"v": 1, "quellen": st_alle, "erst": erst}, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"Aubing & Freiham: {len(out)} Meldungen")
    # ganz ohne Ergebnis und alle Quellen gescheitert: Schritt rot (der Lauf geht weiter)
    return 1 if not out and all(s.get("fehler") for s in status) else 0


if __name__ == "__main__":
    sys.exit(main())
