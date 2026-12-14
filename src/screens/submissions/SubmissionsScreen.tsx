import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { LinkProgress } from "../../ipc/bindings/LinkProgress";
import type { SubmitOutcome } from "../../ipc/bindings/SubmitOutcome";
import type { SubmitProgress } from "../../ipc/bindings/SubmitProgress";
import { Button } from "../../ui/components/Button";
import { Dialog } from "../../ui/components/Dialog";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { errorText, GitHubConnect } from "../github/GitHubConnect";
import { GITHUB_STATUS_KEY, LINK_STAGES } from "../github/services";
import type { GitHubServices } from "../github/services";
import { IntegrityBanner } from "../progress/IntegrityNotices";
import { SubmissionDetails } from "./SubmissionDetails";
import { noticeText, sentAt, SUBMIT_STAGES } from "./submitText";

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
              This computer has no secure password store, so you will need to connect again next
              time you open KGPractica.
            </p>
          )}
          <Button onClick={() => setConfirmDisconnect(true)}>Disconnect</Button>
        </>
      ) : (
        <>
          <p>
            Connect your GitHub account to send your work to your trainer. KGPractica keeps the
            sign-in in your computer&apos;s secure password store, never in your files.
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
            KGPractica forgets the sign-in on this computer. Anything you already submitted stays on
            GitHub. To remove KGPractica&apos;s access completely, revoke it in your GitHub settings
            under Applications.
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

  if (fork.isPending) return <p role="status">Checking your submission space…</p>;
  return (
    <section className="card" aria-labelledby="fork-title">
      <h2 id="fork-title">Your submission space</h2>
      {fork.data ? (
        <>
          <p>
            <StatusBadge tone="success">Ready</StatusBadge> Your work goes to your own copy of this
            course on GitHub, where your trainer can see it.
          </p>
          <SubmissionDetails fork={fork.data} openUrl={services.openUrl} />
        </>
      ) : (
        <>
          <p>
            KGPractica makes your own <strong>public</strong> copy of this course on your GitHub
            account (@{login}). It only adds your submissions, and only when you choose to submit.
          </p>
          <div className="btn-row">
            <Button variant="primary" onClick={() => void link()} disabled={working}>
              {working ? "Setting up…" : "Set up my submission space"}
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
            <StatusBadge tone="success">Submitted</StatusBadge> Last sent to your trainer{" "}
            {sentAt(s.last.confirmed_at)}.
          </p>
        ) : (
          <p>You haven&apos;t submitted yet.</p>
        )}
        {s.pending && !outcome && (
          <p role="note">
            <StatusBadge tone="warning">Not sent</StatusBadge> Your last submission didn&apos;t
            reach GitHub. Your work is saved on this computer. Submit again to retry.
          </p>
        )}
        {preview.isError && <p role="alert">{errorText(preview.error)}</p>}
        {p && (
          <>
            <h3>What will be sent</h3>
            <p>
              Your answers, your code, and your progress and attempt history, not just scores.
              {p.files.some((f) => f.path.startsWith("submissions/integrity/")) &&
                " It also includes a private note that only your trainer can read."}{" "}
              Submissions are <strong>public</strong> on GitHub: your trainer, and anyone with the
              link, can see them.
              {s.last &&
                (p.new_events > 0
                  ? ` ${p.new_events} new ${p.new_events === 1 ? "record" : "records"} since your last submission.`
                  : " Nothing new since your last submission, apart from saved code.")}
            </p>
          </>
        )}
        {s.fork && (
          <SubmissionDetails
            fork={s.fork}
            preview={p}
            last={s.last}
            pending={s.pending}
            openUrl={services.openUrl}
          />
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
              <StatusBadge tone="success">Submitted</StatusBadge> Sent to your trainer at{" "}
              {sentAt(outcome.record.confirmed_at)}.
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

/** Submissions (ARCHITECTURE §9): GitHub account, the learner's fork, and submitting. */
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
        answers and progress to your trainer through GitHub.
      </p>
      <GitHubCard services={services} />
      {status.data?.account && (
        <ForkCard contentId={contentId} login={status.data.account.login} services={services} />
      )}
      {status.data?.account && <SubmitCard contentId={contentId} services={services} />}
    </>
  );
}
