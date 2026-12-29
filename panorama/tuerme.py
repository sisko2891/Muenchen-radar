# Frauenkirche, Rathausturm, Alter Peter, Theatinerkirche, Olympiaturm nach amtlichen Maßen (LoD2/Laser), Bauteile mit echter Tiefe
import math,random
from netz import *
UHREN=[]
V4=[((1,0),(0,-1)),((0,1),(1,0)),((-1,0),(0,1)),((0,-1),(-1,0))]
def seiten(n,r):
    for i in range(n): a=-math.pi/2+2*math.pi*i/n; h=(math.cos(a),math.sin(a)); yield (h[0]*r,h[1]*r),(-h[1],h[0]),h
def ab(o,r,h,a,b,z): return (o[0]+r[0]*a+h[0]*b,o[1]+r[1]*a+h[1]*b,z)
def quader(N,o,r,h,a0,a1,z0,z1,t,mat,t0=0.):   # Leiste auf der Wand, t weit vorstehend
    P=lambda a,b,z:ab(o,r,h,a,b,z)
    N.fl([P(a0,t,z0),P(a1,t,z0),P(a1,t,z1),P(a0,t,z1)],mat); N.fl([P(a1,t,z0),P(a1,t0,z0),P(a1,t0,z1),P(a1,t,z1)],mat); N.fl([P(a0,t0,z0),P(a0,t,z0),P(a0,t,z1),P(a0,t0,z1)],mat); N.fl([P(a0,t,z1),P(a1,t,z1),P(a1,t0,z1),P(a0,t0,z1)],mat); N.fl([P(a0,t0,z0),P(a1,t0,z0),P(a1,t,z0),P(a0,t,z0)],mat)
def oeffnung(N,o,r,h,pts,innen,rahmen,b=.22,t=.3,hin=.02):
    """Öffnung mit Laibung: dunkle Füllung, darum ein vorstehender Rahmen, der echte Schatten wirft"""
    N.auf(o,r,h,pts,innen,hin); cx=sum(p[0] for p in pts)/len(pts); n=len(pts)
    def vers(d):   # Umriss nach außen versetzen
        out=[]
        for i in range(n):
            p0,p1,p2=pts[i-1],pts[i],pts[(i+1)%n]; e1=(p1[0]-p0[0],p1[1]-p0[1]); e2=(p2[0]-p1[0],p2[1]-p1[1]); l1=math.hypot(*e1) or 1e-6; l2=math.hypot(*e2) or 1e-6; n1=(e1[1]/l1,-e1[0]/l1); n2=(e2[1]/l2,-e2[0]/l2); m=(n1[0]+n2[0],n1[1]+n2[1]); k=m[0]*n1[0]+m[1]*n1[1]; k=max(k,.35); out.append((p1[0]+m[0]*d/k,p1[1]+m[1]*d/k))
        return out
    q=vers(b); P=lambda p,a:ab(o,r,h,p[0],a,p[1])
    for i in range(n):
        j=(i+1)%n; a,b_=pts[i],pts[j]; c,d=q[i],q[j]
        N.fl([P(a,t),P(c,t),P(d,t),P(b_,t)][::-1],rahmen); N.fl([P(a,hin),P(a,t),P(b_,t),P(b_,hin)][::-1],rahmen); N.fl([P(c,t),P(c,0),P(d,0),P(d,t)][::-1],rahmen)
def fries(N,o,r,h,a0,a1,z,mat,w=.86,hoehe=.75,t=.2,band=.35):   # Bogenfries: Band mit hängenden Konsolen
    quader(N,o,r,h,a0,a1,z-band,z,t,mat); n=max(1,int(round((a1-a0)/w))); w=(a1-a0)/n
    for i in range(n+1):
        m=a0+w*i; quader(N,o,r,h,max(a0,m-.13),min(a1,m+.13),z-band-hoehe*.62,z-band,t,mat)
    for i in range(n):
        m=a0+w*(i+.5)
        for sg in(-1,1): P=lambda a,b,zz:ab(o,r,h,a,b,zz); e=m+sg*(w/2-.13); N.fl([P(e,t,z-band),P(e,t,z-band-hoehe*.40),P(m+sg*.05,t,z-band)][::(1 if sg<0 else -1)],mat)
