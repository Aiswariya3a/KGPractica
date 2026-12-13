//! Runtime pack commands (ADR-0015). Network access only on the learner's explicit request.

use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use tauri::ipc::Channel;
use ts_rs::TS;

use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::runtime_packs::{
    self, AvailablePack, HttpTransport, InstalledPack, KNOWN_PACKS, PackConfig, PackProgress,
    PackRequest,
};
use crate::state::AppState;

/// One install at a time.
static INSTALLING: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct RuntimePacks {
    /// Whether this build knows where packs are published and how they are signed.
    pub configured: bool,
    pub installed: Vec<InstalledPack>,
}

fn known(name: &str) -> AppResult<()> {
    if KNOWN_PACKS.contains(&name) {
        Ok(())
    } else {
        Err(AppError::new(
            ErrorCode::InvalidArgument,
            "unknown runtime pack",
        ))
    }
}

fn config() -> AppResult<PackConfig> {
    PackConfig::from_build().ok_or_else(|| {
        AppError::new(
            ErrorCode::Unsupported,
            "runtime pack downloads are not set up in this build of KGPractica",
        )
    })
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::new(ErrorCode::Internal, "the operation was interrupted"))?
}

/// Installed packs, offline.
#[tauri::command]
pub fn get_runtime_packs(state: State<'_, AppState>) -> RuntimePacks {
    RuntimePacks {
        configured: PackConfig::from_build().is_some(),
        installed: KNOWN_PACKS
            .iter()
            .filter_map(|name| runtime_packs::installed(&state.paths.runtimes_dir, name))
            .map(|(pack, _)| pack)
            .collect(),
    }
}

/// Reads the signed index so the learner sees the download size before agreeing.
#[tauri::command]
pub async fn check_runtime_pack(
    state: State<'_, AppState>,
    name: String,
    version: String,
) -> AppResult<AvailablePack> {
    known(&name)?;
    let state = state.inner().clone();
    blocking(move || {
        let config = config()?;
        let transport = HttpTransport::new()?;
        runtime_packs::check(
            &transport,
            &config,
            &state.paths.runtimes_dir,
            &name,
            &version,
            &kgpractica_content::loader::app_version(),
        )
    })
    .await
}

/// Downloads, verifies and installs a pack after the learner agreed.
#[tauri::command]
pub async fn install_runtime_pack(
    state: State<'_, AppState>,
    name: String,
    version: String,
    on_progress: Channel<PackProgress>,
) -> AppResult<InstalledPack> {
    known(&name)?;
    let state = state.inner().clone();
    blocking(move || {
        let _guard = INSTALLING.try_lock().map_err(|_| {
            AppError::new(
                ErrorCode::InvalidArgument,
                "a runtime pack is already being downloaded",
            )
        })?;
        let config = config()?;
        let transport = HttpTransport::new()?;
        let app_version = kgpractica_content::loader::app_version();
        runtime_packs::install(
            &transport,
            &config,
            &state.paths.runtimes_dir,
            &state.paths.staging_dir,
            PackRequest {
                name: &name,
                version: &version,
                app_version: &app_version,
            },
            &mut |p| {
                let _ = on_progress.send(p);
            },
        )
    })
    .await
}
