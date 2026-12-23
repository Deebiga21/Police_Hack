use crate::contracts::case_record::{
    Capture, CaseRecord, DomainIntel, Indicators, PaymentIntel, Verification, WebsiteRisk,
};
use crate::error::{KavalanError, Result};
use crate::ingest::indicators::{extract_domain, extract_indicators};
use calamine::{Reader, Xlsx};
use csv::ReaderBuilder;
use std::io::Cursor;
use std::path::Path;
use uuid::Uuid;

pub const MAX_INGEST_BYTES: u64 = 10 * 1024 * 1024; // 10 MB cap against ZIP/CSV bombs
pub const MAX_INGEST_ROWS: usize = 10_000;

const VICTIM_PII_HEADER_TOKENS: &[&str] = &[
    "victim",
    "complainant",
    "applicant",
    "petitioner",
    "aadhaar",
    "aadhar",
    "pan",
    "dob",
    "birth",
    "address",
    "pincode",
    "father",
    "mother",
];

const SUSPECT_CONTENT_HEADERS: &[&str] = &[
    "narration",
    "crime_additional_info",
    "crime_additional_information",
    "additional_info",
    "url",
    "suspect_url",
    "website",
    "suspect_phone",
    "suspect_upi_id",
    "suspect_email",
    "suspect_social_handle",
    "suspect_app_name",
];

fn is_victim_pii_header(header: &str) -> bool {
    let lower = header.trim().to_ascii_lowercase();
    VICTIM_PII_HEADER_TOKENS
        .iter()
        .any(|tok| lower.contains(tok))
}

fn normalize_header(header: &str) -> String {
    header
        .trim_start_matches('\u{feff}')
        .split_whitespace()
        .collect::<Vec<_>>()
        .join("_")
        .to_ascii_lowercase()
}

fn looks_like_header_row(cells: &[String]) -> bool {
    cells.iter().any(|c| {
        let name = normalize_header(c);
        matches!(name.as_str(), "complaint_id" | "fir_no")
            || SUSPECT_CONTENT_HEADERS.contains(&name.as_str())
    })
}

// Bound the expanded output too. Never return a silently truncated report.
fn append_sites(records: &mut Vec<CaseRecord>, mut case: CaseRecord, limit: usize) -> Result<()> {
    let urls = std::mem::take(&mut case.indicators.urls);
    if urls.len().max(1) > limit.saturating_sub(records.len()) {
        return Err(KavalanError::InvalidInput(format!(
            "More than {MAX_INGEST_ROWS} records. Split the file before import."
        )));
    }
    if urls.is_empty() {
        records.push(case);
    } else {
        for url in urls {
            let mut indicators = case.indicators.clone();
            indicators.urls.push(url);
            let mut site = case_from_indicators(indicators, &case.complaint_id);
            site.narration.clone_from(&case.narration);
            records.push(site);
        }
    }
    Ok(())
}

pub fn parse_ncrp_file(file_path: &str) -> Result<Vec<CaseRecord>> {
    if file_path.starts_with("\\\\") {
        return Err(KavalanError::InvalidInput(
            "UNC network file paths are not allowed for NCRP ingestion".into(),
        ));
    }
    let path = Path::new(file_path);
    let meta = std::fs::metadata(path)?;
    if meta.len() > MAX_INGEST_BYTES {
        return Err(KavalanError::InvalidInput(format!(
            "NCRP file exceeds 10 MB limit ({} bytes)",
            meta.len()
        )));
    }
    let bytes = std::fs::read(path)?;
    parse_ncrp_bytes(file_path, &bytes)
}

pub fn parse_ncrp_bytes(file_name: &str, bytes: &[u8]) -> Result<Vec<CaseRecord>> {
    if (bytes.len() as u64) > MAX_INGEST_BYTES {
        return Err(KavalanError::InvalidInput(format!(
            "NCRP upload exceeds 10 MB limit ({} bytes)",
            bytes.len()
        )));
    }
    let extension = Path::new(file_name)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    match extension.as_str() {
        "xlsx" => parse_xlsx_bytes(bytes),
        "csv" => parse_csv_bytes(bytes),
        _ => Err(KavalanError::InvalidInput(format!(
            "unsupported file extension: {extension}"
        ))),
    }
}

fn parse_xlsx_bytes(bytes: &[u8]) -> Result<Vec<CaseRecord>> {
    let mut workbook: Xlsx<Cursor<&[u8]>> =
        Xlsx::new(Cursor::new(bytes)).map_err(|e| KavalanError::Calamine(e.to_string()))?;
    let mut all_records = Vec::new();

    for sheet_name in workbook.sheet_names() {
        if let Ok(range) = workbook.worksheet_range(&sheet_name) {
            let remaining = MAX_INGEST_ROWS - all_records.len();
            let records = parse_sheet_range(&range, remaining)?;
            all_records.extend(records);
        }
    }

    Ok(all_records)
}

