# Olympiapark: Zeltdach, Olympiaberg und Bäume aus Oberflächenmodell + Luftbild; Turm, Masten und Seile als Bauteile
from kirchen import *
from pflanzen import baumnetze,laub,pflanze
from scipy.ndimage import grey_opening,gaussian_filter,median_filter,binary_dilation,binary_erosion,map_coordinates
from PIL import Image,ImageDraw
TE,TN=689849.3,5338838.4; Z0=509.; S=.70; D=4500/S; AUGE=23.; TURM_X=52.; W,H=490,300
dv=np.array([math.sin(math.radians(206)),math.cos(math.radians(206))]); rv=np.array([dv[1],-dv[0]])
def lok(e,n): q=np.array([e-TE,n-TN]); return float(q@rv),float(q@dv)
HALLE=[(255,0),(330,40),(470,20),(512,90),(522,172),(470,207),(380,182),(310,172),(268,112)]
BAD=[(478,196),(592,188),(600,322),(566,338),(516,322),(483,272)]
STADION=[(18,180),(120,150),(250,120),(312,240),(304,424),(200,484),(58,492),(8,330)]
def gelaende():
    ziel=zw("oly_hoehe.npz")
    if os.path.exists(ziel): return dict(np.load(ziel))
    y0,y1,x0,x1=1000,5000,0,3000   # 0,4-m-Raster: N 5339600…5338000, E 689000…690200
    H_=np.load(zw("oly_dom.npy"),mmap_mode="r")[::2,::2][y0:y1,x0:x1].astype(np.float32); G=np.load(zw("oly_dgm.npy")); yy,xx=np.mgrid[y0:y1,x0:x1]; g=map_coordinates(G,[(yy*.4+.2-.5),(xx*.4+.2-.5)],order=1,mode="nearest").astype(np.float32); B=np.load(zw("oly_dop.npy"),mmap_mode="r")[1::2,1::2][y0:y1,x0:x1].astype(np.float32)
    B=np.stack([gaussian_filter(B[...,k],1.) for k in range(3)],-1); gr=(2*B[...,1]-B[...,0]-B[...,2])/(B.sum(-1)+1); h=H_-g; im=Image.new("L",(x1-x0,y1-y0)); dr=ImageDraw.Draw(im)
    for P in(HALLE,BAD,STADION): dr.polygon([((689150+a-689000)/.4-x0,(5340000-(5339000-b))/.4-y0) for a,b in P],fill=255)
    zelt=np.asarray(im)>0; gruen=(gr>.028)|((B.mean(-1)<60)&(gr>.0)); gruen=binary_dilation(binary_erosion(gruen&(h>2.5),iterations=2),iterations=4)
    auf=grey_opening(h,size=(11,11)); hz=np.where(h-auf>2.2,auf,h); hz=np.minimum(hz,34)         # Masten und Seile weg
    hz=gaussian_filter(hz,.8); hb=np.where(gruen,np.minimum(h,30),0); hb=gaussian_filter(hb,.7); z=np.where(zelt,hz,hb); weg=np.hypot((xx*.4+689000.2)-TE,(5340000-yy*.4-.2)-TN)<27; z=np.where(weg,0,z); gruen=gruen&~weg; aus=np.where(zelt,1,np.where(gruen,2,0)).astype(np.uint8); np.savez(ziel,z=(g+z).astype(np.float32),g=g,art=aus,y0=y0,x0=x0); return dict(np.load(ziel))
