use crate::contracts::case_record::{CaseRecord, VerificationStatus};
use crate::error::{KavalanError, Result};
use rusqlite::Connection;
use serde_json;
use sha2::Digest;

impl CaseRecord {
    pub fn incomplete_capture(&self) -> bool {
        self.capture.status != crate::contracts::case_record::CaptureStatus::Success
            || self
                .capture
                .screenshot_sha256
                .as_deref()
                .is_none_or(|h| h.len() != 64 || !h.bytes().all(|b| b.is_ascii_hexdigit()))
            || self
                .capture
                .screenshot_path
                .as_deref()
                .is_none_or(str::is_empty)
    }

    pub fn assessment_level(&self) -> String {
        if self.incomplete_capture() {
            "Partial — further examination required".into()
        } else {
            format!("{:?}", self.website_risk.risk_level)
        }
    }

    pub fn assessment_category(&self) -> &str {
        if self.incomplete_capture()
            && (self.website_risk.risk_level == crate::contracts::case_record::RiskLevel::Low
                || self
                    .website_risk
                    .fraud_type
                    .to_ascii_lowercase()
                    .starts_with("benign"))
        {
            "Undetermined — further examination required"
        } else {
            &self.website_risk.fraud_type
        }
    }
}

pub fn insert_case(conn: &Connection, case: &CaseRecord) -> Result<()> {
    conn.execute(
        r#"
        INSERT INTO cases (id, complaint_id, raw_url, final_url, domain, indicators,
            intel_status, blacklist_status, blacklist_source, capture, domain_intel,
            payment_intel, website_risk, related_domains, verification, schema_version)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
        "#,
        rusqlite::params![
            case.id,
            case.complaint_id,
            case.raw_url,
            case.final_url,
            case.domain,
            serde_json::to_string(&case.indicators).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.intel_status).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.blacklist_status)
                .map_err(|e| KavalanError::SerdeJson(e))?,
            case.blacklist_source,
            serde_json::to_string(&case.capture).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.domain_intel).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.payment_intel).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.website_risk).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.related_domains).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.verification).map_err(|e| KavalanError::SerdeJson(e))?,
            case.schema_version,
        ],
    )?;
    audit_log(
        conn,
        Some(&case.id),
        "ingest_case",
        &serde_json::to_string(case).map_err(|e| KavalanError::SerdeJson(e))?,
    )
}

