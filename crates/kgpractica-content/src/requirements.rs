//! A course's `requirements.txt` (ADR-0023): the third-party Python packages its code needs.
//!
//! Only the strict, reproducible subset that `pip-compile --generate-hashes` writes is accepted:
//! every package pinned with `==` to one version and carrying at least one `--hash=sha256:`.
//! Comments, blank lines, `\` continuations and environment markers are understood. Markers are
//! evaluated for the sandboxed Python (Pyodide: Python 3.14 on Emscripten), so a line such as
//! `colorama==0.4.6 ; platform_system == "Windows"` is skipped. Nothing here downloads or runs
//! anything; the app downloads the files later and checks them against these hashes.

/// The file at the content root.
pub const REQUIREMENTS_FILE: &str = "requirements.txt";
pub const MAX_REQUIREMENTS_BYTES: u64 = 64 * 1024;
pub const MAX_PACKAGES: usize = 60;
/// The feature a course with packages must declare, so older apps refuse it visibly.
pub const PACKAGES_FEATURE: &str = "runtime:python-packages@1";

/// The Python the packages run on, for markers.
const PYTHON_VERSION: &str = "3.14";
const PYTHON_FULL_VERSION: &str = "3.14.2";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Requirement {
    /// Normalized (PEP 503): lowercase, runs of `-`, `_` and `.` become `-`.
    pub name: String,
    pub version: String,
    /// Lowercase hex SHA-256 digests; any one may match.
    pub hashes: Vec<String>,
    /// The 1-based line the requirement starts on.
    pub line: usize,
}

/// A problem in the file, with its 1-based line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RequirementError {
    pub line: usize,
    pub message: String,
}

pub fn normalize_name(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut sep = false;
    for c in name.chars() {
        if matches!(c, '-' | '_' | '.') {
            sep = true;
        } else {
            if sep && !out.is_empty() {
                out.push('-');
            }
            sep = false;
            out.push(c.to_ascii_lowercase());
        }
    }
    out
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        && name.starts_with(|c: char| c.is_ascii_alphanumeric())
}

fn valid_version(version: &str) -> bool {
    !version.is_empty()
        && version.len() <= 64
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '!' | '-' | '_'))
}

