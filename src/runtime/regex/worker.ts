// JavaScript-flavor regex worker (ADR-0018): a runaway pattern blocks this worker, never the app.
import type { ToWorker } from "../protocol";
import { lockDownNetwork } from "../sandbox";
import { errorMessage, workerScope } from "../workerScope";
import { CASE_FILE, evaluateJs } from "./cases";
import type { RegexCase } from "./cases";
import { evaluateMatchesJs } from "./matches";
import type { MatchCase } from "./matches";

lockDownNetwork();

workerScope.onmessage = (event) => {
  const message: ToWorker = event.data;
  if (message.type === "init") {
    workerScope.postMessage({
      type: "ready",
      meta: { engine: "javascript-regexp", version: "ES2024" },
    });
    return;
  }
  if (message.type !== "run") {
    workerScope.postMessage({
      type: "error",
      id: message.id,
      message: "The regex runtime only checks patterns",
    });
    return;
  }
  try {
    const text = message.request.files?.[CASE_FILE];
    if (text === undefined) throw new Error("no regex case was given");
    const parsed = JSON.parse(text) as RegexCase | MatchCase;
    const result =
      "mode" in parsed && parsed.mode === "matches"
        ? evaluateMatchesJs(parsed)
        : evaluateJs(parsed as RegexCase);
    workerScope.postMessage({
      type: "output",
      id: message.id,
      stream: "stdout",
      text: `${JSON.stringify(result)}\n`,
    });
    workerScope.postMessage({
      type: "run-result",
      id: message.id,
      result: { exit_code: 0, check_passed: null },
    });
  } catch (e: unknown) {
    workerScope.postMessage({ type: "error", id: message.id, message: errorMessage(e) });
  }
};