def uhr(N,o,r,h,z,rad,vor=.30,mat="uhr"):
    N.auf(o,r,h,kreis(rad*1.13,z),"goldr",vor-.06); N.auf(o,r,h,kreis(rad*1.02,z),mat,vor)
    for k in range(28):   # Rand des Zifferblatts
        a,b_=2*math.pi*k/28,2*math.pi*(k+1)/28; P=lambda u,b:ab(o,r,h,rad*1.13*math.cos(u),b,z+rad*1.13*math.sin(u)); N.fl([P(a,vor-.06),P(a,0),P(b_,0),P(b_,vor-.06)][::-1],"goldr")
    for i in range(12):
        a=math.pi*i/6; c,s=math.cos(a),math.sin(a); t=.06*rad if i%3 else .085*rad; N.auf(o,r,h,[(c*rad*.72-s*t,z+s*rad*.72+c*t),(c*rad*.72+s*t,z+s*rad*.72-c*t),(c*rad*.94+s*t,z+s*rad*.94-c*t),(c*rad*.94-s*t,z+s*rad*.94+c*t)][::-1],"goldr",vor+.03)
    T=N.T[-1] if len(N.T)>1 else (1,0,0,0,0,1); UHREN.append((N._p((o[0]+h[0]*(vor+.05),o[1]+h[1]*(vor+.05),z)),(r[0]*T[0]-r[1]*T[1],r[1]*T[0]+r[0]*T[1]),rad))
def haube(N,prof,n,mat,grat,rund=.0,teil=5,cx=0,cy=0,sx=1,sy=1,wulst=.09):
    """Eckige Haube aus Falzblech: prof=(Abstand Mitte–Fläche, z); uv.x = Meter quer zur Falzrichtung"""
    f=1/math.cos(math.pi/n)
    def pt(i,k,rr):   # Punkt k/teil auf Seite i
        a0=2*math.pi*i/n-math.pi/2; hw=rr*math.tan(math.pi/n); u=-hw+2*hw*k/teil; x,y=math.cos(a0)*rr-math.sin(a0)*u,math.sin(a0)*rr+math.cos(a0)*u; d=math.hypot(x,y); q=(1-rund)+rund*rr*1.045/d; return x*q*sx+cx,y*q*sy+cy,u
    l=0
    for (r0,z0),(r1,z1) in zip(prof,prof[1:]):
        dl=math.hypot(r1-r0,z1-z0)
        for i in range(n):
            for k in range(teil):
                a,b=pt(i,k,r0),pt(i,k+1,r0); c,d=pt(i,k+1,r1),pt(i,k,r1); N.fl([(a[0],a[1],z0),(b[0],b[1],z0),(c[0],c[1],z1),(d[0],d[1],z1)],mat,[(a[2]+50*i,l),(b[2]+50*i,l),(c[2]+50*i,l+dl),(d[2]+50*i,l+dl)],True)
            # Grat
            if wulst:
                p,q=pt(i,teil,r0),pt(i,teil,r1); w=2*math.pi*(i+.5)/n-math.pi/2; e=(math.cos(w),math.sin(w)); t=(-e[1],e[0]); A=lambda P,z,s,v:(P[0]+t[0]*s*wulst+e[0]*v,P[1]+t[1]*s*wulst+e[1]*v,z)
                N.fl([A(p,z0,-1,.0),A(p,z0,0,wulst),A(q,z1,0,wulst),A(q,z1,-1,.0)],grat,None,True); N.fl([A(p,z0,0,wulst),A(p,z0,1,.0),A(q,z1,1,.0),A(q,z1,0,wulst)],grat,None,True)
        l+=dl
