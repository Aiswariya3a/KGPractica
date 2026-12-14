//! Read-only access to installed course content for the lesson UI. The course is validated
//! again when first opened in a session (content on disk could have changed since install);
//! the validated model is then cached.

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use kgpractica_content::limits;
use kgpractica_content::loader::{app_version, load_course};
use kgpractica_content::model::CourseModel;
use kgpractica_content::path_safe;
use kgpractica_store::Store;

use crate::error::{AppError, AppResult, ErrorCode};
use crate::state::AppPaths;

#[derive(Default)]
pub struct ModelCache {
    models: Mutex<HashMap<String, Arc<CourseModel>>>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct ModuleSummary {
    pub id: String,
    pub title: String,
    pub description: String,
    pub order: u32,
    pub estimated_minutes: u32,
    pub difficulty: String,
    pub learning_objectives: Vec<String>,
    pub prerequisites: Vec<String>,
    pub activity_count: u32,
    /// Course-relative lesson file, so lessons can link to each other.
    pub lesson_file: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct CourseOutline {
    pub content_id: String,
    pub title: String,
    pub description: String,
    /// In course order.
    pub modules: Vec<ModuleSummary>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct Lesson {
    pub content_id: String,
    pub module_id: String,
    pub title: String,
    pub markdown: String,
    /// Course-relative path of the lesson file, for resolving relative links.
    pub lesson_file: String,
    /// SQL datasets available to `sql trace` blocks.
    pub datasets: Vec<String>,
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::InvalidArgument, message)
}

pub(crate) fn check_id(id: &str, what: &str) -> AppResult<()> {
    let ok = !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_');
    if ok {
        Ok(())
    } else {
        Err(invalid(format!("{what} is not valid")))
    }
}

/// Directory of an installed course's current content clone.
pub fn content_root(store: &Store, paths: &AppPaths, content_id: &str) -> AppResult<PathBuf> {
    check_id(content_id, "the course id")?;
    let course = store
        .installed_course(content_id)?
        .ok_or_else(|| AppError::new(ErrorCode::NotFound, "that course is not installed"))?;
    Ok(paths.courses_dir.join(content_id).join(course.content_dir))
}

impl ModelCache {
    /// Drops a cached model so the next use re-reads and re-validates the content.
    pub fn forget(&self, content_id: &str) {
        if let Ok(mut models) = self.models.lock() {
            models.remove(content_id);
        }
    }

    /// The validated model, loading and validating on first use.
    pub fn get(
        &self,
        store: &Mutex<Store>,
        paths: &AppPaths,
        content_id: &str,
    ) -> AppResult<Arc<CourseModel>> {
        if let Some(model) = self
            .models
            .lock()
            .ok()
            .and_then(|m| m.get(content_id).cloned())
        {
            return Ok(model);
        }
        let root = {
            let store = store.lock().map_err(|_| {
                AppError::new(ErrorCode::Internal, "the progress store is unavailable")
            })?;
            content_root(&store, paths, content_id)?
        };
        let outcome = load_course(&root, &app_version());
        let model = outcome.model.ok_or_else(|| {
            let first = outcome
                .diagnostics
                .diagnostics
                .iter()
                .find(|d| d.severity == kgpractica_content::diagnostics::Severity::Error);
            AppError::new(
                ErrorCode::ContentInvalid,
                format!(
                    "the installed course files no longer pass validation{}",
                    first
                        .map(|d| format!(": {}", d.message))
                        .unwrap_or_default()
                ),
            )
        })?;
        let model = Arc::new(model);
        if let Ok(mut cache) = self.models.lock() {
            cache.insert(content_id.to_owned(), model.clone());
        }
        Ok(model)
    }
}

pub fn outline(model: &CourseModel) -> CourseOutline {
    let mut modules: Vec<ModuleSummary> = model
        .modules
        .iter()
        .map(|m| ModuleSummary {
            id: m.descriptor.id.clone(),
            title: m.descriptor.title.clone(),
            description: m.descriptor.description.clone(),
            order: m.descriptor.order,
            estimated_minutes: m.descriptor.estimated_minutes,
            difficulty: m.descriptor.difficulty.clone(),
            learning_objectives: m.descriptor.learning_objectives.clone(),
            prerequisites: m.descriptor.prerequisites.clone(),
            activity_count: m.activities.len() as u32,
            lesson_file: m.lesson_file.clone(),
        })
        .collect();
    modules.sort_by_key(|m| m.order);
    CourseOutline {
        content_id: model.manifest.content_id.clone(),
        title: model.course.title.clone(),
        description: model.course.description.clone(),
        modules,
    }
}

pub(crate) fn module<'a>(
    model: &'a CourseModel,
    module_id: &str,
) -> AppResult<&'a kgpractica_content::model::Module> {
    check_id(module_id, "the module id")?;
    model
        .modules
        .iter()
        .find(|m| m.descriptor.id == module_id)
        .ok_or_else(|| {
            AppError::new(
                ErrorCode::NotFound,
                "that module does not exist in this course",
            )
        })
}

