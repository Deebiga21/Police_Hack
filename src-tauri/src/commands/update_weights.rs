use crate::db::cases::audit_log;
use crate::db::connection::open_db;
use crate::db::weights::{ScoringWeights, set_weights};
use crate::error::{KavalanError, Result};
use rusqlite::Connection;

fn save_weights(conn: &mut Connection, json: &str) -> Result<()> {
    let weights: ScoringWeights = serde_json::from_str(json)
        .map_err(|e| KavalanError::InvalidInput(format!("invalid weights JSON: {e}")))?;
    let values = serde_json::to_value(&weights)?;
    if values.as_object().is_none_or(|map| {
        map.values()
            .any(|v| !v.as_f64().is_some_and(|n| (0.0..=100.0).contains(&n)))
    }) {
        return Err(KavalanError::InvalidInput(
            "Weights must be between 0 and 100".into(),
        ));
    }
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let payload: serde_json::Value = serde_json::from_str(json)?;
    if let Some(raw) = payload.get("thresholds") {
        let [m, h, c]: [u8; 3] = serde_json::from_value(raw.clone())?;
        if !(m > 0 && m < h && h < c && c <= 100) {
            return Err(KavalanError::InvalidInput(
                "Thresholds must increase from 1 to 100".into(),
            ));
        }
        tx.execute(
            "INSERT OR REPLACE INTO risk_limits VALUES(1,?,?,?)",
            (m, h, c),
        )?;
    }
    set_weights(&tx, &weights)?;
    audit_log(&tx, None, "update_scoring_weights", &payload.to_string())?;
    tx.commit()?;
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub fn update_scoring_weights(weights_json: String) -> Result<()> {
    save_weights(&mut open_db()?, &weights_json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn weights_are_validated_and_audited() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::schema::init(&conn).unwrap();
        let mut w = ScoringWeights {
            weight_suspicious_indicator: 31.0,
            ..Default::default()
        };
        save_weights(&mut conn, &serde_json::to_string(&w).unwrap()).unwrap();
        w.weight_suspicious_indicator = -1.0;
        assert!(save_weights(&mut conn, &serde_json::to_string(&w).unwrap()).is_err());
        assert_eq!(
            crate::db::weights::configured_weights(&conn)
                .unwrap()
                .unwrap()
                .weight_suspicious_indicator,
            31.0
        );
        assert_eq!(
            conn.query_row("SELECT count(*) FROM audit_log", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
    }
}
