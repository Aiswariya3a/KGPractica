//! Placement test results (ADR-0026): one per course, never changed.

use rusqlite::{OptionalExtension, params};

use crate::Store;
use crate::error::StoreResult;

/// A stored placement result.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlacementRecord {
    pub taken_at: String,
    /// The module the learner starts at; `None` when every module was placed out.
    pub placed_module: Option<String>,
    /// JSON: `[{ "module", "activity", "correct" }]`.
    pub answers: String,
}

impl Store {
    pub fn placement(&self, content_id: &str) -> StoreResult<Option<PlacementRecord>> {
        Ok(self
            .conn
            .query_row(
                "SELECT taken_at, placed_module, answers FROM placements WHERE content_id = ?1",
                params![content_id],
                |r| {
                    Ok(PlacementRecord {
                        taken_at: r.get(0)?,
                        placed_module: r.get(1)?,
                        answers: r.get(2)?,
                    })
                },
            )
            .optional()?)
    }

    /// Records the result. Returns `false`, changing nothing, when the course already has one.
    pub fn record_placement(
        &self,
        content_id: &str,
        record: &PlacementRecord,
    ) -> StoreResult<bool> {
        let changed = self.conn.execute(
            "INSERT INTO placements (content_id, taken_at, placed_module, answers)
             VALUES (?1, ?2, ?3, ?4) ON CONFLICT (content_id) DO NOTHING",
            params![
                content_id,
                record.taken_at,
                record.placed_module,
                record.answers
            ],
        )?;
        Ok(changed == 1)
    }
}

#[cfg(test)]
mod tests {
    use super::PlacementRecord;
    use crate::Store;

    const NOW: &str = "2026-12-14T10:00:00Z";

    #[test]
    fn a_placement_is_recorded_once_and_never_changed() {
        let store = Store::open_in_memory(NOW).unwrap();
        assert_eq!(store.placement("c").unwrap(), None);
        let first = PlacementRecord {
            taken_at: NOW.into(),
            placed_module: Some("m2".into()),
            answers: r#"[{"module":"m1","activity":"a","correct":true}]"#.into(),
        };
        assert!(store.record_placement("c", &first).unwrap());
        let second = PlacementRecord {
            placed_module: None,
            ..first.clone()
        };
        assert!(!store.record_placement("c", &second).unwrap());
        assert_eq!(store.placement("c").unwrap(), Some(first));
        assert!(
            store
                .conn
                .execute("UPDATE placements SET placed_module = NULL", [])
                .is_err()
        );
        assert!(store.conn.execute("DELETE FROM placements", []).is_err());
    }
}
