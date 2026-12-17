#![allow(deprecated)]

use std::str::FromStr;

use serde_json::json;

use kgpractica_store::integrity::SEALED_GENESIS;

use super::*;

const T0: &str = "2026-12-01T09:00:00Z";
const NOW: &str = "2026-12-14T10:00:00Z";

fn trainer() -> (age::x25519::Identity, Sealer) {
    let identity = age::x25519::Identity::generate();
    let sealer = Sealer::new(&[identity.to_public().to_string()]);
    (identity, sealer)
}

fn open(path: &std::path::Path) -> Store {
    Store::open(path, T0).unwrap()
}

#[test]
fn sealed_records_decrypt_only_with_the_trainer_key_and_chain() {
    let tmp = tempfile::tempdir().unwrap();
    let db = tmp.path().join("p.db");
    let mut store = open(&db);
    store
        .append_log_event("c", "attempt", T0, json!({"response": 1}))
        .unwrap();
    let (identity, sealer) = trainer();
    let secret = "foreign-commit-0123456789abcdef";
    assert_eq!(
        sealer
            .seal(
                &store,
                "c",
                json!({"type": "history_rewritten", "detail": secret}),
                NOW
            )
            .unwrap(),
        Some(1)
    );
    assert_eq!(
        sealer
            .seal(&store, "c", json!({"type": "clock_rollback"}), NOW)
            .unwrap(),
        Some(2)
    );
    let records = store.sealed_records("c").unwrap();
    assert_eq!(records.len(), 2);
    assert_eq!(records[0].prev_sha256, SEALED_GENESIS);
    assert_eq!(records[1].prev_sha256, records[0].sha256);

    let schema_text = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schemas/sealed-record.schema.json"),
    )
    .unwrap();
    let schema = jsonschema::options()
        .offline()
        .build(&serde_json::from_str::<Value>(&schema_text).unwrap())
        .unwrap();
    for r in &records {
        let plain: Value =
            serde_json::from_slice(&age::decrypt(&identity, &r.ciphertext).unwrap()).unwrap();
        assert!(schema.is_valid(&plain), "{plain}");
        assert_eq!(plain["seq"], json!(r.seq));
        assert_eq!(plain["prev_sealed_sha256"], json!(r.prev_sha256));
        assert_eq!(plain["attempt_log_head"]["seq"], json!(1));
    }
    let other = age::x25519::Identity::generate();
    assert!(age::decrypt(&other, &records[0].ciphertext).is_err());

    // No plaintext anywhere in the database file.
    drop(store);
    let bytes = std::fs::read(&db).unwrap();
    let wal = std::fs::read(tmp.path().join("p.db-wal")).unwrap_or_default();
    for file in [bytes, wal] {
        assert!(!file.windows(secret.len()).any(|w| w == secret.as_bytes()));
    }
}

#[test]
fn sealing_is_off_without_recipients() {
    let store = Store::open_in_memory(T0).unwrap();
    let sealer = Sealer::new(&[]);
    assert!(!sealer.enabled());
    assert_eq!(
        sealer
            .seal(&store, "c", json!({"type": "clock_rollback"}), NOW)
            .unwrap(),
        None
    );
    assert!(store.sealed_records("c").unwrap().is_empty());
    assert!(!Sealer::new(&["age1notvalid".into()]).enabled());
    assert!(age::x25519::Recipient::from_str("age1notvalid").is_err());
}

#[test]
fn a_database_edited_outside_the_app_is_flagged_once() {
    let tmp = tempfile::tempdir().unwrap();
    let db = tmp.path().join("p.db");
    {
        let mut store = open(&db);
        store
            .append_log_event("c", "attempt", "2026-12-02T09:00:00Z", json!({"score": 1}))
            .unwrap();
        store
            .append_log_event("c", "attempt", "2026-12-05T09:00:00Z", json!({"score": 2}))
            .unwrap();
    }
    let raw = rusqlite::Connection::open(&db).unwrap();
    raw.execute_batch(
        "DROP TRIGGER no_update_attempt_events;
         UPDATE attempt_events SET payload_json = '{\"score\":10}' WHERE seq = 2;",
    )
    .unwrap();
    drop(raw);

    let mut store = open(&db);
    let (identity, sealer) = trainer();
    let flag = check_log(&mut store, &sealer, "c", NOW).unwrap().unwrap();
    assert_eq!(flag.kind, "local_db_modified");
    assert_eq!(
        flag.window_start, "2026-12-02T09:00:00Z",
        "from the last event that still verifies"
    );
    assert_eq!(flag.details["first_bad_seq"], json!(2));
    assert!(
        check_log(&mut store, &sealer, "c", NOW).unwrap().is_none(),
        "never flagged twice"
    );
    let sealed = store.sealed_records("c").unwrap();
    assert_eq!(sealed.len(), 1);
    let plain: Value =
        serde_json::from_slice(&age::decrypt(&identity, &sealed[0].ciphertext).unwrap()).unwrap();
    assert_eq!(plain["event"]["type"], "consequences_applied");
    assert_eq!(plain["event"]["flag"]["kind"], "local_db_modified");
}

