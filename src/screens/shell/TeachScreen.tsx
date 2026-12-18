import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { routes } from "../../app/routes";
import { GitHubConnect } from "../github/GitHubConnect";
import type { TeachingView } from "../../ipc/bindings/TeachingView";
import type { TeachingRecipient } from "../../ipc/bindings/TeachingRecipient";
import {
  githubSignInStart,
  githubStatus,
  syncTeaching,
  teachingRecipient,
  teachingReports,
} from "../../ipc/commands";
import type { AppError } from "../../ipc/bindings/AppError";
import type { CourseReport } from "../../ipc/bindings/CourseReport";
import { GitHubCard } from "../github/GitHubCard";
import { GITHUB_STATUS_KEY, useGitHubServices } from "../github/services";

export function TeachScreen() {
  const account = useQuery({ queryKey: GITHUB_STATUS_KEY, queryFn: githubStatus });
  const user = account.data?.account;
  const services = useGitHubServices();
  return (
    <main className="page teaching">
      <header>
        <span className="eyeline">KGPractica / Teach</span>
        <Link to={routes.home}>Back to learning</Link>
      </header>
      {user ? (
        <Workspace key={user.id} login={user.login} id={user.id} />
      ) : (
        <>
          <p role="status">
            {account.isPending ? "Checking GitHub…" : "Connect GitHub to open teaching reports."}
          </p>
          <p>
            Teaching sign-in also requests read access to your GitHub organization memberships to
            verify ownership.
          </p>
          <GitHubCard services={{ ...services, start: () => githubSignInStart(true) }} />
        </>
      )}
    </main>
  );
}

