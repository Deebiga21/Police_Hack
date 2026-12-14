use crate::error::Result;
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
        }
    }
}

pub fn get_weights(conn: &Connection) -> Result<ScoringWeights> {
    let mut stmt = conn.prepare(
        "SELECT weight_payment_gateway, weight_anonymous_indicator, weight_suspicious_indicator,
            weight_illegal_gateway, weight_domain_age, weight_blacklist_match,
            weight_lookalike, weight_content_red_flags FROM scoring_weights WHERE id = 1"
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
        })
    });
    match row {
        Ok(w) => Ok(w),
        Err(rusqlite::Error::QueryReturnedNoRows) => {
            let default = ScoringWeights::default();
            set_weights(conn, &default)?;
            Ok(default)
        }
        Err(e) => Err(e.into()),
    }
}

pub fn set_weights(conn: &Connection, weights: &ScoringWeights) -> Result<()> {
    conn.execute(
        r#"
        INSERT INTO scoring_weights (id, weight_payment_gateway, weight_anonymous_indicator,
            weight_suspicious_indicator, weight_illegal_gateway, weight_domain_age,
            weight_blacklist_match, weight_lookalike, weight_content_red_flags, updated_at)
        VALUES (1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now'))
        ON CONFLICT(id) DO UPDATE SET
            weight_payment_gateway = excluded.weight_payment_gateway,
            weight_anonymous_indicator = excluded.weight_anonymous_indicator,
            weight_suspicious_indicator = excluded.weight_suspicious_indicator,
            weight_illegal_gateway = excluded.weight_illegal_gateway,
            weight_domain_age = excluded.weight_domain_age,
            weight_blacklist_match = excluded.weight_blacklist_match,
            weight_lookalike = excluded.weight_lookalike,
            weight_content_red_flags = excluded.weight_content_red_flags,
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
        ],
    )?;
    Ok(())
}
