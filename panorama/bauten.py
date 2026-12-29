# Die Bauten als Drahtmodell, frei nach dem Vorbild (Maße gerundet): Frauenkirche, Rathausturm, Alter Peter, Theatinerkirche, Olympiaturm, Zeltdach
import math, random
from netz import *
UHREN=[]   # Mittelpunkte aller Turmuhren – die Zeiger zeichnet die Seite selbst (index.html #pano)
V4=[((1,0),(0,-1)),((0,1),(1,0)),((-1,0),(0,1)),((0,-1),(-1,0))]   # vier Seiten: Laufrichtung, nach außen
def seiten(n,r):   # n Seiten eines Vielecks: Wandmitte, Laufrichtung, nach außen
    for i in range(n):
        a=-math.pi/2+2*math.pi*i/n; h=(math.cos(a),math.sin(a)); yield (h[0]*r,h[1]*r),(-h[1],h[0]),h
def uhr(N,o,r,h,z,rad):
    N.auf(o,r,h,kreis(rad*1.14,z),"gold",.18);N.auf(o,r,h,kreis(rad,z),"uhr",.24)
    for i in range(12):
        a=math.pi*i/6; c,s=math.cos(a),math.sin(a); t=.055*rad; N.auf(o,r,h,[(c*rad*.74-s*t,z+s*rad*.74+c*t),(c*rad*.74+s*t,z+s*rad*.74-c*t),(c*rad*.93+s*t,z+s*rad*.93-c*t),(c*rad*.93-s*t,z+s*rad*.93+c*t)],"gold",.28)
    UHREN.append((N._p((o[0]+h[0]*.34,o[1]+h[1]*.34,z)),(r[0]*N.T[-1][0]-r[1]*N.T[-1][1] if len(N.T)>1 else r[0],r[1]*N.T[-1][0]+r[0]*N.T[-1][1] if len(N.T)>1 else r[1]),rad))
def frauenturm(N,cx,cy):
    N.lage(cx,cy); N.zuf=.3
    N.ring(6.55,0,61.4,"ziegel")
    for x in(-1,1):
        for y in(-1,1): N.kasten(x*6.0-.95,x*6.0+.95,y*6.0-.95,y*6.0+.95,0,60.6,"ziegel")
    for z in(10.4,20.6,30.8,41.0,50.6): N.ring(7.12,z,z+.42,"ziegelh"); N.ring(6.98,z-.45,z,"ziegel")
    N.ring(7.2,60.4,61.0,"ziegel"); N.ring(7.55,61.0,61.7,"ziegelh"); N.ring(7.1,61.7,62.3,"ziegel")
    for r,h in V4:
        o=(h[0]*6.55,h[1]*6.55)
        for z0,z1 in((1.5,9.4),(11.8,19.7),(22,29.9),(32.2,40.1),(42.4,49.8)):
            for m in(-2.55,0,2.55):
                N.auf(o,r,h,spitz(1.95,z0,z1,m),"nische",.03); N.auf(o,r,h,spitz(1.45,z0+.5,z1-.55,m),"ziegeld",.05)
            N.auf(o,r,h,spitz(.62,z0+2.2,z1-2.0),"glas",.08)
        if not(cy<0 and h==(0,1)): uhr(N,o,r,h,55.6,2.35)   # die Seite zum anderen Turm hat hier keine Uhr (sonst schaut nur ein Splitter hervor)
    N.eck(6.15,61.7,76.0,8,"ziegel")
    R=6.15/math.cos(math.pi/8)
    for i in range(8):
        a=math.pi/8+i*math.pi/4; N.dreh([(.62,62),(.62,75.4),(0,75.4)],8,"ziegel",R*.985*math.cos(a),R*.985*math.sin(a),glatt=False)
    for o,r,h in seiten(8,6.15):
        for m in(-1.05,1.05):
            N.auf(o,r,h,spitz(1.42,63.6,73.6,m),"ziegelh",.05); N.auf(o,r,h,spitz(1.02,64.1,73.0,m),"schall",.09)
    for rr,z0,z1,m in((6.75,75.4,76.1,"ziegel"),(7.2,76.1,76.8,"ziegelh"),(6.7,76.8,77.5,"ziegel")): N.eck(rr,z0,z1,8,m)
    prof=[(6.5,77.45),(6.45,77.9),(6.9,79.0),(7.32,80.4),(7.5,82.0),(7.38,83.6),(6.95,85.1),(6.2,86.5),(5.2,87.8),(4.1,88.9),(3.0,89.8),(2.2,90.5),(1.75,91.3),(1.62,92.0)]
    N.dreh(prof,40,"kupfer")
    for i in range(16):   # Rippen im Kupferblech
        a=i*math.pi/8; c,s=math.cos(a),math.sin(a)
        for (r0,z0),(r1,z1) in zip(prof,prof[1:]):
            t=.09; N.fl([((r0+.07)*c+s*t,(r0+.07)*s-c*t,z0+.05),((r0+.07)*c-s*t,(r0+.07)*s+c*t,z0+.05),((r1+.07)*c-s*t,(r1+.07)*s+c*t,z1+.05),((r1+.07)*c+s*t,(r1+.07)*s-c*t,z1+.05)],"kupferh")
    N.dreh([(1.9,91.7),(1.95,92.1),(1.45,92.2),(1.45,93.5),(1.9,93.6),(1.85,93.9),(1.0,94.4),(.4,94.9),(.3,95.1)],16,"kupfer")
    N.kugel(0,0,96.0,1.08,"gold",10); N.dreh([(.16,97),(.05,99.4),(0,99.5)],6,"gold")
    N.zurueck()
