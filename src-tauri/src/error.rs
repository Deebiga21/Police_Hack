use thiserror::Error;

#[derive(Debug, Error)]
#[allow(dead_code)]
pub enum KavalanError {
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),

    #[error("http error: {0}")]
    Http(#[from] reqwest::Error),

    #[error("serde_json error: {0}")]
    SerdeJson(#[from] serde_json::Error),

    #[error("csv error: {0}")]
    Csv(#[from] csv::Error),

    #[error("calamine error: {0}")]
    Calamine(String),

    #[error("uuid error: {0}")]
    Uuid(#[from] uuid::Error),

    #[error("hickory resolver error: {0}")]
    Resolver(String),

    #[error("ollama error: {0}")]
    Ollama(String),

    #[error("sidecar error: {0}")]
    Sidecar(String),

    #[error("not found: {0}")]
    NotFound(String),

    #[error("invalid input: {0}")]
    InvalidInput(String),

    #[error("verification required: {0}")]
    VerificationRequired(String),

    #[error("issuing authority rank insufficient: {0}")]
    IssuingAuthorityRankInsufficient(String),

    #[error("evidence tampered: {0}")]
    EvidenceTampered(String),

    #[error("contract drift: {0}")]
    ContractDrift(String),

    #[error("unauthorized: {0}")]
    Unauthorized(String),

    #[error("internal: {0}")]
    Internal(String),
}

impl serde::Serialize for KavalanError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(self.to_string().as_str())
    }
}

pub type Result<T> = std::result::Result<T, KavalanError>;
