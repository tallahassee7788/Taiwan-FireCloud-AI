import os, json, hashlib, urllib.request, urllib.parse, pathlib, datetime as dt, xml.etree.ElementTree as ET
from satellite_motion import decode,motion
from satellite_budget import budget_state,budget_status,budgeted_request,provider_cooldown
import cv2
import numpy as np
import math
import urllib.error, http.client, socket
P=pathlib.Path("frontend/satellite/motion");P.mkdir(parents=True,exist_ok=True)
URL="https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/O-B0033-003.kmz"
def get(url,limit):
    with urllib.request.urlopen(url,timeout=40) as r: data=r.read(limit+1)
    if len(data)>limit: raise ValueError("size limit")
    return data
_relay=False
def relay_allowed(now,path=None):
    if path is None:path=P/"collection-error.json"
    try:
        saved=json.loads(path.read_text())
        stamp=saved.get("relay_denial_at") or (saved.get("checked_at") if saved.get("stage") in (None,"metadata-relay") and saved.get("http_status") in (401,403,404) else None)
        if not stamp:return True
        checked=dt.datetime.fromisoformat(stamp)
        return not 0<=(now-checked).total_seconds()<86400
    except (OSError,ValueError,TypeError,KeyError):return True
def relay_metadata(key):
    import hmac,time
    stamp=str(int(time.time()*1000))
    sig=hmac.digest(key.encode(),('v50:O-B0033-003:'+stamp).encode(),'sha256').hex()
    req=urllib.request.Request('https://taiwan-firecloud-v50-weather.asusm6nb.workers.dev/weather/satellite-metadata',
        method='POST',headers={'X-Observed-Request':stamp,'X-Collector-Signature':sig})
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args):return None
    print('METADATA_ROUTE preview-worker',flush=True)
    with urllib.request.build_opener(NoRedirect).open(req,timeout=25) as r:
        data=r.read(1000001)
    if len(data)>1000000:raise ValueError('size limit')
    return data

def metadata(on_bytes=None):
    global _relay
    key=os.environ["CWA_API_KEY"]
    if _relay:
        raw=relay_metadata(key)
    else:
        try:
            # Ask intermediaries to revalidate metadata; never change its identity or time.
            request=urllib.request.Request(
                "https://opendata.cwa.gov.tw/fileapi/v1/opendataapi/O-B0033-003?"+urllib.parse.urlencode({"Authorization":key,"format":"XML"}),
                headers={"Cache-Control":"no-cache, max-age=0","Pragma":"no-cache"})
            raw=get(request,1000000)
        except urllib.error.HTTPError:
            raise
        except (urllib.error.URLError,TimeoutError,ConnectionError,http.client.IncompleteRead,socket.gaierror) as exc:
            # Switch routes only on the existing budgeted retry. No extra calls.
            if os.getenv('SATELLITE_SCHEDULED')=='true':
                print('METADATA_CONNECTION_ERROR',type(getattr(exc,'reason',exc)).__name__,flush=True)
                _relay=relay_allowed(dt.datetime.now(dt.timezone.utc))
                if not _relay:print('METADATA_RELAY_DISABLED_AFTER_DENIAL',flush=True)
            raise
    if on_bytes is not None: on_bytes(len(raw))
    root=ET.fromstring(raw)
    if root.findtext(".//{*}dataid")!="O-B0033-003" or root.findtext(".//{*}ProductURL")!=URL: raise ValueError("metadata identity")
    t=dt.datetime.fromisoformat(root.findtext(".//{*}ObsTime/{*}Datetime").replace("Z","+00:00"))
    if t.tzinfo is None: raise ValueError("timezone")
    return t
def pair_quality(before,after,kml):
    if before!=after or (kml is not None and kml!=before): raise ValueError('timestamp mismatch')
    return 'embedded_confirmed' if kml is not None else 'metadata_bracketed'


