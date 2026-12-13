import { useState } from "react";
import { Button } from "../../ui/components/Button";
import { isTrace } from "../trace";
import type { ExecutionTrace } from "../trace";
import { useVizServices } from "../services";
import { PythonTraceView } from "./PythonTraceView";

type State =
  | { kind: "idle" }
  | { kind: "tracing" }
  | { kind: "ready"; trace: ExecutionTrace; code: string }
  | { kind: "error"; message: string };

/** Nothing runs until the learner clicks Visualize (ADR-0016). */
export function TraceLauncher({
  code,
  stdin = "",
  label = "Visualize",
  getSource,
}: {
  code?: string;
  stdin?: string;
  label?: string;
  /** Reads the code and input at click time (the coder's editor). */
  getSource?: () => { code: string; stdin: string };
}) {
  const services = useVizServices();
  const [state, setState] = useState<State>({ kind: "idle" });

  async function visualize() {
    const source = getSource ? getSource() : { code: code ?? "", stdin };
    setState({ kind: "tracing" });
    try {
      const trace = await services.python().trace({ source: source.code, stdin: source.stdin });
      setState(
        isTrace(trace)
          ? { kind: "ready", trace, code: source.code }
          : { kind: "error", message: "The trace was not in the expected format." },
      );
    } catch (e: unknown) {
      setState({
        kind: "error",
        message: e instanceof Error ? e.message : "The code could not be visualized.",
      });
    }
  }

  return (
    <div className="trace-launcher">
      <div className="btn-row">
        <Button onClick={() => void visualize()} disabled={state.kind === "tracing"}>
          {state.kind === "tracing"
            ? "Tracing…"
            : state.kind === "ready"
              ? "Visualize again"
              : label}
        </Button>
      </div>
      {state.kind === "error" && (
        <p role="alert" className="form-error">
          {state.message}
        </p>
      )}
      {state.kind === "ready" && <PythonTraceView trace={state.trace} code={state.code} />}
    </div>
  );
}
