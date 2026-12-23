use crate::contracts::case_record::{BlacklistStatus, CaseRecord, IntelStatus};
use crate::db::{
    cases::{audit_log, get_case},
    connection::open_db,
};
use crate::error::{KavalanError, Result};
use crate::intel::{
    sidecar_client::SidecarClient,
    url_guard::{is_valid_dns_domain, parse_http_url, validate_public_url},
};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::atomic::Ordering, time::Duration};
use tauri::{Emitter, Manager};

fn invalid(message: &str) -> KavalanError {
    KavalanError::InvalidInput(message.into())
}
fn find(db: &Connection, id: &str) -> Result<CaseRecord> {
    get_case(db, id)?.ok_or_else(|| KavalanError::NotFound("Case not found".into()))
}
pub(super) fn append(db: &Connection, id: &str, kind: &str, data: Value) -> Result<()> {
    let payload = data.to_string();
    db.execute(
        "INSERT INTO investigation_log(case_id,kind,data) VALUES(?,?,?)",
        (id, kind, &payload),
    )?;
    audit_log(db, Some(id), kind, &payload)
}

pub(super) fn limits(db: &Connection) -> Result<[u8; 3]> {
    Ok(db
        .query_row(
            "SELECT medium,high,critical FROM risk_limits WHERE id=1",
            [],
            |r| Ok([r.get(0)?, r.get(1)?, r.get(2)?]),
        )
        .optional()?
        .unwrap_or([25, 50, 75]))
}

