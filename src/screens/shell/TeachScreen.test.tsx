import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect, vi } from "vitest";
import { PublicKey } from "./TeachScreen";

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
