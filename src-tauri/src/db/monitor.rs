use crate::contracts::case_record::CaseRecord;
use crate::error::Result;
use chrono::Utc;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MonitoringSnapshot {
    pub ip_addresses: Vec<String>,
    pub dns_records: Vec<String>,
    pub hosting: String,
    pub registrar: String,
    pub ssl_summary: String,
    pub content_hash: String,
    pub gateway: String,
    pub payment_ids: Vec<String>,
    pub related_domains: Vec<String>,
    pub blacklist_status: String,
    pub availability: String,
    pub http_status: Option<u16>,
}

impl MonitoringSnapshot {
    pub fn from_case(c: &CaseRecord) -> Self {
        let mut ips = c.domain_intel.resolved_ips.clone();
        ips.sort();

        let mut dns = Vec::new();
        for ns in &c.domain_intel.nameservers {
            dns.push(format!("NS:{ns}"));
        }
        for mx in &c.domain_intel.mx_records {
            dns.push(format!("MX:{mx}"));
        }
        for aaaa in &c.domain_intel.aaaa_records {
            dns.push(format!("AAAA:{aaaa}"));
        }
        for cn in &c.domain_intel.cname_records {
            dns.push(format!("CNAME:{cn}"));
        }
        dns.sort();

        let hosting = format!(
            "{}|{}",
            c.domain_intel.hosting_org.as_deref().unwrap_or(""),
            c.domain_intel.asn.as_deref().unwrap_or("")
        );
        let registrar = c.domain_intel.registrar.clone().unwrap_or_default();
        let ssl_summary = format!(
            "{}|{}",
            c.domain_intel.ssl_issuer.as_deref().unwrap_or(""),
            c.domain_intel.ssl_valid_to.as_deref().unwrap_or("")
        );
        let content_hash = format!(
            "{}|{}|{}",
            c.capture.screenshot_sha256.as_deref().unwrap_or(""),
            c.capture.page_title.as_deref().unwrap_or(""),
            c.capture
                .visible_text_excerpt
                .as_deref()
                .unwrap_or("")
                .chars()
                .take(180)
                .collect::<String>()
        );
        let gateway = c
            .payment_intel
            .gateway_domain
            .clone()
            .or_else(|| c.payment_intel.gateway.clone())
            .unwrap_or_default();
        let mut pay_ids = c.payment_intel.upi_ids.clone();
        pay_ids.extend(c.payment_intel.qr_payloads.clone());
        pay_ids.sort();
        pay_ids.dedup();

        let mut rel: Vec<String> = c.related_domains.iter().map(|r| r.domain.clone()).collect();
        rel.sort();
        rel.dedup();

        Self {
            ip_addresses: ips,
            dns_records: dns,
            hosting,
            registrar,
            ssl_summary,
            content_hash,
            gateway,
            payment_ids: pay_ids,
            related_domains: rel,
            blacklist_status: format!("{:?}", c.blacklist_status),
            availability: format!("{:?}", c.capture.status),
            http_status: c.capture.http_status,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonitoringChange {
    pub dimension: String,
    pub previous_value: String,
    pub new_value: String,
    pub severity: String,
}

/// Detects changes across all 11 Section P monitoring dimensions.
pub fn diff_monitoring_snapshots(
    prev: &MonitoringSnapshot,
    curr: &MonitoringSnapshot,
) -> Vec<MonitoringChange> {
    let mut changes = Vec::new();
    let mut push = |dim: &str, old: String, new: String, sev: &str| {
        if old != new {
            changes.push(MonitoringChange {
                dimension: dim.to_string(),
                previous_value: if old.is_empty() { "None".into() } else { old },
                new_value: if new.is_empty() { "None".into() } else { new },
                severity: sev.to_string(),
            });
        }
    };

    push(
        "IP",
        prev.ip_addresses.join(", "),
        curr.ip_addresses.join(", "),
        "High",
    );
    push(
        "DNS",
        prev.dns_records.join(", "),
        curr.dns_records.join(", "),
        "Medium",
    );
    push(
        "Hosting",
        prev.hosting.clone(),
        curr.hosting.clone(),
        "Medium",
    );
    push(
        "Registrar",
        prev.registrar.clone(),
        curr.registrar.clone(),
        "High",
    );
    push(
        "SSL",
        prev.ssl_summary.clone(),
        curr.ssl_summary.clone(),
        "Medium",
    );
    push(
        "Content",
        prev.content_hash.clone(),
        curr.content_hash.clone(),
        "High",
    );
    push(
        "Gateway",
        prev.gateway.clone(),
        curr.gateway.clone(),
        "Critical",
    );
    push(
        "Payment IDs",
        prev.payment_ids.join(", "),
        curr.payment_ids.join(", "),
        "Critical",
    );
    push(
        "Related Domains",
        prev.related_domains.join(", "),
        curr.related_domains.join(", "),
        "Medium",
    );
    push(
        "Blacklist Status",
        prev.blacklist_status.clone(),
        curr.blacklist_status.clone(),
        "High",
    );

    let old_avail = format!("{} (HTTP {:?})", prev.availability, prev.http_status);
    let new_avail = format!("{} (HTTP {:?})", curr.availability, curr.http_status);
    push("Availability", old_avail, new_avail, "High");

    changes
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonitoringApproval {
    pub id: String,
    pub case_id: String,
    pub url: String,
    pub domain: String,
    pub interval_minutes: u32,
    pub approved_by: String,
    pub approved_at: String,
    pub revoked_at: Option<String>,
    pub is_active: bool,
    pub last_checked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonitoringAlert {
    pub id: String,
    pub approval_id: String,
    pub case_id: String,
    pub domain: String,
    pub url: String,
    pub dimension: String,
    pub previous_value: String,
    pub new_value: String,
    pub severity: String,
    pub acknowledged: bool,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonitoringHistoryEntry {
    pub id: String,
    pub approval_id: String,
    pub case_id: String,
    pub domain: String,
    pub url: String,
    pub checked_at: String,
    pub availability: String,
    pub http_status: Option<u16>,
    pub changes_detected: usize,
    pub error_detail: Option<String>,
}

fn ensure_monitoring_tables(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS monitoring_approvals (
            id TEXT PRIMARY KEY,
            case_id TEXT NOT NULL UNIQUE,
            url TEXT NOT NULL,
            domain TEXT NOT NULL,
            interval_minutes INTEGER NOT NULL DEFAULT 60,
            approved_by TEXT NOT NULL,
            approved_at TEXT NOT NULL DEFAULT (datetime('now')),
            revoked_at TEXT,
            is_active INTEGER NOT NULL DEFAULT 1,
            last_checked_at TEXT,
            last_snapshot_json TEXT
        );
        CREATE TABLE IF NOT EXISTS monitoring_alerts (
            id TEXT PRIMARY KEY,
            approval_id TEXT NOT NULL,
            case_id TEXT NOT NULL,
            domain TEXT NOT NULL,
            url TEXT NOT NULL,
            dimension TEXT NOT NULL,
            previous_value TEXT NOT NULL,
            new_value TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'Medium',
            acknowledged INTEGER NOT NULL DEFAULT 0,
            checked_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS monitoring_history (
            id TEXT PRIMARY KEY,
            approval_id TEXT NOT NULL,
            case_id TEXT NOT NULL,
            domain TEXT NOT NULL,
            url TEXT NOT NULL,
            checked_at TEXT NOT NULL DEFAULT (datetime('now')),
            availability TEXT NOT NULL,
            http_status INTEGER,
            changes_detected INTEGER NOT NULL DEFAULT 0,
            snapshot_json TEXT NOT NULL,
            error_detail TEXT
        );
        "#,
    )?;
    Ok(())
}

pub fn upsert_monitoring_approval(
    conn: &Connection,
    case: &CaseRecord,
    interval_minutes: u32,
    approved_by: &str,
) -> Result<MonitoringApproval> {
    ensure_monitoring_tables(conn)?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let snap_json = serde_json::to_string(&MonitoringSnapshot::from_case(case))
        .map_err(crate::error::KavalanError::SerdeJson)?;
    let url = &case.raw_url;
    conn.execute(
        "INSERT INTO monitoring_approvals
            (id, case_id, url, domain, interval_minutes, approved_by, approved_at, revoked_at, is_active, last_snapshot_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, 1, ?8)
         ON CONFLICT(case_id) DO UPDATE SET
            url = excluded.url,
            domain = excluded.domain,
            interval_minutes = excluded.interval_minutes,
            approved_by = excluded.approved_by,
            approved_at = excluded.approved_at,
            revoked_at = NULL,
            is_active = 1,
            last_snapshot_json = COALESCE(monitoring_approvals.last_snapshot_json, excluded.last_snapshot_json)",
        rusqlite::params![id, case.id, url, case.domain, interval_minutes as i64, approved_by, now, snap_json],
    )?;
    conn.execute(
        "INSERT OR REPLACE INTO monitor_jobs VALUES(?,?,datetime('now','+'||?2||' minutes'))",
        (&case.id, interval_minutes),
    )?;
    list_monitoring_approvals(conn)?
        .into_iter()
        .find(|a| a.case_id == case.id)
        .ok_or_else(|| crate::error::KavalanError::Internal("approval missing after upsert".into()))
}

pub fn revoke_monitoring_for_cases(conn: &Connection, case_ids: &[String]) -> Result<usize> {
    ensure_monitoring_tables(conn)?;
    let now = Utc::now().to_rfc3339();
    let mut count = 0usize;
    for cid in case_ids {
        conn.execute("DELETE FROM monitor_jobs WHERE case_id=?", [cid])?;
        let changed = conn.execute(
            "UPDATE monitoring_approvals SET is_active = 0, revoked_at = ?1 WHERE case_id = ?2 AND is_active = 1",
            rusqlite::params![now, cid],
        )?;
        count += changed;
    }
    Ok(count)
}

pub fn list_monitoring_approvals(conn: &Connection) -> Result<Vec<MonitoringApproval>> {
    ensure_monitoring_tables(conn)?;
    let mut stmt = conn.prepare(
        "SELECT id, case_id, url, domain, interval_minutes, approved_by, approved_at, revoked_at, is_active, last_checked_at
         FROM monitoring_approvals ORDER BY approved_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(MonitoringApproval {
            id: row.get(0)?,
            case_id: row.get(1)?,
            url: row.get(2)?,
            domain: row.get(3)?,
            interval_minutes: row.get::<_, i64>(4)? as u32,
            approved_by: row.get(5)?,
            approved_at: row.get(6)?,
            revoked_at: row.get(7)?,
            is_active: row.get::<_, i64>(8)? != 0,
            last_checked_at: row.get(9)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn get_last_monitoring_snapshot(
    conn: &Connection,
    case_id: &str,
) -> Result<Option<MonitoringSnapshot>> {
    ensure_monitoring_tables(conn)?;
    let json_str: Option<String> = conn
        .query_row(
            "SELECT last_snapshot_json FROM monitoring_approvals WHERE case_id = ?1",
            [case_id],
            |row| row.get(0),
        )
        .ok()
        .flatten();
    match json_str {
        Some(s) if !s.trim().is_empty() => Ok(serde_json::from_str(&s).ok()),
        _ => Ok(None),
    }
}

pub fn save_monitoring_check_outcome(
    conn: &Connection,
    approval_id: &str,
    case_id: &str,
    domain: &str,
    url: &str,
    curr_snap: &MonitoringSnapshot,
    changes: &[MonitoringChange],
    error_detail: Option<&str>,
) -> Result<()> {
    ensure_monitoring_tables(conn)?;
    let now = Utc::now().to_rfc3339();
    let snap_json =
        serde_json::to_string(curr_snap).map_err(crate::error::KavalanError::SerdeJson)?;

    for ch in changes {
        let alert_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO monitoring_alerts
                (id, approval_id, case_id, domain, url, dimension, previous_value, new_value, severity, acknowledged, checked_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10)",
            rusqlite::params![
                alert_id,
                approval_id,
                case_id,
                domain,
                url,
                ch.dimension,
                ch.previous_value,
                ch.new_value,
                ch.severity,
                now
            ],
        )?;
    }

    let hist_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO monitoring_history
            (id, approval_id, case_id, domain, url, checked_at, availability, http_status, changes_detected, snapshot_json, error_detail)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        rusqlite::params![
            hist_id,
            approval_id,
            case_id,
            domain,
            url,
            now,
            curr_snap.availability,
            curr_snap.http_status.map(|v| v as i64),
            changes.len() as i64,
            snap_json,
            error_detail
        ],
    )?;

    conn.execute(
        "UPDATE monitoring_approvals SET last_checked_at = ?1, last_snapshot_json = ?2 WHERE id = ?3",
        rusqlite::params![now, snap_json, approval_id],
    )?;
    Ok(())
}

pub fn list_monitoring_alerts(
    conn: &Connection,
    case_id: Option<&str>,
    limit: i64,
) -> Result<Vec<MonitoringAlert>> {
    ensure_monitoring_tables(conn)?;
    let mut out = Vec::new();
    if let Some(cid) = case_id {
        let mut stmt = conn.prepare(
            "SELECT id, approval_id, case_id, domain, url, dimension, previous_value, new_value, severity, acknowledged, checked_at
             FROM monitoring_alerts WHERE case_id = ?1 ORDER BY checked_at DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(rusqlite::params![cid, limit], |row| {
            Ok(MonitoringAlert {
                id: row.get(0)?,
                approval_id: row.get(1)?,
                case_id: row.get(2)?,
                domain: row.get(3)?,
                url: row.get(4)?,
                dimension: row.get(5)?,
                previous_value: row.get(6)?,
                new_value: row.get(7)?,
                severity: row.get(8)?,
                acknowledged: row.get::<_, i64>(9)? != 0,
                checked_at: row.get(10)?,
            })
        })?;
        for r in rows {
            out.push(r?);
        }
    } else {
        let mut stmt = conn.prepare(
            "SELECT id, approval_id, case_id, domain, url, dimension, previous_value, new_value, severity, acknowledged, checked_at
             FROM monitoring_alerts ORDER BY checked_at DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map([limit], |row| {
            Ok(MonitoringAlert {
                id: row.get(0)?,
                approval_id: row.get(1)?,
                case_id: row.get(2)?,
                domain: row.get(3)?,
                url: row.get(4)?,
                dimension: row.get(5)?,
                previous_value: row.get(6)?,
                new_value: row.get(7)?,
                severity: row.get(8)?,
                acknowledged: row.get::<_, i64>(9)? != 0,
                checked_at: row.get(10)?,
            })
        })?;
        for r in rows {
            out.push(r?);
        }
    }
    Ok(out)
}

pub fn list_monitoring_history(
    conn: &Connection,
    case_id: Option<&str>,
    limit: i64,
) -> Result<Vec<MonitoringHistoryEntry>> {
    ensure_monitoring_tables(conn)?;
    let mut out = Vec::new();
    if let Some(cid) = case_id {
        let mut stmt = conn.prepare(
            "SELECT id, approval_id, case_id, domain, url, checked_at, availability, http_status, changes_detected, error_detail
             FROM monitoring_history WHERE case_id = ?1 ORDER BY checked_at DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(rusqlite::params![cid, limit], |row| {
            Ok(MonitoringHistoryEntry {
                id: row.get(0)?,
                approval_id: row.get(1)?,
                case_id: row.get(2)?,
                domain: row.get(3)?,
                url: row.get(4)?,
                checked_at: row.get(5)?,
                availability: row.get(6)?,
                http_status: row.get::<_, Option<i64>>(7)?.map(|v| v as u16),
                changes_detected: row.get::<_, i64>(8)? as usize,
                error_detail: row.get(9)?,
            })
        })?;
        for r in rows {
            out.push(r?);
        }
    } else {
        let mut stmt = conn.prepare(
            "SELECT id, approval_id, case_id, domain, url, checked_at, availability, http_status, changes_detected, error_detail
             FROM monitoring_history ORDER BY checked_at DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map([limit], |row| {
            Ok(MonitoringHistoryEntry {
                id: row.get(0)?,
                approval_id: row.get(1)?,
                case_id: row.get(2)?,
                domain: row.get(3)?,
                url: row.get(4)?,
                checked_at: row.get(5)?,
                availability: row.get(6)?,
                http_status: row.get::<_, Option<i64>>(7)?.map(|v| v as u16),
                changes_detected: row.get::<_, i64>(8)? as usize,
                error_detail: row.get(9)?,
            })
        })?;
        for r in rows {
            out.push(r?);
        }
    }
    Ok(out)
}
