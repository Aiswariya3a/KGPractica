//! Course install end to end against a local Git repository built from the fixture course.

use std::cell::RefCell;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use kgpractica_git::Git;
use kgpractica_lib::error::ErrorCode;
use kgpractica_lib::services::courses::{self, GitStatus, InstallResult, InstallStage};
use kgpractica_lib::services::integrity::{self, Sealer};
use kgpractica_lib::state::AppPaths;
use kgpractica_store::Store;

const T: &str = "2026-12-13T10:00:00Z";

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

fn copy_dir(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_dir(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

struct Env {
    _dir: tempfile::TempDir,
    root: PathBuf,
    source: PathBuf,
    git: Git,
    store: Mutex<Store>,
    paths: AppPaths,
}

impl Env {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_path_buf();
        let source = root.join("upstream");
        copy_dir(
            &Path::new(env!("CARGO_MANIFEST_DIR")).join("../test-fixtures/courses/valid-full"),
            &source,
        );
        setup_git(&source, &["init", "-q"]);
        setup_git(&source, &["add", "."]);
        setup_git(&source, &["commit", "-q", "-m", "course"]);
        setup_git(&source, &["tag", "v1.0.0"]);
        let paths = AppPaths::new(&root.join("app-data"));
        fs::create_dir_all(&paths.staging_dir).unwrap();
        fs::create_dir_all(&paths.courses_dir).unwrap();
        let git = Git::new(&paths.git_isolation_dir, vec![]).unwrap();
        Self {
            _dir: dir,
            root,
            source,
            git,
            store: Mutex::new(Store::open_in_memory(T).unwrap()),
            paths,
        }
    }

    fn url(&self) -> String {
        format!("local:{}", self.source.display())
    }

    fn install(
        &self,
        reference: &str,
    ) -> (
        Result<InstallResult, kgpractica_lib::error::AppError>,
        Vec<InstallStage>,
    ) {
        let stages = RefCell::new(Vec::new());
        let result = courses::install(
            &self.git,
            &self.store,
            &self.paths,
            &self.url(),
            reference,
            &|s| stages.borrow_mut().push(s),
        );
        (result, stages.into_inner())
    }

    fn staging_is_empty(&self) -> bool {
        fs::read_dir(&self.paths.staging_dir)
            .unwrap()
            .next()
            .is_none()
    }
}

#[test]
fn git_is_ready() {
    let env = Env::new();
    assert_eq!(courses::check_git(&env.git).status, GitStatus::Ready);
}

#[test]
fn preview_lists_releases_and_branches() {
    let env = Env::new();
    let preview = courses::preview(&env.git, &env.url()).unwrap();
    assert_eq!(preview.tags, vec!["v1.0.0"]);
    assert_eq!(preview.branches, vec!["main"]);
    assert_eq!(preview.default_branch.as_deref(), Some("main"));
    assert_eq!(preview.visibility, "public");
}

#[test]
fn rejects_non_github_addresses() {
    let env = Env::new();
    let err = courses::preview(&env.git, "https://gitlab.com/a/b").unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidArgument);
}

