use crate::contracts::case_record::IntelStatus;
use crate::contracts::case_record::{
    BlacklistStatus, Capture, CaptureStatus, CaseRecord, HistoricalSnapshotSummary,
    RedFlagCategory, RiskLevel, WebsiteRedFlag, WebsiteRisk,
};
use crate::db::blacklist::{
    ConfiguredThreatFeed, delete_threat_feed, list_threat_feeds, load_local_threat_feed,
    toggle_threat_feed,
};
use crate::db::cases::{
    EvidenceFileRow, EvidenceIntegrityResult, audit_log, get_case, insert_case, list_cases,
    list_evidence_files, record_evidence_file, sha256_file, update_case,
    verify_case_evidence_files,
};
use crate::db::connection::open_db;
use crate::db::snapshots::{
    AuthorisedHistoricalSource, DomainSnapshot, delete_historical_source, insert_snapshot,
    list_historical_sources, list_snapshots_for_domain, save_historical_source,
    toggle_historical_source,
};
use crate::db::weights::{ScoringWeights, get_weights};
use crate::error::{KavalanError, Result};
use crate::ingest::ncrp::{parse_ncrp_bytes, parse_ncrp_file};
use crate::intel::blacklist_check::apply_blacklist_and_correlation;
use crate::intel::dns::{
    detect_cdn_proxy, is_private_or_loopback, resolve_a_sync, resolve_aaaa_sync,
    resolve_cname_sync, resolve_mx_sync, resolve_ns_sync, resolve_txt_sync,
};
use crate::intel::sidecar_client::{AnalyzeUrlResponse, SidecarClient};
use crate::intel::tls::inspect_tls;
use crate::intel::url_guard::parse_http_url;
use crate::intel::url_guard::{detect_pii_in_query, is_valid_dns_domain, validate_public_url};
use crate::intel::whois::{compute_domain_age_days, rdap_ip_lookup, rdap_lookup, whois_lookup};
use crate::ollama::classifier::{apply_classification_to_case, classify_case_with_local_llm};
use crate::ollama::client::OllamaClient;
use crate::risk::engine::evaluate_case_risk;
use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use sha2::Digest;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Emitter, State};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
pub struct BatchTargetItem {
    pub case_id: String,
    pub complaint_id: String,
    pub url: String,
    pub domain: String,
    pub pii_warning: Option<String>,
    pub blocked_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PendingBatchApproval {
    pub batch_id: String,
    pub items: Vec<BatchTargetItem>,
}

#[derive(Debug, Clone, Default)]
pub struct BatchGateState {
    pub pending_batch: Option<PendingBatchApproval>,
}

impl BatchGateState {
    pub fn stage_batch(
        &mut self,
        cases: &[CaseRecord],
        allow_private: bool,
    ) -> PendingBatchApproval {
        let mut items = Vec::new();
        for case in cases {
            if case.raw_url.trim().is_empty() {
                continue;
            }
            let (pii_warning, blocked_reason) = match parse_http_url(&case.raw_url) {
                Ok(parsed)
                    if !allow_private
                        && crate::intel::url_guard::is_blocked_hostname(&parsed.host) =>
                {
                    (None, Some("Private or local address".into()))
                }
                Ok(parsed) => (detect_pii_in_query(parsed.query.as_deref()), None),
                Err(e) => (None, Some(e.to_string())),
            };
            items.push(BatchTargetItem {
                case_id: case.id.clone(),
                complaint_id: case.complaint_id.clone(),
                url: case.raw_url.clone(),
                domain: case.domain.clone(),
                pii_warning,
                blocked_reason,
            });
        }
        let batch = PendingBatchApproval {
            batch_id: Uuid::new_v4().to_string(),
            items,
        };
        self.pending_batch = Some(batch.clone());
        batch
    }

    pub fn deny(&mut self) {
        self.pending_batch = None;
    }

