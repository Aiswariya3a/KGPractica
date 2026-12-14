import { OUTPUT_LIMIT_CHARS, RUN_TIME_LIMIT_MS } from "./protocol";
import { createStdinBuffer, interactiveInputAvailable, resetStdin, writeStdin } from "./stdin";
import type {
  FromWorker,
  QueryRequest,
  QueryResult,
  RunRequest,
  RunResult,
  RuntimeMeta,
  TraceRequest,
  ToWorker,
} from "./protocol";

/** The worker surface the client needs; real `Worker`s and test fakes both fit. */
export interface WorkerLike {
  postMessage(message: ToWorker): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export type RuntimeStatus = "idle" | "loading" | "ready" | "failed";

export interface RuntimeLimits {
  runMs: number;
  loadMs: number;
  outputChars: number;
  /** Compiled languages: time allowed to compile before the run limit starts (C: 60 s). */
  compileMs?: number;
}

/** Loading Pyodide can take a while on a slow disk; this bounds a stuck start. */
export const LOAD_TIME_LIMIT_MS = 60_000;

interface Job {
  id: number;
  onOutput?: (stream: "stdout" | "stderr", text: string) => void;
  stdout: string;
  stderr: string;
  /** Output went over the limit and the worker was stopped. */
  limited?: boolean;
  /** The program is blocked on standard input; the time limit is paused. */
  onInputRequest?: () => void;
  /** Compiling finished: switch from the compile limit to the run limit. */
  onRunning?: () => void;
  pause?: () => void;
  settle: (message: FromWorker) => void;
}

/**
 * Supervises one runtime worker (ADR-0015). Runs one job at a time; on a time-limit or
 * output-limit breach the worker is terminated, the job settles with what it printed, and the
 * next job starts a fresh worker.
 */
export class RuntimeClient {
  private worker: WorkerLike | null = null;
  private ready: Promise<RuntimeMeta> | null = null;
  private job: Job | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private nextId = 1;
  private meta: RuntimeMeta | null = null;
  private stdinBuffer: SharedArrayBuffer | null = null;
  private resumeTimer: (() => void) | null = null;
  status: RuntimeStatus = "idle";
  /** Python: the active course's package wheels (ADR-0023). */
  private packages: string[] = [];

  constructor(
    private readonly spawn: () => WorkerLike,
    private readonly baseUrl: string,
    private readonly limits: RuntimeLimits = {
      runMs: RUN_TIME_LIMIT_MS,
      loadMs: LOAD_TIME_LIMIT_MS,
      outputChars: OUTPUT_LIMIT_CHARS,
    },
    /** Interactive input needs SharedArrayBuffer and cross-origin isolation. */
    private readonly interactiveCapable = interactiveInputAvailable(),
    /** Extra start-up data for the worker (the C runtime pack's address). */
    private readonly packUrl?: string,
  ) {}

  /**
   * Python: the wheels to load at start (ADR-0023). A different set restarts the worker, so the
   * next run uses exactly the active course's packages.
   */
  setPackages(urls: string[]): void {
    if (urls.length === this.packages.length && urls.every((u, i) => u === this.packages[i])) {
      return;
    }
    this.packages = [...urls];
    if (this.worker) this.reset();
  }

  runtimeMeta(): RuntimeMeta | null {
    return this.meta;
  }

