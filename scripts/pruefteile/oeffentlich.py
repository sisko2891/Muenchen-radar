"""Prüfteil „öffentlich“: die Abgleich-Skripte für öffentliche Quellen und der Selbsttest – ohne Netz.

Geprüft werden fetch_baeder, fetch_events, fetch_kino, fetch_germering, fetch_soll, fetch_pollen, fetch_ferien und
selbsttest: jede Lese- und Auswertefunktion mit üblichen und schiefen Eingaben (leer, anderer Aufbau, Unsinn, fehlende
Felder, Umlaute, Jahreswechsel, Sommer-/Winterzeit, Doppelte, Reihenfolge, Obergrenzen) und main() von Anfang bis Ende
gegen nachgestellte Quellen – auch wenn eine Quelle ausfällt.

Alle Daten sind erfunden (Namen, Nummern, Zeiten, Preise, Adressen); nachgebaut ist nur der Aufbau, den die Skripte
erwarten. Geschrieben wird ausschließlich in Wegwerf-Ordner, die Uhr steht in jeder Prüfung fest (unabhängig von Datum,
Wochentag und Zeitzone des Rechners).
"""
import contextlib
import csv
import hashlib
import io
import json
import re
import sys
import traceback
import types
import urllib.error
import urllib.parse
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
        with netz(p, [(r"visitorCount\?t=", TimeoutError("timed out")), (r"visitorCount\?area_id=", (500, ""))]) as abrufe, p.still():
            p.wirft("baeder zaehlung: alles gestört -> Fehler", lambda: b.zaehlung(["9001"]), ValueError)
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

    # Auswertung: Fenster, „üblich“ je Wochentag und Stunde, heute, letzter Wert
    def verlauf(d, monate):
        for monat, inhalt in monate.items():
            (d / "baeder").mkdir(exist_ok=True)
            (d / "baeder" / f"{monat}.json").write_text(json.dumps(inhalt), encoding="utf-8")

    with p.ordner() as d, p.setze(b, "OUT", d):
        p.eq("baeder auswerten: ohne Verlauf", b.auswerten(datetime(2027, 1, 11, 10, 20, tzinfo=BERLIN), {}), ({}, None, 0, None))
        verlauf(d, {
            "2026-10": {"v": 1, "max": {"7": 50}, "tage": {"2026-10-20": {"t": [600], "a": {"7": [9]}}}},        # vor dem Fenster: nur für „seit“
            "2026-11": {"v": 1, "max": {"1": 90}, "tage": {
                "2026-11-15": {"t": [600], "a": {"1": [99]}},                                                    # Sonntag vor 57 Tagen: zu alt
                "2026-11-16": {"t": [600, 615], "a": {"1": [20, 40]}}}},                                         # Montag vor 56 Tagen: zählt noch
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
        p.eq("baeder auswerten: Tage je Wochentag (ohne heute, ohne zu alte, ohne geschlossene)", eins.get("anz"), [3, 0, 0, 0, 0, 0, 1])
        schnitt = eins.get("schnitt") or [[]] * 7
        p.eq("baeder auswerten: üblich am Montag = Durchschnitt je Stunde", schnitt[0], std({9: 15.0, 10: 33.3, 11: 30.0}))
        p.eq("baeder auswerten: üblich am Sonntag (nur gestern)", schnitt[6], std({11: 50.0, 12: 50.0}))
        p.eq("baeder auswerten: Wochentag ohne Werte bleibt leer", schnitt[1:6], [[None] * 18] * 5)
        p.eq("baeder auswerten: heute bis zur laufenden Stunde, gerundet", eins.get("heute"), std({8: 10, 9: 15, 10: 31}))
        p.eq("baeder auswerten: Bereich ohne Vergangenheit hat kein „üblich“", ("schnitt" in bereiche["12"], bereiche["12"]["anz"], bereiche["12"]["heute"]),
             (False, [0] * 7, std({9: 5, 10: 5})))
        p.eq("baeder auswerten: Verlauf seit (älteste Monatsdatei)", seit, "2026-10-20")
        p.eq("baeder auswerten: Tage im Fenster (mit heute)", tage, 6)
        p.eq("baeder auswerten: letzter Wert mit Zeitpunkt, nur vollständige Reihen mit Zahl", letzter, {"zeit": "2027-01-11T09:00:00Z", "z": {"1": 31, "12": 5}})
        bereiche, _, tage, letzter = b.auswerten(datetime(2027, 1, 12, 5, 0, tzinfo=BERLIN), {})
        p.eq("baeder auswerten: am nächsten Morgen ist gestern Vergangenheit", (bereiche["1"]["anz"], bereiche["1"]["heute"], tage, letzter["zeit"]),
             ([3, 0, 0, 0, 0, 0, 1], [None] * 18, 5, "2027-01-11T09:00:00Z"))
        p.eq("baeder auswerten: der Montag von gestern zählt mit, der vor 57 Tagen nicht mehr", bereiche["1"]["schnitt"][0], std({8: 10.0, 9: 12.5, 10: 33.7, 11: 30.0}))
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
             ([0, 1, 0, 0, 0, 0, 0], "2027-01-04", 3, {"zeit": "2027-01-11T09:00:00Z", "z": {"1": 30}}))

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
            "stand": "2027-01-11T09:00:00Z", "h0": 6, "h1": 23, "seit": "2027-01-11", "tage": 1, "letzter": {"zeit": "2027-01-11T09:00:00Z", "z": {"9001": 40, "9002": 0}},
            "baeder": [musterbad, probebad],
            "bereiche": {"9001": {"max": 200, "name": "Musterbad Halle", "anz": [0] * 7, "heute": std({9: 40, 10: 40})},
                         "9002": {"max": 500, "name": "Probebad", "anz": [0] * 7, "heute": std({9: 0, 10: 0})}}})
        p.eq("baeder main (1): Verlauf des Monats", lies(d / "baeder" / "2027-01.json"),
             {"v": 1, "max": {"9001": 200, "9002": 500}, "tage": {"2027-01-11": {"t": [600], "a": {"9001": [40], "9002": [0]}}}})
        p.eq("baeder main (1): nur diese Dateien", sorted(str(x.relative_to(d)) for x in d.rglob("*") if x.is_file()), ["baeder.json", "baeder/2027-01.json"])

        # 9 min später: Wert zu dicht am letzten, Seiten noch frisch -> nichts geschrieben
        vorher, zahl["antwort"] = ziel.read_bytes(), zaehl_antwort((9001, 44, 200, "Musterbad Halle"), (9002, 0, 500, "Probebad"))
        aus, r, urls = lauf_main("2027-01-11T10:09")
        p.eq("baeder main (2): dichter Lauf holt nur die Zählung und schreibt nichts", (r, urls, ziel.read_bytes() == vorher, "nichts geschrieben" in aus), (None, [z_url], True, True))
        p.eq("baeder main (2): Verlauf unverändert", lies(d / "baeder" / "2027-01.json")["tage"]["2027-01-11"]["t"], [600])

        # genau ABSTAND nach dem ersten Wert: gespeichert; Seiten werden nicht erneut gelesen
        zahl["antwort"] = zaehl_antwort((9001, 50, 200, "Musterbad Halle"), (9002, 0, 500, "Probebad"))
        aus, r, urls = lauf_main("2027-01-11T10:10")
        neu = lies(ziel)
        p.eq("baeder main (3): neuer Wert, Seiten übernommen", (r, urls, neu["stand"], neu["letzter"], neu["baeder"]),
             (None, [z_url], "2027-01-11T09:10:00Z", {"zeit": "2027-01-11T09:10:00Z", "z": {"9001": 50, "9002": 0}}, [musterbad, probebad]))
        p.eq("baeder main (3): Stunde = Mittel ihrer Messungen", neu["bereiche"]["9001"]["heute"], std({9: 40, 10: 45}))

        # Seiten: eine Minute vor SEITEN_ALT noch frisch, mit SEITEN_ALT neu gelesen
        seiten["musterbad"] = bad_seite("Musterbad am Park", [(9001, "swim", "Halle")], liste=["Sauna (derzeit geschlossen)"])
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

        # Zählung fällt aus (Zeitüberschreitung, auch die Reserve), Seiten frisch: kein Fehler, nichts geschrieben
        vorher = ziel.read_bytes()
        regeln[0] = (r"/\.rest/bath/visitorCount\?", TimeoutError("timed out"))
        aus, r, urls = lauf_main("2027-01-11T12:45")
        p.eq("baeder main (6): Zählung gestört, Reserve je bekanntem Bereich versucht", (r, urls), (None, [z_url, "/.rest/bath/visitorCount?area_id=9001", "/.rest/bath/visitorCount?area_id=9002"]))
        p.eq("baeder main (6): Datei bleibt, Meldung im Protokoll", (ziel.read_bytes() == vorher, "Zählung nicht lesbar" in aus, "nichts geschrieben" in aus), (True, True, True))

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

        # weder Zählung noch Seiten: Abbruch mit Fehler, alte Datei bleibt
        vorher = ziel.read_bytes()
        regeln[1] = (r"^https://www\.swm\.de/baeder/", (500, "Fehler"))
        aus, r, urls = lauf_main("2027-01-11T17:45")
        p.eq("baeder main (9): nichts lesbar -> Abbruch mit Meldung (Lauf scheitert)", (type(r), "alte Daten bleiben" in str(r)), (SystemExit, True))
        p.eq("baeder main (9): alte Datei bleibt", ziel.read_bytes() == vorher, True)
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

    # Aufruf „--test ORDNER“ mit BAEDER_OUT: alles aus Dateien, kein Netz, keine Pausen
    with p.ordner() as d:
        (d / "quelle").mkdir()
        (d / "quelle" / "zaehlung.json").write_text(json.dumps(zaehl_antwort((9002, 11, 500, "Probebad"))), encoding="utf-8")
        (d / "quelle" / "freibaeder-beispiel__probebad.html").write_text(seiten["freibaeder-beispiel/probebad"], encoding="utf-8")
        try:
            with p.setze(sys, "argv", ["fetch_baeder.py", "--test", str(d / "quelle")]), p.umgebung(BAEDER_OUT=str(d / "ziel"), BAEDER_JETZT="2027-03-28T10:00"):
                t = p.modul("fetch_baeder", neu=True)
                p.eq("baeder --test: Ordner aus Aufruf und Umgebung", (t.TEST, t.OUT), (d / "quelle", d / "ziel"))
                with p.setze(t, "SEITEN", list(seiten)), p.setze(t, "time", zeit_ersatz), netz(p, []) as abrufe:
                    aus, r = starte(p, t.main)
                neu = lies(d / "ziel" / "baeder.json")
                p.eq("baeder --test: Lauf aus Dateien", (r, abrufe, pausen, neu["letzter"], [x["k"] for x in neu["baeder"]]),
                     (None, [], [], {"zeit": "2027-03-28T08:00:00Z", "z": {"9002": 11}}, ["probebad"]))
        finally:
            with p.setze(sys, "argv", ["fetch_baeder.py"]), p.umgebung(BAEDER_OUT=None):
                p.modul("fetch_baeder", neu=True)                                # Modul wieder im üblichen Zustand


