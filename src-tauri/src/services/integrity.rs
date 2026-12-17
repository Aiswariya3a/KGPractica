//! Integrity checks, ADR-0014 consequences, and sealed trainer records (ADR-0012).
//!
//! Only the four ADR-0014 triggers create a flag. Everything else is at most sealed for the
//! trainer. Sealed plaintext exists only in memory: it is encrypted to the course's
//! `trainer_recipients` before anything is stored. This is evidence, not proof (invariant 7).
//!
//! Recipients are classic age X25519 keys (ADR-0012, the manifest schema, and `age-keygen`'s
//! default). age 0.13 marks them deprecated in favour of post-quantum keys; supporting those
//! needs an ADR amendment and a manifest schema change, so the deprecation is allowed here only.
#![allow(deprecated)]

use std::path::Path;
use std::str::FromStr;

use serde_json::{Value, json};

use kgpractica_git::Git;
use kgpractica_store::Store;
use kgpractica_store::integrity::{FLAG_KINDS, IntegrityFlag, NewFlag};

use crate::error::{AppError, AppResult, ErrorCode};

pub const SEALED_RECORD_VERSION: &str = "1.0";
/// A clock this far behind the latest recorded event counts as rolled back.
const CLOCK_TOLERANCE_SECONDS: i64 = 300;
const CLOCK_SETTING: &str = "clock_rollback_sealed_for";

/// Encrypts integrity observations to the trainer. Disabled when the course declares no
/// recipients (ADR-0012); public ADR-0009 events and ADR-0014 flags still apply.
pub struct Sealer {
    recipients: Vec<age::x25519::Recipient>,
}

impl Sealer {
    /// From the manifest's `trainer_recipients` (read from the pristine content clone).
    pub fn new(recipients: &[String]) -> Self {
        Self {
            recipients: recipients
                .iter()
                .filter_map(|r| age::x25519::Recipient::from_str(r).ok())
                .collect(),
        }
    }

    pub fn enabled(&self) -> bool {
        !self.recipients.is_empty()
    }

    /// Seals one observation and stores only its ciphertext. Returns the record's sequence.
    pub fn seal(
        &self,
        store: &Store,
        content_id: &str,
        event: Value,
        at: &str,
    ) -> AppResult<Option<u64>> {
        if !self.enabled() {
            return Ok(None);
        }
        let (seq, prev) = store.sealed_head(content_id)?;
        let head = store.attempt_log(content_id)?.pop();
        let plaintext = serde_json::to_vec(&json!({
            "sealed_record_version": SEALED_RECORD_VERSION,
            "seq": seq,
            "content_id": content_id,
            "installation_id": store.installation_id()?,
            "sealed_at": at,
            "prev_sealed_sha256": prev,
            "attempt_log_head": {
                "seq": head.as_ref().map_or(0, |e| e.seq),
                "hash": head.map_or_else(|| "0".repeat(64), |e| e.hash),
            },
            "event": event,
        }))
        .map_err(|_| internal())?;
        let ciphertext = encrypt(&self.recipients, &plaintext)?;
        store.append_sealed(content_id, seq, &prev, &ciphertext, at)?;
        Ok(Some(seq))
    }
}

fn internal() -> AppError {
    AppError::new(
        ErrorCode::Internal,
        "an integrity record could not be written",
    )
}

pub(super) fn protect_files(
    recipients: &[String],
    files: &mut [super::snapshot::SnapshotFile],
) -> AppResult<()> {
    let keys = recipients
        .iter()
        .map(|s| s.parse::<age::x25519::Recipient>())
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| AppError::new(ErrorCode::Internal, "Invalid trainer encryption key"))?;
    for file in files {
        file.bytes = encrypt(&keys, &file.bytes)?;
        file.path.push_str(".age");
    }
    Ok(())
}

fn encrypt(recipients: &[age::x25519::Recipient], plaintext: &[u8]) -> AppResult<Vec<u8>> {
    use std::io::Write;
    let encryptor =
        age::Encryptor::with_recipients(recipients.iter().map(|r| r as &dyn age::Recipient))
            .map_err(|_| internal())?;
    let mut out = Vec::with_capacity(plaintext.len() + 256);
    let mut writer = encryptor.wrap_output(&mut out).map_err(|_| internal())?;
    writer.write_all(plaintext).map_err(|_| internal())?;
    writer.finish().map_err(|_| internal())?;
    Ok(out)
}

/// Records confirmed tampering, applies ADR-0014, and seals the detail for the trainer.
/// Returns the new flag, or `None` if this observation was already flagged.
pub struct Confirmation<'a> {
    pub kind: &'a str,
    pub flag_uid: &'a str,
    pub details: Value,
    pub window_start: &'a str,
    pub detected_at: &'a str,
    pub imported_from_fork: bool,
}