def frauenturm(N,cx,cy):
    N.lage(cx,cy); N.zuf=.3; a=6.62; e=7.02; Z=[0,9.4,18.8,28.2,37.5,46.6,55.4]
    N.ring(a,0,56,"ziegel")
    for x in(-1,1):
        for y in(-1,1): N.kasten(x*(e-.85)-.85,x*(e-.85)+.85,y*(e-.85)-.85,y*(e-.85)+.85,0,55.6,"ziegel")
    for r,h in V4:
        o=(h[0]*a,h[1]*a); innen=(cy<0 and h==(0,1)) or (cy>0 and h==(0,-1))
        for g in range(3,6):
            z0,z1=Z[g],Z[g+1]; quader(N,(h[0]*e,h[1]*e),r,h,-e-.16,e+.16,z1-.28,z1+.12,.18,"ziegelh"); quader(N,(h[0]*e,h[1]*e),r,h,-e-.05,e+.05,z1-.55,z1-.28,.08,"ziegel")
            if g<5:
                for m in(-1.78,1.78): quader(N,o,r,h,m-.27,m+.27,z0+.2,z1-1.5,.26,"ziegel")
                for m in(-3.55,0,3.55): fries(N,o,r,h,m-1.78,m+1.78,z1-.6,"ziegel",.89,.9,.26)
                oeffnung(N,o,r,h,spitz(.62,z0+3.0,z0+6.0),"schall","ziegel",.16,.12)
            else: fries(N,o,r,h,-5.3,5.3,z1-.6,"ziegel",.89,.9,.26)
        if not innen: uhr(N,o,r,h,50.2,2.35,.34)
    for d,z0,z1,m in((.18,55.4,55.9,"ziegelh"),(.42,55.9,56.4,"ziegel"),(.62,56.4,57.0,"ziegelh")): N.ring(e+d,z0,z1,m)
    ri=6.42; tn=math.tan(math.pi/8); w=ri*tn
    for x in(-1,1):   # kleine Dächer auf den vier Ecken
        for y in(-1,1):
            c=(x*(e+.55),y*(e+.55),57.02); p=(x*(e+.55),y*w,57.02); q=(x*w,y*(e+.55),57.02); p2=(x*ri,y*w,60.2); q2=(x*w,y*ri,60.2)
            for F in([c,p,p2],[q,c,q2],[c,p2,q2]): N.fl(F if x*y>0 else F[::-1],"kupferd")
    N.eck(ri,57,79.4,8,"ziegel"); R=ri/math.cos(math.pi/8)
    for i in range(8):
        k=math.pi/8+i*math.pi/4; N.dreh([(.60,57),(.60,78.9),(0,78.9)],10,"ziegel",R*.99*math.cos(k),R*.99*math.sin(k),glatt=True)
    for o,r,h in seiten(8,ri):
        quader(N,o,r,h,-w,w,60.7,61.1,.20,"ziegelh"); quader(N,o,r,h,-.2,.2,61.1,74.0,.24,"ziegel"); fries(N,o,r,h,-w+.45,w-.45,75.2,"ziegel",.75,.85,.24)
        for m in(-1.16,1.16): oeffnung(N,o,r,h,spitz(1.18,62.4,73.2,m),"schall","ziegel",.24,.22)
        quader(N,o,r,h,-w-.1,w+.1,75.2,75.7,.42,"ziegelh")
        for m in(-1.16,1.16): oeffnung(N,o,r,h,rund(.86,76.5,78.1,m),"glas","ziegel",.16,.14)
    for rr,z0,z1,m in((6.75,78.8,79.4,"ziegel"),(7.02,79.4,80.0,"ziegelh"),(6.85,80.0,80.5,"ziegel")): N.eck(rr,z0,z1,8,m)
    haube(N,[(6.95,80.45),(6.72,80.75),(6.78,81.4),(6.98,82.4),(7.16,83.6),(7.28,85.2),(7.30,86.8),(7.22,88.4),(7.02,89.9),(6.72,91.1),(6.36,92.1),(5.78,93.1),(5.05,93.9),(4.25,94.45),(3.4,94.85),(2.6,95.15),(1.75,95.45),(1.15,95.7),(.8,96.1)],8,"kupfer","kupferh",.12,6)
    N.dreh([(.95,95.8),(.8,96.2),(.55,96.5),(.5,96.95)],16,"kupfer"); N.kugel(0,0,97.75,.92,"gold",12); N.dreh([(.10,98.6),(.03,99.6),(0,99.7)],6,"gold"); N.zurueck()
