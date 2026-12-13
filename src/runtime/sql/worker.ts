// SQL runtime worker (ADR-0015). Started from a blob: URL so it inherits the app's CSP.
import initSqlJs from "sql.js";
import { OUTPUT_LIMIT_CHARS } from "../protocol";
import type { ToWorker } from "../protocol";
import { lockDownNetwork } from "../sandbox";
import { errorMessage, outputSink, workerScope } from "../workerScope";
import { createSqlEngine } from "./engine";
import type { SqlEngine } from "./engine";

const SQLJS_VERSION = "1.17.0";
let engine: SqlEngine | null = null;

async function init(baseUrl: string): Promise<SqlEngine> {
  const SQL = await initSqlJs({ locateFile: () => `${baseUrl}sql-wasm-browser.wasm` });
  lockDownNetwork();
  return createSqlEngine(SQL, SQLJS_VERSION);
}

workerScope.onmessage = (event) => {
  const message: ToWorker = event.data;
  if (message.type === "init") {
    init(message.baseUrl).then(
      (e) => {
        engine = e;
        workerScope.postMessage({ type: "ready", meta: { engine: "sql.js", version: e.version } });
      },
      (e: unknown) => workerScope.postMessage({ type: "init-error", message: errorMessage(e) }),
    );
    return;
  }
  if (!engine) {
    workerScope.postMessage({ type: "error", id: message.id, message: "SQL is not ready yet" });
    return;
  }
  try {
    if (message.type === "run") {
      const result = engine.run(message.request, outputSink(message.id, OUTPUT_LIMIT_CHARS));
      workerScope.postMessage({ type: "run-result", id: message.id, result });
    } else if (message.type === "query") {
      workerScope.postMessage({
        type: "query-result",
        id: message.id,
        result: engine.query(message.request),
      });
    } else {
      const trace = engine.steps(message.request.source, message.request.dataset);
      workerScope.postMessage({ type: "trace-result", id: message.id, trace });
    }
  } catch (e: unknown) {
    workerScope.postMessage({ type: "error", id: message.id, message: errorMessage(e) });
  }
};
