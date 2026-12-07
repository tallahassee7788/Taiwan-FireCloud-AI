"""Experimental reanalysis-only LightGBM regression; not operational forecast validation."""
import argparse
import json
import math
from datetime import datetime, timezone, timedelta
from pathlib import Path
import numpy as np
import lightgbm as lgb

FIELDS = ["temperature_2m","relative_humidity_2m","precipitation","cloud_cover","cloud_cover_low","cloud_cover_mid","cloud_cover_high","wind_speed_10m","wind_direction_10m","surface_pressure"]
TZ = timezone(timedelta(hours=8))

def parse_row(r):
    if r.get("verified") is not True or r.get("period") not in ("sunrise","sunset"):
        raise ValueError("unverified or invalid period")
    t = datetime.fromisoformat(r["observed_at"])
    w = r["weather_features"]
    mt = datetime.fromisoformat(w["matched_at"])
    if t.utcoffset() != timedelta(hours=8) or t > datetime.now(TZ) or abs((mt-t).total_seconds()) > 3600 or w["source"] != "Open-Meteo historical reanalysis":
        raise ValueError("invalid time/source")
    lat, lon, grade = r["latitude"], r["longitude"], r["grade"]
    if not (21.1 <= lat <= 27.1 and 117.4 <= lon <= 123 and type(grade) is int and 0 <= grade <= 5):
        raise ValueError("invalid location/grade")
    v = [float(w["values"][k]) for k in FIELDS]
    if not all(math.isfinite(x) for x in v):
        raise ValueError("nonfinite feature")
    return (t, lat, lon, r["period"], grade, v)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("input", type=Path)
    p.add_argument("--out", type=Path, default=Path("training-output"))
    a = p.parse_args()
    raw = json.loads(a.input.read_text(encoding="utf-8"))
    if not isinstance(raw,list):
        raise ValueError("expected JSON array")
    rows, seen, rejected = [], set(), 0
    for r in raw:
        try:
            x = parse_row(r)
            key = x[:4]
            if key in seen:
                raise ValueError("duplicate")
            seen.add(key)
            rows.append(x)
        except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
            rejected += 1
    a.out.mkdir(parents=True, exist_ok=True)
    report = {"version":"4.6","generated_at":datetime.now(TZ).isoformat(),"source":"historical reanalysis","operational_forecast_validated":False,"accepted":len(rows),"rejected":rejected,"models":{}}
    for period in ("sunrise","sunset"):
        subset = sorted((r for r in rows if r[3]==period),key=lambda r:r[0])
        dates = sorted({r[0].date() for r in subset})
        info = {"samples":len(subset),"days":len(dates),"status":"insufficient"}
        report["models"][period] = info
        if len(rows)<150 or len(subset)<75 or len(dates)<10:
            continue
        cutoff = dates[max(1,int(len(dates)*.8))]
        train = [r for r in subset if r[0].date()<cutoff]
        test = [r for r in subset if r[0].date()>=cutoff]
        if len(train)<50 or len(test)<15 or any(len({r[4]>0 for r in s})<2 for s in (train,test)):
            continue
        X = np.array([r[5] for r in train]); y = np.array([r[4] for r in train])
        Xt = np.array([r[5] for r in test]); yt = np.array([r[4] for r in test])
        model = lgb.LGBMRegressor(n_estimators=100,num_leaves=7,max_depth=3,min_child_samples=10,learning_rate=.05,random_state=42,n_jobs=2,verbosity=-1)
        model.fit(X,y,feature_name=FIELDS)
        pred = np.clip(model.predict(Xt),0,5)
        rounded = np.floor(pred + .5).astype(int)
        actual = yt.astype(int)
        confusion = np.zeros((6,6),dtype=int)
        for a_grade,p_grade in zip(actual,rounded):
            confusion[a_grade,p_grade] += 1
        info.update(exact_grade_rate=float(np.mean(rounded==actual)),within_one_grade_rate=float(np.mean(abs(rounded-actual)<=1)),bias=float(np.mean(pred-yt)),confusion_matrix=confusion.tolist(),grade_distribution=np.bincount(actual,minlength=6).tolist(),train_grade_distribution=np.bincount(y.astype(int),minlength=6).tolist())
        model.booster_.save_model(str(a.out / (period+".txt")))
        info.update(status="trained_experimental",train=len(train),test=len(test),test_start=str(cutoff),mae=float(np.mean(abs(pred-yt))),rmse=float(np.sqrt(np.mean((pred-yt)**2))),baseline_mae=float(np.mean(abs(np.median(y)-yt))),importance=dict(zip(FIELDS,map(float,model.booster_.feature_importance(importance_type="gain")))))
    (a.out/"report.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding="utf-8")
    print(json.dumps(report,indent=2))
if __name__=="__main__":
    main()
