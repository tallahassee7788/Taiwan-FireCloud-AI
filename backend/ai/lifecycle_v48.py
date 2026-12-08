"""Record immutable run metadata; never publish operational models."""
import hashlib
import json
import os
from pathlib import Path
from datetime import datetime, timezone

out = Path("training-output")
report = json.loads((out / "report.json").read_text())
dataset = Path("training-data/firecloud-training-candidates.json")
def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
manifest = {
    "version": "4.8",
    "generated_at": datetime.now(timezone.utc).isoformat(),
    "run_id": os.environ.get("RUN_ID"),
    "run_attempt": os.environ.get("RUN_ATTEMPT"),
    "commit": os.environ.get("COMMIT"),
    "dataset_sha256": digest(dataset) if dataset.exists() else None,
    "report_sha256": digest(out / "report.json"),
    "operational_weight": 0,
    "models": {},
}
for period, m in report["models"].items():
    model = out / (period + ".txt")
    passed = (m["status"] == "trained_experimental" and model.is_file()
              and m["baseline_mae"] > 0 and m["mae"] <= .95 * m["baseline_mae"])
    manifest["models"][period] = {
        "status": "research_candidate" if passed else "not_qualified",
        "model_sha256": digest(model) if model.is_file() else None,
        "mae": m.get("mae"),
        "baseline_mae": m.get("baseline_mae"),
        "operational_approved": False,
    }
(out / "lifecycle.json").write_text(json.dumps(manifest, indent=2))
print(json.dumps(manifest, indent=2))
