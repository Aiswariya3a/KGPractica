-- Content updates (Phase 9, ADR-0011). The version installed before the current one is kept
-- for rollback; every switch is logged. Learner data is never touched by an update.
ALTER TABLE course_installations ADD COLUMN previous_commit_sha TEXT;
ALTER TABLE course_installations ADD COLUMN previous_ref_name TEXT;
ALTER TABLE course_installations ADD COLUMN previous_content_version TEXT;
ALTER TABLE course_installations ADD COLUMN previous_content_dir TEXT;

CREATE TABLE content_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('update', 'rollback')),
    from_commit TEXT NOT NULL,
    to_commit TEXT NOT NULL,
    from_version TEXT NOT NULL,
    to_version TEXT NOT NULL,
    at TEXT NOT NULL
) STRICT;

CREATE TRIGGER no_update_content_updates BEFORE UPDATE ON content_updates BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_content_updates BEFORE DELETE ON content_updates BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
