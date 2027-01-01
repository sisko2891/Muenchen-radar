"""Prüft die privaten Abgleich-Skripte ohne Netz: daten.py (geschützter Speicher), fetch_privat.py (Dienste) und
fetch_kalender.py (Termine).

Alle Daten sind erfunden – Personen, Dienste, Zeiten, Haltestellen, Regeln, Zugangsdaten, PIN und Schlüssel haben mit
echten Einträgen nichts zu tun. Dienstplan-Portal, TimeTree und Speicher-Dienst sind nachgestellt, die Uhr ist gestellt
(kein Ergebnis hängt von Datum, Wochentag oder Zeitzone des Rechners ab). Geprüft wird auch, dass nichts Privates ins
öffentliche Protokoll gelangt und dass Schlüssel und Zugangsdaten nur an den jeweils eigenen Dienst gehen.
"""
import base64
import contextlib
import email.message
import hashlib
import io
import json
import re
import runpy
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.response
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

BERLIN, UTC = ZoneInfo("Europe/Berlin"), timezone.utc
SKRIPTE = Path(__file__).resolve().parent.parent

# ---------- erfundene Welt
SPEICHER = "https://muster-daten.katzingers-castle.workers.dev"   # nur diese Form lässt daten.url() zu
PORTAL = "https://dienstplan.example.com/app"
TIMETREE = "https://timetreeapp.com"
NUTZER, PASSWORT = "nutzer-1", "passwort-1"
PIN, PIN_KURZ, PIN_NEU, PIN_STARK = "00-00-00", "0000", "11-11-11", "muster-pin-0000"
UPLOAD, INTERN = "schreib-schluessel-nur-fuer-den-prueflauf", "intern-schluessel-nur-fuer-den-prueflauf"
TT_MAIL, TT_PASS, KAL_PASS = "alex@example.com", "passwort-2", "kalender-passwort-3"
RUNDEN = 1000   # Schlüsselableitung in den Abläufen; die echte Rundenzahl wird bei daten.py und encrypt() je einmal geprüft
UMGEBUNG = ("DATEN_TEST", "DATEN_UPLOAD_KEY", "DATEN_INTERN", "DIENSTPLAN_URL", "DIENSTPLAN_USER", "DIENSTPLAN_PASS", "DIENSTE_PIN",
            "ORT_HALTE", "REGELN", "DIENST_MUSTER", "PRIVAT_SOFORT", "TIMETREE_EMAIL", "TIMETREE_PASS", "KALENDER_PASS", "GITHUB_ACTIONS", "RUHIG_WARTEN")
SCHLAF = []     # Wartezeiten, die ein Skript angefordert hat (time.sleep ist ersetzt)
MS = "^" + re.escape(SPEICHER) + "/"
MP = "^" + re.escape(PORTAL) + "/"
MT = "^" + re.escape(TIMETREE) + "/"

FOLGE = ["04:04", "22:22", "13:13", "06:06"]   # Beginnzeiten der erfundenen Schichtfolge
REGELN = {"wegVorlauf": 11, "wegSchaetz": 22, "nachtAb": "23:32", "nachtBis": "04:40", "nachtVorLos": 33, "sieAb": "05:05", "sieBis": "06:06",
          "sieZurueck": "17:17", "abBeginn": "07:07", "abEnde": "16:16", "abVorheiz": 44, "abDauer": 55, "turbo": FOLGE}
HALTE = [{"id": "de:00000:11", "linie": "X9", "halt": "Musterplatz"},
         {"id": "de:00000:22", "linie": 99, "halt": " Probeweg ", "nur": "Beispielstadt", "nicht": "Nirgendwo"}]
HALTE_SOLL = [{"id": "de:00000:11", "linie": "X9", "halt": "Musterplatz"},
              {"id": "de:00000:22", "linie": "99", "halt": "Probeweg", "nur": "Beispielstadt", "nicht": "Nirgendwo"}]
HALTE_NEU = [{"id": "de:00000:33", "linie": "Y8", "halt": "Beispielallee"}]

# was in keinem Protokoll stehen darf (gemeldet wird nur die Gruppe, nicht der Wert)
GEHEIM = {
    "Zugang zum Portal": [NUTZER, PASSWORT, "falsch-9"], "Adresse des Portals": ["example.com", "dienstplan"],
    "PIN": [PIN, PIN_KURZ, PIN_NEU, PIN_STARK], "Schlüssel": [UPLOAD, INTERN], "TimeTree": [TT_MAIL, TT_PASS, "falsch-8", "marke-1"],
    "Kalender-Passwort": [KAL_PASS, "00000000"], "Namen": ["Alex", "Kim"], "Dienste": ["D-7", "N-9", "S-0", "T-1", "T-2", "T-3", "T-4", "Änd", "frei"],
    "Bemerkungen": ["Probe", "Vertretung"], "Haltestellen": ["Musterplatz", "Probeweg", "Beispiel", "Nirgendwo", "de:0"],
    "Stundenkonto": ["Zeitraum", "Zeitkonto", "Monat"], "Termine": ["Ganztag", "Mehrtag", "Woche D", "Fern", "Zweit", "Spät", "Nacht G", "Notiz"],
}
GRUEN = "Dienste: erledigt\n"
WARTEN = "Letzter Abruf ist gescheitert – nächster Versuch frühestens 6 h danach (oder manuell starten)\n"
DRUCK_FEHLT = "Druckansicht nicht lesbar: RuntimeError – Bemerkungen bleiben auf dem letzten Stand\n"
OHNE_SPEICHER = "übersprungen: geschützter Speicher ist noch nicht veröffentlicht\n"
OHNE_DIENSTE = "übersprungen: DIENSTPLAN_URL, Zugangsdaten oder DIENSTE_PIN fehlen (PIN mindestens 6 Zeichen)\n"
OHNE_TERMINE = "übersprungen: TimeTree-Zugangsdaten oder KALENDER_PASS fehlen (Passwort mindestens 8 Zeichen)\n"
TERMINE_DA = "Termine gespeichert (verschlüsselt, im geschützten Speicher)\n"
TERMINE_FRISCH = "Termine sind noch frisch – übersprungen\n"


def rot(grund):
    return f"Abruf der Dienste gescheitert ({grund}) – der bisherige Stand bleibt"


def aber(*hinweise):
    return "Dienste gespeichert, aber: " + "; ".join(hinweise)


# ---------- Uhr und Zeitangaben
class Uhr(datetime):
    """datetime mit gestellter Uhr: now() liefert den Zeitpunkt Uhr.t (Sekunden seit 1970), alles andere bleibt."""
    t = None

    @classmethod
    def now(cls, tz=None):
        if cls.t is None or tz is None:
            raise AssertionError("Uhr nicht gestellt oder Zeitzone des Rechners gefragt")
        return cls.fromtimestamp(cls.t, tz)


def sek(*a, zone=UTC):
    return int(datetime(*a, tzinfo=zone).timestamp())


def ms(*a, zone=UTC):
    return sek(*a, zone=zone) * 1000


def stempel(t):
    return datetime.fromtimestamp(t, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


T0 = sek(2031, 3, 12, 8, 0)   # ein Mittwoch, 9 Uhr in München


def fester_plan(tag):
    """Abrufzeiten für die nachgestellten Läufe: 7:30, 11:30 (T0 + 9000 s), 14:00 (T0 + 18000 s) und 16:30 (T0 + 27000 s)"""
    return [sek(tag.year, tag.month, tag.day, *z, zone=BERLIN) for z in ((7, 30), (11, 30), (14, 0), (16, 30))]
STUNDE = 3600


# ---------- erfundener Dienstplan
def netz_tag(tag):
    """Datum, wie es das Portal liefert: Mitternacht Ortszeit im .NET-Format"""
    d = date.fromisoformat(tag)
    return f"/Date({ms(d.year, d.month, d.day, zone=BERLIN)})/"


def zeile(tag, name, von="", bis="", status="", bem=""):
    """Zeile der Wochenliste des Portals"""
    return {"Date": netz_tag(tag), "DateString": date.fromisoformat(tag).strftime("%d.%m.%Y"), "ActivityDescription": name,
            "StartTime": von, "EndTime": bis, "DriverInformationStatusDisplayName": status, "Remark": bem}


def eintrag(tag, name, von=None, bis=None, **mehr):
    """Eintrag, wie ihn der Abgleich ablegt"""
    return {"d": tag, "name": name, "von": von, "bis": bis, "ueber": False, "gesperrt": False, "bem": "", **mehr}


WOCHE_1 = [zeile("2031-03-12", "D-7", "01:11", "03:33"), zeile("2031-03-13", "N-9", "23:23", "01:45"), zeile("2031-03-14", "S-0", status="Gesperrt"),
           zeile("2031-03-15", "Änd", bem="Vertretung Kim"), zeile("2031-03-16", "frei")]
WOCHE_2 = [zeile("2031-03-17", "T-1", "04:04", "06:26"), zeile("2031-03-18", "T-2", "22:22", "00:44"),      # Schichtfolge: Dienst 2–4
           zeile("2031-03-19", "T-3", "13:13", "15:35"), zeile("2031-03-20", "T-4", "06:06", "08:28")]      # beginnen einen Tag früher
DRUCK = ["Wochenplan", "Tag Datum Dienst Beginn Ende Bemerkung", "Mi 12.03.31 D-7 01:11 03:33", "Do 13.03.31 N-9 23:23 01:45",
         "Fr 14.03.31 gesperrt Probe eins", "Sa 15.03.31 Aend", "So 16.03.31 frei", "Seite 1 von 1"]
# dasselbe als Tabelle (Zelle für Zelle), die Bemerkung über zwei Zeilen umbrochen
DRUCK_TABELLE = ["Wochenplan", ["Tag Datum", "Dienst", "Beginn", "Ende", "Bemerkung"], ["Mi 12.03.31", "D-7", "01:11", "03:33"],
                 ["Do 13.03.31", "N-9", "23:23", "01:45"], ["Fr 14.03.31", "gesperrt", "", "", "Probe"], ["", "", "", "", "eins"],
                 ["Sa 15.03.31", "Aend"], ["So 16.03.31", "frei"], "Seite 1 von 1"]
TAG_12 = eintrag("2031-03-12", "D-7", "01:11", "03:33")
TAGE_1 = [TAG_12, eintrag("2031-03-13", "N-9", "23:23", "01:45", ueber=True), eintrag("2031-03-14", "S-0", gesperrt=True, bem="Probe eins"),
          eintrag("2031-03-15", "Änd", bem="Vertretung Kim"), eintrag("2031-03-16", "frei")]
TAGE_2 = [eintrag("2031-03-17", "T-1", "04:04", "06:26", turbo=1), eintrag("2031-03-17", "T-2", "22:22", "00:44", ueber=True, turbo=2),
          eintrag("2031-03-18", "T-3", "13:13", "15:35", turbo=3), eintrag("2031-03-19", "T-4", "06:06", "08:28", turbo=4),
          eintrag("2031-03-20", "frei", turbo=5)]
ZEITRAEUME = [{"KeyInfo": "zr-c", "Begin": netz_tag("2031-04-01"), "RepresentationText": "Zeitraum C"},
              {"KeyInfo": "zr-b", "Begin": netz_tag("2031-03-01"), "RepresentationText": "  Zeitraum   B "},
              {"KeyInfo": "zr-a", "Begin": netz_tag("2031-02-01"), "RepresentationText": "Zeitraum A"}]
POSITIONEN = [{"Position": 10, "Name": "Zeitkonto 1", "Value": "12:34"}, {"Position": 20, "Name": "Zeitkonto 2", "Value": "-1:15"},
              {"Position": 30, "Name": "Zeitkonto 3", "Value": "0:00"}, {"Position": 40, "Name": "-- NACHTSTUNDEN --", "Value": ""},
              {"Position": 41, "Name": "Stand-aktueller Monat", "Value": "3:21"}, {"Position": 42, "Name": "Stand aktuelles Jahr (o. Restwert)", "Value": "43:21"},
              {"Position": 43, "Name": "Stand aktuelles Jahr (mit Restwert)", "Value": "54:32"}]
KONTO_SOLL = {"zeitraum": "Zeitraum B", "z": [{"k": "Z1", "m": 754}, {"k": "Z2", "m": -75}, {"k": "Z3", "m": 0}],
              "n": [{"t": "Aktueller Monat", "m": 201}, {"t": "Dieses Jahr", "m": 2601}, {"t": "Mit Restwert Vorjahr", "m": 3272}]}
SEITE_ANMELDUNG = '<html><body><form id="loginForm" action="signIn"><input name="AccountName"><input name="Password"></form></body></html>'
SEITE_DRUCK = '<html><body><iframe src="/app/report/report/Pdf/IndividualWeekDutyRosterReport/muster-1?von=1&amp;bis=2\\u0026art=3"></iframe></body></html>'
PDF_WEG = "report/report/Pdf/IndividualWeekDutyRosterReport/muster-1?von=1&bis=2&art=3"
SEITE_KONTO = ('<html><script>var quellen = {"zeitraeume": {"url": "\\/app\\/timeInformation\\/account\\/getWorkingTimeAccounts"}, '
               '"positionen": {"url":"\\/app\\/timeInformation\\/account\\/getWorkingTimeAccountItems?art=1\\u0026x=2"}};</script></html>')
KONTO_LISTE, KONTO_POS = "timeInformation/account/getWorkingTimeAccounts", "timeInformation/account/getWorkingTimeAccountItems?art=1&x=2"


def ablage_soll(t, eintraege, **mehr):
    """Ablage der Dienste nach einem störungsfreien Lauf zum Zeitpunkt t"""
    return {"stand": stempel(t), "eintraege": eintraege, "pinSchwach": True, "bemStand": stempel(t), "konto": {"stand": stempel(t), **KONTO_SOLL},
            "ort": {"halte": HALTE_SOLL}, "regeln": REGELN, **mehr}


def pdf_aus(zeilen):
    """Winziges PDF mit einer Seite und je Eintrag einer eigenen Zeile – so viel, wie pypdf zum Lesen braucht.
    Eine Liste ist eine Tabellenzeile, gebaut wie von Berichts-Programmen: jede Zelle ein eigenes Textstück an ihrer
    Stelle, danach ein Zeilenwechsel. pypdf bis Version 6 gibt dann jede Zelle als eigene Zeile aus, ab Version 7 die
    Tabellenzeile als eine – die Druckansicht muss mit beidem zurechtkommen."""
    esc = lambda z: z.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    if all(isinstance(z, str) for z in zeilen):
        inhalt = "BT /F1 9 Tf 40 800 Td 12 TL\n" + "\n".join(f"({esc(z)}) Tj T*" for z in zeilen) + "\nET"
    else:
        inhalt = "\n".join(f"BT /F1 9 Tf 12 TL 1 0 0 1 {40 + 80 * i} {800 - 12 * n} Tm ({esc(zelle)}) Tj T* ET"
                           for n, z in enumerate(zeilen) for i, zelle in enumerate([z] if isinstance(z, str) else z) if zelle)
    teile = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
             "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
             f"<< /Length {len(inhalt.encode('latin-1'))} >>\nstream\n{inhalt}\nendstream",
             "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"]
    out, versatz = b"%PDF-1.4\n", []
    for i, t in enumerate(teile, 1):
        versatz.append(len(out))
        out += f"{i} 0 obj\n{t}\nendobj\n".encode("latin-1")
    xref = len(out)
    out += f"xref\n0 {len(teile) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{v:010d} 00000 n \n".encode() for v in versatz)
    return out + f"trailer\n<< /Size {len(teile) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()


# ---------- nachgestellte Dienste
class Speicher:
    """Speicher-Dienst (daten/index.js), so weit ihn der Abgleich nutzt: Ablagen mit Zugängen, Stand, Pause."""

    def __init__(self):
        self.b, self.pause, self.t, self.anders, self.zu = {}, None, 1000, {}, False

    def __call__(self, anfrage):
        kopf = {k.lower(): v for k, v in anfrage.header_items()}
        art, name = anfrage.full_url[len(SPEICHER) + 1:].split("/")
        methode, alt = anfrage.get_method(), self.b.get(name)
        if art in self.anders:
            return self.anders[art]
        if kopf.get("x-upload-key") != UPLOAD:
            return 401, {"error": "nicht erlaubt"}
        if art == "pause" and methode == "GET":
            return {"pause": self.pause}
        if art == "stand" and methode == "GET":
            return {"leer": False, "t": alt["t"], "zugang": sorted(alt["zugang"])} if alt else {"leer": True}
        if art == "blob" and methode == "GET":
            key = kopf.get("x-castle-key", "")
            if not re.fullmatch(r"[0-9a-f]{64}", key):
                return 401, {"error": "Zugang fehlt"}
            if not alt:
                return 404, {"error": "leer"}
            passt = hashlib.sha256(bytes.fromhex(key)).hexdigest() in alt["zugang"].values()
            return {"inhalt": alt["inhalt"], "t": alt["t"]} if passt else (403, {"error": "Zugang passt nicht"})
        if methode != "PUT" or art not in ("blob", "zugang"):
            raise AssertionError("Speicher: unbekannter Abruf")
        if self.zu:
            return 403, {"error": "nachgestellt"}
        neu = json.loads(anfrage.data)
        if art == "zugang":
            if not alt:
                return 404, {"error": "leer"}
            alt["zugang"].update(neu["zugang"])
            return {"ok": True, "t": alt["t"]}
        self.t += 1
        self.b[name] = {"inhalt": neu["inhalt"], "zugang": dict(neu["zugang"]), "t": self.t}
        return {"ok": True, "t": self.t}

    def lies(self, name, geheimnis):
        """Klartext einer Ablage – gerechnet wie die Seite, nicht mit dem Skript"""
        return klar(self.b[name]["inhalt"], geheimnis)

    def merke(self, fp, verlauf):
        """internen Verlauf des Abgleichs vorgeben"""
        self.t += 1
        self.b["verlauf"] = {"inhalt": fp.encrypt(verlauf, INTERN, 16384), "zugang": {"a": zugang_soll(INTERN, "verlauf", RUNDEN)[1]}, "t": self.t}


class Portal:
    """Dienstplan-Portal: Anmeldung, Wochenliste, Druckansicht (PDF), Stundenkonto."""

    def __init__(self, fp):
        self.fp = fp
        self.wochen = {"": list(WOCHE_1), "17.03.2031": list(WOCHE_2)}   # "" = laufende Woche, sonst ab diesem Tag
        self.datumsfeld = "startDate"     # nur diesen Parameter versteht das Portal, andere überliest es
        self.druck, self.zeitraeume, self.positionen = list(DRUCK), list(ZEITRAEUME), list(POSITIONEN)
        self.angemeldet, self.gefragt = False, []
        self.anders = {}                  # Weg -> abweichende Antwort (Störung, veränderte Seite); "folge" = jede Folgewoche

    def __call__(self, anfrage):
        fp, weg = self.fp, anfrage.full_url[len(PORTAL) + 1:]
        feld = dict(urllib.parse.parse_qsl((anfrage.data or b"").decode(), keep_blank_values=True))
        self.gefragt.append((weg, feld))
        if weg in self.anders:
            return self.anders[weg]
        if weg == "signin":
            return SEITE_ANMELDUNG
        if weg == "signIn":
            self.angemeldet = anfrage.get_method() == "POST" and (feld.get("AccountName"), feld.get("Password")) == (NUTZER, PASSWORT)
            return "<html><body>Start</body></html>" if self.angemeldet else SEITE_ANMELDUNG
        if not self.angemeldet:           # ohne Anmeldung zeigt das Portal überall die Anmeldeseite
            return SEITE_ANMELDUNG
        if weg == "schedules/duty/week":
            return "<html><body>Woche</body></html>"
        if weg == fp.READ:
            folge = [k for k in ("date", "startDate", "Date") if k in feld]
            if folge and "folge" in self.anders:
                return self.anders["folge"]
            if self.datumsfeld not in feld:
                return {"Data": self.wochen[""]}
            return {"Data": self.wochen.get(feld[self.datumsfeld], [])}
        if weg == fp.DRUCK:
            return SEITE_DRUCK
        if weg == PDF_WEG:
            return pdf_aus(self.druck)
        if weg == fp.KONTO:
            return SEITE_KONTO
        if weg == KONTO_LISTE:
            return self.zeitraeume
        if weg == KONTO_POS:
            return {"Data": self.positionen}
        raise AssertionError("Portal: unbekannter Weg")

    def wege(self):
        return [w for w, _ in self.gefragt]


class Kalender:
    """TimeTree: Anmeldung, Kalender, Farben und Termine (in zwei Lieferungen)."""

    def __init__(self, termine, kalender=None, farben=None):
        self.kalender = [{"id": 11, "color": 0x0A0B0C}] if kalender is None else kalender
        self.termine, self.farben = termine, farben or {}   # je Kalender
        self.angemeldet, self.anders, self.gefragt = False, {}, []

    def __call__(self, anfrage):
        u = urllib.parse.urlsplit(anfrage.full_url)
        weg, frage = u.path, dict(urllib.parse.parse_qsl(u.query))
        self.gefragt.append((anfrage.get_method(), weg, frage))
        if weg in self.anders:
            return self.anders[weg]
        if weg == "/signin":
            return '<html><head><meta name="csrf-token" content="marke-1"></head><body></body></html>'
        if weg == "/api/v1/auth/email/signin":
            d = json.loads(anfrage.data)
            self.angemeldet = anfrage.get_method() == "PUT" and (d.get("uid"), d.get("password")) == (TT_MAIL, TT_PASS)
            return {} if self.angemeldet else (401, {"error": "nachgestellt"})
        if not self.angemeldet:
            return 401, {"error": "nachgestellt"}
        if weg == "/api/v2/calendars":
            return {"calendars": self.kalender}
        if weg == "/api/v1/calendars":
            return self.kalender
        m = re.fullmatch(r"/api/v1/calendar/(\d+)/(labels|events/sync)", weg)
        if not m:
            raise AssertionError("TimeTree: unbekannter Weg")
        nr = int(m.group(1))
        if m.group(2) == "labels":
            return {"calendar_labels": self.farben.get(nr, [])}
        alle = self.termine.get(nr, [])
        halb = len(alle) // 2
        return {"events": alle[:halb], "chunk": True, "since": 77} if frage.get("since") == "0" else {"events": alle[halb:], "chunk": False}


def termin(titel, von, bis, zone="Europe/Berlin", **mehr):
    """Termin wie von TimeTree; von/bis = (Jahr, Monat, Tag, Stunde, Minute) in der Zone des Termins"""
    z = ZoneInfo(zone)
    return {"title": titel, "start_at": ms(*von, zone=z), "end_at": ms(*bis, zone=z), "start_timezone": zone, "all_day": False, "category": 1, **mehr}


def ganztag(titel, von, bis=None, **mehr):
    """Ganztägiger Termin: Mitternacht (UTC) des ersten und des letzten Tages"""
    return {"title": titel, "start_at": ms(*von), "end_at": ms(*(bis or von)), "start_timezone": "UTC", "all_day": True, "category": 1, **mehr}


# ---------- Rechnen wie die Seite (unabhängig von den Skripten)
def zugang_soll(geheimnis, name, runden):
    """(Zugangsschlüssel als Hex, dessen Hash) wie in js/app/speicher.js, zugangKey: PBKDF2-SHA256, Salt = fester Text je Ablage"""
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=("katzingers-castle/zugang/v1/" + name).encode(), iterations=runden).derive(geheimnis.encode())
    return key.hex(), hashlib.sha256(key).hexdigest()


def klar(enc, geheimnis):
    """Entschlüsseln wie js/app/speicher.js, decryptPriv: PBKDF2-SHA256 (enc.iter Runden, enc.salt), AES-256-GCM (enc.iv)"""
    b = base64.b64decode
    key = hashlib.pbkdf2_hmac("sha256", geheimnis.encode(), b(enc["salt"]), enc["iter"], 32)
    return json.loads(AESGCM(key).decrypt(b(enc["iv"]), b(enc["ct"]), None))


def seite_nimmt(enc):
    """Formatprüfung der Seite vor dem Entschlüsseln (decryptPriv)"""
    return isinstance(enc, dict) and type(enc.get("iter")) is int and 10 ** 5 <= enc["iter"] <= 5 * 10 ** 6 and all(isinstance(enc.get(k), str) for k in ("salt", "iv", "ct"))


# ---------- Hilfen für Abläufe
def lecks(text):
    """Gruppen privater Angaben, die in einem Protokoll auftauchen (soll: keine)"""
    gefunden = [art for art, werte in GEHEIM.items() if any(w in text for w in werte)]
    if re.search(r"\d{1,2}:\d{2}|\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{2}-\d{2}", text):
        gefunden.append("Uhrzeit oder Datum")
    if re.search(r"[0-9a-f]{32}|[A-Za-z0-9+/]{40}", text):
        gefunden.append("Schlüssel oder verschlüsselter Inhalt")
    if "Traceback" in text:
        gefunden.append("Traceback")
    return gefunden


