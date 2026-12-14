-- The learner's guided-project folder (ADR-0022): one evolving set of files per course project.
-- A step adds the files it declares; the learner's saved version of a file always wins. Like a
-- draft, a file is working state: overwritten as the learner types, never deleted.
CREATE TABLE project_files (
    content_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    path TEXT NOT NULL CHECK (length(path) BETWEEN 1 AND 200),
    content TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (content_id, project_id, path)
) STRICT;

CREATE TRIGGER no_delete_project_files BEFORE DELETE ON project_files BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
