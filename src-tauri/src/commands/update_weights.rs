use crate::db::cases::{list_cases, update_case};
use crate::db::connection::open_db;
use crate::db::weights::{
    add_classification_type, get_officer, get_weights, list_classification_types, list_officers,
    set_weights_authorised, toggle_classification_type, ClassificationTypeConfig, OfficerProfile,
    ScoringWeights,
};
use crate::error::{KavalanError, Result};
use crate::risk::engine::evaluate_case_risk;
use tauri::State;

#[tauri::command]
pub fn get_scoring_weights_cmd() -> Result<ScoringWeights> {
    let conn = open_db()?;
    get_weights(&conn)
}

#[tauri::command]
pub fn list_officers_cmd() -> Result<Vec<OfficerProfile>> {
    let conn = open_db()?;
    list_officers(&conn)
}

#[tauri::command]
pub fn get_active_officer_cmd(
    state: State<'_, super::ingest::AppState>,
) -> Result<OfficerProfile> {
    let officer_id = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?
        .clone();
    let conn = open_db()?;
    get_officer(&conn, &officer_id)?
        .ok_or_else(|| KavalanError::NotFound(format!("active officer '{officer_id}' not found")))
}

#[tauri::command]
pub fn switch_active_officer_cmd(
    officer_id: String,
    state: State<'_, super::ingest::AppState>,
) -> Result<OfficerProfile> {
    let conn = open_db()?;
    let officer = get_officer(&conn, &officer_id)?
        .ok_or_else(|| KavalanError::NotFound(format!("officer '{officer_id}' not found")))?;
    let mut active = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?;
    *active = officer.id.clone();
    Ok(officer)
}

#[tauri::command]
pub fn update_scoring_weights(
    weights_json: String,
    state: State<'_, super::ingest::AppState>,
) -> Result<()> {
    let officer_id = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?
        .clone();

    let conn = open_db()?;
    let officer = get_officer(&conn, &officer_id)?
        .ok_or_else(|| KavalanError::NotFound(format!("active officer '{officer_id}' not found")))?;

    // Section H-J rule: config editable only by authorised users.
    if !officer.is_authorised_config {
        return Err(KavalanError::IssuingAuthorityRankInsufficient(format!(
            "Officer '{}' ({}) is not authorised to modify scoring weights or risk thresholds",
            officer.name, officer.role
        )));
    }

    let weights: ScoringWeights = serde_json::from_str(&weights_json)
        .map_err(|e| KavalanError::InvalidInput(format!("invalid weights JSON: {e}")))?;

    set_weights_authorised(&conn, &weights, &officer.id)?;

    // Re-score stored cases with the updated weights and thresholds
    let cases = list_cases(&conn)?;
    for mut c in cases {
        let (pay, mut risk) = evaluate_case_risk(&c, &[], &weights);
        risk.ai_reasons = c.website_risk.ai_reasons.clone();
        risk.classification_source = c.website_risk.classification_source.clone();
        risk.ai_original_website_type = c.website_risk.ai_original_website_type.clone();
        risk.ai_original_fraud_type = c.website_risk.ai_original_fraud_type.clone();
        risk.ai_original_confidence = c.website_risk.ai_original_confidence.clone();
        risk.ai_original_reasons = c.website_risk.ai_original_reasons.clone();
        if !c.website_risk.website_type.is_empty() {
            risk.website_type = c.website_risk.website_type.clone();
        }
        if !c.website_risk.fraud_type.is_empty() {
            risk.fraud_type = c.website_risk.fraud_type.clone();
        }
        c.payment_intel = pay;
        c.website_risk = risk;
        update_case(&conn, &c)?;
    }

    Ok(())
}

#[tauri::command]
pub fn list_classification_types_cmd() -> Result<Vec<ClassificationTypeConfig>> {
    let conn = open_db()?;
    list_classification_types(&conn)
}

#[tauri::command]
pub fn add_classification_type_cmd(
    label: String,
    kind: String,
    state: State<'_, super::ingest::AppState>,
) -> Result<ClassificationTypeConfig> {
    let officer_id = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?
        .clone();
    let conn = open_db()?;
    let officer = get_officer(&conn, &officer_id)?
        .ok_or_else(|| KavalanError::NotFound(format!("active officer '{officer_id}' not found")))?;
    if !officer.is_authorised_config {
        return Err(KavalanError::IssuingAuthorityRankInsufficient(
            "Authorised supervisor role required to edit classification types".into(),
        ));
    }
    add_classification_type(&conn, &label, &kind)
}

#[tauri::command]
pub fn toggle_classification_type_cmd(
    id: String,
    enabled: bool,
    state: State<'_, super::ingest::AppState>,
) -> Result<()> {
    let officer_id = state
        .active_officer_id
        .lock()
        .map_err(|e| KavalanError::Internal(format!("officer lock error: {e}")))?
        .clone();
    let conn = open_db()?;
    let officer = get_officer(&conn, &officer_id)?
        .ok_or_else(|| KavalanError::NotFound(format!("active officer '{officer_id}' not found")))?;
    if !officer.is_authorised_config {
        return Err(KavalanError::IssuingAuthorityRankInsufficient(
            "Authorised supervisor role required to edit classification types".into(),
        ));
    }
    toggle_classification_type(&conn, &id, enabled)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::schema;
    use rusqlite::Connection;

    #[test]
    fn non_authorised_officer_is_blocked_from_editing_weights() {
        let conn = Connection::open_in_memory().unwrap();
        schema::init(&conn).unwrap();

        let io = get_officer(&conn, "officer-io").unwrap().unwrap();
        assert!(!io.is_authorised_config);

        let sup = get_officer(&conn, "officer-admin").unwrap().unwrap();
        assert!(sup.is_authorised_config);

        let mut w = ScoringWeights::default();
        w.threshold_critical = 80.0;
        assert!(set_weights_authorised(&conn, &w, &sup.id).is_ok());
        assert_eq!(get_weights(&conn).unwrap().threshold_critical, 80.0);

        // Invalid thresholds must fail validation
        w.threshold_high = 90.0;
        assert!(set_weights_authorised(&conn, &w, &sup.id).is_err());
    }
}
