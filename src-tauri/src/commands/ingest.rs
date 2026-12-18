use crate::contracts::case_record::{CaseRecord, Capture, CaptureStatus, IntelStatus, BlacklistStatus};
use crate::db::connection::open_db;
use crate::db::cases::insert_case;
use crate::db::blacklist::{is_blacklisted, blacklist_status as db_blacklist_status};
use crate::error::Result;
use crate::ingest::ncrp::parse_ncrp_file;
use crate::intel::dns::{resolve_a_sync, resolve_mx_sync, resolve_ns_sync, is_private_or_loopback};
use crate::intel::sidecar_client::SidecarClient;
use crate::intel::tls::inspect_tls;
use crate::intel::whois::{whois_lookup, rdap_lookup};
use crate::ollama::client::OllamaClient;
use crate::risk::engine::build_website_risk;
use crate::db::weights::get_weights;
use tauri::State;

pub struct AppState {
    pub ollama: OllamaClient,
    pub sidecar: SidecarClient,
}

#[tauri::command(rename_all = "snake_case")]
pub fn ingest_ncrp_file(file_path: String, state: State<'_, AppState>) -> Result<Vec<CaseRecord>> {
    let conn = open_db()?;
    let mut cases = parse_ncrp_file(&file_path)?;

    for case in &mut cases {
        // Stage 1: Indicators already extracted during parsing (see ncrp.rs)

        // Stage 2: Blacklist check
        if is_blacklisted(&conn, &case.domain)? {
            case.intel_status = IntelStatus::Blacklisted;
            case.blacklist_status = BlacklistStatus::ConfirmedBlacklisted;
            if let Ok(src) = db_blacklist_status(&conn, &case.domain) {
                case.blacklist_source = Some(src.split('|').next().unwrap_or("").to_string());
            }
        } else {
            case.intel_status = IntelStatus::New;
            case.blacklist_status = BlacklistStatus::NotFound;
        }

        // Stage 3: Domain intelligence (DNS, WHOIS, TLS)
        let domain = &case.domain;
        if !domain.is_empty() {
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

            match inspect_tls(domain) {
                Ok(tls) => {
                    case.domain_intel.ssl_issuer = tls.ssl_issuer;
                    case.domain_intel.ssl_valid_to = tls.ssl_valid_to;
                }
                Err(_) => {}
            }
        }

        // Stage 4: Sidecar capture (graceful fallback if sidecar offline)
        if !case.raw_url.is_empty() {
            if state.sidecar.is_available() {
                match state.sidecar.capture(&case.raw_url) {
                    Ok((capture, payment_intel, text_excerpt)) => {
                        case.capture = capture;
                        case.payment_intel = payment_intel;
                        if let Some(excerpt) = &text_excerpt {
                            let weights = get_weights(&conn)?;
                            case.website_risk = build_website_risk(domain, Some(excerpt), &case.payment_intel, &weights);
                        }
                    }
                    Err(_) => {
                        case.capture = Capture { status: CaptureStatus::Timeout, ..Default::default() };
                    }
                }
            } else {
                case.capture = Capture { status: CaptureStatus::AccessDenied, ..Default::default() };
            }
        }

        // Stage 5: Save to DB
        insert_case(&conn, case)?;
    }

    Ok(cases)
}