def fremde(abrufe):
    """Verstöße in den Abrufen eines Laufs: fremde Adressen, Schlüssel oder Zugangsdaten am falschen Ort (soll: keine)"""
    v = set()
    for a in abrufe:
        roh, zum_speicher = repr((a["url"], a["kopf"], a["daten"])), a["url"].startswith(SPEICHER + "/")
        if not any(a["url"].startswith(e + "/") for e in (SPEICHER, PORTAL, TIMETREE)):
            v.add("fremde Adresse")
        if zum_speicher != (a["kopf"].get("x-upload-key") == UPLOAD) or (UPLOAD in roh) != zum_speicher:
            v.add("Schreibschlüssel fehlt oder geht an Fremde")
        if "x-castle-key" in a["kopf"] and not zum_speicher:
            v.add("Zugangsschlüssel geht an Fremde")
        if any(g in roh for g in (PIN, PIN_NEU, PIN_STARK, INTERN, KAL_PASS, "00000000")):
            v.add("PIN, Passwort oder internes Geheimnis im Abruf")
        if (NUTZER in roh or PASSWORT in roh or "falsch-9" in roh) and a["url"] != PORTAL + "/signIn":
            v.add("Zugangsdaten des Portals am falschen Ort")
        if (TT_MAIL in roh or TT_PASS in roh or "falsch-8" in roh) and a["url"] != TIMETREE + "/api/v1/auth/email/signin":
            v.add("Zugangsdaten für TimeTree am falschen Ort")
        if zum_speicher and a["methode"] == "PUT":   # abgelegt wird nur Verschlüsseltes samt Hash der Zugänge
            d = json.loads(a["daten"])
            if "inhalt" in d and sorted(d["inhalt"]) != ["ct", "iter", "iv", "kdf", "salt", "v"]:
                v.add("unverschlüsselter Inhalt im Speicher")
            if sorted(d) not in (["inhalt", "zugang"], ["zugang"]) or not all(re.fullmatch(r"[0-9a-f]{64}", str(h)) for h in d["zugang"].values()):
                v.add("unerwartete Angaben im Speicher")
    return sorted(v)


def start(p, haupt):
    """Skript laufen lassen wie im Ablauf: (Ausgabe, Ausgang). Ausgang None = sauber beendet (Code 0); ein Text landet
    im Protokoll und bedeutet Code 1 (roter Schritt, den update.yml am Ende meldet)."""
    with p.still() as aus:
        try:
            haupt()
            ende = None
        except SystemExit as e:
            ende = e.code
        except Exception as e:  # noqa: BLE001 – unerwartet: als Befund zeigen statt den Teil abzubrechen
            ende = e
    return aus.getvalue(), ende


@contextlib.contextmanager
def welt(p, m, **env):
    """Erfundene Umgebung für Abläufe: Adresse des Speichers, Schlüssel, Zugangsdaten; schnelle Schlüsselableitung."""
    grund = dict(DATEN_UPLOAD_KEY=UPLOAD, DATEN_INTERN=INTERN, DIENSTPLAN_USER=NUTZER, DIENSTPLAN_PASS=PASSWORT, DIENSTE_PIN=PIN,
                 TIMETREE_EMAIL=TT_MAIL, TIMETREE_PASS=TT_PASS, KALENDER_PASS=KAL_PASS)
    with p.ordner() as d, p.setze(m.daten, "ROOT", d), p.setze(m.daten, "ITER", RUNDEN), p.setze(m.fp, "ITER", RUNDEN), \
            p.setze(m.fp, "BASE", PORTAL + "/"), p.umgebung(**{**grund, **env}):
        (d / "data").mkdir()
        (d / "data" / "daten.json").write_text(json.dumps({"url": SPEICHER}))
        m.daten.zugangsschluessel.cache_clear()     # gemerkte Schlüssel gelten nur für eine Rundenzahl
        try:
            yield d
        finally:
            m.daten.zugangsschluessel.cache_clear()


def dienste(p, m, sp, portal, uhr, sofort=False, **env):
    """fetch_privat.main() zum Zeitpunkt uhr"""
    Uhr.t = uhr
    with p.umgebung(**env), p.setze(m.fp, "SOFORT", sofort), p.netz([(MS, sp), (MP, portal)]) as abrufe:
        vorher = len(portal.gefragt)
        aus, ende = start(p, m.fp.main)
    return SimpleNamespace(aus=aus, ende=ende, abrufe=abrufe, portal=portal.wege()[vorher:])


def termine(p, m, sp, tt, uhr, sofort=False, **env):
    """fetch_kalender.main() zum Zeitpunkt uhr"""
    Uhr.t = uhr
    with p.umgebung(**env), p.setze(m.fk, "SOFORT", sofort), p.netz([(MS, sp), (MT, tt)]) as abrufe:
        vorher = len(tt.gefragt)
        aus, ende = start(p, m.fk.main)
    return SimpleNamespace(aus=aus, ende=ende, abrufe=abrufe, fern=tt.gefragt[vorher:])


def sauber(p, name, *laeufe):
    """Protokoll ohne Privates, Abrufe nur an die eigenen Dienste"""
    p.eq(name + ": Protokoll verrät nichts", sorted({x for r in laeufe for x in lecks(r.aus + "\n" + str(r.ende))}), [])
    p.eq(name + ": Schlüssel und Zugangsdaten nur am richtigen Ort", sorted({x for r in laeufe for x in fremde(r.abrufe)}), [])


def lauf(p):
    p.eq("Prüflauf: sys.argv neutral (kein Teilname, den ein Skript als Datei nähme)", sys.argv, ["pruefen"])
    with p.umgebung(**{k: None for k in UMGEBUNG}), p.setze(time, "sleep", SCHLAF.append):
        m = SimpleNamespace(daten=p.modul("daten", neu=True))     # frisch und in dieser Reihenfolge: die drei hängen zusammen
        m.fp = p.modul("fetch_privat", neu=True)
        m.fk = p.modul("fetch_kalender", neu=True)
        with p.setze(m.fp, "datetime", Uhr), p.setze(m.fk, "datetime", Uhr):
            try:
                privat_abrufzeiten(p, m)      # mit den echten Abrufzeiten, alles andere mit einem festen Tagesplan
                with p.setze(m.fp, "abrufzeiten", fester_plan):
                    for teil in (daten_pruefen, privat_teile, privat_vermuten, privat_portal, privat_ablauf, privat_pause, privat_start, kalender_teile, kalender_ablauf):
                        teil(p, m)
            finally:
                Uhr.t = None
                m.daten.zugangsschluessel.cache_clear()


# ---------- daten.py
def daten_pruefen(p, m):
    daten = m.daten
    # url(): Schlüssel gehen nur an den eigenen Dienst
    with p.ordner() as d, p.setze(daten, "ROOT", d):
        p.eq("url: ohne Datei kein Dienst", (daten.url(), daten.eingerichtet(), daten.aktiv()), (None, False, False))
        (d / "data").mkdir()
        datei = d / "data" / "daten.json"

        def url(adresse, **env):
            datei.write_text(json.dumps({"url": adresse}))
            with p.umgebung(**env):
                return daten.url()

        rest = SPEICHER[len("https://"):]
        p.eq("url: eigener Dienst", url(SPEICHER), SPEICHER)
        p.eq("url: Schrägstrich am Ende fällt weg", url(SPEICHER + "/"), SPEICHER)
        fremd = ["https://muster.example.com", SPEICHER + ".example.com", "https://example.com/" + rest, "https://example.com/?" + SPEICHER,
                 "https://example.com#" + rest, "https://example.com@" + rest, "http://" + rest, SPEICHER + "/pfad", SPEICHER + ":8443",
                 SPEICHER + "?x=1", SPEICHER + "#x", SPEICHER + "\n", " " + SPEICHER, SPEICHER.upper(), "https://MUSTER.katzingers-castle.workers.dev",
                 "https://a.b.katzingers-castle.workers.dev", "https://katzingers-castle.workers.dev", "https://.katzingers-castle.workers.dev",
                 "https://musterxkatzingers-castle.workers.dev", "https://muster.katzingers-castlexworkers.dev", "https://muster.katzingers-castle.workersxdev",
                 "https://muster.anderes-konto.workers.dev", "https://muster.katzingers-castle.workers.de", "//" + rest, rest, "", None]
        p.eq("url: fremde und verformte Adressen abgelehnt", [a for a in fremd if url(a) is not None], [])
        p.eq("url: DATEN_TEST=1 lässt für lokale Tests jede Adresse zu", url("http://127.0.0.1:8787/", DATEN_TEST="1"), "http://127.0.0.1:8787")
        p.eq("url: nur genau DATEN_TEST=1 zählt", [w for w in ("0", "", "true", "11", " 1") if url("https://muster.example.com", DATEN_TEST=w) is not None], [])
        p.eq("url: leere Adresse bleibt leer, auch im Test", url("", DATEN_TEST="1"), None)
        datei.write_text("kein JSON")
        p.eq("url: unlesbare Datei", daten.url(), None)
        p.eq("url: Adresse ist kein Text – keine Adresse statt Absturz", [url(a, DATEN_TEST=t) for a in (123, 1.5, True, [SPEICHER], {"url": SPEICHER}) for t in (None, "1")], [None] * 10)
        kein_objekt = []
        for inhalt in ([{"url": SPEICHER}], SPEICHER, 7, None):
            datei.write_text(json.dumps(inhalt))
            kein_objekt.append(daten.url())
        p.eq("url: Datei ist kein Objekt – keine Adresse", kein_objekt, [None] * 4)
        url(SPEICHER)

        def bei(name, werte, fn):
            erg = []
            for w in werte:
                with p.umgebung(**{name: w}):
                    erg.append(fn())
            return erg

        p.eq("aktiv: nur mit Schreibschlüssel ab 32 Zeichen", bei("DATEN_UPLOAD_KEY", (None, "", "k" * 31, "k" * 32), daten.aktiv), [False, False, False, True])
        p.eq("eingerichtet: auch ohne Schlüssel", daten.eingerichtet(), True)
        p.eq("intern: nur ab 32 Zeichen", bei("DATEN_INTERN", (None, "i" * 31, "i" * 32), daten.intern), ["", "", "i" * 32])
    stark = {"": True, "0000": True, "0123456789": True, "abcdefghij": True, "abc123": True, "abcd12345": True, "abcde_1234": False, "abcde12345": False, "0" * 15: True, "0" * 16: False}
    p.eq("schwach: unter 10 Zeichen oder ohne Buchstaben und Ziffern; ab 16 Zeichen nie", {g: daten.schwach(g) for g in stark}, stark)
    p.eq("schwach: nichts gesetzt", daten.schwach(None), True)

    # Zugangsschlüssel: einmal mit der echten Rundenzahl, gegen eine zweite Rechnung nach den Angaben der Seite
    daten.zugangsschluessel.cache_clear()
    soll = zugang_soll(PIN_KURZ, "privat", 600_000)
    p.eq("Zugang: Rundenzahl", daten.ITER, 600_000)
    p.eq("Zugang: Schlüssel wie im Browser", daten.zugangsschluessel(PIN_KURZ, "privat").hex(), soll[0])
    p.eq("Zugang: der Dienst bekommt nur den Hash des Schlüssels", daten.zugang(PIN_KURZ, "privat"), soll[1])
    seite = "\n".join(f.read_text(encoding="utf-8") for f in sorted((SKRIPTE.parent / "js" / "app").glob("*.js")))   # Teile von js/app.js
    p.eq("Zugang: die Seite rechnet mit derselben Rundenzahl", sorted(set(map(int, re.findall(r"iterations:\s*(\d+)", seite)))), [daten.ITER])
    p.wahr("Zugang: die Seite nimmt dasselbe Salt", '"katzingers-castle/zugang/v1/"+name' in seite)

    with welt(p, m):
        p.eq("Zugang: je Ablage und je Geheimnis ein anderer Schlüssel",
             len({daten.zugang(g, n) for g in (PIN, PIN_NEU) for n in ("privat", "kalender", "kater")} | {zugang_soll(PIN, "privat", RUNDEN)[1]}), 6)
        # Abrufe: Adresse, Kopfzeilen, Wiederholungen
        with p.netz([(MS, {"leer": True})]) as abrufe:
            p.eq("stand: leere Ablage", daten.stand("privat"), {"leer": True})
        p.eq("stand: Abruf mit Schreibschlüssel, ohne Zugangsschlüssel", [(a["methode"], a["url"], a["daten"], a["kopf"]) for a in abrufe],
             [("GET", SPEICHER + "/stand/privat", None, {"user-agent": daten.UA, "content-type": "application/json", "x-upload-key": UPLOAD})])

        def versuche(*antworten):
            """stand() gegen eine Folge von Antworten: (Ergebnis oder Fehlertext, Zahl der Abrufe, Wartezeiten)"""
            rest = list(antworten)
            SCHLAF.clear()
            with p.netz([(MS, lambda anfrage: rest.pop(0))]) as abrufe:
                try:
                    erg = daten.stand("privat")
                except RuntimeError as e:
                    erg = str(e)
            return erg, len(abrufe), list(SCHLAF)

        ok = {"leer": False, "t": 7, "zugang": ["p"]}
        p.eq("Störung beim Dienst: zweimal warten, dann klappt es", versuche((500, {}), (503, "<html>"), ok), (ok, 3, [3, 6]))
        p.eq("Störung hält an: nach drei Versuchen Fehler", versuche((500, {}), (500, {}), (502, "<html>")), ("Speicher antwortet mit 502", 3, [3, 6]))
        p.eq("401: Fehler ohne zweiten Versuch", versuche((401, {"error": "nicht erlaubt"})), ("Speicher antwortet mit 401", 1, []))
        p.eq("403: Fehler ohne zweiten Versuch", versuche((403, "<html>")), ("Speicher antwortet mit 403", 1, []))
        p.eq("Zeitüberschreitung: drei Versuche, Meldung ohne Adresse", versuche(TimeoutError(SPEICHER), TimeoutError(), TimeoutError(UPLOAD)),
             ("Speicher nicht erreichbar (TimeoutError)", 3, [3, 6]))
        p.eq("Netzfehler, dann erreichbar", versuche(urllib.error.URLError("nachgestellt"), ok), (ok, 2, [3]))
        p.eq("erst Störung, dann Netzfehler", versuche((500, {}), (500, {}), OSError("nachgestellt")), ("Speicher nicht erreichbar (OSError)", 3, [3, 6]))
        p.wirft("200 ohne JSON ist ein Fehler", lambda: versuche("<html>kein JSON</html>"), ValueError)

        # Weiterleitungen: nicht folgen (die Schlüssel in den Kopfzeilen gingen sonst mit an die neue Adresse), sondern Fehler.
        # Nachgestellt ist hier die unterste Ebene von urllib – so entscheidet der Opener des Skripts selbst, ob er folgt.
        def umgeleitet(code, fn):
            gefragt = []

            def https_open(_handler, anfrage):
                gefragt.append((anfrage.full_url, anfrage.get_header("X-upload-key"), anfrage.get_header("X-castle-key")))
                kopf = email.message.Message()
                kopf["Location"] = "https://fremd.example.com/sammeln"
                antwort = urllib.response.addinfourl(io.BytesIO(b"{}"), kopf, anfrage.full_url, code)
                antwort.msg = "nachgestellt"
                return antwort

            with p.setze(urllib.request.HTTPSHandler, "https_open", https_open):
                try:
                    fn()
                    erg = "kein Fehler"
                except RuntimeError as e:
                    erg = str(e)
            return erg, gefragt

        p.eq("Weiterleitung (301, 302, 303, 307, 308): Fehler, kein Abruf bei der neuen Adresse", [umgeleitet(c, lambda: daten.stand("privat")) for c in (301, 302, 303, 307, 308)],
             [(f"Speicher antwortet mit {c}", [(SPEICHER + "/stand/privat", UPLOAD, None)]) for c in (301, 302, 303, 307, 308)])
        p.eq("Weiterleitung beim Lesen: Fehler, Zugangsschlüssel bleibt beim eigenen Dienst", umgeleitet(302, lambda: daten.lesen("privat", PIN)),
             ("Speicher antwortet mit 302", [(SPEICHER + "/blob/privat", UPLOAD, zugang_soll(PIN, "privat", RUNDEN)[0])]))

        key = zugang_soll(PIN, "privat", RUNDEN)
        with p.netz([(MS, {"inhalt": {"v": 1}, "t": 5})]) as abrufe:
            p.eq("lesen: Inhalt und Zeitpunkt", daten.lesen("privat", PIN), ({"v": 1}, 5))
        p.eq("lesen: Zugangsschlüssel als Kopfzeile, nie die PIN selbst", (abrufe[0]["methode"], abrufe[0]["url"], abrufe[0]["kopf"].get("x-castle-key"), PIN in repr(abrufe)),
             ("GET", SPEICHER + "/blob/privat", key[0], False))
        for antwort in ((403, {"error": "Zugang passt nicht"}), (404, {"error": "leer"}), (404, "<html>nichts</html>")):
            with p.netz([(MS, antwort)]):
                p.eq(f"lesen: {antwort[0]} heißt leer oder Schlüssel passt nicht", daten.lesen("privat", PIN), (None, None))
        for status in (401, 429):
            with p.netz([(MS, (status, {"error": "nachgestellt"}))]) as abrufe:
                p.wirft(f"lesen: {status} ist ein Fehler", lambda: daten.lesen("privat", PIN), RuntimeError, lambda e: str(e) == f"Speicher antwortet mit {status}")
            p.eq(f"lesen: {status} ohne zweiten Versuch", len(abrufe), 1)

        # schreiben: Inhalt und Hash der Zugänge, danach Kontrolle durch Zurücklesen
        sp, inhalt = Speicher(), {"v": 1, "kdf": "PBKDF2-SHA256", "iter": RUNDEN, "salt": "c2Fseg==", "iv": "aXY=", "ct": "dmVyc2NobMO8c3NlbHQ="}
        with p.netz([(MS, sp)]) as abrufe:
            t = daten.schreiben("privat", inhalt, {"p": PIN, "k": PIN_NEU})
        p.eq("schreiben: Zeitpunkt vom Dienst", t, sp.b["privat"]["t"])
        p.eq("schreiben: abgelegt mit dem Hash beider Zugänge", sp.b["privat"], {"inhalt": inhalt, "zugang": {"p": key[1], "k": zugang_soll(PIN_NEU, "privat", RUNDEN)[1]}, "t": 1001})
        p.eq("schreiben: PUT, dann Zurücklesen mit dem ersten Zugang", [(a["methode"], a["url"], a["kopf"].get("x-castle-key")) for a in abrufe],
             [("PUT", SPEICHER + "/blob/privat", None), ("GET", SPEICHER + "/blob/privat", key[0])])
        p.eq("schreiben: knappes JSON, nur Inhalt und Zugänge", abrufe[0]["daten"],
             json.dumps({"inhalt": inhalt, "zugang": sp.b["privat"]["zugang"]}, separators=(",", ":")).encode())
        p.eq("schreiben: weder PIN noch Zugangsschlüssel im Körper", fremde(abrufe) + [x for x in (key[0],) if x.encode() in abrufe[0]["daten"]], [])
        with p.netz([(MS, lambda a: {"ok": True, "t": 9} if a.get_method() == "PUT" else {"inhalt": {"v": 0}, "t": 9})]):
            p.wirft("schreiben: Kontrolle erkennt abweichenden Inhalt", lambda: daten.schreiben("privat", inhalt, {"p": PIN}), RuntimeError,
                    lambda e: str(e) == "Kontrolle nach dem Speichern fehlgeschlagen")
        sp.zu = True
        with p.netz([(MS, sp)]) as abrufe:
            p.wirft("schreiben: abgelehnt", lambda: daten.schreiben("privat", {"v": 2}, {"p": PIN}), RuntimeError, lambda e: str(e) == "Speichern abgelehnt (403)")
        p.eq("schreiben: abgelehnt – kein Zurücklesen, alter Inhalt bleibt", (len(abrufe), sp.b["privat"]["inhalt"]), (1, inhalt))
        sp.zu = False

        # Zugang neu setzen, Bild des Hausherrn
        with p.netz([(MS, sp)]) as abrufe:
            p.eq("zugang_setzen: leere Ablage", daten.zugang_setzen("kater", "p", PIN), False)
            sp.b["kater"] = {"inhalt": {"bild": 1}, "zugang": {"k": "f" * 64}, "t": 3}
            p.eq("zugang_setzen: gesetzt", daten.zugang_setzen("kater", "p", PIN), True)
        p.eq("zugang_setzen: nur der eine Zugang, Inhalt bleibt", (sp.b["kater"], abrufe[-1]["methode"], abrufe[-1]["url"]),
             ({"inhalt": {"bild": 1}, "zugang": {"k": "f" * 64, "p": zugang_soll(PIN, "kater", RUNDEN)[1]}, "t": 3}, "PUT", SPEICHER + "/zugang/kater"))
        with p.netz([(MS, (403, {}))]):
            p.wirft("zugang_setzen: abgelehnt", lambda: daten.zugang_setzen("kater", "p", PIN), RuntimeError, lambda e: str(e) == "Zugang setzen abgelehnt (403)")

        def bild(geheimnis):
            with p.netz([(MS, sp)]) as abrufe, p.still() as aus:
                daten.bild_pflegen("p", geheimnis)
            return [(a["methode"], a["url"][len(SPEICHER):]) for a in abrufe], aus.getvalue()

        p.eq("bild_pflegen: Zugang passt – nichts zu tun", bild(PIN), ([("GET", "/blob/kater")], ""))
        p.eq("bild_pflegen: nach PIN-Wechsel den eigenen Zugang erneuern", bild(PIN_NEU), ([("GET", "/blob/kater"), ("GET", "/stand/kater"), ("PUT", "/zugang/kater")], ""))
        p.eq("bild_pflegen: neuer Zugang gilt, der andere bleibt", sp.b["kater"]["zugang"], {"k": "f" * 64, "p": zugang_soll(PIN_NEU, "kater", RUNDEN)[1]})
        del sp.b["kater"]
        p.eq("bild_pflegen: kein Bild abgelegt – nichts zu tun", bild(PIN), ([("GET", "/blob/kater"), ("GET", "/stand/kater")], ""))
        sp.anders["blob"] = (401, {"error": "nachgestellt"})
        p.eq("bild_pflegen: Fehler hält nichts auf, Meldung neutral", bild(PIN), ([("GET", "/blob/kater")], "Zugang zum Bild konnte nicht erneuert werden: RuntimeError\n"))
        sp.anders.clear()

        sp.pause = {"seit": 5, "bis": None}
        with p.netz([(MS, sp)]) as abrufe:
            p.eq("pause: von der Seite gesetzt", daten.pause("privat"), {"seit": 5, "bis": None})
            sp.pause = None
            p.eq("pause: keine", daten.pause(), None)
        p.eq("pause: Adresse", [a["url"] for a in abrufe], [SPEICHER + "/pause/privat"] * 2)
        with p.netz([(MS, (401, {}))]):
            p.wirft("pause: abgelehnt", lambda: daten.pause("privat"), RuntimeError, lambda e: str(e) == "Speicher antwortet mit 401")


