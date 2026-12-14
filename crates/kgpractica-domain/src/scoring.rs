//! Authoritative scoring of a learner response against validated activity data (ADR-0007).
//!
//! Renderers send the learner's raw response; this module computes the score. Coding
//! activities cannot be re-executed natively (ADR-0015: code runs only in WebAssembly workers),
//! so for them the runner reports raw outputs and Rust re-applies the comparisons; only
//! Python `check` snippets, regex case outcomes, and TDD phase verdicts are taken as reported.
//! The learner controls their machine, so none of this is tamper-proof (product invariant 7).
//!
//! Rules (documented for course authors in CONTENT_SPECIFICATION §7):
//! - multiple-choice: 1 point.
//! - multi-select: `partial_credit: false` (default) → 1 point for exactly the correct set.
//!   `true` → one point per correct option, minus one per incorrect option selected, minimum 0.
//! - fill-blanks: one point per blank. Answers are compared after trimming and collapsing
//!   internal whitespace; case-insensitive unless the blank sets `case_sensitive`.
//! - matching: `partial_credit: true` (default) → one point per correct pair; `false` → 1 point
//!   for all pairs correct.
//! - ordering: `partial_credit: false` (default) → 1 point for the exact order; `true` → one
//!   point per item in its correct position.
//! - predict-output: 1 point, using the activity's compare mode.
//! - code-editor / debugging: one point per test case (expected stdout/stderr with the test's
//!   compare mode, exit code exactly, `check` reported as passed, no timeout).
//! - sql-query: 1 point when columns match exactly and rows match (numbers within 1e-9; order
//!   ignored unless `order_matters`).
//! - regex: one point per case (must-match, must-not-match, groups).
//! - tdd: one point per phase: red, green, and refactor when enabled.
//! - short-answer / practical-task: no automatic score; `needs_review` until the learner's
//!   rubric self-review (ADR-0005), scored as rubric points met.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::compare::{CompareMode, outputs_match};
use crate::score::Score;

/// The learner's response, as sent by an activity renderer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum Response {
    Choice {
        selected: String,
    },
    MultiChoice {
        selected: Vec<String>,
    },
    Blanks {
        answers: BTreeMap<String, String>,
    },
    Pairs {
        pairs: Vec<Pair>,
    },
    Order {
        order: Vec<String>,
    },
    PredictedOutput {
        output: String,
    },
    TestRun {
        results: Vec<TestRunResult>,
    },
    QueryResult {
        columns: Vec<String>,
        #[ts(type = "Array<Array<string | number | null>>")]
        rows: Vec<Vec<Value>>,
    },
    RegexChecks {
        pattern: String,
        must_match: Vec<bool>,
        must_not_match: Vec<bool>,
        groups: Vec<bool>,
    },
    TddPhases {
        red: bool,
        green: bool,
        refactor: Option<bool>,
    },
    FreeText {
        text: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Pair {
    pub left: String,
    pub right: String,
}

/// Raw result of one test case from the runtime worker.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TestRunResult {
    pub id: String,
    pub stdout: String,
    pub stderr: String,
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    /// Outcome of the test's Python `check` snippet, when it has one.
    pub check_passed: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum AttemptStatus {
    Scored,
    NeedsReview,
}

/// Per-item feedback; never contains the correct answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ItemFeedback {
    pub item: String,
    pub correct: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Scored {
    pub status: AttemptStatus,
    /// `None` while a review activity awaits its self-review.
    pub score: Option<Score>,
    pub feedback: Vec<ItemFeedback>,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ScoringError {
    #[error("a `{response}` response does not fit a `{activity}` activity")]
    WrongResponseKind {
        activity: String,
        response: &'static str,
    },
    #[error("the response refers to unknown item `{0}`")]
    UnknownItem(String),
    #[error("the response is malformed: {0}")]
    Malformed(String),
    #[error("activity type `{0}` cannot be scored")]
    UnsupportedActivity(String),
}

impl Response {
    fn kind(&self) -> &'static str {
        match self {
            Self::Choice { .. } => "choice",
            Self::MultiChoice { .. } => "multi_choice",
            Self::Blanks { .. } => "blanks",
            Self::Pairs { .. } => "pairs",
            Self::Order { .. } => "order",
            Self::PredictedOutput { .. } => "predicted_output",
            Self::TestRun { .. } => "test_run",
            Self::QueryResult { .. } => "query_result",
            Self::RegexChecks { .. } => "regex_checks",
            Self::TddPhases { .. } => "tdd_phases",
            Self::FreeText { .. } => "free_text",
        }
    }
}

fn str_field<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or_default()
}

