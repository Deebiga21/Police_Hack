use crate::contracts::case_record::{CaseRecord, RelatedDomain, RelationType};
use crate::db::snapshots::DomainSnapshot;
use chrono::{DateTime, NaiveDate};
use levenshtein::levenshtein;
use std::collections::{HashMap, HashSet};

pub fn is_lookalike(domain: &str, other: &str, threshold: usize) -> bool {
    let d1 = strip_suffix(domain);
    let d2 = strip_suffix(other);
    let dist = levenshtein(d1, d2);
    dist <= threshold && d1 != d2
}

fn strip_suffix(domain: &str) -> &str {
    domain
        .trim_end_matches(".com")
        .trim_end_matches(".in")
        .trim_end_matches(".net")
        .trim_end_matches(".org")
        .trim_end_matches(".co")
        .trim_end_matches(".test")
        .trim_end_matches(".example")
}

pub fn is_shared_cdn_or_hosting(case: &CaseRecord) -> bool {
    if case.domain_intel.cdn_proxy.is_some() {
        return true;
    }
    let org = case
        .domain_intel
        .hosting_org
        .as_deref()
        .unwrap_or("")
        .to_ascii_lowercase();
    let ns_joined = case.domain_intel.nameservers.join(" ").to_ascii_lowercase();
    let cdn_markers = [
        "cloudflare",
        "akamai",
        "cloudfront",
        "fastly",
        "incapsula",
        "imperva",
        "sucuri",
        "amazon",
        "google",
        "azure",
        "digitalocean",
        "hostinger",
        "godaddy",
        "hosting",
        "cdn",
    ];
    cdn_markers
        .iter()
        .any(|m| org.contains(m) || ns_joined.contains(m))
}

fn parse_date_naive(raw: Option<&str>) -> Option<NaiveDate> {
    let s = raw?.trim();
    if s.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
        return Some(dt.date_naive());
    }
    if s.len() >= 10 {
        return NaiveDate::parse_from_str(&s[..10], "%Y-%m-%d").ok();
    }
    None
}

pub fn build_related_domains(
    domain: &str,
    candidate_domains: &[String],
    shared_ip: &[String],
    shared_ns: &[String],
    shared_ssl: &[String],
    shared_upi: &[String],
) -> Vec<RelatedDomain> {
    let mut related = Vec::new();
    for other in candidate_domains {
        if other == domain {
            continue;
        }
        let item = if shared_ip.contains(other) {
            Some(("Shared IP", "Medium", "Shares resolved IP address"))
        } else if shared_ns.contains(other) {
            Some(("Shared NS", "Medium", "Shares authoritative nameserver"))
        } else if shared_ssl.contains(other) {
            Some(("Shared SSL", "Medium", "Shares SSL certificate subject/SAN"))
        } else if shared_upi.contains(other) {
            Some(("Shared UPI", "Strong", "Shares UPI payment identifier"))
        } else if is_lookalike(domain, other, 2) {
            Some(("Look-alike", "Medium", "Domain name is visually/lexically similar"))
        } else {
            None
        };

        if let Some((rel, strength, reason)) = item {
            related.push(RelatedDomain {
                domain: other.clone(),
                relation_type: parse_relation_type(rel),
                strength: strength.to_string(),
                reason: reason.to_string(),
                matched_value: None,
            });
        }
    }
    related
}

