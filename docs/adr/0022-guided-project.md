# ADR-0022: One guided project per course

**Status:** Accepted  
**Date:** 2026-12-14  
**Amends:** CONTENT_SPECIFICATION §4 and §7, DESIGN §4, ADR-0003 (snapshot layout), ADR-0020

## Context

The trainer wants beginners to finish a course by building one real program, step by step, as
they learn the ideas it needs. Separate exercises don't show a beginner how the pieces fit
together. The product owner decided that finishing the project is required to complete the course.

## Decision

1. **A course may declare one project** in `course.json`: `project { id, title, summary,
   result? }`. `summary` says what the learner will build, in plain words. `result` (Markdown)
   shows what the finished program does, for example a sample run.
2. **Steps are `project-step` activities** (`activity:project-step@1`), placed in the module
   that teaches each step's idea. So a step unlocks with its module and is scored, saved and
   submitted like a `code-editor` activity. A step has:
   - `project` (the course project's id) and `step` (1, 2, 3…);
   - `prompt` (what to add) and optional `learn` (the one idea needed, shown above the editor);
   - `language` (`python` or `c`), `tests` and `hints`;
   - `starter_code`, which step 1 must have. A later step usually leaves it out.
3. **Code carries forward.** A step without `starter_code` starts from the learner's latest
   saved code for the nearest earlier step, or from that step's starter code. The app puts this
   in the step's starter code, so Reset goes back to where the step began. The learner's own
   draft for the step, once saved, always wins.
4. **Validation.** Steps must be numbered 1..N without gaps, in course (module) order, and must
   name the course project. A project needs at least one step, and step 1 needs
   `starter_code`. Errors use `project_steps` and `unknown_reference`.
5. **Course completion includes the project.** `CourseOutcome.course_complete` is true only when
   every module is complete *and* every project step has passed. The "Course complete" badge
   (ADR-0007) is unchanged: it records the modules.
6. **My project page.** It appears in the top bar only when the course has a project, and shows:
   - what you will build, and "N of M steps done";
   - "Start step 1" / "Continue with step N", which opens practice at that step
     (`/learn/<module>/practice?activity=<id>`);
   - each step with its state (Done, Up next, Not started, Locked) and the module that teaches it;
   - the finished result, and the learner's code so far.
7. **Submissions include the code.** Every submission writes the learner's latest project code to
   `submissions/project/<project-id>.<ext>`, a single runnable file the trainer can open. It also
   writes `outcome.json` `project { title, steps_passed, steps_total, finished }`.

## Consequences

- Course authors spread one program across the modules. A course without `project` works as
  before.
- Projects use Python or C, because they build on one source file. SQL stays in `sql-query`
  activities.
- Courses with a project need KGPractica 0.3.0 or newer (`minimum_app_version`), and they must
  declare `activity:project-step@1`.
- Like every result here, project steps are evidence, not proof: tests run on the learner's
  computer (AGENTS.md invariant 7).
