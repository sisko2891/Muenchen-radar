"""Abläufe (.github/workflows/*.yml) statisch prüfen – Rechte nach dem Grundsatz „so wenig wie nötig“:

- jeder Checkout ohne gespeicherte Zugangsdaten (persist-credentials: false),
- jede fremde Action auf eine volle Commit-Prüfsumme festgelegt,
- in Aufträgen mit Schreibrecht fürs Projekt (contents: write) bekommt den Schlüssel (github.token) nur ein Schritt, der
  speichert („speichern“ im Namen) oder nur gh/git aufruft – nie ein Schritt, der Projektcode ausführt (Python, Node,
  scripts/, werkzeug/) oder weitere Secrets bekommt,
- der Selbsttest (scripts/selbsttest.py, spricht mit allen Diensten) läuft ohne Schreibrecht,
- Auslöser „push“ nur für main (sonst lösten die Zweige von Dependabot Veröffentlichungen aus), nie pull_request_target,
- Abläufe für Pull Requests ohne Schreibrecht und ohne Geheimnisse, jeder Auftrag nur für Pull Requests aus dem Projekt
  selbst, und ein Pull Request bricht keinen Lauf auf main ab,
- Dependabot (.github/dependabot.yml) deckt Actions, werkzeug/ und alle Paketlisten ab, jeweils mit Wartezeit,
- Dienste und Termine laufen in einem eigenen Auftrag ohne Schreibrecht; nur er bekommt Geheimnisse, und nur ein Start von
  Hand umgeht die Abrufzeiten,
- Datenstand (data/quellen.json): jeder Auftrag, der ein eintragendes Skript startet, speichert die Datei danach; der Vollauf
  veröffentlicht sie, holt sie nie von FETCH_HEAD; der Zählauftrag holt sie genau einmal, vor seinem ersten Skript; der
  Fahrplan speichert auch nach einem gescheiterten Abruf (und wird erst danach rot).

Bewusst ohne YAML-Bibliothek (die Prüfläufe installieren nur das Nötigste): Die Abläufe sind einheitlich eingerückt
(Aufträge 2, Schritte 6 Leerzeichen); ein abweichend eingerückter Ablauf fällt als „keine Aufträge erkannt“ auf."""
import hashlib
import json
import os
import re
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

WURZEL = Path(__file__).resolve().parents[2]
ABLAEUFE = WURZEL / ".github" / "workflows"
TOKEN = re.compile(r"\$\{\{\s*(github\.token|secrets\.GITHUB_TOKEN)\s*\}\}")
SECRET = re.compile(r"\$\{\{\s*secrets\.(?!GITHUB_TOKEN\b)\w+")
CODE = re.compile(r"\bpython3?\b|\bnode\b|\bnpm\b|\bnpx\b|scripts/|werkzeug/|\./")


def zerlegen(text):
    """-> (Schreibrecht oben, [{name, schreibt, schritte: [{name, text}]}])"""
    zeilen = text.splitlines()
    oben, jobs, i = [], [], 0
    while i < len(zeilen) and zeilen[i] != "jobs:":
        oben.append(zeilen[i]); i += 1
    oben_text = "\n".join(oben)
    m = re.search(r"^permissions:\n((?:[ \t]+.*\n?)*)", oben_text, re.M)
    oben_schreibt = bool(m and re.search(r"^\s+contents:\s*write\b", m.group(1), re.M))
    job = None
    for z in zeilen[i + 1:]:
        if re.match(r"^\S", z):                    # nächster Schlüssel oben: Aufträge zu Ende
            break
        k = re.match(r"^  ([\w-]+):\s*(#.*)?$", z)
        if k:
            job = {"name": k.group(1), "kopf": [], "schritte": []}
            jobs.append(job)
            continue
        if job is None:
            continue
        if re.match(r"^      - ", z):
            job["schritte"].append([z])
        elif job["schritte"] and (z.startswith("        ") or not z.strip()):
            job["schritte"][-1].append(z)
        else:
            job["kopf"].append(z)
    aus = []
    for j in jobs:
        kopf = "\n".join(j["kopf"])
        m = re.search(r"^    permissions:[ \t]*(\S.*)?\n((?:      .*\n?)*)", kopf + "\n", re.M)
        if m:
            schreibt = (m.group(1) or "").strip() == "write-all" or bool(re.search(r"^\s+contents:\s*write\b", m.group(2), re.M))
        else:
            schreibt = oben_schreibt
        schritte = []
        for s in j["schritte"]:
            t = "\n".join(s)
            n = re.search(r"^\s+(?:- )?name:\s*(.+)$", t, re.M)
            schritte.append({"name": n.group(1).strip() if n else "", "text": t})
        aus.append({"name": j["name"], "schreibt": schreibt, "kopf": kopf, "schritte": schritte})
    return oben_schreibt, aus


GLEICHES_PROJEKT = "github.event.pull_request.head.repo.full_name == github.repository"


def ausloeser(text):
    """-> {Auslöser: eingerückter Block darunter} aus „on:“ (nur Blockform)"""
    m = re.search(r"^on:[ \t]*\n((?:[ \t]+.*\n|[ \t]*\n)*)", text + "\n", re.M)
    aus, name = {}, None
    for z in (m.group(1).splitlines() if m else []):
        k = re.match(r"^  ([\w-]+):", z)
        if k:
            name = k.group(1); aus[name] = []
        elif name and z.startswith("    "):
            aus[name].append(z)
    return {k: "\n".join(v) for k, v in aus.items()}


def verstoesse_ausloeser(text, jobs):
    v = []
    if re.search(r"^on:[ \t]*[^\s#]", text, re.M):
        return ["Auslöser in Kurzform (on: …) – nicht prüfbar, bitte als Block schreiben"]
    a = ausloeser(text)
    if "push" in a and (not re.search(r"^\s+branches:\s*\[\s*main\s*\]\s*$", a["push"], re.M)
                        or re.search(r"^\s+(tags|branches-ignore|tags-ignore):", a["push"], re.M)):
        v.append("push nicht nur für main (Zweige von Dependabot lösten den Ablauf aus)")
    if "pull_request_target" in a or "workflow_run" in a:
        v.append("pull_request_target/workflow_run: fremder Code liefe mit Rechten des Projekts")
    if "pull_request" in a:
        if SECRET.search(text) or TOKEN.search(text):
            v.append("Ablauf für Pull Requests bekommt Geheimnisse oder den Schlüssel")
        if re.search(r":[ \t]*write(-all)?\b", text):
            v.append("Ablauf für Pull Requests mit Schreibrecht")
        for j in jobs:
            if GLEICHES_PROJEKT not in j["kopf"]:
                v.append(f'{j["name"]}: läuft auch für Pull Requests aus fremden Forks')
        g = re.search(r"^concurrency:\n((?:[ \t]+.*\n?)*)", text, re.M)
        if g and re.search(r"cancel-in-progress:\s*true", g.group(1)) and "github.ref" not in g.group(1):
            v.append("ein Pull Request bricht Läufe auf main ab (Gruppe ohne github.ref)")
    return v


