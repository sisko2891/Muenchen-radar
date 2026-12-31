# 6. Olympiapark: Turm, Zeltdach und Hügel aus dem Foto (Mohamed B., halbe Größe: olympia_s, 3000 × 2000 Punkte) freistellen, rechts mit Bäumen auslaufen lassen, je Himmel ausleuchten: python olympia.py
import cv2,numpy as np
from hilfen import *
X0,Y0,X1,Y1=1150,230,4540,1790; W,H=X1-X0,Y1-Y0
el=lambda x0,x1,y0,y1:[((x0+x1)/2+(x1-x0)/2*np.cos(t),(y0+y1)/2+(y1-y0)/2*np.sin(t)) for t in np.linspace(0,2*np.pi,60)]
V=lambda *a:[(x0,y) for x0,_,y in a]+[(x1,y) for _,x1,y in a[::-1]]
TURM=[V((1449.4,1450.6,246),(1449.2,1450.8,257)),V((1445,1455,255.5),(1447,1453.6,259.5)),V((1447,1453.6,258),(1448,1455,341)),V((1445,1457,341),(1444,1458,347)),V((1447,1455.5,346),(1447,1455.5,352)),V((1442.5,1459.5,351),(1442.5,1459.5,357)),V((1447,1456,356),(1447.5,1457,421)),V((1438.5,1464.5,420),(1438.5,1464.5,426)),
 V((1443.4,1461.6,425),(1444.2,1463.2,510)),el(1438.5,1468.5,506.5,516),V((1444.4,1463,512),(1444.6,1463.4,538)),el(1435.5,1471.2,535,545),V((1440,1467.4,541),(1441,1468.4,606)),el(1413,1495.5,602.6,613.4),V((1438.4,1470.6,610),(1438.4,1470.8,657)),V((1429,1471,638),(1429,1471,641)),
 [(1412,658),(1412,653.5),(1438,653),(1471,653.5),(1490,655),(1493,658),(1508,660),(1513.5,664),(1514,700),(1514.5,713),(1510,717),(1496,721.5),(1486,730),(1476,740),(1473.8,746),(1473.6,760),(1437.4,760),(1437.4,746),(1435,740),(1424,730),(1414,721.5),(1400,717.4),(1396,714),(1395.6,700),(1396,664),(1401,660)],
 el(1396.2,1515,757.6,769.6),V((1411.3,1500.2,764),(1411.3,1500.2,796)),V((1405.8,1408,766),(1405.8,1408,793)),el(1396.6,1515,791,801.6),V((1412,1500.2,797),(1412,1500.2,829)),el(1396.8,1515.4,824.6,835),[(1411,832),(1433,848.6),(1434,851),(1437.4,853.6),(1439,859),(1438.4,895),(1434.4,1200),(1432,1300),(1431,1398),(1457,1398),(1457.6,1362),(1492,1362),(1490.6,1300),(1484.6,1200),(1475.6,895),(1474.6,859),(1476,854),(1479.4,851),(1480,848.6),(1499,832)]]
MAST=[[(2225,1159),(2227,1153),(2233,1149),(2238,1153),(2244,1152),(2244,1160),(2240,1166),(2237,1180),(2229,1215),(2222,1250),(2216,1290),(2202,1290),(2212,1250),(2220,1205),(2227,1180),(2230,1168)],
 [(2247,1185),(2250,1176),(2253,1170),(2263,1169),(2265,1174),(2270,1182),(2270,1192),(2264,1199),(2262,1200),(2262,1240),(2259,1290),(2246,1290),(2249,1240),(2253,1205),(2250,1197),(2247,1193)],
 [(2492,1182),(2495,1174),(2499,1169),(2503,1163),(2506,1165),(2509,1168),(2513,1178),(2512,1188),(2508,1195),(2506,1200),(2503,1240),(2499,1290),(2484,1290),(2491,1250),(2497,1215),(2500,1196),(2495,1192)],
 [(2183,1262),(2185,1232),(2187,1207),(2188.4,1207),(2190,1232),(2193,1262)]]
