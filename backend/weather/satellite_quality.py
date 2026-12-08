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
                if r.get("nominal_minutes") not in (None,lead):continue
                valid[a]=dict(target=b.isoformat(),skill=1-m/p,coverage=c,time_quality=r["time_quality"])
            except (ValueError,TypeError,KeyError):continue
        v=[valid[k] for k in sorted(valid)]
        n=len(v); wins=sum(x["skill"]>0 for x in v); days=len({k.astimezone(dt.timezone(dt.timedelta(hours=8))).date() for k in valid})
        ready=n>=30 and days>=7
        blocks={}
        for k,x in valid.items():blocks.setdefault(k.astimezone(dt.timezone(dt.timedelta(hours=8))).date(),[]).append(x["skill"]>0)
        daily=[sum(v)/len(v) for v in blocks.values()]
        daily_rate=sum(daily)/days if days else None
        rate=wins/n if n else None
        lower=(rate+1.96**2/(2*n)-1.96*math.sqrt(rate*(1-rate)/n+1.96**2/(4*n*n)))/(1+1.96**2/n) if ready else None
        # Conservative day-block Hoeffding bound; assumes independent days, not frames.
        lower=max(0,daily_rate-math.sqrt(math.log(20)/(2*days))) if ready else None
        mean=lambda z:sum(x["skill"] for x in z)/len(z) if z else None
        recent=mean(v[-10:]) if n>=30 else None
        baseline=mean(v[-30:-10]) if n>=30 else None
        degraded=recent<0 or baseline-recent>.15 if ready else None
        groups.append(dict(daily_win_rate=daily_rate,confidence_method="day_block_hoeffding",lead_minutes=lead,tolerance_minutes=5,count=n,days=days,mean_skill=mean(v),win_rate=rate,confidence_lower=lower,calibration_ready=ready,degraded=degraded,recent_skill=recent,baseline_skill=baseline,trend=v))
    return dict(version="V4.9.3.11",experimental=True,forecast_weight=0,minimum_samples=30,minimum_days=7,groups=groups)
def publish():
    p=Path("frontend/satellite/motion")
    rows=json.loads((p/"validation.json").read_text()).get("samples",[]) if (p/"validation.json").exists() else []
    archive=p/"prospective.json"
    if archive.exists():
        state=json.loads(archive.read_text())
        rows=[r for g in state["groups"].values() for r in g]
    r=report(rows)
    r["prospective_only"]=archive.exists()
    r["resources"]=dict(daily_payload_limit=1500000,scheduled_runs_per_day=20,scheduled_runs_per_30_days=600,account_usage=None,budget=state.get("budget") if archive.exists() else None)
    acquisition=p/"acquisition.json"
    r["acquisition"]=json.loads(acquisition.read_text()) if acquisition.exists() else None
    (p/"quality.json").write_text(json.dumps(r,allow_nan=False))
    print("SATELLITE_QUALITY",json.dumps([{k:v for k,v in g.items() if k!="trend"} for g in r["groups"]]))
if __name__=="__main__":publish()