function Workspace({ login, id }: { login: string; id: number }) {
  const services = useGitHubServices();
  const [org, setOrg] = useState<string | null>(null);
  const [published, setPublished] = useState(false);
  const [privateOwner, setPrivateOwner] = useState(login);
  const live = useQuery<TeachingView, AppError>({
    queryKey: ["teach-live", id, org],
    queryFn: () => syncTeaching(org),
    gcTime: 0,
    retry: false,
    networkMode: "always",
    staleTime: 60000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  const archive = useQuery<CourseReport[], AppError>({
    queryKey: ["teach-published", id, org, privateOwner],
    queryFn: () => teachingReports(org ?? privateOwner, !!org),
    enabled: published,
    gcTime: 0,
    retry: false,
    networkMode: "always",
    refetchOnWindowFocus: true,
  });
  // Local and instant: the key must not wait for, or depend on, the GitHub sync.
  const key = useQuery<TeachingRecipient, AppError>({
    queryKey: ["teach-recipient", id],
    queryFn: teachingRecipient,
    retry: false,
    networkMode: "always",
  });
  const recipient = key.data?.recipient ?? live.data?.recipient ?? null;
  const active = published ? archive : live;
  const view = live.data;
  const reports = published ? archive.data : view?.courses;
  const refresh = () => void active.refetch();
  return (
    <>
      <PublicKey
        id={id}
        recipient={recipient}
        pending={key.isPending}
        retry={() => void key.refetch()}
      />
      <h1>{org ? "Organization analytics" : "My created courses"}</h1>
      {published && (
        <button className="btn btn-secondary" onClick={() => setPublished(false)}>
          Back to live analytics
        </button>
      )}
      <div className="sync-bar">
        <label>
          Workspace
          <select
            value={org ?? ""}
            onChange={(e) => {
              setPublished(false);
              setOrg(e.target.value || null);
            }}
          >
            <option value="">My courses · @{login}</option>
            {(view?.organizations ?? (org ? [org] : [])).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <span role="status">
          {active.isFetching
            ? "Syncing with GitHub…"
            : active.isError
              ? "Sync interrupted"
              : active.dataUpdatedAt
                ? "Synced " +
                  new Date(active.dataUpdatedAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : ""}
        </span>
        <button className="btn btn-secondary" disabled={active.isFetching} onClick={refresh}>
          Refresh
        </button>
      </div>
      {active.isError && <p role="alert">{active.error.message}</p>}
      {org && (
        <button
          className="btn"
          onClick={() => {
            setPublished(false);
            setOrg(null);
          }}
        >
          Back to my courses
        </button>
      )}
      {!published && view?.incomplete && (
        <p role="status">Some reports could not be checked. Totals exclude unfinished syncs.</p>
      )}
      {reports && !active.isError && (!active.isFetching || (!org && !published)) && (
        <>
          <p className="report-note">
            {published
              ? "Published outcomes from your private teaching reports."
              : "Public courses on GitHub · Current version only. Practice shows how many reporting accounts passed every listed activity. Groups below five are hidden."}
          </p>
          <ReportList
            key={(org ?? login) + String(published)}
            courses={reports}
            practice={!published}
            encrypted={published ? {} : (view?.encrypted ?? {})}
          />
        </>
      )}
      <details className="teaching-options">
        <summary>Organization access and encryption</summary>
        <p>
          The private key that matches your public key stays in this device’s password store. Older
          courses require the key used when submissions were sent.
        </p>
        {view?.check_membership && (
          <>
            <p>
              Missing an organization you own? Approve read access to organization memberships with
              the same account.
            </p>
            <GitHubConnect
              services={{ ...services, start: () => githubSignInStart(true) }}
              onConnected={() => void live.refetch()}
            />
          </>
        )}
        <p>Private course outcomes are available separately for existing reporting pilots.</p>
        {!org && (
          <label className="private-scope">
            Course owner on GitHub
            <input
              disabled={published}
              value={privateOwner}
              maxLength={39}
              onChange={(event) => setPrivateOwner(event.target.value.trim())}
            />
          </label>
        )}
        <button
          disabled={!org && !privateOwner}
          className="btn btn-secondary"
          onClick={() => setPublished(!published)}
        >
          {published ? "Return to automatic analytics" : "View private reports"}
        </button>
      </details>
    </>
  );
}

/** The trainer's public key, shown as soon as they are signed in, with a copy button. */
export function PublicKey({
  id,
  recipient,
  pending,
  retry,
  copy = (text: string) => navigator.clipboard.writeText(text),
}: {
  id: number;
  recipient: string | null;
  pending: boolean;
  retry: () => void;
  copy?: (text: string) => Promise<void>;
}) {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <section className="public-key" aria-labelledby="public-key-title">
      <h2 id="public-key-title">Your public key</h2>
      {recipient ? (
        <>
          <p>
            Give this key to your organization administrator, or add it to trainer_recipients in
            your course, so you can read your students’ protected results. It is safe to share.
            GitHub ID {id}.
          </p>
          <div className="public-key-row">
            <code className="recipient">{recipient}</code>
            <button
              className="btn btn-secondary"
              onClick={() =>
                void copy(recipient).then(
                  () => setCopied("copied"),
                  () => setCopied("failed"),
                )
              }
            >
              Copy
            </button>
          </div>
          <p role="status">
            {copied === "copied"
              ? "Copied."
              : copied === "failed"
                ? "Could not copy. Select the key and copy it yourself."
                : ""}
          </p>
        </>
      ) : pending ? (
        <p role="status">Preparing your key…</p>
      ) : (
        <>
          <p role="alert">
            Your key is not available. Unlock this device’s password store, then try again.
          </p>
          <button className="btn btn-secondary" onClick={retry}>
            Try again
          </button>
        </>
      )}
    </section>
  );
}

export function ReportList({
  courses,
  practice = false,
  encrypted = {},
}: {
  courses: CourseReport[];
  practice?: boolean;
  encrypted?: TeachingView["encrypted"];
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const filtered = courses.filter((c) =>
    (c.title + " " + c.repository).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const n = filtered.reduce((sum, c) => sum + (c.reporting ?? 0), 0);
  const done = filtered.reduce((sum, c) => sum + (c.completed ?? 0), 0);
  const visible = filtered.filter((c) => c.reporting !== null).length;
  if (!courses.length)
    return (
      <p>
        {practice
          ? "No public KGPractica courses found for this account."
          : "No published reports yet."}
      </p>
    );
  return (
    <section aria-label="Course analytics">
      <div className="report-summary">
        <div>
          <strong>
            {visible} / {filtered.length}
          </strong>
          Courses reporting
        </div>
        <div>
          <strong>{n || "—"}</strong>
          {practice ? "Reporting accounts across courses" : "Reporting enrollments"}
        </div>
        <div>
          <strong>{n ? String(Math.round((100 * done) / n)) + "%" : "—"}</strong>
          {practice ? "Practice finished" : "Completion"}{" "}
          {n > 0 && "(" + String(done) + " of " + String(n) + ")"}
        </div>
      </div>
      <input
        aria-label="Find a course"
        placeholder="Find a course by name or address"
        type="search"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(0);
        }}
      />
      {!filtered.length && <p role="status">No matching courses.</p>}
      {filtered.slice(page * 10, page * 10 + 10).map((c) => (
        <details className="report-row" key={c.repository}>
          <summary>
            <span>
              <strong>{c.title}</strong>
              <small>
                {encrypted[c.repository] &&
                  (encrypted[c.repository]?.locked ? "Key needed · " : "Protected · ")}
                {c.repository} · {c.version} · {practice ? "Course updated " : ""}
                {c.updated}
              </small>
            </span>
            <span>
              {c.reporting
                ? String(c.completed) +
                  " of " +
                  String(c.reporting) +
                  (practice ? " finished practice" : " completed")
                : "Awaiting coverage"}
            </span>
          </summary>
          <ProtectedSummary data={encrypted[c.repository]} />
          {c.reporting ? (
            <>
              <h3>{practice ? "Practice by module" : "Skills demonstrated"}</h3>
              {c.concepts.length === 0 && <p>No breakdown available.</p>}
              {c.concepts.map((s, i) => (
                <div key={i} className="concept-line">
                  <span>{s.title}</span>
                  <progress max={c.reporting ?? 1} value={s.proven} aria-label={s.title} />
                  <span>
                    {s.proven} of {c.reporting}
                  </span>
                </div>
              ))}
            </>
          ) : (
            <p>At least five valid reports are needed to display results.</p>
          )}
        </details>
      ))}
      {filtered.length > 10 && (
        <footer>
          <button className="btn" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          Page {page + 1} of {Math.ceil(filtered.length / 10)}
          <button
            className="btn"
            disabled={(page + 1) * 10 >= filtered.length}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </footer>
      )}
    </section>
  );
}

function ProtectedSummary({ data }: { data: TeachingView["encrypted"][string] | undefined }) {
  if (!data) return null;
  return (
    <section className="protected-summary">
      <h3>Course completion</h3>
      {data.published_at && (
        <small>Organization report · {new Date(data.published_at).toLocaleString()}</small>
      )}
      {data.locked ? (
        <p>
          Unlock your password store or restore the original trainer key for this course. GitHub
          sign-in alone cannot open past submissions.
        </p>
      ) : data.reporting !== null ? (
        <div className="concept-line">
          <span>Completed the full course</span>
          <progress
            max={data.reporting}
            value={data.completed ?? 0}
            aria-label="Course completion"
          />
          <strong>
            {data.completed} of {data.reporting}
          </strong>
        </div>
      ) : (
        <p>Completion appears after five matching encrypted reports sync.</p>
      )}
      {data.incomplete && !data.locked && (
        <p role="status">
          Some outcomes could not be verified. Only successfully decrypted reports are counted.
        </p>
      )}
    </section>
  );
}
