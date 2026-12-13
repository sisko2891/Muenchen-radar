"""Prüfteil „datenstand“: scripts/datenstand.py (Datenstand je Quelle -> data/quellen.json) – ohne Netz.

Geprüft werden: Aufbau der Datei (je Quelle eine eigene Zeile, nur eigene Schlüssel geschrieben, kaputte oder fehlende Datei),
Ablauf eines Abrufs (Merker „abbruch“ zu Beginn, Ergebnis, Ausnahme, verwerfen, Serie, letzter Erfolg), Fehlerarten, Stufen
an ihren Grenzen (auch nachts und an der Zeitumstellung), Texte, die Vorlage pruefung/vorlagen/quellen-beispiel.json, die
Datei im Projekt, der Prüfpunkt im Selbsttest und das Zusammenführen zweier gleichzeitiger Aufträge mit git (Wegwerf-Projekt,
werkzeug/git-speichern.sh). Die Abrufskripte selbst prüft der Teil „öffentlich“ (je Skript Erfolg und Fehlerarten).

Alles erfunden; geschrieben wird nur in Wegwerf-Ordner.
"""
import contextlib
import http.client
import io
import json
import os
import re
import shutil
import ssl
import subprocess
import sys
import urllib.error
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

UTC = timezone.utc
WURZEL = Path(__file__).resolve().parents[2]
VORLAGE = WURZEL / "pruefung" / "vorlagen" / "quellen-beispiel.json"
FELDER = {"name", "reiter", "grenze", "versuch", "erfolg", "ok", "fehler", "code", "serie", "anzahl", "hinweis"}


def t(s):
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)


@contextlib.contextmanager
def datei(p, inhalt=None):
    """eigene Wegwerf-Datei für den Datenstand (QUELLEN_DATEI) -> Pfad"""
    with p.ordner() as d, p.umgebung(QUELLEN_DATEI=str(d / "data" / "quellen.json")):
        ziel = d / "data" / "quellen.json"
        if inhalt is not None:
            ziel.parent.mkdir()
            ziel.write_text(inhalt, encoding="utf-8")
        yield ziel


def eintrag(ds, k, **felder):
    return {**ds.kopf(k), **felder}


def pruefe_datei(p, ds):
    jetzt = t("2027-01-13T09:30:00Z")
    # feste Form: Kopfzeile, je Quelle Schlüssel- und Eintragszeile, alle Quellen, sortiert, Zeilenende
    roh = ds.text({})
    zeilen = roh.split("\n")
    p.eq("datenstand text: Kopf, Ende, Zeilenzahl", (zeilen[0], zeilen[-2:], len(zeilen)), ('{"v":1,"quellen":{', ["}}", ""], 2 + 2 * len(ds.QUELLEN) + 1))
    p.eq("datenstand text: Schlüsselzeilen sortiert, alle Quellen", [z for z in zeilen[1:-2:2]], [json.dumps(k, ensure_ascii=False) + ":" for k in sorted(ds.QUELLEN)])
    p.eq("datenstand text: jede Eintragszeile für sich lesbar (ein Eintrag je Zeile)", [json.loads(z.rstrip(",")) == ds.kopf(k) for z, k in zip(zeilen[2:-2:2], sorted(ds.QUELLEN))],
         [True] * len(ds.QUELLEN))
    p.eq("datenstand text: Komma nach jedem Eintrag außer dem letzten", [z.endswith(",") for z in zeilen[2:-2:2]], [True] * (len(ds.QUELLEN) - 1) + [False])
    fremd = {"zz-neu": {"name": "Künftige Quelle", "grenze": {"tag": 5}}}
    p.eq("datenstand text: fremde Einträge bleiben, Umlaute lesbar", (ds.aus_text(ds.text(fremd))["zz-neu"], "Künftige" in ds.text(fremd)), (fremd["zz-neu"], True))
    p.eq("datenstand aus_text: unlesbar -> None", [ds.aus_text(x) for x in (b"kaputt", b"", b"[]", b'{"quellen":[]}', None)], [None] * 5)

    # schreiben: erst daneben, dann umbenennen; unverändert -> nicht angefasst; Fehler beim Schreiben hält nichts auf
    with datei(p) as ziel:
        ds.schreiben({})
        p.eq("datenstand schreiben: Ordner angelegt, keine Zwischendatei", (ziel.read_text(encoding="utf-8") == ds.text({}), sorted(x.name for x in ziel.parent.iterdir())),
             (True, ["quellen.json"]))
        os.utime(ziel, (1, 1))
        ds.schreiben({})
        p.eq("datenstand schreiben: unverändert -> Datei nicht angefasst", ziel.stat().st_mtime, 1.0)
    with p.ordner() as d, p.umgebung(QUELLEN_DATEI=str(d / "datei" / "quellen.json")):
        (d / "datei").write_text("kein Ordner", encoding="utf-8")
        with p.still() as aus:
            ds.schreiben({})
        p.eq("datenstand schreiben: Ziel nicht schreibbar -> Meldung, kein Abbruch", aus.getvalue(), "Datenstand nicht gespeichert: FileExistsError\n")

    # nur die eigenen Schlüssel: alle anderen Zeilen bleiben Zeichen für Zeichen
    alle = {k: eintrag(ds, k, versuch="2027-01-13T07:24:00Z", erfolg="2027-01-13T07:24:00Z", ok=True, serie=0) for k in ds.QUELLEN}
    alle["zz-neu"] = {"name": "Künftige Quelle", "grenze": {"tag": 5}, "eigen": [1, 2]}
    alle["kino"] = {"name": "Kinopreise", "grenze": "unsinn"}                       # unbrauchbarer, aber fremder Eintrag
    vorher = ds.text(alle)
    with datei(p, vorher) as ziel:
        with ds.Abruf("pollen", jetzt) as a:
            mitten = ziel.read_text(encoding="utf-8").split("\n")
            a.ok(anzahl=3)
        nachher = ziel.read_text(encoding="utf-8").split("\n")
        geaendert = [i for i, (x, y) in enumerate(zip(vorher.split("\n"), nachher)) if x != y]
        p.eq("datenstand Abruf: nur die eigene Zeile geändert (fremde, unbekannte und unbrauchbare Einträge bleiben)",
             (len(nachher) == len(vorher.split("\n")), [nachher[i - 1] for i in geaendert]), (True, ['"pollen":']))
        p.eq("datenstand Abruf: Merker zu Beginn – „abbruch“, Serie +1, letzter Erfolg bleibt", json.loads(mitten[geaendert[0]].rstrip(",")),
             eintrag(ds, "pollen", versuch="2027-01-13T09:30:00Z", erfolg="2027-01-13T07:24:00Z", ok=False, fehler="abbruch", serie=1))
        p.eq("datenstand Abruf: Ergebnis", ds.eintraege()["pollen"], eintrag(ds, "pollen", versuch="2027-01-13T09:30:00Z", erfolg="2027-01-13T09:30:00Z", ok=True, serie=0, anzahl=3))

    # kaputte, fehlende oder fremd aufgebaute Datei: neu in fester Form, mit dem eigenen Eintrag
    for name, inhalt in (("fehlt", None), ("kaputt", "{halb"), ("leer", ""), ("Liste", "[1]"), ("quellen als Liste", '{"v":1,"quellen":[1]}'),
                         ("Einträge keine Objekte", '{"v":1,"quellen":{"pollen":"x","kino":7}}')):
        with datei(p, inhalt) as ziel:
            with ds.Abruf("ferien", jetzt) as a:
                a.fehler("netz")
            e = ds.aus_text(ziel.read_text(encoding="utf-8"))
            p.eq(f"datenstand Datei {name}: neu in fester Form, eigener Eintrag", (ziel.read_text(encoding="utf-8") == ds.text(ds.eintraege()), sorted(e) == sorted(ds.QUELLEN),
                                                                                  e["ferien"], e["pollen"]),
                 (True, True, eintrag(ds, "ferien", versuch="2027-01-13T09:30:00Z", ok=False, fehler="netz", serie=1), ds.kopf("pollen")))

    # anlegen (Aufruf „anlegen“): fehlende Quellen ergänzt, vorhandene Einträge bleiben
    with datei(p, ds.text({"kino": eintrag(ds, "kino", versuch="2027-01-13T07:24:00Z", ok=False, fehler="leer", serie=4)}).replace("\n", "")) as ziel:
        with p.setze(sys, "argv", ["datenstand.py", "anlegen"]), p.still() as aus:
            r = ds.main()
        p.eq("datenstand anlegen: feste Form, vorhandener Eintrag bleibt", (r, aus.getvalue(), ziel.read_text(encoding="utf-8") == ds.text(ds.eintraege()), ds.eintraege()["kino"]["serie"]),
             (0, f"Datenstand angelegt: {len(ds.QUELLEN)} Quellen\n", True, 4))
        with p.setze(sys, "argv", ["datenstand.py"]), p.setze(ds, "datetime", uhr(jetzt)), p.still() as aus:
            ds.main()
        zeilen = aus.getvalue().splitlines()
        p.eq("datenstand Ausgabe: je Quelle eine Zeile mit Stufe, Text nur, wenn nicht grün", (len(zeilen), zeilen[0], f"{'kino':24} {'rot':6}  Kinopreise: noch kein erfolgreicher Abruf (Quelle liefert keine Daten)" in zeilen),
             (len(ds.QUELLEN), f"{'baeder':24} {'offen':6}  Bäder-Auslastung: noch kein Abruf erfasst", True))


