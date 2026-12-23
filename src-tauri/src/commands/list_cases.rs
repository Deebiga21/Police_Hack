use crate::contracts::case_record::CaseRecord;
use crate::db::connection::open_db;
use crate::error::Result;

#[tauri::command(rename_all = "snake_case")]
pub fn list_cases() -> Result<Vec<CaseRecord>> {
    let conn = open_db()?;
    current_cases(&conn)
}

pub(super) fn current_cases(conn: &rusqlite::Connection) -> Result<Vec<CaseRecord>> {
    let mut cases = crate::db::cases::list_cases(conn)?;
    use crate::contracts::case_record::IntelStatus;
    let monitored = conn
        .prepare("SELECT case_id FROM monitor_jobs")?
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<std::collections::HashSet<_>>>()?;
    for record in &mut cases {
        super::investigation::apply_feed(conn, record)?;
        if monitored.contains(&record.id)
            && matches!(
                record.intel_status,
                IntelStatus::New | IntelStatus::PreviouslyReported
            )
        {
            record.intel_status = IntelStatus::UnderMonitoring;
        }
    }
    Ok(cases)
}
