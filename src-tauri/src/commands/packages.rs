//! Course package commands (ADR-0023). Downloads happen only on the learner's request: during
//! course setup, or from the "Get the packages" button.

use std::sync::Mutex;

use tauri::State;
use tauri::ipc::Channel;

use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::course_packages::{self, PACKAGE_HOSTS, PackagesProgress, PackagesStatus};
use crate::services::lessons;
use crate::services::runtime_packs::HttpTransport;
use crate::state::AppState;

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::new(ErrorCode::Internal, "the operation was interrupted"))?
}

/// One download at a time.
static INSTALLING: Mutex<()> = Mutex::new(());

/// What the course needs and what is installed. Offline.
#[tauri::command]
pub async fn get_course_packages(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<PackagesStatus> {
    let state = state.inner().clone();
    blocking(move || {
        let root = lessons::content_root(&*state.store()?, &state.paths, &content_id)?;
        course_packages::status(&root, &state.paths.packages_dir, &content_id)
    })
    .await
}

/// Downloads and checks the course's packages from PyPI and the Pyodide CDN.
#[tauri::command]
pub async fn install_course_packages(
    state: State<'_, AppState>,
    content_id: String,
    on_progress: Channel<PackagesProgress>,
) -> AppResult<PackagesStatus> {
    let state = state.inner().clone();
    blocking(move || {
        let _guard = INSTALLING.try_lock().map_err(|_| {
            AppError::new(
                ErrorCode::InvalidArgument,
                "the course packages are already being downloaded",
            )
        })?;
        let root = lessons::content_root(&*state.store()?, &state.paths, &content_id)?;
        let transport = HttpTransport::for_hosts(PACKAGE_HOSTS, "PyPI")?;
        course_packages::install(
            &transport,
            &root,
            &state.paths.packages_dir,
            &state.paths.staging_dir,
            &content_id,
            &mut |p| {
                let _ = on_progress.send(p);
            },
        )
    })
    .await
}