fn bool_field(v: &Value, key: &str, default: bool) -> bool {
    v.get(key).and_then(Value::as_bool).unwrap_or(default)
}

fn ids(v: &Value, key: &str) -> Vec<String> {
    v.get(key)
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|i| i.get("id").and_then(Value::as_str).map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

fn strings(v: &Value, key: &str) -> Vec<String> {
    v.get(key)
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|s| s.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

fn scored(score: u32, max: u32, feedback: Vec<ItemFeedback>) -> Scored {
    Scored {
        status: AttemptStatus::Scored,
        score: Some(Score::new(score, max)),
        feedback,
    }
}

fn count(feedback: &[ItemFeedback]) -> u32 {
    feedback.iter().filter(|f| f.correct).count() as u32
}

fn normalize_blank(text: &str, case_sensitive: bool) -> String {
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if case_sensitive {
        collapsed
    } else {
        collapsed.to_lowercase()
    }
}

/// Scores `response` against the validated activity JSON.
pub fn score(activity: &Value, response: &Response) -> Result<Scored, ScoringError> {
    let activity_type = str_field(activity, "type");
    let mismatch = || ScoringError::WrongResponseKind {
        activity: activity_type.to_owned(),
        response: response.kind(),
    };

    match (activity_type, response) {
        ("multiple-choice", Response::Choice { selected }) => {
            let options = ids(activity, "options");
            if !options.contains(selected) {
                return Err(ScoringError::UnknownItem(selected.clone()));
            }
            let correct = selected == str_field(activity, "correct_option");
            Ok(scored(
                correct.into(),
                1,
                vec![ItemFeedback {
                    item: selected.clone(),
                    correct,
                }],
            ))
        }
        ("multi-select", Response::MultiChoice { selected }) => {
            let options: BTreeSet<String> = ids(activity, "options").into_iter().collect();
            let correct: BTreeSet<String> =
                strings(activity, "correct_options").into_iter().collect();
            let chosen: BTreeSet<String> = selected.iter().cloned().collect();
            if chosen.len() != selected.len() {
                return Err(ScoringError::Malformed(
                    "an option is selected twice".into(),
                ));
            }
            if let Some(unknown) = chosen.iter().find(|s| !options.contains(*s)) {
                return Err(ScoringError::UnknownItem(unknown.clone()));
            }
            let feedback: Vec<ItemFeedback> = chosen
                .iter()
                .map(|s| ItemFeedback {
                    item: s.clone(),
                    correct: correct.contains(s),
                })
                .collect();
            if bool_field(activity, "partial_credit", false) {
                let hits = count(&feedback);
                let misses = feedback.len() as u32 - hits;
                Ok(scored(
                    hits.saturating_sub(misses),
                    correct.len() as u32,
                    feedback,
                ))
            } else {
                Ok(scored((chosen == correct).into(), 1, feedback))
            }
        }
        ("fill-blanks", Response::Blanks { answers }) => {
            let blanks = activity
                .get("blanks")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let known: BTreeSet<&str> = blanks.iter().map(|b| str_field(b, "id")).collect();
            if let Some(unknown) = answers.keys().find(|k| !known.contains(k.as_str())) {
                return Err(ScoringError::UnknownItem(unknown.clone()));
            }
            let feedback: Vec<ItemFeedback> = blanks
                .iter()
                .map(|blank| {
                    let id = str_field(blank, "id");
                    let case_sensitive = bool_field(blank, "case_sensitive", false);
                    let given = answers.get(id).map(|a| normalize_blank(a, case_sensitive));
                    let correct = given.is_some_and(|given| {
                        strings(blank, "accepted")
                            .iter()
                            .any(|ok| normalize_blank(ok, case_sensitive) == given)
                    });
                    ItemFeedback {
                        item: id.to_owned(),
                        correct,
                    }
                })
                .collect();
            Ok(scored(count(&feedback), blanks.len() as u32, feedback))
        }
        ("matching", Response::Pairs { pairs }) => {
            let lefts: BTreeSet<String> = ids(activity, "left").into_iter().collect();
            let rights: BTreeSet<String> = ids(activity, "right").into_iter().collect();
            let expected: BTreeMap<&str, &str> = activity
                .get("pairs")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .map(|p| (str_field(p, "left"), str_field(p, "right")))
                        .collect()
                })
                .unwrap_or_default();
            let mut seen = BTreeSet::new();
            for pair in pairs {
                if !lefts.contains(&pair.left) {
                    return Err(ScoringError::UnknownItem(pair.left.clone()));
                }
                if !rights.contains(&pair.right) {
                    return Err(ScoringError::UnknownItem(pair.right.clone()));
                }
                if !seen.insert(pair.left.as_str()) {
                    return Err(ScoringError::Malformed(format!(
                        "`{}` is paired twice",
                        pair.left
                    )));
                }
            }
            let feedback: Vec<ItemFeedback> = pairs
                .iter()
                .map(|p| ItemFeedback {
                    item: p.left.clone(),
                    correct: expected.get(p.left.as_str()) == Some(&p.right.as_str()),
                })
                .collect();
            let hits = count(&feedback);
            let total = expected.len() as u32;
            if bool_field(activity, "partial_credit", true) {
                Ok(scored(hits, total, feedback))
            } else {
                Ok(scored((hits == total).into(), 1, feedback))
            }
        }
        ("ordering", Response::Order { order }) => {
            let correct = strings(activity, "correct_order");
            let given: BTreeSet<&String> = order.iter().collect();
            let items: BTreeSet<&String> = correct.iter().collect();
            if given != items || order.len() != correct.len() {
                return Err(ScoringError::Malformed(
                    "the order must contain every item exactly once".into(),
                ));
            }
            let feedback: Vec<ItemFeedback> = order
                .iter()
                .zip(&correct)
                .map(|(g, c)| ItemFeedback {
                    item: g.clone(),
                    correct: g == c,
                })
                .collect();
            let hits = count(&feedback);
            if bool_field(activity, "partial_credit", false) {
                Ok(scored(hits, correct.len() as u32, feedback))
            } else {
                Ok(scored((hits == correct.len() as u32).into(), 1, feedback))
            }
        }
        ("predict-output", Response::PredictedOutput { output }) => {
            let mode = CompareMode::parse(
                activity
                    .get("compare")
                    .and_then(Value::as_str)
                    .unwrap_or("trimmed"),
            )
            .unwrap_or(CompareMode::Trimmed);
            let correct = outputs_match(mode, str_field(activity, "expected_output"), output, 0.0)
                .map_err(ScoringError::Malformed)?;
            Ok(scored(
                correct.into(),
                1,
                vec![ItemFeedback {
                    item: "output".into(),
                    correct,
                }],
            ))
        }
        ("code-editor" | "debugging" | "project-step", Response::TestRun { results }) => {
            score_tests(activity, results)
        }
        ("sql-query", Response::QueryResult { columns, rows }) => {
            let correct = query_matches(activity, columns, rows);
            Ok(scored(
                correct.into(),
                1,
                vec![ItemFeedback {
                    item: "result".into(),
                    correct,
                }],
            ))
        }
        (
            "regex",
            Response::RegexChecks {
                must_match,
                must_not_match,
                groups,
                ..
            },
        ) => {
            let mut feedback = Vec::new();
            for (key, reported) in [
                ("must_match", must_match),
                ("must_not_match", must_not_match),
                ("groups", groups),
            ] {
                let expected = activity
                    .get(key)
                    .and_then(Value::as_array)
                    .map_or(0, Vec::len);
                if reported.len() != expected {
                    return Err(ScoringError::Malformed(format!(
                        "expected {expected} `{key}` results"
                    )));
                }
                feedback.extend(reported.iter().enumerate().map(|(i, ok)| ItemFeedback {
                    item: format!("{key}/{i}"),
                    correct: *ok,
                }));
            }
            let total = feedback.len() as u32;
            Ok(scored(count(&feedback), total, feedback))
        }
        (
            "tdd",
            Response::TddPhases {
                red,
                green,
                refactor,
            },
        ) => {
            let mut feedback = vec![
                ItemFeedback {
                    item: "red".into(),
                    correct: *red,
                },
                ItemFeedback {
                    item: "green".into(),
                    correct: *green,
                },
            ];
            if bool_field(activity, "refactor", true) {
                let refactor = refactor.ok_or_else(|| {
                    ScoringError::Malformed("the refactor phase result is missing".into())
                })?;
                feedback.push(ItemFeedback {
                    item: "refactor".into(),
                    correct: refactor,
                });
            }
            let total = feedback.len() as u32;
            Ok(scored(count(&feedback), total, feedback))
        }
        ("short-answer" | "practical-task", Response::FreeText { text }) => {
            if let Some(max) = activity.get("max_length").and_then(Value::as_u64)
                && text.chars().count() as u64 > max
            {
                return Err(ScoringError::Malformed(format!(
                    "the answer is longer than {max} characters"
                )));
            }
            Ok(Scored {
                status: AttemptStatus::NeedsReview,
                score: None,
                feedback: Vec::new(),
            })
        }
        (
            "multiple-choice" | "multi-select" | "fill-blanks" | "matching" | "ordering"
            | "predict-output" | "code-editor" | "debugging" | "project-step" | "sql-query"
            | "regex" | "tdd" | "short-answer" | "practical-task",
            _,
        ) => Err(mismatch()),
        (other, _) => Err(ScoringError::UnsupportedActivity(other.to_owned())),
    }
}

