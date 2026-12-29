# Ordner: Zwischenstände (geholte Daten, Raster, gerechnete Ebenen – nicht im Projekt, siehe .gitignore) und Ziel der fertigen Bilder
import os
HIER=os.path.dirname(os.path.abspath(__file__))
ZW=os.environ.get("ZWISCHEN") or os.path.join(HIER,"zwischen")
ZIEL=os.environ.get("ZIEL") or os.path.join(HIER,"..","img")
def zw(*t): p=os.path.join(ZW,*t); os.makedirs(os.path.dirname(p),exist_ok=True); return p
