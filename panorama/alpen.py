# Alpen: Blick vom Olympiaturm (Höhendaten) mit den Farben eines Satellitenbilds, Sonne, Schatten und Dunst je Tageszeit
# python alpen.py geo → zwischen/alpen_geo.npz (je Bildpunkt Entfernung, Ort, Höhe, Neigung) · python alpen.py <zeit…> → zwischen/alpen_<zeit>.npy
import numpy as np,sys,time
from scipy.ndimage import gaussian_filter
from pyproj import Transformer
from wege import zw
def geo(C=206.1,W=2400,PX=78.54,PY=78.54,SS=2):   # Mitte (°), Breite (CSS-Punkte), Punkte je Grad quer und hoch, Überabtastung
    A=np.load(zw("alpen_dem.npy")).astype(np.float32); N,M=A.shape   # 46–48° N, 10–13° O, 1″
    la0,lo0,h0=48.1745,11.5537,705.; R=6371000.; k=.13
    K=2*SS; w=W*K; E0,E1=-.35,1.45; h=int(round((E1-E0)*PY*K)); az=C+((np.arange(w)+.5)/K-W/2)/PX; el=E1-(np.arange(h)+.5)/K/PY
    D=np.concatenate([np.arange(18000,45000,45.),np.arange(45000,125000,28.)]).astype(np.float64)
    def bil(F,y,x):
        y=np.clip(y,0,N-1.001);x=np.clip(x,0,M-1.001); y0=y.astype(np.int32);x0=x.astype(np.int32);fy=(y-y0).astype(np.float32);fx=(x-x0).astype(np.float32)
        return F[y0,x0]*(1-fy)*(1-fx)+F[y0,x0+1]*(1-fy)*fx+F[y0+1,x0]*fy*(1-fx)+F[y0+1,x0+1]*fy*fx
    p=np.radians(la0); d=D/R; dist=np.full((h,w),np.nan,np.float32); lat=np.zeros((h,w),np.float64); lon=np.zeros((h,w),np.float64)
    krumm=D*D*(1-k)/(2*R)
    for c in range(w):
        br=np.radians(az[c]); la=np.arcsin(np.sin(p)*np.cos(d)+np.cos(p)*np.sin(d)*np.cos(br)); lo=np.radians(lo0)+np.arctan2(np.sin(br)*np.sin(d)*np.cos(p),np.cos(d)-np.sin(p)*np.sin(la)); la=np.degrees(la); lo=np.degrees(lo)
        z=np.where(la<48,bil(A,(48-la)*3600,(lo-10)*3600),520.); e=np.degrees(np.arctan((z-h0-krumm)/D)); m=np.maximum.accumulate(e)
        i=np.searchsorted(m,el,side="left"); ok=i<len(D); j=np.minimum(i,len(D)-1); i0=np.maximum(j-1,0); t=np.clip((el-m[i0])/np.maximum(m[j]-m[i0],1e-9),0,1)
        dist[:,c]=np.where(ok,D[i0]*(1-t)+D[j]*t,np.nan); lat[:,c]=la[i0]*(1-t)+la[j]*t; lon[:,c]=lo[i0]*(1-t)+lo[j]*t
    yy,xx=(48-lat)*3600,(lon-10)*3600; z=bil(A,yy,xx)
    mlat=30.87; mlon=30.87*np.cos(np.radians(47.5)); gy,gx=np.gradient(A); gx/=mlon; gy/=-mlat; sx,sy=bil(gx,yy,xx),bil(gy,yy,xx); n=1/np.sqrt(1+sx*sx+sy*sy)
    E,NN=Transformer.from_crs(4326,32632,always_xy=True).transform(lon,lat)
    np.savez(zw("alpen_geo.npz"),d=dist,E=E.astype(np.float32),N=(NN-5.2e6).astype(np.float32),z=z.astype(np.float32),nx=(-sx*n).astype(np.float32),ny=(-sy*n).astype(np.float32),nz=n.astype(np.float32),yy=yy.astype(np.float32),xx=xx.astype(np.float32),az=az,el=el)
lin=lambda h:np.array([(lambda c:c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4)(int(h[i:i+2],16)/255) for i in(1,3,5)],np.float32)
class Satellit:
    def __init__(s): s.a=np.load(zw("s2.npy"),mmap_mode="r"); s.g=np.load(zw("s2_geo.npy"))
    def an(s,E,N):   # E,N in m (N ohne 5.2e6)
        c=(E-s.g[0])/s.g[2]-.5; r=(N+5.2e6-s.g[1])/s.g[3]-.5; H,W,_=s.a.shape; c=np.clip(np.nan_to_num(c),0,W-1.01);r=np.clip(np.nan_to_num(r),0,H-1.01)
        c0=c.astype(np.int32);r0=r.astype(np.int32);fc=(c-c0)[...,None].astype(np.float32);fr=(r-r0)[...,None].astype(np.float32); q=lambda y,x:s.a[y,x].astype(np.float32)
        return (q(r0,c0)*(1-fr)*(1-fc)+q(r0,c0+1)*(1-fr)*fc+q(r0+1,c0)*fr*(1-fc)+q(r0+1,c0+1)*fr*fc)/1e4
