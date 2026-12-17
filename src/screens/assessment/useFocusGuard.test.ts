import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { mockCommands } from "../../test/ipc";
import { useFocusGuard } from "./useFocusGuard";
it("covers questions, blocks transfers without logging content and releases controls on exit", async () => {
  const events: unknown[] = [];
  mockCommands({
    record_focus: (args) => {
      events.push(args.event);
      return true;
    },
  });
  const hook = renderHook(() => useFocusGuard("demo", "first", 9));
  await waitFor(() => expect(hook.result.current.mode).toBe("Encrypted review"));
  act(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("blur"));
  });
  expect(hook.result.current.away).toBe(true);
  act(() => {
    window.dispatchEvent(new Event("focus"));
    expect(window.dispatchEvent(new Event("paste", { cancelable: true }))).toBe(false);
  });
  expect(hook.result.current.count).toBe(2);
  hook.unmount();
  expect(window.dispatchEvent(new Event("paste", { cancelable: true }))).toBe(true);
  await waitFor(() =>
    expect(events).toEqual(["entered", "away", "returned", "clipboard", "leaving"]),
  );
});
