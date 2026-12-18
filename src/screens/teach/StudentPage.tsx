import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { routes } from "../../app/routes";
import type { AppError } from "../../ipc/bindings/AppError";
import type { Gradebook } from "../../ipc/bindings/Gradebook";
import type { StudentDetail } from "../../ipc/bindings/StudentDetail";
import { openExternalUrl, studentDetail } from "../../ipc/commands";
import { ProgressBar } from "../../ui/components/ProgressBar";
import { StateView } from "../../ui/components/StateView";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { Tabs } from "../../ui/components/Tabs";
import { useTeachOrg } from "./useTeachOrg";
import {
  ACTION_TEXT,
  STATUS_TEXT,
  checkpointAverage,
  checkpointSessions,
  displayName,
  duration,
  percentDone,
  relativeDay,
  studentStatus,
} from "./analytics";

type Tab = "progress" | "checkpoints" | "log" | "activity" | "code" | "details";

export function StudentPage({ repository, fork }: { repository: string; fork: string }) {
  const org = useTeachOrg();
  const detail = useQuery<StudentDetail, AppError>({
    queryKey: ["student", repository, fork],
    queryFn: () => studentDetail(repository, fork),
    retry: false,
    networkMode: "always",
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  // The gradebook is usually cached from the previous page: use it for titles.
  const book = useQueryClient().getQueryData<Gradebook>(["gradebook", repository]);
  return (
    <>
      <Link className="back-link" to={routes.teachCourse(repository, org)}>
        ← {book?.title ?? "Gradebook"}
      </Link>
      {detail.isPending ? (
        <StateView kind="loading" title="Loading this student’s work…" />
      ) : detail.isError ? (
        <StateView
          kind="error"
          title="This student’s work could not be loaded"
          actions={
            <button className="btn btn-primary" onClick={() => void detail.refetch()}>
              Try again
            </button>
          }
        >
          <p>{detail.error.message}</p>
        </StateView>
      ) : (
        <StudentView detail={detail.data} book={book} now={detail.dataUpdatedAt} />
      )}
    </>
  );
}

export function StudentView({
  detail,
  book,
  now,
  open = openExternalUrl,
}: {
  detail: StudentDetail;
  book?: Gradebook | undefined;
  /** When the data was loaded; the reference time for "days ago". */
  now: number;
  open?: (url: string) => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>("progress");
  const s = detail.row;
  const status = studentStatus(s, book?.version ?? "", now);
  const cp = checkpointAverage(s);
  const titles = new Map(book?.modules.map((m) => [m.id, m.title]) ?? []);
  const activityLabels = new Map(
    book?.modules.flatMap((m) => m.activities.map((a) => [`${m.id}/${a.id}`, a.label])) ?? [],
  );
  const moduleTitle = (id: string | null) => (id ? (titles.get(id) ?? id) : "—");
  const sessions = checkpointSessions(detail.events);
  const interruptions = sessions.reduce((n, x) => n + x.awayCount + x.blocked, 0);

  return (
    <>
      <header className="gradebook-head">
        <div>
          <h1>{displayName(s)}</h1>
          <p className="muted">
            {[s.register_number, `@${s.login}`, s.content_version && `course ${s.content_version}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="gradebook-actions">
          <StatusBadge tone={STATUS_TEXT[status].tone}>{STATUS_TEXT[status].text}</StatusBadge>
          <button className="btn btn-secondary" onClick={() => void open(detail.fork_url)}>
            Open their copy on GitHub
          </button>
        </div>
      </header>

      {s.data === "locked" && (
        <div className="teach-banner tone-warning" role="note">
          This device has no key for this course, so the name, scores, attempts and code are hidden.
          Only public progress is shown.
        </div>
      )}
      {s.data === "missing" && (
        <div className="teach-banner tone-info" role="note">
          This student has not sent any work yet.
        </div>
      )}

      <dl className="stat-tiles">
        <div>
          <dt>Progress</dt>
          <dd>{percentDone(s)}%</dd>
          <span className="muted">
            {s.activities_passed} of {s.activities_total} activities
          </span>
        </div>
        <div>
          <dt>Modules complete</dt>
          <dd>
            {s.modules_complete}/{s.modules_total}
          </dd>
          <span className="muted">working on {moduleTitle(s.current_module)}</span>
        </div>
        <div>
          <dt>Average checkpoint</dt>
          <dd>{cp === null ? "—" : `${String(cp)}%`}</dd>
          <span className="muted">
            {s.skills_can_do !== null && s.skills_total !== null
              ? `${String(s.skills_can_do)} of ${String(s.skills_total)} skills proven`
              : "best scores"}
          </span>
        </div>
        <div>
          <dt>XP</dt>
          <dd>{s.xp ?? "—"}</dd>
          <span className="muted">{detail.achievements.length} achievements</span>
        </div>
        <div>
          <dt>Last sent</dt>
          <dd className="small-dd">{relativeDay(s.last_sent, now)}</dd>
          <span className="muted">
            {s.last_sent ? new Date(s.last_sent).toLocaleString() : "no submission"}
          </span>
        </div>
        <div className={interruptions || s.integrity_flags ? "tile-alert" : undefined}>
          <dt>Checkpoint interruptions</dt>
          <dd>{detail.events_readable ? interruptions : "—"}</dd>
          <span className="muted">
            {s.integrity_flags
              ? `${String(s.integrity_flags)} integrity ${s.integrity_flags === 1 ? "flag" : "flags"}`
              : "no integrity flags"}
          </span>
        </div>
      </dl>

      <Tabs
        label="Student details"
        tabs={[
          { key: "progress", label: "Progress" },
          { key: "checkpoints", label: "Checkpoints & skills" },
          {
            key: "log",
            label: detail.events_readable
              ? `Checkpoint log (${String(interruptions)})`
              : "Checkpoint log",
          },
          { key: "activity", label: `Attempts (${String(detail.attempts.length)})` },
          { key: "code", label: `Code (${String(detail.files.length)})` },
          { key: "details", label: "Details" },
        ]}
        selected={tab}
        onSelect={setTab}
      >
        {tab === "progress" && (
          <ol className="module-timeline">
            {s.modules.map((m) => (
              <li key={m.module_id}>
                <div className="module-line">
                  <strong>{moduleTitle(m.module_id)}</strong>
                  <ProgressBar
                    size="sm"
                    percent={m.total ? (100 * m.passed) / m.total : 0}
                    label={`${moduleTitle(m.module_id)} progress`}
                    text={`${String(m.passed)}/${String(m.total)} activities · ${String(m.attempts)} attempts`}
                  />
                  <span>
                    {m.checkpoint_percent === null
                      ? "No checkpoint score"
                      : `Checkpoint ${String(m.checkpoint_percent)}%`}
                  </span>
                </div>
                {m.activities.length > 0 && (
                  <ul className="activity-list">
                    {m.activities.map((a) => (
                      <li key={a.activity_id}>
                        <span aria-hidden="true">{a.passed ? "✓" : a.attempts ? "…" : "○"}</span>
                        <span>
                          {activityLabels.get(`${m.module_id}/${a.activity_id}`) ?? a.activity_id}
                        </span>
                        <span className="muted">
                          {a.passed ? "Passed" : a.attempts ? "Not passed yet" : "Not tried"} ·{" "}
                          {a.attempts} {a.attempts === 1 ? "attempt" : "attempts"}
                          {a.best_percent !== null && ` · best ${String(a.best_percent)}%`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
            {!s.modules.length && <li className="muted">No progress sent yet.</li>}
          </ol>
        )}

        {tab === "checkpoints" && (
          <div className="two-col">
            <section>
              <h2>Checkpoints</h2>
              {detail.checkpoints.length ? (
                <table className="gradebook">
                  <thead>
                    <tr>
                      <th scope="col">Checkpoint</th>
                      <th scope="col">Best score</th>
                      <th scope="col">Needed</th>
                      <th scope="col">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.checkpoints.map((c) => (
                      <tr key={c.module_id}>
                        <th scope="row">{c.title}</th>
                        <td>
                          {c.best_percent === null ? "Not taken" : `${String(c.best_percent)}%`}
                        </td>
                        <td>{c.needed_percent}%</td>
                        <td>
                          <StatusBadge
                            tone={
                              c.passed ? "success" : c.best_percent === null ? "neutral" : "danger"
                            }
                          >
                            {c.passed
                              ? "Passed"
                              : c.best_percent === null
                                ? "Not taken"
                                : "Not passed"}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="muted">
                  {s.data === "locked" ? "Hidden without the course key." : "No checkpoints yet."}
                </p>
              )}
              {s.project && (
                <>
                  <h2>Project</h2>
                  <ProgressBar
                    percent={
                      s.project.steps_total
                        ? (100 * s.project.steps_passed) / s.project.steps_total
                        : 0
                    }
                    label="Project progress"
                    text={`${s.project.title}: ${String(s.project.steps_passed)} of ${String(s.project.steps_total)} steps${s.project.finished ? " · finished" : ""}`}
                  />
                </>
              )}
            </section>
            <section>
              <h2>Skills</h2>
              {detail.skills.length ? (
                <ul className="skill-list">
                  {detail.skills.map((k) => (
                    <li key={k.title}>
                      <StatusBadge
                        tone={
                          k.state === "can_do"
                            ? "success"
                            : k.state === "learning"
                              ? "info"
                              : "neutral"
                        }
                      >
                        {k.state === "can_do"
                          ? "Can do"
                          : k.state === "learning"
                            ? "Learning"
                            : "Not started"}
                      </StatusBadge>
                      {k.title}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No skills reported.</p>
              )}
            </section>
          </div>
        )}

        {tab === "activity" &&
          (detail.attempts.length ? (
            <div className="table-scroll">
              <table className="gradebook">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">What</th>
                    <th scope="col">Module</th>
                    <th scope="col">Activity</th>
                    <th scope="col">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.attempts.slice(0, 500).map((a, i) => (
                    <tr key={`${a.at}-${String(i)}`}>
                      <td>{new Date(a.at).toLocaleString()}</td>
                      <td>{a.kind.replace(/_/g, " ")}</td>
                      <td>{moduleTitle(a.module_id)}</td>
                      <td>
                        {a.activity_id
                          ? (activityLabels.get(`${a.module_id ?? ""}/${a.activity_id}`) ??
                            a.activity_id)
                          : "—"}
                      </td>
                      <td>
                        {a.passed === null ? (
                          a.score !== null && a.max_score ? (
                            `${String(a.score)}/${String(a.max_score)}`
                          ) : (
                            "—"
                          )
                        ) : (
                          <StatusBadge tone={a.passed ? "success" : "danger"}>
                            {a.passed
                              ? "Passed"
                              : a.score !== null && a.max_score
                                ? `Failed ${String(a.score)}/${String(a.max_score)}`
                                : "Failed"}
                          </StatusBadge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {detail.attempts.length > 500 && (
                <p className="muted">Showing the latest 500 of {detail.attempts.length}.</p>
              )}
            </div>
          ) : (
            <p className="muted">
              {s.data === "locked" ? "Hidden without the course key." : "No attempts sent yet."}
            </p>
          ))}

        {tab === "log" && <CheckpointLog detail={detail} moduleTitle={moduleTitle} />}

        {tab === "code" && <CodeFiles detail={detail} />}

        {tab === "details" && (
          <dl className="details-list">
            <dt>Their copy on GitHub</dt>
            <dd>{s.fork}</dd>
            <dt>Placement test</dt>
            <dd>
              {detail.placement
                ? `Taken ${new Date(detail.placement.taken_at).toLocaleDateString()}, started at ${moduleTitle(detail.placement.start_module)}`
                : "Not taken"}
            </dd>
            <dt>Name and register number history</dt>
            <dd>{detail.name_history.length ? detail.name_history.join("; ") : "No changes"}</dd>
            <dt>Achievements</dt>
            <dd>{detail.achievements.length ? detail.achievements.join(", ") : "None yet"}</dd>
            <dt>Integrity</dt>
            <dd>
              {s.integrity_flags} flags, {detail.sealed_records} checkpoint log records. Offline
              work can be changed by a determined student; treat these as reasons to talk, not as
              proof.
            </dd>
          </dl>
        )}
      </Tabs>
    </>
  );
}

function CheckpointLog({
  detail,
  moduleTitle,
}: {
  detail: StudentDetail;
  moduleTitle: (id: string | null) => string;
}) {
  const sessions = checkpointSessions(detail.events);
  return (
    <>
      {!detail.recording ? (
        <div className="teach-banner tone-warning" role="note">
          <strong>Interruptions are not recorded for this course.</strong> The app only records
          checkpoint interruptions when the course lists at least one trainer key in
          trainer_recipients, because the log is encrypted for trainers. Add your public key to the
          course and publish a new version; checkpoints taken after students update are recorded.
        </div>
      ) : !detail.events_readable ? (
        <div className="teach-banner tone-warning" role="note">
          This student has {detail.sealed_records} checkpoint log{" "}
          {detail.sealed_records === 1 ? "record" : "records"}, encrypted for the course’s trainer
          keys. This device has none of those keys, so they cannot be read here.
        </div>
      ) : (
        !detail.events_intact && (
          <div className="teach-banner tone-warning" role="note">
            <strong>Some log records are missing or out of order.</strong> Records may have been
            deleted or changed in the student’s copy on GitHub. Talk to the student before drawing
            conclusions.
          </div>
        )
      )}
      {detail.events_truncated && (
        <p className="muted">Showing the first {detail.events.length} records.</p>
      )}

      {detail.flags.length > 0 && (
        <section>
          <h2>Integrity flags</h2>
          <ul className="flag-list">
            {detail.flags.map((f) => (
              <li key={`${f.kind}-${f.detected_at}`}>
                <StatusBadge tone="danger">{f.kind.replace(/_/g, " ")}</StatusBadge>
                <span>
                  {new Date(f.detected_at).toLocaleString()}
                  {f.voided_assessments > 0 &&
                    ` · ${String(f.voided_assessments)} checkpoint ${f.voided_assessments === 1 ? "attempt" : "attempts"} voided`}
                  {f.frozen_xp && " · XP frozen"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {detail.events_readable && (
        <>
          <h2>Per checkpoint attempt</h2>
          {sessions.length ? (
            <div className="table-scroll">
              <table className="gradebook">
                <thead>
                  <tr>
                    <th scope="col">Checkpoint</th>
                    <th scope="col">Started</th>
                    <th scope="col">Left the window</th>
                    <th scope="col">Time away</th>
                    <th scope="col">Blocked actions</th>
                    <th scope="col">Full screen</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((x) => (
                    <tr key={x.key}>
                      <th scope="row">{moduleTitle(x.moduleId)}</th>
                      <td>{x.started ? new Date(x.started).toLocaleString() : "—"}</td>
                      <td>
                        {x.awayCount ? (
                          <StatusBadge tone="warning">{`${String(x.awayCount)} ${x.awayCount === 1 ? "time" : "times"}`}</StatusBadge>
                        ) : (
                          "Never"
                        )}
                      </td>
                      <td>{x.awayCount ? duration(x.awaySeconds) : "—"}</td>
                      <td>{x.blocked || "None"}</td>
                      <td>{x.lockUnavailable ? "Not available" : "Yes"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">No checkpoint attempts recorded yet.</p>
          )}

          {detail.events.length > 0 && (
            <>
              <h2>Timeline</h2>
              <ol className="event-timeline">
                {detail.events.map((e) => (
                  <li
                    key={e.seq}
                    className={
                      e.action === "away" || e.kind !== "checkpoint_focus"
                        ? "is-notable"
                        : undefined
                    }
                  >
                    <time dateTime={e.at}>{new Date(e.at).toLocaleString()}</time>
                    <span>
                      {e.kind === "checkpoint_focus"
                        ? (ACTION_TEXT[e.action ?? ""] ?? e.action ?? "Checkpoint event")
                        : e.kind.replace(/_/g, " ")}
                      {e.module_id && <span className="muted"> · {moduleTitle(e.module_id)}</span>}
                      {e.detail && <small className="muted">{e.detail}</small>}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </>
  );
}

function CodeFiles({ detail }: { detail: StudentDetail }) {
  const [selected, setSelected] = useState(detail.files[0]?.path ?? "");
  const file = detail.files.find((f) => f.path === selected);
  if (!detail.files.length)
    return (
      <p className="muted">
        {detail.row.data === "locked" ? "Hidden without the course key." : "No code sent yet."}
      </p>
    );
  return (
    <div className="code-browser">
      <ul aria-label="Files">
        {detail.files.map((f) => (
          <li key={f.path}>
            <button
              className={f.path === selected ? "file-button selected" : "file-button"}
              aria-current={f.path === selected ? "true" : undefined}
              onClick={() => setSelected(f.path)}
            >
              {f.path}
            </button>
          </li>
        ))}
      </ul>
      <div>
        {file?.text !== null && file?.text !== undefined ? (
          <pre className="code-view" aria-label={file.path}>
            {file.text}
          </pre>
        ) : (
          <p className="muted">This file cannot be shown (binary, or no key for it).</p>
        )}
      </div>
    </div>
  );
}
