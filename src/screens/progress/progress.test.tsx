import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { CourseProgress } from "../../ipc/bindings/CourseProgress";
import type { ModuleProgress } from "../../ipc/bindings/ModuleProgress";
import { course, mockCommands } from "../../test/ipc";
import { CourseScreen } from "../course/CourseScreen";
import { AccommodationSetting } from "../shell/AccommodationSetting";
import { HomeScreen } from "../shell/HomeScreen";
import { AchievementsScreen } from "./AchievementsScreen";

function module(id: string, title: string, extra: Partial<ModuleProgress> = {}): ModuleProgress {
  return {
    module_id: id,
    title,
    unlocked: true,
    waiting_for: [],
    activities_total: 3,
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
    ...extra,
  };
}

const BADGES = [
  {
    id: "first_steps" as const,
    title: "First steps",
    how_to_earn: "Pass your first activity.",
    earned_at: "2026-12-13T10:00:00Z",
  },
  {
    id: "module_complete" as const,
    title: "Module complete",
    how_to_earn: "Complete a module.",
    earned_at: "2026-12-14T09:00:00Z",
  },
  {
    id: "course_complete" as const,
    title: "Course complete",
    how_to_earn: "Complete every module.",
    earned_at: null,
  },
];

function progress(extra: Partial<CourseProgress> = {}): CourseProgress {
  return {
    content_id: "python-basics",
    xp: 120,
    frozen_xp: 0,
    integrity_flags: [],
    completed_modules: 1,
    modules: [
      module("m1", "Values", {
        complete: true,
        mastered: true,
        started: true,
        required_passed: 1,
        best_assessment_percent: 95,
      }),
      module("m2", "Loops", { started: true, required_passed: 0 }),
      module("m3", "Functions", { unlocked: false, waiting_for: ["Loops"] }),
    ],
    achievements: BADGES,
    next: { kind: "practice", module_id: "m2", title: "Loops", remaining: 1 },
    ...extra,
  };
}

const OUTLINE = {
  content_id: "python-basics",
  title: "Python Basics",
  description: "Learn Python from zero.",
  modules: ["m1", "m2", "m3"].map((id, i) => ({
    id,
    title: ["Values", "Loops", "Functions"][i] ?? id,
    description: "",
    order: i + 1,
    estimated_minutes: 20,
    difficulty: "beginner",
    learning_objectives: [],
    prerequisites: i === 2 ? ["m2"] : [],
    activity_count: 3,
    lesson_file: `modules/${id}/lesson.md`,
  })),
};

