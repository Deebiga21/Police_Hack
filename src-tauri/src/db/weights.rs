use crate::error::{KavalanError, Result};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScoringWeights {
    pub weight_payment_gateway: f64,
    pub weight_anonymous_indicator: f64,
    pub weight_suspicious_indicator: f64,
    pub weight_illegal_gateway: f64,
    pub weight_domain_age: f64,
    pub weight_blacklist_match: f64,
    pub weight_lookalike: f64,
    pub weight_content_red_flags: f64,
    #[serde(default = "default_thresh_medium")]
    pub threshold_medium: f64,
    #[serde(default = "default_thresh_high")]
    pub threshold_high: f64,
    #[serde(default = "default_thresh_critical")]
    pub threshold_critical: f64,
}

fn default_thresh_medium() -> f64 {
    25.0
}
fn default_thresh_high() -> f64 {
    50.0
}
fn default_thresh_critical() -> f64 {
    75.0
}

impl Default for ScoringWeights {
    fn default() -> Self {
        Self {
            weight_payment_gateway: 25.0,
            weight_anonymous_indicator: 15.0,
            weight_suspicious_indicator: 20.0,
            weight_illegal_gateway: 20.0,
            weight_domain_age: 10.0,
            weight_blacklist_match: 10.0,
            weight_lookalike: 15.0,
            weight_content_red_flags: 20.0,
            threshold_medium: 25.0,
            threshold_high: 50.0,
            threshold_critical: 75.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OfficerProfile {
    pub id: String,
    pub name: String,
    pub rank: String,
    pub role: String,
    pub is_authorised_config: bool,
    pub is_issuing_authority: bool,
}

fn ensure_scoring_columns(conn: &Connection) {
    let alters = [
        "ALTER TABLE scoring_weights ADD COLUMN threshold_medium REAL NOT NULL DEFAULT 25.0",
        "ALTER TABLE scoring_weights ADD COLUMN threshold_high REAL NOT NULL DEFAULT 50.0",
        "ALTER TABLE scoring_weights ADD COLUMN threshold_critical REAL NOT NULL DEFAULT 75.0",
        "ALTER TABLE scoring_weights ADD COLUMN updated_by TEXT",
    ];
    for sql in alters {
        let _ = conn.execute(sql, []);
    }
}

pub fn get_weights(conn: &Connection) -> Result<ScoringWeights> {
    ensure_scoring_columns(conn);
    let mut stmt = conn.prepare(
        "SELECT weight_payment_gateway, weight_anonymous_indicator, weight_suspicious_indicator,
            weight_illegal_gateway, weight_domain_age, weight_blacklist_match,
            weight_lookalike, weight_content_red_flags,
            threshold_medium, threshold_high, threshold_critical
         FROM scoring_weights WHERE id = 1",
    )?;
    let row = stmt.query_row([], |row| {
        Ok(ScoringWeights {
            weight_payment_gateway: row.get(0)?,
            weight_anonymous_indicator: row.get(1)?,
            weight_suspicious_indicator: row.get(2)?,
            weight_illegal_gateway: row.get(3)?,
            weight_domain_age: row.get(4)?,
            weight_blacklist_match: row.get(5)?,
            weight_lookalike: row.get(6)?,
            weight_content_red_flags: row.get(7)?,
            threshold_medium: row.get(8)?,
            threshold_high: row.get(9)?,
            threshold_critical: row.get(10)?,
        })
    });
    match row {
        Ok(w) => Ok(w),
        Err(rusqlite::Error::QueryReturnedNoRows) => {
            let default = ScoringWeights::default();
            set_weights_authorised(conn, &default, "system_default")?;
            Ok(default)
        }
        Err(e) => Err(e.into()),
    }
}

pub fn set_weights(conn: &Connection, weights: &ScoringWeights) -> Result<()> {
    set_weights_authorised(conn, weights, "system")
}

pub fn validate_weights(weights: &ScoringWeights) -> Result<()> {
    let vals = [
        weights.weight_payment_gateway,
        weights.weight_anonymous_indicator,
        weights.weight_suspicious_indicator,
        weights.weight_illegal_gateway,
        weights.weight_domain_age,
        weights.weight_blacklist_match,
        weights.weight_lookalike,
        weights.weight_content_red_flags,
    ];
    if vals.iter().any(|v| !v.is_finite() || *v < 0.0 || *v > 100.0) {
        return Err(KavalanError::InvalidInput(
            "Weights must be between 0 and 100".into(),
        ));
    }
    if !(0.0 < weights.threshold_medium
        && weights.threshold_medium < weights.threshold_high
        && weights.threshold_high < weights.threshold_critical
        && weights.threshold_critical <= 100.0)
    {
        return Err(KavalanError::InvalidInput(
            "Thresholds must satisfy 0 < Medium < High < Critical <= 100".into(),
        ));
    }
    Ok(())
}

pub fn set_weights_authorised(
    conn: &Connection,
    weights: &ScoringWeights,
    updated_by: &str,
) -> Result<()> {
    ensure_scoring_columns(conn);
    validate_weights(weights)?;
    conn.execute(
        r#"
        INSERT INTO scoring_weights (id, weight_payment_gateway, weight_anonymous_indicator,
            weight_suspicious_indicator, weight_illegal_gateway, weight_domain_age,
            weight_blacklist_match, weight_lookalike, weight_content_red_flags,
            threshold_medium, threshold_high, threshold_critical, updated_by, updated_at)
        VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, datetime('now'))
        ON CONFLICT(id) DO UPDATE SET
            weight_payment_gateway = excluded.weight_payment_gateway,
            weight_anonymous_indicator = excluded.weight_anonymous_indicator,
            weight_suspicious_indicator = excluded.weight_suspicious_indicator,
            weight_illegal_gateway = excluded.weight_illegal_gateway,
            weight_domain_age = excluded.weight_domain_age,
            weight_blacklist_match = excluded.weight_blacklist_match,
            weight_lookalike = excluded.weight_lookalike,
            weight_content_red_flags = excluded.weight_content_red_flags,
            threshold_medium = excluded.threshold_medium,
            threshold_high = excluded.threshold_high,
            threshold_critical = excluded.threshold_critical,
            updated_by = excluded.updated_by,
            updated_at = datetime('now')
        "#,
        rusqlite::params![
            weights.weight_payment_gateway,
            weights.weight_anonymous_indicator,
            weights.weight_suspicious_indicator,
            weights.weight_illegal_gateway,
            weights.weight_domain_age,
            weights.weight_blacklist_match,
            weights.weight_lookalike,
            weights.weight_content_red_flags,
            weights.threshold_medium,
            weights.threshold_high,
            weights.threshold_critical,
            updated_by,
        ],
    )?;
    Ok(())
}

pub fn list_officers(conn: &Connection) -> Result<Vec<OfficerProfile>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, rank, role, is_authorised_config, is_issuing_authority
         FROM officers WHERE active = 1 ORDER BY is_authorised_config ASC, name ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(OfficerProfile {
            id: row.get(0)?,
            name: row.get(1)?,
            rank: row.get(2)?,
            role: row.get(3)?,
            is_authorised_config: row.get::<_, i64>(4)? != 0,
            is_issuing_authority: row.get::<_, i64>(5)? != 0,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn get_officer(conn: &Connection, officer_id: &str) -> Result<Option<OfficerProfile>> {
    let list = list_officers(conn)?;
    Ok(list.into_iter().find(|o| o.id == officer_id))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClassificationTypeConfig {
    pub id: String,
    pub label: String,
    pub kind: String,
    pub enabled: bool,
    pub is_builtin: bool,
}

pub fn list_classification_types(conn: &Connection) -> Result<Vec<ClassificationTypeConfig>> {
    let mut stmt = conn.prepare(
        "SELECT id, label, kind, enabled, is_builtin FROM classification_types ORDER BY is_builtin DESC, label ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(ClassificationTypeConfig {
            id: row.get(0)?,
            label: row.get(1)?,
            kind: row.get(2)?,
            enabled: row.get::<_, i64>(3)? != 0,
            is_builtin: row.get::<_, i64>(4)? != 0,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn add_classification_type(
    conn: &Connection,
    label: &str,
    kind: &str,
) -> Result<ClassificationTypeConfig> {
    let clean = label.trim();
    if clean.is_empty() {
        return Err(KavalanError::InvalidInput("Classification label cannot be empty".into()));
    }
    let clean_kind = match kind.trim() {
        "website_type" | "fraud_type" | "both" => kind.trim(),
        _ => "both",
    };
    let id = format!("type-custom-{}", uuid::Uuid::new_v4());
    conn.execute(
        "INSERT INTO classification_types (id, label, kind, enabled, is_builtin) VALUES (?1, ?2, ?3, 1, 0)",
        rusqlite::params![id, clean, clean_kind],
    )?;
    Ok(ClassificationTypeConfig {
        id,
        label: clean.to_string(),
        kind: clean_kind.to_string(),
        enabled: true,
        is_builtin: false,
    })
}

pub fn toggle_classification_type(conn: &Connection, id: &str, enabled: bool) -> Result<()> {
    conn.execute(
        "UPDATE classification_types SET enabled = ?2 WHERE id = ?1",
        rusqlite::params![id, if enabled { 1 } else { 0 }],
    )?;
    Ok(())
}
