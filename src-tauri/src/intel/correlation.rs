#![allow(dead_code)]

use crate::contracts::case_record::RelatedDomain;

use levenshtein::levenshtein;

pub fn is_lookalike(domain: &str, other: &str, threshold: usize) -> bool {
    let d1 = strip_suffix(domain);
    let d2 = strip_suffix(other);
    let dist = levenshtein(d1, d2);
    dist <= threshold && d1 != d2
}

fn strip_suffix(domain: &str) -> &str {
    domain.trim_end_matches(".com")
        .trim_end_matches(".in")
        .trim_end_matches(".net")
        .trim_end_matches(".org")
        .trim_end_matches(".co")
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
        let relation = if shared_ip.contains(other) {
            Some("Shared IP")
        } else if shared_ns.contains(other) {
            Some("Shared NS")
        } else if shared_ssl.contains(other) {
            Some("Shared SSL")
        } else if shared_upi.contains(other) {
            Some("Shared UPI")
        } else if is_lookalike(domain, other, 2) {
            Some("Look-alike")
        } else {
            None
        };

        if let Some(r) = relation {
            related.push(RelatedDomain {
                domain: other.clone(),
                relation_type: parse_relation_type(r),
            });
        }
    }

    related
}

fn parse_relation_type(s: &str) -> crate::contracts::case_record::RelationType {
    match s {
        "Shared IP" => crate::contracts::case_record::RelationType::SharedIp,
        "Shared NS" => crate::contracts::case_record::RelationType::SharedNs,
        "Shared SSL" => crate::contracts::case_record::RelationType::SharedSsl,
        "Redirect" => crate::contracts::case_record::RelationType::Redirect,
        "Shared UPI" => crate::contracts::case_record::RelationType::SharedUpI,
        "Look-alike" => crate::contracts::case_record::RelationType::LookAlike,
        _ => crate::contracts::case_record::RelationType::LookAlike,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_lookalike_detection() {
        assert!(is_lookalike("paytm.com", "paytmm.com", 2));
        assert!(!is_lookalike("google.com", "microsoft.com", 2));
    }
}
