// Every app command is listed here so that it is gated by a capability permission
// (`allow-<command>`). A command missing from this list cannot be invoked by the webview.
const APP_COMMANDS: &[&str] = &[
    "get_app_info",
    "check_git",
    "preview_course_source",
    "install_course",
    "list_courses",
    "select_course",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
