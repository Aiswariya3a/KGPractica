import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { PackagesStatus } from "../../ipc/bindings/PackagesStatus";
import { mockCommands } from "../../test/ipc";
import { CoursePackagesNotice, PackagesSetupStep } from "./CoursePackages";

const FLASK = {
  name: "flask",
  version: "3.1.3",
  file: "flask-3.1.3-py3-none-any.whl",
  sha256: "a".repeat(64),
  size: 103_000,
  source: "pypi" as const,
};
const MISSING: PackagesStatus = { needed: true, ready: false, packages: [] };
const READY: PackagesStatus = { needed: true, ready: true, packages: [FLASK] };

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("Course packages (ADR-0023)", () => {
  it("asks before downloading missing packages, then hides itself", async () => {
    let status = MISSING;
    const installs: unknown[] = [];
    mockCommands({
      get_course_packages: () => status,
      install_course_packages: (args) => {
        installs.push(args.contentId);
        status = READY;
        return READY;
      },
    });
    const { container } = wrap(
      <main>
        <CoursePackagesNotice contentId="flask-course" />
      </main>,
    );
    expect(
      await screen.findByRole("heading", { name: "This course uses extra Python packages" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/They come from PyPI/)).toBeInTheDocument();
    expect(installs).toEqual([]);
    expect((await axe(container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Download the packages" }));
    await waitFor(() => expect(installs).toEqual(["flask-course"]));
    await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
  });

  it("says plainly when a download fails, and lets the learner try again", async () => {
    mockCommands({
      get_course_packages: () => MISSING,
      install_course_packages: () => {
        throw { code: "verification_failed", message: "hash mismatch" };
      },
    });
    wrap(<CoursePackagesNotice contentId="flask-course" />);
    await userEvent.click(await screen.findByRole("button", { name: "Download the packages" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The packages could not be downloaded",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("downloads during setup without another click, or moves on when none are needed", async () => {
    const onDone = vi.fn();
    const installs: unknown[] = [];
    mockCommands({
      get_course_packages: () => MISSING,
      install_course_packages: (args) => {
        installs.push(args.contentId);
        return READY;
      },
    });
    wrap(<PackagesSetupStep contentId="flask-course" title="Flask from zero" onDone={onDone} />);
    expect(
      await screen.findByRole("heading", {
        name: "Getting the Python packages Flask from zero uses",
      }),
    ).toBeInTheDocument();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(installs).toEqual(["flask-course"]);

    const none = vi.fn();
    mockCommands({ get_course_packages: () => ({ needed: false, ready: true, packages: [] }) });
    wrap(<PackagesSetupStep contentId="python-basics" title="Python" onDone={none} />);
    await waitFor(() => expect(none).toHaveBeenCalled());
    expect(none).toHaveBeenCalledTimes(1);
  });
});
