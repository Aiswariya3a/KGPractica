//! Course packages (ADR-0023): the third-party Python packages a course lists in
//! `requirements.txt`, such as Flask.
//!
//! Nothing is installed with pip and nothing runs on the learner's computer. Each package is a
//! wheel (a zip of Python files) that is downloaded, checked, stored, and later loaded only into
//! the sandboxed WebAssembly Python that runs course and learner code (ADR-0015).
//!
//! - A pure-Python wheel (`…-py3-none-any.whl`) comes from PyPI and must match one of the
//!   `--hash=sha256:` values the trainer pinned.
//! - A package with compiled code (MarkupSafe, for example) can only run if Pyodide builds it for
//!   WebAssembly. It comes from the Pyodide CDN for the bundled Pyodide version and must match the
//!   hash in Pyodide's own package list, which ships inside the app. Pyodide's version is used,
//!   whatever the pin says, because it is the one that works in the sandbox.
//!
//! Downloads happen only when the learner sets up the course or asks for them. A failed
//! download discards everything, and the course's learning still works offline without them.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ts_rs::TS;

use kgpractica_content::requirements::{
    self, MAX_REQUIREMENTS_BYTES, REQUIREMENTS_FILE, Requirement, is_pure_wheel,
};

use crate::error::{AppError, AppResult, ErrorCode};
use crate::services::runtime_packs::{HashingWriter, Transport};

/// Where packages may come from (every redirect included).
pub const PACKAGE_HOSTS: &[&str] = &["pypi.org", "files.pythonhosted.org", "cdn.jsdelivr.net"];

const MIB: u64 = 1024 * 1024;
const MAX_INDEX_BYTES: u64 = 8 * MIB;
pub const MAX_WHEEL_BYTES: u64 = 40 * MIB;
pub const MAX_TOTAL_BYTES: u64 = 200 * MIB;
/// Written last: a folder without it is incomplete and ignored.
const MANIFEST: &str = "packages.json";

/// The bundled Pyodide's version and package list (from `build.rs`).
const PYODIDE_VERSION: &str = env!("KGPRACTICA_PYODIDE_VERSION");
const PYODIDE_LOCK: &str = include_str!(concat!(env!("OUT_DIR"), "/pyodide-lock.json"));

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum PackageSource {
    Pypi,
    Pyodide,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct InstalledPackage {
    pub name: String,
    pub version: String,
    /// The wheel's file name, served to the Python worker.
    pub file: String,
    pub sha256: String,
    #[ts(type = "number")]
    pub size: u64,
    pub source: PackageSource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Manifest {
    /// SHA-256 of the `requirements.txt` these packages were installed for.
    requirements_sha256: String,
    packages: Vec<InstalledPackage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct PackagesStatus {
    /// The course lists packages.
    pub needed: bool,
    /// Installed for the course's current `requirements.txt`.
    pub ready: bool,
    /// What is installed, possibly for an earlier `requirements.txt`.
    pub packages: Vec<InstalledPackage>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "stage", rename_all = "snake_case")]
#[ts(export)]
pub enum PackagesProgress {
    Checking,
    Downloading {
        name: String,
        index: u32,
        count: u32,
    },
    Done,
}

/// A package to download.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Planned {
    name: String,
    version: String,
    file: String,
    url: String,
    sha256: String,
    source: PackageSource,
}

fn packages_error(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::ContentInvalid, message)
}

fn verification(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::VerificationFailed, message)
}

fn io_error(_: io::Error) -> AppError {
    AppError::new(
        ErrorCode::Internal,
        "the course packages could not be saved",
    )
}

fn safe_content_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 100
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        && !id.starts_with(['-', '_'])
}

/// A wheel file name as PyPI and Pyodide publish them: no folders, no surprises.
fn safe_file_name(name: &str) -> bool {
    name.ends_with(".whl")
        && name.len() <= 200
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '+'))
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// The course's `requirements.txt`, if it has one.
fn read_requirements(content_root: &Path) -> AppResult<Option<String>> {
    let path = content_root.join(REQUIREMENTS_FILE);
    let Ok(meta) = fs::metadata(&path) else {
        return Ok(None);
    };
    if !meta.is_file() || meta.len() > MAX_REQUIREMENTS_BYTES {
        return Err(packages_error("the course's package list is too large"));
    }
    let text = fs::read_to_string(&path)
        .map_err(|_| packages_error("the course's package list could not be read"))?;
    Ok(Some(text))
}

