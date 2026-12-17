# ADR-0029: Animated concept scenes

**Status:** Accepted  
**Date:** 2026-12-17  
**Amends:** ADR-0016 (adds `viz:scene@1` as an `interactive` visualization)

## Context

Lessons explain theory with Mermaid diagrams: static boxes and arrows. Many concepts are about
*movement and change*: commits travelling from a laptop to GitHub, a push being refused, a
request passing through a cache, a job waiting in a queue. Learners understand these better when
they watch the example happen one step at a time, and can compare two versions of it ("the push
is accepted" and "the push is rejected").

Courses may not ship scripts (AGENTS.md), and Lottie (ADR-0017) shows motion but has no steps,
no text equivalent per step, and no state the learner can inspect.

## Decision

Add **`viz:scene@1`**, an authored, declarative scene used through
`:::interactive{type="scene" id="<id>"}` with data in `visualizations/<id>.json`, validated against
`schemas/viz/scene.v1.schema.json`.

A scene has:

| Part | What the learner sees |
|---|---|
| `nodes` | Components as cards with a built-in icon (laptop, server, database, cache, cloud, repository, …), placed on a 0–100 grid. An optional `detail` opens when the learner selects the card. |
| `links` | Connections between components, straight or curved (`bend`), solid or dashed. |
| `scenarios` | One to four variants of the example. The learner switches between them; each starts at step 1. |
| `steps[].flows` | Labelled messages that travel along connections, in either direction, with a tone (neutral, success, warning, danger). |
| `steps[].nodes` | Component changes: status (working, done, warning, error, offline, each shown as a word and a mark as well as a colour), a note above the card, and the items it holds (commits, cache keys, jobs). State carries forward until changed. |
| `steps[].metrics` | Up to four figures above the scene ("Latency: 120 ms"). Numbers with the same unit count up to their new value. |
| `steps[].focus` | Components to emphasise; the rest are dimmed. |

Rendering (`src/viz/scene/`) is React SVG with a fixed icon set, so no course text or drawing
becomes markup. Its visual language:

- **Framing.** The drawing is cropped to what the scenario ever shows, across all its steps, so
  it fills the space without jumping between steps; small scenes keep a minimum width.
- **Components.** Cards with an icon badge coloured by kind (people and devices, code and
  servers, data, security, network), the name on up to two lines, a status pill (word, mark
  and colour), a speech-bubble note, and contents as chips joined like a timeline.
- **Connections.** A soft track under a crisp line with a direction arrow and a label pill. A
  label that doesn't fit between two cards is left out.
- **Messages.** When the learner steps forward, a message travels its connection with a
  glowing trail, the receiving card ripples in the message's tone, and the message fades as
  it is delivered. At rest (after arriving, after a jump, or under reduced motion) the step's
  messages show as tags in the middle of their connections.
- **Change.** Changed cards pulse once, a card entering the error state shakes once, a working
  card's ring spins for a few turns, uninvolved parts fade back, and figures count to their new
  value with a "+1" change badge.

It uses the shared `Stepper`, so DESIGN §11 holds: it opens paused at step 1, the learner sets
the pace, and every step has a caption. All motion follows a step the learner takes; none of
it loops. Reduced motion (the app setting or the system's) turns every animation off and shows
each step at rest. If animation frames are paused (a hidden window), timers still deliver
messages and settle figures. Each step has a text equivalent ("Read this step as text").

Validation in Rust checks unique IDs and that every link, flow, focus and component change refers
to a declared component or connection. Limits: 16 components, 32 connections, 4 scenarios,
60 steps per scenario, 8 messages per step, 8 items per component, 4 figures.

## Consequences

- No new dependency: geometry, motion (`requestAnimationFrame`) and icons are in-house.
- New schema `viz/scene.v1`, feature `viz:scene@1`, registry entry, and tests (schema and
  reference checks, stepping, scenarios, keyboard selection, reduced motion, accessibility).
- Courses that use scenes need an app version that supports `viz:scene@1`. Older apps show the
  visible compatibility error, as for any unsupported feature.
- Not included in v1: free-form drawings, parameters the learner can drag (such as a load slider
  that changes the outcome), and course-defined icons. Each would need a later ADR. Scenarios
  cover comparison for now.
