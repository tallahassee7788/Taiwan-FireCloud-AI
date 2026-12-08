import os, json, hashlib, urllib.request, urllib.parse, pathlib, datetime as dt, xml.etree.ElementTree as ET
from satellite_motion import decode,motion
import cv2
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
def run():
    now=dt.datetime.now(dt.timezone.utc)
    t=metadata()
    raw=get(URL,30000000)
    frame,kml=decode(raw)
    if metadata()!=t or (kml is not None and kml!=t): raise ValueError("timestamp mismatch")
    # Mutable product URL cannot prove image identity without embedded time.
    verified=kml is not None and kml==t
    age=(now-t).total_seconds()
    if not -60<=age<=3600: raise ValueError("stale metadata")
    digest=hashlib.sha256(raw).hexdigest()
    current=P/"current.json"; previous=P/"previous.json"
    old=json.loads(current.read_text()) if current.exists() else None
    m=dict(observation_at=t.isoformat(),sha256=digest,verified=verified)
    if old and old["sha256"]!=digest and dt.datetime.fromisoformat(old["observation_at"])<t:
        (P/"previous.png").write_bytes((P/"current.png").read_bytes());previous.write_text(json.dumps(old))
    if not old or old["sha256"]!=digest:
        ok,buf=cv2.imencode(".png",frame)
        if not ok: raise ValueError("encode")
        (P/"current.png").write_bytes(buf.tobytes());current.write_text(json.dumps(m))
    else: m=old
    result=dict(observation_at=m["observation_at"],verified=False,vectors=[],reason="waiting for independently timestamped pair")
    if previous.exists():
        p=json.loads(previous.read_text())
        seconds=(dt.datetime.fromisoformat(m["observation_at"])-dt.datetime.fromisoformat(p["observation_at"])).total_seconds()
        if p["verified"] and m["verified"] and p["sha256"]!=m["sha256"] and 300<=seconds<=3600:
            a=cv2.imread(str(P/"previous.png"),0);b=cv2.imread(str(P/"current.png"),0)
            result.update(verified=True,vectors=motion(a,b,seconds),interval_seconds=seconds,reason="experimental IR texture motion")
    (P/"vectors.json").write_text(json.dumps(result))
    print("Official Datetime:",t.isoformat(),"embedded timestamp verified:",verified,"vectors:",len(result["vectors"]))
if __name__=="__main__":
    try: run()
    except Exception as e:
        (P/"vectors.json").write_text(json.dumps(dict(verified=False,vectors=[],reason=type(e).__name__)))
        raise SystemExit("Satellite collection failed: "+type(e).__name__)
