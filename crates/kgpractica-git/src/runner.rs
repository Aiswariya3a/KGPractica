//! Spawns Git with an isolated environment. Only the typed operations on [`Git`] exist; there
//! is no way to pass a free-form subcommand or argument list.

use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};
use std::{fs, thread};

use serde::Serialize;
use ts_rs::TS;

use crate::redact::redact;
use crate::refs::RefName;
use crate::remote::Remote;
use crate::version::GitVersion;

/// The ADR-0006 subcommand allowlist (amended: `ls-remote`, read-only, for course preview).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Subcommand {
    Version,
    LsRemote,
    Clone,
    RevParse,
    Status,
    // The learner's fork (ADR-0009, ADR-0011): only `submissions/` is ever written.
    Fetch,
    Checkout,
    Add,
    Commit,
    Push,
    MergeBase,
    Log,
    Show,
}

impl Subcommand {
    fn name(self) -> &'static str {
        match self {
            Self::Version => "version",
            Self::LsRemote => "ls-remote",
            Self::Clone => "clone",
            Self::RevParse => "rev-parse",
            Self::Status => "status",
            Self::Fetch => "fetch",
            Self::Checkout => "checkout",
            Self::Add => "add",
            Self::Commit => "commit",
            Self::Push => "push",
            Self::MergeBase => "merge-base",
            Self::Log => "log",
            Self::Show => "show",
        }
    }
}

pub const QUICK_TIMEOUT: Duration = Duration::from_secs(30);
pub const NETWORK_TIMEOUT: Duration = Duration::from_secs(120);
pub const CLONE_TIMEOUT: Duration = Duration::from_secs(600);
/// Output kept per stream; the rest is discarded.
pub const OUTPUT_LIMIT: usize = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum GitError {
    #[error("Git is not installed or could not be started")]
    NotInstalled,
    #[error("Git {operation} took too long and was stopped")]
    Timeout { operation: &'static str },
    #[error("the repository was not found, or it is private")]
    RepositoryNotFound,
    #[error("the branch or tag `{0}` does not exist in the repository")]
    RefNotFound(String),
    #[error("GitHub could not be reached; check your internet connection and try again")]
    Network,
    #[error("Git {operation} failed: {message}")]
    Failed {
        operation: &'static str,
        message: String,
    },
    #[error("file system error: {0}")]
    Io(String),
    /// The remote has commits this push does not include (someone else pushed first).
    #[error("GitHub refused the push because the repository changed; trying again usually helps")]
    Rejected,
    #[error("there is nothing new to commit")]
    NothingToCommit,
}

pub(crate) struct Output {
    pub(crate) stdout: String,
    pub(crate) stderr: String,
}

/// Branches and tags advertised by a remote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct RemoteRefs {
    pub default_branch: Option<String>,
    pub branches: Vec<String>,
    /// Newest version first.
    pub tags: Vec<String>,
    /// Commit of each `refs/heads/<b>` and `refs/tags/<t>` (annotated tags peeled). Used by
    /// content updates; not sent to the UI.
    #[serde(skip)]
    #[ts(skip)]
    pub commits: std::collections::BTreeMap<String, String>,
}

pub struct Git {
    program: PathBuf,
    hooks_dir: PathBuf,
    global_config: PathBuf,
    redactions: Vec<(PathBuf, String)>,
}

impl Git {
    /// `isolation_dir` is an app-owned directory holding an empty hooks directory and an empty
    /// global config file. `redactions` are paths replaced by labels in error messages.
    pub fn new(isolation_dir: &Path, redactions: Vec<(PathBuf, String)>) -> Result<Self, GitError> {
        let hooks_dir = isolation_dir.join("hooks");
        let global_config = isolation_dir.join("gitconfig");
        let io = |e: std::io::Error| GitError::Io(e.kind().to_string());
        fs::create_dir_all(&hooks_dir).map_err(io)?;
        fs::write(&global_config, b"").map_err(io)?;
        Ok(Self {
            program: PathBuf::from("git"),
            hooks_dir,
            global_config,
            redactions,
        })
    }

