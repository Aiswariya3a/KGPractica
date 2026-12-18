import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect, vi } from "vitest";
import { PublicKey, ReportList } from "./TeachScreen";

it("weights by reporting enrollments and excludes suppressed courses", async () => {
  const user = userEvent.setup();
  const courses = Array.from({ length: 13 }, (_, i) => ({
    title: "Course " + String(i),
    repository: "repo" + String(i),
    version: "1",
    updated: "2026-12-18",
    reporting: i === 0 ? 10 : i === 1 ? 30 : null,
    completed: i === 0 ? 8 : i === 1 ? 2 : null,
    concepts: [],
  }));
  render(<ReportList courses={courses} />);
  expect(screen.getByText("25%")).toBeInTheDocument();
  expect(screen.queryByText("Course 12")).not.toBeInTheDocument();
  await user.click(screen.getByText("Next"));
  expect(screen.getByText("Course 12")).toBeInTheDocument();
  await user.type(screen.getByRole("searchbox"), "repo0");
  expect(screen.getByText("80%")).toBeInTheDocument();
  expect(screen.queryByText("Course 12")).not.toBeInTheDocument();
});

it("keeps full completion separate from practice and shows inaccessible keys", () => {
  const course = {
    repository: "College/course",
    title: "Test",
    version: "1",
    updated: "today",
    reporting: 10,
    completed: 9,
    concepts: [],
  };
  const { rerender } = render(
    <ReportList
      courses={[course]}
      practice
      encrypted={{
        "College/course": {
          reporting: 6,
          completed: 2,
          locked: false,
          published_at: null,
          incomplete: false,
        },
      }}
    />,
  );
  expect(screen.getByText("2 of 6")).toBeInTheDocument();
  expect(screen.getByText("9 of 10 finished practice")).toBeInTheDocument();
  rerender(
    <ReportList
      courses={[course]}
      practice
      encrypted={{
        "College/course": {
          reporting: null,
          completed: null,
          locked: true,
          published_at: null,
          incomplete: false,
        },
      }}
    />,
  );
  expect(screen.getByText(/restore the original trainer key/)).toBeInTheDocument();
  expect(screen.queryByText("2 of 6")).not.toBeInTheDocument();
});

it("shows the public key with a working copy button before any sync", async () => {
  const user = userEvent.setup();
  const copy = vi.fn(() => Promise.resolve());
  const key = "age1" + "q".repeat(58);
  render(<PublicKey id={42} recipient={key} pending={false} retry={() => undefined} copy={copy} />);
  expect(screen.getByText(key)).toBeInTheDocument();
  expect(screen.getByText(/GitHub ID 42/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Copy" }));
  expect(copy).toHaveBeenCalledWith(key);
  expect(await screen.findByText("Copied.")).toBeInTheDocument();
});

it("explains a failed copy and a locked password store", async () => {
  const user = userEvent.setup();
  const retry = vi.fn();
  const { rerender } = render(
    <PublicKey
      id={42}
      recipient="age1key"
      pending={false}
      retry={retry}
      copy={() => Promise.reject(new Error("denied"))}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Copy" }));
  expect(await screen.findByText(/Could not copy/)).toBeInTheDocument();
  rerender(<PublicKey id={42} recipient={null} pending={false} retry={retry} />);
  expect(screen.getByRole("alert")).toHaveTextContent(/password store/);
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalled();
  rerender(<PublicKey id={42} recipient={null} pending retry={retry} />);
  expect(screen.getByRole("status")).toHaveTextContent("Preparing your key…");
});
