"""Section K verification tests: 21-type configurable SQLite taxonomy & officer RBAC."""
import sqlite3
from pathlib import Path

SCHEMA_PATH = Path(__file__).resolve().parent.parent / "src-tauri" / "src" / "db" / "schema.rs"

EXPECTED_21_TYPES = {
    "Phishing",
    "Fake",
    "Impersonation",
    "Fake Government",
    "Banking",
    "Investment",
    "Loan",
    "Job",
    "E-Commerce",
    "Customer Care",
    "Service Provider",
    "Social Login",
    "Malware",
    "Scam Landing Page",
    "Gambling",
    "Illegal Content",
    "Fraudulent Payment",
    "Crypto Scam",
    "Other Cyber Fraud",
    "Undetermined",
    "Benign",
}


def test_schema_seeds_all_21_classification_types_and_officers():
    rs_text = SCHEMA_PATH.read_text(encoding="utf-8")
    start = rs_text.index('r#"') + 3
    end = rs_text.index('"#', start)
    sql = rs_text[start:end]

    conn = sqlite3.connect(":memory:")
    conn.executescript(sql)
    # The officer inserts run after migrations. Issuing authority is demo-only.
    import re
    inserts = re.findall(r'r#"(\s*INSERT OR IGNORE INTO officers.*?)"#', rs_text[end:], re.S)
    assert len(inserts) == 2
    conn.executescript(inserts[0])
    assert conn.execute("SELECT count(*) FROM officers WHERE is_issuing_authority=1").fetchone()[0] == 0
    conn.executescript(inserts[1])

    labels = {
        row[0]
        for row in conn.execute("SELECT label FROM classification_types WHERE enabled = 1").fetchall()
    }
    assert EXPECTED_21_TYPES.issubset(labels)

    officers = {
        row[0]: (row[1], row[2])
        for row in conn.execute(
            "SELECT id, is_authorised_config, is_issuing_authority FROM officers"
        ).fetchall()
    }
    assert officers["officer-io"] == (0, 0)
    assert officers["officer-admin"] == (1, 1)
