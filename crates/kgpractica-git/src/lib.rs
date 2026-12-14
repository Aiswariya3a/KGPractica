//! The learner's installed Git CLI, used under the ADR-0006 rules:
//! - spawned directly with an argument array, never through a shell;
//! - only typed operations from this crate (a fixed subcommand allowlist) can be run;
//! - user and system Git configuration, hooks, credential helpers, and prompts are disabled;
//! - only `https://github.com/<owner>/<repo>` remotes are accepted;
//! - every call has a timeout and output size limits, and errors are redacted.

#[cfg(all(feature = "test-remotes", not(debug_assertions)))]
compile_error!("the `test-remotes` feature must not be enabled in release builds");

pub mod redact;
pub mod refs;
pub mod remote;
pub mod repo;
pub mod runner;
pub mod version;

pub use refs::RefName;
pub use remote::Remote;
pub use repo::{Identity, PushAuth};
pub use runner::{Git, GitError, RemoteRefs, compare_tags};
pub use version::{GitVersion, MINIMUM_GIT_VERSION};
