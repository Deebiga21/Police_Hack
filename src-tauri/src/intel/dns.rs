use hickory_resolver::proto::rr::RecordType;
use hickory_resolver::Resolver;

pub fn resolve_a(domain: &str) -> Result<Vec<String>, String> {
    let resolver = Resolver::from_system_conf()
        .map_err(|e| format!("resolver config: {e}"))?;
    let response = resolver.lookup_ip(domain)
        .map_err(|e| format!("DNS A lookup failed for {domain}: {e}"))?;
    let ips: Vec<String> = response.iter().map(|ip| ip.to_string()).collect();
    Ok(ips)
}

pub fn resolve_aaaa(domain: &str) -> Result<Vec<String>, String> {
    let resolver = Resolver::from_system_conf()
        .map_err(|e| format!("resolver config: {e}"))?;
    let response = resolver.ipv6_lookup(domain)
        .map_err(|e| format!("DNS AAAA lookup failed for {domain}: {e}"))?;
    let ips: Vec<String> = response.iter().map(|ip| ip.to_string()).collect();
    Ok(ips)
}

pub fn resolve_ns(domain: &str) -> Result<Vec<String>, String> {
    let resolver = Resolver::from_system_conf()
        .map_err(|e| format!("resolver config: {e}"))?;
    let response = resolver.ns_lookup(domain)
        .map_err(|e| format!("DNS NS lookup failed for {domain}: {e}"))?;
    let nss: Vec<String> = response.iter().map(|ns| ns.to_string()).collect();
    Ok(nss)
}

pub fn resolve_mx(domain: &str) -> Result<Vec<String>, String> {
    let resolver = Resolver::from_system_conf()
        .map_err(|e| format!("resolver config: {e}"))?;
    let response = resolver.mx_lookup(domain)
        .map_err(|e| format!("DNS MX lookup failed for {domain}: {e}"))?;
    let mxs: Vec<String> = response.iter().map(|mx| mx.exchange().to_string()).collect();
    Ok(mxs)
}

pub fn resolve_cname(domain: &str) -> Result<Vec<String>, String> {
    let resolver = Resolver::from_system_conf()
        .map_err(|e| format!("resolver config: {e}"))?;
    let response = resolver.lookup(domain, RecordType::CNAME)
        .map_err(|e| format!("DNS CNAME lookup failed for {domain}: {e}"))?;
    let cnames: Vec<String> = response.iter().map(|r| r.to_string()).collect();
    Ok(cnames)
}

pub fn resolve_txt(domain: &str) -> Result<Vec<String>, String> {
    let resolver = Resolver::from_system_conf()
        .map_err(|e| format!("resolver config: {e}"))?;
    let response = resolver.txt_lookup(domain)
        .map_err(|e| format!("DNS TXT lookup failed for {domain}: {e}"))?;
    let txts: Vec<String> = response.iter().map(|r| r.to_string()).collect();
    Ok(txts)
}

pub fn resolve_a_sync(domain: &str) -> Result<Vec<String>, String> {
    resolve_a(domain)
}

pub fn resolve_aaaa_sync(domain: &str) -> Result<Vec<String>, String> {
    resolve_aaaa(domain)
}

pub fn resolve_ns_sync(domain: &str) -> Result<Vec<String>, String> {
    resolve_ns(domain)
}

pub fn resolve_mx_sync(domain: &str) -> Result<Vec<String>, String> {
    resolve_mx(domain)
}

pub fn resolve_cname_sync(domain: &str) -> Result<Vec<String>, String> {
    resolve_cname(domain)
}

pub fn resolve_txt_sync(domain: &str) -> Result<Vec<String>, String> {
    resolve_txt(domain)
}

/// Detects well-known CDN/proxy providers from observed nameservers, CNAMEs, or hosting/ASN strings.
/// Returns None if no clear evidence exists (never guesses).
pub fn detect_cdn_proxy(
    nameservers: &[String],
    cnames: &[String],
    hosting_org: Option<&str>,
    asn: Option<&str>,
) -> Option<String> {
    let mut haystack = Vec::new();
    haystack.extend(nameservers.iter().map(|s| s.to_ascii_lowercase()));
    haystack.extend(cnames.iter().map(|s| s.to_ascii_lowercase()));
    if let Some(org) = hosting_org {
        haystack.push(org.to_ascii_lowercase());
    }
    if let Some(a) = asn {
        haystack.push(a.to_ascii_lowercase());
    }
    let joined = haystack.join(" ");

    let providers = [
        ("cloudflare", "Cloudflare"),
        ("akam", "Akamai"),
        ("cloudfront", "Amazon CloudFront"),
        ("fastly", "Fastly"),
        ("sucuri", "Sucuri"),
        ("incapsula", "Imperva / Incapsula"),
        ("imperva", "Imperva"),
        ("azurefd", "Azure Front Door"),
        ("ddos-guard", "DDoS-Guard"),
    ];
    for (needle, label) in providers {
        if joined.contains(needle) {
            return Some(label.to_string());
        }
    }
    None
}

pub fn is_private_or_loopback(ip: &str) -> bool {
    let parsed: std::net::IpAddr = match ip.parse() {
        Ok(p) => p,
        Err(_) => return true,
    };
    match parsed {
        std::net::IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || matches!(v4.octets(), [100, 64..=127, _, _]) // CGNAT
        }
        std::net::IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
                || v6.is_multicast()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_cdn_only_with_evidence() {
        assert_eq!(
            detect_cdn_proxy(&["ada.ns.cloudflare.com".into()], &[], None, None),
            Some("Cloudflare".into())
        );
        assert_eq!(
            detect_cdn_proxy(&["ns1.example-host.test".into()], &[], Some("Example Hosting"), None),
            None
        );
    }
}
