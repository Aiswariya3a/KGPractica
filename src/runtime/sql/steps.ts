import type { Database, SqlValue } from "sql.js";
import type { Cell } from "../protocol";
import { parseStatement } from "./clauses";
import type { DmlParts, SelectParts } from "./clauses";

/** Rows shown per step; the full count is reported too. */
export const SHOWN_ROWS = 200;
const KEPT = "__kg_kept";
const GROUP = "__kg_group";
const ROWID = "__kg_rowid";

export interface SqlTable {
  columns: string[];
  rows: Cell[][];
  /** Rows before the display cap. */
  total: number;
}

export type RowStatus = "added" | "removed" | "changed" | "same";

export type SqlStep =
  | { kind: "from" | "select" | "order" | "limit" | "result"; caption: string; table: SqlTable }
  | { kind: "where" | "having"; caption: string; table: SqlTable; kept: boolean[] }
  | { kind: "group"; caption: string; table: SqlTable; groups: number[] }
  | { kind: "before" | "after"; caption: string; table: SqlTable; status: RowStatus[] }
  | { kind: "plan"; caption: string; plan: { id: number; parent: number; detail: string }[] };

export interface SqlStepsTrace {
  version: 1;
  kind: "sql-steps";
  steps: SqlStep[];
  /** Why the query is shown as its result and plan instead of step by step. */
  note?: string;
  error?: string;
}

function cell(v: SqlValue): Cell {
  if (v instanceof Uint8Array)
    return `X'${Array.from(v, (b) => b.toString(16).padStart(2, "0").toUpperCase()).join("")}'`;
  return v;
}

/** Runs one query and returns its rows (all of them, for counting). */
function query(db: Database, sql: string): { columns: string[]; rows: Cell[][] } {
  const stmt = db.prepare(sql);
  try {
    const columns = stmt.getColumnNames();
    const rows: Cell[][] = [];
    while (stmt.step()) {
      rows.push(stmt.get().map(cell));
      if (rows.length > 10_000) break;
    }
    return { columns, rows };
  } finally {
    stmt.free();
  }
}

/** Splits off a helper column (kept flag, group number, rowid) from the shown table. */
function split(
  result: { columns: string[]; rows: Cell[][] },
  helper: string,
): { table: SqlTable; values: Cell[] } {
  const at = result.columns.lastIndexOf(helper);
  const keep = (row: Cell[]) => row.filter((_, i) => i !== at);
  return {
    table: {
      columns: keep(result.columns) as string[],
      rows: result.rows.slice(0, SHOWN_ROWS).map(keep),
      total: result.rows.length,
    },
    values: result.rows.slice(0, SHOWN_ROWS).map((row) => row[at] ?? null),
  };
}

function table(result: { columns: string[]; rows: Cell[][] }): SqlTable {
  return {
    columns: result.columns,
    rows: result.rows.slice(0, SHOWN_ROWS),
    total: result.rows.length,
  };
}

function short(sql: string): string {
  const flat = sql.replace(/\s+/g, " ").trim();
  return flat.length > 60 ? `${flat.slice(0, 60)}…` : flat;
}

function rows(n: number): string {
  return `${String(n)} ${n === 1 ? "row" : "rows"}`;
}

function selectSteps(db: Database, p: SelectParts): SqlStep[] {
  const from = `FROM ${p.from}`;
  const where = p.where ? ` WHERE ${p.where}` : "";
  const group = p.groupBy ? ` GROUP BY ${p.groupBy}` : "";
  const having = p.having ? ` HAVING ${p.having}` : "";
  const steps: SqlStep[] = [];

  const all = query(db, `SELECT * ${from}`);
  steps.push({
    kind: "from",
    caption: `FROM ${short(p.from)} gives ${rows(all.rows.length)}.`,
    table: table(all),
  });

  if (p.where) {
    const r = split(
      query(db, `SELECT *, CASE WHEN (${p.where}) THEN 1 ELSE 0 END AS ${KEPT} ${from}`),
      KEPT,
    );
    const kept = r.values.map((v) => v === 1);
    const count = kept.filter(Boolean).length;
    steps.push({
      kind: "where",
      caption: `WHERE ${short(p.where)} keeps ${String(count)} of ${rows(r.table.total)}.`,
      table: r.table,
      kept,
    });
  }

  if (p.groupBy) {
    const r = split(
      query(
        db,
        `SELECT *, DENSE_RANK() OVER (ORDER BY ${p.groupBy}) AS ${GROUP} ${from}${where} ORDER BY ${GROUP}`,
      ),
      GROUP,
    );
    const groups = r.values.map((v) => (typeof v === "number" ? v : 0));
    const count = new Set(groups).size;
    steps.push({
      kind: "group",
      caption: `GROUP BY ${short(p.groupBy)} makes ${String(count)} ${count === 1 ? "group" : "groups"}.`,
      table: r.table,
      groups,
    });
    if (p.having) {
      const h = split(
        query(
          db,
          `SELECT ${p.groupBy}, CASE WHEN (${p.having}) THEN 1 ELSE 0 END AS ${KEPT} ${from}${where}${group}`,
        ),
        KEPT,
      );
      const kept = h.values.map((v) => v === 1);
      steps.push({
        kind: "having",
        caption: `HAVING ${short(p.having)} keeps ${String(kept.filter(Boolean).length)} of ${String(kept.length)} groups.`,
        table: h.table,
        kept,
      });
    }
  }

  const selected = query(
    db,
    `SELECT ${p.distinct ? "DISTINCT " : ""}${p.columns} ${from}${where}${group}${having}`,
  );
  steps.push({
    kind: "select",
    caption: `SELECT ${p.distinct ? "DISTINCT " : ""}picks ${String(selected.columns.length)} ${selected.columns.length === 1 ? "column" : "columns"}: ${selected.columns.join(", ")}${p.distinct ? ", without duplicate rows" : ""}.`,
    table: table(selected),
  });
  const order = p.orderBy ? ` ORDER BY ${p.orderBy}` : "";
  if (p.orderBy) {
    const ordered = query(
      db,
      `SELECT ${p.distinct ? "DISTINCT " : ""}${p.columns} ${from}${where}${group}${having}${order}`,
    );
    steps.push({
      kind: "order",
      caption: `ORDER BY ${short(p.orderBy)} sorts the rows.`,
      table: table(ordered),
    });
  }
  if (p.limit) {
    const limited = query(
      db,
      `SELECT ${p.distinct ? "DISTINCT " : ""}${p.columns} ${from}${where}${group}${having}${order} LIMIT ${p.limit}`,
    );
    steps.push({
      kind: "limit",
      caption: `LIMIT ${short(p.limit)} keeps ${rows(limited.rows.length)}.`,
      table: table(limited),
    });
  }
  return steps;
}

