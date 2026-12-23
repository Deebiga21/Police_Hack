use crate::contracts::case_record::{CONTRACT_VERSION, Capture, CaseRecord, PaymentIntel};
use crate::error::{KavalanError, Result};
use reqwest::blocking::{Client, RequestBuilder};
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
    token: Option<String>,
}

impl SidecarClient {
    pub fn new() -> Self {
        let token = std::env::var("KAVALAN_SIDECAR_TOKEN")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let http = Client::builder()
            .timeout(std::time::Duration::from_secs(90))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { http, token }
    }

    fn with_token(&self, req: RequestBuilder) -> RequestBuilder {
        match &self.token {
            Some(tok) => req.header("X-Kavalan-Token", tok),
            None => req,
        }
    }

    pub fn verify_handshake(&self) -> Result<HealthResponse> {
        let resp = self
            .with_token(self.http.get(format!("{SIDECAR_URL}/health")))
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
        let resp: CaptureResponse = self
            .with_token(self.http.post(format!("{SIDECAR_URL}/capture")))
            .json(&req)
            .send()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar unreachable: {e}")))?
            .json()
            .map_err(|e| KavalanError::Sidecar(format!("sidecar response parse error: {e}")))?;

        Ok((resp.capture, resp.payment_intel, resp.visible_text_excerpt))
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
            .with_token(self.http.post(format!("{SIDECAR_URL}/notice")))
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

    #[allow(dead_code)]
    pub fn inspect_tls(&self, domain: &str, port: u16) -> Result<TlsInspectResponse> {
        self.verify_handshake()?;
        let req = TlsInspectRequest { domain, port };
        let resp = self
            .with_token(self.http.post(format!("{SIDECAR_URL}/tls")))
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
            .with_token(self.http.post(format!("{SIDECAR_URL}/export/xlsx")))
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
            .with_token(self.http.post(format!("{SIDECAR_URL}/analyze-url")))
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
        let err = check_major_version("2.0.0").unwrap_err();
        assert!(matches!(err, KavalanError::ContractDrift(_)));
    }
}