def verstoesse(text):
    """Liste der Verstöße (leer = in Ordnung)."""
    v = []
    _, jobs = zerlegen(text)
    if not jobs:
        return ["keine Aufträge erkannt"]
    v += verstoesse_ausloeser(text, jobs)
    for j in jobs:
        for s in j["schritte"]:
            t, wer = s["text"], f'{j["name"]}/{s["name"] or "ohne Namen"}'
            u = re.search(r"uses:\s*([^\s#]+)", t)
            if u and not u.group(1).startswith("./"):
                if not re.search(r"@[0-9a-f]{40}$", u.group(1)):
                    v.append(f"{wer}: Action nicht auf eine Prüfsumme festgelegt")
                if u.group(1).startswith("actions/checkout@") and not re.search(r"persist-credentials:\s*false", t):
                    v.append(f"{wer}: Checkout behält Zugangsdaten")
            if j["schreibt"] and TOKEN.search(t):
                if "speichern" not in s["name"].lower():
                    run = t.split("run:", 1)[1] if "run:" in t else ""
                    if CODE.search(run):
                        v.append(f"{wer}: Schlüssel mit Schreibrecht in einem Schritt, der Projektcode ausführt")
                if SECRET.search(t):
                    v.append(f"{wer}: Schlüssel mit Schreibrecht zusammen mit weiteren Secrets")
            if j["schreibt"] and "scripts/selbsttest.py" in t:
                v.append(f"{wer}: Selbsttest mit Schreibrecht")
    return v


# so sah der Selbsttest vorher aus (gekürzt): Test und Speichern in einem Auftrag mit Schreibrecht
ALT = """name: Selbsttest
permissions:
  contents: read
jobs:
  pruefen:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      actions: read
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Seite und Dienste prüfen
        env:
          GH_TOKEN: ${{ github.token }}
          LICHT_PASS: ${{ secrets.LICHT_PASS }}
        run: python3 scripts/selbsttest.py
      - name: Ergebnis speichern
        env:
          GH_TOKEN: ${{ github.token }}
        run: werkzeug/git-speichern.sh "Selbsttest"
"""


def dependabot(text):
    """-> [(Art, Ordner, mit Wartezeit)] aus .github/dependabot.yml (einheitlich eingerückt wie dort)"""
    aus = []
    for block in re.split(r"^  - ", text, flags=re.M)[1:]:
        art = re.search(r"^package-ecosystem:\s*(\S+)", block, re.M)
        ordner = re.search(r"^    directory:\s*\"?([^\"\s]+)\"?", block, re.M)
        aus.append((art.group(1) if art else "", ordner.group(1) if ordner else "",
                    bool(re.search(r"^    cooldown:\n\s+default-days:\s*[1-9]", block, re.M))))
    return aus


PR_ALT = """name: x
on:
  push:
    paths: ["js/**"]
  pull_request:
    branches: [main]
permissions:
  contents: write
concurrency:
  group: pruefen
  cancel-in-progress: true
jobs:
  a:
    runs-on: ubuntu-latest
    steps:
      - name: bauen
        env:
          K: ${{ secrets.K }}
        run: echo
"""


# data/ereignisse.json zurück auf HEAD – Index und Arbeitskopie; fehlt sie in HEAD, aus beiden entfernen
EREIGNISSE_ZURUECK = re.compile(r"if git cat-file -e HEAD:data/ereignisse\.json 2>/dev/null; then\s*\n\s*git checkout -q HEAD -- data/ereignisse\.json\s*\n"
                                r"\s*else\s*\n\s*git rm -q --cached --ignore-unmatch data/ereignisse\.json; rm -f data/ereignisse\.json\s*\n\s*fi\b")


def verstoesse_pr(text):
    """Auslastung der P+R-Anlagen und Ereignisse in update.yml: eigene Schritte nach den Bädern im Vollauf („update“) und im
    Zählauftrag („zaehlen“), je mit continue-on-error und Zeitlimit ≤ 3 min, neuester Stand vorher von FETCH_HEAD, gespeichert
    mit neutralem Text, Rohverlauf nicht auf der Seite, Ausfall im Hinweis-Schritt gemeldet; im Zählauftrag
    data/ereignisse.json nach dem Skript und zu Beginn des Speicherns zurück auf HEAD (sie kommt nie in seinen Commit)."""
    v = []
    jobs = {j["name"]: j for j in zerlegen(text)[1]}
    for auftrag in ("update", "zaehlen"):
        schritte = jobs.get(auftrag, {"schritte": []})["schritte"]
        namen = [s["name"] for s in schritte]
        if namen.count("P+R (Auslastung)") != 1:
            v.append(f"{auftrag}: kein eigener Schritt „P+R (Auslastung)“")
            continue
        i = namen.index("P+R (Auslastung)")
        t = schritte[i]["text"]
        if not any(n.startswith("Bäder") for n in namen[:i]):
            v.append(f"{auftrag}: P+R nicht nach den Bädern")
        if not re.search(r"^\s+continue-on-error:\s*true\b", t, re.M):
            v.append(f"{auftrag}: P+R ohne continue-on-error")
        m = re.search(r"^\s+timeout-minutes:\s*(\d+)", t, re.M)
        if not m or not 1 <= int(m.group(1)) <= 3:
            v.append(f"{auftrag}: P+R ohne Zeitlimit bis 3 min")
        for pfad in ("data/pr.json", "data/pr", "data/ereignisse.json"):
            if not re.search(r"git checkout FETCH_HEAD -- " + re.escape(pfad) + r"(\s|$)", t):
                v.append(f"{auftrag}: P+R holt {pfad} nicht von FETCH_HEAD")
        if not re.search(r"\bpython3? scripts/fetch_pr\.py\b", t):
            v.append(f"{auftrag}: P+R startet fetch_pr.py nicht")
        elif auftrag == "zaehlen":
            # die Ereignisse liest der Zählauftrag nur: danach Index und Arbeitskopie zurück auf HEAD (auch wenn das Skript
            # scheitert – der Aufruf darf den Schritt dann nicht vorher beenden), sonst kämen sie in „Auslastung gezählt“
            aufruf = re.search(r"^.*\bpython3? scripts/fetch_pr\.py\b.*$", t, re.M)
            danach = t[aufruf.end():]
            if ("||" not in aufruf.group(0) or "git checkout -q HEAD -- data/ereignisse.json" not in danach
                    or not re.search(r"git rm -q --cached --ignore-unmatch data/ereignisse\.json; rm -f data/ereignisse\.json", danach)):
                v.append("zaehlen: P+R setzt data/ereignisse.json danach nicht auf HEAD zurück (käme in den Commit)")
        speichern = [s["text"] for s in schritte[i + 1:] if "speichern" in s["name"].lower()]
        sp = speichern[0] if speichern else ""
        if auftrag == "zaehlen":
            # und noch einmal zu Beginn des Speicherns, vor jedem git add: Bricht „P+R“ an seinem Zeitlimit ab, entfällt das
            # Zurücksetzen dort, und die geholte Fassung käme sonst in den Commit
            zurueck = EREIGNISSE_ZURUECK.search(sp)
            vorher = [x.start() for x in re.finditer(r"\bgit add\b|git-speichern\.sh", sp)]
            if not zurueck or (vorher and zurueck.start() > min(vorher)):
                v.append("zaehlen: Speichern setzt data/ereignisse.json nicht zuerst auf HEAD zurück (Abbruch von P+R am Zeitlimit)")
        liste = re.search(r"for f in ([^\n;]*);[^\n]*git add", sp)
        dateien = "git add data/pr.json" in sp if auftrag == "zaehlen" else bool(liste and {"pr", "ereignisse"} <= set(liste.group(1).split()))
        if not re.search(r"git add data/pr(\s|$)", sp, re.M) or not dateien:
            v.append(f"{auftrag}: P+R-Dateien werden nicht gespeichert")
    z = jobs.get("zaehlen", {"schritte": []})["schritte"]
    if any("setup-python" in s["text"] for s in z):
        v.append("zaehlen: setup-python (die Skripte brauchen nur die Standardbibliothek)")
    if not any('git-speichern.sh "Auslastung gezählt"' in s["text"] for s in z):
        v.append("zaehlen: Commit-Text nicht „Auslastung gezählt“")
    u = jobs.get("update", {"schritte": []})["schritte"]
    namen = [s["name"] for s in u]
    if "Ereignisse (für P+R)" not in namen or "P+R (Auslastung)" not in namen or namen.index("Ereignisse (für P+R)") > namen.index("P+R (Auslastung)"):
        v.append("update: Schritt „Ereignisse (für P+R)“ fehlt oder steht nicht vor P+R")
    else:
        t = u[namen.index("Ereignisse (für P+R)")]["text"]
        if "needs.takt.outputs.frisch != '1'" not in t or not re.search(r"^\s+continue-on-error:\s*true\b", t, re.M) or "scripts/fetch_ereignisse.py" not in t:
            v.append("update: Ereignisse ohne Bedingung „frisch“, continue-on-error oder Skript")
    seite = [s["text"] for s in u if s["name"] == "Seite zusammenstellen"]
    if not seite or not re.search(r"^\s+rm -rf _site/data/pr(\s|$)", seite[0], re.M):
        v.append("update: Rohverlauf der P+R-Auslastung käme auf die Seite")
    hinweis = [s["text"] for s in u if s["name"] == "Hinweis auf ausgefallene Nebenquellen"]
    if not hinweis or "steps.pr.outcome == 'failure'" not in hinweis[0] or "steps.ereignisse.outcome == 'failure'" not in hinweis[0]:
        v.append("update: Ausfall von P+R oder Ereignissen nicht im Hinweis")
    return v


