import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { LinkProgress } from "../../ipc/bindings/LinkProgress";
import type { IntegrityNotice } from "../../ipc/bindings/IntegrityNotice";
import type { SubmitOutcome } from "../../ipc/bindings/SubmitOutcome";
import type { SubmitProgress } from "../../ipc/bindings/SubmitProgress";
import { Button } from "../../ui/components/Button";
import { Dialog } from "../../ui/components/Dialog";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { errorText, GitHubConnect } from "../github/GitHubConnect";
import { GITHUB_STATUS_KEY, LINK_STAGES } from "../github/services";
import type { GitHubServices } from "../github/services";
import { IntegrityBanner } from "../progress/IntegrityNotices";

export type { GitHubServices } from "../github/services";

function GitHubCard({ services }: { services: GitHubServices }) {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: GITHUB_STATUS_KEY, queryFn: services.status });
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  async function disconnect() {
    setConfirmDisconnect(false);
    await services.disconnect();
    void queryClient.invalidateQueries({ queryKey: GITHUB_STATUS_KEY });
  }

  if (status.isPending) return <p role="status">Checking GitHub…</p>;
  if (status.isError) return <p role="alert">{errorText(status.error)}</p>;
  const s = status.data;

  return (
    <section className="card" aria-labelledby="github-title">
      <h2 id="github-title">GitHub account</h2>
      {!s.configured ? (
        <p role="note">
          GitHub sign-in is not set up in this build of KGPractica. Your progress is still saved on
          this computer.
        </p>
      ) : s.account ? (
        <>
          <p>
            <StatusBadge tone="success">Connected</StatusBadge> Signed in as{" "}
            <strong>@{s.account.login}</strong>.
          </p>
          {!s.persistent && (
            <p className="muted">
              This computer has no credential store, so you will need to connect again next time you
              open KGPractica.
            </p>
          )}
          <Button onClick={() => setConfirmDisconnect(true)}>Disconnect</Button>
        </>
      ) : (
        <>
          <p>
            Connect your GitHub account to send your work to your trainer. KGPractica asks only for
            access to public repositories, and keeps the sign-in in your computer&apos;s credential
            store, never in your files.
          </p>
          <GitHubConnect services={services} />
        </>
      )}
      {confirmDisconnect && (
        <Dialog
          title="Disconnect GitHub?"
          onCancel={() => setConfirmDisconnect(false)}
          actions={
            <>
              <Button variant="primary" onClick={() => void disconnect()}>
                Disconnect
              </Button>
              <Button onClick={() => setConfirmDisconnect(false)}>Cancel</Button>
            </>
          }
        >
          <p>
            KGPractica forgets the sign-in on this computer. Your fork and anything you already
            submitted stay on GitHub. To remove KGPractica&apos;s access completely, revoke it in
            your GitHub settings under Applications.
          </p>
        </Dialog>
      )}
    </section>
  );
}

