import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isCompareMode, outputsMatch } from "./compare";

interface Vector {
  mode: string;
  expected: string;
  actual: string;
  tolerance?: number;
  equal: boolean;
  note: string;
}

const vectors = JSON.parse(readFileSync("test-fixtures/compare-vectors.json", "utf8")) as Vector[];

describe("compare modes (shared with Rust)", () => {
  it("has the shared vectors", () => {
    expect(vectors.length).toBeGreaterThanOrEqual(20);
  });

  for (const v of vectors) {
    it(`${v.mode}: ${v.note}`, () => {
      if (!isCompareMode(v.mode)) throw new Error(`unknown mode ${v.mode}`);
      expect(outputsMatch(v.mode, v.expected, v.actual, v.tolerance ?? 0)).toBe(v.equal);
    });
  }

  it("uses Rust's whitespace and number rules", () => {
    expect(outputsMatch("tokens", "a b", "a\u0085b")).toBe(true);
    expect(outputsMatch("tokens", "a b", "a\uFEFFb")).toBe(false);
    expect(outputsMatch("float", "1.0", "1.", 0)).toBe(true);
    expect(outputsMatch("float", "0x10", "16", 0)).toBe(false);
    expect(outputsMatch("float", "inf", "inf", 0)).toBe(true);
    expect(() => outputsMatch("regex", "(", "x")).toThrow();
  });
});
