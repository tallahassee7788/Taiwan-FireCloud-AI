"""Conservative recursive extraction helpers; dataset-specific parsers come next."""
from __future__ import annotations
from typing import Any

def walk_dicts(value: Any):
    """Yield every nested dict in a CWA JSON payload."""
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from walk_dicts(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk_dicts(child)

def discover_field_names(payload: dict) -> list[str]:
    """Return unique key names to help inspect real dataset schemas."""
    names = set()
    for item in walk_dicts(payload):
        names.update(item.keys())
    return sorted(str(x) for x in names)

def summarize_payload(payload: dict) -> dict:
    return {
        "success": payload.get("success"),
        "records_keys": sorted(payload.get("records", {}).keys())
            if isinstance(payload.get("records"), dict) else [],
        "field_names": discover_field_names(payload),
    }
