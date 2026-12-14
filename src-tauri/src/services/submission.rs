//! Submitting work to the learner's fork (ARCHITECTURE §9, ADR-0009). Each submission checks the
//! fork first, restores `submissions/` with a new commit if something else changed it, and never
//! deletes, force-pushes, or rewrites history. Results are tamper-evident, not tamper-proof.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde::Serialize;
use serde_json::{Value, json};
use ts_rs::TS;

use kgpractica_git::repo::tracking;
use kgpractica_git::{Git, GitError, Identity, PushAuth, RefName};
use kgpractica_store::Store;
use kgpractica_store::forks::ForkRecord;
use kgpractica_store::submissions::{SubmissionRecord, SyncOperation, SyncState};

use crate::clock;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::integrity::{self, Confirmation, Sealer};
use crate::services::snapshot::{self, SnapshotRequest, WorkExtensions};
use kgpractica_store::integrity::IntegrityFlag;

pub const SUBMIT: &str = "submit";
/// Pushes retried when the fork moves between our fetch and our push.
const PUSH_ROUNDS: usize = 3;

/// What the check before a submission found (ADR-0009 §4).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RemoteState {
    Clean,
    /// `submissions/` changed outside KGPractica; the commits that changed it.
    ExternalModification {
        foreign_commits: Vec<String>,
    },
    /// The last confirmed submission commit is no longer in the fork's history.
    HistoryRewritten,
    /// The fork holds a snapshot from another installation of KGPractica.
    InstallationChanged {
        other_installation_id: String,
    },
    /// The fork holds a snapshot from this installation that is ahead of the local attempt
    /// log: the database was restored from an older copy (ADR-0014 `local_db_modified`).
    DatabaseRolledBack {
        fork_snapshot_id: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Check {
    pub state: RemoteState,
    pub head: String,
    /// `submissions/snapshot.json` as it is in the fork.
    pub remote_snapshot: Option<String>,
    /// The latest confirmed submission, after recovering any interrupted push.
    pub record: Option<SubmissionRecord>,
}

/// Shown to the learner after a submission that found changes it did not make.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum IntegrityNotice {
    Restored {
        foreign_commits: Vec<String>,
    },
    HistoryRewritten,
    /// This computer's progress is older than what it already submitted.
    DatabaseRestored,
    InstallationChanged,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "stage", rename_all = "snake_case")]
#[ts(export)]
pub enum SubmitProgress {
    Checking,
    Preparing,
    Pushing,
    Done,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "status", rename_all = "snake_case")]
#[ts(export)]
pub enum SubmitOutcome {
    Submitted {
        record: Box<SubmissionRecord>,
        commit_url: String,
        notice: Option<IntegrityNotice>,
        /// Flags raised by this submission's check (ADR-0014), with their consequences.
        new_flags: Vec<IntegrityFlag>,
    },
    /// GitHub could not be reached; nothing is lost, and submitting again retries.
    Pending { reason: String },
}

pub struct SubmitEnv<'a> {
    pub store: &'a Mutex<Store>,
    pub git: &'a Git,
    pub fork_dir: PathBuf,
    pub fork: ForkRecord,
    pub content_id: &'a str,
    pub auth: Option<PushAuth>,
    pub identity: Identity,
    pub extensions: WorkExtensions,
    /// The installed course, for `outcome.json` (ADR-0020).
    pub model: Option<&'a kgpractica_content::model::CourseModel>,
    pub app_version: &'a str,
    /// Seals observations for the trainer (ADR-0012); disabled without recipients.
    pub sealer: &'a Sealer,
}

fn lock(store: &Mutex<Store>) -> AppResult<MutexGuard<'_, Store>> {
    store
        .lock()
        .map_err(|_| AppError::new(ErrorCode::Internal, "the progress store is unavailable"))
}

fn branch(fork: &ForkRecord) -> AppResult<RefName> {
    RefName::parse(&fork.default_branch).map_err(|_| {
        AppError::new(
            ErrorCode::InvalidArgument,
            "the fork's branch name is not valid",
        )
    })
}

