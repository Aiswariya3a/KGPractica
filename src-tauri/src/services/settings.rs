//! Display preferences (DESIGN.md §2, §10): theme, text size, motion and contrast. Stored in SQLite
//! settings; the UI applies them. "system" follows the operating system's preference.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use kgpractica_store::Store;

use crate::error::{AppError, AppResult, ErrorCode};

pub const TEXT_SCALES: &[u16] = &[100, 125, 150, 200];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum MotionPreference {
    System,
    Reduce,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ContrastPreference {
    System,
    More,
}

/// Colour theme. Light is the default; "system" follows the operating system.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ThemePreference {
    #[default]
    Light,
    Dark,
    System,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DisplaySettings {
    /// Settings saved before themes existed have no `theme` and load as Light.
    #[serde(default)]
    pub theme: ThemePreference,
    /// Percent of the normal text size: 100, 125, 150 or 200.
    pub text_scale: u16,
    pub motion: MotionPreference,
    pub contrast: ContrastPreference,
}

impl Default for DisplaySettings {
    fn default() -> Self {
        Self {
            theme: ThemePreference::Light,
            text_scale: 100,
            motion: MotionPreference::System,
            contrast: ContrastPreference::System,
        }
    }
}

const KEY: &str = "display";

/// Saved preferences; anything unreadable falls back to the defaults.
pub fn display(store: &Store) -> AppResult<DisplaySettings> {
    Ok(store
        .setting(KEY)?
        .and_then(|v| serde_json::from_str::<DisplaySettings>(&v).ok())
        .filter(|d| TEXT_SCALES.contains(&d.text_scale))
        .unwrap_or_default())
}

pub fn set_display(store: &Store, settings: DisplaySettings) -> AppResult<DisplaySettings> {
    if !TEXT_SCALES.contains(&settings.text_scale) {
        return Err(AppError::new(
            ErrorCode::InvalidArgument,
            "choose a text size of 100, 125, 150 or 200 percent",
        ));
    }
    let json = serde_json::to_string(&settings)
        .map_err(|_| AppError::new(ErrorCode::Internal, "the setting could not be saved"))?;
    store.set_setting(KEY, &json)?;
    Ok(settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_validates_and_falls_back() {
        let store = Store::open_in_memory("2026-12-14T00:00:00Z").unwrap();
        assert_eq!(display(&store).unwrap(), DisplaySettings::default());
        let chosen = DisplaySettings {
            theme: ThemePreference::Dark,
            text_scale: 150,
            motion: MotionPreference::Reduce,
            contrast: ContrastPreference::More,
        };
        set_display(&store, chosen).unwrap();
        assert_eq!(display(&store).unwrap(), chosen);
        let bad = DisplaySettings {
            text_scale: 90,
            ..chosen
        };
        assert_eq!(
            set_display(&store, bad).unwrap_err().code,
            ErrorCode::InvalidArgument
        );
        store.set_setting(KEY, "{not json").unwrap();
        assert_eq!(display(&store).unwrap(), DisplaySettings::default());
    }

    #[test]
    fn settings_from_before_themes_load_as_light() {
        let store = Store::open_in_memory("2026-12-14T00:00:00Z").unwrap();
        store
            .set_setting(
                KEY,
                r#"{"text_scale":125,"motion":"reduce","contrast":"system"}"#,
            )
            .unwrap();
        let loaded = display(&store).unwrap();
        assert_eq!(loaded.theme, ThemePreference::Light);
        assert_eq!(loaded.text_scale, 125);
        assert_eq!(loaded.motion, MotionPreference::Reduce);
    }
}