def evaluate_advection(a,b,vectors,seconds,return_image=False):
    """Compare frozen prior motion against persistence on identical supported pixels."""
    if a.shape!=(450,650) or b.shape!=a.shape or not 300<=seconds<=4500: return None
    y,x=np.indices(a.shape,dtype=np.float32)
    lat=28.99-y*.02;lon=114.01+x*.02
    distances=np.full((3,*a.shape),np.inf,dtype=np.float32)
    east=np.zeros_like(distances);north=np.zeros_like(distances);quality=np.zeros_like(distances)
    for v in vectors[:1000]:
        vl,vo,speed,angle,q=[v[k] for k in ("lat","lon","speed_kmh","direction_deg","quality")]
        if not all(map(math.isfinite,(vl,vo,speed,angle,q))) or not (20<=vl<=29 and 114<=vo<=127 and 1<=speed<=200 and 0<=angle<360 and .6<=q<=1):continue
        d=111.2*np.hypot(vl-lat,(vo-lon)*np.cos(np.radians(lat)))
        e=speed*math.sin(math.radians(angle));n=speed*math.cos(math.radians(angle))
        for k in range(3):
            use=d<distances[k]
            d,distances[k]=np.where(use,distances[k],d),np.where(use,d,distances[k])
            e,east[k]=np.where(use,east[k],e),np.where(use,e,east[k])
            n,north[k]=np.where(use,north[k],n),np.where(use,n,north[k])
            q,quality[k]=np.where(use,quality[k],q),np.where(use,q,quality[k])
    w=np.where(distances<=45,quality/(5+distances),0)
    total=w.sum(axis=0);den=np.maximum(total,1e-12)
    e=(w*east).sum(axis=0)/den;n=(w*north).sum(axis=0)/den
    p=np.radians(lat);l=np.radians(lon);angle=np.arctan2(-e,-n);d=np.hypot(e,n)*seconds/3600/6371
    dest=np.arcsin(np.sin(p)*np.cos(d)+np.cos(p)*np.sin(d)*np.cos(angle))
    destlon=l+np.arctan2(np.sin(angle)*np.sin(d)*np.cos(p),np.cos(d)-np.sin(p)*np.sin(dest))
    sx=(np.degrees(destlon)-114.01)/.02;sy=(28.99-np.degrees(dest))/.02
    mask=(total>0)&(sx>=0)&(sx<649)&(sy>=0)&(sy<449)
    n=int(mask.sum())
    if n<100:return None
    predicted=cv2.remap(a.astype(np.float32),sx,sy,cv2.INTER_LINEAR)
    if return_image:return predicted,mask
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
        row=dict(model="weighted3_v1",origin=old["observation_at"],target=m["observation_at"],seconds=seconds,time_quality="embedded_confirmed" if old.get("verified") and m.get("verified") and j.get("verified") else "metadata_bracketed",**metrics)
        rows=[r for r in rows if (r["origin"],r["target"])!=(row["origin"],row["target"])]
        rows=(rows+[row])[-100:]
        path.write_text(json.dumps(dict(experimental=True,forecast_weight=0,samples=rows)))
        print("ADVECTION_VALIDATION",json.dumps(row))
    except (ValueError,KeyError,TypeError,OSError,cv2.error) as e:
        print("Advection audit skipped:",type(e).__name__)

def record_metadata_check(observed, outcome, checked_at):
    # A successful metadata check is not a new image. Preserve first-seen and
    # observation evidence while exposing the actual most recent check.
    path=P/"acquisition.json"
    state=json.loads(path.read_text()) if path.exists() else {"samples":[]}
    state.update(last_checked_at=checked_at.isoformat(),
                 last_metadata_observation_at=observed.isoformat(),
                 last_check_outcome=outcome)
    temporary=path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(state))
    temporary.replace(path)

