use crate::error::{KavalanError, Result};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlacklistRow {
    pub indicator: String,
    pub indicator_type: String,
    pub source: String,
    pub reason: String,
    pub category: String,
    pub source_reliability: String,
    pub confidence: f64,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConfiguredThreatFeed {
    pub id: String,
    pub name: String,
    pub local_file_path: String,
    pub reliability: String,
    pub enabled: bool,
    pub entry_count: usize,
    pub last_loaded_at: Option<String>,
    pub created_at: String,
}

fn ensure_blacklist_columns(conn: &Connection) {
    let alters = [
        "ALTER TABLE local_blacklist ADD COLUMN indicator_type TEXT NOT NULL DEFAULT 'domain'",
        "ALTER TABLE local_blacklist ADD COLUMN category TEXT NOT NULL DEFAULT 'UNSPECIFIED'",
        "ALTER TABLE local_blacklist ADD COLUMN source_reliability TEXT NOT NULL DEFAULT 'Medium'",
        "ALTER TABLE local_blacklist ADD COLUMN confidence REAL NOT NULL DEFAULT 0.7",
        "ALTER TABLE local_blacklist ADD COLUMN feed_id TEXT",
    ];
    for sql in alters {
        let _ = conn.execute(sql, []);
    }
}

pub fn is_blacklisted(conn: &Connection, domain: &str) -> Result<bool> {
    let mut stmt = conn.prepare(
        "SELECT COUNT(*) FROM local_blacklist WHERE lower(domain) = lower(?1) AND active = 1",
    )?;
    let count: i64 = stmt.query_row(rusqlite::params![domain], |row| row.get(0))?;
    Ok(count > 0)
}

pub fn blacklist_status(conn: &Connection, domain: &str) -> Result<String> {
    let mut stmt = conn.prepare(
        "SELECT source, reason FROM local_blacklist WHERE lower(domain) = lower(?1) AND active = 1 LIMIT 1",
    )?;
    let row = stmt.query_row(rusqlite::params![domain], |row| {
        Ok(format!(
            "{}|{}",
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?
        ))
    });
    match row {
        Ok(s) => Ok(s),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok("Not Found".to_string()),
        Err(e) => Err(e.into()),
    }
}

#[allow(dead_code)]
pub fn add_to_blacklist(
    conn: &Connection,
    domain: &str,
    source: &str,
    reason: &str,
) -> Result<()> {
    add_blacklist_entry(
        conn,
        domain,
        "domain",
        source,
        reason,
        "UNSPECIFIED",
        "Medium",
        0.7,
        None,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn add_blacklist_entry(
    conn: &Connection,
    indicator: &str,
    indicator_type: &str,
    source: &str,
    reason: &str,
    category: &str,
    source_reliability: &str,
    confidence: f64,
    feed_id: Option<&str>,
) -> Result<()> {
    ensure_blacklist_columns(conn);
    conn.execute(
        "INSERT INTO local_blacklist (domain, indicator_type, source, reason, category, source_reliability, confidence, feed_id, active)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)
         ON CONFLICT(domain) DO UPDATE SET
            indicator_type = excluded.indicator_type,
            source = excluded.source,
            reason = excluded.reason,
            category = excluded.category,
            source_reliability = excluded.source_reliability,
            confidence = excluded.confidence,
            feed_id = excluded.feed_id,
            active = 1",
        rusqlite::params![
            indicator.trim().to_ascii_lowercase(),
            indicator_type,
            source,
            reason,
            category,
            source_reliability,
            confidence,
            feed_id,
        ],
    )?;
    Ok(())
}

#[allow(dead_code)]
pub fn find_blacklist_matches(
    conn: &Connection,
    candidates: &[String],
) -> Result<Vec<BlacklistRow>> {
    ensure_blacklist_columns(conn);
    if candidates.is_empty() {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(
        "SELECT domain, indicator_type, source, reason, category, source_reliability, confidence, added_at
         FROM local_blacklist
         WHERE lower(domain) = lower(?1) AND active = 1",
    )?;
    let mut matches = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for cand in candidates {
        let clean = cand.trim().to_ascii_lowercase();
        if clean.is_empty() {
            continue;
        }
        let rows = stmt.query_map(rusqlite::params![clean], |row| {
            Ok(BlacklistRow {
                indicator: row.get(0)?,
                indicator_type: row.get(1)?,
                source: row.get(2)?,
                reason: row.get(3)?,
                category: row.get(4)?,
                source_reliability: row.get(5)?,
                confidence: row.get(6)?,
                added_at: row.get(7)?,
            })
        })?;
        for row in rows {
            let item = row?;
            let key = format!("{}:{}", item.indicator, item.source);
            if seen.insert(key) {
                matches.push(item);
            }
        }
    }
    Ok(matches)
}
pub fn list_blacklist(conn: &Connection) -> Result<Vec<(String, String, String)>> {
    let mut stmt = conn.prepare(
        "SELECT domain, source, reason FROM local_blacklist WHERE active = 1",
    )?;
    let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}

pub fn list_threat_feeds(conn: &Connection) -> Result<Vec<ConfiguredThreatFeed>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, local_file_path, reliability, enabled, entry_count, last_loaded_at, created_at
         FROM configured_threat_feeds ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(ConfiguredThreatFeed {
            id: row.get(0)?,
            name: row.get(1)?,
            local_file_path: row.get(2)?,
            reliability: row.get(3)?,
            enabled: row.get::<_, i64>(4)? != 0,
            entry_count: row.get::<_, i64>(5)? as usize,
            last_loaded_at: row.get(6)?,
            created_at: row.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Loads a local JSON or CSV threat feed file from disk into `local_blacklist` (never makes network calls).
pub fn load_local_threat_feed(
    conn: &Connection,
    name: &str,
    local_file_path: &str,
    reliability: &str,
) -> Result<ConfiguredThreatFeed> {
    let path = std::path::Path::new(local_file_path.trim());
    if !path.is_file() {
        return Err(KavalanError::NotFound(format!(
            "Local threat feed file not found: {local_file_path}"
        )));
    }
    let content = std::fs::read_to_string(path)?;
    let feed_id = Uuid::new_v4().to_string();
    let rel = match reliability.trim() {
        "High" | "Medium" | "Low" => reliability.trim(),
        _ => "Medium",
    };
    let default_conf = match rel {
        "High" => 0.95,
        "Low" => 0.45,
        _ => 0.70,
    };

    let mut loaded_count = 0usize;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if ext == "json" {
        let val: serde_json::Value = serde_json::from_str(&content)?;
        for (array_key, ind_type) in [
            ("domains", "domain"),
            ("ips", "ip"),
            ("nameservers", "nameserver"),
            ("upi_vpas", "upi"),
            ("entries", "domain"),
        ] {
            if let Some(arr) = val.get(array_key).and_then(|v| v.as_array()) {
                for item in arr {
                    let Some(indicator) = item
                        .get("value")
                        .or_else(|| item.get("domain"))
                        .or_else(|| item.get("indicator"))
                        .and_then(|v| v.as_str())
                    else {
                        continue;
                    };
                    let category = item
                        .get("category")
                        .and_then(|v| v.as_str())
                        .unwrap_or("THREAT_FEED");
                    let source = item
                        .get("source")
                        .and_then(|v| v.as_str())
                        .unwrap_or(name);
                    let reason = item
                        .get("reason")
                        .and_then(|v| v.as_str())
                        .unwrap_or(category);
                    let conf = item
                        .get("confidence")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(default_conf);
                    let item_rel = item
                        .get("reliability")
                        .and_then(|v| v.as_str())
                        .unwrap_or(if conf >= 0.9 {
                            "High"
                        } else if conf < 0.6 {
                            "Low"
                        } else {
                            rel
                        });

                    add_blacklist_entry(
                        conn,
                        indicator,
                        ind_type,
                        source,
                        reason,
                        category,
                        item_rel,
                        conf,
                        Some(&feed_id),
                    )?;
                    loaded_count += 1;
                }
            }
        }
    } else {
        let mut rdr = csv::ReaderBuilder::new()
            .flexible(true)
            .from_reader(content.as_bytes());
        for rec in rdr.records() {
            let row = rec?;
            let indicator = row.get(0).unwrap_or("").trim();
            if indicator.is_empty() || indicator.starts_with('#') {
                continue;
            }
            let ind_type = row.get(1).unwrap_or("domain").trim();
            let category = row.get(2).unwrap_or("THREAT_FEED").trim();
            let reason = row.get(3).unwrap_or(category).trim();
            let source = row.get(4).filter(|s| !s.trim().is_empty()).unwrap_or(name).trim();
            add_blacklist_entry(
                conn,
                indicator,
                if ind_type.is_empty() { "domain" } else { ind_type },
                source,
                reason,
                category,
                rel,
                default_conf,
                Some(&feed_id),
            )?;
            loaded_count += 1;
        }
    }

    conn.execute(
        "INSERT INTO configured_threat_feeds (id, name, local_file_path, reliability, enabled, entry_count, last_loaded_at)
         VALUES (?1, ?2, ?3, ?4, 1, ?5, datetime('now'))",
        rusqlite::params![feed_id, name.trim(), local_file_path.trim(), rel, loaded_count as i64],
    )?;

    let feeds = list_threat_feeds(conn)?;
    feeds
        .into_iter()
        .find(|f| f.id == feed_id)
        .ok_or_else(|| KavalanError::Internal("Failed to load configured threat feed".into()))
}

pub fn toggle_threat_feed(conn: &Connection, feed_id: &str, enabled: bool) -> Result<()> {
    ensure_blacklist_columns(conn);
    let flag = if enabled { 1 } else { 0 };
    conn.execute(
        "UPDATE configured_threat_feeds SET enabled = ?2 WHERE id = ?1",
        rusqlite::params![feed_id, flag],
    )?;
    conn.execute(
        "UPDATE local_blacklist SET active = ?2 WHERE feed_id = ?1",
        rusqlite::params![feed_id, flag],
    )?;
    Ok(())
}

pub fn delete_threat_feed(conn: &Connection, feed_id: &str) -> Result<()> {
    ensure_blacklist_columns(conn);
    conn.execute(
        "DELETE FROM local_blacklist WHERE feed_id = ?1",
        rusqlite::params![feed_id],
    )?;
    conn.execute(
        "DELETE FROM configured_threat_feeds WHERE id = ?1",
        rusqlite::params![feed_id],
    )?;
    Ok(())
}
