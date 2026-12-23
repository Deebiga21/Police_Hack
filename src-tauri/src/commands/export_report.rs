use super::list_cases::current_cases as list_cases;
use crate::commands::ingest::AppState;
use crate::contracts::case_record::CaseRecord;
use crate::db::cases::{audit_log, record_evidence_file, sha256_file};
use crate::db::connection::open_db;
use crate::error::{KavalanError, Result};
use std::fs;
use std::path::PathBuf;
use tauri::State;

pub const EXPECTED_OUTPUT_HEADERS: [&str; 24] = [
    "Complaint ID",
    "URL",
    "Final URL",
    "Domain",
    "Website Type",
    "Fraud Type",
    "Blacklist Status",
    "Blacklist Source",
    "Domain Age (days)",
    "Hosting / IP",
    "Payment Mode",
    "Gateway",
    "Anonymous Transfer",
    "Suspicious Payment",
    "Payment Red Flags",
    "Website Red Flags",
    "Red-Flag %",
    "Risk Level",
    "AI Confidence",
    "Evidence Available",
    "Human Verification",
    "Remarks",
    "Recommended Action",
    "Capture Timestamp",
];

#[derive(Debug, Clone, serde::Serialize)]
pub struct CaseExportRow {
    pub complaint_id: String,
    pub url: String,
    pub final_url: String,
    pub domain: String,
    pub website_type: String,
    pub fraud_type: String,
    pub blacklist_status: String,
    pub blacklist_source: String,
    pub domain_age: String,
    pub hosting_ip: String,
    pub payment_mode: String,
    pub gateway: String,
    pub anonymous_transfer: String,
    pub suspicious_payment: String,
    pub payment_red_flags: String,
    pub website_red_flags: String,
    pub red_flag_percentage: f64,
    pub risk_level: String,
    pub ai_confidence: f64,
    pub evidence_available: String,
    pub human_verification: String,
    pub remarks: String,
    pub recommended_action: String,
    pub capture_timestamp: String,
}

pub fn sanitize_spreadsheet_cell(val: &str) -> String {
    if val.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{val}")
    } else {
        val.to_string()
    }
}

impl From<&CaseRecord> for CaseExportRow {
    fn from(c: &CaseRecord) -> Self {
        let hosting = c
            .domain_intel
            .hosting_org
            .clone()
            .unwrap_or_else(|| "Not available".into());
        let ips = if c.domain_intel.resolved_ips.is_empty() {
            "Not available".to_string()
        } else {
            c.domain_intel.resolved_ips.join(", ")
        };

        let partial = c.incomplete_capture();
        let mut ev_parts = Vec::new();
        if c.capture.screenshot_path.is_some() {
            ev_parts.push("Screenshot");
        }
        if c.payment_intel.qr_image_path.is_some() {
            ev_parts.push("QR");
        }
        if !c.capture.file_hashes.is_empty() {
            ev_parts.push("Hashed Vault");
        }
        if ev_parts.is_empty() {
            ev_parts.push("Metadata Only");
        }

        Self {
            complaint_id: c.complaint_id.clone(),
            url: c.raw_url.clone(),
            final_url: if partial && c.capture.http_status.is_none() {
                "Not observed".into()
            } else {
                c.final_url.clone()
            },
            domain: c.domain.clone(),
            website_type: if partial {
                "Partial analysis".into()
            } else {
                c.website_risk.website_type.clone()
            },
            fraud_type: c
                .verification
                .verified_category
                .clone()
                .unwrap_or_else(|| c.assessment_category().to_string()),
            blacklist_status: format!("{:?}", c.blacklist_status),
            blacklist_source: c.blacklist_source.clone().unwrap_or_else(|| "None".into()),
            domain_age: c
                .domain_intel
                .domain_age_days
                .map(|d| d.to_string())
                .unwrap_or_else(|| "Not available".into()),
            hosting_ip: format!("{hosting} ({ips})"),
            payment_mode: if partial && c.payment_intel.modes.is_empty() {
                "Unknown".into()
            } else if c.payment_intel.modes.is_empty() {
                "None detected".into()
            } else {
                c.payment_intel.modes.join(", ")
            },
            gateway: c
                .payment_intel
                .gateway
                .clone()
                .or_else(|| c.payment_intel.gateway_domain.clone())
                .unwrap_or_else(|| "Not available".into()),
            anonymous_transfer: if c.payment_intel.anonymous_indicator {
                "Yes"
            } else {
                "No"
            }
            .into(),
            suspicious_payment: if c.payment_intel.suspicious_indicator {
                "Yes"
            } else {
                "No"
            }
            .into(),
            payment_red_flags: if c.payment_intel.payment_red_flags.is_empty() {
                "None".into()
            } else {
                c.payment_intel
                    .payment_red_flags
                    .iter()
                    .map(|f| f.label.clone())
                    .collect::<Vec<_>>()
                    .join("; ")
            },
            website_red_flags: if c.website_risk.website_red_flags.is_empty() {
                "None".into()
            } else {
                c.website_risk
                    .website_red_flags
                    .iter()
                    .map(|f| f.label.clone())
                    .collect::<Vec<_>>()
                    .join("; ")
            },
            red_flag_percentage: c.website_risk.red_flag_percentage,
            risk_level: c.assessment_level(),
            ai_confidence: c.website_risk.ai_confidence,
            evidence_available: format!(
                "{} (SHA256: {})",
                ev_parts.join("+"),
                c.capture
                    .screenshot_sha256
                    .as_deref()
                    .map(|s| &s[..s.len().min(12)])
                    .unwrap_or("N/A")
            ),
            human_verification: format!("{:?}", c.verification.status),
            remarks: if c.verification.reviewer_remarks.is_empty() {
                "—".into()
            } else {
                c.verification.reviewer_remarks.clone()
            },
            recommended_action: format!("{:?}", c.verification.action_recommended),
            capture_timestamp: c
                .capture
                .captured_at
                .clone()
                .unwrap_or_else(|| "Not available".into()),
        }
    }
}

