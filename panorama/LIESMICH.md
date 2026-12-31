# Quellen der Panorama-Bilder

Hier entstehen die Bilder `img/pano-….webp` hinter der Seite (Beschreibung, Fotos und Lizenzen: `README.md`, Abschnitt „Panorama“). Der Ordner gehört nicht zur Webseite, und kein Ablauf führt ihn aus – gebraucht wird er nur, wenn sich an den Bildern etwas ändern soll.

**Werkzeug:** Python 3.13 mit `numpy`, `scipy`, `pillow`, `opencv-python-headless`, `pymatting` und `onnxruntime`. Fotos und Zwischenstände liegen in `panorama/zwischen/` (nicht im Projekt, rund 420 MB).

| Schritt | Befehl | Ergebnis (in `zwischen/`) |
|---|---|---|
| 1. Holen | `python holen.py` | `daten/…`: vier Fotos, vier Himmelsaufnahmen, Netz zum Auffüllen |
| 2. Fotos vorbereiten | `python vorbereiten.py` | Fotos vom selben Standort deckungsgleich, Kräne, Gerüste und Uhrzeiger entfernt (`stadt_e.png`, `stadt_f.png`, `morgen_f.png`, `olympia_s.png`) |
| 3. Kirchen | `python kirchen.py` | `e_kirchen_<himmel>.npz`; nennt die Lage der Turmuhren |
| 4. Alpen | `python alpen.py` | `e_alpen_<himmel>.npz` |
| 5. Ferne Stadt | `python fern.py` | `e_fern_<himmel>.npz` |
| 6. Olympiapark | `python olympia.py` | `e_oly_<himmel>.npz` |
| 7. Dächer vorn | `python daecher.py` | `e_nah_<himmel>.npz` |
| 8. Fertige Bilder | `python ausgabe.py`, einmal `python sterne.py` | `img/pano-….webp` |

Die Schritte 3 bis 7 sind voneinander unabhängig; einzelne Ebenen gibt `python ausgabe.py kirchen nah` aus. Mit `ZIEL=<Ordner>` landen die fertigen Bilder woanders, mit `ZWISCHEN=<Ordner>` die Fotos und Zwischenstände. `hilfen.py` enthält Maße, Himmelsfarben und gemeinsame Bausteine, `wege.py` die Ordner.

**So sind die Ebenen gemacht:** Umrisse sind von Hand gesetzt und gelten für genau diese Fotos. Aus zwei Aufnahmen vom selben Standort (Nachmittag, Sonnenaufgang) wird das Sonnenlicht der Kirchen herausgerechnet, danach bekommt jede Ebene je Himmel ihr eigenes Licht. Die Dächer vorn stehen in `daecher.py` als Liste (`MITTE`): Teil, Lage, Maßstab, Höhe – hinten zuerst.

**Neue Bilder, neue Namen:** Die Zahl am Ende (`pano-nah-tag-3.webp`) ist der Satz. Ändern sich Bilder, `SATZ` in `ausgabe.py` erhöhen, dieselbe Zahl in `index.html` (`--p-…`), `js/skin.js` (`panoBilder`) und `js/feuerwerk.js` (`bilderLaden`) eintragen und die alten Dateien löschen – sonst zeigt ein Gerät bei schwachem Netz noch das alte Bild. `node pruefung/seite.mjs panorama` merkt, wenn etwas fehlt oder übrig ist.

**Passend halten:** Die Farbverläufe stehen doppelt – in `hilfen.py` (`HIMMEL`) und als `--verlauf` in `index.html`; `python ausgabe.py css` gibt sie fertig aus. Die oberste Farbe gehört auch in `js/skin.js` (`HIMMEL_FARBE`). Der Horizont liegt 95 px über dem unteren Rand (`HOR`; auf der Seite in `index.html`, `js/feuerwerk.js`, `app/silvester.js` und `app/uebersicht.js`); die Wolken (Satz 2) sind noch für 82 px gerechnet, zu sehen ist davon nichts. Verschiebt sich eine Turmuhr, gehören die Werte, die `kirchen.py` nennt, in die Zeiger von `#pano` in `index.html`. Größen und Lage der Ebenen auf der Seite: `index.html` (`.pano`) und `js/app/uebersicht.js` (`panoPassen`).
