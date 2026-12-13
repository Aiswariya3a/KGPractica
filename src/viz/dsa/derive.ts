import type { HeapObject, Step, Value } from "../trace";
import type { Scalar, Structure, StructureState } from "./types";
import { scalarText } from "./types";

/** At most this many structures per step (the dsa schema's limit). */
const MAX_STRUCTURES = 4;
const VALUE_ATTRS = ["value", "val", "data", "key", "item"];

function scalar(v: Value | undefined): Scalar {
  if (!v) return null;
  if (v.t === "r") return `#${String(v.id)}`;
  return typeof v.v === "number" || typeof v.v === "boolean" || v.v === null ? v.v : String(v.v);
}

function attr(o: HeapObject | undefined, name: string): Value | undefined {
  return o?.kind === "object" ? o.attrs.find(([n]) => n === name)?.[1] : undefined;
}

function nodeValue(o: HeapObject | undefined, id: number): Scalar {
  for (const name of VALUE_ATTRS) {
    const v = attr(o, name);
    if (v) return scalar(v);
  }
  return `#${String(id)}`;
}

function refId(v: Value | undefined): number | null {
  return v?.t === "r" ? v.id : null;
}

function linkedList(heap: Step["heap"], start: number): StructureState {
  const nodes: { id: string; value: Scalar; next: string | null }[] = [];
  const seen = new Set<number>();
  let at: number | null = start;
  while (at !== null && !seen.has(at) && nodes.length < 50) {
    seen.add(at);
    const o: HeapObject | undefined = heap[String(at)];
    const next = refId(attr(o, "next"));
    nodes.push({
      id: String(at),
      value: nodeValue(o, at),
      next: next === null ? null : String(next),
    });
    at = next;
  }
  return { kind: "linked-list", nodes, head: String(start) };
}

function tree(heap: Step["heap"], root: number): StructureState {
  const nodes: { id: string; value: Scalar; left: string | null; right: string | null }[] = [];
  const seen = new Set<number>();
  const visit = (id: number | null) => {
    if (id === null || seen.has(id) || nodes.length >= 63) return;
    seen.add(id);
    const o = heap[String(id)];
    const left = refId(attr(o, "left"));
    const right = refId(attr(o, "right"));
    nodes.push({
      id: String(id),
      value: nodeValue(o, id),
      left: left === null ? null : String(left),
      right: right === null ? null : String(right),
    });
    visit(left);
    visit(right);
  };
  visit(root);
  return { kind: "binary-tree", nodes, root: String(root) };
}

function structureFor(heap: Step["heap"], id: number): StructureState | null {
  const o = heap[String(id)];
  if (!o) return null;
  if (o.kind === "list" || o.kind === "tuple")
    return { kind: "array", items: o.items.slice(0, 100).map(scalar) };
  if (o.kind === "dict")
    return {
      kind: "hash-map",
      entries: o.entries.slice(0, 50).map(([k, v]) => ({ key: scalar(k), value: scalar(v) })),
    };
  if (o.kind === "object") {
    const names = o.attrs.map(([n]) => n);
    if (names.includes("next")) return linkedList(heap, id);
    if (names.includes("left") || names.includes("right")) return tree(heap, id);
  }
  return null;
}

export interface Derived {
  structures: Structure[];
  state: Record<string, StructureState>;
}

/** Variables of the current frame first, then globals; each object shown once. */
export function deriveStructures(step: Step | undefined): Derived {
  const structures: Structure[] = [];
  const state: Record<string, StructureState> = {};
  if (!step) return { structures, state };
  const frames = [...step.stack].reverse();
  const used = new Set<number>();
  for (const frame of frames) {
    for (const [name, value] of frame.locals) {
      const id = refId(value);
      if (id === null || used.has(id) || structures.length >= MAX_STRUCTURES) continue;
      const s = structureFor(step.heap, id);
      if (!s) continue;
      used.add(id);
      const key = `v${String(structures.length)}`;
      const label = frame.name === "Global frame" ? name : `${name} (in ${frame.name})`;
      structures.push({ id: key, kind: s.kind, label });
      state[key] = s;
    }
  }
  return { structures, state };
}

function elements(s: StructureState): Map<string, string> {
  switch (s.kind) {
    case "array":
    case "stack":
    case "queue":
      return new Map(s.items.map((v, i) => [String(i), scalarText(v)]));
    case "hash-map":
      return new Map(s.entries.map((e) => [scalarText(e.key), scalarText(e.value)]));
    case "linked-list":
      return new Map(s.nodes.map((n) => [n.id, `${scalarText(n.value)}->${String(n.next)}`]));
    case "binary-tree":
      return new Map(
        s.nodes.map((n) => [n.id, `${scalarText(n.value)}<${String(n.left)}|${String(n.right)}>`]),
      );
    case "graph":
      return new Map(s.nodes.map((n) => [n.id, n.label ?? ""]));
  }
}

/** Elements that are new or different from the same-labelled structure in `before`. */
export function changes(now: Derived, before: Derived): string[] {
  const out: string[] = [];
  for (const st of now.structures) {
    const prev = before.structures.find((b) => b.label === st.label && b.kind === st.kind);
    const nowState = now.state[st.id];
    if (!nowState) continue;
    const old = prev ? before.state[prev.id] : undefined;
    const oldElements = old ? elements(old) : new Map<string, string>();
    for (const [key, text] of elements(nowState)) {
      if (oldElements.get(key) !== text) out.push(`${st.id}/${key}`);
    }
  }
  return out;
}
