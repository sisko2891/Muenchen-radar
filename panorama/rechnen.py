# 3. Dächer, ferne Stadt und Olympiaturm rechnen: python rechnen.py tag morgen abend grau nacht → zwischen/<ebene>_<zeit>.exr
from aufbau import *
from wege import zw
M,O=bau(("kir","nah","fern","oly"))
SP=int(os.environ.get("SP","64")); K=2
for n in sys.argv[1:]:
    t=time.time(); g=n=="grau"
    licht(n,dict(boden=.24 if not g else .4)); kamera(2400,112,82,S_NAH,HOCH,0,K); nur(O,"nah"); rendere(zw(f"nah_{n}.exr"),SP)
    licht(n); kamera(2400,150,82,S_NAH,HOCH,0,K); nur(O,"fern","theat"); rendere(zw(f"fern_{n}.exr"),SP)
    licht(n,dict(d0=3250.,boden=.3)); kamera(330,300,82,S_OLY,HOCH,(165-52)/S_OLY,K); nur(O,"oly","zelt","baeume"); rendere(zw(f"oly_{n}.exr"),SP)
    print("fertig",n,round(time.time()-t),flush=True)
