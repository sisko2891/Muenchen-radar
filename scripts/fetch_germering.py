#!/usr/bin/env python3
"""Reserve-Programm für das Cineplex Germering -> data/kino-germering.json (Form wie die kino.de-Antwort).

Hintergrund: kino.de liefert für Germering (Kino 3209) zeitweise kein Programm, cineplex.de lässt keine Abrufe zu.
Dann gilt die öffentliche Wochenansicht von kino-zeit.de (robots.txt erlaubt sie, eine Abfrage für 7 Tage).
Ablauf (bei jedem planmäßigen Abgleich, höchstens alle 2,5 Stunden):
  1. kino.de liefert für 3209 kommende Vorstellungen -> nichts tun (die Seite nimmt kino.de).
  2. sonst kino-zeit.de lesen, nur die Zeilen des Cineplex Germering; Plakate aus der kino.de-Filmliste des Mathäser,
     wenn der Titel eindeutig gleich ist. Laufzeit und FSK von kino-zeit.de (die Laufzeit braucht die Preisberechnung).
  3. Zu wenige Vorstellungen: nichts schreiben – die Seite verwirft eine Datei, die älter als 30 Stunden ist.

Aufruf:  fetch_germering.py                   -> abrufen
         fetch_germering.py woche.html JJJJ-MM-TT [kino1081.json]  -> lokale Dateien (Test), schreibt nichts
"""
import html
import json
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import datenstand

OUT = Path(__file__).resolve().parent.parent / "data" / "kino-germering.json"
KINO = "https://kntkapi.apps.stroeermb.de/api/cinema/"
QUELLE = "https://www.kino-zeit.de/kinoprogramm/ort/Germering/tag/von-{von}-bis-{bis}"
PROGRAMM = "https://www.cineplex.de/germering/programm"
UA = "Mozilla/5.0 (compatible; Lokalnachrichten-Leser/1.0)"
BERLIN = ZoneInfo("Europe/Berlin")
MAX_BYTES = 20 * 1024 * 1024
INTERVALL = timedelta(hours=2, minutes=30)   # Läufe kommen etwa alle 3 h, mal Sekunden früher: jeder planmäßige Lauf darf holen
MINDESTENS = 10
STOP = {"der", "die", "das", "the", "und", "and", "a", "of", "in"}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9"})
    with urllib.request.urlopen(req, timeout=40) as r:
        roh = r.read(MAX_BYTES + 1)
        if len(roh) > MAX_BYTES:
            raise ValueError("Antwort zu groß")
        return roh.decode("utf-8", "replace")


def text(s):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", s)).split())


def titel_fassung(roh):
    """'Wie verhext (MXP 3D) (Deutsch/MXP 3D)' -> ('Wie verhext', ['3D']);  'Hadoota (OmU)' -> ('Hadoota', ['OMU'])"""
    t, v = " ".join(str(roh).split()), []

    def marke(m):
        if m and m not in v:
            v.append(m)
    # Sprach-/Technik-Klammern von kino-zeit.de: „(Deutsch/MXP 2D)“, „(Englisch/OmU)“, „(Original/3D)“ …
    for k in re.findall(r"\(([^()]*/[^()]*)\)", t):
        if re.search(r"\b3D\b", k):
            marke("3D")
        if re.search(r"\bOmU\b|Untertitel", k, re.I):
            marke("OMU")
        elif re.search(r"\b(Original|Englisch|OV|OF)\b", k, re.I):
            marke("OV")
    t = re.sub(r"\([^()]*/[^()]*\)", " ", t)
    for muster, m in ((r"\(\s*(?:MXP\s+)?3D\s*\)|\b3D\b", "3D"), (r"\(\s*OmU\s*\)|\bOmU\b", "OMU"),
                      (r"\(\s*O[FV]\s*\)|\bO[FV]\b(?=\s*$)", "OV"), (r"\(\s*(?:MXP\s+)?2D\s*\)", None)):
        neu = re.sub(muster, " ", t, flags=re.I)
        if neu != t:
            marke(m)
        t = neu
    return " ".join(t.split()).strip(" -–:"), v


def norm(t):
    t = re.sub(r"\([^()]*\)", " ", str(t).lower().replace("ß", "ss"))
    return " ".join(w for w in re.sub(r"[^a-z0-9äöü ]+", " ", t).split() if w not in STOP)


