"""One-time NOAA ETOPO subset import, no scheduled requests."""
import csv, urllib.request, io, json, gzip, base64, struct, hashlib
from pathlib import Path
url="https://oceanwatch.pifsc.noaa.gov/erddap/griddap/ETOPO_2022_v1_60s.csv?z%5B(18):1:(30)%5D%5B(114):1:(127)%5D"
def main():
    cells={}
    for south in range(18,30):
        u=url.replace('(18):1:(30)',f'({south}):1:({south+1})')
        with urllib.request.urlopen(u,timeout=30) as r:
            raw=r.read(3000001)
        assert len(raw)<3000001
        rows=list(csv.reader(io.StringIO(raw.decode())))
        assert rows[0][:2]==['latitude','longitude'],rows[0]
        cells.update({(float(y),float(x)):float(z) for y,x,z in rows[2:]})
    ys=sorted({y for y,x in cells},reverse=True);xs=sorted({x for y,x in cells})
    assert len(ys)>700 and len(xs)>760 and len(cells)==len(ys)*len(xs)
    assert abs(ys[0]-ys[-1]- (len(ys)-1)/60)<.001
    assert abs(xs[-1]-xs[0]- (len(xs)-1)/60)<.001
    vals=[round(cells[y,x]) for y in ys for x in xs]
    assert max(vals)>3000 and min(vals)<-1000 and min(vals)>=-12000 and max(vals)<=9000
    def at(y,x):return vals[round((ys[0]-y)*60)*len(xs)+round((x-xs[0])*60)]
    assert at(23.47,120.96)>2000
    assert at(24.15,120.67)<500
    assert at(23.5,123)<0
    print('DEM_TAIWAN_CHECK',at(23.47,120.96),at(24.15,120.67),at(23.5,123))
    packed=struct.pack("<"+"h"*len(vals),*vals)
    out=dict(source="NOAA ETOPO 2022 60s CC0 DOI 10.25921/fd45-gt74",west=xs[0],north=ys[0],step=1/60,width=len(xs),height=len(ys),encoding="gzip-int16le-base64",payload=base64.b64encode(gzip.compress(packed,mtime=0)).decode(),sha256=hashlib.sha256(packed).hexdigest())
    p=Path("frontend/terrain/dem.json");p.write_text(json.dumps(out,separators=(",",":")))
    assert p.stat().st_size<3000000
    print("DEM_IMPORT",len(vals),min(vals),max(vals),p.stat().st_size)
if __name__=="__main__":main()
