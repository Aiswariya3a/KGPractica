/**
 * Removes network and persistent-storage access from a runtime worker after its engine has
 * loaded (ADR-0015). The worker also inherits the app's Content-Security-Policy because it is
 * started from a `blob:` URL, and it never has IPC access: these stubs are defense in depth.
 */
export const BLOCKED_GLOBALS = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "WebTransport",
  "importScripts",
  "indexedDB",
  "caches",
] as const;

export function lockDownNetwork(scope: object = globalThis): void {
  for (const name of BLOCKED_GLOBALS) {
    const stub = function blocked(): never {
      throw new Error(`${name} is not available to programs in KGPractica`);
    };
    Object.defineProperty(scope, name, { value: stub, writable: false, configurable: false });
  }
}
