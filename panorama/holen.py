# 1. Daten holen (rund 3 GB nach zwischen/; Vorhandenes bleibt): python holen.py
# Quellen, Lizenzen und Pflichtangaben: README „Panorama“
import os,shutil,urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from wege import zw
def hole(a):
    url,ziel=a
    if os.path.exists(ziel): return
    r=urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0"})
    with urllib.request.urlopen(r,timeout=120) as q,open(ziel+".tmp","wb") as d: shutil.copyfileobj(q,d)
    os.replace(ziel+".tmp",ziel); print(ziel,os.path.getsize(ziel)>>20,"MB",flush=True)
L=[]
# Höhendaten der Alpen: Copernicus DEM GLO-30, sechs Kacheln (46–48° N, 10–13° O)
for la in(46,47):
    for lo in(10,11,12): n=f"Copernicus_DSM_COG_10_N{la}_00_E0{lo}_00_DEM"; L.append((f"https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif",zw(f"daten/dem/N{la}_00_E0{lo}.tif")))
# Bayerische Vermessungsverwaltung (UTM32, km): Oberflächenmodell und Luftbild 20 cm, Gelände 1 m; Altstadt und Süden, Olympiapark; dazu 3D-Gebäude (2-km-Kacheln)
B="https://download1.bayernwolke.de/a/"
for ordner,E,N in(("stadt",(690,691,692),(5332,5333,5334,5335)),("oly",(689,690),(5337,5338,5339))):
    for e in E:
        for n in N: L+=[(f"{B}dom20/DOM/32{e}_{n}_20_DOM.tif",zw(f"daten/{ordner}/dom_{e}_{n}.tif")),(f"{B}dop20/data/32{e}_{n}.tif",zw(f"daten/{ordner}/dop_{e}_{n}.tif")),(f"{B}dgm/dgm1/{e}_{n}.tif",zw(f"daten/{ordner}/dgm_{e}_{n}.tif"))]
L+=[(f"{B}lod2/citygml/{k}.gml",zw(f"daten/lod2/{k}.gml")) for k in("690_5334","692_5334","690_5332","692_5332")]
# Himmel: Aufnahmen von Poly Haven
L+=[(f"https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/{n}_4k.hdr",zw(f"daten/himmel/{n}_4k.hdr")) for n in("evening_road_01_puresky","kloppenheim_06_puresky","belfast_sunset_puresky","overcast_soil_puresky")]
def satellit(szene="S2B_32TPT_20260425_0_L2A"):
    """Alpen von oben: Ausschnitt einer wolkenlosen Sentinel-2-Aufnahme (Rot, Grün, Blau, 10 m)"""
    if os.path.exists(zw("s2.npy")): return
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",AWS_NO_SIGN_REQUEST="YES",GDAL_HTTP_USERAGENT="Mozilla/5.0")
    import rasterio; from rasterio.windows import from_bounds,Window; from rasterio.warp import transform_bounds
    d=szene.split("_")[2]; b=f"https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/32/T/PT/{d[:4]}/{int(d[4:6])}/{szene}/"
    with rasterio.open(b+"B04.tif") as r: k=transform_bounds("EPSG:4326",r.crs,10.42,47.14,11.68,47.84); w=from_bounds(*k,r.transform); c0,r0=int(max(0,w.col_off)),int(max(0,w.row_off)); cw,rh=min(int(w.width),r.width-c0),min(int(w.height),r.height-r0); T=r.window_transform(Window(c0,r0,cw,rh))
    def band(n):
        with rasterio.open(f"{b}{n}.tif") as r: return r.read(1,window=Window(c0,r0,cw,rh))
    np.save(zw("s2.npy"),np.stack([band(n) for n in("B04","B03","B02")],-1)); np.save(zw("s2_geo.npy"),np.array([T.c,T.f,T.a,T.e])); print("Satellitenbild",cw,rh,flush=True)
if __name__=="__main__":
    with ThreadPoolExecutor(3) as p: list(p.map(hole,L))
    satellit()
