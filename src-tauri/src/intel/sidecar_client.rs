use crate::contracts::case_record::{
    CONTRACT_VERSION, Capture, CaptureStatus, CaseRecord, EvidenceFileHash, HtmlMetadata,
    IllegalGatewayIndicator, PageSignals, PaymentEvidenceItem, PaymentIntel, PaymentRedFlag,
};
use crate::error::{KavalanError, Result};
use reqwest::blocking::{Client, RequestBuilder};
use serde::{Deserialize, Serialize};
use std::time::Duration;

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

#[derive(Debug, Clone, Serialize)]
pub struct IssuingOfficerPayload {
    pub name: String,
    pub rank_code: String,
    pub designation: String,
}

#[derive(Debug, Serialize)]
struct NoticeContractRequest<'a> {
    pub case: &'a CaseRecord,
    pub format: &'a str,
    pub output_dir: &'a str,
    pub issuing_officer: Option<&'a IssuingOfficerPayload>,
}

#[derive(Debug, Deserialize)]
struct NoticeContractResponse {
    pub file_path: String,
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

#[derive(Debug, Deserialize)]
#[allow(dead_code)]
pub struct HealthResponse {
    pub status: String,
    pub contract_version: String,
    pub playwright: Option<bool>,
    pub template_loaded: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[allow(dead_code)]
pub struct TlsInspectResponse {
    pub domain: String,
    pub ssl_issuer: Option<String>,
    pub ssl_subject: Option<String>,
    pub ssl_valid_from: Option<String>,
    pub ssl_valid_to: Option<String>,
    pub ssl_san: Vec<String>,
    pub verified: bool,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
struct TlsInspectRequest<'a> {
    domain: &'a str,
    port: u16,
}

#[derive(Debug, Serialize)]
struct XlsxExportRequest<'a> {
    file_path: &'a str,
    sheet_name: &'a str,
    headers: &'a [&'a str],
    rows: &'a [Vec<serde_json::Value>],
}

#[derive(Debug, Deserialize)]
struct XlsxExportResponse {
    pub file_path: String,
}

#[derive(Debug, Serialize)]
struct AnalyzeUrlRequest<'a> {
    pub url: &'a str,
    pub use_llm: bool,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[allow(dead_code)]
