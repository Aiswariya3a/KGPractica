//! Store errors. Messages are actionable and never include file paths or learner data.

use kgpractica_domain::scoring::ScoringError;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error(
        "the progress database was created by a newer KGPractica (database version {database}, app supports {app}); update the app"
    )]
    DatabaseTooNew { database: u32, app: u32 },
    #[error(
        "database migration {version} was changed after it was applied; this build cannot open the database safely"
    )]
    MigrationAltered { version: u32 },
    #[error("database migration {version} failed: {message}")]
    MigrationFailed { version: u32, message: String },
    #[error("the response could not be scored: {0}")]
    Scoring(#[from] ScoringError),
    #[error("{0}")]
    Invalid(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("data encoding error: {0}")]
    Json(#[from] serde_json::Error),
}

pub type StoreResult<T> = Result<T, StoreError>;
