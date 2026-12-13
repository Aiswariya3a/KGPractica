import { parse, traverse } from "regexp-tree";
import type { AstRegExp, CharacterClass, Expression } from "regexp-tree/ast";
import type { RegexFlag, RegexFlavor } from "../../runtime/regex/cases";

/** A railroad-diagram tree: what the pattern matches, in reading order. */
export type RNode =
  | { k: "seq"; items: RNode[] }
  | { k: "choice"; options: RNode[] }
  | { k: "term"; text: string; kind: "literal" | "class" | "any" | "anchor" | "backref" }
  | { k: "group"; label: string; body: RNode }
  | { k: "repeat"; body: RNode; min: number; max: number | null; lazy: boolean };

/** Diagrams this big are hard to read and slow to lay out; the match view still works. */
export const MAX_DIAGRAM_NODES = 200;

/** Removes whitespace and `#` comments outside character classes (Python's verbose flag). */
export function stripVerbose(pattern: string): string {
  let out = "";
  let inClass = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i] ?? "";
    if (c === "\\") {
      out += c + (pattern[i + 1] ?? "");
      i += 1;
    } else if (inClass) {
      if (c === "]") inClass = false;
      out += c;
    } else if (c === "[") {
      inClass = true;
      out += c;
    } else if (c === "#") {
      while (i < pattern.length && pattern[i] !== "\n") i += 1;
    } else if (!/\s/.test(c)) {
      out += c;
    }
  }
  return out;
}

