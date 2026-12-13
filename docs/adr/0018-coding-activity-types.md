# ADR-0018: Coding activity types: multi-language code, SQL, regex, and TDD

**Status:** Accepted  
**Date:** 2026-12-13

## Context

The v1 activity set has `code-editor`, `predict-output`, and `debugging`, all Python-only.
Courses also need C and SQL exercises, regular-expression practice, and test-driven development
(TDD). These must use the runtimes and test harness from ADR-0015.

## Decision

### Changes to existing types (contract not yet released, so no version bump)

`code-editor`, `debugging`, and `predict-output` gain a required `language`: `python`, `c`, or
`sql`. The matching `runtime:<language>@1` feature must be declared. Test cases use the
ADR-0015 harness.

### New types

| Type | Feature | Learner task | Scoring (application service) |
|---|---|---|---|
| `sql-query` | `activity:sql-query@1` | Write a query against a module dataset (ADR-0016) | Result set compared with the expected one: column names, values, and row order only when `order_matters` is `true` |
| `regex` | `activity:regex@1` | Write a pattern (`flavor`: `python` or `javascript`) that must match the given strings, must not match others, and optionally extracts expected groups | Fraction of cases correct |
| `tdd` | `activity:tdd@1` | Python only in v1, with `unittest`. **Red:** write tests from a specification. **Green:** write the implementation. **Refactor:** optional; tests must stay green | Red: the learner's tests pass against the author's reference solution and fail against each author-supplied *mutant* (a buggy variant). Green: the implementation passes the learner's tests and the author's hidden tests. Each part reported separately |

- Reference solutions and mutants are in the course content and therefore readable by a learner
  (CONTENT_SPECIFICATION §7). This is acceptable for practice; use trainer review for high stakes.
- Regex evaluation runs in the worker with the time limit, so catastrophic backtracking stops at the
  limit instead of freezing the app.

### The code workspace ("coder")

One shared workspace for all coding activities:

- CodeMirror 6 editor with language modes (Python, C, SQL), line numbers, bracket matching,
  auto-indent, find, and keyboard shortcuts (Ctrl/Cmd+Enter run, Ctrl/Cmd+Shift+Enter run tests,
  Esc leaves the editor).
- Fixed regions: instructions (left), editor (centre), and **one** of output, tests, console, or
  visualization (right, switched by tabs).
- Console with interactive input (ADR-0015).
- Test results: summary first; the first failing test opens with an expected-vs-actual diff.
- Compiler and runtime errors: a plain-language first line, the original message behind "Show
  full error", and the error line highlighted in the editor.
- Reset to starter code (with confirmation); code drafts autosave locally.

## Consequences

- New schemas: `activities/sql-query.v1`, `activities/regex.v1`, `activities/tdd.v1`; `language`
  added to three existing schemas.
- The ADR-0007 XP rules apply unchanged. Partial scores (tests, cases) use `score / max_score`.
- Component tests per type: success, failure, hints, keyboard-only, accessibility, timeout.
