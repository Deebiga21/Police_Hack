use crate::contracts::case_record::{
    ActionRecommended, BlacklistHit, BlacklistIntel, BlacklistStatus, CaseRecord, IntelStatus,
    PriorActionMatch, PriorComplaintMatch, VerificationStatus,
};
use crate::db::blacklist::{self, find_blacklist_matches};
use crate::db::cases::list_cases;
use crate::db::snapshots::list_snapshots_for_domain;
use crate::error::Result;
use crate::intel::correlation::correlate_case_with_peers;
use crate::intel::dns::is_private_or_loopback;
use chrono::Utc;
use rusqlite::Connection;

pub enum BlacklistMatch {
    None,
    Reported,
    Blacklisted(String), // source
}

pub fn check_blacklist(conn: &Connection, domain: &str) -> Result<BlacklistMatch> {
    if blacklist::is_blacklisted(conn, domain)? {
        let status = blacklist::blacklist_status(conn, domain)?;
        if status.starts_with("Confirmed") {
            return Ok(BlacklistMatch::Blacklisted(
                status.split('|').next().unwrap_or("").to_string(),
            ));
        }
        return Ok(BlacklistMatch::Reported);
    }
    Ok(BlacklistMatch::None)
}

/// Evaluates a case against local threat feeds, internal DB, prior complaints, and prior actions.
/// Never crashes on check failure: returns `BlacklistStatus::Unknown` with `error_detail`.
/// Always sets `is_indicator_only = true` (a match is an indicator, not a verdict of fraud).
pub fn evaluate_case_blacklist(conn: &Connection, case: &CaseRecord) -> BlacklistIntel {
    let checked_at = Some(Utc::now().to_rfc3339());
    match evaluate_inner(conn, case, checked_at.clone()) {
        Ok(intel) => intel,
        Err(e) => BlacklistIntel {
            status: BlacklistStatus::Unknown,
            is_indicator_only: true,
            checked_at,
            error_detail: Some(format!("Blacklist check failed: {e}")),
            matches: Vec::new(),
            previous_complaints: Vec::new(),
            previous_actions: Vec::new(),
        },
    }
}

