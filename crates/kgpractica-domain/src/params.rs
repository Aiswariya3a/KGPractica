//! Tunable learning parameters (ADR-0007, confirmed in ADR-0013). Percentages are integers so
//! rules never depend on floating-point rounding. Changing a value requires a new ADR.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Params {
    /// An attempt passes when `score / max_score >= pass_percent / 100`.
    pub pass_percent: u32,
    /// One-time bonus when first reaching a full score after a below-full pass.
    pub improvement_bonus_percent: u32,
    /// XP multiplier reduction per hint used.
    pub hint_penalty_percent: u32,
    /// The XP multiplier never drops below this.
    pub hint_floor_percent: u32,
    /// Best assessment score that makes a completed module mastered.
    pub mastery_assessment_percent: u32,
    /// Passing attempts needed for an activity to be mastered (at least one without hints).
    pub mastery_passes: usize,
}

pub const DEFAULT_PARAMS: Params = Params {
    pass_percent: 70,
    improvement_bonus_percent: 20,
    hint_penalty_percent: 10,
    hint_floor_percent: 50,
    mastery_assessment_percent: 90,
    mastery_passes: 2,
};

impl Default for Params {
    fn default() -> Self {
        DEFAULT_PARAMS
    }
}
