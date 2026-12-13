// @vitest-environment node
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { loadPyodide } from "pyodide";
import { beforeAll, describe, expect, it } from "vitest";
import { RuntimeClient } from "./client";
import type { WorkerLike } from "./client";
import type { FromWorker, ToWorker } from "./protocol";
import { createPythonEngine } from "./python/engine";
import type { PythonEngine } from "./python/engine";
import { CASE_FILE, evaluateJs, groupsMatch } from "./regex/cases";
import type { RegexCase } from "./regex/cases";
import { checkGreen, checkRed, checkRegex, runSuite } from "./tdd";
import { evaluateMatchesJs, findMatches, utf16Offset } from "./regex/matches";
import type { MatchCase } from "./regex/matches";

const require = createRequire(import.meta.url);

/** Runs a real engine in-process behind the worker protocol. */
function inProcess(
  run: (m: Extract<ToWorker, { type: "run" }>) => { stdout: string; stderr: string; exit: number },
) {
  return new RuntimeClient(() => {
    const w: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate: () => undefined,
      postMessage: (m: ToWorker) =>
        queueMicrotask(() => {
          const emit = (data: FromWorker) => w.onmessage?.({ data } as MessageEvent<FromWorker>);
          if (m.type === "init") emit({ type: "ready", meta: { engine: "test", version: "1" } });
          if (m.type !== "run") return;
          const r = run(m);
          if (r.stdout) emit({ type: "output", id: m.id, stream: "stdout", text: r.stdout });
          if (r.stderr) emit({ type: "output", id: m.id, stream: "stderr", text: r.stderr });
          emit({ type: "run-result", id: m.id, result: { exit_code: r.exit, check_passed: null } });
        }),
    };
    return w;
  }, "/");
}

const REFERENCE = "def add(a, b):\n    return a + b\n";
const HARNESS = {
  reference_solution: REFERENCE,
  mutants: [
    { id: "sub", code: "def add(a, b):\n    return a - b\n" },
    { id: "first", code: "def add(a, b):\n    return a\n" },
  ],
  hidden_tests:
    "import unittest\nclass Hidden(unittest.TestCase):\n    def test_negative(self):\n        self.assertEqual(add(-2, -3), -5)\n",
};
const GOOD_TESTS =
  "import unittest\nfrom solution import add\nclass T(unittest.TestCase):\n    def test_sum(self):\n        self.assertEqual(add(2, 3), 5)\n";
const WEAK_TESTS =
  "import unittest\nclass T(unittest.TestCase):\n    def test_zero(self):\n        self.assertEqual(add(0, 0), 0)\n";

describe("TDD and regex checks (real Pyodide)", () => {
  let py: RuntimeClient;
  beforeAll(async () => {
    const pyodide = await loadPyodide({
      indexURL: dirname(require.resolve("pyodide/package.json")),
    });
    const engine: PythonEngine = createPythonEngine(pyodide);
    py = inProcess((m) => {
      const out = { stdout: "", stderr: "" };
      const r = engine.run(m.request, (s, t) => (out[s] += t));
      return { ...out, exit: r.exit_code ?? 1 };
    });
  }, 120_000);

  it("runs unittest suites against an implementation", async () => {
    expect(await runSuite(py, REFERENCE, GOOD_TESTS)).toMatchObject({
      ran: 1,
      failures: 0,
      errors: 0,
      timedOut: false,
    });
    const failing = await runSuite(py, "def add(a, b):\n    return 0\n", GOOD_TESTS);
    expect(failing.failures).toBe(1);
    expect(failing.report).toContain("test_sum");
    expect((await runSuite(py, "def add(:", GOOD_TESTS)).error).toMatch(
      /implementation could not run: SyntaxError/,
    );
    expect((await runSuite(py, REFERENCE, "import nope")).error).toMatch(/tests could not run/);
    expect((await runSuite(py, REFERENCE, "import unittest\n")).ran).toBe(0);
  });

  it("red: tests must pass on the reference and fail on every mutant", async () => {
    const strong = await checkRed(py, HARNESS, GOOD_TESTS);
    expect(strong.passed).toBe(true);
    expect(strong.mutants).toEqual([
      { id: "sub", caught: true },
      { id: "first", caught: true },
    ]);
    const weak = await checkRed(py, HARNESS, WEAK_TESTS);
    expect(weak.passed).toBe(false);
    expect(weak.mutants).toEqual([
      { id: "sub", caught: false },
      { id: "first", caught: false },
    ]);
    expect((await checkRed(py, HARNESS, "import unittest\n")).passed).toBe(false);
  });

  it("green: the implementation passes the learner's and the hidden tests", async () => {
    expect((await checkGreen(py, HARNESS, GOOD_TESTS, REFERENCE)).passed).toBe(true);
    const abs = "def add(a, b):\n    return abs(a) + abs(b)\n";
    const g = await checkGreen(py, HARNESS, GOOD_TESTS, abs);
    expect(g.own.failures).toBe(0);
    expect(g.hidden.failures).toBe(1);
    expect(g.passed).toBe(false);
    const noHidden = { ...HARNESS, hidden_tests: "import unittest\n" };
    expect((await checkGreen(py, noHidden, GOOD_TESTS, REFERENCE)).passed).toBe(true);
  });

  it("checks Python-flavor patterns with full-match semantics", async () => {
    const c: RegexCase = {
      pattern: "(\\d{4})-(\\d{2})?",
      flags: [],
      must_match: ["2024-12", "2024-"],
      must_not_match: ["24-12", "x2024-12"],
      groups: [
        { input: "2024-12", expected: ["2024", "12"] },
        { input: "2024-", expected: ["2024", null] },
      ],
    };
    const r = await checkRegex(py, c, true);
    expect(r.error).toBeUndefined();
    expect(r.must_match).toEqual([true, true]);
    expect(r.must_not_match).toEqual([true, true]);
    expect(r.groups).toEqual([
      ["2024", "12"],
      ["2024", null],
    ]);
    const verbose = await checkRegex(
      py,
      { ...c, pattern: "\\d{4}  # year\n-\\d{2}", flags: ["verbose"], groups: [] },
      true,
    );
    expect(verbose.must_match).toEqual([true, false]);
    const broken = await checkRegex(py, { ...c, pattern: "(" }, true);
    expect(broken.error).toMatch(/missing \)/);
    expect(broken.must_match).toEqual([false, false]);
  });
});

