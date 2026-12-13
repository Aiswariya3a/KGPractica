# ADR-0006: Git operations through the system Git CLI

**Status:** Accepted  
**Date:** 2026-12-13

## Context

`AGENTS.md` allowed either a bundled Git implementation or a controlled Git CLI. The options were
an embedded Rust library, a bundled binary, or the learner's installed Git.

## Decision

- KGPractica uses the **learner's installed `git` executable**.
- **Git is required at setup.** The welcome flow detects `git`, checks its version against the
  minimum supported version (proposed: 2.34), and does not continue until a supported Git is found.
  It shows platform-specific install guidance and a "Check again" action.
- After setup, learning stays fully offline. Git is only needed for clone, content update, commit,
  and push.
- Invocation rules (Rust service only; the webview never runs Git):
  - spawn `git` directly with an argument array, never through a shell;
  - pass a fixed allowlist of subcommands (`clone`, `fetch`, `pull --ff-only`, `status`, `add`,
    `commit`, `push`, `remote`, `rev-parse`, `merge-base`, `diff`, `log`, `version`, and
    `ls-remote` — see the amendment below);
  - never force-push, delete branches, or rewrite history (ADR-0009);
  - disable interactive prompts and repository hooks for every call (for example
    `GIT_TERMINAL_PROMPT=0` and an empty hooks path);
  - only `https://github.com/...` remotes are accepted;
  - the OAuth token is supplied through a short-lived credential mechanism owned by the app. It
    never appears in command-line arguments, remote URLs, `.git/config`, or logs;
  - set timeouts on every call and capture output with size limits;
  - redact paths and credentials from errors shown to the user.
- Re-check the Git version at startup; if Git is later removed, show a "Git required" state on Git
  features only, without blocking learning.

## Consequences

- Smaller app, no bundled Git to patch, but behavior depends on learners' Git versions and
  configuration. Integration tests must cover the minimum and latest supported Git versions on
  all three platforms.
- Learners without Git cannot install a course until they install it.
- The architecture table and `AGENTS.md` Git line are updated.

## Amendment (2026-12-13): `ls-remote` for course preview

`ls-remote` is added to the allowlist. It is read-only and lists a repository's default branch,
branches, and tags before anything is downloaded, so the Welcome flow can show the source and let
the learner pick a release (DESIGN §4). It runs with prompts and credential helpers disabled, so
it only succeeds for repositories readable without signing in; the preview therefore shows them
as public. This avoids an HTTP client and GitHub API rate limits during setup.

Implementation notes (`crates/kgpractica-git`): user and system Git configuration are ignored
(`GIT_CONFIG_NOSYSTEM`, an empty app-owned global config) and inherited `GIT_*` variables are
removed. Settings are passed through `GIT_CONFIG_COUNT`, which overrides repository config:
an empty hooks path, `core.fsmonitor=false`, `core.symlinks=false`, no credential helper or askpass,
and only the `https` protocol.

