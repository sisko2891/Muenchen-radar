# Stadt aus echten Häusern: Dachziegel und Blechbahnen in echter Größe, Verwitterung, echte Bäume; Theatinerkirche; Vorder- und Hintergrund getrennt
# python stadt.py <zeit> <punkte je CSS-Punkt> <breite> <nah|fern> <strahlen> <ziel> <höhe>
from grund import *
from pflanzen import baumnetze,laub,pflanze
def materialien(ortho):
    M={}; laub(M); im=bpy.data.images.load(os.path.abspath(ortho))
    b=Bau("putz2",.85); c=b.attr("col","Vector"); f=b.rausch(1.4,3); b.farbe(b.misch(b.ma("MULTIPLY",b.rampe(f,.45,.8),.25),c,b.mal(c,(.6,.58,.55)))); M["putz2"]=b.fertig(); M["gesims"]=M["putz2"]
    b=Bau("blech",.45,.35); c=b.attr("col","Vector"); f=b.rausch(1.1,3); b.farbe(b.misch(b.ma("MULTIPLY",b.rampe(f,.4,.8),.4),c,b.mal(c,(.6,.6,.6)))); M["blech"]=b.fertig(); M["rinne"]=M["blech"]
    b=Bau("dachu",.88); c=b.attr("col","Vector"); f=b.rausch(.8,5); g=b.rausch(4.,2); c=b.misch(b.ma("MULTIPLY",b.rampe(f,.4,.75),.45),c,b.mal(c,(.55,.52,.52))); b.farbe(b.misch(b.ma("MULTIPLY",b.rampe(g,.35,.7),.25),c,b.mal(c,(1.3,1.25,1.2)))); M["dachu"]=b.fertig()
    # Fenster: Rahmen und Sprossen aus UV, Glas dunkel spiegelnd, manche mit Vorhang, abends Licht
    b=Bau("glas",.08,0.,.6); u,v,_=b.xyz(b.n.new("ShaderNodeUVMap").outputs[0]); z=b.attr("zuf"); a=b.ma("ABSOLUTE",b.ma("SUBTRACT",u,.5)); ra=b.ma("MAXIMUM",b.ma("GREATER_THAN",a,.44),b.ma("MAXIMUM",b.ma("LESS_THAN",a,.045),b.ma("MAXIMUM",b.ma("LESS_THAN",v,.05),b.ma("MAXIMUM",b.ma("GREATER_THAN",v,.96),b.ma("LESS_THAN",b.ma("ABSOLUTE",b.ma("SUBTRACT",v,.70)),.026)))))
    vor=b.ma("GREATER_THAN",b.ma("FRACT",b.ma("MULTIPLY",z,17.31)),.62); seit=b.ma("GREATER_THAN",a,.24); hell=b.ma("MULTIPLY",vor,b.ma("ADD",.25,b.ma("MULTIPLY",seit,.75))); gl=b.misch(b.ma("MULTIPLY",hell,.55),(.018,.022,.028),(.42,.41,.37)); b.farbe(b.misch(ra,gl,b.attr("col","Vector"))); b.an(b.ma("ADD",.06,b.ma("MULTIPLY",ra,.6)),b.b.inputs["Roughness"])
    an=b.n.new("ShaderNodeValue"); st=b.n.new("ShaderNodeValue"); REGLER["fen"].append(an); REGLER["fs"].append(st); z2=b.ma("FRACT",b.ma("MULTIPLY",z,91.7)); z3=b.ma("FRACT",b.ma("MULTIPLY",z,37.1)); e=b.ma("MULTIPLY",b.ma("MULTIPLY",b.ma("LESS_THAN",z,an.outputs[0]),b.ma("SUBTRACT",1.,ra)),b.ma("ADD",.18,b.ma("MULTIPLY",b.ma("POWER",z2,2.),1.1))); e=b.ma("MULTIPLY",e,b.ma("ADD",.55,b.ma("MULTIPLY",b.rausch(1.7,2),.9))); b.an(b.misch(z3,tuple(lin("#ff9a48")),tuple(lin("#ffd6a0"))),b.b.inputs["Emission Color"]); b.an(b.ma("MULTIPLY",e,st.outputs[0]),b.b.inputs["Emission Strength"]); M["glas"]=b.fertig()
    b=Bau("boden",.95); f=b.rausch(.03,4); b.farbe(b.misch(f,(.10,.10,.095),(.17,.165,.155))); M["boden"]=b.fertig()
    for name in("dach","flach"):
        b=Bau(name,.84); roh=b.bild(im); att=b.attr("col","Vector"); geo=b.n.new("ShaderNodeNewGeometry"); P=geo.outputs["Position"]; NN=geo.outputs["True Normal"]; x,y,z=b.xyz(P); nx,ny,nz=b.xyz(NN)
        # Rot-Anteil der Dachfarbe: Ziegel (warm) oder Blech (kalt)
        sp=b.n.new("ShaderNodeSeparateColor"); b.l.new(roh,sp.inputs[0]); r,g,bl=sp.outputs[0],sp.outputs[1],sp.outputs[2]; warm=b.rampe(b.ma("DIVIDE",r,b.ma("ADD",g,.004)),1.22,1.50)
        c=b.mal(roh,att); c=b.misch(warm,b.mal(c,(.80,.80,.80)),b.mal(c,(.80,.68,.56)))
        if name=="dach":
            h=b.ma("SQRT",b.ma("ADD",b.ma("ADD",b.ma("MULTIPLY",nx,nx),b.ma("MULTIPLY",ny,ny)),1e-4)); tx,ty=b.ma("DIVIDE",ny,h),b.ma("DIVIDE",b.ma("MULTIPLY",nx,-1.),h); u=b.ma("ADD",b.ma("MULTIPLY",x,tx),b.ma("MULTIPLY",y,ty)); v=b.ma("DIVIDE",z,b.ma("MAXIMUM",h,.12))
            br=b.n.new("ShaderNodeTexBrick"); b.l.new(b.vek(u,v,0.),br.inputs["Vector"])
            for k,w in(("Scale",1.),("Brick Width",.30),("Row Height",.34),("Mortar Size",.035),("Mortar Smooth",.5)): br.inputs[k].default_value=w
            br.inputs["Color1"].default_value=(1.12,1.10,1.08,1); br.inputs["Color2"].default_value=(.66,.62,.60,1); br.inputs["Mortar"].default_value=(.40,.36,.35,1); zi=b.misch(.70,(1,1,1),br.outputs["Color"])
            q=b.ma("FRACT",b.ma("DIVIDE",u,.62)); falz=b.ma("LESS_THAN",b.ma("ABSOLUTE",b.ma("SUBTRACT",q,.5)),.07); bl2=b.misch(b.ma("MULTIPLY",falz,.38),(1,1,1),(.55,.56,.58)); lauf=b.rausch(1.,5,b.vek(b.ma("MULTIPLY",u,1.3),b.ma("MULTIPLY",v,.14),0.),.65)
            c=b.mal(c,b.misch(warm,bl2,zi)); c=b.misch(b.ma("MULTIPLY",b.rampe(lauf,.50,.78),.46),c,b.mal(c,(.52,.50,.50))); b.buckel(b.misch(warm,b.grau(falz),b.grau(br.outputs["Fac"])),.45,.05)
        f=b.rausch(2.1,4); g2=b.rausch(.16,5); c=b.misch(b.ma("MULTIPLY",b.rampe(f,.45,.75),.26),c,b.mal(c,(.60,.58,.58))); c=b.misch(b.ma("MULTIPLY",b.rampe(g2,.50,.78),.34),c,b.mal(c,(.58,.60,.58)))
        a=b.n.new("ShaderNodeAmbientOcclusion"); a.samples=6; a.inputs["Distance"].default_value=1.6; c=b.misch(b.ma("MULTIPLY",b.ma("SUBTRACT",1.,b.rampe(a.outputs["AO"],.35,.95)),.5),c,b.mal(c,(.42,.40,.40))); b.farbe(c); M[name]=b.fertig()
    # Kamine: gedeckte Farben, Rußkopf
    b=Bau("kamin",.92); c=b.attr("col","Vector"); h=b.n.new("ShaderNodeHueSaturation"); h.inputs["Saturation"].default_value=.55; h.inputs["Value"].default_value=.72; b.l.new(c,h.inputs["Color"]); f=b.rausch(1.8,4); b.farbe(b.misch(b.ma("MULTIPLY",b.rampe(f,.38,.72),.55),h.outputs[0],b.mal(h.outputs[0],(.42,.40,.38)))); M["kamin"]=b.fertig()
    b=Bau("wand",.9); c=b.attr("col","Vector"); f=b.rausch(.30,5); s=b.rausch(1.,4,b.skal(b.pos(),1.4,1.4,.10)); c=b.misch(b.ma("MULTIPLY",b.rampe(f,.42,.72),.30),c,b.mal(c,(.62,.58,.54))); c=b.misch(b.ma("MULTIPLY",b.rampe(s,.48,.78),.36),c,b.mal(c,(.58,.55,.51))); a=b.n.new("ShaderNodeAmbientOcclusion"); a.samples=6; a.inputs["Distance"].default_value=1.8; c=b.misch(b.ma("MULTIPLY",b.ma("SUBTRACT",1.,b.rampe(a.outputs["AO"],.35,.95)),.45),c,b.mal(c,(.5,.47,.45))); b.farbe(c); M["wand"]=b.fertig()
    return M
