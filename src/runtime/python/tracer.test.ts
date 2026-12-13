// @vitest-environment node
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { loadPyodide } from "pyodide";
import { beforeAll, describe, expect, it } from "vitest";
import { isTrace } from "../../viz/trace";
import type { ExecutionTrace, Value } from "../../viz/trace";
import { createPythonEngine } from "./engine";
import type { PythonEngine } from "./engine";

const require = createRequire(import.meta.url);

describe("Python tracer (real Pyodide)", () => {
  let py: PythonEngine;
  beforeAll(async () => {
    const pyodide = await loadPyodide({
      indexURL: dirname(require.resolve("pyodide/package.json")),
    });
    py = createPythonEngine(pyodide);
  }, 120_000);

  function trace(source: string, stdin = ""): ExecutionTrace {
    const t = py.trace(source, stdin);
    if (!isTrace(t)) throw new Error("not a trace");
    return t;
  }

  const local = (t: ExecutionTrace, step: number, name: string): Value | undefined =>
    t.steps[step]?.stack.at(-1)?.locals.find(([n]) => n === name)?.[1];

  it("records each line with the variables at that moment", () => {
    const t = trace("total = 0\nfor n in [5, 10]:\n    total = total + n\nprint(total)\n");
    expect(t.error).toBeUndefined();
    expect(t.stdout).toBe("15\n");
    const lines = t.steps.filter((s) => s.event === "line").map((s) => s.line);
    expect(lines).toEqual([1, 2, 3, 2, 3, 2, 4]);
    const last = t.steps.length - 1;
    expect(local(t, last, "total")).toEqual({ t: "p", k: "int", v: 15 });
    expect(t.steps.at(-1)?.stdout).toBe(3);
  });

  it("shows calls, returns and separate frames", () => {
    const t = trace("def add(a, b):\n    c = a + b\n    return c\nx = add(2, 3)\n");
    const call = t.steps.find((s) => s.event === "call" && s.stack.at(-1)?.name === "add");
    expect(call?.stack.map((f) => f.name)).toEqual(["Global frame", "add"]);
    const ret = t.steps.find((s) => s.event === "return" && s.stack.at(-1)?.name === "add");
    expect(ret?.returned).toEqual({ t: "p", k: "int", v: 5 });
    const globals = t.steps.at(-1)?.stack[0]?.locals.map(([n]) => n);
    expect(globals).toContain("add");
    expect(globals).toContain("x");
  });

  it("keeps object identity: aliases point at the same heap object", () => {
    const t = trace("a = [1, 2]\nb = a\nb.append(3)\nd = {'k': a}\n");
    const end = t.steps.at(-1);
    if (!end) throw new Error("no steps");
    const a = end.stack[0]?.locals.find(([n]) => n === "a")?.[1];
    const b = end.stack[0]?.locals.find(([n]) => n === "b")?.[1];
    expect(a).toEqual(b);
    if (a?.t !== "r") throw new Error("a should be a reference");
    expect(end.heap[String(a.id)]).toEqual({
      kind: "list",
      items: [
        { t: "p", k: "int", v: 1 },
        { t: "p", k: "int", v: 2 },
        { t: "p", k: "int", v: 3 },
      ],
      more: 0,
    });
  });

  it("handles recursion, objects and cycles", () => {
    const t = trace(
      "class Node:\n    def __init__(self, v):\n        self.value = v\n        self.next = None\nn = Node(1)\nn.next = n\ndef f(k):\n    return 1 if k == 0 else k * f(k - 1)\nr = f(3)\n",
    );
    expect(t.error).toBeUndefined();
    expect(Math.max(...t.steps.map((s) => s.stack.length))).toBe(5);
    const end = t.steps.at(-1);
    const n = end?.stack[0]?.locals.find(([name]) => name === "n")?.[1];
    if (n?.t !== "r" || !end) throw new Error("n should be a reference");
    const node = end.heap[String(n.id)];
    expect(node?.kind).toBe("object");
    if (node?.kind === "object") expect(node.attrs).toContainEqual(["next", { t: "r", id: n.id }]);
  });

  it("stops at the step limit and says so", () => {
    const t = trace("i = 0\nwhile True:\n    i += 1\n");
    expect(t.steps).toHaveLength(1000);
    expect(t.truncated.steps).toBe(true);
    expect(t.error).toBeUndefined();
  });

  it("caps the heap and long values", () => {
    // 6 lists of 40 lists each: more than 200 objects, each list under the 50-item cap.
    const t = trace("xs = [[[j] for j in range(40)] for i in range(6)]\ns = 'x' * 500\n");
    expect(t.truncated.objects).toBe(true);
    const end = t.steps.at(-1);
    const s = end?.stack[0]?.locals.find(([n]) => n === "s")?.[1];
    expect(s?.t === "p" && typeof s.v === "string" && s.v.length).toBe(201);
    expect(Object.keys(end?.heap ?? {}).length).toBeLessThanOrEqual(200);
  });

  it("reports errors with their line, and uses the given input", () => {
    const t = trace("name = input()\nprint('hi', name)\nx = 1 / 0\n", "Ada\n");
    expect(t.stdout).toBe("hi Ada\n");
    expect(t.error).toBe("ZeroDivisionError: division by zero");
    expect(t.error_line).toBe(3);
    expect(t.steps.some((s) => s.event === "exception")).toBe(true);
    const syntax = trace("print(1 +)\n");
    expect(syntax.steps).toEqual([]);
    expect(syntax.error).toMatch(/^SyntaxError/);
    expect(syntax.error_line).toBe(1);
  });

  it("leaves normal runs unaffected afterwards", () => {
    trace("x = 1\n");
    let out = "";
    const r = py.run({ source: "print('after')", stdin: "" }, (_s, text) => (out += text));
    expect(r.exit_code).toBe(0);
    expect(out).toBe("after\n");
  });
});
