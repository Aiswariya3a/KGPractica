# ADR-0016: Step-by-step code, data-structure, SQL, and regex visualizations

**Status:** Accepted  
**Date:** 2026-12-13  
**Amends:** ADR-0001 (adds visualizable code blocks and defines the `interactive` data contract)

## Context

Learners should be able to *see* code run: each line, each variable, each object, the way Python
Tutor shows execution. Courses also teach data structures and algorithms, SQL, and regular
expressions. ADR-0001 allowed an `interactive` directive but never defined where its data comes
from. Live tracing is required for Python and SQL; C and Java code is not visualized.

## Decision

### Visualizations

| Feature | What the learner sees | Source |
|---|---|---|
| `viz:python-trace@1` | Step through Python: current line, call stack frames, variables, heap objects with reference arrows, output so far | **Live** trace in the Pyodide worker (`sys.settrace`) |
| `viz:sql-steps@1` | A `SELECT` taken apart clause by clause: FROM/JOIN → WHERE (kept and removed rows) → GROUP BY (groups) → HAVING → SELECT → ORDER BY → LIMIT. For `INSERT`/`UPDATE`/`DELETE`: table before and after, with changed rows highlighted | **Live**: sql.js runs derived queries |
| `viz:dsa@1` | Arrays, linked lists, stacks, queues, hash maps, trees, and graphs, with each step's changes highlighted | **Authored** step data in the course, or **derived** from a Python trace (lists as arrays, dicts as hash maps, objects with `next` as linked lists, `left`/`right` as trees) |
| `viz:regex@1` | A railroad diagram of the pattern, matches and capture groups highlighted in sample text | **Live** (Python `re` or JavaScript flavor) |
| `viz:mermaid@1` | Unchanged (ADR-0001) | Authored |

### How content uses them

1. **Visualizable code blocks.** A fenced block with info string `python trace` or `sql trace`
   renders as normal code plus a **Visualize** button. Nothing runs until the learner clicks it.
   The rule that fenced code is never *automatically* executed still holds. A `sql trace` block
   names its dataset: ```` ```sql trace dataset="shop" ````.
2. **`interactive` directive data contract.** `:::interactive{type="<viz>" id="<id>"}` loads
   `visualizations/<id>.json` from the module directory. The file is validated against
   `schemas/viz/<viz>.v<major>.schema.json` at content load. A missing or invalid file fails
   validation.
3. **Inside activities.** Code activities offer **Visualize my code** (Python and SQL) after a run.
   The `regex` activity always shows `viz:regex@1`.

SQL datasets are declared per module in `datasets/<name>.sql` (schema and seed statements,
executed in the sandboxed in-memory database) and limited in size (proposed: 1 MiB, 10,000 rows).

### Trace format and limits

- One trace schema (`schemas/execution-trace.schema.json`) describes steps: `line`, `event`
  (`call`, `line`, `return`, `exception`), `stack` (frames with locals), `heap` (objects by ID),
  and `stdout`. Authored C and Java traces could use the same format later; they are out of scope.
- Limits: 1,000 steps and 200 heap objects per trace (tunable). Beyond that the viewer says the
  trace was cut short and suggests a smaller input.
- Tracing runs with the ADR-0015 sandbox and limits. Visualizations never call the network.

### Presentation rules

All visualizations follow the cognitive-load rules in DESIGN.md §11: they open paused at step 1,
show only what changed in a step, use plain-language captions, give the learner control over pace,
and have a text equivalent.

## Consequences

- New dependencies: a SQL parser for SQLite (for clause decomposition), a JavaScript regex
  parser and a railroad-diagram renderer. Python tracing needs no new dependency.
- Complex SQL (subqueries, window functions, CTEs) gets the result plus `EXPLAIN QUERY PLAN`
  when clause-by-clause decomposition is not possible. The viewer says so.
- Schemas: `execution-trace`, `viz/dsa.v1`, `viz/sql-steps.v1`, `viz/regex.v1`, dataset limits.
- Tests: trace correctness on reference programs (recursion, aliasing, mutation, exceptions),
  step limits, each SQL clause stage, regex diagram fallback, keyboard stepping and screen-reader
  captions.
