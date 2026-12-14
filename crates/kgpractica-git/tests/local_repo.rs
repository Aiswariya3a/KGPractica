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

mod fork_operations {
    use super::*;
    use kgpractica_git::Identity;
    use kgpractica_git::repo::tracking;

    /// A bare "GitHub fork" with one course commit, plus the app's clone of it.
    fn fork(root: &Path) -> (std::path::PathBuf, std::path::PathBuf, Git) {
        let src = source_repo(root);
        let bare = root.join("fork.git");
        let out = Command::new("git")
            .args(["clone", "--bare", "-q"])
            .arg(&src)
            .arg(&bare)
            .output()
            .unwrap();
        assert!(out.status.success());
        let g = git(root);
        let remote = Remote::parse(&format!("local:{}", bare.display())).unwrap();
        let clone = root.join("clone");
        g.clone_branch(&remote, &RefName::parse("main").unwrap(), &clone)
            .unwrap();
        (bare, clone, g)
    }

    /// Someone else's change to the fork (the GitHub web editor, another computer).
    fn outside_commit(root: &Path, bare: &Path, file: &str, text: &str) {
        let other = root.join(format!("other-{}", file.replace('/', "-")));
        setup_git(
            root,
            &[
                "clone",
                "-q",
                &bare.to_string_lossy(),
                &other.to_string_lossy(),
            ],
        );
        let path = other.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, text).unwrap();
        setup_git(&other, &["add", "-A"]);
        setup_git(&other, &["commit", "-q", "-m", "outside edit"]);
        setup_git(&other, &["push", "-q", "origin", "HEAD:main"]);
    }

    fn submit(g: &Git, clone: &Path, text: &str) -> String {
        let main = RefName::parse("main").unwrap();
        g.fetch(clone, &main, None).unwrap();
        g.checkout_detached(clone, &tracking(&main)).unwrap();
        fs::create_dir_all(clone.join("submissions")).unwrap();
        fs::write(clone.join("submissions/snapshot.json"), text).unwrap();
        g.add_submissions(clone).unwrap();
        let sha = g
            .commit(
                clone,
                "Submit\n\nKGPractica-Snapshot: s1",
                &Identity::github("ada", 42),
            )
            .unwrap();
        g.push(clone, &main, None).unwrap();
        sha
    }

    #[test]
    fn submit_detect_and_never_force() {
        let tmp = tempfile::tempdir().unwrap();
        let (bare, clone, g) = fork(tmp.path());
        let main = RefName::parse("main").unwrap();
        let first = submit(&g, &clone, "{\"n\":1}");
        g.fetch(&clone, &main, None).unwrap();
        let remote = tracking(&main);
        assert_eq!(
            g.resolve(&clone, &remote, None).unwrap().as_deref(),
            Some(first.as_str())
        );
        let tree = g
            .resolve(&clone, &first, Some("submissions"))
            .unwrap()
            .unwrap();
        assert_eq!(
            g.show_snapshot(&clone, &remote).unwrap().as_deref(),
            Some("{\"n\":1}")
        );
        let author = Command::new("git")
            .args(["log", "-1", "--format=%an <%ae>|%B"])
            .current_dir(&clone)
            .output()
            .unwrap();
        let author = String::from_utf8_lossy(&author.stdout).to_string();
        assert!(
            author.starts_with("ada <42+ada@users.noreply.github.com>|Submit"),
            "{author}"
        );
        assert!(author.contains("KGPractica-Snapshot: s1"));

        // Nothing changed: nothing to commit.
        g.checkout_detached(&clone, &remote).unwrap();
        g.add_submissions(&clone).unwrap();
        assert_eq!(
            g.commit(&clone, "again", &Identity::github("ada", 42)),
            Err(GitError::NothingToCommit)
        );

        // A web-UI edit inside submissions/ changes the tree and is listed.
        outside_commit(
            tmp.path(),
            &bare,
            "submissions/snapshot.json",
            "{\"n\":999}",
        );
        g.fetch(&clone, &main, None).unwrap();
        assert!(g.is_ancestor(&clone, &first, &remote).unwrap());
        let now = g
            .resolve(&clone, &remote, Some("submissions"))
            .unwrap()
            .unwrap();
        assert_ne!(now, tree);
        assert_eq!(
            g.commits_touching_submissions(&clone, &first, &remote)
                .unwrap()
                .len(),
            1
        );

        // An edit outside submissions/ ("Sync fork", README) is not listed.
        outside_commit(tmp.path(), &bare, "README.md", "hello");
        g.fetch(&clone, &main, None).unwrap();
        assert_eq!(
            g.commits_touching_submissions(&clone, &first, &remote)
                .unwrap()
                .len(),
            1
        );

        // A stale push is rejected, never forced.
        let stale = tmp.path().join("stale");
        let remote_url = Remote::parse(&format!("local:{}", bare.display())).unwrap();
        g.clone_branch(&remote_url, &main, &stale).unwrap();
        outside_commit(tmp.path(), &bare, "submissions/x.txt", "moved");
        fs::write(stale.join("submissions/snapshot.json"), "{\"n\":2}").unwrap();
        g.add_submissions(&stale).unwrap();
        g.commit(&stale, "stale", &Identity::github("ada", 42))
            .unwrap();
        assert_eq!(g.push(&stale, &main, None), Err(GitError::Rejected));

        // A force-push elsewhere rewrites history: the recorded commit is gone from it.
        let rewriter = tmp.path().join("rewriter");
        setup_git(
            tmp.path(),
            &[
                "clone",
                "-q",
                &bare.to_string_lossy(),
                &rewriter.to_string_lossy(),
            ],
        );
        setup_git(&rewriter, &["reset", "-q", "--hard", "HEAD~4"]);
        setup_git(&rewriter, &["push", "-q", "--force", "origin", "HEAD:main"]);
        g.fetch(&clone, &main, None).unwrap();
        assert!(!g.is_ancestor(&clone, &first, &remote).unwrap());
        assert!(
            g.resolve(&clone, &remote, Some("submissions"))
                .unwrap()
                .is_none()
        );
    }
}
