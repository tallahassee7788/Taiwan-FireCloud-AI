-- Apply ONLY to the dedicated V5 preview database.
CREATE TABLE IF NOT EXISTS v50_weather (id TEXT PRIMARY KEY CHECK(id='current'), payload TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS v50_quota (day TEXT PRIMARY KEY, reserved INTEGER NOT NULL CHECK(reserved>=0 AND reserved<=3000));
CREATE TABLE IF NOT EXISTS v50_lock (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, owner TEXT NOT NULL);

-- Validation-only data, physically separate from any future formal comparison.
CREATE TABLE IF NOT EXISTS v50_validation_forecasts (
 lat REAL NOT NULL, lon REAL NOT NULL, valid_time INTEGER NOT NULL,
 issued_at INTEGER NOT NULL, baseline REAL NOT NULL CHECK(baseline BETWEEN 0 AND 100),
 preview REAL NOT NULL CHECK(preview BETWEEN 0 AND 100),
 model TEXT NOT NULL CHECK(model IN ('ecmwf_ifs','gfs_seamless')),
 CHECK(valid_time-issued_at>=3600000),
 PRIMARY KEY(lat,lon,valid_time,issued_at)
);
CREATE TABLE IF NOT EXISTS v50_validation_observations (
 id TEXT PRIMARY KEY, lat REAL NOT NULL, lon REAL NOT NULL,
 observed_at INTEGER NOT NULL, valid_time INTEGER NOT NULL,
 observed REAL NOT NULL CHECK(observed BETWEEN 0 AND 100),
 CHECK(abs(observed_at-valid_time)<=3600000)
);
CREATE TABLE IF NOT EXISTS v50_comparison_control (
 id TEXT PRIMARY KEY CHECK(id='formal'), enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)), started_at INTEGER
);
INSERT OR IGNORE INTO v50_comparison_control(id,enabled) VALUES('formal',0);

-- Bounded, replace-in-place lossless copy; independent preview only.
CREATE TABLE IF NOT EXISTS v50_weather_compressed (id TEXT PRIMARY KEY CHECK(id='current'), data TEXT NOT NULL, original_bytes INTEGER NOT NULL, compressed_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, updated_at INTEGER NOT NULL);

-- Preview-only prospective evidence; bounded and losslessly compressed.
CREATE TABLE IF NOT EXISTS v50_forecast_evidence (
 fetched_at INTEGER PRIMARY KEY, available_at INTEGER NOT NULL CHECK(available_at>=fetched_at),
 data TEXT NOT NULL, original_bytes INTEGER NOT NULL, compressed_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL
);

-- Bounded dedicated preview scheduled execution evidence.
CREATE TABLE IF NOT EXISTS v50_schedule_runs (scheduled_at INTEGER PRIMARY KEY, started_at INTEGER NOT NULL, status TEXT NOT NULL, fetched_at INTEGER);

-- Only the latest independently acquired payload per CWA source; no expiry of weather archives is affected.
CREATE TABLE IF NOT EXISTS v50_cwa_cache (
 dataset_id TEXT PRIMARY KEY CHECK(dataset_id IN ('O-A0001-001','O-A0003-001')),
 last_slot INTEGER NOT NULL, last_attempt_at INTEGER NOT NULL, status TEXT NOT NULL,
 fetched_at INTEGER, payload TEXT, cooldown_until INTEGER NOT NULL DEFAULT 0
);

-- Isolated daily non-promotional audit summary; never removed with forecast retention.
CREATE TABLE IF NOT EXISTS v50_learning_audit (id TEXT PRIMARY KEY CHECK(id='latest'),day TEXT NOT NULL,fingerprint TEXT NOT NULL,payload TEXT NOT NULL,checked_at INTEGER NOT NULL);

-- Immutable losslessly compressed feature rows remain available after forecast archive eviction.
CREATE TABLE IF NOT EXISTS v50_reviewed_features (
 id TEXT PRIMARY KEY, archive_sha256 TEXT NOT NULL, data TEXT NOT NULL, original_bytes INTEGER NOT NULL,
 compressed_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS v50_candidate_weather_features (
 id TEXT PRIMARY KEY, archive_sha256 TEXT NOT NULL, data TEXT NOT NULL, original_bytes INTEGER NOT NULL,
 compressed_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, created_at INTEGER NOT NULL
);

-- Shadow-only model and exact feature backup; never read by the operational predictor. Immutable by input and policy.
CREATE TABLE IF NOT EXISTS v50_shadow_models (
 policy TEXT NOT NULL, dataset_sha256 TEXT NOT NULL, model_sha256 TEXT NOT NULL, data TEXT NOT NULL,
 original_bytes INTEGER NOT NULL, compressed_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL,
 created_at INTEGER NOT NULL, PRIMARY KEY(policy,dataset_sha256)
);

-- Cross-device human review, preview only. Images never enter feature tables.
CREATE TABLE IF NOT EXISTS v50_photo_reviews (
 id TEXT PRIMARY KEY, payload TEXT NOT NULL, thumbnail TEXT, thumb_hash TEXT NOT NULL,
 submitted_at INTEGER NOT NULL, reviewed_at INTEGER, final_grade INTEGER,
 CHECK ((reviewed_at IS NULL AND final_grade IS NULL) OR
 (reviewed_at IS NOT NULL AND thumbnail IS NULL AND final_grade IS NOT NULL AND final_grade BETWEEN 0 AND 5))
);
CREATE INDEX IF NOT EXISTS v50_review_queue ON v50_photo_reviews(reviewed_at, submitted_at);
CREATE TABLE IF NOT EXISTS v50_review_sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS v50_offshore_supplement (id TEXT PRIMARY KEY,data TEXT NOT NULL,original_bytes INTEGER NOT NULL,compressed_bytes INTEGER NOT NULL,sha256 TEXT NOT NULL);
