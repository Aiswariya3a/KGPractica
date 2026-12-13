import { describe as suite, expect, it } from "vitest";
import { buildModel, describe, stripVerbose, toJsSyntax } from "./model";

function model(
  pattern: string,
  flavor: "python" | "javascript" = "javascript",
  flags: ("verbose" | "ignore_case")[] = [],
) {
  const m = buildModel(pattern, flavor, flags);
  if (!m.ok) throw new Error(m.reason);
  return m.node;
}

suite("regex diagram model", () => {
  it("reads a pattern in plain English", () => {
    expect(describe(model("^(\\d{4})-(\\d{2})?$"))).toBe(
      "the start, then group 1: [digit, 4 times], then '-', then optionally group 2: [digit, 2 times], then the end",
    );
    expect(describe(model("cat|dog+?"))).toBe(
      "either 'cat', or 'do', then 'g', one or more times (as few as possible)",
    );
    expect(describe(model("[a-z_]\\w*"))).toBe(
      "one of a–z, _, then word character, any number of times",
    );
    expect(describe(model("[^0-9].(?=x)"))).toBe(
      "none of 0–9, then any character, then followed by: ['x']",
    );
    expect(describe(model("a{2}b{2,}c{2,5}"))).toBe(
      "'a', 2 times, then 'b', 2 or more times, then 'c', 2 to 5 times",
    );
  });

  it("converts Python syntax for drawing", () => {
    expect(toJsSyntax("(?P<year>\\d+)(?P=year)\\Z", "python", [])).toBe("(?<year>\\d+)\\k<year>$");
    expect(stripVerbose("\\d{4}  # year\n - [ #]")).toBe("\\d{4}-[ #]");
    expect(describe(model("(?P<y>\\d)\\A", "python"))).toBe("group 1 (y): [digit], then the start");
    expect(describe(model("\\d  # one digit", "python", ["verbose"]))).toBe("digit");
    expect(describe(model("(?i)ab", "python"))).toBe("'ab'");
  });

  it("refuses what it cannot draw, without failing", () => {
    expect(buildModel("(", "javascript", [])).toEqual({
      ok: false,
      reason: expect.stringMatching(/can't be drawn/) as string,
    });
    const huge = Array.from({ length: 120 }, (_, i) => `(a${String(i)}|b)`).join("");
    expect(buildModel(huge, "javascript", [])).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/too large/) as string,
    });
    expect(buildModel("a/b", "javascript", []).ok).toBe(true);
  });
});
