//! Diagnostics (ARCHITECTURE §12): what support needs to understand a problem, and nothing
//! private. No tokens, no GitHub account name, no learner answers or code, no local paths (the
//! report passes through the log redaction before it leaves the app).

use std::sync::Mutex;

use serde::Serialize;
use ts_rs::TS;

use kgpractica_content::features::SUPPORTED_FEATURES;
use kgpractica_content::loader::{app_version, load_course};
use kgpractica_git::Git;
use kgpractica_store::Store;

use crate::commands::app::{AppInfo, app_info};
use crate::error::AppResult;
use crate::logging::LogEntry;
use crate::services::courses::{GitCheck, check_git};
use crate::state::AppPaths;

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct DatabaseDiagnostics {
    pub available: bool,
    pub schema_version: u32,
    pub problem: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct CourseDiagnostics {
    pub content_id: String,
    pub content_version: String,
    pub ref_name: String,
    /// First 12 characters of the content commit.
    pub commit: String,
    pub validation_errors: u32,
    pub validation_warnings: u32,
    pub retired_activities: u32,
    pub attempt_log_intact: bool,
    pub fork_linked: bool,
    pub last_submission_at: Option<String>,
    pub last_submission_commit: Option<String>,
    /// `queued`, `committed_local`, `pushed` or `failed`.
    pub last_sync_state: Option<String>,
    /// Kinds and dates of integrity flags (no details).
    pub integrity_flags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct Diagnostics {
    pub generated_at: String,
    pub app: AppInfo,
    pub database: DatabaseDiagnostics,
    pub courses: Vec<CourseDiagnostics>,
    pub supported_features: Vec<String>,
    pub git: GitCheck,
    pub github_configured: bool,
    pub github_connected: bool,
    pub app_updates: crate::services::app_update::UpdaterStatus,
    /// Recent warnings and errors, newest first, already redacted.
    pub recent_problems: Vec<LogEntry>,
}

fn short(sha: &str) -> String {
    sha.chars().take(12).collect()
}

fn course_diagnostics(store: &Store, paths: &AppPaths) -> AppResult<Vec<CourseDiagnostics>> {
    let mut out = Vec::new();
    for course in store.installed_courses()? {
        let id = &course.content_id;
        let outcome = load_course(
            &paths.courses_dir.join(id).join(&course.content_dir),
            &app_version(),
        );
        let last = store.latest_submission(id)?;
        out.push(CourseDiagnostics {
            content_version: course.content_version.clone(),
            ref_name: course.ref_name.clone(),
            commit: short(&course.commit_sha),
            validation_errors: outcome.diagnostics.error_count() as u32,
            validation_warnings: outcome.diagnostics.warning_count() as u32,
            retired_activities: store.retired_activities(id)?.len() as u32,
            attempt_log_intact: store.verify_attempt_log(id)?.is_ok(),
            fork_linked: store.fork(id)?.is_some(),
            last_submission_at: last.as_ref().map(|r| r.confirmed_at.clone()),
            last_submission_commit: last.as_ref().map(|r| short(&r.commit_sha)),
            last_sync_state: store
                .latest_sync(id, crate::services::submission::SUBMIT)?
                .and_then(|op| serde_json::to_value(op.state).ok())
                .and_then(|v| v.as_str().map(str::to_owned)),
            integrity_flags: store
                .integrity_flags(id)?
                .iter()
                .map(|f| format!("{} ({})", f.kind, f.detected_at))
                .collect(),
            content_id: id.clone(),
        });
    }
    Ok(out)
}

pub struct DiagnosticsEnv<'a> {
    pub git: &'a Git,
    pub store: AppResult<&'a Mutex<Store>>,
    pub paths: &'a AppPaths,
    pub github_configured: bool,
    pub github_connected: bool,
}

/// Builds the report. A missing database is reported, not an error.
pub fn collect(env: DiagnosticsEnv<'_>) -> Diagnostics {
    let configured = crate::services::app_update::UpdaterConfig::from_build().is_some();
    let mut app_updates = crate::services::app_update::UpdaterStatus {
        configured,
        ..Default::default()
    };
    let (database, courses) = match env.store {
        Ok(store) => match store.lock() {
            Ok(store) => {
                if let Ok(status) = crate::services::app_update::status(&store, configured) {
                    app_updates = status;
                }
                let courses = course_diagnostics(&store, env.paths);
                (
                    DatabaseDiagnostics {
                        available: true,
                        schema_version: store.schema_version().unwrap_or(0),
                        problem: courses.as_ref().err().map(|e| e.message.clone()),
                    },
                    courses.unwrap_or_default(),
                )
            }
            Err(_) => (
                DatabaseDiagnostics {
                    available: false,
                    schema_version: 0,
                    problem: Some("the progress store is busy or failed".into()),
                },
                Vec::new(),
            ),
        },
        Err(e) => (
            DatabaseDiagnostics {
                available: false,
                schema_version: 0,
                problem: Some(e.message),
            },
            Vec::new(),
        ),
    };
    let logger = crate::logging::global();
    Diagnostics {
        generated_at: crate::clock::now_rfc3339(),
        app: app_info(),
        database,
        courses,
        supported_features: SUPPORTED_FEATURES.iter().map(|f| (*f).to_owned()).collect(),
        git: check_git(env.git),
        github_configured: env.github_configured,
        github_connected: env.github_connected,
        app_updates,
        recent_problems: logger.map(|l| l.recent()).unwrap_or_default(),
    }
}

/// The report as shareable text: pretty JSON, redacted once more as a whole.
pub fn export_text(report: &Diagnostics) -> String {
    let json = serde_json::to_string_pretty(report).unwrap_or_default();
    match crate::logging::global() {
        Some(logger) => logger.redact_full(&json),
        None => kgpractica_git::redact::redact(&json, &[]),
    }
}
