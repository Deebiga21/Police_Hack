use crate::contracts::case_record::{CaseRecord, VerificationStatus};
use crate::db::connection::open_db;
use crate::db::cases::{get_case, update_case};
use crate::error::{KavalanError, Result};
use std::fs;
use std::io::Write;
use std::path::PathBuf;

#[tauri::command]
pub fn generate_notice(case_id: String, format: String) -> Result<String> {
    let conn = open_db()?;
    let mut case_rec = match get_case(&conn, &case_id)? {
        Some(c) => c,
        None => return Err(KavalanError::NotFound(format!("case {case_id} not found"))),
    };

    // H1: No notice without CONFIRMED verification
    if case_rec.verification.status != VerificationStatus::Confirmed {
        return Err(KavalanError::VerificationRequired(
            "H1: generate_notice requires CONFIRMED verification".into(),
        ));
    }

    let notices_dir = app_notices_dir()?;
    let filename = format!("notice_{case_id}.{format}");
    let file_path = notices_dir.join(&filename);

    let content = build_notice_content(&case_rec);

    match format.as_str() {
        "docx" => {
            let mut file = fs::File::create(&file_path)
                .map_err(|e| KavalanError::Io(e))?;
            write_docx(&mut file, &content)?;
        }
        "pdf" => {
            let mut file = fs::File::create(&file_path)
                .map_err(|e| KavalanError::Io(e))?;
            write_pdf(&mut file, &content)?;
        }
        _ => return Err(KavalanError::InvalidInput(format!("unsupported format: {format}"))),
    }

    case_rec.verification.action_recommended = crate::contracts::case_record::ActionRecommended::Notice;
    update_case(&conn, &case_rec)?;

    Ok(file_path.to_string_lossy().to_string())
}

fn app_notices_dir() -> Result<PathBuf> {
    let dir = crate::db::connection::app_data_dir()?.join("notices");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn build_notice_content(case_rec: &CaseRecord) -> String {
    format!(
        "SECTION 79(3)(b) NOTICE\n\
         Case ID: {}\n\
         Complaint ID: {}\n\
         Domain: {}\n\
         Raw URL: {}\n\
         Fraud Type: {}\n\
         Risk Level: {:?}\n\
         Payment Risk Score: {:.1}%\n\
         Red Flag Percentage: {:.1}%\n\
         Verified Category: {}\n\
         Reviewer Remarks: {}\n\
         Generated: {}\n\
         \n\
         This notice is drafted by Kavalan and must be sent through official channels.\n\
         Machine output is advisory — officer's verified category is authoritative.\n",
        case_rec.id,
        case_rec.complaint_id,
        case_rec.domain,
        case_rec.raw_url,
        case_rec.website_risk.fraud_type,
        case_rec.website_risk.risk_level,
        case_rec.payment_intel.payment_risk_score,
        case_rec.website_risk.red_flag_percentage,
        case_rec.verification.verified_category.clone().unwrap_or_default(),
        case_rec.verification.reviewer_remarks,
        chrono::Utc::now().to_rfc3339()
    )
}

fn write_docx<W: Write>(_writer: &mut W, _content: &str) -> Result<()> {
    // DOCX generation requires a proper DOCX library.
    // For v1, write a .docx-compatible XML placeholder.
    // The sidecar handles full DOCX/PDF rendering.
    Err(KavalanError::Internal(
        "DOCX generation delegated to sidecar POST /notice".into(),
    ))
}

fn write_pdf<W: Write>(_writer: &mut W, _content: &str) -> Result<()> {
    // PDF generation delegated to sidecar POST /notice
    Err(KavalanError::Internal(
        "PDF generation delegated to sidecar POST /notice".into(),
    ))
}
