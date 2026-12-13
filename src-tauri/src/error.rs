//! Typed, serializable errors returned by every Tauri command.
//!
//! Messages are actionable and must never contain tokens, credentials, or full local
//! paths (AGENTS.md: Rust errors must not leak secrets or sensitive paths).

use serde::Serialize;
use ts_rs::TS;

/// Stable, machine-readable error category. The UI chooses its error state from this.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ErrorCode {
    InvalidArgument,
    Internal,
}

/// The error shape the webview receives.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS, thiserror::Error)]
#[error("{code:?}: {message}")]
#[ts(export)]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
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
}