  /** Starts the worker if needed and resolves when the engine has loaded. */
  start(): Promise<RuntimeMeta> {
    if (this.ready) return this.ready;
    this.status = "loading";
    const worker = this.spawn();
    this.worker = worker;
    this.ready = new Promise<RuntimeMeta>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.stop("failed");
        reject(new Error("The runtime took too long to start."));
      }, this.limits.loadMs);
      worker.onmessage = (event) => {
        const message = event.data;
        if (message.type === "ready") {
          clearTimeout(timer);
          this.meta = message.meta;
          this.status = "ready";
          resolve(message.meta);
        } else if (message.type === "init-error") {
          clearTimeout(timer);
          this.stop("failed");
          reject(new Error(message.message));
        } else {
          this.route(message);
        }
      };
      worker.onerror = () => {
        clearTimeout(timer);
        const job = this.job;
        this.stop(this.status === "ready" ? "idle" : "failed");
        if (job)
          job.settle({ type: "error", id: job.id, message: "The runtime stopped unexpectedly." });
        reject(new Error("The runtime could not start."));
      };
    });
    // A failed start can be retried later.
    this.ready.catch(() => undefined);
    this.stdinBuffer = this.interactiveCapable ? createStdinBuffer() : null;
    worker.postMessage({
      type: "init",
      baseUrl: this.baseUrl,
      ...(this.stdinBuffer ? { stdinBuffer: this.stdinBuffer } : {}),
      ...(this.packUrl ? { packUrl: this.packUrl } : {}),
      ...(this.packages.length > 0 ? { packages: this.packages } : {}),
    });
    return this.ready;
  }

  /** Terminates the worker; the next job starts a new one ("Reset runtime"). */
  reset(): void {
    const job = this.job;
    this.stop("idle");
    if (job) job.settle({ type: "error", id: job.id, message: "The runtime was reset." });
  }

  /** Whether programs can read input while they run (needs cross-origin isolation). */
  get interactive(): boolean {
    return this.interactiveCapable;
  }

  /** Answers a program waiting on standard input: a line, or `null` for end-of-file. */
  provideInput(line: string | null): void {
    if (!this.stdinBuffer || !this.resumeTimer) return;
    const resume = this.resumeTimer;
    this.resumeTimer = null;
    writeStdin(this.stdinBuffer, line);
    resume();
  }

  run(
    request: RunRequest,
    options: {
      timeoutMs?: number;
      onOutput?: (stream: "stdout" | "stderr", text: string) => void;
      /** Called when an interactive program waits for a line (see `provideInput`). */
      onInputRequest?: () => void;
    } = {},
  ): Promise<RunResult> {
    return this.enqueue(async () => {
      await this.start();
      const limit = Math.min(options.timeoutMs ?? this.limits.runMs, this.limits.runMs);
      const interactive = request.interactive === true && this.stdinBuffer !== null;
      if (this.stdinBuffer) resetStdin(this.stdinBuffer);
      return new Promise<RunResult>((resolve, reject) => {
        const id = this.nextId++;
        // Time spent waiting for the learner to type does not count against the limit. A
        // compiled language first gets its compile limit, then the run limit once it runs.
        let remaining = this.limits.compileMs ?? limit;
        let startedAt = Date.now();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const expire = () => {
          this.stop("idle");
          this.job = null;
          this.resumeTimer = null;
          resolve({
            stdout: job.stdout,
            stderr: job.stderr,
            exit_code: null,
            check_passed: null,
            timed_out: true,
            output_limited: false,
          });
        };
        const arm = () => {
          startedAt = Date.now();
          timer = setTimeout(expire, remaining);
        };
        const job: Job = {
          id,
          stdout: "",
          stderr: "",
          ...(options.onOutput ? { onOutput: options.onOutput } : {}),
          ...(options.onInputRequest ? { onInputRequest: options.onInputRequest } : {}),
          onRunning: () => {
            clearTimeout(timer);
            remaining = limit;
            arm();
          },
          pause: () => {
            clearTimeout(timer);
            remaining = Math.max(0, remaining - (Date.now() - startedAt));
            this.resumeTimer = arm;
          },
          settle: (message) => {
            clearTimeout(timer);
            this.job = null;
            this.resumeTimer = null;
            if (message.type === "run-result") {
              resolve({
                ...message.result,
                stdout: job.stdout,
                stderr: job.stderr,
                timed_out: false,
                output_limited: job.limited === true,
              });
            } else if (message.type === "error") {
              reject(new Error(message.message));
            }
          },
        };
        this.job = job;
        arm();
        this.worker?.postMessage({ type: "run", id, request: { ...request, interactive } });
      });
    });
  }

  /** A step-by-step trace (Python or SQL), bounded by the run time limit. */
  trace(request: TraceRequest): Promise<unknown> {
    return this.enqueue(async () => {
      await this.start();
      return new Promise<unknown>((resolve, reject) => {
        const id = this.nextId++;
        const timer = setTimeout(() => {
          this.stop("idle");
          this.job = null;
          reject(
            new Error("The program ran longer than the time limit, so it could not be visualized."),
          );
        }, this.limits.runMs);
        this.job = {
          id,
          stdout: "",
          stderr: "",
          settle: (message) => {
            clearTimeout(timer);
            this.job = null;
            if (message.type === "trace-result") resolve(message.trace);
            else if (message.type === "error") reject(new Error(message.message));
          },
        };
        this.worker?.postMessage({ type: "trace", id, request });
      });
    });
  }

  query(request: QueryRequest, options: { timeoutMs?: number } = {}): Promise<QueryResult> {
    return this.enqueue(async () => {
      await this.start();
      const limit = Math.min(options.timeoutMs ?? this.limits.runMs, this.limits.runMs);
      return new Promise<QueryResult>((resolve, reject) => {
        const id = this.nextId++;
        const timer = setTimeout(() => {
          this.stop("idle");
          this.job = null;
          resolve({
            columns: [],
            rows: [],
            truncated: false,
            error: `The query was stopped after ${String(Math.round(limit / 1000))} seconds.`,
          });
        }, limit);
        this.job = {
          id,
          stdout: "",
          stderr: "",
          settle: (message) => {
            clearTimeout(timer);
            this.job = null;
            if (message.type === "query-result") resolve(message.result);
            else if (message.type === "error") reject(new Error(message.message));
          },
        };
        this.worker?.postMessage({ type: "query", id, request });
      });
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private route(message: FromWorker): void {
    const job = this.job;
    if (!job || !("id" in message) || message.id !== job.id) return;
    if (message.type === "phase") {
      job.onRunning?.();
      return;
    }
    if (message.type === "stdin-request") {
      job.pause?.();
      job.onInputRequest?.();
      return;
    }
    if (message.type !== "output") {
      job.settle(message);
      return;
    }
    if (message.stream === "stdout") job.stdout += message.text;
    else job.stderr += message.text;
    job.onOutput?.(message.stream, message.text);
    if (job.stdout.length + job.stderr.length > this.limits.outputChars) {
      this.stop("idle");
      this.job = null;
      job.limited = true;
      const note = "\nOutput limit reached (2 MiB). The program was stopped.\n";
      job.onOutput?.("stderr", note);
      job.stderr += note;
      job.settle({
        type: "run-result",
        id: job.id,
        result: { exit_code: null, check_passed: null },
      });
    }
  }

  private stop(status: RuntimeStatus): void {
    this.worker?.terminate();
    this.worker = null;
    this.stdinBuffer = null;
    this.resumeTimer = null;
    this.ready = null;
    this.status = status;
  }
}