def frauenkirche(N):
    B=18.4; X1=88.
    for cy in(-12.9,12.9): frauenturm(N,6.8,cy)
    N.zuf=.35
    # Schiff mit Chorrund (Vieleck)
    E=[(X1,-B)]+[(X1+B*math.sin(math.pi*i/5)*1.06,-B*math.cos(math.pi*i/5)) for i in range(1,5)]+[(X1,B)]
    wand=[(1.2,-B)]+E+[(1.2,B)]
    def wandflaeche(a,b,z0,z1,m,aus=0):
        N.fl([(a[0],a[1],z0),(b[0],b[1],z0),(b[0],b[1],z1),(a[0],a[1],z1)],m)
    for a,b in zip(wand,wand[1:]): wandflaeche(a,b,0,31,"ziegel")
    def achse(o,r,h):
        N.auf(o,r,h,spitz(5.0,5.2,29.2),"nische",.06); N.auf(o,r,h,spitz(3.7,6.2,27.8),"kirchglas",.12)
        for m in(-.62,.62): N.auf(o,r,h,[(m-.13,6.2),(m+.13,6.2),(m+.13,25.2),(m-.13,25.2)],"steinb",.2)
        for z in(10.5,15,19.5,24): N.auf(o,r,h,[(-1.8,z),(1.8,z),(1.8,z+.2),(-1.8,z+.2)],"steinb",.18)
    def pfeiler(o,r,h):
        P=lambda a,b,z:(o[0]+r[0]*a+h[0]*b,o[1]+r[1]*a+h[1]*b,z)
        w=.95;t=1.5
        N.fl([P(-w,t,0),P(w,t,0),P(w,t,27.4),P(-w,t,27.4)],"ziegel");N.fl([P(w,t,0),P(w,0,0),P(w,0,29.6),P(w,t,27.4)],"ziegel");N.fl([P(-w,0,0),P(-w,t,0),P(-w,t,27.4),P(-w,0,29.6)],"ziegel");N.fl([P(-w,t,27.4),P(w,t,27.4),P(w,0,29.6),P(-w,0,29.6)],"ziegelh")
    n=9; L=(X1-14)/n
    for i in range(n):
        x=14+L*(i+.5)
        for sg in(-1,1): achse((x,sg*B),(1,0) if sg<0 else(-1,0),(0,sg))
    for i in range(n+1):
        x=14+L*i
        for sg in(-1,1): pfeiler((x,sg*B),(1,0) if sg<0 else(-1,0),(0,sg))
    for a,b in zip(E,E[1:]):
        mx,my=(a[0]+b[0])/2,(a[1]+b[1])/2; l=math.hypot(b[0]-a[0],b[1]-a[1]); r=((b[0]-a[0])/l,(b[1]-a[1])/l); h=(r[1],-r[0]); achse((mx,my),r,h)
    for i in range(1,5): c=(E[i][0]-X1,E[i][1]); l=math.hypot(*c); h=(c[0]/l,c[1]/l); pfeiler(E[i],(-h[1],h[0]),h)
    for z0,z1,d,m in((3.6,4.2,.35,"ziegelh"),(30.0,30.7,.5,"ziegel"),(30.7,31.3,.95,"ziegelh")):
        W=[(1.2,-B-d)]+[(p[0]+d*(p[0]-X1)/B if p[0]>X1 else p[0],p[1]*(1+d/B)) for p in E]+[(1.2,B+d)]
        for a,b in zip(W,W[1:]): wandflaeche(a,b,z0,z1,m)
        N.fl([(p[0],p[1],z1) for p in W],m)
    # Dach
    d=1.1;F=57.2;W=[(p[0]+d*(p[0]-X1)/B if p[0]>X1 else p[0],p[1]*(1+d/B)) for p in E]; g=(X1-1.5,0,F)
    for sg in(-1,1):
        y=sg*(B+d); P=[(2,y,31.2),(X1,y,31.2),g,(2,0,F)]; 
        if sg>0: P=P[::-1]
        N.fl(P,"dachrot",[(p[0],math.hypot(p[1],p[2])) for p in P])
    for a,b in zip(W,W[1:]): N.fl([(*a,31.2),(*b,31.2),g],"dachrot",[(a[1],0),(b[1],0),(0,33)])
    N.kasten(2,X1-1.5,-.28,.28,F-.25,F+.35,"dachfirst")
    N.fl([(1.6,-B+5,31),(1.6,B-5,31),(1.6,0,F+1.2)][::-1],"ziegel")
    for z in(34,39,44,49):
        hw=(F-z)/26*12
        for k in range(-3,4):
            if abs(k*2.3)<hw-1: N.auf((1.6,0),(0,-1),(-1,0),spitz(1.2,z,z+3.8,k*2.3),"nische",.05)
    N.auf((1.2,0),(0,-1),(-1,0),spitz(5.6,12,29),"kirchglas",.1); N.auf((1.2,0),(0,-1),(-1,0),spitz(6.4,0,10),"nische",.06); N.auf((1.2,0),(0,-1),(-1,0),spitz(4.6,0,8.4),"glas",.1)
    for rz,ab in((37.5,0),(45,.5)):       # kleine Dachgauben
        for i in range(8):
            x=14+(i+ab)*9.3
            for sg in(-1,1):
                y=sg*(B+1.1)*(F-rz)/26; N.fl([(x-.8,y+sg*.9,rz-.3),(x+.8,y+sg*.9,rz-.3),(x,y+sg*.9,rz+1.7)],"schall");N.fl([(x-.95,y+sg*1.1,rz-.4),(x,y+sg*1.1,rz+1.9),(x,y-sg*1.0,rz+1.9)],"dachfirst");N.fl([(x+.95,y+sg*1.1,rz-.4),(x,y+sg*1.1,rz+1.9),(x,y-sg*1.0,rz+1.9)],"dachfirst")
