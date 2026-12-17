import { QueryClient } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { App } from "../../App";
import { withoutRepeatedTitle } from "./LessonScreen";
import { APP_INFO, course, mockCommands } from "../../test/ipc";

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
      learning_objectives: ["Name values"],
      prerequisites: [],
      activity_count: 3,
      lesson_file: "modules/m1/lesson.md",
    },
    {
      id: "m2",
      title: "Loops",
      description: "Repeat work",
      order: 2,
      estimated_minutes: 30,
      difficulty: "beginner",
      learning_objectives: [],
      prerequisites: ["m1"],
      activity_count: 1,
      lesson_file: "modules/m2/lesson.md",
    },
  ],
};

function lesson(moduleId: string) {
  return {
    content_id: "python-basics",
    module_id: moduleId,
    title: moduleId === "m1" ? "Values" : "Loops",
    markdown:
      moduleId === "m1"
        ? "## Concept\n\nA value.\n\n## Practice\n\nTry it.\n\n## Concept\n\nAgain."
        : "## Repeat\n\nFor loops. Revisit [values](modules/m1/lesson.md).",
    lesson_file: `modules/${moduleId}/lesson.md`,
    datasets: [],
  };
}

const STAGE = {
  description: "",
  estimated_minutes: 20,
  unlocked: true,
  waiting_for: [],
  placed_out: false,
  complete: false,
  mastered: false,
  checkpoint: null,
};

