import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { describeError } from "../../app/errors";
import type { AppError } from "../../ipc/bindings/AppError";
import type { DeviceStart } from "../../ipc/bindings/DeviceStart";
import { Button } from "../../ui/components/Button";
import { CopyIcon, GitHubIcon } from "../../ui/icons";
import { GITHUB_STATUS_KEY } from "./services";
import type { GitHubServices } from "./services";

function isAppError(e: unknown): e is AppError {
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}

export function errorText(e: unknown): string {
  return isAppError(e) ? describeError(e) : "Something went wrong. Try again.";
}

type SignIn =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "waiting"; device: DeviceStart }
  | { kind: "expired" }
  | { kind: "denied" }
  | { kind: "error"; message: string };

/**
 * GitHub's device sign-in (ADR-0010): the learner enters a short code on github.com. The token
 * stays in Rust and the credential store; this component never sees it.
 */
export function GitHubConnect({
  services,
  onConnected,
}: {
  services: GitHubServices;
  onConnected?: () => void;
}) {
  const queryClient = useQueryClient();
  const [signIn, setSignIn] = useState<SignIn>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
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
            void queryClient.invalidateQueries({ queryKey: GITHUB_STATUS_KEY });
            onConnected?.();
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

  return (
    <div className="github-connect">
      {signIn.kind === "waiting" ? (
        <div className="device-code" role="status">
          <p>Enter this code on GitHub:</p>
          <p className="code-big">{signIn.device.user_code}</p>
          <div className="btn-row">
            <Button
              onClick={() => {
                void services.copy(signIn.device.user_code).then(() => setCopied(true));
              }}
            >
              <CopyIcon /> {copied ? "Copied" : "Copy the code"}
            </Button>
            <Button
              variant="primary"
              onClick={() => void services.openUrl(signIn.device.verification_uri)}
            >
              Open GitHub
            </Button>
          </div>
          <p className="muted waiting">
            <span className="spinner" aria-hidden="true" /> Waiting for you to approve KGPractica on
            GitHub…
          </p>
        </div>
      ) : (
        <div className="btn-row">
          <Button
            variant="primary"
            onClick={() => void start()}
            disabled={signIn.kind === "starting"}
          >
            <GitHubIcon /> {signIn.kind === "starting" ? "Starting…" : "Connect GitHub"}
          </Button>
        </div>
      )}
      {signIn.kind === "expired" && (
        <p role="alert">The code expired before it was approved. Connect again for a new code.</p>
      )}
      {signIn.kind === "denied" && (
        <p role="alert">The sign-in was cancelled on GitHub. You can connect again at any time.</p>
      )}
      {signIn.kind === "error" && <p role="alert">{signIn.message}</p>}
    </div>
  );
}

/** Shown when this build has no GitHub client id: setup cannot continue (ADR-0019). */
export function GitHubNotConfigured() {
  return (
    <div role="note" className="notice notice-warning">
      <p>
        <strong>GitHub sign-in is not set up in this copy of KGPractica.</strong>
      </p>
      <p>
        Courses need a GitHub account so your trainer can follow your work. Ask your trainer for an
        up-to-date copy of the app. (Trainers: the build needs the GitHub OAuth App client id; see
        &ldquo;Register the GitHub OAuth App&rdquo; in the KGPractica guides.)
      </p>
    </div>
  );
}