# ---------- fetch_privat.py: Lesen und Auswerten
def privat_teile(p, m):
    fp = m.fp
    # Wochenliste
    p.eq("item_date: Mitternacht Ortszeit im Winter", fp.item_date({"Date": netz_tag("2031-03-12")}), date(2031, 3, 12))
    p.eq("item_date: Mitternacht Ortszeit im Sommer", fp.item_date({"Date": netz_tag("2031-07-15")}), date(2031, 7, 15))
    p.eq("item_date: Mitternacht Weltzeit", fp.item_date({"Date": f"/Date({ms(2031, 3, 12)})/"}), date(2031, 3, 12))
    p.eq("item_date: vor 1970", fp.item_date({"Date": "/Date(-86400000)/"}), date(1969, 12, 31))
    p.eq("item_date: sonst das ausgeschriebene Datum", fp.item_date({"Date": None, "DateString": "12.03.2031 Mi"}), date(2031, 3, 12))
    p.eq("item_date: das Zeitformat geht vor", fp.item_date({"Date": netz_tag("2031-03-12"), "DateString": "13.03.2031"}), date(2031, 3, 12))
    p.eq("item_date: ohne Datum", [fp.item_date(x) for x in ({}, {"Date": "", "DateString": "heute"})], [None, None])
    p.eq("hhmm", [fp.hhmm(x) for x in ("1:11", "01:11:00", " 23:45 Uhr", "", None, "1111")], ["01:11", "01:11", "23:45", None, None, None])
    roh = [zeile("2031-03-13", " N-9 ", "23:23", "1:45", bem=" Hinweis "), zeile("2031-03-12", "D-7", "1:11", "03:33:00"),
           zeile("2031-03-12", "D-7", "01:11", "03:33", bem="doppelt"), zeile("2031-03-14", "S-0", status="Gesperrt"), zeile("2031-03-15", "GESPERRT"),
           zeile("2031-03-16", "D-7", "05:05", "07:27", bem="Musterplatz gesperrt"), zeile("2031-03-17", "Änd", bem="eins"), zeile("2031-03-17", "Änd", bem="zwei"),
           zeile("2031-03-17", "Änd", bem="eins"), {"ActivityDescription": "ohne Datum"}, zeile("2031-03-18", "D-8", "04:00", "04:00"), zeile("2031-03-18", "D-5", "03:00")]
    p.eq("normalize: sortiert, ohne Doppelte, über Mitternacht, gesperrt nur aus Name oder Status", fp.normalize(roh), [
        TAG_12, eintrag("2031-03-13", "N-9", "23:23", "01:45", ueber=True, bem="Hinweis"), eintrag("2031-03-14", "S-0", gesperrt=True),
        eintrag("2031-03-15", "GESPERRT", gesperrt=True), eintrag("2031-03-16", "D-7", "05:05", "07:27", bem="Musterplatz gesperrt"),
        eintrag("2031-03-17", "Änd", bem="eins"), eintrag("2031-03-17", "Änd", bem="zwei"), eintrag("2031-03-18", "D-5", "03:00"),
        eintrag("2031-03-18", "D-8", "04:00", "04:00", ueber=True)])
    p.eq("normalize: leer", fp.normalize([]), [])

    # Stundenkonto
    p.eq("_minuten", [fp._minuten(x) for x in ("12:34", "-1:15", "−1:15", "+0:05", " 3:07 ", "1:60", "abc", "", None, 754, "12345:00", "123456:00")],
         [754, -75, -75, 5, 187, None, None, None, None, None, 740700, None])
    p.eq("_konto_tag", [fp._konto_tag(x) for x in (netz_tag("2031-03-01"), netz_tag("2031-07-01"), "2031-03-01T00:00:00", "Beginn 01.03.2031", "/Date(253402300800000)/",
                                                  "31.02.2031", "9999-99-99", None, "")],
         ["2031-03-01", "2031-07-01", "2031-03-01", "2031-03-01", "", "", "", "", ""])
    p.eq("_nacht_name", [fp._nacht_name(x) for x in ("Stand-aktueller Monat", "Nachtstd. Muster", "  Stand   -  X  ", "Stand", "y" * 50)],
         ["aktueller Monat", "Muster", "X", "Stand", "y" * 40])
    arten = {"Stand-aktueller Monat": "monat", "stand  aktueller monat:": "monat", "Stand aktuelles Jahr (o. Restwert)": "jahr", "Stand aktuelles Jahr (ohne Restwert)": "jahr",
             "Stand aktuelles Jahr (mit Restwert)": "rest", "Stand Vormonat": None, "Stand Vorjahr (mit Restwert)": None, "Stand aktuelles Jahr": None}
    p.eq("_nacht_art: nur die bekannten Bezeichnungen", {n: fp._nacht_art(n) for n in arten}, arten)
    mo, ja, re_ = "Stand-aktueller Monat", "Stand aktuelles Jahr (o. Restwert)", "Stand aktuelles Jahr (mit Restwert)"
    p.eq("_nacht_ordnen: feste Reihenfolge, klare Namen", fp._nacht_ordnen([(re_, 3), (mo, 1), (ja, 2)]),
         [{"t": "Aktueller Monat", "m": 1}, {"t": "Dieses Jahr", "m": 2}, {"t": "Mit Restwert Vorjahr", "m": 3}])
    p.eq("_nacht_ordnen: Unbekanntes bleibt weg", fp._nacht_ordnen([("Stand Vormonat", 9), (mo, 1)]), [{"t": "Aktueller Monat", "m": 1}])
    p.eq("_nacht_ordnen: doppelt – Reihenfolge und Namen des Portals, höchstens drei", fp._nacht_ordnen([(mo, 1), (mo, 2), (ja, 3), (re_, 4)]),
         [{"t": "aktueller Monat", "m": 1}, {"t": "aktueller Monat", "m": 2}, {"t": "aktuelles Jahr (o. Restwert)", "m": 3}])
    p.eq("_nacht_ordnen: nichts erkannt", fp._nacht_ordnen([("Nachtstd. A", 5)]), [{"t": "A", "m": 5}])
    p.eq("_nacht_ordnen: leer", fp._nacht_ordnen([]), [])
    konto = [{"Position": 42, "Name": ja, "Value": "43:21"}, {"Position": 40, "Name": "-- NACHTSTUNDEN --", "Value": ""}, {"Position": 41, "Name": "Stand-aktueller   Monat", "Value": "3:21"},
             {"Position": 43, "Name": re_, "Value": "54:32"}, {"Position": 44, "Name": "Stand Vormonat", "Value": "9:09"}, {"Position": 45, "Name": "-- SONSTIGES --", "Value": ""},
             {"Position": 46, "Name": mo, "Value": "7:07"}, {"Position": 30, "Name": "Zeitkonto 3", "Value": "kein Wert"}, {"Position": 20, "Name": "zeitkonto  2", "Value": "-1:15"},
             {"Position": 10, "Name": "Zeitkonto 1", "Value": "12:34"}, {"Position": 11, "Name": "Zeitkonto 10", "Value": "1:01"}, "keine Zeile", None]
    p.eq("konto_zeilen: Z1–Z3 nach Namen, Nachtstunden nur aus ihrem Abschnitt", fp.konto_zeilen(konto),
         {"z": [{"k": "Z1", "m": 754}, {"k": "Z2", "m": -75}], "n": KONTO_SOLL["n"]})
    p.eq("konto_zeilen: Abschnitt endet am nächsten Positionsblock", fp.konto_zeilen([
        {"Position": 900, "Name": "NACHTSTUNDEN"}, {"Position": 901, "Name": mo, "Value": "0:01"}, {"Position": 902, "Name": ja, "Value": "0:02"},
        {"Position": 1001, "Name": re_, "Value": "0:03"}]), {"z": [], "n": [{"t": "Aktueller Monat", "m": 1}, {"t": "Dieses Jahr", "m": 2}]})
    fest = [{"Position": fp.KONTO_Z[2], "Name": "Konto zwei", "Value": "2:02"}, {"Position": fp.KONTO_Z[3], "Name": "Konto drei", "Value": "1000000:00"}] + \
           [{"Position": pos, "Name": f"Nachtstd. {i}", "Value": f"0:0{i}"} for i, pos in enumerate(fp.KONTO_NACHT, 1)]
    p.eq("konto_zeilen: abweichende Bezeichnungen – feste Positionen, unsinnige Werte bleiben weg", fp.konto_zeilen(fest),
         {"z": [{"k": "Z2", "m": 122}], "n": [{"t": "1", "m": 1}, {"t": "2", "m": 2}, {"t": "3", "m": 3}]})
    p.eq("konto_zeilen: nichts Passendes", fp.konto_zeilen([{"Position": 1, "Name": "anderes", "Value": "1:00"}]), {"z": [], "n": []})

    # Druckansicht
    druck = ["Wochenplan", "Tag Datum Dienst Beginn Ende Bemerkung", "Mi 12.03.31 D-7 01:11 03:33 Musterplatz gesperrt", "Do. 13.03.2031 Gesperrt  Probe   eins",
             "Fr 14.03.31", "gesperrt", "zweite", "Zeile", "Sa 15.03.31 gesperrt", "Seite 1 von 2", "Name, Vorname", "Tag Datum Dienst Beginn Ende Bemerkung",
             "So 16.03.31 gesperrt " + "x" * 130, "Mo 31.02.31 gesperrt ungültig", "  Di 18.03.31 gesperrt letzte", "Dienstag, 18. Muster 2031", "gedruckt"]
    p.eq("druck_lesen: Bemerkungen gesperrter Tage, auch über mehrere Zeilen, bis Seitenfuß oder Kopf", fp.druck_lesen(druck), (
        {"2031-03-13": "Probe eins", "2031-03-14": "zweite Zeile", "2031-03-15": "", "2031-03-16": "x" * 120, "2031-03-18": "letzte"},
        {"2031-03-12", "2031-03-13", "2031-03-14", "2031-03-15", "2031-03-16", "2031-03-18"}))
    p.eq("druck_lesen: keine Tageszeilen", fp.druck_lesen(["Wochenplan", "gesperrt", "12.03.31 ohne Wochentag"]), ({}, set()))

    # Bemerkungen und ihre Änderungen
    p.eq("_ist_aend", [fp._ist_aend(e) for e in (eintrag("x", "Änd"), eintrag("x", " änd. 3"), eintrag("x", "Änd", "01:11", "03:33"), eintrag("x", "Änd", gesperrt=True),
                                               eintrag("x", "Ende"), eintrag("x", ""))], [True, True, False, False, False, False])

    def gemerkt(vorher, neu):
        merk = {"k": dict(vorher)} if vorher is not None else {}
        fp._merken(merk, "k", neu, 9)
        return merk["k"]

    p.eq("_merken: Übergänge", [gemerkt(*x) for x in ((None, "a"), ({"t": "a"}, "a"), ({"t": "a"}, "b"), ({"t": "b", "alt": "a", "seit": 1}, "c"), ({"t": ""}, "a"),
                                                   ({"t": "", "alt": "a", "seit": 1}, "a"), ({"t": "", "alt": "a", "seit": 1}, "b"), ({"t": "a"}, ""))],
         [{"t": "a"}, {"t": "a"}, {"t": "b", "alt": "a", "seit": 9}, {"t": "c", "alt": "b", "seit": 9}, {"t": "a"}, {"t": "a"}, {"t": "b", "alt": "a", "seit": 9},
          {"t": "", "alt": "a", "seit": 9}])

    def woche(aend="Vertretung Kim"):
        return [eintrag("2031-03-12", "D-7", "01:11", "03:33"), eintrag("2031-03-14", "S-0", gesperrt=True), eintrag("2031-03-15", "Änd", bem=aend),
                eintrag("2031-03-16", "S-0", gesperrt=True, bem="aus der Liste")]

    marken = lambda eintraege: [(e["bem"], e.get("bemAlt"), e.get("bemSeit")) for e in eintraege]
    gedruckt = {"2031-03-12", "2031-03-14", "2031-03-15"}     # der 16.03. steht (noch) nicht in der Druckansicht
    w = woche()
    merk = fp.bemerkungen(w, {"2031-03-01": {"t": "vorbei"}, "kaputt": "x"}, ({"2031-03-14": "Probe eins"}, gedruckt), 100)
    p.eq("bemerkungen: erster Stand ist keine Änderung", (merk, marken(w)), (
        {"2031-03-14": {"t": "Probe eins"}, "2031-03-15|a": {"t": "Vertretung Kim"}},
        [("", None, None), ("Probe eins", None, None), ("Vertretung Kim", None, None), ("aus der Liste", None, None)]))
    w = woche("Vertretung Alex")
    merk2 = fp.bemerkungen(w, merk, ({"2031-03-14": "Probe zwei"}, gedruckt), 200)
    geaendert = {"2031-03-14": {"t": "Probe zwei", "alt": "Probe eins", "seit": 200}, "2031-03-15|a": {"t": "Vertretung Alex", "alt": "Vertretung Kim", "seit": 200}}
    p.eq("bemerkungen: geänderte Bemerkung mit vorherigem Text und Zeitpunkt", (merk2, marken(w)), (
        geaendert, [("", None, None), ("Probe zwei", "Probe eins", 200), ("Vertretung Alex", "Vertretung Kim", 200), ("aus der Liste", None, None)]))
    p.eq("bemerkungen: der alte Merker bleibt unberührt", merk, {"2031-03-14": {"t": "Probe eins"}, "2031-03-15|a": {"t": "Vertretung Kim"}})
    w = woche("Vertretung Alex")
    p.eq("bemerkungen: Druckansicht nicht lesbar – gesperrte Tage behalten den letzten Stand", (fp.bemerkungen(w, merk2, None, 300), marken(w)[1]),
         (geaendert, ("Probe zwei", "Probe eins", 200)))
    w = woche("Vertretung Alex")
    p.eq("bemerkungen: unverändert – der Zeitpunkt der Änderung bleibt", fp.bemerkungen(w, merk2, ({"2031-03-14": "Probe zwei"}, gedruckt), 400), geaendert)
    w = woche("Vertretung Alex")
    merk5 = fp.bemerkungen(w, merk2, ({}, gedruckt), 500)
    p.eq("bemerkungen: gestrichen", (merk5["2031-03-14"], marken(w)[1]), ({"t": "", "alt": "Probe zwei", "seit": 500}, ("", "Probe zwei", 500)))
    w = woche("Vertretung Alex")
    p.eq("bemerkungen: gestrichen und gleich wieder eingetragen ist keine Änderung", (fp.bemerkungen(w, merk5, ({"2031-03-14": "Probe zwei"}, gedruckt), 600)["2031-03-14"], marken(w)[1]),
         ({"t": "Probe zwei"}, ("Probe zwei", None, None)))
    w = [eintrag("2031-03-14", "D-7", "01:11", "03:33"), eintrag("2031-03-15", "frei")]
    p.eq("bemerkungen: nicht mehr gesperrt oder geändert – vergessen", (fp.bemerkungen(w, merk2, ({}, gedruckt), 700), marken(w)), ({}, [("", None, None)] * 2))
    w = [eintrag("2031-03-15", "Änd", bem="eins"), eintrag("2031-03-15", "Änd", bem=" zwei  x "), eintrag("2031-03-15", "Änd", bem="eins"), eintrag("2031-03-15", "Änd")]
    p.eq("bemerkungen: mehrere Zeilen eines geänderten Tages", fp.bemerkungen(w, None, None, 800), {"2031-03-15|a": {"t": "eins / zwei x"}})

    # Schichtfolge (4 Dienste in 3 Tagen): Dienst 2–4 einen Tag vorziehen
    kurz = lambda eintraege: [(e["d"][8:], "gesperrt" if e["gesperrt"] else e["von"] or e["name"], e.get("turbo")) for e in eintraege]
    tag = lambda t, von=None: eintrag(f"2031-03-{t}", "D-7" if von else "frei", von, "23:59" if von else None)
    zu = lambda t: eintrag(f"2031-03-{t}", "S-0", gesperrt=True)

    def folge(*eintraege):
        erg, n = fp.fix_turbo([dict(e) for e in eintraege])
        return kurz(erg), n

    p.eq("turbo_setzen: ohne Regeln keine Folge", [(fp.turbo_setzen(r), list(fp.TURBO))[1] for r in (None, {}, {"turbo": []}, {"turbo": FOLGE})], [[], [], [], FOLGE])
    p.eq("_turbo_idx: 30 Minuten Spielraum", [fp._turbo_idx({"von": v}) for v in ("04:04", "04:34", "04:35", "03:34", "03:33", "22:22", "13:00", "06:36", None, "09:09")],
         [0, 0, None, 0, None, 1, 2, 3, None, None])
    ganz = [tag(16), tag(17, "04:04"), tag(18, "22:22"), tag(19, "13:13"), tag(20, "06:06"), tag(21, "09:09")]
    vorgezogen = [("16", "frei", None), ("17", "04:04", 1), ("17", "22:22", 2), ("18", "13:13", 3), ("19", "06:06", 4), ("20", "frei", 5), ("21", "09:09", None)]
    p.eq("fix_turbo: ganze Folge – Dienst 2–4 einen Tag früher, der letzte Tag wird frei", folge(*ganz), (vorgezogen, 1))
    ruhig = [tag(16), tag(17, "04:04"), tag(18, "22:22"), tag(19, "09:09"), tag(20)]
    p.eq("fix_turbo: einzelnes Paar in einer normalen Woche bleibt", folge(*ruhig), (kurz(ruhig), 0))
    p.eq("fix_turbo: Folge begann vor dem ersten Datentag", folge(tag(17, "22:22"), tag(18, "13:13"), tag(19, "06:06"), tag(20, "09:09")),
         ([("16", "22:22", 2), ("17", "13:13", 3), ("18", "06:06", 4), ("19", "frei", 5), ("20", "09:09", None)], 1))
    p.eq("fix_turbo: nur noch Dienst 3 und 4 am Anfang der Daten", folge(tag(17, "13:13"), tag(18, "06:06"), tag(19, "09:09")),
         ([("16", "13:13", 3), ("17", "06:06", 4), ("18", "frei", 5), ("19", "09:09", None)], 1))
    rand = folge(tag(19, "09:09"), tag(20, "04:04"), tag(21, "22:22"))
    p.eq("fix_turbo: Folge beginnt am Ende der Daten", ([x for x in rand[0] if x[2] != 5], rand[1]), ([("19", "09:09", None), ("20", "04:04", 1), ("20", "22:22", 2)], 1))
    p.eq("fix_turbo: gesperrter Tag nach Dienst 3 ist Dienst 4", folge(tag(16), tag(17, "04:04"), tag(18, "22:22"), tag(19, "13:13"), zu(20), tag(21, "09:09")),
         ([("16", "frei", None), ("17", "04:04", 1), ("17", "22:22", 2), ("18", "13:13", 3), ("19", "gesperrt", 4), ("20", "gesperrt", 5), ("21", "09:09", None)], 1))
    luecke = folge(tag(16), tag(17, "04:04"), zu(18), tag(19, "13:13"), tag(20, "06:06"), tag(21, "09:09"))
    p.eq("fix_turbo: gesperrter Tag mitten in der Folge zählt mit (bei zwei echten Diensten) und rückt mit vor", luecke,
         ([("16", "frei", None), ("17", "04:04", 1), ("17", "gesperrt", 2), ("18", "13:13", 3), ("19", "06:06", 4), ("20", "frei", 5), ("21", "09:09", None)], 1))
    allein = [tag(16), zu(17), tag(18, "22:22"), zu(19), tag(20)]
    p.eq("fix_turbo: ein einzelner Dienst zwischen gesperrten Tagen bleibt", folge(*allein), (kurz(allein), 0))
    fp.turbo_setzen(None)
    p.eq("fix_turbo: ohne Regeln wird nichts vorgezogen", folge(*ganz), (kurz(ganz), 0))
    fp.turbo_setzen({"turbo": FOLGE})
    fertig, _ = fp.fix_turbo([dict(e) for e in ganz])
    p.eq("roh_aus: macht das Vorziehen rückgängig", sorted(fp.roh_aus(fertig), key=lambda e: e["d"]), ganz)
    p.eq("roh_aus: lässt die Eingabe unberührt", kurz(fertig), vorgezogen)
    fp.turbo_setzen(None)

    # Verschlüsselung: einmal mit der echten Rundenzahl, entschlüsselt wie im Browser
    inhalt = {"stand": "2031-03-12T08:00:00Z", "eintraege": [eintrag("2031-03-15", "Änd", bem="Vertretung Kim – “ä”")]}
    enc = fp.encrypt(inhalt, PIN_KURZ)
    p.eq("encrypt: Felder, Rundenzahl, Salz 16 und IV 12 Byte, feste Größe", {k: v if k in ("v", "kdf", "iter") else len(base64.b64decode(v)) for k, v in enc.items()},
         {"v": 1, "kdf": "PBKDF2-SHA256", "iter": 600_000, "salt": 16, "iv": 12, "ct": 32768 + 16})
    p.eq("encrypt: Rundenzahl wie beim Zugang und auf der Seite", (fp.ITER, fp.PAD_TO), (m.daten.ITER, 32768))
    p.wahr("encrypt: die Seite nimmt das Format an", seite_nimmt(enc) and enc == json.loads(json.dumps(enc)))
    p.eq("encrypt: mit der PIN lesbar wie im Browser", klar(enc, PIN_KURZ), inhalt)
    p.wirft("encrypt: falsche PIN scheitert", lambda: klar(enc, "0001"), InvalidTag)
    with p.setze(fp, "ITER", RUNDEN):
        enc, enc2 = fp.encrypt(inhalt, PIN_KURZ), fp.encrypt(inhalt, PIN_KURZ)
        p.eq("encrypt: Rundenzahl steht in der Ablage", (enc["iter"], seite_nimmt(enc)), (RUNDEN, False))
        p.eq("encrypt: Salz, IV und Inhalt jedes Mal neu", [enc[k] == enc2[k] for k in ("salt", "iv", "ct")], [False] * 3)
        p.eq("decrypt: Gegenstück", (fp.decrypt(enc, PIN_KURZ), fp.decrypt(enc2, PIN_KURZ)), (inhalt, inhalt))
        p.wirft("decrypt: falsche PIN", lambda: fp.decrypt(enc, PIN), InvalidTag)
        b = bytearray(base64.b64decode(enc["ct"]))
        b[100] ^= 1
        p.wirft("decrypt: veränderter Inhalt fällt auf", lambda: klar({**enc, "ct": base64.b64encode(bytes(b)).decode()}, PIN_KURZ), InvalidTag)
        laenge = lambda obj, *a: len(base64.b64decode(fp.encrypt(obj, PIN_KURZ, *a)["ct"])) - 16
        p.eq("encrypt: Größe in festen Stufen (auch mit Umlauten: gezählt werden Byte)",
             [laenge({"t": "ä" * 100}), laenge({"t": "ä" * 16380}), laenge({"t": "x" * 32768}), laenge({"t": "x" * 50000}), laenge({}, 16384), laenge({"t": "x" * 16384}, 16384), laenge({}, 64000)],
             [32768, 32768, 49152, 65536, 16384, 32768, 64000])
        roh = AESGCM(hashlib.pbkdf2_hmac("sha256", PIN_KURZ.encode(), base64.b64decode(enc["salt"]), RUNDEN, 32)).decrypt(base64.b64decode(enc["iv"]), base64.b64decode(enc["ct"]), None)
        p.eq("encrypt: knappes JSON, mit Leerzeichen aufgefüllt", roh.rstrip(b" "), json.dumps(inhalt, ensure_ascii=False, separators=(",", ":")).encode())

        # Haltestellen (ORT_HALTE)
        gut = {"id": "de:00000:11", "linie": "X9", "halt": "Musterplatz"}
        p.eq("_ort_text", [fp._ort_text(v, 5) for v in (" ab ", "abcde", "abcdef", "", "  ", "a\tb", "a\x7f", 5, None)], ["ab", "abcde", None, None, None, None, None, None, None])
        p.eq("ort_halte: geprüfte Einträge, Linie auch als Zahl", fp.ort_halte(json.dumps(HALTE)), HALTE_SOLL)
        schlecht = [{**gut, "id": "de:0000:11"}, {**gut, "id": "de:00000:1234567"}, {**gut, "id": "xx:00000:11"}, {**gut, "id": "de:00000:11 "}, {**gut, "id": 11}, {**gut, "linie": "X-9"},
                    {**gut, "linie": "1234567"}, {**gut, "linie": True}, {**gut, "linie": -1}, {**gut, "linie": 1.5}, {**gut, "linie": ""}, {**gut, "halt": ""}, {**gut, "halt": "x" * 41},
                    {**gut, "halt": "a\nb"}, {**gut, "halt": 5}, {**gut, "nur": 5}, {**gut, "nicht": "x" * 41}, {"id": gut["id"], "linie": "X9"}, "Musterplatz", None, [gut]]
        p.eq("ort_halte: ungültige Einträge fallen einzeln weg", [fp.ort_halte(json.dumps([gut, s])) for s in schlecht], [[gut]] * len(schlecht))
        p.eq("ort_halte: Grenzen von Linie und Name", fp.ort_halte(json.dumps([{**gut, "linie": 999999, "halt": "x" * 40, "nur": None}, {**gut, "linie": 0, "nicht": " y "}])),
             [{**gut, "linie": "999999", "halt": "x" * 40}, {**gut, "linie": "0", "nicht": "y"}])
        unbrauchbar = [None, "", "  ", "kein JSON", "{}", '"text"', "5", json.dumps([gut] * 5), json.dumps([{"id": "x"}]), json.dumps([gut] + [" " * 8200]), "[" * 5000]
        p.eq("ort_halte: nicht gesetzt oder unbrauchbar – der bisherige Stand bleibt", [fp.ort_halte(x) for x in unbrauchbar], [None] * len(unbrauchbar))
        p.eq("ort_halte: [] entfernt, bis zu vier Einträge", (fp.ort_halte("[]"), fp.ort_halte(json.dumps([gut] * 4))), ([], [gut] * 4))

        def ort_feld(env, bisher):
            with p.umgebung(ORT_HALTE=env):
                return fp.ort_feld(bisher)

        alt = {"halte": [gut, {"id": "falsch"}]}
        p.eq("ort_feld: aus ORT_HALTE; sonst das bisherige, erneut geprüft; [] entfernt", [ort_feld(*x) for x in (
            (json.dumps(HALTE_NEU), alt), (None, alt), ("kein JSON", alt), ("[]", alt), (None, None), (None, {"halte": []}), (None, {"halte": "x"}), (None, [gut]))],
            [{"halte": HALTE_NEU}, {"halte": [gut]}, {"halte": [gut]}, None, None, None, None, None])
        p.eq("mit_ort", (fp.mit_ort({"a": 1, "ort": 2}, {"halte": [gut]}), fp.mit_ort({"a": 1, "ort": 2}, None)), ({"a": 1, "ort": {"halte": [gut]}}, {"a": 1}))

        # Regeln (REGELN)
        p.eq("_regeln_pruefen: gültige Regeln bleiben, wie sie sind", fp._regeln_pruefen(REGELN), REGELN)
        grenzen = {"wegVorlauf": (0, 180), "wegSchaetz": (5, 240), "nachtVorLos": (0, 240), "abVorheiz": (0, 180), "abDauer": (15, 720)}
        p.eq("_regeln_pruefen: Grenzen der Minutenwerte", {k: [v for v in (lo - 1, lo, hi, hi + 1) if fp._regeln_pruefen({k: v})] for k, (lo, hi) in grenzen.items()},
             {k: [lo, hi] for k, (lo, hi) in grenzen.items()})
        p.eq("_regeln_pruefen: Minutenwerte nur als ganze Zahl", [fp._regeln_pruefen({"abDauer": v}) for v in (True, 60.0, "60", None, [60])], [{}] * 5)
        zeiten = ("00:00", "23:59", "09:05", "24:00", "7:07", "07:60", "07:07 ", "07.07", "0707", 707, None, "07:07\n")
        p.eq("_regeln_pruefen: Uhrzeiten nur als HH:MM", [z for z in zeiten if fp._regeln_pruefen({"nachtAb": z})], ["00:00", "23:59", "09:05"])
        p.eq("_regeln_pruefen: alle Zeit-Schlüssel", sorted(fp._regeln_pruefen({k: "01:01" for k in list(REGELN) + ["fremd"]})),
             ["abBeginn", "abEnde", "nachtAb", "nachtBis", "sieAb", "sieBis", "sieZurueck"])
        folgen = (FOLGE, FOLGE[:3], FOLGE + ["01:01"], ["04:04", "22:22", "13:13", "6:06"], ["04:04", "22:22", "13:13", 606], "04:04,22:22,13:13,06:06", None)
        p.eq("_regeln_pruefen: Schichtfolge nur mit genau vier Uhrzeiten", [fp._regeln_pruefen({"turbo": t}) for t in folgen], [{"turbo": FOLGE}] + [{}] * 6)
        p.eq("_regeln_pruefen: Unbekanntes fällt weg, kein Objekt ist nichts", [fp._regeln_pruefen(x) for x in ({"fremd": 1, "wegVorlauf": 11}, {}, None, [], "x", 5)],
             [{"wegVorlauf": 11}, {}, None, None, None, None])
        p.eq("regeln_secret", [fp.regeln_secret(x) for x in (None, "", "  ", "kein JSON", "[]", '"x"', json.dumps({"wegVorlauf": 11, "x": " " * 4100}), "{}", json.dumps(REGELN))],
             [None, None, None, None, None, None, None, {}, REGELN])

        def regeln_feld(env, bisher):
            with p.umgebung(REGELN=env):
                return fp.regeln_feld(bisher)

        alt = {"wegVorlauf": 11, "abDauer": 5}
        p.eq("regeln_feld: aus REGELN; sonst die bisherigen, erneut geprüft; {} entfernt", [regeln_feld(*x) for x in (
            (json.dumps({"wegSchaetz": 22}), alt), (None, alt), ("kein JSON", alt), ("{}", alt), (None, None), (None, {}), (None, "x"))],
            [{"wegSchaetz": 22}, {"wegVorlauf": 11}, {"wegVorlauf": 11}, None, None, None, None])
        p.eq("mit_regeln", (fp.mit_regeln({"a": 1, "regeln": 2}, {"wegVorlauf": 11}), fp.mit_regeln({"a": 1, "regeln": 2}, None)), ({"a": 1, "regeln": {"wegVorlauf": 11}}, {"a": 1}))

        # Rohzeilen vergangener Tage, zuletzt abgelegter Stand
        Uhr.t = T0
        alte = [eintrag("2031-02-25", "D-7", "01:11", "03:33"), eintrag("2031-02-26", "D-7", "01:11", "03:33"), eintrag("2031-03-11", "Änd", bem="eins"),
                eintrag("2031-03-11", "Änd", bem="zwei"), eintrag("2031-03-11", "Änd", bem="eins"), {"name": "ohne Tag"}]
        ablage = fp.encrypt({"eintraege": TAGE_2 + [eintrag("2031-02-20", "D-7", "01:11", "03:33")], "regeln": {"wegVorlauf": 11}}, PIN)
        roh_2 = [eintrag("2031-03-17", "T-1", "04:04", "06:26"), eintrag("2031-03-18", "T-2", "22:22", "00:44", ueber=True), eintrag("2031-03-19", "T-3", "13:13", "15:35"),
                 eintrag("2031-03-20", "T-4", "06:06", "08:28")]
        with p.still() as aus:
            p.eq("historie: aus dem Verlauf, 14 Tage zurück, ohne Doppelte", fp.historie(PIN, {"roh": alte}, ablage), alte[1:4])
            p.eq("historie: ohne Verlauf aus der bisherigen Ablage (Vorziehen rückgängig)", fp.historie(PIN, {}, ablage), roh_2)
            p.eq("historie: nichts da", (fp.historie(PIN, {}, None), fp.historie(PIN, {"roh": []})), ([], []))
            zwei = [eintrag("2031-03-12", "D-7", "01:11", "03:33"), eintrag("2031-03-12", "D-7", "01:11", "04:44")]
            p.eq("historie: gleicher Beginn, anderes Ende – beide bleiben (wie in normalize)", fp.historie(PIN, {"roh": zwei}), zwei)
            still = aus.getvalue()
            p.eq("historie: Ablage mit anderer PIN", fp.historie(PIN_NEU, {}, ablage), [])
        p.eq("historie: Meldung nur mit der Fehlerart", (still, aus.getvalue()), ("", "bisherige Ablage nicht lesbar: InvalidTag\n"))
        p.eq("bisher_klar: Ablage, sonst der Verlauf, sonst nichts", [fp.bisher_klar(*x).get("regeln") for x in (
            ({"letzte": {"regeln": 1}}, ablage, PIN), ({"letzte": {"regeln": 1}}, ablage, PIN_NEU), ({"letzte": {"regeln": 1}}, None, PIN), ({}, ablage, PIN_NEU), ({"letzte": "x"}, None, PIN))],
            [{"wegVorlauf": 11}, 1, 1, None, None])

    # Uhr, Wartezeiten, neutrale Meldungen
    tage = {(2031, 3, 12, 22, 59, 59): date(2031, 3, 12), (2031, 3, 12, 23, 0, 0): date(2031, 3, 13), (2031, 7, 1, 21, 59, 59): date(2031, 7, 1), (2031, 7, 1, 22, 0, 0): date(2031, 7, 2)}
    heute = {}
    for zeit in tage:
        Uhr.t = sek(*zeit)
        heute[zeit] = fp.heute()
    p.eq("heute: Kalendertag in München, Winter wie Sommer", heute, tage)
    p.eq("jetzt: Sekunden seit 1970", fp.jetzt(), sek(2031, 7, 1, 22, 0, 0))

    def gewartet(bisher=0.0, **env):
        SCHLAF.clear()
        with p.umgebung(**env), p.still() as aus, p.setze(time, "monotonic", lambda: 1000.0 + bisher):
            fp.ruhig_melden()
            fp.ruhig_auffuellen(1000.0)
        lo, hi = fp.RUHIG_BAND
        return aus.getvalue(), len(SCHLAF), all(lo <= s + bisher <= hi for s in SCHLAF)

    p.eq("ruhig_melden: nur die Zeile, ohne eigenes Warten; Auffüllen außerhalb von GitHub Actions: keins", gewartet(), (GRUEN, 0, True))
    p.eq("ruhig_auffuellen: in GitHub Actions auf eine Dauer im Band", (gewartet(GITHUB_ACTIONS="true"), gewartet(GITHUB_ACTIONS="true", RUHIG_WARTEN="1")), ((GRUEN, 1, True),) * 2)
    p.eq("ruhig_auffuellen: bisherige Laufzeit wird abgezogen", gewartet(30.0, GITHUB_ACTIONS="true"), (GRUEN, 1, True))
    p.eq("ruhig_auffuellen: schon länger als das Band – kein Warten", gewartet(60.0, GITHUB_ACTIONS="true"), (GRUEN, 0, True))
    p.eq("ruhig_auffuellen: abschaltbar", gewartet(GITHUB_ACTIONS="true", RUHIG_WARTEN="0"), (GRUEN, 0, True))
    p.wahr("ruhig_auffuellen: Band klar über einem echten Abruf und weit unter dem Zeitlimit des Schritts", 35 <= fp.RUHIG_BAND[0] < fp.RUHIG_BAND[1] <= 120)
    gruende = [SystemExit("Login fehlgeschlagen"), urllib.error.URLError(PORTAL), urllib.error.HTTPError(PORTAL, 503, "x", None, io.BytesIO()), TimeoutError(), ConnectionResetError(),
               RuntimeError("keine Einträge erhalten"), ValueError(PASSWORT), KeyError("Data"), AssertionError()]
    p.eq("grund_neutral: nur grobe Klassen", [fp.grund_neutral(e) for e in gruende], ["Login fehlgeschlagen"] + ["Netz"] * 4 + ["Antwort unerwartet"] * 4)
    ziel = io.StringIO()
    mit = fp._Mitschrift(ziel)
    with contextlib.redirect_stdout(mit):
        print("erste")
        print("\n  \nzweite", end="")
        for i in range(30):
            print("Zeile", i)
    p.eq("_Mitschrift: gibt alles weiter, merkt sich 20 Zeilen ohne leere", (ziel.getvalue().count("\n"), mit.zeilen()[:3], len(mit.zeilen())), (33, ["erste", "zweiteZeile 0", "Zeile 1"], 20))

    # Einstellungen beim Laden des Skripts
    geladen = sys.modules["fetch_privat"]
    try:
        with p.umgebung(DIENSTPLAN_URL=f" {PORTAL}// ", PRIVAT_SOFORT="1"):
            frisch = p.modul("fetch_privat", neu=True)
            p.eq("Laden: Adresse des Portals aus DIENSTPLAN_URL, manueller Start über PRIVAT_SOFORT=1", (frisch.BASE, frisch.SOFORT), (PORTAL + "/", True))
        with p.umgebung(PRIVAT_SOFORT="0"):
            frisch = p.modul("fetch_privat", neu=True)
            p.eq("Laden: ohne Adresse, geplanter Lauf", (frisch.BASE, frisch.SOFORT), ("/", False))
    finally:
        sys.modules["fetch_privat"] = geladen
    p.eq("Takt der Termine: 2,5 h Mindestabstand, 6 h Pause nach einem Fehler", (m.fk.KAL_MIN_ABSTAND_H, m.fk.FEHLER_PAUSE_H), (2.5, 6))


