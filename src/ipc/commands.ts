// Typed wrappers for every Tauri command. UI code calls these, never `invoke` directly.
// The list must match REGISTERED_COMMANDS in src-tauri/src/commands/mod.rs (checked by a test).

import { Channel, invoke } from "@tauri-apps/api/core";
import type { AppError } from "./bindings/AppError";
import type { AppInfo } from "./bindings/AppInfo";
import type { CourseList } from "./bindings/CourseList";
import type { CoursePreview } from "./bindings/CoursePreview";
import type { ErrorCode } from "./bindings/ErrorCode";
import type { GitCheck } from "./bindings/GitCheck";
import type { InstallResult } from "./bindings/InstallResult";
import type { InstallStage } from "./bindings/InstallStage";

export const COMMAND_NAMES = [
  "get_app_info",
  "check_git",
  "preview_course_source",
  "install_course",
  "list_courses",
  "select_course",
] as const;
export type CommandName = (typeof COMMAND_NAMES)[number];

// A Record over the generated union: adding a Rust ErrorCode without listing it here fails
// type-checking.
const ERROR_CODES: Record<ErrorCode, true> = {
  invalid_argument: true,
  internal: true,
  git_missing: true,
  git_too_old: true,
  repository_not_found: true,
  ref_not_found: true,
  network: true,
  timeout: true,
  already_installed: true,
  not_found: true,
  storage_unavailable: true,
};

function isErrorCode(value: string): value is ErrorCode {
  return Object.hasOwn(ERROR_CODES, value);
}

/** Narrows an unknown rejection value from IPC into an AppError (trust boundary). */
export function toAppError(value: unknown): AppError {
  if (typeof value === "object" && value !== null && "code" in value && "message" in value) {
    const { code, message } = value as { code: unknown; message: unknown };
    if (typeof code === "string" && isErrorCode(code) && typeof message === "string") {
      return { code, message };
    }
  }
  return { code: "internal", message: "An unexpected error occurred." };
}

async function call<T>(command: CommandName, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error: unknown) {
    throw toAppError(error);
  }
}

export function getAppInfo(): Promise<AppInfo> {
  return call<AppInfo>("get_app_info");
}

export function checkGit(): Promise<GitCheck> {
  return call<GitCheck>("check_git");
}

export function previewCourseSource(url: string): Promise<CoursePreview> {
  return call<CoursePreview>("preview_course_source", { url });
}

export function installCourse(
  url: string,
  refName: string,
  onProgress: (stage: InstallStage) => void,
): Promise<InstallResult> {
  const channel = new Channel<InstallStage>();
  channel.onmessage = onProgress;
  return call<InstallResult>("install_course", { url, refName, onProgress: channel });
}

export function listCourses(): Promise<CourseList> {
  return call<CourseList>("list_courses");
}

export function selectCourse(contentId: string): Promise<CourseList> {
  return call<CourseList>("select_course", { contentId });
}
