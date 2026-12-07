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
            timeout=self.timeout,
        )
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict):
            raise ValueError(f"Unexpected CWA response for {dataset_id}")
        if payload.get("success") is False:
            raise RuntimeError(f"CWA API reported failure for {dataset_id}: {payload}")
        return payload