def frauenkirche(N):
    for cy in(-12.65,12.65): frauenturm(N,0,cy)
    N.zuf=.35; hb=16.4; TR=32.9; F=54.4; X0=6.2; X1=84.; X2=100.
    ch=[(X1,-hb)]+[(X1+(X2-X1)*math.sin(math.pi*i/5),-hb*math.cos(math.pi*i/5)) for i in range(1,5)]+[(X1,hb)]
    W=[(X0,-hb+.4)]+[(p[0]-(.4 if p[0]>X1 else 0),p[1]*.976) for p in ch]+[(X0,hb-.4)]
    for a,b in zip(W,W[1:]): N.fl([(*a,0),(*b,0),(*b,33.),(*a,33.)],"ziegel")
    g=(X1-1.,0,F); sl=math.hypot(hb,F-TR)
    for sg in(-1,1):
        P=[(X0,sg*hb,TR),(X1,sg*hb,TR),g,(X0,0,F)]; uv=[(X0,0),(X1,0),(X1-1,sl),(X0,sl)]
        N.fl(P if sg<0 else P[::-1],"dachrot",uv if sg<0 else uv[::-1])
    for i,(a,b) in enumerate(zip(ch,ch[1:])): l=math.hypot(b[0]-a[0],b[1]-a[1]); N.fl([(*a,TR),(*b,TR),g],"dachrot",[(200+i*30,0),(200+i*30+l,0),(200+i*30+l/2,sl)])
    def rohr(p,q,r_,mat,k=8):   # First/Grat als Rolle
        d=[q[i]-p[i] for i in range(3)]; l=math.sqrt(sum(x*x for x in d)); d=[x/l for x in d]; u=(-d[1],d[0],0) if abs(d[2])<.95 else (1,0,0); lu=math.hypot(*u[:2]) or 1; u=tuple(x/lu for x in u); v=(d[1]*u[2]-d[2]*u[1],d[2]*u[0]-d[0]*u[2],d[0]*u[1]-d[1]*u[0])
        for i in range(k):
            a,b=2*math.pi*i/k,2*math.pi*(i+1)/k; f=lambda P,t:tuple(P[j]+(u[j]*math.cos(t)+v[j]*math.sin(t))*r_ for j in range(3)); N.fl([f(p,a),f(p,b),f(q,b),f(q,a)],mat,None,True)
    rohr((X0,0,F),g,.24,"dachfirst")
    for a in ch[1:-1]: rohr((*a,TR),g,.17,"dachfirst")
    N.dreh([(.3,F),(.22,F+.6),(.5,F+.9),(.1,F+1.2),(.04,F+3)],8,"kupferd",g[0],g[1])
    for sg in(-1,1): quader(N,(X0,sg*(hb)),(1,0) if sg<0 else(-1,0),(0,sg),0 if sg<0 else -(X1-X0),(X1-X0) if sg<0 else 0,TR-.35,TR+.02,.16,"kupferd")
    for sg in(-1,1):
        for z in(35.4,43.6,51.6):
            y=sg*hb*(F-z)/(F-TR); l_=X1-1.-(X1-X0)*0.0-(z-TR)*.05; rohr((X0+1,y+sg*.10,z+.34),(l_,y+sg*.10,z+.34),.075,"eisen",6); rohr((X0+1,y+sg*.02,z+.16),(l_,y+sg*.02,z+.16),.05,"eisen",5)
    # Westgiebel zwischen den Türmen, davor das niedrige Dach
    N.fl([(X0,hb,33),(X0,-hb,33),(X0,0,F+.9)][::1],"ziegel"); o=(X0,0);r=(0,-1);h=(-1,0)
    for z in(34.5,39.6,44.7):
        hw=(F-z)/21.5*hb-1.2
        for k in range(-4,5):
            if abs(k*1.7)+.5<min(hw,5.6): oeffnung(N,o,r,h,spitz(.95,z,z+3.9,k*1.7),"nische","ziegel",.14,.12)
    N.fl([(-6.4,5.7,32.6),(-6.4,-5.7,32.6),(X0,-5.7,43.6),(X0,5.7,43.6)][::1],"dachrot",[(0,0),(11.4,0),(11.4,16),(0,16)]); N.kasten(-6.4,X0,-5.6,5.6,0,32.6,"ziegel")
    for z,ab_ in((38.4,0),(48.6,.5)):       # kleine Dachgauben
        for i in range(8):
            x=12+(i+ab_)*9.2
            if x>X1-3: continue
            for sg in(-1,1):
                y=sg*hb*(F-z)/(F-TR); d=sg*1.15; Q=lambda dx,dy,dz:(x+dx,y+dy,z+dz)
                N.fl([Q(-.5,sg*.55,-.25),Q(.5,sg*.55,-.25),Q(.5,sg*.55,.62),Q(-.5,sg*.55,.62)][::(1 if sg<0 else -1)],"schall")
                for s2 in(-1,1): N.fl([Q(s2*.72,sg*.62,.55),Q(0,sg*.62,1.25),Q(0,-sg*1.0,1.25),Q(s2*.72,-sg*.3,.55)][::(s2*sg)],"dachfirst"); N.fl([Q(s2*.55,sg*.55,-.25),Q(s2*.55,sg*.55,.62),Q(s2*.55,-sg*.25,.62)][::(-s2*sg)],"dachfirst")
def fiale(N,x,y,z,r,h,m):   # gotisches Türmchen
    N.dreh([(r,z),(r,z+h*.42),(r*1.28,z+h*.44),(r*1.28,z+h*.48),(r*.82,z+h*.50),(r*.20,z+h*.92),(r*.42,z+h*.94),(r*.1,z+h*.98),(0,z+h)],8,m,x,y,glatt=False)
