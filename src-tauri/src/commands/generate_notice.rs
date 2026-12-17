use crate::contracts::case_record::{ActionRecommended, VerificationStatus};
use crate::db::cases::{get_case, update_case};
use crate::db::connection::open_db;
use crate::error::{KavalanError, Result};
use crate::intel::sidecar_client::SidecarClient;
use rusqlite::Connection;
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

pub fn check_issuing_authority(conn: &Connection, officer_rank: Option<&str>) -> Result<()> {
    if let Some(rank) = officer_rank {
        if !is_qualifying_rank(rank) {
            return Err(KavalanError::IssuingAuthorityRankInsufficient(format!(
                "H5: rank '{rank}' is below Deputy Inspector General (DIG)"
            )));
        }
        return Ok(());
    }

    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM officers WHERE is_issuing_authority = 1 AND active = 1",
        [],
        |row| row.get(0),
    )?;
    if count < 1 {
        return Err(KavalanError::IssuingAuthorityRankInsufficient(
            "H5: no active officer with is_issuing_authority = 1 (DIG or above) configured".into(),
        ));
    }
    Ok(())
}

#[tauri::command]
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

    // H5: Authorised issuer gate (DIG or above / officers.is_issuing_authority = 1)
    check_issuing_authority(&conn, officer_rank.as_deref())?;

    let notices_dir = app_notices_dir()?;
    let sidecar = SidecarClient::new();
    let file_path = sidecar.generate_notice(
        &case_rec,
        &format,
        &notices_dir.to_string_lossy(),
    )?;

    case_rec.verification.action_recommended = ActionRecommended::Notice;
    update_case(&conn, &case_rec)?;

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
    fn h5_rejects_when_no_issuing_authority_officer_in_db() {
        let conn = Connection::open_in_memory().unwrap();
        schema::init(&conn).unwrap();
        let err = check_issuing_authority(&conn, None).unwrap_err();
        assert!(matches!(
            err,
            KavalanError::IssuingAuthorityRankInsufficient(_)
        ));
    }

    #[test]
    fn h5_allows_dig_rank_and_db_issuing_authority() {
        let conn = Connection::open_in_memory().unwrap();
        schema::init(&conn).unwrap();
        assert!(check_issuing_authority(&conn, Some("DIG")).is_ok());
        assert!(
            check_issuing_authority(&conn, Some("Deputy Inspector General of Police")).is_ok()
        );

        conn.execute(
            "INSERT INTO officers (id, name, rank_code, designation, is_issuing_authority, active)
             VALUES ('off-1', 'Test DIG', 'DIG', 'DIG Cyber Crime', 1, 1)",
            [],
        )
        .unwrap();
        assert!(check_issuing_authority(&conn, None).is_ok());
    }
}
