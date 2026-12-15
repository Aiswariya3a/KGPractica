import { render, screen } from "@testing-library/react";
import { act } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { GitHubServices } from "../github/services";
import { requestSend, resetAutoSubmit } from "./autoSubmit";
import { SendStatus } from "./SendStatus";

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
const FORK = {
  owner: "asha",
  repo: "python-basics",
  html_url: "https://github.com/asha/python-basics",
  default_branch: "main",
  linked_at: "2026-12-14T10:00:00Z",
};

function services(submit: GitHubServices["submitWork"], signedIn = true): GitHubServices {
  return {
    status: () =>
      Promise.resolve({
        configured: true,
        persistent: true,
        account: signedIn ? { login: "asha", id: 7 } : null,
      }),
    getFork: () => Promise.resolve(signedIn ? FORK : null),
    submitWork: submit,
  } as unknown as GitHubServices;
}

function show() {
  return render(
    <MemoryRouter>
      <main>
        <SendStatus contentId="python-basics" />
      </main>
    </MemoryRouter>,
  );
}

const sent = () =>
  Promise.resolve({
    status: "submitted" as const,
    record: RECORD,
    commit_url: "https://github.com/asha/python-basics/commit/abcdef1",
    notice: null,
    new_flags: [],
  });

describe("Sending work automatically (ADR-0027)", () => {
  beforeEach(() => resetAutoSubmit());
  afterEach(() => {
    vi.useRealTimers();
    resetAutoSubmit();
  });

  it("shows nothing until something is sent, then when it was sent, with no Git words", async () => {
    const submit = vi.fn(sent);
    const { container } = show();
    expect(container.querySelector("main")).toBeEmptyDOMElement();
    await act(() => requestSend("python-basics", services(submit)));
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(/Sent to your trainer at/);
    expect(status).not.toHaveTextContent("abcdef1");
    expect(submit).toHaveBeenCalledTimes(1);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("runs one send at a time, and once more for a request made during it", async () => {
    let finish: (() => void) | undefined;
    const submit = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<typeof sent>>>((resolve) => {
          finish = () => void sent().then(resolve);
        }),
    );
    const s = services(submit);
    show();
    const first = requestSend("python-basics", s);
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
    expect(screen.getByRole("status")).toHaveTextContent("Sending your work to your trainer…");
    void requestSend("python-basics", s);
    void requestSend("python-basics", s);
    await act(async () => {
      finish?.();
      await new Promise((r) => setTimeout(r, 0));
      finish?.();
      await first;
    });
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it("keeps work when GitHub can't be reached, says so, and tries again later", async () => {
    vi.useFakeTimers();
    const submit = vi
      .fn<GitHubServices["submitWork"]>()
      .mockResolvedValueOnce({ status: "pending", reason: "offline" })
      .mockImplementation(sent);
    show();
    await act(() => requestSend("python-basics", services(submit)));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Saved on this computer. It will be sent to your trainer when GitHub can be reached.",
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3 * 60 * 1000);
    });
    expect(submit).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent(/Sent to your trainer at/);
  });

  it("explains a restored submissions folder", async () => {
    const submit = vi.fn(() =>
      Promise.resolve({
        status: "submitted" as const,
        record: RECORD,
        commit_url: "",
        notice: { kind: "restored" as const, foreign_commits: ["1234567890"] },
        new_flags: [],
      }),
    );
    show();
    await act(() => requestSend("python-basics", services(submit)));
    expect(screen.getByRole("note")).toHaveTextContent("KGPractica put your saved work back");
  });

  it("points to the Submissions page when GitHub isn't set up, and sends nothing", async () => {
    const submit = vi.fn(sent);
    show();
    await act(() => requestSend("python-basics", services(submit, false)));
    expect(screen.getByRole("link", { name: /connect GitHub/ })).toHaveAttribute(
      "href",
      "/submissions",
    );
    expect(submit).not.toHaveBeenCalled();
  });
});
