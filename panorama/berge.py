# 2. Echte Alpenkette, von der Plattform des Olympiaturms aus gesehen: je Bildpunkt Entfernung, Höhe, Normale → zwischen/berge.npz
import numpy as np, time
from scipy.ndimage import gaussian_filter
from wege import zw
t0=time.time()
A=np.load(zw("dem","alpen.npy")); N,M=A.shape
la0,lo0,h0=48.1745,11.5537,710.; R=6371000.;k=.13
PX,PY=40.,84.            # CSS-Punkte je Grad (quer, hoch) – gut zweifach überhöht
B0,B1=174.,234.; SS=4    # Himmelsrichtungen, Punkte je CSS-Punkt
E0,E1=-0.62,1.18
W=int((B1-B0)*PX*SS); H=int(round((E1-E0)*PY*SS)); print(W,H)
D=np.concatenate([np.arange(9000,40000,60.),np.arange(40000,150000,40.)]).astype(np.float64)
gl=gaussian_filter(A,1.1)
gy,gx=np.gradient(gl); mlat=30.87; mlon=30.87*np.cos(np.radians(47.4)); gx=gx/mlon; gy=-gy/mlat
g2y,g2x=np.gradient(gaussian_filter(A,5)); g2x=g2x/mlon; g2y=-g2y/mlat
glatt=gaussian_filter(A,16); klein=gaussian_filter(A,4)
def bil(F,y,x):
    y0=y.astype(int);x0=x.astype(int);fy=(y-y0).astype(np.float32);fx=(x-x0).astype(np.float32)
    return F[y0,x0]*(1-fy)*(1-fx)+F[y0,x0+1]*(1-fy)*fx+F[y0+1,x0]*fy*(1-fx)+F[y0+1,x0+1]*fy*fx
rows=np.linspace(E1,E0,H)
O={n:np.zeros((H,W),np.float32) for n in("d","z","nx","ny","nz","mx","my","ao","kv","a")}
p=np.radians(la0);d=D/R
for c in range(W):
    b=B0+(c+.5)/(PX*SS); br=np.radians(b)
    la=np.arcsin(np.sin(p)*np.cos(d)+np.cos(p)*np.sin(d)*np.cos(br)); lo=np.radians(lo0)+np.arctan2(np.sin(br)*np.sin(d)*np.cos(p),np.cos(d)-np.sin(p)*np.sin(la))
    la=np.degrees(la);lo=np.degrees(lo)
    y=np.clip((48-la)*3600,0,N-1.001);x=np.clip((lo-10)*3600,0,M-1.001); drin=(la<48)&(la>46)&(lo>10)&(lo<13)
    z=np.where(drin,bil(A,y,x),520.)
    e=np.degrees(np.arctan((z-h0-D*D*(1-k)/(2*R))/D)); m=np.maximum.accumulate(e)
    i=np.searchsorted(m,rows,side="left"); ok=i<len(D); j=np.minimum(i,len(D)-1)
    # zwischen zwei Stützstellen genau treffen (sonst senkrechte Streifen)
    i0=np.maximum(j-1,0); t=np.clip((rows-m[i0])/np.maximum(m[j]-m[i0],1e-9),0,1); t=np.where(m[j]>m[i0],t,1)
    yy=y[i0]*(1-t)+y[j]*t; xx=x[i0]*(1-t)+x[j]*t; dd=D[i0]*(1-t)+D[j]*t
    zz=bil(A,yy,xx); w=np.clip((dd-30000)/40000,0,1)
    sx=bil(gx,yy,xx);sy=bil(gy,yy,xx);n=1/np.sqrt(1+sx*sx+sy*sy)
    O["a"][:,c]=ok;O["d"][:,c]=dd;O["z"][:,c]=np.where(drin[j],zz,520)
    O["nx"][:,c]=-sx*n;O["ny"][:,c]=-sy*n;O["nz"][:,c]=n
    O["mx"][:,c]=-bil(g2x,yy,xx);O["my"][:,c]=-bil(g2y,yy,xx)
    O["ao"][:,c]=zz-bil(glatt,yy,xx); O["kv"][:,c]=zz-bil(klein,yy,xx)
np.savez(zw("berge.npz"),**O); print(time.time()-t0)
