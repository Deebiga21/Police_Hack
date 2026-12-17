use crate::contracts::case_record::{
    IllegalGatewayIndicator, PaymentRedFlag, PaymentIntel, RedFlagCategory,
    RiskLevel, WebsiteRedFlag, WebsiteRisk,
};
use crate::db::weights::ScoringWeights;

pub fn compute_payment_risk(
    payment_intel: &PaymentIntel,
    weights: &ScoringWeights,
) -> f64 {
    let mut score: f64 = 0.0;

    if payment_intel.anonymous_indicator {
        score += weights.weight_anonymous_indicator;
    }
    if payment_intel.suspicious_indicator {
        score += weights.weight_suspicious_indicator;
    }
    match payment_intel.illegal_gateway_indicator {
        IllegalGatewayIndicator::Yes => score += weights.weight_illegal_gateway,
        IllegalGatewayIndicator::RequiresVerification => score += weights.weight_illegal_gateway / 2.0,
        IllegalGatewayIndicator::No => {}
    }

    for flag in &payment_intel.payment_red_flags {
        score += flag.weight;
    }

    score.min(100.0)
}

#[allow(dead_code)]
pub fn compute_red_flag_percentage(
    website_red_flags: &[WebsiteRedFlag],
) -> f64 {
    if website_red_flags.is_empty() {
        return 0.0;
    }
    let total_weight: f64 = website_red_flags.iter().map(|f| f.weight).sum();
    let max_possible = website_red_flags.len() as f64 * 25.0; // assume max 25 per flag
    (total_weight / max_possible.min(100.0)) * 100.0
}

pub fn compute_risk_level(
    payment_risk_score: f64,
    red_flag_percentage: f64,
) -> RiskLevel {
    let combined = (payment_risk_score + red_flag_percentage) / 2.0;
    match combined {
        c if c >= 75.0 => RiskLevel::Critical,
        c if c >= 50.0 => RiskLevel::High,
        c if c >= 25.0 => RiskLevel::Medium,
        _ => RiskLevel::Low,
    }
}

pub fn classify_fraud(
    domain: &str,
    text_excerpt: Option<&str>,
    payment_flags: &[PaymentRedFlag],
    website_flags: &[WebsiteRedFlag],
) -> (String, f64, Vec<WebsiteRedFlag>) {
    let mut fraud_type = "Unknown".to_string();
    let mut confidence = 0.0;
    let mut all_flags: Vec<WebsiteRedFlag> = website_flags.to_vec();

    // Domain-based heuristics
    let domain_lower = domain.to_lowercase();
    if domain_lower.contains("bank") || domain_lower.contains("secure") || domain_lower.contains("verify") {
        all_flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Domain,
            label: "Suspicious domain name".to_string(),
            weight: 15.0,
            reason: "Domain contains banking/verification keywords commonly used in phishing".to_string(),
        });
        fraud_type = "Phishing".to_string();
        confidence += 30.0;
    }

    if domain_lower.contains("upi") || domain_lower.contains("pay") || domain_lower.contains("wallet") {
        all_flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Payment,
            label: "Payment-related domain".to_string(),
            weight: 10.0,
            reason: "Domain suggests payment processing".to_string(),
        });
        if fraud_type == "Unknown" {
            fraud_type = "Financial Fraud".to_string();
        }
        confidence += 20.0;
    }

    // Content-based heuristics from text excerpt
    if let Some(text) = text_excerpt {
        let text_lower = text.to_lowercase();
        if text_lower.contains("otp") || text_lower.contains("password") || text_lower.contains("login") {
            all_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Content,
                label: "Credential harvesting indicators".to_string(),
                weight: 20.0,
                reason: "Page contains OTP/password/login fields".to_string(),
            });
            fraud_type = "Credential Phishing".to_string();
            confidence += 30.0;
        }
        if text_lower.contains("urgent") || text_lower.contains("immediate") || text_lower.contains("blocked") {
            all_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Content,
                label: "Urgency tactics".to_string(),
                weight: 10.0,
                reason: "Page uses urgency to pressure victims".to_string(),
            });
            confidence += 10.0;
        }
    }

    // Payment-based heuristics
    for flag in payment_flags {
        all_flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Payment,
            label: flag.label.clone(),
            weight: flag.weight,
            reason: flag.reason.clone(),
        });
        confidence += flag.weight * 0.5;
    }

    confidence = confidence.min(100.0);
    (fraud_type, confidence, all_flags)
}

pub fn build_website_risk(
    domain: &str,
    text_excerpt: Option<&str>,
    payment_intel: &PaymentIntel,
    weights: &ScoringWeights,
) -> WebsiteRisk {
    let payment_risk_score = compute_payment_risk(payment_intel, weights);
    let mut website_flags: Vec<WebsiteRedFlag> = Vec::new();

    // Domain flags
    let domain_lower = domain.to_lowercase();
    if domain_lower.contains("bank") || domain_lower.contains("secure") || domain_lower.contains("verify") {
        website_flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Domain,
            label: "Suspicious domain name".to_string(),
            weight: 15.0,
            reason: "Domain contains banking/verification keywords commonly used in phishing".to_string(),
        });
    }

    // Content flags
    if let Some(text) = text_excerpt {
        let text_lower = text.to_lowercase();
        if text_lower.contains("otp") || text_lower.contains("password") || text_lower.contains("login") {
            website_flags.push(WebsiteRedFlag {
                category: RedFlagCategory::Content,
                label: "Credential harvesting indicators".to_string(),
                weight: 20.0,
                reason: "Page contains OTP/password/login fields".to_string(),
            });
        }
    }

    // Payment flags
    for flag in &payment_intel.payment_red_flags {
        website_flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Payment,
            label: flag.label.clone(),
            weight: flag.weight,
            reason: flag.reason.clone(),
        });
    }

    let (fraud_type, ai_confidence, all_flags) = classify_fraud(domain, text_excerpt, &payment_intel.payment_red_flags, &website_flags);

    let red_flag_percentage = if all_flags.is_empty() {
        0.0
    } else {
        let total_weight: f64 = all_flags.iter().map(|f| f.weight).sum();
        (total_weight / (all_flags.len() as f64 * 25.0)).min(100.0) * 100.0 / 4.0 // normalize
    };

    let risk_level = compute_risk_level(payment_risk_score, red_flag_percentage);

    WebsiteRisk {
        website_type: "Commercial".to_string(),
        fraud_type,
        ai_confidence,
        website_red_flags: all_flags,
        red_flag_percentage,
        risk_level,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_risk_level_critical() {
        assert!(matches!(compute_risk_level(90.0, 90.0), RiskLevel::Critical));
    }

    #[test]
    fn test_risk_level_low() {
        assert!(matches!(compute_risk_level(10.0, 10.0), RiskLevel::Low));
    }

    #[test]
    fn test_payment_risk() {
        let intel = PaymentIntel {
            anonymous_indicator: true,
            illegal_gateway_indicator: IllegalGatewayIndicator::Yes,
            payment_red_flags: vec![PaymentRedFlag {
                code: "GW01".to_string(),
                label: "Illegal gateway".to_string(),
                weight: 10.0,
                reason: "Test".to_string(),
            }],
            ..Default::default()
        };
        let weights = ScoringWeights::default();
        let score = compute_payment_risk(&intel, &weights);
        assert!(score > 0.0);
        assert!(score <= 100.0);
    }
}