/// The parts of a well-formed fork `snapshot.json` the check needs.
struct ForkSnapshot {
    installation_id: String,
    snapshot_id: String,
    log_head_seq: u64,
}

fn fork_snapshot(snapshot_json: &str) -> Option<ForkSnapshot> {
    let doc: Value = serde_json::from_str(snapshot_json).ok()?;
    if doc.get("snapshot_schema_version")?.as_str()? != snapshot::SNAPSHOT_SCHEMA_VERSION {
        return None;
    }
    doc.get("log_head_hash")?.as_str()?;
    let id = doc.get("installation_id")?.as_str()?;
    Some(ForkSnapshot {
        installation_id: uuid::Uuid::parse_str(id).ok()?.to_string(),
        snapshot_id: doc.get("snapshot_id")?.as_str()?.chars().take(64).collect(),
        log_head_seq: doc.get("log_head_seq")?.as_u64()?,
    })
}

/// Compares the fetched fork with the latest confirmed submission (ADR-0009 §4).
/// `unconfirmed` are local commits whose push was never confirmed, newest first.
pub fn classify(
    git: &Git,
    repo: &Path,
    branch: &RefName,
    record: Option<SubmissionRecord>,
    unconfirmed: &[SubmissionRecord],
    installation_id: &str,
    local_log_seq: u64,
) -> AppResult<(Check, Option<SubmissionRecord>)> {
    let remote = tracking(branch);
    let head = git.resolve(repo, &remote, None)?.ok_or_else(|| {
        AppError::new(
            ErrorCode::NotFound,
            "the fork's branch was not found on GitHub",
        )
    })?;
    let remote_snapshot = git.show_snapshot(repo, &remote)?;
    let remote_tree = git.resolve(repo, &remote, Some(snapshot::FOLDER))?;

    // A push that reached GitHub before the app could record it is ours, not a foreign change.
    let mut recovered = None;
    for candidate in unconfirmed {
        let newer = match &record {
            None => true,
            Some(r) => {
                r.commit_sha != candidate.commit_sha
                    && git.is_ancestor(repo, &r.commit_sha, &candidate.commit_sha)?
            }
        };
        if newer
            && git.resolve(repo, &candidate.commit_sha, None)?.is_some()
            && git.is_ancestor(repo, &candidate.commit_sha, &remote)?
        {
            recovered = Some(candidate.clone());
            break;
        }
    }
    let record = recovered.clone().or(record);

    let parsed = remote_snapshot.as_deref().and_then(fork_snapshot);
    let other = parsed
        .as_ref()
        .map(|p| p.installation_id.clone())
        .filter(|other| other != installation_id);
    // Our own installation's snapshot, ahead of our own log: the database went back in time.
    let rolled_back = parsed
        .as_ref()
        .filter(|p| p.installation_id == installation_id && p.log_head_seq > local_log_seq)
        .map(|p| p.snapshot_id.clone());
    let state = match &record {
        _ if rolled_back.is_some() => RemoteState::DatabaseRolledBack {
            fork_snapshot_id: rolled_back.unwrap_or_default(),
        },
        None => match other {
            Some(other_installation_id) => RemoteState::InstallationChanged {
                other_installation_id,
            },
            None => RemoteState::Clean,
        },
        Some(r)
            if git.resolve(repo, &r.commit_sha, None)?.is_none()
                || !git.is_ancestor(repo, &r.commit_sha, &remote)? =>
        {
            RemoteState::HistoryRewritten
        }
        Some(r) if remote_tree.as_deref() != Some(r.tree_sha.as_str()) => match other {
            // Another computer of the same learner submitted (ADR-0009: one active installation).
            Some(other_installation_id) => RemoteState::InstallationChanged {
                other_installation_id,
            },
            None => RemoteState::ExternalModification {
                foreign_commits: git.commits_touching_submissions(repo, &r.commit_sha, &remote)?,
            },
        },
        Some(_) => RemoteState::Clean,
    };
    Ok((
        Check {
            state,
            head,
            remote_snapshot,
            record,
        },
        recovered,
    ))
}

