use crate::error::Result;
use chrono::Utc;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoticeTemplate {
    pub id: String,
    pub category: String,
    pub template_name: String,
    pub template_body: String,
    pub is_approved: bool,
    pub approved_by: Option<String>,
    pub approved_at: Option<String>,
    pub updated_at: String,
}

fn ensure_templates_table(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS notice_templates (
            id TEXT PRIMARY KEY,
            category TEXT NOT NULL UNIQUE,
            template_name TEXT NOT NULL,
            template_body TEXT NOT NULL,
            is_approved INTEGER NOT NULL DEFAULT 0,
            approved_by TEXT,
            approved_at TEXT,
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        "#,
    )?;
    Ok(())
}

pub fn list_notice_templates(conn: &Connection) -> Result<Vec<NoticeTemplate>> {
    ensure_templates_table(conn)?;
    let mut stmt = conn.prepare(
        "SELECT id, category, template_name, template_body, is_approved, approved_by, approved_at, updated_at
         FROM notice_templates ORDER BY category ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(NoticeTemplate {
            id: row.get(0)?,
            category: row.get(1)?,
            template_name: row.get(2)?,
            template_body: row.get(3)?,
            is_approved: row.get::<_, i64>(4)? != 0,
            approved_by: row.get(5)?,
            approved_at: row.get(6)?,
            updated_at: row.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn get_notice_template_for_category(
    conn: &Connection,
    category: &str,
) -> Result<Option<NoticeTemplate>> {
    ensure_templates_table(conn)?;
    let mut stmt = conn.prepare(
        "SELECT id, category, template_name, template_body, is_approved, approved_by, approved_at, updated_at
         FROM notice_templates WHERE lower(category) = lower(?1) LIMIT 1",
    )?;
    let mut rows = stmt.query([category.trim()])?;
    if let Some(row) = rows.next()? {
        return Ok(Some(NoticeTemplate {
            id: row.get(0)?,
            category: row.get(1)?,
            template_name: row.get(2)?,
            template_body: row.get(3)?,
            is_approved: row.get::<_, i64>(4)? != 0,
            approved_by: row.get(5)?,
            approved_at: row.get(6)?,
            updated_at: row.get(7)?,
        }));
    }
    Ok(None)
}

pub fn upsert_notice_template(
    conn: &Connection,
    category: &str,
    template_name: &str,
    template_body: &str,
) -> Result<NoticeTemplate> {
    ensure_templates_table(conn)?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO notice_templates (id, category, template_name, template_body, is_approved, approved_by, approved_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 0, NULL, NULL, ?5)
         ON CONFLICT(category) DO UPDATE SET
            template_name = excluded.template_name,
            template_body = excluded.template_body,
            is_approved = 0,
            approved_by = NULL,
            approved_at = NULL,
            updated_at = excluded.updated_at",
        rusqlite::params![id, category.trim(), template_name.trim(), template_body, now],
    )?;
    Ok(get_notice_template_for_category(conn, category)?.expect("upserted template"))
}

pub fn approve_notice_template(
    conn: &Connection,
    category: &str,
    approved: bool,
    officer_desc: &str,
) -> Result<Option<NoticeTemplate>> {
    ensure_templates_table(conn)?;
    let now = Utc::now().to_rfc3339();
    if approved {
        conn.execute(
            "UPDATE notice_templates SET is_approved = 1, approved_by = ?1, approved_at = ?2, updated_at = ?2
             WHERE lower(category) = lower(?3)",
            rusqlite::params![officer_desc, now, category.trim()],
        )?;
    } else {
        conn.execute(
            "UPDATE notice_templates SET is_approved = 0, approved_by = NULL, approved_at = NULL, updated_at = ?1
             WHERE lower(category) = lower(?2)",
            rusqlite::params![now, category.trim()],
        )?;
    }
    get_notice_template_for_category(conn, category)
}
