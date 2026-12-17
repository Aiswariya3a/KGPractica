import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { prefersReducedMotion } from "../../app/display";
import {
  HALF_H,
  HALF_W,
  HEIGHT,
  WIDTH,
  centre,
  curve,
  easeInOut,
  pathOf,
  pointAt,
} from "./geometry";
import type { Curve } from "./geometry";
import { SceneIcon } from "./SceneIcon";
import { changedNodes, stateAt } from "./types";
import type { Flow, NodeState, NodeStatus, SceneData, SceneStep } from "./types";

/** How long a message takes to travel along a connection. */
const TRAVEL_MS = 900;
const COUNT_MS = 600;

const STATUS_WORDS: Record<NodeStatus, string> = {
  idle: "",
  busy: "Working",
  ok: "Done",
  warning: "Warning",
  error: "Error",
  offline: "Offline",
};
const STATUS_MARKS: Record<NodeStatus, string> = {
  idle: "",
  busy: "⋯",
  ok: "✓",
  warning: "!",
  error: "✕",
  offline: "⦸",
};

function textWidth(text: string, perChar: number, padding: number): number {
  return padding + [...text].length * perChar;
}

/** A labelled message that travels along a connection when the learner steps forward. */
function Packet({ path, flow, animate }: { path: Curve; flow: Flow; animate: boolean }) {
  const ref = useRef<SVGGElement>(null);
  const at = (t: number) => pointAt(path, flow.reverse ? 1 - t : t);
  const rest = at(animate ? 0 : 1);
  useEffect(() => {
    const el = ref.current;
    if (!el || !animate) return;
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / TRAVEL_MS);
      const p = pointAt(path, flow.reverse ? 1 - easeInOut(t) : easeInOut(t));
      el.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [path, flow.reverse, animate]);
  const w = flow.label ? textWidth(flow.label, 7.4, 26) : 16;
  return (
    <g
      ref={ref}
      className={`scene-packet tone-${flow.tone}`}
      transform={`translate(${rest.x.toFixed(1)} ${rest.y.toFixed(1)})`}
      aria-hidden="true"
    >
      <rect x={-w / 2} y={-11} width={w} height={22} rx={11} />
      {flow.label ? (
        <>
          <circle cx={-w / 2 + 11} cy={0} r={3.5} />
          <text x={6} y={4.5} textAnchor="middle">
            {flow.label}
          </text>
        </>
      ) : null}
    </g>
  );
}

