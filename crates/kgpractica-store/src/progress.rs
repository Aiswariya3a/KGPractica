//! Progress service: scores and persists attempts, appends the hash-chained attempt log, and
//! awards XP (ADR-0007), each in one transaction. Renderers never write progress directly.
//!
//! Policies applied here (documented in ARCHITECTURE §7):
//! - XP history is per activity id across content versions, so a version bump after a content
//!   update does not let the same activity award XP again.
//! - Attempts inside an assessment session award no activity XP; assessments count towards
//!   completion and mastery instead.
//! - Attempts voided under ADR-0014 are left out of XP history; XP frozen under ADR-0014 is
//!   left out of totals. Neither is deleted.

use rusqlite::{OptionalExtension, Transaction, params};
use serde::Serialize;
use serde_json::{Value, json};
use ts_rs::TS;

use kgpractica_domain::achievements::{self, AchievementId, ProgressCounts};
use kgpractica_domain::hashchain::{self, ChainError, ChainEvent};
use kgpractica_domain::mastery;
use kgpractica_domain::params::Params;
use kgpractica_domain::score::Score;
use kgpractica_domain::scoring::{self, AttemptStatus, ItemFeedback, Response};
use kgpractica_domain::xp::{self, AttemptFacts, XpAward, XpReason};

use crate::{Store, StoreError, StoreResult};

/// The validated activity and its module, from the installed course model.
pub struct ActivityContext<'a> {
    pub content_id: &'a str,
    pub module_id: &'a str,
    /// Validated activity JSON (includes `id`, `type`, `version`).
    pub activity: &'a Value,
    /// The module's `xp_reward` and number of activities, for the equal split.
    pub module_xp: u32,
    pub module_activity_count: usize,
}

impl ActivityContext<'_> {
    fn activity_id(&self) -> &str {
        self.activity
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
    }
    fn activity_version(&self) -> u32 {
        self.activity
            .get("version")
            .and_then(Value::as_u64)
            .unwrap_or(1) as u32
    }
}

pub struct AttemptInput {
    pub response: Response,
    pub hints_used: u32,
    /// RFC 3339 UTC timestamps.
    pub started_at: String,
    pub submitted_at: String,
    /// Learner's local calendar date (YYYY-MM-DD), for learning-day achievements.
    pub local_date: String,
    pub assessment_session_id: Option<i64>,
    pub runtime_meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct AttemptOutcome {
    #[ts(type = "number")]
    pub attempt_id: i64,
    pub status: AttemptStatus,
    pub score: Option<Score>,
    pub passed: bool,
    pub feedback: Vec<ItemFeedback>,
    pub xp_awarded: Vec<XpAward>,
    pub activity_mastered: bool,
}

/// A new assessment session (ADR-0008).
#[derive(Debug, Clone, Copy)]
pub struct NewAssessment<'a> {
    pub content_id: &'a str,
    pub module_id: &'a str,
    pub assessment_id: &'a str,
    pub started_at: &'a str,
    /// Effective limit after the accommodation multiplier; `None` = untimed.
    pub time_limit_seconds: Option<u32>,
    pub multiplier_percent: Option<u32>,
    pub shuffle_seed: i64,
}

/// A learner's practice progress on one activity (non-voided practice attempts only).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct ActivityProgress {
    pub activity_id: String,
    pub attempts: u32,
    pub passed: bool,
    pub mastered: bool,
    /// Best score so far, self-reviews included.
    pub best_score: Option<Score>,
    /// The latest attempt still waiting for its rubric self-review, if any.
    #[ts(type = "number | null")]
    pub awaiting_review: Option<i64>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ModuleTotals {
    pub completed: u32,
    pub mastered: u32,
    pub total: u32,
}

pub(crate) fn now_event(
    tx: &Transaction<'_>,
    content_id: &str,
    event_type: &str,
    at: &str,
    activity: Option<(&str, u32)>,
    payload: Value,
) -> StoreResult<ChainEvent> {
    let previous = last_event(tx, content_id)?;
    let event = hashchain::next_event(previous.as_ref(), event_type, at, activity, payload)?;
    tx.execute(
        "INSERT INTO attempt_events (content_id, seq, event_type, at, activity_id, activity_version, payload_json, prev_hash, hash)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            content_id,
            event.seq as i64,
            event.event_type,
            event.at,
            event.activity_id,
            event.activity_version,
            serde_json::to_string(&event.payload)?,
            event.prev_hash,
            event.hash
        ],
    )?;
    Ok(event)
}

