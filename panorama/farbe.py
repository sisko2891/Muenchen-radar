# Farben: Umrechnung sRGB ↔ linear, Verläufe und die Tageszeiten der Alpen
import numpy as np
def lin(h):
    v=np.array([int(h[i:i+2],16)/255 for i in(1,3,5)],np.float64)
    return np.where(v<=.04045,v/12.92,((v+.055)/1.055)**2.4).astype(np.float32)
def srgb(x):
    x=np.clip(x,0,1); return np.where(x<=.0031308,x*12.92,1.055*np.power(np.maximum(x,1e-9),1/2.4)-.055)
def verlauf(stufen,t):
    """Farbverlauf in Oklab-naher Mischung: stufen=[(ort,hex)…], t=Feld 0…1 → linear"""
    o=np.array([s[0] for s in stufen]); f=np.array([lin(s[1])**(1/2.2) for s in stufen])
    return np.stack([np.interp(t,o,f[:,i]) for i in range(3)],-1).astype(np.float32)**2.2
# Tageszeiten: sonne=(Himmelsrichtung, Höhe), sf=Sonnenfarbe×Stärke, hf=Himmelslicht, dunst=Dunstfarbe hinten, weite=Sichtweite (m)
P={
 "tag":   dict(sonne=(118,34),sf=lin("#fff1dc")*1.45,hf=lin("#6f93c4")*.60,dunst=lin("#547aa4"),nah=lin("#4b6f97"),weite=100e3,
               himmel=[(0,"#0a1120"),(.26,"#0d1a33"),(.50,"#163154"),(.70,"#295179"),(.84,"#44739b"),(.94,"#6893b4"),(1,"#84aac5")]),
 "morgen":dict(sonne=(112,9),sf=lin("#ffb994")*1.75,hf=lin("#6d7fae")*.50,dunst=lin("#77809f"),nah=lin("#6a728f"),weite=92e3,
               himmel=[(0,"#0a1120"),(.26,"#101a34"),(.50,"#22335a"),(.70,"#475a80"),(.84,"#7d8099"),(.94,"#b79b9a"),(1,"#d8b29c")]),
 "abend": dict(sonne=(262,6),sf=lin("#ff9d72")*1.7,hf=lin("#5d679a")*.46,dunst=lin("#5b5474"),nah=lin("#4e4a68"),weite=92e3,
               himmel=[(0,"#090f1e"),(.26,"#0f1730"),(.50,"#1f2749"),(.70,"#3d3c62"),(.84,"#6d5774"),(.94,"#a7766f"),(1,"#cf9672")]),
 "grau":  dict(sonne=(180,60),sf=lin("#cfd8e2")*.35,hf=lin("#a9b6c4")*.45,dunst=lin("#5d6a78"),nah=lin("#5d6a78"),weite=22e3,
               himmel=[(0,"#0c121c"),(.26,"#131b28"),(.50,"#222d3c"),(.70,"#364353"),(.84,"#4a5867"),(.94,"#5b6876"),(1,"#66737f")]),
 "nacht": dict(sonne=(215,38),sf=lin("#b4c8ee")*.17,hf=lin("#3f5585")*.13,dunst=lin("#18243f"),nah=lin("#1a2642"),weite=80e3,
               himmel=[(0,"#060a14"),(.35,"#090f1f"),(.62,"#0e1930"),(.82,"#182643"),(.94,"#283652"),(1,"#404a60")]),
}
