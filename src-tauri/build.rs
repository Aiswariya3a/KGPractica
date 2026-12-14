// Every app command is listed here so that it is gated by a capability permission
// (`allow-<command>`). A command missing from this list cannot be invoked by the webview.
const APP_COMMANDS: &[&str] = &[
    "get_app_info",
    "check_git",
    "preview_course_source",
    "install_course",
    "list_courses",
    "select_course",
    "get_course_outline",
    "get_lesson",
    "get_visualization_data",
    "get_text_asset",
    "open_external_url",
    "open_video_embed",
    "get_module_activities",
    "submit_attempt",
    "record_self_review",
    "save_draft",
    "get_dataset",
    "get_tdd_harness",
    "get_runtime_packs",
    "check_runtime_pack",
    "install_runtime_pack",
    "get_course_progress",
    "get_assessment",
    "start_assessment",
    "save_assessment_answer",
    "review_assessment_answer",
    "finish_assessment",
    "get_accommodation",
    "set_accommodation",
    "github_status",
    "github_sign_in_start",
    "github_sign_in_poll",
    "github_disconnect",
    "get_fork",
    "link_fork",
    "submission_status",
    "submission_preview",
    "submit_work",
    "check_integrity",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
