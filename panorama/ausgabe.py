# 8. Fertige Bilder: python ausgabe.py [ebene …] → img/pano-<ebene>-<himmel>-<satz>.webp (alpen, fern, oly, kirchen, nah, wolken) · python ausgabe.py css → Farbverläufe für --verlauf in index.html
import os,sys,cv2,numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from scipy.ndimage import gaussian_filter
from hilfen import *
from wege import ZIEL
SATZ=dict(alpen=3,fern=3,oly=3,kirchen=3,nah=3,wolken=2)      # steht im Dateinamen; bei neuen Bildern erhöhen (auch in index.html, js/skin.js und js/feuerwerk.js, s. LIESMICH.md)
GUETE=dict(alpen=84,fern=84,nah=84,oly=90,kirchen=90,wolken=84)      # Gütestufen (WebP): so klein, dass man an der Wand noch nichts davon sieht
def ebene(e,n):
    p=zw(f"e_{e}_{n}.npz")
    if not os.path.exists(p): return      # Alpen bei trübem Himmel
    z=np.load(p); c,a=z["c"].astype(np.float32),z["a"].astype(np.float32)
    # Farbe unter durchsichtigen Stellen aus der Nachbarschaft: keine dunklen Säume, kleinere Dateien
    f=c.copy(); g=(a>.02).astype(np.float32); f*=g[...,None]
    for s in(1.5,6,24): q=cv2.GaussianBlur(f*g[...,None],(0,0),s); w=cv2.GaussianBlur(g,(0,0),s); m=(g<.5)&(w>.02); f[m]=(q/np.maximum(w,1e-4)[...,None])[m]; g=np.maximum(g,m.astype(np.float32))
    f[g<.5]=f[g>.5].mean(0); r=np.random.default_rng(1).random(a.shape+(1,),np.float32)-.5; b=np.dstack([(f*255+r*.8).round().clip(0,255),(a*255).round().clip(0,255)]).astype(np.uint8); spar(b,e,n,alpha_quality=92)