def zinne(N,x,y,z,r,h,m): N.dreh([(r,z),(r,z+h*.45),(r*1.25,z+h*.47),(r*1.0,z+h*.52),(r*.25,z+h*.93),(0,z+h)],8,m,x,y,glatt=False)
def rathaus(N):
    N.zuf=.5; s="steing"
    N.ring(4.7,0,52,s)
    for x in(-1,1):
        for y in(-1,1): N.dreh([(1.0,0),(1.0,52),(0,52)],8,s,x*4.6,y*4.6,glatt=False)
    for r,h in V4:
        o=(h[0]*4.7,h[1]*4.7)
        for m in(-2.2,0,2.2): N.auf(o,r,h,spitz(1.15,27,38.5,m),"glas",.06)
        for m in(-3.3,-1.1,1.1,3.3): N.auf(o,r,h,[(m-.16,8),(m+.16,8),(m+.16,41),(m-.16,41)],"steinh",.22)
        uhr(N,o,r,h,45.6,2.15)
        N.auf(o,r,h,[(-3,49.4),(3,49.4),(3,50.8),(-3,50.8)],"glas",.05)
    for z in(24,40.6,49,51.2): N.ring(5.15,z,z+.45,"steinh")
    N.ring(5.9,52,52.8,"steinh"); 
    for i in range(-5,6):
        for r,h in V4: N.kasten(*sorted((r[0]*i*1.08+h[0]*5.6-.14,r[0]*i*1.08+h[0]*5.6+.14)),*sorted((r[1]*i*1.08+h[1]*5.6-.14,r[1]*i*1.08+h[1]*5.6+.14)),52.8,54.0,"steinh")
    for r,h in V4: 
        a=(r[0]*-5.7+h[0]*5.6,r[1]*-5.7+h[1]*5.6);b=(r[0]*5.7+h[0]*5.6,r[1]*5.7+h[1]*5.6); N.kasten(min(a[0],b[0])-.15,max(a[0],b[0])+.15,min(a[1],b[1])-.15,max(a[1],b[1])+.15,54.0,54.3,"steinh")
    for x in(-1,1):
        for y in(-1,1): zinne(N,x*5.2,y*5.2,52.6,.85,11.5,s)
    N.eck(3.55,52.6,65.4,8,s)
    for o,r,h in seiten(8,3.55): N.auf(o,r,h,spitz(1.5,54.6,63.8),"schall",.05)
    for i in range(8):
        a=math.pi/8+i*math.pi/4; N.dreh([(.3,53),(.3,65.6),(0,65.6)],6,"steinh",3.85*math.cos(a),3.85*math.sin(a),glatt=False); zinne(N,4.05*math.cos(a),4.05*math.sin(a),64.8,.34,6.2,"steinh")
    N.eck(4.25,65.2,65.9,8,"steinh"); N.eck(2.7,65.9,69.8,8,s)
    for o,r,h in seiten(8,2.7): N.auf(o,r,h,spitz(.95,66.4,69.3),"schall",.05)
    N.eck(3.05,69.6,70.0,8,"steinh")
    N.dreh([(2.75,70),(2.0,73),(1.35,76.4),(.85,79.4),(.6,81)],8,"kupferd",glatt=False)
    for i in range(8):
        a=math.pi/8+i*math.pi/4; zinne(N,2.75*math.cos(a),2.75*math.sin(a),69.8,.2,3.4,"steinh")
    N.dreh([(.95,80.8),(.95,81.3),(.3,81.4),(.45,82.6),(.5,83.6),(.3,84.2),(.34,84.6),(.2,85.2),(0,85.4)],10,"gold")
