# ADR-0013: Confirmed v1 parameters

**Status:** Accepted  
**Date:** 2026-12-13

## Context

Several values in ARCHITECTURE.md, DESIGN.md, and ADR-0001/0006/0007 were marked "proposed" and
listed as open questions in the ADR index. The product owner has reviewed them.

## Decision

| Parameter | Confirmed value | Previously proposed | Source |
|---|---|---|---|
| Minimum supported Git version | 2.34 | 2.34 | ADR-0006 |
| Pyodide wall-clock limit per run | **30 s** (worker terminated and recreated on timeout) | 10 s | ARCHITECTURE §8 |
| Pyodide output limit per run | **2 MiB** | 1 MiB | ARCHITECTURE §8 |
| Minimum window size | 1024 × 640 logical pixels | same | DESIGN §9 |
| GitHub OAuth scope | `public_repo` | same | ARCHITECTURE §9 |
| Mermaid diagram limit | **10,000 characters, 200 nodes** | 5,000 / 100 | ADR-0001 |
| XP pass ratio | 0.7 | same | ADR-0007 |
| XP improvement bonus ratio | 0.2 | same | ADR-0007 |
| Hint penalty per hint | 10 % | same | ADR-0007 |
| Hint multiplier floor | 50 % | same | ADR-0007 |
| Module mastery assessment threshold | 90 % | same | ADR-0007 |
| Trainer verification mode (ADR-0010) | Superseded by ADR-0012 | proposed | ADR-0010 |

These values live in one place in code (`src-tauri/src/progress/params.rs` and
`src-tauri/src/content/limits.rs`, mirrored for the frontend runner) and are covered by tests.

## Consequences

- ARCHITECTURE §8 and CONTENT_SPECIFICATION §6 show the confirmed values.
- ADR-0001's numbers were explicitly "proposed defaults"; this ADR confirms them without editing
  ADR-0001 in substance.
- Changing any value later requires a new ADR. XP already awarded is not recalculated downwards
  (ADR-0007), except where ADR-0014 freezes XP after confirmed tampering.