SEIL=[((2228,1159),(2140,1251)),((2247,1193),(2208,1250)),((2250,1198),(2212,1252)),((2271,1188),(2322,1252)),((2270,1193),(2318,1252)),((2268,1198),(2293,1252)),((2492,1183),(2432,1250)),((2493,1188),(2438,1250)),((2513,1184),(2552,1250)),((2512,1187),(2548,1250)),((2508,1198),(2518,1250)),((2254,1200),(2242,1250)),((2236,1166),(2234,1245)),((2242,1160),(2241,1245)),((2500,1200),(2488,1250))]
RAND=[(1150,1251.5),(1258,1251),(1264,1247),(1266,1243),(1269,1247),(1274,1252),(1290,1250),(1296,1246),(1299,1240),(1302,1247),(1308,1252),(1312,1246),(1315.5,1238),(1320,1246),(1326,1251),(1433,1250),(1487,1249),(1494,1246),(1502,1245.6),(1508,1248),(1514,1255),(1521,1256),(1528,1251),(1545,1245),(1560,1241),(1575,1239),(1590,1238),(1603,1239),(1615,1242),(1630,1243),(1640,1246),(1655,1245),(1668,1247),(1690,1247.6),(1710,1248),(1722,1246.6),(1850,1245.4),(1959,1244),(1965.6,1244),(1966,1237),(1968.6,1237),(1969,1244),(1970.4,1244),(1970.8,1237),(1973.8,1237),(1974,1244),(1976.6,1244),(1977,1237),(1980,1237),(1980.4,1244),(2120,1241),(2300,1238),(2338,1237.6),(2342,1236),(2345,1228),(2346,1227),(2347,1228),(2350,1236),(2355,1237.4),(2400,1236.6),(2412,1238),(2425,1236),(2440,1240),(2460,1235.4),(2515,1234.6),(2525,1230),(2538,1225),(2548,1226),(2560,1233),(2570,1235),(2580,1230.6),(2590,1230.4),(2600,1236),(2606,1238),(2640,1237),(2645.5,1228),(2652.4,1225.5),(2661,1228.3),(2669.7,1229.3),(2676.6,1226.9),(2686.9,1226.2),(2697.2,1229),(2705.9,1236.9),(2712,1246),(2714,1253),(2724.8,1251.7),(2735.2,1254.1),(2741.4,1261),(2745.5,1266.9),(2754.1,1265.2),(2762.8,1265.5),(2771.4,1270.3),(2776.6,1276.6),(2781.7,1280.7),(2790.3,1280),(2793.8,1274.8),(2799,1269.7),(2807.6,1267.9),(2816.2,1265.5),(2828.3,1264.5),(2838.6,1266.2),(2847.2,1271.4),(2855.9,1278.3),(2862.8,1286.9),(2869.7,1295.5),(2876.6,1305.9),(2881.7,1309.3),(2890.3,1305.9),(2897.2,1303.4),(2905.9,1300.7),(2917.9,1303.4),(2928.3,1300.7),(2935.2,1299),(2945.5,1300.7),(2959.3,1301.4),(2966.2,1300.7),(2980,1299),(3000,1299),
 (3003,1299),(3003,1800)]
TH=.0135                                                         # Aufnahme steht schief: Turm lotrecht, Horizont waagrecht
def maske():
    f=2; o=np.zeros((H*f,W*f),np.uint8); z=lambda p:np.int32(np.round((np.float32(p)-[X0,Y0]+.5)*f*256))
    for p in TURM: cv2.fillPoly(o,[z(p)],255,cv2.LINE_AA,8)
    tu=cv2.resize(o,(W,H),interpolation=cv2.INTER_AREA).astype(np.float32)/255; o[:]=0
    for p in MAST: cv2.fillPoly(o,[z(p)],255,cv2.LINE_AA,8)
    ma=cv2.resize(o,(W,H),interpolation=cv2.INTER_AREA).astype(np.float32)/255; o[:]=0
    cv2.fillPoly(o,[z(RAND+[(1149,1800)])],255,cv2.LINE_AA,8); la=G(cv2.resize(o,(W,H),interpolation=cv2.INTER_AREA).astype(np.float32)/255,.9)
    zo=np.zeros((H,W),np.uint8)
    for a,b in SEIL: cv2.line(zo,(int(a[0]-X0),int(a[1]-Y0)),(int(b[0]-X0),int(b[1]-Y0)),255,7)
    return tu,ma,la,zo.astype(np.float32)/255
