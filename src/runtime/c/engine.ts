import {
  ConsoleStdout,
  Fd,
  File as WasiFile,
  PreopenDirectory,
  WASI,
  wasi as defs,
} from "@bjorn3/browser_wasi_shim";
import type { RunRequest, RunResult } from "../protocol";

type Sink = (stream: "stdout" | "stderr", text: string) => void;
type EngineResult = Pick<RunResult, "exit_code" | "check_passed">;

/** `runClang` from the bundled `@yowasp/clang` (its compiler data comes from the runtime pack). */
export type RunClang = (
  args: string[],
  files: Record<string, string | Uint8Array>,
  options: {
    stdout?: ((bytes: Uint8Array | null) => void) | null;
    stderr?: ((bytes: Uint8Array | null) => void) | null;
  },
) => Promise<Record<string, unknown>>;

/** C17 with warnings, compiled to a WASI program (ADR-0015). */
export const COMPILE_ARGS = ["clang", "-std=c17", "-O1", "-Wall", "-o", "main.wasm", "main.c"];

export interface Compiled {
  module: WebAssembly.Module | null;
  /** Compiler warnings and errors, as clang printed them (`main.c:3:5: error: …`). */
  diagnostics: string;
}

export async function compileC(runClang: RunClang, source: string): Promise<Compiled> {
  const decoder = new TextDecoder();
  let diagnostics = "";
  const collect = (bytes: Uint8Array | null) => {
    if (bytes) diagnostics += decoder.decode(bytes, { stream: true });
  };
  try {
    const out = await runClang(
      COMPILE_ARGS,
      { "main.c": source },
      { stdout: collect, stderr: collect },
    );
    const wasm = out["main.wasm"];
    if (!(wasm instanceof Uint8Array))
      return { module: null, diagnostics: diagnostics || "The compiler produced no program." };
    // Copy into a plain ArrayBuffer: the compiler may hand back a view of shared memory.
    return { module: await WebAssembly.compile(new Uint8Array(wasm).buffer), diagnostics };
  } catch (e: unknown) {
    // `Exit` from the compiler: the diagnostics explain why.
    return {
      module: null,
      diagnostics: diagnostics || (e instanceof Error ? e.message : "The compiler stopped."),
    };
  }
}

/** Standard input for the program: given text, or lines from the learner (interactive). */
class StdinFd extends Fd {
  private pending = new Uint8Array(0);
  private ended = false;
  private readonly encoder = new TextEncoder();

  constructor(private readonly next: () => string | null) {
    super();
  }

  override fd_fdstat_get() {
    const fdstat = new defs.Fdstat(defs.FILETYPE_CHARACTER_DEVICE, 0);
    fdstat.fs_rights_base = BigInt(defs.RIGHTS_FD_READ);
    return { ret: 0, fdstat };
  }

  override fd_read(size: number) {
    if (this.pending.length === 0 && !this.ended) {
      const text = this.next();
      if (text === null) this.ended = true;
      else this.pending = this.encoder.encode(text);
    }
    const data = this.pending.slice(0, size);
    this.pending = this.pending.slice(data.length);
    // After end-of-file, an interactive program may ask again; let the learner answer.
    if (this.ended && data.length === 0) this.ended = false;
    return { ret: 0, data };
  }
}

/** Runs a compiled program with in-memory files only: no sockets, no host filesystem. */
export async function runProgram(
  module: WebAssembly.Module,
  request: RunRequest & { args?: string[] },
  sink: Sink,
  readLine?: () => string | null,
): Promise<EngineResult> {
  let given = request.stdin === "" ? null : request.stdin;
  const next =
    readLine ??
    (() => {
      const text = given;
      given = null;
      return text;
    });
  const out = new TextDecoder();
  const err = new TextDecoder();
  const encoder = new TextEncoder();
  const files = new Map(
    Object.entries(request.files ?? {}).map(([name, text]) => [
      name,
      new WasiFile(encoder.encode(text), { readonly: true }),
    ]),
  );
  const wasi = new WASI(
    ["main", ...(request.args ?? [])],
    [],
    [
      new StdinFd(next),
      new ConsoleStdout((bytes) => sink("stdout", out.decode(bytes, { stream: true }))),
      new ConsoleStdout((bytes) => sink("stderr", err.decode(bytes, { stream: true }))),
      new PreopenDirectory(".", files),
    ],
  );
  const instance = (await WebAssembly.instantiate(module, {
    wasi_snapshot_preview1: wasi.wasiImport,
  })) as unknown as {
    exports: { memory: WebAssembly.Memory; _start: () => unknown };
  };
  try {
    return { exit_code: wasi.start(instance), check_passed: null };
  } catch (e: unknown) {
    // A trap (out-of-bounds access, unreachable, stack overflow) ends the program.
    sink("stderr", `\nThe program crashed: ${e instanceof Error ? e.message : String(e)}\n`);
    return { exit_code: 134, check_passed: null };
  }
}
