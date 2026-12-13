import { render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { axe } from "vitest-axe";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("App shell", () => {
  it("shows version info from the native side", async () => {
    mockIPC((cmd) => {
      if (cmd === "get_app_info") {
        return { name: "KGPractica", version: "0.1.0", os: "windows", arch: "x86_64" };
      }
      throw new Error(`unexpected command ${cmd}`);
    });
    render(<App />);
    expect(await screen.findByText(/Version 0\.1\.0 on windows/)).toBeInTheDocument();
  });

  it("shows an alert when the command fails", async () => {
    mockIPC(() => {
      throw { code: "internal", message: "native side unavailable" };
    });
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("native side unavailable");
  });

  it("has no detectable accessibility violations", async () => {
    mockIPC(() => ({ name: "KGPractica", version: "0.1.0", os: "linux", arch: "x86_64" }));
    const { container } = render(<App />);
    await screen.findByText(/Version/);
    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });
});
