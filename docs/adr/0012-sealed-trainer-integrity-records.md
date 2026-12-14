# ADR-0012: Sealed trainer integrity records

**Status:** Accepted  
**Date:** 2026-12-13  
**Supersedes:** ADR-0010 (trainer verification mode inside this app)

## Context

ADR-0009 makes submissions tamper-evident, and its public events (`attempts.jsonl`) are readable
by anyone, including the student. The trainer wants a more detailed record of suspected
tampering that a **separate, future trainer application** can read. Students must not be able to
read or selectively edit that record.

Hard limits:

- There is no hosted backend (product invariant 2). Everything is on the student's machine and
  in their public fork.
- The app is open source and the fork is public. The *location* of any record cannot be secret.
- Nothing stored on the student's machine is tamper-proof (product invariant 7).

Confidentiality is achievable with public-key encryption: the app encrypts to a trainer
**public** key, and only the trainer's **private** key, which never reaches students, can decrypt.

## Decision

### Keys

- The trainer generates an [age](https://age-encryption.org) X25519 key pair (with `age-keygen`
  or the future trainer app).
- The course `manifest.json` may declare `trainer_recipients`: one or more age public recipients
  (`age1…`). Several entries allow co-trainers.
- The app reads recipients only from the pristine content clone (ADR-0011).
- With no recipients declared, sealed records are disabled. ADR-0009 public events still apply.

### What is sealed

Each integrity observation is encrypted **at the moment it is detected**. Its plaintext is never
written to disk, SQLite, or logs.

- Every ADR-0009 event (`external_modification_detected`, `history_rewritten`,
  `installation_changed`), with full detail: foreign commit SHAs, expected and found tree IDs.
- Local database chain failure: `attempt_events` rows whose hash chain no longer verifies
  (edited outside the app).
- Local content modification: files changed in the content clone (for example, edited answer keys).
- Clock rollback: a timestamp earlier than the latest recorded one.
- Assessment anomalies: app closed during a timed session, accommodation multiplier changed.
- Consequences applied under ADR-0014, and integrity flags re-imported from the fork.

### Format and storage

- One sealed file per snapshot: `submissions/integrity/<seq>-<snapshot_id>.age` (binary age format).
- The plaintext payload follows `schemas/sealed-record.schema.json` and includes `seq`,
  `snapshot_id`, `installation_id`, `prev_sealed_sha256` (SHA-256 of the previous ciphertext),
  `attempt_log_head`, and the events.
- Ciphertexts are also kept in SQLite (`sealed_records`) so the ADR-0009 restore flow can regenerate
  the folder.
- `snapshot.json` publicly records `sealed_count` and `sealed_head_sha256`. Missing, reordered, or
  replaced files are therefore detectable.

### Transparency

- The submission preview lists these files as **"Integrity record — encrypted, readable only by
  your trainer"**. They are not hidden.
- User-facing documentation explains what kinds of events are recorded, without revealing content.

## Limits

- A student can delete sealed files or write a new "clean" file encrypted to the public key.
  Gaps in `seq`, broken `prev_sealed_sha256` links, mismatches with `snapshot.json`, and files
  that do not decrypt with the trainer's key are themselves reported by the trainer app.
- A student who swaps the manifest recipient locally produces records the trainer cannot
  decrypt. That is itself a signal, and the content-modification check also records it.
- Tampering with local data before the app first observes it cannot be detected.
- The record is evidence for a trainer's judgment, not proof.

## Consequences

- New dependency: the `age` Rust crate.
- New schema: `sealed-record.schema.json`. `manifest.schema.json` gains optional
  `trainer_recipients`; `snapshot.schema.json` gains `sealed_count` and `sealed_head_sha256`.
- ADR-0010 is superseded. Trainer-side verification is a separate future product that reads
  forks and decrypts sealed records. This app gains no trainer-facing features.
- Tests: encrypt and decrypt round trip with a test key, chain-gap detection, disabled without
  recipients, no plaintext in SQLite or logs.

## Implementation notes (v1)

- **One file per observation, not per snapshot.** An observation is encrypted when it is detected. Batching observations into one file per snapshot would mean keeping their plaintext until the next submission, which this ADR forbids. Files are therefore `submissions/integrity/<seq>.age` (`seq` zero-padded to six digits). Each record holds one event, and the `prev_sealed_sha256` chain and `snapshot.json` counts work as specified.
- **Key type.** Recipients are classic age X25519 keys, as the manifest schema requires. age 0.13 marks these deprecated in favour of post-quantum keys. Supporting those needs an amendment to this ADR and a manifest schema change.
- **Not yet sealed:** closing the app during a timed assessment.

