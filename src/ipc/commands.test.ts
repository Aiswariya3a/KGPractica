// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COMMAND_NAMES, toAppError } from "./commands";

describe("toAppError", () => {
  it("passes through a well-formed AppError", () => {
    expect(toAppError({ code: "invalid_argument", message: "bad" })).toEqual({
      code: "invalid_argument",
      message: "bad",
    });
  });

  it.each([undefined, null, "boom", 42, { code: "nope", message: "x" }, { code: "internal" }])(
    "replaces untrusted value %j with a generic internal error",
    (value) => {
      expect(toAppError(value)).toEqual({
        code: "internal",
        message: "An unexpected error occurred.",
      });
    },
  );
});

describe("command list", () => {
  it("matches REGISTERED_COMMANDS in the Rust command module", () => {
    const rustPath = fileURLToPath(new URL("../../src-tauri/src/commands/mod.rs", import.meta.url));
    const source = readFileSync(rustPath, "utf8");
    const match = /REGISTERED_COMMANDS: &\[&str\] = &\[([^\]]*)\]/.exec(source);
    expect(match).not.toBeNull();
    const rustCommands = [...(match?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect([...COMMAND_NAMES].sort()).toEqual(rustCommands.sort());
  });
});
