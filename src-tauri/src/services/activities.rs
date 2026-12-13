//! Practice activities (ARCHITECTURE §6): the learner's view of each activity and attempt
//! submission through the progress service.
//!
//! The view leaves out answer keys (correct options, accepted blanks, pairs, the correct
//! order, expected output) and explanations, and shuffles orderable items. This only keeps
//! answers off the screen: the course files are on the learner's machine and a determined
//! learner can read them (AGENTS.md security rules). Explanations are returned after an
//! attempt: an option's explanation when it was chosen, everything else once passed.

use serde::Serialize;
use serde_json::{Map, Value};
use ts_rs::TS;

use kgpractica_content::model::{Activity, CourseModel, Module};
use kgpractica_domain::params::Params;
use kgpractica_domain::scoring::Response;
use kgpractica_store::Store;
use kgpractica_store::progress::{ActivityContext, ActivityProgress, AttemptInput, AttemptOutcome};

use crate::clock;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::lessons::{self, check_id};

/// Activity types with a renderer in this version. Other types are listed so the UI can show
/// a visible compatibility notice, but attempts on them are refused.
pub const RENDERED_TYPES: &[&str] = &[
    "multiple-choice",
    "multi-select",
    "fill-blanks",
    "matching",
    "ordering",
    "short-answer",
    "practical-task",
    "predict-output",
];

/// Upper bound on a serialized response; schema limits keep real responses far smaller.
const MAX_RESPONSE_BYTES: usize = 256 * 1024;
/// Default free-text limit when an activity sets no `max_length`.
const DEFAULT_TEXT_LIMIT: usize = 20_000;

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct ActivityView {
    pub id: String,
    #[serde(rename = "type")]
    #[ts(rename = "type")]
    pub kind: String,
    pub version: u32,
    /// The activity without answer keys; renderers narrow it before use.
    #[ts(type = "unknown")]
    pub data: Value,
    pub progress: ActivityProgress,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct ModuleActivities {
    pub content_id: String,
    pub module_id: String,
    pub module_title: String,
    pub activities: Vec<ActivityView>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct AttemptResult {
    pub outcome: AttemptOutcome,
    /// Markdown explanations the learner may now see.
    pub explanations: Vec<String>,
    pub progress: ActivityProgress,
}

/// A small, dependency-free shuffle; randomness only varies presentation.
fn shuffle<T>(items: &mut [T], mut seed: u64) {
    for i in (1..items.len()).rev() {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        let j = (seed % (i as u64 + 1)) as usize;
        items.swap(i, j);
    }
}

fn random_seed() -> u64 {
    let bytes = uuid::Uuid::new_v4().into_bytes();
    u64::from_le_bytes(bytes[..8].try_into().unwrap_or_default()) | 1
}

fn ids_of(items: &[Value]) -> Vec<&str> {
    items
        .iter()
        .filter_map(|i| i.get("id").and_then(Value::as_str))
        .collect()
}

/// Shuffles `items`; when an answer order is given, never returns that order unchanged.
fn shuffle_items(items: &mut [Value], answer: Option<&[&str]>, seed: u64) {
    shuffle(items, seed);
    if let Some(answer) = answer
        && items.len() > 1
        && ids_of(items) == answer
    {
        items.rotate_left(1);
    }
}

fn strip_explanations(list: Option<&mut Value>) {
    if let Some(Value::Array(items)) = list {
        for item in items {
            if let Some(obj) = item.as_object_mut() {
                obj.remove("explanation");
            }
        }
    }
}

/// The learner's view of an activity (see the module docs).
pub fn learner_view(activity: &Activity, seed: u64) -> Value {
    let Some(source) = activity.data.as_object() else {
        return Value::Object(Map::new());
    };
    let mut data = source.clone();
    data.remove("explanation");
    match activity.kind.as_str() {
        "multiple-choice" => {
            data.remove("correct_option");
            strip_explanations(data.get_mut("options"));
        }
        "multi-select" => {
            data.remove("correct_options");
            strip_explanations(data.get_mut("options"));
        }
        "fill-blanks" => {
            if let Some(Value::Array(blanks)) = data.get_mut("blanks") {
                for blank in blanks {
                    if let Some(obj) = blank.as_object_mut() {
                        obj.retain(|k, _| k == "id");
                    }
                }
            }
        }
        "matching" => {
            data.remove("pairs");
            if let Some(Value::Array(right)) = data.get_mut("right") {
                shuffle_items(right, None, seed);
            }
        }
        "ordering" => {
            let answer: Vec<String> = source
                .get("correct_order")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            let answer: Vec<&str> = answer.iter().map(String::as_str).collect();
            data.remove("correct_order");
            if let Some(Value::Array(items)) = data.get_mut("items") {
                shuffle_items(items, Some(&answer), seed);
            }
        }
        "predict-output" => {
            data.remove("expected_output");
        }
        "short-answer" | "practical-task" => {}
        // Not rendered yet: only what a compatibility notice needs.
        _ => {
            data.retain(|k, _| matches!(k.as_str(), "id" | "type" | "version" | "title" | "prompt"))
        }
    }
    Value::Object(data)
}

fn markdown_list(v: &Value, list: &str, ids: &[&str]) -> Vec<String> {
    v.get(list)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|item| {
            item.get("id")
                .and_then(Value::as_str)
                .is_some_and(|id| ids.contains(&id))
        })
        .filter_map(|item| {
            item.get("explanation")
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .collect()
}

/// Explanations the learner may see after this attempt.
pub fn explanations(activity: &Value, response: &Response, passed: bool) -> Vec<String> {
    let mut out = match response {
        Response::Choice { selected } => markdown_list(activity, "options", &[selected.as_str()]),
        Response::MultiChoice { selected } => {
            let ids: Vec<&str> = selected.iter().map(String::as_str).collect();
            markdown_list(activity, "options", &ids)
        }
        Response::Blanks { answers } if passed => {
            let ids: Vec<&str> = answers.keys().map(String::as_str).collect();
            markdown_list(activity, "blanks", &ids)
        }
        _ => Vec::new(),
    };
    if passed && let Some(text) = activity.get("explanation").and_then(Value::as_str) {
        out.push(text.to_owned());
    }
    out
}

fn find_activity<'a>(module: &'a Module, activity_id: &str) -> AppResult<&'a Activity> {
    check_id(activity_id, "the activity id")?;
    module
        .activities
        .iter()
        .find(|a| a.id == activity_id)
        .ok_or_else(|| AppError::new(ErrorCode::NotFound, "this activity is not in the module"))
}

fn context<'a>(
    model: &'a CourseModel,
    module: &'a Module,
    activity: &'a Activity,
) -> ActivityContext<'a> {
    ActivityContext {
        content_id: &model.manifest.content_id,
        module_id: &module.descriptor.id,
        activity: &activity.data,
        module_xp: module.descriptor.xp_reward,
        module_activity_count: module.activities.len(),
    }
}

