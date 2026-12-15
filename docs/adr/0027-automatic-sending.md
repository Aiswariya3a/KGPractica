# ADR-0027: Sending work automatically after each passed level

**Status:** Accepted  
**Date:** 2026-12-15  
**Amends:** AGENTS.md (Persistence: "GitHub push is a manual, explicit student action"), ADR-0019, ADR-0009

## Context

Students had to press a separate "Submit to GitHub" box after their work. Many forgot, so the
trainer's view on GitHub fell behind. The trainer asked for work to be sent when the student
submits it, with no separate button.

## Decision

1. **When.** The app sends the student's work to their fork, by itself, after:
   - a level is passed for the first time (any level, including project steps and self-reviewed
     tasks once the review is done), and
   - a checkpoint is finished (pass or not).

   Failed tries are saved locally and go with the next send. Nothing is sent on each keystroke.
2. **What.** The same submission as the Submissions page: only `submissions/`, after the fork
   check (ADR-0009), with integrity notices shown to the student. Nothing changes in what is sent.
3. **Offline.** A send that can't reach GitHub is kept (the pending sync operation) and retried:
   when the app opens the course, and every few minutes while the app runs. Learning never waits
   for it. One send runs at a time; a request during a send runs once more afterwards.
4. **Consent.** Setup already asks the student to connect GitHub and makes their public fork
   (ADR-0019), and explains that submissions are public. That setup is the authorization for these
   sends. Without a connected account and fork, nothing is sent and the student is pointed to the
   Submissions page.
5. **Visible.** After a send, one quiet line says when it reached the trainer, or that it will be
   sent when GitHub can be reached. The Submissions page keeps "Send now" and the details.

## Consequences

- The trainer sees each student's work shortly after each passed level.
- More commits on each fork: one per passed level or checkpoint, never per keystroke.
- AGENTS.md's push rule now reads: automatic after passed levels and checkpoints (ADR-0027),
  otherwise a student action.
