import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { describeError } from "../../app/errors";
import { routes } from "../../app/routes";
import type { AppError } from "../../ipc/bindings/AppError";
import type { CourseOutcome } from "../../ipc/bindings/CourseOutcome";
import type { SkillProgress } from "../../ipc/bindings/SkillProgress";
import type { SkillState } from "../../ipc/bindings/SkillState";
import { getCourseOutcome } from "../../ipc/commands";
import { ProgressBar } from "../../ui/components/ProgressBar";
import { StatusBadge, type Tone } from "../../ui/components/StatusBadge";
import { StateView } from "../../ui/components/StateView";

/** Under ["course-progress"], so finishing an activity or checkpoint refreshes it too. */
export function useCourseOutcome(contentId: string) {
  return useQuery<CourseOutcome, AppError>({
    queryKey: ["course-progress", contentId, "outcome"],
    queryFn: () => getCourseOutcome(contentId),
  });
}

const STATE: Record<SkillState, { label: string; tone: Tone }> = {
  can_do: { label: "Can do", tone: "success" },
  practising: { label: "Practising", tone: "info" },
  not_started: { label: "Not started", tone: "neutral" },
};

/**
 * My skills (ADR-0020): the course outcome, each skill with where it is taught and whether the
 * learner can do it yet, the checkpoints, and a summary to submit once the course is complete.
 * "Can do" comes only from passed checkpoints, worked out by the app.
 */
export function SkillsScreen({ contentId }: { contentId: string }) {
  const outcome = useCourseOutcome(contentId);
  if (outcome.isPending) return <StateView kind="loading" title="Loading your skills…" />;
  if (outcome.isError) {
    return (
      <StateView kind="error" title="Your skills could not be loaded">
        <p>{describeError(outcome.error)}</p>
      </StateView>
    );
  }
  const o = outcome.data;
  if (!o.outcome || o.skills.length === 0) {
    return (
      <>
        <h1>My skills</h1>
        <StateView kind="empty" title="This course hasn't listed its skills yet">
          <p>
            Your progress is still saved. See <Link to={routes.course}>the course</Link> for what
            each module teaches.
          </p>
        </StateView>
      </>
    );
  }
  const total = o.skills.length;
  return (
    <>
      <h1>My skills</h1>
      <section className="card goal-card" aria-labelledby="goal-title">
        <p className="goal-lead" id="goal-title">
          Your goal in {o.title}
        </p>
        <p className="goal-text">{o.outcome}</p>
        <ProgressBar
          label="Skills you can do"
          percent={(100 * o.skills_can_do) / total}
          text={`${o.skills_can_do} of ${total} skills you can do`}
        />
        <p className="muted">
          A skill becomes <strong>Can do</strong> when you pass the checkpoint of every module that
          teaches it.
        </p>
      </section>

      {o.course_complete && (
        <section className="card complete-card" aria-labelledby="complete-title">
          <h2 id="complete-title">You finished {o.title}</h2>
          <ul className="summary-facts">
            <li>
              <strong>
                {o.skills_can_do} of {total}
              </strong>{" "}
              skills you can do
            </li>
            <li>
              <strong>
                {o.checkpoints.filter((c) => c.passed).length} of {o.checkpoints.length}
              </strong>{" "}
              checkpoints passed
            </li>
            <li>
              <strong>
                {o.modules_complete} of {o.modules_total}
              </strong>{" "}
              modules complete
            </li>
            {o.project && (
              <li>
                <strong>{o.project.title}</strong> project finished
              </li>
            )}
          </ul>
        </section>
      )}

      <SkillList skills={o.skills} />

      {o.checkpoints.length > 0 && (
        <section aria-labelledby="checkpoints-title">
          <h2 id="checkpoints-title" className="section-title">
            Checkpoints
          </h2>
          <div className="table-wrap">
            <table className="checkpoint-table">
              <thead>
                <tr>
                  <th scope="col">Module</th>
                  <th scope="col">Best score</th>
                  <th scope="col">Needed</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                {o.checkpoints.map((c) => (
                  <tr key={c.module_id}>
                    <th scope="row">
                      <Link to={routes.quiz(c.module_id)}>{c.title}</Link>
                    </th>
                    <td>{c.best_percent === null ? "Not taken" : `${c.best_percent}%`}</td>
                    <td>{c.needed_percent}%</td>
                    <td>
                      {c.passed ? (
                        <StatusBadge tone="success">Passed</StatusBadge>
                      ) : (
                        <StatusBadge tone="neutral">Not yet</StatusBadge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

type Filter = "all" | SkillProgress["state"];

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "can_do", label: "Can do" },
  { key: "practising", label: "Practising" },
  { key: "not_started", label: "Not started" },
];

/**
 * Skills grouped by the module that first teaches them, with a filter, so a course with hundreds
 * of skills stays readable. Small courses open every group.
 */
function SkillList({ skills }: { skills: SkillProgress[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const groups = new Map<string, { title: string; skills: SkillProgress[] }>();
  for (const s of skills) {
    const first = s.modules[0];
    const key = first?.module_id ?? "";
    const group = groups.get(key) ?? { title: first?.title ?? "Other skills", skills: [] };
    group.skills.push(s);
    groups.set(key, group);
  }
  const count = (f: Filter) =>
    f === "all" ? skills.length : skills.filter((s) => s.state === f).length;
  const openAll = skills.length <= 30;

  return (
    <section aria-labelledby="skills-title">
      <h2 id="skills-title" className="section-title">
        Skills
      </h2>
      <div className="skill-filter" role="group" aria-label="Show skills">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className="chip-button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
          >
            {f.label} <span className="muted">{count(f.key)}</span>
          </button>
        ))}
      </div>
      {[...groups.entries()].map(([key, g]) => {
        const shown = g.skills.filter((s) => filter === "all" || s.state === filter);
        if (shown.length === 0) return null;
        const canDo = g.skills.filter((s) => s.state === "can_do").length;
        return (
          <details
            key={key || "other"}
            className="skill-group"
            open={openAll || filter !== "all" || g.skills.some((s) => s.state === "practising")}
          >
            <summary>
              <span className="skill-group-title">{g.title}</span>
              <span className="muted">
                {canDo} of {g.skills.length} can do
              </span>
            </summary>
            <ul className="skill-list">
              {shown.map((s) => (
                <li key={s.id} className={`card skill skill-${s.state}`}>
                  <div className="skill-head">
                    <p className="skill-title">{s.title}</p>
                    <StatusBadge tone={STATE[s.state].tone}>{STATE[s.state].label}</StatusBadge>
                  </div>
                  {s.modules.length > 1 && (
                    <p className="muted">
                      Also taught in{" "}
                      {s.modules.slice(1).map((m, i) => (
                        <span key={m.module_id}>
                          {i > 0 && ", "}
                          <Link to={routes.lesson(m.module_id)}>{m.title}</Link>
                        </span>
                      ))}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </section>
  );
}
