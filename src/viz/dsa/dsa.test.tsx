import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { PythonTraceView } from "../python/PythonTraceView";
import type { ExecutionTrace, Step } from "../trace";
import { changes, deriveStructures } from "./derive";
import { DsaInteractive } from "./DsaInteractive";
import { DsaState } from "./DsaView";
import type { Structure, StructureState } from "./types";

const STRUCTURES: Structure[] = [
  { id: "a", kind: "array", label: "Numbers" },
  { id: "s", kind: "stack", label: "Stack" },
  { id: "q", kind: "queue", label: "Queue" },
  { id: "l", kind: "linked-list", label: "List" },
];

describe("DsaState", () => {
  it("draws arrays, stacks, queues and linked lists with text", async () => {
    const state: Record<string, StructureState> = {
      a: { kind: "array", items: [3, 1, 2], pointers: { i: 0, j: 2, k: 5 } },
      s: { kind: "stack", items: [1, 2] },
      q: { kind: "queue", items: ["x", "y"] },
      l: {
        kind: "linked-list",
        head: "n1",
        nodes: [
          { id: "n1", value: 1, next: "n2" },
          { id: "n2", value: 2, next: "n1" },
          { id: "n9", value: 9, next: null },
        ],
      },
    };
    const { container } = render(
      <DsaState structures={STRUCTURES} state={state} highlight={["a/1", "l/n2"]} />,
    );
    const numbers = screen.getByRole("list", { name: "Numbers" });
    expect(within(numbers).getAllByRole("listitem")[0]).toHaveTextContent("[0]3↑ i");
    expect(within(numbers).getAllByRole("listitem")[1]).toHaveTextContent("(changed)");
    expect(screen.getByText("Outside the array: k = 5")).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Stack" })).getAllByRole("listitem")[0],
    ).toHaveTextContent("top2");
    expect(screen.getByText("front → back")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "List" });
    expect(list).toHaveTextContent("head12 (changed)back to 1 (a cycle)");
    expect(screen.getByText("Not linked from head: 9")).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("draws hash maps, trees and graphs with text equivalents", async () => {
    const structures: Structure[] = [
      { id: "m", kind: "hash-map", label: "Ages" },
      { id: "t", kind: "binary-tree", label: "Tree" },
      { id: "g", kind: "graph", label: "Roads" },
    ];
    const state: Record<string, StructureState> = {
      m: { kind: "hash-map", entries: [{ key: "ada", value: 36, bucket: 3 }] },
      t: {
        kind: "binary-tree",
        root: "r",
        nodes: [
          { id: "r", value: 5, left: "l", right: null },
          { id: "l", value: 2 },
        ],
      },
      g: {
        kind: "graph",
        directed: true,
        nodes: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
        ],
        edges: [{ from: "a", to: "b", weight: 7 }],
      },
    };
    const { container } = render(
      <DsaState structures={structures} state={state} highlight={["m/ada"]} />,
    );
    const ages = screen.getByRole("table", { name: "Ages" });
    expect(within(ages).getAllByRole("row")[1]).toHaveTextContent("3ada36 (changed)");
    await userEvent.click(screen.getByText("Text outline of Tree"));
    expect(screen.getByText("left:").closest("li")).toHaveTextContent("2");
    await userEvent.click(screen.getByText("Text list of Roads"));
    expect(screen.getByText(/A → B \(7\)/)).toBeInTheDocument();
    expect(container.querySelectorAll("svg circle")).toHaveLength(4);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("says when a structure is empty or missing", () => {
    render(
      <DsaState
        structures={[...STRUCTURES, { id: "x", kind: "array", label: "Missing" }]}
        state={{
          a: { kind: "array", items: [] },
          l: { kind: "linked-list", head: null, nodes: [] },
        }}
      />,
    );
    expect(screen.getByText("Numbers is empty.")).toBeInTheDocument();
    expect(screen.getByText("head → null (the list is empty)")).toBeInTheDocument();
    expect(screen.getAllByText("Not shown in this step.")).toHaveLength(3);
  });

  it("separates opposing graph arrows and scopes arrow markers to each diagram", () => {
    const structures: Structure[] = [{ id: "g", kind: "graph", label: "Routes" }];
    const state: Record<string, StructureState> = {
      g: {
        kind: "graph",
        directed: true,
        nodes: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
        ],
        edges: [
          { from: "a", to: "b" },
          { from: "b", to: "a" },
          { from: "a", to: "a" },
        ],
      },
    };
    const { container } = render(
      <>
        <DsaState structures={structures} state={state} />
        <DsaState structures={structures} state={state} />
      </>,
    );
    const markers = [...container.querySelectorAll("marker")];
    expect(new Set(markers.map((m) => m.id)).size).toBe(2);
    const paths = [...container.querySelectorAll(".dsa-edge")];
    expect(paths[0]?.getAttribute("d")).not.toBe(paths[1]?.getAttribute("d"));
    expect(paths[2]?.getAttribute("d")).toContain("C ");
    expect(paths[0]?.getAttribute("marker-end")).toBe(`url(#${markers[0]?.id})`);
    expect(paths[3]?.getAttribute("marker-end")).toBe(`url(#${markers[1]?.id})`);
  });
});

