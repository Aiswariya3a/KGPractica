//! Runtime packs (ADR-0015): large runtimes downloaded on demand, never bundled.
//!
//! A pack is a `.tar.zst` of *data files only* (WebAssembly modules and archives). The code that
//! uses them ships inside the app, so nothing downloaded is ever run as script. The pack index
//! `runtime-packs.json` is signed with a dedicated Ed25519 key whose public half is compiled in;
//! the private key never enters source control (AGENTS.md security rules).
//!
//! Install: fetch the index and its signature → verify the signature → check the entry → download
//! the pack (size-capped, SHA-256 checked) → unpack only the regular files the index lists, each
//! size- and hash-checked → move into `<data>/runtimes/<name>/<version>/`. Any failure discards
//! the download. Network access happens only on the learner's explicit request.

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use base64::Engine;
use ed25519_dalek::{Signature, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ts_rs::TS;

use crate::error::{AppError, AppResult, ErrorCode};

/// Pack names this app knows how to use.
pub const KNOWN_PACKS: &[&str] = &["c"];

const MIB: u64 = 1024 * 1024;
pub const MAX_INDEX_BYTES: u64 = 256 * 1024;
pub const MAX_SIGNATURE_BYTES: u64 = 1024;
pub const MAX_PACK_BYTES: u64 = 512 * MIB;
pub const MAX_EXPANDED_BYTES: u64 = 1024 * MIB;
pub const MAX_PACK_FILES: usize = 64;
/// Written last: a pack directory without it is incomplete and ignored.
const PACK_MANIFEST: &str = "pack.json";

/// Hosts a pack index or archive may be fetched from (GitHub Releases and its download CDN).
pub const ALLOWED_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct PackFile {
    pub path: String,
    #[ts(type = "number")]
    pub size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PackEntry {
    pub name: String,
    pub version: String,
    pub minimum_app_version: String,
    pub url: String,
    /// Size and SHA-256 of the `.tar.zst` download.
    pub size: u64,
    pub sha256: String,
    pub files: Vec<PackFile>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct PackIndex {
    schema_version: u32,
    packs: Vec<PackEntry>,
}

/// Where the index lives and the key that signs it, both fixed at build time.
#[derive(Debug, Clone)]
pub struct PackConfig {
    pub index_url: String,
    pub public_key: VerifyingKey,
}

impl PackConfig {
    /// `KGPRACTICA_RUNTIME_PACK_INDEX_URL` and `KGPRACTICA_RUNTIME_PACK_PUBLIC_KEY` (base64 of
    /// the 32-byte Ed25519 key) at build time. Without both, runtime packs are unavailable.
    pub fn from_build() -> Option<Self> {
        Self::parse(
            option_env!("KGPRACTICA_RUNTIME_PACK_INDEX_URL")?,
            option_env!("KGPRACTICA_RUNTIME_PACK_PUBLIC_KEY")?,
        )
    }

    pub fn parse(index_url: &str, public_key_b64: &str) -> Option<Self> {
        if !download_url_allowed(index_url) {
            return None;
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(public_key_b64.trim())
            .ok()?;
        let key = VerifyingKey::from_bytes(&bytes.try_into().ok()?).ok()?;
        Some(Self {
            index_url: index_url.to_owned(),
            public_key: key,
        })
    }
}

/// `https`, an allowlisted host, default port, no credentials.
pub fn download_url_allowed(url: &str) -> bool {
    url_allowed(url, ALLOWED_HOSTS)
}

/// `https`, one of `hosts`, default port, no credentials.
pub fn url_allowed(url: &str, hosts: &[&str]) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    !authority.contains('@')
        && !authority.contains(':')
        && hosts.contains(&authority.to_ascii_lowercase().as_str())
        && url.len() <= 2048
}

fn verification(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::VerificationFailed, message)
}

fn is_sha256_hex(text: &str) -> bool {
    text.len() == 64
        && text
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn valid_file_name(name: &str) -> bool {
    let mut chars = name.chars();
    name.len() <= 128
        && name != PACK_MANIFEST
        && chars.next().is_some_and(|c| c.is_ascii_alphanumeric())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

fn valid_version(version: &str) -> bool {
    !version.is_empty()
        && version.len() <= 64
        && version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'+'))
        && !version.starts_with('.')
        && !version.contains("..")
}

fn check_entry(entry: &PackEntry) -> AppResult<()> {
    let bad = |what: &str| verification(format!("the runtime pack index has {what}"));
    if !KNOWN_PACKS.contains(&entry.name.as_str()) {
        return Err(bad("an unknown pack"));
    }
    if !valid_version(&entry.version) {
        return Err(bad("an invalid version"));
    }
    if !download_url_allowed(&entry.url) {
        return Err(bad("a download address that is not allowed"));
    }
    if entry.size == 0 || entry.size > MAX_PACK_BYTES || !is_sha256_hex(&entry.sha256) {
        return Err(bad("an invalid download size or hash"));
    }
    if entry.files.is_empty() || entry.files.len() > MAX_PACK_FILES {
        return Err(bad("an invalid file list"));
    }
    let mut total = 0u64;
    let mut names = std::collections::BTreeSet::new();
    for f in &entry.files {
        if !valid_file_name(&f.path) || !is_sha256_hex(&f.sha256) || !names.insert(&f.path) {
            return Err(bad("an invalid file entry"));
        }
        total = total.saturating_add(f.size);
    }
    if total > MAX_EXPANDED_BYTES {
        return Err(bad("files larger than allowed"));
    }
    Ok(())
}

/// Verifies the detached signature (base64) over the exact index bytes, then the entries.
/// Packs that need a newer app are left out.
pub fn verify_index(
    index: &[u8],
    signature_b64: &[u8],
    key: &VerifyingKey,
    app_version: &semver::Version,
) -> AppResult<Vec<PackEntry>> {
    let sig = base64::engine::general_purpose::STANDARD
        .decode(String::from_utf8_lossy(signature_b64).trim())
        .ok()
        .and_then(|b| Signature::from_slice(&b).ok())
        .ok_or_else(|| verification("the runtime pack index signature is malformed"))?;
    key.verify_strict(index, &sig)
        .map_err(|_| verification("the runtime pack index is not signed by KGPractica"))?;
    let parsed: PackIndex = serde_json::from_slice(index)
        .map_err(|_| verification("the runtime pack index is not in the expected format"))?;
    if parsed.schema_version != 1 {
        return Err(verification(
            "the runtime pack index needs a newer version of KGPractica",
        ));
    }
    let mut usable = Vec::new();
    for entry in parsed.packs {
        check_entry(&entry)?;
        let fits = semver::Version::parse(&entry.minimum_app_version)
            .map_err(|_| verification("the runtime pack index has an invalid app version"))?
            <= *app_version;
        if fits {
            usable.push(entry);
        }
    }
    Ok(usable)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Copies at most `max` bytes, failing if the source has more.
fn copy_capped(
    reader: &mut dyn Read,
    writer: &mut dyn Write,
    max: u64,
    progress: &mut dyn FnMut(u64),
) -> io::Result<u64> {
    let mut buf = vec![0u8; 64 * 1024];
    let mut total = 0u64;
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            return Ok(total);
        }
        total += n as u64;
        if total > max {
            return Err(io::Error::other("more data than expected"));
        }
        writer.write_all(&buf[..n])?;
        progress(total);
    }
}

/// Fetches a URL into `sink`; tests substitute an in-memory transport.
pub trait Transport: Send + Sync {
    fn fetch(
        &self,
        url: &str,
        max_bytes: u64,
        sink: &mut dyn Write,
        progress: &mut dyn FnMut(u64),
    ) -> AppResult<u64>;
}

/// HTTPS to the allowlisted hosts only, including every redirect.
pub struct HttpTransport {
    client: reqwest::blocking::Client,
    hosts: &'static [&'static str],
    /// Where downloads come from, for messages ("GitHub").
    source: &'static str,
}

