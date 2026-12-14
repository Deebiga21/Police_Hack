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
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::ingest::ingest_ncrp_file,
            commands::list_cases::list_cases_cmd,
            commands::get_case::get_case_detail,
            commands::verify_case::verify_case,
            commands::update_weights::update_scoring_weights,
            commands::generate_notice::generate_notice,
            commands::export_report::export_cases_report,
            commands::ask_notepad::ask_notepad_agent,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kavalan application");
}
