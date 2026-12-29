# Baukasten der Szene (Blender als Python-Paket): Licht und Dunst je Tageszeit, Materialien, Kamera, Rechnen
import bpy, sys, math, random, time, os
import numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from netz import *; import bauten, haeuser
from farbe import lin
D0=3500.
# ---------- je Tageszeit: Sonne (Winkel in Bildkoordinaten: 0=von rechts, 90=von hinten, 180=links, 270=von vorn), Himmelslicht, Dunst, Fenster
Z={
 "tag":   dict(w=204,h=36,sonne=("#fff0dc",2.9),himmel=("#7ea3d6",.60),dunst="#547aa4",L=4300,boden=.34,fen=.0,fs=0.,flut=0.),
 "morgen":dict(w=192,h=12,sonne=("#ffbd90",3.0),himmel=("#7f8fc0",.42),dunst="#737b99",L=3700,boden=.38,fen=.20,fs=1.7,flut=0.),
 "abend": dict(w=-14,h=8,sonne=("#ffa273",2.2),himmel=("#626ca3",.34),dunst="#565070",L=3900,boden=.36,fen=.42,fs=2.8,flut=.4),
 "grau":  dict(w=250,h=60,sonne=("#dfe6ee",.35),himmel=("#a9b6c4",.62),dunst="#5d6a78",L=2100,boden=.52,fen=.16,fs=1.5,flut=0.),
 "nacht": dict(w=150,h=45,sonne=("#9fb6e8",.05),himmel=("#3c5588",.12),dunst="#1a2642",L=4000,boden=.30,fen=.44,fs=2.8,flut=1.),
}
def neu():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def gruppe_dunst():
    g=bpy.data.node_groups.new("Dunst","ShaderNodeTree"); I=g.interface
    I.new_socket("Shader",in_out="INPUT",socket_type="NodeSocketShader"); I.new_socket("Shader",in_out="OUTPUT",socket_type="NodeSocketShader")
    n=g.nodes;l=g.links; e=n.new("NodeGroupInput");a=n.new("NodeGroupOutput"); cam=n.new("ShaderNodeCameraData");geo=n.new("ShaderNodeNewGeometry"); sep=n.new("ShaderNodeSeparateXYZ"); l.new(geo.outputs["Position"],sep.inputs[0])
    def ma(op,x,y=None,c=False):
        m=n.new("ShaderNodeMath"); m.operation=op; m.use_clamp=c
        for i,q in enumerate((x,y)):
            if q is None: continue
            if isinstance(q,(int,float)): m.inputs[i].default_value=q
            else: l.new(q,m.inputs[i])
        return m.outputs[0]
    def wert(name,v): w=n.new("ShaderNodeValue"); w.name=name; w.outputs[0].default_value=v; return w.outputs[0]
    dd=ma("MAXIMUM",ma("SUBTRACT",cam.outputs["View Distance"],wert("d0",2900.)),0.)
    hoehe=ma("ADD",ma("MULTIPLY",ma("EXPONENT",ma("MULTIPLY",ma("MAXIMUM",sep.outputs[2],0.),-1/38.)),.75),.45)
    T=ma("EXPONENT",ma("MULTIPLY",ma("MULTIPLY",ma("DIVIDE",dd,wert("L",5000.)),hoehe),-1.))
    boden=ma("MULTIPLY",ma("EXPONENT",ma("MULTIPLY",ma("MAXIMUM",sep.outputs[2],0.),-1/16.)),wert("boden",.35))
    f=ma("SUBTRACT",1.,ma("MULTIPLY",T,ma("SUBTRACT",1.,boden)),True)
    em=n.new("ShaderNodeEmission"); em.name="farbe"; mx=n.new("ShaderNodeMixShader"); l.new(f,mx.inputs[0]);l.new(e.outputs[0],mx.inputs[1]);l.new(em.outputs[0],mx.inputs[2]);l.new(mx.outputs[0],a.inputs[0]); return g
