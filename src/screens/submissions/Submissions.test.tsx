import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { GitHubStatus } from "../../ipc/bindings/GitHubStatus";
import type { SignInPoll } from "../../ipc/bindings/SignInPoll";
import { SubmissionsScreen } from "./SubmissionsScreen";
import type { GitHubServices } from "./SubmissionsScreen";

const ACCOUNT = { login: "ada", id: 42 };
const FORK = {
  owner: "ada",
  repo: "python-basics",
  html_url: "https://github.com/ada/python-basics",
  default_branch: "main",
  linked_at: "2026-12-14T10:00:00Z",
};

function services(extra: Partial<GitHubServices> = {}): GitHubServices {
  return {
    status: () => Promise.resolve({ configured: true, persistent: true, account: null }),
    start: () =>
      Promise.resolve({
        user_code: "ABCD-1234",
        verification_uri: "https://github.com/login/device",
        expires_in: 900,
        interval: 5,
      }),
    poll: () => Promise.resolve({ status: "pending", interval: 5 }),
    disconnect: () => Promise.resolve(),
    getFork: () => Promise.resolve(null),
    linkFork: () => Promise.resolve(FORK),
    openUrl: vi.fn(() => Promise.resolve()),
    copy: vi.fn(() => Promise.resolve()),
    ...extra,
  };
}

function setup(s: GitHubServices) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SubmissionsScreen contentId="python-basics" services={s} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("Submissions", () => {
  it("explains when this build can't sign in to GitHub", async () => {
    setup(
      services({
        status: () => Promise.resolve({ configured: false, persistent: true, account: null }),
      }),
    );
    expect(await screen.findByRole("note")).toHaveTextContent("not set up in this build");
    expect(screen.queryByRole("button", { name: "Connect GitHub" })).toBeNull();
  });

  it("signs in with a device code and checks at GitHub's interval", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let connected = false;
    const polls: SignInPoll[] = [
      { status: "pending", interval: 5 },
      { status: "connected", account: ACCOUNT },
    ];
    const s = services({
      status: (): Promise<GitHubStatus> =>
        Promise.resolve({
          configured: true,
          persistent: true,
          account: connected ? ACCOUNT : null,
        }),
      poll: () => {
        const next = polls.shift() ?? { status: "expired" };
        if (next.status === "connected") connected = true;
        return Promise.resolve(next);
      },
    });
    const { container } = setup(s);
    expect(
      await screen.findByText(/asks only for access to public repositories/),
    ).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Connect GitHub" }));
    expect(await screen.findByText("ABCD-1234")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Copy the code" }));
    expect(s.copy).toHaveBeenCalledWith("ABCD-1234");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open GitHub" }));
    expect(s.openUrl).toHaveBeenCalledWith("https://github.com/login/device");
    expect(polls).toHaveLength(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(polls).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(await screen.findByText("@ada")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Submission repository" })).toBeInTheDocument();
  });

  it.each([
    ["expired", /code expired/],
    ["denied", /cancelled on GitHub/],
  ] as const)("explains a %s sign-in", async (status, message) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setup(services({ poll: () => Promise.resolve({ status }) }));
    await userEvent.click(await screen.findByRole("button", { name: "Connect GitHub" }));
    await screen.findByText("ABCD-1234");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("button", { name: "Connect GitHub" })).toBeInTheDocument();
  });

  it("disconnects after explaining what stays on GitHub", async () => {
    let account: GitHubStatus["account"] = ACCOUNT;
    const disconnect = vi.fn(() => {
      account = null;
      return Promise.resolve();
    });
    setup(
      services({
        status: () => Promise.resolve({ configured: true, persistent: false, account }),
        disconnect,
        getFork: () => Promise.resolve(FORK),
      }),
    );
    expect(await screen.findByText(/connect again next time/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    const dialog = screen.getByRole("dialog", { name: "Disconnect GitHub?" });
    expect(dialog).toHaveTextContent("stay on GitHub");
    await userEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    expect(disconnect).toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Connect GitHub" })).toBeInTheDocument();
  });

  it("explains the public fork before creating it, then shows it", async () => {
    const stages: string[] = [];
    const linkFork = vi.fn((_id: string, onProgress: (p: { stage: "cloning" }) => void) => {
      onProgress({ stage: "cloning" });
      stages.push("cloning");
      return Promise.resolve(FORK);
    });
    const s = services({
      status: () => Promise.resolve({ configured: true, persistent: true, account: ACCOUNT }),
      linkFork,
    });
    const { container } = setup(s);
    const card = (await screen.findByRole("heading", { name: "Submission repository" })).closest(
      "section",
    ) as HTMLElement;
    expect(card).toHaveTextContent("public");
    expect(card).toHaveTextContent("github.com/ada/…");
    expect(card).toHaveTextContent("submissions/");
    expect((await axe(container)).violations).toEqual([]);
    await userEvent.click(
      within(card).getByRole("button", { name: "Create my submission repository" }),
    );
    await waitFor(() => expect(within(card).getByText("Ready")).toBeInTheDocument());
    expect(linkFork).toHaveBeenCalledWith("python-basics", expect.any(Function));
    const link = within(card).getByRole("link", { name: "ada/python-basics" });
    await userEvent.click(link);
    expect(s.openUrl).toHaveBeenCalledWith("https://github.com/ada/python-basics");
    expect(card).toHaveTextContent("Public: anyone, including your trainer");
  });

  it("reports why the fork could not be set up", async () => {
    setup(
      services({
        status: () => Promise.resolve({ configured: true, persistent: true, account: ACCOUNT }),
        linkFork: () =>
          Promise.reject({
            code: "invalid_argument",
            message:
              "Your GitHub account already has a repository called python-basics that is not a fork of this course.",
          }),
      }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Create my submission repository" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("not a fork of this course");
  });
});
