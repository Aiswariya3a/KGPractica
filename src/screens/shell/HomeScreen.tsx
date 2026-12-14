import { useQuery } from "@tanstack/react-query";
import { getAppUpdateStatus } from "../../ipc/commands";
import { APP_UPDATE_KEY } from "./AppUpdates";
import { Link } from "react-router";
import { describeError } from "../../app/errors";
import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import type { NextStep } from "../../ipc/bindings/NextStep";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { useCourseProgress } from "../progress/useCourseProgress";
import { IntegrityBanner } from "../progress/IntegrityNotices";

function Continue({ next }: { next: NextStep }) {
  switch (next.kind) {
    case "lesson":
      return (
        <>
          <p>
            Next: start <strong>{next.title}</strong> with its lesson.
          </p>
          <Link className="btn btn-primary" to={`/lesson/${next.module_id}`}>
            Open the lesson
          </Link>
        </>
      );
    case "practice":
      return (
        <>
          <p>
            Next: practise <strong>{next.title}</strong>
            {next.remaining > 0 &&
              ` (${String(next.remaining)} required ${next.remaining === 1 ? "activity" : "activities"} left)`}
            .
          </p>
          <Link className="btn btn-primary" to={`/practice/${next.module_id}`}>
            Continue practice
          </Link>
        </>
      );
    case "assessment":
      return (
        <>
          <p>
            Next: take the assessment for <strong>{next.title}</strong>.
          </p>
          <Link className="btn btn-primary" to={`/assessment/${next.module_id}`}>
            Go to the assessment
          </Link>
        </>
      );
    case "done":
      return <p>You have completed every module of this course. Well done!</p>;
  }
}

/** Shown only when the last check found a newer app version (ARCHITECTURE §10). */
function AppUpdateStatus() {
  const status = useQuery({ queryKey: APP_UPDATE_KEY, queryFn: getAppUpdateStatus });
  if (!status.data?.available) return null;
  return (
    <>
      <dt>App</dt>
      <dd>
        <StatusBadge tone="info">Update available</StatusBadge>{" "}
        <span className="muted">
          Version {status.data.available} is ready in <Link to="/settings">Settings</Link>.
        </span>
      </dd>
    </>
  );
}

export function HomeScreen({ course }: { course: InstalledCourse }) {
  const progress = useCourseProgress(course.content_id);
  const latest = progress.data?.achievements
    .filter((a) => a.earned_at !== null)
    .sort((a, b) => (a.earned_at ?? "").localeCompare(b.earned_at ?? ""))
    .at(-1);
  return (
    <>
      <h1>{course.title}</h1>
      <p className="muted">
        Version {course.content_version} · {course.source_url}
      </p>
      {progress.data && <IntegrityBanner flags={progress.data.integrity_flags} />}
      <section className="card" aria-labelledby="next-title">
        <h2 id="next-title">Continue learning</h2>
        {progress.isPending && <p role="status">Loading your progress…</p>}
        {progress.isError && <p role="alert">{describeError(progress.error)}</p>}
        {progress.data && <Continue next={progress.data.next} />}
      </section>
      {progress.data && (
        <section className="card" aria-labelledby="progress-title">
          <h2 id="progress-title">Your progress</h2>
          <dl className="dl-grid">
            <dt>Modules complete</dt>
            <dd>
              {progress.data.completed_modules} of {progress.data.modules.length}
            </dd>
            <dt>XP</dt>
            <dd>
              {progress.data.xp}
              {progress.data.frozen_xp > 0 && (
                <span className="muted">
                  {" "}
                  (<s>{progress.data.frozen_xp} XP</s> frozen, see the integrity record)
                </span>
              )}
            </dd>
            <dt>Latest badge</dt>
            <dd>
              {latest ? (
                <Link to="/achievements">{latest.title}</Link>
              ) : (
                <span className="muted">None yet. Pass your first activity to earn one.</span>
              )}
            </dd>
          </dl>
        </section>
      )}
      <section className="card" aria-labelledby="status-title">
        <h2 id="status-title">Status</h2>
        <dl className="dl-grid">
          <dt>Progress</dt>
          <dd>
            <StatusBadge tone="success">Saved on this computer</StatusBadge>
          </dd>
          <dt>GitHub</dt>
          <dd>
            <span className="muted">
              Connect GitHub and submit your work from <Link to="/submissions">Submissions</Link>.
            </span>
          </dd>
          <AppUpdateStatus />
          <dt>Course content</dt>
          <dd>
            <StatusBadge tone="success">Installed and checked</StatusBadge>
          </dd>
        </dl>
      </section>
    </>
  );
}
