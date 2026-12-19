use crate::contracts::case_record::{
    BlacklistStatus, Capture, CaptureStatus, CaseRecord, IntelStatus,
};
use crate::db::blacklist::{blacklist_status as db_blacklist_status, is_blacklisted};
use crate::db::cases::insert_case;
use crate::db::connection::open_db;
use crate::db::weights::get_weights;
use crate::error::{KavalanError, Result};
use crate::ingest::ncrp::{parse_ncrp_bytes, parse_ncrp_file};
use crate::intel::dns::{is_private_or_loopback, resolve_a_sync, resolve_mx_sync, resolve_ns_sync};
use crate::intel::sidecar_client::SidecarClient;
use crate::intel::tls::inspect_tls;
use crate::intel::url_guard::{is_valid_dns_domain, validate_public_url};
use crate::intel::whois::{rdap_lookup, whois_lookup};
use crate::ollama::client::OllamaClient;
use crate::risk::engine::build_website_risk;
use tauri::{Emitter, State};

#[allow(dead_code)]
pub struct AppState {
    pub ollama: OllamaClient,
    pub sidecar: SidecarClient,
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

            // Stage 3: Domain intelligence (DNS, WHOIS, TLS) — only on valid DNS domains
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

            // Stage 4: Sidecar capture (graceful fallback if sidecar offline)
            if sidecar.is_available() {
                match sidecar.capture(&case.raw_url) {
                    Ok((capture, payment_intel, text_excerpt)) => {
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
                    }
                    Err(_) => {
                        case.capture = Capture {
                            status: CaptureStatus::Timeout,
                            ..Default::default()
                        };
                    }
                }
            } else {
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
