use serde_json::json;

use super::*;
use kgpractica_domain::params::DEFAULT_PARAMS as P;
use kgpractica_domain::scoring::Pair;

const C: &str = "course-a";
const T: &str = "2026-12-13T10:00:00Z";

fn store() -> Store {
    Store::open_in_memory(T).unwrap()
}

fn mc() -> Value {
    json!({"id": "mc-1", "type": "multiple-choice", "version": 1,
           "options": [{"id": "a"}, {"id": "b"}], "correct_option": "b"})
}

fn ctx(activity: &Value) -> ActivityContext<'_> {
    ActivityContext {
        content_id: C,
        module_id: "m1",
        activity,
        module_xp: 100,
        module_activity_count: 3,
    }
}

fn input(response: Response, hints: u32, day: &str) -> AttemptInput {
    AttemptInput {
        response,
        hints_used: hints,
        started_at: T.into(),
        submitted_at: T.into(),
        local_date: day.into(),
        assessment_session_id: None,
        runtime_meta: None,
    }
}

fn choose(x: &str) -> Response {
    Response::Choice { selected: x.into() }
}

#[test]
fn first_pass_awards_xp_once_and_logs_every_attempt() {
    let mut s = store();
    let a = mc();
    let wrong = s
        .submit_attempt(&ctx(&a), &input(choose("a"), 0, "2026-12-13"), &P)
        .unwrap();
    assert!(!wrong.passed);
    assert!(wrong.xp_awarded.is_empty());
    let right = s
        .submit_attempt(&ctx(&a), &input(choose("b"), 1, "2026-12-13"), &P)
        .unwrap();
    assert_eq!(
        right.xp_awarded,
        vec![XpAward {
            reason: XpReason::FirstPass,
            amount: 29
        }]
    );
    let again = s
        .submit_attempt(&ctx(&a), &input(choose("b"), 0, "2026-12-13"), &P)
        .unwrap();
    assert!(again.xp_awarded.is_empty());
    assert!(again.activity_mastered);
    assert_eq!(s.xp_total(C).unwrap(), 29);
    let log = s.attempt_log(C).unwrap();
    assert_eq!(log.len(), 3);
    assert_eq!(
        log[2].payload["response"],
        json!({"kind": "choice", "selected": "b"})
    );
    assert_eq!(s.verify_attempt_log(C).unwrap(), Ok(()));
    assert_eq!(s.xp_total("other-course").unwrap(), 0);
}

