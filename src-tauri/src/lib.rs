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
    // S-01: Ensure KAVALAN_SIDECAR_TOKEN exists before AppState / SidecarClient is constructed.
    let _ = supervisor::ensure_sidecar_token();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(supervisor::ManagedProcesses::default())
        .manage(AppState {
            ollama: ollama::client::OllamaClient::default(),
            sidecar: intel::sidecar_client::SidecarClient::default(),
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
            commands::ingest::get_network_mode,
            commands::ingest::set_network_mode,
            commands::list_cases::list_cases,
            commands::get_case::get_case_detail,
            commands::get_case::get_capture_screenshot,
            commands::verify_case::verify_case,
            commands::update_weights::update_scoring_weights,
            commands::generate_notice::generate_notice,
            commands::export_report::export_cases_report,
            commands::ask_notepad::ask_notepad_agent,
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
