//! The course's guided project (ADR-0022). Its steps are `project-step` activities in the
//! modules that teach their ideas, so they unlock, run, score and save like other code
//! activities. This module adds what is particular to a project: step order across the course,
//! code that carries forward from one step to the next, and the project's progress.

use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use kgpractica_content::model::{Activity, CourseModel};
use kgpractica_domain::params::Params;
use kgpractica_store::Store;

use crate::error::AppResult;
use crate::services::progression;

/// One step, where it lives.
pub struct StepRef<'a> {
    pub module_id: &'a str,
    pub module_title: &'a str,
    pub activity: &'a Activity,
    pub step: u64,
}

/// Every project step in course order (module order, then step number).
pub fn steps(model: &CourseModel) -> Vec<StepRef<'_>> {
    let mut modules: Vec<_> = model.modules.iter().collect();
    modules.sort_by_key(|m| m.descriptor.order);
    let mut list: Vec<StepRef<'_>> = modules
        .into_iter()
        .flat_map(|m| {
            m.activities
                .iter()
                .filter(|a| a.kind == "project-step")
                .map(move |a| StepRef {
                    module_id: &m.descriptor.id,
                    module_title: &m.descriptor.title,
                    activity: a,
                    step: a.data["step"].as_u64().unwrap_or(0),
                })
        })
        .collect();
    list.sort_by_key(|s| s.step);
    list
}

/// The code a step starts from: its own `starter_code`, or else the learner's latest saved code
/// from the nearest earlier step (falling back to that step's starter code).
pub fn starting_code(
    store: &Store,
    model: &CourseModel,
    module_id: &str,
    activity_id: &str,
) -> AppResult<Option<String>> {
    let all = steps(model);
    let Some(index) = all
        .iter()
        .position(|s| s.module_id == module_id && s.activity.id == activity_id)
    else {
        return Ok(None);
    };
    if let Some(own) = all[index].activity.data["starter_code"].as_str() {
        return Ok(Some(own.to_owned()));
    }
    for earlier in all[..index].iter().rev() {
        if let Some(code) = store.draft(
            &model.manifest.content_id,
            earlier.module_id,
            &earlier.activity.id,
        )? {
            return Ok(Some(code));
        }
        if let Some(starter) = earlier.activity.data["starter_code"].as_str() {
            return Ok(Some(starter.to_owned()));
        }
    }
    Ok(Some(String::new()))
}

