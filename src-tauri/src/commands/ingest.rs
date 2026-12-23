use crate::contracts::case_record::{
    BlacklistStatus, Capture, CaptureStatus, CaseRecord, IntelStatus, RedFlagCategory, RiskLevel,
    WebsiteRedFlag, WebsiteRisk,
};
use crate::db::blacklist::{blacklist_status as db_blacklist_status, is_blacklisted};
use crate::db::cases::{get_case, insert_case};
use crate::db::connection::open_db;
use crate::db::weights::{ScoringWeights, configured_weights};
use crate::error::{KavalanError, Result};
use crate::ingest::ncrp::{parse_ncrp_bytes, parse_ncrp_file};
use crate::intel::dns::{is_private_or_loopback, resolve_a_sync, resolve_mx_sync, resolve_ns_sync};
use crate::intel::sidecar_client::{AnalyzeUrlResponse, SidecarClient};
use crate::intel::tls::inspect_tls;
use crate::intel::url_guard::{is_valid_dns_domain, parse_http_url, validate_public_url};
use crate::intel::whois::{rdap_lookup, whois_lookup};
use crate::ollama::client::OllamaClient;
use crate::risk::engine::{build_website_risk, compute_payment_risk};
use rusqlite::{Connection, OptionalExtension};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Emitter, State};
use uuid::Uuid;

#[allow(dead_code)]
pub struct AppState {
    pub ollama: OllamaClient,
    pub sidecar: SidecarClient,
    pub offline_mode: AtomicBool,
}

#[tauri::command]
pub fn get_network_mode(state: State<'_, AppState>) -> Result<bool> {
    Ok(state.offline_mode.load(Ordering::Relaxed))
}

#[tauri::command(rename_all = "snake_case")]
pub fn set_network_mode(offline: bool, state: State<'_, AppState>) -> Result<bool> {
    state.offline_mode.store(offline, Ordering::Relaxed);
    Ok(offline)
}

