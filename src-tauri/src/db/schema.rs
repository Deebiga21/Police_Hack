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

        CREATE INDEX IF NOT EXISTS cases_import_lookup ON cases(complaint_id, raw_url);
        CREATE INDEX IF NOT EXISTS cases_domain_lookup ON cases(domain);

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

        CREATE TABLE IF NOT EXISTS notices (
            id TEXT PRIMARY KEY,
            case_id TEXT NOT NULL,
            format TEXT NOT NULL,
            file_path TEXT NOT NULL,
            issued_by TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (case_id) REFERENCES cases(id)
        );

        CREATE INDEX IF NOT EXISTS idx_cases_domain ON cases(domain);
        CREATE INDEX IF NOT EXISTS idx_cases_complaint_id ON cases(complaint_id);
        CREATE INDEX IF NOT EXISTS idx_domain_snapshots_domain ON domain_snapshots(domain);
        CREATE INDEX IF NOT EXISTS idx_audit_log_case_id ON audit_log(case_id);
        CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
        CREATE INDEX IF NOT EXISTS idx_notices_case_id ON notices(case_id);

        CREATE TABLE IF NOT EXISTS monitor_jobs(
          case_id TEXT PRIMARY KEY REFERENCES cases(id), minutes INTEGER NOT NULL, due TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS investigation_log(
          id INTEGER PRIMARY KEY,case_id TEXT NOT NULL REFERENCES cases(id),
          at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,kind TEXT NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)));
        CREATE INDEX IF NOT EXISTS investigation_history ON investigation_log(case_id,kind,id);
        CREATE TABLE IF NOT EXISTS alert_receipts(id INTEGER PRIMARY KEY REFERENCES investigation_log(id),
          at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS intelligence_feed(
          domain TEXT NOT NULL,source TEXT NOT NULL,reason TEXT NOT NULL,status TEXT NOT NULL,
          confidence INTEGER NOT NULL,observed_at TEXT NOT NULL,PRIMARY KEY(domain,source));
        CREATE TABLE IF NOT EXISTS risk_limits(id INTEGER PRIMARY KEY CHECK(id=1),
          medium INTEGER NOT NULL, high INTEGER NOT NULL, critical INTEGER NOT NULL);
        CREATE TRIGGER IF NOT EXISTS immutable_investigation_update BEFORE UPDATE ON investigation_log
          BEGIN SELECT RAISE(ABORT, 'Investigation history is immutable'); END;
        CREATE TRIGGER IF NOT EXISTS immutable_investigation_delete BEFORE DELETE ON investigation_log
          BEGIN SELECT RAISE(ABORT, 'Investigation history is immutable'); END;

        -- Triggers for immutability and HITL enforcement
        CREATE TRIGGER IF NOT EXISTS notices_require_confirmed
        BEFORE INSERT ON cases
        FOR EACH ROW
        WHEN NEW.verification LIKE '%"Confirmed"%' OR NEW.verification LIKE '%"status":"Confirmed"%'
        BEGIN
            SELECT RAISE(ABORT, 'H1: notice requires CONFIRMED verification');
        END;

        CREATE TRIGGER IF NOT EXISTS notices_table_require_confirmed
        BEFORE INSERT ON notices
        FOR EACH ROW
        WHEN (SELECT json_extract(verification, '$.status') FROM cases WHERE id = NEW.case_id) IS NOT 'Confirmed'
        BEGIN
            SELECT RAISE(ABORT, 'H1: notice requires CONFIRMED case verification');
        END;

        CREATE TRIGGER IF NOT exists audit_append_only
        BEFORE DELETE ON audit_log
        FOR EACH ROW
        BEGIN
            SELECT RAISE(ABORT, 'H9: audit log is append-only');
        END;

        CREATE TRIGGER IF NOT EXISTS audit_no_update
        BEFORE UPDATE ON audit_log
        FOR EACH ROW
        BEGIN
            SELECT RAISE(ABORT, 'H9: audit log is append-only (updates prohibited)');
        END;

        CREATE TRIGGER IF NOT EXISTS evidence_immutable_on_cases
        BEFORE UPDATE ON cases
        FOR EACH ROW
        WHEN json_extract(OLD.capture, '$.screenshot_sha256') IS NOT NULL
         AND json_extract(OLD.capture, '$.screenshot_sha256') != ''
         AND (
             json_extract(NEW.capture, '$.screenshot_sha256') IS NOT json_extract(OLD.capture, '$.screenshot_sha256')
             OR json_extract(NEW.capture, '$.screenshot_path') IS NOT json_extract(OLD.capture, '$.screenshot_path')
         )
        BEGIN
            SELECT RAISE(ABORT, 'P14: captured evidence and SHA-256 are immutable');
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contracts::case_record::CaseRecord;
    use crate::db::cases::insert_case;

    #[test]
    fn sqlite_triggers_enforce_audit_immutability_evidence_immutability_and_h1_notices() {
        let conn = Connection::open_in_memory().unwrap();
        init(&conn).unwrap();

        let mut c = CaseRecord::default();
        c.id = "case-trig-1".into();
        c.complaint_id = "TN-NCRP-2026-88888".into();
        c.domain = "trig.test".into();
        c.capture.screenshot_sha256 = Some("a".repeat(64));
        c.capture.screenshot_path = Some("shot.png".into());
        insert_case(&conn, &c).unwrap();

        // H9: UPDATE on audit_log must abort
        let upd_audit = conn.execute("UPDATE audit_log SET payload = 'tampered'", []);
        assert!(upd_audit.is_err());

        // P14: mutating capture.screenshot_sha256 on cases must abort
        let tamper_ev = conn.execute(
            "UPDATE cases SET capture = json_set(capture, '$.screenshot_sha256', 'deadbeef') WHERE id = 'case-trig-1'",
            [],
        );
        assert!(tamper_ev.is_err());

        // H1: inserting notice for Pending case must abort
        let bad_notice = conn.execute(
            "INSERT INTO notices (id, case_id, format, file_path, issued_by) VALUES ('n1', 'case-trig-1', 'docx', 'a.docx', 'DIG')",
            [],
        );
        assert!(bad_notice.is_err());
    }
}
