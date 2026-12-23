use crate::error::{KavalanError, Result};
use crate::intel::url_guard::parse_http_url;
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::Duration;

static OLLAMA_LOCK: Mutex<()> = Mutex::new(());

const DEFAULT_MODEL: &str = "gemma4:e4b";
const DEFAULT_ENDPOINT: &str = "http://127.0.0.1:11434";

pub fn is_loopback_endpoint(endpoint: &str) -> bool {
    match parse_http_url(endpoint) {
        Ok(parsed) => matches!(parsed.host.as_str(), "127.0.0.1" | "localhost" | "::1"),
        Err(_) => false,
    }
}

#[derive(Debug, Clone)]
pub struct OllamaConfig {
    pub endpoint: String,
    pub model: String,
    pub temperature: f32,
    pub seed: u64,
    pub num_ctx: u32,
    pub keep_alive: String,
    pub timeout_secs: u64,
    pub max_retries: u32,
}

impl Default for OllamaConfig {
    fn default() -> Self {
        Self {
            endpoint: std::env::var("KAVALAN_OLLAMA_ENDPOINT")
                .unwrap_or_else(|_| DEFAULT_ENDPOINT.to_string()),
            model: std::env::var("KAVALAN_OLLAMA_MODEL")
                .unwrap_or_else(|_| DEFAULT_MODEL.to_string()),
            temperature: 0.1,
            seed: 42,
            num_ctx: 8192,
            keep_alive: "10m".to_string(),
            timeout_secs: 60,
            max_retries: 2,
        }
    }
}

#[derive(Debug, Serialize)]
struct OllamaRequest<'a> {
    model: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    system: Option<&'a str>,
    prompt: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    format: Option<serde_json::Value>,
    stream: bool,
    think: bool,
    keep_alive: &'a str,
    options: OllamaOptions,
}

#[derive(Debug, Serialize)]
struct OllamaOptions {
    temperature: f32,
    seed: u64,
    num_ctx: u32,
}

#[derive(Debug, Deserialize)]
struct OllamaResponse {
    response: String,
}

pub struct OllamaClient {
    config: OllamaConfig,
    http: Client,
}

impl OllamaClient {
    pub fn new() -> Result<Self> {
        let config = OllamaConfig::default();
        if !is_loopback_endpoint(&config.endpoint) {
            return Err(KavalanError::Ollama(
                "AGENTS.md §7.1: non-loopback Ollama endpoint refused".into(),
            ));
        }
        let http = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(config.timeout_secs))
            .build()
            .map_err(|e| KavalanError::Ollama(format!("failed to build HTTP client: {e}")))?;
        Ok(Self { config, http })
    }

    #[allow(dead_code)]
    pub fn generate_json(&self, prompt: &str, schema: Option<&str>) -> Result<String> {
        self.generate_with_system(None, prompt, schema)
    }

    pub fn generate_with_system(
        &self,
        system: Option<&str>,
        prompt: &str,
        schema: Option<&str>,
    ) -> Result<String> {
        if !is_loopback_endpoint(&self.config.endpoint) {
            return Err(KavalanError::Ollama(
                "AGENTS.md §7.1: non-loopback Ollama endpoint refused".into(),
            ));
        }
        // Serialize through a lock to ensure max 1 concurrent request
        let _guard = OLLAMA_LOCK
            .lock()
            .map_err(|e| KavalanError::Ollama(format!("lock error: {e}")))?;

        let mut last_err: Option<KavalanError> = None;
        for attempt in 0..=self.config.max_retries {
            match self.generate_once(system, prompt, schema) {
                Ok(resp) => return Ok(resp),
                Err(e) => {
                    last_err = Some(e);
                    if attempt < self.config.max_retries {
                        std::thread::sleep(Duration::from_millis(500 * (attempt as u64 + 1)));
                    }
                }
            }
        }
        Err(last_err.unwrap_or_else(|| KavalanError::Ollama("unknown error".into())))
    }

    fn generate_once(
        &self,
        system: Option<&str>,
        prompt: &str,
        schema: Option<&str>,
    ) -> Result<String> {
        let url = format!("{}/api/generate", self.config.endpoint);
        let req = OllamaRequest {
            model: &self.config.model,
            system,
            prompt,
            format: schema.map(|s| {
                serde_json::from_str(s).unwrap_or_else(|_| serde_json::Value::String(s.to_owned()))
            }),
            stream: false,
            think: false,
            keep_alive: &self.config.keep_alive,
            options: OllamaOptions {
                temperature: self.config.temperature,
                seed: self.config.seed,
                num_ctx: self.config.num_ctx,
            },
        };
        let resp: OllamaResponse = self
            .http
            .post(&url)
            .json(&req)
            .send()
            .map_err(|e| KavalanError::Ollama(format!("request failed (is Ollama running?): {e}")))?
            .json()
            .map_err(|e| KavalanError::Ollama(format!("response parse failed: {e}")))?;
        if resp.response.is_empty() {
            return Err(KavalanError::Ollama("empty response from Ollama".into()));
        }
        Ok(resp.response)
    }

    #[allow(dead_code)]
    pub fn is_available(&self) -> bool {
        if !is_loopback_endpoint(&self.config.endpoint) {
            return false;
        }
        let url = format!("{}/api/tags", self.config.endpoint);
        self.http
            .get(&url)
            .timeout(Duration::from_secs(2))
            .send()
            .and_then(|r| r.json::<serde_json::Value>())
            .ok()
            .and_then(|v| {
                v["models"]
                    .as_array()
                    .map(|models| models.iter().any(|m| m["name"] == self.config.model))
            })
            .unwrap_or(false)
    }
}

impl Default for OllamaClient {
    fn default() -> Self {
        Self::new().unwrap_or_else(|_| Self {
            config: OllamaConfig {
                endpoint: DEFAULT_ENDPOINT.to_string(),
                ..OllamaConfig::default()
            },
            http: Client::new(),
        })
    }
}

#[allow(dead_code)]
pub fn ollama_offline_fallback<T, F: FnOnce() -> T>(_prompt: &str, fallback: F) -> T {
    // Graceful degradation: if Ollama is unavailable, use the rule-based fallback
    fallback()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ollama_endpoint_must_be_loopback() {
        assert!(is_loopback_endpoint("http://127.0.0.1:11434"));
        assert!(is_loopback_endpoint("http://localhost:11434"));
        assert!(!is_loopback_endpoint("https://api.openai.com/v1"));
        assert!(!is_loopback_endpoint("http://10.0.0.5:11434"));
    }
}
