//! Completion and mastery (ADR-0007) and assessment totals.

use std::collections::BTreeSet;

use crate::params::Params;
use crate::score::Score;
use crate::xp::AttemptFacts;

/// Passed on at least `mastery_passes` attempts, at least one of them without hints.
pub fn activity_mastered(attempts: &[AttemptFacts], params: &Params) -> bool {
    let passes: Vec<&AttemptFacts> = attempts.iter().filter(|a| a.passed).collect();
    passes.len() >= params.mastery_passes && passes.iter().any(|a| a.hints_used == 0)
}

/// One assessment question's result: its points and the activity score (`None` = unanswered
/// or not self-reviewed, scored 0).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QuestionResult {
    pub points: u32,
    pub score: Option<Score>,
}

/// Assessment total: each question contributes `points × score/max`, in hundredths of a point
/// rounded down per question.
pub fn assessment_score(questions: &[QuestionResult]) -> Score {
    let max: u64 = questions.iter().map(|q| u64::from(q.points) * 100).sum();
    let earned: u64 = questions
        .iter()
        .map(|q| {
            q.score.map_or(0, |s| {
                u64::from(q.points) * 100 * u64::from(s.score) / u64::from(s.max)
            })
        })
        .sum();
    Score::new(
        earned.min(u64::from(u32::MAX)) as u32,
        max.min(u64::from(u32::MAX)) as u32,
    )
}

/// Inputs for module rules. Ids are activity ids within the module.
#[derive(Debug, Clone, Default)]
pub struct ModuleFacts<'a> {
    pub activity_ids: &'a [String],
    pub required_activities: &'a [String],
    /// 0–100 from `completion.minimum_assessment_score`.
    pub minimum_assessment_percent: u32,
    pub has_assessment: bool,
    /// Best non-voided assessment score.
    pub best_assessment: Option<Score>,
    pub passed: BTreeSet<&'a str>,
    pub mastered: BTreeSet<&'a str>,
}

/// Every required activity passed, and the best assessment meets the minimum. A module with no
/// assessment needs only its required activities.
pub fn module_complete(m: &ModuleFacts<'_>) -> bool {
    let activities_done = m
        .required_activities
        .iter()
        .all(|id| m.passed.contains(id.as_str()));
    let assessment_done = !m.has_assessment
        || m.best_assessment
            .is_some_and(|s| s.at_least_percent(m.minimum_assessment_percent));
    activities_done && assessment_done
}

/// Complete, and either every activity mastered or the best assessment ≥ the mastery threshold.
pub fn module_mastered(m: &ModuleFacts<'_>, params: &Params) -> bool {
    let all_mastered = !m.activity_ids.is_empty()
        && m.activity_ids
            .iter()
            .all(|id| m.mastered.contains(id.as_str()));
    let assessment_mastery = m
        .best_assessment
        .is_some_and(|s| s.at_least_percent(params.mastery_assessment_percent));
    module_complete(m) && (all_mastered || assessment_mastery)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::DEFAULT_PARAMS as P;

    fn pass(hints: u32) -> AttemptFacts {
        AttemptFacts {
            score: Some(Score::new(1, 1)),
            passed: true,
            hints_used: hints,
        }
    }
    fn fail() -> AttemptFacts {
        AttemptFacts {
            score: Some(Score::new(0, 1)),
            passed: false,
            hints_used: 0,
        }
    }

    #[test]
    fn activity_mastery() {
        assert!(!activity_mastered(&[pass(0)], &P));
        assert!(activity_mastered(&[pass(2), fail(), pass(0)], &P));
        assert!(
            !activity_mastered(&[pass(1), pass(1)], &P),
            "needs one hint-free pass"
        );
        assert!(!activity_mastered(&[fail(), fail(), pass(0)], &P));
    }

    #[test]
    fn assessment_weighting() {
        let q = |points, s: Option<(u32, u32)>| QuestionResult {
            points,
            score: s.map(|(a, b)| Score::new(a, b)),
        };
        let total = assessment_score(&[q(10, Some((1, 1))), q(10, Some((1, 3))), q(5, None)]);
        assert_eq!(total, Score::new(1333, 2500));
        assert!(!total.at_least_percent(70));
        assert_eq!(
            assessment_score(&[q(1, Some((1, 1)))]),
            Score::new(100, 100)
        );
    }

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn module_rules() {
        let all = ids(&["a", "b", "c"]);
        let required = ids(&["a", "b"]);
        let mut m = ModuleFacts {
            activity_ids: &all,
            required_activities: &required,
            minimum_assessment_percent: 70,
            has_assessment: true,
            best_assessment: Some(Score::new(80, 100)),
            passed: ["a"].into(),
            mastered: BTreeSet::new(),
        };
        assert!(!module_complete(&m));
        m.passed.insert("b");
        assert!(module_complete(&m));
        assert!(!module_mastered(&m, &P));
        m.best_assessment = Some(Score::new(90, 100));
        assert!(module_mastered(&m, &P));
        m.best_assessment = Some(Score::new(80, 100));
        m.mastered = ["a", "b", "c"].into();
        assert!(module_mastered(&m, &P));
        m.best_assessment = Some(Score::new(60, 100));
        assert!(!module_complete(&m));
        assert!(!module_mastered(&m, &P), "mastery requires completion");
        m.best_assessment = None;
        assert!(!module_complete(&m), "assessment not taken");
        m.has_assessment = false;
        assert!(module_complete(&m));
    }
}
