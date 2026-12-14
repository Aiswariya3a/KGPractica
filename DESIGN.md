# KGPractica Product and Interaction Design

**Status:** Initial design system and UX specification

## 1. Design principles

1. **Learning first:** every screen should make the next learning action obvious.
2. **Progress is visible:** show course, module, and activity progress without overwhelming the learner.
3. **Reward mastery:** XP and streaks reinforce effort and improvement, not random clicking.
4. **Independent pace:** learners move through content at their own pace; no trainer remote lock or forced progression.
5. **Offline clarity:** distinguish local saved progress from GitHub-submitted progress.
6. **Accessible by default:** keyboard operation, readable contrast, scalable text, and reduced motion.
7. **Content-driven:** screens render course data; they do not assume a Python-specific syllabus.

## 2. Visual direction

A focused, modern learning workspace with a dark navy foundation and restrained bright accents.

- Base surfaces: deep navy / charcoal.
- Primary action: electric blue.
- Secondary accent: cyan.
- Positive feedback: emerald.
- Attention / caution: amber.
- Error: red with text/icon in addition to color.
- Typography: Inter or system sans-serif fallback.
- Corners: medium rounded radius; use elevation sparingly.
- Motion: short transitions for navigation and feedback; respect reduced-motion settings.

Do not use color alone to communicate correctness, status, or progress. Maintain WCAG 2.2 AA contrast targets for text and controls.

## 3. Information architecture

Primary navigation:
- **Home** — continue learning, course overview, sync/update status.
- **Learning path** — modules, prerequisites, completion state.
- **Achievements** — XP, badges, streak, milestones.
- **Submissions** — local snapshots and GitHub submission history.
- **Settings** — course source, GitHub connection, appearance, accessibility, updates, diagnostics.

## 4. Core screens

### Welcome and course setup
- Explain that learning runs locally, and that GitHub holds the public course and the learner's own fork, which is how the trainer follows their work.
- A four-step stepper (ADR-0019): **Git → GitHub account → Choose a course → Download and fork**. Each step's state is written out, not shown by color only.
- Check for an installed, supported Git first (ADR-0006). If it is missing or too old, show platform-specific install guidance and a "Check again" action; setup does not continue until Git is available.
- Then GitHub sign-in (device flow): a large code with Copy and "Open GitHub", and a waiting state. If the build has no client id, setup stops with a message for the trainer.
- Allow opening a repository URL or choosing a previously installed course.
- Show repository owner/name, branch or release, and visibility before cloning, and the fork's destination (`github.com/<login>/<repo>`, branch `main`, public) before it is created.
- The course opens only once the fork is linked. A failed fork keeps the course installed and offers Try again; a course without a fork opens on "Finish setting up", which creates the fork only when the learner asks.

### Home dashboard
- Continue button resumes the next incomplete lesson/activity.
- Course progress and current module.
- XP total and recent achievement.
- Clear offline/local-save indicator.
- If an integrity flag exists (ADR-0014), a banner that cannot be dismissed states factually what was detected, when, and which assessments are void and must be retaken.
- Separate GitHub status: not connected, connected, pending submission, or up to date.
- App update status must not be confused with content update status.

### Learning path
- Display modules as an ordered path with title, description, estimated time, and state.
- Show prerequisite relationships.
- Permit review of completed modules.
- Do not block a learner from revisiting content.
- If progression rules exist, explain the requirement for unlocking the next item.

### Lesson viewer
- Readable content column with clear heading hierarchy.
- Inline code, code blocks, callouts, diagrams, and approved interactive visualizations.
- Table of contents for long lessons.
- Previous/next navigation and a clear “Start practice” action.
- Preserve scroll position when navigating to an activity and back.

