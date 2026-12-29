# Frauenkirche, Rathausturm und Alter Peter: Materialien, Aufstellung, Lage der Turmuhren (→ zwischen/uhren.json)
from grund import *
from netz import Netz
import tuerme,json
def stoff(b,hell,dunkel,russ,fleck=.14,streif=.5,ao=1.4,ao_st=.62,koernig=.22):
    """Verwitterte Oberfläche: große Flecken, Schmutzfahnen, Schmutz in Winkeln, feine Körnung"""
    p=b.pos(); f=b.rausch(fleck,6,None,.62); g=b.rausch(.75,5,b.skal(p,1,1,2.2),.6); s=b.rausch(1.0,4,b.skal(p,1.3,1.3,.09),.6); k=b.rausch(4.2,3)
    c=b.misch(b.rampe(f,.36,.66),tuple(lin(dunkel)),tuple(lin(hell))); c=b.misch(b.ma("MULTIPLY",b.rampe(g,.48,.78),.55),c,tuple(lin(dunkel)*.72)); c=b.misch(b.ma("MULTIPLY",b.rampe(s,.50,.80),streif),c,tuple(lin(russ)))
    a=b.n.new("ShaderNodeAmbientOcclusion"); a.samples=8; a.inputs["Distance"].default_value=ao; c=b.misch(b.ma("MULTIPLY",b.ma("SUBTRACT",1.,b.rampe(a.outputs["AO"],.30,.95)),ao_st),c,tuple(lin(russ)*.8)); c=b.mal(c,b.grau(b.ma("ADD",1-koernig*.55,b.ma("MULTIPLY",k,koernig*1.1)))); return c,k,f
