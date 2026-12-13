import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { clearMocks } from "@tauri-apps/api/mocks";

afterEach(() => {
  // Node-environment tests (e.g. those reading Rust sources) have no DOM or IPC mocks.
  if (typeof window === "undefined") return;
  cleanup();
  clearMocks();
});
