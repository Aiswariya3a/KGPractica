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

/// One installed version of a course's content.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ContentVersion {
    pub commit_sha: String,
    pub ref_name: String,
    pub content_version: String,
    /// Directory name under the course folder.
    #[serde(skip)]
    #[ts(skip)]
    pub content_dir: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SwitchKind {
    Update,
    Rollback,
}

impl Store {
    /// The version installed before the current one, kept for rollback.
    pub fn previous_version(&self, content_id: &str) -> StoreResult<Option<ContentVersion>> {
        Ok(self
            .conn
            .query_row(
                "SELECT previous_commit_sha, previous_ref_name, previous_content_version, previous_content_dir
                 FROM course_installations WHERE content_id = ?1 AND previous_commit_sha IS NOT NULL",
                [content_id],
                |r| {
                    Ok(ContentVersion {
                        commit_sha: r.get(0)?,
                        ref_name: r.get(1)?,
                        content_version: r.get(2)?,
                        content_dir: r.get(3)?,
                    })
                },
            )
            .optional()?)
    }

    /// Makes `to` the current content and keeps the current one as `previous`, in one
    /// transaction. Activities missing from `activities` are marked retired (their attempts and
    /// XP stay); activities present are active. Progress rows are never touched.
    pub fn switch_content(
        &mut self,
        content_id: &str,
        to: &ContentVersion,
        title: &str,
        activities: &[ActivityRow<'_>],
        kind: SwitchKind,
        at: &str,
    ) -> StoreResult<InstalledCourse> {
        let tx = self.conn.transaction()?;
        let current = tx
            .query_row(
                &format!("SELECT {COLUMNS} FROM course_installations WHERE content_id = ?1"),
                [content_id],
                row,
            )
            .optional()?
            .ok_or_else(|| StoreError::NotFound(format!("course {content_id}")))?;
        tx.execute(
            "UPDATE course_installations SET
                 title = ?2, ref_name = ?3, commit_sha = ?4, content_version = ?5, content_dir = ?6,
                 updated_at = ?7,
                 previous_commit_sha = ?8, previous_ref_name = ?9, previous_content_version = ?10,
                 previous_content_dir = ?11
             WHERE content_id = ?1",
            params![
                content_id,
                title,
                to.ref_name,
                to.commit_sha,
                to.content_version,
                to.content_dir,
                at,
                current.commit_sha,
                current.ref_name,
                current.content_version,
                current.content_dir
            ],
        )?;
        tx.execute(
            "UPDATE activities SET retired = 1 WHERE content_id = ?1",
            [content_id],
        )?;
        for a in activities {
            tx.execute(
                "INSERT INTO activities (content_id, activity_id, version, module_id, activity_type, retired)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0)
                 ON CONFLICT (content_id, activity_id, version)
                 DO UPDATE SET retired = 0, module_id = excluded.module_id, activity_type = excluded.activity_type",
                params![content_id, a.activity_id, a.version, a.module_id, a.activity_type],
            )?;
        }
        tx.execute(
            "INSERT INTO content_updates (content_id, kind, from_commit, to_commit, from_version, to_version, at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                content_id,
                match kind {
                    SwitchKind::Update => "update",
                    SwitchKind::Rollback => "rollback",
                },
                current.commit_sha,
                to.commit_sha,
                current.content_version,
                to.content_version,
                at
            ],
        )?;
        tx.commit()?;
        self.installed_course(content_id)?
            .ok_or_else(|| StoreError::NotFound(format!("course {content_id}")))
    }

    /// Activities of the current content version that are retired: `(module_id, activity_id)`.
    pub fn retired_activities(&self, content_id: &str) -> StoreResult<Vec<(String, String, u32)>> {
        let mut stmt = self.conn.prepare(
            "SELECT module_id, activity_id, version FROM activities
             WHERE content_id = ?1 AND retired = 1 ORDER BY module_id, activity_id, version",
        )?;
        Ok(stmt
            .query_map([content_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<Result<_, _>>()?)
    }

    /// Whether any assessment of the course is still open.
    pub fn has_open_assessment(&self, content_id: &str) -> StoreResult<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM assessment_sessions WHERE content_id = ?1 AND status = 'in_progress')",
            [content_id],
            |r| r.get(0),
        )?)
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

    #[test]
    fn switches_versions_keeps_previous_and_never_touches_progress() {
        let mut store = Store::open_in_memory(T).unwrap();
        let v1 = [
            ActivityRow {
                activity_id: "a",
                version: 1,
                module_id: "m",
                activity_type: "multiple-choice",
            },
            ActivityRow {
                activity_id: "b",
                version: 1,
                module_id: "m",
                activity_type: "multiple-choice",
            },
        ];
        store.record_installation(&course("py"), &v1).unwrap();
        store
            .append_log_event("py", "attempt", T, serde_json::json!({"activity": "b"}))
            .unwrap();
        assert!(store.previous_version("py").unwrap().is_none());

        // v2: `a` gets a new version, `b` is removed, `c` is new.
        let v2 = [
            ActivityRow {
                activity_id: "a",
                version: 2,
                module_id: "m",
                activity_type: "multiple-choice",
            },
            ActivityRow {
                activity_id: "c",
                version: 1,
                module_id: "m",
                activity_type: "multiple-choice",
            },
        ];
        let to = ContentVersion {
            commit_sha: "b".repeat(40),
            ref_name: "v2.0.0".into(),
            content_version: "2.0.0".into(),
            content_dir: "content-bbbbbbbbbbbb".into(),
        };
        let after = store
            .switch_content("py", &to, "Python 2", &v2, SwitchKind::Update, T)
            .unwrap();
        assert_eq!(
            (after.commit_sha.as_str(), after.title.as_str()),
            (to.commit_sha.as_str(), "Python 2")
        );
        let previous = store.previous_version("py").unwrap().unwrap();
        assert_eq!(previous.content_dir, course("py").content_dir);
        assert_eq!(
            store.retired_activities("py").unwrap(),
            vec![
                ("m".to_owned(), "a".to_owned(), 1),
                ("m".to_owned(), "b".to_owned(), 1)
            ]
        );
        assert_eq!(
            store.attempt_log("py").unwrap().len(),
            1,
            "progress untouched"
        );

        // Rolling back restores v1 and keeps v2 as the previous version.
        let back = store
            .switch_content("py", &previous, "Python", &v1, SwitchKind::Rollback, T)
            .unwrap();
        assert_eq!(back.commit_sha, course("py").commit_sha);
        assert_eq!(
            store.previous_version("py").unwrap().unwrap().commit_sha,
            to.commit_sha
        );
        assert_eq!(
            store.retired_activities("py").unwrap(),
            vec![
                ("m".to_owned(), "a".to_owned(), 2),
                ("m".to_owned(), "c".to_owned(), 1)
            ]
        );
        let log: i64 = store
            .conn
            .query_row("SELECT COUNT(*) FROM content_updates", [], |r| r.get(0))
            .unwrap();
        assert_eq!(log, 2);
        assert!(
            store
                .conn
                .execute("DELETE FROM content_updates", [])
                .is_err()
        );
        assert!(!store.has_open_assessment("py").unwrap());
    }
}
