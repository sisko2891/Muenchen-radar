#!/usr/bin/env python3
"""Prüfungen der Abgleich-Skripte ohne Netz: Quellen nachgestellt, alle Daten erfunden.

Aufruf:  python3 scripts/pruefen.py [teil …]      (ohne Angabe: alle Teile aus scripts/pruefteile/)

Jeder Teil ist eine Datei scripts/pruefteile/<name>.py mit einer Funktion lauf(p). Das Netz ist gesperrt: Jeder
Abruf, den ein Teil nicht ausdrücklich nachstellt, ist ein Fehler. Geschrieben wird nur in Wegwerf-Ordner.
"""
import contextlib
import email.message
import importlib
import io
import json
import os
import re
import socket
import sys
import tempfile
import traceback
import urllib.error
import urllib.request
from pathlib import Path

HIER = Path(__file__).resolve().parent
sys.path.insert(0, str(HIER))
sys.dont_write_bytecode = True      # keine __pycache__-Ordner im Projekt


class Antwort(io.BytesIO):
    """Nachgestellte Antwort eines Abrufs (so viel, wie die Skripte von urllib brauchen)."""

    def __init__(self, inhalt, status=200, kopf=None, url=""):
        super().__init__(inhalt)
        self.status = self.code = status
        self.url = url
        self.headers = email.message.Message()
        for k, v in (kopf or {}).items():
            self.headers[k] = v

    def getcode(self):
        return self.status

    def geturl(self):
        return self.url

    def info(self):
        return self.headers


class Pruefer:
    def __init__(self):
        self.ok = self.fehl = 0
        self.teil = ""

    # ---------- Vergleiche
    def eq(self, name, ist, soll):
        if ist == soll and type(ist) is type(soll):
            self.ok += 1
        else:
            self.fehl += 1
            print(f"FEHLER {self.teil}: {name}\n  ist : {ist!r}\n  soll: {soll!r}")

    def wahr(self, name, ist):
        self.eq(name, bool(ist), True)

    def wirft(self, name, fn, art=Exception, test=None):
        try:
            fn()
        except art as e:
            if test is None or test(e):
                self.ok += 1
            else:
                self.fehl += 1
                print(f"FEHLER {self.teil}: {name} (anderer Fehler als erwartet: {e!r})")
        except BaseException as e:       # auch SystemExit: ein Skript darf nur dort abbrechen, wo es der Teil erwartet
            self.fehl += 1
            print(f"FEHLER {self.teil}: {name} (unerwartete Fehlerart: {e!r})")
        else:
            self.fehl += 1
            print(f"FEHLER {self.teil}: {name} (kein Fehler geworfen)")

    # ---------- Hilfen
    def modul(self, name, neu=False):
        """Skript als Modul laden (neu=True: frisch, z. B. nach geänderter Umgebung)."""
        if neu:
            sys.modules.pop(name, None)
        return importlib.import_module(name)

    @contextlib.contextmanager
    def ordner(self):
        """Wegwerf-Ordner für alles, was ein Skript schreibt."""
        with tempfile.TemporaryDirectory(prefix="pruefen-") as d:
            yield Path(d)

    @contextlib.contextmanager
    def umgebung(self, **werte):
        """Umgebungsvariablen für die Dauer des Blocks setzen (None = entfernen)."""
        alt = {k: os.environ.get(k) for k in werte}
        try:
            for k, v in werte.items():
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, str(v))
            yield
        finally:
            for k, v in alt.items():
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)

    @contextlib.contextmanager
    def setze(self, ziel, name, wert):
        """Attribut (Konstante, Funktion) eines Moduls oder Objekts für die Dauer des Blocks ersetzen."""
        fehlt = object()
        alt = getattr(ziel, name, fehlt)
        setattr(ziel, name, wert)
        try:
            yield
        finally:
            delattr(ziel, name) if alt is fehlt else setattr(ziel, name, alt)

    @contextlib.contextmanager
    def netz(self, regeln):
        """Stellt alle Abrufe über urllib nach (urlopen und eigene Opener).

        regeln: Liste aus (Muster, Antwort). Muster ist ein regulärer Ausdruck auf die Adresse; die erste passende
        Regel gilt. Antwort: bytes | str | dict/list (wird JSON) | (Status, Inhalt[, Kopfzeilen]) | Exception |
        Funktion(anfrage) -> eines davon. Ein Status ab 400 wird wie bei urllib zum HTTPError.
        Liefert die Liste der Abrufe: je {"url", "methode", "kopf", "daten"}.
        """
        abrufe = []

        def oeffnen(_opener, anfrage, data=None, timeout=None):
            if isinstance(anfrage, str):
                anfrage = urllib.request.Request(anfrage, data)
            elif data is not None:
                anfrage.data = data
            adresse = anfrage.full_url
            abrufe.append({"url": adresse, "methode": anfrage.get_method(),
                           "kopf": {k.lower(): v for k, v in anfrage.header_items()}, "daten": anfrage.data})
            for muster, antwort in regeln:
                if re.search(muster, adresse):
                    break
            else:
                raise AssertionError(f"nicht nachgestellter Abruf: {adresse}")
            if callable(antwort):
                antwort = antwort(anfrage)
            if isinstance(antwort, BaseException):
                raise antwort
            status, kopf = 200, {}
            if isinstance(antwort, tuple):
                status, antwort, *rest = antwort
                kopf = rest[0] if rest else {}
            if isinstance(antwort, (dict, list)):
                antwort = json.dumps(antwort)
            if isinstance(antwort, str):
                antwort = antwort.encode()
            if status >= 400:
                raise urllib.error.HTTPError(adresse, status, "nachgestellt", Antwort(b"", status, kopf).headers, io.BytesIO(antwort))
            return Antwort(antwort, status, kopf, adresse)

        with self.setze(urllib.request.OpenerDirector, "open", oeffnen):
            yield abrufe

    @contextlib.contextmanager
    def still(self):
        """Ausgaben eines Skripts auffangen (liefert den Puffer); Fehlermeldungen des Prüflaufs bleiben sichtbar."""
        puffer = io.StringIO()
        with contextlib.redirect_stdout(puffer), contextlib.redirect_stderr(puffer):
            yield puffer


