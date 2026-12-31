# Gemeinsame Hilfen: Maße, Himmelsfarben, Weichzeichnen, Farben ändern, Fotos abbilden und übereinanderlegen, Stellen im Foto auffüllen
import os,cv2,numpy as np
from wege import zw
K=2; FB=2400; HOR=95.     # Bildpunkte je CSS-Punkt · Breite der durchgehenden Ebenen · Horizont über dem unteren Rand (wie in index.html, js/feuerwerk.js und app/)
S=.268                    # CSS-Punkte je Punkt des Hauptfotos in halber Größe (stadt_h): Maßstab von Kirchen und ferner Stadt
ZEITEN=("tag","morgen","abend","grau","nacht")
# Himmel: Stufen vom Horizont (0) bis oben (738 Punkte darüber); fertige Verläufe für index.html: python ausgabe.py css
HIMMEL={
 "tag":[(0,"#a9c3d8"),(30,"#9dbcd6"),(80,"#77a0c5"),(150,"#4b79a6"),(240,"#2b5582"),(340,"#1f426c"),(450,"#152d4c"),(570,"#0f1c35"),(738,"#0a1120")],
 "morgen":[(0,"#dcb3a0"),(30,"#cfa7a4"),(80,"#a08fa4"),(150,"#6f769a"),(240,"#46547f"),(340,"#2c3b64"),(450,"#1b2849"),(570,"#111b36"),(738,"#0a1120")],
 "abend":[(0,"#e2a883"),(30,"#d99a80"),(80,"#b07b80"),(150,"#785e7b"),(240,"#4b466c"),(340,"#31355a"),(450,"#1f2746"),(570,"#121a34"),(738,"#090f1e")],
 "nacht":[(0,"#4d4a5c"),(25,"#3b4057"),(70,"#28334f"),(140,"#1a2642"),(240,"#121c34"),(380,"#0c1428"),(560,"#080e1d"),(738,"#060a14")],
 "grau":[(0,"#77838f"),(30,"#6e7a87"),(80,"#5d6977"),(150,"#4a5665"),(240,"#374352"),(340,"#283340"),(450,"#1c2531"),(570,"#141b27"),(738,"#0c121c")],
 "nachtgrau":[(0,"#45434e"),(30,"#3b3c49"),(80,"#2f3341"),(150,"#252a38"),(240,"#1b212e"),(340,"#141a26"),(450,"#0f141e"),(570,"#0b0f18"),(738,"#080b12")],
}
G=lambda x,s:cv2.GaussianBlur(x,(0,0),s); L=lambda x:(x@np.float32([.3,.59,.11])).astype(np.float32)
st=lambda x,a,b:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))      # weicher Übergang von 0 (a) nach 1 (b)
R=lambda x0,y0,x1,y1:[(x0,y0),(x1,y0),(x1,y1),(x0,y1)]
hx=lambda s:np.float32([int(s[i:i+2],16) for i in(1,3,5)])/255
def himmel(n,ho): p=HIMMEL[n]; return np.stack([np.interp(ho,[q[0] for q in p],[hx(q[1])[i] for q in p]) for i in range(3)],-1).astype(np.float32)
# ---------- Farben ----------
def dunst(c,n,m): d=hx(HIMMEL[n][0][1]); return c*(1-m)+d*m
def scharf(c,a,s,f): v=G(c*a[...,None],s)/np.maximum(G(a,s)[...,None],1e-3); return (c+(c-v)*f).clip(0,1)
def satt(c,f): l=L(c)[...,None]; return (l+(c-l)*f).clip(0,1)
def hsvreg(c,f):  # c RGB 0..1 → Farbton/Sättigung gezielt
    h=cv2.cvtColor(c.clip(0,1).astype(np.float32),cv2.COLOR_RGB2HSV); return cv2.cvtColor(f(h).astype(np.float32),cv2.COLOR_HSV2RGB)
def pegel(c,b,w,g=1.): return np.clip((c-np.float32(b))/(np.float32(w)-np.float32(b)),0,1)**np.float32(g)
def tagfarbe(c,dunst=1.):
    """Hauptfoto: milchigen Blaustich herausnehmen, Kupfer weniger türkis, Dach ziegelrot"""
    b=np.float32([.098,.128,.205])*dunst; c=pegel(c,b,(1.0,.985,.965),(.98,1.0,1.06))
    def f(h):
        H,S,V=h[...,0],h[...,1],h[...,2]; t=np.clip(1-np.abs(H-178)/42,0,1)       # Türkis: 136–220°
        S=S*(1-.50*t); H=H-14*t; m=np.clip(1-np.abs((H-345+180)%360-180)/38,0,1)      # Purpur → Rot
        H=(H+18*m)%360; S=S*(1-.14*m); return np.dstack([H,S,V])
    return hsvreg(c,f)
