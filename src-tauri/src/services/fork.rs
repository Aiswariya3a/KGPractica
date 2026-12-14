//! Linking a course to the learner's fork and cloning it (ADR-0011). The fork clone receives
//! only `submissions/` commits; course files in it are never read.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use ts_rs::TS;

use kgpractica_git::{Git, RefName, Remote};
use kgpractica_store::Store;
use kgpractica_store::forks::ForkRecord;

use crate::clock;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::github::{self, Account, GitHubHttp};

/// The fork clone of a course: `<courses>/<content_id>/fork`.
pub fn fork_dir(courses_dir: &Path, content_id: &str) -> PathBuf {
    courses_dir.join(content_id).join("fork")
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "stage", rename_all = "snake_case")]
#[ts(export)]
pub enum LinkProgress {
    FindingFork,
    /// GitHub is still creating the fork.
    #[serde(rename = "waiting_for_github")]
    WaitingForGitHub {
        attempt: u32,
    },
    Cloning,
    Done,
}

pub struct LinkRequest<'a> {
    pub content_id: &'a str,
    pub token: &'a str,
    pub account: &'a Account,
    /// The fork's name on GitHub (ADR-0021): `profile::fork_repo_name`.
    pub repo_name: &'a str,
    /// Tests clone a local repository instead of github.com.
    pub clone_from: Option<Remote>,
}

/// Finds or creates the fork, clones it if this computer has no clone yet, and records it.
pub fn link_fork(
    http: &dyn GitHubHttp,
    store: &Store,
    git: &Git,
    dirs: (&Path, &Path),
    request: LinkRequest<'_>,
    progress: &mut dyn FnMut(LinkProgress),
) -> AppResult<ForkRecord> {
    let (courses_dir, staging_dir) = dirs;
    let course = store
        .installed_course(request.content_id)?
        .ok_or_else(|| AppError::new(ErrorCode::NotFound, "this course is not installed"))?;
    let upstream = Remote::parse(&course.source_url).map_err(|_| {
        AppError::new(
            ErrorCode::InvalidArgument,
            "this course was not installed from GitHub, so it can't be forked",
        )
    })?;
    let (owner, repo) = upstream.owner_and_repo();
    progress(LinkProgress::FindingFork);
    let fork = github::ensure_fork(
        http,
        request.token,
        &request.account.login,
        (&owner, &repo),
        request.repo_name,
        &mut |attempt| {
            progress(LinkProgress::WaitingForGitHub { attempt });
            std::thread::sleep(std::time::Duration::from_secs(2));
        },
    )?;

    let dest = fork_dir(courses_dir, request.content_id);
    // An existing clone may hold submission commits not yet pushed: never replace it.
    if !dest.exists() {
        progress(LinkProgress::Cloning);
        let remote = match request.clone_from {
            Some(remote) => remote,
            None => Remote::parse(&fork.html_url)
                .map_err(|_| AppError::new(ErrorCode::Internal, "the fork address is not valid"))?,
        };
        let branch = RefName::parse(&fork.default_branch).map_err(|_| {
            AppError::new(
                ErrorCode::InvalidArgument,
                "the fork's default branch name is not valid",
            )
        })?;
        let staging = staging_dir.join(format!("fork-{}", uuid::Uuid::new_v4().simple()));
        let io = |_| {
            AppError::new(
                ErrorCode::Internal,
                "the fork could not be saved on this computer",
            )
        };
        let cloned = git.clone_branch(&remote, &branch, &staging);
        if let Err(e) = cloned {
            if staging.exists() {
                let _ = crate::fsutil::remove_tree(&staging);
            }
            return Err(e.into());
        }
        fs::create_dir_all(dest.parent().unwrap_or(courses_dir)).map_err(io)?;
        fs::rename(&staging, &dest).map_err(io)?;
    }

    let record = ForkRecord {
        owner: fork.owner,
        repo: fork.repo,
        html_url: fork.html_url,
        default_branch: fork.default_branch,
        linked_at: clock::now_rfc3339(),
    };
    store.set_fork(request.content_id, &record)?;
    progress(LinkProgress::Done);
    Ok(record)
}
