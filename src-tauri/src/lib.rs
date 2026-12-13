//! KGPractica native services. The webview reaches these only through the typed
//! commands in [`commands`]; there is no HTTP server (AGENTS.md product invariant 2).

pub mod clock;
pub mod commands;
pub mod error;
pub mod fsutil;
pub mod services;
pub mod state;

use std::sync::Arc;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Release builds must never accept file:// remotes (plan Phase 3).
    #[cfg(all(feature = "test-remotes", not(debug_assertions)))]
    compile_error!("the `test-remotes` feature must not be enabled in release builds");

    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let home = app.path().home_dir().ok();
            let services = state::Services::initialize(&data_dir, home.as_deref())?;
            app.manage::<state::AppState>(Arc::new(services));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::get_app_info,
            commands::setup::check_git,
            commands::setup::preview_course_source,
            commands::setup::install_course,
            commands::setup::list_courses,
            commands::setup::select_course,
        ])
        .run(tauri::generate_context!())
        .expect("error while running KGPractica");
}
