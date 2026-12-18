import type { AppError } from "../ipc/bindings/AppError";

/** Learner-facing wording for an IPC error. The Rust message is already redacted. */
export function describeError(error: AppError): string {
  switch (error.code) {
    case "repository_not_found":
      return "We couldn't find a course at that address. Check it with your trainer.";
    case "ref_not_found":
      return "That release or branch no longer exists. Go back and choose another.";
    case "network":
      return "GitHub can't be reached right now. Check your internet connection and try again. Courses you already installed still work offline.";
    case "timeout":
      return "This took too long and was stopped. Try again when your connection is better.";
    case "git_missing":
      return "Git isn't installed. Install Git, then check again.";
    case "git_too_old":
      return "Your Git is too old. Update Git, then check again.";
    case "not_connected":
      return `${error.message} Use “Connect GitHub” in Settings → Profile & GitHub.`;
    case "verification_failed":
      return "The download could not be confirmed as genuine. Nothing was installed. Try again later; if it keeps failing, tell your trainer.";
    case "unsupported":
      return `${error.message}. Update KGPractica to use this part of the course.`;
    case "already_installed":
    case "invalid_argument":
    case "not_found":
    case "storage_unavailable":
    case "content_invalid":
    case "internal":
      return error.message;
  }
}
