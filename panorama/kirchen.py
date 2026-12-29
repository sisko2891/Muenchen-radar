# 4. Kirchen rechnen (eigene Ebene, Schattenseiten aufgehellt): python kirchen.py tag morgen abend grau nacht → zwischen/kir_<zeit>.exr,
#    dazu zwischen/uhren.json: Mitte und Maße der sichtbaren Turmuhren für die Zeiger in index.html (#pano .zs/.zm)
from aufbau import *
from wege import zw
import json, math, mathutils
M,O=bau(("kir",)); json.dump([u for u in uhren(O) if u[3]>0],open(zw("uhren.json"),"w"))
SP=int(os.environ.get("SP","64")); K=float(os.environ.get("K","2")); ZU=zw("kir_%s.exr")
def sonne2(name,w,h,farbe):
    d=bpy.data.lights.new(name,"SUN"); o=bpy.data.objects.new(name,d); bpy.context.scene.collection.objects.link(o); d.color=lin(farbe); d.angle=.3; d.use_shadow=False
    a,b=math.radians(w),math.radians(h); v=mathutils.Vector((math.cos(a)*math.cos(b),math.sin(a)*math.cos(b),math.sin(b))); o.rotation_euler=v.to_track_quat("Z","Y").to_euler(); return d
for o in bpy.data.objects:
    if o.name.startswith("flut_f"): o.data.color=lin("#ffdfc0")
L=sonne2("fuell_l",205,25,"#b9cbe8"); R=sonne2("fuell_r",-40,25,"#b9cbe8")
d=bpy.data.lights.new("spalt","POINT"); d.shadow_soft_size=2.5; d.color=lin("#ffb877"); o=bpy.data.objects.new("spalt",d); o.location=(-6.5,-1.,30.); bpy.context.scene.collection.objects.link(o)
F={"tag":(.15,.05,0),"morgen":(.13,.05,0),"abend":(.09,.04,1.6e4),"grau":(.07,.05,0),"nacht":(.02,.012,3.0e4)}
FL={'nacht':.42,'abend':.9}   # nur die Strahler der Frauenkirche: ohne die Häuser davor träfe das volle Flutlicht
for n in sys.argv[1:]:
    g=n=="grau"; licht(n,dict(**({"sonne":("#fff0dc",3.5)} if n=="tag" else {}),d0=3500. if not g else 3100.,boden=.16 if not g else .34)); L.energy,R.energy,d.energy=F[n]
    for o in bpy.data.objects:
        if o.name.startswith('flut_f') and n in FL: o.data.energy*=FL[n]
    if n in("abend","nacht","morgen"): L.color=R.color=lin({"abend":"#a99ccc","nacht":"#8aa4dc","morgen":"#b9b4d8"}[n])
    kamera(400,300,82,S_KIR,HOCH,KIR_MITTE,K); nur(O,"frauen","rat","peter"); rendere(ZU%n,SP)
