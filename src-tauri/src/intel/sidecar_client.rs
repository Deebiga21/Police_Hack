use crate::contracts::case_record::{
    Capture, CaptureStatus, EvidenceFileHash, HtmlMetadata, IllegalGatewayIndicator, PageSignals,
    PaymentEvidenceItem, PaymentIntel, PaymentRedFlag,
};
use crate::error::{KavalanError, Result};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;

const SIDECAR_URL: &str = "http://127.0.0.1:8765";

#[derive(Debug, Serialize)]
struct CaptureRequest {
    url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SidecarPaymentFlag {
    #[serde(default)]
    pub code: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SidecarPaymentSummary {
    #[serde(default)]
    pub methods: Vec<String>,
    #[serde(default)]
    pub gateway_domain: Option<String>,
    #[serde(default)]
    pub upi_ids: Vec<String>,
    #[serde(default)]
    pub red_flags: Vec<String>,
    #[serde(default)]
    pub structured_flags: Vec<SidecarPaymentFlag>,
    #[serde(default)]
    pub evidence: Vec<PaymentEvidenceItem>,
}

/// Matches the JSON payload returned by sidecar/main.py POST /capture -> capture.py.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarCaptureRecord {
    #[serde(default)]
    pub capture_id: String,
    #[serde(default)]
    pub initial_url: String,
    #[serde(default)]
    pub final_url: String,
    #[serde(default)]
    pub redirect_chain: Vec<String>,
    #[serde(default)]
    pub http_status: Option<u16>,
    #[serde(default)]
    pub timestamp_utc: String,
    #[serde(default)]
    pub outcome: String,
    #[serde(default)]
    pub error_detail: Option<String>,
    #[serde(default)]
    pub page_title: Option<String>,
    #[serde(default)]
    pub screenshot_path: Option<String>,
    #[serde(default)]
    pub screenshot_sha256: Option<String>,
    #[serde(default)]
    pub text_excerpt: String,
    #[serde(default)]
    pub domain: Option<String>,
    #[serde(default)]
    pub ip_addresses: Vec<String>,
    #[serde(default)]
    pub qr_image_path: Option<String>,
    #[serde(default)]
    pub qr_image_sha256: Option<String>,
    #[serde(default)]
    pub qr_payloads: Vec<String>,
    #[serde(default)]
    pub html_metadata: HtmlMetadata,
    #[serde(default)]
    pub intelligence_source: String,
    #[serde(default)]
    pub file_hashes: Vec<EvidenceFileHash>,
    #[serde(default)]
    pub signals: PageSignals,
    #[serde(default)]
    pub payment: SidecarPaymentSummary,
}

pub fn parse_capture_status(outcome: &str) -> CaptureStatus {
    match outcome.trim() {
        "Success" => CaptureStatus::Success,
        "Login Required" | "LoginRequired" => CaptureStatus::LoginRequired,
        "CAPTCHA" | "Captcha" => CaptureStatus::Captcha,
        "Geo-blocked" | "GeoBlocked" => CaptureStatus::GeoBlocked,
        "Timeout" => CaptureStatus::Timeout,
        "DNS Failure" | "DnsFailure" => CaptureStatus::DnsFailure,
        "Suspended" => CaptureStatus::Suspended,
        "Access Denied" | "AccessDenied" => CaptureStatus::AccessDenied,
        "Page Unavailable" | "PageUnavailable" => CaptureStatus::PageUnavailable,
        "Private Profile" | "PrivateProfile" => CaptureStatus::PrivateProfile,
        "Domain Expired" | "DomainExpired" => CaptureStatus::DomainExpired,
        _ => CaptureStatus::PageUnavailable,
    }
}

impl SidecarCaptureRecord {
    pub fn into_capture_and_payment(&self) -> (Capture, PaymentIntel, Option<String>) {
        let excerpt = if self.text_excerpt.trim().is_empty() {
            None
        } else {
            Some(self.text_excerpt.clone())
        };
        let capture = Capture {
            status: parse_capture_status(&self.outcome),
            http_status: self.http_status,
            screenshot_path: self.screenshot_path.clone(),
            screenshot_sha256: self.screenshot_sha256.clone(),
            page_title: self.page_title.clone(),
            visible_text_excerpt: excerpt.clone(),
            captured_at: if self.timestamp_utc.is_empty() {
                None
            } else {
                Some(self.timestamp_utc.clone())
            },
            redirect_chain: self.redirect_chain.clone(),
            error_detail: self.error_detail.clone(),
            page_signals: self.signals.clone(),
            html_metadata: self.html_metadata.clone(),
            qr_image_sha256: self.qr_image_sha256.clone(),
            file_hashes: self.file_hashes.clone(),
            intelligence_source: if self.intelligence_source.is_empty() {
                "Playwright Passive Collector (sidecar/capture.py)".to_string()
            } else {
                self.intelligence_source.clone()
            },
        };

        let payment_flags: Vec<PaymentRedFlag> = if !self.payment.structured_flags.is_empty() {
            self.payment
                .structured_flags
                .iter()
                .map(|sf| PaymentRedFlag {
                    code: sf.code.clone(),
                    label: sf.label.clone(),
                    weight: 15.0,
                    reason: sf.reason.clone(),
                })
                .collect()
        } else {
            self.payment
                .red_flags
                .iter()
                .enumerate()
                .map(|(idx, msg)| PaymentRedFlag {
                    code: format!("PAY_{:02}", idx + 1),
                    label: msg.clone(),
                    weight: 15.0,
                    reason: msg.clone(),
                })
                .collect()
        };

        let anon = payment_flags.iter().any(|f| f.code == "PAY_ANON")
            || (!self.payment.upi_ids.is_empty() && self.payment.gateway_domain.is_none());
        let suspicious = !payment_flags.is_empty();
        let unauth_or_qr = payment_flags
            .iter()
            .any(|f| f.code == "PAY_UNAUTH_GW" || f.code == "PAY_UNIDENT_QR");
        let illegal = if unauth_or_qr || (suspicious && self.payment.gateway_domain.is_none()) {
            IllegalGatewayIndicator::RequiresVerification
        } else {
            IllegalGatewayIndicator::No
        };

        let payment_intel = PaymentIntel {
            modes: self.payment.methods.clone(),
            gateway: self.payment.gateway_domain.clone(),
            gateway_domain: self.payment.gateway_domain.clone(),
            beneficiary_visible: !self.payment.upi_ids.is_empty(),
            anonymous_indicator: anon,
            suspicious_indicator: suspicious,
            illegal_gateway_indicator: illegal,
            upi_ids: self.payment.upi_ids.clone(),
            qr_image_path: self.qr_image_path.clone(),
            payment_red_flags: payment_flags.clone(),
            payment_risk_score: ((payment_flags.len() as f64) * 20.0).min(100.0),
            qr_payloads: self.qr_payloads.clone(),
            payment_evidence: self.payment.evidence.clone(),
            payment_applicable_criteria: Vec::new(),
            payment_excluded_criteria: Vec::new(),
        };

        (capture, payment_intel, excerpt)
    }
}

pub struct SidecarClient {
    http: Client,
    base_url: String,
}

impl SidecarClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .timeout(Duration::from_secs(45))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self {
            http,
            base_url: SIDECAR_URL.to_string(),
        }
    }

    pub fn with_base_url(base_url: impl Into<String>) -> Self {
        let http = Client::builder()
            .timeout(Duration::from_secs(45))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self {
            http,
            base_url: base_url.into(),
        }
    }

    pub fn capture(&self, url: &str) -> Result<(Capture, PaymentIntel, Option<String>)> {
        let rec = self.capture_url_raw(url)?;
        Ok(rec.into_capture_and_payment())
    }

    /// Sends ONLY the URL (never complaint text) to the separate collector process.
    pub fn capture_url_raw(&self, url: &str) -> Result<SidecarCaptureRecord> {
        let req = CaptureRequest {
            url: url.to_string(),
        };
        let resp = self
            .http
            .post(format!("{}/capture", self.base_url))
            .json(&req)
            .send()
            .map_err(|e| KavalanError::Sidecar(format!("collector unreachable: {e}")))?;

        let status = resp.status();
        let body = resp
            .text()
            .map_err(|e| KavalanError::Sidecar(format!("collector body read error: {e}")))?;

        if !status.is_success() {
            return Err(KavalanError::Sidecar(format!(
                "collector rejected request (HTTP {status}): {body}"
            )));
        }

        serde_json::from_str(&body)
            .map_err(|e| KavalanError::Sidecar(format!("collector response parse error: {e}")))
    }

    pub fn generate_notice(&self, payload: &serde_json::Value) -> Result<SidecarNoticeResult> {
        let resp = self
            .http
            .post(format!("{}/notice", self.base_url))
            .json(payload)
            .send()
            .map_err(|e| KavalanError::Sidecar(format!("notice service unreachable: {e}")))?;
        let status = resp.status();
        let body = resp
            .text()
            .map_err(|e| KavalanError::Sidecar(format!("notice body read error: {e}")))?;
        if !status.is_success() {
            return Err(KavalanError::Sidecar(format!(
                "notice generation failed (HTTP {status}): {body}"
            )));
        }
        serde_json::from_str(&body)
            .map_err(|e| KavalanError::Sidecar(format!("notice response parse error: {e}")))
    }

    pub fn export_xlsx(
        &self,
        file_path: &str,
        sheet_name: &str,
        headers: &[&str],
        rows: &[Vec<serde_json::Value>],
    ) -> Result<()> {
        let payload = serde_json::json!({
            "file_path": file_path,
            "sheet_name": sheet_name,
            "headers": headers,
            "rows": rows,
        });
        let resp = self
            .http
            .post(format!("{}/export/xlsx", self.base_url))
            .json(&payload)
            .send()
            .map_err(|e| KavalanError::Sidecar(format!("xlsx exporter unreachable: {e}")))?;
        let status = resp.status();
        if !status.is_success() {
            let body = resp.text().unwrap_or_default();
            return Err(KavalanError::Sidecar(format!(
                "xlsx export failed (HTTP {status}): {body}"
            )));
        }
        Ok(())
    }

    pub fn is_available(&self) -> bool {
        self.http
            .get(format!("{}/health", self.base_url))
            .send()
            .is_ok()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarNoticeResult {
    pub docx_path: String,
    pub pdf_path: String,
    #[serde(default)]
    pub docx_sha256: String,
    #[serde(default)]
    pub pdf_sha256: String,
    #[serde(default)]
    pub missing_fields: Vec<String>,
    #[serde(default)]
    pub template_used: String,
    #[serde(default)]
    pub watermarked_draft: bool,
    #[serde(default)]
    pub auto_sent: bool,
    #[serde(default)]
    pub status: String,
}

impl Default for SidecarClient {
    fn default() -> Self {
        Self::new()
    }
}