fn is_sha256_hex(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Parses the whole file. Every problem is reported, each with its line.
pub fn parse(text: &str) -> Result<Vec<Requirement>, Vec<RequirementError>> {
    let mut out = Vec::new();
    let mut errors = Vec::new();
    let mut logical = String::new();
    let mut start = 0;
    for (i, raw) in text.lines().enumerate() {
        if logical.is_empty() {
            start = i + 1;
        }
        // A comment starts at `#` preceded by whitespace or at the line start.
        let line = match raw.find(" #").or(raw.starts_with('#').then_some(0)) {
            Some(at) => &raw[..at],
            None => raw,
        };
        let trimmed = line.trim_end();
        if let Some(cont) = trimmed.strip_suffix('\\') {
            logical.push_str(cont);
            logical.push(' ');
            continue;
        }
        logical.push_str(trimmed);
        let entry = std::mem::take(&mut logical);
        if entry.trim().is_empty() {
            continue;
        }
        match parse_line(entry.trim(), start) {
            Ok(Some(req)) => out.push(req),
            Ok(None) => {}
            Err(message) => errors.push(RequirementError {
                line: start,
                message,
            }),
        }
    }
    if !logical.trim().is_empty() {
        errors.push(RequirementError {
            line: start,
            message: "the last line ends with `\\` but nothing follows".into(),
        });
    }
    let mut seen = std::collections::HashSet::new();
    for req in &out {
        if !seen.insert(req.name.clone()) {
            errors.push(RequirementError {
                line: req.line,
                message: format!("`{}` is listed more than once", req.name),
            });
        }
    }
    if out.len() > MAX_PACKAGES {
        errors.push(RequirementError {
            line: 1,
            message: format!("at most {MAX_PACKAGES} packages are allowed"),
        });
    }
    if errors.is_empty() {
        Ok(out)
    } else {
        Err(errors)
    }
}

/// One logical line: `name==version [; marker] --hash=sha256:… …`. `None` when a marker
/// excludes it.
fn parse_line(entry: &str, line: usize) -> Result<Option<Requirement>, String> {
    if entry.starts_with('-') {
        return Err(
            "options such as `-r`, `-e` and `--index-url` are not supported: list packages only"
                .into(),
        );
    }
    // Hashes come after the requirement and its marker.
    let (spec, options) = match entry.find(" --") {
        Some(at) => (&entry[..at], &entry[at..]),
        None => (entry, ""),
    };
    let (spec, marker) = match spec.split_once(';') {
        Some((s, m)) => (s.trim(), Some(m.trim())),
        None => (spec.trim(), None),
    };
    let mut hashes = Vec::new();
    for option in options.split_whitespace() {
        let Some(hash) = option.strip_prefix("--hash=sha256:") else {
            return Err(format!(
                "`{option}` is not supported; only `--hash=sha256:…` may follow a package"
            ));
        };
        if !is_sha256_hex(hash) {
            return Err(format!("`{option}` is not a SHA-256 hash"));
        }
        hashes.push(hash.to_ascii_lowercase());
    }
    if spec.contains("://") || spec.contains(" @ ") {
        return Err("packages from URLs or files are not supported".into());
    }
    if spec.contains('[') {
        return Err("extras such as `name[extra]` are not supported: list each package".into());
    }
    let Some((name, version)) = spec.split_once("==") else {
        return Err(format!(
            "`{spec}` must be pinned to one version, like `flask==3.1.3`"
        ));
    };
    let (name, version) = (name.trim(), version.trim());
    if !valid_name(name) {
        return Err(format!("`{name}` is not a valid package name"));
    }
    if !valid_version(version) || version.contains('*') {
        return Err(format!(
            "`{name}` must be pinned to one exact version, like `{name}==1.2.3`"
        ));
    }
    if let Some(marker) = marker
        && !marker_applies(marker)?
    {
        return Ok(None);
    }
    if hashes.is_empty() {
        return Err(format!(
            "`{name}` has no `--hash=sha256:…`; generate the file with `pip-compile --generate-hashes`"
        ));
    }
    Ok(Some(Requirement {
        name: normalize_name(name),
        version: version.to_owned(),
        hashes,
        line,
    }))
}

/// Evaluates a marker for the sandboxed Python. `or` of `and` of `var op "value"` clauses;
/// anything else is an error, so a course never silently gets a package it didn't mean.
fn marker_applies(marker: &str) -> Result<bool, String> {
    let mut any = false;
    for alternative in marker.split(" or ") {
        let mut all = true;
        for clause in alternative.split(" and ") {
            all &= clause_applies(clause.trim().trim_matches(['(', ')']).trim())?;
        }
        any |= all;
    }
    Ok(any)
}

fn clause_applies(clause: &str) -> Result<bool, String> {
    const OPS: &[&str] = &["==", "!=", "<=", ">=", "<", ">"];
    let unsupported = || format!("the marker `{clause}` is not supported");
    let (var, op, value) = OPS
        .iter()
        .find_map(|op| {
            clause
                .split_once(op)
                .map(|(l, r)| (l.trim(), *op, r.trim()))
        })
        .ok_or_else(unsupported)?;
    let value = value
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .or_else(|| value.strip_prefix('\'').and_then(|v| v.strip_suffix('\'')))
        .ok_or_else(unsupported)?;
    let actual = match var {
        "python_version" => PYTHON_VERSION,
        "python_full_version" => PYTHON_FULL_VERSION,
        "sys_platform" => "emscripten",
        "platform_system" => "Emscripten",
        "os_name" => "posix",
        "platform_machine" => "wasm32",
        "implementation_name" => "cpython",
        "platform_python_implementation" => "CPython",
        _ => return Err(unsupported()),
    };
    let ordering = if var.starts_with("python") {
        compare_versions(actual, value)
    } else {
        actual.cmp(value)
    };
    Ok(match op {
        "==" => ordering.is_eq(),
        "!=" => !ordering.is_eq(),
        "<" => ordering.is_lt(),
        "<=" => ordering.is_le(),
        ">" => ordering.is_gt(),
        _ => ordering.is_ge(),
    })
}

fn compare_versions(a: &str, b: &str) -> std::cmp::Ordering {
    let parts = |v: &str| -> Vec<u64> { v.split('.').map(|p| p.parse().unwrap_or(0)).collect() };
    let (mut a, mut b) = (parts(a), parts(b));
    let len = a.len().max(b.len());
    a.resize(len, 0);
    b.resize(len, 0);
    a.cmp(&b)
}

/// A pure-Python wheel (`…-py3-none-any.whl`), which runs on any Python 3, including the
/// sandboxed one.
pub fn is_pure_wheel(file_name: &str) -> bool {
    let Some(stem) = file_name.strip_suffix(".whl") else {
        return false;
    };
    let tags: Vec<&str> = stem.rsplitn(4, '-').collect();
    let [platform, abi, python, _] = tags.as_slice() else {
        return false;
    };
    *platform == "any" && *abi == "none" && python.split('.').any(|t| t == "py3")
}

#[cfg(test)]
mod tests {
    use super::*;

    const H1: &str = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
    const H2: &str = "B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2";

    #[test]
    fn reads_pip_compile_output() {
        let text = format!(
            "#\n# This file is autogenerated by pip-compile\n#\nflask==3.1.3 \\\n    --hash=sha256:{H1} \\\n    --hash=sha256:{H2}\n    # via -r requirements.in\ncolorama==0.4.6 ; platform_system == \"Windows\" \\\n    --hash=sha256:{H1}\nMarkupSafe==3.0.3 --hash=sha256:{H1}  # comment\ntyping-extensions==4.12.2 ; python_version < \"3.13\" --hash=sha256:{H1}\nexceptiongroup==1.2.2 ; python_version >= \"3.10\" and sys_platform == \"emscripten\" --hash=sha256:{H1}\n"
        );
        let reqs = parse(&text).unwrap();
        let names: Vec<(&str, &str, usize)> = reqs
            .iter()
            .map(|r| (r.name.as_str(), r.version.as_str(), r.line))
            .collect();
        assert_eq!(
            names,
            [
                ("flask", "3.1.3", 4),
                ("markupsafe", "3.0.3", 10),
                ("exceptiongroup", "1.2.2", 12)
            ]
        );
        assert_eq!(reqs[0].hashes, [H1.to_owned(), H2.to_ascii_lowercase()]);
    }

    #[test]
    fn refuses_anything_not_pinned_and_hashed() {
        for (line, needle) in [
            ("flask", "pinned"),
            ("flask>=3", "pinned"),
            ("flask==3.*", "exact version"),
            ("flask==3.1.3", "--hash"),
            ("flask==3.1.3 --hash=md5:abc", "not supported"),
            ("flask==3.1.3 --hash=sha256:xyz", "not a SHA-256"),
            ("-r other.txt", "not supported"),
            ("--index-url https://evil.example", "not supported"),
            ("-e .", "not supported"),
            ("flask @ https://evil.example/flask.whl", "URLs"),
            ("flask[async]==3.1.3", "extras"),
            (
                "flask==3.1.3 ; extra == \"x\" --hash=sha256:{H1}",
                "not supported",
            ),
        ] {
            let errors = parse(&line.replace("{H1}", H1)).unwrap_err();
            assert!(
                errors[0].message.contains(needle),
                "{line}: {}",
                errors[0].message
            );
        }
        let twice = format!("flask==1 --hash=sha256:{H1}\nFlask==2 --hash=sha256:{H1}\n");
        assert!(
            parse(&twice).unwrap_err()[0]
                .message
                .contains("more than once")
        );
    }

    #[test]
    fn names_normalize_and_wheels_are_recognized() {
        assert_eq!(normalize_name("Zope.Interface__x"), "zope-interface-x");
        assert!(is_pure_wheel("flask-3.1.3-py3-none-any.whl"));
        assert!(is_pure_wheel("six-1.16.0-py2.py3-none-any.whl"));
        assert!(!is_pure_wheel(
            "markupsafe-3.0.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl"
        ));
        assert!(!is_pure_wheel("x-1-py2-none-any.whl"));
        assert!(!is_pure_wheel("x-1.tar.gz"));
    }
}
