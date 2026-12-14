# ADR-0011: Local repository layout and fork tracking

**Status:** Accepted  
**Date:** 2026-12-13

## Context

ARCHITECTURE §4 describes one student fork that holds both course content and `submissions/`.
Once the fork has KGPractica submission commits, upstream content updates can no longer be
fast-forwarded into it, and ADR-0006 allows only `pull --ff-only` (no `merge`). Merge commits
would also clutter each fork's history, making it harder for the trainer to see what a student
submitted.

The trainer must be able to track every student's fork easily from GitHub.

## Decision

### Two local clones per course

```text
<app-data>/courses/<content_id>/
├── content-<commit>/   # pristine upstream content, read-only to the app
├── content-<commit>/   # previous version, kept as backup after an update
└── fork/               # full clone of the learner's fork; only submissions/ is ever written
```

- **Content clone.** Installed and updated by a fresh
  `git clone --depth 1 --branch <ref> --no-recurse-submodules -c core.symlinks=false` into a new
  versioned directory, validated, then switched to atomically (ARCHITECTURE §9, Content updates).
  The previous directory is kept as a backup. The app never commits to it. Force-pushed or
  rewritten upstream branches need no special handling because every update is a fresh clone.
- **Fork clone.** Created during setup, right after the content clone (ADR-0019; ARCHITECTURE §9, First-time setup). The app
  commits only under `submissions/` and pushes only to `origin main`. It never merges upstream
  into the fork. If the learner uses GitHub "Sync fork", the app fast-forwards with
  `pull --ff-only` (allowed by ADR-0009 as a clean change outside `submissions/`).
- Learning always uses the content clone. Course files in the fork clone are never read or rendered.
- The snapshot records the course commit the learner actually used (ADR-0003), so the fork does
  not need to be up to date with upstream.

No change to the ADR-0006 subcommand allowlist is needed.

### Fork conventions for trainer tracking

- The fork keeps the upstream repository name. KGPractica never renames it.
- Submissions always go to the fork's default branch `main`.
- Each fork's history is therefore: *upstream at fork time* + *KGPractica submission commits*
  (+ any "Sync fork" merges the learner made on GitHub).
- Commit author is `<github-login> <id+login@users.noreply.github.com>`, so the learner's private
  email is never exposed.

### How the trainer tracks forks (no KGPractica service required)

1. List all forks: the upstream repository's *Forks* page on GitHub
   (`https://github.com/<owner>/<repo>/forks`) or `GET /repos/<owner>/<repo>/forks`.
2. See exactly what a student submitted:
   `https://github.com/<owner>/<repo>/compare/main...<student>:main`. This shows only
   submission commits, with no content-update merge noise.
3. Read `submissions/snapshot.json` at the same fixed path in every fork.
4. Record the submission commit SHA at a deadline; a SHA always refers to the same content.

Automated multi-fork tracking belongs to the separate future trainer app (ADR-0012), not to
this application.

## Consequences

- Disk use is roughly two copies of the course (one shallow). Content limits keep this bounded.
- Content updates can never conflict with learner data.
- `course_installations` records both paths plus the installed content commit.
- ARCHITECTURE §4 and §9 refer to this ADR.

## Implementation notes (v1)

- Content updates (Phase 9) follow the install path: staging clone → validation → move to `content-<commit12>` → one SQLite transaction switches the installation. The previous version's folder and its record (`previous_*` columns, migration 0004) are kept for rollback; older folders are removed. Every switch is logged in the append-only `content_updates` table.
- A course installed from a tag offers newer tags; a course installed from a branch offers the branch's new head. Updates are refused while an assessment is open.