def peter(N):
    N.zuf=.6; s="putzp"; hx,hy=6.6,5.2
    N.kasten(-hx,hx,-hy,hy,0,52,s)
    for x in(-1,1):
        for y in(-1,1): N.kasten(x*hx-.7,x*hx+.7,y*hy-.7,y*hy+.7,0,51,"steinh")
    for z in(18,33.5,50.6): N.kasten(-hx-.9,hx+.9,-hy-.9,hy+.9,z,z+.7,"steinh")
    for r,h in V4:
        d=hx if h[0] else hy; o=(h[0]*d,h[1]*d); w=hy if h[0] else hx
        for m in((-2.6,2.6) if w>6 else(-1.9,1.9)): N.auf(o,r,h,rund(1.7,36,42.2,m),"schall",.06)
        for m in((-2.6,2.6) if w>6 else(-1.9,1.9)): N.auf(o,r,h,rund(1.4,21,30,m),"glas",.06)
        uhr(N,o,r,h,46.6,2.35)
    N.kasten(-hx-1.7,hx+1.7,-hy-1.7,hy+1.7,51.6,52.4,"steinh")
    for a in range(15):
        x=-hx-1.5+a*(2*hx+3)/14
        for y in(-hy-1.5,hy+1.5): N.kasten(x-.06,x+.06,y-.06,y+.06,52.4,53.9,"eisen")
    for y in(-hy-1.5,hy+1.5): N.kasten(-hx-1.5,hx+1.5,y-.08,y+.08,53.8,54.0,"eisen"); N.kasten(-hx-1.5,hx+1.5,y-.05,y+.05,53.1,53.2,"eisen")
    for x in(-hx-1.5,hx+1.5): N.kasten(x-.08,x+.08,-hy-1.5,hy+1.5,53.8,54.0,"eisen")
    N.eck(4.5,52,64.6,8,s)
    for o,r,h in seiten(8,4.5): N.auf(o,r,h,rund(1.9,54.6,62.4),"schall",.06); 
    for i in range(8): a=math.pi/8+i*math.pi/4; N.dreh([(.42,52.4),(.42,64.6),(0,64.6)],8,"steinh",4.8*math.cos(a),4.8*math.sin(a),glatt=False)
    N.eck(5.3,64.4,65.5,8,"steinh")
    N.dreh([(5.4,65.5),(5.1,66.6),(4.3,68.2),(3.2,69.6),(2.75,71),(2.7,71.8)],8,"schiefer",glatt=False)
    N.eck(2.25,71.6,77.2,8,s)
    for o,r,h in seiten(8,2.25): N.auf(o,r,h,rund(1.05,72.4,76.4),"schall",.05)
    N.eck(2.9,77,77.8,8,"steinh")
    N.dreh([(2.9,77.8),(2.0,78.8),(1.55,80.2),(1.15,83.5),(.7,87),(.35,89.4),(.2,89.8)],8,"schiefer",glatt=False)
    N.kugel(0,0,90.2,.62,"gold",8); N.kasten(-.09,.09,-.09,.09,90.7,93,"gold"); N.kasten(-.6,.6,-.09,.09,91.7,91.95,"gold")
