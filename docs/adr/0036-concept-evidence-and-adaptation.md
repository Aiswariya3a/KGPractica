# 0036 - Concept evidence and weakness-driven practice

Accepted as an incremental pilot improvement to ADR-0035. No new course schema,
assessment scoring, progression, submission payload, hosted service, or data collection.

## Learner

- Group distinct unlocked current-version scored, unaided, non-void practice exercises by
  their author-declared primary skill across modules. Untagged exercises are grouped within
  their module, not attributed to an inferred skill. The existing bounded 512-observation
  window, reset and opt-out apply.
- A topic needs practice when at least two distinct exercises have a latest independent miss.
  One repeatedly missed exercise suggests review but is insufficient to establish a concept
  weakness. A topic with at least two distinct latest independent passes and no unresolved
  miss shows independent passes; an observed miss followed by a pass is improvement evidence.
  Other topics have limited evidence. These labels are descriptive, not calibrated mastery
  predictions, and do not change the existing mastery/XP rules.
- Where a primary skill has an unresolved miss, prefer a different, as-yet unobserved
  current/open exercise carrying that skill, if one exists. Retain retry and reinforcement
  suggestions. Select at most four suggestions, with weakness-driven practice ahead of
  ordinary new practice. Existing Elo estimates rank available candidate difficulty.
  No locked exercises are opened and no exercise is generated.
- My skills shows latest independent passes across distinct tasks and recovery counts.
  A same-skill exercise is a transfer opportunity, not proof of equivalent difficulty or
  mastery; the existing course-author metadata is a prerequisite.

## Trainer

- Derive concept summaries from the existing authorized submitted results and explicitly
  declared primary skills in source course/module metadata already fetched for the gradebook.
  Course version must match, the student record must be readable, and the task must have
  a recorded numeric result. Untagged, missing, locked and older-version data are excluded.
- Two distinct attempted unpassed tasks tagged with the same skill are shown as a concept
  needing practice; two distinct passed tasks and no recorded attempted unpassed tasks are
  shown as passing evidence. These are submitted task results, not necessarily independent
  attempts. Both are limited to three examples in the student view; the practice support
  filter also recognizes concept weakness supported by multiple distinct unpassed tasks.
- No new student data is exported or uploaded. No automated human mentoring prescriptions,
  scheduled revision, mandatory prediction, or adaptive debugging feature is introduced.

## Validation

Unit tests cover cross-module concept grouping, repeated attempts versus distinct tasks,
recovery, unlocked candidates, stale versions and course paths. Component tests cover
the evidence labels, targeted links and submitted data exclusions. Pilot validation remains
necessary before treating the labels as educationally validated diagnoses. More granular
mistake types require explicit author-provided diagnostic metadata under a separate
backward-compatible design decision.