/** Python syntax the JavaScript parser can read, for drawing only (matching uses real `re`). */
export function toJsSyntax(pattern: string, flavor: RegexFlavor, flags: RegexFlag[]): string {
  if (flavor === "javascript") return pattern;
  let p =
    flags.includes("verbose") || /^\(\?[aiLmsux]*x[aiLmsux]*\)/.test(pattern)
      ? stripVerbose(pattern)
      : pattern;
  p = p.replace(/^\(\?[aiLmsux]+\)/, "");
  p = p.replace(/\(\?P<([A-Za-z_]\w*)>/g, "(?<$1>").replace(/\(\?P=([A-Za-z_]\w*)\)/g, "\\k<$1>");
  p = p.replace(/\\A/g, "^").replace(/\\Z/g, "$").replace(/\\z/g, "$");
  return p;
}

const META: Record<string, string> = {
  "\\d": "digit",
  "\\D": "not a digit",
  "\\w": "word character",
  "\\W": "not a word character",
  "\\s": "whitespace",
  "\\S": "not whitespace",
  ".": "any character",
  "\\t": "tab",
  "\\n": "newline",
  "\\r": "carriage return",
};

function charText(value: string): string {
  return value === " " ? "space" : value;
}

function classText(c: CharacterClass): string {
  const parts = c.expressions.map((e) =>
    e.type === "ClassRange"
      ? `${e.from.value}–${e.to.value}`
      : (META[e.value] ?? charText(e.value)),
  );
  return `${c.negative ? "none of" : "one of"} ${parts.join(", ")}`;
}

function convert(e: Expression | null): RNode {
  if (!e) return { k: "seq", items: [] };
  switch (e.type) {
    case "Char": {
      if (e.kind === "meta" || e.value === ".") {
        return {
          k: "term",
          text: META[e.value] ?? e.value,
          kind: e.value === "." ? "any" : "class",
        };
      }
      return { k: "term", text: e.value, kind: "literal" };
    }
    case "CharacterClass":
      return { k: "term", text: classText(e), kind: "class" };
    case "Alternative": {
      // Adjacent plain characters read as one literal word.
      const items: RNode[] = [];
      for (const part of e.expressions) {
        const node = convert(part);
        const last = items.at(-1);
        if (
          node.k === "term" &&
          node.kind === "literal" &&
          last?.k === "term" &&
          last.kind === "literal"
        ) {
          items[items.length - 1] = { ...last, text: last.text + node.text };
        } else items.push(node);
      }
      return items.length === 1 && items[0] ? items[0] : { k: "seq", items };
    }
    case "Disjunction": {
      const options: RNode[] = [];
      const collect = (x: Expression | null) => {
        if (x?.type === "Disjunction") {
          collect(x.left);
          collect(x.right);
        } else options.push(convert(x));
      };
      collect(e);
      return { k: "choice", options };
    }
    case "Group":
      if (!e.capturing) return convert(e.expression);
      return {
        k: "group",
        label: `group ${String(e.number)}${e.name ? ` (${e.name})` : ""}`,
        body: convert(e.expression),
      };
    case "Backreference":
      return {
        k: "term",
        text: `same text as group ${String(e.kind === "name" ? e.reference : e.number)}`,
        kind: "backref",
      };
    case "Repetition": {
      const q = e.quantifier;
      let min = 0;
      let max: number | null = null;
      if (q.kind === "Range") {
        min = q.from;
        // `{n}` has to = n; `{n,}` has no `to`: no upper limit.
        max = q.to ?? null;
      } else if (q.kind === "+") min = 1;
      else if (q.kind === "?") max = 1;
      return { k: "repeat", body: convert(e.expression), min, max, lazy: !q.greedy };
    }
    case "Assertion": {
      if (e.kind === "Lookahead" || e.kind === "Lookbehind") {
        const where = e.kind === "Lookahead" ? "followed by" : "preceded by";
        return {
          k: "group",
          label: `${e.negative ? "not " : ""}${where}`,
          body: convert(e.assertion),
        };
      }
      const names: Record<string, string> = {
        "^": "start",
        $: "end",
        "\\b": "word boundary",
        "\\B": "not a word boundary",
      };
      return { k: "term", text: names[e.kind] ?? e.kind, kind: "anchor" };
    }
  }
}

function count(n: RNode): number {
  switch (n.k) {
    case "seq":
      return 1 + n.items.reduce((a, x) => a + count(x), 0);
    case "choice":
      return 1 + n.options.reduce((a, x) => a + count(x), 0);
    case "group":
    case "repeat":
      return 1 + count(n.body);
    case "term":
      return 1;
  }
}

export type Model = { ok: true; node: RNode } | { ok: false; reason: string };

export function buildModel(pattern: string, flavor: RegexFlavor, flags: RegexFlag[]): Model {
  let ast: AstRegExp;
  try {
    const source = toJsSyntax(pattern, flavor, flags).replace(/(^|[^\\])\//g, "$1\\/");
    ast = parse(`/${source}/`);
  } catch {
    return {
      ok: false,
      reason: "This pattern can't be drawn. The matches below still show what it does.",
    };
  }
  const node = convert(ast.body);
  if (count(node) > MAX_DIAGRAM_NODES)
    return { ok: false, reason: "This pattern is too large to draw clearly." };
  return { ok: true, node };
}

function times(min: number, max: number | null): string {
  if (min === 0 && max === 1) return "optionally";
  if (max === null)
    return min === 0
      ? "any number of times"
      : min === 1
        ? "one or more times"
        : `${String(min)} or more times`;
  if (min === max) return `${String(min)} ${min === 1 ? "time" : "times"}`;
  return `${String(min)} to ${String(max)} times`;
}

/** Plain-English reading of the diagram (its text equivalent, DESIGN §11 rule 10). */
export function describe(n: RNode): string {
  switch (n.k) {
    case "term":
      return n.kind === "literal"
        ? `'${n.text}'`
        : n.kind === "anchor"
          ? `the ${n.text}`
          : n.kind === "any"
            ? "any character"
            : n.text;
    case "seq":
      return n.items.length === 0 ? "nothing" : n.items.map(describe).join(", then ");
    case "choice":
      return `either ${n.options.map(describe).join(", or ")}`;
    case "group":
      return `${n.label}: [${describe(n.body)}]`;
    case "repeat":
      return n.min === 0 && n.max === 1
        ? `optionally ${describe(n.body)}`
        : `${describe(n.body)}, ${times(n.min, n.max)}${n.lazy ? " (as few as possible)" : ""}`;
  }
}

export { times };

/** Capture-group names by group number (index 0 is group 1); null when unnamed or unknown. */
export function groupNames(
  pattern: string,
  flavor: RegexFlavor,
  flags: RegexFlag[],
): (string | null)[] {
  try {
    const source = toJsSyntax(pattern, flavor, flags).replace(/(^|[^\\])\//g, "$1\\/");
    const names: (string | null)[] = [];
    traverse(parse(`/${source}/`), {
      Group(path) {
        const g = path.node;
        if (g.capturing) names[g.number - 1] = g.name ?? null;
      },
    });
    return Array.from(names, (n) => n ?? null);
  } catch {
    return [];
  }
}
