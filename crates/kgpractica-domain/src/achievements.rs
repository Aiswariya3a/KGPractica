//! Course-neutral achievement catalogue (DESIGN §4 Achievements, ADR-0007). Badges reward
//! learning behaviour, never punish breaks (no streak that resets), and are never revoked.

use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum AchievementId {
    FirstSteps,
    IndependentThinker,
    Improver,
    FirstMastery,
    ModuleComplete,
    ModuleMastered,
    CourseComplete,
    ThreeLearningDays,
    TenLearningDays,
    ThirtyLearningDays,
}

pub struct AchievementInfo {
    pub id: AchievementId,
    pub title: &'static str,
    /// The behaviour that earns it, shown before it is earned.
    pub how_to_earn: &'static str,
}

pub const CATALOGUE: &[AchievementInfo] = &[
    AchievementInfo {
        id: AchievementId::FirstSteps,
        title: "First steps",
        how_to_earn: "Pass your first activity.",
    },
    AchievementInfo {
        id: AchievementId::IndependentThinker,
        title: "Independent thinker",
        how_to_earn: "Pass 10 activities without using hints.",
    },
    AchievementInfo {
        id: AchievementId::Improver,
        title: "Improver",
        how_to_earn: "Go back to an activity you passed and reach a full score.",
    },
    AchievementInfo {
        id: AchievementId::FirstMastery,
        title: "Practice makes progress",
        how_to_earn: "Master an activity: pass it twice, at least once without hints.",
    },
    AchievementInfo {
        id: AchievementId::ModuleComplete,
        title: "Module complete",
        how_to_earn: "Complete a module.",
    },
    AchievementInfo {
        id: AchievementId::ModuleMastered,
        title: "Module mastered",
        how_to_earn: "Master a module: master all its activities, or score 90% or more in its assessment.",
    },
    AchievementInfo {
        id: AchievementId::CourseComplete,
        title: "Course complete",
        how_to_earn: "Complete every module.",
    },
    AchievementInfo {
        id: AchievementId::ThreeLearningDays,
        title: "Getting started",
        how_to_earn: "Learn on 3 different days. Breaks never reset this.",
    },
    AchievementInfo {
        id: AchievementId::TenLearningDays,
        title: "Regular learner",
        how_to_earn: "Learn on 10 different days. Breaks never reset this.",
    },
    AchievementInfo {
        id: AchievementId::ThirtyLearningDays,
        title: "Dedicated learner",
        how_to_earn: "Learn on 30 different days. Breaks never reset this.",
    },
];

/// Counts derived from non-voided progress.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ProgressCounts {
    pub passed_activities: u32,
    pub hint_free_passed_activities: u32,
    pub improvements: u32,
    pub mastered_activities: u32,
    pub completed_modules: u32,
    pub mastered_modules: u32,
    pub total_modules: u32,
    /// Distinct local calendar days with at least one attempt.
    pub learning_days: u32,
}

/// Every achievement the counts qualify for, in catalogue order. The store awards the ones
/// not yet recorded and never removes any.
pub fn qualifying(c: &ProgressCounts) -> Vec<AchievementId> {
    use AchievementId::*;
    let rules = [
        (FirstSteps, c.passed_activities >= 1),
        (IndependentThinker, c.hint_free_passed_activities >= 10),
        (Improver, c.improvements >= 1),
        (FirstMastery, c.mastered_activities >= 1),
        (ModuleComplete, c.completed_modules >= 1),
        (ModuleMastered, c.mastered_modules >= 1),
        (
            CourseComplete,
            c.total_modules > 0 && c.completed_modules >= c.total_modules,
        ),
        (ThreeLearningDays, c.learning_days >= 3),
        (TenLearningDays, c.learning_days >= 10),
        (ThirtyLearningDays, c.learning_days >= 30),
    ];
    rules
        .into_iter()
        .filter(|(_, ok)| *ok)
        .map(|(id, _)| id)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalogue_covers_every_id_once() {
        let ids: std::collections::BTreeSet<_> = CATALOGUE.iter().map(|a| a.id).collect();
        assert_eq!(ids.len(), CATALOGUE.len());
        let everything = ProgressCounts {
            passed_activities: 99,
            hint_free_passed_activities: 99,
            improvements: 1,
            mastered_activities: 1,
            completed_modules: 2,
            mastered_modules: 1,
            total_modules: 2,
            learning_days: 30,
        };
        assert_eq!(qualifying(&everything).len(), CATALOGUE.len());
    }

    #[test]
    fn thresholds() {
        assert!(qualifying(&ProgressCounts::default()).is_empty());
        let c = ProgressCounts {
            passed_activities: 1,
            learning_days: 3,
            total_modules: 4,
            completed_modules: 3,
            ..Default::default()
        };
        assert_eq!(
            qualifying(&c),
            vec![
                AchievementId::FirstSteps,
                AchievementId::ModuleComplete,
                AchievementId::ThreeLearningDays
            ]
        );
    }
}