    fn redact(&self, text: &str) -> String {
        let paths: Vec<(&Path, &str)> = self
            .redactions
            .iter()
            .map(|(p, l)| (p.as_path(), l.as_str()))
            .collect();
        let mut out = redact(text, &paths);
        if out.chars().count() > 600 {
            out = out.chars().take(600).collect::<String>() + "…";
        }
        out
    }

    pub(crate) fn command(
        &self,
        sub: Subcommand,
        cwd: Option<&Path>,
        allow_local: bool,
    ) -> Command {
        self.command_with(sub, cwd, allow_local, Vec::new())
    }

    /// Like `command`, with extra configuration passed through the environment, never through
    /// arguments (so secrets such as an auth header never appear in a process listing).
    pub(crate) fn command_with(
        &self,
        sub: Subcommand,
        cwd: Option<&Path>,
        allow_local: bool,
        extra: Vec<(&'static str, OsString)>,
    ) -> Command {
        let mut cmd = Command::new(&self.program);
        for (key, _) in std::env::vars_os() {
            let k = key.to_string_lossy().to_ascii_uppercase();
            if k.starts_with("GIT_") || k == "SSH_ASKPASS" || k == "GCM_INTERACTIVE" {
                cmd.env_remove(&key);
            }
        }
        cmd.env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", &self.global_config)
            .env("LC_ALL", "C")
            .env("LANG", "C");
        let mut config: Vec<(&str, OsString)> = vec![
            ("core.hooksPath", self.hooks_dir.clone().into_os_string()),
            ("core.fsmonitor", "false".into()),
            ("core.symlinks", "false".into()),
            ("core.longpaths", "true".into()),
            ("core.askPass", "".into()),
            ("credential.helper", "".into()),
            ("protocol.allow", "never".into()),
            ("protocol.https.allow", "always".into()),
            ("commit.gpgsign", "false".into()),
            ("tag.gpgsign", "false".into()),
            ("submodule.recurse", "false".into()),
            ("advice.detachedHead", "false".into()),
            ("init.defaultBranch", "main".into()),
            ("gc.auto", "0".into()),
        ];
        if allow_local {
            config.push(("protocol.file.allow", "always".into()));
        }
        config.extend(extra);
        cmd.env("GIT_CONFIG_COUNT", config.len().to_string());
        for (i, (key, value)) in config.into_iter().enumerate() {
            cmd.env(format!("GIT_CONFIG_KEY_{i}"), key)
                .env(format!("GIT_CONFIG_VALUE_{i}"), value);
        }
        cmd.arg(sub.name())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(dir) = cwd {
            cmd.current_dir(dir);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        cmd
    }

    pub(crate) fn run(
        &self,
        sub: Subcommand,
        cmd: Command,
        timeout: Duration,
    ) -> Result<Output, GitError> {
        let (code, output) = self.run_code(sub, cmd, timeout)?;
        if code == 0 {
            Ok(output)
        } else {
            Err(self.classify(sub, &format!("{}\n{}", output.stdout, output.stderr)))
        }
    }

    /// Runs and returns the exit code, for commands whose non-zero codes carry meaning
    /// (`merge-base --is-ancestor`, `rev-parse --verify --quiet`).
    pub(crate) fn run_code(
        &self,
        sub: Subcommand,
        mut cmd: Command,
        timeout: Duration,
    ) -> Result<(i32, Output), GitError> {
        let mut child = cmd.spawn().map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => GitError::NotInstalled,
            other => GitError::Io(other.to_string()),
        })?;
        let stdout = read_capped(child.stdout.take());
        let stderr = read_capped(child.stderr.take());
        let status = wait_with_timeout(&mut child, timeout);
        let stdout = stdout.join().unwrap_or_default();
        let stderr = stderr.join().unwrap_or_default();
        let status = status.ok_or(GitError::Timeout {
            operation: sub.name(),
        })?;
        Ok((status.code().unwrap_or(-1), Output { stdout, stderr }))
    }

