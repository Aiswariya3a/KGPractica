# KGPractica intelligence roadmap — proposed v0.5–v0.9

Status: product proposal, not an accepted ADR or release commitment. This document extends
the discussion in ADR-0031 and ADR-0035. All existing architecture and progression rules
remain binding. Roadmap versions are proposed milestones, subject to pilot results and
architecture approval.

First increment implemented under ADR-0036: cross-module authored-skill evidence,
distinct-task weakness and improvement signals, targeted available practice, and trainer
concept summaries from existing readable submissions. Diagnostic test-group metadata and
specific misconception classification remain proposed rather than implemented.

## Positioning

KGPractica is a trainer-led, local-first mastery studio for college learners: it helps each
learner discover what they understand, practise what they need, and demonstrate that they can
apply it independently. Its differentiator is the complete evidence-to-action-to-verification
cycle, not the size of a problem catalogue or the presence of an AI chatbot.

Public product positioning reviewed 18 December 2026: Coursera promotes course-grounded
interactive coaching and additional practice; GeeksforGeeks promotes organized coding
practice, interview preparation and tutorials; Zynaptic Academy promotes adaptive placement
practice, labs and AI interview coaching. Its ZyAce page describes an upcoming explainer and
predict-before-running experience. These are public product descriptions, not a comprehensive
competitive feature audit. Do not claim that no competitor has a given feature.

- https://www.coursera.org/explore/coach/
- https://www.geeksforgeeks.org/dsa/geeksforgeeks-practice-best-online-coding-platform/
- https://www.zynapticacademy.com/zyprep
- https://www.zynapticacademy.com/zyace

## Signature experience: Learn → Diagnose → Adapt → Verify

1. Record observations from independent scored attempts, supported by authored skill tags.
2. Distinguish observed errors, missing evidence, and uncertain explanations.
3. Offer the most relevant optional intervention: explanation, worked trace, micro-exercise,
   or prerequisite review, using available course-authored content.
4. Select a different independent task that tests the same concept in a new context.
5. Show a learner and their authorized trainer whether the newer evidence shows improvement.
6. Refine optional recommendations as new evidence arrives; no automatic change to grades, XP, or unlocking.

Example (illustrative, not a claim about a particular student): a learner correctly processes
positive numbers but misses empty-list boundary tests. An authored test grouping provides
evidence of trouble with empty inputs. The app shows a minimal failing example without
revealing protected answers, offers an authored boundary-condition explanation, and recommends
a distinct, unlocked practice problem. The trainer sees the observed pattern, latest assessment
mark, and subsequent improvement. An unaided pass on a distinct task is stronger
evidence than replaying the same solution.

## Proposed release sequence

| Milestone | Focus | Learner experience | Trainer experience | Exit criteria |
| --- | --- | --- | --- | --- |
| v0.5 | Polished pilot | Existing optional practice plan, guided Python walkthrough, accessible tasks | Marks-first gradebook and observed support patterns | ADR-0031 release gates, offline and restricted identity checks, trainer/learner usability testing, Windows and Linux packaging |
| v0.6 | Concept diagnosis | Concrete skill evidence; authored misconception/test groups; concise next-step explanation | Concept-wise support priorities with examples and evidence sufficiency | Validated optional metadata with backward compatibility; deterministic tests for independent, stale, voided, and hinted attempts; teacher-confirmed diagnostic precision |
| v0.7 | Adaptive practice and verification | Distinct authored variants, prerequisite gap review, targeted practice based on observed weaknesses | Compare prior evidence with fresh unaided outcomes | No progression changes by default; pilot tests fresh-task transfer versus non-adaptive practice |
| v0.8 | Applied competence | Scenario challenges, authentic projects and evidence portfolio | Rubric-based assessment and evidence across multiple contexts | Authored tasks and safe sandbox execution; rubrics and project evidence evaluated consistently; trainer access only via existing authorized submissions |
| v0.9 | Mature learner intelligence | Explainable learning profile across supported course skills, portable evidence and optional local coach if separately approved | Compact weakness and improvement report, with evidence and trends | Privacy and accessibility evaluation, reproducible analytics, performance on modest laptops, validated usefulness in real courses |

## v0.6 first design: evidence, not labels

### Learner screen

- Home: one prominent next recommended action, with up to four suggestions behind it.
- Skill view: Not yet observed / Needs practice / Improving / Independently demonstrated,
  contingent on a documented evidence rule; no uncalibrated probability shown as a grade.
- Within an exercise: show the observed failed category or error text and an available,
  relevant explanation. Never infer a misconception from a single unexplained failed test.
- Keep the learning pathway intact. Optional recommendations never open locked levels.

### Trainer screen

- Roster: assessment marks first, checkpoint completion second, concise support attention
  filter third. Do not add a wall of columns.
- Individual record: marks, checkpoint status, up to three evidence-backed areas of weakness,
  and up to three improvements. Identify the weakness; let the application adapt learner practice.
- Distinguish not attempted, insufficient evidence, attempted below threshold, and independently
  demonstrated. Respect data version, readable scope and confirmed integrity consequences.
- Attempts, raw code and technical details remain optional drill-down, not the default view.
- Avoid personality, intelligence, motivation, effort, or misconduct labels.

### Proposed technical work requiring design review

- Use existing course skills and level primary_skill as the baseline. Propose backward-compatible
  optional author metadata for concept relationships, diagnostic test groups, and equivalent
  practice variants (schema, validation and compatibility ADR before implementation).
- Use the local SQLite history and deterministic Rust-derived observations. Objective test results
  can describe what failed; richer explanations need author mapping or sufficiently corroborated
  evidence. Preserve existing BKT/Elo pilots as optional, uncalibrated estimates.
- Separate learning evidence from assessment scoring. Exclude hinted, voided, obsolete and
  assessment-session practice observations according to existing ADRs.
- Do not introduce new student export fields without an approved privacy and compatibility
  decision. Reuse the existing protected, authorized submission flow where evidence suffices.
- Any optional local generative coach requires a new ADR covering runtime, offline model consent,
  storage/size, performance, untrusted content and grounded explanations. It is not needed for
  the diagnostic and adaptation engine.

## Validation programme

A classroom pilot should measure educational quality, not clicks or XP:

- Primary: independent first-attempt success on matched unfamiliar concept tasks, comparing
  adaptive recommendations against a comparable fixed-practice pathway.
- Secondary: repeated-error reduction, adaptive recommendation usefulness,
  and time for trainers to identify specific weaknesses.
- Audit false diagnoses, recommendation coverage, and differences by prior preparation.
  Treat low evidence as uncertainty. No individual predicted outcomes without calibration.
- Use consenting learners, minimize data, and keep evaluation exports protected. Document
  task equivalence, cohort assignment, missingness, and limitations before claiming benefit.
- Exercise offline behavior, course-version updates, interrupted synchronization, accessibility,
  and restricted trainer/co-trainer access.

## Product boundaries

Explicitly excluded from this intelligence roadmap: mandatory prediction before visualization,
adaptive debugging exercise generation or selection as a distinct feature, scheduled spaced
revision, and automated trainer mentoring prescriptions. Existing course-authored question types
remain supported. Weakness identification and adaptive practice are the priorities.

Keep KGPractica offline-first, serverless, trainer-authored, and sandboxed. Students retain
ownership of their work and optional practice preferences. Trainers receive read-only views
of authorized submitted evidence, not remote control. Do not claim that local assessments
are tamper-proof or that automated educational diagnostics are conclusive.
