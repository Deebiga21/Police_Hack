use crate::contracts::case_record::CaseRecord;
use crate::db::connection::open_db;
use crate::db::cases::list_cases;
use crate::error::Result;
use std::fs;
use std::path::PathBuf;

#[tauri::command(rename_all = "snake_case")]
pub fn export_cases_report(format: String) -> Result<String> {
    let conn = open_db()?;
    let cases = list_cases(&conn)?;

    let exports_dir = app_exports_dir()?;
    let filename = format!("cases_report.{format}");
    let file_path = exports_dir.join(&filename);

    match format.as_str() {
        "csv" => {
            let mut writer = csv::Writer::from_path(&file_path)
                .map_err(|e| crate::error::KavalanError::Io(e.into()))?;
            for case in &cases {
                writer.serialize(CaseExportRow::from(case))?;
            }
            writer.flush()?;
        }
        "xlsx" => {
            // XLSX export: write CSV with .xlsx extension for v1.
            let mut writer = csv::Writer::from_path(&file_path)
                .map_err(|e| crate::error::KavalanError::Io(e.into()))?;
            for case in &cases {
                writer.serialize(CaseExportRow::from(case))?;
            }
            writer.flush()?;
        }
        _ => return Err(crate::error::KavalanError::InvalidInput(format!("unsupported format: {format}"))),
    }

    Ok(file_path.to_string_lossy().to_string())
}

fn app_exports_dir() -> Result<PathBuf> {
    let dir = crate::db::connection::app_data_dir()?.join("exports");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

#[derive(serde::Serialize)]
struct CaseExportRow {
    id: String,
    complaint_id: String,
    raw_url: String,
    final_url: String,
    domain: String,
    intel_status: String,
    blacklist_status: String,
    payment_risk_score: f64,
    red_flag_percentage: f64,
    risk_level: String,
    verification_status: String,
}

impl From<&CaseRecord> for CaseExportRow {
    fn from(c: &CaseRecord) -> Self {
        Self {
            id: c.id.clone(),
            complaint_id: c.complaint_id.clone(),
            raw_url: c.raw_url.clone(),
            final_url: c.final_url.clone(),
            domain: c.domain.clone(),
            intel_status: format!("{:?}", c.intel_status),
            blacklist_status: format!("{:?}", c.blacklist_status),
            payment_risk_score: c.payment_intel.payment_risk_score,
            red_flag_percentage: c.website_risk.red_flag_percentage,
            risk_level: format!("{:?}", c.website_risk.risk_level),
            verification_status: format!("{:?}", c.verification.status),
        }
    }
}
