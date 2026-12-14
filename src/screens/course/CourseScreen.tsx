import { Link } from "react-router";
import { describeError } from "../../app/errors";
import { routes } from "../../app/routes";
import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import type { ModuleProgress } from "../../ipc/bindings/ModuleProgress";
import type { ModuleSummary } from "../../ipc/bindings/ModuleSummary";
import type { NextStep } from "../../ipc/bindings/NextStep";
import { Button } from "../../ui/components/Button";
import { CourseCover } from "../../ui/components/CourseCover";
import { ProgressBar } from "../../ui/components/ProgressBar";
import { StateView } from "../../ui/components/StateView";
import { StatusBadge } from "../../ui/components/StatusBadge";
import {
  ArrowRightIcon,
  BookIcon,
  CheckCircleIcon,
  CheckIcon,
  CircleIcon,
  ClockIcon,
  LayersIcon,
  LockIcon,
  PencilIcon,
  QuizIcon,
  SignalIcon,
} from "../../ui/icons";
import { useOutline } from "../lesson/useOutline";
import { coursePercent, duration, modulePercent } from "../progress/coursePercent";
import { useCourseOutcome } from "../progress/SkillsScreen";
import { useCourseProgress } from "../progress/useCourseProgress";
import { useProject } from "../project/ProjectScreen";

/** A module's state in words, never colour alone (DESIGN §2). */
function ModuleState({ p }: { p: ModuleProgress }) {
  if (p.mastered) return <StatusBadge tone="success">Mastered</StatusBadge>;
  if (p.complete) return <StatusBadge tone="success">Complete</StatusBadge>;
  if (!p.unlocked) return <StatusBadge tone="neutral">Locked</StatusBadge>;
  if (p.started) return <StatusBadge tone="info">In progress</StatusBadge>;
  return <StatusBadge tone="info">Ready to start</StatusBadge>;
}

function resumeLink(next: NextStep): { to: string; label: string } {
  switch (next.kind) {
    case "lesson":
      return { to: routes.lesson(next.module_id), label: "Start learning" };
    case "practice":
      return { to: routes.practice(next.module_id), label: "Resume" };
    case "assessment":
      return { to: routes.quiz(next.module_id), label: "Resume" };
    case "done":
      return { to: routes.home, label: "Back to home" };
  }
}

function ItemRow({
  to,
  icon,
  title,
  detail,
  done,
  locked,
  name,
}: {
  to: string;
  icon: React.ReactNode;
  title: string;
  detail: string;
  done: boolean;
  locked: boolean;
  name: string;
}) {
  const status = locked ? (
    <span className="item-status muted">
      <LockIcon />
      <span className="visually-hidden">, locked</span>
    </span>
  ) : done ? (
    <span className="item-status tone-success">
      <CheckCircleIcon />
      <span className="visually-hidden">, done</span>
    </span>
  ) : (
    <span className="item-status muted">
      <CircleIcon />
      <span className="visually-hidden">, not done yet</span>
    </span>
  );
  const body = (
    <>
      <span className="item-icon">{icon}</span>
      <span className="item-text">
        <span className="item-title">
          {title}
          <span className="visually-hidden">: {name}</span>
        </span>
        <span className="item-detail">{detail}</span>
      </span>
      {status}
    </>
  );
  return (
    <li>
      {locked ? (
        <span className="module-item is-locked">{body}</span>
      ) : (
        <Link className="module-item" to={to}>
          {body}
        </Link>
      )}
    </li>
  );
}