fn map_flag_category(flag_code: &str) -> RedFlagCategory {
    let upper = flag_code.to_ascii_uppercase();
    if upper.contains("PAY")
        || upper.contains("UPI")
        || upper.contains("CRYPTO")
        || upper.contains("CARD")
    {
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

fn level_for_score(score: f64) -> RiskLevel {
    if score >= 75.0 {
        RiskLevel::Critical
    } else if score >= 50.0 {
        RiskLevel::High
    } else if score >= 25.0 {
        RiskLevel::Medium
    } else {
        RiskLevel::Low
    }
}

pub(super) fn apply_sidecar_analysis(
    case: &mut CaseRecord,
    resp: AnalyzeUrlResponse,
    configured: Option<&ScoringWeights>,
) {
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
            } else if !dns.aaaa.is_empty() {
                case.domain_intel.resolved_ips = dns.aaaa;
            }
            if !dns.ns.is_empty() {
                case.domain_intel.nameservers = dns.ns;
            }
            if !dns.mx.is_empty() {
                case.domain_intel.mx_records = dns.mx;
            }
            if dns.asn.is_some() {
                case.domain_intel.asn = dns.asn;
            }
            if dns.hosting_org.is_some() {
                case.domain_intel.hosting_org = dns.hosting_org;
            }
        }
        if let Some(whois) = detail.whois {
            case.domain_intel.status = whois.domain_status;
            case.domain_intel.abuse_email = whois.abuse_email;
            case.domain_intel.contact_email = whois.contact_email;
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
            case.domain_intel.ssl_valid_from = tls.not_before;
            case.domain_intel.certificate_sha256 = tls.certificate_sha256;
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
        if let Some(cap_meta) = detail.capture {
            if let Some(url) = cap_meta.final_url.filter(|u| parse_http_url(u).is_ok()) {
                case.final_url = url;
            }
            if let Some(pay_meta) = cap_meta.payment {
                for link in pay_meta.candidate_payment_links {
                    let trimmed = link.trim().to_string();
                    if !trimmed.is_empty()
                        && case.indicators.urls.len() < 10
                        && !case.indicators.urls.contains(&trimmed)
                    {
                        case.indicators.urls.push(trimmed);
                    }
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

    // Only replace rule contributions when officers have configured weights.
    // Retain the independent lexical model contribution in the existing blend.
    let mut board_score = resp.risk_score.unwrap_or_default();
    if let Some(weights) = configured.filter(|_| !flags.is_empty()) {
        for flag in &mut flags {
            flag.weight = match flag.category {
                RedFlagCategory::Content => weights.weight_content_red_flags,
                RedFlagCategory::Domain => weights.weight_domain_age,
                RedFlagCategory::Payment => weights.weight_payment_gateway,
                RedFlagCategory::Correlation => weights.weight_lookalike,
            };
        }
        board_score = flags.iter().map(|f| f.weight).sum::<f64>().min(100.0);
    }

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
            reason: format!("Scheme-invariant lexical GBDT risk score {ml_score:.0}/100"),
        });
    }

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

    let risk_level = level_for_score(effective_pct);

    let fraud_type = if effective_pct < 25.0 {
        "Benign / False Positive".to_string()
    } else if !case.payment_intel.upi_ids.is_empty() || case.payment_intel.suspicious_indicator {
        "Phishing / Fake Utility Payment".to_string()
    } else if flags
        .iter()
        .any(|f| f.label.to_ascii_uppercase().contains("BRAND"))
    {
        "Suspected brand impersonation".to_string()
    } else {
        "Phishing / Suspected Fraud".to_string()
    };

    let website_type = if effective_pct < 25.0 {
        "Public Web Page".to_string()
    } else {
        "Suspect Web Portal".to_string()
    };

    let ai_confidence = (resp.confidence.unwrap_or_default() * 100.0).clamp(0.0, 100.0);

    let available = resp
        .risk_components
        .iter()
        .filter(|v| v["available"] == true)
        .count();
    let has_components = !resp.risk_components.is_empty();
    case.website_risk = WebsiteRisk {
        evaluated: has_components.then_some(available),
        applicable: has_components.then_some(resp.risk_components.len()),
        website_type,
        fraud_type,
        ai_confidence,
        website_red_flags: flags,
        red_flag_percentage: effective_pct,
        risk_level,
        source: Some("RULE".into()),
        weighted_score: Some(effective_pct),
        ..Default::default()
    };
}

// Import identity is scoped to a complaint. A second complaint about the same URL
// is independent evidence. Explicit scans use fresh IDs and can create new captures.
fn prior_import(conn: &Connection, case: &CaseRecord) -> Result<Option<CaseRecord>> {
    if case.complaint_id.is_empty() {
        return Ok(None);
    }
    let id: Option<String> = conn
        .query_row(
            "SELECT id FROM cases WHERE complaint_id=?1 AND raw_url=?2
         AND id NOT IN ('demo-case-001','demo-case-002','demo-case-003')
         ORDER BY rowid DESC LIMIT 1",
            (&case.complaint_id, &case.raw_url),
            |r| r.get(0),
        )
        .optional()?;
    match id {
        Some(id) => get_case(conn, &id),
        None => Ok(None),
    }
}

fn persist_import(conn: &mut Connection, case: &mut CaseRecord) -> Result<()> {
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    if let Some(existing) = prior_import(&tx, case)? {
        *case = existing;
        return Ok(());
    }
    if !case.domain.is_empty()
        && case.intel_status == IntelStatus::New
        && tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM cases WHERE domain=?1 AND id NOT LIKE 'demo-case-%')",
            [&case.domain],
            |r| r.get::<_, bool>(0),
        )?
    {
        case.intel_status = IntelStatus::PreviouslyReported;
    }
    super::investigation::apply_feed(&tx, case)?;
    let weights = configured_weights(&tx)?.unwrap_or_default();
    let risk = &mut case.website_risk;
    if case.blacklist_status != BlacklistStatus::Unknown {
        if let Some(n) = &mut risk.evaluated {
            *n += 1;
        }
    }
    if case.blacklist_status == BlacklistStatus::ConfirmedBlacklisted {
        risk.website_red_flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Correlation,
            label: "Confirmed blacklist match".into(),
            reason: case
                .blacklist_source
                .clone()
                .unwrap_or_else(|| "Local intelligence".into()),
            weight: weights.weight_blacklist_match,
        });
        risk.red_flag_percentage =
            (risk.red_flag_percentage + weights.weight_blacklist_match).min(100.);
    }
    if case.intel_status == IntelStatus::PreviouslyReported {
        risk.website_red_flags.push(WebsiteRedFlag {
            category: RedFlagCategory::Correlation,
            label: "Previous complaint".into(),
            reason: "A local record already references this domain. Verify independence.".into(),
            weight: weights.weight_lookalike,
        });
        risk.red_flag_percentage = (risk.red_flag_percentage + weights.weight_lookalike).min(100.);
    }
    risk.weighted_score = Some(risk.red_flag_percentage);
    if case.domain.is_empty() {
        risk.weighted_score = None;
    }
    let [medium, high, critical] = super::investigation::limits(&tx)?;
    let pct = case.website_risk.red_flag_percentage;
    case.website_risk.risk_level = if pct >= critical as f64 {
        RiskLevel::Critical
    } else if pct >= high as f64 {
        RiskLevel::High
    } else if pct >= medium as f64 {
        RiskLevel::Medium
    } else {
        RiskLevel::Low
    };
    if case.incomplete_capture() {
        case.website_risk.website_type = "Partial analysis".into();
        if case.website_risk.rationale.is_none()
            || case.website_risk.fraud_type.starts_with("Benign")
        {
            case.website_risk.fraud_type = case.assessment_category().to_owned();
        }
    }
    insert_case(&tx, case)?;
    if case.capture.captured_at.is_some() {
        super::investigation::snapshot(&tx, case)?;
    }
    tx.commit()?;
    Ok(())
}

