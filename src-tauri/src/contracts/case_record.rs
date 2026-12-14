use serde::{Deserialize, Serialize};

/// Contract version (SemVer). Bumped on any change to docs/CONTRACTS.md.
pub const CONTRACT_VERSION: &str = "1.0.0";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseRecord {
    pub id: String,
    pub complaint_id: String,
    pub raw_url: String,
    pub final_url: String,
    pub domain: String,
    pub indicators: Indicators,
    pub intel_status: IntelStatus,
    pub blacklist_status: BlacklistStatus,
    pub blacklist_source: Option<String>,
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
#[serde(rename_all = "PascalCase")]
pub enum IntelStatus {
    New,
    PreviouslyReported,
    Blacklisted,
    UnderMonitoring,
    PreviouslyActioned,
    Whitelisted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "PascalCase")]
pub enum BlacklistStatus {
    ConfirmedBlacklisted,
    Reported,
    Suspected,
    NotFound,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Capture {
    pub status: CaptureStatus,
    pub http_status: Option<u16>,
    pub screenshot_path: Option<String>,
    pub screenshot_sha256: Option<String>,
    pub page_title: Option<String>,
    pub visible_text_excerpt: Option<String>,
    pub captured_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "PascalCase")]
pub enum CaptureStatus {
    Success,
    LoginRequired,
    Captcha,
    GeoBlocked,
    Timeout,
    DnsFailure,
    Suspended,
    AccessDenied,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DomainIntel {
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
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "PascalCase")]
pub enum IllegalGatewayIndicator {
    Yes,
    No,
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
    pub website_type: String,
    pub fraud_type: String,
    pub ai_confidence: f64,
    pub website_red_flags: Vec<WebsiteRedFlag>,
    pub red_flag_percentage: f64,
    pub risk_level: RiskLevel,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelatedDomain {
    pub domain: String,
    pub relation_type: RelationType,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "PascalCase")]
pub enum RelationType {
    SharedIp,
    SharedNs,
    SharedSsl,
    Redirect,
    SharedUpI,
    LookAlike,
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
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "PascalCase")]
pub enum VerificationStatus {
    Pending,
    Confirmed,
    Rejected,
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
            capture: Capture::default(),
            domain_intel: DomainIntel::default(),
            payment_intel: PaymentIntel::default(),
            website_risk: WebsiteRisk::default(),
            related_domains: Vec::new(),
            verification: Verification::default(),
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
            status: CaptureStatus::Success,
            http_status: None,
            screenshot_path: None,
            screenshot_sha256: None,
            page_title: None,
            visible_text_excerpt: None,
            captured_at: None,
        }
    }
}

impl Default for DomainIntel {
    fn default() -> Self {
        Self {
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
        }
    }
}

impl Default for WebsiteRisk {
    fn default() -> Self {
        Self {
            website_type: String::new(),
            fraud_type: String::new(),
            ai_confidence: 0.0,
            website_red_flags: Vec::new(),
            red_flag_percentage: 0.0,
            risk_level: RiskLevel::Low,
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
        }
    }
}