WEG=[(691268,5332740,16),(691230,5332402,32),(691266,5332231,45),(691630,5334066,64),(691711,5334154,12),(691904,5334502,8)]   # Häuser, die das Bild stören (große fensterlose Wände): Ost, Nord, Umkreis in m
def glaetten(w):
    ziel=zw(f"ortho_{w}2.jpg")
    if not os.path.exists(ziel):
        from PIL import Image; from scipy.ndimage import uniform_filter
        Image.MAX_IMAGE_PIXELS=None; a=np.asarray(Image.open(zw(f"ortho_{w}.jpg"))).astype(np.float32); l=a.mean(-1); m=uniform_filter(l,31); m=uniform_filter(np.minimum(l,m*1.12),31); f=np.clip(l,m*.62,m*1.16)/np.maximum(l,1); f=uniform_filter(f,3); mc=np.stack([uniform_filter(uniform_filter(a[...,k],31),15) for k in range(3)],-1); k=np.clip((l/np.maximum(m,1)-1.12)*4,0,1)[...,None]; b=a*f[...,None]*(1-k)+mc*k*(m/np.maximum(mc.mean(-1),1))[...,None]; Image.fromarray(np.clip(b,0,255).astype(np.uint8)).save(ziel,quality=93)
    return ziel
def zone(x,y): t=y-KY; q=(x-KX)/np.maximum(t,1)*4500; return (q>-1300)&(q<-132)
def theat(O):
    import kirchen,tuerme; from netz import Netz
    M2=kirchen.materialien(); N=Netz(); tuerme.theatiner(N); O["theat"]=kirchen.objekt(N,M2,"theat",(KX+TH[0],KY+TH[1],0),math.radians(28))
