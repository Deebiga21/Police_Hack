use crate::contracts::case_record::{
    BlacklistStatus, CaptureStatus, CaseRecord, IllegalGatewayIndicator, PaymentIntel,
    PaymentRedFlag, RedFlagCategory, RiskLevel, WebsiteRedFlag, WebsiteRisk,
};
use crate::db::weights::ScoringWeights;

pub fn compute_payment_risk(payment_intel: &PaymentIntel, weights: &ScoringWeights) -> f64 {
    let (score, _, _) =
        compute_payment_risk_with_criteria(payment_intel, &CaptureStatus::Success, weights);
    score
}

pub fn compute_payment_risk_with_criteria(
    payment_intel: &PaymentIntel,
    capture_status: &CaptureStatus,
    weights: &ScoringWeights,
) -> (f64, Vec<String>, Vec<String>) {
    let has_payment_surface = !payment_intel.modes.is_empty()
        || !payment_intel.upi_ids.is_empty()
        || !payment_intel.payment_red_flags.is_empty()
        || payment_intel.gateway_domain.is_some();

    if *capture_status != CaptureStatus::Success && !has_payment_surface {
        return (
            0.0,
            Vec::new(),
            vec![format!(
                "Payment surface ({capture_status:?} — could not be checked)"
            )],
        );
    }

    let applicable = vec![
        "Payment gateway check".to_string(),
        "Anonymous transfer check".to_string(),
        "Suspicious payment indicators".to_string(),
        "Illegal/unauthorised gateway".to_string(),
    ];

    let max_weight = weights.weight_payment_gateway
        + weights.weight_anonymous_indicator
        + weights.weight_suspicious_indicator
        + weights.weight_illegal_gateway;

    if max_weight <= 0.0 {
        return (0.0, applicable, Vec::new());
    }

    let mut triggered = 0.0;
    if payment_intel.gateway_domain.is_none() && has_payment_surface {
        triggered += weights.weight_payment_gateway;
    }
    if payment_intel.anonymous_indicator {
        triggered += weights.weight_anonymous_indicator;
    }
    if payment_intel.suspicious_indicator || !payment_intel.payment_red_flags.is_empty() {
        triggered += weights.weight_suspicious_indicator;
    }
    match payment_intel.illegal_gateway_indicator {
        IllegalGatewayIndicator::Yes => triggered += weights.weight_illegal_gateway,
        IllegalGatewayIndicator::RequiresVerification => {
            triggered += weights.weight_illegal_gateway * 0.6;
        }
        IllegalGatewayIndicator::No => {}
    }

    // Add bounded bonus for multiple distinct payment red flags
    let flag_bonus = (payment_intel.payment_red_flags.len() as f64) * 5.0;
    let pct = (((triggered + flag_bonus) / max_weight) * 100.0).min(100.0);
    ((pct * 10.0).round() / 10.0, applicable, Vec::new())
}

#[allow(dead_code)]
pub fn compute_red_flag_percentage(website_red_flags: &[WebsiteRedFlag]) -> f64 {
    if website_red_flags.is_empty() {
        return 0.0;
    }
    let total_weight: f64 = website_red_flags.iter().map(|f| f.weight).sum();
    let max_possible = (website_red_flags.len() as f64) * 25.0;
    ((total_weight / max_possible.max(1.0)) * 100.0).min(100.0)
}

pub fn compute_risk_level_with_thresholds(score: f64, weights: &ScoringWeights) -> RiskLevel {
    if score >= weights.threshold_critical {
        RiskLevel::Critical
    } else if score >= weights.threshold_high {
        RiskLevel::High
    } else if score >= weights.threshold_medium {
        RiskLevel::Medium
    } else {
        RiskLevel::Low
    }
}

pub fn compute_risk_level(payment_risk_score: f64, red_flag_percentage: f64) -> RiskLevel {
    let combined = (payment_risk_score + red_flag_percentage) / 2.0;
    compute_risk_level_with_thresholds(combined, &ScoringWeights::default())
}

