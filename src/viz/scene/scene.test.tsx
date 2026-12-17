import { readFileSync } from "node:fs";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { HALF_H, HALF_W, centre, curve, pointAt } from "./geometry";
import { SceneInteractive } from "./SceneInteractive";
import { changedNodes, parseScene, stateAt } from "./types";

const FIXTURE: unknown = JSON.parse(
  readFileSync(
    "test-fixtures/courses/valid-full/modules/m1-basics/visualizations/push-flow.json",
    "utf8",
  ),
);

function scene() {
  const parsed = parseScene(FIXTURE);
  if (!parsed) throw new Error("fixture must parse");
  return parsed;
}

afterEach(() => {
  delete document.documentElement.dataset.motion;
  vi.useRealTimers();
});

describe("scene data", () => {
  it("parses the fixture and refuses data that is not a scene", () => {
    const s = scene();
    expect(s.nodes.map((n) => n.id)).toEqual(["you", "laptop", "github", "teammate"]);
    expect(s.scenarios.map((x) => x.label)).toEqual(["Push accepted", "Push rejected"]);
    expect(s.links.find((l) => l.id === "pull")?.dashed).toBe(true);
    expect(parseScene(null)).toBeNull();
    expect(parseScene({ description: "x", nodes: [], scenarios: [] })).toBeNull();
    expect(
      parseScene({
        description: "x",
        nodes: [{ id: "a", label: "A", icon: "laptop", x: 1, y: 1 }],
        scenarios: [{ id: "s", label: "S", steps: [{}] }],
      }),
    ).toBeNull();
  });

  it("falls back to a generic icon for one this build does not draw", () => {
    const s = parseScene({
      description: "x",
      nodes: [{ id: "a", label: "A", icon: "hologram", x: 1, y: 1 }],
      scenarios: [{ id: "s", label: "S", steps: [{ caption: "c" }] }],
    });
    expect(s?.nodes[0]?.icon).toBe("package");
  });

  it("carries state forward until it is changed or cleared", () => {
    const s = scene();
    const steps = s.scenarios[0]?.steps ?? [];
    const second = stateAt(s.nodes, steps, 1);
    expect(second.nodes.laptop).toEqual({
      status: "idle",
      note: "1 commit ahead",
      items: ["A", "B", "C"],
    });
    expect(second.nodes.github?.items).toEqual(["A", "B"]);
    const last = stateAt(s.nodes, steps, 3);
    expect(last.nodes.laptop?.note).toBe("");
    expect(last.nodes.github?.status).toBe("ok");
    expect(last.metrics).toEqual([["Commits not sent", "0"]]);
    expect([...changedNodes(stateAt(s.nodes, steps, 2), last)].sort()).toEqual([
      "github",
      "laptop",
    ]);
    expect(changedNodes(null, last).size).toBe(0);
  });

  it("removes a figure when it is set to an empty string", () => {
    const nodes = [{ id: "a", label: "A", icon: "laptop" as const, x: 0, y: 0 }];
    const base = { caption: "c", flows: [], focus: [], nodes: {} };
    const state = stateAt(
      nodes,
      [
        { ...base, metrics: { Hits: "1", Misses: "2" } },
        { ...base, metrics: { Hits: "" } },
      ],
      1,
    );
    expect(state.metrics).toEqual([["Misses", "2"]]);
  });
});

describe("scene geometry", () => {
  it("starts and ends connections outside the cards, curving to the left", () => {
    const a = centre(0, 50);
    const b = centre(100, 50);
    const c = curve(a, b, 20);
    expect(c.start.x).toBeGreaterThanOrEqual(a.x + HALF_W);
    expect(c.end.x).toBeLessThanOrEqual(b.x - HALF_W);
    // Left of a rightward trip, with y pointing down, is up.
    expect(pointAt(c, 0.5).y).toBeLessThan(a.y);
    const vertical = curve(centre(50, 0), centre(50, 100), 0);
    expect(vertical.start.y).toBeGreaterThanOrEqual(centre(50, 0).y + HALF_H);
    expect(pointAt(vertical, 0).x).toBeCloseTo(centre(50, 0).x);
  });
});

