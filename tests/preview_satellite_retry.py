"""Run the real retry control flow without CWA access, OpenCV or live writes."""
import ast, datetime as dt, http.client, json, os, socket, tempfile, urllib.error
from pathlib import Path
from unittest.mock import patch,Mock
source=ast.parse(Path("backend/weather/satellite_collect.py").read_text())
helpers=[n for n in source.body if isinstance(n,ast.FunctionDef) and n.name in ("retry_seconds","collect_pair","relay_allowed")]
exec(compile(ast.Module(body=helpers,type_ignores=[]),"satellite_collect.py","exec"))
zone=dt.timezone(dt.timedelta(hours=8))
now=dt.datetime(2026,12,20,13,30,tzinfo=zone)
budget=dict(image_requests=8,metadata_requests=16)
def error(code,headers=None):
    return urllib.error.HTTPError("https://invalid.example/",code,"",headers,None)
for err in [TimeoutError(),ConnectionResetError(),urllib.error.URLError(socket.gaierror()),http.client.IncompleteRead(b""),error(503)]:
    assert retry_seconds(err,now,budget)==20
for err in [error(403),error(429),error(503,{"Retry-After":"300"}),ValueError("frame integrity"),ValueError("timezone")]:
    assert not retry_seconds(err,now,budget)
for change in [dict(metadata_requests=32),dict(image_requests=16)]:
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
print("Satellite bounded retry, budget and time window PASS")
