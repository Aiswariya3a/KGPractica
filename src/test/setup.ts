import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { clearMocks } from "@tauri-apps/api/mocks";
import { resetAutoSubmit } from "../screens/submissions/autoSubmit";

afterEach(() => {
  // Node-environment tests (e.g. those reading Rust sources) have no DOM or IPC mocks.
  if (typeof window === "undefined") return;
  cleanup();
  clearMocks();
  // Automatic sending (ADR-0027) keeps per-course state between screens; not between tests.
  resetAutoSubmit();
});
