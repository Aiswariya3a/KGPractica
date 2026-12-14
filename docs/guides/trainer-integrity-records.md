# Trainer integrity records

This guide is for trainers and course publishers (ADR-0009, ADR-0012, ADR-0014).

## Switching on sealed records

1. Generate an age key pair and keep the private file safe; it never goes into the course:

   ```sh
   age-keygen -o trainer-key.txt
   ```

   The file's `# public key:` line is your recipient (`age1…`). Classic X25519 keys are used; age's newer post-quantum keys are not supported yet.

2. Add the recipient to the course `manifest.json`. List several recipients to allow co-trainers:

   ```json
   "trainer_recipients": ["age1…"]
   ```

Without recipients, sealed records are off. The public checks, flags and consequences still apply.

## Reading a learner's fork

- Use the course's **Insights → Forks** page to find learners' forks, and `compare/main...<learner>:main` to see only their submissions.
- `submissions/snapshot.json` contains:
  - the summary, which is display values only; re-score from `attempts.jsonl` against `course_commit`;
  - `integrity_flags[]`: confirmed tampering, with what was voided and frozen;
  - `sealed_count` and `sealed_head_sha256`, which describe the sealed files.
- `submissions/integrity/NNNNNN.age` are sealed records. Decrypt one with:

  ```sh
  age -d -i trainer-key.txt submissions/integrity/000001.age
  ```

  Each record follows `schemas/sealed-record.schema.json`. It holds one observation:
  - foreign commit ids and expected trees;
  - edits to the attempt log or course files;
  - a clock set back;
  - a changed time accommodation;
  - consequences applied.

  Records are chained by `prev_sealed_sha256`, the SHA-256 of the previous file.

## Signals to look for

- A gap in the sequence of `integrity/` files, or a broken `prev_sealed_sha256` link.
- A file count or newest hash that doesn't match `sealed_count` or `sealed_head_sha256`.
- Files that don't decrypt with your key.
- A broken hash chain in `attempts.jsonl`.
- Commits in `submissions/` without `KGPractica-Snapshot` trailers, or `KGPractica-Restore` trailers.

Each of these is evidence for your judgment, not proof. A determined learner can delete files or forge records using your public key. Tampering before the app's first check is invisible. High-stakes assessment needs supervised tests, oral checks or live demos.
