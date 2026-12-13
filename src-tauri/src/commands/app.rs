use serde::Serialize;
use ts_rs::TS;

use crate::error::AppResult;

/// Basic, non-sensitive information about this build, for the UI and diagnostics.
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub os: String,
    pub arch: String,
}

pub fn app_info() -> AppInfo {
    AppInfo {
        name: "KGPractica".to_owned(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        os: std::env::consts::OS.to_owned(),
        arch: std::env::consts::ARCH.to_owned(),
    }
}

#[tauri::command]
pub fn get_app_info() -> AppResult<AppInfo> {
    Ok(app_info())
}

#[cfg(test)]
mod tests {
    #[test]
    fn reports_crate_version() {
        let info = super::app_info();
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
        assert!(!info.os.is_empty());
    }
}