def rathaus(N):
    N.zuf=.5; s="kalk"; a=4.0
    N.ring(a,0,53.4,s)
    for x in(-1,1):
        for y in(-1,1):
            N.dreh([(1.05,0),(1.05,53.4),(0,53.4)],8,s,x*(a+.1),y*(a+.1),glatt=False)
            for z in(26,33.5,41): N.dreh([(1.22,z),(1.22,z+.45),(1.05,z+.6)],8,"kalkh",x*(a+.1),y*(a+.1),glatt=False)
    for r,h in V4:
        o=(h[0]*a,h[1]*a)
        for m in(-1.85,0,1.85): oeffnung(N,o,r,h,spitz(1.05,31.5,40.0,m),"glas",s,.2,.34)
        for m in(-2.8,-.92,.92,2.8): quader(N,o,r,h,m-.14,m+.14,8,41.2,.42,"kalkh")
        fries(N,o,r,h,-3.,3.,42.6,s,.6,.7,.3); quader(N,o,r,h,-3.2,3.2,42.6,43.0,.5,"kalkh"); uhr(N,o,r,h,46.6,2.1,.42)
        for m in(-2.7,2.7): quader(N,o,r,h,m-.12,m+.12,43,50.4,.3,"kalkh")
        for m in(-1.9,-.95,0,.95,1.9): oeffnung(N,o,r,h,spitz(.52,50.6,52.6,m),"schall",s,.1,.2)
    for d,z0,z1,m in((.35,49.6,50.0,"kalkh"),(.4,53.2,53.6,"kalkh"),(.9,53.6,54.0,s),(1.35,54.0,54.5,"kalkh")): N.ring(a+d+.2,z0,z1,m)
    b=a+1.35
    for r,h in V4:   # Maßwerkbrüstung
        for i in range(-6,7): N.kasten(*sorted((r[0]*i*.86+h[0]*b-.09,r[0]*i*.86+h[0]*b+.09)),*sorted((r[1]*i*.86+h[1]*b-.09,r[1]*i*.86+h[1]*b+.09)),54.5,55.55,"kalkh")
        p,q=(r[0]*-b+h[0]*b,r[1]*-b+h[1]*b),(r[0]*b+h[0]*b,r[1]*b+h[1]*b); N.kasten(min(p[0],q[0])-.13,max(p[0],q[0])+.13,min(p[1],q[1])-.13,max(p[1],q[1])+.13,55.5,55.8,"kalkh")
        for i in(-3,0,3): fiale(N,r[0]*i*.86+h[0]*b,r[1]*i*.86+h[1]*b,55.6,.17,2.3,"kalkh")
    for x in(-1,1):
        for y in(-1,1): fiale(N,x*(b-.25),y*(b-.25),53.8,.78,11.8,s)
    N.eck(3.05,54,64.2,8,s)
    for o,r,h in seiten(8,3.05): oeffnung(N,o,r,h,spitz(1.35,56.4,62.6),"schall",s,.2,.3); fries(N,o,r,h,-1.2,1.2,64.0,"kalkh",.6,.5,.2)
    for i in range(8):
        k=math.pi/8+i*math.pi/4; N.dreh([(.32,54),(.32,64.2),(0,64.2)],6,"kalkh",3.45*math.cos(k),3.45*math.sin(k),glatt=False); fiale(N,3.62*math.cos(k),3.62*math.sin(k),63.6,.30,5.4,"kalkh")
        # Strebebogen
        x,y=4.6*math.cos(k),4.6*math.sin(k); N.dreh([(.24,54.4),(.24,60),(0,60)],6,"kalkh",x,y,glatt=False); fiale(N,x,y,59.6,.24,4.0,"kalkh")
    N.eck(3.6,64.0,64.6,8,"kalkh"); N.eck(2.25,64.6,69.6,8,s)
    for o,r,h in seiten(8,2.25): oeffnung(N,o,r,h,spitz(.9,65.4,68.9),"schall",s,.14,.22)
    for i in range(8): k=math.pi/8+i*math.pi/4; fiale(N,2.65*math.cos(k),2.65*math.sin(k),64.6,.2,7.4,"kalkh")
    N.eck(2.6,69.5,70.0,8,"kalkh"); haube(N,[(2.3,70),(1.85,72),(1.4,74.6),(1.0,77.2),(.62,79.6),(.42,80.6)],8,"helm","kalkh",0,2,wulst=.12)
    for i in range(8):
        k=math.pi/8+i*math.pi/4
        for z,rr in((71.6,2.15),(73.6,1.75),(75.6,1.4),(77.6,1.05)): N.dreh([(.02,z-.2),(.17,z),(.02,z+.35)],5,"kalkh",rr*math.cos(k),rr*math.sin(k),glatt=False)
    N.dreh([(.85,80.5),(.85,80.9),(.3,81.0),(.42,82.2),(.48,83.2),(.28,83.7),(.32,84.1),(.2,84.7),(0,84.9)],10,"gold")