const PATH = {
  modules: [
    {
      ...STAGE,
      module_id: "m1",
      title: "Values",
      levels: [
        {
          number: 1,
          activity_id: "mc-1",
          title: null,
          kind: "multiple-choice",
          state: "current",
          has_story: false,
          has_learn: true,
        },
      ],
    },
    { ...STAGE, module_id: "m2", title: "Loops", levels: [] },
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

function setup(overrides: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  mockCommands({
    list_courses: () => ({ courses: [course()], active: "python-basics" }),
    get_app_info: () => APP_INFO,
    get_course_outline: () => OUTLINE,
    get_lesson: (args) => lesson(String(args.moduleId)),
    get_course_path: () => PATH,
    ...overrides,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<App client={client} />);
}

describe("Course overview and lessons", () => {
  it("shows the course contents beside the lesson, with the current step marked", async () => {
    const { container } = setup({
      get_course_progress: () => ({
        content_id: "python-basics",
        xp: 0,
        frozen_xp: 0,
        integrity_flags: [],
        completed_modules: 1,
        achievements: [],
        next: { kind: "level", module_id: "m2", title: "Loops", activity_id: "l-1", number: 1 },
        modules: [
          {
            module_id: "m1",
            title: "Values",
            unlocked: true,
            waiting_for: [],
            activities_total: 3,
            activities_passed: 3,
            activities_mastered: 0,
            required_total: 1,
            required_passed: 1,
            started: true,
            has_assessment: true,
            minimum_assessment_percent: 70,
            best_assessment_percent: 80,
            complete: true,
            mastered: false,
          },
          {
            module_id: "m2",
            title: "Loops",
            unlocked: false,
            waiting_for: ["Values"],
            activities_total: 1,
            activities_passed: 0,
            activities_mastered: 0,
            required_total: 1,
            required_passed: 0,
            started: false,
            has_assessment: true,
            minimum_assessment_percent: 70,
            best_assessment_percent: null,
            complete: false,
            mastered: false,
          },
        ],
      }),
    });
    await userEvent.click(await screen.findByRole("link", { name: "Course" }));
    await userEvent.click(await screen.findByRole("link", { name: /^Read the lesson: Values/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Values" })).toBeInTheDocument();
    const side = screen.getByRole("navigation", { name: "Course contents" });
    // The current module is open; its lesson is the current page.
    const values = within(side).getByRole("button", { name: /Values/ });
    expect(values).toHaveAttribute("aria-expanded", "true");
    expect(await within(side).findByRole("link", { name: /^Lesson, done/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(side).getByRole("link", { name: /^Levels\s*3\/3, done/ })).toHaveAttribute(
      "href",
      "/learn/m1/level",
    );
    expect(within(side).getByRole("link", { name: /^Checkpoint, done/ })).toHaveAttribute(
      "href",
      "/learn/m1/quiz",
    );
    // Another module opens on request; a locked one shows its lesson but not its levels.
    const loops = within(side).getByRole("button", { name: /Loops/ });
    expect(loops).toHaveAttribute("aria-expanded", "false");
    loops.focus();
    await userEvent.keyboard("{Enter}");
    expect(loops).toHaveAttribute("aria-expanded", "true");
    const loopsList = within(side).getAllByRole("list")[2] as HTMLElement;
    expect(within(loopsList).getAllByRole("link")).toHaveLength(1);
    expect(loopsList).toHaveTextContent("Levels, locked");
    expect((await axe(container)).violations).toEqual([]);
  });

  it("lists modules in order and opens a lesson", async () => {
    const { container } = setup();
    await userEvent.click(await screen.findByRole("link", { name: "Course" }));
    const items = await screen.findAllByRole("listitem");
    const modules = items.filter((li) => li.classList.contains("stage"));
    expect(modules.map((li) => within(li).getByRole("heading").textContent)).toEqual([
      "Module 1: Values",
      "Module 2: Loops",
    ]);
    expect(modules[0]).toHaveTextContent("Module 1");
    expect(modules[1]).toHaveTextContent("Builds on: Values");
    expect((await axe(container)).violations).toEqual([]);

    await userEvent.click(screen.getByRole("link", { name: /^Read the lesson: Values/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Values" })).toBeInTheDocument();
    const toc = screen.getByRole("navigation", { name: "On this page" });
    const tocLinks = within(toc).getAllByRole("link");
    expect(tocLinks.map((a) => a.getAttribute("href"))).toEqual([
      "#concept",
      "#practice",
      "#concept-1",
    ]);
    expect(container.querySelector("h2#practice")).not.toBeNull();
    expect((await axe(container)).violations).toEqual([]);

    await userEvent.click(screen.getByRole("link", { name: "Next: Loops" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Loops" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Previous: Values" })).toBeInTheDocument();
    // No separate submit box: work is sent after passed levels (ADR-0027).
    expect(screen.queryByRole("region", { name: "Submit to GitHub" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Next:/ })).toBeNull();

    await userEvent.click(screen.getByRole("link", { name: "values" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Values" })).toBeInTheDocument();
  });

  it("explains content that no longer validates and offers a way back", async () => {
    setup({
      get_lesson: () => {
        throw {
          code: "content_invalid",
          message: "the installed course files no longer pass validation",
        };
      },
    });
    await userEvent.click(await screen.findByRole("link", { name: "Course" }));
    await userEvent.click(await screen.findByRole("link", { name: /^Read the lesson: Loops/ }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("no longer pass validation");
    await userEvent.click(within(alert).getByRole("link", { name: "Back to the course" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Python Basics" }),
    ).toBeInTheDocument();
  });

  it("shows a retry when the outline fails", async () => {
    let fail = true;
    setup({
      get_course_outline: () => {
        if (fail) throw { code: "internal", message: "disk error" };
        return OUTLINE;
      },
    });
    await userEvent.click(await screen.findByRole("link", { name: "Course" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("disk error");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Python Basics" }),
    ).toBeInTheDocument();
  });
});

describe("lesson title", () => {
  it("leaves out a first heading that repeats the title, and nothing else", () => {
    expect(withoutRepeatedTitle("# Values\n\nText", "Values")).toBe("\nText");
    expect(withoutRepeatedTitle("  # values #\r\nText", "Values")).toBe("Text");
    expect(withoutRepeatedTitle("# Welcome\n\nText", "Values")).toBe("# Welcome\n\nText");
    expect(withoutRepeatedTitle("## Values\nText", "Values")).toBe("## Values\nText");
    expect(withoutRepeatedTitle("Text\n# Values", "Values")).toBe("Text\n# Values");
  });
});

it("explores the map and studies one section at a time", async () => {
  setup();
  await userEvent.click(await screen.findByRole("link", { name: "Course" }));
  const map = await screen.findByRole("region", { name: "Interactive course map" });
  await userEvent.click(within(map).getByRole("button", { name: "Inspect Loops" }));
  expect(within(map).getByText("Loops")).toBeInTheDocument();
  await userEvent.click(within(map).getByRole("button", { name: "Inspect Values" }));
  await userEvent.click(within(map).getByRole("link", { name: /Read lesson/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Study one section at a time" }));
  expect(screen.queryByText("Try it.")).toBeNull();
  expect(screen.queryByRole("link", { name: "Start practice" })).toBeNull();
  const main = screen.getByRole("main");
  main.scrollTop = 480;
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(main.scrollTop).toBe(0);
  expect(screen.getByText("Try it.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByRole("link", { name: "Start practice" })).toHaveAttribute(
    "href",
    "/learn/m1/level",
  );
  await userEvent.click(screen.getByRole("button", { name: "Full lesson" }));
  expect(screen.getByText("Again.")).toBeInTheDocument();
});