fn score_tests(activity: &Value, results: &[TestRunResult]) -> Result<Scored, ScoringError> {
    let tests = activity
        .get("tests")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let known: BTreeSet<&str> = tests.iter().map(|t| str_field(t, "id")).collect();
    let mut by_id = BTreeMap::new();
    for result in results {
        if !known.contains(result.id.as_str()) {
            return Err(ScoringError::UnknownItem(result.id.clone()));
        }
        if by_id.insert(result.id.as_str(), result).is_some() {
            return Err(ScoringError::Malformed(format!(
                "test `{}` reported twice",
                result.id
            )));
        }
    }
    let mut feedback = Vec::with_capacity(tests.len());
    for test in &tests {
        let id = str_field(test, "id");
        let correct = match by_id.get(id) {
            Some(result) => test_passes(test, result)?,
            None => false,
        };
        feedback.push(ItemFeedback {
            item: id.to_owned(),
            correct,
        });
    }
    Ok(scored(count(&feedback), tests.len() as u32, feedback))
}

fn test_passes(test: &Value, result: &TestRunResult) -> Result<bool, ScoringError> {
    if result.timed_out {
        return Ok(false);
    }
    let mode = CompareMode::parse(
        test.get("compare")
            .and_then(Value::as_str)
            .unwrap_or("trimmed"),
    )
    .unwrap_or(CompareMode::Trimmed);
    let tolerance = test.get("tolerance").and_then(Value::as_f64).unwrap_or(0.0);
    let expected = test.get("expected").cloned().unwrap_or(Value::Null);
    if let Some(stdout) = expected.get("stdout").and_then(Value::as_str)
        && !outputs_match(mode, stdout, &result.stdout, tolerance)
            .map_err(ScoringError::Malformed)?
    {
        return Ok(false);
    }
    if let Some(stderr) = expected.get("stderr").and_then(Value::as_str)
        && !outputs_match(mode, stderr, &result.stderr, tolerance)
            .map_err(ScoringError::Malformed)?
    {
        return Ok(false);
    }
    if let Some(code) = expected.get("exit_code").and_then(Value::as_i64)
        && result.exit_code.map(i64::from) != Some(code)
    {
        return Ok(false);
    }
    // A Python `check` snippet cannot be re-run natively; its reported outcome is used.
    Ok(test.get("check").is_none() || result.check_passed == Some(true))
}