function wrap(children: ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Home", () => {
  it("suggests the next step and summarizes progress", async () => {
    mockCommands({
      get_course_progress: () => progress(),
      get_course_outline: () => OUTLINE,
    });
    const { container } = wrap(<HomeScreen course={course()} />);
    expect(await screen.findByText(/required activity left/)).toHaveTextContent(
      "Next: practise Loops (1 required activity left).",
    );
    expect(screen.getByRole("link", { name: "Continue practice" })).toHaveAttribute(
      "href",
      "/learn/m2/practice",
    );
    // m1: 3 activities + checkpoint, complete; m2: 0 of 4; m3: 0 of 4 → 4 of 12.
    expect(screen.getAllByRole("progressbar", { name: "Course progress" })[0]).toHaveAttribute(
      "aria-valuenow",
      "33",
    );
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(screen.getByText("120")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Module complete" })).toHaveAttribute(
      "href",
      "/achievements",
    );
    expect((await axe(container)).violations).toEqual([]);
  });

  it.each([
    [{ kind: "lesson", module_id: "m1", title: "Values" }, "Open the lesson", "/learn/m1"],
    [
      { kind: "assessment", module_id: "m2", title: "Loops" },
      "Go to the checkpoint",
      "/learn/m2/quiz",
    ],
  ] as const)("links the %o step", async (next, label, href) => {
    mockCommands({
      get_course_progress: () => progress({ next }),
      get_course_outline: () => OUTLINE,
    });
    wrap(<HomeScreen course={course()} />);
    expect(await screen.findByRole("link", { name: label })).toHaveAttribute("href", href);
  });

  it("celebrates a finished course and explains failures", async () => {
    mockCommands({
      get_course_progress: () => progress({ next: { kind: "done" } }),
      get_course_outline: () => OUTLINE,
    });
    const { unmount } = wrap(<HomeScreen course={course()} />);
    expect(await screen.findByText(/completed every module/)).toBeInTheDocument();
    unmount();
    mockCommands({
      get_course_progress: () => {
        throw { code: "storage_unavailable", message: "The progress database could not be opened" };
      },
      get_course_outline: () => OUTLINE,
    });
    wrap(<HomeScreen course={course()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be opened");
  });
});

describe("Home integrity record", () => {
  it("shows a permanent banner and frozen XP struck through", async () => {
    mockCommands({
      get_course_outline: () => OUTLINE,
      get_course_progress: () =>
        progress({
          xp: 80,
          frozen_xp: 40,
          integrity_flags: [
            {
              flag_uid: "hist-1",
              kind: "history_rewritten",
              detected_at: "2026-12-10T10:00:00Z",
              window_start: "2026-12-03T10:00:00Z",
              window_end: "2026-12-10T10:00:00Z",
              details: {},
              imported_from_fork: false,
              voided_assessments: 1,
              frozen_xp: 40,
            },
          ],
        }),
    });
    const { container } = wrap(<HomeScreen course={course()} />);
    const banner = await screen.findByRole("region", { name: "A note about your work" });
    expect(banner).toHaveTextContent("were changed or removed");
    expect(container.querySelector("s")).toHaveTextContent("40 XP");
    expect(screen.getByRole("link", { name: "Submissions" })).toHaveAttribute(
      "href",
      "/submissions",
    );
  });

  it("shows no banner for a clean course", async () => {
    mockCommands({ get_course_progress: () => progress(), get_course_outline: () => OUTLINE });
    wrap(<HomeScreen course={course()} />);
    await screen.findByText("Your progress");
    expect(screen.queryByRole("region", { name: "A note about your work" })).toBeNull();
  });
});

describe("Achievements", () => {
  it("lists earned and upcoming badges with how to earn them", async () => {
    mockCommands({ get_course_progress: () => progress() });
    const { container } = wrap(<AchievementsScreen contentId="python-basics" />);
    const earned = await screen.findByRole("region", { name: "Earned" });
    expect(within(earned).getAllByRole("listitem")).toHaveLength(2);
    expect(within(earned).getByText(/Pass your first activity\. Earned/)).toBeInTheDocument();
    const upcoming = screen.getByRole("region", { name: "Still to earn" });
    expect(upcoming).toHaveTextContent("Course completeComplete every module.");
    expect(screen.getByText(/never taken away/)).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });
});

describe("Home course grid", () => {
  it("shows every course as a card and switches or adds courses", async () => {
    mockCommands({
      get_course_progress: () => progress(),
      get_course_outline: () => OUTLINE,
      github_status: () => ({
        configured: true,
        persistent: true,
        account: { login: "asha", id: 7 },
      }),
    });
    const onSelect = vi.fn();
    const onAdd = vi.fn();
    const { container } = wrap(
      <HomeScreen
        course={course()}
        courses={{
          courses: [course(), course("sql-basics", "SQL Basics")],
          active: "python-basics",
        }}
        onSelectCourse={onSelect}
        onAddCourse={onAdd}
      />,
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "Welcome back, asha" }),
    ).toBeInTheDocument();
    const grid = screen.getByRole("region", { name: "My courses" });
    expect(within(grid).getByRole("button", { name: "Python Basics" })).toBeInTheDocument();
    expect(await within(grid).findAllByText(/3 modules/)).toHaveLength(2);
    expect(within(grid).getByText("Current course")).toBeInTheDocument();
    await userEvent.click(within(grid).getByRole("button", { name: "SQL Basics" }));
    expect(onSelect).toHaveBeenCalledWith("sql-basics");
    await userEvent.click(within(grid).getByRole("button", { name: /Add a course/ }));
    expect(onAdd).toHaveBeenCalled();
    expect((await axe(container)).violations).toEqual([]);
  });
});

