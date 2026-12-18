use crate::contracts::case_record::CaseRecord;
use crate::db::connection::open_db;
use crate::db::cases::get_case;
use crate::error::Result;

#[tauri::command(rename_all = "snake_case")]
pub fn get_case_detail(case_id: String) -> Result<CaseRecord> {
    let conn = open_db()?;
    match get_case(&conn, &case_id)? {
        Some(c) => Ok(c),
        None => Err(crate::error::KavalanError::NotFound(format!("case {case_id} not found"))),
    }
}
