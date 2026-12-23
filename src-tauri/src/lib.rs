mod commands;
mod contracts;
mod db;
mod error;
mod ingest;
mod intel;
mod ollama;
mod risk;
mod supervisor;

use commands::ingest::AppState;
use tauri::Manager;

#[tauri::command]
fn greet(name: &str) -> String {
    format!(
        "Hello, {}! You've been greeted from Kavalan Rust backend!",
        name
    )
}

pub fn run() {
    let _ = supervisor::ensure_sidecar_token();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(supervisor::ManagedProcesses::default())
        .manage(AppState {
            ollama: ollama::client::OllamaClient::default(),
            sidecar: intel::sidecar_client::SidecarClient::default(),
            notepad_gate: std::sync::Mutex::new(commands::ask_notepad::NotepadGateState::default()),
            batch_gate: std::sync::Mutex::new(commands::ingest::BatchGateState::default()),
            active_officer_id: std::sync::Mutex::new("officer-io".to_string()),
            offline_mode: std::sync::atomic::AtomicBool::new(true),
        })
        .setup(|app| {
            commands::investigation::start(app.handle().clone());
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let procs = handle.state::<supervisor::ManagedProcesses>();
                supervisor::ensure_ollama_running(&procs);
                supervisor::ensure_sidecar_running(&procs);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::investigation::investigation,
            commands::investigation::configure_monitor,
            commands::investigation::acknowledge_alert,
            commands::investigation::review_flags,
            commands::investigation::import_intelligence,
            commands::investigation::export_monitoring,
            commands::ingest::ingest_ncrp_file,
            commands::ingest::ingest_ncrp_bytes,
            commands::ingest::analyze_single_url,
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
            commands::ingest::get_network_mode,
            commands::ingest::set_network_mode,
            commands::list_cases::list_cases,
            commands::get_case::get_case_detail,
            commands::get_case::get_capture_screenshot,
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
            commands::ollama_models::list_ollama_models,
            commands::ollama_models::pull_ollama_model,
            commands::ollama_models::create_kavalan_qwen_alias,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Kavalan application");

    app.run(|app_handle, event| {
        if matches!(
            event,
            tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
        ) {
            let procs = app_handle.state::<supervisor::ManagedProcesses>();
            supervisor::terminate_children(&procs);
        }
    });
}
