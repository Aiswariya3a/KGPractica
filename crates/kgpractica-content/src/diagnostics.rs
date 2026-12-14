//! Structured validation results, shared by the app and the `kgpractica-validate` CLI.

use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Severity {
    Error,
    Warning,
}

/// One finding. `file` is content-root-relative; `location` is a JSON pointer or `line N`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Diagnostic {
    pub severity: Severity,
    pub code: String,
    pub file: Option<String>,
    pub location: Option<String>,
    pub message: String,
}

impl std::fmt::Display for Diagnostic {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let level = match self.severity {
            Severity::Error => "error",
            Severity::Warning => "warning",
        };
        write!(f, "{level}[{}]", self.code)?;
        match (&self.file, &self.location) {
            (Some(file), Some(loc)) => write!(f, " {file} ({loc})")?,
            (Some(file), None) => write!(f, " {file}")?,
            _ => {}
        }
        write!(f, ": {}", self.message)
    }
}

/// Stable diagnostic codes. Tests and the UI match on these, so never rename one.
pub mod codes {
    pub const ROOT_UNREADABLE: &str = "root_unreadable";
    pub const RESERVED_SUBMISSIONS: &str = "reserved_submissions_folder";
    pub const SYMLINK: &str = "symlink_not_allowed";
    pub const CASE_COLLISION: &str = "case_colliding_paths";
    pub const TOO_MANY_FILES: &str = "too_many_files";
    pub const CONTENT_TOO_LARGE: &str = "content_too_large";
    pub const FILE_TOO_LARGE: &str = "file_too_large";
    pub const FILE_MISSING: &str = "file_missing";
    pub const FILE_UNREADABLE: &str = "file_unreadable";
    pub const INVALID_PATH: &str = "invalid_path";
    pub const INVALID_JSON: &str = "invalid_json";
    pub const INVALID_UTF8: &str = "invalid_utf8";
    pub const SCHEMA: &str = "schema_violation";
    pub const UNSUPPORTED_SCHEMA_VERSION: &str = "unsupported_schema_version";
    pub const APP_TOO_OLD: &str = "app_version_too_old";
    pub const FEATURE_UNDECLARED: &str = "feature_undeclared";
    pub const FEATURE_UNSUPPORTED: &str = "feature_unsupported";
    pub const FEATURE_UNUSED: &str = "feature_unused";
    pub const ID_MISMATCH: &str = "id_mismatch";
    pub const DUPLICATE_ID: &str = "duplicate_id";
    pub const DUPLICATE_ORDER: &str = "duplicate_order";
    pub const UNKNOWN_REFERENCE: &str = "unknown_reference";
    pub const PREREQUISITE_CYCLE: &str = "prerequisite_cycle";
    pub const SKILL_NOT_TAUGHT: &str = "skill_not_taught";
    pub const PROJECT_STEPS: &str = "project_steps";
    pub const REQUIREMENTS: &str = "requirements";
    pub const INCONSISTENT_ACTIVITY: &str = "inconsistent_activity";
    pub const UNKNOWN_DIRECTIVE: &str = "unknown_directive";
    pub const INVALID_DIRECTIVE: &str = "invalid_directive";
    pub const UNCLOSED_BLOCK: &str = "unclosed_block";
    pub const MERMAID_LIMIT: &str = "mermaid_limit";
    pub const MISSING_DESCRIPTION: &str = "missing_text_description";
    pub const INVALID_ASSET: &str = "invalid_asset";
    pub const DISALLOWED_URL: &str = "disallowed_url";
    pub const RAW_HTML: &str = "raw_html_ignored";
    pub const LONG_SECTION: &str = "long_section";
    pub const COURSE_ID_DIFFERS: &str = "course_id_differs";
}

#[derive(Debug, Clone, Default, Serialize, TS)]
#[ts(export)]
pub struct ContentDiagnostics {
    pub diagnostics: Vec<Diagnostic>,
}

impl ContentDiagnostics {
    pub fn push(
        &mut self,
        severity: Severity,
        code: &str,
        file: Option<&str>,
        location: Option<String>,
        message: impl Into<String>,
    ) {
        self.diagnostics.push(Diagnostic {
            severity,
            code: code.to_owned(),
            file: file.map(str::to_owned),
            location,
            message: message.into(),
        });
    }

    pub fn error(&mut self, code: &str, file: Option<&str>, message: impl Into<String>) {
        self.push(Severity::Error, code, file, None, message);
    }

    pub fn error_at(
        &mut self,
        code: &str,
        file: &str,
        location: String,
        message: impl Into<String>,
    ) {
        self.push(Severity::Error, code, Some(file), Some(location), message);
    }

    pub fn warning(&mut self, code: &str, file: Option<&str>, message: impl Into<String>) {
        self.push(Severity::Warning, code, file, None, message);
    }

    pub fn warning_at(
        &mut self,
        code: &str,
        file: &str,
        location: String,
        message: impl Into<String>,
    ) {
        self.push(Severity::Warning, code, Some(file), Some(location), message);
    }

    pub fn has_errors(&self) -> bool {
        self.diagnostics
            .iter()
            .any(|d| d.severity == Severity::Error)
    }

    pub fn error_count(&self) -> usize {
        self.diagnostics
            .iter()
            .filter(|d| d.severity == Severity::Error)
            .count()
    }

    pub fn warning_count(&self) -> usize {
        self.diagnostics.len() - self.error_count()
    }

    /// Errors first, then by file and location, for stable output.
    pub fn sort(&mut self) {
        self.diagnostics.sort_by(|a, b| {
            (a.severity, &a.file, &a.location, &a.code).cmp(&(
                b.severity,
                &b.file,
                &b.location,
                &b.code,
            ))
        });
    }

    pub fn codes(&self) -> Vec<&str> {
        self.diagnostics.iter().map(|d| d.code.as_str()).collect()
    }
}
