import { useId } from "react";
import type { ReactNode } from "react";
import type { Scalar, Structure, StructureState } from "./types";
import { scalarText } from "./types";

type Highlighted = (element: string) => boolean;

function Changed({ on }: { on: boolean }) {
  return on ? <span className="visually-hidden"> (changed)</span> : null;
}

function Cells({
  s,
  label,
  hl,
}: {
  s: Extract<StructureState, { items: Scalar[] }>;
  label: string;
  hl: Highlighted;
}) {
  const pointers = Object.entries(s.pointers ?? {});
  const items = s.kind === "stack" ? [...s.items.keys()].reverse() : [...s.items.keys()];
  if (s.items.length === 0) return <p className="muted">{label} is empty.</p>;
  return (
    <>
      {s.kind === "queue" && <p className="muted dsa-ends">front → back</p>}
      <ol className={`dsa-cells dsa-${s.kind}`} aria-label={label}>
        {items.map((i) => {
          const on = hl(String(i));
          const here = pointers.filter(([, at]) => at === i).map(([name]) => name);
          return (
            <li key={i} className={on ? "changed" : undefined}>
              <span className="dsa-index">
                {s.kind === "stack" && i === s.items.length - 1 ? "top" : `[${String(i)}]`}
              </span>
              <span className="dsa-value">{scalarText(s.items[i] ?? null)}</span>
              <Changed on={on} />
              {here.length > 0 && <span className="dsa-pointer">↑ {here.join(", ")}</span>}
            </li>
          );
        })}
      </ol>
      {pointers.some(([, at]) => at === -1 || at >= s.items.length) && (
        <p className="muted">
          Outside the {s.kind}:{" "}
          {pointers
            .filter(([, at]) => at === -1 || at >= s.items.length)
            .map(([n, at]) => `${n} = ${String(at)}`)
            .join(", ")}
        </p>
      )}
    </>
  );
}

function LinkedList({
  s,
  label,
  hl,
}: {
  s: Extract<StructureState, { kind: "linked-list" }>;
  label: string;
  hl: Highlighted;
}) {
  const byId = new Map(s.nodes.map((n) => [n.id, n]));
  const order: typeof s.nodes = [];
  const seen = new Set<string>();
  let at = s.head;
  let cycleTo: string | null = null;
  while (at !== null) {
    if (seen.has(at)) {
      cycleTo = at;
      break;
    }
    const node = byId.get(at);
    if (!node) break;
    seen.add(at);
    order.push(node);
    at = node.next;
  }
  const loose = s.nodes.filter((n) => !seen.has(n.id));
  return (
    <>
      {order.length === 0 ? (
        <p className="muted">head → null (the list is empty)</p>
      ) : (
        <ol className="dsa-list" aria-label={label}>
          <li className="dsa-head">head</li>
          {order.map((n) => {
            const on = hl(n.id);
            return (
              <li key={n.id} className={on ? "changed" : undefined}>
                <span className="dsa-value">{scalarText(n.value)}</span>
                <Changed on={on} />
              </li>
            );
          })}
          <li className="dsa-null">
            {cycleTo ? `back to ${scalarText(byId.get(cycleTo)?.value ?? null)} (a cycle)` : "null"}
          </li>
        </ol>
      )}
      {loose.length > 0 && (
        <p className="muted">
          Not linked from head: {loose.map((n) => scalarText(n.value)).join(", ")}
        </p>
      )}
    </>
  );
}