/** A figure that counts from its previous value when both are numbers with the same unit. */
function MetricValue({
  value,
  from,
  animate,
}: {
  value: string;
  from: string | undefined;
  animate: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const parse = (s: string | undefined) => {
    const m = s === undefined ? null : /^(-?\d+(?:\.(\d+))?)(.*)$/.exec(s.trim());
    return m ? { n: Number(m[1]), decimals: m[2]?.length ?? 0, unit: m[3] ?? "" } : null;
  };
  const a = parse(from);
  const b = parse(value);
  const counts = animate && a !== null && b !== null && a.unit === b.unit && a.n !== b.n;
  useEffect(() => {
    const el = ref.current;
    if (!el || !counts || !a || !b) return;
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / COUNT_MS);
      const n = a.n + (b.n - a.n) * easeInOut(t);
      el.textContent = t < 1 ? `${n.toFixed(b.decimals)}${b.unit}` : value;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // a and b are derived from `from` and `value`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, from, counts]);
  return <dd ref={ref}>{counts && from !== undefined ? from : value}</dd>;
}

function NodeCard({
  label,
  icon,
  state,
  changed,
  dim,
  newItems,
  step,
  selectable,
  selected,
  onSelect,
}: {
  label: string;
  icon: Parameters<typeof SceneIcon>[0]["name"];
  state: NodeState;
  changed: boolean;
  dim: boolean;
  newItems: Set<number>;
  step: number;
  selectable: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const classes = ["scene-node", `status-${state.status}`];
  if (changed) classes.push("changed");
  if (dim) classes.push("dim");
  if (selected) classes.push("selected");
  // Chips under the card: what the component holds now, oldest first.
  const widths = state.items.map((item) => Math.max(26, textWidth(item, 7, 14)));
  const total = widths.reduce((sum, w) => sum + w, 0) + Math.max(0, widths.length - 1) * 5;
  const lefts = widths.map(
    (_, i) => -total / 2 + widths.slice(0, i).reduce((sum, w) => sum + w + 5, 0),
  );
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect();
    }
  };
  const interactive = selectable
    ? {
        role: "button",
        tabIndex: 0,
        "aria-label": `${label}: more about it`,
        "aria-pressed": selected,
        onClick: onSelect,
        onKeyDown,
      }
    : { "aria-hidden": true as const };
  return (
    <g className={classes.join(" ")} {...interactive}>
      {changed ? (
        <rect
          key={step}
          className="scene-pulse"
          x={-HALF_W}
          y={-HALF_H}
          width={HALF_W * 2}
          height={HALF_H * 2}
          rx={16}
        />
      ) : null}
      <rect
        className="scene-card"
        x={-HALF_W}
        y={-HALF_H}
        width={HALF_W * 2}
        height={HALF_H * 2}
        rx={16}
      />
      <g transform="translate(0 -14)">
        <SceneIcon name={icon} size={30} />
      </g>
      <text className="scene-label" y={20} textAnchor="middle">
        {label}
      </text>
      {state.status !== "idle" ? (
        <text className="scene-status" y={36} textAnchor="middle">
          {STATUS_MARKS[state.status]} {STATUS_WORDS[state.status]}
        </text>
      ) : null}
      {state.note ? (
        <g className="scene-note" transform={`translate(0 ${String(-HALF_H - 16)})`}>
          <rect
            x={-textWidth(state.note, 6.8, 20) / 2}
            y={-11}
            width={textWidth(state.note, 6.8, 20)}
            height={22}
            rx={11}
          />
          <text y={4} textAnchor="middle">
            {state.note}
          </text>
        </g>
      ) : null}
      {state.items.map((item, i) => {
        const w = widths[i] ?? 26;
        const x = lefts[i] ?? 0;
        return (
          <g
            key={`${String(i)}-${item}`}
            className={newItems.has(i) ? "scene-item enter" : "scene-item"}
            transform={`translate(${(x + w / 2).toFixed(1)} ${String(HALF_H + 18)})`}
          >
            <rect x={-w / 2} y={-10} width={w} height={20} rx={6} />
            <text y={4} textAnchor="middle">
              {item}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** The step in words: the text equivalent of the drawing (DESIGN §11 rule 10). */
function describe(data: SceneData, step: SceneStep, state: ReturnType<typeof stateAt>): string[] {
  const label = (id: string) => data.nodes.find((n) => n.id === id)?.label ?? id;
  const lines: string[] = [];
  for (const flow of step.flows) {
    const link = data.links.find((l) => l.id === flow.link);
    if (!link) continue;
    const [from, to] = flow.reverse ? [link.to, link.from] : [link.from, link.to];
    lines.push(
      `${flow.label ? `“${flow.label}”` : "A message"} travels from ${label(from)} to ${label(to)}.`,
    );
  }
  for (const node of data.nodes) {
    const s = state.nodes[node.id];
    if (!s) continue;
    const parts: string[] = [];
    if (s.status !== "idle") parts.push(STATUS_WORDS[s.status].toLowerCase());
    if (s.note) parts.push(`“${s.note}”`);
    if (s.items.length) parts.push(`holds ${s.items.join(", ")}`);
    if (parts.length) lines.push(`${node.label}: ${parts.join("; ")}.`);
  }
  for (const [name, value] of state.metrics) lines.push(`${name}: ${value}.`);
  return lines;
}

/**
 * One step of a concept scene (ADR-0029). Messages travel only when the learner moves forward
 * one step, and never under reduced motion; jumping or going back shows the step at rest.
 */
export function SceneView({
  data,
  steps,
  index,
}: {
  data: SceneData;
  steps: SceneStep[];
  index: number;
}) {
  const step = steps[index];
  const [seen, setSeen] = useState({ index, forward: false });
  if (seen.index !== index) setSeen({ index, forward: index === seen.index + 1 });
  const animate = seen.forward && !prefersReducedMotion();
  const [selected, setSelected] = useState<string | null>(null);
  const detailId = useId();

  const centres = useMemo(
    () => new Map(data.nodes.map((n) => [n.id, centre(n.x, n.y)])),
    [data.nodes],
  );
  const curves = useMemo(() => {
    const out = new Map<string, Curve>();
    for (const link of data.links) {
      const a = centres.get(link.from);
      const b = centres.get(link.to);
      if (a && b) out.set(link.id, curve(a, b, link.bend));
    }
    return out;
  }, [data.links, centres]);
  const now = useMemo(() => stateAt(data.nodes, steps, index), [data.nodes, steps, index]);
  const before = useMemo(
    () => (index > 0 ? stateAt(data.nodes, steps, index - 1) : null),
    [data.nodes, steps, index],
  );
  if (!step) return null;

  const changed = changedNodes(before, now);
  const activeLinks = new Map(step.flows.map((f) => [f.link, f]));
  const involved = new Set(step.focus);
  for (const flow of step.flows) {
    const link = data.links.find((l) => l.id === flow.link);
    if (!link) continue;
    involved.add(link.from);
    involved.add(link.to);
  }
  const dims = involved.size > 0;
  const previousMetrics = new Map(before?.metrics ?? []);
  const changedMetrics = new Set(
    now.metrics.filter(([k, v]) => before !== null && previousMetrics.get(k) !== v).map(([k]) => k),
  );
  const selectedNode = data.nodes.find((n) => n.id === selected && n.detail);

  return (
    <div className="scene">
      {now.metrics.length > 0 ? (
        <dl className="scene-metrics">
          {now.metrics.map(([name, value]) => (
            <div key={name} className={changedMetrics.has(name) ? "changed" : undefined}>
              <dt>{name}</dt>
              <MetricValue
                key={`${name}-${String(index)}`}
                value={value}
                from={previousMetrics.get(name)}
                animate={animate}
              />
            </div>
          ))}
        </dl>
      ) : null}
      <svg
        className="scene-svg"
        viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
        role="group"
        aria-label={data.description}
        aria-describedby={selectedNode ? detailId : undefined}
      >
        <defs>
          <marker
            id={`${detailId}-arrow`}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" className="scene-arrowhead" />
          </marker>
        </defs>
        <g aria-hidden="true">
          {data.links.map((link) => {
            const c = curves.get(link.id);
            if (!c) return null;
            const flow = activeLinks.get(link.id);
            const mid = pointAt(c, 0.5);
            const classes = ["scene-link"];
            if (link.dashed) classes.push("dashed");
            if (flow) classes.push("active", `tone-${flow.tone}`);
            else if (dims) classes.push("dim");
            const arrow = `url(#${detailId}-arrow)`;
            return (
              <g key={link.id} className={classes.join(" ")}>
                <path
                  d={pathOf(c)}
                  markerEnd={flow && !flow.reverse ? arrow : undefined}
                  markerStart={flow?.reverse ? arrow : undefined}
                />
                {link.label ? (
                  <text x={mid.x} y={mid.y - 8} textAnchor="middle">
                    {link.label}
                  </text>
                ) : null}
              </g>
            );
          })}
        </g>
        {data.nodes.map((node) => {
          const c = centres.get(node.id);
          const state = now.nodes[node.id];
          if (!c || !state) return null;
          const was = before?.nodes[node.id]?.items ?? [];
          const fresh = new Set(state.items.flatMap((item, i) => (was[i] === item ? [] : [i])));
          return (
            <g key={node.id} transform={`translate(${c.x.toFixed(1)} ${c.y.toFixed(1)})`}>
              <NodeCard
                label={node.label}
                icon={node.icon}
                state={state}
                changed={changed.has(node.id) || (step.focus.includes(node.id) && index > 0)}
                dim={dims && !involved.has(node.id)}
                newItems={before ? fresh : new Set()}
                step={index}
                selectable={node.detail !== undefined}
                selected={selected === node.id}
                onSelect={() => setSelected((s) => (s === node.id ? null : node.id))}
              />
            </g>
          );
        })}
        <g aria-hidden="true">
          {step.flows.map((flow, i) => {
            const c = curves.get(flow.link);
            return c ? (
              <Packet
                key={`${String(index)}-${String(i)}`}
                path={c}
                flow={flow}
                animate={animate}
              />
            ) : null;
          })}
        </g>
      </svg>
      {selectedNode ? (
        <p id={detailId} className="scene-detail">
          <strong>{selectedNode.label}.</strong> {selectedNode.detail}
        </p>
      ) : data.nodes.some((n) => n.detail) ? (
        <p className="scene-hint muted">Select a part of the picture to learn more about it.</p>
      ) : null}
      <details className="scene-text">
        <summary>Read this step as text</summary>
        <ul>
          {describe(data, step, now).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
