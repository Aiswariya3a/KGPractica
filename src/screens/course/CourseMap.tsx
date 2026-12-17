import { useState } from "react";
import { Link } from "react-router";
import { routes } from "../../app/routes";
import type { PathModule } from "../../ipc/bindings/PathModule";

export function CourseMap({ modules }: { modules: PathModule[] }) {
  const [selected, select] = useState(() =>
    Math.max(
      0,
      modules.findIndex((m) => m.unlocked && !m.complete),
    ),
  );
  const index = Math.min(selected, modules.length - 1),
    item = modules[index];
  if (!item) return null;
  const start = Math.max(0, Math.min(index - 2, modules.length - 5));
  return (
    <section className="atlas" aria-label="Interactive course map">
      <div className="atlas-info" aria-live="polite">
        <span className="eyeline">
          Module {index + 1} / {modules.length} ·{" "}
          {item.complete ? "Complete" : item.unlocked ? "Available" : "Locked"}
        </span>
        <strong className="atlas-title">{item.title}</strong>
        <p>
          {item.estimated_minutes} min · {item.levels.length}{" "}
          {item.levels.length === 1 ? "level" : "levels"}
          {item.checkpoint ? " · Checkpoint" : ""}
        </p>
        {item.unlocked ? (
          <Link className="btn" to={routes.lesson(item.module_id)}>
            Read lesson →
          </Link>
        ) : (
          <p>Finish {item.waiting_for.join(", ") || "earlier modules"} to unlock.</p>
        )}
      </div>
      <div className="atlas-board">
        <div className="terrain">
          {modules.slice(start, start + 5).map((m, i) => (
            <button
              type="button"
              aria-label={"Inspect " + m.title}
              key={m.module_id}
              aria-pressed={index === i + start}
              onClick={() => select(i + start)}
              style={{ transform: "translateY(" + ([12, -12, 2, -17, 7][i] ?? 0) + "px)" }}
            >
              <span className="tile" />
              <strong>{m.complete ? "✓" : String(start + i + 1).padStart(2, "0")}</strong>
            </button>
          ))}
        </div>
        <div className="atlas-tools">
          <button
            type="button"
            disabled={!index}
            onClick={() => select(index - 1)}
            aria-label="Previous module"
          >
            ←
          </button>

          <button
            type="button"
            disabled={index === modules.length - 1}
            onClick={() => select(index + 1)}
            aria-label="Next module"
          >
            →
          </button>
        </div>
      </div>
    </section>
  );
}
