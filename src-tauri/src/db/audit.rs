use crate::error::Result;
use rusqlite::Connection;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[allow(dead_code)]
pub struct AuditEntry {
    pub id: i64,
    pub case_id: Option<String>,
    pub action: String,
    pub row_hash: String,
    pub payload: String,
    pub created_at: String,
}

#[allow(dead_code)]
pub fn list_audit(conn: &Connection, case_id: Option<&str>, limit: i64) -> Result<Vec<AuditEntry>> {
    let query = match case_id {
        Some(_cid) => "SELECT id, case_id, action, row_hash, payload, created_at FROM audit_log
                      WHERE case_id = ?1 ORDER BY created_at DESC LIMIT ?2".to_string(),
        None => "SELECT id, case_id, action, row_hash, payload, created_at FROM audit_log
                 ORDER BY created_at DESC LIMIT ?1".to_string(),
    };
    let mut stmt = conn.prepare(&query)?;
    let rows: Vec<AuditEntry> = match case_id {
        Some(cid) => {
            let row_iter = stmt.query_map(rusqlite::params![cid, limit], |row| {
                Ok(AuditEntry {
                    id: row.get(0)?,
                    case_id: row.get(1)?,
                    action: row.get(2)?,
                    row_hash: row.get(3)?,
                    payload: row.get(4)?,
                    created_at: row.get(5)?,
                })
            })?;
            row_iter.collect::<rusqlite::Result<Vec<_>, _>>()?
        }
        None => {
            let row_iter = stmt.query_map(rusqlite::params![limit], |row| {
                Ok(AuditEntry {
                    id: row.get(0)?,
                    case_id: row.get(1)?,
                    action: row.get(2)?,
                    row_hash: row.get(3)?,
                    payload: row.get(4)?,
                    created_at: row.get(5)?,
                })
            })?;
            row_iter.collect::<rusqlite::Result<Vec<_>, _>>()?
        }
    };
    Ok(rows)
}
