use std::collections::HashMap;
use std::sync::Mutex;

use ed25519_dalek::{Signer, SigningKey};
use serde_json::json;

use super::*;

const INDEX_URL: &str =
    "https://github.com/kgpractica/app/releases/download/runtime-packs/runtime-packs.json";
const PACK_URL: &str =
    "https://github.com/kgpractica/app/releases/download/runtime-packs/c-1.0.0.tar.zst";

fn key() -> SigningKey {
    // A throwaway test key; real packs are signed in the protected release environment.
    SigningKey::from_bytes(&[7u8; 32])
}

static APP: std::sync::LazyLock<semver::Version> = std::sync::LazyLock::new(app);

fn req(version: &str) -> PackRequest<'_> {
    PackRequest {
        name: "c",
        version,
        app_version: &APP,
    }
}

fn app() -> semver::Version {
    semver::Version::new(0, 1, 0)
}

fn config() -> PackConfig {
    let public = base64::engine::general_purpose::STANDARD.encode(key().verifying_key().to_bytes());
    PackConfig::parse(INDEX_URL, &public).unwrap()
}

fn sha(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

enum Item<'a> {
    File(&'a str, &'a [u8]),
    Symlink(&'a str),
    RawName(&'a [u8], &'a [u8]),
}

fn tar_zst(items: &[Item<'_>]) -> Vec<u8> {
    let mut builder = tar::Builder::new(Vec::new());
    for item in items {
        let mut header = tar::Header::new_gnu();
        match item {
            Item::File(name, data) => {
                header.set_size(data.len() as u64);
                header.set_entry_type(tar::EntryType::Regular);
                header.set_mode(0o644);
                builder.append_data(&mut header, name, *data).unwrap();
            }
            Item::Symlink(name) => {
                header.set_size(0);
                header.set_entry_type(tar::EntryType::Symlink);
                header.set_link_name("/etc/passwd").unwrap();
                builder.append_data(&mut header, name, &[][..]).unwrap();
            }
            Item::RawName(name, data) => {
                header.set_size(data.len() as u64);
                header.set_entry_type(tar::EntryType::Regular);
                let gnu = header.as_gnu_mut().unwrap();
                gnu.name[..name.len()].copy_from_slice(name);
                header.set_cksum();
                builder.append(&header, *data).unwrap();
            }
        }
    }
    let tar = builder.into_inner().unwrap();
    ruzstd::encoding::compress_to_vec(&tar[..], ruzstd::encoding::CompressionLevel::Fastest)
}

const V1: &str = "1.0.0";
const WASM: &[u8] = b"\0asm\x01\0\0\0compiler";
const TAR: &[u8] = b"sysroot headers";

fn files() -> Vec<PackFile> {
    vec![
        PackFile {
            path: "llvm.core.wasm".into(),
            size: WASM.len() as u64,
            sha256: sha(WASM),
        },
        PackFile {
            path: "llvm-resources.tar".into(),
            size: TAR.len() as u64,
            sha256: sha(TAR),
        },
    ]
}

fn entry(version: &str, archive: &[u8]) -> serde_json::Value {
    json!({
        "name": "c", "version": version, "minimum_app_version": "0.1.0",
        "url": PACK_URL, "size": archive.len(), "sha256": sha(archive), "files": files()
    })
}

fn signed(index: &serde_json::Value) -> (Vec<u8>, Vec<u8>) {
    let bytes = serde_json::to_vec(index).unwrap();
    let sig = base64::engine::general_purpose::STANDARD.encode(key().sign(&bytes).to_bytes());
    (bytes, sig.into_bytes())
}

#[derive(Default)]
struct Memory {
    files: Mutex<HashMap<String, Vec<u8>>>,
    fetched: Mutex<Vec<String>>,
}

impl Memory {
    fn with(index: &serde_json::Value, archive: &[u8]) -> Self {
        let (bytes, sig) = signed(index);
        let m = Self::default();
        m.put(INDEX_URL, bytes);
        m.put(&format!("{INDEX_URL}.sig"), sig);
        m.put(PACK_URL, archive.to_vec());
        m
    }
    fn put(&self, url: &str, bytes: Vec<u8>) {
        self.files.lock().unwrap().insert(url.to_owned(), bytes);
    }
}

impl Transport for Memory {
    fn fetch(
        &self,
        url: &str,
        max: u64,
        sink: &mut dyn Write,
        progress: &mut dyn FnMut(u64),
    ) -> AppResult<u64> {
        self.fetched.lock().unwrap().push(url.to_owned());
        let data = self
            .files
            .lock()
            .unwrap()
            .get(url)
            .cloned()
            .ok_or_else(|| AppError::new(ErrorCode::NotFound, "missing"))?;
        copy_capped(&mut &data[..], sink, max, progress)
            .map_err(|_| verification("the download is larger than expected"))
    }
}

fn good_archive() -> Vec<u8> {
    tar_zst(&[
        Item::File("llvm.core.wasm", WASM),
        Item::File("llvm-resources.tar", TAR),
    ])
}

fn dirs() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let tmp = tempfile::tempdir().unwrap();
    let runtimes = tmp.path().join("runtimes");
    let staging = tmp.path().join("staging");
    fs::create_dir_all(&runtimes).unwrap();
    (tmp, runtimes, staging)
}

#[test]
fn only_https_github_release_hosts_are_allowed() {
    assert!(download_url_allowed(PACK_URL));
    assert!(download_url_allowed(
        "https://objects.githubusercontent.com/x"
    ));
    for url in [
        "http://github.com/x",
        "https://evil.example/x",
        "https://github.com.evil.example/x",
        "https://user@github.com/x",
        "https://github.com:8443/x",
        "file:///etc/passwd",
    ] {
        assert!(!download_url_allowed(url), "{url}");
    }
}

#[test]
fn config_needs_an_allowed_url_and_a_valid_key() {
    let public = base64::engine::general_purpose::STANDARD.encode(key().verifying_key().to_bytes());
    assert!(PackConfig::parse(INDEX_URL, &public).is_some());
    assert!(PackConfig::parse("https://evil.example/i.json", &public).is_none());
    assert!(PackConfig::parse(INDEX_URL, "not base64!").is_none());
    assert!(PackConfig::parse(INDEX_URL, "AAAA").is_none());
}

#[test]
fn index_signature_and_contents_are_verified() {
    let archive = good_archive();
    let index = json!({"schema_version": 1, "packs": [entry("1.0.0", &archive)]});
    let (bytes, sig) = signed(&index);
    let key = config().public_key;
    assert_eq!(verify_index(&bytes, &sig, &key, &app()).unwrap().len(), 1);

    let mut tampered = bytes.clone();
    let last = tampered.len() - 2;
    tampered[last] ^= 1;
    assert_eq!(
        verify_index(&tampered, &sig, &key, &app())
            .unwrap_err()
            .code,
        ErrorCode::VerificationFailed
    );
    let other = SigningKey::from_bytes(&[9u8; 32]).verifying_key();
    assert!(
        verify_index(&bytes, &sig, &other, &app()).is_err(),
        "wrong key"
    );
    assert!(verify_index(&bytes, b"garbage", &key, &app()).is_err());

    let bad = |e: serde_json::Value| {
        let (b, s) = signed(&json!({"schema_version": 1, "packs": [e]}));
        verify_index(&b, &s, &key, &app())
    };
    let mut e = entry("1.0.0", &archive);
    e["url"] = json!("https://evil.example/c.tar.zst");
    assert!(bad(e).is_err(), "download host");
    let mut e = entry("1.0.0", &archive);
    e["name"] = json!("java");
    assert!(bad(e).is_err(), "unknown pack");
    let mut e = entry("1.0.0", &archive);
    e["files"][0]["path"] = json!("../escape");
    assert!(bad(e).is_err(), "file name");
    let mut e = entry("../1.0.0", &archive);
    e["version"] = json!("../1");
    assert!(bad(e).is_err(), "version");
    let mut e = entry("1.0.0", &archive);
    e["extra"] = json!(true);
    assert!(bad(e).is_err(), "unknown field");
    let mut e = entry("2.0.0", &archive);
    e["minimum_app_version"] = json!("9.0.0");
    assert!(bad(e).unwrap().is_empty(), "needs a newer app: left out");
    let (b, s) = signed(&json!({"schema_version": 2, "packs": []}));
    assert!(verify_index(&b, &s, &key, &app()).is_err());
}

#[test]
fn installs_a_verified_pack_and_serves_its_files() {
    let (_tmp, runtimes, staging) = dirs();
    let archive = good_archive();
    let memory = Memory::with(
        &json!({"schema_version": 1, "packs": [entry("1.0.0", &archive)]}),
        &archive,
    );
    let mut stages = Vec::new();
    let pack = install(&memory, &config(), &runtimes, &staging, req(V1), &mut |p| {
        stages.push(p)
    })
    .unwrap();
    assert_eq!(pack.version, "1.0.0");
    assert_eq!(stages.first(), Some(&PackProgress::CheckingIndex));
    assert!(
        stages
            .iter()
            .any(|s| matches!(s, PackProgress::Downloading { .. }))
    );
    assert_eq!(stages.last(), Some(&PackProgress::Done));
    assert!(runtimes.join("c/1.0.0/pack.json").is_file());
    assert_eq!(
        fs::read_dir(&staging).unwrap().count(),
        0,
        "staging is cleaned up"
    );

    let (bytes, mime) = pack_file(&runtimes, "c", "llvm.core.wasm").unwrap();
    assert_eq!((bytes.as_slice(), mime), (WASM, "application/wasm"));
    assert_eq!(
        pack_file(&runtimes, "c", "llvm-resources.tar").unwrap().1,
        "application/x-tar"
    );
    assert!(pack_file(&runtimes, "c", "pack.json").is_none());
    assert!(pack_file(&runtimes, "c", "../../progress.db").is_none());
    assert!(pack_file(&runtimes, "java", "x").is_none());

    // Already installed: only the index is fetched.
    memory.fetched.lock().unwrap().clear();
    install(
        &memory,
        &config(),
        &runtimes,
        &staging,
        req(V1),
        &mut |_| (),
    )
    .unwrap();
    assert!(
        !memory
            .fetched
            .lock()
            .unwrap()
            .contains(&PACK_URL.to_owned())
    );

    let available = check(&memory, &config(), &runtimes, "c", V1, &app()).unwrap();
    assert_eq!(available.installed_version.as_deref(), Some("1.0.0"));
    assert_eq!(available.download_size, archive.len() as u64);
}

#[test]
fn a_tampered_download_is_discarded() {
    let (_tmp, runtimes, staging) = dirs();
    let archive = good_archive();
    let memory = Memory::with(
        &json!({"schema_version": 1, "packs": [entry("1.0.0", &archive)]}),
        &archive,
    );
    let mut evil = archive.clone();
    let last = evil.len() - 1;
    evil[last] ^= 0xff;
    memory.put(PACK_URL, evil);
    let err = install(
        &memory,
        &config(),
        &runtimes,
        &staging,
        req(V1),
        &mut |_| (),
    )
    .unwrap_err();
    assert_eq!(err.code, ErrorCode::VerificationFailed);
    assert!(installed(&runtimes, "c").is_none());
    assert_eq!(fs::read_dir(&staging).unwrap().count(), 0);

    memory.put(PACK_URL, [archive.clone(), vec![0u8; 10]].concat());
    assert_eq!(
        install(
            &memory,
            &config(),
            &runtimes,
            &staging,
            req(V1),
            &mut |_| ()
        )
        .unwrap_err()
        .code,
        ErrorCode::VerificationFailed,
        "longer than the signed size"
    );
}

#[test]
fn unpacking_accepts_only_the_listed_plain_files() {
    let cases: Vec<(&str, Vec<u8>)> = vec![
        (
            "symlink",
            tar_zst(&[
                Item::File("llvm.core.wasm", WASM),
                Item::Symlink("llvm-resources.tar"),
            ]),
        ),
        (
            "unlisted file",
            tar_zst(&[
                Item::File("llvm.core.wasm", WASM),
                Item::File("llvm-resources.tar", TAR),
                Item::File("run.sh", b"x"),
            ]),
        ),
        (
            "missing file",
            tar_zst(&[Item::File("llvm.core.wasm", WASM)]),
        ),
        (
            "wrong content",
            tar_zst(&[
                Item::File("llvm.core.wasm", b"\0asm\x01\0\0\0COMPILER"),
                Item::File("llvm-resources.tar", TAR),
            ]),
        ),
        (
            "traversal",
            tar_zst(&[
                Item::RawName(b"../llvm.core.wasm", WASM),
                Item::File("llvm-resources.tar", TAR),
            ]),
        ),
        (
            "duplicate",
            tar_zst(&[
                Item::File("llvm.core.wasm", WASM),
                Item::File("llvm.core.wasm", WASM),
                Item::File("llvm-resources.tar", TAR),
            ]),
        ),
        ("not zstd", b"plain bytes".to_vec()),
    ];
    for (what, archive) in cases {
        let tmp = tempfile::tempdir().unwrap();
        let e: PackEntry = serde_json::from_value(entry("1.0.0", &archive)).unwrap();
        let err = extract(&archive[..], &e, &tmp.path().join("out")).unwrap_err();
        assert_eq!(err.code, ErrorCode::VerificationFailed, "{what}");
        assert!(
            !tmp.path().join("llvm.core.wasm").exists(),
            "{what}: nothing written outside"
        );
    }
}

#[test]
fn an_update_replaces_the_old_version() {
    let (_tmp, runtimes, staging) = dirs();
    let archive = good_archive();
    let v1 = Memory::with(
        &json!({"schema_version": 1, "packs": [entry("1.0.0", &archive)]}),
        &archive,
    );
    install(&v1, &config(), &runtimes, &staging, req(V1), &mut |_| ()).unwrap();
    let v2 = Memory::with(
        &json!({"schema_version": 1, "packs": [entry("1.0.0", &archive), entry("1.1.0", &archive)]}),
        &archive,
    );
    install(
        &v2,
        &config(),
        &runtimes,
        &staging,
        req("1.1.0"),
        &mut |_| (),
    )
    .unwrap();
    assert_eq!(installed(&runtimes, "c").unwrap().0.version, "1.1.0");
    assert!(!runtimes.join("c/1.0.0").exists());
}

#[test]
fn an_incomplete_install_is_ignored() {
    let (_tmp, runtimes, _staging) = dirs();
    fs::create_dir_all(runtimes.join("c/1.0.0")).unwrap();
    fs::write(runtimes.join("c/1.0.0/llvm.core.wasm"), WASM).unwrap();
    assert!(installed(&runtimes, "c").is_none(), "no pack.json");
    let e: PackEntry = serde_json::from_value(entry("1.0.0", b"x")).unwrap();
    fs::write(
        runtimes.join("c/1.0.0/pack.json"),
        serde_json::to_vec(&e).unwrap(),
    )
    .unwrap();
    assert!(
        installed(&runtimes, "c").is_none(),
        "a listed file is missing"
    );
}

#[test]
fn installs_exactly_the_version_the_app_needs() {
    let (_tmp, runtimes, staging) = dirs();
    let archive = good_archive();
    let memory = Memory::with(
        &json!({"schema_version": 1, "packs": [entry("1.0.0", &archive)]}),
        &archive,
    );
    let err = install(
        &memory,
        &config(),
        &runtimes,
        &staging,
        req("2.0.0"),
        &mut |_| (),
    )
    .unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);
    let err = install(
        &memory,
        &config(),
        &runtimes,
        &staging,
        req("../x"),
        &mut |_| (),
    )
    .unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidArgument);
}

/// A pack built and signed by `scripts/runtime-pack.mjs` (Node) installs here (Rust): the
/// archive format, hashes and signature agree across both sides.
#[test]
fn installs_a_pack_built_by_the_release_script() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../test-fixtures/runtime-packs");
    let read = |name: &str| fs::read(dir.join(name)).unwrap();
    let memory = Memory::default();
    memory.put(INDEX_URL, read("runtime-packs.json"));
    memory.put(&format!("{INDEX_URL}.sig"), read("runtime-packs.json.sig"));
    memory.put(PACK_URL, read("c-1.0.0.tar.zst"));
    let (_tmp, runtimes, staging) = dirs();
    let pack = install(
        &memory,
        &config(),
        &runtimes,
        &staging,
        req(V1),
        &mut |_| (),
    )
    .unwrap();
    assert_eq!(pack.files.len(), 2);
    let (wasm, _) = pack_file(&runtimes, "c", "llvm.core.wasm").unwrap();
    assert_eq!(wasm, b"\0asm\x01\0\0\0node-built pack");
}
