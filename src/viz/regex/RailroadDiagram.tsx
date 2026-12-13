import type { ReactNode } from "react";
import { describe, times } from "./model";
import type { RNode } from "./model";

/**
 * Railroad diagrams drawn as React SVG elements (no innerHTML), so a learner's pattern can
 * never become markup. Each layout knows its width and how far it reaches above and below the
 * track it sits on.
 */
interface Layout {
  w: number;
  up: number;
  down: number;
  render: (x: number, y: number) => ReactNode;
}

const GAP = 12;
const CHAR = 7.2;

function line(x1: number, y1: number, x2: number, y2: number, key: string) {
  return (
    <path
      key={key}
      d={`M ${String(x1)} ${String(y1)} H ${String(x2)}${y2 !== y1 ? ` V ${String(y2)}` : ""}`}
    />
  );
}

function curve(x1: number, y1: number, x2: number, y2: number, key: string) {
  const mid = (x1 + x2) / 2;
  return (
    <path
      key={key}
      d={`M ${String(x1)} ${String(y1)} C ${String(mid)} ${String(y1)}, ${String(mid)} ${String(y2)}, ${String(x2)} ${String(y2)}`}
    />
  );
}

function term(n: Extract<RNode, { k: "term" }>): Layout {
  const label = n.text.length > 40 ? `${n.text.slice(0, 40)}…` : n.text;
  const w = Math.max(30, label.length * CHAR + 20);
  return {
    w,
    up: 14,
    down: 14,
    render: (x, y) => (
      <g className={`rr-term rr-${n.kind}`}>
        <rect x={x} y={y - 14} width={w} height={28} rx={n.kind === "literal" ? 14 : 3} />
        <text x={x + w / 2} y={y + 4} textAnchor="middle">
          {label}
        </text>
      </g>
    ),
  };
}

function seq(items: RNode[]): Layout {
  const parts = items.map(layout);
  if (parts.length === 0)
    return { w: 20, up: 0, down: 0, render: (x, y) => line(x, y, x + 20, y, "empty") };
  const w = parts.reduce((a, p) => a + p.w, 0) + GAP * (parts.length - 1);
  return {
    w,
    up: Math.max(...parts.map((p) => p.up)),
    down: Math.max(...parts.map((p) => p.down)),
    render: (x, y) => {
      let at = x;
      return (
        <g>
          {parts.map((p, i) => {
            const start = at;
            at += p.w + GAP;
            return (
              <g key={i}>
                {p.render(start, y)}
                {i < parts.length - 1 &&
                  line(start + p.w, y, start + p.w + GAP, y, `l${String(i)}`)}
              </g>
            );
          })}
        </g>
      );
    },
  };
}

function choice(options: RNode[]): Layout {
  const parts = options.map(layout);
  const tracks: number[] = [];
  parts.forEach((p, i) => {
    const prev = parts[i - 1];
    tracks.push(i === 0 ? 0 : (tracks[i - 1] ?? 0) + (prev?.down ?? 0) + GAP + p.up);
  });
  const inner = Math.max(...parts.map((p) => p.w));
  const w = inner + 40;
  const last = parts.length - 1;
  return {
    w,
    up: parts[0]?.up ?? 0,
    down: (tracks[last] ?? 0) + (parts[last]?.down ?? 0),
    render: (x, y) => (
      <g>
        {parts.map((p, i) => {
          const ty = y + (tracks[i] ?? 0);
          return (
            <g key={i}>
              {i === 0 ? line(x, y, x + 20, y, "in") : curve(x, y, x + 20, ty, `in${String(i)}`)}
              {p.render(x + 20, ty)}
              {line(x + 20 + p.w, ty, x + w - 20, ty, `pad${String(i)}`)}
              {i === 0
                ? line(x + w - 20, y, x + w, y, "out")
                : curve(x + w - 20, ty, x + w, y, `out${String(i)}`)}
            </g>
          );
        })}
      </g>
    ),
  };
}

function group(label: string, body: RNode): Layout {
  const b = layout(body);
  const labelW = label.length * CHAR + 8;
  const inner = Math.max(b.w, labelW);
  const w = inner + 20;
  return {
    w,
    up: b.up + 10 + 16,
    down: b.down + 10,
    render: (x, y) => (
      <g className="rr-group">
        <rect x={x} y={y - b.up - 10} width={w} height={b.up + b.down + 20} rx={6} />
        <text x={x + 4} y={y - b.up - 14}>
          {label}
        </text>
        {line(x, y, x + 10, y, "gin")}
        {b.render(x + 10, y)}
        {line(x + 10 + b.w, y, x + w, y, "gout")}
      </g>
    ),
  };
}

function repeat(n: Extract<RNode, { k: "repeat" }>): Layout {
  const b = layout(n.body);
  const loops = n.max === null || n.max > 1;
  const skips = n.min === 0;
  const label =
    skips && n.max === 1 ? "optional" : times(n.min, n.max) + (n.lazy ? ", fewest" : "");
  const w = Math.max(b.w + 40, label.length * CHAR + 20);
  const left = (w - b.w) / 2;
  return {
    w,
    up: b.up + (skips ? 14 : 0),
    down: b.down + (loops ? 14 : 0) + 16,
    render: (x, y) => {
      const top = y - b.up - 8;
      const bottom = y + b.down + 8;
      return (
        <g className="rr-repeat">
          {line(x, y, x + left, y, "rin")}
          {b.render(x + left, y)}
          {line(x + left + b.w, y, x + w, y, "rout")}
          {skips && (
            <path
              className="rr-skip"
              d={`M ${String(x + 6)} ${String(y)} V ${String(top)} H ${String(x + w - 6)} V ${String(y)}`}
            />
          )}
          {loops && (
            <path
              className="rr-loop"
              d={`M ${String(x + left + b.w + 6)} ${String(y)} V ${String(bottom)} H ${String(x + left - 6)} V ${String(y)}`}
            />
          )}
          <text
            className="rr-label"
            x={x + w / 2}
            y={bottom + (loops ? 14 : 6)}
            textAnchor="middle"
          >
            {label}
          </text>
        </g>
      );
    },
  };
}

function layout(n: RNode): Layout {
  switch (n.k) {
    case "term":
      return term(n);
    case "seq":
      return seq(n.items);
    case "choice":
      return choice(n.options);
    case "group":
      return group(n.label, n.body);
    case "repeat":
      return repeat(n);
  }
}

/** A railroad diagram with its plain-English reading underneath (the text equivalent). */
export function RailroadDiagram({ node }: { node: RNode }) {
  const l = layout(node);
  const width = l.w + 40;
  const height = l.up + l.down + 24;
  const y = l.up + 12;
  return (
    <figure className="railroad">
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- wide diagrams scroll; focusable for keyboard users (WCAG 2.1.1) */}
      <div className="railroad-scroll" tabIndex={0} role="region" aria-label="Pattern diagram">
        <svg width={width} height={height} aria-hidden="true">
          <circle className="rr-end" cx={8} cy={y} r={5} />
          {line(13, y, 20, y, "start")}
          {l.render(20, y)}
          {line(20 + l.w, y, width - 13, y, "end")}
          <circle className="rr-end" cx={width - 8} cy={y} r={5} />
        </svg>
      </div>
      <figcaption>
        <span className="muted">Reads as: </span>
        {describe(node)}
      </figcaption>
    </figure>
  );
}
