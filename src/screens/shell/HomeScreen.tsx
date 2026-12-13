import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import { Link } from "react-router";
import { StatusBadge } from "../../ui/components/StatusBadge";

export function HomeScreen({ course }: { course: InstalledCourse }) {
  return (
    <>
      <h1>{course.title}</h1>
      <p className="muted">
        Version {course.content_version} · {course.source_url}
      </p>
      <section className="card" aria-labelledby="status-title">
        <h2 id="status-title">Status</h2>
        <dl className="dl-grid">
          <dt>Progress</dt>
          <dd>
            <StatusBadge tone="success">Saved on this computer</StatusBadge>
          </dd>
          <dt>GitHub</dt>
          <dd>
            <StatusBadge tone="neutral">Not connected</StatusBadge>
          </dd>
          <dt>Course content</dt>
          <dd>
            <StatusBadge tone="success">Installed and checked</StatusBadge>
          </dd>
        </dl>
      </section>
      <section className="card" aria-labelledby="next-title">
        <h2 id="next-title">Continue learning</h2>
        <p className="muted">
          Lessons are ready. Practice activities and progress tracking arrive in upcoming versions.
        </p>
        <Link className="btn btn-primary" to="/path">
          Go to the learning path
        </Link>
      </section>
    </>
  );
}