/// Gives a project step without its own `starter_code` the code it continues from, so the
/// editor (and its Reset) start where the previous step ended.
pub fn fill_starting_code(
    store: &Store,
    model: &CourseModel,
    module_id: &str,
    activity: &Activity,
    data: &mut Value,
) -> AppResult<()> {
    if activity.kind != "project-step" || data.get("starter_code").is_some() {
        return Ok(());
    }
    if let (Some(code), Value::Object(map)) =
        (starting_code(store, model, module_id, &activity.id)?, data)
    {
        map.insert("starter_code".into(), Value::String(code));
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ProjectStepView {
    pub step: u32,
    pub module_id: String,
    pub module_title: String,
    pub activity_id: String,
    pub title: String,
    pub prompt: String,
    /// The module is unlocked, so the step can be opened.
    pub unlocked: bool,
    pub passed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ProjectView {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub result: Option<String>,
    pub steps: Vec<ProjectStepView>,
    pub steps_passed: u32,
    /// The learner's latest saved project code: the newest step with saved code.
    pub latest_code: Option<String>,
    pub language: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ProjectSummary {
    pub id: String,
    pub title: String,
    pub steps_passed: u32,
    pub steps_total: u32,
    pub finished: bool,
}

/// The project and the learner's progress through it, or `None` if the course has none.
pub fn project(store: &Store, model: &CourseModel) -> AppResult<Option<ProjectView>> {
    let Some(project) = &model.course.project else {
        return Ok(None);
    };
    let content_id = &model.manifest.content_id;
    let modules = progression::modules(store, model)?;
    let mut views = Vec::new();
    let mut latest_code = None;
    for s in steps(model) {
        let progress = store.activity_progress(
            content_id,
            s.module_id,
            &[s.activity.id.as_str()],
            &Params::default(),
        )?;
        let passed = progress.first().is_some_and(|p| p.passed);
        if let Some(code) = store.draft(content_id, s.module_id, &s.activity.id)? {
            latest_code = Some(code);
        }
        views.push(ProjectStepView {
            step: s.step as u32,
            module_id: s.module_id.to_owned(),
            module_title: s.module_title.to_owned(),
            activity_id: s.activity.id.clone(),
            title: s.activity.data["title"]
                .as_str()
                .unwrap_or(s.module_title)
                .to_owned(),
            prompt: s.activity.data["prompt"]
                .as_str()
                .unwrap_or_default()
                .to_owned(),
            unlocked: modules
                .iter()
                .find(|m| m.module_id == s.module_id)
                .is_some_and(|m| m.unlocked),
            passed,
        });
    }
    let language = steps(model)
        .first()
        .and_then(|s| s.activity.data["language"].as_str())
        .unwrap_or("python")
        .to_owned();
    Ok(Some(ProjectView {
        id: project.id.clone(),
        title: project.title.clone(),
        summary: project.summary.clone(),
        result: project.result.clone(),
        steps_passed: views.iter().filter(|v| v.passed).count() as u32,
        steps: views,
        latest_code,
        language,
    }))
}

pub fn summary(view: &ProjectView) -> ProjectSummary {
    let total = view.steps.len() as u32;
    ProjectSummary {
        id: view.id.clone(),
        title: view.title.clone(),
        steps_passed: view.steps_passed,
        steps_total: total,
        finished: total > 0 && view.steps_passed == total,
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use kgpractica_content::loader::{app_version, load_course};
    use serde_json::json;

    use super::*;
    use crate::services::activities;

    const T0: &str = "2026-01-01T00:00:00Z";

    fn fixture() -> CourseModel {
        let root =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../test-fixtures/courses/valid-full");
        load_course(&root, &app_version())
            .model
            .expect("fixture is valid")
    }

    fn starter(store: &Store, model: &CourseModel, id: &str) -> Value {
        let view = activities::module_activities(store, model, "m2-data").unwrap();
        let a = view.activities.iter().find(|a| a.id == id).unwrap();
        a.data["starter_code"].clone()
    }

    fn pass(store: &mut Store, model: &CourseModel, id: &str, stdout: &str) {
        activities::submit(
            store,
            model,
            activities::Submission {
                module_id: "m2-data".into(),
                activity_id: id.into(),
                response: json!({"kind": "test_run", "results": [
                    {"id": "t1", "stdout": stdout, "stderr": "", "exit_code": 0,
                     "timed_out": false, "check_passed": null}
                ]}),
                hints_used: 0,
                started_at: T0.into(),
                runtime_meta: None,
            },
        )
        .unwrap();
    }

    #[test]
    fn code_carries_forward_from_the_step_before() {
        let model = fixture();
        let store = Store::open_in_memory(T0).unwrap();
        // Step 1 has its own starter code; step 2 continues from step 1's.
        assert_eq!(starter(&store, &model, "gb-1"), json!("# Grade Book\n"));
        assert_eq!(starter(&store, &model, "gb-2"), json!("# Grade Book\n"));

        activities::save_draft(
            &store,
            &model,
            "m2-data",
            "gb-1",
            "mark = input()\nprint(mark)",
        )
        .unwrap();
        assert_eq!(
            starter(&store, &model, "gb-2"),
            json!("mark = input()\nprint(mark)"),
            "step 2 starts from the learner's step 1 code"
        );
        // Step 1 itself still resets to its own starter code.
        assert_eq!(starter(&store, &model, "gb-1"), json!("# Grade Book\n"));

        activities::save_draft(&store, &model, "m2-data", "gb-2", "total").unwrap();
        let view = project(&store, &model).unwrap().unwrap();
        assert_eq!(view.latest_code.as_deref(), Some("total"));
    }

    #[test]
    fn the_project_must_be_finished_to_complete_the_course() {
        let model = fixture();
        let mut store = Store::open_in_memory(T0).unwrap();
        let view = project(&store, &model).unwrap().unwrap();
        assert_eq!(view.title, "Grade Book");
        assert_eq!(
            view.steps
                .iter()
                .map(|s| (s.step, s.activity_id.as_str()))
                .collect::<Vec<_>>(),
            [(1, "gb-1"), (2, "gb-2")]
        );
        assert!(view.steps.iter().all(|s| !s.unlocked && !s.passed));

        pass(&mut store, &model, "gb-1", "90");
        let view = project(&store, &model).unwrap().unwrap();
        assert_eq!(view.steps_passed, 1);
        let s = summary(&view);
        assert_eq!((s.steps_passed, s.steps_total, s.finished), (1, 2, false));

        pass(&mut store, &model, "gb-2", "170");
        let o = progression::course_outcome(&store, &model).unwrap();
        let p = o.project.unwrap();
        assert!(p.finished);
        // Modules are not complete yet, so neither is the course.
        assert!(!o.course_complete);
    }
}