# ---------- Abbilden ----------
def lade(p): return cv2.imread(p,cv2.IMREAD_COLOR)[...,::-1].astype(np.float32)/255
def vieleck(p,h,w,f=1.,x0=0.,y0=0.):
    q=[np.int32(np.round((np.float32(z)-[x0,y0])*f*256)) for z in p]; b=np.zeros((h,w),np.uint8); cv2.fillPoly(b,q,255,lineType=cv2.LINE_AA,shift=8); return b.astype(np.float32)/255
def setze(rgb,a,M,w,h):
    """Bild (straight RGB + Deckung) mit der 2x3-Abbildung M (Quelle → Zielpunkte) in ein Ziel w×h bringen; verkleinert flächentreu"""
    f=float(np.sqrt(abs(np.linalg.det(M[:,:2])))); q=np.dstack([rgb*a[...,None],a]).astype(np.float32); n=1
    while f*2**n<.5: n+=1
    if f<1:   # erst weichzeichnen, dann abtasten
        s=.5/f*.62; q=cv2.GaussianBlur(q,(0,0),max(s,.01)) if s>.35 else q
    z=cv2.warpAffine(q,np.float32(M),(w,h),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT,borderValue=(0,0,0,0)); al=np.clip(z[...,3],0,1); return np.where(al[...,None]>1e-3,z[...,:3]/np.maximum(al[...,None],1e-3),0).clip(0,1),al
def ueber(C,A,c,a):   # c über C (straight)
    o=a+A*(1-a); q=c*a[...,None]+C*(A*(1-a))[...,None]; return np.where(o[...,None]>1e-4,q/np.maximum(o[...,None],1e-4),0),o
# ---------- Stellen im Foto natürlich auffüllen (LaMa, gerechnet in Kacheln von 512 Punkten) ----------
_S=None
def netz():
    global _S
    if _S is None:
        import onnxruntime as ort
        o=ort.SessionOptions(); o.intra_op_num_threads=4; _S=ort.InferenceSession(zw("daten/lama.onnx"),o,providers=["CPUExecutionProvider"])
    return _S
def kachel(b,m):   # b: Bild (BGR, 0–255), m: Maske (0/255)
    h,w=b.shape[:2]; f=512/max(h,w); B=cv2.resize(b,(512,512),interpolation=cv2.INTER_AREA if f<1 else cv2.INTER_CUBIC); M=cv2.resize(m,(512,512),interpolation=cv2.INTER_NEAREST)
    x=B[...,::-1].astype(np.float32).transpose(2,0,1)[None]/255; y=(M>127).astype(np.float32)[None,None]; s=netz(); e=[i.name for i in s.get_inputs()]; r=s.run(None,{e[0]:x,e[1]:y})[0][0].transpose(1,2,0); r=(r if r.max()>2 else r*255).clip(0,255)[...,::-1]
    return cv2.resize(r.astype(np.float32),(w,h),interpolation=cv2.INTER_CUBIC)
def maske(shape,polys,dehn=3):
    m=np.zeros(shape[:2],np.uint8)
    for p in polys: cv2.fillPoly(m,[np.int32(p)],255)
    return cv2.dilate(m,np.ones((dehn,dehn),np.uint8)) if dehn>1 else m
def fuelle(b,polys,kasten,dehn=3,weich=1.6):
    """Flächen (Vielecke) auffüllen; kasten: Umgebung (x0,y0,x1,y1), die das Netz dabei sieht"""
    m=maske(b.shape,polys,dehn); x0,y0,x1,y1=kasten; s=(slice(y0,y1),slice(x0,x1)); r=kachel(b[s],m[s]); a=np.clip(cv2.GaussianBlur((m[s]>0).astype(np.float32),(0,0),weich)*1.6,0,1)[...,None]; o=b.copy(); o[s]=(b[s]*(1-a)+r*a).clip(0,255).astype(np.uint8); return o
