import { useEffect, useState } from "react";
import { getAppInfo } from "./ipc/commands";
import type { AppError } from "./ipc/bindings/AppError";
import type { AppInfo } from "./ipc/bindings/AppInfo";

type LoadState =
  { status: "loading" } | { status: "ready"; info: AppInfo } | { status: "error"; error: AppError };

/** Phase 0 shell: proves the typed IPC round trip. Screens arrive in Phase 3. */
export function App() {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    getAppInfo().then(
      (info) => {
        if (active) setState({ status: "ready", info });
      },
      (error: AppError) => {
        if (active) setState({ status: "error", error });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <main style={{ padding: "var(--space-8)" }}>
      <h1>KGPractica</h1>
      {state.status === "loading" && <p role="status">Loading…</p>}
      {state.status === "ready" && (
        <p>
          Version {state.info.version} on {state.info.os} ({state.info.arch})
        </p>
      )}
      {state.status === "error" && <p role="alert">Could not start: {state.error.message}</p>}
    </main>
  );
}
