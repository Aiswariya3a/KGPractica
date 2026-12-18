import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { routes } from "../../app/routes";
import type { AppError } from "../../ipc/bindings/AppError";
import type { Gradebook } from "../../ipc/bindings/Gradebook";
import type { SavedFile } from "../../ipc/bindings/SavedFile";
import type { StudentRow } from "../../ipc/bindings/StudentRow";
import { courseGradebook, saveGradebook } from "../../ipc/commands";
import { ProgressBar } from "../../ui/components/ProgressBar";
import { StateView } from "../../ui/components/StateView";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { Tabs } from "../../ui/components/Tabs";
import { useTeachOrg } from "./useTeachOrg";
import {
  STATUS_TEXT,
  checkpointAverage,
  courseStats,
  displayName,
  gradebookCsv,
  hardestActivities,
  moduleStats,
  needsAttention,
  percentDone,
  relativeDay,
  studentStatus,
  type StudentStatus,
} from "./analytics";
import { Select } from "../../ui/components/Select";
import { ShareIcon } from "../../ui/icons";
import { ShareDialog } from "./ShareDialog";

type Tab = "students" | "modules" | "activities";
type Filter = "all" | "attention" | "finished" | "not-started";
type SortKey = "name" | "progress" | "checkpoint" | "last" | "status";

const STATUS_ORDER: StudentStatus[] = [
  "flagged",
  "inactive",
  "old-version",
  "on-track",
  "finished",
  "not-started",
];

