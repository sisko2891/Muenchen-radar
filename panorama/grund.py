# Blender-Grundlagen: Licht je Tageszeit, Dunst, Bausteine für Materialien, Kamera, Rechnen
import bpy,math,time,os,sys,mathutils
import numpy as np
from wege import zw
def lin(h): c=np.array([int(h[i:i+2],16)/255 for i in(1,3,5)]); return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
# Sonne: Himmelsrichtung (echt) und Höhe; Stärke; Farbe – Himmelslicht: Stärke, Farbe oben/unten; Luft: Farbe, Reichweite je Farbe
ZEIT={
 "tag":   dict(az=84,h=31,sonne=("#fff0dc",4.2),oben="#4f86cf",unten="#a9c6ea",hs=.95,luft="#8fb0d6",L=(9500,8200,6800),fen=.0,fs=0.),
 "abend": dict(az=300,h=7.5,sonne=("#ff9c62",3.6),oben="#5a679f",unten="#d79f8f",hs=.62,luft="#b98f8c",L=(8200,7600,7000),fen=.30,fs=2.0),
 "morgen":dict(az=88,h=10,sonne=("#ffb489",3.6),oben="#6a7fbe",unten="#e0b3ab",hs=.66,luft="#c5a3ab",L=(7600,7000,6200),fen=.14,fs=1.4),
 "nacht": dict(az=120,h=42,sonne=("#a9c0f2",.10),oben="#22366e",unten="#3c5088",hs=.10,luft="#141f3d",L=(8000,8000,8000),fen=.42,fs=2.4),
 "grau":  dict(az=170,h=50,sonne=("#e6ebf0",.30),oben="#a3b0bd",unten="#aab5c0",hs=1.1,luft="#8d9aa8",L=(4200,4000,3800),fen=.10,fs=1.2),
}
BLICK=206.
def neu():
    bpy.ops.wm.read_factory_settings(use_empty=True); g=bpy.data.node_groups.new("Dunst","ShaderNodeTree"); I=g.interface
    I.new_socket("Shader",in_out="INPUT",socket_type="NodeSocketShader"); I.new_socket("Shader",in_out="OUTPUT",socket_type="NodeSocketShader")
    n,l=g.nodes,g.links; e,a=n.new("NodeGroupInput"),n.new("NodeGroupOutput"); cam=n.new("ShaderNodeCameraData"); lp=n.new("ShaderNodeLightPath")
    # Luftlicht je Farbe: T=exp(-d/L); Shader·T + Luft·(1-T): als Mischung mit mittlerem T, Farbabweichung steckt in der Luftfarbe
    d=n.new("ShaderNodeMath"); d.operation="SUBTRACT"; l.new(cam.outputs["View Distance"],d.inputs[0]); v=n.new("ShaderNodeValue"); v.name="d0"; v.outputs[0].default_value=300.; l.new(v.outputs[0],d.inputs[1]); mx=n.new("ShaderNodeMath"); mx.operation="MAXIMUM"; l.new(d.outputs[0],mx.inputs[0]); mx.inputs[1].default_value=0
    q=n.new("ShaderNodeMath"); q.operation="DIVIDE"; l.new(mx.outputs[0],q.inputs[0]); L=n.new("ShaderNodeValue"); L.name="L"; l.new(L.outputs[0],q.inputs[1]); m=n.new("ShaderNodeMath"); m.operation="MULTIPLY"; l.new(q.outputs[0],m.inputs[0]); m.inputs[1].default_value=-1; x=n.new("ShaderNodeMath"); x.operation="EXPONENT"; l.new(m.outputs[0],x.inputs[0]); f=n.new("ShaderNodeMath"); f.operation="SUBTRACT"; f.inputs[0].default_value=1; l.new(x.outputs[0],f.inputs[1])
    ka=n.new("ShaderNodeMath"); ka.operation="MULTIPLY"; l.new(f.outputs[0],ka.inputs[0]); l.new(lp.outputs["Is Camera Ray"],ka.inputs[1])
    em=n.new("ShaderNodeEmission"); em.name="farbe"; mi=n.new("ShaderNodeMixShader"); l.new(ka.outputs[0],mi.inputs[0]); l.new(e.outputs[0],mi.inputs[1]); l.new(em.outputs[0],mi.inputs[2]); l.new(mi.outputs[0],a.inputs[0])
