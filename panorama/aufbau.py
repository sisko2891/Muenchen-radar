# Aufbau der Stadt: Dächer vorn, ferne Stadt mit Theatinerkirche, Kirchen rechts, Olympiaturm mit Zeltdach, Flutlicht; Lage der Turmuhren
from szene import *
S_NAH=1.95; S_KIR=2.75; HOCH=46.; S_OLY=.77
def frei_nah(x,y): return False
def bau(teile):
    neu(); M=materialien(); O={}; t=time.time()
    if "nah" in teile:
        N=Netz(); z=haeuser.stadt(N,-640,640,-760,-70,lambda x,y:False,seed=11,rot=.30); O["nah"]=objekt(N,M,"nah"); print("nah",z,len(N.f),round(time.time()-t,1))
    if "fern" in teile:
        # Theatiner frei stellen: davor keine Häuser
        def fr(x,y): return abs(x-THX)<34 and -10<y-THY<70
        N=Netz(); z=haeuser.stadt(N,-1300,1300,90,3600,fr,seed=5,rot=-.22); O["fern"]=objekt(N,M,"fern"); print("fern",z,len(N.f),round(time.time()-t,1))
        N=Netz(); bauten.theatiner(N); O["theat"]=objekt(N,M,"theat",(THX,THY,0),math.radians(24),1.12)
    if "kir" in teile:
        U={}; q=len(bauten.UHREN); N=Netz(); bauten.frauenkirche(N); U["frauen"]=(q,len(bauten.UHREN)); O["frauen"]=objekt(N,M,"frauen",(0,0,0),math.radians(180-43))
        q=len(bauten.UHREN); N=Netz(); bauten.rathaus(N); U["rat"]=(q,len(bauten.UHREN)); O["rat"]=objekt(N,M,"rat",(-76,130,0),math.radians(24),1.1)
        q=len(bauten.UHREN); N=Netz(); bauten.peter(N); U["peter"]=(q,len(bauten.UHREN)); O["_uhren"]=U; O["peter"]=objekt(N,M,"peter",(-101,260,0),math.radians(-20),1.12)
    if "oly" in teile:
        k=S_OLY/S_NAH; N=Netz(); bauten.olympiaturm(N); O["oly"]=objekt(N,M,"oly",(0,0,0))
        N=Netz(); bauten.zeltdach(N,[(-52,6,30,30),(-8,0,47,30),(44,14,56,33),(98,4,40,30),(140,16,27,26)],x0=-100,x1=182); O["zelt"]=objekt(N,M,"zelt",(118,-60,0),math.radians(-8))
        import random; R=random.Random(4); N=Netz(); hg=lambda x,y:34*math.exp(-((x+88)/62)**2-((y+190)/130)**2)+5*math.exp(-((x-250)/90)**2)
        for i in range(-60,100):
            for j in range(-8,3): 
                x,y=i*6.,-190+j*12.; N.fl([(x,y,hg(x,y)),(x+6,y,hg(x+6,y)),(x+6,y+12,hg(x+6,y+12)),(x,y+12,hg(x,y+12))],"baum",None,True)
        for i in range(1500):
            x=R.uniform(-330,560);y=R.uniform(-285,-125); g=hg(x,y); r=R.uniform(2.6,5.2)*(1.15 if x<-20 else .9); N.zuf=R.random(); e=R.uniform(1.0,1.5); w=R.uniform(0,6)
            N.dreh([(0,g),(r*.72,g+r*.5*e),(r*1.02,g+r*1.05*e),(r*.86,g+r*1.55*e),(r*.45,g+r*1.95*e),(0,g+r*2.15*e)],9,"baum",x,y,w)
        O["baeume"]=objekt(N,M,"baeume")
    if "kir" in teile:
        # Anstrahlung wie abends in der Altstadt: warm, von unten, nur auf die Türme
        flut("f1",(-70,-84,2),(-12,-4,58),8.5e5,"#ffc792",36); flut("f2",(70,-66,2),(4,10,58),8.5e5,"#ffc792",36); flut("f3",(-46,-96,3),(-10,0,80),6.5e5,"#ffdcb4",22); flut("f5",(52,-84,3),(5,13,80),7.5e5,"#ffdcb4",22)
        flut("f4",(-100,-70,2),(-50,-4,34),4.2e5,"#ffb877",64)
        flut("r1",(-95,60,24),(-76,130,68),1.1e5,"#ffcf98",40); flut("p1",(-135,190,24),(-101,260,66),1.3e5,"#ffd8a8",40); flut("p2",(-70,180,24),(-101,260,72),0.7e5,"#ffd8a8",36)
    if "fern" in teile:
        flut("t1",(THX-40,THY-75,2),(THX,THY+10,48),1.7e5,"#ffcb86",48); flut("t2",(THX+50,THY-60,2),(THX+5,THY+15,48),1.0e5,"#ffcb86",44)
    if "oly" in teile:
        flut("o1",(-80,-150,6),(0,0,140),1.5e6,"#d9e2ff",52); flut("o2",(70,-150,60),(0,0,200),0.9e6,"#ffe6c8",40)
    N=Netz(); N.fl([(-9000,-3000,0),(9000,-3000,0),(9000,60000,0),(-9000,60000,0)],"boden"); O["boden"]=objekt(N,M,"boden")
    return M,O
THX,THY=62.,330.
def uhren(O):
    """Lage der Turmuhren im Bild der Kirchen-Ebene (CSS-Punkte vom linken/unteren Rand): Mitte, Breiten- und Höhenmaß je Meter"""
    out=[]
    for name,(a,e) in O["_uhren"].items():
        o=O[name]; c,s=math.cos(o.rotation_euler[2]),math.sin(o.rotation_euler[2]); k=o.scale[0]
        for (p,r,rad) in bauten.UHREN[a:e]:
            x=(p[0]*c-p[1]*s)*k+o.location[0]; y=(p[0]*s+p[1]*c)*k+o.location[1]; z=p[2]*k+o.location[2]; rx=r[0]*c-r[1]*s; f=S_KIR*D0/(y+D0)
            out.append((name,round(200+x*f-KIR_MITTE*S_KIR,2),round(82+(z-HOCH)*f,2),round(rx*f*k*rad,3),round(f*k*rad,3)))
    return out
KIR_MITTE=-50
def nur(O,*namen):
    for k,o in O.items():
        if k[0]!='_': o.visible_camera=k in namen