describe("regex matches for viz:regex@1", () => {
  const CASE: MatchCase = {
    mode: "matches",
    pattern: "(\\d+)(-x)?",
    flags: [],
    samples: ["a 12-x b 7", "😀 42", "none"],
  };

  it("finds every match with group spans in UTF-16 offsets (Python)", async () => {
    const pyodide = await loadPyodide({
      indexURL: dirname(require.resolve("pyodide/package.json")),
    });
    const engine = createPythonEngine(pyodide);
    const py = inProcess((m) => {
      const out = { stdout: "", stderr: "" };
      const r = engine.run(m.request, (st, t) => (out[st] += t));
      return { ...out, exit: r.exit_code ?? 1 };
    });
    const r = await findMatches(py, CASE, true);
    expect(r.error).toBeUndefined();
    expect(r.samples[0]?.matches).toEqual([
      {
        start: 2,
        end: 6,
        groups: [
          [2, 4],
          [4, 6],
        ],
      },
      { start: 9, end: 10, groups: [[9, 10], null] },
    ]);
    // "😀" is one code point but two UTF-16 units.
    expect(r.samples[1]?.matches[0]).toMatchObject({ start: 3, end: 5 });
    expect(r.samples[2]?.matches).toEqual([]);
    const named = await findMatches(py, { ...CASE, pattern: "(?P<n>\\d)", samples: ["1"] }, true);
    expect(named.samples[0]?.matches[0]?.groups).toEqual([[0, 1]]);
    expect((await findMatches(py, { ...CASE, pattern: "(" }, true)).error).toMatch(/missing \)/);
  }, 120_000);

  it("gives the same answers for JavaScript", () => {
    const r = evaluateMatchesJs(CASE);
    expect(r.samples[0]?.matches).toEqual([
      {
        start: 2,
        end: 6,
        groups: [
          [2, 4],
          [4, 6],
        ],
      },
      { start: 9, end: 10, groups: [[9, 10], null] },
    ]);
    expect(r.samples[1]?.matches[0]).toMatchObject({ start: 3, end: 5 });
    expect(
      evaluateMatchesJs({ ...CASE, pattern: "x*", samples: ["y".repeat(150)] }).samples[0],
    ).toMatchObject({ more: true });
    expect(evaluateMatchesJs({ ...CASE, flags: ["verbose"] }).error).toMatch(/verbose/);
    expect(utf16Offset("😀ab", 2)).toBe(3);
  });
});

describe("JavaScript-flavor patterns", () => {
  const base: RegexCase = {
    pattern: "a|ab",
    flags: [],
    must_match: ["ab", "a"],
    must_not_match: ["abc", ""],
    groups: [],
  };

  it("matches the whole string, backtracking like fullmatch", () => {
    expect(evaluateJs(base)).toEqual({
      must_match: [true, true],
      must_not_match: [true, true],
      groups: [],
    });
  });

  it("keeps whole-string matching with the multiline flag", () => {
    const r = evaluateJs({
      ...base,
      pattern: "^a$",
      flags: ["multiline"],
      must_match: ["a"],
      must_not_match: ["a\nb"],
    });
    expect(r.must_match).toEqual([true]);
    expect(r.must_not_match).toEqual([true]);
  });

  it("reports groups, flags and errors", () => {
    const r = evaluateJs({
      ...base,
      pattern: "(x)?(y)",
      flags: ["ignore_case"],
      must_match: ["XY"],
      must_not_match: [],
      groups: [{ input: "y", expected: [null, "y"] }],
    });
    expect(r.must_match).toEqual([true]);
    expect(r.groups).toEqual([[null, "y"]]);
    expect(groupsMatch([null, "y"], r.groups[0] ?? null)).toBe(true);
    expect(groupsMatch(["x"], null)).toBe(false);
    expect(evaluateJs({ ...base, pattern: "(" }).error).toBeDefined();
    expect(evaluateJs({ ...base, flags: ["verbose"] }).error).toMatch(/verbose/);
  });

  it("is checked through the regex worker protocol", async () => {
    const client = inProcess((m) => {
      const text = m.request.files?.[CASE_FILE] ?? "{}";
      return {
        stdout: `${JSON.stringify(evaluateJs(JSON.parse(text) as RegexCase))}\n`,
        stderr: "",
        exit: 0,
      };
    });
    expect((await checkRegex(client, base, false)).must_match).toEqual([true, true]);
  });
});
