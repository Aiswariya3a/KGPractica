//! Path validation for content references (AGENTS.md security rules, CONTENT_SPECIFICATION §10).
//!
//! Content paths are relative, `/`-separated, and limited to ASCII letters, digits, `.`, `_`,
//! and `-`. [`check_relative`] applies the lexical rules; [`resolve`] also walks the filesystem,
//! rejecting symlinks (including Windows junctions) and anything that escapes the root.

use std::fs;
use std::path::{Path, PathBuf};

use super::limits::{MAX_PATH_DEPTH, MAX_PATH_LEN};

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum PathError {
    #[error("path is empty")]
    Empty,
    #[error("path is longer than {MAX_PATH_LEN} characters")]
    TooLong,
    #[error("path is nested deeper than {MAX_PATH_DEPTH} levels")]
    TooDeep,
    #[error("path must be relative (no leading '/', drive letter, or UNC prefix)")]
    Absolute,
    #[error("path may only contain ASCII letters, digits, '.', '_', '-', and '/' separators")]
    InvalidCharacter,
    #[error("path contains an empty segment ('//' or a trailing '/')")]
    EmptySegment,
    #[error("path contains a '.' or '..' segment")]
    DotSegment,
    #[error("path segment '{0}' ends with '.'")]
    TrailingDot(String),
    #[error("path segment '{0}' is a reserved device name on Windows")]
    ReservedName(String),
    #[error("path does not exist")]
    NotFound,
    #[error("path goes through a symbolic link or junction")]
    Symlink,
    #[error("path resolves outside the content root")]
    Escapes,
    #[error("path could not be read")]
    Io,
}

const RESERVED: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// Lexical checks only; does not touch the filesystem.
pub fn check_relative(rel: &str) -> Result<(), PathError> {
    if rel.is_empty() {
        return Err(PathError::Empty);
    }
    if rel.len() > MAX_PATH_LEN {
        return Err(PathError::TooLong);
    }
    if rel.starts_with('/') {
        return Err(PathError::Absolute);
    }
    if !rel
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-' | b'/'))
    {
        // Rejects '\', ':', '%', NUL, spaces, and non-ASCII: no drive letters, UNC paths,
        // alternate data streams, or percent-encoded traversal can get through.
        return Err(PathError::InvalidCharacter);
    }
    let segments: Vec<&str> = rel.split('/').collect();
    if segments.len() > MAX_PATH_DEPTH {
        return Err(PathError::TooDeep);
    }
    for segment in segments {
        if segment.is_empty() {
            return Err(PathError::EmptySegment);
        }
        if segment == "." || segment == ".." {
            return Err(PathError::DotSegment);
        }
        if segment.ends_with('.') {
            return Err(PathError::TrailingDot(segment.to_owned()));
        }
        let stem = segment
            .split('.')
            .next()
            .unwrap_or(segment)
            .to_ascii_lowercase();
        if RESERVED.contains(&stem.as_str()) {
            return Err(PathError::ReservedName(segment.to_owned()));
        }
    }
    Ok(())
}

/// Joins a content-relative directory and a relative path, both lexically checked.
pub fn join(dir: &str, rel: &str) -> Result<String, PathError> {
    check_relative(rel)?;
    let joined = if dir.is_empty() {
        rel.to_owned()
    } else {
        format!("{dir}/{rel}")
    };
    check_relative(&joined)?;
    Ok(joined)
}