def frei():
    """Farbe, Deckung und Turm vom Himmel getrennt"""
    b=cv2.copyMakeBorder(lade(zw("olympia_s.png")),0,0,0,1540,cv2.BORDER_REFLECT_101)[Y0:Y1,X0:X1]; tu,ma,la,zo=maske()
    fest=((tu+ma+la+zo)>.02).astype(np.uint8); fest=cv2.dilate(fest,np.ones((9,9),np.uint8)); w=(1-fest).astype(np.float32)
    B=np.zeros_like(b); g=np.zeros((H,W),np.float32)                 # Himmel hinter allem: aus der Umgebung
    for s in (14,40,120): q=G(b*w[...,None],s); n=G(w,s); m=(g<.5)&(n>.03); B[m]=(q/np.maximum(n,1e-4)[...,None])[m]; g[m]=1
    d=np.linalg.norm(b-B,axis=2); key=np.clip((d-.035)/.13,0,1)
    # feine Teile: Seile, Geländer am Turm
    Y,X=np.mgrid[Y0:Y1,X0:X1].astype(np.float32); ge=(((np.abs(X-1452)<16)&(Y>340)&(Y<424))|((np.abs(X-1453)<20)&(Y>496)&(Y<545))|((np.abs(X-1454)<62)&(Y>640)&(Y<664))|((np.abs(X-1455)<62)&(Y>748)&(Y<764))|((np.abs(X-1455)<62)&(Y>780)&(Y<795))|((np.abs(X-1453)<30)&(Y>635)&(Y<642))).astype(np.float32)
    a=np.maximum.reduce([tu,ma,la,key*zo*.85,key*ge*.8]); F=np.where((a>.02)[...,None],(b-(1-a)[...,None]*B)/np.maximum(a,.12)[...,None],b).clip(0,1)
    # am Rand der Flächen keine Himmelsfarbe: vom Inneren nach außen
    k=(a>.985).astype(np.float32); q=G(F*k[...,None],1.2)/np.maximum(G(k,1.2),1e-3)[...,None]; m=((a<.985)&(G(k,1.2)>.02)&(zo<.5))[...,None]; F=np.where(m,q,F); turm=np.maximum(tu,key*ge*.8)
    F,a=wald(F,a); return F.astype(np.float32),a.astype(np.float32),turm.astype(np.float32),X,Y
def kronen(q,rg):
    """einzelne Baumkronen: eine große Eiche und drei Kronen der vorderen Reihe → Farbe, Deckung, Mitte, Spitze, Breite"""
    kr=[]
    eiche=[(2790.3,1281),(2793.8,1274.8),(2799,1269.7),(2807.6,1267.9),(2816.2,1265.5),(2828.3,1264.5),(2838.6,1266.2),(2847.2,1271.4),(2855.9,1278.3),(2862.8,1286.9),(2869,1296),(2872,1306),(2868,1314),(2858,1318),(2846,1320),(2830,1321),(2812,1320),(2800,1316),(2792,1308),(2788,1298),(2787,1289)]
    vorn=[[(2752,1440),(2753,1424),(2758,1412),(2766,1405),(2775,1404),(2784,1408),(2790,1417),(2793,1430),(2792,1446),(2784,1455),(2768,1457),(2757,1452)],[(2842,1436),(2843,1418),(2848,1405),(2856,1398),(2864,1398),(2871,1404),(2876,1416),(2878,1432),(2874,1448),(2862,1455),(2850,1452)],[(2946,1444),(2948,1428),(2955,1414),(2965,1409),(2976,1410),(2986,1416),(2993,1428),(2996,1442),(2990,1454),(2972,1458),(2955,1455)]]
    for p in [eiche]+vorn:
        p=np.float32(p); x0,y0=np.floor(p.min(0)).astype(int)-6; x1,y1=np.ceil(p.max(0)).astype(int)+7; m=vieleck([p],y1-y0,x1-x0,1.,x0,y0); n=G(rg.standard_normal(m.shape).astype(np.float32),1.6); n/=n.std(); g_=G(m,2.6); m=np.clip((g_-.83)*5+.5+.55*n*(g_<.985)*(g_>.45),0,1); m=G(m,.55); c=q[y0:y1,x0:x1]; kr.append((c,m[:,:c.shape[1]],(p[:,0].min()+p[:,0].max())/2-x0,p[:,1].min()-y0,p[:,0].max()-p[:,0].min()))
    return kr
