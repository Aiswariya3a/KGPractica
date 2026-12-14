// Python runtime worker (ADR-0015). Started from a blob: URL so it inherits the app's CSP.
import type { PyodideAPI } from "pyodide";
import { OUTPUT_LIMIT_CHARS } from "../protocol";
import type { ToWorker } from "../protocol";
import { lockDownNetwork } from "../sandbox";
import { readStdin } from "../stdin";
import { errorMessage, outputSink, workerScope } from "../workerScope";
import { createPythonEngine } from "./engine";
import { loadCoursePackages } from "./packages";
import type { PythonEngine } from "./engine";

let engine: PythonEngine | null = null;
let stdinBuffer: SharedArrayBuffer | null = null;

async function init(baseUrl: string, packages: string[]): Promise<PythonEngine> {
  // The pinned, hash-checked copy in public/runtimes/pyodide (scripts/copy-runtimes.mjs).
  const module = (await import(/* @vite-ignore */ `${baseUrl}pyodide.mjs`)) as {
    loadPyodide: (options: { indexURL: string; fullStdLib?: boolean }) => Promise<PyodideAPI>;
  };
  const pyodide = await module.loadPyodide({ indexURL: baseUrl });
  await loadCoursePackages(pyodide, packages, async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error("A course package is missing. Get the packages again.");
    return new Uint8Array(await response.arrayBuffer());
  });
  // Nothing else can be installed: course code gets the standard library and these packages.
  for (const name of ["loadPackage", "loadPackagesFromImports"]) {
    Object.defineProperty(pyodide, name, {
      value: () => Promise.reject(new Error("Installing packages is not available in KGPractica")),
    });
  }
  lockDownNetwork();
  return createPythonEngine(pyodide);
}

workerScope.onmessage = (event) => {
  const message: ToWorker = event.data;
  switch (message.type) {
    case "init":
      stdinBuffer = message.stdinBuffer ?? null;
      init(message.baseUrl, message.packages ?? []).then(
        (e) => {
          engine = e;
          workerScope.postMessage({
            type: "ready",
            meta: { engine: "pyodide", version: e.version },
          });
        },
        (e: unknown) => workerScope.postMessage({ type: "init-error", message: errorMessage(e) }),
      );
      return;
    case "run":
      if (!engine) {
        workerScope.postMessage({
          type: "error",
          id: message.id,
          message: "Python is not ready yet",
        });
        return;
      }
      try {
        const { id, request } = message;
        const buffer = stdinBuffer;
        const readLine =
          request.interactive && buffer
            ? () => {
                workerScope.postMessage({ type: "stdin-request", id });
                return readStdin(buffer);
              }
            : undefined;
        const result = engine.run(request, outputSink(id, OUTPUT_LIMIT_CHARS), readLine);
        workerScope.postMessage({ type: "run-result", id: message.id, result });
      } catch (e: unknown) {
        workerScope.postMessage({ type: "error", id: message.id, message: errorMessage(e) });
      }
      return;
    case "trace":
      if (!engine) {
        workerScope.postMessage({
          type: "error",
          id: message.id,
          message: "Python is not ready yet",
        });
        return;
      }
      try {
        const trace = engine.trace(message.request.source, message.request.stdin ?? "");
        workerScope.postMessage({ type: "trace-result", id: message.id, trace });
      } catch (e: unknown) {
        workerScope.postMessage({ type: "error", id: message.id, message: errorMessage(e) });
      }
      return;
    case "query":
      workerScope.postMessage({
        type: "error",
        id: message.id,
        message: "Python does not run SQL queries",
      });
  }
};