fn load_feed(db: &mut Connection, csv_text: &str) -> Result<usize> {
    if csv_text.len() > 5_000_000 {
        return Err(invalid("Intelligence file exceeds 5 MB"));
    }
    let mut reader = csv::ReaderBuilder::new()
        .trim(csv::Trim::All)
        .from_reader(csv_text.as_bytes());
    if !reader.headers()?.iter().eq([
        "domain",
        "source",
        "reason",
        "status",
        "confidence",
        "observed_at",
    ]) {
        return Err(invalid(
            "Expected domain,source,reason,status,confidence,observed_at",
        ));
    }
    let tx = db.transaction()?;
    let mut count = 0;
    for row in reader.records() {
        let row = row?;
        let domain = row[0].trim_end_matches('.').to_ascii_lowercase();
        let confidence = row[4]
            .parse::<u8>()
            .map_err(|_| invalid("Confidence must be 0–100"))?;
        let observed = chrono::DateTime::parse_from_rfc3339(&row[5])
            .map_err(|_| invalid("Expected RFC3339 observation timestamp"))?
            .to_utc()
            .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        if !is_valid_dns_domain(&domain)
            || row[1].is_empty()
            || row[1].len() > 120
            || row[2].len() > 1000
            || confidence > 100
            || !matches!(
                &row[3],
                "Confirmed Blacklisted" | "Reported" | "Suspected" | "Whitelisted"
            )
        {
            return Err(invalid(
                "Invalid intelligence domain, source, reason, status or confidence",
            ));
        }
        count+=tx.execute("INSERT INTO intelligence_feed VALUES(?,?,?,?,?,?) ON CONFLICT(domain,source)
         DO UPDATE SET reason=excluded.reason,status=excluded.status,confidence=excluded.confidence,observed_at=excluded.observed_at
         WHERE excluded.observed_at > intelligence_feed.observed_at",(&domain,&row[1],&row[2],&row[3],confidence,observed))?;
    }
    use sha2::{Digest, Sha256};
    audit_log(
        &tx,
        None,
        "import_intelligence",
        &json!({"updated":count,"sha256":format!("{:x}",Sha256::digest(csv_text.as_bytes()))})
            .to_string(),
    )?;
    tx.commit()?;
    Ok(count)
}

#[tauri::command(rename_all = "snake_case")]
pub fn import_intelligence(csv_text: String) -> Result<usize> {
    load_feed(&mut open_db()?, &csv_text)
}

pub(super) fn apply_feed(db: &Connection, c: &mut CaseRecord) -> Result<()> {
    if c.domain.is_empty() {
        return Ok(());
    }
    let matched:Option<(String,String)>=db.query_row(
        "SELECT source,status FROM intelligence_feed WHERE domain=? ORDER BY CASE status WHEN 'Confirmed Blacklisted' THEN 1 WHEN 'Reported' THEN 2 WHEN 'Suspected' THEN 3 ELSE 4 END, observed_at DESC LIMIT 1",
        [c.domain.to_lowercase()],|r|Ok((r.get(0)?,r.get(1)?))).optional()?;
    if let Some((source, state)) = matched {
        if c.blacklist_status == BlacklistStatus::ConfirmedBlacklisted
            && crate::db::blacklist::is_blacklisted(db, &c.domain)?
            && state != "Confirmed Blacklisted"
        {
            return Ok(());
        }
        if matches!(
            c.intel_status,
            IntelStatus::Blacklisted | IntelStatus::Whitelisted
        ) && state != "Confirmed Blacklisted"
        {
            c.intel_status = IntelStatus::PreviouslyReported;
        }
        c.blacklist_source = Some(source);
        c.blacklist_status = match state.as_str() {
            "Confirmed Blacklisted" => {
                c.intel_status = IntelStatus::Blacklisted;
                BlacklistStatus::ConfirmedBlacklisted
            }
            "Reported" => BlacklistStatus::Reported,
            "Suspected" => BlacklistStatus::Suspected,
            _ => {
                c.intel_status = IntelStatus::Whitelisted;
                BlacklistStatus::NotFound
            }
        };
    } else if c.blacklist_status == BlacklistStatus::Unknown
        && db.query_row("SELECT EXISTS(SELECT 1 FROM intelligence_feed)", [], |r| {
            r.get::<_, bool>(0)
        })?
    {
        c.blacklist_status = BlacklistStatus::NotFound;
    }
    Ok(())
}

fn entries(db: &Connection, id: &str, group: &str) -> Result<Vec<Value>> {
    let mut stmt=db.prepare("SELECT l.id,case_id,l.at,kind,data,a.id IS NOT NULL FROM investigation_log l LEFT JOIN alert_receipts a ON a.id=l.id
        WHERE (?2='alert' AND kind='alert') OR (case_id=?1 AND (kind=?2 OR (?2='decision' AND kind='flags')))
        ORDER BY l.id DESC LIMIT 50")?;
    let mut result = vec![];
    let mut rows = stmt.query((id, group))?;
    while let Some(row) = rows.next()? {
        result.push(json!({"id":row.get::<_,i64>(0)?,"case_id":row.get::<_,String>(1)?,"at":row.get::<_,String>(2)?,
        "kind":row.get::<_,String>(3)?,"data":serde_json::from_str::<Value>(&row.get::<_,String>(4)?)?,
        "acknowledged":row.get::<_,bool>(5)?}));
    }
    Ok(result)
}

fn details(db: &Connection, id: &str) -> Result<Value> {
    let c = find(db, id)?;
    let job = db
        .query_row(
            "SELECT minutes,due FROM monitor_jobs WHERE case_id=?",
            [id],
            |r| Ok(json!({"minutes":r.get::<_,i64>(0)?,"due":r.get::<_,String>(1)?})),
        )
        .optional()?;
    let mut stmt=db.prepare("SELECT domain,source,reason,status,confidence,observed_at FROM intelligence_feed WHERE domain=? ORDER BY observed_at DESC")?;
    let intel=stmt.query_map([&c.domain],|r|Ok(json!({"domain":r.get::<_,String>(0)?,"source":r.get::<_,String>(1)?,
        "reason":r.get::<_,String>(2)?,"status":r.get::<_,String>(3)?,"confidence":r.get::<_,i64>(4)?,"observed_at":r.get::<_,String>(5)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(
        json!({"job":job,"history":entries(db,id,"snapshot")?,"reviews":entries(db,id,"decision")?,
    "alerts":entries(db,id,"alert")?,"intelligence":intel,"thresholds":limits(db)?}),
    )
}

#[tauri::command(rename_all = "snake_case")]
pub fn investigation(case_id: String) -> Result<Value> {
    details(&open_db()?, &case_id)
}

fn save_flags(db: &mut Connection, id: &str, decisions: BTreeMap<String, String>) -> Result<()> {
    let tx = db.transaction()?;
    let c = find(&tx, id)?;
    if decisions.is_empty() {
        return Err(invalid("Review at least one flag"));
    }
    let mut flags = vec![];
    for (key, decision) in decisions {
        if !matches!(decision.as_str(), "Confirmed" | "Rejected") {
            return Err(invalid("Invalid flag decision"));
        }
        let (group, index) = key.split_once(':').ok_or_else(|| invalid("Invalid flag"))?;
        let i = index
            .parse::<usize>()
            .map_err(|_| invalid("Invalid flag index"))?;
        let label = match group {
            "website" => c.website_risk.website_red_flags.get(i).map(|f| &f.label),
            "payment" => c.payment_intel.payment_red_flags.get(i).map(|f| &f.label),
            _ => None,
        }
        .ok_or_else(|| invalid("Flag not in assessment"))?;
        flags.push(json!({"key":key,"label":label,"decision":decision}));
    }
    append(&tx, id, "flags", json!({"flags":flags}))?;
    tx.commit()?;
    Ok(())
}
#[tauri::command(rename_all = "snake_case")]
pub fn review_flags(case_id: String, decisions: BTreeMap<String, String>) -> Result<()> {
    save_flags(&mut open_db()?, &case_id, decisions)
}

fn schedule(db: &mut Connection, id: &str, minutes: u32) -> Result<()> {
    let tx = db.transaction()?;
    let c = find(&tx, id)?;
    if minutes == 0 {
        tx.execute("DELETE FROM monitor_jobs WHERE case_id=?", [id])?;
    } else {
        if !(15..=43200).contains(&minutes) {
            return Err(invalid("Choose 15 to 43200 minutes"));
        }
        parse_http_url(&c.raw_url)?;
        tx.execute(
            "INSERT OR REPLACE INTO monitor_jobs VALUES(?,?,datetime('now','+'||?2||' minutes'))",
            (id, minutes),
        )?;
    }
    audit_log(&tx, Some(id), "configure_monitor", &minutes.to_string())?;
    tx.commit()?;
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub fn configure_monitor(case_id: String, minutes: u32) -> Result<()> {
    schedule(&mut open_db()?, &case_id, minutes)
}

#[tauri::command]
pub fn acknowledge_alert(id: i64) -> Result<()> {
    let mut db = open_db()?;
    let tx = db.transaction()?;
    let case: String = tx.query_row(
        "SELECT case_id FROM investigation_log WHERE id=? AND kind='alert'",
        [id],
        |r| r.get(0),
    )?;
    if tx.execute("INSERT OR IGNORE INTO alert_receipts(id) VALUES(?)", [id])? > 0 {
        audit_log(&tx, Some(&case), "acknowledge_alert", &id.to_string())?;
    }
    tx.commit()?;
    Ok(())
}

fn canonical(mut items: Vec<String>) -> Vec<String> {
    items.sort();
    items.dedup();
    items
}
pub(super) fn snapshot(db: &Connection, c: &CaseRecord) -> Result<Vec<String>> {
    use sha2::{Digest, Sha256};
    let before:Option<String>=db.query_row("SELECT data FROM investigation_log WHERE case_id=? AND kind='snapshot' ORDER BY id DESC LIMIT 1",[&c.id],|r|r.get(0)).optional()?;
    let d = &c.domain_intel;
    let p = &c.payment_intel;
    let related = if d.resolved_ips.is_empty() {
        vec![]
    } else {
        let mut stmt=db.prepare("SELECT DISTINCT domain FROM cases,json_each(domain_intel,'$.resolved_ips') ip
          WHERE domain<>? AND domain<>'' AND ip.value IN (SELECT value FROM json_each(?)) AND cases.id NOT LIKE 'demo-case-%' ORDER BY domain")?;
        stmt.query_map((&c.domain, serde_json::to_string(&d.resolved_ips)?), |r| {
            r.get::<_, String>(0)
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?
    };
    let fields = json!({"IP":canonical(d.resolved_ips.clone()),"DNS":canonical(d.nameservers.clone()),"MX":canonical(d.mx_records.clone()),
      "Hosting":[d.hosting_org,d.asn],"Registrar":d.registrar,"SSL":[d.ssl_issuer,d.ssl_valid_to,d.certificate_sha256],
      "Content":c.capture.html_sha256.clone().or_else(||c.capture.visible_text_excerpt.as_ref().map(|s|format!("{:x}",Sha256::digest(s.as_bytes())))),
      "Gateway":[p.gateway,p.gateway_domain],"Payment IDs":canonical(p.upi_ids.clone()),"Payment methods":canonical(p.modes.clone()),
      "Related domains":related,"Blacklist":[c.blacklist_status,c.blacklist_source],"Availability":[c.capture.status,c.capture.http_status],"Destination":c.final_url});
    let mut changed = vec![];
    let mut changes = BTreeMap::new();
    if let Some(old) = before {
        let prior: Value = serde_json::from_str(&old)?;
        for (key, value) in fields
            .as_object()
            .ok_or_else(|| invalid("Invalid snapshot"))?
        {
            if let Some(previous) = prior["fields"].get(key) {
                if previous != value {
                    changed.push(key.clone());
                    changes.insert(key.clone(), json!([previous, value]));
                }
            }
        }
    }
    if let Some(delta) = changes.get("Payment IDs") {
        let both_present = |v: &Value| v.as_array().is_some_and(|ids| !ids.is_empty());
        if both_present(&delta[0]) && both_present(&delta[1]) &&
            db.query_row(r#"SELECT EXISTS(SELECT 1 FROM investigation_log WHERE case_id=? AND kind='alert'
               AND json_array_length(data,'$.changes."Payment IDs"[0]')>0 AND json_array_length(data,'$.changes."Payment IDs"[1]')>0)"#,
              [&c.id],|r|r.get::<_,bool>(0))? {
            changed.push("P15 · Repeated payment identifier changes".into());
        }
    }
    append(
        db,
        &c.id,
        "snapshot",
        json!({"fields":fields,"changed":changed,"sha256":c.capture.screenshot_sha256,
        "captured_at":c.capture.captured_at,"path":c.capture.screenshot_path}),
    )?;
    if !changed.is_empty() {
        append(
            db,
            &c.id,
            "alert",
            json!({"domain":c.domain,"changed":changed,"changes":changes}),
        )?;
    }
    Ok(changed)
}

fn due_check(app: &tauri::AppHandle) -> Result<()> {
    let state = app.state::<super::ingest::AppState>();
    let offline = || state.offline_mode.load(Ordering::SeqCst);
    if offline() {
        return Ok(());
    }
    let mut db = open_db()?;
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let id: Option<String> = tx
        .query_row(
            "SELECT case_id FROM monitor_jobs WHERE due<=CURRENT_TIMESTAMP ORDER BY due LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()?;
    let Some(id) = id else { return Ok(()) };
    let old = find(&tx, &id)?;
    tx.execute(
        "UPDATE monitor_jobs SET due=datetime('now','+'||minutes||' minutes') WHERE case_id=?",
        [&id],
    )?;
    audit_log(&tx, Some(&id), "monitor_started", "{}")?;
    tx.commit()?;
    let outcome = (|| -> Result<CaseRecord> {
        let target = validate_public_url(&old.raw_url, false)?;
        if offline() {
            return Err(invalid("Offline"));
        }
        let mut next = CaseRecord {
            id: id.clone(),
            domain: target.host,
            raw_url: old.raw_url.clone(),
            final_url: old.raw_url.clone(),
            ..Default::default()
        };
        let response = SidecarClient::new().analyze_url(&old.raw_url, false)?;
        if response.contract_capture.is_none() {
            return Err(invalid("Missing capture"));
        }
        super::ingest::apply_sidecar_analysis(&mut next, response, None);
        if crate::db::blacklist::is_blacklisted(&db, &next.domain)? {
            next.blacklist_status = BlacklistStatus::ConfirmedBlacklisted;
            next.blacklist_source = Some(
                crate::db::blacklist::blacklist_status(&db, &next.domain)?
                    .split('|')
                    .next()
                    .unwrap_or_default()
                    .into(),
            );
        }
        apply_feed(&db, &mut next)?;
        Ok(next)
    })();
    let tx = db.transaction()?;
    let changed = match outcome {
        Ok(c) => snapshot(&tx, &c)?,
        Err(_) => {
            let keys = ["Check unavailable"];
            append(
                &tx,
                &id,
                "alert",
                json!({"domain":old.domain,"changed":keys,"changes":{}}),
            )?;
            vec![keys[0].to_owned()]
        }
    };
    tx.commit()?;
    if !changed.is_empty() {
        let _ = app.emit(
            "kavalan://monitor-alert",
            json!({"case_id":id,"changed":changed}),
        );
    }
    Ok(())
}

pub fn start(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_secs(30));
            if due_check(&app).is_err() {
                log::warn!("Monitoring check failed");
            }
        }
    });
}

fn monitoring_rows(db: &Connection) -> Result<Vec<Vec<Value>>> {
    let mut stmt = db.prepare(
        "SELECT l.at,c.complaint_id,c.domain,l.kind,l.data,a.at FROM investigation_log l
      JOIN cases c ON c.id=l.case_id LEFT JOIN alert_receipts a ON l.id=a.id
      WHERE l.kind IN ('snapshot','alert') ORDER BY l.id DESC",
    )?;
    let mut rows = stmt.query([])?;
    let mut out = vec![];
    while let Some(r) = rows.next()? {
        let v: Value = serde_json::from_str(&r.get::<_, String>(4)?)?;
        let cells = [
            r.get(0)?,
            r.get(1)?,
            r.get(2)?,
            r.get(3)?,
            v["changed"].to_string(),
            v.get("changes").unwrap_or(&v["fields"]).to_string(),
            v["sha256"].as_str().unwrap_or_default().to_string(),
            r.get::<_, Option<String>>(5)?.unwrap_or_default(),
        ];
        out.push(
            cells
                .iter()
                .map(|s| Value::String(super::export_report::sanitize_spreadsheet_cell(s)))
                .collect(),
        );
    }
    Ok(out)
}

#[tauri::command]
pub async fn export_monitoring(format: String) -> Result<String> {
    tokio::task::spawn_blocking(move || {
        if !matches!(format.as_str(), "csv" | "xlsx") {
            return Err(invalid("Use csv or xlsx"));
        }
        let dir = crate::db::connection::app_data_dir()?.join("exports");
        std::fs::create_dir_all(&dir)?;
        let path = dir.join(format!("monitoring-{}.{}", uuid::Uuid::new_v4(), format));
        let headers = [
            "UTC",
            "Complaint",
            "Domain",
            "Event",
            "Changes",
            "Details",
            "SHA-256",
            "Acknowledged UTC",
        ];
        let rows = monitoring_rows(&open_db()?)?;
        if format == "xlsx" {
            return SidecarClient::new().export_xlsx(
                &path.to_string_lossy(),
                "Monitoring",
                &headers,
                &rows,
            );
        }
        let mut writer = csv::Writer::from_path(&path)?;
        writer.write_record(headers)?;
        for row in rows {
            writer.write_record(row.iter().map(|v| v.as_str().unwrap_or_default()))?;
        }
        writer.flush()?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|_| KavalanError::Internal("Report task failed".into()))?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn setup() -> (Connection, CaseRecord) {
        let db = Connection::open_in_memory().unwrap();
        crate::db::schema::init(&db).unwrap();
        let c = CaseRecord {
            id: "sample".into(),
            domain: "shop.test".into(),
            raw_url: "https://shop.test/".into(),
            ..Default::default()
        };
        crate::db::cases::insert_case(&db, &c).unwrap();
        (db, c)
    }
    #[test]
    fn monitoring_keeps_original_and_only_alerts_on_changes() {
        let (mut db, mut c) = setup();
        assert!(schedule(&mut db, &c.id, 1).is_err());
        schedule(&mut db, &c.id, 60).unwrap();
        assert_eq!(details(&db, &c.id).unwrap()["job"]["minutes"], 60);
        assert!(snapshot(&db, &c).unwrap().is_empty());
        c.payment_intel.upi_ids.push("qa@bank".into());
        c.domain_intel.resolved_ips.push("192.0.2.4".into());
        assert_eq!(snapshot(&db, &c).unwrap(), ["IP", "Payment IDs"]);
        assert!(snapshot(&db, &c).unwrap().is_empty());
        assert_eq!(entries(&db, &c.id, "alert").unwrap().len(), 1);
        assert_eq!(monitoring_rows(&db).unwrap().len(), 4);
        c.payment_intel.upi_ids = vec!["other@bank".into()];
        assert_eq!(snapshot(&db, &c).unwrap(), ["Payment IDs"]);
        c.payment_intel.upi_ids = vec!["third@bank".into()];
        assert!(
            snapshot(&db, &c)
                .unwrap()
                .iter()
                .any(|s| s.starts_with("P15"))
        );
        assert!(find(&db, &c.id).unwrap().payment_intel.upi_ids.is_empty());
        assert!(db.execute("DELETE FROM investigation_log", []).is_err());
        schedule(&mut db, &c.id, 0).unwrap();
        assert!(details(&db, &c.id).unwrap()["job"].is_null());
    }
    #[test]
    fn feed_status_is_advisory_and_import_is_atomic() {
        let (mut db, mut c) = setup();
        let csv = "domain,source,reason,status,confidence,observed_at\nshop.test,Fixture,Example,Suspected,60,2026-01-01T00:00:00Z";
        assert!(load_feed(&mut db, &format!("{csv}\nbad,x,x,x,500,x")).is_err());
        assert_eq!(load_feed(&mut db, csv).unwrap(), 1);
        apply_feed(&db, &mut c).unwrap();
        assert_eq!(c.blacklist_status, BlacklistStatus::Suspected);
        assert!(
            save_flags(
                &mut db,
                &c.id,
                BTreeMap::from([("website:5".into(), "Confirmed".into())])
            )
            .is_err()
        );
    }
}
