import type { FromWorker, ToWorker } from "./protocol";

/** The parts of a dedicated worker's global scope the runtime workers use. */
interface WorkerScope {
  postMessage(message: FromWorker): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
}

export const workerScope = globalThis as unknown as WorkerScope;

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Forwards output until the 2 MiB limit; the supervisor stops the run once it is reached. */
export function outputSink(id: number, limit: number) {
  let sent = 0;
  return (stream: "stdout" | "stderr", text: string) => {
    if (sent > limit || text === "") return;
    sent += text.length;
    workerScope.postMessage({ type: "output", id, stream, text });
  };
}
