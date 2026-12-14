# ADR-0005: Review of short-answer and practical-task activities

**Status:** Accepted  
**Date:** 2026-12-13

## Context

`short-answer` and `practical-task` activities cannot be scored objectively. Their results have
status `needs_review`, but there is no trainer dashboard and no remote control
(AGENTS.md invariant 6).

## Decision

- **Learner self-review in the app.** After submitting a response, the learner rates it against
  the activity's rubric (each criterion: met / not met). The self-review is stored with the attempt.
- The activity counts as complete for progression once the self-review is done. The attempt keeps
  the `needs_review` status, labelled "Checked by you. Your trainer will look at it too." in the UI (plain wording, 2026-12-14; it is never shown as a trainer grade).
- **Trainer review happens outside the app**, by reading the learner's `submissions/` folder in
  their GitHub fork. Nothing flows back into the app in the MVP.
- Self-reviewed scores count towards XP (ADR-0007) but are shown separately from objective scores
  in assessment summaries.

## Consequences

- No trainer-feedback schema or pull flow is needed for the MVP.
- Self-review is honest-by-default, not verified; the UI must not present it as a trainer grade.
