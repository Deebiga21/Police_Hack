use crate::contracts::case_record::{
    ActionRecommended, CaseRecord, Verification, VerificationStatus,
};
use crate::db::cases::{get_case, update_verification};
use crate::db::connection::open_db;
use crate::error::{KavalanError, Result};
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;

fn sha256_file_hex(path: &Path) -> Result<String> {
    let bytes = fs::read(path)?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Ok(format!("{:x}", hasher.finalize()))
}

pub fn verify_case_with_conn(
    conn: &Connection,
    case_id: &str,
    status: &str,
    category: &str,
    remarks: &str,
    action: &str,
    screenshot_viewed: Option<bool>,
    capture_id: Option<String>,
    screenshot_sha256_echo: Option<String>,
) -> Result<CaseRecord> {
    let existing = get_case(conn, case_id)?
        .ok_or_else(|| KavalanError::NotFound(format!("case {case_id} not found")))?;

    let verification_status = match status {
        "Pending" => VerificationStatus::Pending,
        "Confirmed" => VerificationStatus::Confirmed,
        "Rejected" => VerificationStatus::Rejected,
        "Further Examination" => VerificationStatus::FurtherExamination,
        "Benign" => VerificationStatus::Benign,
        _ => {
            return Err(KavalanError::InvalidInput(format!(
                "invalid verification status: {status}"
            )));
        }
    };

    let action_recommended = match action {
        "Monitor" => ActionRecommended::Monitor,
        "Verify" => ActionRecommended::Verify,
        "Block" => ActionRecommended::Block,
        "Notice" => ActionRecommended::Notice,
        "Other" => ActionRecommended::Other,
        _ => {
            return Err(KavalanError::InvalidInput(format!(
                "invalid action: {action}"
            )));
        }
    };

    let viewed = screenshot_viewed.unwrap_or(false);
    let trimmed_category = category.trim();
    let normalized_echo = screenshot_sha256_echo
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());

    // H2: Evidence must be viewed, non-empty category + stored hash/path present, echoed & re-hashed on disk.
    if verification_status == VerificationStatus::Confirmed {
        if !viewed {
            return Err(KavalanError::VerificationRequired(
                "H2: screenshot_viewed must be true before confirming a case".into(),
            ));
        }

        if trimmed_category.is_empty() {
            return Err(KavalanError::InvalidInput(
                "H2: a non-empty verified fraud category is required for Confirmed".into(),
            ));
        }

        let expected_sha = existing
            .capture
            .screenshot_sha256
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                KavalanError::VerificationRequired(
                    "H2: capture has no stored screenshot_sha256; cannot confirm without evidence"
                        .into(),
                )
            })?;

        let path_str = existing
            .capture
            .screenshot_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                KavalanError::VerificationRequired(
                    "H2: capture has no stored screenshot_path; cannot confirm without evidence"
                        .into(),
                )
            })?;

        let echoed = normalized_echo.as_deref().ok_or_else(|| {
            KavalanError::VerificationRequired(
                "H2: screenshot_sha256_echo is required to confirm evidence".into(),
            )
        })?;

        if echoed != expected_sha {
            return Err(KavalanError::EvidenceTampered(
                "H2: echoed screenshot_sha256 does not match stored capture hash".into(),
            ));
        }

        if capture_id.as_deref() != Some(case_id)
            || existing.capture.status != crate::contracts::case_record::CaptureStatus::Success
        {
            return Err(KavalanError::VerificationRequired(
                "H2: review this case’s successful capture".into(),
            ));
        }
        if trimmed_category.to_ascii_lowercase().starts_with("benign")
            || trimmed_category
                .to_ascii_lowercase()
                .starts_with("undetermined")
        {
            return Err(KavalanError::InvalidInput(
                "Choose a fraud category for confirmation or record a non-fraud decision".into(),
            ));
        }
        let path = Path::new(path_str);
        if !path.is_file() {
            return Err(KavalanError::EvidenceTampered(format!(
                "H2: evidence screenshot missing on disk: {path_str}"
            )));
        }
        let actual_sha = sha256_file_hex(path)?;
        if actual_sha != expected_sha {
            return Err(KavalanError::EvidenceTampered(
                "H2: screenshot file on disk failed SHA-256 integrity check".into(),
            ));
        }
    }

    let overrode_system = !trimmed_category.is_empty()
        && !existing.website_risk.fraud_type.is_empty()
        && !trimmed_category.eq_ignore_ascii_case(&existing.website_risk.fraud_type);
    if overrode_system && remarks.trim().is_empty() {
        return Err(KavalanError::InvalidInput(
            "H4: reviewer_remarks is mandatory when overriding system classification".into(),
        ));
    }

    if verification_status != VerificationStatus::Confirmed && matches!(action, "Block" | "Notice")
    {
        return Err(KavalanError::VerificationRequired(
            "Confirm evidence before recommending enforcement".into(),
        ));
    }
    let tx = conn.unchecked_transaction()?;
    let previous: Option<String> = tx.query_row(
        "SELECT (SELECT coalesce(json_extract(data,'$.verification_id'),cast(id as text)) FROM investigation_log WHERE case_id=? AND kind='decision' ORDER BY id DESC LIMIT 1)",
        [case_id],
        |r| r.get(0),
    )?;
    let verification = Verification {
        status: verification_status,
        verified_category: if trimmed_category.is_empty() {
            None
        } else {
            Some(trimmed_category.to_string())
        },
        reviewer_remarks: remarks.to_string(),
        action_recommended,
        screenshot_viewed: viewed,
        capture_id,
        screenshot_sha256_echo: normalized_echo,
        verification_id: Some(uuid::Uuid::new_v4().to_string()),
        verified_at: Some(chrono::Utc::now().to_rfc3339()),
        supersedes_id: previous,
        overrode_system,
    };

    update_verification(&tx, case_id, &verification)?;
    super::investigation::append(
        &tx,
        case_id,
        "decision",
        serde_json::to_value(&verification)?,
    )?;
    tx.commit()?;

    get_case(conn, case_id)?
        .ok_or_else(|| KavalanError::NotFound(format!("case {case_id} not found after update")))
}

