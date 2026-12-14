//! Application update commands (Phase 10.2). The webview has no updater permission: it can
//! only ask these commands to check and, after the learner's choice, install.

use std::sync::Mutex;

use tauri::ipc::Channel;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::clock;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::app_update::{
    self, AvailableUpdate, DownloadProgress, UpdaterConfig, UpdaterStatus, plain_notes,
};
use crate::state::AppState;

/// The update found by the last check, waiting for the learner's decision.
#[derive(Default)]
pub struct PendingAppUpdate(Mutex<Option<Update>>);

fn config() -> AppResult<UpdaterConfig> {
    UpdaterConfig::from_build().ok_or_else(|| {
        AppError::new(
            ErrorCode::Unsupported,
            "app updates aren't set up in this build of KGPractica",
        )
    })
}

fn updater_error(e: tauri_plugin_updater::Error) -> AppError {
    use tauri_plugin_updater::Error as E;
    match e {
        E::Minisign(_) | E::SignedVersionMismatch { .. } | E::MissingSignedVersion => {
            AppError::new(
                ErrorCode::VerificationFailed,
                "the update failed its signature check and was not installed",
            )
        }
        E::Reqwest(_) | E::Network(_) | E::Http(_) => AppError::new(
            ErrorCode::Network,
            "KGPractica couldn't reach the update server. Check your connection and try again",
        ),
        E::ReleaseNotFound | E::TargetNotFound(_) | E::TargetsNotFound(_) => AppError::new(
            ErrorCode::NotFound,
            "no update is published for this system",
        ),
        other => AppError::new(
            ErrorCode::Internal,
            format!("the update could not be completed: {other}"),
        ),
    }
}

#[tauri::command]
pub fn get_app_update_status(state: State<'_, AppState>) -> AppResult<UpdaterStatus> {
    app_update::status(&*state.store()?, UpdaterConfig::from_build().is_some())
}

#[tauri::command]
pub fn set_app_update_auto_check(state: State<'_, AppState>, on: bool) -> AppResult<UpdaterStatus> {
    app_update::set_auto_check(&*state.store()?, on, UpdaterConfig::from_build().is_some())
}

/// Asks the release server whether a newer, signed version exists (network).
#[tauri::command]
pub async fn check_app_update(
    app: AppHandle,
    state: State<'_, AppState>,
    pending: State<'_, PendingAppUpdate>,
) -> AppResult<Option<AvailableUpdate>> {
    let config = config()?;
    let endpoint = tauri::Url::parse(&config.endpoint)
        .map_err(|_| AppError::new(ErrorCode::Internal, "the update address is not valid"))?;
    let found = app
        .updater_builder()
        .pubkey(config.public_key)
        .endpoints(vec![endpoint])
        .map_err(updater_error)?
        .build()
        .map_err(updater_error)?
        .check()
        .await
        .map_err(updater_error)?;
    let view = found.as_ref().map(|u| AvailableUpdate {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: plain_notes(u.body.as_deref()),
        date: u.date.and_then(|d| {
            d.format(&time::format_description::well_known::Rfc3339)
                .ok()
        }),
    });
    app_update::record_check(
        &*state.store()?,
        &clock::now_rfc3339(),
        view.as_ref().map(|v| v.version.as_str()),
    )?;
    if let Ok(mut slot) = pending.0.lock() {
        *slot = found;
    }
    crate::logging::info(
        "app_update",
        &match &view {
            Some(v) => format!("version {} is available", v.version),
            None => "up to date".to_owned(),
        },
    );
    Ok(view)
}

/// Downloads, verifies and installs the update the learner chose, then restarts. Refused while
/// an assessment is open, because its time keeps running.
#[tauri::command]
pub async fn install_app_update(
    app: AppHandle,
    state: State<'_, AppState>,
    pending: State<'_, PendingAppUpdate>,
    on_progress: Channel<DownloadProgress>,
) -> AppResult<()> {
    {
        let store = state.store()?;
        for course in store.installed_courses()? {
            if store.has_open_assessment(&course.content_id)? {
                return Err(AppError::new(
                    ErrorCode::InvalidArgument,
                    "an assessment is still open. Finish it before updating the app",
                ));
            }
        }
    }
    let update = pending
        .0
        .lock()
        .ok()
        .and_then(|mut slot| slot.take())
        .ok_or_else(|| AppError::new(ErrorCode::InvalidArgument, "check for updates first"))?;
    let mut downloaded: u64 = 0;
    update
        .download_and_install(
            |chunk, total| {
                downloaded += chunk as u64;
                let _ = on_progress.send(DownloadProgress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(updater_error)?;
    crate::logging::info("app_update", &format!("installed {}", update.version));
    app.restart();
}