def materialien():
    M={}; T=lambda h:tuple(lin(h))
    for n,h,d,r in(("ziegel","#aa7459","#865542","#47322a"),("ziegelh","#bd9176","#98694f","#54413a"),("nische","#7e5140","#643f33","#382923")):
        b=Bau(n,.9); c,k,f=stoff(b,h,d,r,.16,.42,1.2,.62,.30); zi=b.rausch(1.0,2,b.skal(b.pos(),2.6,2.6,9.),.7); c=b.misch(b.ma("MULTIPLY",b.rampe(zi,.52,.72),.42),c,b.mal(c,(.62,.58,.60))); b.farbe(c); b.buckel(b.ma("ADD",k,b.ma("MULTIPLY",zi,.8)),.5,.05); M[n]=b.fertig()
    for n,h,d,r,ao in(("kalk","#b8ad97","#8d8371","#3f3a33",.85),("kalkh","#cbc1ab","#a1968242"[:7],"#4c463d",.8),("putz","#c9bb9d","#a99a7f","#655a49",.62),("putzh","#d2c7ae","#b2a58c","#6e6352",.62),("helm","#a9ac98","#7f8776","#454a40",.8),("ocker","#d9b063","#c1944b","#6d5430",.6),("stuck","#e6c98a","#d1ae6c","#80683f",.6),("beton","#b9b4a8","#a19c91","#77736b",.4)):
        b=Bau(n,.88); c,k,f=stoff(b,h,d,r,.10 if n!="beton" else .035,.55 if n in("kalk","kalkh","helm") else .42,1.6,ao,.18); b.farbe(c); b.buckel(k,.35,.04); M[n]=b.fertig()
    # Falzblech mit Patina: Falze über uv.x (Meter), Läufe entlang uv.y
    for n,h,d,l,seam in(("kupfer","#a3bba6","#76977f","#4e6a5a",.62),("blechd","#8d9793","#6e7a75","#4a5350",.62)):
        b=Bau(n,.52,0.,.4); u,v,_=b.xyz(b.n.new("ShaderNodeUVMap").outputs[0]); q=b.ma("FRACT",b.ma("DIVIDE",u,seam)); falz=b.ma("LESS_THAN",b.ma("ABSOLUTE",b.ma("SUBTRACT",q,.5)),.085); bahn=b.ma("FLOOR",b.ma("DIVIDE",u,seam)); wn=b.n.new("ShaderNodeTexWhiteNoise"); wn.noise_dimensions="1D"; b.an(bahn,wn.inputs["W"]); st=b.rausch(1.0,5,b.vek(b.ma("MULTIPLY",u,2.4),b.ma("MULTIPLY",v,.22),bahn),.65); f=b.rausch(.22,5); quer=b.ma("LESS_THAN",b.ma("FRACT",b.ma("ADD",b.ma("DIVIDE",v,2.0),b.ma("MULTIPLY",wn.outputs["Value"],.9))),.035)
        c=b.misch(b.rampe(f,.36,.66),T(d),T(h)); c=b.misch(b.ma("MULTIPLY",b.rampe(st,.46,.74),.72),c,T(l)); c=b.mal(c,b.grau(b.ma("ADD",.84,b.ma("MULTIPLY",wn.outputs["Value"],.30)))); c=b.misch(b.ma("MULTIPLY",falz,.42),c,b.mal(c,(.52,.55,.55))); c=b.misch(b.ma("MULTIPLY",quer,.35),c,b.mal(c,(.6,.6,.6)))
        a=b.n.new("ShaderNodeAmbientOcclusion"); a.samples=8; a.inputs["Distance"].default_value=1.; c=b.misch(b.ma("MULTIPLY",b.ma("SUBTRACT",1.,b.rampe(a.outputs["AO"],.35,.95)),.6),c,T(l)); b.farbe(c); b.buckel(b.ma("ADD",falz,b.ma("MULTIPLY",st,.35)),.55,.06); M[n]=b.fertig()
    for n,h,d in(("kupferh","#9db39f","#5f7d6c"),("kupferd","#86a08d","#516b5d")): b=Bau(n,.6); b.farbe(b.misch(b.rampe(b.rausch(.8,4),.35,.7),T(d),T(h))); M[n]=b.fertig()
    # Ziegeldach: Reihen, einzelne Ziegel, Moos und Flicken
    b=Bau("dachrot",.86); u,v,_=b.xyz(b.n.new("ShaderNodeUVMap").outputs[0]); f=b.rausch(.09,6,None,.65); g=b.rausch(.5,5,None,.6); br=b.n.new("ShaderNodeTexBrick"); b.l.new(b.vek(u,v,0),br.inputs["Vector"]); br.inputs["Scale"].default_value=1.; br.inputs["Brick Width"].default_value=.36; br.inputs["Row Height"].default_value=.42; br.inputs["Mortar Size"].default_value=.045; br.inputs["Mortar Smooth"].default_value=.6; br.inputs["Color1"].default_value=(1,1,1,1); br.inputs["Color2"].default_value=(.62,.60,.60,1); br.inputs["Mortar"].default_value=(.42,.38,.38,1); st=b.rausch(1.0,5,b.vek(b.ma("MULTIPLY",u,1.1),b.ma("MULTIPLY",v,.13),0),.65)
    p1=b.rausch(.23,5,b.vek(b.ma("MULTIPLY",u,1.),b.ma("MULTIPLY",v,1.6),3.),.62); c=b.misch(b.rampe(f,.36,.64),T("#7b3f30"),T("#a05843")); c=b.misch(b.ma("MULTIPLY",b.rampe(p1,.46,.60),.55),c,T("#74392c")); c=b.misch(b.ma("MULTIPLY",b.rampe(g,.52,.78),.55),c,T("#5f342b")); c=b.misch(b.ma("MULTIPLY",b.rampe(st,.48,.76),.62),c,T("#543630")); wn=b.n.new("ShaderNodeTexWhiteNoise"); wn.noise_dimensions="2D"; b.l.new(b.vek(b.ma("FLOOR",b.ma("DIVIDE",u,1.08)),b.ma("FLOOR",b.ma("DIVIDE",v,.84)),0),wn.inputs["Vector"]); c=b.mal(c,b.grau(b.ma("ADD",.80,b.ma("MULTIPLY",wn.outputs["Value"],.40)))); c=b.misch(.75,c,b.mal(c,br.outputs["Color"])); b.farbe(c); b.buckel(br.outputs["Fac"],.5,.06); M["dachrot"]=b.fertig()
    b=Bau("dachfirst",.85); b.farbe(b.misch(b.rampe(b.rausch(.9,3),.35,.7),T("#7c4636"),T("#a96350"))); M["dachfirst"]=b.fertig()
    b=Bau("gold",.24,1.); b.farbe(b.misch(b.rampe(b.rausch(1.5,3),.4,.8),(.95,.66,.26),(.62,.40,.14))); M["gold"]=b.fertig(); b=Bau("goldr",.38,.9); b.farbe((.80,.56,.24)); M["goldr"]=b.fertig()
    def leucht(n,farbe,licht,st,rauh=.15,lamellen=0.):
        b=Bau(n,rauh,0.,.5); c=tuple(lin(farbe))
        if lamellen: z=b.xyz(b.pos())[2]; q=b.ma("FRACT",b.ma("DIVIDE",z,lamellen)); c=b.misch(b.rampe(q,.15,.75),tuple(lin(farbe)*.35),tuple(lin(farbe)*1.9)); b.b.inputs["Roughness"].default_value=.85
        b.farbe(c); v=b.n.new("ShaderNodeValue"); v["s"]=st; REGLER["leu"].append(v); b.b.inputs["Emission Color"].default_value=(*lin(licht),1); b.l.new(v.outputs[0],b.b.inputs["Emission Strength"]); M[n]=b.fertig()
    leucht("uhr","#1c2637","#ffe2ad",.55,.35); leucht("glas","#161b22","#ffb566",.55); leucht("korb","#1b242d","#ffc885",1.7,.08); leucht("schall","#2b2522","#000000",0.,.9,.36)
    for n,f,ra,me in(("eisen","#33373c",.6,.3),("alu","#9da3a8",.42,.5),("schuessel","#d0d2d3",.6,0),("rotm","#b2402f",.6,0),("weissm","#d9d8d2",.6,0)): b=Bau(n,ra,me); b.farbe(T(f)); M[n]=b.fertig()
    return M
