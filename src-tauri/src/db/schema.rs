use crate::error::Result;
use rusqlite::Connection;

pub fn init(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS cases (
            id TEXT PRIMARY KEY,
            complaint_id TEXT NOT NULL,
            raw_url TEXT NOT NULL,
            final_url TEXT NOT NULL,
            domain TEXT NOT NULL,
            indicators TEXT NOT NULL,
            intel_status TEXT NOT NULL DEFAULT 'New',
            blacklist_status TEXT NOT NULL DEFAULT 'Unknown',
            blacklist_source TEXT,
            capture TEXT NOT NULL,
            domain_intel TEXT NOT NULL,
            payment_intel TEXT NOT NULL,
            website_risk TEXT NOT NULL,
            related_domains TEXT NOT NULL DEFAULT '[]',
            verification TEXT NOT NULL,
            schema_version TEXT NOT NULL DEFAULT '1.0.0',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS domain_snapshots (
            id TEXT PRIMARY KEY,
            domain TEXT NOT NULL,
            resolved_ips TEXT NOT NULL DEFAULT '[]',
            nameservers TEXT NOT NULL DEFAULT '[]',
            mx_records TEXT NOT NULL DEFAULT '[]',
            ssl_issuer TEXT,
            ssl_valid_to TEXT,
            domain_age_days INTEGER,
            registrar TEXT,
            captured_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS scoring_weights (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            weight_payment_gateway REAL NOT NULL DEFAULT 25.0,
            weight_anonymous_indicator REAL NOT NULL DEFAULT 15.0,
            weight_suspicious_indicator REAL NOT NULL DEFAULT 20.0,
            weight_illegal_gateway REAL NOT NULL DEFAULT 20.0,
            weight_domain_age REAL NOT NULL DEFAULT 10.0,
            weight_blacklist_match REAL NOT NULL DEFAULT 10.0,
            weight_lookalike REAL NOT NULL DEFAULT 15.0,
            weight_content_red_flags REAL NOT NULL DEFAULT 20.0,
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS local_blacklist (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            domain TEXT NOT NULL UNIQUE,
            source TEXT NOT NULL,
            reason TEXT NOT NULL,
            added_at TEXT NOT NULL DEFAULT (datetime('now')),
            active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS officers (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            rank_code TEXT NOT NULL,
            designation TEXT NOT NULL,
            is_issuing_authority INTEGER NOT NULL DEFAULT 0,
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            case_id TEXT,
            action TEXT NOT NULL,
            previous_hash TEXT,
            row_hash TEXT NOT NULL,
            payload TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (case_id) REFERENCES cases(id)
        );

        CREATE INDEX IF NOT EXISTS idx_cases_domain ON cases(domain);
        CREATE INDEX IF NOT EXISTS idx_cases_complaint_id ON cases(complaint_id);
        CREATE INDEX IF NOT EXISTS idx_domain_snapshots_domain ON domain_snapshots(domain);
        CREATE INDEX IF NOT EXISTS idx_audit_log_case_id ON audit_log(case_id);
        CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);

        -- Triggers for immutability and HITL enforcement
        CREATE TRIGGER IF NOT EXISTS notices_require_confirmed
        BEFORE INSERT ON cases
        FOR EACH ROW
        WHEN NEW.verification LIKE '%"Confirmed"%' OR NEW.verification LIKE '%"status":"Confirmed"%'
        BEGIN
            SELECT RAISE(ABORT, 'H1: notice requires CONFIRMED verification');
        END;

        CREATE TRIGGER IF NOT exists audit_append_only
        BEFORE DELETE ON audit_log
        FOR EACH ROW
        BEGIN
            SELECT RAISE(ABORT, 'H9: audit log is append-only');
        END;

        CREATE TRIGGER IF NOT exists cases_updated_at
        AFTER UPDATE ON cases
        FOR EACH ROW
        BEGIN
            UPDATE cases SET updated_at = datetime('now') WHERE id = OLD.id;
        END;
        "#,
    )?;
    Ok(())
}