# ---------- Dienste und Termine (Auftrag „privat“)
NUR_VON_HAND = "${{ inputs.anlass == 'hand' && '1' || '0' }}"


def verstoesse_privat(text):
    """update.yml: Dienste und Termine nur im Auftrag „privat“ – ohne Schreibrecht, nacheinander (beide schreiben denselben
    internen Verlauf), eigene Warteschlange, sofortiger Abruf nur von Hand, ein Fehlschlag färbt den Lauf rot; die anderen
    Aufträge bekommen keine Geheimnisse."""
    jobs = {j["name"]: j for j in zerlegen(text)[1]}
    v = [f"{n}: bekommt Geheimnisse" for n, j in jobs.items() if n != "privat" and SECRET.search("\n".join([j["kopf"], *(s["text"] for s in j["schritte"])]))]
    v += [f"{n}: ruft Dienste oder Termine ab" for n, j in jobs.items() if n != "privat" and any(re.search(r"fetch_(privat|kalender)\.py", s["text"]) for s in j["schritte"])]
    j = jobs.get("privat")
    if not j:
        return v + ["privat: Auftrag fehlt"]
    if j["schreibt"] or re.search(r":[ \t]*write(-all)?\b", j["kopf"]) or any(TOKEN.search(s["text"]) for s in j["schritte"]):
        v.append("privat: Schreibrecht oder Schlüssel fürs Projekt")
    if not re.search(r"^    if: needs\.takt\.outputs\.privat == '1'$", j["kopf"], re.M):
        v.append("privat: startet nicht nach dem Takt")
    if not re.search(r"^      group: privat$", j["kopf"], re.M) or not re.search(r"^      cancel-in-progress: false$", j["kopf"], re.M):
        v.append("privat: ohne eigene Warteschlange (zwei Läufe gleichzeitig verlören den Verlauf)")
    abruf = [(m.group(1), i, s["text"]) for i, s in enumerate(j["schritte"]) for m in [re.search(r"\bpython scripts/fetch_(privat|kalender)\.py$", s["text"], re.M)] if m]
    if [a for a, _, _ in abruf] != ["privat", "kalender"]:
        return v + ["privat: Dienste und Termine nicht genau einmal nacheinander"]
    for a, _, t in abruf:
        if f"          PRIVAT_SOFORT: {NUR_VON_HAND}\n" not in t + "\n":
            v.append(f"privat: fetch_{a}.py ruft nicht nur von Hand sofort ab")
        if not re.search(r"^        continue-on-error:\s*true\b", t, re.M):
            v.append(f"privat: fetch_{a}.py ohne continue-on-error")
    ids = [m.group(1) for _, _, t in abruf for m in [re.search(r"^        id:\s*([\w-]+)", t, re.M)] if m]
    ende = j["schritte"][-1]["text"]
    if len(ids) != 2 or len(j["schritte"]) - 1 <= abruf[-1][1] or not all(f"steps.{i}.outcome == 'failure'" in ende for i in ids) or not re.search(r"\bexit 1\b", ende):
        v.append("privat: gescheiterter Abruf färbt den Lauf nicht rot")
    return v


def takt_schritt(text):
    """Skript des Schritts „Takt bestimmen“ aus update.yml"""
    t = next(s["text"] for j in zerlegen(text)[1] if j["name"] == "takt" for s in j["schritte"] if s["name"] == "Takt bestimmen")
    zeilen = t.split("        run: |\n", 1)[1].split("\n")
    return "\n".join(z[10:] for z in zeilen)


def takt(p, skript, faelle, alt_min=None):
    """„Takt bestimmen“ in bash laufen lassen; faelle: [{Umgebung}] -> [{Ausgabe: Wert}]; je acht Fälle nebeneinander (schnell)"""
    with p.ordner() as d:
        (d / "data").mkdir()
        if alt_min is not None:
            stand = datetime.now(timezone.utc) - timedelta(minutes=alt_min)
            (d / "data" / "programm.json").write_text(json.dumps({"stand": stand.strftime("%Y-%m-%dT%H:%M:%SZ")}), encoding="utf-8")
        (d / "takt.sh").write_text(skript, encoding="utf-8")
        (d / "alle.sh").write_text("".join(
            " ".join(f"{k}='{w}'" for k, w in {"GEPLANT": 0, "PUSH": 0, "ZAEHLEN": 0, "IMMER": 0, "GITHUB_OUTPUT": f"aus{i}", **f}.items())
            + f" bash -eo pipefail takt.sh > /dev/null || echo fehler=1 >> aus{i} &\n" + "wait\n" * (i % 8 == 7) for i, f in enumerate(faelle)) + "wait\n", encoding="utf-8")
        subprocess.run(["bash", "alle.sh"], cwd=d, check=True, capture_output=True, timeout=120, env={"PATH": os.environ["PATH"], "TZ": "Asia/Tokyo"})
        return [dict(z.split("=", 1) for z in (d / f"aus{i}").read_text(encoding="utf-8").split()) if (d / f"aus{i}").exists() else {} for i in range(len(faelle))]


