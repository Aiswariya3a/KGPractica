import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { mockCommands } from "../../test/ipc";
import { QuickSubmit } from "./QuickSubmit";

const SIGNED_IN = () => ({ configured: true, persistent: true, account: { login: "asha", id: 7 } });
const RECORD = {
  snapshot_id: "s1",
  commit_sha: "abcdef1234567890",
  tree_sha: "t",
  remote_url: "https://github.com/asha/python-basics",
  branch: "main",
  log_head_seq: 3,
  log_head_hash: "h",
  submitted_at: "2026-12-14T10:00:00Z",
  confirmed_at: "2026-12-14T10:00:01Z",
};

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <main>
          <QuickSubmit contentId="python-basics" prompt="Finished this lesson?" />
        </main>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Submit to GitHub where the learner finishes something", () => {
  it("sends nothing until pressed, then says when it was sent", async () => {
    const calls = mockCommands({
      github_status: SIGNED_IN,
      submit_work: () => ({
        status: "submitted",
        record: RECORD,
        commit_url: "https://github.com/asha/python-basics/commit/abcdef1",
        notice: null,
        new_flags: [],
      }),
    });
    const { container } = show();
    const bar = await screen.findByRole("region", { name: "Submit to GitHub" });
    expect(bar).toHaveTextContent("Finished this lesson?");
    // Who gets it, and that it is public, before anything is sent; no address or Git words.
    expect(bar).toHaveTextContent("Submissions are public on GitHub.");
    expect(bar).not.toHaveTextContent("learner/python-basics");
    expect(within(bar).getByRole("link", { name: "What is sent" })).toHaveAttribute(
      "href",
      "/submissions",
    );
    expect(calls).not.toContain("submit_work");
    expect((await axe(container)).violations).toEqual([]);

    await userEvent.click(within(bar).getByRole("button", { name: "Submit to GitHub" }));
    expect(await within(bar).findByText(/Sent to your trainer at/)).toBeInTheDocument();
    expect(bar).not.toHaveTextContent("abcdef1");
    expect(calls.filter((c) => c === "submit_work")).toHaveLength(1);
  });

  it("explains a restored submissions folder after submitting", async () => {
    mockCommands({
      github_status: SIGNED_IN,
      submit_work: () => ({
        status: "submitted",
        record: RECORD,
        commit_url: "https://github.com/asha/python-basics/commit/abcdef1",
        notice: { kind: "restored", foreign_commits: ["1234567890"] },
        new_flags: [],
      }),
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Submit to GitHub" }));
    expect(await screen.findByRole("note")).toHaveTextContent(
      "KGPractica put your saved work back",
    );
  });

  it("keeps the work and says so when GitHub can't be reached", async () => {
    mockCommands({
      github_status: SIGNED_IN,
      submit_work: () => ({ status: "pending", reason: "offline" }),
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Submit to GitHub" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Nothing is lost: your work is saved on this computer.",
    );
  });

  it("points to Submissions when GitHub is disconnected", async () => {
    const calls = mockCommands({
      github_status: () => ({ configured: true, persistent: true, account: null }),
    });
    show();
    const bar = await screen.findByRole("region", { name: "Submit to GitHub" });
    expect(within(bar).queryByRole("button")).toBeNull();
    expect(
      within(bar).getByRole("link", { name: "connect GitHub on the Submissions page" }),
    ).toHaveAttribute("href", "/submissions");
    expect(calls).not.toContain("submit_work");
  });
});
