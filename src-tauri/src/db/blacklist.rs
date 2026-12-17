use crate::error::Result;
use rusqlite::Connection;

pub fn is_blacklisted(conn: &Connection, domain: &str) -> Result<bool> {
    let mut stmt = conn.prepare(
        "SELECT COUNT(*) FROM local_blacklist WHERE domain = ?1 AND active = 1"
    )?;
    let count: i64 = stmt.query_row(rusqlite::params![domain], |row| row.get(0))?;
    Ok(count > 0)
}

pub fn blacklist_status(conn: &Connection, domain: &str) -> Result<String> {
    let mut stmt = conn.prepare(
        "SELECT source, reason FROM local_blacklist WHERE domain = ?1 AND active = 1 LIMIT 1"
    )?;
    let row = stmt.query_row(rusqlite::params![domain], |row| {
        Ok(format!("{}|{}", row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    });
    match row {
        Ok(s) => Ok(s),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok("Not Found".to_string()),
        Err(e) => Err(e.into()),
    }
}

#[allow(dead_code)]
pub fn add_to_blacklist(conn: &Connection, domain: &str, source: &str, reason: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO local_blacklist (domain, source, reason) VALUES (?1, ?2, ?3)",
        rusqlite::params![domain, source, reason],
    )?;
    Ok(())
}

#[allow(dead_code)]
pub fn list_blacklist(conn: &Connection) -> Result<Vec<(String, String, String)>> {
    let mut stmt = conn.prepare(
        "SELECT domain, source, reason FROM local_blacklist WHERE active = 1"
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get(0)?, row.get(1)?, row.get(2)?))
    })?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}