def run():
    now=dt.datetime.now(dt.timezone.utc)
    from satellite_solar import publish,eligible,TZ
    publish(now)
    local=now.astimezone(TZ)
    minute=local.hour*60+local.minute
    in_window=minute>=1230 or minute<=450 or 660<=minute<=1080
    if os.environ.get("SATELLITE_SCHEDULED")=="true" and not in_window:
        print("SOLAR_WINDOW_SKIP");return
    budget_path=P/"request-budget.json"
    saved=json.loads(budget_path.read_text()) if budget_path.exists() else {}
    budget=budget_state(saved,now)
    def save():
        tmp=budget_path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(budget));tmp.replace(budget_path)
    status=budget_status(budget,now)
    if status["provider_blocked"]:
        print("REQUEST_PROVIDER_COOLDOWN");return
    if status["exhausted"]:
        print("REQUEST_BUDGET_SKIP",status);return
    if status["limited"] and os.environ.get("SATELLITE_SCHEDULED")=="true":
        last=budget.get("last_attempt_at")
        if last and (now-dt.datetime.fromisoformat(last)).total_seconds()<3600:
            print("REQUEST_BUDGET_THROTTLE");return
    budget["last_attempt_at"]=now.isoformat()
    def request(kind,call):
        try: return budgeted_request(budget,save,kind,call)
        except urllib.error.HTTPError as e:
            if e.code==429:
                provider_cooldown(budget,dt.datetime.now(dt.timezone.utc),e.headers.get("Retry-After") if e.headers else None)
                save()
            raise
    t=request("metadata",metadata)
    # Reject late metadata before spending the image allowance on a stale KMZ.
    if not -60 <= (now-t).total_seconds() <= 3600:
        record_metadata_check(t,"metadata-stale",dt.datetime.now(dt.timezone.utc))
        raise ValueError("stale metadata")
    current=P/"current.json"
    old=json.loads(current.read_text()) if current.exists() else None
    if old and dt.datetime.fromisoformat(old["observation_at"])==t and old.get("frame_sha256"):
        saved=cv2.imread(str(P/"current.png"),0)
        if saved is not None and hashlib.sha256(saved.tobytes()).hexdigest()==old["frame_sha256"]:
            # Only skip when the matching vector and archive transaction completed.
            try:
                prior=json.loads((P/"vectors.json").read_text())
                archive_state=json.loads((P/"history.json").read_text())
                completed=prior.get("observation_at")==old["observation_at"] and prior.get("current_frame_sha256")==old["frame_sha256"] and any(x.get("observation_at")==old["observation_at"] and x.get("frame_sha256")==old["frame_sha256"] for x in archive_state.get("image_index",[]))
            except (OSError,ValueError,TypeError):
                completed=False
            budget["duplicate_skips"]+=1;save()
            if completed:
                record_metadata_check(t,"duplicate-metadata",dt.datetime.now(dt.timezone.utc))
                print("DUPLICATE_METADATA_SKIP",t.isoformat());return
            print("DUPLICATE_INCOMPLETE_TRANSACTION",t.isoformat())
            # Recover from the already downloaded, hash-checked frame without another image request.
            return finalize_frame(now,t,old,old,saved,old["sha256"],old["time_quality"],now)
    def fetch_image(settle):
        raw=get(URL,30000000);settle(len(raw));return raw
    raw=request("image",fetch_image)
    seen=dt.datetime.now(dt.timezone.utc)
    frame,kml=decode(raw)
    after=request("metadata",metadata)
    print('FRAME_TIMES',t.isoformat(),kml.isoformat() if kml else None,after.isoformat(),flush=True)
    quality=pair_quality(t,after,kml)
    verified=quality=='embedded_confirmed'
    now=dt.datetime.now(dt.timezone.utc)
    age=(now-t).total_seconds()
    if not 0<=age<=3600: raise ValueError("stale metadata")
    digest=hashlib.sha256(raw).hexdigest()
    current=P/"current.json"; previous=P/"previous.json"
    old=json.loads(current.read_text()) if current.exists() else None
    m=dict(observation_at=t.isoformat(),sha256=digest,verified=verified,time_quality=quality,frame_sha256=hashlib.sha256(frame.tobytes()).hexdigest())
    if old and dt.datetime.fromisoformat(old["observation_at"])>=t and old["sha256"]!=digest: raise ValueError("nonmonotonic frame")
    if old and dt.datetime.fromisoformat(old["observation_at"])<t and old["sha256"]==digest:
        raise ValueError("unchanged KMZ with newer metadata")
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
    return finalize_frame(now,t,old,m,frame,digest,quality,seen)

def motion_pair_candidates(directory,current,previous,state,now):
    observed=dt.datetime.fromisoformat(current['observation_at'])
    candidates=[]
    current_verified=current.get('time_quality')=='embedded_confirmed' and current.get('verified') is True
    for entry in [previous,*(state.get('image_index') or [])[-144:]]:
        if not isinstance(entry,dict): continue
        try:
            when=dt.datetime.fromisoformat(entry['observation_at'])
            seconds=(observed-when).total_seconds()
            if not 300<=seconds<=1800 or entry.get('time_quality') not in ('embedded_confirmed','metadata_bracketed'): continue
            if not entry.get('frame_sha256') or entry['frame_sha256']==current.get('frame_sha256') or not entry.get('sha256') or entry['sha256']==current.get('sha256'): continue
            if entry is previous:
                path=directory/'previous.png'
            else:
                available=dt.datetime.fromisoformat(entry['available_at'])
                if not when<=available<=now: continue
                expected='history-frames/'+hashlib.sha256(entry['observation_at'].encode()).hexdigest()[:24]+'.png'
                if entry.get('path')!=expected: continue
                path=directory/expected
        except (KeyError,ValueError,TypeError):
            continue
        verified=current_verified and entry.get('verified') is True and entry.get('time_quality')=='embedded_confirmed'
        candidates.append((verified,seconds,entry,path))
    return sorted(candidates,key=lambda item:(not item[0],item[1]))

