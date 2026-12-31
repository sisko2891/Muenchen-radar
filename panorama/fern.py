# 5. Ferne Stadt über die volle Breite: Hauptfoto ohne Kräne, in einer Folge von 3420 Punkten nahtlos aneinandergesetzt, je Himmel ausgeleuchtet: python fern.py
import cv2,numpy as np
from concurrent.futures import ThreadPoolExecutor
from hilfen import *
def strich(x0,y0,x1,y1,d): n=np.float32([-(y1-y0),x1-x0]); n=n/np.linalg.norm(n)*d/2; return [(x0+n[0],y0+n[1]),(x1+n[0],y1+n[1]),(x1-n[0],y1-n[1]),(x0-n[0],y0-n[1])]
def ohne_kraene():
    b=cv2.imread(zw("stadt_f.png"))
    links=[R(652,1050,828,1475),R(626,1208,664,1238),R(796,1178,1030,1228),R(912,1100,1030,1150),R(958,1100,990,1285),R(810,1080,830,1300)]
    b1=fuelle(b,links,(500,1012,1012,1524),5,1.6)
    rotkran=[R(1000,1100,1128,1136),R(1000,1192,1128,1232),R(1018,1192,1062,1296),R(866,1236,892,1252)]
    b1=fuelle(b1,rotkran,(760,1012,1272,1524),5,1.6)
    rest2=[R(1002,1178,1050,1224),R(898,1154,912,1170),R(896,1222,908,1240)]
    b1=fuelle(b1,rest2,(700,1012,1212,1524),5,1.8)
    r1=[R(2226,994,2402,1046),R(2336,1000,2366,1406),R(2256,1146,2616,1181),R(2436,1180,2616,1216),R(2324,1193,2450,1238),R(2392,1206,2418,1406),R(2504,1150,2531,1348),R(2220,1160,2324,1208),R(2220,1160,2262,1404),strich(2240,1241,2692,1130,11)]
    b2=fuelle(b,r1,(2200,1010,2712,1522),3,1.4)
    jib=[[(2220,1240),(2300,1243),(2680,1256),(2680,1304),(2624,1303),(2624,1332),(2560,1332),(2545,1300),(2220,1288)],R(2578,1376,2606,1416),R(2588,1410,2597,1524)]
    b2=fuelle(b2,jib,(2160,1010,2672,1522),3,1.4)
    gross=[[(2676,1112),(2704,1112),(2722,1165),(2724,1262),(2650,1262),(2670,1180)],R(2640,1250,2740,1440),R(2644,1400,2728,1524),R(2700,1258,2932,1314),strich(2692,1130,2862,1268,9),strich(2692,1134,2816,1268,9),strich(2700,1130,2900,1262,9),R(2812,1258,2886,1356),R(2866,1250,2932,1312),R(2772,1076,2900,1128),R(2848,1092,2884,1412),R(2874,1296,2896,1352)]
    b2=fuelle(b2,gross,(2500,1010,3012,1522),3,1.4)
    klein=[[(3186,1262),(3300,1262),(3330,1256),(3386,1276),(3386,1300),(3340,1296),(3300,1292),(3186,1278)],R(3364,1280,3382,1386),R(3364,1188,3420,1212),R(3352,1255,3368,1394)]
    b2=fuelle(b2,[strich(2742,1190,2812,1246,34)],(2500,1010,3012,1522),3,1.4)
    b2=fuelle(b2,klein,(2908,1010,3420,1522),3,1.4)
    b1[:,2100:]=b2[:,2100:]; return b1[...,::-1].astype(np.float32)/255
