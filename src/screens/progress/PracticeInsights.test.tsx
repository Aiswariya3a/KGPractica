import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { mockCommands } from "../../test/ipc";
import { PracticeInsights } from "./PracticeInsights";

it("offers a replay without replacing the lesson and supports dismissal", async () => {
  mockCommands({
    learning_view: () => ({
      enabled: true,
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
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});
