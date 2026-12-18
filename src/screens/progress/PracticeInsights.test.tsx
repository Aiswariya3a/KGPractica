import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { mockCommands } from "../../test/ipc";
import { PracticeCoach, PracticeInsights } from "./PracticeInsights";

it("offers a replay without replacing the lesson and supports dismissal", async () => {
  mockCommands({
    learning_view: () => ({
      enabled: true,
      plan: [
        {
          module: "loops",
          title: "Loops",
          activity: "bounds",
          label: "Range",
          reason: "retry",
          attempts: 2,
        },
        {
          module: "loops",
          title: "Loops",
          activity: "sum",
          label: "Sum",
          reason: "reinforce",
          attempts: 3,
        },
        {
          module: "loops",
          title: "Loops",
          activity: "nested",
          label: "Nested",
          reason: "next",
          attempts: 0,
        },
      ],
      insights: [
        {
          module: "loops",
          title: "Loops",
          activity: "bounds",
          label: "Range",
          review: true,
          attempts: 2,
          correct: 1,
          estimate: null,
          state: "more_evidence",
          latest_passed: 1,
          latest_missed: 1,
          recovered: 0,
        },
      ],
    }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PracticeInsights contentId="intro" compact />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("link", { name: "Review Range" })).toHaveAttribute(
    "href",
    "/learn/loops/level?activity=bounds",
  );
  expect(screen.getByRole("link", { name: "Practise again Sum" })).toHaveAttribute(
    "href",
    "/learn/loops/level?activity=sum",
  );
  expect(screen.getByRole("link", { name: "Try Nested" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it("distinguishes concept weakness from limited evidence and offers a different exercise", async () => {
  mockCommands({
    learning_view: () => ({
      enabled: true,
      plan: [
        {
          module: "arrays",
          title: "Boundary conditions",
          activity: "fresh",
          label: "Check empty inputs",
          reason: "targeted",
          attempts: 0,
        },
      ],
      insights: [
        {
          module: "arrays",
          title: "Boundary conditions",
          activity: "first",
          label: "First",
          review: true,
          attempts: 3,
          correct: 1,
          estimate: null,
          state: "needs_practice",
          latest_passed: 1,
          latest_missed: 2,
          recovered: 0,
        },
        {
          module: "arrays",
          title: "Indexing",
          activity: "index",
          label: "Index",
          review: true,
          attempts: 1,
          correct: 0,
          estimate: null,
          state: "more_evidence",
          latest_passed: 0,
          latest_missed: 1,
          recovered: 0,
        },
      ],
    }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PracticeInsights contentId="intro" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByText("Personalized practice · On"));
  expect(screen.getByRole("link", { name: "Try Check empty inputs" })).toHaveAttribute(
    "href",
    "/learn/arrays/level?activity=fresh",
  );
  await userEvent.click(screen.getByText("How you are doing by topic"));
  expect(screen.getByText("Needs practice")).toBeVisible();
  expect(screen.getByText("More evidence needed")).toBeVisible();
});

it("allows the learner to disable and re-enable suggestions without modifying progress", async () => {
  const calls = mockCommands({
    learning_view: ({ action }) => ({
      enabled: action !== "disable",
      plan: [],
      insights: [],
    }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PracticeInsights contentId="intro" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByText("Personalized practice · On"));
  await userEvent.click(screen.getByRole("button", { name: "Turn off suggestions" }));
  expect(await screen.findByText("Personalized practice · Off")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Enable suggestions" }));
  expect(await screen.findByText("Personalized practice · On")).toBeVisible();
  expect(calls).toEqual(["learning_view", "learning_view", "learning_view"]);
});

it("shows in-task guidance only while suggestions are enabled", async () => {
  mockCommands({ learning_view: () => ({ enabled: true, plan: [], insights: [] }) });
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PracticeCoach contentId="intro" moduleId="loops" attempts={2} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("link", { name: "Review the lesson" })).toHaveAttribute(
    "href",
    "/learn/loops",
  );
  await act(async () => {
    client.setQueryData(["practice-insights", "intro"], { enabled: false, plan: [], insights: [] });
  });
  await waitFor(() => {
    expect(screen.queryByRole("link", { name: "Review the lesson" })).toBeNull();
  });
});