def takt_pruefen(p, upd):
    """Dienste und Termine: einmal je Stunde in wechselnder Viertelstunde, von Hand immer, bei einem Push nie"""
    p.eq("Abläufe privat: eigener Auftrag, nur dort Geheimnisse, kein Schreibrecht, sofort nur von Hand", verstoesse_privat(upd), [])
    vollauf = sorted({m + ".py" for j in zerlegen(upd)[1] if j["name"] == "update" for s in j["schritte"] for m in ABRUF_SKRIPT.findall(s["text"])})
    p.eq("Abläufe: Skripte des Vollaufs nur mit Standardbibliothek (dort werden keine Pakete installiert)",
         (len(vollauf) >= 8, {n: nur_standard(WURZEL / "scripts" / n) for n in vollauf if nur_standard(WURZEL / "scripts" / n)}, "pip install" in upd.split("\n  update:\n", 1)[1]), (True, {}, False))
    # schiefe Fassungen
    p.eq("Abläufe privat: jeder Anstoß des Zeitgebers riefe sofort ab – fällt auf", verstoesse_privat(upd.replace(NUR_VON_HAND, "${{ github.event_name == 'workflow_dispatch' && inputs.anlass != 'zeitplan' && '1' || '0' }}")),
         ["privat: fetch_privat.py ruft nicht nur von Hand sofort ab", "privat: fetch_kalender.py ruft nicht nur von Hand sofort ab"])
    kopf, rest = upd.split("\n  privat:\n", 1)
    schief = lambda alt, neu: verstoesse_privat(kopf + "\n  privat:\n" + rest.replace(alt, neu, 1))
    p.eq("Abläufe privat: Schreibrecht, gemeinsame Warteschlange, stiller Fehlschlag und Geheimnis im Vollauf fallen auf", [
        schief("    needs: takt\n", "    needs: takt\n    permissions:\n      contents: write\n"), schief("      group: privat\n", "      group: pages\n"),
        schief("steps.dienste.outcome == 'failure' || ", ""), schief("        run: python scripts/fetch_kalender.py\n", "        run: echo\n"),
        verstoesse_privat(upd.replace("      - name: Schulferien Bayern\n", "      - name: Schulferien Bayern\n        env:\n          K: ${{ secrets.REGELN }}\n", 1))], [
        ["privat: Schreibrecht oder Schlüssel fürs Projekt"], ["privat: ohne eigene Warteschlange (zwei Läufe gleichzeitig verlören den Verlauf)"],
        ["privat: gescheiterter Abruf färbt den Lauf nicht rot"], ["privat: Dienste und Termine nicht genau einmal nacheinander"], ["update: bekommt Geheimnisse"]])

    # der Schritt selbst, in bash
    skript = takt_schritt(upd)
    beginn = int(datetime(2031, 3, 29, 4, tzinfo=timezone.utc).timestamp())
    stunden = [beginn + 86400 * tag + 3600 * h for tag in (0, 1, 8) for h in range(19)]     # 4–22 Uhr Weltzeit, auch am Tag der Umstellung
    anstoss = lambda i: {"GEPLANT": 1} if i == 1 else {"ZAEHLEN": 1}                        # :23 „zeitplan“, sonst „zaehlen“
    faelle = [{"JETZT": h + (8 + 15 * i) * 60 + verzug, **anstoss(i)} for verzug in (5, 600) for h in stunden for i in range(4)]
    aus = takt(p, skript, faelle, alt_min=20)
    je = [[a.get("privat") == "1" for a in aus[k:k + 4]] for k in range(0, len(aus), 4)]
    n = len(stunden)
    p.eq("Takt: je Stunde genau ein Lauf mit Diensten und Terminen, auch 10 min verspätet derselbe", (sorted({sum(x) for x in je}), je[:n] == je[n:]), ([1], True))
    soll = [int(hashlib.sha256((datetime.fromtimestamp(h, timezone.utc).strftime("%Y%m%d%H") + "\n").encode()).hexdigest()[:6], 16) % 4 for h in stunden]
    p.eq("Takt: die Viertelstunde wechselt (Prüfsumme aus Tag und Stunde)", ([x.index(True) for x in je[:n]] == soll, sorted(set(soll)), len({tuple(soll[k:k + 19]) for k in (0, 19, 38)})), (True, [0, 1, 2, 3], 3))
    p.eq("Takt: Datenabgleich und Zählen wie bisher (Daten 20 min alt: nichts zu tun)", {json.dumps({k: w for k, w in a.items() if k != "privat"}) for a in aus}, {'{"arbeit": "0"}'})
    t = stunden[0] + 480
    viertel = [{"JETZT": t + 900 * i} for i in range(4)]
    p.eq("Takt: von Hand und bei GitHubs eigenem Zeitplan immer, bei einem Push nie",
         [[a.get("privat") for a in takt(p, skript, [{**f, **art} for f in viertel], alt_min=20)] for art in ({"IMMER": 1}, {"IMMER": 1, "GEPLANT": 1}, {"PUSH": 1})], [["1"] * 4, ["1"] * 4, [None] * 4])
    alt = [takt(p, skript, [{"GEPLANT": 1}, {"PUSH": 1}, {"IMMER": 1}, {"ZAEHLEN": 1}], alt_min=x) for x in (10, 100, 160, None)]
    p.eq("Takt: Vollauf ab gut 2,5 h (geplant), bei Push und von Hand immer; Push kurz nach einem Abgleich nur neu veröffentlichen",
         [[(a.get("arbeit"), a.get("frisch")) for a in x] for x in alt],
         [[("0", None), ("1", "1"), ("1", None), ("0", None)], [("0", None), ("1", None), ("1", None), ("0", None)], [("1", None), ("1", None), ("1", None), ("0", None)], [("1", None), ("1", None), ("1", None), ("0", None)]])


PUFFER = 3          # min, die ein Auftrag über die Summe seiner Schrittlimits hinaus mindestens hat
VORGABE_LIMIT = 360 # min: Limit eines Auftrags ohne eigenes (Vorgabe von GitHub)


