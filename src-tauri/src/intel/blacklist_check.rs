#![allow(dead_code)]

use crate::db::blacklist;
use crate::error::Result;
use rusqlite::Connection;

pub enum BlacklistMatch {
    None,
    Reported,
    Blacklisted(String), // source
}

pub fn check_blacklist(conn: &Connection, domain: &str) -> Result<BlacklistMatch> {
    if blacklist::is_blacklisted(conn, domain)? {
        let status = blacklist::blacklist_status(conn, domain)?;
        if status.starts_with("Confirmed") {
            return Ok(BlacklistMatch::Blacklisted(status.split('|').nth(0).unwrap_or("").to_string()));
        }
        return Ok(BlacklistMatch::Reported);
    }
    Ok(BlacklistMatch::None)
}
