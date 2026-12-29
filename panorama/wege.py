# Ordner: Zwischenstände (Höhendaten, gerechnete Ebenen – nicht im Projekt, siehe .gitignore) und Ziel der fertigen Bilder
import os
HIER=os.path.dirname(os.path.abspath(__file__))
ZW=os.environ.get("ZWISCHEN") or os.path.join(HIER,"zwischen")
ZIEL=os.environ.get("ZIEL") or os.path.join(HIER,"..","img")
os.makedirs(os.path.join(ZW,"dem"),exist_ok=True)
def zw(*t): return os.path.join(ZW,*t)