# ---------- fetch_events.py
def mde_eintrag(titel, wann="", ort="", seite=None, ende=None, karten=None):
    """Listeneintrag im erwarteten Aufbau; seite = eigene Seite des Termins (sonst nur Überschrift, ggf. Ticket-Verweis)"""
    kopf = f'<a itemprop="url" href="{seite}"><span>{titel}</span></a>' if seite else f"<span>{titel}</span>"
    return ('<li class="m-listing__list-item"><div class="m-event-list-item"><h3 class="m-event-list-item__headline">' + kopf + "</h3>"
            + (f'<p><svg class="icon"><use xlink:href="#icon-calendar"></use></svg>{wann}</p>' if wann else "")
            + (f'<time itemprop="endDate" datetime="{ende}"></time>' if ende else "")
            + (f'<p itemprop="location">{ort}</p>' if ort else "")
            + (f'<a href="{karten}" class="knopf"><span>Tickets</span></a>' if karten else "") + "</div></li>")


def mde_seite(*eintraege, seiten=()):
    return ("<html><body><ul>" + "".join(eintraege) + "</ul><nav>"
            + "".join(f'<a href="?search=1&amp;page={n}">{n + 1}</a>' for n in seiten) + "</nav></body></html>")


def ld_seite(*bloecke):
    return "<html><head>" + "".join('<script type="application/ld+json">' + (x if isinstance(x, str) else json.dumps(x)) + "</script>" for x in bloecke) + "</head></html>"


def mm_teaser(titel, pfad, von="", bis="", ort=""):
    return ('<article class="event-teaser event-teaser--klein"><a href="' + pfad + '"><h3 class="event-teaser--content-headline">' + titel + "</h3></a>"
            + (f'<time class="date-start" datetime="{von}"></time>' if von else "") + (f'<time class="date-end" datetime="{bis}"></time>' if bis else "")
            + (f'<address class="ort">{ort}</address>' if ort else "") + "</article>")


def kino_tage(tage):
    """Tagesleiste eines Films: [(Beschriftung, [Kennungen der Vorstellungen])]"""
    return '<ul class="prog-nav">' + "".join(f'<li data-performance-ids=[{",".join(ids)}]><span class="prog-nav__day">{lab}</span></li>' for lab, ids in tage) + "</ul>"


def kino_vorstellung(nr, zeit, saal="Kino 3", fassung=(), ab=None, premium=False):
    return (f'<div class="prog2__cont prog2__cont--karte" data-performance-id="{nr}" data-version=\'{json.dumps(list(fassung))}\' data-seating="[{1 if premium else 0}]">'
            + (f'<div class="prog2__time">{zeit}</div>' if zeit else "") + (f'<div class="prog2__hall-num"><div>{saal}</div></div>' if saal else "")
            + (f'<div class="prog2__price">ab <b>{ab}</b> €</div>' if ab else "") + "</div>")


