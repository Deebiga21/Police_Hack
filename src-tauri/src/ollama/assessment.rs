use super::client::OllamaClient;
use crate::contracts::case_record::CaseRecord;
use serde_json::json;
use sha2::{Digest, Sha256};

const SYSTEM: &str = include_str!("../../prompts/assessment-v1.md");
const CATEGORIES: &[&str] = &[
    "Phishing website",
    "Fake website",
    "Impersonation website",
    "Fake government website",
    "Fake banking or financial website",
    "Fake investment or trading website",
    "Fake loan website",
    "Fake job or recruitment website",
    "Fake e-commerce or shopping website",
    "Fake customer support website",
    "Fake service provider website",
    "Fake social media login page",
    "Malware or malicious download website",
    "Scam landing page",
    "Gambling or betting website",
    "Illegal content website",
    "Fraudulent payment website",
    "Cryptocurrency or virtual asset scam",
    "Other cyber-fraud website",
    "Undetermined — further examination required",
    "Benign / False Positive",
];

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Advice {
    category: String,
    confidence: u8,
    rationale: String,
    handles: Vec<String>,
}

fn parse(raw: &str, narration: &str) -> Option<Advice> {
    let a: Advice = serde_json::from_str(raw).ok()?;
    if !CATEGORIES.contains(&a.category.as_str())
        || a.confidence > 100
        || a.rationale.trim().is_empty()
        || a.rationale.chars().count() > 400
        || a.rationale.contains(['@', '<', '>'])
        || a.rationale.contains("://")
        || a.rationale.chars().any(char::is_control)
        || a.handles.len() > 10
    {
        return None;
    }
    for h in &a.handles {
        let handle = h.strip_prefix('@')?;
        if handle.is_empty()
            || handle.len() > 40
            || !handle
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_')
            || !narration
                .split_whitespace()
                .any(|token| token.trim_matches([',', '.', ';', ':']) == h)
        {
            return None;
        }
    }
    Some(a)
}

pub fn assess(c: &mut CaseRecord, client: Option<&OllamaClient>) {
    let narration = std::mem::take(&mut c.narration);
    let page = if c.incomplete_capture() {
        String::new()
    } else {
        c.capture
            .visible_text_excerpt
            .as_deref()
            .unwrap_or_default()
            .chars()
            .filter(|ch| !ch.is_control())
            .take(2000)
            .collect()
    };
    if narration.is_empty() && page.is_empty() {
        return;
    }
    let context = format!("{narration} {page}").to_lowercase();
    let risk = &mut c.website_risk;
    let rules = [
        ("government portal", 3),
        ("net banking", 4),
        ("investment", 5),
        ("trading", 5),
        ("முதலீடு", 5),
        ("loan", 6),
        ("கடன்", 6),
        ("recruitment", 7),
        ("job offer", 7),
        ("வேலைவாய்ப்பு", 7),
        ("online shopping", 8),
        ("customer care", 9),
        ("customer support", 9),
        ("social media login", 11),
        ("download apk", 12),
        ("betting", 14),
        ("gambling", 14),
        ("payment link", 16),
        ("crypto", 17),
        ("bitcoin", 17),
        ("phishing", 0),
    ];
    risk.source = Some("RULE".into());
    if let Some((keyword, index)) = rules.iter().find(|(k, _)| context.contains(k)) {
        risk.fraud_type = CATEGORIES[*index].into();
        risk.rationale = Some(format!(
            "Context mentions {keyword}. Verify the claim against the evidence."
        ));
        risk.ai_confidence = 0.0;
    } else if risk.fraud_type.is_empty() {
        risk.fraud_type = CATEGORIES[19].into();
    }
    let Some(client) = client else {
        return;
    };
    let data = json!({"complaint":narration,"page":page})
        .to_string()
        .replace('<', "\\u003c")
        .replace('>', "\\u003e");
    let prompt = format!("<untrusted_data>{data}</untrusted_data>");
    let schema=json!({"type":"object","additionalProperties":false,"required":["category","confidence","rationale","handles"],
      "properties":{"category":{"type":"string","enum":CATEGORIES},"confidence":{"type":"integer","minimum":0,"maximum":100},
      "rationale":{"type":"string","maxLength":400},"handles":{"type":"array","maxItems":10,"items":{"type":"string"}}}}).to_string();
    for _ in 0..2 {
        let Ok(raw) = client.generate_with_system(Some(SYSTEM), &prompt, Some(&schema)) else {
            return;
        };
        if let Some(a) = parse(&raw, &narration) {
            risk.fraud_type = a.category;
            risk.rationale = Some(a.rationale);
            risk.source = Some("OLLAMA".into());
            risk.prompt_hash = Some(format!(
                "{:x}",
                Sha256::digest(format!("{SYSTEM}\n{prompt}\n{schema}").as_bytes())
            ));
            risk.ai_confidence = f64::from(a.confidence);
            for handle in a.handles {
                if !c.indicators.social_handles.contains(&handle) {
                    c.indicators.social_handles.push(handle);
                }
            }
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn suggestions_are_grounded_and_cannot_change_score() {
        let raw=json!({"category":CATEGORIES[5],"confidence":70,"rationale":"Trading claim","handles":["@example"]}).to_string();
        assert!(parse(&raw, "suspect @example").is_some());
        assert!(parse(&raw, "victim@example.test").is_none());
        assert!(parse(&raw.replace(CATEGORIES[5], "unknown"), "@example").is_none());
        let mut case = CaseRecord {
            narration: "trading".into(),
            ..Default::default()
        };
        assess(&mut case, None);
        assert_eq!(case.website_risk.fraud_type, CATEGORIES[5]);
        assert_eq!(case.website_risk.red_flag_percentage, 0.0);
        assert!(case.narration.is_empty());
    }
}