# ---------- fetch_privat.py: Abrufzeiten – jeden Tag andere, nachts keine
# Dienstblöcke (Nummern, Zeiten und Plätze erfunden): einer der Schichtfolge, ein gewöhnlicher
MUSTER_F = [("04:04", "11:12", "Halle-02"), ("22:22", "05:05", "Halle-03"), ("13:13", "21:21", "Halle-01"), ("06:06", "12:12", "Tor")]
MUSTER_N = [("17:17", "23:23", "Halle-01"), ("10:10", "18:18", "Halle-02"), ("10:10", "18:18", "Halle-03"), ("03:03", "11:11", "Tor")]


def privat_vermuten(p, m):
    """Gesperrte Tage: was dort vermutlich steht"""
    fp = m.fp
    tag = lambda n: (date(2031, 3, 1) + timedelta(days=n)).isoformat()
    offen = lambda n, nr, von, bis, bem="": eintrag(tag(n), f"{nr} Probe", von, bis, bem=bem)
    zu = lambda n, bem="": eintrag(tag(n), "S-0", gesperrt=True, bem=bem)
    frei = lambda n: eintrag(tag(n), "frei")

    def block(ab, nr, muster, gesperrt=(), **bem):
        """vier Diensttage ab Tag ab, davor und danach frei; gesperrt: Plätze 0 … 3, bem: Bemerkungen dort (b0=…)"""
        return [frei(ab - 1), *(zu(ab + i, bem.get(f"b{i}", "")) if i in gesperrt else offen(ab + i, nr + i, *z) for i, z in enumerate(muster)), frei(ab + 4)]

    def gelernt(*zeilen, muster=None):
        erg = muster if muster is not None else {}
        for z in zeilen:
            fp.muster_lernen([dict(e) for e in z], erg)
        return erg

    zelle = lambda n, z: {"d": tag(n), "von": z[0], "bis": z[1], "bem": z[2]}

    def vm(zeilen, muster):
        """{Tag: Vermutung} der gesperrten Tage; offene Tage dürfen nie eine haben"""
        zeilen = [dict(e) for e in zeilen]
        fp.vermuten(zeilen, muster)
        assert not any("vm" in e for e in zeilen if not e["gesperrt"])
        return {int(e["d"][8:]) - 1: " ".join(x for x in (e["vm"]["von"], e["vm"]["bis"], e["vm"].get("bem")) if x) for e in zeilen if "vm" in e}

    Uhr.t = T0
    fp.turbo_setzen(None)
    lage = lambda *zeilen: [[int(e["d"][8:]) - 1 for e in b] for b in fp.bloecke(list(zeilen))]
    d = lambda n: offen(n, 4011, "09:09", "17:17")
    p.eq("bloecke: vier Diensttage zwischen bekannten freien Tagen – offen, gesperrt oder geändert", lage(frei(1), d(2), zu(3), eintrag(tag(4), "Änd"), d(5), frei(6)), [[2, 3, 4, 5]])
    p.eq("bloecke: drei oder fünf Tage, Rand der Daten, Lücke, zwei Zeilen an einem Tag – kein Block", [
        lage(frei(1), d(2), zu(3), d(4), frei(5)), lage(frei(1), d(2), d(3), d(4), d(5), d(6), frei(7)), lage(d(2), d(3), d(4), d(5), frei(6)), lage(frei(1), d(2), d(3), d(4), d(5)),
        lage(frei(1), d(2), d(3), d(5), d(6), frei(7)), lage(frei(1), d(2), d(3), zu(3), d(4), d(5), frei(6))], [[]] * 6)
    p.eq("bloecke: krank oder Urlaub dazwischen unterbricht", [lage(frei(1), d(2), eintrag(tag(3), x), d(4), d(5), frei(6)) for x in ("K", "Urlaub")], [[], []])

    # lernen
    p.eq("muster_lernen: Zeiten und Plätze offener Dienste unter der Nummer des ersten Tages, auch wenn der gesperrt ist", gelernt(block(2, 4011, MUSTER_N, {0, 2})),
         {"4011": [None, zelle(3, MUSTER_N[1]), None, zelle(5, MUSTER_N[3])]})
    p.eq("muster_lernen: eine Nummer allein oder widersprüchliche Nummern – nichts", [
        gelernt(block(2, 4011, MUSTER_N, {0, 1, 2})), gelernt([frei(1), *(offen(2 + i, n, *MUSTER_N[i]) for i, n in enumerate((4011, 4019, 4030, 4041))), frei(6)]),
        gelernt([frei(1), *(offen(2 + i, n, *MUSTER_N[i]) for i, n in enumerate((4011, 4012, 4053, 4054))), frei(6)]),
        gelernt([frei(1), *(eintrag(tag(2 + i), f"D{i}", *z[:2]) for i, z in enumerate(MUSTER_N)), frei(6)])], [{}] * 4)
    frei_text = [(a, b, c) for (a, b, _), c in zip(MUSTER_N, ("Halle-01", "Vertretung Kim, bitte melden", "bis 12:12", "Tor Nord"))]
    p.eq("muster_lernen: gemerkt werden nur Plätze, kein freier Text", [z["bem"] for z in gelernt(block(2, 4011, frei_text))["4011"]], ["Halle-01", "", "", "Tor Nord"])
    spaeter = [("17:28", "23:34", "Halle-04"), ("10:10", "18:18", ""), *MUSTER_N[2:]]
    soll_neu = {"4011": [zelle(21, spaeter[0]), zelle(22, MUSTER_N[1]), *(zelle(21 + i, MUSTER_N[i]) for i in (2, 3))]}
    p.eq("muster_lernen: das Jüngste gilt, ein Platz bleibt, wenn später keiner dabeisteht – in jeder Reihenfolge",
         [gelernt(block(2, 4011, MUSTER_N), block(21, 4011, spaeter)), [(z["d"], z["von"]) for z in gelernt(block(21, 4011, spaeter), block(2, 4011, MUSTER_N))["4011"]]],
         [soll_neu, [(z["d"], z["von"]) for z in soll_neu["4011"]]])
    anders = [("12:12", "20:20", "Halle-09"), ("12:22", "20:30", "Halle-08"), *MUSTER_N[2:]]
    p.eq("muster_lernen: andere Beginnzeit (über eine Stunde) – neuer Plan, das Alte verfällt", gelernt(block(2, 4011, MUSTER_N), block(21, 4011, anders, {2, 3})),
         {"4011": [zelle(21, anders[0]), zelle(22, anders[1]), None, None]})
    alt = (fp.heute() - timedelta(days=fp.MUSTER_TAGE)).isoformat()
    davor = (fp.heute() - timedelta(days=fp.MUSTER_TAGE + 1)).isoformat()
    z = lambda d: {"d": d, "von": "09:09", "bis": "17:17", "bem": ""}
    p.eq("muster_lernen: nach 200 Tagen vergessen", gelernt([], muster={"4011": [z(alt), z(davor), None, None], "4021": [z(davor)] + [None] * 3}), {"4011": [z(alt), None, None, None]})
    viele = {str(5000 + 10 * i): [z(tag(-i))] + [None] * 3 for i in range(fp.MUSTER_MAX + 3)}
    p.eq("muster_lernen: höchstens 16 Blöcke, die jüngsten", sorted(gelernt([], muster=dict(viele))), sorted(viele)[:16])

    # vermuten: gewöhnliche Blöcke
    fp.turbo_setzen({"turbo": FOLGE})
    M = gelernt(block(2, 4011, MUSTER_N))
    text = lambda *z: " ".join(x for x in z if x)
    hell = lambda n, nr, i: offen(n, nr, *MUSTER_N[i])
    alle = {0, 1, 2, 3}
    p.eq("vermuten: gewöhnlicher Block – aus der Nummer eines Nachbarn allein folgt nichts, nur der letzte Tag steht fest", [
        vm(block(12, 4011, MUSTER_N, {1, 2, 3}), M), vm(block(12, 4011, MUSTER_N, {1, 2}), M)], [{15: "03:03 11:11"}, {}])
    p.eq("vermuten: … nennen die Plätze der offenen Dienste den Block, zählt er samt Platz, auch mit anderen Nummern", vm(block(12, 4071, MUSTER_N, {3}), M), {15: "03:03 11:11 Tor"})
    p.eq("vermuten: … bestätigt die eigene Bemerkung den Platz, gilt auch die Uhrzeit", vm(block(12, 4011, MUSTER_N, {1, 2}, b1="Halle-02", b2="Halle-09"), M), {13: "10:10 18:18"})
    p.eq("vermuten: … widerspricht ein offener Nachbar dem Block oder ist er nicht ganz da, auch dann nicht", [
        vm([frei(11), offen(12, 4011, "15:15", "23:23"), zu(13, "Halle-02"), zu(14), hell(15, 4014, 3), frei(16)], M), vm(block(12, 4011, MUSTER_N, {1, 2}, b1="Halle-02")[1:], M)], [{}, {}])
    p.eq("vermuten: zwischen zwei gleichen Diensten und nach dem frühesten steht die Uhrzeit fest, egal welche Nummern", [
        vm([frei(11), hell(12, 4071, 1), zu(13), hell(14, 4088, 2), zu(15), frei(16)], M), vm([frei(11), hell(12, 4071, 1), hell(13, 4088, 3), zu(14), zu(15, "Halle-09"), frei(16)], M)],
        [{13: "10:10 18:18", 15: "03:03 11:11"}, {14: "03:03 11:11", 15: "03:03 11:11"}])
    p.eq("vermuten: … auch wenn der offene letzte noch früher beginnt als sonst", vm([frei(11), hell(12, 4071, 1), zu(13), hell(14, 4088, 2), offen(15, 4099, "02:02", "10:10"), frei(16)], M), {13: "10:10 18:18"})
    p.eq("vermuten: … läuft der Block nicht rückwärts, steht nichts fest", [
        vm([frei(11), hell(12, 4071, 3), hell(13, 4072, 1), zu(14), zu(15), frei(16)], M), vm([frei(11), offen(12, 4071, "02:02", "10:10"), zu(13), zu(14), zu(15), frei(16)], M)], [{}, {}])
    uneins = {**M, "4031": [*M["4011"][:3], dict(M["4011"][3], von="07:07")]}
    p.eq("vermuten: … der letzte Tag nur, wenn die gemerkten Blöcke darin übereinstimmen", [vm(block(12, 4011, MUSTER_N, {1, 2, 3}), x) for x in (uneins, {})], [{}, {}])
    p.eq("vermuten: alles gesperrt – drei passende Bemerkungen genügen, zwei nicht", [
        vm(block(12, 0, MUSTER_N, alle, b0="Halle-01", b1="Halle-02", b2="Halle-03"), M), vm(block(12, 0, MUSTER_N, alle, b0="Halle-01", b1="Halle-02"), M), vm(block(12, 0, MUSTER_N, alle), M)],
        [{12: "17:17 23:23", 13: "10:10 18:18", 14: "10:10 18:18", 15: "03:03 11:11 Tor"}, {}, {}])
    zwilling = {**M, "4031": [dict(x, von="12:12", bis="20:20") if i == 1 else dict(x, bem="Steg") if i == 3 else x for i, x in enumerate(M["4011"])]}
    p.eq("vermuten: zwei Blöcke passen gleich gut – nur, worin sie übereinstimmen", vm(block(12, 0, MUSTER_N, alle, b0="Halle-01", b1="Halle-02", b2="Halle-03"), zwilling),
         {12: "17:17 23:23", 14: "10:10 18:18", 15: "03:03 11:11"})
    sonder = ("VM-Weiterbildung", "Schulung Kim", "Urlaub", "Diensttausch", "frei")
    p.eq("vermuten: Schulung, Urlaub oder Tausch – an dem Tag keine Vermutung", [sorted(vm(block(12, 4011, MUSTER_N, {2, 3}, b2="Halle-03", b3=x), M)) for x in sonder], [[14]] * len(sonder))

    # … in der Schichtfolge: Es gibt sie nur im Ganzen, die Uhrzeit hängt allein an der Stelle im Block
    F = gelernt(block(2, 4001, MUSTER_F))
    ganz = lambda *weg, platz=True: {12 + i: text(*(z if platz else z[:2])) for i, z in enumerate(MUSTER_F) if i not in weg}
    p.eq("vermuten: Schichtfolge – ein offener Dienst genügt für alle, gleich welcher", [vm(block(12, 4001, MUSTER_F, alle - {i}), F) for i in range(4)], [ganz(i) for i in range(4)])
    p.eq("vermuten: Schichtfolge – auch wenn seine Nummer ersetzt ist, dann ohne Platz", [vm(block(12, 4071, MUSTER_F, alle - {i}), {**F, **M}) for i in range(4)], [ganz(i, platz=False) for i in range(4)])
    ersetzt = lambda nr: [frei(11), offen(12, 4001, *MUSTER_F[0]), zu(13), zu(14), offen(15, nr, *MUSTER_F[3]), frei(16)]
    zweite = {**F, "4021": [dict(x, bem=f"Hof-{i}") for i, x in enumerate(F["4001"])]}
    p.eq("vermuten: Schichtfolge – passen die übrigen Nummern, mit Platz; deuten sie auf zwei Blöcke, ohne", [vm(ersetzt(4099), zweite), vm(ersetzt(4024), zweite)], [ganz(0, 3), ganz(0, 3, platz=False)])
    neu = {**F, "4031": [dict(x, d=tag(20 + i), von="04:14" if i == 0 else x["von"]) for i, x in enumerate(F["4001"])]}
    p.eq("vermuten: Schichtfolge – gemerkt sind alte und neue Zeiten für dieselben Plätze: die jüngsten gelten",
         vm(block(12, 0, MUSTER_F, alle, b0="Halle-02", b1="Halle-03", b2="Halle-01"), neu), {12: "04:14 11:12", 13: "22:22 05:05", 14: "13:13 21:21", 15: "06:06 12:12 Tor"})
    spaeter = {**F, "4061": [dict(x, d=tag(20 + i), von="04:14" if i == 0 else x["von"], bem="") for i, x in enumerate(F["4001"])]}
    p.eq("vermuten: Schichtfolge – die jüngsten Zeiten gelten auch für einen Block, der selbst nur ältere hat; die Plätze bleiben seine",
         [vm(block(12, 4001, MUSTER_F, {0, 1, 2}), spaeter), vm(block(12, 0, MUSTER_F, alle, b0="Halle-02", b1="Halle-03", b2="Halle-01", b3="Tor"), spaeter)[12]],
         [{12: "04:14 11:12 Halle-02", 13: text(*MUSTER_F[1]), 14: text(*MUSTER_F[2])}, "04:14 11:12"])
    p.eq("vermuten: Schichtfolge – auch mit anderem Platz", vm(block(12, 4001, MUSTER_F, {1, 2}, b1="Halle-09"), F), {13: "22:22 05:05", 14: text(*MUSTER_F[2])})
    p.eq("vermuten: Schichtfolge – widerspricht eine Uhrzeit, ist es keine", vm([frei(11), offen(12, 4001, *MUSTER_F[0]), offen(13, 4002, "10:10", "18:18"), zu(14), zu(15), frei(16)], {**F, **M}), {})
    halb = gelernt(block(21, 4021, MUSTER_F, {2, 3}), muster={k: list(v) for k, v in {**F, **M}.items()})
    p.eq("vermuten: Schichtfolge – was ein Block noch nicht hatte, kommt ohne Platz aus dem jüngsten anderen; gewöhnliche zählen nicht", [
        vm(block(12, 4021, MUSTER_F, {0, 2, 3}), halb), vm(block(12, 4041, MUSTER_F, {0, 1, 2}), {**halb, "4041": [*M["4011"][:3], None]})],
        [{12: text(*MUSTER_F[0]), 14: "13:13 21:21", 15: "06:06 12:12"}, ganz(3, platz=False)])
    fp.turbo_setzen(None)
    p.eq("vermuten: ohne Regeln ist keine Folge zu erkennen – dann auch kein letzter Tag", [vm(block(12, 4071, MUSTER_F, {1, 2, 3}), F), vm(block(12, 4011, MUSTER_N, {1, 2, 3}), M)], [{}, {}])
    fp.turbo_setzen({"turbo": FOLGE})

    # … und vorgezogen
    def fertig(zeilen, muster):
        zeilen = [dict(e) for e in zeilen]
        fp.vermuten(zeilen, muster)
        erg, n = fp.fix_turbo(zeilen)
        return [(int(e["d"][8:]) - 1, e["von"] or ("frei?" if (e.get("vm") or {}).get("frei") else (e.get("vm") or {}).get("von", "") + "?" if e["gesperrt"] else e["name"]), e.get("turbo")) for e in erg], n, erg
    vor = lambda *z: [(11, "frei", None), (12, z[0], 1), (12, z[1], 2), (13, z[2], 3), (14, z[3], 4), (15, z[4], 5), (16, "frei", None)]
    p.eq("fix_turbo: nur der erste Dienst offen – die vermuteten rücken vor, der leere Tag ist vermutlich frei", fertig(block(12, 4001, MUSTER_F, {1, 2, 3}), F)[:2],
         (vor("04:04", "22:22?", "13:13?", "06:06?", "frei?"), 1))
    p.eq("fix_turbo: nur der letzte Dienst offen – er steht am richtigen Tag", fertig(block(12, 4001, MUSTER_F, {0, 1, 2}), F)[:2], (vor("04:04?", "22:22?", "13:13?", "06:06", "frei"), 1))
    p.eq("fix_turbo: alles gesperrt, an den Bemerkungen erkannt", fertig(block(12, 0, MUSTER_F, alle, b0="Halle-02", b1="Halle-03", b3="Tor"), F)[:2], (vor("04:04?", "22:22?", "13:13?", "06:06?", "frei?"), 1))
    p.eq("fix_turbo: ein offener Dienst verrät die Folge auch, wenn die Zeiten der übrigen unbekannt sind",
         [sorted(fertig(block(12, 4071, MUSTER_F, alle - {i}), {})[0], key=lambda x: (x[0], x[2] or 0)) for i in range(4)],
         [vor(*(z[0] if j == i else "?" for j, z in enumerate(MUSTER_F)), "frei" if i == 3 else "frei?") for i in range(4)])
    p.eq("fix_turbo: „Änd“ mitten in der Folge – die offenen Dienste rücken trotzdem vor, der geänderte bleibt an seinem Tag",
         fertig([eintrag(e["d"], "Änd") if i == 2 else e for i, e in enumerate(block(12, 4001, MUSTER_F))], F)[:2],
         ([(11, "frei", None), (12, "04:04", 1), (13, "13:13", 3), (13, "Änd", None), (14, "06:06", 4), (15, "frei", 5), (16, "frei", None)], 1))
    p.eq("fix_turbo: gewöhnlicher Block – Vermutungen bleiben an ihrem Tag", fertig(block(12, 4011, MUSTER_N, {1, 2, 3}), M)[:2],
         ([(11, "frei", None), (12, "17:17", None), (13, "?", None), (14, "?", None), (15, "03:03?", None), (16, "frei", None)], 0))
    schulung = fertig(block(12, 4001, MUSTER_F, {2}, b2="Schulung"), F)
    p.eq("fix_turbo: eine Schulung in der Folge bleibt an ihrem Tag", [x for x in schulung[0] if x[1] == "?"], [(14, "?", None)])
    zeilen = block(12, 4001, MUSTER_F, {1, 2, 3}, b2="Halle-01")
    p.eq("roh_aus: ohne Vermutungen, jeder Tag wieder an seinem Platz", sorted(fp.roh_aus(fertig(zeilen, F)[2]), key=lambda e: e["d"]), zeilen)

    # hinterlegter Plan (Secret)
    plan_text = {"4001": ["{}-{} {}".format(*x) for x in MUSTER_F], "4011": ["09:09-17:17", "", "01:11-09:19 bitte 12:12 melden", 5]}
    ohne = lambda x: {"d": "", "von": x[0], "bis": x[1], "bem": x[2]}
    P = fp.muster_secret(json.dumps(plan_text))
    p.eq("muster_secret: Zeiten und Plätze je Block, Unlesbares ist unbekannt, freier Text kein Platz", P,
         {"4001": [ohne(x) for x in MUSTER_F], "4011": [ohne(("09:09", "17:17", "")), None, ohne(("01:11", "09:19", "")), None]})
    p.eq("muster_secret: nicht gesetzt, kein JSON, falsche Form, zu lang – kein Plan", [fp.muster_secret(x) for x in (
        None, "", "{", "[1]", "5", json.dumps({"abc": plan_text["4001"], "40": plan_text["4001"], "4001": plan_text["4001"][:3], "4002": "x"}), json.dumps(plan_text) + " " * 8192)], [{}] * 7)
    p.eq("muster_secret: höchstens 16 Blöcke", len(fp.muster_secret(json.dumps({str(5000 + i): plan_text["4001"] for i in range(20)}))), 16)
    p.eq("vermuten: mit dem Plan gleich, ohne etwas gelernt zu haben", vm(block(12, 4001, MUSTER_F, {1, 2, 3}), fp.muster_mit({}, P)), {12 + i: text(*MUSTER_F[i]) for i in (1, 2, 3)})
    eigen = {"4001": [None, {"d": tag(3), "von": "22:33", "bis": "05:11", "bem": ""}, None, None], "4051": M["4011"]}
    p.eq("muster_mit: Gelerntes geht vor, der Plan ergänzt", fp.muster_mit(eigen, P), {**P, "4001": [P["4001"][0], {**eigen["4001"][1], "bem": "Halle-03"}, *P["4001"][2:]], "4051": M["4011"]})
    p.eq("muster_mit: was vor dem hinterlegten Plan gelernt wurde, gehört zum alten und zählt nicht mehr, auch nicht in Blöcken, die der neue nicht kennt",
         [fp.muster_mit(eigen, P, tag(3))["4001"][1]["von"], fp.muster_mit(eigen, P, tag(4)), fp.muster_mit(eigen, {}, tag(30))], ["22:33", {**P, "4051": [x if x["d"] >= tag(4) else None for x in M["4011"]]}, eigen])
    p.eq("muster_mit: … ganz alte Blöcke fallen weg", fp.muster_mit(eigen, P, tag(9)), P)
    seit = {"k": fp.plan_seit(P, None)["k"], "ab": "2031-01-02"}
    p.eq("plan_seit: neu oder geändert ab heute, unverändert bleibt das Datum, ohne Plan das Gemerkte", [fp.plan_seit(x, y) for x, y in ((P, None), (P, seit), ({**P, "4011": None}, seit), ({}, seit), ({}, None))],
         [{**seit, "ab": fp.heute().isoformat()}, seit, {"k": fp.plan_seit({**P, "4011": None}, None)["k"], "ab": fp.heute().isoformat()}, seit, None])
    p.wahr("plan_seit: jeder Plan hat seine Prüfsumme, sie nennt keine Zeiten", seit["k"] != fp.plan_seit({**P, "4011": None}, None)["k"] and bool(re.fullmatch("[0-9a-f]{16}", seit["k"])))
    eigen["4001"][1]["von"] = "20:20"
    p.eq("muster_mit: passt der Plan nicht mehr, gilt nur das Gelernte", fp.muster_mit(eigen, P)["4001"], eigen["4001"])
    fp.turbo_setzen(None)


