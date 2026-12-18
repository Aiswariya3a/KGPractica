//! Settings and diagnostics commands (Phase 10). Files are only ever written to the learner's
//! Downloads folder, under a new name, after the learner asked for them.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use ts_rs::TS;

use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::diagnostics::{self, Diagnostics, DiagnosticsEnv};
use crate::services::settings::{self, DisplaySettings};
use crate::state::AppState;

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct StorageInfo {
    /// Where KGPractica keeps courses and progress on this computer.
    pub data_folder: String,
    #[ts(type = "number")]
    pub database_bytes: u64,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct SavedFile {
    pub file_name: String,
    /// The folder it was saved in, for display.
    pub folder: String,
}

pub(super) fn downloads(app: &AppHandle) -> AppResult<PathBuf> {
    app.path()
        .download_dir()
        .ok()
        .filter(|d| d.is_dir())
        .ok_or_else(|| {
            AppError::new(
                ErrorCode::NotFound,
                "your Downloads folder could not be found",
            )
        })
}

/// A file name that does not exist yet in `dir`.
pub(super) fn new_file(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let stamp = crate::clock::now_rfc3339()
        .replace([':', '-'], "")
        .replace('T', "-");
    let stamp: String = stamp.chars().take(15).collect();
    let mut path = dir.join(format!("{stem}-{stamp}.{ext}"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{stem}-{stamp}-{n}.{ext}"));
        n += 1;
    }
    path
}

pub(super) fn saved(path: &Path) -> SavedFile {
    SavedFile {
        file_name: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        folder: path
            .parent()
            .map(|p| p.display().to_string())
            .unwrap_or_default(),
    }
}

#[tauri::command]
pub fn get_display_settings(state: State<'_, AppState>) -> AppResult<DisplaySettings> {
    settings::display(&*state.store()?)
}

#[tauri::command]
pub fn set_display_settings(
    state: State<'_, AppState>,
    settings: DisplaySettings,
) -> AppResult<DisplaySettings> {
    settings::set_display(&*state.store()?, settings)
}

#[tauri::command]
pub fn get_storage_info(state: State<'_, AppState>) -> AppResult<StorageInfo> {
    Ok(StorageInfo {
        data_folder: state.paths.data_dir.display().to_string(),
        database_bytes: std::fs::metadata(&state.paths.database)
            .map(|m| m.len())
            .unwrap_or(0),
    })
}

/// Opens the app's data folder in the system file manager.
#[tauri::command]
pub fn open_data_folder(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    app.opener()
        .open_path(state.paths.data_dir.display().to_string(), None::<&str>)
        .map_err(|_| AppError::new(ErrorCode::Internal, "the folder could not be opened"))
}

/// Saves a copy of all progress (SQLite `VACUUM INTO`) to Downloads.
#[tauri::command]
pub async fn backup_progress(app: AppHandle, state: State<'_, AppState>) -> AppResult<SavedFile> {
    let state = state.inner().clone();
    let dir = downloads(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = new_file(&dir, "kgpractica-backup", "db");
        state.store()?.backup_to(&path)?;
        crate::logging::info("backup", "progress backup saved");
        let file = saved(&path);
        let _ = app.opener().reveal_item_in_dir(&path);
        Ok(file)
    })
    .await
    .map_err(|_| AppError::new(ErrorCode::Internal, "the operation was interrupted"))?
}

fn report(state: &AppState) -> Diagnostics {
    // The same saved sign-in check as `github_status`; a locked store reports not connected here,
    // because diagnostics must still be produced.
    let connected = matches!(state.github.tokens.read_saved(), Ok(Some(_)));
    diagnostics::collect(DiagnosticsEnv {
        git: &state.git,
        store: state.store_mutex(),
        paths: &state.paths,
        github_configured: connected
            || crate::services::github::GitHubConfig::from_build().is_some(),
        github_connected: connected,
    })
}

/// The diagnostics report exactly as it would be shared (redacted text).
#[tauri::command]
pub async fn get_diagnostics(state: State<'_, AppState>) -> AppResult<String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || Ok(diagnostics::export_text(&report(&state))))
        .await
        .map_err(|_| AppError::new(ErrorCode::Internal, "the operation was interrupted"))?
}

/// Saves the redacted report to Downloads after the learner confirmed.
#[tauri::command]
pub async fn save_diagnostics(app: AppHandle, state: State<'_, AppState>) -> AppResult<SavedFile> {
    let state = state.inner().clone();
    let dir = downloads(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = new_file(&dir, "kgpractica-diagnostics", "json");
        std::fs::write(&path, diagnostics::export_text(&report(&state)))
            .map_err(|_| AppError::new(ErrorCode::Internal, "the report could not be saved"))?;
        let file = saved(&path);
        let _ = app.opener().reveal_item_in_dir(&path);
        Ok(file)
    })
    .await
    .map_err(|_| AppError::new(ErrorCode::Internal, "the operation was interrupted"))?
}