#[tauri::command(rename_all = "snake_case")]
pub fn verify_case(
    case_id: String,
    status: String,
    category: String,
    remarks: String,
    action: String,
    screenshot_viewed: Option<bool>,
    capture_id: Option<String>,
    screenshot_sha256_echo: Option<String>,
) -> Result<CaseRecord> {
    let conn = open_db()?;
    verify_case_with_conn(
        &conn,
        &case_id,
        &status,
        &category,
        &remarks,
        &action,
        screenshot_viewed,
        capture_id,
        screenshot_sha256_echo,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::cases::insert_case;
    use crate::db::schema;

    fn setup_case_with_evidence(
        sha: Option<&str>,
        path: Option<String>,
    ) -> (Connection, CaseRecord) {
        let conn = Connection::open_in_memory().unwrap();
        schema::init(&conn).unwrap();
        let mut c = CaseRecord::default();
        c.id = "case-h2-test".into();
        c.complaint_id = "TN-NCRP-2026-99999".into();
        c.domain = "phish-example.test".into();
        c.capture.screenshot_sha256 = sha.map(str::to_string);
        c.capture.screenshot_path = path;
        insert_case(&conn, &c).unwrap();
        (conn, c)
    }

    #[test]
    fn h2_rejects_confirmed_without_screenshot_viewed() {
        let (conn, c) = setup_case_with_evidence(Some("abc123"), Some("shot.png".into()));
        let err = verify_case_with_conn(
            &conn,
            &c.id,
            "Confirmed",
            "Phishing",
            "Verified",
            "Notice",
            Some(false),
            None,
            Some("abc123".into()),
        )
        .unwrap_err();
        assert!(matches!(err, KavalanError::VerificationRequired(_)));
    }

    #[test]
    fn confirm_without_stored_hash_is_rejected() {
        let (conn, c) = setup_case_with_evidence(None, None);
        let err = verify_case_with_conn(
            &conn,
            &c.id,
            "Confirmed",
            "Phishing",
            "Verified",
            "Notice",
            Some(true),
            None,
            Some("abc123".into()),
        )
        .unwrap_err();
        assert!(matches!(err, KavalanError::VerificationRequired(_)));
    }

    #[test]
    fn confirm_without_category_is_rejected() {
        let (conn, c) = setup_case_with_evidence(Some("abc123"), Some("shot.png".into()));
        let err = verify_case_with_conn(
            &conn,
            &c.id,
            "Confirmed",
            "   ",
            "Verified",
            "Notice",
            Some(true),
            None,
            Some("abc123".into()),
        )
        .unwrap_err();
        assert!(matches!(err, KavalanError::InvalidInput(_)));
    }

    #[test]
    fn h2_rejects_mismatched_sha256_echo() {
        let dir = tempfile::tempdir().unwrap();
        let img_path = dir.path().join("shot.png");
        fs::write(&img_path, b"fake-png-evidence").unwrap();
        let expected = sha256_file_hex(&img_path).unwrap();

        let (conn, c) =
            setup_case_with_evidence(Some(&expected), Some(img_path.to_string_lossy().into()));
        let err = verify_case_with_conn(
            &conn,
            &c.id,
            "Confirmed",
            "Phishing",
            "Verified",
            "Notice",
            Some(true),
            None,
            Some("wrong_hash".into()),
        )
        .unwrap_err();
        assert!(matches!(err, KavalanError::EvidenceTampered(_)));
    }

    #[test]
    fn h2_rejects_wrong_capture_even_with_matching_hash() {
        let (conn, c) = setup_case_with_evidence(Some("abc"), Some("shot.png".into()));
        let err = verify_case_with_conn(
            &conn,
            &c.id,
            "Confirmed",
            "Phishing",
            "Reviewed",
            "Notice",
            Some(true),
            Some("another-case".into()),
            Some("abc".into()),
        )
        .unwrap_err();
        assert!(matches!(err, KavalanError::VerificationRequired(_)));
    }

    #[test]
    fn h2_verifies_disk_file_hash_and_accepts_match() {
        let dir = tempfile::tempdir().unwrap();
        let img_path = dir.path().join("shot.png");
        fs::write(&img_path, b"fake-png-evidence").unwrap();
        let expected = sha256_file_hex(&img_path).unwrap();

        let (conn, c) =
            setup_case_with_evidence(Some(&expected), Some(img_path.to_string_lossy().into()));
        let updated = verify_case_with_conn(
            &conn,
            &c.id,
            "Confirmed",
            "Phishing",
            "Verified after review",
            "Notice",
            Some(true),
            Some(c.id.clone()),
            Some(format!("  {}  ", expected.to_uppercase())),
        )
        .unwrap();
        assert_eq!(updated.verification.status, VerificationStatus::Confirmed);
        assert!(updated.verification.screenshot_viewed);
        assert!(updated.verification.verification_id.is_some());
        assert!(updated.verification.verified_at.is_some());
        assert_eq!(
            updated.verification.screenshot_sha256_echo.as_deref(),
            Some(expected.as_str())
        );
    }
}