impl HttpTransport {
    /// For runtime packs: GitHub Releases only.
    pub fn new() -> AppResult<Self> {
        Self::for_hosts(ALLOWED_HOSTS, "GitHub")
    }

    /// HTTPS to `hosts` only, including every redirect.
    pub fn for_hosts(hosts: &'static [&'static str], source: &'static str) -> AppResult<Self> {
        // reqwest is built without a bundled crypto provider. ring needs no native toolchain
        // (aws-lc-rs needs CMake and NASM on Windows). Its TLS is sound but has no
        // post-quantum key exchange, which is why rustls marks it deprecated; pack integrity
        // rests on the Ed25519 signature and SHA-256 hashes, not on TLS.
        #[allow(deprecated)]
        let provider = rustls::crypto::ring::default_provider();
        let _ = provider.install_default();
        let policy = reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 10 {
                attempt.error("too many redirects")
            } else if url_allowed(attempt.url().as_str(), hosts) {
                attempt.follow()
            } else {
                attempt.error("redirect to a host that is not allowed")
            }
        });
        let client = reqwest::blocking::Client::builder()
            .https_only(true)
            .redirect(policy)
            .connect_timeout(std::time::Duration::from_secs(30))
            // A whole download, generous enough for a slow connection.
            .timeout(std::time::Duration::from_secs(30 * 60))
            .user_agent(concat!("KGPractica/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|_| {
                AppError::new(ErrorCode::Internal, "the download client could not start")
            })?;
        Ok(Self {
            client,
            hosts,
            source,
        })
    }
}

