# ADR-0002: Feature identifiers and declaration rule

**Status:** Accepted  
**Date:** 2026-12-13  
**Amended by:** ADR-0015 (adds the `runtime` and `media` namespaces)

## Context

`CONTENT_SPECIFICATION.md` §3 said every renderer requirement must be listed in
`required_features`. §12 said only "non-baseline" ones, but no baseline was defined.
It was also unclear whether visualizations share a namespace with activity types.

## Decision

1. **Every feature is declared.** There is no implicit baseline. A manifest's
   `required_features` lists every activity renderer and every visualization that the
   course uses. Core Markdown directives (ADR-0001) are not features; they belong to
   `schema_version`.
2. **Namespaced identifiers.** Feature IDs use `namespace:feature-name@major-version`:
   - `activity:<type>@<major>` — activity renderers, e.g. `activity:multiple-choice@1`.
   - `viz:<name>@<major>` — lesson visualizations, e.g. `viz:memory-visualizer@1`, `viz:mermaid@1`.
3. Regex: `^(activity|viz):[a-z][a-z0-9-]*@[1-9][0-9]*$`.
4. Content validation fails if:
   - an activity or visualization is used but its feature is not declared; or
   - a declared feature is not supported by this app version (all missing features are
     reported together, before the learner starts).
   Declaring a feature that is never used produces a warning, not an error.

## Consequences

- CI and the app share a single, mechanical check, with no baseline list to drift.
- The activity document still uses plain `type` and `version`; the app maps them to
  `activity:<type>@<version>`.
- `AGENTS.md`, `ARCHITECTURE.md` §6/§11, and `CONTENT_SPECIFICATION.md` §3/§12 are updated.
