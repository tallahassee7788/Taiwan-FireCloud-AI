"""Preview satellite only: conservative response-byte accounting, not account-wide CWA metering."""
import datetime as dt
import json
from pathlib import Path
from email.utils import parsedate_to_datetime

POLICY=json.loads(Path(__file__).with_name("preview_satellite_budget.json").read_text())
TZ=dt.timezone(dt.timedelta(hours=8))

def _integer(value):
    if type(value) is not int or value<0 or value>2**53-1:
        raise ValueError("invalid satellite budget counter")
    return value

def budget_state(saved,now):
    day=now.astimezone(TZ).date().isoformat()
    old=saved.get("day")
    if old is None and saved: raise ValueError("missing satellite budget day")
    if old is not None and (dt.date.fromisoformat(old).isoformat()!=old or old>day):
        raise ValueError("invalid satellite budget day")
    if old!=day:
        return dict(day=day,metadata_requests=0,image_requests=0,duplicate_skips=0,
                    payload_bytes=0,last_attempt_at=saved.get("last_attempt_at"),
                    provider_cooldown_until=saved.get("provider_cooldown_until"))
    out=dict(saved)
    m=_integer(out.get("metadata_requests"))
    i=_integer(out.get("image_requests"))
    # Old snapshots did not track bytes: charge worst-case, never reset today's use.
    out["payload_bytes"]=_integer(out.get("payload_bytes",m*POLICY["metadata_reserve_bytes"]+i*POLICY["image_reserve_bytes"]))
    return out

def budget_status(saved,now):
    b=budget_state(saved,now); p=POLICY
    stamp=b.get("provider_cooldown_until")
    blocked=False
    if stamp is not None:
        until=dt.datetime.fromisoformat(stamp)
        if until.tzinfo is None: raise ValueError("invalid provider cooldown")
        blocked=until>now
    m,i,n=b["metadata_requests"],b["image_requests"],b["payload_bytes"]
    exhausted=(m+2>p["metadata_cap"] or i>=p["image_cap"] or
        n+2*p["metadata_reserve_bytes"]+p["image_reserve_bytes"]>p["daily_bytes_cap"])
    limited=(m>=p["metadata_cap"]*p["throttle_fraction"] or
        i>=p["image_cap"]*p["throttle_fraction"] or n>=p["daily_bytes_cap"]*p["throttle_fraction"])
    return dict(exhausted=exhausted,limited=limited,provider_blocked=blocked,payload_bytes=n)

def budgeted_request(b,save,kind,call):
    """Reserve before network; only refund confirmed successful payload length."""
    key=kind+"_requests"; reserve=POLICY[kind+"_reserve_bytes"]
    if b[key]>=POLICY[kind+"_cap"] or b["payload_bytes"]+reserve>POLICY["daily_bytes_cap"]:
        raise ValueError("satellite request budget exhausted")
    b[key]+=1; b["payload_bytes"]+=reserve; save()
    settled=False
    def settle(size):
        nonlocal settled
        if settled: raise ValueError("duplicate payload settlement")
        size=_integer(size)
        if size>=reserve: raise ValueError("size limit")
        b["payload_bytes"]-=reserve-size; settled=True; save()
    return call(settle)

def provider_cooldown(b,now,retry_after):
    until=now+dt.timedelta(hours=24)
    if retry_after:
        try:
            candidate=now+dt.timedelta(seconds=int(retry_after))
        except (ValueError,OverflowError):
            try: candidate=parsedate_to_datetime(retry_after)
            except (ValueError,TypeError,OverflowError): candidate=until
        if candidate.tzinfo is None: candidate=until
        until=max(now+dt.timedelta(hours=1),candidate)
    b["provider_cooldown_until"]=until.isoformat()