    fn classify(&self, sub: Subcommand, stderr: &str) -> GitError {
        let lower = stderr.to_ascii_lowercase();
        if sub == Subcommand::Push
            && (lower.contains("[rejected]")
                || lower.contains("non-fast-forward")
                || lower.contains("fetch first"))
        {
            return GitError::Rejected;
        }
        if sub == Subcommand::Commit && lower.contains("nothing to commit") {
            return GitError::NothingToCommit;
        }
        if lower.contains("repository not found")
            || lower.contains("could not read username")
            || lower.contains("authentication failed")
            || lower.contains("does not appear to be a git repository")
            || lower.contains("terminal prompts disabled")
        {
            return GitError::RepositoryNotFound;
        }
        if lower.contains("could not resolve host")
            || lower.contains("failed to connect")
            || lower.contains("connection timed out")
            || lower.contains("could not connect")
            || lower.contains("network is unreachable")
            || lower.contains("ssl")
        {
            return GitError::Network;
        }
        if sub == Subcommand::Clone
            && let Some(start) = lower.find("remote branch ")
            && lower[start..].contains("not found")
        {
            let name = stderr[start + 14..]
                .split_whitespace()
                .next()
                .unwrap_or_default();
            return GitError::RefNotFound(name.to_owned());
        }
        GitError::Failed {
            operation: sub.name(),
            message: self.redact(stderr.trim()),
        }
    }

    /// The installed Git version.
    pub fn version(&self) -> Result<GitVersion, GitError> {
        let out = self.run(
            Subcommand::Version,
            self.command(Subcommand::Version, None, false),
            QUICK_TIMEOUT,
        )?;
        GitVersion::parse(&out.stdout).ok_or_else(|| GitError::Failed {
            operation: "version",
            message: "unrecognized version output".into(),
        })
    }

    /// Lists the remote's default branch, branches, and tags without cloning.
    pub fn ls_remote(&self, remote: &Remote) -> Result<RemoteRefs, GitError> {
        let mut cmd = self.command(Subcommand::LsRemote, None, remote.is_local());
        cmd.arg("--symref").arg(remote.url());
        let out = self.run(Subcommand::LsRemote, cmd, NETWORK_TIMEOUT)?;
        Ok(parse_ls_remote(&out.stdout))
    }

    /// Fresh shallow clone of one branch or tag into `dest`, which must not exist (ADR-0011).
    pub fn clone_shallow(
        &self,
        remote: &Remote,
        reference: &RefName,
        dest: &Path,
    ) -> Result<(), GitError> {
        if dest.exists() {
            return Err(GitError::Io("the destination already exists".into()));
        }
        let mut cmd = self.command(Subcommand::Clone, None, remote.is_local());
        cmd.args([
            "--depth",
            "1",
            "--single-branch",
            "--no-tags",
            "--no-recurse-submodules",
            "--branch",
        ])
        .arg(reference.as_str())
        .arg("--")
        .arg(remote.url())
        .arg(dest);
        self.run(Subcommand::Clone, cmd, CLONE_TIMEOUT).map(|_| ())
    }

    /// Full clone of one branch (the learner's fork, ADR-0011) into `dest`, which must not exist.
    /// History is kept so submissions can be checked against earlier commits (ADR-0009).
    pub fn clone_branch(
        &self,
        remote: &Remote,
        branch: &RefName,
        dest: &Path,
    ) -> Result<(), GitError> {
        if dest.exists() {
            return Err(GitError::Io("the destination already exists".into()));
        }
        let mut cmd = self.command(Subcommand::Clone, None, remote.is_local());
        cmd.args([
            "--single-branch",
            "--no-tags",
            "--no-recurse-submodules",
            "--branch",
        ])
        .arg(branch.as_str())
        .arg("--")
        .arg(remote.url())
        .arg(dest);
        self.run(Subcommand::Clone, cmd, CLONE_TIMEOUT).map(|_| ())
    }

