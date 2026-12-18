import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { axe } from "vitest-axe";
import { expect, it } from "vitest";
import { Select } from "./Select";

function Fruit({ disabled = false }: { disabled?: boolean }) {
  const [value, setValue] = useState("apple");
  return (
    <>
      <label htmlFor="fruit">Fruit</label>
      <Select
        id="fruit"
        value={value}
        onChange={setValue}
        disabled={disabled}
        options={[
          { value: "apple", label: "Apple" },
          { value: "banana", label: "Banana" },
          { value: "cherry", label: "Cherry" },
        ]}
      />
      <output>{value}</output>
    </>
  );
}

it("opens with the mouse, marks the choice and closes on pick or outside click", async () => {
  const user = userEvent.setup();
  const { container } = render(<Fruit />);
  const box = screen.getByRole("combobox", { name: "Fruit" });
  expect(box).toHaveTextContent("Apple");
  expect(box).toHaveAttribute("aria-expanded", "false");
  await user.click(box);
  expect(screen.getByRole("option", { name: "Apple" })).toHaveAttribute("aria-selected", "true");
  expect((await axe(container)).violations).toEqual([]);
  await user.click(screen.getByRole("option", { name: "Cherry" }));
  expect(container.querySelector("output")).toHaveTextContent("cherry");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  await user.click(box);
  await user.click(document.body);
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it("works from the keyboard like a native select", async () => {
  const user = userEvent.setup();
  const { container } = render(<Fruit />);
  const out = () => container.querySelector("output")?.textContent;
  await user.tab();
  expect(screen.getByRole("combobox", { name: "Fruit" })).toHaveFocus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("listbox")).toBeInTheDocument();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(out()).toBe("banana");
  await user.keyboard("{ArrowDown}{End}{Escape}");
  expect(out()).toBe("banana");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  await user.keyboard("c");
  expect(out()).toBe("cherry");
  await user.keyboard(" {Home} ");
  expect(out()).toBe("apple");
});

it("does nothing when disabled", async () => {
  const user = userEvent.setup();
  render(<Fruit disabled />);
  await user.click(screen.getByRole("combobox", { name: "Fruit" }));
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});
