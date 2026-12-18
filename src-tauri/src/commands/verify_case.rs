use crate::contracts::case_record::{
    ActionRecommended, CaseRecord, ConfirmedFlagDecision, Verification, VerificationStatus,
};
use crate::db::audit::{list_audit, AuditEntry};
use crate::db::cases::{get_case, update_verification};
use crate::db::connection::open_db;
use crate::db::weights::get_officer;
use crate::error::{KavalanError, Result};
use chrono::Utc;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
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
    let existing = get_case(&conn, &case_id)?
        .ok_or_else(|| KavalanError::NotFound(format!("case {case_id} not found")))?;

    let officer_id = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?
        .clone();
    let verified_by = match get_officer(&conn, &officer_id)? {
        Some(off) => format!("{} ({}, {})", off.name, off.rank, off.id),
        None => officer_id,
    };

    let verification_status = match status.as_str() {
        "Pending" => VerificationStatus::Pending,
        "Confirmed" => VerificationStatus::Confirmed,
        "Rejected" => VerificationStatus::Rejected,
        "Further Examination" => VerificationStatus::FurtherExamination,
        "Benign" => VerificationStatus::Benign,
        _ => {
            return Err(KavalanError::InvalidInput(format!(
                "invalid verification status: {status}"
            )))
        }
    };

    let action_recommended = match action.as_str() {
        "Monitor" => ActionRecommended::Monitor,
        "Verify" => ActionRecommended::Verify,
        "Block" => ActionRecommended::Block,
        "Notice" => ActionRecommended::Notice,
        "Other" => ActionRecommended::Other,
        _ => {
            return Err(KavalanError::InvalidInput(format!(
                "invalid action: {action}"
            )))
        }
    };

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

    let chosen_cat = if category.trim().is_empty() {
        None
    } else {
        Some(category.trim().to_string())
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

    let verification = Verification {
        status: verification_status,
        verified_category: chosen_cat,
        reviewer_remarks: remarks,
        action_recommended,
        screenshot_viewed: screenshot_viewed.unwrap_or(false),
        capture_id: capture_id.or(existing.verification.capture_id),
        screenshot_sha256_echo: screenshot_sha256_echo
            .or(existing.capture.screenshot_sha256.clone()),
        supersedes_id: existing.verification.verification_id,
        overrode_system,
        verification_id: Some(Uuid::new_v4().to_string()),
        verified_website_type: chosen_web,
        verified_by: Some(verified_by),
        verified_at: Some(Utc::now().to_rfc3339()),
        supporting_evidence: supporting_evidence.unwrap_or_default(),
        confirmed_red_flags: confirmed_red_flags.unwrap_or_default(),
    };

    update_verification(&conn, &case_id, &verification)?;

    get_case(&conn, &case_id)?
        .ok_or_else(|| KavalanError::NotFound(format!("case {case_id} not found after update")))
}

#[tauri::command]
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
    let is_supervisor = officer.as_ref().map(|o| o.is_authorised_config).unwrap_or(false);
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
            reviewer_remarks: "Confirmed government portal impersonation after screenshot review".into(),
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
        assert_eq!(reloaded.website_risk.ai_original_fraud_type.as_deref(), Some("Phishing"));
        assert_eq!(reloaded.website_risk.ai_original_website_type.as_deref(), Some("Banking"));

        let audits = list_audit(&conn, Some("v-1"), 20).unwrap();
        assert!(audits.iter().any(|a| a.action == "verify_case" && a.payload.contains("overrode_system")));
    }
}
