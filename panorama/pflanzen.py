# Bäume aus vielen kleinen Blattbüscheln: unregelmäßige Kronen, Löcher, dunkles Inneres
from grund import *
def baumnetze(M,anzahl=7,blaetter=17000,gross=.0225):
    aus=[]
    for k in range(anzahl):
        R=np.random.default_rng(200+k); schlank=k==anzahl-1
        # Teilkronen auf einem Eiform-Körper: unten breit, oben rund; jede wieder mit Büscheln
        nb=34; mi=[]
        for i in range(nb):
            u=(i+.5)/nb; ph=i*2.39996+R.uniform(-.5,.5); z=.24+.66*u**.92+R.uniform(-.03,.03); t=(z-.22)/.78; e=math.sqrt(max(0.,1-((t-.40)/(.62 if t>.40 else .52))**2)) if abs((t-.40)/(.62 if t>.40 else .52))<1 else .1
            e*=1-.42*max(0.,(t-.42)/.58); mi.append((math.cos(ph)*e*R.uniform(.48,.76),math.sin(ph)*e*R.uniform(.48,.76),z,R.uniform(.20,.34)*(.75+.35*e)))
        mi+=[(R.uniform(-.12,.12),R.uniform(-.12,.12),.86,.25),(R.uniform(-.2,.2),R.uniform(-.2,.2),.79,.30),(R.uniform(-.3,.3),R.uniform(-.3,.3),.74,.32),(0,0,.45,.50),(0,0,.64,.46)]; mi=np.array(mi)
        if schlank: mi[:,:2]*=.62; mi[:,3]*=.72
        w=mi[:,3]**2; w[-2:]*=.45; i=R.choice(len(mi),blaetter,p=w/w.sum()); ri=R.normal(size=(blaetter,3)); ri[:,2]=np.abs(ri[:,2])*np.where(R.random(blaetter)<.72,1,-1); ri/=np.linalg.norm(ri,axis=1)[:,None]
        f=np.sin(ri[:,0]*7+i)*np.cos(ri[:,1]*6+i*1.7)*np.sin(ri[:,2]*8+i*.6); rr=mi[i,3]*(R.uniform(.78,1.0,blaetter)+f*.11); P=mi[i,:3]+ri*rr[:,None]*np.array([1,1,.60]); ok=(P[:,2]>.13)&(P[:,2]<1.04); P,ri,i=P[ok],ri[ok],i[ok]; n0=len(P)
        n=ri*.9+R.normal(size=ri.shape)*.6; n/=np.linalg.norm(n,axis=1)[:,None]; t=np.cross(n,R.normal(size=n.shape)); t/=np.linalg.norm(t,axis=1)[:,None]; bb=np.cross(n,t); g=(gross*R.uniform(.65,1.35,n0))[:,None]; sk=np.array([1,1,.42])
        Q=np.stack([P-t*g*sk,P-bb*.62*g*sk+t*.1*g*sk,P+t*g*sk,P+bb*.62*g*sk-t*.1*g*sk],1)
        c0=np.array([0,0,.55]); tief=np.clip(1-np.linalg.norm((P-c0)*np.array([1.1,1.1,2.0]),axis=1),0,1); unten=np.clip((.42-P[:,2])*1.5,0,.4); z=np.clip(R.uniform(.35,.85,n0)+R.normal(size=len(mi))[i]*.10-tief*.45-unten,0,1)
        s=[]
        for j in range(6): a,b_=j*math.pi/3,(j+1)*math.pi/3; s.append([(math.cos(a)*.035,math.sin(a)*.035,0),(math.cos(b_)*.035,math.sin(b_)*.035,0),(math.cos(b_)*.02,math.sin(b_)*.02,.55),(math.cos(a)*.02,math.sin(a)*.02,.55)])
        v=np.concatenate([Q.reshape(-1,3),np.array(s).reshape(-1,3)]); D=dict(v=v.astype(np.float32),l=np.arange(len(v)),g=np.array([4]*(n0+6),np.int32),m=np.array(["laub"]*n0+["stamm"]*6),z=np.concatenate([z,np.zeros(6)]).astype(np.float32),c=np.ones((n0+6,3),np.float32),uv=np.zeros((len(v),2),np.float32)); o=netzobjekt(f"baum{k}",D,M); o.hide_render=True; aus.append(o)
    return aus
