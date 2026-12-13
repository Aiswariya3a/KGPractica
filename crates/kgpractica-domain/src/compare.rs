//! Output comparison modes for test cases and predict-output (ADR-0015 harness).
//!
//! The TypeScript harness implements the same rules for instant feedback; both sides are tested
//! against `test-fixtures/compare-vectors.json`. The Rust result is authoritative.
//!
//! All modes first normalize line endings (CRLF and CR become LF).
//! - `exact`: identical text.
//! - `trimmed`: trailing whitespace removed from every line; leading and trailing blank lines
//!   removed. Leading indentation is kept.
//! - `ignore_whitespace`: all whitespace removed before comparing.
//! - `tokens`: the same whitespace-separated tokens in the same order.
//! - `unordered_lines`: the same non-blank lines (trailing whitespace removed) in any order.
//! - `regex`: the expected text is a pattern that must match the whole output (trailing
//!   newlines removed). Use the syntax common to Rust and JavaScript: no lookaround or
//!   backreferences.
//! - `float`: like `tokens`, but tokens that are both numbers may differ by `tolerance`.

use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CompareMode {
    Exact,
    Trimmed,
    IgnoreWhitespace,
    Tokens,
    UnorderedLines,
    Regex,
    Float,
}

impl CompareMode {
    pub fn parse(text: &str) -> Option<Self> {
        serde_json::from_value(serde_json::Value::String(text.to_owned())).ok()
    }
}

fn normalize_newlines(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n")
}

fn trimmed(text: &str) -> String {
    let lines: Vec<&str> = text.split('\n').map(str::trim_end).collect();
    let start = lines
        .iter()
        .position(|l| !l.is_empty())
        .unwrap_or(lines.len());
    let end = lines
        .iter()
        .rposition(|l| !l.is_empty())
        .map_or(start, |i| i + 1);
    lines[start..end].join("\n")
}

/// Returns `Err` only for an invalid `regex` pattern (content validation rejects those).
pub fn outputs_match(
    mode: CompareMode,
    expected: &str,
    actual: &str,
    tolerance: f64,
) -> Result<bool, String> {
    let expected = normalize_newlines(expected);
    let actual = normalize_newlines(actual);
    Ok(match mode {
        CompareMode::Exact => expected == actual,
        CompareMode::Trimmed => trimmed(&expected) == trimmed(&actual),
        CompareMode::IgnoreWhitespace => {
            let strip = |s: &str| s.chars().filter(|c| !c.is_whitespace()).collect::<String>();
            strip(&expected) == strip(&actual)
        }
        CompareMode::Tokens => expected.split_whitespace().eq(actual.split_whitespace()),
        CompareMode::UnorderedLines => {
            let lines = |s: &str| {
                let mut v: Vec<String> = s
                    .split('\n')
                    .map(|l| l.trim_end().to_owned())
                    .filter(|l| !l.is_empty())
                    .collect();
                v.sort();
                v
            };
            lines(&expected) == lines(&actual)
        }
        CompareMode::Regex => {
            let re = Regex::new(&format!("^(?:{expected})$"))
                .map_err(|e| format!("invalid pattern: {e}"))?;
            re.is_match(actual.trim_end_matches('\n'))
        }
        CompareMode::Float => {
            let a: Vec<&str> = expected.split_whitespace().collect();
            let b: Vec<&str> = actual.split_whitespace().collect();
            a.len() == b.len()
                && a.iter()
                    .zip(&b)
                    .all(|(x, y)| match (x.parse::<f64>(), y.parse::<f64>()) {
                        (Ok(x), Ok(y)) if x.is_finite() && y.is_finite() => {
                            (x - y).abs() <= tolerance + 1e-12
                        }
                        _ => x == y,
                    })
        }
    })
}

/// Checks that a `regex`-mode expected pattern compiles (used by content validation).
pub fn regex_pattern_is_valid(pattern: &str) -> Result<(), String> {
    Regex::new(&format!("^(?:{pattern})$"))
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Deserialize)]
    struct Vector {
        mode: CompareMode,
        expected: String,
        actual: String,
        #[serde(default)]
        tolerance: f64,
        equal: bool,
        note: String,
    }

    /// Shared with the TypeScript harness so both sides agree exactly.
    #[test]
    fn shared_vectors() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../test-fixtures/compare-vectors.json"
        );
        let vectors: Vec<Vector> =
            serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert!(vectors.len() >= 20);
        for v in vectors {
            let got = outputs_match(v.mode, &v.expected, &v.actual, v.tolerance).unwrap();
            assert_eq!(got, v.equal, "{:?}: {}", v.mode, v.note);
        }
    }

    #[test]
    fn bad_regex_is_an_error() {
        assert!(outputs_match(CompareMode::Regex, "(", "x", 0.0).is_err());
        assert!(regex_pattern_is_valid("(?=x)").is_err());
        assert!(regex_pattern_is_valid(r"\d+").is_ok());
    }

    #[test]
    fn parses_mode_names() {
        assert_eq!(
            CompareMode::parse("unordered_lines"),
            Some(CompareMode::UnorderedLines)
        );
        assert_eq!(CompareMode::parse("fuzzy"), None);
    }
}
