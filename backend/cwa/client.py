"""Minimal CWA Open Data API client. Keeps raw payloads for schema auditing."""
from __future__ import annotations
import os
import re
import requests
from typing import Any

BASE_URL = "https://opendata.cwa.gov.tw/api/v1/rest/datastore"

class CWAClient:
    def __init__(self, api_key: str | None = None, timeout: int = 40):
        self.api_key = api_key or os.getenv("CWA_API_KEY")
        if not self.api_key:
            raise RuntimeError("Missing CWA_API_KEY environment variable.")
        self.timeout = timeout

    def fetch(self, dataset_id: str, file_api: bool = False) -> dict[str, Any]:
        endpoint = "https://opendata.cwa.gov.tw/fileapi/v1/opendataapi" if file_api else BASE_URL
        url = f"{endpoint}/{dataset_id}"
        response = requests.get(
            url,
            params={"Authorization": self.api_key, "format": "JSON"},
            headers={"Cache-Control": "no-cache, no-store, max-age=0", "Pragma": "no-cache"},
            timeout=self.timeout,
        )
        print("CWA_HTTP", "file" if file_api else "rest", dataset_id, response.status_code, {k: response.headers.get(k) for k in ("Date", "Age", "Cache-Control", "Expires", "Last-Modified", "Via", "X-Cache", "CF-Cache-Status", "ETag")})
        if not response.ok:
            raise RuntimeError(f"CWA HTTP {response.status_code} for {dataset_id}")
        payload = response.json()
        if not isinstance(payload, dict):
            raise ValueError(f"Unexpected CWA response for {dataset_id}")
        if file_api:
            return normalize_file_payload(payload, dataset_id)
        if payload.get("success") is False:
            raise RuntimeError(f"CWA API reported failure for {dataset_id}")
        return payload

FILE_DATASET_ALIASES = {"O-A0003-001": {"O-A0003-001", "O-A0003_001"}}

def normalize_file_payload(payload, dataset_id):
    allowed_ids = FILE_DATASET_ALIASES.get(dataset_id, {dataset_id})
    # Accept only a matching official file envelope or a matching REST envelope.
    if payload.get("result", {}).get("resource_id") == dataset_id:
        return payload
    root = payload.get("cwaopendata", payload)
    # Log only structural keys and allowlisted dataset identifiers, never raw values.
    print("CWA_FILE_ENVELOPE", dataset_id, "top:", sorted(payload), "root:", sorted(root) if isinstance(root, dict) else type(root).__name__)
    if not isinstance(root, dict):
        raise ValueError("Invalid file envelope")
    identities = [root[k] for k in ("dataid", "dataId", "dataID") if k in root]
    print("CWA_FILE_IDENTITY", dataset_id, "fields:", [k for k in ("dataid", "dataId", "dataID") if k in root], "matches:", [isinstance(v, str) and v in allowed_ids for v in identities])
    safe_ids = [v if isinstance(v, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", v) else "<redacted>" for v in identities]
    print("CWA_FILE_ACTUAL_ID", dataset_id, safe_ids)
    if not identities or any(not isinstance(v, str) or v not in allowed_ids for v in identities):
        raise ValueError("File dataset identity mismatch")
    dataset = root.get("dataset", {})
    stations = dataset.get("Station") or dataset.get("station")
    if stations is None and isinstance(dataset.get("Stations"), dict):
        stations = dataset["Stations"].get("Station")
    if isinstance(stations, dict) and "StationId" in stations:
        stations = [stations]
    if not isinstance(stations, list) or not stations:
        print("CWA_FILE_SCHEMA", dataset_id, "root keys:", sorted(root), "dataset keys:", sorted(dataset) if isinstance(dataset, dict) else type(dataset).__name__)
    if not isinstance(stations, list) or not stations:
        raise ValueError("Missing file station array")
    print("CWA_FILE_METADATA", dataset_id, "sent:", root.get("sent"))
    return {"success": True, "result": {"resource_id": dataset_id}, "records": {"Station": stations}}
