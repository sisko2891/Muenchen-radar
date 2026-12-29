# Kleiner Netz-Baukasten: sammelt Flächen mit Material, UV (Meter bzw. Fenster/Stockwerke) und Zufallswert je Teil
import numpy as np, math
class Netz:
    def __init__(s): s.v=[];s.f=[];s.m=[];s.uv=[];s.z=[];s.w=[];s.T=[(1,0,0,0,0)];s.zuf=.5;s.n=0
    def lage(s,x=0,y=0,z=0,rot=0,sk=1): s.T.append((math.cos(rot)*sk,math.sin(rot)*sk,x,y,z,sk))
    def zurueck(s): s.T.pop()
    def _p(s,p):
        for t in reversed(s.T[1:]):
            c,d,x,y,z,k=t; p=(p[0]*c-p[1]*d+x,p[0]*d+p[1]*c+y,p[2]*k+z)
        return p
    def fl(s,pts,mat,uv=None,glatt=False):
        i=len(s.v); s.v+= [s._p(p) for p in pts]; s.f.append(tuple(range(i,i+len(pts)))); s.m.append(mat); s.z.append(s.zuf); s.w.append(glatt)
        s.uv+= uv if uv else [(p[0]+p[1],p[2]) for p in pts]
    def kasten(s,x0,x1,y0,y1,z0,z1,mat,oben=None,uvw=None):
        o=oben or mat
        def wand(a,b,l):
            u=uvw(l,z1-z0) if uvw else (l,z1-z0); s.fl([(*a,z0),(*b,z0),(*b,z1),(*a,z1)],mat,[(0,0),(u[0],0),(u[0],u[1]),(0,u[1])])
        wand((x0,y0),(x1,y0),x1-x0);wand((x1,y0),(x1,y1),y1-y0);wand((x1,y1),(x0,y1),x1-x0);wand((x0,y1),(x0,y0),y1-y0)
        s.fl([(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)],o)
    def ring(s,r,z0,z1,mat,cx=0,cy=0): s.kasten(cx-r,cx+r,cy-r,cy+r,z0,z1,mat)
    def dreh(s,prof,n,mat,cx=0,cy=0,dreh=None,glatt=True,sx=1,sy=1):
        """Drehkörper: prof=[(r,z)…]; dreh: Startwinkel (Kanten statt Ecken nach vorn: pi/n)"""
        a0=math.pi/n if dreh is None else dreh; w=[a0+2*math.pi*i/n for i in range(n)]
        for (r0,z0),(r1,z1) in zip(prof,prof[1:]):
            for i in range(n):
                a,b=w[i],w[(i+1)%n]
                P=[(cx+r0*math.cos(a)*sx,cy+r0*math.sin(a)*sy,z0),(cx+r0*math.cos(b)*sx,cy+r0*math.sin(b)*sy,z0),(cx+r1*math.cos(b)*sx,cy+r1*math.sin(b)*sy,z1),(cx+r1*math.cos(a)*sx,cy+r1*math.sin(a)*sy,z1)]
                if r0<1e-6: P=[P[0],P[2],P[3]]
                elif r1<1e-6: P=P[:3]
                s.fl(P,mat,[(i,p[2]) for p in P],glatt)
    def eck(s,r_in,z0,z1,n,mat,cx=0,cy=0): # Vieleck mit Flächen nach vorn, r_in = Abstand Mitte–Fläche
        r=r_in/math.cos(math.pi/n); s.dreh([(r,z0),(r,z1),(0,z1)],n,mat,cx,cy,glatt=False)
    def kugel(s,cx,cy,cz,r,mat,n=14):
        s.dreh([(r*math.sin(math.pi*i/n),cz-r*math.cos(math.pi*i/n)) for i in range(n+1)],n*2,mat,cx,cy)
    def auf(s,o,r,h,pts,mat,ab=.05):
        """Fläche auf einer senkrechten Wand: o=(x,y) Wandpunkt, r=(rx,ry) Laufrichtung, h=(nx,ny) nach außen; pts=(seitlich,hoch)"""
        P=[(o[0]+r[0]*a+h[0]*ab,o[1]+r[1]*a+h[1]*ab,b) for a,b in pts]; s.fl(P,mat,[(a,b) for a,b in pts])
def spitz(b,z0,z1,m=0,k=7):  # Spitzbogen: Breite b, von z0 bis Scheitel z1, Mitte m
    h=b*.87; zk=z1-h; P=[(m-b/2,z0),(m+b/2,z0)]
    for i in range(k+1): a=math.radians(60)*i/k; P.append((m-b/2+b*math.cos(a),zk+b*math.sin(a)))
    for i in range(k-1,-1,-1): a=math.radians(60)*i/k; P.append((m+b/2-b*math.cos(a),zk+b*math.sin(a)))
    return P
def rund(b,z0,z1,m=0,k=10):
    r=b/2; zk=z1-r; P=[(m-r,z0),(m+r,z0)]
    for i in range(k+1): a=math.pi*i/k; P.append((m+r*math.cos(a),zk+r*math.sin(a)))
    return P
def kreis(r,z,m=0,n=28): return [(m+r*math.cos(2*math.pi*i/n),z+r*math.sin(2*math.pi*i/n)) for i in range(n)]
