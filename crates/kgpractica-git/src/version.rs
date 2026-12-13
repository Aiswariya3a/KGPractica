//! `git version` parsing and the minimum supported version (ADR-0013: 2.34).

use std::fmt;

use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[ts(export)]
pub struct GitVersion {
    pub major: u32,
    pub minor: u32,
    pub patch: u32,
}

pub const MINIMUM_GIT_VERSION: GitVersion = GitVersion {
    major: 2,
    minor: 34,
    patch: 0,
};

impl GitVersion {
    /// Parses output such as `git version 2.45.1`, `git version 2.39.3 (Apple Git-146)`, or
    /// `git version 2.47.0.windows.2`.
    pub fn parse(output: &str) -> Option<Self> {
        let rest = output.trim().strip_prefix("git version ")?;
        let mut parts = rest
            .split(|c: char| !c.is_ascii_digit())
            .filter(|p| !p.is_empty());
        let major = parts.next()?.parse().ok()?;
        let minor = parts.next()?.parse().ok()?;
        let patch = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
        Some(Self {
            major,
            minor,
            patch,
        })
    }

    pub fn is_supported(&self) -> bool {
        *self >= MINIMUM_GIT_VERSION
    }
}

impl fmt::Display for GitVersion {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}.{}.{}", self.major, self.minor, self.patch)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_platform_variants() {
        let cases = [
            ("git version 2.45.1\n", (2, 45, 1)),
            ("git version 2.39.3 (Apple Git-146)", (2, 39, 3)),
            ("git version 2.47.0.windows.2", (2, 47, 0)),
            ("git version 2.34", (2, 34, 0)),
        ];
        for (text, (major, minor, patch)) in cases {
            assert_eq!(
                GitVersion::parse(text),
                Some(GitVersion {
                    major,
                    minor,
                    patch
                }),
                "{text}"
            );
        }
        assert_eq!(GitVersion::parse("hub version 2.14"), None);
        assert_eq!(GitVersion::parse("git version x"), None);
    }

    #[test]
    fn minimum() {
        assert!(
            GitVersion::parse("git version 2.34.0")
                .unwrap()
                .is_supported()
        );
        assert!(
            GitVersion::parse("git version 3.0.0")
                .unwrap()
                .is_supported()
        );
        assert!(
            !GitVersion::parse("git version 2.33.9")
                .unwrap()
                .is_supported()
        );
        assert_eq!(MINIMUM_GIT_VERSION.to_string(), "2.34.0");
    }
}
