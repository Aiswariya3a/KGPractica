import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RuntimeClient } from "../../runtime/client";
import type { WorkerLike } from "../../runtime/client";
import type { FromWorker, ToWorker } from "../../runtime/protocol";
import { RuntimeCheck } from "./RuntimeCheck";

function client(stdout: string | null) {
  return new RuntimeClient(() => {
    const w: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate: () => undefined,
      postMessage: (m: ToWorker) =>
        queueMicrotask(() => {
          const emit = (data: FromWorker) => w.onmessage?.({ data } as MessageEvent<FromWorker>);
          if (m.type === "init") {
            if (stdout === null)
              emit({ type: "init-error", message: "pyodide.asm.wasm could not be loaded" });
            else emit({ type: "ready", meta: { engine: "x", version: "1" } });
          }
          if (m.type === "run") {
            emit({ type: "output", id: m.id, stream: "stdout", text: stdout ?? "" });
            emit({ type: "run-result", id: m.id, result: { exit_code: 0, check_passed: null } });
          }
        }),
    };
    return w;
  }, "/x/");
}

describe("RuntimeCheck", () => {
  it("reports working and failing runtimes in text", async () => {
    const python = client(null);
    const sql = client("5|3.50.4\n");
    render(
      <RuntimeCheck
        runtime={(k) => (k === "python" ? python : sql)}
        label={(k) => (k === "python" ? "Python" : "SQL")}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Check SQL" }));
    expect(await screen.findByText("Working")).toBeInTheDocument();
    expect(screen.getByText(/Works \(5 · 3\.50\.4\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check Python" }));
    expect(await screen.findByText("Not working")).toBeInTheDocument();
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });
});
