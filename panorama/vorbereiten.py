# 2. Fotos vorbereiten: vom selben Standort aufgenommene Fotos deckungsgleich legen, Kräne, Gerüste und Dampf entfernen: python vorbereiten.py
# Alle Koordinaten gelten im Hauptfoto (Daniel Seßler) in halber Größe: stadt_h.png, 3420 × 2281 Punkte
import cv2,numpy as np
from concurrent.futures import ThreadPoolExecutor
from hilfen import *
def halb(n): b=cv2.imread(zw(f"daten/{n}.jpg")); cv2.imwrite(zw(f"{n}_h.png"),cv2.resize(b,(b.shape[1]//2,b.shape[0]//2),interpolation=cv2.INTER_AREA))
# ---------- deckungsgleich legen ----------
def kante(g):
    g=cv2.GaussianBlur(g,(0,0),1.6).astype(np.float32); m=cv2.GaussianBlur(g,(0,0),25); s=np.sqrt(cv2.GaussianBlur((g-m)**2,(0,0),25))+4; return np.clip((g-m)/s*45+128,0,255).astype(np.uint8)
def passe_weit():
    """Panoramafoto (Nicolas Görmer): gemeinsame Merkmale im Bereich von Bergen und Stadt"""
    Z,A=cv2.imread(zw("stadt_h.png")),cv2.imread(zw("daten/weit.jpg")); gz,ga=[kante(cv2.cvtColor(b,cv2.COLOR_BGR2GRAY)) for b in(Z,A)]; s=cv2.SIFT_create(12000,contrastThreshold=.012); m=np.zeros(gz.shape,np.uint8); m[620:1480,100:2300]=255
    kz,dz=s.detectAndCompute(gz,m); ka,da=s.detectAndCompute(ga,None); r=[a for a,b in cv2.BFMatcher().knnMatch(dz,da,k=2) if a.distance<.82*b.distance]
    H,i=cv2.findHomography(np.float32([ka[x.trainIdx].pt for x in r]),np.float32([kz[x.queryIdx].pt for x in r]),cv2.USAC_MAGSAC,3.0,maxIters=20000,confidence=.9999); print("weit: Paare",len(r),"passend",int(i.sum())); np.save(zw("H_weit.npy"),H)
def merk(b):   # Stärke der Kanten, unabhängig von der Lichtrichtung
    g=cv2.GaussianBlur(cv2.cvtColor(b,cv2.COLOR_BGR2GRAY).astype(np.float32),(0,0),1.8); x=cv2.Sobel(g,cv2.CV_32F,1,0); y=cv2.Sobel(g,cv2.CV_32F,0,1); m=np.hypot(x,y); l=cv2.GaussianBlur(m,(0,0),30)+2; return np.minimum(m/l,4)
def passe_morgen():
    """Foto bei Sonnenaufgang (Julian Ostarek): grober Anfang aus fünf Turmspitzen, dann Feinabgleich über Kantenstücke"""
    Z,A=cv2.imread(zw("stadt_h.png")),cv2.imread(zw("daten/morgen.jpg"))
    P=np.float32([[1776.9,1757.4],[1857.6,1760.1],[1200.8,1866],[888.2,1914.2],[1298.5,1954.9]]); O=np.float32([[2016,652.8],[2132.8,655.5],[1183,808.8],[730.6,878.7],[1316,940]])
    M,_=cv2.estimateAffinePartial2D(P,O); H=np.vstack([M,[0,0,1]])
    fz=merk(Z)
    for runde,(rad,such) in enumerate(((60,34),(44,14),(36,8),(30,6))):
        W=cv2.warpPerspective(A,H,(3420,2281),flags=cv2.INTER_CUBIC); fw=merk(W); p,o=[],[]
        for y in range(660,1400,26):
            for x in range(640,2240,26):
                t=fz[y-rad:y+rad,x-rad:x+rad]; 
                if t.std()<.35: continue
                s=fw[y-rad-such:y+rad+such,x-rad-such:x+rad+such]; r=cv2.matchTemplate(s,t,cv2.TM_CCOEFF_NORMED); _,v,_,q=cv2.minMaxLoc(r)
                if v<.42 or not(0<q[0]<2*such and 0<q[1]<2*such): continue
                p.append((x+q[0]-such,y+q[1]-such)); o.append((x,y))
        p,o=np.float32(p),np.float32(o); D,i=cv2.findHomography(p,o,cv2.USAC_MAGSAC,2.2,maxIters=20000,confidence=.9999); i=i[:,0]>0; H=D@H; H/=H[2,2]; print("morgen: Runde",runde,"Stücke",len(p),"passend",int(i.sum()))
    np.save(zw('H_morgen.npy'),H); cv2.imwrite(zw('morgen_h.png'),cv2.warpPerspective(A,H,(3420,2281),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT))
# ---------- Störendes entfernen ----------
# Zifferblätter: Mitte, Halbmesser außen, Halbmesser des dunklen Felds
ZB=dict(vorn=(1987,1067,26.5,29.5,15.6,17.6),seite1=(2084,1066.3,13,32,6.9,19.6),seite2=(2198,1068.6,13.4,33,7.0,19.6),peter1=(1145,1097,15,19,9.4,12.6),peter2=(1205.5,1094.5,13.5,22,8.4,12.7))
def ohne_zeiger(b):
    """Zeiger aus den Zifferblättern nehmen – auf der Seite zeigen die Uhren die echte Zeit"""
    o=b.copy().astype(np.float32); H,W=b.shape[:2]
    for n,(x,y,rx,ry,ix,iy) in ZB.items():
        s=(slice(int(y-ry-4),int(y+ry+5)),slice(int(x-rx-4),int(x+rx+5))); q=b[s]; Y,X=np.mgrid[s[0],s[1]].astype(np.float32); e=np.hypot((X-x)/ix,(Y-y)/iy); aus=np.hypot((X-x)/rx,(Y-y)/ry)
        h=cv2.cvtColor(q,cv2.COLOR_BGR2HSV).astype(np.float32); gold=((h[...,0]>8)&(h[...,0]<34)&(h[...,1]>62)&(aus<.97)).astype(np.uint8); gold=cv2.dilate(gold,np.ones((3,3),np.uint8))
        dk=(e<.82)&(gold==0); f=np.median(q[dk],0) if dk.sum()>20 else np.array([90,75,60]); r=cv2.inpaint(q,(gold*255),3,cv2.INPAINT_TELEA).astype(np.float32); w=np.clip((1.06-e)/.14,0,1)[...,None]; o[s]=r*(1-w)+f*w
    return o.clip(0,255).astype(np.uint8)
def morgen():
    a=cv2.imread(zw("morgen_h.png"))   # Ausleger in zwei Hälften, Kranturm, Dampf, Plane
    a=fuelle(a,[[(1385,1274),(1500,1278),(1660,1284),(1660,1330),(1480,1326),(1385,1314)]],(1270,1080,1782,1420))
    a=fuelle(a,[[(1640,1284),(1780,1288),(1898,1290),(1900,1338),(1864,1340),(1864,1364),(1824,1364),(1822,1338),(1802,1338),(1802,1460),(1738,1460),(1738,1336),(1640,1330)]],(1480,1050,1992,1480))
    a=fuelle(a,[[(1040,1364),(1130,1360),(1180,1350),(1400,1350),(1470,1370),(1530,1418),(1530,1500),(1030,1500),(1030,1440)]],(900,1080,1700,1560))
    a=fuelle(a,[[(1462,1402),(1700,1402),(1712,1500),(1462,1500)]],(1200,1080,1900,1560))
    cv2.imwrite(zw("morgen_f.png"),ohne_zeiger(a))
def stadt():
    c=cv2.imread(zw("stadt_h.png"))
    # Kran hinter den Türmen · Mast mit Seilen, rechter und linker Ausleger · Reste am First · Baukran und Kamin vor dem Kirchenschiff
    c=fuelle(c,[[(1980,1226),(2085,1230),(2160,1224),(2300,1214),(2300,1290),(2100,1284),(1980,1278)]],(1860,1010,2372,1522))
    c=fuelle(c,[[(1738,1116),(1786,1116),(1792,1290),(1800,1290),(1800,1460),(1730,1460),(1730,1290),(1738,1290)]],(1520,1040,2032,1552))
    c=fuelle(c,[[(1770,1120),(1782,1120),(1870,1218),(1900,1212),(1900,1272),(1838,1276),(1834,1256),(1780,1252)]],(1600,1010,2112,1522))
    c=fuelle(c,[[(1692,1156),(1750,1120),(1762,1130),(1640,1196),(1600,1206),(1560,1204),(1574,1196),(1640,1176)]],(1380,960,1892,1472))
    c=fuelle(c,[[(1408,1192),(1470,1192),(1610,1202),(1745,1214),(1745,1262),(1730,1262),(1730,1374),(1700,1374),(1700,1256),(1690,1244),(1408,1226)]],(1330,980,1842,1492))
    c=fuelle(c,[[(1724,1206),(1836,1206),(1836,1252),(1724,1252)],[(1726,1268),(1752,1268),(1752,1304),(1726,1304)],[(1550,1185),(1600,1185),(1600,1200),(1550,1200)]],(1420,1010,1932,1522),5,2)
    c=fuelle(c,[[(1612,1086),(1930,1086),(1930,1164),(1612,1164)]],(1500,860,2012,1372),3,1.2)
    cv2.imwrite(zw("stadt_e.png"),c); b=fuelle(c,[[(1496,1366),(1745,1384),(1745,1428),(1600,1412),(1496,1396)],R(1362,1344,1428,1475),R(1505,1405,1590,1475),[(1370,1350),(1378,1330),(1392,1360)]],(1250,1130,1762,1642),5,1.6)
    b=fuelle(b,[R(1715,1390,1940,1475)],(1480,1130,1992,1642),3,1.6); cv2.imwrite(zw("stadt_f.png"),ohne_zeiger(b))
def olympia():
    b=cv2.imread(zw("olympia_h.png"))   # Kräne hinter dem Zeltdach
    b=fuelle(b,[R(1522,1196,1704,1222),R(1560,1206,1576,1246),R(1574,1216,1580,1242),R(1646,1204,1654,1246),R(1610,1218,1618,1244)],(1500,930,2012,1442),3,1.2)
    b=fuelle(b,[R(1650,1222,1820,1240),R(1684,1226,1698,1252),R(1734,1194,1774,1264),R(1712,1246,1740,1264)],(1560,960,2072,1472),3,1.2)
    b=fuelle(b,[R(1988,1230,2100,1242),R(2016,1232,2026,1244)],(1800,980,2312,1492),3,1.2)
    b=fuelle(b,[R(2418,1220,2520,1230),R(2434,1220,2444,1246)],(2300,980,2812,1492),3,1.0)
    cv2.imwrite(zw("olympia_s.png"),b)
if __name__=="__main__":
    for n in("stadt","olympia"): halb(n)
    passe_weit(); passe_morgen(); netz()
    with ThreadPoolExecutor(3) as t: [x.result() for x in [t.submit(f) for f in(morgen,stadt,olympia)]]
