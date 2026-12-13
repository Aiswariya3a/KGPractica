//! Whole-tree scan before any file is parsed: counts, sizes, symlinks, case collisions, and the
//! reserved `submissions/` folder (ADR-0003). The `.git` directory is skipped.

use std::collections::HashMap;
use std::fs;
use std::path::Path;

use super::diagnostics::{ContentDiagnostics, codes};
use super::limits::{MAX_FILES, MAX_PATH_DEPTH, MAX_TOTAL_CONTENT_BYTES};

/// Content-relative file paths found under the root, with sizes.
#[derive(Debug, Default)]
pub struct ContentTree {
    pub files: HashMap<String, u64>,
}

impl ContentTree {
    pub fn size_of(&self, rel: &str) -> Option<u64> {
        self.files.get(rel).copied()
    }

    /// Files directly inside `dir` (content-relative), sorted.
    pub fn files_in(&self, dir: &str) -> Vec<&str> {
        let prefix = format!("{dir}/");
        let mut out: Vec<&str> = self
            .files
            .keys()
            .filter_map(|k| {
                k.strip_prefix(&prefix)
                    .filter(|rest| !rest.contains('/'))
                    .map(|_| k.as_str())
            })
            .collect();
        out.sort_unstable();
        out
    }
}

pub fn scan(root: &Path, diags: &mut ContentDiagnostics) -> ContentTree {
    let mut tree = ContentTree::default();
    let mut total: u64 = 0;
    let mut lowercase: HashMap<String, String> = HashMap::new();
    let mut stack: Vec<(std::path::PathBuf, String, usize)> =
        vec![(root.to_path_buf(), String::new(), 0)];
    let mut reported_limit = false;

    if root.join("submissions").symlink_metadata().is_ok() {
        diags.error(
            codes::RESERVED_SUBMISSIONS,
            Some("submissions"),
            "the top-level `submissions/` folder is reserved for learners and must not exist in a course (ADR-0003)",
        );
    }

    while let Some((dir, rel_dir, depth)) = stack.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(_) => {
                diags.error(
                    codes::FILE_UNREADABLE,
                    Some(display(&rel_dir)),
                    "directory could not be read",
                );
                continue;
            }
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if rel_dir.is_empty() && name == ".git" {
                continue;
            }
            let rel = if rel_dir.is_empty() {
                name.clone()
            } else {
                format!("{rel_dir}/{name}")
            };
            let Ok(meta) = fs::symlink_metadata(entry.path()) else {
                diags.error(codes::FILE_UNREADABLE, Some(&rel), "could not be read");
                continue;
            };
            if meta.file_type().is_symlink() {
                diags.error(
                    codes::SYMLINK,
                    Some(&rel),
                    "symbolic links and junctions are not allowed in course content",
                );
                continue;
            }
            if let Some(previous) = lowercase.insert(rel.to_ascii_lowercase(), rel.clone()) {
                diags.error(
                    codes::CASE_COLLISION,
                    Some(&rel),
                    format!("differs from `{previous}` only by letter case; this breaks on Windows and macOS"),
                );
            }
            if meta.is_dir() {
                if depth + 1 >= MAX_PATH_DEPTH {
                    diags.error(
                        codes::INVALID_PATH,
                        Some(&rel),
                        "folders are nested too deeply",
                    );
                } else {
                    stack.push((entry.path(), rel, depth + 1));
                }
            } else {
                total = total.saturating_add(meta.len());
                tree.files.insert(rel, meta.len());
                if !reported_limit && tree.files.len() > MAX_FILES {
                    reported_limit = true;
                    diags.error(
                        codes::TOO_MANY_FILES,
                        None,
                        format!("course has more than {MAX_FILES} files"),
                    );
                }
            }
        }
    }
    if total > MAX_TOTAL_CONTENT_BYTES {
        diags.error(
            codes::CONTENT_TOO_LARGE,
            None,
            format!(
                "course content is {} MiB; the limit is {} MiB",
                total >> 20,
                MAX_TOTAL_CONTENT_BYTES >> 20
            ),
        );
    }
    tree
}

fn display(rel: &str) -> &str {
    if rel.is_empty() { "." } else { rel }
}
