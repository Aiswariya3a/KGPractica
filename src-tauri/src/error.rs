//! Typed, serializable errors returned by every Tauri command.
//!
//! Messages are actionable and must never contain tokens, credentials, or full local
//! paths (AGENTS.md: Rust errors must not leak secrets or sensitive paths).

use kgpractica_git::GitError;
use kgpractica_store::StoreError;
use serde::Serialize;
use ts_rs::TS;

/// Stable, machine-readable error category. The UI chooses its error state from this.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ErrorCode {
    InvalidArgument,
    Internal,
    GitMissing,
    GitTooOld,
    RepositoryNotFound,
    RefNotFound,
    Network,
    Timeout,
    AlreadyInstalled,
    NotFound,
    StorageUnavailable,
    ContentInvalid,
    /// The content needs a feature this version of the app does not provide yet.
    Unsupported,
    /// A download failed its signature or hash check and was discarded.
    VerificationFailed,
    /// GitHub is not connected, or the sign-in is no longer valid.
    NotConnected,
}

/// Every code, for the frontend parity test.
pub const ALL_ERROR_CODES: &[ErrorCode] = &[
    ErrorCode::InvalidArgument,
    ErrorCode::Internal,
    ErrorCode::GitMissing,
    ErrorCode::GitTooOld,
    ErrorCode::RepositoryNotFound,
    ErrorCode::RefNotFound,
    ErrorCode::Network,
    ErrorCode::Timeout,
    ErrorCode::AlreadyInstalled,
    ErrorCode::NotFound,
    ErrorCode::StorageUnavailable,
    ErrorCode::ContentInvalid,
    ErrorCode::Unsupported,
    ErrorCode::VerificationFailed,
    ErrorCode::NotConnected,
];

/// The error shape the webview receives.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS, thiserror::Error)]
#[error("{code:?}: {message}")]
#[ts(export)]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
}

impl AppError {
    /// Creates the error and records problems in the redacted local log (not the learner's own
    /// input mistakes).
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        let error = Self {
            code,
            message: message.into(),
        };
        let area = serde_json::to_value(code)
            .ok()
            .and_then(|v| v.as_str().map(str::to_owned))
            .unwrap_or_default();
        match code {
            ErrorCode::InvalidArgument | ErrorCode::NotFound | ErrorCode::AlreadyInstalled => {}
            ErrorCode::Internal | ErrorCode::StorageUnavailable | ErrorCode::VerificationFailed => {
                crate::logging::error(&area, &error.message)
            }
            _ => crate::logging::warn(&area, &error.message),
        }
        error
    }
}

impl From<GitError> for AppError {
    fn from(e: GitError) -> Self {
        let code = match e {
            GitError::NotInstalled => ErrorCode::GitMissing,
            GitError::Timeout { .. } => ErrorCode::Timeout,
            GitError::RepositoryNotFound => ErrorCode::RepositoryNotFound,
            GitError::RefNotFound(_) => ErrorCode::RefNotFound,
            GitError::Network => ErrorCode::Network,
            GitError::Rejected => ErrorCode::Network,
            GitError::Failed { .. } | GitError::Io(_) | GitError::NothingToCommit => {
                ErrorCode::Internal
            }
        };
        Self::new(code, e.to_string())
    }
}

impl From<StoreError> for AppError {
    fn from(e: StoreError) -> Self {
        let code = match e {
            StoreError::Invalid(_) | StoreError::Scoring(_) => ErrorCode::InvalidArgument,
            StoreError::NotFound(_) => ErrorCode::NotFound,
            StoreError::DatabaseTooNew { .. }
            | StoreError::MigrationAltered { .. }
            | StoreError::MigrationFailed { .. } => ErrorCode::StorageUnavailable,
            StoreError::Sqlite(_) | StoreError::Json(_) => ErrorCode::Internal,
        };
        Self::new(code, e.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_to_code_and_message() {
        let err = AppError::new(ErrorCode::InvalidArgument, "bad input");
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(
            json,
            serde_json::json!({"code": "invalid_argument", "message": "bad input"})
        );
    }

    #[test]
    fn all_codes_listed() {
        // Adding a variant without listing it fails to compile here.
        for code in ALL_ERROR_CODES {
            match code {
                ErrorCode::InvalidArgument
                | ErrorCode::Internal
                | ErrorCode::GitMissing
                | ErrorCode::GitTooOld
                | ErrorCode::RepositoryNotFound
                | ErrorCode::RefNotFound
                | ErrorCode::Network
                | ErrorCode::Timeout
                | ErrorCode::AlreadyInstalled
                | ErrorCode::NotFound
                | ErrorCode::StorageUnavailable
                | ErrorCode::ContentInvalid
                | ErrorCode::Unsupported
                | ErrorCode::VerificationFailed
                | ErrorCode::NotConnected => {}
            }
        }
        assert_eq!(ALL_ERROR_CODES.len(), 15);
    }

    #[test]
    fn git_errors_map_to_codes() {
        assert_eq!(
            AppError::from(GitError::NotInstalled).code,
            ErrorCode::GitMissing
        );
        assert_eq!(AppError::from(GitError::Network).code, ErrorCode::Network);
    }
}