    /// Full commit ID of `HEAD` in `repo`.
    pub fn head_commit(&self, repo: &Path) -> Result<String, GitError> {
        let mut cmd = self.command(Subcommand::RevParse, Some(repo), false);
        cmd.args(["--verify", "HEAD"]);
        let out = self.run(Subcommand::RevParse, cmd, QUICK_TIMEOUT)?;
        let sha = out.stdout.trim().to_owned();
        if (sha.len() == 40 || sha.len() == 64) && sha.bytes().all(|b| b.is_ascii_hexdigit()) {
            Ok(sha)
        } else {
            Err(GitError::Failed {
                operation: "rev-parse",
                message: "unexpected output".into(),
            })
        }
    }

    /// Paths changed in a working tree (`status --porcelain`), for detecting edits to the
    /// pristine content clone (ADR-0012/0014).
    pub fn changed_paths(&self, repo: &Path) -> Result<Vec<String>, GitError> {
        let mut cmd = self.command(Subcommand::Status, Some(repo), false);
        cmd.args(["--porcelain=v1", "--untracked-files=all", "-z"]);
        let out = self.run(Subcommand::Status, cmd, QUICK_TIMEOUT)?;
        Ok(out
            .stdout
            .split('\0')
            .filter(|e| e.len() > 3)
            .map(|e| e[3..].to_owned())
            .collect())
    }
}

fn read_capped<R: Read + Send + 'static>(stream: Option<R>) -> thread::JoinHandle<String> {
    thread::spawn(move || {
        let Some(mut stream) = stream else {
            return String::new();
        };
        let mut kept = Vec::new();
        let mut buf = [0u8; 8192];
        loop {
            match stream.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let room = OUTPUT_LIMIT.saturating_sub(kept.len());
                    kept.extend_from_slice(&buf[..n.min(room)]);
                }
            }
        }
        String::from_utf8_lossy(&kept).into_owned()
    })
}

