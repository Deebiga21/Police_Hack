use crate::contracts::case_record::{BlacklistIntel, CaseRecord, VerificationStatus};
use crate::error::{KavalanError, Result};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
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
fn ensure_cases_columns(conn: &Connection) {
    let _ = conn.execute(
        "ALTER TABLE cases ADD COLUMN blacklist_intel TEXT NOT NULL DEFAULT '{}'",
        [],
    );
    let _ = conn.execute("ALTER TABLE cases ADD COLUMN complaint_summary TEXT", []);
}

pub fn insert_case(conn: &Connection, case: &CaseRecord) -> Result<()> {
    ensure_cases_columns(conn);
    conn.execute(
        r#"
        INSERT INTO cases (id, complaint_id, raw_url, final_url, domain, indicators,
            intel_status, blacklist_status, blacklist_source, blacklist_intel, capture, domain_intel,
            payment_intel, website_risk, related_domains, verification, schema_version)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
        "#,
        rusqlite::params![
            case.id,
            case.complaint_id,
            case.raw_url,
            case.final_url,
            case.domain,
            serde_json::to_string(&case.indicators).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.intel_status).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.blacklist_status).map_err(KavalanError::SerdeJson)?,
            case.blacklist_source,
            serde_json::to_string(&case.blacklist_intel).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.capture).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.domain_intel).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.payment_intel).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.website_risk).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.related_domains).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.verification).map_err(KavalanError::SerdeJson)?,
            case.schema_version,
        ],
    )?;
    audit_log(
        conn,
        Some(&case.id),
        "ingest_case",
        &serde_json::to_string(case).map_err(KavalanError::SerdeJson)?,
    )
}

