use crate::contracts::case_record::{
    ActionRecommended, BlacklistStatus, Capture, CaptureStatus, CaseRecord, DomainIntel,
    IllegalGatewayIndicator, Indicators, IntelStatus, PaymentIntel, PaymentRedFlag,
    RedFlagCategory, RelatedDomain, RelationType, RiskLevel, Verification, VerificationStatus,
    WebsiteRedFlag, WebsiteRisk,
};
use crate::error::Result;
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::path::Path;

/// Minimal valid 1x1 PNG used as deterministic synthetic evidence for empty-DB demo seeding.
const DEMO_PNG_BYTES: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
    0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
    0x42, 0x60, 0x82,
];

/// Returns the app data directory: %APPDATA%\Kavalan\
pub fn app_data_dir() -> Result<std::path::PathBuf> {
    let appdata = std::env::var("APPDATA")
        .unwrap_or_else(|_| std::env::temp_dir().to_string_lossy().to_string());
    let dir = Path::new(&appdata).join("Kavalan");
    let dir = if demo_mode() { dir.join("demo") } else { dir };
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn demo_mode() -> bool {
    cfg!(debug_assertions) && std::env::args_os().any(|arg| arg == "--demo-seed")
}

/// Opens (or creates) the SQLite database at %APPDATA%\Kavalan\kavalan.db
pub fn open_db() -> Result<Connection> {
    let dir = app_data_dir()?;
    let db_path = dir.join("kavalan.db");
    let conn = Connection::open(&db_path)?;
    conn.pragma_update(None, "journal_mode", &"WAL")?;
    conn.pragma_update(None, "foreign_keys", &"ON")?;
    crate::db::schema::init(&conn)?;
    if demo_mode() {
        seed_runtime_defaults(&conn, &dir)?;
    }
    Ok(conn)
}

fn seed_runtime_defaults(conn: &Connection, app_dir: &Path) -> Result<()> {
    // Seed default TN Police Cyber Crime Wing issuing authority (DIG) & IO for H5 readiness
    conn.execute(
        "INSERT OR IGNORE INTO officers (id, name, rank, rank_code, role, designation, is_authorised_config, is_issuing_authority, active)
         VALUES ('off-dig-ccw', 'Dr. K. Karthikeyan, IPS', 'Deputy Inspector General of Police', 'DIG', 'Supervisor', 'Deputy Inspector General of Police, Cyber Crime Wing', 1, 1, 1)",
        [],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO officers (id, name, rank, rank_code, role, designation, is_authorised_config, is_issuing_authority, active)
         VALUES ('off-io-ccw', 'Inspector S. Meenakshi', 'Inspector of Police', 'INSPECTOR', 'Investigator', 'Investigating Officer, Cyber Crime Wing', 0, 0, 1)",
        [],
    )?;

    let case_count: i64 = conn.query_row("SELECT COUNT(*) FROM cases", [], |r| r.get(0))?;
    if case_count > 0 {
        return Ok(());
    }

    let ev_dir = app_dir.join("evidence");
    std::fs::create_dir_all(&ev_dir)?;
    let png_path = ev_dir.join("demo_seed_capture.png");
    if !png_path.is_file() {
        std::fs::write(&png_path, DEMO_PNG_BYTES)?;
    }
    let actual_bytes = std::fs::read(&png_path)?;
    let sha_hex = format!("{:x}", Sha256::digest(&actual_bytes));
    let png_path_str = png_path.to_string_lossy().to_string();

    let seeded_cases = vec![
        CaseRecord {
            id: "demo-case-001".into(),
            complaint_id: "TN-NCRP-2026-44101".into(),
            raw_url: "https://tn-ebill-quickpay.test/pay?ref=8821".into(),
            final_url: "https://tn-ebill-quickpay.test/checkout/upi".into(),
            domain: "tn-ebill-quickpay.test".into(),
            indicators: Indicators {
                urls: vec!["https://tn-ebill-quickpay.test/pay?ref=8821".into()],
                upi_ids: vec!["tneb.quickpay.demo@upi".into()],
                phones: vec!["+91-9000000101".into()],
                ..Default::default()
            },
            intel_status: IntelStatus::UnderMonitoring,
            blacklist_status: BlacklistStatus::ConfirmedBlacklisted,
            blacklist_source: Some("TN-CCW Synthetic Seed".into()),
            capture: Capture {
                status: CaptureStatus::Success,
                http_status: Some(200),
                screenshot_path: Some(png_path_str.clone()),
                screenshot_sha256: Some(sha_hex.clone()),
                page_title: Some("TNEB Quick Bill Disconnect Notice — Pay Immediately".into()),
                visible_text_excerpt: Some(
                    "Electricity service disconnection in 2 hours. Pay via UPI QR immediately."
                        .into(),
                ),
                captured_at: Some("2026-12-20T09:00:00Z".into()),
                ..Default::default()
            },
            domain_intel: DomainIntel {
                registrar: Some("Synthetic Registrar Ltd".into()),
                domain_age_days: Some(4),
                resolved_ips: vec!["203.0.113.42".into()],
                hosting_org: Some("Demo Cloud AS64512".into()),
                asn: Some("AS64512".into()),
                ssl_issuer: Some("Let's Encrypt (Demo)".into()),
                ..Default::default()
            },
            payment_intel: PaymentIntel {
                modes: vec!["UPI".into(), "UPI QR".into()],
                beneficiary_visible: true,
                suspicious_indicator: true,
                illegal_gateway_indicator: IllegalGatewayIndicator::RequiresVerification,
                upi_ids: vec!["tneb.quickpay.demo@upi".into()],
                payment_red_flags: vec![PaymentRedFlag {
                    code: "PAY_DIRECT_UPI".into(),
                    label: "Direct UPI collection without official utility gateway".into(),
                    weight: 25.0,
                    reason: "Requests payment to unverified VPA".into(),
                }],
                payment_risk_score: 85.0,
                ..Default::default()
            },
            website_risk: WebsiteRisk {
                website_type: "Impersonated Utility Portal".into(),
                fraud_type: "Phishing / Fake Utility Payment".into(),
                ai_confidence: 94.0,
                website_red_flags: vec![
                    WebsiteRedFlag {
                        category: RedFlagCategory::Domain,
                        label: "Newly registered TNEB look-alike (4 days old)".into(),
                        weight: 30.0,
                        reason: "Domain mimics official TANGEDCO / TNEB branding".into(),
                    },
                    WebsiteRedFlag {
                        category: RedFlagCategory::Content,
                        label: "Urgency disconnection threat + credential/UPI lure".into(),
                        weight: 25.0,
                        reason: "Threatens disconnection within 2 hours".into(),
                    },
                ],
                red_flag_percentage: 91.0,
                risk_level: RiskLevel::Critical,
                ..Default::default()
            },
            related_domains: vec![RelatedDomain {
                domain: "tneb-bill-alert.test".into(),
                relation_type: RelationType::SharedIp,
                matched_value: None,
                reason: "Shared IP".into(),
                strength: "weak".into(),
            }],
            verification: Verification {
                status: VerificationStatus::Pending,
                action_recommended: ActionRecommended::Notice,
                ..Default::default()
            },
            ..Default::default()
        },
        CaseRecord {
            id: "demo-case-002".into(),
            complaint_id: "TN-NCRP-2026-44102".into(),
            raw_url: "https://apex-quant-returns.example/vip-join".into(),
            final_url: "https://apex-quant-returns.example/vip-join".into(),
            domain: "apex-quant-returns.example".into(),
            indicators: Indicators {
                urls: vec!["https://apex-quant-returns.example/vip-join".into()],
                telegram: vec!["@apex_quant_demo".into()],
                ..Default::default()
            },
            intel_status: IntelStatus::PreviouslyReported,
            blacklist_status: BlacklistStatus::Reported,
            capture: Capture {
                status: CaptureStatus::Success,
                http_status: Some(200),
                screenshot_path: Some(png_path_str.clone()),
                screenshot_sha256: Some(sha_hex.clone()),
                page_title: Some("Apex Quant VIP — Guaranteed 300% Monthly Returns".into()),
                visible_text_excerpt: Some(
                    "Join Telegram VIP trading desk for guaranteed daily USDT profit.".into(),
                ),
                captured_at: Some("2026-12-20T09:05:00Z".into()),
                ..Default::default()
            },
            domain_intel: DomainIntel {
                domain_age_days: Some(11),
                resolved_ips: vec!["198.51.100.19".into()],
                hosting_org: Some("Demo Offshore Host".into()),
                ..Default::default()
            },
            payment_intel: PaymentIntel {
                modes: vec!["Crypto".into()],
                anonymous_indicator: true,
                suspicious_indicator: true,
                payment_risk_score: 70.0,
                ..Default::default()
            },
            website_risk: WebsiteRisk {
                website_type: "Fake Investment Dashboard".into(),
                fraud_type: "Investment Fraud".into(),
                ai_confidence: 88.0,
                website_red_flags: vec![WebsiteRedFlag {
                    category: RedFlagCategory::Content,
                    label: "Guaranteed-return crypto solicitation".into(),
                    weight: 30.0,
                    reason: "Promises guaranteed 300% monthly returns via Telegram".into(),
                }],
                red_flag_percentage: 74.0,
                risk_level: RiskLevel::High,
                ..Default::default()
            },
            verification: Verification {
                status: VerificationStatus::Pending,
                action_recommended: ActionRecommended::Verify,
                ..Default::default()
            },
            ..Default::default()
        },
        CaseRecord {
            id: "demo-case-003".into(),
            complaint_id: "TN-NCRP-2026-44104".into(),
            raw_url: "https://madras-book-fair.example/schedule".into(),
            final_url: "https://madras-book-fair.example/schedule".into(),
            domain: "madras-book-fair.example".into(),
            indicators: Indicators {
                urls: vec!["https://madras-book-fair.example/schedule".into()],
                ..Default::default()
            },
            intel_status: IntelStatus::Whitelisted,
            blacklist_status: BlacklistStatus::NotFound,
            capture: Capture {
                status: CaptureStatus::Success,
                http_status: Some(200),
                screenshot_path: Some(png_path_str),
                screenshot_sha256: Some(sha_hex),
                page_title: Some("Madras Book Fair — Event Schedule".into()),
                visible_text_excerpt: Some(
                    "Public schedule and stall directory. No payment or login required.".into(),
                ),
                captured_at: Some("2026-12-20T09:10:00Z".into()),
                ..Default::default()
            },
            website_risk: WebsiteRisk {
                website_type: "Public Informational Portal".into(),
                fraud_type: "Benign / False Positive".into(),
                ai_confidence: 92.0,
                red_flag_percentage: 10.0,
                risk_level: RiskLevel::Low,
                ..Default::default()
            },
            verification: Verification {
                status: VerificationStatus::Pending,
                action_recommended: ActionRecommended::Monitor,
                ..Default::default()
            },
            ..Default::default()
        },
    ];

    for c in &seeded_cases {
        crate::db::cases::insert_case(conn, c)?;
    }
    Ok(())
}
