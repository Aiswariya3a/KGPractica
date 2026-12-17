import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockCommands } from "../../test/ipc";
import { AWAY_GRACE_MS, blockedShortcut, useFocusGuard } from "./useFocusGuard";

function setup(lock: (locked: boolean) => unknown = (locked) => locked) {
  const events: unknown[] = [];
  const locks: boolean[] = [];
  mockCommands({
    record_focus: (args) => {
      events.push(args.event);
      return true;
    },
    set_checkpoint_lock: (args) => {
      locks.push(Boolean(args.locked));
      return lock(Boolean(args.locked));
    },
  });
  return { events, locks, hook: renderHook(() => useFocusGuard("demo", "first", 9)) };
}

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
function setFocus(focused: boolean) {
  vi.spyOn(document, "hasFocus").mockReturnValue(focused);
}
const press = (init: KeyboardEventInit) =>
  window.dispatchEvent(new KeyboardEvent("keydown", { cancelable: true, ...init }));

describe("proctored checkpoint", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("locks the window, hides questions while away, blocks transfers and shortcuts, then releases everything", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    setFocus(true);
    const { events, locks, hook } = setup();
    await flush();
    expect(hook.result.current.lock).toBe("locked");
    expect(hook.result.current.mode).toBe("Encrypted review");
    expect(document.documentElement.dataset.checkpoint).toBe("locked");

    setFocus(false);
    act(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("blur"));
    });
    await act(() => vi.advanceTimersByTimeAsync(AWAY_GRACE_MS));
    expect(hook.result.current.away).toBe(true);

    setFocus(true);
    act(() => {
      window.dispatchEvent(new Event("focus"));
      expect(window.dispatchEvent(new Event("paste", { cancelable: true }))).toBe(false);
      expect(window.dispatchEvent(new Event("contextmenu", { cancelable: true }))).toBe(false);
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    act(() => {
      expect(press({ key: "r", ctrlKey: true })).toBe(false);
      expect(press({ key: "a" })).toBe(true);
    });
    expect(hook.result.current.away).toBe(false);
    expect(hook.result.current.count).toBe(3);

    hook.unmount();
    await flush();
    expect(document.documentElement.dataset.checkpoint).toBeUndefined();
    expect(window.dispatchEvent(new Event("paste", { cancelable: true }))).toBe(true);
    expect(press({ key: "r", ctrlKey: true })).toBe(true);
    expect(events).toEqual(["entered", "away", "returned", "clipboard", "shortcut", "leaving"]);
    // Locked on entry, held again on return, released on exit.
    expect(locks).toEqual([true, true, false]);
  });

  it("doesn't count a brief loss of focus, such as the switch to full screen", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    setFocus(false);
    const { events, hook } = setup();
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    setFocus(true);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await act(() => vi.advanceTimersByTimeAsync(AWAY_GRACE_MS * 2));
    expect(hook.result.current.away).toBe(false);
    expect(hook.result.current.count).toBe(0);
    expect(events).toEqual(["entered"]);
  });

  it("carries on, and tells the trainer once, when full screen isn't available", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    setFocus(true);
    const { events, hook } = setup(() => {
      throw new Error("no window");
    });
    await flush();
    expect(hook.result.current.lock).toBe("unavailable");
    setFocus(false);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    await act(() => vi.advanceTimersByTimeAsync(AWAY_GRACE_MS));
    setFocus(true);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await flush();
    expect(events.filter((e) => e === "lock_unavailable")).toHaveLength(1);
    expect(hook.result.current.count).toBe(1);
  });

  it("blocks reload, print, save and developer shortcuts, never typing or Escape", () => {
    const k = (key: string, mods: Partial<KeyboardEvent> = {}) =>
      blockedShortcut({ key, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });
    for (const blocked of [
      k("F5"),
      k("F12"),
      k("r", { ctrlKey: true }),
      k("P", { metaKey: true }),
      k("s", { ctrlKey: true }),
      k("I", { ctrlKey: true, shiftKey: true }),
    ])
      expect(blocked).toBe(true);
    for (const allowed of [
      k("r"),
      k("Escape"),
      k("Tab"),
      k("c", { ctrlKey: true }),
      k("i", { ctrlKey: true }),
    ])
      expect(allowed).toBe(false);
  });
});