def fsk_zahl(s):
    s = (s or "").strip().lower()
    if s.startswith("o.a") or s.startswith("ohne") or s == "0":
        return 0
    m = re.fullmatch(r"(?:ab\s*)?(6|12|16|18)\.?", s)
    return int(m.group(1)) if m else None


def tag_aus(ddmm, start):
    """'01.12.' -> date im Fenster um start (Jahreswechsel)."""
    m = re.fullmatch(r"\s*(\d{1,2})\.(\d{1,2})\.?\s*", ddmm or "")
    if not m:
        return None
    for jahr in (start.year, start.year + 1, start.year - 1):
        try:
            d = date(jahr, int(m.group(2)), int(m.group(1)))
        except ValueError:
            continue
        if -2 <= (d - start).days <= 14:
            return d
    return None


def lesen(seite, start):
    """Wochenansicht von kino-zeit.de -> Vorstellungen des Cineplex Germering
    [{"titel", "tag" (JJJJ-MM-TT), "zeit" (HH:MM), "dauer", "fsk"}]."""
    aus = []
    for block in seite.split('class="program programmwrapper"')[1:]:
        h = re.search(r"<h2>(.*?)</h2>", block, re.S)
        titel = text(h.group(1)) if h else ""
        if not titel:
            continue
        info = text(block[:h.start()]) if h else ""
        dm = re.search(r"Länge: (\d{1,3}) Min", info)
        fm = re.search(r"FSK: ([^ ]+(?: Angabe)?)", info)
        spalten = {}
        for nr, kopf in re.findall(r'<th class="time[^"]*\bspalte(\d+)"[^>]*>(.*?)</th>', block, re.S):
            d = tag_aus(text(kopf).split()[-1] if text(kopf) else "", start)
            if d:
                spalten[nr] = d
        for zeile in re.findall(r'<tr class="kino-mit-startzeiten".*?</tr>', block, re.S):
            kino = re.search(r'class="cinema"[^>]*>([^<]*)<', zeile)
            name = text(kino.group(1)) if kino else ""
            if not ("cineplex" in name.lower() and "germering" in name.lower()):
                continue
            for nr, zellen in re.findall(r'<td class="time[^"]*\bspalte(\d+)"[^>]*>(.*?)</td>', zeile, re.S):
                if nr not in spalten:
                    continue
                for z in re.findall(r'class="startzeit"[^>]*>\s*(\d{1,2}:\d{2})\s*<', zellen):
                    aus.append({"titel": titel, "tag": spalten[nr].isoformat(), "zeit": z.zfill(5),
                                "dauer": int(dm.group(1)) if dm else 0, "fsk": fsk_zahl(fm.group(1)) if fm else None})
    return aus


def bauen(vorstellungen, kino_de_filme, quelle, jetzt=None, name="Cineplex Germering"):
    """Liste von Vorstellungen -> Inhalt der Reservedatei. Plakat und Genres nur bei eindeutig gleichem Titel."""
    jetzt = jetzt or datetime.now(timezone.utc)
    nach_titel = {}
    for m in kino_de_filme:
        if isinstance(m, dict) and isinstance(m.get("title"), str):
            nach_titel.setdefault(norm(m["title"]), []).append(m)
    filme, zeiten, gesehen = {}, [], set()
    for x in vorstellungen:
        titel, fassung = titel_fassung(x.get("titel", ""))
        tag, zeit = str(x.get("tag", "")), str(x.get("zeit", ""))
        if not titel or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", tag) or not re.fullmatch(r"[0-2]\d:[0-5]\d", zeit):
            continue
        key = norm(titel) or titel.lower()
        if key not in filme:
            treffer = nach_titel.get(key, [])
            m = treffer[0] if len(treffer) == 1 else {}
            plakat = (m.get("media") or {}).get("poster_url") or ""
            dauer = x.get("dauer") if isinstance(x.get("dauer"), int) and 0 < x["dauer"] < 600 else (m.get("duration") or 0)
            fsk = x["fsk"] if x.get("fsk") in (0, 6, 12, 16, 18) else m.get("fsk")
            filme[key] = {"type": "movie", "id": "r" + str(len(filme) + 1), "title": titel, "duration": dauer,
                          "fsk": fsk, "genres": m.get("genres") or {"names": []},
                          "media": {"poster_url": plakat if re.match(r"https://[a-z0-9.-]+\.kino\.de/", plakat) else ""}}
        try:
            start = datetime.fromisoformat(f"{tag}T{zeit}:00").replace(tzinfo=BERLIN).astimezone(timezone.utc)
        except ValueError:
            continue
        doppelt = (key, start, tuple(fassung))
        if doppelt in gesehen:
            continue
        gesehen.add(doppelt)
        url = x.get("url") or ""
        zeiten.append({"type": "showtime", "id": f"r{len(zeiten) + 1}", "movie": {"type": "movie", "id": filme[key]["id"]},
                       "showtime": start.strftime("%Y-%m-%dT%H:%M:%SZ"), "version": fassung, "saal": x.get("saal") or "",
                       "ticket_purchase_url": url if url.startswith("https://") else PROGRAMM})
    zeiten.sort(key=lambda s: s["showtime"])
    return {"stand": jetzt.strftime("%Y-%m-%dT%H:%M:%SZ"), "quelle": quelle, "name": name,
            "movies": list(filme.values()), "showtimes": zeiten}


