import { QueryClient } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { App } from "../../App";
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

function setup(overrides: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  mockCommands({
    list_courses: () => ({ courses: [course()], active: "python-basics" }),
    get_app_info: () => APP_INFO,
    get_course_outline: () => OUTLINE,
    get_lesson: (args) => lesson(String(args.moduleId)),
    ...overrides,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<App client={client} />);
}

describe("Course overview and lessons", () => {
  it("lists modules in order and opens a lesson", async () => {
    const { container } = setup();
    await userEvent.click(await screen.findByRole("link", { name: "Course" }));
    const items = await screen.findAllByRole("listitem");
    const modules = items.filter((li) => li.classList.contains("module-card"));
    expect(modules.map((li) => within(li).getByRole("heading").textContent)).toEqual([
      "Values",
      "Loops",
    ]);
    expect(modules[0]).toHaveTextContent("Module 1");
    expect(modules[1]).toHaveTextContent("Builds on: Values");
    expect((await axe(container)).violations).toEqual([]);

    await userEvent.click(screen.getByRole("link", { name: /^Lesson: Values/ }));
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

    await userEvent.click(screen.getByRole("link", { name: "Next: Loops →" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Loops" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Previous: Values" })).toBeInTheDocument();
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
    await userEvent.click(await screen.findByRole("link", { name: /^Lesson: Loops/ }));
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
