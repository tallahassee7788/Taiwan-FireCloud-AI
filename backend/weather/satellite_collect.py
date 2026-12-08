import os, json, hashlib, urllib.request, urllib.parse, pathlib, datetime as dt, xml.etree.ElementTree as ET
from satellite_motion import decode,motion
import cv2
import numpy as np
import math
P=pathlib.Path("frontend/satellite/motion");P.mkdir(parents=True,exist_ok=True)
URL="https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/O-B0033-003.kmz"
def get(url,limit):
    with urllib.request.urlopen(url,timeout=40) as r: data=r.read(limit+1)
    if len(data)>limit: raise ValueError("size limit")
    return data
def metadata():
    key=os.environ["CWA_API_KEY"]
    raw=get("https://opendata.cwa.gov.tw/fileapi/v1/opendataapi/O-B0033-003?"+urllib.parse.urlencode({"Authorization":key,"format":"XML"}),1000000)
    root=ET.fromstring(raw)
    if root.findtext(".//{*}dataid")!="O-B0033-003" or root.findtext(".//{*}ProductURL")!=URL: raise ValueError("metadata identity")
    t=dt.datetime.fromisoformat(root.findtext(".//{*}ObsTime/{*}Datetime").replace("Z","+00:00"))
    if t.tzinfo is None: raise ValueError("timezone")
    return t
def pair_quality(before,after,kml):
    if before!=after or (kml is not None and kml!=before): raise ValueError('timestamp mismatch')
    return 'embedded_confirmed' if kml is not None else 'metadata_bracketed'


def evaluate_advection(a,b,vectors,seconds):
    """Compare frozen prior motion against persistence on identical supported pixels."""
    if a.shape!=(450,650) or b.shape!=a.shape or not 300<=seconds<=4500: return None
    y,x=np.indices(a.shape,dtype=np.float32)
    best=np.full(a.shape,np.inf,dtype=np.float32)
    dx=np.zeros_like(x);dy=np.zeros_like(y)
    for v in vectors[:1000]:
        lat,lon,speed,angle,q=[v[k] for k in ("lat","lon","speed_kmh","direction_deg","quality")]
        if not all(map(math.isfinite,(lat,lon,speed,angle,q))) or not (20<=lat<=29 and 114<=lon<=127 and 1<=speed<=200 and 0<=angle<360 and .6<=q<=1): continue
        cx=(lon-114.01)/.02;cy=(28.99-lat)/.02
        d=2.224*np.hypot(y-cy,(x-cx)*math.cos(math.radians(lat)))
        use=(d<=45)&(d<best)
        best[use]=d[use]
        dx[use]=speed*seconds/3600*math.sin(math.radians(angle))/(2.224*math.cos(math.radians(lat)))
        dy[use]=-speed*seconds/3600*math.cos(math.radians(angle))/2.224
    sx=x-dx;sy=y-dy
    mask=(best<=45)&(sx>=0)&(sx<649)&(sy>=0)&(sy<449)
    n=int(mask.sum())
    if n<100:return None
    predicted=cv2.remap(a.astype(np.float32),sx,sy,cv2.INTER_LINEAR)
    baseline=np.abs(a.astype(np.float32)-b)[mask]
    error=np.abs(predicted-b)[mask]
    p=float(baseline.mean());m=float(error.mean())
    return dict(pixels=n,coverage=n/a.size,persistence_mae=p,advection_mae=m,skill=1-m/p if p>0 else None)

def audit_prior(old,m,frame):
    if not old or old["observation_at"]==m["observation_at"] or old.get("frame_sha256")==m["frame_sha256"]:return
    try:
        j=json.loads((P/"vectors.json").read_text())
        if j.get("algorithm")!="structure_tensor_v1" or j.get("observation_at")!=old["observation_at"]:return
        a=cv2.imread(str(P/"current.png"),0)
        if a is None or hashlib.sha256(a.tobytes()).hexdigest()!=old.get("frame_sha256"):return
        seconds=(dt.datetime.fromisoformat(m["observation_at"])-dt.datetime.fromisoformat(old["observation_at"])).total_seconds()
        metrics=evaluate_advection(a,frame,j["vectors"],seconds)
        if metrics is None:return
        path=P/"validation.json"
        rows=json.loads(path.read_text()).get("samples",[]) if path.exists() else []
        row=dict(origin=old["observation_at"],target=m["observation_at"],seconds=seconds,time_quality="embedded_confirmed" if old.get("verified") and m.get("verified") and j.get("verified") else "metadata_bracketed",**metrics)
        rows=[r for r in rows if (r["origin"],r["target"])!=(row["origin"],row["target"])]
        rows=(rows+[row])[-100:]
        path.write_text(json.dumps(dict(experimental=True,forecast_weight=0,samples=rows)))
        print("ADVECTION_VALIDATION",json.dumps(row))
    except (ValueError,KeyError,TypeError,OSError,cv2.error) as e:
        print("Advection audit skipped:",type(e).__name__)

