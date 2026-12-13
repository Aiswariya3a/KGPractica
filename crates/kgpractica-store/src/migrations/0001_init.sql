-- KGPractica local store, version 1.
-- Progress records are append-only: DELETE is blocked on every table and UPDATE on every
-- record table (AGENTS.md: never delete any SQLite row). Voiding and freezing under ADR-0014
-- are recorded in separate tables instead of changing the original rows.

CREATE TABLE installation (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    installation_id TEXT NOT NULL,
    created_at TEXT NOT NULL
) STRICT;

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
) STRICT;

CREATE TABLE course_installations (
    content_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    source_url TEXT NOT NULL,
    ref_name TEXT NOT NULL,
    commit_sha TEXT NOT NULL,
    content_version TEXT NOT NULL,
    content_dir TEXT NOT NULL,
    fork_dir TEXT,
    installed_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

-- Activities known from installed content; `retired` marks ones removed or re-versioned by a
-- content update (their attempts and XP are kept).
CREATE TABLE activities (
    content_id TEXT NOT NULL,
    activity_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    module_id TEXT NOT NULL,
    activity_type TEXT NOT NULL,
    retired INTEGER NOT NULL DEFAULT 0 CHECK (retired IN (0, 1)),
    PRIMARY KEY (content_id, activity_id, version)
) STRICT;

CREATE TABLE assessment_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_uid TEXT NOT NULL UNIQUE,
    content_id TEXT NOT NULL,
    module_id TEXT NOT NULL,
    assessment_id TEXT NOT NULL,
    started_at TEXT NOT NULL,
    -- Effective limit after the accommodation multiplier; NULL means untimed (ADR-0008).
    time_limit_seconds INTEGER,
    multiplier_percent INTEGER,
    shuffle_seed INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('in_progress', 'submitted', 'expired')),
    finished_at TEXT,
    score INTEGER,
    max_score INTEGER
) STRICT;

CREATE TABLE attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_uid TEXT NOT NULL UNIQUE,
    content_id TEXT NOT NULL,
    module_id TEXT NOT NULL,
    activity_id TEXT NOT NULL,
    activity_version INTEGER NOT NULL,
    assessment_session_id INTEGER REFERENCES assessment_sessions (id),
    response_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('scored', 'needs_review')),
    score INTEGER,
    max_score INTEGER,
    passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
    hints_used INTEGER NOT NULL CHECK (hints_used >= 0),
    started_at TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    local_date TEXT NOT NULL,
    runtime_meta_json TEXT,
    event_seq INTEGER NOT NULL
) STRICT;
CREATE INDEX attempts_by_activity ON attempts (content_id, activity_id, activity_version, id);

-- Learner rubric self-review of a needs_review attempt (ADR-0005). At most one per attempt.
CREATE TABLE self_reviews (
    attempt_id INTEGER PRIMARY KEY REFERENCES attempts (id),
    met_json TEXT NOT NULL,
    score INTEGER NOT NULL,
    max_score INTEGER NOT NULL,
    reviewed_at TEXT NOT NULL,
    event_seq INTEGER NOT NULL
) STRICT;

-- Hash-chained attempt log per course (ADR-0009 §2).
CREATE TABLE attempt_events (
    content_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    at TEXT NOT NULL,
    activity_id TEXT,
    activity_version INTEGER,
    payload_json TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    hash TEXT NOT NULL,
    PRIMARY KEY (content_id, seq)
) STRICT;

CREATE TABLE xp_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content_id TEXT NOT NULL,
    module_id TEXT NOT NULL,
    activity_id TEXT,
    attempt_id INTEGER REFERENCES attempts (id),
    reason TEXT NOT NULL CHECK (reason IN ('first_pass', 'improvement_bonus', 'module_completion')),
    amount INTEGER NOT NULL CHECK (amount >= 0),
    awarded_at TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX one_module_completion_award ON xp_events (content_id, module_id)
    WHERE reason = 'module_completion';

CREATE TABLE achievements (
    content_id TEXT NOT NULL,
    achievement_id TEXT NOT NULL,
    earned_at TEXT NOT NULL,
    PRIMARY KEY (content_id, achievement_id)
) STRICT;