def park(M):
    d=gelaende(); dx,dy=.8,1.1; X=np.arange(-95,660,dx); Y=np.arange(-300,760,dy); gx,gy=np.meshgrid(X,Y); E=TE+gx*rv[0]+gy*dv[0]; N=TN+gx*rv[1]+gy*dv[1]; c=[(5340000-N)/.4-.5-d["y0"],(E-689000)/.4-.5-d["x0"]]; z=map_coordinates(d["z"],c,order=1,mode="nearest")-Z0; art=map_coordinates(d["art"],c,order=0,mode="nearest"); drin=(c[0]>2)&(c[0]<3997)&(c[1]>2)&(c[1]<2997)
    n,m=gx.shape; v=np.stack([gx,gy,z],-1).reshape(-1,3).astype(np.float32); i=np.arange(n*m).reshape(n,m); q=np.stack([i[:-1,:-1],i[:-1,1:],i[1:,1:],i[1:,:-1]],-1).reshape(-1,4); a=art[:-1,:-1].reshape(-1); ok=drin[:-1,:-1].reshape(-1); q,a=q[ok],a[ok]
    me=bpy.data.meshes.new("park"); me.vertices.add(len(v)); me.vertices.foreach_set("co",v.ravel()); me.loops.add(len(q)*4); me.loops.foreach_set("vertex_index",q.ravel().astype(np.int32)); me.polygons.add(len(q)); me.polygons.foreach_set("loop_start",np.arange(0,len(q)*4,4,dtype=np.int32))
    for k in("wiese","zelt","wald"): me.materials.append(M[k])
    me.polygons.foreach_set("material_index",a.astype(np.int32)); me.polygons.foreach_set("use_smooth",np.ones(len(q),bool)); uv=me.uv_layers.new(name="UVMap"); U=np.stack([(E-689000)/1200,1-(5339600-N)/1600],-1).reshape(-1,2)[q.ravel()]; uv.data.foreach_set("uv",U.astype(np.float32).ravel()); me.update(calc_edges=True); me.validate(); o=bpy.data.objects.new("park",me); bpy.context.scene.collection.objects.link(o); return d,lambda e,n:float(d["z"][int((5340000-n)/.4)-int(d["y0"]),int((e-689000)/.4)-int(d["x0"])])-Z0,lambda e,n:float(d["g"][int((5340000-n)/.4)-int(d["y0"]),int((e-689000)/.4)-int(d["x0"])])-Z0
def stoffe():
    M=materialien(); laub(M); ziel=zw("oly_textur.jpg")
    if not os.path.exists(ziel): Image.fromarray(np.load(zw("oly_dop.npy"),mmap_mode="r")[2000:10000,0:6000]).resize((3000,4000),Image.LANCZOS).save(ziel,quality=93)
    im=bpy.data.images.load(os.path.abspath(ziel))
    for n,s_,v_,rau in(("wiese",.90,.50,.95),("wald",.95,.40,.9),("zelt",.30,.68,.24)):
        b=Bau(n,rau,0.,.5 if n=="zelt" else .15); t=b.bild(im); h=b.n.new("ShaderNodeHueSaturation"); h.inputs["Saturation"].default_value=s_; h.inputs["Value"].default_value=v_; b.l.new(t,h.inputs["Color"]); c=h.outputs[0]
        if n=="wald": f=b.rausch(.55,4); c=b.mal(c,b.grau(b.ma("ADD",.55,b.ma("MULTIPLY",f,1.0)))); b.buckel(b.rausch(.9,4),.9,1.2)
        if n=="zelt":   # Acrylglas-Platten: feines Raster, heller Himmel spiegelt sich
            x,y,z=b.xyz(b.pos()); g=b.ma("MAXIMUM",b.ma("LESS_THAN",b.ma("FRACT",b.ma("DIVIDE",b.ma("ADD",x,b.ma("MULTIPLY",y,.35)),5.8)),.10),b.ma("LESS_THAN",b.ma("FRACT",b.ma("DIVIDE",b.ma("SUBTRACT",y,b.ma("MULTIPLY",x,.35)),5.8)),.10)); c=b.misch(b.ma("MULTIPLY",g,.42),b.misch(.45,c,(.27,.28,.285)),(.075,.08,.085))
        b.farbe(c); M[n]=b.fertig()
    b=Bau("mast",.45,.2); b.farbe(tuple(lin("#8e949a"))); M["mast"]=b.fertig(); b=Bau("seil",.5,.3); b.farbe(tuple(lin("#5c6268"))); M["seil"]=b.fertig(); return M
def stab(N,p,q,r0,r1,mat,k=10,bauch=0.):
    p,q=np.array(p,float),np.array(q,float); d=q-p; l=np.linalg.norm(d); d/=l; u=np.cross(d,(0,0,1.)); u=u/np.linalg.norm(u) if np.linalg.norm(u)>1e-3 else np.array([1.,0,0]); w=np.cross(d,u); st=[0,.25,.5,.75,1] if bauch else [0,1]; R=lambda t:(r0+(r1-r0)*t)*(1+bauch*math.sin(math.pi*t))
    for a,b in zip(st,st[1:]):
        for i in range(k):
            x,y=2*math.pi*i/k,2*math.pi*(i+1)/k; f=lambda t,s:tuple(p+d*l*t+(u*math.cos(s)+w*math.sin(s))*R(t)); N.fl([f(a,x),f(a,y),f(b,y),f(b,x)],mat,None,True)
