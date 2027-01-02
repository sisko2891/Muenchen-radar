#!/usr/bin/env python3
"""Veranstaltungen an großen Orten in München -> data/ereignisse.json (für die P+R-Auswertung in scripts/fetch_pr.py und den
Konzerthinweis der Musik-Ansicht, js/app/konzert.js).

Quellen – jede mit eigenem Stand; fällt eine aus oder liefert sie plötzlich nichts mehr (keine Termine, obwohl von ihr
künftige bekannt waren), bleibt ihr letzter Stand. Eine gültige Antwort ohne Termine ist sonst ein Erfolg (Sommerpause,
neue Saison noch nicht eingetragen):
  fussball     OpenLigaDB (frei, ODbL): Heimspiele des FC Bayern in Bundesliga, DFB-Pokal und Champions League (Allianz
               Arena). Der Wettbewerb „ucl2026“ ist ein Duplikat mit Platzhaltern und bleibt außen vor, ebenso Endspiele
               an neutralen Orten. Stehen alle Spiele eines Bundesliga-Spieltags (bis 32) zur selben Zeit, ist die Zeit ein
               Platzhalter -> „uhrzeit_offen“ (am 33./34. Spieltag wird wirklich gleichzeitig gespielt); geprüft je Saison
               der Spiele (Ende Juni stehen schon Spiele der neuen Saison in der Liste).
  eishockey    OpenLigaDB: Heimspiele von Red Bull München (DEL) im SAP Garden
  olympiapark  Veranstaltungsliste auf olympiapark.de (JSON-LD), höchstens SEITEN Seiten: Olympiahalle, Kleine Olympiahalle,
               Olympiastadion, SAP Garden; Dauereinträge (länger als DAUER Tage) und Einträge ohne diese Orte entfallen –
               mehrtägige Shows und Turniere in den Hallen bleiben (parkweite Dauereinträge haben einen anderen Ort)
  wiesn        berechnet (dieselbe Regel wie js/katzinger.js)
  hand         data/ereignisse_hand.json: belegte Termine mit Quelle (Feste, große Arena-Konzerte, große Messen)
Netzquellen werden höchstens alle ABSTAND_H Stunden gefragt (der Vollauf läuft etwa alle 2,5 Stunden). Die Liste behält
Vergangenes HALTEN Tage (die Wirkung eines Events misst fetch_pr.py im Nachhinein) und reicht etwa 2–4 Monate voraus.
Welche P+R-Anlage zu einem Ort gehört, rechnet fetch_pr.py für alle Anlagen gleich aus der Entfernung.

Aufruf:  fetch_ereignisse.py              -> aus dem Netz
         fetch_ereignisse.py --test DIR   -> Quellen aus DIR: fussball_team.json, fussball_bl1_<Saison>.json,
                                             eishockey_del.json, olympiapark_<Seite>.html (Test)
Umgebung (nur Test): EREIGNISSE_OUT (Zielordner statt data/), EREIGNISSE_JETZT (Zeitpunkt, ISO, Ortszeit München)
Datenstand beim Test: QUELLEN_DATEI, sonst EREIGNISSE_OUT/quellen.json, sonst nichts (nie data/quellen.json)
"""
import contextlib, hashlib, html, json, os, re, sys, time, urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import datenstand

