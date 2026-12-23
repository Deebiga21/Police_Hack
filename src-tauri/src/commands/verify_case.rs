use crate::contracts::case_record::{
    ActionRecommended, CaseRecord, ConfirmedFlagDecision, Verification, VerificationStatus,
};
use crate::db::audit::{AuditEntry, list_audit};
use crate::db::cases::{get_case, sha256_file, update_verification};
use crate::db::connection::open_db;
use crate::db::weights::get_officer;
use crate::error::{KavalanError, Result};
use chrono::Utc;
use rusqlite::Connection;
use std::path::Path;
use tauri::State;
use uuid::Uuid;

#[allow(clippy::too_many_arguments)]
pub fn verify_case_with_conn(
    conn: &Connection,
    case_id: &str,
    status: &str,
    category: &str,
    remarks: &str,
    action: &str,
    website_type: Option<String>,
    screenshot_viewed: Option<bool>,
    capture_id: Option<String>,
    screenshot_sha256_echo: Option<String>,
    supporting_evidence: Option<Vec<String>>,
    confirmed_red_flags: Option<Vec<ConfirmedFlagDecision>>,
    verified_by: Option<String>,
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
        let actual_sha = sha256_file(path_str)?;
        if actual_sha != expected_sha {
            return Err(KavalanError::EvidenceTampered(
                "H2: screenshot file on disk failed SHA-256 integrity check".into(),
            ));
        }
    }

    let sys_fraud = existing
        .website_risk
        .ai_original_fraud_type
        .as_deref()
        .unwrap_or(&existing.website_risk.fraud_type);
    let sys_web = existing
        .website_risk
        .ai_original_website_type
        .as_deref()
        .unwrap_or(&existing.website_risk.website_type);

    let chosen_cat = if trimmed_category.is_empty() {
        None
    } else {
        Some(trimmed_category.to_string())
    };
    let chosen_web = website_type.and_then(|w| {
        let t = w.trim();
        if t.is_empty() {
            None
        } else {
            Some(t.to_string())
        }
    });

    let overrode_system = chosen_cat
        .as_deref()
        .is_some_and(|c| !sys_fraud.is_empty() && !c.eq_ignore_ascii_case(sys_fraud))
        || chosen_web
            .as_deref()
            .is_some_and(|w| !sys_web.is_empty() && !w.eq_ignore_ascii_case(sys_web))
        || matches!(
            verification_status,
            VerificationStatus::Rejected | VerificationStatus::Benign
        );

    if overrode_system && remarks.trim().is_empty() {
        return Err(KavalanError::InvalidInput(
            "H4: Officer remark is mandatory when overriding or rejecting the system assessment"
                .into(),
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
        verified_category: chosen_cat,
        reviewer_remarks: remarks.to_string(),
        action_recommended,
        screenshot_viewed: viewed,
        capture_id: capture_id.or(existing.verification.capture_id),
        screenshot_sha256_echo: normalized_echo,
        supersedes_id: previous.or(existing.verification.verification_id),
        overrode_system,
        verification_id: Some(Uuid::new_v4().to_string()),
        verified_website_type: chosen_web,
        verified_by,
        verified_at: Some(Utc::now().to_rfc3339()),
        supporting_evidence: supporting_evidence.unwrap_or_default(),
        confirmed_red_flags: confirmed_red_flags.unwrap_or_default(),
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
#[allow(clippy::too_many_arguments)]
pub fn verify_case(
    case_id: String,
    status: String,
    category: String,
    remarks: String,
    action: String,
    website_type: Option<String>,
    screenshot_viewed: Option<bool>,
    capture_id: Option<String>,
    screenshot_sha256_echo: Option<String>,
    supporting_evidence: Option<Vec<String>>,
    confirmed_red_flags: Option<Vec<ConfirmedFlagDecision>>,
    state: State<'_, super::ingest::AppState>,
) -> Result<CaseRecord> {
    let conn = open_db()?;
    let officer_id = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?
        .clone();
    let verified_by = match get_officer(&conn, &officer_id)? {
        Some(off) => format!("{} ({}, {})", off.name, off.rank, off.id),
        None => officer_id,
    };

    verify_case_with_conn(
        &conn,
        &case_id,
        &status,
        &category,
        &remarks,
        &action,
        website_type,
        screenshot_viewed,
        capture_id,
        screenshot_sha256_echo,
        supporting_evidence,
        confirmed_red_flags,
        Some(verified_by),
    )
}

#[tauri::command(rename_all = "snake_case")]
pub fn list_audit_cmd(
    case_id: Option<String>,
    limit: Option<i64>,
    state: State<'_, super::ingest::AppState>,
) -> Result<Vec<AuditEntry>> {
    let conn = open_db()?;
    let officer_id = state
        .active_officer_id
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "officer-io".to_string());
    let officer = get_officer(&conn, &officer_id)?;
    let is_supervisor = officer
        .as_ref()
        .map(|o| o.is_authorised_config)
        .unwrap_or(false);
    if case_id.is_none() && !is_supervisor {
        return Err(KavalanError::Unauthorized(
            "RBAC: only Supervisor / Authorised Audit roles can view the global audit log; filter by a case ID instead.".into(),
        ));
    }
    list_audit(&conn, case_id.as_deref(), limit.unwrap_or(50).clamp(1, 500))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{cases::insert_case, schema};
    use rusqlite::Connection;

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
            None,
            Some(false),
            None,
            Some("abc123".into()),
            None,
            None,
            None,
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
            None,
            Some(true),
            None,
            Some("abc123".into()),
            None,
            None,
            None,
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
            None,
            Some(true),
            None,
            Some("abc123".into()),
            None,
            None,
            None,
        )
        .unwrap_err();
        assert!(matches!(err, KavalanError::InvalidInput(_)));
    }

    #[test]
    fn verification_preserves_original_ai_and_writes_audit_diff() {
        let conn = Connection::open_in_memory().unwrap();
        schema::init(&conn).unwrap();

        let mut c = CaseRecord::default();
        c.id = "v-1".into();
        c.complaint_id = "TN-V1".into();
        c.domain = "phish-test.test".into();
        c.website_risk.website_type = "Banking".into();
        c.website_risk.fraud_type = "Phishing".into();
        c.website_risk.ai_confidence = 82.0;
        c.website_risk.ai_reasons = vec!["OTP form detected".into()];
        insert_case(&conn, &c).unwrap();

        let ver = Verification {
            status: VerificationStatus::Confirmed,
            verified_category: Some("Impersonation".into()),
            verified_website_type: Some("Fake Government".into()),
            reviewer_remarks: "Confirmed government portal impersonation after screenshot review"
                .into(),
            action_recommended: ActionRecommended::Notice,
            screenshot_viewed: true,
            capture_id: Some("cap-1".into()),
            screenshot_sha256_echo: Some("abc".into()),
            supersedes_id: None,
            overrode_system: true,
            verification_id: Some("ver-1".into()),
            verified_by: Some("Cyber Wing Supervisor (officer-admin)".into()),
            verified_at: Some("2026-12-17T10:00:00Z".into()),
            supporting_evidence: vec!["page.png SHA256 verified".into()],
            confirmed_red_flags: vec![ConfirmedFlagDecision {
                flag_label: "Credential harvesting".into(),
                category: "Content".into(),
                decision: "Confirmed".into(),
                note: "Verified OTP form".into(),
            }],
        };

        update_verification(&conn, "v-1", &ver).unwrap();

        let reloaded = get_case(&conn, "v-1").unwrap().unwrap();
        assert_eq!(reloaded.verification.status, VerificationStatus::Confirmed);
        assert_eq!(
            reloaded.website_risk.ai_original_fraud_type.as_deref(),
            Some("Phishing")
        );
        assert_eq!(
            reloaded.website_risk.ai_original_website_type.as_deref(),
            Some("Banking")
        );

        let audits = list_audit(&conn, Some("v-1"), 20).unwrap();
        assert!(
            audits
                .iter()
                .any(|a| a.action == "verify_case" && a.payload.contains("overrode_system"))
        );
    }
}
