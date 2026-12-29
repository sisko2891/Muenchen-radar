# 2. Kacheln zu Rastern zusammensetzen (Oberfläche und Luftbild 0,2 m, Gelände 1 m, Alpen 1″): python raster.py
import numpy as np,rasterio
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from wege import zw
def mosaik(ordner,E,N,vor=""):
    h,b=len(N),len(E); D=np.lib.format.open_memmap(zw(vor+"dom.npy"),mode="w+",dtype=np.float32,shape=(h*5000,b*5000)); B=np.lib.format.open_memmap(zw(vor+"dop.npy"),mode="w+",dtype=np.uint8,shape=(h*5000,b*5000,3)); G=np.zeros((h*1000,b*1000),np.float32)
    def teil(a):
        i,j=a; d=lambda art:rasterio.open(zw(f"daten/{ordner}/{art}_{E[i]}_{N[j]}.tif"))
        with d("dom") as r: D[j*5000:j*5000+5000,i*5000:i*5000+5000]=r.read(1)
        with d("dop") as r: B[j*5000:j*5000+5000,i*5000:i*5000+5000]=r.read((1,2,3)).transpose(1,2,0)
        with d("dgm") as r: G[j*1000:j*1000+1000,i*1000:i*1000+1000]=r.read(1)
    with ThreadPoolExecutor(4) as p: list(p.map(teil,[(i,j) for i in range(b) for j in range(h)]))
    np.save(zw(vor+"dgm.npy"),G); D.flush(); B.flush(); print(ordner,D.shape,flush=True); return B
if __name__=="__main__":
    B=mosaik("stadt",(690,691,692),(5335,5334,5333,5332)); mosaik("oly",(689,690),(5339,5338,5337),"oly_")
    from haeuser import aus
    Image.fromarray(aus(B,(691000,5333500,692200,5334780))).save(zw("ortho_nah.jpg"),quality=94); Image.fromarray(aus(B,(690000,5332000,692400,5333900))[::2,::2]).save(zw("ortho_mitte.jpg"),quality=93)
    k=lambda la,lo:rasterio.open(zw(f"daten/dem/N{la}_00_E0{lo}.tif")).read(1).astype(np.float32); A=np.vstack([np.hstack([k(la,lo) for lo in(10,11,12)]) for la in(47,46)]); np.save(zw("alpen_dem.npy"),A); print("Alpen",A.shape)
