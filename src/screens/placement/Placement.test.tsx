import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { mockCommands } from "../../test/ipc";
import { PlacementScreen } from "./PlacementScreen";

const PLACEMENT = {
  available: true,
  offered: true,
  taken: false,
  question_count: 2,
  placed_module_title: null,
};

function path(taken = false) {
  return {
    modules: [],
    current: { kind: "done" },
    placement: { ...PLACEMENT, offered: !taken, taken },
  };
}

function question(module: string, title: string, id: string, prompt: string) {
  return {
    module_id: module,
    module_title: title,
    activity_id: id,
    type: "multiple-choice",
    version: 1,
    data: {
      id,
      type: "multiple-choice",
      version: 1,
      prompt,
      options: [
        { id: "a", text: "Yes" },
        { id: "b", text: "No" },
      ],
    },
  };
}

const QUESTIONS = [
  question("m1", "Values", "q1", "Is 3 a number?"),
  question("m2", "Loops", "q2", "Does a for loop repeat?"),
];

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PlacementScreen contentId="python-basics" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Placement test (ADR-0026)", () => {
  it("asks each question once, keeps skips as not known, and says where to start", async () => {
    const sent: unknown[] = [];
    mockCommands({
      get_course_path: () => path(),
      get_placement: () => QUESTIONS,
      submit_placement: (args) => {
        sent.push(args.answers);
        return { correct: 1, total: 2, placed_out: ["Values"], start_title: "Loops" };
      },
    });
    const { container } = wrap();
    expect(
      await screen.findByRole("heading", { name: "Already know some of this?" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/doesn.t change your marks or XP/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start from the beginning instead" })).toHaveAttribute(
      "href",
      "/course",
    );
    expect((await axe(container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Start the test" }));

    expect(screen.getByRole("heading", { name: "Question 1 of 2" })).toHaveFocus();
    expect(screen.getByText("Is 3 a number?")).toBeInTheDocument();
    // Nothing is checked while answering.
    expect(screen.getByRole("button", { name: "Next question" })).toBeDisabled();
    await userEvent.click(screen.getByRole("radio", { name: "Yes" }));
    await userEvent.click(screen.getByRole("button", { name: "Next question" }));
    expect(screen.queryByText(/correct/i)).toBeNull();
    expect((await axe(container)).violations).toEqual([]);

    expect(screen.getByRole("heading", { name: "Question 2 of 2" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Skip and finish" }));
    expect(await screen.findByRole("heading", { name: "You start at Loops" })).toBeInTheDocument();
    expect(screen.getByText("You answered 1 of 2 questions correctly.")).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("Values");
    expect(screen.getByRole("link", { name: "Go to the course" })).toHaveAttribute(
      "href",
      "/course",
    );
    expect(sent).toEqual([
      [
        {
          module_id: "m1",
          activity_id: "q1",
          response: { kind: "choice", selected: "a" },
        },
        { module_id: "m2", activity_id: "q2", response: null },
      ],
    ]);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("keeps the answers and offers a retry when saving fails", async () => {
    let fail = true;
    mockCommands({
      get_course_path: () => path(),
      get_placement: () => QUESTIONS.slice(0, 1),
      submit_placement: () => {
        if (fail) throw { code: "storage_unavailable", message: "The progress database is busy" };
        return { correct: 1, total: 1, placed_out: ["Values"], start_title: null };
      },
    });
    wrap();
    await userEvent.click(await screen.findByRole("button", { name: "Start the test" }));
    await userEvent.click(screen.getByRole("radio", { name: "Yes" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish the test" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The test could not be saved");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Finish the test" }));
    expect(
      await screen.findByRole("heading", { name: "You know every module's basics" }),
    ).toBeInTheDocument();
  });

  it("is taken once", async () => {
    mockCommands({ get_course_path: () => path(true), get_placement: () => QUESTIONS });
    wrap();
    expect(
      await screen.findByRole("heading", { name: "You've taken the placement test" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start the test" })).toBeNull();
  });
});
