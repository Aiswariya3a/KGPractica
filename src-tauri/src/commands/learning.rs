//! Optional practice estimates. Never used to award marks or unlock content.
use crate::{
    error::{AppError, AppResult, ErrorCode},
    services::levels::{LevelState, course_path},
    state::AppState,
};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use tauri::State;
use ts_rs::TS;

#[derive(Serialize, TS)]
#[ts(export)]
pub struct PracticeInsight {
    module: String,
    title: String,
    activity: String,
    label: String,
    review: bool,
    attempts: u32,
    correct: u32,
    estimate: Option<u32>,
}
#[derive(Serialize, TS)]
#[ts(export)]
pub struct LearningView {
    enabled: bool,
    insights: Vec<PracticeInsight>,
}

struct Model {
    p: f64,
    rating: f64,
    n: u32,
    correct: u32,
}
impl Model {
    fn new() -> Self {
        Self {
            p: 0.25,
            rating: 1000.,
            n: 0,
            correct: 0,
        }
    }
    fn observe(&mut self, pass: bool, difficulty: f64) {
        // BKT with slip=.1, guess=.2, transition=.12. Pilot priors, not calibrated grades.
        let (known, unknown) = if pass { (0.9, 0.2) } else { (0.1, 0.8) };
        let posterior = self.p * known / (self.p * known + (1. - self.p) * unknown);
        self.p = posterior + (1. - posterior) * 0.12;
        let expected = 1. / (1. + 10f64.powf((difficulty - self.rating) / 400.));
        self.rating += 32. * (u32::from(pass) as f64 - expected);
        self.n += 1;
        self.correct += u32::from(pass);
    }
}
fn difficulty(index: usize) -> f64 {
    900. + index.min(12) as f64 * 35.
}

#[tauri::command]
pub async fn learning_view(
    state: State<'_, AppState>,
    content_id: String,
    action: String,
) -> AppResult<LearningView> {
    if content_id.is_empty()
        || content_id.len() > 128
        || !matches!(action.as_str(), "read" | "enable" | "disable" | "reset")
    {
        return Err(AppError::new(
            ErrorCode::InvalidArgument,
            "Choose a valid course and practice action",
        ));
    }
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let model = state
            .models
            .get(state.store_mutex()?, &state.paths, &content_id)?;
        let store = state.store()?;
        let key = format!("learning:{content_id}");
        let reset = format!("learning-since:{content_id}");
        match action.as_str() {
            "enable" | "disable" => store.set_setting(&key, &action)?,
            "reset" => store.set_setting(&reset, &store.evidence_cutoff()?.to_string())?,
            _ => (),
        }
        let enabled = store.setting(&key)?.as_deref() != Some("disable");
        let mut result = LearningView {
            enabled,
            insights: vec![],
        };
        if !enabled {
            return Ok(result);
        }
        let after = store
            .setting(&reset)?
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);
        let events = store.practice_evidence(&content_id, after)?;
        if events.is_empty() {
            return Ok(result);
        }
        let path = course_path(&store, &model)?;
        let mut by_module = HashMap::new();
        for e in &events {
            by_module
                .entry(e.module.as_str())
                .or_insert_with(Vec::new)
                .push(e);
        }
        for (m, source) in path
            .modules
            .iter()
            .zip(crate::services::levels::modules_in_order(&model))
        {
            if !m.unlocked {
                continue;
            }
            let Some(events) = by_module.get(m.module_id.as_str()) else {
                continue;
            };
            let versions: HashMap<_, _> = source
                .activities
                .iter()
                .map(|a| (a.id.as_str(), a.version))
                .collect();
            let items: HashMap<_, _> = m
                .levels
                .iter()
                .enumerate()
                .filter(|(_, l)| l.state != LevelState::Locked)
                .map(|(i, l)| (l.activity_id.as_str(), i))
                .collect();
            let rating = |index: usize| {
                source.levels[index]
                    .practice_rating
                    .map(f64::from)
                    .unwrap_or_else(|| difficulty(index))
            };
            let mut groups = std::collections::BTreeMap::new();
            for e in events {
                if let Some(&i) = items.get(e.activity.as_str()) {
                    groups
                        .entry(source.levels[i].primary_skill.as_deref())
                        .or_insert_with(Vec::new)
                        .push(*e);
                }
            }
            for (skill, events) in groups {
                let mut profile = Model::new();
                let mut seen = HashSet::new();
                let mut missed = HashSet::new();
                for e in events {
                    let id = e.activity.as_str();
                    if versions.get(id) != Some(&e.version) {
                        continue;
                    }
                    if let Some(&i) = items.get(id) {
                        if !seen.insert(id) {
                            if e.passed {
                                missed.remove(id);
                            }
                            continue;
                        }
                        profile.observe(e.passed, rating(i));
                        if !e.passed {
                            missed.insert(id);
                        }
                    }
                }
                if profile.n == 0 {
                    continue;
                }
                let Some((_, level)) = m
                    .levels
                    .iter()
                    .enumerate()
                    .filter(|(_, l)| seen.contains(l.activity_id.as_str()))
                    .min_by_key(|(i, l)| {
                        (
                            !missed.contains(l.activity_id.as_str()),
                            (rating(*i) - profile.rating).abs() as u32,
                        )
                    })
                else {
                    continue;
                };
                result.insights.push(PracticeInsight {
                    module: m.module_id.clone(),
                    title: skill
                        .and_then(|id| model.course.skills.iter().find(|s| s.id == id))
                        .map(|s| s.title.clone())
                        .unwrap_or_else(|| m.title.clone()),
                    activity: level.activity_id.clone(),
                    label: level
                        .title
                        .clone()
                        .unwrap_or_else(|| format!("Level {}", level.number)),
                    review: !missed.is_empty(),
                    attempts: profile.n,
                    correct: profile.correct,
                    estimate: (profile.n >= 3).then_some((profile.p * 100.).round() as u32),
                });
            }
        }
        result
            .insights
            .sort_by_key(|i| (!i.review, i.estimate.unwrap_or(50)));
        Ok(result)
    })
    .await
    .map_err(|_| AppError::new(ErrorCode::Internal, "Practice history could not be read"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn evidence_changes_estimates() {
        let mut m = Model::new();
        m.observe(false, 900.);
        assert!(m.p < 0.25 && m.rating < 1000.);
        for _ in 0..8 {
            m.observe(true, 1100.);
        }
        assert!(m.p > 0.9 && m.p <= 1. && m.rating > 1000.);
    }
}
