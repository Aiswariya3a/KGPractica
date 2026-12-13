/** The execution-trace format (schemas/execution-trace.schema.json), produced by the tracer. */

export type Value =
  { t: "p"; k: string; v: string | number | boolean | null } | { t: "r"; id: number };

export type HeapObject =
  | { kind: "list" | "tuple" | "set"; items: Value[]; more: number }
  | { kind: "dict"; entries: [Value, Value][]; more: number }
  | { kind: "function"; name: string; params: string[] }
  | { kind: "class"; name: string }
  | { kind: "object"; type: string; attrs: [string, Value][] }
  | { kind: "other"; type: string; repr: string }
  | { kind: "pending" };

export interface Frame {
  id: number;
  name: string;
  locals: [string, Value][];
}

export interface Step {
  line: number;
  event: "call" | "line" | "return" | "exception";
  stack: Frame[];
  heap: Record<string, HeapObject>;
  /** Length of the output printed so far. */
  stdout: number;
  returned?: Value;
  exception?: string;
}

export interface ExecutionTrace {
  version: 1;
  steps: Step[];
  stdout: string;
  truncated: { steps: boolean; objects: boolean };
  error?: string;
  error_line?: number | null;
}

/** Narrows the worker's reply; the tracer is ours, but the boundary is still checked. */
export function isTrace(value: unknown): value is ExecutionTrace {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.version === 1 &&
    Array.isArray(v.steps) &&
    typeof v.stdout === "string" &&
    typeof v.truncated === "object"
  );
}