FEN=[]   # Fenster-Regler (Anteil hell, Stärke) – je Tageszeit gesetzt
def mat(name,farbe=None,rauh=.85,metall=0,bau=None):
    m=bpy.data.materials.new(name); m.use_nodes=True; n=m.node_tree.nodes;l=m.node_tree.links; b=n["Principled BSDF"]; b.inputs["Roughness"].default_value=rauh; b.inputs["Metallic"].default_value=metall
    b.inputs["Specular IOR Level"].default_value=.25
    if farbe is not None: b.inputs["Base Color"].default_value=(*farbe,1)
    if bau: bau(n,l,b)
    d=n.new("ShaderNodeGroup"); d.node_tree=bpy.data.node_groups["Dunst"]; o=n["Material Output"]; l.new(b.outputs[0],d.inputs[0]); l.new(d.outputs[0],o.inputs[0]); return m
def rechne(n,l):
    def ma(op,x,y=None,z=None,c=False):
        m=n.new("ShaderNodeMath"); m.operation=op; m.use_clamp=c
        for i,q in enumerate((x,y,z)):
            if q is None: continue
            if isinstance(q,(int,float)): m.inputs[i].default_value=q
            else: l.new(q,m.inputs[i])
        return m.outputs[0]
    return ma
def rauschen(n,l,sk,tiefe=3,koord=None):
    t=n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value=sk; t.inputs["Detail"].default_value=tiefe
    if koord is None: g=n.new("ShaderNodeNewGeometry"); koord=g.outputs["Position"]
    l.new(koord,t.inputs["Vector"]); return t.outputs[0]
def mische(n,l,f,a,b):
    m=n.new("ShaderNodeMix"); m.data_type="RGBA"
    A=[s for s in m.inputs if s.type=="RGBA"]
    F=m.inputs[0]
    if isinstance(f,(int,float)): F.default_value=f
    else: l.new(f,F)
    for s,q in zip(A,(a,b)):
        if isinstance(q,tuple): s.default_value=(*q,1) if len(q)==3 else q
        else: l.new(q,s)
    return [o for o in m.outputs if o.type=="RGBA"][0]
def streu(hexe,hexd,sk=.35,sk2=2.2):
    def bau(n,l,b):
        ma=rechne(n,l); f=ma("ADD",ma("MULTIPLY",rauschen(n,l,sk),.6),ma("MULTIPLY",rauschen(n,l,sk2),.4)); f=ma("MULTIPLY",ma("SUBTRACT",f,.3),2.2,c=True)
        l.new(mische(n,l,f,tuple(lin(hexd)),tuple(lin(hexe))),b.inputs["Base Color"])
    return bau
def fensterwand(gaube=False,giebel=False):
    TONE=["#d8cdb4","#cfbfa0","#c9a876","#d9d5cb","#bfae95","#c8a48c","#b9bcae","#d3b98c","#a99a86","#cdbcae"]
    def bau(n,l,b):
        ma=rechne(n,l); at=n.new("ShaderNodeAttribute"); at.attribute_name="zuf"; z=at.outputs["Fac"]
        ram=n.new("ShaderNodeValToRGB"); ram.color_ramp.interpolation="CONSTANT"; E=ram.color_ramp.elements
        for i,h in enumerate(TONE):
            e=E[0] if i==0 else (E[1] if i==1 else E.new(i/len(TONE))); e.position=i/len(TONE); e.color=(*[c*.8 for c in lin(h)],1)
        l.new(z,ram.inputs[0]); uv=n.new("ShaderNodeUVMap"); s=n.new("ShaderNodeSeparateXYZ"); l.new(uv.outputs[0],s.inputs[0]); u,v=s.outputs[0],s.outputs[1]
        fu=ma("ABSOLUTE",ma("SUBTRACT",ma("FRACT",u),.5)); fv=ma("FRACT",v)
        def feld(bu,v0,v1): return ma("MULTIPLY",ma("LESS_THAN",fu,bu),ma("MULTIPLY",ma("GREATER_THAN",fv,v0),ma("LESS_THAN",fv,v1)))
        W=(.36,.12,.86) if gaube else (.215,.27,.80); w=feld(*W); r=feld(W[0]+.06,W[1]-.05,W[2]+.06)
        if giebel: w=ma("MULTIPLY",w,ma("LESS_THAN",v,1.)); r=ma("MULTIPLY",r,ma("LESS_THAN",v,1.))
        put=mische(n,l,ma("MULTIPLY",rauschen(n,l,.5),.35),ram.outputs[0],(.10,.09,.08)); put=mische(n,l,ma("MULTIPLY",r,.45),put,(.62,.59,.53)) if not gaube else mische(n,l,1.,put,(.30,.28,.25))
        l.new(mische(n,l,w,put,(.018,.024,.034)),b.inputs["Base Color"])
        ro=ma("SUBTRACT",.9,ma("MULTIPLY",w,.72)); l.new(ro,b.inputs["Roughness"])
        k=n.new("ShaderNodeCombineXYZ"); l.new(ma("FLOOR",u),k.inputs[0]);l.new(ma("FLOOR",v),k.inputs[1]);l.new(z,k.inputs[2]); wn=n.new("ShaderNodeTexWhiteNoise"); l.new(k.outputs[0],wn.inputs["Vector"]); zz=n.new("ShaderNodeSeparateColor"); l.new(wn.outputs["Color"],zz.inputs[0])
        ant=n.new("ShaderNodeValue"); st=n.new("ShaderNodeValue"); FEN.append((ant,st))
        an=ma("MULTIPLY",ma("LESS_THAN",wn.outputs["Value"],ant.outputs[0]),w); hell=ma("ADD",.25,ma("MULTIPLY",ma("POWER",zz.outputs[0],2.),1.5))
        l.new(mische(n,l,zz.outputs[1],tuple(lin("#ff9d45")),tuple(lin("#ffd39a"))),b.inputs["Emission Color"]); l.new(ma("MULTIPLY",ma("MULTIPLY",an,hell),st.outputs[0]),b.inputs["Emission Strength"])
    return bau
