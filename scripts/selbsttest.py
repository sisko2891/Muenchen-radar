#!/usr/bin/env python3
"""Wöchentlicher Selbsttest: prüft von außen, ob Seite, Datenabgleich, Datenquellen (Datenstand) und alle Dienste laufen
-> data/selbsttest.json.

Die Datei ist öffentlich (die Seite zeigt bei einem Fehler einen Hinweis an der Wand). Sie enthält deshalb nur neutrale
Texte („Heizung: Anmeldung bei tado erneuern“) – keine Zeiten von Diensten, keine Inhalte, keinen Pausen-Zustand.
Passwörter (Secrets) reisen nur als Kopfzeile zum jeweiligen Dienst und werden nie ausgegeben.

Umgebung: GITHUB_REPOSITORY, GH_TOKEN (Abläufe lesen), HEIZUNG_PASS, LICHT_PASS (auch Saugroboter), WEG_PASS (fehlt eins:
          Prüfung übersprungen),
          SELBSTTEST_ANLASS ("zeitplan": nichts tun, wenn der letzte Test jünger als 20 Stunden ist – so bleibt nach einem
          Start von Hand der Montagstest nicht aus, der zweite Anstoß desselben Montags aber schon).
"""
import hashlib, json, os, re, sys, urllib.error, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import datenstand

WURZEL = Path(__file__).resolve().parent.parent
OUT = WURZEL / "data" / "selbsttest.json"
UA = "katzingers-castle-selbsttest/1.0"