def peter(N):
    """rechteckiger Turm (12,4 × 7,2 m), Umgang auf 56 m, geschweifte Kupferhaube, Laterne, Spitze"""
    N.zuf=.6; s="putz"; hx,hy=6.2,3.6
    N.kasten(-hx,hx,-hy,hy,0,55.2,s)
    for r,h in V4:
        d=hy if h[1] else hx; w=hx if h[1] else hy; o=(h[0]*d,h[1]*d)
        for sg in(-1,1): quader(N,o,r,h,sg*w-(1.05 if sg>0 else .0),sg*w+(.0 if sg>0 else 1.05),0,55.,.16,"putzh")
        for z in(24.0,36.2,47.6): quader(N,o,r,h,-w-.45,w+.45,z,z+.35,.48,"putzh"); quader(N,o,r,h,-w-.25,w+.25,z-.4,z,.26,"putzh")
        for m in((-2.35,2.35) if w>5 else(0,)):
            oeffnung(N,o,r,h,rund(1.75,38.4,44.6,m),"schall","putzh",.28,.24); oeffnung(N,o,r,h,rund(1.2,27.5,32.0,m),"glas","putzh",.2,.16)
        uhr(N,o,r,h,51.3,2.15 if w>5 else 2.0,.22)
        quader(N,o,r,h,-w-.35,w+.35,54.4,55.0,.35,"putzh"); quader(N,o,r,h,-w-.8,w+.8,55.0,55.5,.8,"putzh")
    gx,gy=hx+1.15,hy+1.15; N.kasten(-gx,gx,-gy,gy,55.5,55.95,"putzh")
    nx=26
    for a in range(nx+1):
        x=-gx+.1+a*(2*gx-.2)/nx
        for y in(-gy+.1,gy-.1): N.kasten(x-.035,x+.035,y-.035,y+.035,55.95,57.25,"eisen")
    for a in range(16):
        y=-gy+.1+a*(2*gy-.2)/15
        for x in(-gx+.1,gx-.1): N.kasten(x-.035,x+.035,y-.035,y+.035,55.95,57.25,"eisen")
    for z,t in((57.2,.07),(56.55,.04)):
        for y in(-gy+.1,gy-.1): N.kasten(-gx+.05,gx-.05,y-t,y+t,z,z+.09,"eisen")
        for x in(-gx+.1,gx-.1): N.kasten(x-t,x+t,-gy+.05,gy-.05,z,z+.09,"eisen")
    kx,ky=hx-.75,hy-.75; N.kasten(-kx,kx,-ky,ky,55.9,60.4,s)
    for r,h in V4:
        d=ky if h[1] else kx; w=kx if h[1] else ky; o=(h[0]*d,h[1]*d)
        for m in((-3.2,0,3.2) if w>4 else(0,)): oeffnung(N,o,r,h,rund(1.35,56.0,59.2,m),"schall","putzh",.22,.18)
        for sg in(-1,1): quader(N,o,r,h,sg*w-(.5 if sg>0 else .0),sg*w+(.0 if sg>0 else .5),55.9,60.4,.12,"putzh")
    N.kasten(-kx-.35,kx+.35,-ky-.35,ky+.35,60.2,60.6,"putzh"); N.kasten(-kx-.75,kx+.75,-ky-.75,ky+.75,60.6,61.0,"putzh")
    # geschweifte Haube über dem Rechteck
    pr=[(1.10,61.0),(1.06,61.35),(1.03,62.0),(.97,62.9),(.88,63.8),(.76,64.7),(.62,65.4),(.48,65.9),(.40,66.2)]; X=kx+.55;Y=ky+.55
    def ecke(k): return (max(X*k,2.15),max(Y*(k*.72+.28 if k<1 else k),2.05))
    l=0
    for (k0,z0),(k1,z1) in zip(pr,pr[1:]):
        (x0,y0),(x1,y1)=ecke(k0),ecke(k1); dl=math.hypot(x0-x1,z1-z0)
        for A,B,C,D_,u0,u1,v0,v1 in(((-x0,-y0),(x0,-y0),(x1,-y1),(-x1,-y1),-x0,x0,-x1,x1),((x0,-y0),(x0,y0),(x1,y1),(x1,-y1),-y0,y0,-y1,y1),((x0,y0),(-x0,y0),(-x1,y1),(x1,y1),-x0,x0,-x1,x1),((-x0,y0),(-x0,-y0),(-x1,-y1),(-x1,y1),-y0,y0,-y1,y1)): N.fl([(*A,z0),(*B,z0),(*C,z1),(*D_,z1)],"kupfer",[(u0,l),(u1,l),(v1,l+dl),(v0,l+dl)],True)
        l+=dl
    N.eck(2.1,66.0,66.7,8,"putzh"); N.eck(1.55,66.7,73.0,8,s)
    for o,r,h in seiten(8,1.72): oeffnung(N,o,r,h,rund(.80,67.4,71.8),"schall","putzh",.16,.2)
    for i in range(8): k=math.pi/8+i*math.pi/4; N.dreh([(.24,66.7),(.24,72.8),(0,72.8)],8,"putzh",1.98*math.cos(k),1.98*math.sin(k))
    N.eck(2.15,72.6,73.0,8,"putzh"); N.eck(2.4,73.0,73.3,8,"putzh")
    haube(N,[(2.35,73.3),(2.2,73.6),(1.85,74.0),(1.35,74.5),(.98,75.0),(.86,75.8),(.80,77.5),(.60,81),(.40,84.5),(.22,87.4),(.14,88.4)],8,"kupfer","kupferh",0,2,wulst=.05)
    N.kugel(0,0,88.9,.55,"gold",9); N.kasten(-.06,.06,-.06,.06,89.4,91.6,"gold"); N.kasten(-.5,.5,-.06,.06,90.5,90.68,"gold")
