use crate::error::{KavalanError, Result};
use crate::intel::url_guard::parse_http_url;
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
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
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<Value>>,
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

pub fn validate_loopback_endpoint(endpoint: &str) -> Result<String> {
    let parsed = parse_http_url(endpoint)?;
    let host = parsed.host.as_str();
    if host != "127.0.0.1" && host != "localhost" && host != "::1" {
        return Err(KavalanError::Ollama(format!(
            "Refusing non-loopback Ollama endpoint '{endpoint}'; local loopback (127.0.0.1) is mandatory"
        )));
    }
    Ok(endpoint.trim_end_matches('/').to_string())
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
            .timeout(Duration::from_secs(config.timeout_secs))
            .build()
            .map_err(|e| KavalanError::Ollama(format!("failed to build HTTP client: {e}")))?;
        Ok(Self { config, http })
    }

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
        // Serialize through a lock to ensure max 1 concurrent request
        let _guard = OLLAMA_LOCK
            .lock()
            .map_err(|e| KavalanError::Ollama(format!("lock error: {e}")))?;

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

    /// Calls local Ollama /api/chat.
    /// `allow_tools` MUST be `false` on any turn that reads untrusted website content (Requirement 6).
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
            tools,
            options: OllamaOptions {
                temperature: self.config.temperature,
                seed: self.config.seed,
                num_ctx: self.config.num_ctx,
                keep_alive: self.config.keep_alive.clone(),
            },
        };

        let resp: OllamaChatApiResponse = self
            .http
            .post(&url)
            .json(&req)
            .send()
            .map_err(|e| KavalanError::Ollama(format!("chat request failed (is Ollama running?): {e}")))?
            .json()
            .map_err(|e| KavalanError::Ollama(format!("chat response parse failed: {e}")))?;

        let inspect_url_call = if allow_tools {
            extract_inspect_url_call(&resp.message.tool_calls)
        } else {
            // Even if a model ever emitted tool_calls on a tool-less turn, ignore them completely.
            None
        };

        Ok(ChatTurnResult {
            content: resp.message.content,
            inspect_url_call,
        })
    }

    fn generate_once(&self, prompt: &str, schema: Option<&str>) -> Result<String> {
        let endpoint = validate_loopback_endpoint(&self.config.endpoint)?;
        let url = format!("{endpoint}/api/generate");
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

    pub fn is_available(&self) -> bool {
        let Ok(endpoint) = validate_loopback_endpoint(&self.config.endpoint) else {
            return false;
        };
        let url = format!("{endpoint}/api/tags");
        self.http.get(&url).send().is_ok()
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
            config: OllamaConfig::default(),
            http: Client::new(),
        })
    }
}

pub fn ollama_offline_fallback<T, F: FnOnce() -> T>(_prompt: &str, fallback: F) -> T {
    // Graceful degradation: if Ollama is unavailable, use the rule-based fallback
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