def verstoesse_zeit(text):
    """Zeitlimits: In jedem Auftrag mit Schrittlimits bleiben diese zusammen mindestens PUFFER min unter dem Limit des
    Auftrags – sonst bräche er ab, bevor die Schritte ohne eigenes Limit (Speichern, Veröffentlichen) drankommen, obwohl jeder
    Schritt sein eigenes Limit einhält."""
    v = []
    for j in zerlegen(text)[1]:
        schritte = [int(m.group(1)) for s in j["schritte"] for m in [re.search(r"^      (?:- |  )timeout-minutes:\s*(\d+)", s["text"], re.M)] if m]
        if not schritte:
            continue
        m = re.search(r"^    timeout-minutes:\s*(\d+)", j["kopf"], re.M)
        limit = int(m.group(1)) if m else VORGABE_LIMIT
        if sum(schritte) + PUFFER > limit:
            v.append(f'{j["name"]}: Schrittlimits zusammen {sum(schritte)} min, mit {PUFFER} min Puffer über dem Limit des Auftrags ({limit} min)')
    return v


def nur_standard_text(text):
    """Module, die ein Skript lädt und die nicht zur Standardbibliothek gehören"""
    import ast
    import sys
    fremd = set()
    for k in ast.walk(ast.parse(text)):
        namen = [a.name for a in k.names] if isinstance(k, ast.Import) else [k.module] if isinstance(k, ast.ImportFrom) and k.module and not k.level else []
        fremd |= {n.split(".")[0] for n in namen if n.split(".")[0] not in sys.stdlib_module_names}
    return sorted(fremd)


def nur_standard(datei, gesehen=None):
    """wie nur_standard_text; ein eigenes Modul aus demselben Ordner (z. B. datenstand.py) zählt mit seinen eigenen Importen"""
    gesehen = set() if gesehen is None else gesehen
    fremd = set()
    for n in nur_standard_text(datei.read_text(encoding="utf-8")):
        eigen = datei.parent / f"{n}.py"
        if not eigen.is_file():
            fremd.add(n)
        elif n not in gesehen:
            gesehen.add(n)
            fremd |= set(nur_standard(eigen, gesehen))
    return sorted(fremd)


# ---------- Datenstand (data/quellen.json, scripts/datenstand.py)
ABRUF_SKRIPT = re.compile(r"\bpython3? scripts/(\w+)\.py\b")
QUELLEN_HOLEN = re.compile(r"git checkout\b[^\n;|&]*\s--\s+data/quellen\.json")   # von FETCH_HEAD oder zurück auf HEAD
QUELLEN_FETCH = re.compile(r"git checkout FETCH_HEAD -- data/quellen\.json")


def speichert_quellen(t):
    """nimmt der Schritt data/quellen.json in den Commit (einzeln oder in der Liste „for f in …“)?"""
    liste = re.search(r"for f in ([^\n;]*);[^\n]*git add", t)
    return bool(re.search(r"git add data/quellen\.json", t) or (liste and "quellen" in liste.group(1).split()))


def verstoesse_datenstand_speichern(text, schreiber):
    """Jeder Schritt, der ein eintragendes Skript (aus „schreiber“) startet, hat danach im selben Auftrag einen Speicher-Schritt,
    der data/quellen.json mitnimmt – sonst ginge sein Eintrag verloren."""
    v = []
    for j in zerlegen(text)[1]:
        for i, s in enumerate(j["schritte"]):
            for skript in ABRUF_SKRIPT.findall(s["text"]):
                if skript not in schreiber:
                    continue
                sp = [x["text"] for x in j["schritte"][i + 1:] if "speichern" in x["name"].lower()]
                meldung = f'{j["name"]}/{s["name"] or "ohne Namen"}: {skript}.py trägt den Datenstand ein, kein späteres Speichern nimmt data/quellen.json mit'
                if (not sp or not speichert_quellen(sp[0])) and meldung not in v:
                    v.append(meldung)
    return v


def verstoesse_datenstand(text):
    """update.yml: Vollauf speichert und veröffentlicht data/quellen.json (kein Abruf nach dem Speichern, Seite erst danach
    zusammengestellt, nichts holt die Datei von FETCH_HEAD – die Einträge des Zählauftrags führt git zeilenweise zusammen);
    Zählauftrag holt sie von FETCH_HEAD genau einmal, vor seinem ersten Skript (später verwürfe es den eigenen Eintrag der
    Bäder), und speichert sie."""
    v = []
    jobs = {j["name"]: j for j in zerlegen(text)[1]}
    u = jobs.get("update", {"schritte": []})["schritte"]
    namen = [s["name"] for s in u]
    if "Daten speichern" not in namen or "Seite zusammenstellen" not in namen:
        v.append("update: Schritt „Daten speichern“ oder „Seite zusammenstellen“ fehlt")
    else:
        i_sp, i_se = namen.index("Daten speichern"), namen.index("Seite zusammenstellen")
        if not speichert_quellen(u[i_sp]["text"]):
            v.append("update: data/quellen.json wird nicht gespeichert")
        spaet = [s["name"] for s in u[i_sp + 1:] if ABRUF_SKRIPT.search(s["text"])]
        if spaet:
            v.append(f"update: Abruf nach dem Speichern ({', '.join(spaet)}) – sein Datenstand ginge verloren")
        se = u[i_se]["text"]
        if i_se < i_sp:
            v.append("update: Seite wird vor dem Speichern zusammengestellt")
        if not re.search(r"^\s+cp -r [^\n]*\bdata\b[^\n]*_site/", se, re.M) or re.search(r"^\s+(rm|find|mv)\b[^\n]*quellen", se, re.M):
            v.append("update: data/quellen.json käme nicht auf die Seite")
    if any(QUELLEN_HOLEN.search(s["text"]) for s in u):
        v.append("update: Datenstand von FETCH_HEAD oder HEAD geholt (verwürfe die Einträge dieses Laufs)")
    z = jobs.get("zaehlen", {"schritte": []})["schritte"]
    mit = [i for i, s in enumerate(z) if ABRUF_SKRIPT.search(s["text"])]
    if not mit:
        v.append("zaehlen: kein Abruf erkannt")
        return v
    t = z[mit[0]]["text"]
    h, a = QUELLEN_FETCH.search(t), ABRUF_SKRIPT.search(t)
    if not h or h.start() > a.start():
        v.append("zaehlen: Datenstand nicht vor dem ersten Skript von FETCH_HEAD geholt")
    if QUELLEN_HOLEN.search(t, a.start()) or any(QUELLEN_HOLEN.search(s["text"]) for s in z[mit[0] + 1:]):
        v.append("zaehlen: Datenstand später noch einmal geholt (verwürfe den eigenen Eintrag)")
    sp = [s["text"] for s in z[mit[-1] + 1:] if "speichern" in s["name"].lower()]
    if not sp or not speichert_quellen(sp[0]):
        v.append("zaehlen: data/quellen.json wird nicht gespeichert")
    return v


