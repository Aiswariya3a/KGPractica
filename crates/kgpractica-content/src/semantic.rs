//! Per-activity consistency checks that JSON Schema cannot express: answers reference real
//! options, blanks match the template, languages declare their runtimes, SQL datasets exist.
//! Called only for activities that already passed their schema.

use std::collections::{BTreeSet, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde_json::Value;

use super::diagnostics::{ContentDiagnostics, codes};
use super::features::FeatureUsage;

pub(super) struct ActivityContext<'a> {
    pub file: &'a str,
    pub module_dir: &'a str,
    pub datasets: &'a BTreeSet<String>,
    /// `course.json` `project.language`, when the course has a project (ADR-0022).
    pub project_language: Option<&'a str>,
}

struct Checker<'a, 'd> {
    ctx: &'a ActivityContext<'a>,
    prefix: String,
    diags: &'d mut ContentDiagnostics,
}

impl Checker<'_, '_> {
    fn fail(&mut self, pointer: &str, message: impl Into<String>) {
        let location = format!("{}{pointer}", self.prefix);
        self.diags.error_at(
            codes::INCONSISTENT_ACTIVITY,
            self.ctx.file,
            location,
            message,
        );
    }

    fn unknown(&mut self, pointer: &str, message: impl Into<String>) {
        let location = format!("{}{pointer}", self.prefix);
        self.diags
            .error_at(codes::UNKNOWN_REFERENCE, self.ctx.file, location, message);
    }

    /// Collects `id` fields of an array, reporting duplicates.
    fn ids(&mut self, value: &Value, field: &str) -> Vec<String> {
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for (i, item) in value[field].as_array().into_iter().flatten().enumerate() {
            let id = item["id"].as_str().unwrap_or_default().to_owned();
            if !seen.insert(id.clone()) {
                let location = format!("{}/{field}/{i}/id", self.prefix);
                self.diags.error_at(
                    codes::DUPLICATE_ID,
                    self.ctx.file,
                    location,
                    format!("`{id}` is used twice"),
                );
            }
            out.push(id);
        }
        out
    }

    fn dataset(&mut self, value: &Value, required: bool) {
        match value["dataset"].as_str() {
            Some(name) if self.ctx.datasets.contains(name) => {}
            Some(name) => {
                let dir = self.ctx.module_dir.to_owned();
                self.unknown(
                    "/dataset",
                    format!("dataset `{name}` does not exist in {dir}/datasets/"),
                );
            }
            None if required => self.fail("", "SQL activities need a `dataset`"),
            None => {}
        }
    }
}

fn strs(value: &Value) -> Vec<&str> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect()
}