fn row_to_event(r: &rusqlite::Row<'_>) -> rusqlite::Result<(ChainEvent, String)> {
    Ok((
        ChainEvent {
            seq: r.get::<_, i64>(0)? as u64,
            event_type: r.get(1)?,
            at: r.get(2)?,
            activity_id: r.get(3)?,
            activity_version: r.get(4)?,
            payload: Value::Null,
            prev_hash: r.get(6)?,
            hash: r.get(7)?,
        },
        r.get(5)?,
    ))
}

const EVENT_COLUMNS: &str =
    "seq, event_type, at, activity_id, activity_version, payload_json, prev_hash, hash";

fn decode(rows: Vec<(ChainEvent, String)>) -> StoreResult<Vec<ChainEvent>> {
    rows.into_iter()
        .map(|(mut e, payload)| {
            e.payload = serde_json::from_str(&payload)?;
            Ok(e)
        })
        .collect()
}

fn last_event(tx: &rusqlite::Connection, content_id: &str) -> StoreResult<Option<ChainEvent>> {
    let row = tx
        .query_row(
            &format!("SELECT {EVENT_COLUMNS} FROM attempt_events WHERE content_id = ?1 ORDER BY seq DESC LIMIT 1"),
            [content_id],
            row_to_event,
        )
        .optional()?;
    Ok(decode(row.into_iter().collect())?.pop())
}

/// Non-voided practice attempts on an activity (all versions), oldest first, excluding
/// `except`. Self-reviewed attempts count as passed with their self-review score. Activity ids
/// are unique only within a module, so the module is part of the key.
fn practice_history(
    tx: &rusqlite::Connection,
    content_id: &str,
    module_id: &str,
    activity_id: &str,
    except: Option<i64>,
) -> StoreResult<Vec<AttemptFacts>> {
    let mut stmt = tx.prepare(
        "SELECT a.score, a.max_score, a.passed, a.hints_used, s.score, s.max_score
         FROM attempts a
         LEFT JOIN self_reviews s ON s.attempt_id = a.id
         WHERE a.content_id = ?1 AND a.module_id = ?2 AND a.activity_id = ?3
           AND a.assessment_session_id IS NULL
           AND a.id != ?4 AND a.id NOT IN (SELECT attempt_id FROM attempt_voids)
         ORDER BY a.id",
    )?;
    let rows = stmt.query_map(
        params![content_id, module_id, activity_id, except.unwrap_or(-1)],
        |r| {
            let attempt_score: Option<(u32, u32)> = match (r.get(0)?, r.get(1)?) {
                (Some(s), Some(m)) => Some((s, m)),
                _ => None,
            };
            let review_score: Option<(u32, u32)> = match (r.get(4)?, r.get(5)?) {
                (Some(s), Some(m)) => Some((s, m)),
                _ => None,
            };
            let passed: bool = r.get(2)?;
            Ok(AttemptFacts {
                score: review_score
                    .or(attempt_score)
                    .map(|(s, m)| Score::new(s, m)),
                passed: passed || review_score.is_some(),
                hints_used: r.get(3)?,
            })
        },
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn insert_xp(
    tx: &Transaction<'_>,
    ctx: &ActivityContext<'_>,
    attempt_id: i64,
    awards: &[XpAward],
    at: &str,
) -> StoreResult<()> {
    for award in awards {
        tx.execute(
            "INSERT INTO xp_events (content_id, module_id, activity_id, attempt_id, reason, amount, awarded_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                ctx.content_id,
                ctx.module_id,
                ctx.activity_id(),
                attempt_id,
                reason_name(award.reason),
                award.amount,
                at
            ],
        )?;
    }
    Ok(())
}

fn reason_name(reason: XpReason) -> &'static str {
    match reason {
        XpReason::FirstPass => "first_pass",
        XpReason::ImprovementBonus => "improvement_bonus",
        XpReason::ModuleCompletion => "module_completion",
    }
}