def masten(M,hoch,boden):
    N=Netz(); N.zuf=.5; T=[(689562,5338951,66),(689422,5338952,50),(689622,5338933,65),(689264,5338825,52),(689217,5338782,63),(689189,5338728,70),(689188,5338665,72),(689208,5338602,69),(689290,5338563,58),(689702,5338704,72)]
    for e,n,h in T:
        x,y=lok(e,n); z=boden(e,n); s=np.array([x,y,z+h]); neig=(8. if e>689650 else -5.); fuss=np.array([x+neig,y-4,z-1]); stab(N,fuss,s,1.15,.75,"mast",12,.55)
        # Tragseile vom Mastkopf zu den höchsten Dachpunkten der Umgebung und Abspannung nach außen
        P=[]
        for a in range(0,360,10):
            for r in(16,24,32,42,54):
                e2,n2=e+r*math.cos(math.radians(a)),n+r*math.sin(math.radians(a)); 
                try: q=hoch(e2,n2)
                except IndexError: continue
                P.append((q-boden(e2,n2),a,r,e2,n2,q))
        P.sort(reverse=True); w=[]
        for c in P:
            if c[0]<13: break
            if all(min(abs(c[1]-k[1]),360-abs(c[1]-k[1]))>=30 for k in w): w.append(c)
            if len(w)>=7: break
        for c in w: x2,y2=lok(c[3],c[4]); stab(N,s,(x2,y2,c[5]+.3),.20,.16,"seil",5)
    for e,n,h in((689401,5338616,59),(689367,5338771,59)):     # Flutlichtmasten des Stadions
        x,y=lok(e,n); z=boden(e,n); stab(N,(x,y,z),(x,y,z+h),1.1,.6,"mast"); N.kasten(x-5,x+5,y-.6,y+.6,z+h-3,z+h+3.2,"mast")
    return objekt(N,M,"masten")
def baeume(M,hoch):
    R=np.random.default_rng(12); P=[];h=[];r=[];c=[]; ph=R.uniform(0,6.28,8)
    dicht=lambda x,y:.5+.5*math.sin(x*.031+ph[0]+1.2*math.sin(y*.013+ph[1]))*math.sin(x*.0117+ph[2]+y*.006)
    while len(P)<1900:
        x=R.uniform(-110,680); y=R.uniform(-1700,-210) if R.random()<.93 else R.uniform(-210,-120); q=dicht(x,y)
        if R.random()>.22+.9*q or (y>-215 and abs(x)<24): continue
        H_=R.uniform(5.5,11)+9.5*q*R.uniform(.4,1.15); P.append((x,y,0.)); h.append(H_); r.append(H_*R.uniform(.27,.40)); f=R.uniform(.75,1.3); w=R.uniform(.85,1.35); c.append((.066*f*w,.084*f,.050*f))
    v=baumnetze(M,6,7000,.034); pflanze(v,np.array(P),np.array(h),np.array(r),np.array(c),"p")
def welt():
    neu(); M=stoffe(); N=Netz(); tuerme.olympiaturm(N); O=dict(turm=objekt(N,M,"turm",(0,0,511.6-Z0))); d,hoch,boden=park(M); O["masten"]=masten(M,hoch,boden); baeume(M,hoch); bpy.ops.mesh.primitive_plane_add(size=1,location=(0,3000,-3)); o=bpy.context.object; o.scale=(9000,12000,1); b=Bau("grund",.95); b.farbe((.035,.045,.025)); o.data.materials.append(b.fertig()); o.visible_camera=False; return M,O
if __name__=="__main__":
    t=time.time(); n,K,SP,aus=sys.argv[1],float(sys.argv[2]),int(sys.argv[3]),sys.argv[4]; welt(); print("Aufbau",round(time.time()-t,1),flush=True)
    licht(n,dict(d0=D-1900,L=[x*1.12 for x in ZEIT[n]["L"]]))
    if n=='nacht': import nacht; nacht.turm(); nacht.parklichter()
    kamera(W,H,82,4500,AUGE,K,0,-D,W/2-TURM_X); rendere(aus,SP)