fn progress_of(store: &Store, content_id: &str, activity_id: &str) -> AppResult<ActivityProgress> {
    store
        .activity_progress(content_id, &[activity_id], &Params::default())?
        .pop()
        .ok_or_else(|| AppError::new(ErrorCode::Internal, "activity progress is missing"))
}

pub fn module_activities(
    store: &Store,
    model: &CourseModel,
    module_id: &str,
) -> AppResult<ModuleActivities> {
    let module = lessons::module(model, module_id)?;
    let ids: Vec<&str> = module.activities.iter().map(|a| a.id.as_str()).collect();
    let progress = store.activity_progress(&model.manifest.content_id, &ids, &Params::default())?;
    let activities = module
        .activities
        .iter()
        .zip(progress)
        .map(|(activity, progress)| ActivityView {
            id: activity.id.clone(),
            kind: activity.kind.clone(),
            version: activity.version,
            data: learner_view(activity, random_seed()),
            progress,
        })
        .collect();
    Ok(ModuleActivities {
        content_id: model.manifest.content_id.clone(),
        module_id: module.descriptor.id.clone(),
        module_title: module.descriptor.title.clone(),
        activities,
    })
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::InvalidArgument, message)
}

/// Parses and bounds a renderer's response before it reaches scoring.
pub fn parse_response(activity: &Activity, response: Value) -> AppResult<Response> {
    if !RENDERED_TYPES.contains(&activity.kind.as_str()) {
        return Err(AppError::new(
            ErrorCode::Unsupported,
            format!(
                "this version of KGPractica cannot record `{}` activities yet",
                activity.kind
            ),
        ));
    }
    let size = serde_json::to_vec(&response).map_or(usize::MAX, |b| b.len());
    if size > MAX_RESPONSE_BYTES {
        return Err(invalid("the response is too large"));
    }
    let response: Response = serde_json::from_value(response)
        .map_err(|_| invalid("the response is not in a recognized format"))?;
    let text_limit = activity
        .data
        .get("max_length")
        .and_then(Value::as_u64)
        .map_or(DEFAULT_TEXT_LIMIT, |n| n as usize);
    match &response {
        Response::FreeText { text } if text.chars().count() > text_limit => Err(invalid(format!(
            "the answer is longer than {text_limit} characters"
        ))),
        Response::FreeText { text } if text.trim().is_empty() => {
            Err(invalid("the answer is empty"))
        }
        Response::PredictedOutput { output } if output.chars().count() > 100_000 => {
            Err(invalid("the predicted output is too long"))
        }
        _ => Ok(response),
    }
}

