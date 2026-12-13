import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { RuntimePacks } from "../../ipc/bindings/RuntimePacks";
import { C_PACK_NAME, C_PACK_VERSION } from "../../runtime/c/version";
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
type ProgramKind = "python" | "sql" | "c";

const NAMES: Record<ProgramKind, string> = { python: "Python", sql: "SQL", c: "C" };

const PROGRAMS: Record<ProgramKind, { source: string; expect: string }> = {
  python: { source: "import sys\nprint(sum(range(5)), sys.version.split()[0])", expect: "10 " },
  sql: { source: "SELECT 2 + 3, sqlite_version();", expect: "5|" },
  c: {
    source: '#include <stdio.h>\nint main(void) { printf("%d C17\\n", 2 + 3); return 0; }',
    expect: "5 C17",
  },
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
  listPacks,
}: {
  runtime: (kind: RuntimeKind) => RuntimeClient;
  label: (kind: RuntimeKind) => string;
  listPacks: () => Promise<RuntimePacks>;
}) {
  const packs = useQuery({ queryKey: ["runtime-packs"], queryFn: listPacks });
  const cInstalled =
    packs.data?.installed.some((p) => p.name === C_PACK_NAME && p.version === C_PACK_VERSION) ??
    false;
  const kinds: ProgramKind[] = cInstalled ? ["python", "sql", "c"] : ["python", "sql"];
  const [checks, setChecks] = useState<Record<ProgramKind, Check>>({
    python: { state: "idle" },
    sql: { state: "idle" },
    c: { state: "idle" },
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
                {c.state === "running" ? "Checking…" : `Check ${NAMES[kind]}`}
              </Button>
            </li>
          );
        })}
      </ul>
      {!cInstalled && packs.data && (
        <p className="muted">
          {packs.data.configured
            ? "C: not installed yet. It is downloaded, with your agreement, the first time a C activity needs it."
            : "C: downloads are not set up in this build of KGPractica."}
        </p>
      )}
    </section>
  );
}