pub fn lesson(model: &CourseModel, module_id: &str) -> AppResult<Lesson> {
    let m = module(model, module_id)?;
    Ok(Lesson {
        content_id: model.manifest.content_id.clone(),
        module_id: m.descriptor.id.clone(),
        title: m.descriptor.title.clone(),
        markdown: m.lesson_markdown.clone(),
        lesson_file: m.lesson_file.clone(),
        datasets: m.datasets.clone(),
    })
}

/// `visualizations/<id>.json` of a module (ADR-0016). Validated at load time.
pub fn visualization_data(model: &CourseModel, module_id: &str, viz_id: &str) -> AppResult<Value> {
    let m = module(model, module_id)?;
    check_id(viz_id, "the visualization id")?;
    let rel = path_safe::join(&m.dir, &format!("visualizations/{viz_id}.json"))
        .map_err(|e| invalid(e.to_string()))?;
    let path = path_safe::resolve(&model.root, &rel)
        .map_err(|_| AppError::new(ErrorCode::NotFound, "visualization data not found"))?;
    let bytes = read_limited(&path, limits::MAX_VIZ_DATA_BYTES)?;
    serde_json::from_slice(&bytes).map_err(|_| {
        AppError::new(
            ErrorCode::ContentInvalid,
            "the visualization data is not valid JSON",
        )
    })
}

/// A module's SQL dataset script (`datasets/<name>.sql`), run by the SQL runtime worker into a
/// fresh in-memory database. It is data for the sandbox, never executed natively.
pub fn dataset(model: &CourseModel, module_id: &str, name: &str) -> AppResult<String> {
    let m = module(model, module_id)?;
    check_id(name, "the dataset name")?;
    if !m.datasets.iter().any(|d| d == name) {
        return Err(AppError::new(
            ErrorCode::NotFound,
            "this module has no dataset with that name",
        ));
    }
    let rel = path_safe::join(&m.dir, &format!("datasets/{name}.sql"))
        .map_err(|e| invalid(e.to_string()))?;
    let path = path_safe::resolve(&model.root, &rel)
        .map_err(|_| AppError::new(ErrorCode::NotFound, "the dataset was not found"))?;
    let bytes = read_limited(&path, limits::MAX_DATASET_BYTES)?;
    String::from_utf8(bytes)
        .map_err(|_| AppError::new(ErrorCode::ContentInvalid, "the dataset is not UTF-8 text"))
}

/// A Markdown or plain-text transcript (course-relative path).
pub fn text_asset(model: &CourseModel, rel: &str) -> AppResult<String> {
    let ext = rel
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    if ext != "md" && ext != "txt" {
        return Err(invalid("only .md and .txt transcripts can be shown"));
    }
    let path = path_safe::resolve(&model.root, rel)
        .map_err(|_| AppError::new(ErrorCode::NotFound, "the transcript was not found"))?;
    let bytes = read_limited(&path, limits::MAX_TEXT_ASSET_BYTES)?;
    String::from_utf8(bytes).map_err(|_| {
        AppError::new(
            ErrorCode::ContentInvalid,
            "the transcript is not UTF-8 text",
        )
    })
}

fn read_limited(path: &std::path::Path, max: u64) -> AppResult<Vec<u8>> {
    let meta =
        fs::metadata(path).map_err(|_| AppError::new(ErrorCode::NotFound, "file not found"))?;
    if meta.len() > max {
        return Err(AppError::new(
            ErrorCode::ContentInvalid,
            "the file is larger than allowed",
        ));
    }
    fs::read(path).map_err(|_| AppError::new(ErrorCode::NotFound, "file could not be read"))
}

