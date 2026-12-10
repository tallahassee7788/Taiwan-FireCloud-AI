"""Bounded CWA station ingestion with idempotent observation keys."""
import os
import re
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path
import requests
from backend.weather.cwa_pipeline import normalize
from backend.cwa.client import CWAClient

STATION_DATASETS = ("O-A0001-001", "O-A0003-001")
DAILY_ARCHIVE_LIMIT = 7200

def fresh_humidity(rows, now):
    return any(-10 <= (now-datetime.fromisoformat(row[2])).total_seconds()/60 <= 180
               and json.loads(row[7]).get("humidity_pct") is not None for row in rows)


def main():
    token, account, database = (os.getenv(k, "") for k in ("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_D1_DATABASE_ID"))
    if not token or not re.fullmatch(r"[0-9a-fA-F]{32}", account) or not re.fullmatch(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", database):
        raise SystemExit("Missing or invalid D1 configuration")
    base = f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{database}"
    session = requests.Session()
    session.headers["Authorization"] = "Bearer " + token
    def request(method, suffix="", **kwargs):
        try:
            res = session.request(method, base+suffix, timeout=60, **kwargs)
            if not res.ok:
                raise SystemExit(f"D1 HTTP {res.status_code}")
            body = res.json()
        except (requests.RequestException, ValueError):
            raise SystemExit("D1 transport or response error") from None
        if not body.get("success"):
            raise SystemExit("D1 API operation failed")
        return body["result"]
    def query(sql, params=()):
        result = request("POST", "/query", json={"sql":sql,"params":list(params)})
        if not result or not all(x.get("success") for x in result):
            raise SystemExit("D1 SQL failed")
        return result[0]
    if query("SELECT 1 AS ok")["results"] != [{"ok":1}]:
        raise SystemExit("Connection probe failed")
    print("D1 connection verified")
    size = request("GET").get("file_size")
    if not isinstance(size, (int,float)) or size < 0:
        raise SystemExit("D1 storage size unavailable; import blocked")
    print("D1 database bytes:", size)
    archive_status = "storage_guard" if size >= 400_000_000 else "verified"
    now = datetime.now(timezone.utc)
    rows = {}
    for path in sorted(Path("data/raw/cwa").glob("*.json")):
        match = re.search(r"_(\d{8}T\d{6}Z)\.json$", path.name)
        if not match:
            raise SystemExit("Invalid capture filename")
        fetched = datetime.strptime(match[1], "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc).isoformat(timespec="seconds")
        payload = json.loads(path.read_text(encoding="utf-8"))
        if payload.get("result",{}).get("resource_id") not in STATION_DATASETS:
            continue
        # Record original upstream timestamps before normalization; never log credentials.
        raw_times = {}
        for station in payload.get("records", {}).get("Station", []):
            raw = str(station.get("ObsTime", {}).get("DateTime", ""))
            raw_times[raw] = raw_times.get(raw, 0) + 1
        print("CWA_UPSTREAM capture UTC:", fetched, "validation UTC:", now.isoformat(),
              "raw observation timestamp counts:", json.dumps(raw_times, ensure_ascii=False))
        for dataset, loc, valid, fetched, lat, lon, data in normalize(payload, fetched):
            t = datetime.fromisoformat(valid)
            if not loc or not now-timedelta(hours=24) <= t <= now+timedelta(minutes=10):
                continue
            rows[(dataset,loc,valid)] = ("CWA",dataset,valid,fetched,loc,lat,lon,json.dumps(data,ensure_ascii=False,allow_nan=False))
    if not fresh_humidity(rows.values(), now):
        # Bounded cross-check of official REST and file delivery paths.
        candidates = []
        for dataset_id, file_api in ((STATION_DATASETS[1], False), (STATION_DATASETS[0], True), (STATION_DATASETS[1], True)):
            source = "file" if file_api else "rest"
            try:
                payload = CWAClient(timeout=25).fetch(dataset_id, file_api=file_api)
                captured = datetime.now(timezone.utc)
                if payload.get("result", {}).get("resource_id") != dataset_id:
                    raise ValueError("Unexpected fallback dataset")
                backup = {}
                for dataset, loc, valid, fetched, lat, lon, data in normalize(payload, captured.isoformat(timespec="seconds")):
                    t = datetime.fromisoformat(valid)
                    if loc and captured-timedelta(hours=24) <= t <= captured+timedelta(minutes=10):
                        data["delivery_source"] = source
                        backup[(dataset,loc,valid)] = ("CWA",dataset,valid,fetched,loc,lat,lon,json.dumps(data,ensure_ascii=False,allow_nan=False))
                ages = [(captured-datetime.fromisoformat(row[2])).total_seconds()/60 for row in backup.values()]
                valid_rows = {k: row for k, row in backup.items() if fresh_humidity([row], captured)}
                print("CWA_SOURCE", source, dataset_id, "total:", len(backup),
                      "humidity:", sum(json.loads(row[7]).get("humidity_pct") is not None for row in backup.values()),
                      "fresh:", sum(-10 <= age <= 180 for age in ages), "fresh humidity:", len(valid_rows),
                      "observation times:", sorted({row[2] for row in backup.values()}),
                      "age min/max:", (round(min(ages),1), round(max(ages),1)) if ages else None)
                if valid_rows:
                    candidates.append((source, dataset_id, valid_rows))
            except (requests.RequestException, ValueError, RuntimeError, KeyError, TypeError, AttributeError) as exc:
                print("CWA_SOURCE unavailable:", source, dataset_id, type(exc).__name__)
        now = datetime.now(timezone.utc)
        if candidates:
            source, dataset_id, selected = max(candidates, key=lambda c: sum(fresh_humidity([row], now) for row in c[2].values()))
            rows = {k: row for k, row in selected.items() if fresh_humidity([row], now)}
            print("CWA_SELECTED", source, dataset_id, len(rows))
    # Each official dataset has its own bounded station count; combined sources can exceed 1200.
    counts = {dataset: sum(row[1] == dataset for row in rows.values()) for dataset in STATION_DATASETS}
    print("CWA_SOURCE_COUNTS", counts, "combined:", len(rows))
    if not rows or any(n > 1200 for n in counts.values()) or len(rows) > 2400:
        raise SystemExit("Station count outside dual-source safety limits (1200 per dataset, 2400 combined)")
    values = list(rows.values())
    if archive_status == "verified":
        query("CREATE INDEX IF NOT EXISTS idx_cwa_observation ON weather_snapshots(provider,dataset_id,location_id,observed_at)")
        day = now.astimezone(timezone(timedelta(hours=8))).replace(hour=0,minute=0,second=0,microsecond=0).astimezone(timezone.utc).isoformat(timespec="seconds")
        day_end = (datetime.fromisoformat(day)+timedelta(days=1)).isoformat(timespec="seconds")
        used = query("SELECT COUNT(*) AS n FROM weather_snapshots WHERE fetched_at>=? AND fetched_at<? AND provider='CWA' AND dataset_id IN ('O-A0001-001','O-A0003-001')",(day,day_end))["results"][0]["n"]
        if used >= DAILY_ARCHIVE_LIMIT:
            archive_status = "daily_guard"
    if archive_status == "verified":
        inserted = verified = 0
        cols = "provider,dataset_id,observed_at,fetched_at,location_id,latitude,longitude,payload_json"
        archive_values = sorted(values, key=lambda row: (row[1] == "O-A0003-001", row[2]), reverse=True)
        processed = 0
        for i in range(0,len(archive_values),10):
            remaining = DAILY_ARCHIVE_LIMIT-used-inserted
            if remaining <= 0:
                break
            batch = archive_values[i:i+10]
            params = [v for row in batch for v in row]
            cte = "WITH incoming("+cols+") AS (VALUES "+",".join(["(?,?,?,?,?,?,?,?)"]*len(batch))+") "
            match = "w.provider=b.provider AND w.dataset_id=b.dataset_id AND w.location_id=b.location_id AND w.observed_at=b.observed_at"
            result = query(cte+"INSERT INTO weather_snapshots ("+cols+") SELECT "+",".join("b."+x for x in cols.split(","))+" FROM incoming b WHERE NOT EXISTS (SELECT 1 FROM weather_snapshots w WHERE "+match+") LIMIT MAX(0, ? - (SELECT COUNT(*) FROM weather_snapshots WHERE fetched_at>=? AND fetched_at<? AND provider='CWA' AND dataset_id IN ('O-A0001-001','O-A0003-001')))",params+[DAILY_ARCHIVE_LIMIT,day,day_end])
            changes = result.get("meta",{}).get("changes",0)
            inserted += changes
            n = query(cte+"SELECT COUNT(*) AS n FROM incoming b WHERE EXISTS (SELECT 1 FROM weather_snapshots w WHERE "+match+")",params)["results"][0]["n"]
            if n < changes:
                raise SystemExit("Station readback failed")
            verified += n
            processed += len(batch)
            if n != len(batch):
                archive_status = "daily_guard_partial"
                break
        print(f"Station observations: {len(values)}; inserted: {inserted}; verified: {verified}; daily prior rows: {used}")
        print("D1 station import and readback verified")
        if processed < len(values):
            archive_status = "daily_guard_partial"
    else:
        print("D1_ARCHIVE_SKIPPED", archive_status, "; fresh snapshot validation continues; no D1 readback claimed")
    # Publish fresh, verified observations independently of numerical forecast cooldown.
    # Diagnose upstream freshness separately from missing humidity.
    now = datetime.now(timezone.utc)
    ages = [(now-datetime.fromisoformat(row[2])).total_seconds()/60 for row in values]
    fresh = [row for row, age in zip(values, ages) if -10 <= age <= 180]
    print("CWA_DIAGNOSTICS total:", len(values), "fresh:", len(fresh),
          "valid humidity:", sum(json.loads(row[7]).get("humidity_pct") is not None for row in values),
          "fresh valid humidity:", sum(json.loads(row[7]).get("humidity_pct") is not None for row in fresh),
          "age minutes min/max:", round(min(ages),1), round(max(ages),1))
    latest = {}
    for row in values:
        _, dataset, observed, _, loc, lat, lon, payload = row
        if not now-timedelta(hours=3) <= datetime.fromisoformat(observed) <= now+timedelta(minutes=10):
            continue
        p = json.loads(payload)
        if p.get("humidity_pct") is None:
            continue
        if loc not in latest or observed > latest[loc]["observed_at"]:
            latest[loc] = dict(id=loc, dataset_id=dataset, delivery_source=p.get("delivery_source", "rest"), lat=lat, lon=lon, observed_at=observed, name=p.get("name"), humidity_pct=p["humidity_pct"], temperature_c=p.get("temperature_c"), elevation_m=p.get("elevation_m"), wind_speed_mps=p.get("wind_speed_mps"))
    health = dict(archive_status=archive_status, checked_at=now.isoformat(), status="healthy" if latest else "degraded", fresh_stations=len(latest), freshness_limit_minutes=180, reason=None if latest else "no_fresh_valid_humidity", prediction_mode="cwa_optional" if latest else "model_only")
    health_path = Path("frontend/weather/cwa-health.json")
    health_path.parent.mkdir(parents=True, exist_ok=True)
    health_path.write_text(json.dumps(health, ensure_ascii=False), encoding="utf-8")
    if not latest:
        raise SystemExit("No fresh valid humidity stations; existing publication preserved")
    out = Path("frontend/weather/cwa.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps(dict(generated_at=now.isoformat(), stations=list(latest.values())), ensure_ascii=False, allow_nan=False), encoding="utf-8")
    tmp.replace(out)
    print("CWA_PUBLICATION verified stations:", len(latest))


if __name__ == "__main__":
    main()
