#!/usr/bin/env python3
"""Datenstand der öffentlichen Quellen -> data/quellen.json (liest die Seite – Kasten „Datenstand“ auf „Haushalt“, Hinweis
auf der Übersicht, „Stand …“ der Reiter – und der wöchentliche Selbsttest).

Jedes öffentliche Abrufskript trägt je Quelle seinen Versuch ein (Klasse Abruf): wann zuletzt gefragt („versuch“), wann
zuletzt mit Erfolg („erfolg“), ob der letzte Versuch geklappt hat („ok“), sonst eine neutrale Fehlerart („fehler“) und wie
viele gescheiterte Versuche hintereinander („serie“). Die Datei ist öffentlich: nur Quellennamen, Zeiten, Anzahlen und
Fehlerarten – nie Inhalte, Adressen oder die Auswahl an Bädern und Anlagen. Die privaten Abrufe (Dienste, Termine) tragen
hier nichts ein.

Grenzen und Stufen stehen im Eintrag selbst (grenze), damit Seite und Selbsttest dieselbe Regel rechnen (stufe):
  offen   noch nie versucht
  rot     Daten älter als 2 × Grenze (oder noch nie erfolgreich) – oder die Antwort war zweimal hintereinander unbrauchbar
          (Fehlerart „format“ oder „leer“; nicht im Nachtfenster der Quelle)
  gelb    Daten älter als die Grenze
  grün    sonst (ein einzelner gescheiterter Versuch mit frischen Daten bleibt grün; der Grund steht trotzdem da)
Nachts gilt bei Bäder und P+R eine längere Grenze (dann wird nicht gezählt), Stunden in Ortszeit München; im Nachtfenster
zählt nur das Alter (eine leere Antwort ist dort kein Versuch – eine Serie von kurz davor soll nicht die ganze Nacht rot sein).

Aufbau der Datei: je Quelle zwei Zeilen – der Schlüssel allein, darunter der ganze Eintrag in einer Zeile; immer alle
bekannten Quellen in fester Reihenfolge. Vollauf und Zählauftrag schreiben gleichzeitig und speichern mit
„pull --rebase -X theirs“ (werkzeug/git-speichern.sh): Weil zwischen zwei Einträgen stets eine unveränderte Zeile steht,
führt git Einträge verschiedener Quellen ohne Konflikt zusammen; nur dieselbe Quelle aus beiden Aufträgen nimmt den Eintrag
des später speichernden. Geschrieben werden nur die eigenen Schlüssel, fremde Einträge bleiben Zeichen für Zeichen.

Zu Beginn eines Versuchs steht er schon als „abbruch“ in der Datei: Wird das Skript hart beendet (Zeitlimit des Ablaufs),
bleibt das stehen und wird mit gespeichert. Endet er normal oder mit einer Ausnahme, gilt sein Ergebnis – ein Erfolg aber
nur, wenn danach nichts mehr abstürzt (Auswertung, Schreiben der Daten): sonst „intern“.

Zahlen wie in JavaScript (die Seite rechnet dieselbe Regel): „60.0“ ist eine ganze Zahl; NaN und Infinity sind kein JSON.

Aufruf:  datenstand.py              -> Stufe je Quelle ausgeben (aus data/quellen.json)
         datenstand.py anlegen      -> fehlende Quellen eintragen (ohne Versuch), Datei in die feste Form bringen
Ablage:  QUELLEN_DATEI, sonst quellen.json im Datenordner des Skripts (Abruf(…, ordner)), sonst data/quellen.json. Ein
         Testaufruf (Abruf(…, test=True): Test- oder Dateimodus eines Skripts) trägt ohne QUELLEN_DATEI nur in einen eigenen
         Zielordner ein (BAEDER_OUT, PR_OUT, EREIGNISSE_OUT), sonst gar nicht – nie in data/quellen.json des Projekts.
         Die Prüfläufe setzen QUELLEN_DATEI (Wegwerf-Ordner).
"""
import http.client
import json
import os
import re
import ssl
import sys
import urllib.error
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

