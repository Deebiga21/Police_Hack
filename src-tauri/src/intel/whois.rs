use crate::intel::url_guard::{is_blocked_hostname, is_non_public_ip};
use chrono::{DateTime, NaiveDate, Utc};
use std::io::{BufRead, BufReader, Write};
use std::net::{IpAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

#[derive(Debug, Clone, Default)]
pub struct WhoisRecord {
    pub registrar: Option<String>,
    pub created_at: Option<String>,
    pub expires_at: Option<String>,
    pub nameservers: Vec<String>,
    pub domain_status: Vec<String>,
    pub abuse_emails: Vec<String>,
    pub legal_contact_emails: Vec<String>,
    pub registration_details: Option<String>,
    pub refer_server: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct IpAsnInfo {
    pub hosting_org: Option<String>,
    pub asn: Option<String>,
}

pub fn whois_lookup(domain: &str) -> Result<WhoisRecord, String> {
    if !crate::intel::url_guard::is_valid_dns_domain(domain)
        || is_blocked_hostname(domain)
    {
        return Err("invalid or blocked domain for WHOIS".into());
    }
    let root = whois_query_server(domain, "whois.iana.org:43", false)?;
    let parsed_root = parse_whois(&root)?;
    if let Some(refer) = parsed_root.refer_server.as_deref() {
        if !is_blocked_hostname(refer) {
            let target = if refer.contains(':') {
                refer.to_string()
            } else {
                format!("{refer}:43")
            };
            if let Ok(referred_resp) = whois_query_server(domain, &target, false) {
                if let Ok(referred_rec) = parse_whois(&referred_resp) {
                    return Ok(merge_whois(referred_rec, parsed_root));
                }
            }
        }
    }
    Ok(parsed_root)
}

pub fn whois_lookup_against(domain: &str, server_addr: &str, allow_private: bool) -> Result<WhoisRecord, String> {
    let resp = whois_query_server(domain, server_addr, allow_private)?;
    parse_whois(&resp)
}

fn whois_query_server(domain: &str, server_addr: &str, allow_private: bool) -> Result<String, String> {
    let clean_domain = domain.trim();
    if clean_domain.is_empty() || clean_domain.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("Invalid domain for WHOIS".into());
    }
    let addrs: Vec<std::net::SocketAddr> = server_addr
        .to_socket_addrs()
        .map_err(|e| format!("WHOIS address resolve failed: {e}"))?
        .collect();
    let addr = addrs
        .into_iter()
        .find(|a| allow_private || !is_non_public_ip(a.ip()))
        .ok_or_else(|| format!("Blocked or unresolvable WHOIS server '{server_addr}'"))?;

    let stream = TcpStream::connect_timeout(&addr, Duration::from_secs(10))
        .map_err(|e| format!("WHOIS connection failed: {e}"))?;
    stream.set_read_timeout(Some(Duration::from_secs(10))).ok();
    stream.set_write_timeout(Some(Duration::from_secs(10))).ok();

    let mut writer = std::io::BufWriter::new(&stream);
    writer
        .write_all(format!("{clean_domain}\r\n").as_bytes())
        .map_err(|e| format!("WHOIS write failed: {e}"))?;
    writer
        .flush()
        .map_err(|e| format!("WHOIS flush failed: {e}"))?;
    drop(writer);

    let reader = BufReader::new(stream);
    let mut response = String::new();
    for line in reader.lines() {
        response.push_str(&line.unwrap_or_default());
        response.push('\n');
    }
    Ok(response)
}

fn merge_whois(primary: WhoisRecord, fallback: WhoisRecord) -> WhoisRecord {
    WhoisRecord {
        registrar: primary.registrar.or(fallback.registrar),
        created_at: primary.created_at.or(fallback.created_at),
        expires_at: primary.expires_at.or(fallback.expires_at),
        nameservers: if primary.nameservers.is_empty() {
            fallback.nameservers
        } else {
            primary.nameservers
        },
        domain_status: if primary.domain_status.is_empty() {
            fallback.domain_status
        } else {
            primary.domain_status
        },
        abuse_emails: if primary.abuse_emails.is_empty() {
            fallback.abuse_emails
        } else {
            primary.abuse_emails
        },
        legal_contact_emails: if primary.legal_contact_emails.is_empty() {
            fallback.legal_contact_emails
        } else {
            primary.legal_contact_emails
        },
        registration_details: primary.registration_details.or(fallback.registration_details),
        refer_server: primary.refer_server.or(fallback.refer_server),
    }
}

pub fn parse_whois(response: &str) -> Result<WhoisRecord, String> {
    let mut rec = WhoisRecord::default();
    let mut details: Vec<String> = Vec::new();

    for line in response.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with('%') {
            continue;
        }
        let Some((raw_k, raw_v)) = line.split_once(':') else {
            continue;
        };
        let key = raw_k.trim().to_ascii_lowercase();
        let val = raw_v.trim();
        if val.is_empty() {
            continue;
        }

        match key.as_str() {
            "refer" | "registrar whois server" | "whois" => {
                if rec.refer_server.is_none() {
                    rec.refer_server = Some(val.to_string());
                }
            }
            "registrar" => {
                if rec.registrar.is_none() {
                    rec.registrar = Some(val.to_string());
                }
            }
            "creation date" | "registered on" | "created" => {
                if rec.created_at.is_none() {
                    rec.created_at = Some(val.to_string());
                }
            }
            "registry expiry date" | "registrar registration expiration date" | "expires on" | "expiry date" | "paid-till" => {
                if rec.expires_at.is_none() {
                    rec.expires_at = Some(val.to_string());
                }
            }
            "name server" | "nserver" => {
                let ns = val.split_whitespace().next().unwrap_or(val).to_ascii_lowercase();
                if !rec.nameservers.contains(&ns) {
                    rec.nameservers.push(ns);
                }
            }
            "domain status" | "status" => {
                let code = val.split_whitespace().next().unwrap_or(val).to_string();
                if !rec.domain_status.contains(&code) {
                    rec.domain_status.push(code);
                }
            }
            "registrar abuse contact email" | "abuse email" | "abuse-mailbox" => {
                if !rec.abuse_emails.contains(&val.to_string()) {
                    rec.abuse_emails.push(val.to_string());
                }
            }
            "registrant email" | "admin email" | "tech email" | "legal email" | "contact email" => {
                if !rec.legal_contact_emails.contains(&val.to_string()) {
                    rec.legal_contact_emails.push(val.to_string());
                }
            }
            "registrant organization" | "registrant org" | "registrant country" | "organisation" => {
                details.push(format!("{}: {}", raw_k.trim(), val));
            }
            _ => {}
        }
    }

    if !details.is_empty() {
        rec.registration_details = Some(details.join(" | "));
    }

    Ok(rec)
}