/// Resolves `rel` under `root`, which must already be canonical. Every component is checked
/// with `symlink_metadata`, so symlinks and junctions are refused even if they point inside.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, PathError> {
    check_relative(rel)?;
    let mut current = root.to_path_buf();
    for segment in rel.split('/') {
        current.push(segment);
        match fs::symlink_metadata(&current) {
            Ok(meta) if meta.file_type().is_symlink() => return Err(PathError::Symlink),
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(PathError::NotFound),
            Err(_) => return Err(PathError::Io),
        }
    }
    // Defense in depth: the canonical result must still be under the canonical root. Both
    // sides are canonical, so a root spelled differently (a Windows short name such as
    // `RUNNER~1`, or a path through a symlink such as macOS `/var` → `/private/var`) still
    // matches.
    let canonical_root = dunce::canonicalize(root).map_err(|_| PathError::Io)?;
    let canonical = dunce::canonicalize(&current).map_err(|_| PathError::Io)?;
    if !canonical.starts_with(&canonical_root) {
        return Err(PathError::Escapes);
    }
    Ok(canonical)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_normal_paths() {
        for ok in [
            "manifest.json",
            "modules/01-intro/lesson.md",
            "assets/images/a_b-c.v2.png",
        ] {
            assert_eq!(check_relative(ok), Ok(()), "{ok}");
        }
    }

    #[test]
    fn rejects_bad_paths() {
        let cases = [
            ("", PathError::Empty),
            ("/etc/passwd", PathError::Absolute),
            ("C:/x", PathError::InvalidCharacter),
            ("..\\x", PathError::InvalidCharacter),
            ("\\\\server\\share", PathError::InvalidCharacter),
            ("a/%2e%2e/b", PathError::InvalidCharacter),
            ("a b.png", PathError::InvalidCharacter),
            ("file.txt:stream", PathError::InvalidCharacter),
            ("caf\u{e9}.png", PathError::InvalidCharacter),
            ("a\0b", PathError::InvalidCharacter),
            ("a//b", PathError::EmptySegment),
            ("a/", PathError::EmptySegment),
            ("../secret", PathError::DotSegment),
            ("a/./b", PathError::DotSegment),
            ("a/../../b", PathError::DotSegment),
            ("a/b.", PathError::TrailingDot("b.".into())),
            ("NUL.txt", PathError::ReservedName("NUL.txt".into())),
            ("x/com1", PathError::ReservedName("com1".into())),
        ];
        for (path, expected) in cases {
            assert_eq!(check_relative(path), Err(expected), "{path:?}");
        }
        assert_eq!(
            check_relative("a/".repeat(20).trim_end_matches('/')),
            Err(PathError::TooDeep)
        );
        assert_eq!(check_relative(&"a".repeat(300)), Err(PathError::TooLong));
    }

    #[test]
    fn join_checks_both_parts() {
        assert_eq!(
            join("modules/m1", "lesson.md").as_deref(),
            Ok("modules/m1/lesson.md")
        );
        assert_eq!(join("", "course.json").as_deref(), Ok("course.json"));
        assert_eq!(join("modules/m1", "../x"), Err(PathError::DotSegment));
    }

    #[test]
    fn resolve_finds_files_and_rejects_missing() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir_all(root.join("a")).unwrap();
        fs::write(root.join("a/b.txt"), "x").unwrap();
        assert_eq!(
            resolve(&root, "a/b.txt").unwrap(),
            root.join("a").join("b.txt")
        );
        assert_eq!(resolve(&root, "a/missing.txt"), Err(PathError::NotFound));
    }

    #[test]
    fn resolve_accepts_a_root_spelled_differently() {
        // CI temp folders are reached through other spellings (Windows `RUNNER~1`, macOS
        // `/var` → `/private/var`); a `..` in the root is a portable stand-in.
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("course/assets")).unwrap();
        fs::create_dir_all(dir.path().join("other")).unwrap();
        fs::write(dir.path().join("course/assets/a.png"), "x").unwrap();
        fs::write(dir.path().join("other/secret.txt"), "x").unwrap();
        let root = dir.path().join("other").join("..").join("course");
        let found = resolve(&root, "assets/a.png").unwrap();
        assert_eq!(
            found,
            dunce::canonicalize(dir.path().join("course/assets/a.png")).unwrap()
        );
        assert_eq!(
            resolve(&root, "../other/secret.txt"),
            Err(PathError::DotSegment)
        );
    }

    #[cfg(unix)]
    #[test]
    fn resolve_rejects_symlinks() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::write(outside.path().join("secret.txt"), "x").unwrap();
        std::os::unix::fs::symlink(outside.path(), root.join("link")).unwrap();
        assert_eq!(resolve(&root, "link/secret.txt"), Err(PathError::Symlink));
        fs::write(root.join("real.txt"), "x").unwrap();
        std::os::unix::fs::symlink(root.join("real.txt"), root.join("inner-link.txt")).unwrap();
        assert_eq!(resolve(&root, "inner-link.txt"), Err(PathError::Symlink));
    }

    #[cfg(windows)]
    #[test]
    fn resolve_rejects_junctions() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::write(outside.path().join("secret.txt"), "x").unwrap();
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(root.join("link"))
            .arg(outside.path())
            .output()
            .unwrap();
        assert!(
            status.status.success(),
            "could not create junction for test"
        );
        assert_eq!(resolve(&root, "link/secret.txt"), Err(PathError::Symlink));
    }

    mod prop {
        use super::super::check_relative;
        use proptest::prelude::*;

        proptest! {
            // Whatever the input, an accepted path never contains traversal or separators
            // other than '/', and never starts at the root.
            #[test]
            fn accepted_paths_are_always_safe(s in "\\PC{0,80}") {
                if check_relative(&s).is_ok() {
                    prop_assert!(!s.starts_with('/'));
                    prop_assert!(!s.contains('\\') && !s.contains(':') && !s.contains('%'));
                    prop_assert!(s.split('/').all(|seg| !seg.is_empty() && seg != "." && seg != ".."));
                }
            }

            #[test]
            fn traversal_is_always_rejected(prefix in "[a-z]{0,5}", suffix in "[a-z]{0,5}") {
                let path = format!("{prefix}/../{suffix}");
                prop_assert!(check_relative(&path).is_err());
            }
        }
    }
}
