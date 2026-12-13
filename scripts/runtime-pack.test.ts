// @vitest-environment node
import { createPublicKey, verify } from "node:crypto";
import { zstdDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  buildPack,
  checkEntry,
  mergeEntries,
  publicKeyBase64,
  signIndex,
  signingKey,
  tar,
} from "./runtime-pack.mjs";
import type { PackIndexEntry } from "./runtime-pack.mjs";

describe("runtime pack release script", () => {
  const key = signingKey(Buffer.alloc(32, 1).toString("base64"));

  it("writes flat ustar archives of regular files", () => {
    const archive = tar([{ name: "a.wasm", data: Buffer.from("abc") }]);
    expect(archive.length % 512).toBe(0);
    expect(archive.subarray(0, 6).toString()).toBe("a.wasm");
    expect(archive[156]).toBe("0".charCodeAt(0));
    expect(() => tar([{ name: "../x", data: Buffer.alloc(0) }])).toThrow("bad file name");
    expect(() => tar([{ name: "dir/x", data: Buffer.alloc(0) }])).toThrow("bad file name");
  });

  it("builds a pack whose entry describes it exactly", () => {
    const { archive, entry, fileName } = buildPack({
      name: "c",
      version: "1.2.3",
      files: [{ name: "x.wasm", data: Buffer.from("hello") }],
      urlBase: "https://github.com/o/r/releases/download/t/",
    });
    expect(fileName).toBe("c-1.2.3.tar.zst");
    expect(entry.url).toBe("https://github.com/o/r/releases/download/t/c-1.2.3.tar.zst");
    expect(entry.size).toBe(archive.length);
    expect(zstdDecompressSync(archive).subarray(512, 517).toString()).toBe("hello");
    expect(entry.files).toEqual([
      {
        path: "x.wasm",
        size: 5,
        sha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
      },
    ]);
  });

  it("signs the exact index bytes", () => {
    const { index, signature } = signIndex([], key);
    const publicKey = createPublicKey(key);
    expect(verify(null, index, publicKey, Buffer.from(signature.trim(), "base64"))).toBe(true);
    expect(
      verify(
        null,
        Buffer.concat([index, Buffer.from(" ")]),
        publicKey,
        Buffer.from(signature.trim(), "base64"),
      ),
    ).toBe(false);
    expect(Buffer.from(publicKeyBase64(key), "base64")).toHaveLength(32);
  });

  const e = (version: string, sha256: string): PackIndexEntry => ({
    name: "c",
    version,
    minimum_app_version: "0.1.0",
    url: "https://github.com/o/r/releases/download/t/x",
    size: 1,
    sha256: sha256.repeat(64),
    files: [{ path: "x.wasm", size: 1, sha256: "0".repeat(64) }],
  });

  it("keeps earlier pack versions when publishing a new one", () => {
    const merged = mergeEntries(
      [e("1.0.0", "a"), e("2.0.0", "b")],
      [e("2.0.0", "c"), e("3.0.0", "d")],
    );
    expect(merged.map((x) => `${x.version}:${x.sha256[0] ?? ""}`)).toEqual([
      "1.0.0:a",
      "2.0.0:c",
      "3.0.0:d",
    ]);
  });

  it("refuses to sign anything that isn't a pack entry", () => {
    expect(checkEntry(e("1.0.0", "a")).version).toBe("1.0.0");
    expect(() => checkEntry({ schema_version: 1, packs: [] })).toThrow("not a runtime pack entry");
    expect(() => checkEntry({ ...e("1.0.0", "a"), url: "https://evil.example/x" })).toThrow();
    expect(() => checkEntry({ ...e("1.0.0", "a"), files: [] })).toThrow();
  });
});
