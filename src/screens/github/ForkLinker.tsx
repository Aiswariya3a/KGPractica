import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ForkRecord } from "../../ipc/bindings/ForkRecord";
import type { LinkProgress } from "../../ipc/bindings/LinkProgress";
import { Button } from "../../ui/components/Button";
import { errorText } from "./GitHubConnect";
import { LINK_STAGES } from "./services";
import type { GitHubServices } from "./services";

/**
 * Finds or creates the learner's public fork of the course and clones it (ADR-0011). With
 * `auto`, it starts at once; a failure keeps the course installed and offers Try again.
 */
export function ForkLinker({
  contentId,
  services,
  auto = false,
  onLinked,
}: {
  contentId: string;
  services: GitHubServices;
  auto?: boolean;
  onLinked: (fork: ForkRecord) => void;
}) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<LinkProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  async function link() {
    setError(null);
    setProgress({ stage: "finding_fork" });
    try {
      const record = await services.linkFork(contentId, setProgress);
      queryClient.setQueryData(["fork", contentId], record);
      onLinked(record);
    } catch (e: unknown) {
      setError(errorText(e));
    } finally {
      setProgress(null);
    }
  }

  useEffect(() => {
    if (auto && !started.current) {
      started.current = true;
      void link();
    }
    // Start once, when shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  const working = progress !== null;
  return (
    <div className="fork-linker">
      {working ? (
        <p role="status" className="waiting">
          <span className="spinner" aria-hidden="true" /> {LINK_STAGES[progress.stage]}
        </p>
      ) : (
        <div className="btn-row">
          <Button variant="primary" onClick={() => void link()}>
            {error ? "Try again" : "Set up my GitHub copy"}
          </Button>
        </div>
      )}
      {error && (
        <div role="alert" className="notice notice-danger">
          <p>{error}</p>
          <p className="muted">
            The course is installed on this computer. Check your internet connection, then try
            again.
          </p>
        </div>
      )}
    </div>
  );
}
