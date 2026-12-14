use crate::contracts::case_record::CaseRecord;
use crate::db::connection::open_db;
use crate::db::cases::list_cases;
use crate::error::Result;

#[tauri::command]
pub fn list_cases_cmd() -> Result<Vec<CaseRecord>> {
    let conn = open_db()?;
    list_cases(&conn)
}
