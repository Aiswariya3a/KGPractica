import { useEffect, useState } from "react";
import { recordFocus } from "../../ipc/commands";
export function useFocusGuard(contentId: string, moduleId: string, id: number) {
  const [away, setAway] = useState(false),
    [count, setCount] = useState(0),
    [message, setMessage] = useState(""),
    [mode, setMode] = useState("Checking review status");
  useEffect(() => {
    let outside = false,
      live = true,
      failed = false,
      last = -Infinity;
    function report(action: string) {
      void recordFocus(contentId, moduleId, id, action)
        .then((ok) => {
          if (live && !failed) setMode(ok ? "Encrypted review" : "Local only");
        })
        .catch(() => {
          failed = true;
          if (live) setMode("Review log unavailable");
        });
    }
    function change(next: boolean) {
      if (outside === next) return;
      outside = next;
      setAway(next);
      if (next) setCount((n) => n + 1);
      setMessage(next ? "" : "· Welcome back");
      report(next ? "away" : "returned");
    }
    const blur = () => change(true),
      focus = () => change(document.hidden),
      visibility = () => change(document.hidden || !document.hasFocus());
    function block(e: Event) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (performance.now() - last < 800) return;
      last = performance.now();
      setMessage("· Transfer blocked");
      setCount((n) => n + 1);
      report(e.type === "drop" ? "drop" : "clipboard");
    }
    const events = ["copy", "cut", "paste", "drop"];
    report("entered");
    window.addEventListener("blur", blur);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", visibility);
    events.forEach((key) => window.addEventListener(key, block, true));
    return () => {
      live = false;
      report("leaving");
      window.removeEventListener("blur", blur);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", visibility);
      events.forEach((key) => window.removeEventListener(key, block, true));
    };
  }, [contentId, moduleId, id]);
  return { away, count, message, mode };
}
