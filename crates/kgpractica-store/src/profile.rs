//! The learner's name and register number (migration 0005, ADR-0021). Validation happens in the
//! app service; the store keeps every version, newest last, and never changes or deletes one.

use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use ts_rs::TS;

use crate::{Store, StoreResult};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct StudentProfile {
    pub name: String,
    pub register_number: String,
    pub recorded_at: String,
}

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<StudentProfile> {
    Ok(StudentProfile {
        name: r.get(0)?,
        register_number: r.get(1)?,
        recorded_at: r.get(2)?,
    })
}

impl Store {
    /// The current details: the newest row, if setup has recorded any.
    pub fn student_profile(&self) -> StoreResult<Option<StudentProfile>> {
        Ok(self
            .conn
            .query_row(
                "SELECT name, register_number, recorded_at FROM student_profile
                 ORDER BY id DESC LIMIT 1",
                [],
                row,
            )
            .optional()?)
    }

    /// Every version, oldest first, for the trainer (corrections are visible).
    pub fn student_profile_history(&self) -> StoreResult<Vec<StudentProfile>> {
        let mut stmt = self.conn.prepare(
            "SELECT name, register_number, recorded_at FROM student_profile ORDER BY id",
        )?;
        let rows = stmt.query_map([], row)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Records the details as given (already validated). Unchanged details add no row.
    pub fn record_student_profile(
        &self,
        name: &str,
        register_number: &str,
        at: &str,
    ) -> StoreResult<StudentProfile> {
        if let Some(current) = self.student_profile()?
            && current.name == name
            && current.register_number == register_number
        {
            return Ok(current);
        }
        self.conn.execute(
            "INSERT INTO student_profile (name, register_number, recorded_at) VALUES (?1, ?2, ?3)",
            params![name, register_number, at],
        )?;
        Ok(StudentProfile {
            name: name.to_owned(),
            register_number: register_number.to_owned(),
            recorded_at: at.to_owned(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: &str = "2026-12-14T10:00:00Z";

    #[test]
    fn keeps_every_version_and_never_changes_one() {
        let store = Store::open_in_memory(NOW).unwrap();
        assert_eq!(store.student_profile().unwrap(), None);
        store
            .record_student_profile("Asha R", "711726UCS123", NOW)
            .unwrap();
        // The same details again add nothing.
        store
            .record_student_profile("Asha R", "711726UCS123", "2026-12-14T11:00:00Z")
            .unwrap();
        assert_eq!(store.student_profile_history().unwrap().len(), 1);
        let fixed = store
            .record_student_profile("Asha Ramesh", "711726UCS123", "2026-12-15T09:00:00Z")
            .unwrap();
        assert_eq!(store.student_profile().unwrap(), Some(fixed));
        let history = store.student_profile_history().unwrap();
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].name, "Asha R");
        assert!(
            store
                .conn
                .execute("UPDATE student_profile SET name = 'x'", [])
                .is_err()
        );
        assert!(
            store
                .conn
                .execute("DELETE FROM student_profile", [])
                .is_err()
        );
        assert!(
            store
                .record_student_profile("", "711726UCS123", NOW)
                .is_err(),
            "the table refuses an empty name"
        );
    }
}
