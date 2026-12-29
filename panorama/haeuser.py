# Echte Häuser aus dem 3D-Gebäudemodell (LoD2): Wände, Fenster, Dächer (Farbe aus dem Luftbild), Gesimse, Gauben, Kamine, Firste, Brandmauern
# python haeuser.py gml <kachel…> liest die Gebäude ein · python haeuser.py nah|mitte baut das Netz (→ zwischen/stadt_<teil>.npz)
import numpy as np,re,time,math,sys
from xml.etree.ElementTree import iterparse
from PIL import Image,ImageDraw
from wege import zw
CITY,GML,GEN="{http://www.opengis.net/citygml/building/1.0}","{http://www.opengis.net/gml}","{http://www.opengis.net/citygml/generics/1.0}"
def einlesen(f):
    """CityGML → Vielecke: je Fläche Art (0 Wand, 1 Dach, 2 Grund), Gebäude, Punkte"""
    P=[];off=[0];art=[];geb=[];info=[]
    def flaechen(b,i):
        for bb in b.findall(CITY+"boundedBy"):
            for s in bb:
                a={"WallSurface":0,"RoofSurface":1,"GroundSurface":2}.get(s.tag.split("}")[1])
                if a is None: continue
                for pg in s.iter(GML+"Polygon"):
                    e=pg.find(f"{GML}exterior/{GML}LinearRing")
                    if e is None: continue
                    pl=e.find(GML+"posList"); q=np.array((pl.text if pl is not None else " ".join(p.text for p in e.findall(GML+"pos"))).split(),np.float64).reshape(-1,3)
                    if len(q)<4: continue
                    q=q[:-1] if np.allclose(q[0],q[-1]) else q; P.append(q); off.append(off[-1]+len(q)); art.append(a); geb.append(i)
    for ev,el in iterparse(zw(f"daten/lod2/{f}.gml")):
        if el.tag==CITY+"Building":
            a={x.get("name"):x.findtext(GEN+"value") for x in el.findall(GEN+"stringAttribute")}; i=len(info); teile=[el]+[p for p in el.iter(CITY+"BuildingPart")]
            fk=el.findtext(CITY+"function") or ""; rt=el.findtext(CITY+"roofType") or (teile[-1].findtext(CITY+"roofType") or ""); st=el.findtext(CITY+"storeysAboveGround") or "0"
            info.append((int(re.sub(r"\D","",(fk.split("_")[-1] or "0")) or 0),int(rt or 0),int(st),float(a.get("HoeheGrund") or 0),float(a.get("HoeheDach") or 0)))
            for p in teile: flaechen(p,i)
            el.clear()
    np.savez(zw(f"lod2/{f}.npz"),p=np.concatenate(P),off=np.array(off),art=np.array(art,np.int8),geb=np.array(geb),info=np.array(info)); print(f,len(info),"Gebäude",len(art),"Flächen",flush=True)
# --- Gebäude eines Ausschnitts laden, Dächer rastern (Nullpunkt der Raster: E0, N1 in UTM32) ---
E0,N1=690000.,5336000.
class Lod:
    def __init__(s,namen=("690_5334","692_5334","690_5332","692_5332"),kasten=None):
        P=[];off=[0];A=[];Gb=[];I=[];ng=0;np0=0
        for f in namen:
            z=np.load(zw(f"lod2/{f}.npz")); p,o,a,g=z["p"],z["off"],z["art"],z["geb"]
            if kasten is not None:
                m=np.add.reduceat(p[:,:2],o[:-1])/np.diff(o)[:,None]; gm=np.zeros((len(z["info"]),2)); c=np.bincount(g,minlength=len(gm)); gm[:,0]=np.bincount(g,m[:,0],len(gm))/np.maximum(c,1);gm[:,1]=np.bincount(g,m[:,1],len(gm))/np.maximum(c,1)
                gut=(gm[:,0]>kasten[0])&(gm[:,0]<kasten[2])&(gm[:,1]>kasten[1])&(gm[:,1]<kasten[3])&(c>0); w=np.nonzero(gut[g])[0]
            else: w=np.arange(len(a))
            for k in w: P.append(p[o[k]:o[k+1]]); off.append(off[-1]+o[k+1]-o[k])
            A.append(a[w]);Gb.append(g[w]+ng);I.append(z["info"]);ng+=len(z["info"])
        s.P=P; s.art=np.concatenate(A); s.geb=np.concatenate(Gb); s.info=np.concatenate(I); s.n=len(P)
    def normalen(s):
        N=np.zeros((s.n,3)); 
        for i,q in enumerate(s.P):
            m=q-q.mean(0); r=np.roll(m,-1,0); v=np.cross(m,r).sum(0); l=np.linalg.norm(v); N[i]=v/l if l>1e-9 else (0,0,1)
        return N
