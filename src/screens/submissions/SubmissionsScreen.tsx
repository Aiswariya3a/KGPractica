import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { describeError } from "../../app/errors";
import type { AppError } from "../../ipc/bindings/AppError";
import type { DeviceStart } from "../../ipc/bindings/DeviceStart";
import type { ForkRecord } from "../../ipc/bindings/ForkRecord";
import type { GitHubStatus } from "../../ipc/bindings/GitHubStatus";
import type { LinkProgress } from "../../ipc/bindings/LinkProgress";
import type { SignInPoll } from "../../ipc/bindings/SignInPoll";
import { Button } from "../../ui/components/Button";
import { Dialog } from "../../ui/components/Dialog";
import { StatusBadge } from "../../ui/components/StatusBadge";

/** What the screen needs from the app; tests substitute fakes. */
export interface GitHubServices {
  status: () => Promise<GitHubStatus>;
  start: () => Promise<DeviceStart>;
  poll: () => Promise<SignInPoll>;
  disconnect: () => Promise<void>;
  getFork: (contentId: string) => Promise<ForkRecord | null>;
  linkFork: (contentId: string, onProgress: (p: LinkProgress) => void) => Promise<ForkRecord>;
  openUrl: (url: string) => Promise<void>;
  copy: (text: string) => Promise<void>;
}

function isAppError(e: unknown): e is AppError {
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}

function errorText(e: unknown): string {
  return isAppError(e) ? describeError(e) : "Something went wrong. Try again.";
}

type SignIn =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "waiting"; device: DeviceStart }
  | { kind: "expired" }
  | { kind: "denied" }
  | { kind: "error"; message: string };

function GitHubCard({ services }: { services: GitHubServices }) {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ["github-status"], queryFn: services.status });
  const [signIn, setSignIn] = useState<SignIn>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function schedulePoll(seconds: number) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      services.poll().then(
        (r) => {
          if (r.status === "pending") schedulePoll(r.interval);
          else if (r.status === "connected") {
            setSignIn({ kind: "idle" });
            void queryClient.invalidateQueries({ queryKey: ["github-status"] });
          } else setSignIn({ kind: r.status });
        },
        (e: unknown) => setSignIn({ kind: "error", message: errorText(e) }),
      );
    }, seconds * 1000);
  }

  async function start() {
    setSignIn({ kind: "starting" });
    setCopied(false);
    try {
      const device = await services.start();
      setSignIn({ kind: "waiting", device });
      schedulePoll(device.interval);
    } catch (e: unknown) {
      setSignIn({ kind: "error", message: errorText(e) });
    }
  }

  async function disconnect() {
    setConfirmDisconnect(false);
    await services.disconnect();
    void queryClient.invalidateQueries({ queryKey: ["github-status"] });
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
          {signIn.kind === "waiting" ? (
            <div className="device-code" role="status">
              <p>
                Enter this code on GitHub:{" "}
                <span className="code-big">{signIn.device.user_code}</span>
              </p>
              <div className="btn-row">
                <Button
                  onClick={() => {
                    void services.copy(signIn.device.user_code).then(() => setCopied(true));
                  }}
                >
                  {copied ? "Copied" : "Copy the code"}
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void services.openUrl(signIn.device.verification_uri)}
                >
                  Open GitHub
                </Button>
              </div>
              <p className="muted">Waiting for you to approve KGPractica on GitHub…</p>
            </div>
          ) : (
            <div className="btn-row">
              <Button
                variant="primary"
                onClick={() => void start()}
                disabled={signIn.kind === "starting"}
              >
                {signIn.kind === "starting" ? "Starting…" : "Connect GitHub"}
              </Button>
            </div>
          )}
          {signIn.kind === "expired" && (
            <p role="alert">
              The code expired before it was approved. Connect again for a new code.
            </p>
          )}
          {signIn.kind === "denied" && (
            <p role="alert">
              The sign-in was cancelled on GitHub. You can connect again at any time.
            </p>
          )}
          {signIn.kind === "error" && <p role="alert">{signIn.message}</p>}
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

const STAGES: Record<LinkProgress["stage"], string> = {
  finding_fork: "Looking for your fork on GitHub…",
  waiting_for_github: "GitHub is creating your fork…",
  cloning: "Copying your fork to this computer…",
  done: "Done.",
};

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
          {STAGES[progress.stage]}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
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
  const status = useQuery({ queryKey: ["github-status"], queryFn: services.status });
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
      <section className="card" aria-labelledby="submit-title">
        <h2 id="submit-title">Submit your work</h2>
        <p className="muted">Submitting arrives in the next update of KGPractica.</p>
      </section>
    </>
  );
}
