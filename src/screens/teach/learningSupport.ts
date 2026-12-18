import type { Gradebook } from "../../ipc/bindings/Gradebook";
import type { StudentRow } from "../../ipc/bindings/StudentRow";

export interface PracticePattern {
  moduleId: string;
  activityId: string;
  attempts: number;
}

export interface SubmittedConcept {
  id: string;
  title: string;
  passed: number;
  unpassed: number;
}

/** Course-author metadata + the student's readable, current-version submitted results.
 * These are submitted task outcomes, not independent-attempt or misconception diagnoses. */
export function submittedConcepts(student: StudentRow, book?: Gradebook) {
  if (student.data !== "full" || !book?.version || student.content_version !== book.version)
    return [];
  const modules = new Map(
    book.modules.map((m) => [m.id, new Map(m.activities.map((a) => [a.id, a]))]),
  );
  const seen = new Set<string>();
  const bySkill = new Map<string, SubmittedConcept>();
  for (const module of student.modules) {
    for (const a of module.activities) {
      const meta = modules.get(module.module_id)?.get(a.activity_id);
      if (
        !meta?.skill_id ||
        !meta.skill_title ||
        a.attempts < 1 ||
        a.best_percent === null ||
        !Number.isFinite(a.best_percent)
      )
        continue;
      const key = JSON.stringify([module.module_id, a.activity_id]);
      if (seen.has(key)) continue;
      seen.add(key);
      const group = bySkill.get(meta.skill_id) ?? {
        id: meta.skill_id,
        title: meta.skill_title,
        passed: 0,
        unpassed: 0,
      };
      if (a.passed) group.passed++;
      else group.unpassed++;
      bySkill.set(meta.skill_id, group);
    }
  }
  return [...bySkill.values()].sort(
    (a, b) => b.unpassed - a.unpassed || b.passed - a.passed || a.title.localeCompare(b.title),
  );
}

/** Observed submission patterns. Never infer a learner's pace, motivation or ability from them. */
export function practicePatterns(student: StudentRow, book?: Gradebook) {
  const needsPractice: PracticePattern[] = [];
  const persisted: PracticePattern[] = [];
  if (student.data !== "full") return { needsPractice, persisted };
  if (book?.version && student.content_version !== book.version)
    return { needsPractice, persisted };
  for (const module of student.modules) {
    for (const activity of module.activities) {
      if (activity.attempts < 2) continue;
      const pattern = {
        moduleId: module.module_id,
        activityId: activity.activity_id,
        attempts: activity.attempts,
      };
      (activity.passed ? persisted : needsPractice).push(pattern);
    }
  }
  const byAttempts = (a: PracticePattern, b: PracticePattern) => b.attempts - a.attempts;
  return { needsPractice: needsPractice.sort(byAttempts), persisted: persisted.sort(byAttempts) };
}
