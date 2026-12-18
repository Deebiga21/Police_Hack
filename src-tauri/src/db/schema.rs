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
            blacklist_intel TEXT NOT NULL DEFAULT '{}',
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
            source TEXT NOT NULL DEFAULT 'Local Snapshot',
            captured_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS authorised_historical_sources (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            endpoint_template TEXT NOT NULL,
            api_key_header TEXT,
            api_key_value TEXT,
            enabled INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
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
            threshold_medium REAL NOT NULL DEFAULT 25.0,
            threshold_high REAL NOT NULL DEFAULT 50.0,
            threshold_critical REAL NOT NULL DEFAULT 75.0,
            updated_by TEXT,
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS officers (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            rank TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'Investigator',
            is_authorised_config INTEGER NOT NULL DEFAULT 0,
            is_issuing_authority INTEGER NOT NULL DEFAULT 0,
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT OR IGNORE INTO officers (id, name, rank, role, is_authorised_config, is_issuing_authority)
        VALUES
            ('officer-io', 'Investigating Officer', 'Inspector of Police', 'Investigator', 0, 0),
            ('officer-admin', 'Cyber Wing Supervisor', 'Deputy Inspector General of Police', 'Supervisor', 1, 1);

        CREATE TABLE IF NOT EXISTS classification_types (
            id TEXT PRIMARY KEY,
            label TEXT NOT NULL UNIQUE,
            kind TEXT NOT NULL DEFAULT 'both',
            enabled INTEGER NOT NULL DEFAULT 1,
            is_builtin INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT OR IGNORE INTO classification_types (id, label, kind, enabled, is_builtin)
        VALUES
            ('type-phishing', 'Phishing', 'both', 1, 1),
            ('type-fake', 'Fake', 'both', 1, 1),
            ('type-impersonation', 'Impersonation', 'both', 1, 1),
            ('type-fake-government', 'Fake Government', 'both', 1, 1),
            ('type-banking', 'Banking', 'both', 1, 1),
            ('type-investment', 'Investment', 'both', 1, 1),
            ('type-loan', 'Loan', 'both', 1, 1),
            ('type-job', 'Job', 'both', 1, 1),
            ('type-ecommerce', 'E-Commerce', 'both', 1, 1),
            ('type-customer-care', 'Customer Care', 'both', 1, 1),
            ('type-service-provider', 'Service Provider', 'both', 1, 1),
            ('type-social-login', 'Social Login', 'both', 1, 1),
            ('type-malware', 'Malware', 'both', 1, 1),
            ('type-scam-landing', 'Scam Landing Page', 'both', 1, 1),
            ('type-gambling', 'Gambling', 'both', 1, 1),
            ('type-illegal-content', 'Illegal Content', 'both', 1, 1),
            ('type-fraudulent-payment', 'Fraudulent Payment', 'both', 1, 1),
            ('type-crypto-scam', 'Crypto Scam', 'both', 1, 1),
            ('type-other-cyber-fraud', 'Other Cyber Fraud', 'both', 1, 1),
            ('type-undetermined', 'Undetermined', 'both', 1, 1),
            ('type-benign', 'Benign', 'both', 1, 1);

        CREATE TABLE IF NOT EXISTS local_blacklist (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            domain TEXT NOT NULL UNIQUE,
            indicator_type TEXT NOT NULL DEFAULT 'domain',
            source TEXT NOT NULL,
            reason TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'UNSPECIFIED',
            source_reliability TEXT NOT NULL DEFAULT 'Medium',
            confidence REAL NOT NULL DEFAULT 0.7,
            feed_id TEXT,
            added_at TEXT NOT NULL DEFAULT (datetime('now')),
            active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS configured_threat_feeds (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            local_file_path TEXT NOT NULL,
            reliability TEXT NOT NULL DEFAULT 'Medium',
            enabled INTEGER NOT NULL DEFAULT 1,
            entry_count INTEGER NOT NULL DEFAULT 0,
            last_loaded_at TEXT,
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

        CREATE TABLE IF NOT EXISTS evidence_files (
            id TEXT PRIMARY KEY,
            case_id TEXT NOT NULL,
            file_kind TEXT NOT NULL,
            file_path TEXT NOT NULL,
            sha256 TEXT NOT NULL,
            size_bytes INTEGER NOT NULL DEFAULT 0,
            created_by TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (case_id) REFERENCES cases(id)
        );

        CREATE TABLE IF NOT EXISTS notice_templates (
            id TEXT PRIMARY KEY,
            category TEXT NOT NULL UNIQUE,
            template_name TEXT NOT NULL,
            template_body TEXT NOT NULL,
            is_approved INTEGER NOT NULL DEFAULT 0,
            approved_by TEXT,
            approved_at TEXT,
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS monitoring_approvals (
            id TEXT PRIMARY KEY,
            case_id TEXT NOT NULL UNIQUE,
            url TEXT NOT NULL,
            domain TEXT NOT NULL,
            interval_minutes INTEGER NOT NULL DEFAULT 60,
            approved_by TEXT NOT NULL,
            approved_at TEXT NOT NULL DEFAULT (datetime('now')),
            revoked_at TEXT,
            is_active INTEGER NOT NULL DEFAULT 1,
            last_checked_at TEXT,
            last_snapshot_json TEXT,
            FOREIGN KEY (case_id) REFERENCES cases(id)
        );

        CREATE TABLE IF NOT EXISTS monitoring_alerts (
            id TEXT PRIMARY KEY,
            approval_id TEXT NOT NULL,
            case_id TEXT NOT NULL,
            domain TEXT NOT NULL,
            url TEXT NOT NULL,
            dimension TEXT NOT NULL,
            previous_value TEXT NOT NULL,
            new_value TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'Medium',
            acknowledged INTEGER NOT NULL DEFAULT 0,
            checked_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (case_id) REFERENCES cases(id)
        );

        CREATE TABLE IF NOT EXISTS monitoring_history (
            id TEXT PRIMARY KEY,
            approval_id TEXT NOT NULL,
            case_id TEXT NOT NULL,
            domain TEXT NOT NULL,
            url TEXT NOT NULL,
            checked_at TEXT NOT NULL DEFAULT (datetime('now')),
            availability TEXT NOT NULL,
            http_status INTEGER,
            changes_detected INTEGER NOT NULL DEFAULT 0,
            snapshot_json TEXT NOT NULL,
            error_detail TEXT,
            FOREIGN KEY (case_id) REFERENCES cases(id)
        );

        CREATE INDEX IF NOT EXISTS idx_cases_domain ON cases(domain);
        CREATE INDEX IF NOT EXISTS idx_cases_complaint_id ON cases(complaint_id);
        CREATE INDEX IF NOT EXISTS idx_domain_snapshots_domain ON domain_snapshots(domain);
        CREATE INDEX IF NOT EXISTS idx_audit_log_case_id ON audit_log(case_id);
        CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
        CREATE INDEX IF NOT EXISTS idx_evidence_files_case_id ON evidence_files(case_id);

        -- Triggers for immutability and HITL enforcement
        CREATE TRIGGER IF NOT EXISTS notices_require_confirmed
        BEFORE INSERT ON cases
        FOR EACH ROW
        WHEN NEW.verification LIKE '%"Confirmed"%' OR NEW.verification LIKE '%"status":"Confirmed"%'
        BEGIN
            SELECT RAISE(ABORT, 'H1: notice requires CONFIRMED verification');
        END;

        CREATE TRIGGER IF NOT EXISTS audit_append_only
        BEFORE DELETE ON audit_log
        FOR EACH ROW
        BEGIN
            SELECT RAISE(ABORT, 'H9: audit log is append-only');
        END;

        CREATE TRIGGER IF NOT EXISTS audit_append_only_no_update
        BEFORE UPDATE ON audit_log
        FOR EACH ROW
        BEGIN
            SELECT RAISE(ABORT, 'H9: audit log is append-only (updates forbidden)');
        END;

        CREATE TRIGGER IF NOT EXISTS evidence_files_immutable_update
        BEFORE UPDATE ON evidence_files
        FOR EACH ROW
        BEGIN
            SELECT RAISE(ABORT, 'P14: evidence_files is write-once');
        END;

        CREATE TRIGGER IF NOT EXISTS evidence_files_immutable_delete
        BEFORE DELETE ON evidence_files
        FOR EACH ROW
        BEGIN
            SELECT RAISE(ABORT, 'P14: evidence_files is write-once');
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
