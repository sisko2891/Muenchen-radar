# Fertige Bilder: gerechnete Ebenen entwickeln wie ein Foto (Belichtung, Gradation, Farbe, Lichtschein je Tageszeit), dazu die Wolken
# python ausgabe.py tag morgen abend nacht grau nachtgrau → img/pano-<ebene>-<zeit>-<satz>.webp · python ausgabe.py css → Farbverläufe für --verlauf in index.html
import sys,os
import numpy as np,OpenEXR
from PIL import Image
from scipy.ndimage import gaussian_filter
from wege import zw,ZIEL
srgb=lambda x:np.where(x<=.0031308,12.92*x,1.055*np.clip(x,1e-9,None)**(1/2.4)-.055)
def lies(d): return OpenEXR.File(d).channels()["RGBA"].pixels.astype(np.float32)
def film(x,bel=1.):   # weiche Schulter wie bei einem Foto, unten leicht angezogen
    x=np.clip(x*bel,0,None); return np.clip((x*(2.51*x*.8+.10))/(x*(2.43*x*.8+.62)+.12),0,1)
lin=lambda h:np.where((c:=np.array([int(h[i:i+2],16)/255 for i in(1,3,5)]))<=.04045,c/12.92,((c+.055)/1.055)**2.4)
# Belichtung je Ebene; Himmel: Stufen vom Horizont (0) bis oben (738 Punkte darüber)
E={
 "tag":  dict(bel=.80,al=.80,saett=1.06,kon=1.10,himmel=[(0,"#a9c3d8"),(30,"#9dbcd6"),(80,"#77a0c5"),(150,"#4b79a6"),(240,"#2b5582"),(340,"#1f426c"),(450,"#152d4c"),(570,"#0f1c35"),(738,"#0a1120")],wolke=("evening_road_01_puresky",.17,(1.02,1.0,.97)),wm=.30),
 "morgen":dict(bel=.92,schein=.10,al=.92,saett=1.03,kon=1.07,himmel=[(0,"#dcb3a0"),(30,"#cfa7a4"),(80,"#a08fa4"),(150,"#6f769a"),(240,"#46547f"),(340,"#2c3b64"),(450,"#1b2849"),(570,"#111b36"),(738,"#0a1120")],wolke=("kloppenheim_06_puresky",.24,(1.12,1.0,.92)),wm=.385),
 "abend":dict(bel=.95,schein=.22,al=.95,saett=1.05,kon=1.08,himmel=[(0,"#e2a883"),(30,"#d99a80"),(80,"#b07b80"),(150,"#785e7b"),(240,"#4b466c"),(340,"#31355a"),(450,"#1f2746"),(570,"#121a34"),(738,"#090f1e")],wolke=("belfast_sunset_puresky",.55,(1.12,.98,.92)),wm=.22),
 "nacht":dict(bel=1.55,schein=.55,al=2.9,al_dunst=("#343a50",.52,.10,.42),saett=.95,kon=1.04,himmel=[(0,"#4d4a5c"),(25,"#3b4057"),(70,"#28334f"),(140,"#1a2642"),(240,"#121c34"),(380,"#0c1428"),(560,"#080e1d"),(738,"#060a14")],wolke=("evening_road_01_puresky",.10,(1.05,1.0,.95)),wm=.22),
 "grau": dict(bel=.86,schein=.06,saett=.86,kon=1.04,himmel=[(0,"#77838f"),(30,"#6e7a87"),(80,"#5d6977"),(150,"#4a5665"),(240,"#374352"),(340,"#283340"),(450,"#1c2531"),(570,"#141b27"),(738,"#0c121c")],wolke=("overcast_soil_puresky",.62,(1.0,1.0,.99)),wm=.62,dunkel=.95),
 "nachtgrau":dict(himmel=[(0,"#45434e"),(30,"#3b3c49"),(80,"#2f3341"),(150,"#252a38"),(240,"#1b212e"),(340,"#141a26"),(450,"#0f141e"),(570,"#0b0f18"),(738,"#080b12")],wolke=("overcast_soil_puresky",.42,(1.04,1.0,.95)),wm=.62,dunkel=.95),
}
# Gütestufen (WebP): so klein, dass man an der Wand noch nichts davon sieht
GUETE=dict(alpen=76,fern=80,nah=80,oly=84,kir=84,wolken=84)
SATZ=2   # steht im Dateinamen; bei neuen Bildern erhöhen (auch in index.html und js/skin.js, s. LIESMICH.md)
FB=2400   # Breite der durchgehenden Ebenen (CSS-Punkte)
def gradation(c,kon,saett):
    c=np.clip(c,0,1); c=np.clip(.5+(c-.5)*kon-.012*(kon-1)*10,0,1) if kon!=1 else c; g=(c@np.array([.30,.59,.11]))[...,None]; return np.clip(g+(c-g)*saett,0,1)
