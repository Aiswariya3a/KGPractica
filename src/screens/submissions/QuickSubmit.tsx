import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { routes } from "../../app/routes";
import type { SubmitOutcome } from "../../ipc/bindings/SubmitOutcome";
import type { SubmitProgress } from "../../ipc/bindings/SubmitProgress";
import { Button } from "../../ui/components/Button";
import { CheckCircleIcon, GitHubIcon, UploadIcon } from "../../ui/icons";
import { errorText } from "../github/GitHubConnect";
import { GITHUB_STATUS_KEY, useGitHubServices } from "../github/services";
import { noticeText, shortSha, SUBMIT_STAGES } from "./submitText";

/**
 * "Submit to GitHub" where the learner finishes something: a lesson, a checked practice
 * question, a project's self-review, a checkpoint. Nothing is sent until the button is pressed
 * (AGENTS.md: pushing is an explicit learner action). It runs the same Rust submission as the
 * Submissions screen: fork check (ADR-0009), only `submissions/`, offline-safe.
 */
export function QuickSubmit({
  contentId,
  prompt,
}: {
  contentId: string;
  /** One short line, e.g. "Finished this lesson?" */
  prompt: string;
}) {
  const services = useGitHubServices();
  const queryClient = useQueryClient();
  const github = useQuery({ queryKey: GITHUB_STATUS_KEY, queryFn: services.status });
  const fork = useQuery({
    queryKey: ["fork", contentId],
    queryFn: () => services.getFork(contentId),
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

  if (github.isPending || fork.isPending) return null;
  const signedIn = !!github.data?.account;
  const destination = fork.data ? `${fork.data.owner}/${fork.data.repo}` : null;

  return (
    <section className="quick-submit" aria-label="Submit to GitHub">
      <span className="quick-submit-icon">
        <GitHubIcon />
      </span>
      <div className="quick-submit-body">
        <p className="quick-submit-title">{prompt}</p>
        {signedIn && destination ? (
          <p className="muted">
            Send your saved answers and progress to your public fork{" "}
            <span className="mono">{destination}</span>, so your trainer can see them.{" "}
            <Link to={routes.submissions}>What is sent</Link>
          </p>
        ) : (
          <p className="muted">
            Your work is saved on this computer. To send it to your trainer,{" "}
            <Link to={routes.submissions}>connect GitHub on the Submissions page</Link>.
          </p>
        )}
        {progress && (
          <p role="status" className="waiting">
            <span className="spinner" aria-hidden="true" /> {SUBMIT_STAGES[progress.stage]}
          </p>
        )}
        {outcome?.status === "submitted" && (
          <div role="status" className="quick-submit-done">
            <p>
              <CheckCircleIcon /> Submitted to GitHub as commit{" "}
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
            {outcome.notice && <p role="note">{noticeText(outcome.notice)}</p>}
          </div>
        )}
        {outcome?.status === "pending" && (
          <p role="alert">
            GitHub couldn&apos;t be reached, so nothing was sent. Nothing is lost: your work is
            saved on this computer. Submit again when you&apos;re online.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      {signedIn && destination && (
        <Button variant="secondary" onClick={() => void submit()} disabled={progress !== null}>
          <UploadIcon /> {progress ? "Submitting…" : "Submit to GitHub"}
        </Button>
      )}
    </section>
  );
}
