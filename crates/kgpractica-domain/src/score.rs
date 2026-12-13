//! Normalized scores (`score` out of `max`) with exact integer comparisons.

use serde::Serialize;
use ts_rs::TS;

use crate::params::Params;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Score {
    pub score: u32,
    pub max: u32,
}

impl Score {
    /// Builds a score, clamping `score` to `max`. A zero `max` is treated as 0/1.
    pub fn new(score: u32, max: u32) -> Self {
        let max = max.max(1);
        Self {
            score: score.min(max),
            max,
        }
    }

    pub fn is_full(&self) -> bool {
        self.score == self.max
    }

    /// `score / max >= percent / 100`, computed exactly.
    pub fn at_least_percent(&self, percent: u32) -> bool {
        u64::from(self.score) * 100 >= u64::from(percent) * u64::from(self.max)
    }

    pub fn passes(&self, params: &Params) -> bool {
        self.at_least_percent(params.pass_percent)
    }

    /// Score in basis points (0..=10_000), rounded down.
    pub fn basis_points(&self) -> u32 {
        (u64::from(self.score) * 10_000 / u64::from(self.max)) as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::DEFAULT_PARAMS;

    #[test]
    fn exact_pass_threshold() {
        assert!(Score::new(7, 10).passes(&DEFAULT_PARAMS));
        assert!(!Score::new(69, 100).passes(&DEFAULT_PARAMS));
        assert!(Score::new(70, 100).passes(&DEFAULT_PARAMS));
        // 2/3 = 66.7 % fails; 7/9 = 77.8 % passes.
        assert!(!Score::new(2, 3).passes(&DEFAULT_PARAMS));
        assert!(Score::new(7, 9).passes(&DEFAULT_PARAMS));
    }

    #[test]
    fn clamps_and_guards() {
        assert_eq!(Score::new(12, 10), Score { score: 10, max: 10 });
        assert_eq!(Score::new(0, 0), Score { score: 0, max: 1 });
        assert_eq!(Score::new(1, 3).basis_points(), 3333);
    }
}
