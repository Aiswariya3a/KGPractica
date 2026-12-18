---
name: create-kgpractica-course
description: Build, validate or revise an offline KGPractica course repository from a subject, syllabus or project brief. Produce scaffolded lessons, live visual examples, practice levels, transfer checkpoints and a safe release handoff.
---

# Create a KGPractica course

Use assets/course as a working example. It is a six-module Python course. Copy its contents into a clean course root, excluding the surrounding skill and app. For other subjects replace every sample fact, identifier and feature. Use references for exact field names and limits. Preserve existing learner-facing IDs when revising a release.

## Design backwards from a practical task

Identify the learner, starting knowledge, target artifact, runtime, time budget and evidence of success. State reasonable assumptions if unspecified. Write one observable outcome. Break the task into a prerequisite graph from first use through independent troubleshooting. Map each skill to a lesson, a worked example, guided practice, an unfamiliar checkpoint and a final integration task. Give the final module a real constraint such as invalid input, latency or a capacity limit.

## Write the repository

For all SOI-AD courses, enable submission encryption by default. Identify the intended creator’s numeric GitHub ID from their signed-in account (for example, `gh api user --jq .id` when the authenticated user is the creator). Keep the first manifest commit linked to their GitHub account. Teach saves only the public recipient in a local authoring file. For a different device use the creator's verified public Teach recipient instead of their numeric ID. Do not choose an agent or collaborator’s identity by default. Never read, generate, request or publish a private key. For courses outside SOI-AD use their own trusted recipients. Do not add SOI-AD as a recipient.

From the installed skill folder, after writing the manifest, run `node scripts/protect.mjs COURSE_ROOT CREATOR_ID_OR_PUBLIC_RECIPIENT` for SOI-AD. This fetches the published organization recipient, enables protection, preserves existing recipients, adds the creator and requires 0.5.0 or later. Verify existing recipients remain authorized before publication. Run `node scripts/protect.mjs COURSE_ROOT --check`. If the public configuration is unavailable or the creator key is missing, finish a local draft, identify the missing public configuration and block publication. Never fall back to plaintext or copy the helper into a student course.

Public SOI-AD originals are discovered automatically from the default branch. No course-specific Actions keys or workflows for submission collection are needed. Existing courses need a version bump and a new student submission to participate. Do not rewrite existing releases, history or submissions.

Animated scenes (`viz:scene@1`) and `protect_submissions` both require KGPractica 0.4.0 or later. For either feature set `minimum_app_version` to at least `0.4.0`.

1. Set matching content_id and course id, content_version and course version, minimum_app_version, project_code and course_file. Use stable lowercase hyphenated IDs. Declare every used activity, runtime, visualization and media feature in required_features. Remove unused declarations. Keep trainer materials in a separate private workspace with separate history.
2. In course.json supply title, description, language, subject, outcome, skills and ordered module references. Each path points to a directory with module.json. Match order and IDs. Use prerequisites that exist and avoid cycles. Include estimated_minutes, difficulty, learning_objectives, skills, xp_reward, completion rules, lesson_file, activities_file and assessment_file. List practice levels in teaching order. For adaptive practice in 0.5.0+, set minimum_app_version accordingly. Give each level one primary_skill listed in the module and a practice_rating from 400 to 2400 (1000 is introductory). Provide at least three distinct practice activities per skill in a module when mastery estimates are expected. Omit both fields for older apps. Each level references an activity and can carry a short learn file and story with title, scenario, context and task.
3. Write the complete lesson.md and focused learn pages. Begin with a real problem, define each new word and show the starting state. Use at least two level-two headings for section mode. Before a visual, ask for a prediction. Walk through the state change, explain the first surprising step, ask for one modification and give a second example with a boundary case. Close with a precise task and example input and output. Avoid repeated boilerplate.
4. Use fenced python trace blocks as in the example for live state changes. For other topics use a supported diagram or a schema-backed scene. For example place visualizations/flow.json in the module and reference it with the following directive when using scene data.

~~~markdown
:::interactive{type="scene" id="flow"}
:::
~~~

Provide text equivalents, meaningful labels and an offline path. Never embed executable HTML, native scripts, secrets, external tracking or arbitrary plugins. Verify the visual actually advances and illustrates the stated change.
5. Author activities.json as an array of versioned activities. Start with a scaffold, then remove support. For coding tasks provide the input format, starter code and normal, boundary and failure tests. Verify expected values independently. Include hints for practice. Avoid asking learners to copy the traced example. Use distinct transfer problems for assessment.json. Reference the correct activity IDs and set points, required flags, pass threshold, time and retry policy. Check that a beginner can reach the checkpoint and a failed attempt has a useful recovery path.
6. Public offline grading exposes test cases and any embedded keys, including hidden tests. Prefer open performance tasks and private trainer evaluation for consequential judgments. Never put worked checkpoint solutions, instructor keys, private tests or grading credentials in the public tree or its history. Use a clean release repository. Keep submissions/ reserved for the desktop client.

## Protect and verify

The sample is an unconfigured source template. Never publish it unchanged. Confirm the protected manifest contains both approved recipients and test a synthetic submission. Public metadata, filenames, fork names and prior history remain visible. Never commit decrypted work.

Add .github/workflows/course-check.yml from assets/course so every push is validated and each release tag is checked against the newest published app; a release tag must be v plus content_version. Run kgpractica-validate COURSE_ROOT --json, or from a matching app checkout run cargo run -p kgpractica-content --bin kgpractica-validate -- COURSE_ROOT --json. Resolve all errors and investigate warnings. If unavailable, report the missing validation and check schema references, paths and IDs locally. Test offline opening, visuals, keyboard navigation, success and failure, locked progression, resuming an attempt, and the final task in the app. Use only its sandboxed runtime for course code. Review the full public file list and history. Deliver the folder, outcome map, validation results, compatibility requirements and outstanding checks. Publish or tag only on explicit instruction.
