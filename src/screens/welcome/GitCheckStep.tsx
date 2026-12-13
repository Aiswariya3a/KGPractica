import type { GitCheck } from "../../ipc/bindings/GitCheck";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";

const GUIDANCE: Record<string, string> = {
  windows:
    "Download Git for Windows from git-scm.com and run the installer with the default options.",
  macos: "Open Terminal and run `xcode-select --install`, or install Git from git-scm.com.",
  linux:
    "Install Git with your package manager, for example `sudo apt install git` or `sudo dnf install git`.",
};

export function GitCheckStep({
  check,
  os,
  onRetry,
  retrying,
}: {
  check: GitCheck;
  os: string | undefined;
  onRetry: () => void;
  retrying: boolean;
}) {
  const title =
    check.status === "missing"
      ? "Git is needed to download courses"
      : check.status === "too_old"
        ? `Git ${check.minimum} or newer is needed`
        : "Git could not be checked";
  return (
    <StateView
      kind="unsupported"
      title={title}
      actions={
        <Button variant="primary" onClick={onRetry} disabled={retrying}>
          {retrying ? "Checking…" : "Check again"}
        </Button>
      }
    >
      {check.status === "too_old" && check.version && <p>This computer has Git {check.version}.</p>}
      {check.status === "error" && check.message && <p>{check.message}</p>}
      <p>{GUIDANCE[os ?? ""] ?? "Install Git from git-scm.com."}</p>
      <p className="muted">
        KGPractica uses Git only to download courses and, later, to submit your work.
      </p>
    </StateView>
  );
}
