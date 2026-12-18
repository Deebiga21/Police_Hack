use crate::db::connection::open_db;
use crate::db::weights::{set_weights, ScoringWeights};
use crate::error::Result;
use serde_json;

#[tauri::command(rename_all = "snake_case")]
pub fn update_scoring_weights(weights_json: String) -> Result<()> {
    let conn = open_db()?;
    let weights: ScoringWeights = serde_json::from_str(&weights_json)
        .map_err(|e| crate::error::KavalanError::InvalidInput(format!("invalid weights JSON: {e}")))?;
    set_weights(&conn, &weights)
}