def wald(F,a):
    """rechts vom Bildrand: Baumkronen aus derselben Aufnahme, die sanft hinter die Dächer auslaufen"""
    q=lade(zw("olympia_s.png")); rg=np.random.default_rng(8); kr=kronen(q,rg)
    # Bergflanke: Kronen, die hinter den Waldrand abfallen
    kante=lambda x:np.interp(x,[2960,3010,3050,3100,3150,3200,3260,3400,3700,4000],[1306,1302,1310,1331,1360,1394,1440,1540,1710,1880]); H_,W_=a.shape; yy,xx=np.mgrid[0:H_,0:W_]; r=(xx+X0).astype(np.float32); y_=(yy+Y0).astype(np.float32)
    fl=q[1412:1498,2744:2990]; hh,ww=fl.shape[:2]; u=xx%(2*ww); u=np.where(u>=ww,2*ww-1-u,u); v=yy%(2*hh); v=np.where(v>=hh,2*hh-1-v,v); m=(G(((r>=2985)&(y_>kante(r)+16)).astype(np.float32),1.5)*st(r,2985,3003))[...,None]
    F=F*(1-m)+fl[v,u]*.86*m; a=np.maximum(a*(r<3003),m[...,0]); x=2972.; lage=[]
    while x<3290: lage.append((x,kante(x)+rg.uniform(-5,6),rg.uniform(.78,1.15),int(rg.choice(4,p=[.22,.26,.26,.26])),rg.random()<.5,rg.uniform(.88,1.12))); x+=rg.uniform(19,32)
    for t in range(1,5):
        for x in np.arange(2990+rg.uniform(0,30),3290,44): lage.append((x+rg.uniform(-12,12),kante(x)+t*28+rg.uniform(-8,8),rg.uniform(.82,1.2),int(rg.integers(1,4)),rg.random()<.5,rg.uniform(.84,1.16)))
    def krone(x,y,s_,i,sp,he,ab=(2952.,2985.)):
        c,mm,mx,my,_=kr[i]; f=s_*(1.25 if i else 1.); c=cv2.resize(c,None,fx=f,fy=f,interpolation=cv2.INTER_AREA if f<1 else cv2.INTER_CUBIC).clip(0,1)*he; mm=cv2.resize(mm,(c.shape[1],c.shape[0]),interpolation=cv2.INTER_LINEAR).clip(0,1); mx*=f
        if sp: c,mm=c[:,::-1],mm[:,::-1]; mx=c.shape[1]-mx
        if i==0: c=c*np.float32([1.05,1.06,.92])
        X_,Y_=int(round(x-mx))-X0,int(round(y-my*f))-Y0; l,o=max(0,X_),max(0,Y_); rr,un=min(W_,X_+c.shape[1]),min(H_,Y_+c.shape[0])
        if rr<=l or un<=o: return
        w=(mm[o-Y_:un-Y_,l-X_:rr-X_]*(st(np.arange(l,rr)+X0,*ab)[None]))[...,None]; sch=1-.20*st(np.linspace(0,1,c.shape[0]),.45,1.)[o-Y_:un-Y_,None,None]
        F[o:un,l:rr]=F[o:un,l:rr]*(1-w)+c[o-Y_:un-Y_,l-X_:rr-X_]*sch*w; a[o:un,l:rr]=np.maximum(a[o:un,l:rr],w[...,0])
    for z in sorted(lage,key=lambda z:z[1]): krone(*z)
    # Waldrand davor: der echte Baumbestand des Fotos (x 2745–3000), am Bildrand gespiegelt fortgesetzt und langsam abfallend
    rand=[(2738,1420),(2746,1417),(2755,1409),(2768,1406),(2784,1411),(2791,1416),(2801,1411),(2812,1413),(2824,1411),(2836,1411),(2846,1403),(2858,1400),(2871,1403),(2880,1411),(2891,1416),(2904,1422),(2912,1413),(2924,1406),(2935,1410),(2945,1420),(2955,1411),(2972,1408),(2988,1412),(3000,1414)]
    B0=2746; br=3000-B0; qy0=1380; mq=vieleck([rand+[(3000,2000),(2738,2000)]],2000-qy0,3000-2700,1.,2700,qy0); n=G(rg.standard_normal(mq.shape).astype(np.float32),1.7); n/=n.std(); g_=G(mq,2.4); mq=G(np.clip((g_-.72)*4.5+.5+.42*n*(g_<.985)*(g_>.35),0,1),.5)
    t=np.maximum(r-3000,0); k=(t//br).astype(int); w_=t%br; sx=np.where(k%2==0,3000-1-w_,B0+w_); ab=372*(t/1520)**1.2+np.where(k>0,6*np.sin(k*2.1),0)*st(w_,0,30); hell=np.take(np.float32([1.0,.94,1.06,.92,1.03,.96]),np.minimum(k,5)); nx=cv2.resize(rg.standard_normal((6,34)).astype(np.float32),(W_,H_),interpolation=cv2.INTER_CUBIC); hell=(1+(hell-1)*st(w_,0,40)+(np.take(np.float32([1.0,1.0,.94,1.06,.92,1.03]),np.minimum(k,5))-1)*(1-st(w_,0,40)))*(1+.07*nx)
    mx=(sx-2700).astype(np.float32); my=(y_-ab-qy0).astype(np.float32); c=cv2.remap(q[qy0:2000,2700:3000],mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)*hell[...,None]; w=(cv2.remap(mq,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=0)*(r>=3000)); w=np.where(my>200,(r>=3000).astype(np.float32),w)[...,None]
    F[:]=F*(1-w)+c.clip(0,1)*w; a[:]=np.maximum(a,w[...,0])
    li=lambda x:1407+372*(max(x-3000,0)/1520)**1.2
    for x,i,s_,dy in((2996,3,1.15,58),(3022,1,1.0,96),(2975,2,.95,104)): krone(x,1407+dy,s_,i,rg.random()<.5,rg.uniform(.95,1.08),(2900.,2930.))
    for x,i,s_ in((3052,2,.9),(3143,3,1.0),(3262,1,1.1),(3335,2,.95),(3480,3,1.05),(3560,1,.9),(3700,2,1.1),(3815,3,1.),(3930,1,1.1),(4015,2,.9),(4110,3,1.05),(4260,1,1.),(4390,2,1.05)): krone(x,li(x)+rg.uniform(-9,2),s_,i,rg.random()<.5,rg.uniform(.90,1.10))
    return F,a
def natur(c):
    c=pegel(c,(.045,.085,.15),(.99,.985,.98),(.95,1.0,1.06))
    def f(h):
        g=np.clip(1-np.abs(h[...,0]-95)/55,0,1); return np.dstack([h[...,0]-8*g,h[...,1]*(1-.42*g),h[...,2]*(1-.10*g)])
    return hsvreg(c,f)
def achse(Y): return np.interp(Y,[250,300,600,895,1200,1300],[1450,1450.6,1454.6,1456.9,1459.5,1461.2]).astype(np.float32)
def fassungen(F,a,tu,X,Y):
    c=natur(F); o={}; T=tu[...,None]; ax=achse(Y); u=lambda d:cv2.remap(c,(ax+d*np.abs(X-ax) if d else 2*ax-X)-X0,Y-Y0,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    sp=u(0); scha=u(-1)                                             # Turm gespiegelt (Morgenlicht) / nur Schattenseite (bedeckt)
    ho=(1242-Y)*.1794; fern=st(-Y,-1330,-1236)[...,None]*(1-T)            # Dunst nimmt nach hinten zu
    o['tag']=dunst(scharf(c,a,1.3,.25)*np.float32([1.0,.985,.965]),'tag',.03+.16*fern)
    l=L(c)[...,None]; flach=np.where(l>.30,.30+(l-.30)*.42,l); ng=satt((c*flach/np.maximum(l,.02)).clip(0,1),.62)
    m=ng*np.float32([.80,.70,.76])*.92; m=m*(1-T)+(sp*np.float32([1.02,.80,.72])*.90)*T; o['morgen']=dunst(m,'morgen',.05+.30*fern)
    ab=c*np.float32([1.06,.70,.52])*.98; ab=ab*(1-T)+(c*np.float32([1.16,.80,.60]))*T; ab=satt(ab.clip(0,1),.92); o['abend']=dunst(ab,'abend',.06+.28*fern)
    g=ng*np.float32([.90,.96,1.0])*.86; g=g*(1-T)+satt(scha*np.float32([1.05,1.0,.95])*1.18,.7)*T; o['grau']=dunst(g.clip(0,1),'grau',.10+.30*fern)
    # Nacht: Turm warm angestrahlt, Fenster leuchten, Park dunkel
    n=ng*np.float32([.17,.23,.37])*.80; s=satt(scha,.75); pr=np.interp(Y,[250,420,600,715,840,870,1000,1240,1400],[.10,.18,.30,.55,.62,.95,.70,.50,.42]).astype(np.float32)[...,None]; tn=s*np.float32([.22,.27,.42])*.9+s*pr*np.float32([1.95,1.42,.88])
    h=cv2.cvtColor(F,cv2.COLOR_RGB2HSV); fen=((h[...,0]>5)&(h[...,0]<48)&(h[...,1]>.26)&(Y>668)&(Y<704)&(np.abs(X-1455)<58)).astype(np.float32); fen=G(fen,.8)[...,None]; tn=tn*(1-fen)+np.float32([1.0,.70,.34])*(.55+.55*L(F)[...,None])*fen
    n=n*(1-T)+tn*T; Z=np.random.default_rng(4)
    # beleuchtete Fenster der Häuser: dunkle Fensterfelder im Foto
    q=((Y>1385)&(L(F)<.36)&(np.abs(F[...,2]-F[...,1])<.13)&(X>1150)&(X<2560)).astype(np.uint8); q=cv2.morphologyEx(q,cv2.MORPH_OPEN,np.ones((3,3),np.uint8)); zahl,lab,stat,_=cv2.connectedComponentsWithStats(q); li=np.zeros((H,W),np.float32)
    for i in range(1,zahl):
        x,y,w,hh,fl=stat[i]
        if 8<fl<900 and hh<16 and w<70 and Z.random()<.5: li[lab==i]=.45+.55*Z.random()
    n=n+li[...,None]*np.float32([1.0,.70,.36])*.85
    ze=st(L(F),.42,.62)*(cv2.cvtColor(F,cv2.COLOR_RGB2HSV)[...,1]<.24)*st(Y,1285,1330)*(1-st(Y,1400,1440))*st(X,1980,2100); n=n+(F*G(ze.astype(np.float32),1.2)[...,None]*np.float32([.30,.33,.40]))*(1-T)
    glas=st(X,2360,2400)*(1-st(X,2505,2530))*st(Y,1365,1392)*(1-st(Y,1412,1436))+st(X,2680,2700)*(1-st(X,2735,2752))*st(Y,1412,1425)*(1-st(Y,1455,1475)); n=n+(glas*(1-st(L(F),.30,.52))*(.5+1.6*np.abs(L(F)-G(L(F),4)).clip(0,.4)))[...,None]*np.float32([1.0,.70,.38])*.34*(1-T)
    lam=np.zeros((H,W,3),np.float32)
    for _ in range(46):
        x=int(Z.uniform(1560,2960)); r=np.interp(x,[q[0] for q in RAND[:-1]],[q[1] for q in RAND[:-1]]); y=int(Z.uniform(max(r+22,1262),1345))
        if y<Y1 and L(F)[y-Y0,x-X0]<.42: lam[y-Y0,x-X0]=np.float32([1.0,.70,.36])*Z.uniform(.5,1.2)
    n=n+(G(lam,2.0)*26+G(lam,9)*70)*(1-T); o['nacht']=dunst(n.clip(0,1),'nacht',.05+.32*fern)
    return o
OB,OH=600,300      # Größe des Bilds auf der Seite
def bild(rgb,a,w=OB,h=OH):     # Turmachse bei x=50, Spitze 274 Punkte über dem Rand
    s=.1794*K; c_,s_=np.cos(TH),np.sin(TH); A=np.float32([[c_*s,-s_*s],[s_*s,c_*s]]); p=np.float32([1460.2-X0,1242-Y0]); z=np.float32([50.6*K,(h-HOR)*K]); t=z-A@p; return setze(rgb,a,np.float32([[A[0,0],A[0,1],t[0]],[A[1,0],A[1,1],t[1]]]),w*K,h*K)
if __name__=="__main__":
    F,a,tu,X,Y=frei(); o=fassungen(F,a,tu,X,Y)
    for n in ZEITEN: c,al=bild(o[n],a); np.savez_compressed(zw(f"e_oly_{n}.npz"),c=c,a=al)
