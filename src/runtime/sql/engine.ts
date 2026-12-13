import type { Database, SqlJsStatic, SqlValue } from "sql.js";
import { QUERY_ROW_LIMIT } from "../protocol";
import { sqlSteps } from "./steps";
import type { SqlStepsTrace } from "./steps";
import type { Cell, QueryRequest, QueryResult, RunRequest, RunResult } from "../protocol";

type Sink = (stream: "stdout" | "stderr", text: string) => void;
type EngineResult = Pick<RunResult, "exit_code" | "check_passed">;

/** Only in-memory databases may be attached (ADR-0015). */
const ATTACH = /^\s*attach\b/i;
const MEMORY = /^\s*attach\s+(?:database\s+)?(['"])(?::memory:|)\1/i;

function cell(value: SqlValue): Cell {
  if (value instanceof Uint8Array) {
    return `X'${Array.from(value, (b) => b.toString(16).padStart(2, "0").toUpperCase()).join("")}'`;
  }
  return value;
}

/**
 * Program output, like the `sqlite3` shell's default list mode: no header, one line per row,
 * values separated by `|`, NULL as an empty string. Numbers use their shortest form (12.0
 * prints as 12). Blobs print as X'hex'.
 */
export function formatRow(row: Cell[]): string {
  return row.map((v) => (v === null ? "" : String(v))).join("|");
}

/** Runs every statement in order and reports each result set through `onRows`. */
function execute(
  db: Database,
  source: string,
  onRows: (columns: string[], rows: Cell[][], more: boolean) => void,
): void {
  for (const stmt of db.iterateStatements(source)) {
    try {
      const sql = stmt.getSQL();
      if (ATTACH.test(sql) && !MEMORY.test(sql)) {
        throw new Error("ATTACH works only with in-memory databases (':memory:')");
      }
      const columns = stmt.getColumnNames();
      const rows: Cell[][] = [];
      let more = false;
      while (stmt.step()) {
        if (rows.length >= QUERY_ROW_LIMIT) {
          more = true;
          break;
        }
        rows.push(stmt.get().map(cell));
      }
      if (columns.length > 0) onRows(columns, rows, more);
    } finally {
      stmt.free();
    }
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export interface SqlEngine {
  run(request: RunRequest, sink: Sink): EngineResult;
  query(request: QueryRequest): QueryResult;
  /** viz:sql-steps@1: the statement taken apart, against a fresh copy of the dataset. */
  steps(source: string, dataset: string | undefined): SqlStepsTrace;
  version: string;
}

export function createSqlEngine(SQL: SqlJsStatic, version: string): SqlEngine {
  /** A fresh in-memory database per run, seeded from the dataset. */
  function open(dataset: string | undefined): Database {
    const db = new SQL.Database();
    if (dataset) {
      try {
        db.exec(dataset);
      } catch (e: unknown) {
        db.close();
        throw new Error(`The course dataset could not be loaded: ${errorText(e)}`);
      }
    }
    return db;
  }

  return {
    version,
    run(request, sink) {
      let db: Database;
      try {
        db = open(request.dataset);
      } catch (e: unknown) {
        sink("stderr", `${errorText(e)}\n`);
        return { exit_code: 1, check_passed: null };
      }
      try {
        execute(db, request.source, (_columns, rows) => {
          if (rows.length > 0) sink("stdout", rows.map(formatRow).join("\n") + "\n");
        });
        return { exit_code: 0, check_passed: null };
      } catch (e: unknown) {
        sink("stderr", `Error: ${errorText(e)}\n`);
        return { exit_code: 1, check_passed: null };
      } finally {
        db.close();
      }
    },
    steps(source, dataset) {
      return sqlSteps(() => open(dataset), source);
    },
    query(request) {
      let db: Database | null = null;
      try {
        db = open(request.dataset);
        let last: QueryResult = { columns: [], rows: [], truncated: false };
        execute(db, request.source, (columns, rows, more) => {
          last = { columns, rows, truncated: more };
        });
        return last;
      } catch (e: unknown) {
        return { columns: [], rows: [], truncated: false, error: errorText(e) };
      } finally {
        db?.close();
      }
    },
  };
}