fn cell_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => match (x.as_f64(), y.as_f64()) {
            (Some(x), Some(y)) => (x - y).abs() <= 1e-9 * x.abs().max(y.abs()).max(1.0),
            _ => false,
        },
        _ => a == b,
    }
}

fn sort_key(row: &[Value]) -> String {
    serde_json::to_string(
        &row.iter()
            .map(|v| match v {
                Value::Number(n) => n
                    .as_f64()
                    .map_or_else(|| n.to_string(), |f| format!("{f:.9e}")),
                other => other.to_string(),
            })
            .collect::<Vec<_>>(),
    )
    .unwrap_or_default()
}

fn query_matches(activity: &Value, columns: &[String], rows: &[Vec<Value>]) -> bool {
    let expected = &activity["expected"];
    if strings(expected, "columns") != columns {
        return false;
    }
    let mut want: Vec<Vec<Value>> = expected["rows"]
        .as_array()
        .map(|r| {
            r.iter()
                .map(|row| row.as_array().cloned().unwrap_or_default())
                .collect()
        })
        .unwrap_or_default();
    let mut got = rows.to_vec();
    if want.len() != got.len() {
        return false;
    }
    if !bool_field(activity, "order_matters", false) {
        want.sort_by_key(|r| sort_key(r));
        got.sort_by_key(|r| sort_key(r));
    }
    want.iter()
        .zip(&got)
        .all(|(w, g)| w.len() == g.len() && w.iter().zip(g).all(|(a, b)| cell_eq(a, b)))
}