def verstoesse_fahrplan(text):
    """fahrplan.yml: Ein gescheiterter Abruf überspringt das Speichern nicht (continue-on-error, id), data/quellen.json wird
    mitgespeichert, und erst ein Schritt nach dem Speichern färbt den Lauf rot."""
    schritte = [s for j in zerlegen(text)[1] for s in j["schritte"]]
    i = next((k for k, s in enumerate(schritte) if "scripts/fetch_soll.py" in s["text"]), None)
    if i is None:
        return ["fahrplan: Abruf (fetch_soll.py) fehlt"]
    v, t = [], schritte[i]["text"]
    sid = re.search(r"^\s+id:\s*([\w-]+)", t, re.M)
    if not sid or not re.search(r"^\s+continue-on-error:\s*true\b", t, re.M):
        v.append("fahrplan: Abruf ohne id und continue-on-error (ein Fehlschlag überspränge das Speichern)")
    sp = [k for k, s in enumerate(schritte) if k > i and "speichern" in s["name"].lower()]
    if not sp or not speichert_quellen(schritte[sp[0]]["text"]):
        v.append("fahrplan: data/quellen.json wird nicht gespeichert")
    rot = [k for k, s in enumerate(schritte) if sid and f"steps.{sid.group(1)}.outcome == 'failure'" in s["text"] and re.search(r"\bexit 1\b", s["text"])]
    if not rot or (sp and min(rot) < sp[0]):
        v.append("fahrplan: gescheiterter Abruf färbt den Lauf nicht (erst nach dem Speichern) rot")
    return v


