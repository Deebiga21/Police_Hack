use crate::contracts::case_record::{
    BlacklistStatus, Capture, CaptureStatus, CaseRecord, IntelStatus, RedFlagCategory, RiskLevel,
    WebsiteRedFlag, WebsiteRisk,
};
use crate::db::blacklist::{blacklist_status as db_blacklist_status, is_blacklisted};
use crate::db::cases::insert_case;
use crate::db::connection::open_db;
use crate::db::weights::get_weights;
use crate::error::{KavalanError, Result};
use crate::ingest::ncrp::{parse_ncrp_bytes, parse_ncrp_file};
use crate::intel::dns::{is_private_or_loopback, resolve_a_sync, resolve_mx_sync, resolve_ns_sync};
use crate::intel::sidecar_client::{AnalyzeUrlResponse, SidecarClient};
use crate::intel::tls::inspect_tls;
use crate::intel::url_guard::{is_valid_dns_domain, validate_public_url};
use crate::intel::whois::{rdap_lookup, whois_lookup};
use crate::ollama::client::OllamaClient;
use crate::risk::engine::build_website_risk;
use tauri::{Emitter, State};
use uuid::Uuid;

#[allow(dead_code)]
pub struct AppState {
    pub ollama: OllamaClient,
    pub sidecar: SidecarClient,
}

fn map_flag_category(flag_code: &str) -> RedFlagCategory {
    let upper = flag_code.to_ascii_uppercase();
    if upper.contains("PAY") || upper.contains("UPI") || upper.contains("CRYPTO") || upper.contains("CARD") {
        RedFlagCategory::Payment
    } else if upper.contains("CORR") || upper.contains("SHARED") || upper.contains("CLUSTER") {
        RedFlagCategory::Correlation
    } else if upper.contains("WHOIS")
        || upper.contains("DOMAIN")
        || upper.contains("TLD")
        || upper.contains("DNS")
        || upper.contains("TLS")
        || upper.contains("SSL")
        || upper.contains("BRAND")
    {
        RedFlagCategory::Domain
    } else {
        RedFlagCategory::Content
    }
}

fn apply_sidecar_analysis(case: &mut CaseRecord, resp: AnalyzeUrlResponse) {
    if let Some(cc) = resp.contract_capture {
        case.capture = cc.capture;
        for upi in &cc.payment_intel.upi_ids {
            if !case.indicators.upi_ids.contains(upi) {
                case.indicators.upi_ids.push(upi.clone());
            }
        }
        case.payment_intel = cc.payment_intel;
    }

    if let Some(detail) = resp.analysis {
        if let Some(dns) = detail.dns {
            if !dns.a.is_empty() {
                case.domain_intel.resolved_ips = dns.a;
            }
            if !dns.ns.is_empty() {
                case.domain_intel.nameservers = dns.ns;
            }
            if !dns.mx.is_empty() {
                case.domain_intel.mx_records = dns.mx;
            }
        }
        if let Some(whois) = detail.whois {
            if whois.registrar.is_some() {
                case.domain_intel.registrar = whois.registrar;
            }
            if whois.domain_created_at.is_some() {
                case.domain_intel.created_at = whois.domain_created_at;
            }
            if whois.domain_expires_at.is_some() {
                case.domain_intel.expires_at = whois.domain_expires_at;
            }
            if whois.domain_age_days.is_some() {
                case.domain_intel.domain_age_days = whois.domain_age_days;
            }
            if !whois.name_servers.is_empty() {
                case.domain_intel.nameservers = whois.name_servers;
            }
        }
        if let Some(tls) = detail.tls {
            let issuer = tls.issuer_org.or(tls.issuer_cn);
            if issuer.is_some() {
                case.domain_intel.ssl_issuer = issuer;
            }
            if tls.not_after.is_some() {
                case.domain_intel.ssl_valid_to = tls.not_after;
            }
        }
        if let Some(contacts) = detail.contacts {
            for p in contacts.phones {
                if !case.indicators.phones.contains(&p) {
                    case.indicators.phones.push(p);
                }
            }
            for e in contacts.emails {
                if !case.indicators.emails.contains(&e) {
                    case.indicators.emails.push(e);
                }
            }
        }
    }

    let mut flags: Vec<WebsiteRedFlag> = resp
        .red_flags
        .into_iter()
        .map(|f| WebsiteRedFlag {
            category: map_flag_category(&f.flag),
            label: f.flag,
            weight: f.weight,
            reason: f.evidence,
        })
        .collect();

    let ml_available = resp
        .ml_assessment
        .as_ref()
        .map(|m| m.available)
        .unwrap_or(false);
    let ml_score = resp.ml_risk_score.unwrap_or(0.0);
    if ml_available && ml_score >= 35.0 {
        flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Domain,
            label: format!("ML URL Classifier ({ml_score:.0}/100)"),
            weight: (ml_score * 0.25).round(),
            reason: format!(
                "Scheme-invariant lexical GBDT risk score {ml_score:.0}/100"
            ),
        });
    }

    let board_score = resp.risk_score.unwrap_or(0.0);
    let effective_pct = if ml_available && ml_score >= 75.0 {
        board_score.max((board_score * 0.35 + ml_score * 0.65).round())
    } else if ml_available && ml_score <= 25.0 && board_score < 25.0 {
        board_score.max(ml_score)
    } else if ml_available {
        board_score.max((ml_score * 0.5).round())
    } else {
        board_score
    }
    .clamp(0.0, 100.0);

    let risk_level = if effective_pct >= 75.0 {
        RiskLevel::Critical
    } else if effective_pct >= 50.0 {
        RiskLevel::High
    } else if effective_pct >= 25.0 {
        RiskLevel::Medium
    } else {
        RiskLevel::Low
    };

    let fraud_type = if effective_pct < 25.0 {
        "Benign / False Positive".to_string()
    } else if !case.payment_intel.upi_ids.is_empty() || case.payment_intel.suspicious_indicator {
        "Phishing / Fake Utility Payment".to_string()
    } else if flags.iter().any(|f| f.label.to_ascii_uppercase().contains("BRAND")) {
        "Impersonation / Govt Portal".to_string()
    } else {
        "Phishing / Suspected Fraud".to_string()
    };

    let website_type = if effective_pct < 25.0 {
        "Public Web Page".to_string()
    } else {
        "Suspect Web Portal".to_string()
    };

    let ai_confidence = (resp.confidence.unwrap_or(0.75) * 100.0)
        .max(if ml_available { 85.0 } else { 50.0 })
        .clamp(15.0, 99.0);

    case.website_risk = WebsiteRisk {
        website_type,
        fraud_type,
        ai_confidence,
        website_red_flags: flags,
        red_flag_percentage: effective_pct,
        risk_level,
    };

    if let Some(summary) = resp.case_summary {
        if case.verification.reviewer_remarks.is_empty() && !summary.trim().is_empty() {
            case.verification.reviewer_remarks = summary;
        }
    }
}

