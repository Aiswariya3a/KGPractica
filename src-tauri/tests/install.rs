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

mod updates {
    use super::*;
    use kgpractica_lib::services::content_update::PendingUpdates;
    use kgpractica_lib::services::content_update::{self, PrepareResult, UpdateEnv};
    use kgpractica_lib::services::lessons::ModelCache;
    use serde_json::{Value, json};

    fn edit_json(path: &Path, f: impl FnOnce(&mut Value)) {
        let mut v: Value = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
        f(&mut v);
        fs::write(path, serde_json::to_string_pretty(&v).unwrap()).unwrap();
    }

    fn release(env: &Env, tag: &str) {
        setup_git(&env.source, &["add", "-A"]);
        setup_git(&env.source, &["commit", "-q", "-m", tag]);
        setup_git(&env.source, &["tag", tag]);
    }

    /// v1.1.0: a changed lesson, a changed activity, a removed one and a new one.
    fn publish_v1_1(env: &Env) {
        let m1 = env.source.join("modules/m1-basics");
        let lesson = fs::read_to_string(m1.join("lesson.md")).unwrap();
        fs::write(
            m1.join("lesson.md"),
            format!("{lesson}\nOne more paragraph.\n"),
        )
        .unwrap();
        edit_json(&m1.join("activities.json"), |acts| {
            let list = acts.as_array_mut().unwrap();
            list.retain(|a| a["id"] != "ord-1");
            let mc = list.iter_mut().find(|a| a["id"] == "mc-1").unwrap();
            mc["prompt"] = json!("A clearer question?");
            let mut extra = mc.clone();
            extra["id"] = json!("mc-2");
            list.push(extra);
        });
        // The levels follow the activities (ADR-0025).
        edit_json(&m1.join("module.json"), |m| {
            let levels = m["levels"].as_array_mut().unwrap();
            for level in levels.iter_mut().filter(|l| l["activity"] == "ord-1") {
                level["activity"] = json!("mc-2");
            }
        });
        edit_json(&env.source.join("manifest.json"), |m| {
            m["content_version"] = json!("1.1.0")
        });
        release(env, "v1.1.0");
    }

