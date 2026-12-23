use crate::commands::export_report::app_exports_dir;
use crate::commands::ingest::{AppState, enrich_and_capture_case};
use crate::contracts::case_record::IntelStatus;
use crate::db::cases::{audit_log, get_case, list_cases, update_case};
use crate::db::connection::open_db;
use crate::db::monitor::{
    MonitoringAlert, MonitoringApproval, MonitoringHistoryEntry, MonitoringSnapshot,
    diff_monitoring_snapshots, get_last_monitoring_snapshot, list_monitoring_alerts,
    list_monitoring_approvals, list_monitoring_history, revoke_monitoring_for_cases,
    save_monitoring_check_outcome, upsert_monitoring_approval,
};
use crate::intel::url_guard::validate_public_url;
fn allow_private_from_env() -> bool {
    false
}
use crate::error::{KavalanError, Result};
use tauri::State;

#[derive(Debug, Clone, serde::Serialize)]
pub struct MonitoringRunSummary {
    pub checked_count: usize,
    pub alert_count: usize,
    pub alerts: Vec<MonitoringAlert>,
}

#[tauri::command(rename_all = "snake_case")]
pub fn list_monitoring_targets_cmd() -> Result<Vec<MonitoringApproval>> {
    let conn = open_db()?;
    list_monitoring_approvals(&conn)
}

#[tauri::command(rename_all = "snake_case")]
pub fn approve_monitoring_batch_cmd(
    case_ids: Vec<String>,
    interval_minutes: Option<u32>,
    state: State<'_, AppState>,
) -> Result<Vec<MonitoringApproval>> {
    if case_ids.is_empty() {
        return Err(KavalanError::InvalidInput(
            "Select at least one URL/case to approve for scheduled monitoring".into(),
        ));
    }
    let interval = interval_minutes.unwrap_or(60).clamp(5, 10080);
    let mut db = open_db()?;
    let conn = db.transaction()?;
    let actor = state
        .active_officer_id
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "officer-io".into());

    let mut approved_urls = Vec::new();
    for cid in &case_ids {
        let Some(mut c) = get_case(&conn, cid)? else {
            continue;
        };
        let parsed = crate::intel::url_guard::parse_http_url(&c.raw_url)?;
        if crate::intel::url_guard::is_blocked_hostname(&parsed.host) {
            return Err(KavalanError::InvalidInput("Local target refused".into()));
        }
        let ap = upsert_monitoring_approval(&conn, &c, interval, &actor)?;
        approved_urls.push(ap.url);
        c.intel_status = IntelStatus::UnderMonitoring;
        update_case(&conn, &c)?;
    }

    audit_log(
        &conn,
        None,
        "approve_monitoring_batch",
        &serde_json::json!({
            "actor": actor,
            "interval_minutes": interval,
            "urls": approved_urls,
        })
        .to_string(),
    )?;
    conn.commit()?;
    list_monitoring_approvals(&db)
}

#[tauri::command(rename_all = "snake_case")]
pub fn revoke_monitoring_batch_cmd(
    case_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Vec<MonitoringApproval>> {
    if case_ids.is_empty() {
        return Err(KavalanError::InvalidInput(
            "Select at least one monitored URL to revoke".into(),
        ));
    }
    let mut db = open_db()?;
    let conn = db.transaction()?;
    let actor = state
        .active_officer_id
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "officer-io".into());
    let revoked = revoke_monitoring_for_cases(&conn, &case_ids)?;
    for cid in &case_ids {
        if let Some(mut c) = get_case(&conn, cid)? {
            if c.intel_status == IntelStatus::UnderMonitoring {
                c.intel_status = IntelStatus::PreviouslyReported;
                update_case(&conn, &c)?;
            }
        }
    }
    audit_log(
        &conn,
        None,
        "revoke_monitoring_batch",
        &serde_json::json!({
            "actor": actor,
            "revoked_count": revoked,
            "case_ids": case_ids,
        })
        .to_string(),
    )?;
    conn.commit()?;
    list_monitoring_approvals(&db)
}