def richtung(az,h): a,b=np.radians(az),np.radians(h); return np.array([np.sin(a)*np.cos(b),np.cos(a)*np.cos(b),np.sin(b)],np.float32)   # Ost, Nord, oben
_A=None
def dem():
    global _A
    if _A is None: _A=np.load(zw("alpen_dem.npy")).astype(np.float32)
    return _A
def schatten(G,az,h,weich=1.2):
    A=dem(); l=richtung(az,h); s=np.concatenate([np.arange(40,1200,45.),np.geomspace(1200,16000,46)]); mlat=30.87;mlon=30.87*np.cos(np.radians(47.5)); ok=~np.isnan(G["d"]); yy,xx,z=G["yy"][ok],G["xx"][ok],G["z"][ok]; m=np.full(z.shape,9.,np.float32)
    hk=np.hypot(l[0],l[1]); th=np.tan(np.radians(h))
    for q in s:
        y=yy-l[1]/hk*q/mlat; x=xx+l[0]/hk*q/mlon; zz=A[np.clip(y+.5,0,A.shape[0]-1).astype(np.int32),np.clip(x+.5,0,A.shape[1]-1).astype(np.int32)]; m=np.minimum(m,np.degrees(np.arctan(th))-np.degrees(np.arctan((zz-z-6)/q)))
    o=np.zeros(G["d"].shape,np.float32); o[ok]=np.clip(m/weich+.5,0,1); return o
def nl(G,l): return np.clip(G["nx"]*l[0]+G["ny"]*l[1]+G["nz"]*l[2],0,1)
Q={
 "tag":   dict(az=84,h=31,sonne=("#fff0dc",2.5),himmel=("#a3bbdb",.60),luft="#9fbcd8",k=.40,tal=.5),
 "abend": dict(az=300,h=7.5,sonne=("#ff9458",2.9),himmel=("#8a88bd",.42),luft="#c9958c",k=.40,tal=.6),
 "morgen":dict(az=88,h=10,sonne=("#ffab84",2.8),himmel=("#8d9fd8",.50),luft="#d3a9b0",k=.40,tal=.6),
 "nacht": dict(az=120,h=42,sonne=("#a9c0f2",.10),himmel=("#5674b4",.050),luft="#1b2a50",k=.42,tal=.5),
}
def faerbe(G,n):
    q=Q[n]; ok=~np.isnan(G["d"]); c=Satellit().an(G["E"],G["N"]); c=np.clip(c,.004,1.05); l=richtung(q["az"],q["h"]); s=schatten(G,q["az"],q["h"]); ci=np.clip(nl(G,l),0,1)*s; offen=.55+.45*G["nz"]
    b=c*(lin(q["sonne"][0])*q["sonne"][1]*ci[...,None]+lin(q["himmel"][0])*q["himmel"][1]*offen[...,None])
    d=np.nan_to_num(G["d"],nan=1e5); z=np.nan_to_num(G["z"],nan=600.); hm=np.exp(-np.clip((z+700)/2-600,0,None)/8000.); beta=np.array([5.8e-6,13.5e-6,30e-6],np.float32)*q["k"]; mie=np.array([1.,1.05,1.12],np.float32)*2.4e-6*q["k"]*1.6
    T=np.exp(-(beta+mie)*(d*hm)[...,None]); tal=np.exp(-np.clip(z-640,0,None)/300.)[...,None]*q["tal"]*np.clip((d-20000)/40000,0,1)[...,None]; T=T*(1-tal); r=b*T+lin(q["luft"])*(1-T); return r,ok
def halb(a): h,w=a.shape[0]//2*2,a.shape[1]//2*2; a=a[:h,:w]; return (a[::2,::2]+a[1::2,::2]+a[::2,1::2]+a[1::2,1::2])/4
if __name__=="__main__":
    if sys.argv[1:]==["geo"]: geo(); sys.exit()
    G=dict(np.load(zw("alpen_geo.npz")))
    for n in sys.argv[1:]:   # doppelt fein rechnen, flächentreu verkleinern, Grate leicht schärfen
        r,ok=faerbe(G,n); a=halb(np.concatenate([r*ok[...,None],ok[...,None].astype(np.float32)],-1).astype(np.float32)); l=a[...,:3]@np.array([.25,.65,.1],np.float32); u=gaussian_filter(l,5); f=np.clip(1+.35*(l-u)/np.maximum(u,.02),.6,1.5)[...,None]; a[...,:3]*=np.where(a[...,3:]>.98,f,1); np.save(zw(f"alpen_{n}.npy"),a.astype(np.float32)); print(n,a.shape,flush=True)