export function GradebookPage({ repository }: { repository: string }) {
  const org = useTeachOrg();
  const book = useQuery<Gradebook, AppError>({
    queryKey: ["gradebook", repository],
    queryFn: () => courseGradebook(repository),
    retry: false,
    networkMode: "always",
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <Link className="back-link" to={routes.teachHome(org)}>
        ← All courses
      </Link>
      {book.isPending ? (
        <StateView kind="loading" title="Loading every student’s work from GitHub…">
          <p>Large classes can take a minute.</p>
        </StateView>
      ) : book.isError ? (
        <StateView
          kind="error"
          title="The gradebook could not be loaded"
          actions={
            <button className="btn btn-primary" onClick={() => void book.refetch()}>
              Try again
            </button>
          }
        >
          <p>{book.error.message}</p>
        </StateView>
      ) : (
        <GradebookView
          book={book.data}
          refreshing={book.isFetching}
          refresh={() => void book.refetch()}
          now={book.dataUpdatedAt}
        />
      )}
    </>
  );
}

export function GradebookView({
  book,
  refreshing = false,
  refresh = () => undefined,
  now,
}: {
  book: Gradebook;
  refreshing?: boolean;
  refresh?: () => void;
  /** When the data was loaded; also the reference time for "days ago". */
  now: number;
}) {
  const [tab, setTab] = useState<Tab>("students");
  const [sharing, setSharing] = useState(false);
  const stats = useMemo(() => courseStats(book, now), [book, now]);
  const exportCsv = useMutation<SavedFile, AppError>({
    mutationFn: () =>
      saveGradebook(book.repository.split("/")[1] ?? "course", gradebookCsv(book, now)),
  });
  return (
    <>
      <header className="gradebook-head">
        <div>
          <h1>{book.title}</h1>
          <p className="muted">
            {book.repository} · version {book.version} · updated{" "}
            {new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>
        <div className="gradebook-actions">
          <button className="btn btn-secondary btn-share" onClick={() => setSharing(true)}>
            <ShareIcon /> Share
          </button>
          <button className="btn btn-secondary" disabled={refreshing} onClick={refresh}>
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          <button
            className="btn btn-primary"
            disabled={exportCsv.isPending || !book.students.length}
            onClick={() => exportCsv.mutate()}
          >
            Download CSV
          </button>
        </div>
      </header>
      {sharing && (
        <ShareDialog
          repository={book.repository}
          title={book.title}
          onClose={() => setSharing(false)}
        />
      )}
      <p role="status" className="export-status">
        {exportCsv.isSuccess
          ? `Saved ${exportCsv.data.file_name} in ${exportCsv.data.folder}.`
          : exportCsv.isError
            ? `Could not save: ${exportCsv.error.message}`
            : ""}
      </p>

      {book.protected && !book.readable && (
        <div className="teach-banner tone-warning" role="note">
          <strong>Names, scores and code are hidden.</strong> This course encrypts student work, and
          this device has no key listed in its trainer_recipients. You are seeing public progress
          only. Copy your public key on the Teach start page and add it to the course.
        </div>
      )}
      {!book.protected && (
        <div className="teach-banner tone-info" role="note">
          This course does not protect submissions, so students’ work is public on GitHub. Turn on
          protect_submissions to keep it private to trainers.
        </div>
      )}
      {book.incomplete && (
        <div className="teach-banner tone-warning" role="note">
          Some students could not be loaded. Refresh to try again.
        </div>
      )}

      <dl className="stat-tiles">
        <div>
          <dt>Students</dt>
          <dd>{stats.students}</dd>
          <span className="muted">{stats.started} started</span>
        </div>
        <div>
          <dt>Finished the course</dt>
          <dd>{stats.finished}</dd>
          <span className="muted">
            {stats.started ? `${String(Math.round((100 * stats.finished) / stats.started))}%` : "—"}{" "}
            of those started
          </span>
        </div>
        <div>
          <dt>Average progress</dt>
          <dd>{stats.averageProgress === null ? "—" : `${String(stats.averageProgress)}%`}</dd>
          <span className="muted">activities passed</span>
        </div>
        <div>
          <dt>Average checkpoint</dt>
          <dd>{stats.averageCheckpoint === null ? "—" : `${String(stats.averageCheckpoint)}%`}</dd>
          <span className="muted">best score per checkpoint</span>
        </div>
        <div className={stats.attention ? "tile-alert" : undefined}>
          <dt>Need attention</dt>
          <dd>{stats.attention}</dd>
          <span className="muted">inactive, flagged or outdated</span>
        </div>
      </dl>

      <Tabs
        label="Course analytics"
        tabs={[
          { key: "students", label: `Students (${String(book.students.length)})` },
          { key: "modules", label: "Modules" },
          { key: "activities", label: "Hardest activities" },
        ]}
        selected={tab}
        onSelect={setTab}
      >
        {tab === "students" ? (
          <StudentTable book={book} now={now} />
        ) : tab === "modules" ? (
          <ModuleTable book={book} />
        ) : (
          <ActivityTable book={book} />
        )}
      </Tabs>
    </>
  );
}

function StudentTable({ book, now }: { book: Gradebook; now: number }) {
  const navigate = useNavigate();
  const org = useTeachOrg();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "status", asc: true });
  const titles = new Map(book.modules.map((m) => [m.id, m.title]));

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const withStatus = book.students.map((s) => ({
      s,
      status: studentStatus(s, book.version, now),
    }));
    const filtered = withStatus.filter(({ s, status }) => {
      if (q && !`${s.name ?? ""} ${s.register_number ?? ""} ${s.login}`.toLowerCase().includes(q))
        return false;
      if (filter === "attention") return needsAttention(status);
      if (filter === "finished") return status === "finished";
      if (filter === "not-started") return status === "not-started";
      return true;
    });
    const value = (r: { s: StudentRow; status: StudentStatus }): number | string => {
      switch (sort.key) {
        case "name":
          return displayName(r.s).toLowerCase();
        case "progress":
          return percentDone(r.s);
        case "checkpoint":
          return checkpointAverage(r.s) ?? -1;
        case "last":
          return r.s.last_sent ? Date.parse(r.s.last_sent) : 0;
        case "status":
          return STATUS_ORDER.indexOf(r.status);
      }
    };
    return filtered.sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const c = x < y ? -1 : x > y ? 1 : 0;
      return sort.asc ? c : -c;
    });
  }, [book, now, search, filter, sort]);

  const header = (key: SortKey, text: string) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.asc ? "ascending" : "descending") : "none"}>
      <button
        className="sort-button"
        onClick={() => setSort({ key, asc: sort.key === key ? !sort.asc : key === "name" })}
      >
        {text}
        <span aria-hidden="true">{sort.key === key ? (sort.asc ? " ▲" : " ▼") : ""}</span>
      </button>
    </th>
  );

  if (!book.students.length)
    return (
      <StateView kind="empty" title="No students yet">
        <p>Students appear here after they set up the course and GitHub makes their copy of it.</p>
      </StateView>
    );

  return (
    <>
      <div className="teach-toolbar">
        <input
          type="search"
          aria-label="Find a student"
          placeholder="Find by name, register number or GitHub"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="toolbar-field">
          <label htmlFor="gradebook-filter">Show</label>
          <Select<Filter>
            id="gradebook-filter"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All students" },
              { value: "attention", label: "Need attention" },
              { value: "finished", label: "Finished" },
              { value: "not-started", label: "Not started" },
            ]}
          />
        </div>
      </div>
      <div className="table-scroll">
        <table className="gradebook">
          <thead>
            <tr>
              {header("name", "Student")}
              {header("progress", "Progress")}
              <th scope="col">Working on</th>
              {header("checkpoint", "Checkpoints")}
              <th scope="col">Project</th>
              {header("last", "Last sent")}
              {header("status", "Status")}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ s, status }) => {
              const cp = checkpointAverage(s);
              const open = () => void navigate(routes.teachStudent(book.repository, s.fork, org));
              return (
                <tr key={s.fork} className="clickable" onClick={open}>
                  <th scope="row">
                    <Link
                      to={routes.teachStudent(book.repository, s.fork, org)}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {displayName(s)}
                    </Link>
                    <small className="muted">
                      {[s.register_number, s.name ? `@${s.login}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </th>
                  <td>
                    {s.data === "missing" ? (
                      <span className="muted">No work sent yet</span>
                    ) : (
                      <ProgressBar
                        size="sm"
                        percent={percentDone(s)}
                        label={`${displayName(s)} progress`}
                        text={`${String(percentDone(s))}% · ${String(s.modules_complete)}/${String(s.modules_total)} modules`}
                      />
                    )}
                  </td>
                  <td>
                    {s.current_module ? (titles.get(s.current_module) ?? s.current_module) : "—"}
                  </td>
                  <td>{cp === null ? "—" : `${String(cp)}%`}</td>
                  <td>
                    {s.project
                      ? `${String(s.project.steps_passed)}/${String(s.project.steps_total)}${s.project.finished ? " ✓" : ""}`
                      : "—"}
                  </td>
                  <td>{relativeDay(s.last_sent, now)}</td>
                  <td>
                    <StatusBadge tone={STATUS_TEXT[status].tone}>
                      {STATUS_TEXT[status].text}
                    </StatusBadge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p role="status">No students match.</p>}
      </div>
    </>
  );
}

function ModuleTable({ book }: { book: Gradebook }) {
  const started = book.students.filter((s) => s.data !== "missing").length;
  const rows = moduleStats(book);
  if (!rows.length) return <p>No module data yet.</p>;
  return (
    <div className="table-scroll">
      <table className="gradebook">
        <thead>
          <tr>
            <th scope="col">Module</th>
            <th scope="col">Completed</th>
            <th scope="col">Started</th>
            <th scope="col">Average checkpoint</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id}>
              <th scope="row">{m.title}</th>
              <td>
                <ProgressBar
                  size="sm"
                  percent={started ? (100 * m.completed) / started : 0}
                  label={`${m.title} completed`}
                  text={`${String(m.completed)} of ${String(started)}`}
                />
              </td>
              <td>{m.reached}</td>
              <td>
                {m.averageCheckpoint === null
                  ? "—"
                  : `${String(m.averageCheckpoint)}% (${String(m.checkpointTaken)} took it)`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ActivityTable({ book }: { book: Gradebook }) {
  const rows = hardestActivities(book).slice(0, 50);
  if (!rows.length) return <p>No attempts yet.</p>;
  return (
    <div className="table-scroll">
      <table className="gradebook">
        <thead>
          <tr>
            <th scope="col">Activity</th>
            <th scope="col">Passed</th>
            <th scope="col">Average attempts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={`${a.moduleId}/${a.activityId}`}>
              <th scope="row">
                {a.label}
                <small className="muted">{a.moduleTitle}</small>
              </th>
              <td>
                <ProgressBar
                  size="sm"
                  percent={(100 * a.passed) / a.tried}
                  label={`${a.label} pass rate`}
                  text={`${String(a.passed)} of ${String(a.tried)} who tried`}
                />
              </td>
              <td>{(a.attempts / a.tried).toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