pub(crate) fn run_monitoring_for_approved(
    sidecar: &crate::intel::sidecar_client::SidecarClient,
    ollama: &crate::ollama::client::OllamaClient,
    only_case_ids: Option<&[String]>,
    actor_id: &str,
) -> Result<MonitoringRunSummary> {
    let allow_private = allow_private_from_env();
    let mut conn = open_db()?;
    let targets: Vec<MonitoringApproval> = list_monitoring_approvals(&conn)?
        .into_iter()
        .filter(|a| a.is_active)
        .filter(|a| match only_case_ids {
            Some(ids) => ids.iter().any(|x| x == &a.case_id),
            None => true,
        })
        .collect();

    if targets.is_empty() {
        return Err(KavalanError::InvalidInput(
            "No active approved monitoring URLs found (monitoring approval is separate and revocable)".into(),
        ));
    }

    let mut total_alerts = Vec::new();
    let mut checked_count = 0usize;

    for target in targets {
        if validate_public_url(&target.url, allow_private).is_err() {
            continue;
        }
        let Some(mut case) = get_case(&conn, &target.case_id)? else {
            continue;
        };

        let prev_snap = get_last_monitoring_snapshot(&conn, &target.case_id)?
            .unwrap_or_else(|| MonitoringSnapshot::from_case(&case));

        // Passive check only: DNS/WHOIS/TLS/Blacklist/Sidecar capture — never auto-closes or sends notice (H7).
        enrich_and_capture_case(
            &conn,
            sidecar,
            ollama,
            &mut case,
            &target.url,
            actor_id,
            allow_private,
            false,
        )?;
        super::investigation::apply_feed(&conn, &mut case)?;
        let curr_snap = MonitoringSnapshot::from_case(&case);
        let changes = diff_monitoring_snapshots(&prev_snap, &curr_snap);
        let err_detail = case.capture.error_detail.clone();

        let tx = conn.transaction()?;
        save_monitoring_check_outcome(
            &tx,
            &target.id,
            &target.case_id,
            &target.domain,
            &target.url,
            &curr_snap,
            &changes,
            err_detail.as_deref(),
        )?;
        super::investigation::snapshot(&tx, &case)?;
        tx.execute(
            "UPDATE monitor_jobs SET due=datetime('now','+'||minutes||' minutes') WHERE case_id=?",
            [&case.id],
        )?;
        tx.commit()?;
        checked_count += 1;

        if !changes.is_empty() {
            let alerts =
                list_monitoring_alerts(&conn, Some(&target.case_id), changes.len() as i64)?;
            total_alerts.extend(alerts);
        }
    }

    let _ = audit_log(
        &conn,
        None,
        "monitoring_check_run",
        &serde_json::json!({
            "actor": actor_id,
            "checked_count": checked_count,
            "alerts_raised": total_alerts.len(),
            "advisory_only": true,
        })
        .to_string(),
    );

    Ok(MonitoringRunSummary {
        checked_count,
        alert_count: total_alerts.len(),
        alerts: total_alerts,
    })
}

#[tauri::command(rename_all = "snake_case")]
pub fn run_monitoring_check_cmd(
    case_ids: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<MonitoringRunSummary> {
    let actor = state
        .active_officer_id
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "officer-io".into());
    if state.offline_mode.load(std::sync::atomic::Ordering::SeqCst) {
        return Err(crate::error::KavalanError::InvalidInput(
            "Monitoring paused while offline".into(),
        ));
    }
    let summary =
        run_monitoring_for_approved(&state.sidecar, &state.ollama, case_ids.as_deref(), &actor)?;
    let _ = list_cases;
    Ok(summary)
}

#[tauri::command(rename_all = "snake_case")]
pub fn list_monitoring_alerts_cmd(
    case_id: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<MonitoringAlert>> {
    let conn = open_db()?;
    list_monitoring_alerts(&conn, case_id.as_deref(), limit.unwrap_or(50).clamp(1, 500))
}

#[tauri::command(rename_all = "snake_case")]
pub fn list_monitoring_history_cmd(
    case_id: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<MonitoringHistoryEntry>> {
    let conn = open_db()?;
    list_monitoring_history(&conn, case_id.as_deref(), limit.unwrap_or(50).clamp(1, 500))
}

#[tauri::command(rename_all = "snake_case")]
pub fn export_monitoring_report_cmd(format: String, state: State<'_, AppState>) -> Result<String> {
    let conn = open_db()?;
    let alerts = list_monitoring_alerts(&conn, None, 500)?;
    let history = list_monitoring_history(&conn, None, 500)?;
    let exports_dir = app_exports_dir()?;
    let filename = format!("monitoring_report.{format}");
    let file_path = exports_dir.join(&filename);
    let path_str = file_path.to_string_lossy().to_string();

    let headers = [
        "Record Type",
        "Checked At",
        "Case ID",
        "Domain",
        "URL",
        "Dimension / Availability",
        "Previous Value / HTTP Status",
        "New Value / Changes Count",
        "Severity / Error",
    ];

    let mut rows: Vec<Vec<serde_json::Value>> = Vec::new();
    for a in &alerts {
        rows.push(vec![
            serde_json::json!("ALERT"),
            serde_json::json!(a.checked_at),
            serde_json::json!(a.case_id),
            serde_json::json!(a.domain),
            serde_json::json!(a.url),
            serde_json::json!(a.dimension),
            serde_json::json!(a.previous_value),
            serde_json::json!(a.new_value),
            serde_json::json!(a.severity),
        ]);
    }
    for h in &history {
        rows.push(vec![
            serde_json::json!("CHECK"),
            serde_json::json!(h.checked_at),
            serde_json::json!(h.case_id),
            serde_json::json!(h.domain),
            serde_json::json!(h.url),
            serde_json::json!(h.availability),
            serde_json::json!(
                h.http_status
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| "N/A".into())
            ),
            serde_json::json!(h.changes_detected),
            serde_json::json!(h.error_detail.clone().unwrap_or_else(|| "OK".into())),
        ]);
    }

    match format.as_str() {
        "csv" => {
            let mut w =
                csv::Writer::from_path(&file_path).map_err(|e| KavalanError::Io(e.into()))?;
            w.write_record(headers)?;
            for r in &rows {
                let s: Vec<String> = r
                    .iter()
                    .map(|v| match v {
                        serde_json::Value::String(s) => s.clone(),
                        other => other.to_string(),
                    })
                    .collect();
                w.write_record(&s)?;
            }
            w.flush()?;
        }
        "xlsx" => {
            state
                .sidecar
                .export_xlsx(&path_str, "MonitoringResults", &headers, &rows)?;
        }
        _ => {
            return Err(KavalanError::InvalidInput(format!(
                "unsupported monitoring export format: {format}"
            )));
        }
    }
    Ok(path_str)
}
