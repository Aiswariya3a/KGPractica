import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import type { ProjectView } from "../../ipc/bindings/ProjectView";
import { mockCommands } from "../../test/ipc";
import { ProjectScreen } from "./ProjectScreen";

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
      { path: "main.py", content: "mark = input()\nprint(mark)" },
      { path: "marks.txt", content: "90" },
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

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <main>
          <ProjectScreen contentId="python-basics" />
        </main>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("My project (ADR-0022)", () => {
  it("shows what to build, each step's state, the next step and the code so far", async () => {
    mockCommands({ get_project: () => project() });
    const { container } = show();
    expect(
      await screen.findByRole("heading", { level: 1, name: "My project: Grade Book" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1 of 3 steps done")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue with step 2" })).toHaveAttribute(
      "href",
      "/learn/m2/practice?activity=gb-2",
    );
    const items = screen
      .getAllByRole("listitem")
      .filter((li) => li.classList.contains("project-step-item"));
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Step 1: Ask for a mark.*Learn it in Basics\..*Done/),
      expect.stringMatching(/Step 2: Add two marks.*Up next/),
      expect.stringMatching(/Step 3: Report the grade.*Unlocks with Functions\..*Locked/),
    ]);
    // A locked step is not a link.
    expect(within(items[2] as HTMLElement).queryByRole("link")).toBeNull();
    expect(screen.getByLabelText("Contents of main.py")).toHaveTextContent("print(mark)");
    expect(screen.getByText("marks.txt")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "When it's finished" })).toHaveTextContent(
      "Total: 170",
    );
    expect((await axe(container)).violations).toEqual([]);
  });

  it("congratulates when every step is done", async () => {
    mockCommands({
      get_project: () =>
        project({
          steps_passed: 3,
          steps: project().steps.map((s) => ({ ...s, unlocked: true, passed: true })),
        }),
    });
    show();
    expect(await screen.findByText("You finished your project. Well done!")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.queryByRole("link", { name: /Continue with step/ })).toBeNull();
  });

  it("says so when the course has no project", async () => {
    mockCommands({ get_project: () => null });
    show();
    expect(await screen.findByText("This course has no project")).toBeInTheDocument();
  });
});