impl Transport for HttpTransport {
    fn fetch(
        &self,
        url: &str,
        max_bytes: u64,
        sink: &mut dyn Write,
        progress: &mut dyn FnMut(u64),
    ) -> AppResult<u64> {
        if !url_allowed(url, self.hosts) {
            return Err(AppError::new(
                ErrorCode::InvalidArgument,
                "that download address is not allowed",
            ));
        }
        let network = |e: reqwest::Error| {
            let code = if e.is_timeout() {
                ErrorCode::Timeout
            } else {
                ErrorCode::Network
            };
            AppError::new(code, format!("the download from {} failed", self.source))
        };
        let mut response = self.client.get(url).send().map_err(network)?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(AppError::new(
                ErrorCode::NotFound,
                format!("the file was not found on {}", self.source),
            ));
        }
        if !response.status().is_success() {
            return Err(AppError::new(
                ErrorCode::Network,
                format!(
                    "{} answered with status {}",
                    self.source,
                    response.status().as_u16()
                ),
            ));
        }
        if response.content_length().is_some_and(|n| n > max_bytes) {
            return Err(verification("the download is larger than expected"));
        }
        copy_capped(&mut response, sink, max_bytes, progress).map_err(|e| {
            if e.kind() == io::ErrorKind::Other {
                verification("the download is larger than expected")
            } else {
                AppError::new(
                    ErrorCode::Network,
                    format!("the download from {} was interrupted", self.source),
                )
            }
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct InstalledPack {
    pub name: String,
    pub version: String,
    pub files: Vec<PackFile>,
}

/// The installed version of a pack, if a complete one exists.
pub fn installed(runtimes_dir: &Path, name: &str) -> Option<(InstalledPack, PathBuf)> {
    if !KNOWN_PACKS.contains(&name) {
        return None;
    }
    let mut found: Vec<(InstalledPack, PathBuf)> = fs::read_dir(runtimes_dir.join(name))
        .ok()?
        .flatten()
        .filter_map(|dir| {
            let path = dir.path();
            let text = fs::read(path.join(PACK_MANIFEST)).ok()?;
            let entry: PackEntry = serde_json::from_slice(&text).ok()?;
            let complete = entry.name == name
                && dir.file_name().to_str() == Some(entry.version.as_str())
                && entry.files.iter().all(|f| {
                    fs::metadata(path.join(&f.path)).is_ok_and(|m| m.is_file() && m.len() == f.size)
                });
            complete.then_some((
                InstalledPack {
                    name: entry.name,
                    version: entry.version,
                    files: entry.files,
                },
                path,
            ))
        })
        .collect();
    found.sort_by(|a, b| a.0.version.cmp(&b.0.version));
    found.pop()
}

/// Unpacks only the listed regular files, each size- and hash-checked.
pub fn extract(reader: impl Read, entry: &PackEntry, dest: &Path) -> AppResult<()> {
    let invalid = |what: &str| verification(format!("the runtime pack {what}; it was discarded"));
    let decoder = ruzstd::decoding::StreamingDecoder::new(reader)
        .map_err(|_| invalid("is not a valid archive"))?;
    let mut archive = tar::Archive::new(decoder);
    let mut seen = std::collections::BTreeSet::new();
    fs::create_dir_all(dest).map_err(|_| invalid("could not be unpacked"))?;
    for item in archive
        .entries()
        .map_err(|_| invalid("is not a valid archive"))?
    {
        let mut item = item.map_err(|_| invalid("is not a valid archive"))?;
        if item.header().entry_type() != tar::EntryType::Regular {
            return Err(invalid("contains something other than plain files"));
        }
        let name = item
            .path_bytes()
            .into_owned()
            .into_iter()
            .map(char::from)
            .collect::<String>();
        let Some(file) = entry.files.iter().find(|f| f.path == name) else {
            return Err(invalid("contains a file the index does not list"));
        };
        if !seen.insert(name.clone()) || item.header().size().ok() != Some(file.size) {
            return Err(invalid("does not match its index"));
        }
        let mut out =
            File::create(dest.join(&file.path)).map_err(|_| invalid("could not be unpacked"))?;
        let mut hasher = HashingWriter::new(&mut out);
        let written = copy_capped(&mut item, &mut hasher, file.size, &mut |_| ())
            .map_err(|_| invalid("does not match its index"))?;
        if written != file.size || hasher.finish() != file.sha256 {
            return Err(invalid("does not match its index"));
        }
    }
    if seen.len() != entry.files.len() {
        return Err(invalid("is missing files"));
    }
    Ok(())
}

pub(crate) struct HashingWriter<'a> {
    inner: &'a mut dyn Write,
    hasher: Sha256,
}

impl<'a> HashingWriter<'a> {
    pub(crate) fn new(inner: &'a mut dyn Write) -> Self {
        Self {
            inner,
            hasher: Sha256::new(),
        }
    }
    pub(crate) fn finish(self) -> String {
        hex(&self.hasher.finalize())
    }
}

impl Write for HashingWriter<'_> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let n = self.inner.write(buf)?;
        self.hasher.update(&buf[..n]);
        Ok(n)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "stage", rename_all = "snake_case")]