fn unconfirmed(ops: &[SyncOperation]) -> Vec<(i64, SubmissionRecord)> {
    ops.iter()
        .filter_map(|op| {
            serde_json::from_value::<SubmissionRecord>(op.payload.clone())
                .ok()
                .map(|r| (op.id, r))
        })
        .collect()
}

/// Appends the integrity event for a mismatch once per fork state (a retried submission that
/// meets the same state does not log it again).
fn log_observation(
    store: &mut Store,
    sealer: &Sealer,
    content_id: &str,
    check: &Check,
    at: &str,
) -> AppResult<(Option<IntegrityNotice>, Vec<IntegrityFlag>)> {
    let expected = check.record.as_ref();
    let (event_type, payload, notice) = match &check.state {
        RemoteState::Clean => return Ok((None, Vec::new())),
        RemoteState::ExternalModification { foreign_commits } => (
            "external_modification_detected",
            json!({
                "foreign_commits": foreign_commits,
                "expected_tree": expected.map(|r| &r.tree_sha),
                "expected_commit": expected.map(|r| &r.commit_sha),
                "remote_head": check.head,
            }),
            IntegrityNotice::Restored {
                foreign_commits: foreign_commits.clone(),
            },
        ),
        RemoteState::HistoryRewritten => (
            "history_rewritten",
            json!({
                "expected_commit": expected.map(|r| &r.commit_sha),
                "expected_tree": expected.map(|r| &r.tree_sha),
                "remote_head": check.head,
            }),
            IntegrityNotice::HistoryRewritten,
        ),
        RemoteState::DatabaseRolledBack { fork_snapshot_id } => (
            "local_db_modified",
            json!({
                "reason": "database_older_than_fork",
                "fork_snapshot_id": fork_snapshot_id,
                "remote_head": check.head,
            }),
            IntegrityNotice::DatabaseRestored,
        ),
        RemoteState::InstallationChanged {
            other_installation_id,
        } => (
            "installation_changed",
            json!({"other_installation_id": other_installation_id, "remote_head": check.head}),
            IntegrityNotice::InstallationChanged,
        ),
    };
    let last = store.attempt_log(content_id)?.pop();
    let repeated = last.is_some_and(|e| {
        e.event_type == event_type && e.payload.get("remote_head") == Some(&json!(check.head))
    });
    if !repeated {
        store.append_log_event(content_id, event_type, at, payload.clone())?;
        let mut sealed = payload;
        if let Value::Object(map) = &mut sealed {
            map.insert("type".into(), json!(event_type));
        }
        sealer.seal(store, content_id, sealed, at)?;
    }
    // ADR-0014: only these two of the ADR-0009 states are confirmed tampering.
    let uid = match &check.state {
        RemoteState::ExternalModification { .. } => format!("ext-{}", check.head),
        RemoteState::HistoryRewritten => format!("hist-{}", check.head),
        // Same id as `integrity::reimport` uses, so one restore is flagged once.
        RemoteState::DatabaseRolledBack { fork_snapshot_id } => {
            format!("db-restore-{fork_snapshot_id}")
        }
        _ => return Ok((Some(notice), Vec::new())),
    };
    let start = match expected {
        Some(r) => r.confirmed_at.clone(),
        None => store.installed_at()?,
    };
    let flag = integrity::confirm(
        store,
        sealer,
        content_id,
        Confirmation {
            kind: event_type,
            flag_uid: &uid,
            details: json!({"remote_head": check.head}),
            window_start: &start,
            detected_at: at,
            imported_from_fork: false,
        },
    )?;
    Ok((Some(notice), flag.into_iter().collect()))
}

fn pending(store: &Store, op: i64, e: &AppError) -> AppResult<SubmitOutcome> {
    store.update_sync(
        op,
        SyncState::Failed,
        Some(&e.message),
        None,
        &clock::now_rfc3339(),
    )?;
    crate::logging::warn("submit", "submission kept for later");
    Ok(SubmitOutcome::Pending {
        reason: e.message.clone(),
    })
}

fn offline(e: &GitError) -> bool {
    matches!(e, GitError::Network | GitError::Timeout { .. })
}

