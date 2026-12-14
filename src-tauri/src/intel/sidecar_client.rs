use crate::contracts::case_record::{Capture, PaymentIntel};
use crate::error::{KavalanError, Result};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};

const SIDECAR_URL: &str = "http://127.0.0.1:8765";

#[derive(Debug, Serialize)]
struct CaptureRequest {
    url: String,
}

#[derive(Debug, Deserialize)]
struct CaptureResponse {
    pub capture: Capture,
    pub payment_intel: PaymentIntel,
    pub visible_text_excerpt: Option<String>,
}

pub struct SidecarClient {
    http: Client,
}

impl SidecarClient {
    pub fn new() -> Self {
        Self { http: Client::new() }
    }

    pub fn capture(&self, url: &str) -> Result<(Capture, PaymentIntel, Option<String>)> {
        let req = CaptureRequest { url: url.to_string() };
        let resp: CaptureResponse = self.http
            .post(format!("{SIDECAR_URL}/capture"))
            .json(&req)
            .send()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar unreachable: {e}")))?
            .json()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar response parse error: {e}")))?;

        Ok((resp.capture, resp.payment_intel, resp.visible_text_excerpt))
    }

    pub fn is_available(&self) -> bool {
        self.http.get(format!("{SIDECAR_URL}/health")).send().is_ok()
    }
}

impl Default for SidecarClient {
    fn default() -> Self {
        Self::new()
    }
}
