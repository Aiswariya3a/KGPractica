//! Redaction for Git output before it reaches errors, logs, or the UI (ADR-0006, AGENTS.md
//! security rules). Removes credentials in URLs, authorization headers, GitHub token shapes,
//! and known local paths.

use std::path::Path;
use std::sync::OnceLock;

use regex::Regex;

fn patterns() -> &'static [(Regex, &'static str)] {
    static P: OnceLock<Vec<(Regex, &'static str)>> = OnceLock::new();
    P.get_or_init(|| {
        [
            (r"(?i)(https?://)[^/\s@]+@", "$1[redacted]@"),
            (
                r"(?i)(authorization:\s*)(basic|bearer|token)?\s*\S+",
                "$1[redacted]",
            ),
            (
                r"\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b",
                "[redacted-token]",
            ),
            (r"(?i)\bbearer\s+\S+", "Bearer [redacted]"),
            (r"AGE-SECRET-KEY-1[0-9A-Z]+", "[redacted-key]"),
            (r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "[email]"),
        ]
        .into_iter()
        .map(|(re, rep)| (Regex::new(re).expect("valid regex"), rep))
        .collect()
    })
}

/// Redacts secrets and replaces each `(path, label)` occurrence with `label`. Both slash
/// styles of each path are replaced.
pub fn redact(text: &str, paths: &[(&Path, &str)]) -> String {
    let mut out = text.to_owned();
    for (re, rep) in patterns() {
        out = re.replace_all(&out, *rep).into_owned();
    }
    let mut sorted: Vec<&(&Path, &str)> = paths.iter().collect();
    // Longest first, so a nested path is not partly replaced by its parent.
    sorted.sort_by_key(|(p, _)| std::cmp::Reverse(p.as_os_str().len()));
    for (path, label) in sorted {
        let raw = path.to_string_lossy();
        if raw.len() < 3 {
            continue;
        }
        for variant in [
            raw.to_string(),
            raw.replace('\\', "/"),
            raw.replace('/', "\\"),
        ] {
            out = out.replace(&variant, label);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_keys_bearer_tokens_and_emails() {
        let text = "Bearer abc.def AGE-SECRET-KEY-1QQQQ7 from someone.name+x@example.org";
        let out = redact(text, &[]);
        assert!(
            !out.contains("abc.def") && !out.contains("QQQQ7") && !out.contains("example.org"),
            "{out}"
        );
    }

    #[test]
    fn removes_credentials() {
        let text = "fatal: unable to access 'https://x-access-token:ghp_abcdefghijklmnopqrstuvwxyz0123@github.com/o/r.git/'\n\
                    > AUTHORIZATION: basic eC1hY2Nlc3M=\n token github_pat_11ABCDEFGHIJKLMNOPQRSTUV_xyz";
        let out = redact(text, &[]);
        assert!(!out.contains("ghp_"), "{out}");
        assert!(!out.contains("eC1hY2Nlc3M"), "{out}");
        assert!(!out.contains("github_pat_"), "{out}");
        assert!(
            out.contains("https://[redacted]@github.com/o/r.git"),
            "{out}"
        );
    }

    #[test]
    fn replaces_paths_longest_first() {
        let home = Path::new("C:\\Users\\learner");
        let data = Path::new("C:\\Users\\learner\\AppData\\Roaming\\org.kgpractica.desktop");
        let text = "could not write C:/Users/learner/AppData/Roaming/org.kgpractica.desktop/courses/x and C:\\Users\\learner\\notes";
        let out = redact(text, &[(home, "~"), (data, "<app-data>")]);
        assert_eq!(out, "could not write <app-data>/courses/x and ~\\notes");
    }
}
