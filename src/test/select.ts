import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** Picks an option in a `Select` dropdown, as a person would: open it, then click the option. */
export async function chooseOption(
  combobox: string,
  option: string,
  user: ReturnType<typeof userEvent.setup> | typeof userEvent = userEvent,
) {
  await user.click(screen.getByRole("combobox", { name: combobox }));
  await user.click(screen.getByRole("option", { name: option }));
}
