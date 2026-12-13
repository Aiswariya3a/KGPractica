/**
 * Splits one SQL statement into top-level clauses for viz:sql-steps@1 (ADR-0016). A small
 * tokenizer skips strings, quoted names, comments and parenthesized parts, so keywords inside
 * them are ignored. Shapes it does not take apart (CTEs, set operations, window functions)
 * are reported so the viewer can fall back to the result and the query plan.
 */

export interface SelectParts {
  kind: "select";
  distinct: boolean;
  columns: string;
  from: string;
  where?: string;
  groupBy?: string;
  having?: string;
  orderBy?: string;
  limit?: string;
}

export interface DmlParts {
  kind: "insert" | "update" | "delete";
  table: string;
  statement: string;
}

export type Parsed = SelectParts | DmlParts | { kind: "unsupported"; reason: string };

interface Word {
  upper: string;
  start: number;
  end: number;
}

/** Top-level words (outside strings, comments and parentheses), with their positions. */
export function topLevelWords(sql: string): { words: Word[]; statements: number } {
  const words: Word[] = [];
  let depth = 0;
  let statements = 1;
  let i = 0;
  while (i < sql.length) {
    const c = sql[i] ?? "";
    const next = sql[i + 1] ?? "";
    if (c === "-" && next === "-") {
      const end = sql.indexOf("\n", i);
      i = end === -1 ? sql.length : end + 1;
    } else if (c === "/" && next === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 2;
    } else if (c === "'" || c === '"' || c === "`" || c === "[") {
      const close = c === "[" ? "]" : c;
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === close) {
          if (close !== "]" && sql[j + 1] === close) j += 2;
          else break;
        } else j += 1;
      }
      i = j + 1;
    } else if (c === "(") {
      depth += 1;
      i += 1;
    } else if (c === ")") {
      depth = Math.max(0, depth - 1);
      i += 1;
    } else if (c === ";") {
      if (
        sql
          .slice(i + 1)
          .trim()
          .replace(/^(--[^\n]*\n?|\/\*[\s\S]*?\*\/|\s)+/, "") !== ""
      )
        statements += 1;
      i += 1;
    } else if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < sql.length && /[A-Za-z0-9_$]/.test(sql[j] ?? "")) j += 1;
      if (depth === 0) words.push({ upper: sql.slice(i, j).toUpperCase(), start: i, end: j });
      i = j;
    } else {
      i += 1;
    }
  }
  return { words, statements };
}

const CLAUSES: [keyof Omit<SelectParts, "kind" | "distinct" | "columns">, string[]][] = [
  ["from", ["FROM"]],
  ["where", ["WHERE"]],
  ["groupBy", ["GROUP", "BY"]],
  ["having", ["HAVING"]],
  ["orderBy", ["ORDER", "BY"]],
  ["limit", ["LIMIT"]],
];

function unsupported(reason: string): Parsed {
  return { kind: "unsupported", reason };
}

export function parseStatement(source: string): Parsed {
  const sql = source.trim().replace(/;\s*$/, "");
  const { words, statements } = topLevelWords(sql);
  if (statements > 1) return unsupported("Visualize one statement at a time.");
  const first = words[0]?.upper;
  if (first === "WITH")
    return unsupported("Queries with WITH are shown as their result and query plan.");
  if (first === "INSERT" || first === "REPLACE" || first === "UPDATE" || first === "DELETE") {
    const kind = first === "UPDATE" ? "update" : first === "DELETE" ? "delete" : "insert";
    const match =
      kind === "update"
        ? /^\s*UPDATE\s+(?:OR\s+\w+\s+)?([A-Za-z_][\w$]*)/i.exec(sql)
        : kind === "delete"
          ? /^\s*DELETE\s+FROM\s+([A-Za-z_][\w$]*)/i.exec(sql)
          : /^\s*(?:INSERT|REPLACE)(?:\s+OR\s+\w+)?\s+INTO\s+([A-Za-z_][\w$]*)/i.exec(sql);
    if (!match?.[1]) return unsupported("Only changes to a named table can be shown.");
    return { kind, table: match[1], statement: sql };
  }
  if (first !== "SELECT")
    return unsupported("Only SELECT, INSERT, UPDATE and DELETE can be shown step by step.");
  for (const w of words) {
    if (["UNION", "INTERSECT", "EXCEPT", "WINDOW", "OVER"].includes(w.upper)) {
      return unsupported(`Queries with ${w.upper} are shown as their result and query plan.`);
    }
  }

  // Positions of each top-level clause keyword, in order.
  const marks: { key: (typeof CLAUSES)[number][0]; start: number; bodyStart: number }[] = [];
  for (let k = 0; k < words.length; k += 1) {
    for (const [key, seq] of CLAUSES) {
      const fits = seq.every((word, n) => words[k + n]?.upper === word);
      const lastWord = words[k + seq.length - 1];
      if (fits && lastWord && !marks.some((m) => m.key === key)) {
        marks.push({ key, start: words[k]?.start ?? 0, bodyStart: lastWord.end });
      }
    }
  }
  const order = CLAUSES.map(([key]) => key);
  const positions = marks.map((m) => order.indexOf(m.key));
  if (positions.some((p, i) => i > 0 && p <= (positions[i - 1] ?? -1)))
    return unsupported("The clauses are in an unusual order.");
  const from = marks.find((m) => m.key === "from");
  if (!from) return unsupported("A SELECT without FROM has no steps to show.");

  const selectWord = words[0];
  const afterSelect = selectWord?.end ?? 0;
  const distinct = words[1]?.upper === "DISTINCT";
  const columnsStart = distinct ? (words[1]?.end ?? afterSelect) : afterSelect;
  const parts: SelectParts = {
    kind: "select",
    distinct,
    columns: sql.slice(columnsStart, from.start).trim(),
    from: "",
  };
  marks.forEach((m, i) => {
    const end = marks[i + 1]?.start ?? sql.length;
    parts[m.key] = sql.slice(m.bodyStart, end).trim();
  });
  if (!parts.columns) return unsupported("The SELECT list is empty.");
  return parts;
}
