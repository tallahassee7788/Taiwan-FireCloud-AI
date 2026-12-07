"""Fetch configured CWA datasets and archive immutable raw JSON snapshots."""
from __future__ import annotations
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from .client import CWAClient

def main() -> None:
    dataset_ids = [x.strip() for x in os.getenv(
        "CWA_DATASET_IDS", "O-A0001-001,F-C0032-001"
    ).split(",") if x.strip()]
    out_dir = Path(os.getenv("DATA_DIR", "data")) / "raw" / "cwa"
    out_dir.mkdir(parents=True, exist_ok=True)
    client = CWAClient()
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    for dataset_id in dataset_ids:
        payload = client.fetch(dataset_id)
        target = out_dir / f"{dataset_id}_{stamp}.json"
        target.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        print(f"Saved {dataset_id}: {target}")

if __name__ == "__main__":
    main()