fn wait_with_timeout(child: &mut Child, timeout: Duration) -> Option<std::process::ExitStatus> {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Some(status),
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

/// Orders release tags by their version numbers (`v1.10.0` after `v1.9.0`).
pub fn compare_tags(a: &str, b: &str) -> std::cmp::Ordering {
    version_key(a).cmp(&version_key(b)).then_with(|| a.cmp(b))
}

fn version_key(tag: &str) -> Vec<u64> {
    tag.trim_start_matches(['v', 'V'])
        .split(|c: char| !c.is_ascii_digit())
        .filter(|p| !p.is_empty())
        .map(|p| p.parse().unwrap_or(0))
        .collect()
}

pub(crate) fn parse_ls_remote(stdout: &str) -> RemoteRefs {
    let mut refs = RemoteRefs {
        default_branch: None,
        branches: Vec::new(),
        tags: Vec::new(),
        commits: Default::default(),
    };
    for line in stdout.lines() {
        if let Some(rest) = line.strip_prefix("ref: refs/heads/") {
            if let Some((branch, "HEAD")) = rest.split_once('\t') {
                refs.default_branch = RefName::parse(branch).ok().map(|r| r.as_str().to_owned());
            }
            continue;
        }
        let Some((sha, name)) = line.split_once('\t') else {
            continue;
        };
        let is_sha =
            (sha.len() == 40 || sha.len() == 64) && sha.bytes().all(|b| b.is_ascii_hexdigit());
        if is_sha && (name.starts_with("refs/heads/") || name.starts_with("refs/tags/")) {
            // A peeled `^{}` line names the commit an annotated tag points at: it wins.
            match name.strip_suffix("^{}") {
                Some(tag) => {
                    refs.commits.insert(tag.to_owned(), sha.to_owned());
                }
                None => {
                    refs.commits
                        .entry(name.to_owned())
                        .or_insert_with(|| sha.to_owned());
                }
            }
        }
        if let Some(branch) = name.strip_prefix("refs/heads/") {
            if RefName::parse(branch).is_ok() {
                refs.branches.push(branch.to_owned());
            }
        } else if let Some(tag) = name.strip_prefix("refs/tags/")
            && !tag.ends_with("^{}")
            && RefName::parse(tag).is_ok()
        {
            refs.tags.push(tag.to_owned());
        }
    }
    refs.branches.sort();
    refs.branches.truncate(100);
    refs.tags
        .sort_by(|a, b| version_key(b).cmp(&version_key(a)).then_with(|| b.cmp(a)));
    refs.tags.truncate(100);
    refs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ls_remote() {
        let out = "ref: refs/heads/main\tHEAD\n\
                   aaa\tHEAD\n\
                   aaa\trefs/heads/main\n\
                   bbb\trefs/heads/dev\n\
                   ccc\trefs/heads/-evil\n\
                   ddd\trefs/tags/v1.2.0\n\
                   eee\trefs/tags/v1.2.0^{}\n\
                   fff\trefs/tags/v1.10.0\n\
                   ggg\trefs/tags/v1.9.1\n\
                   hhh\trefs/pull/1/head\n";
        let refs = parse_ls_remote(out);
        assert_eq!(refs.default_branch.as_deref(), Some("main"));
        assert_eq!(refs.branches, vec!["dev", "main"]);
        assert_eq!(refs.tags, vec!["v1.10.0", "v1.9.1", "v1.2.0"]);
    }

    #[test]
    fn keeps_commits_with_annotated_tags_peeled() {
        let (a, b, c) = ("a".repeat(40), "b".repeat(40), "c".repeat(40));
        let out = format!(
            "{a}\trefs/heads/main\n{b}\trefs/tags/v1.0.0\n{c}\trefs/tags/v1.0.0^{{}}\n{a}\trefs/tags/v0.9.0\nzzz\trefs/heads/odd\n"
        );
        let refs = parse_ls_remote(&out);
        assert_eq!(refs.commits.get("refs/heads/main"), Some(&a));
        assert_eq!(
            refs.commits.get("refs/tags/v1.0.0"),
            Some(&c),
            "the tag's commit, not the tag object"
        );
        assert_eq!(refs.commits.get("refs/tags/v0.9.0"), Some(&a));
        assert!(!refs.commits.contains_key("refs/heads/odd"));
    }

    #[test]
    fn orders_tags_by_version() {
        use std::cmp::Ordering::*;
        assert_eq!(compare_tags("v1.10.0", "v1.9.0"), Greater);
        assert_eq!(compare_tags("1.0.0", "v1.0.1"), Less);
        assert_eq!(compare_tags("v2.0.0", "v2.0.0"), Equal);
    }

    #[test]
    fn classifies_errors() {
        let dir = tempfile::tempdir().unwrap();
        let git = Git::new(
            dir.path(),
            vec![(dir.path().to_path_buf(), "<app-data>".into())],
        )
        .unwrap();
        assert_eq!(
            git.classify(
                Subcommand::LsRemote,
                "remote: Repository not found.\nfatal: repository 'x' not found"
            ),
            GitError::RepositoryNotFound
        );
        assert_eq!(
            git.classify(
                Subcommand::LsRemote,
                "fatal: could not read Username for 'https://github.com': terminal prompts disabled"
            ),
            GitError::RepositoryNotFound
        );
        assert_eq!(
            git.classify(
                Subcommand::Clone,
                "fatal: unable to access '...': Could not resolve host: github.com"
            ),
            GitError::Network
        );
        assert_eq!(
            git.classify(Subcommand::Clone, "warning: Could not find remote branch v9 to clone.\nfatal: Remote branch v9 not found in upstream origin"),
            GitError::RefNotFound("v9".into())
        );
        let other = git.classify(
            Subcommand::Clone,
            &format!("fatal: cannot write {}/x", dir.path().display()),
        );
        assert_eq!(
            other,
            GitError::Failed {
                operation: "clone",
                message: "fatal: cannot write <app-data>/x".into()
            }
        );
    }
}
