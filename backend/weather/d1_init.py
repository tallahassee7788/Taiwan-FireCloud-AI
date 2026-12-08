"""Initialize existing D1 schema and verify a uniquely scoped CRUD probe."""
import os
import re
import sqlite3
import uuid
from pathlib import Path
import requests

def main():
    token = os.getenv("CLOUDFLARE_API_TOKEN", "")
    account = os.getenv("CLOUDFLARE_ACCOUNT_ID", "")
    database = os.getenv("CLOUDFLARE_D1_DATABASE_ID", "")
    missing = [name for name, value in (
        ("CLOUDFLARE_API_TOKEN", token),
        ("CLOUDFLARE_ACCOUNT_ID", account),
        ("CLOUDFLARE_D1_DATABASE_ID", database),
    ) if not value.strip()]
    if missing:
        raise SystemExit("Missing GitHub Actions secrets: " + ", ".join(missing))
    if not re.fullmatch(r"[0-9a-fA-F]{32}", account):
        raise SystemExit("Invalid CLOUDFLARE_ACCOUNT_ID format")
    if not re.fullmatch(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", database):
        raise SystemExit("Invalid CLOUDFLARE_D1_DATABASE_ID format")
    url = f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{database}/query"
    session = requests.Session()
    session.headers["Authorization"] = "Bearer " + token
    def query(sql, params=()):
        try:
            response = session.post(url, json={"sql": sql, "params": list(params)}, timeout=45)
            if not response.ok:
                raise SystemExit(f"D1 HTTP {response.status_code}")
            body = response.json()
        except (requests.RequestException, ValueError):
            raise SystemExit("D1 transport or response error") from None
        results = body.get("result")
        if not body.get("success") or not isinstance(results, list) or not results or not all(r.get("success") for r in results):
            raise SystemExit("D1 query failed")
        return results[0].get("results", [])
    if query("SELECT 1 AS ok") != [{"ok": 1}]:
        raise SystemExit("Connection probe failed")
    print("D1 connection verified")
    schema = Path("database/schema.sql").read_text(encoding="utf-8")
    statements, buf = [], ""
    for line in schema.splitlines():
        buf += line + "\n"
        if sqlite3.complete_statement(buf):
            stmt = buf.strip()
            buf = ""
            if stmt.upper().startswith("PRAGMA FOREIGN_KEYS"):
                continue
            if not stmt.upper().startswith(("CREATE TABLE IF NOT EXISTS ", "CREATE INDEX IF NOT EXISTS ")):
                raise SystemExit("Unexpected schema statement")
            statements.append(stmt)
    if buf.strip():
        raise SystemExit("Incomplete schema")
    with sqlite3.connect(":memory:") as local:
        local.executescript(schema)
        expected = set(local.execute("SELECT type,name FROM sqlite_master WHERE type IN ('table','index') AND name NOT LIKE 'sqlite_%'"))
    for stmt in statements:
        query(stmt)
    actual = {(r["type"], r["name"]) for r in query("SELECT type,name FROM sqlite_master WHERE type IN ('table','index')")}
    if not expected <= actual:
        raise SystemExit("Schema object verification failed")
    print(f"Schema verified: {len(expected)} named tables and indexes")
    key = "d1-init-probe-" + uuid.uuid4().hex
    try:
        query("INSERT INTO app_config(key,value,updated_at) VALUES(?,?,datetime('now'))", (key,"probe"))
        if query("SELECT value FROM app_config WHERE key=?", (key,)) != [{"value":"probe"}]:
            raise SystemExit("Insert readback failed")
        query("UPDATE app_config SET value=? WHERE key=?", ("updated",key))
        if query("SELECT value FROM app_config WHERE key=?", (key,)) != [{"value":"updated"}]:
            raise SystemExit("Update readback failed")
    finally:
        query("DELETE FROM app_config WHERE key=?", (key,))
    if query("SELECT value FROM app_config WHERE key=?", (key,)):
        raise SystemExit("Probe cleanup failed")
    print("D1 insert/update/read/delete verified; probe removed")
if __name__ == "__main__":
    main()
