use serde_json::json;

use kgpractica_domain::score::Score;

use super::*;
use crate::progress::NewAssessment;

const T0: &str = "2026-12-01T09:00:00Z";

fn session(store: &mut Store, module: &str, started: &str, finished: Option<&str>) -> i64 {
    let id = store
        .start_assessment(&NewAssessment {
            content_id: "c",
            module_id: module,
            assessment_id: "quiz",
            started_at: started,
            time_limit_seconds: None,
            multiplier_percent: None,
            shuffle_seed: 1,
        })
        .unwrap();
    if let Some(at) = finished {
        store
            .finish_assessment(id, false, Score::new(9, 10), at)
            .unwrap();
    }
    id
}

fn flag<'a>(uid: &'a str, kind: &'a str, start: &'a str, detected: &'a str) -> NewFlag<'a> {
    NewFlag {
        flag_uid: uid,
        kind,
        detected_at: detected,
        window_start: start,
        details: json!({"remote_head": "abc"}),
        imported_from_fork: false,
    }
}

#[test]
fn voids_and_freezes_only_inside_the_window() {
    let mut store = Store::open_in_memory(T0).unwrap();
    let before = session(
        &mut store,
        "m1",
        "2026-12-02T10:00:00Z",
        Some("2026-12-02T10:20:00Z"),
    );
    let inside = session(
        &mut store,
        "m2",
        "2026-12-05T10:00:00Z",
        Some("2026-12-05T10:20:00Z"),
    );
    let open = session(&mut store, "m3", "2026-12-06T10:00:00Z", None);
    store
        .award_module_completion("c", "m1", 103, 4, "2026-12-02T10:21:00Z")
        .unwrap();
    store
        .award_module_completion("c", "m2", 103, 4, "2026-12-05T10:21:00Z")
        .unwrap();
    let total = store.xp_total("c").unwrap();

    let f = store
        .apply_flag(
            "c",
            &flag(
                "ext-abc",
                "external_modification_detected",
                "2026-12-03T00:00:00Z",
                "2026-12-07T00:00:00Z",
            ),
        )
        .unwrap()
        .unwrap();
    assert_eq!(f.voided_assessments, 2);
    assert!(f.frozen_xp > 0);
    assert!(!store.session_voided(before).unwrap());
    assert!(store.session_voided(inside).unwrap() && store.session_voided(open).unwrap());
    assert_eq!(
        store.best_assessment("c", "m1").unwrap(),
        Some(Score::new(9, 10))
    );
    assert_eq!(
        store.best_assessment("c", "m2").unwrap(),
        None,
        "voided: must be retaken"
    );
    assert_eq!(store.xp_total("c").unwrap(), total - f.frozen_xp);
    assert_eq!(store.frozen_xp("c").unwrap(), f.frozen_xp);

    // The same observation never flags twice.
    assert!(
        store
            .apply_flag(
                "c",
                &flag(
                    "ext-abc",
                    "external_modification_detected",
                    T0,
                    "2026-12-08T00:00:00Z"
                )
            )
            .unwrap()
            .is_none()
    );
    assert_eq!(store.integrity_flags("c").unwrap().len(), 1);

    // A retake after detection counts.
    let retake = session(
        &mut store,
        "m2",
        "2026-12-08T10:00:00Z",
        Some("2026-12-08T10:20:00Z"),
    );
    assert!(!store.session_voided(retake).unwrap());
    assert_eq!(
        store.best_assessment("c", "m2").unwrap(),
        Some(Score::new(9, 10))
    );

    // Nothing is deleted (row triggers only fire on tables with rows).
    for table in [
        "integrity_flags",
        "assessment_voids",
        "xp_freezes",
        "assessment_sessions",
        "xp_events",
    ] {
        assert!(
            store
                .conn
                .execute(&format!("DELETE FROM {table}"), [])
                .is_err(),
            "{table}"
        );
    }
}

#[test]
fn only_triggers_can_flag() {
    let mut store = Store::open_in_memory(T0).unwrap();
    for kind in ["installation_changed", "clock_rollback", "sync_fork"] {
        assert!(
            store.apply_flag("c", &flag("x", kind, T0, T0)).is_err(),
            "{kind}"
        );
    }
    assert!(store.integrity_flags("c").unwrap().is_empty());
}

#[test]
fn clean_point_is_the_last_submission_or_installation() {
    let store = Store::open_in_memory(T0).unwrap();
    assert_eq!(store.clean_point("c").unwrap(), T0);
}

#[test]
fn sealed_records_form_a_chain_of_ciphertext() {
    let store = Store::open_in_memory(T0).unwrap();
    assert_eq!(
        store.sealed_head("c").unwrap(),
        (1, SEALED_GENESIS.to_owned())
    );
    let a = store
        .append_sealed("c", 1, SEALED_GENESIS, b"cipher-1", T0)
        .unwrap();
    assert!(
        store
            .append_sealed("c", 1, SEALED_GENESIS, b"again", T0)
            .is_err()
    );
    assert!(
        store
            .append_sealed("c", 2, SEALED_GENESIS, b"bad-prev", T0)
            .is_err()
    );
    let b = store
        .append_sealed("c", 2, &a.sha256, b"cipher-2", T0)
        .unwrap();
    assert_eq!(b.prev_sha256, a.sha256);
    assert_eq!(store.sealed_records("c").unwrap(), vec![a, b]);
    assert!(
        store
            .conn
            .execute("DELETE FROM sealed_records", [])
            .is_err()
    );
}
