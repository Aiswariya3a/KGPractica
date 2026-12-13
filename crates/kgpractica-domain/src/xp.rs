//! XP rules (ADR-0007, parameters in ADR-0013). Integer arithmetic, rounding down.

use serde::Serialize;
use ts_rs::TS;

use crate::params::Params;
use crate::score::Score;

/// One earlier or new attempt on an activity, as XP rules see it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AttemptFacts {
    /// `None` for a review activity still awaiting its self-review.
    pub score: Option<Score>,
    /// Pass by score, or a completed self-review for review activities (ADR-0005).
    pub passed: bool,
    pub hints_used: u32,
}

impl AttemptFacts {
    fn is_full(&self) -> bool {
        self.score.is_some_and(|s| s.is_full())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum XpReason {
    FirstPass,
    ImprovementBonus,
    ModuleCompletion,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct XpAward {
    pub reason: XpReason,
    pub amount: u32,
}

/// Base XP per activity: the module's `xp_reward` split equally, rounded down.
pub fn base_xp(module_xp: u32, activity_count: usize) -> u32 {
    if activity_count == 0 {
        0
    } else {
        module_xp / activity_count as u32
    }
}

/// XP for completing the module: the remainder of the equal split.
pub fn module_completion_xp(module_xp: u32, activity_count: usize) -> u32 {
    module_xp - base_xp(module_xp, activity_count) * activity_count as u32
}

/// Hint multiplier in percent: 100 − penalty × hints, never below the floor.
pub fn hint_multiplier_percent(hints_used: u32, params: &Params) -> u32 {
    100u32
        .saturating_sub(params.hint_penalty_percent.saturating_mul(hints_used))
        .max(params.hint_floor_percent)
}

/// XP earned by `new`, given the earlier attempts on the same activity (oldest first).
/// Attempts voided under ADR-0014 must be left out of `previous` by the caller.
pub fn attempt_xp(
    previous: &[AttemptFacts],
    new: &AttemptFacts,
    base: u32,
    params: &Params,
) -> Vec<XpAward> {
    if !new.passed {
        return Vec::new();
    }
    let passed_before = previous.iter().any(|a| a.passed);
    if !passed_before {
        let amount = base * hint_multiplier_percent(new.hints_used, params) / 100;
        return vec![XpAward {
            reason: XpReason::FirstPass,
            amount,
        }];
    }
    let full_before = previous.iter().any(AttemptFacts::is_full);
    if new.is_full() && !full_before {
        let amount = base * params.improvement_bonus_percent / 100;
        return vec![XpAward {
            reason: XpReason::ImprovementBonus,
            amount,
        }];
    }
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::DEFAULT_PARAMS as P;

    fn att(score: u32, max: u32, hints: u32) -> AttemptFacts {
        let s = Score::new(score, max);
        AttemptFacts {
            score: Some(s),
            passed: s.passes(&P),
            hints_used: hints,
        }
    }

    #[test]
    fn equal_split_with_remainder() {
        assert_eq!(base_xp(100, 3), 33);
        assert_eq!(module_completion_xp(100, 3), 1);
        assert_eq!(base_xp(100, 0), 0);
        assert_eq!(module_completion_xp(100, 0), 100);
        assert_eq!(module_completion_xp(90, 3), 0);
    }

    #[test]
    fn hint_multiplier_has_floor() {
        let table = [(0, 100), (1, 90), (3, 70), (5, 50), (6, 50), (u32::MAX, 50)];
        for (hints, pct) in table {
            assert_eq!(hint_multiplier_percent(hints, &P), pct, "{hints} hints");
        }
    }

    #[test]
    fn first_pass_with_hints() {
        assert_eq!(
            attempt_xp(&[], &att(10, 10, 0), 33, &P),
            vec![XpAward {
                reason: XpReason::FirstPass,
                amount: 33
            }]
        );
        assert_eq!(
            attempt_xp(&[], &att(8, 10, 2), 33, &P),
            vec![XpAward {
                reason: XpReason::FirstPass,
                amount: 26
            }]
        );
        assert_eq!(
            attempt_xp(&[], &att(6, 10, 0), 33, &P),
            vec![],
            "fail earns nothing"
        );
        // A pass after failures is still the first pass.
        assert_eq!(
            attempt_xp(&[att(2, 10, 0)], &att(7, 10, 9), 40, &P)[0].amount,
            20
        );
    }

    #[test]
    fn improvement_bonus_only_once() {
        let history = [att(7, 10, 0)];
        let bonus = attempt_xp(&history, &att(10, 10, 3), 33, &P);
        assert_eq!(
            bonus,
            vec![XpAward {
                reason: XpReason::ImprovementBonus,
                amount: 6
            }]
        );
        let history = [att(7, 10, 0), att(10, 10, 0)];
        assert_eq!(attempt_xp(&history, &att(10, 10, 0), 33, &P), vec![]);
    }

    #[test]
    fn no_bonus_when_first_pass_was_full_and_no_xp_for_repeats() {
        assert_eq!(
            attempt_xp(&[att(10, 10, 0)], &att(10, 10, 0), 33, &P),
            vec![]
        );
        assert_eq!(attempt_xp(&[att(8, 10, 0)], &att(9, 10, 0), 33, &P), vec![]);
        assert_eq!(attempt_xp(&[att(8, 10, 0)], &att(3, 10, 0), 33, &P), vec![]);
    }

    #[test]
    fn self_reviewed_attempt_counts_as_pass() {
        let reviewed = AttemptFacts {
            score: Some(Score::new(1, 4)),
            passed: true,
            hints_used: 1,
        };
        assert_eq!(attempt_xp(&[], &reviewed, 20, &P)[0].amount, 18);
        let pending = AttemptFacts {
            score: None,
            passed: false,
            hints_used: 0,
        };
        assert_eq!(attempt_xp(&[], &pending, 20, &P), vec![]);
    }
}