pub fn rdap_lookup(domain: &str) -> Result<WhoisRecord, String> {
    if !crate::intel::url_guard::is_valid_dns_domain(domain)
        || is_blocked_hostname(domain)
    {
        return Err("invalid or blocked domain for RDAP".into());
    }
    let url = format!("https://rdap.org/domain/{}", domain.trim());
    rdap_lookup_from_url(&url)
}

pub fn rdap_lookup_from_url(url: &str) -> Result<WhoisRecord, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("RDAP client: {e}"))?;
    let resp: serde_json::Value = client
        .get(url)
        .send()
        .map_err(|e| format!("RDAP request failed: {e}"))?
        .json()
        .map_err(|e| format!("RDAP parse failed: {e}"))?;
    parse_rdap_domain_json(&resp)
}

pub fn parse_rdap_domain_json(resp: &serde_json::Value) -> Result<WhoisRecord, String> {
    let mut rec = WhoisRecord::default();

    rec.registrar = resp
        .get("registrar")
        .and_then(|r| r.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    if let Some(statuses) = resp.get("status").and_then(|s| s.as_array()) {
        for st in statuses {
            if let Some(s) = st.as_str() {
                if !rec.domain_status.contains(&s.to_string()) {
                    rec.domain_status.push(s.to_string());
                }
            }
        }
    }

    if let Some(events) = resp.get("events").and_then(|e| e.as_array()) {
        for event in events {
            let event_type = event.get("eventAction").and_then(|v| v.as_str()).unwrap_or("");
            let date = event.get("eventDate").and_then(|v| v.as_str()).unwrap_or("");
            if event_type == "registration" && !date.is_empty() {
                rec.created_at = Some(date.to_string());
            } else if event_type == "expiration" && !date.is_empty() {
                rec.expires_at = Some(date.to_string());
            }
        }
    }

    if let Some(nss) = resp.get("nameservers").and_then(|ns| ns.as_array()) {
        for ns in nss {
            if let Some(ldh) = ns.get("ldhName").and_then(|v| v.as_str()) {
                rec.nameservers.push(ldh.to_ascii_lowercase());
            }
        }
    }

    let mut reg_org: Option<String> = None;
    if let Some(entities) = resp.get("entities").and_then(|e| e.as_array()) {
        collect_rdap_entities(entities, &mut rec, &mut reg_org);
    }
    if let Some(org) = reg_org {
        rec.registration_details = Some(format!("Registrant: {org}"));
    }

    Ok(rec)
}

fn collect_rdap_entities(
    entities: &[serde_json::Value],
    rec: &mut WhoisRecord,
    reg_org: &mut Option<String>,
) {
    for ent in entities {
        let roles: Vec<String> = ent
            .get("roles")
            .and_then(|r| r.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_ascii_lowercase()))
                    .collect()
            })
            .unwrap_or_default();

        if let Some(vcard) = ent.get("vcardArray").and_then(|v| v.as_array()) {
            if let Some(props) = vcard.get(1).and_then(|p| p.as_array()) {
                for prop in props {
                    let Some(arr) = prop.as_array() else { continue };
                    let field = arr.first().and_then(|v| v.as_str()).unwrap_or("");
                    let val = arr.get(3).and_then(|v| v.as_str()).unwrap_or("").trim();
                    if val.is_empty() {
                        continue;
                    }
                    if field == "fn" && roles.iter().any(|r| r == "registrar") && rec.registrar.is_none() {
                        rec.registrar = Some(val.to_string());
                    }
                    if (field == "fn" || field == "org")
                        && roles.iter().any(|r| r == "registrant")
                        && reg_org.is_none()
                    {
                        *reg_org = Some(val.to_string());
                    }
                    if field == "email" {
                        if roles.iter().any(|r| r == "abuse") {
                            if !rec.abuse_emails.contains(&val.to_string()) {
                                rec.abuse_emails.push(val.to_string());
                            }
                        } else if !rec.legal_contact_emails.contains(&val.to_string()) {
                            rec.legal_contact_emails.push(val.to_string());
                        }
                    }
                }
            }
        }

        if let Some(nested) = ent.get("entities").and_then(|e| e.as_array()) {
            collect_rdap_entities(nested, rec, reg_org);
        }
    }
}

