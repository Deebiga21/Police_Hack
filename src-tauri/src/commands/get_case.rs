use crate::contracts::case_record::CaseRecord;
use crate::db::cases::get_case;
use crate::db::connection::{app_data_dir, open_db};
use crate::error::{KavalanError, Result};
use std::path::{Path, PathBuf};

const MAX_SCREENSHOT_BYTES: u64 = 15 * 1024 * 1024;
const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            B64_TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            B64_TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn allowed_screenshot_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(app_dir) = app_data_dir() {
        if let Ok(c) = std::fs::canonicalize(app_dir) {
            roots.push(c);
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        for cand in [cwd.join("sidecar").join("data"), cwd.join("data")] {
            if let Ok(c) = std::fs::canonicalize(cand) {
                roots.push(c);
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(6) {
            let cand = anc.join("sidecar").join("data");
            if let Ok(c) = std::fs::canonicalize(cand) {
                roots.push(c);
            }
        }
    }
    roots
}

#[tauri::command(rename_all = "snake_case")]
pub fn get_case_detail(case_id: String) -> Result<CaseRecord> {
    let conn = open_db()?;
    match get_case(&conn, &case_id)? {
        Some(case) => Ok(case),
        None => Err(KavalanError::NotFound(format!("case {case_id} not found"))),
    }
}

#[tauri::command(rename_all = "snake_case")]
pub fn get_capture_screenshot(case_id: String) -> Result<Option<String>> {
    let conn = open_db()?;
    let Some(case_rec) = get_case(&conn, &case_id)? else {
        return Ok(None);
    };
    let Some(raw_path) = case_rec
        .capture
        .screenshot_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return Ok(None);
    };

    if raw_path.starts_with("data:image/") {
        return Ok(None);
    }

    let Ok(canon) = std::fs::canonicalize(Path::new(raw_path)) else {
        return Ok(None);
    };

    let ext = canon
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        _ => {
            return Err(KavalanError::InvalidInput(
                "unsupported screenshot image format".into(),
            ))
        }
    };

    let roots = allowed_screenshot_roots();
    if !roots.iter().any(|r| canon.starts_with(r)) {
        return Err(KavalanError::InvalidInput(
            "screenshot path outside allowed Kavalan data directories".into(),
        ));
    }

    let meta = std::fs::metadata(&canon)?;
    if meta.len() > MAX_SCREENSHOT_BYTES {
        return Err(KavalanError::InvalidInput(
            "screenshot exceeds 15 MB size limit".into(),
        ));
    }

    let bytes = std::fs::read(&canon)?;
    use sha2::{Digest, Sha256};
    let hash = format!("{:x}", Sha256::digest(&bytes));
    if !case_rec.capture.screenshot_sha256.as_deref().is_some_and(|h| hash.eq_ignore_ascii_case(h)) {
        return Err(KavalanError::EvidenceTampered("Screenshot failed SHA-256 verification".into()));
    }
    let b64 = encode_base64(&bytes);
    Ok(Some(format!("data:{mime};base64,{b64}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_encoder_matches_rfc4648_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }
}
