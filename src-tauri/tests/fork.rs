//! Linking the learner's fork end to end: a scripted GitHub API and a real local Git repository.

use std::collections::VecDeque;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::sync::Mutex;

use serde_json::{Value, json};

use kgpractica_git::{Git, Remote};
use kgpractica_lib::error::{AppResult, ErrorCode};
use kgpractica_lib::services::fork::{self, LinkProgress, LinkRequest};
use kgpractica_lib::services::github::{Account, ApiResponse, Body, GitHubHttp, Method};
use kgpractica_store::Store;
use kgpractica_store::courses::InstalledCourse;

const T: &str = "2026-12-14T10:00:00Z";
const NAME: &str = "711726ucs123_python-basics";

fn setup_git(dir: &Path, args: &[&str]) {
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
}

struct Script(Mutex<VecDeque<(u16, Value)>>);

impl GitHubHttp for Script {
    fn request(
        &self,
        _m: Method,
        url: &str,
        token: Option<&str>,
        _b: Option<Body>,
    ) -> AppResult<ApiResponse> {
        assert!(url.starts_with("https://api.github.com/"), "{url}");
        assert_eq!(token, Some("gho_test"));
        let (status, body) = self.0.lock().unwrap().pop_front().expect("scripted");
        Ok(ApiResponse { status, body })
    }
}

fn fork_json() -> Value {
    json!({"owner": {"login": "ada"}, "name": NAME, "default_branch": "main",
           "fork": true, "parent": {"full_name": "kgkite/python-basics"}})
}

fn course(source_url: &str) -> InstalledCourse {
    InstalledCourse {
        content_id: "python-basics".into(),
        title: "Python Basics".into(),
        source_url: source_url.into(),
        ref_name: "main".into(),
        commit_sha: "a".repeat(40),
        content_version: "1.0.0".into(),
        installed_at: T.into(),
        updated_at: T.into(),
        content_dir: "content-aaaaaaaaaaaa".into(),
    }
}

#[test]
fn links_clones_and_keeps_an_existing_clone() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let remote_repo = root.join("ada-fork");
    fs::create_dir_all(&remote_repo).unwrap();
    setup_git(&remote_repo, &["init", "-q"]);
    fs::write(remote_repo.join("manifest.json"), "{}").unwrap();
    setup_git(&remote_repo, &["add", "."]);
    setup_git(&remote_repo, &["commit", "-q", "-m", "course"]);

    let mut store = Store::open_in_memory(T).unwrap();
    store
        .record_installation(&course("https://github.com/kgkite/python-basics"), &[])
        .unwrap();
    let git = Git::new(&root.join("isolation"), vec![]).unwrap();
    let courses = root.join("courses");
    let staging = root.join("staging");
    let account = Account {
        login: "ada".into(),
        id: 42,
    };
    let local = Remote::parse(&format!("local:{}", remote_repo.display())).unwrap();

    let http = Script(Mutex::new(vec![(200, fork_json())].into()));
    let mut stages = Vec::new();
    let record = fork::link_fork(
        &http,
        &store,
        &git,
        (&courses, &staging),
        LinkRequest {
            content_id: "python-basics",
            token: "gho_test",
            account: &account,
            repo_name: NAME,
            clone_from: Some(local.clone()),
        },
        &mut |p| stages.push(p),
    )
    .unwrap();
    assert_eq!(
        record.html_url,
        "https://github.com/ada/711726ucs123_python-basics"
    );
    assert_eq!(store.fork("python-basics").unwrap().unwrap().owner, "ada");
    let clone = fork::fork_dir(&courses, "python-basics");
    assert!(clone.join("manifest.json").is_file());
    assert_eq!(
        stages,
        vec![
            LinkProgress::FindingFork,
            LinkProgress::Cloning,
            LinkProgress::Done
        ]
    );

    // Linking again keeps the clone (it may hold unpushed submission commits).
    fs::write(clone.join("local-only.txt"), "unpushed work").unwrap();
    let http = Script(Mutex::new(vec![(200, fork_json())].into()));
    fork::link_fork(
        &http,
        &store,
        &git,
        (&courses, &staging),
        LinkRequest {
            content_id: "python-basics",
            token: "gho_test",
            account: &account,
            repo_name: NAME,
            clone_from: Some(local),
        },
        &mut |_| (),
    )
    .unwrap();
    assert!(clone.join("local-only.txt").is_file());
}

#[test]
fn refuses_courses_that_are_not_installed() {
    let tmp = tempfile::tempdir().unwrap();
    let store = Store::open_in_memory(T).unwrap();
    let git = Git::new(&tmp.path().join("isolation"), vec![]).unwrap();
    let account = Account {
        login: "ada".into(),
        id: 42,
    };
    let http = Script(Mutex::new(VecDeque::new()));
    let err = fork::link_fork(
        &http,
        &store,
        &git,
        (tmp.path(), tmp.path()),
        LinkRequest {
            content_id: "nope",
            token: "gho_test",
            account: &account,
            repo_name: NAME,
            clone_from: None,
        },
        &mut |_| (),
    )
    .unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);
}