def schreiben(pfad, daten, mindestens=MINDESTENS):
    if len(daten["showtimes"]) < mindestens:
        return False
    tmp = pfad.with_suffix(".tmp")
    tmp.write_text(json.dumps(daten, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(pfad)
    return True


def kommende(d, jetzt):
    n = 0
    for s in (d or {}).get("showtimes") or []:
        try:
            n += datetime.fromisoformat(str(s.get("showtime", "")).replace("Z", "+00:00")) > jetzt
        except (ValueError, TypeError, AttributeError):
            pass
    return n


def main():
    jetzt = datetime.now(timezone.utc)
    if len(sys.argv) >= 3:                       # Test mit lokalen Dateien
        start = date.fromisoformat(sys.argv[2])
        filme = json.loads(Path(sys.argv[3]).read_text(encoding="utf-8")).get("movies", []) if len(sys.argv) > 3 else []
        d = bauen(lesen(Path(sys.argv[1]).read_text(encoding="utf-8"), start), filme, "kino-zeit.de", jetzt)
        print(json.dumps(d, ensure_ascii=False, indent=1))
        return
    try:
        alt = json.loads(OUT.read_text(encoding="utf-8"))
        stand = datetime.fromisoformat(str(alt.get("stand", "")).replace("Z", "+00:00"))
        if timedelta(0) <= jetzt - stand < INTERVALL:
            print("Germering: Reserve ist frisch – nichts zu tun")
            return
    except (OSError, ValueError, TypeError, AttributeError):
        pass
    # Datenstand (data/quellen.json): gilt als gelungen, wenn kino.de genug Vorstellungen hat oder die Reserve geschrieben
    # wurde; „Reserve ist frisch“ ist kein Abrufversuch und zählt nicht
    with datenstand.Abruf("kino-germering", jetzt) as abruf:
        try:
            n = kommende(json.loads(get(KINO + "3209/")), jetzt)
            if n >= MINDESTENS:
                print(f"Germering: kino.de liefert {n} kommende Vorstellungen – Reserve nicht nötig")
                abruf.ok(anzahl=n, hinweis="Reserve nicht nötig")
                return
            print(f"Germering: kino.de liefert {n} kommende Vorstellungen – Reserve wird geholt")
        except Exception as e:  # noqa: BLE001 – kino.de nicht erreichbar: dann erst recht die Reserve
            print(f"Germering: kino.de nicht lesbar ({type(e).__name__}) – Reserve wird geholt")
        heute = jetzt.astimezone(BERLIN).date()
        url = QUELLE.format(von=heute.strftime("%d-%m-%Y"), bis=(heute + timedelta(days=6)).strftime("%d-%m-%Y"))
        vorstellungen = lesen(get(url), heute)
        try:
            filme = json.loads(get(KINO + "1081/")).get("movies") or []
        except Exception:  # noqa: BLE001 – ohne Plakate geht es auch
            filme = []
        d = bauen(vorstellungen, filme, "kino-zeit.de", jetzt)
        if schreiben(OUT, d):
            print(f"Germering: {len(d['showtimes'])} Vorstellungen, {len(d['movies'])} Filme aus kino-zeit.de geschrieben")
            abruf.ok(anzahl=len(d["showtimes"]), hinweis="aus der Reserve-Quelle")
        else:
            print(f"::warning::Germering: kino-zeit.de lieferte nur {len(d['showtimes'])} Vorstellungen – nichts geschrieben")
            abruf.fehler("leer")

if __name__ == "__main__":
    main()
