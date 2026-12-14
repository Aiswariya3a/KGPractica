-- The learner's name and register number (ADR-0021), entered at first setup. Append-only: a
-- correction adds a row, so every change stays visible to the trainer in submissions.
CREATE TABLE student_profile (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    register_number TEXT NOT NULL CHECK (length(register_number) BETWEEN 1 AND 32),
    recorded_at TEXT NOT NULL
) STRICT;

CREATE TRIGGER no_update_student_profile BEFORE UPDATE ON student_profile BEGIN SELECT RAISE(ABORT, 'record rows are append-only'); END;
CREATE TRIGGER no_delete_student_profile BEFORE DELETE ON student_profile BEGIN SELECT RAISE(ABORT, 'rows are never deleted'); END;
