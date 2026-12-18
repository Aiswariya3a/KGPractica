import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { LessonContext } from "../markdown/context";
import { LessonMarkdown } from "../markdown/LessonMarkdown";
import type { RuntimeClient } from "../runtime/client";
import { mockCommands } from "../test/ipc";
import { vizServices } from "../test/viz";
import { PythonTraceView } from "./python/PythonTraceView";
import { valuePreview } from "./python/GuidedState";
import { TraceLauncher } from "./python/TraceLauncher";
import { VIZ_FEATURES } from "./registry";
import { VizServicesContext } from "./services";
import { Stepper } from "./Stepper";
import type { ExecutionTrace, Step } from "./trace";

const int = (v: number) => ({ t: "p" as const, k: "int", v });
const CODE = "xs = [1]\nxs.append(2)\nprint(len(xs))\n";

function frame(locals: Step["stack"][0]["locals"]) {
  return [{ id: 1, name: "Global frame", locals }];
}

const TRACE: ExecutionTrace = {
  version: 1,
  stdout: "2\n",
  truncated: { steps: false, objects: false },
  steps: [
    { line: 1, event: "call", stack: frame([]), heap: {}, stdout: 0 },
    { line: 1, event: "line", stack: frame([]), heap: {}, stdout: 0 },
    {
      line: 2,
      event: "line",
      stack: frame([["xs", { t: "r", id: 2 }]]),
      heap: { "2": { kind: "list", items: [int(1)], more: 0 } },
      stdout: 0,
    },
    {
      line: 3,
      event: "line",
      stack: frame([["xs", { t: "r", id: 2 }]]),
      heap: { "2": { kind: "list", items: [int(1), int(2)], more: 0 } },
      stdout: 0,
    },
    {
      line: 3,
      event: "return",
      stack: frame([["xs", { t: "r", id: 2 }]]),
      heap: { "2": { kind: "list", items: [int(1), int(2)], more: 0 } },
      stdout: 2,
      returned: { t: "p", k: "NoneType", v: null },
    },
  ],
};

afterEach(() => {
  vi.useRealTimers();
});

