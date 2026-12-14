//! Glue between Tauri's custom-scheme API and [`crate::services::assets`]. Only the main window
//! is served: the separate online-video window (ADR-0017) gets nothing.

use tauri::http::{Request, Response, header};
use tauri::{Manager, Runtime, UriSchemeContext, UriSchemeResponder};

use crate::services::{assets, course_packages, lessons, runtime_packs};
use crate::state::AppState;

pub const SCHEME: &str = "kgpractica-asset";

/// Origins of the app page: Windows, macOS/Linux, and the development server.
const APP_ORIGINS: &[&str] = &[
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "http://localhost:1420",
];

pub fn handle<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    let from_main = ctx.webview_label() == "main";
    std::thread::spawn(move || {
        let reply = if from_main {
            respond(&app, &request)
        } else {
            plain(403, "forbidden")
        };
        responder.respond(reply);
    });
}

fn plain(status: u16, message: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(message.as_bytes().to_vec())
        .unwrap_or_default()
}

fn respond<R: Runtime>(app: &tauri::AppHandle<R>, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if request.method() != tauri::http::Method::GET && request.method() != tauri::http::Method::HEAD
    {
        return plain(405, "method not allowed");
    }
    let Some(state) = app.try_state::<AppState>() else {
        return plain(503, "starting");
    };
    let origin = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .filter(|o| APP_ORIGINS.contains(o));
    // `/_runtime/<pack>/<file>`: files of an installed runtime pack. Course ids cannot start
    // with `_`, so this never collides with course content.
    if let Some(rest) = request.uri().path().strip_prefix("/_runtime/") {
        return runtime_file(&state, rest, origin);
    }
    // `/_packages/<content_id>/<wheel>`: a course's verified Python packages (ADR-0023), for the
    // Python worker only.
    if let Some(rest) = request.uri().path().strip_prefix("/_packages/") {
        return package_file(&state, rest, origin);
    }
    let Some((content_id, rel)) = assets::split_path(request.uri().path()) else {
        return plain(404, "not found");
    };
    let root = match state
        .store()
        .and_then(|store| lessons::content_root(&store, &state.paths, content_id))
    {
        Ok(root) => root,
        Err(_) => return plain(404, "not found"),
    };
    let range = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());
    let served = assets::serve(&root, rel, range);
    let mut builder = Response::builder()
        .status(served.status)
        .header(header::VARY, "Origin");
    // CORS for the app page only: captions tracks and animation fetches are cross-origin
    // requests from the app origin to this scheme.
    if let Some(origin) = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        && APP_ORIGINS.contains(&origin)
    {
        builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    }
    for (name, value) in served.headers {
        builder = builder.header(name, value);
    }
    builder.body(served.body).unwrap_or_default()
}

fn package_file(state: &AppState, rest: &str, origin: Option<&str>) -> Response<Vec<u8>> {
    let Some((content_id, file)) = rest.split_once('/') else {
        return plain(404, "not found");
    };
    if file.contains(['/', '\\', '%']) {
        return plain(404, "not found");
    }
    let Some(body) = course_packages::package_file(&state.paths.packages_dir, content_id, file)
    else {
        return plain(404, "not found");
    };
    let mut builder = Response::builder()
        .status(200)
        .header(header::CONTENT_TYPE, "application/zip")
        .header("X-Content-Type-Options", "nosniff")
        .header("Cross-Origin-Resource-Policy", "cross-origin")
        .header(header::VARY, "Origin");
    if let Some(origin) = origin {
        builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    }
    builder.body(body).unwrap_or_default()
}

fn runtime_file(state: &AppState, rest: &str, origin: Option<&str>) -> Response<Vec<u8>> {
    let Some((name, file)) = rest.split_once('/') else {
        return plain(404, "not found");
    };
    if file.contains(['/', '\\', '%']) {
        return plain(404, "not found");
    }
    let Some((body, mime)) = runtime_packs::pack_file(&state.paths.runtimes_dir, name, file) else {
        return plain(404, "not found");
    };
    let mut builder = Response::builder()
        .status(200)
        .header(header::CONTENT_TYPE, mime)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cross-Origin-Resource-Policy", "cross-origin")
        .header(header::VARY, "Origin");
    if let Some(origin) = origin {
        builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    }
    builder.body(body).unwrap_or_default()
}