pub fn rdap_ip_lookup(ip: &str) -> Result<IpAsnInfo, String> {
    let parsed: IpAddr = ip.parse().map_err(|_| "Invalid IP address".to_string())?;
    if is_non_public_ip(parsed) {
        return Err("Refusing IP RDAP lookup for private/loopback address".into());
    }
    let url = format!("https://rdap.org/ip/{ip}");
    rdap_ip_lookup_from_url(&url)
}

pub fn rdap_ip_lookup_from_url(url: &str) -> Result<IpAsnInfo, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("IP RDAP client: {e}"))?;
    let resp: serde_json::Value = client
        .get(url)
        .send()
        .map_err(|e| format!("IP RDAP request failed: {e}"))?
        .json()
        .map_err(|e| format!("IP RDAP parse failed: {e}"))?;
    Ok(parse_rdap_ip_json(&resp))
}

pub fn parse_rdap_ip_json(resp: &serde_json::Value) -> IpAsnInfo {
    let hosting_org = resp
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let asn = resp
        .get("arin_originas0_originautnums")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.as_u64().map(|n| format!("AS{n}")).or_else(|| v.as_str().map(|s| s.to_string())))
        .or_else(|| {
            resp.get("handle")
                .and_then(|v| v.as_str())
                .filter(|h| h.starts_with("AS"))
                .map(|s| s.to_string())
        });

    IpAsnInfo { hosting_org, asn }
}

pub fn compute_domain_age_days(created_at: Option<&str>) -> Option<i64> {
    let raw = created_at?.trim();
    if raw.is_empty() {
        return None;
    }
    let date = if let Ok(dt) = DateTime::parse_from_rfc3339(raw) {
        dt.date_naive()
    } else if raw.len() >= 10 {
        NaiveDate::parse_from_str(&raw[..10], "%Y-%m-%d").ok()?
    } else {
        return None;
    };
    Some((Utc::now().date_naive() - date).num_days().max(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_rdap_domain_with_status_and_abuse_emails() {
        let json = serde_json::json!({
            "status": ["clientTransferProhibited", "serverHold"],
            "events": [
                {"eventAction": "registration", "eventDate": "2026-12-01T00:00:00Z"},
                {"eventAction": "expiration", "eventDate": "2027-12-01T00:00:00Z"}
            ],
            "nameservers": [{"ldhName": "NS1.EXAMPLE.TEST"}],
            "entities": [
                {
                    "roles": ["registrar"],
                    "vcardArray": ["vcard", [["fn", {}, "text", "Demo Registrar Pvt Ltd"]]],
                    "entities": [
                        {
                            "roles": ["abuse"],
                            "vcardArray": ["vcard", [["email", {}, "text", "abuse@registrar.test"]]]
                        }
                    ]
                },
                {
                    "roles": ["administrative"],
                    "vcardArray": ["vcard", [["email", {}, "text", "legal@domain.test"]]]
                }
            ]
        });
        let rec = parse_rdap_domain_json(&json).unwrap();
        assert_eq!(rec.registrar.as_deref(), Some("Demo Registrar Pvt Ltd"));
        assert_eq!(rec.domain_status, vec!["clientTransferProhibited", "serverHold"]);
        assert_eq!(rec.abuse_emails, vec!["abuse@registrar.test"]);
        assert_eq!(rec.legal_contact_emails, vec!["legal@domain.test"]);
        assert_eq!(rec.nameservers, vec!["ns1.example.test"]);
        assert!(compute_domain_age_days(rec.created_at.as_deref()).is_some());
    }

    #[test]
    fn parses_rdap_ip_hosting_and_asn() {
        let json = serde_json::json!({
            "name": "CLOUDFLARENET",
            "arin_originas0_originautnums": [13335]
        });
        let info = parse_rdap_ip_json(&json);
        assert_eq!(info.hosting_org.as_deref(), Some("CLOUDFLARENET"));
        assert_eq!(info.asn.as_deref(), Some("AS13335"));
    }
}
