# Publishing course updates

Learners choose when to update a course: in KGPractica, **Settings → Course content → Check for updates**. The app downloads the new version, validates it, and shows the learner what changes before anything is installed. Their progress, answers and submissions are never changed by an update, and they can go back to the version they had.

## Release with tags

Learners who installed from a release tag (for example `v1.0.0`) are offered newer tags, newest first, ordered by version number (`v1.10.0` comes after `v1.9.0`). Raise `content_version` in `manifest.json` with each release: the learner sees it as "Version 1.0.0 → 1.1.0".

Learners who installed from a branch are told when the branch has new commits. Tags are better: every learner on `v1.1.0` sees exactly the same course.

## What learners see

| Your change | Shown as | Learner's progress |
|---|---|---|
| New module or activity | New | Starts unattempted |
| Edited lesson text | Updated lesson | Unchanged |
| Edited activity, same `id` and `version` | Updated activity | Earlier attempts and passes still count |
| Activity removed | No longer in the course | Attempts and XP kept |
| Same `id`, higher `version` | No longer in the course, and new | Earlier attempts still count, with a note on the activity; passing again earns no second XP |

Keep `id`s stable. Renaming an id makes the activity count as removed plus new.

## What is refused

An update the app can't use is refused, and the learner keeps their current version. This covers:

- content that fails validation (run `kgpractica-validate` in your CI first);
- content needing a newer app (`minimum_app_version`) or a feature the app lacks;
- a different `content_id`;
- a top-level `submissions/` folder.

A learner can't update while an assessment is open.
