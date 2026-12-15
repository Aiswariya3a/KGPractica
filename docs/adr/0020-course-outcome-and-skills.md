# ADR-0020: Course outcome and skills

**Status:** Accepted  
**Date:** 2026-12-14  
**Amends:** CONTENT_SPECIFICATION §4–5, DESIGN §4, ADR-0003 (snapshot layout)

## Context

Management asked for a clear outcome from each course: what a student who starts from zero can
do at the end, and evidence of it for each student. Until now the app reported modules, XP and
badges, which say how much a learner did, not what they can do.

## Decision

1. **A course states one outcome and its skills** in `course.json`:
   - `outcome`: one or two plain sentences, for example "Write, run and explain your own Grade
     Book program in Python."
   - `skills`: 1–300 items (raised from 30 on 2026-12-15; the My skills page groups them by module and filters them) `{ "id", "title" }`. The title is written as the learner would say it:
     "I can repeat steps with a loop".
   - Both are optional, so existing courses still load, but `skills` requires `outcome`. Courses
     that use them need KGPractica 0.3.0 or newer.
2. **Modules say which skills they teach** (`module.json` `skills`). Validation rejects unknown
   or duplicate skill ids, and warns about a skill that no module teaches (`skill_not_taught`).
3. **Skill state is worked out by the app** (`progression::course_outcome`), never by the UI:
   - **Can do:** every module that teaches the skill has its checkpoint passed (best score at or
     above the pass mark). A module without a checkpoint counts once it is complete.
   - **Practising:** work has started in a module that teaches it.
   - **Not started:** otherwise.

   The product owner chose "passed checkpoint" for Can do: reading a lesson or passing practice
   is not enough.
4. **My skills** (a top-bar page) shows the goal, "N of M skills you can do", each skill with
   its state in words and the modules that teach it, and the checkpoints. When every module is
   complete, it shows a completion summary with a Submit button. The course overview shows the
   goal too.
5. **Submissions include `submissions/outcome.json`** (`outcome.schema.json`): the outcome, each
   skill's state, the checkpoints and module counts. Like the scores in `snapshot.json`, these are
   display values that a trainer can re-derive from `attempts.jsonl`.

## Consequences

- A trainer reads one small file per student to see what each one can do. See
  [Reading student work](../guides/reading-student-work.md).
- A guided project (ADR-0022), when the course has one, is part of this outcome: the course is
  complete only when the project is finished too.
- A learner controls their computer, so these results are evidence, not proof (AGENTS.md
  invariant 7). The attempt log behind them is tamper-evident, not tamper-proof.
