"""Manual bounded D1 import. Credentials are never printed."""
import os
import re
from pathlib import Path
import requests

def main():
    token = os.environ["CLOUDFLARE_API_TOKEN"]
    account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
    database = os.environ["CLOUDFLARE_D1_DATABASE_ID"]
    if not token or not re.fullmatch(r"[0-9a-fA-F]{32}", account) or not re.fullmatch(r"[0-9a-fA-F-]{36}", database):
        raise SystemExit("Missing or invalid Cloudflare configuration")
    url = f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{database}/query"
    session = requests.Session()
    session.headers["Authorization"] = "Bearer " + token
    def query(sql):
        try:
            response = session.post(url, json={"sql":sql}, timeout=60)
            if not response.ok:
                raise SystemExit(f"D1 HTTP {response.status_code}")
            result = response.json()
        except (requests.RequestException, ValueError):
            raise SystemExit("D1 transport or response error") from None
        if not result.get("success") or not all(r.get("success") for r in result.get("result", [])):
            raise SystemExit("D1 query failed")
        return result["result"]
    lines = Path("data/normalized/cwa.sql").read_text(encoding="utf-8").splitlines()
    if not 1 <= len(lines) <= 2000 or not all(x.startswith("INSERT INTO weather_snapshots ") for x in lines):
        raise SystemExit("Unexpected import size or format")
    before = query("SELECT COUNT(*) AS n FROM weather_snapshots")[0]["results"][0]["n"]
    for i in range(0, len(lines), 25):
        query("\n".join(lines[i:i+25]))
    after = query("SELECT COUNT(*) AS n FROM weather_snapshots")[0]["results"][0]["n"]
    print(f"Import attempted: {len(lines)}; before: {before}; after: {after}; delta: {after-before}")
    if after-before != len(lines):
        raise SystemExit("Readback count differs; inspect duplicates or partial import")
    print("D1 import and readback verified")

if __name__ == "__main__":
    main()
