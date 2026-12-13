# ADR-0001: Markdown directive allowlist for v1

**Status:** Accepted  
**Date:** 2026-12-13  
**Amended by:** ADR-0016 (visualizable code blocks, `interactive` data contract), ADR-0017 (`video`, `video-embed`, `animation`)

## Context

`ARCHITECTURE.md` §7 listed `callout`, `image`, `video-link`, `interactive`, and Mermaid.
`CONTENT_SPECIFICATION.md` §6 listed only `callout`, `image`, and `interactive`. The renderer
needs one definitive allowlist.

## Decision

The v1 lesson Markdown allowlist is the full set:

| Construct | Syntax | Feature required in manifest |
|---|---|---|
| Callout | `:::callout{type="info|tip|important|warning" title="..."}` … `:::` | none (core) |
| Image | `:::image{src="relative/path.png" alt="..."}` `:::` | none (core) |
| Video link | `:::video-link{url="https://..." title="..." transcript="relative/path.md"}` `:::` | none (core) |
| Interactive | `:::interactive{type="<viz-name>" id="..."}` `:::` | `viz:<viz-name>@<major>` |
| Mermaid diagram | fenced code block with info string `mermaid` | `viz:mermaid@1` |

Rules:

- Core directives (`callout`, `image`, `video-link`) are part of the `schema_version` contract.
  Adding or changing one requires a schema version change.
- `image.alt` is required and non-empty.
- `video-link.url` must use `https`. The app never fetches or embeds the video; the learner
  explicitly opens it in the system browser. `transcript` is required and must resolve to a
  local file inside the content root (DESIGN §8 requires captions/transcripts).
- `interactive.type` must be a visualization registered by the app. It cannot carry code.
- Mermaid source is parsed by a bundled renderer with scripting disabled, limited to
  5,000 characters and 100 nodes per diagram (proposed defaults). Each diagram must be
  followed by a text description in the lesson; CI review checks this.
- Any other directive fails content validation. If one reaches the renderer anyway, it renders
  as a visible "unsupported content" block.

## Consequences

- Course authors can use diagrams and videos from v1.
- The app must bundle and keep a Mermaid renderer updated, and test it against hostile input.
- `ARCHITECTURE.md` §7 and `CONTENT_SPECIFICATION.md` §6 are aligned to this table.