def dachbau(n,l,b):
    TONE=["#7b4e40","#6d463b","#85584a","#62463e","#554641","#7a5447","#4d4a4b","#8a6150","#694c42"]
    ma=rechne(n,l); at=n.new("ShaderNodeAttribute"); at.attribute_name="zuf"; q=ma("FRACT",ma("MULTIPLY",at.outputs["Fac"],7.31)); ram=n.new("ShaderNodeValToRGB"); E=ram.color_ramp.elements; ram.color_ramp.interpolation="CONSTANT"
    for i,h in enumerate(TONE): e=E[0] if i==0 else (E[1] if i==1 else E.new(i/len(TONE))); e.position=i/len(TONE); e.color=(*lin(h),1)
    l.new(q,ram.inputs[0]); f=ma("MULTIPLY",ma("SUBTRACT",rauschen(n,l,.7,4),.3),1.5,c=True); l.new(mische(n,l,ma("MULTIPLY",f,.55),ram.outputs[0],(.05,.035,.03)),b.inputs["Base Color"])
def leucht(hexf,anteil,farbe,staerke):   # Glas mit Innenlicht (Kirchen, Turmkorb)
    def bau(n,l,b):
        b.inputs["Base Color"].default_value=(*lin(hexf),1); b.inputs["Emission Color"].default_value=(*lin(farbe),1); v=n.new("ShaderNodeValue"); v.name="leucht"; v["s"]=staerke; l.new(v.outputs[0],b.inputs["Emission Strength"]); LEU.append(v)
    return bau
LEU=[]
def ziegeldach(n,l,b):
    ma=rechne(n,l); g=n.new("ShaderNodeNewGeometry"); s=n.new("ShaderNodeSeparateXYZ"); l.new(g.outputs["Position"],s.inputs[0])
    reihe=ma("ABSOLUTE",ma("SUBTRACT",ma("FRACT",ma("MULTIPLY",s.outputs[2],.72)),.5)); f=ma("ADD",ma("MULTIPLY",rauschen(n,l,.16,5),.75),ma("MULTIPLY",rauschen(n,l,1.8,2),.35)); f=ma("MULTIPLY",ma("SUBTRACT",f,.36),2.4,c=True)
    c=mische(n,l,f,tuple(lin("#6a4236")),tuple(lin("#8d5644"))); l.new(mische(n,l,ma("MULTIPLY",reihe,.5),c,tuple(lin("#4c3029"))),b.inputs["Base Color"])