pub fn confirm(
    store: &mut Store,
    sealer: &Sealer,
    content_id: &str,
    c: Confirmation<'_>,
) -> AppResult<Option<IntegrityFlag>> {
    // Detection is never earlier than the clean point, even with a wrong clock.
    let window_start = c.window_start.min(c.detected_at);
    let flag = store.apply_flag(
        content_id,
        &NewFlag {
            flag_uid: c.flag_uid,
            kind: c.kind,
            detected_at: c.detected_at,
            window_start,
            details: c.details,
            imported_from_fork: c.imported_from_fork,
        },
    )?;
    if let Some(f) = &flag {
        crate::logging::warn("integrity", &format!("integrity flag {}", f.kind));
        sealer.seal(
            store,
            content_id,
            json!({"type": "consequences_applied", "flag": f}),
            c.detected_at,
        )?;
    }
    Ok(flag)
}

/// The flag as written publicly into `snapshot.json`.
pub fn public_flag(f: &IntegrityFlag) -> Value {
    json!({
        "flag_uid": f.flag_uid,
        "kind": f.kind,
        "detected_at": f.detected_at,
        "window_start": f.window_start,
        "window_end": f.window_end,
        "voided_assessments": f.voided_assessments,
        "frozen_xp": f.frozen_xp,
    })
}

/// An RFC 3339 time from the fork, normalized to UTC `Z` so window bounds compare as text.
fn utc(s: &str) -> Option<String> {
    use time::format_description::well_known::Rfc3339;
    let t = time::OffsetDateTime::parse(s, &Rfc3339).ok()?;
    t.to_offset(time::UtcOffset::UTC)
        .replace_nanosecond(0)
        .ok()?
        .format(&Rfc3339)
        .ok()
}

/// Re-imports flags the fork carries that this database lacks (ADR-0014: flags cannot be
/// shaken off). If the fork's snapshot came from this same installation, the database was
/// restored from an older copy, which is itself flagged.
pub fn reimport(
    store: &mut Store,
    sealer: &Sealer,
    content_id: &str,
    remote_snapshot: Option<&str>,
    now: &str,
) -> AppResult<Vec<IntegrityFlag>> {
    let Some(doc) = remote_snapshot.and_then(|s| serde_json::from_str::<Value>(s).ok()) else {
        return Ok(Vec::new());
    };
    let local: Vec<String> = store
        .integrity_flags(content_id)?
        .into_iter()
        .map(|f| f.flag_uid)
        .collect();
    let mut imported = Vec::new();
    for item in doc
        .get("integrity_flags")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .take(100)
    {
        let (Some(uid), Some(kind), Some(detected), Some(start)) = (
            item.get("flag_uid").and_then(Value::as_str),
            item.get("kind").and_then(Value::as_str),
            item.get("detected_at")
                .and_then(Value::as_str)
                .and_then(utc),
            item.get("window_start")
                .and_then(Value::as_str)
                .and_then(utc),
        ) else {
            continue;
        };
        if uid.len() > 128 || !FLAG_KINDS.contains(&kind) || local.iter().any(|l| l == uid) {
            continue;
        }
        if let Some(f) = confirm(
            store,
            sealer,
            content_id,
            Confirmation {
                kind,
                flag_uid: uid,
                details: json!({"imported": true}),
                window_start: &start,
                detected_at: &detected,
                imported_from_fork: true,
            },
        )? {
            imported.push(f);
        }
    }
    let same_installation = doc.get("installation_id").and_then(Value::as_str)
        == Some(store.installation_id()?.as_str());
    if !imported.is_empty() && same_installation {
        let snapshot_id: String = doc
            .get("snapshot_id")
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .chars()
            .take(64)
            .collect();
        let uid = format!("db-restore-{snapshot_id}");
        let start = store.clean_point(content_id)?;
        if let Some(f) = confirm(
            store,
            sealer,
            content_id,
            Confirmation {
                kind: "local_db_modified",
                flag_uid: &uid,
                details: json!({"reason": "flags_missing_locally", "fork_snapshot_id": snapshot_id}),
                window_start: &start,
                detected_at: now,
                imported_from_fork: false,
            },
        )? {
            imported.push(f);
        }
    }
    Ok(imported)
}

