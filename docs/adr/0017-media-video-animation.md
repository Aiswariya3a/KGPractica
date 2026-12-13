# ADR-0017: Local video, click-to-load online video, and animations

**Status:** Accepted  
**Date:** 2026-12-13  
**Amends:** ADR-0001 (adds `video`, `video-embed`, and `animation` directives)

## Context

ADR-0001 allowed only `video-link`, which opens a URL in the system browser. Courses need video
inside the lesson and animations that explain motion (for example, an algorithm running). The
app must stay offline-capable, private by default, and free of course-supplied scripts. The main
window is cross-origin isolated (ADR-0015), which blocks most third-party iframes.

## Decision

| Directive | Feature | Behavior |
|---|---|---|
| `:::video{src="assets/x.mp4" captions="assets/x.vtt" title="..." poster="assets/x.png"}` | `media:video@1` | Local MP4 (H.264/AAC) or WebM file played offline in the lesson with the native player. `captions` (WebVTT) is **required**. Served through the `kgpractica-asset:` protocol with path, type, and size checks (proposed: 50 MiB per file; GitHub rejects files over 100 MB). |
| `:::video-embed{provider="youtube" id="..." title="..." transcript="assets/x.md"}` | `media:video-embed@1` | Online video from an allowlisted provider (`youtube` via `youtube-nocookie.com`, `vimeo`). Nothing loads until the learner clicks **Play online video**. It then opens in a **separate player window** that navigates to the provider's embed URL. That window has no app commands (capabilities apply to the main window only) and is not cross-origin isolated. `transcript` is required and shown inline, also when offline. |
| `:::animation{src="assets/x.lottie" alt="..." loop="false"}` | `media:animation@1` | Lottie (`.lottie` or `.json`) rendered by the dotLottie WebAssembly player, which does not evaluate expressions or scripts. GIF, APNG, and animated WebP stay with `image`. |
| `video-link` | core | Unchanged (ADR-0001). |

Rules:

- **Reduced motion and focus:** animations and video never autoplay. Animations show their first
  frame with a play button. Under `prefers-reduced-motion` they also show a step-through slider
  instead of continuous playback. Every animation needs `alt` text describing what it shows.
- **Privacy:** no request reaches a video provider until the learner clicks. The consent prompt
  names the provider.
- **Offline:** `video-embed` shows "Online video unavailable offline" plus the transcript.
- Unknown providers, non-`https` embeds, missing captions or transcripts, and oversize files fail
  content validation.

## Consequences

- New dependency: the dotLottie WebAssembly player (pinned).
- A second, narrowly configured window type (video player) with its own CSP and no IPC.
- CONTENT_SPECIFICATION §6 and §10 list the new directives and size limits.
- Tests: hostile media (wrong MIME type, oversize, traversal), no network request before the click,
  offline fallback, reduced motion, captions present.
