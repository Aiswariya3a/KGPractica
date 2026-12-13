import { describe, expect, it } from "vitest";
import { explainCError, explainPythonError, explainSqlError } from "./errors";
import { MAX_STREAM_BYTES, parseTests, testPasses, toSubmission, truncateUtf8 } from "./harness";
import type { RunResult } from "./protocol";

const ok = (stdout: string, extra: Partial<RunResult> = {}): RunResult => ({
  stdout,
  stderr: "",
  exit_code: 0,
  check_passed: null,
  timed_out: false,
  output_limited: false,
  ...extra,
});

describe("test harness", () => {
  it("parses tests with schema defaults", () => {
    const tests = parseTests([
      { id: "t1", name: "Sum", expected: { stdout: "6" } },
      {
        id: "t2",
        name: "Hidden",
        visible: false,
        stdin: "1\n",
        expected: { exit_code: 0 },
        compare: "tokens",
        timeout_ms: 99_999,
        check: "assert True",
        files: { "a.txt": "x" },
      },
    ]);
    expect(tests?.[0]).toMatchObject({
      visible: true,
      stdin: "",
      compare: "trimmed",
      tolerance: 0,
      timeoutMs: 30_000,
    });
    expect(tests?.[1]).toMatchObject({
      visible: false,
      compare: "tokens",
      timeoutMs: 30_000,
      check: "assert True",
      files: { "a.txt": "x" },
    });
    expect(parseTests([{ id: "t", name: "x" }])).toBeNull();
    expect(parseTests("nope")).toBeNull();
  });

  it("decides pass/fail like Rust", () => {
    const [t] = parseTests([{ id: "t", name: "n", expected: { stdout: "6", exit_code: 0 } }]) ?? [];
    if (!t) throw new Error("no test");
    expect(testPasses(t, ok("6\n"))).toBe(true);
    expect(testPasses(t, ok("7\n"))).toBe(false);
    expect(testPasses(t, ok("6\n", { exit_code: 1 }))).toBe(false);
    expect(testPasses(t, ok("6\n", { timed_out: true }))).toBe(false);
    expect(testPasses(t, ok("6\n", { output_limited: true }))).toBe(false);
    const [c] =
      parseTests([{ id: "c", name: "n", expected: { stdout: "" }, check: "assert x" }]) ?? [];
    if (!c) throw new Error("no test");
    expect(testPasses(c, ok("", { check_passed: true }))).toBe(true);
    expect(testPasses(c, ok("", { check_passed: false }))).toBe(false);
    expect(testPasses(c, ok("", { check_passed: null }))).toBe(false);
  });

  it("truncates long output by UTF-8 bytes for submission", () => {
    const long = "é".repeat(MAX_STREAM_BYTES);
    const cut = truncateUtf8(long);
    expect(new TextEncoder().encode(cut).length).toBeLessThanOrEqual(MAX_STREAM_BYTES);
    expect(cut.endsWith("[output truncated]")).toBe(true);
    expect(cut).not.toContain("\uFFFD");
    expect(truncateUtf8("short")).toBe("short");
    const [t] = parseTests([{ id: "t", name: "n", expected: { stdout: "" } }]) ?? [];
    if (!t) throw new Error("no test");
    const [sub] = toSubmission([
      { test: t, result: ok("x", { output_limited: true }), passed: false },
    ]);
    expect(sub).toEqual({
      id: "t",
      stdout: "x",
      stderr: "",
      exit_code: 0,
      timed_out: true,
      check_passed: null,
    });
  });
});

describe("error explanations", () => {
  it("explains Python tracebacks with the line in the learner's code", () => {
    const tb =
      "Traceback (most recent call last):\n  File \"main.py\", line 3, in <module>\n    print(y)\nNameError: name 'y' is not defined\n";
    expect(explainPythonError(tb)).toEqual({
      summary: expect.stringContaining("used before it has a value") as string,
      line: 3,
    });
    const syntax =
      '  File "main.py", line 1\n    print(1 +)\n             ^\nSyntaxError: invalid syntax\n';
    expect(explainPythonError(syntax)?.line).toBe(1);
    expect(explainPythonError("CustomError: boom")?.summary).toBe(
      "The program stopped with CustomError.",
    );
    expect(explainPythonError("just text")).toBeNull();
  });

  it("explains C compiler errors and crashes", () => {
    expect(explainCError("main.c:2:10: error: use of undeclared identifier 'x'\n")).toEqual({
      summary: "The compiler found a problem: use of undeclared identifier 'x'",
      line: 2,
    });
    expect(explainCError("main.c:1:1: warning: unused\n")).toBeNull();
    expect(explainCError("\nThe program crashed: unreachable\n")?.summary).toMatch(/crashed/);
  });

  it("explains SQLite errors", () => {
    expect(explainSqlError("Error: no such table: x\n")?.summary).toMatch(/table name/);
    expect(explainSqlError('Error: near "SELEC": syntax error\n')?.summary).toMatch(
      /couldn't read/,
    );
    expect(explainSqlError("")).toBeNull();
  });
});