function ModuleCard({
  module: m,
  index,
  progress: p,
  titles,
  unit = "Module",
}: {
  unit?: "Module" | "Milestone";
  module: ModuleSummary;
  index: number;
  progress: ModuleProgress | undefined;
  titles: Map<string, string>;
}) {
  const locked = p?.unlocked === false;
  const percent = p ? modulePercent(p) : 0;
  return (
    <li className={`module-card${locked ? " is-locked" : ""}`}>
      <div className="module-card-head">
        <span className={`module-number${p?.complete ? " is-done" : ""}`} aria-hidden="true">
          {p?.complete ? <CheckIcon /> : index + 1}
        </span>
        <div className="module-card-title">
          <p className="eyebrow">
            {unit} {index + 1}
          </p>
          <h3>{m.title}</h3>
          <p className="module-meta muted">
            <ClockIcon /> {duration(m.estimated_minutes)}
            <span aria-hidden="true">·</span>
            {m.activity_count} practice {m.activity_count === 1 ? "activity" : "activities"}
          </p>
        </div>
        <div className="module-card-state">{p && <ModuleState p={p} />}</div>
      </div>
      <p className="module-description">{m.description}</p>
      {p && !locked && p.started && (
        <ProgressBar percent={percent} label={`${m.title} progress`} size="sm" />
      )}
      {locked && p && (
        <p className="lock-note">
          <LockIcon /> Unlocks when you complete: {p.waiting_for.join(", ")}.
        </p>
      )}
      {m.prerequisites.length > 0 && (
        <p className="muted module-prereq">
          Builds on: {m.prerequisites.map((id) => titles.get(id) ?? id).join(", ")}
        </p>
      )}
      <ul className="module-items">
        <ItemRow
          to={routes.lesson(m.id)}
          icon={<BookIcon />}
          title={locked ? "Preview lesson" : "Lesson"}
          detail="Read and try the examples"
          done={p?.complete ?? false}
          locked={false}
          name={m.title}
        />
        {m.activity_count > 0 && (
          <ItemRow
            to={routes.practice(m.id)}
            icon={<PencilIcon />}
            title="Practice"
            detail={
              p
                ? `${String(p.activities_passed)} of ${String(p.activities_total)} passed` +
                  (p.required_total > 0
                    ? ` · ${String(p.required_passed)} of ${String(p.required_total)} required ${p.required_total === 1 ? "activity" : "activities"} passed`
                    : "")
                : `${String(m.activity_count)} activities`
            }
            done={p ? p.required_total > 0 && p.required_passed >= p.required_total : false}
            locked={locked}
            name={m.title}
          />
        )}
        {p?.has_assessment && (
          <ItemRow
            to={routes.quiz(m.id)}
            icon={<QuizIcon />}
            title="Checkpoint"
            detail={
              p.best_assessment_percent === null
                ? `Not taken · pass mark ${String(p.minimum_assessment_percent)}%`
                : `Best ${String(p.best_assessment_percent)}% · pass mark ${String(p.minimum_assessment_percent)}%`
            }
            done={
              p.best_assessment_percent !== null &&
              p.best_assessment_percent >= p.minimum_assessment_percent
            }
            locked={locked}
            name={m.title}
          />
        )}
      </ul>
      {m.learning_objectives.length > 0 && (
        <details className="objectives">
          <summary>What you will learn</summary>
          <ul>
            {m.learning_objectives.map((o) => (
              <li key={o}>
                <CheckIcon /> {o}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/** Course overview (DESIGN §4): a banner, then every module as a card with its steps. */
export function CourseScreen({ course }: { course: InstalledCourse }) {
  const outline = useOutline(course.content_id);
  const progress = useCourseProgress(course.content_id);
  const goal = useCourseOutcome(course.content_id);
  const project = useProject(course.content_id);
  // A project course (ADR-0022) leads with what the learner is building.
  const building = project.data?.is_course ? project.data : null;
  const nextStep = building?.steps.find((s) => !s.passed);
  if (outline.isPending) return <StateView kind="loading" title="Loading the course…" />;
  if (outline.isError) {
    return (
      <StateView
        kind="error"
        title="The course could not be loaded"
        actions={<Button onClick={() => void outline.refetch()}>Try again</Button>}
      >
        <p>{describeError(outline.error)}</p>
      </StateView>
    );
  }
  const { modules } = outline.data;
  if (modules.length === 0) {
    return <StateView kind="empty" title="This course has no modules yet" />;
  }
  const titles = new Map(modules.map((m) => [m.id, m.title]));
  const byId = new Map((progress.data?.modules ?? []).map((p) => [p.module_id, p]));
  const minutes = modules.reduce((sum, m) => sum + m.estimated_minutes, 0);
  const levels = [...new Set(modules.map((m) => m.difficulty))];
  const resume = progress.data ? resumeLink(progress.data.next) : null;

  return (
    <div className="course-page">
      <section className="course-banner" aria-labelledby="course-title">
        <CourseCover id={course.content_id} title={course.title} className="banner-cover" />
        <div className="course-banner-inner">
          <nav aria-label="Breadcrumb" className="breadcrumbs">
            <Link to={routes.home}>Home</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Course</span>
          </nav>
          <h1 id="course-title">{course.title}</h1>
          {outline.data.description && (
            <p className="course-description">{outline.data.description}</p>
          )}
          <ul className="course-facts">
            <li>
              <LayersIcon /> {modules.length} {modules.length === 1 ? "module" : "modules"}
            </li>
            <li>
              <ClockIcon /> {duration(minutes)}
            </li>
            {levels.length === 1 && levels[0] && (
              <li>
                <SignalIcon /> {levels[0].charAt(0).toUpperCase() + levels[0].slice(1)}
              </li>
            )}
            <li>Version {course.content_version}</li>
          </ul>
          {progress.data && (
            <div className="banner-progress">
              <ProgressBar percent={coursePercent(progress.data)} label="Course progress" />
              {resume && (
                <Link className="btn btn-on-banner btn-lg" to={resume.to}>
                  {resume.label}
                  <ArrowRightIcon />
                </Link>
              )}
            </div>
          )}
        </div>
      </section>

      <div className="page">
        {progress.isError && (
          <p role="alert">Progress could not be loaded: {describeError(progress.error)}</p>
        )}
        {building && (
          <section className="card goal-card" aria-labelledby="building-title">
            <p className="eyebrow" id="building-title">
              You are building
            </p>
            <h2 className="goal-text">{building.title}</h2>
            <p>{building.summary}</p>
            <ProgressBar
              label="Project steps done"
              percent={
                building.steps.length === 0
                  ? 0
                  : (100 * building.steps_passed) / building.steps.length
              }
              text={`${String(building.steps_passed)} of ${String(building.steps.length)} steps done`}
            />
            <p className="btn-row">
              {nextStep?.unlocked && (
                <Link
                  className="btn btn-primary"
                  to={routes.practice(nextStep.module_id, nextStep.activity_id)}
                >
                  {nextStep.step === 1
                    ? "Start step 1"
                    : `Continue with step ${String(nextStep.step)}`}
                  <ArrowRightIcon />
                </Link>
              )}
              <Link to={routes.project}>See all steps and your files</Link>
            </p>
          </section>
        )}
        {goal.data?.outcome && goal.data.skills.length > 0 && (
          <section className="card goal-card" aria-labelledby="goal-title">
            <p className="eyebrow" id="goal-title">
              By the end, you will be able to
            </p>
            <p className="goal-text">{goal.data.outcome}</p>
            <p className="muted">
              {goal.data.skills_can_do} of {goal.data.skills.length} skills you can do so far.{" "}
              <Link to={routes.skills}>See my skills</Link>
            </p>
          </section>
        )}
        <h2 className="section-title">{building ? "Milestones" : "Course content"}</h2>
        <ol className="module-list">
          {modules.map((m, i) => (
            <ModuleCard
              key={m.id}
              module={m}
              index={i}
              progress={byId.get(m.id)}
              titles={titles}
              unit={building ? "Milestone" : "Module"}
            />
          ))}
        </ol>
      </div>
    </div>
  );
}
