use std::collections::HashMap;
use std::io::Write;
use std::sync::Mutex;

use super::*;

/// Serves fixed bytes per URL and records what was fetched.
#[derive(Default)]
struct Memory {
    files: HashMap<String, Vec<u8>>,
    fetched: Mutex<Vec<String>>,
}

impl Transport for Memory {
    fn fetch(
        &self,
        url: &str,
        max: u64,
        sink: &mut dyn Write,
        _progress: &mut dyn FnMut(u64),
    ) -> AppResult<u64> {
        self.fetched.lock().unwrap().push(url.to_owned());
        let data = self
            .files
            .get(url)
            .ok_or_else(|| AppError::new(ErrorCode::NotFound, "missing"))?;
        if data.len() as u64 > max {
            return Err(verification("too large"));
        }
        sink.write_all(data).unwrap();
        Ok(data.len() as u64)
    }
}

const FLASK_WHEEL: &[u8] = b"pretend flask wheel";
const FLASK_URL: &str = "https://files.pythonhosted.org/packages/flask-3.1.3-py3-none-any.whl";

fn release(file: &str, url: &str, bytes: &[u8]) -> Vec<u8> {
    serde_json::to_vec(&serde_json::json!({
        "urls": [
            {"filename": "flask-3.1.3.tar.gz", "url": "https://files.pythonhosted.org/x.tar.gz",
             "packagetype": "sdist", "digests": {"sha256": "00"}},
            {"filename": file, "url": url, "packagetype": "bdist_wheel",
             "digests": {"sha256": sha256_hex(bytes)}}
        ]
    }))
    .unwrap()
}

struct Course {
    dir: tempfile::TempDir,
}

impl Course {
    fn new(requirements: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("content")).unwrap();
        fs::write(dir.path().join("content/requirements.txt"), requirements).unwrap();
        Self { dir }
    }
    fn root(&self) -> PathBuf {
        self.dir.path().join("content")
    }
    fn packages(&self) -> PathBuf {
        self.dir.path().join("packages")
    }
    fn install(&self, transport: &Memory) -> AppResult<PackagesStatus> {
        install(
            transport,
            &self.root(),
            &self.packages(),
            &self.dir.path().join("staging"),
            "flask-course",
            &mut |_| (),
        )
    }
}

fn flask_requirements(bytes: &[u8]) -> String {
    format!(
        "flask==3.1.3 \\\n    --hash=sha256:{}\ncolorama==0.4.6 ; platform_system == \"Windows\" --hash=sha256:{}\n",
        sha256_hex(bytes),
        "c".repeat(64)
    )
}

fn pypi_with_flask() -> Memory {
    let mut m = Memory::default();
    m.files.insert(
        "https://pypi.org/pypi/flask/3.1.3/json".into(),
        release("flask-3.1.3-py3-none-any.whl", FLASK_URL, FLASK_WHEEL),
    );
    m.files.insert(FLASK_URL.into(), FLASK_WHEEL.to_vec());
    m
}

#[test]
fn installs_pinned_pure_wheels_and_serves_only_them() {
    let course = Course::new(&flask_requirements(FLASK_WHEEL));
    let before = status(&course.root(), &course.packages(), "flask-course").unwrap();
    assert!(before.needed && !before.ready);

    let pypi = pypi_with_flask();
    let after = course.install(&pypi).unwrap();
    assert!(after.ready);
    assert_eq!(
        after.packages.len(),
        1,
        "colorama is for Windows, not the sandbox"
    );
    assert_eq!(after.packages[0].file, "flask-3.1.3-py3-none-any.whl");
    assert_eq!(after.packages[0].source, PackageSource::Pypi);
    assert_eq!(
        package_file(
            &course.packages(),
            "flask-course",
            "flask-3.1.3-py3-none-any.whl"
        )
        .unwrap(),
        FLASK_WHEEL
    );
    for bad in ["packages.json", "../x.whl", "other.whl"] {
        assert!(
            package_file(&course.packages(), "flask-course", bad).is_none(),
            "{bad}"
        );
    }
    // A changed requirements.txt (a course update) needs a new download.
    fs::write(course.root().join("requirements.txt"), "# nothing\n").unwrap();
    let changed = status(&course.root(), &course.packages(), "flask-course").unwrap();
    assert!(!changed.needed && changed.ready);
}

