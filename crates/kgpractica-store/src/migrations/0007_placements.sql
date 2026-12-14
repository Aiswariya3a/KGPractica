-- The course's placement test (ADR-0026): taken at most once per course. `placed_module` is the
-- module the learner starts at (NULL: every module with questions was answered correctly).
-- `answers` holds, per question, its module, activity and whether it was right.
CREATE TABLE placements (
    content_id TEXT PRIMARY KEY,
    taken_at TEXT NOT NULL,
    placed_module TEXT,
    answers TEXT NOT NULL CHECK (json_valid(answers))
) STRICT;

CREATE TRIGGER no_delete_placements BEFORE DELETE ON placements BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
CREATE TRIGGER no_update_placements BEFORE UPDATE ON placements BEGIN SELECT RAISE(ABORT, 'a placement result is never changed'); END;
