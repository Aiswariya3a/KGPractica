use crate::{Store, StoreResult};

pub struct Observation {
    pub module: String,
    pub activity: String,
    pub version: u32,
    pub passed: bool,
}

impl Store {
    pub fn practice_evidence(&self, course: &str, after: i64) -> StoreResult<Vec<Observation>> {
        let mut stmt = self.conn.prepare(
            "SELECT module_id, activity_id, activity_version, passed FROM
        (SELECT id,module_id,activity_id,activity_version,passed FROM attempts a
        WHERE content_id=? AND id>? AND assessment_session_id IS NULL AND status='scored'
        AND hints_used=0 AND NOT EXISTS (SELECT 1 FROM attempt_voids WHERE attempt_id=a.id)
        ORDER BY id DESC LIMIT 512) ORDER BY id",
        )?;
        Ok(stmt
            .query_map((course, after), |r| {
                Ok(Observation {
                    module: r.get(0)?,
                    activity: r.get(1)?,
                    version: r.get(2)?,
                    passed: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?)
    }
    pub fn evidence_cutoff(&self) -> StoreResult<i64> {
        Ok(self
            .conn
            .query_row("SELECT coalesce(max(id),0) FROM attempts", [], |r| r.get(0))?)
    }
}
