# 1. Höhendaten der Alpen holen: sechs Kacheln Copernicus DEM GLO-30 (46–48° N, 10–13° O, rund 250 MB) → zwischen/dem/alpen.npy
# Pflichtangaben der Lizenz: README „Panorama“
import os, shutil, urllib.request
import numpy as np, tifffile
from wege import zw
def kachel(la,lo):
    ziel=zw("dem",f"N{la}_00_E0{lo}.tif")
    if not os.path.exists(ziel):
        n=f"Copernicus_DSM_COG_10_N{la}_00_E0{lo}_00_DEM"; print("hole",n,flush=True)
        r=urllib.request.Request(f"https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif",headers={"User-Agent":"Mozilla/5.0"})
        with urllib.request.urlopen(r,timeout=60) as q,open(ziel+".tmp","wb") as d: shutil.copyfileobj(q,d)
        os.replace(ziel+".tmp",ziel)
    return tifffile.imread(ziel).astype(np.float32)
A=np.vstack([np.hstack([kachel(la,lo) for lo in (10,11,12)]) for la in (47,46)])
np.save(zw("dem","alpen.npy"),A); print(A.shape,A.max())
