use crate::contracts::case_record::{CaseRecord, Verification, VerificationStatus, ActionRecommended};
use crate::db::connection::open_db;
use crate::db::cases::update_verification;
use crate::error::Result;

#[tauri::command]
pub fn verify_case(
    case_id: String,
    status: String,
    category: String,
    remarks: String,
    action: String,
) -> Result<CaseRecord> {
    let conn = open_db()?;

    let verification_status = match status.as_str() {
        "Pending" => VerificationStatus::Pending,
        "Confirmed" => VerificationStatus::Confirmed,
        "Rejected" => VerificationStatus::Rejected,
        "Further Examination" => VerificationStatus::FurtherExamination,
        "Benign" => VerificationStatus::Benign,
        _ => return Err(crate::error::KavalanError::InvalidInput(format!("invalid verification status: {status}"))),
    };

    let action_recommended = match action.as_str() {
        "Monitor" => ActionRecommended::Monitor,
        "Verify" => ActionRecommended::Verify,
        "Block" => ActionRecommended::Block,
        "Notice" => ActionRecommended::Notice,
        "Other" => ActionRecommended::Other,
        _ => return Err(crate::error::KavalanError::InvalidInput(format!("invalid action: {action}"))),
    };

    let verification = Verification {
        status: verification_status,
        verified_category: if category.is_empty() { None } else { Some(category) },
        reviewer_remarks: remarks,
        action_recommended,
        ..Default::default()
    };

    update_verification(&conn, &case_id, &verification)?;

    let conn = open_db()?;
    match crate::db::cases::get_case(&conn, &case_id)? {
        Some(c) => Ok(c),
        None => Err(crate::error::KavalanError::NotFound(format!("case {case_id} not found after update"))),
    }
}
