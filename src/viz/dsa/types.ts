/** viz:dsa@1 data (schemas/viz/dsa.v1.schema.json), validated by Rust at content load. */

export type Scalar = string | number | boolean | null;

export type StructureKind =
  "array" | "linked-list" | "stack" | "queue" | "hash-map" | "binary-tree" | "graph";

export type StructureState =
  | { kind: "array" | "stack" | "queue"; items: Scalar[]; pointers?: Record<string, number> }
  | {
      kind: "linked-list";
      nodes: { id: string; value: Scalar; next: string | null }[];
      head: string | null;
    }
  | { kind: "hash-map"; entries: { key: Scalar; value: Scalar; bucket?: number }[] }
  | {
      kind: "binary-tree";
      nodes: { id: string; value: Scalar; left?: string | null; right?: string | null }[];
      root: string | null;
    }
  | {
      kind: "graph";
      directed?: boolean;
      nodes: { id: string; label?: string }[];
      edges: { from: string; to: string; weight?: number }[];
    };

export interface Structure {
  id: string;
  kind: StructureKind;
  label: string;
}

export interface DsaStep {
  caption: string;
  state: Record<string, StructureState>;
  highlight?: string[];
}

export interface DsaData {
  description: string;
  structures: Structure[];
  steps: DsaStep[];
}

const KINDS: readonly string[] = [
  "array",
  "linked-list",
  "stack",
  "queue",
  "hash-map",
  "binary-tree",
  "graph",
];

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Shallow shape check at the IPC boundary; Rust validated the full schema. */
export function parseDsa(data: unknown): DsaData | null {
  if (!isObj(data) || typeof data.description !== "string") return null;
  const { structures, steps } = data;
  if (!Array.isArray(structures) || !Array.isArray(steps) || steps.length === 0) return null;
  const ok =
    structures.every(
      (s) =>
        isObj(s) &&
        typeof s.id === "string" &&
        typeof s.label === "string" &&
        KINDS.includes(String(s.kind)),
    ) && steps.every((s) => isObj(s) && typeof s.caption === "string" && isObj(s.state));
  return ok ? (data as unknown as DsaData) : null;
}

export function scalarText(v: Scalar): string {
  if (v === null) return "null";
  if (typeof v === "string") return v;
  return String(v);
}
