//! The learner's name and register number (ADR-0021), asked once at first setup.

use tauri::State;

use kgpractica_store::profile::StudentProfile;

use crate::error::AppResult;
use crate::services::profile::{self, RegisterFormat, StudentProfileView};
use crate::state::AppState;

#[tauri::command]
pub fn get_student_profile(state: State<'_, AppState>) -> AppResult<StudentProfileView> {
    Ok(StudentProfileView {
        profile: state.store()?.student_profile()?,
        register_example: RegisterFormat::from_build().example,
    })
}

/// Checks and records the details. A correction adds a new row; the old one is kept, and both
/// are in the next submission.
#[tauri::command]
pub fn set_student_profile(
    state: State<'_, AppState>,
    name: String,
    register_number: String,
) -> AppResult<StudentProfile> {
    let name = profile::normalize_name(&name)?;
    let register_number = RegisterFormat::from_build().normalize(&register_number)?;
    Ok(state.store()?.record_student_profile(
        &name,
        &register_number,
        &crate::clock::now_rfc3339(),
    )?)
}
