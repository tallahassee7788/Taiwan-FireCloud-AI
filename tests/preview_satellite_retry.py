"""Run the real retry control flow without CWA access, OpenCV or live writes."""
import ast, datetime as dt, http.client, json, os, socket, tempfile, urllib.error
from pathlib import Path
from unittest.mock import patch,Mock
import sys
sys.path.insert(0,str(Path("backend/weather").resolve()))
from satellite_budget import budget_status
source=ast.parse(Path("backend/weather/satellite_collect.py").read_text())
helpers=[n for n in source.body if isinstance(n,ast.FunctionDef) and n.name in ("retry_seconds","collect_pair","relay_allowed","followup_delay")]
exec(compile(ast.Module(body=helpers,type_ignores=[]),"satellite_collect.py","exec"))
zone=dt.timezone(dt.timedelta(hours=8))
now=dt.datetime(2026,12,20,13,5,tzinfo=zone)
budget=dict(day="2026-12-20",image_requests=8,metadata_requests=16,payload_bytes=10000000)
def error(code,headers=None):
    return urllib.error.HTTPError("https://invalid.example/",code,"",headers,None)
for err in [TimeoutError(),ConnectionResetError(),urllib.error.URLError(socket.gaierror()),http.client.IncompleteRead(b""),error(503)]:
    assert retry_seconds(err,now,budget)==20
for err in [error(403),error(429),error(503,{"Retry-After":"300"}),ValueError("frame integrity"),ValueError("timezone")]:
    assert not retry_seconds(err,now,budget)
for change in [dict(metadata_requests=96),dict(image_requests=48)]:
    assert not retry_seconds(TimeoutError(),now,{**budget,**change})
for err in ["timestamp mismatch","stale metadata","unchanged KMZ with newer metadata"]:
    assert retry_seconds(ValueError(err),now,budget)==90
    for h,m in [(7,30),(18,0),(20,29)]:
        assert not retry_seconds(ValueError(err),now.replace(hour=h,minute=m),budget)
class Clock(dt.datetime):
    @classmethod
    def now(cls,tz=None): return now.astimezone(tz)
with tempfile.TemporaryDirectory() as folder,patch.dict(os.environ,SATELLITE_SCHEDULED="true"),patch.object(dt,"datetime",Clock),patch("time.sleep") as sleep:
    P=Path(folder)
    denied=P/"collection-error.json"
    assert relay_allowed(now,denied)
    denied.write_text(json.dumps(dict(stage="metadata-relay",http_status=403,checked_at=now.isoformat())))
    assert not relay_allowed(now,denied)
    assert not relay_allowed(now+dt.timedelta(hours=23),denied)
    assert relay_allowed(now+dt.timedelta(hours=24),denied)
    denied.write_text(json.dumps(dict(stage="collection",http_status=429,checked_at=now.isoformat(),relay_denial_at=now.isoformat())))
    assert not relay_allowed(now,denied)
    denied.write_text(json.dumps(dict(http_status=403,checked_at=now.isoformat())))
    assert not relay_allowed(now,denied)
    (P/"request-budget.json").write_text(json.dumps(budget))
    run=Mock(side_effect=[TimeoutError(),None])
    collect_pair()
    assert run.call_count==2
    sleep.assert_called_once_with(20)
    for errs in [[TimeoutError(),TimeoutError()],[error(429)],[ValueError("frame integrity")]]:
        run=Mock(side_effect=errs)
        try: collect_pair()
        except Exception as ex: assert ex is errs[-1]
        else: raise AssertionError("hidden failure")
        assert run.call_count==len(errs)
    # Both follow-ups can run only where there is no imminent active primary slot.
    # At 07:05 the next :35 slot is outside the active window.
    now=now.replace(hour=7,minute=5)
    frame=dict(verified=True,time_quality="embedded_confirmed",frame_sha256="a"*64,observation_at=(now-dt.timedelta(minutes=10)).isoformat())
    (P/"current.json").write_text(json.dumps(frame))
    (P/"vectors.json").write_text(json.dumps(dict(current_frame_sha256=frame["frame_sha256"],vectors=[])))
    (P/"request-budget.json").write_text(json.dumps(dict(**budget,last_attempt_at=now.isoformat())))
    sleep.reset_mock()
    run=Mock(return_value=None)
    with patch.dict(os.environ,V50_PAIR_WINDOW="extended"):
        collect_pair()
    assert run.call_count==3
    assert [c.args[0] for c in sleep.call_args_list]==[480,480]
    (P/"vectors.json").write_text(json.dumps(dict(current_frame_sha256=frame["frame_sha256"],forecast_eligible=True,vectors=[1])))
    run.reset_mock()
    with patch.dict(os.environ,V50_PAIR_WINDOW="extended"):
        collect_pair()
    assert run.call_count==1
print("Satellite bounded retry, budget and time window PASS")


# Replay actual Dec 30 05:37/05:45 times; first follow-up allowed, second
# would make the 06:05 normal slot hit the unchanged 15-minute cooldown.
now=dt.datetime(2026,12,30,5,37,23,tzinfo=zone)
budget=dict(day="2026-12-30",image_requests=13,metadata_requests=28,payload_bytes=85000000)
frame=dict(verified=True,time_quality="embedded_confirmed",frame_sha256="a"*64,observation_at="2026-12-30T05:20:00+08:00")
result=dict(current_frame_sha256=frame["frame_sha256"],vectors=[])
assert followup_delay(now,frame,result,budget,480)==480
assert followup_delay(now+dt.timedelta(minutes=8,seconds=2),frame,result,budget,480)==0
assert followup_delay(now,frame,result,{**budget,"metadata_requests":96},480)==0
assert followup_delay(now,frame,{**result,"forecast_eligible":True,"vectors":[1]},budget,480)==0
# A closing window can still take the already permitted follow-up if it fits.
now=dt.datetime(2026,12,30,7,5,50,tzinfo=zone)
frame["observation_at"]="2026-12-30T06:40:00+08:00"
assert followup_delay(now,frame,result,budget,480)==480
print("Actual 05:37/05:45 primary slot reservation replay PASS")
