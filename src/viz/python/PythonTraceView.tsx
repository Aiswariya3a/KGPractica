import { useId, useLayoutEffect, useRef, useState } from "react";
import { changes, deriveStructures } from "../dsa/derive";
import { DsaState } from "../dsa/DsaView";
import type { ExecutionTrace, HeapObject, Step, Value } from "../trace";
import { Stepper } from "../Stepper";
import { caption, changedNames, describeValue } from "./captions";

function Prim({ v }: { v: Extract<Value, { t: "p" }> }) {
  return <code>{describeValue(v, {})}</code>;
}

/** A reference: a link to the heap object, also the start of an arrow. */
function Ref({ id, from }: { id: number; from: string }) {
  return (
    <a className="ref" href={`#heap-${String(id)}`} data-ref-from={from} data-ref-to={id}>
      → object #{id}
    </a>
  );
}

function Val({ v, from }: { v: Value; from: string }) {
  return v.t === "p" ? <Prim v={v} /> : <Ref id={v.id} from={from} />;
}

function ObjectCard({ id, o, changed }: { id: string; o: HeapObject; changed: boolean }) {
  const title = (() => {
    switch (o.kind) {
      case "list":
      case "tuple":
      case "set":
      case "dict":
        return o.kind;
      case "function":
        return `function ${o.name}(${o.params.join(", ")})`;
      case "class":
        return `class ${o.name}`;
      case "object":
        return `${o.type} object`;
      case "other":
        return o.type;
      case "pending":
        return "object";
    }
  })();
  return (
    <div className={`heap-object${changed ? " changed" : ""}`} id={`heap-${id}`} data-heap-id={id}>
      <p className="heap-title">
        #{id} {title}
        {changed && <span className="visually-hidden"> (changed in this step)</span>}
      </p>
      {(o.kind === "list" || o.kind === "tuple" || o.kind === "set") && (
        <ol className="heap-items" start={0}>
          {o.items.map((item, i) => (
            <li key={i}>
              <span className="muted">{o.kind === "set" ? "" : `${String(i)}: `}</span>
              <Val v={item} from={`${id}-${String(i)}`} />
            </li>
          ))}
          {o.more > 0 && <li className="muted">and {o.more} more</li>}
        </ol>
      )}
      {o.kind === "dict" && (
        <ul className="heap-items">
          {o.entries.map(([k, v], i) => (
            <li key={i}>
              <Val v={k} from={`${id}-k${String(i)}`} />: <Val v={v} from={`${id}-v${String(i)}`} />
            </li>
          ))}
          {o.more > 0 && <li className="muted">and {o.more} more</li>}
        </ul>
      )}
      {o.kind === "object" && (
        <ul className="heap-items">
          {o.attrs.map(([name, v]) => (
            <li key={name}>
              {name}: <Val v={v} from={`${id}-${name}`} />
            </li>
          ))}
        </ul>
      )}
      {o.kind === "other" && <code>{o.repr}</code>}
    </div>
  );
}

/**
 * Arrows from each reference to its object, drawn over the state pane after layout. Decoration
 * only: every reference is also a link with text, so nothing depends on seeing an arrow.
 */
function Arrows({
  container,
  step,
}: {
  container: React.RefObject<HTMLDivElement | null>;
  step: number;
}) {
  const svg = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    const root = container.current;
    const group = svg.current;
    if (!root || !group) return;
    group.replaceChildren();
    const box = root.getBoundingClientRect();
    for (const from of root.querySelectorAll<HTMLElement>("[data-ref-from]")) {
      const to = root.querySelector<HTMLElement>(`[data-heap-id="${from.dataset.refTo ?? ""}"]`);
      if (!to) continue;
      const a = from.getBoundingClientRect();
      const b = to.getBoundingClientRect();
      if (a.width === 0 || b.width === 0) continue;
      const x1 = a.right - box.left;
      const y1 = a.top + a.height / 2 - box.top;
      const x2 = b.left - box.left;
      const y2 = b.top + 12 - box.top;
      const bend = Math.max(30, Math.abs(x2 - x1) / 2);
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute(
        "d",
        `M ${String(x1)} ${String(y1)} C ${String(x1 + bend)} ${String(y1)}, ${String(x2 - bend)} ${String(y2)}, ${String(x2)} ${String(y2)}`,
      );
      path.setAttribute("marker-end", "url(#arrowhead)");
      group.appendChild(path);
    }
  }, [container, step]);
  return (
    <svg className="arrows" aria-hidden="true">
      <defs>
        <marker id="arrowhead" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" />
        </marker>
      </defs>
      <g ref={svg} />
    </svg>
  );
}

