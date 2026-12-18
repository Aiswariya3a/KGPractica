# 0035 – Personalized practice and trainer coaching

Accepted for the v0.5.0 pilot. Extends ADR-0031 and ADR-0033 without changing progression or access controls.

## Learner

- The Rust learning service selects up to four optional exercises from the latest 512 eligible independent practice attempts. Eligibility stays as defined by ADR-0031: scored, non-void, no hints, outside assessment sessions, current activity version and within the learner's reset window.
- Each attempted exercise uses its recent observed outcomes. A latest miss suggests a retry. One independent pass after a miss suggests another practice attempt. Two consecutive independent passes after the miss clear that suggestion. Older observations outside the window are unknown.
- Where independent evidence is positive and no retry is outstanding in the topic, the service can also suggest an unattempted, already available level with the same primary skill. The existing Elo estimate helps choose among available levels; untagged levels use the module group. Only the course path determines availability.
- Retry suggestions precede reinforcement, then new practice. Within each category, more observed attempts take priority, with course order as a stable tie-breaker. The plan refreshes after practice changes.
- Home shows the optional plan and reasons. Inside a level, a learner with at least two attempts, a recorded score, no pass and no outstanding self-review receives a short suggestion to revisit the lesson when suggestions are enabled. My skills offers the same plan, first-observation counts, disable and reset controls. No estimated mastery probability is presented as a grade or validated prediction.

## Trainer

- The student roster retains assessment marks and checkpoint completion as its main columns. Assessment support filters taken checkpoints that have not met the pass condition; untaken or unavailable marks are not failures.
- Practice support filters current-version, readable submissions for activities with at least two recorded attempts and no recorded pass. Individual student results list up to three examples of these tasks and up to three passed tasks with multiple attempts. Trainer views report observed weaknesses and improvements without prescribing mentoring actions; optional adaptive practice is handled by the learner's app.
- CSV exports include the corresponding counts. No extra learner data is collected or uploaded; the gradebook derives these observations from the existing authorized snapshots and outcome files. Locked, missing or older-version records do not contribute to current-version support filters.
- The observations are snapshots of submitted work. They do not establish effort, time spent, misconduct, cognitive traits or future performance. Trainers retain read-only access, and learners retain control of optional practice.

## Validation

Run the learning and gradebook unit tests, learner and trainer component tests, and the normal offline/sync checks before distributing a pilot. Evaluate usefulness with real learners, including whether suggested practice improves performance on fresh independent tasks. The pilot remains subject to ADR-0031's release gates; automated tests do not establish learning efficacy.
