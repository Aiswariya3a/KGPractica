# ADR-0003: Student snapshots in a reserved `submissions/` folder

**Status:** Accepted  
**Date:** 2026-12-13  
**Revised:** 2026-12-13 by ADR-0009 (snapshot contents and integrity)

## Context

Progress snapshots are committed to the student's fork, which also contains the course
content. No location or format was defined, so the rule "content updates never overwrite
learner files" could not be enforced.

## Decision

- The top-level folder `submissions/` is reserved for learner data in every course repository.
- Course content validation **fails** if the canonical course repository contains anything
  under `submissions/` (a `.gitkeep` is not permitted either; the app creates the folder).
- Content updates never create, modify, or delete files under `submissions/`. A course update
  that would touch that path is refused.
- The app writes only under `submissions/` when creating a snapshot commit. It never commits
  changes to course files on the learner's behalf.
- Snapshot layout (v1):

  ```text
  submissions/
  ├── snapshot.json       # summary + chain fields, validated by snapshot.schema.json
  ├── attempts.jsonl      # append-only, hash-chained attempt events (attempt-event.schema.json)
  ├── student.json        # name and register number, with corrections (ADR-0021)
  ├── outcome.json        # course goal, skill states, checkpoints (ADR-0020)
  ├── placement.json      # placement test result, once taken (ADR-0026)
  ├── project/<id>/…      # the learner's guided-project folder (ADR-0022)
  └── work/
      └── <module-id>/<activity-id>.<ext>   # learner-authored code / answers where relevant
  ```

- `snapshot.json` contains: `snapshot_schema_version`, `snapshot_id`, `installation_id`,
  `app_version`, `content_id`, `content_version`, course commit hash, generated timestamp,
  `log_head_hash`, `previous_snapshot_hash`, `previous_commit`, and display summaries
  (per-module progress, per-activity best result and attempt counts, XP total, achievements).
  Summary scores are display values only; checks re-score from responses (ADR-0009).
- Each line of `attempts.jsonl` is one event: `seq`, `type` (e.g. `attempt`,
  `self_review`, `external_modification_detected`, `history_rewritten`, `installation_changed`),
  activity ID and version, timestamps, response payload, hints used, displayed score,
  `prev_hash`, `hash`.
- Snapshots never contain tokens, local paths, or diagnostic logs.
- Schemas live in `kgpractica-app/schemas` alongside the content schemas.

## Consequences

- Course updates and learner submissions cannot conflict on the same paths. Divergence
  between the student's fork and upstream is then limited to course files, which the app
  never edits.
- The snapshot and attempt-event schemas need their own versioning and tests.
- Integrity checking of this folder is defined in ADR-0009.
