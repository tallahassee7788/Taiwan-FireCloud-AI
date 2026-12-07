"""Train a baseline LightGBM classifier from reviewed, time-stamped labels."""
from __future__ import annotations
import json
from pathlib import Path
import pandas as pd
import joblib
from lightgbm import LGBMClassifier
from sklearn.metrics import roc_auc_score, log_loss, brier_score_loss
from backend.features.definitions import FEATURE_COLUMNS
from ai.features import ensure_feature_contract

INPUT = Path("data/training_examples.csv")
OUT = Path("artifacts")
MIN_ROWS = 150

def main():
    if not INPUT.exists():
        raise SystemExit(f"Training data missing: {INPUT}. No model was trained.")
    df = pd.read_csv(INPUT)
    required = {"event_time", "target", "label_quality"}
    missing = required - set(df.columns)
    if missing:
        raise SystemExit(f"Missing required columns: {sorted(missing)}")
    df = df[df["label_quality"].astype(str).str.lower().eq("verified")].copy()
    df["event_time"] = pd.to_datetime(df["event_time"], utc=True, errors="coerce")
    df = df.dropna(subset=["event_time", "target"]).sort_values("event_time")
    df = df[df["target"].isin([0, 1])]
    if len(df) < MIN_ROWS or df["target"].nunique() < 2:
        raise SystemExit(
            f"Insufficient verified data ({len(df)} rows). Need >= {MIN_ROWS} "
            "and both target classes. No model was trained."
        )

    # Chronological holdout: latest 20% is never used for fitting.
    split = int(len(df) * 0.8)
    train, valid = df.iloc[:split], df.iloc[split:]
    if train["target"].nunique() < 2 or valid["target"].nunique() < 2:
        raise SystemExit("Temporal split lacks both classes in train or validation.")
    X_train = ensure_feature_contract(train)
    X_valid = ensure_feature_contract(valid)
    model = LGBMClassifier(
        objective="binary", n_estimators=350, learning_rate=0.035,
        num_leaves=15, max_depth=-1, subsample=0.85,
        colsample_bytree=0.85, reg_lambda=2.0, random_state=42,
        verbosity=-1,
    )
    model.fit(X_train, train["target"].astype(int))
    prob = model.predict_proba(X_valid)[:, 1]
    metrics = {
        "rows_total": int(len(df)),
        "rows_train": int(len(train)),
        "rows_validation": int(len(valid)),
        "validation_start": valid["event_time"].min().isoformat(),
        "validation_end": valid["event_time"].max().isoformat(),
        "roc_auc": float(roc_auc_score(valid["target"], prob)),
        "log_loss": float(log_loss(valid["target"], prob, labels=[0, 1])),
        "brier_score": float(brier_score_loss(valid["target"], prob)),
        "note": "Uncalibrated baseline; do not publish until calibration and review gates pass.",
    }
    OUT.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "features": FEATURE_COLUMNS, "version": "v1-baseline"}, OUT / "firecloud_model.joblib")
    (OUT / "model_metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(json.dumps(metrics, indent=2))

if __name__ == "__main__":
    main()
