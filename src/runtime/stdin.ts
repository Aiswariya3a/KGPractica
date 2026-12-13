/**
 * Interactive standard input over a SharedArrayBuffer (ADR-0015). The worker blocks in
 * `Atomics.wait` until the app writes a line (or end-of-file) for it. Needs cross-origin
 * isolation (COOP/COEP); without it the app falls back to input given before the run.
 *
 * Layout: Int32 [0] = state (0 empty, 1 line ready, 2 end-of-file, 3 cancelled),
 * Int32 [1] = byte length; then up to LINE_BYTES of UTF-8.
 */
export const LINE_BYTES = 64 * 1024;
const HEADER_BYTES = 8;

export const enum StdinState {
  Empty = 0,
  Line = 1,
  Eof = 2,
  Cancelled = 3,
}

export function interactiveInputAvailable(): boolean {
  return typeof SharedArrayBuffer !== "undefined" && globalThis.crossOriginIsolated === true;
}

export function createStdinBuffer(): SharedArrayBuffer {
  return new SharedArrayBuffer(HEADER_BYTES + LINE_BYTES);
}

/** App side: hands one line, or end-of-file, to a waiting worker. */
export function writeStdin(buffer: SharedArrayBuffer, line: string | null): void {
  const header = new Int32Array(buffer, 0, 2);
  if (line === null) {
    Atomics.store(header, 1, 0);
    Atomics.store(header, 0, StdinState.Eof);
  } else {
    const bytes = new TextEncoder().encode(line);
    const length = Math.min(bytes.length, LINE_BYTES);
    new Uint8Array(buffer, HEADER_BYTES, LINE_BYTES).set(bytes.subarray(0, length));
    Atomics.store(header, 1, length);
    Atomics.store(header, 0, StdinState.Line);
  }
  Atomics.notify(header, 0);
}

/** App side: wakes a waiting worker so a stopped run can't stay blocked. */
export function cancelStdin(buffer: SharedArrayBuffer): void {
  const header = new Int32Array(buffer, 0, 2);
  Atomics.store(header, 0, StdinState.Cancelled);
  Atomics.notify(header, 0);
}

/** App side: clears the buffer before a run. */
export function resetStdin(buffer: SharedArrayBuffer): void {
  Atomics.store(new Int32Array(buffer, 0, 2), 0, StdinState.Empty);
}

/**
 * Worker side: blocks until the app answers. Returns the line, or `null` for end-of-file or a
 * cancelled run.
 */
export function readStdin(buffer: SharedArrayBuffer): string | null {
  const header = new Int32Array(buffer, 0, 2);
  Atomics.wait(header, 0, StdinState.Empty);
  const state = Atomics.load(header, 0);
  const length = Atomics.load(header, 1);
  // Copy out of shared memory: TextDecoder does not accept shared views.
  const line =
    state === StdinState.Line
      ? new TextDecoder().decode(new Uint8Array(buffer, HEADER_BYTES, length).slice())
      : null;
  Atomics.store(header, 0, StdinState.Empty);
  return line;
}
