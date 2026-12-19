#![allow(dead_code)]

use crate::error::{KavalanError, Result};
use crate::intel::dns::resolve_a_sync;
use regex::Regex;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedHttpUrl {
    pub scheme: String,
    pub host: String,
    pub port: Option<u16>,
    pub path: String,
    pub query: Option<String>,
}

/// Parse an http/https URL strictly without external crate dependencies.
pub fn parse_http_url(raw: &str) -> Result<ParsedHttpUrl> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err(KavalanError::InvalidInput(
            "URL must be between 1 and 2048 characters".into(),
        ));
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(KavalanError::InvalidInput(
            "URL contains whitespace or control characters".into(),
        ));
    }

    let (scheme_raw, rest) = trimmed.split_once("://").ok_or_else(|| {
        KavalanError::InvalidInput("URL must include http:// or https:// scheme".into())
    })?;
    let scheme = scheme_raw.to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err(KavalanError::InvalidInput(format!(
            "Unsupported URL scheme '{scheme}'; only http and https are allowed"
        )));
    }

    // Split authority from path/query/fragment
    let auth_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..auth_end];
    let suffix = &rest[auth_end..];

    if authority.is_empty() {
        return Err(KavalanError::InvalidInput("URL is missing a host".into()));
    }
    if authority.contains('@') {
        return Err(KavalanError::InvalidInput(
            "URLs with embedded credentials are not allowed".into(),
        ));
    }

    let (host, port) = parse_authority(authority)?;
    if host.is_empty() {
        return Err(KavalanError::InvalidInput("URL host is empty".into()));
    }

    // Strip fragment; extract path and query
    let without_fragment = suffix.split('#').next().unwrap_or("");
    let (path, query) = match without_fragment.split_once('?') {
        Some((p, q)) => (
            if p.is_empty() { "/".to_string() } else { p.to_string() },
            Some(q.to_string()),
        ),
        None => (
            if without_fragment.is_empty() {
                "/".to_string()
            } else {
                without_fragment.to_string()
            },
            None,
        ),
    };

    Ok(ParsedHttpUrl {
        scheme,
        host,
        port,
        path,
        query,
    })
}

fn parse_authority(authority: &str) -> Result<(String, Option<u16>)> {
    if authority.starts_with('[') {
        let close = authority.find(']').ok_or_else(|| {
            KavalanError::InvalidInput("Malformed IPv6 host in URL".into())
        })?;
        let host = authority[1..close].to_ascii_lowercase();
        let tail = &authority[close + 1..];
        if tail.is_empty() {
            return Ok((host, None));
        }
        let port_str = tail.strip_prefix(':').ok_or_else(|| {
            KavalanError::InvalidInput("Invalid port separator after IPv6 host".into())
        })?;
        let port: u16 = port_str
            .parse()
            .map_err(|_| KavalanError::InvalidInput("Invalid URL port".into()))?;
        return Ok((host, Some(port)));
    }

    let (host, port) = if let Some((host_raw, port_str)) = authority.rsplit_once(':') {
        if port_str.is_empty() {
            return Err(KavalanError::InvalidInput("Empty URL port".into()));
        }
        let port: u16 = port_str
            .parse()
            .map_err(|_| KavalanError::InvalidInput("Invalid URL port".into()))?;
        (host_raw.to_ascii_lowercase(), Some(port))
    } else {
        (authority.to_ascii_lowercase(), None)
    };

    if host.parse::<Ipv4Addr>().is_err()
        && !host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
    {
        return Err(KavalanError::InvalidInput(
            "URL host contains disallowed characters".into(),
        ));
    }

    Ok((host, port))
}

/// Returns true iff `domain` is a syntactically valid ASCII DNS hostname (non-IP, safe for WHOIS/RDAP).
pub fn is_valid_dns_domain(domain: &str) -> bool {
    let h = domain.trim().trim_end_matches('.');
    if h.is_empty() || h.len() > 253 || !h.contains('.') {
        return false;
    }
    if h.parse::<IpAddr>().is_ok() {
        return false;
    }
    h.split('.').all(|label| {
        !label.is_empty()
            && label.len() <= 63
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    })
}

/// Returns true if an IP address is loopback, private, link-local, CGNAT, unspecified, or reserved.
pub fn is_non_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_non_public_v4(v4),
        IpAddr::V6(v6) => is_non_public_v6(v6),
    }
}

fn is_non_public_v4(v4: Ipv4Addr) -> bool {
    let o = v4.octets();
    v4.is_loopback()
        || v4.is_private()
        || v4.is_link_local()
        || v4.is_unspecified()
        || v4.is_broadcast()
        || v4.is_multicast()
        || o[0] == 0
        || matches!(o, [100, 64..=127, _, _]) // CGNAT 100.64.0.0/10
        || matches!(o, [192, 0, 0, _]) // IETF protocol assignments
        || matches!(o, [198, 18..=19, _, _]) // Benchmarking
}

fn is_non_public_v6(v6: Ipv6Addr) -> bool {
    if let Some(mapped) = v6.to_ipv4_mapped() {
        return is_non_public_v4(mapped);
    }
    v6.is_loopback()
        || v6.is_unspecified()
        || v6.is_unique_local()
        || v6.is_unicast_link_local()
        || v6.is_multicast()
}

pub fn is_blocked_hostname(host: &str) -> bool {
    let h = host.trim_end_matches('.').to_ascii_lowercase();
    if h == "localhost"
        || h.ends_with(".localhost")
        || h == "localhost.localdomain"
        || h == "ip6-localhost"
        || h == "ip6-loopback"
        || h == "metadata.google.internal"
    {
        return true;
    }
    if let Ok(ip) = h.parse::<IpAddr>() {
        return is_non_public_ip(ip);
    }
    false
}