    struct Updater<'a> {
        env: &'a Env,
        pending: PendingUpdates,
        models: ModelCache,
    }

    impl<'a> Updater<'a> {
        fn new(env: &'a Env) -> Self {
            Self {
                env,
                pending: PendingUpdates::default(),
                models: ModelCache::default(),
            }
        }
        fn ctx(&self) -> UpdateEnv<'_> {
            UpdateEnv {
                git: &self.env.git,
                store: &self.env.store,
                paths: &self.env.paths,
                pending: &self.pending,
                models: &self.models,
            }
        }
        fn prepare(&self, tag: &str) -> PrepareResult {
            content_update::prepare(&self.ctx(), "sample-course", tag, &|_| ()).unwrap()
        }
    }

    fn installed_v1(env: &Env) -> InstalledCourse {
        let (result, _) = env.install("v1.0.0");
        let InstallResult::Installed { course } = result.unwrap() else {
            panic!()
        };
        course
    }

    use kgpractica_store::courses::InstalledCourse;

    #[test]
    fn review_apply_and_roll_back_without_touching_progress() {
        let env = Env::new();
        let v1 = installed_v1(&env);
        {
            let mut store = env.store.lock().unwrap();
            store
                .append_log_event("sample-course", "attempt", T, json!({"activity": "ord-1"}))
                .unwrap();
            store
                .save_draft("sample-course", "m1-basics", "code-py", "print('mine')", T)
                .unwrap();
        }
        let up = Updater::new(&env);
        let check = content_update::check(&env.git, &env.store, "sample-course").unwrap();
        assert!(
            check.follows_release && check.newer_releases.is_empty() && check.previous.is_none()
        );
        assert!(matches!(up.prepare("v1.0.0"), PrepareResult::UpToDate));
        assert!(env.staging_is_empty());

        publish_v1_1(&env);
        let check = content_update::check(&env.git, &env.store, "sample-course").unwrap();
        assert_eq!(check.newer_releases, ["v1.1.0"]);

        let PrepareResult::Ready { from, to, diff } = up.prepare("v1.1.0") else {
            panic!()
        };
        assert_eq!(
            (from.content_version.as_str(), to.content_version.as_str()),
            ("1.0.0", "1.1.0")
        );
        assert_eq!(diff.lessons_changed.len(), 1);
        let ids = |list: &[content_update::ActivityChange]| {
            list.iter()
                .map(|c| c.activity_id.clone())
                .collect::<Vec<_>>()
        };
        assert_eq!(ids(&diff.activities_retired), ["ord-1"]);
        assert_eq!(ids(&diff.activities_changed), ["mc-1"]);
        assert_eq!(ids(&diff.activities_added), ["mc-2"]);
        assert!(diff.modules_added.is_empty() && diff.features_added.is_empty());
        // Nothing changed yet; cancelling discards the download.
        assert_eq!(
            env.store
                .lock()
                .unwrap()
                .installed_course("sample-course")
                .unwrap()
                .unwrap(),
            v1
        );
        up.pending.cancel("sample-course");
        assert!(env.staging_is_empty());
        assert!(
            content_update::apply(&up.ctx(), "sample-course").is_err(),
            "nothing downloaded"
        );

        up.prepare("v1.1.0");
        let v2 = content_update::apply(&up.ctx(), "sample-course").unwrap();
        assert_eq!(
            (v2.content_version.as_str(), v2.ref_name.as_str()),
            ("1.1.0", "v1.1.0")
        );
        let course_dir = env.paths.courses_dir.join("sample-course");
        assert!(
            course_dir
                .join(&v2.content_dir)
                .join("manifest.json")
                .is_file()
        );
        assert!(
            course_dir.join(&v1.content_dir).is_dir(),
            "previous version kept for rollback"
        );
        {
            let mut store = env.store.lock().unwrap();
            assert!(
                store
                    .retired_activities("sample-course")
                    .unwrap()
                    .iter()
                    .any(|(_, a, _)| a == "ord-1")
            );
            assert_eq!(
                store.attempt_log("sample-course").unwrap().len(),
                1,
                "progress untouched"
            );
            assert_eq!(
                store
                    .draft("sample-course", "m1-basics", "code-py")
                    .unwrap()
                    .as_deref(),
                Some("print('mine')")
            );
            // The new content is the pristine clone the integrity check expects.
            let dir = course_dir.join(&v2.content_dir);
            assert!(
                integrity::check_local(
                    &mut store,
                    &Sealer::new(&[]),
                    &env.git,
                    "sample-course",
                    &dir,
                    T
                )
                .unwrap()
                .is_empty()
            );
        }
        let model = up
            .models
            .get(&env.store, &env.paths, "sample-course")
            .unwrap();
        assert_eq!(model.manifest.content_version, "1.1.0");

        let back = content_update::rollback(&up.ctx(), "sample-course").unwrap();
        assert_eq!(back.commit_sha, v1.commit_sha);
        assert_eq!(
            up.models
                .get(&env.store, &env.paths, "sample-course")
                .unwrap()
                .manifest
                .content_version,
            "1.0.0"
        );
        {
            let store = env.store.lock().unwrap();
            assert!(
                !store
                    .retired_activities("sample-course")
                    .unwrap()
                    .iter()
                    .any(|(_, a, _)| a == "ord-1")
            );
            assert_eq!(
                store
                    .previous_version("sample-course")
                    .unwrap()
                    .unwrap()
                    .commit_sha,
                v2.commit_sha
            );
            assert_eq!(store.attempt_log("sample-course").unwrap().len(), 1);
        }
        // Updating again to a version still on disk works.
        up.prepare("v1.1.0");
        assert_eq!(
            content_update::apply(&up.ctx(), "sample-course")
                .unwrap()
                .commit_sha,
            v2.commit_sha
        );
        assert!(env.staging_is_empty());
    }

    #[test]
    fn content_this_app_cannot_use_is_refused_with_the_reason() {
        let env = Env::new();
        let v1 = installed_v1(&env);
        edit_json(
            &env.source.join("modules/m1-basics/activities.json"),
            |acts| {
                let fb = acts
                    .as_array_mut()
                    .unwrap()
                    .iter_mut()
                    .find(|a| a["id"] == "fb-1")
                    .unwrap();
                fb["version"] = json!(2);
            },
        );
        release(&env, "v2.0.0");
        let up = Updater::new(&env);
        let PrepareResult::Invalid { diagnostics } = up.prepare("v2.0.0") else {
            panic!()
        };
        assert!(diagnostics.has_errors());
        assert!(env.staging_is_empty());
        assert_eq!(
            env.store
                .lock()
                .unwrap()
                .installed_course("sample-course")
                .unwrap()
                .unwrap(),
            v1
        );
    }

    #[test]
    fn an_update_containing_submissions_is_refused() {
        let env = Env::new();
        installed_v1(&env);
        fs::create_dir_all(env.source.join("submissions")).unwrap();
        fs::write(env.source.join("submissions/snapshot.json"), "{}").unwrap();
        release(&env, "v1.2.0");
        let up = Updater::new(&env);
        let PrepareResult::Invalid { diagnostics } = up.prepare("v1.2.0") else {
            panic!()
        };
        assert!(
            diagnostics
                .diagnostics
                .iter()
                .any(|d| d.to_string().contains("submissions"))
        );
    }

    #[test]
    fn an_open_assessment_blocks_changing_content() {
        let env = Env::new();
        installed_v1(&env);
        publish_v1_1(&env);
        env.store
            .lock()
            .unwrap()
            .start_assessment(&kgpractica_store::progress::NewAssessment {
                content_id: "sample-course",
                module_id: "m1-basics",
                assessment_id: "m1-check",
                started_at: T,
                time_limit_seconds: None,
                multiplier_percent: None,
                shuffle_seed: 1,
            })
            .unwrap();
        let up = Updater::new(&env);
        up.prepare("v1.1.0");
        let err = content_update::apply(&up.ctx(), "sample-course").unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidArgument);
        assert!(err.message.contains("assessment is still open"));
    }

    #[test]
    fn a_branch_install_reports_a_moved_branch() {
        let env = Env::new();
        let (result, _) = env.install("main");
        assert!(matches!(result.unwrap(), InstallResult::Installed { .. }));
        let check = content_update::check(&env.git, &env.store, "sample-course").unwrap();
        assert!(!check.follows_release && !check.branch_moved);
        fs::write(env.source.join("README.md"), "changed").unwrap();
        setup_git(&env.source, &["commit", "-q", "-am", "edit"]);
        assert!(
            content_update::check(&env.git, &env.store, "sample-course")
                .unwrap()
                .branch_moved
        );
    }
}