class _OhneWeiterleitung(urllib.request.HTTPRedirectHandler):
    """Weiterleitungen nie folgen (wie in daten.py): das Passwort in der Kopfzeile ginge sonst mit an die neue Adresse."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, msg, headers, fp)


_direkt = urllib.request.build_opener(_OhneWeiterleitung)
GEHEIM = ("X-Castle-Pass", "Authorization")


def holen(url, kopf=None, zeit=25):
    """(Status, Kopfzeilen, Inhalt als Bytes) – Netzfehler als Status 0, nie eine Ausnahme"""
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(kopf or {})})
    oeffnen = _direkt.open if any(k in (kopf or {}) for k in GEHEIM) else urllib.request.urlopen
    try:
        with oeffnen(req, timeout=zeit) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read(2_000_000)
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in (e.headers or {}).items()}, b""
    except Exception:
        return 0, {}, b""


def json_von(inhalt):
    """JSON-Objekt oder None – auch eine Liste, Zahl o. Ä. gilt als unlesbar (die Prüfungen melden das als Fehler)"""
    try:
        d = json.loads(inhalt)
    except Exception:
        return None
    return d if isinstance(d, dict) else None


def alter_h(iso, jetzt):
    try:
        t = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        return (jetzt - t).total_seconds() / 3600
    except Exception:
        return None


class Test:
    def __init__(self):
        self.punkte = []

    def p(self, k, ok, text):
        self.punkte.append({"k": k, "ok": bool(ok), "text": text})


def seite_pruefen(t, seite, jetzt):
    code, _, roh = holen(seite)
    html = roh.decode("utf-8", "replace")
    if code != 200 or "Katzingers Castle" not in html:
        t.p("seite", False, "Seite nicht erreichbar")
        return {}
    if "Content-Security-Policy" not in html:
        t.p("seite", False, "Seite ohne Schutzregel (CSP)")
        return {}
    falsch = []
    for pfad, marke in re.findall(r'(?:src|href)="(js/[\w.-]+\.js)\?v=([0-9a-f]{12})"', html):
        c, _, js = holen(seite + pfad + "?v=" + marke)
        if c != 200 or hashlib.sha256(js).hexdigest()[:12] != marke:
            falsch.append(pfad)
    t.p("seite", not falsch, "Seite erreichbar, Skripte passen" if not falsch else "Seite: Skript passt nicht zur Seite (" + ", ".join(falsch) + ")")
    c, _, pr = holen(seite + "data/programm.json")     # schreibt jeder Abgleich der öffentlichen Quellen (scripts/fetch_programm.py)
    a = alter_h((json_von(pr) or {}).get("stand"), jetzt) if c == 200 else None
    t.p("veroeffentlichung", a is not None and a < 8, "Seite wird regelmäßig veröffentlicht" if a is not None and a < 8 else "Seite wurde länger nicht neu veröffentlicht")
    dienste = {}
    for name in ("daten", "heizung", "licht", "weg", "sauger", "musik"):
        c, _, d = holen(seite + f"data/{name}.json")
        obj = json_von(d) if c == 200 else {}          # None: Datei da, aber kein JSON-Objekt
        u = obj.get("url") if obj is not None else None
        # Passwörter gehen nur an die eigenen Dienste (wie in daten.py): genau ein Rechnername unter dem eigenen workers.dev-Konto
        if isinstance(u, str) and re.fullmatch(r"https://[a-z0-9-]+\.katzingers-castle\.workers\.dev", u):
            dienste[name] = u
        elif u or obj is None:
            dienste[name] = False                      # Adresse da, aber nicht die eines eigenen Dienstes (oder unlesbar): melden, nichts hinschicken
    return dienste


def ablauf_pruefen(t, repo, token, jetzt):
    if not token or not repo:
        t.p("abgleich", False, "Datenabgleich nicht prüfbar (kein Zugang zu den Abläufen)")
        return
    kopf = {"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json"}
    c, _, d = holen(f"https://api.github.com/repos/{repo}/actions/workflows/update.yml/runs?per_page=40", kopf)
    laeufe = (json_von(d) or {}).get("workflow_runs") if c == 200 else None
    if not isinstance(laeufe, list):
        t.p("abgleich", False, "Datenabgleich nicht prüfbar (Abläufe nicht lesbar)")
        return
    # Zeitgeber: tagsüber (Weltzeit 4–22 Uhr) stößt Cloudflare den Abgleich stündlich an – gezählt werden nur Anstöße von
    # außen (workflow_dispatch), nicht GitHubs eigener Zeitplan, der sonst einen ausgefallenen Zeitgeber verdeckte
    c2, _, d2 = holen(f"https://api.github.com/repos/{repo}/actions/workflows/update.yml/runs?event=workflow_dispatch&per_page=5", kopf)
    anst = (json_von(d2) or {}).get("workflow_runs") if c2 == 200 else None
    neuester = min((a for a in (alter_h(l.get("created_at"), jetzt) for l in anst or []) if a is not None), default=None)
    if 5 <= jetzt.hour <= 22:
        t.p("zeitgeber", neuester is not None and neuester < 2.5, "Zeitgeber stößt den Abgleich an" if neuester is not None and neuester < 2.5 else "Zeitgeber stößt den Abgleich nicht mehr an")
    # „update“ arbeitet etwa alle 3 h, „privat“ (Dienste und Termine) startet stündlich, fragt aber nicht jedes Mal wirklich ab:
    # Dort zählt deshalb jeder Fehlschlag der letzten 4 h, nicht nur der letzte Lauf. Nachts ruhen beide (knapp 7 h).
    upd, priv = None, []
    for name, gut, alter in gearbeitet(laeufe, repo, kopf, jetzt):
        if name == "update":
            upd = upd or (gut, alter)
        elif name == "privat":
            priv.append((gut, alter))
        if upd and priv and not (priv[-1][1] is not None and priv[-1][1] <= 4):
            break
    for k, was, grenze, letzter, gut in (("abgleich", "Datenabgleich", 6, upd, bool(upd and upd[0])),
                                         ("privat", "Abgleich der Dienste und Termine", 8, priv[0] if priv else None, all(g for i, (g, a) in enumerate(priv) if not i or (a is not None and a <= 4)))):
        frisch = letzter is not None and letzter[1] is not None and letzter[1] <= grenze
        t.p(k, frisch and gut, f"{was} läuft" if frisch and gut else f"{was} zuletzt gescheitert" if letzter and not gut else f"{was} lief länger nicht")


def gearbeitet(laeufe, repo, kopf, jetzt):
    """Aufträge, die wirklich gearbeitet haben (nicht übersprungen), neueste zuerst: (Name, geklappt, Alter in h)"""
    for l in laeufe:
        if l.get("status") != "completed":
            continue
        c, _, j = holen(f"https://api.github.com/repos/{repo}/actions/runs/{l.get('id')}/jobs", kopf)
        for x in (json_von(j) or {}).get("jobs") or [] if c == 200 else []:
            if x.get("conclusion") != "skipped":
                yield x.get("name"), x.get("conclusion") == "success", alter_h(x.get("completed_at") or l.get("updated_at"), jetzt)


def dienste_pruefen(t, dienste, herkunft, jetzt, s4):
    o = {"Origin": herkunft}
    u = dienste.get("daten")
    if not u:
        t.p("speicher", False, "Datenspeicher: Adresse fehlt")
    else:
        c, h, d = s4
        stand = (json_von(d) or {}).get("stand") if c == 200 else None
        frisch = isinstance(stand, (int, float)) and jetzt.timestamp() * 1000 - stand < 20 * 60e3
        t.p("s4", frisch, "S4-Zähler läuft" if frisch else "S4-Zähler steht")
        c2, h2, _ = holen(u + "/blob/privat", o)
        cors = h.get("access-control-allow-origin") == herkunft
        t.p("speicher", c2 == 401 and cors, "Datenspeicher erreichbar und geschützt" if c2 == 401 and cors else "Datenspeicher: Schutz oder Freigabe für die Seite stimmt nicht")
        # eigene Daten (Homeoffice-Auswahl): ohne Schlüssel abgewiesen, Freigabe nur für die Seite
        c3, h3, _ = holen(u + "/eigen/privat", o)
        ok3 = c3 == 401 and h3.get("access-control-allow-origin") == herkunft
        t.p("eigen", ok3, "Eigene Daten geschützt" if ok3 else "Datenspeicher (eigene Daten): Schutz oder Freigabe für die Seite stimmt nicht")
        # Schreiben (PUT) erlaubt die Freigabe nur für Abrufpause und eigene Daten – nicht für Ablagen und Zähler
        c4, h4, _ = holen(u + "/pause/privat", o)
        put = lambda hh: "PUT" in [m.strip().upper() for m in str(hh.get("access-control-allow-methods", "")).split(",")]
        ok4 = c4 == 401 and put(h3) and put(h4) and not put(h) and not put(h2)
        t.p("freigabe", ok4, "Freigabe zum Schreiben nur für Pause und eigene Daten" if ok4 else "Datenspeicher: Freigabe zum Schreiben stimmt nicht")
    # Saugroboter: /check fragt nur den Speicher des Dienstes (kein Kontakt zum Roboter, keine Last bei Roborock)
    for k, name, pfad, pw in (("heizung", "Heizung", "/status", "HEIZUNG_PASS"), ("licht", "Licht", "/status", "LICHT_PASS"),
                              ("weg", "Arbeitsweg", "/check", "WEG_PASS"), ("sauger", "Saugroboter", "/check", "LICHT_PASS"),
                              ("musik", "Musik", "/status", "LICHT_PASS")):
        u, geheim = dienste.get(k), os.environ.get(pw, "").strip()
        if u is False:
            t.p(k, False, f"{name}: Adresse des Dienstes auf der Seite ist unerwartet")
            continue
        if not u:
            continue                                   # Dienst nicht eingerichtet (keine Adresse auf der Seite)
        c0, h0, _ = holen(u + pfad, o)                 # ohne Passwort: muss abgewiesen werden (zählt nicht als Fehlversuch)
        if c0 != 401 or h0.get("access-control-allow-origin") != herkunft:
            t.p(k, False, f"{name}: Dienst nicht erreichbar" if c0 in (0, 500, 502, 503, 504) else f"{name}: Schutz oder Freigabe für die Seite stimmt nicht")
            continue
        if not geheim:
            t.p(k, True, f"{name}: erreichbar (Anmeldung nicht geprüft)")
            continue
        c, _, d = holen(u + pfad, {**o, "X-Castle-Pass": geheim}, zeit=40)
        if k == "sauger" and c == 200:
            z = json_von(d) or {}
            kontakt = z.get("kontakt")
            if not z.get("eingerichtet"):
                t.p(k, True, f"{name}: erreichbar (noch nicht mit Roborock verbunden)")
            elif z.get("verloren"):
                t.p(k, False, f"{name}: Anmeldung bei Roborock erneuern (auf der Seite neu einrichten)")
            elif not isinstance(kontakt, (int, float)) or jetzt.timestamp() * 1000 - kontakt > 3 * 86400e3:
                t.p(k, False, f"{name}: seit Tagen keine Verbindung zum Roboter")
            else:
                t.p(k, True, f"{name}: in Ordnung")
            continue
        if k == "musik" and c in (200, 502, 503):
            # Sonos selbst kann kurz nicht antworten oder bremsen (502/503) – das ist kein Fehler des eigenen Dienstes
            z = json_von(d) or {}
            if c != 200:
                t.p(k, True, f"{name}: erreichbar (Sonos antwortet gerade nicht)")
            elif z.get("verloren"):
                t.p(k, False, f"{name}: Anmeldung bei Sonos erneuern (auf der Seite neu verbinden)")
            elif not z.get("verbunden"):
                t.p(k, True, f"{name}: erreichbar (nicht mit Sonos verbunden)")
            else:
                t.p(k, True, f"{name}: in Ordnung")
            continue
        if k == "heizung" and c == 200 and (json_von(d) or {}).get("gedrosselt"):   # der Dienst antwortet, aber nur mit dem letzten Stand
            t.p(k, False, f"{name}: Abfragegrenze von tado erreicht (alte Werte)")
            continue
        text = {200: f"{name}: in Ordnung", 409: f"{name}: Anmeldung beim Anbieter erneuern (auf der Seite neu verbinden)",
                429: f"{name}: Zugang gerade gesperrt (zu viele Fehlversuche)", 401: f"{name}: Passwort passt nicht"}.get(c, f"{name}: Fehler beim Anbieter")
        t.p(k, c == 200, text)


def schluessel_pruefen(t, s4):
    """Schlüssel, mit dem Cloudflare die Abläufe anstößt: Der Speicher-Dienst meldet, wenn er in den nächsten 3 Wochen abläuft."""
    c, _, d = s4
    bald = (json_von(d) or {}).get("schluesselBald") if c == 200 else None
    if isinstance(bald, bool):   # fehlt: Ablauf nicht bekannt (oder Schlüssel ohne Ablauf)
        t.p("schluessel", not bald, "Schlüssel des Zeitgebers läuft bald ab (ANSTOSS_TOKEN bei GitHub erneuern)" if bald else "Schlüssel des Zeitgebers gilt noch länger")


def fahrplan_pruefen(t, soll, s4, jetzt):
    """Soll-Fahrplan der S4 (data/s4-soll.json, wöchentlich vom MVV): reicht er noch eine Woche, und kennt ihn der Zähler?"""
    c, _, d = soll
    tage = (json_von(d) or {}).get("tage") if c == 200 else None
    in7 = (jetzt.astimezone(ZoneInfo("Europe/Berlin")).date() + timedelta(days=7)).isoformat()
    if not isinstance(tage, dict) or not tage.get(in7):
        t.p("fahrplan", False, "Soll-Fahrplan der S4 veraltet (Ablauf „Soll-Fahrplan der S4 holen“ prüfen)")
        return
    c2, _, d2 = s4
    so = (json_von(d2) or {}).get("soll") if c2 == 200 else None
    if not isinstance(so, dict) or not so.get("version"):
        t.p("fahrplan", False, "S4-Zähler kennt den Soll-Fahrplan nicht")
        return
    # der Zähler holt ihn stündlich von der Seite: Stand von heute und zuletzt vor höchstens gut einem Tag geholt
    # (fährt laut Soll heute gar keine S4, etwa bei einer Vollsperrung, hat auch der Zähler keinen Tag „heute“)
    g, heute = so.get("geholt"), jetzt.astimezone(ZoneInfo("Europe/Berlin")).date().isoformat()
    ok = (so.get("heute") is True or not tage.get(heute)) and isinstance(g, (int, float)) and jetzt.timestamp() * 1000 - g < 26 * 3600e3
    t.p("fahrplan", ok, "Soll-Fahrplan der S4 aktuell" if ok else "S4-Zähler holt den Soll-Fahrplan nicht mehr")


def db_pruefen(t, soll, s4, jetzt):
    """Reserve-Echtzeit der DB für den S4-Zähler (Fahrten ohne Echtzeit der MVG): zuletzt vor höchstens 2 h geholt?"""
    c, _, d = s4
    db = (json_von(d) or {}).get("db") if c == 200 else None
    jung = lambda x, h: isinstance(x, (int, float)) and jetzt.timestamp() * 1000 - x < h * 3600e3
    echt = jung(db.get("ok"), 2) if isinstance(db, dict) else False
    # ohne den Fahrplan der DB (S4 Richtung Innenstadt) lässt sich keine Fahrt zuordnen; nachts ist er leer, daher großzügig.
    # Fährt laut Soll in den letzten 23 h und der nächsten halben Stunde keine S4 (Vollsperrung), genügt ein gelungener
    # (leerer) Abruf – in diesem Fenster hätte der Zähler sonst einen Fahrplan mit S4 geholt.
    plan = jung(db.get("plan"), 26) if isinstance(db, dict) else False
    if not plan and isinstance(db, dict) and jung(db.get("abruf"), 3):
        c3, _, d3 = soll
        tage = (json_von(d3) or {}).get("tage") if c3 == 200 else None
        heute = jetzt.astimezone(ZoneInfo("Europe/Berlin")).date()
        s = jetzt.timestamp()
        tag = lambda d: (lambda v: v if isinstance(v, list) else [])(tage.get(d.isoformat()))
        soll = [x[0] * 60 for d in (heute - timedelta(days=1), heute, heute + timedelta(days=1)) for x in tag(d)
                if isinstance(x, list) and x and isinstance(x[0], (int, float))] if isinstance(tage, dict) else []
        plan = isinstance(tage, dict) and not any(s - 23 * 3600 <= z <= s + 1800 for z in soll)
    t.p("dbecht", echt and plan, "Echtzeit der DB (Reserve des S4-Zählers) erreichbar" if echt and plan
        else "S4-Zähler bekommt keine Echtzeit der DB (Reserve) mehr" if not echt else "S4-Zähler bekommt den Fahrplan der DB (Reserve) nicht mehr")


def datenstand_pruefen(t, seite, repo, jetzt):
    """Datenstand der öffentlichen Quellen (data/quellen.json): je Quelle, die nicht grün ist, ein Punkt mit neutralem Text –
    Stufe und Text nach derselben Regel wie die Seite (scripts/datenstand.py). Gelesen wird zuerst der Stand im Projekt
    (der Zählauftrag speichert alle 15 min, veröffentlicht wird nur etwa alle 2,5 h), sonst die veröffentlichte Fassung."""
    alle = None
    for url in ([f"https://raw.githubusercontent.com/{repo}/main/data/quellen.json"] if repo else []) + [seite + "data/quellen.json"]:
        c, _, d = holen(url)
        alle = datenstand.lesen(d) if c == 200 else None     # wie die Seite: nur brauchbare Einträge mit gültigem Schlüssel
        if alle:
            break
    if not alle:
        t.p("datenstand", False, "Datenstand der Quellen fehlt oder ist nicht lesbar")
        return
    auffaellig = datenstand.bewerten(alle, jetzt)
    for k, _, text in auffaellig:
        t.p("daten-" + k, False, text)
    if not auffaellig:
        t.p("datenstand", True, "Datenquellen aktuell")


def main():
    jetzt = datetime.now(timezone.utc)
    if os.environ.get("SELBSTTEST_ANLASS") == "zeitplan" and OUT.exists():
        a = alter_h((json_von(OUT.read_text(encoding="utf-8")) or {}).get("t"), jetzt)
        if a is not None and a < 20:
            print("Selbsttest: letzter Test ist jünger als 20 Stunden – nichts zu tun")
            return 0
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    besitzer, _, name = repo.partition("/")
    seite = os.environ.get("SELBSTTEST_SEITE") or f"https://{besitzer.lower()}.github.io/{name}/"
    herkunft = re.match(r"https://[^/]+", seite).group(0)
    t = Test()
    dienste = seite_pruefen(t, seite, jetzt)
    ablauf_pruefen(t, repo, os.environ.get("GH_TOKEN", ""), jetzt)
    # Stand des S4-Zählers und Soll-Fahrplan je einmal holen – drei Prüfpunkte lesen daraus
    u = dienste.get("daten")
    s4 = holen(u + "/s4", {"Origin": herkunft}) if u else (0, {}, b"")
    dienste_pruefen(t, dienste, herkunft, jetzt, s4)
    soll = holen(seite + "data/s4-soll.json")
    schluessel_pruefen(t, s4)
    fahrplan_pruefen(t, soll, s4, jetzt)
    db_pruefen(t, soll, s4, jetzt)
    datenstand_pruefen(t, seite, repo, jetzt)
    ok = all(p["ok"] for p in t.punkte)
    if os.environ.get("GITHUB_OUTPUT"):   # nur ein echter Test bewertet den Lauf (ein übersprungener meldet nichts doppelt)
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
            f.write("geprueft=1\n")
    OUT.write_text(json.dumps({"t": jetzt.strftime("%Y-%m-%dT%H:%M:%SZ"), "ok": ok, "punkte": t.punkte}, ensure_ascii=False, separators=(",", ":")) + "\n",
                   encoding="utf-8")
    print(f"Selbsttest: {sum(p['ok'] for p in t.punkte)} von {len(t.punkte)} in Ordnung")
    for p in t.punkte:
        if not p["ok"]:
            print("  ✗ " + p["text"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
