import { QueryClient } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { App } from "../../App";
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

function setup(overrides: Record<string, Handler> = {}) {
  const calls = mockCommands({
    list_courses: () => ({ courses: [course()], active: "python-basics" }),
    get_app_info: () => APP_INFO,
    get_course_outline: () => OUTLINE,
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
    submit_attempt: (args) => ({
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
    }),
    ...overrides,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { calls, ...render(<App client={client} />) };
}

describe("Practice", () => {
  it("opens from the lesson at the first unpassed activity and tracks progress", async () => {
    const { calls, container } = setup();
    await userEvent.click(await screen.findByRole("link", { name: "Course" }));
    await userEvent.click(await screen.findByRole("link", { name: /^Lesson: Values/ }));
    await userEvent.click(await screen.findByRole("link", { name: "Start practice" }));

    expect(await screen.findByRole("heading", { name: "Types" })).toBeInTheDocument();
    expect(screen.getByText(/Activity 2 of 3/)).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Activities" });
    const head = nav.closest("header") as HTMLElement;
    expect(head).toHaveTextContent("1 of 3 passed");
    const meter = within(head).getByRole("progressbar", { name: "Practice passed" });
    expect(meter).toHaveAttribute("aria-valuenow", "33");
    // The kind of question is named before it.
    expect(screen.getByText("Multiple choice")).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Types, Not started" })).toHaveAttribute(
      "aria-current",
      "step",
    );
    expect((await axe(container)).violations).toEqual([]);

    await userEvent.click(screen.getByRole("radio", { name: "int" }));
    await userEvent.click(screen.getByRole("button", { name: "Check answer" }));
    expect(await screen.findByText("+25 XP")).toBeInTheDocument();
    // Offered after a checked answer, never sent without a click.
    expect(await screen.findByRole("region", { name: "Submit to GitHub" })).toHaveTextContent(
      "Done practising for now?",
    );
    expect(calls).not.toContain("submit_work");
    expect(head).toHaveTextContent("2 of 3 passed");
    expect(meter).toHaveAttribute("aria-valuenow", "67");
    expect(within(nav).getByRole("button", { name: "Types, Passed" })).toBeInTheDocument();
    // Progress comes from the result: the list is not fetched again (no reshuffle).
    expect(calls.filter((c) => c === "get_module_activities")).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Next activity" }));
    expect(screen.getByRole("note", { name: "Activity not available" })).toHaveTextContent(
      "activity:code-editor@1",
    );

    await userEvent.click(within(nav).getByRole("button", { name: "Names, Passed" }));
    expect(screen.getByRole("heading", { name: "Names" })).toBeInTheDocument();
  });

  it("shows a retry when activities cannot be loaded", async () => {
    setup({
      get_module_activities: () => {
        throw {
          code: "content_invalid",
          message: "the installed course files no longer pass validation",
        };
      },
    });
    await userEvent.click(await screen.findByRole("link", { name: "Course" }));
    await userEvent.click(await screen.findByRole("link", { name: /^Practice: Values/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer pass validation");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