#[ts(export)]
pub enum PackProgress {
    CheckingIndex,
    Downloading {
        #[ts(type = "number")]
        done: u64,
        #[ts(type = "number")]
        total: u64,
    },
    Unpacking,
    Done,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct AvailablePack {
    pub name: String,
    pub version: String,
    #[ts(type = "number")]
    pub download_size: u64,
    pub installed_version: Option<String>,
}

fn fetch_index(
    transport: &dyn Transport,
    config: &PackConfig,
    app_version: &semver::Version,
) -> AppResult<Vec<PackEntry>> {
    let mut index = Vec::new();
    transport.fetch(&config.index_url, MAX_INDEX_BYTES, &mut index, &mut |_| ())?;
    let mut sig = Vec::new();
    transport.fetch(
        &format!("{}.sig", config.index_url),
        MAX_SIGNATURE_BYTES,
        &mut sig,
        &mut |_| (),
    )?;
    verify_index(&index, &sig, &config.public_key, app_version)
}

/// The exact version the app's bundled code expects (each pack matches one app-side bundle).
fn entry_for(entries: Vec<PackEntry>, name: &str, version: &str) -> AppResult<PackEntry> {
    entries
        .into_iter()
        .find(|e| e.name == name && e.version == version)
        .ok_or_else(|| {
            AppError::new(
                ErrorCode::NotFound,
                "no runtime pack is published for this version of KGPractica",
            )
        })
}

/// Reads the signed index to report the download size before the learner agrees.
pub fn check(
    transport: &dyn Transport,
    config: &PackConfig,
    runtimes_dir: &Path,
    name: &str,
    version: &str,
    app_version: &semver::Version,
) -> AppResult<AvailablePack> {
    let entry = entry_for(fetch_index(transport, config, app_version)?, name, version)?;
    Ok(AvailablePack {
        name: entry.name,
        version: entry.version,
        download_size: entry.size,
        installed_version: installed(runtimes_dir, name).map(|(p, _)| p.version),
    })
}

/// Downloads, verifies and installs a pack. On any failure nothing is installed.
/// Which pack to install, for which app.
#[derive(Debug, Clone, Copy)]
pub struct PackRequest<'a> {
    pub name: &'a str,
    /// The exact version the app's bundled code expects.
    pub version: &'a str,
    pub app_version: &'a semver::Version,
}