pub fn classify_fraud(
    domain: &str,
    text_excerpt: Option<&str>,
    payment_flags: &[PaymentRedFlag],
    website_flags: &[WebsiteRedFlag],
) -> (String, f64, Vec<WebsiteRedFlag>) {
    let mut fraud_type = "Undetermined".to_string();
    let mut confidence = 0.0;
    let mut all_flags: Vec<WebsiteRedFlag> = website_flags.to_vec();

    let domain_lower = domain.to_lowercase();
    if domain_lower.contains("bank")
        || domain_lower.contains("secure")
        || domain_lower.contains("verify")
        || domain_lower.contains("kyc")
    {
        all_flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Domain,
            label: "Suspicious domain keywords".to_string(),
            weight: 15.0,
            reason:
                "Domain contains banking, KYC, or verification keywords commonly used in phishing"
                    .to_string(),
        });
        fraud_type = "Phishing".to_string();
        confidence += 30.0;
    }

    if domain_lower.contains("upi")
        || domain_lower.contains("pay")
        || domain_lower.contains("wallet")
    {
        all_flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Payment,
            label: "Payment-themed domain".to_string(),
            weight: 10.0,
            reason: "Domain implies payment or wallet collection".to_string(),
        });
        if fraud_type == "Undetermined" {
            fraud_type = "Fraudulent Payment".to_string();
        }
        confidence += 20.0;
    }

    if let Some(text) = text_excerpt {
        let text_lower = text.to_lowercase();
        if text_lower.contains("otp")
            || text_lower.contains("password")
            || text_lower.contains("login")
        {
            all_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Content,
                label: "Credential harvesting indicators".to_string(),
                weight: 20.0,
                reason: "Captured page text references OTP, password, or login credentials"
                    .to_string(),
            });
            fraud_type = "Phishing".to_string();
            confidence += 30.0;
        }
        if text_lower.contains("urgent")
            || text_lower.contains("immediate")
            || text_lower.contains("blocked")
        {
            all_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Content,
                label: "Urgency / threat tactics".to_string(),
                weight: 10.0,
                reason: "Page uses urgency or account-blocking claims to pressure victims"
                    .to_string(),
            });
            confidence += 10.0;
        }
    }

    for flag in payment_flags {
        confidence += flag.weight * 0.4;
    }

    (fraud_type, confidence.min(100.0), all_flags)
}

