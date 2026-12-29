# Quellen der Panorama-Bilder

Hier entstehen die Bilder `img/pano-….webp` hinter der Seite (Beschreibung, Datenquellen und Pflichtangaben: `README.md`, Abschnitt „Panorama“). Der Ordner gehört nicht zur Webseite, und kein Ablauf führt ihn aus – gebraucht wird er nur, wenn sich an den Bildern etwas ändern soll.

**Werkzeug:** Python 3.13 mit `bpy` 5.3.1 (Blender als Python-Paket), `numpy`, `scipy`, `pillow`, `rasterio`, `pyproj` und `openexr`. Daten und Zwischenstände liegen in `panorama/zwischen/` (nicht im Projekt, rund 7 GB).

| Schritt | Befehl | Ergebnis (in `zwischen/`) |
|---|---|---|
| 1. Daten holen | `python holen.py` | `daten/…`, `s2.npy` (Satellitenbild der Alpen) |
| 2. Raster | `python raster.py` | Oberfläche, Luftbild, Gelände (`dom`, `dop`, `dgm`, für den Olympiapark mit `oly_`), `alpen_dem.npy`, `ortho_….jpg` |
| 3. Häuser | `python haeuser.py gml 690_5334 692_5334 690_5332 692_5332`, dann `python haeuser.py nah` und `python haeuser.py mitte` | `stadt_nah.npz`, `stadt_mitte.npz` |
| 4. Bäume der Stadt | `python pflanzen.py` | `baeume.npz` |
| 5. Alpen | `python alpen.py geo`, dann `python alpen.py tag morgen abend nacht` | `alpen_<zeit>.npy` |
| 6. Ebenen rechnen | `python rechnen.py <zeit>` für `tag`, `morgen`, `abend`, `nacht`, `grau` | `<zeit>_<fern, nah, oly oder kir>.exr`, Lage der Turmuhren in `uhren.json` |
| 7. Fertige Bilder | `python ausgabe.py tag morgen abend nacht grau nachtgrau`, einmal `python sterne.py` | `img/pano-….webp` |

Zum Ausprobieren weniger Strahlen und nur eine Ebene: `SP=.25 python rechnen.py tag oly`. Mit `ZIEL=<Ordner>` landen die fertigen Bilder woanders, mit `ZWISCHEN=<Ordner>` die Daten und Zwischenstände.

| Datei | Inhalt |
|---|---|
| `haeuser.py` | Gebäudemodell einlesen, Dachfarben, Netz mit Wänden, Fenstern, Dächern, Gauben, Kaminen |
| `stadt.py` | Stadt zusammensetzen, Materialien der Häuser, Standort, weggelassene Häuser |
| `olympiapark.py` | Zeltdach, Olympiaberg, Masten, Bäume |
| `tuerme.py`, `kirchen.py` | Frauenkirche, Rathausturm, Alter Peter, Theatinerkirche und Olympiaturm · Aufstellung, Materialien, Turmuhren |
| `pflanzen.py` | Bäume: finden und bauen |
| `nacht.py` | Flutlicht, Straßenlicht, Lichter der Stadt |
| `alpen.py` | Blick auf die Alpen, Farben, Schatten, Dunst |
| `grund.py`, `netz.py`, `wege.py` | Hilfen: Licht je Tageszeit, Dunst, Kamera · Flächen sammeln · Ordner |

**Neue Bilder, neue Namen:** Die Zahl am Ende (`pano-nah-tag-2.webp`) ist der Satz. Ändern sich Bilder, `SATZ` in `ausgabe.py` erhöhen, dieselbe Zahl in `index.html` (`--p-…`) und `js/skin.js` (`panoBilder`) eintragen und die alten Dateien löschen – sonst zeigt ein Gerät bei schwachem Netz noch das alte Bild. `node pruefung/seite.mjs panorama` merkt, wenn etwas fehlt oder übrig ist.

**Passend halten:** Die Farbverläufe stehen doppelt – in `ausgabe.py` (`himmel`) und als `--verlauf` in `index.html`; `python ausgabe.py css` gibt sie fertig aus. Die oberste Farbe gehört auch in `js/skin.js` (`HIMMEL_FARBE`). Die Wolken sind für genau diesen Verlauf gerechnet. Verschiebt sich eine Turmuhr, gehören die neuen Werte aus `zwischen/uhren.json` in die Zeiger von `#pano` in `index.html`. Größen und Lage der Ebenen auf der Seite: `index.html` (`.pano`) und `js/app/uebersicht.js` (`panoPassen`).
