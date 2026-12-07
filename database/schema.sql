PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS weather_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  observed_at TEXT,
  fetched_at TEXT NOT NULL,
  location_id TEXT,
  latitude REAL,
  longitude REAL,
  payload_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_weather_time ON weather_snapshots(fetched_at);
CREATE INDEX IF NOT EXISTS idx_weather_location ON weather_snapshots(location_id);

CREATE TABLE IF NOT EXISTS grid_cells (
  grid_id TEXT PRIMARY KEY,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  elevation_m REAL,
  land_mask INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS forecast_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  model_version TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  valid_at TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('sunrise','sunset')),
  grid_id TEXT NOT NULL,
  probability REAL NOT NULL CHECK(probability >= 0 AND probability <= 1),
  confidence_label TEXT,
  source_snapshot_ids TEXT,
  FOREIGN KEY(grid_id) REFERENCES grid_cells(grid_id)
);

CREATE INDEX IF NOT EXISTS idx_forecast_lookup
  ON forecast_runs(valid_at, period, grid_id);

CREATE TABLE IF NOT EXISTS field_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submitted_at TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('sunrise','sunset')),
  outcome TEXT NOT NULL CHECK(outcome IN ('obvious','slight','none','obscured','uncertain')),
  observer_rating INTEGER CHECK(observer_rating BETWEEN 1 AND 5),
  photo_object_key TEXT,
  review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK(review_status IN ('pending','verified','rejected')),
  reviewer_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_reports_observed ON field_reports(observed_at, period);

CREATE TABLE IF NOT EXISTS model_registry (
  model_version TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  artifact_key TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('candidate','approved','active','rejected','rolled_back'))
);

CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
