import { describe, expect, it } from "vitest";
import { parseStatement, topLevelWords } from "./clauses";

describe("SQL clause splitter", () => {
  it("splits a SELECT into its clauses", () => {
    expect(
      parseStatement(
        "SELECT category, COUNT(*) AS n FROM products p JOIN stock s ON s.id = p.id WHERE price > 10 GROUP BY category HAVING COUNT(*) > 1 ORDER BY n DESC LIMIT 3;",
      ),
    ).toEqual({
      kind: "select",
      distinct: false,
      columns: "category, COUNT(*) AS n",
      from: "products p JOIN stock s ON s.id = p.id",
      where: "price > 10",
      groupBy: "category",
      having: "COUNT(*) > 1",
      orderBy: "n DESC",
      limit: "3",
    });
  });

  it("ignores keywords inside strings, quotes, comments and subqueries", () => {
    const parsed = parseStatement(
      "SELECT 'FROM x' AS \"WHERE\", [ORDER] -- WHERE not here\nFROM t /* GROUP BY */ WHERE id IN (SELECT id FROM u WHERE ok) AND note = 'it''s LIMIT 5'",
    );
    expect(parsed).toMatchObject({
      kind: "select",
      columns: "'FROM x' AS \"WHERE\", [ORDER] -- WHERE not here",
      from: "t /* GROUP BY */",
      where: "id IN (SELECT id FROM u WHERE ok) AND note = 'it''s LIMIT 5'",
    });
    expect(parseStatement("SELECT DISTINCT name FROM t")).toMatchObject({
      distinct: true,
      columns: "name",
    });
  });

  it("recognizes changes to a table", () => {
    expect(parseStatement("UPDATE products SET price = price * 2 WHERE id = 1")).toMatchObject({
      kind: "update",
      table: "products",
    });
    expect(parseStatement("DELETE FROM products WHERE id = 1")).toMatchObject({
      kind: "delete",
      table: "products",
    });
    expect(parseStatement("INSERT OR REPLACE INTO products VALUES (3, 'x', 1)")).toMatchObject({
      kind: "insert",
      table: "products",
    });
  });

  it("explains shapes it does not take apart", () => {
    const reason = (sql: string) => {
      const p = parseStatement(sql);
      return p.kind === "unsupported" ? p.reason : "";
    };
    expect(reason("WITH x AS (SELECT 1) SELECT * FROM x")).toMatch(/WITH/);
    expect(reason("SELECT a FROM t UNION SELECT b FROM u")).toMatch(/UNION/);
    expect(reason("SELECT a, ROW_NUMBER() OVER (ORDER BY a) FROM t")).toMatch(/OVER/);
    expect(reason("SELECT 1 + 1")).toMatch(/without FROM/);
    expect(reason("SELECT 1; SELECT 2")).toMatch(/one statement/);
    expect(reason("PRAGMA table_info(t)")).toMatch(/Only SELECT/);
    expect(parseStatement("SELECT 1 FROM t; -- trailing comment")).toMatchObject({
      kind: "select",
    });
  });

  it("counts statements outside strings", () => {
    expect(topLevelWords("SELECT ';' FROM t").statements).toBe(1);
  });
});