def theatiner(N):
    N.zuf=.4; s="gelb"
    N.kasten(-10.5,10.5,4,62,0,27,s); 
    for sg in(-1,1): N.fl([(sg*11,4,27),(sg*11,62,27),(0,62,37),(0,4,37)] if sg>0 else [(-11,62,27),(-11,4,27),(0,4,37),(0,62,37)],"dachgrau")
    N.kasten(-8,8,2,4,0,30,s); N.fl([(-8,2,30),(8,2,30),(0,2,37)],s)
    N.auf((0,2),(1,0),(0,-1),rund(3,14,24),"glas",.05); N.kasten(-8.6,8.6,1.6,4,29.6,30.4,"steinh")
    for m in(-5.2,5.2): N.auf((0,2),(1,0),(0,-1),rund(1.8,5,12,m),"glas",.05)
    for x in(-13.2,13.2):
        N.lage(x,5.5); N.ring(4.3,0,47,s)
        for z in(13,26,38.6,46.4): N.ring(4.85,z,z+.7,"steinh")
        for r,h in V4:
            o=(h[0]*4.3,h[1]*4.3); N.auf(o,r,h,rund(1.9,29.5,36.6),"schall",.05); N.auf(o,r,h,rund(1.7,40.4,45.4),"schall",.05); N.auf(o,r,h,rund(1.5,16,23),"glas",.05)
            for m in(-3.6,3.6): N.auf(o,r,h,[(m-.45,1),(m+.45,1),(m+.45,46.4),(m-.45,46.4)],"steinh",.2)
        N.eck(3.2,47,54.5,8,s)
        for o,r,h in seiten(8,3.2): N.auf(o,r,h,rund(1.2,48.6,53),"schall",.05)
        for i in range(4):                                   # Voluten
            a=math.pi/4+i*math.pi/2; N.dreh([(1.15,47),(1.25,48.2),(.7,50.5),(.5,53),(0,54)],10,"steinh",4.0*math.cos(a),4.0*math.sin(a))
        N.eck(3.7,54.4,55.2,8,"steinh")
        N.dreh([(3.6,55.2),(3.7,56.4),(3.2,58),(2.1,59.4),(1.3,60.2),(1.15,60.6)],24,"kupfer"); N.dreh([(1.1,60.6),(1.1,62.6),(1.45,62.8),(.7,63.8),(.2,65)],12,"kupfer"); N.kugel(0,0,65.4,.42,"gold",7); N.dreh([(.08,65.6),(0,67.6)],5,"gold")
        N.zurueck()
    N.lage(0,44); N.dreh([(9.6,27),(9.6,46.4),(10.3,46.6),(10.3,47.6),(9.5,47.7)],8,s,glatt=False)
    for o,r,h in seiten(8,8.87): N.auf(o,r,h,rund(2.6,36.5,44.6),"glas",.06); N.auf(o,r,h,[(-3.6,30),(-2.9,30),(-2.9,46),(-3.6,46)],"steinh",.15); N.auf(o,r,h,[(3.6,30),(2.9,30),(2.9,46),(3.6,46)][::-1],"steinh",.15)
    N.dreh([(9.5,47.6),(9.4,50),(8.7,53),(7.4,55.9),(5.6,58.3),(3.6,60),(2.4,60.7)],32,"kupfer"); N.eck(2.0,60.6,66,8,s)
    for o,r,h in seiten(8,2.0): N.auf(o,r,h,rund(.9,61.4,65.2),"schall",.05)
    N.dreh([(2.6,66),(2.5,66.6),(1.5,68),(.5,69.4),(.2,70)],16,"kupfer"); N.kugel(0,0,70.5,.55,"gold",8); N.dreh([(.09,71),(0,74)],5,"gold"); N.zurueck()