pub(super) fn check_activity(
    index: usize,
    activity: &Value,
    ctx: &ActivityContext<'_>,
    usage: &mut FeatureUsage,
    diags: &mut ContentDiagnostics,
) {
    let kind = activity["type"].as_str().unwrap_or_default();
    let place = format!("{} /{index}", ctx.file);
    let mut c = Checker {
        ctx,
        prefix: format!("/{index}"),
        diags,
    };

    match kind {
        "multiple-choice" => {
            let ids = c.ids(activity, "options");
            let correct = activity["correct_option"].as_str().unwrap_or_default();
            if !ids.iter().any(|i| i == correct) {
                c.unknown(
                    "/correct_option",
                    format!("`{correct}` is not one of the options"),
                );
            }
        }
        "multi-select" => {
            let ids = c.ids(activity, "options");
            for (i, correct) in strs(&activity["correct_options"]).into_iter().enumerate() {
                if !ids.iter().any(|id| id == correct) {
                    c.unknown(
                        &format!("/correct_options/{i}"),
                        format!("`{correct}` is not one of the options"),
                    );
                }
            }
        }
        "fill-blanks" => {
            static PLACEHOLDER: OnceLock<Regex> = OnceLock::new();
            let re = PLACEHOLDER
                .get_or_init(|| Regex::new(r"\{\{([a-z0-9][a-z0-9-]*)\}\}").expect("valid regex"));
            let ids: BTreeSet<String> = c.ids(activity, "blanks").into_iter().collect();
            let template = activity["template"].as_str().unwrap_or_default();
            let mut used = BTreeSet::new();
            for caps in re.captures_iter(template) {
                if !used.insert(caps[1].to_owned()) {
                    c.fail(
                        "/template",
                        format!("blank `{}` appears more than once", &caps[1]),
                    );
                }
            }
            for missing in ids.difference(&used) {
                c.fail(
                    "/blanks",
                    format!(
                        "blank `{missing}` has no `{{{{{missing}}}}}` placeholder in the template"
                    ),
                );
            }
            for extra in used.difference(&ids) {
                c.unknown(
                    "/template",
                    format!("placeholder `{{{{{extra}}}}}` has no matching blank"),
                );
            }
        }
        "matching" => {
            let left = c.ids(activity, "left");
            let right = c.ids(activity, "right");
            let mut paired = HashSet::new();
            for (i, pair) in activity["pairs"]
                .as_array()
                .into_iter()
                .flatten()
                .enumerate()
            {
                let l = pair["left"].as_str().unwrap_or_default();
                let r = pair["right"].as_str().unwrap_or_default();
                if !left.iter().any(|x| x == l) {
                    c.unknown(
                        &format!("/pairs/{i}/left"),
                        format!("`{l}` is not a left item"),
                    );
                }
                if !right.iter().any(|x| x == r) {
                    c.unknown(
                        &format!("/pairs/{i}/right"),
                        format!("`{r}` is not a right item"),
                    );
                }
                if !paired.insert(l.to_owned()) {
                    c.fail(
                        &format!("/pairs/{i}"),
                        format!("left item `{l}` is paired more than once"),
                    );
                }
            }
        }
        "ordering" => {
            let mut items = c.ids(activity, "items");
            let mut order: Vec<String> = strs(&activity["correct_order"])
                .into_iter()
                .map(str::to_owned)
                .collect();
            items.sort();
            order.sort();
            if items != order {
                c.fail("/correct_order", "must list every item exactly once");
            }
        }
        "short-answer" => {
            c.ids(activity, "rubric");
        }
        "practical-task" => {
            c.ids(activity, "rubric");
        }
        "project-step" => {
            // ADR-0022: order, numbering, files and the project id are checked across the
            // course; the language is the project's.
            c.ids(activity, "tests");
            if let Some(language) = ctx.project_language {
                usage.record(format!("runtime:{language}@1"), place.clone());
                check_tests(&mut c, activity, language);
            }
        }
        "code-editor" | "debugging" => {
            let language = activity["language"].as_str().unwrap_or_default();
            usage.record(format!("runtime:{language}@1"), place.clone());
            c.ids(activity, "tests");
            check_tests(&mut c, activity, language);
            if language == "sql" {
                c.dataset(activity, true);
            } else if activity.get("dataset").is_some() {
                c.fail("/dataset", "`dataset` is only used with language `sql`");
            }
        }
        "predict-output" => {
            let language = activity["language"].as_str().unwrap_or_default();
            usage.record(format!("runtime:{language}@1"), place.clone());
            if language == "sql" {
                c.dataset(activity, true);
            } else if activity.get("dataset").is_some() {
                c.fail("/dataset", "`dataset` is only used with language `sql`");
            }
            if activity["compare"].as_str() == Some("float") {
                c.fail(
                    "/compare",
                    "`float` comparison is not available for predict-output",
                );
            }
        }
        "sql-query" => {
            usage.record("runtime:sql@1", place.clone());
            c.dataset(activity, true);
            let columns = activity["expected"]["columns"]
                .as_array()
                .map_or(0, Vec::len);
            for (i, row) in activity["expected"]["rows"]
                .as_array()
                .into_iter()
                .flatten()
                .enumerate()
            {
                if row.as_array().map_or(0, Vec::len) != columns {
                    c.fail(
                        &format!("/expected/rows/{i}"),
                        format!("row has a different number of values than the {columns} columns"),
                    );
                }
            }
        }
        "regex" => {
            let flavor = activity["flavor"].as_str().unwrap_or_default();
            if flavor == "python" {
                usage.record("runtime:python@1", place.clone());
            }
            if flavor == "javascript" && strs(&activity["flags"]).contains(&"verbose") {
                c.fail(
                    "/flags",
                    "the `verbose` flag exists only in the Python flavor",
                );
            }
        }
        "tdd" => {
            usage.record("runtime:python@1", place.clone());
            c.ids(activity, "mutants");
        }
        _ => {}
    }
}

fn check_tests(c: &mut Checker<'_, '_>, activity: &Value, language: &str) {
    for (i, test) in activity["tests"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
    {
        if test.get("check").is_some() && language != "python" {
            c.fail(
                &format!("/tests/{i}/check"),
                "`check` snippets are only supported for Python",
            );
        }
        if test.get("args").is_some() && language != "c" {
            c.fail(
                &format!("/tests/{i}/args"),
                "command-line `args` are only supported for C",
            );
        }
        if language == "sql" && (test.get("files").is_some() || test.get("stdin").is_some()) {
            c.fail(
                &format!("/tests/{i}"),
                "SQL tests run against the dataset; `stdin` and `files` do not apply",
            );
        }
    }
}