CREATE TABLE sync_operations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('queued', 'committed_local', 'pushed', 'failed')),
    tries INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

-- Confirmed submission commits (ADR-0009 §3).
CREATE TABLE submission_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content_id TEXT NOT NULL,
    snapshot_id TEXT NOT NULL UNIQUE,
    commit_sha TEXT NOT NULL,
    tree_sha TEXT NOT NULL,
    remote_url TEXT NOT NULL,
    branch TEXT NOT NULL,
    log_head_seq INTEGER NOT NULL,
    log_head_hash TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    confirmed_at TEXT NOT NULL
) STRICT;

-- Integrity observations encrypted for the trainer at detection time (ADR-0012).
-- Plaintext is never stored.
CREATE TABLE sealed_records (
    content_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    ciphertext BLOB NOT NULL,
    ciphertext_sha256 TEXT NOT NULL,
    prev_sha256 TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (content_id, seq)
) STRICT;

-- Confirmed tampering (ADR-0014). Permanent.
CREATE TABLE integrity_flags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    flag_uid TEXT NOT NULL UNIQUE,
    content_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    detected_at TEXT NOT NULL,
    window_start TEXT NOT NULL,
    window_end TEXT NOT NULL,
    public_details_json TEXT NOT NULL,
    imported_from_fork INTEGER NOT NULL DEFAULT 0 CHECK (imported_from_fork IN (0, 1))
) STRICT;

CREATE TABLE attempt_voids (
    attempt_id INTEGER PRIMARY KEY REFERENCES attempts (id),
    flag_id INTEGER NOT NULL REFERENCES integrity_flags (id)
) STRICT;

CREATE TABLE assessment_voids (
    session_id INTEGER PRIMARY KEY REFERENCES assessment_sessions (id),
    flag_id INTEGER NOT NULL REFERENCES integrity_flags (id)
) STRICT;

CREATE TABLE xp_freezes (
    xp_event_id INTEGER PRIMARY KEY REFERENCES xp_events (id),
    flag_id INTEGER NOT NULL REFERENCES integrity_flags (id)
) STRICT;

-- Append-only guards. Tables whose rows legitimately change (settings, course_installations,
-- activities.retired, assessment_sessions status, sync_operations state) allow UPDATE only.
CREATE TRIGGER no_delete_installation BEFORE DELETE ON installation BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_delete_settings BEFORE DELETE ON settings BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_delete_course_installations BEFORE DELETE ON course_installations BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_delete_activities BEFORE DELETE ON activities BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_delete_assessment_sessions BEFORE DELETE ON assessment_sessions BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_delete_sync_operations BEFORE DELETE ON sync_operations BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;

CREATE TRIGGER no_update_installation BEFORE UPDATE ON installation BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_update_attempts BEFORE UPDATE ON attempts BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_attempts BEFORE DELETE ON attempts BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_self_reviews BEFORE UPDATE ON self_reviews BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_self_reviews BEFORE DELETE ON self_reviews BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_attempt_events BEFORE UPDATE ON attempt_events BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_attempt_events BEFORE DELETE ON attempt_events BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_xp_events BEFORE UPDATE ON xp_events BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_xp_events BEFORE DELETE ON xp_events BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_achievements BEFORE UPDATE ON achievements BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_achievements BEFORE DELETE ON achievements BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_submission_records BEFORE UPDATE ON submission_records BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_submission_records BEFORE DELETE ON submission_records BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_sealed_records BEFORE UPDATE ON sealed_records BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_sealed_records BEFORE DELETE ON sealed_records BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_integrity_flags BEFORE UPDATE ON integrity_flags BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_integrity_flags BEFORE DELETE ON integrity_flags BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_attempt_voids BEFORE UPDATE ON attempt_voids BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_attempt_voids BEFORE DELETE ON attempt_voids BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_assessment_voids BEFORE UPDATE ON assessment_voids BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_assessment_voids BEFORE DELETE ON assessment_voids BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_xp_freezes BEFORE UPDATE ON xp_freezes BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_xp_freezes BEFORE DELETE ON xp_freezes BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