def materialien():
    gruppe_dunst(); M={}
    M["ziegel"]=mat("ziegel",bau=streu("#96604c","#744838")); M["ziegelh"]=mat("ziegelh",bau=streu("#b08a74","#8c6351")); M["ziegeld"]=mat("ziegeld",bau=streu("#6f4538","#54352c")); M["nische"]=mat("nische",bau=streu("#855644","#653f33"))
    M["dachrot"]=mat("dachrot",bau=ziegeldach); M["dachfirst"]=mat("dachfirst",tuple(lin("#7c4c3c")))
    M["kupfer"]=mat("kupfer",rauh=.6,bau=streu("#9bb7a7","#6b8c7e",.5,1.4)); M["kupferh"]=mat("kupferh",tuple(lin("#86a396")),.6); M["kupferd"]=mat("kupferd",tuple(lin("#5f7f72")),.7)
    M["gold"]=mat("gold",tuple(lin("#e0b050")),.3,1.); M["uhr"]=mat("uhr",rauh=.5,bau=leucht("#1b2a3c",1,"#ffe2ad",.35)); M["glas"]=mat("glas",rauh=.2,bau=leucht("#141a22",1,"#ffb566",.55)); M["kirchglas"]=mat("kirchglas",rauh=.25,bau=leucht("#1c232c",1,"#ffb163",1.1))
    M["schall"]=mat("schall",tuple(lin("#231d1b")),.95); M["steinb"]=mat("steinb",tuple(lin("#a98a72"))); M["steinh"]=mat("steinh",bau=streu("#d9d0bd","#b3a791")); M["steing"]=mat("steing",bau=streu("#b3a690","#857b6a")); M["putzp"]=mat("putzp",bau=streu("#d8ccb2","#b5a68a"))
    M["gelb"]=mat("gelb",bau=streu("#d9b878","#b8965a")); M["schiefer"]=mat("schiefer",tuple(lin("#4a5358")),.6); M["dachgrau"]=mat("dachgrau",bau=streu("#6d5a52","#4b403d")); M["eisen"]=mat("eisen",tuple(lin("#2c3036")),.6)
    M["wand"]=mat("wand",bau=fensterwand()); M["wandz"]=mat("wandz",bau=fensterwand(giebel=True)); M["gaube"]=mat("gaube",bau=fensterwand(gaube=True)); M["dach"]=mat("dach",bau=dachbau); M["kamin"]=mat("kamin",tuple(lin("#8c7464")))
    M["beton"]=mat("beton",bau=streu("#b9b8b2","#98978f",.12,.8)); M["stahl"]=mat("stahl",tuple(lin("#8b929a")),.45,.3); M["korb"]=mat("korb",rauh=.18,bau=leucht("#1a2430",1,"#ffc885",1.9)); M["schuessel"]=mat("schuessel",tuple(lin("#c9ccd0")),.6); M["rotm"]=mat("rotm",tuple(lin("#b8433a"))); M["weissm"]=mat("weissm",tuple(lin("#d8d8d6")))
    M["boden"]=mat("boden",bau=leucht("#3a3d3f",1,"#ff9c4a",.34)); M["baum"]=mat("baum",bau=streu("#4a5a46","#2c3a30",.6,2.)); 
    M["acryl"]=mat("acryl",rauh=.3,bau=streu("#8696a3","#64727f",.08,.5)); return M
def objekt(N,M,name,ort=(0,0,0),rot=0,sk=1):
    me=bpy.data.meshes.new(name); me.from_pydata(N.v,[],N.f); nam=list(dict.fromkeys(N.m)); ix={m:i for i,m in enumerate(nam)}
    for m in nam: me.materials.append(M[m])
    me.polygons.foreach_set("material_index",[ix[m] for m in N.m]); me.polygons.foreach_set("use_smooth",N.w)
    uv=me.uv_layers.new(name="UVMap"); uv.data.foreach_set("uv",np.array(N.uv,np.float32).ravel()); a=me.attributes.new("zuf","FLOAT","FACE"); a.data.foreach_set("value",np.array(N.z,np.float32))
    if any(N.w):
        import bmesh; bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm,verts=[v for f in bm.faces if f.smooth for v in f.verts],dist=.002); bm.to_mesh(me); bm.free()
    me.update(); o=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(o); o.location=ort; o.rotation_euler[2]=rot; o.scale=(sk,)*3; return o
