use crate::contracts::case_record::Indicators;
use lazy_static::lazy_static;
use regex::Regex;

lazy_static! {
    static ref URL_RE: Regex = Regex::new(r#"https?://[^\s<>"'()\[\]]+"#).unwrap();
    static ref EMAIL_RE: Regex = Regex::new(r#"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}"#).unwrap();
    static ref PHONE_RE: Regex = Regex::new(r#"(?:\+91[\s-]?)?[6-9]\d{9}"#).unwrap();
    static ref UPI_RE: Regex = Regex::new(r#"[a-zA-Z0-9._-]+@[a-zA-Z]+"#).unwrap();
    static ref INSTAGRAM_RE: Regex = Regex::new(r#"(?:instagram\.com/|@)([a-zA-Z0-9._]+)"#).unwrap();
    static ref FACEBOOK_RE: Regex = Regex::new(r#"(?:facebook\.com/|fb\.com/|@)([a-zA-Z0-9.]+)"#).unwrap();
    static ref TELEGRAM_RE: Regex = Regex::new(r#"(?:t\.me/|telegram\.me/|@)([a-zA-Z0-9_]+)"#).unwrap();
    static ref WHATSAPP_RE: Regex = Regex::new(r#"(?:wa\.me/|whatsapp\.com/|@)([0-9]+)"#).unwrap();
    static ref DOMAIN_FROM_URL_RE: Regex = Regex::new(r#"https?://([^/:]+)"#).unwrap();
}

pub fn extract_indicators(text: &str) -> Indicators {
    let mut urls = Vec::new();
    for cap in URL_RE.captures_iter(text) {
        urls.push(cap[0].to_string());
    }

    let mut domains = Vec::new();
    for cap in DOMAIN_FROM_URL_RE.captures_iter(text) {
        domains.push(cap[1].to_string());
    }

    let mut emails = Vec::new();
    for cap in EMAIL_RE.captures_iter(text) {
        emails.push(cap[0].to_string());
    }

    let mut phones = Vec::new();
    for cap in PHONE_RE.captures_iter(text) {
        phones.push(cap[0].to_string());
    }

    let mut upi_ids = Vec::new();
    for cap in UPI_RE.captures_iter(text) {
        upi_ids.push(cap[0].to_string());
    }

    let mut telegram = Vec::new();
    for cap in TELEGRAM_RE.captures_iter(text) {
        telegram.push(cap[1].to_string());
    }

    let mut whatsapp = Vec::new();
    for cap in WHATSAPP_RE.captures_iter(text) {
        whatsapp.push(cap[1].to_string());
    }

    let mut social_handles = Vec::new();
    for cap in INSTAGRAM_RE.captures_iter(text) {
        social_handles.push(format!("instagram:{}", cap[1].to_string()));
    }
    for cap in FACEBOOK_RE.captures_iter(text) {
        social_handles.push(format!("facebook:{}", cap[1].to_string()));
    }

    Indicators {
        urls,
        social_handles,
        telegram,
        whatsapp,
        emails,
        phones,
        upi_ids,
    }
}

pub fn extract_domain(url: &str) -> Option<String> {
    crate::intel::url_guard::parse_http_url(url)
        .ok()
        .map(|p| p.host)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_urls() {
        let text = "Visit http://example.com and https://fraud-site.in for more.";
        let ind = extract_indicators(text);
        assert!(ind.urls.iter().any(|u| u.contains("example.com")));
        assert!(ind.urls.iter().any(|u| u.contains("fraud-site.in")));
    }

    #[test]
    fn test_extract_upi() {
        let text = "Pay at victim@upi and fraudster@paytm";
        let ind = extract_indicators(text);
        assert!(ind.upi_ids.len() >= 2);
    }

    #[test]
    fn test_extract_phones() {
        let text = "Call +91 9876543210 or 9876543210";
        let ind = extract_indicators(text);
        assert!(!ind.phones.is_empty());
    }

    #[test]
    fn test_extract_domain_rejects_userinfo_and_strips_query() {
        assert_eq!(extract_domain("https://onlinesbi.sbi@evil.xyz/login"), None);
        assert_eq!(
            extract_domain("https://evil.xyz?fake=1#frag").as_deref(),
            Some("evil.xyz")
        );
    }
}
