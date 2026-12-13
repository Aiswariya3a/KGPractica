import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { LessonContext } from "../../markdown/context";
import { LessonMarkdown } from "../../markdown/LessonMarkdown";
import type { RuntimeClient } from "../../runtime/client";
import type { SqlStepsTrace } from "../../runtime/sql/steps";
import { mockCommands } from "../../test/ipc";
import { vizServices } from "../../test/viz";
import { VizServicesContext } from "../services";
import type { VizServices } from "../services";
import { datasetFromMeta } from "./SqlTraceBlock";
import { SqlStepsView } from "./SqlStepsView";

const table = (rows: (string | number | null)[][], total = rows.length) => ({
  columns: ["name", "price"],
  rows,
  total,
});

const TRACE: SqlStepsTrace = {
  version: 1,
  kind: "sql-steps",
  steps: [
    {
      kind: "from",
      caption: "FROM products gives 250 rows.",
      table: table(
        [
          ["Pen", 1.5],
          ["Book", 12],
        ],
        250,
      ),
    },
    {
      kind: "where",
      caption: "WHERE price > 10 keeps 1 of 2 rows.",
      table: table([
        ["Pen", 1.5],
        ["Book", 12],
      ]),
      kept: [false, true],
    },
    {
      kind: "group",
      caption: "GROUP BY name makes 2 groups.",
      table: table([
        ["Book", 12],
        ["Pen", null],
      ]),
      groups: [1, 2],
    },
    {
      kind: "after",
      caption: "After UPDATE: 0 added, 1 changed, 0 removed.",
      table: table([["Book", 24]]),
      status: ["changed"],
    },
    {
      kind: "plan",
      caption: "How SQLite runs it (the query plan).",
      plan: [
        { id: 2, parent: 0, detail: "SCAN products" },
        { id: 5, parent: 2, detail: "USE TEMP B-TREE" },
      ],
    },
  ],
};

describe("SqlStepsView", () => {
  it("labels every row's fate in words, not colour alone", async () => {
    const { container } = render(<SqlStepsView trace={TRACE} />);
    expect(screen.getByText("FROM products gives 250 rows.")).toBeInTheDocument();
    expect(screen.getByText("Showing the first 2 of 250 rows.")).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
    const next = screen.getByRole("button", { name: "Next step" });
    await userEvent.click(next);
    const rows = within(screen.getByRole("region", { name: "Rows at this step" })).getAllByRole(
      "row",
    );
    expect(rows[1]).toHaveTextContent("removedPen1.5");
    expect(rows[2]).toHaveTextContent("keptBook12");
    await userEvent.click(next);
    expect(screen.getByText("group 2")).toBeInTheDocument();
    expect(screen.getByText("NULL")).toBeInTheDocument();
    await userEvent.click(next);
    expect(screen.getByText("changed")).toBeInTheDocument();
    await userEvent.click(next);
    expect(screen.getByText("SCAN products").closest("li")).toHaveTextContent("USE TEMP B-TREE");
    expect((await axe(container)).violations).toEqual([]);
  });

  it("shows why a query falls back, and errors", () => {
    render(
      <SqlStepsView
        trace={{ ...TRACE, note: "Queries with WITH are shown as their result and query plan." }}
      />,
    );
    expect(screen.getByRole("note")).toHaveTextContent("WITH");
    render(
      <SqlStepsView
        trace={{ version: 1, kind: "sql-steps", steps: [], error: "no such column: nope" }}
      />,
    );
    expect(screen.getByRole("note", { name: "Visualization error" })).toHaveTextContent(
      "no such column: nope",
    );
  });
});

describe("sql trace blocks", () => {
  it("reads the dataset name from the info string", () => {
    expect(datasetFromMeta('trace dataset="shop"')).toBe("shop");
    expect(datasetFromMeta("trace")).toBeUndefined();
    expect(datasetFromMeta('trace dataset="../x"')).toBeUndefined();
  });

  function setup(services: VizServices, markdown: string) {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <LessonContext.Provider
          value={{ contentId: "py", moduleId: "m2", lessonFiles: {}, onOpenModule: vi.fn() }}
        >
          <VizServicesContext.Provider value={services}>
            <LessonMarkdown markdown={markdown} />
          </VizServicesContext.Provider>
        </LessonContext.Provider>
      </QueryClientProvider>,
    );
  }

  it("runs nothing until clicked, then uses the module's dataset", async () => {
    const calls: unknown[] = [];
    const services = vizServices({
      sql: () =>
        ({
          trace: (r: unknown) => (calls.push(r), Promise.resolve(TRACE)),
        }) as unknown as RuntimeClient,
      dataset: (contentId, moduleId, name) => (
        calls.push([contentId, moduleId, name]),
        Promise.resolve("CREATE TABLE t (x);")
      ),
    });
    setup(services, '```sql trace dataset="shop"\nSELECT name FROM products\n```');
    expect(calls).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Visualize" }));
    expect(await screen.findByRole("region", { name: "SQL steps" })).toBeInTheDocument();
    expect(calls).toEqual([
      ["py", "m2", "shop"],
      { source: "SELECT name FROM products", dataset: "CREATE TABLE t (x);" },
    ]);
  });

  it("supports interactive sql-steps data", async () => {
    mockCommands({
      get_visualization_data: () => ({
        dataset: "shop",
        query: "SELECT 1 FROM t",
        description: "A query.",
      }),
    });
    setup(vizServices({}), ':::interactive{type="sql-steps" id="q"}\n:::');
    expect(await screen.findByText("A query.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Visualize" })).toBeInTheDocument();
  });
});
