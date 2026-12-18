//! GitHub sign-in and the learner's fork (ARCHITECTURE §9, ADR-0004, ADR-0011).
//!
//! - OAuth **device flow** with the app's public client id (a build setting); no client secret
//!   exists in the app. Scope `public_repo` only.
//! - The token stays in Rust: the platform credential store when available, otherwise memory for
//!   this session. It is never sent to the webview, logged, or written to SQLite or a repository.
//! - Requests go over HTTPS to `github.com` and `api.github.com` only, without following
//!   redirects; responses are size-capped.

use std::io::Read;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{Value, json};
use ts_rs::TS;

use crate::error::{AppError, AppResult, ErrorCode};

pub const SCOPE: &str = "public_repo";
const HOSTS: &[&str] = &["github.com", "api.github.com"];
const MAX_RESPONSE_BYTES: u64 = 1024 * 1024;
const KEYRING_SERVICE: &str = "org.kgpractica.desktop";
const KEYRING_USER: &str = "github";

/// The OAuth App's public client id, fixed at build time (`KGPRACTICA_GITHUB_CLIENT_ID`).
#[derive(Debug, Clone)]
pub struct GitHubConfig {
    pub client_id: String,
}

impl GitHubConfig {
    pub fn from_build() -> Option<Self> {
        Self::parse(option_env!("KGPRACTICA_GITHUB_CLIENT_ID")?)
    }

    pub fn parse(client_id: &str) -> Option<Self> {
        let ok = (8..=64).contains(&client_id.len())
            && client_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-');
        ok.then(|| Self {
            client_id: client_id.to_owned(),
        })
    }
}

pub fn not_configured() -> AppError {
    AppError::new(
        ErrorCode::Unsupported,
        "GitHub sign-in is not set up in this build of KGPractica",
    )
}

