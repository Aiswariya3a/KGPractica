import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { InstalledPack } from "../../ipc/bindings/InstalledPack";
import type { PackProgress } from "../../ipc/bindings/PackProgress";
import { C_PACK_VERSION } from "../../runtime/c/version";
import { RuntimePackGate } from "./RuntimePackGate";
import { CoderServicesContext } from "./services";
import type { CoderServices } from "./services";

const PACK: InstalledPack = { name: "c", version: C_PACK_VERSION, files: [] };

function setup(packs: CoderServices["packs"]) {
  const services: CoderServices = {
    runtime: () => {
      throw new Error("not used");
    },
    runtimeLabel: () => "C",
    loadDataset: () => Promise.reject(new Error("none")),
    saveDraft: () => Promise.resolve(),
    loadTddHarness: () => Promise.reject(new Error("none")),
    packs,
  };
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CoderServicesContext.Provider value={services}>
        <main>
          <RuntimePackGate name="c" version={C_PACK_VERSION} label="C">
            <p>Compiler ready</p>
          </RuntimePackGate>
        </main>
      </CoderServicesContext.Provider>
    </QueryClientProvider>,
  );
}

describe("RuntimePackGate", () => {
  it("shows the activity when the right pack is installed, without any network use", async () => {
    const check = vi.fn();
    setup({
      list: () => Promise.resolve({ configured: true, installed: [PACK] }),
      check,
      install: vi.fn(),
    });
    expect(await screen.findByText("Compiler ready")).toBeInTheDocument();
    expect(check).not.toHaveBeenCalled();
  });

  it("asks before downloading, shows the size and progress, then opens the activity", async () => {
    let installed: InstalledPack[] = [{ ...PACK, version: "old" }];
    const calls: string[] = [];
    let report: ((p: PackProgress) => void) | undefined;
    let finish: (() => void) | undefined;
    const { container } = setup({
      list: () => Promise.resolve({ configured: true, installed }),
      check: (name, version) => {
        calls.push(`check ${name} ${version}`);
        return Promise.resolve({
          name,
          version,
          download_size: 31_457_280,
          installed_version: "old",
        });
      },
      install: (name, version, onProgress) => {
        calls.push(`install ${name} ${version}`);
        report = onProgress;
        return new Promise((resolve) => {
          finish = () => {
            installed = [PACK];
            resolve(PACK);
          };
        });
      },
    });
    const heading = await screen.findByRole("heading", {
      name: "This activity needs the C runtime",
    });
    expect(heading).toBeInTheDocument();
    expect(screen.queryByText("Compiler ready")).toBeNull();
    expect(calls).toEqual([]);
    expect((await axe(container)).violations).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Get the C runtime" }));
    const dialog = await screen.findByRole("dialog", { name: "Download the C runtime?" });
    expect(dialog).toHaveTextContent("30.0 MB");
    expect(calls).toEqual([`check c ${C_PACK_VERSION}`]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Download 30.0 MB" }));
    await waitFor(() => expect(calls).toHaveLength(2));
    report?.({ stage: "downloading", done: 15_728_640, total: 31_457_280 });
    expect(await screen.findByRole("progressbar", { name: "Downloading… 50%" })).toHaveAttribute(
      "value",
      "50",
    );
    report?.({ stage: "unpacking" });
    expect(await screen.findByText("Checking and installing…")).toBeInTheDocument();
    finish?.();
    expect(await screen.findByText("Compiler ready")).toBeInTheDocument();
  });

  it("can be declined, and reports failed downloads without installing", async () => {
    const install = vi.fn(() =>
      Promise.reject({
        code: "verification_failed",
        message: "the runtime pack does not match its index; it was discarded",
      }),
    );
    setup({
      list: () => Promise.resolve({ configured: true, installed: [] }),
      check: (name, version) =>
        Promise.resolve({ name, version, download_size: 1_048_576, installed_version: null }),
      install,
    });
    await userEvent.click(await screen.findByRole("button", { name: "Get the C runtime" }));
    await userEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(install).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Get the C runtime" }));
    await userEvent.click(await screen.findByRole("button", { name: "Download 1.0 MB" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("it was discarded");
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing was installed");
    expect(screen.queryByText("Compiler ready")).toBeNull();
  });

  it("reports being offline when checking", async () => {
    setup({
      list: () => Promise.resolve({ configured: true, installed: [] }),
      check: () => Promise.reject({ code: "network", message: "the download from GitHub failed" }),
      install: vi.fn(),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Get the C runtime" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("GitHub can't be reached");
  });
});
