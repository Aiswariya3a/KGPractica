/**
 * Regex checks (ADR-0018). A string "matches" when the pattern matches the whole string
 * (Python `re.fullmatch` semantics), for both flavors. Groups are compared on the full match.
 */

export type RegexFlag = "ignore_case" | "multiline" | "dot_all" | "verbose";
export type RegexFlavor = "python" | "javascript";

export interface RegexCase {
  pattern: string;
  flags: RegexFlag[];
  must_match: string[];
  must_not_match: string[];
  groups: { input: string; expected: (string | null)[] }[];
}

/** What the engine reports; `groups` holds the actual groups (`null` when no full match). */
export interface RegexRun {
  error?: string;
  must_match: boolean[];
  must_not_match: boolean[];
  groups: ((string | null)[] | null)[];
}

export const CASE_FILE = "case.json";

/** Runs in the Python worker with the case in `case.json`; prints one JSON line. */
export const PYTHON_REGEX_PROGRAM = String.raw`
import json, re
case = json.load(open("case.json", encoding="utf-8"))
FLAGS = {"ignore_case": re.IGNORECASE, "multiline": re.MULTILINE, "dot_all": re.DOTALL, "verbose": re.VERBOSE}
flags = 0
for name in case["flags"]:
    flags |= FLAGS[name]
try:
    rx = re.compile(case["pattern"], flags)
except re.error as e:
    print(json.dumps({"error": str(e), "must_match": [], "must_not_match": [], "groups": []}))
    raise SystemExit(0)

def groups(text):
    m = rx.fullmatch(text)
    return None if m is None else list(m.groups())

print(json.dumps({
    "must_match": [rx.fullmatch(s) is not None for s in case["must_match"]],
    "must_not_match": [rx.fullmatch(s) is None for s in case["must_not_match"]],
    "groups": [groups(g["input"]) for g in case["groups"]],
}))
`;

const JS_FLAGS: Record<RegexFlag, string | null> = {
  ignore_case: "i",
  multiline: "m",
  dot_all: "s",
  verbose: null,
};

/** JavaScript flavor, run inside the regex worker. */
export function evaluateJs(c: RegexCase): RegexRun {
  const empty = { must_match: [], must_not_match: [], groups: [] };
  if (c.flags.includes("verbose"))
    return { error: "JavaScript patterns don't support the verbose flag", ...empty };
  const flags = c.flags.map((f) => JS_FLAGS[f] ?? "").join("");
  let rx: RegExp;
  try {
    // Sticky at 0 and "no character after", so the whole string must match even with `m`.
    rx = new RegExp(`(?:${c.pattern})(?![\\s\\S])`, `${flags}uy`);
  } catch (e: unknown) {
    return { error: e instanceof Error ? e.message : "invalid pattern", ...empty };
  }
  const full = (text: string): RegExpExecArray | null => {
    rx.lastIndex = 0;
    return rx.exec(text);
  };
  return {
    must_match: c.must_match.map((s) => full(s) !== null),
    must_not_match: c.must_not_match.map((s) => full(s) === null),
    groups: c.groups.map((g) => {
      const m = full(g.input);
      return m ? m.slice(1).map((v) => v ?? null) : null;
    }),
  };
}

export function groupsMatch(
  expected: (string | null)[],
  actual: (string | null)[] | null,
): boolean {
  return (
    actual !== null &&
    actual.length === expected.length &&
    actual.every((v, i) => v === expected[i])
  );
}

function isRun(value: unknown): value is RegexRun {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return Array.isArray(v.must_match) && Array.isArray(v.must_not_match) && Array.isArray(v.groups);
}

/** Parses the engine's JSON line; anything else is reported as an error. */
export function parseRun(stdout: string): RegexRun | null {
  try {
    const value: unknown = JSON.parse(stdout.trim().split("\n").at(-1) ?? "");
    return isRun(value) ? value : null;
  } catch {
    return null;
  }
}
