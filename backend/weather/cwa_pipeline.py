"""Normalize CWA snapshots; emit idempotent D1 SQL without external dependencies."""
import argparse
import json
import math
import re
from datetime import datetime, timezone, timedelta
from pathlib import Path

TW = timezone(timedelta(hours=8))

def timestamp(value):
    dt = datetime.fromisoformat(value)
    return (dt if dt.tzinfo else dt.replace(tzinfo=TW)).astimezone(timezone.utc).isoformat(timespec="seconds")

def number(value, low, high):
    try:
        n = float(value)
        return n if math.isfinite(n) and low <= n <= high and n not in (-99, -999) else None
    except (TypeError, ValueError):
        return None

def normalize(payload, fetched):
    if str(payload.get("success")).lower() != "true":
        raise ValueError("CWA response unsuccessful")
    dataset = payload["result"]["resource_id"]
    records = payload["records"]
    rows = []
    if dataset in ("O-A0001-001", "O-A0003-001"):
        for s in records["Station"]:
            try:
                g, w = s["GeoInfo"], s["WeatherElement"]
                c = next((c for c in g["Coordinates"] if c["CoordinateName"] == "WGS84"), {})
                lat = number(c.get("StationLatitude"), -90, 90)
                lon = number(c.get("StationLongitude"), -180, 180)
                if lat is None or lon is None:
                    continue
                data = {"name": s["StationName"], "county": g.get("CountyName"),
                        "town": g.get("TownName"), "elevation_m": number(g.get("StationAltitude"), -100, 9000),
                        "temperature_c": number(w.get("AirTemperature"), -50, 65),
                        "humidity_pct": number(w.get("RelativeHumidity"), 0, 100),
                        "pressure_hpa": number(w.get("AirPressure"), 300, 1100),
                        "wind_speed_mps": number(w.get("WindSpeed"), 0, 150),
                        "wind_direction_deg": number(w.get("WindDirection"), 0, 360),
                        "precipitation_raw": w.get("Now", {}).get("Precipitation"),
                        "weather": w.get("Weather")}
                rows.append((dataset, s["StationId"], timestamp(s["ObsTime"]["DateTime"]), fetched, lat, lon, data))
            except (KeyError, ValueError, TypeError, AttributeError):
                # A malformed individual station must not discard the entire dataset.
                continue
    elif dataset == "F-C0032-001":
        for loc in records["location"]:
            windows = {}
            for element in loc["weatherElement"]:
                for t in element["time"]:
                    key = (timestamp(t["startTime"]), timestamp(t["endTime"]))
                    windows.setdefault(key, {})[element["elementName"]] = t["parameter"]
            for (start, end), fields in windows.items():
                if end <= start:
                    raise ValueError("Invalid forecast interval")
                data = {"valid_end": end, "weather": fields.get("Wx", {}).get("parameterName"),
                        "weather_code": fields.get("Wx", {}).get("parameterValue"),
                        "pop_pct": number(fields.get("PoP", {}).get("parameterName"), 0, 100),
                        "min_temperature_c": number(fields.get("MinT", {}).get("parameterName"), -80, 65),
                        "max_temperature_c": number(fields.get("MaxT", {}).get("parameterName"), -80, 65),
                        "comfort": fields.get("CI", {}).get("parameterName")}
                rows.append((dataset, loc["locationName"], start, fetched, None, None, data))
    else:
        raise ValueError("Unsupported dataset: " + dataset)
    if not rows:
        raise ValueError("Empty dataset")
    return rows

def sql_value(value):
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--input", type=Path, default=Path("data/raw/cwa"))
    p.add_argument("--output", type=Path, default=Path("data/normalized/cwa.sql"))
    args = p.parse_args()
    rows = []
    for path in sorted(args.input.glob("*.json")):
        match = re.search(r"_(\d{8}T\d{6}Z)\.json$", path.name)
        if not match:
            raise ValueError("Missing capture timestamp: " + path.name)
        fetched = datetime.strptime(match[1], "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc).isoformat(timespec="seconds")
        parsed = normalize(json.loads(path.read_text(encoding="utf-8")), fetched)
        rows.extend(parsed)
        print(path.name, len(parsed), "rows")
    if not rows:
        raise ValueError("No CWA rows")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    statements = []
    for dataset, loc, valid, fetched, lat, lon, data in rows:
        values = ("CWA", dataset, valid, fetched, loc, lat, lon, json.dumps(data, ensure_ascii=False, allow_nan=False))
        statements.append("INSERT INTO weather_snapshots (provider,dataset_id,observed_at,fetched_at,location_id,latitude,longitude,payload_json) SELECT " + ",".join(map(sql_value, values)) + " WHERE NOT EXISTS (SELECT 1 FROM weather_snapshots WHERE provider='CWA' AND dataset_id=" + sql_value(dataset) + " AND location_id=" + sql_value(loc) + " AND observed_at=" + sql_value(valid) + " AND fetched_at=" + sql_value(fetched) + ");")
    args.output.write_text("\n".join(statements)+"\n", encoding="utf-8")
    print("Normalized", len(rows), "rows")

if __name__ == "__main__":
    main()
