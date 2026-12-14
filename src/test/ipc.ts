import { mockIPC } from "@tauri-apps/api/mocks";
import type { InstalledCourse } from "../ipc/bindings/InstalledCourse";

export type Handler = (args: Record<string, unknown>) => unknown;

/** Mocks IPC with per-command handlers; unknown commands fail the test loudly. */
export function mockCommands(handlers: Record<string, Handler>): string[] {
  const calls: string[] = [];
  mockIPC((cmd, args) => {
    calls.push(cmd);
    // The ADR-0014 startup check runs behind every Shell screen; clean unless a test says otherwise.
    const handler = handlers[cmd] ?? (cmd === "check_integrity" ? () => [] : undefined);
    if (!handler) throw new Error(`unexpected command ${cmd}`);
    return handler((args ?? {}) as Record<string, unknown>);
  });
  return calls;
}

export const APP_INFO = { name: "KGPractica", version: "0.1.0", os: "windows", arch: "x86_64" };

export function course(id = "python-basics", title = "Python Basics"): InstalledCourse {
  return {
    content_id: id,
    title,
    source_url: `https://github.com/kgkite/${id}`,
    ref_name: "v1.0.0",
    commit_sha: "a".repeat(40),
    content_version: "1.0.0",
    installed_at: "2026-12-13T10:00:00Z",
    updated_at: "2026-12-13T10:00:00Z",
  };
}
