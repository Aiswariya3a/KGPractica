// @vitest-environment node
import initSqlJs from "sql.js";
import type { SqlJsStatic } from "sql.js";
import { beforeAll, describe, expect, it } from "vitest";
import { sqlSteps } from "./steps";
import type { SqlStep } from "./steps";

const DATASET = `
CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, category TEXT, price REAL);
INSERT INTO products VALUES
  (1, 'Pen', 'office', 1.5), (2, 'Book', 'books', 12), (3, 'Atlas', 'books', 30),
  (4, 'Desk', 'office', 120), (5, 'Lamp', 'home', 25);`;

describe("SQL steps (real sql.js)", () => {
  let SQL: SqlJsStatic;
  beforeAll(async () => {
    SQL = await initSqlJs();
  });
  const open = () => {
    const db = new SQL.Database();
    db.exec(DATASET);
    return db;
  };
  const kinds = (steps: SqlStep[]) => steps.map((s) => s.kind);

  it("takes a SELECT apart clause by clause", () => {
    const t = sqlSteps(
      open,
      "SELECT category, COUNT(*) AS n, MAX(price) AS top FROM products WHERE price > 10 GROUP BY category HAVING COUNT(*) >= 1 ORDER BY top DESC LIMIT 2",
    );
    expect(t.error).toBeUndefined();
    expect(kinds(t.steps)).toEqual([
      "from",
      "where",
      "group",
      "having",
      "select",
      "order",
      "limit",
    ]);
    const [from, where, group, having, select, order, limit] = t.steps;
    expect(from?.caption).toBe("FROM products gives 5 rows.");
    if (where?.kind !== "where" || group?.kind !== "group" || having?.kind !== "having")
      throw new Error("shape");
    expect(where.caption).toBe("WHERE price > 10 keeps 4 of 5 rows.");
    expect(where.kept).toEqual([false, true, true, true, true]);
    expect(where.table.columns).toEqual(["id", "name", "category", "price"]);
    expect(group.caption).toBe("GROUP BY category makes 3 groups.");
    expect(group.table.rows.map((r) => r[2])).toEqual(["books", "books", "home", "office"]);
    expect(group.groups).toEqual([1, 1, 2, 3]);
    expect(having.caption).toBe("HAVING COUNT(*) >= 1 keeps 3 of 3 groups.");
    expect(select?.caption).toBe("SELECT picks 3 columns: category, n, top.");
    expect(order?.caption).toBe("ORDER BY top DESC sorts the rows.");
    expect(limit?.kind === "limit" && limit.table.rows).toEqual([
      ["office", 1, 120],
      ["books", 2, 30],
    ]);
  });

  it("shows simple queries with only the clauses they use", () => {
    const t = sqlSteps(open, "SELECT DISTINCT category FROM products");
    expect(kinds(t.steps)).toEqual(["from", "select"]);
    expect(t.steps[1]?.caption).toBe(
      "SELECT DISTINCT picks 1 column: category, without duplicate rows.",
    );
  });

  it("shows a table before and after a change", () => {
    const t = sqlSteps(open, "UPDATE products SET price = price * 2 WHERE category = 'books'");
    expect(kinds(t.steps)).toEqual(["before", "after"]);
    const [before, after] = t.steps;
    if (before?.kind !== "before" || after?.kind !== "after") throw new Error("shape");
    expect(before.status).toEqual(["same", "changed", "changed", "same", "same"]);
    expect(after.caption).toBe("After UPDATE: 0 added, 2 changed, 0 removed.");
    expect(after.table.rows[1]).toEqual([2, "Book", "books", 24]);
    const del = sqlSteps(open, "DELETE FROM products WHERE price < 2");
    expect(del.steps[1]?.caption).toBe("After DELETE: 0 added, 0 changed, 1 removed.");
    const ins = sqlSteps(
      open,
      "INSERT INTO products (name, category, price) VALUES ('Mug', 'home', 8)",
    );
    const insAfter = ins.steps[1];
    expect(insAfter?.kind === "after" && insAfter.status.at(-1)).toBe("added");
  });

  it("falls back to the result and the query plan, saying why", () => {
    const t = sqlSteps(
      open,
      "WITH cheap AS (SELECT * FROM products WHERE price < 20) SELECT name FROM cheap",
    );
    expect(t.note).toMatch(/WITH/);
    expect(kinds(t.steps)).toEqual(["result", "plan"]);
    const plan = t.steps[1];
    expect(plan?.kind === "plan" && plan.plan.length).toBeGreaterThan(0);
  });

  it("reports errors as written and refuses several statements", () => {
    expect(sqlSteps(open, "SELECT nope FROM products").error).toMatch(/no such column: nope/);
    expect(sqlSteps(open, "SELECT 1 FROM products; SELECT 2 FROM products").error).toMatch(
      /one statement/,
    );
  });

  it("caps the rows shown but reports the full count", () => {
    const big = () => {
      const db = new SQL.Database();
      db.exec(
        "CREATE TABLE n (x INTEGER); WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 500) INSERT INTO n SELECT x FROM c;",
      );
      return db;
    };
    const t = sqlSteps(big, "SELECT x FROM n WHERE x % 2 = 0");
    const from = t.steps[0];
    expect(from?.kind === "from" && [from.table.rows.length, from.table.total]).toEqual([200, 500]);
    expect(t.steps[1]?.caption).toBe("WHERE x % 2 = 0 keeps 100 of 500 rows.");
  });
});
