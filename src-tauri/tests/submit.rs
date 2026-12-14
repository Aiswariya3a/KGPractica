//! Submissions end to end against local bare "forks" (ADR-0009 cases): first submission, a
//! web-UI edit, "Sync fork", a force-push, a second installation, an interrupted push, and
//! offline. No case deletes data or rewrites history.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use serde_json::{Value, json};

use kgpractica_domain::hashchain::{self, ChainEvent};
use kgpractica_git::{Git, Identity, Remote};
use kgpractica_lib::services::snapshot::WorkExtensions;
use kgpractica_lib::services::submission::{self, IntegrityNotice, SubmitEnv, SubmitOutcome};
use kgpractica_store::Store;
use kgpractica_store::courses::{ActivityRow, InstalledCourse};
use kgpractica_store::forks::ForkRecord;
use kgpractica_store::submissions::{SubmissionRecord, SyncState};

const T: &str = "2026-12-14T10:00:00Z";

fn git_cmd(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args([
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(["-c", "init.defaultBranch=main", "-c", "core.autocrlf=false"])
        .args(args)
        .current_dir(dir)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

struct World {
    _tmp: tempfile::TempDir,
    root: PathBuf,
    bare: PathBuf,
    git: Git,
}

impl World {
    fn new() -> Self {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().to_path_buf();
        let src = root.join("upstream");
        fs::create_dir_all(&src).unwrap();
        git_cmd(&src, &["init", "-q"]);
        fs::write(src.join("manifest.json"), "{}").unwrap();
        git_cmd(&src, &["add", "."]);
        git_cmd(&src, &["commit", "-q", "-m", "course"]);
        let bare = root.join("fork.git");
        git_cmd(
            &root,
            &[
                "clone",
                "-q",
                "--bare",
                &src.to_string_lossy(),
                &bare.to_string_lossy(),
            ],
        );
        let git = Git::new(&root.join("isolation"), vec![]).unwrap();
        Self {
            _tmp: tmp,
            root,
            bare,
            git,
        }
    }

    /// A learner's computer: its own store and fork clone.
    fn computer(&self, name: &str) -> Computer {
        let mut store = Store::open_in_memory(T).unwrap();
        store
            .record_installation(
                &InstalledCourse {
                    content_id: "py".into(),
                    title: "Python".into(),
                    source_url: "https://github.com/kgkite/py".into(),
                    ref_name: "main".into(),
                    commit_sha: "a".repeat(40),
                    content_version: "1.0.0".into(),
                    installed_at: T.into(),
                    updated_at: T.into(),
                    content_dir: "content-a".into(),
                },
                &[ActivityRow {
                    activity_id: "sum",
                    version: 1,
                    module_id: "basics",
                    activity_type: "code-editor",
                }],
            )
            .unwrap();
        store
            .append_log_event(
                "py",
                "attempt",
                T,
                json!({"response": {"kind": "test_run", "results": []}}),
            )
            .unwrap();
        store
            .save_draft("py", "basics", "sum", "print(1 + 1)\n", T)
            .unwrap();
        let clone = self.root.join(name);
        let remote = Remote::parse(&format!("local:{}", self.bare.display())).unwrap();
        self.git
            .clone_branch(
                &remote,
                &kgpractica_git::RefName::parse("main").unwrap(),
                &clone,
            )
            .unwrap();
        Computer {
            store: Mutex::new(store),
            clone,
        }
    }

    /// A change made on github.com or another clone, pushed to the fork.
    fn outside_commit(&self, file: &str, text: &str) -> String {
        let other = self
            .root
            .join(format!("web-{}", uuid::Uuid::new_v4().simple()));
        git_cmd(
            &self.root,
            &[
                "clone",
                "-q",
                &self.bare.to_string_lossy(),
                &other.to_string_lossy(),
            ],
        );
        let path = other.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, text).unwrap();
        git_cmd(&other, &["add", "-A"]);
        git_cmd(&other, &["commit", "-q", "-m", "edit on GitHub"]);
        git_cmd(&other, &["push", "-q", "origin", "HEAD:main"]);
        git_cmd(&other, &["rev-parse", "HEAD"])
    }

    fn remote_file(&self, path: &str) -> String {
        git_cmd(&self.bare, &["show", &format!("main:{path}")])
    }

    fn history(&self) -> Vec<String> {
        git_cmd(&self.bare, &["rev-list", "main"])
            .lines()
            .map(str::to_owned)
            .collect()
    }
}

struct Computer {
    store: Mutex<Store>,
    clone: PathBuf,
}

fn extensions() -> WorkExtensions {
    [(("basics".to_owned(), "sum".to_owned()), "py")]
        .into_iter()
        .collect()
}

fn env<'a>(world: &'a World, computer: &'a Computer) -> SubmitEnv<'a> {
    SubmitEnv {
        store: &computer.store,
        git: &world.git,
        fork_dir: computer.clone.clone(),
        fork: ForkRecord {
            owner: "ada".into(),
            repo: "py".into(),
            html_url: "https://github.com/ada/py".into(),
            default_branch: "main".into(),
            linked_at: T.into(),
        },
        content_id: "py",
        auth: None,
        identity: Identity::github("ada", 42),
        extensions: extensions(),
        app_version: "0.1.0",
    }
}

fn submit(world: &World, computer: &Computer) -> (SubmissionRecord, Option<IntegrityNotice>) {
    let mut stages = Vec::new();
    match submission::submit(&env(world, computer), &mut |p| stages.push(p)).unwrap() {
        SubmitOutcome::Submitted {
            record,
            notice,
            commit_url,
        } => {
            assert_eq!(
                commit_url,
                format!("https://github.com/ada/py/commit/{}", record.commit_sha)
            );
            (*record, notice)
        }
        other => panic!("{other:?}"),
    }
}

fn last_event(computer: &Computer) -> ChainEvent {
    computer
        .store
        .lock()
        .unwrap()
        .attempt_log("py")
        .unwrap()
        .pop()
        .unwrap()
}

fn schema_validator(name: &str) -> jsonschema::Validator {
    let text = fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schemas")
            .join(name),
    )
    .unwrap();
    jsonschema::options()
        .offline()
        .build(&serde_json::from_str::<Value>(&text).unwrap())
        .unwrap()
}

#[test]
fn first_submission_writes_only_submissions_and_records_it() {
    let world = World::new();
    let pc = world.computer("pc");
    let (record, notice) = submit(&world, &pc);
    assert_eq!(notice, None);
    assert_eq!(
        pc.store.lock().unwrap().latest_submission("py").unwrap(),
        Some(record.clone())
    );
    assert_eq!(
        git_cmd(&world.bare, &["rev-parse", "main"]),
        record.commit_sha
    );

    let changed = git_cmd(&world.bare, &["show", "--name-only", "--format=", "main"]);
    let mut files: Vec<&str> = changed.lines().collect();
    files.sort();
    assert_eq!(
        files,
        [
            "submissions/attempts.jsonl",
            "submissions/snapshot.json",
            "submissions/work/basics/sum.py"
        ]
    );
    let message = git_cmd(
        &world.bare,
        &["log", "-1", "--format=%an <%ae>%n%B", "main"],
    );
    assert!(message.starts_with("ada <42+ada@users.noreply.github.com>"));
    assert!(message.contains(&format!("KGPractica-Snapshot: {}", record.snapshot_id)));
    assert!(message.contains(&format!("KGPractica-Log-Head: {}", record.log_head_hash)));

    let snapshot: Value =
        serde_json::from_str(&world.remote_file("submissions/snapshot.json")).unwrap();
    let errors: Vec<String> = schema_validator("snapshot.schema.json")
        .iter_errors(&snapshot)
        .map(|e| e.to_string())
        .collect();
    assert!(errors.is_empty(), "{errors:?}");
    assert_eq!(
        snapshot["summary"]["modules"][0]["activities"][0]["activity_id"],
        "sum"
    );
    assert_eq!(
        world.remote_file("submissions/work/basics/sum.py"),
        "print(1 + 1)"
    );

    let events: Vec<ChainEvent> = world
        .remote_file("submissions/attempts.jsonl")
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(hashchain::verify(&events), Ok(()));
    let event_schema = schema_validator("attempt-event.schema.json");
    for e in &events {
        assert!(event_schema.is_valid(&serde_json::to_value(e).unwrap()));
    }
    assert_eq!(events.last().unwrap().hash, record.log_head_hash);
    let text = world.remote_file("submissions/snapshot.json")
        + &world.remote_file("submissions/attempts.jsonl");
    assert!(
        !text.contains(&*world.root.to_string_lossy()),
        "no local paths in the snapshot"
    );
}

#[test]
fn web_edit_is_restored_on_top_and_kept_as_evidence() {
    let world = World::new();
    let pc = world.computer("pc");
    let (first, _) = submit(&world, &pc);
    let foreign = world.outside_commit("submissions/snapshot.json", "{\"xp\": 99999}");
    let (second, notice) = submit(&world, &pc);
    assert_eq!(
        notice,
        Some(IntegrityNotice::Restored {
            foreign_commits: vec![foreign.clone()]
        })
    );
    let history = world.history();
    assert!(
        history.contains(&foreign) && history.contains(&first.commit_sha),
        "nothing removed"
    );
    assert_eq!(history[0], second.commit_sha);
    let event = last_event(&pc);
    assert_eq!(event.event_type, "external_modification_detected");
    assert_eq!(event.payload["foreign_commits"], json!([foreign]));
    assert_eq!(event.payload["expected_tree"], json!(first.tree_sha));
    let snapshot: Value =
        serde_json::from_str(&world.remote_file("submissions/snapshot.json")).unwrap();
    assert_eq!(snapshot["restore_of"], json!(first.commit_sha));
    assert!(
        git_cmd(&world.bare, &["log", "-1", "--format=%B", "main"])
            .contains(&format!("KGPractica-Restore: {}", first.commit_sha))
    );
    // Learning progress is unchanged: only the observation was appended.
    assert_eq!(pc.store.lock().unwrap().attempt_log("py").unwrap().len(), 2);
    let (_, notice) = submit(&world, &pc);
    assert_eq!(notice, None, "restored: the next submission is clean");
}

#[test]
fn sync_fork_and_edits_outside_submissions_are_clean() {
    let world = World::new();
    let pc = world.computer("pc");
    let (first, _) = submit(&world, &pc);
    let readme = world.outside_commit("README.md", "course update");
    let (second, notice) = submit(&world, &pc);
    assert_eq!(notice, None);
    assert_ne!(first.commit_sha, second.commit_sha);
    assert!(world.history().contains(&readme));
    assert_eq!(world.remote_file("README.md"), "course update");
}

#[test]
fn force_pushed_history_is_reported_and_never_forced_back() {
    let world = World::new();
    let pc = world.computer("pc");
    let (first, _) = submit(&world, &pc);
    let rewriter = world.root.join("rewriter");
    git_cmd(
        &world.root,
        &[
            "clone",
            "-q",
            &world.bare.to_string_lossy(),
            &rewriter.to_string_lossy(),
        ],
    );
    git_cmd(&rewriter, &["reset", "-q", "--hard", "HEAD~1"]);
    git_cmd(&rewriter, &["push", "-q", "--force", "origin", "HEAD:main"]);
    let rewritten_head = git_cmd(&world.bare, &["rev-parse", "main"]);
    let (second, notice) = submit(&world, &pc);
    assert_eq!(notice, Some(IntegrityNotice::HistoryRewritten));
    // Built on top of the rewritten head: a normal push, not a force-push back.
    assert_eq!(
        git_cmd(&world.bare, &["rev-parse", "main~1"]),
        rewritten_head
    );
    assert_eq!(last_event(&pc).event_type, "history_rewritten");
    assert_eq!(
        last_event(&pc).payload["expected_commit"],
        json!(first.commit_sha)
    );
    assert!(world.history().contains(&second.commit_sha));
}

#[test]
fn a_second_installation_is_reported_not_treated_as_tampering() {
    let world = World::new();
    let laptop = world.computer("laptop");
    submit(&world, &laptop);
    let desktop = world.computer("desktop");
    let (_, notice) = submit(&world, &desktop);
    assert_eq!(notice, Some(IntegrityNotice::InstallationChanged));
    assert_eq!(last_event(&desktop).event_type, "installation_changed");
    // Back on the first computer: another installation's snapshot, not an external edit.
    let (_, notice) = submit(&world, &laptop);
    assert_eq!(notice, Some(IntegrityNotice::InstallationChanged));
}

#[test]
fn an_interrupted_push_is_recovered_not_flagged() {
    let world = World::new();
    let pc = world.computer("pc");
    let (first, _) = submit(&world, &pc);
    // Simulate a crash after the push reached GitHub but before it was recorded: the push is
    // made, the sync row says committed_local, and submission_records has no row.
    let (pushed_record, op) = {
        let store = pc.store.lock().unwrap();
        let op = store.queue_sync("py", "submit", T).unwrap();
        (first.clone(), op)
    };
    let snapshot_path = pc.clone.join("submissions/snapshot.json");
    fs::write(
        &snapshot_path,
        fs::read_to_string(&snapshot_path)
            .unwrap()
            .replace(&first.snapshot_id, "11111111-1111-4111-8111-111111111111"),
    )
    .unwrap();
    world.git.add_submissions(&pc.clone).unwrap();
    let sha = world
        .git
        .commit(&pc.clone, "Submit", &Identity::github("ada", 42))
        .unwrap();
    world
        .git
        .push(
            &pc.clone,
            &kgpractica_git::RefName::parse("main").unwrap(),
            None,
        )
        .unwrap();
    let tree = world
        .git
        .resolve(&pc.clone, &sha, Some("submissions"))
        .unwrap()
        .unwrap();
    let crashed = SubmissionRecord {
        snapshot_id: "11111111-1111-4111-8111-111111111111".into(),
        commit_sha: sha.clone(),
        tree_sha: tree,
        ..pushed_record
    };
    pc.store
        .lock()
        .unwrap()
        .update_sync(
            op,
            SyncState::CommittedLocal,
            None,
            Some(&serde_json::to_value(&crashed).unwrap()),
            T,
        )
        .unwrap();

    let (_, notice) = submit(&world, &pc);
    assert_eq!(notice, None, "our own push is not an external modification");
    let store = pc.store.lock().unwrap();
    assert!(
        store
            .attempt_log("py")
            .unwrap()
            .iter()
            .all(|e| e.event_type == "attempt")
    );
    assert!(store.unconfirmed_syncs("py", "submit").unwrap().is_empty());
}

#[test]
fn offline_submission_is_pending_and_retryable() {
    let world = World::new();
    let pc = world.computer("pc");
    git_cmd(
        &pc.clone,
        &[
            "remote",
            "set-url",
            "origin",
            "https://127.0.0.1:9/ada/py.git",
        ],
    );
    let outcome = submission::submit(&env(&world, &pc), &mut |_| ()).unwrap();
    assert!(
        matches!(outcome, SubmitOutcome::Pending { .. }),
        "{outcome:?}"
    );
    let store = pc.store.lock().unwrap();
    let op = store.latest_sync("py", "submit").unwrap().unwrap();
    assert_eq!((op.state, op.tries), (SyncState::Failed, 1));
    assert_eq!(store.latest_submission("py").unwrap(), None);
    assert_eq!(
        store.attempt_log("py").unwrap().len(),
        1,
        "progress untouched"
    );
}