/// Evaluates all payment + website red flags using configurable weights & thresholds,
/// strictly excluding criteria that could not be checked (never counted as safe).
pub fn evaluate_case_risk(
    case: &CaseRecord,
    prior_upis: &[String],
    weights: &ScoringWeights,
) -> (PaymentIntel, WebsiteRisk) {
    let mut payment = case.payment_intel.clone();

    // Detect changing payment identifiers compared to prior records for the same domain
    if !prior_upis.is_empty() && !payment.upi_ids.is_empty() {
        let changed = payment.upi_ids.iter().any(|u| !prior_upis.contains(u));
        if changed
            && !payment
                .payment_red_flags
                .iter()
                .any(|f| f.code == "PAY_CHANGING_ID")
        {
            payment.payment_red_flags.push(PaymentRedFlag {
                code: "PAY_CHANGING_ID".to_string(),
                label: "Changing payment identifiers".to_string(),
                weight: weights.weight_suspicious_indicator,
                reason: "Current UPI/payment handle differs from prior records for this domain"
                    .to_string(),
            });
            payment.suspicious_indicator = true;
        }
    }

    let (pay_score, pay_app, pay_excl) =
        compute_payment_risk_with_criteria(&payment, &case.capture.status, weights);
    payment.payment_risk_score = pay_score;
    payment.payment_applicable_criteria = pay_app.clone();
    payment.payment_excluded_criteria = pay_excl.clone();

    let mut applicable_criteria = Vec::new();
    let mut excluded_criteria = Vec::new();
    let mut website_flags: Vec<WebsiteRedFlag> = Vec::new();
    let mut weighted_score = 0.0;
    let mut max_applicable_weight = 0.0;

    // 1. Domain age / expiry criterion (excluded if WHOIS/RDAP missing and not DomainExpired)
    if case.domain_intel.domain_age_days.is_some()
        || case.capture.status == CaptureStatus::DomainExpired
    {
        applicable_criteria.push("Domain age & expiry".to_string());
        max_applicable_weight += weights.weight_domain_age;
        if case.capture.status == CaptureStatus::DomainExpired {
            weighted_score += weights.weight_domain_age;
            website_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Domain,
                label: "Domain expired".to_string(),
                weight: weights.weight_domain_age,
                reason: "Domain registration appears expired or pending renewal".to_string(),
            });
        } else if let Some(age) = case.domain_intel.domain_age_days {
            if age <= 90 {
                weighted_score += weights.weight_domain_age;
                website_flags.push(WebsiteRedFlag {
                    category: RedFlagCategory::Domain,
                    label: "Newly registered domain".to_string(),
                    weight: weights.weight_domain_age,
                    reason: format!("Domain is only {age} day(s) old (<= 90 days threshold)"),
                });
            }
        }
    } else {
        excluded_criteria.push("Domain age (WHOIS/RDAP not available)".to_string());
    }

    // 2. Blacklist / threat feed criterion (excluded if check returned Unknown)
    if case.blacklist_status != BlacklistStatus::Unknown {
        applicable_criteria.push("Blacklist & local threat feeds".to_string());
        max_applicable_weight += weights.weight_blacklist_match;
        if matches!(
            case.blacklist_status,
            BlacklistStatus::ConfirmedBlacklisted
                | BlacklistStatus::Reported
                | BlacklistStatus::Suspected
        ) {
            let factor = match case.blacklist_status {
                BlacklistStatus::ConfirmedBlacklisted => 1.0,
                BlacklistStatus::Reported => 0.7,
                _ => 0.4,
            };
            let w = (weights.weight_blacklist_match * factor * 10.0).round() / 10.0;
            weighted_score += w;
            website_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Correlation,
                label: format!("Blacklist status: {:?}", case.blacklist_status),
                weight: w,
                reason: format!(
                    "Indicator matched local threat feed / prior reports ({})",
                    case.blacklist_source.as_deref().unwrap_or("Local DB")
                ),
            });
        }
    } else {
        excluded_criteria.push("Blacklist check (status Unknown / failed)".to_string());
    }

    // 3. Domain keywords & infrastructure correlation criterion
    if !case.domain.trim().is_empty() {
        applicable_criteria.push("Domain & infrastructure correlation".to_string());
        max_applicable_weight += weights.weight_lookalike;
        let dom_low = case.domain.to_lowercase();
        let has_lookalike_or_link = !case.related_domains.is_empty();
        let has_susp_kw = [
            "bank", "secure", "verify", "kyc", "refund", "gov", "support",
        ]
        .iter()
        .any(|k| dom_low.contains(k));
        if has_lookalike_or_link || has_susp_kw {
            weighted_score += weights.weight_lookalike;
            let reason = if has_lookalike_or_link {
                format!(
                    "Correlated with {} related domain(s) via shared infrastructure/look-alike",
                    case.related_domains.len()
                )
            } else {
                "Domain uses high-risk impersonation/verification keywords".to_string()
            };
            website_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Correlation,
                label: "Domain/Infrastructure red flag".to_string(),
                weight: weights.weight_lookalike,
                reason,
            });
        }
    } else {
        excluded_criteria.push("Domain & correlation (domain empty)".to_string());
    }

    // 4. Page content & forms criterion (excluded unless capture actually succeeded!)
    if case.capture.status == CaptureStatus::Success && case.capture.visible_text_excerpt.is_some()
    {
        applicable_criteria.push("Captured page content & forms".to_string());
        max_applicable_weight += weights.weight_content_red_flags;
        let sig = &case.capture.page_signals;
        let text_low = case
            .capture
            .visible_text_excerpt
            .as_deref()
            .unwrap_or("")
            .to_lowercase();
        let has_content_risk = sig.has_login_form
            || !sig.suspicious_claims.is_empty()
            || text_low.contains("otp")
            || text_low.contains("password");
        if has_content_risk {
            weighted_score += weights.weight_content_red_flags;
            let mut parts = Vec::new();
            if sig.has_login_form {
                parts.push("login/password form".to_string());
            }
            if !sig.suspicious_claims.is_empty() {
                parts.push(sig.suspicious_claims.join(", "));
            }
            if parts.is_empty() {
                parts.push("credential/OTP prompts in page text".to_string());
            }
            website_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Content,
                label: "Suspicious page content / forms".to_string(),
                weight: weights.weight_content_red_flags,
                reason: format!("Observed: {}", parts.join("; ")),
            });
        }
    } else {
        excluded_criteria.push(format!(
            "Page content & forms (Capture: {:?} — excluded, not counted safe)",
            case.capture.status
        ));
    }

    // 5. Payment criteria aggregated into overall risk if payment surface was checked
    if !pay_app.is_empty() {
        applicable_criteria.extend(pay_app);
        let pay_max = weights.weight_payment_gateway
            + weights.weight_anonymous_indicator
            + weights.weight_suspicious_indicator
            + weights.weight_illegal_gateway;
        max_applicable_weight += pay_max;
        weighted_score += (pay_score / 100.0) * pay_max;
        for pf in &payment.payment_red_flags {
            website_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Payment,
                label: pf.label.clone(),
                weight: pf.weight,
                reason: pf.reason.clone(),
            });
        }
    } else {
        excluded_criteria.extend(pay_excl);
    }

    let red_flag_percentage = if max_applicable_weight > 0.0 {
        ((weighted_score / max_applicable_weight) * 100.0).min(100.0)
    } else {
        0.0
    };
    let rounded_pct = (red_flag_percentage * 10.0).round() / 10.0;
    let rounded_weighted = (weighted_score * 10.0).round() / 10.0;
    let rounded_max = (max_applicable_weight * 10.0).round() / 10.0;
    let risk_level = compute_risk_level_with_thresholds(rounded_pct, weights);
    let flag_count = website_flags.len();

    let (fraud_type, ai_confidence, _) = classify_fraud(
        &case.domain,
        case.capture.visible_text_excerpt.as_deref(),
        &payment.payment_red_flags,
        &[],
    );

    let risk = WebsiteRisk {
        website_type: if case.website_risk.website_type.is_empty() {
            "Undetermined".to_string()
        } else {
            case.website_risk.website_type.clone()
        },
        fraud_type,
        ai_confidence,
        website_red_flags: website_flags,
        red_flag_percentage: rounded_pct,
        risk_level,
        flag_count,
        applicable_criteria,
        excluded_criteria,
        weighted_score: rounded_weighted,
        max_applicable_weight: rounded_max,
        ..Default::default()
    };

    (payment, risk)
}