def schnecke(N,c,q,r0,z0,weit,hoch,dick,mat):
    """Volute: stehende Scheibe in Richtung (c,q) nach außen, unten große, oben kleine Schnecke, dazwischen geschwungen"""
    P=[]; R=weit*.46
    for i in range(15): a=math.radians(-90+250*i/14); P.append((weit-R+R*math.cos(a),R+R*math.sin(a)))
    for i in range(1,7): t=i/7; P.append((weit*.52*(1-t)**1.7+weit*.13+.05,R*1.6+(hoch*.80-R*1.6)*t))
    r2=weit*.20
    for i in range(9): a=math.radians(-60+240*i/8); P.append((weit*.20+r2*math.cos(a),hoch*.88+r2*math.sin(a)))
    P=[(-.4,0)]+P+[(-.4,hoch*.9)]; e=(-q,c); f=lambda p,s:(c*(r0+p[0])+e[0]*s*dick,q*(r0+p[0])+e[1]*s*dick,z0+p[1]); n=len(P)
    N.fl([f(p,-1) for p in P],mat); N.fl([f(p,1) for p in P][::-1],mat)
    for i in range(n): a,b=P[i],P[(i+1)%n]; N.fl([f(a,-1),f(a,1),f(b,1),f(b,-1)],mat)
    for m,rr in((( weit-R,R),R*.62),((weit*.20,hoch*.88),r2*.6)):
        for s in(-1,1): N.fl([(c*(r0+m[0]+rr*math.cos(2*math.pi*i/14))+e[0]*s*(dick+.1),q*(r0+m[0]+rr*math.cos(2*math.pi*i/14))+e[1]*s*(dick+.1),z0+m[1]+rr*math.sin(2*math.pi*i/14)) for i in range(14)],"ocker")
def theatiner(N):
    N.zuf=.4; s="ocker"; w="stuck"
    N.kasten(-10.5,10.5,4,62,0,27,s)
    for sg in(-1,1): N.fl([(sg*11,4,27),(sg*11,62,27),(0,62,37),(0,4,37)] if sg>0 else [(-11,62,27),(-11,4,27),(0,4,37),(0,62,37)],"blechd",[(0,0),(58,0),(58,15),(0,15)])
    N.kasten(-26,26,36,52,0,27,s)
    for sg in(-1,1): N.fl([(-26,44+sg*8.5,27),(26,44+sg*8.5,27),(26,44,36),(-26,44,36)] if sg<0 else [(26,52.5,27),(-26,52.5,27),(-26,44,36),(26,44,36)],"blechd",[(0,0),(52,0),(52,12),(0,12)])
    N.kasten(-8.4,8.4,2,4,0,30,s); N.fl([(-8.4,2,30),(8.4,2,30),(0,2,36.5)],s); N.fl([(8.4,4,30),(-8.4,4,30),(0,4,36.5)],s); o=(0,2);r=(1,0);h=(0,-1)
    quader(N,o,r,h,-8.9,8.9,29.4,30.2,.55,w); oeffnung(N,o,r,h,rund(3,15,24.5),"glas",w,.35,.3)
    for m in(-7.4,-4.6,4.6,7.4): quader(N,o,r,h,m-.42,m+.42,14,29.4,.3,w)
    for m in(-6.,6.): oeffnung(N,o,r,h,rund(1.5,16,24,m),"nische",w,.2,.2)
    for x in(-13.2,13.2):
        N.lage(x,5.5); a=4.15; N.ring(a,0,46.4,s)
        for z in(13,26.5,38.4,45.7): N.ring(a+.75,z+.35,z+.8,w); N.ring(a+.4,z,z+.35,w)
        for r,h in V4:
            o=(h[0]*a,h[1]*a); oeffnung(N,o,r,h,rund(1.9,29.6,36.6),"schall",w,.3,.3); oeffnung(N,o,r,h,rund(1.7,40.3,44.6),"schall",w,.28,.3); oeffnung(N,o,r,h,rund(1.5,16,23.4),"glas",w,.25,.25)
            for m in(-3.35,-2.15,2.15,3.35): quader(N,o,r,h,m-.36,m+.36,14,45.6,.3,w)
        N.eck(3.0,46.4,53.0,8,s)
        for o,r,h in seiten(8,3.0): oeffnung(N,o,r,h,rund(1.15,47.8,51.8),"schall",w,.18,.2)
        for i in range(4):                                   # Schneckenvoluten an den Ecken
            k=math.pi/4+i*math.pi/2; c,q=math.cos(k),math.sin(k)
            schnecke(N,c,q,2.9,46.6,2.25,5.4,.62,w)
        N.eck(3.55,52.6,53.4,8,w); haube(N,[(3.6,53.4),(3.75,54.2),(3.55,55.2),(3.0,56.2),(2.2,57.1),(1.5,57.7),(1.1,58.2)],8,"kupfer","kupferh",.35,3)
        N.eck(.85,58.2,60.4,8,w); haube(N,[(1.15,60.4),(1.1,60.9),(.7,61.7),(.3,62.6),(.15,63.2)],8,"kupfer","kupferh",0,1,wulst=.03); N.kugel(0,0,63.6,.42,"gold",7); N.dreh([(.07,63.9),(0,66.2)],5,"gold"); N.zurueck()
    N.lage(0,44); N.dreh([(9.9,27),(9.9,47.4)],8,s,glatt=False); N.dreh([(9.9,47.2),(10.7,47.6),(10.8,48.3),(10.0,48.6)],8,w,glatt=False); ri=9.9*math.cos(math.pi/8)
    for o,r,h in seiten(8,ri):
        oeffnung(N,o,r,h,rund(2.7,36.4,44.8),"glas",w,.35,.35)
        for m in(-3.3,-2.2,2.2,3.3): quader(N,o,r,h,m-.3,m+.3,33,47.2,.34,w)
    haube(N,[(9.6,48.5),(9.55,49.4),(9.2,50.8),(8.6,52.1),(7.8,53.3),(6.8,54.5),(5.7,55.5),(4.6,56.3),(3.6,56.9)],16,"kupfer","kupferh",.5,2,wulst=.12)
    N.eck(2.9,56.8,57.4,8,w); N.eck(2.25,57.4,61.0,8,s)
    for o,r,h in seiten(8,2.25): oeffnung(N,o,r,h,rund(.95,57.9,60.4),"schall",w,.15,.2)
    N.eck(2.75,60.9,61.4,8,w); haube(N,[(2.75,61.4),(2.65,62.1),(2.2,63.1),(1.5,64.0),(.8,64.8),(.35,65.6),(.2,66.4)],8,"kupfer","kupferh",.2,2,wulst=.05); N.kugel(0,0,67.0,.6,"gold",9); N.dreh([(.08,67.5),(0,71)],5,"gold"); N.zurueck()
