use crate::contracts::case_record::{CaseRecord, Capture, DomainIntel, PaymentIntel, Verification, WebsiteRisk};
use crate::error::Result;
use crate::ingest::indicators::{extract_domain, extract_indicators};
use calamine::{Reader, Xlsx};
use csv::ReaderBuilder;
use std::path::Path;
use uuid::Uuid;

pub fn parse_ncrp_file(file_path: &str) -> Result<Vec<CaseRecord>> {
    let path = Path::new(file_path);
    let extension = path.extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    let records = match extension.as_str() {
        "xlsx" => parse_xlsx(file_path)?,
        "csv" => parse_csv(file_path)?,
        _ => return Err(crate::error::KavalanError::InvalidInput(
            format!("unsupported file extension: {extension}"),
        )),
    };

    Ok(records)
}

fn parse_xlsx(file_path: &str) -> Result<Vec<CaseRecord>> {
    let file = std::fs::File::open(file_path)
        .map_err(|e| crate::error::KavalanError::Io(e))?;
    let mut workbook: Xlsx<std::fs::File> = Xlsx::new(file)
        .map_err(|e| crate::error::KavalanError::Calamine(e.to_string()))?;
    let mut all_records = Vec::new();

    for sheet_name in workbook.sheet_names() {
        if let Ok(range) = workbook.worksheet_range(&sheet_name) {
            let records = parse_sheet_range(&range)?;
            all_records.extend(records);
        }
    }

    Ok(all_records)
}

fn parse_csv(file_path: &str) -> Result<Vec<CaseRecord>> {
    let mut rdr = ReaderBuilder::new()
        .flexible(true)
        .from_path(file_path)?;
    let mut all_records = Vec::new();

    for result in rdr.records() {
        let record = result?;
        let row: Vec<String> = record.iter().map(|s| s.to_string()).collect();
        if row.is_empty() || row.iter().all(|s| s.is_empty()) {
            continue;
        }
        if let Some(case_rec) = row_to_case(&row) {
            all_records.push(case_rec);
        }
    }

    Ok(all_records)
}

fn parse_sheet_rows(range: calamine::DataType) -> Result<Vec<CaseRecord>> {
    // calamine::Range is an iterator of rows; we need the actual range type
    // Use the Range type from calamine
    let _ = range;
    Ok(Vec::new())
}

/// Parse rows from a calamine RangeRef
pub fn parse_sheet_range(
    range: &calamine::Range<calamine::DataType>,
) -> Result<Vec<CaseRecord>> {
    let mut records = Vec::new();
    let mut header_map: Option<Vec<String>> = None;

    for row in range.rows() {
        let cells: Vec<String> = row.iter()
            .map(|cell| data_type_to_string(cell))
            .collect();

        if header_map.is_none() {
            header_map = Some(cells.clone());
            continue;
        }

        let headers = header_map.as_ref().unwrap();
        if let Some(case_rec) = row_to_case_with_headers(headers, &cells) {
            records.push(case_rec);
        }
    }

    Ok(records)
}

fn data_type_to_string(cell: &calamine::DataType) -> String {
    match cell {
        calamine::DataType::String(s) => s.clone(),
        calamine::DataType::Float(f) => f.to_string(),
        calamine::DataType::Int(i) => i.to_string(),
        calamine::DataType::Bool(b) => b.to_string(),
        calamine::DataType::Empty => String::new(),
        calamine::DataType::DateTime(f) => f.to_string(),
        calamine::DataType::Duration(f) => f.to_string(),
        calamine::DataType::Error(e) => format!("{e:?}"),
        _ => String::new(),
    }
}

fn row_to_case(row: &[String]) -> Option<CaseRecord> {
    // CSV without headers: try to map common positions
    // Position 0: complaint_id, 1: narration, 2: url, etc.
    // We'll be lenient and just extract from all text
    let text = row.join(" ");
    if text.trim().is_empty() {
        return None;
    }
    Some(case_from_text(&text, ""))
}

fn row_to_case_with_headers(headers: &[String], cells: &[String]) -> Option<CaseRecord> {
    let get = |name: &str| -> String {
        headers.iter().position(|h| h.eq_ignore_ascii_case(name))
            .and_then(|i| cells.get(i).cloned())
            .unwrap_or_default()
    };

    let complaint_id = if !get("complaint_id").is_empty() { get("complaint_id") } else if !get("complaint id").is_empty() { get("complaint id") } else { get("fir_no") };
    let narration = if !get("narration").is_empty() { get("narration") } else if !get("crime_additional_info").is_empty() { get("crime_additional_info") } else { get("additional_info") };
    let raw_url = if !get("url").is_empty() { get("url") } else if !get("suspect_url").is_empty() { get("suspect_url") } else { get("website") };

    let text = if !narration.is_empty() {
        format!("{} {}", narration, raw_url)
    } else {
        cells.join(" ")
    };

    if text.trim().is_empty() {
        return None;
    }

    Some(case_from_text(&text, &complaint_id))
}

fn case_from_text(text: &str, complaint_id: &str) -> CaseRecord {
    let id = Uuid::new_v4().to_string();
    let indicators = extract_indicators(text);
    let domain = indicators.urls.first()
        .and_then(|u| extract_domain(u))
        .unwrap_or_default();

    CaseRecord {
        id,
        complaint_id: complaint_id.to_string(),
        raw_url: indicators.urls.first().cloned().unwrap_or_default(),
        final_url: indicators.urls.first().cloned().unwrap_or_default(),
        domain,
        indicators,
        intel_status: crate::contracts::case_record::IntelStatus::New,
        blacklist_status: crate::contracts::case_record::BlacklistStatus::Unknown,
        blacklist_source: None,
        blacklist_intel: Default::default(),
        complaint_summary: Some(text.chars().take(2000).collect()),
        capture: Capture::default(),
        domain_intel: DomainIntel::default(),
        payment_intel: PaymentIntel::default(),
        website_risk: WebsiteRisk::default(),
        related_domains: Vec::new(),
        verification: Verification::default(),
        schema_version: crate::contracts::case_record::CONTRACT_VERSION.to_string(),
    }
}