def uhr(fest):
    class Uhr(datetime):
        @classmethod
        def now(cls, tz=None):
            return fest.astimezone(tz) if tz else fest.replace(tzinfo=None)
    return Uhr


def pruefe_abruf(p, ds):
    t0, t1, t2, t3 = (t(f"2027-01-13T0{h}:00:00Z") for h in (6, 7, 8, 9))
    with datei(p) as ziel:
        with ds.Abruf("kino", t0) as a:
            a.ok(anzahl=24, hinweis="x" * 200)
        p.eq("datenstand Abruf: gelungen – Anzahl, Hinweis gekürzt (120 Zeichen)", ds.eintraege()["kino"],
             eintrag(ds, "kino", versuch="2027-01-13T06:00:00Z", erfolg="2027-01-13T06:00:00Z", ok=True, serie=0, anzahl=24, hinweis="x" * 120))
        # Ausnahme ohne Ergebnis: Fehlerart aus der Ausnahme, sie geht weiter
        def scheitert():
            with ds.Abruf("kino", t1):
                raise urllib.error.HTTPError("https://quelle.example/", 503, "x", {}, io.BytesIO(b""))
        p.wirft("datenstand Abruf: Ausnahme geht weiter", scheitert, urllib.error.HTTPError)
        p.eq("datenstand Abruf: Ausnahme -> Fehlerart und Status, letzter Erfolg und keine Anzahl", ds.eintraege()["kino"],
             eintrag(ds, "kino", versuch="2027-01-13T07:00:00Z", erfolg="2027-01-13T06:00:00Z", ok=False, fehler="http", code=503, serie=1))
        # Ergebnis gesetzt, dann Abbruch des Skripts (SystemExit): das Ergebnis gilt
        def abbruch():
            with ds.Abruf("kino", t2) as a:
                a.fehler("leer", hinweis="nur 3 Vorstellungen")
                raise SystemExit("nur 3 Vorstellungen")
        p.wirft("datenstand Abruf: Abbruch nach dem Ergebnis geht weiter", abbruch, SystemExit)
        p.eq("datenstand Abruf: Abbruch nach dem Ergebnis -> Ergebnis zählt, Serie 2", ds.eintraege()["kino"],
             eintrag(ds, "kino", versuch="2027-01-13T08:00:00Z", erfolg="2027-01-13T06:00:00Z", ok=False, fehler="leer", serie=2, hinweis="nur 3 Vorstellungen"))
        p.eq("datenstand Abruf: zweimal unbrauchbar -> rot", ds.stufe(ds.eintraege()["kino"], t2), "rot")
        # verwerfen und „ohne Ergebnis“: der alte Eintrag bleibt Zeichen für Zeichen
        vorher = ziel.read_text(encoding="utf-8")
        with ds.Abruf("kino", t3) as a:
            p.eq("datenstand Abruf: während des Versuchs steht „abbruch“ da", (ds.eintraege()["kino"]["fehler"], ds.eintraege()["kino"]["serie"]), ("abbruch", 3))
            a.verwerfen()
        with ds.Abruf("kino", t3):
            pass
        p.eq("datenstand Abruf: verworfen oder ohne Ergebnis -> alter Eintrag bleibt", ziel.read_text(encoding="utf-8"), vorher)
        with ds.Abruf("bergson", t3) as a:
            a.verwerfen()
        p.eq("datenstand Abruf: verworfen ohne alten Eintrag -> nur der Kopf (noch offen)", (ds.eintraege()["bergson"], ds.stufe(ds.eintraege()["bergson"], t3)), (ds.kopf("bergson"), "offen"))
        with ds.Abruf("kino", t3) as a:
            a.fehler("unbekannt", code=404)
        p.eq("datenstand Abruf: unbekannte Fehlerart -> „intern“, Status nur bei „http“", ds.eintraege()["kino"],
             eintrag(ds, "kino", versuch="2027-01-13T09:00:00Z", erfolg="2027-01-13T06:00:00Z", ok=False, fehler="intern", serie=3))
        with ds.Abruf("kino", t3) as a:
            a.ok()
        p.eq("datenstand Abruf: Erfolg setzt die Serie zurück", (ds.eintraege()["kino"]["serie"], ds.eintraege()["kino"]["erfolg"], "fehler" in ds.eintraege()["kino"]), (0, "2027-01-13T09:00:00Z", False))
        # hart beendet (Zeitlimit des Ablaufs): nach __enter__ kommt kein __exit__ mehr
        a = ds.Abruf("pr", t3)
        a.__enter__()
        p.eq("datenstand Abruf: hart beendet -> „abbruch“ bleibt stehen (wird mit gespeichert)", (ds.eintraege()["pr"]["fehler"], ds.eintraege()["pr"]["ok"], ds.grund(ds.eintraege()["pr"])),
             ("abbruch", False, "Abruf abgebrochen – Zeitlimit?"))
        # Abbruch von außen (Strg+C, Abbrechen des Ablaufs)
        def unterbrochen():
            with ds.Abruf("pr", t3):
                raise KeyboardInterrupt
        p.wirft("datenstand Abruf: Unterbrechung geht weiter", unterbrochen, KeyboardInterrupt)
        p.eq("datenstand Abruf: Unterbrechung -> „abbruch“", ds.eintraege()["pr"]["fehler"], "abbruch")
        # gelungen, danach abgestürzt (Auswertung, Schreiben der Daten): kein Erfolg, sondern „intern“ – die Daten fehlen ja;
        # eine Unterbrechung danach gilt als „abbruch“, ein gewolltes Ende des Skripts (SystemExit) lässt den Erfolg stehen
        for name, fehler, soll in (("Programmfehler", RuntimeError("x"), (False, "intern", None, None)), ("Schreibfehler", OSError("voll"), (False, "intern", None, None)),
                                   ("Unterbrechung", KeyboardInterrupt(), (False, "abbruch", None, None)),
                                   ("Ende des Skripts", SystemExit(0), (True, None, 5, "2027-01-13T09:00:00Z"))):
            def nach_ok():
                with ds.Abruf("ferien", t3) as a:
                    a.ok(anzahl=5)
                    raise fehler
            p.wirft(f"datenstand Abruf: gelungen, dann {name} – die Ausnahme geht weiter", nach_ok, type(fehler))
            e = ds.eintraege()["ferien"]
            p.eq(f"datenstand Abruf: gelungen, dann {name}", (e["ok"], e.get("fehler"), e.get("anzahl"), e.get("erfolg")), soll)
        p.wirft("datenstand Abruf: unbekannte Quelle -> Fehler (Tippfehler fällt auf)", lambda: ds.Abruf("kinoo", t3), KeyError)
        p.eq("datenstand Abruf: Zeit ohne Zone gilt als Weltzeit, Ortszeit wird umgerechnet",
             [ds.zeit(datetime(2027, 1, 13, 9, 0)), ds.zeit(datetime(2027, 7, 1, 9, 0, tzinfo=ds.TZ)), ds.zeitpunkt("gestern"), ds.zeitpunkt(None)],
             ["2027-01-13T09:00:00Z", "2027-07-01T07:00:00Z", None, None])


