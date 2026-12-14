import { isObj, str } from "../activities/guards";
import type { TestRunResult } from "../ipc/bindings/TestRunResult";
import type { RuntimeClient } from "./client";
import { isCompareMode, outputsMatch } from "./compare";
import type { CompareMode } from "./compare";
import { RUN_TIME_LIMIT_MS } from "./protocol";
import type { RunResult } from "./protocol";

/** A test case (schemas/test-case.schema.json). */
export interface TestCase {
  id: string;
  name: string;
  visible: boolean;
  stdin: string;
  files?: Record<string, string>;
  args?: string[];
  expected: { stdout?: string; stderr?: string; exit_code?: number };
  compare: CompareMode;
  tolerance: number;
  timeoutMs: number;
  check?: string;
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  if (!isObj(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) if (typeof v === "string") out[k] = v;
  return out;
}

export function parseTests(raw: unknown): TestCase[] | null {
  if (!Array.isArray(raw)) return null;
  const tests: TestCase[] = [];
  for (const t of raw) {
    if (!isObj(t) || !isObj(t.expected)) return null;
    const id = str(t, "id");
    const name = str(t, "name");
    if (id === null || name === null) return null;
    const e = t.expected;
    const expected: TestCase["expected"] = {};
    if (typeof e.stdout === "string") expected.stdout = e.stdout;
    if (typeof e.stderr === "string") expected.stderr = e.stderr;
    if (typeof e.exit_code === "number") expected.exit_code = e.exit_code;
    const files = stringRecord(t.files);
    const check = str(t, "check");
    tests.push({
      id,
      name,
      visible: t.visible !== false,
      stdin: str(t, "stdin") ?? "",
      expected,
      compare: isCompareMode(t.compare) ? t.compare : "trimmed",
      tolerance: typeof t.tolerance === "number" ? t.tolerance : 0,
      timeoutMs: Math.min(
        typeof t.timeout_ms === "number" ? t.timeout_ms : RUN_TIME_LIMIT_MS,
        RUN_TIME_LIMIT_MS,
      ),
      ...(files ? { files } : {}),
      ...(Array.isArray(t.args)
        ? { args: t.args.filter((a): a is string => typeof a === "string") }
        : {}),
      ...(check !== null ? { check } : {}),
    });
  }
  return tests;
}

/** Same rule as Rust's `test_passes`; Rust re-checks on submission and is authoritative. */
export function testPasses(test: TestCase, result: RunResult): boolean {
  if (result.timed_out || result.output_limited) return false;
  const { stdout, stderr, exit_code } = test.expected;
  try {
    if (stdout !== undefined && !outputsMatch(test.compare, stdout, result.stdout, test.tolerance))
      return false;
    if (stderr !== undefined && !outputsMatch(test.compare, stderr, result.stderr, test.tolerance))
      return false;
  } catch {
    return false;
  }
  if (exit_code !== undefined && result.exit_code !== exit_code) return false;
  return test.check === undefined || result.check_passed === true;
}

/** Rust accepts at most 512 KiB per stream; longer output is cut and marked. */
export const MAX_STREAM_BYTES = 512 * 1024;
const MARK = "\n[output truncated]";

export function truncateUtf8(text: string, maxBytes = MAX_STREAM_BYTES): string {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= maxBytes) return text;
  const markBytes = new TextEncoder().encode(MARK).length;
  // `fatal: false` drops a split trailing character instead of throwing.
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.slice(0, maxBytes - markBytes))
    .replace(/\uFFFD$/, "");
  return head + MARK;
}

export interface TestOutcome {
  test: TestCase;
  result: RunResult;
  passed: boolean;
}

export interface TestRun {
  outcomes: TestOutcome[];
  /** What Rust receives for scoring. */
  results: TestRunResult[];
}

export function toSubmission(outcomes: TestOutcome[]): TestRunResult[] {
  return outcomes.map(({ test, result }) => ({
    id: test.id,
    stdout: truncateUtf8(result.stdout),
    stderr: truncateUtf8(result.stderr),
    exit_code: result.exit_code,
    timed_out: result.timed_out || result.output_limited,
    check_passed: result.check_passed,
  }));
}

/** Runs tests one after another; stdin always comes from the test (never interactive). */
export async function runTests(
  client: RuntimeClient,
  source: string,
  tests: TestCase[],
  options: {
    dataset?: string;
    onTest?: (index: number) => void;
    /** A project's other files (ADR-0022); a test's own files are added on top. */
    files?: Record<string, string>;
    /** A project's entry file name. */
    entry?: string;
  } = {},
): Promise<TestRun> {
  const outcomes: TestOutcome[] = [];
  for (const [index, test] of tests.entries()) {
    options.onTest?.(index);
    const result = await client.run(
      {
        source,
        stdin: test.stdin,
        ...(test.files || options.files ? { files: { ...options.files, ...test.files } } : {}),
        ...(options.entry !== undefined ? { entry: options.entry } : {}),
        ...(test.args ? { args: test.args } : {}),
        ...(test.check !== undefined ? { check: test.check } : {}),
        ...(options.dataset !== undefined ? { dataset: options.dataset } : {}),
      },
      { timeoutMs: test.timeoutMs },
    );
    outcomes.push({ test, result, passed: testPasses(test, result) });
  }
  return { outcomes, results: toSubmission(outcomes) };
}