def raster(L,N,kasten,res=.2,art=1):
    """Höhe und Flächennummer der Dächer von oben"""
    x0,y0,x1,y1=kasten; W,H=int((x1-x0)/res),int((y1-y0)/res); Z=np.full((H,W),-1e9,np.float32); K=np.full((H,W),-1,np.int32)
    for i in np.nonzero(L.art==art)[0]:
        n=N[i]
        if abs(n[2])<.02: continue
        q=L.P[i]; px=(q[:,0]-x0)/res; py=(y1-q[:,1])/res; a,b=int(np.floor(px.min())),int(np.ceil(px.max()))+1; c,d=int(np.floor(py.min())),int(np.ceil(py.max()))+1
        a,c=max(a,0),max(c,0);b,d=min(b,W),min(d,H)
        if b-a<1 or d-c<1: continue
        im=Image.new("L",(b-a,d-c)); ImageDraw.Draw(im).polygon([(float(u-a-.5),float(v-c-.5)) for u,v in zip(px,py)],fill=1); m=np.asarray(im)>0
        yy,xx=np.nonzero(m); X=x0+(xx+a+.5)*res; Y=y1-(yy+c+.5)*res; m0=q.mean(0); z=m0[2]-((X-m0[0])*n[0]+(Y-m0[1])*n[1])/n[2]
        zz=Z[yy+c,xx+a]; g=z>zz; Z[yy[g]+c,xx[g]+a]=z[g]; K[yy[g]+c,xx[g]+a]=i
    return Z,K
def aus(A,kasten,res=.2):
    x0,y0,x1,y1=kasten; return np.asarray(A[int(round((N1-y1)/res)):int(round((N1-y0)/res)),int(round((x0-E0)/res)):int(round((x1-E0)/res))])
def srgb2lin(x): return np.where(x<=.04045,x/12.92,((x+.055)/1.055)**2.4)
def mittel(L,N,K,B,res=.2,minpx=30):
    Z,F=raster(L,N,K,res); f=F.ravel(); ok=f>=0; b=srgb2lin(aus(B,K,res).reshape(-1,3)[ok].astype(np.float32)/255); f=f[ok]; n=np.bincount(f,minlength=L.n); m=np.stack([np.bincount(f,b[:,i],L.n) for i in range(3)],-1)/np.maximum(n,1)[:,None]; return m,n,Z,F
