//! KGPractica native services. The webview reaches these only through the typed
//! commands in [`commands`]; there is no HTTP server (AGENTS.md product invariant 2).

pub mod clock;
pub mod commands;
pub mod error;
pub mod fsutil;
pub mod protocol;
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
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol(protocol::SCHEME, protocol::handle)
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
            commands::lessons::get_course_outline,
            commands::lessons::get_lesson,
            commands::lessons::get_visualization_data,
            commands::lessons::get_text_asset,
            commands::lessons::open_external_url,
            commands::lessons::open_video_embed,
            commands::activities::get_module_activities,
            commands::activities::submit_attempt,
            commands::activities::record_self_review,
            commands::activities::save_draft,
            commands::activities::get_dataset,
            commands::activities::get_tdd_harness,
            commands::runtimes::get_runtime_packs,
            commands::runtimes::check_runtime_pack,
            commands::runtimes::install_runtime_pack,
            commands::progress::get_course_progress,
            commands::progress::get_assessment,
            commands::progress::start_assessment,
            commands::progress::save_assessment_answer,
            commands::progress::review_assessment_answer,
            commands::progress::finish_assessment,
            commands::progress::get_accommodation,
            commands::progress::set_accommodation,
            commands::github::github_status,
            commands::github::github_sign_in_start,
            commands::github::github_sign_in_poll,
            commands::github::github_disconnect,
            commands::github::get_fork,
            commands::github::link_fork,
            commands::submissions::submission_status,
            commands::submissions::submission_preview,
            commands::submissions::submit_work,
            commands::submissions::check_integrity,
        ])
        .run(tauri::generate_context!())
        .expect("error while running KGPractica");
}