#[test]
fn an_intact_log_is_not_flagged() {
    let mut store = Store::open_in_memory(T0).unwrap();
    store
        .append_log_event("c", "attempt", T0, json!({}))
        .unwrap();
    assert!(
        check_log(&mut store, &Sealer::new(&[]), "c", NOW)
            .unwrap()
            .is_none()
    );
}

#[test]
fn a_clock_set_back_is_sealed_once_and_never_punished() {
    let mut store = Store::open_in_memory(T0).unwrap();
    store
        .append_log_event("c", "attempt", "2026-12-20T09:00:00Z", json!({}))
        .unwrap();
    let (_, sealer) = trainer();
    check_clock(&store, &sealer, "c", NOW).unwrap();
    check_clock(&store, &sealer, "c", NOW).unwrap();
    assert_eq!(store.sealed_records("c").unwrap().len(), 1);
    assert!(store.integrity_flags("c").unwrap().is_empty());
    let mut small = Store::open_in_memory(T0).unwrap();
    small
        .append_log_event("c", "attempt", "2026-12-14T10:04:00Z", json!({}))
        .unwrap();
    check_clock(&small, &sealer, "c", NOW).unwrap();
    assert!(
        small.sealed_records("c").unwrap().is_empty(),
        "within tolerance"
    );
}

fn fork_snapshot(installation: &str, flags: Value) -> String {
    json!({"snapshot_id": "fork-snap", "installation_id": installation, "integrity_flags": flags})
        .to_string()
}

#[test]
fn flags_in_the_fork_are_reimported_and_a_restore_is_flagged() {
    let mut store = Store::open_in_memory(T0).unwrap();
    let me = store.installation_id().unwrap();
    let flags = json!([
        {"flag_uid": "ext-abc", "kind": "external_modification_detected", "detected_at": "2026-12-10T10:00:00+05:30", "window_start": "2026-12-03T00:00:00Z"},
        {"flag_uid": "bogus", "kind": "installation_changed", "detected_at": NOW, "window_start": T0},
        {"flag_uid": "bad-time", "kind": "history_rewritten", "detected_at": "yesterday", "window_start": T0}
    ]);
    let sealer = Sealer::new(&[]);
    let imported = reimport(
        &mut store,
        &sealer,
        "c",
        Some(&fork_snapshot(&me, flags.clone())),
        NOW,
    )
    .unwrap();
    let kinds: Vec<&str> = imported.iter().map(|f| f.kind.as_str()).collect();
    assert_eq!(
        kinds,
        ["external_modification_detected", "local_db_modified"]
    );
    assert!(imported[0].imported_from_fork);
    assert_eq!(
        imported[0].detected_at, "2026-12-10T04:30:00Z",
        "normalized to UTC"
    );
    assert_eq!(imported[1].flag_uid, "db-restore-fork-snap");
    // Already present: nothing new.
    assert!(
        reimport(
            &mut store,
            &sealer,
            "c",
            Some(&fork_snapshot(&me, flags)),
            NOW
        )
        .unwrap()
        .is_empty()
    );
}

#[test]
fn flags_from_another_installation_are_imported_without_a_restore_flag() {
    let mut store = Store::open_in_memory(T0).unwrap();
    let flags = json!([{"flag_uid": "hist-1", "kind": "history_rewritten", "detected_at": NOW, "window_start": T0}]);
    let other = "00000000-0000-4000-8000-000000000000";
    let imported = reimport(
        &mut store,
        &Sealer::new(&[]),
        "c",
        Some(&fork_snapshot(other, flags)),
        NOW,
    )
    .unwrap();
    assert_eq!(imported.len(), 1);
    assert_eq!(imported[0].kind, "history_rewritten");
    assert!(
        reimport(&mut store, &Sealer::new(&[]), "c", Some("not json"), NOW)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn only_plain_relative_paths_are_removed_from_content() {
    assert!(safe_relative("modules/m1/answers.json"));
    for bad in ["", "/etc/x", "..\\x", "a/../b", "C:/x", "a//b", "./a"] {
        assert!(!safe_relative(bad), "{bad}");
    }
}

#[test]
fn protected_work_requires_a_valid_trainer_key() {
    let (identity, _) = trainer();
    let mut files = [crate::services::snapshot::SnapshotFile {
        path: "attempts.jsonl".into(),
        bytes: b"private answer".to_vec(),
    }];
    assert!(protect_files(&[], &mut files).is_err());
    assert!(protect_files(&["invalid".to_string()], &mut files).is_err());
    protect_files(&[identity.to_public().to_string()], &mut files).unwrap();
    assert_eq!(files[0].path, "attempts.jsonl.age");
    assert_eq!(
        age::decrypt(&identity, &files[0].bytes).unwrap(),
        b"private answer"
    );
}