/// Rubric self-review (ADR-0005): `met` lists the criterion ids the learner marked as met.
/// Points default to 1 per criterion.
pub fn score_self_review(activity: &Value, met: &[String]) -> Result<Score, ScoringError> {
    let rubric = activity
        .get("rubric")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut points = BTreeMap::new();
    for criterion in &rubric {
        points.insert(
            str_field(criterion, "id"),
            criterion.get("points").and_then(Value::as_u64).unwrap_or(1) as u32,
        );
    }
    let mut seen = BTreeSet::new();
    for id in met {
        if !points.contains_key(id.as_str()) {
            return Err(ScoringError::UnknownItem(id.clone()));
        }
        if !seen.insert(id.as_str()) {
            return Err(ScoringError::Malformed(format!(
                "criterion `{id}` listed twice"
            )));
        }
    }
    let total = points.values().sum();
    let earned = seen.iter().map(|id| points[id]).sum();
    Ok(Score::new(earned, total))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn s(score: u32, max: u32) -> Option<Score> {
        Some(Score::new(score, max))
    }

    #[test]
    fn multiple_choice() {
        let a = json!({"type": "multiple-choice", "options": [{"id": "a"}, {"id": "b"}], "correct_option": "b"});
        assert_eq!(
            score(
                &a,
                &Response::Choice {
                    selected: "b".into()
                }
            )
            .unwrap()
            .score,
            s(1, 1)
        );
        assert_eq!(
            score(
                &a,
                &Response::Choice {
                    selected: "a".into()
                }
            )
            .unwrap()
            .score,
            s(0, 1)
        );
        assert_eq!(
            score(
                &a,
                &Response::Choice {
                    selected: "z".into()
                }
            ),
            Err(ScoringError::UnknownItem("z".into()))
        );
        assert!(matches!(
            score(&a, &Response::Order { order: vec![] }),
            Err(ScoringError::WrongResponseKind { .. })
        ));
    }

    #[test]
    fn multi_select_all_or_nothing_and_partial() {
        let mut a = json!({"type": "multi-select", "options": [{"id": "a"}, {"id": "b"}, {"id": "c"}, {"id": "d"}],
                           "correct_options": ["a", "b"]});
        let r = |sel: &[&str]| Response::MultiChoice {
            selected: sel.iter().map(|x| (*x).to_owned()).collect(),
        };
        assert_eq!(score(&a, &r(&["b", "a"])).unwrap().score, s(1, 1));
        assert_eq!(score(&a, &r(&["a"])).unwrap().score, s(0, 1));
        a["partial_credit"] = json!(true);
        assert_eq!(score(&a, &r(&["a"])).unwrap().score, s(1, 2));
        assert_eq!(score(&a, &r(&["a", "c"])).unwrap().score, s(0, 2));
        assert_eq!(score(&a, &r(&["a", "b", "c", "d"])).unwrap().score, s(0, 2));
        assert_eq!(score(&a, &r(&[])).unwrap().score, s(0, 2));
        assert!(matches!(
            score(&a, &r(&["a", "a"])),
            Err(ScoringError::Malformed(_))
        ));
    }

    #[test]
    fn fill_blanks_normalization() {
        let a = json!({"type": "fill-blanks", "blanks": [
            {"id": "x", "accepted": ["print", "print()"]},
            {"id": "y", "accepted": ["True"], "case_sensitive": true}]});
        let r = |x: &str, y: &str| Response::Blanks {
            answers: [
                ("x".to_owned(), x.to_owned()),
                ("y".to_owned(), y.to_owned()),
            ]
            .into(),
        };
        assert_eq!(score(&a, &r("  PRINT ", "True")).unwrap().score, s(2, 2));
        assert_eq!(score(&a, &r("print()", "true")).unwrap().score, s(1, 2));
        let missing = Response::Blanks {
            answers: BTreeMap::new(),
        };
        assert_eq!(score(&a, &missing).unwrap().score, s(0, 2));
        let unknown = Response::Blanks {
            answers: [("q".to_owned(), "x".to_owned())].into(),
        };
        assert_eq!(
            score(&a, &unknown),
            Err(ScoringError::UnknownItem("q".into()))
        );
    }

    #[test]
    fn matching_partial_by_default() {
        let mut a = json!({"type": "matching", "left": [{"id": "l1"}, {"id": "l2"}], "right": [{"id": "r1"}, {"id": "r2"}],
                           "pairs": [{"left": "l1", "right": "r1"}, {"left": "l2", "right": "r2"}]});
        let r = |p: &[(&str, &str)]| Response::Pairs {
            pairs: p
                .iter()
                .map(|(l, r)| Pair {
                    left: (*l).into(),
                    right: (*r).into(),
                })
                .collect(),
        };
        assert_eq!(
            score(&a, &r(&[("l1", "r1"), ("l2", "r1")])).unwrap().score,
            s(1, 2)
        );
        a["partial_credit"] = json!(false);
        assert_eq!(
            score(&a, &r(&[("l1", "r1"), ("l2", "r1")])).unwrap().score,
            s(0, 1)
        );
        assert_eq!(
            score(&a, &r(&[("l1", "r1"), ("l2", "r2")])).unwrap().score,
            s(1, 1)
        );
        assert!(matches!(
            score(&a, &r(&[("l1", "r1"), ("l1", "r2")])),
            Err(ScoringError::Malformed(_))
        ));
    }

    #[test]
    fn ordering_exact_by_default() {
        let mut a = json!({"type": "ordering", "correct_order": ["a", "b", "c"]});
        let r = |o: &[&str]| Response::Order {
            order: o.iter().map(|x| (*x).to_owned()).collect(),
        };
        assert_eq!(score(&a, &r(&["a", "b", "c"])).unwrap().score, s(1, 1));
        assert_eq!(score(&a, &r(&["a", "c", "b"])).unwrap().score, s(0, 1));
        a["partial_credit"] = json!(true);
        assert_eq!(score(&a, &r(&["a", "c", "b"])).unwrap().score, s(1, 3));
        assert!(score(&a, &r(&["a", "b"])).is_err());
        assert!(score(&a, &r(&["a", "a", "b"])).is_err());
    }

    #[test]
    fn predict_output_uses_compare_mode() {
        let a =
            json!({"type": "predict-output", "expected_output": "1 2 3\n", "compare": "tokens"});
        let r = |o: &str| Response::PredictedOutput { output: o.into() };
        assert_eq!(score(&a, &r("1\n2\n3")).unwrap().score, s(1, 1));
        let a = json!({"type": "predict-output", "expected_output": "6\n"});
        assert_eq!(score(&a, &r("6")).unwrap().score, s(1, 1));
        assert_eq!(score(&a, &r("7")).unwrap().score, s(0, 1));
    }

    #[test]
    fn code_tests_are_rechecked() {
        let a = json!({"type": "code-editor", "tests": [
            {"id": "t1", "expected": {"stdout": "6"}},
            {"id": "t2", "expected": {"stdout": "3.14"}, "compare": "float", "tolerance": 0.01},
            {"id": "t3", "expected": {"exit_code": 1}},
            {"id": "t4", "expected": {"stdout": ""}, "check": "assert f(2) == 4"}]});
        let ok = |id: &str, out: &str| TestRunResult {
            id: id.into(),
            stdout: out.into(),
            stderr: String::new(),
            exit_code: Some(0),
            timed_out: false,
            check_passed: None,
        };
        let mut t3 = ok("t3", "");
        t3.exit_code = Some(1);
        let mut t4 = ok("t4", "");
        t4.check_passed = Some(true);
        let all = vec![ok("t1", "6\n"), ok("t2", "3.141"), t3.clone(), t4.clone()];
        assert_eq!(
            score(&a, &Response::TestRun { results: all })
                .unwrap()
                .score,
            s(4, 4)
        );

        // Claimed passes do not count: output is compared again in Rust.
        let mut wrong = ok("t1", "7");
        wrong.check_passed = Some(true);
        let mut slow = ok("t2", "3.14");
        slow.timed_out = true;
        let mut no_check = t4.clone();
        no_check.check_passed = None;
        let r = Response::TestRun {
            results: vec![wrong, slow, t3, no_check],
        };
        let out = score(&a, &r).unwrap();
        assert_eq!(out.score, s(1, 4));
        assert_eq!(
            out.feedback
                .iter()
                .filter(|f| f.correct)
                .map(|f| f.item.as_str())
                .collect::<Vec<_>>(),
            vec!["t3"]
        );

        // Missing tests fail; unknown or duplicate ids are rejected.
        assert_eq!(
            score(&a, &Response::TestRun { results: vec![] })
                .unwrap()
                .score,
            s(0, 4)
        );
        assert!(
            score(
                &a,
                &Response::TestRun {
                    results: vec![ok("zz", "")]
                }
            )
            .is_err()
        );
        assert!(
            score(
                &a,
                &Response::TestRun {
                    results: vec![ok("t1", "6"), ok("t1", "6")]
                }
            )
            .is_err()
        );
    }

    #[test]
    fn sql_result_sets() {
        let mut a = json!({"type": "sql-query", "expected": {"columns": ["name", "total"],
                           "rows": [["Book", 12.5], ["Pen", 3], [null, 0]]}});
        let r = |rows: Value| Response::QueryResult {
            columns: vec!["name".into(), "total".into()],
            rows: serde_json::from_value(rows).unwrap(),
        };
        assert_eq!(
            score(&a, &r(json!([["Pen", 3.0], [null, 0], ["Book", 12.5]])))
                .unwrap()
                .score,
            s(1, 1)
        );
        assert_eq!(
            score(&a, &r(json!([["Pen", 3.0], ["Book", 12.5]])))
                .unwrap()
                .score,
            s(0, 1)
        );
        assert_eq!(
            score(&a, &r(json!([["Pen", "3"], [null, 0], ["Book", 12.5]])))
                .unwrap()
                .score,
            s(0, 1)
        );
        a["order_matters"] = json!(true);
        assert_eq!(
            score(&a, &r(json!([["Pen", 3.0], [null, 0], ["Book", 12.5]])))
                .unwrap()
                .score,
            s(0, 1)
        );
        assert_eq!(
            score(&a, &r(json!([["Book", 12.5], ["Pen", 3], [null, 0]])))
                .unwrap()
                .score,
            s(1, 1)
        );
        let wrong_cols = Response::QueryResult {
            columns: vec!["NAME".into(), "total".into()],
            rows: vec![],
        };
        assert_eq!(score(&a, &wrong_cols).unwrap().score, s(0, 1));
    }

    #[test]
    fn regex_and_tdd() {
        let a = json!({"type": "regex", "must_match": ["a", "b"], "must_not_match": ["c"]});
        let r = Response::RegexChecks {
            pattern: "[ab]".into(),
            must_match: vec![true, true],
            must_not_match: vec![false],
            groups: vec![],
        };
        assert_eq!(score(&a, &r).unwrap().score, s(2, 3));
        let short = Response::RegexChecks {
            pattern: "x".into(),
            must_match: vec![true],
            must_not_match: vec![true],
            groups: vec![],
        };
        assert!(score(&a, &short).is_err());

        let t = json!({"type": "tdd"});
        let r = Response::TddPhases {
            red: true,
            green: true,
            refactor: Some(false),
        };
        assert_eq!(score(&t, &r).unwrap().score, s(2, 3));
        assert!(
            score(
                &t,
                &Response::TddPhases {
                    red: true,
                    green: true,
                    refactor: None
                }
            )
            .is_err()
        );
        let t = json!({"type": "tdd", "refactor": false});
        assert_eq!(
            score(
                &t,
                &Response::TddPhases {
                    red: true,
                    green: true,
                    refactor: None
                }
            )
            .unwrap()
            .score,
            s(2, 2)
        );
    }

    #[test]
    fn review_activities_and_self_review() {
        let a = json!({"type": "short-answer", "max_length": 5,
                       "rubric": [{"id": "c1", "criterion": "x"}, {"id": "c2", "criterion": "y", "points": 3}]});
        let out = score(
            &a,
            &Response::FreeText {
                text: "hello".into(),
            },
        )
        .unwrap();
        assert_eq!(out.status, AttemptStatus::NeedsReview);
        assert_eq!(out.score, None);
        assert!(
            score(
                &a,
                &Response::FreeText {
                    text: "toolong".into()
                }
            )
            .is_err()
        );
        assert_eq!(
            score_self_review(&a, &["c2".into()]).unwrap(),
            Score::new(3, 4)
        );
        assert_eq!(score_self_review(&a, &[]).unwrap(), Score::new(0, 4));
        assert!(score_self_review(&a, &["zz".into()]).is_err());
        assert!(score_self_review(&a, &["c1".into(), "c1".into()]).is_err());
    }

    #[test]
    fn unknown_type_is_an_error() {
        let a = json!({"type": "hologram"});
        assert_eq!(
            score(
                &a,
                &Response::FreeText {
                    text: String::new()
                }
            ),
            Err(ScoringError::UnsupportedActivity("hologram".into()))
        );
    }
}