def privat_abrufzeiten(p, m):
    fp = m.fp
    ort = lambda t: datetime.fromtimestamp(t, BERLIN)
    minute = lambda t: ort(t).hour * 60 + ort(t).minute + ort(t).second / 60
    tage = [datetime(2031, 1, 1).date() + timedelta(days=i) for i in range(800)]
    with p.umgebung(DATEN_INTERN=INTERN):
        plaene = [fp.abrufzeiten(d) for d in tage]
        p.eq("Abrufzeiten: drei oder vier am Tag, aufsteigend, am richtigen Tag", (sorted({len(z) for z in plaene}), all(z == sorted(z) for z in plaene), all(ort(t).date() == d for d, z in zip(tage, plaene) for t in z)), ([3, 4], True, True))
        falsch = [str(d) for d, z in zip(tage, plaene) if not (7 * 60 <= minute(z[0]) <= 9 * 60 and all(10.5 * 60 <= minute(t) <= 16.5 * 60 for t in z[1:-1]) and 17.5 * 60 <= minute(z[-1]) <= 20 * 60)]
        p.eq("Abrufzeiten: eine morgens, eine abends, der Rest dazwischen – auch an den Tagen der Zeitumstellung", falsch, [])
        p.eq("Abrufzeiten: zwei tagsüber mindestens 90 min auseinander, keine zwei näher als 60 min", [str(d) for d, z in zip(tage, plaene) if (len(z) == 4 and z[2] - z[1] < 90 * 60 - 1) or min(b - a for a, b in zip(z, z[1:])) < 60 * 60 - 1], [])
        p.eq("Abrufzeiten: kein Tag wie der andere", len({tuple(round(minute(t)) for t in z) for z in plaene}), len(tage))
        spanne = [max(w) - min(w) for w in ([minute(z[i]) for z in plaene] for i in (0, 1, -1))]
        p.eq("Abrufzeiten: über das ganze Fenster verteilt", [s > g for s, g in zip(spanne, (110, 200, 140))], [True] * 3)
        p.eq("Abrufzeiten: für denselben Tag immer dieselben (nichts zu merken)", [fp.abrufzeiten(d) for d in tage[:50]], plaene[:50])
    with p.umgebung(DATEN_INTERN=INTERN[::-1]):
        andere = [fp.abrufzeiten(d) for d in tage]
    p.eq("Abrufzeiten: ohne das interne Geheimnis nicht auszurechnen", (sum(a == b for a, b in zip(andere, plaene)), sum(len(set(a) & set(b)) for a, b in zip(andere, plaene)) < 10), (0, True))

    # Tage mit einem Lauf je Stunde (4–22 Uhr Weltzeit, wechselnde Viertelstunde und einige Minuten Verzug wie in update.yml)
    def laeufe(tag):
        for h in range(4, 23):
            wahl = int(hashlib.sha256(f"{tag:%Y%m%d}{h:02d}\n".encode()).hexdigest()[:6], 16) % 4
            yield sek(tag.year, tag.month, tag.day, h, 8 + 15 * wahl) + (h * 97 + tag.day * 31) % 420
    with p.umgebung(DATEN_INTERN=INTERN):
        zuletzt, abrufe = 0, {}
        for d in tage:
            for t in laeufe(d):
                Uhr.t = t
                if fp.faellig(zuletzt):
                    zuletzt = t
                    abrufe.setdefault(ort(t).date(), []).append(t)
        je_tag = [len(abrufe.get(d, [])) for d in tage]
        p.eq("ein Lauf je Stunde: höchstens vier Abrufe am Tag, nie weniger als zwei", (max(je_tag), min(je_tag) >= 2, sum(je_tag) / len(je_tag) > 3.4), (4, True, True))
        p.eq("ein Lauf je Stunde: kein Abruf zwischen 22 und 7 Uhr", [ort(t).isoformat() for z in abrufe.values() for t in z if not 7 <= ort(t).hour < 22], [])
        abstand = [b - a for a, b in zip(sum(abrufe.values(), []), sum(abrufe.values(), [])[1:])]
        p.eq("ein Lauf je Stunde: der Stand wird im Normalfall nie 18 Stunden alt (sonst warnte die Seite)", max(abstand) < 18 * STUNDE, True)
        # was am Abend liegen bleibt (Zeitgeber ausgefallen), verfällt – die Obergrenze gilt auch dann
        d = tage[70]
        abend, morgen = fp.abrufzeiten(d)[-1], fp.abrufzeiten(d + timedelta(days=1))
        erg = []
        for t in (sek(d.year, d.month, d.day, 21, 59, zone=BERLIN), sek(d.year, d.month, d.day, 22, 0, zone=BERLIN), sek(d.year, d.month, d.day, 23, 59, zone=BERLIN), morgen[0] - 1, morgen[0], morgen[-1] + 60):
            Uhr.t = t
            erg.append(fp.faellig(abend - 1))
        p.eq("verpasste Abrufzeit am Abend: bis 22 Uhr nachgeholt, danach erst wieder zur ersten des nächsten Tages", erg, [True, False, False, False, True, True])
        Uhr.t = morgen[-1] + 60
        p.eq("mehrere verpasste Abrufzeiten: ein Abruf genügt", (fp.faellig(0), fp.faellig(Uhr.t)), (True, False))

    # drei ganze Tage mit den Skripten selbst: gezählt werden die Anmeldungen beim nachgestellten Portal
    with welt(p, m):
        sp, portal, anmeldungen, ausgaben = Speicher(), Portal(fp), {}, set()
        for d in tage[70:73]:       # ab dem 12.03. (Tag von T0)
            for t in laeufe(d):
                r = dienste(p, m, sp, portal, t)
                ausgaben.add((r.aus, r.ende))
                if "signIn" in r.portal:
                    anmeldungen.setdefault(ort(t).date(), []).append(ort(t).hour)
        p.eq("drei Tage am Stück: je Tag drei oder vier Anmeldungen, keine nachts, jeder Lauf mit derselben Zeile",
             (len(anmeldungen), all(3 <= len(z) <= 4 for z in anmeldungen.values()), all(7 <= h < 22 for z in anmeldungen.values() for h in z), ausgaben), (3, True, True, {(GRUEN, None)}))


# ---------- fetch_privat.py: Abrufe beim nachgestellten Portal
def privat_portal(p, m):
    fp = m.fp
    with welt(p, m):
        Uhr.t = T0
        # Anmeldung
        portal = Portal(fp)
        with p.netz([(MP, portal)]) as abrufe:
            fp.login()
        p.eq("login: Anmeldeseite, Zugangsdaten per POST, Wochenseite", [(a["methode"], a["url"][len(PORTAL):], a["daten"]) for a in abrufe],
             [("GET", "/signin", None), ("POST", "/signIn", f"AccountName={NUTZER}&Password={PASSWORT}".encode()), ("GET", "/schedules/duty/week", None)])
        p.eq("login: Zugangsdaten nur im Körper der Anmeldung", fremde(abrufe), [])
        portal = Portal(fp)
        with p.umgebung(DIENSTPLAN_PASS="falsch-9"), p.netz([(MP, portal)]), p.still() as aus:
            p.wirft("login: falsches Passwort bricht ab", fp.login, SystemExit, lambda e: e.code == "Login fehlgeschlagen")
        p.eq("login: danach kein weiterer Abruf, keine Ausgabe", (portal.wege(), aus.getvalue()), (["signin", "signIn"], ""))
        with p.netz([(MP, "ü ok".encode() + b"\xff")]) as abrufe:
            p.eq("req: Antwort als Text, auch mit kaputten Zeichen", fp.req("ein/weg", {"k": "ä b&c", "leer": ""}), "ü ok�")
        p.eq("req: Adresse relativ zum Portal, Felder als Formular", (abrufe[0]["url"], abrufe[0]["methode"], abrufe[0]["daten"]), (PORTAL + "/ein/weg", "POST", b"k=%C3%A4+b%26c&leer="))

        # Wochenliste samt Folgewochen
        fp.turbo_setzen({"turbo": FOLGE})
        portal = Portal(fp)
        portal.angemeldet = True
        with p.netz([(MP, portal)]):
            erg = fp.collect()
        ohne_bem = [dict(e, bem="") if e["gesperrt"] else e for e in TAGE_1]
        p.eq("collect: laufende Woche und Folgewoche, Schichtfolge vorgezogen", erg[0], ohne_bem + TAGE_2)
        p.eq("collect: Rohzeilen unverändert, keine Störung", ([(e["d"], e["name"]) for e in erg[1]], erg[2:]),
             ([(z["DateString"][6:] + "-" + z["DateString"][3:5] + "-" + z["DateString"][:2], z["ActivityDescription"]) for z in WOCHE_1 + WOCHE_2], (False, False)))
        p.eq("collect: Seitenangaben und Datumsparameter der Reihe nach", (portal.gefragt[0], [{k: v for k, v in f.items() if k in ("date", "startDate", "Date")} for _, f in portal.gefragt]), (
            (fp.READ, {"sort": "", "page": "1", "pageSize": "500", "group": "", "filter": ""}),
            [{}, {"date": "17.03.2031"}, {"startDate": "17.03.2031"}, {"date": "24.03.2031"}, {"startDate": "24.03.2031"}, {"Date": "24.03.2031"}]))
        # gesperrte Tage: Die Wochenliste nennt nur zwei Dienste des Blocks, der Rest ist vermutet – die Rohzeilen bleiben, wie sie waren
        block = [zeile("2031-03-12", "frei"), *(zeile(f"2031-03-{13 + i}", f"{4001 + i} Probe", z[0], z[1], bem=z[2]) if i < 2 else zeile(f"2031-03-{13 + i}", "S-0", status="Gesperrt") for i, z in enumerate(MUSTER_F)),
                 zeile("2031-03-17", "frei")]
        plan = {"4001": [{"d": "", "von": a, "bis": b, "bem": c} for a, b, c in MUSTER_F]}
        gemerkt, ergebnisse = [{}, {"4001": "kaputt"}], []
        for muster in gemerkt:
            portal = Portal(fp)
            portal.angemeldet, portal.wochen = True, {"": block}
            with p.netz([(MP, portal)]):
                ergebnisse.append(fp.collect(muster=muster, plan=plan))
        vermutet = lambda z, bem: {"vm": {"von": z[0], "bis": z[1], "bem": bem}}
        p.eq("collect: gesperrte Tage mit Vermutung, in der Schichtfolge vorgezogen", ergebnisse[0][0], [
            eintrag("2031-03-12", "frei"), eintrag("2031-03-13", "4001 Probe", "04:04", "11:12", bem="Halle-02", turbo=1), eintrag("2031-03-13", "4002 Probe", "22:22", "05:05", ueber=True, bem="Halle-03", turbo=2),
            eintrag("2031-03-14", "S-0", gesperrt=True, turbo=3, **vermutet(MUSTER_F[2], "Halle-01")), eintrag("2031-03-15", "S-0", gesperrt=True, turbo=4, **vermutet(MUSTER_F[3], "Tor")),
            eintrag("2031-03-16", "S-0", gesperrt=True, turbo=5, vm={"frei": True}), eintrag("2031-03-17", "frei")])
        p.eq("collect: Rohzeilen ohne Vermutung, gelernt wird nur aus offenen Diensten", ([(e["d"][8:], sorted(set(e) - set(TAG_12))) for e in ergebnisse[0][1]], gemerkt[0]),
             ([(str(t), []) for t in range(12, 18)], {"4001": [{"d": f"2031-03-{13 + i}", "von": z[0], "bis": z[1], "bem": z[2]} if i < 2 else None for i, z in enumerate(MUSTER_F)]}))
        p.eq("collect: Gemerktes unbrauchbar – die Dienste kommen trotzdem, nur ohne Vermutung; gelernt wird von vorn", (
            [(e["d"][8:], e["name"], e["von"], "vm" in e and "frei" not in e["vm"]) for e in ergebnisse[1][0]], gemerkt[1]),
             ([("12", "frei", None, False), ("13", "4001 Probe", "04:04", False), ("13", "4002 Probe", "22:22", False), ("14", "S-0", None, False), ("15", "S-0", None, False), ("16", "S-0", None, False), ("17", "frei", None, False)], {}))
        fp.turbo_setzen(None)
        portal = Portal(fp)
        portal.angemeldet, portal.datumsfeld, portal.wochen = True, "Date", {"": WOCHE_1[:1]}
        for i in range(8):   # mehr Wochen, als geholt werden
            t = date(2031, 3, 13) + timedelta(days=7 * i)
            portal.wochen[t.strftime("%d.%m.%Y")] = [zeile((t + timedelta(days=k)).isoformat(), "D-7", "01:11", "03:33") for k in range(7)]
        with p.netz([(MP, portal)]):
            erg = fp.collect()
        p.eq("collect: höchstens fünf Folgewochen", (len(erg[0]), erg[0][-1]["d"], len(portal.gefragt)), (36, "2031-04-16", 16))
        Uhr.t = T0 + 2 * 86400
        portal = Portal(fp)
        portal.angemeldet = True
        frueher = [eintrag("2031-03-10", "D-7", "01:11", "03:33"), eintrag("2031-03-11", "D-7", "02:22", "04:44")]
        with p.netz([(MP, portal)]):
            erg = fp.collect(frueher + [dict(TAG_12, bem="alt")])
        p.eq("collect: angezeigt wird ab gestern, gemerkt wird auch Älteres; Neues ersetzt den gemerkten Tag",
             ([e["d"] for e in erg[0][:2]], [(e["d"], e["bem"]) for e in erg[1][:3]]), (["2031-03-13", "2031-03-14"], [("2031-03-10", ""), ("2031-03-11", ""), ("2031-03-12", "")]))
        Uhr.t = T0
        portal = Portal(fp)
        portal.angemeldet, portal.anders["folge"] = True, urllib.error.URLError("nachgestellt")
        spaeter = [eintrag("2031-03-11", "D-7", "02:22", "04:44"), eintrag("2031-03-16", "alt"), eintrag("2031-03-18", "S-0", gesperrt=True, bem="Probe eins", bemAlt="x", bemSeit=5),
                   eintrag("2031-03-19", "D-7", "03:03", "05:25", bem="Hinweis", bemAlt="y", bemSeit=6)]
        gesehen = []
        with p.netz([(MP, portal)]):
            erg = fp.collect(spaeter, lambda items: gesehen.extend(e["d"] for e in items))
        p.eq("collect: Folgewoche nicht abrufbar – spätere Tage bleiben auf dem letzten Stand, ohne Änderungsmarken", (erg[0][0], erg[0][6:], erg[2:]), (
            spaeter[0], [eintrag("2031-03-18", "S-0", gesperrt=True), eintrag("2031-03-19", "D-7", "03:03", "05:25", bem="Hinweis")], (True, True)))
        p.eq("collect: Bemerkungen werden vor dem Vorziehen nachgetragen, für alle Zeilen ab heute", gesehen, [f"2031-03-{t}" for t in (12, 13, 14, 15, 16, 18, 19)])
        with p.netz([(MP, portal)]):
            p.eq("collect: Störung ohne gemerkte spätere Tage", fp.collect()[2:], (False, True))
        portal.wochen[""] = []
        with p.netz([(MP, portal)]):
            p.eq("collect: leere Liste", fp.collect(spaeter), ([], [], False, False))
        with p.netz([(MP, {"Daten": WOCHE_1})]):
            p.eq("read_items: ohne das Feld Data nichts", fp.read_items(), [])

        # Druckansicht als PDF
        portal = Portal(fp)
        portal.angemeldet = True
        with p.netz([(MP, portal)]):
            zeilen = fp.druck_zeilen()
        p.eq("druck_zeilen: Adresse des Berichts aus der Seite, Text aus dem PDF", (portal.wege(), fp.druck_lesen(zeilen)), (
            [fp.DRUCK, PDF_WEG], ({"2031-03-14": "Probe eins"}, {f"2031-03-{t}" for t in range(12, 17)})))
        tabelle = Portal(fp)
        tabelle.angemeldet, tabelle.druck = True, list(DRUCK_TABELLE)
        with p.netz([(MP, tabelle)]):
            zeilen = fp.druck_zeilen()
        p.eq("druck_zeilen: Bericht als Tabelle (Zellen einzeln, Bemerkung umbrochen) – gleiches Ergebnis", fp.druck_lesen(zeilen),
             ({"2031-03-14": "Probe eins"}, {f"2031-03-{t}" for t in range(12, 17)}))
        for name, weg, antwort, text in (("Seite ohne Adresse des Berichts", fp.DRUCK, "<html>neu</html>", "Adresse des Berichts fehlt"),
                                         ("Bericht ist kein PDF", PDF_WEG, SEITE_ANMELDUNG, "Bericht ist kein PDF")):
            portal.anders = {weg: antwort}
            with p.netz([(MP, portal)]):
                p.wirft("druck_zeilen: " + name, fp.druck_zeilen, RuntimeError, lambda e: str(e) == text)

        # Stundenkonto
        portal = Portal(fp)
        portal.angemeldet = True
        with p.netz([(MP, portal)]):
            p.eq("konto_lesen: laufender Zeitraum, Z1–Z3 und Nachtstunden", fp.konto_lesen(), {"stand": stempel(T0), **KONTO_SOLL})
        p.eq("konto_lesen: Seite, Zeiträume, Positionen des laufenden Zeitraums", portal.gefragt, [
            (fp.KONTO, {}), (KONTO_LISTE, {}), (KONTO_POS, {"sort": "", "page": "1", "pageSize": "500", "group": "", "filter": "", fp.KONTO_PARAM: "zr-b"})])
        Uhr.t = sek(2031, 3, 31, 21, 59, 59)
        with p.netz([(MP, portal)]):
            vorher = fp.konto_lesen().get("zeitraum")
            Uhr.t += 1      # Mitternacht in München (Sommerzeit): der nächste Zeitraum beginnt
            p.eq("konto_lesen: Wechsel des Zeitraums um Mitternacht Ortszeit", (vorher, fp.konto_lesen().get("zeitraum")), ("Zeitraum B", "Zeitraum C"))
        Uhr.t = T0
        anders = (("nicht angemeldet", {fp.KONTO: SEITE_ANMELDUNG}, None), ("Datenquellen nicht gefunden", {fp.KONTO: "<html>neu</html>"}, None),
                  ("keine Zeiträume", {KONTO_LISTE: []}, None), ("keine Zeiträume", {KONTO_LISTE: {"Data": []}}, None),
                  ("laufender Zeitraum nicht erkennbar", {}, ZEITRAEUME[:1] + [{"KeyInfo": "", "Begin": netz_tag("2031-03-01")}, {"KeyInfo": "x", "Begin": "offen"}, "x"]),
                  ("keine Positionen", {KONTO_POS: {"Data": []}}, None), ("keine Positionen", {KONTO_POS: []}, None),
                  ("Z1–Z3 und Nachtstunden nicht gefunden", {KONTO_POS: {"Data": [{"Position": 1, "Name": "anderes", "Value": "1:00"}]}}, None))
        fehler = []
        for text, antworten, zeitraeume in anders:
            portal.anders, portal.zeitraeume = antworten, zeitraeume or list(ZEITRAEUME)
            with p.netz([(MP, portal)]):
                try:
                    fehler.append(fp.konto_lesen())
                except RuntimeError as e:
                    fehler.append(str(e))
        p.eq("konto_lesen: bei jeder Unstimmigkeit ein Fehler statt falscher Werte", fehler, [a[0] for a in anders])

        # interner Verlauf
        sp = Speicher()
        with p.netz([(MS, sp)]) as abrufe, p.still() as aus:
            p.eq("verlauf_lesen: noch nichts da", fp.verlauf_lesen(), {})
            fp.verlauf_schreiben({"t": 5, "roh": [TAG_12]})
            p.eq("verlauf: geschrieben und wieder gelesen", fp.verlauf_lesen(), {"t": 5, "roh": [TAG_12]})
            p.eq("verlauf: nur mit dem internen Geheimnis lesbar, feste Größe", (sp.b["verlauf"]["zugang"], sp.lies("verlauf", INTERN), len(base64.b64decode(sp.b["verlauf"]["inhalt"]["ct"]))),
                 ({"a": zugang_soll(INTERN, "verlauf", RUNDEN)[1]}, {"t": 5, "roh": [TAG_12]}, 16384 + 16))
            still = aus.getvalue()
            sp.b["verlauf"]["inhalt"] = fp.encrypt({"t": 6}, "anderes-geheimnis-aus-einem-frueheren-lauf", 16384)
            p.eq("verlauf_lesen: unlesbar heißt leer", fp.verlauf_lesen(), {})
        p.eq("verlauf: Meldung nur mit der Fehlerart; Abrufe nur zum Speicher", (still, aus.getvalue(), fremde(abrufe)), ("", "Verlauf nicht lesbar: InvalidTag\n", []))
        with p.umgebung(DATEN_INTERN=None), p.netz([]) as abrufe:
            fp.verlauf_schreiben({"t": 7})
            p.eq("verlauf: ohne internes Geheimnis weder lesen noch schreiben", (fp.verlauf_lesen(), abrufe), ({}, []))


