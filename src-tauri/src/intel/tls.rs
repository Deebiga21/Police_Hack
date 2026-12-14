pub fn inspect_tls(_domain: &str) -> Result<TlsInfo, String> {
    // TLS certificate inspection is delegated to the sidecar (Playwright) for v1.
    // Returning empty info keeps the backend compilable without OpenSSL on Windows.
    Ok(TlsInfo {
        ssl_issuer: None,
        ssl_valid_to: None,
    })
}

pub struct TlsInfo {
    pub ssl_issuer: Option<String>,
    pub ssl_valid_to: Option<String>,
}
