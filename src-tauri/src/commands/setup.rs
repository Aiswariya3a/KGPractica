//! Welcome and course-setup commands (DESIGN §4). Long operations run on a blocking thread so
//! the UI stays responsive.

use tauri::State;
use tauri::ipc::Channel;

use super::check_len;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::courses::{
    self, CourseList, CoursePreview, GitCheck, InstallResult, InstallStage,
};
use crate::state::AppState;

const MAX_URL_LEN: usize = 300;

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::new(ErrorCode::Internal, "the operation was interrupted"))?
}

#[tauri::command]
pub async fn check_git(state: State<'_, AppState>) -> AppResult<GitCheck> {
    let state = state.inner().clone();
    blocking(move || Ok(courses::check_git(&state.git))).await
}

#[tauri::command]
pub async fn preview_course_source(
    state: State<'_, AppState>,
    url: String,
) -> AppResult<CoursePreview> {
    check_len(&url, "the address", MAX_URL_LEN)?;
    let state = state.inner().clone();
    blocking(move || courses::preview(&state.git, &url)).await
}

#[tauri::command]
pub async fn install_course(
    state: State<'_, AppState>,
    url: String,
    ref_name: String,
    on_progress: Channel<InstallStage>,
) -> AppResult<InstallResult> {
    check_len(&url, "the address", MAX_URL_LEN)?;
    check_len(&ref_name, "the branch or release", 200)?;
    let state = state.inner().clone();
    blocking(move || {
        let store = state.store_mutex()?;
        courses::install(&state.git, store, &state.paths, &url, &ref_name, &|stage| {
            let _ = on_progress.send(stage);
        })
    })
    .await
}

#[tauri::command]
pub fn list_courses(state: State<'_, AppState>) -> AppResult<CourseList> {
    courses::list(&*state.store()?)
}

#[tauri::command]
pub fn select_course(state: State<'_, AppState>, content_id: String) -> AppResult<CourseList> {
    check_len(&content_id, "the course id", 64)?;
    courses::select(&*state.store()?, &content_id)
}

#[tauri::command]
pub fn archive_course(state: State<'_, AppState>, content_id: String) -> AppResult<CourseList> {
    check_len(&content_id, "the course id", 64)?;
    let store = state.store()?;
    if store.installed_course(&content_id)?.is_none() {
        return Err(AppError::new(ErrorCode::NotFound, "Course not installed"));
    }
    store.set_setting(&format!("archived:{content_id}"), "1")?;
    courses::list(&store)
}