def finalize_frame(now,t,old,m,frame,digest,quality,seen):
    previous=P/"previous.json"
    result=dict(observation_at=m["observation_at"],verified=False,vectors=[],reason="waiting for eligible distinct frame pair")
    archive=P/"history.json"
    state=json.loads(archive.read_text()) if archive.exists() else {}
    p=None
    if previous.exists():
        p=json.loads(previous.read_text())
        seconds=(dt.datetime.fromisoformat(m["observation_at"])-dt.datetime.fromisoformat(p["observation_at"])).total_seconds()
        result.update(interval_seconds=seconds,previous_observation_at=p["observation_at"])
    if m.get('time_quality') in ('embedded_confirmed','metadata_bracketed'):
        for confirmed,seconds,candidate,path in motion_pair_candidates(P,m,p,state,now):
            a=cv2.imread(str(path),0)
            if a is None or hashlib.sha256(a.tobytes()).hexdigest()!=candidate['frame_sha256']: continue
            b=cv2.imread(str(P/"current.png"),0)
            if b is None or hashlib.sha256(b.tobytes()).hexdigest()!=m["frame_sha256"]: raise ValueError("frame integrity")
            diagnostics={}
            vectors=motion(a,b,seconds,diagnostics,True,"tensor")
            p=candidate
            result.update(algorithm="structure_tensor_v1",diagnostics=diagnostics,verified=confirmed,experimental=True,time_quality="embedded_confirmed" if confirmed else "metadata_bracketed",vectors=vectors,interval_seconds=seconds,previous_observation_at=p['observation_at'],reason="experimental IR texture motion; not forecast eligible")
            break
    # Actual availability is after vector computation, never the observation time.
    result["available_at"]=dt.datetime.now(dt.timezone.utc).isoformat()
    result["forecast_eligible"]=bool(result.get("verified") and 60<=result.get("interval_seconds",0)<=1800 and result.get("vectors"))
    if result["forecast_eligible"]:
        result["reason"]="verified distinct frame pair with eligible motion vectors"
    result["current_frame_sha256"]=m["frame_sha256"]
    if p is not None:
        result["previous_frame_sha256"]=p.get("frame_sha256")
    (P/"vectors.json").write_text(json.dumps(result))
    history=state.get("frames",[])
    available=dt.datetime.fromisoformat(result["available_at"])
    history=[x for x in history if 0<=(available-dt.datetime.fromisoformat(x["observation_at"])).total_seconds()<=86400]
    eligible=result.get("verified") is True and 60<=result.get("interval_seconds",0)<=1800 and bool(result["vectors"])
    if eligible and not any(x["observation_at"]==result["observation_at"] for x in history):
        history.append(result)
    history=sorted(history,key=lambda x:x["observation_at"])[-144:]
    tmp=archive.with_suffix(".tmp")
    research=[x for x in state.get("research_frames",[]) if 0<=(available-dt.datetime.fromisoformat(x["observation_at"])).total_seconds()<=86400]
    if not eligible and not any(x["observation_at"]==result["observation_at"] for x in research):
        research.append(result)
    research=sorted(research,key=lambda x:x["observation_at"])[-144:]
    # Preserve each genuinely acquired, georeferenced normalized frame with hash and actual availability.
    image_dir=P/"history-frames"
    image_dir.mkdir(exist_ok=True)
    name=hashlib.sha256(m["observation_at"].encode()).hexdigest()[:24]+".png"
    image_file=image_dir/name
    if not image_file.exists():
        image_file.write_bytes((P/"current.png").read_bytes())
    saved=cv2.imread(str(image_file),0)
    if saved is None or hashlib.sha256(saved.tobytes()).hexdigest()!=m["frame_sha256"]:raise ValueError("history frame integrity")
    index=[x for x in state.get("image_index",[]) if 0<=(available-dt.datetime.fromisoformat(x["observation_at"])).total_seconds()<=86400]
    if not any(x["observation_at"]==m["observation_at"] for x in index):
        index.append(dict(m,available_at=available.isoformat(),path="history-frames/"+name))
    index=sorted(index,key=lambda x:x["observation_at"])[-144:]
    keep={x.get("path") for x in index}
    for f in image_dir.glob("*.png"):
        if "history-frames/"+f.name not in keep:f.unlink()
    tmp.write_text(json.dumps(dict(frames=history,research_frames=research,image_index=index,retention_hours=24,updated_at=available.isoformat())))
    tmp.replace(archive)
    from satellite_prospective import process
    if m["observation_at"]==t.isoformat() and digest==m["sha256"]:
        process(P,m,frame,result,evaluate_advection)
    status=P/"acquisition.json"
    history=json.loads(status.read_text()).get("samples",[]) if status.exists() else []
    if not any(x["observation_at"]==t.isoformat() for x in history):
        history.append(dict(observation_at=t.isoformat(),first_seen_at=seen.isoformat(),delay_seconds=max(0,(seen-t).total_seconds()),time_quality=quality))
    history=history[-120:]
    status.write_text(json.dumps(dict(samples=history,latest_delay_seconds=max(0,(seen-t).total_seconds()),median_first_seen_seconds=float(np.median([x["delay_seconds"] for x in history])),last_checked_at=seen.isoformat(),last_metadata_observation_at=t.isoformat(),last_check_outcome="frame-finalized")))
    print("Official Datetime:",t.isoformat(),"time quality:",quality,"vectors:",len(result["vectors"]))