WURZEL = Path(__file__).resolve().parent.parent
PROJEKT = WURZEL / "data" / "quellen.json"      # die Datei des Projekts – fest, auch wenn ein Prüflauf WURZEL verstellt
TZ = ZoneInfo("Europe/Berlin")
TAG = 1440                  # Minuten
# Schlüssel: (Anzeigename, Reiter der Seite oder None, Grenze). Grenze in Minuten; „nacht“ gilt von nacht_ab bis nacht_bis
# (volle Stunden, Ortszeit München). Begründung der Werte: README, Abschnitt „Datenstand“.
QUELLEN = {
    # gezählt alle 15 min; die Zählung der SWM liefert nur, solange Bäder offen haben (etwa 7 bis 23 Uhr) – nachts
    # bis zum Morgen keine Werte (letzter etwa 23 Uhr, erster etwa 7 Uhr)
    "baeder": ("Bäder-Auslastung", "baeder", {"tag": 60, "nacht": 600, "nacht_ab": 23, "nacht_bis": 8}),
    "baeder-seiten": ("Bäder-Öffnungszeiten", "baeder", {"tag": 720}),     # je Bad-Seite höchstens alle 150 min gelesen
    "bergson": ("Bergson-Programm", "freizeit", {"tag": TAG}),
    "ereignisse-eishockey": ("Eishockeyspiele", None, {"tag": TAG}),       # Netzquellen höchstens alle 6 h gefragt
    "ereignisse-fussball": ("Fußballspiele", None, {"tag": TAG}),
    "ereignisse-hand": ("Veranstaltungsliste von Hand", None, {"tag": TAG}),
    "ereignisse-olympiapark": ("Olympiapark-Veranstaltungen", None, {"tag": TAG}),
    "ereignisse-wiesn": ("Wiesn-Termine", None, {"tag": TAG}),
    "ferien": ("Schulferien", None, {"tag": 7 * TAG}),
    "kino": ("Kinopreise", "freizeit", {"tag": TAG}),
    "kino-events": ("Kino-Events", "freizeit", {"tag": TAG}),
    "kino-germering": ("Kino Germering", "freizeit", {"tag": TAG}),
    "pollen": ("Pollenflug", "wetter", {"tag": TAG}),
    # Zählauftrag alle 15 min, Zeitgeber 4–22 Uhr Weltzeit: im Winter 5–24 Uhr, im Sommer 6–1 Uhr Ortszeit
    "pr": ("P+R-Auslastung", "pr", {"tag": 60, "nacht": 480, "nacht_ab": 0, "nacht_bis": 7}),
    # wöchentlich (montags, nur GitHubs Zeitplan – der fällt gelegentlich aus); der Fahrplan reicht 21 Tage: ein
    # ausgefallener Lauf ist kein Problem, erst zwei hintereinander (dass er noch eine Woche reicht, prüft der Selbsttest)
    "s4-soll": ("S4-Sollfahrplan", "s4", {"tag": 15 * TAG}),
}
FEHLER = {"netz": "Quelle nicht erreichbar", "http": "Quelle meldet Fehler", "format": "Format der Quelle geändert?",
          "leer": "Quelle liefert keine Daten", "zu_alt": "Quelle liefert nur veraltete Daten",
          "abbruch": "Abruf abgebrochen – Zeitlimit?", "intern": "Fehler im Abrufskript"}
UNBRAUCHBAR = ("format", "leer")    # zweimal hintereinander: rot
STUFEN = ("rot", "gelb", "offen", "gruen")
SCHLUESSEL = re.compile(r"[a-z0-9-]{1,40}")    # andere Schlüssel übergehen Seite und Selbsttest


class Leer(ValueError):
    """Die Quelle hat geantwortet, aber nichts geliefert (Fehlerart „leer“). Mit „raise Leer(…) from e“ zählt die Ursache."""


# ---------- Datei
def datei(ordner=None, test=False):
    """QUELLEN_DATEI, sonst ordner/quellen.json (Datenordner des Skripts), sonst data/quellen.json im Projekt.
    Testaufruf (test=True) ohne QUELLEN_DATEI: nur ein eigener Zielordner, nie die Datei des Projekts – sonst None
    (nichts eintragen; z. B. „--test DIR“ ohne BAEDER_OUT oder fetch_kino.py mit lokalen Dateien)."""
    if os.environ.get("QUELLEN_DATEI"):
        return Path(os.environ["QUELLEN_DATEI"])
    pfad = Path(ordner or WURZEL / "data") / "quellen.json"
    if test and (ordner is None or pfad.resolve() in (PROJEKT.resolve(), (WURZEL / "data" / "quellen.json").resolve())):
        return None
    return pfad


def ganzzahl(x):
    """ganze Zahl wie Number.isInteger in JavaScript (also auch 60.0) -> int, sonst None (true/false zählen nicht)"""
    if isinstance(x, bool):
        return None
    if isinstance(x, int):
        return x
    return int(x) if isinstance(x, float) and x.is_integer() else None


