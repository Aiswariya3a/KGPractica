import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { describeError } from "../../app/errors";
import { routes } from "../../app/routes";
import type { AppError } from "../../ipc/bindings/AppError";
import type { CourseOutcome } from "../../ipc/bindings/CourseOutcome";
import type { SkillState } from "../../ipc/bindings/SkillState";
import { getCourseOutcome } from "../../ipc/commands";
import { ProgressBar } from "../../ui/components/ProgressBar";
import { StatusBadge, type Tone } from "../../ui/components/StatusBadge";
import { StateView } from "../../ui/components/StateView";
import { QuickSubmit } from "../submissions/QuickSubmit";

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
          <QuickSubmit
            contentId={contentId}
            prompt="Submit your completion summary so your trainer can see it."
          />
        </section>
      )}

      <section aria-labelledby="skills-title">
        <h2 id="skills-title" className="section-title">
          Skills
        </h2>
        <ul className="skill-list">
          {o.skills.map((s) => (
            <li key={s.id} className={`card skill skill-${s.state}`}>
              <div className="skill-head">
                <p className="skill-title">{s.title}</p>
                <StatusBadge tone={STATE[s.state].tone}>{STATE[s.state].label}</StatusBadge>
              </div>
              {s.modules.length > 0 && (
                <p className="muted">
                  Taught in{" "}
                  {s.modules.map((m, i) => (
                    <span key={m.module_id}>
                      {i > 0 && ", "}
                      <Link to={routes.lesson(m.module_id)}>{m.title}</Link>
                      {m.done && " (checkpoint passed)"}
                    </span>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>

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