# ---------- fetch_privat.py: ganze Läufe
def privat_ablauf(p, m):
    fp = m.fp
    with welt(p, m, ORT_HALTE=json.dumps(HALTE), REGELN=json.dumps(REGELN)):
        neu = lambda: (Speicher(), Portal(fp))
        tage = TAGE_1 + TAGE_2

        # erster Lauf: anmelden, lesen, verschlüsselt ablegen
        sp, portal = neu()
        r = dienste(p, m, sp, portal, T0)
        p.eq("Lauf: eine neutrale Zeile, grün", (r.aus, r.ende), (GRUEN, None))
        p.eq("Lauf: Wege beim Portal", r.portal, ["signin", "signIn", "schedules/duty/week", fp.READ, fp.READ, fp.READ, fp.READ, fp.READ, fp.READ, fp.DRUCK, PDF_WEG,
                                                 fp.KONTO, KONTO_LISTE, KONTO_POS])
        p.eq("Lauf: Ablage mit der PIN lesbar – Dienste, Bemerkungen, Stundenkonto, Haltestellen, Regeln", sp.lies("privat", PIN), ablage_soll(T0, tage))
        p.eq("Lauf: lesen darf nur, wer die PIN kennt; der Verlauf gehört dem Abgleich", {n: b["zugang"] for n, b in sp.b.items()},
             {"privat": {"p": zugang_soll(PIN, "privat", RUNDEN)[1]}, "verlauf": {"a": zugang_soll(INTERN, "verlauf", RUNDEN)[1]}})
        p.wirft("Lauf: mit anderer PIN nicht lesbar", lambda: sp.lies("privat", PIN_NEU), InvalidTag)
        v = sp.lies("verlauf", INTERN)
        p.eq("Lauf: Verlauf merkt Zeitpunkt, Zähler, letzten Stand und Ausgang", {k: v.get(k) for k in ("t", "druck_fehl", "druck_t", "luecke_n", "konto_fehl", "weit", "letzte", "ausgang", "bem")},
             {"t": T0, "druck_fehl": 0, "druck_t": T0, "luecke_n": 0, "konto_fehl": 0, "weit": 8, "letzte": ablage_soll(T0, tage), "ausgang": {"zeilen": ["Dienste: erledigt"], "exit": ""},
              "bem": {"2031-03-14": {"t": "Probe eins"}, "2031-03-15|a": {"t": "Vertretung Kim"}}})
        p.eq("Lauf: Verlauf merkt die Rohzeilen (nicht vorgezogen)", [(e["d"], e["name"], e.get("turbo")) for e in v["roh"]][-4:],
             [("2031-03-17", "T-1", None), ("2031-03-18", "T-2", None), ("2031-03-19", "T-3", None), ("2031-03-20", "T-4", None)])
        sauber(p, "Lauf", r)

        # zwischen zwei Abrufzeiten: keine Anmeldung, nach außen dieselbe Zeile
        stand = dict(sp.b["privat"])
        r2 = dienste(p, m, sp, portal, T0 + 9000 - 1)
        p.eq("Abrufzeiten: davor kein Abruf, Ablage unberührt, gleiche Zeile", (r2.aus, r2.ende, r2.portal, sp.b["privat"]), (GRUEN, None, [], stand))
        r3 = dienste(p, m, sp, portal, T0 + 9000 - 1, ORT_HALTE=json.dumps(HALTE_NEU), REGELN="{}")
        p.eq("Abrufzeiten: dazwischen geänderte Haltestellen und Regeln werden gleich nachgezogen – still, ohne Portal", (r3.aus, r3.ende, r3.portal), (GRUEN, None, []))
        nachgezogen = {k: w for k, w in ablage_soll(T0, tage, ort={"halte": HALTE_NEU}).items() if k != "regeln"}
        p.eq("Abrufzeiten: nachgezogene Ablage, Dienste und Stand bleiben", (sp.lies("privat", PIN), sp.lies("verlauf", INTERN)["letzte"], sp.lies("verlauf", INTERN)["t"]), (nachgezogen, nachgezogen, T0))
        stand = dict(sp.b["privat"])
        r4 = dienste(p, m, sp, portal, T0 + 9000 - 1, ORT_HALTE="kein JSON", REGELN="[1]")
        p.eq("Abrufzeiten: unbrauchbare Angaben ändern nichts", (r4.aus, r4.ende, r4.portal, sp.b["privat"]), (GRUEN, None, [], stand))
        r5 = dienste(p, m, sp, portal, T0 + 9000)
        p.eq("Abrufzeiten: mit der nächsten wird wieder abgerufen", (r5.aus, r5.ende, len(r5.portal), sp.lies("privat", PIN)), (GRUEN, None, 14, ablage_soll(T0 + 9000, tage)))
        r6 = dienste(p, m, sp, portal, T0 + 9060, sofort=True)
        p.eq("Abrufzeiten: manueller Start ruft sofort ab", (r6.aus, r6.ende, len(r6.portal), sp.lies("privat", PIN)["stand"]), (GRUEN, None, 14, stempel(T0 + 9060)))
        sauber(p, "Abrufzeiten", r2, r3, r4, r5, r6)

        # nächster Tag: gestern bleibt sichtbar, geänderte Bemerkungen sind markiert
        t1 = T0 + 24 * STUNDE
        portal.wochen[""] = [WOCHE_1[1], WOCHE_1[2], zeile("2031-03-15", "Änd", bem="Vertretung Alex"), WOCHE_1[4]]
        portal.druck = [z.replace("Probe eins", "Probe zwei") for z in DRUCK if "12.03." not in z]
        r = dienste(p, m, sp, portal, t1)
        morgen = [TAG_12, TAGE_1[1], dict(TAGE_1[2], bem="Probe zwei", bemAlt="Probe eins", bemSeit=t1), dict(TAGE_1[3], bem="Vertretung Alex", bemAlt="Vertretung Kim", bemSeit=t1), TAGE_1[4]]
        p.eq("Folgetag: gestern aus dem Verlauf, Änderungen mit altem Text und Zeitpunkt", (r.aus, r.ende, sp.lies("privat", PIN)), (GRUEN, None, ablage_soll(t1, morgen + TAGE_2)))
        r = dienste(p, m, sp, portal, t1 + 24 * STUNDE)
        p.eq("Übernächster Tag: vorgestern fällt aus der Anzeige, die Marken bleiben", sp.lies("privat", PIN)["eintraege"], morgen[1:] + TAGE_2)
        p.eq("Übernächster Tag: im Verlauf bleibt der Tag für die Erkennung der Schichtfolge", sp.lies("verlauf", INTERN)["roh"][0], TAG_12)

        # gesperrte Tage: Gemerkt wird im Verlauf; kommt der Block wieder, steht bei gesperrten Tagen die Vermutung – nach außen dieselbe Zeile
        def block(ab, zu=()):
            tag = lambda n: (date.fromisoformat(ab) + timedelta(days=n)).isoformat()
            return [zeile(tag(-1), "frei"), *(zeile(tag(i), "S-0", status="Gesperrt") if i in zu else zeile(tag(i), f"{4001 + i} Probe", *z[:2], bem=z[2]) for i, z in enumerate(MUSTER_F)), zeile(tag(4), "frei")]
        zeigt = lambda sp: [(e["d"][8:], e["vm"]) for e in sp.lies("privat", PIN)["eintraege"] if "vm" in e]
        alle = [*((str(22 + i), {"von": z[0], "bis": z[1], "bem": z[2]}) for i, z in enumerate(MUSTER_F)), ("26", {"frei": True})]   # Dienst 2–4 vorgezogen
        plan = json.dumps({"4001": ["{}-{} {}".format(*z) for z in MUSTER_F]})
        sp, portal = neu()
        portal.wochen = {"": block("2031-03-13")}
        r = dienste(p, m, sp, portal, T0)
        p.eq("Gesperrte Tage: offene Dienste eines Blocks werden gemerkt, nur im Verlauf", (r.aus, r.ende, zeigt(sp), "muster" in sp.lies("privat", PIN), sp.lies("verlauf", INTERN)["muster"]),
             (GRUEN, None, [], False, {"4001": [{"d": f"2031-03-{13 + i}", "von": z[0], "bis": z[1], "bem": z[2]} for i, z in enumerate(MUSTER_F)]}))
        portal.wochen = {"": block("2031-03-23", {1, 3})}
        r2 = dienste(p, m, sp, portal, T0 + 10 * 24 * STUNDE)
        p.eq("Gesperrte Tage: die Ablage nennt, was dort vermutlich steht", (r2.aus, r2.ende, zeigt(sp)), (GRUEN, None, [alle[1], *alle[3:]]))
        p.eq("Gesperrte Tage: die Vermutung steht nicht in den Rohzeilen", [e["d"] for e in sp.lies("verlauf", INTERN)["roh"] if "vm" in e], [])
        sp, portal = neu()
        portal.wochen = {"": block("2031-03-23", {1, 2, 3})}
        r3 = dienste(p, m, sp, portal, T0 + 10 * 24 * STUNDE)
        ohne = zeigt(sp)
        r4 = dienste(p, m, sp, portal, T0 + 10 * 24 * STUNDE + 60, sofort=True, DIENST_MUSTER=plan)
        r5 = dienste(p, m, sp, portal, T0 + 10 * 24 * STUNDE + 120, sofort=True, DIENST_MUSTER="kein JSON")
        p.eq("Gesperrte Tage: hinterlegte Blöcke (Secret) gelten sofort, werden aber nicht gemerkt; Unbrauchbares zählt nicht", ([(x.aus, x.ende) for x in (r3, r4, r5)], ohne, zeigt(sp), sp.lies("verlauf", INTERN)["muster"]), ([(GRUEN, None)] * 3, alle[4:], alle[4:], {}))
        dienste(p, m, sp, portal, T0 + 10 * 24 * STUNDE + 180, sofort=True, DIENST_MUSTER=plan)
        p.eq("Gesperrte Tage: mit hinterlegten Blöcken", zeigt(sp), alle[1:])
        sauber(p, "Gesperrte Tage", r, r2, r3, r4, r5)
        # neuer Plan hinterlegt: Gemerktes aus dem alten zählt nicht mehr – danach Gelerntes geht wieder vor
        anders = lambda tag_, von: [zeile(tag_, "4001 Probe", von, "11:12", bem=MUSTER_F[0][2])]
        sp, portal = neu()
        portal.wochen = {"": [*block("2031-03-13")[:1], *anders("2031-03-13", "04:18"), *block("2031-03-13")[2:]]}
        dienste(p, m, sp, portal, T0)
        erste, seit, laeufe = [], [], []
        for n, plan_n, mehr in ((0, None, []), (1, plan, []), (2, plan, [*block("2031-04-03")[:1], *anders("2031-04-03", "04:09"), *block("2031-04-03")[2:]])):
            portal.wochen = {"": block("2031-03-27", {0, 1, 2}) + mehr}
            laeufe.append(dienste(p, m, sp, portal, T0 + (10 + n) * 24 * STUNDE, sofort=True, DIENST_MUSTER=plan_n))
            erste.append(next(v["von"] for d, v in zeigt(sp) if d == "27"))
            seit.append((sp.lies("verlauf", INTERN)["plan"] or {}).get("ab"))
        p.eq("Gesperrte Tage: ein neu hinterlegter Plan ersetzt das bis dahin Gelernte, danach Gelerntes geht wieder vor", (erste, seit), (["04:18", "04:04", "04:09"], [None, "2031-03-23", "2031-03-23"]))
        sauber(p, "Gesperrte Tage, neuer Plan", *laeufe)

        # PIN geändert: sofort neu ablegen, alte PIN gilt nicht mehr
        sp, portal = neu()
        dienste(p, m, sp, portal, T0)
        r = dienste(p, m, sp, portal, T0 + 60, DIENSTE_PIN=PIN_STARK)
        ohne_hinweis = {k: w for k, w in ablage_soll(T0 + 60, tage).items() if k != "pinSchwach"}
        p.eq("PIN-Wechsel: sofort neu abgerufen und mit der neuen PIN abgelegt (starke PIN: kein Hinweis)", (r.aus, r.ende, len(r.portal), sp.lies("privat", PIN_STARK)), (GRUEN, None, 14, ohne_hinweis))
        p.eq("PIN-Wechsel: nur noch der neue Zugang", sp.b["privat"]["zugang"], {"p": zugang_soll(PIN_STARK, "privat", RUNDEN)[1]})
        p.wirft("PIN-Wechsel: alte PIN entschlüsselt nichts mehr", lambda: sp.lies("privat", PIN), InvalidTag)
        sauber(p, "PIN-Wechsel", r)
        nacht = T0 + 13 * STUNDE     # 22 Uhr
        r = dienste(p, m, sp, portal, nacht, DIENSTE_PIN=PIN_NEU)
        r2 = dienste(p, m, sp, portal, nacht + 9 * STUNDE - 1, DIENSTE_PIN=PIN_NEU)
        p.eq("PIN-Wechsel in der Nacht: bis 7 Uhr keine Anmeldung beim Portal, gleiche Zeile", [(x.aus, x.ende, x.portal) for x in (r, r2)] + [sp.lies("privat", PIN_STARK)["stand"]], [(GRUEN, None, [])] * 2 + [stempel(T0 + 60)])
        r3 = dienste(p, m, sp, portal, nacht + 9 * STUNDE, DIENSTE_PIN=PIN_NEU)
        p.eq("PIN-Wechsel in der Nacht: ab 7 Uhr gleich, noch vor der ersten Abrufzeit", (r3.aus, r3.ende, len(r3.portal), sp.lies("privat", PIN_NEU)["stand"]), (GRUEN, None, 14, stempel(nacht + 9 * STUNDE)))
        r4 = dienste(p, m, sp, portal, nacht + 9 * STUNDE + 60, DIENSTE_PIN=PIN_STARK, DIENSTPLAN_PASS="falsch-9")
        r5 = dienste(p, m, sp, portal, nacht + 9 * STUNDE + 120, DIENSTE_PIN=PIN_STARK)
        r6 = dienste(p, m, sp, portal, nacht + 9 * STUNDE + 1800, DIENSTE_PIN=PIN_STARK)
        p.eq("PIN-Wechsel und Abruf gescheitert: neuer Versuch erst zur nächsten Abrufzeit", [(x.ende, len(x.portal)) for x in (r4, r5, r6)], [(rot("Login fehlgeschlagen"), 2), (None, 0), (None, 14)])
        sauber(p, "PIN-Wechsel in der Nacht", r, r2, r3, r4, r5, r6)
        sp, portal = neu()
        dienste(p, m, sp, portal, T0, DIENSTE_PIN=PIN_STARK)

        # ohne Secrets für Haltestellen und Regeln bleibt der abgelegte Stand
        r = dienste(p, m, sp, portal, T0 + 9060, DIENSTE_PIN=PIN_STARK, ORT_HALTE=None, REGELN=None)
        p.eq("ohne ORT_HALTE und REGELN: der zuletzt abgelegte Stand bleibt, die Schichtfolge gilt weiter", sp.lies("privat", PIN_STARK),
             {k: w for k, w in ablage_soll(T0 + 9060, tage).items() if k != "pinSchwach"})
        r = dienste(p, m, sp, portal, T0 + 18060, DIENSTE_PIN=PIN_STARK, ORT_HALTE="[]", REGELN="{}")
        p.eq("[] und {} entfernen Haltestellen und Regeln – ohne Regeln keine Schichtfolge", sp.lies("privat", PIN_STARK),
             {"stand": stempel(T0 + 18060), "bemStand": stempel(T0 + 18060), "konto": {"stand": stempel(T0 + 18060), **KONTO_SOLL},
              "eintraege": TAGE_1 + [{k: w for k, w in e.items() if k != "turbo"} for e in (dict(TAGE_2[0]), dict(TAGE_2[1], d="2031-03-18"), dict(TAGE_2[2], d="2031-03-19"), dict(TAGE_2[3], d="2031-03-20"))]})

        # Anmeldung abgelehnt: sauberer Abbruch, neuer Versuch erst zur nächsten Abrufzeit, der alte Stand bleibt
        sp, portal = neu()
        text = rot("Login fehlgeschlagen")
        r = dienste(p, m, sp, portal, T0, DIENSTPLAN_PASS="falsch-9")
        p.eq("falsches Passwort: roter Lauf mit neutraler Meldung, nichts abgelegt", (r.aus, r.ende, r.portal, sorted(sp.b)), ("", text, ["signin", "signIn"], ["verlauf"]))
        p.eq("falsches Passwort: Verlauf merkt Zeitpunkt und Ausgang", sp.lies("verlauf", INTERN), {"fehler_t": T0, "ausgang": {"zeilen": [], "exit": text, "fehler": True}})
        r2 = dienste(p, m, sp, portal, T0 + 9000 - 1)
        p.eq("nach einem Fehler: bis zur nächsten Abrufzeit kein neuer Versuch, die übliche Zeile", (r2.aus, r2.ende, r2.portal), (GRUEN, None, []))
        r3 = dienste(p, m, sp, portal, T0 + 9000, DIENSTPLAN_PASS="falsch-9")
        r4 = dienste(p, m, sp, portal, T0 + 9060)
        p.eq("nach einem Fehler: je Abrufzeit ein Versuch", [(x.aus, x.ende, x.portal) for x in (r3, r4)], [("", text, ["signin", "signIn"]), (GRUEN, None, [])])
        r5 = dienste(p, m, sp, portal, T0 + 9120, sofort=True, DIENSTPLAN_PASS="falsch-9")
        p.eq("nach einem Fehler: manueller Start versucht es sofort", (r5.aus, r5.ende, r5.portal), ("", text, ["signin", "signIn"]))
        r6 = dienste(p, m, sp, portal, T0 + 18000)
        v = sp.lies("verlauf", INTERN)
        p.eq("nächste Abrufzeit: neuer Versuch, Fehler vergessen", (r6.aus, r6.ende, len(r6.portal), "fehler_t" in v, v["ausgang"]["exit"]), (GRUEN, None, 14, False, ""))
        stand = dict(sp.b["privat"])
        r7 = dienste(p, m, sp, portal, T0 + 27000, DIENSTPLAN_PASS="falsch-9")
        p.eq("falsches Passwort später: der bisherige Stand bleibt", (r7.aus, r7.ende, sp.b["privat"]), ("", text, stand))
        sauber(p, "falsches Passwort", r, r2, r3, r4, r5, r6, r7)

        # veränderte Seiten, abgelaufene Sitzung, Störungen: rot mit grober Klasse, nichts wird überschrieben
        faelle = (("Wochenliste zeigt die Anmeldeseite (Sitzung abgelaufen)", fp.READ, SEITE_ANMELDUNG, "Antwort unerwartet"),
                  ("Wochenliste leer", fp.READ, {"Data": []}, "Antwort unerwartet"), ("Wochenliste mit anderem Aufbau", fp.READ, {"Daten": WOCHE_1}, "Antwort unerwartet"),
                  ("Wochenliste ohne lesbares Datum", fp.READ, {"Data": [{"ActivityDescription": "D-7"}]}, "Antwort unerwartet"),
                  ("Portal nicht erreichbar", "signin", urllib.error.URLError(PORTAL), "Netz"), ("Portal antwortet nicht", "signin", TimeoutError(), "Netz"),
                  ("Portal gestört", "signIn", (503, "<html>Wartung</html>"), "Netz"), ("Anmeldeseite ohne Formular, Wochenseite fehlt", "schedules/duty/week", (404, "<html>"), "Netz"))
        erg, laeufe = {}, []
        for name, weg, antwort, grund in faelle:
            sp, portal = neu()
            portal.anders[weg] = antwort
            r = dienste(p, m, sp, portal, T0)
            laeufe.append(r)
            erg[name] = (r.aus, r.ende, sorted(sp.b), sp.lies("verlauf", INTERN).get("fehler_t"))
        p.eq("Störungen beim Portal: rot, neutral, nichts abgelegt, Fehler gemerkt", erg, {name: ("", rot(grund), ["verlauf"], T0) for name, _, _, grund in faelle})
        sauber(p, "Störungen beim Portal", *laeufe)
        sp, portal = neu()
        portal.anders[fp.KONTO] = SEITE_ANMELDUNG
        r = dienste(p, m, sp, portal, T0)
        ab, v = sp.lies("privat", PIN), sp.lies("verlauf", INTERN)
        p.eq("Stundenkonto nicht lesbar: Dienste trotzdem abgelegt, still", (r.aus, r.ende, "konto" in ab, ab["eintraege"], v["konto_fehl"], v["konto"]), (GRUEN, None, False, tage, 1, None))
        for name, weg, antwort in (("Seite der Druckansicht verändert", fp.DRUCK, "<html>neu</html>"), ("Bericht ist kein PDF", PDF_WEG, SEITE_ANMELDUNG), ("Bericht ohne Tageszeilen", PDF_WEG, pdf_aus(["leer"]))):
            sp, portal = neu()
            portal.anders[weg] = antwort
            r = dienste(p, m, sp, portal, T0)
            ab, v = sp.lies("privat", PIN), sp.lies("verlauf", INTERN)
            p.eq(f"{name}: Dienste abgelegt, Bemerkungen fehlen, eine neutrale Zeile mehr", (r.aus, r.ende, "bemStand" in ab, ab["eintraege"][2]["bem"], v["druck_fehl"], v["ausgang"]),
                 (DRUCK_FEHLT + GRUEN, None, False, "", 1, {"zeilen": [DRUCK_FEHLT.strip(), "Dienste: erledigt"], "exit": ""}))
            sauber(p, name, r)
        sp, portal = neu()
        sp.anders["blob"] = (500, {"error": "nachgestellt"})
        SCHLAF.clear()
        r = dienste(p, m, sp, portal, T0)
        p.eq("Speicher gestört: rot und neutral, das Portal wird gar nicht erst gefragt", (r.aus, r.ende, r.portal, SCHLAF), ("", rot("Antwort unerwartet"), [], [3, 6]))
        sp, portal = neu()
        sp.anders["pause"] = urllib.error.URLError(SPEICHER)
        r2 = dienste(p, m, sp, portal, T0)
        p.eq("Speicher nicht erreichbar: rot und neutral", (r2.aus, r2.ende, r2.portal), ("", rot("Antwort unerwartet"), []))
        sp, portal = neu()
        sp.zu = True
        r3 = dienste(p, m, sp, portal, T0)
        p.eq("Speicher lehnt das Schreiben ab: rot und neutral", (r3.aus, r3.ende, sorted(sp.b)), (GRUEN.replace(GRUEN, ""), rot("Antwort unerwartet"), []))
        sauber(p, "Störungen beim Speicher", r, r2, r3)

        # dauerhafte Teil-Ausfälle: zweimal still, dann rot mit Hinweis (Dienste sind trotzdem gespeichert)
        sp, portal = neu()
        portal.anders[fp.DRUCK] = "<html>neu</html>"
        hinweis = aber("Druckansicht mehrfach in Folge nicht lesbar – Bemerkungen gesperrter Tage können veraltet sein")
        laeufe = [dienste(p, m, sp, portal, T0 + i * 9000) for i in range(3)]
        p.eq("Druckansicht dreimal in Folge nicht lesbar: beim dritten Mal rot", [(r.aus, r.ende) for r in laeufe], [(DRUCK_FEHLT + GRUEN, None)] * 2 + [(DRUCK_FEHLT + GRUEN, hinweis)])
        p.eq("Druckansicht: Dienste auch im roten Lauf gespeichert", (sp.lies("privat", PIN)["stand"], sp.lies("verlauf", INTERN)["druck_fehl"]), (stempel(T0 + 18000), 3))
        del portal.anders[fp.DRUCK]
        r = dienste(p, m, sp, portal, T0 + 27000)
        p.eq("Druckansicht wieder lesbar: grün, Zähler zurück", (r.aus, r.ende, sp.lies("verlauf", INTERN)["druck_fehl"], sp.lies("privat", PIN)["bemStand"]), (GRUEN, None, 0, stempel(T0 + 27000)))
        sauber(p, "Druckansicht", r, *laeufe)
        sp, portal = neu()
        dienste(p, m, sp, portal, T0)
        portal.anders[fp.KONTO] = "<html>neu</html>"
        laeufe = [dienste(p, m, sp, portal, T0 + i * 9000) for i in (1, 2, 3)]
        p.eq("Stundenkonto dreimal in Folge nicht lesbar: beim dritten Mal rot, gezeigt wird der letzte Stand",
             ([(r.aus, r.ende) for r in laeufe], sp.lies("privat", PIN)["konto"], sp.lies("privat", PIN)["stand"]),
             ([(GRUEN, None)] * 2 + [(GRUEN, aber("Stundenkonto mehrfach in Folge nicht lesbar – es zeigt den letzten Stand"))], {"stand": stempel(T0), **KONTO_SOLL}, stempel(T0 + 27000)))
        sp, portal = neu()
        dienste(p, m, sp, portal, T0)
        portal.anders["folge"] = urllib.error.URLError("nachgestellt")
        luecke = "Folgewochen mehrfach nicht abrufbar – spätere Tage zeigen den letzten bekannten Stand"
        laeufe = [dienste(p, m, sp, portal, T0 + i * 9000) for i in (1, 2)]
        v = sp.lies("verlauf", INTERN)
        p.eq("Folgewochen nicht abrufbar: einmal still, dann rot; spätere Tage bleiben stehen", ([(r.aus, r.ende) for r in laeufe], sp.lies("privat", PIN)["eintraege"], v["luecke_n"], v["weit"]),
             ([(GRUEN, None), (GRUEN, aber(luecke))], tage, 2, 8))
        del portal.anders["folge"]
        r = dienste(p, m, sp, portal, T0 + 27000)
        p.eq("Folgewochen wieder da: grün", (r.aus, r.ende, sp.lies("verlauf", INTERN)["luecke_n"]), (GRUEN, None, 0))
        sauber(p, "Folgewochen", r, *laeufe)
        erg = []
        for weit in (11, 10):   # Plan reichte zuletzt so viele Tage voraus; jetzt (Störung, nichts Altes mehr da) nur noch 4
            sp, portal = neu()
            portal.anders.update({"folge": TimeoutError(), fp.KONTO: "<html>neu</html>"})
            sp.merke(fp, {"weit": weit, "luecke_n": 1, "konto_fehl": 2})
            r = dienste(p, m, sp, portal, T0)
            erg.append((r.aus, r.ende, sp.lies("verlauf", INTERN)["weit"], sp.lies("verlauf", INTERN)["luecke_n"]))
        konto = "Stundenkonto mehrfach in Folge nicht lesbar – es zeigt den letzten Stand"
        p.eq("anhaltende Störung ohne alte Tage: zählt als Lücke, wenn der Plan eine Woche kürzer reicht; Hinweise zusammen in einer Zeile", erg,
             [(GRUEN, aber(luecke, konto), 11, 2), (GRUEN, aber(konto), 10, 0)])


