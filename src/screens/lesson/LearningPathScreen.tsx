import { Link } from "react-router";
import { describeError } from "../../app/errors";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";
import { useOutline } from "./useOutline";
import { useCourseProgress } from "../progress/useCourseProgress";
import type { ModuleProgress } from "../../ipc/bindings/ModuleProgress";
import { StatusBadge } from "../../ui/components/StatusBadge";

/** A module's state in words, never colour alone (DESIGN §2). */
function ModuleState({ p }: { p: ModuleProgress | undefined }) {
  if (!p) return null;
  return (
    <div className="module-state">
      <p className="btn-row">
        {p.mastered ? (
          <StatusBadge tone="success">Mastered</StatusBadge>
        ) : p.complete ? (
          <StatusBadge tone="success">Complete</StatusBadge>
        ) : !p.unlocked ? (
          <StatusBadge tone="neutral">Locked</StatusBadge>
        ) : p.started ? (
          <StatusBadge tone="info">In progress</StatusBadge>
        ) : (
          <StatusBadge tone="info">Ready to start</StatusBadge>
        )}
        {p.required_total > 0 && (
          <span className="muted">
            {p.required_passed} of {p.required_total} required{" "}
            {p.required_total === 1 ? "activity" : "activities"} passed
          </span>
        )}
        {p.has_assessment && (
          <span className="muted">
            · Assessment:{" "}
            {p.best_assessment_percent === null
              ? "not taken"
              : `best ${String(p.best_assessment_percent)}%`}{" "}
            (needs {p.minimum_assessment_percent}%)
          </span>
        )}
      </p>
      {!p.unlocked && (
        <p className="muted">Unlocks when you complete: {p.waiting_for.join(", ")}.</p>
      )}
    </div>
  );
}

/** Ordered modules (DESIGN §4). Locking by prerequisites arrives with progression (Phase 7). */
export function LearningPathScreen({ contentId }: { contentId: string }) {
  const outline = useOutline(contentId);
  const progress = useCourseProgress(contentId);
  if (outline.isPending) return <StateView kind="loading" title="Loading the learning path…" />;
  if (outline.isError) {
    return (
      <StateView
        kind="error"
        title="The learning path could not be loaded"
        actions={<Button onClick={() => void outline.refetch()}>Try again</Button>}
      >
        <p>{describeError(outline.error)}</p>
      </StateView>
    );
  }
  const { modules } = outline.data;
  const titles = new Map(modules.map((m) => [m.id, m.title]));
  if (modules.length === 0) {
    return <StateView kind="empty" title="This course has no modules yet" />;
  }
  const progressById = new Map((progress.data?.modules ?? []).map((p) => [p.module_id, p]));
  return (
    <>
      <h1>Learning path</h1>
      {progress.isError && (
        <p role="alert">Progress could not be loaded: {describeError(progress.error)}</p>
      )}
      <ol className="module-list">
        {modules.map((m, i) => (
          <li key={m.id} className="card">
            <h2>
              <span className="muted">Module {i + 1}: </span>
              {m.title}
            </h2>
            <ModuleState p={progressById.get(m.id)} />
            <p>{m.description}</p>
            <p className="muted">
              About {m.estimated_minutes} minutes · {m.difficulty} · {m.activity_count} practice{" "}
              {m.activity_count === 1 ? "activity" : "activities"}
            </p>
            {m.prerequisites.length > 0 && (
              <p className="muted">
                Builds on: {m.prerequisites.map((p) => titles.get(p) ?? p).join(", ")}
              </p>
            )}
            {m.learning_objectives.length > 0 && (
              <details>
                <summary>What you will learn</summary>
                <ul>
                  {m.learning_objectives.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
              </details>
            )}
            <div className="btn-row">
              <Link className="btn btn-primary" to={`/lesson/${m.id}`}>
                {progressById.get(m.id)?.unlocked === false ? "Preview lesson" : "Open lesson"}
                <span className="visually-hidden">: {m.title}</span>
              </Link>
              {progressById.get(m.id)?.unlocked !== false && m.activity_count > 0 && (
                <Link className="btn btn-secondary" to={`/practice/${m.id}`}>
                  Practice<span className="visually-hidden">: {m.title}</span>
                </Link>
              )}
              {progressById.get(m.id)?.unlocked !== false &&
                progressById.get(m.id)?.has_assessment && (
                  <Link className="btn btn-secondary" to={`/assessment/${m.id}`}>
                    Assessment<span className="visually-hidden">: {m.title}</span>
                  </Link>
                )}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
