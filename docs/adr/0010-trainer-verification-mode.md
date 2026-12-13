# ADR-0010: Trainer verification mode

**Status:** Superseded by ADR-0012. Trainer-side verification moves to a separate future trainer app; this app gains no trainer mode.  
**Date:** 2026-12-13

## Context

ADR-0009 makes submissions tamper-evident, but someone must read the evidence. Trainers today can
only browse a fork on GitHub. A read-only checker would let them re-score a submission and see
anomalies without any hosted service.

Product invariant 6 forbids trainer remote-control and centralized cohort management without a
separately approved product decision. This mode is designed to stay inside that boundary, but it
is still a trainer-facing feature and needs explicit approval.

## Proposal

A "Verify a submission" mode inside the KGPractica app:

- **Input:** one fork URL (or a local clone) and, optionally, a commit SHA recorded by the trainer
  at the deadline.
- **Read-only:** it never writes to, comments on, or pushes to the fork, and controls nothing on the
  learner's machine.
- **One fork at a time.** No roster, cohort dashboard, or batch mode.
- **Works offline** after the fork and the course commit named in the snapshot are fetched.

Report contents:

1. Hash-chain integrity of `attempts.jsonl` and `snapshot.json`.
2. Every commit that changed `submissions/` without KGPractica trailers, and every
   `external_modification_detected`, `history_rewritten`, and `installation_changed` event.
3. Objective activities re-scored from the recorded responses against the recorded course commit,
   with any difference from the displayed score.
4. Timeline anomalies: out-of-order timestamps, implausibly short attempts, attempts before the
   course commit existed.
5. Self-reviewed (`needs_review`) items listed separately (ADR-0005).
6. A clear statement that a clean report is not proof of honest work (ADR-0009 §6).

## Recommended trainer practice

Fetch each fork, or record the submitted commit SHA, at the deadline. A commit SHA always refers to
the same content, so later edits cannot change what was recorded.

## Decision required

Approve, reject, or modify this mode. Until approved, trainers review forks manually on GitHub.
