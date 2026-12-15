# ADR-0028: Windows and Linux only; macOS is not supported

**Status:** Accepted  
**Date:** 2026-12-16  
**Amends:** AGENTS.md (Testing: packaging smoke tests), ARCHITECTURE.md §1 and §10, PRODUCT.md

## Context

KGPractica was planned for Windows, macOS and Linux. The macOS build needs an Apple Developer
account for signing and notarization, a paid macOS CI runner, and a manual release checklist
because the macOS webview has no WebDriver for the smoke test. The learners and trainers who use
KGPractica are on Windows and Linux. The publisher decided to stop supporting macOS.

## Decision

1. **Supported systems.** KGPractica is built, tested and released for Windows and Linux only.
2. **CI.** `ci.yml` runs on Windows and Linux. There is no macOS job.
3. **Releases.** `release.yml` builds Windows (NSIS and MSI) and Linux (AppImage and deb). No dmg
   is built, no Apple signing secrets are read, and `latest.json` lists no macOS platform.
4. **Code.** Portable code stays portable. Platform branches and comments that mention macOS
   (credential store, path handling, the Git install hint) are left in place; they cost nothing and
   keep a future return possible. Nothing new is added for macOS.
5. **Content rules.** Course path rules that guard against case-insensitive file systems stay,
   because course authors may still write courses on a Mac and Windows is case-insensitive too.

## Consequences

- No Apple Developer account, Apple secrets or macOS runner minutes are needed.
- Learners on a Mac cannot install KGPractica. Returning to macOS needs a new ADR that restores the
  CI job, the release build, signing and the manual checklist.
- Releases already published with a macOS dmg (up to v0.3.1) keep it, but those Mac installs
  receive no further updates.