pub fn not_connected() -> AppError {
    AppError::new(ErrorCode::NotConnected, "Connect your GitHub account first")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    Get,
    Post,
    /// To rename the learner's own fork (ADR-0021) and to move a branch to a new commit when a
    /// trainer shares a course or publishes their teaching key (ADR-0034).
    Patch,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Body {
    /// `application/x-www-form-urlencoded`, for the OAuth endpoints.
    Form(Vec<(&'static str, String)>),
    Json(Value),
}

#[derive(Debug, Clone, PartialEq)]
pub struct ApiResponse {
    pub status: u16,
    pub body: Value,
}

/// One HTTPS request to GitHub; tests substitute a scripted fake.
pub trait GitHubHttp: Send + Sync {
    fn request(
        &self,
        method: Method,
        url: &str,
        token: Option<&str>,
        body: Option<Body>,
    ) -> AppResult<ApiResponse>;
}

fn host_allowed(url: &str) -> bool {
    url.strip_prefix("https://")
        .and_then(|rest| rest.split(['/', '?']).next())
        .is_some_and(|host| HOSTS.contains(&host))
}

fn form_encode(pairs: &[(&'static str, String)]) -> String {
    let enc = |s: &str| {
        s.bytes()
            .map(|b| match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                    (b as char).to_string()
                }
                _ => format!("%{b:02X}"),
            })
            .collect::<String>()
    };
    pairs
        .iter()
        .map(|(k, v)| format!("{}={}", enc(k), enc(v)))
        .collect::<Vec<_>>()
        .join("&")
}

pub struct HttpGitHub {
    client: reqwest::blocking::Client,
}

impl HttpGitHub {
    pub fn new() -> AppResult<Self> {
        #[allow(deprecated)]
        let provider = rustls::crypto::ring::default_provider();
        let _ = provider.install_default();
        let client = reqwest::blocking::Client::builder()
            .https_only(true)
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(20))
            .timeout(Duration::from_secs(60))
            .user_agent(concat!("KGPractica/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|_| AppError::new(ErrorCode::Internal, "the GitHub client could not start"))?;
        Ok(Self { client })
    }
}

impl GitHubHttp for HttpGitHub {
    fn request(
        &self,
        method: Method,
        url: &str,
        token: Option<&str>,
        body: Option<Body>,
    ) -> AppResult<ApiResponse> {
        if !host_allowed(url) {
            return Err(AppError::new(
                ErrorCode::InvalidArgument,
                "that GitHub address is not allowed",
            ));
        }
        let mut req = match method {
            Method::Get => self.client.get(url),
            Method::Post => self.client.post(url),
            Method::Patch => self.client.patch(url),
        }
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
        if let Some(token) = token {
            req = req.bearer_auth(token);
        }
        req = match body {
            Some(Body::Form(pairs)) => req
                .header(
                    reqwest::header::CONTENT_TYPE,
                    "application/x-www-form-urlencoded",
                )
                .header(reqwest::header::ACCEPT, "application/json")
                .body(form_encode(&pairs)),
            Some(Body::Json(value)) => req
                .header(reqwest::header::CONTENT_TYPE, "application/json")
                .body(value.to_string()),
            None => req,
        };
        let response = req.send().map_err(|e| {
            let code = if e.is_timeout() {
                ErrorCode::Timeout
            } else {
                ErrorCode::Network
            };
            AppError::new(code, "GitHub could not be reached")
        })?;
        let status = response.status().as_u16();
        let mut text = String::new();
        response
            .take(MAX_RESPONSE_BYTES)
            .read_to_string(&mut text)
            .map_err(|_| AppError::new(ErrorCode::Network, "GitHub's answer was cut off"))?;
        Ok(ApiResponse {
            status,
            body: serde_json::from_str(&text).unwrap_or(Value::Null),
        })
    }
}

/// Where the token lives.
pub trait TokenStore: Send + Sync {
    fn read_saved(&self) -> AppResult<Option<String>> {
        Ok(self.get())
    }
    fn get(&self) -> Option<String>;
    fn set(&self, token: &str) -> AppResult<()>;
    fn delete(&self) -> AppResult<()>;
    /// False when the token only lasts for this session.
    fn persistent(&self) -> bool;
}

/// The platform credential store (Windows Credential Manager, macOS Keychain, Secret Service).
pub struct KeyringTokens;

impl KeyringTokens {
    fn entry() -> Option<keyring::Entry> {
        keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()
    }
}

impl TokenStore for KeyringTokens {
    fn read_saved(&self) -> AppResult<Option<String>> {
        match Self::entry().map(|e| e.get_password()) {
            Some(Ok(token)) => Ok(Some(token)),
            Some(Err(keyring::Error::NoEntry)) => Ok(None),
            _ => Err(AppError::new(
                ErrorCode::Internal,
                "Unlock your credential store and try again.",
            )),
        }
    }
    fn get(&self) -> Option<String> {
        Self::entry()?.get_password().ok()
    }
    fn set(&self, token: &str) -> AppResult<()> {
        Self::entry()
            .and_then(|e| e.set_password(token).ok())
            .ok_or_else(|| {
                AppError::new(
                    ErrorCode::Internal,
                    "the credential store could not save the GitHub sign-in",
                )
            })
    }
    fn delete(&self) -> AppResult<()> {
        match Self::entry().map(|e| e.delete_credential()) {
            Some(Ok(())) | Some(Err(keyring::Error::NoEntry)) | None => Ok(()),
            Some(Err(_)) => Err(AppError::new(
                ErrorCode::Internal,
                "the credential store could not remove the GitHub sign-in",
            )),
        }
    }
    fn persistent(&self) -> bool {
        true
    }
}

/// This session only, when no credential store is available.
#[derive(Default)]
pub struct MemoryTokens(Mutex<Option<String>>);

impl TokenStore for MemoryTokens {
    fn get(&self) -> Option<String> {
        self.0.lock().ok()?.clone()
    }
    fn set(&self, token: &str) -> AppResult<()> {
        if let Ok(mut slot) = self.0.lock() {
            *slot = Some(token.to_owned());
        }
        Ok(())
    }
    fn delete(&self) -> AppResult<()> {
        if let Ok(mut slot) = self.0.lock() {
            *slot = None;
        }
        Ok(())
    }
    fn persistent(&self) -> bool {
        false
    }
}

/// The credential store if the platform has one, otherwise memory.
pub fn default_tokens() -> Box<dyn TokenStore> {
    if keyring::Entry::store_status().is_ok() && KeyringTokens::entry().is_some() {
        Box::new(KeyringTokens)
    } else {
        Box::new(MemoryTokens::default())
    }
}

/// A device-flow sign-in waiting for the learner to approve it on github.com.
#[derive(Debug, Clone)]
pub struct PendingSignIn {
    pub device_code: String,
    pub interval: u32,
    pub expires_at: Instant,
}

/// What the learner needs to approve the sign-in (the device code stays in Rust).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct DeviceStart {
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u32,
    /// Seconds to wait between checks.
    pub interval: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Account {
    pub login: String,
    #[ts(type = "number")]
    pub id: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Poll {
    Pending,
    SlowDown(u32),
    Token(String),
    Expired,
    Denied,
}

fn str_field<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

fn valid_login(login: &str) -> bool {
    (1..=39).contains(&login.len())
        && login
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        && !login.starts_with('-')
}

fn valid_repo(repo: &str) -> bool {
    (1..=100).contains(&repo.len())
        && repo
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        && repo != "."
        && repo != ".."
}

fn unexpected() -> AppError {
    AppError::new(ErrorCode::Network, "GitHub gave an unexpected answer")
}

pub fn start_sign_in(
    http: &dyn GitHubHttp,
    config: &GitHubConfig,
) -> AppResult<(DeviceStart, PendingSignIn)> {
    start_with_membership(http, config, false)
}

pub fn start_with_membership(
    http: &dyn GitHubHttp,
    config: &GitHubConfig,
    organizations: bool,
) -> AppResult<(DeviceStart, PendingSignIn)> {
    let scope = if organizations {
        format!("{SCOPE} read:org")
    } else {
        SCOPE.to_owned()
    };
    let r = http.request(
        Method::Post,
        "https://github.com/login/device/code",
        None,
        Some(Body::Form(vec![
            ("client_id", config.client_id.clone()),
            ("scope", scope),
        ])),
    )?;
    if r.status != 200 {
        return Err(unexpected());
    }
    let device_code = str_field(&r.body, "device_code").ok_or_else(unexpected)?;
    let user_code = str_field(&r.body, "user_code").ok_or_else(unexpected)?;
    let uri = str_field(&r.body, "verification_uri").ok_or_else(unexpected)?;
    // The learner opens this in their browser: it must be GitHub's own page.
    if !uri.starts_with("https://github.com/") || user_code.len() > 32 {
        return Err(unexpected());
    }
    let expires_in = r
        .body
        .get("expires_in")
        .and_then(Value::as_u64)
        .unwrap_or(900)
        .min(3600) as u32;
    let interval = r
        .body
        .get("interval")
        .and_then(Value::as_u64)
        .unwrap_or(5)
        .clamp(1, 60) as u32;
    Ok((
        DeviceStart {
            user_code: user_code.to_owned(),
            verification_uri: uri.to_owned(),
            expires_in,
            interval,
        },
        PendingSignIn {
            device_code: device_code.to_owned(),
            interval,
            expires_at: Instant::now() + Duration::from_secs(u64::from(expires_in)),
        },
    ))
}

pub fn poll_sign_in(
    http: &dyn GitHubHttp,
    config: &GitHubConfig,
    pending: &PendingSignIn,
) -> AppResult<Poll> {
    if Instant::now() > pending.expires_at {
        return Ok(Poll::Expired);
    }
    let r = http.request(
        Method::Post,
        "https://github.com/login/oauth/access_token",
        None,
        Some(Body::Form(vec![
            ("client_id", config.client_id.clone()),
            ("device_code", pending.device_code.clone()),
            (
                "grant_type",
                "urn:ietf:params:oauth:grant-type:device_code".to_owned(),
            ),
        ])),
    )?;
    if let Some(token) = str_field(&r.body, "access_token") {
        return Ok(Poll::Token(token.to_owned()));
    }
    Ok(match str_field(&r.body, "error") {
        Some("authorization_pending") => Poll::Pending,
        Some("slow_down") => Poll::SlowDown(
            r.body
                .get("interval")
                .and_then(Value::as_u64)
                .unwrap_or(u64::from(pending.interval) + 5)
                .clamp(1, 60) as u32,
        ),
        Some("expired_token") => Poll::Expired,
        Some("access_denied") => Poll::Denied,
        _ => return Err(unexpected()),
    })
}

fn api_error(r: &ApiResponse) -> AppError {
    match r.status {
        401 => AppError::new(
            ErrorCode::NotConnected,
            "Your GitHub sign-in is no longer valid. Connect again.",
        ),
        403 | 429 => AppError::new(
            ErrorCode::Network,
            "GitHub refused the request for now (perhaps too many requests). Try again later.",
        ),
        404 => AppError::new(
            ErrorCode::RepositoryNotFound,
            "GitHub could not find that repository",
        ),
        _ => unexpected(),
    }
}

pub fn current_user(http: &dyn GitHubHttp, token: &str) -> AppResult<Account> {
    let r = http.request(
        Method::Get,
        "https://api.github.com/user",
        Some(token),
        None,
    )?;
    if r.status != 200 {
        return Err(api_error(&r));
    }
    let login = str_field(&r.body, "login")
        .filter(|l| valid_login(l))
        .ok_or_else(unexpected)?;
    let id = r
        .body
        .get("id")
        .and_then(Value::as_u64)
        .ok_or_else(unexpected)?;
    Ok(Account {
        login: login.to_owned(),
        id,
    })
}

/// The learner's fork of the course on GitHub.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ForkInfo {
    pub owner: String,
    pub repo: String,
    pub html_url: String,
    pub default_branch: String,
}

fn fork_info(body: &Value) -> AppResult<ForkInfo> {
    let owner = body
        .get("owner")
        .and_then(|o| str_field(o, "login"))
        .filter(|l| valid_login(l))
        .ok_or_else(unexpected)?;
    let repo = str_field(body, "name")
        .filter(|r| valid_repo(r))
        .ok_or_else(unexpected)?;
    let branch = str_field(body, "default_branch").unwrap_or("main");
    Ok(ForkInfo {
        owner: owner.to_owned(),
        repo: repo.to_owned(),
        html_url: format!("https://github.com/{owner}/{repo}"),
        default_branch: branch.to_owned(),
    })
}

fn is_fork_of(body: &Value, upstream: &str) -> bool {
    body.get("fork").and_then(Value::as_bool) == Some(true)
        && body
            .get("parent")
            .and_then(|p| str_field(p, "full_name"))
            .is_some_and(|name| name.eq_ignore_ascii_case(upstream))
}

/// Reuses the learner's fork of `upstream`, or creates it named `wanted` (ADR-0021:
/// `<register number>_<project code>`), with only the default branch. GitHub allows one fork
/// of a repository per account, so a fork made earlier under another name (KGPractica 0.2 used
/// the course's name) is found and renamed to `wanted`; GitHub redirects the old address.
/// Renaming is best effort: if GitHub refuses, the fork keeps its name and still works.
/// `wait` is called between checks while GitHub finishes creating a new fork.
pub fn ensure_fork(
    http: &dyn GitHubHttp,
    token: &str,
    login: &str,
    upstream: (&str, &str),
    wanted: &str,
    wait: &mut dyn FnMut(u32),
) -> AppResult<ForkInfo> {
    let upstream = format!("{}/{}", upstream.0, upstream.1);
    if !valid_repo(wanted) {
        return Err(AppError::new(
            ErrorCode::InvalidArgument,
            "the name for your GitHub copy is not valid",
        ));
    }
    let mine = format!("https://api.github.com/repos/{login}/{wanted}");
    let existing = http.request(Method::Get, &mine, Some(token), None)?;
    match existing.status {
        200 if is_fork_of(&existing.body, &upstream) => return fork_info(&existing.body),
        200 => {
            return Err(AppError::new(
                ErrorCode::InvalidArgument,
                format!(
                    "Your GitHub account already has a project called {wanted} that is not a copy of this course. Rename or remove it on GitHub, then try again."
                ),
            ));
        }
        404 => {}
        _ => return Err(api_error(&existing)),
    }
    // Returns the existing fork, whatever its name, if the account already has one.
    let created = http.request(
        Method::Post,
        &format!("https://api.github.com/repos/{upstream}/forks"),
        Some(token),
        Some(Body::Json(
            json!({ "name": wanted, "default_branch_only": true }),
        )),
    )?;
    if created.status != 202 && created.status != 200 {
        return Err(api_error(&created));
    }
    let fork = fork_info(&created.body)?;
    // GitHub creates forks in the background; wait until the repository answers.
    let url = format!("https://api.github.com/repos/{}/{}", fork.owner, fork.repo);
    let mut ready = None;
    for attempt in 1..=30 {
        let r = http.request(Method::Get, &url, Some(token), None)?;
        if r.status == 200 && is_fork_of(&r.body, &upstream) {
            ready = Some(fork_info(&r.body)?);
            break;
        }
        wait(attempt);
    }
    let fork = ready.ok_or_else(|| {
        AppError::new(
            ErrorCode::Timeout,
            "GitHub is still making your copy. Try again in a minute.",
        )
    })?;
    if fork.repo.eq_ignore_ascii_case(wanted) {
        return Ok(fork);
    }
    let renamed = http.request(
        Method::Patch,
        &url,
        Some(token),
        Some(Body::Json(json!({ "name": wanted }))),
    )?;
    if renamed.status == 200
        && let Ok(info) = fork_info(&renamed.body)
    {
        return Ok(info);
    }
    crate::logging::warn(
        "github",
        &format!("the fork could not be renamed (HTTP {})", renamed.status),
    );
    Ok(fork)
}

/// Rust-only GitHub state: the token store and a sign-in in progress.
pub struct GitHubState {
    pub tokens: Box<dyn TokenStore>,
    pub pending: Mutex<Option<PendingSignIn>>,
}

impl GitHubState {
    pub fn new(tokens: Box<dyn TokenStore>) -> Self {
        Self {
            tokens,
            pending: Mutex::new(None),
        }
    }
}

#[cfg(test)]
mod tests;