fn parse_csv_bytes(bytes: &[u8]) -> Result<Vec<CaseRecord>> {
    let mut rdr = ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .from_reader(Cursor::new(bytes));
    let mut all_records = Vec::new();
    let mut headers: Option<Vec<String>> = None;

    for result in rdr.records() {
        let record = result?;
        let row: Vec<String> = record.iter().map(|s| s.trim().to_string()).collect();
        if row.is_empty() || row.iter().all(|s| s.is_empty()) {
            continue;
        }
        if headers.is_none() && looks_like_header_row(&row) {
            headers = Some(row.iter().map(|h| normalize_header(h)).collect());
            continue;
        }
        let maybe_case = match &headers {
            Some(hdrs) => row_to_case_with_headers(hdrs, &row),
            None => row_to_case_headerless(&row),
        };
        if let Some(case_rec) = maybe_case {
            append_sites(&mut all_records, case_rec, MAX_INGEST_ROWS)?;
        }
    }

    Ok(all_records)
}

/// Parse rows from a calamine Range with a row limit.
pub fn parse_sheet_range(
    range: &calamine::Range<calamine::DataType>,
    max_rows: usize,
) -> Result<Vec<CaseRecord>> {
    let mut records = Vec::new();
    let mut header_map: Option<Vec<String>> = None;

    for row in range.rows() {
        let cells: Vec<String> = row.iter().map(data_type_to_string).collect();
        if cells.iter().all(|s| s.trim().is_empty()) {
            continue;
        }

        if header_map.is_none() {
            header_map = Some(cells.iter().map(|h| normalize_header(h)).collect());
            continue;
        }

        let headers = header_map.as_ref().unwrap();
        if let Some(case_rec) = row_to_case_with_headers(headers, &cells) {
            append_sites(&mut records, case_rec, max_rows)?;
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

/// Headerless CSV fallback: extract only complaint_id (col 0) and http(s) URLs to avoid scraping victim PII.
fn row_to_case_headerless(row: &[String]) -> Option<CaseRecord> {
    let joined = row.join(" ");
    let all_ind = extract_indicators(&joined);
    if all_ind.urls.is_empty() {
        return None;
    }
    let complaint_id = row.first().map(|s| s.trim()).unwrap_or("");
    let urls_only = Indicators {
        urls: all_ind.urls,
        social_handles: Vec::new(),
        telegram: Vec::new(),
        whatsapp: Vec::new(),
        emails: Vec::new(),
        phones: Vec::new(),
        upi_ids: Vec::new(),
    };
    Some(case_from_indicators(urls_only, complaint_id))
}

fn row_to_case_with_headers(headers: &[String], cells: &[String]) -> Option<CaseRecord> {
    let get = |name: &str| -> String {
        headers
            .iter()
            .position(|h| h.trim().eq_ignore_ascii_case(name))
            .and_then(|i| cells.get(i).cloned())
            .unwrap_or_default()
    };

    let complaint_id = if !get("complaint_id").is_empty() {
        get("complaint_id")
    } else if !get("complaint id").is_empty() {
        get("complaint id")
    } else {
        [
            "fir_no",
            "acknowledgement_no",
            "acknowledgement_number",
            "acknowledgment_number",
            "complaint_number",
        ]
        .into_iter()
        .map(get)
        .find(|v| !v.is_empty())
        .unwrap_or_default()
    };

    // Collect only suspect/incident columns and explicitly drop victim PII columns (AGENTS.md §8)
    let mut safe_parts: Vec<String> = Vec::new();
    for (idx, h) in headers.iter().enumerate() {
        if is_victim_pii_header(h) {
            continue;
        }
        let lower = h.trim().to_ascii_lowercase();
        if SUSPECT_CONTENT_HEADERS.contains(&lower.as_str()) {
            if let Some(val) = cells.get(idx) {
                if !val.trim().is_empty() {
                    safe_parts.push(val.trim().to_string());
                }
            }
        }
    }

    let text = safe_parts.join(" ");
    if text.trim().is_empty() {
        return None;
    }

    let mut indicators = extract_indicators(&text);
    for token in text.split_whitespace() {
        let bare = token.trim_matches(['(', ')', '[', ']', ',', ';', '.', '!']);
        let host = bare.split('/').next().unwrap_or_default();
        if !bare.contains('@')
            && !bare.contains(':')
            && host.contains('.')
            && crate::intel::url_guard::is_valid_dns_domain(host)
            && matches!(
                host.rsplit('.')
                    .next()
                    .unwrap_or_default()
                    .to_ascii_lowercase()
                    .as_str(),
                "test"
                    | "invalid"
                    | "example"
                    | "in"
                    | "com"
                    | "net"
                    | "org"
                    | "io"
                    | "co"
                    | "info"
                    | "xyz"
                    | "shop"
                    | "site"
                    | "online"
                    | "me"
                    | "app"
                    | "top"
                    | "store"
            )
        {
            let url = format!("https://{bare}");
            if !indicators.urls.contains(&url) {
                indicators.urls.push(url);
            }
        }
    }
    let mut case = case_from_indicators(indicators, &complaint_id);
    case.narration = [
        "narration",
        "crime_additional_info",
        "crime_additional_information",
        "additional_info",
    ]
    .into_iter()
    .map(get)
    .collect::<Vec<_>>()
    .join(" ")
    .trim()
    .chars()
    .filter(|c| !c.is_control())
    .take(4000)
    .collect();
    Some(case)
}

fn case_from_indicators(indicators: Indicators, complaint_id: &str) -> CaseRecord {
    let id = Uuid::new_v4().to_string();
    let domain = indicators
        .urls
        .first()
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
        complaint_summary: None,
        capture: Capture::default(),
        domain_intel: DomainIntel::default(),
        payment_intel: PaymentIntel::default(),
        website_risk: WebsiteRisk::default(),
        related_domains: Vec::new(),
        verification: Verification::default(),
        narration: String::new(),
        schema_version: crate::contracts::case_record::CONTRACT_VERSION.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn narration_is_transient_and_bare_sites_are_recognised() {
        let rows = parse_ncrp_bytes("demo.csv", b"Acknowledgement No,Crime Additional Info,victim_email\nID1,investment scheme shop.test/Offer support@example.test,ignore@private.test").unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].complaint_id, "ID1");
        assert_eq!(rows[0].raw_url, "https://shop.test/Offer");
        let json = serde_json::to_string(&rows[0]).unwrap();
        assert!(!json.contains("investment scheme") && !json.contains("private.test"));
    }

    #[test]
    fn extracts_each_site_and_excludes_unrecognized_columns() {
        let csv = "Complaint ID,Crime Additional Information,Suspect Email,Notes\nQA,https://one.test/ https://two.test/ https://one.test/,qa@upi.invalid,https://ignored.test/\nQB,,qa@demo.test,https://ignored.test/";
        let rows = parse_ncrp_bytes("qa.csv", csv.as_bytes()).unwrap();
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0].domain, "one.test");
        assert_eq!(rows[1].domain, "two.test");
        assert_eq!(rows[1].indicators.emails, ["qa@upi.invalid"]);
        assert!(rows[2].raw_url.is_empty());
    }

    #[test]
    fn imports_more_than_one_hundred_rows() {
        let mut csv = String::from("Complaint ID,Crime Additional Information\n");
        for i in 0..120 {
            csv.push_str(&format!("C{i},https://example.test/{i}\n"));
        }
        assert_eq!(
            parse_ncrp_bytes("qa.csv", csv.as_bytes()).unwrap().len(),
            120
        );
    }

    #[test]
    fn ncrp_csv_drops_victim_pii_and_parses_headers() {
        let csv_data = concat!(
            "complaint_id,victim_name,victim_phone,victim_email,victim_aadhaar,narration,suspect_url,suspect_upi_id\n",
            "TN-NCRP-2026-77777,Ravi Kumar,9876543210,victim@gmail.com,123456789012,",
            "Fake SBI KYC page asked for OTP,https://sbi-kyc-fake.test/login,scammer@ybl\n"
        );
        let cases = parse_ncrp_bytes("export.csv", csv_data.as_bytes()).unwrap();
        assert_eq!(cases.len(), 1);
        let c = &cases[0];
        assert_eq!(c.complaint_id, "TN-NCRP-2026-77777");
        assert_eq!(c.raw_url, "https://sbi-kyc-fake.test/login");
        assert_eq!(c.domain, "sbi-kyc-fake.test");
        assert!(c.indicators.upi_ids.iter().any(|u| u == "scammer@ybl"));
        // Victim PII must NOT be scraped into indicators
        assert!(!c.indicators.phones.iter().any(|p| p.contains("9876543210")));
        assert!(
            !c.indicators
                .emails
                .iter()
                .any(|e| e.contains("victim@gmail.com"))
        );
    }
}
