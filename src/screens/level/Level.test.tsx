import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { App } from "../../App";
import { LevelScreen } from "./LevelScreen";
import type { ActivityView } from "../../ipc/bindings/ActivityView";
import { APP_INFO, course, mockCommands } from "../../test/ipc";
import type { Handler } from "../../test/ipc";
import { NO_MILESTONES } from "../../test/results";

const OUTLINE = {
  content_id: "python-basics",
  title: "Python Basics",
  description: "Start here",
  modules: [
    {
      id: "m1",
      title: "Values",
      description: "Numbers and text",
      order: 1,
      estimated_minutes: 20,
      difficulty: "beginner",
      learning_objectives: [],
      prerequisites: [],
      activity_count: 3,
      lesson_file: "modules/m1/lesson.md",
    },
  ],
};

function progress(id: string, passed = false) {
  return {
    activity_id: id,
    attempts: passed ? 1 : 0,
    passed,
    mastered: false,
    best_score: null,
    awaiting_review: null,
  };
}

const ACTIVITIES: ActivityView[] = [
  {
    id: "mc-1",
    type: "multiple-choice",
    version: 1,
    data: {
      id: "mc-1",
      title: "Names",
      prompt: "Pick one.",
      options: [
        { id: "a", text: "A" },
        { id: "b", text: "B" },
      ],
    },
    progress: progress("mc-1", true),
    draft: null,
    earlier_version: false,
  },
  {
    id: "mc-2",
    type: "multiple-choice",
    version: 1,
    data: {
      id: "mc-2",
      title: "Types",
      prompt: "Pick a type.",
      options: [
        { id: "x", text: "int" },
        { id: "y", text: "if" },
      ],
    },
    progress: progress("mc-2"),
    draft: null,
    earlier_version: false,
  },
  {
    id: "code-1",
    type: "code-editor",
    version: 1,
    data: { id: "code-1", prompt: "Write code." },
    progress: progress("code-1"),
    draft: null,
    earlier_version: false,
  },
];

const STORY = {
  title: "Your first day",
  scenario: "You join a team that keeps marks.",
  context: "Every program names its values.",
  task: "Pick the right type.",
};

function level(number: number, id: string, title: string, state: string) {
  return {
    number,
    activity_id: id,
    title,
    kind: "multiple-choice",
    state,
    has_story: id === "mc-2",
    has_learn: id === "mc-2",
  };
}

function path(states: [string, string, string], checkpoint = "locked") {
  return {
    modules: [
      {
        module_id: "m1",
        title: "Values",
        description: "Numbers and text",
        estimated_minutes: 20,
        unlocked: true,
        waiting_for: [],
        placed_out: false,
        complete: false,
        mastered: false,
        levels: [
          level(1, "mc-1", "Names", states[0]),
          level(2, "mc-2", "Types", states[1]),
          level(3, "code-1", "Code", states[2]),
        ],
        checkpoint: { state: checkpoint, best_percent: null, minimum_percent: 70 },
      },
    ],
    current: { kind: "done" },
    placement: {
      available: false,
      offered: false,
      taken: false,
      question_count: 0,
      placed_module_title: null,
    },
  };
}

