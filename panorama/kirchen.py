# 3. Kirchen: Rathausturm, Alter Peter und Frauenkirche freistellen, vom Sonnenlicht der Aufnahme lösen, je Himmel neu beleuchten: python kirchen.py
import cv2,numpy as np
from concurrent.futures import ThreadPoolExecutor
from pymatting import estimate_alpha_cf,estimate_foreground_ml
from hilfen import *
from vorbereiten import ZB
# ---------- freistellen ----------
# k Kasten · v grober Umriss (zu groß) · g genauer Umriss (innen sicher) · off Öffnungen (Himmel scheint durch) · zart feine Teile mit kleinerer Schwelle · fest gerade Kanten unter dem Horizont
T={
 "tuerme":dict(k=(1880,620,2290,1470),v=[(2004,636),(2028,636),(2030,664),(2024,676),(2050,684),(2072,694),(2090,700),(2112,688),(2124,674),(2120,664),(2120,642),(2146,642),(2148,664),(2142,676),(2168,684),(2196,700),(2214,722),(2226,750),(2226,776),(2219,790),(2219,850),(2217,880),(2217,990),(2223,1003),(2219,1007),(2219,1118),(2224,1124),(2236,1137),(2234,1142),(2234,1152),(2239,1160),(2237,1170),(2241,1300),(2244,1470),(1906,1470),(1906,1136),(1922,1122),(1922,1000),(1928,990),(1928,880),(1926,850),(1926,800),(1918,776),(1920,745),(1932,718),(1956,696),(1984,684),(2008,676),(2002,664)],
   g=[[(2133,681),(2140,684),(2150,687),(2160,691),(2170,696),(2180,703),(2190,711),(2200,720),(2208,731),(2214,742),(2217.5,752),(2218.5,765),(2217,778),(2213,788),(2211,795),(2210,830),(2208,860),(2130,860),(2100,790),(2100,720)],[(2150,1010),(2216,1010),(2216,1118),(2230,1140),(2230,1165),(2150,1165)]],
   fest=[(1166,1911,2233.5),(1255,1910.5,2234.5),(1350,1910,2237),(1470,1909.5,2238.5)]),
 "peter":dict(k=(1080,750,1290,1330),v=[(1171,762),(1195,762),(1195,800),(1192,830),(1196,900),(1200,955),(1206,964),(1216,984),(1217,1006),(1213,1010),(1213,1050),(1217,1052),(1225,1052),(1228,1064),(1246,1080),(1250,1126),(1262,1132),(1264,1170),(1214,1176),(1196,1330),(1108,1330),(1108,1174),(1104,1170),(1106,1130),(1120,1126),(1122,1078),(1138,1064),(1140,1052),(1150,1052),(1154,1010),(1150,1004),(1150,985),(1160,970),(1168,900),(1172,830)],
   g=[[(1183,821),(1186,835),(1188,850),(1190,870),(1191,890),(1192,910),(1192.7,925),(1194,940),(1196,955),(1200,966),(1203,974),(1207,984),(1210,992),(1211,1001),(1208,1003),(1208,1054),(1212,1060),(1225,1067),(1238,1079),(1240,1084),(1240,1118),(1245,1123),(1242,1130),(1241,1168),(1126,1168),(1126,1130),(1124,1123),(1126,1118),(1128,1083),(1127,1081),(1142,1068),(1158,1058),(1158,1002),(1154.5,1000),(1156,988),(1160,980),(1167,974),(1165,967),(1169.5,955),(1172,940),(1173.5,920),(1174.5,900),(1175,880),(1176,860),(1177,842),(1180,832)]],
   off=[[(1163,1008),(1174,1008),(1174,1052),(1163,1052)],[(1176,1008),(1189,1008),(1189,1052),(1176,1052)],[(1192,1008),(1203,1008),(1203,1052),(1192,1052)]],
   zart=[[(1171,764),(1195,764),(1195,803),(1171,803)],[(1104,1130),(1126,1130),(1126,1170),(1104,1170)],[(1242,1130),(1264,1130),(1264,1170),(1242,1170)]],
   fest=[(1174,1112.5,1205),(1330,1113.5,1205)]),
 "spitze":dict(k=(1270,920,1372,1190),v=[(1306,930),(1326,930),(1324,960),(1328,1010),(1334,1060),(1340,1130),(1346,1168),(1287,1168),(1291,1130),(1296,1060),(1302,1010),(1307,960)]),
 "rathaus":dict(k=(632,850,860,1470),v=[(720,866),(742,866),(744,900),(756,980),(766,1000),(770,1040),(776,1060),(774,1104),(776,1130),(782,1118),(794,1118),(801,1168),(801,1470),(659.5,1470),(659.5,1168),(664,1112),(676,1112),(684,1160),(690,1120),(686,1100),(690,1040),(700,1000),(706,980),(716,900)],
   fest=[(1200,661.5,799),(1470,661.5,799.5)]),
}
def grund(b,m):   # Hintergrund hinter dem Umriss glatt ergänzen
    f=4; h,w=b.shape[:2]; k=cv2.resize(b,(w//f,h//f),interpolation=cv2.INTER_AREA); mk=cv2.dilate(cv2.resize(m,(w//f,h//f),interpolation=cv2.INTER_NEAREST),np.ones((3,3),np.uint8)); g=cv2.inpaint(k,mk,8,cv2.INPAINT_TELEA); g=cv2.GaussianBlur(g,(0,0),2); return cv2.resize(g,(w,h),interpolation=cv2.INTER_CUBIC).astype(np.float32)
def umriss(p,x0,y0,h,w,wert=255): m=np.zeros((h,w),np.uint8); cv2.fillPoly(m,[np.int32(np.round((np.float32(p)-[x0,y0])*16))],wert,lineType=cv2.LINE_8,shift=4); return m
def frei(teil,hz=1150,lo=9,hi=30):
    """ein Gebäude vom Himmel trennen: Deckung im Kasten T[teil]["k"]"""
    t=T[teil]; x0,y0,x1,y1=t["k"]; b=cv2.imread(zw("stadt_e.png"))[y0:y1,x0:x1]; h,w=b.shape[:2]; X,Y=x0,y0; m=umriss(t["v"],X,Y,h,w)
    g=grund(b,cv2.dilate(m,np.ones((5,5),np.uint8))); bf=cv2.GaussianBlur(b,(0,0),.7).astype(np.float32); d=np.abs(bf-g).max(-1)
    aus=(m==0)&(cv2.dilate(m,np.ones((41,41),np.uint8))>0); aus[max(0,hz-y0-20):]=False; r=np.percentile(d[aus],97) if aus.any() else lo; L=np.full((h,w),max(lo,r*1.15),np.float32); H=np.maximum(hi,L*2.2)
    for p in t.get("zart",[]): z=umriss(p,X,Y,h,w)>0; L[z]=7; H[z]=22
    tri=np.full((h,w),.5,np.float32); tri[m==0]=0; innen=cv2.morphologyEx((d>H).astype(np.uint8)*(m>0),cv2.MORPH_CLOSE,np.ones((3,3),np.uint8)); tri[cv2.erode(innen,np.ones((3,3),np.uint8))>0]=1
    leer=cv2.erode(((d<L)&(m>0)).astype(np.uint8),np.ones((3,3),np.uint8))>0; tri[leer&(tri<1)]=0
    if teil=="tuerme": tri[cv2.erode(m,np.ones((25,25),np.uint8))>0]=1
    for p in t.get("g",[]):
        q=umriss(p,X,Y,h,w); i=cv2.erode(q,np.ones((5,5),np.uint8))>0; rand=(cv2.dilate(q,np.ones((5,5),np.uint8))>0)&~i&(m>0)
        for o in t.get("off",[]): i&=umriss(o,X,Y,h,w)==0
        tri[rand&(tri<1)]=.5; tri[i]=1
    if "fest" in t:
        f=t["fest"]; ys=np.array([q[0] for q in f],float); A=np.array([q[1] for q in f],float); B=np.array([q[2] for q in f],float); yy=np.arange(h)+Y; xx=np.arange(w)+X; l=np.interp(yy,ys,A)[:,None]; q=np.interp(yy,ys,B)[:,None]; k=np.clip((xx[None]-l)/1.6+.5,0,1)*np.clip((q-xx[None])/1.6+.5,0,1); ab=(yy>=f[0][0]); tri[ab]=np.where(k[ab]>=1,1,np.where(k[ab]<=0,0,.5))
    a=estimate_alpha_cf(b[...,::-1].astype(np.float64)/255,tri.astype(np.float64))
    if "fest" in t: a[ab]=k[ab]
    return np.clip((a-.04)/.92,0,1).astype(np.float32),t["k"]
KASTEN=(640,620,2260,1470); GW,GH=KASTEN[2]-KASTEN[0],KASTEN[3]-KASTEN[1]      # die Gruppe im Hauptfoto
DACH=[(1196,1169.4),(1915,1166.9),(1915,1470),(1012,1470),(1012,1424),(1005,1422),(1024,1400),(1040,1378),(1060,1353),(1080,1326),(1100,1299),(1118,1272),(1140,1246.5),(1163,1213)]
def poly(p):
    m=np.zeros((GH*2,GW*2),np.uint8); cv2.fillPoly(m,[np.int32(np.round((np.float32(p)-[KASTEN[0],KASTEN[1]])*2*256))],255,lineType=cv2.LINE_AA,shift=8); return cv2.resize(m,(GW,GH),interpolation=cv2.INTER_AREA).astype(np.float32)/255
def deckung():
    """Deckung der fünf Teile, auf den gemeinsamen Kasten gebracht"""
    def teil(t):
        q,k=frei(t); a=np.zeros((GH,GW),np.float32); x0,y0=k[0]-KASTEN[0],k[1]-KASTEN[1]; X0,Y0=max(0,x0),max(0,y0); q=q[Y0-y0:,X0-x0:][:GH-Y0,:GW-X0]; a[Y0:Y0+q.shape[0],X0:X0+q.shape[1]]=q; return a
    with ThreadPoolExecutor(2) as p: A=dict(zip(T,p.map(teil,T)))
    for x0,x1 in((1104,1125),(1243,1264)): A["peter"][1130-KASTEN[1]:1167-KASTEN[1],x0-KASTEN[0]:x1-KASTEN[0]]*=.45      # Geländer am Alten Peter: nur die Stäbe, nicht der Himmel dazwischen
    sp=poly([(1306,930),(1326,930),(1324,960),(1328,1010),(1334,1060),(1339,1120),(1342.5,1169),(1291,1169),(1294,1120),(1299,1060),(1304,1010),(1307,960)]); A["spitze"]*=np.where((np.arange(GH)[:,None]+KASTEN[1])>1140,sp,1); A["dach"]=poly(DACH); return A
def gruppe(foto,A):
    """Farbe (ohne Himmel in den Rändern) und Deckung der ganzen Gruppe aus einem Foto; hinten → vorn, jeder Teil mit eigener Farbschätzung"""
    b=cv2.imread(zw(f"{foto}.png"))[KASTEN[1]:KASTEN[3],KASTEN[0]:KASTEN[2]]; C=np.zeros((GH,GW,3),np.float32); D=np.zeros((GH,GW),np.float32)
    for n in("spitze","peter","dach","tuerme","rathaus"):
        a=A[n]; ys,xs=np.where(a>0); q=(slice(max(0,ys.min()-6),ys.max()+7),slice(max(0,xs.min()-6),xs.max()+7)); F=estimate_foreground_ml(b[q][...,::-1].astype(np.float64)/255,a[q].astype(np.float64)).astype(np.float32); aa=a[q][...,None]; C[q]=F*aa+C[q]*(1-aa); D[q]=a[q]+D[q]*(1-a[q])
    return (C/np.maximum(D[...,None],1e-3)).clip(0,1).astype(np.float32),D
# ---------- Licht der Aufnahme herausrechnen ----------
def bg(p,r,e):  # geführtes Glätten (Kanten bleiben): p nach dem Bild r
    k=(2*e+1,)*2; m=lambda x:cv2.blur(x,k); mi,mp=m(r),m(p); va=m(r*r)-mi*mi; co=m(r*p)-mi*mp; A=co/(va+1e-3); B=mp-A*mi; return m(A)*r+m(B)
def kupfer(c,deckel=.36):
    def f(h):
        t=np.clip(1.6-np.abs(h[...,0]-165)/40,0,1); S=h[...,1]; return np.dstack([h[...,0]+t*(168-h[...,0])*.35,S*(1-t)+np.minimum(S,deckel+(S-deckel)*.18)*t,h[...,2]])
    return hsvreg(c,f)
def bauen():
    """Sonnenanteil aus dem Vergleich Nachmittag (Licht von rechts) und Morgen (Licht von links) → schattenlose Fassung fl"""
    A=deckung(); c0,a=gruppe("stadt_f",A); m0,_=gruppe("morgen_f",A); H,W=a.shape; Y,X=np.mgrid[0:H,0:W].astype(np.float32); X+=640; Y+=620
    voll=lambda x:G(x*a[...,None] if x.ndim==3 else x*a,1.6)/np.maximum(G(a,1.6)[...,None] if x.ndim==3 else G(a,1.6),1e-3)
    r=np.log2(np.maximum(L(voll(c0)),.02)/np.maximum(L(voll(m0)),.02)).astype(np.float32)
    dach=poly(DACH)                                               # Kirchendach
    s13=st(r,.45,1.05); s13=cv2.dilate(s13,np.ones((3,3),np.uint8)); s13=bg(s13,L(c0),2).clip(0,1)
    c=kupfer(tagfarbe(c0)).astype(np.float32)
    g=np.float32([.435,.452,.468])
    fl=c*(1-s13[...,None]*(1-g)); fl=fl*(1-s13[...,None])+satt(fl,.86)*s13[...,None]; fl=fl*np.float32([1.05,.985,.955])
    # Stofffarben ohne Sonne: Kupfer, Ziegel (dunkel) → Haustein (hell), Rathausturm grau-beige
    l=L(fl); T=np.zeros_like(fl); norm=lambda t:np.float32(t)/L(np.float32(t)); zieg,stein,kupf,rat=map(norm,([.46,.345,.290],[.655,.625,.570],[.555,.700,.625],[.615,.585,.515]))
    k=st(l,.24,.46)[...,None]; T[:]=zieg*(1-k)+stein*k; T=np.where((X<1000)[...,None],rat,T); T=np.where(((X>1270)&(X<1360)&(Y<1172))[...,None],rat*.5+stein*.5,T); T=np.where(((X>1095)&(X<1270)&(Y>1120))[...,None],stein,T)
    ku=np.maximum(((X>1905)&(Y<791)).astype(np.float32),((X>1095)&(X<1272)&(Y<1122)&(Y>835)).astype(np.float32)); ku=G(ku,1.2)[...,None]; T=T*(1-ku)+kupf*ku
    zi=((np.hypot(X-1986,Y-1066)<30)|(np.hypot((X-2084)*2,Y-1063)<30)|(np.hypot((X-2199)*2,Y-1065)<30)|(np.hypot(X-1145,Y-1093)<20)|(np.hypot(X-1205,Y-1093)<20)|(Y<665)|((X>1100)&(X<1270)&(Y<835))).astype(np.float32); w=(.80*(1-G(zi,1.)))[...,None]; w=np.maximum(w,.45); fl=(fl*(1-w)+l[...,None]*T*w).clip(0,1)
    # Dach: gleichmäßig beschienen im Morgenfoto → Zeichnung und Helligkeit von dort
    md=G(m0,.8); md=(md/np.median(md[600:760,700:1200].reshape(-1,3),0)*np.float32([.222,.146,.130])).clip(0,1); d=G(dach,.6)[...,None]; fl=fl*(1-d)+md*d
    return dict(a=a,c=c,m0=m0,fl=fl.clip(0,1).astype(np.float32),s13=s13.astype(np.float32),X=X,Y=Y,dach=d.astype(np.float32))
# ---------- je Himmel neu beleuchten ----------
def fassungen(q):
    a,c,m,F,s,X,Y,d=(q[k] for k in('a','c','m0','fl','s13','X','Y','dach')); l=L(F)[...,None]; o={}
    ho=(1155-Y)*S                                                          # Höhe über dem Horizont in CSS-Punkten
    # Tag: Nachmittagslicht; Schatten etwas offener
    t=scharf(c,a,1.4,.35); t=t+(.055*(1-L(t))**4)[...,None]*np.float32([.85,.95,1.25]); t=t*np.float32([1.0,.985,.965])
    # Grünstich der Aufnahme aus Stein und Ziegel nehmen; das Kupfer der Hauben bleibt grün
    lc=G(L(c),1.2); kupfer_=G(np.maximum(((X>1905)&(Y<764)).astype(np.float32),((X>1095)&(X<1270)&(Y<1083)).astype(np.float32)*.85),1.5); kupfer=kupfer_*st(G(c[...,1]-c[...,0],1.5),.02,.07); q_=[.08,.30,.50,.70,.92]
    stein=np.stack([np.interp(lc,q_,[1.30,1.11,1.03,1.0,1.045]),np.interp(lc,q_,[.93,.955,.98,1.0,.972]),np.interp(lc,q_,[1.03,1.0,.97,.97,.925])],-1).astype(np.float32); k_=kupfer[...,None]; t=(t*(stein*(1-k_)+np.float32([1.07,.985,.965])*k_)).clip(0,1)
    lt=G(L(t),.6); inn=d[...,0]>.9; so=G(st(L(c),.115,.215),.9); hell=np.median(lt[inn&(so>.8)]); dunkel=np.median(lt[inn&(so<.2)]); z1=(lt/hell).clip(.35,1.9)**.85; z2=(lt/dunkel).clip(.45,1.7)**.60
    dachf=(np.float32([.565,.325,.250])*z1[...,None]*so[...,None]+np.float32([.318,.222,.212])*z2[...,None]*(1-so[...,None])).clip(0,1); t=t*(1-d)+dachf*d; alt=dunst(t,'tag',.045)
    # Ziegelfarbe aus der farbneutralen Fassung (die Aufnahme ist oben ausgeblichen und unten gelb), Helligkeit überwiegend aus dem Foto
    so_=np.maximum(s*(1-d[...,0]),0)[...,None]; n=F*np.float32([1.02,1.10,1.30])+F*so_*np.float32([1.95,1.62,1.25]); n=1-np.exp(-1.55*n**1.12); n=dunst(scharf(n.clip(0,1),a,1.4,.35),'tag',.045); la=L(alt)[...,None]*.60+L(n)[...,None]*.40
    n=(n/np.maximum(L(n)[...,None],1e-3))**1.6*la*.93; n=n/np.maximum(1,n.max(-1,keepdims=True)); m_=(1-d)*(1-kupfer_[...,None]*.55); o['tag']=(alt*(1-m_)+n*m_).clip(0,1)
    # Morgen: Aufnahme bei Sonnenaufgang, etwas kräftiger
    e=scharf(m,a,1.6,.55); e=pegel(e,(.045,.045,.06),(.90,.93,.98),(.93,.95,.96)); o['morgen']=dunst(e,'morgen',.05)
    # Abend: tiefe warme Sonne von rechts, Schatten violett
    dl=st(L(c),.10,.24)*d[...,0]; so=np.maximum(s*(1-d[...,0]),dl)[...,None]; Fa=F*(1-d)+(F*.92)*d
    ab=Fa*np.float32([.86,.74,.86])*1.12+Fa*so*np.float32([1.62,.86,.36])*1.05; ab=scharf(ab.clip(0,1),a,1.4,.3); ab=ab*np.float32([.975,1.015,1.045]); o['abend']=dunst(ab.clip(0,1),'abend',.07)
    # Grau: weiches Licht
    g=scharf(F,a,1.4,.35)*np.float32([.95,1.0,1.06])*1.10; g=satt(g.clip(0,1),.86); o['grau']=dunst(g,'grau',.09)
    # Nacht: dunkle Bauten, warm angestrahlte Türme, leuchtende Uhren
    n=F*np.float32([.20,.27,.46])*(.95+.95*d)+d*F*np.exp(-np.clip(1905-X,0,None)/170.)[...,None]*np.float32([.62,.40,.22]); prof=lambda y0,y1,y2,y3:st(Y,y0,y1)*(1-st(Y,y2,y3)*.55)
    tu=(X>1912)*prof(690,900,1180,1460)*(.80+.20*(X<2036))*(1-.32*((X>2099)&(X<2150)))*(1-.38*st(Y,1165,1180)); pe=((X>1095)&(X<1270)&(1-d[...,0]>.5))*prof(850,1010,1150,1300)*.86; ra=(X<900)*prof(860,1010,1250,1460)*.80; hg=((X>1285)&(X<1345)&(Y<1170))*.30
    fl=np.maximum.reduce([tu.astype(np.float32),pe.astype(np.float32),ra.astype(np.float32),hg.astype(np.float32)]); fl=G(fl,1.5)*(1-d[...,0]*.93); n=n+F*fl[...,None]*np.float32([2.45,1.72,.98])
    for k,(x,y,rx,ry,ix,iy) in ZB.items():
        w=st(-np.hypot((X-x)/rx,(Y-y)/ry),-1.04,-.93)[...,None]; ring=L(F)[...,None]/max(.2,float(np.percentile(L(F)[(np.hypot((X-x)/rx,(Y-y)/ry)<.95)],85))); n=n*(1-w)+w*(np.float32([1.0,.83,.56])*np.clip(ring,.16,1.06)*.92); hof=np.exp(-((X-x)**2+(Y-y)**2)/(2*30**2))[...,None]; n=n+hof*np.float32([.10,.07,.03])*(1-w)
    o['nacht']=dunst(scharf(n.clip(0,1),a,1.4,.3),'nacht',.05)
    return o
KB,KH=450,300      # Größe des Bilds auf der Seite
RAT=58      # Rathausturm näher an den Alten Peter gerückt: passt so zwischen die Spalten der Seite
def bild(rgb,a,w=KB,h=KH):   # Box der Seite: rechte Turmkante 20 Punkte vom rechten Rand
    f=S*K; M=np.float32([[f,0,(w-20-(2238-640)*S)*K],[0,f,(h-HOR-(1155-620)*S)*K]]); m=(np.arange(a.shape[1])+640<950).astype(np.float32)[None]; c1,a1=setze(rgb,a*(1-m),M,w*K,h*K); M2=M.copy(); M2[0,2]+=RAT*K; c2,a2=setze(rgb,a*m,M2,w*K,h*K); return ueber(c2,a2,c1,a1)
if __name__=="__main__":
    q=bauen(); o=fassungen(q)
    for n in ZEITEN: c,a=bild(o[n],q["a"]); np.savez_compressed(zw(f"e_kirchen_{n}.npz"),c=c,a=a)
    # Lage der Uhren für die Zeiger auf der Seite (index.html, #pano .ki svg)
    for n,(x,y,rx,ry,_,_) in ZB.items(): print(n,f"translate({KB-20-(2238-x)*S:.2f} {KH-HOR-(1155-y)*S:.2f}) scale({rx*S:.2f} {ry*S:.2f})")
