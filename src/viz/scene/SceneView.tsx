import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { prefersReducedMotion } from "../../app/display";
import {
  HALF_H,
  HALF_W,
  centre,
  curve,
  easeInOut,
  fit,
  pathOf,
  pointAt,
  textWidth,
  wrapLabel,
} from "./geometry";
import type { Box, Curve, Point } from "./geometry";
import { ICON_CATEGORIES, SceneIcon, iconCategory } from "./SceneIcon";
import { changedNodes, stateAt } from "./types";
import type { Flow, NodeState, NodeStatus, SceneData, SceneNode, SceneStep, Tone } from "./types";

/** How long a message takes to travel along a connection. */
const TRAVEL_MS = 900;
const COUNT_MS = 600;
/** The share of a connection the glowing trail behind a message covers. */
const TRAIL = 0.28;

const LABEL_FONT = 18;
const CHIP_FONT = 14;
const CHIP_H = 26;
const CHIP_GAP = 10;
const NOTE_FONT = 14;
const NOTE_H = 28;
const PACKET_FONT = 14;
const LINK_FONT = 13;
/** The narrowest frame, in drawing units: about four cards side by side. */
const MIN_FRAME_WIDTH = 900;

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
  busy: "●",
  ok: "✓",
  warning: "!",
  error: "✕",
  offline: "⦸",
};
const STATUS_TONE: Record<NodeStatus, Tone> = {
  idle: "neutral",
  busy: "neutral",
  ok: "success",
  warning: "warning",
  error: "danger",
  offline: "neutral",
};
const TONES: readonly Tone[] = ["neutral", "success", "warning", "danger"];

function chipWidth(item: string): number {
  return Math.max(34, 20 + textWidth(item, CHIP_FONT, true));
}

function chipsWidth(items: string[]): number {
  if (items.length === 0) return 0;
  return items.reduce((sum, item) => sum + chipWidth(item), 0) + CHIP_GAP * (items.length - 1);
}

function noteWidth(note: string): number {
  return 28 + textWidth(note, NOTE_FONT);
}

function Pill({ flow }: { flow: Flow }) {
  const w = flow.label ? 36 + textWidth(flow.label, PACKET_FONT) : 18;
  return (
    <>
      <rect x={-w / 2} y={-14} width={w} height={28} rx={14} />
      {flow.label ? (
        <>
          <circle className="scene-packet-dot" cx={-w / 2 + 14} cy={0} r={4} />
          <text x={8} y={5} textAnchor="middle">
            {flow.label}
          </text>
        </>
      ) : null}
    </>
  );
}

/**
 * A message on its way: it travels the connection trailing light, then fades as it is
 * delivered. Rendered only when the learner steps forward and motion is allowed.
 */
function Traveller({ path, flow }: { path: Curve; flow: Flow }) {
  const packet = useRef<SVGGElement>(null);
  const trail = useRef<SVGPathElement>(null);
  const origin = pointAt(path, flow.reverse ? 1 : 0);
  useEffect(() => {
    const el = packet.current;
    const tail = trail.current;
    if (!el) return;
    let frame = 0;
    let started: number | undefined;
    /** Puts the message `t` (0–1) of the way along, and delivers it at the end. */
    const place = (t: number) => {
      const e = easeInOut(t);
      const p = pointAt(path, flow.reverse ? 1 - e : e);
      el.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
      // The trail is drawn in the direction of travel, so its visible dash ends at the message.
      tail?.setAttribute("stroke-dashoffset", String(TRAIL - e));
      if (t >= 1) {
        el.classList.add("delivered");
        tail?.classList.add("done");
      }
    };
    const tick = (now: number) => {
      started ??= now;
      const t = Math.min(1, Math.max(0, (now - started) / TRAVEL_MS));
      place(t);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // Animation frames pause in hidden windows; the message is still delivered.
    const settle = setTimeout(() => {
      cancelAnimationFrame(frame);
      place(1);
    }, TRAVEL_MS + 150);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle);
    };
  }, [path, flow.reverse]);
  return (
    <>
      <path
        ref={trail}
        className={`scene-trail tone-${flow.tone}`}
        d={pathOf(path, flow.reverse)}
        pathLength={1}
        strokeDasharray={`${String(TRAIL)} 2`}
        strokeDashoffset={TRAIL}
      />
      <g
        ref={packet}
        className={`scene-packet tone-${flow.tone}`}
        transform={`translate(${origin.x.toFixed(1)} ${origin.y.toFixed(1)})`}
      >
        <Pill flow={flow} />
      </g>
    </>
  );
}

