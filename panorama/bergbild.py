# Alpenkette einfärben: Schnee, Fels und Wald, Sonne und Himmelslicht der Tageszeit, Dunst nach Entfernung (für ausgabe.py)
import numpy as np
from scipy.ndimage import gaussian_filter
from farbe import *
from wege import zw
G=dict(np.load(zw("berge.npz")))
rng=np.random.default_rng(3)
_ra=gaussian_filter(rng.standard_normal(G["z"].shape).astype(np.float32),(1.6,3)); _ra/=_ra.std()
_rb=gaussian_filter(rng.standard_normal(G["z"].shape).astype(np.float32),(5,14)); _rb/=_rb.std()
def berge(p,schnee=1150.):
    d,z,nx,ny,nz=(G[k] for k in("d","z","nx","ny","nz"))
    # Normale: Feinform und Großform gemischt – große Flächen bleiben ruhig, Grate bleiben scharf
    m=1/np.sqrt(1+G["mx"]**2+G["my"]**2); f=.62
    X=nx*f+G["mx"]*m*(1-f);Y=ny*f+G["my"]*m*(1-f);Z=nz*f+m*(1-f); q=1/np.sqrt(X*X+Y*Y+Z*Z); X,Y,Z=X*q,Y*q,Z*q
    az,h=np.radians(p["sonne"][0]),np.radians(p["sonne"][1]); L=np.array([np.sin(az)*np.cos(h),np.cos(az)*np.cos(h),np.sin(h)])
    hoch=np.clip((z-schnee+_rb*90+_ra*45)/650,0,1); hoch=hoch*hoch*(3-2*hoch)
    steil=np.clip((nz-.46+_rb*.03)/.26,0,1)
    baum=np.clip((1750-z+_rb*60)/420,0,1)                       # unter der Baumgrenze liegt der Schnee im Wald: nur halb hell
    s=(hoch*steil*(1-.55*baum))[...,None]
    fels=np.array([.135,.145,.165],np.float32)*(1-baum[...,None])+np.array([.03,.042,.05],np.float32)*baum[...,None]
    alb=fels*(1-s)+np.array([.80,.85,.93],np.float32)*s
    lam=np.clip(X*L[0]+Y*L[1]+Z*L[2]+.04,0,1)[...,None]
    ao=np.clip(.78+G["ao"]/1100+G["kv"]/420,.42,1.2)[...,None]
    c=alb*(lam*p["sf"]*np.clip(ao+.15,0,1.1)+p["hf"]*ao*(.6+.4*Z[...,None]))
    T=np.exp(-np.maximum(d-15e3,0)/p["weite"])[...,None]
    tief=np.clip((1700-z)/1250,0,1)[...,None]; T=T*(1-.62*tief**1.3)
    return c*T+p["dunst"]*(1-T), G["a"]
def runter(x,k):
    H=x.shape[0]//k*k; return x[-H:].reshape(H//k,k,x.shape[1]//k,k,*x.shape[2:]).mean((1,3))
