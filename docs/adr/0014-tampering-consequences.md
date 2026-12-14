# ADR-0014: Consequences of confirmed tampering

**Status:** Accepted  
**Date:** 2026-12-13  
**Supersedes:** ADR-0009 §4 mismatch-flow step 6 ("Learning progress is not changed or reset") and §5
("Consequences are decided by people"), for the triggers listed below. Amends the AGENTS.md
persistence rule on suspected tampering.

## Context

ADR-0009 detects edits made outside the app, restores `submissions/`, and leaves consequences to
the trainer. The product owner requires the app itself to apply a consequence when tampering is
confirmed.

ADR-0009 rejected deleting the repository or resetting all progress. Those reasons still hold:
deletion destroys evidence, honest actions can look like tampering, and a restored database backup
would undo a reset anyway. Any consequence must therefore keep all data, apply only to unambiguous
tampering, and survive a database restore.

KGPractica remains **tamper-evident, not tamper-proof** (product invariant 7). This ADR adds
consequences to detection; it does not make tampering impossible.

## Decision

### Triggers (confirmed tampering only)

| Trigger | Detected by |
|---|---|
| `external_modification_detected` | ADR-0009 pre-submission check |
| `history_rewritten` | ADR-0009 pre-submission check |
| `local_db_modified`: the `attempt_events` hash chain fails verification | Startup and pre-submission verification |
| `local_content_modified`: files changed in the pristine content clone (ADR-0011), such as answer keys or the manifest | Startup and pre-submission `git status` on the content clone |

### Never a trigger

`installation_changed`, GitHub "Sync fork", any change outside `submissions/`, clock rollback,
closing the app during a timed assessment, an interrupted or retried push, an app or content
update. These may be sealed for the trainer (ADR-0012) but carry no consequence.

### Affected window

From the last verified-clean point to the moment of detection. The last verified-clean point is the
latest `submission_records` row that passed the ADR-0009 check, or, for `local_db_modified`, the
first event whose hash fails. With no clean point, the window starts at installation.

### Consequences

1. **Void and retake.** Every assessment session completed in the window is marked `VOID`. Voided
   results do not count for module completion or mastery. The learner must retake those
   assessments; the normal ADR-0008 timer rules apply.
2. **Frozen XP.** XP events in the window are marked frozen. They are excluded from totals and shown
   struck through with the reason. This is an explicit exception to ADR-0007 "XP is never removed".
3. **Permanent integrity flag.**
   - A Home banner that cannot be dismissed, and a badge in the Submission center. Wording is
     factual: what was detected, when, and which results are void. No other blame language.
   - `integrity_flags[]` written into the public `snapshot.json`.
   - Full detail sealed for the trainer (ADR-0012).
4. **Clean content.** For `local_content_modified`, the content is re-cloned from upstream before
   the learner continues. Learner data is unaffected.

### Never

- Delete a repository, a file in the fork's history, or any SQLite row. Voided attempts, frozen XP,
  and foreign commits stay as evidence.
- Force-push or rewrite history.
- Reset or alter progress outside the affected window.

### Flags cannot be shaken off

Before each submission the app reads the fork's latest `snapshot.json`. If the fork carries
integrity flags the local database does not (for example, after the student restored an old
database backup), the flags and their consequences are re-imported, and a further
`local_db_modified` flag is recorded for the restore.

## Limits (stated in user-facing documentation)

- Tampering before the app first observes it, such as falsifying local data before the first
  submission, is not detected.
- A determined student can forge the hash chain and trailers.
- Flags enforced on the student's machine can be bypassed by someone who modifies the app itself.
  The public snapshot and sealed records remain for the trainer.
- High-stakes assessment still needs supervised tests, oral checks, or live demos.

## Consequences

- New migration: `integrity_flags` table, `attempts.voided_by_flag`, `xp_events.frozen_by_flag`.
- `snapshot.schema.json` gains `integrity_flags[]`.
- `submission/consequences.rs` is a pure function of (attempt history, flags) and is unit-tested
  for every trigger and non-trigger, for window boundaries, for re-import, and for "no row deleted".
- AGENTS.md, ARCHITECTURE §9, DESIGN §4, and the ADR-0009 status line refer to this ADR.

## Implementation notes (v1)

- **Window membership.** An assessment session is void if it *started or finished* in the window, so a session in progress at detection is included. XP is frozen by its award time.
- **Database rolled back.** If the fork holds a snapshot from this same installation that is ahead of the local attempt log, the database was restored from an older copy. This is classified as `local_db_modified`, not as an external modification. It shares its flag id with the re-import rule, so one restore gives one flag.
- **Clean content, offline.** The content clone is restored from its own Git objects, so no network is needed. If that fails, learning stops with a request to reinstall the course.
- **Module-completion XP** frozen by a flag is not awarded again after a retake, because each module's completion award is unique.
- **User-facing documentation:** `docs/guides/submissions-and-integrity.md` (learners) and `docs/guides/trainer-integrity-records.md` (trainers).