impl CaseExportRow {
    pub fn to_value_row(&self) -> Vec<serde_json::Value> {
        vec![
            serde_json::json!(sanitize_spreadsheet_cell(&self.complaint_id)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.url)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.final_url)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.domain)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.website_type)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.fraud_type)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.blacklist_status)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.blacklist_source)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.domain_age)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.hosting_ip)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.payment_mode)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.gateway)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.anonymous_transfer)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.suspicious_payment)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.payment_red_flags)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.website_red_flags)),
            serde_json::json!(self.red_flag_percentage),
            serde_json::json!(sanitize_spreadsheet_cell(&self.risk_level)),
            serde_json::json!(self.ai_confidence),
            serde_json::json!(sanitize_spreadsheet_cell(&self.evidence_available)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.human_verification)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.remarks)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.recommended_action)),
            serde_json::json!(sanitize_spreadsheet_cell(&self.capture_timestamp)),
        ]
    }
}

#[tauri::command(rename_all = "snake_case")]
pub fn export_cases_report(format: String, state: State<'_, AppState>) -> Result<String> {
    let conn = open_db()?;
    let cases = list_cases(&conn)?;
    let actor = state
        .active_officer_id
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "officer-io".into());

    let exports_dir = app_exports_dir()?;
    let filename = format!("kavalan_expected_output.{format}");
    let file_path = exports_dir.join(&filename);
    let path_str = file_path.to_string_lossy().to_string();

    match format.as_str() {
        "csv" => {
            let mut writer =
                csv::Writer::from_path(&file_path).map_err(|e| KavalanError::Io(e.into()))?;
            writer.write_record(EXPECTED_OUTPUT_HEADERS)?;
            for case in &cases {
                let row = CaseExportRow::from(case);
                let vals: Vec<String> = row
                    .to_value_row()
                    .into_iter()
                    .map(|v| match v {
                        serde_json::Value::String(s) => s,
                        other => other.to_string(),
                    })
                    .collect();
                writer.write_record(&vals)?;
            }
            writer.flush()?;
        }
        "xlsx" => {
            let rows: Vec<Vec<serde_json::Value>> = cases
                .iter()
                .map(|c| CaseExportRow::from(c).to_value_row())
                .collect();
            state.sidecar.export_xlsx(
                &path_str,
                "ExpectedOutput",
                &EXPECTED_OUTPUT_HEADERS,
                &rows,
            )?;
        }
        _ => {
            return Err(KavalanError::InvalidInput(format!(
                "unsupported format: {format}"
            )));
        }
    }

    if let (Some(first), Ok(hash)) = (cases.first(), sha256_file(&path_str)) {
        let sz = fs::metadata(&file_path).map(|m| m.len()).unwrap_or(0);
        let _ = record_evidence_file(
            &conn,
            &first.id,
            &format!("export_report_{format}"),
            &path_str,
            &hash,
            sz,
            &actor,
        );
        let _ = audit_log(
            &conn,
            None,
            "export_expected_output",
            &serde_json::json!({
                "actor": actor,
                "format": format,
                "row_count": cases.len(),
                "sha256": hash,
            })
            .to_string(),
        );
    }

    Ok(path_str)
}

pub(crate) fn app_exports_dir() -> Result<PathBuf> {
    let dir = crate::db::connection::app_data_dir()?.join("exports");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_row_has_24_columns_matching_headers() {
        let mut c = CaseRecord::default();
        c.complaint_id = "TN-NCRP-2026-0001".into();
        c.domain = "phish.test".into();
        c.website_risk.fraud_type = "Benign / False Positive".into();
        let row = CaseExportRow::from(&c);
        assert!(row.fraud_type.starts_with("Undetermined"));
        assert_eq!(EXPECTED_OUTPUT_HEADERS.len(), 24);
        assert_eq!(row.to_value_row().len(), 24);
    }

    #[test]
    fn neutralizes_csv_formula_injection() {
        assert_eq!(
            sanitize_spreadsheet_cell("=CMD|' /C calc'!A0"),
            "'=CMD|' /C calc'!A0"
        );
    }
}
