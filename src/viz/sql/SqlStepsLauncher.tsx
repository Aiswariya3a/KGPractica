import { useState } from "react";
import type { SqlStepsTrace } from "../../runtime/sql/steps";
import { Button } from "../../ui/components/Button";
import { useVizServices } from "../services";
import { isSqlSteps, SqlStepsView } from "./SqlStepsView";

type State =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "ready"; trace: SqlStepsTrace }
  | { kind: "error"; message: string };

/** Nothing runs until the learner clicks (ADR-0016). Each click uses a fresh copy of the dataset. */
export function SqlStepsLauncher({
  getSource,
  loadDataset,
  label = "Visualize",
}: {
  getSource: () => string;
  /** The dataset script, or undefined for an empty database. */
  loadDataset: () => Promise<string | undefined>;
  label?: string;
}) {
  const services = useVizServices();
  const [state, setState] = useState<State>({ kind: "idle" });

  async function visualize() {
    const source = getSource();
    setState({ kind: "running" });
    try {
      const dataset = await loadDataset();
      const trace = await services
        .sql()
        .trace({ source, ...(dataset !== undefined ? { dataset } : {}) });
      setState(
        isSqlSteps(trace)
          ? { kind: "ready", trace }
          : { kind: "error", message: "The steps were not in the expected format." },
      );
    } catch (e: unknown) {
      setState({
        kind: "error",
        message: e instanceof Error ? e.message : "The query could not be visualized.",
      });
    }
  }

  return (
    <div className="trace-launcher">
      <div className="btn-row">
        <Button onClick={() => void visualize()} disabled={state.kind === "running"}>
          {state.kind === "running"
            ? "Working…"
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
      {state.kind === "ready" && <SqlStepsView trace={state.trace} />}
    </div>
  );
}