def olympiaturm(N):
    N.zuf=.5; b="beton"
    N.dreh([(8.6,0),(7.6,12),(6.7,40),(5.9,90),(5.25,140),(4.9,168),(4.9,173)],48,b)
    N.dreh([(4.9,171.5),(6.6,174),(9.6,177.6),(11.0,179.2),(11.2,180.0)],48,b)          # Kelch
    N.dreh([(11.2,180.0),(11.3,180.4)],48,"stahl"); N.dreh([(11.0,180.4),(11.35,183.0)],48,"korb"); N.dreh([(11.8,183.0),(11.8,184.2),(10.6,184.3)],48,"stahl")
    N.dreh([(12.4,184.9),(12.6,185.2),(12.6,185.6)],48,"stahl"); N.dreh([(12.3,185.6),(12.6,188.4)],48,"korb"); N.dreh([(13.1,188.4),(13.1,189.6),(12.2,189.7),(8.0,189.8)],48,"stahl"); N.dreh([(4.9,184),(9.5,184.3),(12.4,184.9)],48,b)
    for i in range(44): a=2*math.pi*i/44; N.kasten(12.7*math.cos(a)-.07,12.7*math.cos(a)+.07,12.7*math.sin(a)-.07,12.7*math.sin(a)+.07,189.6,192.0,"stahl")
    N.dreh([(12.75,191.8),(12.75,192.05)],48,"stahl"); N.dreh([(12.75,190.7),(12.75,190.8)],48,"stahl")
    N.dreh([(7.4,189.6),(7.4,193.4),(8.8,193.6),(8.8,194.4),(6.4,194.5)],40,"stahl"); N.dreh([(6.4,194.4),(6.4,197.6),(8.4,197.8),(8.4,198.4),(5.6,198.5)],40,b); N.dreh([(5.6,198.4),(5.4,202),(7.4,202.2),(7.4,202.8),(4.4,202.9)],40,b)
    for z,rr,n in((195.9,7.4,7),(200.4,6.8,6)):          # Richtfunk-Schüsseln
        for i in range(n):
            a=2*math.pi*(i+.3)/n; N.lage(rr*math.cos(a),rr*math.sin(a),z,a); r=1.35
            N.fl([(.6,r*math.cos(2*math.pi*k/18),r*math.sin(2*math.pi*k/18)) for k in range(18)],"schuessel"); 
            for k in range(18): u,w=2*math.pi*k/18,2*math.pi*(k+1)/18; N.fl([(.6,r*math.cos(u),r*math.sin(u)),(.6,r*math.cos(w),r*math.sin(w)),(-.1,.5*r*math.cos(w),.5*r*math.sin(w)),(-.1,.5*r*math.cos(u),.5*r*math.sin(u))],"schuessel")
            N.zurueck()
    N.dreh([(4.4,202.8),(3.7,206),(3.0,214),(2.55,228),(2.4,247),(2.9,247.2),(2.9,248),(1.5,248.1)],32,b)
    z=248.
    for i in range(7): N.dreh([(1.28-i*.09,z),(1.28-i*.09,z+5.7),(0,z+5.7)],12,("rotm","weissm")[i%2]); z+=5.7
    N.dreh([(.35,z),(.2,291),(0,291)],6,"stahl")