def pruefe_ablage(p, ds):
    """Ohne QUELLEN_DATEI liegt der Datenstand im Datenordner des Skripts: Testaufrufe mit eigenem Zielordner (BAEDER_OUT,
    PR_OUT, EREIGNISSE_OUT) schreiben dorthin, nicht ins Projekt; ohne Ordner wie bisher data/quellen.json"""
    t0 = t("2027-01-13T09:00:00Z")
    with p.ordner() as d, p.umgebung(QUELLEN_DATEI=None), p.setze(ds, "WURZEL", d / "projekt"):
        with ds.Abruf("kino", t0, d / "ziel") as a:
            a.ok(anzahl=1)
        with ds.Abruf("pollen", t0) as a:
            a.ok(anzahl=2)
        ziel, projekt = ds.aus_text((d / "ziel" / "quellen.json").read_text(encoding="utf-8")), ds.aus_text((d / "projekt" / "data" / "quellen.json").read_text(encoding="utf-8"))
        p.eq("datenstand Ablage: mit Ordner dort, ohne im Projekt (data/quellen.json)", (ziel["kino"].get("anzahl"), "versuch" in ziel["pollen"], projekt["pollen"].get("anzahl"), "versuch" in projekt["kino"]),
             (1, False, 2, False))
    with p.ordner() as d, p.umgebung(QUELLEN_DATEI=str(d / "fest.json")):
        with ds.Abruf("kino", t0, d / "ziel") as a:
            a.ok()
        p.eq("datenstand Ablage: QUELLEN_DATEI geht vor (Prüfläufe)", (sorted(x.name for x in d.iterdir()), ds.eintraege()["kino"]["ok"]), (["fest.json"], True))
        with ds.Abruf("pollen", t0, test=True) as a:
            a.ok(anzahl=3)
        p.eq("datenstand Ablage: Testaufruf mit ausdrücklichem QUELLEN_DATEI trägt dort ein", ds.eintraege()["pollen"].get("anzahl"), 3)
    # Testaufruf (Test- oder Dateimodus eines Skripts) ohne QUELLEN_DATEI: nur in einen eigenen Zielordner, sonst gar nicht –
    # nie in data/quellen.json des Projekts (auch nicht, wenn der Zielordner data/ des Projekts ist)
    with p.ordner() as d, p.umgebung(QUELLEN_DATEI=None), p.setze(ds, "WURZEL", d / "projekt"):
        p.eq("datenstand Ablage (Test): Ziel je Ordner", [ds.datei(o, test=True) for o in (d / "ziel", None, d / "projekt" / "data", d / "projekt" / "x" / ".." / "data", ds.PROJEKT.parent)],
             [d / "ziel" / "quellen.json", None, None, None, None])
        p.eq("datenstand Ablage (Test): ohne test wie bisher", [ds.datei(o) for o in (d / "ziel", None)], [d / "ziel" / "quellen.json", d / "projekt" / "data" / "quellen.json"])
        with ds.Abruf("kino", t0, test=True) as a:
            a.ok(anzahl=1)
        with ds.Abruf("pollen", t0, d / "projekt" / "data", test=True) as a:
            a.fehler("leer")
        with ds.Abruf("ferien", t0, test=True) as a:
            a.verwerfen()
        def scheitert():
            with ds.Abruf("pr", t0, test=True):
                raise ValueError("kaputt")
        p.wirft("datenstand Ablage (Test): Ausnahme geht ohne Eintrag weiter", scheitert, ValueError)
        p.eq("datenstand Ablage (Test): ohne Zielordner nichts geschrieben", sorted(str(x.relative_to(d)) for x in d.rglob("*")), [])
        with ds.Abruf("kino", t0, d / "ziel", test=True) as a:
            a.ok(anzahl=4)
        p.eq("datenstand Ablage (Test): mit eigenem Zielordner dort", (sorted(str(x.relative_to(d)) for x in d.rglob("*")), ds.eintraege(d / "ziel" / "quellen.json")["kino"].get("anzahl")),
             (["ziel", "ziel/quellen.json"], 4))


