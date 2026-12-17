use crate::contracts::case_record::{Capture, CaseRecord, PaymentIntel};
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

#[derive(Debug, Serialize)]
struct NoticeContractRequest<'a> {
    pub case: &'a CaseRecord,
    pub format: &'a str,
    pub output_dir: &'a str,
}

#[derive(Debug, Deserialize)]
struct NoticeContractResponse {
    pub file_path: String,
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

    pub fn generate_notice(&self, case_rec: &CaseRecord, format: &str, output_dir: &str) -> Result<String> {
        let req = NoticeContractRequest {
            case: case_rec,
            format,
            output_dir,
        };
        let resp = self
            .http
            .post(format!("{SIDECAR_URL}/notice"))
            .json(&req)
            .send()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar unreachable for /notice: {e}")))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().unwrap_or_default();
            return Err(KavalanError::Sidecar(format!(
                "sidecar /notice failed ({status}): {body}"
            )));
        }

        let parsed: NoticeContractResponse = resp
            .json()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar /notice parse error: {e}")))?;
        Ok(parsed.file_path)
    }
}

impl Default for SidecarClient {
    fn default() -> Self {
        Self::new()
    }
}