    pub fn consume_batch(&mut self, batch_id: &str) -> Result<PendingBatchApproval> {
        let batch = self.pending_batch.take().ok_or_else(|| {
            KavalanError::VerificationRequired(
                "No pending batch approval (already used, denied, or cleared)".into(),
            )
        })?;
        if batch.batch_id != batch_id {
            return Err(KavalanError::VerificationRequired(
                "Batch approval ID mismatch or expired".into(),
            ));
        }
        Ok(batch)
    }
}

pub struct AppState {
    pub offline_mode: AtomicBool,
    pub ollama: OllamaClient,
    pub sidecar: SidecarClient,
    pub notepad_gate: Mutex<crate::commands::ask_notepad::NotepadGateState>,
    pub batch_gate: Mutex<BatchGateState>,
    pub active_officer_id: Mutex<String>,
}

fn allow_private_from_env() -> bool {
    false
}
#[tauri::command(rename_all = "snake_case")]
pub fn get_network_mode(state: State<'_, AppState>) -> Result<bool> {
    Ok(state.offline_mode.load(Ordering::SeqCst))
}
#[tauri::command(rename_all = "snake_case")]
pub fn set_network_mode(offline: bool, state: State<'_, AppState>) -> Result<bool> {
    audit_log(
        &open_db()?,
        None,
        "set_network_mode",
        &serde_json::json!({"offline":offline}).to_string(),
    )?;
    state.offline_mode.store(offline, Ordering::SeqCst);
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
        weighted_score: effective_pct,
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
    let weights = get_weights(&tx)?;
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
    risk.weighted_score = risk.red_flag_percentage;
    risk.flag_count = risk.website_red_flags.len();
    let [medium, high, critical] = [
        weights.threshold_medium,
        weights.threshold_high,
        weights.threshold_critical,
    ];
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
        if case.capture.captured_at.is_none() {
            case.capture.status = CaptureStatus::AccessDenied;
            case.capture.failure_reason.get_or_insert_with(|| {
                "No capture available. Offline, blocked or collector unavailable.".into()
            });
        }
        case.website_risk.website_type = "Partial analysis".into();
        if case.website_risk.rationale.is_none()
            || case.website_risk.fraud_type.starts_with("Benign")
        {
            case.website_risk.fraud_type = case.assessment_category().to_owned();
        }
    }
    insert_case(&tx, case)?;
    for f in &case.capture.file_hashes {
        record_evidence_file(
            &tx,
            &case.id,
            &f.file_kind,
            &f.file_path,
            &f.sha256,
            f.size_bytes,
            "import",
        )?;
    }
    if case.capture.captured_at.is_some() {
        super::investigation::snapshot(&tx, case)?;
    }
    tx.commit()?;
    Ok(())
}

