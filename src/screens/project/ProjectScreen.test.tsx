import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import type { ProjectView } from "../../ipc/bindings/ProjectView";
import { mockCommands } from "../../test/ipc";
import { course } from "../../test/ipc";
import { ProjectScreen, ProjectsScreen } from "./ProjectScreen";

function project(extra: Partial<ProjectView> = {}): ProjectView {
  return {
    id: "grade-book",
    title: "Grade Book",
    summary: "A program that reads marks and reports the total.",
    result: "It prints `Total: 170`.",
    language: "python",
    entry: "main.py",
    is_course: false,
    files: [
      { path: "main.py", content: "mark = input()\nprint(mark)", edited: true },
      { path: "marks.txt", content: "90", edited: false },
    ],
    steps_passed: 1,
    steps: [
      {
        step: 1,
        module_id: "m1",
        module_title: "Basics",
        activity_id: "gb-1",
        title: "Ask for a mark",
        prompt: "Ask for one mark.",
        unlocked: true,
        passed: true,
      },
      {
        step: 2,
        module_id: "m2",
        module_title: "Loops",
        activity_id: "gb-2",
        title: "Add two marks",
        prompt: "Print the total.",
        unlocked: true,
        passed: false,
      },
      {
        step: 3,
        module_id: "m3",
        module_title: "Functions",
        activity_id: "gb-3",
        title: "Report the grade",
        prompt: "Print the grade.",
        unlocked: false,
        passed: false,
      },
    ],
    ...extra,
  };
}

const PY = course("python-basics", "Python Basics");
const WEB = course("flask-blog", "Flask Blog");

function wrap(ui: React.ReactNode, at = "/project") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <main>
          <Routes>
            <Route path="/project" element={ui} />
            <Route path="/project/:contentId" element={ui} />
          </Routes>
        </main>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const DONE = () =>
  project({
    steps_passed: 3,
    steps: project().steps.map((s) => ({ ...s, passed: true, unlocked: true })),
  });

describe("Projects showcase (ADR-0022)", () => {
  it("shows every finished project as a card, across courses, and the rest in progress", async () => {
    mockCommands({
      get_project: (args) =>
        args.contentId === "python-basics"
          ? DONE()
          : project({ id: "blog", title: "My blog", steps_passed: 1 }),
    });
    const { container } = wrap(<ProjectsScreen courses={[PY, WEB]} />);
    const finished = await screen.findByRole("region", { name: "Finished" });
    const card = within(finished).getByRole("listitem");
    expect(card).toHaveTextContent("Grade Book");
    expect(card).toHaveTextContent("Python Basics");
    expect(card).toHaveTextContent("2 files · Python");
    expect(
      within(card).getByRole("link", { name: "Grade Book, from Python Basics" }),
    ).toHaveAttribute("href", "/project/python-basics");
    const going = screen.getByRole("region", { name: "In progress" });
    expect(going).toHaveTextContent("My blog");
    expect(going).toHaveTextContent("1 of 3 steps done");
    expect((await axe(container)).violations).toEqual([]);
  });

  it("says where finished projects will appear, and when a course has none", async () => {
    mockCommands({ get_project: () => project() });
    const { unmount } = wrap(<ProjectsScreen courses={[PY]} />);
    expect(await screen.findByText(/Finish a project and it appears here/)).toBeInTheDocument();
    unmount();
    mockCommands({ get_project: () => null });
    wrap(<ProjectsScreen courses={[PY]} />);
    expect(
      await screen.findByRole("heading", { name: "Your courses have no projects yet" }),
    ).toBeInTheDocument();
  });
});

describe("One project", () => {
  it("opens with what the project is, then shows each file and the steps", async () => {
    mockCommands({ get_project: () => project() });
    const { container } = wrap(
      <ProjectScreen courses={[PY]} activeId="python-basics" />,
      "/project/python-basics",
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "Grade Book" }),
    ).toBeInTheDocument();
    // The explanation comes first.
    expect(screen.getByRole("button", { name: "About this project" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByText(/reads marks and reports the total/)).toBeInTheDocument();
    expect(screen.getByText(/is the one that runs/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^main\.py/ }));
    expect(screen.getByLabelText("Contents of main.py")).toHaveTextContent("mark = input()");
    expect(screen.getByText("Your code, as you last saved it.")).toBeInTheDocument();
    // A file the learner hasn't changed says it is the course's starter code.
    await userEvent.click(screen.getByRole("button", { name: /^marks\.txt/ }));
    expect(screen.getByRole("button", { name: /^marks\.txt/ })).toHaveTextContent("starter");
    expect(screen.getByText(/Starter code from the course/)).toHaveTextContent("step 2");
    expect(screen.getByRole("link", { name: /Continue with step 2/ })).toHaveAttribute(
      "href",
      "/learn/m2/level?activity=gb-2",
    );
    const steps = screen.getByRole("heading", { name: "Steps" }).nextElementSibling as HTMLElement;
    expect(steps).toHaveTextContent("1. Ask for a mark");
    expect(within(steps).getAllByText("Done")).toHaveLength(1);
    expect(within(steps).getByText("Locked")).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("says plainly when the project hasn't been started", async () => {
    mockCommands({
      get_project: () =>
        project({
          steps_passed: 0,
          steps: project().steps.map((s) => ({ ...s, passed: false })),
          files: [{ path: "main.py", content: "# starter", edited: false }],
        }),
    });
    wrap(<ProjectScreen courses={[PY]} activeId="python-basics" />, "/project/python-basics");
    expect(await screen.findByRole("note")).toHaveTextContent(
      "You haven't started this project yet. Its first step is in Basics: “Ask for a mark”.",
    );
    expect(screen.getByRole("link", { name: /Start step 1/ })).toBeInTheDocument();
  });

  it("offers no step link for a course that isn't open", async () => {
    mockCommands({ get_project: () => project() });
    wrap(<ProjectScreen courses={[PY, WEB]} activeId="flask-blog" />, "/project/python-basics");
    await screen.findByRole("heading", { level: 1, name: "Grade Book" });
    expect(screen.queryByRole("link", { name: /Continue with step/ })).toBeNull();
  });
});
