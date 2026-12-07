"""Load a previously validated model artifact and score feature rows."""
from pathlib import Path
import joblib
import pandas as pd
from ai.features import ensure_feature_contract

MODEL_PATH = Path("artifacts/firecloud_model.joblib")

def predict(frame: pd.DataFrame) -> pd.Series:
    if not MODEL_PATH.exists():
        raise FileNotFoundError("No trained model artifact is available.")
    bundle = joblib.load(MODEL_PATH)
    model = bundle["model"]
    X = ensure_feature_contract(frame)
    return pd.Series(model.predict_proba(X)[:, 1], index=frame.index, name="baseline_score")
