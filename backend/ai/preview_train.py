"""Train only on independently archived, reviewed, prospectively matched V5 pairs."""
import json,sys,math,hashlib
from pathlib import Path
from datetime import datetime,timezone,timedelta
from statistics import median
FIELDS=["cloud_cover_low","cloud_cover_mid","cloud_cover_high","visibility","precipitation","relative_humidity_2m"]
TZ=timezone(timedelta(hours=8))
source,out=Path(sys.argv[1]),Path(sys.argv[2])
out.mkdir(parents=True,exist_ok=True)
raw=json.loads(source.read_text()) if source.exists() else {}
rows=[]
for r in raw.get("pairs",[]):
    try:
        if r["fusion"]!="ecmwf80-gfs20" or not (r["fetchedAt"]<=r["availableAt"]<=r["observedAt"]-3600000 and r["validAt"]-r["availableAt"]>=3600000 and abs(r["validAt"]-r["observedAt"])<=1800000 and 0<=r["distanceKm"]<50) or type(r["grade"]) is not int or not 0<=r["grade"]<=5: continue
        maxkm=r.get("maxDistanceKm",r["distanceKm"])
        count=r.get("gridCount",1)
        if not (0<=r["distanceKm"]<=maxkm<50 and type(count) is int and 1<=count<=4):continue
        if maxkm>15 and count<2:continue
        weight=1 if maxkm<=5 else .9 if maxkm<=15 else .7 if maxkm<=25 else .4 if maxkm<=35 else .2
        if r.get("spatialWeight",weight)!=weight:continue
        x=[r["fields"][f] for f in FIELDS]
        if not all(isinstance(v,(int,float)) and math.isfinite(v) for v in x):continue
        d=datetime.fromtimestamp(r["observedAt"]/1000,TZ).date().isoformat()
        rows.append((d,r["period"],r["grade"],x,weight))
    except (KeyError,TypeError,ValueError,OverflowError):continue
report={"status":"blocked-insufficient-real-pairs","accepted":len(rows),"models":{},"operationalPromotion":False}
for period in ("sunrise","sunset"):
    subset=sorted([r for r in rows if r[1]==period]);days=sorted({r[0] for r in subset})
    m={"status":"insufficient","samples":len(subset),"days":len(days)}
    m["effectiveSpatialSamples"]=round(sum(r[4] for r in subset),2)
    report["models"][period]=m
    if len(rows)<150 or len(subset)<75 or len(days)<10:continue
    cutoff=days[max(1,int(len(days)*.8))]
    train=[r for r in subset if r[0]<cutoff];test=[r for r in subset if r[0]>=cutoff]
    if len(train)<50 or len(test)<15 or any(len({r[2] for r in v})<2 for v in (train,test)):continue
    import lightgbm as lgb
    model=lgb.LGBMRegressor(n_estimators=100,num_leaves=7,max_depth=3,min_child_samples=10,learning_rate=.05,random_state=42,n_jobs=2,verbosity=-1)
    model.fit([r[3] for r in train],[r[2] for r in train],feature_name=FIELDS,sample_weight=[r[4] for r in train])
    preds=[min(5,max(0,float(p))) for p in model.predict([r[3] for r in test])]
    truth=[r[2] for r in test]
    mae=sum(abs(a-b) for a,b in zip(preds,truth))/len(test)
    base=sum(abs(median([r[2] for r in train])-b) for b in truth)/len(test)
    m["comparison"]=[dict(actual=g,predicted=round(sum(p for p,y in zip(preds,truth) if y==g)/truth.count(g),2)) for g in sorted(set(truth))]
    file=out/(period+".txt");model.booster_.save_model(str(file))
    m.update(status="heldout-candidate" if base>0 and mae<=.95*base else "heldout-not-improved",train=len(train),test=len(test),testStart=cutoff,mae=mae,baselineMAE=base,sha256=hashlib.sha256(file.read_bytes()).hexdigest())
if all(m["status"]=="heldout-candidate" for m in report["models"].values()):report["status"]="verified-heldout-pass"
elif any(m["status"].startswith("heldout") for m in report["models"].values()):report["status"]="partial-heldout-evidence"
(out/"report.json").write_text(json.dumps(report,ensure_ascii=False))
print(json.dumps(report))