def followup_delay(now, frame, result, budget, wait_seconds):
    # Only retry an unpaired trusted frame within the existing window and budget.
    if frame.get("verified") is not True or frame.get("time_quality")!="embedded_confirmed": return 0
    if not frame.get("frame_sha256") or result.get("current_frame_sha256")!=frame["frame_sha256"]: return 0
    if result.get("forecast_eligible") is True and result.get("vectors"): return 0
    status=budget_status(budget,now)
    if status["limited"] or status["exhausted"] or status["provider_blocked"]: return 0
    observed=dt.datetime.fromisoformat(frame["observation_at"])
    if observed.tzinfo is None: return 0
    age=(now-observed).total_seconds()
    if not 0<=age<3600: return 0
    delay=min(wait_seconds, max(60, 3500-int(age)))
    local=(now+dt.timedelta(seconds=delay)).astimezone(dt.timezone(dt.timedelta(hours=8)))
    minute=local.hour*60+local.minute
    if not (minute>=1230 or minute<=450 or 660<=minute<=1080): return 0
    # Reserve the next active primary :05/:35 tick from our own follow-up.
    # A metadata-only duplicate still consumes last_attempt_at and the existing
    # 15-minute collector guard. Never shorten that guard: skip a follow-up
    # that would overlap it (plus 120s for the already permitted retry).
    epoch=now.timestamp()
    next_tick=(int((epoch-300)//1800)+1)*1800+300
    next_local=dt.datetime.fromtimestamp(next_tick,dt.timezone(dt.timedelta(hours=8)))
    next_minute=next_local.hour*60+next_local.minute
    next_active=next_minute>=1230 or next_minute<=450 or 660<=next_minute<=1080
    if next_active and epoch+delay+900+120>=next_tick:
        print("PAIR_FOLLOWUP_RESERVED_PRIMARY",next_local.isoformat(),delay,flush=True)
        return 0
    return delay

def retry_seconds(err,now,budget):
    # Retry the entire bracket once. Do not retry quota, auth or integrity failures.
    status=budget_status(budget,now)
    if status["limited"] or status["exhausted"] or status["provider_blocked"]: return 0
    if isinstance(err,ValueError) and str(err) in {"timestamp mismatch","stale metadata","unchanged KMZ with newer metadata"}:
        delay=90
    elif isinstance(err,urllib.error.HTTPError):
        if err.code not in (408,500,502,503,504) or (err.headers and err.headers.get("Retry-After")): return 0
        delay=20
    else:
        cause=err.reason if isinstance(err,urllib.error.URLError) else err
        if not isinstance(cause,(TimeoutError,ConnectionError,http.client.IncompleteRead,socket.gaierror)): return 0
        delay=20
    zone=dt.timezone(dt.timedelta(hours=8))
    for instant in (now,now+dt.timedelta(seconds=delay)):
        local=instant.astimezone(zone)
        minute=local.hour*60+local.minute
        if not (minute>=1230 or minute<=450 or 660<=minute<=1080): return 0
    return delay

def collect_pair():
    import time
    retried=False
    def capture():
        nonlocal retried
        global _relay
        try: return run()
        except (ValueError,urllib.error.URLError,TimeoutError,ConnectionError,http.client.IncompleteRead,socket.gaierror) as err:
            if retried or os.getenv("SATELLITE_SCHEDULED")!="true": raise
            budget_path=P/"request-budget.json"
            if not budget_path.exists(): raise
            budget=json.loads(budget_path.read_text())
            delay=retry_seconds(err,dt.datetime.now(dt.timezone.utc),budget)
            if not delay: raise
            # A valid HTTP response can still contain old metadata. Use the existing
            # alternate network route on the already budgeted retry only, and
            # honor the persisted 24-hour denial guard. The next run revalidates
            # both metadata and embedded image time exactly as before.
            if isinstance(err,ValueError) and str(err)=="stale metadata" and not _relay:
                _relay=relay_allowed(dt.datetime.now(dt.timezone.utc))
                print("STALE_METADATA_RETRY_ROUTE", "preview-worker" if _relay else "direct-denial-guard",flush=True)
            retried=True
            if isinstance(err,ValueError):
                print("TIMESTAMP_ROLLOVER_RETRY",str(err),flush=True)
            else:
                print("NETWORK_RETRY",type(err).__name__,getattr(err,"code",None),delay,flush=True)
            time.sleep(delay)
            return run()
    print("SATELLITE_RUN_STARTED",dt.datetime.now(dt.timezone.utc).isoformat(),flush=True)
    capture()
    if os.getenv("SATELLITE_SCHEDULED")!="true": return
    paths=[P/name for name in ("current.json","vectors.json","request-budget.json")]
    extended=os.getenv("V50_PAIR_WINDOW")=="extended"
    for attempt in range(2 if extended else 1):
        if not all(path.exists() for path in paths): return
        frame,result,budget=[json.loads(path.read_text()) for path in paths]
        now=dt.datetime.now(dt.timezone.utc)
        last=budget.get("last_attempt_at")
        if not last or not 0<=(now-dt.datetime.fromisoformat(last)).total_seconds()<180: return
        delay=followup_delay(now,frame,result,budget,480 if extended else 360)
        if not delay: return
        print("PAIR_FOLLOWUP",frame["observation_at"],delay,attempt+1,flush=True)
        time.sleep(delay)
        # Recheck window, budget, timestamps, hashes and the original tensor gates.
        capture()

if __name__=="__main__":
    try: collect_pair()
    except Exception as e:
        # A transient collection failure must not erase the last successful snapshot.
        # The frontend independently rejects stale or untrusted vectors.
        failure=P/"collection-error.json"
        code=e.code if isinstance(e,urllib.error.HTTPError) else None
        print("SATELLITE_RUN_FAILED",type(e).__name__,code,flush=True)
        stage='metadata-relay' if _relay and code in (401,403,404) and 'taiwan-firecloud-v50-weather.asusm6nb.workers.dev/weather/satellite-metadata' in getattr(e,'url','') else 'collection'
        record=dict(checked_at=dt.datetime.now(dt.timezone.utc).isoformat(),reason=type(e).__name__,http_status=code,stage=stage)
        if stage!='metadata-relay' and not relay_allowed(dt.datetime.now(dt.timezone.utc),failure):
            prior=json.loads(failure.read_text());record['relay_denial_at']=prior.get('relay_denial_at',prior.get('checked_at'))
        failure.write_text(json.dumps(record))
        if not (P/"vectors.json").exists():
            (P/"vectors.json").write_text(json.dumps(dict(verified=False,vectors=[],reason=type(e).__name__)))
        # Preserve the traceback for diagnosis; do not log exception messages that may contain credentials.
        import traceback
        traceback.print_tb(e.__traceback__)
        if isinstance(e, ValueError) and str(e) in {"size limit", "metadata identity", "timezone", "timestamp mismatch", "stale metadata", "nonmonotonic frame", "encode", "legacy frame integrity", "frame integrity"}:
            print("SATELLITE_VALIDATION_REASON", str(e))
        raise SystemExit("Satellite collection failed: "+type(e).__name__)

