//! KGPractica native services. The webview reaches these only through the typed
//! commands in [`commands`]; there is no HTTP server (AGENTS.md product invariant 2).

pub mod commands;
pub mod error;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Release builds must never accept file:// remotes (plan Phase 3).
    #[cfg(all(feature = "test-remotes", not(debug_assertions)))]
    compile_error!("the `test-remotes` feature must not be enabled in release builds");

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![commands::app::get_app_info])
        .run(tauri::generate_context!())
        .expect("error while running KGPractica");
}