# --- Netz bauen ---
A0=206.; C0=np.array([692120.,5335150.]); ZREF=515.; F0=4500.; HOR=82.
dv=np.array([math.sin(math.radians(A0)),math.cos(math.radians(A0))]); rv=np.array([dv[1],-dv[0]])
def lokal(p): q=p[:,:2]-C0; return np.stack([q@rv,q@dv,p[:,2]-ZREF],-1)
SUN=np.array([math.sin(math.radians(155))*math.cos(math.radians(40)),math.cos(math.radians(155))*math.cos(math.radians(40)),math.sin(math.radians(40))])
WEG=[(691774,5334638,30),(691477,5334160,45),(691503,5333601,52),(690229,5332197,150),(690170,5332078,120),(691611,5334685,40),(691601,5334792,75)]   # Heilig Geist, Fernmeldehaus, St. Max, HKW, Peter, Rathaus
class Netz:
    def __init__(s): s.v=[];s.n=0;s.l=[];s.g=[];s.m=[];s.z=[];s.c=[];s.uv=[]
    def fl(s,P,mat,z=0.,c=(1,1,1),uv=None):
        k=len(P); s.v.append(np.asarray(P,np.float32)); s.l.append(np.arange(s.n,s.n+k)); s.n+=k; s.g.append(k); s.m.append(mat); s.z.append(z); s.c.append(c); s.uv.append(np.zeros((k,2),np.float32) if uv is None else np.asarray(uv,np.float32))
    def viele(s,Q,mat,z,c=None,uv=None):   # Q: (n,4,3)
        n,k=Q.shape[:2]; s.v.append(Q.reshape(-1,3).astype(np.float32)); s.l.append(np.arange(s.n,s.n+n*k)); s.n+=n*k; s.g+= [k]*n; s.m+=[mat]*n; s.z+=list(np.broadcast_to(z,(n,))); s.c+=list(np.broadcast_to(c if c is not None else (1,1,1),(n,3))); s.uv.append(np.zeros((n*k,2),np.float32) if uv is None else uv.reshape(-1,2).astype(np.float32))
    def kasten(s,o,ex,ey,ez,mat,z=0.,c=(1,1,1),boden=False):   # Ecke o, Kanten ex,ey,ez
        o,ex,ey,ez=[np.asarray(q,float) for q in(o,ex,ey,ez)]; a,b,d,e=o,o+ex,o+ex+ey,o+ey; F=[[a+ez,b+ez,d+ez,e+ez],[a,b,b+ez,a+ez],[b,d,d+ez,b+ez],[d,e,e+ez,d+ez],[e,a,a+ez,e+ez]]
        if boden: F.append([e,d,b,a])
        for f in F: s.fl(f,mat,z,c)
    def fertig(s): return dict(v=np.concatenate(s.v),l=np.concatenate(s.l),g=np.array(s.g,np.int32),m=np.array(s.m),z=np.array(s.z,np.float32),c=np.array(s.c,np.float32),uv=np.concatenate(s.uv))
PUTZ=["#e6dcc3","#ddc99c","#d9b980","#e8e2d2","#cdbb9a","#d8b39a","#c9c9bb","#dcc08c","#efe9da","#cfc3b2","#e3cfa4","#c7b18a","#d6cfc0","#e9dfb9","#c2c6be","#d9a98c","#b9b2a4"]
def hexlin(h): c=np.array([int(h[i:i+2],16) for i in(1,3,5)])/255; return srgb2lin(c)
def innen(P,x,y):
    n=len(P);j=n-1;ok=np.zeros(np.shape(x),bool)
    for i in range(n):
        a,b=P[i],P[j]; t=((a[1]>y)!=(b[1]>y)); 
        with np.errstate(divide="ignore",invalid="ignore"): ok^=t&(x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])
        j=i
    return ok