impl Store {
    /// Scores `input` against the activity, persists the attempt and its chain event, and
    /// awards XP, atomically.
    pub fn submit_attempt(
        &mut self,
        ctx: &ActivityContext<'_>,
        input: &AttemptInput,
        params: &Params,
    ) -> StoreResult<AttemptOutcome> {
        let scored = scoring::score(ctx.activity, &input.response)?;
        let passed = scored.score.is_some_and(|s| s.passes(params));
        let tx = self.conn.transaction()?;

        let session_uid: Option<String> = match input.assessment_session_id {
            Some(id) => Some(
                tx.query_row(
                    "SELECT session_uid FROM assessment_sessions WHERE id = ?1 AND content_id = ?2 AND status = 'in_progress'",
                    params![id, ctx.content_id],
                    |r| r.get(0),
                )
                .optional()?
                .ok_or_else(|| StoreError::Invalid("the assessment session is not in progress".into()))?,
            ),
            None => None,
        };

        let attempt_uid = uuid::Uuid::new_v4().to_string();
        let status = match scored.status {
            AttemptStatus::Scored => "scored",
            AttemptStatus::NeedsReview => "needs_review",
        };
        let event = now_event(
            &tx,
            ctx.content_id,
            "attempt",
            &input.submitted_at,
            Some((ctx.activity_id(), ctx.activity_version())),
            json!({
                "attempt_uid": attempt_uid,
                "module_id": ctx.module_id,
                "assessment_session_uid": session_uid,
                "response": input.response,
                "status": status,
                "score": scored.score.map(|s| s.score),
                "max_score": scored.score.map(|s| s.max),
                "passed": passed,
                "hints_used": input.hints_used,
                "started_at": input.started_at,
            }),
        )?;

        let history =
            practice_history(&tx, ctx.content_id, ctx.module_id, ctx.activity_id(), None)?;
        tx.execute(
            "INSERT INTO attempts (attempt_uid, content_id, module_id, activity_id, activity_version, assessment_session_id,
                response_json, status, score, max_score, passed, hints_used, started_at, submitted_at, local_date,
                runtime_meta_json, event_seq)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
            params![
                attempt_uid,
                ctx.content_id,
                ctx.module_id,
                ctx.activity_id(),
                ctx.activity_version(),
                input.assessment_session_id,
                serde_json::to_string(&input.response)?,
                status,
                scored.score.map(|s| s.score),
                scored.score.map(|s| s.max),
                passed,
                input.hints_used,
                input.started_at,
                input.submitted_at,
                input.local_date,
                input.runtime_meta.as_ref().map(serde_json::to_string).transpose()?,
                event.seq as i64,
            ],
        )?;
        let attempt_id = tx.last_insert_rowid();

        let facts = AttemptFacts {
            score: scored.score,
            passed,
            hints_used: input.hints_used,
        };
        let xp_awarded = if input.assessment_session_id.is_none() {
            let base = xp::base_xp(ctx.module_xp, ctx.module_activity_count);
            xp::attempt_xp(&history, &facts, base, params)
        } else {
            Vec::new()
        };
        insert_xp(&tx, ctx, attempt_id, &xp_awarded, &input.submitted_at)?;