pub struct MlAssessmentDto {
    #[serde(default)]
    pub available: bool,
    pub ml_prob: Option<f64>,
    pub ml_risk_score: Option<f64>,
    pub model_name: Option<String>,
    pub calibration: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[allow(dead_code)]
pub struct BoardRedFlagDto {
    #[serde(default)]
    pub flag: String,
    #[serde(default)]
    pub weight: f64,
    #[serde(default)]
    pub evidence: String,
    #[serde(default)]
    pub source: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct AnalyzeDnsDto {
    #[serde(default)]
    pub a: Vec<String>,
    #[serde(default)]
    pub aaaa: Vec<String>,
    #[serde(default)]
    pub ns: Vec<String>,
    #[serde(default)]
    pub mx: Vec<String>,
    #[serde(default)]
    pub asn: Option<String>,
    #[serde(default)]
    pub hosting_org: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct AnalyzeWhoisDto {
    pub domain_status: Option<String>,
    pub abuse_email: Option<String>,
    pub contact_email: Option<String>,
    pub registrar: Option<String>,
    pub domain_created_at: Option<String>,
    pub domain_expires_at: Option<String>,
    pub domain_age_days: Option<i64>,
    #[serde(default)]
    pub name_servers: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct AnalyzeTlsDto {
    pub not_before: Option<String>,
    pub certificate_sha256: Option<String>,
    pub issuer_org: Option<String>,
    pub issuer_cn: Option<String>,
    pub not_after: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[allow(dead_code)]
pub struct AnalyzeContactsDto {
    #[serde(default)]
    pub phones: Vec<String>,
    #[serde(default)]
    pub emails: Vec<String>,
    #[serde(default)]
    pub apk_links: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct AnalyzeCapturePaymentDto {
    #[serde(default)]
    pub candidate_payment_links: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct AnalyzeCaptureMetaDto {
    pub final_url: Option<String>,
    pub payment: Option<AnalyzeCapturePaymentDto>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct AnalyzeDetailDto {
    pub dns: Option<AnalyzeDnsDto>,
    pub whois: Option<AnalyzeWhoisDto>,
    pub tls: Option<AnalyzeTlsDto>,
    pub contacts: Option<AnalyzeContactsDto>,
    pub capture: Option<AnalyzeCaptureMetaDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[allow(dead_code)]
pub struct ContractCaptureEnvelope {
    pub capture: Capture,
    pub payment_intel: PaymentIntel,
    pub visible_text_excerpt: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[allow(dead_code)]
pub struct AnalyzeUrlResponse {
    pub source: Option<String>,
    pub case_summary: Option<String>,
    pub risk_score: Option<f64>,
    pub risk_level: Option<String>,
    pub confidence: Option<f64>,
    pub ml_risk_score: Option<f64>,
    pub ml_assessment: Option<MlAssessmentDto>,
    #[serde(default)]
    pub red_flags: Vec<BoardRedFlagDto>,
    #[serde(default)]
    pub risk_components: Vec<serde_json::Value>,
    pub analysis: Option<AnalyzeDetailDto>,
    pub contract_capture: Option<ContractCaptureEnvelope>,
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

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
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

impl SidecarCaptureRecord {
    pub fn into_capture_and_payment(self) -> (Capture, PaymentIntel, Option<String>) {
        let status = match self.outcome.as_str() {
            "Success" => CaptureStatus::Success,
            "Login Required" => CaptureStatus::LoginRequired,
            "CAPTCHA" => CaptureStatus::Captcha,
            "Geo-blocked" => CaptureStatus::GeoBlocked,
            "Timeout" => CaptureStatus::Timeout,
            "DNS Failure" => CaptureStatus::DnsFailure,
            "Suspended" => CaptureStatus::Suspended,
            "Page Unavailable" => CaptureStatus::PageUnavailable,
            "Private Profile" => CaptureStatus::PrivateProfile,
            "Domain Expired" => CaptureStatus::DomainExpired,
            _ => CaptureStatus::AccessDenied,
        };
        let excerpt = if self.text_excerpt.is_empty() {
            None
        } else {
            Some(self.text_excerpt.clone())
        };
        let capture = Capture {
            status,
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
            failure_reason: self.error_detail.clone(),
            html_sha256: self
                .file_hashes
                .iter()
                .find(|f| f.file_kind.contains("html"))
                .map(|f| f.sha256.clone()),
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

pub fn check_major_version(remote_version: &str) -> Result<()> {
    let local_major = CONTRACT_VERSION.split('.').next().unwrap_or("1");
    let remote_major = remote_version.split('.').next().unwrap_or("");
    if remote_major != local_major {
        return Err(KavalanError::ContractDrift(format!(
            "sidecar contract_version {remote_version} incompatible with backend {CONTRACT_VERSION}"
        )));
    }
    Ok(())
}

pub struct SidecarClient {
    http: Client,
    base_url: String,
    token: Option<String>,
}

impl SidecarClient {
    pub fn new() -> Self {
        let token = std::env::var("KAVALAN_SIDECAR_TOKEN")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let http = Client::builder()
            .timeout(Duration::from_secs(90))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self {
            http,
            base_url: SIDECAR_URL.to_string(),
            token,
        }
    }

    #[allow(dead_code)]
    pub fn with_base_url(base_url: impl Into<String>) -> Self {
        let mut client = Self::new();
        client.base_url = base_url.into();
        client
    }

    fn with_token(&self, req: RequestBuilder) -> RequestBuilder {
        match &self.token {
            Some(tok) => req.header("X-Kavalan-Token", tok),
            None => req,
        }
    }

    pub fn verify_handshake(&self) -> Result<HealthResponse> {
        let resp = self
            .with_token(self.http.get(format!("{}/health", self.base_url)))
            .send()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar health unreachable: {e}")))?;

        if !resp.status().is_success() {
            return Err(KavalanError::Sidecar(format!(
                "sidecar health failed ({})",
                resp.status()
            )));
        }

        let health: HealthResponse = resp
            .json()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar health parse error: {e}")))?;
        check_major_version(&health.contract_version)?;
        Ok(health)
    }

    pub fn capture(&self, url: &str) -> Result<(Capture, PaymentIntel, Option<String>)> {
        self.verify_handshake()?;
        let req = CaptureRequest {
            url: url.to_string(),
        };
        let resp = self
            .with_token(self.http.post(format!("{}/capture", self.base_url)))
            .json(&req)
            .send()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar unreachable: {e}")))?;

        let status = resp.status();
        let body = resp
            .text()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar body read error: {e}")))?;
        if !status.is_success() {
            return Err(KavalanError::Sidecar(format!(
                "sidecar /capture rejected ({status}): {body}"
            )));
        }

        let parsed: CaptureResponse = serde_json::from_str(&body)
            .map_err(|e| KavalanError::Sidecar(format!("sidecar response parse error: {e}")))?;
        Ok((
            parsed.capture,
            parsed.payment_intel,
            parsed.visible_text_excerpt,
        ))
    }

    /// Sends ONLY the URL (never complaint text) to the separate collector process.
    pub fn capture_url_raw(&self, url: &str) -> Result<SidecarCaptureRecord> {
        self.verify_handshake()?;
        let req = serde_json::json!({"url":url,"raw":true});
        let resp = self
            .with_token(self.http.post(format!("{}/capture", self.base_url)))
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

    pub fn is_available(&self) -> bool {
        self.verify_handshake().is_ok()
    }

    pub fn generate_notice(
        &self,
        case_rec: &CaseRecord,
        format: &str,
        output_dir: &str,
        issuing_officer: Option<&IssuingOfficerPayload>,
    ) -> Result<String> {
        self.verify_handshake()?;
        let req = NoticeContractRequest {
            case: case_rec,
            format,
            output_dir,
            issuing_officer,
        };
        let resp = self
            .with_token(self.http.post(format!("{}/notice", self.base_url)))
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

    pub fn generate_notice_payload(
        &self,
        payload: &serde_json::Value,
    ) -> Result<SidecarNoticeResult> {
        self.verify_handshake()?;
        let resp = self
            .with_token(self.http.post(format!("{}/notice", self.base_url)))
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

    #[allow(dead_code)]
    pub fn inspect_tls(&self, domain: &str, port: u16) -> Result<TlsInspectResponse> {
        self.verify_handshake()?;
        let req = TlsInspectRequest { domain, port };
        let resp = self
            .with_token(self.http.post(format!("{}/tls", self.base_url)))
            .json(&req)
            .send()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar unreachable for /tls: {e}")))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().unwrap_or_default();
            return Err(KavalanError::Sidecar(format!(
                "sidecar /tls failed ({status}): {body}"
            )));
        }
        resp.json()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar /tls parse error: {e}")))
    }

    pub fn export_xlsx(
        &self,
        file_path: &str,
        sheet_name: &str,
        headers: &[&str],
        rows: &[Vec<serde_json::Value>],
    ) -> Result<String> {
        self.verify_handshake()?;
        let req = XlsxExportRequest {
            file_path,
            sheet_name,
            headers,
            rows,
        };
        let resp = self
            .with_token(self.http.post(format!("{}/export/xlsx", self.base_url)))
            .json(&req)
            .send()
            .map_err(|e| {
                KavalanError::Sidecar(format!("sidecar unreachable for /export/xlsx: {e}"))
            })?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().unwrap_or_default();
            return Err(KavalanError::Sidecar(format!(
                "sidecar /export/xlsx failed ({status}): {body}"
            )));
        }
        let parsed: XlsxExportResponse = resp
            .json()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar /export/xlsx parse error: {e}")))?;
        Ok(parsed.file_path)
    }

    pub fn analyze_url(&self, url: &str, use_llm: bool) -> Result<AnalyzeUrlResponse> {
        self.verify_handshake()?;
        let req = AnalyzeUrlRequest { url, use_llm };
        let resp = self
            .with_token(self.http.post(format!("{}/analyze-url", self.base_url)))
            .json(&req)
            .send()
            .map_err(|e| {
                KavalanError::Sidecar(format!("sidecar unreachable for /analyze-url: {e}"))
            })?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().unwrap_or_default();
            return Err(KavalanError::Sidecar(format!(
                "sidecar /analyze-url failed ({status}): {body}"
            )));
        }
        resp.json()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar /analyze-url parse error: {e}")))
    }

    pub fn score_url_offline(&self, url: &str) -> Result<AnalyzeUrlResponse> {
        self.verify_handshake()?;
        let req = serde_json::json!({ "url": url });
        let resp = self
            .with_token(self.http.post(format!("{SIDECAR_URL}/score-url")))
            .json(&req)
            .send()
            .map_err(|e| {
                KavalanError::Sidecar(format!("sidecar unreachable for /score-url: {e}"))
            })?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().unwrap_or_default();
            return Err(KavalanError::Sidecar(format!(
                "sidecar /score-url failed ({status}): {body}"
            )));
        }
        resp.json()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar /score-url parse error: {e}")))
    }
}

impl Default for SidecarClient {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handshake_accepts_matching_major_and_rejects_drift() {
        assert!(check_major_version("1.0.0").is_ok());
        assert!(check_major_version("1.4.2").is_ok());
        assert!(check_major_version("2.0.0").is_err());
        assert!(check_major_version("").is_err());
    }
}
