//! `kgpractica-validate <course-folder> [--json]`
//!
//! Runs the same validation the app runs before showing a course to learners. Intended for
//! course-repository CI. Exit codes: 0 valid (warnings allowed), 1 invalid, 2 usage error.

use std::path::PathBuf;
use std::process::ExitCode;

use kgpractica_content::loader::{app_version, load_course};

fn main() -> ExitCode {
    let mut json = false;
    let mut root: Option<PathBuf> = None;
    for arg in std::env::args().skip(1) {
        match arg.as_str() {
            "--json" => json = true,
            "-h" | "--help" => {
                println!("usage: kgpractica-validate <course-folder> [--json]");
                return ExitCode::SUCCESS;
            }
            other if root.is_none() && !other.starts_with('-') => root = Some(PathBuf::from(other)),
            other => {
                eprintln!(
                    "unexpected argument: {other}\nusage: kgpractica-validate <course-folder> [--json]"
                );
                return ExitCode::from(2);
            }
        }
    }
    let Some(root) = root else {
        eprintln!("usage: kgpractica-validate <course-folder> [--json]");
        return ExitCode::from(2);
    };

    let outcome = load_course(&root, &app_version());
    let diags = &outcome.diagnostics;
    if json {
        match serde_json::to_string_pretty(diags) {
            Ok(text) => println!("{text}"),
            Err(e) => {
                eprintln!("could not serialize diagnostics: {e}");
                return ExitCode::from(2);
            }
        }
    } else {
        for d in &diags.diagnostics {
            println!("{d}");
        }
        println!(
            "{}: {} error(s), {} warning(s)",
            if diags.has_errors() {
                "INVALID"
            } else {
                "VALID"
            },
            diags.error_count(),
            diags.warning_count()
        );
    }
    if diags.has_errors() {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}