#[test]
fn diagnostics_report_holds_facts_not_private_data() {
    use kgpractica_lib::services::diagnostics::{self, DiagnosticsEnv};
    let env = Env::new();
    let (result, _) = env.install("v1.0.0");
    assert!(matches!(result.unwrap(), InstallResult::Installed { .. }));
    env.store
        .lock()
        .unwrap()
        .set_setting("github_login", "private-login")
        .unwrap();
    let report = diagnostics::collect(DiagnosticsEnv {
        git: &env.git,
        store: Ok(&env.store),
        paths: &env.paths,
        github_configured: false,
        github_connected: false,
    });
    assert!(report.database.available && report.database.schema_version >= 4);
    let course = &report.courses[0];
    assert_eq!(course.content_id, "sample-course");
    assert_eq!((course.validation_errors, course.commit.len()), (0, 12));
    assert!(course.attempt_log_intact && !course.fork_linked);
    assert!(!report.supported_features.is_empty());

    let text = diagnostics::export_text(&report);
    let root = env.root.display().to_string();
    assert!(
        !text.contains(&root) && !text.contains(&root.replace('\\', "/")),
        "no local paths"
    );
    assert!(!text.contains("private-login"));
    let parsed: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(parsed["courses"][0]["content_id"], "sample-course");

    // A missing database is reported, not an error.
    let missing = diagnostics::collect(DiagnosticsEnv {
        git: &env.git,
        store: Err(kgpractica_lib::error::AppError::new(
            ErrorCode::StorageUnavailable,
            "database is newer",
        )),
        paths: &env.paths,
        github_configured: false,
        github_connected: false,
    });
    assert!(!missing.database.available && missing.courses.is_empty());
}
