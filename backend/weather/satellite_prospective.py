"""Bounded prospective archive: exact nominal horizons, no retrospective issuance."""
import datetime as dt, json, hashlib, base64
import numpy as np
import cv2
LEADS=(15,30,60)
LIMIT=8_000_000
DAILY_PAYLOAD_LIMIT=1_500_000
def stamp(s): return dt.datetime.fromisoformat(s)
def digest(a): return hashlib.sha256(a.tobytes()).hexdigest()
def process(p,m,frame,result,predict,now=None):
    now=now or dt.datetime.now(dt.timezone.utc)
    t=stamp(m["observation_at"])
    path=p/"prospective.json"
    state=json.loads(path.read_text()) if path.exists() else {"pending":[],"groups":{str(k):[] for k in LEADS}}
    day=now.astimezone(dt.timezone(dt.timedelta(hours=8))).date().isoformat()
    budget=state.get("budget",{})
    if budget.get("day")!=day:budget={"day":day,"payload_bytes":0,"skipped_budget":0,"skipped_late":0}
    state["budget"]=budget
    pending=[]
    for r in state["pending"]:
        target=stamp(r["target"]);issued=stamp(r["issued"])
        if now>target+dt.timedelta(hours=2):continue
        if t<target-dt.timedelta(minutes=5):
            pending.append(r);continue
        if abs((t-target).total_seconds())>300 or t<=issued or r["origin_hash"]==digest(frame):continue
        a=np.load(__import__("io").BytesIO(base64.b64decode(r["payload"])),allow_pickle=False)
        pred,base,mask=a["pred"],a["base"],a["mask"].astype(bool)
        if pred.shape!=frame.shape or base.shape!=frame.shape or mask.shape!=frame.shape:continue
        n=int(mask.sum())
        if n<100:continue
        b=frame.astype(np.float32)
        pe=float(np.abs(base-b)[mask].mean());me=float(np.abs(pred-b)[mask].mean())
        row=dict(model="weighted3_v1",origin=r["origin"],target=m["observation_at"],seconds=(t-stamp(r["origin"])).total_seconds(),nominal_minutes=r["lead"],issued=r["issued"],pixels=n,coverage=n/frame.size,persistence_mae=pe,advection_mae=me,skill=1-me/pe if pe else None,time_quality="embedded_confirmed" if r["verified"] and m["verified"] else "metadata_bracketed")
        g=state["groups"][str(r["lead"])]
        if not any(x["origin"]==row["origin"] for x in g):g.append(row)
        state["groups"][str(r["lead"])]=g[-300:]
    state["pending"]=pending
    if result.get("algorithm")=="structure_tensor_v1" and result.get("observation_at")==m["observation_at"] and digest(frame)==m["frame_sha256"]:
        for lead in LEADS:
            target=t+dt.timedelta(minutes=lead)
            if now>=target-dt.timedelta(minutes=5):
                budget["skipped_late"]+=1;continue
            if any(r["origin"]==m["observation_at"] and r["lead"]==lead for r in pending):continue
            if any(r["origin"]==m["observation_at"] for r in state["groups"][str(lead)]):continue
            data=predict(frame,frame,result["vectors"],lead*60,return_image=True)
            if data is None:continue
            pred,mask=data
            buf=__import__("io").BytesIO();np.savez_compressed(buf,pred=pred.astype(np.float16),base=frame,mask=mask)
            r=dict(origin=m["observation_at"],origin_hash=m["frame_sha256"],target=target.isoformat(),issued=now.isoformat(),lead=lead,verified=bool(result.get("verified")),payload=base64.b64encode(buf.getvalue()).decode())
            size=len(r["payload"])
            if budget["payload_bytes"]+size>DAILY_PAYLOAD_LIMIT:
                budget["skipped_budget"]+=1;continue
            pending.append(r)
            if len(pending)>12 or len(json.dumps(state))>LIMIT:pending.pop()
            else:budget["payload_bytes"]+=size
    raw=json.dumps(state,allow_nan=False)
    if len(raw)>LIMIT:raise ValueError("archive budget")
    print("ARCHIVE_BUDGET",json.dumps(budget))
    tmp=path.with_suffix(".tmp");tmp.write_text(raw);tmp.replace(path)
    print("PROSPECTIVE_ARCHIVE",len(pending),len(raw),{k:len(v) for k,v in state["groups"].items()})