pub fn list_cases(conn: &Connection) -> Result<Vec<CaseRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, complaint_id, raw_url, final_url, domain, indicators, intel_status,
            blacklist_status, blacklist_source, capture, domain_intel, payment_intel,
            website_risk, related_domains, verification, schema_version FROM cases
         WHERE ?1 OR id NOT IN ('demo-case-001','demo-case-002','demo-case-003')
         ORDER BY created_at DESC, rowid DESC",
    )?;
    let demo = crate::db::connection::demo_mode();
    let rows = stmt.query_map([demo], |row| {
        Ok(CaseRecord {
            id: row.get(0)?,
            complaint_id: row.get(1)?,
            raw_url: row.get(2)?,
            final_url: row.get(3)?,
            domain: row.get(4)?,
            indicators: serde_json::from_str(&row.get::<_, String>(5)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    5,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            intel_status: serde_json::from_str(&row.get::<_, String>(6)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    6,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            blacklist_status: serde_json::from_str(&row.get::<_, String>(7)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    7,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            blacklist_source: row.get(8)?,
            capture: serde_json::from_str(&row.get::<_, String>(9)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    9,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            domain_intel: serde_json::from_str(&row.get::<_, String>(10)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    10,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            payment_intel: serde_json::from_str(&row.get::<_, String>(11)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    11,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            website_risk: serde_json::from_str(&row.get::<_, String>(12)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    12,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            related_domains: serde_json::from_str(&row.get::<_, String>(13)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    13,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            verification: serde_json::from_str(&row.get::<_, String>(14)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    14,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            narration: String::new(),
            schema_version: row.get(15)?,
        })
    })?;
    let mut cases = Vec::new();
    for row in rows {
        cases.push(row?);
    }
    Ok(cases)
}

pub fn get_case(conn: &Connection, case_id: &str) -> Result<Option<CaseRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, complaint_id, raw_url, final_url, domain, indicators, intel_status,
            blacklist_status, blacklist_source, capture, domain_intel, payment_intel,
            website_risk, related_domains, verification, schema_version FROM cases
         WHERE id = ?1",
    )?;
    let row = stmt.query_row(rusqlite::params![case_id], |row| {
        Ok(CaseRecord {
            id: row.get(0)?,
            complaint_id: row.get(1)?,
            raw_url: row.get(2)?,
            final_url: row.get(3)?,
            domain: row.get(4)?,
            indicators: serde_json::from_str(&row.get::<_, String>(5)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    5,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            intel_status: serde_json::from_str(&row.get::<_, String>(6)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    6,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            blacklist_status: serde_json::from_str(&row.get::<_, String>(7)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    7,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            blacklist_source: row.get(8)?,
            capture: serde_json::from_str(&row.get::<_, String>(9)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    9,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            domain_intel: serde_json::from_str(&row.get::<_, String>(10)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    10,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            payment_intel: serde_json::from_str(&row.get::<_, String>(11)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    11,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            website_risk: serde_json::from_str(&row.get::<_, String>(12)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    12,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            related_domains: serde_json::from_str(&row.get::<_, String>(13)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    13,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            verification: serde_json::from_str(&row.get::<_, String>(14)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    14,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            narration: String::new(),
            schema_version: row.get(15)?,
        })
    });
    match row {
        Ok(c) => Ok(Some(c)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn update_case(conn: &Connection, case: &CaseRecord) -> Result<()> {
    conn.execute(
        r#"
        UPDATE cases SET
            complaint_id = ?2, raw_url = ?3, final_url = ?4, domain = ?5,
            indicators = ?6, intel_status = ?7, blacklist_status = ?8,
            blacklist_source = ?9, capture = ?10, domain_intel = ?11,
            payment_intel = ?12, website_risk = ?13, related_domains = ?14,
            verification = ?15, schema_version = ?16, updated_at = datetime('now')
        WHERE id = ?1
        "#,
        rusqlite::params![
            case.id,
            case.complaint_id,
            case.raw_url,
            case.final_url,
            case.domain,
            serde_json::to_string(&case.indicators).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.intel_status).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.blacklist_status)
                .map_err(|e| KavalanError::SerdeJson(e))?,
            case.blacklist_source,
            serde_json::to_string(&case.capture).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.domain_intel).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.payment_intel).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.website_risk).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.related_domains).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&case.verification).map_err(|e| KavalanError::SerdeJson(e))?,
            case.schema_version,
        ],
    )?;
    Ok(())
}

pub fn update_verification(
    conn: &Connection,
    case_id: &str,
    verification: &crate::contracts::case_record::Verification,
) -> Result<()> {
    let case_opt = get_case(conn, case_id)?;
    let mut case =
        case_opt.ok_or_else(|| KavalanError::NotFound(format!("case {case_id} not found")))?;

    if verification.status == VerificationStatus::Confirmed {
        if !verification.screenshot_viewed {
            return Err(KavalanError::VerificationRequired(
                "H2: screenshot_viewed must be true for CONFIRMED".into(),
            ));
        }
        if let (Some(echo_hash), Some(capture_path)) = (
            &verification.screenshot_sha256_echo,
            &case.capture.screenshot_path,
        ) {
            let actual_hash = sha256_file(capture_path)?;
            if actual_hash != *echo_hash {
                return Err(KavalanError::EvidenceTampered(
                    "H2: screenshot SHA-256 mismatch".into(),
                ));
            }
        }
    }

    case.verification = verification.clone();
    update_case(conn, &case)?;
    audit_log(
        conn,
        Some(case_id),
        "verify_case",
        &serde_json::to_string(verification).map_err(|e| KavalanError::SerdeJson(e))?,
    )
}

fn sha256_file(path: &str) -> Result<String> {
    use std::fs::File;
    use std::io::Read;
    let mut file = File::open(path)?;
    let mut hasher = sha2::Sha256::new();
    let mut buf = [0u8; 8192];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

pub(crate) fn audit_log(
    conn: &Connection,
    case_id: Option<&str>,
    action: &str,
    payload: &str,
) -> Result<()> {
    let previous_hash = get_last_hash(conn)?;
    let row_hash = compute_row_hash(&previous_hash, action, payload);
    conn.execute(
        "INSERT INTO audit_log (case_id, action, previous_hash, row_hash, payload) VALUES (?1, ?2, ?3, ?4, ?5)",
        rusqlite::params![case_id, action, previous_hash, row_hash, payload],
    )?;
    Ok(())
}

fn get_last_hash(conn: &Connection) -> Result<Option<String>> {
    let mut stmt = conn.prepare("SELECT row_hash FROM audit_log ORDER BY id DESC LIMIT 1")?;
    let row: Option<String> = stmt.query_row([], |row| row.get(0)).ok();
    Ok(row)
}

fn compute_row_hash(prev: &Option<String>, action: &str, payload: &str) -> String {
    let mut s = String::new();
    if let Some(p) = prev {
        s.push_str(p);
    }
    s.push_str(action);
    s.push_str(payload);
    format!("{:x}", sha2::Sha256::digest(s.as_bytes()))
}
