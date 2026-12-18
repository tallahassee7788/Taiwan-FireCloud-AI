"""Weather-only shadow classifier with date-level holdout; never an A/B/C release model."""
import json, math, hashlib, sys
from pathlib import Path
from collections import Counter
POLICY="v50-weather-only-shadow-v1"
KEYS=["cloud_cover_low","cloud_cover_mid","cloud_cover_high","visibility","precipitation","relative_humidity_2m"]

def dataset_split(p):
    assert p["policy"]==POLICY and p["featureKeys"]==KEYS and p["formalTrainingEligible"] is False and p["operationalPromotion"] is False
    rows=p["rows"]; assert len({r["id"] for r in rows})==len(rows)
    for r in rows:
        assert r["formalTrainingEligible"] is False and r["label"] in ("positive","point-negative")
        assert r["track"] in ("prospective-v5-unreviewed","retrospective-weather") and r["period"] in ("sunrise","sunset")
        assert r["event"]==r["date"]+":"+r["period"] and r["weight"] in (.2,.4,.7,.9,1)
        assert all(isinstance(r["features"][k],(float,int)) and math.isfinite(r["features"][k]) and r["features"][k]>=0 for k in KEYS)
    days=sorted({r["date"] for r in rows}); cutoff=days[max(2,int(len(days)*.8))] if len(days)>=3 else None
    train=[r for r in rows if cutoff and r["date"]<cutoff]; test=[r for r in rows if cutoff and r["date"]>=cutoff]
    assert len({r["date"] for r in train}&{r["date"] for r in test})==0
    assert len({r["event"] for r in train}&{r["event"] for r in test})==0
    eligible=len(rows)>=30 and len(days)>=3 and len(train)>=6 and len(test)>=4 and all(len({r["label"] for r in x})==2 for x in (train,test))
    assert eligible==p["eligible"] and p["cutoff"]==cutoff and p["trainCount"]==len(train) and p["testCount"]==len(test)
    return train,test,eligible

def metrics(y,scores):
    # .5 is solely a binary classifier diagnostic threshold, not the live fire-cloud index threshold.
    pred=[int(v>=.5) for v in scores]
    tp=sum(a==1 and b==1 for a,b in zip(y,pred)); tn=sum(a==0 and b==0 for a,b in zip(y,pred))
    fp=sum(a==0 and b==1 for a,b in zip(y,pred)); fn=sum(a==1 and b==0 for a,b in zip(y,pred))
    return {"samples":len(y),"hits":tp,"falseAlarms":fp,"misses":fn,"trueNegatives":tn,"hitRate":tp/(tp+fn),"falseAlarmRate":fp/(fp+tn),"missRate":fn/(tp+fn),"accuracy":(tp+tn)/len(y),"balancedAccuracy":.5*(tp/(tp+fn)+tn/(tn+fp)),"binaryScoreError":sum((a-b)**2 for a,b in zip(y,scores))/len(y)}

def train_shadow(p,out):
    train,test,eligible=dataset_split(p)
    assert eligible, "Insufficient date-grouped research evidence"
    import lightgbm as lgb
    x=lambda rows:[[r["features"][k] for k in KEYS] for r in rows]
    y=lambda rows:[int(r["label"]=="positive") for r in rows]
    weights=[r["weight"] for r in train]
    model=lgb.LGBMClassifier(n_estimators=12,num_leaves=4,max_depth=2,min_child_samples=4,learning_rate=.05,reg_alpha=1.0,reg_lambda=5.0,random_state=42,n_jobs=2,verbosity=-1,deterministic=True,force_col_wise=True)
    model.fit(x(train),y(train),sample_weight=weights,feature_name=KEYS)
    truth=y(test); scores=[float(v[1]) for v in model.predict_proba(x(test))]
    baseline=sum(a*b for a,b in zip(y(train),weights))/sum(weights)
    path=out/"model.txt";model.booster_.save_model(str(path))
    restored=lgb.Booster(model_file=str(path))
    assert all(abs(float(a)-b)<1e-12 for a,b in zip(restored.predict(x(test)),scores))
    report={"status":"experimental-date-heldout-complete","policy":POLICY,"datasetSha256":p["datasetSha256"],"modelSha256":hashlib.sha256(path.read_bytes()).hexdigest(),"samples":len(p["rows"]),"train":len(train),"test":len(test),"trainDates":sorted({r["date"] for r in train}),"testDates":sorted({r["date"] for r in test}),"trainTracks":dict(Counter(r["track"] for r in train)),"testTracks":dict(Counter(r["track"] for r in test)),"trainPositive":sum(y(train)),"testPositive":sum(truth),"effectiveTrainSamples":round(sum(weights),3),"shadow":metrics(truth,scores),"trainingPrevalenceBaseline":metrics(truth,[baseline]*len(test)),"uncertainty":"Only date-separated weak visual labels; sites within a date are correlated. No calibrated confidence interval or A/B/C accuracy claim.","A_B_C":"BLOCKED: identical independently archived A/B scores and reviewed labels unavailable","biasCorrection":"BLOCKED: actual A/B score provenance absent","formalTrainingEligible":False,"operationalPromotion":False,"providerCalls":0}
    (out/"report.json").write_text(json.dumps(report,ensure_ascii=False,separators=(",",":")))
    print(json.dumps(report,ensure_ascii=False))

if __name__=="__main__":
    out=Path(sys.argv[1]); p=json.loads((out/"input.json").read_text()); train_shadow(p,out)
