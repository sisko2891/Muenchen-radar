# 1. Fotos, Himmelsaufnahmen und Füllnetz holen (rund 290 MB nach zwischen/daten/; Vorhandenes bleibt): python holen.py
# Quellen und Lizenzen: README „Panorama“
import os,shutil,urllib.request
from concurrent.futures import ThreadPoolExecutor
from wege import zw
def hole(a):
    url,ziel=a
    if os.path.exists(ziel): return
    r=urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0"})
    with urllib.request.urlopen(r,timeout=120) as q,open(ziel+".tmp","wb") as d: shutil.copyfileobj(q,d)
    os.replace(ziel+".tmp",ziel); print(ziel,os.path.getsize(ziel)>>10,"KB",flush=True)
# Fotos (Unsplash): Hauptfoto (Daniel Seßler), Panorama vom selben Standort (Nicolas Görmer), Sonnenaufgang (Julian Ostarek), Olympiapark (Mohamed B.)
L=[(f"https://images.unsplash.com/photo-{k}?fm=jpg&q=95",zw(f"daten/{n}.jpg")) for n,k in(("stadt","1617637966190-f8049df9eccb"),("weit","1774627201261-9ceb5318979c"),("morgen","1757755489534-7a2733da54ed"),("olympia","1705511140561-8ad98fbfd8c7"))]
# Himmel: Aufnahmen von Poly Haven (CC0)
L+=[(f"https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/{n}_4k.hdr",zw(f"daten/{n}_4k.hdr")) for n in("evening_road_01_puresky","kloppenheim_06_puresky","belfast_sunset_puresky","overcast_soil_puresky")]
# Netz zum Auffüllen entfernter Kräne: LaMa (Apache-Lizenz 2.0)
L+=[("https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx",zw("daten/lama.onnx"))]
if __name__=="__main__":
    with ThreadPoolExecutor(3) as p: list(p.map(hole,L))
