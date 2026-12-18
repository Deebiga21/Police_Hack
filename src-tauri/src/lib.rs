mod commands;
mod contracts;
mod db;
mod error;
mod ingest;
mod intel;
mod ollama;
mod risk;

use commands::ingest::AppState;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Kavalan Rust backend!", name)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState {
            ollama: ollama::client::OllamaClient::default(),
            sidecar: intel::sidecar_client::SidecarClient::default(),
            notepad_gate: std::sync::Mutex::new(commands::ask_notepad::NotepadGateState::default()),
            batch_gate: std::sync::Mutex::new(commands::ingest::BatchGateState::default()),
            active_officer_id: std::sync::Mutex::new("officer-io".to_string()),
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::ingest::ingest_ncrp_file,
            commands::ingest::get_pending_batch_urls,
            commands::ingest::resolve_batch_inspection,
            commands::ingest::read_evidence_screenshot,
            commands::ingest::read_qr_evidence_image,
            commands::ingest::list_evidence_files_cmd,
            commands::ingest::verify_evidence_integrity_cmd,
            commands::ingest::list_historical_sources_cmd,
            commands::ingest::save_historical_source_cmd,
            commands::ingest::toggle_historical_source_cmd,
            commands::ingest::delete_historical_source_cmd,
            commands::ingest::list_threat_feeds_cmd,
            commands::ingest::add_and_load_threat_feed_cmd,
            commands::ingest::toggle_threat_feed_cmd,
            commands::ingest::delete_threat_feed_cmd,
            commands::ingest::recheck_case_blacklist_cmd,
            commands::ingest::classify_case_cmd,
            commands::list_cases::list_cases_cmd,
            commands::get_case::get_case_detail,
            commands::verify_case::verify_case,
            commands::verify_case::list_audit_cmd,
            commands::update_weights::update_scoring_weights,
            commands::update_weights::get_scoring_weights_cmd,
            commands::update_weights::list_officers_cmd,
            commands::update_weights::get_active_officer_cmd,
            commands::update_weights::switch_active_officer_cmd,
            commands::update_weights::list_classification_types_cmd,
            commands::update_weights::add_classification_type_cmd,
            commands::update_weights::toggle_classification_type_cmd,
            commands::generate_notice::generate_notice,
            commands::generate_notice::list_notice_templates_cmd,
            commands::generate_notice::save_notice_template_cmd,
            commands::generate_notice::approve_notice_template_cmd,
            commands::export_report::export_cases_report,
            commands::monitor::list_monitoring_targets_cmd,
            commands::monitor::approve_monitoring_batch_cmd,
            commands::monitor::revoke_monitoring_batch_cmd,
            commands::monitor::run_monitoring_check_cmd,
            commands::monitor::list_monitoring_alerts_cmd,
            commands::monitor::list_monitoring_history_cmd,
            commands::monitor::export_monitoring_report_cmd,
            commands::ask_notepad::ask_notepad_agent,
            commands::ask_notepad::get_notepad_online,
            commands::ask_notepad::set_notepad_online,
            commands::ask_notepad::resolve_url_inspection,
        ])
        .setup(|app| {
            use tauri::Emitter;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(60));
                    if let Ok(conn) = db::connection::open_db() {
                        if let Ok(targets) = db::monitor::list_monitoring_approvals(&conn) {
                            let now = chrono::Utc::now();
                            let due_ids: Vec<String> = targets
                                .into_iter()
                                .filter(|a| a.is_active)
                                .filter(|a| match &a.last_checked_at {
                                    None => true,
                                    Some(ts) => chrono::DateTime::parse_from_rfc3339(ts)
                                        .map(|dt| (now - dt.with_timezone(&chrono::Utc)).num_minutes() >= a.interval_minutes as i64)
                                        .unwrap_or(true),
                                })
                                .map(|a| a.case_id)
                                .collect();
                            if !due_ids.is_empty() {
                                let sidecar = intel::sidecar_client::SidecarClient::default();
                                let ollama = ollama::client::OllamaClient::default();
                                if let Ok(summary) = commands::monitor::run_monitoring_for_approved(
                                    &sidecar,
                                    &ollama,
                                    Some(&due_ids),
                                    "scheduler-bg",
                                ) {
                                    if summary.alert_count > 0 {
                                        let _ = handle.emit("kavalan://monitor-alert", &summary);
                                    }
                                }
                            }
                        }
                    }
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Kavalan application");
}
