# Sternenhimmel der klaren Nacht: python sterne.py → img/pano-sterne.webp
import numpy as np
from PIL import Image
from wege import ZIEL
R=np.random.default_rng(21); W,H=2360,1000; a=np.zeros((H,W)); c=np.zeros((H,W,3))+255
for i in range(420):
    x=R.integers(2,W-2); y=int((R.random()**1.25)*(H-6))+2; b=.10+.62*R.random()**4; f=(1-y/H)**.8
    a[y,x]=max(a[y,x],b*f)
    if b>.36:
        for dx,dy in((1,0),(0,1),(-1,0),(0,-1)): a[y+dy,x+dx]=max(a[y+dy,x+dx],b*f*.42)
    if b>.5: c[y-1:y+2,x-1:x+2]=(255,236,214) if R.random()<.5 else (214,228,255)
Image.fromarray(np.dstack([c,a*255]).astype(np.uint8),"RGBA").save(f"{ZIEL}/pano-sterne.webp",quality=80,method=6)
