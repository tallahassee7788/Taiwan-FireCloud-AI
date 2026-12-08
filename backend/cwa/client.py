"""Minimal CWA Open Data API client. Keeps raw payloads for schema auditing."""
from __future__ import annotations
import os
import requests
from typing import Any

BASE_URL = "https://opendata.cwa.gov.tw/api/v1/rest/datastore"

class CWAClient:
    def __init__(self, api_key: str | None = None, timeout: int = 40):
        self.api_key = api_key or os.getenv("CWA_API_KEY")
        if not self.api_key:
            raise RuntimeError("Missing CWA_API_KEY environment variable.")
        self.timeout = timeout

    def fetch(self, dataset_id: str) -> dict[str, Any]:
        url = f"{BASE_URL}/{dataset_id}"
        response = requests.get(
            url,
            params={"Authorization": self.api_key, "format": "JSON"},
            headers={"Cache-Control": "no-cache, no-store, max-age=0", "Pragma": "no-cache"},
            timeout=self.timeout,
        )
        print("CWA_HTTP", dataset_id, response.status_code, {k: response.headers.get(k) for k in ("Date", "Age", "Cache-Control", "Expires", "Last-Modified", "Via", "X-Cache", "CF-Cache-Status")})
        if not response.ok:
            raise RuntimeError(f"CWA HTTP {response.status_code} for {dataset_id}")
        payload = response.json()
        if not isinstance(payload, dict):
            raise ValueError(f"Unexpected CWA response for {dataset_id}")
        if payload.get("success") is False:
            raise RuntimeError(f"CWA API reported failure for {dataset_id}")
        return payload
