# Ebenen rechnen (Blender Cycles, je Ebene eigener Vorgang): python rechnen.py <zeit> [fern nah oly kir] → zwischen/<zeit>_<ebene>.exr
import subprocess,sys,os
from wege import HIER,zw
z=sys.argv[1]; SP=float(os.environ.get("SP","1"))   # SP=.25: weniger Strahlen zum Ausprobieren
for e in sys.argv[2:] or("fern","nah","oly","kir"):
    n=lambda k:str(max(4,int(k*SP))); a=dict(fern=["stadt.py",z,"2","2400","fern",n(32),zw(f"{z}_fern.exr"),"160"],nah=["stadt.py",z,"2","2400","nah",n(40),zw(f"{z}_nah.exr"),"90"],oly=["olympiapark.py",z,"3",n(40),zw(f"{z}_oly.exr")],kir=["kirchen.py",z,"3",n(48),zw(f"{z}_kir.exr")])[e]
    subprocess.run([sys.executable,os.path.join(HIER,a[0]),*a[1:]],check=True)
