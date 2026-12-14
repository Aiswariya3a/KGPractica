# ADR-0021: Student name and register number at setup, and fork names

**Status:** Accepted  
**Date:** 2026-12-14  
**Amends:** ADR-0019 (setup steps), ADR-0011 (fork name), ADR-0003 (snapshot layout)

## Context

Trainers follow students through their public forks (ADR-0019). Until now each fork had the
course's name (`<login>/python-foundations-course`), so a trainer looking at many forks had only
GitHub logins to go by. These often don't match real names, and two students can share a name.
The institution identifies students by register number (for example `711726UCS123`).

## Decision

1. **Setup has five steps:** Git → **About you** → GitHub account → choose a course → download.
   "About you" asks for the learner's **name** and **register number** and shows them back for
   confirmation before saving. No date of birth or other personal data is asked: the register
   number already tells students with the same name apart.
2. **Checked by the app** (`src-tauri/src/services/profile.rs`):
   - **Register number:** spaces are removed and letters are capitalised, so small letters are
     fine. It must match the institution's format. The format is a build setting,
     `KGPRACTICA_REGISTER_NUMBER_FORMAT`; the default is `999999AAA999` (6 digits, 3 letters,
     3 digits). In a format, `9` is a digit, `A` is a letter, `|` separates alternatives, and
     other characters must appear as written. `KGPRACTICA_REGISTER_NUMBER_EXAMPLE` (default
     `711726UCS123`) is shown in the hint and in errors. Entries such as `26ucs34` are refused
     with "Enter your full register number, like 711726UCS123."
   - **Name:** 1–100 characters, in letters of any script, with spaces, `.`, `'` and `-`.
3. **Stored append-only** in SQLite (migration 0005, `student_profile`): the newest row is
   current. Settings → Your details lets a learner correct a mistake. A correction adds a row;
   no row is changed or deleted.
4. **Fork name** is `<register number in small letters>_<project code>`, for example
   `711726ucs123_pyf01`. The course's manifest may set `project_code` (2–20 characters,
   `a-z 0-9 -`); without it the content id is used. The fork is created with GitHub's fork
   `name` option.
5. **Existing forks are renamed once.** GitHub allows one fork of a repository per account,
   and answers a fork request with the existing fork. If that fork has another name (as forks
   from 0.2 do), the app renames it with `PATCH /repos/{owner}/{repo}`; GitHub redirects the
   old address, including for Git. Renaming is best effort: if GitHub refuses, the fork keeps
   its name and still works. Nothing is deleted and no history changes.
6. **Learners from 0.2** have a fork but no details. When they next open the course, they are
   asked for their details, and their fork is then renamed. They can choose "Do this later".
7. **Submissions include `submissions/student.json`** (`student.schema.json`): the current name
   and register number, and every earlier version, so the trainer sees corrections.

## Consequences

- The learner's name and register number are **public**, in the fork name and in
  `student.json`, like the rest of the fork (ADR-0019). The product owner accepted this. The
  date of birth is not collected.
- A trainer can sort and search forks by register number and course code without a server.
- The register-number format is per build, not per course, because setup asks for it before
  a course is chosen. An institution with another format sets the build variable.
- The local clone keeps its original `origin` address after a rename and relies on GitHub's
  redirect. Creating a new repository with the old name would break that redirect; the push
  then fails with a visible error, and nothing is lost.
