use crate::contracts::case_record::VerificationStatus;
use crate::db::cases::{audit_log, get_case};
use crate::db::connection::open_db;
use crate::error::{KavalanError, Result};
use crate::intel::sidecar_client::{IssuingOfficerPayload, SidecarClient};
use rusqlite::{Connection, OptionalExtension};
use std::fs;
use std::path::PathBuf;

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

/// F-07: Never blindly trust client-supplied `officer_rank`.
/// Always verify an active issuing authority (DIG or above) in the `officers` table.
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

#[tauri::command(rename_all = "snake_case")]
pub fn generate_notice(
    case_id: String,
    format: String,
    officer_rank: Option<String>,
) -> Result<String> {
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

    // H1: No notice without CONFIRMED verification
    if case_rec.verification.status != VerificationStatus::Confirmed {
        return Err(KavalanError::VerificationRequired(
            "H1: generate_notice requires CONFIRMED verification".into(),
        ));
    }

    // H5: Authorised issuer gate verified against `officers` table
    let verified_officer = check_issuing_authority(&conn, officer_rank.as_deref())?;

    let notices_dir = app_notices_dir()?;
    let sidecar = SidecarClient::new();
    let file_path = sidecar.generate_notice(
        &case_rec,
        &format,
        &notices_dir.to_string_lossy(),
        Some(&verified_officer),
    )?;

    let notice_id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO notices (id, case_id, format, file_path, issued_by) VALUES (?1, ?2, ?3, ?4, ?5)",
        rusqlite::params![
            &notice_id,
            &case_id,
            &format,
            &file_path,
            &verified_officer.name
        ],
    )?;

    audit_log(&conn,Some(&case_id),"draft_notice",&serde_json::json!({
        "notice_id":notice_id,"format":format,"verification_id":case_rec.verification.verification_id
    }).to_string())?;
    conn.commit()?;
    Ok(file_path)
}

fn app_notices_dir() -> Result<PathBuf> {
    let dir = crate::db::connection::app_data_dir()?.join("notices");
    fs::create_dir_all(&dir)?;
    Ok(dir)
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

    #[test]
    fn h5_rejects_client_dig_when_no_db_issuing_authority_exists() {
        let conn = Connection::open_in_memory().unwrap();
        schema::init(&conn).unwrap();
        let err = check_issuing_authority(&conn, Some("DIG")).unwrap_err();
        assert!(matches!(
            err,
            KavalanError::IssuingAuthorityRankInsufficient(_)
        ));
    }

    #[test]
    fn h5_allows_when_db_issuing_authority_is_configured() {
        let conn = Connection::open_in_memory().unwrap();
        schema::init(&conn).unwrap();
        conn.execute(
            "INSERT INTO officers (id, name, rank_code, designation, is_issuing_authority, active)
             VALUES ('off-1', 'Test DIG', 'DIG', 'DIG Cyber Crime', 1, 1)",
            [],
        )
        .unwrap();
        let officer = check_issuing_authority(&conn, Some("DIG")).unwrap();
        assert_eq!(officer.name, "Test DIG");
        assert_eq!(officer.rank_code, "DIG");
        assert!(check_issuing_authority(&conn, None).is_ok());
    }
}