REGLER=dict(fen=[],fs=[],leu=[])
class Bau:
    """kleine Hilfe für Materialknoten"""
    def __init__(s,name,rauh=.85,metall=0.,spek=.3):
        s.m=bpy.data.materials.new(name); s.m.use_nodes=True; s.n=s.m.node_tree.nodes; s.l=s.m.node_tree.links; s.b=s.n["Principled BSDF"]; s.b.inputs["Roughness"].default_value=rauh; s.b.inputs["Metallic"].default_value=metall; s.b.inputs["Specular IOR Level"].default_value=spek; g=s.n.new("ShaderNodeGroup"); g.node_tree=bpy.data.node_groups["Dunst"]; s.l.new(s.b.outputs[0],g.inputs[0]); s.l.new(g.outputs[0],s.n["Material Output"].inputs[0])
    def an(s,q,ziel): 
        if isinstance(q,(int,float)): ziel.default_value=q
        elif isinstance(q,(tuple,list,np.ndarray)): ziel.default_value=(*[float(x) for x in q],1) if len(q)==3 and len(ziel.default_value)==4 else tuple(float(x) for x in q)
        else: s.l.new(q,ziel)
    def ma(s,op,x,y=None,z=None,c=False):
        m=s.n.new("ShaderNodeMath"); m.operation=op; m.use_clamp=c
        for i,q in enumerate((x,y,z)):
            if q is not None: s.an(q,m.inputs[i])
        return m.outputs[0]
    def attr(s,name,aus="Fac"): a=s.n.new("ShaderNodeAttribute"); a.attribute_name=name; return a.outputs[aus]
    def pos(s): return s.n.new("ShaderNodeNewGeometry").outputs["Position"]
    def obj(s): return s.n.new("ShaderNodeTexCoord").outputs["Object"]
    def xyz(s,v): x=s.n.new("ShaderNodeSeparateXYZ"); s.l.new(v,x.inputs[0]); return x.outputs[0],x.outputs[1],x.outputs[2]
    def vek(s,x,y,z): c=s.n.new("ShaderNodeCombineXYZ"); s.an(x,c.inputs[0]);s.an(y,c.inputs[1]);s.an(z,c.inputs[2]); return c.outputs[0]
    def rausch(s,sk,tiefe=4,ko=None,rauh=.55): t=s.n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value=sk; t.inputs["Detail"].default_value=tiefe; t.inputs["Roughness"].default_value=rauh; s.l.new(ko if ko is not None else s.pos(),t.inputs["Vector"]); return t.outputs[0]
    def skal(s,v,x,y,z): m=s.n.new("ShaderNodeMapping"); s.l.new(v,m.inputs[0]); m.inputs["Scale"].default_value=(x,y,z); return m.outputs[0]
    def misch(s,f,a,b,art="MIX"):
        m=s.n.new("ShaderNodeMix"); m.data_type="RGBA"; m.blend_type=art; I=[q for q in m.inputs if q.type=="RGBA"]; s.an(f,m.inputs[0]); s.an(a,I[0]); s.an(b,I[1]); return [o for o in m.outputs if o.type=="RGBA"][0]
    def mal(s,a,b): return s.misch(1.,a,b,"MULTIPLY")
    def rampe(s,f,a,b): return s.ma("MULTIPLY",s.ma("SUBTRACT",f,a),1/(b-a),c=True)
    def grau(s,f): c=s.n.new("ShaderNodeCombineColor"); [s.an(f,c.inputs[i]) for i in range(3)]; return c.outputs[0]
    def bild(s,im,uv=None): t=s.n.new("ShaderNodeTexImage"); t.image=im; t.interpolation="Cubic"; t.extension="EXTEND"; (s.l.new(uv,t.inputs[0]) if uv is not None else None); return t.outputs[0]
    def buckel(s,h,st,ab=.05): b=s.n.new("ShaderNodeBump"); b.inputs["Strength"].default_value=st; b.inputs["Distance"].default_value=ab; s.l.new(h,b.inputs["Height"]); s.l.new(b.outputs[0],s.b.inputs["Normal"])
    def farbe(s,q): s.an(q,s.b.inputs["Base Color"]); return s
    def fertig(s): return s.m
def netzobjekt(name,d,M):
    me=bpy.data.meshes.new(name); nv=len(d["v"]); me.vertices.add(nv); me.vertices.foreach_set("co",d["v"].ravel()); me.loops.add(len(d["l"])); me.loops.foreach_set("vertex_index",d["l"].astype(np.int32)); g=d["g"]; me.polygons.add(len(g)); st=np.concatenate([[0],np.cumsum(g)[:-1]]).astype(np.int32); me.polygons.foreach_set("loop_start",st)
    nam=list(dict.fromkeys(d["m"].tolist())); ix={k:i for i,k in enumerate(nam)}
    for k in nam: me.materials.append(M[k])
    me.polygons.foreach_set("material_index",np.array([ix[k] for k in d["m"].tolist()],np.int32)); uv=me.uv_layers.new(name="UVMap"); uv.data.foreach_set("uv",d["uv"].astype(np.float32).ravel()); a=me.attributes.new("zuf","FLOAT","FACE"); a.data.foreach_set("value",d["z"]); c=me.attributes.new("col","FLOAT_VECTOR","FACE"); c.data.foreach_set("vector",d["c"].astype(np.float32).ravel()); me.update(calc_edges=True); me.validate(); o=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(o); return o