def lauf(p):
    p.eq("Abläufe: alter Selbsttest fällt auf (Code, Secrets und Test mit Schreibrecht)", verstoesse(ALT), [
        "pruefen/Seite und Dienste prüfen: Schlüssel mit Schreibrecht in einem Schritt, der Projektcode ausführt",
        "pruefen/Seite und Dienste prüfen: Schlüssel mit Schreibrecht zusammen mit weiteren Secrets",
        "pruefen/Seite und Dienste prüfen: Selbsttest mit Schreibrecht"])
    p.eq("Abläufe: Prüfung erkennt Checkout mit Zugangsdaten und nicht festgelegte Actions", verstoesse(
        "jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n"), [
        "a/ohne Namen: Action nicht auf eine Prüfsumme festgelegt", "a/ohne Namen: Checkout behält Zugangsdaten",
        "a/ohne Namen: Action nicht auf eine Prüfsumme festgelegt"])
    p.eq("Abläufe: Schreibrecht oben gilt für Aufträge ohne eigene Rechte", [j["schreibt"] for j in zerlegen(
        "permissions:\n  contents: write\njobs:\n  a:\n    steps:\n      - run: echo\n  b:\n    permissions:\n      contents: read\n    steps:\n      - run: echo\n")[1]], [True, False])
    p.eq("Abläufe: unsichere Auslöser fallen auf", verstoesse(PR_ALT), [
        "push nicht nur für main (Zweige von Dependabot lösten den Ablauf aus)",
        "Ablauf für Pull Requests bekommt Geheimnisse oder den Schlüssel",
        "Ablauf für Pull Requests mit Schreibrecht",
        "a: läuft auch für Pull Requests aus fremden Forks",
        "ein Pull Request bricht Läufe auf main ab (Gruppe ohne github.ref)"])
    p.eq("Abläufe: pull_request_target und Kurzform fallen auf", [
        verstoesse("on:\n  pull_request_target:\njobs:\n  a:\n    steps:\n      - run: echo\n"),
        verstoesse("on: [push]\njobs:\n  a:\n    steps:\n      - run: echo\n")], [
        ["pull_request_target/workflow_run: fremder Code liefe mit Rechten des Projekts"],
        ["Auslöser in Kurzform (on: …) – nicht prüfbar, bitte als Block schreiben"]])
    dateien = sorted(ABLAEUFE.glob("*.yml"))
    p.wahr("Abläufe vorhanden", len(dateien) >= 5)
    p.eq("Abläufe: Rechte nach dem Grundsatz „so wenig wie nötig“", {d.name: verstoesse(d.read_text(encoding="utf-8")) for d in dateien if verstoesse(d.read_text(encoding="utf-8"))}, {})
    p.wahr("Abläufe: alle mit Auslösern erkannt", all(ausloeser(d.read_text(encoding="utf-8")) for d in dateien))
    pr = [d.name for d in dateien if "pull_request" in ausloeser(d.read_text(encoding="utf-8"))]
    p.eq("Abläufe: nur die Prüfläufe laufen für Pull Requests", pr, ["pruefen.yml"])
    db = dependabot((WURZEL / ".github" / "dependabot.yml").read_text(encoding="utf-8"))
    p.eq("Dependabot: Actions, Werkzeug und Python-Pakete, je mit Wartezeit", sorted(db), [
        ("github-actions", "/", True), ("npm", "/werkzeug", True), ("pip", "/scripts", True)])
    listen = {"/" + f.parent.relative_to(WURZEL).as_posix().lstrip(".")
              for muster in ("package.json", "requirements*.txt") for f in WURZEL.rglob(muster)
              if not {"node_modules", ".git"} & set(f.relative_to(WURZEL).parts)}
    p.eq("Dependabot: jede Paketliste im Projekt ist abgedeckt", sorted(listen - {o for _, o, _ in db}), [])
    sb = zerlegen((ABLAEUFE / "selbsttest.yml").read_text(encoding="utf-8"))[1]
    p.eq("Selbsttest: Prüfen ohne, Speichern mit Schreibrecht", [(j["name"], j["schreibt"]) for j in sb], [("pruefen", False), ("speichern", True)])

    # Zeitlimits: Summe der Schrittlimits + Puffer höchstens das Limit des Auftrags
    p.eq("Abläufe: Schrittlimits zusammen mit 3 min Puffer im Limit ihres Auftrags",
         {d.name: verstoesse_zeit(d.read_text(encoding="utf-8")) for d in dateien if verstoesse_zeit(d.read_text(encoding="utf-8"))}, {})
    p.eq("Abläufe: zu knappes Auftragslimit fällt auf (auch ohne eigenes Limit: 360 min)", verstoesse_zeit(
        "jobs:\n  a:\n    timeout-minutes: 10\n    steps:\n      - name: x\n        timeout-minutes: 5\n        run: echo\n      - timeout-minutes: 3\n        run: echo\n"
        "  b:\n    timeout-minutes: 10\n    steps:\n      - name: y\n        timeout-minutes: 7\n        run: echo\n"
        "  c:\n    steps:\n      - name: z\n        timeout-minutes: 358\n        run: echo\n  d:\n    steps:\n      - run: echo\n"),
        ["a: Schrittlimits zusammen 8 min, mit 3 min Puffer über dem Limit des Auftrags (10 min)",
         "c: Schrittlimits zusammen 358 min, mit 3 min Puffer über dem Limit des Auftrags (360 min)"])

    # P+R-Auslastung und Ereignisse: neue Schritte im Vollauf und im Zählauftrag
    upd = (ABLAEUFE / "update.yml").read_text(encoding="utf-8")
    p.eq("Abläufe P+R: eigene Schritte, Zeitlimit, FETCH_HEAD, Speichern, Commit-Text, Seite, Hinweis", verstoesse_pr(upd), [])
    p.eq("Abläufe P+R: Skripte des Zählauftrags nur mit Standardbibliothek (dort kein setup-python)",
         {n: nur_standard(WURZEL / "scripts" / n) for n in ("fetch_pr.py", "fetch_baeder.py", "fetch_ereignisse.py")},
         {"fetch_pr.py": [], "fetch_baeder.py": [], "fetch_ereignisse.py": []})
    p.eq("Abläufe P+R: Prüfung erkennt fremde Module", nur_standard_text("import json\nimport requests\nfrom bs4 import X\nfrom . import y\n"), ["bs4", "requests"])
    with p.ordner() as d:
        (d / "skript.py").write_text("import json\nimport hilfe\n", encoding="utf-8")
        (d / "hilfe.py").write_text("import os\nimport skript\nimport requests\n", encoding="utf-8")
        (d / "sauber.py").write_text("import hilfe2\n", encoding="utf-8")
        (d / "hilfe2.py").write_text("import zipfile\n", encoding="utf-8")
        p.eq("Abläufe: eigenes Modul zählt mit seinen Importen (auch im Kreis)", [nur_standard(d / "skript.py"), nur_standard(d / "sauber.py")], [["requests"], []])
    # schiefe Fassungen fallen auf
    zaehl_pr = upd.split("\n  zaehlen:\n", 1)
    kaputt = zaehl_pr[0] + "\n  zaehlen:\n" + zaehl_pr[1].replace("timeout-minutes: 3", "timeout-minutes: 9", 1).replace('"Auslastung gezählt"', '"P+R gezählt"')
    p.eq("Abläufe P+R: zu langes Zeitlimit und verräterischer Commit-Text fallen auf", verstoesse_pr(kaputt),
         ["zaehlen: P+R ohne Zeitlimit bis 3 min", "zaehlen: Commit-Text nicht „Auslastung gezählt“"])
    p.eq("Abläufe: Vollauf mit zu knappem Limit (30 min) fällt auf, Zählauftrag mit zu langem P+R-Schritt auch",
         verstoesse_zeit(upd.replace("\n    timeout-minutes: 35\n", "\n    timeout-minutes: 30\n", 1)) + verstoesse_zeit(kaputt), [
        "update: Schrittlimits zusammen 28 min, mit 3 min Puffer über dem Limit des Auftrags (30 min)",
        "zaehlen: Schrittlimits zusammen 13 min, mit 3 min Puffer über dem Limit des Auftrags (10 min)"])
    zaehl = upd.split("\n  zaehlen:\n", 1)
    for name, ersatz in (("ohne Zurücksetzen", lambda t: re.sub(r"\n +# die Ereignisse liest dieser Auftrag nur.*?\n +exit \$rc\n", "\n", t, flags=re.S)),
                         ("Skript beendet den Schritt vorher", lambda t: t.replace("rc=0; python3 scripts/fetch_pr.py || rc=$?", "python3 scripts/fetch_pr.py", 1)),
                         ("nur aus dem Index", lambda t: t.replace("git checkout -q HEAD -- data/ereignisse.json", "git rm -q --cached data/ereignisse.json", 1))):
        p.eq(f"Abläufe P+R: Zählauftrag nimmt die geholten Ereignisse in den Commit ({name})", verstoesse_pr(zaehl[0] + "\n  zaehlen:\n" + ersatz(zaehl[1])),
             ["zaehlen: P+R setzt data/ereignisse.json danach nicht auf HEAD zurück (käme in den Commit)"])
    # … und zu Beginn von „Wert speichern“ noch einmal, vor jedem git add (bricht „P+R“ am Zeitlimit ab, entfällt es dort)
    block = re.search(r"\n( +# zuerst die Ereignisse zurück auf HEAD.*?\n +fi)\n", zaehl[1], re.S)
    p.eq("Abläufe P+R: „Wert speichern“ setzt data/ereignisse.json zuerst zurück (Block gefunden)", bool(block), True)
    block = block.group(1) if block else "\0"
    for name, ersatz in (("ohne Zurücksetzen beim Speichern", lambda t: t.replace("\n" + block, "", 1)),
                         ("Zurücksetzen erst nach git add", lambda t: t.replace("\n" + block, "", 1).replace(
                             "[ -d data/pr ] && git add data/pr\n", "[ -d data/pr ] && git add data/pr\n" + block + "\n", 1)),
                         ("beim Speichern nur aus dem Index", lambda t: t.replace(block, block.replace(
                             "git checkout -q HEAD -- data/ereignisse.json", "git rm -q --cached data/ereignisse.json"), 1))):
        p.eq(f"Abläufe P+R: Abbruch von P+R am Zeitlimit – Ereignisse kämen in den Commit ({name})",
             verstoesse_pr(zaehl[0] + "\n  zaehlen:\n" + ersatz(zaehl[1])),
             ["zaehlen: Speichern setzt data/ereignisse.json nicht zuerst auf HEAD zurück (Abbruch von P+R am Zeitlimit)"])
    kaputt = (upd.replace("          rm -rf _site/data/pr  ", "          true  ").replace("|| steps.pr.outcome == 'failure'", "")
              .replace("            git checkout FETCH_HEAD -- data/pr 2>/dev/null || true\n", "", 1))
    p.eq("Abläufe P+R: Rohverlauf auf der Seite, fehlender Hinweis und fehlendes Holen fallen auf", verstoesse_pr(kaputt),
         ["update: P+R holt data/pr nicht von FETCH_HEAD", "update: Rohverlauf der P+R-Auslastung käme auf die Seite",
          "update: Ausfall von P+R oder Ereignissen nicht im Hinweis"])
    datenstand_pruefen(p, upd, dateien)
    takt_pruefen(p, upd)
    ohne = re.sub(r"\n      - name: P\+R \(Auslastung\)\n(?:        .*\n|[ \t]*\n|      #.*\n)*?(?=      - )", "\n", upd)
    p.eq("Abläufe P+R: fehlende Schritte fallen auf", verstoesse_pr(ohne),
         ["update: kein eigener Schritt „P+R (Auslastung)“", "zaehlen: kein eigener Schritt „P+R (Auslastung)“",
          "update: Schritt „Ereignisse (für P+R)“ fehlt oder steht nicht vor P+R"])