def streifen():
    """eine Folge von 3420 stadt_h-Punkten: links vom Rathausturm echt · hinter dem Kirchenschiff gespiegelt · rechts der Türme echt; Horizont eingeebnet"""
    b=ohne_kraene()[1040:1560]; H,W=b.shape[:2]; X,Y=np.meshgrid(np.arange(W,dtype=np.float32),np.arange(H,dtype=np.float32)); v=np.interp(np.arange(W),[0,1000,2245,3420],[0,0,-13,-30]).astype(np.float32)
    e=cv2.remap(b,X,Y+v[None],cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    q=e.copy(); m=e[:, np.clip(4490-np.arange(W),0,W-1)]; q[:,1012:2245]=m[:,1012:2245]; w=st(np.arange(1006,1012+70),1006,1080)[None,:,None]; q[:,1006:1082]=e[:,1006:1082]*(1-w)+m[:,np.arange(1006,1082)].clip(0,1)*w
    # zwischen dem Ministerium und den Kirchen: Bäume und Häuser vom rechten Bildteil statt der Stelle, an der im Foto der Rathausturm stand
    d=np.concatenate([e[:,2290:2915],e[:,2914:2560:-1]],1); mh=G(vieleck([[(622,182),(680,182),(680,232),(622,232)]],H,d.shape[1]).astype(np.float32),5)[...,None]; d=d*(1-mh)+np.roll(d,-74,1)*mh; n0=636; n1=n0+d.shape[1]; gl=lambda z:np.stack([cv2.GaussianBlur(z[:222,:,i].mean(1)[None],(0,0),14)[0] for i in range(3)],-1); fuell=lambda z:np.concatenate([z,np.repeat(z[-1:],H-222,0)],0)
    ga=fuell(gl(e[:,540:640])/gl(d[:,:160])); gb=fuell(gl(q[:,n1:n1+160])/gl(d[:,-160:])); t=st(np.arange(d.shape[1]).astype(np.float32),0,d.shape[1])[None,:,None]; d=(d*(ga[:,None]*(1-t)+gb[:,None]*t)).clip(0,1)
    d=np.concatenate([d[:,46:0:-1],d,d[:,-2:-62:-1]],1); x0=n0-46; x1=x0+d.shape[1]; xs=np.arange(x0,x1).astype(np.float32); yy=np.arange(H)[:,None]
    w=np.where(yy<246,st(xs,x0,n0+10)[None],(xs>=n0+4)[None].astype(np.float32))*(1-st(xs,n1,n1+58))[None]; w=w[...,None]; q[:,x0:x1]=q[:,x0:x1]*(1-w)+d*w
    # Nahtstelle rechtes Ende → linker Anfang
    r=np.arange(H)[:,None]+1040; h=cv2.cvtColor(q,cv2.COLOR_RGB2HSV); laub=np.clip(1-np.abs(h[...,0]-38)/22,0,1)*st(-X,-250,-190)*st(r,1255,1300); g=q.mean(2,keepdims=True); q=q*(1-laub[...,None]*.85)+(g*np.float32([.92,.97,1.0]))*laub[...,None]*.85      # unscharfes Laub im Vordergrund entfärben
    ko=600; za=np.stack([cv2.GaussianBlur(q[:,:140,i].mean(1)[None],(0,0),12)[0] for i in range(3)],-1); ze=np.stack([cv2.GaussianBlur(q[:,-140:,i].mean(1)[None],(0,0),12)[0] for i in range(3)],-1); zi=(za+ze)/2
    wa=(1-st(np.arange(W),0,ko))[None,:,None]; wb=st(np.arange(W),W-ko,W)[None,:,None]; q=(q*(1+(zi/za-1)[:,None]*wa)*(1+(zi/ze-1)[:,None]*wb)).clip(0,1)
    v=q.copy(); kb=np.interp(r[:,0],[1150,1200,1275,1330],[210,200,54,46]).astype(np.float32)      # oben breit, unten schmal überblenden
    we=np.clip(np.arange(W)[None]/kb[:,None],0,1); we=(we*we*(3-2*we))[...,None]; q=v*we+v[:,::-1]*(1-we); return tagfarbe(q).astype(np.float32)
FH=160      # Höhe der Ebene
# Umriss des Hochhauses, das über den Horizont ragt
TECH=[(219,1131),(253,1130.5),(253,1117),(262,1116),(273.6,1115.6),(274.4,1078),(275.8,1078),(276.4,1115.6),(298,1117),(298,1130.5),(332.4,1131),(332.4,1180),(219,1180)]
def fern(n,b):
    """Bild der fernen Stadt (Farbe, Deckung) für einen Himmel; b: Folge aus streifen()"""
    H,W=b.shape[:2]; f=S*K; w=int(round(W*f)); hh=FH*K; hz=(FH-HOR)*K; kx=w/W
    M=np.float32([[kx,0,0],[0,f,hz-(1149-1040)*f]]); C=cv2.warpAffine(cv2.GaussianBlur(b,(0,0),.62),M,(w,hh),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE).clip(0,1)
    Y=np.arange(hh)[:,None].astype(np.float32); rg=np.random.default_rng(3); kn=np.zeros((1,w),np.float32)
    for s_,g_ in((1.2,.5),(5,.9),(26,1.2)): r=G(np.tile(rg.random((1,w)).astype(np.float32),(1,3)),s_)[:,w:2*w]; kn+=(r-r.mean())/r.std()*g_
    a=np.clip((Y-(hz+.4+.55*kn))/1.7,0,1); te=vieleck([[(x*kx,(y-1149)*f+hz) for x,y in TECH]],hh,w); a=np.maximum(np.broadcast_to(a,(hh,w)),te).astype(np.float32); tief=np.clip((Y-hz)/K,0,95)
    l=L(C)[...,None]; fl=np.where(l>.32,.32+(l-.32)*.42,l); ng=satt((C*fl/np.maximum(l,.02)).clip(0,1),.74); nah=np.exp(-tief/15.)[...,None]; te=te*(1-st(Y,hz-6*f,hz+31*f)); nah=nah*(1-te[...,None]*.55)
    du=hx(HIMMEL[n][0][1]); blau=(np.exp(-tief/19.)*.80)[...,None]*(1-te[...,None]*.7)
    if n=='tag': fe=(L(C)[...,None]*np.float32([.86,1.0,1.16])); c=C*(1-blau)+fe*blau; c=c*np.float32([1.0,.985,.975]); c=dunst(c,n,.04+.40*nah)
    if n=='morgen': c=dunst((ng*.66+C*np.float32([1.0,.72,.60])*.36)*np.float32([.92,.82,.88]),n,.06+.56*nah)
    if n=='abend': c=dunst(satt((ng*.40+C*.60)*np.float32([1.10,.74,.60]),.95),n,.06+.54*nah)
    if n=='grau': c=dunst(ng*np.float32([.84,.90,.95])*.92,n,.10+.58*nah)
    if n=='nacht':
        c=ng*np.float32([.16,.215,.36])*.80; hp=L(C)-G(L(C),6); e=(cv2.dilate(hp,np.ones((5,5)))==hp)&(hp>.07)&(tief>2)&(te<.5); ys,xs=np.where(e); p=rg.random(len(ys)); q=np.zeros_like(c); far=np.float32([[1.0,.62,.26],[1.0,.76,.46],[1.0,.90,.74],[.84,.91,1.0]])
        for y,x,v in zip(ys,xs,p):
            if v<.30: q[y,x]+=far[int(rg.choice(4,p=[.42,.34,.18,.06]))]*(.35+1.5*rg.random()**2)
        for _ in range(150):            # Straßenzüge: Laternen in Reihen, zur Ferne hin enger und schwächer
            x=rg.random()*w; t0=2+42*rg.random()**1.7; lg=rg.uniform(30,190)*(.25+t0/40); nn=int(rg.integers(5,16)); st_=rg.normal(0,.5)*(.2+t0/42)*4; h_=(.22+.9*t0/45)*rg.uniform(.6,1.25); f_=far[int(rg.choice(3,p=[.6,.32,.08]))]
            for i in range(nn):
                X_=int(x+lg*i/nn)%w; Y_=int(hz+(t0+st_*i/nn+rg.normal(0,.12))*K)
                if hz+2<Y_<hh: q[Y_,X_]+=f_*h_*rg.uniform(.6,1.2)
        c=dunst(c,n,.04+.42*nah)+G(q,.60)*1.7+G(q,2.0)*1.9+G(q,8)*3.6; c=c+np.float32([.052,.033,.016])*np.exp(-tief/26.)[...,None]
    c=c.clip(0,1).astype(np.float32); x0=int(round((1770-2238*S)*K)); i=(np.arange(FB*K)-x0)%w; return c[:,i],a[:,i]
if __name__=="__main__":
    b=streifen()
    def los(n): c,a=fern(n,b); np.savez_compressed(zw(f"e_fern_{n}.npz"),c=c,a=a)
    with ThreadPoolExecutor(3) as t: list(t.map(los,ZEITEN))