def zeltdach(N,masten,x0=-150,x1=150,y0=-46,y1=66,n=150,m=46):
    """Olympia-Zeltdach: Netzflächen hängen an Seilen von schrägen Masten, der Rand schwingt zwischen den Fußpunkten nach oben"""
    def h(x,y):
        z=0
        for mx,my,mz,s in masten: r=math.hypot(x-mx,(y-my)*1.3); z=(z**3.2+(mz*(.62*math.exp(-r/(s*.42))+.38*math.exp(-(r/(s*1.25))**2)))**3.2)**(1/3.2)
        return z
    X=[x0+(x1-x0)*i/n for i in range(n+1)];Y=[y0+(y1-y0)*j/m for j in range(m+1)]; H=[[h(x,y) for y in Y] for x in X]
    for i in range(n):
        for j in range(m):
            q=[H[i][j],H[i+1][j],H[i+1][j+1],H[i][j+1]]
            if min(q)<8.5+3.2*math.sin(X[i]*.085+1)+Y[j]*.03: continue
            N.fl([(X[i],Y[j],q[0]),(X[i+1],Y[j],q[1]),(X[i+1],Y[j+1],q[2]),(X[i],Y[j+1],q[3])],"acryl",[(X[i],Y[j])]*4,True)
    for mx,my,mz,s in masten:       # Mast steht hinter der Fläche, überragt sie; Seile zur Fläche
        tx,ty,tz=mx+3.5,my+16,mz*1.42
        for a,b_ in(((mx+6,my+22,0),(tx,ty,tz)),):
            for u in(-.7,.7): N.fl([(a[0]+u-.45,a[1],a[2]),(a[0]+u+.45,a[1],a[2]),(b_[0]+u*.2+.25,b_[1],b_[2]),(b_[0]+u*.2-.25,b_[1],b_[2])],"stahl")
        for dx,dy in((0,0),(-9,3),(9,3),(-20,6),(20,6)):
            z=h(mx+dx,my+dy); N.fl([(mx+dx-.13,my+dy,z),(mx+dx+.13,my+dy,z),(tx+.1,ty,tz),(tx-.1,ty,tz)],"stahl")