def spar(b,e,n,**mehr): o=os.path.join(ZIEL,f"pano-{e}-{n}-{SATZ[e]}.webp"); Image.fromarray(b).save(o,"WEBP",quality=GUETE[e],method=5,**mehr); print(os.path.basename(o),f"{b.shape[1]}x{b.shape[0]}",os.path.getsize(o)//1024,"KB",flush=True)
# ---------- Himmel ----------
# Wolken: Aufnahme (Poly Haven), Stärke, Ton · wm: Blickrichtung in der Himmelskugel
WOLKEN={
 "tag":dict(wolke=("evening_road_01_puresky",.17,(1.02,1.0,.97)),wm=.30),
 "morgen":dict(wolke=("kloppenheim_06_puresky",.24,(1.12,1.0,.92)),wm=.385),
 "abend":dict(wolke=("belfast_sunset_puresky",.55,(1.12,.98,.92)),wm=.22),
 "nacht":dict(wolke=("evening_road_01_puresky",.10,(1.05,1.0,.95)),wm=.22),
 "grau":dict(wolke=("overcast_soil_puresky",.62,(1.0,1.0,.99)),wm=.62,dunkel=.95),
 "nachtgrau":dict(wolke=("overcast_soil_puresky",.42,(1.04,1.0,.95)),wm=.62,dunkel=.95),
}
srgb=lambda x:np.where(x<=.0031308,12.92*x,1.055*np.clip(x,1e-9,None)**(1/2.4)-.055)
lin=lambda h:np.where((c:=np.array([int(h[i:i+2],16)/255 for i in(1,3,5)]))<=.04045,c/12.92,((c+.055)/1.055)**2.4)
def himmelsbild(n,W=1180,H=820,K=1.5):
    z=WOLKEN[n]; w,h=int(W*K),int(H*K); y=(np.arange(h)[::-1]+.5)/K-HOR; s=HIMMEL[n]; o=np.array([q[0] for q in s],float); f=np.array([lin(q[1])**(1/2.2) for q in s]); v=np.stack([np.interp(np.clip(y,0,None),o,f[:,i]) for i in range(3)],-1); v=gaussian_filter(v,(14*K,0),mode="nearest"); im=np.repeat(v[:,None],w,1).astype(np.float32)
    name,st,ton=z["wolke"]; a=cv2.imread(zw(f"daten/{name}_4k.hdr"),cv2.IMREAD_UNCHANGED)[...,::-1].astype(np.float32); ah,aw=a.shape[:2]; m0=z["wm"]; bw=.36   # Ausschnitt der Himmelskugel
    x=((m0+(np.arange(w)/w-.5)*bw)%1)*aw; e=np.clip(y,0,None)/738*48+1.2; yy=(90-e)/180*ah; xi=np.clip(x,0,aw-1.01); yi=np.clip(yy,0,ah-1.01); x0,y0=xi.astype(int),yi.astype(int); fx,fy=(xi-x0)[None,:,None],(yi-y0)[:,None,None]; q=(a[y0][:,x0]*(1-fx)+a[y0][:,(x0+1)%aw]*fx)*(1-fy)+(a[y0+1][:,x0]*(1-fx)+a[y0+1][:,(x0+1)%aw]*fx)*fy
    l=np.log(np.clip(q@np.array([.25,.65,.10]),1e-4,None)); r=l-gaussian_filter(l,(70*K,110*K),mode="nearest"); r=gaussian_filter(r,1.0*K); r=np.where(r>0,np.clip(r,0,1.1),np.clip(r,-.9,0)*z.get("dunkel",.45)); hoehe=np.clip(np.interp(y,[0,25,90,260,420,738],[.0,.35,1.,.9,.45,.25]),0,1)[:,None]; im*=np.exp(st*(r*hoehe)[...,None]*np.array(ton)); return np.clip(im,0,1)**2.2   # linear
def D(b): return np.where(b<=.25,((16*b-12)*b+4)*b,np.sqrt(np.clip(b,0,1)))
def loese(b,t):      # Umkehrung von „soft-light“ im Browser: welches Bild macht aus dem Verlauf b das Ziel t?
    return np.clip(np.where(t<=b,.5-(b-t)/np.maximum(2*b*(1-b),1e-3),.5+(t-b)/np.maximum(2*(D(b)-b),1e-3)),0,1)
def stufen(n,genau=1.):
    """Farbstufen des Verlaufs für die Seite: so wenige, dass die geraden Stücke dazwischen höchstens „genau“ Helligkeitsstufen danebenliegen"""
    s=HIMMEL[n]; hexa=lambda h:np.array([int(h[i:i+2],16) for i in(1,3,5)],float); o=np.array([q[0] for q in s],float); f=np.array([lin(q[1])**(1/2.2) for q in s]); y=np.arange(0,739.); v=np.stack([np.interp(y,o,f[:,i]) for i in range(3)],-1); v=gaussian_filter(np.concatenate([v[:1].repeat(60,0),v,v[-1:].repeat(60,0)]),(14,0))[60:-60]; c=np.round(srgb(np.clip(v,0,1)**2.2)*255); c[-1]=hexa(s[-1][1]); p=[0,738]
    while len(p)<14:
        g=np.stack([np.interp(y,p,c[p,i]) for i in range(3)],-1); d=np.abs(g-c).max(-1); k=int(np.argmax(d))
        if d[k]<=genau+.5 or min(k,738-k)<12: break
        p=sorted(p+[k])
    return [(q,"#%02x%02x%02x"%tuple(int(x) for x in c[q])) for q in p]
def verlauf(st,y): o=np.array([q[0] for q in st],float); f=np.array([[int(q[1][i:i+2],16)/255 for i in(1,3,5)] for q in st]); return np.stack([np.interp(np.clip(y,0,738),o,f[:,i]) for i in range(3)],-1)
def css(st): return "linear-gradient(180deg,"+",".join(f"{c} "+("0" if q==738 else f"calc(100% - {HOR:.0f}px)" if q==0 else f"calc((100% - {HOR:.0f}px)*{1-q/738:.3f})".replace("*0.","*.")) for q,c in st[::-1])+")"
def wolken(n,K=1.5):
    """Bild, das weich über den Farbverlauf der Seite gelegt genau die Aufnahme ergibt"""
    T=srgb(himmelsbild(n,K=K)); h,w=T.shape[:2]; B=verlauf(stufen(n),(np.arange(h)[::-1]+.5)/K-HOR)[:,None].repeat(w,1); spar((loese(B,T)*255+.5).astype(np.uint8),"wolken",n)
if __name__=="__main__":
    if sys.argv[1:]==["css"]:
        for n in WOLKEN: print(n,css(stufen(n)))
        sys.exit()
    was=sys.argv[1:] or list(SATZ)
    with ThreadPoolExecutor(4) as t: [x.result() for x in [t.submit(ebene,e,n) for e in was if e!="wolken" for n in ZEITEN]+[t.submit(wolken,n) for n in WOLKEN if "wolken" in was]]
