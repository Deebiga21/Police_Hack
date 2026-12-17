#![allow(dead_code)]

use crate::error::{KavalanError, Result};
use rusqlite::Connection;
use serde_json;
use uuid::Uuid;

pub struct DomainSnapshot {
    pub domain: String,
    pub resolved_ips: Vec<String>,
    pub nameservers: Vec<String>,
    pub mx_records: Vec<String>,
    pub ssl_issuer: Option<String>,
    pub ssl_valid_to: Option<String>,
    pub domain_age_days: Option<i64>,
    pub registrar: Option<String>,
}

pub fn insert_snapshot(conn: &Connection, snap: &DomainSnapshot) -> Result<()> {
    let id = Uuid::new_v4().to_string();
    conn.execute(
        r#"
        INSERT INTO domain_snapshots (id, domain, resolved_ips, nameservers, mx_records,
            ssl_issuer, ssl_valid_to, domain_age_days, registrar)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        "#,
        rusqlite::params![
            id,
            snap.domain,
            serde_json::to_string(&snap.resolved_ips).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&snap.nameservers).map_err(|e| KavalanError::SerdeJson(e))?,
            serde_json::to_string(&snap.mx_records).map_err(|e| KavalanError::SerdeJson(e))?,
            snap.ssl_issuer,
            snap.ssl_valid_to,
            snap.domain_age_days,
            snap.registrar,
        ],
    )?;
    Ok(())
}

pub fn get_latest_snapshot(conn: &Connection, domain: &str) -> Result<Option<DomainSnapshot>> {
    let mut stmt = conn.prepare(
        "SELECT domain, resolved_ips, nameservers, mx_records, ssl_issuer, ssl_valid_to,
            domain_age_days, registrar FROM domain_snapshots
         WHERE domain = ?1 ORDER BY captured_at DESC LIMIT 1"
    )?;
    let row = stmt.query_row(rusqlite::params![domain], |row| {
        Ok(DomainSnapshot {
            domain: row.get(0)?,
            resolved_ips: serde_json::from_str(&row.get::<_, String>(1)?).map_err(|e| rusqlite::Error::FromSqlConversionFailure(1, rusqlite::types::Type::Text, Box::new(e)))?,
            nameservers: serde_json::from_str(&row.get::<_, String>(2)?).map_err(|e| rusqlite::Error::FromSqlConversionFailure(2, rusqlite::types::Type::Text, Box::new(e)))?,
            mx_records: serde_json::from_str(&row.get::<_, String>(3)?).map_err(|e| rusqlite::Error::FromSqlConversionFailure(3, rusqlite::types::Type::Text, Box::new(e)))?,
            ssl_issuer: row.get(4)?,
            ssl_valid_to: row.get(5)?,
            domain_age_days: row.get(6)?,
            registrar: row.get(7)?,
        })
    });
    match row {
        Ok(s) => Ok(Some(s)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e.into()),
    }
}
