import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { describeError } from "../../app/errors";
import { routes } from "../../app/routes";
import type { AppError } from "../../ipc/bindings/AppError";
import type { ProjectStepView } from "../../ipc/bindings/ProjectStepView";
import type { ProjectView } from "../../ipc/bindings/ProjectView";
import { getProject } from "../../ipc/commands";
import { LessonMarkdown } from "../../markdown/LessonMarkdown";
import { ProgressBar } from "../../ui/components/ProgressBar";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { StateView } from "../../ui/components/StateView";
import { ArrowRightIcon } from "../../ui/icons";

/** Under ["course-progress"], so passing a step refreshes it. */
export function useProject(contentId: string) {
  return useQuery<ProjectView | null, AppError>({
    queryKey: ["course-progress", contentId, "project"],
    queryFn: () => getProject(contentId),
  });
}

function StepState({ step, next }: { step: ProjectStepView; next: ProjectStepView | undefined }) {
  if (step.passed) return <StatusBadge tone="success">Done</StatusBadge>;
  if (!step.unlocked) return <StatusBadge tone="neutral">Locked</StatusBadge>;
  if (step === next) return <StatusBadge tone="info">Up next</StatusBadge>;
  return <StatusBadge tone="neutral">Not started</StatusBadge>;
}

/**
 * My project (ADR-0022): what the learner is building, its steps in order (each in the module
 * that teaches its idea), and the code so far. Each step opens in practice, where the learner
 * learns one idea and adds it to the same program.
 */
export function ProjectScreen({ contentId }: { contentId: string }) {
  const project = useProject(contentId);
  if (project.isPending) return <StateView kind="loading" title="Loading your project…" />;
  if (project.isError) {
    return (
      <StateView kind="error" title="Your project could not be loaded">
        <p>{describeError(project.error)}</p>
      </StateView>
    );
  }
  const p = project.data;
  if (!p) {
    return (
      <>
        <h1>My project</h1>
        <StateView kind="empty" title="This course has no project">
          <p>
            Keep going with <Link to={routes.course}>the course</Link>.
          </p>
        </StateView>
      </>
    );
  }
  const total = p.steps.length;
  const finished = total > 0 && p.steps_passed === total;
  const next = p.steps.find((s) => !s.passed);
  return (
    <>
      <h1>My project: {p.title}</h1>
      <section className="card goal-card" aria-labelledby="project-what">
        <p className="eyebrow" id="project-what">
          What you will build
        </p>
        <p className="goal-text">{p.summary}</p>
        <ProgressBar
          label="Project steps done"
          percent={total === 0 ? 0 : (100 * p.steps_passed) / total}
          text={`${String(p.steps_passed)} of ${String(total)} steps done`}
        />
        <p className="muted">
          Each step teaches one idea, then you add it to your program. Your code carries on from one
          step to the next. You need to finish the project to complete the course.
        </p>
        {finished ? (
          <p className="project-finished" role="status">
            You finished your project. Well done!
          </p>
        ) : (
          next?.unlocked && (
            <Link
              className="btn btn-primary"
              to={routes.practice(next.module_id, next.activity_id)}
            >
              {next.step === 1 ? "Start step 1" : `Continue with step ${String(next.step)}`}
              <ArrowRightIcon />
            </Link>
          )
        )}
      </section>

      <h2 className="section-title">Steps</h2>
      <ol className="project-steps">
        {p.steps.map((s) => (
          <li key={s.activity_id} className="project-step-item">
            <span className="step-number" aria-hidden="true">
              {s.step}
            </span>
            <div className="step-body">
              <h3>
                {s.unlocked ? (
                  <Link to={routes.practice(s.module_id, s.activity_id)}>
                    Step {s.step}: {s.title}
                  </Link>
                ) : (
                  <>
                    Step {s.step}: {s.title}
                  </>
                )}
              </h3>
              <p className="muted">
                {s.unlocked ? `Learn it in ${s.module_title}.` : `Unlocks with ${s.module_title}.`}
              </p>
            </div>
            <StepState step={s} next={next} />
          </li>
        ))}
      </ol>

      {p.result && (
        <section className="card" aria-labelledby="project-result">
          <h2 id="project-result">When it&apos;s finished</h2>
          <LessonMarkdown markdown={p.result} />
        </section>
      )}

      {p.files.length > 0 && (
        <section className="card" aria-labelledby="project-code">
          <h2 id="project-code">Your files so far</h2>
          {p.files.map((f) => (
            <details key={f.path} className="project-file" open={f.path === p.entry}>
              <summary>
                {f.path}
                {f.path === p.entry && <span className="muted"> (runs)</span>}
              </summary>
              {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- long code scrolls; focusable for keyboard users (WCAG 2.1.1) */}
              <pre className="project-code" tabIndex={0} aria-label={`Contents of ${f.path}`}>
                <code>{f.content}</code>
              </pre>
            </details>
          ))}
        </section>
      )}
    </>
  );
}