function ForkCard({
  contentId,
  login,
  services,
}: {
  contentId: string;
  login: string;
  services: GitHubServices;
}) {
  const queryClient = useQueryClient();
  const fork = useQuery({
    queryKey: ["fork", contentId],
    queryFn: () => services.getFork(contentId),
  });
  const [progress, setProgress] = useState<LinkProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const working = progress !== null && progress.stage !== "done";

  async function link() {
    setError(null);
    setProgress({ stage: "finding_fork" });
    try {
      const record = await services.linkFork(contentId, setProgress);
      queryClient.setQueryData(["fork", contentId], record);
    } catch (e: unknown) {
      setError(errorText(e));
    } finally {
      setProgress(null);
    }
  }

  if (fork.isPending) return <p role="status">Checking your submission repository…</p>;
  return (
    <section className="card" aria-labelledby="fork-title">
      <h2 id="fork-title">Submission repository</h2>
      {fork.data ? (
        <>
          <p>
            <StatusBadge tone="success">Ready</StatusBadge> Your work is submitted to your fork of
            this course.
          </p>
          <dl className="dl-grid">
            <dt>Repository</dt>
            <dd>
              <a
                href={fork.data.html_url}
                onClick={(e) => {
                  e.preventDefault();
                  void services.openUrl(fork.data?.html_url ?? "");
                }}
              >
                {fork.data.owner}/{fork.data.repo}
              </a>
            </dd>
            <dt>Branch</dt>
            <dd>{fork.data.default_branch}</dd>
            <dt>Visibility</dt>
            <dd>Public: anyone, including your trainer, can see what you submit.</dd>
          </dl>
        </>
      ) : (
        <>
          <p>
            KGPractica submits your work to your own <strong>public</strong> copy (fork) of the
            course on GitHub, at <code>github.com/{login}/…</code>, branch <code>main</code>. It
            only ever writes to the <code>submissions/</code> folder, and only when you choose to
            submit.
          </p>
          <div className="btn-row">
            <Button variant="primary" onClick={() => void link()} disabled={working}>
              {working ? "Setting up…" : "Create my submission repository"}
            </Button>
          </div>
        </>
      )}
      {progress && (
        <p role="status" className="muted">
          {LINK_STAGES[progress.stage]}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

const SUBMIT_STAGES: Record<SubmitProgress["stage"], string> = {
  checking: "Checking your fork on GitHub…",
  preparing: "Preparing your work…",
  pushing: "Sending to GitHub…",
  done: "Done.",
};

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatTime(rfc3339: string): string {
  const d = new Date(rfc3339);
  return Number.isNaN(d.getTime()) ? rfc3339 : d.toLocaleString();
}

/** Plain, non-blaming wording for what the check before submitting found (ADR-0009). */
function noticeText(notice: IntegrityNotice): string {
  switch (notice.kind) {
    case "restored":
      return `Changes not made by KGPractica were found in your submissions folder (${
        notice.foreign_commits.map(shortSha).join(", ") || "unknown commits"
      }). KGPractica put your saved work back with a new commit. The earlier commits stay in the history, and the change is noted in your attempt record. Your progress here is unchanged.`;
    case "history_rewritten":
      return "Your fork's history changed since your last submission (for example, after a force-push). KGPractica added your saved work back with a new commit and noted the change in your attempt record. Your progress here is unchanged.";
    case "database_restored":
      return "The progress on this computer is older than what it already submitted, so it was changed or restored from an older copy. KGPractica put your submitted work back with a new commit, and the change is noted in your attempt record.";
    case "installation_changed":
      return "Your fork has a submission from another computer or installation of KGPractica. This submission was added after it, and the change is noted in your attempt record.";
  }
}

function SubmitCard({ contentId, services }: { contentId: string; services: GitHubServices }) {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ["submission-status", contentId],
    queryFn: () => services.submissionStatus(contentId),
  });
  const linked = status.data?.fork != null;
  const preview = useQuery({
    queryKey: ["submission-preview", contentId],
    queryFn: () => services.submissionPreview(contentId),
    enabled: linked,
  });
  const [progress, setProgress] = useState<SubmitProgress | null>(null);
  const [outcome, setOutcome] = useState<SubmitOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setOutcome(null);
    setProgress({ stage: "checking" });
    try {
      setOutcome(await services.submitWork(contentId, setProgress));
    } catch (e: unknown) {
      setError(errorText(e));
    } finally {
      setProgress(null);
      void queryClient.invalidateQueries({ queryKey: ["submission-status", contentId] });
      void queryClient.invalidateQueries({ queryKey: ["submission-preview", contentId] });
    }
  }

  if (status.isPending) return <p role="status">Checking your submissions…</p>;
  if (status.isError) return <p role="alert">{errorText(status.error)}</p>;
  if (!linked) return null;
  const s = status.data;
  const p = preview.data;

  return (
    <>
      <IntegrityBanner flags={s.flags} />
      <section className="card" aria-labelledby="submit-title">
        <h2 id="submit-title">Submit your work</h2>
        {s.last ? (
          <p>
            <StatusBadge tone="success">Submitted</StatusBadge> Last submitted{" "}
            {formatTime(s.last.confirmed_at)}, commit{" "}
            <a
              href={`${s.last.remote_url}/commit/${s.last.commit_sha}`}
              onClick={(e) => {
                e.preventDefault();
                void services.openUrl(
                  `${s.last?.remote_url ?? ""}/commit/${s.last?.commit_sha ?? ""}`,
                );
              }}
            >
              {shortSha(s.last.commit_sha)}
            </a>
            .
          </p>
        ) : (
          <p>You haven&apos;t submitted yet.</p>
        )}
        {s.pending && !outcome && (
          <p role="note">
            <StatusBadge tone="warning">Not sent</StatusBadge> Your last submission didn&apos;t
            reach GitHub
            {s.pending.last_error ? ` (${s.pending.last_error})` : ""}. Your work is saved on this
            computer. Submit again to retry.
          </p>
        )}
        {preview.isError && <p role="alert">{errorText(preview.error)}</p>}
        {p && (
          <>
            <h3>What will be sent</h3>
            <p>
              To <strong>{p.destination}</strong>, branch <code>{p.branch}</code>.{" "}
              <strong>Public:</strong> anyone, including your trainer, can see it.
              {s.last &&
                (p.new_events > 0
                  ? ` ${p.new_events} new ${p.new_events === 1 ? "record" : "records"} since your last submission.`
                  : " Nothing new since your last submission, apart from saved code.")}
            </p>
            <ul className="file-list" aria-label="Files to submit">
              {p.files.map((f) => (
                <li key={f.path}>
                  <code>{f.path}</code> <span className="muted">({formatBytes(f.bytes)})</span>
                  {f.path.startsWith("submissions/integrity/") && (
                    <span className="muted">
                      {" "}
                      Integrity record, encrypted, readable only by your trainer.
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <p className="muted">
              Your trainer receives your answers, code and attempt history, not just scores. The
              record is tamper-evident, not tamper-proof: changes to it can be noticed, but not
              prevented. Nothing outside the <code>submissions/</code> folder is changed, and
              nothing is ever deleted.
            </p>
          </>
        )}
        <div className="btn-row">
          <Button
            variant="primary"
            onClick={() => void submit()}
            disabled={progress !== null || !p}
          >
            {progress ? "Submitting…" : "Submit to GitHub"}
          </Button>
        </div>
        {progress && (
          <p role="status" className="muted">
            {SUBMIT_STAGES[progress.stage]}
          </p>
        )}
        {outcome?.status === "submitted" && (
          <div role="status">
            <p>
              <StatusBadge tone="success">Submitted</StatusBadge> Your work is on GitHub as commit{" "}
              <a
                href={outcome.commit_url}
                onClick={(e) => {
                  e.preventDefault();
                  void services.openUrl(outcome.commit_url);
                }}
              >
                {shortSha(outcome.record.commit_sha)}
              </a>
              .
            </p>
            {outcome.notice && (
              <p role="note">
                <StatusBadge tone="info">Note</StatusBadge> {noticeText(outcome.notice)}
              </p>
            )}
          </div>
        )}
        {outcome?.status === "pending" && (
          <p role="alert">
            GitHub couldn&apos;t be reached, so nothing was sent. Nothing is lost: your work is
            saved on this computer. Submit again when you&apos;re online.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    </>
  );
}

/** Submissions (ARCHITECTURE §9): GitHub account and the learner's fork. */
export function SubmissionsScreen({
  contentId,
  services,
}: {
  contentId: string;
  services: GitHubServices;
}) {
  const status = useQuery({ queryKey: GITHUB_STATUS_KEY, queryFn: services.status });
  return (
    <>
      <h1>Submissions</h1>
      <p className="muted">
        Your progress is always saved on this computer first. Submitting sends a copy of your
        answers and attempt history to GitHub for your trainer.
      </p>
      <GitHubCard services={services} />
      {status.data?.account && (
        <ForkCard contentId={contentId} login={status.data.account.login} services={services} />
      )}
      {status.data?.account && <SubmitCard contentId={contentId} services={services} />}
    </>
  );
}