#[test]
fn a_wheel_that_does_not_match_the_pinned_hash_is_refused() {
    // The trainer pinned another file's hash.
    let course = Course::new(&flask_requirements(b"a different wheel"));
    let err = course.install(&pypi_with_flask()).unwrap_err();
    assert_eq!(err.code, ErrorCode::VerificationFailed);
    assert!(
        err.message.contains("does not match the hash"),
        "{}",
        err.message
    );
    assert!(!course.packages().join("flask-course").exists());

    // PyPI's listing matches, but the file served differs: discarded, nothing stored.
    let course = Course::new(&flask_requirements(FLASK_WHEEL));
    let mut tampered = pypi_with_flask();
    tampered
        .files
        .insert(FLASK_URL.into(), b"tampered".to_vec());
    let err = course.install(&tampered).unwrap_err();
    assert_eq!(err.code, ErrorCode::VerificationFailed);
    assert!(!course.packages().join("flask-course").exists());
}

#[test]
fn packages_without_a_pure_wheel_are_explained() {
    let hash = "d".repeat(64);
    let course = Course::new(&format!("numpy-ish==1.0 --hash=sha256:{hash}\n"));
    let mut m = Memory::default();
    m.files.insert(
        "https://pypi.org/pypi/numpy-ish/1.0/json".into(),
        serde_json::to_vec(&serde_json::json!({"urls": [
            {"filename": "numpy_ish-1.0-cp314-cp314-win_amd64.whl", "url": "https://files.pythonhosted.org/n.whl",
             "packagetype": "bdist_wheel", "digests": {"sha256": hash}}
        ]}))
        .unwrap(),
    );
    let err = course.install(&m).unwrap_err();
    assert!(
        err.message.contains("can't run in KGPractica"),
        "{}",
        err.message
    );
}

#[test]
fn a_broken_package_list_is_reported_with_its_line() {
    let course = Course::new("flask==3.1.3\n");
    let err = status(&course.root(), &course.packages(), "flask-course").unwrap_err();
    assert!(err.message.contains("line 1"), "{}", err.message);
    let none = tempfile::tempdir().unwrap();
    let s = status(none.path(), &course.packages(), "flask-course").unwrap();
    assert!(!s.needed && s.ready);
}

#[test]
fn only_package_hosts_are_reachable() {
    use crate::services::runtime_packs::url_allowed;
    for ok in [
        "https://pypi.org/pypi/flask/3.1.3/json",
        "https://files.pythonhosted.org/packages/a/b/flask.whl",
        "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/markupsafe.whl",
    ] {
        assert!(url_allowed(ok, PACKAGE_HOSTS), "{ok}");
    }
    for bad in [
        "http://pypi.org/x",
        "https://evil.example/x",
        "https://pypi.org.evil.example/x",
        "https://user@pypi.org/x",
    ] {
        assert!(!url_allowed(bad, PACKAGE_HOSTS), "{bad}");
    }
}

#[test]
fn compiled_packages_come_from_pyodides_build() {
    // MarkupSafe has compiled code; the sandbox can run Pyodide's WebAssembly build of it.
    let lock = pyodide_lock();
    let Some(built) = lock.get("markupsafe") else {
        // Only without `npm install` (no bundled Pyodide list); the app build always has it.
        eprintln!("skipped: the Pyodide package list is not embedded in this build");
        return;
    };
    let course = Course::new(&format!(
        "MarkupSafe==3.0.2 --hash=sha256:{}\n",
        "e".repeat(64)
    ));
    let url = format!(
        "https://cdn.jsdelivr.net/pyodide/v{PYODIDE_VERSION}/full/{}",
        built.file_name
    );
    let mut m = Memory::default();
    m.files.insert(
        "https://pypi.org/pypi/markupsafe/3.0.2/json".into(),
        serde_json::to_vec(&serde_json::json!({"urls": []})).unwrap(),
    );
    // A stand-in for Pyodide's file: its hash must match Pyodide's list, so it is refused.
    m.files.insert(url.clone(), b"not pyodide's file".to_vec());
    let err = course.install(&m).unwrap_err();
    assert_eq!(err.code, ErrorCode::VerificationFailed);
    assert!(
        m.fetched.lock().unwrap().contains(&url),
        "fetched from the Pyodide CDN"
    );
}