pub fn install(
    transport: &dyn Transport,
    config: &PackConfig,
    runtimes_dir: &Path,
    staging_dir: &Path,
    request: PackRequest<'_>,
    progress: &mut dyn FnMut(PackProgress),
) -> AppResult<InstalledPack> {
    let PackRequest {
        name,
        version,
        app_version,
    } = request;
    if !KNOWN_PACKS.contains(&name) || !valid_version(version) {
        return Err(AppError::new(
            ErrorCode::InvalidArgument,
            "unknown runtime pack",
        ));
    }
    progress(PackProgress::CheckingIndex);
    let entry = entry_for(fetch_index(transport, config, app_version)?, name, version)?;
    if let Some((pack, _)) = installed(runtimes_dir, name)
        && pack.version == entry.version
    {
        progress(PackProgress::Done);
        return Ok(pack);
    }

    let io_error =
        |_: io::Error| AppError::new(ErrorCode::Internal, "the runtime pack could not be saved");
    fs::create_dir_all(staging_dir).map_err(io_error)?;
    let id = uuid::Uuid::new_v4().simple().to_string();
    let archive_path = staging_dir.join(format!("pack-{id}.tar.zst"));
    let unpack_dir = staging_dir.join(format!("pack-{id}"));
    let result = (|| {
        let mut file = File::create(&archive_path).map_err(io_error)?;
        let mut hashing = HashingWriter::new(&mut file);
        let total = entry.size;
        let size = transport.fetch(&entry.url, entry.size, &mut hashing, &mut |done| {
            progress(PackProgress::Downloading { done, total })
        })?;
        let digest = hashing.finish();
        drop(file);
        if size != entry.size || digest != entry.sha256 {
            return Err(verification(
                "the runtime pack download does not match its signed hash; it was discarded",
            ));
        }
        progress(PackProgress::Unpacking);
        let reader = File::open(&archive_path).map_err(io_error)?;
        extract(io::BufReader::new(reader), &entry, &unpack_dir)?;
        let manifest = serde_json::to_vec_pretty(&entry).map_err(|_| {
            AppError::new(ErrorCode::Internal, "the runtime pack could not be saved")
        })?;
        fs::write(unpack_dir.join(PACK_MANIFEST), manifest).map_err(io_error)?;

        let pack_dir = runtimes_dir.join(name);
        let final_dir = pack_dir.join(&entry.version);
        fs::create_dir_all(&pack_dir).map_err(io_error)?;
        if final_dir.exists() {
            crate::fsutil::remove_tree(&final_dir).map_err(io_error)?;
        }
        fs::rename(&unpack_dir, &final_dir).map_err(io_error)?;
        // Older versions are app files, not learner data, so they can go.
        for old in fs::read_dir(&pack_dir).map_err(io_error)?.flatten() {
            if old.file_name().to_str() != Some(entry.version.as_str()) {
                let _ = crate::fsutil::remove_tree(&old.path());
            }
        }
        Ok(InstalledPack {
            name: entry.name.clone(),
            version: entry.version.clone(),
            files: entry.files.clone(),
        })
    })();
    let _ = fs::remove_file(&archive_path);
    if unpack_dir.exists() {
        let _ = crate::fsutil::remove_tree(&unpack_dir);
    }
    if result.is_ok() {
        progress(PackProgress::Done);
    }
    result
}

/// A file of an installed pack, for the asset protocol: `(bytes, content type)`.
pub fn pack_file(runtimes_dir: &Path, name: &str, file: &str) -> Option<(Vec<u8>, &'static str)> {
    let (pack, dir) = installed(runtimes_dir, name)?;
    let entry = pack.files.iter().find(|f| f.path == file)?;
    let bytes = fs::read(dir.join(&entry.path)).ok()?;
    if bytes.len() as u64 != entry.size {
        return None;
    }
    let mime = match file.rsplit_once('.').map(|(_, ext)| ext) {
        Some("wasm") => "application/wasm",
        Some("tar") => "application/x-tar",
        _ => "application/octet-stream",
    };
    Some((bytes, mime))
}

#[cfg(test)]
mod tests;