/// Correlates a case against peer cases across all 8 dimensions:
/// IP, NS, SSL certificate, registration pattern, payment ID, redirects, page references, and history.
/// Enforces: shared CDN or hosting alone is marked as a "Weak" link.
pub fn correlate_case_with_peers(
    case: &CaseRecord,
    peers: &[CaseRecord],
    case_history: &[DomainSnapshot],
    peer_histories: &HashMap<String, Vec<DomainSnapshot>>,
) -> Vec<RelatedDomain> {
    let mut links: Vec<RelatedDomain> = Vec::new();
    let case_dom = case.domain.trim().to_ascii_lowercase();
    if case_dom.is_empty() {
        return links;
    }

    let case_is_cdn_hosting = is_shared_cdn_or_hosting(case);
    let case_created = parse_date_naive(case.domain_intel.created_at.as_deref());
    let case_hist_ips: HashSet<String> = case_history
        .iter()
        .flat_map(|s| s.resolved_ips.iter().map(|ip| ip.to_ascii_lowercase()))
        .collect();

    for peer in peers {
        let peer_dom = peer.domain.trim().to_ascii_lowercase();
        if peer_dom.is_empty() || peer_dom == case_dom {
            continue;
        }
        let peer_is_cdn_hosting = is_shared_cdn_or_hosting(peer);
        let shared_cdn_only_context = case_is_cdn_hosting || peer_is_cdn_hosting;

        // 1. Shared IP (Weak if behind shared CDN/hosting alone)
        if let Some(ip) = case
            .domain_intel
            .resolved_ips
            .iter()
            .find(|ip| peer.domain_intel.resolved_ips.contains(ip))
        {
            let strength = if shared_cdn_only_context { "Weak" } else { "Strong" };
            let reason = if shared_cdn_only_context {
                format!(
                    "Shared CDN/hosting IP {ip} alone (weak link without non-CDN corroboration)"
                )
            } else {
                format!("Shares non-CDN resolved IP address {ip}")
            };
            links.push(RelatedDomain {
                domain: peer.domain.clone(),
                relation_type: RelationType::SharedIp,
                strength: strength.to_string(),
                reason,
                matched_value: Some(ip.clone()),
            });
        }

        // 2. Shared Nameserver (Weak if CDN NS)
        if let Some(ns) = case
            .domain_intel
            .nameservers
            .iter()
            .find(|ns| peer.domain_intel.nameservers.iter().any(|p| p.eq_ignore_ascii_case(ns)))
        {
            let ns_low = ns.to_ascii_lowercase();
            let is_cdn_ns = ns_low.contains("cloudflare") || ns_low.contains("awsdns") || ns_low.contains("akam");
            links.push(RelatedDomain {
                domain: peer.domain.clone(),
                relation_type: RelationType::SharedNs,
                strength: if is_cdn_ns { "Weak" } else { "Medium" }.to_string(),
                reason: if is_cdn_ns {
                    format!("Shares common CDN/DNS provider nameserver {ns} (weak link)")
                } else {
                    format!("Shares authoritative nameserver {ns}")
                },
                matched_value: Some(ns.clone()),
            });
        }

        // 3. Shared SSL Certificate (subject or SAN overlap)
        let ssl_match = match (&case.domain_intel.ssl_subject, &peer.domain_intel.ssl_subject) {
            (Some(s1), Some(s2)) if !s1.is_empty() && s1 == s2 => Some(s1.clone()),
            _ => case
                .domain_intel
                .ssl_san
                .iter()
                .find(|san| peer.domain_intel.ssl_san.contains(san))
                .cloned(),
        };
        if let Some(ssl_val) = ssl_match {
            links.push(RelatedDomain {
                domain: peer.domain.clone(),
                relation_type: RelationType::SharedSsl,
                strength: if shared_cdn_only_context { "Weak" } else { "Strong" }.to_string(),
                reason: format!("Shares SSL certificate subject/SAN ({ssl_val})"),
                matched_value: Some(ssl_val),
            });
        }

        // 4. Registration Pattern (same registrar + close creation date <= 7 days, or shared abuse/legal email)
        let mut reg_reasons = Vec::new();
        if let (Some(r1), Some(r2)) = (&case.domain_intel.registrar, &peer.domain_intel.registrar) {
            if !r1.is_empty() && r1.eq_ignore_ascii_case(r2) {
                if let (Some(d1), Some(d2)) = (case_created, parse_date_naive(peer.domain_intel.created_at.as_deref())) {
                    let diff = (d1 - d2).num_days().abs();
                    if diff <= 7 {
                        reg_reasons.push(format!("Same registrar '{r1}' registered within {diff} day(s)"));
                    }
                }
            }
        }
        if let Some(email) = case
            .domain_intel
            .legal_contact_emails
            .iter()
            .find(|e| peer.domain_intel.legal_contact_emails.contains(e))
        {
            reg_reasons.push(format!("Shared registrant/contact email {email}"));
        }
        if !reg_reasons.is_empty() {
            links.push(RelatedDomain {
                domain: peer.domain.clone(),
                relation_type: RelationType::RegistrationPattern,
                strength: "Medium".to_string(),
                reason: reg_reasons.join("; "),
                matched_value: None,
            });
        }

        // 5. Payment Identifier (shared UPI IDs)
        let case_upis: HashSet<String> = case
            .payment_intel
            .upi_ids
            .iter()
            .chain(case.indicators.upi_ids.iter())
            .map(|u| u.to_ascii_lowercase())
            .collect();
        if let Some(upi) = peer
            .payment_intel
            .upi_ids
            .iter()
            .chain(peer.indicators.upi_ids.iter())
            .find(|u| case_upis.contains(&u.to_ascii_lowercase()))
        {
            links.push(RelatedDomain {
                domain: peer.domain.clone(),
                relation_type: RelationType::SharedUpI,
                strength: "Strong".to_string(),
                reason: format!("Shares payment identifier {upi}"),
                matched_value: Some(upi.clone()),
            });
        }

        // 6. Redirects (redirect_chain or final_url points to peer domain or vice versa)
        let case_redir_hit = case
            .capture
            .redirect_chain
            .iter()
            .any(|u| u.to_ascii_lowercase().contains(&peer_dom))
            || case.final_url.to_ascii_lowercase().contains(&peer_dom);
        let peer_redir_hit = peer
            .capture
            .redirect_chain
            .iter()
            .any(|u| u.to_ascii_lowercase().contains(&case_dom))
            || peer.final_url.to_ascii_lowercase().contains(&case_dom);
        if case_redir_hit || peer_redir_hit {
            links.push(RelatedDomain {
                domain: peer.domain.clone(),
                relation_type: RelationType::Redirect,
                strength: "Strong".to_string(),
                reason: "HTTP redirect chain links these two domains".to_string(),
                matched_value: Some(peer.final_url.clone()),
            });
        }

        // 7. Page References (shared contacts: email, phone, Telegram, WhatsApp, or URL mention in page)
        let mut page_refs = Vec::new();
        if let Some(em) = case.indicators.emails.iter().find(|e| peer.indicators.emails.contains(e)) {
            page_refs.push(format!("shared email {em}"));
        }
        if let Some(ph) = case.indicators.phones.iter().find(|p| peer.indicators.phones.contains(p)) {
            page_refs.push(format!("shared phone {ph}"));
        }
        if let Some(tg) = case.indicators.telegram.iter().find(|t| peer.indicators.telegram.contains(t)) {
            page_refs.push(format!("shared Telegram @{tg}"));
        }
        if case
            .capture
            .visible_text_excerpt
            .as_deref()
            .unwrap_or("")
            .to_ascii_lowercase()
            .contains(&peer_dom)
            || case.indicators.urls.iter().any(|u| u.to_ascii_lowercase().contains(&peer_dom))
        {
            page_refs.push(format!("page references {peer_dom}"));
        }
        if !page_refs.is_empty() {
            links.push(RelatedDomain {
                domain: peer.domain.clone(),
                relation_type: RelationType::PageReference,
                strength: "Strong".to_string(),
                reason: format!("Page reference overlap: {}", page_refs.join(", ")),
                matched_value: None,
            });
        }

        // 8. History (historical DNS/IP snapshots)
        if let Some(p_snaps) = peer_histories.get(&peer_dom) {
            let p_hist_ips: HashSet<String> = p_snaps
                .iter()
                .flat_map(|s| s.resolved_ips.iter().map(|ip| ip.to_ascii_lowercase()))
                .collect();
            if let Some(hist_ip) = case_hist_ips.intersection(&p_hist_ips).next() {
                links.push(RelatedDomain {
                    domain: peer.domain.clone(),
                    relation_type: RelationType::HistoricalOverlap,
                    strength: if shared_cdn_only_context { "Weak" } else { "Medium" }.to_string(),
                    reason: format!("Historical DNS/IP snapshot overlap on {hist_ip}"),
                    matched_value: Some(hist_ip.clone()),
                });
            }
        }

        // 9. Look-alike domain name
        if is_lookalike(&case.domain, &peer.domain, 2) {
            links.push(RelatedDomain {
                domain: peer.domain.clone(),
                relation_type: RelationType::LookAlike,
                strength: "Medium".to_string(),
                reason: format!("Lexical look-alike domain (edit distance <= 2 from {})", case.domain),
                matched_value: None,
            });
        }
    }

    links
}

