# Wohnhäuser der Altstadt: Satteldächer, Gauben, Kamine, Häuserblöcke mit Innenhof (Zufall mit festem Startwert)
import math, random
from netz import *
def haus(N,w,t,hw,steil,R,fr=3.35,firstquer=False):
    """Haus mit Satteldach: Breite w (Straße, x), Tiefe t (y 0…t), Traufe hw; UV der Wände in Fensterachsen × Stockwerken"""
    N.zuf=R.random(); st=max(2,round((hw-1)/fr)); ax=max(1,round(w/2.75)); at=max(1,round(t/3.6)); u0=R.randrange(1,900)*40; H=math.tan(steil)*(w if firstquer else t)/2
    def wand(a,b,n): N.fl([(*a,0),(*b,0),(*b,hw),(*a,hw)],"wand",[(u0,0),(u0+n,0),(u0+n,st),(u0,st)])
    wand((0,0),(w,0),ax);wand((w,0),(w,t),at);wand((w,t),(0,t),ax);wand((0,t),(0,0),at)
    ue=.55; z=hw
    if firstquer:
        N.fl([(0,0,hw),(w,0,hw),(w/2,0,hw+H)],"wand",[(u0,st+.02),(u0+ax,st+.02),(u0+ax/2,st+H/fr)]);N.fl([(w,t,hw),(0,t,hw),(w/2,t,hw+H)],"wand",[(u0,st+.02),(u0+ax,st+.02),(u0+ax/2,st+H/fr)])
        e=ue*math.tan(steil); F=(w/2,-.35,hw+H),(w/2,t+.35,hw+H)
        N.fl([(-ue,t+.35,z-e),(-ue,-.35,z-e),F[0],F[1]],"dach",[(0,0),(t,0),(t,9),(0,9)]);N.fl([(w+ue,-.35,z-e),(w+ue,t+.35,z-e),F[1],F[0]],"dach",[(0,0),(t,0),(t,9),(0,9)])
    else:
        N.fl([(0,t,hw),(0,0,hw),(0,t/2,hw+H)],"wandz",[(u0,0),(u0+at,0),(u0+at/2,H/fr)]);N.fl([(w,0,hw),(w,t,hw),(w,t/2,hw+H)],"wandz",[(u0,0),(u0+at,0),(u0+at/2,H/fr)])
        e=ue*math.tan(steil); F=(-.05,t/2,hw+H),(w+.05,t/2,hw+H)
        N.fl([(-.05,-ue,z-e),(w+.05,-ue,z-e),F[1],F[0]],"dach",[(0,0),(w,0),(w,9),(0,9)]);N.fl([(w+.05,t+ue,z-e),(-.05,t+ue,z-e),F[0],F[1]],"dach",[(0,0),(w,0),(w,9),(0,9)])
        # Gauben
        n=R.choice([0,2,2,3,3,4]); n=min(n,int(w/3))
        for i in range(n):
            x=w*(i+.5)/n; b=.75; zg=hw+H*.22; hg=1.75; y=t/2*.22; y2=y+hg/math.tan(steil)
            if R.random()<.5:
                N.fl([(x-b,y,zg),(x+b,y,zg),(x+b,y,zg+hg),(x-b,y,zg+hg)],"gaube",[(u0+i,.0),(u0+i+1,0),(u0+i+1,1),(u0+i,1)]); N.fl([(x-b-.15,y-.25,zg+hg),(x+b+.15,y-.25,zg+hg),(x+b+.15,y2+.6,zg+hg+.55),(x-b-.15,y2+.6,zg+hg+.55)],"dach")
                N.fl([(x-b,y2,zg+hg),(x-b,y,zg),(x-b,y,zg+hg)],"dach");N.fl([(x+b,y,zg),(x+b,y2,zg+hg),(x+b,y,zg+hg)],"dach")
            else:
                N.fl([(x-b,y,zg),(x+b,y,zg),(x+b,y,zg+hg*.7),(x,y,zg+hg*1.25),(x-b,y,zg+hg*.7)],"gaube",[(u0+i,.0),(u0+i+1,0),(u0+i+1,.7),(u0+i+.5,1.2),(u0+i,.7)])
                f=(x,y2+.9,zg+hg*1.3);g=(x,y-.2,zg+hg*1.3); N.fl([(x-b-.15,y-.2,zg+hg*.62),g,f,(x-b-.15,y2,zg+hg*.62)],"dach");N.fl([g,(x+b+.15,y-.2,zg+hg*.62),(x+b+.15,y2,zg+hg*.62),f],"dach")
    for _ in range(R.choice([1,1,2,3])):       # Kamine
        if firstquer: x=w/2+R.uniform(-.25,.25)*w;y=R.uniform(.2,.8)*t; zz=hw+H*(1-abs(x-w/2)/(w/2))
        else: x=R.uniform(.08,.92)*w;y=t/2+R.uniform(-.2,.2)*t; zz=hw+H*(1-abs(y-t/2)/(t/2))
        a,b=R.uniform(.3,.45),R.uniform(.35,.8); N.kasten(x-a,x+a,y-b,y+b,zz-1,zz+R.uniform(1.1,2.1),"kamin")
def stadt(N,x0,x1,y0,y1,frei,seed=7,rot=.33):
    """Häuserblöcke mit Innenhof; frei(x,y) → True: hier kein Haus"""
    R=random.Random(seed); c,s=math.cos(rot),math.sin(rot); L=max(abs(x0),abs(x1),abs(y0),abs(y1))*1.5; by=-L; zahl=0
    while by<L:
        bt=R.uniform(44,62); bx=-L+R.uniform(0,30)
        while bx<L:
            bb=R.uniform(55,95); gx,gy=bx+bb/2,by+bt/2; X=gx*c-gy*s;Y=gx*s+gy*c
            if x0-40<X<x1+40 and y0-40<Y<y1+40:
                d=R.uniform(-.05,.05); hb=R.gauss(16.8,1.6)
                for (ox,oy,r,l) in ((-bb/2,-bt/2,0,bb),(bb/2,-bt/2,math.pi/2,bt),(bb/2,bt/2,math.pi,bb),(-bb/2,bt/2,-math.pi/2,bt)):
                    q=0
                    while q<l-6:
                        w=min(R.uniform(10,17.5),l-q); 
                        if l-q-w<7: w=l-q
                        lx,ly=ox+q*math.cos(r),oy+q*math.sin(r); px=gx+lx*math.cos(d)-ly*math.sin(d);py=gy+lx*math.sin(d)+ly*math.cos(d); wx,wy=px*c-py*s,px*s+py*c
                        if x0<wx<x1 and y0<wy<y1 and not frei(wx,wy):
                            N.lage(wx,wy,0,r+d+rot); haus(N,w-.04,R.uniform(11,13.5),max(9.5,hb+R.gauss(0,1.5)),math.radians(R.uniform(43,52)),R,firstquer=R.random()<.07 and w<13); N.zurueck(); zahl+=1
                        q+=w
            bx+=bb+R.uniform(11,17)
        by+=bt+R.uniform(11,17)
    return zahl
