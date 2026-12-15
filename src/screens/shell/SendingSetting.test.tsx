import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { mockCommands } from "../../test/ipc";
import { SendingSetting } from "./SendingSetting";

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <main>
          <SendingSetting contentId="python-basics" />
        </main>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Settings: sending to your trainer (ADR-0027)", () => {
  it("says sending is automatic, when it last happened, and links to the details", async () => {
    mockCommands({
      github_status: () => ({
        configured: true,
        persistent: true,
        account: { login: "asha", id: 7 },
      }),
      submission_status: () => ({
        fork: null,
        last: { confirmed_at: "2026-12-14T10:00:01Z" },
        pending: { op: "submit" },
        flags: [],
      }),
    });
    const { container } = show();
    expect(screen.getByText(/sent to your trainer by itself/)).toBeInTheDocument();
    expect(await screen.findByText(/Connected as asha\. Last sent at/)).toHaveTextContent(
      "Some work is waiting to be sent.",
    );
    expect(screen.getByRole("link", { name: "See what is sent, or send now" })).toHaveAttribute(
      "href",
      "/submissions",
    );
    expect((await axe(container)).violations).toEqual([]);
  });

  it("asks to connect GitHub when it isn't", async () => {
    mockCommands({
      submission_status: () => ({ fork: null, last: null, pending: null, flags: [] }),
    });
    show();
    expect(await screen.findByText(/GitHub isn't connected/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Connect GitHub" })).toBeInTheDocument();
  });
});