def kamera(W,H,unten,s,hoch,mitte=0.,skala=2):
    """s = CSS-Punkte je Meter in Entfernung D0; unten = Horizont über Bildunterkante (CSS-Punkte); mitte = Weltmeter (D0) in Bildmitte"""
    sc=bpy.context.scene; c=sc.camera
    if not c: cd=bpy.data.cameras.new("k"); c=bpy.data.objects.new("k",cd); sc.collection.objects.link(c); sc.camera=c
    f=s*D0; c.data.sensor_fit="HORIZONTAL"; c.data.sensor_width=36; c.data.lens=f*36/W; c.data.clip_start=100; c.data.clip_end=60000; c.data.shift_y=(H/2-unten)/W; c.data.shift_x=mitte*s/W
    c.location=(0,-D0,hoch); c.rotation_euler=(math.pi/2,0,0); r=sc.render; r.resolution_x=int(W*skala); r.resolution_y=int(H*skala); r.resolution_percentage=100
def licht(name,extra=None):
    z=dict(Z[name]); z.update(extra or {}); sc=bpy.context.scene; w=sc.world or bpy.data.worlds.new("w"); sc.world=w; w.use_nodes=True; n=w.node_tree.nodes; l=w.node_tree.links
    # Himmelslicht: oben kühl, zur Sonnenseite etwas wärmer
    bg=n.get("Background") or n.new("ShaderNodeBackground"); bg.inputs[0].default_value=(*lin(z["himmel"][0]),1); bg.inputs[1].default_value=z["himmel"][1]
    s=bpy.data.objects.get("sonne")
    if not s: s=bpy.data.objects.new("sonne",bpy.data.lights.new("sonne","SUN")); sc.collection.objects.link(s)
    a,h=math.radians(z["w"]),math.radians(z["h"]); import mathutils; v=mathutils.Vector((math.cos(a)*math.cos(h),math.sin(a)*math.cos(h),math.sin(h))); s.rotation_euler=v.to_track_quat("Z","Y").to_euler(); s.data.energy=z["sonne"][1]; s.data.color=lin(z["sonne"][0]); s.data.angle=math.radians(1.2)
    g=bpy.data.node_groups["Dunst"].nodes; g["L"].outputs[0].default_value=z["L"]; g["farbe"].inputs[0].default_value=(*lin(z["dunst"]),1); g["farbe"].inputs[1].default_value=1.; g["d0"].outputs[0].default_value=z.get("d0",2900.); g["boden"].outputs[0].default_value=z.get("boden",.30)
    for ant,st in FEN: ant.outputs[0].default_value=z["fen"]; st.outputs[0].default_value=z["fs"]
    for v in LEU: v.outputs[0].default_value=v["s"]*(z["fs"]/2.6)
    for o in bpy.data.objects:
        if o.type=="LIGHT" and o.name.startswith("flut"): o.data.energy=o["e"]*z["flut"]
def flut(name,ort,ziel,e,farbe="#ffc98a",winkel=60,gross=1.5):
    import mathutils; d=bpy.data.lights.new("flut","SPOT"); d.spot_size=math.radians(winkel); d.spot_blend=.7; d.color=lin(farbe); d.shadow_soft_size=gross; o=bpy.data.objects.new("flut_"+name,d); o["e"]=e; o.location=ort; o.rotation_euler=(mathutils.Vector(ziel)-mathutils.Vector(ort)).to_track_quat("-Z","Y").to_euler(); bpy.context.scene.collection.objects.link(o)
def rendere(datei,proben=48):
    sc=bpy.context.scene; r=sc.render; r.engine="CYCLES"; c=sc.cycles; c.device="CPU"; c.samples=proben; c.use_adaptive_sampling=True; c.adaptive_threshold=.02; c.use_denoising=True; c.denoiser="OPENIMAGEDENOISE"; c.max_bounces=5; c.diffuse_bounces=3; c.transparent_max_bounces=8; c.sample_clamp_indirect=6
    r.film_transparent=True; c.film_transparent_glass=True; r.use_persistent_data=False; sc.view_settings.view_transform="Standard"; sc.view_settings.look="None"
    s=r.image_settings; s.file_format="OPEN_EXR"; s.color_mode="RGBA"; s.color_depth="16"; r.filepath=datei; t=time.time(); bpy.ops.render.render(write_still=True); print(datei,round(time.time()-t,1),"s",flush=True)
def lies(datei):
    im=bpy.data.images.load(datei,check_existing=False); im.colorspace_settings.name="Linear Rec.709"; W,H=im.size; a=np.empty(W*H*4,np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(H,W,4)[::-1]