def laub(M):
    b=Bau("laub",.62,0.,.25); oi=b.n.new("ShaderNodeObjectInfo"); z=b.attr("zuf"); c=b.mal(oi.outputs["Color"],b.grau(b.ma("ADD",.42,b.ma("MULTIPLY",z,1.05)))); w=b.ma("FRACT",b.ma("MULTIPLY",z,43.7)); c=b.misch(b.ma("MULTIPLY",w,.35),c,b.mal(c,(1.25,1.08,.62))); b.farbe(c); tr=b.n.new("ShaderNodeBsdfTranslucent"); b.an(b.mal(c,(1.15,1.2,.55)),tr.inputs[0]); mx=b.n.new("ShaderNodeMixShader"); mx.inputs[0].default_value=.38; b.l.new(b.b.outputs[0],mx.inputs[1]); b.l.new(tr.outputs[0],mx.inputs[2]); g=[q for q in b.n if q.type=="GROUP"][0]; b.l.new(mx.outputs[0],g.inputs[0]); M["laub"]=b.fertig()
    b=Bau("stamm",.95); b.farbe((.06,.05,.04)); M["stamm"]=b.fertig()
def pflanze(vor,P,h,r,farbe,name="b",seed=3):
    R=np.random.default_rng(seed); co=bpy.context.scene.collection.objects; n=len(vor)
    for i in range(len(h)):
        schlank=h[i]/max(r[i],.1)>4.6; o=bpy.data.objects.new(f"{name}{i}",vor[n-1 if schlank and R.random()<.6 else int(R.integers(n-1))].data); o.location=P[i]; q=R.uniform(.92,1.1); o.scale=(r[i]*1.18*q,r[i]*1.18/q,h[i]*1.0); o.rotation_euler=(R.uniform(-.04,.04),R.uniform(-.04,.04),R.uniform(0,6.28)); o.color=(*farbe[i],1); co.link(o)
if __name__=="__main__":   # echte Bäume: grüne, hohe Stellen im Oberflächenmodell → Kronenmitten mit Höhe und Größe (→ zwischen/baeume.npz)
    from scipy.ndimage import gaussian_filter,maximum_filter
    from haeuser import lokal,srgb2lin
    t=time.time(); D=np.load(zw("dom.npy"),mmap_mode="r")[2::5,2::5].astype(np.float32); G=np.load(zw("dgm.npy")); B=np.load(zw("dop.npy"),mmap_mode="r")[2::5,2::5].astype(np.float32); H=D-G; r,g,b=gaussian_filter(B[...,0],1),gaussian_filter(B[...,1],1),gaussian_filter(B[...,2],1); gr=(2*g-r-b)/(r+g+b+1); gruen=(gr>.035)&(H>3.5)&(H<38)
    Hs=gaussian_filter(np.where(gruen,H,0),1.1); mx=maximum_filter(Hs,7)==Hs; y,x=np.nonzero(mx&gruen&(Hs>3))
    P=np.stack([690000+x+.5,5336000-y-.5,G[y,x]],-1); l=lokal(P); h=H[y,x]; ok=(l[:,1]>430)&(l[:,1]<4200)&(np.abs(l[:,0])<l[:,1]*.29+30); l=l[ok];h=h[ok];y=y[ok];x=x[ok]
    rad=np.clip(h*.30,1.8,5.2); farb=np.stack([gaussian_filter(np.where(gruen,srgb2lin(B[...,k]/255),0),2)[y,x]/np.maximum(gaussian_filter(gruen.astype(np.float32),2)[y,x],.05) for k in range(3)],-1); np.savez(zw("baeume.npz"),p=l,h=h,r=rad,c=farb); print(len(h),"Bäume, nah",int((l[:,1]<1700).sum()),"Höhe",np.percentile(h,(10,50,90)),"Farbe",np.median(farb,0),round(time.time()-t,1))