def entwickle(a,bel,z): al=a[...,3:]; c=np.where(al>1e-3,a[...,:3]/np.maximum(al,1e-3),0); return np.concatenate([gradation(srgb(film(c,bel)),z["kon"],z["saett"]),np.clip(al,0,1)],-1)
def kleiner(a,w,h):   # flächentreu verkleinern mit vorvervielfachter Deckung
    q=a.copy(); q[...,:3]*=q[...,3:]; k=[Image.fromarray(q[...,i].astype(np.float32)).resize((w,h),Image.LANCZOS) for i in range(4)]; q=np.stack([np.asarray(x) for x in k],-1); al=np.clip(q[...,3:],0,1); return np.concatenate([np.where(al>1e-3,q[...,:3]/np.maximum(al,1e-3),0),al],-1)
def spar(a,datei,q=88): Image.fromarray((np.clip(a,0,1)*255+.5).astype(np.uint8)).save(datei,quality=q,method=5,alpha_quality=95); return os.path.getsize(datei)//1024
def himmel(n,W=1180,H=820,K=1.5):
    z=E[n]; w,h=int(W*K),int(H*K); y=(np.arange(h)[::-1]+.5)/K-82; s=z["himmel"]; o=np.array([q[0] for q in s],float); f=np.array([lin(q[1])**(1/2.2) for q in s]); v=np.stack([np.interp(np.clip(y,0,None),o,f[:,i]) for i in range(3)],-1); v=gaussian_filter(v,(14*K,0),mode="nearest"); im=np.repeat(v[:,None],w,1).astype(np.float32)
    name,st,ton=z["wolke"]; ziel=zw(f"wolke_{name}.npy")
    if not os.path.exists(ziel):
        import grund; p=zw(f"daten/himmel/{name}_4k.hdr"); np.save(ziel+".tmp.npy",grund.lies(p)[...,:3]); os.replace(ziel+".tmp.npy",ziel)
    a=np.load(ziel); ah,aw=a.shape[:2]; m0=z["wm"]; bw=.36   # Ausschnitt der Himmelskugel
    x=((m0+(np.arange(w)/w-.5)*bw)%1)*aw; e=np.clip(y,0,None)/738*48+1.2; yy=(90-e)/180*ah; xi=np.clip(x,0,aw-1.01); yi=np.clip(yy,0,ah-1.01); x0,y0=xi.astype(int),yi.astype(int); fx,fy=(xi-x0)[None,:,None],(yi-y0)[:,None,None]; q=(a[y0][:,x0]*(1-fx)+a[y0][:,(x0+1)%aw]*fx)*(1-fy)+(a[y0+1][:,x0]*(1-fx)+a[y0+1][:,(x0+1)%aw]*fx)*fy
    l=np.log(np.clip(q@np.array([.25,.65,.10]),1e-4,None)); r=l-gaussian_filter(l,(70*K,110*K),mode="nearest"); r=gaussian_filter(r,1.0*K); r=np.where(r>0,np.clip(r,0,1.1),np.clip(r,-.9,0)*z.get("dunkel",.45)); hoehe=np.clip(np.interp(y,[0,25,90,260,420,738],[.0,.35,1.,.9,.45,.25]),0,1)[:,None]; im*=np.exp(st*(r*hoehe)[...,None]*np.array(ton)); return np.clip(im,0,1)**2.2   # linear
