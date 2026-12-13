// Typed wrappers for every Tauri command. UI code calls these, never `invoke` directly.
// The list must match REGISTERED_COMMANDS in src-tauri/src/commands/mod.rs (checked by a test).

import { invoke } from "@tauri-apps/api/core";
import type { AppError } from "./bindings/AppError";
import type { AppInfo } from "./bindings/AppInfo";
import type { ErrorCode } from "./bindings/ErrorCode";

export const COMMAND_NAMES = ["get_app_info"] as const;
export type CommandName = (typeof COMMAND_NAMES)[number];

const ERROR_CODES: readonly ErrorCode[] = ["invalid_argument", "internal"];

/** Narrows an unknown rejection value from IPC into an AppError (trust boundary). */
export function toAppError(value: unknown): AppError {
  if (typeof value === "object" && value !== null && "code" in value && "message" in value) {
    const { code, message } = value as { code: unknown; message: unknown };
    if (
      typeof code === "string" &&
      (ERROR_CODES as readonly string[]).includes(code) &&
      typeof message === "string"
    ) {
      return { code: code as ErrorCode, message };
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