# ---------- fetch_privat.py: Pause des Abrufs (von der Seite gesetzt)
def privat_pause(p, m):
    fp = m.fp
    with welt(p, m, ORT_HALTE=json.dumps(HALTE), REGELN=json.dumps(REGELN)):
        tage, pause = TAGE_1 + TAGE_2, {"seit": 5, "bis": None}
        # gleiche Dauer in allen Zweigen (öffentliches Protokoll): echter Abruf, nicht fällig, pausiert, pausiert und fällig,
        # gescheitert – erst ein zufälliger Versatz, am Ende ein Auffüllen auf eine Dauer im Band (die Uhr der Laufzeit steht hier still)
        def dauer(sp, portal, uhr, **k):
            SCHLAF.clear()
            with p.setze(time, "monotonic", lambda: 500.0):
                r = dienste(p, m, sp, portal, uhr, **{"GITHUB_ACTIONS": "true", "RUHIG_WARTEN": None, **k})
            return [fp.RUHIG_BAND[0] <= s <= fp.RUHIG_BAND[1] if i == len(SCHLAF) - 1 else 0 <= s <= fp.RUHIG_VERSATZ for i, s in enumerate(SCHLAF)], r
        sp, portal = Speicher(), Portal(fp)
        zweige = [dauer(sp, portal, T0)[0], dauer(sp, portal, T0 + 60)[0]]
        sp.pause = pause
        zweige += [dauer(sp, portal, T0 + 120)[0], dauer(sp, portal, T0 + 9000)[0]]
        sp.pause = None
        sp2, portal2 = Speicher(), Portal(fp)
        z, r = dauer(sp2, portal2, T0, DIENSTPLAN_PASS="falsch-erfunden")
        zweige.append(z)
        p.eq("gleiche Dauer: echt, nicht fällig, pausiert, pausiert und fällig, gescheitert – je ein Versatz und ein Auffüllen im Band", (zweige, r.ende is not None), ([[True, True]] * 5, True))
        p.eq("Start von Hand: ohne Versatz, nur auffüllen; außerhalb von GitHub oder mit RUHIG_WARTEN=0 gar nicht warten",
             [dauer(sp, portal, T0 + 9060, **k)[0] for k in (dict(sofort=True), dict(GITHUB_ACTIONS=None), dict(RUHIG_WARTEN="0"))], [[True], [], []])
        versatz = []
        for i in range(40):
            dauer(sp, portal, T0 + 9120 + i)
            versatz.append(SCHLAF[0])
        p.eq("Versatz: bis zu 5 min, jedes Mal anders", (fp.RUHIG_VERSATZ, len(set(versatz)), max(versatz) - min(versatz) > 120), (300, 40, True))
        sp, portal = Speicher(), Portal(fp)
        dienste(p, m, sp, portal, T0)
        ohne = dienste(p, m, sp, portal, T0 + 60)
        sp.pause = pause
        stand, wege = dict(sp.b["privat"]), len(portal.gefragt)
        r = dienste(p, m, sp, portal, T0 + 60)
        p.eq("Pause: zwischen den Abrufzeiten wie ohne Pause", (r.aus, r.ende), (ohne.aus, ohne.ende))
        r2 = dienste(p, m, sp, portal, T0 + 9000)
        v = sp.lies("verlauf", INTERN)
        p.eq("Pause: zur Abrufzeit dieselbe Zeile wie nach einem Abruf, eigener Zeitpunkt, echter Stand unberührt", (r2.aus, r2.ende, v["pause_t"], v["t"], sp.b["privat"]), (GRUEN, None, T0 + 9000, T0, stand))
        r3 = dienste(p, m, sp, portal, T0 + 9060, sofort=True)
        p.eq("Pause: gilt auch für den manuellen Start", (r3.aus, r3.ende, sp.lies("verlauf", INTERN)["pause_t"]), (GRUEN, None, T0 + 9060))
        r4 = dienste(p, m, sp, portal, T0 + 9120, ORT_HALTE=json.dumps(HALTE_NEU))
        p.eq("Pause: geänderte Haltestellen werden trotzdem abgelegt", (r4.aus, r4.ende, sp.lies("privat", PIN)), (GRUEN, None, ablage_soll(T0, tage, ort={"halte": HALTE_NEU})))
        r5 = dienste(p, m, sp, portal, T0 + 9180, DIENSTE_PIN=PIN_STARK)
        ohne_hinweis = {k: w for k, w in ablage_soll(T0, tage).items() if k != "pinSchwach"}
        p.eq("Pause mit PIN-Wechsel: letzter Stand mit der neuen PIN neu abgelegt", (r5.aus, r5.ende, sp.lies("privat", PIN_STARK), sp.b["privat"]["zugang"], sp.lies("verlauf", INTERN)["letzte"]),
             (GRUEN, None, ohne_hinweis, {"p": zugang_soll(PIN_STARK, "privat", RUNDEN)[1]}, ohne_hinweis))
        p.wirft("Pause mit PIN-Wechsel: alte PIN entschlüsselt nichts mehr", lambda: sp.lies("privat", PIN), InvalidTag)
        r6 = dienste(p, m, sp, portal, T0 + 9240, DIENSTE_PIN=PIN_NEU)
        p.eq("Pause mit PIN-Wechsel: schwache PIN bekommt den Hinweis", sp.lies("privat", PIN_NEU), ablage_soll(T0, tage))
        p.eq("Pause: in keinem der Läufe eine Anmeldung beim Portal", len(portal.gefragt), wege)
        sp.pause = None
        r7 = dienste(p, m, sp, portal, T0 + 9300, DIENSTE_PIN=PIN_NEU)
        p.eq("Pause beendet: im grünen Normalfall gleich wieder abrufen (seit dem letzten echten Abruf war eine Abrufzeit)", (r7.aus, r7.ende, len(r7.portal), sp.lies("privat", PIN_NEU)["stand"]), (GRUEN, None, 14, stempel(T0 + 9300)))
        sauber(p, "Pause", r, r2, r3, r4, r5, r6, r7)

        # Pause ohne gemerkten Stand: die PIN wird nicht umgestellt
        sp, portal = Speicher(), Portal(fp)
        dienste(p, m, sp, portal, T0)
        sp.pause, stand = pause, dict(sp.b["privat"])
        sp.merke(fp, {"t": T0})
        r = dienste(p, m, sp, portal, T0 + 60, DIENSTE_PIN=PIN_NEU)
        p.eq("Pause mit PIN-Wechsel ohne gemerkten Stand: Ablage bleibt bei der alten PIN", (r.aus, r.ende, sp.b["privat"], portal.wege()[14:]), (GRUEN, None, stand, []))

        # Pause nach dauerhaft roten Läufen: das Protokoll sieht aus wie zuvor
        sp, portal = Speicher(), Portal(fp)
        portal.anders[fp.DRUCK] = "<html>neu</html>"
        echt = [dienste(p, m, sp, portal, T0 + i * 9000) for i in range(3)][-1]
        sp.pause, wege = pause, len(portal.gefragt)
        r = dienste(p, m, sp, portal, T0 + 18060)
        p.eq("Pause nach rotem Lauf: zwischen den Abrufzeiten die übliche Zeile", (r.aus, r.ende), (GRUEN, None))
        r2 = dienste(p, m, sp, portal, T0 + 27000)
        p.eq("Pause nach rotem Lauf: Zeilen und Ausgang des letzten echten Laufs", (r2.aus, r2.ende, len(portal.gefragt) - wege), (echt.aus, echt.ende, 0))
        v = sp.lies("verlauf", INTERN)
        p.eq("Pause nach rotem Lauf: Zähler bleiben, kein Fehler-Takt", (v["druck_fehl"], v["pause_t"], "pause_fehler_t" in v), (3, T0 + 27000, False))
        sp.pause = None
        r3 = dienste(p, m, sp, portal, T0 + 27060)
        p.eq("Pause nach rotem Lauf beendet: die nachgebildeten Läufe zählen als Versuch", (r3.aus, r3.ende, len(portal.gefragt) - wege), (GRUEN, None, 0))
        sauber(p, "Pause nach rotem Lauf", r, r2, r3)

        # Pause nach gescheitertem Abruf: zu den Abrufzeiten rot wie beim echten Fehler
        sp, portal = Speicher(), Portal(fp)
        echt = dienste(p, m, sp, portal, T0, DIENSTPLAN_PASS="falsch-9")
        sp.pause, wege = pause, len(portal.gefragt)
        r = dienste(p, m, sp, portal, T0 + 60)
        r2 = dienste(p, m, sp, portal, T0 + 9000)
        v = sp.lies("verlauf", INTERN)
        p.eq("Pause nach Fehler: erst die übliche Zeile, zur nächsten Abrufzeit derselbe rote Ausgang", ((r.aus, r.ende), (r2.aus, r2.ende), v["pause_fehler_t"], v["fehler_t"]),
             ((GRUEN, None), (echt.aus, echt.ende), T0 + 9000, T0))
        r3 = dienste(p, m, sp, portal, T0 + 9060)
        sp.pause = None
        r4 = dienste(p, m, sp, portal, T0 + 9120)
        p.eq("Pause nach Fehler: der nachgebildete Fehler zählt als Versuch, auch nach dem Fortsetzen; kein Abruf beim Portal", ((r3.aus, r3.ende), (r4.aus, r4.ende), len(portal.gefragt) - wege), ((GRUEN, None), (GRUEN, None), 0))
        r5 = dienste(p, m, sp, portal, T0 + 18000)
        p.eq("Pause nach Fehler: zur nächsten Abrufzeit wieder ein echter Abruf", (r5.aus, r5.ende, len(r5.portal)), (GRUEN, None, 14))
        sauber(p, "Pause nach Fehler", r, r2, r3, r4, r5)


# ---------- fetch_privat.py: fehlende Secrets, Start als Skript
def privat_start(p, m):
    fp = m.fp
    with welt(p, m) as d:
        sp, portal = Speicher(), Portal(fp)
        fehlt = {"ohne Nutzer": dict(DIENSTPLAN_USER=None), "leeres Passwort": dict(DIENSTPLAN_PASS=""), "ohne PIN": dict(DIENSTE_PIN=None), "PIN zu kurz": dict(DIENSTE_PIN="00-00")}
        laeufe = {name: dienste(p, m, sp, portal, T0, **env) for name, env in fehlt.items()}
        for name, adresse in (("ohne Adresse des Portals", "/"), ("Portal ohne TLS", PORTAL.replace("https", "http") + "/")):
            with p.setze(fp, "BASE", adresse):
                laeufe[name] = dienste(p, m, sp, portal, T0)
        p.eq("fehlende Secrets: übersprungen, grün, kein einziger Abruf", {n: (r.aus, r.ende, r.abrufe) for n, r in laeufe.items()}, {n: (OHNE_DIENSTE, None, []) for n in laeufe})
        ohne_schluessel = "Schlüssel für den geschützten Speicher fehlen (werden aus CLOUDFLARE_API_TOKEN abgeleitet)"
        laeufe = [dienste(p, m, sp, portal, T0, **env) for env in (dict(DATEN_UPLOAD_KEY=None), dict(DATEN_UPLOAD_KEY=UPLOAD[:31]), dict(DATEN_INTERN=None), dict(DATEN_INTERN=INTERN[:31]))]
        p.eq("fehlende Schlüssel für den Speicher: rot, kein Abruf", [(r.aus, r.ende, r.abrufe) for r in laeufe], [("", ohne_schluessel, [])] * 4)
        erg = []
        for adresse in ("https://muster.example.com", "http://" + SPEICHER[8:], SPEICHER + ".example.com", None):
            (d / "data" / "daten.json").write_text(json.dumps({"url": adresse}) if adresse else "")
            erg += [dienste(p, m, sp, portal, T0), termine(p, m, sp, Kalender({}), T0)]
        p.eq("fremde oder fehlende Adresse des Speichers: übersprungen – kein Schlüssel verlässt den Rechner", [(r.aus, r.ende, r.abrufe) for r in erg], [(OHNE_SPEICHER, None, [])] * 8)
        (d / "data" / "daten.json").write_text(json.dumps({"url": SPEICHER}))

        # Start wie im Ablauf (python scripts/…): Einstellungen kommen aus der Umgebung, der Ausgang entscheidet über rot/grün
        def skript(name, **env):
            with p.umgebung(**env), p.netz([]) as abrufe, p.still() as aus:
                try:
                    runpy.run_path(str(SKRIPTE / name), run_name="__main__")
                    ende = None
                except SystemExit as e:
                    ende = e.code
            return aus.getvalue(), ende, abrufe

        p.eq("als Skript: ohne Adresse des Portals übersprungen (Ausgang 0)", skript("fetch_privat.py"), (OHNE_DIENSTE, None, []))
        p.eq("als Skript: Adresse ohne https übersprungen", skript("fetch_privat.py", DIENSTPLAN_URL=PORTAL.replace("https", "http")), (OHNE_DIENSTE, None, []))
        p.eq("als Skript: alles da, aber kein Schlüssel – Abbruch mit Text (Ausgang 1)", skript("fetch_privat.py", DIENSTPLAN_URL=PORTAL, DATEN_UPLOAD_KEY=None), ("", ohne_schluessel, []))
        p.eq("als Skript: Termine ohne Zugangsdaten übersprungen", skript("fetch_kalender.py", TIMETREE_PASS=None), (OHNE_TERMINE, None, []))
        p.eq("als Skript: Termine ohne Schlüssel – Abbruch mit Text", skript("fetch_kalender.py", DATEN_UPLOAD_KEY=None),
             ("", "Schlüssel für den geschützten Speicher fehlt (wird aus CLOUDFLARE_API_TOKEN abgeleitet)", []))
        ablauf = (SKRIPTE.parent / ".github" / "workflows" / "update.yml")
        if ablauf.exists():   # die Skripte laufen dort mit genau diesen Namen der Umgebung
            text = ablauf.read_text(encoding="utf-8")
            p.eq("Ablauf update.yml reicht alle Secrets unter den erwarteten Namen durch", [k for k in UMGEBUNG if k not in ("DATEN_TEST", "GITHUB_ACTIONS", "RUHIG_WARTEN") and f"{k}: " not in text], [])
            # flache Abrufe von main (--depth) machten die Spitze vorfahrenlos – werkzeug/git-speichern.sh speicherte dann nicht mehr
            p.eq("Ablauf update.yml holt main nie flach nach", [z.strip() for z in text.splitlines() if "git fetch" in z and "--depth" in z], [])


