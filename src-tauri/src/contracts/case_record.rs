use serde::{Deserialize, Serialize};

/// Contract version (SemVer). Bumped on any change to docs/CONTRACTS.md.
pub const CONTRACT_VERSION: &str = "1.1.0";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BlacklistHit {
    pub indicator: String,
    pub indicator_type: String,
    pub source: String,
    pub matched_at: String,
    pub reason: String,
    pub category: String,
    pub source_reliability: String,
    pub confidence: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PriorComplaintMatch {
    pub case_id: String,
    pub complaint_id: String,
    pub domain: String,
    pub matched_on: String,
    pub verification_status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PriorActionMatch {
    pub case_id: String,
    pub complaint_id: String,
    pub action: String,
    pub status: String,
    pub recorded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlacklistIntel {
    pub status: BlacklistStatus,
    pub is_indicator_only: bool,
    #[serde(default)]
    pub checked_at: Option<String>,
    #[serde(default)]
    pub error_detail: Option<String>,
    #[serde(default)]
    pub matches: Vec<BlacklistHit>,
    #[serde(default)]
    pub previous_complaints: Vec<PriorComplaintMatch>,
    #[serde(default)]
    pub previous_actions: Vec<PriorActionMatch>,
}

impl Default for BlacklistIntel {
    fn default() -> Self {
        Self {
            status: BlacklistStatus::Unknown,
            is_indicator_only: true,
            checked_at: None,
            error_detail: None,
            matches: Vec::new(),
            previous_complaints: Vec::new(),
            previous_actions: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseRecord {
    #[serde(skip)]
    pub(crate) narration: String,
    pub id: String,
    pub complaint_id: String,
    pub raw_url: String,
    pub final_url: String,
    pub domain: String,
    pub indicators: Indicators,
    pub intel_status: IntelStatus,
    pub blacklist_status: BlacklistStatus,
    pub blacklist_source: Option<String>,
    #[serde(default)]
    pub blacklist_intel: BlacklistIntel,
    #[serde(default)]
    pub complaint_summary: Option<String>,
    pub capture: Capture,
    pub domain_intel: DomainIntel,
    pub payment_intel: PaymentIntel,
    pub website_risk: WebsiteRisk,
    pub related_domains: Vec<RelatedDomain>,
    pub verification: Verification,
    pub schema_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Indicators {
    pub urls: Vec<String>,
    pub social_handles: Vec<String>,
    pub telegram: Vec<String>,
    pub whatsapp: Vec<String>,
    pub emails: Vec<String>,
    pub phones: Vec<String>,
    pub upi_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum IntelStatus {
    New,
    #[serde(rename = "Previously Reported", alias = "PreviouslyReported")]
    PreviouslyReported,
    Blacklisted,
    #[serde(rename = "Under Monitoring", alias = "UnderMonitoring")]
    UnderMonitoring,
    #[serde(rename = "Previously Actioned", alias = "PreviouslyActioned")]
    PreviouslyActioned,
    Whitelisted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum BlacklistStatus {
    #[serde(rename = "Confirmed Blacklisted", alias = "ConfirmedBlacklisted")]
    ConfirmedBlacklisted,
    Reported,
    Suspected,
    #[serde(rename = "Not Found", alias = "NotFound")]
    NotFound,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PageContacts {
    #[serde(default)]
    pub emails: Vec<String>,
    #[serde(default)]
    pub phones: Vec<String>,
    #[serde(default)]
    pub telegram: Vec<String>,
    #[serde(default)]
    pub whatsapp: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PageSignals {
    #[serde(default)]
    pub has_login_form: bool,
    #[serde(default)]
    pub has_registration_form: bool,
    #[serde(default)]
    pub has_payment_page: bool,
    #[serde(default)]
    pub contacts: PageContacts,
    #[serde(default)]
    pub suspicious_claims: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HtmlMetaTag {
    pub name: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HtmlMetadata {
    #[serde(default)]
    pub lang: Option<String>,
    #[serde(default)]
    pub meta_description: Option<String>,
    #[serde(default)]
    pub meta_keywords: Option<String>,
    #[serde(default)]
    pub canonical_url: Option<String>,
    #[serde(default)]
    pub generator: Option<String>,
    #[serde(default)]
    pub og_title: Option<String>,
    #[serde(default)]
    pub og_site_name: Option<String>,
    #[serde(default)]
    pub external_script_domains: Vec<String>,
    #[serde(default)]
    pub form_actions: Vec<String>,
    #[serde(default)]
    pub meta_tags: Vec<HtmlMetaTag>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct EvidenceFileHash {
    pub file_kind: String,
    pub file_path: String,
    pub sha256: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Capture {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub html_sha256: Option<String>,
    pub status: CaptureStatus,
    pub http_status: Option<u16>,
    pub screenshot_path: Option<String>,
    pub screenshot_sha256: Option<String>,
    pub page_title: Option<String>,
    pub visible_text_excerpt: Option<String>,
    pub captured_at: Option<String>,
    #[serde(default)]
    pub redirect_chain: Vec<String>,
    #[serde(default)]
    pub error_detail: Option<String>,
    #[serde(default)]
    pub page_signals: PageSignals,
    #[serde(default)]
    pub html_metadata: HtmlMetadata,
    #[serde(default)]
    pub qr_image_sha256: Option<String>,
    #[serde(default)]
    pub file_hashes: Vec<EvidenceFileHash>,
    #[serde(default)]
    pub intelligence_source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum CaptureStatus {
    Success,
    #[serde(rename = "Login Required", alias = "LoginRequired")]
    LoginRequired,
    #[serde(rename = "CAPTCHA", alias = "Captcha")]
    Captcha,
    #[serde(rename = "Geo-blocked", alias = "GeoBlocked")]
    GeoBlocked,
    Timeout,
    #[serde(rename = "DNS Failure", alias = "DnsFailure")]
    DnsFailure,
    Suspended,
    #[serde(rename = "Access Denied", alias = "AccessDenied")]
    AccessDenied,
    #[serde(rename = "Page Unavailable", alias = "PageUnavailable")]
    PageUnavailable,
    #[serde(rename = "Private Profile", alias = "PrivateProfile")]
    PrivateProfile,
    #[serde(rename = "Domain Expired", alias = "DomainExpired")]
    DomainExpired,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HistoricalSnapshotSummary {
    pub source: String,
    pub captured_at: String,
    #[serde(default)]
    pub resolved_ips: Vec<String>,
    #[serde(default)]
    pub registrar: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DomainIntel {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub abuse_email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contact_email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub certificate_sha256: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cdn: Option<String>,
    pub registrar: Option<String>,
    pub created_at: Option<String>,
    pub expires_at: Option<String>,
    pub domain_age_days: Option<i64>,
    pub nameservers: Vec<String>,
    pub mx_records: Vec<String>,
    pub resolved_ips: Vec<String>,
    pub hosting_org: Option<String>,
    pub asn: Option<String>,
    pub ssl_issuer: Option<String>,
    pub ssl_valid_to: Option<String>,
    #[serde(default)]
    pub domain_status: Vec<String>,
    #[serde(default)]
    pub abuse_emails: Vec<String>,
    #[serde(default)]
    pub legal_contact_emails: Vec<String>,
    #[serde(default)]
    pub registration_details: Option<String>,
    #[serde(default)]
    pub aaaa_records: Vec<String>,
    #[serde(default)]
    pub cname_records: Vec<String>,
    #[serde(default)]
    pub txt_records: Vec<String>,
    #[serde(default)]
    pub cdn_proxy: Option<String>,
    #[serde(default)]
    pub ssl_subject: Option<String>,
    #[serde(default)]
    pub ssl_valid_from: Option<String>,
    #[serde(default)]
    pub ssl_san: Vec<String>,
    #[serde(default)]
    pub historical_snapshots: Vec<HistoricalSnapshotSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PaymentEvidenceItem {
    pub method: String,
    pub text: String,
    pub element_or_image: String,
    pub page_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaymentIntel {
    pub modes: Vec<String>,
    pub gateway: Option<String>,
    pub gateway_domain: Option<String>,
    pub beneficiary_visible: bool,
    pub anonymous_indicator: bool,
    pub suspicious_indicator: bool,
    pub illegal_gateway_indicator: IllegalGatewayIndicator,
    pub upi_ids: Vec<String>,
    pub qr_image_path: Option<String>,
    pub payment_red_flags: Vec<PaymentRedFlag>,
    pub payment_risk_score: f64,
    #[serde(default)]
    pub qr_payloads: Vec<String>,
    #[serde(default)]
    pub payment_evidence: Vec<PaymentEvidenceItem>,
    #[serde(default)]
    pub payment_applicable_criteria: Vec<String>,
    #[serde(default)]
    pub payment_excluded_criteria: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum IllegalGatewayIndicator {
    Yes,
    No,
    #[serde(rename = "Requires Verification", alias = "RequiresVerification")]
    RequiresVerification,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaymentRedFlag {
    pub code: String,
    pub label: String,
    pub weight: f64,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebsiteRisk {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub evaluated: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub applicable: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rationale: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prompt_hash: Option<String>,
    pub website_type: String,
    pub fraud_type: String,
    pub ai_confidence: f64,
    pub website_red_flags: Vec<WebsiteRedFlag>,
    pub red_flag_percentage: f64,
    pub risk_level: RiskLevel,
    #[serde(default)]
    pub flag_count: usize,
    #[serde(default)]
    pub applicable_criteria: Vec<String>,
    #[serde(default)]
    pub excluded_criteria: Vec<String>,
    #[serde(default)]
    pub weighted_score: f64,
    #[serde(default)]
    pub max_applicable_weight: f64,
    #[serde(default)]
    pub ai_reasons: Vec<String>,
    #[serde(default)]
    pub classification_source: String,
    #[serde(default)]
    pub ai_original_website_type: Option<String>,
    #[serde(default)]
    pub ai_original_fraud_type: Option<String>,
    #[serde(default)]
    pub ai_original_confidence: Option<f64>,
    #[serde(default)]
    pub ai_original_reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebsiteRedFlag {
    pub category: RedFlagCategory,
    pub label: String,
    pub weight: f64,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "PascalCase")]
pub enum RedFlagCategory {
    Domain,
    Content,
    Payment,
    Correlation,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "PascalCase")]
pub enum RiskLevel {
    Low,
    Medium,
    High,
    Critical,
}

fn default_link_strength() -> String {
    "Medium".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelatedDomain {
    pub domain: String,
    pub relation_type: RelationType,
    #[serde(default = "default_link_strength")]
    pub strength: String,
    #[serde(default)]
    pub reason: String,
    #[serde(default)]
    pub matched_value: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum RelationType {
    #[serde(rename = "Shared IP", alias = "SharedIp")]
    SharedIp,
    #[serde(rename = "Shared NS", alias = "SharedNs")]
    SharedNs,
    #[serde(rename = "Shared SSL", alias = "SharedSsl")]
    SharedSsl,
    #[serde(rename = "Registration Pattern", alias = "RegistrationPattern")]
    RegistrationPattern,
    Redirect,
    #[serde(rename = "Shared UPI", alias = "SharedUpI", alias = "SharedUpi")]
    SharedUpI,
    #[serde(rename = "Page Reference", alias = "PageReference")]
    PageReference,
    #[serde(rename = "Historical Overlap", alias = "HistoricalOverlap")]
    HistoricalOverlap,
    #[serde(rename = "Look-alike", alias = "LookAlike")]
    LookAlike,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ConfirmedFlagDecision {
    pub flag_label: String,
    pub category: String,
    pub decision: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Verification {
    pub status: VerificationStatus,
    pub verified_category: Option<String>,
    pub reviewer_remarks: String,
    pub action_recommended: ActionRecommended,
    pub screenshot_viewed: bool,
    pub capture_id: Option<String>,
    pub screenshot_sha256_echo: Option<String>,
    pub supersedes_id: Option<String>,
    pub overrode_system: bool,
    #[serde(default)]
    pub verification_id: Option<String>,
    #[serde(default)]
    pub verified_website_type: Option<String>,
    #[serde(default)]
    pub verified_by: Option<String>,
    #[serde(default)]
    pub verified_at: Option<String>,
    #[serde(default)]
    pub supporting_evidence: Vec<String>,
    #[serde(default)]
    pub confirmed_red_flags: Vec<ConfirmedFlagDecision>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum VerificationStatus {
    Pending,
    Confirmed,
    Rejected,
    #[serde(rename = "Further Examination", alias = "FurtherExamination")]
    FurtherExamination,
    Benign,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "PascalCase")]
pub enum ActionRecommended {
    Monitor,
    Verify,
    Block,
    Notice,
    Other,
}

impl Default for CaseRecord {
    fn default() -> Self {
        Self {
            id: String::new(),
            complaint_id: String::new(),
            raw_url: String::new(),
            final_url: String::new(),
            domain: String::new(),
            indicators: Indicators::default(),
            intel_status: IntelStatus::New,
            blacklist_status: BlacklistStatus::Unknown,
            blacklist_source: None,
            blacklist_intel: BlacklistIntel::default(),
            complaint_summary: None,
            capture: Capture::default(),
            domain_intel: DomainIntel::default(),
            payment_intel: PaymentIntel::default(),
            website_risk: WebsiteRisk::default(),
            related_domains: Vec::new(),
            verification: Verification::default(),
            narration: String::new(),
            schema_version: CONTRACT_VERSION.to_string(),
        }
    }
}

impl Default for Indicators {
    fn default() -> Self {
        Self {
            urls: Vec::new(),
            social_handles: Vec::new(),
            telegram: Vec::new(),
            whatsapp: Vec::new(),
            emails: Vec::new(),
            phones: Vec::new(),
            upi_ids: Vec::new(),
        }
    }
}

impl Default for Capture {
    fn default() -> Self {
        Self {
            failure_reason: None,
            html_sha256: None,
            status: CaptureStatus::Success,
            http_status: None,
            screenshot_path: None,
            screenshot_sha256: None,
            page_title: None,
            visible_text_excerpt: None,
            captured_at: None,
            redirect_chain: Vec::new(),
            error_detail: None,
            page_signals: PageSignals::default(),
            html_metadata: HtmlMetadata::default(),
            qr_image_sha256: None,
            file_hashes: Vec::new(),
            intelligence_source: String::new(),
        }
    }
}

impl Default for DomainIntel {
    fn default() -> Self {
        Self {
            status: None,
            abuse_email: None,
            contact_email: None,
            certificate_sha256: None,
            cdn: None,
            registrar: None,
            created_at: None,
            expires_at: None,
            domain_age_days: None,
            nameservers: Vec::new(),
            mx_records: Vec::new(),
            resolved_ips: Vec::new(),
            hosting_org: None,
            asn: None,
            ssl_issuer: None,
            ssl_valid_to: None,
            domain_status: Vec::new(),
            abuse_emails: Vec::new(),
            legal_contact_emails: Vec::new(),
            registration_details: None,
            aaaa_records: Vec::new(),
            cname_records: Vec::new(),
            txt_records: Vec::new(),
            cdn_proxy: None,
            ssl_subject: None,
            ssl_valid_from: None,
            ssl_san: Vec::new(),
            historical_snapshots: Vec::new(),
        }
    }
}

impl Default for PaymentIntel {
    fn default() -> Self {
        Self {
            modes: Vec::new(),
            gateway: None,
            gateway_domain: None,
            beneficiary_visible: false,
            anonymous_indicator: false,
            suspicious_indicator: false,
            illegal_gateway_indicator: IllegalGatewayIndicator::No,
            upi_ids: Vec::new(),
            qr_image_path: None,
            payment_red_flags: Vec::new(),
            payment_risk_score: 0.0,
            qr_payloads: Vec::new(),
            payment_evidence: Vec::new(),
            payment_applicable_criteria: Vec::new(),
            payment_excluded_criteria: Vec::new(),
        }
    }
}

impl Default for WebsiteRisk {
    fn default() -> Self {
        Self {
            evaluated: None,
            applicable: None,
            source: None,
            rationale: None,
            prompt_hash: None,
            website_type: String::new(),
            fraud_type: String::new(),
            ai_confidence: 0.0,
            website_red_flags: Vec::new(),
            red_flag_percentage: 0.0,
            risk_level: RiskLevel::Low,
            flag_count: 0,
            applicable_criteria: Vec::new(),
            excluded_criteria: Vec::new(),
            weighted_score: 0.0,
            max_applicable_weight: 0.0,
            ai_reasons: Vec::new(),
            classification_source: "RULE".to_string(),
            ai_original_website_type: None,
            ai_original_fraud_type: None,
            ai_original_confidence: None,
            ai_original_reasons: Vec::new(),
        }
    }
}

impl Default for Verification {
    fn default() -> Self {
        Self {
            status: VerificationStatus::Pending,
            verified_category: None,
            reviewer_remarks: String::new(),
            action_recommended: ActionRecommended::Monitor,
            screenshot_viewed: false,
            capture_id: None,
            screenshot_sha256_echo: None,
            supersedes_id: None,
            overrode_system: false,
            verification_id: None,
            verified_website_type: None,
            verified_by: None,
            verified_at: None,
            supporting_evidence: Vec::new(),
            confirmed_red_flags: Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contract_enums_serialize_to_spaced_strings_and_accept_pascal_aliases() {
        assert_eq!(
            serde_json::to_string(&CaptureStatus::DnsFailure).unwrap(),
            "\"DNS Failure\""
        );
        assert_eq!(
            serde_json::from_str::<CaptureStatus>("\"DNS Failure\"").unwrap(),
            CaptureStatus::DnsFailure
        );
        assert_eq!(
            serde_json::from_str::<CaptureStatus>("\"DnsFailure\"").unwrap(),
            CaptureStatus::DnsFailure
        );

        assert_eq!(
            serde_json::to_string(&IntelStatus::UnderMonitoring).unwrap(),
            "\"Under Monitoring\""
        );
        assert_eq!(
            serde_json::from_str::<IntelStatus>("\"UnderMonitoring\"").unwrap(),
            IntelStatus::UnderMonitoring
        );

        assert_eq!(
            serde_json::to_string(&RelationType::SharedIp).unwrap(),
            "\"Shared IP\""
        );
        assert_eq!(
            serde_json::from_str::<RelationType>("\"SharedIp\"").unwrap(),
            RelationType::SharedIp
        );

        assert_eq!(
            serde_json::to_string(&IllegalGatewayIndicator::RequiresVerification).unwrap(),
            "\"Requires Verification\""
        );
        assert_eq!(
            serde_json::from_str::<IllegalGatewayIndicator>("\"RequiresVerification\"").unwrap(),
            IllegalGatewayIndicator::RequiresVerification
        );
    }
}