def ohne(d,orte):
    """Häuser an bestimmten Orten weglassen"""
    dv=np.array([np.sin(np.radians(206)),np.cos(np.radians(206))]); rv=np.array([dv[1],-dv[0]]); st=np.concatenate([[0],np.cumsum(d["g"])]); m=np.add.reduceat(d["v"][d["l"]],st[:-1])/d["g"][:,None]; aus=np.zeros(len(d["g"]),bool)
    for e,n,r in orte: q=np.array([e-692120.,n-5335150.]); aus|=np.hypot(m[:,0]-q@rv,m[:,1]-q@dv)<r
    aus|=np.hypot(m[:,0]-KX-TH[0],m[:,1]-KY-TH[1]-18)<58
    aus|=zone(m[:,0],m[:,1])&(m[:,1]-KY>2850)   # links hinten frei: dort steht der Olympiapark
    if not aus.any(): return d
    k=~aus; ll=np.repeat(k,d["g"]); e=dict(d); e["l"]=d["l"][ll]; e["uv"]=d["uv"][ll]
    for q in("g","m","z","c"): e[q]=d[q][k]
    print("weg",aus.sum(),"Flächen"); return e
KX,KY=-25.8,98.7   # Standort E 692100, N 5335050
TH=(-58.,2368.)   # Theatinerkirche: rechts/links der Bildmitte und Entfernung vom Standort (m)
def stadt(welche=("nah","mitte"),bw=None):
    neu(); O={}
    for w in welche:
        M=materialien(glaetten(w)); d=ohne(dict(np.load(zw(f"stadt_{w}.npz"))),WEG); O[w]=netzobjekt("stadt_"+w,d,M)
    bpy.ops.mesh.primitive_plane_add(size=1,location=(0,2150,-1.5)); o=bpy.context.object; o.scale=(9000,4300,1); o.data.materials.append(M["boden"]); b=np.load(zw("baeume.npz")); v=baumnetze(M); c=b["c"]; g=c@np.array([.21,.72,.07]); c=c*(np.clip(g,.030,.070)/np.maximum(g,1e-3))[:,None]*np.array([1.0,1.,.66]); P,h,r=b["p"],b["h"],b["r"]; ok=(P[:,1]>470)&((np.hypot(P[:,0]-KX-TH[0],P[:,1]-KY-TH[1]-15)>62)|(np.array(b['h'])<9))&~(zone(P[:,0],P[:,1])&(P[:,1]-KY>1450)&(82+(P[:,2]+h*.94-34)/(P[:,1]-KY)*4500>67.5))
    pflanze(v,P[ok]-np.array([0,0,.3]),h[ok]*.94,r[ok],c[ok]); theat(O); return M,O
if __name__=="__main__":
    # zeit K W teil(nah|fern|alles) proben ziel [hoehe] [mitte]
    t=time.time(); n,K,W,teil,SP,aus=sys.argv[1],float(sys.argv[2]),int(sys.argv[3]),sys.argv[4],int(sys.argv[5]),sys.argv[6]; H=int(sys.argv[7]) if len(sys.argv)>7 else 130; mi=float(sys.argv[8]) if len(sys.argv)>8 else 0.
    M,O=stadt(); print("Aufbau",round(time.time()-t,1),flush=True); licht(n,dict(d0=600.,L=[x*1.12 for x in ZEIT[n]["L"]]))
    import nacht
    if n in('nacht','abend','grau','morgen'): nacht.strassen(M,dict(nacht=1.3 if teil=='nah' else .6,abend=.10,grau=.03,morgen=.06)[n])
    if n=='nacht':
        nacht.theat(KX+TH[0],KY+TH[1],.8)
        if teil!='nah': nacht.stadtlichter(KX,KY)
        for q in REGLER["fen"]: q.outputs[0].default_value=.78
        for q in REGLER["fs"]: q.outputs[0].default_value=3.2
    kamera(W,H,82,4500,34,K,KX,KY,mi); c=bpy.context.scene.camera.data
    SCHNITT=1450.
    if teil=="nah": c.clip_end=SCHNITT
    if teil=="fern": c.clip_start=SCHNITT
    rendere(aus,SP)
