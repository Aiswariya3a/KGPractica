//! Submission commands (ARCHITECTURE §9, ADR-0009). Submitting is always an explicit learner
//! action; the token never leaves Rust.

use serde::Serialize;
use tauri::State;
use tauri::ipc::Channel;
use ts_rs::TS;

use kgpractica_git::{Identity, PushAuth};
use kgpractica_store::forks::ForkRecord;
use kgpractica_store::submissions::{SubmissionRecord, SyncOperation};

use crate::commands::github::current_account;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::fork::fork_dir;
use crate::services::github::not_connected;
use crate::services::snapshot;
use crate::services::submission::{
    self, SubmissionPreview, SubmitEnv, SubmitOutcome, SubmitProgress,
};
use crate::state::AppState;

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct SubmissionStatus {
    pub fork: Option<ForkRecord>,
    pub last: Option<SubmissionRecord>,
    /// The latest submit attempt, when it did not reach GitHub.
    pub pending: Option<SyncOperation>,
}

fn linked_fork(state: &AppState, content_id: &str) -> AppResult<ForkRecord> {
    state.store()?.fork(content_id)?.ok_or_else(|| {
        AppError::new(
            ErrorCode::NotFound,
            "set up your submission repository first",
        )
    })
}

/// Offline: the last confirmed submission and any submission still waiting to reach GitHub.
#[tauri::command]
pub fn submission_status(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<SubmissionStatus> {
    let store = state.store()?;
    let pending = store
        .latest_sync(&content_id, submission::SUBMIT)?
        .filter(|op| op.state != kgpractica_store::submissions::SyncState::Pushed);
    Ok(SubmissionStatus {
        fork: store.fork(&content_id)?,
        last: store.latest_submission(&content_id)?,
        pending,
    })
}

/// Offline: exactly which files a submission would send, and where.
#[tauri::command]
pub fn submission_preview(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<SubmissionPreview> {
    let fork = linked_fork(state.inner(), &content_id)?;
    let model = state
        .models
        .get(state.store_mutex()?, &state.paths, &content_id)?;
    let extensions = snapshot::extensions_for(&model);
    submission::preview(
        &*state.store()?,
        &content_id,
        &fork,
        &extensions,
        APP_VERSION,
    )
}

/// Checks the fork, then commits and pushes `submissions/` (network).
#[tauri::command]
pub async fn submit_work(
    state: State<'_, AppState>,
    content_id: String,
    on_progress: Channel<SubmitProgress>,
) -> AppResult<SubmitOutcome> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let token = state.github.tokens.get().ok_or_else(not_connected)?;
        let account = current_account(&state)?.ok_or_else(not_connected)?;
        let fork = linked_fork(&state, &content_id)?;
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        let env = SubmitEnv {
            store: state.store_mutex()?,
            git: &state.git,
            fork_dir: fork_dir(&state.paths.courses_dir, &content_id),
            fork,
            content_id: &content_id,
            auth: Some(PushAuth::new(&token)),
            identity: Identity::github(&account.login, account.id),
            extensions: snapshot::extensions_for(&model),
            app_version: APP_VERSION,
        };
        submission::submit(&env, &mut |p| {
            let _ = on_progress.send(p);
        })
    })
    .await
    .map_err(|_| AppError::new(ErrorCode::Internal, "the submission was interrupted"))?
}
