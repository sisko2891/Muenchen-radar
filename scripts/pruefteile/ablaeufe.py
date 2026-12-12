"""Abläufe (.github/workflows/*.yml) statisch prüfen – Rechte nach dem Grundsatz „so wenig wie nötig“:

- jeder Checkout ohne gespeicherte Zugangsdaten (persist-credentials: false),
- jede fremde Action auf eine volle Commit-Prüfsumme festgelegt,
- in Aufträgen mit Schreibrecht fürs Projekt (contents: write) bekommt den Schlüssel (github.token) nur ein Schritt, der
  speichert („speichern“ im Namen) oder nur gh/git aufruft – nie ein Schritt, der Projektcode ausführt (Python, Node,
  scripts/, werkzeug/) oder weitere Secrets bekommt,
- der Selbsttest (scripts/selbsttest.py, spricht mit allen Diensten) läuft ohne Schreibrecht.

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
        aus.append({"name": j["name"], "schreibt": schreibt, "schritte": schritte})
    return oben_schreibt, aus


def verstoesse(text):
    """Liste der Verstöße (leer = in Ordnung)."""
    v = []
    _, jobs = zerlegen(text)
    if not jobs:
        return ["keine Aufträge erkannt"]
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
    dateien = sorted(ABLAEUFE.glob("*.yml"))
    p.wahr("Abläufe vorhanden", len(dateien) >= 5)
    p.eq("Abläufe: Rechte nach dem Grundsatz „so wenig wie nötig“", {d.name: verstoesse(d.read_text(encoding="utf-8")) for d in dateien if verstoesse(d.read_text(encoding="utf-8"))}, {})
    sb = zerlegen((ABLAEUFE / "selbsttest.yml").read_text(encoding="utf-8"))[1]
    p.eq("Selbsttest: Prüfen ohne, Speichern mit Schreibrecht", [(j["name"], j["schreibt"]) for j in sb], [("pruefen", False), ("speichern", True)])