def netz_sperren():
    """Kein Teil darf ins echte Netz: Verbindungsaufbau und Namensauflösung schlagen fehl."""
    def gesperrt(*a, **k):
        raise AssertionError("Netz ist im Prüflauf gesperrt (Abruf nicht nachgestellt)")
    socket.socket.connect = gesperrt
    socket.socket.connect_ex = gesperrt
    socket.create_connection = gesperrt
    socket.getaddrinfo = gesperrt


def datei_inhalt(pfad):
    try:
        return pfad.read_bytes()
    except OSError:
        return None


def main():
    netz_sperren()
    teile = sys.argv[1:] or sorted(f.stem for f in (HIER / "pruefteile").glob("*.py") if not f.name.startswith("_"))
    p = Pruefer()
    if not teile:
        p.fehl += 1
        print("FEHLER: keine Teile gefunden (scripts/pruefteile/)")
    # Datenstand (scripts/datenstand.py): Die Abrufskripte tragen jeden Versuch ein – im Prüflauf nur in eine Wegwerf-Datei;
    # die echte data/quellen.json muss am Ende Zeichen für Zeichen dieselbe sein
    echt = HIER.parent / "data" / "quellen.json"
    echt_vorher = datei_inhalt(echt)
    ablage = tempfile.TemporaryDirectory(prefix="pruefen-datenstand-")
    os.environ["QUELLEN_DATEI"] = str(Path(ablage.name) / "quellen.json")
    for teil in teile:
        p.teil = teil
        sys.argv = ["pruefen"]           # neutral: Skripte, die argv lesen, sollen keine Datei nach dem Teil benennen
        vorher = p.ok + p.fehl
        try:
            importlib.import_module(f"pruefteile.{teil}").lauf(p)
        except BaseException:            # ein abgebrochener Teil zählt als Fehler, die übrigen laufen weiter
            p.fehl += 1
            print(f"FEHLER {teil}: Teil abgebrochen\n{traceback.format_exc()}")
        if p.ok + p.fehl == vorher:
            p.fehl += 1
            print(f"FEHLER {teil}: keine einzige Prüfung gelaufen")
    ablage.cleanup()
    p.teil = "pruefen"
    p.eq("echte data/quellen.json unverändert (Prüfläufe schreiben nur in Wegwerf-Dateien)", datei_inhalt(echt) == echt_vorher, True)
    print(f"{p.ok} Prüfungen in Ordnung, {p.fehl} fehlgeschlagen")
    sys.exit(1 if p.fehl else 0)


if __name__ == "__main__":
    main()
