import pythonWorkerUrl from "./python/worker.ts?worker&url";
import sqlWorkerUrl from "./sql/worker.ts?worker&url";
import regexWorkerUrl from "./regex/worker.ts?worker&url";
import { RuntimeClient } from "./client";
import type { WorkerLike } from "./client";
import type { RuntimeKind } from "./protocol";

const WORKERS: Record<RuntimeKind, { url: string; dir: string; label: string }> = {
  python: { url: pythonWorkerUrl, dir: "pyodide", label: "Python in WebAssembly (Pyodide)" },
  sql: { url: sqlWorkerUrl, dir: "sqljs", label: "SQLite in WebAssembly (sql.js)" },
  regex: { url: regexWorkerUrl, dir: "regex", label: "JavaScript regular expressions" },
};

export function runtimeLabel(kind: RuntimeKind): string {
  return WORKERS[kind].label;
}

/**
 * Starts a module worker from a `blob:` URL that imports the real script. A worker created from
 * a blob inherits the page's Content-Security-Policy, so course code in it can't reach the
 * network or load remote scripts (ADR-0015).
 */
export function blobWorker(url: string, name: string): WorkerLike {
  const absolute = new URL(url, document.baseURI).href;
  const blob = new Blob([`import ${JSON.stringify(absolute)};\n`], { type: "text/javascript" });
  const blobUrl = URL.createObjectURL(blob);
  try {
    return new Worker(blobUrl, { type: "module", name }) as unknown as WorkerLike;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

const clients = new Map<RuntimeKind, RuntimeClient>();

/** One supervised worker per language for the whole app, started on first use. */
export function runtime(kind: RuntimeKind): RuntimeClient {
  let client = clients.get(kind);
  if (!client) {
    const { url, dir } = WORKERS[kind];
    client = new RuntimeClient(
      () => blobWorker(url, `kgpractica-${kind}`),
      new URL(`runtimes/${dir}/`, document.baseURI).href,
    );
    clients.set(kind, client);
  }
  return client;
}
