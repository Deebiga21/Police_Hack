use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::time::Duration;

pub fn whois_lookup(domain: &str) -> Result<WhoisRecord, String> {
    if !crate::intel::url_guard::is_valid_dns_domain(domain)
        || crate::intel::url_guard::is_blocked_hostname(domain)
    {
        return Err("invalid or blocked domain for WHOIS".into());
    }
    let addr = "whois.iana.org:43".parse::<std::net::SocketAddr>().map_err(|e| format!("WHOIS address parse failed: {e}"))?;
    let stream = TcpStream::connect_timeout(&addr, Duration::from_secs(10))
        .map_err(|e| format!("WHOIS connection failed: {e}"))?;
    stream.set_read_timeout(Some(Duration::from_secs(10))).ok();
    stream.set_write_timeout(Some(Duration::from_secs(10))).ok();

    let mut writer = std::io::BufWriter::new(&stream);
    writer.write_all(format!("{domain}\r\n").as_bytes()).map_err(|e| format!("WHOIS write failed: {e}"))?;
    writer.flush().map_err(|e| format!("WHOIS flush failed: {e}"))?;
    drop(writer); // release borrow before creating reader

    let reader = BufReader::new(stream);
    let mut response = String::new();
    for line in reader.lines() {
        response.push_str(&line.unwrap_or_default());
        response.push('\n');
    }

    parse_whois(&response)
}

pub struct WhoisRecord {
    pub registrar: Option<String>,
    pub created_at: Option<String>,
    pub expires_at: Option<String>,
    pub nameservers: Vec<String>,
}

fn parse_whois(response: &str) -> Result<WhoisRecord, String> {
    let mut registrar = None;
    let mut created_at = None;
    let mut expires_at = None;
    let mut nameservers = Vec::new();

    for line in response.lines() {
        let line = line.trim();
        if line.starts_with('#') || line.starts_with('%') {
            continue;
        }
        let lower = line.to_lowercase();
        if lower.starts_with("registrar:") {
            registrar = Some(line.split(':').nth(1).unwrap_or("").trim().to_string());
        } else if lower.starts_with("creation date:") || lower.starts_with("registered on:") {
            created_at = Some(line.split(':').nth(1).unwrap_or("").trim().to_string());
        } else if lower.starts_with("registry expiry date:") || lower.starts_with("expires on:") {
            expires_at = Some(line.split(':').nth(1).unwrap_or("").trim().to_string());
        } else if lower.starts_with("name server:") || lower.starts_with("nserver:") {
            if let Some(ns) = line.split(':').nth(1) {
                nameservers.push(ns.trim().to_string());
            }
        }
    }

    Ok(WhoisRecord {
        registrar,
        created_at,
        expires_at,
        nameservers,
    })
}

pub fn rdap_lookup(domain: &str) -> Result<WhoisRecord, String> {
    if !crate::intel::url_guard::is_valid_dns_domain(domain)
        || crate::intel::url_guard::is_blocked_hostname(domain)
    {
        return Err("invalid or blocked domain for RDAP".into());
    }
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("RDAP client: {e}"))?;
    let url = format!("https://rdap.org/domain/{domain}");
    let resp: serde_json::Value = client.get(&url).send()
        .map_err(|e| format!("RDAP request failed: {e}"))?
        .json()
        .map_err(|e| format!("RDAP parse failed: {e}"))?;

    let registrar = resp.get("registrar")
        .and_then(|r| r.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let events_array = resp.get("events").and_then(|e| e.as_array());
    let mut created_at = None;
    let mut expires_at = None;
    if let Some(events) = events_array {
        for event in events {
            let event_type = event.get("eventAction").and_then(|v| v.as_str()).unwrap_or("");
            let date = event.get("eventDate").and_then(|v| v.as_str()).unwrap_or("");
            if event_type == "registration" {
                created_at = Some(date.to_string());
            } else if event_type == "expiration" {
                expires_at = Some(date.to_string());
            }
        }
    }

    let nameservers_array = resp.get("nameservers").and_then(|ns| ns.as_array());
    let mut nameservers = Vec::new();
    if let Some(nss) = nameservers_array {
        for ns in nss {
            if let Some(ldh) = ns.get("ldhName").and_then(|v| v.as_str()) {
                nameservers.push(ldh.to_string());
            }
        }
    }

    Ok(WhoisRecord {
        registrar,
        created_at,
        expires_at,
        nameservers,
    })
}
