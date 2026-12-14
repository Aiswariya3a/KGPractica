//! The learner's fork of each course (migration 0003, ADR-0011).

use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use ts_rs::TS;

use crate::{Store, StoreResult};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ForkRecord {
    pub owner: String,
    pub repo: String,
    pub html_url: String,
    pub default_branch: String,
    pub linked_at: String,
}

impl Store {
    pub fn fork(&self, content_id: &str) -> StoreResult<Option<ForkRecord>> {
        Ok(self
            .conn
            .query_row(
                "SELECT owner, repo, html_url, default_branch, linked_at FROM forks WHERE content_id = ?1",
                [content_id],
                |r| {
                    Ok(ForkRecord {
                        owner: r.get(0)?,
                        repo: r.get(1)?,
                        html_url: r.get(2)?,
                        default_branch: r.get(3)?,
                        linked_at: r.get(4)?,
                    })
                },
            )
            .optional()?)
    }

    pub fn set_fork(&self, content_id: &str, fork: &ForkRecord) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO forks (content_id, owner, repo, html_url, default_branch, linked_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT (content_id) DO UPDATE SET owner = excluded.owner, repo = excluded.repo,
                html_url = excluded.html_url, default_branch = excluded.default_branch,
                linked_at = excluded.linked_at",
            params![
                content_id,
                fork.owner,
                fork.repo,
                fork.html_url,
                fork.default_branch,
                fork.linked_at
            ],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn forks_are_recorded_per_course_and_never_deleted() {
        let store = Store::open_in_memory("2026-12-14T10:00:00Z").unwrap();
        assert_eq!(store.fork("c").unwrap(), None);
        let fork = ForkRecord {
            owner: "ada".into(),
            repo: "python-basics".into(),
            html_url: "https://github.com/ada/python-basics".into(),
            default_branch: "main".into(),
            linked_at: "2026-12-14T10:00:00Z".into(),
        };
        store.set_fork("c", &fork).unwrap();
        assert_eq!(store.fork("c").unwrap(), Some(fork.clone()));
        let moved = ForkRecord {
            owner: "ada2".into(),
            ..fork
        };
        store.set_fork("c", &moved).unwrap();
        assert_eq!(store.fork("c").unwrap().unwrap().owner, "ada2");
        let err = store
            .conn()
            .execute("DELETE FROM forks", [])
            .unwrap_err()
            .to_string();
        assert!(err.contains("never deleted"), "{err}");
    }
}
