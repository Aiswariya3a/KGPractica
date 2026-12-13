# ADR-0008: Optional timed assessments with accommodations

**Status:** Accepted  
**Date:** 2026-12-13

## Context

The assessment schema had `attempt_limit` but no time limit, while `DESIGN.md` discussed time
limits and accommodations.

## Decision

- Assessments may declare `time_limit_minutes`: a positive integer, or `null`/absent for untimed
  (the default and recommendation).
- Learners set a **time accommodation multiplier** in Settings → Accessibility:
  1.0 (default), 1.25, 1.5, 2.0, or "No time limit". The effective limit is
  `time_limit_minutes × multiplier`. The chosen multiplier is recorded on the attempt and included
  in the snapshot, so trainers can see it.
- Before starting, the assessment intro shows the effective time limit. During the attempt the
  remaining time is visible, announced to assistive technology at 5 minutes and 1 minute left,
  and respects reduced-motion settings.
- On expiry, the attempt is submitted with the answers given so far, and the learner sees the
  review summary. Unanswered items score 0.
- The timer measures wall-clock time from the start of the attempt; closing the app does not
  pause it.
- The app does not claim the timer is tamper-proof (students control their machines).

## Consequences

- `assessment.schema.json` gains `time_limit_minutes`.
- Timer behavior needs component tests (start, warnings, expiry, accommodation) and keyboard/screen
  reader checks.
