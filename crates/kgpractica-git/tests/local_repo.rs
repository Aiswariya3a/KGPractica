//! Runs the real Git CLI against a local source repository (test-remotes feature).

use std::fs;
use std::path::Path;
use std::process::Command;

use kgpractica_git::{Git, GitError, RefName, Remote};

/// Plain git for test setup only (not the runner under test).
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
        .args([
            "-c",
            "init.defaultBranch=main",
            "-c",
            "core.hooksPath=/nonexistent",
        ])
        .args(args)
        .current_dir(dir)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .expect("git runs");
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

fn source_repo(root: &Path) -> std::path::PathBuf {
    let src = root.join("source");
    fs::create_dir_all(&src).unwrap();
    setup_git(&src, &["init", "-q"]);
    fs::write(src.join("manifest.json"), "{}").unwrap();
    setup_git(&src, &["add", "."]);
    setup_git(&src, &["commit", "-q", "-m", "first"]);
    setup_git(&src, &["tag", "-a", "v1.0.0", "-m", "release"]);
    fs::write(src.join("lesson.md"), "# Hi\n").unwrap();
    setup_git(&src, &["add", "."]);
    setup_git(&src, &["commit", "-q", "-m", "second"]);
    setup_git(&src, &["branch", "dev"]);
    src
}

fn git(root: &Path) -> Git {
    Git::new(
        &root.join("isolation"),
        vec![(root.to_path_buf(), "<root>".into())],
    )
    .unwrap()
}

fn local(path: &Path) -> Remote {
    Remote::parse(&format!("local:{}", path.display())).unwrap()
}

#[test]
fn version_is_supported() {
    let dir = tempfile::tempdir().unwrap();
    let version = git(dir.path()).version().unwrap();
    assert!(
        version.is_supported(),
        "CI must run Git >= 2.34, found {version}"
    );
}

#[test]
fn lists_refs_and_clones_a_tag() {
    let dir = tempfile::tempdir().unwrap();
    let src = source_repo(dir.path());
    let git = git(dir.path());
    let refs = git.ls_remote(&local(&src)).unwrap();
    assert_eq!(refs.default_branch.as_deref(), Some("main"));
    assert_eq!(refs.branches, vec!["dev", "main"]);
    assert_eq!(refs.tags, vec!["v1.0.0"]);

    let dest = dir.path().join("content-a");
    git.clone_shallow(&local(&src), &RefName::parse("v1.0.0").unwrap(), &dest)
        .unwrap();
    assert!(dest.join("manifest.json").exists());
    assert!(!dest.join("lesson.md").exists(), "tag predates the lesson");
    let head = git.head_commit(&dest).unwrap();
    assert_eq!(head.len(), 40);
    assert!(git.changed_paths(&dest).unwrap().is_empty());

    fs::write(dest.join("manifest.json"), "{\"edited\": true}").unwrap();
    fs::write(dest.join("new.txt"), "x").unwrap();
    let mut changed = git.changed_paths(&dest).unwrap();
    changed.sort();
    assert_eq!(changed, vec!["manifest.json", "new.txt"]);

    // The destination must not exist: never clone over existing data.
    assert!(matches!(
        git.clone_shallow(&local(&src), &RefName::parse("main").unwrap(), &dest),
        Err(GitError::Io(_))
    ));
}

#[test]
fn missing_ref_and_repository_are_reported() {
    let dir = tempfile::tempdir().unwrap();
    let src = source_repo(dir.path());
    let git = git(dir.path());
    let err = git
        .clone_shallow(
            &local(&src),
            &RefName::parse("v9.9.9").unwrap(),
            &dir.path().join("x"),
        )
        .unwrap_err();
    assert_eq!(err, GitError::RefNotFound("v9.9.9".into()));
    let err = git.ls_remote(&local(&dir.path().join("nope"))).unwrap_err();
    assert!(
        matches!(err, GitError::RepositoryNotFound | GitError::Failed { .. }),
        "{err:?}"
    );
    if let GitError::Failed { message, .. } = err {
        assert!(
            !message.contains(&dir.path().display().to_string()),
            "path leaked: {message}"
        );
    }
}

#[test]
fn repository_config_cannot_run_commands() {
    let dir = tempfile::tempdir().unwrap();
    let src = source_repo(dir.path());
    let git = git(dir.path());
    let dest = dir.path().join("content");
    git.clone_shallow(&local(&src), &RefName::parse("main").unwrap(), &dest)
        .unwrap();
    // A locally edited repository config tries to run a program on `status`.
    let marker = dir.path().join("pwned");
    let script = format!(
        "echo x > '{}'",
        marker.display().to_string().replace('\\', "/")
    );
    setup_git(&dest, &["config", "core.fsmonitor", &script]);
    git.changed_paths(&dest).unwrap();
    assert!(
        !marker.exists(),
        "core.fsmonitor from the repository config was executed"
    );
}

#[test]
fn clone_branch_keeps_full_history() {
    let tmp = tempfile::tempdir().unwrap();
    let src = source_repo(tmp.path());
    let g = git(tmp.path());
    let remote = Remote::parse(&format!("local:{}", src.display())).unwrap();
    let dest = tmp.path().join("fork");
    g.clone_branch(&remote, &RefName::parse("main").unwrap(), &dest)
        .unwrap();
    assert!(dest.join("lesson.md").is_file());
    // Both commits are present (not shallow).
    let out = Command::new("git")
        .args(["rev-list", "--count", "HEAD"])
        .current_dir(&dest)
        .output()
        .unwrap();
    assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "2");
    assert!(matches!(
        g.clone_branch(&remote, &RefName::parse("main").unwrap(), &dest),
        Err(GitError::Io(_))
    ));
}
