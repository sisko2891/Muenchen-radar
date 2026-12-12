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
- Dependabot (.github/dependabot.yml) deckt Actions, werkzeug/ und alle Paketlisten ab, jeweils mit Wartezeit.

Bewusst ohne YAML-Bibliothek (die Prüfläufe installieren nur das Nötigste): Die Abläufe sind einheitlich eingerückt
(Aufträge 2, Schritte 6 Leerzeichen); ein abweichend eingerückter Ablauf fällt als „keine Aufträge erkannt“ auf."""
import re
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
