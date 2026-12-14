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

describe("Welcome", () => {
  it("guides the learner when Git is missing and checks again", async () => {
    let installed = false;
    const calls = mockCommands({
      list_courses: () => ({ courses: [], active: null }),
      get_app_info: () => APP_INFO,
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
    const seen: Record<string, unknown>[] = [];
    mockCommands({
      list_courses: () => list,
      get_app_info: () => APP_INFO,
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
    });
    renderApp();
    await userEvent.type(await screen.findByLabelText("Course repository address"), PREVIEW.url);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("Public")).toBeInTheDocument();
    const newest = screen.getByRole("radio", { name: /Release v1\.1\.0 \(newest\)/ });
    expect(newest).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: /Release v1\.0\.0/ }));
    await userEvent.click(screen.getByRole("button", { name: "Download and open" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "Python Basics" }),
    ).toBeInTheDocument();
    expect(seen[0]).toEqual({ url: PREVIEW.url });
    expect(seen[1]).toMatchObject({ url: PREVIEW.url, refName: "v1.0.0" });
    expect(screen.getByText("Saved on this computer")).toBeInTheDocument();
  });

  it("explains a repository that cannot be found", async () => {
    mockCommands({
      list_courses: () => ({ courses: [], active: null }),
      get_app_info: () => APP_INFO,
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
    await userEvent.click(await screen.findByRole("button", { name: "Download and open" }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/has 1 problem,/)).toBeInTheDocument();
    expect(within(alert).getByText(/activity:hologram@1/)).toBeInTheDocument();
    expect(within(alert).queryByText("long")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Choose another version" }));
    expect(await screen.findByRole("button", { name: "Download and open" })).toBeInTheDocument();
  });

  it("has no detectable accessibility violations", async () => {
    mockCommands({
      list_courses: () => ({ courses: [course()], active: null }),
      get_app_info: () => APP_INFO,
      check_git: () => READY,
    });
    const { container } = renderApp();
    await screen.findByRole("button", { name: "Open Python Basics" });
    await screen.findByLabelText("Course repository address");
    const results = await axe(container);
    expect(results.violations).toEqual([]);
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
