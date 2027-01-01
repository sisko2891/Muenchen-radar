"""Prüfteil „öffentlich“: die Abgleich-Skripte für öffentliche Quellen und der Selbsttest – ohne Netz.

Geprüft werden fetch_baeder, fetch_programm, fetch_kino, fetch_germering, fetch_soll, fetch_pollen, fetch_ferien, fetch_pr,
fetch_ereignisse und selbsttest: jede Lese- und Auswertefunktion mit üblichen und schiefen Eingaben (leer, anderer Aufbau, Unsinn, fehlende
Felder, Umlaute, Jahreswechsel, Sommer-/Winterzeit, Doppelte, Reihenfolge, Obergrenzen) und main() von Anfang bis Ende
gegen nachgestellte Quellen – auch wenn eine Quelle ausfällt.

Alle Daten sind erfunden (Namen, Nummern, Zeiten, Preise, Adressen); nachgebaut ist nur der Aufbau, den die Skripte
erwarten. Geschrieben wird ausschließlich in Wegwerf-Ordner, die Uhr steht in jeder Prüfung fest (unabhängig von Datum,
Wochentag und Zeitzone des Rechners).
"""
import contextlib
import csv
import email.message
import hashlib
import http.client
import io
import json
import math
import re
import shutil
import subprocess
import sys
import traceback
import types
import urllib.error
import urllib.parse
import urllib.request
import urllib.response
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

UTC = timezone.utc
BERLIN = ZoneInfo("Europe/Berlin")


# ---------- Hilfen
def uhr(fest):
    """Ersatz für „datetime“ in einem Skript: now() steht auf „fest“ (mit Zeitzone), alles andere bleibt"""
    class Uhr(datetime):
        @classmethod
        def now(cls, tz=None):
            return fest.astimezone(tz) if tz else fest.astimezone(UTC).replace(tzinfo=None)
    return Uhr


def kalender(heute):
    """Ersatz für „date“ in einem Skript: today() steht auf „heute“"""
    class Tag(date):
        @classmethod
        def today(cls):
            return heute
    return Tag


def lies(datei):
    return json.loads(datei.read_text(encoding="utf-8"))


def iso(t):
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def ms(t):
    return int(t.timestamp() * 1000)


@contextlib.contextmanager
def netz(p, regeln):
    """wie p.netz – meldet zusätzlich jeden Abruf, für den es keine Regel gab (die Skripte fangen den Fehler des
    Prüflaufs sonst wie eine gestörte Quelle ab, und die Prüfung liefe an der Sache vorbei)"""
    with p.netz(regeln) as abrufe:
        yield abrufe
    fremd = [a["url"] for a in abrufe if not any(re.search(m, a["url"]) for m, _ in regeln)]
    if fremd:
        p.eq("Abruf ohne Regel", fremd, [])


def starte(p, fn, *a):
    """ruft fn auf und fängt die Ausgaben ab -> (Ausgabe, Rückgabe oder der Abbruch als Ausnahme)"""
    with p.still() as aus:
        try:
            r = fn(*a)
        except (Exception, SystemExit) as e:
            r = e
    return aus.getvalue(), r


def datenstand_eintrag(k):
    """ganzer Eintrag der Quelle k im Datenstand dieses Prüflaufs (Wegwerf-Datei aus QUELLEN_DATEI, gesetzt von
    scripts/pruefen.py) – {} ohne Eintrag"""
    import datenstand
    return datenstand.eintraege().get(k) or {}


def ds_stand(k):
    """-> (ok, Fehlerart, HTTP-Status, Versuch, Anzahl) der Quelle k im Datenstand dieses Prüflaufs"""
    e = datenstand_eintrag(k)
    return e.get("ok"), e.get("fehler"), e.get("code"), e.get("versuch"), e.get("anzahl")


@contextlib.contextmanager
def wie_von_hand(p, d):
    """Testaufruf wie von Hand: ohne QUELLEN_DATEI; „das Projekt“ ist dabei ein Wegwerf-Ordner d/projekt (schriebe ein Skript
    doch dorthin, fiele es auf, ohne die echte data/quellen.json anzufassen)"""
    import datenstand
    with p.umgebung(QUELLEN_DATEI=None), p.setze(datenstand, "WURZEL", d / "projekt"):
        yield


def ds_in(ordner, k):
    """-> (ok, Versuch) der Quelle k im Datenstand ordner/quellen.json"""
    import datenstand
    e = datenstand.eintraege(Path(ordner) / "quellen.json").get(k) or {}
    return e.get("ok"), e.get("versuch")


def std(werte):
    """{Stunde: Wert} -> Liste der Stunden 6 … 23 (Bäder)"""
    return [werte.get(h) for h in range(6, 24)]


# ---------- fetch_baeder.py
def zaehl_antwort(*bereiche):
    """Antwort der Zählung: je Bereich (Nr., Besucher, Plätze[, Name])"""
    return {"return_code": "success", "data": [{"area_list": [
        {"area_id": b[0], "customer_amount": b[1], "customer_amount_max": b[2], "area_name": b[3] if len(b) > 3 else f"Bereich {b[0]}"}
        for b in bereiche]}]}


def bad_seite(name, bereiche=(), zeiten="", mitte="", liste=()):
    """Bad-Seite im erwarteten Aufbau: Überschrift, Auslastungsanzeigen, Kasten mit Uhr-Symbol, freier Teil, Angebotsliste"""
    anzeigen = "".join(f'<bath-capacity-item area-id="{nr}" icon-name="{art}" bath-name="{wie}" endpoint-url="/zaehlung"></bath-capacity-item>'
                       for nr, art, wie in bereiche)
    kasten = f'<ul class="infos"><li><svg-icon icon-name="careerTime"></svg-icon><div class="text-wrapper">{zeiten}</div></li></ul>' if zeiten else ""
    return (f'<html><head><title>Bad</title><style>h1 {{ color: red }}</style></head><body><h1 class="hl">{name}</h1>{anzeigen}{kasten}'
            f'{mitte}<ul class="angebot">{"".join(f"<li>{x}</li>" for x in liste)}</ul></body></html>')


def hinweis_kasten(inhalt, kopf="Hinweis", ueberschrift=""):
    return f'<div class="module module--box">{ueberschrift}<span class="header-box--headline hl--3">{kopf}</span><section class="box">{inhalt}</section></div>'


def pruefe_baeder(p):
    b = p.modul("fetch_baeder")
    pausen = []
    zeit_ersatz = types.SimpleNamespace(time=lambda: 1_800_000_030.0, sleep=pausen.append)     # Minute 30000000 seit 1970
    alle_tage = list(range(7))

    # die Liste der Bäder: Kennung (letzter Teil des Pfads) muss eindeutig sein, sonst überschriebe ein Bad das andere
    p.eq("baeder SEITEN: Kennungen eindeutig", len({s.rsplit("/", 1)[-1] for s in b.SEITEN}), len(b.SEITEN))
    p.wahr("baeder Vorgaben: Abstand < Lücke, Stunden 6–23", 0 < b.ABSTAND < b.NAH < b.LUECKE and (b.H0, b.H1) == (6, 23))

    # Uhr
    with p.umgebung(BAEDER_JETZT="2027-07-01T12:34"):
        p.eq("baeder jetzt: Vorgabe gilt als Ortszeit (Sommer)", b.jetzt().isoformat(), "2027-07-01T12:34:00+02:00")
    with p.umgebung(BAEDER_JETZT="2027-12-01T07:05"):
        p.eq("baeder jetzt: Vorgabe gilt als Ortszeit (Winter)", b.jetzt().isoformat(), "2027-12-01T07:05:00+01:00")
    with p.umgebung(BAEDER_JETZT=None), p.setze(b, "datetime", uhr(datetime(2027, 3, 28, 1, 30, tzinfo=UTC))):
        p.eq("baeder jetzt: ohne Vorgabe die Uhr in Ortszeit", b.jetzt().isoformat(), "2027-03-28T03:30:00+02:00")

    # holen
    with netz(p, [(r"/seite$", "Bäder – geöffnet".encode() + b"\xff")]) as abrufe:
        p.eq("baeder holen: UTF-8, kaputte Bytes ersetzt", b.holen("https://quelle.example/seite"), "Bäder – geöffnet�")
    p.eq("baeder holen: Kennung und Sprache", (abrufe[0]["kopf"].get("user-agent"), abrufe[0]["kopf"].get("accept-language")), (b.UA, "de"))
    with netz(p, [(r".", b"x" * 3_000_100)]):
        p.eq("baeder holen: höchstens 3 MB", len(b.holen("https://quelle.example/gross")), 3_000_000)
    with netz(p, [(r".", (503, "gestört"))]):
        p.wirft("baeder holen: Fehlerstatus ist ein Fehler", lambda: b.holen("https://quelle.example/x"), urllib.error.HTTPError)

    # schreiben, lesen
    with p.ordner() as d:
        ziel = d / "unter" / "datei.json"
        b.schreiben(ziel, {"ä": [1, None]})
        p.eq("baeder schreiben: kompakt, Umlaute lesbar, Zeilenende", ziel.read_text(encoding="utf-8"), '{"ä":[1,null]}\n')
        p.eq("baeder schreiben: keine Zwischendatei bleibt", sorted(x.name for x in ziel.parent.iterdir()), ["datei.json"])
        p.eq("baeder lesen: Inhalt", b.lesen(ziel, {}), {"ä": [1, None]})
        p.eq("baeder lesen: fehlende Datei -> Vorgabe", b.lesen(d / "fehlt.json", {"v": 0}), {"v": 0})
        ziel.write_text("{halb", encoding="utf-8")
        p.eq("baeder lesen: kaputte Datei -> Vorgabe", b.lesen(ziel, {"v": 0}), {"v": 0})
        ziel.write_text("[1,2]", encoding="utf-8")
        p.eq("baeder lesen: Liste statt Objekt -> Vorgabe", b.lesen(ziel, {"v": 0}), {"v": 0})

    # Zählung lesen
    roh = json.dumps({"return_code": "success", "data": [
        {"area_list": [
            {"area_id": 9001, "customer_amount": 40, "customer_amount_max": 200, "area_name": "Musterbad Halle"},
            {"area_id": 9002, "customer_amount": 0, "customer_amount_max": 80, "area_name": None},       # leer ist ein gültiger Wert
            {"area_id": "9003", "customer_amount": 5, "customer_amount_max": 80},                        # Nummer als Text
            {"area_id": 9004, "customer_amount": -1, "customer_amount_max": 80},
            {"area_id": 9005, "customer_amount": 5, "customer_amount_max": 0},
            {"area_id": 9006, "customer_amount": 5.5, "customer_amount_max": 80},
            {"area_id": 9007, "customer_amount": 100_001, "customer_amount_max": 80},
            {"area_id": 9008, "customer_amount": 90, "customer_amount_max": 80, "area_name": "N" * 70},  # mehr Besucher als Plätze: bleibt
            {"customer_amount": 1, "customer_amount_max": 2}]},
        {"name": "Ort ohne Bereiche"}, {"area_list": None}]})
    p.eq("baeder bereiche_aus: nur plausible Zahlen, Name gekürzt", b.bereiche_aus(roh),
         {"9001": {"z": 40, "max": 200, "name": "Musterbad Halle"}, "9002": {"z": 0, "max": 80, "name": ""}, "9008": {"z": 90, "max": 80, "name": "N" * 60}})
    p.eq("baeder bereiche_aus: keine Orte", b.bereiche_aus('{"return_code":"success","data":[]}'), {})
    for name, schief in (("Fehlermeldung", '{"return_code":"error","data":[]}'), ("data ist keine Liste", '{"return_code":"success","data":{}}'),
                         ("kein JSON", "<html>Wartung</html>"), ("leere Antwort", "")):
        p.wirft("baeder bereiche_aus: " + name, lambda s=schief: b.bereiche_aus(s), ValueError)
    p.wirft("baeder bereiche_aus: Liste statt Objekt", lambda: b.bereiche_aus("[1]"))

    # Zählung holen: ein Abruf für alles, Reserve je Bereich
    with p.setze(b, "time", zeit_ersatz), p.setze(b, "TEST", None):
        fuenf = zaehl_antwort((9001, 40, 200), (9002, 3, 80), (9003, 0, 500), (9004, 7, 30), (9005, 9, 60))
        with netz(p, [(r"/\.rest/bath/visitorCount\?t=30000000$", fuenf)]) as abrufe, p.still():
            p.eq("baeder zaehlung: alle Bereiche aus einem Abruf", sorted(b.zaehlung([str(n) for n in range(9001, 9009)])), ["9001", "9002", "9003", "9004", "9005"])
        p.eq("baeder zaehlung: ein Abruf (wechselnder Zusatz = Minute), keine Pause", (len(abrufe), pausen), (1, []))

        def je_bereich(anfrage):
            nr = int(anfrage.full_url.rsplit("=", 1)[1])
            return (500, "") if nr == 9002 else zaehl_antwort((nr, nr % 50, 100), (4711, 1, 1))     # fremder Bereich in der Antwort zählt nicht
        with netz(p, [(r"visitorCount\?t=", (500, "")), (r"visitorCount\?area_id=\d+$", je_bereich)]) as abrufe, p.still():
            w = b.zaehlung(["9010", "9002", "9001"])
        p.eq("baeder zaehlung: Reserve je bekanntem Bereich, ein gestörter fehlt", w,
             {"9001": {"z": 1, "max": 100, "name": "Bereich 9001"}, "9010": {"z": 10, "max": 100, "name": "Bereich 9010"}})
        p.eq("baeder zaehlung: Reserve fragt nach Nummer geordnet", [a["url"].split("?")[1] for a in abrufe], ["t=30000000", "area_id=9001", "area_id=9002", "area_id=9010"])
        p.eq("baeder zaehlung: Pause zwischen den Abrufen", pausen, [0.3] * 3)
        del pausen[:]
        with netz(p, [(r"visitorCount\?t=", zaehl_antwort((9001, 40, 200))), (r"visitorCount\?area_id=", je_bereich)]) as abrufe, p.still():
            w = b.zaehlung(["9001", "9003", "9004"])
        p.eq("baeder zaehlung: erster Weg liefert zu wenig -> Reserve", (sorted(w), len(abrufe)), (["9001", "9003", "9004"], 4))
        with netz(p, [(r"visitorCount\?", (500, ""))]) as abrufe, p.still():
            p.wirft("baeder zaehlung: alles gestört -> Fehler", lambda: b.zaehlung(["9001"]), ValueError)
        # keine Antwort: einmal nach 10 s wiederholen, dann aufgeben – nicht jeden Bereich einzeln bis zum Zeitlimit des Ablaufs
        del pausen[:]
        with netz(p, [(r"visitorCount\?", TimeoutError("timed out"))]) as abrufe, p.still():
            p.wirft("baeder zaehlung: zweimal keine Antwort -> Netzfehler", lambda: b.zaehlung([str(n) for n in range(1, 31)]), OSError)
        p.eq("baeder zaehlung: … nach genau zwei Abrufen, 10 s Pause", (len(abrufe), pausen), (2, [10]))
        antworten = [TimeoutError("timed out"), fuenf]

        def erst_stumm(anfrage):
            a = antworten.pop(0)
            if isinstance(a, Exception):
                raise a
            return a
        with netz(p, [(r"visitorCount\?t=", erst_stumm)]) as abrufe, p.still():
            p.eq("baeder zaehlung: zweiter Versuch gelingt", (len(b.zaehlung(["9001"])), len(abrufe)), (5, 2))
        # Reserve: nach vier Fehlern in Folge Schluss
        with netz(p, [(r"visitorCount\?", (500, ""))]) as abrufe, p.still():
            p.wirft("baeder zaehlung: Reserve ganz gestört -> Fehler", lambda: b.zaehlung([str(n) for n in range(1, 31)]), ValueError)
        p.eq("baeder zaehlung: … nach 4 Bereichen aufgegeben", len(abrufe), 5)
        with netz(p, [(r"visitorCount\?t=", "<html>Wartung</html>")]) as abrufe, p.still():
            p.wirft("baeder zaehlung: Unsinn und nichts bekannt -> Fehler", lambda: b.zaehlung([]), ValueError)
        p.eq("baeder zaehlung: ohne bekannte Bereiche keine Reserve", len(abrufe), 1)
        with netz(p, [(r"visitorCount\?t=", (500, "")), (r"visitorCount\?area_id=", je_bereich)]) as abrufe, p.still():
            w = b.zaehlung([str(n) for n in range(1, 71)])
        p.eq("baeder zaehlung: Reserve höchstens 60 Bereiche", (len(abrufe) - 1, len(w)), (60, 60))
        del pausen[:]
        with p.ordner() as d, p.setze(b, "TEST", d), netz(p, []):
            p.wirft("baeder zaehlung (Test): Datei fehlt", lambda: b.zaehlung([]), OSError)
            (d / "zaehlung.json").write_text(json.dumps(zaehl_antwort((9001, 7, 70))), encoding="utf-8")
            p.eq("baeder zaehlung (Test): aus Datei, ohne Netz", b.zaehlung([]), {"9001": {"z": 7, "max": 70, "name": "Bereich 9001"}})

    # Verlauf: Monatsdateien, Abstand, neue und fehlende Bereiche, Jahreswechsel
    werte = lambda *paare: {str(nr): {"z": z, "max": m, "name": ""} for nr, z, m in paare}
    with p.ordner() as d, p.setze(b, "OUT", d):
        p.eq("baeder monat_datei", b.monat_datei("2027-01"), d / "baeder" / "2027-01.json")
        p.eq("baeder monat_lesen: neuer Monat", b.monat_lesen("2027-01"), {"v": 1, "max": {}, "tage": {}})
        t0 = datetime(2026, 12, 31, 23, 40, tzinfo=BERLIN)
        p.eq("baeder mitschreiben: erster Wert", b.mitschreiben(werte((12, 5, 60), (3, 40, 200)), t0), True)
        erster = {"v": 1, "max": {"3": 200, "12": 60}, "tage": {"2026-12-31": {"t": [1420], "a": {"3": [40], "12": [5]}}}}
        p.eq("baeder mitschreiben: Monatsdatei", lies(d / "baeder" / "2026-12.json"), erster)
        p.eq("baeder mitschreiben: 9 min später zählt nicht", b.mitschreiben(werte((3, 41, 200)), t0 + timedelta(minutes=b.ABSTAND - 1)), False)
        p.eq("baeder mitschreiben: … und ändert nichts", lies(d / "baeder" / "2026-12.json"), erster)
        p.eq("baeder mitschreiben: genau ABSTAND später zählt", b.mitschreiben(werte((3, 44, 210), (7, 1, 30)), t0 + timedelta(minutes=b.ABSTAND)), True)
        p.eq("baeder mitschreiben: neuer Bereich vorn aufgefüllt, fehlender mit Lücke, Plätze nachgeführt", lies(d / "baeder" / "2026-12.json"),
             {"v": 1, "max": {"3": 210, "12": 60, "7": 30}, "tage": {"2026-12-31": {"t": [1420, 1430], "a": {"3": [40, 44], "12": [5, None], "7": [None, 1]}}}})
        p.eq("baeder mitschreiben: nach Mitternacht neuer Tag", b.mitschreiben(werte((3, 2, 210)), t0 + timedelta(minutes=25)), True)
        p.eq("baeder mitschreiben: Jahreswechsel -> neue Monatsdatei", lies(d / "baeder" / "2027-01.json"),
             {"v": 1, "max": {"3": 210}, "tage": {"2027-01-01": {"t": [5], "a": {"3": [2]}}}})
        p.eq("baeder mitschreiben: alte Monatsdatei bleibt", sorted(lies(d / "baeder" / "2026-12.json")["tage"]), ["2026-12-31"])
        p.eq("baeder Verlauf: eine Datei je Monat", sorted(x.name for x in (d / "baeder").iterdir()), ["2026-12.json", "2027-01.json"])
        (d / "baeder" / "2027-02.json").write_text('{"v":3,"max":[],"tage":"x"}', encoding="utf-8")
        p.eq("baeder monat_lesen: schiefe Felder ersetzt", b.monat_lesen("2027-02"), {"v": 3, "max": {}, "tage": {}})
        (d / "baeder" / "2027-02.json").write_text("[]", encoding="utf-8")
        p.eq("baeder monat_lesen: Unsinn -> leer", b.monat_lesen("2027-02"), {"v": 1, "max": {}, "tage": {}})

    # Text aus HTML
    p.eq("baeder text: Marken, Zeichenverweise, Skript und Stil weg",
         b.text('<p>Gr&ouml;&szlig;e&nbsp;50 m <b>und</b>\n mehr</p><script>var a = "<b>";</script><style>p { }</style> Ende'), "Größe 50 m und mehr Ende")
    p.eq("baeder text: leer", b.text(""), "")
    marke = """<bath-capacity-item area-id="9001" icon-name='swim' bath-name="Halle &amp; Sauna" """
    p.eq("baeder attribut", [b.attribut(marke, n) for n in ("area-id", "icon-name", "bath-name", "fehlt")], ["9001", "swim", "Halle & Sauna", ""])

    # Wochentage und Zeilen der Öffnungszeiten
    for s, soll in (("Mo bis So", alle_tage), ("täglich", alle_tage), ("Mo, Mi, Fr", [0, 2, 4]), ("Fr und Sa", [4, 5]), ("Sa bis Mo", [0, 5, 6]),
                    ("Mo.-Fr.", [0, 1, 2, 3, 4]), ("Di – Do", [1, 2, 3]), ("Sa & So", [5, 6]), ("Mo + Mi", [0, 2]), ("So", [6]),
                    ("Feiertag", None), ("Mo bis", None), ("", None)):
        p.eq(f"baeder tage_von: „{s}“", b.tage_von(s), soll)
    for s, soll in (("Mo bis So: 7.30 bis 23 Uhr", {"t": "Mo bis So: 7.30 bis 23 Uhr", "tage": alle_tage, "von": 450, "bis": 1380}),
                    ("Mo bis Fr 10:00 - 20:15 Uhr", {"t": "Mo bis Fr 10:00 - 20:15 Uhr", "tage": [0, 1, 2, 3, 4], "von": 600, "bis": 1215}),
                    ("Sa, So: 9 Uhr bis 24 Uhr.", {"t": "Sa, So: 9 Uhr bis 24 Uhr.", "tage": [5, 6], "von": 540, "bis": 1440}),
                    ("geschlossen", {"t": "geschlossen", "zu": True}), ("Derzeit geschlossen.", {"t": "Derzeit geschlossen.", "zu": True}),
                    ("Mo: 22 bis 6 Uhr", {"t": "Mo: 22 bis 6 Uhr"}),            # über Mitternacht: nur als Text
                    ("Mo: 9 bis 25 Uhr", {"t": "Mo: 9 bis 25 Uhr"}),
                    ("Feiertage: 9 bis 18 Uhr", {"t": "Feiertage: 9 bis 18 Uhr"}),
                    ("Heiligabend geschlossen", {"t": "Heiligabend geschlossen"}),
                    ("x" * 200, {"t": "x" * 160})):
        p.eq(f"baeder zeit_zeile: „{s[:30]}“", b.zeit_zeile(s), soll)

    # Öffnungszeiten aus dem Kasten
    z = ('<p><strong>Bad:</strong><br>Mo bis Fr: 7.30 bis 23 Uhr<br/>Sa &amp; So: 9 bis 20 Uhr</p>'
         '<p><strong>Sauna</strong><br>täglich: 10 bis 22 Uhr<br>Heiligabend geschlossen</p><a href="/zeiten">Alle Öffnungszeiten</a>')
    zeiten_soll = [{"name": "Bad", "z": [{"t": "Mo bis Fr: 7.30 bis 23 Uhr", "tage": [0, 1, 2, 3, 4], "von": 450, "bis": 1380},
                                         {"t": "Sa & So: 9 bis 20 Uhr", "tage": [5, 6], "von": 540, "bis": 1200}]},
                   {"name": "Sauna", "z": [{"t": "täglich: 10 bis 22 Uhr", "tage": alle_tage, "von": 600, "bis": 1320}, {"t": "Heiligabend geschlossen"}]}]
    p.eq("baeder zeiten: Gruppen mit Zeilen, Verweis entfällt", b.zeiten(bad_seite("Musterbad", zeiten=z)), zeiten_soll)
    p.eq("baeder zeiten: ohne Gruppenname", b.zeiten(bad_seite("Musterbad", zeiten="<p>Mo bis So: 10 bis 18 Uhr</p>")),
         [{"name": "", "z": [{"t": "Mo bis So: 10 bis 18 Uhr", "tage": alle_tage, "von": 600, "bis": 1080}]}])
    p.eq("baeder zeiten: Gruppe ohne Zeile entfällt", b.zeiten(bad_seite("Musterbad", zeiten="<strong>Leer</strong><strong>Voll</strong><br>geschlossen")),
         [{"name": "Voll", "z": [{"t": "geschlossen", "zu": True}]}])
    viele = b.zeiten(bad_seite("Musterbad", zeiten="".join(f"<strong>Gruppe {g}</strong>" + "".join(f"<br>Zeile {n} ohne Zeit" for n in range(9)) for g in range(7))))
    p.eq("baeder zeiten: höchstens 6 Gruppen mit je 8 Zeilen", (len(viele), [len(g["z"]) for g in viele]), (6, [8] * 6))
    p.eq("baeder zeiten: Seite ohne Kasten", b.zeiten(bad_seite("Musterbad")), [])
    p.eq("baeder zeiten: leere Seite", b.zeiten(""), [])
    p.eq("baeder zeiten: Kasten ohne Abschluss – nichts statt Rest der Seite",
         b.zeiten('<svg-icon icon-name="careerTime"></svg-icon><div class="text-wrapper">Mo bis So: 7 bis 22 Uhr</div><p>Fremder Text</p>xx'), [])

    # Hinweise
    inhalt = ('<p>Das Sprungbecken ist bis 12.&nbsp;M&auml;rz gesperrt .</p><ul><li>• Die Rutsche ist außer Betrieb</li><li>Die Rutsche ist außer Betrieb</li>'
              '<li>kurz</li><li>Näheres finden Sie hier:</li></ul><p><a href="/a">Mehr Infos</a></p><p>Bitte das <a href="/b">Ersatzangebot</a> beachten !</p>'
              '<p>Der Eingang liegt an der Nordseite. <a href="/c">Zum Lageplan</a></p>')
    hinweise_soll = ["Das Sprungbecken ist bis 12. März gesperrt.", "Die Rutsche ist außer Betrieb", "Bitte das Ersatzangebot beachten!", "Der Eingang liegt an der Nordseite."]
    p.eq("baeder hinweise: Texte ohne Doppelte, Verweise und Füllzeilen", b.hinweise(bad_seite("Musterbad", mitte=hinweis_kasten(inhalt))), hinweise_soll)
    p.eq("baeder hinweise: Kasten mit eigener Überschrift ist kein Hinweis",
         b.hinweise(hinweis_kasten("<p>Allgemeine Auskunft zum Bad und zur Anfahrt</p>", ueberschrift="<h2>Gut zu wissen</h2>")), [])
    p.eq("baeder hinweise: anderer Kastentitel", b.hinweise(hinweis_kasten("<p>Ein Tipp für den Besuch am Morgen</p>", kopf="Tipp")), [])
    viele = b.hinweise(hinweis_kasten("".join(f"<p>Hinweis Nummer {n} für die Probe</p>" for n in range(8)) + "<p>" + "lang " * 100 + "</p>"))
    p.eq("baeder hinweise: höchstens 6", viele, [f"Hinweis Nummer {n} für die Probe" for n in range(6)])
    p.eq("baeder hinweise: Text gekürzt", [len(x) for x in b.hinweise(hinweis_kasten("<p>" + "lang " * 100 + "</p>"))], [400])
    p.eq("baeder hinweise: Seite ohne Kasten, leere Seite", (b.hinweise(bad_seite("Musterbad")), b.hinweise("")), ([], []))
    p.eq("baeder hinweise: Kasten ohne Abschluss – nichts",
         b.hinweise('<div class="module"><span class="header-box--headline">Hinweis</span></div><section><p>Eigener Hinweis ohne Ende</p>'
                    '<footer><p>Die Sauna ist geschlossen.</p></footer>xx'), [])

    # „derzeit geschlossen“ in den Angebotslisten
    liste = ["Sauna (derzeit geschlossen)", "Dampfbad&nbsp;(vorübergehend außer Betrieb).", "Rutsche (bis auf Weiteres gesperrt)", "Sauna (aktuell geschlossen)",
             "Becken (25 m)", "Kiosk (geöffnet)", "x" * 300 + " (derzeit geschlossen)"]
    p.eq("baeder derzeit_zu: Einträge ohne Zusatz, ohne Doppelte", b.derzeit_zu(bad_seite("Musterbad", liste=liste)), ["Sauna", "Dampfbad", "Rutsche"])
    p.eq("baeder derzeit_zu: höchstens 8", len(b.derzeit_zu(bad_seite("Musterbad", liste=[f"Becken {n} (derzeit gesperrt)" for n in range(10)]))), 8)
    p.eq("baeder derzeit_zu: nichts", b.derzeit_zu(bad_seite("Musterbad", liste=["Becken", "Sauna"])), [])

    # ganze Bad-Seite
    seite = bad_seite("Musterbad – Halle &amp; Sauna", zeiten=z, liste=liste,
                      bereiche=[(9001, "swim", "Halle"), (9002, "sauna", "Sauna &amp; Dampfbad"), (9001, "swim", "doppelt"), ("x1", "swim", "ohne Nummer")],
                      mitte=hinweis_kasten(inhalt) + "<p>Kassenschluss: 45 Minuten vor Ende der Öffnungszeit. Badeschluss: 15 Minuten vor Ende.</p>"
                                                     "<h3>Damentag in der Sauna</h3><p>Jeden Dienstag</p><h3>Herrentag in der Sauna</h3><p>Jeden ersten Mai</p>")
    t = datetime(2027, 7, 1, 0, 30, tzinfo=BERLIN)
    with p.setze(b, "TEST", None), netz(p, [(r"^https://www\.swm\.de/baeder/freibaeder-beispiel/probebad$", seite)]):
        bad = b.seite_lesen("freibaeder-beispiel/probebad", t)
    p.eq("baeder seite_lesen: alle Felder", bad, {
        "k": "probebad", "name": "Musterbad – Halle & Sauna", "kurz": "Musterbad", "url": "https://www.swm.de/baeder/freibaeder-beispiel/probebad",
        "stand": "2027-06-30T22:30:00Z", "bereiche": [{"id": "9001", "art": "swim", "name": "Halle"}, {"id": "9002", "art": "sauna", "name": "Sauna & Dampfbad"}],
        "zeiten": zeiten_soll, "hinweise": hinweise_soll, "zu": ["Sauna", "Dampfbad", "Rutsche"], "kasse": 45, "schluss": 15, "sauna": {"damen": [1]}})
    with p.setze(b, "TEST", None), netz(p, [(r"/baeder/a$", bad_seite("Musterbad: Hallenbad " + "x" * 100, [(n, "swim", "B") for n in range(9001, 9009)])),
                                            (r"/baeder/b$", "<html><body>Wartungsarbeiten</body></html>"), (r"/baeder/c$", "<h1> <span></span> </h1>"), (r"/baeder/d$", "")]):
        bad = b.seite_lesen("a", t)
        p.eq("baeder seite_lesen: Name gekürzt, höchstens 6 Bereiche, nur vorhandene Felder", (len(bad["name"]), bad["kurz"], len(bad["bereiche"]), sorted(bad)),
             (80, "Musterbad", 6, ["bereiche", "hinweise", "k", "kurz", "name", "stand", "url", "zeiten", "zu"]))
        for pfad in "bcd":
            p.wirft(f"baeder seite_lesen: Seite ohne Namen ({pfad})", lambda pfad=pfad: b.seite_lesen(pfad, t), ValueError)
    with p.ordner() as d, p.setze(b, "TEST", d), netz(p, []):
        (d / "freibaeder-beispiel__probebad.html").write_text(seite, encoding="utf-8")
        p.eq("baeder seite_lesen (Test): aus Datei, ohne Netz", b.seite_lesen("freibaeder-beispiel/probebad", t)["name"], "Musterbad – Halle & Sauna")

    # Wert zu einer Minute: Nachbarn verbinden (LUECKE), einzelner naher Wert (NAH)
    for name, ts, vs, ziel, soll in (
            ("Treffer", [600, 630], [10, 30], 630, 30),
            ("zwischen zwei Werten anteilig", [600, 700], [10, 30], 625, 15.0),
            ("Lücke genau LUECKE wird verbunden", [600, 600 + b.LUECKE], [10, 36], 665, 23.0),
            ("größere Lücke: naher Wert davor", [600, 601 + b.LUECKE], [10, 36], 630, 10),
            ("größere Lücke: naher Wert danach", [600, 601 + b.LUECKE], [10, 36], 700, 36),
            ("größere Lücke: nichts nah genug", [600, 601 + b.LUECKE], [10, 36], 666, None),
            ("nur davor, genau NAH", [600], [10], 600 + b.NAH, 10),
            ("nur davor, zu weit", [600], [10], 601 + b.NAH, None),
            ("nur danach, genau NAH", [600], [10], 600 - b.NAH, 10),
            ("nur danach, zu weit", [600], [10], 599 - b.NAH, None),
            ("Lücken in der Reihe zählen nicht", [600, 630, 660], [10, None, 30], 630, 20.0),
            ("leer", [], [], 630, None)):
        p.eq("baeder wert_um: " + name, b.wert_um(ts, vs, ziel), soll)

    # Stundenwerte: Mittel der Messungen der Stunde, sonst aus den Nachbarn
    tag = {"t": [360, 375, 390, 420, 600], "a": {"1": [10, 20, 60, 40, 100]}}
    p.eq("baeder stunden: Mittel der Stunde; Stunde ohne Messung aus nahem Wert oder leer", b.stunden(tag, "1"), std({6: 30.0, 7: 40.0, 9: 100, 10: 100.0}))
    p.eq("baeder stunden: Stunde ohne Messung zwischen den Nachbarn", b.stunden({"t": [430, 550], "a": {"1": [40, 100]}}, "1"), std({7: 40.0, 8: 80.0, 9: 100.0}))
    p.eq("baeder stunden: Grenzen der Stunde (h:00 bis h:59)", b.stunden({"t": [479, 480, 539, 540], "a": {"1": [1, 10, 30, 100]}}, "1"), std({7: 1.0, 8: 20.0, 9: 100.0}))
    p.eq("baeder stunden: Lücken in der Reihe", b.stunden({"t": [600, 615, 630], "a": {"1": [None, 8, None]}}, "1"), std({10: 8.0}))
    spaet = {"t": [610, 700, 715], "a": {"1": [10, 20, 40]}}
    p.eq("baeder stunden: ein naher Wert gilt auch für die folgende Stunde", b.stunden(spaet, "1"), std({10: 10.0, 11: 30.0, 12: 40}))
    p.eq("baeder stunden: heute bleibt eine Stunde leer, die noch nicht begonnen hat", b.stunden(spaet, "1", 11 * 60 + 56), std({10: 10.0, 11: 30.0}))
    p.eq("baeder stunden: zur vollen Stunde zählt die neue Stunde schon", b.stunden({"t": [610, 660], "a": {"1": [10, 20]}}, "1", 660), std({10: 10.0, 11: 20.0}))
    p.eq("baeder stunden: eine Minute davor noch nicht", b.stunden({"t": [610, 660], "a": {"1": [10, 20]}}, "1", 659), std({10: 10.0}))
    p.eq("baeder stunden: vor 6 und nach 23 Uhr zählt nichts", b.stunden({"t": [300, 1439], "a": {"1": [5, 7]}}, "1"), std({23: 7.0}))
    for name, schief in (("unbekannter Bereich", tag), ("Reihe ist keine Liste", {"t": [600], "a": {"2": "x"}}), ("Zeiten sind keine Liste", {"t": "x", "a": {"2": [1]}}), ("leerer Tag", {}),
                         ("Werte sind kein Objekt (Liste)", {"t": [600], "a": [[1]]}), ("Werte sind kein Objekt (Text)", {"t": [600], "a": "x"})):
        p.eq("baeder stunden: " + name, b.stunden(schief, "2"), [None] * 18)

    # Tagesarten: womit ein Tag verglichen wird und warum
    ferien = [("2026-12-24", "2027-01-08", "Weihnachtsferien"), ("2027-03-22", "2027-04-02", "Osterferien"), ("2027-11-17", "2027-11-17", "Buß- und Bettag")]
    for name, tag_, soll in (("gewöhnlicher Montag", (2027, 1, 11), (0, "")), ("gewöhnlicher Samstag", (2027, 1, 16), (5, "")), ("gewöhnlicher Sonntag", (2027, 1, 17), (6, "")),
                             ("Feiertag in den Ferien wie ein Sonntag", (2027, 1, 6), (6, "Heilige Drei Könige")), ("Feiertag am Samstag", (2027, 5, 1), (6, "Tag der Arbeit")),
                             ("erster Ferientag", (2026, 12, 24), (7, "Ferien")), ("Samstag in den Ferien", (2027, 1, 2), (7, "Ferien")), ("Sonntag in den Ferien", (2027, 1, 3), (7, "Ferien")),
                             ("letzter Ferientag", (2027, 1, 8), (7, "Ferien")), ("Tag nach den Ferien", (2027, 1, 9), (5, "")), ("Karfreitag", (2027, 3, 26), (6, "Karfreitag")),
                             ("Ostersonntag bleibt Sonntag", (2027, 3, 28), (6, "")), ("Ostermontag", (2027, 3, 29), (6, "Ostermontag")), ("schulfreier Tag mit eigenem Namen", (2027, 11, 17), (7, "Buß- und Bettag")),
                             ("Freitag nach einem Feiertag am Donnerstag", (2027, 5, 7), (7, "Brückentag")), ("Montag vor einem Feiertag am Dienstag", (2028, 10, 2), (7, "Brückentag")),
                             ("Donnerstag nach einem Feiertag am Mittwoch ist kein Brückentag", (2026, 1, 8), (3, ""))):
        p.eq("baeder tagesart: " + name, b.tagesart(date(*tag_), ferien), soll)
    p.eq("baeder tagesart: ohne Ferienliste gelten Feiertage und Brückentage weiter", [b.tagesart(date(*x), []) for x in ((2027, 1, 4), (2027, 1, 6), (2027, 5, 7))],
         [(0, ""), (6, "Heilige Drei Könige"), (7, "Brückentag")])
    ft = p.modul("feiertage")
    p.eq("feiertage: Brückentage 2026 bis 2028", [x.isoformat() for x in (date(2026, 1, 1) + timedelta(days=n) for n in range(1096)) if ft.brueckentag(x)],
         ["2026-01-02", "2026-01-05", "2026-05-15", "2026-06-05", "2027-05-07", "2027-05-28", "2028-01-07", "2028-05-26", "2028-06-16", "2028-08-14", "2028-10-02"])
    p.eq("baeder besondere_tage: heute und die nächsten sieben mit ihrem Anlass", b.besondere_tage(date(2027, 1, 1), ferien),
         {"2027-01-01": [6, "Neujahr"], **{f"2027-01-0{n}": [7, "Ferien"] for n in (2, 3, 4, 5, 7, 8)}, "2027-01-06": [6, "Heilige Drei Könige"]})
    p.eq("baeder besondere_tage: eine gewöhnliche Woche hat keine", b.besondere_tage(date(2027, 1, 11), ferien), {})
    with p.ordner() as d, p.setze(b, "OUT", d):
        p.eq("baeder ferien_lesen: ohne Datei", b.ferien_lesen(), [])
        for inhalt in ("kaputt", "[]", '{"ferien": {"von": "2027-01-01"}}'):
            (d / "ferien.json").write_text(inhalt, encoding="utf-8")
            p.eq("baeder ferien_lesen: unbrauchbare Datei " + inhalt[:12], starte(p, b.ferien_lesen)[1], [])
        (d / "ferien.json").write_text(json.dumps({"ferien": [{"von": "2027-02-08", "bis": "2027-02-12", "name": "Frühjahrsferien"}, {"von": "2027-13-45", "bis": "2027-02-12", "name": "x"},
                                                              {"von": "2027-02-08"}, "x", {"von": "2027-05-18", "bis": "2027-05-28"}]}), encoding="utf-8")
        p.eq("baeder ferien_lesen: nur vollständige Einträge", b.ferien_lesen(), [("2027-02-08", "2027-02-12", "Frühjahrsferien"), ("2027-05-18", "2027-05-28", "Ferien")])
    for name, werte, soll in (("ohne Werte", [None, None], None), ("keine Tage", [], None), ("an allen Tagen niemand", [0.0, None, 0.0], 0.0), ("Tage ohne Besucher zählen sonst nicht", [0.0, 10.0, 21.0, None], 15.5)):
        p.eq("baeder mittel: " + name, b.mittel(werte), soll)

    # Auswertung: Fenster, „üblich“ je Tagesart und Stunde, heute, letzter Wert
    def verlauf(d, monate):
        for monat, inhalt in monate.items():
            (d / "baeder").mkdir(exist_ok=True)
            (d / "baeder" / f"{monat}.json").write_text(json.dumps(inhalt), encoding="utf-8")

    with p.ordner() as d, p.setze(b, "OUT", d):
        p.eq("baeder auswerten: ohne Verlauf", b.auswerten(datetime(2027, 1, 11, 10, 20, tzinfo=BERLIN), {}), ({}, None, 0, None))
        verlauf(d, {
            "2026-08": {"v": 1, "max": {"7": 50}, "tage": {"2026-08-20": {"t": [600], "a": {"7": [9]}}}},        # vor dem Fenster: nur für „seit“
            "2026-09": {"v": 1, "max": {"1": 90}, "tage": {
                "2026-09-12": {"t": [600], "a": {"1": [99]}},                                                    # Samstag vor 121 Tagen: zu alt
                "2026-09-14": {"t": [600, 615], "a": {"1": [20, 40]}}}},                                         # Montag vor 119 Tagen: zählt noch
            "2026-12": {"v": 1, "max": {"1": 100, "3": 0, "5": "viele"}, "tage": {
                "2026-12-28": {"t": [610], "a": {"1": [60]}},                                                    # Montag
                "2026-12-29": {"t": [600, 660], "a": {"1": [0, 0]}},                                             # Dienstag, den ganzen Tag 0: geschlossen
                "unsinn": {"t": [600], "a": {"1": [1]}}, "2026-12-30": "kaputt"}},
            "2027-01": {"v": 1, "max": {"1": 100, "12": 40, "3": 20}, "tage": {
                "2027-01-04": {"t": [600, 660], "a": {"1": [10, 30]}},                                           # Montag
                "2027-01-10": {"t": [720], "a": {"1": [50]}},                                                    # Sonntag, gestern
                "2027-01-11": {"t": [540, 555, 600], "a": {"1": [10, 20, 31], "12": [None, None, 5], "3": [7], "4": [1, 2, None]}}}}})
        bereiche, seit, tage, letzter = b.auswerten(datetime(2027, 1, 11, 10, 20, tzinfo=BERLIN), {"1": "Musterbad Halle", "12": "Probebad"})
        p.eq("baeder auswerten: Bereiche mit Plätzen, nach Nummer geordnet", list(bereiche), ["1", "3", "12"])
        eins = bereiche.get("1") or {}
        p.eq("baeder auswerten: Plätze (jüngster Monat) und Name", (eins.get("max"), eins.get("name"), bereiche["3"]["name"]), (100, "Musterbad Halle", ""))
        p.eq("baeder auswerten: Tage je Wochentag (ohne heute, ohne zu alte, ohne geschlossene)", eins.get("anz"), [3, 0, 0, 0, 0, 0, 1, 0])
        schnitt = eins.get("schnitt") or [[]] * 8
        p.eq("baeder auswerten: üblich am Montag = Durchschnitt je Stunde", schnitt[0], std({9: 15.0, 10: 33.3, 11: 30.0}))
        p.eq("baeder auswerten: üblich am Sonntag (nur gestern)", schnitt[6], std({11: 50.0, 12: 50.0}))
        p.eq("baeder auswerten: Tagesart ohne Werte bleibt leer", [*schnitt[1:6], *schnitt[7:]], [[None] * 18] * 6)
        p.eq("baeder auswerten: heute bis zur laufenden Stunde, gerundet", eins.get("heute"), std({8: 10, 9: 15, 10: 31}))
        p.eq("baeder auswerten: Bereich ohne Vergangenheit hat kein „üblich“", ("schnitt" in bereiche["12"], bereiche["12"]["anz"], bereiche["12"]["heute"]),
             (False, [0] * 8, std({9: 5, 10: 5})))
        p.eq("baeder auswerten: Verlauf seit (älteste Monatsdatei)", seit, "2026-08-20")
        p.eq("baeder auswerten: Tage im Fenster (mit heute)", tage, 6)
        p.eq("baeder auswerten: letzter Wert mit Zeitpunkt, nur vollständige Reihen mit Zahl", letzter, {"zeit": "2027-01-11T09:00:00Z", "z": {"1": 31, "12": 5}})
        bereiche, _, tage, letzter = b.auswerten(datetime(2027, 1, 12, 5, 0, tzinfo=BERLIN), {})
        p.eq("baeder auswerten: am nächsten Morgen ist gestern Vergangenheit", (bereiche["1"]["anz"], bereiche["1"]["heute"], tage, letzter["zeit"]),
             ([4, 0, 0, 0, 0, 0, 1, 0], [None] * 18, 6, "2027-01-11T09:00:00Z"))
        p.eq("baeder auswerten: der Montag von gestern zählt mit", bereiche["1"]["schnitt"][0], std({8: 10.0, 9: 15.0, 10: 32.8, 11: 30.0}))
        bereiche, _, tage, _ = b.auswerten(datetime(2027, 1, 13, 5, 0, tzinfo=BERLIN), {})
        p.eq("baeder auswerten: der Montag vor 121 Tagen zählt nicht mehr", (bereiche["1"]["anz"][0], tage), (3, 5))
    # Feiertage zählen zu den Sonntagen, Ferientage zusammen; Tage mit verkürzten Zeiten gar nicht; je Art nur die jüngsten acht
    with p.ordner() as d, p.setze(b, "OUT", d):
        wert = lambda *paare: {k: {"t": [600], "a": {"1": [n]}} for k, n in paare}
        montage = [(date(2026, 10, 12) + timedelta(days=7 * n)).isoformat() for n in range(11)]                  # 12.10. bis 21.12.2026
        verlauf(d, {"2026-10": {"v": 1, "max": {"1": 900}, "tage": wert(*((k, 800) for k in montage if k < "2026-11"))},
                    "2026-11": {"v": 1, "max": {"1": 900}, "tage": wert(*((k, 10) for k in montage if "2026-11" < k < "2026-12"))},
                    "2026-12": {"v": 1, "max": {"1": 900}, "tage": wert(*((k, 20) for k in montage if k > "2026-12"), ("2026-12-13", 40), ("2026-12-20", 60), ("2026-12-24", 900), ("2026-12-25", 80),
                                                                       ("2026-12-26", 100), ("2026-12-27", 300), ("2026-12-28", 200), ("2026-12-31", 900))},
                    "2027-01": {"v": 1, "max": {"1": 900}, "tage": wert(("2027-01-01", 900), ("2027-01-02", 400), ("2027-01-06", 120))}})
        zehn = lambda reihe: reihe[10 - b.H0]
        eins = b.auswerten(datetime(2027, 1, 11, 9, 0, tzinfo=BERLIN), {}, ferien)[0]["1"]
        p.eq("baeder auswerten: Tage je Tagesart", eins["anz"], [8, 0, 0, 0, 0, 0, 5, 3])
        p.eq("baeder auswerten: Montage – nur die jüngsten acht, ohne den in den Ferien", zehn(eins["schnitt"][0]), 13.8)
        p.eq("baeder auswerten: Sonn- und Feiertage zusammen, ohne Neujahr", zehn(eins["schnitt"][6]), 80.0)
        p.eq("baeder auswerten: Ferientage zusammen, auch Samstag und Sonntag, ohne Heiligabend und Silvester", zehn(eins["schnitt"][7]), 300.0)
        eins = b.auswerten(datetime(2027, 1, 11, 9, 0, tzinfo=BERLIN), {}, [])[0]["1"]
        p.eq("baeder auswerten: ohne Ferienliste zählen die Ferientage zu ihrem Wochentag", (eins["anz"], zehn(eins["schnitt"][6])), ([8, 0, 0, 0, 0, 1, 6, 0], 116.7))
    # Ferien im Winter- und im Sommerhalbjahr mischen sich nicht; passende Ferien zählen bis ins Vorjahr, notfalls helfen die anderen aus
    with p.ordner() as d, p.setze(b, "OUT", d):
        frei = [("2027-02-08", "2027-02-12", "Frühjahrsferien"), ("2027-08-02", "2027-09-13", "Sommerferien"), ("2027-11-02", "2027-11-05", "Herbstferien")]
        verlauf(d, {"2027-02": {"v": 1, "max": {"1": 900, "2": 50}, "tage": wert(("2027-02-01", 500), ("2027-02-08", 300), ("2027-02-09", 320))},
                    "2027-08": {"v": 1, "max": {"1": 900}, "tage": wert(("2027-08-02", 90), ("2027-08-03", 110))},
                    "2027-09": {"v": 1, "max": {"1": 900}, "tage": wert(*((f"2027-09-{n:02}", 100) for n in range(1, 10)))}})
        frueh = lambda m_, t_: b.auswerten(datetime(2027, m_, t_, 9, 0, tzinfo=BERLIN), {}, frei)[0]
        ferien_am = lambda m_, t_: (lambda x: (x["anz"][7], zehn(x["schnitt"][7])))(frueh(m_, t_)["1"])
        p.eq("baeder auswerten: Herbstferien wie die Winterferien, nicht wie der Sommer", ferien_am(11, 2), (2, 310.0))
        p.eq("baeder auswerten: … gewöhnliche Tage nur aus den letzten 120 Tagen", frueh(11, 2)["1"]["anz"][:7], [0] * 7)
        p.eq("baeder auswerten: Sommerferien nur untereinander, die jüngsten acht", ferien_am(9, 10), (8, 100.0))
        p.eq("baeder auswerten: am zweiten Sommerferientag helfen die Winterferien noch aus, am dritten nicht mehr", [ferien_am(8, 3), ferien_am(8, 4)], [(3, 236.7), (2, 100.0)])
        p.eq("baeder auswerten: ein Bereich, den es seit 120 Tagen nicht mehr gibt, bleibt weg", [sorted(frueh(*x)) for x in ((3, 1), (11, 2))], [["1", "2"], ["1"]])
    for name, monat, tag_, wann, soll in (("Winterzeit", "2027-01", "2027-01-11", datetime(2027, 1, 11, 12, 0, tzinfo=BERLIN), "2027-01-11T09:00:00Z"),
                                          ("Tag der Umstellung auf Sommerzeit", "2027-03", "2027-03-28", datetime(2027, 3, 28, 12, 0, tzinfo=BERLIN), "2027-03-28T08:00:00Z"),
                                          ("Sommerzeit", "2027-07", "2027-07-01", datetime(2027, 7, 1, 12, 0, tzinfo=BERLIN), "2027-07-01T08:00:00Z"),
                                          ("Tag der Umstellung auf Winterzeit", "2027-10", "2027-10-31", datetime(2027, 10, 31, 12, 0, tzinfo=BERLIN), "2027-10-31T09:00:00Z")):
        with p.ordner() as d, p.setze(b, "OUT", d):
            verlauf(d, {monat: {"v": 1, "max": {"1": 100}, "tage": {tag_: {"t": [600], "a": {"1": [4]}}}}})
            p.eq("baeder auswerten: Zeitpunkt des letzten Werts (10:00 Ortszeit), " + name, b.auswerten(wann, {})[3], {"zeit": soll, "z": {"1": 4}})
    # beschädigte Einträge einer Monatsdatei: übersprungen, der Lauf bricht nicht ab
    with p.ordner() as d, p.setze(b, "OUT", d):
        verlauf(d, {"2027-01": {"v": 1, "max": {"1": 100}, "tage": {
            "2027-13-45": {"t": [600], "a": {"1": [5]}}, "2027-01-00": {"t": [600], "a": {"1": [5]}},           # unmögliche Tage
            "2027-01-04": {"t": [600], "a": [[7]]},                                                              # Werte kein Objekt
            "2027-01-05": {"t": [600], "a": {"1": [20]}}, "2027-01-11": {"t": [600], "a": {"1": [30]}}}}})
        erg = starte(p, b.auswerten, datetime(2027, 1, 11, 10, 20, tzinfo=BERLIN), {})[1]
        p.eq("baeder auswerten: beschädigte Tage übersprungen (unmögliches Datum, Werte kein Objekt)",
             (erg[0]["1"]["anz"], erg[1], erg[2], erg[3]) if isinstance(erg, tuple) else erg,
             ([0, 1, 0, 0, 0, 0, 0, 0], "2027-01-04", 3, {"zeit": "2027-01-11T09:00:00Z", "z": {"1": 30}}))

    # main() von Anfang bis Ende: erfundene Bäder, nachgestellte Zählung und Seiten
    seiten = {"musterbad": bad_seite("Musterbad", [(9001, "swim", "Halle")], zeiten="<p>Mo bis So: 8 bis 22 Uhr</p>"),
              "freibaeder-beispiel/probebad": bad_seite("Probebad – Freibad", [(9002, "swim", "Becken")])}
    zahl = {"antwort": zaehl_antwort((9001, 40, 200, "Musterbad Halle"), (9002, 0, 500, "Probebad"))}
    regeln = [(r"/\.rest/bath/visitorCount\?", lambda a: zahl["antwort"]), (r"^https://www\.swm\.de/baeder/", lambda a: seiten[a.full_url.split("/baeder/", 1)[1]])]
    gestoert = bad_seite("", [])                                                 # Seite ohne Namen

    def lauf_main(wann):
        """main() zur Ortszeit „wann“ -> (Ausgabe, Rückgabe/Abbruch, abgerufene Adressen ohne den Rechnernamen)"""
        with p.umgebung(BAEDER_JETZT=wann), netz(p, regeln) as abrufe:
            aus, r = starte(p, b.main)
        return aus, r, [a["url"].replace("https://www.swm.de", "") for a in abrufe]

    z_url = "/.rest/bath/visitorCount?t=30000000"
    with p.ordner() as d, p.setze(b, "OUT", d), p.setze(b, "SEITEN", list(seiten)), p.setze(b, "time", zeit_ersatz), p.setze(b, "TEST", None), p.setze(sys, "argv", ["fetch_baeder.py"]):
        ziel = d / "baeder.json"
        aus, r, urls = lauf_main("2027-01-11T10:00")
        p.eq("baeder main (1): läuft durch", r, None)
        p.eq("baeder main (1): Zählung, dann jede Seite einmal", urls, [z_url, "/baeder/musterbad", "/baeder/freibaeder-beispiel/probebad"])
        p.eq("baeder main (1): Pause nach jeder Seite", pausen, [0.5, 0.5])
        musterbad = {"k": "musterbad", "name": "Musterbad", "kurz": "Musterbad", "url": "https://www.swm.de/baeder/musterbad", "stand": "2027-01-11T09:00:00Z",
                     "bereiche": [{"id": "9001", "art": "swim", "name": "Halle"}], "hinweise": [], "zu": [],
                     "zeiten": [{"name": "", "z": [{"t": "Mo bis So: 8 bis 22 Uhr", "tage": alle_tage, "von": 480, "bis": 1320}]}]}
        probebad = {"k": "probebad", "name": "Probebad – Freibad", "kurz": "Probebad", "url": "https://www.swm.de/baeder/freibaeder-beispiel/probebad",
                    "stand": "2027-01-11T09:00:00Z", "bereiche": [{"id": "9002", "art": "swim", "name": "Becken"}], "zeiten": [], "hinweise": [], "zu": []}
        p.eq("baeder main (1): baeder.json", lies(ziel), {
            "stand": "2027-01-11T09:00:00Z", "h0": 6, "h1": 23, "seit": "2027-01-11", "tage": 1, "besonders": {}, "letzter": {"zeit": "2027-01-11T09:00:00Z", "z": {"9001": 40, "9002": 0}},
            "baeder": [musterbad, probebad],
            "bereiche": {"9001": {"max": 200, "name": "Musterbad Halle", "anz": [0] * 8, "heute": std({9: 40, 10: 40})},
                         "9002": {"max": 500, "name": "Probebad", "anz": [0] * 8, "heute": std({9: 0, 10: 0})}}})
        p.eq("baeder main (1): Verlauf des Monats", lies(d / "baeder" / "2027-01.json"),
             {"v": 1, "max": {"9001": 200, "9002": 500}, "tage": {"2027-01-11": {"t": [600], "a": {"9001": [40], "9002": [0]}}}})
        p.eq("baeder main (1): nur diese Dateien", sorted(str(x.relative_to(d)) for x in d.rglob("*") if x.is_file()), ["baeder.json", "baeder/2027-01.json"])
        p.eq("baeder main (1): Datenstand – Zählung und Seiten gelungen", (ds_stand("baeder"), ds_stand("baeder-seiten")),
             ((True, None, None, "2027-01-11T09:00:00Z", 2), (True, None, None, "2027-01-11T09:00:00Z", 2)))

        # 9 min später: Wert zu dicht am letzten, Seiten noch frisch -> nichts geschrieben
        vorher, zahl["antwort"] = ziel.read_bytes(), zaehl_antwort((9001, 44, 200, "Musterbad Halle"), (9002, 0, 500, "Probebad"))
        aus, r, urls = lauf_main("2027-01-11T10:09")
        p.eq("baeder main (2): dichter Lauf holt nur die Zählung und schreibt nichts", (r, urls, ziel.read_bytes() == vorher, "nichts geschrieben" in aus), (None, [z_url], True, True))
        p.eq("baeder main (2): Verlauf unverändert", lies(d / "baeder" / "2027-01.json")["tage"]["2027-01-11"]["t"], [600])
        p.eq("baeder main (2): Datenstand – Zählung gelesen (gelungen, auch ohne neuen Wert); keine Seite fällig: kein Versuch",
             (ds_stand("baeder"), ds_stand("baeder-seiten")[3]), ((True, None, None, "2027-01-11T09:09:00Z", 2), "2027-01-11T09:00:00Z"))

        # genau ABSTAND nach dem ersten Wert: gespeichert; Seiten werden nicht erneut gelesen
        zahl["antwort"] = zaehl_antwort((9001, 50, 200, "Musterbad Halle"), (9002, 0, 500, "Probebad"))
        aus, r, urls = lauf_main("2027-01-11T10:10")
        neu = lies(ziel)
        p.eq("baeder main (3): neuer Wert, Seiten übernommen", (r, urls, neu["stand"], neu["letzter"], neu["baeder"]),
             (None, [z_url], "2027-01-11T09:10:00Z", {"zeit": "2027-01-11T09:10:00Z", "z": {"9001": 50, "9002": 0}}, [musterbad, probebad]))
        p.eq("baeder main (3): Stunde = Mittel ihrer Messungen", neu["bereiche"]["9001"]["heute"], std({9: 40, 10: 45}))

        # Seiten: eine Minute vor SEITEN_ALT noch frisch, mit SEITEN_ALT neu gelesen
        seiten["musterbad"] = bad_seite("Musterbad am Park", [(9001, "swim", "Halle")], zeiten="<p>Mo bis So: 8 bis 22 Uhr</p>", liste=["Sauna (derzeit geschlossen)"])
        zahl["antwort"] = zaehl_antwort((9001, 60, 200, "Musterbad Halle"), (9002, 2, 500, "Probebad"))
        aus, r, urls = lauf_main("2027-01-11T12:29")
        p.eq("baeder main (4): 149 min alte Seiten bleiben", (r, urls, lies(ziel)["baeder"]), (None, [z_url], [musterbad, probebad]))
        aus, r, urls = lauf_main("2027-01-11T12:30")
        neu = lies(ziel)
        p.eq("baeder main (5): 150 min alte Seiten werden neu gelesen", (r, urls), (None, [z_url, "/baeder/musterbad", "/baeder/freibaeder-beispiel/probebad"]))
        p.eq("baeder main (5): neuer Stand der Seiten", [(x["name"], x["stand"], x["zu"]) for x in neu["baeder"]],
             [("Musterbad am Park", "2027-01-11T11:30:00Z", ["Sauna"]), ("Probebad – Freibad", "2027-01-11T11:30:00Z", [])])
        p.eq("baeder main (5): Wert eine Minute nach dem letzten nicht doppelt", (neu["letzter"]["zeit"], lies(d / "baeder" / "2027-01.json")["tage"]["2027-01-11"]["t"]),
             ("2027-01-11T11:29:00Z", [600, 610, 749]))

        # Zählung fällt aus (Zeitüberschreitung, zweimal), Seiten frisch: kein Fehler, nichts geschrieben
        vorher = ziel.read_bytes()
        regeln[0] = (r"/\.rest/bath/visitorCount\?", TimeoutError("timed out"))
        aus, r, urls = lauf_main("2027-01-11T12:45")
        p.eq("baeder main (6): Zählung antwortet nicht – ein zweiter Versuch, keine Einzelabfragen", (r, urls), (None, [z_url, z_url]))
        p.eq("baeder main (6): Datei bleibt, Meldung im Protokoll", (ziel.read_bytes() == vorher, "Zählung nicht lesbar" in aus, "nichts geschrieben" in aus), (True, True, True))
        p.eq("baeder main (6): Datenstand – Zählung „netz“, letzter Erfolg bleibt", (ds_stand("baeder")[:4], datenstand_eintrag("baeder").get("erfolg")),
             ((False, "netz", None, "2027-01-11T11:45:00Z"), "2027-01-11T11:30:00Z"))

        # Datei eines älteren Stands (ohne „letzter“): wird einmal neu geschrieben, auch ohne Neues
        alt = lies(ziel)
        del alt["letzter"]
        ziel.write_text(json.dumps(alt), encoding="utf-8")
        aus, r, urls = lauf_main("2027-01-11T12:46")
        p.eq("baeder main (7): Datei ohne „letzter“ wird ergänzt", (r, lies(ziel).get("letzter")), (None, {"zeit": "2027-01-11T11:29:00Z", "z": {"9001": 60, "9002": 2}}))

        # Zählung gestört (HTTP 500), eine Seite ohne Namen, die andere mit neuem Hinweis
        regeln[0] = (r"/\.rest/bath/visitorCount\?", (500, "Fehler"))
        seiten["musterbad"] = gestoert
        seiten["freibaeder-beispiel/probebad"] = bad_seite("Probebad – Freibad", [(9002, "swim", "Becken")], mitte=hinweis_kasten("<p>Das Becken wird am Freitag gereinigt.</p>"))
        aus, r, urls = lauf_main("2027-01-11T15:10")
        neu = lies(ziel)
        p.eq("baeder main (8): läuft durch, gestörte Seite behält den alten Stand", (r, [(x["k"], x["name"], x["stand"], x["hinweise"]) for x in neu["baeder"]]),
             (None, [("musterbad", "Musterbad am Park", "2027-01-11T11:30:00Z", []), ("probebad", "Probebad – Freibad", "2027-01-11T14:10:00Z", ["Das Becken wird am Freitag gereinigt."])]))
        p.eq("baeder main (8): ohne Zählung bleibt der letzte Wert mit seinem Zeitpunkt", (neu["stand"], neu["letzter"]),
             ("2027-01-11T14:10:00Z", {"zeit": "2027-01-11T11:29:00Z", "z": {"9001": 60, "9002": 2}}))
        p.eq("baeder main (8): Stunden nach dem letzten Wert bleiben leer", neu["bereiche"]["9001"]["heute"], std({9: 40, 10: 45, 12: 60}))
        p.eq("baeder main (8): Datenstand – Zählung „http“ 500; Seiten gelungen mit Hinweis", (ds_stand("baeder")[:3], ds_stand("baeder-seiten"),
                                                                                             datenstand_eintrag("baeder-seiten").get("hinweis")),
             ((False, "http", 500), (True, None, None, "2027-01-11T14:10:00Z", 1), "1 von 2 Seiten nicht lesbar"))

        # weder Zählung noch Seiten: Abbruch mit Fehler, alte Datei bleibt
        vorher = ziel.read_bytes()
        regeln[1] = (r"^https://www\.swm\.de/baeder/", (500, "Fehler"))
        aus, r, urls = lauf_main("2027-01-11T17:45")
        p.eq("baeder main (9): nichts lesbar -> Abbruch mit Meldung (Lauf scheitert)", (type(r), "alte Daten bleiben" in str(r)), (SystemExit, True))
        p.eq("baeder main (9): alte Datei bleibt", ziel.read_bytes() == vorher, True)
        p.eq("baeder main (9): Datenstand trotz Abbruch geschrieben – Zählung und Seiten „http“ 500", (ds_stand("baeder"), ds_stand("baeder-seiten")),
             ((False, "http", 500, "2027-01-11T16:45:00Z", None), (False, "http", 500, "2027-01-11T16:45:00Z", None)))
        # nachts (Nachtfenster der Quelle 23–8 Uhr Ortszeit) antwortet die Zählung ohne Bereiche: kein Versuch, der Eintrag bleibt;
        # ein Netzfehler zählt auch nachts; ab 8 Uhr ist „leer“ ein Fehler
        regeln[0] = (r"/\.rest/bath/visitorCount\?", zaehl_antwort())
        vorher_stand = datenstand_eintrag("baeder")
        for wann in ("2027-01-11T23:00", "2027-01-12T07:59"):
            aus, r, urls = lauf_main(wann)
            p.eq(f"baeder main (Nacht {wann[11:]}): leere Zählung -> Datenstand der Zählung unverändert", datenstand_eintrag("baeder"), vorher_stand)
        aus, r, urls = lauf_main("2027-01-12T08:00")
        p.eq("baeder main (Morgen 08:00): leere Zählung -> „leer“, Serie läuft weiter", (ds_stand("baeder")[:4], datenstand_eintrag("baeder").get("serie")),
             ((False, "leer", None, "2027-01-12T07:00:00Z"), vorher_stand.get("serie", 0) + 1))
        regeln[0] = (r"/\.rest/bath/visitorCount\?", TimeoutError("timed out"))
        aus, r, urls = lauf_main("2027-01-12T02:00")
        p.eq("baeder main (Nacht 02:00): Netzfehler zählt auch nachts", ds_stand("baeder")[:4], (False, "netz", None, "2027-01-12T01:00:00Z"))
        # zweimal leer kurz vor der Nacht (die Bäder schließen früher): bis 23 Uhr rot; im Nachtfenster zählt die leere Zählung
        # nicht als Versuch und es gilt nur das Alter – keine rote Nacht; ab 8 Uhr ohne neuen Wert wieder rot
        regeln[0] = (r"/\.rest/bath/visitorCount\?", lambda a: zahl["antwort"])
        lauf_main("2027-01-12T22:23")
        regeln[0] = (r"/\.rest/bath/visitorCount\?", zaehl_antwort())
        for wann in ("2027-01-12T22:38", "2027-01-12T22:53", "2027-01-12T23:30"):
            lauf_main(wann)
        import datenstand
        e = datenstand_eintrag("baeder")
        um = lambda tag, h, m: datetime(2027, 1, tag, h, m, tzinfo=BERLIN)
        p.eq("baeder main: zweimal leer vor der Nacht – rot bis 23 Uhr, nachts nach dem Alter, ab 8 Uhr wieder rot",
             (e.get("fehler"), e.get("serie"), e.get("erfolg"), [datenstand.stufe(e, x) for x in (um(12, 22, 55), um(12, 23, 30), um(13, 3, 0), um(13, 6, 45), um(13, 8, 0))]),
             ("leer", 2, "2027-01-12T21:23:00Z", ["rot", "gruen", "gruen", "gruen", "rot"]))
        p.eq("baeder main: keine Zwischendateien", sorted(str(x.relative_to(d)) for x in d.rglob("*") if x.is_file()), ["baeder.json", "baeder/2027-01.json"])
    del pausen[:]

    # erster Lauf ohne Zählung, ein Bad nicht lesbar, alte Datei unbrauchbar
    regeln[:] = [(r"/\.rest/bath/visitorCount\?", (503, "")), (r"/baeder/musterbad$", (404, "")), (r"/baeder/freibaeder-beispiel/probebad$", seiten["freibaeder-beispiel/probebad"])]
    with p.ordner() as d, p.setze(b, "OUT", d), p.setze(b, "SEITEN", list(seiten)), p.setze(b, "time", zeit_ersatz), p.setze(b, "TEST", None), p.setze(sys, "argv", ["fetch_baeder.py"]):
        (d / "baeder.json").write_text("kaputt", encoding="utf-8")
        aus, r, urls = lauf_main("2027-07-01T00:30")
        neu = lies(d / "baeder.json")
        p.eq("baeder main (neu): ohne Zählung und Verlauf", (r, urls, neu["stand"], neu["seit"], neu["tage"], neu["letzter"], neu["bereiche"], [x["k"] for x in neu["baeder"]]),
             (None, [z_url, "/baeder/musterbad", "/baeder/freibaeder-beispiel/probebad"], "2027-06-30T22:30:00Z", None, 0, None, {}, ["probebad"]))
        # Zeitpunkt eines Bads unlesbar: Seite wird neu gelesen
        neu["baeder"][0]["stand"] = "gestern"
        (d / "baeder.json").write_text(json.dumps(neu), encoding="utf-8")
        regeln[1] = (r"/baeder/musterbad$", seiten["freibaeder-beispiel/probebad"])
        aus, r, urls = lauf_main("2027-07-01T00:40")
        p.eq("baeder main (neu): unlesbarer Zeitpunkt -> Seite neu gelesen", (r, [x["stand"] for x in lies(d / "baeder.json")["baeder"]]), (None, ["2027-06-30T22:40:00Z"] * 2))
    del pausen[:]

    # erster Lauf ohne alte Datei, alle Quellen gestört: keine leere baeder.json, Lauf scheitert (wie „nichts lesbar“)
    regeln[:] = [(r"/\.rest/bath/visitorCount\?", (503, "")), (r"^https://www\.swm\.de/baeder/", (500, ""))]
    with p.ordner() as d, p.setze(b, "OUT", d), p.setze(b, "SEITEN", list(seiten)), p.setze(b, "time", zeit_ersatz), p.setze(b, "TEST", None), p.setze(sys, "argv", ["fetch_baeder.py"]):
        aus, r, urls = lauf_main("2027-07-01T00:30")
        p.eq("baeder main (erster Lauf, alles gestört): Abbruch mit Meldung, nichts geschrieben",
             (type(r), "alte Daten bleiben" in str(r), len(urls), sorted(str(x.relative_to(d)) for x in d.rglob("*"))), (SystemExit, True, 3, []))
    del pausen[:]

    # Ferien (data/ferien.json) und Feiertage: nächste besondere Tage; was die Seite eines Bades über Feiertage sagt
    regeln[:] = [(r"/\.rest/bath/visitorCount\?", lambda a: zahl["antwort"]), (r"^https://www\.swm\.de/baeder/", lambda a: seiten[a.full_url.split("/baeder/", 1)[1]])]
    satz = "<p>An Feiertagen gelten die für den jeweiligen Wochentag üblichen Öffnungszeiten. Ausnahmen gibt es nur an Heilig Abend, Silvester und Neujahr.</p>"
    seiten.update({"musterbad": bad_seite("Musterbad", [(9001, "swim", "Halle")], zeiten="<p>Mo bis So: 8 bis 22 Uhr</p>", mitte=satz),
                   "freibaeder-beispiel/probebad": bad_seite("Probebad – Freibad", [(9002, "swim", "Becken")], mitte="<p>An Feiertagen gelten eigene Öffnungszeiten.</p>")})
    with p.ordner() as d, p.setze(b, "OUT", d), p.setze(b, "SEITEN", list(seiten)), p.setze(b, "time", zeit_ersatz), p.setze(b, "TEST", None), p.setze(sys, "argv", ["fetch_baeder.py"]):
        (d / "ferien.json").write_text(json.dumps({"ferien": [{"von": "2026-12-24", "bis": "2027-01-08", "name": "Weihnachtsferien"}]}), encoding="utf-8")
        verlauf(d, {"2026-12": {"v": 1, "max": {"9001": 200}, "tage": {k: {"t": [600], "a": {"9001": [n]}} for k, n in (("2026-12-28", 90), ("2026-12-29", 70), ("2026-12-21", 20))}}})
        aus, r, urls = lauf_main("2027-01-05T10:00")
        neu = lies(d / "baeder.json")
        p.eq("baeder main (Ferien): besondere Tage von heute an", neu["besonders"],
             {"2027-01-05": [7, "Ferien"], "2027-01-06": [6, "Heilige Drei Könige"], "2027-01-07": [7, "Ferien"], "2027-01-08": [7, "Ferien"]})
        p.eq("baeder main (Ferien): Ferientage für sich, nicht beim Wochentag", (r, neu["bereiche"]["9001"]["anz"], neu["bereiche"]["9001"]["schnitt"][7][10 - b.H0], neu["bereiche"]["9001"]["schnitt"][0][10 - b.H0]),
             (None, [1, 0, 0, 0, 0, 0, 0, 2], 80.0, 20.0))
        p.eq("baeder Seite: Zeiten an Feiertagen nur, wenn die Seite die Regel nennt", [x.get("feiertage") for x in neu["baeder"]], ["wochentag", None])
    del pausen[:]

    # Seiten umgebaut: alle lesbar (Überschrift da), aber keine einzige mehr mit Öffnungszeiten, obwohl gelesene Seiten vorher
    # welche hatten – das ist kein Erfolg, sondern „format“ (sonst bliebe der Umbau unbemerkt). Ein Bad, das schon vorher keine
    # Zeiten hatte (Freibad im Winter), allein neu gelesen: Erfolg.
    regeln[:] = [(r"/\.rest/bath/visitorCount\?", lambda a: zahl["antwort"]), (r"^https://www\.swm\.de/baeder/", lambda a: seiten[a.full_url.split("/baeder/", 1)[1]])]
    seiten.update({"musterbad": bad_seite("Musterbad", [(9001, "swim", "Halle")], zeiten="<p>Mo bis So: 8 bis 22 Uhr</p>"),
                   "freibaeder-beispiel/probebad": bad_seite("Probebad – Freibad", [(9002, "swim", "Becken")])})
    zahl["antwort"] = zaehl_antwort((9001, 40, 200, "Musterbad Halle"), (9002, 0, 500, "Probebad"))
    with p.ordner() as d, p.setze(b, "OUT", d), p.setze(b, "SEITEN", list(seiten)), p.setze(b, "time", zeit_ersatz), p.setze(b, "TEST", None), p.setze(sys, "argv", ["fetch_baeder.py"]):
        lauf_main("2027-01-11T10:00")
        p.eq("baeder Seiten (1): eine mit, eine ohne Öffnungszeiten – gelungen", ds_stand("baeder-seiten"), (True, None, None, "2027-01-11T09:00:00Z", 2))
        alt = lies(d / "baeder.json")
        alt["baeder"][1]["stand"] = "gestern"                                   # nur das Freibad (ohne Zeiten) wird fällig
        (d / "baeder.json").write_text(json.dumps(alt), encoding="utf-8")
        aus, r, urls = lauf_main("2027-01-11T10:15")
        p.eq("baeder Seiten (2): nur das Bad ohne Zeiten gelesen (hatte vorher keine) – gelungen", (urls[1:], ds_stand("baeder-seiten")),
             (["/baeder/freibaeder-beispiel/probebad"], (True, None, None, "2027-01-11T09:15:00Z", 1)))
        seiten.update({k: bad_seite("Wartung", []) for k in seiten})
        aus, r, urls = lauf_main("2027-01-11T12:45")
        p.eq("baeder Seiten (3): alle gelesen, keine mehr mit Öffnungszeiten (vorher eine) – „format“, Lauf läuft durch",
             (r, len(urls), ds_stand("baeder-seiten")[:4]), (None, 3, (False, "format", None, "2027-01-11T11:45:00Z")))
        # Auswertung stürzt ab, nachdem Zählung und Seiten gelesen sind (wieder mit Zeiten): baeder.json bleibt alt – kein
        # Erfolg, sondern „intern“
        seiten.update({"musterbad": bad_seite("Musterbad", [(9001, "swim", "Halle")], zeiten="<p>Mo bis So: 8 bis 22 Uhr</p>")})
        vorher = (d / "baeder.json").read_bytes()
        with p.setze(b, "auswerten", lambda *a: 1 / 0):
            aus, r, urls = lauf_main("2027-01-11T15:30")
        p.eq("baeder main: Absturz nach gelungenem Abruf -> „intern“ (Zählung und Seiten), baeder.json unverändert",
             (type(r), len(urls), ds_stand("baeder")[:2], ds_stand("baeder-seiten")[:2], (d / "baeder.json").read_bytes() == vorher),
             (ZeroDivisionError, 3, (False, "intern"), (False, "intern"), True))
    del pausen[:]
    seiten.update({"musterbad": bad_seite("Musterbad", [(9001, "swim", "Halle")], zeiten="<p>Mo bis So: 8 bis 22 Uhr</p>"),
                   "freibaeder-beispiel/probebad": bad_seite("Probebad – Freibad", [(9002, "swim", "Becken")])})

    # Eine einzelne Seite dauerhaft unlesbar (ohne Überschrift): Sie behält ihren alten Zeitpunkt und ist alle 15 min fällig –
    # diese Nachversuche allein sind kein Versuch der Quelle (sonst wäre sie nach 30 min rot); das volle Lesen meldet Erfolg mit
    # Hinweis. Sind alle Seiten fällig und keine lesbar: „format“
    import datenstand
    with p.ordner() as d, p.setze(b, "OUT", d), p.setze(b, "SEITEN", list(seiten)), p.setze(b, "time", zeit_ersatz), p.setze(b, "TEST", None), p.setze(sys, "argv", ["fetch_baeder.py"]):
        lauf_main("2027-01-11T10:00")
        seiten["musterbad"] = "<html><body><p>kaputt</p></body></html>"
        aus, r, urls = lauf_main("2027-01-11T12:45")
        e1 = dict(datenstand_eintrag("baeder-seiten"))
        p.eq("baeder Seite ohne Überschrift (1): volles Lesen, eine unlesbar – Erfolg mit Hinweis",
             (len(urls) - 1, e1.get("ok"), e1.get("hinweis"), e1.get("serie")), (2, True, "1 von 2 Seiten nicht lesbar", 0))
        stufen = []
        for wann in ("2027-01-11T13:00", "2027-01-11T13:15", "2027-01-11T13:30", "2027-01-11T14:30"):
            aus, r, urls = lauf_main(wann)
            stufen.append((len(urls) - 1, datenstand_eintrag("baeder-seiten") == e1,
                           datenstand.stufe(datenstand_eintrag("baeder-seiten"), datetime.fromisoformat(wann).replace(tzinfo=BERLIN))))
        p.eq("baeder Seite ohne Überschrift (2): Nachversuche nur dieser Seite – kein Versuch, Eintrag unverändert, grün",
             stufen, [(1, True, "gruen")] * 4)
        seiten["freibaeder-beispiel/probebad"] = "<html><body><p>kaputt</p></body></html>"
        aus, r, urls = lauf_main("2027-01-11T15:30")
        p.eq("baeder Seite ohne Überschrift (3): beide fällig, keine lesbar – „format“",
             (len(urls) - 1, ds_stand("baeder-seiten")[:2]), (2, (False, "format")))
    # Die Bad-Seiten antworten gar nicht: nach vier in Folge gelten die übrigen als unlesbar, ohne sie zu fragen (Zeitlimit des Ablaufs)
    with p.ordner() as d, p.setze(b, "OUT", d), p.setze(b, "SEITEN", [f"bad{n}" for n in range(9)]), p.setze(b, "time", zeit_ersatz), p.setze(b, "TEST", None), \
            p.setze(sys, "argv", ["fetch_baeder.py"]), p.umgebung(BAEDER_JETZT="2027-01-11T10:00"), \
            netz(p, [(r"visitorCount", zaehl_antwort((9001, 5, 50))), (r"/baeder/bad\d$", TimeoutError("timed out"))]) as abrufe, p.still():
        b.main()
        p.eq("baeder Seiten antworten nicht: nach 4 aufgegeben, Datenstand „netz“, Zählung trotzdem gespeichert",
             (len(abrufe) - 1, ds_stand("baeder-seiten")[:2], ds_stand("baeder")[0], lies(d / "baeder.json")["letzter"]["z"]), (4, (False, "netz"), True, {"9001": 5}))
    del pausen[:]
    seiten.update({"musterbad": bad_seite("Musterbad", [(9001, "swim", "Halle")], zeiten="<p>Mo bis So: 8 bis 22 Uhr</p>"),
                   "freibaeder-beispiel/probebad": bad_seite("Probebad – Freibad", [(9002, "swim", "Becken")])})

    # Umbau über mehrere Läufe (wie die 19 Seiten der SWM als Wartungsseiten: Überschrift da, keine Öffnungszeiten). Die Seiten,
    # die Zeiten hatten, behalten ihre letzte Fassung (Zeiten bleiben sichtbar; „stand“ neu, „zeiten_stand“ = wann zuletzt
    # gelesen) – so greift der Vergleich beim nächsten Lesen wieder: Serie 2, rot. Höchstens ZEITEN_HALTEN (14) Tage, danach
    # ohne Zeiten, der Vermerk bleibt und die Quelle rot; Seiten wieder mit Zeiten: gelungen, Serie 0, kein Vermerk mehr
    import datenstand
    normal = dict(seiten)
    wartung = {k: bad_seite("Wartung", []) for k in seiten}
    with p.ordner() as d, p.setze(b, "OUT", d), p.setze(b, "SEITEN", list(seiten)), p.setze(b, "time", zeit_ersatz), p.setze(b, "TEST", None), p.setze(sys, "argv", ["fetch_baeder.py"]):
        def umbau_lauf(wann, inhalt):
            """-> (Abbruch, gelesene Seiten, (ok, Fehlerart, Serie) der Seiten im Datenstand, Stufe, {Bad: Fassung in baeder.json})"""
            seiten.update(inhalt)
            aus, r, urls = lauf_main(wann)
            e = datenstand_eintrag("baeder-seiten")
            return (r, len(urls) - 1, (e.get("ok"), e.get("fehler"), e.get("serie")), datenstand.stufe(e, datetime.fromisoformat(wann).replace(tzinfo=BERLIN)),
                    {x["k"]: x for x in lies(d / "baeder.json")["baeder"]})
        r, n, ds, stufe, bd = umbau_lauf("2027-01-11T10:00", normal)
        alt_muster = bd["musterbad"]
        p.eq("baeder Umbau (1): gelungen, Musterbad mit Zeiten", (r, n, ds, stufe, bool(alt_muster["zeiten"]), "zeiten_stand" in alt_muster), (None, 2, (True, None, 0), "gruen", True, False))
        r, n, ds, stufe, bd = umbau_lauf("2027-01-11T12:45", wartung)
        p.eq("baeder Umbau (2): Wartungsseiten -> „format“ Serie 1 (noch grün)", (r, n, ds, stufe), (None, 2, (False, "format", 1), "gruen"))
        p.eq("baeder Umbau (2): Musterbad behält seine letzte Fassung (Zeiten), neuer Stand, Vermerk", bd["musterbad"],
             {**alt_muster, "stand": "2027-01-11T11:45:00Z", "zeiten_stand": "2027-01-11T09:00:00Z"})
        p.eq("baeder Umbau (2): Freibad ohne Zeiten (hatte nie welche) – neue Fassung, kein Vermerk", (bd["probebad"]["name"], bd["probebad"]["zeiten"], "zeiten_stand" in bd["probebad"]),
             ("Wartung", [], False))
        r, n, ds, stufe, bd = umbau_lauf("2027-01-11T13:00", wartung)
        p.eq("baeder Umbau (3): 15 min später keine Seite fällig – kein Versuch, Zeiten bleiben", (n, ds, datenstand_eintrag("baeder-seiten").get("versuch"), bool(bd["musterbad"]["zeiten"])),
             (0, (False, "format", 1), "2027-01-11T11:45:00Z", True))
        r, n, ds, stufe, bd = umbau_lauf("2027-01-11T15:30", wartung)
        p.eq("baeder Umbau (4): zweiter Lauf -> Serie 2, rot; Zeiten bleiben, Vermerk unverändert", (r, n, ds, stufe, bd["musterbad"]["zeiten"], bd["musterbad"].get("zeiten_stand"), bd["musterbad"]["stand"]),
             (None, 2, (False, "format", 2), "rot", alt_muster["zeiten"], "2027-01-11T09:00:00Z", "2027-01-11T14:30:00Z"))
        r, n, ds, stufe, bd = umbau_lauf("2027-01-25T10:00", wartung)
        p.eq("baeder Umbau (5): genau 14 Tage nach dem letzten Lesen mit Zeiten – Zeiten bleiben", (ds, stufe, bd["musterbad"]["zeiten"], bd["musterbad"].get("zeiten_stand")),
             ((False, "format", 3), "rot", alt_muster["zeiten"], "2027-01-11T09:00:00Z"))
        r, n, ds, stufe, bd = umbau_lauf("2027-01-25T12:45", wartung)
        p.eq("baeder Umbau (6): älter als 14 Tage – Zeiten fallen weg (neue Fassung), Vermerk bleibt, rot", (ds, stufe, bd["musterbad"]["name"], bd["musterbad"]["zeiten"], bd["musterbad"].get("zeiten_stand")),
             ((False, "format", 4), "rot", "Wartung", [], "2027-01-11T09:00:00Z"))
        r, n, ds, stufe, bd = umbau_lauf("2027-01-25T15:30", wartung)
        p.eq("baeder Umbau (7): danach bleibt die Quelle rot (Vermerk statt Zeiten)", (n, ds, stufe, bd["musterbad"]["zeiten"]), (2, (False, "format", 5), "rot", []))
        r, n, ds, stufe, bd = umbau_lauf("2027-01-25T18:15", normal)
        p.eq("baeder Umbau (8): Seiten wieder mit Zeiten -> gelungen, Serie 0, grün; Fassung neu ohne Vermerk",
             (r, n, ds, stufe, bd["musterbad"]["zeiten"], "zeiten_stand" in bd["musterbad"], bd["musterbad"]["stand"]),
             (None, 2, (True, None, 0), "gruen", alt_muster["zeiten"], False, "2027-01-25T17:15:00Z"))
        # Rückkehr schon nach zwei Läufen (Zeiten noch behalten): ebenso gelungen, die behaltene Fassung wird ersetzt
        umbau_lauf("2027-01-25T20:50", wartung)
        r, n, ds, stufe, bd = umbau_lauf("2027-01-25T23:25", wartung)
        p.eq("baeder Umbau (9): erneut zwei Läufe Wartung -> rot, Zeiten behalten", (ds, stufe, "zeiten_stand" in bd["musterbad"]), ((False, "format", 2), "rot", True))
        r, n, ds, stufe, bd = umbau_lauf("2027-01-26T02:00", normal)
        p.eq("baeder Umbau (10): Seiten wieder mit Zeiten -> gelungen, Serie 0, kein Vermerk", (ds, stufe, "zeiten_stand" in bd["musterbad"], bd["musterbad"]["stand"]),
             ((True, None, 0), "gruen", False, "2027-01-26T01:00:00Z"))

        # nur das Freibad fällig (eigener Takt nach einem Fehler) und am Saisonende ohne Zeiten, das Hallenbad frisch mit
        # Zeiten: kein Umbau – gelungen, das Freibad ohne Zeiten und ohne Vermerk (sonst zeigte es wochenlang die Sommerzeiten)
        sommer = bad_seite("Probebad – Freibad", [(9002, "swim", "Becken")], zeiten="<p>Mo bis So: 9 bis 20 Uhr</p>")
        r, n, ds, stufe, bd = umbau_lauf("2027-01-26T04:40", {"freibaeder-beispiel/probebad": sommer})
        p.eq("baeder Freibad (1): beide mit Zeiten", (ds, bool(bd["probebad"]["zeiten"]), bool(bd["musterbad"]["zeiten"])), ((True, None, 0), True, True))
        alt = lies(d / "baeder.json")
        next(x for x in alt["baeder"] if x["k"] == "probebad")["stand"] = "gestern"          # nur das Freibad wird fällig
        (d / "baeder.json").write_text(json.dumps(alt), encoding="utf-8")
        r, n, ds, stufe, bd = umbau_lauf("2027-01-26T05:00", {"freibaeder-beispiel/probebad": normal["freibaeder-beispiel/probebad"]})
        p.eq("baeder Freibad (2): nur das Freibad gelesen, ohne Zeiten; Hallenbad frisch mit Zeiten – gelungen, kein Vermerk",
             (n, ds, bd["probebad"]["zeiten"], "zeiten_stand" in bd["probebad"], bool(bd["musterbad"]["zeiten"])), (1, (True, None, 0), [], False, True))
    del pausen[:]
    seiten.update(normal)

    # Aufruf „--test ORDNER“ mit BAEDER_OUT: alles aus Dateien, kein Netz, keine Pausen
    with p.ordner() as d:
        (d / "quelle").mkdir()
        (d / "quelle" / "zaehlung.json").write_text(json.dumps(zaehl_antwort((9002, 11, 500, "Probebad"))), encoding="utf-8")
        (d / "quelle" / "freibaeder-beispiel__probebad.html").write_text(seiten["freibaeder-beispiel/probebad"], encoding="utf-8")
        try:
            with p.setze(sys, "argv", ["fetch_baeder.py", "--test", str(d / "quelle")]), p.umgebung(BAEDER_OUT=str(d / "ziel"), BAEDER_JETZT="2027-03-28T10:00"):
                t = p.modul("fetch_baeder", neu=True)
                p.eq("baeder --test: Ordner aus Aufruf und Umgebung", (t.TEST, t.OUT), (d / "quelle", d / "ziel"))
                with p.setze(t, "SEITEN", list(seiten)), p.setze(t, "time", zeit_ersatz), netz(p, []) as abrufe, wie_von_hand(p, d):
                    aus, r = starte(p, t.main)
                neu = lies(d / "ziel" / "baeder.json")
                p.eq("baeder --test: Lauf aus Dateien", (r, abrufe, pausen, neu["letzter"], [x["k"] for x in neu["baeder"]]),
                     (None, [], [], {"zeit": "2027-03-28T08:00:00Z", "z": {"9002": 11}}, ["probebad"]))
                p.eq("baeder --test: Datenstand im Zielordner, nicht im Projekt", (ds_in(d / "ziel", "baeder"), (d / "projekt").exists()),
                     ((True, "2027-03-28T08:00:00Z"), False))
                # ohne BAEDER_OUT schreibt der Testaufruf seine Daten nach data/ (hier „das Projekt“ d/projekt) – den Datenstand nicht
                with p.setze(t, "OUT", d / "projekt" / "data"), p.setze(t, "SEITEN", list(seiten)), p.setze(t, "time", zeit_ersatz), netz(p, []), wie_von_hand(p, d):
                    aus, r = starte(p, t.main)
                p.eq("baeder --test ohne BAEDER_OUT: Daten in data/, kein Eintrag in data/quellen.json",
                     (r, sorted(str(x.relative_to(d / "projekt")) for x in (d / "projekt").rglob("*") if x.is_file())), (None, ["data/baeder.json", "data/baeder/2027-03.json"]))
        finally:
            with p.setze(sys, "argv", ["fetch_baeder.py"]), p.umgebung(BAEDER_OUT=None):
                p.modul("fetch_baeder", neu=True)                                # Modul wieder im üblichen Zustand


# ---------- fetch_programm.py
def kino_tage(tage):
    """Tagesleiste eines Films: [(Beschriftung, [Kennungen der Vorstellungen])]"""
    return '<ul class="prog-nav">' + "".join(f'<li data-performance-ids=[{",".join(ids)}]><span class="prog-nav__day">{lab}</span></li>' for lab, ids in tage) + "</ul>"


def kino_vorstellung(nr, zeit, saal="Kino 3", fassung=(), ab=None, premium=False):
    return (f'<div class="prog2__cont prog2__cont--karte" data-performance-id="{nr}" data-version=\'{json.dumps(list(fassung))}\' data-seating="[{1 if premium else 0}]">'
            + (f'<div class="prog2__time">{zeit}</div>' if zeit else "") + (f'<div class="prog2__hall-num"><div>{saal}</div></div>' if saal else "")
            + (f'<div class="prog2__price">ab <b>{ab}</b> €</div>' if ab else "") + "</div>")


def bg_tag(kopf):
    return f'<div class="program-day">\n    {kopf}\n</div>'


def bg_eintrag(titel, datum="", zeit="", ort="", rubriken=(), unter=None, pfad=None, karten=None, hinweis=None, knopf="Tickets"):
    """ein Termin im Aufbau der Programmseite (Merkmale mit „->“ wie im Original, Untertitel, Rubriken, Karten, Hinweis)"""
    return ('<div class="program-item theme-card theme-hover-bounce"\n     data-action="click->util#openUrl"\n'
            + (f'     data-util-url-param="{pfad}"\n' if pfad else "") + '>\n<div class="program"><div class="program-container"><div class="program-date">'
            + (f'<div class="event-date">\n        {datum}\n    </div>' if datum else "") + (f'<div class="time">{zeit}</div>' if zeit else "")
            + (f'<div class="location">\n   {ort}\n</div>' if ort else "") + '<div class="program-hashtags">'
            + "".join(f'<div class="hashtag hover-invert" data-action="click->filter-events#filterForTag" data-filter-events-mood-slug-param="x">\n {r}\n</div>' for r in rubriken)
            + "</div></div>" + (f'<div class="program-title">{titel}</div>' if titel is not None else "") + (f'<div class="program-subtitle">{unter}</div>' if unter is not None else "")
            + '</div><div class="program-info"><div class="program-specials">'
            + (f'<a class="program-ticket color-cta hover-invert" href="{karten}" data-action="click->filter-events#openTicketUrl">{knopf}</a>' if karten else "")
            + (f'<div class="program-extra">{hinweis}</div>' if hinweis else "") + '</div></div></div><div class="program-image"><img src="/x.png" alt=""></div></div>')


def bg_seite(*teile):
    return '<html><body><div class="program-filter"></div><div class="block-program">' + "".join(teile) + "</div></body></html>"


def pruefe_programm(p):
    pg = p.modul("fetch_programm")
    silvester = datetime(2026, 12, 31, 23, 30, tzinfo=UTC)          # in München schon der 1. Januar

    # holen, Text, Kennung
    with netz(p, [(r".", "Grüße".encode() + b"\xff")]) as abrufe:
        p.eq("programm get: UTF-8, kaputte Bytes ersetzt", pg.get("https://quelle.example/a"), "Grüße�")
    p.eq("programm get: neutrale Kennung und Sprache", (abrufe[0]["kopf"].get("user-agent"), abrufe[0]["kopf"].get("accept-language")), (pg.UA, "de-DE,de;q=0.9"))
    p.wahr("programm get: Kennung ohne Namen oder Projekt", pg.UA.startswith("Mozilla/5.0") and not re.search(r"katzinger|radar|github|python", pg.UA, re.I))
    with p.setze(pg, "MAX_BYTES", 10), netz(p, [(r"/passt$", b"x" * 10), (r"/gross$", b"x" * 11)]):
        p.eq("programm get: Antwort bis zur Obergrenze", pg.get("https://quelle.example/passt"), "x" * 10)
        p.wirft("programm get: zu große Antwort ist ein Fehler", lambda: pg.get("https://quelle.example/gross"), ValueError)
    p.eq("programm clean", [pg.clean("  <b>Gr&ouml;&szlig;e</b>\n &amp;  mehr "), pg.clean(None), pg.clean("")], ["Größe & mehr", "", ""])

    # Mathäser: Spieltage einer Eventseite
    seite = (kino_tage([("Heute", ["p1", "p2"]), ("Morgen", ["p3"]), ("Sa 02.01.", ["p4", "p9"]), ("So 15.11.", ["p5"]), ("Mo 31.02.", ["p6"]), ("irgendwann", ["p7"]), ("Di 05.01.", ["p10"])])
             + kino_tage([("Heute", ["p8"])])
             + "".join(kino_vorstellung(nr, zeit) for nr, zeit in (("p1", "20:15"), ("p2", "17:00"), ("p3", "9:30"), ("p4", "11:00"), ("p5", "12:00"), ("p6", "13:00"), ("p7", "14:00"), ("p8", "22:45"), ("p10", None))))
    with p.setze(pg, "NOW", datetime(2026, 12, 30, 10, 0, tzinfo=UTC)):
        p.eq("programm _mat_termine: je Spieltag die Zeiten (zweistellig, nach der Uhr), Jahreswechsel, unmögliche Tage entfallen", pg._mat_termine(seite), [
            (date(2026, 11, 15), ["12:00"]), (date(2026, 12, 30), ["17:00", "20:15", "22:45"]), (date(2026, 12, 31), ["09:30"]), (date(2027, 1, 2), ["11:00"]), (date(2027, 1, 5), [])])
    with p.setze(pg, "NOW", silvester):
        p.eq("programm _mat_termine: „Heute“ ist der Tag in München", [d for d, _ in pg._mat_termine(seite)][:2], [date(2027, 1, 1), date(2027, 1, 2)])
        p.eq("programm _mat_termine: leere Seite", pg._mat_termine(""), [])
        liste = ('<a href="/mm/events/detail/filmnacht"><img src="bild.jpg"></a><a href="/mm/events/detail/filmnacht" class="titel">Lange <b>Filmnacht</b></a>'
                 '<a href="/mm/events/detail/filmnacht">Lange Filmnacht</a><a href="/mm/events/detail/ueberraschung">&Uuml;berraschungsfilm</a>'
                 '<a href="/mm/events/detail/kurz">ab</a><a href="/mm/anderes">Anderes</a>')
        filmnacht = kino_tage([("Heute", ["f1"]), ("Morgen", ["f2", "f3"])]) + kino_vorstellung("f1", "20:15") + kino_vorstellung("f2", "19:00") + kino_vorstellung("f3", "9:00")
        mat = [(r"^https://www\.mathaeser\.de/mm/events$", liste), (r"/mm/events/detail/filmnacht$", filmnacht), (r"/mm/events/detail/ueberraschung$", (500, ""))]
        fest = {"ort": "Mathäser Filmpalast"}
        with netz(p, mat) as abrufe:
            p.eq("programm fetch_kinoevents: je Event ein Eintrag mit Spieltagen; gestörte Eventseite -> ohne Termine", pg.fetch_kinoevents(), [
                {"id": "mat:/mm/events/detail/filmnacht", "titel": "Lange Filmnacht", **fest, "url": "https://www.mathaeser.de/mm/events/detail/filmnacht",
                 "termine": [{"tag": "2027-01-01", "zeiten": ["20:15"]}, {"tag": "2027-01-02", "zeiten": ["09:00", "19:00"]}]},
                {"id": "mat:/mm/events/detail/ueberraschung", "titel": "Überraschungsfilm", **fest, "url": "https://www.mathaeser.de/mm/events/detail/ueberraschung", "termine": []}])
        p.eq("programm fetch_kinoevents: jede Eventseite nur einmal", len(abrufe), 3)
        alt = {"mat:/mm/events/detail/ueberraschung": {"termine": [{"tag": "2027-01-03", "zeiten": ["21:00"]}]}, "mat:/mm/events/detail/filmnacht": {"termine": [{"tag": "2027-01-09", "zeiten": []}]}}
        with netz(p, [mat[0], (r"/detail/filmnacht$", "<html>umgebaut</html>"), mat[2]]):
            p.eq("programm fetch_kinoevents: Eventseite gestört oder ohne Tage -> Termine des letzten Stands", [e["termine"] for e in pg.fetch_kinoevents(alt)],
                 [[{"tag": "2027-01-09", "zeiten": []}], [{"tag": "2027-01-03", "zeiten": ["21:00"]}]])
        with netz(p, [(r"/mm/events$", "<html>keine Events</html>")]):
            p.eq("programm fetch_kinoevents: Liste ohne Events", pg.fetch_kinoevents(), [])
        with netz(p, [(r"/mm/events$", (503, ""))]):
            p.wirft("programm fetch_kinoevents: Liste gestört ist ein Fehler", pg.fetch_kinoevents, urllib.error.HTTPError)

    # Bergson: Datum, Uhrzeit, sichere Adressen
    for roh, soll in (("Fr. 11. Dez. 2026", date(2026, 12, 11)), ("Freitag, 11. Dezember 2026", date(2026, 12, 11)), ("Mo. 1. März 2027", date(2027, 3, 1)),
                      ("Mo. 1. Maerz 2027", date(2027, 3, 1)), ("So. 6. Juni 2027", date(2027, 6, 6)), ("Do. 1. Juli 2027", date(2027, 7, 1)), ("Mi. 1. Sept. 2027", date(2027, 9, 1)),
                      ("Mi. 1. Sep. 2027", date(2027, 9, 1)), ("Di. 29. Feb. 2028", date(2028, 2, 29)), ("Mi. 31. Feb. 2027", None), ("Fr. 11. Brumaire 2026", None), ("demnächst", None), ("", None), (None, None)):
        p.eq(f"programm _datum: {roh!r}", pg._datum(roh), soll)
    for roh, soll in (("18.30 Uhr - 22.00 Uhr", ("18:30", "22:00")), ("9.00 Uhr - 10.15 Uhr", ("09:00", "10:15")), ("20:00 Uhr", ("20:00", "")), ("23.00 Uhr - 02.00 Uhr", ("23:00", "02:00")),
                      ("25.00 Uhr - 7.70 Uhr", ("", "")), ("ganztägig", ("", "")), ("", ("", "")), (None, ("", ""))):
        p.eq(f"programm _uhr: {roh!r}", pg._uhr(roh), soll)
    for roh, soll in (("https://bergson.com/event/a", "https://bergson.com/event/a"), ("https://tickets.bergson.com/k/1?x=1&amp;y=2", "https://tickets.bergson.com/k/1?x=1&y=2"),
                      ("http://bergson.com/event/a", ""), ("https://bergson.com.example.net/a", ""), ("https://evil.example/https://bergson.com/", ""), ("javascript:alert(1)", ""),
                      ("https://BERGSON.com", "https://BERGSON.com"), ("https://bergson.com:8443/a", ""), ("", ""), (None, "")):
        p.eq(f"programm _https: {roh!r}", pg._https(roh, "bergson.com", "tickets.bergson.com"), soll)

    # Bergson: Programmseite lesen
    seite = bg_seite(
        bg_tag("Freitag, 11. Dezember 2026"),
        bg_eintrag("Jazz Dinner in der Probehalle", "Fr. 11. Dez. 2026", "18.30 Uhr - 22.00 Uhr", "Probehalle", ["Jazz"], "Livemusik &amp; Essen", "/event/jazz-dinner-11-dezember-2026",
                   "https://tickets.bergson.com/de/buyingflow/tickets/1/", "Ausverkauft", knopf="Weitere Termine"),
        bg_eintrag("Bigband: <b>Am Abend</b>", "Fr. 11. Dez. 2026", "20.00 Uhr - 21.15 Uhr", "Großer Saal", ["Jazz", "Jazz", "Klassik", "Pop", "Wort", "Yoga"], "", "/event/bigband-1",
                   "https://karten.example.net/b", "Nur noch wenige <br/>Tickets verfügbar"),
        bg_tag("Samstag, 12. Dezember 2026"),
        bg_eintrag("Ohne eigenes Datum", "", "10.00 Uhr - 15.00 Uhr", pfad="/event/brunch"),
        bg_eintrag("Ohne Seite", "Sa. 12. Dez. 2026", "", "", (), None, None, "javascript:alert(1)"),
        bg_eintrag(None, "Sa. 12. Dez. 2026", "11.00 Uhr - 12.00 Uhr", pfad="/event/ohne-titel"),
        bg_eintrag("Bigband: <b>Am Abend</b>", "Fr. 11. Dez. 2026", "20.00 Uhr - 21.15 Uhr", pfad="/event/bigband-1"),       # dieselbe Kennung noch einmal
        bg_eintrag("Lange Nacht", "So. 3. Jan. 2027", "23.00 Uhr - 02.00 Uhr", "Bergson Kunstkraftwerk, Atrium", pfad="/event/nacht?x=1&amp;y=2"),
        bg_eintrag("Datum kaputt", "Mi. 31. Feb. 2027", "19.00 Uhr - 20.00 Uhr", pfad="/event/kaputt"))
    soll_bg = [
        {"id": "bg:/event/jazz-dinner-11-dezember-2026:2026-12-11:18:30", "titel": "Jazz Dinner in der Probehalle", "unter": "Livemusik & Essen", "tag": "2026-12-11", "von": "18:30", "bis": "22:00",
         "ort": "Probehalle", "rubriken": ["Jazz"], "url": "https://bergson.com/event/jazz-dinner-11-dezember-2026", "karten": "https://tickets.bergson.com/de/buyingflow/tickets/1/", "hinweis": "Ausverkauft"},
        {"id": "bg:/event/bigband-1:2026-12-11:20:00", "titel": "Bigband: Am Abend", "unter": "", "tag": "2026-12-11", "von": "20:00", "bis": "21:15", "ort": "Großer Saal",
         "rubriken": ["Jazz", "Klassik", "Pop", "Wort"], "url": "https://bergson.com/event/bigband-1", "karten": "", "hinweis": "Nur noch wenige Tickets verfügbar"},
        {"id": "bg:/event/brunch:2026-12-12:10:00", "titel": "Ohne eigenes Datum", "unter": "", "tag": "2026-12-12", "von": "10:00", "bis": "15:00", "ort": "", "rubriken": [],
         "url": "https://bergson.com/event/brunch", "karten": "", "hinweis": ""},
        {"id": "bg:ohne-seite:2026-12-12:", "titel": "Ohne Seite", "unter": "", "tag": "2026-12-12", "von": "", "bis": "", "ort": "", "rubriken": [], "url": "", "karten": "", "hinweis": ""},
        {"id": "bg:/event/nacht?x=1&y=2:2027-01-03:23:00", "titel": "Lange Nacht", "unter": "", "tag": "2027-01-03", "von": "23:00", "bis": "02:00", "ort": "Bergson Kunstkraftwerk, Atrium",
         "rubriken": [], "url": "https://bergson.com/event/nacht?x=1&y=2", "karten": "", "hinweis": ""},
        {"id": "bg:/event/kaputt:2026-12-12:19:00", "titel": "Datum kaputt", "unter": "", "tag": "2026-12-12", "von": "19:00", "bis": "20:00", "ort": "", "rubriken": [],
         "url": "https://bergson.com/event/kaputt", "karten": "", "hinweis": ""},
    ]
    p.eq("programm parse_bergson: Felder, Tag aus der Überschrift, nur sichere Adressen, Rubriken einmal (höchstens 4), ohne Titel weggelassen, Doppeltes einmal",
         pg.parse_bergson(seite), soll_bg)
    p.eq("programm parse_bergson: leere Seite, anderer Aufbau", (pg.parse_bergson(""), pg.parse_bergson("<html><div class='programm'>Konzert</div></html>"),
                                                                 pg.parse_bergson(bg_seite(bg_eintrag("Ohne Tag", "", "19.00 Uhr")))), ([], [], []))
    with netz(p, [(r"^https://bergson\.com/programm$", seite)]) as abrufe:
        p.eq("programm fetch_bergson: eine Seite, gelesen", (len(pg.fetch_bergson()), [a["url"] for a in abrufe]), (6, ["https://bergson.com/programm"]))

    # main() von Anfang bis Ende
    jan = lambda n: f"2027-01-{n:02d}"
    berg = bg_seite(bg_tag("Freitag, 1. Januar 2027"),
                    bg_eintrag("Neujahrskonzert", "Fr. 1. Jan. 2027", "11.00 Uhr - 13.00 Uhr", "Großer Saal", ["Klassik"], pfad="/event/neujahr"),
                    bg_eintrag("Abendjazz", "Fr. 1. Jan. 2027", "20.00 Uhr - 22.00 Uhr", pfad="/event/abendjazz"),
                    bg_eintrag("Frühschoppen", "Fr. 1. Jan. 2027", "10.00 Uhr - 12.00 Uhr", pfad="/event/fruehschoppen"),
                    bg_eintrag("Altjahrsabend", "Do. 31. Dez. 2026", "20.00 Uhr - 23.00 Uhr", pfad="/event/altjahr"),
                    bg_eintrag("Februarfest", "Fr. 5. Feb. 2027", "19.00 Uhr - 23.00 Uhr", pfad="/event/februar"))
    basis = [("liste", r"^https://www\.mathaeser\.de/mm/events$", liste), ("filmnacht", r"/mm/events/detail/filmnacht$", filmnacht), ("ueberraschung", r"/mm/events/detail/ueberraschung$", (500, "")),
             ("bergson", r"^https://bergson\.com/programm$", berg)]

    def lauf_main(jetzt, **anders):
        with p.setze(pg, "NOW", jetzt), netz(p, [(m, anders.get(k, a)) for k, m, a in basis]) as abrufe:
            aus, r = starte(p, pg.main)
        return aus, r, abrufe

    with p.ordner() as d, p.setze(pg, "OUT", d / "data" / "programm.json"):
        ziel = d / "data" / "programm.json"
        s1, s2, s3 = "2026-12-31T23:30:00Z", "2027-01-01T02:30:00Z", "2027-01-03T12:00:00Z"
        aus, r, abrufe = lauf_main(silvester)
        neu = lies(ziel)
        p.eq("programm main (1): läuft durch, Stand und Quellen", (r, neu["stand"], neu["quellen"]),
             (None, s1, {"kinoevents": {"ok": True, "anzahl": 2}, "bergson": {"ok": True, "anzahl": 5}}))
        p.eq("programm main (1): Kino-Events nach erstem Termin, ohne Termine am Ende", [(e["titel"], [t["tag"] for t in e["termine"]]) for e in neu["kinoevents"]],
             [("Lange Filmnacht", [jan(1), jan(2)]), ("Überraschungsfilm", [])])
        p.eq("programm main (1): Bergson nach Tag und Uhrzeit, Vergangenes (31.12.) entfällt", [(e["tag"], e["von"], e["titel"]) for e in neu["bergson"]],
             [(jan(1), "10:00", "Frühschoppen"), (jan(1), "11:00", "Neujahrskonzert"), (jan(1), "20:00", "Abendjazz"), ("2027-02-05", "19:00", "Februarfest")])
        p.eq("programm main (1): Datei kompakt, Abrufe", (ziel.read_text(encoding="utf-8").startswith('{"stand":"'), "\n" in ziel.read_text(encoding="utf-8"), len(abrufe)), (True, False, 4))
        p.wahr("programm main (1): Ausgabe nennt die Zahlen", "2 Kino-Events, 4 Termine im Bergson" in aus)
        p.eq("programm main (1): Datenstand – beide Quellen gelungen", (ds_stand("kino-events"), ds_stand("bergson")),
             ((True, None, None, s1, 2), (True, None, None, s1, 5)))

        # drei Stunden später: Bergson gestört, eine Eventseite gestört, die andere liefert wieder
        aus, r, abrufe = lauf_main(datetime(2027, 1, 1, 2, 30, tzinfo=UTC), bergson=(503, ""), filmnacht=(500, ""),
                                   ueberraschung=kino_tage([("Sa 02.01.", ["u1"])]) + kino_vorstellung("u1", "21:00"))
        neu = lies(ziel)
        p.eq("programm main (2): läuft durch, Bergson als gestört gemeldet (kurzer Fehlertext)", (r, neu["stand"], neu["quellen"]["kinoevents"], neu["quellen"]["bergson"]["ok"], len(neu["quellen"]["bergson"]["fehler"]) <= 200, "503" in neu["quellen"]["bergson"]["fehler"]),
             (None, s2, {"ok": True, "anzahl": 2}, False, True, True))
        p.eq("programm main (2): Bergson behält den letzten Stand", [e["titel"] for e in neu["bergson"]], ["Frühschoppen", "Neujahrskonzert", "Abendjazz", "Februarfest"])
        p.eq("programm main (2): gestörte Eventseite behält ihre Termine, die andere hat jetzt welche", [(e["titel"], [t["tag"] for t in e["termine"]]) for e in neu["kinoevents"]],
             [("Lange Filmnacht", [jan(1), jan(2)]), ("Überraschungsfilm", [jan(2)])])
        p.wahr("programm main (2): Fehler steht im Protokoll", "bergson FEHLER" in aus)
        p.eq("programm main (2): Datenstand – Bergson „http“ 503 (letzter Erfolg bleibt), Kino-Events gelungen",
             (ds_stand("bergson")[:4], datenstand_eintrag("bergson").get("erfolg"), ds_stand("kino-events")[:4]), ((False, "http", 503, s2), s1, (True, None, None, s2)))

        # zwei Tage später: Bergson liefert eine leere Seite (Umbau?), Mathäser ganz weg – der letzte Stand bleibt, Vergangenes fällt
        aus, r, abrufe = lauf_main(datetime(2027, 1, 3, 12, 0, tzinfo=UTC), bergson=bg_seite(), liste=TimeoutError("timed out"))
        neu = lies(ziel)
        p.eq("programm main (3): beide Quellen gestört gemeldet", (r, neu["stand"], [v["ok"] for v in neu["quellen"].values()], neu["quellen"]["bergson"]["fehler"]),
             (None, s3, [False, False], "0 Einträge gelesen (Seite geändert?) – der letzte Stand bleibt"))
        p.eq("programm main (3): nur noch Kommendes – Kino-Events ohne kommenden Spieltag entfallen",
             ([e["titel"] for e in neu["kinoevents"]], [e["titel"] for e in neu["bergson"]]), ([], ["Februarfest"]))
        import datenstand
        p.eq("programm main (3): Datenstand – Bergson „leer“ (zweiter Fehler in Folge: rot), Kino-Events „netz“",
             (ds_stand("bergson")[:4], datenstand_eintrag("bergson").get("serie"), datenstand.stufe(datenstand_eintrag("bergson"), datetime(2027, 1, 3, 12, 0, tzinfo=UTC)), ds_stand("kino-events")[:4]),
             ((False, "leer", None, s3), 2, "rot", (False, "netz", None, s3)))
        # beide Quellen gelesen, dann stürzt das Zusammenstellen der Datei ab: programm.json bleibt alt – kein Erfolg, sondern „intern“
        vorher = ziel.read_bytes()
        with p.setze(pg, "_kommend_kino", lambda *a: 1 / 0):
            aus, r, abrufe = lauf_main(datetime(2027, 1, 4, 12, 0, tzinfo=UTC))
        p.eq("programm main (4): Absturz nach dem Abruf -> Datenstand „intern“ (beide Quellen), Datei unverändert",
             (type(r), ds_stand("kino-events")[:2], ds_stand("bergson")[:2], ziel.read_bytes() == vorher), (ZeroDivisionError, (False, "intern"), (False, "intern"), True))

    # alte Datei unbrauchbar oder mit Bruchstücken: wie ein erster Lauf bzw. nur das Brauchbare
    for name, inhalt in (("kaputt", "{halb"), ("Liste", "[1]"), ("anderer Aufbau", '{"kinoevents":"x","bergson":{}}'),
                         ("Bruchstücke", json.dumps({"kinoevents": [None, {"id": "mat:x", "titel": "Alt", "termine": [{"tag": "2027-01-05"}]}, {"id": "mat:y", "titel": "Gut", "termine": [{"tag": "2027-01-05", "zeiten": []}]}],
                                                    "bergson": [None, {"id": "bg:x", "titel": "Ohne Tag"}, {"id": "bg:y", "titel": "Gut", "tag": "2027-01-06"}]}))):
        with p.ordner() as d, p.setze(pg, "OUT", d / "programm.json"):
            (d / "programm.json").write_text(inhalt, encoding="utf-8")
            aus, r, _ = lauf_main(silvester, liste=(500, ""), bergson=(500, ""))
            neu = lies(d / "programm.json")
            p.eq(f"programm main: alte Datei {name}, Quellen gestört -> nur Brauchbares bleibt", (r, [e["titel"] for e in neu["kinoevents"]], [e["titel"] for e in neu["bergson"]]),
                 (None, ["Gut"], ["Gut"]) if name == "Bruchstücke" else (None, [], []))


# ---------- fetch_kino.py
def kino_film(titel, tage, vorstellungen, orig="", start=""):
    """Film der Programmseite: Überschrift, Tagesleiste, Vorstellungen"""
    return ('<h2 class="hl--1 hidden-min-sm"><a href="/mm/film/probe" class="hl-link">' + titel + "</a></h2>"
            + (f'<div class="hl--sub">{orig}</div>' if orig else "") + (f'<p><span class="fett">Start:</span> {start}</p>' if start else "")
            + kino_tage(tage) + "".join(vorstellungen))


def preis_tabelle(zeilen):
    """Preistabelle: [(Bezeichnung, [(Preis, Anzahl Spalten), …])]"""
    return ('<table class="preise"><tr><th>Ticket</th><th>Mo–Do</th><th>Fr</th><th>Sa</th><th>So</th></tr>'
            + "".join(f"<tr><td><b>{name}</b></td>" + "".join((f'<td colspan="{n}">' if n > 1 else "<td>") + preis + "</td>" for preis, n in zellen) + "</tr>" for name, zellen in zeilen)
            + "</table>")


PREISZEILEN = [("Matinee (vor 12 Uhr)", [("6,00 €", 2), ("7,00&nbsp;€", 1), ("8,00 €", 1)]), ("Happy Hour (vor 18 Uhr)", [("9,00 €", 2), ("11,00 €", 2)]),
               ("Erwachsene", [("10,00 €", 1), ("12,00 €", 3)]), ("Late Night (ab 21:30 Uhr)", [("7,00 €", 1), ("12,00 €", 2), ("7,00 €", 1)]),
               ("Kids- &amp; Family Ticket", [("7,50 €", 2), ("8,50 €", 2)]), ("Kinder ab 18 Uhr", [("10,00 €", 4)]),
               ("Zuschlag Premium-Sessel", [("4,00 €", 4)]), ("Zuschlag (M)K6", [("2,00 €", 4)]), ("Zuschlag Dolby Cinema", [("5,00 €", 4)])]
PREISE = {"matinee": [6.0, 6.0, 7.0, 8.0], "happy": [9.0, 9.0, 11.0, 11.0], "abend": [10.0, 12.0, 12.0, 12.0], "late": [7.0, 12.0, 12.0, 7.0],
          "kind": [7.5, 7.5, 8.5, 8.5], "premium": 4.0, "k6": 2.0, "dolby": 5.0}


def kino_programm(zweiter=9):
    """Programmseite mit 12 + „zweiter“ Vorstellungen an drei Tagen (Heute, Morgen, So 03.01.)"""
    zeiten1, zeiten2 = ("11:00", "15:00", "20:00", "22:00"), ("14:00", "17:00", "20:30")
    v1 = [kino_vorstellung(f"f{n + 1}", zeiten1[n % 4], ab="12,00" if zeiten1[n % 4] == "20:00" else None, premium=zeiten1[n % 4] == "20:00") for n in range(12)]
    v2 = [kino_vorstellung(f"g{n + 1}", zeiten2[n % 3], "Kino 7") for n in range(zweiter)]
    tage = lambda k, n: [(lab, [f"{k}{i + 1}" for i in range(j * n, j * n + n)]) for j, lab in enumerate(("Heute", "Morgen", "So 03.01."))]
    return "<html><body>" + kino_film("Der letzte Fahrplan", tage("f", 4), v1) + kino_film("Beispiel im Gl&uuml;ck", tage("g", 3), v2, orig="Example") + "</body></html>"


def pruefe_kino(p):
    k = p.modul("fetch_kino")
    silvester = datetime(2026, 12, 31, 23, 30, tzinfo=UTC)          # in München schon Neujahr (Feiertag)

    with netz(p, [(r".", "Säle".encode() + b"\xff")]) as abrufe:
        p.eq("kino get: UTF-8, kaputte Bytes ersetzt", k.get("https://quelle.example/a"), "Säle�")
    p.eq("kino get: Kennung", abrufe[0]["kopf"].get("user-agent"), k.UA)
    with p.setze(k, "MAX_BYTES", 10), netz(p, [(r".", b"x" * 11)]):
        p.wirft("kino get: zu große Antwort ist ein Fehler", lambda: k.get("https://quelle.example/gross"), ValueError)
    p.eq("kino euro", [k.euro("12,99 €"), k.euro("ab 7,49"), k.euro("7,5"), k.euro("gratis"), k.euro("")], [12.99, 7.49, None, None, None])

    # Preisliste
    fest_vorher = json.dumps(k.PREISE)
    p.eq("kino preisliste: Tabelle mit Spaltenverbund", k.preisliste("<html>" + preis_tabelle(PREISZEILEN) + "</html>"), (PREISE, "gelesen"))
    pl, quelle = k.preisliste("<html>" + preis_tabelle(PREISZEILEN[:-1] + [("Zuschlag Dolby Cinema", [("45,00 €", 4)]), ("Erwachsene", [("10,00 €", 1), ("12,00 €", 2)])]) + "</html>")
    p.eq("kino preisliste: unlesbare Zeile -> feste Werte gelten, Hinweis „fest“", (quelle, pl["dolby"]), ("fest", k.PREISE["dolby"]))
    p.eq("kino preisliste: teilweise lesbar -> alle festen Werte, keine Mischung", pl, k.PREISE)
    p.eq("kino preisliste: doppelte Zeile ersetzt keine fehlende", k.preisliste("<html>" + preis_tabelle(PREISZEILEN[:-1] + [PREISZEILEN[2]]) + "</html>"), (k.PREISE, "fest"))
    for name, seite in (("ohne Tabelle", "<html><p>Preise auf Anfrage</p></html>"), ("leer", ""), ("leere Tabelle", "<table></table>")):
        p.eq("kino preisliste: " + name + " -> feste Werte", k.preisliste(seite), (k.PREISE, "fest"))
    p.eq("kino preisliste: feste Werte im Skript bleiben unberührt", json.dumps(k.PREISE), fest_vorher)

    # Feiertage (Bayern) und Preisspalte
    p.eq("kino feiertage 2027", sorted(k.feiertage(2027)), [date(2027, m, t) for m, t in (
        (1, 1), (1, 6), (3, 26), (3, 29), (5, 1), (5, 6), (5, 17), (5, 27), (8, 15), (10, 3), (11, 1), (12, 25), (12, 26))])
    p.eq("kino feiertage: Karfreitag anderer Jahre", [min(x for x in k.feiertage(j) if x.month in (3, 4)) for j in (2026, 2028, 2030, 2035, 2038)],
         [date(2026, 4, 3), date(2028, 4, 14), date(2030, 4, 19), date(2035, 3, 23), date(2038, 4, 23)])
    for name, d, start, soll in (
            ("Mittwoch", date(2027, 1, 13), None, 0), ("Freitag", date(2027, 1, 15), None, 1), ("Samstag", date(2027, 1, 16), None, 2), ("Sonntag", date(2027, 1, 17), None, 3),
            ("Feiertag am Mittwoch", date(2027, 1, 6), None, 3), ("Tag vor dem Feiertag", date(2027, 1, 5), None, 1), ("Silvester (Feiertag im nächsten Jahr)", date(2026, 12, 31), None, 1),
            ("Feiertag am Samstag", date(2027, 5, 1), None, 3), ("Karfreitag", date(2027, 3, 26), None, 3), ("Gründonnerstag", date(2027, 3, 25), None, 1),
            ("Vorpremiere eine Woche vor Start", date(2027, 2, 4), date(2027, 2, 11), 2), ("acht Tage vor Start", date(2027, 2, 3), date(2027, 2, 11), 0),
            ("Starttag", date(2027, 2, 11), date(2027, 2, 11), 2), ("Freitag der Startwoche", date(2027, 2, 12), date(2027, 2, 11), 2),
            ("Montag danach", date(2027, 2, 15), date(2027, 2, 11), 0), ("Sonntag bleibt Sonntag", date(2027, 2, 7), date(2027, 2, 11), 3),
            ("Start am Samstag: bis zum Freitag darauf", date(2027, 2, 19), date(2027, 2, 13), 2), ("Start am Samstag: Montag der Woche danach", date(2027, 2, 22), date(2027, 2, 13), 0),
            ("Start am Freitag: Montag danach", date(2027, 2, 15), date(2027, 2, 12), 0)):
        p.eq("kino spalte: " + name, k.spalte(d, start), soll)

    # Programmseite lesen
    seite = (kino_film("Der letzte Fahrplan &amp; mehr", [("Heute", ["a1", "a2", "a7"]), ("Morgen", ["a3"]), ("Sa 02.01.", ["a4"]), ("Mo 31.02.", ["a5"]), ("bald", ["a8"])], [
                 kino_vorstellung("a1", "9:30", "Kino 3", ("2d", "ov"), "7,50", True), kino_vorstellung("a2", "20:15", "MK6 Kino 6", ("atmos", "dbox", "atmos"), "12,00"),
                 kino_vorstellung("a3", "17:00", "Dolby Cinema &amp; mehr"), kino_vorstellung("a4", "22:00", None), kino_vorstellung("a5", "12:00"), kino_vorstellung("a6", "13:00"),
                 kino_vorstellung("a7", None), kino_vorstellung("a8", "14:00")], orig="The Last Timetable", start="07.01.2027")
             + '<h2 class="hl--1 hidden-min-sm">Ohne Verweis</h2>' + kino_tage([("Heute", ["b1"])]) + kino_vorstellung("b1", "18:00")
             + kino_film("Starttag gibt es nicht", [("Heute", ["c1"])], [kino_vorstellung("c1", "18:00")], start="31.02.2027")
             + kino_film("Uralter Start", [("Heute", ["c2"])], [kino_vorstellung("c2", "18:00")], start="01.01.1999"))
    gleich = {"titel": "Der letzte Fahrplan & mehr", "orig": "The Last Timetable", "start": date(2027, 1, 7)}
    p.eq("kino parse: Vorstellungen mit Tag, Saal, Technik, Preis; Unvollständiges entfällt", k.parse(seite, date(2026, 12, 30)), [
        {"id": "a1", **gleich, "d": date(2026, 12, 30), "zeit": "09:30", "saal": "Kino 3", "tech": ["2d", "ov"], "premium": True, "ab": 7.5},
        {"id": "a2", **gleich, "d": date(2026, 12, 30), "zeit": "20:15", "saal": "MK6 Kino 6", "tech": ["atmos", "dbox"], "premium": False, "ab": 12.0},
        {"id": "a3", **gleich, "d": date(2026, 12, 31), "zeit": "17:00", "saal": "Dolby Cinema & mehr", "tech": [], "premium": False, "ab": None},
        {"id": "a4", **gleich, "d": date(2027, 1, 2), "zeit": "22:00", "saal": "", "tech": [], "premium": False, "ab": None},
        {"id": "c1", "titel": "Starttag gibt es nicht", "orig": "", "start": None, "d": date(2026, 12, 30), "zeit": "18:00", "saal": "Kino 3", "tech": [], "premium": False, "ab": None},
        {"id": "c2", "titel": "Uralter Start", "orig": "", "start": None, "d": date(2026, 12, 30), "zeit": "18:00", "saal": "Kino 3", "tech": [], "premium": False, "ab": None}])
    schalt = kino_film("Schalttag", [("Di 29.02.", ["s1"]), ("Mo 20.12.", ["s2"]), ("Mi 20.10.", ["s3"])], [kino_vorstellung(x, "18:00") for x in ("s1", "s2", "s3")])
    p.eq("kino parse: 29.02. im nächsten Jahr, lange Vergangenes gilt als nächstes Jahr", [x["d"] for x in k.parse(schalt, date(2027, 12, 20))],
         [date(2028, 2, 29), date(2027, 12, 20), date(2028, 10, 20)])
    p.eq("kino parse: leere Seite, anderer Aufbau", (k.parse("", date(2027, 1, 1)), k.parse("<html><h2>Programm</h2><p>20:00 Kino 3</p></html>", date(2027, 1, 1))), ([], []))

    # Preise rechnen (eigene Preisliste, Mittwoch ohne Besonderheiten)
    mi = date(2027, 1, 13)
    v = lambda titel, zeit, ab=None, saal="Kino 3", premium=False, tech=(), d=mi, start=None: {
        "id": "x", "titel": titel, "orig": "", "d": d, "zeit": zeit, "saal": saal, "tech": list(tech), "premium": premium, "ab": ab, "start": start}
    e = lambda titel, zeit, preis, art, grund, billiger, saal="Kino 3", fassung=(), d="2027-01-13": {
        "d": d, "z": zeit, "t": titel, "o": "", "s": saal, "v": list(fassung), "p": preis, "a": art, "g": grund, "b": billiger}
    faelle = [
        (v("A", "20:00", 10.0, premium=True), e("A", "20:00", 14.0, "premium", "ab 18 Uhr", False)),                    # ab-Preis + Premium
        (v("A", "22:00", 7.0), e("A", "22:00", 7.0, "normal", "Late Night", True)),
        (v("A", "15:00", 7.5, premium=True), e("A", "15:00", 13.0, "premium", "vor 18 Uhr", True)),                     # tags: Listenpreis statt Kinderpreis
        (v("A", "10:30", 6.0), e("A", "10:30", 6.0, "normal", "Matinee", True)),
        (v("B", "20:00", 11.0), e("B", "20:00", 11.0, "normal", "ab 18 Uhr", False)),                                   # Filmzuschlag 1,00 (häufigster Abstand)
        (v("B", "19:00", 11.0), e("B", "19:00", 11.0, "normal", "ab 18 Uhr", False)),
        (v("B", "18:30", 10.5), e("B", "18:30", 10.5, "normal", "ab 18 Uhr", True)),
        (v("B", "15:00"), e("B", "15:00", 10.0, "normal", "vor 18 Uhr", True)),                                         # ohne ab-Preis: Liste + Filmzuschlag
        (v("B", "20:30"), e("B", "20:30", 11.0, "normal", "ab 18 Uhr", False)),
        (v("B", "22:15"), e("B", "22:15", 8.0, "normal", "Late Night", True)),
        (v("C", "14:00", 3.0), e("C", "14:00", 3.0, "sonder", "Sonderpreis ab", False)),                                # weit unter der Liste
        (v("C", "20:00", 15.0), e("C", "20:00", 15.0, "normal", "Sonderpreis", False)),                                 # weit über der Liste
        (v("D", "20:00", 12.0, "MK6 Kino 6", True), e("D", "20:00", 16.0, "premium", "ab 18 Uhr", False, "MK6 Kino 6")),
        (v("D", "16:00", 9.5, "MK6 Kino 6", True), e("D", "16:00", 15.0, "premium", "vor 18 Uhr", True, "MK6 Kino 6")),
        (v("D", "20:00", 15.0, "Dolby Cinema"), e("D", "20:00", 15.0, "dolby", "ab 18 Uhr", False, "Dolby Cinema")),
        (v("D", "17:00", tech=("3d", "atmos")), e("D", "17:00", None, "3d", "", False)),
        (v("D", "20:00", 10.0, tech=("2d", "atmos", "dbox", "omu", "ov")), e("D", "20:00", 10.0, "normal", "ab 18 Uhr", False, fassung=("atmos", "dbox", "omu", "ov"))),
        (v("E", "20:00", 12.0, d=date(2027, 1, 16)), e("E", "20:00", 12.0, "normal", "ab 18 Uhr", False, d="2027-01-16")),          # Samstag
        (v("E", "22:00", 7.0, d=date(2027, 1, 17)), e("E", "22:00", 7.0, "normal", "Late Night", True, d="2027-01-17")),            # Sonntag
        (v("E", "22:00", 12.0, d=date(2027, 1, 15)), e("E", "22:00", 12.0, "normal", "ab 18 Uhr", False, d="2027-01-15")),          # Freitag: spät kostet wie abends
        (v("F", "15:00", 8.5, start=date(2027, 1, 14)), e("F", "15:00", 11.0, "normal", "vor 18 Uhr", True))]                       # Vorpremiere: Samstagspreis
    out, zaehl, zuschlag = k.rechne([x for x, _ in faelle], PREISE)
    for (x, soll), ist in zip(faelle, out + [None] * len(faelle)):
        p.eq(f"kino rechne: {x['titel']} {x['d']} {x['zeit']} {x['saal']} ab {x['ab']}", ist, soll)
    p.eq("kino rechne: Filmzuschlag je Film", zuschlag, {"A": 0.0, "B": 1.0, "D": 0.0, "E": 0.0, "F": 0.0})
    p.eq("kino rechne: Zählung für das Protokoll", dict(zaehl), {"premium": 4, "normal": 14, "dolby": 1, "sonder": 1, "Sonderpreis": 1, "ohne ab-Preis": 2, "3D": 1})
    p.eq("kino rechne: nichts", [dict(x) if hasattr(x, "items") else x for x in k.rechne([], PREISE)], [[], {}, {}])

    # main() von Anfang bis Ende
    woche2 = "<html>" + kino_film("Der letzte Fahrplan", [("So 03.01.", ["f11", "f12"]), ("Do 07.01.", ["h1", "h2", "h3"])],
                                 [kino_vorstellung("f11", "20:00"), kino_vorstellung("f12", "22:00")] + [kino_vorstellung(f"h{n}", z) for n, z in ((1, "22:00"), (2, "15:00"), (3, "20:00"))]) + "</html>"
    basis = [("woche2", r"^https://www\.mathaeser\.de/mm/programm/woche-2$", woche2), ("programm", r"^https://www\.mathaeser\.de/mm/programm$", kino_programm()),
             ("preise", r"^https://www\.mathaeser\.de/mm/preise$", "<html>" + preis_tabelle(PREISZEILEN) + "</html>")]
    eigene = {**PREISE, "premium": 3.0}

    def lauf_main(argv=("fetch_kino.py",), **anders):
        with p.setze(k, "datetime", uhr(silvester)), p.setze(k, "PREISE", eigene), p.setze(sys, "argv", list(argv)), netz(p, [(m, anders.get(n, a)) for n, m, a in basis]) as abrufe:
            aus, r = starte(p, k.main)
        return aus, r, [a["url"].rsplit("/mm/", 1)[-1] for a in abrufe]

    with p.ordner() as d, p.setze(k, "OUT", d / "kino.json"):
        ziel = d / "kino.json"
        aus, r, urls = lauf_main()
        p.eq("kino main: läuft durch, drei Abrufe", (r, urls), (None, ["programm", "programm/woche-2", "preise"]))
        neu = lies(ziel)
        p.eq("kino main: Kopf der Datei", (neu["stand"], neu["preisliste"], neu["zuschlag_premium"], sorted(neu)), ("2026-12-31T23:30:00Z", "gelesen", 4.0,
                                                                                                                  ["mathaeser", "preisliste", "stand", "zuschlag_premium"]))
        m = neu["mathaeser"]
        p.eq("kino main: jede Vorstellung einmal (zweite Woche wiederholt zwei)", len(m), 24)
        p.eq("kino main: geordnet nach Tag, Zeit, Titel", [(x["d"], x["z"], x["t"]) for x in m], sorted((x["d"], x["z"], x["t"]) for x in m))
        p.eq("kino main: „Heute“ ist der Tag in München; Tage bis zur zweiten Woche", (m[0]["d"], m[0]["z"], m[-1]["d"], m[-1]["z"]), ("2027-01-01", "11:00", "2027-01-07", "22:00"))
        p.eq("kino main: Vorstellungen eines Tages", [(x["z"], x["t"], x["p"]) for x in m if x["d"] == "2027-01-02"], [
            ("11:00", "Der letzte Fahrplan", 7.0), ("14:00", "Beispiel im Glück", 11.0), ("15:00", "Der letzte Fahrplan", 11.0), ("17:00", "Beispiel im Glück", 11.0),
            ("20:00", "Der letzte Fahrplan", 16.0), ("20:30", "Beispiel im Glück", 12.0), ("22:00", "Der letzte Fahrplan", 12.0)])
        p.eq("kino main: ganzer Eintrag (Neujahr = Feiertagspreis)", next((x for x in m if (x["d"], x["z"]) == ("2027-01-01", "20:00")), None),
             {"d": "2027-01-01", "z": "20:00", "t": "Der letzte Fahrplan", "o": "", "s": "Kino 3", "v": [], "p": 16.0, "a": "premium", "g": "ab 18 Uhr", "b": False})
        p.eq("kino main: Originaltitel, Saal", [(x["o"], x["s"]) for x in m if x["t"] == "Beispiel im Glück"][:1], [("Example", "Kino 7")])
        p.eq("kino main: Datei kompakt, keine Warnung", (ziel.read_text(encoding="utf-8").startswith('{"stand":"'), "\n" in ziel.read_text(encoding="utf-8"), "::warning::" in aus), (True, False, False))
        p.eq("kino main: Datenstand gelungen", (ds_stand("kino"), datenstand_eintrag("kino").get("hinweis")), ((True, None, None, "2026-12-31T23:30:00Z", 24), None))

        # Nebenquellen fallen aus: zweite Woche fehlt, Preisliste nicht lesbar -> feste Werte mit Warnung
        aus, r, urls = lauf_main(woche2=(500, ""), preise=TimeoutError("timed out"))
        neu = lies(ziel)
        p.eq("kino main: ohne zweite Woche und Preisliste", (r, len(neu["mathaeser"]), neu["preisliste"], neu["zuschlag_premium"], "::warning::Kino: Preisliste nicht lesbar" in aus),
             (None, 21, "fest", 3.0, True))
        p.eq("kino main: ohne Preisliste – Datenstand gelungen mit Hinweis", (ds_stand("kino")[:2], datenstand_eintrag("kino").get("hinweis")),
             ((True, None), "Preisliste nicht lesbar – feste Preise"))
        aus, r, urls = lauf_main(preise="<html>Preise demnächst</html>")
        p.eq("kino main: Preisseite ohne Tabelle", (r, lies(ziel)["preisliste"], "::warning::" in aus), (None, "fest", True))
        aus, r, urls = lauf_main(woche2="", programm=kino_programm(8))
        p.eq("kino main: genau 20 Vorstellungen genügen", (r, len(lies(ziel)["mathaeser"])), (None, 20))

        # Programm fällt aus: Abbruch, alte Datei bleibt
        vorher = ziel.read_bytes()
        aus, r, urls = lauf_main(woche2="", programm=kino_programm(7))
        p.eq("kino main: 19 Vorstellungen -> Abbruch mit Meldung", (type(r), "nur 19 Vorstellungen" in str(r), "alte Datei bleibt" in str(r)), (SystemExit, True, True))
        p.eq("kino main: 19 Vorstellungen -> Datenstand „format“ (trotz Abbruch)", ds_stand("kino")[:3], (False, "format", None))
        for name, antwort, art, fehler in (("Fehlerstatus", (500, ""), urllib.error.HTTPError, ("http", 500)), ("Zeitüberschreitung", TimeoutError("timed out"), TimeoutError, ("netz", None)),
                                           ("leere Antwort", "", SystemExit, ("format", None)), ("Unsinn", "<html><body>Wartungsarbeiten</body></html>", SystemExit, ("format", None))):
            aus, r, urls = lauf_main(programm=antwort)
            p.eq(f"kino main: Programm – {name} -> Lauf scheitert, Datenstand mit Fehlerart", (type(r), ds_stand("kino")[:3]), (art, (False, *fehler)))
        p.eq("kino main: nach fünf Fehlern in Folge Serie 5, letzter Erfolg bleibt", (datenstand_eintrag("kino").get("serie"), datenstand_eintrag("kino").get("erfolg")),
             (5, "2026-12-31T23:30:00Z"))
        p.eq("kino main: nach allen Ausfällen steht die alte Datei unverändert da", (ziel.read_bytes() == vorher, sorted(x.name for x in d.iterdir())), (True, ["kino.json"]))

    # Aufruf mit lokalen Dateien (Test): kein Netz, Datum aus dem Aufruf oder von heute
    with p.ordner() as d, p.setze(k, "OUT", d / "kino.json"):
        (d / "prog.html").write_text(kino_programm(), encoding="utf-8")
        (d / "preise.html").write_text("ohne Tabelle", encoding="utf-8")
        with netz(p, []) as abrufe:
            aus, r, _ = lauf_main(("fetch_kino.py", str(d / "prog.html"), str(d / "preise.html"), "2027-01-13"))
            p.eq("kino main (Dateien): Datum aus dem Aufruf, keine Warnung", (r, sorted({x["d"] for x in lies(d / "kino.json")["mathaeser"]}), lies(d / "kino.json")["preisliste"], "::warning::" in aus),
                 (None, ["2027-01-03", "2027-01-13", "2027-01-14"], "fest", False))
            with p.setze(k, "date", kalender(date(2027, 2, 2))):
                aus, r, _ = lauf_main(("fetch_kino.py", str(d / "prog.html"), str(d / "preise.html")))
            p.eq("kino main (Dateien): ohne Datum gilt heute", (r, sorted({x["d"] for x in lies(d / "kino.json")["mathaeser"]})), (None, ["2027-01-03", "2027-02-02", "2027-02-03"]))
            p.eq("kino main (Dateien): mit ausdrücklichem QUELLEN_DATEI dort eingetragen", (ds_stand("kino")[:2], datenstand_eintrag("kino").get("hinweis")),
                 ((True, None), "Preisliste nicht lesbar – feste Preise"))
            # ohne QUELLEN_DATEI (von Hand): nichts eingetragen – nicht in data/quellen.json (hier „das Projekt“ d/projekt), nicht daneben
            (d / "kino.json").unlink()
            with wie_von_hand(p, d):
                aus, r, _ = lauf_main(("fetch_kino.py", str(d / "prog.html"), str(d / "preise.html"), "2027-01-13"))
            p.eq("kino main (Dateien) ohne QUELLEN_DATEI: Daten geschrieben, kein Datenstand", (r, (d / "projekt").exists(), sorted(x.name for x in d.iterdir())),
                 (None, False, ["kino.json", "preise.html", "prog.html"]))
        p.eq("kino main (Dateien): kein Abruf", abrufe, [])


# ---------- fetch_germering.py
def kz_film(titel, kopf, zeilen, info="Länge: 104 Min. FSK: 12"):
    """Film der Wochenansicht: kopf = {Spalte: „Di 29.12.“}, zeilen = [(Kino, {Spalte: [Zeiten]})]"""
    return ('<div class="program programmwrapper"><p class="info">' + info + "</p><h2>" + titel + "</h2><table><tr><th>Kino</th>"
            + "".join(f'<th class="time spalte{n}">{k}</th>' for n, k in kopf.items()) + "</tr>"
            + "".join('<tr class="kino-mit-startzeiten"><td class="cinema">' + kino + "</td>"
                      + "".join(f'<td class="time spalte{n}">' + "".join(f'<a class="startzeit" href="#">{z}</a>' for z in zs) + "</td>" for n, zs in sp.items()) + "</tr>"
                      for kino, sp in zeilen) + "</table></div>")


def pruefe_germering(p):
    g = p.modul("fetch_germering")
    silvester = datetime(2026, 12, 31, 23, 30, tzinfo=UTC)          # in München schon der 1. Januar

    with netz(p, [(r".", "Säle".encode() + b"\xff")]) as abrufe:
        p.eq("germering get: UTF-8, kaputte Bytes ersetzt", g.get("https://quelle.example/a"), "Säle�")
    p.eq("germering get: Kennung", abrufe[0]["kopf"].get("user-agent"), g.UA)
    with p.setze(g, "MAX_BYTES", 10), netz(p, [(r".", b"x" * 11)]):
        p.wirft("germering get: zu große Antwort ist ein Fehler", lambda: g.get("https://quelle.example/gross"), ValueError)
    p.eq("germering text", g.text(" <b>Gr&ouml;&szlig;e</b>\n &amp;<br>mehr "), "Größe & mehr")

    for roh, soll in (("Der letzte Fahrplan (MXP 3D) (Deutsch/MXP 3D)", ("Der letzte Fahrplan", ["3D"])), ("Beispiel im Glück (OmU)", ("Beispiel im Glück", ["OMU"])),
                      ("Beispiel im Glück (Englisch/OmU)", ("Beispiel im Glück", ["OMU"])), ("Beispiel im Glück (Original/2D)", ("Beispiel im Glück", ["OV"])),
                      ("Beispiel im Glück OV", ("Beispiel im Glück", ["OV"])), ("Beispiel im Glück (2D)", ("Beispiel im Glück", [])),
                      ("Beispiel im Glück (MXP 2D) (Deutsch/MXP 2D)", ("Beispiel im Glück", [])), ("  Beispiel   im Glück - ", ("Beispiel im Glück", [])),
                      ("Beispiel 3D (OV)", ("Beispiel", ["3D", "OV"])), ("", ("", []))):
        p.eq(f"germering titel_fassung: {roh!r}", g.titel_fassung(roh), soll)
    for roh, soll in (("Der letzte Fahrplan (2027)", "letzte fahrplan"), ("Die Straße & das Meer", "strasse meer"), ("THE Beispiel of A Kind", "beispiel kind"), ("", "")):
        p.eq(f"germering norm: {roh!r}", g.norm(roh), soll)
    for roh, soll in (("o.A.", 0), ("ohne Angabe", 0), ("0", 0), ("ab 12", 12), ("16", 16), ("12.", 12), (" AB 6 ", 6), ("7", None), ("", None), (None, None)):
        p.eq(f"germering fsk_zahl: {roh!r}", g.fsk_zahl(roh), soll)
    for roh, start, soll in (("01.12.", date(2026, 11, 29), date(2026, 12, 1)), ("02.01.", date(2026, 12, 29), date(2027, 1, 2)), ("1.1.", date(2026, 12, 30), date(2027, 1, 1)),
                             ("31.12.", date(2027, 1, 1), date(2026, 12, 31)), ("30.12.", date(2027, 1, 1), date(2026, 12, 30)), ("29.12.", date(2027, 1, 1), None),
                             ("15.01.", date(2027, 1, 1), date(2027, 1, 15)), ("16.01.", date(2027, 1, 1), None), ("29.02.", date(2028, 2, 27), date(2028, 2, 29)),
                             ("29.02.", date(2027, 2, 27), None), ("morgen", date(2027, 1, 1), None), ("", date(2027, 1, 1), None), (None, date(2027, 1, 1), None)):
        p.eq(f"germering tag_aus: {roh!r} um den {start}", g.tag_aus(roh, start), soll)

    # Wochenansicht lesen
    seite = ("<html>" + kz_film("Der letzte Fahrplan (OmU) &amp; mehr", {1: "Di 29.12.", 2: "Mi 30.12.", 3: "Sa 02.01.", 4: "unklar"}, [
                 ("Anderes Kino Beispielstadt", {1: ["10:00"]}), ("Cineplex Germering", {1: ["9:30", "20:15"], 2: [], 3: ["17:00"], 4: ["11:11"], 5: ["12:12"]}), ("Cineplex Anderswo", {1: ["10:00"]})])
             + kz_film("Beispiel im Gl&uuml;ck", {1: "Di 29.12."}, [("CINEPLEX GERMERING", {1: ["15:00"]})], info="FSK: ohne Angabe")
             + '<div class="program programmwrapper"><p>ohne Titel</p><table><tr class="kino-mit-startzeiten"><td class="cinema">Cineplex Germering</td></tr></table></div></html>')
    eins = {"titel": "Der letzte Fahrplan (OmU) & mehr", "dauer": 104, "fsk": 12}
    p.eq("germering lesen: nur die Zeilen des einen Kinos, Tage über den Jahreswechsel", g.lesen(seite, date(2026, 12, 29)), [
        {**eins, "tag": "2026-12-29", "zeit": "09:30"}, {**eins, "tag": "2026-12-29", "zeit": "20:15"}, {**eins, "tag": "2027-01-02", "zeit": "17:00"},
        {"titel": "Beispiel im Glück", "tag": "2026-12-29", "zeit": "15:00", "dauer": 0, "fsk": 0}])
    p.eq("germering lesen: leere Seite, anderer Aufbau", (g.lesen("", date(2027, 1, 1)), g.lesen("<html><table><tr><td>Cineplex Germering 20:00</td></tr></table></html>", date(2027, 1, 1))), ([], []))

    # Reservedatei bauen
    vorstellungen = [
        {"titel": "Der letzte Fahrplan (OmU)", "tag": "2027-01-15", "zeit": "20:00", "dauer": 104, "fsk": 12},
        {"titel": "Der letzte Fahrplan", "tag": "2027-07-15", "zeit": "20:00", "dauer": 104, "fsk": 12, "url": "https://karten.example/kauf", "saal": "Saal 2"},
        {"titel": "Der letzte Fahrplan", "tag": "2027-07-15", "zeit": "20:00", "dauer": 104, "fsk": 12},             # doppelt
        {"titel": "Der letzte Fahrplan (OmU)", "tag": "2027-07-15", "zeit": "20:00"},                                # andere Fassung zur selben Zeit: bleibt
        {"titel": "Beispiel im Glück", "tag": "2027-07-01", "zeit": "00:30", "dauer": 0, "fsk": None, "url": "http://unsicher.example/"},
        {"titel": "Doppelt gemeint", "tag": "2027-01-15", "zeit": "18:00", "dauer": 999, "fsk": 7},
        {"titel": "Beispiel im Glück", "tag": "15.01.2027", "zeit": "20:00"}, {"titel": "Beispiel im Glück", "tag": "2027-01-15", "zeit": "25:00"},
        {"titel": "Beispiel im Glück", "tag": "2027-02-30", "zeit": "20:00"}, {"titel": "(OmU)", "tag": "2027-01-15", "zeit": "20:00"}, {}]
    kino_de = [
        {"title": "Der letzte Fahrplan", "duration": 111, "fsk": 16, "genres": {"names": ["Drama"]}, "media": {"poster_url": "https://bilder.kino.de/plakat-erfunden.jpg"}},
        {"title": "Beispiel im Glück", "duration": 95, "fsk": 6, "media": {"poster_url": "https://bilder.fremd.example/plakat.jpg"}},
        {"title": "Doppelt gemeint", "media": {"poster_url": "https://bilder.kino.de/a.jpg"}}, {"title": "Doppelt gemeint (2027)", "media": {"poster_url": "https://bilder.kino.de/b.jpg"}},
        "Unsinn", {"title": None}]
    film = lambda nr, titel, dauer, fsk, genres=(), plakat="": {"type": "movie", "id": nr, "title": titel, "duration": dauer, "fsk": fsk, "genres": {"names": list(genres)},
                                                               "media": {"poster_url": plakat}}
    zeit = lambda nr, film_nr, wann, fassung=(), saal="", url=g.PROGRAMM: {"type": "showtime", "id": nr, "movie": {"type": "movie", "id": film_nr}, "showtime": wann,
                                                                         "version": list(fassung), "saal": saal, "ticket_purchase_url": url}
    p.eq("germering bauen: Filme, Zeiten in Weltzeit (Sommer/Winter), ohne Doppelte, geordnet", g.bauen(vorstellungen, kino_de, "kino-zeit.de", datetime(2027, 1, 10, 12, 0, tzinfo=UTC)), {
        "stand": "2027-01-10T12:00:00Z", "quelle": "kino-zeit.de", "name": "Cineplex Germering",
        "movies": [film("r1", "Der letzte Fahrplan", 104, 12, ["Drama"], "https://bilder.kino.de/plakat-erfunden.jpg"), film("r2", "Beispiel im Glück", 95, 6), film("r3", "Doppelt gemeint", 0, None)],
        "showtimes": [zeit("r5", "r3", "2027-01-15T17:00:00Z"), zeit("r1", "r1", "2027-01-15T19:00:00Z", ["OMU"]), zeit("r4", "r2", "2027-06-30T22:30:00Z"),
                      zeit("r2", "r1", "2027-07-15T18:00:00Z", saal="Saal 2", url="https://karten.example/kauf"), zeit("r3", "r1", "2027-07-15T18:00:00Z", ["OMU"])]})
    with p.setze(g, "datetime", uhr(silvester)):
        p.eq("germering bauen: ohne Zeitangabe die Uhr; nichts -> leer", g.bauen([], [], "probe", name="Probekino"),
             {"stand": "2026-12-31T23:30:00Z", "quelle": "probe", "name": "Probekino", "movies": [], "showtimes": []})

    # schreiben nur mit genug Vorstellungen; kommende Vorstellungen zählen
    with p.ordner() as d:
        p.eq("germering schreiben: zu wenige -> nichts", (g.schreiben(d / "r.json", {"showtimes": [1] * 9}), list(d.iterdir())), (False, []))
        p.eq("germering schreiben: ab 10", (g.schreiben(d / "r.json", {"showtimes": [1] * 10, "ä": "ö"}), lies(d / "r.json"), sorted(x.name for x in d.iterdir())),
             (True, {"showtimes": [1] * 10, "ä": "ö"}, ["r.json"]))
        p.eq("germering schreiben: eigene Untergrenze", g.schreiben(d / "s.json", {"showtimes": [1]}, mindestens=1), True)
    jetzt = datetime(2027, 1, 10, 12, 0, tzinfo=UTC)
    p.eq("germering kommende: nur Künftiges, Unsinn zählt nicht", g.kommende({"showtimes": [
        {"showtime": iso(jetzt + timedelta(hours=1))}, {"showtime": "2027-01-10T13:00:01+01:00"}, {"showtime": iso(jetzt)}, {"showtime": iso(jetzt - timedelta(hours=1))},
        {"showtime": "unsinn"}, {}, {"showtime": None}, "x"]}, jetzt), 2)
    p.eq("germering kommende: nichts", [g.kommende(x, jetzt) for x in (None, {}, {"showtimes": None})], [0, 0, 0])

    # main() von Anfang bis Ende
    spalten = {1: "Fr 01.01.", 2: "Sa 02.01.", 3: "So 03.01."}
    woche = lambda n: "<html>" + "".join(kz_film(t, spalten, [("Cineplex Germering", {k: ["15:00", "20:00"][:n if t == "Beispiel im Glück" else 2] for k in spalten})])
                                         for t in ("Der letzte Fahrplan", "Beispiel im Glück")) + "</html>"
    kommend = lambda n: {"showtimes": [{"showtime": iso(silvester + timedelta(hours=k + 1))} for k in range(n)] + [{"showtime": iso(silvester - timedelta(hours=1))}]}
    basis = [("kino_de", r"^https://kntkapi\.apps\.stroeermb\.de/api/cinema/3209/$", kommend(9)), ("plakate", r"^https://kntkapi\.apps\.stroeermb\.de/api/cinema/1081/$", {"movies": kino_de}),
             ("woche", r"^https://www\.kino-zeit\.de/kinoprogramm/ort/Germering/tag/von-01-01-2027-bis-07-01-2027$", woche(2))]

    def lauf_main(jetzt=silvester, argv=("fetch_germering.py",), **anders):
        with p.setze(g, "datetime", uhr(jetzt)), p.setze(sys, "argv", list(argv)), netz(p, [(m, anders.get(n, a)) for n, m, a in basis]) as abrufe:
            aus, r = starte(p, g.main)
        return aus, r, [re.sub(r"^https://[^/]+/", "", a["url"]).split("/")[-2 if a["url"].endswith("/") else 0] for a in abrufe]

    with p.ordner() as d, p.setze(g, "OUT", d / "kino-germering.json"):
        ziel = d / "kino-germering.json"
        aus, r, urls = lauf_main(kino_de=kommend(10))
        p.eq("germering main: kino.de liefert genug -> nur dieser Abruf, nichts geschrieben", (r, urls, ziel.exists()), (None, ["3209"], False))
        p.eq("germering main: kino.de liefert genug -> Datenstand gelungen", (ds_stand("kino-germering"), datenstand_eintrag("kino-germering").get("hinweis")),
             ((True, None, None, "2026-12-31T23:30:00Z", 10), "Reserve nicht nötig"))
        aus, r, urls = lauf_main(woche=woche(0))
        p.eq("germering main: Reserve zu dünn (6) -> Warnung, nichts geschrieben", (r, urls, ziel.exists(), "::warning::Germering" in aus), (None, ["3209", "kinoprogramm", "1081"], False, True))
        p.eq("germering main: Reserve zu dünn -> Datenstand „leer“", ds_stand("kino-germering")[:3], (False, "leer", None))
        aus, r, urls = lauf_main()
        p.eq("germering main: kino.de liefert zu wenig -> Reserve aus der Woche ab heute (Ortszeit)", (r, urls), (None, ["3209", "kinoprogramm", "1081"]))
        neu = lies(ziel)
        p.eq("germering main: Reservedatei", (neu["stand"], neu["quelle"], neu["name"], [(m["id"], m["title"], m["duration"], m["fsk"], m["media"]["poster_url"]) for m in neu["movies"]]),
             ("2026-12-31T23:30:00Z", "kino-zeit.de", "Cineplex Germering", [("r1", "Der letzte Fahrplan", 104, 12, "https://bilder.kino.de/plakat-erfunden.jpg"), ("r2", "Beispiel im Glück", 104, 12, "")]))
        p.eq("germering main: zwölf Vorstellungen, nach Zeit geordnet", [x["showtime"] for x in neu["showtimes"]],
             [f"2027-01-0{t}T{h}:00:00Z" for t in (1, 2, 3) for h in (14, 14, 19, 19)])
        p.eq("germering main: nur die Datei, kompakt", (sorted(x.name for x in d.iterdir()), "\n" in ziel.read_text(encoding="utf-8")), (["kino-germering.json"], False))
        p.eq("germering main: Reserve geschrieben -> Datenstand gelungen mit Hinweis", (ds_stand("kino-germering"), datenstand_eintrag("kino-germering").get("hinweis")),
             ((True, None, None, "2026-12-31T23:30:00Z", 12), "aus der Reserve-Quelle"))
        vorher_stand = datenstand_eintrag("kino-germering")

        # frische Reserve: kein Abruf
        vorher = ziel.read_bytes()
        aus, r, urls = lauf_main(silvester + timedelta(hours=2, minutes=29, seconds=59))
        p.eq("germering main: Reserve jünger als 2,5 h -> kein Abruf", (r, urls, ziel.read_bytes() == vorher), (None, [], True))
        p.eq("germering main: Reserve frisch -> kein Versuch im Datenstand", datenstand_eintrag("kino-germering"), vorher_stand)
        aus, r, urls = lauf_main(silvester + timedelta(hours=2, minutes=30), kino_de=(500, ""), plakate=TimeoutError("timed out"))
        neu = lies(ziel)
        p.eq("germering main: nach 2,5 h neu; kino.de gestört -> Reserve, ohne Plakate", (r, urls, neu["stand"], len(neu["showtimes"]), neu["movies"][0]["media"]["poster_url"]),
             (None, ["3209", "kinoprogramm", "1081"], "2027-01-01T02:00:00Z", 12, ""))
        # Stand aus der Zukunft oder unlesbar gilt nicht als frisch
        for name, inhalt in (("Stand in der Zukunft", json.dumps({"stand": "2027-01-01T05:00:00Z"})), ("Datei kaputt", "{halb"), ("Stand unlesbar", '{"stand":"gestern"}'), ("Liste", "[1]")):
            ziel.write_text(inhalt, encoding="utf-8")
            aus, r, urls = lauf_main(silvester + timedelta(hours=3), kino_de=kommend(20))
            p.eq(f"germering main: {name} -> es wird geprüft", (r, urls), (None, ["3209"]))
        # Quelle der Reserve fällt aus: Lauf scheitert, alte Datei bleibt
        ziel.write_bytes(vorher)
        for name, antwort, art in (("Fehlerstatus", (503, ""), urllib.error.HTTPError), ("Zeitüberschreitung", TimeoutError("timed out"), TimeoutError)):
            aus, r, urls = lauf_main(silvester + timedelta(hours=5), woche=antwort)
            p.eq(f"germering main: Wochenansicht – {name} -> Lauf scheitert, Datei bleibt", (type(r), ziel.read_bytes() == vorher), (art, True))
            p.eq(f"germering main: Wochenansicht – {name} -> Datenstand mit Fehlerart", ds_stand("kino-germering")[:3], (False, *{"Fehlerstatus": ("http", 503)}.get(name, ("netz", None))))
        aus, r, urls = lauf_main(silvester + timedelta(hours=5), woche="<html>Wartung</html>")
        p.eq("germering main: Wochenansicht ohne Inhalt -> Warnung, Datei bleibt", (r, "::warning::Germering" in aus, ziel.read_bytes() == vorher), (None, True, True))
        p.eq("germering main: Wochenansicht ohne Inhalt -> Datenstand „leer“", ds_stand("kino-germering")[:3], (False, "leer", None))
        vorher_stand = datenstand_eintrag("kino-germering")

        # Aufruf mit lokalen Dateien (Test): gibt nur aus, schreibt nichts, kein Netz
        (d / "woche.html").write_text(woche(2), encoding="utf-8")
        (d / "filme.json").write_text(json.dumps({"movies": kino_de}), encoding="utf-8")
        with netz(p, []) as abrufe:
            aus, r, _ = lauf_main(argv=("fetch_germering.py", str(d / "woche.html"), "2027-01-01", str(d / "filme.json")))
            aus2, r2, _ = lauf_main(argv=("fetch_germering.py", str(d / "woche.html"), "2027-01-01"))
        p.eq("germering main (Dateien): Ausgabe statt Datei", (r, r2, abrufe, ziel.read_bytes() == vorher, len(json.loads(aus)["showtimes"]), json.loads(aus)["movies"][0]["media"]["poster_url"],
                                                               json.loads(aus2)["movies"][0]["media"]["poster_url"]), (None, None, [], True, 12, "https://bilder.kino.de/plakat-erfunden.jpg", ""))
        p.eq("germering main (Dateien): kein Eintrag im Datenstand", datenstand_eintrag("kino-germering"), vorher_stand)


# ---------- fetch_soll.py
def gtfs(dateien):
    """Fahrplandatei (zip) aus {Name: [Zeilen als dict] oder Text}"""
    puffer = io.BytesIO()
    with zipfile.ZipFile(puffer, "w") as z:
        for name, zeilen in dateien.items():
            if not isinstance(zeilen, str):
                text = io.StringIO()
                w = csv.DictWriter(text, fieldnames=list(zeilen[0]), lineterminator="\n")
                w.writeheader()
                w.writerows(zeilen)
                zeilen = text.getvalue()
            z.writestr(name, zeilen)
    return puffer.getvalue()


def pruefe_soll(p):
    so = p.modul("fetch_soll")
    AUB, STEIG = so.HALT, so.HALT + ":1:1"                     # der Halt des Skripts; alle anderen Nummern sind erfunden
    LEI, PAS, WEST, OST, FAST = "de:00000:20:1:1", "de:00000:30:1:1", "de:00000:40:1:1", "de:00000:50:1:1", so.HALT + "0:1:1"
    halte = [{"stop_id": i, "stop_name": n} for i, n in ((AUB, "Aubing"), (STEIG, "Aubing"), (LEI, "Leienfelsstraße"), (PAS, "München-Pasing"), (WEST, "Weststadt"),
                                                          (OST, "Endhalt Ost"), (FAST, "Fast derselbe Halt"))]
    alle = dict.fromkeys(("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"), "1")
    dienst = lambda sid, von="20270101", bis="20271231", **tage: {"service_id": sid, **alle, **tage, "start_date": von, "end_date": bis}

    def feed(fahrten, kalender=None, ausnahmen=None, linien=(("r4", "S4"), ("r3", "S3")), info=True):
        """fahrten: [(Fahrt, Linie, Dienst, Ziel, [(Halt, Abfahrt[, Reihenfolge]), …])]"""
        zeiten = []
        for tid, _, _, _, weg in fahrten:
            for n, h in enumerate(weg):
                zeiten.append({"trip_id": tid, "arrival_time": h[1] if len(h) < 4 else h[3], "departure_time": h[1], "stop_id": h[0], "stop_sequence": h[2] if len(h) > 2 else n + 1})
        d = {"routes.txt": "﻿" + "route_id,route_short_name\n" + "".join(f"{a},{b}\n" for a, b in linien),
             "trips.txt": [{"route_id": l, "service_id": s, "trip_id": t, "trip_headsign": z} for t, l, s, z, _ in fahrten],
             "stops.txt": halte, "stop_times.txt": zeiten}
        if info:
            d["feed_info.txt"] = [{"feed_publisher_name": "Probe", "feed_version": "erfunden-7", "feed_end_date": "20271231"}]
        if kalender:
            d["calendar.txt"] = kalender
        if ausnahmen:
            d["calendar_dates.txt"] = [{"service_id": s, "date": t, "exception_type": a} for s, t, a in ausnahmen]
        return gtfs(d)

    fahrten = [
        ("t1", "r4", "taeglich", "Beispielziel Ost", [(WEST, "08:05:00"), (STEIG, "08:10:00"), (LEI, "08:12:00"), (OST, "08:40:00")]),
        ("t2", "r4", "werktags", "", [(AUB, "09:10:30"), (PAS, "09:15:00")]),                                    # ohne Zielangabe: Name des letzten Halts
        ("t3", "r4", "taeglich", "Weststadt", [(LEI, "08:20:00"), (STEIG, "08:22:00"), (WEST, "08:26:00")]),     # stadtauswärts
        ("t4", "r4", "taeglich", "Aubing", [(WEST, "07:00:00"), (STEIG, "07:05:00")]),                           # endet hier
        ("t5", "r3", "taeglich", "Beispielziel Ost", [(STEIG, "07:30:00"), (LEI, "07:32:00")]),                  # andere Linie
        ("t6", "r4", "nacht", "Nachtziel", [(STEIG, "24:30:00"), (LEI, "24:32:00")]),                            # nach Mitternacht
        ("t7", "r4", "taeglich", "Beispielziel Ost", [(FAST, "06:00:00"), (LEI, "06:02:00")]),                   # ähnliche Haltnummer
        ("t8", "r4", "sonder", "", [(STEIG, "13:00:00"), (PAS, "13:05:00")]),                                    # nur als Ausnahme im Kalender
        ("t9", "r4", "taeglich", "Beispielziel Ost", [(PAS, "10:05:00", 10), (WEST, "09:55:00", 2), (STEIG, "10:00:00", 9)]),      # Zeilen ungeordnet
        ("t10", "r4", "taeglich", "Beispielziel Ost", [(STEIG, "", 1, "11:00:00"), (LEI, "11:02:00", 2)]),       # nur Ankunftszeit
        ("t11", "r4", "kurz", "Beispielziel Ost", [(STEIG, "12:00:00"), (PAS, "12:05:00")])]
    kalender = [dienst("taeglich"), dienst("werktags", saturday="0", sunday="0"), dienst("nacht"), dienst("kurz", "20270114", "20270115")]
    ausnahmen = [("taeglich", "20270115", "2"), ("sonder", "20270116", "1")]
    m = lambda j, mo, t, h, mi: int(datetime(j, mo, t, h, mi, tzinfo=BERLIN).timestamp() // 60)

    p.eq("soll sekunden", [so.sekunden("08:10:00"), so.sekunden("25:10:30"), so.sekunden("00:00:00")], [29400, 90630, 0])
    p.wirft("soll sekunden: Unsinn", lambda: so.sekunden("8 Uhr"), ValueError)

    mittwoch = date(2027, 1, 13)
    d = so.auswerten(feed(fahrten, kalender, ausnahmen), mittwoch)
    p.eq("soll auswerten: Kopf", (d["quelle"], d["version"], d["gueltigBis"], sorted(d)), ("Soll-Fahrplan des MVV (offene Fahrplandaten, CC BY 4.0)", "erfunden-7", "20271231",
                                                                                          ["gueltigBis", "quelle", "tage", "version", "ziele"]))
    p.eq("soll auswerten: Ziele in der Reihenfolge des ersten Auftretens", d["ziele"], ["Nachtziel", "Beispielziel Ost", "München-Pasing"])
    p.eq("soll auswerten: Tage von gestern bis in drei Wochen", (len(d["tage"]), min(d["tage"]), max(d["tage"]), list(d["tage"]) == sorted(d["tage"])), (23, "2027-01-12", "2027-02-03", True))
    p.eq("soll auswerten: Werktag – nur Abfahrten Richtung Innenstadt, nach Zeit geordnet, Fahrt nach Mitternacht am Folgetag", d["tage"]["2027-01-13"],
         [[m(2027, 1, 13, 0, 30), 0], [m(2027, 1, 13, 8, 10), 1], [m(2027, 1, 13, 9, 10), 2], [m(2027, 1, 13, 10, 0), 1], [m(2027, 1, 13, 11, 0), 1]])
    p.eq("soll auswerten: Tag mit gestrichenem Dienst und kurz gültigem Dienst", d["tage"]["2027-01-15"], [[m(2027, 1, 15, 0, 30), 0], [m(2027, 1, 15, 9, 10), 2], [m(2027, 1, 15, 12, 0), 1]])
    p.eq("soll auswerten: Samstag mit Zusatzfahrt, ohne Werktagsfahrt", d["tage"]["2027-01-16"],
         [[m(2027, 1, 16, 0, 30), 0], [m(2027, 1, 16, 8, 10), 1], [m(2027, 1, 16, 10, 0), 1], [m(2027, 1, 16, 11, 0), 1], [m(2027, 1, 16, 13, 0), 2]])
    p.eq("soll auswerten: erster Tag enthält die Nachtfahrt vom Betriebstag davor", d["tage"]["2027-01-12"][0], [m(2027, 1, 12, 0, 30), 0])
    p.eq("soll auswerten: letzter Tag ohne die Nachtfahrt danach", [x[0] for x in d["tage"]["2027-02-03"]], [m(2027, 2, 3, h, mi) for h, mi in ((0, 30), (8, 10), (9, 10), (10, 0), (11, 0))])
    # Zeitumstellung: Abfahrten bleiben bei ihrer Ortszeit
    d = so.auswerten(feed(fahrten, kalender), date(2027, 3, 27))
    p.eq("soll auswerten: Tag der Umstellung auf Sommerzeit", [x[0] for x in d["tage"]["2027-03-28"]], [m(2027, 3, 28, h, mi) for h, mi in ((0, 30), (8, 10), (10, 0), (11, 0))])
    p.eq("soll auswerten: … 8:10 Uhr Sommerzeit ist 6:10 Uhr Weltzeit", d["tage"]["2027-03-28"][1][0], int(datetime(2027, 3, 28, 6, 10, tzinfo=UTC).timestamp() // 60))
    p.eq("soll auswerten: Nachtfahrt nach der Umstellung", d["tage"]["2027-03-29"][0], [m(2027, 3, 29, 0, 30), 0])
    d = so.auswerten(feed(fahrten, kalender), date(2027, 10, 30))
    p.eq("soll auswerten: Tag der Umstellung auf Winterzeit", [x[0] for x in d["tage"]["2027-10-31"]], [m(2027, 10, 31, h, mi) for h, mi in ((0, 30), (8, 10), (10, 0), (11, 0))])
    p.eq("soll auswerten: … 8:10 Uhr Winterzeit ist 7:10 Uhr Weltzeit", d["tage"]["2027-10-31"][1][0], int(datetime(2027, 10, 31, 7, 10, tzinfo=UTC).timestamp() // 60))

    # knappe und schiefe Fahrpläne
    eine = [("t1", "r4", "knapp", "Beispielziel Ost", [(STEIG, "08:10:00"), (LEI, "08:12:00")])]
    p.eq("soll auswerten: 20 Abfahrten genügen; ohne feed_info keine Version",
         (lambda x: (sum(len(v) for v in x["tage"].values()), x["version"], x["gueltigBis"]))(so.auswerten(feed(eine, [dienst("knapp", "20270113", "20270201")], info=False), mittwoch)), (20, "", ""))
    p.wirft("soll auswerten: 19 Abfahrten -> Abbruch", lambda: so.auswerten(feed(eine, [dienst("knapp", "20270113", "20270131")]), mittwoch), SystemExit, lambda e: "zu wenige" in str(e))
    nur_ausnahmen = so.auswerten(feed(eine, None, [("knapp", f"202701{t}", "1") for t in range(12, 32)]), mittwoch)
    p.eq("soll auswerten: Kalender nur aus Ausnahmen", (len(nur_ausnahmen["tage"]), min(nur_ausnahmen["tage"]), max(nur_ausnahmen["tage"])), (20, "2027-01-12", "2027-01-31"))
    p.wirft("soll auswerten: ohne Kalender keine Fahrten -> Abbruch", lambda: so.auswerten(feed(eine), mittwoch), SystemExit)
    p.wirft("soll auswerten: Linie fehlt -> Abbruch", lambda: so.auswerten(feed(fahrten, kalender, linien=(("r3", "S3"),)), mittwoch), SystemExit, lambda e: "S4 nicht" in str(e))
    p.wirft("soll auswerten: keine Zip-Datei", lambda: so.auswerten(b"<html>Wartung</html>", mittwoch), zipfile.BadZipFile)
    p.wirft("soll auswerten: Zip ohne Fahrplan", lambda: so.auswerten(gtfs({"liesmich.txt": "leer"}), mittwoch))

    # laden und main()
    gut = feed(fahrten, kalender, ausnahmen)
    regel = lambda antwort: [("^" + re.escape(so.URL) + "$", antwort)]
    nacht = datetime(2027, 1, 12, 23, 30, tzinfo=UTC)               # in München schon Mittwoch, der 13.

    def lauf_main(antwort, argv=("fetch_soll.py",)):
        with p.setze(so, "datetime", uhr(nacht)), p.setze(sys, "argv", list(argv)), netz(p, regel(antwort) if antwort is not None else []) as abrufe:
            aus, r = starte(p, so.main)
        return aus, r, abrufe

    with p.setze(sys, "argv", ["fetch_soll.py"]):
        with netz(p, regel((200, b"Daten", {"Last-Modified": "Mon, 11 Jan 2027 03:00:00 GMT"}))) as abrufe:
            p.eq("soll laden: Inhalt und Änderungsdatum", so.laden(), (b"Daten", "Mon, 11 Jan 2027 03:00:00 GMT"))
        p.wahr("soll laden: Kennung gesetzt", "Datenabruf" in abrufe[0]["kopf"].get("user-agent", ""))
        with netz(p, regel(b"Daten")):
            p.eq("soll laden: ohne Änderungsdatum", so.laden(), (b"Daten", None))
        with p.setze(so, "MAX_BYTES", 4), netz(p, regel(b"Daten")):
            p.wirft("soll laden: zu große Datei -> Abbruch", so.laden, SystemExit)
    with p.ordner() as d, p.setze(so, "OUT", d / "data" / "s4-soll.json"):
        ziel = d / "data" / "s4-soll.json"
        aus, r, _ = lauf_main((200, gut, {"Last-Modified": "Mon, 11 Jan 2027 03:00:00 GMT"}))
        p.eq("soll main: schreibt den Fahrplan ab heute (Ortszeit) mit Stand der Quelle", (r, lies(ziel)), (None, {**so.auswerten(gut, mittwoch), "stand": "2027-01-11"}))
        p.eq("soll main: kompakt mit Zeilenende", (ziel.read_text(encoding="utf-8").count("\n"), ziel.read_text(encoding="utf-8").endswith("}\n")), (1, True))
        p.eq("soll main: Datenstand gelungen (Anzahl Fahrten)", ds_stand("s4-soll"), (True, None, None, "2027-01-12T23:30:00Z", sum(len(v) for v in lies(ziel)["tage"].values())))
        ziel.write_text(json.dumps(lies(ziel), indent=2), encoding="utf-8")
        vorher = ziel.read_bytes()
        aus, r, _ = lauf_main((200, gut, {"Last-Modified": "Mon, 11 Jan 2027 03:00:00 GMT"}))
        p.eq("soll main: unverändert -> Datei nicht angefasst", (r, ziel.read_bytes() == vorher, "unverändert" in aus), (None, True, True))
        p.eq("soll main: unverändert -> Datenstand gelungen", ds_stand("s4-soll")[:2], (True, None))
        for name, antwort, art, fehler in (("Fehlerstatus", (500, ""), urllib.error.HTTPError, ("http", 500)), ("Zeitüberschreitung", TimeoutError("timed out"), TimeoutError, ("netz", None)),
                                           ("Unsinn", "<html>Wartung</html>", zipfile.BadZipFile, ("format", None)), ("leere Antwort", b"", zipfile.BadZipFile, ("format", None)),
                                           ("Fahrplan ohne die Linie", feed(fahrten, kalender, linien=(("r3", "S3"),)), SystemExit, ("format", None)),
                                           ("zu wenige Fahrten", feed(eine, [dienst("knapp", "20270113", "20270120")]), SystemExit, ("format", None))):
            aus, r, _ = lauf_main(antwort)
            p.eq(f"soll main: {name} -> Lauf scheitert, alte Datei bleibt", (type(r), ziel.read_bytes() == vorher), (art, True))
            p.eq(f"soll main: {name} -> Datenstand mit Fehlerart (trotz Abbruch)", ds_stand("s4-soll")[:3], (False, *fehler))
        aus, r, _ = lauf_main((200, feed(fahrten, kalender), {"Last-Modified": "irgendwann"}))
        p.eq("soll main: neuer Fahrplan ersetzt den alten; unlesbares Änderungsdatum -> kein Stand", (r, lies(ziel)), (None, so.auswerten(feed(fahrten, kalender), mittwoch)))
        # gelesen und ausgewertet, aber das Schreiben scheitert: kein Erfolg im Datenstand, sondern „intern“
        (d / "datei").write_text("kein Ordner", encoding="utf-8")
        with p.setze(so, "OUT", d / "datei" / "s4-soll.json"):
            aus, r, _ = lauf_main((200, gut, {"Last-Modified": "Mon, 11 Jan 2027 03:00:00 GMT"}))
        p.eq("soll main: Schreiben scheitert nach dem Abruf -> Datenstand „intern“", (isinstance(r, OSError), ds_stand("s4-soll")[:2]), (True, (False, "intern")))
        (d / "datei").unlink()
        (d / "lokal.zip").write_bytes(gut)
        aus, r, abrufe = lauf_main(None, ("fetch_soll.py", str(d / "lokal.zip")))
        p.eq("soll main (Datei): ohne Netz, ohne Stand", (r, abrufe, lies(ziel)), (None, [], so.auswerten(gut, mittwoch)))
        p.eq("soll main (Datei): mit ausdrücklichem QUELLEN_DATEI dort eingetragen", ds_stand("s4-soll")[:2], (True, None))
        # ohne QUELLEN_DATEI (von Hand): nichts eingetragen – nicht in data/quellen.json (hier „das Projekt“ d/projekt), nicht daneben
        ziel.unlink()
        with wie_von_hand(p, d):
            aus, r, abrufe = lauf_main(None, ("fetch_soll.py", str(d / "lokal.zip")))
        p.eq("soll main (Datei) ohne QUELLEN_DATEI: Fahrplan geschrieben, kein Datenstand", (r, ziel.exists(), (d / "projekt").exists(), sorted(x.name for x in (d / "data").iterdir())),
             (None, True, False, ["s4-soll.json"]))


# ---------- fetch_pollen.py
def pruefe_pollen(p):
    po = p.modul("fetch_pollen")
    silvester = datetime(2026, 12, 31, 23, 30, tzinfo=UTC)
    werte = {"Hasel": {"today": "0-1", "tomorrow": "1", "dayafter_to": "-1"}, "Graeser": {"today": "0", "tomorrow": " 2-3 ", "dayafter_to": "3"},
             "Beifuss": {"today": "-1", "tomorrow": "keine", "dayafter_to": "1-2"}, "Erle": {}}
    fremd = {"region_id": 10, "region_name": "Anderswo", "partregion_id": 11, "partregion_name": "Anderswo Nord", "Pollen": {"Hasel": {"today": "3", "tomorrow": "3", "dayafter_to": "3"}}}
    region = {"region_id": 120, "region_name": "Bayern", "partregion_id": 121, "partregion_name": "Allgäu/Oberbayern/Bay. Wald", "Pollen": werte}
    antwort = lambda *inhalt, ausgabe="2026-12-31 11:00 Uhr": {"name": "Probe", "last_update": ausgabe, "content": list(inhalt)}
    tage_soll = {"2026-12-31": {"Hasel": 0.5, "Gräser": 0}, "2027-01-01": {"Hasel": 1, "Gräser": 2.5}, "2027-01-02": {"Gräser": 3, "Beifuß": 1.5}}

    def lauf_main(inhalt, argv=("fetch_pollen.py",)):
        with p.setze(po, "datetime", uhr(silvester)), p.setze(sys, "argv", list(argv)), netz(p, [("^" + re.escape(po.URL) + "$", inhalt)] if inhalt is not None else []) as abrufe:
            aus, r = starte(p, po.main)
        return aus, r, abrufe

    with p.ordner() as d, p.setze(po, "OUT", d / "pollen.json"):
        ziel = d / "pollen.json"
        aus, r, abrufe = lauf_main(antwort(fremd, region))
        p.eq("pollen main: Stufen je Tag (über den Jahreswechsel), Namen mit Umlaut, Unbekanntes entfällt", (r, lies(ziel)),
             (None, {"stand": "2026-12-31T23:30:00Z", "ausgabe": "2026-12-31 11:00 Uhr", "region": "Allgäu/Oberbayern/Bay. Wald", "tage": tage_soll}))
        p.eq("pollen main: Datenstand gelungen (Anzahl Tage)", ds_stand("pollen"), (True, None, None, "2026-12-31T23:30:00Z", 3))
        p.eq("pollen main: Kennung gesetzt, Datei lesbar eingerückt mit Umlauten", ("Datenabruf" in abrufe[0]["kopf"].get("user-agent", ""), ziel.read_text(encoding="utf-8").startswith('{\n "stand"'),
                                                                                  "Gräser" in ziel.read_text(encoding="utf-8")), (True, True, True))
        nach_name = {**region, "partregion_id": 999, "partregion_name": "Oberbayern (neu geschnitten)"}
        nach_region = {**region, "partregion_id": -1, "partregion_name": "", "region_name": "Bayern gesamt"}
        for name, inhalt, soll in (("Teilregion nach Nummer hat Vorrang", antwort(nach_name, region), "Allgäu/Oberbayern/Bay. Wald"), ("sonst nach Name", antwort(fremd, nach_name), "Oberbayern (neu geschnitten)"),
                                   ("sonst die Region", antwort(fremd, nach_region), "Bayern gesamt")):
            aus, r, _ = lauf_main(inhalt)
            p.eq("pollen main: " + name, (r, lies(ziel)["region"], lies(ziel)["tage"]), (None, soll, tage_soll))
        aus, r, _ = lauf_main(antwort({**region, "Pollen": {"Hasel": {"today": "2", "tomorrow": "-1", "dayafter_to": "0"}}}, ausgabe="Stand 2027-02-28, 11 Uhr"))
        p.eq("pollen main: Tag ohne Werte fehlt; Monatswechsel", (r, lies(ziel)["tage"]), (None, {"2027-02-28": {"Hasel": 2}, "2027-03-02": {"Hasel": 0}}))
        vorher = ziel.read_bytes()
        for name, inhalt, art, text in (("Ausgabedatum fehlt", {"content": [region]}, SystemExit, "Ausgabedatum fehlt"), ("Region fehlt", antwort(fremd), SystemExit, "nicht gefunden"),
                                        ("kein Inhalt", {"last_update": "2026-12-31 11:00 Uhr"}, SystemExit, "nicht gefunden"),
                                        ("keine Werte", antwort({**region, "Pollen": {"Hasel": {"today": "-1"}}}), SystemExit, "keine Werte"),
                                        ("Region ohne Pollen", antwort({**region, "Pollen": None}), SystemExit, "keine Werte"),
                                        ("Fehlerstatus", (500, ""), urllib.error.HTTPError, ""), ("Zeitüberschreitung", TimeoutError("timed out"), TimeoutError, ""),
                                        ("Unsinn", "<html>Wartung</html>", ValueError, ""), ("leere Antwort", "", ValueError, ""), ("Liste statt Objekt", [1], Exception, "")):
            aus, r, _ = lauf_main(inhalt)
            p.eq(f"pollen main: {name} -> Lauf scheitert, alte Datei bleibt", (isinstance(r, art), text in str(r), ziel.read_bytes() == vorher), (True, True, True))
            p.eq(f"pollen main: {name} -> Datenstand mit Fehlerart (trotz Abbruch)", ds_stand("pollen")[:3],
                 (False, *{"keine Werte": ("leer", None), "Region ohne Pollen": ("leer", None), "Fehlerstatus": ("http", 500), "Zeitüberschreitung": ("netz", None)}.get(name, ("format", None))))
        with p.setze(po, "MAX_BYTES", 50):
            aus, r, _ = lauf_main(antwort(region))
        p.eq("pollen main: zu große Antwort -> Lauf scheitert, alte Datei bleibt, Datenstand „format“", (isinstance(r, ValueError), ziel.read_bytes() == vorher, ds_stand("pollen")[:3]), (True, True, (False, "format", None)))
        # Ausgabe von vorgestern: reicht nicht bis heute (in München schon der 1.1.) -> geschrieben, aber „zu_alt“
        aus, r, _ = lauf_main(antwort(region, ausgabe="2026-12-29 11:00 Uhr"))
        p.eq("pollen main: Ausgabe reicht nicht bis heute -> Datei geschrieben, Datenstand „zu_alt“", (r, max(lies(ziel)["tage"]), ds_stand("pollen")[:3]),
             (None, "2026-12-31", (False, "zu_alt", None)))
        (d / "lokal.json").write_text(json.dumps(antwort(region)), encoding="utf-8")
        aus, r, abrufe = lauf_main(None, ("fetch_pollen.py", str(d / "lokal.json")))
        p.eq("pollen main (Datei): ohne Netz", (r, abrufe, lies(ziel)["tage"]), (None, [], tage_soll))
        p.eq("pollen main (Datei): mit ausdrücklichem QUELLEN_DATEI dort eingetragen", ds_stand("pollen")[:2], (True, None))
        # ohne QUELLEN_DATEI (von Hand): nichts eingetragen – nicht in data/quellen.json (hier „das Projekt“ d/projekt), nicht daneben
        ziel.unlink()
        with wie_von_hand(p, d):
            aus, r, abrufe = lauf_main(None, ("fetch_pollen.py", str(d / "lokal.json")))
        p.eq("pollen main (Datei) ohne QUELLEN_DATEI: Daten geschrieben, kein Datenstand", (r, (d / "projekt").exists(), sorted(x.name for x in d.iterdir())),
             (None, False, ["lokal.json", "pollen.json"]))


# ---------- fetch_ferien.py
def pruefe_ferien(p):
    f = p.modul("fetch_ferien")
    neujahr = datetime(2027, 1, 1, 8, 0, tzinfo=UTC)
    p.eq("ferien Zeitraum: 400 Tage zurück bis 400 Tage voraus", (f.ZURUECK, f.VORAUS, f.bis - f.von), (400, 400, timedelta(days=800)))
    p.wahr("ferien Zeitraum: reicht so weit zurück, wie die P+R-Auswertung liest (HALTEN)", f.ZURUECK >= p.modul("fetch_pr").HALTEN)
    oh = [{"startDate": "2027-02-15", "endDate": "2027-02-19", "name": [{"language": "EN", "text": "Winter holidays"}, {"language": "DE", "text": "Frühjahrsferien"}]},
          {"startDate": "2026-12-24", "endDate": "2027-01-08", "name": [{"language": "DE", "text": "Weihnachtsferien"}]},
          {"startDate": "2026-11-02T00:00:00", "endDate": "2026-11-21T00:00:00", "name": [{"language": "DE", "text": "Schon vorbei"}]},
          {"startDate": "2028-02-06", "endDate": "2028-02-10", "name": []},
          {"startDate": "2028-02-05", "endDate": "2028-02-10", "name": [{"language": "EN", "text": "Only English"}]},
          {"startDate": "2026-11-18", "endDate": "2026-11-22", "name": None}]
    oh_soll = [{"von": "2026-11-18", "bis": "2026-11-22", "name": "Ferien"}, {"von": "2026-12-24", "bis": "2027-01-08", "name": "Weihnachtsferien"},
               {"von": "2027-02-15", "bis": "2027-02-19", "name": "Frühjahrsferien"}, {"von": "2028-02-05", "bis": "2028-02-10", "name": "Only English"}]
    fa = {"2026": [{"start": "2026-12-24T00:00Z", "end": "2027-01-08T00:00Z", "name": "weihnachtsferien bayern 2026"}, {"start": "2026-02-16T00:00Z", "end": "2026-02-20T00:00Z", "name": "winterferien bayern 2026"}],
          "2027": [{"start": "2027-05-18", "end": "2027-05-28", "name": None}, {"start": "2027-03-22T00:00Z", "end": "2027-04-02T00:00Z", "name": "osterferien bayern 2027"}], "2028": []}
    fa_soll = [{"von": "2026-12-24", "bis": "2027-01-08", "name": "Weihnachtsferien Bayern 2026"}, {"von": "2027-03-22", "bis": "2027-04-02", "name": "Osterferien Bayern 2027"},
               {"von": "2027-05-18", "bis": "2027-05-28", "name": "Ferien"}]
    oh_url, fa_url = r"^https://openholidaysapi\.org/SchoolHolidays\?", r"^https://ferien-api\.de/api/v1/holidays/BY/(\d{4})$"
    je_jahr = lambda a: fa[a.full_url[-4:]]

    def lauf_main(erste, zweite=je_jahr):
        with p.setze(f, "von", date(2026, 11, 22)), p.setze(f, "bis", date(2028, 2, 5)), p.setze(f, "datetime", uhr(neujahr)), netz(p, [(oh_url, erste), (fa_url, zweite)]) as abrufe:
            aus, r = starte(p, f.main)
        return aus, r, [a["url"] for a in abrufe]

    with netz(p, [(r".", {"ä": 1})]) as abrufe:
        p.eq("ferien get: JSON", f.get("https://quelle.example/a"), {"ä": 1})
    p.eq("ferien get: Kennung, erwartet JSON", (abrufe[0]["kopf"].get("user-agent"), abrufe[0]["kopf"].get("accept")), (f.UA["User-Agent"], "application/json"))
    with p.setze(f, "MAX_BYTES", 10), netz(p, [(r"/passt$", b"[" + b"1" * 8 + b"]"), (r"/gross$", b"[" + b"1" * 9 + b"]")]):
        p.eq("ferien get: Antwort bis zur Obergrenze", f.get("https://quelle.example/passt"), [11111111])
        p.wirft("ferien get: zu große Antwort ist ein Fehler", lambda: f.get("https://quelle.example/gross"), ValueError)
    p.eq("ferien eintrag: nur der Tag, Name höchstens 80 Zeichen, ohne Namen „Ferien“", [f.eintrag("2027-02-15T00:00:00", "2027-02-19", "x" * 500), f.eintrag("2027-02-15", "2027-02-19T00:00Z", None)],
         [{"von": "2027-02-15", "bis": "2027-02-19", "name": "x" * 80}, {"von": "2027-02-15", "bis": "2027-02-19", "name": "Ferien"}])
    p.wirft("ferien eintrag: unlesbarer Tag ist ein Fehler", lambda: f.eintrag("<b>2027</b>", "2027-02-19", "Ferien"), ValueError)
    with p.ordner() as d, p.setze(f, "OUT", d / "ferien.json"):
        ziel = d / "ferien.json"
        aus, r, urls = lauf_main(oh)
        p.eq("ferien main: erste Quelle – ein Abruf über den ganzen Zeitraum", (r, urls),
             (None, ["https://openholidaysapi.org/SchoolHolidays?countryIsoCode=DE&subdivisionCode=DE-BY&languageIsoCode=DE&validFrom=2026-11-22&validTo=2028-02-05"]))
        p.eq("ferien main: nur Ferien im Zeitraum, nach Beginn geordnet, deutscher Name", lies(ziel), {"stand": "2027-01-01T08:00:00Z", "quelle": "openholidays", "ferien": oh_soll})
        p.eq("ferien main: Datei lesbar eingerückt mit Umlauten", (ziel.read_text(encoding="utf-8").startswith('{\n "stand"'), "Frühjahrsferien" in ziel.read_text(encoding="utf-8")), (True, True))
        p.eq("ferien main: Datenstand gelungen", (ds_stand("ferien"), datenstand_eintrag("ferien").get("hinweis")), ((True, None, None, "2027-01-01T08:00:00Z", 4), None))
        for name, erste in (("Fehlerstatus", (500, "")), ("Zeitüberschreitung", TimeoutError("timed out")), ("leere Liste", []), ("anderer Aufbau", {"fehler": "x"}), ("Unsinn", "<html>"),
                            ("nichts im Zeitraum", [oh[2], oh[3]]), ("Eintrag ohne Beginn", [{"endDate": "2027-01-08"}]), ("Tag unlesbar", [oh[0], {"startDate": "2027-13-01", "endDate": "2027-13-05"}])):
            ziel.write_text("alt", encoding="utf-8")
            aus, r, urls = lauf_main(erste)
            p.eq(f"ferien main: erste Quelle – {name} -> zweite Quelle, alle Jahre des Zeitraums", (r, [u[-4:] for u in urls[1:]], lies(ziel)),
                 (None, ["2026", "2027", "2028"], {"stand": "2027-01-01T08:00:00Z", "quelle": "ferienapi", "ferien": fa_soll}))
            p.eq(f"ferien main: erste Quelle – {name} -> Datenstand gelungen über die Reserve", (ds_stand("ferien")[:2], datenstand_eintrag("ferien").get("hinweis")),
                 ((True, None), "über die Reserve-Quelle"))
        ziel.write_text("alt", encoding="utf-8")
        for name, zweite in (("Fehlerstatus", (500, "")), ("ein Jahr gestört", lambda a: (503, "") if a.full_url.endswith("2028") else je_jahr(a)), ("nichts im Zeitraum", lambda a: fa["2026"][1:]),
                             ("Unsinn", "<html>"), ("Ende unlesbar", [{"start": "2027-01-01", "end": "bald"}])):
            aus, r, urls = lauf_main((500, ""), zweite)
            p.eq(f"ferien main: beide Quellen ohne Ergebnis ({name}) -> alte Datei bleibt, Lauf endet ohne Fehler", (r, ziel.read_text(encoding="utf-8"), "alte Datei bleibt" in aus), (None, "alt", True))
            p.eq(f"ferien main: beide Quellen ohne Ergebnis ({name}) -> Datenstand mit der Fehlerart der ersten", ds_stand("ferien")[:3], (False, "http", 500))
        for name, erste, fehler in (("Zeitüberschreitung", TimeoutError("timed out"), ("netz", None)), ("nichts im Zeitraum", [oh[2]], ("leer", None)), ("Unsinn", "<html>", ("format", None))):
            aus, r, urls = lauf_main(erste, (503, ""))
            p.eq(f"ferien main: beide ohne Ergebnis, erste Quelle {name} -> Datenstand „{fehler[0]}“", (r, ds_stand("ferien")[:3]), (None, (False, *fehler)))
    # vergangene Ferien bleiben in der Datei, solange die P+R-Auswertung diese Tage liest: ein Ferientag vor 50 Tagen zählt dort weiter als „ferien“
    pr, heute = p.modul("fetch_pr"), neujahr.date()
    with p.ordner() as d, p.setze(f, "OUT", d / "ferien.json"), p.setze(f, "von", heute - timedelta(days=f.ZURUECK)), p.setze(f, "bis", heute + timedelta(days=f.VORAUS)), \
            p.setze(f, "datetime", uhr(neujahr)), netz(p, [(oh_url, oh)]), p.setze(pr, "OUT", d):
        starte(p, f.main)
        tag = heute - timedelta(days=50)                # Do 12.11.2026 in „Schon vorbei“ (2.–21.11.)
        p.eq("ferien + P+R: Ferientag vor 50 Tagen steht noch in der Datei und zählt als „ferien“, nicht als Werktag",
             (lies(d / "ferien.json")["ferien"][0]["name"], pr.tagesart(tag, pr.ferien_lesen())), ("Schon vorbei", "ferien"))


# ---------- selbsttest.py
def pruefe_selbsttest(p):
    st = p.modul("selbsttest")
    # Kennzeichen der Seite und Konto der Dienste stehen nur im Skript – von dort gelesen, damit dieser Teil sie nicht wiederholt
    quelltext = Path(st.__file__).read_text(encoding="utf-8")
    m1, m2 = re.search(r'"([^"\n]+)" not in html', quelltext), re.search(r"\\\.([a-z0-9-]+)\\\.workers\\\.dev", quelltext)
    p.wahr("selbsttest: Kennzeichen der Seite und Konto der Dienste im Skript gefunden", m1 and m2)
    if not (m1 and m2):
        return
    titel, konto = m1.group(1), m2.group(1)
    montag = datetime(2027, 1, 11, 10, 0, tzinfo=UTC)
    seite, herkunft = "https://beispiel.github.io/radar/", "https://beispiel.github.io"
    geheim = {"GH_TOKEN": "ghs_erfundenes_token_1", "HEIZUNG_PASS": "geheim-heizung-2", "LICHT_PASS": "geheim-licht-3", "WEG_PASS": "geheim-weg-4"}
    cors = {"Access-Control-Allow-Origin": herkunft, "Access-Control-Allow-Methods": "GET, OPTIONS"}
    cors_put = {**cors, "Access-Control-Allow-Methods": "GET, PUT, OPTIONS"}
    js = b"console.log('probe')"
    kopf_seite = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">'
    html = lambda kopf=kopf_seite, name=titel, v=hashlib.sha256(js).hexdigest()[:12]: f'<html><head>{kopf}<title>{name}</title><script src="js/app.js?v={v}"></script></head></html>'
    vor = lambda **k: montag - timedelta(**k)
    minute = lambda t: int(t.timestamp() // 60)
    tag = lambda n=0: (montag.astimezone(BERLIN).date() + timedelta(days=n)).isoformat()

    def s4(stand=vor(minutes=5), soll=None, db=None, kopf=cors, status=200):
        d = {"stand": ms(stand), "soll": {"version": "erfunden-7", "heute": True, "geholt": ms(vor(hours=1)), **(soll or {})},
             "db": {"ok": ms(vor(minutes=30)), "plan": ms(vor(hours=1)), "abruf": ms(vor(minutes=10)), **(db or {})}}
        return (status, d, kopf)

    def dienst(passwort, inhalt=None, mit=200, ohne=(401, "", cors)):
        def antwort(anfrage):
            kopf = {k.lower(): v for k, v in anfrage.header_items()}
            if "x-castle-pass" not in kopf:
                return ohne
            return (mit, inhalt or {"ok": True}, cors) if kopf["x-castle-pass"] == passwort else (401, "", cors)
        return antwort

    auftrag = lambda name, ergebnis="success", fertig=vor(hours=2): {"name": name, "conclusion": ergebnis, "completed_at": iso(fertig)}
    jobs = lambda *a, privat=(): {"jobs": [auftrag("takt"), auftrag("update", *a), auftrag("privat", *privat)]}
    nur = lambda *a: {"jobs": [auftrag("takt"), auftrag("update", "skipped"), auftrag("zaehlen"), *([auftrag("privat", *a)] if a else [])]}
    api = r"^https://api\.github\.com/repos/Beispiel/radar/actions/"
    adr = lambda name: rf"^https://{name}\.{re.escape(konto)}\.workers\.dev"
    import datenstand
    # Datenstand der Quellen: alle frisch (Stand im Projekt und veröffentlichte Fassung)
    frisch_eintrag = lambda k: {**datenstand.kopf(k), "versuch": iso(vor(minutes=20)), "erfolg": iso(vor(minutes=20)), "ok": True, "serie": 0}
    frische_quellen = datenstand.text({k: frisch_eintrag(k) for k in datenstand.QUELLEN})
    welt = {
        "quellen_roh": (r"^https://raw\.githubusercontent\.com/Beispiel/radar/main/data/quellen\.json$", frische_quellen),
        "quellen": (r"^https://beispiel\.github\.io/radar/data/quellen\.json$", frische_quellen),
        "seite": ("^" + re.escape(seite) + "$", html()), "js": ("^" + re.escape(seite) + r"js/app\.js\?v=[0-9a-f]{12}$", js),
        "programm": (r"/radar/data/programm\.json$", {"stand": iso(vor(hours=1))}),
        "soll": (r"/radar/data/s4-soll\.json$", {"tage": {tag(): [[minute(vor(minutes=30)), 0]], tag(7): [[minute(montag) + 7 * 1440, 0]]}}),
        **{"adr_" + n: (rf"/radar/data/{n}\.json$", {"url": f"https://{n}.{konto}.workers.dev"}) for n in ("daten", "heizung", "licht", "weg", "sauger", "musik")},
        "laeufe": (api + r"workflows/update\.yml/runs\?per_page=40$", {"workflow_runs": [{"id": 3, "status": "in_progress"}, {"id": 2, "status": "completed"}, {"id": 1, "status": "completed"}]}),
        "anstoesse": (api + r"workflows/update\.yml/runs\?event=workflow_dispatch&per_page=5$", {"workflow_runs": [{"created_at": iso(vor(hours=4))}, {"created_at": iso(vor(minutes=40))}]}),
        "jobs2": (api + r"runs/2/jobs$", nur()), "jobs1": (api + r"runs/1/jobs$", jobs()),
        "s4": (adr("daten") + "/s4$", s4()), "blob": (adr("daten") + "/blob/privat$", (401, "", cors)),
        "eigen": (adr("daten") + "/eigen/privat$", (401, "", cors_put)), "pause": (adr("daten") + "/pause/privat$", (401, "", cors_put)),
        "heizung": (adr("heizung") + "/status$", dienst(geheim["HEIZUNG_PASS"])), "licht": (adr("licht") + "/status$", dienst(geheim["LICHT_PASS"])),
        "weg": (adr("weg") + "/check$", dienst(geheim["WEG_PASS"])),
        "sauger": (adr("sauger") + "/check$", dienst(geheim["LICHT_PASS"], {"eingerichtet": True, "kontakt": ms(vor(hours=1))})),
        "musik": (adr("musik") + "/status$", dienst(geheim["LICHT_PASS"], {"verbunden": True}))}
    GRUEN = [("seite", True, "Seite erreichbar, Skripte passen"), ("veroeffentlichung", True, "Seite wird regelmäßig veröffentlicht"), ("zeitgeber", True, "Zeitgeber stößt den Abgleich an"),
             ("abgleich", True, "Datenabgleich läuft"), ("privat", True, "Abgleich der Dienste und Termine läuft"), ("s4", True, "S4-Zähler läuft"), ("speicher", True, "Datenspeicher erreichbar und geschützt"), ("eigen", True, "Eigene Daten geschützt"),
             ("freigabe", True, "Freigabe zum Schreiben nur für Pause und eigene Daten"), ("heizung", True, "Heizung: in Ordnung"), ("licht", True, "Licht: in Ordnung"),
             ("weg", True, "Arbeitsweg: in Ordnung"), ("sauger", True, "Saugroboter: in Ordnung"), ("musik", True, "Musik: in Ordnung"), ("fahrplan", True, "Soll-Fahrplan der S4 aktuell"),
             ("dbecht", True, "Echtzeit der DB (Reserve des S4-Zählers) erreichbar"), ("datenstand", True, "Datenquellen aktuell")]
    soll = lambda **neu: [(k, *neu.get(k, (ok, text))) for k, ok, text in GRUEN if neu.get(k, 1) is not None]
    texte = []                                                      # alles, was geschrieben oder ausgegeben wurde

    def lauf(anders=None, jetzt=montag, alt=None, **umgebung):
        """ein Selbsttest gegen das nachgestellte System -> (Punkte [(k, ok, text)] oder None, Rückgabe, Abrufe, Ausgabe, Datei, Ablauf-Ausgabe)"""
        env = {"GITHUB_REPOSITORY": "Beispiel/radar", "SELBSTTEST_SEITE": None, "SELBSTTEST_ANLASS": "hand", **geheim, **umgebung}
        with p.ordner() as d, p.setze(st, "OUT", d / "selbsttest.json"), p.setze(st, "datetime", uhr(jetzt)), p.umgebung(GITHUB_OUTPUT=str(d / "ausgabe.txt"), **env):
            if alt is not None:
                (d / "selbsttest.json").write_text(alt, encoding="utf-8")
            with netz(p, [(m, (anders or {}).get(k, a)) for k, (m, a) in welt.items()]) as abrufe:
                aus, r = starte(p, st.main)
            roh = (d / "selbsttest.json").read_text(encoding="utf-8") if (d / "selbsttest.json").exists() else None
            gemeldet = (d / "ausgabe.txt").read_text(encoding="utf-8") if (d / "ausgabe.txt").exists() else None
        texte.append((roh or "") + aus)
        datei = json.loads(roh) if roh and roh.startswith("{") else None
        return [(x["k"], x["ok"], x["text"]) for x in datei["punkte"]] if datei else None, r, abrufe, aus, datei, gemeldet

    # Hilfen
    with netz(p, [(r"/gut$", (200, "Grüße", {"X-Probe": "ja"})), (r"/weg$", (404, "nichts", {"X-Probe": "nein"})), (r"/aus$", TimeoutError("timed out")), (r"/gross$", b"x" * 2_000_100)]) as abrufe:
        p.eq("selbsttest holen: Status, Kopfzeilen klein, Inhalt", st.holen("https://quelle.example/gut", {"X-Eigen": "1"}), (200, {"x-probe": "ja"}, "Grüße".encode()))
        p.eq("selbsttest holen: Fehlerstatus ohne Ausnahme", st.holen("https://quelle.example/weg"), (404, {"x-probe": "nein"}, b""))
        p.eq("selbsttest holen: Netzfehler als Status 0", st.holen("https://quelle.example/aus"), (0, {}, b""))
        p.eq("selbsttest holen: höchstens 2 MB", len(st.holen("https://quelle.example/gross")[2]), 2_000_000)
    p.eq("selbsttest holen: Kennung und eigene Kopfzeile", (abrufe[0]["kopf"].get("user-agent"), abrufe[0]["kopf"].get("x-eigen")), (st.UA, "1"))

    # Weiterleitungen: mit Passwort oder Zugang in der Kopfzeile nie folgen, ohne schon (nachgestellt ist die unterste Ebene von
    # urllib – so entscheidet der Opener des Skripts selbst)
    def umgeleitet(kopf, code=302):
        gefragt = []

        def https_open(_handler, anfrage):
            gefragt.append(anfrage.full_url)
            k = email.message.Message()
            k["Location"] = "https://fremd.example/sammeln"
            erste = len(gefragt) == 1
            antwort = urllib.response.addinfourl(io.BytesIO(b"{}"), k if erste else email.message.Message(), anfrage.full_url, code if erste else 200)
            antwort.msg = "nachgestellt"
            return antwort

        with p.setze(urllib.request.HTTPSHandler, "https_open", https_open):
            return st.holen("https://quelle.example/a", kopf)[0], gefragt

    direkt, weiter = ["https://quelle.example/a"], ["https://quelle.example/a", "https://fremd.example/sammeln"]
    p.eq("selbsttest holen: Weiterleitung mit Passwort – nicht gefolgt, der Status bleibt sichtbar", [umgeleitet({"Origin": herkunft, "X-Castle-Pass": "x"}, c) for c in (301, 302, 303, 307, 308)],
         [(c, direkt) for c in (301, 302, 303, 307, 308)])
    p.eq("selbsttest holen: Weiterleitung mit Zugang zu den Abläufen – nicht gefolgt", umgeleitet({"Authorization": "Bearer x"}), (302, direkt))
    p.eq("selbsttest holen: Weiterleitung ohne Geheimnis – gefolgt", [umgeleitet(None), umgeleitet({"Origin": herkunft})], [(200, weiter)] * 2)
    p.eq("selbsttest json_von", [st.json_von(b'{"a":1}'), st.json_von(b"kaputt"), st.json_von(b"")], [{"a": 1}, None, None])
    p.eq("selbsttest json_von: nur Objekte", [st.json_von(x) for x in (b'[{"a":1}]', b"[]", b"7", b'"x"', b"null", b"true")], [None] * 6)
    p.eq("selbsttest alter_h", [st.alter_h("2027-01-11T09:00:00Z", montag), st.alter_h("2027-01-11T09:30:00+01:00", montag), st.alter_h("gestern", montag), st.alter_h(None, montag),
                                st.alter_h("2027-01-11T09:00:00", montag)], [1.0, 1.5, None, None, None])

    # alles in Ordnung
    punkte, r, abrufe, aus, datei, gemeldet = lauf()
    p.eq("selbsttest grün: alle Punkte", punkte, GRUEN)
    p.eq("selbsttest grün: Datei, Rückgabe, Meldung an den Ablauf", (datei and (datei["t"], datei["ok"], sorted(datei)), r, gemeldet, "17 von 17" in aus),
         (("2027-01-11T10:00:00Z", True, ["ok", "punkte", "t"]), 0, "geprueft=1\n", True))
    p.eq("selbsttest grün: Passwörter nur an den jeweils eigenen Dienst", sorted({(re.match(r"https://([^./]+)", a["url"]).group(1), a["kopf"]["x-castle-pass"]) for a in abrufe if "x-castle-pass" in a["kopf"]}),
         sorted([("heizung", geheim["HEIZUNG_PASS"]), ("licht", geheim["LICHT_PASS"]), ("weg", geheim["WEG_PASS"]), ("sauger", geheim["LICHT_PASS"]), ("musik", geheim["LICHT_PASS"])]))
    p.eq("selbsttest grün: Zugang zu den Abläufen nur an GitHub", ({a["url"].split("/")[2] for a in abrufe if "authorization" in a["kopf"]}, {a["kopf"]["authorization"] for a in abrufe if "authorization" in a["kopf"]}),
         ({"api.github.com"}, {"Bearer " + geheim["GH_TOKEN"]}))
    p.eq("selbsttest grün: Dienste werden als die Seite gefragt", {a["kopf"].get("origin") for a in abrufe if ".workers.dev" in a["url"]}, {herkunft})
    p.eq("selbsttest grün: Stand des S4-Zählers und Soll-Fahrplan je nur einmal geholt",
         (sum(1 for a in abrufe if a["url"].endswith("/s4")), sum(1 for a in abrufe if a["url"].endswith("data/s4-soll.json"))), (1, 1))

    # je ein Fehler -> genau dieser Punkt mit neutralem Text
    ohne_seite = dict(veroeffentlichung=None, s4=None, speicher=(False, "Datenspeicher: Adresse fehlt"), eigen=None, freigabe=None, heizung=None, licht=None, weg=None, sauger=None, musik=None,
                      fahrplan=(False, "S4-Zähler kennt den Soll-Fahrplan nicht"), dbecht=(False, "S4-Zähler bekommt keine Echtzeit der DB (Reserve) mehr"))
    alt_text = (False, "Seite wurde länger nicht neu veröffentlicht")
    schutz = lambda n: (False, n + ": Schutz oder Freigabe für die Seite stimmt nicht")
    spe, eig, frei = (False, "Datenspeicher: Schutz oder Freigabe für die Seite stimmt nicht"), (False, "Datenspeicher (eigene Daten): Schutz oder Freigabe für die Seite stimmt nicht"), (False, "Datenspeicher: Freigabe zum Schreiben stimmt nicht")
    veraltet = (False, "Soll-Fahrplan der S4 veraltet (Ablauf „Soll-Fahrplan der S4 holen“ prüfen)")
    holt_nicht, kein_plan, kein_echt = (False, "S4-Zähler holt den Soll-Fahrplan nicht mehr"), (False, "S4-Zähler bekommt den Fahrplan der DB (Reserve) nicht mehr"), (False, "S4-Zähler bekommt keine Echtzeit der DB (Reserve) mehr")
    fremd = (False, "Heizung: Adresse des Dienstes auf der Seite ist unerwartet")
    priv_rot, priv_lang = (False, "Abgleich der Dienste und Termine zuletzt gescheitert"), (False, "Abgleich der Dienste und Termine lief länger nicht")
    leer_tage = {"tage": {tag(7): [[1, 0]], tag(-1): [[minute(vor(hours=24)), 0]], tag(): [[minute(montag) + 120, 0]]}}
    faelle = [
        ("Seite gestört", {"seite": (500, "")}, {}, dict(seite=(False, "Seite nicht erreichbar"), **ohne_seite)),
        ("Seite ohne Kennzeichen", {"seite": html(name="Andere Seite")}, {}, dict(seite=(False, "Seite nicht erreichbar"), **ohne_seite)),
        ("Seite ohne Schutzregel", {"seite": html(kopf="")}, {}, dict(seite=(False, "Seite ohne Schutzregel (CSP)"), **ohne_seite)),
        ("Skript passt nicht", {"js": b"anderes"}, {}, dict(seite=(False, "Seite: Skript passt nicht zur Seite (js/app.js)"))),
        ("Skript fehlt", {"js": (404, "")}, {}, dict(seite=(False, "Seite: Skript passt nicht zur Seite (js/app.js)"))),
        ("Daten 8 h alt", {"programm": {"stand": iso(vor(hours=8))}}, {}, dict(veroeffentlichung=alt_text)),
        ("Daten knapp unter 8 h alt", {"programm": {"stand": iso(vor(hours=7, minutes=59))}}, {}, {}),
        ("Daten fehlen", {"programm": (404, "")}, {}, dict(veroeffentlichung=alt_text)), ("Daten unlesbar", {"programm": "kaputt"}, {}, dict(veroeffentlichung=alt_text)),
        *[("fremde Adresse " + u, {"adr_heizung": {"url": u}}, {}, dict(heizung=fremd)) for u in (
            "https://heizung.fremd.example", f"https://heizung.{konto}.workers.dev/pfad", f"http://heizung.{konto}.workers.dev", f"https://heizung.{konto}.workers.dev.fremd.example",
            f"https://a.b.{konto}.workers.dev")],
        ("Dienst nicht eingerichtet", {"adr_heizung": (404, "")}, {}, dict(heizung=None)),
        ("Speicher mit fremder Adresse", {"adr_daten": {"url": "https://daten.fremd.example"}}, {}, {k: v for k, v in ohne_seite.items() if k in ("s4", "speicher", "eigen", "freigabe", "fahrplan", "dbecht")}),
        ("kein Zugang zu den Abläufen", {}, {"GH_TOKEN": None}, dict(zeitgeber=None, privat=None, abgleich=(False, "Datenabgleich nicht prüfbar (kein Zugang zu den Abläufen)"))),
        ("Abläufe nicht lesbar", {"laeufe": (500, "")}, {}, dict(zeitgeber=None, privat=None, abgleich=(False, "Datenabgleich nicht prüfbar (Abläufe nicht lesbar)"))),
        ("Zeitgeber 2,5 h still", {"anstoesse": {"workflow_runs": [{"created_at": iso(vor(hours=2, minutes=30))}]}}, {}, dict(zeitgeber=(False, "Zeitgeber stößt den Abgleich nicht mehr an"))),
        ("Zeitgeber knapp unter 2,5 h", {"anstoesse": {"workflow_runs": [{"created_at": iso(vor(hours=2, minutes=29))}]}}, {}, {}),
        ("Anstöße nicht lesbar", {"anstoesse": (500, "")}, {}, dict(zeitgeber=(False, "Zeitgeber stößt den Abgleich nicht mehr an"))),
        ("Abgleich gescheitert", {"jobs1": jobs("failure")}, {}, dict(abgleich=(False, "Datenabgleich zuletzt gescheitert"))),
        ("Abgleich über 6 h her", {"jobs1": jobs("success", vor(hours=6, minutes=1))}, {}, dict(abgleich=(False, "Datenabgleich lief länger nicht"))),
        ("Abgleich genau 6 h her", {"jobs1": jobs("success", vor(hours=6))}, {}, {}),
        ("nur übersprungene Läufe", {"jobs1": (500, "")}, {}, dict(abgleich=(False, "Datenabgleich lief länger nicht"), privat=priv_lang)),
        ("Dienste und Termine gescheitert", {"jobs2": nur("failure", vor(minutes=30))}, {}, dict(privat=priv_rot)),
        ("Dienste und Termine vor 4 h gescheitert, danach grün", {"jobs2": nur("success", vor(minutes=30)), "jobs1": jobs(privat=("failure", vor(hours=4)))}, {}, dict(privat=priv_rot)),
        ("Dienste und Termine vor über 4 h gescheitert, danach grün", {"jobs2": nur("success", vor(minutes=30)), "jobs1": jobs(privat=("failure", vor(hours=4, minutes=1)))}, {}, {}),
        ("Dienste und Termine genau 8 h her", {"jobs1": jobs(privat=("success", vor(hours=8)))}, {}, {}),
        ("Dienste und Termine über 8 h her", {"jobs1": jobs(privat=("success", vor(hours=8, minutes=1)))}, {}, dict(privat=priv_lang)),
        ("Dienste und Termine immer übersprungen", {"jobs1": jobs(privat=("skipped",))}, {}, dict(privat=priv_lang)),
        ("Zähler steht seit 20 min", {"s4": s4(vor(minutes=20))}, {}, dict(s4=(False, "S4-Zähler steht"))), ("Zähler 19 min", {"s4": s4(vor(minutes=19))}, {}, {}),
        ("Ablage ungeschützt", {"blob": (200, "{}", cors)}, {}, dict(speicher=spe)), ("Zähler ohne Freigabe für die Seite", {"s4": s4(kopf={"Access-Control-Allow-Origin": "https://fremd.example"})}, {}, dict(speicher=spe)),
        ("eigene Daten ungeschützt", {"eigen": (200, "{}", cors_put)}, {}, dict(eigen=eig)), ("eigene Daten: fremde Freigabe", {"eigen": (401, "", {**cors_put, "Access-Control-Allow-Origin": "*"})}, {}, dict(eigen=eig)),
        ("Zähler lässt Schreiben zu", {"s4": s4(kopf=cors_put)}, {}, dict(freigabe=frei)), ("Ablage lässt Schreiben zu", {"blob": (401, "", cors_put)}, {}, dict(freigabe=frei)),
        ("Pause ohne Schreiben", {"pause": (401, "", cors)}, {}, dict(freigabe=frei)), ("Pause ungeschützt", {"pause": (200, "{}", cors_put)}, {}, dict(freigabe=frei)),
        *[(f"{n} ungeschützt", {k: dienst("x", ohne=(200, "{}", cors))}, {}, {k: schutz(n)}) for k, n in (("heizung", "Heizung"), ("licht", "Licht"), ("weg", "Arbeitsweg"), ("sauger", "Saugroboter"), ("musik", "Musik"))],
        ("Dienst ohne Freigabe", {"licht": dienst("x", ohne=(401, "", {}))}, {}, dict(licht=schutz("Licht"))),
        ("Dienst gestört", {"weg": (503, "")}, {}, dict(weg=(False, "Arbeitsweg: Dienst nicht erreichbar"))), ("Dienst nicht erreichbar", {"musik": TimeoutError("timed out")}, {}, dict(musik=(False, "Musik: Dienst nicht erreichbar"))),
        ("ohne Passwort", {}, {"HEIZUNG_PASS": None}, dict(heizung=(True, "Heizung: erreichbar (Anmeldung nicht geprüft)"))),
        ("falsches Passwort", {}, {"WEG_PASS": "falsch"}, dict(weg=(False, "Arbeitsweg: Passwort passt nicht"))),
        ("Anbieter abgemeldet", {"heizung": dienst(geheim["HEIZUNG_PASS"], mit=409)}, {}, dict(heizung=(False, "Heizung: Anmeldung beim Anbieter erneuern (auf der Seite neu verbinden)"))),
        ("tado drosselt", {"heizung": dienst(geheim["HEIZUNG_PASS"], {"gedrosselt": True, "raeume": []})}, {}, dict(heizung=(False, "Heizung: Abfragegrenze von tado erreicht (alte Werte)"))),
        ("Zugang gesperrt", {"licht": dienst(geheim["LICHT_PASS"], mit=429)}, {}, dict(licht=(False, "Licht: Zugang gerade gesperrt (zu viele Fehlversuche)"))),
        ("Fehler beim Anbieter", {"weg": dienst(geheim["WEG_PASS"], mit=500)}, {}, dict(weg=(False, "Arbeitsweg: Fehler beim Anbieter"))),
        ("Sauger nicht verbunden", {"sauger": dienst(geheim["LICHT_PASS"], {"eingerichtet": False})}, {}, dict(sauger=(True, "Saugroboter: erreichbar (noch nicht mit Roborock verbunden)"))),
        ("Sauger abgemeldet", {"sauger": dienst(geheim["LICHT_PASS"], {"eingerichtet": True, "verloren": True})}, {}, dict(sauger=(False, "Saugroboter: Anmeldung bei Roborock erneuern (auf der Seite neu einrichten)"))),
        ("Sauger seit 4 Tagen still", {"sauger": dienst(geheim["LICHT_PASS"], {"eingerichtet": True, "kontakt": ms(vor(days=4))})}, {}, dict(sauger=(False, "Saugroboter: seit Tagen keine Verbindung zum Roboter"))),
        ("Sauger genau 3 Tage", {"sauger": dienst(geheim["LICHT_PASS"], {"eingerichtet": True, "kontakt": ms(vor(days=3))})}, {}, {}),
        ("Musik: Anbieter antwortet nicht", {"musik": dienst(geheim["LICHT_PASS"], mit=503)}, {}, dict(musik=(True, "Musik: erreichbar (Sonos antwortet gerade nicht)"))),
        ("Musik abgemeldet", {"musik": dienst(geheim["LICHT_PASS"], {"verloren": True})}, {}, dict(musik=(False, "Musik: Anmeldung bei Sonos erneuern (auf der Seite neu verbinden)"))),
        ("Musik nicht verbunden", {"musik": dienst(geheim["LICHT_PASS"], {"x": 1})}, {}, dict(musik=(True, "Musik: erreichbar (nicht mit Sonos verbunden)"))),
        ("Fahrplan reicht keine Woche", {"soll": {"tage": {tag(): [[1, 0]], tag(6): [[1, 0]]}}}, {}, dict(fahrplan=veraltet)), ("Fahrplan fehlt", {"soll": (404, "")}, {}, dict(fahrplan=veraltet)),
        ("Zähler kennt den Fahrplan nicht", {"s4": s4(soll={"version": ""})}, {}, dict(fahrplan=(False, "S4-Zähler kennt den Soll-Fahrplan nicht"))),
        ("Zähler hat heute keinen Tag", {"s4": s4(soll={"heute": False})}, {}, dict(fahrplan=holt_nicht)), ("Fahrplan vor 26 h geholt", {"s4": s4(soll={"geholt": ms(vor(hours=26))})}, {}, dict(fahrplan=holt_nicht)),
        ("heute fährt laut Soll nichts", {"s4": s4(soll={"heute": False}), "soll": {"tage": {tag(7): [[1, 0]]}}}, {}, {}),
        ("DB-Echtzeit 2 h alt", {"s4": s4(db={"ok": ms(vor(hours=2))})}, {}, dict(dbecht=kein_echt)),
        ("DB-Fahrplan alt, Soll hat Fahrten", {"s4": s4(db={"plan": ms(vor(hours=27))})}, {}, dict(dbecht=kein_plan)),
        ("DB-Fahrplan alt, Fahrt vor 22 h", {"s4": s4(db={"plan": ms(vor(hours=27))}), "soll": {"tage": {tag(7): [[1, 0]], tag(-1): [[minute(vor(hours=22)), 0]]}}}, {}, dict(dbecht=kein_plan)),
        ("DB-Fahrplan alt, aber keine Fahrten im Fenster", {"s4": s4(db={"plan": ms(vor(hours=27))}), "soll": leer_tage}, {}, {}),
        ("DB-Fahrplan alt, Abruf auch", {"s4": s4(db={"plan": ms(vor(hours=27)), "abruf": ms(vor(hours=3))}), "soll": leer_tage}, {}, dict(dbecht=kein_plan)),
        # Antwort ist JSON, aber kein Objekt (z. B. eine Liste): kein Absturz, sondern ein Fehlerpunkt
        ("Daten als Liste", {"programm": [{"stand": iso(vor(hours=1))}]}, {}, dict(veroeffentlichung=alt_text)),
        ("Adresse als Liste", {"adr_heizung": [{"url": f"https://heizung.{konto}.workers.dev"}]}, {}, dict(heizung=fremd)),
        ("Adresse unlesbar", {"adr_heizung": "kaputt"}, {}, dict(heizung=fremd)),
        ("Speicher-Adresse als Liste", {"adr_daten": [1]}, {}, {k: v for k, v in ohne_seite.items() if k in ("s4", "speicher", "eigen", "freigabe", "fahrplan", "dbecht")}),
        ("Abläufe als Liste", {"laeufe": [{"id": 1}]}, {}, dict(zeitgeber=None, privat=None, abgleich=(False, "Datenabgleich nicht prüfbar (Abläufe nicht lesbar)"))),
        ("Anstöße als Liste", {"anstoesse": [1]}, {}, dict(zeitgeber=(False, "Zeitgeber stößt den Abgleich nicht mehr an"))),
        ("Aufträge als Liste", {"jobs1": [1]}, {}, dict(abgleich=(False, "Datenabgleich lief länger nicht"), privat=priv_lang)),
        ("Zähler antwortet mit Liste", {"s4": (200, [1], cors)}, {}, dict(s4=(False, "S4-Zähler steht"), fahrplan=(False, "S4-Zähler kennt den Soll-Fahrplan nicht"), dbecht=kein_echt)),
        ("Fahrplan als Liste", {"soll": [1]}, {}, dict(fahrplan=veraltet)),
        # Datenstand: nicht lesbar (Projekt und Seite) -> ein Punkt; nur das Projekt gestört -> die veröffentlichte Fassung zählt
        ("Datenstand fehlt", {"quellen_roh": (404, ""), "quellen": (404, "")}, {}, dict(datenstand=(False, "Datenstand der Quellen fehlt oder ist nicht lesbar"))),
        ("Datenstand unlesbar", {"quellen_roh": "kaputt", "quellen": '{"v":1,"quellen":[]}'}, {}, dict(datenstand=(False, "Datenstand der Quellen fehlt oder ist nicht lesbar"))),
        ("Datenstand nur auf der Seite", {"quellen_roh": TimeoutError("timed out")}, {}, {})]
    for name, anders, env, neu in faelle:
        punkte, r, abrufe, aus, datei, gemeldet = lauf(anders, **env)
        p.eq("selbsttest – " + name, punkte, soll(**neu))
        erwartet_ok = all(x[1] for x in soll(**neu))
        p.eq("selbsttest – " + name + ": Gesamturteil, Rückgabe, Fehler im Protokoll", (datei and datei["ok"], r, aus.count("✗")), (erwartet_ok, 0, sum(not x[1] for x in soll(**neu))))
    # Schlüssel des Zeitgebers: nur ein Punkt, wenn der Speicher-Dienst den Ablauf kennt
    for name, wert, erwartet in (("läuft bald ab", True, [(False, "Schlüssel des Zeitgebers läuft bald ab (ANSTOSS_TOKEN bei GitHub erneuern)")]),
                                 ("gilt noch", False, [(True, "Schlüssel des Zeitgebers gilt noch länger")]), ("Ablauf unbekannt", None, []), ("Unsinn", "ja", [])):
        antw = s4()
        punkte = lauf({"s4": (200, {**antw[1], "schluesselBald": wert}, antw[2])})[0]
        p.eq(f"selbsttest – Schlüssel {name}", ([(o, x) for k, o, x in punkte if k == "schluessel"], [x for x in punkte if x[0] != "schluessel"]), (erwartet, soll()))
    # eine Quelle rot, eine gelb: je ein Punkt statt „Datenquellen aktuell“, rot zuerst; das Projekt hat Vorrang vor der Seite
    schief = {k: frisch_eintrag(k) for k in datenstand.QUELLEN}
    schief["pollen"] = {**schief["pollen"], "erfolg": iso(vor(hours=30)), "ok": False, "fehler": "leer", "serie": 1}
    schief["pr"] = {**schief["pr"], "erfolg": iso(vor(hours=3)), "ok": False, "fehler": "http", "code": 503, "serie": 9}
    punkte, r, abrufe, aus, datei, gemeldet = lauf({"quellen_roh": datenstand.text(schief)})
    p.eq("selbsttest – Datenstand: rote und gelbe Quelle je ein Punkt (rot zuerst), Lauf rot", (punkte, datei and datei["ok"]),
         (soll(datenstand=None) + [("daten-pr", False, "P+R-Auslastung: seit 3 h nicht aktuell (Quelle meldet Fehler (HTTP 503))"),
                                   ("daten-pollen", False, "Pollenflug: seit 30 h nicht aktuell (Quelle liefert keine Daten)")], False))
    punkte, *_ = lauf({"quellen_roh": (500, ""), "quellen": datenstand.text(schief)})
    p.eq("selbsttest – Datenstand: Projekt gestört -> die veröffentlichte Fassung zählt", [x[0] for x in punkte][-2:], ["daten-pr", "daten-pollen"])
    punkte, r, abrufe, *_ = lauf({"adr_heizung": {"url": "https://heizung.fremd.example"}})
    p.eq("selbsttest: an eine fremde Adresse geht nichts", [a["url"] for a in abrufe if "fremd.example" in a["url"]], [])
    punkte, r, abrufe, *_ = lauf(GH_TOKEN=None)
    p.eq("selbsttest: ohne Zugang kein Abruf bei GitHub", [a["url"] for a in abrufe if "api.github.com" in a["url"]], [])
    # Zeitgeber wird nur von 5 bis 22 Uhr Weltzeit bewertet; Fahrplan nach dem Tag in München
    for stunde, dabei in ((4, False), (5, True), (22, True), (23, False)):
        punkte, *_ = lauf({"anstoesse": (500, "")}, jetzt=datetime(2027, 1, 11, stunde, 59, tzinfo=UTC))
        p.eq(f"selbsttest: Zeitgeber um {stunde} Uhr Weltzeit bewertet", "zeitgeber" in [x[0] for x in punkte or []], dabei)
    spaet = datetime(2027, 1, 10, 23, 30, tzinfo=UTC)
    punkte, *_ = lauf({"soll": {"tage": {"2027-01-11": [[1, 0]], "2027-01-18": [[1, 0]]}}}, jetzt=spaet)
    p.eq("selbsttest: Fahrplan – „in 7 Tagen“ zählt nach dem Tag in München", dict((x[0], x[1]) for x in punkte or []).get("fahrplan"), False if punkte is None else dict((x[0], x[2]) for x in punkte)["fahrplan"] != veraltet[1])

    # Anlass „zeitplan“: nur, wenn der letzte Test mindestens 20 Stunden alt ist
    frisch, reif = json.dumps({"t": iso(vor(hours=19, minutes=59)), "ok": True, "punkte": []}), json.dumps({"t": iso(vor(hours=20)), "ok": True, "punkte": []})
    punkte, r, abrufe, aus, datei, gemeldet = lauf(alt=frisch, SELBSTTEST_ANLASS="zeitplan")
    p.eq("selbsttest zeitplan: jüngerer Test -> nichts tun, nichts melden", (r, abrufe, datei, gemeldet, "nichts zu tun" in aus), (0, [], json.loads(frisch), None, True))
    for name, alt, anlass in (("Test 20 h alt", reif, "zeitplan"), ("Start von Hand trotz frischem Test", frisch, "hand"), ("kein früherer Test", None, "zeitplan"), ("früherer Test unlesbar", "{halb", "zeitplan"),
                            ("früherer Test als Liste", '[{"t": "2027-01-11T09:00:00Z"}]', "zeitplan")):
        punkte, r, abrufe, aus, datei, gemeldet = lauf(alt=alt, SELBSTTEST_ANLASS=anlass)
        p.eq("selbsttest: es wird geprüft – " + name, (punkte, r, gemeldet), (GRUEN, 0, "geprueft=1\n"))
    punkte, *_ = lauf(GITHUB_REPOSITORY=None, GH_TOKEN=None, SELBSTTEST_SEITE=seite)
    p.eq("selbsttest: Adresse der Seite aus der Umgebung", punkte, soll(zeitgeber=None, privat=None, abgleich=(False, "Datenabgleich nicht prüfbar (kein Zugang zu den Abläufen)")))

    # öffentlich bleibt nur Neutrales: keine Adressen, keine Geheimnisse – in keinem der Läufe oben
    verboten = list(geheim.values()) + ["falsch", "://", "workers.dev", konto, "github.io", "fremd.example"]
    p.eq("selbsttest: Datei und Protokoll ohne Adressen und Geheimnisse", sorted({v for t in texte for v in verboten if v in t}), [])


# ---------- fetch_pr.py
WURZEL = Path(__file__).resolve().parents[2]


def breite(km):
    """Breite km nördlich von 48° (alle auf derselben Länge): Abstände zwischen erfundenen Anlagen und Orten genau einstellbar"""
    return 48 + km / 6371 * 180 / math.pi


PR_ANLAGEN = [("musterplatz", "mup", "Musterplatz", breite(0), 11.5), ("beispielhof", "bsh", "Beispielhof", breite(4), 11.5),
              ("uebungsfeld", "übf", "Übungsfeld", breite(30), 11.5)]
PR_ORTE = {"Musterarena": {"lat": breite(1.99), "lon": 11.5}, "Probehalle": {"lat": breite(5.99), "lon": 11.5},
           "Testwiese": {"lat": breite(30.5), "lon": 11.5}}
STUFEN_WORT = {"g": "gering", "m": "mittel", "h": "hoch", "v": "voll", "?": "sehr unbekannt"}


def pr_zeit(t):
    return t.strftime("%d.%m.%Y %H:%M")


def pr_antwort(belegt, gesamt, zeit, beginn=None, stufen=""):
    """Antwort der Schnittstelle, Zahlen als Text wie beim Betreiber; Prognose: je Zeichen von stufen ein 3-h-Fenster ab beginn"""
    return {"belegt": str(belegt), "frei": str(gesamt - belegt), "gesamt": str(gesamt), "trend": "O", "zeit": zeit,
            "prognose": [{"auslastung": STUFEN_WORT[s], "zeitfenster_start": pr_zeit(beginn + timedelta(hours=3 * i)),
                          "zeitfenster_ende": (beginn + timedelta(hours=3 * i + 3)).strftime("%H:%M")} for i, s in enumerate(stufen)]}


def pr_tag(gesamt, proz, bis=1425):
    """{Minute: belegt} im 15-min-Raster ab 5:00; proz(Minute) -> %"""
    return {t: round(gesamt * proz(t) / 100) for t in range(300, bis + 1, 15)}


def pr_verlauf(ordner, tage, p=None):
    """Rohverlauf schreiben: tage {Tag: {Kennung: ({Minute: belegt}, Plätze)}}, p {Tag: {Kennung: Prognose-Kette}}"""
    monate, p = {}, p or {}
    for d in sorted(set(tage) | set(p)):
        anlagen = tage.get(d, {})
        ts = sorted({t for werte, _ in anlagen.values() for t in werte})
        monate.setdefault(d.strftime("%Y-%m"), {})[d.isoformat()] = {
            "t": ts, "b": {k: [w.get(t) for t in ts] for k, (w, _) in anlagen.items()}, "g": {k: g for k, (_, g) in anlagen.items()},
            "p": dict(p.get(d, {}))}
    (ordner / "pr").mkdir(parents=True, exist_ok=True)
    for monat, inhalt in monate.items():
        (ordner / "pr" / f"{monat}.json").write_text(json.dumps({"v": 1, "tage": inhalt}), encoding="utf-8")


def schema(x, pfad="", aus=None):
    """{(Pfad, Typ)} eines JSON-Werts; Listen-Elemente als [], Schlüssel unter „anlagen“ (Kennungen) als *"""
    aus = set() if aus is None else aus
    aus.add((pfad, type(x).__name__))
    if isinstance(x, dict):
        for k, v in x.items():
            schema(v, pfad + "." + ("*" if pfad.endswith("anlagen") else k), aus)
    elif isinstance(x, list):
        for v in x:
            schema(v, pfad + ".[]", aus)
    return aus


def js_wert(p, name, quelle, ausdruck):
    """wertet JS-Quelltext der Seite mit node aus -> JSON von ausdruck (None, wenn das nicht ging – das zählt als Fehler)"""
    node = shutil.which("node")
    if not node:
        p.eq(f"{name}: node vorhanden", None, "node")
        return None
    r = subprocess.run([node, "-e", f"{quelle}\nconsole.log(JSON.stringify({ausdruck}));"], capture_output=True, text=True, encoding="utf-8", timeout=60)
    if r.returncode:
        p.eq(f"{name}: node-Lauf", r.stderr[-500:], "")
        return None
    return json.loads(r.stdout)


def pruefe_pr(p):
    import ast
    m = p.modul("fetch_pr")
    ef = p.modul("fetch_ereignisse")
    pausen = []
    zeit_ersatz = types.SimpleNamespace(time=lambda: 1_800_000_000.0, sleep=pausen.append)
    T = lambda *a, **k: datetime(*a, **k, tzinfo=BERLIN)

    # Vorgaben und die Liste der Anlagen – die Meldungen nennen nur Anzahlen, keine Anlage
    p.eq("pr Vorgaben", (m.ABSTAND, m.ALT, m.UEBER, m.ZEITLIMIT, m.GESAMT, m.FEHLER_FOLGE, m.PAUSE, m.RADIUS, m.STUFEN, m.MIN_N),
         (10, 30, 1.2, 8, 90, 4, 0.3, 2.0, {"m": 75, "v": 95}, 4))
    p.eq("pr ANLAGEN: 11 Anlagen, Kennungen, Codes und Namen eindeutig", [len(m.ANLAGEN)] + [len({a[i] for a in m.ANLAGEN}) for i in range(3)], [11] * 4)
    p.eq("pr ANLAGEN: Kennung = Pfad der Anlagen-Seite, Lage in München", sum(1 for k, _, _, lat, lon in m.ANLAGEN
         if not (re.fullmatch(r"[a-z]+(-[a-z]+)*", k) and 48.0 < lat < 48.3 and 11.3 < lon < 11.8)), 0)
    p.eq("pr Orte: in München, jeder mit mindestens einer Anlage in Reichweite", sum(1 for lat, lon in ef.ORTE.values()
         if not (48.0 < lat < 48.3 and 11.3 < lon < 11.8 and m.zuordnung((lat, lon)))), 0)
    p.wahr("pr Orte: jeder Ort der Quellen hat eine Lage", set(ef.OLYMPIAPARK_ORTE) | {ef.ARENA, ef.HALLE, ef.WIESE} <= set(ef.ORTE))
    p.eq("pr Orte: der Hinweis des Betreibers gilt für den Ort der Fußballspiele", m.ARENA, ef.ARENA)
    texte = lambda datei: [k.value for k in ast.walk(ast.parse((WURZEL / "scripts" / datei).read_text(encoding="utf-8")))
                           if isinstance(k, ast.Constant) and isinstance(k.value, str)]
    pr_texte, ef_texte = texte("fetch_pr.py"), texte("fetch_ereignisse.py")
    p.eq("pr: jede Anlage steht nur in ANLAGEN (kein Sonderfall im Code)",
         sum(1 for a in m.ANLAGEN for x in a[:3] if pr_texte.count(x) != 1 or x in ef_texte), 0)
    p.eq("pr: dieselbe Browser-Kennung wie die Bäder", (m.UA, ef.UA), (p.modul("fetch_baeder").UA,) * 2)

    # Uhr
    with p.umgebung(PR_JETZT="2027-07-01T12:34"):
        p.eq("pr jetzt: Vorgabe gilt als Ortszeit (Sommer)", m.jetzt().isoformat(), "2027-07-01T12:34:00+02:00")
    with p.umgebung(PR_JETZT="2027-12-01T07:05"):
        p.eq("pr jetzt: Vorgabe gilt als Ortszeit (Winter)", m.jetzt().isoformat(), "2027-12-01T07:05:00+01:00")
    with p.umgebung(PR_JETZT=None), p.setze(m, "datetime", uhr(datetime(2027, 3, 28, 1, 30, tzinfo=UTC))):
        p.eq("pr jetzt: ohne Vorgabe die Uhr in Ortszeit", m.jetzt().isoformat(), "2027-03-28T03:30:00+02:00")
    p.eq("pr iso: Ortszeit mit Versatz", [m.iso(datetime(2027, 1, 13, 9, 23, tzinfo=UTC)), m.iso(datetime(2027, 7, 1, 9, 23, tzinfo=UTC))],
         ["2027-01-13T10:23:00+01:00", "2027-07-01T11:23:00+02:00"])
    p.eq("pr seit: echte Dauer über die Zeitumstellung (Frühjahr, Herbst)", [m.seit(T(2027, 3, 28, 3, 5), T(2027, 3, 28, 1, 58)),
         m.seit(T(2027, 10, 31, 2, 10, fold=1), T(2027, 10, 31, 2, 50))], [timedelta(minutes=7), timedelta(minutes=20)])
    p.eq("pr rund: halbe aufwärts", [m.rund(x) for x in (0.5, 1.5, 2.5, 94.49, -0.5)], [1, 2, 3, 94, 0])

    # holen, schreiben, lesen
    with netz(p, [(r"/auslastung/mup$", '{"zeit":"ä"}'.encode() + b"\xff")]) as abrufe:
        p.eq("pr holen: UTF-8, kaputte Bytes ersetzt", m.holen(m.API + "mup"), '{"zeit":"ä"}�')
    p.eq("pr holen: Kennung, Sprache, JSON erwünscht", [abrufe[0]["kopf"].get(k) for k in ("user-agent", "accept-language", "accept")], [m.UA, "de", "application/json"])
    with netz(p, [(r".", b"x" * 600_000)]):
        p.eq("pr holen: höchstens 500 kB", len(m.holen(m.API + "mup")), 500_000)
    with netz(p, [(r".", (404, '{"message":"not found"}'))]):
        p.wirft("pr holen: 404 ist ein Fehler", lambda: m.holen(m.API + "mup"), urllib.error.HTTPError)
    with p.ordner() as d:
        ziel = d / "unter" / "pr.json"
        m.schreiben(ziel, {"ü": [1, None]})
        p.eq("pr schreiben: kompakt, Umlaute lesbar, keine Zwischendatei", (ziel.read_text(encoding="utf-8"), sorted(x.name for x in ziel.parent.iterdir())),
             ('{"ü":[1,null]}\n', ["pr.json"]))
        ziel.write_text("[1]", encoding="utf-8")
        p.eq("pr lesen: fehlend oder Liste -> Vorgabe", [m.lesen(d / "fehlt.json", {"v": 0}), m.lesen(ziel, {"v": 0})], [{"v": 0}] * 2)

    # Antwort der Schnittstelle
    p.eq("pr zahl: Zahl und Zahl als Text", [m.zahl(7), m.zahl("199"), m.zahl(" 0 ")], [7, 199, 0])
    for x in ("-1", "1.5", "", "1e3", None, True, 2.0):
        p.wirft(f"pr zahl: {x!r} ist keine Zahl", lambda x=x: m.zahl(x), ValueError)
    p.eq("pr zeit_lesen: Ortszeit (Winter, Sommer)", [m.zeit_lesen("12.12.2026 17:37").isoformat(), m.zeit_lesen("1.7.2027 08:05").isoformat()],
         ["2026-12-12T17:37:00+01:00", "2027-07-01T08:05:00+02:00"])
    p.eq("pr zeit_lesen: ohne Zone", m.zeit_lesen("12.12.2026 17:37", mit_zone=False), datetime(2026, 12, 12, 17, 37))
    p.eq("pr zeit_lesen: Unsinn", [m.zeit_lesen(x) for x in ("31.02.2027 10:00", "2027-01-13 10:00", "12.12.2026", "", None, 5)], [None] * 6)
    a = m.antwort_lesen(json.dumps(pr_antwort(199, 290, "12.12.2026 17:37")))
    p.eq("pr antwort_lesen: Zahlen als Text, Zeit in Ortszeit, ohne Prognose", (a["belegt"], a["gesamt"], a["zeit"].isoformat(), a["p"]),
         (199, 290, "2026-12-12T17:37:00+01:00", None))
    a = m.antwort_lesen('{"belegt": 5, "gesamt": 80, "trend": "X"}')
    p.eq("pr antwort_lesen: Zahlen, Zeit fehlt", (a["belegt"], a["gesamt"], a["zeit"], a["p"]), (5, 80, None, None))
    for name, roh in (("kein JSON", "<html>Wartung</html>"), ("Liste", "[1]"), ("Plätze 0", '{"belegt":"0","gesamt":"0"}'),
                      ("Plätze unplausibel", '{"belegt":"0","gesamt":"20001"}'), ("belegt fehlt", '{"gesamt":"80"}'), ("belegt negativ", '{"belegt":"-3","gesamt":"80"}')):
        p.wirft("pr antwort_lesen: " + name, lambda r=roh: m.antwort_lesen(r), ValueError)
    jetzt = T(2027, 1, 13, 10, 30)
    g = lambda belegt, zeit: m.gueltig({"belegt": belegt, "gesamt": 400, "zeit": zeit}, jetzt)
    p.eq("pr gueltig: höchstens 30 min alt, Uhr bis 5 min voraus (eingefrorene Zählung fällt heraus)",
         [g(1, jetzt - timedelta(minutes=30)), g(1, jetzt - timedelta(minutes=31)), g(1, jetzt + timedelta(minutes=5)), g(1, jetzt + timedelta(minutes=6)), g(1, None)],
         [True, False, True, False, False])
    p.eq("pr gueltig: Überzählung bis 120 %", [g(0, jetzt), g(480, jetzt), g(481, jetzt), g(-1, jetzt)], [True, True, False, False])
    p.eq("pr gueltig: über die Zeitumstellung (01:58 Winterzeit ist um 03:05 Sommerzeit 7 min alt, 01:30 schon 35)",
         [m.gueltig({"belegt": 1, "gesamt": 9, "zeit": m.zeit_lesen(z)}, T(2027, 3, 28, 3, 5)) for z in ("28.03.2027 01:58", "28.03.2027 01:30")]
         + [m.gueltig({"belegt": 1, "gesamt": 9, "zeit": m.zeit_lesen("31.10.2027 02:50")}, T(2027, 10, 31, 2, 10, fold=1))], [True, False, True])
    f = lambda start, stufe, ende="": {"zeitfenster_start": start, "auslastung": stufe, "zeitfenster_ende": ende}
    p.eq("pr prognose_kette: über Mitternacht und Jahreswechsel, Groß/Klein egal, Unbekanntes als ?",
         m.prognose_kette([f("31.12.2026 18:00", "gering", "21:00"), f("31.12.2026 21:00", "Mittel", "00:00"), f("01.01.2027 00:00", "sehr hoch", "03:00"),
                           f("01.01.2027 03:00", "voll"), f("01.01.2027 06:00", " hoch "), f("01.01.2027 09:00", None)]), "2026-12-31T18:00 gm?vh?")
    p.eq("pr prognose_kette: Lücken als ?, Reihenfolge egal, doppeltes Fenster zählt einmal",
         m.prognose_kette([f("13.01.2027 12:00", "mittel"), f("13.01.2027 06:00", "gering"), f("13.01.2027 06:00", "voll"), f("13.01.2027 18:00", "gering")]),
         "2027-01-13T06:00 g?m?g")
    fuenfzig = [f(pr_zeit(T(2027, 1, 13, 18) + timedelta(hours=3 * i)), "gering") for i in range(50)]
    p.eq("pr prognose_kette: 50 oder 51 Fenster", [m.prognose_kette(fuenfzig), m.prognose_kette(fuenfzig + [f("20.01.2027 00:00", "mittel")])],
         ["2027-01-13T18:00 " + "g" * 50, "2027-01-13T18:00 " + "g" * 50 + "m"])
    p.eq("pr prognose_kette: höchstens 80 Fenster", len(m.prognose_kette([f(pr_zeit(T(2027, 1, 1) + timedelta(hours=3 * i)), "gering") for i in range(100)]).split()[1]), 80)
    p.eq("pr prognose_kette: nichts Brauchbares", [m.prognose_kette(x) for x in (None, [], "x", [None, 5, {"zeitfenster_start": "morgen"}])], [None] * 4)
    p.eq("pr fehlerart", [m.fehlerart(e) for e in (urllib.error.HTTPError("u", 404, "x", None, None), TimeoutError(), urllib.error.URLError(TimeoutError()),
                                                   urllib.error.URLError("weg"), ValueError(), KeyError("x"), OSError("x"))],
         ["HTTP 404", "Zeitüberschreitung", "Zeitüberschreitung", "Netz", "Antwort unlesbar", "Antwort unlesbar", "OSError"])

    # alle Anlagen abfragen: Pausen, Fehlerarten, Abbruch nach Fehlern in Folge oder nach GESAMT s
    ok = pr_antwort(10, 100, "10.03.2027 10:20")
    with p.setze(m, "ANLAGEN", PR_ANLAGEN), p.setze(m, "time", zeit_ersatz), p.setze(m, "TEST", None):
        with netz(p, [(r"/mup$", ok), (r"/bsh$", (404, '{"message":"not found"}')), (r"/%C3%BCbf$", ok)]) as abrufe:
            erg, fehler = m.abrufen()
        p.eq("pr abrufen: je Anlage ein Abruf, Code kodiert (ü -> %C3%BC)", [x["url"] for x in abrufe], [m.API + "mup", m.API + "bsh", m.API + "%C3%BCbf"])
        p.eq("pr abrufen: Ergebnis, Fehlerarten, Pause zwischen den Abrufen", (sorted(erg), fehler, pausen), (["musterplatz", "uebungsfeld"], {"HTTP 404": 1}, [0.3, 0.3]))
        sechs = [(f"anlage{i}", f"c{i}", f"Anlage {i}", 48.0, 11.5) for i in range(6)]
        with p.setze(m, "ANLAGEN", sechs):
            with netz(p, [(r"/c[0-3]$", TimeoutError("timed out")), (r"/c[45]$", ok)]) as abrufe:
                erg, fehler = m.abrufen()
            p.eq("pr abrufen: nach 4 Fehlern in Folge wird der Rest nicht mehr gefragt", (len(abrufe), erg, fehler),
                 (4, {}, {"Zeitüberschreitung": 4, "Abbruch nach 4 Fehlern in Folge": 2}))
            with netz(p, [(r"/c[0-2]$", (500, "")), (r"/c3$", ok), (r"/c[45]$", "kaputt")]) as abrufe:
                erg, fehler = m.abrufen()
            p.eq("pr abrufen: ein Erfolg beendet die Folge", (len(abrufe), sorted(erg), fehler), (6, ["anlage3"], {"HTTP 500": 3, "Antwort unlesbar": 2}))
            uhrzeiten = iter([0.0, 0.0, 45.0, 91.0])
            with p.setze(m, "time", types.SimpleNamespace(time=lambda: next(uhrzeiten), sleep=pausen.append)), netz(p, [(r".", ok)]) as abrufe:
                erg, fehler = m.abrufen()
            p.eq("pr abrufen: nach 90 s Schluss", (len(abrufe), len(erg), fehler), (2, 2, {"Abbruch (Zeitlimit)": 4}))
        del pausen[:]
        with p.ordner() as d, p.setze(m, "TEST", d), netz(p, []) as abrufe:
            (d / "übf.json").write_text(json.dumps(ok), encoding="utf-8")
            erg, fehler = m.abrufen()
        p.eq("pr abrufen (Test): aus Dateien, ohne Netz und Pausen", (sorted(erg), fehler, abrufe, pausen), (["uebungsfeld"], {"FileNotFoundError": 2}, [], []))

    # Rohverlauf: Abstand, Lücken, neue Anlagen, Prognose einmal je Tag, Monatswechsel, beschädigte Reihen
    w = lambda **x: {k: {"wert": v[0], "gesamt": v[1], "p": v[2] if len(v) > 2 else None} for k, v in x.items()}
    with p.ordner() as d, p.setze(m, "OUT", d), p.setze(m, "ANLAGEN", PR_ANLAGEN[:2]):
        t0 = T(2027, 3, 31, 23, 40)
        p.eq("pr monat_datei", m.monat_datei("2027-03"), d / "pr" / "2027-03.json")
        p.eq("pr letzte_minute: noch nichts", m.letzte_minute(t0), None)
        p.eq("pr mitschreiben: erster Wert", m.mitschreiben(w(musterplatz=(80, 400, "2027-03-31T21:00 gg")), t0), True)
        erster = {"v": 1, "tage": {"2027-03-31": {"t": [1420], "b": {"beispielhof": [None], "musterplatz": [80]}, "g": {"musterplatz": 400},
                                                  "p": {"musterplatz": "2027-03-31T21:00 gg"}}}}
        p.eq("pr mitschreiben: Monatsdatei, nicht lesbare Anlage mit Lücke", lies(d / "pr" / "2027-03.json"), erster)
        p.eq("pr mitschreiben: 9 min später zählt nicht", m.mitschreiben(w(musterplatz=(81, 400)), t0 + timedelta(minutes=9)), False)
        p.eq("pr letzte_minute", m.letzte_minute(t0 + timedelta(minutes=9)), 1420)
        p.eq("pr mitschreiben: ohne gültigen Wert und ohne neue Prognose nichts", m.mitschreiben(w(musterplatz=(None, 400, "2027-03-31T21:00 mm")), t0 + timedelta(minutes=10)), False)
        p.eq("pr mitschreiben: … und ändert nichts", lies(d / "pr" / "2027-03.json"), erster)
        p.eq("pr mitschreiben: neue Prognose einer Anlage reicht", m.mitschreiben(w(musterplatz=(None, 400, "2027-03-31T21:00 mm"), beispielhof=(None, 120, "2027-03-31T21:00 vv")),
                                                                               t0 + timedelta(minutes=10)), True)
        p.eq("pr mitschreiben: erste Prognose des Tages bleibt, Plätze nachgeführt", lies(d / "pr" / "2027-03.json")["tage"]["2027-03-31"],
             {"t": [1420, 1430], "b": {"beispielhof": [None, None], "musterplatz": [80, None]}, "g": {"musterplatz": 400, "beispielhof": 120},
              "p": {"musterplatz": "2027-03-31T21:00 gg", "beispielhof": "2027-03-31T21:00 vv"}})
        p.eq("pr mitschreiben: nach Mitternacht neuer Tag, neuer Monat", m.mitschreiben(w(uebungsfeld=(7, 250)), t0 + timedelta(minutes=20)), True)
        april = d / "pr" / "2027-04.json"
        p.eq("pr mitschreiben: neue Monatsdatei, Anlage außerhalb der Liste trotzdem gespeichert", lies(april),
             {"v": 1, "tage": {"2027-04-01": {"t": [0], "b": {"beispielhof": [None], "musterplatz": [None], "uebungsfeld": [7]}, "g": {"uebungsfeld": 250}, "p": {}}}})
        kaputt = lies(april)
        kaputt["tage"]["2027-04-01"].update(b={"musterplatz": [1, 2, 3], "uebungsfeld": "x"}, g=[])
        april.write_text(json.dumps(kaputt), encoding="utf-8")
        p.eq("pr mitschreiben: beschädigte Reihen und Felder werden ersetzt", (m.mitschreiben(w(musterplatz=(5, 400)), t0 + timedelta(minutes=30)), lies(april)["tage"]["2027-04-01"]),
             (True, {"t": [0, 10], "b": {"beispielhof": [None, None], "musterplatz": [1, 5], "uebungsfeld": [None, None]}, "g": {"musterplatz": 400}, "p": {}}))
        p.eq("pr Rohverlauf: eine Datei je Monat", sorted(x.name for x in (d / "pr").iterdir()), ["2027-03.json", "2027-04.json"])
        april.write_text('{"v":1,"tage":[]}', encoding="utf-8")
        p.eq("pr monat_lesen: schiefe Tage ersetzt", m.monat_lesen("2027-04"), {"v": 1, "tage": {}})

    # Verlauf lesen: Tagesprofile in % (Halbstunden verbunden, Lücken, gekappt)
    tag = date(2027, 1, 13)
    with p.ordner() as d, p.setze(m, "OUT", d):
        pr_verlauf(d, {tag: {"musterplatz": ({300: 40, 345: 160, 360: 480, 420: 400, 600: 200, 700: 100, 1000: None}, 400)},
                       tag - timedelta(days=1): {"musterplatz": ({t: 50 for t in range(300, 510, 30)}, 400)},
                       tag - timedelta(days=2): {"musterplatz": ({t: 50 for t in range(300, 540, 30)}, 200), "beispielhof": ({300: 1}, 120)}})
        monat = lies(d / "pr" / "2027-01.json")
        monat["tage"]["2027-01-11"]["g"] = {"beispielhof": 120}
        monat["tage"].update({"2027-01-99": {"t": [300]}, "2027-01-10": "kaputt"})
        (d / "pr" / "2027-01.json").write_text(json.dumps(monat), encoding="utf-8")
        pr_verlauf(d, {tag - timedelta(days=m.HALTEN + 1): {"musterplatz": ({300: 1}, 999)}})
        v = m.Verlauf(tag)
        p.eq("pr Verlauf: nur lesbare Tage der letzten HALTEN Tage", sorted(v.tage), [tag - timedelta(days=2), tag - timedelta(days=1), tag])
        p.eq("pr Verlauf.gesamt: Plätze laut jüngstem Tag", (v.gesamt("musterplatz"), v.gesamt("beispielhof"), v.gesamt("uebungsfeld")), (400, 120, None))
        p.eq("pr Verlauf.punkte: nur gültige Werte, auf 100 % gekappt", v.punkte(tag, "musterplatz", 400),
             [(300, 10.0), (345, 40.0), (360, 100.0), (420, 100.0), (600, 50.0), (700, 25.0)])
        p.eq("pr Verlauf.profil: verbunden bis 75 min Lücke, einzelne Werte 20 min weit", v.profil(tag, "musterplatz", 400)[0],
             {300: 10.0, 330: 30.0, 360: 100.0, 390: 100.0, 420: 100.0, 600: 50.0, 690: 25.0, 720: 25.0})
        p.eq("pr Verlauf.profil: weniger als 8 Halbstunden -> kein Tag mit Daten", v.profil(tag - timedelta(days=1), "musterplatz", 400), None)
        p.eq("pr Verlauf.profil: Plätze des Tages fehlen -> Vorgabe", v.profil(tag - timedelta(days=2), "musterplatz", 100)[0], {h: 50.0 for h in range(300, 540, 30)})
        p.eq("pr Verlauf: unbekannte Anlage, fehlender Tag", (v.punkte(tag, "uebungsfeld", 9), v.profil(date(2027, 1, 1), "musterplatz", 9)), ([], None))

    # Rechenhilfen der Auswertung
    p.eq("pr quantil", [m.quantil([4, 1, 3, 2], q) for q in (0, 0.25, 0.5, 0.75, 1)] + [m.quantil([7], 0.75)], [1.0, 1.75, 2.5, 3.25, 4.0, 7.0])
    p.eq("pr verteilung: Halbstunden mit Werten an mindestens der Hälfte der Tage", m.verteilung([{300: 10, 330: 20}, {300: 30}, {300: 50, 330: 40}, {300: 70}, {330: 60, 360: 1}]),
         {300: (40.0, 25.0, 55.0), 330: (40.0, 30.0, 50.0)})
    p.eq("pr verteilung: ein Tag reicht nicht", m.verteilung([{300: 5}]), {})
    p.eq("pr bei: zwischen den Halbstunden", [m.bei({600: 80, 630: 90}, x) for x in (600, 615, 640, 599)], [80, 85.0, None, None])
    p.eq("pr stufe: g < 75 ≤ m < 95 ≤ v (gerundet)", [m.stufe(x) for x in (74.4, 74.5, 94.49, 94.5, 100)], ["g", "m", "m", "v", "v"])
    ue = {h: (30, 25, 35) for h in m.HALBSTUNDEN}

    def auff(*laeufe, ohne=()):
        ist = {h: 30 for h in m.HALBSTUNDEN if h not in ohne}
        for von, bis, x in laeufe:
            ist.update({h: x for h in range(von, bis + 1, 30) if h in ist})
        return m.auffaellig_lauf(ist, ue)
    p.eq("pr auffaellig_lauf: Grenzen (4 Halbstunden, 25 Punkte), längste Spitze, Lücke trennt",
         [auff((600, 690, 55)), auff((600, 660, 55)), auff((600, 690, 54)), auff((600, 690, 60), (900, 1020, 70)), auff((600, 720, 90), ohne=(660,))],
         [(55, 30), None, None, (70, 30), None])
    p.eq("pr klasse", [m.klasse(date(2027, 1, 13), 1020, None), m.klasse(date(2027, 1, 13), 1019, None), m.klasse(date(2027, 1, 16), 1200, None),
                       m.klasse(date(2027, 1, 17), 600, None), m.klasse(date(2027, 1, 6), 1200, None), m.klasse(date(2027, 1, 13), None, None),
                       m.klasse(date(2027, 1, 13), 600, date(2027, 1, 14))],
         ["werktag-abend", "werktag-tag", "wochenende-abend", "wochenende-tag", "wochenende-abend", "mehrtaegig", "mehrtaegig"])
    gr = lambda n, w, k=0, frueh=None: {"n": n, "w": w, "k": k, "frueh": frueh}
    p.eq("pr stand_von: Grenzen (belegt ab 5 und 80 %, keine ab 8 und höchstens 20 %)",
         [m.stand_von(x) for x in (None, gr(4, 4), gr(5, 4), gr(5, 3), gr(7, 0), gr(8, 0), gr(8, 1), gr(8, 2), gr(10, 2), gr(10, 8), gr(10, 7))],
         ["vermutet", "vermutet", "belegt", "vermutet", "vermutet", "keine", "keine", "vermutet", "keine", "belegt", "vermutet"])
    mehr = " · Betreiber: bei Veranstaltungen in der Arena höhere Auslastung"
    with p.setze(m, "ARENA", "Musterarena"):
        p.eq("pr stand_text", [m.stand_text(*x) for x in ((gr(5, 4, 4, 1065), "Probehalle", "werktag-abend"), (gr(5, 5, 3, 1065), "Probehalle", "wochenende-tag"),
                                                           (gr(8, 1), "Testwiese", "mehrtaegig"), (gr(9, 0), "Probehalle", "werktag-tag"),
                                                           (gr(5, 2), "Probehalle", "wochenende-abend"), (None, "Probehalle", "werktag-abend"),
                                                           (gr(3, 1), "Musterarena", "werktag-abend"), (None, "Musterarena", "mehrtaegig"),
                                                           (gr(5, 5, 5, 1080), "Musterarena", "werktag-abend"))],
             [("belegt", "bei 4 von 5 Abendterminen unter der Woche voll, frühestens 17:45"),
              ("belegt", "bei 5 von 5 Tagesterminen am Wochenende deutlich voller als üblich"),
              ("keine", "keine messbare Wirkung (8 Tage)"), ("keine", "keine messbare Wirkung (9 Events)"),
              ("vermutet", "noch zu wenig gemessen (2 von 5)"), ("vermutet", "noch nicht gemessen"),
              ("vermutet", "noch zu wenig gemessen (1 von 3)" + mehr), ("vermutet", "noch nicht gemessen" + mehr),
              ("belegt", "bei 5 von 5 Abendterminen unter der Woche voll, frühestens 18:00")])
    ev = lambda beginn, kl="werktag-abend", offen=False: {"beginn": beginn, "klasse": kl, "offen": offen}
    p.eq("pr versatz: Abstand zum Beginn auf 30 min, mehrtägig die Uhrzeit", [m.versatz(ev(1230), 1200), m.versatz(ev(1214), 1200), m.versatz(ev(1216), 1200),
                                                                            m.versatz(ev(None, "mehrtaegig"), 1200)], [-30, 0, -30, 1200])
    p.eq("pr mess_fenster: Beginn −4 h … +2 h, mehrtägig 9–24 Uhr", [m.mess_fenster(ev(1200)), m.mess_fenster(ev(60)), m.mess_fenster(ev(None, "mehrtaegig"))],
         [list(range(960, 1321, 30)), [], list(range(540, 1440, 30))])
    # je Event und Anlage stehen nur Stand und Text in der Auswertung (kein eigenes „voll ab“): „voll, frühestens …“ nur bei Stand
    # „belegt“ und wenn die Anlage dabei meist (mindestens 80 %) voll wurde – auch mehrtägig; sonst „deutlich voller“ bzw. vermutet
    p.eq("pr stand_text: „voll, frühestens“ nur bei belegt und mindestens 4 von 5 voll, auch mehrtägig",
         [m.stand_text(gr(5, 5, 4, 1095), "Probehalle", "werktag-abend"), m.stand_text(gr(5, 5, 3, 1080), "Probehalle", "werktag-abend"),
          m.stand_text(gr(4, 4, 4, 1080), "Probehalle", "werktag-abend"), m.stand_text(gr(5, 5, 5, 600), "Testwiese", "mehrtaegig")],
         [("belegt", "bei 4 von 5 Abendterminen unter der Woche voll, frühestens 18:15"),
          ("belegt", "bei 5 von 5 Abendterminen unter der Woche deutlich voller als üblich"),
          ("vermutet", "noch zu wenig gemessen (4 von 4)"), ("belegt", "bei 5 von 5 Veranstaltungstagen voll, frühestens 10:00")])
    # „voll“ durch ein Event nur als echter Übergang ins Volle (Fenster 16:00–22:30, üblich überall unter „voll“)
    oben, spitze = {h: 50 for h in range(300, 1440, 30)}, [(t, 100) for t in range(480, 960, 10)]
    vu = lambda punkte, o=oben: m.voll_uebergang(punkte, 960, 1350, o)
    p.eq("pr voll_uebergang: Pendlerspitze bis in das Fenster samt später Flanke und Pendeln um 95 % ist kein Übergang; ein "
         "Event, das nach der Spitze erneut füllt, schon (erst nach einem Wert ≤ 90 %, gerundet); ohne vollen Wert davor die erste "
         "volle Minute; nicht wo das 75-%-Quantil voll ist",
         [vu(spitze + [(t, 100) for t in range(960, 1040, 10)] + [(1040, 93), (1050, 85), (1060, 70)]),
          vu(spitze + [(960, 94), (970, 95), (980, 93), (990, 96), (1000, 91), (1010, 95), (1020, 80)]),
          vu(spitze + [(960, 92), (970, 90.4), (980, 85), (1070, 80), (1080, 100), (1090, 100)]),
          vu(spitze + [(960, 92), (970, 90.5), (980, 91), (1070, 94), (1080, 100)]),
          vu([(t, 40) for t in range(300, 1080, 10)] + [(1080, 96), (1090, 100)]),
          vu([(1000, 100), (1010, 100)]),
          vu([(900, 100), (930, 60), (950, 100), (960, 100)]),
          vu(spitze + [(960, 60), (1080, 100), (1090, 80), (1100, 100)], {**oben, 1080: 96, 1110: 96}),
          vu([(t, 40) for t in range(300, 1350, 10)] + [(1350, 100)]), m.UNTER_VOLL],
         [None, None, 1080, None, 1080, 1000, None, None, None, 90])
    p.eq("pr voll_uebergang: 90,4 % gilt gerundet als 90 % (Übergang); ohne Vergleichswert zählt die Minute nicht; das Fenster "
         "endet vor bis (die Minute davor zählt noch)",
         [vu(spitze + [(960, 92), (970, 90.4), (980, 100)]), vu(spitze + [(960, 92), (970, 90.5), (980, 100)]),
          vu([(t, 40) for t in range(300, 1080, 10)] + [(1080, 100)], {}),
          vu([(t, 40) for t in range(300, 1345, 10)] + [(1345, 100)])],
         [980, None, None, 1345])
    p.eq("pr ist_voll: auf ganze Prozent gerundet ab 95 % (wie die Seite)", [m.ist_voll(x) for x in (94.4, 94.5, 94.6, 95, 100)], [False, True, True, True, True])
    gh = lambda dx, a, q: {"delta": {0: dx}, "abs": {0: a}, "oben": {0: q}}
    p.eq("pr hebt: ≥ 15 Punkte über üblich oder voll, wo es sonst nicht voll ist – auch das 75-%-Quantil nicht (nicht die ohnehin "
         "volle Pendlerspitze, nicht ihre Flanke); alles auf ganzen Prozent",
         [m.hebt(gh(dx, a, q), 0) for dx, a, q in ((15, 60, 50), (14, 60, 50), (0, 100, 100), (10, 98, 90), (3, 98, 98), (7, 98, 100),
                                                   (14.8, 55, 30), (10, 94.6, 90), (10, 94.4, 90), (10, 98, 94.6))]
         + [m.hebt({"delta": {}, "abs": {}, "oben": {}}, 0)],
         [True, False, False, True, False, False, True, True, False, False, False])
    p.eq("pr ueblich_um: zwischen den Halbstunden, nach der letzten ihr Wert, sonst die Vorgabe",
         [m.ueblich_um({600: 80, 630: 90}, 615), m.ueblich_um({1410: 50}, 1425), m.ueblich_um({600: 80}, 700, 100.0), m.ueblich_um({}, 5)], [85.0, 50, 100.0, None])
    p.eq("pr streifen_fenster: Beginn −3 h … +1 h, Uhrzeit offen oder mehrtägig 9–24 Uhr",
         [m.streifen_fenster(ev(x)) for x in (1230, 1200, 60, 1439)] + [m.streifen_fenster(ev(1230, offen=True)), m.streifen_fenster(ev(None, "mehrtaegig"))],
         [[5, 6, 7], [5, 6], [0], [6, 7], [3, 4, 5, 6, 7], [3, 4, 5, 6, 7]])
    vl = types.SimpleNamespace(tage={date(2026, 12, 31): {"p": {"musterplatz": "2026-12-31T18:00 gm?vh"}}, date(2026, 12, 30): {"p": {"musterplatz": "2026-12-30T00:00 mmmmmmmm"}},
                                     date(2026, 12, 24): {"p": {"musterplatz": "2026-12-24T00:00 vvvvvvvv", "beispielhof": "2026-12-24T00:00 vv"}}})
    p.eq("pr betreiber_muster: jüngste Prognose, über Mitternacht und Jahreswechsel, „hoch“ zählt als voll", m.betreiber_muster(vl, "musterplatz", date(2027, 1, 1)),
         {(date(2026, 12, 31), 6): "g", (date(2026, 12, 31), 7): "m", (date(2027, 1, 1), 0): "?", (date(2027, 1, 1), 1): "v", (date(2027, 1, 1), 2): "v"})
    p.eq("pr betreiber_muster: älter als 7 Tage zählt nicht", m.betreiber_muster(vl, "beispielhof", date(2027, 1, 1)), {})
    vl.tage[date(2026, 12, 31)]["p"]["musterplatz"] = "Unsinn"
    p.eq("pr betreiber_muster: unlesbare Kette -> die davor", len(m.betreiber_muster(vl, "musterplatz", date(2027, 1, 1))), 8)
    vl.tage[date(2026, 12, 31)]["p"]["musterplatz"] = "2026-12-31T10:00 gg"
    p.eq("pr betreiber_muster: Fenster nicht im 3-h-Raster", m.betreiber_muster(vl, "musterplatz", date(2027, 1, 1)), {})

    # Ort -> Anlage: Luftlinie bis 2,0 km, für alle gleich
    p.wahr("pr entfernung", abs(m.entfernung((breite(0), 11.5), (breite(2), 11.5)) - 2.0) < 1e-9 and round(m.entfernung((48.0, 11.0), (49.0, 11.0)), 2) == 111.19)
    with p.setze(m, "ANLAGEN", PR_ANLAGEN):
        p.eq("pr zuordnung: bis 2,0 km Luftlinie (1,999 ja, 2,001 nein)", [m.zuordnung((breite(km), 11.5)) for km in (1.999, 2.001, 5.99, 30.5, 17.0)],
             [["musterplatz"], ["beispielhof"], ["beispielhof"], ["uebungsfeld"], []])

    # Tagesarten: Feiertage in Bayern, Ferien aus data/ferien.json (auch der Buß- und Bettag)
    ferien = [("2027-03-22", "2027-04-02"), ("2027-11-17", "2027-11-17")]
    p.eq("pr tagesart", [m.tagesart(date(2027, *x), ferien) for x in ((1, 13), (1, 15), (1, 16), (1, 17), (1, 6), (5, 1), (3, 23), (4, 2), (3, 29), (3, 26), (11, 17), (11, 18), (5, 27))],
         ["mo-do", "fr", "sa", "so", "so", "so", "ferien", "ferien", "so", "so", "ferien", "mo-do", "so"])
    p.eq("pr feiertage 2027 (Ostern am 28.3.)", {k: v for k, v in m.feiertage(2027).items() if k[5:7] in ("03", "05")},
         {"2027-03-26": "Karfreitag", "2027-03-29": "Ostermontag", "2027-05-01": "Tag der Arbeit", "2027-05-06": "Christi Himmelfahrt",
          "2027-05-17": "Pfingstmontag", "2027-05-27": "Fronleichnam"})
    with p.ordner() as d, p.setze(m, "OUT", d):
        p.eq("pr ferien_lesen: ohne Datei keine Ferien", m.ferien_lesen(), [])
        (d / "ferien.json").write_text(json.dumps({"ferien": [{"von": "2027-03-22", "bis": "2027-04-02", "name": "Osterferien"}, {"von": "2027-02-30", "bis": "2027-03-01"},
                                                             {"von": "2027-05-01"}, "x"]}), encoding="utf-8")
        p.eq("pr ferien_lesen: nur lesbare Zeiträume", m.ferien_lesen(), [("2027-03-22", "2027-04-02")])

    # dieselben Rechnungen wie die Seite: Feiertage (js/app/termine.js) und Wiesn (js/katzinger.js), 1990–2100
    ft = re.search(r"^const _ftCache=\{\};\nfunction feiertageJahr\(y\)\{.*?^\}$", (WURZEL / "js" / "app" / "termine.js").read_text(encoding="utf-8"), re.S | re.M)
    wi = re.search(r"^function wiesn\(y\)\{.*?^\}$", (WURZEL / "js" / "katzinger.js").read_text(encoding="utf-8"), re.S | re.M)
    p.wahr("pr Abgleich: Rechnungen der Seite gefunden (feiertageJahr, wiesn)", ft and wi)
    js = js_wert(p, "pr Abgleich", ft.group(0) + "\n" + wi.group(0), "Array.from({length:111},(_,i)=>[1990+i,feiertageJahr(1990+i),wiesn(1990+i)])") if ft and wi else None
    if js is not None:
        p.eq("pr Abgleich: Feiertage wie js/app/termine.js", [y for y, f, _ in js if m.feiertage(y) != f], [])
        p.eq("pr Abgleich: Wiesn wie js/katzinger.js", [y for y, _, wz in js if [x.isoformat() for x in ef.wiesn(y)] != wz], [])
        p.eq("pr Abgleich: alle Jahre", len(js), 111)


def pr_szenario(d):
    """Daten für die Auswertung am Mi 10.03.2027 (Ferien ab 22.3.): Rohverlauf von acht Wochen und Events in der Nähe.
    Musterplatz: sechs Mo–Do-Tage vormittags 60–100 %, ein auffälliger Tag, ein Event-Tag, heute bis 10 Uhr gemessen.
    Beispielhof: dienstags 30 %, an vier von fünf Konzert-Donnerstagen 17–22 Uhr voll. Übungsfeld: Mo–Do 50 %, auch an
    zwei viertägigen Festen in der Nähe."""
    D = date.fromisoformat
    tage = {}

    def setze(tag, kennung, gesamt, proz, bis=1425):
        tage.setdefault(D(tag), {})[kennung] = (pr_tag(gesamt, proz, bis), gesamt)
    stufen = lambda mitte: lambda t: 20 if t < 600 else mitte if t < 960 else 30
    for tag, mitte in zip(("2027-02-22", "2027-02-23", "2027-02-24", "2027-02-25", "2027-03-01", "2027-03-02"), (60, 70, 80, 96, 97, 100)):
        setze(tag, "musterplatz", 400, stufen(mitte))
    setze("2027-03-03", "musterplatz", 400, lambda t: 100 if 960 <= t <= 1110 else stufen(80)(t))       # abends voll, ohne Event
    setze("2027-03-04", "musterplatz", 400, lambda t: 100 if 1080 <= t <= 1350 else stufen(80)(t))      # Event 20:30
    setze("2027-03-10", "musterplatz", 400, lambda t: 20 if t < 600 else 80, bis=600)
    for tag in ("2027-02-02", "2027-02-09", "2027-02-16", "2027-02-23", "2027-03-02", "2027-03-09", "2027-02-25"):
        setze(tag, "beispielhof", 120, lambda t: 30)
    for tag in ("2027-01-28", "2027-02-04", "2027-02-11", "2027-02-18"):
        setze(tag, "beispielhof", 120, lambda t: 100 if 1020 <= t <= 1320 else 30)
    tag = D("2027-01-13")
    while tag < D("2027-03-10"):
        if tag.weekday() < 4:
            setze(tag.isoformat(), "uebungsfeld", 250, lambda t: 50)
        tag += timedelta(days=1)
    pr_verlauf(d, tage, {D("2027-03-09"): {"beispielhof": "2027-03-09T06:00 " + "g" * 40}})
    (d / "ferien.json").write_text(json.dumps({"ferien": [{"von": "2027-03-22", "bis": "2027-04-02", "name": "Osterferien"}]}), encoding="utf-8")
    ev = lambda eid, tag, beginn, ort, titel, art, ende=None, offen=False: {"id": eid, "tag": tag, "beginn": beginn, "ende": ende, "ort": ort, "titel": titel,
                                                                           "art": art, "quelle": "hand", "uhrzeit_offen": offen}
    liste = [ev("a1", "2027-03-04", 1230, "Musterarena", "FC Muster – SV Beispiel", "fussball"),
             *[ev(f"k{i}", tag, 1200, "Probehalle", "Probekonzert", "konzert") for i, tag in
               enumerate(("2027-01-28", "2027-02-04", "2027-02-11", "2027-02-18", "2027-02-25", "2027-03-10", "2027-03-12"))],
             ev("f1", "2027-02-01", None, "Testwiese", "Probefest", "fest", "2027-02-04"), ev("f2", "2027-02-15", None, "Testwiese", "Probefest", "fest", "2027-02-18"),
             ev("f3", "2027-03-20", None, "Testwiese", "Probefest", "fest", "2027-03-28"),
             ev("a2", "2027-03-11", 1230, "Musterarena", "FC Muster – SV Beispiel", "fussball"),
             ev("a3", "2027-04-06", 1230, "Musterarena", "FC Muster – SV Übung", "fussball", offen=True),
             ev("a4", "2027-04-07", 1230, "Musterarena", "FC Muster – SV Übung", "fussball"),          # 28 Tage voraus: nicht mehr dabei
             ev("x1", "2027-03-12", 1200, "Fernort", "Fernkonzert", "konzert"),                         # keine Anlage in Reichweite
             ev("x2", "2027-03-12", 1200, "Nirgendwo", "Ohne Lage", "konzert"),
             ev("x3", "2027-03-12", 1440, "Musterarena", "Schief", "konzert"),
             ev("x4", "2027-03-12", 1200, "Musterarena", "Schief", "konzert", "2027-03-11"),
             {"tag": "2027-03-12", "ort": "Musterarena"}, "Unsinn"]
    orte = dict(PR_ORTE, Fernort={"lat": breite(100), "lon": 11.5}, Kaputt={"lat": "x", "lon": 1})
    (d / "ereignisse.json").write_text(json.dumps({"v": 1, "stand": "2027-03-10T08:00:00+01:00", "quellen": {}, "orte": orte, "liste": liste}), encoding="utf-8")


def pruefe_pr_lauf(p):
    """main() von Anfang bis Ende gegen die nachgestellte Schnittstelle, dann der Aufruf --test"""
    m = p.modul("fetch_pr")
    pausen, ausgaben = [], []
    zeit_ersatz = types.SimpleNamespace(time=lambda: 1_800_000_000.0, sleep=pausen.append)
    T = lambda *a: datetime(*a, tzinfo=BERLIN)
    heute = date(2027, 3, 10)
    kette = "g" * 13 + "ggmmhggg" + "gggghm?g" + "g" * 22          # ab Mi 9 Uhr 51 Fenster; Fr und Sa mit Spitzen, ? = unbekannte Stufe
    antworten = {"mup": pr_antwort(380, 400, "10.03.2027 10:21", T(2027, 3, 10, 9), kette), "bsh": (404, '{"message":"not found"}'),
                 "%C3%BCbf": pr_antwort(120, 250, "10.03.2027 10:20")}
    regeln = [(f"/api/auslastung/{c}$", lambda a, c=c: antworten[c]) for c in antworten]

    def lauf_main(wann):
        del pausen[:]
        with p.umgebung(PR_JETZT=wann), netz(p, regeln) as abrufe:
            aus, r = starte(p, m.main)
        ausgaben.append(aus)
        return aus, r, [x["url"].rsplit("/", 1)[1] for x in abrufe]

    def ausblick(erster, alltag, mit_event):
        aus = []
        for i in range(28):
            d = heute + timedelta(days=i)
            eigen = i == 0 or (d.weekday() < 4 and not date(2027, 3, 22) <= d <= date(2027, 4, 2))
            aus.append({"tag": d.isoformat(), "s": (erster if i == 0 else alltag) if eigen else "?", "q": "eigen" if eigen else "keine", "e": d.isoformat() in mit_event})
        return aus
    streifen = lambda anlage: [(x["tag"], x["q"], "".join(x["f"]), x["e"]) for x in anlage["tage"]]

    with p.ordner() as d, p.setze(m, "OUT", d), p.setze(m, "ANLAGEN", PR_ANLAGEN), p.setze(m, "ARENA", "Musterarena"), p.setze(m, "time", zeit_ersatz), \
            p.setze(m, "TEST", None), p.setze(sys, "argv", ["fetch_pr.py"]):
        pr_szenario(d)
        ziel = d / "pr.json"
        aus, r, urls = lauf_main("2027-03-10T10:23")
        p.eq("pr main (1): läuft durch, je Anlage ein Abruf, Pausen dazwischen", (r, urls, pausen), (None, ["mup", "bsh", "%C3%BCbf"], [0.3, 0.3]))
        p.eq("pr main (1): Protokoll nur mit Anzahlen und Fehlerarten", aus,
             "P+R: 3 Anlagen – 2 gültige Werte, 0 ohne gültigen Wert (zu alt oder unplausibel), 1 Fehler\nFehlerarten: HTTP 404 ×1\n"
             "Rohverlauf: Wert gespeichert\ngespeichert: 3 Anlagen, 5 Ereignisse in den nächsten 28 Tagen\n")
        daten = lies(ziel)
        ist, soll = schema(daten), schema(lies(WURZEL / "pruefung" / "vorlagen" / "pr-beispiel.json"))
        p.eq("pr main (1): Schlüssel wie die Vorlage pr-beispiel.json", sorted({x for x, _ in ist} ^ {x for x, _ in soll}), [])
        p.eq("pr main (1): Typen wie die Vorlage (Trend auch null)", sorted(ist - soll - {(".anlagen.*.jetzt.trend", "NoneType")}), [])
        p.eq("pr main (1): je Event und Anlage nur Stand und Text (kein voll_ab mehr), in Lauf und Vorlage",
             [sorted({x for x, _ in s if x.startswith(".ereignisse.[].anlagen.*.")}) for s in (ist, soll)],
             [[".ereignisse.[].anlagen.*.stand", ".ereignisse.[].anlagen.*.text"]] * 2)
        p.eq("pr main (1): Kopf", {k: daten[k] for k in ("v", "stand", "quelle", "stufen")},
             {"v": 1, "stand": "2027-03-10T10:23:00+01:00", "quelle": "P+R Park & Ride GmbH", "stufen": {"m": 75, "v": 95}})
        p.eq("pr main (1): alle gezählten Anlagen", list(daten["anlagen"]), ["musterplatz", "beispielhof", "uebungsfeld"])
        p.eq("pr main (1): Datenstand gelungen, Hinweis nur mit Anzahlen", (ds_stand("pr"), datenstand_eintrag("pr").get("hinweis")),
             ((True, None, None, "2027-03-10T09:23:00Z", 2), "2 von 3 Anlagen mit gültigem Wert"))
        roh = lies(d / "pr" / "2027-03.json")["tage"]["2027-03-10"]
        p.eq("pr main (1): Rohverlauf – Wert roh, nicht lesbare Anlage mit Lücke, Prognose des Betreibers",
             (roh["t"][-1], {k: x[-1] for k, x in roh["b"].items()}, {len(x) for x in roh["b"].values()} == {len(roh["t"])}, roh["g"], roh["p"]),
             (623, {"musterplatz": 380, "beispielhof": None, "uebungsfeld": 120}, True, {"musterplatz": 400, "uebungsfeld": 250}, {"musterplatz": "2027-03-10T09:00 " + kette}))

        mp = daten["anlagen"]["musterplatz"]
        p.eq("pr Musterplatz: jetzt (Trend gegen den Wert vor 30 min), heute, Tagesart", (mp["name"], mp["seite"], mp["gesamt"], mp["jetzt"], mp["heute"], mp["tagesart"]),
             ("Musterplatz", "https://www.parkundride.de/musterplatz", 400, {"zeit": "2027-03-10T10:21:00+01:00", "belegt": 380, "frei": 20, "proz": 95, "trend": "auf"},
              [[t, 20] for t in range(300, 600, 15)] + [[600, 80], [623, 95]], "mo-do"))
        p.eq("pr Musterplatz: üblich aus 6 Tagen (Event-Tag und auffälliger Tag nicht dabei)", mp["ueblich"],
             {"n": 6, "kurve": [[h, 20, 20, 20] if h < 600 else [h, 88, 73, 97] if h < 960 else [h, 30, 30, 30] for h in range(300, 1440, 30)]})
        p.eq("pr Musterplatz: Prognose = üblich + Abweichung von jetzt, die über 3 h ausläuft", mp["prognose"],
             [[630, 95], [660, 94], [690, 92], [720, 91], [750, 90], [780, 89]] + [[h, 88] for h in range(810, 960, 30)] + [[h, 30] for h in range(960, 1440, 30)])
        p.eq("pr Musterplatz: voll ab (an 3 von 6 Tagen), sicher bis", (mp["voll"], mp["sicher_bis"]), ({"ab": 600, "k": 3, "n": 6}, 570))
        p.eq("pr Musterplatz: 7 Tage (eigen; Fr–So Betreiber-Muster; Event ohne belegte Wirkung -> ?)", streifen(mp), [
            ("2027-03-10", "eigen", "?ggvmmgg", []), ("2027-03-11", "eigen", "?ggmmm??", [5, 6, 7]), ("2027-03-12", "betreiber", "ggmmvggg", []),
            ("2027-03-13", "betreiber", "ggggvm?g", []), ("2027-03-14", "betreiber", "gggggggg", []), ("2027-03-15", "eigen", "?ggmmmgg", []),
            ("2027-03-16", "eigen", "?ggmmmgg", [])])
        p.eq("pr Musterplatz: Ausblick (Fr–So und Ferien ohne eigene Daten)", mp["ausblick"], ausblick("v", "m", {"2027-03-11", "2027-04-06"}))
        p.eq("pr Musterplatz: auffälliger Tag", mp["auffaellig"], [{"tag": "2027-03-03", "proz": 100, "ueblich": 30}])

        bh = daten["anlagen"]["beispielhof"]
        p.eq("pr Beispielhof: nicht lesbar – Plätze aus dem Verlauf, kein Wert", (bh["gesamt"], bh["jetzt"], bh["heute"], bh["ueblich"]["n"], bh["voll"], bh["sicher_bis"], bh["auffaellig"]),
             (120, None, [], 6, None, 1440, []))
        p.eq("pr Beispielhof: belegte Event-Wirkung in der Prognose (heute Konzert um 20 Uhr) – Median über die Konzerte: an 4 von 5 voll, also "
             "voll wie „voll ab 17:00“", bh["prognose"], [[h, 100 if 1020 <= h <= 1320 else 30] for h in range(630, 1440, 30)])
        p.eq("pr Beispielhof: 7 Tage (Event-Wirkung hebt auch das Betreiber-Muster; Muster endet am So)", streifen(bh), [
            ("2027-03-10", "eigen", "?ggggvvv", [5, 6]), ("2027-03-11", "eigen", "?ggggggg", []), ("2027-03-12", "betreiber", "gggggvvv", [5, 6]),
            ("2027-03-13", "betreiber", "gggggggg", []), ("2027-03-14", "betreiber", "gg??????", []), ("2027-03-15", "eigen", "?ggggggg", []),
            ("2027-03-16", "eigen", "?ggggggg", [])])
        p.eq("pr Beispielhof: Ausblick", bh["ausblick"], ausblick("v", "g", {"2027-03-10", "2027-03-12"}))

        uf = daten["anlagen"]["uebungsfeld"]
        n_uf = sum(1 for i in range(1, 57) if (heute - timedelta(days=i)).weekday() < 4)     # Festtage ohne Wirkung (Stand „keine“) zählen mit
        p.eq("pr Übungsfeld: ohne Werte vor 30 min kein Trend; Prognose nähert sich üblich", (uf["jetzt"], uf["heute"], uf["ueblich"]["n"], uf["prognose"][:6], uf["prognose"][-1], uf["voll"], uf["sicher_bis"]),
             ({"zeit": "2027-03-10T10:20:00+01:00", "belegt": 120, "frei": 130, "proz": 48, "trend": None}, [[623, 48]], n_uf,
              [[630, 48], [660, 48], [690, 49], [720, 49], [750, 49], [780, 50]], [1410, 50], None, 1440))
        p.eq("pr Übungsfeld: 7 Tage ohne Betreiber-Muster", [(x["q"], "".join(x["f"])) for x in uf["tage"]],
             [("eigen", "?ggggggg")] * 2 + [("keine", "????????")] * 3 + [("eigen", "?ggggggg")] * 2)
        p.eq("pr Übungsfeld: Ausblick (Fest 20.–28.3.)", uf["ausblick"], ausblick("g", "g", {f"2027-03-{t}" for t in range(20, 29)}))

        mehr = " · Betreiber: bei Veranstaltungen in der Arena höhere Auslastung"
        konzert = {"beispielhof": {"stand": "belegt", "text": "bei 4 von 5 Abendterminen unter der Woche voll, frühestens 17:00"}}
        spiel = {"musterplatz": {"stand": "vermutet", "text": "noch zu wenig gemessen (1 von 1)" + mehr}}
        p.eq("pr main (1): Ereignisse der nächsten 28 Tage mit Stand je Anlage (schiefe und ferne entfallen)", daten["ereignisse"], [
            {"tag": "2027-03-10", "beginn": 1200, "ende": None, "ort": "Probehalle", "titel": "Probekonzert", "art": "konzert", "uhrzeit_offen": False, "anlagen": konzert},
            {"tag": "2027-03-11", "beginn": 1230, "ende": None, "ort": "Musterarena", "titel": "FC Muster – SV Beispiel", "art": "fussball", "uhrzeit_offen": False, "anlagen": spiel},
            {"tag": "2027-03-12", "beginn": 1200, "ende": None, "ort": "Probehalle", "titel": "Probekonzert", "art": "konzert", "uhrzeit_offen": False, "anlagen": konzert},
            {"tag": "2027-03-20", "beginn": None, "ende": "2027-03-28", "ort": "Testwiese", "titel": "Probefest", "art": "fest", "uhrzeit_offen": False,
             "anlagen": {"uebungsfeld": {"stand": "keine", "text": "keine messbare Wirkung (8 Tage)"}}},
            {"tag": "2027-04-06", "beginn": 1230, "ende": None, "ort": "Musterarena", "titel": "FC Muster – SV Übung", "art": "fussball", "uhrzeit_offen": True, "anlagen": spiel}])

        # 9 min später: nicht gefragt, nichts geschrieben
        vorher = ziel.read_bytes()
        aus, r, urls = lauf_main("2027-03-10T10:32")
        p.eq("pr main (2): 9 min nach dem letzten Wert wird nicht gefragt", (r, urls, ziel.read_bytes() == vorher, aus),
             (None, [], True, "letzter Wert jünger als 10 min – nichts abgefragt, nichts geschrieben\n"))
        p.eq("pr main (2): nicht gefragt -> kein Versuch im Datenstand", ds_stand("pr")[3], "2027-03-10T09:23:00Z")
        # eingefrorene Zählung: dieselben Zeiten 31/32 min später
        aus, r, urls = lauf_main("2027-03-10T10:52")
        p.eq("pr main (3): eingefrorene Zählung zählt nicht, nichts geschrieben", (r, len(urls), ziel.read_bytes() == vorher, aus.splitlines()[0], aus.splitlines()[-1]),
             (None, 3, True, "P+R: 3 Anlagen – 0 gültige Werte, 2 ohne gültigen Wert (zu alt oder unplausibel), 1 Fehler", "nichts Neues – nichts geschrieben"))
        p.eq("pr main (3): nur veraltete Zeiten -> Datenstand „zu_alt“", ds_stand("pr")[:4], (False, "zu_alt", None, "2027-03-10T09:52:00Z"))
        # Überzählung (120 % gilt), Zeitüberschreitung, unlesbare Antwort
        antworten.update({"mup": pr_antwort(480, 400, "10.03.2027 10:58"), "bsh": TimeoutError("timed out"), "%C3%BCbf": pr_antwort(0, 0, "10.03.2027 10:58")})
        aus, r, urls = lauf_main("2027-03-10T11:00")
        daten = lies(ziel)
        p.eq("pr main (4): 120 % gilt (roh gespeichert, angezeigt 100 %), Fehlerarten gezählt",
             (r, aus.splitlines()[1], daten["anlagen"]["musterplatz"]["jetzt"], daten["anlagen"]["musterplatz"]["heute"][-1],
              lies(d / "pr" / "2027-03.json")["tage"]["2027-03-10"]["b"]["musterplatz"][-1]),
             (None, "Fehlerarten: Antwort unlesbar ×1, Zeitüberschreitung ×1", {"zeit": "2027-03-10T10:58:00+01:00", "belegt": 400, "frei": 0, "proz": 100, "trend": "auf"},
              [660, 100], 480))
        p.eq("pr main (4): ohne neuen Wert bleibt der letzte (höchstens 6 h alt)", daten["anlagen"]["uebungsfeld"]["jetzt"]["zeit"], "2027-03-10T10:20:00+01:00")
        p.eq("pr main (4): eine Anlage mit gültigem Wert genügt -> Datenstand gelungen, Serie zurück auf 0",
             (ds_stand("pr"), datenstand_eintrag("pr").get("serie"), datenstand_eintrag("pr").get("hinweis")),
             ((True, None, None, "2027-03-10T10:00:00Z", 1), 0, "1 von 3 Anlagen mit gültigem Wert"))
        # über 120 %: null im Verlauf, „jetzt“ bleibt der letzte gültige
        antworten.update({"mup": pr_antwort(481, 400, "10.03.2027 11:08"), "bsh": (404, ""), "%C3%BCbf": pr_antwort(125, 250, "10.03.2027 11:09")})
        aus, r, urls = lauf_main("2027-03-10T11:10")
        daten, roh = lies(ziel), lies(d / "pr" / "2027-03.json")["tage"]["2027-03-10"]
        p.eq("pr main (5): über 120 % gilt nicht", (r, roh["b"]["musterplatz"][-1], roh["b"]["uebungsfeld"][-1], daten["anlagen"]["musterplatz"]["jetzt"]["zeit"],
                                                    daten["anlagen"]["uebungsfeld"]["jetzt"]["proz"]), (None, None, 125, "2027-03-10T10:58:00+01:00", 50))
        # pr.json fehlt: ein dichter Lauf wertet den Verlauf aus, ohne zu fragen
        ziel.unlink()
        aus, r, urls = lauf_main("2027-03-10T11:15")
        p.eq("pr main (6): ohne pr.json Auswertung ohne Abruf", (r, urls, list(lies(ziel)["anlagen"]), lies(ziel)["anlagen"]["musterplatz"]["jetzt"]),
             (None, [], ["musterplatz", "beispielhof", "uebungsfeld"], None))
        # nichts lesbar: Abbruch mit Fehler, Datei bleibt
        vorher = ziel.read_bytes()
        antworten.update({"mup": urllib.error.URLError("weg"), "bsh": (503, ""), "%C3%BCbf": TimeoutError("timed out")})
        aus, r, urls = lauf_main("2027-03-10T11:30")
        p.eq("pr main (7): nichts lesbar -> Abbruch mit Meldung (Lauf scheitert), Datei bleibt", (type(r), str(r), len(urls), ziel.read_bytes() == vorher, aus.splitlines()[1]),
             (SystemExit, "keine Anlage lesbar – alte Daten bleiben", 3, True, "Fehlerarten: HTTP 503 ×1, Netz ×1, Zeitüberschreitung ×1"))
        p.eq("pr main (7): Datenstand trotz Abbruch – häufigste Fehlerart (bei Gleichstand nach Namen)", ds_stand("pr")[:4], (False, "http", 503, "2027-03-10T10:30:00Z"))
        p.eq("pr Datenstand: Fehlerart aus den gezählten Fehlern", [m.datenstand_fehler(f) for f in (
            {"Netz": 2, "HTTP 503": 1}, {"Zeitüberschreitung": 1}, {"Antwort unlesbar": 3, "Netz": 1}, {"Abbruch nach 4 Fehlern in Folge": 9, "HTTP 500": 4},
            {"ConnectionResetError": 2}, {"RuntimeError": 1}, {"Abbruch (Zeitlimit)": 3}, {})],
            [("netz", None), ("netz", None), ("format", None), ("http", 500), ("netz", None), ("intern", None), ("intern", None), ("intern", None)])
        # Netzfehler aus http.client und ssl (nicht eingebaut): auch „netz“, nicht „Fehler im Abrufskript“
        p.eq("pr Datenstand: Verbindungsfehler aus http.client und ssl -> „netz“", [m.datenstand_fehler({k: 3}) for k in (
            "RemoteDisconnected", "IncompleteRead", "BadStatusLine", "SSLError", "SSLEOFError", "socket.timeout", "Kaputt")],
            [("netz", None)] * 5 + [("intern", None)] * 2)
        antworten.update({"mup": http.client.RemoteDisconnected("x"), "bsh": http.client.RemoteDisconnected("x"), "%C3%BCbf": http.client.IncompleteRead(b"")})
        aus, r, urls = lauf_main("2027-03-10T11:40")
        p.eq("pr main (8): Gegenstelle bricht ab -> Datenstand „netz“", (type(r), aus.splitlines()[1], ds_stand("pr")[:3]),
             (SystemExit, "Fehlerarten: IncompleteRead ×1, RemoteDisconnected ×2", (False, "netz", None)))
        # Abruf gelungen, dann stürzt die Auswertung ab: pr.json bleibt alt – kein Erfolg im Datenstand, sondern „intern“
        antworten.update({"mup": pr_antwort(300, 400, "10.03.2027 11:53"), "bsh": (404, ""), "%C3%BCbf": pr_antwort(100, 250, "10.03.2027 11:54")})
        vorher, erfolg = ziel.read_bytes(), datenstand_eintrag("pr").get("erfolg")
        with p.setze(m, "auswerten", lambda *a: 1 / 0):
            aus, r, urls = lauf_main("2027-03-10T11:55")
        p.eq("pr main (9): Absturz nach gelungenem Abruf -> Datenstand „intern“, letzter Erfolg bleibt, pr.json unverändert",
             (type(r), len(urls), ds_stand("pr")[:2], datenstand_eintrag("pr").get("erfolg") == erfolg, erfolg is not None, ziel.read_bytes() == vorher),
             (ZeroDivisionError, 3, (False, "intern"), True, True, True))
        p.eq("pr main: Protokolle ohne Anlagen (Namen, Kennungen, Codes)", sorted({x for a in PR_ANLAGEN for x in a[:3] for aus in ausgaben if x in aus}), [])
        p.eq("pr main: nur diese Dateien", sorted(str(x.relative_to(d)) for x in d.rglob("*") if x.is_file()),
             ["ereignisse.json", "ferien.json", "pr.json", "pr/2027-01.json", "pr/2027-02.json", "pr/2027-03.json"])

    # Aufruf „--test ORDNER“ mit PR_OUT und PR_JETZT: Antworten aus Dateien (Code als Dateiname, auch mit Umlaut)
    with p.ordner() as d:
        (d / "quelle").mkdir()
        (d / "quelle" / "mup.json").write_text(json.dumps(pr_antwort(10, 400, "13.01.2027 07:59")), encoding="utf-8")
        (d / "quelle" / "übf.json").write_text(json.dumps(pr_antwort(5, 250, "13.01.2027 08:00")), encoding="utf-8")
        pr_verlauf(d / "ziel", {date(2027, 1, 12): {"musterplatz": (pr_tag(400, lambda t: 100), 400)}})      # ein voller Tag: zu wenig für Kurven
        try:
            with p.setze(sys, "argv", ["fetch_pr.py", "--test", str(d / "quelle")]), p.umgebung(PR_OUT=str(d / "ziel"), PR_JETZT="2027-01-13T08:00"):
                t = p.modul("fetch_pr", neu=True)
                p.eq("pr --test: Ordner aus Aufruf und Umgebung", (t.TEST, t.OUT), (d / "quelle", d / "ziel"))
                del pausen[:]
                with p.setze(t, "ANLAGEN", PR_ANLAGEN), p.setze(t, "time", zeit_ersatz), netz(p, []) as abrufe, wie_von_hand(p, d):
                    aus, r = starte(p, t.main)
                neu = lies(d / "ziel" / "pr.json")
                p.eq("pr --test: Datenstand im Zielordner, nicht im Projekt", (ds_in(d / "ziel", "pr"), (d / "projekt").exists()), ((True, "2027-01-13T07:00:00Z"), False))
                p.eq("pr --test: Lauf aus Dateien, ohne Netz und Pausen", (r, abrufe, pausen, list(neu["anlagen"]), neu["anlagen"]["uebungsfeld"]["jetzt"]["belegt"],
                                                                           "FileNotFoundError ×1" in aus), (None, [], [], ["musterplatz", "uebungsfeld"], 5, True))
                mp = neu["anlagen"]["musterplatz"]
                p.eq("pr --test: unter 4 Tagen keine eigenen Kurven, kein „voll ab“, nur „?“", (mp["ueblich"], mp["prognose"], mp["voll"], mp["sicher_bis"], mp["tage"][0]["q"], mp["ausblick"][0]["s"]),
                     ({"n": 1, "kurve": []}, [], None, None, "keine", "?"))
                # ohne PR_OUT schreibt der Testaufruf seine Daten nach data/ (hier „das Projekt“ d/projekt) – den Datenstand nicht
                with p.setze(t, "OUT", d / "projekt" / "data"), p.setze(t, "ANLAGEN", PR_ANLAGEN), p.setze(t, "time", zeit_ersatz), netz(p, []), wie_von_hand(p, d):
                    aus, r = starte(p, t.main)
                p.eq("pr --test ohne PR_OUT: Daten in data/, kein Eintrag in data/quellen.json",
                     (r, (d / "projekt" / "data" / "pr.json").exists(), (d / "projekt" / "data" / "quellen.json").exists()), (None, True, False))
                del pausen[:]
        finally:
            with p.setze(sys, "argv", ["fetch_pr.py"]), p.umgebung(PR_OUT=None):
                p.modul("fetch_pr", neu=True)


def pruefe_pr_faelle(p):
    """Auswertung in Grenzfällen: Event-Wirkung in der Prognose nicht doppelt, mehrtägige Feste je Fest gemessen,
    Orte mit Events an fast jedem Wochenende"""
    m = p.modul("fetch_pr")
    T = lambda *a: datetime(*a, tzinfo=BERLIN)
    D = date.fromisoformat
    ev = lambda eid, tag, beginn, ort, titel, ende=None: {"id": eid, "tag": tag.isoformat(), "beginn": beginn, "ende": ende and ende.isoformat(), "ort": ort,
                                                         "titel": titel, "art": "konzert" if beginn else "fest", "quelle": "hand", "uhrzeit_offen": False}

    def welt(d, kennung, gesamt, von, bis, proz, liste, muster=None):
        """Rohverlauf einer Anlage von … bis (ohne bis) im 15-min-Raster – proz(Tag, Minute) -> % oder None –, dazu die Events
        und die Prognose des Betreibers (muster {Tag: {Kennung: Kette}})"""
        tage, t = {}, von
        while t < bis:
            werte = {x: round(gesamt * proz(t, x) / 100) for x in range(300, 1426, 15) if proz(t, x) is not None}
            if werte:
                tage[t] = {kennung: (werte, gesamt)}
            t += timedelta(days=1)
        pr_verlauf(d, tage, muster)
        (d / "ferien.json").write_text('{"ferien": []}', encoding="utf-8")
        (d / "ereignisse.json").write_text(json.dumps({"v": 1, "stand": "x", "quellen": {}, "orte": PR_ORTE, "liste": liste}), encoding="utf-8")

    p.eq("pr gruppe: (Ort, Klasse); mehrtägige Feste dazu ihr Titel ohne Zahlen, Messen und Shows je Ort",
         [m.gruppe({"ort": "Testwiese", "klasse": k, "titel": t, "art": a}) for k, t, a in (
             ("werktag-abend", "FC Muster – SV Beispiel", "fussball"), ("mehrtaegig", "Probefest 2027", "fest"), ("mehrtaegig", "probefest", "fest"),
             ("mehrtaegig", "30. Übungs-Fest", "fest"), ("mehrtaegig", "Übungsmesse 2027", "messe"), ("mehrtaegig", "Probeshow", "sonstiges"))],
         [("Testwiese", "werktag-abend"), ("Testwiese", "mehrtaegig", "probefest"), ("Testwiese", "mehrtaegig", "probefest"),
          ("Testwiese", "mehrtaegig", "übungs fest"), ("Testwiese", "mehrtaegig"), ("Testwiese", "mehrtaegig")])

    with p.setze(m, "ANLAGEN", PR_ANLAGEN), p.setze(m, "ARENA", "Musterarena"):
        # Event-Tag, an dem es genau so voll ist wie an den Event-Tagen zuvor: die Prognose bleibt bei der Erwartung (80 %),
        # statt die Wirkung, die der jetzige Wert schon zeigt, noch einmal aufzuschlagen
        heute = D("2027-03-10")                                     # Mittwoch, Konzert um 20 Uhr
        mittwoche = [heute - timedelta(days=7 * i) for i in range(1, 7)]
        ev_kurve = lambda x: 80 if 960 <= x <= 1320 else 40
        with p.ordner() as d, p.setze(m, "OUT", d):
            welt(d, "musterplatz", 400, heute - timedelta(days=56), heute + timedelta(days=1),
                 lambda t, x: (ev_kurve(x) if t in mittwoche or (t == heute and x <= 1110) else None if t == heute else 40) if t.weekday() < 4 else None,
                 [ev(f"k{i}", t, 1200, "Musterarena", "Probekonzert") for i, t in enumerate(mittwoche + [heute])])
            daten = m.auswerten(T(2027, 3, 10, 18, 35), {"musterplatz": {"belegt": 320, "gesamt": 400, "zeit": T(2027, 3, 10, 18, 33), "p": None}}, {})
        mp = daten["anlagen"]["musterplatz"]
        p.eq("pr Prognose am Event-Tag: Wirkung belegt, jetzt so voll wie erwartet -> bleibt bei 80 %, nicht doppelt (100 %)",
             (daten["ereignisse"][0]["anlagen"]["musterplatz"]["stand"], mp["ueblich"]["n"], mp["prognose"]),
             ("belegt", 26, [[h, 80] for h in range(1140, 1321, 30)] + [[h, 40] for h in range(1350, 1440, 30)]))

        # zwei Feste am selben Ort: Ein langes Winterfest ohne Wirkung bestimmt nicht den Stand des Herbstfests
        heute = D("2027-09-10")
        with p.ordner() as d, p.setze(m, "OUT", d):
            welt(d, "uebungsfeld", 250, D("2026-10-01"), heute, lambda t, x: 50,
                 [ev("w", D("2026-11-24"), None, "Testwiese", "Winterfest", D("2026-12-23")), ev("h", D("2027-09-18"), None, "Testwiese", "Herbstfest", D("2027-10-03"))])
            daten = m.auswerten(T(2027, 9, 10, 12, 0), {}, {})
        p.eq("pr Feste je Fest gemessen: das Herbstfest ist noch nicht gemessen (nicht „keine Wirkung“ wegen des Winterfests)",
             [(e["titel"], e["anlagen"]) for e in daten["ereignisse"]], [("Herbstfest", {"uebungsfeld": {"stand": "vermutet", "text": "noch nicht gemessen"}})])

        # Konzert an jedem Samstag der letzten zehn Wochen (davor Samstage ohne): gemessen wird gegen die nächsten Samstage
        # ohne Event, auch wenn sie mehr als 4 Wochen zurückliegen
        heute = D("2027-03-13")
        samstage = [heute - timedelta(days=7 * i) for i in range(0, 11)]
        for name, kurve, stand, text, n in (
                ("ohne Wirkung", lambda x: 30, "keine", "keine messbare Wirkung (10 Events)", 8),
                ("mit Wirkung", lambda x: 70 if 960 <= x <= 1320 else 30, "belegt", "bei 10 von 10 Abendterminen am Wochenende deutlich voller als üblich", 0)):
            with p.ordner() as d, p.setze(m, "OUT", d):
                welt(d, "musterplatz", 400, D("2026-10-01"), heute, lambda t, x: kurve(x) if t in samstage else 30,
                     [ev(f"s{i}", t, 1200, "Musterarena", "Probekonzert") for i, t in enumerate(samstage)])
                daten = m.auswerten(T(2027, 3, 13, 9, 0), {}, {})
            mp, heute_ev = daten["anlagen"]["musterplatz"], daten["ereignisse"][0]["anlagen"]["musterplatz"]
            p.eq(f"pr Events an jedem Samstag ({name}): gemessen; ohne Wirkung zählen die Samstage für „üblich“, sonst trägt die Event-Kurve die Prognose",
                 (heute_ev, mp["ueblich"]["n"], mp["tage"][0]["q"], len(mp["prognose"]) > 0, max(x for _, x in mp["prognose"]) if mp["prognose"] else None),
                 ({"stand": stand, "text": text}, n, "eigen" if n else "keine", True, 30 if n else 70))

        # Pendler-Anlage, werktags 8–16 Uhr ohnehin voll, sechs Abendtermine um 19:30 (Fenster ab 15:30): Die Pendlerspitze im
        # Fenster ist keine Wirkung – „voll“ und „frühestens“ zählen nur, wo es sonst nicht voll ist
        pendler = lambda x: 10 if x < 420 else 10 + (x - 420) * 1.5 if x < 480 else 100 if x <= 960 else max(30, 100 - (x - 960) * 0.5)
        heute = D("2027-03-10")                                     # Mittwoch
        abende = [heute - timedelta(days=x) for x in (1, 7, 8, 14, 15, 21)]
        for name, abend, soll in (
                ("abends +20 Punkte", lambda x: min(100, pendler(x) + (20 if 1050 <= x <= 1380 else 0)),
                 {"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche deutlich voller als üblich"}),
                ("abends 18–21 Uhr voll", lambda x: 100 if 1080 <= x <= 1260 else pendler(x),
                 {"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche voll, frühestens 18:00"})):
            with p.ordner() as d, p.setze(m, "OUT", d):
                welt(d, "musterplatz", 400, heute - timedelta(days=56), heute,
                     lambda t, x: (abend(x) if t in abende else pendler(x)) if t.weekday() < 4 else None,
                     [ev(f"p{i}", t, 1170, "Musterarena", "Abendkonzert") for i, t in enumerate(abende + [heute])])
                daten = m.auswerten(T(2027, 3, 10, 12, 0), {}, {})
            p.eq(f"pr Pendler-Anlage ({name}): „voll“ und „frühestens“ nicht aus der Pendlerspitze im Fenster",
                 [(e["tag"], e["anlagen"]["musterplatz"]) for e in daten["ereignisse"]], [("2027-03-10", soll)])

        # dieselbe Anlage ohne eigenes „üblich“ (Termin an jedem Samstag, dazu das Muster des Betreibers): Im Streifen und in der
        # Prognose zählt die Event-Wirkung nur, wo sie über üblich hebt – nicht die Pendlerspitze 15–16 Uhr im Fenster des Termins
        heute = D("2027-03-13")
        samstage = [heute - timedelta(days=7 * i) for i in range(0, 11)]
        with p.ordner() as d, p.setze(m, "OUT", d):
            welt(d, "musterplatz", 400, D("2026-10-01"), heute,
                 lambda t, x: min(100, pendler(x) + (25 if t in samstage and 1050 <= x <= 1380 else 0)) if t.weekday() == 5 else None,
                 [ev(f"s{i}", t, 1170, "Musterarena", "Abendkonzert") for i, t in enumerate(samstage)],
                 {heute - timedelta(days=1): {"musterplatz": "2027-03-12T00:00 " + "g" * 56}})
            daten = m.auswerten(T(2027, 3, 13, 12, 0), {}, {})
        mp = daten["anlagen"]["musterplatz"]
        p.eq("pr Pendler-Anlage ohne eigenes „üblich“: Streifen (Betreiber-Muster) und Prognose nur mit der Wirkung über üblich",
             (daten["ereignisse"][0]["anlagen"]["musterplatz"], mp["ueblich"]["n"], mp["tage"][0], [h for h, x in mp["prognose"] if x >= 95], mp["prognose"][0]),
             ({"stand": "belegt", "text": "bei 10 von 10 Abendterminen am Wochenende deutlich voller als üblich"}, 0,
              {"tag": "2027-03-13", "f": list("gggggmgg"), "q": "betreiber", "e": [5, 6]}, [], [1050, 80]))

        # Pendler-Anlage, deren Spitze je Tag verschieden spät endet (um 16 Uhr ±40 min; üblich um 16 Uhr im Median 92,5 %, im
        # 75-%-Quantil 100 %), sechs Abendtermine um 19:30 mit +20 Punkten ab 17:30, an fünf davon endete die Spitze spät: Ihre
        # Flanke ist weder „voll“ noch „frühestens“, und sie hebt am Event-Tag die Prognose nicht auf „voll“
        heute = D("2027-03-10")                                     # Mittwoch
        abende = dict(zip((heute - timedelta(days=x) for x in (1, 7, 8, 14, 15, 21)), (10, 20, 20, 30, 40, -20)))
        spitze = lambda t, x, sp: pendler(x - sp)
        with p.ordner() as d, p.setze(m, "OUT", d):
            welt(d, "musterplatz", 1000, heute - timedelta(days=56), heute,
                 lambda t, x: (min(100, spitze(t, x, abende[t]) + (20 if 1050 <= x <= 1380 else 0)) if t in abende
                               else spitze(t, x, (-40, -20, -15, 20, 40)[t.toordinal() % 5])) if t.weekday() < 4 else None,
                 [ev(f"p{i}", t, 1170, "Musterarena", "Abendkonzert") for i, t in enumerate(list(abende) + [heute])])
            daten = m.auswerten(T(2027, 3, 10, 12, 0), {}, {})
        mp = daten["anlagen"]["musterplatz"]
        p.eq("pr Pendler-Anlage, Spitze endet je Tag verschieden: ihre Flanke zählt nicht als „voll“, hebt die Prognose nicht",
             (daten["ereignisse"][0]["anlagen"]["musterplatz"], [h for h, x in mp["prognose"] if h >= 960 and x >= 95], mp["prognose"][7]),
             ({"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche deutlich voller als üblich"}, [], [960, 93]))

        # „voll“ durch das Event nur als echter Übergang ins Volle (voll_uebergang) – Vergleichstage wie eben (Spitze endet um
        # 16 Uhr ±40 min, im 75-%-Quantil ab etwa 16:45 nicht mehr voll), sechs Abendtermine um 19:30: Endet die Spitze an den
        # Event-Tagen erst um 17:20 und das Event füllt nicht (+20 ab 18:30), oder pendelt die Auslastung nach der Spitze um
        # 95 %, ist das kein „voll“; füllt das Event die Anlage nach der späten Spitze erneut (18–21 Uhr), zählt erst das
        abende = [heute - timedelta(days=x) for x in (1, 7, 8, 14, 15, 21)]
        deutlich = {"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche deutlich voller als üblich"}
        for name, abend, soll in (
                ("Spitze endet spät, Event füllt nicht", lambda x: min(100, pendler(x - 80) + (20 if 1110 <= x <= 1380 else 0)), deutlich),
                ("Pendeln um 95 % an der Flanke", lambda x: pendler(x) if x <= 960 else (96 if x // 15 % 2 else 93) if x <= 1050
                 else min(100, pendler(x) + 20), deutlich),
                ("Spitze endet spät, danach füllt das Event erneut", lambda x: 100 if 1080 <= x <= 1260 else pendler(x - 80),
                 {"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche voll, frühestens 18:00"})):
            with p.ordner() as d, p.setze(m, "OUT", d):
                welt(d, "musterplatz", 1000, heute - timedelta(days=56), heute,
                     lambda t, x: (abend(x) if t in abende else spitze(t, x, (-40, -20, -15, 20, 40)[t.toordinal() % 5])) if t.weekday() < 4 else None,
                     [ev(f"p{i}", t, 1170, "Musterarena", "Abendkonzert") for i, t in enumerate(abende + [heute])])
                daten = m.auswerten(T(2027, 3, 10, 12, 0), {}, {})
            p.eq(f"pr Übergang ins Volle ({name}): Stand und Text", [(e["tag"], e["anlagen"]["musterplatz"]) for e in daten["ereignisse"]],
                 [("2027-03-10", soll)])

        # fünf von sechs Abendterminen füllen die Anlage (18–21:30 Uhr), einer hebt nur um 20 Punkte: Die Event-Wirkung je Versatz
        # ist der Median über die Events – Prognose und Streifen sind am Event-Tag ab 18 Uhr voll
        with p.ordner() as d, p.setze(m, "OUT", d):
            welt(d, "musterplatz", 1000, heute - timedelta(days=56), heute,
                 lambda t, x: ((60 if t == abende[2] else 100) if t in abende and 1080 <= x <= 1290 else 40) if t.weekday() < 4 else None,
                 [ev(f"f{i}", t, 1170, "Musterarena", "Abendkonzert") for i, t in enumerate(abende + [heute])])
            daten = m.auswerten(T(2027, 3, 10, 12, 0), {}, {})
        mp = daten["anlagen"]["musterplatz"]
        p.eq("pr fünf von sechs Terminen voll: Prognose und Streifen am Event-Tag ab 18 Uhr voll (Median über die Events)",
             (daten["ereignisse"][0]["anlagen"]["musterplatz"], [h for h, x in mp["prognose"] if x >= 95], mp["tage"][0]["f"][6]),
             ({"stand": "belegt", "text": "bei 5 von 6 Abendterminen unter der Woche voll, frühestens 18:00"}, list(range(1080, 1291, 30)), "v"))

        # „frühestens“ ist die früheste erste volle Minute über alle Events (die Prognose folgt dem Median); das Messfenster endet 2 h nach
        # Beginn (19:30 → bis 21:30, die Halbstunde ab 21:30 zählt noch, 22:00 nicht mehr)
        for name, abend, soll in (
                ("ein Termin füllt früher", lambda t, x: 100 if 1050 + 30 * (t != abende[0]) <= x <= 1290 else 40,
                 {"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche voll, frühestens 17:30"}),
                ("voll erst 21:45, noch im Fenster", lambda t, x: 100 if x >= 1305 else 60 if x >= 1170 else 40,
                 {"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche voll, frühestens 21:45"}),
                ("voll erst 22:00, nach dem Fenster", lambda t, x: 100 if x >= 1320 else 60 if x >= 1170 else 40,
                 {"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche deutlich voller als üblich"})):
            with p.ordner() as d, p.setze(m, "OUT", d):
                welt(d, "musterplatz", 1000, heute - timedelta(days=56), heute,
                     lambda t, x: (abend(t, x) if t in abende else 40) if t.weekday() < 4 else None,
                     [ev(f"r{i}", t, 1170, "Musterarena", "Abendkonzert") for i, t in enumerate(abende + [heute])])
                daten = m.auswerten(T(2027, 3, 10, 12, 0), {}, {})
            p.eq(f"pr frühestens und Fensterende ({name}): Stand und Text", daten["ereignisse"][0]["anlagen"]["musterplatz"], soll)
            if name == "ein Termin füllt früher":   # die Wirkung je Versatz ist der Median über die Events
                p.eq("pr frühestens (ein Termin füllt früher): Prognose am Event-Tag voll erst ab 18 Uhr (Median), nicht ab „frühestens“ 17:30",
                     [h for h, x in daten["anlagen"]["musterplatz"]["prognose"] if x >= 95], list(range(1080, 1291, 30)))

        # Grenze „voll“ auf ganzen Prozent wie auf der Seite: üblich 94,6 % zeigt die Seite als 95 % = voll – ein Event, das die
        # Anlage abends füllt, ist dort kein „voll, wo es sonst nicht voll ist“; bei 94,4 % (= 94 %) schon. „wirkt“ ebenso:
        # 55,0 % gegenüber 40,4 % sind auf der Seite 15 Punkte
        abende = [heute - timedelta(days=x) for x in (1, 7, 8, 14, 15, 21)]
        for name, ueb, abend, soll, voll in (
                ("üblich 94,6 %", 94.6, 100, {"stand": "vermutet",
                                               "text": "noch zu wenig gemessen (0 von 6) · Betreiber: bei Veranstaltungen in der Arena höhere Auslastung"}, (300, 26)),
                ("üblich 94,4 %", 94.4, 100, {"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche voll, frühestens 18:00"}, None),
                ("üblich 40,4 %, abends 55 %", 40.4, 55,
                 {"stand": "belegt", "text": "bei 6 von 6 Abendterminen unter der Woche deutlich voller als üblich"}, None)):
            with p.ordner() as d, p.setze(m, "OUT", d):
                welt(d, "musterplatz", 1000, heute - timedelta(days=56), heute,
                     lambda t, x: (abend if t in abende and 1080 <= x <= 1290 else ueb) if t.weekday() < 4 else None,
                     [ev(f"g{i}", t, 1170, "Musterarena", "Abendkonzert") for i, t in enumerate(abende + [heute])])
                daten = m.auswerten(T(2027, 3, 10, 12, 0), {}, {})
            mp = daten["anlagen"]["musterplatz"]
            p.eq(f"pr Grenze auf ganzen Prozent ({name}): Stand und Text wie die Seite die Werte zeigt; „voll ab“ der Tagesart",
                 (daten["ereignisse"][0]["anlagen"]["musterplatz"], mp["voll"] and (mp["voll"]["ab"], mp["voll"]["k"])), (soll, voll))


# ---------- fetch_ereignisse.py
EV_ORTE = {"Musterarena": (breite(1.99), 11.5), "Probehalle": (breite(5.99), 11.5), "Testwiese": (breite(30.5), 11.5)}
FC, GAST1, GAST2, GAST3 = (40, "FC Muster"), (901, "SV Beispiel"), (902, "TSV Probe"), (903, "SC Übung")


def oldb_spiel(nr, utc, heim, gast, liga="bl1", spieltag=20, ort=None, gruppe=None, lokal=None):
    """Spiel im Aufbau von OpenLigaDB (heim/gast: (Nummer, Name)); lokal: Ortszeit der Quelle (sonst aus utc)"""
    if lokal is None and utc:
        lokal = datetime.fromisoformat(utc.replace("Z", "+00:00")).astimezone(BERLIN).replace(tzinfo=None).isoformat()
    return {"matchID": nr, "matchDateTime": lokal, "matchDateTimeUTC": utc, "leagueShortcut": liga,
            "group": {"groupName": gruppe or f"{spieltag}. Spieltag", "groupOrderID": spieltag},
            "team1": {"teamId": heim[0], "teamName": heim[1]}, "team2": {"teamId": gast[0], "teamName": gast[1]} if gast else None, "location": ort}


def op_event(name, start, ende=None, ort="Probehalle", typ="Event"):
    e = {"@type": typ, "name": name, "startDate": start}
    if ende:
        e["endDate"] = ende
    if ort is not None:
        e["location"] = {"@type": "Place", "name": ort} if isinstance(ort, str) else ort
    return e


def op_seite(*events, mehr=""):
    """Seite der Veranstaltungsliste: JSON-LD-ItemList wie beim Olympiapark (None und fertige ListItems bleiben, wie sie sind)"""
    liste = {"@context": "https://schema.org", "@type": "ItemList", "itemListElement": [
        e if e is None or e.get("@type") == "ListItem" else {"@type": "ListItem", "position": i + 1, "item": e} for i, e in enumerate(events)]}
    return f'<html><head><script type="application/ld+json">{json.dumps(liste)}</script>{mehr}</head><body><h1>Veranstaltungen</h1></body></html>'


def ev_daten():
    """Quellen am So 10.01.2027 (Saison 2026): Spiele (OpenLigaDB) und zwei Seiten der Veranstaltungsliste"""
    team = [
        oldb_spiel(1, "2027-01-03T14:30:00Z", FC, GAST1, spieltag=16),                                    # vergangen
        oldb_spiel(2, "2027-01-16T14:30:00Z", FC, GAST2, spieltag=18),
        oldb_spiel(3, "2027-01-23T14:30:00Z", FC, GAST3, spieltag=19),                                    # Zeit noch Platzhalter
        oldb_spiel(4, "2027-01-30T17:30:00Z", GAST1, FC, spieltag=20),                                    # auswärts
        oldb_spiel(5, "2027-02-17T20:00:00Z", FC, GAST2, liga="ucl", spieltag=9, gruppe="Achtelfinale", ort={"locationStadium": "Musterarena", "locationCity": "Musterstadt"}),
        oldb_spiel(6, "2027-02-17T20:00:00Z", FC, GAST2, liga="ucl2026", spieltag=9),                     # Duplikat mit Platzhaltern
        oldb_spiel(7, "2027-05-22T18:00:00Z", FC, GAST3, liga="dfb", spieltag=6, gruppe="Finale"),       # Endspiel, neutraler Ort
        oldb_spiel(8, "2027-02-03T19:45:00Z", FC, GAST1, liga="dfb", spieltag=4, ort={"locationStadium": "Ausweichstadion"}),
        oldb_spiel(9, "2026-08-08T18:30:00Z", FC, GAST1, liga="dflsc", spieltag=1),                       # Supercup
        oldb_spiel(10, "2027-05-15T13:30:00Z", FC, GAST2, spieltag=33),                                   # wirklich gleichzeitig, Sommerzeit
        oldb_spiel(11, "2027-02-06T14:30:00Z", FC, None, spieltag=21),                                    # Gegner offen
        oldb_spiel(None, "2027-02-13T17:30:00Z", FC, GAST3, spieltag=22),                                 # ohne Nummer
        oldb_spiel(13, None, FC, GAST1, spieltag=23, lokal="2027-02-27T18:30:00"),                         # nur Ortszeit
        oldb_spiel(14, None, FC, GAST2, spieltag=24, lokal="bald"),                                       # keine Zeit
        oldb_spiel(15, "2027-06-05T19:00:00Z", FC, GAST3, liga="ucl", spieltag=13, gruppe="Finale", ort={"locationStadium": "Musterarena"}),
        "Unsinn"]
    liga = [oldb_spiel(100 + i, utc, GAST1, GAST2, spieltag=st) for i, (st, utc) in enumerate((
        (18, "2027-01-16T14:30:00Z"), (18, "2027-01-17T16:30:00Z"), (19, "2027-01-23T14:30:00Z"), (19, "2027-01-23T14:30:00Z"), (19, "2027-01-23T14:30:00Z"),
        (21, "2027-02-06T14:30:00Z"), (33, "2027-05-15T13:30:00Z"), (33, "2027-05-15T13:30:00Z")))] + [{"group": None}, "x"]
    rbm = (40_000, "EHC Muster")
    eis = [oldb_spiel(21, "2027-01-12T18:30:00Z", rbm, GAST1, liga="del", spieltag=40), oldb_spiel(22, "2027-01-14T18:30:00Z", GAST2, rbm, liga="del", spieltag=41),
           oldb_spiel(23, "2027-01-16T13:00:00Z", rbm, GAST2, liga="del", spieltag=42, ort={"locationStadium": "Probehalle Musterstadt"}),
           oldb_spiel(24, "2027-01-18T18:30:00Z", rbm, GAST3, liga="del", spieltag=43, ort={"locationStadium": "Ausweichhalle"}), None]
    seite1 = op_seite(
        op_event("Probekonzert", "2027-01-13 19:30", "2027-01-13 22:00"),
        op_event("Flohmarkt der Muster", "2027-01-01 08:00", "2027-01-12 18:00"),                     # Dauereintrag (11 Tage)
        op_event("Ohne Ort", "2027-01-14 20:00", ort=None),
        op_event("Abend auf der Nebenbühne", "2027-01-14 20:00", ort="Nebenbühne"),
        op_event("Probekonzert", "2027-01-13 20:00"),                                                # doppelt
        None, {"@type": "ListItem", "position": 7, "item": None},
        op_event("Musterschau", "2027-01-15 10:00", "2027-01-25 18:00"),                             # 10 Tage: gerade noch kein Dauereintrag (Show-Reihe)
        op_event("Nachtkonzert", "2027-01-14 20:00", "2027-01-15 01:00", typ="MusicEvent"),          # bis nach Mitternacht
        op_event("Basketball: Muster gegen Beispiel", "2027-01-20", ort="Musterarena", typ="SportsEvent"),
        op_event("Rock &amp; Roll", "2027-01-21T20:00:00+01:00", ort=[{"@type": "Place", "name": "Probehalle"}]),
        op_event("Ohne Beginn", "bald"),
        mehr='<script type="application/ld+json">{kaputt</script><script type="application/ld+json">'
             '{"@graph": [{"@type": "Event", "name": "Probetanz", "startDate": "2027-01-22 18:00", "location": "Probehalle"}]}</script>')
    seite2 = op_seite(op_event("Spätkonzert", "2027-04-15 19:00"))                                    # 95 Tage voraus: nicht weiterblättern
    return team, liga, eis, seite1, seite2


def pruefe_ereignisse(p):
    m = p.modul("fetch_ereignisse")
    pausen = []
    zeit_ersatz = types.SimpleNamespace(time=lambda: 1_800_000_000.0, sleep=pausen.append)
    T = lambda *a: datetime(*a, tzinfo=BERLIN)
    heute = date(2027, 1, 10)
    team, liga, eis, seite1, seite2 = ev_daten()
    feste = [("ORTE", EV_ORTE), ("ARENA", "Musterarena"), ("HALLE", "Probehalle"), ("WIESE", "Testwiese"), ("OLYMPIAPARK_ORTE", ("Probehalle", "Musterarena")),
             ("RBM", 40_000), ("time", zeit_ersatz), ("TEST", None)]

    @contextlib.contextmanager
    def erfunden(modul):
        """erfundene Orte statt der echten (die Mannschaft der Eishockey-Spiele mit erfundener Nummer)"""
        with contextlib.ExitStack() as stapel:
            for name, wert in feste:
                stapel.enter_context(p.setze(modul, name, wert))
            yield

    p.eq("ereignisse Vorgaben", (m.ABSTAND_H, m.HALTEN, m.SEITEN, m.VORAUS, m.DAUER, m.WETTBEWERBE), (6, 400, 4, 90, 10, ("bl1", "dfb", "ucl")))
    with p.umgebung(EREIGNISSE_JETZT="2027-07-01T12:34"):
        p.eq("ereignisse jetzt: Vorgabe gilt als Ortszeit", m.jetzt().isoformat(), "2027-07-01T12:34:00+02:00")
    with p.umgebung(EREIGNISSE_JETZT=None), p.setze(m, "datetime", uhr(datetime(2027, 1, 13, 9, 30, tzinfo=UTC))):
        p.eq("ereignisse jetzt: ohne Vorgabe die Uhr in Ortszeit", m.jetzt().isoformat(), "2027-01-13T10:30:00+01:00")
    with netz(p, [(r".", "Spielplan – ok".encode() + b"\xff")]) as abrufe:
        p.eq("ereignisse holen: UTF-8, kaputte Bytes ersetzt", m.holen("https://quelle.example/x"), "Spielplan – ok�")
    p.eq("ereignisse holen: Kennung und Sprache", [abrufe[0]["kopf"].get(k) for k in ("user-agent", "accept-language")], [m.UA, "de"])
    with p.ordner() as d:
        m.schreiben(d / "e.json", {"ä": None})
        p.eq("ereignisse schreiben, lesen", ((d / "e.json").read_text(encoding="utf-8"), m.lesen(d / "e.json", {}), m.lesen(d / "fehlt.json", {"v": 0}), sorted(x.name for x in d.iterdir())),
             ('{"ä":null}\n', {"ä": None}, {"v": 0}, ["e.json"]))

    with erfunden(m):
        # Einträge
        gut = m.eintrag("hand", "hand-1", date(2027, 3, 1), 1170, None, "Musterarena", "Musterkonzert", "konzert")
        p.eq("ereignisse eintrag: Aufbau", gut, {"id": "hand-1", "tag": "2027-03-01", "beginn": 1170, "ende": None, "ort": "Musterarena", "titel": "Musterkonzert",
                                                 "art": "konzert", "quelle": "hand", "uhrzeit_offen": False})
        x = m.eintrag("hand", "h", date(2027, 3, 1), None, date(2027, 3, 1), "Musterarena", "  Muster \n Konzert " + "x" * 200, "konzert", 1)
        p.eq("ereignisse eintrag: Ende am selben Tag entfällt, Titel bereinigt und gekürzt", (x["ende"], x["titel"][:15], len(x["titel"]), x["uhrzeit_offen"]),
             (None, "Muster Konzert ", 120, True))
        schief = [dict(gut, ort="Nirgendwo"), dict(gut, art="zirkus"), dict(gut, beginn=1440), dict(gut, beginn=True), dict(gut, beginn="19:30"),
                  dict(gut, ende="2027-03-01"), dict(gut, uhrzeit_offen=1), dict(gut, tag="2027-02-30"), {k: v for k, v in gut.items() if k != "quelle"}, dict(gut, titel=None)]
        p.eq("ereignisse gueltig", [m.gueltig(e) for e in [gut, dict(gut, ende="2027-03-02", beginn=None)] + schief], [True, True] + [False] * len(schief))

        # OpenLigaDB
        p.eq("ereignisse saison", [m.saison(date(2027, 6, 30)), m.saison(date(2027, 7, 1))], [2026, 2027])
        p.eq("ereignisse anstoss: Weltzeit -> Ortszeit (Winter, Sommer), sonst die Ortszeit der Quelle", [
            m.anstoss({"matchDateTimeUTC": "2027-01-16T14:30:00Z"}).isoformat(), m.anstoss({"matchDateTimeUTC": "2027-05-15T13:30:00Z"}).isoformat(),
            m.anstoss({"matchDateTimeUTC": None, "matchDateTime": "2027-02-27T18:30:00"}).isoformat(), m.anstoss({"matchDateTime": "bald"}), m.anstoss({})],
            ["2027-01-16T15:30:00+01:00", "2027-05-15T15:30:00+02:00", "2027-02-27T18:30:00+01:00", None, None])
        p.eq("ereignisse platzhalter: Spieltage bis 32 mit einer Zeit für alle Spiele", m.platzhalter(liga), {19})
        p.eq("ereignisse platzhalter: Unsinn", [m.platzhalter(None), m.platzhalter([])], [set(), set()])
        spiele = [(f"{m.OLDB}/getmatchesbyteamid/40/4/20$", team), (f"{m.OLDB}/getmatchdata/bl1/2026$", liga), (f"{m.OLDB}/getmatchdata/del/2026$", eis)]
        with netz(p, spiele) as abrufe:
            r = m.fussball(heute)
        p.eq("ereignisse fussball: zwei Abrufe (Spiele der Mannschaft, Bundesliga der Saison)", [x["url"] for x in abrufe],
             [f"{m.OLDB}/getmatchesbyteamid/40/4/20", f"{m.OLDB}/getmatchdata/bl1/2026"])
        p.eq("ereignisse fussball: Heimspiele in Liga, Pokal, Champions League; Platzhalter-Zeit offen",
             [(e["id"], e["tag"], e["beginn"], e["titel"], e["uhrzeit_offen"]) for e in r], [
                 ("fussball-1", "2027-01-03", 930, "FC Muster – SV Beispiel", False), ("fussball-2", "2027-01-16", 930, "FC Muster – TSV Probe", False),
                 ("fussball-3", "2027-01-23", 930, "FC Muster – SC Übung", True), ("fussball-5", "2027-02-17", 1260, "FC Muster – TSV Probe", False),
                 ("fussball-10", "2027-05-15", 930, "FC Muster – TSV Probe", False), ("fussball-11", "2027-02-06", 930, "FC Muster – Gegner offen", False),
                 ("fussball-" + m.kennung(date(2027, 2, 13), "SC Übung"), "2027-02-13", 1110, "FC Muster – SC Übung", False),
                 ("fussball-13", "2027-02-27", 1110, "FC Muster – SV Beispiel", False), ("fussball-15", "2027-06-05", 1260, "FC Muster – SC Übung", False)])
        p.eq("ereignisse fussball: Ort, Art, Quelle", {(e["ort"], e["art"], e["quelle"], e["ende"]) for e in r}, {("Musterarena", "fussball", "fussball", None)})
        with netz(p, [(r"/getmatchesbyteamid/", {"fehler": 1}), (r"/getmatchdata/", liga)]):
            p.wirft("ereignisse fussball: unerwartete Antwort", lambda: m.fussball(heute), ValueError)
        with netz(p, [(r"/getmatchesbyteamid/", team), (r"/getmatchdata/", "<html>Wartung</html>")]):
            p.wirft("ereignisse fussball: kein JSON", lambda: m.fussball(heute), ValueError)
        # Ende Juni: Der Spielplan der neuen Saison steht schon in der Liste (Platzhalter am 1. Spieltag), die laufende Saison
        # wechselt erst am 1. Juli – geprüft wird je Saison der Spiele
        juni = [dict(oldb_spiel(31, "2027-05-15T13:30:00Z", FC, GAST1, spieltag=33), leagueSeason=2026),
                dict(oldb_spiel(32, "2027-08-28T13:30:00Z", FC, GAST2, spieltag=1), leagueSeason=2027),
                dict(oldb_spiel(33, "2027-09-04T13:30:00Z", FC, GAST3, spieltag=2), leagueSeason=True)]       # unbrauchbar: laufende Saison
        liga_alt = [dict(oldb_spiel(200 + i, utc, GAST1, GAST2, spieltag=st), leagueSeason=2026) for i, (st, utc) in enumerate((
            (1, "2026-08-21T18:30:00Z"), (1, "2026-08-22T13:30:00Z"), (2, "2026-08-29T13:30:00Z"), (2, "2026-08-30T15:30:00Z")))]
        liga_neu = [dict(oldb_spiel(300 + i, "2027-08-28T13:30:00Z", GAST1, GAST2, spieltag=1), leagueSeason=2027) for i in range(3)]
        with netz(p, [(r"/getmatchesbyteamid/", juni), (r"/getmatchdata/bl1/2026$", liga_alt), (r"/getmatchdata/bl1/2027$", liga_neu)]) as abrufe:
            r = m.fussball(date(2027, 6, 25))
        p.eq("ereignisse fussball Ende Juni: Platzhalter je Saison der Spiele (neue Saison schon im Spielplan)",
             ([x["url"].rsplit("/", 1)[1] for x in abrufe], [(e["id"], e["uhrzeit_offen"]) for e in r]),
             (["20", "2026", "2027"], [("fussball-31", False), ("fussball-32", True), ("fussball-33", False)]))
        with netz(p, [(r"/getmatchesbyteamid/", [s for s in team if isinstance(s, dict) and s["leagueShortcut"] != "bl1"])]) as abrufe:
            r = m.fussball(heute)
        p.eq("ereignisse fussball: ohne Bundesliga-Heimspiel kein Abruf des Spielplans", (len(abrufe), len(r)), (1, 2))
        with netz(p, spiele) as abrufe:
            r = m.eishockey(heute)
        p.eq("ereignisse eishockey: Heimspiele in der Halle", ([x["url"] for x in abrufe], [(e["id"], e["tag"], e["beginn"], e["ort"], e["titel"], e["art"]) for e in r]),
             ([f"{m.OLDB}/getmatchdata/del/2026"], [("eishockey-21", "2027-01-12", 1170, "Probehalle", "EHC Muster – SV Beispiel", "eishockey"),
                                                     ("eishockey-23", "2027-01-16", 840, "Probehalle", "EHC Muster – TSV Probe", "eishockey")]))

        # Veranstaltungsliste (JSON-LD)
        p.eq("ereignisse zeitpunkt", [m.zeitpunkt(x) for x in ("2027-01-13 17:30", " 2027-01-13T16:30:00Z", "2027-07-13", "13.01.2027", None)],
             [(T(2027, 1, 13, 17, 30), True), (T(2027, 1, 13, 17, 30), True), (T(2027, 7, 13), False), None, None])
        p.eq("ereignisse art_von", [m.art_von(x) for x in ("Basketball: Muster gegen Beispiel", "EuroLeague-Abend", "Eishockey: Muster", "Probekonzert")],
             ["basketball", "basketball", "eishockey", "sonstiges"])
        p.eq("ereignisse jsonld_events: Listen, ListItem, @graph, null, kaputte Blöcke", [e["name"] for e in m.jsonld_events(seite1)],
             ["Probekonzert", "Flohmarkt der Muster", "Ohne Ort", "Abend auf der Nebenbühne", "Probekonzert", "Musterschau", "Nachtkonzert",
              "Basketball: Muster gegen Beispiel", "Rock &amp; Roll", "Ohne Beginn", "Probetanz"])
        regeln = [(r"/veranstaltungen/$", seite1), (r"/veranstaltungen/\?page=2$", seite2)]
        with netz(p, regeln) as abrufe:
            r = m.olympiapark(heute)
        k = lambda tag, ort, titel: "olympiapark-" + m.kennung(date.fromisoformat(tag), ort, titel)
        p.eq("ereignisse olympiapark: Orte der Liste, ohne Dauereinträge und Doppelte; mehrtägig, bis nach Mitternacht",
             [(e["id"], e["tag"], e["beginn"], e["ende"], e["ort"], e["titel"], e["art"]) for e in r], [
                 (k("2027-01-13", "Probehalle", "Probekonzert"), "2027-01-13", 1170, None, "Probehalle", "Probekonzert", "sonstiges"),
                 (k("2027-01-15", "Probehalle", "Musterschau"), "2027-01-15", 600, "2027-01-25", "Probehalle", "Musterschau", "sonstiges"),
                 (k("2027-01-14", "Probehalle", "Nachtkonzert"), "2027-01-14", 1200, None, "Probehalle", "Nachtkonzert", "sonstiges"),
                 (k("2027-01-20", "Musterarena", "Basketball: Muster gegen Beispiel"), "2027-01-20", None, None, "Musterarena", "Basketball: Muster gegen Beispiel", "basketball"),
                 (k("2027-01-21", "Probehalle", "Rock & Roll"), "2027-01-21", 1200, None, "Probehalle", "Rock & Roll", "sonstiges"),
                 (k("2027-01-22", "Probehalle", "Probetanz"), "2027-01-22", 1080, None, "Probehalle", "Probetanz", "sonstiges"),
                 (k("2027-04-15", "Probehalle", "Spätkonzert"), "2027-04-15", 1140, None, "Probehalle", "Spätkonzert", "sonstiges")])
        p.eq("ereignisse olympiapark: Seite 2 reicht über 90 Tage -> keine dritte; Pause vor jeder weiteren Seite",
             ([x["url"] for x in abrufe], pausen), ([m.OLYMPIAPARK, m.OLYMPIAPARK + "?page=2"], [1]))
        del pausen[:]
        with netz(p, [(r".", seite1)]) as abrufe:
            m.olympiapark(heute)
        p.eq("ereignisse olympiapark: höchstens 4 Seiten", (len(abrufe), pausen), (4, [1, 1, 1]))
        del pausen[:]
        with netz(p, [(r"/veranstaltungen/$", seite1), (r"\?page=2$", op_seite())]) as abrufe:
            p.eq("ereignisse olympiapark: leere Seite beendet das Blättern", (len(m.olympiapark(heute)), len(abrufe)), (6, 2))
        with netz(p, [(r"/veranstaltungen/$", seite1), (r"\?page=2$", (500, ""))]):
            p.wirft("ereignisse olympiapark: gestörte Seite ist ein Fehler der Quelle", lambda: m.olympiapark(heute), urllib.error.HTTPError)
        del pausen[:]

        # Wiesn, Hand-Liste
        p.eq("ereignisse wiesn: feste Werte", [[x.isoformat() for x in m.wiesn(y)] for y in (2026, 2027, 2028)],
             [["2026-09-19", "2026-10-04"], ["2027-09-18", "2027-10-03"], ["2028-09-16", "2028-10-03"]])
        p.eq("ereignisse oktoberfest: dieses und nächstes Jahr", [(e["id"], e["tag"], e["beginn"], e["ende"], e["ort"], e["art"]) for e in m.oktoberfest(heute)],
             [("wiesn-2027", "2027-09-18", None, "2027-10-03", "Testwiese", "fest"), ("wiesn-2028", "2028-09-16", None, "2028-10-03", "Testwiese", "fest")])
        q = "https://quelle.example/"
        hand = {"hinweis": "erfunden", "liste": [
            {"tag": "2027-02-01", "ende": "2027-02-05", "ort": "Testwiese", "titel": "Probefest", "art": "fest", "quelle": q + "fest"},
            {"tag": "2027-03-01", "beginn": "19:30", "ort": "Musterarena", "titel": "Musterkonzert", "art": "konzert", "quelle": "http://quelle.example/k"},
            {"tag": "2027-03-02", "beginn": "24:00", "ort": "Musterarena", "titel": "Zu spät", "art": "konzert", "quelle": q},
            {"tag": "2027-03-02", "beginn": "abends", "ort": "Musterarena", "titel": "Unklar", "art": "konzert", "quelle": q},
            {"tag": "2027-03-02", "ort": "Nirgendwo", "titel": "Ohne Lage", "art": "konzert", "quelle": q},
            {"tag": "2027-03-02", "ort": "Musterarena", "titel": "Zirkus", "art": "zirkus", "quelle": q},
            {"tag": "2027-03-02", "ort": "Musterarena", "titel": " ", "art": "konzert", "quelle": q},
            {"tag": "2027-03-02", "ort": "Musterarena", "titel": "Ohne Quelle", "art": "konzert"},
            {"tag": "2027-03-02", "ort": "Musterarena", "titel": "Quelle ohne Adresse", "art": "konzert", "quelle": "quelle.example"},
            {"tag": "2027-03-05", "ende": "2027-03-04", "ort": "Musterarena", "titel": "Rückwärts", "art": "konzert", "quelle": q},
            {"tag": "2027-02-30", "ort": "Musterarena", "titel": "Kein Tag", "art": "konzert", "quelle": q}, "Unsinn"]}
        with p.ordner() as d, p.setze(m, "HAND", d / "hand.json"):
            p.wirft("ereignisse hand: Datei fehlt", lambda: m.hand(heute), OSError)
            (d / "hand.json").write_text("[]", encoding="utf-8")
            p.wirft("ereignisse hand: falscher Aufbau", lambda: m.hand(heute), ValueError)
            (d / "hand.json").write_text(json.dumps(hand), encoding="utf-8")
            aus, r = starte(p, m.hand, heute)
        p.eq("ereignisse hand: nur vollständige Einträge mit Quelle, schiefe gezählt", (aus, [(e["id"], e["tag"], e["beginn"], e["ende"], e["ort"], e["titel"], e["art"]) for e in r]),
             ("Hand-Liste: unbrauchbare Einträge übersprungen: 10\n",
              [("hand-" + m.kennung(date(2027, 2, 1), "Testwiese", "Probefest"), "2027-02-01", None, "2027-02-05", "Testwiese", "Probefest", "fest"),
               ("hand-" + m.kennung(date(2027, 3, 1), "Musterarena", "Musterkonzert"), "2027-03-01", 1170, None, "Musterarena", "Musterkonzert", "konzert")]))
    # die echte Hand-Liste: jeder Eintrag brauchbar (mit Quelle, bekanntem Ort); geprüft wird nur die Anzahl
    aus, r = starte(p, m.hand, date(2026, 12, 12))
    p.eq("ereignisse hand: data/ereignisse_hand.json ohne schiefe Einträge", (aus, len(r) if isinstance(r, list) else r), ("", len(lies(m.HAND)["liste"])))
    # … und mehrfache Termine vollständig, wie in ihren Belegen (geprüft an den Quellen, Dezember 2026): ein fehlender Termin
    # zählte sonst als gewöhnlicher Tag in „üblich“ und erschiene als „auffällig“
    termine = {}
    for e in r if isinstance(r, list) else []:
        termine.setdefault(e["titel"], []).append((e["tag"], e["beginn"], e["ort"]))
    a = lambda *tage, beginn=1140: [(t, beginn, "Allianz Arena") for t in tage]
    p.eq("ereignisse hand: Konzerte an allen Terminen ihres Belegs", {t: termine.get(t) for t in ("Bon Jovi", "Oasis", "Bruno Mars")},
         {"Bon Jovi": a("2027-06-16", "2027-06-18"), "Oasis": a("2027-07-02", "2027-07-03", "2027-07-06", beginn=1080),
          "Bruno Mars": a("2027-07-11", "2027-07-13", "2027-07-14")})

    # main(): Abstand je Quelle, Ausfall behält den letzten Stand, Vergangenes bleibt HALTEN Tage
    antworten = {"team": team, "liga": liga, "eis": eis, "s1": seite1, "s2": seite2}
    regeln = [(r"/getmatchesbyteamid/40/4/20$", lambda a: antworten["team"]), (r"/getmatchdata/bl1/2026$", lambda a: antworten["liga"]),
              (r"/getmatchdata/del/2026$", lambda a: antworten["eis"]), (r"/veranstaltungen/$", lambda a: antworten["s1"]), (r"/veranstaltungen/\?page=2$", lambda a: antworten["s2"])]
    ausgaben = []

    def lauf_main(wann):
        del pausen[:]
        with p.umgebung(EREIGNISSE_JETZT=wann), netz(p, regeln) as abrufe:
            aus, r = starte(p, m.main)
        ausgaben.append(aus)
        return aus, r, len(abrufe)
    hand["liste"] = hand["liste"][:2]
    with p.ordner() as d, erfunden(m), p.setze(m, "OUT", d), p.setze(m, "HAND", d / "hand.json"), p.setze(sys, "argv", ["fetch_ereignisse.py"]):
        (d / "hand.json").write_text(json.dumps(hand), encoding="utf-8")
        ziel = d / "ereignisse.json"
        aus, r, n = lauf_main("2027-01-10T12:00")
        daten = lies(ziel)
        stand = "2027-01-10T12:00:00+01:00"
        p.eq("ereignisse main (1): alle Quellen gelesen", (r, n, aus), (None, 5, "fussball: 9 Einträge\neishockey: 2 Einträge\nolympiapark: 7 Einträge\nwiesn: 2 Einträge\n"
                                                                    "hand: 2 Einträge\ngespeichert: 22 Ereignisse, davon künftig 21\n"))
        p.eq("ereignisse main (1): Kopf, Stand je Quelle, Orte mit Lage", {k: daten[k] for k in ("v", "stand", "quellen", "orte")},
             {"v": 1, "stand": stand, "quellen": {q: {"stand": stand, "ok": True} for q in ("fussball", "eishockey", "olympiapark", "wiesn", "hand")},
              "orte": {o: {"lat": x[0], "lon": x[1]} for o, x in EV_ORTE.items()}})
        liste = daten["liste"]
        p.eq("ereignisse main (1): Liste geordnet nach Tag und Beginn, jeder Eintrag gültig, Kennungen eindeutig",
             (liste == sorted(liste, key=lambda e: (e["tag"], -1 if e["beginn"] is None else e["beginn"], e["ort"], e["titel"], e["id"])),
              all(m.gueltig(e) for e in liste), len({e["id"] for e in liste})), (True, True, 22))
        p.eq("ereignisse main (1): Datenstand je Quelle gelungen", [ds_stand("ereignisse-" + q) for q in ("fussball", "eishockey", "olympiapark", "wiesn", "hand")],
             [(True, None, None, "2027-01-10T11:00:00Z", n) for n in (9, 2, 7, 2, 2)])

        vorher = ziel.read_bytes()
        aus, r, n = lauf_main("2027-01-10T15:00")
        p.eq("ereignisse main (2): nach 3 h fragt keine Netzquelle, nichts Neues, nichts geschrieben", (r, n, ziel.read_bytes() == vorher, aus.splitlines()),
             (None, 0, True, [f"{q}: zuletzt vor weniger als 6 h gefragt – letzter Stand bleibt" for q in ("fussball", "eishockey", "olympiapark")]
              + ["wiesn: 2 Einträge", "hand: 2 Einträge", "nichts Neues – nichts geschrieben"]))
        p.eq("ereignisse main (2): nicht gefragte Netzquellen ohne Versuch, lokale Quellen neu", [ds_stand("ereignisse-" + q)[3] for q in ("fussball", "eishockey", "olympiapark", "wiesn", "hand")],
             ["2027-01-10T11:00:00Z"] * 3 + ["2027-01-10T14:00:00Z"] * 2)

        antworten["team"] = [s for s in team if not isinstance(s, dict) or s["matchID"] not in (1, 2)] + [oldb_spiel(16, "2027-03-06T14:30:00Z", FC, GAST1, spieltag=24)]
        antworten["s1"] = (500, "")
        aus, r, n = lauf_main("2027-01-10T18:00")
        daten = lies(ziel)
        ids = {e["id"] for e in daten["liste"]}
        p.eq("ereignisse main (3): nach 6 h neu gefragt; Ausfall -> Fehler am Ende, letzter Stand der Quelle bleibt",
             (type(r), str(r), n, "olympiapark: nicht lesbar (HTTPError) – letzter Stand bleibt" in aus, daten["quellen"]["olympiapark"], sum(1 for x in daten["liste"] if x["quelle"] == "olympiapark")),
             (SystemExit, "1 Quelle(n) ausgefallen – ihr letzter Stand bleibt", 4, True, {"stand": "2027-01-10T18:00:00+01:00", "ok": False}, 7))
        p.eq("ereignisse main (3): Vergangenes bleibt, Künftiges folgt der Quelle", ("fussball-1" in ids, "fussball-2" in ids, "fussball-16" in ids), (True, False, True))
        p.eq("ereignisse main (3): Datenstand – Olympiapark „http“ 500 (trotz Abbruch), Fußball gelungen",
             (ds_stand("ereignisse-olympiapark")[:4], ds_stand("ereignisse-fussball")[:4]), ((False, "http", 500, "2027-01-10T17:00:00Z"), (True, None, None, "2027-01-10T17:00:00Z")))

        alt = lies(ziel)
        muster = next(e for e in alt["liste"] if e["id"] == "fussball-1")
        tag = lambda n: (heute - timedelta(days=n)).isoformat()
        alt["liste"] += [dict(muster, id="alt-400", tag=tag(400)), dict(muster, id="alt-401", tag=tag(401)), dict(muster, id="alt-lang", tag=tag(405), ende=tag(399)),
                         dict(muster, id="schief", ort="Nirgendwo"), "Unsinn"]
        ziel.write_text(json.dumps(alt), encoding="utf-8")
        aus, r, n = lauf_main("2027-01-10T20:00")
        neu = lies(ziel)
        p.eq("ereignisse main (4): ohne Abruf; älter als 400 Tage und Schiefes fällt heraus", (r, n, {e["id"] for e in neu["liste"]} - ids, ids - {e["id"] for e in neu["liste"]},
                                                                                          neu["quellen"]["olympiapark"]),
             (None, 0, {"alt-400", "alt-lang"}, set(), {"stand": "2027-01-10T18:00:00+01:00", "ok": False}))
        p.eq("ereignisse main: Protokolle ohne Anlagen", sorted({x for a in PR_ANLAGEN for x in a[:3] for aus in ausgaben if x in aus}), [])
        p.eq("ereignisse main: nur diese Dateien", sorted(x.name for x in d.iterdir()), ["ereignisse.json", "hand.json"])

    # erster Lauf, alle Netzquellen gestört: Wiesn und Hand-Liste stehen trotzdem in der Datei, der Lauf scheitert
    antworten.update(team=(503, ""), liga=(503, ""), eis=TimeoutError("timed out"), s1=(503, ""))
    with p.ordner() as d, erfunden(m), p.setze(m, "OUT", d), p.setze(m, "HAND", d / "hand.json"), p.setze(sys, "argv", ["fetch_ereignisse.py"]):
        (d / "hand.json").write_text(json.dumps(hand), encoding="utf-8")
        aus, r, n = lauf_main("2027-01-10T12:00")
        daten = lies(d / "ereignisse.json")
        p.eq("ereignisse main (neu, alles gestört): lokale Quellen gespeichert, Lauf scheitert", (type(r), str(r), n, [q["ok"] for q in daten["quellen"].values()], len(daten["liste"])),
             (SystemExit, "3 Quelle(n) ausgefallen – ihr letzter Stand bleibt", 3, [False, False, False, True, True], 4))
        p.eq("ereignisse main (neu, alles gestört): Datenstand je Quelle mit Fehlerart", [ds_stand("ereignisse-" + q)[:3] for q in ("fussball", "eishockey", "olympiapark", "wiesn", "hand")],
             [(False, "http", 503), (False, "netz", None), (False, "http", 503), (True, None, None), (True, None, None)])
        (d / "hand.json").unlink()
        aus, r, n = lauf_main("2027-01-10T23:00")
        p.eq("ereignisse main: Hand-Liste fehlt -> „leer“", ds_stand("ereignisse-hand")[:3], (False, "leer", None))
    del pausen[:]

    # eine Quelle antwortet gültig, aber ohne Termine (Sommerpause, neue Saison noch nicht eingetragen): ohne bekannte künftige
    # Termine der Quelle ist das ein Erfolg mit 0; kannte sie künftige Termine, ist es verdächtig – „leer“, ihr letzter Stand bleibt
    antworten.update(team=team, liga=liga, eis=[], s1=seite1, s2=seite2)
    with p.ordner() as d, erfunden(m), p.setze(m, "OUT", d), p.setze(m, "HAND", d / "hand.json"), p.setze(sys, "argv", ["fetch_ereignisse.py"]):
        (d / "hand.json").write_text(json.dumps(hand), encoding="utf-8")
        aus, r, n = lauf_main("2027-01-10T12:00")
        daten = lies(d / "ereignisse.json")
        p.eq("ereignisse main (leer, nichts Künftiges bekannt): Erfolg mit 0 Einträgen, kein Ausfall",
             (r, "eishockey: 0 Einträge" in aus, daten["quellen"]["eishockey"]["ok"], ds_stand("ereignisse-eishockey")), (None, True, True, (True, None, None, "2027-01-10T11:00:00Z", 0)))
        antworten["eis"] = eis
        lauf_main("2027-01-10T18:00")
        antworten.update(eis=[], team=[])
        aus, r, n = lauf_main("2027-01-11T00:00")
        daten = lies(d / "ereignisse.json")
        p.eq("ereignisse main (leer, Künftiges bekannt): „leer“, letzter Stand bleibt, Lauf scheitert",
             (type(r), str(r), ds_stand("ereignisse-eishockey")[:3], ds_stand("ereignisse-fussball")[:3], daten["quellen"]["eishockey"]["ok"],
              sum(1 for x in daten["liste"] if x["quelle"] == "eishockey"), ds_stand("ereignisse-olympiapark")[:2]),
             (SystemExit, "2 Quelle(n) ausgefallen – ihr letzter Stand bleibt", (False, "leer", None), (False, "leer", None), False, 2, (True, None)))
        # alle Quellen gelesen, dann scheitert das Schreiben der Datei: kein Erfolg im Datenstand, sondern „intern“
        antworten.update(eis=eis, team=team)
        with p.setze(m, "schreiben", lambda *a: (_ for _ in ()).throw(OSError("voll"))):
            aus, r, n = lauf_main("2027-01-11T06:00")
        p.eq("ereignisse main: Schreiben scheitert nach dem Abruf -> Datenstand „intern“ (alle gefragten Quellen)",
             (type(r), n, [ds_stand("ereignisse-" + q)[:2] for q in ("fussball", "eishockey", "olympiapark", "wiesn", "hand")]), (OSError, 5, [(False, "intern")] * 5))
    del pausen[:]

    # Aufruf „--test ORDNER“ mit EREIGNISSE_OUT und EREIGNISSE_JETZT: Quellen aus Dateien, kein Netz, keine Pausen
    with p.ordner() as d:
        (d / "quelle").mkdir()
        for datei, inhalt in (("fussball_team.json", team), ("fussball_bl1_2026.json", liga), ("eishockey_del.json", eis)):
            (d / "quelle" / datei).write_text(json.dumps(inhalt), encoding="utf-8")
        (d / "quelle" / "olympiapark_1.html").write_text(seite1, encoding="utf-8")
        (d / "hand.json").write_text(json.dumps(hand), encoding="utf-8")
        try:
            with p.setze(sys, "argv", ["fetch_ereignisse.py", "--test", str(d / "quelle")]), p.umgebung(EREIGNISSE_OUT=str(d / "ziel"), EREIGNISSE_JETZT="2027-01-10T12:00"):
                t = p.modul("fetch_ereignisse", neu=True)
                p.eq("ereignisse --test: Ordner aus Aufruf und Umgebung", (t.TEST, t.OUT), (d / "quelle", d / "ziel"))
                with erfunden(t), p.setze(t, "TEST", d / "quelle"), p.setze(t, "HAND", d / "hand.json"), netz(p, []) as abrufe, wie_von_hand(p, d):
                    aus, r = starte(p, t.main)
                p.eq("ereignisse --test: Datenstand im Zielordner, nicht im Projekt", (ds_in(d / "ziel", "ereignisse-olympiapark"), (d / "projekt").exists()),
                     ((True, "2027-01-10T11:00:00Z"), False))
                p.eq("ereignisse --test: Lauf aus Dateien (Seite 2 fehlt: Ende der Liste)", (r, abrufe, pausen, len(lies(d / "ziel" / "ereignisse.json")["liste"]), aus.splitlines()[2]),
                     (None, [], [], 21, "olympiapark: 6 Einträge"))
                # ohne EREIGNISSE_OUT schreibt der Testaufruf seine Daten nach data/ (hier „das Projekt“ d/projekt) – den Datenstand nicht
                with erfunden(t), p.setze(t, "OUT", d / "projekt" / "data"), p.setze(t, "TEST", d / "quelle"), p.setze(t, "HAND", d / "hand.json"), netz(p, []), wie_von_hand(p, d):
                    aus, r = starte(p, t.main)
                p.eq("ereignisse --test ohne EREIGNISSE_OUT: Daten in data/, kein Eintrag in data/quellen.json",
                     (r, (d / "projekt" / "data" / "ereignisse.json").exists(), (d / "projekt" / "data" / "quellen.json").exists()), (None, True, False))
                del pausen[:]
        finally:
            with p.setze(sys, "argv", ["fetch_ereignisse.py"]), p.umgebung(EREIGNISSE_OUT=None):
                p.modul("fetch_ereignisse", neu=True)


# ---------- alle Skripte: Kodierung
def pruefe_kodierung(p):
    """Textdateien werden ausdrücklich als UTF-8 gelesen und geschrieben – sonst entschiede die Einstellung des Rechners
    (Umlaute in Titeln, Namen, Hinweisen). Geprüft am Quelltext: read_text, write_text und open() im Textmodus."""
    import ast
    ohne = []
    for datei in sorted(Path(__file__).resolve().parent.parent.glob("*.py")):
        for k in ast.walk(ast.parse(datei.read_text(encoding="utf-8"))):
            if not isinstance(k, ast.Call):
                continue
            f = k.func
            modus = (k.args[1:2] or [kw.value for kw in k.keywords if kw.arg == "mode"] or [None])[0]
            text = (isinstance(f, ast.Attribute) and f.attr in ("read_text", "write_text")) or (
                isinstance(f, ast.Name) and f.id == "open" and not (isinstance(modus, ast.Constant) and "b" in str(modus.value)))
            if text and not any(kw.arg == "encoding" for kw in k.keywords):
                ohne.append(f"{datei.name}:{k.lineno}")
    p.eq("Kodierung: jede Textdatei mit encoding (Skripte unter scripts/)", ohne, [])


# ---------- Ablauf
TEILE = (pruefe_baeder, pruefe_programm, pruefe_kino, pruefe_germering, pruefe_soll, pruefe_pollen, pruefe_ferien, pruefe_pr, pruefe_pr_lauf,
         pruefe_pr_faelle, pruefe_ereignisse, pruefe_selbsttest, pruefe_kodierung)


def lauf(p):
    p.eq("Prüflauf: sys.argv neutral (kein Teilname, den ein Skript als Datei nähme)", sys.argv, ["pruefen"])
    for teil in TEILE:
        try:
            teil(p)
        except (Exception, SystemExit):      # ein abgebrochener Abschnitt zählt als Fehler, die übrigen laufen weiter
            p.eq(f"{teil.__name__}: abgebrochen\n{traceback.format_exc()}", "abgebrochen", "durchgelaufen")
