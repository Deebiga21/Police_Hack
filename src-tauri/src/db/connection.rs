use crate::error::Result;
use rusqlite::Connection;
use std::path::Path;

/// Returns the app data directory: %APPDATA%\Kavalan\
pub fn app_data_dir() -> Result<std::path::PathBuf> {
    let appdata = std::env::var("APPDATA").unwrap_or_else(|_| std::env::temp_dir().to_string_lossy().to_string());
    let dir = Path::new(&appdata).join("Kavalan");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Opens (or creates) the SQLite database at %APPDATA%\Kavalan\kavalan.db
pub fn open_db() -> Result<Connection> {
    let dir = app_data_dir()?;
    let db_path = dir.join("kavalan.db");
    let conn = Connection::open(&db_path)?;
    conn.pragma_update(None, "journal_mode", &"WAL")?;
    conn.pragma_update(None, "foreign_keys", &"ON")?;
    crate::db::schema::init(&conn)?;
    Ok(conn)
}
