// C runtime worker (ADR-0015). Started from a blob: URL so it inherits the app's CSP.
// The compiler's JavaScript is the app's pinned copy; its data comes from the verified pack.
import { OUTPUT_LIMIT_CHARS } from "../protocol";
import type { ToWorker } from "../protocol";
import { lockDownNetwork } from "../sandbox";
import { readStdin } from "../stdin";
import { errorMessage, outputSink, workerScope } from "../workerScope";
import { compileC, runProgram } from "./engine";
import type { Compiled, RunClang } from "./engine";
import { C_PACK_FILES, C_PACK_VERSION } from "./version";

let runClang: RunClang | null = null;
let stdinBuffer: SharedArrayBuffer | null = null;
const compiled = new Map<string, Compiled>();

/** Sends the bundle's resource requests to the installed pack; refuses anything else. */
function routeFetchesToPack(packUrl: string): void {
  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const name = url.pathname.split("/").pop() ?? "";
    if (!C_PACK_FILES.includes(name))
      return Promise.reject(new Error("network access is not available"));
    return realFetch(`${packUrl}${name}`, init);
  }) as typeof fetch;
}

async function init(baseUrl: string, packUrl: string): Promise<string> {
  routeFetchesToPack(packUrl);
  const bundle = (await import(/* @vite-ignore */ `${baseUrl}bundle.js`)) as {
    runClang: RunClang;
    version: string;
  };
  if (bundle.version !== C_PACK_VERSION)
    throw new Error(`The C compiler bundle is ${bundle.version}, expected ${C_PACK_VERSION}`);
  runClang = bundle.runClang;
  // Load the compiler's data now, so "ready" means a compile can start at once.
  await compileC(runClang, "int main(void) { return 0; }");
  lockDownNetwork();
  return bundle.version;
}

async function compileCached(source: string): Promise<Compiled> {
  const hit = compiled.get(source);
  if (hit) return hit;
  if (!runClang) throw new Error("C is not ready yet");
  const result = await compileC(runClang, source);
  compiled.set(source, result);
  // Test runs reuse one program; keep a few recent ones.
  if (compiled.size > 4) compiled.delete(compiled.keys().next().value ?? "");
  return result;
}

workerScope.onmessage = (event) => {
  const message: ToWorker = event.data;
  if (message.type === "init") {
    stdinBuffer = message.stdinBuffer ?? null;
    init(message.baseUrl, message.packUrl ?? "").then(
      (version) =>
        workerScope.postMessage({ type: "ready", meta: { engine: "clang-wasi", version } }),
      (e: unknown) => workerScope.postMessage({ type: "init-error", message: errorMessage(e) }),
    );
    return;
  }
  if (message.type !== "run") {
    workerScope.postMessage({
      type: "error",
      id: message.id,
      message: "C does not run SQL queries",
    });
    return;
  }
  const { id, request } = message;
  const sink = outputSink(id, OUTPUT_LIMIT_CHARS);
  void (async () => {
    try {
      const program = await compileCached(request.source);
      if (!program.module) {
        sink("stderr", program.diagnostics);
        workerScope.postMessage({
          type: "run-result",
          id,
          result: { exit_code: 1, check_passed: null },
        });
        return;
      }
      if (program.diagnostics) sink("stderr", program.diagnostics);
      // Compiling is done: the run time limit starts now.
      workerScope.postMessage({ type: "phase", id, phase: "running" });
      const buffer = stdinBuffer;
      const readLine =
        request.interactive && buffer
          ? () => {
              workerScope.postMessage({ type: "stdin-request", id });
              return readStdin(buffer);
            }
          : undefined;
      const result = await runProgram(program.module, request, sink, readLine);
      workerScope.postMessage({ type: "run-result", id, result });
    } catch (e: unknown) {
      workerScope.postMessage({ type: "error", id, message: errorMessage(e) });
    }
  })();
};