        let mut all = history;
        all.push(facts);
        let activity_mastered = mastery::activity_mastered(&all, params);
        tx.commit()?;
        Ok(AttemptOutcome {
            attempt_id,
            status: scored.status,
            score: scored.score,
            passed,
            feedback: scored.feedback,
            xp_awarded,
            activity_mastered,
        })
    }

    /// Records the learner's rubric self-review of a `needs_review` attempt (ADR-0005). The
    /// completed self-review counts as a pass for progression and XP.
    pub fn record_self_review(
        &mut self,
        ctx: &ActivityContext<'_>,
        attempt_id: i64,
        met: &[String],
        at: &str,
        params: &Params,
    ) -> StoreResult<AttemptOutcome> {
        let score = scoring::score_self_review(ctx.activity, met)?;
        let tx = self.conn.transaction()?;
        let (attempt_uid, status, hints_used, session): (String, String, u32, Option<i64>) = tx
            .query_row(
                "SELECT attempt_uid, status, hints_used, assessment_session_id FROM attempts
                 WHERE id = ?1 AND content_id = ?2 AND activity_id = ?3",
                params![attempt_id, ctx.content_id, ctx.activity_id()],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?
            .ok_or_else(|| StoreError::NotFound("attempt".into()))?;
        if status != "needs_review" {
            return Err(StoreError::Invalid(
                "only review activities are self-reviewed".into(),
            ));
        }
        let reviewed: bool = tx.query_row(
            "SELECT EXISTS (SELECT 1 FROM self_reviews WHERE attempt_id = ?1)",
            [attempt_id],
            |r| r.get(0),
        )?;
        if reviewed {
            return Err(StoreError::Invalid(
                "this attempt has already been self-reviewed".into(),
            ));
        }
        let history = practice_history(
            &tx,
            ctx.content_id,
            ctx.module_id,
            ctx.activity_id(),
            Some(attempt_id),
        )?;
        let event = now_event(
            &tx,
            ctx.content_id,
            "self_review",
            at,
            Some((ctx.activity_id(), ctx.activity_version())),
            json!({"attempt_uid": attempt_uid, "met": met, "score": score.score, "max_score": score.max}),
        )?;
        tx.execute(
            "INSERT INTO self_reviews (attempt_id, met_json, score, max_score, reviewed_at, event_seq)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![attempt_id, serde_json::to_string(met)?, score.score, score.max, at, event.seq as i64],
        )?;
        let facts = AttemptFacts {
            score: Some(score),
            passed: true,
            hints_used,
        };
        let xp_awarded = if session.is_none() {
            let base = xp::base_xp(ctx.module_xp, ctx.module_activity_count);
            xp::attempt_xp(&history, &facts, base, params)
        } else {
            Vec::new()
        };
        insert_xp(&tx, ctx, attempt_id, &xp_awarded, at)?;
        let mut all = history;
        all.push(facts);
        let activity_mastered = mastery::activity_mastered(&all, params);
        tx.commit()?;
        Ok(AttemptOutcome {
            attempt_id,
            status: AttemptStatus::NeedsReview,
            score: Some(score),
            passed: true,
            feedback: Vec::new(),
            xp_awarded,
            activity_mastered,
        })
    }

    /// Awards the module-completion XP (the equal-split remainder) once. Returns `None` if it
    /// was already awarded. The caller decides completion with `mastery::module_complete`.
    pub fn award_module_completion(
        &mut self,
        content_id: &str,
        module_id: &str,
        module_xp: u32,
        module_activity_count: usize,
        at: &str,
    ) -> StoreResult<Option<XpAward>> {
        let amount = xp::module_completion_xp(module_xp, module_activity_count);
        let tx = self.conn.transaction()?;
        let inserted = tx.execute(
            "INSERT INTO xp_events (content_id, module_id, reason, amount, awarded_at)
             VALUES (?1, ?2, 'module_completion', ?3, ?4) ON CONFLICT DO NOTHING",
            params![content_id, module_id, amount, at],
        )?;
        if inserted == 0 {
            return Ok(None);
        }
        now_event(
            &tx,
            content_id,
            "module_complete",
            at,
            None,
            json!({"module_id": module_id, "xp": amount}),
        )?;
        tx.commit()?;
        Ok(Some(XpAward {
            reason: XpReason::ModuleCompletion,
            amount,
        }))
    }

    /// Total XP for a course, excluding XP frozen under ADR-0014.
    pub fn xp_total(&self, content_id: &str) -> StoreResult<i64> {
        Ok(self.conn.query_row(
            "SELECT COALESCE(SUM(amount), 0) FROM xp_events
             WHERE content_id = ?1 AND id NOT IN (SELECT xp_event_id FROM xp_freezes)",
            [content_id],
            |r| r.get(0),
        )?)
    }

    /// The full attempt log of a course, oldest first.
    pub fn attempt_log(&self, content_id: &str) -> StoreResult<Vec<ChainEvent>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {EVENT_COLUMNS} FROM attempt_events WHERE content_id = ?1 ORDER BY seq"
        ))?;
        let rows = stmt
            .query_map([content_id], row_to_event)?
            .collect::<Result<Vec<_>, _>>()?;
        decode(rows)
    }

    /// Verifies the local attempt log. A failure means rows were edited outside the app.
    pub fn verify_attempt_log(&self, content_id: &str) -> StoreResult<Result<(), ChainError>> {
        Ok(hashchain::verify(&self.attempt_log(content_id)?))
    }

    /// Whether the learner attempted an earlier version of an activity (content updates keep
    /// those attempts, Phase 9).
    pub fn has_earlier_version_attempts(
        &self,
        content_id: &str,
        module_id: &str,
        activity_id: &str,
        version: u32,
    ) -> StoreResult<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM attempts WHERE content_id = ?1 AND module_id = ?2
                 AND activity_id = ?3 AND activity_version < ?4)",
            params![content_id, module_id, activity_id, version],
            |r| r.get(0),
        )?)
    }

    /// Practice progress for each listed activity of a module, in the same order.
    pub fn activity_progress(
        &self,
        content_id: &str,
        module_id: &str,
        activity_ids: &[&str],
        params: &Params,
    ) -> StoreResult<Vec<ActivityProgress>> {
        let mut awaiting = self.conn.prepare(
            "SELECT a.id FROM attempts a
             WHERE a.content_id = ?1 AND a.module_id = ?2 AND a.activity_id = ?3
               AND a.assessment_session_id IS NULL
               AND a.status = 'needs_review'
               AND a.id NOT IN (SELECT attempt_id FROM self_reviews)
               AND a.id NOT IN (SELECT attempt_id FROM attempt_voids)
             ORDER BY a.id DESC LIMIT 1",
        )?;
        activity_ids
            .iter()
            .map(|id| {
                let history = practice_history(&self.conn, content_id, module_id, id, None)?;
                let best_score = history.iter().filter_map(|a| a.score).max_by(|a, b| {
                    (u64::from(a.score) * u64::from(b.max))
                        .cmp(&(u64::from(b.score) * u64::from(a.max)))
                });
                Ok(ActivityProgress {
                    activity_id: (*id).to_owned(),
                    attempts: history.len() as u32,
                    passed: history.iter().any(|a| a.passed),
                    mastered: mastery::activity_mastered(&history, params),
                    best_score,
                    awaiting_review: awaiting
                        .query_row(params![content_id, module_id, id], |r| r.get(0))
                        .optional()?,
                })
            })
            .collect()
    }

    /// Activity-level counts for achievements, from non-voided practice attempts.
    pub fn progress_counts(
        &self,
        content_id: &str,
        modules: ModuleTotals,
        params: &Params,
    ) -> StoreResult<ProgressCounts> {
        let mut stmt = self.conn.prepare(
            "SELECT DISTINCT module_id, activity_id FROM attempts
             WHERE content_id = ?1 AND assessment_session_id IS NULL",
        )?;
        let ids: Vec<(String, String)> = stmt
            .query_map([content_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
        let mut counts = ProgressCounts {
            completed_modules: modules.completed,
            mastered_modules: modules.mastered,
            total_modules: modules.total,
            ..Default::default()
        };
        for (module_id, id) in &ids {
            let history = practice_history(&self.conn, content_id, module_id, id, None)?;
            if history.iter().any(|a| a.passed) {
                counts.passed_activities += 1;
            }
            if history.iter().any(|a| a.passed && a.hints_used == 0) {
                counts.hint_free_passed_activities += 1;
            }
            if mastery::activity_mastered(&history, params) {
                counts.mastered_activities += 1;
            }
        }
        counts.improvements = self.conn.query_row(
            "SELECT COUNT(*) FROM xp_events WHERE content_id = ?1 AND reason = 'improvement_bonus'
             AND id NOT IN (SELECT xp_event_id FROM xp_freezes)",
            [content_id],
            |r| r.get(0),
        )?;
        counts.learning_days = self.conn.query_row(
            "SELECT COUNT(DISTINCT local_date) FROM attempts WHERE content_id = ?1",
            [content_id],
            |r| r.get(0),
        )?;
        Ok(counts)
    }

    /// Records newly qualifying achievements and returns them. Earned ones are never removed.
    pub fn refresh_achievements(
        &mut self,
        content_id: &str,
        modules: ModuleTotals,
        at: &str,
        params: &Params,
    ) -> StoreResult<Vec<AchievementId>> {
        let counts = self.progress_counts(content_id, modules, params)?;
        let tx = self.conn.transaction()?;
        let mut new = Vec::new();
        for id in achievements::qualifying(&counts) {
            let name = serde_json::to_value(id)?
                .as_str()
                .unwrap_or_default()
                .to_owned();
            let inserted = tx.execute(
                "INSERT INTO achievements (content_id, achievement_id, earned_at) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING",
                params![content_id, name, at],
            )?;
            if inserted == 1 {
                new.push(id);
            }
        }
        tx.commit()?;
        Ok(new)
    }

    /// Creates an assessment session (ADR-0008). Returns its row id.
    pub fn start_assessment(&mut self, new: &NewAssessment<'_>) -> StoreResult<i64> {
        let NewAssessment {
            content_id,
            module_id,
            assessment_id,
            started_at,
            time_limit_seconds,
            multiplier_percent,
            shuffle_seed,
        } = *new;
        let tx = self.conn.transaction()?;
        let uid = uuid::Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO assessment_sessions (session_uid, content_id, module_id, assessment_id, started_at,
                time_limit_seconds, multiplier_percent, shuffle_seed, status)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'in_progress')",
            params![uid, content_id, module_id, assessment_id, started_at, time_limit_seconds, multiplier_percent, shuffle_seed],
        )?;
        let id = tx.last_insert_rowid();
        now_event(
            &tx,
            content_id,
            "assessment_start",
            started_at,
            None,
            json!({"session_uid": uid, "module_id": module_id, "assessment_id": assessment_id,
                   "time_limit_seconds": time_limit_seconds, "multiplier_percent": multiplier_percent,
                   "shuffle_seed": shuffle_seed}),
        )?;
        tx.commit()?;
        Ok(id)
    }

    /// Finishes a session as `submitted` or `expired` with its total score.
    pub fn finish_assessment(
        &mut self,
        session_id: i64,
        expired: bool,
        score: Score,
        at: &str,
    ) -> StoreResult<()> {
        let tx = self.conn.transaction()?;
        let (uid, content_id): (String, String) = tx
            .query_row(
                "SELECT session_uid, content_id FROM assessment_sessions WHERE id = ?1 AND status = 'in_progress'",
                [session_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| StoreError::Invalid("the assessment session is not in progress".into()))?;
        let status = if expired { "expired" } else { "submitted" };
        tx.execute(
            "UPDATE assessment_sessions SET status = ?2, finished_at = ?3, score = ?4, max_score = ?5 WHERE id = ?1",
            params![session_id, status, at, score.score, score.max],
        )?;
        now_event(
            &tx,
            &content_id,
            "assessment_finish",
            at,
            None,
            json!({"session_uid": uid, "status": status, "score": score.score, "max_score": score.max}),
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Best finished, non-voided assessment score for a module.
    pub fn best_assessment(&self, content_id: &str, module_id: &str) -> StoreResult<Option<Score>> {
        let mut stmt = self.conn.prepare(
            "SELECT score, max_score FROM assessment_sessions
             WHERE content_id = ?1 AND module_id = ?2 AND status IN ('submitted', 'expired')
               AND id NOT IN (SELECT session_id FROM assessment_voids)",
        )?;
        let scores = stmt
            .query_map(params![content_id, module_id], |r| {
                Ok(Score::new(r.get(0)?, r.get(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(scores.into_iter().max_by(|a, b| {
            (u64::from(a.score) * u64::from(b.max)).cmp(&(u64::from(b.score) * u64::from(a.max)))
        }))
    }
}

#[cfg(test)]
mod tests;
