//! Assessment sessions (ADR-0008): lookup, answers so far, and history. Answers are ordinary
//! attempts with `assessment_session_id` set, so they share the hash-chained log.

use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use kgpractica_domain::score::Score;

use crate::{Store, StoreResult};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct SessionRow {
    #[ts(type = "number")]
    pub id: i64,
    pub assessment_id: String,
    pub started_at: String,
    /// Effective limit after the accommodation multiplier; `None` = untimed.
    pub time_limit_seconds: Option<u32>,
    pub multiplier_percent: Option<u32>,
    #[ts(type = "number")]
    pub shuffle_seed: i64,
    /// `in_progress`, `submitted` or `expired`.
    pub status: String,
    pub finished_at: Option<String>,
    pub score: Option<Score>,
    /// Voided under ADR-0014: kept, but no longer counts.
    pub voided: bool,
}

/// The latest saved answer to one question of a session.
#[derive(Debug, Clone, PartialEq)]
pub struct SessionAnswer {
    pub activity_id: String,
    pub attempt_id: i64,
    pub needs_review: bool,
    /// The attempt's score, or its self-review score; `None` while awaiting self-review.
    pub score: Option<Score>,
    pub response: Value,
}

const SESSION_COLUMNS: &str =
    "s.id, s.assessment_id, s.started_at, s.time_limit_seconds, s.multiplier_percent,
     s.shuffle_seed, s.status, s.finished_at, s.score, s.max_score,
     EXISTS (SELECT 1 FROM assessment_voids v WHERE v.session_id = s.id)";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<SessionRow> {
    let score: Option<u32> = r.get(8)?;
    let max: Option<u32> = r.get(9)?;
    Ok(SessionRow {
        id: r.get(0)?,
        assessment_id: r.get(1)?,
        started_at: r.get(2)?,
        time_limit_seconds: r.get(3)?,
        multiplier_percent: r.get(4)?,
        shuffle_seed: r.get(5)?,
        status: r.get(6)?,
        finished_at: r.get(7)?,
        score: score.zip(max).map(|(s, m)| Score::new(s, m)),
        voided: r.get(10)?,
    })
}

impl Store {
    /// The session still in progress for a module, if any.
    pub fn in_progress_session(
        &self,
        content_id: &str,
        module_id: &str,
    ) -> StoreResult<Option<SessionRow>> {
        Ok(self
            .conn
            .query_row(
                &format!(
                    "SELECT {SESSION_COLUMNS} FROM assessment_sessions s
                     WHERE s.content_id = ?1 AND s.module_id = ?2 AND s.status = 'in_progress'
                     ORDER BY s.id DESC LIMIT 1"
                ),
                params![content_id, module_id],
                row,
            )
            .optional()?)
    }