def pruefe_events(p):
    ev = p.modul("fetch_events")
    silvester = datetime(2026, 12, 31, 23, 30, tzinfo=UTC)          # in München schon der 1. Januar
    schluessel = "PROBE-SCHLUESSEL-123"

    # holen, Text, Kennung
    with netz(p, [(r".", "Grüße".encode() + b"\xff")]) as abrufe:
        p.eq("events get: UTF-8, kaputte Bytes ersetzt", ev.get("https://quelle.example/a"), "Grüße�")
    p.eq("events get: Kennung und Sprache", (abrufe[0]["kopf"].get("user-agent"), abrufe[0]["kopf"].get("accept-language")), (ev.UA, "de-DE,de;q=0.9"))
    with p.setze(ev, "MAX_BYTES", 10), netz(p, [(r"/passt$", b"x" * 10), (r"/gross$", b"x" * 11)]):
        p.eq("events get: Antwort bis zur Obergrenze", ev.get("https://quelle.example/passt"), "x" * 10)
        p.wirft("events get: zu große Antwort ist ein Fehler", lambda: ev.get("https://quelle.example/gross"), ValueError)
    p.eq("events clean", [ev.clean("  <b>Gr&ouml;&szlig;e</b>\n &amp;  mehr "), ev.clean(None), ev.clean("")], ["Größe & mehr", "", ""])
    p.eq("events slug", [ev.slug("Die Beispielband & Gäste!"), ev.slug("  ---  "), len(ev.slug("ab " * 60))], ["die-beispielband-g-ste", "", 80])

    # muenchen.de: Liste lesen
    seite = mde_seite(
        mde_eintrag("Stra&szlig;enfest &amp; <b>Markt</b>", "Sa, 02.01.2027, 20:00 Uhr", "Beispielhalle, M&uuml;nchen", seite="/veranstaltungen/event/1001"),
        mde_eintrag("Winterzauber", "26.12.2026 &ndash; 06.01.2027", "Beispielpark", ende="2027-01-06T23:59:00+01:00", karten="https://karten.example/kauf?a=1&amp;b=2"),
        mde_eintrag("Lesung ohne Datum", seite="https://anderswo.example/lesung"),
        mde_eintrag("Nur ein Titel"),
        mde_eintrag(" "))
    fest = {"source": "muenchen.de", "tag": "probe"}
    p.eq("events parse_mde: Einträge mit und ohne eigene Seite", ev.parse_mde(seite, "probe"), [
        {"id": "mde:/veranstaltungen/event/1001", **fest, "title": "Straßenfest & Markt", "start": "2027-01-02", "end": "2027-01-02", "when": "Sa, 02.01.2027, 20:00 Uhr",
         "location": "Beispielhalle, München", "url": "https://www.muenchen.de/veranstaltungen/event/1001"},
        {"id": "mde:winterzauber:2027-01-06:beispielpark", **fest, "title": "Winterzauber", "start": "2026-12-26", "end": "2027-01-06", "when": "26.12.2026 – 06.01.2027",
         "location": "Beispielpark", "url": "https://karten.example/kauf?a=1&b=2", "fenster": True},
        {"id": "mde:https://anderswo.example/lesung", **fest, "title": "Lesung ohne Datum", "start": None, "end": None, "when": "", "location": "", "url": "https://anderswo.example/lesung"},
        {"id": "mde:nur-ein-titel::", **fest, "title": "Nur ein Titel", "start": None, "end": None, "when": "", "location": "", "url": "https://www.muenchen.de/veranstaltungen/event", "fenster": True}])
    p.eq("events parse_mde: leere Seite, anderer Aufbau", (ev.parse_mde("", "x"), ev.parse_mde("<html><ul><li class='termin'>Konzert</li></ul></html>", "x")), ([], []))

    # muenchen.de: Wochenliste blättern, Rubriken
    A = mde_eintrag("Neujahrskonzert", "Fr, 01.01.2027, 11:00 Uhr", "Beispielsaal", seite="/veranstaltungen/event/1001")
    B = mde_eintrag("Winterzauber im Beispielpark", "26.12.2026 &ndash; 06.01.2027", "Beispielpark", ende="2027-01-06T22:00:00+01:00", karten="https://karten.example/winter")
    C = mde_eintrag("Später Termin", "Fr, 08.01.2027", "Beispielsaal", seite="/veranstaltungen/event/1002")
    D = mde_eintrag("Die Beispielband: Abschiedstour", "Fr, 15.01.2027, 20:00 Uhr", "Beispielhalle", seite="/veranstaltungen/event/2001")
    E = mde_eintrag("Das Musterical", "Sa, 20.02.2027", "Probebühne", seite="/veranstaltungen/event/3001")
    F = mde_eintrag("Stück von gestern", "Mi, 30.12.2026", "Probebühne", seite="/veranstaltungen/event/4001")
    G7 = mde_eintrag("Letzter Tag der Woche", "Do, 07.01.2027", "Beispielsaal", seite="/veranstaltungen/event/1003")
    woche = r"^https://www\.muenchen\.de/veranstaltungen/event/termine-der-woche\?"
    rubriken = [(r"/veranstaltungen/event/rock-pop$", mde_seite(D)), (r"/veranstaltungen/event/konzerte$", mde_seite(D, A)),
                (r"/veranstaltungen/event/musical$", mde_seite(E)), (r"/veranstaltungen/event/theater$", mde_seite(F))]
    with p.setze(ev, "NOW", silvester):
        with netz(p, [(woche + r".*&page=0$", mde_seite(A, C, seiten=(1, 2))), (woche + r".*&page=1$", mde_seite(B)), (woche + r".*&page=2$", mde_seite(G7))] + rubriken) as abrufe:
            got = ev.fetch_mde()
        p.eq("events fetch_mde: Woche ab heute (Ortszeit, über den Jahreswechsel), Seite für Seite", [a["url"] for a in abrufe][:3],
             ["https://www.muenchen.de/veranstaltungen/event/termine-der-woche?search=1&type=intro&field_subevent_start_date_value_1=2027-01-01"
              f"&field_subevent_end_date_value=2027-01-07&page={n}" for n in range(3)])
        p.eq("events fetch_mde: danach die vier Rubriken", [a["url"].rsplit("/", 1)[1] for a in abrufe][3:], ["rock-pop", "konzerte", "musical", "theater"])
        p.eq("events fetch_mde: Termine nach der Woche entfallen, Rubriken mit Kennzeichen", [(e["title"], e["tag"]) for e in got],
             [("Neujahrskonzert", "woche"), ("Winterzauber im Beispielpark", "woche"), ("Letzter Tag der Woche", "woche"), ("Die Beispielband: Abschiedstour", "konzert"),
              ("Die Beispielband: Abschiedstour", "konzert"), ("Neujahrskonzert", "konzert"), ("Das Musterical", "show"), ("Stück von gestern", "show")])
        with netz(p, [(woche + r".*&page=0$", mde_seite(A, seiten=(5,))), (woche, mde_seite())] + rubriken) as abrufe:
            ev.fetch_mde()
        p.eq("events fetch_mde: Seite ohne Einträge beendet die Liste", sum("termine-der-woche" in a["url"] for a in abrufe), 2)
        with netz(p, [(woche, mde_seite(A, seiten=(99,)))] + rubriken) as abrufe:
            ev.fetch_mde()
        p.eq("events fetch_mde: höchstens 25 Seiten", sum("termine-der-woche" in a["url"] for a in abrufe), 25)
        with netz(p, [(woche, mde_seite(A))] + rubriken[:3] + [(r"/event/theater$", mde_seite())]):
            p.wirft("events fetch_mde: leere Rubrik lässt die ganze Quelle scheitern", ev.fetch_mde, RuntimeError, lambda e: "theater" in str(e))
        with netz(p, [(woche, mde_seite(A)), (r"/event/rock-pop$", (500, ""))]):
            p.wirft("events fetch_mde: gestörte Rubrik ist ein Fehler", ev.fetch_mde, urllib.error.HTTPError)

    # Olympiapark
    op_fest = {"source": "Olympiapark", "tag": "konzert"}
    band = {"@type": "Event", "name": "Die Beispielband", "startDate": "2027-01-15T20:00:00+01:00", "location": {"@type": "Place", "name": "Beispielhalle"}}
    seite = ld_seite({"@type": "ItemList", "itemListElement": [
        {"@type": "Event", "name": "Die Beispielband &amp; G&auml;ste", "startDate": "2027-01-15T20:00:00+01:00", "endDate": "2027-01-16T01:00:00+01:00",
         "location": {"@type": "Place", "name": "Beispielhalle"}, "eventStatus": "https://schema.org/EventScheduled"},
        {"@type": "Place", "name": "kein Termin"}, "Unsinn"]}, "{kaputt", [{"@type": "Event", "name": "Abgesagtes Turnier", "startDate": "2027-02-01", "eventStatus": "https://schema.org/EventCancelled"}],
        {"@type": "WebSite"})
    with netz(p, [(r"^https://www\.olympiapark\.de/de/veranstaltungen/$", seite)]):
        p.eq("events fetch_olympiapark: Termine aus den eingebetteten Daten", ev.fetch_olympiapark(), [
            {"id": "op:die-beispielband-g-ste:2027-01-15", **op_fest, "title": "Die Beispielband & Gäste", "start": "2027-01-15", "end": "2027-01-16", "when": "20:00 Uhr",
             "location": "Beispielhalle", "url": "https://www.olympiapark.de/de/veranstaltungen/?q=Die%20Beispielband%20%26%20G%C3%A4ste", "cancelled": False},
            {"id": "op:abgesagtes-turnier:2027-02-01", **op_fest, "title": "Abgesagtes Turnier", "start": "2027-02-01", "end": None, "when": "",
             "location": "", "url": "https://www.olympiapark.de/de/veranstaltungen/?q=Abgesagtes%20Turnier", "cancelled": True}])
    with netz(p, [(r".", "<html><body>neu gestaltet</body></html>")]):
        p.eq("events fetch_olympiapark: Seite ohne Daten", ev.fetch_olympiapark(), [])
    op_url = lambda name: "https://www.olympiapark.de/de/veranstaltungen/?q=" + urllib.parse.quote(name)
    schief = ld_seite("42", '"Text"', {"@type": "ItemList", "itemListElement": 7}, {"@type": "ItemList", "itemListElement": [
        {"@type": "Event", "name": "Ort als Text", "startDate": "2027-03-01T19:00:00+01:00", "location": "Beispielhalle &amp; Foyer"},
        {"@type": "Event", "startDate": "2027-03-02"}, {"@type": "Event", "name": "  ", "startDate": "2027-03-03"}, {"@type": "Event", "name": 5, "startDate": "2027-03-04"},
        {"@type": "Event", "name": "Schiefe Felder", "startDate": 20270305, "endDate": ["x"], "location": ["Probebühne"], "eventStatus": {"x": "Cancelled"}}]},
        [{"@type": "Event", "name": "Ort ohne Namen", "startDate": "2027-03-06", "location": {"name": 3}}])
    with netz(p, [(r"^https://www\.olympiapark\.de/de/veranstaltungen/$", schief)]):
        p.eq("events fetch_olympiapark: unpassende Blöcke und Felder übersprungen, Ort als Text, ohne Namen weggelassen", starte(p, ev.fetch_olympiapark)[1], [
            {"id": "op:ort-als-text:2027-03-01", **op_fest, "title": "Ort als Text", "start": "2027-03-01", "end": None, "when": "19:00 Uhr", "location": "Beispielhalle & Foyer",
             "url": op_url("Ort als Text"), "cancelled": False},
            {"id": "op:schiefe-felder:", **op_fest, "title": "Schiefe Felder", "start": None, "end": None, "when": "", "location": "", "url": op_url("Schiefe Felder"), "cancelled": False},
            {"id": "op:ort-ohne-namen:2027-03-06", **op_fest, "title": "Ort ohne Namen", "start": "2027-03-06", "end": None, "when": "", "location": "", "url": op_url("Ort ohne Namen"),
             "cancelled": False}])

    # MünchenMusik
    quartett = mm_teaser("Quartett <em>Tonleiter</em>", "/mm/veranstaltungen/quartett-tonleiter", "2027-03-03T19:30", "2027-03-04T00:00", "Kleiner Saal, Beispielhaus")
    with netz(p, [(r"^https://www\.muenchenmusik\.de/$", "<html>" + quartett + mm_teaser("Ohne Datum", "/mm/veranstaltungen/ohne") + mm_teaser("Fremder Verweis", "/anderes/x") + "</html>")]):
        p.eq("events fetch_muenchenmusik", ev.fetch_muenchenmusik(), [
            {"id": "mm:/mm/veranstaltungen/quartett-tonleiter", "source": "MünchenMusik", "tag": "vvk", "title": "Quartett Tonleiter", "start": "2027-03-03", "end": "2027-03-04",
             "when": "", "location": "Kleiner Saal, Beispielhaus", "url": "https://www.muenchenmusik.de/mm/veranstaltungen/quartett-tonleiter"},
            {"id": "mm:/mm/veranstaltungen/ohne", "source": "MünchenMusik", "tag": "vvk", "title": "Ohne Datum", "start": None, "end": None, "when": "", "location": "",
             "url": "https://www.muenchenmusik.de/mm/veranstaltungen/ohne"}])

    # Mathäser: Spieltage einer Eventseite
    seite = (kino_tage([("Heute", ["p1", "p2"]), ("Morgen", ["p3"]), ("Sa 02.01.", ["p4", "p9"]), ("So 15.11.", ["p5"]), ("Mo 31.02.", ["p6"]), ("irgendwann", ["p7"]), ("Di 05.01.", ["p10"])])
             + kino_tage([("Heute", ["p8"])])
             + "".join(kino_vorstellung(nr, zeit) for nr, zeit in (("p1", "20:15"), ("p2", "17:00"), ("p3", "9:30"), ("p4", "11:00"), ("p5", "12:00"), ("p6", "13:00"), ("p7", "14:00"), ("p8", "22:45"), ("p10", None))))
    with p.setze(ev, "NOW", datetime(2026, 12, 30, 10, 0, tzinfo=UTC)):
        p.eq("events _mat_termine: je Spieltag die Zeiten, Jahreswechsel, unmögliche Tage entfallen", ev._mat_termine(seite), [
            (date(2026, 11, 15), ["12:00"]), (date(2026, 12, 30), ["17:00", "20:15", "22:45"]), (date(2026, 12, 31), ["9:30"]), (date(2027, 1, 2), ["11:00"]), (date(2027, 1, 5), [])])
    with p.setze(ev, "NOW", silvester):
        p.eq("events _mat_termine: „Heute“ ist der Tag in München", [d for d, _ in ev._mat_termine(seite)][:2], [date(2027, 1, 1), date(2027, 1, 2)])
        p.eq("events _mat_termine: leere Seite", ev._mat_termine(""), [])
        liste = ('<a href="/mm/events/detail/filmnacht"><img src="bild.jpg"></a><a href="/mm/events/detail/filmnacht" class="titel">Lange <b>Filmnacht</b></a>'
                 '<a href="/mm/events/detail/filmnacht">Lange Filmnacht</a><a href="/mm/events/detail/ueberraschung">&Uuml;berraschungsfilm</a>'
                 '<a href="/mm/events/detail/kurz">ab</a><a href="/mm/anderes">Anderes</a>')
        filmnacht = kino_tage([("Heute", ["f1"]), ("Morgen", ["f2"])]) + kino_vorstellung("f1", "20:15") + kino_vorstellung("f2", "19:00")
        mat = [(r"^https://www\.mathaeser\.de/mm/events$", liste), (r"/mm/events/detail/filmnacht$", filmnacht), (r"/mm/events/detail/ueberraschung$", (500, ""))]
        mat_fest = {"source": "Mathäser", "tag": "kino", "location": "Mathäser Filmpalast"}
        with netz(p, mat) as abrufe:
            p.eq("events fetch_mathaeser_events: je Event ein Eintrag; gestörte Eventseite -> ohne Datum", ev.fetch_mathaeser_events(), [
                {"id": "mat:/mm/events/detail/filmnacht", **mat_fest, "title": "Lange Filmnacht", "start": "2027-01-01", "end": "2027-01-02", "when": "20:15 Uhr · 2 Termine",
                 "url": "https://www.mathaeser.de/mm/events/detail/filmnacht"},
                {"id": "mat:/mm/events/detail/ueberraschung", **mat_fest, "title": "Überraschungsfilm", "start": None, "end": None, "when": "",
                 "url": "https://www.mathaeser.de/mm/events/detail/ueberraschung"}])
        p.eq("events fetch_mathaeser_events: jede Eventseite nur einmal", len(abrufe), 3)
        with netz(p, [(r"/mm/events$", '<a href="/mm/events/detail/einmal">Einmalige Schau</a>'), (r"/detail/einmal$", kino_tage([("Morgen", ["e1"])]) + kino_vorstellung("e1", "18:00"))]):
            p.eq("events fetch_mathaeser_events: ein Termin", [(e["start"], e["end"], e["when"]) for e in ev.fetch_mathaeser_events()], [("2027-01-02", "2027-01-02", "18:00 Uhr")])

    # Ticketmaster
    tm1 = {"id": "Z1", "name": "DIE BEISPIELBAND", "url": "https://karten.example/z1", "dates": {"start": {"localDate": "2027-01-15", "localTime": "20:00:00"}, "status": {"code": "onsale"}},
           "sales": {"public": {"startDateTime": "2026-11-01T09:00:00Z"}}, "_embedded": {"venues": [{"name": "Beispielhalle M&uuml;nchen"}]}}
    tm2 = {"id": "Z2", "name": "Solo für Tuba", "dates": {"start": {"localDate": "2027-02-02"}, "status": {"code": "cancelled"}}, "sales": {"public": {"startDateTime": "1900-01-01T06:00:00Z"}}}
    tm_fest = {"source": "Ticketmaster", "tag": "konzert"}
    tm_url = r"^https://app\.ticketmaster\.com/discovery/v2/events\.json\?"
    with p.umgebung(TICKETMASTER_KEY=" " + schluessel + "\n"):
        with netz(p, [(tm_url + r".*&page=0&", {"_embedded": {"events": [tm1, tm2]}, "page": {"totalPages": 2}}), (tm_url + r".*&page=1&", {"_embedded": {"events": [{"id": "Z3"}]}, "page": {"totalPages": 2}})]) as abrufe:
            p.eq("events fetch_ticketmaster: Felder, Vorverkauf, Absage, karger Eintrag", ev.fetch_ticketmaster(), [
                {"id": "tm:Z1", **tm_fest, "title": "DIE BEISPIELBAND", "start": "2027-01-15", "end": "2027-01-15", "when": "20:00 Uhr", "location": "Beispielhalle München",
                 "url": "https://karten.example/z1", "presale": "2026-11-01T09:00", "cancelled": False},
                {"id": "tm:Z2", **tm_fest, "title": "Solo für Tuba", "start": "2027-02-02", "end": "2027-02-02", "when": "", "location": "", "url": "", "presale": None, "cancelled": True},
                {"id": "tm:Z3", **tm_fest, "title": "", "start": None, "end": None, "when": "", "location": "", "url": "", "presale": None, "cancelled": False}])
        p.eq("events fetch_ticketmaster: Schlüssel (ohne Leerraum) in der Adresse, zwei Seiten", [f"apikey={schluessel}&" in a["url"] for a in abrufe], [True, True])
        with netz(p, [(tm_url, {"_embedded": {"events": [tm2]}, "page": {"totalPages": 99}})]) as abrufe:
            p.eq("events fetch_ticketmaster: höchstens 5 Seiten", (len(ev.fetch_ticketmaster()), [re.search(r"&page=(\d+)", a["url"]).group(1) for a in abrufe]), (5, list("01234")))
        with netz(p, [(tm_url, {"page": {"totalPages": 1}})]):
            p.eq("events fetch_ticketmaster: Antwort ohne Termine", ev.fetch_ticketmaster(), [])
        with netz(p, [(tm_url, "<html>Wartung</html>")]):
            p.wirft("events fetch_ticketmaster: Unsinn ist ein Fehler", ev.fetch_ticketmaster, ValueError)
    with p.umgebung(TICKETMASTER_KEY=None), netz(p, []) as abrufe:
        p.wirft("events fetch_ticketmaster: ohne Schlüssel kein Abruf", ev.fetch_ticketmaster, RuntimeError)
    p.eq("events fetch_ticketmaster: … wirklich keiner", abrufe, [])

    # Doppelte über Quellen hinweg
    for roh, soll in (("Rock & Pop (Zusatzshow) [live] – Straße", "rock und pop strasse"), ("Ärger: 100% Öl!", "ärger 100 öl"), (None, ""), ("", "")):
        p.eq(f"events _norm: {roh!r}", ev._norm(roh), soll)
    for roh, soll in (("Die Beispielband: Abschiedstour 2027", "die beispielband"), ("Beispielband - Live", "beispielband"), ("Beispielband | Open Air", "beispielband"),
                      ("Beispielband – Tour", "beispielband"), ("Rock-Nacht", "rock nacht"), (None, "")):
        p.eq(f"events _kern: {roh!r}", ev._kern(roh), soll)
    for roh, soll in (("Beispielhalle München", "beispielhalle"), ("Die Beispielhalle", "beispielhalle"), ("München", ""), (None, "")):
        p.eq(f"events _ort: {roh!r}", ev._ort(roh), soll)
    e = lambda title, start="2027-01-15", source="Olympiapark", when="", location="": {"title": title, "start": start, "source": source, "when": when, "location": location}
    for name, a, b_, soll in (
            ("gleicher Titel, zwei Quellen", e("Die Beispielband"), e("DIE BEISPIELBAND", source="Ticketmaster"), True),
            ("anderer Tag", e("Die Beispielband"), e("Die Beispielband", start="2027-01-16", source="Ticketmaster"), False),
            ("ohne Datum nie", e("Die Beispielband", start=None), e("Die Beispielband", start=None, source="Ticketmaster"), False),
            ("eine Quelle, zwei Uhrzeiten = zwei Vorstellungen", e("Die Beispielband", when="15:00 Uhr"), e("Die Beispielband", when="20:00 Uhr"), False),
            ("eine Quelle, gleiche Uhrzeit", e("Die Beispielband", when="20:00 Uhr"), e("Die Beispielband", when="20:00 Uhr"), True),
            ("zwei Quellen, zwei Uhrzeiten", e("Die Beispielband", when="19:00 Uhr"), e("Die Beispielband", when="20:00 Uhr", source="Ticketmaster"), True),
            ("anderer Ort", e("Die Beispielband", location="Beispielhalle"), e("Die Beispielband", source="Ticketmaster", location="Probebühne"), False),
            ("Ort ausführlicher", e("Die Beispielband", location="Beispielhalle"), e("Die Beispielband", source="Ticketmaster", location="Die Beispielhalle München"), True),
            ("Ort fehlt einmal", e("Die Beispielband", location="Beispielhalle"), e("Die Beispielband", source="Ticketmaster"), True),
            ("Titel mit Zusatz", e("Die Beispielband: Abschiedstour"), e("Die Beispielband", source="muenchen.de"), True),
            ("Wörter des kürzeren Titels im längeren", e("Beispielband Sommer Tour"), e("Große Sommer Tour Beispielband 2027", source="muenchen.de"), True),
            ("ein einzelnes gemeinsames Wort reicht nicht", e("Beispielband"), e("Beispielband und Gäste", source="muenchen.de"), False),
            ("verschiedene Titel", e("Die Beispielband"), e("Quartett Tonleiter", source="muenchen.de"), False)):
        p.eq("events _gleich: " + name, (ev._gleich(a, b_), ev._gleich(b_, a)), (soll, soll))
    gruppe = [
        {"id": "tm:Z1", "source": "Ticketmaster", "tag": "konzert", "title": "DIE BEISPIELBAND", "start": "2027-01-15", "when": "20:00 Uhr", "location": "Beispielhalle München",
         "presale": "2026-11-01T09:00", "cancelled": False, "firstSeen": "2026-12-01T00:00:00Z"},
        {"id": "mde:/e/2001", "source": "muenchen.de", "tag": "konzert,woche", "title": "Die Beispielband: Abschiedstour", "start": "2027-01-15", "when": "Fr, 15.01.2027, 20:00 Uhr",
         "location": "Beispielhalle", "firstSeen": "2026-11-01T00:00:00Z"},
        {"id": "op:x", "source": "Olympiapark", "tag": "konzert", "title": "Die Beispielband", "start": "2027-01-15", "when": "20:00 Uhr", "location": "Beispielhalle", "cancelled": False,
         "firstSeen": "2026-12-05T00:00:00Z"},
        {"id": "mm:solo", "source": "MünchenMusik", "tag": "vvk", "title": "Solo für Tuba", "start": "2027-02-02", "when": "", "location": ""}]
    p.eq("events dedupe: beste Fassung, älteste Kennung, Quellen und Kennzeichen vereint", ev.dedupe([dict(x) for x in gruppe]), [
        {"id": "mde:/e/2001", "source": "Olympiapark, muenchen.de, Ticketmaster", "tag": "konzert,woche", "title": "Die Beispielband", "start": "2027-01-15", "when": "20:00 Uhr",
         "location": "Beispielhalle", "cancelled": False, "firstSeen": "2026-11-01T00:00:00Z", "presale": "2026-11-01T09:00"}, gruppe[3]])
    p.eq("events dedupe: abgesagt nur, wenn alle absagen; ohne Vorverkauf kein Feld", ev.dedupe([
        {"id": "a", "source": "Mathäser", "tag": "kino", "title": "Filmnacht", "start": "2027-03-01", "cancelled": True},
        {"id": "b", "source": "Unbekannt", "tag": "", "title": "Filmnacht", "start": "2027-03-01", "cancelled": True}]),
        [{"id": "a", "source": "Mathäser, Unbekannt", "tag": "kino", "title": "Filmnacht", "start": "2027-03-01", "cancelled": True, "firstSeen": None}])
    p.eq("events dedupe: leer", ev.dedupe([]), [])

    # main() von Anfang bis Ende
    tm_antwort = {"_embedded": {"events": [tm1, tm2]}, "page": {"totalPages": 1}}
    basis = [("woche", woche, mde_seite(A, B, C)), ("rock", r"/veranstaltungen/event/rock-pop$", mde_seite(D)), ("konzerte", r"/veranstaltungen/event/konzerte$", mde_seite(D, A)),
             ("musical", r"/veranstaltungen/event/musical$", mde_seite(E)), ("theater", r"/veranstaltungen/event/theater$", mde_seite(F)),
             ("op", r"^https://www\.olympiapark\.de/de/veranstaltungen/$", ld_seite([band])), ("mm", r"^https://www\.muenchenmusik\.de/$", "<html>" + quartett + "</html>"),
             ("mat", r"^https://www\.mathaeser\.de/mm/events$", liste), ("filmnacht", r"/mm/events/detail/filmnacht$", filmnacht), ("ueberraschung", r"/mm/events/detail/ueberraschung$", (500, "")),
             ("tm", tm_url, tm_antwort)]

    def lauf_main(jetzt, key=schluessel, **anders):
        with p.setze(ev, "NOW", jetzt), p.umgebung(TICKETMASTER_KEY=key), netz(p, [(m, anders.get(k, a)) for k, m, a in basis]) as abrufe:
            aus, r = starte(p, ev.main)
        return aus, r, abrufe

    alle_aus = {k: (500, "") for k, _, _ in basis}
    with p.ordner() as d, p.setze(ev, "OUT", d / "data" / "events.json"), p.setze(ev, "SEEN", d / "data" / "events-seen.json"):
        ziel, merk = d / "data" / "events.json", d / "data" / "events-seen.json"
        (d / "data").mkdir()
        s1, s2, s3 = "2026-12-31T23:30:00Z", "2027-01-01T02:30:00Z", "2027-02-20T12:00:00Z"
        aus, r, abrufe = lauf_main(silvester)
        p.eq("events main (1): läuft durch", r, None)
        neu = lies(ziel)
        p.eq("events main (1): Zeitstempel und Zustand der Quellen", (neu["updated"], neu["sources"]), (s1, {
            "muenchen.de": {"ok": True, "count": 7}, "Olympiapark": {"ok": True, "count": 1}, "MünchenMusik": {"ok": True, "count": 1},
            "Mathäser": {"ok": True, "count": 2}, "Ticketmaster": {"ok": True, "count": 2}}))
        p.eq("events main (1): nach Datum und Titel geordnet, Vergangenes entfällt, ohne Datum am Ende", [(x["start"], x["title"]) for x in neu["events"]], [
            ("2026-12-26", "Winterzauber im Beispielpark"), ("2027-01-01", "Lange Filmnacht"), ("2027-01-01", "Neujahrskonzert"), ("2027-01-15", "Die Beispielband"),
            ("2027-02-02", "Solo für Tuba"), ("2027-02-20", "Das Musterical"), ("2027-03-03", "Quartett Tonleiter"), (None, "Überraschungsfilm")])
        nach_titel = {x["title"]: x for x in neu["events"]}
        p.eq("events main (1): Termin aus zwei Listen trägt beide Kennzeichen", nach_titel.get("Neujahrskonzert"), {
            "id": "mde:/veranstaltungen/event/1001", "source": "muenchen.de", "tag": "konzert,woche", "title": "Neujahrskonzert", "start": "2027-01-01", "end": "2027-01-01",
            "when": "Fr, 01.01.2027, 11:00 Uhr", "location": "Beispielsaal", "url": "https://www.muenchen.de/veranstaltungen/event/1001", "firstSeen": s1})
        p.eq("events main (1): Eintrag ohne eigene Seite (Hilfsfeld entfernt)", nach_titel.get("Winterzauber im Beispielpark"), {
            "id": "mde:winterzauber-im-beispielpark:2027-01-06:beispielpark", "source": "muenchen.de", "tag": "woche", "title": "Winterzauber im Beispielpark", "start": "2026-12-26",
            "end": "2027-01-06", "when": "26.12.2026 – 06.01.2027", "location": "Beispielpark", "url": "https://karten.example/winter", "firstSeen": s1})
        band_soll = {"id": "mde:/veranstaltungen/event/2001", "source": "Olympiapark, muenchen.de, Ticketmaster", "tag": "konzert", "title": "Die Beispielband", "start": "2027-01-15",
                     "end": None, "when": "20:00 Uhr", "location": "Beispielhalle", "url": "https://www.olympiapark.de/de/veranstaltungen/?q=Die%20Beispielband", "cancelled": False,
                     "firstSeen": s1, "presale": "2026-11-01T09:00"}
        p.eq("events main (1): derselbe Termin aus drei Quellen wird einer", nach_titel.get("Die Beispielband"), band_soll)
        p.eq("events main (1): Absage bleibt erhalten", nach_titel.get("Solo für Tuba", {}).get("cancelled"), True)
        seen_soll = {k: [s1, s1] for k in ("mde:/veranstaltungen/event/1001", "mde:winterzauber-im-beispielpark:2027-01-06:beispielpark", "mde:/veranstaltungen/event/2001",
                                           "mde:/veranstaltungen/event/3001", "mde:/veranstaltungen/event/4001", "op:die-beispielband:2027-01-15", "mm:/mm/veranstaltungen/quartett-tonleiter",
                                           "mat:/mm/events/detail/filmnacht", "mat:/mm/events/detail/ueberraschung", "tm:Z1", "tm:Z2")}
        p.eq("events main (1): Merkliste (zuerst, zuletzt gesehen)", lies(merk), seen_soll)
        p.eq("events main (1): Dateien kompakt, Schlüssel nirgends", (ziel.read_text(encoding="utf-8").startswith('{"updated":"'), "\n" in ziel.read_text(encoding="utf-8"),
                                                                     schluessel in ziel.read_text(encoding="utf-8") + merk.read_text(encoding="utf-8") + aus), (True, False, False))

        # drei Stunden später: Quellen fallen einzeln aus – alte Einträge bleiben, Neues wird als neu gemerkt
        neue_schau = {"@type": "Event", "name": "Neue Schau", "startDate": "2027-04-04T18:00:00+02:00"}
        ohne_tag = {"@type": "Event", "name": "Irgendwann einmal", "startDate": "demnächst"}
        aus, r, abrufe = lauf_main(datetime(2027, 1, 1, 2, 30, tzinfo=UTC), theater=mde_seite(), op=ld_seite([band, neue_schau, ohne_tag]), mm="<html>neu gestaltet</html>", filmnacht=(500, ""),
                                   ueberraschung=kino_tage([("Sa 02.01.", ["u1"])]) + kino_vorstellung("u1", "21:00"),
                                   tm=lambda a: ValueError("Abruf gescheitert: " + a.full_url + " " + "x" * 300))
        neu = lies(ziel)
        nach_titel = {x["title"]: x for x in neu["events"]}
        p.eq("events main (2): läuft durch", (r, neu["updated"]), (None, s2))
        p.eq("events main (2): gestörte Quellen gemeldet", {k: v["ok"] for k, v in neu["sources"].items()},
             {"muenchen.de": False, "Olympiapark": True, "MünchenMusik": False, "Mathäser": True, "Ticketmaster": False})
        p.eq("events main (2): Fehlertexte", (neu["sources"]["muenchen.de"].get("error"), neu["sources"]["MünchenMusik"].get("error")),
             ("Rubrik theater: 0 Einträge gelesen (Seite geändert?)", "0 Events gelesen (Seite geändert?) – alte Einträge bleiben"))
        fehler = neu["sources"]["Ticketmaster"].get("error", "")
        p.eq("events main (2): Schlüssel weder in der Datei noch im Protokoll, Fehlertext gekürzt",
             (schluessel in ziel.read_text(encoding="utf-8") + aus, "apikey=…&" in fehler, len(fehler)), (False, True, 200))
        p.eq("events main (2): alte Einträge gestörter Quellen bleiben, Neues kommt dazu", [(x["start"], x["title"]) for x in neu["events"]], [
            ("2026-12-26", "Winterzauber im Beispielpark"), ("2027-01-01", "Lange Filmnacht"), ("2027-01-01", "Neujahrskonzert"), ("2027-01-02", "Überraschungsfilm"),
            ("2027-01-15", "Die Beispielband"), ("2027-02-02", "Solo für Tuba"), ("2027-02-20", "Das Musterical"), ("2027-03-03", "Quartett Tonleiter"), ("2027-04-04", "Neue Schau"),
            (None, "Irgendwann einmal")])
        p.eq("events main (2): zuerst gesehen – Bekanntes behält den Zeitpunkt, Neues bekommt den jetzigen", {x["title"]: x["firstSeen"] for x in neu["events"]},
             {**{x: s1 for x in nach_titel}, "Neue Schau": s2, "Irgendwann einmal": s2})
        p.eq("events main (2): zusammengeführter Termin bleibt derselbe", nach_titel.get("Die Beispielband"), band_soll)
        p.eq("events main (2): Eventseite kurz gestört -> Datum und Zeiten des letzten Stands",
             [nach_titel["Lange Filmnacht"].get(k) for k in ("start", "end", "when")], ["2027-01-01", "2027-01-02", "20:15 Uhr · 2 Termine"])
        p.eq("events main (2): Datum nur in der Form JJJJ-MM-TT", (nach_titel["Irgendwann einmal"]["start"], nach_titel["Irgendwann einmal"]["end"]), (None, None))
        merkliste = lies(merk)
        p.eq("events main (2): Merkliste fortgeschrieben", (merkliste["mde:/veranstaltungen/event/1001"], merkliste["mde:/veranstaltungen/event/4001"], merkliste["tm:Z1"],
                                                           merkliste["op:neue-schau:2027-04-04"]), ([s1, s2], [s1, s1], [s1, s1], [s2, s2]))

        # Wochen später fällt alles aus (Fehlerstatus, Zeitüberschreitung, kein Schlüssel): Bestand bleibt, Vergangenes entfällt
        aus, r, abrufe = lauf_main(datetime(2027, 2, 20, 12, 0, tzinfo=UTC), key=None, **{**alle_aus, "op": TimeoutError("timed out"), "mm": ""})
        neu = lies(ziel)
        p.eq("events main (3): läuft trotz Ausfall aller Quellen durch", (r, neu["updated"], [v["ok"] for v in neu["sources"].values()]), (None, s3, [False] * 5))
        p.eq("events main (3): Fehler je Quelle", (neu["sources"]["Ticketmaster"]["error"], "timed out" in neu["sources"]["Olympiapark"]["error"], "500" in neu["sources"]["muenchen.de"]["error"]),
             ("kein TICKETMASTER_KEY hinterlegt", True, True))
        p.eq("events main (3): nur noch Kommendes (heute zählt mit) und Termine ohne Datum", [(x["start"], x["title"], x["firstSeen"]) for x in neu["events"]],
             [("2027-02-20", "Das Musterical", s1), ("2027-03-03", "Quartett Tonleiter", s1), ("2027-04-04", "Neue Schau", s2), (None, "Irgendwann einmal", s2)])
        p.eq("events main (3): Merkliste vergisst, was 45 Tage nicht mehr gesehen wurde", sorted(k for k, v in lies(merk).items() if v[1] != s3), [])
        p.eq("events main (3): … und behält den ersten Zeitpunkt", lies(merk).get("op:neue-schau:2027-04-04"), [s2, s3])

    # Merkliste: Grenze 45 Tage; fehlende oder kaputte Merkliste; Einträge ohne eigene Seite gelten nie als neu
    jetzt = datetime(2027, 3, 1, 9, 0, tzinfo=UTC)
    alt_events = {"updated": "2027-03-01T06:00:00Z", "sources": {}, "events": [
        {"id": "op:alt:2027-05-05", "source": "Olympiapark", "tag": "konzert", "title": "Alt", "start": "2027-05-05", "end": None, "when": "", "location": "", "url": "", "firstSeen": "2026-12-01T00:00:00Z"},
        {"id": "mde:/veranstaltungen/event/1", "source": "muenchen.de", "tag": "show", "title": "Dauerbrenner", "start": "2027-06-06", "end": "2027-06-06", "when": "", "location": "", "url": "",
         "firstSeen": "2026-12-10T00:00:00Z"}]}
    op_neu = ld_seite([{"@type": "Event", "name": "Alt", "startDate": "2027-05-05"}, {"@type": "Event", "name": "Neu", "startDate": "2027-05-06"}])
    for name, merkliste, soll in (("Merkliste fehlt -> Unbekanntes gilt nicht als neu", None, "2026-12-01T00:00:00Z"), ("Merkliste kaputt -> ebenso", "{kaputt", "2026-12-01T00:00:00Z"),
                                  ("mit Merkliste -> neu", json.dumps({"op:alt:2027-05-05": ["2026-12-01T00:00:00Z", "2027-03-01T06:00:00Z"], "x:knapp": ["2026-11-01T00:00:00Z", "2027-01-15T09:00:00Z"],
                                                                       "x:vergessen": ["2026-11-01T00:00:00Z", "2027-01-15T08:59:59Z"]}), "2027-03-01T09:00:00Z")):
        with p.ordner() as d, p.setze(ev, "OUT", d / "events.json"), p.setze(ev, "SEEN", d / "events-seen.json"):
            (d / "events.json").write_text(json.dumps(alt_events), encoding="utf-8")
            if merkliste:
                (d / "events-seen.json").write_text(merkliste, encoding="utf-8")
            eigen = mde_eintrag("Markt ohne eigene Seite", "Fr, 05.03.2027", "Beispielplatz")
            aus, r, _ = lauf_main(jetzt, **{**alle_aus, "op": op_neu, "woche": mde_seite(eigen), "rock": mde_seite(D), "konzerte": mde_seite(D), "musical": mde_seite(E), "theater": mde_seite(E)})
            zuerst = {x["title"]: x["firstSeen"] for x in lies(d / "events.json")["events"]}
            p.eq("events main: " + name, (r, zuerst.get("Neu"), zuerst.get("Alt")), (None, soll, "2026-12-01T00:00:00Z"))
            p.eq("events main: Eintrag ohne eigene Seite bekommt den ältesten Zeitpunkt (" + name.split(" ->")[0] + ")", zuerst.get("Markt ohne eigene Seite"), "2026-12-01T00:00:00Z")
            if merkliste and merkliste.startswith('{"'):
                p.eq("events main: Merkliste – genau 45 Tage bleibt, älter entfällt", ("x:knapp" in lies(d / "events-seen.json"), "x:vergessen" in lies(d / "events-seen.json")), (True, False))
            p.eq("events main: verschwundener Termin einer laufenden Quelle entfällt (" + name.split(" ->")[0] + ")", "Dauerbrenner" in zuerst, False)

    # alte Datei unbrauchbar: wie ein erster Lauf
    for name, inhalt in (("kaputt", "{halb"), ("anderer Aufbau", '{"events":"x"}'), ("Liste", "[1]")):
        with p.ordner() as d, p.setze(ev, "OUT", d / "events.json"), p.setze(ev, "SEEN", d / "events-seen.json"):
            (d / "events.json").write_text(inhalt, encoding="utf-8")
            aus, r, _ = lauf_main(silvester)
            p.eq(f"events main: alte Datei unbrauchbar ({name}) -> wie neu", (r, len(lies(d / "events.json")["events"])), (None, 8))

    # Schlüssel mit Sonderzeichen reist URL-kodiert in der Adresse: auch in dieser Form nie in Datei oder Protokoll
    sonder = "Probe Schlüssel+1/=&x"
    formen = {sonder, urllib.parse.quote(sonder), urllib.parse.quote(sonder, safe=""), urllib.parse.quote_plus(sonder)}
    with p.ordner() as d, p.setze(ev, "OUT", d / "events.json"), p.setze(ev, "SEEN", d / "events-seen.json"):
        aus, r, abrufe = lauf_main(silvester, key=sonder, tm=lambda a: ValueError("Abruf gescheitert: " + a.full_url))
        inhalt = (d / "events.json").read_text(encoding="utf-8") + (d / "events-seen.json").read_text(encoding="utf-8") + aus
        p.eq("events main: Schlüssel mit Sonderzeichen – gesendet, aber in keiner Form in Datei oder Protokoll",
             (r, any(urllib.parse.quote_plus(sonder) in a["url"] for a in abrufe), sorted(f for f in formen if f in inhalt),
              "apikey=…&" in lies(d / "events.json")["sources"]["Ticketmaster"].get("error", "")), (None, True, [], True))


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

        # Nebenquellen fallen aus: zweite Woche fehlt, Preisliste nicht lesbar -> feste Werte mit Warnung
        aus, r, urls = lauf_main(woche2=(500, ""), preise=TimeoutError("timed out"))
        neu = lies(ziel)
        p.eq("kino main: ohne zweite Woche und Preisliste", (r, len(neu["mathaeser"]), neu["preisliste"], neu["zuschlag_premium"], "::warning::Kino: Preisliste nicht lesbar" in aus),
             (None, 21, "fest", 3.0, True))
        aus, r, urls = lauf_main(preise="<html>Preise demnächst</html>")
        p.eq("kino main: Preisseite ohne Tabelle", (r, lies(ziel)["preisliste"], "::warning::" in aus), (None, "fest", True))
        aus, r, urls = lauf_main(woche2="", programm=kino_programm(8))
        p.eq("kino main: genau 20 Vorstellungen genügen", (r, len(lies(ziel)["mathaeser"])), (None, 20))

        # Programm fällt aus: Abbruch, alte Datei bleibt
        vorher = ziel.read_bytes()
        aus, r, urls = lauf_main(woche2="", programm=kino_programm(7))
        p.eq("kino main: 19 Vorstellungen -> Abbruch mit Meldung", (type(r), "nur 19 Vorstellungen" in str(r), "alte Datei bleibt" in str(r)), (SystemExit, True, True))
        for name, antwort, art in (("Fehlerstatus", (500, ""), urllib.error.HTTPError), ("Zeitüberschreitung", TimeoutError("timed out"), TimeoutError),
                                   ("leere Antwort", "", SystemExit), ("Unsinn", "<html><body>Wartungsarbeiten</body></html>", SystemExit)):
            aus, r, urls = lauf_main(programm=antwort)
            p.eq(f"kino main: Programm – {name} -> Lauf scheitert", type(r), art)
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
        aus, r, urls = lauf_main(woche=woche(0))
        p.eq("germering main: Reserve zu dünn (6) -> Warnung, nichts geschrieben", (r, urls, ziel.exists(), "::warning::Germering" in aus), (None, ["3209", "kinoprogramm", "1081"], False, True))
        aus, r, urls = lauf_main()
        p.eq("germering main: kino.de liefert zu wenig -> Reserve aus der Woche ab heute (Ortszeit)", (r, urls), (None, ["3209", "kinoprogramm", "1081"]))
        neu = lies(ziel)
        p.eq("germering main: Reservedatei", (neu["stand"], neu["quelle"], neu["name"], [(m["id"], m["title"], m["duration"], m["fsk"], m["media"]["poster_url"]) for m in neu["movies"]]),
             ("2026-12-31T23:30:00Z", "kino-zeit.de", "Cineplex Germering", [("r1", "Der letzte Fahrplan", 104, 12, "https://bilder.kino.de/plakat-erfunden.jpg"), ("r2", "Beispiel im Glück", 104, 12, "")]))
        p.eq("germering main: zwölf Vorstellungen, nach Zeit geordnet", [x["showtime"] for x in neu["showtimes"]],
             [f"2027-01-0{t}T{h}:00:00Z" for t in (1, 2, 3) for h in (14, 14, 19, 19)])
        p.eq("germering main: nur die Datei, kompakt", (sorted(x.name for x in d.iterdir()), "\n" in ziel.read_text(encoding="utf-8")), (["kino-germering.json"], False))

        # frische Reserve: kein Abruf
        vorher = ziel.read_bytes()
        aus, r, urls = lauf_main(silvester + timedelta(hours=2, minutes=29, seconds=59))
        p.eq("germering main: Reserve jünger als 2,5 h -> kein Abruf", (r, urls, ziel.read_bytes() == vorher), (None, [], True))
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
        aus, r, urls = lauf_main(silvester + timedelta(hours=5), woche="<html>Wartung</html>")
        p.eq("germering main: Wochenansicht ohne Inhalt -> Warnung, Datei bleibt", (r, "::warning::Germering" in aus, ziel.read_bytes() == vorher), (None, True, True))

        # Aufruf mit lokalen Dateien (Test): gibt nur aus, schreibt nichts, kein Netz
        (d / "woche.html").write_text(woche(2), encoding="utf-8")
        (d / "filme.json").write_text(json.dumps({"movies": kino_de}), encoding="utf-8")
        with netz(p, []) as abrufe:
            aus, r, _ = lauf_main(argv=("fetch_germering.py", str(d / "woche.html"), "2027-01-01", str(d / "filme.json")))
            aus2, r2, _ = lauf_main(argv=("fetch_germering.py", str(d / "woche.html"), "2027-01-01"))
        p.eq("germering main (Dateien): Ausgabe statt Datei", (r, r2, abrufe, ziel.read_bytes() == vorher, len(json.loads(aus)["showtimes"]), json.loads(aus)["movies"][0]["media"]["poster_url"],
                                                               json.loads(aus2)["movies"][0]["media"]["poster_url"]), (None, None, [], True, 12, "https://bilder.kino.de/plakat-erfunden.jpg", ""))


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
        ziel.write_text(json.dumps(lies(ziel), indent=2), encoding="utf-8")
        vorher = ziel.read_bytes()
        aus, r, _ = lauf_main((200, gut, {"Last-Modified": "Mon, 11 Jan 2027 03:00:00 GMT"}))
        p.eq("soll main: unverändert -> Datei nicht angefasst", (r, ziel.read_bytes() == vorher, "unverändert" in aus), (None, True, True))
        for name, antwort, art in (("Fehlerstatus", (500, ""), urllib.error.HTTPError), ("Zeitüberschreitung", TimeoutError("timed out"), TimeoutError), ("Unsinn", "<html>Wartung</html>", zipfile.BadZipFile),
                                   ("leere Antwort", b"", zipfile.BadZipFile), ("Fahrplan ohne die Linie", feed(fahrten, kalender, linien=(("r3", "S3"),)), SystemExit),
                                   ("zu wenige Fahrten", feed(eine, [dienst("knapp", "20270113", "20270120")]), SystemExit)):
            aus, r, _ = lauf_main(antwort)
            p.eq(f"soll main: {name} -> Lauf scheitert, alte Datei bleibt", (type(r), ziel.read_bytes() == vorher), (art, True))
        aus, r, _ = lauf_main((200, feed(fahrten, kalender), {"Last-Modified": "irgendwann"}))
        p.eq("soll main: neuer Fahrplan ersetzt den alten; unlesbares Änderungsdatum -> kein Stand", (r, lies(ziel)), (None, so.auswerten(feed(fahrten, kalender), mittwoch)))
        (d / "lokal.zip").write_bytes(gut)
        aus, r, abrufe = lauf_main(None, ("fetch_soll.py", str(d / "lokal.zip")))
        p.eq("soll main (Datei): ohne Netz, ohne Stand", (r, abrufe, lies(ziel)), (None, [], so.auswerten(gut, mittwoch)))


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
        (d / "lokal.json").write_text(json.dumps(antwort(region)), encoding="utf-8")
        aus, r, abrufe = lauf_main(None, ("fetch_pollen.py", str(d / "lokal.json")))
        p.eq("pollen main (Datei): ohne Netz", (r, abrufe, lies(ziel)["tage"]), (None, [], tage_soll))


