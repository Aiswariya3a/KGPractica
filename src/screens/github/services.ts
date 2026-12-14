import { createContext, useContext } from "react";
import type { DeviceStart } from "../../ipc/bindings/DeviceStart";
import type { ForkRecord } from "../../ipc/bindings/ForkRecord";
import type { GitHubStatus } from "../../ipc/bindings/GitHubStatus";
import type { LinkProgress } from "../../ipc/bindings/LinkProgress";
import type { SignInPoll } from "../../ipc/bindings/SignInPoll";
import type { SubmissionPreview } from "../../ipc/bindings/SubmissionPreview";
import type { SubmissionStatus } from "../../ipc/bindings/SubmissionStatus";
import type { SubmitOutcome } from "../../ipc/bindings/SubmitOutcome";
import type { SubmitProgress } from "../../ipc/bindings/SubmitProgress";
import {
  getFork,
  githubDisconnect,
  githubSignInPoll,
  githubSignInStart,
  githubStatus,
  linkFork,
  openExternalUrl,
  submissionPreview,
  submissionStatus,
  submitWork,
} from "../../ipc/commands";

/** What the GitHub screens need from the app; tests substitute fakes. */
export interface GitHubServices {
  status: () => Promise<GitHubStatus>;
  start: () => Promise<DeviceStart>;
  poll: () => Promise<SignInPoll>;
  disconnect: () => Promise<void>;
  getFork: (contentId: string) => Promise<ForkRecord | null>;
  linkFork: (contentId: string, onProgress: (p: LinkProgress) => void) => Promise<ForkRecord>;
  openUrl: (url: string) => Promise<void>;
  copy: (text: string) => Promise<void>;
  submissionStatus: (contentId: string) => Promise<SubmissionStatus>;
  submissionPreview: (contentId: string) => Promise<SubmissionPreview>;
  submitWork: (
    contentId: string,
    onProgress: (p: SubmitProgress) => void,
  ) => Promise<SubmitOutcome>;
}

export const GITHUB_SERVICES: GitHubServices = {
  status: githubStatus,
  start: githubSignInStart,
  poll: githubSignInPoll,
  disconnect: githubDisconnect,
  getFork,
  linkFork,
  // Rust checks every address before opening the system browser.
  openUrl: openExternalUrl,
  copy: (text) => navigator.clipboard.writeText(text),
  submissionStatus,
  submissionPreview,
  submitWork,
};

export const GitHubServicesContext = createContext<GitHubServices>(GITHUB_SERVICES);

export function useGitHubServices(): GitHubServices {
  return useContext(GitHubServicesContext);
}

export const GITHUB_STATUS_KEY = ["github-status"] as const;

export const LINK_STAGES: Record<LinkProgress["stage"], string> = {
  finding_fork: "Looking for your fork on GitHub…",
  waiting_for_github: "GitHub is creating your fork…",
  cloning: "Copying your fork to this computer…",
  done: "Done.",
};