### Activity workspace
- One primary task at a time.
- Prompt and instructions remain visible while answering.
- Show attempts, hints, and feedback in a predictable location.
- Show a hint's XP cost before the learner reveals it (ADR-0007). Hints never change the score.
- For short-answer and practical tasks, guide the learner through a rubric self-review after submitting, and label the result "Self-reviewed — awaiting trainer review", never as a trainer grade (ADR-0005).
- Do not reveal a correct answer before the learner has made an attempt unless the activity explicitly teaches by demonstration.
- Code activities provide editor, run/reset controls, output, and test feedback.
- Support keyboard-only operation and readable focus states.

### Assessment
- Explain scope, number of questions/tasks, time expectation if any, scoring, and pass threshold before starting.
- If the assessment is timed (ADR-0008), show the effective time limit after the learner's accommodation setting before starting, keep remaining time visible, and announce 5-minute and 1-minute warnings to assistive technology. On expiry, submit answers given so far and show the review summary.
- Show progress through the assessment.
- Avoid accidental submission; confirm final submission.
- Provide a useful review summary after submission.
- Make clear whether results are locally recorded or submitted to GitHub.

### Achievements
- Show earned and upcoming achievements.
- Explain the behavior required to earn each achievement.
- Avoid manipulative streak mechanics; do not punish a learner for taking a break.
- XP rules must be documented and consistent (ADR-0007), and explained in plain language on this screen.

### Submission center
- Explain exactly which files will be committed and pushed.
- Show repository destination, branch, and visibility. Submissions to a fork of a public course are public (ADR-0004).
- Only files under `submissions/` are committed (ADR-0003).
- Before each submission the app checks the fork (ADR-0009). If it finds changes in `submissions/` not made by KGPractica, it shows a calm, factual notice — what changed, the commits involved, and that the folder will be restored and the event recorded for the trainer. No blame language. No progress is lost or deleted; only the ADR-0014 consequences apply (void and retake affected assessments, frozen XP, integrity flag). Changes outside `submissions/` (such as syncing the fork) are not flagged.
- On confirmed tampering (ADR-0014), explain the consequence plainly: which assessments are void and must be retaken, which XP is frozen, and that the flag is visible to the trainer.
- List encrypted integrity files as "Integrity record — encrypted, readable only by your trainer" (ADR-0012). Never hide a file from the preview.
- Do not describe submissions as tamper-proof. Explain in plain language that the trainer receives answers and an attempt history, not just scores.
- Preview changed files and allow excluding optional personal metadata.
- Submission is explicit and user-initiated.
- Clearly distinguish “saved locally”, “committed locally”, and “pushed to GitHub”.

### Settings and diagnostics
- Course repository and installed version.
- Check for content updates.
- App update channel and version.
- GitHub connection and disconnect.
- Detected Git version and status.
- Accessibility preferences and reduced motion, including the assessment time accommodation (1.0, 1.25, 1.5, 2.0, or no time limit).
- Local data location and export/backup controls.
- Diagnostics export with privacy warning.

## 5. Gamification model

Recommended learning loop:

**Learn → Observe → Interact → Practice → Apply → Checkpoint → Reflect**

Use:
- XP for meaningful completion, improvement, and successful practice;
- module completion milestones;
- optional streaks that are forgiving and local;
- badges tied to learning behaviors;
- hints with transparent scoring impact, if any;
- mastery summaries based on repeated evidence rather than one lucky attempt.

Never award full XP repeatedly for replaying the same trivial action. Make retry rules visible. Avoid leaderboards in the MVP because public comparison can distract from learning and requires additional privacy decisions.

## 6. Activity interaction patterns

| Type | Primary interaction | Feedback |
|---|---|---|
| Multiple choice | Select one option and submit | Correctness plus explanation |
| Multi-select | Select several options and submit | Per-option or overall feedback |
| Fill blanks | Enter missing values | Inline validation and explanation |
| Matching | Pair items | Matched state and correction |
| Ordering | Reorder items | Sequence feedback |
| Short answer | Text response | Rubric self-review; trainer reviews the fork outside the app |
| Code editor | Write and run code | Output and test results |
| Predict output | Enter expected output | Compare with actual output |
| Debugging | Edit faulty code | Tests and diagnostic feedback |
| Practical task | Complete a task and submit artifact | Rubric self-review and evidence; trainer reviews the fork outside the app |
| SQL query | Write a query against a dataset | Result table vs expected; clause-by-clause visualization |
| Regex | Write a pattern | Per-string match results, highlighted groups, railroad diagram |
| TDD | Write tests (red), then code (green), then refactor | Mutants caught, tests passing, per phase |

