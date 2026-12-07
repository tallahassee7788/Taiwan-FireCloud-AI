# CWA pipeline v1.1

Verified source artifact: run 47752290021, 876 station records and 22 county forecasts.
Run python -m unittest discover -s tests, then python -m backend.weather.cwa_pipeline after fetching raw data.
Output: data/normalized/cwa.sql. Apply database/schema.sql first. Import SQL only after inspecting row counts and testing locally. No cloud credentials required for normalization.
Forecast observed_at represents interval start; payload_json.valid_end represents interval end. fetched_at is capture time, not provider forecast issue time. Precipitation is preserved raw until sentinel/unit semantics are verified. County forecasts are not point forecasts. Missing cloud layers, visibility and cloud base are not inferred.
D1 deployment, automated ingestion, retention policy, indexing and quota validation remain pending. Never commit API keys or raw snapshots.
