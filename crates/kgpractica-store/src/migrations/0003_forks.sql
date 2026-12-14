-- The learner's GitHub fork of each course (ADR-0011): where submissions are pushed.
-- One row per course; updated if the learner links again, never deleted. No tokens here:
-- credentials live only in the platform credential store.
CREATE TABLE forks (
    content_id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    repo TEXT NOT NULL,
    html_url TEXT NOT NULL,
    default_branch TEXT NOT NULL,
    linked_at TEXT NOT NULL
) STRICT;

CREATE TRIGGER no_delete_forks BEFORE DELETE ON forks BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
