use crate::contracts::case_record::Indicators;
use lazy_static::lazy_static;
use regex::Regex;

lazy_static! {
    static ref URL_RE: Regex = Regex::new(r#"(?i)https?://[^\s<>"'()\[\]]+"#).unwrap();
    static ref EMAIL_RE: Regex =
        Regex::new(r#"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}"#).unwrap();
    static ref PHONE_RE: Regex = Regex::new(r#"(?:\+91[\s-]?)?[6-9]\d{9}"#).unwrap();
    static ref UPI_RE: Regex = Regex::new(r"\b[a-zA-Z0-9._-]+@[a-zA-Z][a-zA-Z0-9]*\b").unwrap();
    static ref INSTAGRAM_RE: Regex =
        Regex::new(r"(?i)(?:\binstagram\.com/|\binstagram\s*:?\s+@)([a-z0-9._]+)").unwrap();
    static ref FACEBOOK_RE: Regex =
        Regex::new(r"(?i)(?:\b(?:facebook|fb)\.com/|\bfacebook\s*:?\s+@)([a-z0-9.]+)").unwrap();
    static ref TELEGRAM_RE: Regex =
        Regex::new(r"(?i)(?:\b(?:t|telegram)\.me/|\btelegram\s*:?\s+@)([a-z0-9_]+)").unwrap();
    static ref WHATSAPP_RE: Regex =
        Regex::new(r"(?i)\b(?:wa\.me/|whatsapp\.com/|whatsapp\s*:?\s+)\+?([0-9]+)").unwrap();
}

pub fn extract_indicators(text: &str) -> Indicators {
    let mut urls = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for m in URL_RE.find_iter(text) {
        let url = m.as_str().trim_end_matches(['.', ',', ';', '!', '।']);
        if seen.insert(url) {
            urls.push(url.to_owned());
        }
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
    for m in UPI_RE.find_iter(text) {
        // A dotted suffix is an email domain, never a truncated payment handle.
        if !text[m.end()..].starts_with(['.', '-']) {
            upi_ids.push(m.as_str().to_owned());
        }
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
    fn email_is_not_a_payment_or_social_handle() {
        let i = extract_indicators("qa@upi.invalid pay@bank Telegram @example_test");
        assert_eq!(i.emails, ["qa@upi.invalid"]);
        assert_eq!(i.upi_ids, ["pay@bank"]);
        assert_eq!(i.telegram, ["example_test"]);
        assert!(i.social_handles.is_empty() && i.whatsapp.is_empty());
    }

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