fn evaluate_inner(
    conn: &Connection,
    case: &CaseRecord,
    checked_at: Option<String>,
) -> Result<BlacklistIntel> {
    let mut candidates = Vec::new();
    let dom = case.domain.trim().to_ascii_lowercase();
    if !dom.is_empty() {
        candidates.push(dom.clone());
        let labels: Vec<&str> = dom.split('.').collect();
        if labels.len() >= 3 {
            candidates.push(labels[labels.len() - 2..].join("."));
        }
    }
    candidates.extend(case.domain_intel.resolved_ips.iter().cloned());
    candidates.extend(case.domain_intel.nameservers.iter().cloned());
    candidates.extend(case.indicators.upi_ids.iter().cloned());
    candidates.extend(case.payment_intel.upi_ids.iter().cloned());

    let raw_hits = find_blacklist_matches(conn, &candidates)?;
    let matches: Vec<BlacklistHit> = raw_hits
        .into_iter()
        .map(|r| BlacklistHit {
            indicator: r.indicator,
            indicator_type: r.indicator_type,
            source: r.source,
            matched_at: r.added_at,
            reason: r.reason,
            category: r.category,
            source_reliability: r.source_reliability,
            confidence: r.confidence,
        })
        .collect();

    let all_cases = list_cases(conn)?;
    let mut previous_complaints = Vec::new();
    let mut previous_actions = Vec::new();

    for other in &all_cases {
        if other.id == case.id {
            continue;
        }
        let same_domain = !dom.is_empty() && other.domain.eq_ignore_ascii_case(&dom);
        let shared_ip = other
            .domain_intel
            .resolved_ips
            .iter()
            .any(|ip| case.domain_intel.resolved_ips.contains(ip));
        let shared_upi =
            other.payment_intel.upi_ids.iter().any(|u| {
                case.payment_intel.upi_ids.contains(u) || case.indicators.upi_ids.contains(u)
            });

        let matched_on = if same_domain {
            Some("Domain".to_string())
        } else if shared_ip {
            Some("Shared IP".to_string())
        } else if shared_upi {
            Some("Shared UPI".to_string())
        } else {
            None
        };

        if let Some(reason) = matched_on {
            previous_complaints.push(PriorComplaintMatch {
                case_id: other.id.clone(),
                complaint_id: other.complaint_id.clone(),
                domain: other.domain.clone(),
                matched_on: reason,
                verification_status: format!("{:?}", other.verification.status),
            });

            if other.intel_status == IntelStatus::PreviouslyActioned
                || (other.verification.status == VerificationStatus::Confirmed
                    && matches!(
                        other.verification.action_recommended,
                        ActionRecommended::Block | ActionRecommended::Notice
                    ))
            {
                previous_actions.push(PriorActionMatch {
                    case_id: other.id.clone(),
                    complaint_id: other.complaint_id.clone(),
                    action: format!("{:?}", other.verification.action_recommended),
                    status: format!("{:?}", other.verification.status),
                    recorded_at: other
                        .capture
                        .captured_at
                        .clone()
                        .unwrap_or_else(|| "Recorded locally".to_string()),
                });
            }
        }
    }

    // Also include audit_log notice/block entries for matching domain cases
    if let Ok(mut stmt) = conn.prepare(
        "SELECT a.case_id, c.complaint_id, a.action, a.created_at
         FROM audit_log a
         JOIN cases c ON c.id = a.case_id
         WHERE lower(c.domain) = lower(?1) AND a.case_id != ?2
           AND a.action = 'generate_notice'",
    ) {
        if let Ok(rows) = stmt.query_map(rusqlite::params![dom, case.id], |row| {
            Ok(PriorActionMatch {
                case_id: row.get(0)?,
                complaint_id: row.get(1)?,
                action: row.get(2)?,
                status: "Draft generated".to_string(),
                recorded_at: row.get(3)?,
            })
        }) {
            for r in rows.flatten() {
                if !previous_actions
                    .iter()
                    .any(|p| p.case_id == r.case_id && p.action == r.action)
                {
                    previous_actions.push(r);
                }
            }
        }
    }

    let has_high = matches
        .iter()
        .any(|m| m.source_reliability == "High" || m.confidence >= 0.9);
    let has_medium = matches.iter().any(|m| m.source_reliability == "Medium");
    let has_low = matches.iter().any(|m| m.source_reliability == "Low");
    let has_private_ip = case
        .domain_intel
        .resolved_ips
        .iter()
        .any(|ip| is_private_or_loopback(ip));

    let status = if has_high {
        BlacklistStatus::ConfirmedBlacklisted
    } else if has_medium || !previous_complaints.is_empty() {
        BlacklistStatus::Reported
    } else if has_low || has_private_ip {
        BlacklistStatus::Suspected
    } else {
        BlacklistStatus::NotFound
    };

    Ok(BlacklistIntel {
        status,
        is_indicator_only: true,
        checked_at,
        error_detail: None,
        matches,
        previous_complaints,
        previous_actions,
    })
}

