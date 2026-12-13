// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  cancelStdin,
  createStdinBuffer,
  LINE_BYTES,
  readStdin,
  resetStdin,
  writeStdin,
} from "./stdin";

// A write before the read means Atomics.wait returns at once, so this runs on one thread.
describe("stdin channel", () => {
  it("passes lines, end-of-file and cancellation", () => {
    const buffer = createStdinBuffer();
    writeStdin(buffer, "héllo\n");
    expect(readStdin(buffer)).toBe("héllo\n");
    writeStdin(buffer, "");
    expect(readStdin(buffer)).toBe("");
    writeStdin(buffer, null);
    expect(readStdin(buffer)).toBeNull();
    cancelStdin(buffer);
    expect(readStdin(buffer)).toBeNull();
  });

  it("caps a line at the buffer size", () => {
    const buffer = createStdinBuffer();
    writeStdin(buffer, "x".repeat(LINE_BYTES + 10));
    expect(readStdin(buffer)?.length).toBe(LINE_BYTES);
  });

  it("resets between runs", () => {
    const buffer = createStdinBuffer();
    writeStdin(buffer, "stale\n");
    resetStdin(buffer);
    writeStdin(buffer, "fresh\n");
    expect(readStdin(buffer)).toBe("fresh\n");
  });
});
