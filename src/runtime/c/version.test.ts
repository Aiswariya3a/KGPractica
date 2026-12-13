// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PACKS } from "../../../scripts/runtime-pack.mjs";
import { C_PACK_FILES, C_PACK_NAME, C_PACK_VERSION } from "./version";

describe("C runtime pack identity", () => {
  it("matches the pinned compiler bundle and the release script", () => {
    const lock = JSON.parse(readFileSync("runtimes.lock.json", "utf8")) as Record<
      string,
      { version: string }
    >;
    expect(lock.clang?.version).toBe(C_PACK_VERSION);
    const pkg = JSON.parse(readFileSync("node_modules/@yowasp/clang/package.json", "utf8")) as {
      version: string;
    };
    expect(pkg.version).toBe(C_PACK_VERSION);
    expect((PACKS as Record<string, { files: string[] }>)[C_PACK_NAME]?.files).toEqual(
      C_PACK_FILES,
    );
  });
});
