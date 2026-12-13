# ADR-0015: Multi-language code runtimes, test harness, and runtime packs

**Status:** Accepted  
**Date:** 2026-12-13  
**Amends:** ADR-0002 (adds the `runtime` and `media` feature namespaces), ARCHITECTURE §8

## Context

Courses teach Python, C, SQL and, later, Java, with real program input and output, test cases,
regular expressions, and test-driven development. Everything must run offline, and course-supplied
code (starter code, tests, datasets) must never run outside a sandbox (AGENTS.md security rules).
Native compilers on the learner's machine would execute course code with full user privileges.
WebAssembly runtimes in a Web Worker do not.

## Decision

### Runtimes

| Feature | Language | Engine (pinned) | Ships as |
|---|---|---|---|
| `runtime:python@1` | Python 3 | Pyodide | **Bundled** with the app |
| `runtime:sql@1` | SQL (SQLite dialect) | sql.js (SQLite compiled to WebAssembly) | **Bundled** with the app |
| `runtime:c@1` | C (C17 + libc via WASI) | Clang/LLD compiled to WebAssembly (`@yowasp/clang`), program run with a WASI shim | **Runtime pack**, downloaded on demand |
| Java | — | Deferred. A later ADR decides the runtime (CheerpJ licensing or a sandboxed native JDK) | — |

- Each runtime runs in its own dedicated Web Worker with no IPC access, no network (`fetch`,
  `XMLHttpRequest`, `WebSocket`, `importScripts` replaced with stubs that throw), and only an
  in-memory filesystem.
- C programs get a WASI environment with in-memory preopens only, no sockets, and fuel/time limits.
- SQL runs against an in-memory database; `ATTACH` is limited to in-memory databases.
- The limits from ADR-0013 apply to every run: 30 s wall clock (the worker is terminated and
  recreated), 2 MiB output. C compilation has its own 60 s limit.

### Feature identifiers

ADR-0002's regex becomes `^(activity|viz|runtime|media):[a-z][a-z0-9-]*@[1-9][0-9]*$`. A course
declares every runtime it uses (for example `runtime:c@1`), with the same rules as ADR-0002: all
missing features are reported together before the learner starts.

### Runtime packs (on-demand download)

- Runtimes not bundled are published as **runtime packs** on the app's GitHub Releases: a
  `.tar.zst` archive plus an entry in a signed `runtime-packs.json` index (name, version, size,
  SHA-256).
- The index is signed with a dedicated Ed25519 key (separate from the updater key); the public
  key is compiled into the app. The private key is stored like the updater key (protected release
  environment, never in source control).
- A pack is downloaded only after the learner agrees ("This course needs the C runtime, about
  N MB. Download now?"). The download is verified (signature, SHA-256, archive-expansion limits,
  no paths outside the pack directory) before it is unpacked into `<app-data>/runtimes/<name>/<version>/`.
- After installation, the runtime works offline. A missing pack shows a "runtime required"
  state on the affected activities only, not the whole course.

### Interactive input

Programs can read standard input interactively (`input()`, `scanf`). The worker blocks on a
`SharedArrayBuffer` until the learner submits a line in the console. This requires cross-origin
isolation: the main window is served with `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`, and the `kgpractica-asset:` protocol sends
`Cross-Origin-Resource-Policy: cross-origin`. Test runs never wait for interactive input: stdin
comes from the test case, and reading past its end gets end-of-file.

### Test harness (all languages)

A test case declares:

| Field | Meaning |
|---|---|
| `id`, `name` | Stable ID and learner-facing name |
| `visible` | Shown to the learner before running (`true`) or only after a failure (`false`). Hidden tests are not secret (CONTENT_SPECIFICATION §7). |
| `stdin` | Text fed to standard input |
| `args` | Command-line arguments (C) |
| `files` | Small read-only input files placed in the in-memory filesystem |
| `expected` | Any of `stdout`, `stderr`, `exit_code` |
| `compare` | `exact`, `trimmed`, `ignore_whitespace`, `tokens`, `unordered_lines`, `regex`, or `float` (with `tolerance`) |
| `timeout_ms` | Per-test limit, at most the 30 s run limit |
| `check` | Python only: an assertion snippet run after the learner's code, in the same namespace |

The application service recomputes the score from per-test results (ARCHITECTURE §6). The UI
shows a summary first; the first failing test opens with an expected-vs-actual diff.

## Amendment (2026-12-14): what a pack contains

Implementing the C pack refined the decision. These changes keep the original guarantees:

- **Packs contain data only.** The C pack holds `@yowasp/clang`'s WebAssembly modules and its sysroot archive. The compiler's JavaScript (`bundle.js`, 254 KB) ships inside the app, pinned by SHA-256 in `runtimes.lock.json` like Pyodide. The worker redirects the bundle's five resource fetches to the installed pack and refuses all others. Nothing downloaded is ever run as script, and the Content-Security-Policy stays `script-src 'self'`.
- **Exact versions.** Each app version needs the pack version that matches its bundled code. The app asks the index for exactly that version.
- **The index lists every file.** Each pack's index entry lists every file with its size and SHA-256. Unpacking accepts only those files, as plain regular files, and checks each one. Symlinks, extra files, traversal and duplicates are rejected and the whole download is discarded.
- **The index keeps old versions.** The release script keeps earlier pack versions when it publishes a new one, so older app releases keep working.
- **Build settings, not source.** The index URL and the public key are build-time settings. A build without them works but cannot download packs.
- **TLS provider.** Downloads use reqwest with rustls on the `ring` provider, which needs no CMake or NASM on Windows. rustls marks `ring` deprecated only because it lacks post-quantum key exchange. Pack integrity rests on the Ed25519 signature and the SHA-256 hashes, not on TLS.
- **Time limits for C.** Compiling gets 60 s. The run limit starts only when the worker reports that the program is running. Loading the compiler data at start-up may take up to 3 minutes.

## Consequences

- New dependencies: sql.js and `@yowasp/clang` plus a WASI shim. Pyodide is unchanged.
- Bundled runtimes add roughly 20–30 MB. The C pack is roughly 50–100 MB and is downloaded only
  for courses that need it.
- Cross-origin isolation constrains embedding third-party content in the main window (ADR-0017
  uses a separate window for online video).
- Tests: each runtime's sandbox (network stubs, filesystem, limits, recovery after a timeout),
  every comparison mode, interactive input, pack signature/hash/expansion-limit failures.