function HashMap({
  s,
  label,
  hl,
}: {
  s: Extract<StructureState, { kind: "hash-map" }>;
  label: string;
  hl: Highlighted;
}) {
  const buckets = s.entries.some((e) => e.bucket !== undefined);
  if (s.entries.length === 0) return <p className="muted">{label} is empty.</p>;
  return (
    <table className="dsa-map" aria-label={label}>
      <thead>
        <tr>
          {buckets && <th scope="col">Bucket</th>}
          <th scope="col">Key</th>
          <th scope="col">Value</th>
        </tr>
      </thead>
      <tbody>
        {s.entries.map((e, i) => {
          const on = hl(scalarText(e.key)) || hl(String(i));
          return (
            <tr key={i} className={on ? "changed" : undefined}>
              {buckets && <td>{e.bucket ?? ""}</td>}
              <td>{scalarText(e.key)}</td>
              <td>
                {scalarText(e.value)}
                <Changed on={on} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const NODE = 18;

function Tree({
  s,
  label,
  hl,
}: {
  s: Extract<StructureState, { kind: "binary-tree" }>;
  label: string;
  hl: Highlighted;
}) {
  const byId = new Map(s.nodes.map((n) => [n.id, n]));
  const placed = new Map<string, { x: number; y: number }>();
  let column = 0;
  // In-order position across, depth down; a visited set guards against malformed cycles.
  const place = (id: string | null | undefined, depth: number, seen: Set<string>) => {
    if (!id || seen.has(id)) return;
    const node = byId.get(id);
    if (!node) return;
    seen.add(id);
    place(node.left, depth + 1, seen);
    placed.set(id, { x: column++, y: depth });
    place(node.right, depth + 1, seen);
  };
  place(s.root, 0, new Set());
  if (placed.size === 0) return <p className="muted">{label} is empty.</p>;
  const width = Math.max(1, column) * 44 + 20;
  const height = (Math.max(...[...placed.values()].map((p) => p.y)) + 1) * 56 + 10;
  const pos = (id: string) => {
    const p = placed.get(id);
    return p ? { x: 30 + p.x * 44, y: 25 + p.y * 56 } : null;
  };
  const outline = (id: string | null | undefined, seen: Set<string>): ReactNode => {
    if (!id || seen.has(id)) return null;
    const node = byId.get(id);
    if (!node) return null;
    seen.add(id);
    const kids = [
      ["left", node.left],
      ["right", node.right],
    ] as const;
    return (
      <li>
        {scalarText(node.value)}
        <Changed on={hl(id)} />
        {kids.some(([, k]) => k) && (
          <ul>
            {kids.map(([side, k]) =>
              k ? (
                <li key={side} className="dsa-side">
                  {side}:<ul>{outline(k, seen)}</ul>
                </li>
              ) : null,
            )}
          </ul>
        )}
      </li>
    );
  };
  return (
    <>
      <div
        className="dsa-diagram-scroll"
        role="region"
        aria-label={`${label} diagram`}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- wide diagrams must be keyboard-scrollable.
        tabIndex={0}
      >
        <svg className="dsa-svg" width={width} height={height} aria-hidden="true">
          {s.nodes.flatMap((n) =>
            [n.left, n.right].map((child) => {
              const a = pos(n.id);
              const b = child ? pos(child) : null;
              return a && b ? (
                <line key={`${n.id}-${child ?? ""}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
              ) : null;
            }),
          )}
          {[...placed.keys()].map((id) => {
            const p = pos(id);
            if (!p) return null;
            return (
              <g key={id} className={hl(id) ? "changed" : undefined}>
                <circle cx={p.x} cy={p.y} r={NODE} />
                <text x={p.x} y={p.y + 5} textAnchor="middle">
                  {scalarText(byId.get(id)?.value ?? null).slice(0, 4)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <details>
        <summary>Text outline of {label}</summary>
        <ul className="dsa-outline">{outline(s.root, new Set())}</ul>
      </details>
    </>
  );
}

function Graph({
  s,
  label,
  hl,
}: {
  s: Extract<StructureState, { kind: "graph" }>;
  label: string;
  hl: Highlighted;
}) {
  const markerId = useId();
  const n = s.nodes.length;
  if (n === 0) return <p className="muted">{label} has no nodes.</p>;
  const r = Math.max(68, n * 20);
  const size = r * 2 + 120;
  const pos = new Map(
    s.nodes.map((node, i) => [
      node.id,
      {
        x: size / 2 + r * Math.cos((2 * Math.PI * i) / n - Math.PI / 2),
        y: size / 2 + r * Math.sin((2 * Math.PI * i) / n - Math.PI / 2),
      },
    ]),
  );
  const name = (id: string) => s.nodes.find((x) => x.id === id)?.label ?? id;
  const edges = new Set(s.edges.map((e) => JSON.stringify([e.from, e.to])));
  const arrow = s.directed ? "→" : "—";
  return (
    <>
      <div
        className="dsa-diagram-scroll"
        role="region"
        aria-label={`${label} diagram`}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- wide diagrams must be keyboard-scrollable.
        tabIndex={0}
      >
        <svg className="dsa-svg" width={size} height={size} aria-hidden="true">
          <defs>
            <marker id={markerId} markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8 z" />
            </marker>
          </defs>
          {s.edges.map((e, i) => {
            const a = pos.get(e.from);
            const b = pos.get(e.to);
            if (!a || !b) return null;
            const length = Math.hypot(b.x - a.x, b.y - a.y);
            const reciprocal = s.directed && edges.has(JSON.stringify([e.to, e.from]));
            const offset = reciprocal ? 22 : 0;
            const middle = length
              ? {
                  x: (a.x + b.x) / 2 - ((b.y - a.y) / length) * offset,
                  y: (a.y + b.y) / 2 + ((b.x - a.x) / length) * offset,
                }
              : { x: a.x, y: a.y - 44 };
            const trim = (from: { x: number; y: number }, toward: { x: number; y: number }) => {
              const d = Math.hypot(toward.x - from.x, toward.y - from.y) || 1;
              return {
                x: from.x + ((toward.x - from.x) / d) * (NODE + 3),
                y: from.y + ((toward.y - from.y) / d) * (NODE + 3),
              };
            };
            const from = trim(a, middle);
            const to = trim(b, middle);
            const path = length
              ? `M ${from.x} ${from.y} Q ${middle.x} ${middle.y} ${to.x} ${to.y}`
              : `M ${a.x - 13} ${a.y - 16} C ${a.x - 40} ${a.y - 52}, ${a.x + 40} ${a.y - 52}, ${a.x + 13} ${a.y - 16}`;
            return (
              <g key={i} className={hl(`${e.from}-${e.to}`) ? "changed" : undefined}>
                <path
                  className="dsa-edge"
                  d={path}
                  markerEnd={s.directed ? `url(#${markerId})` : undefined}
                />
                {e.weight !== undefined && (
                  <text
                    x={length ? (from.x + 2 * middle.x + to.x) / 4 : middle.x}
                    y={(length ? (from.y + 2 * middle.y + to.y) / 4 : middle.y) - 5}
                    textAnchor="middle"
                    className="dsa-weight"
                  >
                    {e.weight}
                  </text>
                )}
              </g>
            );
          })}
          {s.nodes.map((node) => {
            const p = pos.get(node.id);
            if (!p) return null;
            return (
              <g key={node.id} className={hl(node.id) ? "changed" : undefined}>
                <circle cx={p.x} cy={p.y} r={NODE} />
                <text x={p.x} y={p.y + 5} textAnchor="middle">
                  {name(node.id).slice(0, 4)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <details>
        <summary>Text list of {label}</summary>
        <ul>
          {s.nodes.map((node) => {
            const out = s.edges.filter(
              (e) => e.from === node.id || (!s.directed && e.to === node.id),
            );
            return (
              <li key={node.id}>
                {name(node.id)}
                <Changed on={hl(node.id)} />
                {out.length > 0
                  ? ` ${arrow} ${out.map((e) => `${name(e.from === node.id ? e.to : e.from)}${e.weight !== undefined ? ` (${String(e.weight)})` : ""}`).join(", ")}`
                  : " (no edges)"}
              </li>
            );
          })}
        </ul>
      </details>
    </>
  );
}

/** Every structure at one step. `highlight` entries are `<structure-id>/<element>`. */
export function DsaState({
  structures,
  state,
  highlight = [],
}: {
  structures: Structure[];
  state: Record<string, StructureState>;
  highlight?: string[];
}) {
  return (
    <div className="dsa-state">
      {structures.map((st) => {
        const s = state[st.id];
        const hl: Highlighted = (element) => highlight.includes(`${st.id}/${element}`);
        return (
          <figure key={st.id} className="dsa-structure">
            <figcaption>
              {st.label} <span className="muted">({st.kind.replace("-", " ")})</span>
            </figcaption>
            {!s ? (
              <p className="muted">Not shown in this step.</p>
            ) : "items" in s ? (
              <Cells s={s} label={st.label} hl={hl} />
            ) : s.kind === "linked-list" ? (
              <LinkedList s={s} label={st.label} hl={hl} />
            ) : s.kind === "hash-map" ? (
              <HashMap s={s} label={st.label} hl={hl} />
            ) : s.kind === "binary-tree" ? (
              <Tree s={s} label={st.label} hl={hl} />
            ) : (
              <Graph s={s} label={st.label} hl={hl} />
            )}
          </figure>
        );
      })}
    </div>
  );
}
