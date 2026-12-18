use crate::contracts::case_record::CaseRecord;
use crate::db::connection::open_db;
use crate::error::Result;

#[tauri::command(rename_all = "snake_case")]
pub fn list_cases() -> Result<Vec<CaseRecord>> {
    let conn = open_db()?;
    crate::db::cases::list_cases(&conn)
}
