#!/usr/bin/env python3
"""Schulferien Bayern (öffentliche Daten) -> data/ferien.json. Erst OpenHolidays, sonst ferien-api.de.
Zurück reicht die Datei so weit, wie die P+R-Auswertung Tage liest (HALTEN in fetch_pr.py): Sie braucht vergangene Ferien,
um Ferientage nicht als gewöhnliche Werktage zu zählen."""
import json, urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import datenstand

OUT = Path(__file__).resolve().parent.parent / "data" / "ferien.json"
UA = {"User-Agent": "Mozilla/5.0 (compatible; Datenabruf/1.0)", "Accept": "application/json"}
ZURUECK, VORAUS = 400, 400      # Tage
MAX_BYTES = 1024 * 1024         # größere Antworten gelten als Fehler (üblich sind wenige KB)
von, bis = date.today() - timedelta(days=ZURUECK), date.today() + timedelta(days=VORAUS)


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        roh = r.read(MAX_BYTES + 1)
        if len(roh) > MAX_BYTES:
            raise ValueError("Antwort zu groß")
        return json.loads(roh.decode())


def eintrag(beginn, ende, name):
    """nur echte Tage und ein kurzer Name kommen in die Datei; ein unlesbarer Tag ist ein Fehler der Quelle"""
    return {"von": date.fromisoformat(beginn[:10]).isoformat(), "bis": date.fromisoformat(ende[:10]).isoformat(), "name": str(name or "Ferien")[:80]}


def openholidays():
    d = get("https://openholidaysapi.org/SchoolHolidays?countryIsoCode=DE&subdivisionCode=DE-BY&languageIsoCode=DE"
            f"&validFrom={von}&validTo={bis}")
    out = []
    for x in d:
        names = x.get("name") or []
        name = next((n["text"] for n in names if n.get("language") == "DE"), names[0]["text"] if names else "Ferien")
        out.append(eintrag(x["startDate"], x["endDate"], name))
    return out


def ferienapi():
    out = []
    for y in range(von.year, bis.year + 1):   # alle Jahre des Zeitraums (im Januar sind es drei)
        for x in get(f"https://ferien-api.de/api/v1/holidays/BY/{y}"):
            out.append(eintrag(x["start"], x["end"], (x.get("name") or "Ferien").title()))
    return out


def main():
    jetzt = datetime.now(timezone.utc)
    # Datenstand (data/quellen.json): als Fehlerart zählt die der ersten Quelle (die zweite ist nur die Reserve)
    with datenstand.Abruf("ferien", jetzt) as abruf:
        art = None
        for quelle in (openholidays, ferienapi):
            try:
                f = [x for x in quelle() if x["bis"] >= von.isoformat() and x["von"] <= bis.isoformat()]
            except Exception as e:
                print(quelle.__name__, "fehlgeschlagen:", type(e).__name__)
                art = art or datenstand.fehlerart(e)
                continue
            if f:
                f.sort(key=lambda x: x["von"])
                OUT.write_text(json.dumps({"stand": jetzt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                                           "quelle": quelle.__name__, "ferien": f}, ensure_ascii=False, indent=1), encoding="utf-8")
                print("Ferien gespeichert:", len(f), "über", quelle.__name__)
                abruf.ok(anzahl=len(f), hinweis=None if quelle is openholidays else "über die Reserve-Quelle")
                return
            art = art or ("leer", None)
        print("keine Ferien erhalten, alte Datei bleibt")
        abruf.fehler(*art)


if __name__ == "__main__":
    main()
