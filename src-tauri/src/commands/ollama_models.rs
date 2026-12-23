use crate::error::{KavalanError, Result};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::time::Duration;
use tauri::Emitter;

const OLLAMA_BASE: &str = "http://127.0.0.1:11434";

pub const ALLOWED_OLLAMA_MODELS: &[&str] = &[
    "qwen3:8b",
    "qwen3:8b:latest",
    "qwen3:8b-8k",
    "qwen3:4b",
    "qwen3:4b:latest",
    "phi4-mini",
    "phi4-mini:latest",
    "gemma4:e4b",
];

pub fn validate_allowed_model(model: &str) -> Result<String> {
    let trimmed = model.trim();
    if trimmed.is_empty() {
        return Err(KavalanError::InvalidInput(
            "model name cannot be empty".into(),
        ));
    }
    if !ALLOWED_OLLAMA_MODELS.contains(&trimmed) {
        return Err(KavalanError::InvalidInput(format!(
            "model '{trimmed}' is not in the approved Kavalan model allowlist"
        )));
    }
    Ok(trimmed.to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaModelInfo {
    pub name: String,
    pub size: u64,
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OllamaModelsStatus {
    pub ollama_up: bool,
    pub models: Vec<OllamaModelInfo>,
    pub configured_model: String,
    pub has_qwen_8k: bool,
    pub has_qwen_base: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct OllamaPullProgress {
    pub model: String,
    pub status: String,
    pub total: u64,
    pub completed: u64,
    pub percent: f64,
    pub done: bool,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TagsResponse {
    models: Option<Vec<OllamaModelInfo>>,
}

#[derive(Debug, Deserialize)]
struct PullChunk {
    status: Option<String>,
    total: Option<u64>,
    completed: Option<u64>,
    error: Option<String>,
}

pub fn fetch_ollama_models_sync() -> OllamaModelsStatus {
    let client = match Client::builder().timeout(Duration::from_secs(3)).build() {
        Ok(c) => c,
        Err(_) => {
            return OllamaModelsStatus {
                ollama_up: false,
                models: vec![],
                configured_model: crate::ollama::client::OllamaConfig::default().model,
                has_qwen_8k: false,
                has_qwen_base: false,
            };
        }
    };

    let resp = match client.get(format!("{OLLAMA_BASE}/api/tags")).send() {
        Ok(r) if r.status().is_success() => r,
        _ => {
            return OllamaModelsStatus {
                ollama_up: false,
                models: vec![],
                configured_model: crate::ollama::client::OllamaConfig::default().model,
                has_qwen_8k: false,
                has_qwen_base: false,
            };
        }
    };

    let parsed: TagsResponse = resp.json().unwrap_or(TagsResponse { models: None });
    let models = parsed.models.unwrap_or_default();
    let has_qwen_8k = models.iter().any(|m| m.name.starts_with("qwen3:8b-8k"));
    let has_qwen_base = models
        .iter()
        .any(|m| m.name == "qwen3:8b" || m.name.starts_with("qwen3:8b:"));
    OllamaModelsStatus {
        ollama_up: true,
        models,
        configured_model: crate::ollama::client::OllamaConfig::default().model,
        has_qwen_8k,
        has_qwen_base,
    }
}

pub fn create_kavalan_qwen_alias_sync() -> Result<String> {
    let client = Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| KavalanError::Ollama(format!("http client error: {e}")))?;

    let payload = serde_json::json!({
        "model": "qwen3:8b-8k",
        "from": "qwen3:8b",
        "parameters": { "num_ctx": 8192 },
        "stream": false
    });

    let resp = client
        .post(format!("{OLLAMA_BASE}/api/create"))
        .json(&payload)
        .send()
        .map_err(|e| KavalanError::Ollama(format!("ollama /api/create failed: {e}")))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().unwrap_or_default();
        return Err(KavalanError::Ollama(format!(
            "ollama /api/create returned {status}: {body}"
        )));
    }
    Ok("qwen3:8b-8k".to_string())
}

#[tauri::command]
pub async fn list_ollama_models() -> Result<OllamaModelsStatus> {
    tokio::task::spawn_blocking(fetch_ollama_models_sync)
        .await
        .map_err(|e| KavalanError::Internal(format!("join error: {e}")))
}

#[tauri::command]
pub async fn create_kavalan_qwen_alias() -> Result<String> {
    tokio::task::spawn_blocking(create_kavalan_qwen_alias_sync)
        .await
        .map_err(|e| KavalanError::Internal(format!("join error: {e}")))?
}

#[tauri::command]
pub async fn pull_ollama_model(
    model: String,
    window: tauri::Window,
    state: tauri::State<'_, crate::commands::ingest::AppState>,
) -> Result<()> {
    if state
        .offline_mode
        .load(std::sync::atomic::Ordering::Relaxed)
    {
        return Err(KavalanError::InvalidInput(
            "Offline Air-Gapped Mode is enabled — switch to Online mode to download models.".into(),
        ));
    }
    let model_name = validate_allowed_model(&model)?;

    tokio::task::spawn_blocking(move || -> Result<()> {
        let client = Client::builder()
            .timeout(None)
            .build()
            .map_err(|e| KavalanError::Ollama(format!("http client error: {e}")))?;

        let resp = client
            .post(format!("{OLLAMA_BASE}/api/pull"))
            .json(&serde_json::json!({ "model": model_name, "stream": true }))
            .send()
            .map_err(|e| KavalanError::Ollama(format!("ollama /api/pull unreachable: {e}")))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().unwrap_or_default();
            return Err(KavalanError::Ollama(format!(
                "ollama /api/pull failed ({status}): {body}"
            )));
        }

        let reader = BufReader::new(resp);
        for line in reader.lines() {
            let line = line.map_err(|e| KavalanError::Ollama(format!("stream read error: {e}")))?;
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(chunk) = serde_json::from_str::<PullChunk>(trimmed) {
                if let Some(err_msg) = chunk.error {
                    let _ = window.emit(
                        "ollama-pull-progress",
                        OllamaPullProgress {
                            model: model_name.clone(),
                            status: "error".into(),
                            total: 0,
                            completed: 0,
                            percent: 0.0,
                            done: true,
                            error: Some(err_msg.clone()),
                        },
                    );
                    return Err(KavalanError::Ollama(err_msg));
                }
                let total = chunk.total.unwrap_or(0);
                let completed = chunk.completed.unwrap_or(0);
                let percent = if total > 0 {
                    ((completed as f64 / total as f64) * 100.0).min(100.0)
                } else {
                    0.0
                };
                let status = chunk.status.unwrap_or_else(|| "downloading".into());
                let done = status == "success";
                let _ = window.emit(
                    "ollama-pull-progress",
                    OllamaPullProgress {
                        model: model_name.clone(),
                        status,
                        total,
                        completed,
                        percent,
                        done,
                        error: None,
                    },
                );
            }
        }

        if model_name == "qwen3:8b" || model_name == "qwen3:8b:latest" {
            let _ = window.emit(
                "ollama-pull-progress",
                OllamaPullProgress {
                    model: model_name.clone(),
                    status: "creating qwen3:8b-8k alias...".into(),
                    total: 100,
                    completed: 100,
                    percent: 100.0,
                    done: false,
                    error: None,
                },
            );
            create_kavalan_qwen_alias_sync()?;
            let _ = window.emit(
                "ollama-pull-progress",
                OllamaPullProgress {
                    model: "qwen3:8b-8k".into(),
                    status: "ready".into(),
                    total: 100,
                    completed: 100,
                    percent: 100.0,
                    done: true,
                    error: None,
                },
            );
        }

        Ok(())
    })
    .await
    .map_err(|e| KavalanError::Internal(format!("join error: {e}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unapproved_or_remote_registry_models() {
        assert!(validate_allowed_model("qwen3:8b").is_ok());
        assert!(validate_allowed_model("phi4-mini").is_ok());
        assert!(validate_allowed_model("").is_err());
        assert!(validate_allowed_model("evil.io/backdoor:latest").is_err());
        assert!(validate_allowed_model("http://127.0.0.1/model").is_err());
    }
}