def datenstand_pruefen(p, upd, dateien):
    """Datenstand (data/quellen.json) in den Abläufen – die echten Abläufe in Ordnung, schiefe Fassungen fallen auf"""
    skripte = WURZEL / "scripts"
    schreiber = {f.stem for f in skripte.glob("*.py") if f.stem != "datenstand" and "datenstand.Abruf(" in f.read_text(encoding="utf-8")}
    p.eq("Datenstand: diese Skripte tragen ein", sorted(schreiber), ["fetch_baeder", "fetch_ereignisse", "fetch_ferien", "fetch_germering", "fetch_kino",
                                                                     "fetch_pollen", "fetch_pr", "fetch_programm", "fetch_soll"])
    p.eq("Datenstand: private Abrufe (Dienste, Termine) tragen nichts ein", [n for n in ("fetch_privat.py", "fetch_kalender.py")
                                                                           if "datenstand" in (skripte / n).read_text(encoding="utf-8")], [])
    p.eq("Datenstand: jeder Auftrag mit eintragendem Skript speichert data/quellen.json",
         {d.name: verstoesse_datenstand_speichern(d.read_text(encoding="utf-8"), schreiber) for d in dateien
          if verstoesse_datenstand_speichern(d.read_text(encoding="utf-8"), schreiber)}, {})
    p.eq("Datenstand: Vollauf und Zählauftrag (speichern, veröffentlichen, FETCH_HEAD nur vor dem ersten Skript des Zählauftrags)", verstoesse_datenstand(upd), [])
    fahrplan = (ABLAEUFE / "fahrplan.yml").read_text(encoding="utf-8")
    p.eq("Datenstand: Fahrplan speichert auch nach gescheitertem Abruf, rot erst danach", verstoesse_fahrplan(fahrplan), [])
    p.eq("Datenstand: Skripte des Zählauftrags samt datenstand.py nur mit Standardbibliothek",
         [nur_standard(skripte / n) for n in ("fetch_baeder.py", "fetch_pr.py", "datenstand.py")], [[], [], []])

    # schiefe Fassungen
    vorn, zaehl = upd.split("\n  zaehlen:\n", 1)
    zaehl = "\n  zaehlen:\n" + zaehl
    holen = "            git checkout FETCH_HEAD -- data/quellen.json 2>/dev/null || true\n"
    p.eq("Datenstand: Zählauftrag holt den Datenstand (Zeile gefunden)", zaehl.count(holen), 1)
    pr_holen = "            git checkout FETCH_HEAD -- data/pr.json 2>/dev/null || true\n"
    faelle = [
        ("Vollauf speichert nicht", upd.replace("baeder pr ereignisse quellen; do", "baeder pr ereignisse; do", 1), ["update: data/quellen.json wird nicht gespeichert"]),
        ("Seite ohne Datenstand", upd.replace("          rm -rf _site/data/pr  ", "          rm -f _site/data/quellen.json; rm -rf _site/data/pr  ", 1),
         ["update: data/quellen.json käme nicht auf die Seite"]),
        ("Seite ohne Daten", upd.replace("cp -r index.html sw.js js lib img data fonts _site/", "cp -r index.html sw.js js lib img fonts _site/", 1),
         ["update: data/quellen.json käme nicht auf die Seite"]),
        ("Vollauf holt ihn von FETCH_HEAD", vorn.replace(pr_holen, pr_holen + holen, 1) + zaehl,
         ["update: Datenstand von FETCH_HEAD oder HEAD geholt (verwürfe die Einträge dieses Laufs)"]),
        ("Zählauftrag holt ihn erst bei P+R", vorn + zaehl.replace(holen, "", 1).replace(pr_holen, pr_holen + holen, 1),
         ["zaehlen: Datenstand nicht vor dem ersten Skript von FETCH_HEAD geholt", "zaehlen: Datenstand später noch einmal geholt (verwürfe den eigenen Eintrag)"]),
        ("Zählauftrag holt ihn zweimal", vorn + zaehl.replace(pr_holen, pr_holen + holen, 1),
         ["zaehlen: Datenstand später noch einmal geholt (verwürfe den eigenen Eintrag)"]),
        ("Zählauftrag holt ihn nach dem Skript", vorn + zaehl.replace(holen, "", 1).replace("          python3 scripts/fetch_baeder.py\n",
                                                                                       "          python3 scripts/fetch_baeder.py\n" + holen.replace("            ", "          "), 1),
         ["zaehlen: Datenstand nicht vor dem ersten Skript von FETCH_HEAD geholt", "zaehlen: Datenstand später noch einmal geholt (verwürfe den eigenen Eintrag)"]),
        ("Zählauftrag setzt ihn beim Speichern zurück", vorn + zaehl.replace("          [ -f data/baeder.json ] && git add data/baeder.json\n",
                                                                         "          git checkout -q HEAD -- data/quellen.json\n          [ -f data/baeder.json ] && git add data/baeder.json\n", 1),
         ["zaehlen: Datenstand später noch einmal geholt (verwürfe den eigenen Eintrag)"]),
        ("Zählauftrag speichert nicht", vorn + re.sub(r"\n +\[ -f data/quellen\.json \] && git add data/quellen\.json[^\n]*", "", zaehl, count=1),
         ["zaehlen: data/quellen.json wird nicht gespeichert"]),
    ]
    for name, text, erwartet in faelle:
        p.eq("Datenstand: schief fällt auf – " + name, verstoesse_datenstand(text), erwartet)
    # ein Abruf nach dem Speichern: sein Eintrag käme nie in einen Commit
    nach = upd.replace("      - name: Seite zusammenstellen\n", "      - name: Pollen spät\n        run: python scripts/fetch_pollen.py\n      - name: Seite zusammenstellen\n", 1)
    p.eq("Datenstand: schief fällt auf – Abruf nach dem Speichern", (verstoesse_datenstand(nach), verstoesse_datenstand_speichern(nach, schreiber)),
         (["update: Abruf nach dem Speichern (Pollen spät) – sein Datenstand ginge verloren"],
          ["update/Pollen spät: fetch_pollen.py trägt den Datenstand ein, kein späteres Speichern nimmt data/quellen.json mit"]))
    neu = ("jobs:\n  a:\n    steps:\n      - name: Kino\n        run: python3 scripts/fetch_kino.py\n      - name: Ergebnis speichern\n        run: git add data/kino.json\n"
           "  b:\n    steps:\n      - name: Selbsttest\n        run: python3 scripts/selbsttest.py\n")
    p.eq("Datenstand: schief fällt auf – neuer Ablauf ohne Datenstand im Commit (Selbsttest liest nur)", verstoesse_datenstand_speichern(neu, schreiber),
         ["a/Kino: fetch_kino.py trägt den Datenstand ein, kein späteres Speichern nimmt data/quellen.json mit"])
    for name, text, erwartet in (
            ("ohne continue-on-error", fahrplan.replace("        continue-on-error: true\n        timeout-minutes: 6\n", "        timeout-minutes: 6\n", 1),
             ["fahrplan: Abruf ohne id und continue-on-error (ein Fehlschlag überspränge das Speichern)"]),
            ("speichert den Datenstand nicht", fahrplan.replace("          [ -f data/quellen.json ] && git add data/quellen.json\n", "", 1),
             ["fahrplan: data/quellen.json wird nicht gespeichert"]),
            ("wird nie rot", fahrplan.split("      - name: Ergebnis bewerten\n")[0],
             ["fahrplan: gescheiterter Abruf färbt den Lauf nicht (erst nach dem Speichern) rot"])):
        p.eq("Datenstand: Fahrplan schief – " + name, verstoesse_fahrplan(text), erwartet)
    p.eq("Datenstand: Fahrplan mit zu knappem Auftragslimit fällt auf", verstoesse_zeit(fahrplan.replace("    timeout-minutes: 10\n", "    timeout-minutes: 8\n", 1)),
         ["holen: Schrittlimits zusammen 6 min, mit 3 min Puffer über dem Limit des Auftrags (8 min)"])
