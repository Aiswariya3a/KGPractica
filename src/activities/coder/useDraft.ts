import { useCallback, useEffect, useRef, useState } from "react";
import { useCoderServices } from "./services";

export type DraftStatus = "saved" | "saving" | "unsaved" | "failed";

/** Saves code about a second after the learner stops typing, and on leaving the activity. */
export function useDraft(
  activityId: string,
  delayMs = 800,
  /** Where to save; activity drafts by default. Project files save by path (ADR-0022). */
  saveTo?: (key: string, code: string) => Promise<void>,
) {
  const services = useCoderServices();
  const save = saveTo ?? services.saveDraft;
  const [status, setStatus] = useState<DraftStatus>("saved");
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const code = pending.current;
    if (code === null) return;
    pending.current = null;
    setStatus("saving");
    save(activityId, code).then(
      () => setStatus((s) => (pending.current === null && s === "saving" ? "saved" : s)),
      () => {
        pending.current ??= code;
        setStatus("failed");
      },
    );
  }, [activityId, save]);

  const change = useCallback(
    (code: string) => {
      pending.current = code;
      setStatus("unsaved");
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, delayMs);
    },
    [delayMs, flush],
  );

  useEffect(() => flush, [flush]);

  return { status, change, flush };
}
