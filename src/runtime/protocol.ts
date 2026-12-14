/** Messages between the app and a runtime worker (ADR-0015). Workers have no IPC access. */

/** `regex` is the JavaScript-flavor regex checker; Python patterns use `python`. */
export type RuntimeKind = "python" | "sql" | "regex" | "c";

export interface RunRequest {
  source: string;
  /** Standard input; reading past its end gets end-of-file. */
  stdin: string;
  /** Small input files by relative path (folders allowed), placed in the in-memory filesystem. */
  files?: Record<string, string>;
  /** The program's file name, for tracebacks and `__file__` (a project's entry file). */
  entry?: string;
  /**
   * Python web projects (ADR-0024): after the program runs, send one GET request for `path`
   * straight to the WSGI app named `app` and return the page.
   */
  preview?: { path: string; app: string };
  /** Python only: assertions run after the program, in its namespace. */
  check?: string;
  /** SQL only: the dataset script loaded into a fresh in-memory database first. */
  dataset?: string;
  /** Command-line arguments (C). */
  args?: string[];
  /**
   * Python and C: read standard input from the learner while the program runs, instead of
   * `stdin`. Needs cross-origin isolation (see stdin.ts).
   */
  interactive?: boolean;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  /** `null` when the run was stopped (time or output limit). */
  exit_code: number | null;
  check_passed: boolean | null;
  /** Why `check` failed, e.g. the assertion message. */
  check_message?: string;
  timed_out: boolean;
  /** Output went over the 2 MiB limit and the run was stopped. */
  output_limited: boolean;
  /** The page a preview request returned (ADR-0024). */
  page?: PreviewPage;
}

/** One page from a learner's web app, with its own CSS and images inlined. */
export interface PreviewPage {
  /** For example `200 OK`. */
  status: string;
  content_type: string;
  /** HTML or text; empty for other content types. */
  body: string;
  truncated: boolean;
}

export interface QueryRequest {
  source: string;
  dataset?: string;
}

export type Cell = string | number | null;

export interface QueryResult {
  /** The last result set the statements produced, if any. */
  columns: string[];
  rows: Cell[][];
  /** More rows than the display limit were produced. */
  truncated: boolean;
  error?: string;
}

export interface TraceRequest {
  source: string;
  /** Python: standard input for the traced program. */
  stdin?: string;
  /** SQL: the dataset script the steps run against. */
  dataset?: string;
}

export interface RuntimeMeta {
  engine: string;
  version: string;
}

export type ToWorker =
  | {
      type: "init";
      baseUrl: string;
      stdinBuffer?: SharedArrayBuffer;
      /** C only: where the installed runtime pack's data files are served. */
      packUrl?: string;
      /** Python only: the course's verified packages (ADR-0023), loaded before any code runs. */
      packages?: string[];
    }
  | { type: "run"; id: number; request: RunRequest }
  | { type: "query"; id: number; request: QueryRequest }
  /** A step-by-step trace: Python (viz:python-trace@1) or SQL (viz:sql-steps@1). */
  | { type: "trace"; id: number; request: TraceRequest };

export type FromWorker =
  | { type: "ready"; meta: RuntimeMeta }
  | { type: "init-error"; message: string }
  | { type: "output"; id: number; stream: "stdout" | "stderr"; text: string }
  /** Compiling finished and the program started: the run time limit starts now (C). */
  | { type: "phase"; id: number; phase: "running" }
  /** The program is blocked reading standard input (interactive runs). */
  | { type: "stdin-request"; id: number }
  | {
      type: "run-result";
      id: number;
      result: Omit<RunResult, "stdout" | "stderr" | "timed_out" | "output_limited">;
    }
  | { type: "query-result"; id: number; result: QueryResult }
  /** The parsed trace; the app narrows it with `isTrace`. */
  | { type: "trace-result"; id: number; trace: unknown }
  | { type: "error"; id: number; message: string };

/** ADR-0013 limits. */
export const RUN_TIME_LIMIT_MS = 30_000;
export const OUTPUT_LIMIT_CHARS = 2 * 1024 * 1024;
/** Rows shown and submitted for a query (matches the Rust bound). */
export const QUERY_ROW_LIMIT = 10_000;
