//! KGPractica learning rules as pure functions: scoring, XP, mastery, achievements, and the
//! hash-chained attempt log. No I/O and no clock: callers pass in everything, so every rule is
//! unit-testable (AGENTS.md: XP, mastery, and hint rules are computed only by the application
//! service; ADR-0007).

pub mod achievements;
pub mod compare;
pub mod hashchain;
pub mod mastery;
pub mod params;
pub mod score;
pub mod scoring;
pub mod xp;
