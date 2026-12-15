# ADR-0019: GitHub sign-in and fork required during setup

**Status:** Accepted  
**Date:** 2026-12-14  
**Amends:** DESIGN §4 (Welcome and course setup), ARCHITECTURE §9 (First-time setup), ADR-0011

## Context

Until now GitHub was optional: a learner could install and study a course without an account,
and connected GitHub only to submit (DESIGN §4: "Do not require GitHub sign-in merely to browse
a public course"). The trainer, who publishes the course, follows learners through their public
forks (ADR-0004). There is no KGPractica server, so a learner without a fork is invisible to the
trainer until they choose to submit.

The product owner decided that every learner must sign in and have a fork before the course opens.

## Decision

1. **Setup has four steps:** Git (ADR-0006) → GitHub account → choose a course and version →
   download and fork. The course does not open until the fork is linked.
2. **GitHub sign-in** uses the existing device flow, `public_repo` scope and credential-store
   rules (ARCHITECTURE §9). If the build has no OAuth client id, setup stops at the GitHub step
   with a message for the trainer; it does not fall back to an account-less mode.
3. **The fork destination is shown before it is created:** `github.com/<login>/<repo>`, branch
   `main`, **public**, and that only `submissions/` is ever written there. The button that starts
   the download says that it also creates the fork.
4. **A failed fork** (offline, GitHub error) leaves the downloaded course installed and offers
   Try again. Nothing is deleted.
5. **Courses without a linked fork** (installed with 0.1.0, or whose fork step failed and the
   app was closed) open on a "Finish setting up" screen instead of the course. It connects GitHub
   if needed and creates the fork only when the learner presses **Create my fork**. The learner
   can switch to another course from there. Local progress is untouched.
6. **Unchanged:**
   - Learning stays fully offline after setup; the fork check at start-up reads SQLite only.
   - Submitting stays a manual, explicit action (AGENTS.md). Amended by ADR-0027: work is now sent automatically after each passed level and checkpoint. Setup creates and clones the fork
     but commits and pushes nothing.
   - Disconnecting GitHub later does not lock the course; Submissions asks to connect again.
   - Nothing here is tamper-proof (AGENTS.md, ADR-0009).

## Consequences

- Learners need a GitHub account and the internet once during setup.
- The trainer sees every learner's fork as soon as setup finishes, before any submission.
- A release without `KGPRACTICA_GITHUB_CLIENT_ID` cannot set up courses. The release guide and
  [docs/guides/github-oauth-app.md](../guides/github-oauth-app.md) cover registering it.
- No new Tauri commands: setup reuses `github_status`, the device-flow commands, `get_fork` and
  `link_fork`.