/// Submits the learner's work. Local progress is never changed except for appended integrity
/// events; a network failure leaves a retryable record and returns `Pending`.
pub fn submit(
    env: &SubmitEnv<'_>,
    progress: &mut dyn FnMut(SubmitProgress),
) -> AppResult<SubmitOutcome> {
    if !env.fork_dir.join(".git").exists() {
        return Err(AppError::new(
            ErrorCode::NotFound,
            "set up your submission repository first",
        ));
    }
    let branch = branch(&env.fork)?;
    let repo = env.fork_dir.as_path();
    let op = lock(env.store)?.queue_sync(env.content_id, SUBMIT, &clock::now_rfc3339())?;

    for _ in 0..PUSH_ROUNDS {
        progress(SubmitProgress::Checking);
        if let Err(e) = env.git.fetch(repo, &branch, env.auth.as_ref()) {
            let app = AppError::from(e.clone());
            return if offline(&e) {
                pending(&*lock(env.store)?, op, &app)
            } else {
                let _ = pending(&*lock(env.store)?, op, &app);
                Err(app)
            };
        }

        let (check, (notice, new_flags)) = {
            let mut store = lock(env.store)?;
            let ops = unconfirmed(&store.unconfirmed_syncs(env.content_id, SUBMIT)?);
            let candidates: Vec<SubmissionRecord> = ops.iter().map(|(_, r)| r.clone()).collect();
            let (check, recovered) = classify(
                env.git,
                repo,
                &branch,
                store.latest_submission(env.content_id)?,
                &candidates,
                &store.installation_id()?,
                store
                    .attempt_log(env.content_id)?
                    .last()
                    .map_or(0, |e| e.seq),
            )?;
            if let Some(found) = recovered {
                let now = clock::now_rfc3339();
                store.record_submission(
                    env.content_id,
                    &SubmissionRecord {
                        confirmed_at: now.clone(),
                        ..found.clone()
                    },
                )?;
                if let Some((id, _)) = ops.iter().find(|(_, r)| r.commit_sha == found.commit_sha) {
                    store.update_sync(*id, SyncState::Pushed, None, None, &now)?;
                }
            }
            let now = clock::now_rfc3339();
            let mut flags = integrity::reimport(
                &mut store,
                env.sealer,
                env.content_id,
                check.remote_snapshot.as_deref(),
                &now,
            )?;
            let (notice, raised) =
                log_observation(&mut store, env.sealer, env.content_id, &check, &now)?;
            flags.extend(raised);
            (check, (notice, flags))
        };

        progress(SubmitProgress::Preparing);
        let restore_of = match check.state {
            RemoteState::ExternalModification { .. }
            | RemoteState::HistoryRewritten
            | RemoteState::DatabaseRolledBack { .. } => {
                check.record.as_ref().map(|r| r.commit_sha.clone())
            }
            _ => None,
        };
        let submitted_at = clock::now_rfc3339();
        let snap = snapshot::build(
            &*lock(env.store)?,
            &SnapshotRequest {
                content_id: env.content_id,
                generated_at: &submitted_at,
                app_version: env.app_version,
                previous_commit: check.record.as_ref().map(|r| r.commit_sha.as_str()),
                previous_snapshot: check.remote_snapshot.as_deref(),
                restore_of: restore_of.as_deref(),
                extensions: &env.extensions,
                model: env.model,
            },
        )?;
        env.git.checkout_detached(repo, &tracking(&branch))?;
        snapshot::write(&snap, repo)?;
        env.git.add_submissions(repo)?;
        let mut message = format!(
            "Submit KGPractica snapshot\n\nKGPractica-Snapshot: {}\nKGPractica-Log-Head: {}",
            snap.snapshot_id, snap.log_head_hash
        );
        if let Some(sha) = &restore_of {
            message.push_str(&format!("\nKGPractica-Restore: {sha}"));
        }
        let commit_sha = env.git.commit(repo, &message, &env.identity)?;
        let tree_sha = env
            .git
            .resolve(repo, &commit_sha, Some(snapshot::FOLDER))?
            .ok_or_else(|| {
                AppError::new(ErrorCode::Internal, "the submission could not be read back")
            })?;
        let record = SubmissionRecord {
            snapshot_id: snap.snapshot_id.clone(),
            commit_sha: commit_sha.clone(),
            tree_sha,
            remote_url: env.fork.html_url.clone(),
            branch: branch.as_str().to_owned(),
            log_head_seq: snap.log_head_seq as i64,
            log_head_hash: snap.log_head_hash.clone(),
            submitted_at: submitted_at.clone(),
            confirmed_at: submitted_at.clone(),
        };
        let payload = serde_json::to_value(&record).map_err(|_| {
            AppError::new(ErrorCode::Internal, "the submission could not be recorded")
        })?;
        lock(env.store)?.update_sync(
            op,
            SyncState::CommittedLocal,
            None,
            Some(&payload),
            &clock::now_rfc3339(),
        )?;

        progress(SubmitProgress::Pushing);
        match env.git.push(repo, &branch, env.auth.as_ref()) {
            Ok(()) => {}
            // The fork moved since our fetch: check again and build on top of it.
            Err(GitError::Rejected) => continue,
            Err(e) if offline(&e) => return pending(&*lock(env.store)?, op, &e.into()),
            Err(e) => {
                let app = AppError::from(e);
                let _ = pending(&*lock(env.store)?, op, &app);
                return Err(app);
            }
        }

        let confirmed = SubmissionRecord {
            confirmed_at: clock::now_rfc3339(),
            ..record
        };
        let store = lock(env.store)?;
        store.record_submission(env.content_id, &confirmed)?;
        store.update_sync(op, SyncState::Pushed, None, None, &confirmed.confirmed_at)?;
        progress(SubmitProgress::Done);
        crate::logging::info("submit", "submission confirmed");
        return Ok(SubmitOutcome::Submitted {
            commit_url: format!("{}/commit/{}", env.fork.html_url, commit_sha),
            record: Box::new(confirmed),
            notice,
            new_flags,
        });
    }
    let e = AppError::new(
        ErrorCode::Network,
        "your fork kept changing on GitHub while submitting; try again in a moment",
    );
    let _ = pending(&*lock(env.store)?, op, &e);
    Err(e)
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct PreviewFile {
    /// Path in the fork, e.g. `submissions/snapshot.json`.
    pub path: String,
    #[ts(type = "number")]
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct SubmissionPreview {
    pub files: Vec<PreviewFile>,
    /// `owner/repo`.
    pub destination: String,
    pub html_url: String,
    pub branch: String,
    /// Events in the attempt log, and how many are new since the last submission.
    #[ts(type = "number")]
    pub log_events: u64,
    #[ts(type = "number")]
    pub new_events: u64,
}

/// What a submission would send now, offline. The real snapshot is rebuilt at submit time.
pub fn preview(
    store: &Store,
    content_id: &str,
    fork: &ForkRecord,
    extensions: &WorkExtensions,
    model: Option<&kgpractica_content::model::CourseModel>,
    app_version: &str,
) -> AppResult<SubmissionPreview> {
    let last = store.latest_submission(content_id)?;
    let snap = snapshot::build(
        store,
        &SnapshotRequest {
            content_id,
            generated_at: &clock::now_rfc3339(),
            app_version,
            previous_commit: last.as_ref().map(|r| r.commit_sha.as_str()),
            previous_snapshot: None,
            restore_of: None,
            extensions,
            model,
        },
    )?;
    let submitted = last.map(|r| r.log_head_seq.max(0) as u64).unwrap_or(0);
    Ok(SubmissionPreview {
        files: snap
            .files
            .iter()
            .map(|f| PreviewFile {
                path: format!("{}/{}", snapshot::FOLDER, f.path),
                bytes: f.bytes.len() as u64,
            })
            .collect(),
        destination: format!("{}/{}", fork.owner, fork.repo),
        html_url: fork.html_url.clone(),
        branch: fork.default_branch.clone(),
        log_events: snap.log_head_seq,
        new_events: snap.log_head_seq.saturating_sub(submitted),
    })
}
