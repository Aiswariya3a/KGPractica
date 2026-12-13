import type { RuntimeClient } from "./client";
import { CASE_FILE, parseRun, PYTHON_REGEX_PROGRAM } from "./regex/cases";
import type { RegexCase, RegexRun } from "./regex/cases";

/**
 * Test-driven development checks (ADR-0018), Python `unittest` only. The implementation is
 * importable as `solution` and its names are also visible to the tests directly.
 */
export const TDD_FILE = "tdd.json";

export const TDD_PROGRAM = String.raw`
import io, json, sys, types, unittest
case = json.load(open("tdd.json", encoding="utf-8"))

def report(**fields):
    base = {"ran": 0, "failures": 0, "errors": 0, "report": ""}
    base.update(fields)
    print(json.dumps(base))
    raise SystemExit(0)

solution = types.ModuleType("solution")
try:
    exec(compile(case["impl"], "solution.py", "exec"), solution.__dict__)
except BaseException as e:
    report(error=f"The implementation could not run: {type(e).__name__}: {e}")
sys.modules["solution"] = solution

ns = dict(solution.__dict__)
ns["__name__"] = "test_solution"
before = set(ns)
try:
    exec(compile(case["tests"], "test_solution.py", "exec"), ns)
except BaseException as e:
    report(error=f"The tests could not run: {type(e).__name__}: {e}")

loader = unittest.TestLoader()
suite = unittest.TestSuite()
for name, obj in list(ns.items()):
    if name in before:
        continue
    if isinstance(obj, type) and issubclass(obj, unittest.TestCase) and obj is not unittest.TestCase:
        suite.addTests(loader.loadTestsFromTestCase(obj))
stream = io.StringIO()
result = unittest.TextTestRunner(stream=stream, verbosity=2).run(suite)
report(ran=result.testsRun, failures=len(result.failures), errors=len(result.errors), report=stream.getvalue()[-4000:])
`;

export interface SuiteResult {
  ran: number;
  failures: number;
  errors: number;
  report: string;
  error?: string;
  timedOut: boolean;
}

export function suitePassed(r: SuiteResult): boolean {
  return !r.timedOut && r.error === undefined && r.ran > 0 && r.failures === 0 && r.errors === 0;
}

function suiteFailed(r: SuiteResult): boolean {
  return r.timedOut || r.error !== undefined || r.failures > 0 || r.errors > 0;
}

function parseSuite(stdout: string): Omit<SuiteResult, "timedOut"> | null {
  try {
    const v = JSON.parse(stdout.trim().split("\n").at(-1) ?? "") as Record<string, unknown>;
    if (typeof v.ran !== "number" || typeof v.failures !== "number" || typeof v.errors !== "number")
      return null;
    return {
      ran: v.ran,
      failures: v.failures,
      errors: v.errors,
      report: typeof v.report === "string" ? v.report : "",
      ...(typeof v.error === "string" ? { error: v.error } : {}),
    };
  } catch {
    return null;
  }
}

export async function runSuite(
  client: RuntimeClient,
  impl: string,
  tests: string,
): Promise<SuiteResult> {
  const r = await client.run({
    source: TDD_PROGRAM,
    stdin: "",
    files: { [TDD_FILE]: JSON.stringify({ impl, tests }) },
  });
  if (r.timed_out)
    return {
      ran: 0,
      failures: 0,
      errors: 0,
      report: "",
      error: "The tests ran longer than the time limit.",
      timedOut: true,
    };
  const parsed = parseSuite(r.stdout);
  // Output printed by the learner's code comes before the report line; a crash leaves no report.
  return parsed
    ? { ...parsed, timedOut: false }
    : {
        ran: 0,
        failures: 0,
        errors: 0,
        report: r.stderr,
        error: "The tests stopped unexpectedly.",
        timedOut: false,
      };
}

export interface Harness {
  reference_solution: string;
  mutants: { id: string; code: string }[];
  hidden_tests: string;
}

export interface RedCheck {
  /** The learner's tests pass on the author's correct solution. */
  reference: SuiteResult;
  /** Each mutant must make at least one of the learner's tests fail. */
  mutants: { id: string; caught: boolean }[];
  passed: boolean;
}

export async function checkRed(
  client: RuntimeClient,
  harness: Harness,
  tests: string,
): Promise<RedCheck> {
  const reference = await runSuite(client, harness.reference_solution, tests);
  const mutants: RedCheck["mutants"] = [];
  for (const m of harness.mutants)
    mutants.push({ id: m.id, caught: suiteFailed(await runSuite(client, m.code, tests)) });
  return { reference, mutants, passed: suitePassed(reference) && mutants.every((m) => m.caught) };
}

export interface GreenCheck {
  /** The learner's tests on the learner's implementation. */
  own: SuiteResult;
  /** The author's hidden tests on the learner's implementation. */
  hidden: SuiteResult;
  passed: boolean;
}

export async function checkGreen(
  client: RuntimeClient,
  harness: Harness,
  tests: string,
  impl: string,
): Promise<GreenCheck> {
  const own = await runSuite(client, impl, tests);
  const hidden = await runSuite(client, impl, harness.hidden_tests);
  // An author may ship no hidden tests; then only the learner's own tests count.
  const hiddenOk =
    suitePassed(hidden) || (hidden.ran === 0 && hidden.error === undefined && !hidden.timedOut);
  return { own, hidden, passed: suitePassed(own) && hiddenOk };
}

/** Regex checks stop quickly: a pattern that backtracks for this long is broken anyway. */
export const REGEX_TIME_LIMIT_MS = 3000;

export async function checkRegex(
  client: RuntimeClient,
  c: RegexCase,
  python: boolean,
): Promise<RegexRun> {
  const empty = {
    must_match: c.must_match.map(() => false),
    must_not_match: c.must_not_match.map(() => false),
    groups: c.groups.map(() => null),
  };
  const r = await client.run(
    {
      source: python ? PYTHON_REGEX_PROGRAM : "",
      stdin: "",
      files: { [CASE_FILE]: JSON.stringify(c) },
    },
    { timeoutMs: REGEX_TIME_LIMIT_MS },
  );
  if (r.timed_out) {
    return {
      ...empty,
      error:
        "The pattern took too long on these strings (it probably backtracks too much). Simplify it.",
    };
  }
  const run = parseRun(r.stdout);
  if (!run) return { ...empty, error: r.stderr.trim() || "The pattern could not be checked." };
  return run.error !== undefined ? { ...empty, error: run.error } : run;
}