pub fn apply_blacklist_and_correlation(conn: &Connection, case: &mut CaseRecord) {
    let intel = evaluate_case_blacklist(conn, case);
    case.blacklist_status = intel.status.clone();
    case.blacklist_source = intel.matches.first().map(|m| m.source.clone());

    if !intel.previous_actions.is_empty() {
        case.intel_status = IntelStatus::PreviouslyActioned;
    } else if matches!(intel.status, BlacklistStatus::ConfirmedBlacklisted) {
        case.intel_status = IntelStatus::Blacklisted;
    } else if !intel.previous_complaints.is_empty() {
        case.intel_status = IntelStatus::PreviouslyReported;
    } else {
        case.intel_status = IntelStatus::New;
    }
    case.blacklist_intel = intel;

    // Wire 8-dimension correlation across stored cases + historical snapshots
    if let Ok(existing) = list_cases(conn) {
        let case_history = list_snapshots_for_domain(conn, &case.domain).unwrap_or_default();
        let mut peer_histories = std::collections::HashMap::new();
        for other in &existing {
            if !other.domain.is_empty() && !other.domain.eq_ignore_ascii_case(&case.domain) {
                let key = other.domain.trim().to_ascii_lowercase();
                peer_histories.entry(key).or_insert_with(|| {
                    list_snapshots_for_domain(conn, &other.domain).unwrap_or_default()
                });
            }
        }
        case.related_domains =
            correlate_case_with_peers(case, &existing, &case_history, &peer_histories);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{blacklist::add_blacklist_entry, cases::insert_case, schema};

    #[test]
    fn evaluates_high_medium_low_unknown_and_prior_history() {
        let conn = Connection::open_in_memory().unwrap();
        schema::init(&conn).unwrap();

        add_blacklist_entry(
            &conn,
            "phish-high.test",
            "domain",
            "CERT-In Local Feed",
            "Known phishing campaign",
            "PHISHING",
            "High",
            0.98,
            None,
        )
        .unwrap();
        add_blacklist_entry(
            &conn,
            "suspect-low.test",
            "domain",
            "Community Feed",
            "Newly observed lookalike",
            "LOOKALIKE",
            "Low",
            0.40,
            None,
        )
        .unwrap();

        let mut prior = CaseRecord::default();
        prior.id = "case-prior".into();
        prior.complaint_id = "TN-2026-001".into();
        prior.domain = "repeat-fraud.test".into();
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("prior.png");
        std::fs::write(&file, b"synthetic evidence").unwrap();
        prior.capture.screenshot_path = Some(file.to_string_lossy().into_owned());
        let hash = crate::db::cases::sha256_file(file.to_str().unwrap()).unwrap();
        prior.capture.screenshot_sha256 = Some(hash.clone());
        insert_case(&conn, &prior).unwrap();
        crate::commands::verify_case::verify_case_with_conn(
            &conn,
            &prior.id,
            "Confirmed",
            "Phishing",
            "Fixture review",
            "Notice",
            None,
            Some(true),
            Some(prior.id.clone()),
            Some(hash),
            None,
            None,
            Some("Fixture officer".into()),
        )
        .unwrap();

        let mut c_high = CaseRecord::default();
        c_high.id = "c1".into();
        c_high.domain = "phish-high.test".into();
        let res_high = evaluate_case_blacklist(&conn, &c_high);
        assert_eq!(res_high.status, BlacklistStatus::ConfirmedBlacklisted);
        assert!(res_high.is_indicator_only);
        assert_eq!(res_high.matches[0].source_reliability, "High");

        let mut c_low = CaseRecord::default();
        c_low.id = "c2".into();
        c_low.domain = "suspect-low.test".into();
        let res_low = evaluate_case_blacklist(&conn, &c_low);
        assert_eq!(res_low.status, BlacklistStatus::Suspected);

        let mut c_prior = CaseRecord::default();
        c_prior.id = "c3".into();
        c_prior.domain = "repeat-fraud.test".into();
        let res_prior = evaluate_case_blacklist(&conn, &c_prior);
        assert_eq!(res_prior.status, BlacklistStatus::Reported);
        assert_eq!(res_prior.previous_complaints.len(), 1);
        assert_eq!(res_prior.previous_actions.len(), 1);

        let mut c_clean = CaseRecord::default();
        c_clean.id = "c4".into();
        c_clean.domain = "clean-unknown.test".into();
        assert_eq!(
            evaluate_case_blacklist(&conn, &c_clean).status,
            BlacklistStatus::NotFound
        );

        // Failed check -> Unknown
        let broken_conn = Connection::open_in_memory().unwrap();
        let failed = evaluate_case_blacklist(&broken_conn, &c_clean);
        assert_eq!(failed.status, BlacklistStatus::Unknown);
        assert!(failed.error_detail.is_some());
    }
}