fn process_ingested_cases(
    mut cases: Vec<CaseRecord>,
    sidecar: &SidecarClient,
    window: Option<&tauri::Window>,
    offline_mode: bool,
) -> Result<Vec<CaseRecord>> {
    let mut conn = open_db()?;
    let configured = configured_weights(&conn)?;
    let weights = configured.clone().unwrap_or_default();
    let has_sources: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM local_blacklist WHERE active=1)",
        [],
        |r| r.get(0),
    )?;
    let allow_private = false;
    let total = cases.len();
    let model = OllamaClient::new().ok().filter(OllamaClient::is_available);

    for (idx, case) in cases.iter_mut().enumerate() {
        if let Some(w) = window {
            let _ = w.emit(
                "kavalan://analysis-progress",
                serde_json::json!({
                    "current": idx + 1,
                    "total": total,
                    "domain": case.domain,
                    "offline_mode": offline_mode,
                }),
            );
        }

        if let Some(existing) = prior_import(&conn, case)? {
            *case = existing;
            continue;
        }
        if case.raw_url.is_empty() {
            case.capture.visible_text_excerpt = Some("No website URL in complaint".into());
            crate::ollama::assessment::assess(case, model.as_ref());
            persist_import(&mut conn, case)?;
            continue;
        }

        // Offline Air-Gapped Mode: ZERO outbound DNS, WHOIS, RDAP, TLS, or Playwright requests.
        if offline_mode {
            if let Ok(parsed) = parse_http_url(&case.raw_url) {
                case.domain = parsed.host;
            }
            if !case.domain.is_empty() && is_blacklisted(&conn, &case.domain)? {
                case.intel_status = IntelStatus::Blacklisted;
                case.blacklist_status = BlacklistStatus::ConfirmedBlacklisted;
                if let Ok(src) = db_blacklist_status(&conn, &case.domain) {
                    case.blacklist_source = Some(src.split('|').next().unwrap_or("").to_string());
                }
            } else {
                case.intel_status = IntelStatus::New;
                case.blacklist_status = if has_sources {
                    BlacklistStatus::NotFound
                } else {
                    BlacklistStatus::Unknown
                };
            }

            let mut scored = false;
            if sidecar.is_available() {
                if let Ok(resp) = sidecar.score_url_offline(&case.raw_url) {
                    apply_sidecar_analysis(case, resp, configured.as_ref());
                    scored = true;
                }
            }
            if !scored {
                case.website_risk =
                    build_website_risk(&case.domain, None, &case.payment_intel, &weights);
            }
            case.capture = Capture {
                status: CaptureStatus::AccessDenied,
                visible_text_excerpt: Some(
                    "Offline Air-Gapped Mode active: external network capture/DNS/WHOIS/TLS disabled; scored locally via ML lexical model + local blacklist.".into(),
                ),
                ..Default::default()
            };
            crate::ollama::assessment::assess(case, model.as_ref());
            persist_import(&mut conn, case)?;
            continue;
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
                    case.blacklist_source = Some(src.split('|').next().unwrap_or("").to_string());
                }
            } else {
                case.intel_status = IntelStatus::New;
                case.blacklist_status = if has_sources {
                    BlacklistStatus::NotFound
                } else {
                    BlacklistStatus::Unknown
                };
            }

            // Stage 3 & 4: Prefer sidecar POST /analyze-url (retrained ML scorer + board_agent + passive capture)
            let mut sidecar_done = false;
            if sidecar.is_available() {
                if let Ok(analysis_resp) = sidecar.analyze_url(&case.raw_url, false) {
                    apply_sidecar_analysis(case, analysis_resp, configured.as_ref());
                    sidecar_done = true;
                } else if let Ok((capture, payment_intel, text_excerpt)) =
                    sidecar.capture(&case.raw_url)
                {
                    case.capture = capture;
                    case.payment_intel = payment_intel;
                    if let Some(excerpt) = &text_excerpt {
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

            if sidecar_done
                && case.domain_intel.resolved_ips.is_empty()
                && !case.domain.is_empty()
                && is_valid_dns_domain(&case.domain)
            {
                if let Ok(ips) = resolve_a_sync(&case.domain) {
                    case.domain_intel.resolved_ips = ips;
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
                case.website_risk =
                    build_website_risk(&case.domain, None, &case.payment_intel, &weights);
                case.capture = Capture {
                    status: CaptureStatus::AccessDenied,
                    ..Default::default()
                };
            }
        }

        for flag in &mut case.payment_intel.payment_red_flags {
            flag.weight = (flag.weight * weights.weight_payment_gateway / 25.0)
                .round()
                .min(100.);
        }
        case.payment_intel.payment_risk_score = compute_payment_risk(&case.payment_intel, &weights);

        // Stage 5: Save to DB
        crate::ollama::assessment::assess(case, model.as_ref());
        persist_import(&mut conn, case)?;
    }

    Ok(cases)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ingest_ncrp_file(
    file_path: String,
    allow_online_once: Option<bool>,
    window: tauri::Window,
    state: State<'_, AppState>,
) -> Result<Vec<CaseRecord>> {
    let offline = state.offline_mode.load(Ordering::Relaxed) && !allow_online_once.unwrap_or(false);
    tokio::task::spawn_blocking(move || {
        let cases = parse_ncrp_file(&file_path)?;
        let sidecar = SidecarClient::new();
        process_ingested_cases(cases, &sidecar, Some(&window), offline)
    })
    .await
    .map_err(|e| KavalanError::Internal(format!("ingest task join error: {e}")))?
}

#[tauri::command(rename_all = "snake_case")]
pub async fn ingest_ncrp_bytes(
    file_name: String,
    file_bytes: Vec<u8>,
    allow_online_once: Option<bool>,
    window: tauri::Window,
    state: State<'_, AppState>,
) -> Result<Vec<CaseRecord>> {
    let offline = state.offline_mode.load(Ordering::Relaxed) && !allow_online_once.unwrap_or(false);
    tokio::task::spawn_blocking(move || {
        let cases = parse_ncrp_bytes(&file_name, &file_bytes)?;
        let sidecar = SidecarClient::new();
        process_ingested_cases(cases, &sidecar, Some(&window), offline)
    })
    .await
    .map_err(|e| KavalanError::Internal(format!("ingest bytes task join error: {e}")))?
}

#[tauri::command(rename_all = "snake_case")]
pub async fn analyze_single_url(
    url: String,
    complaint_id: Option<String>,
    allow_online_once: Option<bool>,
    window: tauri::Window,
    state: State<'_, AppState>,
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

    let allow_private = false;
    let offline = state.offline_mode.load(Ordering::Relaxed) && !allow_online_once.unwrap_or(false);

    tokio::task::spawn_blocking(move || {
        let host = if offline {
            parse_http_url(&normalized)?.host
        } else {
            validate_public_url(&normalized, allow_private)?.host
        };

        let id = Uuid::new_v4().to_string();
        let cid = complaint_id
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("LIVE-URL-{}", &id[..6].to_uppercase()));

        let mut case = CaseRecord::default();
        case.id = id;
        case.complaint_id = cid;
        case.raw_url = normalized.clone();
        case.final_url = normalized.clone();
        case.domain = host;
        case.indicators.urls = vec![normalized];

        let sidecar = SidecarClient::new();
        let mut results = process_ingested_cases(vec![case], &sidecar, Some(&window), offline)?;
        results
            .pop()
            .ok_or_else(|| KavalanError::Internal("analysis returned no case".into()))
    })
    .await
    .map_err(|e| KavalanError::Internal(format!("analyze_single_url join error: {e}")))?
}

#[cfg(test)]
mod import_tests {
    use super::*;

    #[test]
    fn configured_rules_are_applied_before_classification() {
        let response = serde_json::from_value(serde_json::json!({
            "risk_score": 10, "red_flags": [{"flag":"URGENCY", "weight":10}]
        }))
        .unwrap();
        let mut case = CaseRecord::default();
        let weights = ScoringWeights {
            weight_content_red_flags: 37.0,
            ..Default::default()
        };
        apply_sidecar_analysis(&mut case, response, Some(&weights));
        assert_eq!(case.website_risk.red_flag_percentage, 37.0);
        assert_eq!(case.website_risk.risk_level, RiskLevel::Medium);
    }

    #[test]
    fn redirect_destination_is_preserved_without_changing_source() {
        let mut c = CaseRecord {
            raw_url: "https://one.test/".into(),
            ..Default::default()
        };
        let response = serde_json::from_value(serde_json::json!({
            "analysis": {"capture": {"final_url": "https://two.test/shop"}}
        }))
        .unwrap();
        apply_sidecar_analysis(&mut c, response, None);
        assert_eq!(c.raw_url, "https://one.test/");
        assert_eq!(c.final_url, "https://two.test/shop");
    }

    #[test]
    fn csv_and_workbook_share_import_identity() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::schema::init(&conn).unwrap();
        for ext in ["csv", "xlsx"] {
            let path = format!(
                "{}/../scripts/sample_ncrp_daily.{ext}",
                env!("CARGO_MANIFEST_DIR")
            );
            let mut rows = parse_ncrp_file(&path).unwrap();
            assert_eq!(rows.len(), 12);
            for row in &mut rows {
                persist_import(&mut conn, row).unwrap();
            }
            assert_eq!(crate::db::cases::list_cases(&conn).unwrap().len(), 12);
        }
    }

    #[test]
    fn repeated_import_preserves_evidence_and_other_complaints() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::schema::init(&conn).unwrap();
        let data = b"complaint_id,suspect_url\nA,https://shop.test/\nA,https://shop.test/\nB,https://shop.test/";
        let mut cases = parse_ncrp_bytes("test.csv", data).unwrap();
        for c in &mut cases {
            persist_import(&mut conn, c).unwrap();
        }
        assert_eq!(cases[0].id, cases[1].id);
        assert_ne!(cases[0].id, cases[2].id);
        assert_eq!(cases[2].intel_status, IntelStatus::PreviouslyReported);
        assert_eq!(crate::db::cases::list_cases(&conn).unwrap().len(), 2);
        assert_eq!(
            conn.query_row("SELECT count(*) FROM audit_log", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            2
        );
    }
}