def D(b): return np.where(b<=.25,((16*b-12)*b+4)*b,np.sqrt(np.clip(b,0,1)))
def weich(b,s): return np.where(s<=.5,b-(1-2*s)*b*(1-b),b+(2*s-1)*(D(b)-b))   # „soft-light“ wie im Browser
def loese(b,t): return np.clip(np.where(t<=b,.5-(b-t)/np.maximum(2*b*(1-b),1e-3),.5+(t-b)/np.maximum(2*(D(b)-b),1e-3)),0,1)
def stufen(n,genau=1.):
    """Farbstufen des Verlaufs für die Seite: so wenige, dass die geraden Stücke dazwischen höchstens „genau“ Helligkeitsstufen danebenliegen"""
    s=E[n]["himmel"]; hexa=lambda h:np.array([int(h[i:i+2],16) for i in(1,3,5)],float); o=np.array([q[0] for q in s],float); f=np.array([lin(q[1])**(1/2.2) for q in s]); y=np.arange(0,739.); v=np.stack([np.interp(y,o,f[:,i]) for i in range(3)],-1); v=gaussian_filter(np.concatenate([v[:1].repeat(60,0),v,v[-1:].repeat(60,0)]),(14,0))[60:-60]; c=np.round(srgb(np.clip(v,0,1)**2.2)*255); c[-1]=hexa(s[-1][1]); p=[0,738]
    while len(p)<14:
        g=np.stack([np.interp(y,p,c[p,i]) for i in range(3)],-1); d=np.abs(g-c).max(-1); k=int(np.argmax(d))
        if d[k]<=genau+.5 or min(k,738-k)<12: break
        p=sorted(p+[k])
    return [(q,"#%02x%02x%02x"%tuple(int(x) for x in c[q])) for q in p]
def verlauf(st,y): o=np.array([q[0] for q in st],float); f=np.array([[int(q[1][i:i+2],16)/255 for i in(1,3,5)] for q in st]); return np.stack([np.interp(np.clip(y,0,738),o,f[:,i]) for i in range(3)],-1)
def css(st): return "linear-gradient(180deg,"+",".join(f"{c} "+("0" if q==738 else "calc(100% - 82px)" if q==0 else f"calc((100% - 82px)*{1-q/738:.3f})".replace("*0.","*.")) for q,c in st[::-1])+")"
def wolken(n,datei,K=1.5):
    T=srgb(himmel(n,K=K)); h,w=T.shape[:2]; B=verlauf(stufen(n),(np.arange(h)[::-1]+.5)/K-82)[:,None].repeat(w,1); S=loese(B,T); fertig=weich(B,S); k=spar(S,datei,GUETE["wolken"]); return k,fertig
def fuss(A):
    """Alpen nach unten schließen: das Vorland im Dunst läuft unter dem Horizont weiter, sonst blitzt dort der helle Himmel durch"""
    h,w=A.shape[:2]; al=A[...,3]>.5; u=np.where(al.any(0),h-1-np.argmax(al[::-1],0),h-1); x=np.arange(w); f=np.stack([gaussian_filter(np.where(al.any(0),A[np.maximum(u-2,0),x,k],0),20,mode="nearest") for k in range(3)],-1); y=np.arange(h)[:,None]; m=(y>u[None])&al.any(0)[None]; B=A.copy(); B[m]=np.concatenate([np.repeat(f[None],h,0),np.ones((h,w,1))],-1)[m]; return B
def schein(a,e,K,st):
    """Lichtschein um helle Stellen wie in einem echten Objektiv: a = Rohbild (linear, vorvervielfacht), e = entwickeltes Bild"""
    L=np.clip(a[...,:3]-1.0,0,5); G=sum(w*np.stack([gaussian_filter(L[...,i],s*K) for i in range(3)],-1) for s,w in((1.,.22),(3.5,.33),(11.,.45)))*st; g=np.clip(srgb(G),0,1); al=e[...,3:]; q=e[...,:3]*al; q=q+g*(1-q); m=al+(1-al)*g.max(-1,keepdims=True); return np.concatenate([np.where(m>1e-3,q/np.maximum(m,1e-3),0),m],-1)
