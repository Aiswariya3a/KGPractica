import { QueryClient } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "vitest-axe";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import type { CourseList } from "./ipc/bindings/CourseList";
import { APP_INFO, course, mockCommands } from "./test/ipc";

function renderApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<App client={client} />);
}

const READY = { status: "ready", version: "2.47.0", minimum: "2.34", message: null };
const PREVIEW = {
  url: "https://github.com/kgkite/python-basics",
  owner: "kgkite",
  repo: "python-basics",
  visibility: "public",
  default_branch: "main",
  branches: ["main"],
  tags: ["v1.1.0", "v1.0.0"],
};

const SIGNED_IN = () => ({
  configured: true,
  persistent: true,
  account: { login: "asha", id: 7 },
});
const FORK = {
  owner: "asha",
  repo: "python-basics",
  html_url: "https://github.com/asha/python-basics",
  default_branch: "main",
  linked_at: "2026-01-01T00:00:00Z",
};

describe("Welcome", () => {
  it("guides the learner when Git is missing and checks again", async () => {
    let installed = false;
    const calls = mockCommands({
      list_courses: () => ({ courses: [], active: null }),
      get_app_info: () => APP_INFO,
      github_status: SIGNED_IN,
      check_git: () =>
        installed ? READY : { status: "missing", version: null, minimum: "2.34", message: null },
    });
    renderApp();
    expect(
      await screen.findByRole("heading", { name: "Git is needed to download courses" }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Git for Windows/)).toBeInTheDocument();
    installed = true;
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByLabelText("Course repository address")).toBeInTheDocument();
    expect(calls.filter((c) => c === "check_git")).toHaveLength(2);
  });

  it("rejects non-GitHub addresses without calling the native side", async () => {
    const calls = mockCommands({
      list_courses: () => ({ courses: [], active: null }),
      get_app_info: () => APP_INFO,
      github_status: SIGNED_IN,
      check_git: () => READY,
    });
    renderApp();
    const input = await screen.findByLabelText("Course repository address");
    await userEvent.type(input, "https://gitlab.com/a/b");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a GitHub repository address");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(calls).not.toContain("preview_course_source");
  });

  it("previews, installs, and opens the course", async () => {
    let list: CourseList = { courses: [], active: null };
    let forked = false;
    const seen: Record<string, unknown>[] = [];
    mockCommands({
      list_courses: () => list,
      get_app_info: () => APP_INFO,
      github_status: SIGNED_IN,
      check_git: () => READY,
      preview_course_source: (args) => {
        seen.push(args);
        return PREVIEW;
      },
      install_course: (args) => {
        seen.push(args);
        list = { courses: [course()], active: "python-basics" };
        return { status: "installed", course: course() };
      },
      get_fork: () => (forked ? FORK : null),
      link_fork: (args) => {
        seen.push(args);
        forked = true;
        return FORK;
      },
    });
    renderApp();
    await userEvent.type(await screen.findByLabelText("Course repository address"), PREVIEW.url);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    // The course is public, and so will be the fork.
    expect(await screen.findAllByText("Public")).toHaveLength(2);
    const newest = screen.getByRole("radio", { name: /Release v1\.1\.0 \(newest\)/ });
    expect(newest).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: /Release v1\.0\.0/ }));
    // Where the fork goes, and that it is public, is shown before anything is created.
    expect(screen.getByRole("note", { name: "Your fork" })).toHaveTextContent(
      /github\.com\/asha\/python-basics, branch main, \W*Public/,
    );
    await userEvent.click(screen.getByRole("button", { name: "Download and create my fork" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "Python Basics" }),
    ).toBeInTheDocument();
    expect(seen[0]).toEqual({ url: PREVIEW.url });
    expect(seen[1]).toMatchObject({ url: PREVIEW.url, refName: "v1.0.0" });
    // The fork is made right after the download, before the course opens (ADR-0019).
    expect(seen[2]).toMatchObject({ contentId: "python-basics" });
    expect(screen.getByText("Saved on this computer")).toBeInTheDocument();
  });

  it("explains a repository that cannot be found", async () => {
    mockCommands({
      list_courses: () => ({ courses: [], active: null }),
      get_app_info: () => APP_INFO,
      github_status: SIGNED_IN,
      check_git: () => READY,
      preview_course_source: () => {
        throw {
          code: "repository_not_found",
          message: "the repository was not found, or it is private",
        };
      },
    });
    renderApp();
    await userEvent.type(await screen.findByLabelText("Course repository address"), PREVIEW.url);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't find that repository/);
  });

  it("lists validation problems and installs nothing", async () => {
    mockCommands({
      list_courses: () => ({ courses: [], active: null }),
      get_app_info: () => APP_INFO,
      github_status: SIGNED_IN,
      check_git: () => READY,
      preview_course_source: () => PREVIEW,
      install_course: () => ({
        status: "invalid",
        diagnostics: {
          diagnostics: [
            {
              severity: "error",
              code: "feature_unsupported",
              file: "manifest.json",
              location: "/required_features",
              message: "this app does not support `activity:hologram@1`",
            },
            {
              severity: "warning",
              code: "long_section",
              file: null,
              location: null,
              message: "long",
            },
          ],
        },
      }),
    });
    renderApp();
    await userEvent.type(await screen.findByLabelText("Course repository address"), PREVIEW.url);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Download and create my fork" }),
    );
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/has 1 problem,/)).toBeInTheDocument();
    expect(within(alert).getByText(/activity:hologram@1/)).toBeInTheDocument();
    expect(within(alert).queryByText("long")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Choose another version" }));
    expect(
      await screen.findByRole("button", { name: "Download and create my fork" }),
    ).toBeInTheDocument();
  });

  it("has no detectable accessibility violations", async () => {
    mockCommands({
      list_courses: () => ({ courses: [course()], active: null }),
      get_app_info: () => APP_INFO,
      github_status: SIGNED_IN,
      check_git: () => READY,
    });
    const { container } = renderApp();
    await screen.findByRole("button", { name: "Open Python Basics" });
    await screen.findByLabelText("Course repository address");
    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });

  it("shows four setup steps and asks for GitHub before the course address", async () => {
    let connected = false;
    let approved = false;
    const calls = mockCommands({
      list_courses: () => ({ courses: [], active: null }),
      get_app_info: () => APP_INFO,
      check_git: () => READY,
      github_status: () => (connected ? SIGNED_IN() : { ...SIGNED_IN(), account: null }),
      github_sign_in_start: () => ({
        user_code: "ABCD-1234",
        verification_uri: "https://github.com/login/device",
        expires_in: 900,
        interval: 0,
      }),
      github_sign_in_poll: () => {
        if (!approved) return { status: "pending", interval: 0.05 };
        connected = true;
        return { status: "connected", account: { login: "asha", id: 7 } };
      },
    });
    const { container } = renderApp();
    expect(
      await screen.findByRole("heading", { name: "Connect your GitHub account" }),
    ).toBeInTheDocument();
    const steps = screen.getByRole("list", { name: "Setup steps" });
    const items = within(steps).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent("Git, done");
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(items[1]).toHaveTextContent("GitHub account, current step");
    expect(screen.queryByLabelText("Course repository address")).toBeNull();
    expect((await axe(container)).violations).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Connect GitHub" }));
    expect(await screen.findByText("ABCD-1234")).toBeInTheDocument();
    expect(screen.getByText(/Waiting for you to approve/)).toBeInTheDocument();
    approved = true;
    // Approved on GitHub: the next step opens by itself.
    expect(await screen.findByLabelText("Course repository address")).toBeInTheDocument();
    expect(calls).toContain("github_sign_in_poll");
  });

  it("stops at the GitHub step when this build has no client id", async () => {
    mockCommands({
      list_courses: () => ({ courses: [], active: null }),
      get_app_info: () => APP_INFO,
      check_git: () => READY,
      github_status: () => ({ configured: false, persistent: true, account: null }),
    });
    renderApp();
    expect(await screen.findByRole("note")).toHaveTextContent(
      "GitHub sign-in is not set up in this copy of KGPractica.",
    );
    expect(screen.queryByRole("button", { name: "Connect GitHub" })).toBeNull();
    expect(screen.queryByLabelText("Course repository address")).toBeNull();
  });

  it("keeps the course installed when the fork fails, and finishes on retry", async () => {
    let list: CourseList = { courses: [], active: null };
    let attempts = 0;
    let forked = false;
    mockCommands({
      list_courses: () => list,
      get_app_info: () => APP_INFO,
      github_status: SIGNED_IN,
      check_git: () => READY,
      preview_course_source: () => PREVIEW,
      install_course: () => {
        list = { courses: [course()], active: "python-basics" };
        return { status: "installed", course: course() };
      },
      get_fork: () => (forked ? FORK : null),
      link_fork: () => {
        attempts += 1;
        if (attempts === 1) throw { code: "network", message: "GitHub could not be reached" };
        forked = true;
        return FORK;
      },
    });
    renderApp();
    await userEvent.type(await screen.findByLabelText("Course repository address"), PREVIEW.url);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Download and create my fork" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The course is installed on this computer.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Python Basics" }),
    ).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("asks to finish setup for a course that has no fork yet", async () => {
    let forked = false;
    mockCommands({
      list_courses: () => ({ courses: [course()], active: "python-basics" }),
      get_app_info: () => APP_INFO,
      github_status: SIGNED_IN,
      get_fork: () => (forked ? FORK : null),
      link_fork: () => {
        forked = true;
        return FORK;
      },
    });
    const { container } = renderApp();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Finish setting up Python Basics" }),
    ).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Finish setup" })).toHaveTextContent(
      "Signed in as @asha",
    );
    expect((await axe(container)).violations).toEqual([]);
    // Nothing is created on GitHub until the learner asks.
    await userEvent.click(screen.getByRole("button", { name: "Create my fork" }));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Python Basics" }),
    ).toBeInTheDocument();
  });
});