DATA = Path(__file__).resolve().parent.parent / "data"
OUT = Path(os.environ.get("EREIGNISSE_OUT") or DATA)
HAND = DATA / "ereignisse_hand.json"
UA = "Mozilla/5.0 (compatible; Datenabruf/1.0)"
TZ = ZoneInfo("Europe/Berlin")
OLDB = "https://api.openligadb.de"
OLYMPIAPARK = "https://www.olympiapark.de/de/veranstaltungen/"
FCB, RBM = 40, 2773             # Mannschaften bei OpenLigaDB: FC Bayern München, Red Bull München
WETTBEWERBE = ("bl1", "dfb", "ucl")
WOCHEN_ZURUECK, WOCHEN_VOR = 4, 20
ABSTAND_H = 6                   # Stunden zwischen zwei Abrufen einer Netzquelle
HALTEN = 400                    # Tage: so lange bleibt Vergangenes in der Liste
SEITEN = 4                      # höchstens so viele Seiten der Veranstaltungsliste des Olympiaparks
VORAUS = 90                     # Tage: weiterblättern nur, bis eine Seite so weit reicht
DAUER = 10                      # Tage: länger laufende Einträge des Olympiaparks sind Dauereinträge (Flohmarkt, Ausstellungen)
ZEITLIMIT = 20
ARTEN = ("fussball", "eishockey", "basketball", "konzert", "fest", "messe", "sonstiges")
# Orte mit Lage (öffentliche Ortssuche der MVG, www.mvg.de/api/bgw-pt/v3/locations, Dezember 2026)
ORTE = {
    "Allianz Arena": (48.218792, 11.624701),
    "Olympiastadion": (48.173105, 11.546486),
    "Olympiahalle": (48.174925, 11.550060),
    "Kleine Olympiahalle": (48.174594, 11.552401),
    "SAP Garden": (48.169891, 11.540987),
    "Theresienwiese": (48.131242, 11.549417),
    "Messe München": (48.133890, 11.697950),     # Mitte zwischen U Messestadt West und dem Parkhaus am Eingang Ost
}
OLYMPIAPARK_ORTE = ("Olympiahalle", "Kleine Olympiahalle", "Olympiastadion", "SAP Garden")
ARENA, HALLE, WIESE = "Allianz Arena", "SAP Garden", "Theresienwiese"     # Orte für Fußball, Eishockey und Wiesn
TEST = Path(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[1] == "--test" else None


def jetzt():
    t = os.environ.get("EREIGNISSE_JETZT")
    return datetime.fromisoformat(t).replace(tzinfo=TZ) if t else datetime.now(TZ)


def iso(t):
    return t.astimezone(TZ).isoformat(timespec="seconds")


def holen(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de"})
    with urllib.request.urlopen(req, timeout=ZEITLIMIT) as r:
        return r.read(5_000_000).decode("utf-8", "replace")


def quelle(url, datei):
    """Antwort einer Quelle – im Test aus DIR/datei"""
    return (TEST / datei).read_text(encoding="utf-8") if TEST else holen(url)


def schreiben(datei, inhalt):
    """erst daneben schreiben, dann umbenennen – ein abgebrochener Lauf hinterlässt keine halbe Datei"""
    datei.parent.mkdir(parents=True, exist_ok=True)
    neu = datei.with_suffix(".neu")
    neu.write_text(json.dumps(inhalt, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    neu.replace(datei)


def lesen(datei, vorgabe):
    try:
        d = json.loads(datei.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else vorgabe
    except (OSError, ValueError):
        return vorgabe


def kennung(*teile):
    return hashlib.sha1("|".join(map(str, teile)).encode("utf-8"), usedforsecurity=False).hexdigest()[:10]   # nur eine kurze Kennung


def eintrag(quelle_name, eid, tag, beginn, ende, ort, titel, art, offen=False):
    ende = ende if ende and ende > tag else None
    return {"id": eid, "tag": tag.isoformat(), "beginn": beginn, "ende": ende.isoformat() if ende else None, "ort": ort,
            "titel": re.sub(r"\s+", " ", titel).strip()[:120], "art": art, "quelle": quelle_name, "uhrzeit_offen": bool(offen)}


def gueltig(e):
    """Eintrag einer früheren Datei noch brauchbar?"""
    try:
        tag = date.fromisoformat(e["tag"])
        return (isinstance(e["id"], str) and isinstance(e["quelle"], str) and e["ort"] in ORTE and isinstance(e["titel"], str)
                and e["art"] in ARTEN and isinstance(e["uhrzeit_offen"], bool)
                and (e["beginn"] is None or (isinstance(e["beginn"], int) and not isinstance(e["beginn"], bool) and 0 <= e["beginn"] < 1440))
                and (e["ende"] is None or date.fromisoformat(e["ende"]) > tag))
    except (KeyError, TypeError, ValueError):
        return False


def letzter_tag(e):
    return date.fromisoformat(e["ende"] or e["tag"])


# ---------- OpenLigaDB ----------
def saison(heute):
    return heute.year if heute.month >= 7 else heute.year - 1


def anstoss(m):
    """Anstoß in Ortszeit: aus der Weltzeit (matchDateTimeUTC), sonst die Ortszeit der Quelle (matchDateTime)"""
    try:
        return datetime.fromisoformat(m["matchDateTimeUTC"].replace("Z", "+00:00")).astimezone(TZ)
    except (KeyError, TypeError, ValueError, AttributeError):
        pass
    try:
        return datetime.fromisoformat(m["matchDateTime"]).replace(tzinfo=TZ)
    except (KeyError, TypeError, ValueError):
        return None


def platzhalter(spiele):
    """Spieltage (Nr. bis 32), an denen alle Spiele zur selben Zeit stehen -> Zeit noch nicht angesetzt"""
    zeiten = {}
    for m in spiele if isinstance(spiele, list) else []:
        g = (m.get("group") or {}).get("groupOrderID") if isinstance(m, dict) else None
        if isinstance(g, int) and g <= 32:
            zeiten.setdefault(g, []).append(m.get("matchDateTime"))
    return {g for g, z in zeiten.items() if len(z) > 1 and len(set(z)) == 1}


def mannschaft(t):
    return str((t or {}).get("teamName") or "").strip() or "Gegner offen"


def saison_von(m, heute):
    """Saison eines Spiels (leagueSeason der Quelle), sonst die laufende"""
    s = m.get("leagueSeason")
    return s if isinstance(s, int) and not isinstance(s, bool) and 2000 <= s <= 2200 else saison(heute)


def fussball(heute):
    team = json.loads(quelle(f"{OLDB}/getmatchesbyteamid/{FCB}/{WOCHEN_ZURUECK}/{WOCHEN_VOR}", "fussball_team.json"))
    if not isinstance(team, list):
        raise ValueError("unerwartete Antwort")
    heim = [m for m in team if isinstance(m, dict) and m.get("leagueShortcut") in WETTBEWERBE and (m.get("team1") or {}).get("teamId") == FCB]
    # Platzhalter je Saison der Bundesliga-Heimspiele: Ende Juni steht der Spielplan der neuen Saison schon in der Liste
    offen = {}
    for s in sorted({saison_von(m, heute) for m in heim if m.get("leagueShortcut") == "bl1"})[-2:]:
        liga = json.loads(quelle(f"{OLDB}/getmatchdata/bl1/{s}", f"fussball_bl1_{s}.json"))
        if not isinstance(liga, list):
            raise ValueError("unerwartete Antwort")
        offen[s] = platzhalter(liga)
    aus = []
    for m in heim:
        ort = m.get("location")
        stadion = str(ort.get("locationStadium") or "") if isinstance(ort, dict) else ""
        if ort is not None and stadion != ARENA:
            continue                                    # Heimrecht, aber anderer Ort
        gruppe = m.get("group") if isinstance(m.get("group"), dict) else {}
        if re.fullmatch(r"\s*(finale|endspiel)\s*", str(gruppe.get("groupName") or ""), re.I) and stadion != ARENA:
            continue                                    # Endspiel an neutralem Ort
        wann = anstoss(m)
        if wann is None:
            continue
        frei = m.get("leagueShortcut") == "bl1" and gruppe.get("groupOrderID") in offen.get(saison_von(m, heute), ())
        eid = f"fussball-{m['matchID']}" if isinstance(m.get("matchID"), int) else "fussball-" + kennung(wann.date(), mannschaft(m.get("team2")))
        aus.append(eintrag("fussball", eid, wann.date(), wann.hour * 60 + wann.minute, None, ARENA,
                           f"{mannschaft(m.get('team1'))} – {mannschaft(m.get('team2'))}", "fussball", frei))
    return aus


def eishockey(heute):
    spiele = json.loads(quelle(f"{OLDB}/getmatchdata/del/{saison(heute)}", "eishockey_del.json"))
    if not isinstance(spiele, list):
        raise ValueError("unerwartete Antwort")
    aus = []
    for m in spiele:
        if not isinstance(m, dict) or (m.get("team1") or {}).get("teamId") != RBM:
            continue
        ort = m.get("location")
        if isinstance(ort, dict) and HALLE.lower() not in str(ort.get("locationStadium") or "").lower():
            continue
        wann = anstoss(m)
        if wann is None:
            continue
        eid = f"eishockey-{m['matchID']}" if isinstance(m.get("matchID"), int) else "eishockey-" + kennung(wann.date(), mannschaft(m.get("team2")))
        aus.append(eintrag("eishockey", eid, wann.date(), wann.hour * 60 + wann.minute, None, HALLE,
                           f"{mannschaft(m.get('team1'))} – {mannschaft(m.get('team2'))}", "eishockey"))
    return aus


# ---------- Olympiapark ----------
def jsonld_events(t):
    """alle schema.org-Events aus den JSON-LD-Blöcken einer Seite (Listen, ItemList, ListItem)"""
    aus = []

    def sammeln(x):
        if isinstance(x, list):
            for y in x:
                sammeln(y)
        elif isinstance(x, dict):
            typ = x.get("@type")
            typen = typ if isinstance(typ, list) else [typ]
            if any(isinstance(y, str) and y.endswith("Event") for y in typen):
                aus.append(x)
            elif "ItemList" in typen:
                sammeln(x.get("itemListElement"))
            elif "ListItem" in typen:
                sammeln(x.get("item"))
            elif "@graph" in x:
                sammeln(x["@graph"])
    for block in re.findall(r"<script\b[^>]*type=[\"']application/ld\+json[\"'][^>]*>(.*?)</script>", t, flags=re.S | re.I):
        try:
            sammeln(json.loads(block))
        except ValueError:
            continue
    return aus


def zeitpunkt(s):
    """„2027-01-13 17:30“, „2027-01-13T17:30:00+01:00“ oder „2027-01-13“ -> (datetime in Ortszeit, mit Uhrzeit?) oder None"""
    if not isinstance(s, str):
        return None
    s = s.strip()
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
            return datetime.fromisoformat(s).replace(tzinfo=TZ), False
        t = datetime.fromisoformat(s.replace(" ", "T", 1).replace("Z", "+00:00"))
        return (t.astimezone(TZ) if t.tzinfo else t.replace(tzinfo=TZ)), True
    except ValueError:
        return None


def art_von(name):
    n = name.lower()
    if re.search(r"basketball|euroleague|\bbbl\b", n):
        return "basketball"
    if re.search(r"eishockey|\bdel\b|red bull münchen", n):
        return "eishockey"
    return "sonstiges"


def olympiapark(heute):
    aus, gesehen = [], set()
    for n in range(1, SEITEN + 1):
        if n > 1 and not TEST:
            time.sleep(1)
        try:
            t = quelle(OLYMPIAPARK if n == 1 else f"{OLYMPIAPARK}?page={n}", f"olympiapark_{n}.html")
        except FileNotFoundError:
            if n == 1:
                raise
            break                                       # (nur im Test: weitere Seiten liegen nicht vor)
        events = jsonld_events(t)
        if not events:
            break
        spaetester = None
        for e in events:
            a, b = zeitpunkt(e.get("startDate")), zeitpunkt(e.get("endDate"))
            if a is None:
                continue
            spaetester = max(spaetester or a[0].date(), a[0].date())
            ort = e.get("location")
            ort = ort[0] if isinstance(ort, list) and ort else ort
            ort = str(ort.get("name") or "") if isinstance(ort, dict) else str(ort or "")
            ort = html.unescape(ort).strip()
            titel = html.unescape(str(e.get("name") or "")).strip()
            if ort not in OLYMPIAPARK_ORTE or not titel:
                continue                                # fehlender oder anderer Ort
            ende = b[0] if b and b[0] >= a[0] else None
            if ende and (ende.date() - a[0].date()).days > DAUER:
                continue                                # Dauereintrag
            if ende and ende.date() > a[0].date() and ende - a[0] < timedelta(hours=24) and ende.hour < 6:
                ende = None                             # ein Abend bis nach Mitternacht
            schluessel = (a[0].date(), ort, titel)
            if schluessel in gesehen:
                continue
            gesehen.add(schluessel)
            aus.append(eintrag("olympiapark", "olympiapark-" + kennung(a[0].date(), ort, titel), a[0].date(),
                               a[0].hour * 60 + a[0].minute if a[1] else None, ende.date() if ende else None, ort, titel, art_von(titel)))
        if spaetester is None or (spaetester - heute).days > VORAUS:
            break
    return aus


# ---------- Wiesn, Hand-Liste ----------
def wiesn(y):
    """vom Samstag nach dem 15. September bis zum ersten Sonntag im Oktober (ist das der 1. oder 2., bis zum 3. Oktober) –
    wie wiesn() in js/katzinger.js"""
    a = date(y, 9, 16)
    while a.weekday() != 5:
        a += timedelta(days=1)
    e = date(y, 10, 1)
    while e.weekday() != 6:
        e += timedelta(days=1)
    return a, date(y, 10, max(3, e.day))


def oktoberfest(heute):
    aus = []
    for y in (heute.year, heute.year + 1):
        a, e = wiesn(y)
        aus.append(eintrag("wiesn", f"wiesn-{y}", a, None, e, WIESE, "Oktoberfest", "fest"))
    return aus


def hand(heute):
    """Einträge der Hand-Liste: {"tag", "ende"?, "beginn"? („HH:MM“), "ort", "titel", "art", "quelle" (Adresse)}"""
    d = json.loads(HAND.read_text(encoding="utf-8"))
    if not isinstance(d, dict) or not isinstance(d.get("liste"), list):
        raise ValueError("unerwarteter Aufbau")
    aus, schief = [], 0
    for x in d["liste"]:
        try:
            tag = date.fromisoformat(x["tag"])
            ende = date.fromisoformat(x["ende"]) if x.get("ende") else None
            beginn = None
            if x.get("beginn"):
                m = re.fullmatch(r"(\d{1,2}):(\d{2})", x["beginn"])
                beginn = int(m.group(1)) * 60 + int(m.group(2))
                if beginn >= 1440:
                    raise ValueError
            if (x["ort"] not in ORTE or x["art"] not in ARTEN or not str(x["titel"]).strip()
                    or not re.match(r"https?://", str(x.get("quelle") or "")) or (ende and ende < tag)):
                raise ValueError
            aus.append(eintrag("hand", "hand-" + kennung(tag, x["ort"], x["titel"]), tag, beginn, ende, x["ort"], str(x["titel"]), x["art"]))
        except (KeyError, TypeError, ValueError, AttributeError):
            schief += 1
    if schief:
        print("Hand-Liste: unbrauchbare Einträge übersprungen:", schief)
    return aus


QUELLEN = (("fussball", fussball, True), ("eishockey", eishockey, True), ("olympiapark", olympiapark, True),
           ("wiesn", oktoberfest, False), ("hand", hand, False))


def main():
    zeit = jetzt()
    heute = zeit.date()
    alt = lesen(OUT / "ereignisse.json", {})
    alt_quellen = alt.get("quellen") if isinstance(alt.get("quellen"), dict) else {}
    liste = [e for e in alt.get("liste") or [] if isinstance(e, dict) and gueltig(e)] if isinstance(alt.get("liste"), list) else []
    quellen, gefragt, ausgefallen = {}, 0, 0
    # Datenstand (data/quellen.json): je gefragter Quelle ein Eintrag „ereignisse-<Name>“; die Versuche bleiben offen, bis
    # ereignisse.json geschrieben ist (scheitert das, steht dort kein Erfolg, sondern „intern“)
    with contextlib.ExitStack() as stapel:
        for name, fn, netz in QUELLEN:
            vor = alt_quellen.get(name) if isinstance(alt_quellen.get(name), dict) else {}
            if netz:
                try:
                    frisch = zeit.astimezone(timezone.utc) - datetime.fromisoformat(vor["stand"]).astimezone(timezone.utc) < timedelta(hours=ABSTAND_H)
                except (KeyError, TypeError, ValueError):
                    frisch = False
                if frisch:
                    quellen[name] = {"stand": vor["stand"], "ok": bool(vor.get("ok"))}
                    print(f"{name}: zuletzt vor weniger als {ABSTAND_H} h gefragt – letzter Stand bleibt")
                    continue
                gefragt += 1
            abruf = stapel.enter_context(datenstand.Abruf("ereignisse-" + name, zeit, OUT, test=TEST is not None))
            try:
                neu = [e for e in fn(heute) if gueltig(e)]
                # keine Termine: verdächtig nur, wenn von dieser Quelle künftige bekannt waren (sonst Sommerpause o. Ä.)
                if not neu and any(e["quelle"] == name and letzter_tag(e) >= heute for e in liste):
                    raise datenstand.Leer("keine Einträge")
                abruf.ok(anzahl=len(neu))
            except Exception as e:
                print(f"{name}: nicht lesbar ({type(e).__name__}) – letzter Stand bleibt")
                quellen[name] = {"stand": iso(zeit), "ok": False}
                ausgefallen += 1
                abruf.ausnahme(e)
                continue
            ids = {e["id"] for e in neu}
            # Vergangenes dieser Quelle bleibt (für die Wirkungsmessung), Künftiges ersetzt der neue Stand
            liste = [e for e in liste if e["quelle"] != name or (e["id"] not in ids and letzter_tag(e) < heute)] + neu
            quellen[name] = {"stand": iso(zeit), "ok": True}
            print(f"{name}: {len(neu)} Einträge")
        eindeutig = {}
        for e in liste:
            if (heute - letzter_tag(e)).days <= HALTEN:
                eindeutig[e["id"]] = e
        liste = sorted(eindeutig.values(), key=lambda e: (e["tag"], -1 if e["beginn"] is None else e["beginn"], e["ort"], e["titel"], e["id"]))
        orte = {k: {"lat": v[0], "lon": v[1]} for k, v in ORTE.items()}
        if not gefragt and alt.get("liste") == liste and alt.get("orte") == orte:
            print("nichts Neues – nichts geschrieben")
        else:
            schreiben(OUT / "ereignisse.json", {"v": 1, "stand": iso(zeit), "quellen": quellen, "orte": orte, "liste": liste})
            print("gespeichert:", len(liste), "Ereignisse, davon künftig", sum(1 for e in liste if letzter_tag(e) >= heute))
    if ausgefallen:
        raise SystemExit(f"{ausgefallen} Quelle(n) ausgefallen – ihr letzter Stand bleibt")


if __name__ == "__main__":
    main()
