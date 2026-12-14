//! Progression and assessment commands (ADR-0007, ADR-0008). Times come from the app's clock.

use serde_json::Value;
use tauri::State;

use crate::clock;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::assessments::{
    self, AnswerRef, AssessmentResult, AssessmentView, SavedAnswer, SessionView,
};
use crate::services::levels;
use crate::services::progression::{self, CourseOutcome, CourseProgress};
use crate::state::AppState;

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::new(ErrorCode::Internal, "the operation was interrupted"))?
}

#[tauri::command]
pub async fn get_course_progress(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<CourseProgress> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        progression::course_progress(&*state.store()?, &model)
    })
    .await
}

/// The course outcome and the learner's skills (ADR-0020).
#[tauri::command]
pub async fn get_course_outcome(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<CourseOutcome> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        progression::course_outcome(&*state.store()?, &model)
    })
    .await
}

/// The guided project and the learner's progress through it (ADR-0022); `None` without one.
#[tauri::command]
pub async fn get_project(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<Option<crate::services::projects::ProjectView>> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        crate::services::projects::project(&*state.store()?, &model)
    })
    .await
}

/// The level-by-level path through the course (ADR-0025).
#[tauri::command]
pub async fn get_course_path(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<levels::CoursePath> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        levels::course_path(&*state.store()?, &model)
    })
    .await
}

/// One level's story and Learn card.
#[tauri::command]
pub async fn get_level_card(
    state: State<'_, AppState>,
    content_id: String,
    module_id: String,
    activity_id: String,
) -> AppResult<levels::LevelCard> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        levels::level_card(&model, &module_id, &activity_id)
    })
    .await
}

/// The placement test's questions, without answer keys (ADR-0026).
#[tauri::command]
pub async fn get_placement(
    state: State<'_, AppState>,
    content_id: String,
) -> AppResult<Vec<levels::PlacementQuestionView>> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        levels::placement_questions(&model)
    })
    .await
}

/// Scores the placement test once and records where the learner starts.
#[tauri::command]
pub async fn submit_placement(
    state: State<'_, AppState>,
    content_id: String,
    answers: Vec<levels::PlacementAnswer>,
) -> AppResult<levels::PlacementResult> {
    if answers.len() > 40 {
        return Err(AppError::new(
            ErrorCode::InvalidArgument,
            "too many placement answers",
        ));
    }
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        levels::submit_placement(&*state.store()?, &model, answers)
    })
    .await
}

#[tauri::command]
pub async fn get_assessment(
    state: State<'_, AppState>,
    content_id: String,
    module_id: String,
) -> AppResult<AssessmentView> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        assessments::view(
            &mut *state.store()?,
            &model,
            &module_id,
            &clock::now_rfc3339(),
        )
    })
    .await
}

#[tauri::command]
pub async fn start_assessment(
    state: State<'_, AppState>,
    content_id: String,
    module_id: String,
) -> AppResult<SessionView> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        assessments::start(
            &mut *state.store()?,
            &model,
            &module_id,
            &clock::now_rfc3339(),
        )
    })
    .await
}

#[tauri::command]
pub async fn save_assessment_answer(
    state: State<'_, AppState>,
    content_id: String,
    module_id: String,
    session_id: i64,
    activity_id: String,
    response: Value,
) -> AppResult<SavedAnswer> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        assessments::save_answer(
            &mut *state.store()?,
            &model,
            &module_id,
            session_id,
            &activity_id,
            response,
            &clock::now_rfc3339(),
        )
    })
    .await
}

#[tauri::command]
pub async fn review_assessment_answer(
    state: State<'_, AppState>,
    content_id: String,
    module_id: String,
    session_id: i64,
    activity_id: String,
    attempt_id: i64,
    met: Vec<String>,
) -> AppResult<()> {
    if met.len() > 20 {
        return Err(AppError::new(
            ErrorCode::InvalidArgument,
            "too many rubric criteria",
        ));
    }
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        assessments::self_review(
            &mut *state.store()?,
            &model,
            AnswerRef {
                module_id: &module_id,
                session_id,
                activity_id: &activity_id,
                attempt_id,
            },
            &met,
            &clock::now_rfc3339(),
        )
    })
    .await
}

#[tauri::command]
pub async fn finish_assessment(
    state: State<'_, AppState>,
    content_id: String,
    module_id: String,
    session_id: i64,
) -> AppResult<AssessmentResult> {
    let state = state.inner().clone();
    blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        assessments::finish(
            &mut *state.store()?,
            &model,
            &module_id,
            session_id,
            &clock::now_rfc3339(),
        )
    })
    .await
}

/// The time accommodation: "100", "125", "150", "200" or "none" (ADR-0008).
#[tauri::command]
pub fn get_accommodation(state: State<'_, AppState>) -> AppResult<String> {
    Ok(match assessments::accommodation(&*state.store()?)? {
        Some(percent) => percent.to_string(),
        None => "none".to_owned(),
    })
}

/// Sets the time accommodation. A change is sealed for each course's trainer (ADR-0012); it is
/// never a consequence.
#[tauri::command]
pub fn set_accommodation(state: State<'_, AppState>, value: String) -> AppResult<()> {
    let (before, courses) = {
        let store = state.store()?;
        let before = store
            .setting("accommodation")?
            .unwrap_or_else(|| "100".to_owned());
        assessments::set_accommodation(&store, &value)?;
        (before, store.installed_courses()?)
    };
    if before == value {
        return Ok(());
    }
    let at = crate::clock::now_rfc3339();
    for course in courses {
        let Ok(model) = state
            .models
            .get(state.store_mutex()?, &state.paths, &course.content_id)
        else {
            continue;
        };
        let sealer = crate::services::integrity::Sealer::new(&model.manifest.trainer_recipients);
        sealer.seal(
            &*state.store()?,
            &course.content_id,
            serde_json::json!({"type": "accommodation_changed", "from": before, "to": value}),
            &at,
        )?;
    }
    Ok(())
}