/** What travelled in this step, resting in the middle of its connection. */
function FlowTag({ path, flow, animate }: { path: Curve; flow: Flow; animate: boolean }) {
  const mid = pointAt(path, 0.5);
  return (
    <g transform={`translate(${mid.x.toFixed(1)} ${mid.y.toFixed(1)})`}>
      <g className={`scene-packet scene-tag tone-${flow.tone}${animate ? " after-travel" : ""}`}>
        <Pill flow={flow} />
      </g>
    </g>
  );
}

function parseFigure(s: string | undefined) {
  const m = s === undefined ? null : /^(-?\d+(?:\.(\d+))?)(.*)$/.exec(s.trim());
  return m ? { n: Number(m[1]), decimals: m[2]?.length ?? 0, unit: m[3] ?? "" } : null;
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
  const ref = useRef<HTMLSpanElement>(null);
  const a = parseFigure(from);
  const b = parseFigure(value);
  const comparable = a !== null && b !== null && a.unit === b.unit && a.n !== b.n;
  const counts = animate && comparable;
  const delta = comparable ? b.n - a.n : 0;
  useEffect(() => {
    const el = ref.current;
    if (!el || !counts || !a || !b) return;
    let frame = 0;
    let started: number | undefined;
    const tick = (now: number) => {
      started ??= now;
      const t = Math.min(1, Math.max(0, (now - started) / COUNT_MS));
      const n = a.n + (b.n - a.n) * easeInOut(t);
      el.textContent = t < 1 ? `${n.toFixed(b.decimals)}${b.unit}` : value;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const settle = setTimeout(() => {
      cancelAnimationFrame(frame);
      el.textContent = value;
    }, COUNT_MS + 150);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle);
    };
    // a and b are derived from `from` and `value`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, from, counts]);
  return (
    <dd>
      <span ref={ref}>{counts && from !== undefined ? from : value}</span>
      {delta !== 0 ? (
        <span className={delta > 0 ? "scene-delta up" : "scene-delta down"} aria-hidden="true">
          {delta > 0 ? "+" : "−"}
          {Math.abs(delta).toFixed(b?.decimals ?? 0)}
        </span>
      ) : null}
    </dd>
  );
}

function NodeCard({
  node,
  state,
  changed,
  dim,
  arrive,
  newItems,
  step,
  gradient,
  selected,
  onSelect,
}: {
  node: SceneNode;
  state: NodeState;
  changed: boolean;
  dim: boolean;
  arrive: Tone | undefined;
  newItems: Set<number>;
  step: number;
  gradient: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const category = iconCategory(node.icon);
  const classes = ["scene-node", `status-${state.status}`, `cat-${category}`];
  if (changed) classes.push("changed");
  if (dim) classes.push("dim");
  if (selected) classes.push("selected");
  const lines = wrapLabel(node.label, HALF_W * 2 - 20, LABEL_FONT);
  const twoLines = lines.length > 1;
  const labelY = twoLines ? 22 : 32;
  const widths = state.items.map(chipWidth);
  const total = chipsWidth(state.items);
  const lefts = widths.map(
    (_, i) => -total / 2 + widths.slice(0, i).reduce((sum, w) => sum + w + CHIP_GAP, 0),
  );
  const chipY = HALF_H + 34;
  const statusWidth = 34 + textWidth(STATUS_WORDS[state.status], 13);
  const shake = state.status === "error" && changed;
  const nw = noteWidth(state.note);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect();
    }
  };
  const interactive = node.detail
    ? {
        role: "button",
        tabIndex: 0,
        "aria-label": `${node.label}: more about it`,
        "aria-pressed": selected,
        onClick: onSelect,
        onKeyDown,
      }
    : { "aria-hidden": true as const };
  const card = { x: -HALF_W, y: -HALF_H, width: HALF_W * 2, height: HALF_H * 2, rx: 20 };
  return (
    <g className={classes.join(" ")} {...interactive}>
      {changed ? <rect key={`pulse-${String(step)}`} className="scene-pulse" {...card} /> : null}
      {arrive ? (
        <rect key={`arrive-${String(step)}`} className={`scene-arrive tone-${arrive}`} {...card} />
      ) : null}
      {state.items.length > 1 ? (
        <line
          className="scene-chip-line"
          x1={(lefts[0] ?? 0) + (widths[0] ?? 0) / 2}
          x2={(lefts.at(-1) ?? 0) + (widths.at(-1) ?? 0) / 2}
          y1={chipY}
          y2={chipY}
        />
      ) : null}
      <g
        key={shake ? `shake-${String(step)}` : "body"}
        className={shake ? "scene-body shake" : "scene-body"}
      >
        <rect className="scene-card" {...card} />
        <g transform={twoLines ? "translate(0 -22)" : "translate(0 -16)"}>
          {state.status !== "idle" ? <circle className="scene-status-ring" r={31} /> : null}
          {state.status === "busy" ? (
            <circle key={`busy-${String(step)}`} className="scene-busy-ring" r={31} />
          ) : null}
          <circle className="scene-badge" r={26} fill={`url(#${gradient}-${category})`} />
          <circle className="scene-badge-shine" r={26} fill={`url(#${gradient}-shine)`} />
          <g className="scene-badge-icon">
            <SceneIcon name={node.icon} size={28} />
          </g>
        </g>
        <text className={twoLines ? "scene-label two-lines" : "scene-label"} textAnchor="middle">
          {lines.map((line, i) => (
            <tspan key={line} x={0} y={labelY + i * 16}>
              {line}
            </tspan>
          ))}
        </text>
        {state.status !== "idle" ? (
          <g className={`scene-status tone-${STATUS_TONE[state.status]}`}>
            <rect x={-statusWidth / 2} y={HALF_H - 12} width={statusWidth} height={24} rx={12} />
            <text y={HALF_H + 4.5} textAnchor="middle">
              {STATUS_MARKS[state.status]} {STATUS_WORDS[state.status]}
            </text>
          </g>
        ) : null}
      </g>
      {state.note ? (
        <g transform={`translate(0 ${String(-HALF_H - 26)})`}>
          <g key={`note-${state.note}`} className={`scene-note tone-${STATUS_TONE[state.status]}`}>
            <path
              d={`M ${String(-nw / 2 + 12)} ${String(-NOTE_H / 2)} h ${String(nw - 24)} a 12 12 0 0 1 12 12 v ${String(NOTE_H - 24)} a 12 12 0 0 1 -12 12 h ${String(-(nw / 2 - 20))} l -8 8 l -8 -8 h ${String(-(nw / 2 - 20))} a 12 12 0 0 1 -12 -12 v ${String(-(NOTE_H - 24))} a 12 12 0 0 1 12 -12 Z`}
            />
            <text y={5} textAnchor="middle">
              {state.note}
            </text>
          </g>
        </g>
      ) : null}
      {state.items.map((item, i) => {
        const w = widths[i] ?? 34;
        const x = lefts[i] ?? 0;
        return (
          <g
            key={`${String(i)}-${item}`}
            className={newItems.has(i) ? "scene-item enter" : "scene-item"}
            transform={`translate(${(x + w / 2).toFixed(1)} ${String(chipY)})`}
          >
            <rect x={-w / 2} y={-CHIP_H / 2} width={w} height={CHIP_H} rx={8} />
            <text y={5} textAnchor="middle">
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
 * The frame for a scenario: every card, note, chip row and link label at any of its steps, so
 * the drawing fills the space and does not jump while the learner steps.
 */
function frameFor(
  data: SceneData,
  steps: SceneStep[],
  centres: Map<string, Point>,
  curves: Map<string, Curve>,
): Box {
  const reach = new Map<string, { half: number; note: boolean; chips: boolean }>();
  for (let i = 0; i < steps.length; i++) {
    const state = stateAt(data.nodes, steps, i);
    for (const node of data.nodes) {
      const s = state.nodes[node.id];
      if (!s) continue;
      const r = reach.get(node.id) ?? { half: HALF_W, note: false, chips: false };
      r.half = Math.max(r.half, chipsWidth(s.items) / 2, s.note ? noteWidth(s.note) / 2 : 0);
      r.note ||= s.note !== "";
      r.chips ||= s.items.length > 0;
      reach.set(node.id, r);
    }
  }
  const boxes: Box[] = [];
  for (const node of data.nodes) {
    const c = centres.get(node.id);
    const r = reach.get(node.id);
    if (!c || !r) continue;
    const top = c.y - HALF_H - (r.note ? 50 : 0);
    const bottom = c.y + HALF_H + (r.chips ? 34 + CHIP_H / 2 : 14);
    boxes.push({ x: c.x - r.half, y: top, width: r.half * 2, height: bottom - top });
  }
  for (const link of data.links) {
    const c = curves.get(link.id);
    if (!c) continue;
    const mid = pointAt(c, 0.5);
    const w = link.label ? 24 + textWidth(link.label, LINK_FONT) : 20;
    boxes.push({ x: mid.x - w / 2, y: mid.y - 16, width: w, height: 32 });
  }
  const box = fit(boxes, 30);
  // Small scenes keep a normal scale instead of filling the width with giant cards.
  if (box.width >= MIN_FRAME_WIDTH) return box;
  return { ...box, x: box.x - (MIN_FRAME_WIDTH - box.width) / 2, width: MIN_FRAME_WIDTH };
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
  const uid = `scene${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  const detailId = `${uid}-detail`;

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
  const frame = useMemo(
    () => frameFor(data, steps, centres, curves),
    [data, steps, centres, curves],
  );
  const now = useMemo(() => stateAt(data.nodes, steps, index), [data.nodes, steps, index]);
  const before = useMemo(
    () => (index > 0 ? stateAt(data.nodes, steps, index - 1) : null),
    [data.nodes, steps, index],
  );
  if (!step) return null;

  const changed = changedNodes(before, now);
  const activeLinks = new Map(step.flows.map((f) => [f.link, f]));
  const involved = new Set(step.focus);
  const arriving = new Map<string, Tone>();
  for (const flow of step.flows) {
    const link = data.links.find((l) => l.id === flow.link);
    if (!link) continue;
    involved.add(link.from);
    involved.add(link.to);
    if (animate) arriving.set(flow.reverse ? link.from : link.to, flow.tone);
  }
  const dims = involved.size > 0;
  const previousMetrics = new Map(before?.metrics ?? []);
  const changedMetrics = new Set(
    now.metrics.filter(([k, v]) => before !== null && previousMetrics.get(k) !== v).map(([k]) => k),
  );
  const selectedNode = data.nodes.find((n) => n.id === selected && n.detail);
  const arrow = (state: string) => `url(#${uid}-arrow-${state})`;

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
        viewBox={`${frame.x.toFixed(0)} ${frame.y.toFixed(0)} ${frame.width.toFixed(0)} ${frame.height.toFixed(0)}`}
        style={{ aspectRatio: `${frame.width.toFixed(0)} / ${frame.height.toFixed(0)}` }}
        role="group"
        aria-label={data.description}
        aria-describedby={selectedNode ? detailId : undefined}
      >
        <defs>
          {ICON_CATEGORIES.map((cat) => (
            <linearGradient key={cat} id={`${uid}-${cat}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" className={`scene-stop-a cat-${cat}`} />
              <stop offset="1" className={`scene-stop-b cat-${cat}`} />
            </linearGradient>
          ))}
          <radialGradient id={`${uid}-shine`} cx="0.35" cy="0.2" r="0.75">
            <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
            <stop offset="0.65" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          {["idle", ...TONES].map((state) => (
            <marker
              key={state}
              id={`${uid}-arrow-${state}`}
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 L 2.5 5 z" className={`scene-arrowhead tone-${state}`} />
            </marker>
          ))}
        </defs>
        <g aria-hidden="true">
          {data.links.map((link) => {
            const c = curves.get(link.id);
            if (!c) return null;
            const flow = activeLinks.get(link.id);
            const classes = ["scene-link"];
            if (link.dashed) classes.push("dashed");
            if (flow) classes.push("active", `tone-${flow.tone}`);
            else if (dims) classes.push("dim");
            const d = pathOf(c);
            return (
              <g key={link.id} className={classes.join(" ")}>
                <path className="scene-track" d={d} />
                <path
                  className="scene-line"
                  d={d}
                  markerEnd={flow?.reverse ? undefined : arrow(flow ? flow.tone : "idle")}
                  markerStart={flow?.reverse ? arrow(flow.tone) : undefined}
                />
              </g>
            );
          })}
          {data.links.map((link) => {
            const c = curves.get(link.id);
            if (!c || !link.label || activeLinks.has(link.id)) return null;
            const mid = pointAt(c, 0.5);
            const w = 24 + textWidth(link.label, LINK_FONT);
            const room = Math.hypot(c.end.x - c.start.x, c.end.y - c.start.y);
            if (room < w + 12) return null;
            return (
              <g
                key={link.id}
                className={dims ? "scene-link-label dim" : "scene-link-label"}
                transform={`translate(${mid.x.toFixed(1)} ${mid.y.toFixed(1)})`}
              >
                <rect x={-w / 2} y={-12} width={w} height={24} rx={12} />
                <text y={4.5} textAnchor="middle">
                  {link.label}
                </text>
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
                node={node}
                state={state}
                changed={changed.has(node.id) || (step.focus.includes(node.id) && index > 0)}
                dim={dims && !involved.has(node.id)}
                arrive={arriving.get(node.id)}
                newItems={before ? fresh : new Set()}
                step={index}
                gradient={uid}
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
              <FlowTag
                key={`tag-${String(index)}-${String(i)}`}
                path={c}
                flow={flow}
                animate={animate}
              />
            ) : null;
          })}
          {animate
            ? step.flows.map((flow, i) => {
                const c = curves.get(flow.link);
                return c ? (
                  <Traveller key={`${String(index)}-${String(i)}`} path={c} flow={flow} />
                ) : null;
              })
            : null}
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
