import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { Gradebook } from "../../ipc/bindings/Gradebook";
import type { StudentDetail } from "../../ipc/bindings/StudentDetail";
import type { StudentRow } from "../../ipc/bindings/StudentRow";
import {
  courseStats,
  gradebookCsv,
  hardestActivities,
  moduleStats,
  studentStatus,
} from "./analytics";
import { GradebookView } from "./GradebookPage";
import { StudentView } from "./StudentPage";
import { chooseOption } from "../../test/select";

const NOW = Date.parse("2026-12-18T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

function student(over: Partial<StudentRow> & { fork: string }): StudentRow {
  return {
    login: over.fork.split("/")[0] ?? "x",
    name: null,
    register_number: null,
    data: "full",
    content_version: "1.0.0",
    last_sent: daysAgo(1),
    xp: 100,
    activities_passed: 1,
    activities_total: 2,
    modules_complete: 1,
    modules_total: 2,
    current_module: "capacity",
    modules: [
      {
        module_id: "stock",
        passed: 1,
        total: 1,
        attempts: 3,
        checkpoint_percent: 80,
        activities: [{ activity_id: "practice", attempts: 3, passed: true, best_percent: 100 }],
      },
      {
        module_id: "capacity",
        passed: 0,
        total: 1,
        attempts: 2,
        checkpoint_percent: null,
        activities: [{ activity_id: "practice", attempts: 2, passed: false, best_percent: 0 }],
      },
    ],
    project: null,
    course_complete: false,
    skills_can_do: 1,
    skills_total: 2,
    integrity_flags: 0,
    ...over,
  };
}

const book: Gradebook = {
  repository: "College/dispatch",
  title: "Dispatch Lab",
  version: "1.0.0",
  protected: true,
  readable: true,
  incomplete: false,
  modules: [
    {
      id: "stock",
      title: "Count the parcels",
      activities: [{ id: "practice", label: "Count every parcel" }],
    },
    {
      id: "capacity",
      title: "Route a delivery",
      activities: [{ id: "practice", label: "Fit the van" }],
    },
  ],
  students: [
    student({ fork: "asha/dispatch", name: "Asha R", register_number: "711726UCS123" }),
    student({
      fork: "bala/dispatch",
      name: "Bala K",
      activities_passed: 2,
      modules_complete: 2,
      course_complete: true,
      current_module: null,
    }),
    student({ fork: "chitra/dispatch", name: "=HYPERLINK(1)", last_sent: daysAgo(10) }),
    student({ fork: "dev/dispatch", integrity_flags: 2 }),
    student({ fork: "new/dispatch", data: "missing", activities_total: 0, modules: [] }),
  ],
};

function wrap(children: ReactNode) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe("gradebook analytics", () => {
  it("gives each student one status, most urgent first", () => {
    const statuses = book.students.map((s) => studentStatus(s, book.version, NOW));
    expect(statuses).toEqual(["on-track", "finished", "inactive", "flagged", "not-started"]);
    expect(studentStatus(student({ fork: "o/d", content_version: "0.9" }), "1.0.0", NOW)).toBe(
      "old-version",
    );
  });

  it("summarises the class", () => {
    expect(courseStats(book, NOW)).toEqual({
      students: 5,
      started: 4,
      finished: 1,
      attention: 2,
      averageProgress: 63,
      averageCheckpoint: 80,
    });
    const modules = moduleStats(book);
    expect(modules.map((m) => [m.title, m.completed])).toEqual([
      ["Count the parcels", 4],
      ["Route a delivery", 0],
    ]);
    expect(hardestActivities(book)[0]?.label).toBe("Fit the van");
  });

  it("exports CSV that spreadsheets cannot run as formulas", () => {
    const csv = gradebookCsv(book, NOW);
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain("Checkpoint: Count the parcels");
    expect(lines[1]).toContain("Asha R,711726UCS123,asha,On track,50");
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});

describe("gradebook screen", () => {
  it("lists students, filters those needing attention and sorts", async () => {
    const user = userEvent.setup();
    render(wrap(<GradebookView book={book} now={NOW} />));
    expect(screen.getByRole("heading", { name: "Dispatch Lab" })).toBeInTheDocument();
    const tiles = screen.getByText("Need attention", { selector: "dt" }).closest("div");
    expect(within(tiles as HTMLElement).getByText("2")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(6);
    await chooseOption("Show", "Need attention", user);
    expect(screen.getAllByRole("row")).toHaveLength(3);
    await chooseOption("Show", "All students", user);
    await user.type(screen.getByRole("searchbox", { name: "Find a student" }), "711726");
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Asha R" })).toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox", { name: "Find a student" }));
    await user.click(screen.getByRole("button", { name: /Progress/ }));
    expect(screen.getByRole("columnheader", { name: /Progress/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
  });

  it("shows module and activity tabs with keyboard-reachable tabs", async () => {
    const user = userEvent.setup();
    render(wrap(<GradebookView book={book} now={NOW} />));
    await user.click(screen.getByRole("tab", { name: "Modules" }));
    expect(screen.getByRole("rowheader", { name: "Route a delivery" })).toBeInTheDocument();
    screen.getByRole("tab", { name: "Modules" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Hardest activities" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Fit the van")).toBeInTheDocument();
  });

  it("explains hidden data when this device has no course key", () => {
    render(wrap(<GradebookView book={{ ...book, readable: false }} now={NOW} />));
    expect(screen.getByRole("note")).toHaveTextContent(/Names, scores and code are hidden/);
  });

  it("shows an empty state for a course without students", () => {
    render(wrap(<GradebookView book={{ ...book, students: [] }} now={NOW} />));
    expect(screen.getByText("No students yet")).toBeInTheDocument();
  });
});

describe("student screen", () => {
  const detail: StudentDetail = {
    row: book.students[0] as StudentRow,
    fork_url: "https://github.com/asha/dispatch",
    checkpoints: [
      {
        module_id: "stock",
        title: "Count the parcels",
        best_percent: 80,
        needed_percent: 70,
        passed: true,
      },
    ],
    skills: [{ title: "Count", state: "can_do" }],
    attempts: [
      {
        at: daysAgo(1),
        kind: "attempt",
        module_id: "capacity",
        activity_id: "practice",
        passed: false,
        score: 0,
        max_score: 1,
      },
    ],
    placement: null,
    files: [{ path: "work/stock/practice.py", text: "print(1)\n" }],
    achievements: ["first-pass"],
    sealed_records: 4,
    name_history: [],
    recording: true,
    events_readable: true,
    events_intact: true,
    events_truncated: false,
    flags: [],
    events: [
      ["entered", "10:00:00"],
      ["away", "10:05:00"],
      ["returned", "10:06:30"],
      ["clipboard", "10:07:00"],
    ].map(([action, time], i) => ({
      seq: i + 1,
      at: `2026-12-17T${time ?? ""}Z`,
      kind: "checkpoint_focus",
      module_id: "stock",
      session_id: 7,
      action: action ?? null,
      detail: null,
    })),
  };

  it("shows progress, attempts and code", async () => {
    const user = userEvent.setup();
    const open = vi.fn(() => Promise.resolve());
    render(wrap(<StudentView detail={detail} book={book} now={NOW} open={open} />));
    expect(screen.getByRole("heading", { name: "Asha R" })).toBeInTheDocument();
    expect(screen.getByText("Fit the van")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Attempts/ }));
    expect(screen.getByText("Failed 0/1")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Code/ }));
    expect(screen.getByLabelText("work/stock/practice.py")).toHaveTextContent("print(1)");
    await user.click(screen.getByRole("button", { name: "Open their copy on GitHub" }));
    expect(open).toHaveBeenCalledWith("https://github.com/asha/dispatch");
  });

  it("says why details are hidden without the key", async () => {
    const user = userEvent.setup();
    const locked = { ...detail, row: { ...detail.row, data: "locked" as const }, files: [] };
    render(wrap(<StudentView detail={locked} book={book} now={NOW} />));
    expect(screen.getByRole("note")).toHaveTextContent(/no key for this course/);
    await user.click(screen.getByRole("tab", { name: /Code/ }));
    expect(screen.getByText("Hidden without the course key.")).toBeInTheDocument();
  });

  it("shows checkpoint interruptions per attempt and as a timeline", async () => {
    const user = userEvent.setup();
    render(wrap(<StudentView detail={detail} book={book} now={NOW} />));
    const tile = screen.getByText("Checkpoint interruptions", { selector: "dt" }).closest("div");
    expect(within(tile as HTMLElement).getByText("2")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Checkpoint log (2)" }));
    const row = screen.getByRole("row", { name: /Count the parcels/ });
    expect(within(row).getByText("1 time")).toBeInTheDocument();
    expect(within(row).getByText("1 min 30 s")).toBeInTheDocument();
    expect(screen.getByText("Left the KGPractica window")).toBeInTheDocument();
    expect(screen.getByText("Copy, cut or paste blocked")).toBeInTheDocument();
  });

  it("explains why interruptions are missing", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      wrap(<StudentView detail={{ ...detail, recording: false, events: [] }} now={NOW} />),
    );
    await user.click(screen.getByRole("tab", { name: /Checkpoint log/ }));
    expect(screen.getByRole("note")).toHaveTextContent(/not recorded for this course/);
    rerender(
      wrap(<StudentView detail={{ ...detail, events_readable: false, events: [] }} now={NOW} />),
    );
    await user.click(screen.getByRole("tab", { name: /Checkpoint log/ }));
    expect(screen.getByRole("note")).toHaveTextContent(/4 checkpoint log records/);
    rerender(wrap(<StudentView detail={{ ...detail, events_intact: false }} now={NOW} />));
    await user.click(screen.getByRole("tab", { name: /Checkpoint log/ }));
    expect(screen.getByRole("note")).toHaveTextContent(/missing or out of order/);
  });
});
