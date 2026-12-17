/**
 * viz:scene@1 data (schemas/viz/scene.v1.schema.json, ADR-0029), validated by Rust at content
 * load. `parseScene` narrows the IPC value; `stateAt` folds the carried-forward state of a step.
 */
import { isObj, str } from "../../activities/guards";
import type { Obj } from "../../activities/guards";

export const ICONS = [
  "person",
  "laptop",
  "phone",
  "browser",
  "server",
  "database",
  "cache",
  "cloud",
  "load-balancer",
  "queue",
  "repository",
  "branch",
  "commit",
  "folder",
  "file",
  "lock",
  "key",
  "globe",
  "cpu",
  "memory",
  "terminal",
  "package",
] as const;
export type IconName = (typeof ICONS)[number];

export type Tone = "neutral" | "success" | "warning" | "danger";
export type NodeStatus = "idle" | "busy" | "ok" | "warning" | "error" | "offline";

export interface SceneNode {
  id: string;
  label: string;
  icon: IconName;
  x: number;
  y: number;
  detail?: string;
}

export interface SceneLink {
  id: string;
  from: string;
  to: string;
  label?: string;
  bend: number;
  dashed: boolean;
}

export interface Flow {
  link: string;
  label?: string;
  reverse: boolean;
  tone: Tone;
}

export interface NodeChange {
  status?: NodeStatus;
  note?: string;
  items?: string[];
}

export interface SceneStep {
  caption: string;
  flows: Flow[];
  focus: string[];
  nodes: Record<string, NodeChange>;
  metrics: Record<string, string>;
}

export interface Scenario {
  id: string;
  label: string;
  steps: SceneStep[];
}

export interface SceneData {
  description: string;
  nodes: SceneNode[];
  links: SceneLink[];
  scenarios: Scenario[];
}

export interface NodeState {
  status: NodeStatus;
  note: string;
  items: string[];
}

export interface SceneState {
  nodes: Record<string, NodeState>;
  /** In order of first appearance. */
  metrics: [string, string][];
}

const STATUSES: readonly string[] = ["idle", "busy", "ok", "warning", "error", "offline"];
const TONES: readonly string[] = ["neutral", "success", "warning", "danger"];

function arr(o: Obj, key: string): unknown[] {
  const v = o[key];
  return Array.isArray(v) ? v : [];
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function parseNode(v: unknown): SceneNode | null {
  if (!isObj(v)) return null;
  const id = str(v, "id");
  const label = str(v, "label");
  const icon = str(v, "icon");
  if (id === null || label === null || icon === null) return null;
  if (typeof v.x !== "number" || typeof v.y !== "number") return null;
  const node: SceneNode = {
    id,
    label,
    // An icon this build does not draw falls back to a generic box rather than failing.
    icon: (ICONS as readonly string[]).includes(icon) ? (icon as IconName) : "package",
    x: Math.min(100, Math.max(0, v.x)),
    y: Math.min(100, Math.max(0, v.y)),
  };
  const detail = str(v, "detail");
  if (detail !== null) node.detail = detail;
  return node;
}

function parseLink(v: unknown): SceneLink | null {
  if (!isObj(v)) return null;
  const id = str(v, "id");
  const from = str(v, "from");
  const to = str(v, "to");
  if (id === null || from === null || to === null) return null;
  const link: SceneLink = {
    id,
    from,
    to,
    bend: typeof v.bend === "number" ? v.bend : 0,
    dashed: v.style === "dashed",
  };
  const label = str(v, "label");
  if (label !== null) link.label = label;
  return link;
}

function parseStep(v: unknown): SceneStep | null {
  if (!isObj(v)) return null;
  const caption = str(v, "caption");
  if (caption === null) return null;
  const flows: Flow[] = [];
  for (const f of arr(v, "flows")) {
    if (!isObj(f)) continue;
    const link = str(f, "link");
    if (link === null) continue;
    const tone = str(f, "tone") ?? "neutral";
    const flow: Flow = {
      link,
      reverse: f.reverse === true,
      tone: (TONES.includes(tone) ? tone : "neutral") as Tone,
    };
    const label = str(f, "label");
    if (label !== null) flow.label = label;
    flows.push(flow);
  }
  const nodes: Record<string, NodeChange> = {};
  if (isObj(v.nodes)) {
    for (const [id, change] of Object.entries(v.nodes)) {
      if (!isObj(change)) continue;
      const status = str(change, "status");
      const note = str(change, "note");
      const next: NodeChange = {};
      if (status !== null && STATUSES.includes(status)) next.status = status as NodeStatus;
      if (note !== null) next.note = note;
      if (Array.isArray(change.items)) next.items = strings(change.items);
      nodes[id] = next;
    }
  }
  const metrics: Record<string, string> = {};
  if (isObj(v.metrics)) {
    for (const [label, value] of Object.entries(v.metrics)) {
      if (typeof value === "string") metrics[label] = value;
    }
  }
  return { caption, flows, focus: strings(v.focus), nodes, metrics };
}

/** Narrows validated data; returns null if the shape is not a scene at all. */
export function parseScene(data: unknown): SceneData | null {
  if (!isObj(data)) return null;
  const description = str(data, "description");
  if (description === null) return null;
  const nodes = arr(data, "nodes").map(parseNode);
  const links = arr(data, "links").map(parseLink);
  const scenarios: Scenario[] = [];
  for (const s of arr(data, "scenarios")) {
    if (!isObj(s)) return null;
    const id = str(s, "id");
    const label = str(s, "label");
    const steps = arr(s, "steps").map(parseStep);
    if (id === null || label === null || steps.length === 0 || steps.includes(null)) return null;
    scenarios.push({ id, label, steps: steps as SceneStep[] });
  }
  if (nodes.length === 0 || nodes.includes(null) || links.includes(null) || !scenarios.length)
    return null;
  return {
    description,
    nodes: nodes as SceneNode[],
    links: links as SceneLink[],
    scenarios,
  };
}

/** The state after `index` steps: each change carries forward until changed again. */
export function stateAt(nodes: SceneNode[], steps: SceneStep[], index: number): SceneState {
  const state: Record<string, NodeState> = {};
  for (const n of nodes) state[n.id] = { status: "idle", note: "", items: [] };
  const metrics = new Map<string, string>();
  for (const step of steps.slice(0, index + 1)) {
    for (const [id, change] of Object.entries(step.nodes)) {
      const current = state[id];
      if (!current) continue;
      state[id] = {
        status: change.status ?? current.status,
        note: change.note ?? current.note,
        items: change.items ?? current.items,
      };
    }
    for (const [label, value] of Object.entries(step.metrics)) {
      if (value === "") metrics.delete(label);
      else metrics.set(label, value);
    }
  }
  return { nodes: state, metrics: [...metrics] };
}

/** Components whose status, note or contents differ between two states. */
export function changedNodes(before: SceneState | null, after: SceneState): Set<string> {
  const out = new Set<string>();
  if (!before) return out;
  for (const [id, now] of Object.entries(after.nodes)) {
    const was = before.nodes[id];
    if (
      !was ||
      was.status !== now.status ||
      was.note !== now.note ||
      was.items.join("\u0000") !== now.items.join("\u0000")
    )
      out.add(id);
  }
  return out;
}