def objekt(N,M,name,ort=(0,0,0),rot=0,sk=1):
    me=bpy.data.meshes.new(name); me.from_pydata(N.v,[],N.f); nam=list(dict.fromkeys(N.m)); ix={m:i for i,m in enumerate(nam)}
    for m in nam: me.materials.append(M[m])
    me.polygons.foreach_set("material_index",[ix[m] for m in N.m]); me.polygons.foreach_set("use_smooth",N.w); uv=me.uv_layers.new(name="UVMap"); uv.data.foreach_set("uv",np.array(N.uv,np.float32).ravel())
    if any(N.w):
        import bmesh; bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm,verts=[v for f in bm.faces if f.smooth for v in f.verts],dist=.003); bm.to_mesh(me); bm.free()
    me.update(); o=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(o); o.location=ort; o.rotation_euler[2]=rot; o.scale=(sk,)*3; return o
S_KIR=2.75; HOCH=46.; D_KIR=4500/S_KIR; KIR_MITTE=-45.5
def kirchen(M):
    O={}; U={}
    for name,bau,ort,rot,sk in(("frauen",tuerme.frauenkirche,(0,0,0),180-43,1.),("rat",tuerme.rathaus,(-76,130,0),24,1.1),("peter",tuerme.peter,(-101,260,0),-28,1.12)):
        q=len(tuerme.UHREN); N=Netz(); bau(N); O[name]=objekt(N,M,name,ort,math.radians(rot),sk); U[name]=(q,len(tuerme.UHREN),ort,math.radians(rot),sk)
    return O,U
def uhren(U):
    out=[]
    for name,(a,e,ort,rot,k) in U.items():
        c,s=math.cos(rot),math.sin(rot)
        for (p,r,rad) in tuerme.UHREN[a:e]:
            x=(p[0]*c-p[1]*s)*k+ort[0]; y=(p[0]*s+p[1]*c)*k+ort[1]; z=p[2]*k; rx=r[0]*c-r[1]*s; f=4500/(y+D_KIR); out.append((name,round(200+x*f-KIR_MITTE*S_KIR,2),round(82+(z-HOCH)*f,2),round(rx*f*k*rad,3),round(f*k*rad,3)))
    return out
if __name__=="__main__":
    n=sys.argv[1]; K=float(sys.argv[2]); SP=int(sys.argv[3]); aus=sys.argv[4]; neu(); M=materialien(); O,U=kirchen(M); json.dump([u for u in uhren(U) if u[3]>0],open(zw("uhren.json"),"w"))
    bpy.ops.mesh.primitive_plane_add(size=1,location=(0,3000,20)); o=bpy.context.object; o.scale=(9000,9000,1); b=Bau("grund",.95); b.farbe((.12,.10,.09)); o.data.materials.append(b.fertig()); o.visible_camera=False
    licht(n,dict(d0=600.,L=[x*1.12 for x in ZEIT[n]["L"]],fs=0. if n=="grau" else ZEIT[n]["fs"]))   # bei Regen am Tag leuchten Uhren und Fenster der Türme nicht
    if n=='nacht': import nacht; nacht.kirchen()
    kamera(400,300,82,4500,HOCH,K,0,-D_KIR,KIR_MITTE*S_KIR); rendere(aus,SP)