/// An `https` URL safe to hand to the system browser: no credentials, a host, bounded length.
pub fn check_external_url(url: &str) -> AppResult<&str> {
    let ok = url.len() <= 2048
        && url.starts_with("https://")
        && !url.chars().any(|c| c.is_control() || c.is_whitespace())
        && {
            let authority = url["https://".len()..]
                .split(['/', '?', '#'])
                .next()
                .unwrap_or_default();
            !authority.is_empty() && !authority.contains('@') && !authority.starts_with('.')
        };
    if ok {
        Ok(url)
    } else {
        Err(invalid("only https:// web addresses can be opened"))
    }
}

/// Embed URL for an allowlisted provider (ADR-0017). The id format is checked strictly.
pub fn embed_url(provider: &str, id: &str) -> AppResult<String> {
    match provider {
        "youtube"
            if id.len() == 11
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') =>
        {
            Ok(format!("https://www.youtube-nocookie.com/embed/{id}?rel=0"))
        }
        "vimeo" if !id.is_empty() && id.len() <= 12 && id.bytes().all(|b| b.is_ascii_digit()) => {
            Ok(format!("https://player.vimeo.com/video/{id}?dnt=1"))
        }
        _ => Err(invalid("unsupported video provider or video id")),
    }
}

/// Hosts the video window may navigate to.
pub fn embed_host_allowed(host: &str) -> bool {
    matches!(
        host,
        "www.youtube-nocookie.com" | "youtube-nocookie.com" | "player.vimeo.com"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn fixture() -> CourseModel {
        let root =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../test-fixtures/courses/valid-full");
        load_course(&root, &app_version())
            .model
            .expect("fixture is valid")
    }

    #[test]
    fn outline_and_lesson() {
        let model = fixture();
        let o = outline(&model);
        assert_eq!(o.modules.len(), 2);
        assert!(o.modules.windows(2).all(|w| w[0].order <= w[1].order));
        let l = lesson(&model, &o.modules[0].id).unwrap();
        assert!(!l.markdown.is_empty());
        assert_eq!(
            lesson(&model, "nope").unwrap_err().code,
            ErrorCode::NotFound
        );
        assert_eq!(
            lesson(&model, "../x").unwrap_err().code,
            ErrorCode::InvalidArgument
        );
    }

    #[test]
    fn visualization_and_transcripts() {
        let model = fixture();
        let data = visualization_data(&model, "m1-basics", "stack-demo").unwrap();
        assert!(data.get("steps").is_some());
        assert_eq!(
            visualization_data(&model, "m1-basics", "missing")
                .unwrap_err()
                .code,
            ErrorCode::NotFound
        );
        assert_eq!(
            visualization_data(&model, "m1-basics", "../../manifest")
                .unwrap_err()
                .code,
            ErrorCode::InvalidArgument
        );
        assert!(
            !text_asset(&model, "assets/transcripts/intro.md")
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            text_asset(&model, "manifest.json").unwrap_err().code,
            ErrorCode::InvalidArgument
        );
        assert_eq!(
            text_asset(&model, "../secret.md").unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn external_urls() {
        for ok in ["https://docs.python.org/3/", "https://example.org/a?b=c#d"] {
            assert!(check_external_url(ok).is_ok(), "{ok}");
        }
        for bad in [
            "http://example.org",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "https://user:pw@example.org/",
            "https://",
            "https:// example.org",
            "https://example.org/\nx",
            "ms-settings:",
        ] {
            assert!(check_external_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn embeds() {
        assert_eq!(
            embed_url("youtube", "dQw4w9WgXcQ").unwrap(),
            "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0"
        );
        assert_eq!(
            embed_url("vimeo", "76979871").unwrap(),
            "https://player.vimeo.com/video/76979871?dnt=1"
        );
        for (p, id) in [
            ("youtube", "short"),
            ("youtube", "dQw4w9WgXc/"),
            ("vimeo", "abc"),
            ("dailymotion", "x1"),
        ] {
            assert!(embed_url(p, id).is_err(), "{p} {id}");
        }
        assert!(embed_host_allowed("player.vimeo.com"));
        assert!(!embed_host_allowed("www.youtube.com"));
    }
}
