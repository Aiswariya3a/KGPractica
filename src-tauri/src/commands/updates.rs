//! Content update commands (Phase 9). Every step is an explicit learner action.

use tauri::State;
use tauri::ipc::Channel;

use kgpractica_store::courses::InstalledCourse;

use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::content_update::{self, PrepareResult, UpdateCheck, UpdateEnv, UpdateStage};
use crate::services::lessons;
use crate::state::AppState;

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::new(ErrorCode::Internal, "the operation was interrupted"))?
}

fn with_env<T>(state: &AppState, f: impl FnOnce(&UpdateEnv<'_>) -> AppResult<T>) -> AppResult<T> {
    let env = UpdateEnv {
        git: &state.git,
        store: state.store_mutex()?,
        paths: &state.paths,
        pending: &state.updates,
        models: &state.models,
    };
    f(&env)
}

/// Looks for newer releases, or a moved branch (network).
#[tauri::command]
pub async fn check_content_update(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<UpdateCheck> {
    lessons::check_id(&content_id, "the course id")?;
    let state = state.inner().clone();
    blocking(move || content_update::check(&state.git, state.store_mutex()?, &content_id)).await
}

/// Downloads and validates a version, and describes what it changes. Nothing is applied.
#[tauri::command]
pub async fn prepare_content_update(
    state: State<'_, AppState>,
    content_id: String,
    ref_name: String,
    on_progress: Channel<UpdateStage>,
) -> AppResult<PrepareResult> {
    lessons::check_id(&content_id, "the course id")?;
    let state = state.inner().clone();
    blocking(move || {
        with_env(&state, |env| {
            content_update::prepare(env, &content_id, &ref_name, &|s| {
                let _ = on_progress.send(s);
            })
        })
    })
    .await
}

/// Applies the downloaded update after the learner confirmed it.
#[tauri::command]
pub async fn apply_content_update(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<InstalledCourse> {
    lessons::check_id(&content_id, "the course id")?;
    let state = state.inner().clone();
    blocking(move || with_env(&state, |env| content_update::apply(env, &content_id))).await
}

/// Discards a downloaded update.
#[tauri::command]
pub fn cancel_content_update(state: State<'_, AppState>, content_id: String) -> AppResult<()> {
    state.updates.cancel(&content_id);
    Ok(())
}

/// Goes back to the version installed before the current one.
#[tauri::command]
pub async fn rollback_content_update(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<InstalledCourse> {
    lessons::check_id(&content_id, "the course id")?;
    let state = state.inner().clone();
    blocking(move || with_env(&state, |env| content_update::rollback(env, &content_id))).await
}
