import type { CourseProgress } from "../../ipc/bindings/CourseProgress";
import type { ModuleProgress } from "../../ipc/bindings/ModuleProgress";

/** Steps in a module: each practice activity, plus the checkpoint if there is one. */
function steps(m: ModuleProgress): { done: number; total: number } {
  const passedCheckpoint =
    m.has_assessment &&
    m.best_assessment_percent !== null &&
    m.best_assessment_percent >= m.minimum_assessment_percent;
  return {
    done: m.activities_passed + (passedCheckpoint ? 1 : 0),
    total: m.activities_total + (m.has_assessment ? 1 : 0),
  };
}

/** How far through a module the learner is, 0–100. A complete module is always 100. */
export function modulePercent(m: ModuleProgress): number {
  if (m.complete) return 100;
  const { done, total } = steps(m);
  return total === 0 ? 0 : Math.floor((done / total) * 100);
}

/** How far through the course the learner is, 0–100, counting every activity and checkpoint. */
export function coursePercent(progress: CourseProgress): number {
  let done = 0;
  let total = 0;
  for (const m of progress.modules) {
    const s = steps(m);
    done += m.complete ? s.total : s.done;
    total += s.total;
  }
  if (total === 0) return progress.next.kind === "done" ? 100 : 0;
  return Math.floor((done / total) * 100);
}

/** "About 4 h 30 min" from minutes. */
export function duration(minutes: number): string {
  if (minutes < 60) return `About ${String(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `About ${String(h)} h` : `About ${String(h)} h ${String(m)} min`;
}
