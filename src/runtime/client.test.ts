import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RuntimeClient } from "./client";
import type { WorkerLike } from "./client";
import type { FromWorker, ToWorker } from "./protocol";
import { readStdin } from "./stdin";

/** A scripted worker: `respond` decides what the "engine" does with each message. */
class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  received: ToWorker[] = [];
  constructor(private readonly respond: (m: ToWorker, w: FakeWorker) => void) {}
  postMessage(message: ToWorker) {
    this.received.push(message);
    queueMicrotask(() => this.respond(message, this));
  }
  emit(message: FromWorker) {
    if (!this.terminated) this.onmessage?.({ data: message } as MessageEvent<FromWorker>);
  }
  terminate() {
    this.terminated = true;
  }
}

const READY: FromWorker = { type: "ready", meta: { engine: "fake", version: "1" } };

function echoEngine(m: ToWorker, w: FakeWorker) {
  if (m.type === "init") w.emit(READY);
  if (m.type === "run") {
    w.emit({ type: "output", id: m.id, stream: "stdout", text: `ran ${m.request.source}\n` });
    w.emit({ type: "run-result", id: m.id, result: { exit_code: 0, check_passed: null } });
  }
  if (m.type === "query")
    w.emit({
      type: "query-result",
      id: m.id,
      result: { columns: ["a"], rows: [[1]], truncated: false },
    });
}