fn parse(text: &str) -> AppResult<Vec<Requirement>> {
    requirements::parse(text).map_err(|errors| {
        let first = &errors[0];
        packages_error(format!(
            "the course's package list has a problem on line {}: {}. Tell your trainer.",
            first.line, first.message
        ))
    })
}

fn manifest(packages_dir: &Path, content_id: &str) -> Option<Manifest> {
    if !safe_content_id(content_id) {
        return None;
    }
    let text = fs::read_to_string(packages_dir.join(content_id).join(MANIFEST)).ok()?;
    serde_json::from_str(&text).ok()
}

/// What the course needs and what is installed. Works offline.
pub fn status(
    content_root: &Path,
    packages_dir: &Path,
    content_id: &str,
) -> AppResult<PackagesStatus> {
    let text = read_requirements(content_root)?;
    let installed = manifest(packages_dir, content_id);
    let needed = match &text {
        Some(t) => !parse(t)?.is_empty(),
        None => false,
    };
    let ready = !needed
        || (installed.as_ref()).is_some_and(|m| {
            text.as_deref()
                .is_some_and(|t| m.requirements_sha256 == sha256_hex(t.as_bytes()))
        });
    Ok(PackagesStatus {
        needed,
        ready,
        packages: installed.map(|m| m.packages).unwrap_or_default(),
    })
}

#[derive(Deserialize)]
struct PypiRelease {
    urls: Vec<PypiFile>,
}

#[derive(Deserialize)]
struct PypiFile {
    filename: String,
    url: String,
    packagetype: String,
    digests: BTreeMap<String, String>,
}

#[derive(Deserialize)]
struct PyodideLock {
    packages: BTreeMap<String, PyodidePackage>,
}

#[derive(Deserialize)]
struct PyodidePackage {
    version: String,
    file_name: String,
    sha256: String,
}

fn pyodide_lock() -> BTreeMap<String, PyodidePackage> {
    serde_json::from_str::<PyodideLock>(PYODIDE_LOCK)
        .map(|l| l.packages)
        .unwrap_or_default()
}

fn fetch_small(transport: &dyn Transport, url: &str) -> AppResult<Vec<u8>> {
    let mut body = Vec::new();
    transport.fetch(url, MAX_INDEX_BYTES, &mut body, &mut |_| ())?;
    Ok(body)
}

/// Finds the file to download for each requirement.
fn plan(transport: &dyn Transport, requirements: &[Requirement]) -> AppResult<Vec<Planned>> {
    let lock = pyodide_lock();
    let mut out = Vec::new();
    for req in requirements {
        let release = match fetch_small(
            transport,
            &format!("https://pypi.org/pypi/{}/{}/json", req.name, req.version),
        ) {
            Ok(body) => Some(serde_json::from_slice::<PypiRelease>(&body).map_err(|_| {
                AppError::new(
                    ErrorCode::Network,
                    "PyPI sent an answer KGPractica can't read",
                )
            })?),
            Err(e) if e.code == ErrorCode::NotFound => None,
            Err(e) => return Err(e),
        };
        let pure: Vec<&PypiFile> = release
            .iter()
            .flat_map(|r| &r.urls)
            .filter(|f| f.packagetype == "bdist_wheel" && is_pure_wheel(&f.filename))
            .collect();
        let pinned = pure.iter().find(|f| {
            f.digests
                .get("sha256")
                .is_some_and(|d| req.hashes.contains(&d.to_ascii_lowercase()))
        });
        if let Some(file) = pinned {
            if !safe_file_name(&file.filename) {
                return Err(verification("PyPI listed a file with an unexpected name"));
            }
            out.push(Planned {
                name: req.name.clone(),
                version: req.version.clone(),
                file: file.filename.clone(),
                url: file.url.clone(),
                sha256: file.digests["sha256"].to_ascii_lowercase(),
                source: PackageSource::Pypi,
            });
        } else if let Some(built) = lock.get(&req.name).filter(|p| !is_pure_wheel(&p.file_name))
            && !PYODIDE_VERSION.is_empty()
            && safe_file_name(&built.file_name)
        {
            out.push(Planned {
                name: req.name.clone(),
                version: built.version.clone(),
                file: built.file_name.clone(),
                url: format!(
                    "https://cdn.jsdelivr.net/pyodide/v{PYODIDE_VERSION}/full/{}",
                    built.file_name
                ),
                sha256: built.sha256.to_ascii_lowercase(),
                source: PackageSource::Pyodide,
            });
        } else if !pure.is_empty() {
            return Err(verification(format!(
                "`{}=={}` on PyPI does not match the hash in the course's package list. Tell your trainer.",
                req.name, req.version
            )));
        } else {
            return Err(packages_error(format!(
                "`{}=={}` can't run in KGPractica: it has no pure-Python version, and none is built for the sandbox. Tell your trainer.",
                req.name, req.version
            )));
        }
    }
    Ok(out)
}