function State({
  trace,
  index,
  asStructures,
}: {
  trace: ExecutionTrace;
  index: number;
  asStructures: boolean;
}) {
  const step = trace.steps[index] as Step;
  const before = trace.steps[index - 1];
  const container = useRef<HTMLDivElement>(null);
  const changedObjects = new Set(
    Object.keys(step.heap).filter(
      (id) => JSON.stringify(step.heap[id]) !== JSON.stringify(before?.heap[id]),
    ),
  );
  return (
    <div className="trace-state" ref={container}>
      <Arrows container={container} step={index} />
      <section aria-label="Frames">
        <h4>Frames</h4>
        {step.stack.map((frame, depth) => {
          const changed = index > 0 ? changedNames(frame, step, before) : new Set<string>();
          const isGlobal = frame.name === "Global frame";
          const isCode = (v: Value) =>
            v.t === "r" && ["function", "class"].includes(step.heap[String(v.id)]?.kind ?? "");
          const shown = isGlobal ? frame.locals.filter(([, v]) => !isCode(v)) : frame.locals;
          const hidden = isGlobal ? frame.locals.filter(([, v]) => isCode(v)) : [];
          return (
            <div
              key={frame.id}
              className={`frame${depth === step.stack.length - 1 ? " frame-top" : ""}`}
            >
              <p className="frame-title">{frame.name}</p>
              {shown.length === 0 && hidden.length === 0 && (
                <p className="muted">No variables yet.</p>
              )}
              <table>
                <tbody>
                  {shown.map(([name, v]) => (
                    <tr key={name} className={changed.has(name) ? "changed" : undefined}>
                      <th scope="row">{name}</th>
                      <td>
                        <Val v={v} from={`f${String(frame.id)}-${name}`} />
                        {changed.has(name) && <span className="visually-hidden"> (changed)</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {hidden.length > 0 && (
                <details>
                  <summary>Functions and classes ({hidden.length})</summary>
                  <ul>
                    {hidden.map(([name]) => (
                      <li key={name}>
                        <code>{name}</code>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          );
        })}
        {step.event === "return" && step.returned && (
          <p>
            Return value: <Val v={step.returned} from="returned" />
          </p>
        )}
      </section>
      <section aria-label="Objects">
        <h4>Objects</h4>
        {asStructures ? (
          <DerivedStructures step={step} before={index > 0 ? before : undefined} />
        ) : (
          <>
            {Object.keys(step.heap).filter((id) => {
              const kind = step.heap[id]?.kind;
              return kind !== "function" && kind !== "class";
            }).length === 0 && <p className="muted">No objects yet.</p>}
            {Object.entries(step.heap)
              .filter(([, o]) => o.kind !== "function" && o.kind !== "class")
              .map(([id, o]) => (
                <ObjectCard key={id} id={id} o={o} changed={index > 0 && changedObjects.has(id)} />
              ))}
          </>
        )}
      </section>
      <section aria-label="Output so far">
        <h4>Output</h4>
        {step.stdout > 0 ? (
          <pre className="console">{trace.stdout.slice(0, step.stdout)}</pre>
        ) : (
          <p className="muted">Nothing printed yet.</p>
        )}
      </section>
    </div>
  );
}

/** Python Tutor-style view (ADR-0016): code with the current line, frames, objects, output. */
/** Lists, dicts and linked nodes drawn as data structures (viz:dsa@1 derived from the trace). */
function DerivedStructures({ step, before }: { step: Step; before: Step | undefined }) {
  const now = deriveStructures(step);
  if (now.structures.length === 0) {
    return <p className="muted">No lists, dicts or linked nodes in this step.</p>;
  }
  return (
    <DsaState
      structures={now.structures}
      state={now.state}
      highlight={before ? changes(now, deriveStructures(before)) : []}
    />
  );
}

export function PythonTraceView({ trace, code }: { trace: ExecutionTrace; code: string }) {
  const [asStructures, setAsStructures] = useState(false);
  const toggleId = useId();
  const lines = code.replace(/\n$/, "").split("\n");
  if (trace.steps.length === 0) {
    return (
      <div className="unsupported" role="note" aria-label="Visualization error">
        <strong>
          <span aria-hidden="true">⚠ </span>The code could not run
          {trace.error ? `: ${trace.error}` : "."}
          {trace.error_line ? ` (line ${String(trace.error_line)})` : ""}
        </strong>
      </div>
    );
  }
  return (
    <div className="trace-view">
      <p className="trace-toggle">
        <input
          id={toggleId}
          type="checkbox"
          checked={asStructures}
          onChange={(e) => setAsStructures(e.target.checked)}
        />
        <label htmlFor={toggleId}>Show lists, dicts and linked nodes as data structures</label>
      </p>
      {trace.truncated.steps && (
        <p role="note" className="trace-note">
          Showing the first {trace.steps.length.toLocaleString("en")} steps. Try a smaller input to
          see the whole run.
        </p>
      )}
      {trace.truncated.objects && (
        <p role="note" className="trace-note">
          Some objects are not shown: there are more than 200. Try smaller data.
        </p>
      )}
      <Stepper
        label="Python execution"
        count={trace.steps.length}
        caption={(i) => caption(trace, i)}
      >
        {(index) => {
          const step = trace.steps[index] as Step;
          const previous = trace.steps[index - 1];
          const ran = previous && previous.event !== "call" ? previous.line : null;
          return (
            <div className="trace-panes">
              <ol className="trace-code" aria-label="Code">
                {lines.map((text, i) => {
                  const n = i + 1;
                  const current = step.line === n;
                  return (
                    <li
                      key={n}
                      className={current ? "current" : ran === n ? "ran" : undefined}
                      aria-current={current ? "step" : undefined}
                    >
                      <span className="line-marker" aria-hidden="true">
                        {current ? "→" : ran === n ? "✓" : ""}
                      </span>
                      <span className="line-no">{n}</span>
                      <code>{text || " "}</code>
                      {current && <span className="visually-hidden"> (next to run)</span>}
                      {!current && ran === n && (
                        <span className="visually-hidden"> (just ran)</span>
                      )}
                    </li>
                  );
                })}
              </ol>
              <State trace={trace} index={index} asStructures={asStructures} />
            </div>
          );
        }}
      </Stepper>
      {trace.error && (
        <p role="note" className="trace-note">
          The program stopped with an error: {trace.error}
          {trace.error_line ? ` (line ${String(trace.error_line)})` : ""}.
        </p>
      )}
    </div>
  );
}
