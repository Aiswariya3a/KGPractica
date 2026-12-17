import { routes } from "../../app/routes";
import type { CourseProgress } from "../../ipc/bindings/CourseProgress";

/** Practice progress is authoritative. Reading is recommended, never a gate. */
export function recommendation(progress: CourseProgress) {
  const next = progress.next;
  if (next.kind === "done") return null;
  const moduleId = next.module_id;
  if (next.kind === "assessment")
    return {
      kind: "checkpoint",
      moduleId,
      to: routes.quiz(moduleId),
      label: "Go to the checkpoint",
      text: "Next: take the checkpoint for",
      title: next.title,
    } as const;
  const started = progress.modules.find((m) => m.module_id === moduleId)?.started;
  if (next.number === 1 && !started)
    return {
      kind: "lesson",
      moduleId,
      to: routes.lesson(moduleId),
      label: "Start lesson",
      text: "Start with the lesson on",
      title: next.title,
    } as const;
  return {
    kind: "practice",
    moduleId,
    to: routes.level(moduleId, next.activity_id),
    label: "Continue",
    text: "Next: level " + next.number + " of",
    title: next.title,
  } as const;
}