function setup(overrides: Record<string, Handler> = {}) {
  let passedTypes = false;
  const calls = mockCommands({
    list_courses: () => ({ courses: [course()], active: "python-basics" }),
    get_app_info: () => APP_INFO,
    github_status: () => ({
      configured: true,
      persistent: true,
      account: { login: "asha", id: 7 },
    }),
    submission_status: () => ({ fork: null, last: null, pending: null, flags: [] }),
    submit_work: () => ({
      status: "submitted",
      record: {
        snapshot_id: "s1",
        commit_sha: "abcdef1",
        tree_sha: "t",
        remote_url: "",
        branch: "main",
        log_head_seq: 1,
        log_head_hash: "h",
        submitted_at: "2026-12-14T10:00:00Z",
        confirmed_at: "2026-12-14T10:00:01Z",
      },
      commit_url: "",
      notice: null,
      new_flags: [],
    }),
    get_course_outline: () => OUTLINE,
    get_course_path: () =>
      path(passedTypes ? ["done", "done", "current"] : ["done", "current", "locked"]),
    get_level_card: (args) => ({
      module_id: "m1",
      activity_id: String(args.activityId),
      number: 2,
      count: 3,
      story: args.activityId === "mc-2" ? STORY : null,
      learn_markdown: args.activityId === "mc-2" ? "A **type** says what kind a value is." : null,
      learn_file: args.activityId === "mc-2" ? "modules/m1/learn/types.md" : null,
    }),
    get_lesson: () => ({
      content_id: "python-basics",
      module_id: "m1",
      title: "Values",
      markdown: "## Concept\n\nText.",
      lesson_file: "modules/m1/lesson.md",
      datasets: [],
    }),
    get_module_activities: () => ({
      content_id: "python-basics",
      module_id: "m1",
      module_title: "Values",
      activities: ACTIVITIES,
    }),
    submit_attempt: (args) => {
      passedTypes = true;
      return {
        outcome: {
          attempt_id: 2,
          status: "scored",
          score: { score: 1, max: 1 },
          passed: true,
          feedback: [{ item: "x", correct: true }],
          xp_awarded: [{ reason: "first_pass", amount: 25 }],
          activity_mastered: false,
        },
        explanations: [],
        milestones: NO_MILESTONES,
        progress: { ...progress(String(args.activityId), true) },
      };
    },
    ...overrides,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { calls, ...render(<App client={client} />) };
}

describe("Levels (ADR-0025)", () => {
  it("takes a new learner from Home through the lesson before opening the first task", async () => {
    const { calls } = setup({
      get_course_progress: () => ({
        content_id: "python-basics",
        completed_modules: 0,
        achievements: [],
        integrity_flags: [],
        xp: 0,
        frozen_xp: 0,
        modules: [
          {
            module_id: "m1",
            title: "Values",
            started: false,
            unlocked: true,
            activities_total: 3,
            activities_passed: 0,
            has_assessment: true,
          },
        ],
        next: { kind: "level", module_id: "m1", title: "Values", activity_id: "mc-1", number: 1 },
      }),
      get_course_path: () => path(["current", "locked", "locked"]),
      get_module_activities: () => ({
        content_id: "python-basics",
        module_id: "m1",
        module_title: "Values",
        activities: ACTIVITIES.map((a) => ({ ...a, progress: progress(a.id) })),
      }),
    });
    await userEvent.click(await screen.findByRole("link", { name: "Start lesson" }));
    expect(await screen.findByRole("heading", { name: "Concept" })).toBeInTheDocument();
    expect(calls).not.toContain("get_level_card");
    await userEvent.click(screen.getByRole("link", { name: "Start practice" }));
    expect(await screen.findByRole("heading", { name: "Level 1: Names" })).toBeInTheDocument();
  });

  it("opens the current level from the path: story, Learn card, task, then Next level", async () => {
    const { calls, container } = setup();
    await userEvent.click(await screen.findByRole("link", { name: "Course" }));
    await userEvent.click(
      await screen.findByRole("link", { name: "Level 2: Types, your next level" }),
    );

    // The story comes first; the task waits for Start.
    const story = await screen.findByRole("region", { name: "Your first day" });
    expect(story).toHaveTextContent("You join a team that keeps marks.");
    expect(story).toHaveTextContent("Why this matters");
    expect(story).toHaveTextContent("Pick the right type.");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Level 2: Types");
    expect(screen.queryByRole("radio", { name: "int" })).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
    await userEvent.click(within(story).getByRole("button", { name: "Start" }));

    expect(screen.getByRole("region", { name: "Learn" })).toHaveTextContent(
      "A type says what kind a value is.",
    );
    expect(screen.getByRole("region", { name: "Your task" })).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Types" })).toBeInTheDocument();
    expect(screen.getByText("Multiple choice")).toBeInTheDocument();
    const track = screen.getByRole("list", { name: "Levels of Values" });
    expect(
      within(track).getByRole("link", { name: "Level 2: Types, your next level" }),
    ).toHaveAttribute("aria-current", "step");
    expect(within(track).getByRole("img", { name: "Level 3: Code, locked" })).toBeInTheDocument();
    // The story can be read again.
    expect(screen.getByRole("button", { name: "Story" })).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);

    // No way on before the task is passed.
    expect(screen.queryByRole("button", { name: "Next level" })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "int" }));
    await userEvent.click(screen.getByRole("button", { name: "Check answer" }));
    expect(await screen.findByText("+25 XP")).toBeInTheDocument();
    // A passed level is sent to the trainer by itself (ADR-0027), once.
    await waitFor(() => expect(calls.filter((c) => c === "submit_work")).toHaveLength(1));
    expect(screen.queryByText(/Sent to your trainer at/)).toBeNull();
    // The list is not fetched again (no reshuffle); the path is.
    expect(calls.filter((c) => c === "get_module_activities")).toHaveLength(1);
    await waitFor(() =>
      expect(
        within(track).getByRole("link", { name: "Level 3: Code, your next level" }),
      ).toBeInTheDocument(),
    );

    await userEvent.click(screen.getByRole("button", { name: "Next level" }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Level 3: Code");
    expect(screen.getByRole("note", { name: "Activity not available" })).toHaveTextContent(
      "activity:code-editor@1",
    );

    // Done levels can be replayed.
    await userEvent.click(screen.getByRole("link", { name: "Level 1: Names, done" }));
    expect(await screen.findByRole("heading", { name: "Names" })).toBeInTheDocument();
  });

  it("explains a locked level and points to the open one", async () => {
    setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/learn/m1/level?activity=code-1"]}>
          <Routes>
            <Route
              path="/learn/:moduleId/level"
              element={<LevelScreen contentId="python-basics" />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole("heading", { name: "Level 3 isn't open yet" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Levels open one at a time/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to level 2" })).toHaveAttribute(
      "href",
      "/learn/m1/level?activity=mc-2",
    );
    expect(screen.queryByRole("radio")).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("shows a retry when the level cannot be loaded", async () => {
    setup({
      get_module_activities: () => {
        throw {
          code: "content_invalid",
          message: "the installed course files no longer pass validation",
        };
      },
    });
    await userEvent.click(await screen.findByRole("link", { name: "Course" }));
    await userEvent.click(
      await screen.findByRole("link", { name: "Level 2: Types, your next level" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer pass validation");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
