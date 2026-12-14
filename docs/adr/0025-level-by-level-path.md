# ADR-0025: A level-by-level course path

**Status:** Accepted  
**Date:** 2026-12-14  
**Amends:** DESIGN.md §4 (Course overview, Activity workspace), ADR-0007 (what comes next)

## Context

Each module used to be a long lesson, then a page of practice, then a checkpoint. Beginners read
the whole lesson, then forgot most of it before the first question. The trainer asked for the
flow of game-like learning sites such as gitmastery.me (the flow, not the look): one small idea
at a time, each followed by a task, with a clear next step.

## Decision

1. **A module is a stage of levels.** A level is one task (any activity type, including project
   steps), optionally with:
   - a **story**: a short scenario (`title`, `scenario`, optional `context`, `task`) shown when the
     level opens, and readable again from a Story button;
   - a **Learn card**: a short Markdown file shown before the task, checked like lessons.

   `module.json` lists them in order:
   `"levels": [{ "activity": "…", "learn": "learn/01.md", "story": { … } }]`.
2. **Every activity is reachable.** Each activity is in exactly one level or in the module's
   checkpoint, and every required activity is in a level. The validator checks this.
3. **Older courses keep working.** A module without `levels` gets one level per activity in file
   order, with the whole lesson as level 1's Learn card (shown as a link to the lesson page).
4. **One at a time.** A level is done when its task is passed (ADR-0007's pass rule). The first
   level not done is the current one; later ones are locked. Done levels can always be replayed,
   and the whole lesson is always readable. The checkpoint opens when every level is done.
   Module unlocking by prerequisites is unchanged.
5. **What comes next** (Home, the course page) is the current level, or the checkpoint. The app
   service works it out (`get_course_path`); screens never decide it.
6. Locking is guidance on the learner's own computer, not enforcement: the service does not
   refuse an attempt at a locked level.

## Consequences

- The course page shows the path: stages with a row of level markers (done, current, open,
  locked) ending in the checkpoint. The practice page is replaced by the level page: story,
  Learn card, task, then **Next level** once it is passed.
- XP, mastery and completion rules are unchanged; a module still completes by its required
  activities and checkpoint.
- Authors split lessons into short Learn files. Long lessons still work, as reference.