# ---------- fetch_ferien.py
def pruefe_ferien(p):
    f = p.modul("fetch_ferien")
    neujahr = datetime(2027, 1, 1, 8, 0, tzinfo=UTC)
    p.eq("ferien Zeitraum: 40 Tage zurück bis 400 Tage voraus", f.bis - f.von, timedelta(days=440))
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
    with p.ordner() as d, p.setze(f, "OUT", d / "ferien.json"):
        ziel = d / "ferien.json"
        aus, r, urls = lauf_main(oh)
        p.eq("ferien main: erste Quelle – ein Abruf über den ganzen Zeitraum", (r, urls),
             (None, ["https://openholidaysapi.org/SchoolHolidays?countryIsoCode=DE&subdivisionCode=DE-BY&languageIsoCode=DE&validFrom=2026-11-22&validTo=2028-02-05"]))
        p.eq("ferien main: nur Ferien im Zeitraum, nach Beginn geordnet, deutscher Name", lies(ziel), {"stand": "2027-01-01T08:00:00Z", "quelle": "openholidays", "ferien": oh_soll})
        p.eq("ferien main: Datei lesbar eingerückt mit Umlauten", (ziel.read_text(encoding="utf-8").startswith('{\n "stand"'), "Frühjahrsferien" in ziel.read_text(encoding="utf-8")), (True, True))
        for name, erste in (("Fehlerstatus", (500, "")), ("Zeitüberschreitung", TimeoutError("timed out")), ("leere Liste", []), ("anderer Aufbau", {"fehler": "x"}), ("Unsinn", "<html>"),
                            ("nichts im Zeitraum", [oh[2], oh[3]]), ("Eintrag ohne Beginn", [{"endDate": "2027-01-08"}])):
            ziel.write_text("alt", encoding="utf-8")
            aus, r, urls = lauf_main(erste)
            p.eq(f"ferien main: erste Quelle – {name} -> zweite Quelle, alle Jahre des Zeitraums", (r, [u[-4:] for u in urls[1:]], lies(ziel)),
                 (None, ["2026", "2027", "2028"], {"stand": "2027-01-01T08:00:00Z", "quelle": "ferienapi", "ferien": fa_soll}))
        ziel.write_text("alt", encoding="utf-8")
        for name, zweite in (("Fehlerstatus", (500, "")), ("ein Jahr gestört", lambda a: (503, "") if a.full_url.endswith("2028") else je_jahr(a)), ("nichts im Zeitraum", lambda a: fa["2026"][1:]),
                             ("Unsinn", "<html>"), ("Ende unlesbar", [{"start": "2027-01-01", "end": "bald"}])):
            aus, r, urls = lauf_main((500, ""), zweite)
            p.eq(f"ferien main: beide Quellen ohne Ergebnis ({name}) -> alte Datei bleibt, Lauf endet ohne Fehler", (r, ziel.read_text(encoding="utf-8"), "alte Datei bleibt" in aus), (None, "alt", True))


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

    jobs = lambda ergebnis="success", fertig=vor(hours=2): {"jobs": [{"name": "takt", "conclusion": "success"}, {"name": "update", "conclusion": ergebnis, "completed_at": iso(fertig)}]}
    api = r"^https://api\.github\.com/repos/Beispiel/radar/actions/"
    adr = lambda name: rf"^https://{name}\.{re.escape(konto)}\.workers\.dev"
    welt = {
        "seite": ("^" + re.escape(seite) + "$", html()), "js": ("^" + re.escape(seite) + r"js/app\.js\?v=[0-9a-f]{12}$", js),
        "events": (r"/radar/data/events\.json$", {"updated": iso(vor(hours=1))}),
        "soll": (r"/radar/data/s4-soll\.json$", {"tage": {tag(): [[minute(vor(minutes=30)), 0]], tag(7): [[minute(montag) + 7 * 1440, 0]]}}),
        **{"adr_" + n: (rf"/radar/data/{n}\.json$", {"url": f"https://{n}.{konto}.workers.dev"}) for n in ("daten", "heizung", "licht", "weg", "sauger", "musik")},
        "laeufe": (api + r"workflows/update\.yml/runs\?per_page=40$", {"workflow_runs": [{"id": 3, "status": "in_progress"}, {"id": 2, "status": "completed"}, {"id": 1, "status": "completed"}]}),
        "anstoesse": (api + r"workflows/update\.yml/runs\?event=workflow_dispatch&per_page=5$", {"workflow_runs": [{"created_at": iso(vor(hours=4))}, {"created_at": iso(vor(minutes=40))}]}),
        "jobs2": (api + r"runs/2/jobs$", {"jobs": [{"name": "update", "conclusion": "skipped"}]}), "jobs1": (api + r"runs/1/jobs$", jobs()),
        "s4": (adr("daten") + "/s4$", s4()), "blob": (adr("daten") + "/blob/privat$", (401, "", cors)),
        "eigen": (adr("daten") + "/eigen/privat$", (401, "", cors_put)), "pause": (adr("daten") + "/pause/privat$", (401, "", cors_put)),
        "heizung": (adr("heizung") + "/status$", dienst(geheim["HEIZUNG_PASS"])), "licht": (adr("licht") + "/status$", dienst(geheim["LICHT_PASS"])),
        "weg": (adr("weg") + "/check$", dienst(geheim["WEG_PASS"])),
        "sauger": (adr("sauger") + "/check$", dienst(geheim["LICHT_PASS"], {"eingerichtet": True, "kontakt": ms(vor(hours=1))})),
        "musik": (adr("musik") + "/status$", dienst(geheim["LICHT_PASS"], {"verbunden": True}))}
    GRUEN = [("seite", True, "Seite erreichbar, Skripte passen"), ("veroeffentlichung", True, "Seite wird regelmäßig veröffentlicht"), ("zeitgeber", True, "Zeitgeber stößt den Abgleich an"),
             ("abgleich", True, "Datenabgleich läuft"), ("s4", True, "S4-Zähler läuft"), ("speicher", True, "Datenspeicher erreichbar und geschützt"), ("eigen", True, "Eigene Daten geschützt"),
             ("freigabe", True, "Freigabe zum Schreiben nur für Pause und eigene Daten"), ("heizung", True, "Heizung: in Ordnung"), ("licht", True, "Licht: in Ordnung"),
             ("weg", True, "Arbeitsweg: in Ordnung"), ("sauger", True, "Saugroboter: in Ordnung"), ("musik", True, "Musik: in Ordnung"), ("fahrplan", True, "Soll-Fahrplan der S4 aktuell"),
             ("dbecht", True, "Echtzeit der DB (Reserve des S4-Zählers) erreichbar")]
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
    p.eq("selbsttest json_von", [st.json_von(b'{"a":1}'), st.json_von(b"kaputt"), st.json_von(b"")], [{"a": 1}, None, None])
    p.eq("selbsttest json_von: nur Objekte", [st.json_von(x) for x in (b'[{"a":1}]', b"[]", b"7", b'"x"', b"null", b"true")], [None] * 6)
    p.eq("selbsttest alter_h", [st.alter_h("2027-01-11T09:00:00Z", montag), st.alter_h("2027-01-11T09:30:00+01:00", montag), st.alter_h("gestern", montag), st.alter_h(None, montag),
                                st.alter_h("2027-01-11T09:00:00", montag)], [1.0, 1.5, None, None, None])

    # alles in Ordnung
    punkte, r, abrufe, aus, datei, gemeldet = lauf()
    p.eq("selbsttest grün: alle Punkte", punkte, GRUEN)
    p.eq("selbsttest grün: Datei, Rückgabe, Meldung an den Ablauf", (datei and (datei["t"], datei["ok"], sorted(datei)), r, gemeldet, "15 von 15" in aus),
         (("2027-01-11T10:00:00Z", True, ["ok", "punkte", "t"]), 0, "geprueft=1\n", True))
    p.eq("selbsttest grün: Passwörter nur an den jeweils eigenen Dienst", sorted({(re.match(r"https://([^./]+)", a["url"]).group(1), a["kopf"]["x-castle-pass"]) for a in abrufe if "x-castle-pass" in a["kopf"]}),
         sorted([("heizung", geheim["HEIZUNG_PASS"]), ("licht", geheim["LICHT_PASS"]), ("weg", geheim["WEG_PASS"]), ("sauger", geheim["LICHT_PASS"]), ("musik", geheim["LICHT_PASS"])]))
    p.eq("selbsttest grün: Zugang zu den Abläufen nur an GitHub", ({a["url"].split("/")[2] for a in abrufe if "authorization" in a["kopf"]}, {a["kopf"]["authorization"] for a in abrufe if "authorization" in a["kopf"]}),
         ({"api.github.com"}, {"Bearer " + geheim["GH_TOKEN"]}))
    p.eq("selbsttest grün: Dienste werden als die Seite gefragt", {a["kopf"].get("origin") for a in abrufe if ".workers.dev" in a["url"]}, {herkunft})

    # je ein Fehler -> genau dieser Punkt mit neutralem Text
    ohne_seite = dict(veroeffentlichung=None, s4=None, speicher=(False, "Datenspeicher: Adresse fehlt"), eigen=None, freigabe=None, heizung=None, licht=None, weg=None, sauger=None, musik=None,
                      fahrplan=(False, "S4-Zähler kennt den Soll-Fahrplan nicht"), dbecht=(False, "S4-Zähler bekommt keine Echtzeit der DB (Reserve) mehr"))
    alt_text = (False, "Seite wurde länger nicht neu veröffentlicht")
    schutz = lambda n: (False, n + ": Schutz oder Freigabe für die Seite stimmt nicht")
    spe, eig, frei = (False, "Datenspeicher: Schutz oder Freigabe für die Seite stimmt nicht"), (False, "Datenspeicher (eigene Daten): Schutz oder Freigabe für die Seite stimmt nicht"), (False, "Datenspeicher: Freigabe zum Schreiben stimmt nicht")
    veraltet = (False, "Soll-Fahrplan der S4 veraltet (Ablauf „Soll-Fahrplan der S4 holen“ prüfen)")
    holt_nicht, kein_plan, kein_echt = (False, "S4-Zähler holt den Soll-Fahrplan nicht mehr"), (False, "S4-Zähler bekommt den Fahrplan der DB (Reserve) nicht mehr"), (False, "S4-Zähler bekommt keine Echtzeit der DB (Reserve) mehr")
    fremd = (False, "Heizung: Adresse des Dienstes auf der Seite ist unerwartet")
    leer_tage = {"tage": {tag(7): [[1, 0]], tag(-1): [[minute(vor(hours=24)), 0]], tag(): [[minute(montag) + 120, 0]]}}
    faelle = [
        ("Seite gestört", {"seite": (500, "")}, {}, dict(seite=(False, "Seite nicht erreichbar"), **ohne_seite)),
        ("Seite ohne Kennzeichen", {"seite": html(name="Andere Seite")}, {}, dict(seite=(False, "Seite nicht erreichbar"), **ohne_seite)),
        ("Seite ohne Schutzregel", {"seite": html(kopf="")}, {}, dict(seite=(False, "Seite ohne Schutzregel (CSP)"), **ohne_seite)),
        ("Skript passt nicht", {"js": b"anderes"}, {}, dict(seite=(False, "Seite: Skript passt nicht zur Seite (js/app.js)"))),
        ("Skript fehlt", {"js": (404, "")}, {}, dict(seite=(False, "Seite: Skript passt nicht zur Seite (js/app.js)"))),
        ("Daten 8 h alt", {"events": {"updated": iso(vor(hours=8))}}, {}, dict(veroeffentlichung=alt_text)),
        ("Daten knapp unter 8 h alt", {"events": {"updated": iso(vor(hours=7, minutes=59))}}, {}, {}),
        ("Daten fehlen", {"events": (404, "")}, {}, dict(veroeffentlichung=alt_text)), ("Daten unlesbar", {"events": "kaputt"}, {}, dict(veroeffentlichung=alt_text)),
        *[("fremde Adresse " + u, {"adr_heizung": {"url": u}}, {}, dict(heizung=fremd)) for u in (
            "https://heizung.fremd.example", f"https://heizung.{konto}.workers.dev/pfad", f"http://heizung.{konto}.workers.dev", f"https://heizung.{konto}.workers.dev.fremd.example",
            f"https://a.b.{konto}.workers.dev")],
        ("Dienst nicht eingerichtet", {"adr_heizung": (404, "")}, {}, dict(heizung=None)),
        ("Speicher mit fremder Adresse", {"adr_daten": {"url": "https://daten.fremd.example"}}, {}, {k: v for k, v in ohne_seite.items() if k in ("s4", "speicher", "eigen", "freigabe", "fahrplan", "dbecht")}),
        ("kein Zugang zu den Abläufen", {}, {"GH_TOKEN": None}, dict(zeitgeber=None, abgleich=(False, "Datenabgleich nicht prüfbar (kein Zugang zu den Abläufen)"))),
        ("Abläufe nicht lesbar", {"laeufe": (500, "")}, {}, dict(zeitgeber=None, abgleich=(False, "Datenabgleich nicht prüfbar (Abläufe nicht lesbar)"))),
        ("Zeitgeber 2,5 h still", {"anstoesse": {"workflow_runs": [{"created_at": iso(vor(hours=2, minutes=30))}]}}, {}, dict(zeitgeber=(False, "Zeitgeber stößt den Abgleich nicht mehr an"))),
        ("Zeitgeber knapp unter 2,5 h", {"anstoesse": {"workflow_runs": [{"created_at": iso(vor(hours=2, minutes=29))}]}}, {}, {}),
        ("Anstöße nicht lesbar", {"anstoesse": (500, "")}, {}, dict(zeitgeber=(False, "Zeitgeber stößt den Abgleich nicht mehr an"))),
        ("Abgleich gescheitert", {"jobs1": jobs("failure")}, {}, dict(abgleich=(False, "Datenabgleich zuletzt gescheitert (Dienste, Termine oder Events)"))),
        ("Abgleich über 6 h her", {"jobs1": jobs(fertig=vor(hours=6, minutes=1))}, {}, dict(abgleich=(False, "Datenabgleich lief länger nicht"))),
        ("Abgleich genau 6 h her", {"jobs1": jobs(fertig=vor(hours=6))}, {}, {}),
        ("nur übersprungene Läufe", {"jobs1": (500, "")}, {}, dict(abgleich=(False, "Datenabgleich lief länger nicht"))),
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
        ("Daten als Liste", {"events": [{"updated": iso(vor(hours=1))}]}, {}, dict(veroeffentlichung=alt_text)),
        ("Adresse als Liste", {"adr_heizung": [{"url": f"https://heizung.{konto}.workers.dev"}]}, {}, dict(heizung=fremd)),
        ("Adresse unlesbar", {"adr_heizung": "kaputt"}, {}, dict(heizung=fremd)),
        ("Speicher-Adresse als Liste", {"adr_daten": [1]}, {}, {k: v for k, v in ohne_seite.items() if k in ("s4", "speicher", "eigen", "freigabe", "fahrplan", "dbecht")}),
        ("Abläufe als Liste", {"laeufe": [{"id": 1}]}, {}, dict(zeitgeber=None, abgleich=(False, "Datenabgleich nicht prüfbar (Abläufe nicht lesbar)"))),
        ("Anstöße als Liste", {"anstoesse": [1]}, {}, dict(zeitgeber=(False, "Zeitgeber stößt den Abgleich nicht mehr an"))),
        ("Aufträge als Liste", {"jobs1": [1]}, {}, dict(abgleich=(False, "Datenabgleich lief länger nicht"))),
        ("Zähler antwortet mit Liste", {"s4": (200, [1], cors)}, {}, dict(s4=(False, "S4-Zähler steht"), fahrplan=(False, "S4-Zähler kennt den Soll-Fahrplan nicht"), dbecht=kein_echt)),
        ("Fahrplan als Liste", {"soll": [1]}, {}, dict(fahrplan=veraltet))]
    for name, anders, env, neu in faelle:
        punkte, r, abrufe, aus, datei, gemeldet = lauf(anders, **env)
        p.eq("selbsttest – " + name, punkte, soll(**neu))
        erwartet_ok = all(x[1] for x in soll(**neu))
        p.eq("selbsttest – " + name + ": Gesamturteil, Rückgabe, Fehler im Protokoll", (datei and datei["ok"], r, aus.count("✗")), (erwartet_ok, 0, sum(not x[1] for x in soll(**neu))))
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
    p.eq("selbsttest: Adresse der Seite aus der Umgebung", punkte, soll(zeitgeber=None, abgleich=(False, "Datenabgleich nicht prüfbar (kein Zugang zu den Abläufen)")))

    # öffentlich bleibt nur Neutrales: keine Adressen, keine Geheimnisse – in keinem der Läufe oben
    verboten = list(geheim.values()) + ["falsch", "://", "workers.dev", konto, "github.io", "fremd.example"]
    p.eq("selbsttest: Datei und Protokoll ohne Adressen und Geheimnisse", sorted({v for t in texte for v in verboten if v in t}), [])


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
TEILE = (pruefe_baeder, pruefe_events, pruefe_kino, pruefe_germering, pruefe_soll, pruefe_pollen, pruefe_ferien, pruefe_selbsttest, pruefe_kodierung)


def lauf(p):
    p.eq("Prüflauf: sys.argv neutral (kein Teilname, den ein Skript als Datei nähme)", sys.argv, ["pruefen"])
    for teil in TEILE:
        try:
            teil(p)
        except (Exception, SystemExit):      # ein abgebrochener Abschnitt zählt als Fehler, die übrigen laufen weiter
            p.eq(f"{teil.__name__}: abgebrochen\n{traceback.format_exc()}", "abgebrochen", "durchgelaufen")
