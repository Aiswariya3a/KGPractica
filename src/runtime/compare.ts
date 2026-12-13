/**
 * Output comparison modes (ADR-0015 harness), mirroring `kgpractica-domain/src/compare.rs` for
 * instant feedback. Rust re-checks every submitted result and is authoritative; both sides are
 * tested against `test-fixtures/compare-vectors.json`.
 */

export type CompareMode =
  "exact" | "trimmed" | "ignore_whitespace" | "tokens" | "unordered_lines" | "regex" | "float";

export const COMPARE_MODES: readonly CompareMode[] = [
  "exact",
  "trimmed",
  "ignore_whitespace",
  "tokens",
  "unordered_lines",
  "regex",
  "float",
];

export function isCompareMode(value: unknown): value is CompareMode {
  return typeof value === "string" && (COMPARE_MODES as readonly string[]).includes(value);
}

// Unicode White_Space, as Rust's `char::is_whitespace` defines it (JS `\s` differs slightly).
const WS =
  "\\t\\n\\v\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000";
const WS_RUN = new RegExp(`[${WS}]+`, "u");
const WS_ALL = new RegExp(`[${WS}]`, "gu");
const WS_END = new RegExp(`[${WS}]+$`, "u");

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function trimEnd(line: string): string {
  return line.replace(WS_END, "");
}

function trimmed(text: string): string {
  const lines = text.split("\n").map(trimEnd);
  let start = 0;
  while (start < lines.length && lines[start] === "") start += 1;
  let end = lines.length;
  while (end > start && lines[end - 1] === "") end -= 1;
  return lines.slice(start, end).join("\n");
}

function tokens(text: string): string[] {
  return text.split(WS_RUN).filter((t) => t !== "");
}

// Rust's `f64::from_str` grammar.
const FLOAT = /^[+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|inf|infinity|nan)$/i;

function parseFloatRust(token: string): number | null {
  if (!FLOAT.test(token)) return null;
  const lower = token.toLowerCase().replace(/^[+-]/, "");
  const sign = token.startsWith("-") ? -1 : 1;
  if (lower === "inf" || lower === "infinity") return sign * Infinity;
  if (lower === "nan") return NaN;
  return Number(token);
}

function sameArray(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Throws only for an invalid `regex` pattern (content validation rejects those). */
export function outputsMatch(
  mode: CompareMode,
  expectedRaw: string,
  actualRaw: string,
  tolerance = 0,
): boolean {
  const expected = normalizeNewlines(expectedRaw);
  const actual = normalizeNewlines(actualRaw);
  switch (mode) {
    case "exact":
      return expected === actual;
    case "trimmed":
      return trimmed(expected) === trimmed(actual);
    case "ignore_whitespace":
      return expected.replace(WS_ALL, "") === actual.replace(WS_ALL, "");
    case "tokens":
      return sameArray(tokens(expected), tokens(actual));
    case "unordered_lines": {
      const lines = (s: string) =>
        s
          .split("\n")
          .map(trimEnd)
          .filter((l) => l !== "")
          .sort();
      return sameArray(lines(expected), lines(actual));
    }
    case "regex":
      return new RegExp(`^(?:${expected})$`, "u").test(actual.replace(/\n+$/, ""));
    case "float": {
      const a = tokens(expected);
      const b = tokens(actual);
      return (
        a.length === b.length &&
        a.every((x, i) => {
          const y = b[i] ?? "";
          const fx = parseFloatRust(x);
          const fy = parseFloatRust(y);
          if (fx !== null && fy !== null && Number.isFinite(fx) && Number.isFinite(fy)) {
            return Math.abs(fx - fy) <= tolerance + 1e-12;
          }
          return x === y;
        })
      );
    }
  }
}
