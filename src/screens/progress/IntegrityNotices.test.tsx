import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { IntegrityFlag } from "../../ipc/bindings/IntegrityFlag";
import { IntegrityBanner, IntegrityCheck } from "./IntegrityNotices";

const FLAG: IntegrityFlag = {
  flag_uid: "ext-abc",
  kind: "external_modification_detected",
  detected_at: "2026-12-10T10:00:00Z",
  window_start: "2026-12-03T10:00:00Z",
  window_end: "2026-12-10T10:00:00Z",
  details: {},
  imported_from_fork: false,
  voided_assessments: 2,
  frozen_xp: 45,
};

describe("IntegrityBanner", () => {
  it("states what was detected, when, and what is void, with no dismiss control", async () => {
    const { container } = render(
      <MemoryRouter>
        <IntegrityBanner flags={[FLAG]} />
      </MemoryRouter>,
    );
    const banner = screen.getByRole("region", { name: "A note about your work" });
    expect(banner).toHaveTextContent(
      "Changes not made by KGPractica were found in your submissions on GitHub.",
    );
    expect(banner).toHaveTextContent(/2 checkpoint results from .* are void and must be retaken/);
    expect(banner).toHaveTextContent("45 XP earned in that period is frozen");
    expect(banner).toHaveTextContent("This note is permanent");
    expect(screen.queryByRole("button")).toBeNull();
    expect(banner.textContent).not.toMatch(/cheat|dishonest|fraud/i);
    expect((await axe(container)).violations).toEqual([]);
  });

  it("explains flags with nothing affected and flags recorded elsewhere", () => {
    render(
      <MemoryRouter>
        <IntegrityBanner
          flags={[
            {
              ...FLAG,
              flag_uid: "c",
              kind: "local_content_modified",
              voided_assessments: 0,
              frozen_xp: 0,
            },
            {
              ...FLAG,
              flag_uid: "d",
              kind: "local_db_modified",
              imported_from_fork: true,
              voided_assessments: 1,
            },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/put the original files back/)).toBeInTheDocument();
    expect(screen.getByText("No checkpoint results or XP were affected.")).toBeInTheDocument();
    expect(screen.getByText(/recorded in your submissions on GitHub/)).toBeInTheDocument();
    expect(screen.getByText(/1 checkpoint result from .* is void/)).toBeInTheDocument();
  });

  it("renders nothing without flags", () => {
    const { container } = render(
      <MemoryRouter>
        <IntegrityBanner flags={[]} />
      </MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("IntegrityCheck", () => {
  function setup(check: (id: string) => Promise<IntegrityFlag[]>) {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    render(
      <QueryClientProvider client={client}>
        <IntegrityCheck contentId="python-basics" check={check} />
      </QueryClientProvider>,
    );
    return invalidate;
  }

  it("checks once on open and refreshes everything when it raised a flag", async () => {
    const check = vi.fn(() => Promise.resolve([FLAG]));
    const invalidate = setup(check);
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith("python-basics");
  });

  it("changes nothing when all is well", async () => {
    const check = vi.fn(() => Promise.resolve([]));
    const invalidate = setup(check);
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("reports a course that could not be restored", async () => {
    setup(() =>
      Promise.reject({
        code: "content_invalid",
        message: "the course files were changed and could not be restored; reinstall the course",
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be restored");
  });
});
