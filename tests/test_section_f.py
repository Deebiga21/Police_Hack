"""Section F local blacklist & threat feed verification tests (offline SQLite + seed feed)."""
import json
import sqlite3
from pathlib import Path

SEED_PATH = Path(__file__).resolve().parent.parent / "scripts" / "seed_blacklist.json"
SCHEMA_PATH = Path(__file__).resolve().parent.parent / "src-tauri" / "src" / "db" / "schema.rs"


def test_seed_blacklist_has_synthetic_only_indicators():
    data = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    assert data["synthetic_only"] is True
    assert len(data["domains"]) > 0
    for d in data["domains"]:
        assert d["value"].endswith(".test")
        assert "category" in d and "source" in d and "confidence" in d


def test_schema_blacklist_and_threat_feed_tables_create_cleanly():
    # Extract the SQL batch inside schema.rs and execute it against in-memory SQLite
    rs_text = SCHEMA_PATH.read_text(encoding="utf-8")
    start = rs_text.index('r#"') + 3
    end = rs_text.index('"#', start)
    sql = rs_text[start:end]

    conn = sqlite3.connect(":memory:")
    conn.executescript(sql)

    tables = {
        row[0]
        for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    assert "local_blacklist" in tables
    assert "configured_threat_feeds" in tables
    assert "authorised_historical_sources" in tables

    # Verify default datetime('now') works after the schema fix
    conn.execute(
        "INSERT INTO local_blacklist (domain, indicator_type, source, reason, category, source_reliability, confidence) "
        "VALUES ('phish.test', 'domain', 'Local Seed', 'Credential phishing', 'PHISHING', 'High', 0.95)"
    )
    row = conn.execute(
        "SELECT domain, source, category, source_reliability, added_at FROM local_blacklist WHERE domain='phish.test'"
    ).fetchone()
    assert row[0] == "phish.test"
    assert row[2] == "PHISHING"
    assert row[3] == "High"
    assert row[4] is not None