/// Validates scheme (http/https), blocks localhost and private/reserved IPs (and DNS resolutions to them),
/// unless `allow_private` is explicitly enabled for local testing.
pub fn validate_public_url(raw: &str, allow_private: bool) -> Result<ParsedHttpUrl> {
    let parsed = parse_http_url(raw)?;
    if !allow_private && is_blocked_hostname(&parsed.host) {
        return Err(KavalanError::InvalidInput(format!(
            "Blocked target '{}': localhost and private/reserved addresses are not permitted",
            parsed.host
        )));
    }

    if !allow_private && parsed.host.parse::<IpAddr>().is_err() {
        // If DNS resolves locally, verify none of the resolved IPs are private/loopback.
        // If DNS fails to resolve (e.g. offline or NXDOMAIN), allow the collector to record DNS Failure.
        if let Ok(ips) = resolve_a_sync(&parsed.host) {
            for ip_str in ips {
                if let Ok(ip) = ip_str.parse::<IpAddr>() {
                    if is_non_public_ip(ip) {
                        return Err(KavalanError::InvalidInput(format!(
                            "Blocked target '{}': resolved to private/reserved IP {ip}",
                            parsed.host
                        )));
                    }
                }
            }
        }
    }

    Ok(parsed)
}

/// Checks if a URL's query string appears to contain personal data (victim PII, credentials, or tokens).
pub fn detect_pii_in_query(query: Option<&str>) -> Option<String> {
    let q = query?;
    if q.trim().is_empty() {
        return None;
    }

    let pii_keys = [
        "email", "e-mail", "mail", "phone", "mobile", "tel", "contact", "name", "full_name",
        "fullname", "fname", "lname", "first_name", "last_name", "aadhaar", "aadhar", "uid",
        "pan", "ssn", "passport", "dob", "birth", "address", "addr", "account", "acct",
        "acc_no", "account_no", "ifsc", "upi", "vpa", "card", "cvv", "otp", "pin", "password",
        "passwd", "secret", "token", "auth", "victim", "complainant",
    ];

    let email_re = Regex::new(r"(?i)^[^@\s]+@[^@\s]+\.[^@\s]+$").ok()?;
    let phone_re = Regex::new(r"^(?:\+?\d[\d\-\s]{8,14}\d)$").ok()?;
    let aadhaar_re = Regex::new(r"^\d{12}$").ok()?;
    let pan_re = Regex::new(r"^[A-Z]{5}\d{4}[A-Z]$").ok()?;

    let mut flagged: Vec<String> = Vec::new();
    for pair in q.split('&') {
        let (raw_k, raw_v) = pair.split_once('=').unwrap_or((pair, ""));
        let key = percent_decode_basic(raw_k).to_ascii_lowercase();
        let val = percent_decode_basic(raw_v);

        if pii_keys.iter().any(|p| key == *p || key.contains(p)) && !val.is_empty() {
            flagged.push(format!("query key '{key}'"));
            continue;
        }
        if !val.is_empty()
            && (email_re.is_match(&val)
                || phone_re.is_match(&val)
                || aadhaar_re.is_match(&val)
                || pan_re.is_match(&val))
        {
            flagged.push(format!("value in '{key}'"));
        }
    }

    if flagged.is_empty() {
        None
    } else {
        flagged.sort();
        flagged.dedup();
        Some(format!(
            "Warning: URL query string appears to contain personal data ({}). Verify no victim PII is sent externally before allowing.",
            flagged.join(", ")
        ))
    }
}

fn percent_decode_basic(input: &str) -> String {
    let plus_fixed = input.replace('+', " ");
    let bytes = plus_fixed.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_http_schemes_and_credentials() {
        assert!(validate_public_url("file:///C:/Windows/win.ini", false).is_err());
        assert!(validate_public_url("javascript:alert(1)", false).is_err());
        assert!(validate_public_url("ftp://example.test/file", false).is_err());
        assert!(validate_public_url("https://user:pass@example.test/", false).is_err());
    }

    #[test]
    fn blocks_localhost_and_private_ips() {
        assert!(validate_public_url("http://localhost:8080/", false).is_err());
        assert!(validate_public_url("http://127.0.0.1:8765/health", false).is_err());
        assert!(validate_public_url("http://10.0.0.1/admin", false).is_err());
        assert!(validate_public_url("http://172.16.5.4/login", false).is_err());
        assert!(validate_public_url("http://192.168.1.1/", false).is_err());
        assert!(validate_public_url("http://169.254.169.254/latest/meta-data/", false).is_err());
        assert!(validate_public_url("http://100.64.0.1/", false).is_err());
        assert!(validate_public_url("http://[::1]:8080/", false).is_err());
        assert!(validate_public_url("http://[::ffff:127.0.0.1]/", false).is_err());
    }

    #[test]
    fn allows_private_ip_only_with_test_override() {
        assert!(validate_public_url("http://127.0.0.1:8080/test", true).is_ok());
    }

    #[test]
    fn detects_pii_in_query_string() {
        let warn_email = detect_pii_in_query(Some("ref=123&email=victim%40example.test"));
        assert!(warn_email.is_some());
        let warn_phone = detect_pii_in_query(Some("q=9876543210"));
        assert!(warn_phone.is_some());
        let warn_aadhaar = detect_pii_in_query(Some("id=123456789012"));
        assert!(warn_aadhaar.is_some());
        assert!(detect_pii_in_query(Some("ref=8821&page=2")).is_none());
    }
}
