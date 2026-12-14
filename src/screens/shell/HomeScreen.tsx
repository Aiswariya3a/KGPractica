import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { describeError } from "../../app/errors";
import { routes } from "../../app/routes";
import type { CourseList } from "../../ipc/bindings/CourseList";
import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import type { NextStep } from "../../ipc/bindings/NextStep";
import { getAppUpdateStatus, githubStatus } from "../../ipc/commands";
import { CourseCover } from "../../ui/components/CourseCover";
import { ProgressBar } from "../../ui/components/ProgressBar";
import { StatusBadge } from "../../ui/components/StatusBadge";
import {
  ArrowRightIcon,
  BookIcon,
  LayersIcon,
  PlusIcon,
  StarIcon,
  TrophyIcon,
} from "../../ui/icons";
import { useOutline } from "../lesson/useOutline";
import { coursePercent, duration } from "../progress/coursePercent";
import { IntegrityBanner } from "../progress/IntegrityNotices";
import { useCourseProgress } from "../progress/useCourseProgress";
import { APP_UPDATE_KEY } from "./AppUpdates";

/** The next step in words, and the button that goes there. */
function nextStep(next: NextStep): { text: React.ReactNode; label: string; to: string } | null {
  switch (next.kind) {
    case "lesson":
      return {
        text: (
          <>
            Next: start <strong>{next.title}</strong> with its lesson.
          </>
        ),
        label: "Open the lesson",
        to: routes.lesson(next.module_id),
      };
    case "practice":
      return {
        text: (
          <>
            Next: practise <strong>{next.title}</strong>
            {next.remaining > 0 &&
              ` (${String(next.remaining)} required ${next.remaining === 1 ? "activity" : "activities"} left)`}
            .
          </>
        ),
        label: "Continue practice",
        to: routes.practice(next.module_id),
      };
    case "assessment":
      return {
        text: (
          <>
            Next: take the checkpoint for <strong>{next.title}</strong>.
          </>
        ),
        label: "Go to the checkpoint",
        to: routes.quiz(next.module_id),
      };
    case "done":
      return null;
  }
}

/** The active course: where the learner left off, and one big button to carry on. */
function ContinueCard({ course }: { course: InstalledCourse }) {
  const progress = useCourseProgress(course.content_id);
  const step = progress.data ? nextStep(progress.data.next) : null;
  return (
    <section className="continue-card" aria-labelledby="continue-title">
      <CourseCover id={course.content_id} title={course.title} className="continue-cover" />
      <div className="continue-body">
        <p className="eyebrow">Continue learning</p>
        <h2 id="continue-title">{course.title}</h2>
        {progress.isPending && <p role="status">Loading your progress…</p>}
        {progress.isError && <p role="alert">{describeError(progress.error)}</p>}
        {progress.data && (
          <>
            <p className="continue-next">
              {step?.text ?? "You have completed every module of this course. Well done!"}
            </p>
            <ProgressBar percent={coursePercent(progress.data)} label="Course progress" />
          </>
        )}
      </div>
      <div className="continue-action">
        {step ? (
          <Link className="btn btn-primary btn-lg" to={step.to}>
            {step.label}
            <ArrowRightIcon />
          </Link>
        ) : (
          <Link className="btn btn-secondary btn-lg" to={routes.course}>
            Review the course
          </Link>
        )}
      </div>
    </section>
  );
}

