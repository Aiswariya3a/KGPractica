//! Installed courses (ADR-0011 content clones) and the activities they define.

use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use ts_rs::TS;

use crate::{Store, StoreError, StoreResult};

/// One installed course, as stored and as shown in the UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct InstalledCourse {
    pub content_id: String,
    pub title: String,
    /// Display URL, e.g. `https://github.com/owner/repo`.
    pub source_url: String,
    pub ref_name: String,
    pub commit_sha: String,
    pub content_version: String,
    pub installed_at: String,
    pub updated_at: String,
    /// Content directory name under the course folder (not a full path).
    #[serde(skip)]
    #[ts(skip)]
    pub content_dir: String,
}

/// An activity defined by installed content.
pub struct ActivityRow<'a> {
    pub activity_id: &'a str,
    pub version: u32,
    pub module_id: &'a str,
    pub activity_type: &'a str,
}

const COLUMNS: &str = "content_id, title, source_url, ref_name, commit_sha, content_version, installed_at, updated_at, content_dir";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<InstalledCourse> {
    Ok(InstalledCourse {
        content_id: r.get(0)?,
        title: r.get(1)?,
        source_url: r.get(2)?,
        ref_name: r.get(3)?,
        commit_sha: r.get(4)?,
        content_version: r.get(5)?,
        installed_at: r.get(6)?,
        updated_at: r.get(7)?,
        content_dir: r.get(8)?,
    })
}

impl Store {
    /// Records a newly installed course and its activities. Fails if the course is already
    /// installed (content updates are a separate, explicit flow: Phase 9).
    pub fn record_installation(
        &mut self,
        course: &InstalledCourse,
        activities: &[ActivityRow<'_>],
    ) -> StoreResult<()> {
        let tx = self.conn.transaction()?;
        let exists: bool = tx.query_row(
            "SELECT EXISTS (SELECT 1 FROM course_installations WHERE content_id = ?1)",
            [&course.content_id],
            |r| r.get(0),
        )?;
        if exists {
            return Err(StoreError::Invalid(format!(
                "the course `{}` is already installed",
                course.content_id
            )));
        }
        tx.execute(
            &format!("INSERT INTO course_installations ({COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)"),
            params![
                course.content_id,
                course.title,
                course.source_url,
                course.ref_name,
                course.commit_sha,
                course.content_version,
                course.installed_at,
                course.updated_at,
                course.content_dir
            ],
        )?;
        for a in activities {
            tx.execute(
                "INSERT INTO activities (content_id, activity_id, version, module_id, activity_type)
                 VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING",
                params![course.content_id, a.activity_id, a.version, a.module_id, a.activity_type],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn installed_courses(&self) -> StoreResult<Vec<InstalledCourse>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLUMNS} FROM course_installations ORDER BY installed_at, content_id"
        ))?;
        Ok(stmt.query_map([], row)?.collect::<Result<_, _>>()?)
    }

    pub fn installed_course(&self, content_id: &str) -> StoreResult<Option<InstalledCourse>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM course_installations WHERE content_id = ?1"),
                [content_id],
                row,
            )
            .optional()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const T: &str = "2026-12-13T10:00:00Z";

    fn course(id: &str) -> InstalledCourse {
        InstalledCourse {
            content_id: id.into(),
            title: "Python".into(),
            source_url: "https://github.com/o/r".into(),
            ref_name: "v1.0.0".into(),
            commit_sha: "a".repeat(40),
            content_version: "1.0.0".into(),
            installed_at: T.into(),
            updated_at: T.into(),
            content_dir: "content-aaaaaaaaaaaa".into(),
        }
    }

    #[test]
    fn install_once_and_list() {
        let mut s = Store::open_in_memory(T).unwrap();
        let acts = [ActivityRow {
            activity_id: "mc-1",
            version: 1,
            module_id: "m1",
            activity_type: "multiple-choice",
        }];
        s.record_installation(&course("py"), &acts).unwrap();
        assert!(s.record_installation(&course("py"), &acts).is_err());
        s.record_installation(&course("sql"), &[]).unwrap();
        let ids: Vec<String> = s
            .installed_courses()
            .unwrap()
            .into_iter()
            .map(|c| c.content_id)
            .collect();
        assert_eq!(ids, vec!["py", "sql"]);
        assert_eq!(
            s.installed_course("py").unwrap().unwrap().content_dir,
            "content-aaaaaaaaaaaa"
        );
        assert_eq!(s.installed_course("nope").unwrap(), None);
        let n: u32 = s
            .conn()
            .query_row("SELECT COUNT(*) FROM activities", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1);
    }
}
