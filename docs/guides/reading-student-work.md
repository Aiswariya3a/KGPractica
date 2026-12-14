# Reading student work

This guide is for trainers. Each student's work is in their own public copy of your course on
GitHub, named `<register number>_<project code>`, for example `711726ucs123_pyf01` (ADR-0021).
Everything KGPractica writes is in the `submissions/` folder, and only when the student presses
Submit.

## Finding a student

On your course's GitHub page, open **Forks** (the fork count). Each fork name starts with the
student's register number, so you can sort the list or search it. `submissions/student.json` holds
the student's name and register number. If they corrected either one, every earlier version is
listed under `history`.

## What they can do: `submissions/outcome.json`

| Field | Meaning |
|---|---|
| `outcome` | The course goal, as written in `course.json`. |
| `skills[].state` | `can_do` (every module teaching it has its checkpoint passed), `practising`, or `not_started`. |
| `skills_can_do` | How many skills are `can_do`. |
| `checkpoints[]` | Each module's best checkpoint score, the pass mark, and `passed`. |
| `modules_complete`, `modules_total`, `course_complete` | Overall progress. |

The file is up to date as of the student's last submission. Its date is in the commit, and in
`submitted_at` in `snapshot.json`.

## Where they started: `submissions/placement.json`

Present only if your course has a placement test (ADR-0026) and the student took it. `taken_at` is
when, `start_module` is the module it started them at (`null` if they answered every module's
questions correctly), and `answers` lists each question's module, activity and whether it was
`correct`. Modules before `start_module` opened without their levels; they still count as
complete only when their checkpoint is passed, which `outcome.json` shows.

## Their project: `submissions/project/<id>/`

If your course has a guided project (ADR-0022), this folder is the student's project as it
stood at their last submission: every file, with the entry file you named in `course.json`. Clone
or download the fork and run the entry file with Python. In `outcome.json`, `project` gives
`steps_passed` of `steps_total` and whether it is `finished`. The course counts as complete
only when the project is finished.

## The detail behind it

- `attempts.jsonl`: every answer, in order. Each line is linked to the one before it, so edits
  can be noticed.
- `work/<module>/<activity>.py`: the code they saved.
- `snapshot.json`: per-module scores and XP.

These records are tamper-evident, not tamper-proof: a student controls their own computer. To
check results, and to read integrity records, see
[Trainer integrity records](trainer-integrity-records.md).
