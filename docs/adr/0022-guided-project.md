# ADR-0022: Guided projects and project courses

**Status:** Accepted  
**Date:** 2026-12-14  
**Amends:** CONTENT_SPECIFICATION §4 and §7, DESIGN §4, ADR-0003 (snapshot layout), ADR-0015
(Python runs), ADR-0020

## Context

The trainer wants beginners to learn by building one real program, step by step, as they learn
the ideas it needs. A course can have a project on the side. A whole course can also *be* one
project, for example "Flask from zero" built as one web app from an empty folder. Real projects
have several files (`app.py`, `templates/index.html`, `static/style.css`). The product owner
decided that finishing the project is required to complete the course.

## Decision

1. **Two kinds of course.** `course.json` `kind` is `modules` (the default: modules, optionally
   with a side project) or `project` (the whole course builds the project, and each module is a
   milestone). A `project` course must declare `project`. A milestone without a project step gets
   a validation warning.
2. **The project** is declared in `course.json`:
   `project { id, title, summary, language, entry, result? }`.
   - `language` is `python` or `c`.
   - `entry` is the file that runs, for example `app.py`.
   - `summary` says in plain words what the learner builds.
   - `result` (Markdown) shows the finished program, for example a sample run.
3. **Steps are `project-step` activities** (`activity:project-step@1`), placed in the module that
   teaches each step's idea. So a step unlocks with its module and is scored like a
   `code-editor` activity. A step has:
   - `project` (the course project's id) and `step` (1, 2, 3…);
   - `prompt` (what to add) and optional `learn` (the one idea needed, shown above the editor);
   - `files` (the files this step adds, by path), `tests` and `hints`.

   Step 1 must add the entry file. A project step can't be a checkpoint question.
4. **One project folder.** The project is a single folder that grows step by step:
   - At step N the learner sees every file declared by steps 1..N (a later declaration replaces
     an earlier one), with their own saved files on top. The learner's version always wins.
   - Files are saved per path, as the learner types, in SQLite (`project_files`, migration 6).
     Like drafts, they are overwritten and never deleted.
   - Only declared paths can be saved. Paths are relative: up to five levels deep, letters,
     digits, `_`, `-` and `.`, no `..` and no hidden files. Both the schema and the app check this.
   - "Reset this file" restores a file to the version this step adds. Files from earlier steps
     can't be reset, because that would overwrite the learner's own work.
5. **Running a project.** The entry file runs with the other files beside it, in a fresh folder
   inside the sandbox. Folders such as `templates/` are created. For Python, the run folder is
   first on `sys.path`, and modules loaded by earlier runs are forgotten, so files import each
   other and every run sees the current code. Tests run the same way, with each test's own files
   added on top. Visualize (one-file tracing) is not offered for project steps.
6. **Course completion includes the project.** `CourseOutcome.course_complete` is true only when
   every module is complete *and* every project step has passed. The "Course complete" badge
   (ADR-0007) is unchanged: it records the modules.
7. **Screens.**
   - **My project** appears in the top bar when the course has a project. It shows what the
     learner builds, "N of M steps done", Start/Continue (which opens practice at that step:
     `/learn/<module>/practice?activity=<id>`), each step's state and module, the result, and
     the files so far.
   - In a `project` course, the course page leads with "You are building …", progress and
     Continue, and calls the modules "Milestones".
   - In practice, a step shows "Step N of your project", what it adds, a **Learn** box, then
     **Build**: the editor with a file list. Python, HTML and CSS files are highlighted.
8. **Submissions include the folder.** Every submission writes the project folder, as it stands
   at the learner's current step, to `submissions/project/<project-id>/<path>`, ready for the
   trainer to run. It also writes `outcome.json` `project { title, steps_passed, steps_total,
   finished }`.

## Consequences

- A course without `project` works as before. Courses that use any of this need KGPractica 0.3.0
  or newer (`minimum_app_version`), and must declare `activity:project-step@1`.
- Projects that need third-party Python packages, such as Flask, need course packages, which are
  a separate decision.
- Like every result here, project steps are evidence, not proof: tests run on the learner's
  computer (AGENTS.md invariant 7).