/** One course in the grid, with its own progress. */
function CourseCard({
  course,
  active,
  onOpen,
}: {
  course: InstalledCourse;
  active: boolean;
  onOpen: () => void;
}) {
  const progress = useCourseProgress(course.content_id);
  const outline = useOutline(course.content_id);
  const modules = outline.data?.modules ?? [];
  const minutes = modules.reduce((sum, m) => sum + m.estimated_minutes, 0);
  const levels = [...new Set(modules.map((m) => m.difficulty))];
  const percent = progress.data ? coursePercent(progress.data) : 0;
  const action = percent === 0 ? "Start" : percent === 100 ? "Review" : "Resume";
  return (
    <li className="course-card">
      <CourseCover id={course.content_id} title={course.title} />
      <div className="course-card-body">
        <p className="eyebrow">
          Course{levels.length === 1 && levels[0] ? ` · ${capitalize(levels[0])}` : ""}
        </p>
        <h3>
          <button type="button" className="card-link" onClick={onOpen}>
            {course.title}
          </button>
        </h3>
        {outline.data && (
          <p className="muted course-card-meta">
            <LayersIcon /> {modules.length} {modules.length === 1 ? "module" : "modules"}
            {minutes > 0 && ` · ${duration(minutes)}`}
          </p>
        )}
        {progress.data && <ProgressBar percent={percent} label={`${course.title} progress`} />}
        <p className="course-card-footer">
          {active && <StatusBadge tone="info">Current course</StatusBadge>}
          <span className="card-action" aria-hidden="true">
            {action} <ArrowRightIcon />
          </span>
        </p>
      </div>
    </li>
  );
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** Shown only when the last check found a newer app version (ARCHITECTURE §10). */
function AppUpdateStatus() {
  const status = useQuery({ queryKey: APP_UPDATE_KEY, queryFn: getAppUpdateStatus });
  if (!status.data?.available) return null;
  return (
    <li>
      <StatusBadge tone="info">App update available</StatusBadge>{" "}
      <span className="muted">
        Version {status.data.available} is ready in <Link to={routes.settings}>Settings</Link>.
      </span>
    </li>
  );
}

/** "My learning": continue where you left off, every course as a card, and your progress. */
export function HomeScreen({
  course,
  courses,
  onSelectCourse,
  onAddCourse,
}: {
  course: InstalledCourse;
  courses?: CourseList;
  onSelectCourse?: (contentId: string) => void;
  onAddCourse?: () => void;
}) {
  const navigate = useNavigate();
  const progress = useCourseProgress(course.content_id);
  const github = useQuery({ queryKey: ["github-status"], queryFn: githubStatus });
  const login = github.data?.account?.login;
  const earned = (progress.data?.achievements ?? [])
    .filter((a) => a.earned_at !== null)
    .sort((a, b) => (a.earned_at ?? "").localeCompare(b.earned_at ?? ""));
  const latest = earned.at(-1);
  const list = courses?.courses ?? [course];

  return (
    <div className="page">
      <header className="page-header">
        <h1>{login ? `Welcome back, ${login}` : "Welcome back"}</h1>
        <p className="muted">Pick up where you left off. Everything works offline.</p>
      </header>

      {progress.data && <IntegrityBanner flags={progress.data.integrity_flags} />}

      <ContinueCard course={course} />

      {progress.data && (
        <section aria-labelledby="progress-title">
          <h2 id="progress-title" className="section-title">
            Your progress
          </h2>
          <ul className="stat-grid">
            <li className="stat">
              <span className="stat-icon tone-info">
                <StarIcon />
              </span>
              <span className="stat-value">{progress.data.xp}</span>
              <span className="stat-label">
                XP earned
                {progress.data.frozen_xp > 0 && (
                  <span className="muted">
                    {" "}
                    (<s>{progress.data.frozen_xp} XP</s> frozen, see the note about your work)
                  </span>
                )}
              </span>
            </li>
            <li className="stat">
              <span className="stat-icon tone-success">
                <BookIcon />
              </span>
              <span className="stat-value">
                {progress.data.completed_modules} of {progress.data.modules.length}
              </span>
              <span className="stat-label">Modules complete</span>
            </li>
            <li className="stat">
              <span className="stat-icon tone-warning">
                <TrophyIcon />
              </span>
              <span className="stat-value">{earned.length}</span>
              <span className="stat-label">
                {latest ? (
                  <>
                    Badges · latest <Link to={routes.achievements}>{latest.title}</Link>
                  </>
                ) : (
                  "Badges. Pass your first activity to earn one."
                )}
              </span>
            </li>
          </ul>
        </section>
      )}

      <section aria-labelledby="courses-title">
        <h2 id="courses-title" className="section-title">
          My courses
        </h2>
        <ul className="course-grid">
          {list.map((c) => (
            <CourseCard
              key={c.content_id}
              course={c}
              active={c.content_id === course.content_id}
              onOpen={() => {
                if (c.content_id !== course.content_id) onSelectCourse?.(c.content_id);
                void navigate(routes.course);
              }}
            />
          ))}
          {onAddCourse && (
            <li className="course-card course-card-add">
              <button type="button" className="add-course" onClick={onAddCourse}>
                <span className="add-icon">
                  <PlusIcon />
                </span>
                Add a course
                <span className="muted">Paste a course address from your trainer</span>
              </button>
            </li>
          )}
        </ul>
      </section>

      <section aria-labelledby="status-title" className="status-strip">
        <h2 id="status-title" className="visually-hidden">
          Status
        </h2>
        <ul>
          <li>
            <StatusBadge tone="success">Progress saved on this computer</StatusBadge>
          </li>
          <li>
            <StatusBadge tone="success">Course content installed and checked</StatusBadge>
          </li>
          <li>
            <span className="muted">
              Send your work to your trainer from <Link to={routes.submissions}>Submissions</Link>.
            </span>
          </li>
          <AppUpdateStatus />
        </ul>
      </section>
    </div>
  );
}
