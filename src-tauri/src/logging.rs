//! Structured local log with redaction (ARCHITECTURE §12, AGENTS.md "structured logging with
//! redaction"). One JSON object per line in `<log dir>/kgpractica.log`; at 1 MiB the file moves
//! to `kgpractica.1.log` (one older file kept). Every message is redacted before it is kept:
//! tokens, keys, emails and local paths never reach the file. Learner answers and code are never
//! logged. Recent warnings and errors are also kept in memory for the diagnostics screen.

use std::collections::VecDeque;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use ts_rs::TS;

use kgpractica_git::redact::redact;

const MAX_FILE_BYTES: u64 = 1024 * 1024;
const MAX_MESSAGE_CHARS: usize = 600;
const RECENT: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Level {
    Info,
    Warn,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct LogEntry {
    pub at: String,
    pub level: Level,
    /// Short area name, such as `install` or `submit`.
    pub area: String,
    pub message: String,
}

pub struct Logger {
    file: Option<PathBuf>,
    redactions: Vec<(PathBuf, String)>,
    recent: Mutex<VecDeque<LogEntry>>,
}

impl Logger {
    /// `dir: None` keeps entries in memory only (tests, or no writable log folder).
    pub fn new(dir: Option<&Path>, redactions: Vec<(PathBuf, String)>) -> Self {
        let file = dir.and_then(|d| fs::create_dir_all(d).ok().map(|_| d.join("kgpractica.log")));
        Self {
            file,
            redactions,
            recent: Mutex::new(VecDeque::new()),
        }
    }

    /// Removes secrets and known local paths, keeping the whole text.
    pub fn redact_full(&self, text: &str) -> String {
        let paths: Vec<(&Path, &str)> = self
            .redactions
            .iter()
            .map(|(p, l)| (p.as_path(), l.as_str()))
            .collect();
        redact(text, &paths)
    }

    /// Like `redact_full`, cut to a log-line length.
    pub fn redact(&self, text: &str) -> String {
        let mut out = self.redact_full(text);
        if out.chars().count() > MAX_MESSAGE_CHARS {
            out = out.chars().take(MAX_MESSAGE_CHARS).collect::<String>() + "…";
        }
        out
    }

    pub fn log(&self, level: Level, area: &str, message: &str) {
        let entry = LogEntry {
            at: crate::clock::now_rfc3339(),
            level,
            area: area
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
                .take(32)
                .collect(),
            message: self.redact(message),
        };
        if level != Level::Info
            && let Ok(mut recent) = self.recent.lock()
        {
            if recent.len() == RECENT {
                recent.pop_front();
            }
            recent.push_back(entry.clone());
        }
        if let Some(file) = &self.file {
            let _ = self.append(file, &entry);
        }
    }

    fn append(&self, file: &Path, entry: &LogEntry) -> std::io::Result<()> {
        if fs::metadata(file).is_ok_and(|m| m.len() >= MAX_FILE_BYTES) {
            let _ = fs::rename(file, file.with_file_name("kgpractica.1.log"));
        }
        let mut f = OpenOptions::new().create(true).append(true).open(file)?;
        let line = serde_json::to_string(entry).map_err(std::io::Error::other)?;
        writeln!(f, "{line}")
    }

    /// Recent warnings and errors, newest first.
    pub fn recent(&self) -> Vec<LogEntry> {
        self.recent
            .lock()
            .map(|r| r.iter().rev().cloned().collect())
            .unwrap_or_default()
    }
}

static LOGGER: OnceLock<Logger> = OnceLock::new();

/// Installs the process logger once; later calls are ignored.
pub fn init(logger: Logger) {
    let _ = LOGGER.set(logger);
}

pub fn global() -> Option<&'static Logger> {
    LOGGER.get()
}

pub fn info(area: &str, message: &str) {
    if let Some(l) = global() {
        l.log(Level::Info, area, message);
    }
}

pub fn warn(area: &str, message: &str) {
    if let Some(l) = global() {
        l.log(Level::Warn, area, message);
    }
}

pub fn error(area: &str, message: &str) {
    if let Some(l) = global() {
        l.log(Level::Error, area, message);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_before_writing_and_rotates() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home").join("learner");
        let logger = Logger::new(Some(dir.path()), vec![(home.clone(), "~".into())]);
        logger.log(
            Level::Error,
            "submit",
            &format!(
                "push failed: AUTHORIZATION: basic eC1hY2Nlc3M= token ghp_abcdefghijklmnopqrstuvwxyz0123 at {}",
                home.join("x").display()
            ),
        );
        let text = fs::read_to_string(dir.path().join("kgpractica.log")).unwrap();
        assert!(
            !text.contains("eC1hY2Nlc3M") && !text.contains("ghp_abc"),
            "{text}"
        );
        assert!(!text.contains("learner"), "{text}");
        let entry: serde_json::Value = serde_json::from_str(text.lines().next().unwrap()).unwrap();
        assert_eq!(entry["level"], "error");
        assert_eq!(entry["area"], "submit");
        assert_eq!(logger.recent().len(), 1);

        logger.log(Level::Info, "install", "installed");
        assert_eq!(
            logger.recent().len(),
            1,
            "info is not kept as a recent problem"
        );

        // Rotation keeps one older file.
        fs::write(
            dir.path().join("kgpractica.log"),
            vec![b'x'; MAX_FILE_BYTES as usize],
        )
        .unwrap();
        logger.log(Level::Warn, "update", "after rotation");
        assert!(dir.path().join("kgpractica.1.log").is_file());
        assert!(
            fs::read_to_string(dir.path().join("kgpractica.log"))
                .unwrap()
                .contains("after rotation")
        );
    }

    #[test]
    fn keeps_the_latest_problems_and_long_messages_are_cut() {
        let logger = Logger::new(None, vec![]);
        for i in 0..(RECENT + 5) {
            logger.log(Level::Warn, "x", &format!("problem {i}"));
        }
        let recent = logger.recent();
        assert_eq!(recent.len(), RECENT);
        assert_eq!(recent[0].message, format!("problem {}", RECENT + 4));
        logger.log(Level::Error, "a b/../c", &"y".repeat(2000));
        let last = &logger.recent()[0];
        assert_eq!(last.area, "abc");
        assert!(last.message.chars().count() <= MAX_MESSAGE_CHARS + 1);
    }
}