# ---------- fetch_kalender.py: Lesen und Auswerten
def kalender_teile(p, m):
    fk = m.fk
    p.eq("color_css", [fk.color_css(c) for c in (0x0A0B0C, 0xFF123456, 0, "aabbcc", "#AABBCC", "rot", "#abc", "aabbccdd", None, 1.5, ["aabbcc"])],
         ["#0a0b0c", "#123456", "#000000", "#aabbcc", "#AABBCC", None, None, None, None, None, None])
    p.eq("color_css: Zeilenumbruch am Ende ist keine Farbe", [fk.color_css(c) for c in ("aabbcc\n", "#aabbcc\n", "\naabbcc")], [None, None, None])
    p.eq("Zeitraum: 16 Tage ab heute, feste Größe der Ablage", (fk.DAYS, fk.PAD_TO, fk.BASE), (16, 64000, TIMETREE))

    # Vorkommen im Zeitraum (ab Mitternacht in München am 24.03.2031, über die Zeitumstellung am 30.03. hinweg)
    start = datetime(2031, 3, 23, 23, 0, tzinfo=UTC)
    ende = start + timedelta(days=16)

    def wann(ev, zone=BERLIN, start=start, ende=ende):
        return [s.astimezone(zone).strftime("%d.%m. %H:%M") for s, _ in fk.expand(ev, start, ende)]

    probe = lambda von, bis, **mehr: termin("Probe", (2031, *von), (2031, *bis), **mehr)
    p.eq("expand: einzelner Termin mit Beginn und Ende", [(s.isoformat(), e.isoformat()) for s, e in fk.expand(probe((3, 25, 14, 0), (3, 25, 15, 30)), start, ende)],
         [("2031-03-25T13:00:00+00:00", "2031-03-25T14:30:00+00:00")])
    grenzen = {"vorbei": ((3, 23, 10, 0), (3, 23, 11, 0)), "endet genau am Beginn": ((3, 23, 23, 0), (3, 24, 0, 0)), "läuft über den Beginn": ((3, 23, 23, 30), (3, 24, 0, 30)),
               "letzte Minute": ((4, 9, 0, 59), (4, 9, 2, 0)), "beginnt genau am Ende": ((4, 9, 1, 0), (4, 9, 2, 0)), "ohne Dauer am Beginn": ((3, 24, 0, 0), (3, 24, 0, 0)),
               "ohne Dauer davor": ((3, 23, 23, 59), (3, 23, 23, 59))}
    p.eq("expand: Grenzen des Zeitraums", {n: wann(probe(*g)) for n, g in grenzen.items()},
         {"vorbei": [], "endet genau am Beginn": [], "läuft über den Beginn": ["23.03. 23:30"], "letzte Minute": ["09.04. 00:59"], "beginnt genau am Ende": [],
          "ohne Dauer am Beginn": ["24.03. 00:00"], "ohne Dauer davor": []})
    p.eq("expand: ganztägig – erster und letzter Tag des Zeitraums, mehrtägig von davor", [wann(ganztag("Probe", (2031, *v), (2031, *b)), UTC) for v, b in (
        ((3, 22), (3, 22)), ((3, 24), (3, 24)), ((4, 8), (4, 8)), ((4, 9), (4, 9)), ((3, 20), (3, 25)))], [[], ["24.03. 00:00"], ["08.04. 00:00"], [], ["20.03. 00:00"]])
    # ganztägig gilt bis zum Ende des (letzten) Tages in München, Ende exklusiv: gestern ist vorbei, heute zählt
    p.eq("expand: ganztägig – gestern vorbei, heute im Zeitraum (auch mehrtägig)", [wann(ganztag("Probe", (2031, *v), (2031, *b)), UTC) for v, b in (
        ((3, 23), (3, 23)), ((3, 20), (3, 23)), ((3, 24), (3, 24)), ((3, 20), (3, 24)))], [[], [], ["24.03. 00:00"], ["20.03. 00:00"]])
    ortszeit = lambda tag: {**ganztag("Probe", (2031, 3, tag)), "start_at": ms(2031, 3, tag, zone=BERLIN), "end_at": ms(2031, 3, tag, zone=BERLIN)}
    p.eq("expand: ganztägig um Mitternacht Ortszeit – ebenso", [wann(ortszeit(23), UTC), wann(ortszeit(24), UTC)], [[], ["23.03. 23:00"]])
    p.eq("expand: ganztägige Serie – das Vorkommen von gestern zählt nicht mehr",
         [wann(ganztag("Probe", (2031, 3, 20), recurrences=[f"RRULE:FREQ=DAILY;COUNT={n}"]), UTC) for n in (4, 5)], [[], ["24.03. 00:00"]])
    sommer = datetime(2031, 6, 9, 22, 0, tzinfo=UTC)   # Mitternacht in München zur Sommerzeit
    p.eq("expand: ganztägig zur Sommerzeit – gestern vorbei, heute im Zeitraum",
         [wann(ganztag("Probe", (2031, 6, t)), UTC, sommer, sommer + timedelta(days=16)) for t in (9, 10)], [[], ["10.06. 00:00"]])
    woche = probe((1, 8, 18, 0), (1, 8, 19, 0), recurrences=["RRULE:FREQ=WEEKLY"])
    p.eq("expand: wöchentlich – die Ortszeit bleibt über die Umstellung auf Sommerzeit gleich", (wann(woche), wann(woche, UTC)),
         (["26.03. 18:00", "02.04. 18:00"], ["26.03. 17:00", "02.04. 16:00"]))
    herbst = datetime(2031, 10, 19, 22, 0, tzinfo=UTC)
    woche = probe((10, 2, 18, 0), (10, 2, 19, 0), recurrences=["RRULE:FREQ=WEEKLY"])
    p.eq("expand: ebenso über die Umstellung auf Winterzeit", (wann(woche, BERLIN, herbst, herbst + timedelta(days=16)), wann(woche, UTC, herbst, herbst + timedelta(days=16))),
         (["23.10. 18:00", "30.10. 18:00"], ["23.10. 16:00", "30.10. 17:00"]))
    fern = probe((3, 17, 9, 0), (3, 17, 10, 0), zone="America/New_York", recurrences=["RRULE:FREQ=WEEKLY"])
    p.eq("expand: Serie in fremder Zeitzone – gerechnet in ihrer Ortszeit, gezeigt in Münchner Zeit", wann(fern), ["24.03. 14:00", "31.03. 15:00", "07.04. 15:00"])
    p.eq("expand: unbekannte Zeitzone gilt als Münchner Zeit", wann({**woche, **probe((1, 8, 18, 0), (1, 8, 19, 0)), "start_timezone": "Mond/Krater", "recurrences": ["RRULE:FREQ=WEEKLY"]}),
         ["26.03. 18:00", "02.04. 18:00"])
    taeglich = lambda *regeln: [w[:2] for w in wann(probe((3, 20, 8, 0), (3, 20, 8, 30), recurrences=list(regeln)))]
    p.eq("expand: täglich mit Anzahl", taeglich("RRULE:FREQ=DAILY;COUNT=8"), ["24", "25", "26", "27"])
    ausnahmen = ("EXDATE:20310325T070000Z", "EXDATE;TZID=Europe/Berlin:20310325T080000", "EXDATE:20310325T080000", "EXDATE;VALUE=DATE:20310325", "exdate:20310401T070000Z, 20310325T070000Z")
    p.eq("expand: Ausnahmen in allen Schreibweisen", [taeglich("RRULE:FREQ=DAILY;COUNT=8", a) for a in ausnahmen], [["24", "26", "27"]] * 5)
    p.eq("expand: Ende der Serie in Weltzeit, auf die Sekunde", (taeglich("RRULE:FREQ=DAILY;UNTIL=20310326T070000Z"), taeglich("RRULE:FREQ=DAILY;UNTIL=20310326T065959Z")),
         (["24", "25", "26"], ["24", "25"]))
    p.eq("expand: Ende der Serie nur als Datum – der Tag zählt mit", (taeglich("RRULE:FREQ=DAILY;UNTIL=20310326"), taeglich("RRULE:FREQ=DAILY;UNTIL=20310326;INTERVAL=2")),
         (["24", "25", "26"], ["24", "26"]))
    p.eq("expand: alle zwei Wochen; mehrere Wochentage", (wann(probe((3, 10, 10, 0), (3, 10, 11, 0), recurrences=["RRULE:FREQ=WEEKLY;INTERVAL=2"])),
                                                         [w[:6] for w in wann(probe((3, 3, 7, 7), (3, 3, 8, 8), recurrences=["RRULE:FREQ=WEEKLY;BYDAY=MO,FR"]))]),
         (["24.03. 10:00", "07.04. 10:00"], ["24.03.", "28.03.", "31.03.", "04.04.", "07.04."]))
    p.eq("expand: Serie beginnt im Zeitraum – kein Vorkommen doppelt", wann(probe((3, 25, 9, 0), (3, 25, 10, 0), recurrences=["RRULE:FREQ=WEEKLY", "", None])),
         ["25.03. 09:00", "01.04. 09:00", "08.04. 09:00"])
    p.eq("expand: Serie über Mitternacht – das Vorkommen vom Vorabend zählt mit", wann(probe((3, 1, 23, 30), (3, 2, 0, 30), recurrences=["RRULE:FREQ=DAILY;COUNT=24"])),
         ["23.03. 23:30", "24.03. 23:30"])
    p.eq("expand: jährlich ganztägig", wann(ganztag("Probe", (2020, 4, 3), recurrences=["RRULE:FREQ=YEARLY"]), UTC), ["03.04. 00:00"])
    p.eq("expand: leere Wiederholungen sind keine", wann(probe((3, 25, 9, 0), (3, 25, 10, 0), recurrences=["", None])), ["25.03. 09:00"])
    kaputt = ("RRULE:FREQ=QUATSCH", "RRULE:FREQ=DAILY;UNTIL=20311131T000000Z", "QUATSCH", "RRULE:FREQ=DAILY\nEXDATE:20310231T250000Z")
    p.eq("expand: unlesbare Regel bricht nichts ab – es bleibt der Termin selbst", [wann(probe((3, 25, 9, 0), (3, 25, 10, 0), recurrences=[k])) for k in kaputt] +
         [wann(probe((3, 1, 9, 0), (3, 1, 10, 0), recurrences=[kaputt[0]]))], [["25.03. 09:00"]] * 4 + [[]])

    # Abrufe bei TimeTree
    with p.umgebung(TIMETREE_EMAIL=TT_MAIL, TIMETREE_PASS=TT_PASS):
        tt = Kalender({11: [probe((3, 25, 9, 0), (3, 25, 10, 0), title=f"Probe {i}") for i in range(5)]}, farben={11: [{"id": 1, "color": "#aabbcc"}, {"id": 2, "color": 0xFF00}, "x"]})
        with p.netz([(MT, tt)]) as abrufe:
            fk.login()
            p.eq("calendars: Liste der Kalender", fk.calendars()[:2], ([{"id": 11, "color": 0x0A0B0C}], "/v2/calendars"))
            p.eq("labels: Farben je Kennung", fk.labels(11), {"1": "#aabbcc", "2": 0xFF00})
            p.eq("events: alle Lieferungen zusammen", [e["title"] for e in fk.events(11)], [f"Probe {i}" for i in range(5)])
        koerper = json.loads(abrufe[1]["daten"])
        p.eq("login: Seite holen, dann Anmeldung mit Marke der Seite", ([(a["methode"], a["url"]) for a in abrufe[:2]], abrufe[1]["kopf"].get("x-csrf-token"), fk.csrf,
                                                                     {k: w for k, w in koerper.items() if k != "uuid"}, bool(re.fullmatch(r"[0-9a-f]{32}", koerper["uuid"]))),
             ([("GET", TIMETREE + "/signin"), ("PUT", TIMETREE + "/api/v1/auth/email/signin")], "marke-1", "marke-1", {"uid": TT_MAIL, "password": TT_PASS}, True))
        p.eq("Abrufe: Wege, Fortsetzung der Lieferungen, Zugangsdaten nur bei der Anmeldung", (tt.gefragt[2:], fremde(abrufe)), (
            [("GET", "/api/v2/calendars", {"since": "0"}), ("GET", "/api/v1/calendar/11/labels", {}), ("GET", "/api/v1/calendar/11/events/sync", {"since": "0"}),
             ("GET", "/api/v1/calendar/11/events/sync", {"since": "77"})], []))
        with p.netz([(MT, tt)]) as abrufe2:
            fk.login()
        p.eq("login: feste Gerätekennung – bei jeder Anmeldung dieselbe, je Konto eine eigene, Schreibweise der Adresse egal",
             (json.loads(abrufe2[1]["daten"])["uuid"] == koerper["uuid"], koerper["uuid"] == fk.geraet(" Alex@Example.com "), fk.geraet("kim@example.com") != koerper["uuid"]),
             (True, True, True))
        tt.anders["/api/v2/calendars"] = (404, {})
        tt.anders["/api/v1/calendar/11/labels"] = (500, {})
        with p.netz([(MT, tt)]):
            p.eq("calendars: älterer Weg als Ersatz", fk.calendars()[:2], ([{"id": 11, "color": 0x0A0B0C}], "/v1/calendars"))
            p.eq("labels: ohne Farben geht es weiter", fk.labels(11), {})
            tt.kalender, tt.anders = [], {}
            p.wirft("calendars: keine Kalender ist ein Fehler (alter Stand bleibt)", fk.calendars, RuntimeError, lambda e: str(e) == "keine Kalender erhalten (leere Liste)")
            tt.anders = {"/api/v2/calendars": (500, {}), "/api/v1/calendars": (503, {})}
            p.wirft("calendars: Störung", fk.calendars, RuntimeError, lambda e: str(e) == "keine Kalender erhalten (HTTP 503)")
        with p.netz([(MT, "")]):
            p.eq("call: leere Antwort", fk.call("GET", "/v1/leer"), {})
        with p.umgebung(TIMETREE_PASS="falsch-8"), p.netz([(MT, Kalender({}))]) as abrufe, p.still() as aus:
            p.wirft("login: abgelehnt bricht ab, nur mit dem Status", fk.login, SystemExit, lambda e: e.code == "Login fehlgeschlagen (HTTP 401)")
        p.eq("login: abgelehnt – keine Ausgabe, kein weiterer Abruf", (aus.getvalue(), len(abrufe)), ("", 2))


TERMINE = {
    11: [termin("  Probe A \n", (2031, 3, 25, 14, 0), (2031, 3, 25, 15, 30), label_id=1, note="Notiz mit Kim", location="Musterplatz", attendees=["Alex"], url="https://example.com/x"),
         ganztag("Ganztag B", (2031, 3, 26), label_id=9),
         ganztag("Mehrtag C", (2031, 3, 27), (2031, 3, 29), label_id=2),
         termin("Woche D", (2031, 1, 8, 18, 0), (2031, 1, 8, 19, 0), recurrences=["RRULE:FREQ=WEEKLY"], category=None),
         termin("Fern E", (2031, 3, 17, 9, 0), (2031, 3, 17, 10, 0), zone="America/New_York", recurrences=["RRULE:FREQ=WEEKLY;COUNT=3"]),
         termin("Spät F", (2031, 3, 28, 22, 0), (2031, 3, 29, 0, 0)),
         termin("Nacht G", (2031, 4, 1, 23, 0), (2031, 4, 2, 1, 0)),
         termin("Fern H", (2031, 3, 30, 9, 0), (2031, 3, 30, 10, 0), deactivated_at=5),
         termin("Notiz I", (2031, 3, 30, 9, 0), (2031, 3, 30, 10, 0), category=2),
         {**termin("Fern J", (2031, 3, 30, 9, 0), (2031, 3, 30, 10, 0)), "end_at": None},
         {**termin("Fern K", (2031, 3, 30, 9, 0), (2031, 3, 30, 10, 0)), "start_at": 0},
         termin("Fern L", (2031, 3, 1, 10, 0), (2031, 3, 1, 11, 0)),
         termin("Fern M", (2031, 4, 20, 10, 0), (2031, 4, 20, 11, 0))],
    12: [termin("Zweit N", (2031, 3, 25, 9, 0), (2031, 3, 25, 9, 30))],
    13: [termin("Fern O", (2031, 3, 25, 9, 0), (2031, 3, 25, 9, 30))],
}
KALENDER = [{"id": 11, "color": 0x0A0B0C}, {"id": 12, "color": "112233"}, {"id": 13, "color": 1, "deactivated_at": 5}, {"color": 2}]
FARBEN = {11: [{"id": 1, "color": "#aabbcc"}, {"id": 2, "color": 0x00FF00}, {"id": 9, "color": "bunt"}]}


def soll(d, titel, von=None, bis=None, farbe="#0a0b0c", bis_d=None):
    return {"d": d, "bis_d": bis_d or d, "von": von, "bis": bis, "ganztag": von is None, "titel": titel, "farbe": farbe}


TERMINE_SOLL = [soll("2031-03-24", "Fern E", "14:00", "15:00"), soll("2031-03-25", "Zweit N", "09:00", "09:30", "#112233"), soll("2031-03-25", "Probe A", "14:00", "15:30", "#aabbcc"),
                soll("2031-03-26", "Ganztag B"), soll("2031-03-26", "Woche D", "18:00", "19:00"), soll("2031-03-27", "Mehrtag C", farbe="#00ff00", bis_d="2031-03-29"),
                soll("2031-03-28", "Spät F", "22:00", "24:00"), soll("2031-03-31", "Fern E", "15:00", "16:00"), soll("2031-04-01", "Nacht G", "23:00", "01:00", bis_d="2031-04-02"),
                soll("2031-04-02", "Woche D", "18:00", "19:00")]
KT = sek(2031, 3, 24, 9, 0)   # ein Montag, 10 Uhr in München; am 30.03. beginnt die Sommerzeit


# ---------- fetch_kalender.py: ganze Läufe
def kalender_ablauf(p, m):
    fk, fp = m.fk, m.fp
    with welt(p, m):
        neu = lambda: (Speicher(), Kalender(TERMINE, list(KALENDER), FARBEN))
        ablage = {"stand": stempel(KT), "termine": TERMINE_SOLL}
        sp, tt = neu()
        r = termine(p, m, sp, tt, KT)
        p.eq("Termine: eine neutrale Zeile, grün", (r.aus, r.ende), (TERMINE_DA, None))
        p.eq("Termine: Ablage mit dem Passwort lesbar – nur Titel, Zeit, Ganztägig und Farbe; sortiert; in Münchner Zeit", sp.lies("kalender", KAL_PASS), ablage)
        p.eq("Termine: Zugang nur mit dem Kalender-Passwort, feste Größe, Zeitpunkt gemerkt",
             (sp.b["kalender"]["zugang"], len(base64.b64decode(sp.b["kalender"]["inhalt"]["ct"])), sp.lies("verlauf", INTERN)), ({"k": zugang_soll(KAL_PASS, "kalender", RUNDEN)[1]}, 64000 + 16, {"kal_t": KT}))
        p.wirft("Termine: mit anderem Passwort nicht lesbar", lambda: sp.lies("kalender", PIN), InvalidTag)
        p.eq("Termine: abgeschaltete Kalender werden nicht gelesen", sorted({w.split("/")[4] for _, w, _ in r.fern if "/calendar/" in w}), ["11", "12"])
        stand = dict(sp.b["kalender"])
        r2 = termine(p, m, sp, tt, KT + 9000 - 1)
        p.eq("Termine: jünger als 2,5 h – kein Abruf", (r2.aus, r2.ende, r2.fern, sp.b["kalender"]), (TERMINE_FRISCH, None, [], stand))
        r3 = termine(p, m, sp, tt, KT + 9000)
        p.eq("Termine: nach 2,5 h wieder", (r3.aus, r3.ende, len(r3.fern), sp.lies("kalender", KAL_PASS)["stand"]), (TERMINE_DA, None, 9, stempel(KT + 9000)))
        r4 = termine(p, m, sp, tt, KT + 9060, sofort=True)
        p.eq("Termine: manueller Start sofort", (r4.aus, r4.ende, len(r4.fern)), (TERMINE_DA, None, 9))
        r5 = termine(p, m, sp, tt, KT + 9120, KALENDER_PASS="00000000")
        p.eq("Termine: Passwort geändert – sofort neu, schwaches Passwort bekommt den Hinweis", (r5.aus, r5.ende, sp.lies("kalender", "00000000"), sp.b["kalender"]["zugang"]),
             (TERMINE_DA, None, {"stand": stempel(KT + 9120), "termine": TERMINE_SOLL, "pwSchwach": True}, {"k": zugang_soll("00000000", "kalender", RUNDEN)[1]}))
        sauber(p, "Termine", r, r2, r3, r4, r5)

        # Zeitraum zur Winterzeit-Umstellung: Tagesgrenze und Uhrzeiten bleiben Münchner Zeit
        sp, tt = Speicher(), Kalender({11: [termin("Probe A", (2031, 10, 26, 2, 30), (2031, 10, 26, 3, 30)), termin("Woche D", (2031, 10, 1, 23, 30), (2031, 10, 2, 0, 30), recurrences=["RRULE:FREQ=WEEKLY"]),
                                           ganztag("Ganztag B", (2031, 10, 27)), termin("Fern L", (2031, 10, 19, 23, 0), (2031, 10, 19, 23, 59)), termin("Spät F", (2031, 10, 20, 0, 5), (2031, 10, 20, 0, 20))]})
        r = termine(p, m, sp, tt, sek(2031, 10, 19, 22, 30))    # 0:30 Uhr am 20.10. in München
        p.eq("Termine im Herbst: kurz nach Mitternacht zählt der neue Tag", (r.ende, sp.lies("kalender", KAL_PASS)["termine"]), (None, [
            soll("2031-10-20", "Spät F", "00:05", "00:20"), soll("2031-10-22", "Woche D", "23:30", "00:30", bis_d="2031-10-23"), soll("2031-10-26", "Probe A", "02:30", "03:30"), soll("2031-10-27", "Ganztag B"),
            soll("2031-10-29", "Woche D", "23:30", "00:30", bis_d="2031-10-30")]))

        # Zusammenspiel mit dem Abgleich der Dienste: beide teilen sich den Verlauf
        sp, tt = neu()
        termine(p, m, sp, tt, KT)
        portal = Portal(fp)
        portal.wochen, portal.druck = {"": [zeile("2031-03-24", "D-7", "01:11", "03:33")]}, ["Mo 24.03.31 D-7 01:11 03:33"]
        r = dienste(p, m, sp, portal, KT + 60)
        r2 = termine(p, m, sp, tt, KT + 120)
        v = sp.lies("verlauf", INTERN)
        p.eq("Verlauf: Dienste und Termine überschreiben sich nicht", (r.ende, r2.aus, v["t"], v["kal_t"]), (None, TERMINE_FRISCH, KT + 60, KT))

        # Fehler: sauberer Abbruch, der bisherige Stand bleibt, 6 h Pause
        stand = dict(sp.b["kalender"])
        text = "Abruf der Termine gescheitert (Login fehlgeschlagen (HTTP 401)) – der bisherige Stand bleibt"
        r = termine(p, m, sp, tt, KT + 3 * STUNDE, TIMETREE_PASS="falsch-8")
        v = sp.lies("verlauf", INTERN)
        p.eq("Termine: Anmeldung abgelehnt – rot, neutral, alter Stand bleibt, Dienste unberührt", (r.aus, r.ende, len(r.fern), sp.b["kalender"], v["kal_fehler_t"], v["t"]),
             ("", text, 2, stand, KT + 3 * STUNDE, KT + 60))
        r2 = termine(p, m, sp, tt, KT + 9 * STUNDE - 1)
        p.eq("Termine: nach einem Fehler 6 h kein neuer Versuch", (r2.aus, r2.ende, r2.fern), (WARTEN, None, []))
        r3 = termine(p, m, sp, tt, KT + 9 * STUNDE)
        v = sp.lies("verlauf", INTERN)
        p.eq("Termine: danach neuer Versuch, Fehler vergessen", (r3.aus, r3.ende, "kal_fehler_t" in v, v["kal_t"]), (TERMINE_DA, None, False, KT + 9 * STUNDE))
        r4 = termine(p, m, sp, tt, KT + 9 * STUNDE + 60, sofort=True, TIMETREE_PASS="falsch-8")
        r5 = termine(p, m, sp, tt, KT + 9 * STUNDE + 120, sofort=True)
        p.eq("Termine: manueller Start übergeht die Pause", (r4.ende, r5.aus, r5.ende), (text, TERMINE_DA, None))
        sauber(p, "Termine mit Fehler", r, r2, r3, r4, r5)
        faelle = (("TimeTree nicht erreichbar", "/signin", urllib.error.URLError(TIMETREE), "Netz"), ("Zeitüberschreitung", "/api/v2/calendars", TimeoutError(), "Netz"),
                  ("Sitzung abgelaufen", "/api/v1/calendar/11/events/sync", (401, {}), "Netz"), ("kein JSON", "/api/v1/calendar/11/events/sync", "<html>", "Antwort unerwartet"),
                  ("Termine in anderem Aufbau", "/api/v1/calendar/11/events/sync", {"events": [{"title": "Probe A", "start_at": "morgen", "end_at": "später"}]}, "Antwort unerwartet"))
        erg, laeufe = {}, []
        for name, weg, antwort, grund in faelle:
            sp, tt = neu()
            tt.anders[weg] = antwort
            r = termine(p, m, sp, tt, KT)
            laeufe.append(r)
            erg[name] = (r.aus, r.ende, sorted(sp.b), sp.lies("verlauf", INTERN))
        p.eq("Termine: Störungen – rot mit grober Klasse, nichts abgelegt", erg,
             {name: ("", f"Abruf der Termine gescheitert ({grund}) – der bisherige Stand bleibt", ["verlauf"], {"kal_fehler_t": KT}) for name, _, _, grund in faelle})
        leer = []
        for tt in (Kalender({}), Kalender({}, kalender=[]), Kalender({11: []}, kalender=[{"id": 11, "deactivated_at": 1}])):
            sp = Speicher()
            r = termine(p, m, sp, tt, KT)
            laeufe.append(r)
            leer.append((r.aus, r.ende, sorted(sp.b)))
        p.eq("Termine: nichts erhalten sieht aus wie jede andere unerwartete Antwort (kein leerer Stand)", leer,
             [("", "Abruf der Termine gescheitert (Antwort unerwartet) – der bisherige Stand bleibt", ["verlauf"])] * 3)
        sauber(p, "Termine mit Störung", *laeufe)

        # Speicher gestört (vor oder nach dem Abruf): kurze, neutrale Meldung, roter Lauf, kein Traceback
        speicher_rot = "Termine nicht abgeglichen: geschützter Speicher gestört (RuntimeError)"
        sp, tt = neu()
        sp.anders["blob"] = (500, {"error": "nachgestellt"})
        r = termine(p, m, sp, tt, KT)
        p.eq("Termine: Speicher beim Lesen gestört – rot, neutral, kein Abruf bei TimeTree", (r.aus, r.ende, r.fern), ("", speicher_rot, []))
        sp, tt = neu()
        sp.zu = True
        r2 = termine(p, m, sp, tt, KT)
        p.eq("Termine: Speichern abgelehnt – rot, neutral, nichts abgelegt", (r2.aus, r2.ende, sorted(sp.b)), ("", speicher_rot, []))
        sp, tt = neu()
        sp.anders["stand"] = sp.anders["blob"] = sp.anders["zugang"] = TimeoutError(SPEICHER)
        r3 = termine(p, m, sp, tt, KT)
        p.eq("Termine: Speicher nicht erreichbar – rot, ohne Adresse", (r3.aus, r3.ende, r3.fern), ("", speicher_rot, []))
        sauber(p, "Termine mit gestörtem Speicher", r, r2, r3)

        # fehlende Secrets
        sp, tt = neu()
        fehlt = (dict(TIMETREE_EMAIL=None), dict(TIMETREE_PASS=""), dict(KALENDER_PASS=None), dict(KALENDER_PASS="0000000"))
        p.eq("Termine: fehlende Secrets – übersprungen, grün, kein Abruf", [(r.aus, r.ende, r.abrufe) for r in (termine(p, m, sp, tt, KT, **env) for env in fehlt)], [(OHNE_TERMINE, None, [])] * 4)
        r = termine(p, m, sp, tt, KT, DATEN_UPLOAD_KEY=UPLOAD[:31])
        p.eq("Termine: ohne Schlüssel für den Speicher rot, kein Abruf", (r.aus, r.ende, r.abrufe), ("", "Schlüssel für den geschützten Speicher fehlt (wird aus CLOUDFLARE_API_TOKEN abgeleitet)", []))
        r = termine(p, m, sp, tt, KT, DATEN_INTERN=None)
        r2 = termine(p, m, sp, tt, KT + 60, DATEN_INTERN=None)
        p.eq("Termine: ohne internes Geheimnis wird abgelegt, nur ohne Takt", (r.aus, r.ende, r2.aus, sorted(sp.b), sp.lies("kalender", KAL_PASS)["stand"]),
             (TERMINE_DA, None, TERMINE_DA, ["kalender"], stempel(KT + 60)))
        sauber(p, "Termine ohne Verlauf", r, r2)
