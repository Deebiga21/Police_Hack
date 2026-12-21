use crate::error::{KavalanError, Result};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;

const SIDECAR_URL: &str = "http://127.0.0.1:8765";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TlsInfo {
    #[serde(default)]
    pub ssl_issuer: Option<String>,
    #[serde(default)]
    pub ssl_subject: Option<String>,
    #[serde(default)]
    pub ssl_valid_from: Option<String>,
    #[serde(default)]
    pub ssl_valid_to: Option<String>,
    #[serde(default)]
    pub ssl_san: Vec<String>,
}

#[derive(Debug, Serialize)]
struct TlsProbeRequest<'a> {
    domain: &'a str,
}

pub fn inspect_tls(domain: &str) -> Result<TlsInfo> {
    inspect_tls_at(domain, SIDECAR_URL)
}

pub fn inspect_tls_at(domain: &str, sidecar_base: &str) -> Result<TlsInfo> {
    let clean = domain.trim();
    if clean.is_empty() {
        return Ok(TlsInfo::default());
    }
    let http = Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| KavalanError::Sidecar(format!("TLS client error: {e}")))?;

    let resp = http
        .post(format!("{}/tls", sidecar_base.trim_end_matches('/')))
        .json(&TlsProbeRequest { domain: clean })
        .send();

    match resp {
        Ok(r) if r.status().is_success() => r
            .json::<TlsInfo>()
            .map_err(|e| KavalanError::Sidecar(format!("TLS response parse error: {e}"))),
        Ok(_) | Err(_) => Ok(TlsInfo::default()),
    }
}
