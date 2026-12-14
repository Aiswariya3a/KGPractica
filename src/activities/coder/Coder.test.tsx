import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { forwardRef, useImperativeHandle, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { activityRegistry } from "..";
import type { ActivityView } from "../../ipc/bindings/ActivityView";
import type { AttemptResult } from "../../ipc/bindings/AttemptResult";
import { LessonContext } from "../../markdown/context";
import { RuntimeClient } from "../../runtime/client";
import type { WorkerLike } from "../../runtime/client";
import type {
  FromWorker,
  QueryResult,
  RunRequest,
  RunResult,
  ToWorker,
} from "../../runtime/protocol";
import { readStdin } from "../../runtime/stdin";
import { mockCommands } from "../../test/ipc";
import { NO_PACKS } from "../../test/packs";
import { vizServices } from "../../test/viz";
import { VizServicesContext } from "../../viz/services";
import type { VizServices } from "../../viz/services";
import { ActivityHost } from "../ActivityHost";
import type { CodeEditorHandle, CodeEditorProps } from "./CodeEditor";
import { CoderServicesContext } from "./services";
import type { CoderServices } from "./services";
import { NO_MILESTONES } from "../../test/results";

// CodeMirror needs layout APIs jsdom lacks; a labelled textarea stands in with the same contract.
vi.mock("./CodeEditor", () => ({
  CodeEditor: forwardRef<CodeEditorHandle, CodeEditorProps>(function FakeEditor(props, ref) {
    const [value, setValue] = useState(props.initialCode);
    useImperativeHandle(ref, () => ({
      setCode: (code: string) => {
        setValue(code);
        props.onChange(code);
      },
      goToLine: () => undefined,
    }));
    return (
      <textarea
        aria-label={props.label}
        value={value}
        readOnly={props.readOnly}
        onChange={(e) => {
          setValue(e.target.value);
          props.onChange(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.ctrlKey && e.shiftKey) props.onRunTests();
          else if (e.key === "Enter" && e.ctrlKey) props.onRun();
        }}
      />
    );
  }),
}));

type Engine = (request: RunRequest) => Partial<RunResult> & { stdout?: string; stderr?: string };

/** A runtime client backed by a scripted fake worker. */
function fakeClient(engine: Engine, query?: (source: string) => QueryResult) {
  const runs: RunRequest[] = [];
  const client = new RuntimeClient(() => {
    const w: WorkerLike & { emit: (m: FromWorker) => void } = {
      onmessage: null,
      onerror: null,
      terminate: () => undefined,
      emit: (m) => w.onmessage?.({ data: m } as MessageEvent<FromWorker>),
      postMessage: (m: ToWorker) =>
        queueMicrotask(() => {
          if (m.type === "init")
            w.emit({ type: "ready", meta: { engine: "pyodide", version: "314.0.8" } });
          if (m.type === "run") {
            runs.push(m.request);
            const r = engine(m.request);
            if (r.stdout) w.emit({ type: "output", id: m.id, stream: "stdout", text: r.stdout });
            if (r.stderr) w.emit({ type: "output", id: m.id, stream: "stderr", text: r.stderr });
            w.emit({
              type: "run-result",
              id: m.id,
              result: {
                exit_code: r.exit_code ?? 0,
                check_passed: r.check_passed ?? null,
                ...(r.page ? { page: r.page } : {}),
              },
            });
          }
          if (m.type === "query" && query)
            w.emit({ type: "query-result", id: m.id, result: query(m.request.source) });
        }),
    };
    return w;
  }, "/runtimes/fake/");
  return { client, runs };
}

const PY_ACTIVITY: ActivityView = {
  id: "code-py",
  type: "code-editor",
  version: 1,
  data: {
    id: "code-py",
    type: "code-editor",
    version: 1,
    title: "Sum",
    prompt: "Print the sum of the two numbers you read.",
    language: "python",
    starter_code: "a = int(input())\nb = int(input())\n",
    tests: [
      { id: "t1", name: "Small numbers", stdin: "2\n3\n", expected: { stdout: "5" } },
      {
        id: "t2",
        name: "Negative numbers",
        visible: false,
        stdin: "-2\n-3\n",
        expected: { stdout: "-5" },
      },
    ],
  },
  progress: {
    activity_id: "code-py",
    attempts: 0,
    passed: false,
    mastered: false,
    best_score: null,
    awaiting_review: null,
  },
  draft: null,
  earlier_version: false,
};

function sumEngine(request: RunRequest) {
  const lines = request.stdin.split("\n").filter(Boolean).map(Number);
  if (request.source.includes("print(a + b)"))
    return { stdout: `${String((lines[0] ?? 0) + (lines[1] ?? 0))}\n` };
  if (request.source.includes("boom")) {
    return {
      stderr:
        "Traceback (most recent call last):\n  File \"main.py\", line 3, in <module>\nNameError: name 'boom' is not defined\n",
      exit_code: 1,
    };
  }
  return { stdout: "" };
}

function setup(
  activity: ActivityView,
  services: Partial<CoderServices> & Pick<CoderServices, "runtime">,
  viz: VizServices = vizServices({
    python: () => services.runtime("python"),
    sql: () => services.runtime("sql"),
  }),
) {
  const drafts: [string, string][] = [];
  const submits: Record<string, unknown>[] = [];
  mockCommands({
    submit_attempt: (args) => {
      submits.push(args);
      const response = args.response as {
        kind: string;
        results?: { id: string; stdout: string }[];
      };
      const feedback = (response.results ?? []).map((r) => ({
        item: r.id,
        correct: r.stdout.trim() !== "" && !r.stdout.includes("wrong"),
      }));
      const passed = feedback.length > 0 && feedback.every((f) => f.correct);
      const result: AttemptResult = {
        outcome: {
          attempt_id: 1,
          status: "scored",
          score: {
            score: feedback.filter((f) => f.correct).length,
            max: Math.max(1, feedback.length),
          },
          passed,
          feedback:
            response.kind === "query_result" ? [{ item: "result", correct: true }] : feedback,
          xp_awarded: passed ? [{ reason: "first_pass", amount: 20 }] : [],
          activity_mastered: false,
        },
        explanations: [],
        milestones: NO_MILESTONES,
        progress: { ...activity.progress, attempts: 1, passed },
      };
      return result;
    },
  });
  const value: CoderServices = {
    runtimeLabel: (kind) => (kind === "python" ? "Python" : "SQL"),
    loadDataset: () => Promise.resolve("CREATE TABLE t (x);"),
    saveDraft: (id, code) => {
      drafts.push([id, code]);
      return Promise.resolve();
    },
    loadTddHarness: () => Promise.reject(new Error("no TDD harness in this test")),
    packs: NO_PACKS,
    ...services,
  };
  const utils = render(
    <QueryClientProvider client={new QueryClient()}>
      <LessonContext.Provider
        value={{ contentId: "py", moduleId: "m1", lessonFiles: {}, onOpenModule: vi.fn() }}
      >
        <CoderServicesContext.Provider value={value}>
          <VizServicesContext.Provider value={viz}>
            <main>
              <ActivityHost
                contentId="py"
                moduleId="m1"
                activity={activity}
                registry={activityRegistry}
                onProgress={vi.fn()}
              />
            </main>
          </VizServicesContext.Provider>
        </CoderServicesContext.Provider>
      </LessonContext.Provider>
    </QueryClientProvider>,
  );
  return { ...utils, drafts, submits };
}

async function typeCode(text: string) {
  const editor = screen.getByRole("textbox", { name: "Python code" });
  await userEvent.click(editor);
  await userEvent.keyboard("{Control>}{End}{/Control}");
  await userEvent.type(editor, text);
}

describe("Coder workspace", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs code with the given input and shows the output", async () => {
    const { client, runs } = fakeClient(sumEngine);
    const { container } = setup(PY_ACTIVITY, { runtime: () => client });
    expect(screen.getByText("Python", { selector: ".coder-bar span" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check answer" })).toBeNull();
    expect((await axe(container)).violations).toEqual([]);

    await typeCode("print(a + b)");
    await userEvent.click(screen.getByText("Input for Run"));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Text your program reads from input()" }),
      "4{Enter}5",
    );
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(await screen.findByLabelText("Program output")).toHaveTextContent("9");
    expect(screen.getByRole("status")).toHaveTextContent("Finished.");
    expect(runs.at(-1)).toMatchObject({ stdin: "4\n5" });
  });

  it("explains errors in plain language first", async () => {
    const { client } = fakeClient(sumEngine);
    setup(PY_ACTIVITY, { runtime: () => client });
    await typeCode("boom");
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    const note = await screen.findByRole("note", { name: "Error" });
    expect(note).toHaveTextContent("A name is used before it has a value");
    expect(within(note).getByRole("button", { name: "Go to line 3" })).toBeInTheDocument();
    expect(screen.getByText("Show full error")).toBeInTheDocument();
  });

  it("runs only visible tests locally and keeps hidden ones hidden until they fail", async () => {
    const { client, runs } = fakeClient(sumEngine);
    setup(PY_ACTIVITY, { runtime: () => client });
    await typeCode("print(a + b)");
    await userEvent.click(screen.getByRole("button", { name: "Run tests" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("1 of 1 tests passed."),
    );
    expect(runs).toHaveLength(1);
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("Small numbers")).toBeInTheDocument();
    expect(within(panel).queryByText("Negative numbers")).toBeNull();
    expect(panel).toHaveTextContent("1 more test runs when you submit");
  });

  it("submits every test's raw output for Rust to score", async () => {
    const { client } = fakeClient(sumEngine);
    const { submits } = setup(PY_ACTIVITY, { runtime: () => client });
    await typeCode("print(a + b)");
    await userEvent.click(screen.getByRole("button", { name: "Submit for checking" }));
    expect(await screen.findByText("+20 XP")).toBeInTheDocument();
    expect(submits[0]).toMatchObject({
      activityId: "code-py",
      runtimeMeta: { engine: "pyodide", version: "314.0.8" },
      response: {
        kind: "test_run",
        results: [
          {
            id: "t1",
            stdout: "5\n",
            stderr: "",
            exit_code: 0,
            timed_out: false,
            check_passed: null,
          },
          {
            id: "t2",
            stdout: "-5\n",
            stderr: "",
            exit_code: 0,
            timed_out: false,
            check_passed: null,
          },
        ],
      },
    });
    // Try again keeps the code.
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("textbox", { name: "Python code" })).toHaveValue(
      "a = int(input())\nb = int(input())\nprint(a + b)",
    );
  });

  it("shows a failing hidden test with its expected output", async () => {
    const { client } = fakeClient((r) =>
      r.stdin.startsWith("-") ? { stdout: "wrong\n" } : { stdout: "5\n" },
    );
    setup(PY_ACTIVITY, { runtime: () => client });
    await userEvent.click(screen.getByRole("button", { name: "Submit for checking" }));
    await screen.findByText("Not yet");
    await userEvent.click(screen.getByRole("tab", { name: "Tests (2)" }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("Negative numbers")).toBeInTheDocument();
    expect(within(panel).getByText("(hidden test)")).toBeInTheDocument();
    expect(within(panel).getByText("-5")).toBeInTheDocument();
  });

  it("autosaves the draft after typing stops", async () => {
    const { client } = fakeClient(sumEngine);
    const { drafts } = setup(PY_ACTIVITY, { runtime: () => client });
    await typeCode("x");
    await waitFor(
      () => expect(drafts.at(-1)).toEqual(["code-py", "a = int(input())\nb = int(input())\nx"]),
      { timeout: 2000 },
    );
    expect(await screen.findByText("Saved on this computer")).toBeInTheDocument();
  });

  it("starts from the saved draft and can reset to the starter code", async () => {
    const { client } = fakeClient(sumEngine);
    setup({ ...PY_ACTIVITY, draft: "print('mine')" }, { runtime: () => client });
    const editor = screen.getByRole("textbox", { name: "Python code" });
    expect(editor).toHaveValue("print('mine')");
    await userEvent.click(screen.getByRole("button", { name: "Reset code" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Reset code" }),
    );
    expect(editor).toHaveValue("a = int(input())\nb = int(input())\n");
  });

  it("works on the project folder: Learn, then Build, file by file (ADR-0022)", async () => {
    const { client, runs } = fakeClient(sumEngine);
    const saved: [string, string][] = [];
    const step: ActivityView = {
      ...PY_ACTIVITY,
      id: "gb-2",
      type: "project-step",
      data: {
        id: "gb-2",
        type: "project-step",
        version: 1,
        title: "Add two marks",
        prompt: "Print the total of the two marks.",
        learn: "Use `+` to add two numbers.",
        project: "grade-book",
        step: 2,
        files: { "report.py": "def total(a, b):\n    return 0\n" },
        tests: (PY_ACTIVITY.data as { tests: unknown }).tests,
        // Added by the app: the project and its folder at this step.
        language: "python",
        entry: "main.py",
        project_files: [
          { path: "main.py", content: "a = int(input())\nb = int(input())\n" },
          { path: "report.py", content: "def total(a, b):\n    return 0\n" },
        ],
      },
    };
    const { submits, container } = setup(step, {
      runtime: () => client,
      saveProjectFile: (path, code) => {
        saved.push([path, code]);
        return Promise.resolve();
      },
    });
    expect(screen.getByText("Project step")).toBeInTheDocument();
    expect(
      screen.getByText(/Step 2 of your project\..*This step adds: report\.py\./),
    ).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Learn" })).toHaveTextContent(
      "Use + to add two numbers.",
    );
    expect(screen.getByRole("heading", { name: "Build" })).toBeInTheDocument();
    const files = screen.getByRole("navigation", { name: "Project files" });
    expect(within(files).getByRole("button", { name: /^main\.py/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    // main.py came from step 1 and can't be reset here; report.py is this step's.
    expect(screen.queryByRole("button", { name: "Reset this file" })).toBeNull();
    await userEvent.type(screen.getByRole("textbox", { name: "File main.py" }), "print(a + b)");
    await userEvent.click(within(files).getByRole("button", { name: "report.py" }));
    const report = screen.getByRole("textbox", { name: "File report.py" });
    expect(report).toHaveValue("def total(a, b):\n    return 0\n");
    await userEvent.type(report, "#");
    expect(screen.getByRole("button", { name: "Reset this file" })).toBeInTheDocument();
    await waitFor(() =>
      expect(saved).toContainEqual(["main.py", "a = int(input())\nb = int(input())\nprint(a + b)"]),
    );
    await userEvent.click(screen.getByRole("button", { name: "Submit for checking" }));
    await waitFor(() => expect(submits).toHaveLength(1));
    // Tests run the entry file, with the other project files beside it.
    expect(runs[0]).toMatchObject({
      source: "a = int(input())\nb = int(input())\nprint(a + b)",
      entry: "main.py",
      files: { "report.py": "def total(a, b):\n    return 0\n#" },
    });
    expect(submits[0]).toMatchObject({ activityId: "gb-2" });
    await waitFor(() =>
      expect(saved).toContainEqual(["report.py", "def total(a, b):\n    return 0\n#"]),
    );
    expect(screen.queryByRole("tab", { name: "Visualize" })).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("previews a web project's page in a frame that runs nothing (ADR-0024)", async () => {
    const { client, runs } = fakeClient((request) =>
      request.preview?.path === "/missing"
        ? {
            page: {
              status: "404 NOT FOUND",
              content_type: "text/plain",
              body: "nothing here",
              truncated: false,
            },
          }
        : {
            stdout: "Your app is ready. Open Preview to see its pages.\n",
            page: {
              status: "200 OK",
              content_type: "text/html; charset=utf-8",
              body: "<h1>My blog</h1>",
              truncated: false,
            },
          },
    );
    const step: ActivityView = {
      ...PY_ACTIVITY,
      id: "blog-1",
      type: "project-step",
      data: {
        id: "blog-1",
        type: "project-step",
        version: 1,
        prompt: "Show a home page.",
        project: "blog",
        step: 1,
        files: { "app.py": "" },
        tests: (PY_ACTIVITY.data as { tests: unknown }).tests,
        language: "python",
        entry: "app.py",
        web_app: "app",
        project_files: [
          { path: "app.py", content: "from flask import Flask\napp = Flask(__name__)\n" },
          { path: "templates/index.html", content: "<h1>My blog</h1>" },
        ],
      },
    };
    const { container } = setup(step, { runtime: () => client });
    await userEvent.click(screen.getByRole("tab", { name: "Preview" }));
    expect(screen.getByLabelText("Page address")).toHaveValue("/");
    await userEvent.click(screen.getByRole("button", { name: "Show page" }));
    const frame = await screen.findByTitle("Your app's page /");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame).toHaveAttribute("srcdoc", "<h1>My blog</h1>");
    expect(runs.at(-1)).toMatchObject({
      source: "from flask import Flask\napp = Flask(__name__)\n",
      entry: "app.py",
      files: { "templates/index.html": "<h1>My blog</h1>" },
      preview: { path: "/", app: "app" },
    });
    expect(screen.getByRole("status")).toHaveTextContent("The page answered 200 OK.");
    // jsdom can't host axe inside a frame; the frame itself is checked from outside (title).
    expect((await axe(container, { iframes: false })).violations).toEqual([]);

    // Other addresses are typed, not clicked; text answers are shown as text.
    await userEvent.clear(screen.getByLabelText("Page address"));
    await userEvent.type(screen.getByLabelText("Page address"), "missing{Enter}");
    expect(await screen.findByLabelText("Page text")).toHaveTextContent("nothing here");
    expect(screen.getByText("/missing: 404 NOT FOUND")).toBeInTheDocument();
  });

  it("offers Preview only for web projects", () => {
    const { client } = fakeClient(sumEngine);
    setup(PY_ACTIVITY, { runtime: () => client });
    expect(screen.queryByRole("tab", { name: "Preview" })).toBeNull();
  });

  it("supports the keyboard shortcuts", async () => {
    const { client, runs } = fakeClient(sumEngine);
    setup(PY_ACTIVITY, { runtime: () => client });
    await typeCode("print(a + b)");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await screen.findByLabelText("Program output");
    await userEvent.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}");
    await waitFor(() => expect(runs).toHaveLength(2));
  });

  it("shows a stopped run plainly", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const silent = new RuntimeClient(
      () => {
        const w: WorkerLike = {
          onmessage: null,
          onerror: null,
          terminate: () => undefined,
          postMessage: (m: ToWorker) => {
            if (m.type === "init")
              queueMicrotask(() =>
                w.onmessage?.({
                  data: { type: "ready", meta: { engine: "pyodide", version: "1" } },
                } as MessageEvent<FromWorker>),
              );
          },
        };
        return w;
      },
      "/x/",
      { runMs: 50, loadMs: 1000, outputChars: 100 },
    );
    setup(PY_ACTIVITY, { runtime: () => silent });
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("ran longer than the time limit"),
    );
  });

  it("lets the learner type input while the program runs", async () => {
    let buffer: SharedArrayBuffer | undefined;
    const interactive = new RuntimeClient(
      () => {
        const w: WorkerLike = {
          onmessage: null,
          onerror: null,
          terminate: () => undefined,
          postMessage: (m: ToWorker) =>
            queueMicrotask(() => {
              const emit = (data: FromWorker) =>
                w.onmessage?.({ data } as MessageEvent<FromWorker>);
              if (m.type === "init") {
                buffer = m.stdinBuffer;
                emit({ type: "ready", meta: { engine: "pyodide", version: "1" } });
              }
              if (m.type !== "run") return;
              emit({ type: "output", id: m.id, stream: "stdout", text: "Name? " });
              emit({ type: "stdin-request", id: m.id });
              const poll = () => {
                if (!buffer || Atomics.load(new Int32Array(buffer, 0, 1), 0) === 0) {
                  setTimeout(poll, 5);
                  return;
                }
                emit({
                  type: "output",
                  id: m.id,
                  stream: "stdout",
                  text: `Hi ${(readStdin(buffer) ?? "").trim()}\n`,
                });
                emit({
                  type: "run-result",
                  id: m.id,
                  result: { exit_code: 0, check_passed: null },
                });
              };
              poll();
            }),
        };
        return w;
      },
      "/x/",
      undefined,
      true,
    );
    setup(PY_ACTIVITY, { runtime: () => interactive });
    expect(screen.queryByText("Input for Run")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    const input = await screen.findByRole("textbox", { name: "Your program is waiting for input" });
    expect(input).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for your input");
    await userEvent.type(input, "Ada{Enter}");
    const output = await screen.findByLabelText("Program output");
    await waitFor(() => expect(output).toHaveTextContent("Name? Ada Hi Ada"));
    expect(screen.queryByRole("textbox", { name: "Your program is waiting for input" })).toBeNull();
  });

  it("visualizes the code currently in the editor", async () => {
    const { client } = fakeClient(sumEngine);
    const traced: { source: string; stdin: string }[] = [];
    const python = {
      trace: (r: { source: string; stdin: string }) => {
        traced.push(r);
        return Promise.resolve({
          version: 1,
          steps: [],
          stdout: "",
          truncated: { steps: false, objects: false },
          error: "SyntaxError: invalid syntax",
          error_line: 3,
        });
      },
    } as unknown as RuntimeClient;
    setup(PY_ACTIVITY, { runtime: () => client }, vizServices({ python: () => python }));
    await typeCode("print(a +");
    await userEvent.click(screen.getByRole("tab", { name: "Visualize" }));
    await userEvent.click(screen.getByRole("button", { name: "Visualize my code" }));
    expect(await screen.findByRole("note", { name: "Visualization error" })).toHaveTextContent(
      "line 3",
    );
    expect(traced[0]?.source).toBe("a = int(input())\nb = int(input())\nprint(a +");
  });

  it("explains when this build cannot download the C runtime", async () => {
    const { client } = fakeClient(sumEngine);
    const data = { ...(PY_ACTIVITY.data as Record<string, unknown>), language: "c" };
    setup({ ...PY_ACTIVITY, data }, { runtime: () => client });
    expect(await screen.findByRole("note", { name: "Language not available" })).toHaveTextContent(
      "can't be downloaded in this version",
    );
    expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
  });
});

describe("SQL query workspace", () => {
  const SQL_ACTIVITY: ActivityView = {
    id: "sql-1",
    type: "sql-query",
    version: 1,
    data: {
      id: "sql-1",
      type: "sql-query",
      version: 1,
      prompt: "List expensive products.",
      dataset: "shop",
    },
    progress: {
      activity_id: "sql-1",
      attempts: 0,
      passed: false,
      mastered: false,
      best_score: null,
      awaiting_review: null,
    },
    draft: "SELECT name FROM products WHERE price > 10",
    earlier_version: false,
  };

  it("runs the query against the dataset and submits the result set", async () => {
    const queries: string[] = [];
    const { client } = fakeClient(sumEngine, (source) => {
      queries.push(source);
      return { columns: ["name"], rows: [["Book"]], truncated: false };
    });
    const { container, submits } = setup(SQL_ACTIVITY, { runtime: () => client });
    expect(screen.getByText(/Row order doesn't matter/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Run query" }));
    const table = await screen.findByRole("region", { name: "Query result" });
    expect(within(table).getByRole("columnheader", { name: "name" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "Book" })).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Submit for checking" }));
    await waitFor(() =>
      expect(submits[0]?.response).toEqual({
        kind: "query_result",
        columns: ["name"],
        rows: [["Book"]],
      }),
    );
  });

  it("does not submit errors or oversized results", async () => {
    let answer: QueryResult = {
      columns: [],
      rows: [],
      truncated: false,
      error: "no such table: nope",
    };
    const { client } = fakeClient(sumEngine, () => answer);
    const { submits } = setup(SQL_ACTIVITY, { runtime: () => client });
    await userEvent.click(screen.getByRole("button", { name: "Submit for checking" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Fix the error");
    expect(screen.getByRole("note", { name: "SQL error" })).toHaveTextContent("no such table");
    answer = { columns: ["x"], rows: [[1]], truncated: true };
    await userEvent.click(screen.getByRole("button", { name: "Submit for checking" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("more than 10000 rows"),
    );
    expect(submits).toHaveLength(0);
  });
});