describe("Course overview", () => {
  it("leads a project course with the project, and calls modules milestones (ADR-0022)", async () => {
    mockCommands({
      get_course_outline: () => OUTLINE,
      get_course_progress: () => progress(),
      get_project: () => ({
        id: "blog",
        title: "My blog in Flask",
        summary: "A small blog you build from an empty folder.",
        result: null,
        is_course: true,
        language: "python",
        entry: "app.py",
        files: [],
        steps_passed: 1,
        steps: [
          {
            step: 1,
            module_id: "m1",
            module_title: "Values",
            activity_id: "s1",
            title: "Hello page",
            prompt: "",
            unlocked: true,
            passed: true,
          },
          {
            step: 2,
            module_id: "m2",
            module_title: "Loops",
            activity_id: "s2",
            title: "List posts",
            prompt: "",
            unlocked: true,
            passed: false,
          },
        ],
      }),
    });
    wrap(<CourseScreen course={course()} />);
    const card = (await screen.findByText("You are building")).closest("section") as HTMLElement;
    expect(within(card).getByRole("heading", { name: "My blog in Flask" })).toBeInTheDocument();
    expect(card).toHaveTextContent("1 of 2 steps done");
    expect(within(card).getByRole("link", { name: "Continue with step 2" })).toHaveAttribute(
      "href",
      "/learn/m2/practice?activity=s2",
    );
    expect(screen.getByRole("heading", { name: "Milestones" })).toBeInTheDocument();
    expect(screen.getAllByText(/^Milestone \d$/).length).toBeGreaterThan(0);
  });

  it("states the course goal and links to My skills (ADR-0020)", async () => {
    mockCommands({
      get_course_outline: () => OUTLINE,
      get_course_progress: () => progress(),
      get_course_outcome: () => ({
        content_id: "python-basics",
        title: "Python Basics",
        outcome: "Write and explain your own Grade Book program.",
        skills: [
          { id: "a", title: "I can a", state: "can_do", modules: [] },
          { id: "b", title: "I can b", state: "not_started", modules: [] },
        ],
        skills_can_do: 1,
        checkpoints: [],
        modules_complete: 1,
        modules_total: 3,
        project: null,
        course_complete: false,
      }),
    });
    wrap(<CourseScreen course={course()} />);
    const goal = (await screen.findByText("By the end, you will be able to")).closest(
      "section",
    ) as HTMLElement;
    expect(goal).toHaveTextContent("Write and explain your own Grade Book program.");
    expect(goal).toHaveTextContent("1 of 2 skills you can do so far.");
    expect(within(goal).getByRole("link", { name: "See my skills" })).toHaveAttribute(
      "href",
      "/skills",
    );
  });

  it("shows each module's state in words, its steps, and what a locked module waits for", async () => {
    mockCommands({ get_course_outline: () => OUTLINE, get_course_progress: () => progress() });
    const { container } = wrap(<CourseScreen course={course()} />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Python Basics" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Learn Python from zero.")).toBeInTheDocument();
    const cards = (await screen.findAllByRole("listitem")).filter((li) =>
      li.classList.contains("module-card"),
    );
    const card = (title: string) =>
      cards.find((c) => within(c).queryByRole("heading", { name: title })) as HTMLElement;
    await waitFor(() => expect(within(card("Values")).getByText("Mastered")).toBeInTheDocument());
    expect(card("Values")).toHaveTextContent("Best 95% · pass mark 70%");
    expect(within(card("Loops")).getByText("In progress")).toBeInTheDocument();
    expect(card("Loops")).toHaveTextContent("0 of 1 required activity passed");
    expect(within(card("Loops")).getByRole("link", { name: /^Checkpoint: Loops/ })).toHaveAttribute(
      "href",
      "/learn/m2/quiz",
    );
    expect(within(card("Loops")).getByRole("link", { name: /^Practice: Loops/ })).toHaveAttribute(
      "href",
      "/learn/m2/practice",
    );
    const locked = card("Functions");
    expect(within(locked).getByText("Locked")).toBeInTheDocument();
    expect(locked).toHaveTextContent("Unlocks when you complete: Loops.");
    expect(locked).toHaveTextContent("Builds on: Loops");
    expect(
      within(locked).getByRole("link", { name: /^Preview lesson: Functions/ }),
    ).toHaveAttribute("href", "/learn/m3");
    expect(within(locked).queryByRole("link", { name: /Practice/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Resume" })).toHaveAttribute(
      "href",
      "/learn/m2/practice",
    );
    expect((await axe(container)).violations).toEqual([]);
  });
});

describe("Accommodation setting", () => {
  it("shows the current choice and saves a new one", async () => {
    const save = vi.fn(() => Promise.resolve());
    const { container } = wrap(
      <AccommodationSetting load={() => Promise.resolve("150")} save={save} />,
    );
    // The choices appear (disabled) before the saved value has loaded.
    await waitFor(() => expect(screen.getByRole("radio", { name: "1.5 × time" })).toBeChecked());
    await userEvent.click(screen.getByRole("radio", { name: "No time limit" }));
    expect(save).toHaveBeenCalledWith("none");
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "No time limit" })).toBeChecked();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("reports a failed save", async () => {
    wrap(
      <AccommodationSetting
        load={() => Promise.resolve("100")}
        save={() => Promise.reject(new Error("x"))}
      />,
    );
    await waitFor(() => expect(screen.getByRole("radio", { name: "Standard time" })).toBeChecked());
    await userEvent.click(screen.getByRole("radio", { name: "2 × time" }));
    expect(await screen.findByText(/could not be saved/)).toBeInTheDocument();
  });
});