/// Parses an NCRP CSV/XLSX locally, checks local blacklist, saves cases offline,
/// and stages a one-time batch approval list without making ANY external network calls.
#[tauri::command(rename_all = "snake_case")]
pub fn ingest_ncrp_file(file_path: String, state: State<'_, AppState>) -> Result<Vec<CaseRecord>> {
    let mut conn = open_db()?;
    let mut cases = parse_ncrp_file(&file_path)?;

    for case in &mut cases {
        apply_blacklist_and_correlation(&conn, case);
        crate::ollama::assessment::assess(case, None);
        persist_import(&mut conn, case)?;
    }

    let allow_private = allow_private_from_env();
    let mut gate = state
        .batch_gate
        .lock()
        .map_err(|e| KavalanError::Internal(format!("batch gate lock error: {e}")))?;
    gate.stage_batch(&cases, allow_private);

    Ok(cases)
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
        let mut cases = parse_ncrp_bytes(&file_name, &file_bytes)?;
        let mut conn = open_db()?;
        let allow_private = allow_private_from_env();
        let total = cases.len();
        let sidecar = SidecarClient::new();

        let model = OllamaClient::new().ok().filter(OllamaClient::is_available);
        let weights = get_weights(&conn)?;
        for (idx, case) in cases.iter_mut().enumerate() {
            if let Some(prior) = prior_import(&conn, case)? {
                *case = prior;
                continue;
            }
            let _ = window.emit(
                "kavalan://analysis-progress",
                serde_json::json!({
                    "current": idx + 1,
                    "total": total,
                    "domain": case.domain,
                }),
            );
            apply_blacklist_and_correlation(&conn, case);
            if !case.raw_url.is_empty() && sidecar.is_available() {
                let result = if offline {
                    sidecar.score_url_offline(&case.raw_url)
                } else {
                    validate_public_url(&case.raw_url, allow_private)
                        .and_then(|_| sidecar.analyze_url(&case.raw_url, false))
                };
                if let Ok(resp) = result {
                    apply_sidecar_analysis(case, resp, Some(&weights));
                }
            }
            crate::ollama::assessment::assess(case, model.as_ref());
            persist_import(&mut conn, case)?;
        }
        Ok(cases)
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

    let allow_private = allow_private_from_env();
    let offline = state.offline_mode.load(Ordering::SeqCst) && !allow_online_once.unwrap_or(false);
    let parsed = if offline {
        parse_http_url(&normalized)?
    } else {
        validate_public_url(&normalized, allow_private)?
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
    case.domain = parsed.host;
    case.indicators.urls = vec![normalized.clone()];

    tokio::task::spawn_blocking(move || {
        let mut conn = open_db()?;
        let _ = window.emit(
            "kavalan://analysis-progress",
            serde_json::json!({ "current": 1, "total": 1, "domain": case.domain }),
        );
        let sidecar = SidecarClient::new();
        if sidecar.is_available() {
            if let Ok(resp) = if offline {
                sidecar.score_url_offline(&normalized)
            } else {
                sidecar.analyze_url(&normalized, false)
            } {
                apply_sidecar_analysis(&mut case, resp, Some(&get_weights(&conn)?));
            }
        }
        apply_blacklist_and_correlation(&conn, &mut case);
        let model = OllamaClient::new().ok().filter(OllamaClient::is_available);
        crate::ollama::assessment::assess(&mut case, model.as_ref());
        persist_import(&mut conn, &mut case)?;
        Ok(case)
    })
    .await
    .map_err(|e| KavalanError::Internal(format!("analyze_single_url join error: {e}")))?
}

#[tauri::command(rename_all = "snake_case")]
pub fn get_pending_batch_urls(state: State<'_, AppState>) -> Result<Option<PendingBatchApproval>> {
    let gate = state
        .batch_gate
        .lock()
        .map_err(|e| KavalanError::Internal(format!("batch gate lock error: {e}")))?;
    Ok(gate.pending_batch.clone())
}

#[tauri::command(rename_all = "snake_case")]
pub fn resolve_batch_inspection(
    batch_id: String,
    allow: bool,
    state: State<'_, AppState>,
) -> Result<Vec<CaseRecord>> {
    if !allow {
        let mut gate = state
            .batch_gate
            .lock()
            .map_err(|e| KavalanError::Internal(format!("batch gate lock error: {e}")))?;
        gate.deny();
        let conn = open_db()?;
        return list_cases(&conn);
    }

    let batch = {
        let mut gate = state
            .batch_gate
            .lock()
            .map_err(|e| KavalanError::Internal(format!("batch gate lock error: {e}")))?;
        gate.consume_batch(&batch_id)?
    };

    let allow_private = allow_private_from_env();
    let conn = open_db()?;
    let actor_id = state
        .active_officer_id
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "officer-io".to_string());

    for item in batch.items {
        let Some(mut case) = get_case(&conn, &item.case_id)? else {
            continue;
        };

        if item.blocked_reason.is_some() || validate_public_url(&item.url, allow_private).is_err() {
            case.capture = Capture {
                status: CaptureStatus::AccessDenied,
                error_detail: item
                    .blocked_reason
                    .or_else(|| Some("Blocked private/loopback URL".into())),
                ..Default::default()
            };
            update_case(&conn, &case)?;
            continue;
        }

        enrich_and_capture_case(
            &conn,
            &state.sidecar,
            &state.ollama,
            &mut case,
            &item.url,
            &actor_id,
            allow_private,
            true,
        )?;
        update_case(&conn, &case)?;
    }

    list_cases(&conn)
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn enrich_and_capture_case(
    conn: &rusqlite::Connection,
    sidecar: &SidecarClient,
    ollama: &OllamaClient,
    case: &mut CaseRecord,
    target_url: &str,
    actor_id: &str,
    allow_private: bool,
    run_llm: bool,
) -> Result<()> {
    let domain = case.domain.clone();
    if !domain.is_empty() && is_valid_dns_domain(&domain) {
        if let Ok(ips) = resolve_a_sync(&domain) {
            case.domain_intel.resolved_ips = ips.clone();
            if ips.iter().any(|ip| is_private_or_loopback(ip)) {
                case.blacklist_status = BlacklistStatus::Suspected;
            }
        }
        if let Ok(aaaa) = resolve_aaaa_sync(&domain) {
            case.domain_intel.aaaa_records = aaaa;
        }
        if let Ok(ns) = resolve_ns_sync(&domain) {
            case.domain_intel.nameservers = ns;
        }
        if let Ok(mx) = resolve_mx_sync(&domain) {
            case.domain_intel.mx_records = mx;
        }
        if let Ok(cnames) = resolve_cname_sync(&domain) {
            case.domain_intel.cname_records = cnames;
        }
        if let Ok(txts) = resolve_txt_sync(&domain) {
            case.domain_intel.txt_records = txts;
        }

        let whois_res = whois_lookup(&domain).or_else(|_| rdap_lookup(&domain));
        if let Ok(w) = whois_res {
            case.domain_intel.registrar = w.registrar;
            case.domain_intel.created_at = w.created_at.clone();
            case.domain_intel.expires_at = w.expires_at;
            case.domain_intel.domain_age_days = compute_domain_age_days(w.created_at.as_deref());
            case.domain_intel.domain_status = w.domain_status;
            case.domain_intel.abuse_emails = w.abuse_emails;
            case.domain_intel.legal_contact_emails = w.legal_contact_emails;
            case.domain_intel.registration_details = w.registration_details;
            if case.domain_intel.nameservers.is_empty() {
                case.domain_intel.nameservers = w.nameservers;
            }
        }

        if let Some(first_public_ip) = case
            .domain_intel
            .resolved_ips
            .iter()
            .find(|ip| !is_private_or_loopback(ip))
        {
            if let Ok(ip_info) = rdap_ip_lookup(first_public_ip) {
                case.domain_intel.hosting_org = ip_info.hosting_org;
                case.domain_intel.asn = ip_info.asn;
            }
        }

        case.domain_intel.cdn_proxy = detect_cdn_proxy(
            &case.domain_intel.nameservers,
            &case.domain_intel.cname_records,
            case.domain_intel.hosting_org.as_deref(),
            case.domain_intel.asn.as_deref(),
        );

        if let Ok(tls) = inspect_tls(&domain) {
            case.domain_intel.ssl_issuer = tls.ssl_issuer;
            case.domain_intel.ssl_subject = tls.ssl_subject;
            case.domain_intel.ssl_valid_from = tls.ssl_valid_from;
            case.domain_intel.ssl_valid_to = tls.ssl_valid_to;
            case.domain_intel.ssl_san = tls.ssl_san;
        }

        let snap = DomainSnapshot {
            domain: domain.clone(),
            resolved_ips: case.domain_intel.resolved_ips.clone(),
            nameservers: case.domain_intel.nameservers.clone(),
            mx_records: case.domain_intel.mx_records.clone(),
            ssl_issuer: case.domain_intel.ssl_issuer.clone(),
            ssl_valid_to: case.domain_intel.ssl_valid_to.clone(),
            domain_age_days: case.domain_intel.domain_age_days,
            registrar: case.domain_intel.registrar.clone(),
            source: "Local Snapshot".to_string(),
            captured_at: String::new(),
        };
        let _ = insert_snapshot(conn, &snap);

        if let Ok(sources) = list_historical_sources(conn) {
            for src in sources.into_iter().filter(|s| s.enabled) {
                if let Some(ext_snap) =
                    query_authorised_historical_source(&src, &domain, allow_private)
                {
                    let _ = insert_snapshot(conn, &ext_snap);
                }
            }
        }

        if let Ok(snaps) = list_snapshots_for_domain(conn, &domain) {
            case.domain_intel.historical_snapshots = snaps
                .into_iter()
                .map(|s| HistoricalSnapshotSummary {
                    source: s.source,
                    captured_at: s.captured_at,
                    resolved_ips: s.resolved_ips,
                    registrar: s.registrar,
                })
                .collect();
        }
    }

    if sidecar.is_available() {
        match sidecar.capture_url_raw(target_url) {
            Ok(raw_rec) => {
                if !raw_rec.final_url.is_empty() {
                    case.final_url = raw_rec.final_url.clone();
                }
                let (mut capture, payment_intel, _text_excerpt) =
                    raw_rec.into_capture_and_payment();
                let mut sources = vec![if capture.intelligence_source.is_empty() {
                    "Playwright Passive Capture (sidecar/capture.py)".to_string()
                } else {
                    capture.intelligence_source.clone()
                }];
                if !case.domain_intel.resolved_ips.is_empty() {
                    sources.push("Local DNS Resolver".into());
                }
                if case.domain_intel.registrar.is_some() {
                    sources.push("WHOIS/RDAP".into());
                }
                if case.domain_intel.ssl_issuer.is_some() {
                    sources.push("TLS Probe".into());
                }
                if !case.domain_intel.historical_snapshots.is_empty() {
                    sources.push("Local/Authorised Snapshots".into());
                }
                capture.intelligence_source = sources.join("; ");
                merge_passive_contacts(case, &capture.page_signals.contacts);
                for upi in &payment_intel.upi_ids {
                    if !case.indicators.upi_ids.contains(upi) {
                        case.indicators.upi_ids.push(upi.clone());
                    }
                }
                for fh in &capture.file_hashes {
                    let _ = record_evidence_file(
                        conn,
                        &case.id,
                        &fh.file_kind,
                        &fh.file_path,
                        &fh.sha256,
                        fh.size_bytes,
                        actor_id,
                    );
                }
                let cap_audit = serde_json::json!({
                    "actor": actor_id,
                    "status": format!("{:?}", capture.status),
                    "final_url": case.final_url,
                    "screenshot_sha256": capture.screenshot_sha256,
                    "qr_image_sha256": capture.qr_image_sha256,
                    "file_count": capture.file_hashes.len(),
                    "intelligence_source": capture.intelligence_source,
                });
                let _ = audit_log(
                    conn,
                    Some(&case.id),
                    "capture_evidence",
                    &cap_audit.to_string(),
                );
                case.capture = capture;
                case.payment_intel = payment_intel;
            }
            Err(e) => {
                case.capture = Capture {
                    status: CaptureStatus::PageUnavailable,
                    error_detail: Some(e.to_string()),
                    ..Default::default()
                };
            }
        }
    } else {
        case.capture = Capture {
            status: CaptureStatus::PageUnavailable,
            error_detail: Some("Local capture sidecar (127.0.0.1:8765) is not running".into()),
            ..Default::default()
        };
    }

    apply_blacklist_and_correlation(conn, case);
    let prior_upis: Vec<String> = list_cases(conn)?
        .into_iter()
        .filter(|o| o.id != case.id && o.domain.eq_ignore_ascii_case(&case.domain))
        .flat_map(|o| o.payment_intel.upi_ids)
        .collect();
    let weights = get_weights(conn)?;
    let (scored_pay, scored_risk) = evaluate_case_risk(case, &prior_upis, &weights);
    case.payment_intel = scored_pay;
    case.website_risk = scored_risk;
    if run_llm {
        let cls = classify_case_with_local_llm(ollama, conn, case);
        apply_classification_to_case(case, cls);
    }
    Ok(())
}

fn query_authorised_historical_source(
    src: &AuthorisedHistoricalSource,
    domain: &str,
    allow_private: bool,
) -> Option<DomainSnapshot> {
    let url = src.endpoint_template.replace("{domain}", domain);
    validate_public_url(&url, allow_private).ok()?;
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .ok()?;
    let mut req = client.get(&url);
    if let (Some(h), Some(v)) = (&src.api_key_header, &src.api_key_value) {
        if !h.trim().is_empty() && !v.trim().is_empty() {
            req = req.header(h.trim(), v.trim());
        }
    }
    let val: serde_json::Value = req.send().ok()?.json().ok()?;
    let ips: Vec<String> = val
        .get("resolved_ips")
        .or_else(|| val.get("ips"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();

    Some(DomainSnapshot {
        domain: domain.to_string(),
        resolved_ips: ips,
        nameservers: Vec::new(),
        mx_records: Vec::new(),
        ssl_issuer: None,
        ssl_valid_to: None,
        domain_age_days: None,
        registrar: val
            .get("registrar")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        source: format!("Authorised: {}", src.name),
        captured_at: String::new(),
    })
}

#[tauri::command(rename_all = "snake_case")]
pub fn list_historical_sources_cmd() -> Result<Vec<AuthorisedHistoricalSource>> {
    let conn = open_db()?;
    list_historical_sources(&conn)
}

#[tauri::command(rename_all = "snake_case")]
pub fn save_historical_source_cmd(
    name: String,
    endpoint_template: String,
    api_key_header: Option<String>,
    api_key_value: Option<String>,
    enabled: bool,
) -> Result<AuthorisedHistoricalSource> {
    if !endpoint_template.contains("{domain}") {
        return Err(KavalanError::InvalidInput(
            "Endpoint template must include {domain} placeholder".into(),
        ));
    }
    let preview = endpoint_template.replace("{domain}", "example.test");
    validate_public_url(&preview, allow_private_from_env())?;
    let conn = open_db()?;
    save_historical_source(
        &conn,
        name.trim(),
        endpoint_template.trim(),
        api_key_header.as_deref(),
        api_key_value.as_deref(),
        enabled,
    )
}

#[tauri::command(rename_all = "snake_case")]
pub fn toggle_historical_source_cmd(id: String, enabled: bool) -> Result<()> {
    let conn = open_db()?;
    toggle_historical_source(&conn, &id, enabled)
}

#[tauri::command(rename_all = "snake_case")]
pub fn delete_historical_source_cmd(id: String) -> Result<()> {
    let conn = open_db()?;
    delete_historical_source(&conn, &id)
}

#[tauri::command(rename_all = "snake_case")]
pub fn list_threat_feeds_cmd() -> Result<Vec<ConfiguredThreatFeed>> {
    let conn = open_db()?;
    list_threat_feeds(&conn)
}

#[tauri::command(rename_all = "snake_case")]
pub fn add_and_load_threat_feed_cmd(
    name: String,
    local_file_path: String,
    reliability: String,
) -> Result<ConfiguredThreatFeed> {
    let conn = open_db()?;
    load_local_threat_feed(&conn, &name, &local_file_path, &reliability)
}

#[tauri::command(rename_all = "snake_case")]
pub fn toggle_threat_feed_cmd(id: String, enabled: bool) -> Result<()> {
    let conn = open_db()?;
    toggle_threat_feed(&conn, &id, enabled)
}

#[tauri::command(rename_all = "snake_case")]
pub fn delete_threat_feed_cmd(id: String) -> Result<()> {
    let conn = open_db()?;
    delete_threat_feed(&conn, &id)
}

#[tauri::command(rename_all = "snake_case")]
pub fn recheck_case_blacklist_cmd(case_id: String) -> Result<CaseRecord> {
    let conn = open_db()?;
    let Some(mut case) = get_case(&conn, &case_id)? else {
        return Err(KavalanError::NotFound(format!("case {case_id} not found")));
    };
    apply_blacklist_and_correlation(&conn, &mut case);
    update_case(&conn, &case)?;
    Ok(case)
}

#[tauri::command(rename_all = "snake_case")]
pub fn classify_case_cmd(case_id: String, state: State<'_, AppState>) -> Result<CaseRecord> {
    let conn = open_db()?;
    let Some(mut case) = get_case(&conn, &case_id)? else {
        return Err(KavalanError::NotFound(format!("case {case_id} not found")));
    };
    let cls = classify_case_with_local_llm(&state.ollama, &conn, &case);
    apply_classification_to_case(&mut case, cls);
    update_case(&conn, &case)?;
    Ok(case)
}

fn merge_passive_contacts(
    case: &mut CaseRecord,
    contacts: &crate::contracts::case_record::PageContacts,
) {
    for email in &contacts.emails {
        if !case.indicators.emails.contains(email) {
            case.indicators.emails.push(email.clone());
        }
    }
    for phone in &contacts.phones {
        if !case.indicators.phones.contains(phone) {
            case.indicators.phones.push(phone.clone());
        }
    }
    for tg in &contacts.telegram {
        if !case.indicators.telegram.contains(tg) {
            case.indicators.telegram.push(tg.clone());
        }
    }
    for wa in &contacts.whatsapp {
        if !case.indicators.whatsapp.contains(wa) {
            case.indicators.whatsapp.push(wa.clone());
        }
    }
}

#[tauri::command(rename_all = "snake_case")]
pub fn read_evidence_screenshot(case_id: String) -> Result<Option<String>> {
    super::get_case::get_capture_screenshot(case_id)
}

#[tauri::command(rename_all = "snake_case")]
pub fn read_qr_evidence_image(case_id: String) -> Result<Option<String>> {
    let conn = open_db()?;
    let Some(case) = get_case(&conn, &case_id)? else {
        return Err(KavalanError::NotFound(format!("case {case_id} not found")));
    };
    let Some(path_str) = case.payment_intel.qr_image_path else {
        return Ok(None);
    };
    let path = std::path::Path::new(&path_str);
    if !path.is_file() {
        return Ok(None);
    }
    let bytes = std::fs::read(path)?;
    if let Some(expected_hash) = case.capture.qr_image_sha256 {
        let actual = format!("{:x}", sha2::Sha256::digest(&bytes));
        if actual != expected_hash {
            return Err(KavalanError::EvidenceTampered(
                "QR evidence image SHA-256 mismatch on disk".into(),
            ));
        }
    }
    Ok(Some(format!(
        "data:image/png;base64,{}",
        encode_base64(&bytes)
    )))
}

#[tauri::command(rename_all = "snake_case")]
pub fn list_evidence_files_cmd(case_id: String) -> Result<Vec<EvidenceFileRow>> {
    let conn = open_db()?;
    list_evidence_files(&conn, &case_id)
}

#[tauri::command(rename_all = "snake_case")]
pub fn verify_evidence_integrity_cmd(
    case_id: String,
    state: State<'_, AppState>,
) -> Result<EvidenceIntegrityResult> {
    let conn = open_db()?;
    let actor = state
        .active_officer_id
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "officer-io".to_string());
    let _ = sha256_file;
    verify_case_evidence_files(&conn, &case_id, &actor)
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    #[test]
    fn partial_import_can_be_listed_without_duplicate_or_network() {
        let mut db = Connection::open_in_memory().unwrap();
        crate::db::schema::init(&db).unwrap();
        for _ in 0..2 {
            let mut rows = parse_ncrp_bytes(
                "fixture.csv",
                b"complaint_id,suspect_url\nsynthetic,https://shop.test",
            )
            .unwrap();
            persist_import(&mut db, &mut rows[0]).unwrap();
        }
        let rows = super::super::list_cases::current_cases(&db).unwrap();
        assert_eq!(rows.len(), 1);
        assert!(rows[0].incomplete_capture());
        assert!(rows[0].assessment_level().starts_with("Partial"));
    }

    #[test]
    fn schema_init_succeeds_with_fixed_datetime_default() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::schema::init(&conn).unwrap();
    }

    #[test]
    fn batch_gate_stages_flags_private_and_pii_and_allows_once() {
        let mut gate = BatchGateState::default();
        let mut c1 = CaseRecord::default();
        c1.id = "c1".into();
        c1.complaint_id = "TN-1".into();
        c1.raw_url = "https://suspect.test/pay?email=victim@example.test".into();
        c1.domain = "suspect.test".into();

        let mut c2 = CaseRecord::default();
        c2.id = "c2".into();
        c2.complaint_id = "TN-2".into();
        c2.raw_url = "http://127.0.0.1:8080/internal".into();
        c2.domain = "127.0.0.1".into();

        let batch = gate.stage_batch(&[c1, c2], false);
        assert_eq!(batch.items.len(), 2);
        assert!(batch.items[0].pii_warning.is_some());
        assert!(batch.items[0].blocked_reason.is_none());
        assert!(batch.items[1].blocked_reason.is_some());

        let consumed = gate.consume_batch(&batch.batch_id).unwrap();
        assert_eq!(consumed.batch_id, batch.batch_id);
        assert!(gate.consume_batch(&batch.batch_id).is_err());
    }
}
