use super::list_cases::current_cases as list_cases;
use crate::contracts::case_record::CaseRecord;
use crate::db::connection::open_db;
use crate::error::{KavalanError, Result};
use crate::intel::sidecar_client::SidecarClient;
use serde_json::json;
use std::fs;
use std::path::PathBuf;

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
        if c.capture.screenshot_sha256.is_some() {
            ev_parts.push("SHA-256");
        }
        if c.payment_intel.qr_image_path.is_some() {
            ev_parts.push("QR");
        }

        let pay_flags = c
            .payment_intel
            .payment_red_flags
            .iter()
            .map(|f| f.label.as_str())
            .collect::<Vec<_>>()
            .join("; ");

        let web_flags = c
            .website_risk
            .website_red_flags
            .iter()
            .map(|f| f.label.as_str())
            .collect::<Vec<_>>()
            .join("; ");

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
                .unwrap_or_else(|| "None".into()),
            anonymous_transfer: if c.payment_intel.anonymous_indicator {
                "Yes".into()
            } else if partial {
                "Unknown".into()
            } else {
                "No".into()
            },
            suspicious_payment: if c.payment_intel.suspicious_indicator {
                "Yes".into()
            } else if partial {
                "Unknown".into()
            } else {
                "No".into()
            },
            payment_red_flags: pay_flags,
            website_red_flags: web_flags,
            red_flag_percentage: c.website_risk.red_flag_percentage,
            risk_level: c.assessment_level(),
            ai_confidence: c.website_risk.ai_confidence,
            evidence_available: if ev_parts.is_empty() {
                "None".into()
            } else {
                ev_parts.join(", ")
            },
            human_verification: format!("{:?}", c.verification.status),
            remarks: c.verification.reviewer_remarks.clone(),
            recommended_action: format!("{:?}", c.verification.action_recommended),
            capture_timestamp: c
                .capture
                .captured_at
                .clone()
                .unwrap_or_else(|| "Not available".into()),
        }
    }
}

pub fn sanitize_spreadsheet_cell(val: &str) -> String {
    if val.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{val}")
    } else {
        val.to_string()
    }
}

impl CaseExportRow {
    pub fn to_json_cells(&self) -> Vec<serde_json::Value> {
        vec![
            json!(sanitize_spreadsheet_cell(&self.complaint_id)),
            json!(sanitize_spreadsheet_cell(&self.url)),
            json!(sanitize_spreadsheet_cell(&self.final_url)),
            json!(sanitize_spreadsheet_cell(&self.domain)),
            json!(sanitize_spreadsheet_cell(&self.website_type)),
            json!(sanitize_spreadsheet_cell(&self.fraud_type)),
            json!(sanitize_spreadsheet_cell(&self.blacklist_status)),
            json!(sanitize_spreadsheet_cell(&self.blacklist_source)),
            json!(sanitize_spreadsheet_cell(&self.domain_age)),
            json!(sanitize_spreadsheet_cell(&self.hosting_ip)),
            json!(sanitize_spreadsheet_cell(&self.payment_mode)),
            json!(sanitize_spreadsheet_cell(&self.gateway)),
            json!(sanitize_spreadsheet_cell(&self.anonymous_transfer)),
            json!(sanitize_spreadsheet_cell(&self.suspicious_payment)),
            json!(sanitize_spreadsheet_cell(&self.payment_red_flags)),
            json!(sanitize_spreadsheet_cell(&self.website_red_flags)),
            json!(self.red_flag_percentage),
            json!(sanitize_spreadsheet_cell(&self.risk_level)),
            json!(self.ai_confidence),
            json!(sanitize_spreadsheet_cell(&self.evidence_available)),
            json!(sanitize_spreadsheet_cell(&self.human_verification)),
            json!(sanitize_spreadsheet_cell(&self.remarks)),
            json!(sanitize_spreadsheet_cell(&self.recommended_action)),
            json!(sanitize_spreadsheet_cell(&self.capture_timestamp)),
        ]
    }
}

#[tauri::command(rename_all = "snake_case")]
pub fn export_cases_report(format: String) -> Result<String> {
    let conn = open_db()?;
    let cases = list_cases(&conn)?;

    let exports_dir = app_exports_dir()?;
    let filename = format!("cases_report.{format}");
    let file_path = exports_dir.join(&filename);
    let rows: Vec<CaseExportRow> = cases.iter().map(CaseExportRow::from).collect();

    match format.as_str() {
        "csv" => {
            let mut writer =
                csv::Writer::from_path(&file_path).map_err(|e| KavalanError::Io(e.into()))?;
            writer.write_record(EXPECTED_OUTPUT_HEADERS)?;
            for row in &rows {
                let cells: Vec<String> = row
                    .to_json_cells()
                    .into_iter()
                    .map(|v| match v {
                        serde_json::Value::String(s) => s,
                        other => other.to_string(),
                    })
                    .collect();
                writer.write_record(&cells)?;
            }
            writer.flush()?;
        }
        "xlsx" => {
            let json_rows: Vec<Vec<serde_json::Value>> =
                rows.iter().map(CaseExportRow::to_json_cells).collect();
            let sidecar = SidecarClient::new();
            return sidecar.export_xlsx(
                &file_path.to_string_lossy(),
                "KavalanReport",
                &EXPECTED_OUTPUT_HEADERS,
                &json_rows,
            );
        }
        _ => {
            return Err(KavalanError::InvalidInput(format!(
                "unsupported format: {format}"
            )));
        }
    }

    Ok(file_path.to_string_lossy().to_string())
}

fn app_exports_dir() -> Result<PathBuf> {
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
        assert_eq!(row.to_json_cells().len(), 24);
        assert!(row.risk_level.starts_with("Partial"));
        assert_eq!(row.suspicious_payment, "Unknown");
        assert_eq!(row.final_url, "Not observed");
    }

    #[test]
    fn neutralizes_csv_formula_injection() {
        assert_eq!(
            sanitize_spreadsheet_cell("=CMD|' /C calc'!A0"),
            "'=CMD|' /C calc'!A0"
        );
        assert_eq!(sanitize_spreadsheet_cell("+1+1"), "'+1+1");
        assert_eq!(sanitize_spreadsheet_cell("@SUM(A1:A2)"), "'@SUM(A1:A2)");
        assert_eq!(sanitize_spreadsheet_cell("normal text"), "normal text");
    }
}