def pruefe_fehlerart(p, ds):
    def mit_ursache(e, u):
        try:
            try:
                raise u
            except Exception as x:
                raise e from x
        except BaseException as y:
            return y
    hf = lambda c: urllib.error.HTTPError("https://quelle.example/", c, "x", {}, io.BytesIO(b""))
    faelle = [("HTTP 503", hf(503), ("http", 503)), ("HTTP 404", hf(404), ("http", 404)),
              ("Zeitüberschreitung", TimeoutError("timed out"), ("netz", None)), ("Netz in urllib", urllib.error.URLError(TimeoutError()), ("netz", None)),
              ("Verbindung getrennt", ConnectionResetError(), ("netz", None)), ("Gegenstelle schließt", http.client.RemoteDisconnected("x"), ("netz", None)),
              ("halbe Antwort", http.client.IncompleteRead(b""), ("netz", None)), ("Zertifikat", ssl.SSLError("x"), ("netz", None)),
              ("kein JSON", json.JSONDecodeError("x", "", 0), ("format", None)), ("Schlüssel fehlt", KeyError("x"), ("format", None)),
              ("Typ", TypeError("x"), ("format", None)), ("Attribut", AttributeError("x"), ("format", None)), ("Zeichen", UnicodeDecodeError("utf-8", b"", 0, 1, "x"), ("format", None)),
              ("kein Zip", zipfile.BadZipFile("x"), ("format", None)), ("Abbruch des Skripts", SystemExit("zu wenige"), ("format", None)),
              ("Leer", ds.Leer("nichts"), ("leer", None)), ("Datei fehlt", FileNotFoundError("x"), ("leer", None)),
              ("Unterbrechung", KeyboardInterrupt(), ("abbruch", None)), ("Programmfehler", RuntimeError("x"), ("intern", None)), ("Prüflauf", AssertionError("x"), ("intern", None)),
              ("Leer aus HTTP-Fehler", mit_ursache(ds.Leer("keine Bereiche"), hf(500)), ("http", 500)),
              ("Leer aus Netzfehler", mit_ursache(ds.Leer("keine Bereiche"), TimeoutError()), ("netz", None))]
    p.eq("datenstand fehlerart: je Ausnahme", {n: ds.fehlerart(e) for n, e, _ in faelle}, {n: f for n, _, f in faelle})
    p.eq("datenstand Leer ist ein ValueError (bestehende Abfänge greifen weiter)", issubclass(ds.Leer, ValueError), True)