/// Whether the attempt log was edited outside the app; flags it once per break.
fn check_log(
    store: &mut Store,
    sealer: &Sealer,
    content_id: &str,
    now: &str,
) -> AppResult<Option<IntegrityFlag>> {
    let Err(error) = store.verify_attempt_log(content_id)? else {
        return Ok(None);
    };
    let seq = error.seq();
    let log = store.attempt_log(content_id)?;
    let bad = log.iter().find(|e| e.seq >= seq);
    let start = log
        .iter()
        .rev()
        .find(|e| e.seq < seq)
        .map(|e| e.at.clone())
        .map_or_else(|| store.installed_at(), Ok)?;
    let uid = format!(
        "db-{seq}-{}",
        bad.map_or("gap", |e| e.hash.as_str())
            .chars()
            .take(64)
            .collect::<String>()
    );
    confirm(
        store,
        sealer,
        content_id,
        Confirmation {
            kind: "local_db_modified",
            flag_uid: &uid,
            details: json!({"first_bad_seq": seq, "problem": error.to_string()}),
            window_start: &start,
            detected_at: now,
            imported_from_fork: false,
        },
    )
}

fn safe_relative(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with(['/', '\\'])
        && !path.contains(':')
        && path
            .split(['/', '\\'])
            .all(|s| !s.is_empty() && s != "." && s != "..")
}

/// Whether the pristine content clone was changed (answer keys, manifest, a local commit);
/// flags it and puts the course's own files back from the clone, offline.
fn check_content(
    store: &mut Store,
    sealer: &Sealer,
    git: &Git,
    content_id: &str,
    root: &Path,
    now: &str,
) -> AppResult<Option<IntegrityFlag>> {
    let Some(course) = store.installed_course(content_id)? else {
        return Ok(None);
    };
    let head = git.resolve(root, "HEAD", None)?;
    let changed = git.changed_paths(root)?;
    let head_moved = head.as_deref() != Some(course.commit_sha.as_str());
    if !head_moved && changed.is_empty() {
        return Ok(None);
    }
    let start = store.clean_point(content_id)?;
    let uid = format!("content-{}", uuid::Uuid::new_v4().simple());
    let flag = confirm(
        store,
        sealer,
        content_id,
        Confirmation {
            kind: "local_content_modified",
            flag_uid: &uid,
            details: json!({
                "changed_paths": changed.iter().take(50).collect::<Vec<_>>(),
                "changed_count": changed.len(),
                "head_moved": head_moved,
            }),
            window_start: &start,
            detected_at: now,
            imported_from_fork: false,
        },
    )?;
    // ADR-0014 (4): clean content before the learner continues. The clone holds the course
    // commit, so no network is needed.
    git.checkout_detached(root, &course.commit_sha)?;
    for path in git.changed_paths(root)? {
        if safe_relative(&path) {
            let target = root.join(&path);
            if target.starts_with(root) && std::fs::symlink_metadata(&target).is_ok() {
                crate::fsutil::remove_tree(&target).map_err(|_| internal())?;
            }
        }
    }
    if !git.changed_paths(root)?.is_empty() {
        return Err(AppError::new(
            ErrorCode::ContentInvalid,
            "the course files were changed and could not be restored; reinstall the course",
        ));
    }
    Ok(flag)
}

/// Seals a clock set back before the latest recorded event (never a consequence).
fn check_clock(store: &Store, sealer: &Sealer, content_id: &str, now: &str) -> AppResult<()> {
    let Some(latest) = store.attempt_log(content_id)?.pop() else {
        return Ok(());
    };
    let parse = |s: &str| {
        time::OffsetDateTime::parse(s, &time::format_description::well_known::Rfc3339).ok()
    };
    let (Some(latest_t), Some(now_t)) = (parse(&latest.at), parse(now)) else {
        return Ok(());
    };
    if (latest_t - now_t).whole_seconds() <= CLOCK_TOLERANCE_SECONDS
        || store.setting(CLOCK_SETTING)?.as_deref() == Some(latest.at.as_str())
    {
        return Ok(());
    }
    sealer.seal(
        store,
        content_id,
        json!({"type": "clock_rollback", "latest_recorded": latest.at, "clock": now}),
        now,
    )?;
    store.set_setting(CLOCK_SETTING, &latest.at)?;
    Ok(())
}

/// Startup and pre-submission checks (ADR-0014): the attempt log and the content clone.
/// Returns flags raised now.
pub fn check_local(
    store: &mut Store,
    sealer: &Sealer,
    git: &Git,
    content_id: &str,
    content_root: &Path,
    now: &str,
) -> AppResult<Vec<IntegrityFlag>> {
    check_clock(store, sealer, content_id, now)?;
    let mut flags = Vec::new();
    flags.extend(check_log(store, sealer, content_id, now)?);
    flags.extend(check_content(
        store,
        sealer,
        git,
        content_id,
        content_root,
        now,
    )?);
    Ok(flags)
}

#[cfg(test)]
mod tests;
