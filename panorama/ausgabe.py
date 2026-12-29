# 5. Fertige Bilder: gerechnete Ebenen → WebP mit Durchsicht (Lichthöfe eingerechnet), dazu die Alpen und je Tageszeit ein
#    Kontrollbild zwischen/bild_<zeit>.png: python ausgabe.py tag morgen abend grau nacht → img/pano-<ebene>-<zeit>.webp
import sys, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from farbe import *
from wege import zw, ZIEL
from bergbild import berge, runter
import bpy
K=2; FUSS=78; NAME={"kir":"kirchen"}
def lies(d):
    im=bpy.data.images.load(d,check_existing=False); im.colorspace_settings.name="Linear Rec.709"; W,H=im.size; a=np.empty(W*H*4,np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(H,W,4)[::-1].copy()
def hof(e,s=.5,nurhell=False):
    h=np.clip(e[...,:3]-s,0,3.); g=np.zeros_like(h)
    if nurhell: h*=np.clip((150-(len(h)-np.arange(len(h)))/K)/20,0,1)[:,None,None]   # nur Uhren und Fenster leuchten; die vergoldeten Spitzen spiegeln bloß
    for r,k in((1.6,.30),(5,.26),(16,.22),(40,.12)): g+=np.stack([gaussian_filter(h[...,i],r) for i in range(3)],-1)*k
    return g
def punkte(e,n,anz,st):       # ferne Lichter
    if not anz: return e
    R=np.random.default_rng(9); H,W=e.shape[:2]; b=np.zeros((H,W,3),np.float32); f=np.array([lin("#ffb25e"),lin("#ffd6a0"),lin("#fff0d8"),lin("#ff9a4a")])
    for _ in range(anz):
        t=R.random()**.8; y=int(H-(50+30*t)*K+R.normal(0,2)); x=int(R.integers(2,W-3)); 
        if e[min(max(y,0),H-1),x,3]<.5: continue
        k=st*(R.random()**2.2*1.5+.15)*(1-.72*t); c=f[R.integers(0,4)]*k; b[y,x]+=c
        if R.random()<.35 and t<.6: b[y,x+1]+=c; b[y+1 if y+1<H else y,x]+=c*.8
    e[...,:3]+=np.stack([gaussian_filter(b[...,i],.55) for i in range(3)],-1)*2.2; return e
def speichern(e,g,datei,q=84):
    a=e[...,3:4]; rgb=e[...,:3]+g; ag=np.clip(srgb(g.max(-1,keepdims=True)),0,1); A=np.clip(np.maximum(a,1-(1-a)*(1-ag)),0,1)
    # deckend: Farbe wie gerechnet; durchsichtig: Farbe so, dass Farbe×Deckung stimmt (die Seite mischt in sRGB)
    s=np.where(a>.02,srgb(rgb/np.maximum(np.maximum(a,ag*.0+a),1e-3)),0); nur=np.where(ag>0,srgb(g)/np.maximum(ag,1e-3),0); w=np.clip(a/np.maximum(A,1e-3),0,1); F=np.clip(s*w+nur*(1-w),0,1)
    im=np.concatenate([F,A],-1); Image.fromarray((im*255+.5).astype(np.uint8),"RGBA").save(datei,quality=q,method=6,alpha_quality=92); return im
def alpen(n):
    p=P[n]; c,a=berge(p); a4=a[...,None]; e=runter(np.concatenate([c*a4,a4],-1),2); H,W=e.shape[:2]
    # unten in den Dunst der Stadt auslaufen
    nah=lin({"tag":"#547aa4","morgen":"#737b99","abend":"#565070","nacht":"#1a2642"}.get(n,"#5d6a78")); t=np.clip((np.arange(H)/H-.60)/.22,0,1)[:,None,None]; t=t*t*(3-2*t); e[...,:3]=e[...,:3]*(1-t)+nah*e[...,3:]*t
    return e
def alles(n):
    aus={}
    fen={"morgen":(700,1.0),"abend":(1500,1.5),"nacht":(2300,1.9),"grau":(500,.7)}.get(n,(0,0))
    for teil in("fern","oly","kir","nah"):
        d=zw(f"{teil}_{n}.exr")
        if not os.path.exists(d): continue
        e=lies(d)
        if teil=="fern": e=punkte(e,n,*fen)
        aus[teil]=speichern(e,hof(e,nurhell=teil=='kir'),f"{ZIEL}/pano-{NAME.get(teil,teil)}-{n}.webp",82 if teil in("fern","nah") else 88)
    if n!="grau": e=alpen(n); aus["alpen"]=speichern(e,np.zeros_like(e[...,:3]),f"{ZIEL}/pano-alpen-{n}.webp",82)
    return aus
def bild(n,aus,W=1180,H=820):
    p=P[n]; t=np.clip(np.arange(H*K)/((H-FUSS)*K),0,1); im=np.repeat(srgb(verlauf(p["himmel"],t))[:,None],W*K,1).copy()
    def ueber(e,x,unten):
        h,w=e.shape[:2]; y=H*K-int(unten*K)-h; X0=max(x,0);X1=min(x+w,W*K); q=e[:,X0-x:X1-x]; b=im[y:y+h,X0:X1]; b[...]=q[...,:3]*q[...,3:]+b*(1-q[...,3:])
    m=int((W-2400)/2*K)
    for teil,x,u in(("alpen",m,FUSS-52),("fern",m,0),("oly",0,0),("kir",(W-400)*K,0),("nah",m,0)):
        if teil in aus: ueber(aus[teil],x,u)
    Image.fromarray((np.clip(im,0,1)*255+.5).astype(np.uint8)).save(zw(f"bild_{n}.png"))
if __name__=="__main__":
    for n in sys.argv[1:]: bild(n,alles(n))