def kamera(W,H,unten,f,hoch,skala=2.,x=0.,y=0.,mitte=0.):
    sc=bpy.context.scene; c=sc.camera
    if not c: cd=bpy.data.cameras.new("k"); c=bpy.data.objects.new("k",cd); sc.collection.objects.link(c); sc.camera=c
    c.data.sensor_fit="HORIZONTAL"; c.data.sensor_width=36; c.data.lens=f*36/W; c.data.clip_start=5; c.data.clip_end=90000; c.data.shift_y=(H/2-unten)/W; c.data.shift_x=mitte/W; c.location=(x,y,hoch); c.rotation_euler=(math.pi/2,0,0); r=sc.render; r.resolution_x=int(W*skala); r.resolution_y=int(H*skala); r.resolution_percentage=100
def licht(name,extra=None,blick=BLICK):
    z=dict(ZEIT[name]); z.update(extra or {}); sc=bpy.context.scene; w=sc.world or bpy.data.worlds.new("w"); sc.world=w; w.use_nodes=True; n,l=w.node_tree.nodes,w.node_tree.links; n.clear(); o=n.new("ShaderNodeOutputWorld"); bg=n.new("ShaderNodeBackground"); l.new(bg.outputs[0],o.inputs[0]); g=n.new("ShaderNodeTexCoord"); s=n.new("ShaderNodeSeparateXYZ"); l.new(g.outputs["Generated"],s.inputs[0])
    a=math.radians(z["az"]-blick); h=math.radians(z["h"]); v=mathutils.Vector((math.sin(a)*math.cos(h),math.cos(a)*math.cos(h),math.sin(h)))   # rechts=+x (Azimut wächst), voraus=+y
    ram=n.new("ShaderNodeValToRGB"); ram.color_ramp.elements[0].position=0.; ram.color_ramp.elements[0].color=(*lin(z["unten"]),1); ram.color_ramp.elements[1].position=.55; ram.color_ramp.elements[1].color=(*lin(z["oben"]),1); l.new(s.outputs[2],ram.inputs[0])
    # Aufhellung um die Sonne
    dp=n.new("ShaderNodeVectorMath"); dp.operation="DOT_PRODUCT"; l.new(g.outputs["Generated"],dp.inputs[0]); dp.inputs[1].default_value=v; pw=n.new("ShaderNodeMath"); pw.operation="POWER"; mx=n.new("ShaderNodeMath"); mx.operation="MAXIMUM"; l.new(dp.outputs["Value"],mx.inputs[0]); mx.inputs[1].default_value=0; l.new(mx.outputs[0],pw.inputs[0]); pw.inputs[1].default_value=6.; mi=n.new("ShaderNodeMix"); mi.data_type="RGBA"; mi.blend_type="ADD"; I=[q for q in mi.inputs if q.type=="RGBA"]; l.new(pw.outputs[0],mi.inputs[0]); l.new(ram.outputs[0],I[0]); I[1].default_value=(*(lin(z["sonne"][0])*.8),1); l.new([q for q in mi.outputs if q.type=="RGBA"][0],bg.inputs[0]); bg.inputs[1].default_value=z["hs"]
    so=bpy.data.objects.get("sonne")
    if not so: so=bpy.data.objects.new("sonne",bpy.data.lights.new("sonne","SUN")); sc.collection.objects.link(so)
    so.rotation_euler=v.to_track_quat("Z","Y").to_euler(); so.data.energy=z["sonne"][1]; so.data.color=lin(z["sonne"][0]); so.data.angle=math.radians(z.get("weich",.9))
    g=bpy.data.node_groups["Dunst"].nodes; g["L"].outputs[0].default_value=float(np.mean(z["L"])); g["farbe"].inputs[0].default_value=(*lin(z["luft"]),1); g["farbe"].inputs[1].default_value=z.get("luftst",1.); g["d0"].outputs[0].default_value=z.get("d0",300.)
    for q in REGLER["fen"]: q.outputs[0].default_value=z["fen"]
    for q in REGLER["fs"]: q.outputs[0].default_value=z["fs"]
    for q in REGLER["leu"]: q.outputs[0].default_value=q["s"]*z["fs"]/2.4
    return z
def rendere(datei,proben=48,rausch=.02):
    sc=bpy.context.scene; r=sc.render; r.engine="CYCLES"; c=sc.cycles; c.device="CPU"; c.samples=proben; c.use_adaptive_sampling=True; c.adaptive_threshold=rausch; c.use_denoising=True; c.denoiser="OPENIMAGEDENOISE"; c.max_bounces=5; c.diffuse_bounces=3; c.glossy_bounces=3; c.transparent_max_bounces=6; c.sample_clamp_indirect=5; r.film_transparent=True; sc.view_settings.view_transform="Standard"; sc.view_settings.look="None"; c.pixel_filter_type="BLACKMAN_HARRIS"; c.filter_width=1.35
    s=r.image_settings; s.file_format="OPEN_EXR"; s.color_mode="RGBA"; s.color_depth="16"; r.filepath=os.path.abspath(datei); t=time.time(); bpy.ops.render.render(write_still=True); print(datei,round(time.time()-t,1),"s",flush=True)
def lies(d):
    im=bpy.data.images.load(os.path.abspath(d),check_existing=False); im.colorspace_settings.name="Linear Rec.709"; W,H=im.size; a=np.empty(W*H*4,np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(H,W,4)[::-1].copy()