    /// Every session of a module, oldest first (voided ones included and marked).
    pub fn sessions(&self, content_id: &str, module_id: &str) -> StoreResult<Vec<SessionRow>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {SESSION_COLUMNS} FROM assessment_sessions s
             WHERE s.content_id = ?1 AND s.module_id = ?2 ORDER BY s.id"
        ))?;
        Ok(stmt
            .query_map(params![content_id, module_id], row)?
            .collect::<Result<_, _>>()?)
    }

    pub fn session(&self, content_id: &str, session_id: i64) -> StoreResult<Option<SessionRow>> {
        Ok(self
            .conn
            .query_row(
                &format!(
                    "SELECT {SESSION_COLUMNS} FROM assessment_sessions s WHERE s.content_id = ?1 AND s.id = ?2"
                ),
                params![content_id, session_id],
                row,
            )
            .optional()?)
    }

    /// The latest answer to each question of a session, with self-review scores applied.
    pub fn session_answers(&self, session_id: i64) -> StoreResult<Vec<SessionAnswer>> {
        let mut stmt = self.conn.prepare(
            "SELECT a.activity_id, a.id, a.status, a.score, a.max_score, sr.score, sr.max_score, a.response_json
             FROM attempts a
             LEFT JOIN self_reviews sr ON sr.attempt_id = a.id
             WHERE a.assessment_session_id = ?1
               AND a.id = (SELECT MAX(b.id) FROM attempts b
                           WHERE b.assessment_session_id = ?1 AND b.activity_id = a.activity_id)
             ORDER BY a.id",
        )?;
        let rows = stmt.query_map([session_id], |r| {
            let status: String = r.get(2)?;
            let own: Option<(u32, u32)> =
                r.get::<_, Option<u32>>(3)?.zip(r.get::<_, Option<u32>>(4)?);
            let review: Option<(u32, u32)> =
                r.get::<_, Option<u32>>(5)?.zip(r.get::<_, Option<u32>>(6)?);
            let response: String = r.get(7)?;
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                status == "needs_review",
                review.or(own).map(|(s, m)| Score::new(s, m)),
                response,
            ))
        })?;
        rows.map(|r| {
            let (activity_id, attempt_id, needs_review, score, response) = r?;
            Ok(SessionAnswer {
                activity_id,
                attempt_id,
                needs_review,
                score,
                response: serde_json::from_str(&response)?,
            })
        })
        .collect()
    }

    /// Earned achievements of a course: `(id, earned_at)`, in the order earned.
    pub fn achievements(&self, content_id: &str) -> StoreResult<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT achievement_id, earned_at FROM achievements WHERE content_id = ?1 ORDER BY earned_at, rowid",
        )?;
        Ok(stmt
            .query_map([content_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use kgpractica_domain::params::DEFAULT_PARAMS as P;
    use kgpractica_domain::scoring::Response;

    use crate::Store;
    use crate::progress::{ActivityContext, AttemptInput, NewAssessment};

    const C: &str = "c";
    const T: &str = "2026-12-14T10:00:00Z";

    fn ctx(activity: &serde_json::Value) -> ActivityContext<'_> {
        ActivityContext {
            content_id: C,
            module_id: "m1",
            activity,
            module_xp: 100,
            module_activity_count: 2,
        }
    }

    fn input(response: Response, session: i64) -> AttemptInput {
        AttemptInput {
            response,
            hints_used: 0,
            started_at: T.into(),
            submitted_at: T.into(),
            local_date: "2026-12-14".into(),
            assessment_session_id: Some(session),
            runtime_meta: None,
        }
    }

    #[test]
    fn sessions_answers_and_history() {
        let mut s = Store::open_in_memory(T).unwrap();
        assert!(s.in_progress_session(C, "m1").unwrap().is_none());
        let id = s
            .start_assessment(&NewAssessment {
                content_id: C,
                module_id: "m1",
                assessment_id: "a1",
                started_at: T,
                time_limit_seconds: Some(900),
                multiplier_percent: Some(150),
                shuffle_seed: 7,
            })
            .unwrap();
        let open = s.in_progress_session(C, "m1").unwrap().unwrap();
        assert_eq!(
            (open.id, open.time_limit_seconds, open.multiplier_percent),
            (id, Some(900), Some(150))
        );

        let mc = json!({"id": "mc", "type": "multiple-choice", "version": 1,
                        "options": [{"id": "a"}, {"id": "b"}], "correct_option": "b"});
        let sa = json!({"id": "sa", "type": "short-answer", "version": 1,
                        "rubric": [{"id": "r1", "criterion": "x"}, {"id": "r2", "criterion": "y"}]});
        let choose = |x: &str| Response::Choice { selected: x.into() };
        s.submit_attempt(&ctx(&mc), &input(choose("a"), id), &P)
            .unwrap();
        s.submit_attempt(&ctx(&mc), &input(choose("b"), id), &P)
            .unwrap();
        let text = s
            .submit_attempt(
                &ctx(&sa),
                &input(Response::FreeText { text: "t".into() }, id),
                &P,
            )
            .unwrap();
        let answers = s.session_answers(id).unwrap();
        assert_eq!(answers.len(), 2, "latest answer per question");
        assert_eq!(answers[0].activity_id, "mc");
        assert_eq!(
            answers[0].response,
            json!({"kind": "choice", "selected": "b"})
        );
        assert_eq!(answers[0].score.map(|x| (x.score, x.max)), Some((1, 1)));
        assert!(answers[1].needs_review && answers[1].score.is_none());

        s.record_self_review(&ctx(&sa), text.attempt_id, &["r1".into()], T, &P)
            .unwrap();
        assert_eq!(
            s.session_answers(id).unwrap()[1]
                .score
                .map(|x| (x.score, x.max)),
            Some((1, 2))
        );

        s.finish_assessment(id, false, kgpractica_domain::score::Score::new(150, 200), T)
            .unwrap();
        assert!(s.in_progress_session(C, "m1").unwrap().is_none());
        let history = s.sessions(C, "m1").unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].status, "submitted");
        assert!(!history[0].voided);
        assert_eq!(
            s.session(C, id).unwrap().unwrap().score.map(|x| x.score),
            Some(150)
        );
        assert!(s.session("other", id).unwrap().is_none());
    }

    #[test]
    fn earned_achievements_in_order() {
        let mut s = Store::open_in_memory(T).unwrap();
        assert!(s.achievements(C).unwrap().is_empty());
        let mc = json!({"id": "mc", "type": "multiple-choice", "version": 1,
                        "options": [{"id": "a"}], "correct_option": "a"});
        let mut practice = input(
            Response::Choice {
                selected: "a".into(),
            },
            0,
        );
        practice.assessment_session_id = None;
        s.submit_attempt(&ctx(&mc), &practice, &P).unwrap();
        s.refresh_achievements(C, crate::progress::ModuleTotals::default(), T, &P)
            .unwrap();
        assert_eq!(
            s.achievements(C).unwrap(),
            vec![("first_steps".to_owned(), T.to_owned())]
        );
    }
}