## 7. Content authoring experience

The MVP authoring workflow is repository-based:
- course authors edit JSON, Markdown, and assets;
- schemas validate documents in CI;
- pull requests review lesson and assessment changes;
- the app displays validation diagnostics for malformed content.

A future authoring UI may be added, but it must export the same canonical repository format. Do not create a second proprietary content model.

## 8. Accessibility and usability requirements

- All interactive controls have accessible names and keyboard support.
- Focus order follows visual order; focus is visible.
- Do not rely on drag-and-drop alone; provide keyboard-operable move controls for ordering/matching.
- Text can scale to 200% without loss of content or functionality.
- Respect OS high-contrast and reduced-motion preferences where available.
- Captions/transcripts are required for instructional video content.
- Diagrams need a text description or equivalent.
- Code output and errors are announced appropriately to assistive technology.
- Avoid time limits by default. If a course defines one, the learner's accommodation setting applies (ADR-0008).
- Provide clear, non-color status labels.

## 9. Responsive desktop layout

Design for common laptop displays first:
- minimum supported window size must be defined and tested (1024 × 640 logical pixels, ADR-0013);
- lesson reading width should remain comfortable on wide monitors;
- code workspace may use a resizable split pane;
- dialogs must fit smaller supported windows;
- avoid hover-only actions.

## 10. UI states

Every data-driven screen must define:
- loading;
- empty;
- success;
- validation error;
- offline;
- unavailable/unsupported content;
- permission denied;
- recoverable sync failure.

Do not show a generic spinner indefinitely. Provide retry or a safe exit path.

## 11. Cognitive load

Rich visuals must make learning easier, not busier. These rules apply to every lesson, activity,
and visualization (ADR-0016, ADR-0017, ADR-0018).

1. **One focus at a time.** At most two working panes are visible (for example, editor + one
   of output, tests, console, or visualization). Everything else sits behind clearly labelled tabs.
2. **Learner controls the pace.** Visualizations open paused at step 1. Step forward and back
   (buttons and arrow keys), scrub with a slider, or play at an adjustable speed. Nothing
   autoplays: no video, animation, or trace.
3. **Show what changed.** Each step highlights only what changed (the new variable value, the moved
   pointer, the removed row). Unchanged parts are visually quiet.
4. **Plain-language captions.** Every step has a one-line caption ("`total` becomes 15",
   "Row 3 removed by WHERE price > 100"). Authors may override captions in visualization data.
5. **Progressive disclosure.** Advanced detail is collapsed by default: global frames,
   full error tracebacks, hidden-test details, query plans. "Show more" reveals it.
6. **Summary before detail.** Test results show "3 of 5 passing" first and open only the first
   failing test with an expected-vs-actual diff. Errors show a short explanation before the raw
   message.
7. **Consistent placement.** Run, test, reset, hint, and step controls are always in the same
   places with the same shortcuts, across all languages and activity types.
8. **Chunked lessons.** One idea per lesson section, each followed by a quick check. A long section
   (proposed: more than 400 words without a heading, check, or visual) produces an authoring
   warning in validation.
9. **Motion with a purpose.** Animation is used only to show change or causality, never as
   decoration. Under reduced motion, transitions become instant and animations become steppable.
10. **Dual coding.** Every visual has a text equivalent (description, captions, transcript), which
    also serves screen-reader users.
11. **Limits are explained.** When a trace or output is cut short, say why and what to try
    (for example, "Showing the first 1,000 steps. Try a smaller input.").
