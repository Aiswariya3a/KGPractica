-- Code drafts autosaved while a learner works on a coding activity (ADR-0015 coder workspace).
-- A draft is working state, not a record: it is overwritten as the learner types and reset to
-- the starter code on request, but never deleted. Submitted code lives in `attempts`.
-- Activity ids are unique only within a module, so the module is part of the key.
CREATE TABLE drafts (
    content_id TEXT NOT NULL,
    module_id TEXT NOT NULL,
    activity_id TEXT NOT NULL,
    code TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (content_id, module_id, activity_id)
) STRICT;

CREATE TRIGGER no_delete_drafts BEFORE DELETE ON drafts BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