def pruefe_stufen(p, ds):
    e = lambda k, erfolg=None, **f: eintrag(ds, k, **({"versuch": f.pop("versuch", erfolg or "2027-01-13T09:00:00Z")}), **({"erfolg": erfolg} if erfolg else {}), **f)
    jetzt = t("2027-01-13T12:00:00Z")                                     # 13 Uhr in München
    vor = lambda m: (jetzt - timedelta(minutes=m)).strftime("%Y-%m-%dT%H:%M:%SZ")
    # Grenzen: Tagesgrenze g -> bis g grün, bis 2g gelb, darüber rot
    for k, g in (("pollen", 1440), ("baeder", 60), ("pr", 60), ("baeder-seiten", 720), ("ferien", 10080), ("s4-soll", 21600)):
        p.eq(f"datenstand stufe {k}: Grenze {g} min", [ds.stufe(e(k, vor(m), ok=True, serie=0), jetzt) for m in (0, g, g + 1, 2 * g, 2 * g + 1)],
             ["gruen", "gruen", "gelb", "gelb", "rot"])
    p.eq("datenstand stufe: offen, nie erfolgreich, Erfolg aus der Zukunft", [ds.stufe(ds.kopf("kino"), jetzt), ds.stufe(e("kino", None, ok=False, fehler="netz", serie=1), jetzt),
                                                                               ds.stufe(e("kino", "2027-01-13T13:00:00Z", ok=True, serie=0), jetzt)], ["offen", "rot", "gruen"])
    p.eq("datenstand stufe: frische Daten – ein Fehler grün; unbrauchbar zweimal rot, Netz nie allein",
         [ds.stufe(e("kino", vor(30), ok=False, fehler=f, serie=s), jetzt) for f, s in (("format", 1), ("format", 2), ("leer", 2), ("leer", 7), ("netz", 9), ("http", 9), ("zu_alt", 3), ("abbruch", 5))],
         ["gruen", "rot", "rot", "rot", "gruen", "gruen", "gruen", "gruen"])
    p.eq("datenstand stufe: Serie nach Erfolg zählt nicht (ok)", ds.stufe(e("kino", vor(30), ok=True, fehler="format", serie=5), jetzt), "gruen")
    # Nacht (Ortszeit München): Bäder 23–8 Uhr 600 min, P+R 0–7 Uhr 480 min
    b = e("baeder", "2027-01-12T22:08:00Z", ok=True, serie=0)            # letzter Wert 23:08 Uhr
    p.eq("datenstand stufe Bäder: nachts lange Grenze, ab 8 Uhr wieder 60 min", [ds.stufe(b, t(x)) for x in ("2027-01-13T06:30:00Z", "2027-01-13T06:59:00Z", "2027-01-13T07:05:00Z")],
         ["gruen", "gruen", "rot"])
    r = e("pr", "2027-01-12T21:30:00Z", ok=True, serie=0)                 # letzter Wert 22:30 Uhr
    p.eq("datenstand stufe P+R: 23:59 Uhr noch Tag, 0–7 Uhr Nacht (480 min), 7:05 Uhr wieder Tag",
         [ds.stufe(r, t(x)) for x in ("2027-01-12T22:59:00Z", "2027-01-13T05:30:00Z", "2027-01-13T05:31:00Z", "2027-01-13T06:05:00Z")], ["gelb", "gruen", "gelb", "rot"])
    r = e("pr", "2027-01-12T22:45:00Z", ok=True, serie=0)                 # Beispiel des Vertrags: letzter Wert 23:45 Uhr
    p.eq("datenstand stufe P+R: Beispiel des Vertrags", [ds.stufe(r, t(x)) for x in ("2027-01-13T05:30:00Z", "2027-01-13T06:05:00Z")], ["gruen", "rot"])
    # zweimal leer kurz vor der Nacht (letzter Wert 22:23 Uhr, 22:38 und 22:53 Uhr leer, nachts zählt die Zählung nicht als
    # Versuch): bis 23 Uhr rot, im Nachtfenster gilt nur das Alter (keine rote Nacht), ab 8 Uhr ohne neuen Wert wieder rot
    b = e("baeder", "2027-01-12T21:23:00Z", ok=False, fehler="leer", serie=2, versuch="2027-01-12T21:53:00Z")
    p.eq("datenstand stufe Bäder: zweimal leer vor der Nacht – im Nachtfenster nur nach dem Alter",
         [ds.stufe(b, t(x)) for x in ("2027-01-12T21:55:00Z", "2027-01-12T22:00:00Z", "2027-01-12T22:30:00Z", "2027-01-13T02:00:00Z", "2027-01-13T05:45:00Z", "2027-01-13T07:00:00Z")],
         ["rot", "gruen", "gruen", "gruen", "gruen", "rot"])
    p.eq("datenstand stufe Bäder: nachts ohne Erfolg seit über 600 min – gelb (Meldung mit Grund)",
         (ds.stufe({**b, "erfolg": "2027-01-12T16:00:00Z"}, t("2027-01-13T02:30:00Z")), ds.meldung({**b, "erfolg": "2027-01-12T16:00:00Z"}, t("2027-01-13T02:30:00Z"))),
         ("gelb", "Bäder-Auslastung: seit 10 h nicht aktuell (Quelle liefert keine Daten)"))
    p.eq("datenstand stufe P+R: Format zweimal geändert – nachts (0–7 Uhr) nur nach dem Alter",
         [ds.stufe(e("pr", "2027-01-12T22:30:00Z", ok=False, fehler="format", serie=3), t(x)) for x in ("2027-01-12T22:59:00Z", "2027-01-12T23:00:00Z", "2027-01-13T06:00:00Z")],
         ["rot", "gruen", "rot"])
    p.eq("datenstand Nachtfenster: Stunden in Ortszeit (Winter und Sommer)", [ds.nacht(k, t(x)) for k, x in (
        ("baeder", "2027-01-13T21:59:00Z"), ("baeder", "2027-01-13T22:00:00Z"), ("baeder", "2027-01-13T06:59:00Z"), ("baeder", "2027-01-13T07:00:00Z"),
        ("baeder", "2027-07-01T20:59:00Z"), ("baeder", "2027-07-01T21:00:00Z"), ("baeder", "2027-07-01T05:59:00Z"), ("baeder", "2027-07-01T06:00:00Z"),
        ("pr", "2027-01-12T22:59:00Z"), ("pr", "2027-01-12T23:00:00Z"), ("pr", "2027-01-13T05:59:00Z"), ("pr", "2027-01-13T06:00:00Z"), ("kino", "2027-01-13T02:00:00Z"))],
         [False, True, True, False, False, True, True, False, False, True, True, False, False])
    p.eq("datenstand Nachtfenster: über die Zeitumstellung (28.3.2027, 2 -> 3 Uhr)", [ds.nacht("pr", t(x)) for x in ("2027-03-28T00:59:00Z", "2027-03-28T04:59:00Z", "2027-03-28T05:00:00Z")],
         [True, True, False])
    # unbrauchbare Einträge
    schief = [None, "x", {}, {"name": "", "grenze": {"tag": 5}}, {"name": "A"}, {"name": "A", "grenze": {"tag": 0}}, {"name": "A", "grenze": {"tag": True}},
              {"name": "A", "grenze": {"tag": 5, "nacht": 9}}, {"name": "A", "grenze": {"tag": 5, "nacht": 9, "nacht_ab": 25, "nacht_bis": 1}}, {"name": 7, "grenze": {"tag": 5}}]
    p.eq("datenstand stufe: unbrauchbare Einträge -> None", [ds.stufe(x, jetzt) for x in schief], [None] * len(schief))
    p.eq("datenstand stufe: Zeiten in anderer Form zählen nicht", ds.stufe({"name": "A", "grenze": {"tag": 5}, "versuch": "2027-01-13 09:00", "erfolg": 1_800_000_000}, jetzt), "offen")
    p.eq("datenstand stufe: Zeiten nur zweistellig und gültig", [ds.zeitpunkt(x) for x in ("2027-1-13T9:00:00Z", "2027-01-13T09:00:00+00:00", "2027-02-30T09:00:00Z", "2027-01-13T24:00:00Z", " 2027-01-13T09:00:00Z")]
         + [ds.zeit(ds.zeitpunkt("2027-01-13T09:00:00Z"))], [None] * 5 + ["2027-01-13T09:00:00Z"])
    # Texte
    p.eq("datenstand dauer", [ds.dauer(m) for m in (0, 0.4, 1, 59.9, 60, 119, 2879, 2880, 4320, 20160)],
         ["1 min", "1 min", "1 min", "59 min", "1 h", "1 h", "47 h", "2 Tagen", "3 Tagen", "14 Tagen"])
    p.eq("datenstand grund", [ds.grund(x) for x in ({"ok": True}, {}, {"ok": False, "fehler": "http", "code": 503}, {"ok": False, "fehler": "http"}, {"ok": False, "fehler": "http", "code": True},
                                                    {"ok": False, "fehler": "neu"}, {"ok": False}, {"ok": False, "fehler": "zu_alt"})],
         ["", "", "Quelle meldet Fehler (HTTP 503)", "Quelle meldet Fehler", "Quelle meldet Fehler", "Abruf gescheitert", "Abruf gescheitert", "Quelle liefert nur veraltete Daten"])
    # wie JavaScript (Number.isInteger): „60.0“ ist eine ganze Zahl – eine von Hand bearbeitete Datei ergibt auf der Seite
    # und im Selbsttest dieselbe Stufe; HTTP-Status nur von 100 bis 599 (sehr große Zahlen schriebe JavaScript als „1e+21“)
    roh = ('{"v":1,"quellen":{"kino":{"name":"Kinopreise","grenze":{"tag":60.0,"nacht":600.0,"nacht_ab":23.0,"nacht_bis":8.0},'
           '"versuch":"2027-01-13T11:30:00Z","erfolg":"2027-01-13T11:30:00Z","ok":false,"fehler":"format","serie":2.0}}}')
    k = ds.aus_text(roh)["kino"]
    p.eq("datenstand: 60.0 und 2.0 zählen als ganze Zahlen (wie die Seite)", (ds.gueltig(k), ds.stufe(k, jetzt), ds.meldung(k, jetzt)), (True, "rot", "Kinopreise: Format der Quelle geändert?"))
    p.eq("datenstand: 60.5 bleibt unbrauchbar", ds.stufe({**k, "grenze": {"tag": 60.5}}, jetzt), None)
    p.eq("datenstand grund: Status 503.0 wie 503, außerhalb 100–599 ohne Status", [ds.grund({"ok": False, "fehler": "http", "code": c}) for c in (503.0, 99, 600, 10 ** 21, 1e21, 503.5)],
         ["Quelle meldet Fehler (HTTP 503)"] + ["Quelle meldet Fehler"] * 5)
    p.eq("datenstand aus_text: NaN und Infinity sind kein JSON (die Seite liest so eine Datei nicht)",
         [ds.aus_text(x) for x in ('{"quellen":{"a":NaN}}', '{"quellen":{"a":{"serie":Infinity}}}', '{"quellen":{"a":-Infinity}}')], [None] * 3)
    p.eq("datenstand meldung: alle Formen", [ds.meldung(x, jetzt) for x in (
        ds.kopf("s4-soll"), e("kino", None, ok=False, fehler="netz", serie=2), e("kino", None, ok=False, fehler="abbruch", serie=1, versuch=vor(5)),
        e("pollen", vor(1500), ok=False, fehler="leer", serie=1), e("pollen", vor(1500), ok=True, serie=0), e("ferien", vor(3 * 10080), ok=True, serie=0),
        e("ereignisse-olympiapark", vor(60), ok=False, fehler="format", serie=2))], [
        "S4-Sollfahrplan: noch kein Abruf erfasst", "Kinopreise: noch kein erfolgreicher Abruf (Quelle nicht erreichbar)",
        "Kinopreise: noch kein erfolgreicher Abruf (Abruf abgebrochen – Zeitlimit?)", "Pollenflug: seit 25 h nicht aktuell (Quelle liefert keine Daten)",
        "Pollenflug: seit 25 h nicht aktuell", "Schulferien: seit 21 Tagen nicht aktuell", "Olympiapark-Veranstaltungen: Format der Quelle geändert?"])


