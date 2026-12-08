"""Experimental retrospective IR skill report, not cloud or firecloud probability."""
import json, math, datetime as dt
from pathlib import Path
def report(rows):
    groups=[]
    for lead,lo,hi in [(15,600,1200),(30,1500,2100),(60,3300,3900)]:
        valid={}
        for r in rows:
            try:
                if r.get("model")!="weighted3_v1" or r.get("time_quality") not in ("metadata_bracketed","embedded_confirmed"):continue
                a,b=[dt.datetime.fromisoformat(r[k]) for k in ("origin","target")]
                s,p,m,c=[r[k] for k in ("seconds","persistence_mae","advection_mae","coverage")]
                if not all(math.isfinite(x) for x in (s,p,m,c)) or not(lo<=s<=hi and p>0 and m>=0 and .2<=c<=1 and abs((b-a).total_seconds()-s)<1):continue
                if a.tzinfo is None or b.tzinfo is None:continue
                valid[a]=dict(target=b.isoformat(),skill=1-m/p,coverage=c,time_quality=r["time_quality"])
            except (ValueError,TypeError,KeyError):continue
        v=[valid[k] for k in sorted(valid)]
        n=len(v); wins=sum(x["skill"]>0 for x in v); days=len({k.astimezone(dt.timezone(dt.timedelta(hours=8))).date() for k in valid})
        ready=n>=30 and days>=7
        rate=wins/n if n else None
        lower=(rate+1.96**2/(2*n)-1.96*math.sqrt(rate*(1-rate)/n+1.96**2/(4*n*n)))/(1+1.96**2/n) if ready else None
        mean=lambda z:sum(x["skill"] for x in z)/len(z) if z else None
        recent=mean(v[-10:]) if n>=30 else None
        baseline=mean(v[-30:-10]) if n>=30 else None
        degraded=recent<0 or baseline-recent>.15 if ready else None
        groups.append(dict(lead_minutes=lead,tolerance_minutes=5,count=n,days=days,mean_skill=mean(v),win_rate=rate,confidence_lower=lower,calibration_ready=ready,degraded=degraded,recent_skill=recent,baseline_skill=baseline,trend=v))
    return dict(version="V4.9.3.9",experimental=True,forecast_weight=0,minimum_samples=30,minimum_days=7,groups=groups)
def publish():
    p=Path("frontend/satellite/motion")
    rows=json.loads((p/"validation.json").read_text()).get("samples",[]) if (p/"validation.json").exists() else []
    r=report(rows)
    (p/"quality.json").write_text(json.dumps(r,allow_nan=False))
    print("SATELLITE_QUALITY",json.dumps([{k:v for k,v in g.items() if k!="trend"} for g in r["groups"]]))
if __name__=="__main__":publish()
