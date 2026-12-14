import { describe, expect, it } from "vitest";
import { activityRegistry } from ".";
import { ActivityRegistry, defineRenderer, featureId } from "./registry";
import { splitTemplate } from "./renderers/FillBlanks";

describe("activity registry", () => {
  it("registers every objective renderer explicitly", () => {
    expect(activityRegistry.features()).toEqual([
      "activity:code-editor@1",
      "activity:debugging@1",
      "activity:fill-blanks@1",
      "activity:matching@1",
      "activity:multi-select@1",
      "activity:multiple-choice@1",
      "activity:ordering@1",
      "activity:practical-task@1",
      "activity:predict-output@1",
      "activity:project-step@1",
      "activity:regex@1",
      "activity:short-answer@1",
      "activity:sql-query@1",
      "activity:tdd@1",
    ]);
  });

  it("refuses duplicate registration", () => {
    const r = defineRenderer({ type: "x", version: 1, parse: () => ({}), Component: () => null });
    const registry = new ActivityRegistry().register(r);
    expect(() => registry.register(r)).toThrow("activity:x@1 is registered twice");
  });

  it("resolves by type and major version only", () => {
    expect(activityRegistry.resolve("multiple-choice", 1)).toBeDefined();
    expect(activityRegistry.resolve("multiple-choice", 2)).toBeUndefined();
    expect(activityRegistry.resolve("future-type", 1)).toBeUndefined();
    expect(featureId("tdd", 1)).toBe("activity:tdd@1");
  });

  it("rejects data that does not fit", () => {
    const mc = activityRegistry.resolve("multiple-choice", 1);
    expect(mc?.accepts({ id: "a", prompt: "p", options: [{ id: "x", text: "X" }] })).toBe(true);
    expect(mc?.accepts({ id: "a", prompt: "p", options: [{ id: 1 }] })).toBe(false);
    expect(mc?.accepts("nope")).toBe(false);
  });

  it("splits fill-blank templates", () => {
    expect(splitTemplate("x {{op}} 1{{ end }}")).toEqual([
      { text: "x " },
      { blank: "op" },
      { text: " 1" },
      { blank: "end" },
    ]);
  });
});
