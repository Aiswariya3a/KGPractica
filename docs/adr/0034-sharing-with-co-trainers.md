# ADR-0034: Sharing a course with co-trainers by GitHub username

- Status: Accepted
- Date: 2026-12-18

## Context

Students' apps encrypt checkpoint interruptions (ADR-0012) and, in protected courses, their work (ADR-0030) to the course's `trainer_recipients`. Adding a co-trainer meant asking them for their `age1…` key, editing `manifest.json` by hand, raising the version and tagging a release. Course creators also had to remember to add their own key. Trainers asked for document-style sharing: type a GitHub username and that person can read the course's student work.

Encryption needs the co-trainer's public key, which exists only on their device. GitHub has no place for it, and the app has no server (AGENTS.md invariant 2).

## Decision

- **Key directory on GitHub.** In Teach, a trainer can choose **Let course owners find me**. The app creates a public repository `kgpractica-keys` in their account (with the existing `public_repo` scope) and commits `teaching.pub`: one public key per device, at most five, newest kept. Only public keys leave the device. Nothing is published without that click.
- **Share dialog.** On a course's gradebook page, **Share** lists who has access (the signed-in trainer, co-trainers by username, the organization key, and unlinked keys) and adds a co-trainer by username. The app looks the person up (`/users/{login}`), checks that their `kgpractica-keys` is a public non-fork repository owned by that same account ID, and reads their keys.
- **One commit, one release.** Sharing or removing someone writes `manifest.json` (new `trainer_recipients`, patch version raised above every release), the course file's matching `version`, and `trainers.json` (login, GitHub ID, keys, date; public data only) as one commit through the Git data API, moves the default branch without force, and creates the `v{version}` tag when the course follows release tags. Text edits keep the original layout and are verified by parsing: if anything else would change, nothing is written.
- **Safety checks.** The account needs write, maintain or admin access. Sharing is refused when the default branch has commits after the newest release tag, so unreleased work is never published by accident. At most ten keys; a protected course keeps at least one; you cannot remove yourself.
- **Co-trainer access.** The gradebook (ADR-0033) also admits a reader without write access when this device holds a key for one of the course's recipients. Teach offers **Open a course shared with you** for courses outside the trainer's own account or organizations.
- **Course skill.** `protect.mjs` adds the signed-in creator automatically (`gh api user`), records them in `trainers.json`, still protects the course for the creator while the organization key is unpublished (the release `--check` keeps failing until it is), and `--share LOGIN…` adds co-trainers from their published keys.

## Consequences

- Sharing changes the course for everyone, so each change is a new patch version that students receive like any update. Access covers work sent after students update.
- Removing someone stops new work being readable for them. What they could already decrypt stays readable to them; the dialog says so.
- Whoever controls a GitHub account controls its published keys, the same trust the app already places in GitHub sign-in. A course owner should share only with people they know.
- `trainers.json` is an extra public file in the course root. The validator accepts extra files; it is not content.
- Branch protection on the course's default branch makes the app's commit fail with a message to edit `trainer_recipients` by hand.
