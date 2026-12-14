//! Forward-only, versioned migrations (AGENTS.md: persistence). Each migration is embedded SQL
//! with a SHA-256 checksum recorded when applied. The app refuses a database whose version is
//! newer than it knows, or whose applied migrations were altered.

use rusqlite::{Connection, OptionalExtension, params};
use sha2::{Digest, Sha256};

use crate::error::StoreError;

pub struct Migration {
    pub version: u32,
    pub name: &'static str,
    pub sql: &'static str,
}

/// Released migrations. Append only; never edit or reorder an entry once released.
pub const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "init",
        sql: include_str!("migrations/0001_init.sql"),
    },
    Migration {
        version: 2,
        name: "drafts",
        sql: include_str!("migrations/0002_drafts.sql"),
    },
    Migration {
        version: 3,
        name: "forks",
        sql: include_str!("migrations/0003_forks.sql"),
    },
    Migration {
        version: 4,
        name: "content_updates",
        sql: include_str!("migrations/0004_content_updates.sql"),
    },
    Migration {
        version: 5,
        name: "student_profile",
        sql: include_str!("migrations/0005_student_profile.sql"),
    },
    Migration {
        version: 6,
        name: "project_files",
        sql: include_str!("migrations/0006_project_files.sql"),
    },
    Migration {
        version: 7,
        name: "placements",
        sql: include_str!("migrations/0007_placements.sql"),
    },
];

fn checksum(sql: &str) -> String {
    Sha256::digest(sql.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Brings the database up to date with `migrations`, each in its own transaction.
/// Returns the resulting schema version.
pub fn migrate(
    conn: &mut Connection,
    migrations: &[Migration],
    now: &str,
) -> Result<u32, StoreError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            checksum TEXT NOT NULL,
            applied_at TEXT NOT NULL
        ) STRICT;",
    )?;
    let known = migrations.last().map_or(0, |m| m.version);
    let current: u32 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |r| r.get(0),
    )?;
    if current > known {
        return Err(StoreError::DatabaseTooNew {
            database: current,
            app: known,
        });
    }
    for migration in migrations {
        let applied: Option<String> = conn
            .query_row(
                "SELECT checksum FROM schema_migrations WHERE version = ?1",
                [migration.version],
                |r| r.get(0),
            )
            .optional()?;
        match applied {
            Some(sum) if sum == checksum(migration.sql) => continue,
            Some(_) => {
                return Err(StoreError::MigrationAltered {
                    version: migration.version,
                });
            }
            None => {}
        }
        let tx = conn.transaction()?;
        tx.execute_batch(migration.sql)
            .map_err(|e| StoreError::MigrationFailed {
                version: migration.version,
                message: e.to_string(),
            })?;
        tx.execute(
            "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?1, ?2, ?3, ?4)",
            params![migration.version, migration.name, checksum(migration.sql), now],
        )?;
        tx.commit()?;
    }
    Ok(known.max(current))
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: &str = "2026-12-13T10:00:00Z";

    #[test]
    fn versions_are_sequential() {
        for (i, m) in MIGRATIONS.iter().enumerate() {
            assert_eq!(m.version as usize, i + 1, "{}", m.name);
        }
    }

    #[test]
    fn applies_from_empty_and_is_idempotent() {
        let mut conn = Connection::open_in_memory().unwrap();
        assert_eq!(
            migrate(&mut conn, MIGRATIONS, NOW).unwrap(),
            MIGRATIONS.len() as u32
        );
        assert_eq!(
            migrate(&mut conn, MIGRATIONS, NOW).unwrap(),
            MIGRATIONS.len() as u32
        );
        let n: u32 = conn
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, MIGRATIONS.len() as u32);
    }

    #[test]
    fn upgrades_from_every_previous_version() {
        for applied in 0..MIGRATIONS.len() {
            let mut conn = Connection::open_in_memory().unwrap();
            migrate(&mut conn, &MIGRATIONS[..applied], NOW).unwrap();
            assert_eq!(
                migrate(&mut conn, MIGRATIONS, NOW).unwrap(),
                MIGRATIONS.len() as u32
            );
        }
    }

    #[test]
    fn later_migration_applies_on_top() {
        let extra = [
            Migration {
                version: 1,
                name: "init",
                sql: MIGRATIONS[0].sql,
            },
            Migration {
                version: 2,
                name: "extra",
                sql: "CREATE TABLE extra (x INTEGER) STRICT;",
            },
        ];
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn, &extra[..1], NOW).unwrap();
        assert_eq!(migrate(&mut conn, &extra, NOW).unwrap(), 2);
        conn.execute("INSERT INTO extra (x) VALUES (1)", [])
            .unwrap();
    }

    #[test]
    fn refuses_newer_database() {
        let extra = [
            Migration {
                version: 1,
                name: "init",
                sql: MIGRATIONS[0].sql,
            },
            Migration {
                version: 2,
                name: "future",
                sql: "CREATE TABLE future (x INTEGER) STRICT;",
            },
        ];
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn, &extra, NOW).unwrap();
        let err = migrate(&mut conn, &extra[..1], NOW).unwrap_err();
        assert!(matches!(
            err,
            StoreError::DatabaseTooNew {
                database: 2,
                app: 1
            }
        ));
    }

    #[test]
    fn refuses_altered_migration() {
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn, MIGRATIONS, NOW).unwrap();
        // Every released migration, with the first one edited after it was applied.
        let altered: Vec<Migration> = MIGRATIONS
            .iter()
            .map(|m| Migration {
                version: m.version,
                name: m.name,
                sql: if m.version == 1 {
                    "-- changed\n"
                } else {
                    m.sql
                },
            })
            .collect();
        assert!(matches!(
            migrate(&mut conn, &altered, NOW).unwrap_err(),
            StoreError::MigrationAltered { version: 1 }
        ));
    }

    #[test]
    fn failed_migration_rolls_back() {
        let bad = [
            Migration {
                version: 1,
                name: "init",
                sql: MIGRATIONS[0].sql,
            },
            Migration {
                version: 2,
                name: "bad",
                sql: "CREATE TABLE half (x INTEGER); SELECT nonsense FROM nowhere;",
            },
        ];
        let mut conn = Connection::open_in_memory().unwrap();
        assert!(matches!(
            migrate(&mut conn, &bad, NOW),
            Err(StoreError::MigrationFailed { version: 2, .. })
        ));
        let half: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'half'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(half, 0);
        let version: u32 = conn
            .query_row("SELECT MAX(version) FROM schema_migrations", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(version, 1);
    }
}
