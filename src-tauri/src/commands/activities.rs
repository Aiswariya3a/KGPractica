//! Practice activity commands (ARCHITECTURE §6). Scoring, XP and persistence happen in Rust;
//! renderers only send the learner's raw response.

use serde_json::Value;
use tauri::State;

use crate::error::AppResult;
use crate::services::activities::{self, AttemptResult, ModuleActivities, Submission};
use crate::state::AppState;

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|_| {
        crate::error::AppError::new(
            crate::error::ErrorCode::Internal,
            "the operation was interrupted",
        )
    })?
}

#[tauri::command]
pub async fn get_module_activities(
    state: State<'_, AppState>,
    content_id: String,
    module_id: String,
) -> AppResult<ModuleActivities> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        activities::module_activities(&*state.store()?, &model, &module_id)
    })
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn submit_attempt(
    state: State<'_, AppState>,
    content_id: String,
    module_id: String,
    activity_id: String,
    response: Value,
    hints_used: u32,
    started_at: String,
) -> AppResult<AttemptResult> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        let submission = Submission {
            module_id,
            activity_id,
            response,
            hints_used,
            started_at,
        };
        activities::submit(&mut *state.store()?, &model, submission)
    })
    .await
}

#[tauri::command]
pub async fn record_self_review(
    state: State<'_, AppState>,
    content_id: String,
    module_id: String,
    activity_id: String,
    attempt_id: i64,
    met: Vec<String>,
) -> AppResult<AttemptResult> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        activities::self_review(
            &mut *state.store()?,
            &model,
            &module_id,
            &activity_id,
            attempt_id,
            &met,
        )
    })
    .await
}