def baue(kasten,tmin,tmax,rand,datei,nahb=1500.,fein=True):
    t=time.time(); R=np.random.default_rng(7); L=Lod(kasten=kasten); N=L.normalen(); B=np.load(zw("dop.npy"),mmap_mode="r"); D=np.load(zw("dom.npy"),mmap_mode="r"); G=np.load(zw("dgm.npy"))
    schw=np.array([q[:,:2].mean(0) for q in L.P]); X=(schw-C0)@rv; Y=(schw-C0)@dv; ng=L.geb.max()+1; cnt=np.maximum(np.bincount(L.geb,minlength=ng),1); gx=np.bincount(L.geb,schw[:,0],ng)/cnt; gy=np.bincount(L.geb,schw[:,1],ng)/cnt; GX=np.bincount(L.geb,X,ng)/cnt; GY=np.bincount(L.geb,Y,ng)/cnt
    gut=(GY>tmin)&(GY<tmax)&(np.abs(GX)<GY*rand+40)
    for e,n,r in WEG: gut&=(np.hypot(gx-e,gy-n)>r)
    m,npx,Z,FF=mittel(L,N,kasten,B); NN=N*np.where(N[:,2:]<0,-1,1); print("geladen",L.n,int(gut.sum()),"Gebäude",round(time.time()-t,1),flush=True)
    # wahre Dachfarbe: Sonne und Himmel des Flugtags herausrechnen
    cs=np.clip(NN@SUN,0,1)[:,None]; sky=(.5+.5*NN[:,2:]); m=np.nan_to_num(m); alb=.60*m/(cs*np.array([1,.98,.95])+sky*np.array([.43,.40,.56])); lum=alb@np.array([.21,.72,.07]); alb*=(np.clip(lum,.035,.34)/np.maximum(lum,1e-4))[:,None]; fak=np.where(m>1e-4,alb/np.maximum(m,1e-4),1.)
    x0,y0,x1,y1=kasten; M=Netz(); zg=np.full(ng,9e9); 
    for i in np.nonzero(L.art==2)[0]: zg[L.geb[i]]=min(zg[L.geb[i]],L.P[i][:,2].min())
    dach=[[] for _ in range(ng)]; wand=[[] for _ in range(ng)]
    for i in range(L.n):
        if not gut[L.geb[i]]: continue
        (dach if L.art[i]==1 else wand if L.art[i]==0 else [[]]*ng)[L.geb[i]].append(i)
    H,W=Z.shape; res=.2
    def hoehe(e,n):   # Dachhöhe eines Nachbarn an der Stelle
        c=((np.asarray(e)-x0)/res).astype(int);r=((y1-np.asarray(n))/res).astype(int); ok=(c>=0)&(c<W)&(r>=0)&(r<H); return np.where(ok,Z[np.clip(r,0,H-1),np.clip(c,0,W-1)],-1e9)
    zaehl=dict(fenster=0,gauben=0,kamine=0)
    for g in np.nonzero(gut)[0]:
        if not wand[g] or not dach[g]: continue
        z0=zg[g] if zg[g]<1e8 else min(L.P[i][:,2].min() for i in wand[g]); zuf=float(R.random()); nah=GY[g]<nahb; steil=[i for i in dach[g] if NN[i,2]<.96]; dz=[L.P[i][:,2].min() for i in steil if npx[i]>40] or [L.P[i][:,2].min() for i in dach[g]]; ze=float(np.median(dz)); 
        hoch=ze-z0; ns=max(1,int(round((hoch-.6)/3.55))); fh=(hoch-.45)/ns; alt=R.random()<.68; pc=hexlin(PUTZ[int(R.integers(len(PUTZ)))])*R.uniform(.62,.86); ach=R.uniform(2.5,3.3); fb=R.uniform(.98,1.22) if alt else R.uniform(1.25,1.7); fhh=min(fh*.62,R.uniform(1.75,2.1)) if alt else min(fh*.5,R.uniform(1.35,1.6)); br=fh*.27 if alt else fh*.31; rah=np.array([.62,.60,.55]) if R.random()<.85 else np.array([.16,.13,.10]); fasche=pc*.4+.36
        if hoch>34 or len(dach[g])>90: alt=False
        for i in wand[g]:
            q=L.P[i]; n=N[i]; 
            if abs(n[2])>.3: continue
            nl=n[:2]@rv,n[:2]@dv; vorn=nl[1]<.25   # nur Wände, die man sehen kann
            lq=lokal(q)
            if not vorn and GY[g]<2500: M.fl(lq,"wand",zuf,pc); continue
            u=np.array([-n[1],n[0]]); u/=max(np.linalg.norm(u),1e-9); s=q[:,:2]@u; s0,s1=s.min(),s.max(); le=s1-s0; zt,zb=q[:,2].max(),q[:,2].min(); mi=q[:,:2].mean(0)
            M.fl(lq,"wand",zuf,pc,np.stack([s-s0,q[:,2]-z0],-1))
            if le<1.6 or zt-zb<2 : continue
            # Brandwand? Steht unten ein Nachbar an, bleibt die Wand ohne Fenster
            aus_=mi+n[:2]/max(np.linalg.norm(n[:2]),1e-9)*.8; nb=hoehe(np.array([aus_[0]]+[aus_[0]+u[0]*le*k for k in(-.3,.3)]),np.array([aus_[1]]+[aus_[1]+u[1]*le*k for k in(-.3,.3)])); nz=np.sort(nb)[1]; brand=nz>z0+4
            nn=np.array([n[0],n[1],0])/max(np.linalg.norm(n[:2]),1e-9); nlo=np.array([nn[:2]@rv,nn[:2]@dv,0]); ul=np.array([u@rv,u@dv,0]); basis=mi-u*(mi@u)   # Punkt mit s=0 auf der Wand
            def pt(ss,zz,ab): p=basis+u*ss+nn[:2]*ab; k=p-C0; return np.array([k@rv,k@dv,zz-ZREF])
            traufe=abs(zt-ze)<1.2 or (np.sum(np.abs(q[:,2]-zt)<.15)>=2)
            if nah and traufe and not brand and le>2:   # Traufgesims und Rinne
                a=pt(s0,zt-.42,0); M.kasten(a,ul*le,nlo*.30,[0,0,.30],"gesims",zuf,pc*.55+.24,True); a=pt(s0-.05,zt-.12,0); M.kasten(a,ul*(le+.1),nlo*.48,[0,0,.16],"rinne",zuf,(.16,.13,.11) if R.random()<.7 else (.22,.34,.30),True)
            if brand: 
                if R.random()<.8: continue
            na=max(1,int((le-.5)//ach)); 
            if le<ach: na=1
            ab=le/na; eb=[]
            for k in range(ns+4):
                zf=z0+k*fh+br; 
                if zf+fhh>zt-.25: break
                if nah and k<1 and hoch>9: continue
                eb.append(zf)
            if not eb: continue
            if GY[g]>2200: eb=eb[-3:]
            S,Zf=np.meshgrid(s0+ab*(np.arange(na)+.5),np.array(eb)); S=S.ravel();Zf=Zf.ravel(); pg=np.stack([s,q[:,2]],-1); ok=innen(pg,S-fb/2-.25,Zf-.1)&innen(pg,S+fb/2+.25,Zf-.1)&innen(pg,S-fb/2-.2,Zf+fhh+.2)&innen(pg,S+fb/2+.2,Zf+fhh+.2)
            if brand: ok&=Zf>nz+.8
            S=S[ok];Zf=Zf[ok]; nf=len(S)
            if not nf: continue
            zaehl["fenster"]+=nf; zf=R.random(nf)
            def rechteck(a,b,c,d,abst):   # s-Versatz a..b, z-Versatz c..d, Abstand vor der Wand
                E=[]
                for (ds,dz_) in((a,c),(b,c),(b,d),(a,d)):
                    P=(basis+nn[:2]*abst)[None]+u[None]*(S+ds)[:,None]; k=P-C0; E.append(np.stack([k@rv,k@dv,Zf+dz_-ZREF],-1))
                Q=np.stack(E,1); 
                return Q if np.dot(np.cross(Q[0,1]-Q[0,0],Q[0,2]-Q[0,1]),nlo)>0 else Q[:,::-1]
            uvq=np.tile(np.array([[0,0],[1,0],[1,1],[0,1]],np.float32),(nf,1,1)); fl=rechteck(-fb/2,fb/2,0,fhh,.03); 
            if np.dot(np.cross(rechteck(-1,1,0,1,0)[0,1]-rechteck(-1,1,0,1,0)[0,0],[0,0,1]),nlo)<0: pass
            M.viele(fl,"glas",zf,rah,uvq)
            if nah and fein:   # Leibung/Fasche als flacher Rahmen, Sohlbank, Verdachung
                def leiste(a,b,c,d,t0,t1,mat,col):
                    v=rechteck(a,b,c,d,t1); M.viele(v,mat,zuf,col); o=np.stack([rechteck(a,b,d,d,t0)[:,0],rechteck(a,b,d,d,t0)[:,1],rechteck(a,b,d,d,t1)[:,1],rechteck(a,b,d,d,t1)[:,0]],1); M.viele(o,mat,zuf,col); w=np.stack([rechteck(a,b,c,c,t0)[:,0],rechteck(a,b,c,c,t0)[:,1],rechteck(a,b,c,c,t1)[:,1],rechteck(a,b,c,c,t1)[:,0]],1); M.viele(w,mat,zuf,col)
                r=.16 if alt else .07; vo=.13
                leiste(-fb/2-r,-fb/2,-.02,fhh+r,.0,vo,"putz2",fasche); leiste(fb/2,fb/2+r,-.02,fhh+r,.0,vo,"putz2",fasche); leiste(-fb/2,fb/2,fhh,fhh+r,.0,vo,"putz2",fasche); leiste(-fb/2-r-.05,fb/2+r+.05,-.16,-.02,.0,.24,"putz2",fasche*.9)
                if alt and zuf<.55: leiste(-fb/2-r-.08,fb/2+r+.08,fhh+r+.10,fhh+r+.26,.0,.26,"putz2",fasche*.95)
        # Dach
        for i in dach[g]:
            q=L.P[i]; lq=lokal(q); uv=np.stack([(q[:,0]-x0)/(x1-x0),(q[:,1]-y0)/(y1-y0)],-1); n=NN[i]; mat="dach" if n[2]<.985 else "flach"
            if npx[i]<12: c=np.array([.18,.10,.08]); f=(1,1,1); M.fl(lq,"dachu",zuf,c); 
            else: M.fl(lq,mat,zuf,fak[i],uv)
            if not nah or n[2]>.93 or n[2]<.12 or npx[i]<600: continue
            nh=np.linalg.norm(n[:2]); d=n[:2]/nh; e=np.array([-d[1],d[0]]); st=nh/n[2]; pm=q.mean(0); su=(q[:,:2]-pm[:2])@e; sd=(q[:,:2]-pm[:2])@d; dl=np.array([d@rv,d@dv,0]); el=np.array([e@rv,e@dv,0]); zebene=lambda a,b: pm[2]-b*st; ob=np.stack([su,sd],-1); breit=su.max()-su.min(); lang=(sd.max()-sd.min()); lum=alb[i]@np.array([.21,.72,.07])
            def ort(a,b,zz): p=pm[:2]+e*a+d*b; k=p-C0; return np.array([k@rv,k@dv,zz-ZREF])
            pit=math.degrees(math.atan(st))
            # Gauben: echte Lage aus dem Oberflächenmodell, sonst regelmäßige Reihe
            if 27<pit<80 and breit>4 and lang>2.6 and dl[1]<.55 and fein:
                gu=[]; 
                h_=1.55 if pit<62 else 1.7; tief=h_/st; w_=R.uniform(1.15,1.55); 
                for a in np.arange(su.min()+1.4,su.max()-1.2,.4):
                    for b in np.arange(sd.min()+tief+.5,sd.max()-.5,.5):
                        if not innen(ob,np.array([a]),np.array([b]))[0]: continue
                        p=pm[:2]+e*a+d*b; c=int((p[0]-E0)/.2);r_=int((N1-p[1])/.2)
                        if 4<c<14995 and 4<r_<19995: gu.append((float(D[r_-1:r_+2,c-1:c+2].mean()-zebene(a,b)),a,b))
                reihe=[]
                if len(gu)>6:
                    gu=np.array(gu); hp=gu[:,0]-np.median(gu[:,0]); 
                    for j in np.argsort(-hp):
                        if hp[j]<.24: break
                        if all(abs(gu[j,1]-a)>w_+.9 or abs(gu[j,2]-b)>tief+1.2 for a,b in reihe): reihe.append((gu[j,1],gu[j,2]))
                        if len(reihe)>breit/2.4: break
                    if len(reihe)>=2: bm=np.median([b for _,b in reihe]); reihe=[(a,b if abs(b-bm)>1.2 else bm) for a,b in reihe]
                if len(reihe)<2 and breit>7 and lang>4 and R.random()<.55:
                    k=int(breit//R.uniform(3.2,4.6)); bb=sd.max()-R.uniform(1.,1.9); reihe=[(su.min()+breit*(j+.5)/k,bb) for j in range(k)]
                typ=int(R.integers(3)); cb=pc*.9 if R.random()<.6 else (np.array([.20,.30,.26]) if R.random()<.5 else np.array([.15,.12,.11])); dc=alb[i]*R.uniform(.75,.95)
                for a,b in reihe:
                    if not(innen(ob,np.array([a-w_/2-.2,a+w_/2+.2]),np.array([b,b])).all() and innen(ob,np.array([a]),np.array([b-tief-.3]))[0]): continue
                    zaehl["gauben"]+=1; zb=zebene(a,b)-.05; zo=zb+h_; tf=(h_+.05)/st
                    A,B_=ort(a-w_/2,b,zb),ort(a+w_/2,b,zb); C_,D_=ort(a+w_/2,b,zo),ort(a-w_/2,b,zo); Eh,Fh=ort(a-w_/2,b-tf,zo),ort(a+w_/2,b-tf,zo); M.fl([A,B_,C_,D_],"putz2",zuf,cb*.8+.08); M.fl([A,D_,Eh],"blech",zuf,cb*.55); M.fl([B_,Fh,C_],"blech",zuf,cb*.55)
                    gl=[ort(a-w_/2+.17,b+.04,zb+.35),ort(a+w_/2-.17,b+.04,zb+.35),ort(a+w_/2-.17,b+.04,zo-.16),ort(a-w_/2+.17,b+.04,zo-.16)]; M.fl(gl,"glas",float(R.random()),rah,[[0,0],[1,0],[1,1],[0,1]]); ue=.18
                    if typ==0:   # Giebelgaube
                        fi=w_/2*.85; tf2=(h_+fi)/st; V=ort(a,b+ue,zo+fi); K_=ort(a,b-tf2,zo+fi); l,r2=ort(a-w_/2-ue,b+ue,zo-ue*.85),ort(a+w_/2+ue,b+ue,zo-ue*.85); lh,rh=ort(a-w_/2-ue,b-tf,zo-ue*.85),ort(a+w_/2+ue,b-tf,zo-ue*.85); M.fl([l,V,K_,lh],"dachu",zuf,dc); M.fl([V,r2,rh,K_],"dachu",zuf,dc); M.fl([D_,C_,ort(a,b,zo+fi*.97)],"putz2",zuf,cb*.8+.08)
                    else:       # Schlepp-/Flachgaube
                        ne=.32 if typ==1 else .06; tz=(h_+.12)/max(st-ne,.2); a1,b1=ort(a-w_/2-ue,b+ue,zo+.04),ort(a+w_/2+ue,b+ue,zo+.04); c1,d1=ort(a+w_/2+ue,b-tz,zo+.04+ne*(tz+ue)),ort(a-w_/2-ue,b-tz,zo+.04+ne*(tz+ue)); M.fl([a1,b1,c1,d1],"dachu" if typ==1 else "blech",zuf,dc if typ==1 else cb*.6); M.fl([ort(a-w_/2-ue,b+ue,zo-.14),ort(a+w_/2+ue,b+ue,zo-.14),b1,a1],"blech",zuf,cb*.5)
            # Kamine nahe am First
            if 12<pit<72 and npx[i]>900:
                nk=min(5,int(R.poisson(breit/11.)))
                for _ in range(nk):
                    a=R.uniform(su.min()+.8,su.max()-.8); b=sd.min()+R.uniform(.4,max(.45,min(3.,lang*.5))); 
                    if not innen(ob,np.array([a-.5,a+.5]),np.array([b,b])).all(): continue
                    w1,w2=R.uniform(.5,.75),R.choice([.6,.9,1.4,2.1],p=[.35,.3,.25,.1]); zo=min(zebene(a,sd.min())+R.uniform(.5,1.2),zebene(a,b)+3.); col=np.array([.42,.36,.29])*R.uniform(.6,1.1) if R.random()<.62 else np.array([.27,.12,.08])*R.uniform(.7,1.2); o=ort(a-w2/2,b-w1/2,zebene(a,b)-1.); M.kasten(o,el*w2,dl*w1,[0,0,zo-zebene(a,b)+1.],"kamin",zuf,col); o=ort(a-w2/2-.07,b-w1/2-.07,zo); M.kasten(o,el*(w2+.14),dl*(w1+.14),[0,0,.13],"kamin",zuf,col*.6,True); zaehl["kamine"]+=1
                    if R.random()<.5:
                        for k in range(max(1,int(w2/.5))): o=ort(a-w2/2+.12+k*.45,b-.1,zo+.1); M.kasten(o,el*.2,dl*.2,[0,0,R.uniform(.3,.6)],"blech",zuf,(.2,.19,.18))
        # First- und Gratziegel
        if nah:
            kan={}
            for i in steil:
                q=L.P[i]; 
                for a,b in zip(q,np.roll(q,-1,0)): kan.setdefault(tuple(sorted((tuple(np.round(a,1)),tuple(np.round(b,1))))),[]).append((i,a,b))
            for kk,ll in kan.items():
                if len(ll)!=2: continue
                (i,a,b),(j,_,_)=ll; le=np.linalg.norm(b-a)
                if le<1.5: continue
                mi=(a+b)/2; ci,cj=L.P[i].mean(0),L.P[j].mean(0)
                if (NN[i]@(cj-mi))<-.2:   # gewölbt nach außen
                    ax=(b-a)/le; hr=np.cross(ax,[0,0,1.]); nh=np.linalg.norm(hr)
                    if nh<.3: continue
                    hr=hr/nh*.15; up=np.array([0,0,.11]); P=[a-hr-up*.3,b-hr-up*.3,b+up,a+up]; Q=[a+up,b+up,b+hr-up*.3,a+hr-up*.3]; cc=np.clip(alb[i]*1.18+.01,0,.5) if npx[i]>12 else (.2,.1,.08); M.fl(lokal(np.array(P)),"dachu",zuf,cc); M.fl(lokal(np.array(Q)),"dachu",zuf,cc)
    r=M.fertig(); np.savez(datei,**r); print(datei,"Flächen",len(r["g"]),zaehl,round(time.time()-t,1),"s",flush=True)
if __name__=="__main__":
    if sys.argv[1]=="gml":
        for f in sys.argv[2:]: einlesen(f)
    if sys.argv[1]=="nah": baue((691000,5333500,692200,5334780),430,1700,.29,zw("stadt_nah.npz"))
    if sys.argv[1]=="mitte": baue((690000,5332000,692400,5333900),1700,4200,.29,zw("stadt_mitte.npz"),nahb=0,fein=False)
