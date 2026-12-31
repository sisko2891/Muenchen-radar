# 4. Alpen: zwei Aufnahmen vom selben Standort, Gebäude davor entfernen, Gratlinie suchen, Schnee und Fels als Helligkeitsfeld, Farben je Himmel: python alpen.py
import cv2,numpy as np
from hilfen import *
# ---------- Berge freilegen ----------
def leinwand():
    """beide Fotos auf eine gemeinsame Leinwand: Maß 0,4 je Punkt des Hauptfotos (halbe Größe), Ursprung x=-110, y=380"""
    M=.4; X0,Y0,X1,Y1=-110,380,5070,1290; W,H=int((X1-X0)*M),int((Y1-Y0)*M); A=np.float64([[M,0,-X0*M],[0,M,-Y0*M],[0,0,1]])
    u=cv2.GaussianBlur(cv2.imread(zw("daten/weit.jpg")),(0,0),1.05); c=cv2.GaussianBlur(cv2.imread(zw("daten/stadt.jpg")),(0,0),2.1)
    return cv2.warpPerspective(c,A@np.diag([.5,.5,1.]),(W,H),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT),cv2.warpPerspective(u,A@np.load(zw("H_weit.npy")),(W,H),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
O=148; HZ=299     # Rand oben für quadratische Kacheln; Zeile des Horizonts
def sauber():
    c,u=leinwand(); c[:,:46]=c[:,46:47]; H,W=c.shape[:2]
    p=lambda b:cv2.copyMakeBorder(b,O,0,0,0,cv2.BORDER_REFLECT_101); c,u=p(c),p(u); v=lambda b,l,x0:fuelle(b,[[(x,y+O) for x,y in q] for q in l],(x0,0,x0+512,512),3,1.6)
    c=v(c,[R(326,196,348,364),R(308,250,366,364),R(126,238,184,364),R(36,215,64,300)],40); c=v(c,[R(505,150,527,364),R(486,215,545,364),R(560,218,584,364),R(404,284,500,364)],270)
    c=v(c,[R(808,104,936,364),R(688,280,812,364)],620); c=v(c,[R(862,242,1012,266),R(966,244,1010,364),R(920,300,1100,364)],820); c=v(c,[R(1150,276,1210,364)],1000)[:, :1412]
    u=v(u,[[(1394,170),(1424,164),(1432,252),(1402,300),(1396,300)],R(1440,170,1460,300),R(1392,205,1412,300)],1180); u=v(u,[R(1090,284,1510,308)],1040); u=v(u,[R(1925,268,1996,364),R(1700,308,1775,364)],1560)
    return c[O:],u[O:]
# grober Verlauf des Grats in beiden Fotos (Spalte, Zeile)
GC=[(45,45),(75,48),(100,50),(130,52),(150,62),(165,72),(185,78),(210,82),(235,85),(260,86),(280,75),(295,60),(310,53),(330,58),(345,63),(360,68),(385,72),(400,68),(410,60),(430,62),(450,68),(470,76),(490,78),(510,73),(530,70),(560,72),(590,72),(615,72),(640,75),(660,72),(680,68),(700,66),(720,68),(750,64),(765,66),(785,72),(800,76),(820,80),(845,84),(870,88),(895,88),(925,90),(950,92),(975,92),(1000,84),(1010,80),(1030,84),(1060,92),(1090,98),(1120,102),(1140,98),(1160,90),(1185,80),(1200,78),(1215,82),(1240,92),(1270,98),(1300,103),(1320,98),(1350,92),(1380,92),(1411,98)]
GU=[(1150,105),(1165,95),(1180,85),(1198,78),(1215,85),(1240,90),(1270,97),(1300,100),(1310,97),(1330,92),(1350,92),(1370,97),(1390,102),(1420,110),(1460,117),(1490,127),(1512,137),(1530,132),(1545,122),(1570,116),(1600,118),(1640,112),(1665,113),(1700,120),(1730,128),(1755,132),(1790,123),(1820,118),(1840,108),(1870,92),(1890,83),(1920,80),(1945,76),(1965,82),(1990,90),(2005,91),(2030,103),(2050,118),(2071,130)]
def grat(g,pk,xa,xe,br=9):
    """genaue Gratlinie: Weg mit den stärksten Kanten in der Nähe des groben Verlaufs"""
    x=np.arange(xa,xe); m=np.interp(x,[p[0] for p in pk],[p[1] for p in pk]); k=np.abs(cv2.Sobel(G(g,1.1),cv2.CV_32F,0,1,ksize=3)); k=k/np.percentile(k[40:150,xa:xe],97); n=2*br+1; C=np.stack([k[np.clip(np.round(m).astype(int)+d-br,0,g.shape[0]-1),x] for d in range(n)],1).clip(0,1.2); C=1.2-C+.012*np.abs(np.arange(n)-br)[None]; D=C.copy(); W=np.zeros(C.shape,int); dm=np.round(m).astype(int)
    for i in range(1,len(x)):
        for d in range(n):
            s=dm[i]-dm[i-1]; b=1e9
            for e in(-2,-1,0,1,2):
                j=d+s+e
                if 0<=j<n and D[i-1,j]+.10*abs(e)<b: b=D[i-1,j]+.10*abs(e); W[i,d]=j
            D[i,d]=C[i,d]+b
    y=np.zeros(len(x)); d=int(np.argmin(D[-1]))
    for i in range(len(x)-1,-1,-1): y[i]=dm[i]+d-br; d=W[i,d]
    return x,cv2.GaussianBlur(y.astype(np.float32)[None],(0,0),.8)[0]
def feld(b,gy,xa,kanal,mind):
    """Schneeanteil 0..1: über dem örtlichen Dunst (weiträumig kleinste Helligkeit), bezogen auf den hellsten Schnee der Zeile"""
    v=kanal(b.astype(np.float32)/255); H,W=v.shape; Y=np.arange(H)[:,None]; m=(Y>gy[None]+1)&(Y<HZ-3); X=np.arange(W)
    f=v.copy()                                        # Himmel durch die Farbe knapp unter dem Grat ersetzen
    for x in range(W): k=int(gy[x])+4; f[:k,x]=np.median(v[k:k+10,x]) if x>=xa else v[:k,x]
    f[:, :xa]=f[:,xa:xa+1]; q=cv2.resize(G(f,1.5),None,fx=.25,fy=.25,interpolation=cv2.INTER_AREA); q=cv2.erode(q,np.ones((9,37),np.uint8),borderType=cv2.BORDER_REPLICATE); q=G(cv2.dilate(q,np.ones((5,21),np.uint8),borderType=cv2.BORDER_REPLICATE),9); lo=cv2.resize(q,(W,H),interpolation=cv2.INTER_CUBIC); d=v-lo; hi=np.zeros(H)
    for y in range(H):
        r=(np.abs(Y[:,0]-y)<=6); z=d[r][m[r]]
        if z.size>200: hi[y]=np.percentile(z,99.3)
    g=hi>0; hi=np.interp(np.arange(H),np.where(g)[0],hi[g]); hi=np.maximum(cv2.GaussianBlur(hi.astype(np.float32)[None],(0,0),9)[0],mind); return (d/hi[:,None]).astype(np.float32)
def bergfeld():
    """Schneefeld und Grat über beide Fotos, links Hauptfoto, rechts Panoramafoto"""
    c,u=sauber(); gc=cv2.cvtColor(c,cv2.COLOR_BGR2GRAY).astype(np.float32); ur=u[...,1].astype(np.float32)
    xc,yc=grat(gc,GC,46,1411); xu,yu=grat(ur,GU,1151,2071); H=c.shape[0]; yC=np.interp(np.arange(1412),xc,yc); yU=np.interp(np.arange(2072),xu,yu)
    tc=feld(c,yC,46,lambda b:b[...,2]*.7+b[...,1]*.3,.11); tu=feld(G(u,.8),yU,1151,lambda b:b[...,1]*.75+b[...,2]*.25,.13); w=st(np.arange(2072),1215,1330)
    T=np.zeros((H,2072),np.float32); T[:,:1412]=tc*(1-w[:1412]); T+=tu*w; g=np.where(np.arange(2072)<1412,np.r_[yC,np.zeros(660)]*(1-w),0)+yU*w; return T[:,46:],g[46:].astype(np.float32)
# ---------- nahtlose Kachel ----------
def nahtlos():
    """Bergfeld ohne Spiegelung wiederholbar machen: Naht dort, wo Grat und Zeichnung zusammenpassen → Feld, Grat, erste Spalte"""
    t,g=bergfeld(); t,g=t.copy(),g.copy(); H,W=t.shape; Y=np.arange(H)[:,None].astype(np.float32); X=np.arange(W)
    # untere, dunstige Zone: Reste der Füllung (Kästchen) herausglätten
    lo=cv2.GaussianBlur(t,(0,0),34,sigmaY=7); m=st(np.broadcast_to(Y,t.shape),175,215)[...]; t=t*(1-m)+lo*m
    fein=G(t,1.3); sch=np.clip(1-np.abs(G(t,2.2)-.0)/.16,0,1)*st(np.broadcast_to(Y,t.shape),105,150)*.8; t=t*(1-sch)+fein*sch
    # helle Kappen genau am Grat dämpfen
    d=Y-g[None]; t=np.where(d<7,np.minimum(t,.74+.26*np.clip(d/7,0,1)),t)
    N=44; best=None
    for c in range(1786,1975,2):
        for b in range(40,300,2):
            if c+N>=W or b-N<0: continue
            dg=g[c-N:c+N]-g[b-N:b+N]; k=np.abs(dg).mean()+1.5*abs(dg.mean())
            s=int(round(dg.mean())); A=t[60:200,c-N:c+N:2]; B=t[60-s:200-s,b-N:b+N:2]
            if B.shape!=A.shape: continue
            f=k*.30+np.abs(A-B).mean()*26+max(0,1500-(c-b))*.01
            if best is None or f<best[0]: best=(f,c,b,dg.mean())
    _,c,b,_=best
    # Überblendung in der Breite 2N mit angepasstem Grat
    P=c-b; k=np.arange(-N,N); w=st(k,-N*.62,N*.62); gz=g[c-N:c+N]*(1-w)+g[b-N:b+N]*w
    def schieb(T,x0,gn):     # Spalten so versetzen, dass der Grat bei gn liegt; nach unten auslaufend
        o=np.zeros((H,2*N),np.float32)
        for i in range(2*N): dd=(gn[i]-g[x0-N+i])*np.exp(-np.maximum(Y[:,0]-gn[i],0)/60.); o[:,i]=np.interp(Y[:,0]-dd,Y[:,0],T[:,x0-N+i])
        return o
    a1,a2=schieb(t,c,gz),schieb(t,b,gz)
    # Schnittweg mit kleinstem Unterschied, weich überblendet
    e=G(np.abs(a1-a2),1.)+.0009*np.abs(k)[None]; D=e.copy(); V=np.zeros(e.shape,int)
    for y in range(1,H):
        q=np.stack([np.r_[9e9,D[y-1,:-1]],D[y-1],np.r_[D[y-1,1:],9e9]]); V[y]=q.argmin(0)-1; D[y]=e[y]+q.min(0)
    s=np.zeros(H,int); s[-1]=D[-1].argmin()
    for y in range(H-1,0,-1): s[y-1]=np.clip(s[y]+V[y,s[y]],0,2*N-1)
    w2=st(np.arange(2*N)[None]-s[:,None],-9,9); mitte=a1*(1-w2)+a2*w2
    # Kachel: beginnt bei b, Länge P; Nahtbereich mittig auf c liegt am Ende/Anfang
    T=t[:,b:c].copy(); gg=g[b:c].copy(); T[:,-N:]=mitte[:,:N]; gg[-N:]=gz[:N]; T[:,:N]=mitte[:,N:]; gg[:N]=gz[N:]; return T.astype(np.float32),gg.astype(np.float32),b
# ---------- Farben je Himmel ----------
SA=.17/.4; AH=130         # CSS-Punkte je Leinwandpunkt; Höhe der Ebene über dem Horizont
# Fels, Schnee, Grunddunst
F_=dict(tag=((.335,.465,.625),(.930,.955,.985),.12),morgen=((.455,.405,.520),(.965,.790,.735),.16),abend=((.420,.320,.430),(.975,.700,.560),.16),nacht=((.070,.100,.175),(.215,.265,.375),.10))
SX=.476            # Alpen etwas breiter gezogen: eine Kachel reicht vom Olympiaturm bis zu den Kirchen
def alpen(n,t,g,b0):
    """Bild der Alpen (Farbe, Deckung) für einen Himmel"""
    H,W=t.shape; f=SA*K; fx=SX*K; w=int(round(W*fx)); fx=w/W; hh=AH*K+12*K
    t3=np.hstack([t[:,-40:],t,t[:,:40]]); g3=np.r_[g[-40:],g,g[:40]]; M=np.float32([[fx,0,-40*fx],[0,f,AH*K-299*f]]); T=cv2.warpAffine(G(t3,.55),M,(w,hh),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
    gx=np.interp(np.arange(w)/fx+40,np.arange(W+80),g3)*f+AH*K-299*f; Y=np.arange(hh)[:,None].astype(np.float32); a=np.clip(Y-gx[None]+.6,0,1); ho=(AH*K-Y)/K      # Höhe über dem Horizont
    fels,schnee,_=F_[n]; fels,schnee=np.float32(fels),np.float32(schnee); du=hx(HIMMEL[n][0][1]); du2=himmel(n,np.float32([26]))[0]
    hz=np.clip(np.exp(-np.maximum(ho,0)/ (30 if n!='nacht' else 22)),0,1)*.92+F_[n][2]*(1-ho/120).clip(0,1); hz=hz.clip(0,.97)
    s=(T*(1-hz*.9)).clip(-.12,1); s=np.sign(s)*np.abs(s)**1.08
    c=fels+(schnee-fels)*s[...,None]; m=np.clip(ho/34,0,1)[...,None]; dz=du*(1-m)+du2*m; c=(c*(1-hz[...,None])+dz*hz[...,None]).clip(0,1).astype(np.float32); a=np.broadcast_to(a,(hh,w)).astype(np.float32)
    # Lage: stadt_h x=2075 steht hinter den Kirchtürmen (Ebene x=1727)
    x0=int(round((1727-((2075+110)*.4-46-b0)*SX)*K)); i=(np.arange(FB*K)-x0)%w; return c[:,i],a[:,i]
if __name__=="__main__":
    q=nahtlos()
    for n in ZEITEN:
        if n!="grau": c,a=alpen(n,*q); np.savez_compressed(zw(f"e_alpen_{n}.npz"),c=c,a=a)      # bei trübem Himmel sind die Alpen nicht zu sehen
