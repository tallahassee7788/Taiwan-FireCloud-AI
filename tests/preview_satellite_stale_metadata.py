"""Offline regression for stale metadata recovery: no upstream requests."""
import ast
import datetime as dt
import http.client
import json
import os
import pathlib
import socket
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from unittest.mock import patch

source=pathlib.Path("backend/weather/satellite_collect.py").read_text()
# Execute the actual functions without OpenCV imports or collector side effects.
tree=ast.parse(source)
names={"metadata","relay_allowed","collect_pair"}
subset=ast.Module(body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in names],type_ignores=[])
ns=dict(dt=dt,os=os,urllib=urllib,ET=ET,json=json,http=http,socket=socket,
        URL="https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/O-B0033-003.kmz",_relay=False)
exec(compile(subset,"satellite_collect.py","exec"),ns)
with tempfile.TemporaryDirectory() as d:
    p=pathlib.Path(d)
    ns["P"]=p
    requests=[]
    def fake_get(request,limit):
        requests.append(request)
        return f'<root><dataid>O-B0033-003</dataid><ProductURL>{ns["URL"]}</ProductURL><ObsTime><Datetime>2026-12-23T09:50:00+08:00</Datetime></ObsTime></root>'.encode()
    ns["get"]=fake_get
    with patch.dict(os.environ,{"CWA_API_KEY":"synthetic-test-key","SATELLITE_SCHEDULED":"true"}):
        assert ns["metadata"]().isoformat()=="2026-12-23T09:50:00+08:00"
        assert len(requests)==1 and "no-cache" in requests[0].get_header("Cache-control")
        assert requests[0].get_header("Pragma")=="no-cache"
        (p/"request-budget.json").write_text(json.dumps(dict(metadata_requests=1,image_requests=0)))
        ns["retry_seconds"]=lambda err,now,budget:90 if str(err)=="stale metadata" else 0
        for denied in (True,False):
            (p/"collection-error.json").write_text(json.dumps(dict(relay_denial_at=(dt.datetime.now(dt.timezone.utc)-dt.timedelta(hours=1 if denied else 25)).isoformat())))
            ns["_relay"]=False
            calls=[]
            def run():
                calls.append(ns["_relay"])
                if len(calls)==1:raise ValueError("stale metadata")
            ns["run"]=run
            with patch("time.sleep") as sleep:
                ns["collect_pair"]()
                sleep.assert_called_once_with(90)
            assert calls==[False,not denied],calls
        calls=[]
        def always_stale():
            calls.append(ns["_relay"])
            raise ValueError("stale metadata")
        ns["run"]=always_stale
        ns["_relay"]=False
        with patch("time.sleep"):
            try:ns["collect_pair"]()
            except ValueError:pass
            else:raise AssertionError("stale data accepted")
        assert len(calls)==2
print("Stale metadata route retry and denial guard PASS (offline)")
