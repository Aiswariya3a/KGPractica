import { Link } from "react-router";
import { describeError } from "../../app/errors";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";
import { useOutline } from "./useOutline";

/** Ordered modules (DESIGN §4). Locking by prerequisites arrives with progression (Phase 7). */
export function LearningPathScreen({ contentId }: { contentId: string }) {
  const outline = useOutline(contentId);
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
  return (
    <>
      <h1>Learning path</h1>
      <ol className="module-list">
        {modules.map((m, i) => (
          <li key={m.id} className="card">
            <h2>
              <span className="muted">Module {i + 1}: </span>
              {m.title}
            </h2>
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
                Open lesson<span className="visually-hidden">: {m.title}</span>
              </Link>
              {m.activity_count > 0 && (
                <Link className="btn btn-secondary" to={`/practice/${m.id}`}>
                  Practice<span className="visually-hidden">: {m.title}</span>
                </Link>
              )}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