fn parse_relation_type(s: &str) -> RelationType {
    match s {
        "Shared IP" => RelationType::SharedIp,
        "Shared NS" => RelationType::SharedNs,
        "Shared SSL" => RelationType::SharedSsl,
        "Registration Pattern" => RelationType::RegistrationPattern,
        "Redirect" => RelationType::Redirect,
        "Shared UPI" => RelationType::SharedUpI,
        "Page Reference" => RelationType::PageReference,
        "Historical Overlap" => RelationType::HistoricalOverlap,
        "Look-alike" => RelationType::LookAlike,
        _ => RelationType::LookAlike,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_cdn_alone_is_marked_weak_while_upi_and_redirect_are_strong() {
        let mut c1 = CaseRecord::default();
        c1.domain = "site-a.test".into();
        c1.domain_intel.resolved_ips = vec!["192.0.2.10".into()];
        c1.domain_intel.cdn_proxy = Some("Cloudflare".into());
        c1.payment_intel.upi_ids = vec!["fraud@okaxis".into()];
        c1.capture.redirect_chain = vec!["https://site-a.test/".into(), "https://site-b.test/pay".into()];

        let mut c2 = CaseRecord::default();
        c2.domain = "site-b.test".into();
        c2.domain_intel.resolved_ips = vec!["192.0.2.10".into()];
        c2.domain_intel.cdn_proxy = Some("Cloudflare".into());
        c2.payment_intel.upi_ids = vec!["fraud@okaxis".into()];

        let links = correlate_case_with_peers(&c1, &[c2], &[], &HashMap::new());
        let ip_link = links.iter().find(|l| l.relation_type == RelationType::SharedIp).unwrap();
        assert_eq!(ip_link.strength, "Weak");
        assert!(ip_link.reason.contains("weak link"));

        let upi_link = links.iter().find(|l| l.relation_type == RelationType::SharedUpI).unwrap();
        assert_eq!(upi_link.strength, "Strong");

        let redir_link = links.iter().find(|l| l.relation_type == RelationType::Redirect).unwrap();
        assert_eq!(redir_link.strength, "Strong");
    }
}