def pruefe_vorlage(p, ds):
    """Vorlage für Seite und Selbsttest: feste Form, Köpfe wie im Skript, jede Stufe einmal vertreten – mit den Erwartungen
    des Vertrags (Zeitpunkt 13.1.2027, 10:30 Uhr in München)"""
    roh = VORLAGE.read_text(encoding="utf-8")
    alle = ds.aus_text(roh)
    jetzt = t("2027-01-13T09:30:00Z")
    p.eq("datenstand Vorlage: feste Form (wie das Skript schreibt)", roh == ds.text(alle), True)
    p.eq("datenstand Vorlage: genau die bekannten Quellen, Köpfe wie im Skript", ({k: {f: e[f] for f in ("name", "reiter", "grenze")} for k, e in alle.items()},
                                                                                 {k: ds.kopf(k) for k in ds.QUELLEN}), ({k: ds.kopf(k) for k in ds.QUELLEN},) * 2)
    p.eq("datenstand Vorlage: nur bekannte Felder", sorted({f for e in alle.values() for f in e} - FELDER), [])
    p.eq("datenstand Vorlage: Stufen", {k: ds.stufe(e, jetzt) for k, e in alle.items() if ds.stufe(e, jetzt) != "gruen"},
         {"ereignisse-eishockey": "gelb", "ereignisse-olympiapark": "rot", "pollen": "gelb", "pr": "rot", "s4-soll": "offen"})
    p.eq("datenstand Vorlage: Meldungen in Reihenfolge (rot, gelb, offen)", ds.bewerten(alle, jetzt), [
        ("ereignisse-olympiapark", "rot", "Olympiapark-Veranstaltungen: Format der Quelle geändert?"),
        ("pr", "rot", "P+R-Auslastung: seit 2 h nicht aktuell (Quelle nicht erreichbar)"),
        ("ereignisse-eishockey", "gelb", "Eishockeyspiele: seit 27 h nicht aktuell (Quelle nicht erreichbar)"),
        ("pollen", "gelb", "Pollenflug: seit 27 h nicht aktuell (Quelle liefert keine Daten)"),
        ("s4-soll", "offen", "S4-Sollfahrplan: noch kein Abruf erfasst")])
    p.eq("datenstand Vorlage: grün trotz gescheitertem letztem Versuch (Kinopreise)", (ds.stufe(alle["kino"], jetzt), ds.grund(alle["kino"])), ("gruen", "Quelle meldet Fehler (HTTP 503)"))
    # Datei im Projekt: feste Form, bekannte Quellen und Felder, nichts Privates
    echt = (WURZEL / "data" / "quellen.json").read_text(encoding="utf-8")
    ea = ds.aus_text(echt)
    p.eq("datenstand data/quellen.json: feste Form, alle Quellen, nur bekannte Felder", (echt == ds.text(ea), set(ds.QUELLEN) <= set(ea), sorted({f for e in ea.values() for f in e} - FELDER)),
         (True, True, []))
    p.eq("datenstand: Vorlage und Datei ohne Adressen", [x for x in (roh, echt) if re.search(r"://|@|www\.", x)], [])


def pruefe_quellen(p, ds):
    """jede Quelle der Liste wird von einem Skript eingetragen, kein Skript trägt eine unbekannte ein; Anzeigenamen eindeutig"""
    skripte = WURZEL / "scripts"
    benutzt = set()
    for f in skripte.glob("fetch_*.py"):
        benutzt |= set(re.findall(r'datenstand\.Abruf\("([\w-]+)",', f.read_text(encoding="utf-8")))
    # fetch_programm.py: Schlüssel in der Liste der Quellen (Name, Schlüssel, Abruf, bisher)
    benutzt |= set(re.findall(r'\("\w+", "([\w-]+)", (?:lambda|fetch_)', (skripte / "fetch_programm.py").read_text(encoding="utf-8")))
    ev = p.modul("fetch_ereignisse")
    benutzt |= {"ereignisse-" + q[0] for q in ev.QUELLEN}
    p.eq("datenstand: jede Quelle hat ein Skript, jedes Skript eine bekannte Quelle", sorted(benutzt ^ set(ds.QUELLEN)), [])
    p.eq("datenstand: Anzeigenamen eindeutig, Reiter bekannt", (len({v[0] for v in ds.QUELLEN.values()}), {v[1] for v in ds.QUELLEN.values()} - {None, "baeder", "pr", "freizeit", "wetter", "s4"}),
         (len(ds.QUELLEN), set()))
    p.eq("datenstand: Grenzen gültig", [k for k in ds.QUELLEN if not ds.gueltig(ds.kopf(k))], [])