describe("SceneInteractive", () => {
  it("opens paused at step 1 and steps with captions and a text equivalent", async () => {
    const user = userEvent.setup();
    const { container } = render(<SceneInteractive data={FIXTURE} />);
    expect(
      screen.getByText("What happens when you send your commits to GitHub with git push.", {
        selector: "figcaption",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Step 1 of 4")).toBeInTheDocument();
    expect(screen.getByText("Your laptop and GitHub both have commits A and B.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Play" })).toHaveAttribute("aria-pressed", "false");

    await user.click(screen.getByRole("button", { name: "Next step" }));
    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(
      screen.getByText("git push sends commit C over the internet to GitHub."),
    ).toBeInTheDocument();
    await user.click(screen.getByText("Read this step as text"));
    const text = screen.getByRole("list");
    expect(text).toHaveTextContent("“C” travels from Your laptop to GitHub.");
    expect(text).toHaveTextContent("Your laptop: working; “1 commit ahead”; holds A, B, C.");
    expect(text).toHaveTextContent("Commits not sent: 1.");
    expect((await axe(container)).violations).toEqual([]);
  });

  it("switches scenarios and restarts at step 1", async () => {
    const user = userEvent.setup();
    render(<SceneInteractive data={FIXTURE} />);
    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 of 4")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Push rejected" }));
    expect(screen.getByRole("radio", { name: "Push rejected" })).toBeChecked();
    expect(screen.getByText("Step 1 of 5")).toBeInTheDocument();
    expect(
      screen.getByText("Your teammate pushed commit T while you were working."),
    ).toBeInTheDocument();
  });

  it("shows a component's details from the keyboard", async () => {
    const user = userEvent.setup();
    render(<SceneInteractive data={FIXTURE} />);
    const laptop = screen.getByRole("button", { name: "Your laptop: more about it" });
    laptop.focus();
    await user.keyboard("{Enter}");
    expect(laptop).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Commits are saved here first/)).toBeInTheDocument();
    await user.keyboard(" ");
    expect(screen.queryByText(/Commits are saved here first/)).not.toBeInTheDocument();
    // Arrow keys still step while a component has focus.
    laptop.focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByText("Step 2 of 4")).toBeInTheDocument();
  });

  it("marks changed components and dims the rest", async () => {
    const user = userEvent.setup();
    const { container } = render(<SceneInteractive data={FIXTURE} />);
    expect(container.querySelectorAll(".scene-node.dim")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Next step" }));
    const laptop = screen.getByRole("button", { name: "Your laptop: more about it" });
    expect(laptop).toHaveClass("changed");
    expect(within(laptop).getByText("C").closest(".scene-item")).toHaveClass("enter");
    expect(screen.getByRole("button", { name: "GitHub: more about it" })).toHaveClass("dim");
    expect(container.querySelector(".scene-link.active")).not.toBeNull();
  });

  it("moves messages only when stepping forward, and never under reduced motion", async () => {
    const user = userEvent.setup();
    const frames = vi.spyOn(window, "requestAnimationFrame");
    render(<SceneInteractive data={FIXTURE} />);
    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(frames).toHaveBeenCalled();

    // Jumping and going back show the step at rest. (Clearing after the jump: frames of the
    // earlier message may still tick until it is replaced.)
    await user.click(screen.getByRole("button", { name: "Last step" }));
    frames.mockClear();
    await user.click(screen.getByRole("button", { name: "Previous step" }));
    expect(frames).not.toHaveBeenCalled();

    document.documentElement.dataset.motion = "reduce";
    await user.click(screen.getByRole("button", { name: "First step" }));
    frames.mockClear();
    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(frames).not.toHaveBeenCalled();
    frames.mockRestore();
  });

  it("counts a changed figure up to its new value", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "performance"] });
    render(<SceneInteractive data={FIXTURE} />);
    act(() => screen.getByRole("button", { name: "Next step" }).click());
    const figure = screen.getByText("Commits not sent").nextElementSibling;
    expect(figure).toHaveTextContent("0");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(figure).toHaveTextContent("1");
  });

  it("shows a visible notice for data that is not a scene", () => {
    render(<SceneInteractive data={{ description: "x" }} />);
    expect(screen.getByRole("note", { name: "Unsupported content" })).toHaveTextContent(
      "can't be shown",
    );
  });
});