describe("authored dsa visualizations", () => {
  const DATA = {
    description: "Pushing two values onto a stack.",
    structures: [{ id: "s", kind: "stack", label: "Stack" }],
    steps: [
      { caption: "The stack starts empty.", state: { s: { kind: "stack", items: [] } } },
      { caption: "Push 1.", state: { s: { kind: "stack", items: [1] } }, highlight: ["s/0"] },
      { caption: "Push 2.", state: { s: { kind: "stack", items: [1, 2] } }, highlight: ["s/1"] },
    ],
  };

  it("steps through the author's captions", async () => {
    const { container } = render(<DsaInteractive data={DATA} />);
    expect(screen.getByText("The stack starts empty.")).toBeInTheDocument();
    expect(screen.getByText("Stack is empty.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Last step" }));
    expect(screen.getByText("Push 2.")).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Stack" })).getAllByRole("listitem")[0],
    ).toHaveTextContent("top2 (changed)");
    expect((await axe(container)).violations).toEqual([]);
  });

  it("refuses data in the wrong shape", () => {
    render(<DsaInteractive data={{ description: "x", structures: [], steps: [] }} />);
    expect(screen.getByRole("note", { name: "Unsupported content" })).toBeInTheDocument();
  });
});

const int = (v: number) => ({ t: "p" as const, k: "int", v });
const ref = (id: number) => ({ t: "r" as const, id });

function step(locals: Step["stack"][0]["locals"], heap: Step["heap"], line = 1): Step {
  return { line, event: "line", stack: [{ id: 1, name: "Global frame", locals }], heap, stdout: 0 };
}

describe("data structures derived from Python traces", () => {
  const node = (value: number, next: number | null) => ({
    kind: "object" as const,
    type: "Node",
    attrs: [
      ["value", int(value)],
      ["next", next === null ? { t: "p" as const, k: "NoneType", v: null } : ref(next)],
    ] as [string, ReturnType<typeof int> | ReturnType<typeof ref>][],
  });

  it("turns lists, dicts, linked nodes and trees into structures", () => {
    const s = step(
      [
        ["xs", ref(2)],
        ["ages", ref(3)],
        ["head", ref(4)],
        ["alias", ref(2)],
      ],
      {
        "2": { kind: "list", items: [int(1), int(2)], more: 0 },
        "3": { kind: "dict", entries: [[{ t: "p", k: "str", v: "ada" }, int(36)]], more: 0 },
        "4": node(1, 5),
        "5": node(2, null),
      },
    );
    const d = deriveStructures(s);
    expect(d.structures.map((x) => [x.label, x.kind])).toEqual([
      ["xs", "array"],
      ["ages", "hash-map"],
      ["head", "linked-list"],
    ]);
    expect(d.state.v2).toEqual({
      kind: "linked-list",
      head: "4",
      nodes: [
        { id: "4", value: 1, next: "5" },
        { id: "5", value: 2, next: null },
      ],
    });
  });

  it("highlights what changed since the previous step", () => {
    const before = deriveStructures(
      step([["xs", ref(2)]], { "2": { kind: "list", items: [int(1)], more: 0 } }),
    );
    const now = deriveStructures(
      step([["xs", ref(2)]], { "2": { kind: "list", items: [int(1), int(2)], more: 0 } }),
    );
    expect(changes(now, before)).toEqual(["v0/1"]);
  });

  it("offers the data-structure view in the trace viewer", async () => {
    const trace: ExecutionTrace = {
      version: 1,
      stdout: "",
      truncated: { steps: false, objects: false },
      steps: [
        step([], {}, 1),
        step([["xs", ref(2)]], { "2": { kind: "list", items: [int(4), int(5)], more: 0 } }, 2),
      ],
    };
    render(<PythonTraceView trace={trace} code={"xs = [4, 5]\nprint(xs)\n"} />);
    await userEvent.click(
      screen.getByRole("button", {
        name: "Data structures",
      }),
    );
    expect(screen.getByText("No lists, dicts or linked nodes in this step.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(
      within(screen.getByRole("list", { name: "xs" })).getAllByRole("listitem")[1],
    ).toHaveTextContent("[1]5 (changed)");
  });
});