/// Downloads, checks and stores the course's packages, replacing any earlier set. Uses the
/// network: call only when the learner sets up the course or asks.
pub fn install(
    transport: &dyn Transport,
    content_root: &Path,
    packages_dir: &Path,
    staging_dir: &Path,
    content_id: &str,
    progress: &mut dyn FnMut(PackagesProgress),
) -> AppResult<PackagesStatus> {
    if !safe_content_id(content_id) {
        return Err(AppError::new(ErrorCode::InvalidArgument, "unknown course"));
    }
    progress(PackagesProgress::Checking);
    let Some(text) = read_requirements(content_root)? else {
        progress(PackagesProgress::Done);
        return status(content_root, packages_dir, content_id);
    };
    let planned = plan(transport, &parse(&text)?)?;

    fs::create_dir_all(staging_dir).map_err(io_error)?;
    let unpack = staging_dir.join(format!("packages-{}", uuid::Uuid::new_v4().simple()));
    let result = (|| -> AppResult<Vec<InstalledPackage>> {
        fs::create_dir_all(&unpack).map_err(io_error)?;
        let mut total = 0;
        let mut installed = Vec::new();
        let count = planned.len() as u32;
        for (i, p) in planned.iter().enumerate() {
            progress(PackagesProgress::Downloading {
                name: p.name.clone(),
                index: i as u32 + 1,
                count,
            });
            let mut file = File::create(unpack.join(&p.file)).map_err(io_error)?;
            let mut hashing = HashingWriter::new(&mut file);
            let size = transport.fetch(&p.url, MAX_WHEEL_BYTES, &mut hashing, &mut |_| ())?;
            if hashing.finish() != p.sha256 {
                return Err(verification(format!(
                    "the download of `{}` does not match its hash; it was discarded",
                    p.name
                )));
            }
            total += size;
            if total > MAX_TOTAL_BYTES {
                return Err(verification(
                    "the course's packages are larger than allowed",
                ));
            }
            installed.push(InstalledPackage {
                name: p.name.clone(),
                version: p.version.clone(),
                file: p.file.clone(),
                sha256: p.sha256.clone(),
                size,
                source: p.source.clone(),
            });
        }
        let manifest = Manifest {
            requirements_sha256: sha256_hex(text.as_bytes()),
            packages: installed.clone(),
        };
        let bytes = serde_json::to_vec_pretty(&manifest).map_err(|_| {
            AppError::new(
                ErrorCode::Internal,
                "the course packages could not be saved",
            )
        })?;
        fs::write(unpack.join(MANIFEST), bytes).map_err(io_error)?;
        fs::create_dir_all(packages_dir).map_err(io_error)?;
        let final_dir = packages_dir.join(content_id);
        // Packages are app files, not learner data, so an earlier set can go.
        if final_dir.exists() {
            crate::fsutil::remove_tree(&final_dir).map_err(io_error)?;
        }
        fs::rename(&unpack, &final_dir).map_err(io_error)?;
        Ok(installed)
    })();
    if unpack.exists() {
        let _ = crate::fsutil::remove_tree(&unpack);
    }
    result?;
    progress(PackagesProgress::Done);
    status(content_root, packages_dir, content_id)
}

/// A stored wheel, for the asset protocol: only files the manifest lists, unchanged.
pub fn package_file(packages_dir: &Path, content_id: &str, file: &str) -> Option<Vec<u8>> {
    let manifest = manifest(packages_dir, content_id)?;
    let entry = manifest.packages.iter().find(|p| p.file == file)?;
    if !safe_file_name(file) {
        return None;
    }
    let path: PathBuf = packages_dir.join(content_id).join(file);
    let bytes = fs::read(path).ok()?;
    (bytes.len() as u64 == entry.size && sha256_hex(&bytes) == entry.sha256).then_some(bytes)
}

#[cfg(test)]
mod tests;
