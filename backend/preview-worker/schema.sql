-- Apply ONLY to the dedicated V5 preview database.
CREATE TABLE IF NOT EXISTS v50_weather (id TEXT PRIMARY KEY CHECK(id='current'), payload TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS v50_quota (day TEXT PRIMARY KEY, reserved INTEGER NOT NULL CHECK(reserved>=0 AND reserved<=3000));
CREATE TABLE IF NOT EXISTS v50_lock (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, owner TEXT NOT NULL);
