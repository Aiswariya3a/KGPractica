# ADR-0009: Tamper-evident submissions

**Status:** Accepted  
**Date:** 2026-12-13  
**Revises:** ADR-0003 (snapshot contents)  
**Revised by:** ADR-0014 (§4 mismatch-flow step 6 and §5: consequences of confirmed tampering), ADR-0012 (sealed trainer records)

## Context

Students own their GitHub fork. They can edit `submissions/` on github.com, push edits from their
own Git, rewrite history, or edit the local SQLite database before submitting. Without a hosted
backend (product invariant 2), KGPractica cannot prevent this, and it must never claim to be
tamper-proof (product invariant 7).

The goal is therefore **tamper-evidence**: edits made outside the app are detected, never silently
accepted as valid, kept as evidence, and made pointless by scoring from evidence rather than from
claimed scores.

## Decision

### 1. Submit evidence, not scores

A snapshot contains the learner's actual responses and code, plus an append-only attempt log
(ADR-0003 layout). Scores written into the snapshot are display values only. Anyone checking a
submission re-scores it from the responses against the exact course commit recorded in the snapshot.

### 2. Hash chain

- Every event in `submissions/attempts.jsonl` carries `seq`, `prev_hash`, and `hash`, where
  `hash = SHA-256(canonical JSON of the event including prev_hash)`.
- `snapshot.json` records `snapshot_id`, `installation_id` (a random UUID per app installation),
  `log_head_hash`, `previous_snapshot_hash`, and `previous_commit` (the SHA of the last commit
  KGPractica made in this fork).
- The chain uses no secret. It detects naive or casual edits only; a determined student can
  recompute it.

### 3. Commit provenance

Every commit KGPractica creates:

- changes files under `submissions/` only;
- carries the trailers `KGPractica-Snapshot: <snapshot_id>` and `KGPractica-Log-Head: <hash>`;
- is recorded in the local SQLite table `submission_records` after a confirmed push:
  `snapshot_id`, `commit_sha`, `submissions_tree_id` (Git tree ID of `submissions/` at that commit),
  `log_head_hash`, `remote_url`, `branch`, `pushed_at`.

### 4. Check before every submission

Before creating a new snapshot commit, the app fetches the fork and compares it with the latest
`submission_records` row:

| Remote state | Classification | App behavior |
|---|---|---|
| `submissions/` tree ID equals the recorded one, and the recorded commit is an ancestor of the remote head | Clean | Proceed. Changes outside `submissions/` (e.g. GitHub "Sync fork", README edits) are allowed and fast-forwarded. |
| `submissions/` tree ID differs from the recorded one | External modification | Mismatch flow (below). |
| Recorded commit is no longer in the remote history | History rewritten | Mismatch flow (below). |
| `submissions/` contains a valid snapshot from a different `installation_id`, and this installation has no record for this fork | Installation changed | Not treated as tampering. Inform the learner, append an `installation_changed` event, continue. v1 supports one active installation per fork. |
| Network or GitHub unavailable | Pending | Queue the submission; learning continues (ARCHITECTURE §9). |

**Mismatch flow:**

1. Tell the learner plainly: "Changes not made by KGPractica were found in `submissions/` (commits …)."
2. Never delete the repository, force-push, or rewrite history. The foreign commits stay in the
   history as evidence.
3. Regenerate `submissions/` from local SQLite and commit it **on top of** the current remote head,
   so the folder returns to the app's version.
4. Append an `external_modification_detected` (or `history_rewritten`) event to the attempt log,
   listing the foreign commit SHAs and the expected tree ID.
5. Add a `KGPractica-Restore: <expected commit sha>` trailer to that commit, then push normally.
6. Learning progress is not changed or reset.

### 5. Consequences are decided by people

The app reports and restores; it does not punish. Any consequence (resubmission, oral check,
supervised re-test) is the trainer's decision, made outside the app.

### 6. Limits that must be stated in user-facing docs

- Local SQLite can be edited before submission; the app then commits the falsified data as a
  normal snapshot. This is not detectable by the app.
- Trailers and the hash chain can be forged by a determined student.
- Public answer keys are readable by any learner (CONTENT_SPECIFICATION §7).
- High-stakes assessment needs supervised tests, oral checks, live demos, or randomized variants
  outside KGPractica.

## Alternatives considered

**Delete the tampered repository, re-fork, and make the student restart from the beginning.**
Rejected:

- The "last tracked commit" is stored on the student's machine, so a student who can edit GitHub
  can also edit SQLite; the check stops only the clumsiest tampering.
- Honest actions cause mismatches: GitHub "Sync fork", README edits, a second computer, a
  reinstall, a retried push. Each would wipe the learner's work.
- The punishment cannot be enforced: progress in local SQLite republishes itself, and a backed-up
  database can be restored.
- Deleting the repository destroys the evidence a trainer needs.
- It requires the broad `delete_repo` OAuth scope, overwrites learner progress, punishes the
  learner, and automates a trainer policy, which conflicts with AGENTS.md and DESIGN.md.

**Sign snapshots with a key shipped in the app.** Rejected: the key is extractable from the app.

**Branch protection on the fork.** Rejected: the student is the fork's administrator.

## Consequences

- `snapshot.schema.json` and a new `attempt-event.schema.json` are required.
- SQLite gains the `submission_records` table (forward-only migration).
- Unit tests: hash-chain construction and verification, tree-ID comparison, every classification
  row above. Integration tests: web-UI edit, force-push, "Sync fork", second installation,
  interrupted push.
- Trainer-side verification is a separate decision (ADR-0010).

## Implementation notes (v1)

- **Installation changed, with a record.** A fork can hold a well-formed snapshot from another `installation_id` while this installation still has a record. For example, the learner submitted from a second computer and then returned to the first. This is classified as *installation changed*, not *external modification*: an honest action must not look like tampering (ADR-0014 lists installation changes as non-triggers). The event is still logged, and it will be sealed for the trainer (ADR-0012). A hand-edited `installation_id` therefore avoids the external-modification classification; this is one of the limits in §6.
- **Interrupted push.** A pushed commit that was never recorded is recognised by its presence in the fork's history (`sync_operations` keeps the would-be record), and recorded then. It is not treated as a foreign change.

