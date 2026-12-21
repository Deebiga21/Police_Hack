#![allow(dead_code)]

use crate::error::{KavalanError, Result};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DomainSnapshot {
    pub domain: String,
    pub resolved_ips: Vec<String>,
    pub nameservers: Vec<String>,
    pub mx_records: Vec<String>,
    pub ssl_issuer: Option<String>,
    pub ssl_valid_to: Option<String>,
    pub domain_age_days: Option<i64>,
    pub registrar: Option<String>,
    #[serde(default = "default_source")]
    pub source: String,
    #[serde(default)]
    pub captured_at: String,
}

fn default_source() -> String {
    "Local Snapshot".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthorisedHistoricalSource {
    pub id: String,
    pub name: String,
    pub endpoint_template: String,
    pub api_key_header: Option<String>,
    pub api_key_value: Option<String>,
    pub enabled: bool,
    pub created_at: String,
}

pub fn insert_snapshot(conn: &Connection, snap: &DomainSnapshot) -> Result<()> {
    let id = Uuid::new_v4().to_string();
    let _ = conn.execute("ALTER TABLE domain_snapshots ADD COLUMN source TEXT NOT NULL DEFAULT 'Local Snapshot'", []);
    conn.execute(
        r#"
        INSERT INTO domain_snapshots (id, domain, resolved_ips, nameservers, mx_records,
            ssl_issuer, ssl_valid_to, domain_age_days, registrar, source)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        "#,
        rusqlite::params![
            id,
            snap.domain,
            serde_json::to_string(&snap.resolved_ips).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&snap.nameservers).map_err(KavalanError::SerdeJson)?,
            serde_json::to_string(&snap.mx_records).map_err(KavalanError::SerdeJson)?,
            snap.ssl_issuer,
            snap.ssl_valid_to,
            snap.domain_age_days,
            snap.registrar,
            snap.source,
        ],
    )?;
    Ok(())
}

pub fn get_latest_snapshot(conn: &Connection, domain: &str) -> Result<Option<DomainSnapshot>> {
    let list = list_snapshots_for_domain(conn, domain)?;
    Ok(list.into_iter().next())
}

pub fn list_snapshots_for_domain(conn: &Connection, domain: &str) -> Result<Vec<DomainSnapshot>> {
    let _ = conn.execute("ALTER TABLE domain_snapshots ADD COLUMN source TEXT NOT NULL DEFAULT 'Local Snapshot'", []);
    let mut stmt = conn.prepare(
        "SELECT domain, resolved_ips, nameservers, mx_records, ssl_issuer, ssl_valid_to,
            domain_age_days, registrar, source, captured_at
         FROM domain_snapshots
         WHERE domain = ?1 ORDER BY captured_at DESC LIMIT 25",
    )?;
    let rows = stmt.query_map(rusqlite::params![domain], |row| {
        Ok(DomainSnapshot {
            domain: row.get(0)?,
            resolved_ips: serde_json::from_str(&row.get::<_, String>(1)?).unwrap_or_default(),
            nameservers: serde_json::from_str(&row.get::<_, String>(2)?).unwrap_or_default(),
            mx_records: serde_json::from_str(&row.get::<_, String>(3)?).unwrap_or_default(),
            ssl_issuer: row.get(4)?,
            ssl_valid_to: row.get(5)?,
            domain_age_days: row.get(6)?,
            registrar: row.get(7)?,
            source: row.get(8)?,
            captured_at: row.get(9)?,
        })
    })?;
    let mut result = Vec::new();
    for r in rows {
        result.push(r?);
    }
    Ok(result)
}

pub fn list_historical_sources(conn: &Connection) -> Result<Vec<AuthorisedHistoricalSource>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, endpoint_template, api_key_header, api_key_value, enabled, created_at
         FROM authorised_historical_sources ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(AuthorisedHistoricalSource {
            id: row.get(0)?,
            name: row.get(1)?,
            endpoint_template: row.get(2)?,
            api_key_header: row.get(3)?,
            api_key_value: row.get(4)?,
            enabled: row.get::<_, i64>(5)? != 0,
            created_at: row.get(6)?,
        })
    })?;
    let mut result = Vec::new();
    for r in rows {
        result.push(r?);
    }
    Ok(result)
}

pub fn save_historical_source(
    conn: &Connection,
    name: &str,
    endpoint_template: &str,
    api_key_header: Option<&str>,
    api_key_value: Option<&str>,
    enabled: bool,
) -> Result<AuthorisedHistoricalSource> {
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO authorised_historical_sources (id, name, endpoint_template, api_key_header, api_key_value, enabled)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        rusqlite::params![
            id,
            name,
            endpoint_template,
            api_key_header,
            api_key_value,
            if enabled { 1 } else { 0 }
        ],
    )?;
    let mut sources = list_historical_sources(conn)?;
    sources
        .drain(..)
        .find(|s| s.id == id)
        .ok_or_else(|| KavalanError::Internal("Failed to reload saved historical source".into()))
}

pub fn toggle_historical_source(conn: &Connection, id: &str, enabled: bool) -> Result<()> {
    conn.execute(
        "UPDATE authorised_historical_sources SET enabled = ?2 WHERE id = ?1",
        rusqlite::params![id, if enabled { 1 } else { 0 }],
    )?;
    Ok(())
}

pub fn delete_historical_source(conn: &Connection, id: &str) -> Result<()> {
    conn.execute(
        "DELETE FROM authorised_historical_sources WHERE id = ?1",
        rusqlite::params![id],
    )?;
    Ok(())
}
