use crate::commands::ingest::AppState;
use crate::contracts::case_record::VerificationStatus;
use crate::db::cases::{audit_log, get_case, record_evidence_file, sha256_file};
use crate::db::connection::open_db;
use crate::db::templates::{
    NoticeTemplate, approve_notice_template, get_notice_template_for_category,
    list_notice_templates, upsert_notice_template,
};
use crate::db::weights::get_officer;
use crate::error::{KavalanError, Result};
use crate::intel::sidecar_client::IssuingOfficerPayload;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

const QUALIFYING_RANKS: &[&str] = &[
    "DIG",
    "DEPUTY INSPECTOR GENERAL OF POLICE",
    "IG",
    "INSPECTOR GENERAL OF POLICE",
    "ADGP",
    "ADDITIONAL DIRECTOR GENERAL OF POLICE",
    "DGP",
    "DIRECTOR GENERAL OF POLICE",
];

fn is_qualifying_rank(rank: &str) -> bool {
    let upper = rank.trim().to_ascii_uppercase();
    QUALIFYING_RANKS.iter().any(|r| *r == upper)
}

#[allow(dead_code)]
pub fn check_issuing_authority(
    conn: &Connection,
    client_rank: Option<&str>,
) -> Result<IssuingOfficerPayload> {
    if let Some(rank) = client_rank {
        if !is_qualifying_rank(rank) {
            return Err(KavalanError::IssuingAuthorityRankInsufficient(format!(
                "H5: rank '{rank}' is below Deputy Inspector General (DIG)"
            )));
        }
    }

    let row: Option<(String, String, String)> = conn
        .query_row(
            "SELECT name, rank_code, designation
             FROM officers
             WHERE is_issuing_authority = 1
               AND active = 1
               AND (id != 'off-dig-ccw' OR ?1)
               AND UPPER(rank_code) IN ('DIG', 'IG', 'ADGP', 'DGP')
             LIMIT 1",
            [crate::db::connection::demo_mode()],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;

    match row {
        Some((name, rank_code, designation)) => Ok(IssuingOfficerPayload {
            name,
            rank_code,
            designation,
        }),
        None => Err(KavalanError::IssuingAuthorityRankInsufficient(
            "H5: no active officer with is_issuing_authority = 1 (DIG or above) configured in officers table".into(),
        )),
    }
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct NoticeDraftOptions {
    #[serde(default)]
    pub legal_provisions: Option<String>,
    #[serde(default)]
    pub intermediary_name: Option<String>,
    #[serde(default)]
    pub intermediary_type: Option<String>,
    #[serde(default)]
    pub intermediary_address: Option<String>,
    #[serde(default)]
    pub intermediary_email: Option<String>,
    #[serde(default)]
    pub intermediary_portal_url: Option<String>,
    #[serde(default)]
    pub compliance_window_hours: Option<String>,
    #[serde(default)]
    pub preservation_days: Option<String>,
    #[serde(default)]
    pub reference_no: Option<String>,
    #[serde(default)]
    pub place: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GeneratedNoticeResult {
    pub selected_path: String,
    pub docx_path: String,
    pub pdf_path: String,
    pub docx_sha256: String,
    pub pdf_sha256: String,
    pub missing_fields: Vec<String>,
    pub template_used: String,
    pub watermarked_draft: bool,
    pub auto_sent: bool,
    pub status: String,
}

#[tauri::command(rename_all = "snake_case")]
pub fn list_notice_templates_cmd() -> Result<Vec<NoticeTemplate>> {
    let conn = open_db()?;
    list_notice_templates(&conn)
}

#[tauri::command(rename_all = "snake_case")]
pub fn save_notice_template_cmd(
    category: String,
    template_name: String,
    template_body: String,
    state: State<'_, AppState>,
) -> Result<NoticeTemplate> {
    if category.trim().is_empty()
        || template_name.trim().is_empty()
        || template_body.trim().is_empty()
    {
        return Err(KavalanError::InvalidInput(
            "Category, template name, and template body are required".into(),
        ));
    }
    let conn = open_db()?;
    let officer_id = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?
        .clone();
    let tpl = upsert_notice_template(&conn, &category, &template_name, &template_body)?;
    let _ = audit_log(
        &conn,
        None,
        "save_notice_template",
        &serde_json::json!({
            "actor": officer_id,
            "category": tpl.category,
            "template_name": tpl.template_name,
            "is_approved": tpl.is_approved,
        })
        .to_string(),
    );
    Ok(tpl)
}

#[tauri::command(rename_all = "snake_case")]
pub fn approve_notice_template_cmd(
    category: String,
    approved: bool,
    state: State<'_, AppState>,
) -> Result<NoticeTemplate> {
    let conn = open_db()?;
    let officer_id = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?
        .clone();
    let officer = get_officer(&conn, &officer_id)?
        .ok_or_else(|| KavalanError::InvalidInput(format!("Unknown officer {officer_id}")))?;
    if !officer.is_authorised_config {
        return Err(KavalanError::Unauthorized(
            "Supervisor / Authorised role required to approve notice templates".into(),
        ));
    }
    let desc = format!("{} ({}, {})", officer.name, officer.rank, officer.id);
    let updated = approve_notice_template(&conn, &category, approved, &desc)?.ok_or_else(|| {
        KavalanError::NotFound(format!("No template found for category {category}"))
    })?;
    let _ = audit_log(
        &conn,
        None,
        "approve_notice_template",
        &serde_json::json!({
            "actor": desc,
            "category": updated.category,
            "approved": updated.is_approved,
        })
        .to_string(),
    );
    Ok(updated)
}

#[tauri::command(rename_all = "snake_case")]
pub fn generate_notice(
    case_id: String,
    format: String,
    options: Option<NoticeDraftOptions>,
    state: State<'_, AppState>,
) -> Result<GeneratedNoticeResult> {
    if format != "docx" && format != "pdf" {
        return Err(KavalanError::InvalidInput(format!(
            "unsupported format: {format}"
        )));
    }

    let mut db = open_db()?;
    // Serialize verification and rendering so a superseded decision cannot issue a draft.
    let conn = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let case_rec = match get_case(&conn, &case_id)? {
        Some(c) => c,
        None => return Err(KavalanError::NotFound(format!("case {case_id} not found"))),
    };

    if case_rec.verification.status != VerificationStatus::Confirmed {
        return Err(KavalanError::VerificationRequired(
            "H1: generate_notice requires CONFIRMED human verification".into(),
        ));
    }

    let officer_id = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?
        .clone();
    let officer = get_officer(&conn, &officer_id)?
        .ok_or_else(|| KavalanError::InvalidInput(format!("Unknown officer {officer_id}")))?;
    if case_rec.incomplete_capture()
        || !case_rec.verification.screenshot_viewed
        || case_rec.verification.capture_id.as_deref() != Some(case_id.as_str())
        || case_rec.verification.screenshot_sha256_echo != case_rec.capture.screenshot_sha256
    {
        return Err(KavalanError::VerificationRequired(
            "Review the capture and confirm the current hash before drafting.".into(),
        ));
    }
    if !officer.is_issuing_authority {
        return Err(KavalanError::IssuingAuthorityRankInsufficient(
            "H5: Section 79(3)(b) notice issuance requires rank Deputy Inspector General of Police or above".into(),
        ));
    }

    if let (Some(shot_path), Some(expected_hash)) = (
        &case_rec.capture.screenshot_path,
        &case_rec.capture.screenshot_sha256,
    ) {
        if std::path::Path::new(shot_path).is_file() {
            let actual = sha256_file(shot_path)?;
            if actual != *expected_hash {
                return Err(KavalanError::EvidenceTampered(
                    "Notice blocked: screenshot SHA-256 mismatch on disk".into(),
                ));
            }
        }
    }

    let verified_category = case_rec
        .verification
        .verified_category
        .clone()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            KavalanError::VerificationRequired(
                "Verified fraud category is required before generating notice".into(),
            )
        })?;

    let custom_tpl = get_notice_template_for_category(&conn, &verified_category)?;
    let template_body = match custom_tpl {
        Some(t) if !t.is_approved => {
            return Err(KavalanError::InvalidInput(format!(
                "Template '{}' for category '{}' is not yet approved by an authorised officer",
                t.template_name, t.category
            )));
        }
        Some(t) => Some(t.template_body),
        None => None,
    };

    let confirmed_flags: Vec<String> = case_rec
        .verification
        .confirmed_red_flags
        .iter()
        .filter(|f| f.decision == "Confirmed")
        .map(|f| {
            if f.note.trim().is_empty() {
                format!("[{}] {}", f.category, f.flag_label)
            } else {
                format!("[{}] {} — {}", f.category, f.flag_label, f.note.trim())
            }
        })
        .collect();

    let opts = options.unwrap_or_default();
    let verified_rec = serde_json::json!({
        "capture_id": case_rec.verification.capture_id,
        "case_id": case_rec.id,
        "initial_url": case_rec.raw_url,
        "final_url": case_rec.final_url,
        "redirect_chain": case_rec.capture.redirect_chain,
        "http_status": case_rec.capture.http_status,
        "timestamp_utc": case_rec.capture.captured_at.clone().unwrap_or_default(),
        "outcome": format!("{:?}", case_rec.capture.status),
        "page_title": case_rec.capture.page_title,
        "screenshot_path": case_rec.capture.screenshot_path,
        "screenshot_sha256": case_rec.capture.screenshot_sha256,
        "domain": case_rec.domain,
        "ip_addresses": case_rec.domain_intel.resolved_ips,
        "payment": {
            "methods": case_rec.payment_intel.modes,
            "upi_ids": case_rec.payment_intel.upi_ids,
        }
    });

    let domain_intel_summary = format!(
        "Registrar: {}; Created: {}; ASN: {}; Org: {}",
        case_rec
            .domain_intel
            .registrar
            .clone()
            .unwrap_or_else(|| "[MISSING]".into()),
        case_rec
            .domain_intel
            .created_at
            .clone()
            .unwrap_or_else(|| "[MISSING]".into()),
        case_rec
            .domain_intel
            .asn
            .clone()
            .unwrap_or_else(|| "[MISSING]".into()),
        case_rec
            .domain_intel
            .hosting_org
            .clone()
            .unwrap_or_else(|| "[MISSING]".into()),
    );

    let payload = serde_json::json!({
        "capture_id": case_rec.verification.capture_id,
        "case_id": case_rec.id,
        "complaint_id": case_rec.complaint_id,
        "complaint_date": case_rec.capture.captured_at.clone().unwrap_or_default(),
        "human_verified": true,
        "classification": verified_category,
        "website_type": case_rec.verification.verified_website_type.clone().unwrap_or_default(),
        "verification_id": case_rec.verification.verification_id.clone().unwrap_or_default(),
        "verification_date": case_rec.verification.verified_at.clone().unwrap_or_default(),
        "reviewer_name": case_rec.verification.verified_by.clone().unwrap_or_else(|| officer.name.clone()),
        "reviewer_remarks": case_rec.verification.reviewer_remarks,
        "unlawful_act": case_rec.verification.reviewer_remarks,
        "legal_provision": opts.legal_provisions.unwrap_or_default(),
        "intermediary_name": opts.intermediary_name.unwrap_or_default(),
        "intermediary_type": opts.intermediary_type.unwrap_or_else(|| "Intermediary".into()),
        "intermediary_address": opts.intermediary_address.unwrap_or_default(),
        "intermediary_email": opts.intermediary_email.unwrap_or_default(),
        "intermediary_portal_url": opts.intermediary_portal_url.unwrap_or_default(),
        "officer_name": officer.name,
        "officer_rank": officer.rank,
        "officer_designation": format!("{} — Cyber Crime Wing", officer.role),
        "officer_unit": "Tamil Nadu Police — Cyber Crime Wing",
        "officer_badge": officer.id,
        "officer_email": "",
        "officer_phone": "",
        "prepared_name": case_rec.verification.verified_by.clone().unwrap_or_else(|| "Investigating Officer".into()),
        "compliance_window_hours": opts.compliance_window_hours.unwrap_or_default(),
        "preservation_days": opts.preservation_days.unwrap_or_else(|| "180".into()),
        "reference_no": opts.reference_no.unwrap_or_default(),
        "place": opts.place.unwrap_or_else(|| "Chennai".into()),
        "domain_intel": domain_intel_summary,
        "target_asn_org": case_rec.domain_intel.hosting_org.clone().unwrap_or_default(),
        "target_registrar": case_rec.domain_intel.registrar.clone().unwrap_or_default(),
        "target_registered_on": case_rec.domain_intel.created_at.clone().unwrap_or_default(),
        "target_ssl_issuer": case_rec.domain_intel.ssl_issuer.clone().unwrap_or_default(),
        "confirmed_red_flags": confirmed_flags,
        "supporting_evidence": case_rec.verification.supporting_evidence,
        "template_body": template_body,
        "verified_record": verified_rec,
    });

    let generated = state.sidecar.generate_notice_payload(&payload)?;

    let selected_path = if format == "pdf" {
        generated.pdf_path.clone()
    } else {
        generated.docx_path.clone()
    };

    if !generated.docx_sha256.is_empty() {
        let size_docx = std::fs::metadata(&generated.docx_path)
            .map(|m| m.len())
            .unwrap_or(0);
        let _ = record_evidence_file(
            &conn,
            &case_rec.id,
            "notice_draft_docx",
            &generated.docx_path,
            &generated.docx_sha256,
            size_docx,
            &officer.id,
        );
    }
    if !generated.pdf_sha256.is_empty() {
        let size_pdf = std::fs::metadata(&generated.pdf_path)
            .map(|m| m.len())
            .unwrap_or(0);
        let _ = record_evidence_file(
            &conn,
            &case_rec.id,
            "notice_draft_pdf",
            &generated.pdf_path,
            &generated.pdf_sha256,
            size_pdf,
            &officer.id,
        );
    }

    audit_log(
        &conn,
        Some(&case_rec.id),
        "generate_draft_notice",
        &serde_json::json!({
            "actor": officer.id,
            "rank": officer.rank,
            "verified_category": verified_category,
            "template_used": generated.template_used,
            "docx_sha256": generated.docx_sha256,
            "pdf_sha256": generated.pdf_sha256,
            "missing_fields": generated.missing_fields,
            "auto_sent": false,
        })
        .to_string(),
    )?;

    let notice_id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO notices (id, case_id, format, file_path, issued_by) VALUES (?1, ?2, ?3, ?4, ?5)",
        rusqlite::params![
            &notice_id,
            &case_id,
            &format,
            &selected_path,
            &officer.name
        ],
    )?;
    conn.commit()?;

    Ok(GeneratedNoticeResult {
        selected_path,
        docx_path: generated.docx_path,
        pdf_path: generated.pdf_path,
        docx_sha256: generated.docx_sha256,
        pdf_sha256: generated.pdf_sha256,
        missing_fields: generated.missing_fields,
        template_used: generated.template_used,
        watermarked_draft: generated.watermarked_draft,
        auto_sent: false,
        status: generated.status,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::schema;

    #[test]
    fn h5_rejects_below_dig_rank() {
        let conn = Connection::open_in_memory().unwrap();
        schema::init(&conn).unwrap();
        let err = check_issuing_authority(&conn, Some("Inspector")).unwrap_err();
        assert!(matches!(
            err,
            KavalanError::IssuingAuthorityRankInsufficient(_)
        ));
    }
}
