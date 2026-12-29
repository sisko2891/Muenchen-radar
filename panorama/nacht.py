# Nachtlicht: Anstrahlung der Kirchen und des Olympiaturms, Straßenlicht in der Stadt
from grund import *
def flut(name,ort,ziel,e,farbe="#ffc98a",winkel=60,gross=1.5):
    d=bpy.data.lights.new("flut","SPOT"); d.spot_size=math.radians(winkel); d.spot_blend=.7; d.color=lin(farbe); d.shadow_soft_size=gross; d.energy=e; o=bpy.data.objects.new("flut_"+name,d); o.location=ort; o.rotation_euler=(mathutils.Vector(ziel)-mathutils.Vector(ort)).to_track_quat("-Z","Y").to_euler(); bpy.context.scene.collection.objects.link(o)
def kirchen(k=1.):
    z=23
    for n,o,zi,e,f,w in(("f1",(-70,-84,z),(-12,-4,58),3.8e5,"#ffc792",62),("f2",(70,-66,z),(4,10,58),3.8e5,"#ffc792",62),("f3",(-46,-96,z),(-10,0,84),4.6e5,"#ffdcb4",26),("f5",(52,-84,z),(5,13,84),5.0e5,"#ffdcb4",26),("f4",(-110,-78,z),(-52,-6,36),.30e5,"#ffb877",70),("r1",(-95,60,z),(-76,130,68),1.5e5,"#ffcf98",56),("r2",(-52,70,z),(-76,130,74),.7e5,"#ffcf98",40),("p1",(-135,190,z),(-101,260,66),1.8e5,"#ffd8a8",56),("p2",(-70,180,z),(-101,260,72),.9e5,"#ffd8a8",40)): flut(n,o,zi,e*k,f,w)
def theat(x,y,k=1.):
    for n,o,zi,e,f,w in(("t1",(-40,-75,20),(0,10,48),2.2e5,"#ffcb86",52),("t2",(50,-60,20),(5,15,48),1.4e5,"#ffcb86",48),("t3",(-70,-10,24),(-10,30,46),1.0e5,"#ffcb86",56)): flut(n,(o[0]+x,o[1]+y,o[2]),(zi[0]+x,zi[1]+y,zi[2]),e*k,f,w)
def turm(k=1.):
    # Schaft weich von unten, Körbe heller; Zeltdächer mit schwachem warmem Licht von vorn
    for n,o,zi,e,f,w in(("o1",(-75,-150,48),(0,0,70),5.5e5,"#ffe9d2",100),("o2",(80,-170,60),(0,0,182),9.0e5,"#ffe6c8",62),
        ("z1",(110,-190,70),(120,40,15),5.0e5,"#ffdcae",90),("z2",(290,-150,75),(290,90,18),5.4e5,"#ffdcae",90),("z3",(420,20,85),(420,240,25),5.0e5,"#ffdcae",90),("z4",(560,60,90),(540,300,30),4.6e5,"#ffdcae",90)):
        flut(n,o,zi,e*k,f,w); bpy.data.objects["flut_"+n].data.spot_blend=1.
def strassen(M,st):
    b=M["boden"].node_tree.nodes["Principled BSDF"]; b.inputs["Emission Color"].default_value=(*lin("#ffb56a"),1); b.inputs["Emission Strength"].default_value=st

def punkte(P,r,saat=5,mat=(("#ff9a45",1.15,.46),("#ffba6e",1.2,.32),("#ffdcae",1.2,.16),("#cfdcff",.8,.06))):
    """Fenster- und Straßenlichter als kleine leuchtende Körper; nur direkt sichtbar, beleuchten nichts"""
    rng=np.random.default_rng(saat); n=len(P); o=np.array([[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]],float); f=np.array([[0,2,4],[2,1,4],[1,3,4],[3,0,4],[2,0,5],[1,2,5],[3,1,5],[0,3,5]])
    v=(P[:,None]+o[None]*r[:,None,None]).reshape(-1,3); q=(f[None]+6*np.arange(n)[:,None,None]).reshape(-1,3); me=bpy.data.meshes.new("lichter"); me.from_pydata(v.tolist(),[],q.tolist())
    for i,(c,st,_) in enumerate(mat):
        m=bpy.data.materials.new("lampe%d"%i); m.use_nodes=True; N,L=m.node_tree.nodes,m.node_tree.links; N.clear(); e=N.new("ShaderNodeEmission"); e.inputs[0].default_value=(*lin(c.strip()),1); e.inputs[1].default_value=st; a=N.new("ShaderNodeOutputMaterial"); L.new(e.outputs[0],a.inputs[0]); m.cycles.emission_sampling="NONE"; me.materials.append(m)
    me.polygons.foreach_set("material_index",np.repeat(rng.choice(len(mat),n,p=[x[2] for x in mat]),8).astype(np.int32)); me.update(); ob=bpy.data.objects.new("lichter",me); bpy.context.scene.collection.objects.link(ob)
def stadtlichter(kx,ky,n=6400,saat=8):
    rng=np.random.default_rng(saat); t=1500+2750*np.sqrt(rng.random(n)); u=rng.uniform(-1270,1270,n); z=8+18*rng.random(n)**1.4; punkte(np.stack([kx+u*t/4500,ky+t,z],-1),np.clip(np.exp(rng.normal(np.log(.23),.5,n)),.10,.62)*t/3000)
def parklichter(n=420,saat=9):
    rng=np.random.default_rng(saat); punkte(np.stack([rng.uniform(-75,640,n),rng.uniform(-1750,-200,n),rng.uniform(3,13,n)],-1),np.clip(np.exp(rng.normal(np.log(.34),.45,n)),.18,.85))
