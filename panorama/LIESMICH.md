# Quellen der Panorama-Bilder

Hier entstehen die Bilder `img/pano-….webp` hinter der Seite (Beschreibung, Quelle und Pflichtangaben der Höhendaten: `README.md`, Abschnitt „Panorama“). Der Ordner gehört nicht zur Webseite, und kein Ablauf führt ihn aus – gebraucht wird er nur, wenn sich an den Bildern etwas ändern soll.

**Werkzeug:** Python 3.13 mit `bpy` 5.3.1 (Blender als Python-Paket), `numpy`, `scipy`, `pillow`, `tifffile` und `imagecodecs`. Zwischenstände liegen in `panorama/zwischen/` (nicht im Projekt, rund 0,8 GB).

| Schritt | Befehl | Ergebnis |
|---|---|---|
| 1. Höhendaten holen | `python hoehen.py` | sechs Kacheln Copernicus DEM GLO-30 → `zwischen/dem/alpen.npy` |
| 2. Alpenkette berechnen | `python berge.py` | Blick vom Olympiaturm nach Süden → `zwischen/berge.npz` |
| 3. Dächer, ferne Stadt, Olympiaturm rechnen | `python rechnen.py tag morgen abend grau nacht` | `zwischen/<ebene>_<zeit>.exr` |
| 4. Kirchen rechnen | `python kirchen.py tag morgen abend grau nacht` | `zwischen/kir_<zeit>.exr`, Lage der Turmuhren in `zwischen/uhren.json` |
| 5. Fertige Bilder | `python ausgabe.py tag morgen abend grau nacht`, einmal `python sterne.py` | `img/pano-….webp`, Kontrollbild `zwischen/bild_<zeit>.png` |

Zum Ausprobieren weniger Strahlen: `SP=8 python rechnen.py tag` (Vorgabe 64). Mit `ZIEL=<Ordner>` landen die fertigen Bilder woanders, mit `ZWISCHEN=<Ordner>` die Zwischenstände.

| Datei | Inhalt |
|---|---|
| `bauten.py` | Frauenkirche, Rathausturm, Alter Peter, Theatinerkirche, Olympiaturm, Zeltdach |
| `haeuser.py` | Wohnhäuser und Häuserblöcke |
| `aufbau.py` | was wo steht, Flutlicht, Lage der Turmuhren |
| `szene.py` | Licht und Dunst je Tageszeit, Materialien, Kamera |
| `farbe.py` | Farben, Himmel und Licht der Alpen je Tageszeit |
| `bergbild.py` | Schnee, Fels, Wald und Dunst der Alpen |
| `netz.py`, `wege.py` | Hilfen: Flächen sammeln, Ordner |

**Passend halten:** Der Himmel je Tageszeit steht doppelt – in `farbe.py` und als `--himmel` in `index.html`. Verschiebt sich eine Turmuhr, gehören die neuen Werte aus `zwischen/uhren.json` in die Zeiger von `#pano` in `index.html`. Größen und Lage der Ebenen auf der Seite: `index.html` (`.pano`) und `js/app/uebersicht.js` (`panoPassen`).