def olympiaturm(N):
    N.zuf=.5; b="beton"
    N.dreh([(8.6,0),(7.6,12),(6.7,40),(5.9,90),(5.25,140),(4.9,168),(4.9,173)],64,b)
    N.dreh([(4.9,171.5),(6.6,174),(9.6,177.6),(11.0,179.2),(11.25,180.0)],64,b)
    N.dreh([(11.25,180.0),(11.5,180.1),(11.5,180.6),(11.05,180.7)],64,"alu"); N.dreh([(11.05,180.7),(11.35,183.0)],64,"korb"); N.dreh([(11.35,183.0),(12.0,183.1),(12.0,184.2),(10.6,184.3)],64,"alu")
    N.dreh([(4.9,184),(9.5,184.3),(12.4,184.9)],64,b); N.dreh([(12.4,184.9),(12.75,185.1),(12.75,185.7),(12.35,185.8)],64,"alu"); N.dreh([(12.35,185.8),(12.6,188.4)],64,"korb"); N.dreh([(12.6,188.4),(13.2,188.5),(13.2,189.6),(12.2,189.7),(8.0,189.8)],64,"alu")
    for i in range(48): a=2*math.pi*i/48; N.kasten(12.75*math.cos(a)-.05,12.75*math.cos(a)+.05,12.75*math.sin(a)-.05,12.75*math.sin(a)+.05,189.6,192.0,"alu")
    N.dreh([(12.8,191.85),(12.8,192.05)],64,"alu"); N.dreh([(12.8,190.75),(12.8,190.83)],64,"alu")
    N.dreh([(7.4,189.6),(7.4,193.4),(8.8,193.6),(8.8,194.4),(6.4,194.5)],48,"alu"); N.dreh([(6.4,194.4),(6.4,197.6),(8.4,197.8),(8.4,198.4),(5.6,198.5)],48,b); N.dreh([(5.6,198.4),(5.4,202),(7.4,202.2),(7.4,202.8),(4.4,202.9)],48,b)
    R=random.Random(5)
    for z,rr,n in((192.0,8.1,5),(195.9,7.3,8),(200.4,6.6,7)):
        for i in range(n):
            a=2*math.pi*(i+R.uniform(.1,.6))/n; N.lage(rr*math.cos(a),rr*math.sin(a),z+R.uniform(-.4,.5),a); r=R.choice([.8,1.2,1.5])
            N.fl([(.55,r*math.cos(2*math.pi*k/18),r*math.sin(2*math.pi*k/18)) for k in range(18)],"schuessel")
            for k in range(18): u,w=2*math.pi*k/18,2*math.pi*(k+1)/18; N.fl([(.55,r*math.cos(u),r*math.sin(u)),(.55,r*math.cos(w),r*math.sin(w)),(-.1,.5*r*math.cos(w),.5*r*math.sin(w)),(-.1,.5*r*math.cos(u),.5*r*math.sin(u))],"schuessel")
            N.zurueck()
    N.dreh([(4.4,202.8),(3.7,206),(3.0,214),(2.55,228),(2.4,247),(2.9,247.2),(2.9,248),(1.5,248.1)],40,b)
    for z in(209,216,223,231,239): N.dreh([(3.6-(z-209)*.03,z),(3.6-(z-209)*.03,z+.25)],24,"alu")
    z=248.
    for i in range(7): N.dreh([(1.28-i*.09,z),(1.28-i*.09,z+5.7),(0,z+5.7)],14,("rotm","weissm")[i%2]); z+=5.7
    N.dreh([(.35,z),(.2,291),(0,291)],6,"alu")
