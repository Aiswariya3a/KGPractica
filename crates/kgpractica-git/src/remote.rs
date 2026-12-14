//! Accepted remotes. Only `https://github.com/<owner>/<repo>` is allowed (ADR-0006). Test builds
//! may also use local directories so integration tests need no network.

use std::fmt;
#[cfg(feature = "test-remotes")]
use std::path::PathBuf;
use std::sync::OnceLock;

use regex::Regex;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Remote {
    GitHub {
        owner: String,
        repo: String,
    },
    #[cfg(feature = "test-remotes")]
    Local(PathBuf),
}

fn github_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^https://github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/([A-Za-z0-9._-]{1,100}?)(?:\.git)?/?$")
            .expect("valid regex")
    })
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("only https://github.com/<owner>/<repository> addresses are supported")]
pub struct InvalidRemote;

impl Remote {
    /// Parses a GitHub repository address as typed by a learner.
    pub fn parse(input: &str) -> Result<Self, InvalidRemote> {
        let input = input.trim();
        if let Some(caps) = github_re().captures(input) {
            let repo = &caps[2];
            if repo == "." || repo == ".." || repo.ends_with(".git") && repo.len() == 4 {
                return Err(InvalidRemote);
            }
            return Ok(Self::GitHub {
                owner: caps[1].to_owned(),
                repo: repo.to_owned(),
            });
        }
        #[cfg(feature = "test-remotes")]
        if let Some(path) = input.strip_prefix("local:") {
            return Ok(Self::Local(PathBuf::from(path)));
        }
        Err(InvalidRemote)
    }

    /// The URL handed to Git.
    pub fn url(&self) -> String {
        match self {
            Self::GitHub { owner, repo } => format!("https://github.com/{owner}/{repo}.git"),
            #[cfg(feature = "test-remotes")]
            Self::Local(path) => path.to_string_lossy().into_owned(),
        }
    }

    /// The address shown to people (no `.git`).
    pub fn display_url(&self) -> String {
        match self {
            Self::GitHub { owner, repo } => format!("https://github.com/{owner}/{repo}"),
            #[cfg(feature = "test-remotes")]
            // Round-trips through `parse` (test builds only).
            Self::Local(path) => format!("local:{}", path.display()),
        }
    }

    pub fn owner_and_repo(&self) -> (String, String) {
        match self {
            Self::GitHub { owner, repo } => (owner.clone(), repo.clone()),
            #[cfg(feature = "test-remotes")]
            Self::Local(path) => (
                "local".to_owned(),
                path.file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
            ),
        }
    }

    pub(crate) fn is_local(&self) -> bool {
        match self {
            Self::GitHub { .. } => false,
            #[cfg(feature = "test-remotes")]
            Self::Local(_) => true,
        }
    }
}

impl fmt::Display for Remote {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.display_url())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_github_https() {
        for (input, owner, repo) in [
            (
                "https://github.com/kgkite/python-course",
                "kgkite",
                "python-course",
            ),
            (
                "https://github.com/kgkite/python-course.git",
                "kgkite",
                "python-course",
            ),
            ("  https://github.com/a-b/c.d_e/  ", "a-b", "c.d_e"),
        ] {
            let remote = Remote::parse(input).unwrap();
            assert_eq!(
                remote,
                Remote::GitHub {
                    owner: owner.into(),
                    repo: repo.into()
                },
                "{input}"
            );
        }
        let remote = Remote::parse("https://github.com/o/r").unwrap();
        assert_eq!(remote.url(), "https://github.com/o/r.git");
        assert_eq!(remote.display_url(), "https://github.com/o/r");
    }

    #[test]
    fn rejects_everything_else() {
        for input in [
            "http://github.com/o/r",
            "git@github.com:o/r.git",
            "ssh://git@github.com/o/r",
            "https://gitlab.com/o/r",
            "https://github.com.evil.example/o/r",
            "https://user:pass@github.com/o/r",
            "https://github.com/o",
            "https://github.com/o/r/tree/main",
            "https://github.com/o/r?x=1",
            "https://github.com/-o/r",
            "https://github.com/o/..",
            "https://github.com/o/r --upload-pack=x",
            "file:///etc",
            "/home/me/repo",
            "-uhttps://github.com/o/r",
            "",
        ] {
            assert_eq!(Remote::parse(input), Err(InvalidRemote), "{input}");
        }
    }
}