#[test]
fn installs_validated_course() {
    let env = Env::new();
    let (result, stages) = env.install("v1.0.0");
    let InstallResult::Installed { course } = result.unwrap() else {
        panic!("expected install")
    };
    assert_eq!(
        stages,
        vec![
            InstallStage::Downloading,
            InstallStage::Validating,
            InstallStage::Installing
        ]
    );
    assert_eq!(course.ref_name, "v1.0.0");
    let dir = env
        .paths
        .courses_dir
        .join(&course.content_id)
        .join(&course.content_dir);
    assert!(dir.join("manifest.json").exists());
    assert!(env.staging_is_empty());

    let store = env.store.lock().unwrap();
    let list = courses::list(&store).unwrap();
    assert_eq!(list.courses.len(), 1);
    assert_eq!(list.active.as_deref(), Some(course.content_id.as_str()));
    drop(store);

    let (again, _) = env.install("main");
    assert_eq!(again.unwrap_err().code, ErrorCode::AlreadyInstalled);
    assert!(env.staging_is_empty());
    assert!(dir.exists(), "the installed course is untouched");

    // ADR-0014: a freshly installed course is clean, so honest learners are never flagged.
    let sealer = Sealer::new(&[]);
    let check = |store: &mut Store| {
        integrity::check_local(
            store,
            &sealer,
            &env.git,
            &course.content_id,
            &dir,
            "2026-12-14T10:00:00Z",
        )
        .unwrap()
    };
    let mut store = env.store.lock().unwrap();
    assert_eq!(env.git.changed_paths(&dir).unwrap(), Vec::<String>::new());
    assert!(check(&mut store).is_empty());

    // Edited answer keys and an added file: flagged once, and the course files are put back.
    let manifest = fs::read_to_string(dir.join("manifest.json")).unwrap();
    fs::write(
        dir.join("manifest.json"),
        manifest.replace("\"content_version\"", "\"content_version\" "),
    )
    .unwrap();
    fs::create_dir_all(dir.join("extra")).unwrap();
    fs::write(dir.join("extra/answers.txt"), "cheat sheet").unwrap();
    let flags = check(&mut store);
    assert_eq!(flags.len(), 1);
    assert_eq!(flags[0].kind, "local_content_modified");
    assert_eq!(flags[0].details["head_moved"], serde_json::json!(false));
    assert_eq!(
        fs::read_to_string(dir.join("manifest.json")).unwrap(),
        manifest
    );
    assert!(!dir.join("extra").join("answers.txt").exists());
    assert!(check(&mut store).is_empty(), "restored: not flagged again");

    // A commit made inside the content clone moves HEAD: also caught and undone.
    fs::write(
        dir.join("manifest.json"),
        manifest.replace("\"content_version\"", "\"content_version\" "),
    )
    .unwrap();
    setup_git(&dir, &["commit", "-q", "-am", "local edit"]);
    assert!(env.git.changed_paths(&dir).unwrap().is_empty());
    let flags = check(&mut store);
    assert_eq!(flags.len(), 1);
    assert_eq!(flags[0].details["head_moved"], serde_json::json!(true));
    assert_eq!(
        fs::read_to_string(dir.join("manifest.json")).unwrap(),
        manifest
    );
    assert_eq!(store.integrity_flags(&course.content_id).unwrap().len(), 2);
}

#[test]
fn invalid_content_is_never_installed() {
    let env = Env::new();
    fs::create_dir_all(env.source.join("submissions")).unwrap();
    fs::write(env.source.join("submissions/x.json"), "{}").unwrap();
    setup_git(&env.source, &["add", "."]);
    setup_git(&env.source, &["commit", "-q", "-m", "bad"]);
    let (result, stages) = env.install("main");
    let InstallResult::Invalid { diagnostics } = result.unwrap() else {
        panic!("expected invalid")
    };
    assert!(diagnostics.codes().contains(&"reserved_submissions_folder"));
    assert_eq!(
        stages,
        vec![InstallStage::Downloading, InstallStage::Validating]
    );
    assert!(env.staging_is_empty());
    assert!(
        fs::read_dir(&env.paths.courses_dir)
            .unwrap()
            .next()
            .is_none()
    );
    assert!(
        env.store
            .lock()
            .unwrap()
            .installed_courses()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn missing_release_is_reported_and_cleaned_up() {
    let env = Env::new();
    let (result, _) = env.install("v2.0.0");
    assert_eq!(result.unwrap_err().code, ErrorCode::RefNotFound);
    assert!(env.staging_is_empty());
    let (result, _) = env.install("--upload-pack=x");
    assert_eq!(result.unwrap_err().code, ErrorCode::InvalidArgument);
    let _ = &env.root;
}

#[test]
fn select_requires_installed_course() {
    let env = Env::new();
    let store = env.store.lock().unwrap();
    assert_eq!(
        courses::select(&store, "nope").unwrap_err().code,
        ErrorCode::NotFound
    );
}