pub fn list_cases(conn: &Connection) -> Result<Vec<CaseRecord>> {
    ensure_cases_columns(conn);
    let mut stmt = conn.prepare(
        "SELECT id, complaint_id, raw_url, final_url, domain, indicators, intel_status,
            blacklist_status, blacklist_source, blacklist_intel, capture, domain_intel, payment_intel,
            website_risk, related_domains, verification, schema_version FROM cases
         WHERE ?1 OR id NOT IN ('demo-case-001','demo-case-002','demo-case-003')
         ORDER BY created_at DESC, rowid DESC",
    )?;
    let rows = stmt.query_map([super::connection::demo_mode()], |row| {
        let bl_raw: String = row.get(9)?;
        let blacklist_intel: BlacklistIntel = serde_json::from_str(&bl_raw).unwrap_or_default();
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
            narration: String::new(),
            blacklist_intel,
            complaint_summary: None,
            capture: serde_json::from_str(&row.get::<_, String>(10)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    10,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            domain_intel: serde_json::from_str(&row.get::<_, String>(11)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    11,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            payment_intel: serde_json::from_str(&row.get::<_, String>(12)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    12,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            website_risk: serde_json::from_str(&row.get::<_, String>(13)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    13,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            related_domains: serde_json::from_str(&row.get::<_, String>(14)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    14,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            verification: serde_json::from_str(&row.get::<_, String>(15)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    15,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            schema_version: row.get(16)?,
        })
    })?;
    let mut cases = Vec::new();
    for row in rows {
        cases.push(row?);
    }
    Ok(cases)
}

pub fn get_case(conn: &Connection, case_id: &str) -> Result<Option<CaseRecord>> {
    ensure_cases_columns(conn);
    let mut stmt = conn.prepare(
        "SELECT id, complaint_id, raw_url, final_url, domain, indicators, intel_status,
            blacklist_status, blacklist_source, blacklist_intel, capture, domain_intel, payment_intel,
            website_risk, related_domains, verification, schema_version FROM cases
         WHERE id = ?1",
    )?;
    let row = stmt.query_row(rusqlite::params![case_id], |row| {
        let bl_raw: String = row.get(9)?;
        let blacklist_intel: BlacklistIntel = serde_json::from_str(&bl_raw).unwrap_or_default();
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
            narration: String::new(),
            blacklist_intel,
            complaint_summary: None,
            capture: serde_json::from_str(&row.get::<_, String>(10)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    10,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            domain_intel: serde_json::from_str(&row.get::<_, String>(11)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    11,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            payment_intel: serde_json::from_str(&row.get::<_, String>(12)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    12,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            website_risk: serde_json::from_str(&row.get::<_, String>(13)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    13,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            related_domains: serde_json::from_str(&row.get::<_, String>(14)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    14,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            verification: serde_json::from_str(&row.get::<_, String>(15)?).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    15,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?,
            schema_version: row.get(16)?,
        })
    });
    match row {
        Ok(c) => Ok(Some(c)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn update_case(conn: &Connection, case: &CaseRecord) -> Result<()> {
    ensure_cases_columns(conn);
    conn.execute(
        r#"
        UPDATE cases SET
            complaint_id = ?2, raw_url = ?3, final_url = ?4, domain = ?5,
            indicators = ?6, intel_status = ?7, blacklist_status = ?8,
            blacklist_source = ?9, blacklist_intel = ?10, capture = ?11, domain_intel = ?12,
            payment_intel = ?13, website_risk = ?14, related_domains = ?15,
            verification = ?16, schema_version = ?17, updated_at = datetime('now')
        WHERE id = ?1
        "#,
        rusqlite::params![
            case.id,
            case.complaint_id,
            case.raw_url,
            case.final_url,
            case.domain,
            serde_json::to_string(&case.indicators).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.intel_status).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.blacklist_status).map_err(KavalanError::SerdeJson)?,
            case.blacklist_source,
            serde_json::to_string(&case.blacklist_intel).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.capture).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.domain_intel).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.payment_intel).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.website_risk).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.related_domains).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&case.verification).map_err(KavalanError::SerdeJson)?,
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
        if let Some(capture_path) = &case.capture.screenshot_path {
            if std::path::Path::new(capture_path).is_file() {
                let Some(echo_hash) = &verification.screenshot_sha256_echo else {
                    return Err(KavalanError::VerificationRequired(
                        "H2: screenshot SHA-256 confirmation required for CONFIRMED".into(),
                    ));
                };
                let actual_hash = sha256_file(capture_path)?;
                if actual_hash != *echo_hash {
                    return Err(KavalanError::EvidenceTampered(
                        "H2: screenshot SHA-256 mismatch".into(),
                    ));
                }
            }
        }
    }

    // Preserve original AI recommendation if not yet stored
    if case.website_risk.ai_original_fraud_type.is_none()
        && !case.website_risk.fraud_type.is_empty()
    {
        case.website_risk.ai_original_website_type = Some(case.website_risk.website_type.clone());
        case.website_risk.ai_original_fraud_type = Some(case.website_risk.fraud_type.clone());
        case.website_risk.ai_original_confidence = Some(case.website_risk.ai_confidence);
        case.website_risk.ai_original_reasons = case.website_risk.ai_reasons.clone();
    }

    let audit_diff = serde_json::json!({
        "who": verification.verified_by,
        "when": verification.verified_at,
        "previous_status": format!("{:?}", case.verification.status),
        "new_status": format!("{:?}", verification.status),
        "previous_category": case.verification.verified_category,
        "new_category": verification.verified_category,
        "previous_website_type": case.verification.verified_website_type,
        "new_website_type": verification.verified_website_type,
        "overrode_system": verification.overrode_system,
        "original_ai_fraud_type": case.website_risk.ai_original_fraud_type,
        "original_ai_website_type": case.website_risk.ai_original_website_type,
        "confirmed_red_flags": verification.confirmed_red_flags,
        "supporting_evidence": verification.supporting_evidence,
        "remarks": verification.reviewer_remarks,
    });

    case.verification = verification.clone();
    update_case(conn, &case)?;
    audit_log(conn, Some(case_id), "verify_case", &audit_diff.to_string())
}

pub fn sha256_file(path: &str) -> Result<String> {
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceFileRow {
    pub id: String,
    pub case_id: String,
    pub file_kind: String,
    pub file_path: String,
    pub sha256: String,
    pub size_bytes: u64,
    pub created_by: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceFileVerification {
    pub file_kind: String,
    pub file_path: String,
    pub expected_sha256: String,
    pub actual_sha256: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceIntegrityResult {
    pub case_id: String,
    pub all_valid: bool,
    pub checked_count: usize,
    pub missing_count: usize,
    pub mismatch_count: usize,
    pub entries: Vec<EvidenceFileVerification>,
}

pub fn record_evidence_file(
    conn: &Connection,
    case_id: &str,
    file_kind: &str,
    file_path: &str,
    sha256: &str,
    size_bytes: u64,
    created_by: &str,
) -> Result<()> {
    let existing: i64 = conn.query_row(
        "SELECT COUNT(1) FROM evidence_files WHERE case_id = ?1 AND file_kind = ?2 AND sha256 = ?3",
        rusqlite::params![case_id, file_kind, sha256],
        |row| row.get(0),
    )?;
    if existing > 0 {
        return Ok(());
    }
    let id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO evidence_files (id, case_id, file_kind, file_path, sha256, size_bytes, created_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        rusqlite::params![id, case_id, file_kind, file_path, sha256, size_bytes as i64, created_by],
    )?;
    Ok(())
}

pub fn list_evidence_files(conn: &Connection, case_id: &str) -> Result<Vec<EvidenceFileRow>> {
    let mut stmt = conn.prepare(
        "SELECT id, case_id, file_kind, file_path, sha256, size_bytes, created_by, created_at
         FROM evidence_files WHERE case_id = ?1 ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map([case_id], |row| {
        Ok(EvidenceFileRow {
            id: row.get(0)?,
            case_id: row.get(1)?,
            file_kind: row.get(2)?,
            file_path: row.get(3)?,
            sha256: row.get(4)?,
            size_bytes: row.get::<_, i64>(5)? as u64,
            created_by: row.get(6)?,
            created_at: row.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn verify_case_evidence_files(
    conn: &Connection,
    case_id: &str,
    actor: &str,
) -> Result<EvidenceIntegrityResult> {
    let mut files = list_evidence_files(conn, case_id)?;
    if files.is_empty() {
        if let Some(case) = get_case(conn, case_id)? {
            for fh in &case.capture.file_hashes {
                files.push(EvidenceFileRow {
                    id: String::new(),
                    case_id: case_id.to_string(),
                    file_kind: fh.file_kind.clone(),
                    file_path: fh.file_path.clone(),
                    sha256: fh.sha256.clone(),
                    size_bytes: fh.size_bytes,
                    created_by: None,
                    created_at: String::new(),
                });
            }
            if files.is_empty() {
                if let (Some(p), Some(h)) = (
                    &case.capture.screenshot_path,
                    &case.capture.screenshot_sha256,
                ) {
                    files.push(EvidenceFileRow {
                        id: String::new(),
                        case_id: case_id.to_string(),
                        file_kind: "screenshot".to_string(),
                        file_path: p.clone(),
                        sha256: h.clone(),
                        size_bytes: 0,
                        created_by: None,
                        created_at: String::new(),
                    });
                }
            }
        }
    }

    let mut entries = Vec::new();
    let mut missing_count = 0usize;
    let mut mismatch_count = 0usize;
    for f in &files {
        let path = std::path::Path::new(&f.file_path);
        if !path.is_file() {
            missing_count += 1;
            entries.push(EvidenceFileVerification {
                file_kind: f.file_kind.clone(),
                file_path: f.file_path.clone(),
                expected_sha256: f.sha256.clone(),
                actual_sha256: None,
                status: "MISSING".to_string(),
            });
            continue;
        }
        let actual = sha256_file(&f.file_path)?;
        let status = if actual == f.sha256 {
            "VALID".to_string()
        } else {
            mismatch_count += 1;
            "MISMATCH".to_string()
        };
        entries.push(EvidenceFileVerification {
            file_kind: f.file_kind.clone(),
            file_path: f.file_path.clone(),
            expected_sha256: f.sha256.clone(),
            actual_sha256: Some(actual),
            status,
        });
    }

    let all_valid = !entries.is_empty() && missing_count == 0 && mismatch_count == 0;
    let result = EvidenceIntegrityResult {
        case_id: case_id.to_string(),
        all_valid,
        checked_count: entries.len(),
        missing_count,
        mismatch_count,
        entries,
    };

    let audit_payload = serde_json::json!({
        "actor": actor,
        "all_valid": result.all_valid,
        "checked_count": result.checked_count,
        "missing_count": result.missing_count,
        "mismatch_count": result.mismatch_count,
    });
    audit_log(
        conn,
        Some(case_id),
        "verify_evidence_integrity",
        &audit_payload.to_string(),
    )?;
    Ok(result)
}

pub fn audit_log(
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