def json_lesen(roh):
    """wie JSON.parse: NaN und Infinity sind kein JSON (Python nähme sie sonst an)"""
    def kein_json(x):
        raise ValueError(x)
    return json.loads(roh, parse_constant=kein_json)


def kopf(k):
    name, reiter, grenze = QUELLEN[k]
    return {"name": name, "reiter": reiter, "grenze": dict(grenze)}


def eintraege(pfad=None):
    """alle Einträge der Datei ({Schlüssel: Eintrag}); fehlende oder unlesbare Datei: {}"""
    try:
        d = json_lesen((pfad or datei()).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    q = d.get("quellen") if isinstance(d, dict) else None
    return {k: v for k, v in q.items() if isinstance(k, str) and isinstance(v, dict)} if isinstance(q, dict) else {}


def text(alle):
    """feste Form: alle bekannten Quellen (ohne Eintrag nur Kopf), dazu fremde Einträge; sortiert; je Quelle zwei Zeilen"""
    alle = {**{k: kopf(k) for k in QUELLEN}, **alle}
    zeilen = []
    for i, k in enumerate(sorted(alle)):
        zeilen.append(json.dumps(k, ensure_ascii=False) + ":")
        zeilen.append(json.dumps(alle[k], ensure_ascii=False, separators=(",", ":")) + ("," if i < len(alle) - 1 else ""))
    return '{"v":1,"quellen":{\n' + "\n".join(zeilen) + "\n}}\n"


def schreiben(alle, pfad=None):
    """daneben schreiben, dann umbenennen; ein Fehler beim Schreiben hält den Abruf nicht auf"""
    pfad = pfad or datei()
    inhalt = text(alle)
    try:
        if pfad.exists() and pfad.read_text(encoding="utf-8") == inhalt:
            return
        pfad.parent.mkdir(parents=True, exist_ok=True)
        neu = pfad.with_name(pfad.name + ".neu")
        neu.write_text(inhalt, encoding="utf-8")
        neu.replace(pfad)
    except (OSError, ValueError) as e:
        print("Datenstand nicht gespeichert:", type(e).__name__)


def zeit(t=None):
    t = t or datetime.now(timezone.utc)
    return (t if t.tzinfo else t.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def zeitpunkt(s):
    """genau „JJJJ-MM-TTTHH:MM:SSZ“ (zweistellig, wie die Seite prüft) -> datetime (Weltzeit); alles andere -> None"""
    if not (isinstance(s, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", s)):
        return None
    try:
        return datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


# ---------- Fehlerart
def fehlerart(e):
    """Ausnahme -> (Fehlerart, HTTP-Status oder None). Eine Hülle („raise … from e“) zählt nach ihrer Ursache."""
    while e.__cause__ is not None:
        e = e.__cause__
    if isinstance(e, urllib.error.HTTPError):
        return "http", e.code
    if isinstance(e, KeyboardInterrupt):                 # Abbruch des Ablaufs (Zeitlimit, Abbrechen)
        return "abbruch", None
    if isinstance(e, Leer):
        return "leer", None
    if isinstance(e, FileNotFoundError):                 # Quelle ist eine Datei, die fehlt (Hand-Liste)
        return "leer", None
    if isinstance(e, (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException, ssl.SSLError, OSError)):
        return "netz", None
    if isinstance(e, (ValueError, LookupError, TypeError, AttributeError, zipfile.BadZipFile, SystemExit)):
        return "format", None                            # (SystemExit: die Skripte brechen so bei unbrauchbarer Antwort ab)
    return "intern", None


# ---------- Eintragen
def neuer_eintrag(k, alt, t, ok, fehler=None, code=None, anzahl=None, hinweis=None):
    alt = alt if isinstance(alt, dict) else {}
    e = {**kopf(k), "versuch": zeit(t)}
    if zeitpunkt(alt.get("erfolg")):
        e["erfolg"] = alt["erfolg"]
    serie = (ganzzahl(alt.get("serie")) or 0) if alt.get("ok") is False else 0
    if ok:
        e.update(erfolg=e["versuch"], ok=True, serie=0)
    else:
        e.update(ok=False, fehler=fehler if fehler in FEHLER else "intern")
        if e["fehler"] == "http" and ganzzahl(code) is not None and 100 <= code <= 599:
            e["code"] = ganzzahl(code)
        e["serie"] = max(serie, 0) + 1
    if isinstance(anzahl, int) and not isinstance(anzahl, bool) and ok:
        e["anzahl"] = anzahl
    if isinstance(hinweis, str) and hinweis:
        e["hinweis"] = hinweis[:120]
    return e


class Abruf:
    """Ein Abrufversuch einer Quelle:

        with datenstand.Abruf("pollen", jetzt) as abruf:
            …                                  # holen und prüfen
            abruf.ok(anzahl=3)                 # oder abruf.fehler("leer") – das Skript darf danach trotzdem abbrechen
            …                                  # Daten schreiben (im Block: ein Absturz dabei ist kein Erfolg)

    Zu Beginn steht der Versuch als „abbruch“ in der Datei (bleibt so, wenn das Skript hart beendet wird). Endet der Block
    mit einer Ausnahme ohne Ergebnis, zählt deren Fehlerart (fehlerart); die Ausnahme geht weiter. Nach einem Erfolg wird
    aus einer Ausnahme „intern“ (eine Unterbrechung: „abbruch“) – die Daten sind dann ja nicht geschrieben; nur ein
    gewolltes Ende (SystemExit) lässt ihn stehen. Ein Fehlschlag bleibt, was immer danach kommt. Ohne Ergebnis und ohne
    Ausnahme (verwerfen) gilt der Versuch als nicht unternommen: Der alte Eintrag bleibt.
    ordner: Datenordner des Skripts (dort liegt der Datenstand, wenn QUELLEN_DATEI fehlt – siehe datei()).
    test:   Testaufruf des Skripts (Test- oder Dateimodus): ohne QUELLEN_DATEI und ohne eigenen Zielordner wird nichts
            eingetragen, nie in die Datei des Projekts."""

    def __init__(self, k, jetzt=None, ordner=None, test=False):
        if k not in QUELLEN:
            raise KeyError(k)
        self.k, self.t, self.ergebnis, self.pfad = k, jetzt or datetime.now(timezone.utc), None, datei(ordner, test)
        self.vorher = None

    def __enter__(self):
        if self.pfad is None:           # Testaufruf ohne eigene Ablage: nichts eintragen
            return self
        alle = eintraege(self.pfad)
        self.vorher = alle.get(self.k)
        alle[self.k] = neuer_eintrag(self.k, self.vorher, self.t, False, "abbruch")
        schreiben(alle, self.pfad)
        return self

    def ok(self, anzahl=None, hinweis=None):
        self.ergebnis = {"ok": True, "anzahl": anzahl, "hinweis": hinweis}

    def fehler(self, art, code=None, hinweis=None):
        self.ergebnis = {"ok": False, "fehler": art, "code": code, "hinweis": hinweis}

    def ausnahme(self, e):
        self.fehler(*fehlerart(e))

    def verwerfen(self):
        """kein Versuch (z. B. Ruhezeit der Quelle): alter Eintrag bleibt"""
        self.ergebnis = False

    def __exit__(self, typ, e, tb):
        if e is not None:
            if self.ergebnis is None:
                self.ausnahme(e)
            elif self.ergebnis and self.ergebnis["ok"] and not isinstance(e, SystemExit):
                self.fehler("abbruch" if isinstance(e, KeyboardInterrupt) else "intern")
        if self.pfad is None:
            return False
        alle = eintraege(self.pfad)
        if self.ergebnis:
            alle[self.k] = neuer_eintrag(self.k, self.vorher, self.t, **self.ergebnis)
        elif self.vorher is not None:
            alle[self.k] = self.vorher
        else:
            alle.pop(self.k, None)
        schreiben(alle, self.pfad)
        return False


# ---------- Stufen (dieselbe Regel rechnet die Seite)
def gueltig(e):
    g = e.get("grenze") if isinstance(e, dict) else None
    ganz = lambda x, a, b: ganzzahl(x) is not None and a <= x <= b
    if not (isinstance(e, dict) and isinstance(e.get("name"), str) and e["name"] and isinstance(g, dict) and ganz(g.get("tag"), 1, 10 ** 7)):
        return False
    return "nacht" not in g or (ganz(g["nacht"], 1, 10 ** 7) and ganz(g.get("nacht_ab"), 0, 24) and ganz(g.get("nacht_bis"), 0, 24))


def ist_nacht(grenze, jetzt):
    if "nacht" not in grenze:
        return False
    h, ab, bis = jetzt.astimezone(TZ).hour, grenze["nacht_ab"], grenze["nacht_bis"]
    return (h >= ab or h < bis) if ab > bis else ab <= h < bis


def nacht(k, jetzt):
    """Nachtfenster der Quelle k gerade offen?"""
    return ist_nacht(QUELLEN[k][2], jetzt)


def grenze_jetzt(grenze, jetzt):
    return grenze["nacht"] if ist_nacht(grenze, jetzt) else grenze["tag"]


def alter_min(e, jetzt):
    t = zeitpunkt(e.get("erfolg"))
    return None if t is None else max(0.0, (jetzt - t).total_seconds() / 60)


def stufe(e, jetzt):
    """„gruen“, „gelb“, „rot“, „offen“ – oder None für einen unbrauchbaren Eintrag"""
    if not gueltig(e):
        return None
    if zeitpunkt(e.get("versuch")) is None and zeitpunkt(e.get("erfolg")) is None:
        return "offen"
    g, a = grenze_jetzt(e["grenze"], jetzt), alter_min(e, jetzt)
    serie = ganzzahl(e.get("serie")) or 0
    if a is None or a > 2 * g:
        return "rot"
    # zweimal hintereinander unbrauchbar – nicht im Nachtfenster: dort zählt nur das Alter
    if e.get("ok") is False and e.get("fehler") in UNBRAUCHBAR and serie >= 2 and not ist_nacht(e["grenze"], jetzt):
        return "rot"
    return "gelb" if a > g else "gruen"


def grund(e):
    """Text zum letzten gescheiterten Versuch (sonst „“)"""
    if e.get("ok") is not False:
        return ""
    f, code = e.get("fehler"), ganzzahl(e.get("code"))
    if f == "http" and code is not None and 100 <= code <= 599:
        return f"{FEHLER['http']} (HTTP {code})"
    return FEHLER.get(f, "Abruf gescheitert") if isinstance(f, str) else "Abruf gescheitert"


def dauer(minuten):
    m = max(1, int(minuten))
    return f"{m} min" if m < 60 else f"{m // 60} h" if m < 2880 else f"{m // 1440} Tagen"


def meldung(e, jetzt):
    """eine Zeile zu einer Quelle, die nicht grün ist (Selbsttest, Hinweis der Übersicht)"""
    s, name, gr = stufe(e, jetzt), e["name"], grund(e)
    klammer = f" ({gr})" if gr else ""
    if s == "offen":
        return f"{name}: noch kein Abruf erfasst"
    a = alter_min(e, jetzt)
    if a is None:
        return f"{name}: noch kein erfolgreicher Abruf{klammer}"
    if a > grenze_jetzt(e["grenze"], jetzt):
        return f"{name}: seit {dauer(a)} nicht aktuell{klammer}"
    return f"{name}: {gr or 'nicht aktuell'}"


def aus_text(roh):
    """Inhalt einer quellen.json (Bytes oder Text) -> {Schlüssel: Eintrag} oder None, wenn nicht lesbar"""
    try:
        d = json_lesen(roh)
    except (ValueError, TypeError):
        return None
    q = d.get("quellen") if isinstance(d, dict) else None
    return {k: v for k, v in q.items() if isinstance(k, str)} if isinstance(q, dict) else None


def lesen(roh):
    """wie die Seite (dsLesen): Inhalt einer Fassung -> {Schlüssel: Eintrag} der brauchbaren Einträge mit gültigem Schlüssel,
    oder None, wenn die Fassung keinen hat (nicht lesbar, leer, nur Unbrauchbares) – dann gilt die nächste Fassung"""
    alle = {k: e for k, e in (aus_text(roh) or {}).items() if SCHLUESSEL.fullmatch(k) and gueltig(e)}
    return alle or None


def bewerten(alle, jetzt):
    """-> [(Schlüssel, Stufe, Meldung)] aller brauchbaren Einträge, die nicht grün sind: rot, gelb, offen; je nach Name"""
    aus = []
    for k, e in alle.items():
        s = stufe(e, jetzt)
        if s in ("rot", "gelb", "offen"):
            aus.append((k, s, meldung(e, jetzt)))
    return sorted(aus, key=lambda x: (STUFEN.index(x[1]), x[2]))


def main():
    if sys.argv[1:] == ["anlegen"]:
        schreiben(eintraege())
        print("Datenstand angelegt:", len(QUELLEN), "Quellen")
        return 0
    jetzt, alle = datetime.now(timezone.utc), eintraege()
    for k in sorted(alle):
        s = stufe(alle[k], jetzt)
        print(f"{k:24} {s or 'unbrauchbar':6}  " + ("" if s in (None, "gruen") else meldung(alle[k], jetzt)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