def run():
    now=dt.datetime.now(dt.timezone.utc)
    t=metadata()
    raw=get(URL,30000000)
    frame,kml=decode(raw)
    quality=pair_quality(t,metadata(),kml)
    verified=quality=='embedded_confirmed'
    age=(now-t).total_seconds()
    if not -60<=age<=3600: raise ValueError("stale metadata")
    digest=hashlib.sha256(raw).hexdigest()
    current=P/"current.json"; previous=P/"previous.json"
    old=json.loads(current.read_text()) if current.exists() else None
    m=dict(observation_at=t.isoformat(),sha256=digest,verified=verified,time_quality=quality,frame_sha256=hashlib.sha256(frame.tobytes()).hexdigest())
    if old and dt.datetime.fromisoformat(old["observation_at"])>=t and old["sha256"]!=digest: raise ValueError("nonmonotonic frame")
    if old and dt.datetime.fromisoformat(old["observation_at"])<t:
        audit_prior(old,m,frame)
    if old and old["sha256"]!=digest and dt.datetime.fromisoformat(old["observation_at"])<t:
        (P/"previous.png").write_bytes((P/"current.png").read_bytes());previous.write_text(json.dumps(old))
    if not old or old["sha256"]!=digest:
        ok,buf=cv2.imencode(".png",frame)
        if not ok: raise ValueError("encode")
        (P/"current.png").write_bytes(buf.tobytes());current.write_text(json.dumps(m))
    else:
        if dt.datetime.fromisoformat(old["observation_at"])==t:
            saved=cv2.imread(str(P/"current.png"),0)
            if saved is None or hashlib.sha256(saved.tobytes()).hexdigest()!=m["frame_sha256"]: raise ValueError("legacy frame integrity")
            current.write_text(json.dumps(m))
        else: m=old
    result=dict(observation_at=m["observation_at"],verified=False,vectors=[],reason="waiting for eligible distinct frame pair")
    if previous.exists():
        p=json.loads(previous.read_text())
        seconds=(dt.datetime.fromisoformat(m["observation_at"])-dt.datetime.fromisoformat(p["observation_at"])).total_seconds()
        result.update(interval_seconds=seconds,previous_observation_at=p["observation_at"])
        if p.get("time_quality") in ("embedded_confirmed","metadata_bracketed") and m.get("time_quality") in ("embedded_confirmed","metadata_bracketed") and p["sha256"]!=m["sha256"] and p.get("frame_sha256")!=m.get("frame_sha256") and 300<=seconds<=4500:
            a=cv2.imread(str(P/"previous.png"),0);b=cv2.imread(str(P/"current.png"),0)
            if a is None or b is None or hashlib.sha256(a.tobytes()).hexdigest()!=p.get("frame_sha256") or hashlib.sha256(b.tobytes()).hexdigest()!=m.get("frame_sha256"): raise ValueError("frame integrity")
            diagnostics={}
            vectors=motion(a,b,seconds,diagnostics,True,"tensor")
            result.update(algorithm="structure_tensor_v1",diagnostics=diagnostics,verified=bool(p["verified"] and m["verified"]),experimental=True,time_quality="metadata_bracketed" if not (p["verified"] and m["verified"]) else "embedded_confirmed",vectors=vectors,interval_seconds=seconds,reason="experimental IR texture motion; not forecast eligible")
    (P/"vectors.json").write_text(json.dumps(result))
    print("Official Datetime:",t.isoformat(),"time quality:",quality,"vectors:",len(result["vectors"]))
if __name__=="__main__":
    try: run()
    except Exception as e:
        (P/"vectors.json").write_text(json.dumps(dict(verified=False,vectors=[],reason=type(e).__name__)))
        raise SystemExit("Satellite collection failed: "+type(e).__name__)