def pruefe_selbsttest(p, ds):
    """Prüfpunkt des Selbsttests: frisch, gelb, rot, fehlende und unlesbare Datei; Projekt (raw) vor der Seite"""
    st = p.modul("selbsttest")
    jetzt = t("2027-01-11T10:00:00Z")
    seite, roh_url = "https://beispiel.github.io/radar/", r"^https://raw\.githubusercontent\.com/Beispiel/radar/main/data/quellen\.json$"
    seite_url = r"^https://beispiel\.github\.io/radar/data/quellen\.json$"
    frisch = {k: eintrag(ds, k, versuch="2027-01-11T09:45:00Z", erfolg="2027-01-11T09:45:00Z", ok=True, serie=0) for k in ds.QUELLEN}
    gelb = {**frisch, "kino": {**frisch["kino"], "erfolg": "2027-01-10T08:00:00Z", "ok": False, "fehler": "netz", "serie": 4}}
    rot = {**gelb, "ereignisse-fussball": {**frisch["ereignisse-fussball"], "ok": False, "fehler": "format", "serie": 2}, "s4-soll": ds.kopf("s4-soll")}

    def lauf(regeln, repo="Beispiel/radar"):
        t_ = st.Test()
        with p.netz(regeln) as abrufe:
            st.datenstand_pruefen(t_, seite, repo, jetzt)
        return [(x["k"], x["ok"], x["text"]) for x in t_.punkte], [a["url"] for a in abrufe]

    punkte, urls = lauf([(roh_url, ds.text(frisch))])
    p.eq("selbsttest Datenstand: frisch -> ein grüner Punkt, nur das Projekt gefragt", (punkte, len(urls)), ([("datenstand", True, "Datenquellen aktuell")], 1))
    p.eq("selbsttest Datenstand: gelb -> Punkt der Quelle", lauf([(roh_url, ds.text(gelb))])[0], [("daten-kino", False, "Kinopreise: seit 26 h nicht aktuell (Quelle nicht erreichbar)")])
    p.eq("selbsttest Datenstand: rot, gelb, offen -> je ein Punkt, rot zuerst", lauf([(roh_url, ds.text(rot))])[0], [
        ("daten-ereignisse-fussball", False, "Fußballspiele: Format der Quelle geändert?"), ("daten-kino", False, "Kinopreise: seit 26 h nicht aktuell (Quelle nicht erreichbar)"),
        ("daten-s4-soll", False, "S4-Sollfahrplan: noch kein Abruf erfasst")])
    fehlt = [("datenstand", False, "Datenstand der Quellen fehlt oder ist nicht lesbar")]
    for name, a, b in (("fehlt", (404, ""), (404, "")), ("nicht erreichbar", TimeoutError("x"), TimeoutError("x")), ("unlesbar", "kaputt", "{halb"),
                       ("ohne Quellen", '{"v":1,"quellen":{}}', '{"v":1}'), ("nur Unbrauchbares", json.dumps({"quellen": {"x": {"name": ""}}}), "[]"),
                       # brauchbare Einträge, aber nur unter ungültigen Schlüsseln: die Seite übergeht sie und hat keine Fassung – hier ebenso
                       ("nur ungültige Schlüssel", json.dumps({"quellen": {"Bad Key": frisch["kino"]}}), json.dumps({"quellen": {"x" * 41: frisch["kino"], "Ä": frisch["pr"]}}))):
        punkte, urls = lauf([(roh_url, a), (seite_url, b)])
        p.eq(f"selbsttest Datenstand: {name} (Projekt und Seite) -> ein roter Punkt", (punkte, len(urls)), (fehlt, 2))
    punkte, urls = lauf([(roh_url, (500, "")), (seite_url, ds.text(gelb))])
    p.eq("selbsttest Datenstand: Projekt gestört -> veröffentlichte Fassung", punkte, [("daten-kino", False, "Kinopreise: seit 26 h nicht aktuell (Quelle nicht erreichbar)")])
    punkte, urls = lauf([(seite_url, ds.text(frisch))], repo="")
    p.eq("selbsttest Datenstand: ohne Projektnamen nur die Seite", (punkte, [u.split("/")[2] for u in urls]), ([("datenstand", True, "Datenquellen aktuell")], ["beispiel.github.io"]))
    seltsam = {**frisch, "Böse Quelle!": {**frisch["kino"], "erfolg": None, "ok": False}}
    p.eq("selbsttest Datenstand: nur Schlüssel aus Kleinbuchstaben, Ziffern und „-“ werden Punkte", lauf([(roh_url, ds.text(seltsam))])[0], [("datenstand", True, "Datenquellen aktuell")])


def git(ordner, *befehl, umgebung=None):
    r = subprocess.run(["git", *befehl], cwd=ordner, capture_output=True, text=True, env=umgebung)
    if r.returncode:
        raise RuntimeError(f"git {' '.join(befehl)}: {r.stderr.strip()[:200]}")
    return r.stdout


