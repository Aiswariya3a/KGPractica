import type { IntegrityNotice } from "../../ipc/bindings/IntegrityNotice";
import type { SubmitProgress } from "../../ipc/bindings/SubmitProgress";

/** Wording shared by the Submissions screen and the in-place Submit buttons. */
export const SUBMIT_STAGES: Record<SubmitProgress["stage"], string> = {
  checking: "Checking your fork on GitHub…",
  preparing: "Preparing your work…",
  pushing: "Sending to GitHub…",
  done: "Done.",
};

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

export function noticeText(notice: IntegrityNotice): string {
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
