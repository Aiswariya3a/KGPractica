import { useState } from "react";
import type { RuntimeClient } from "../../runtime/client";
import type { RuntimeKind } from "../../runtime/protocol";
import { Button } from "../../ui/components/Button";
import { StatusBadge } from "../../ui/components/StatusBadge";

type Check =
  | { state: "idle" }
  | { state: "running" }
  | { state: "ok"; detail: string }
  | { state: "failed"; detail: string };

/** Runtimes that run whole programs (the regex checker is exercised by regex activities). */
type ProgramKind = "python" | "sql";

const PROGRAMS: Record<ProgramKind, { source: string; expect: string }> = {
  python: { source: "import sys\nprint(sum(range(5)), sys.version.split()[0])", expect: "10 " },
  sql: { source: "SELECT 2 + 3, sqlite_version();", expect: "5|" },
};

async function checkRuntime(client: RuntimeClient, kind: ProgramKind): Promise<Check> {
  const started = performance.now();
  try {
    const { source, expect } = PROGRAMS[kind];
    const r = await client.run({ source, stdin: "" });
    const ms = Math.round(performance.now() - started);
    if (r.exit_code === 0 && r.stdout.startsWith(expect)) {
      return {
        state: "ok",
        detail: `Works (${r.stdout.trim().replace("|", " · ")}), ${String(ms)} ms including start-up.`,
      };
    }
    return { state: "failed", detail: `Unexpected result: ${r.stderr || r.stdout || "no output"}` };
  } catch (e: unknown) {
    return {
      state: "failed",
      detail: e instanceof Error ? e.message : "The runtime could not start.",
    };
  }
}

/** Runs a tiny program in each runtime, so a learner or trainer can confirm code runs here. */
export function RuntimeCheck({
  runtime,
  label,
}: {
  runtime: (kind: RuntimeKind) => RuntimeClient;
  label: (kind: RuntimeKind) => string;
}) {
  const kinds: ProgramKind[] = ["python", "sql"];
  const [checks, setChecks] = useState<Record<ProgramKind, Check>>({
    python: { state: "idle" },
    sql: { state: "idle" },
  });

  async function check(kind: ProgramKind) {
    setChecks((c) => ({ ...c, [kind]: { state: "running" } }));
    const result = await checkRuntime(runtime(kind), kind);
    setChecks((c) => ({ ...c, [kind]: result }));
  }

  return (
    <section className="card" aria-labelledby="runtimes-title">
      <h2 id="runtimes-title">Code runtimes</h2>
      <p className="muted">
        Code runs inside the app in WebAssembly, offline, with no access to your files or the
        network.
      </p>
      <ul className="steps">
        {kinds.map((kind) => {
          const c = checks[kind];
          return (
            <li key={kind}>
              <span>
                <strong>{label(kind)}</strong>
                {(c.state === "ok" || c.state === "failed") && (
                  <span className="muted"> {c.detail}</span>
                )}
              </span>
              {c.state === "ok" && <StatusBadge tone="success">Working</StatusBadge>}
              {c.state === "failed" && <StatusBadge tone="danger">Not working</StatusBadge>}
              <Button onClick={() => void check(kind)} disabled={c.state === "running"}>
                {c.state === "running"
                  ? "Checking…"
                  : `Check ${kind === "python" ? "Python" : "SQL"}`}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
