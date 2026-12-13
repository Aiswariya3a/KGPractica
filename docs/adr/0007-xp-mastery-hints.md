# ADR-0007: XP, mastery, and hint rules

**Status:** Accepted  
**Date:** 2026-12-13

## Context

`AGENTS.md` and `DESIGN.md` require documented, consistent, unit-tested XP rules that reward
mastery and do not reward replaying trivial actions. None were defined.

## Decision

All XP is calculated by the application service from persisted attempts, never by a renderer.

### Activity XP

- **Base XP** of an activity = the module's `xp_reward` divided equally among the module's
  activities, rounded down. Any remainder is added to the module-completion award.
- An attempt **passes** when `score / max_score ≥ pass ratio` (default 0.7). For `needs_review`
  activities, a completed self-review counts as a pass (ADR-0005).
- **First pass:** award `base XP × hint multiplier`.
- **Improvement bonus:** awarded once, when the learner first reaches a full score on an activity
  they had passed below full score: `improvement bonus ratio × base XP`.
- **Repeats** at the same or a lower score award **0 XP**.
- XP is never removed once awarded.

### Hints

- Each hint used in an attempt reduces that attempt's XP multiplier by the hint penalty
  (default 10 %), down to a floor (default 50 %).
- The cost is shown **before** the learner reveals the hint.
- Hints do **not** change the score or pass/fail; they only affect XP. Hint use is recorded on
  the attempt.

### Module completion and mastery

- **Module complete:** every `completion.required_activities` entry has a passing attempt and the
  best assessment score ≥ `completion.minimum_assessment_score`. Awards the module-completion
  remainder plus the module completion milestone.
- **Activity mastered:** passed on at least 2 separate attempts, with at least one without hints.
- **Module mastered:** module complete, and either all its activities mastered or best assessment
  score ≥ the mastery threshold (default 90 %).

### Default parameters (tunable, app-wide in v1)

| Parameter | Default |
|---|---|
| Pass ratio | 0.7 |
| Improvement bonus ratio | 0.2 |
| Hint penalty per hint | 10 % |
| Hint multiplier floor | 50 % |
| Module mastery assessment threshold | 90 % |

## Consequences

- Every rule above is a pure function of the attempt history and must be unit-tested.
- The Achievements screen explains these rules in plain language.
- Changing a parameter later requires an ADR; previously awarded XP is not recalculated downwards.
