import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RuntimeClient } from "../../runtime/client";
import type { WorkerLike } from "../../runtime/client";
import type { FromWorker, ToWorker } from "../../runtime/protocol";
import { C_PACK_VERSION } from "../../runtime/c/version";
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
      <QueryClientProvider client={new QueryClient()}>
        <RuntimeCheck
          runtime={(k) => (k === "python" ? python : sql)}
          label={(k) => (k === "python" ? "Python" : "SQL")}
          listPacks={() => Promise.resolve({ configured: true, installed: [] })}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/C: not installed yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check C" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Check SQL" }));
    expect(await screen.findByText("Working")).toBeInTheDocument();
    expect(screen.getByText(/Works \(5 · 3\.50\.4\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check Python" }));
    expect(await screen.findByText("Not working")).toBeInTheDocument();
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });

  it("offers a C check once the pack is installed", async () => {
    const c = client("5 C17\n");
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RuntimeCheck
          runtime={() => c}
          label={(k) => k}
          listPacks={() =>
            Promise.resolve({
              configured: true,
              installed: [{ name: "c", version: C_PACK_VERSION, files: [] }],
            })
          }
        />
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Check C" }));
    expect(await screen.findByText(/Works \(5 C17\)/)).toBeInTheDocument();
  });
});