describe("RuntimeClient", () => {
  let workers: FakeWorker[];
  beforeEach(() => {
    workers = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function client(
    respond: (m: ToWorker, w: FakeWorker) => void,
    limits = { runMs: 1000, loadMs: 1000, outputChars: 100 },
    interactive = false,
  ) {
    return new RuntimeClient(
      () => {
        const w = new FakeWorker(respond);
        workers.push(w);
        return w;
      },
      "/runtimes/fake/",
      limits,
      interactive,
    );
  }

  it("starts once, streams output and returns the result", async () => {
    const c = client(echoEngine);
    const streamed: string[] = [];
    const r = await c.run({ source: "a", stdin: "" }, { onOutput: (_s, t) => streamed.push(t) });
    expect(r).toEqual({
      stdout: "ran a\n",
      stderr: "",
      exit_code: 0,
      check_passed: null,
      timed_out: false,
      output_limited: false,
    });
    expect(streamed).toEqual(["ran a\n"]);
    await c.run({ source: "b", stdin: "" });
    expect(workers).toHaveLength(1);
    expect(workers[0]?.received[0]).toEqual({ type: "init", baseUrl: "/runtimes/fake/" });
    expect(c.runtimeMeta()).toEqual({ engine: "fake", version: "1" });
    expect((await c.query({ source: "select" })).rows).toEqual([[1]]);
  });

  it("runs jobs one at a time in order", async () => {
    const c = client(echoEngine);
    const results = await Promise.all([
      c.run({ source: "1", stdin: "" }),
      c.run({ source: "2", stdin: "" }),
    ]);
    expect(results.map((r) => r.stdout)).toEqual(["ran 1\n", "ran 2\n"]);
  });

  it("stops a run at the time limit and starts a fresh worker next time", async () => {
    vi.useFakeTimers();
    const c = client((m, w) => {
      if (m.type === "init") w.emit(READY);
      if (m.type === "run" && m.request.source === "loop") {
        w.emit({ type: "output", id: m.id, stream: "stdout", text: "partial" });
      } else echoEngine(m, w);
    });
    const pending = c.run({ source: "loop", stdin: "" }, { timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(499);
    expect(workers[0]?.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const r = await pending;
    expect(r).toMatchObject({ timed_out: true, exit_code: null, stdout: "partial" });
    expect(workers[0]?.terminated).toBe(true);
    const next = await c.run({ source: "ok", stdin: "" });
    expect(next.stdout).toBe("ran ok\n");
    expect(workers).toHaveLength(2);
  });

  it("never allows more than the global time limit", async () => {
    vi.useFakeTimers();
    const c = client((m, w) => {
      if (m.type === "init") w.emit(READY);
    });
    const pending = c.run({ source: "loop", stdin: "" }, { timeoutMs: 99_999 });
    await vi.advanceTimersByTimeAsync(1000);
    expect((await pending).timed_out).toBe(true);
  });

  it("stops a run that prints more than the output limit", async () => {
    const c = client((m, w) => {
      if (m.type === "init") w.emit(READY);
      if (m.type === "run")
        for (let i = 0; i < 20; i += 1)
          w.emit({ type: "output", id: m.id, stream: "stdout", text: "0123456789" });
    });
    const r = await c.run({ source: "spam", stdin: "" });
    expect(r.output_limited).toBe(true);
    expect(r.exit_code).toBeNull();
    expect(r.stdout.length).toBeLessThanOrEqual(110);
    expect(r.stderr).toContain("Output limit reached");
    expect(workers[0]?.terminated).toBe(true);
  });

  it("reports a start failure and can retry", async () => {
    let attempt = 0;
    const c = client((m, w) => {
      if (m.type !== "init") return echoEngine(m, w);
      attempt += 1;
      if (attempt === 1) w.emit({ type: "init-error", message: "wasm missing" });
      else w.emit(READY);
    });
    await expect(c.run({ source: "a", stdin: "" })).rejects.toThrow("wasm missing");
    expect(c.status).toBe("failed");
    expect((await c.run({ source: "a", stdin: "" })).exit_code).toBe(0);
    expect(c.status).toBe("ready");
  });

  it("times out a stuck start", async () => {
    vi.useFakeTimers();
    const c = client(() => undefined);
    const pending = c.start();
    const assertion = expect(pending).rejects.toThrow("took too long");
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(workers[0]?.terminated).toBe(true);
  });

  it("reset stops the current job", async () => {
    const c = client((m, w) => {
      if (m.type === "init") w.emit(READY);
    });
    await c.start();
    const pending = c.run({ source: "loop", stdin: "" });
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    c.reset();
    await expect(pending).rejects.toThrow("reset");
    expect(c.status).toBe("idle");
  });

  it("ignores messages for other jobs", async () => {
    const c = client((m, w) => {
      if (m.type === "init") w.emit(READY);
      if (m.type === "run") {
        w.emit({
          type: "run-result",
          id: m.id + 100,
          result: { exit_code: 9, check_passed: null },
        });
        w.emit({ type: "run-result", id: m.id, result: { exit_code: 0, check_passed: null } });
      }
    });
    expect((await c.run({ source: "a", stdin: "" })).exit_code).toBe(0);
  });

  it("passes interactive input and does not count waiting time", async () => {
    vi.useFakeTimers();
    let buffer: SharedArrayBuffer | undefined;
    const c = client(
      (m, w) => {
        if (m.type === "init") {
          buffer = m.stdinBuffer;
          w.emit(READY);
        }
        if (m.type === "run") {
          expect(m.request.interactive).toBe(true);
          w.emit({ type: "output", id: m.id, stream: "stdout", text: "Name? " });
          w.emit({ type: "stdin-request", id: m.id });
          // The fake "worker" picks the line up once the app has written it.
          const poll = () => {
            if (!buffer || Atomics.load(new Int32Array(buffer, 0, 1), 0) === 0) {
              setTimeout(poll, 10);
              return;
            }
            const line = readStdin(buffer);
            w.emit({ type: "output", id: m.id, stream: "stdout", text: `Hi ${line ?? "?"}` });
            w.emit({ type: "run-result", id: m.id, result: { exit_code: 0, check_passed: null } });
          };
          poll();
        }
      },
      { runMs: 1000, loadMs: 1000, outputChars: 100 },
      true,
    );
    expect(c.interactive).toBe(true);
    let asked = 0;
    const pending = c.run(
      { source: "x", stdin: "", interactive: true },
      { onInputRequest: () => (asked += 1) },
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toBe(1);
    expect(workers[0]?.terminated).toBe(false);
    c.provideInput("Ada\n");
    await vi.advanceTimersByTimeAsync(20);
    const r = await pending;
    expect(r).toMatchObject({ stdout: "Name? Hi Ada\n", timed_out: false });
  });

  it("falls back to given input without cross-origin isolation", async () => {
    const c = client((m, w) => {
      if (m.type === "init") {
        expect(m.stdinBuffer).toBeUndefined();
        w.emit(READY);
      }
      if (m.type === "run") {
        expect(m.request.interactive).toBe(false);
        w.emit({ type: "run-result", id: m.id, result: { exit_code: 0, check_passed: null } });
      }
    });
    expect(c.interactive).toBe(false);
    await c.run({ source: "x", stdin: "1\n", interactive: true });
  });
});