describe("Shell", () => {
  it("opens the active course and navigates by keyboard", async () => {
    mockCommands({
      list_courses: () => ({
        courses: [course(), course("sql-intro", "SQL Intro")],
        active: "sql-intro",
      }),
      get_app_info: () => APP_INFO,
    });
    const { container } = renderApp();
    // Home: the active course is the one to continue.
    expect(await screen.findByRole("heading", { level: 2, name: "SQL Intro" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");

    screen.getByRole("link", { name: "Settings" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch to Python Basics" })).toBeInTheDocument();
    expect(await screen.findByText(/KGPractica 0\.1\.0/)).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });

  it("switches course", async () => {
    let active = "sql-intro";
    mockCommands({
      list_courses: () => ({ courses: [course(), course("sql-intro", "SQL Intro")], active }),
      get_app_info: () => APP_INFO,
      select_course: (args) => {
        active = String(args.contentId);
        return { courses: [course(), course("sql-intro", "SQL Intro")], active };
      },
    });
    renderApp();
    await userEvent.click(await screen.findByRole("link", { name: "Settings" }));
    await userEvent.click(await screen.findByRole("button", { name: "Switch to Python Basics" }));
    expect(await screen.findByText("Current")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Home" }));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Python Basics" }),
    ).toBeInTheDocument();
  });

  it("shows a recoverable error when progress storage is unavailable", async () => {
    let broken = true;
    mockCommands({
      list_courses: () => {
        if (broken)
          throw {
            code: "storage_unavailable",
            message: "the progress database was created by a newer KGPractica",
          };
        return { courses: [course()], active: "python-basics" };
      },
      get_app_info: () => APP_INFO,
    });
    renderApp();
    expect(await screen.findByRole("alert")).toHaveTextContent("newer KGPractica");
    broken = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Python Basics" }),
    ).toBeInTheDocument();
  });
});
