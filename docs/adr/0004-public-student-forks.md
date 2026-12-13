# ADR-0004: Student forks are public

**Status:** Accepted  
**Date:** 2026-12-13

## Context

Forks of public GitHub repositories are public. Anything a student pushes (progress,
scores, code) is visible to anyone. Options considered: extra warnings and
pseudonymous-by-default exports, a private-repository option, or keeping the model as is.

## Decision

Keep the model as already specified: the student's submission target is a public fork of the
public course repository. No private-repository mode in the MVP. Existing safeguards stay:

- the submission center shows the destination repository, branch, and visibility before push;
- the learner previews the files to be committed and can exclude optional personal metadata;
- secrets, tokens, local paths, and logs are never written to `submissions/` (ADR-0003).

## Consequences

- Course organizers are responsible for telling learners that submissions are public.
- A private-repository mode would need a new ADR (broader GitHub permissions, trainer access).