def pruefe_zusammenfuehren(p, ds):
    """Vollauf und Zählauftrag schreiben gleichzeitig: Wegwerf-Projekt (Ursprung + zwei Arbeitskopien), gespeichert wie in den
    Abläufen mit werkzeug/git-speichern.sh (pull --rebase -X theirs). Beide Reihenfolgen; Einträge verschiedener Quellen gehen
    nie verloren, dieselbe Quelle nimmt den später speichernden; der Zählauftrag baut auf dem neuesten Eintrag auf (FETCH_HEAD).
    Gegenprobe: in kompakter Form (Einträge direkt untereinander) ginge ein Eintrag verloren."""
    if not shutil.which("git"):
        p.eq("datenstand git: git vorhanden", False, True)
        return
    skript = WURZEL / "werkzeug" / "git-speichern.sh"
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", GIT_TERMINAL_PROMPT="0", GIT_AUTHOR_NAME="pruefung", GIT_AUTHOR_EMAIL="pruefung@example.invalid",
               GIT_COMMITTER_NAME="pruefung", GIT_COMMITTER_EMAIL="pruefung@example.invalid")
    t0 = t("2027-01-13T09:00:00Z")
    start = {k: eintrag(ds, k, versuch="2027-01-13T07:00:00Z", erfolg="2027-01-13T07:00:00Z", ok=True, serie=0) for k in ds.QUELLEN}
    start["baeder"] = {**start["baeder"], "ok": False, "fehler": "netz", "serie": 1, "versuch": "2027-01-13T08:45:00Z"}

    def projekt(d, form):
        git(d, "init", "-q", "--bare", "-b", "main", "ursprung.git", umgebung=env)
        git(d, "clone", "-q", "ursprung.git", "anlage", umgebung=env)
        (d / "anlage" / "data").mkdir()
        (d / "anlage" / "data" / "quellen.json").write_text(form(start), encoding="utf-8")
        git(d / "anlage", "add", "data/quellen.json", umgebung=env)
        git(d / "anlage", "commit", "-q", "-m", "Anfang", umgebung=env)
        git(d / "anlage", "push", "-q", "origin", "HEAD:main", umgebung=env)
        for k in ("vollauf", "zaehlen"):
            git(d, "clone", "-q", "-b", "main", "ursprung.git", k, umgebung=env)

    def eintragen(kopie, form, jetzt, ergebnisse):
        """wie die Skripte: je Quelle ein Abruf in der Arbeitskopie; in kompakter Form schreibt ein Ersatz die Datei"""
        ziel = kopie / "data" / "quellen.json"
        with p.umgebung(QUELLEN_DATEI=str(ziel)), p.setze(ds, "text", form):
            for k, erg in ergebnisse.items():
                with ds.Abruf(k, jetzt) as a:
                    a.ok(anzahl=1) if erg == "ok" else a.fehler(erg)

    def speichern(kopie, text):
        r = subprocess.run(["bash", str(skript), text], cwd=kopie, capture_output=True, text=True, env=env)
        return r.returncode, r.stdout.strip().splitlines()[-1:] if r.stdout.strip() else []

    def ergebnis(d):
        git(d / "anlage", "pull", "-q", "origin", "main", umgebung=env)
        return ds.aus_text((d / "anlage" / "data" / "quellen.json").read_text(encoding="utf-8")), (d / "anlage" / "data" / "quellen.json").read_text(encoding="utf-8")

    # 1) Zählauftrag speichert zuerst, dann der Vollauf (dessen Kopie ist älter)
    with p.ordner() as d:
        projekt(d, ds.text)
        eintragen(d / "vollauf", ds.text, t0, {"kino": "ok", "pollen": "leer", "baeder": "ok"})
        git(d / "zaehlen", "fetch", "-q", "origin", "main", umgebung=env)
        git(d / "zaehlen", "checkout", "FETCH_HEAD", "--", "data/quellen.json", umgebung=env)
        eintragen(d / "zaehlen", ds.text, t0 + timedelta(minutes=1), {"baeder": "netz", "pr": "ok"})
        for kopie in ("zaehlen", "vollauf"):
            git(d / kopie, "add", "data/quellen.json", umgebung=env)
        z, v = speichern(d / "zaehlen", "Auslastung gezählt"), speichern(d / "vollauf", "Daten aktualisiert")
        alle, roh = ergebnis(d)
        p.eq("datenstand git (Zählauftrag zuerst): beide gespeichert", (z, v), ((0, ["gespeichert"]), (0, ["gespeichert"])))
        p.eq("datenstand git (Zählauftrag zuerst): alle Einträge da, Datei in fester Form", (roh == ds.text(alle), {k: (alle[k]["ok"], alle[k].get("fehler")) for k in ("kino", "pollen", "pr", "baeder")}),
             (True, {"kino": (True, None), "pollen": (False, "leer"), "pr": (True, None), "baeder": (True, None)}))
        p.eq("datenstand git (Zählauftrag zuerst): Bäder aus beiden Aufträgen -> der später speichernde (Vollauf)", alle["baeder"]["versuch"], "2027-01-13T09:00:00Z")

    # 2) Vollauf speichert zuerst; der Zählauftrag holt den Datenstand danach von FETCH_HEAD (wie im Ablauf) und baut darauf auf
    for name, holen in (("mit FETCH_HEAD", True), ("ohne FETCH_HEAD", False)):
        with p.ordner() as d:
            projekt(d, ds.text)
            eintragen(d / "vollauf", ds.text, t0, {"kino": "ok", "pollen": "leer", "baeder": "netz"})
            git(d / "vollauf", "add", "data/quellen.json", umgebung=env)
            v = speichern(d / "vollauf", "Daten aktualisiert")
            if holen:
                git(d / "zaehlen", "fetch", "-q", "origin", "main", umgebung=env)
                git(d / "zaehlen", "checkout", "FETCH_HEAD", "--", "data/quellen.json", umgebung=env)
            eintragen(d / "zaehlen", ds.text, t0 + timedelta(minutes=1), {"baeder": "netz", "pr": "ok"})
            git(d / "zaehlen", "add", "data/quellen.json", umgebung=env)
            z = speichern(d / "zaehlen", "Auslastung gezählt")
            alle, roh = ergebnis(d)
            p.eq(f"datenstand git (Vollauf zuerst, {name}): alle Einträge da, Datei in fester Form",
                 (v, z, roh == ds.text(alle), {k: (alle[k]["ok"], alle[k].get("fehler")) for k in ("kino", "pollen", "pr")}),
                 ((0, ["gespeichert"]), (0, ["gespeichert"]), True, {"kino": (True, None), "pollen": (False, "leer"), "pr": (True, None)}))
            # die Serie der Bäder: 1 am Anfang, +1 im Vollauf, +1 im Zählauftrag – nur mit FETCH_HEAD zählt der Zählauftrag weiter
            p.eq(f"datenstand git (Vollauf zuerst, {name}): Serie der Bäder", alle["baeder"]["serie"], 3 if holen else 2)

    # Gegenprobe: kompakte Form (je Eintrag eine Zeile, direkt untereinander) – benachbarte Änderungen gelten git als Konflikt,
    # „-X theirs“ nimmt dann den ganzen Block des Vollaufs, und der Eintrag des Zählauftrags (P+R neben Pollen) geht verloren
    def kompakt(alle):
        alle = {**{k: ds.kopf(k) for k in ds.QUELLEN}, **alle}
        return '{"v":1,"quellen":{\n' + ",\n".join(json.dumps(k) + ":" + json.dumps(alle[k], ensure_ascii=False, separators=(",", ":")) for k in sorted(alle)) + "\n}}\n"
    with p.ordner() as d:
        projekt(d, kompakt)
        eintragen(d / "vollauf", kompakt, t0, {"pollen": "leer"})
        eintragen(d / "zaehlen", kompakt, t0 + timedelta(minutes=1), {"pr": "netz"})
        for kopie in ("zaehlen", "vollauf"):
            git(d / kopie, "add", "data/quellen.json", umgebung=env)
        speichern(d / "zaehlen", "Auslastung gezählt")
        speichern(d / "vollauf", "Daten aktualisiert")
        alle, _ = ergebnis(d)
        p.eq("datenstand git Gegenprobe: kompakte Form verliert den Eintrag des Zählauftrags", (alle["pollen"].get("fehler"), alle["pr"].get("fehler")), ("leer", None))


def lauf(p):
    ds = p.modul("datenstand")
    for teil in (pruefe_datei, pruefe_abruf, pruefe_ablage, pruefe_fehlerart, pruefe_stufen, pruefe_vorlage, pruefe_quellen, pruefe_selbsttest, pruefe_zusammenfuehren):
        try:
            teil(p, ds)
        except Exception:
            import traceback
            p.eq(f"{teil.__name__}: abgebrochen\n{traceback.format_exc()}", "abgebrochen", "durchgelaufen")
