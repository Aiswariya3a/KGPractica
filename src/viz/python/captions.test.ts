import { describe, expect, it } from "vitest";
import type { ExecutionTrace, Step } from "../trace";
import { caption, changedNames, describeValue } from "./captions";

const int = (v: number) => ({ t: "p" as const, k: "int", v });

function step(
  line: number,
  event: Step["event"],
  locals: [string, Step["stack"][0]["locals"][0][1]][],
  extra: Partial<Step> = {},
): Step {
  return {
    line,
    event,
    stack: [{ id: 1, name: "Global frame", locals }],
    heap: {},
    stdout: 0,
    ...extra,
  };
}

describe("trace captions", () => {
  it("describes values as Python writes them", () => {
    const heap = {
      "2": {
        kind: "list" as const,
        items: [int(1), { t: "p" as const, k: "str", v: "a" }],
        more: 0,
      },
      "3": { kind: "dict" as const, entries: [], more: 2 },
      "4": { kind: "object" as const, type: "Node", attrs: [] },
    };
    expect(describeValue({ t: "p", k: "bool", v: true }, {})).toBe("True");
    expect(describeValue({ t: "p", k: "NoneType", v: null }, {})).toBe("None");
    expect(describeValue({ t: "r", id: 2 }, heap)).toBe("[1, 'a']");
    expect(describeValue({ t: "r", id: 3 }, heap)).toBe("a dict with 2 keys");
    expect(describeValue({ t: "r", id: 4 }, heap)).toBe("a Node object");
    expect(describeValue({ t: "r", id: 9 }, heap)).toBe("object #9");
  });

  it("says what the previous line did", () => {
    const trace: ExecutionTrace = {
      version: 1,
      stdout: "15\n",
      truncated: { steps: false, objects: false },
      steps: [
        step(1, "call", []),
        step(1, "line", []),
        step(2, "line", [["total", int(10)]]),
        step(3, "line", [["total", int(15)]]),
        step(3, "return", [["total", int(15)]], {
          stdout: 3,
          returned: { t: "p", k: "NoneType", v: null },
        }),
      ],
    };
    expect(caption(trace, 0)).toBe("The program starts.");
    expect(caption(trace, 1)).toBe("The program starts at line 1.");
    expect(caption(trace, 2)).toBe("Line 1 ran: `total` is set to 10.");
    expect(caption(trace, 3)).toBe("Line 2 ran: `total` becomes 15.");
    expect(caption(trace, 4)).toBe('The program ends. It printed "15".');
  });

  it("describes calls, returns, errors, mutation and many changes", () => {
    const call: Step = {
      line: 1,
      event: "call",
      stack: [
        { id: 1, name: "Global frame", locals: [] },
        {
          id: 2,
          name: "add",
          locals: [
            ["a", int(2)],
            ["b", int(3)],
          ],
        },
      ],
      heap: {},
      stdout: 0,
    };
    const ret: Step = { ...call, event: "return", line: 2, returned: int(5) };
    const err: Step = {
      ...call,
      event: "exception",
      line: 2,
      exception: "ZeroDivisionError: division by zero",
    };
    const trace: ExecutionTrace = {
      version: 1,
      stdout: "",
      truncated: { steps: false, objects: false },
      steps: [call, ret, err],
    };
    expect(caption(trace, 0)).toBe("Calling add(a = 2, b = 3).");
    expect(caption(trace, 1)).toBe("add returns 5.");
    expect(caption(trace, 2)).toBe("Error on line 2: ZeroDivisionError: division by zero.");

    const list = (items: number[]) => ({ kind: "list" as const, items: items.map(int), more: 0 });
    const a = step(2, "line", [["xs", { t: "r", id: 5 }]], { heap: { "5": list([1]) } });
    const b = step(3, "line", [["xs", { t: "r", id: 5 }]], { heap: { "5": list([1, 2]) } });
    expect(changedNames(b.stack[0] ?? { id: 0, name: "", locals: [] }, b, a)).toEqual(
      new Set(["xs"]),
    );
    const many = step(3, "line", [
      ["a", int(1)],
      ["b", int(2)],
      ["c", int(3)],
      ["d", int(4)],
      ["e", int(5)],
    ]);
    const t2: ExecutionTrace = {
      version: 1,
      stdout: "",
      truncated: { steps: false, objects: false },
      steps: [step(1, "line", []), step(2, "line", []), many],
    };
    expect(caption(t2, 2)).toBe(
      "Line 2 ran: `a` is set to 1; `b` is set to 2; `c` is set to 3 and 2 more changes.",
    );
  });
});