describe("Stepper", () => {
  function renderStepper(count = 4) {
    return render(
      <Stepper label="Demo" count={count} caption={(i) => `Caption ${String(i + 1)}`}>
        {(i) => <p>Body {i + 1}</p>}
      </Stepper>,
    );
  }

  it("opens paused at step 1 and steps with buttons, keys and the slider", async () => {
    const { container } = renderStepper();
    expect(screen.getByText("Body 1")).toBeInTheDocument();
    expect(screen.getByText("Caption 1")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("button", { name: "Previous step" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("button", { name: "Play" })).toHaveAttribute("aria-pressed", "false");
    expect((await axe(container)).violations).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Body 2")).toBeInTheDocument();
    expect(screen.getByText("Step 2 of 4")).toBeInTheDocument();
    screen.getByRole("button", { name: "Next step" }).focus();
    await userEvent.keyboard("{End}");
    expect(screen.getByText("Body 4")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByText("Body 3")).toBeInTheDocument();
    await userEvent.keyboard("{Home}");
    expect(screen.getByText("Body 1")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider", { name: "Step" }), { target: { value: "2" } });
    expect(screen.getByText("Caption 3")).toBeInTheDocument();
  });

  it("plays at the chosen speed and stops at the end", async () => {
    vi.useFakeTimers();
    renderStepper(3);
    fireEvent.click(screen.getByRole("combobox", { name: "Speed" }));
    fireEvent.click(screen.getByRole("option", { name: "Fast" }));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(screen.getByText("Body 2")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText("Body 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play" })).toHaveAttribute("aria-pressed", "false");
  });
});

describe("PythonTraceView", () => {
  it("shows function results and resumes the caller without exposing heap terminology", async () => {
    const fn = { id: 2, name: "home", locals: [] };
    const value = { t: "p" as const, k: "str", v: "Welcome" };
    const trace: ExecutionTrace = {
      ...TRACE,
      stdout: "Welcome\n",
      steps: [
        {
          line: 3,
          event: "return",
          stack: [...frame([]), fn],
          heap: {},
          stdout: 0,
          returned: value,
        },
        { line: 8, event: "line", stack: frame([["page", value]]), heap: {}, stdout: 0 },
        { line: 8, event: "return", stack: frame([["page", value]]), heap: {}, stdout: 8 },
      ],
    };
    render(
      <PythonTraceView
        trace={trace}
        code={
          "def home():\n    # Return the greeting\n    return 'Welcome'\n\n\n\npage = home()\nprint(page)"
        }
      />,
    );
    const result = screen.getByRole("region", { name: "Function result" });
    expect(result).toHaveTextContent("home returns");
    expect(within(result).getByText("'Welcome'")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(
      screen.getByText("Back in the main program: `page` is set to 'Welcome'."),
    ).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Variable page" })).toHaveTextContent("New");
    await userEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByRole("region", { name: "Output so far" })).toHaveTextContent("Welcome");
    expect(screen.queryByRole("region", { name: "Objects" })).toBeNull();
  });

  it("keeps cyclic or missing values understandable without an endless expansion", () => {
    const ref = { t: "r" as const, id: 1 };
    expect(valuePreview(ref, { "1": { kind: "list", items: [ref], more: 0 } })).toBe(
      "[Same object]",
    );
    expect(valuePreview(ref, {})).toBe("Value not captured");
  });
  it("marks the next line, the line that ran, changes and references", async () => {
    const { container } = render(<PythonTraceView trace={TRACE} code={CODE} />);
    expect(screen.getByText("The program starts.")).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
    const next = screen.getByRole("button", { name: "Next step" });
    await userEvent.click(next);
    await userEvent.click(next);
    expect(screen.getByText("Line 1 ran: `xs` is set to [1].")).toBeInTheDocument();
    await userEvent.click(next);
    expect(screen.getByText("Line 2 ran: `xs` becomes [1, 2].")).toBeInTheDocument();
    const code = screen.getByRole("list", { name: "Code" });
    const current = within(code)
      .getAllByRole("listitem")
      .find((li) => li.getAttribute("aria-current") === "step");
    expect(current).toHaveTextContent("3print(len(xs)) (next to run)");
    expect(within(code).getByText("(just ran)").closest("li")).toHaveTextContent("xs.append(2)");
    const variable = screen.getByRole("article", { name: "Variable xs" });
    expect(variable).toHaveTextContent("Updated");
    expect(variable).toHaveTextContent("Before[1]");
    expect(
      within(within(variable).getByRole("list", { name: "list items" })).getAllByRole(
        "listitem",
      )[1],
    ).toHaveTextContent("Index 12");
    expect(screen.queryByRole("link", { name: "list #2" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Memory details" }));
    const objects = screen.getByRole("region", { name: "Objects" });
    expect(within(objects).getByText(/\(changed in this step\)/)).toBeInTheDocument();
    const reference = screen.getByRole("link", { name: "list #2" });
    const target = document.getElementById(reference.getAttribute("href")?.slice(1) ?? "");
    expect(target).toHaveClass("heap-object");
    await userEvent.click(reference);
    expect(target).toHaveFocus();
    expect(target).toHaveClass("heap-selected");
    expect(container.querySelector(".arrows")).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Last step" }));
    expect(screen.getByText('The program ends. It printed "2".')).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Output so far" })).getByText("2"),
    ).toBeInTheDocument();
  });

  it("resolves nested function references in either viewing mode and scopes repeated traces", async () => {
    const step: Step = {
      line: 1,
      event: "line",
      stdout: 0,
      stack: frame([
        ["routes", { t: "r", id: 2 }],
        ["alias", { t: "r", id: 2 }],
      ]),
      heap: {
        "2": {
          kind: "dict",
          entries: [
            [
              { t: "p", k: "str", v: "/" },
              { t: "r", id: 3 },
            ],
          ],
          more: 0,
        },
        "3": { kind: "function", name: "home", params: [] },
      },
    };
    const trace: ExecutionTrace = { ...TRACE, steps: [step] };
    render(
      <>
        <PythonTraceView trace={trace} code="routes = {}" />
        <PythonTraceView trace={trace} code="routes = {}" />
      </>,
    );
    const views = screen.getAllByRole("region", { name: "Python execution" });
    const first = views[0];
    const second = views[1];
    if (!first || !second) throw new Error("Missing trace views");
    const routes = within(first).getByRole("article", { name: "Variable routes" });
    expect(routes).toHaveTextContent("home (function)");
    expect(routes).toHaveTextContent("Shares the same object as alias");
    await userEvent.click(within(first).getByRole("button", { name: "Memory details" }));
    await userEvent.click(within(second).getByRole("button", { name: "Memory details" }));
    const href = within(first).getAllByRole("link", { name: "dict #2" })[0]?.getAttribute("href");
    expect(within(second).getAllByRole("link", { name: "dict #2" })[0]).not.toHaveAttribute(
      "href",
      href,
    );
    const functionRef = within(first).getByRole("link", { name: "function home #3" });
    const target = document.getElementById(functionRef.getAttribute("href")?.slice(1) ?? "");
    await userEvent.click(functionRef);
    expect(target).toHaveFocus();
    expect(target?.closest("details")).toHaveAttribute("open");
    await userEvent.click(within(first).getByRole("button", { name: "Data structures" }));
    const links = within(first).getAllByRole("link", { name: "dict #2" });
    await userEvent.click(links[0] ?? document.body);
    expect(within(first).getByText("Object details").closest("details")).toHaveAttribute("open");
    for (const ref of links) expect(ref).toHaveClass("trace-ref-selected");
  });

  it("explains limits and errors", () => {
    render(
      <PythonTraceView
        trace={{
          ...TRACE,
          truncated: { steps: true, objects: true },
          error: "ValueError: bad",
          error_line: 3,
        }}
        code={CODE}
      />,
    );
    expect(screen.getByText(/Showing the first 5 steps/)).toBeInTheDocument();
    expect(screen.getByText(/more than 200/)).toBeInTheDocument();
    expect(
      screen.getByText(/stopped with an error: ValueError: bad \(line 3\)/),
    ).toBeInTheDocument();
    render(
      <PythonTraceView
        trace={{ ...TRACE, steps: [], error: "SyntaxError: invalid syntax", error_line: 1 }}
        code="x ="
      />,
    );
    expect(screen.getByRole("note", { name: "Visualization error" })).toHaveTextContent(
      "SyntaxError: invalid syntax (line 1)",
    );
  });
});

function fakePython(trace: (req: { source: string; stdin: string }) => Promise<unknown>) {
  return { trace } as unknown as RuntimeClient;
}

describe("Visualize", () => {
  it("runs nothing until clicked, then traces the code", async () => {
    const calls: { source: string; stdin: string }[] = [];
    render(
      <VizServicesContext.Provider
        value={vizServices({
          python: () => fakePython((r) => (calls.push(r), Promise.resolve(TRACE))),
        })}
      >
        <TraceLauncher code={CODE} stdin="5" />
      </VizServicesContext.Provider>,
    );
    expect(calls).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Visualize" }));
    expect(await screen.findByRole("region", { name: "Python execution" })).toBeInTheDocument();
    expect(calls).toEqual([{ source: CODE, stdin: "5" }]);
    expect(screen.getByRole("button", { name: "Visualize again" })).toBeInTheDocument();
  });

  it("reports failures plainly", async () => {
    render(
      <VizServicesContext.Provider
        value={vizServices({
          python: () => fakePython(() => Promise.reject(new Error("too long"))),
        })}
      >
        <TraceLauncher code={CODE} />
      </VizServicesContext.Provider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Visualize" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("too long");
  });

  it("loads interactive python-trace data from the course", async () => {
    const asked: Record<string, unknown>[] = [];
    mockCommands({
      get_visualization_data: (args) => {
        asked.push(args);
        return { code: "x = 1\n", description: "Assigning a value." };
      },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LessonContext.Provider
          value={{ contentId: "py", moduleId: "m1", lessonFiles: {}, onOpenModule: vi.fn() }}
        >
          <VizServicesContext.Provider
            value={vizServices({ python: () => fakePython(() => Promise.resolve(TRACE)) })}
          >
            <LessonMarkdown markdown={':::interactive{type="python-trace" id="assign"}\n:::'} />
          </VizServicesContext.Provider>
        </LessonContext.Provider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Assigning a value.")).toBeInTheDocument();
    expect(asked).toEqual([{ contentId: "py", moduleId: "m1", vizId: "assign" }]);
    expect(screen.getByRole("button", { name: "Visualize" })).toBeInTheDocument();
  });

  it("renders exactly the visualizations the Rust side accepts", () => {
    const rust = readFileSync("crates/kgpractica-content/src/features.rs", "utf8");
    const accepted = [...rust.matchAll(/"(viz:[a-z-]+@\d+)"/g)].map((m) => m[1]);
    expect([...new Set(accepted)].sort()).toEqual([...VIZ_FEATURES].sort());
  });
});
