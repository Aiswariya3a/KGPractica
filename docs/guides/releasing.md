# Releasing KGPractica

Releases are built by `.github/workflows/release.yml` when a maintainer pushes a `v*` tag. The workflow produces a **draft** GitHub Release with signed installers and signed updater metadata (`latest.json`). Nothing reaches learners until a maintainer publishes the draft.

## One-time setup

1. **Updater signing key.** Run `npm run tauri signer generate -- -w kgpractica-updater.key` on a trusted machine and choose a password. Never commit the key file; keep an offline backup. Losing it means installed apps can no longer verify updates.
2. **Protected environment.** In the GitHub repository: Settings → Environments → New environment `release`. Require a reviewer and allow only `v*` tags to deploy. Pull requests never run in it.
3. **Environment secrets** (private):
   - `TAURI_SIGNING_PRIVATE_KEY`: the contents of `kgpractica-updater.key`.
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password.
   - Optional macOS signing and notarization: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`. Without them macOS shows an "unidentified developer" warning.
     - Leave **all** of them unset to build unsigned. Signing starts as soon as `APPLE_CERTIFICATE` has any value.
     - `APPLE_CERTIFICATE` is the **base64 text** of a "Developer ID Application" certificate exported from Keychain Access as `.p12` (certificate and private key). Encode it on macOS with `base64 -i certificate.p12 | pbcopy`, or in PowerShell with `[Convert]::ToBase64String([IO.File]::ReadAllBytes("certificate.p12")) | Set-Clipboard`, and paste the result.
     - `APPLE_CERTIFICATE_PASSWORD` is the password chosen when exporting the `.p12`.
     - "SecKeychainItemImport: Unable to decode the provided data" in the macOS job means one of these two is wrong.
4. **Environment variables** (public, compiled into the app):
   - `KGPRACTICA_UPDATER_PUBLIC_KEY`: the public key from step 1 (`kgpractica-updater.key.pub`).
   - `KGPRACTICA_GITHUB_CLIENT_ID`: the GitHub OAuth App client id ([how to register it](github-oauth-app.md)). Required: without it, setup cannot finish (ADR-0019).
   - `KGPRACTICA_RUNTIME_PACK_PUBLIC_KEY`: the runtime pack index key.

The update address is derived from the repository: `https://github.com/<owner>/<repo>/releases/latest/download/latest.json`. It always points at the newest *published* release.

## Making a release

1. Set the same version in `package.json`, `src-tauri/tauri.conf.json` and the root `Cargo.toml` (`[workspace.package]`). Merge to `main` with CI green.
2. Tag the merge commit and push the tag: `git tag v0.2.0 && git push origin v0.2.0`.
3. The workflow runs:
   - checks that the tag matches every version field;
   - runs the tests;
   - builds Windows (NSIS and MSI), macOS (universal dmg) and Linux (AppImage and deb) in the `release` environment;
   - signs the updater artifacts and creates the draft release;
   - runs the smoke test on Windows and Linux in a separate job without access to the secrets. The smoke test launches the built app, waits for the Welcome screen, and checks that the Git check works over IPC.
4. Approve the `release` environment when asked, and wait for all jobs to pass.
5. Do the manual checks below, write the release notes in the draft, then **publish** it. Release notes are shown to learners as plain text.

## Manual checks before publishing

**macOS** (no WebDriver for the macOS webview):

- [ ] The dmg opens and the app starts; Welcome shows "Welcome to KGPractica" and asks for a course address (Git found).
- [ ] Install a real course, open a lesson, and complete one activity.
- [ ] Settings → Help and diagnostics shows the report, with no folder names from the Mac.

**Upgrade from the previous release** (at least on Windows; ideally on all three systems):

- [ ] Install the previous published release, install a course, complete activities, start and finish an assessment, and submit once.
- [ ] Settings → App updates → Check: the new version is offered, with its notes.
- [ ] Install and restart: the app reopens on the new version.
- [ ] Home shows the same XP and progress; Achievements and Submissions are unchanged; Settings → Help and diagnostics shows the attempt log intact and no integrity flags.
- [ ] Start an assessment, then check that installing the app update is refused until it is finished.

## If something goes wrong

- **A bad build is still a draft:** delete the draft release and the tag, fix the problem, and tag again.
- **A bad release is published:** publish a fixed, higher version. Never re-use a version number. Never publish an older build as "latest": the app refuses downgrades and requires the signed version to match.
- **The signing key leaked:** generate a new key and release a version signed with the old key whose build contains the new public key. Every later release is signed with the new key.