fn check_hints(activity: &Activity, hints_used: u32) -> AppResult<()> {
    let available = activity
        .data
        .get("hints")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);
    if hints_used as usize > available {
        return Err(invalid("more hints were counted than the activity has"));
    }
    Ok(())
}

/// `started_at` must be an RFC 3339 time no later than now (one minute of clock skew).
pub fn check_started_at(started_at: &str, now: &str) -> AppResult<String> {
    use time::OffsetDateTime;
    use time::format_description::well_known::Rfc3339;
    let start = OffsetDateTime::parse(started_at, &Rfc3339)
        .map_err(|_| invalid("the start time is not valid"))?;
    let now =
        OffsetDateTime::parse(now, &Rfc3339).map_err(|_| invalid("the clock is not valid"))?;
    if start > now + time::Duration::minutes(1) {
        return Err(invalid("the start time is in the future"));
    }
    let start = start
        .to_offset(time::UtcOffset::UTC)
        .replace_nanosecond(0)
        .unwrap_or(start);
    start
        .format(&Rfc3339)
        .map_err(|_| invalid("the start time is not valid"))
}

pub struct Submission {
    pub module_id: String,
    pub activity_id: String,
    pub response: Value,
    pub hints_used: u32,
    pub started_at: String,
}

pub fn submit(
    store: &mut Store,
    model: &CourseModel,
    submission: Submission,
) -> AppResult<AttemptResult> {
    let module = lessons::module(model, &submission.module_id)?;
    let activity = find_activity(module, &submission.activity_id)?;
    let response = parse_response(activity, submission.response)?;
    check_hints(activity, submission.hints_used)?;
    let now = clock::now_rfc3339();
    let started_at = check_started_at(&submission.started_at, &now)?;
    let input = AttemptInput {
        response: response.clone(),
        hints_used: submission.hints_used,
        started_at,
        submitted_at: now,
        local_date: clock::local_date(),
        assessment_session_id: None,
        runtime_meta: None,
    };
    let outcome = store.submit_attempt(
        &context(model, module, activity),
        &input,
        &Params::default(),
    )?;
    let explanations = explanations(&activity.data, &response, outcome.passed);
    let progress = progress_of(store, &model.manifest.content_id, &activity.id)?;
    Ok(AttemptResult {
        outcome,
        explanations,
        progress,
    })
}

pub fn self_review(
    store: &mut Store,
    model: &CourseModel,
    module_id: &str,
    activity_id: &str,
    attempt_id: i64,
    met: &[String],
) -> AppResult<AttemptResult> {
    let module = lessons::module(model, module_id)?;
    let activity = find_activity(module, activity_id)?;
    if attempt_id <= 0 {
        return Err(invalid("the attempt id is not valid"));
    }
    if met.len() > 20 {
        return Err(invalid("too many rubric criteria"));
    }
    for id in met {
        check_id(id, "a rubric criterion id")?;
    }
    let outcome = store.record_self_review(
        &context(model, module, activity),
        attempt_id,
        met,
        &clock::now_rfc3339(),
        &Params::default(),
    )?;
    let mut explanations = Vec::new();
    if let Some(text) = activity.data.get("explanation").and_then(Value::as_str) {
        explanations.push(text.to_owned());
    }
    let progress = progress_of(store, &model.manifest.content_id, &activity.id)?;
    Ok(AttemptResult {
        outcome,
        explanations,
        progress,
    })
}

#[cfg(test)]
mod tests;
