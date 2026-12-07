"""Feature utilities; astronomy and terrain feature providers are intentionally pluggable."""
from __future__ import annotations
import numpy as np
import pandas as pd
from backend.features.definitions import FEATURE_COLUMNS

def add_cyclic_wind_features(frame: pd.DataFrame) -> pd.DataFrame:
    out = frame.copy()
    if "wind_direction_deg" in out:
        radians = np.deg2rad(pd.to_numeric(out["wind_direction_deg"], errors="coerce"))
        out["wind_direction_sin"] = np.sin(radians)
        out["wind_direction_cos"] = np.cos(radians)
    return out

def ensure_feature_contract(frame: pd.DataFrame) -> pd.DataFrame:
    out = add_cyclic_wind_features(frame)
    for column in FEATURE_COLUMNS:
        if column not in out:
            out[column] = np.nan
        out[column] = pd.to_numeric(out[column], errors="coerce")
    return out[FEATURE_COLUMNS]
