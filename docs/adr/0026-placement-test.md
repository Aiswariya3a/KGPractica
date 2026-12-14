# ADR-0026: An optional placement test

**Status:** Accepted  
**Date:** 2026-12-14  
**Amends:** ADR-0025, ADR-0003 (submission layout), DESIGN.md §4

## Context

Some learners already know the first modules. Making them walk every level wastes their time;
skipping by choice would skip the evidence the trainer and management rely on (ADR-0020).

## Decision

1. **The course lists the questions.** `course.json` may declare
   `"placement": { "questions": [{ "module": "…", "activity": "…" }] }`, up to 40, using the
   modules' own activities. Only quick, automatically checked types are allowed:
   multiple-choice, multi-select, fill-blanks, matching, ordering and predict-output.
2. **When.** The course page offers it until the learner starts the course. It is never
   required, and it can be taken once.
3. **Scoring.** Answers are scored together at the end, with nothing shown per question. A skipped
   question counts as missed. An answer counts as known when it passes (ADR-0007's pass ratio).
4. **The result.** The learner starts at the first module, in course order, with a missed question
   or with no questions. Every module before it is **placed out**: unlocked, with all its levels
   and its checkpoint open, and counting as done for prerequisites.
5. **Placement never completes a module.** A placed-out module completes, as always, by its
   required activities and checkpoint, so skills, XP and the course outcome stay evidence-based.
   Placement answers are not practice attempts and award no XP.
6. **Recorded once.** SQLite table `placements` (never updated or deleted), and
   `submissions/placement.json` (when it was taken, where it started the learner, and each
   question's module, activity and whether it was right) for the trainer.

## Consequences

- A learner who knows the basics goes straight to the first checkpoints.
- The trainer sees in `placement.json` why a learner's early modules opened without levels.
