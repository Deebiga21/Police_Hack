use crate::error::{KavalanError, Result};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::Duration;

static OLLAMA_LOCK: Mutex<()> = Mutex::new(());

const DEFAULT_MODEL: &str = "gemma4:e4b";
const DEFAULT_ENDPOINT: &str = "http://127.0.0.1:11434";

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
            endpoint: std::env::var("KAVALAN_OLLAMA_ENDPOINT").unwrap_or_else(|_| DEFAULT_ENDPOINT.to_string()),
            model: std::env::var("KAVALAN_OLLAMA_MODEL").unwrap_or_else(|_| DEFAULT_MODEL.to_string()),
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
    prompt: &'a str,
    format: Option<&'a str>,
    stream: bool,
    options: OllamaOptions,
}

#[derive(Debug, Serialize)]
struct OllamaOptions {
    temperature: f32,
    seed: u64,
    num_ctx: u32,
    keep_alive: String,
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
        let http = Client::builder()
            .timeout(Duration::from_secs(config.timeout_secs))
            .build()
            .map_err(|e| KavalanError::Ollama(format!("failed to build HTTP client: {e}")))?;
        Ok(Self { config, http })
    }

    pub fn generate_json(&self, prompt: &str, schema: Option<&str>) -> Result<String> {
        // Serialize through a lock to ensure max 1 concurrent request
        let _guard = OLLAMA_LOCK.lock().map_err(|e| KavalanError::Ollama(format!("lock error: {e}")))?;

        let mut last_err: Option<KavalanError> = None;
        for attempt in 0..=self.config.max_retries {
            match self.generate_once(prompt, schema) {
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

    fn generate_once(&self, prompt: &str, schema: Option<&str>) -> Result<String> {
        let url = format!("{}/api/generate", self.config.endpoint);
        let req = OllamaRequest {
            model: &self.config.model,
            prompt,
            format: schema,
            stream: false,
            options: OllamaOptions {
                temperature: self.config.temperature,
                seed: self.config.seed,
                num_ctx: self.config.num_ctx,
                keep_alive: self.config.keep_alive.clone(),
            },
        };
        let resp: OllamaResponse = self.http.post(&url).json(&req).send().map_err(|e| {
            KavalanError::Ollama(format!("request failed (is Ollama running?): {e}"))
        })?.json().map_err(|e| {
            KavalanError::Ollama(format!("response parse failed: {e}"))
        })?;
        if resp.response.is_empty() {
            return Err(KavalanError::Ollama("empty response from Ollama".into()));
        }
        Ok(resp.response)
    }

    #[allow(dead_code)]
    pub fn is_available(&self) -> bool {
        let url = format!("{}/api/tags", self.config.endpoint);
        self.http.get(&url).send().is_ok()
    }
}

impl Default for OllamaClient {
    fn default() -> Self {
        Self::new().unwrap_or_else(|_| Self {
            config: OllamaConfig::default(),
            http: Client::new(),
        })
    }
}

#[allow(dead_code)]
pub fn ollama_offline_fallback<T, F: FnOnce() -> T>(_prompt: &str, fallback: F) -> T {
    // Graceful degradation: if Ollama is unavailable, use the rule-based fallback
    fallback()
}
