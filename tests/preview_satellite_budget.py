"""Offline quota regression; no satellite downloads."""
import datetime as dt
import pathlib, sys
sys.path.insert(0,str(pathlib.Path("backend/weather").resolve()))
from satellite_budget import POLICY,budget_state,budget_status,budgeted_request,provider_cooldown
now=dt.datetime(2026,12,26,13,0,tzinfo=dt.timezone(dt.timedelta(hours=8)))
b=budget_state(dict(day="2026-12-26",metadata_requests=12,image_requests=4),now)
assert b["payload_bytes"]==12*1000001+4*30000001
assert b["metadata_requests"]==12 and b["image_requests"]==4
b=budget_state({},now)
writes=[]
def save():writes.append(dict(b))
def transfer(size):return lambda settle:(settle(size),size)[1]
for _ in range(36):
    assert not budget_status(b,now)["exhausted"]
    for kind,n in [("metadata",5000),("image",4000000),("metadata",5000)]:
        assert budgeted_request(b,save,kind,transfer(n))==n
assert b["metadata_requests"]==72 and b["image_requests"]==36
assert b["payload_bytes"]==36*4010000
assert not budget_status(b,now)["limited"]
# Full allowance is possible when measured payloads are small.
for _ in range(24):
    assert not budget_status(b,now)["exhausted"]
    for kind,n in [("metadata",5000),("image",4000000),("metadata",5000)]:
        budgeted_request(b,save,kind,transfer(n))
assert budget_status(b,now)["exhausted"] and b["metadata_requests"]==120 and b["image_requests"]==60
b=budget_state({},now)
def fail(_):raise TimeoutError()
try:budgeted_request(b,save,"image",fail)
except TimeoutError:pass
else:raise AssertionError("network error hidden")
assert b["image_requests"]==1 and b["payload_bytes"]==30000001
assert writes[-1]["payload_bytes"]==30000001
b["payload_bytes"]=780000000
assert budget_status(b,now)["exhausted"]
provider_cooldown(b,now,None)
tomorrow=now+dt.timedelta(hours=13)
assert budget_status(b,tomorrow)["provider_blocked"]
assert budget_state(b,tomorrow)["payload_bytes"]==0
assert not budget_status(b,now+dt.timedelta(hours=25))["provider_blocked"]
provider_cooldown(b,now,"172800")
assert budget_status(b,now+dt.timedelta(hours=25))["provider_blocked"]
for bad in [-1,1.5,True]:
    try:budget_status({**b,"metadata_requests":bad},now)
    except ValueError:pass
    else:raise AssertionError("malformed count accepted")
print("Satellite budget: 36 baseline + 24 reserve, payload reservation, boundary, rollover and 429 PASS")