pub fn build_website_risk(
    domain: &str,
    text_excerpt: Option<&str>,
    payment_intel: &PaymentIntel,
    weights: &ScoringWeights,
) -> WebsiteRisk {
    let mut temp = CaseRecord::default();
    temp.domain = domain.to_string();
    temp.capture.status = if text_excerpt.is_some() {
        CaptureStatus::Success
    } else {
        CaptureStatus::PageUnavailable
    };
    temp.capture.visible_text_excerpt = text_excerpt.map(|s| s.to_string());
    temp.payment_intel = payment_intel.clone();
    let (_, risk) = evaluate_case_risk(&temp, &[], weights);
    risk
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn excludes_unchecked_criteria_instead_of_counting_safe() {
        let mut c = CaseRecord::default();
        c.domain = "new-bank-verify.test".into();
        c.capture.status = CaptureStatus::Captcha;
        c.capture.visible_text_excerpt = None;
        c.blacklist_status = BlacklistStatus::Unknown;
        c.domain_intel.domain_age_days = None;

        let weights = ScoringWeights::default();
        let (_, risk) = evaluate_case_risk(&c, &[], &weights);

        assert!(risk.excluded_criteria.iter().any(|s| s.contains("Captcha")));
        assert!(
            risk.excluded_criteria
                .iter()
                .any(|s| s.contains("Domain age"))
        );
        assert!(
            risk.excluded_criteria
                .iter()
                .any(|s| s.contains("Blacklist"))
        );
        assert_eq!(
            risk.applicable_criteria,
            vec!["Domain & infrastructure correlation"]
        );
        assert_eq!(risk.red_flag_percentage, 100.0);
        assert_eq!(risk.risk_level, RiskLevel::Critical);
    }

    #[test]
    fn flags_changing_payment_identifiers() {
        let mut c = CaseRecord::default();
        c.domain = "shop.test".into();
        c.capture.status = CaptureStatus::Success;
        c.capture.visible_text_excerpt = Some("Pay now".into());
        c.payment_intel.modes = vec!["UPI".into()];
        c.payment_intel.upi_ids = vec!["newid@okaxis".into()];

        let (payment, risk) =
            evaluate_case_risk(&c, &["oldid@okaxis".into()], &ScoringWeights::default());
        assert!(
            payment
                .payment_red_flags
                .iter()
                .any(|f| f.code == "PAY_CHANGING_ID")
        );
        assert!(risk.flag_count >= 1);
    }
}