/** A table with each row's rowid, so every row (not just the shown ones) can be compared. */
function snapshot(
  db: Database,
  name: string,
): { rowids: Cell[]; table: SqlTable; byId: Map<Cell, string> } {
  const r = query(db, `SELECT rowid AS ${ROWID}, * FROM "${name.replace(/"/g, '""')}"`);
  const at = r.columns.indexOf(ROWID);
  const byId = new Map<Cell, string>(
    r.rows.map((row) => [row[at] ?? null, JSON.stringify(row.filter((_, i) => i !== at))]),
  );
  const shown = split(r, ROWID);
  return { rowids: shown.values, table: shown.table, byId };
}

function dmlSteps(db: Database, p: DmlParts): SqlStep[] {
  const before = snapshot(db, p.table);
  db.run(p.statement);
  const after = snapshot(db, p.table);
  const statusBefore: RowStatus[] = before.rowids.map((id) =>
    !after.byId.has(id)
      ? "removed"
      : after.byId.get(id) === before.byId.get(id)
        ? "same"
        : "changed",
  );
  const statusAfter: RowStatus[] = after.rowids.map((id) =>
    !before.byId.has(id)
      ? "added"
      : after.byId.get(id) === before.byId.get(id)
        ? "same"
        : "changed",
  );
  const count = (list: RowStatus[], s: RowStatus) => list.filter((x) => x === s).length;
  const removed = [...before.byId.keys()].filter((id) => !after.byId.has(id)).length;
  const added = [...after.byId.keys()].filter((id) => !before.byId.has(id)).length;
  const changed = [...after.byId.keys()].filter(
    (id) => before.byId.has(id) && before.byId.get(id) !== after.byId.get(id),
  ).length;
  return [
    {
      kind: "before",
      caption: `Before: ${p.table} has ${rows(before.table.total)}${count(statusBefore, "removed") + count(statusBefore, "changed") > 0 ? "; marked rows are about to change" : ""}.`,
      table: before.table,
      status: statusBefore,
    },
    {
      kind: "after",
      caption: `After ${p.kind.toUpperCase()}: ${String(added)} added, ${String(changed)} changed, ${String(removed)} removed.`,
      table: after.table,
      status: statusAfter,
    },
  ];
}

function fallback(db: Database, sql: string, note: string): SqlStepsTrace {
  const result = query(db, sql);
  const plan = query(db, `EXPLAIN QUERY PLAN ${sql}`).rows.map((r) => ({
    id: Number(r[0]),
    parent: Number(r[1]),
    detail: String(r[3] ?? ""),
  }));
  return {
    version: 1,
    kind: "sql-steps",
    note,
    steps: [
      {
        kind: "result",
        caption: `The query gives ${rows(result.rows.length)}.`,
        table: table(result),
      },
      { kind: "plan", caption: "How SQLite runs it (the query plan).", plan },
    ],
  };
}

/** Builds the steps for one statement against a fresh database seeded from `dataset`. */
export function sqlSteps(open: () => Database, source: string): SqlStepsTrace {
  const parsed = parseStatement(source);
  const db = open();
  const sql = source.trim().replace(/;\s*$/, "");
  try {
    if (parsed.kind === "unsupported") {
      if (/one statement/.test(parsed.reason))
        return { version: 1, kind: "sql-steps", steps: [], error: parsed.reason };
      return fallback(db, sql, parsed.reason);
    }
    // The real query runs first, so an error is reported as the learner wrote it.
    if (parsed.kind === "select") query(db, sql);
    try {
      const steps = parsed.kind === "select" ? selectSteps(db, parsed) : dmlSteps(db, parsed);
      return { version: 1, kind: "sql-steps", steps };
    } catch {
      if (parsed.kind !== "select")
        throw new Error("the table could not be compared before and after");
      return fallback(
        db,
        sql,
        "This query can't be taken apart step by step, so it is shown as its result and query plan.",
      );
    }
  } catch (e: unknown) {
    return {
      version: 1,
      kind: "sql-steps",
      steps: [],
      error: e instanceof Error ? e.message : String(e),
    };
  } finally {
    db.close();
  }
}