fn process_ingested_cases(
    mut cases: Vec<CaseRecord>,
    sidecar: &SidecarClient,
    window: Option<&tauri::Window>,
) -> Result<Vec<CaseRecord>> {
    let conn = open_db()?;
    let allow_private = std::env::var("KAVALAN_TEST_ALLOW_LOOPBACK").as_deref() == Ok("1");
    let total = cases.len();

    for (idx, case) in cases.iter_mut().enumerate() {
        if let Some(w) = window {
            let _ = w.emit(
                "kavalan://analysis-progress",
                serde_json::json!({
                    "current": idx + 1,
                    "total": total,
                    "domain": case.domain,
                }),
            );
        }

        // Stage 1b: SSRF & URL guard BEFORE any outbound DNS/WHOIS/TLS/Playwright call
        let url_allowed = if case.raw_url.is_empty() {
            false
        } else {
            match validate_public_url(&case.raw_url, allow_private) {
                Ok(parsed) => {
                    case.domain = parsed.host;
                    true
                }
                Err(_) => {
                    case.domain = String::new();
                    case.intel_status = IntelStatus::New;
                    case.blacklist_status = BlacklistStatus::Suspected;
                    case.capture = Capture {
                        status: CaptureStatus::AccessDenied,
                        ..Default::default()
                    };
                    false
                }
            }
        };

        if url_allowed {
            // Stage 2: Blacklist check
            if is_blacklisted(&conn, &case.domain)? {
                case.intel_status = IntelStatus::Blacklisted;
                case.blacklist_status = BlacklistStatus::ConfirmedBlacklisted;
                if let Ok(src) = db_blacklist_status(&conn, &case.domain) {
                    case.blacklist_source =
                        Some(src.split('|').next().unwrap_or("").to_string());
                }
            } else {
                case.intel_status = IntelStatus::New;
                case.blacklist_status = BlacklistStatus::NotFound;
            }

            // Stage 3 & 4: Prefer sidecar POST /analyze-url (retrained ML scorer + board_agent + passive capture)
            let mut sidecar_done = false;
            if sidecar.is_available() {
                if let Ok(analysis_resp) = sidecar.analyze_url(&case.raw_url, total <= 3) {
                    apply_sidecar_analysis(case, analysis_resp);
                    sidecar_done = true;
                } else if let Ok((capture, payment_intel, text_excerpt)) =
                    sidecar.capture(&case.raw_url)
                {
                    case.capture = capture;
                    case.payment_intel = payment_intel;
                    if let Some(excerpt) = &text_excerpt {
                        let weights = get_weights(&conn)?;
                        case.website_risk = build_website_risk(
                            &case.domain,
                            Some(excerpt),
                            &case.payment_intel,
                            &weights,
                        );
                    }
                    sidecar_done = true;
                }
            }

            if !sidecar_done {
                let domain = &case.domain;
                if !domain.is_empty() && is_valid_dns_domain(domain) {
                    if let Ok(ips) = resolve_a_sync(domain) {
                        case.domain_intel.resolved_ips = ips.clone();
                        if ips.iter().any(|ip| is_private_or_loopback(ip)) {
                            case.blacklist_status = BlacklistStatus::Suspected;
                        }
                    }
                    if let Ok(ns) = resolve_ns_sync(domain) {
                        case.domain_intel.nameservers = ns;
                    }
                    if let Ok(mx) = resolve_mx_sync(domain) {
                        case.domain_intel.mx_records = mx;
                    }

                    match whois_lookup(domain) {
                        Ok(w) => {
                            case.domain_intel.registrar = w.registrar;
                            case.domain_intel.created_at = w.created_at;
                            case.domain_intel.expires_at = w.expires_at;
                            case.domain_intel.nameservers = w.nameservers;
                        }
                        Err(_) => {
                            if let Ok(w) = rdap_lookup(domain) {
                                case.domain_intel.registrar = w.registrar;
                                case.domain_intel.created_at = w.created_at;
                                case.domain_intel.expires_at = w.expires_at;
                                case.domain_intel.nameservers = w.nameservers;
                            }
                        }
                    }

                    if let Ok(tls) = inspect_tls(domain) {
                        case.domain_intel.ssl_issuer = tls.ssl_issuer;
                        case.domain_intel.ssl_valid_to = tls.ssl_valid_to;
                    }
                }
                let weights = get_weights(&conn)?;
                case.website_risk =
                    build_website_risk(&case.domain, None, &case.payment_intel, &weights);
                case.capture = Capture {
                    status: CaptureStatus::AccessDenied,
                    ..Default::default()
                };
            }
        }

        // Stage 5: Save to DB
        insert_case(&conn, case)?;
    }

    Ok(cases)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ingest_ncrp_file(
    file_path: String,
    window: tauri::Window,
    _state: State<'_, AppState>,
) -> Result<Vec<CaseRecord>> {
    tokio::task::spawn_blocking(move || {
        let cases = parse_ncrp_file(&file_path)?;
        let sidecar = SidecarClient::new();
        process_ingested_cases(cases, &sidecar, Some(&window))
    })
    .await
    .map_err(|e| KavalanError::Internal(format!("ingest task join error: {e}")))?
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ingest_ncrp_bytes(
    file_name: String,
    file_bytes: Vec<u8>,
    window: tauri::Window,
    _state: State<'_, AppState>,
) -> Result<Vec<CaseRecord>> {
    tokio::task::spawn_blocking(move || {
        let cases = parse_ncrp_bytes(&file_name, &file_bytes)?;
        let sidecar = SidecarClient::new();
        process_ingested_cases(cases, &sidecar, Some(&window))
    })
    .await
    .map_err(|e| KavalanError::Internal(format!("ingest bytes task join error: {e}")))?
}

#[tauri::command(rename_all = "snake_case")]
pub async fn analyze_single_url(
    url: String,
    complaint_id: Option<String>,
    window: tauri::Window,
    _state: State<'_, AppState>,
) -> Result<CaseRecord> {
    let trimmed = url.trim().to_string();
    if trimmed.is_empty() {
        return Err(KavalanError::InvalidInput("URL cannot be empty".into()));
    }
    let normalized = if trimmed.contains("://") {
        trimmed
    } else {
        format!("https://{trimmed}")
    };

    let allow_private = std::env::var("KAVALAN_TEST_ALLOW_LOOPBACK").as_deref() == Ok("1");
    let parsed = validate_public_url(&normalized, allow_private)?;

    let id = Uuid::new_v4().to_string();
    let cid = complaint_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("LIVE-URL-{}", &id[..6].to_uppercase()));

    let mut case = CaseRecord::default();
    case.id = id;
    case.complaint_id = cid;
    case.raw_url = normalized.clone();
    case.final_url = normalized.clone();
    case.domain = parsed.host;
    case.indicators.urls = vec![normalized];

    tokio::task::spawn_blocking(move || {
        let sidecar = SidecarClient::new();
        let mut results = process_ingested_cases(vec![case], &sidecar, Some(&window))?;
        results
            .pop()
            .ok_or_else(|| KavalanError::Internal("analysis returned no case".into()))
    })
    .await
    .map_err(|e| KavalanError::Internal(format!("analyze_single_url join error: {e}")))?
}
