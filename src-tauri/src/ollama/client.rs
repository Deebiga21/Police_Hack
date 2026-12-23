use crate::error::{KavalanError, Result};
use crate::intel::url_guard::parse_http_url;
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Mutex;
use std::time::Duration;

static OLLAMA_LOCK: Mutex<()> = Mutex::new(());

const DEFAULT_MODEL: &str = "qwen3:8b-8k";
const DEFAULT_ENDPOINT: &str = "http://127.0.0.1:11434";

pub fn is_loopback_endpoint(endpoint: &str) -> bool {
    match parse_http_url(endpoint) {
        Ok(parsed) => matches!(parsed.host.as_str(), "127.0.0.1" | "localhost" | "::1"),
        Err(_) => false,
    }
}

pub fn validate_loopback_endpoint(endpoint: &str) -> Result<String> {
    if !is_loopback_endpoint(endpoint) {
        return Err(KavalanError::Ollama(format!(
            "Refusing non-loopback Ollama endpoint '{endpoint}'; local loopback (127.0.0.1) is mandatory"
        )));
    }
    Ok(endpoint.trim_end_matches('/').to_string())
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

#[derive(Debug, Clone, Serialize)]
struct OllamaOptions {
    temperature: f32,
    seed: u64,
    num_ctx: u32,
}

#[derive(Debug, Deserialize)]
struct OllamaResponse {
    response: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
struct OllamaChatRequest<'a> {
    model: &'a str,
    messages: &'a [ChatMessage],
    stream: bool,
    think: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<Value>>,
    keep_alive: &'a str,
    options: OllamaOptions,
}

#[derive(Debug, Clone, Deserialize)]
struct OllamaChatApiResponse {
    message: OllamaChatApiMessage,
}

#[derive(Debug, Clone, Deserialize)]
struct OllamaChatApiMessage {
    #[serde(default)]
    content: String,
    #[serde(default)]
    tool_calls: Vec<OllamaToolCallRaw>,
}

#[derive(Debug, Clone, Deserialize)]
struct OllamaToolCallRaw {
    function: OllamaToolFunctionRaw,
}

#[derive(Debug, Clone, Deserialize)]
struct OllamaToolFunctionRaw {
    name: String,
    #[serde(default)]
    arguments: Value,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InspectUrlToolCall {
    pub url: String,
}

#[derive(Debug, Clone)]
pub struct ChatTurnResult {
    pub content: String,
    pub inspect_url_call: Option<InspectUrlToolCall>,
}

pub fn inspect_url_tool_definition() -> Value {
    json!({
        "type": "function",
        "function": {
            "name": "inspect_url",
            "description": "Request passive read-only inspection of a single suspect http/https URL. Requires explicit officer Allow-once approval before any network request occurs. Never pass complaint text.",
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {
                        "type": "string",
                        "description": "Exact http:// or https:// URL to inspect"
                    }
                },
                "required": ["url"]
            }
        }
    })
}

pub struct OllamaClient {
    config: OllamaConfig,
    http: Client,
}

impl OllamaClient {
    pub fn new() -> Result<Self> {
        let mut config = OllamaConfig::default();
        config.endpoint = validate_loopback_endpoint(&config.endpoint)?;
        let http = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(config.timeout_secs))
            .build()
            .map_err(|e| KavalanError::Ollama(format!("failed to build HTTP client: {e}")))?;
        Ok(Self { config, http })
    }

    #[allow(dead_code)]
    pub fn with_endpoint(endpoint: &str) -> Result<Self> {
        let mut config = OllamaConfig::default();
        config.endpoint = validate_loopback_endpoint(endpoint)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(config.timeout_secs))
            .build()
            .map_err(|e| KavalanError::Ollama(format!("failed to build HTTP client: {e}")))?;
        Ok(Self { config, http })
    }

    pub fn generate_json(&self, prompt: &str, schema: Option<&str>) -> Result<String> {
        self.generate_with_system(None, prompt, schema)
    }

    pub fn generate_with_system(
        &self,
        system: Option<&str>,
        prompt: &str,
        schema: Option<&str>,
    ) -> Result<String> {
        let endpoint = validate_loopback_endpoint(&self.config.endpoint)?;
        let _guard = OLLAMA_LOCK
            .lock()
            .map_err(|e| KavalanError::Ollama(format!("lock error: {e}")))?;

        self.with_retries(|| self.generate_once(&endpoint, system, prompt, schema))
    }

    fn with_retries<T>(&self, mut request: impl FnMut() -> Result<T>) -> Result<T> {
        let mut last_err: Option<KavalanError> = None;
        for attempt in 0..=self.config.max_retries {
            match request() {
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

    /// Calls local Ollama /api/chat.
    /// `allow_tools` MUST be `false` on any turn that reads untrusted website content.
    pub fn chat_with_optional_tools(
        &self,
        messages: &[ChatMessage],
        allow_tools: bool,
    ) -> Result<ChatTurnResult> {
        let _guard = OLLAMA_LOCK
            .lock()
            .map_err(|e| KavalanError::Ollama(format!("lock error: {e}")))?;

        let endpoint = validate_loopback_endpoint(&self.config.endpoint)?;
        let url = format!("{endpoint}/api/chat");
        let tools = if allow_tools {
            Some(vec![inspect_url_tool_definition()])
        } else {
            None
        };

        let req = OllamaChatRequest {
            model: &self.config.model,
            messages,
            stream: false,
            think: false,
            tools,
            keep_alive: &self.config.keep_alive,
            options: OllamaOptions {
                temperature: self.config.temperature,
                seed: self.config.seed,
                num_ctx: self.config.num_ctx,
            },
        };

        let resp: OllamaChatApiResponse = self.with_retries(|| {
            self.http
                .post(&url)
                .json(&req)
                .send()
                .and_then(|r| r.error_for_status())
                .and_then(|r| r.json())
                .map_err(|e| KavalanError::Ollama(format!("chat request failed: {e}")))
        })?;

        let inspect_url_call = if allow_tools {
            extract_inspect_url_call(&resp.message.tool_calls)
        } else {
            None
        };

        Ok(ChatTurnResult {
            content: resp.message.content,
            inspect_url_call,
        })
    }

    fn generate_once(
        &self,
        endpoint: &str,
        system: Option<&str>,
        prompt: &str,
        schema: Option<&str>,
    ) -> Result<String> {
        let url = format!("{endpoint}/api/generate");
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
        let Ok(endpoint) = validate_loopback_endpoint(&self.config.endpoint) else {
            return false;
        };
        let url = format!("{endpoint}/api/tags");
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

fn extract_inspect_url_call(tool_calls: &[OllamaToolCallRaw]) -> Option<InspectUrlToolCall> {
    for tc in tool_calls {
        if tc.function.name != "inspect_url" {
            continue;
        }
        let args_val = match &tc.function.arguments {
            Value::String(s) => serde_json::from_str::<Value>(s).unwrap_or(Value::Null),
            other => other.clone(),
        };
        if let Some(url) = args_val.get("url").and_then(|v| v.as_str()) {
            let trimmed = url.trim();
            if !trimmed.is_empty() {
                return Some(InspectUrlToolCall {
                    url: trimmed.to_string(),
                });
            }
        }
    }
    None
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
    fallback()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_non_loopback_ollama_endpoint() {
        assert!(validate_loopback_endpoint("http://127.0.0.1:11434").is_ok());
        assert!(validate_loopback_endpoint("http://localhost:11434").is_ok());
        assert!(validate_loopback_endpoint("https://api.example.com").is_err());
        assert!(validate_loopback_endpoint("http://192.168.1.50:11434").is_err());
    }
}