def dunst(a,F,K):
    """Baumgürtel vor dem Olympiapark im selben Bodendunst wie die ferne Stadt dahinter: Farbe dort abnehmen, nach unten zunehmend einmischen"""
    h,w=a.shape[:2]; y=(np.arange(h)[::-1]+.5)/K; x0=int((FB-1180)/2*2); q=F[-int(80*2):-int(60*2),x0:x0+int(420*2)]; al=q[...,3]>.9; c=np.median(q[...,:3][al],0); k=np.interp(y,[56,66,74,84,96],[.55,.48,.34,.12,.0])[:,None,None]; o=a.copy(); o[...,:3]=a[...,:3]*(1-k)+c*k*a[...,3:]; return o
def rand(a,n,K):
    """Olympiapark: Unterkante und rechter Rand weich auslaufen"""
    h,w=a.shape[:2]; y=(np.arange(h)[::-1]+.5)/K; x=(np.arange(w)+.5)/K; a=a.copy(); al=a[...,3]>.5; unten=np.where(al.any(0),h-1-np.argmax(al[::-1],0),0); uy=(h-1-unten)/K; uy=gaussian_filter(uy.astype(float),6*K); rng=np.random.default_rng(4); zack=gaussian_filter(rng.normal(size=w),1.2*K); zack=zack/zack.std()*1.1; f=np.clip((y[:,None]-(uy+zack*.3+.2)[None])/1.2,0,1)*np.clip((w/K-x)/46,0,1)[None]; a[...,3]*=f*f*(3-2*f); a[...,:3]*=(f*f*(3-2*f))[...,None]; return a
def bilder(n,Z):
    z=E[n]; aus={}; FERN=None
    if "bel" in z:
        if "al" in z:
            A=fuss(np.load(zw(f"alpen_{n}.npy")).astype(np.float32)); A=entwickle(A,z["al"],z)
            if "al_dunst" in z:   # nachts: Mondlicht fast farblos, unten im Lichtdunst der Stadt
                f,u,o,sa=z["al_dunst"]; f=np.array([int(f[i:i+2],16)/255 for i in(1,3,5)]); y=(np.arange(A.shape[0])[::-1]+.5)/2-36.5; g=(A[...,:3]@np.array([.30,.59,.11]))[...,None]; t=np.interp(y,[0,80],[u,o])[:,None,None]; A[...,:3]=(g+(A[...,:3]-g)*sa)*(1-t)+f*t
            aus["alpen"]=spar(A,f"{Z}pano-alpen-{n}-{SATZ}.webp",GUETE["alpen"])
        for e,K,w,h in(("fern",2,FB,160),("nah",2,FB,90),("oly",3,490,300),("kir",3,400,300)):
            a=lies(zw(f"{n}_{e}.exr")); assert a.shape[:2]==(h*K,w*K),(n,e,a.shape)
            if e=="fern": FERN=a
            if e=="oly": a=rand(dunst(a,FERN,K),n,K)
            bl=z["bel"]*z.get("b_"+e,1.); a0=a; a=entwickle(a,bl,z)
            if "schein" in z: a=schein(np.concatenate([a0[...,:3]*bl,a0[...,3:]],-1),a,K,z["schein"])
            a=kleiner(a,w*2,h*2) if K!=2 else a; aus[e]=spar(a,f"{Z}pano-{dict(kir='kirchen').get(e,e)}-{n}-{SATZ}.webp",GUETE[e])
    aus["wolken"]=wolken(n,f"{Z}pano-wolken-{n}-{SATZ}.webp")[0]; return aus
if __name__=="__main__":
    if sys.argv[1:]==["css"]:
        for n in E: print(n,css(stufen(n)))
        sys.exit()
    for n in sys.argv[1:]: aus=bilder(n,ZIEL+"/"); print(n,aus,"zusammen",sum(aus.values()),"KB",flush=True)