#[test]
fn improvement_bonus() {
    let mut s = store();
    let a = json!({"id": "ord", "type": "ordering", "version": 1, "correct_order": ["x", "y", "z", "w"], "partial_credit": true});
    let order = |o: &[&str]| Response::Order {
        order: o.iter().map(|x| (*x).to_owned()).collect(),
    };
    let first = s
        .submit_attempt(&ctx(&a), &input(order(&["x", "y", "z", "w"]), 0, "d1"), &P)
        .unwrap();
    // Full score on the first pass: first-pass XP only, and no later bonus.
    assert_eq!(
        first.xp_awarded,
        vec![XpAward {
            reason: XpReason::FirstPass,
            amount: 33
        }]
    );
    assert!(
        s.submit_attempt(&ctx(&a), &input(order(&["x", "y", "w", "z"]), 0, "d1"), &P)
            .unwrap()
            .xp_awarded
            .is_empty()
    );

    let c = json!({"id": "ord4", "type": "ordering", "version": 1, "correct_order": ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"], "partial_credit": true});
    let ten = |o: &[&str]| order(o);
    let pass = s
        .submit_attempt(
            &ctx(&c),
            &input(
                ten(&["a", "b", "c", "d", "e", "f", "g", "i", "h", "j"]),
                0,
                "d1",
            ),
            &P,
        )
        .unwrap();
    assert_eq!(pass.score, Some(Score::new(8, 10)));
    assert_eq!(
        pass.xp_awarded,
        vec![XpAward {
            reason: XpReason::FirstPass,
            amount: 33
        }]
    );
    let full = s
        .submit_attempt(
            &ctx(&c),
            &input(
                ten(&["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]),
                2,
                "d1",
            ),
            &P,
        )
        .unwrap();
    assert_eq!(
        full.xp_awarded,
        vec![XpAward {
            reason: XpReason::ImprovementBonus,
            amount: 6
        }]
    );
    let again = s
        .submit_attempt(
            &ctx(&c),
            &input(
                ten(&["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]),
                0,
                "d1",
            ),
            &P,
        )
        .unwrap();
    assert!(again.xp_awarded.is_empty());
}

#[test]
fn self_review_completes_review_activity() {
    let mut s = store();
    let a = json!({"id": "sa", "type": "short-answer", "version": 1,
                   "rubric": [{"id": "r1", "criterion": "x"}, {"id": "r2", "criterion": "y"}]});
    let out = s
        .submit_attempt(
            &ctx(&a),
            &input(
                Response::FreeText {
                    text: "answer".into(),
                },
                0,
                "d1",
            ),
            &P,
        )
        .unwrap();
    assert_eq!(out.status, AttemptStatus::NeedsReview);
    assert!(!out.passed);
    assert!(out.xp_awarded.is_empty());
    let reviewed = s
        .record_self_review(&ctx(&a), out.attempt_id, &["r1".into()], T, &P)
        .unwrap();
    assert!(reviewed.passed);
    assert_eq!(reviewed.score, Some(Score::new(1, 2)));
    assert_eq!(reviewed.xp_awarded[0].amount, 33);
    assert!(
        s.record_self_review(&ctx(&a), out.attempt_id, &["r1".into()], T, &P)
            .is_err(),
        "only once"
    );

    let m = mc();
    let scored = s
        .submit_attempt(&ctx(&m), &input(choose("b"), 0, "d1"), &P)
        .unwrap();
    assert!(
        s.record_self_review(&ctx(&m), scored.attempt_id, &[], T, &P)
            .is_err()
    );
    assert_eq!(
        s.attempt_log(C)
            .unwrap()
            .iter()
            .map(|e| e.event_type.as_str())
            .collect::<Vec<_>>(),
        vec!["attempt", "self_review", "attempt"]
    );
    assert_eq!(s.verify_attempt_log(C).unwrap(), Ok(()));
}

#[test]
fn rejected_response_persists_nothing() {
    let mut s = store();
    let a = mc();
    assert!(
        s.submit_attempt(
            &ctx(&a),
            &input(Response::Order { order: vec![] }, 0, "d1"),
            &P
        )
        .is_err()
    );
    assert!(
        s.submit_attempt(&ctx(&a), &input(choose("zz"), 0, "d1"), &P)
            .is_err()
    );
    assert!(s.attempt_log(C).unwrap().is_empty());
    let n: u32 = s
        .conn()
        .query_row("SELECT COUNT(*) FROM attempts", [], |r| r.get(0))
        .unwrap();
    assert_eq!(n, 0);
}

#[test]
fn assessments() {
    let mut s = store();
    let a = mc();
    let session = s
        .start_assessment(&NewAssessment {
            content_id: C,
            module_id: "m1",
            assessment_id: "quiz",
            started_at: T,
            time_limit_seconds: Some(600),
            multiplier_percent: Some(150),
            shuffle_seed: 42,
        })
        .unwrap();
    let mut i = input(choose("b"), 0, "d1");
    i.assessment_session_id = Some(session);
    let out = s.submit_attempt(&ctx(&a), &i, &P).unwrap();
    assert!(out.passed);
    assert!(
        out.xp_awarded.is_empty(),
        "assessment attempts award no activity XP"
    );
    s.finish_assessment(session, false, Score::new(80, 100), T)
        .unwrap();
    assert!(
        s.finish_assessment(session, false, Score::new(90, 100), T)
            .is_err()
    );
    assert!(
        s.submit_attempt(&ctx(&a), &i, &P).is_err(),
        "session is finished"
    );

    let second = s
        .start_assessment(&NewAssessment {
            content_id: C,
            module_id: "m1",
            assessment_id: "quiz",
            started_at: T,
            time_limit_seconds: None,
            multiplier_percent: None,
            shuffle_seed: 7,
        })
        .unwrap();
    s.finish_assessment(second, true, Score::new(19, 20), T)
        .unwrap();
    assert_eq!(
        s.best_assessment(C, "m1").unwrap(),
        Some(Score::new(19, 20))
    );

    // ADR-0014: a voided session no longer counts; its row stays.
    s.conn().execute("INSERT INTO integrity_flags (flag_uid, content_id, kind, detected_at, window_start, window_end, public_details_json)
                      VALUES ('f1', ?1, 'history_rewritten', ?2, ?2, ?2, '{}')", params![C, T]).unwrap();
    s.conn()
        .execute(
            "INSERT INTO assessment_voids (session_id, flag_id) VALUES (?1, 1)",
            [second],
        )
        .unwrap();
    assert_eq!(
        s.best_assessment(C, "m1").unwrap(),
        Some(Score::new(80, 100))
    );
    assert_eq!(s.verify_attempt_log(C).unwrap(), Ok(()));
}

#[test]
fn voided_attempts_and_frozen_xp() {
    let mut s = store();
    let a = mc();
    let first = s
        .submit_attempt(&ctx(&a), &input(choose("b"), 0, "d1"), &P)
        .unwrap();
    assert_eq!(s.xp_total(C).unwrap(), 33);
    s.conn().execute("INSERT INTO integrity_flags (flag_uid, content_id, kind, detected_at, window_start, window_end, public_details_json)
                      VALUES ('f1', ?1, 'external_modification_detected', ?2, ?2, ?2, '{}')", params![C, T]).unwrap();
    s.conn()
        .execute(
            "INSERT INTO attempt_voids (attempt_id, flag_id) VALUES (?1, 1)",
            [first.attempt_id],
        )
        .unwrap();
    s.conn()
        .execute(
            "INSERT INTO xp_freezes (xp_event_id, flag_id) SELECT id, 1 FROM xp_events",
            [],
        )
        .unwrap();
    assert_eq!(s.xp_total(C).unwrap(), 0, "frozen XP is excluded");
    let retake = s
        .submit_attempt(&ctx(&a), &input(choose("b"), 0, "d1"), &P)
        .unwrap();
    assert_eq!(
        retake.xp_awarded[0].reason,
        XpReason::FirstPass,
        "retake earns again"
    );
    assert_eq!(s.xp_total(C).unwrap(), 33);
    let rows: u32 = s
        .conn()
        .query_row("SELECT COUNT(*) FROM xp_events", [], |r| r.get(0))
        .unwrap();
    assert_eq!(rows, 2, "nothing deleted");
}

#[test]
fn module_completion_awarded_once() {
    let mut s = store();
    assert_eq!(
        s.award_module_completion(C, "m1", 100, 3, T).unwrap(),
        Some(XpAward {
            reason: XpReason::ModuleCompletion,
            amount: 1
        })
    );
    assert_eq!(s.award_module_completion(C, "m1", 100, 3, T).unwrap(), None);
    assert_eq!(
        s.award_module_completion(C, "m2", 100, 0, T)
            .unwrap()
            .unwrap()
            .amount,
        100
    );
    assert_eq!(s.xp_total(C).unwrap(), 101);
    assert_eq!(s.attempt_log(C).unwrap().len(), 2);
}

#[test]
fn local_edits_break_the_chain() {
    let mut s = store();
    let a = mc();
    for x in ["a", "b", "b"] {
        s.submit_attempt(&ctx(&a), &input(choose(x), 0, "d1"), &P)
            .unwrap();
    }
    // Someone edits the database outside the app (dropping the guard first).
    s.conn()
        .execute_batch("DROP TRIGGER no_update_attempt_events;
                        UPDATE attempt_events SET payload_json = replace(payload_json, '\"passed\":false', '\"passed\":true') WHERE seq = 1;")
        .unwrap();
    assert_eq!(
        s.verify_attempt_log(C).unwrap(),
        Err(ChainError::BadHash { seq: 1 })
    );
}

#[test]
fn achievements_are_awarded_once() {
    let mut s = store();
    let a = mc();
    s.submit_attempt(&ctx(&a), &input(choose("b"), 0, "2026-12-11"), &P)
        .unwrap();
    s.submit_attempt(&ctx(&a), &input(choose("b"), 0, "2026-12-12"), &P)
        .unwrap();
    s.submit_attempt(&ctx(&a), &input(choose("a"), 0, "2026-12-13"), &P)
        .unwrap();
    let totals = ModuleTotals {
        completed: 0,
        mastered: 0,
        total: 2,
    };
    let new = s.refresh_achievements(C, totals, T, &P).unwrap();
    assert_eq!(
        new,
        vec![
            AchievementId::FirstSteps,
            AchievementId::FirstMastery,
            AchievementId::ThreeLearningDays
        ]
    );
    assert!(s.refresh_achievements(C, totals, T, &P).unwrap().is_empty());
    let counts = s.progress_counts(C, totals, &P).unwrap();
    assert_eq!(counts.learning_days, 3);
    assert_eq!(counts.hint_free_passed_activities, 1);
}

#[test]
fn matching_response_round_trips_in_log() {
    let mut s = store();
    let a = json!({"id": "m", "type": "matching", "version": 2, "left": [{"id": "l"}], "right": [{"id": "r"}],
                   "pairs": [{"left": "l", "right": "r"}]});
    let r = Response::Pairs {
        pairs: vec![Pair {
            left: "l".into(),
            right: "r".into(),
        }],
    };
    s.submit_attempt(&ctx(&a), &input(r, 0, "d1"), &P).unwrap();
    let log = s.attempt_log(C).unwrap();
    assert_eq!(log[0].activity_version, Some(2));
    assert_eq!(log[0].payload["response"]["pairs"][0]["right"], "r");
}

#[test]
fn activity_progress_summarizes_practice() {
    let mut s = store();
    let a = mc();
    let sa = json!({"id": "sa", "type": "short-answer", "version": 1,
                    "rubric": [{"id": "r1", "criterion": "x"}]});
    let empty = s.activity_progress(C, "m1", &["mc-1"], &P).unwrap();
    assert_eq!(empty[0].attempts, 0);
    assert!(!empty[0].passed && empty[0].best_score.is_none());

    s.submit_attempt(&ctx(&a), &input(choose("a"), 0, "d1"), &P)
        .unwrap();
    s.submit_attempt(&ctx(&a), &input(choose("b"), 2, "d1"), &P)
        .unwrap();
    let text = Response::FreeText { text: "t".into() };
    let pending = s
        .submit_attempt(&ctx(&sa), &input(text, 0, "d1"), &P)
        .unwrap();

    let progress = s
        .activity_progress(C, "m1", &["mc-1", "sa", "none"], &P)
        .unwrap();
    assert_eq!(progress[0].attempts, 2);
    assert!(progress[0].passed && !progress[0].mastered);
    assert_eq!(progress[0].best_score, Some(Score::new(1, 1)));
    assert_eq!(progress[0].awaiting_review, None);
    assert_eq!(progress[1].awaiting_review, Some(pending.attempt_id));
    assert!(!progress[1].passed);
    assert_eq!(progress[2].attempts, 0);

    s.record_self_review(&ctx(&sa), pending.attempt_id, &["r1".into()], T, &P)
        .unwrap();
    let after = s.activity_progress(C, "m1", &["sa"], &P).unwrap();
    assert_eq!(after[0].awaiting_review, None);
    assert!(after[0].passed);
}

#[test]
fn the_same_activity_id_in_two_modules_is_two_activities() {
    let mut s = store();
    let a = mc();
    s.submit_attempt(&ctx(&a), &input(choose("b"), 0, "d1"), &P)
        .unwrap();
    let other = ActivityContext {
        module_id: "m2",
        ..ctx(&a)
    };
    assert!(!s.activity_progress(C, "m2", &["mc-1"], &P).unwrap()[0].passed);
    let first_in_m2 = s
        .submit_attempt(&other, &input(choose("b"), 0, "d1"), &P)
        .unwrap();
    assert!(
        !first_in_m2.xp_awarded.is_empty(),
        "a first pass in m2 earns XP"
    );
    assert!(s.activity_progress(C, "m2", &["mc-1"], &P).unwrap()[0].passed);
}

#[test]
fn a_new_activity_version_keeps_earlier_attempts_and_xp() {
    let mut s = store();
    let v1 = mc();
    let first = s
        .submit_attempt(&ctx(&v1), &input(choose("b"), 0, "d1"), &P)
        .unwrap();
    assert!(!first.xp_awarded.is_empty());
    assert!(!s.has_earlier_version_attempts(C, "m1", "mc-1", 1).unwrap());

    // A content update gives the activity version 2: the earlier attempts are still there and
    // still count, and passing again earns no second XP (ADR-0007).
    let mut v2 = mc();
    v2["version"] = json!(2);
    assert!(s.has_earlier_version_attempts(C, "m1", "mc-1", 2).unwrap());
    assert!(s.activity_progress(C, "m1", &["mc-1"], &P).unwrap()[0].passed);
    let again = s
        .submit_attempt(&ctx(&v2), &input(choose("b"), 0, "d2"), &P)
        .unwrap();
    assert!(again.xp_awarded.is_empty());
    assert_eq!(
        s.activity_progress(C, "m1", &["mc-1"], &P).unwrap()[0].attempts,
        2
    );
}
